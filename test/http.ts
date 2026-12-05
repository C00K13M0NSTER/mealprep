import { SELF } from 'cloudflare:test';

export const ORIGIN = 'https://mealprep.test';
/** PINs of the two test households, as configured in vitest.config.ts. */
export const ALPHA_PIN = '135790';
export const BETA_PIN = '246801';

let ipCounter = 0;
/** A fresh client IP, so login throttling of one test does not leak into the next. */
export const freshIp = () => `203.0.113.${(++ipCounter % 250) + 1}`;

export interface Client {
  cookie: string;
  get: (path: string) => Promise<Response>;
  send: (method: string, path: string, body?: unknown) => Promise<Response>;
  json: <T = unknown>(method: string, path: string, body?: unknown) => Promise<T>;
}

export function client(cookie = '', ip = freshIp()): Client {
  const headers = (extra: Record<string, string> = {}) => ({ 'CF-Connecting-IP': ip, ...(cookie ? { Cookie: cookie } : {}), ...extra });
  const send = (method: string, path: string, body?: unknown) =>
    SELF.fetch(`${ORIGIN}${path}`, {
      method,
      redirect: 'manual',
      headers: headers({
        // Browsers always send Origin on state-changing same-origin requests.
        ...(method !== 'GET' ? { Origin: ORIGIN } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      }),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  return {
    cookie,
    send,
    get: (path) => send('GET', path),
    json: async <T>(method: string, path: string, body?: unknown) => {
      const res = await send(method, path, body);
      if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${await res.text()}`);
      return (await res.json()) as T;
    },
  };
}

export async function login(pin: string, ip = freshIp()): Promise<Client> {
  const res = await SELF.fetch(`${ORIGIN}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify({ pin }),
  });
  if (res.status !== 200) throw new Error(`login failed with ${res.status}: ${await res.text()}`);
  const setCookie = res.headers.get('Set-Cookie') ?? '';
  return client(setCookie.split(';')[0] ?? '', ip);
}
