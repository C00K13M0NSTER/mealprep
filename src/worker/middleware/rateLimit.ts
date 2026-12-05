import type { Context } from 'hono';
import { hmac } from '../crypto';
import type { AppContext } from '../env';
import { HttpError } from './errors';

export function clientIp(c: Context<AppContext>): string {
  return c.req.header('CF-Connecting-IP') ?? c.req.header('X-Forwarded-For')?.split(',')[0]?.trim() ?? 'local';
}

/** Pseudonymous key for an IP so no raw addresses are stored. */
export async function ipKey(c: Context<AppContext>): Promise<string> {
  return `ip:${(await hmac(c.env.SESSION_SECRET, `ip:${clientIp(c)}`)).slice(0, 24)}`;
}

/** Cloudflare Rate Limiting binding (5 login attempts per minute per IP). No-op when the binding is absent. */
export async function enforceLoginRateLimit(c: Context<AppContext>): Promise<void> {
  const limiter = c.env.LOGIN_LIMITER;
  if (!limiter) return;
  const { success } = await limiter.limit({ key: clientIp(c) });
  if (!success) {
    throw new HttpError(429, 'Zu viele Versuche. Bitte warte eine Minute und probiere es dann erneut.', 'rate_limited');
  }
}
