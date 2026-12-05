import type { Context, MiddlewareHandler } from 'hono';
import { createDb } from '../db/client';
import { tenantStore } from '../db/global';
import { createRepos } from '../db/repos';
import type { AppContext, SessionData } from '../env';
import { readSession, verifyAccessJwt } from './auth';
import { HttpError } from './errors';

/**
 * The single place that decides which tenant a request belongs to (CLAUDE.md §3).
 * Today: Cloudflare Access identity when configured, otherwise the signed session cookie.
 * A per-tenant subdomain can be added here later without touching routes.
 */
export async function resolveTenant(c: Context<AppContext>): Promise<SessionData | null> {
  const accessEmail = await verifyAccessJwt(c.env, c.req.header('Cf-Access-Jwt-Assertion'));
  if (accessEmail) {
    try {
      const map = JSON.parse(c.env.ACCESS_EMAIL_TENANTS ?? '{}') as Record<string, string>;
      const slug = Object.entries(map).find(([email]) => email.toLowerCase() === accessEmail)?.[1];
      const tenant = slug ? await tenantStore(createDb(c.env.DB)).getBySlug(slug) : null;
      if (tenant) return { tenantId: tenant.id, memberId: null, exp: Math.floor(Date.now() / 1000) + 3600 };
    } catch {
      // fall through to the cookie
    }
  }
  return readSession(c);
}

/** Requires a tenant for API routes and exposes tenant-scoped repositories on the context. */
export const requireTenant: MiddlewareHandler<AppContext> = async (c, next) => {
  const session = await resolveTenant(c);
  if (!session) throw new HttpError(401, 'Bitte melde dich mit deiner PIN an.', 'unauthorized');
  c.set('session', session);
  c.set('tenantId', session.tenantId);
  c.set('repos', createRepos(createDb(c.env.DB), session.tenantId));
  await next();
};
