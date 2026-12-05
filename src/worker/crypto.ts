/** WebCrypto helpers: PIN hashing, signed tokens and encryption of tenant secrets. */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Rounds for new PIN hashes. Far below what is recommended for passwords, on purpose:
 * Cloudflare's free plan allows 10 ms of CPU time per request and 100 000 rounds alone
 * take about 15 ms. A PIN of 4–8 digits has at most 10^8 candidates, so no round count
 * protects it once the database is leaked; guessing is stopped by the rate limit and the
 * growing delay on failed logins instead.
 */
const PBKDF2_ITERATIONS = 10_000;
/** Workers cap PBKDF2 at 100 000 rounds; hashes stored without a round count used that many. */
const MAX_PBKDF2_ITERATIONS = 100_000;

export function toBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  const array = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (const byte of array) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function randomToken(bytes = 16): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export const newId = () => crypto.randomUUID();

export function timingSafeEqual(a: string, b: string): boolean {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// ---------------------------------------------------------------- PIN hashing
async function derivePin(pin: string, salt: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64Url(salt), iterations }, key, 256);
  return toBase64Url(bits);
}

/** The stored hash is `<rounds>.<hash>`, so the round count can change without locking anyone out. */
export async function hashPin(pin: string, salt: string = randomToken(16)): Promise<{ hash: string; salt: string }> {
  return { hash: `${PBKDF2_ITERATIONS}.${await derivePin(pin, salt, PBKDF2_ITERATIONS)}`, salt };
}

const storedRounds = (hash: string): number => {
  const separator = hash.indexOf('.');
  return separator < 0 ? MAX_PBKDF2_ITERATIONS : Number(hash.slice(0, separator));
};

export async function verifyPin(pin: string, hash: string, salt: string): Promise<boolean> {
  const iterations = storedRounds(hash);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_PBKDF2_ITERATIONS) return false;
  return timingSafeEqual(await derivePin(pin, salt, iterations), hash.slice(hash.indexOf('.') + 1));
}

/** True when a stored hash was made with another round count and should be renewed at the next login. */
export const pinNeedsRehash = (hash: string): boolean => storedRounds(hash) !== PBKDF2_ITERATIONS;

// ---------------------------------------------------------------- HMAC signing
async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

export async function hmac(secret: string, message: string): Promise<string> {
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(message));
  return toBase64Url(signature);
}

/** `<base64url(json)>.<signature>`; `purpose` separates token kinds signed with the same secret. */
export async function signToken(payload: object, secret: string, purpose: string): Promise<string> {
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  return `${body}.${await hmac(secret, `${purpose}.${body}`)}`;
}

export async function verifyToken<T extends { exp: number }>(
  token: string | undefined | null,
  secret: string,
  purpose: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): Promise<T | null> {
  if (!token) return null;
  const [body, signature, ...rest] = token.split('.');
  if (!body || !signature || rest.length) return null;
  const expected = await hmac(secret, `${purpose}.${body}`);
  if (!timingSafeEqual(expected, signature)) return null;
  try {
    const payload = JSON.parse(decoder.decode(fromBase64Url(body))) as T;
    if (typeof payload.exp !== 'number' || payload.exp < nowSec) return null;
    return payload;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- AES-GCM for tenant secrets
async function encryptionKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Encrypts a tenant secret. The tenant id is bound as additional data, so ciphertexts cannot be moved between tenants. */
export async function encryptSecret(plain: string, secret: string, tenantId: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(tenantId) },
    await encryptionKey(secret),
    encoder.encode(plain),
  );
  return `${toBase64Url(iv)}.${toBase64Url(cipher)}`;
}

export async function decryptSecret(value: string, secret: string, tenantId: string): Promise<string> {
  const [iv, cipher] = value.split('.');
  if (!iv || !cipher) throw new Error('Malformed ciphertext');
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64Url(iv), additionalData: encoder.encode(tenantId) },
    await encryptionKey(secret),
    fromBase64Url(cipher),
  );
  return decoder.decode(plain);
}
