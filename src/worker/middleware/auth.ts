import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { signToken, verifyToken, fromBase64Url } from '../crypto';
import type { AppContext, AppEnv, SessionData } from '../env';

export const SESSION_COOKIE = 'mp_session';
export const SESSION_TTL_SEC = 30 * 24 * 60 * 60;
const SESSION_PURPOSE = 'session';

export async function createSession(c: Context<AppContext>, tenantId: string, memberId: string | null): Promise<void> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  const token = await signToken({ tenantId, memberId, exp } satisfies SessionData, c.env.SESSION_SECRET, SESSION_PURPOSE);
  const url = new URL(c.req.url);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    // Plain http only happens on localhost during development.
    secure: url.protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SEC,
  });
}

export function destroySession(c: Context<AppContext>): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

// ---------------------------------------------------------------- Cloudflare Access (optional, phase 2)
interface Jwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}
let jwksCache: { at: number; domain: string; keys: Jwk[] } | null = null;

async function accessKeys(domain: string): Promise<Jwk[]> {
  if (jwksCache && jwksCache.domain === domain && Date.now() - jwksCache.at < 3600_000) return jwksCache.keys;
  const res = await fetch(`https://${domain}/cdn-cgi/access/certs`);
  if (!res.ok) return [];
  const body = (await res.json()) as { keys?: Jwk[] };
  jwksCache = { at: Date.now(), domain, keys: body.keys ?? [] };
  return jwksCache.keys;
}

/** Verifies a `Cf-Access-Jwt-Assertion` and returns the e-mail, or null when invalid or not configured. */
export async function verifyAccessJwt(env: AppEnv, jwt: string | undefined): Promise<string | null> {
  if (!jwt || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  const [headerB64, payloadB64, signatureB64] = jwt.split('.');
  if (!headerB64 || !payloadB64 || !signatureB64) return null;
  try {
    const decode = (part: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(part)));
    const header = decode(headerB64) as { kid?: string; alg?: string };
    const payload = decode(payloadB64) as { aud?: string | string[]; exp?: number; iss?: string; email?: string };
    if (header.alg !== 'RS256') return null;
    const jwk = (await accessKeys(env.ACCESS_TEAM_DOMAIN)).find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey(
      'jwk',
      { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      fromBase64Url(signatureB64),
      new TextEncoder().encode(`${headerB64}.${payloadB64}`),
    );
    if (!valid) return null;
    const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!audiences.includes(env.ACCESS_AUD)) return null;
    if (!payload.exp || payload.exp < Date.now() / 1000) return null;
    if (payload.iss !== `https://${env.ACCESS_TEAM_DOMAIN}`) return null;
    return payload.email?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

/** Reads and verifies the signed session cookie. */
export function readSession(c: Context<AppContext>): Promise<SessionData | null> {
  return verifyToken<SessionData>(getCookie(c, SESSION_COOKIE), c.env.SESSION_SECRET, SESSION_PURPOSE);
}