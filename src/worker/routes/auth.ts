import { Hono } from 'hono';
import { changePinSchema, loginSchema } from '../../shared/schemas';
import type { SessionDto } from '../../shared/types';
import { hashPin, pinNeedsRehash, verifyPin } from '../crypto';
import { createDb } from '../db/client';
import { tenantStore } from '../db/global';
import { createRepos } from '../db/repos';
import type { AppContext } from '../env';
import { createImageGenerator } from '../llm/image';
import { createSession, destroySession } from '../middleware/auth';
import { HttpError, parseBody } from '../middleware/errors';
import { enforceLoginRateLimit, ipKey } from '../middleware/rateLimit';
import { requireTenant, resolveTenant } from '../middleware/tenant';
import {
  clearFailures,
  ensureBootstrap,
  findTenantByPin,
  isPinInUse,
  registerFailure,
  setupStatus,
  throttleWaitSec,
  type ThrottleKey,
} from '../services/auth';
import { z } from 'zod';

export const authRoutes = new Hono<AppContext>();

/**
 * A PIN-only login cannot attribute a wrong PIN to one household, so besides the per-IP
 * backoff there is one shared counter for all households with a higher threshold. With a
 * tenant hint (future per-tenant subdomain) the backoff is tracked per tenant.
 */
const GLOBAL_KEY: ThrottleKey = { key: 'tenant:*', freeAttempts: 10 };

async function sessionDto(c: Parameters<typeof resolveTenant>[0], tenantId: string, memberId: string | null): Promise<SessionDto> {
  const db = createDb(c.env.DB);
  const tenant = await tenantStore(db).getById(tenantId);
  if (!tenant) throw new HttpError(401, 'Bitte melde dich mit deiner PIN an.', 'unauthorized');
  const settings = await createRepos(db, tenantId).settings.get();
  return {
    tenant: { id: tenant.id, slug: tenant.slug, name: tenant.name },
    memberId,
    onboardingDone: settings.onboardingDone,
    appName: c.env.APP_NAME ?? 'Mealprep',
    dishImages: createImageGenerator(c.env) !== null,
  };
}

authRoutes.post('/login', async (c) => {
  await enforceLoginRateLimit(c);
  const db = createDb(c.env.DB);
  const { pin } = await parseBody(c, loginSchema);
  const bootstrap = await ensureBootstrap(c.env, db);

  const keys: ThrottleKey[] = [{ key: await ipKey(c), freeAttempts: 3 }, GLOBAL_KEY];
  const wait = await throttleWaitSec(db, keys);
  if (wait > 0) {
    c.header('Retry-After', String(wait));
    throw new HttpError(429, `Zu viele Fehlversuche. Bitte warte ${wait} Sekunden.`, 'locked');
  }

  const tenant = await findTenantByPin(db, pin);
  if (!tenant) {
    const setupProblem = bootstrap.state === 'invalid' ? `${bootstrap.problem}.` : null;
    // No household at all is a setup problem, not a wrong PIN – say so instead of counting a failed attempt.
    if (!(await tenantStore(db).list()).length) {
      throw new HttpError(
        503,
        `Es ist noch kein Haushalt eingerichtet: ${setupProblem ?? 'Die Variable APP_PIN mit eurer PIN (4 bis 8 Ziffern) fehlt.'} ` +
          'Zu setzen in Cloudflare beim Worker unter „Settings → Variables and Secrets".',
        'not_configured',
      );
    }
    await registerFailure(db, keys);
    // Without APP_PIN the PIN typed in is compared with whatever was set up earlier – worth saying,
    // because a variable saved in the wrong place looks exactly like a wrong PIN.
    const hint = setupProblem
      ? `Hinweis zur Einrichtung: ${setupProblem} Bis das behoben ist, gilt die zuvor eingerichtete PIN.`
      : setupStatus(c.env).appPin === 'missing'
        ? 'Hinweis zur Einrichtung: Beim Worker ist keine Variable APP_PIN angekommen; es gilt die zuvor eingerichtete PIN.'
        : null;
    throw new HttpError(401, hint ? `Diese PIN stimmt leider nicht. ${hint}` : 'Diese PIN stimmt leider nicht.', 'invalid_pin');
  }
  await clearFailures(db, [keys[0] as ThrottleKey]);
  if (pinNeedsRehash(tenant.pinHash)) {
    // The PIN is known to be right: renew a hash that was made with another round count.
    const { hash, salt } = await hashPin(pin);
    await tenantStore(db).updatePin(tenant.id, hash, salt);
  }
  await createSession(c, tenant.id, null);
  return c.json(await sessionDto(c, tenant.id, null));
});

authRoutes.post('/logout', (c) => {
  destroySession(c);
  return c.json({ ok: true });
});

authRoutes.get('/session', async (c) => {
  const session = await resolveTenant(c);
  if (!session) throw new HttpError(401, 'Bitte melde dich mit deiner PIN an.', 'unauthorized');
  return c.json(await sessionDto(c, session.tenantId, session.memberId));
});

authRoutes.post('/pin', requireTenant, async (c) => {
  const db = createDb(c.env.DB);
  const { currentPin, newPin } = await parseBody(c, changePinSchema);
  const tenant = await tenantStore(db).getById(c.var.tenantId);
  if (!tenant || !(await verifyPin(currentPin, tenant.pinHash, tenant.pinSalt))) {
    throw new HttpError(400, 'Die aktuelle PIN stimmt nicht.', 'invalid_pin');
  }
  if (await isPinInUse(db, newPin, tenant.id)) {
    throw new HttpError(400, 'Diese PIN kann nicht verwendet werden. Bitte wähle eine andere.', 'pin_unavailable');
  }
  const { hash, salt } = await hashPin(newPin);
  await tenantStore(db).updatePin(tenant.id, hash, salt);
  return c.json({ ok: true });
});

/** Optional "Wer kocht?" selection stored in the session. */
authRoutes.post('/member', requireTenant, async (c) => {
  const { memberId } = await parseBody(c, z.object({ memberId: z.string().max(64).nullable() }));
  if (memberId && !(await c.var.repos.members.list()).some((m) => m.id === memberId)) {
    throw new HttpError(404, 'Diese Person gibt es nicht.', 'not_found');
  }
  await createSession(c, c.var.tenantId, memberId);
  return c.json(await sessionDto(c, c.var.tenantId, memberId));
});
