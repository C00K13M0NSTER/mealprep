import { z } from 'zod';
import { pinSchema } from '../../shared/schemas';
import { hashPin, hmac, verifyPin } from '../crypto';
import type { Db } from '../db/client';
import { tenantStore, throttleStore, type TenantRow } from '../db/global';
import type { AppEnv } from '../env';

const bootstrapSchema = z.array(
  z.object({
    slug: z.string().regex(/^[a-z0-9-]{2,40}$/),
    name: z.string().min(1).max(80),
    pin: pinSchema,
  }),
);

/**
 * Creates tenants from the TENANT_BOOTSTRAP secret (CLAUDE.md §4). Only a PBKDF2 hash of
 * the PIN is stored. A PIN is re-applied only when the secret itself changed, so a PIN
 * changed in the app is not overwritten later. Runs on every login attempt: for an
 * unchanged secret that is one indexed lookup and one HMAC per household.
 */
export async function ensureBootstrap(env: AppEnv, db: Db): Promise<void> {
  // A variable of type "JSON" in the dashboard arrives already parsed, a secret as text.
  const raw: unknown = env.TENANT_BOOTSTRAP;
  if (!raw) return;
  let entries: z.infer<typeof bootstrapSchema>;
  try {
    entries = bootstrapSchema.parse(typeof raw === 'string' ? JSON.parse(raw) : raw);
  } catch {
    // Never log the secret's content.
    console.error(JSON.stringify({ level: 'error', message: 'TENANT_BOOTSTRAP is not valid JSON in the expected shape' }));
    return;
  }
  const store = tenantStore(db);
  for (const entry of entries) {
    const fingerprint = await hmac(env.SESSION_SECRET, `bootstrap:${entry.slug}:${entry.pin}`);
    const existing = await store.getBySlug(entry.slug);
    if (!existing) {
      const { hash, salt } = await hashPin(entry.pin);
      await store.create({ slug: entry.slug, name: entry.name, pinHash: hash, pinSalt: salt, bootstrapFingerprint: fingerprint });
    } else if (existing.bootstrapFingerprint !== fingerprint) {
      const { hash, salt } = await hashPin(entry.pin);
      await store.updatePin(existing.id, hash, salt, fingerprint);
      if (existing.name !== entry.name) await store.rename(existing.id, entry.name);
    }
  }
}

/** Finds the tenant a PIN belongs to. With a hint only that tenant is checked. */
export async function findTenantByPin(db: Db, pin: string, hintSlug: string | null): Promise<TenantRow | null> {
  const store = tenantStore(db);
  const candidates = hintSlug ? [await store.getBySlug(hintSlug)].filter((t): t is TenantRow => !!t) : await store.list();
  let match: TenantRow | null = null;
  // Check every candidate so the timing does not reveal which tenant matched.
  for (const tenant of candidates) {
    if ((await verifyPin(pin, tenant.pinHash, tenant.pinSalt)) && !match) match = tenant;
  }
  return match;
}

export async function isPinInUse(db: Db, pin: string, exceptTenantId: string): Promise<boolean> {
  for (const tenant of await tenantStore(db).list()) {
    if (tenant.id !== exceptTenantId && (await verifyPin(pin, tenant.pinHash, tenant.pinSalt))) return true;
  }
  return false;
}

// ---------------------------------------------------------------- brute-force backoff
/** Failed attempts that are free before the exponential delay starts. */
const FREE_ATTEMPTS = 3;
const BASE_DELAY_MS = 5_000;
const MAX_DELAY_MS = 15 * 60_000;
const FAILURE_WINDOW_MS = 60 * 60_000;

export function backoffDelayMs(failures: number, freeAttempts = FREE_ATTEMPTS): number {
  if (failures < freeAttempts) return 0;
  return Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (failures - freeAttempts));
}

export interface ThrottleKey {
  key: string;
  freeAttempts: number;
}

/** Seconds the caller still has to wait, 0 when a login may be attempted. */
export async function throttleWaitSec(db: Db, keys: readonly ThrottleKey[], now = Date.now()): Promise<number> {
  const store = throttleStore(db);
  let wait = 0;
  for (const { key } of keys) {
    const row = await store.get(key);
    if (row && row.lockedUntil > now) wait = Math.max(wait, Math.ceil((row.lockedUntil - now) / 1000));
  }
  return wait;
}

export async function registerFailure(db: Db, keys: readonly ThrottleKey[], now = Date.now()): Promise<void> {
  const store = throttleStore(db);
  for (const { key, freeAttempts } of keys) {
    const row = await store.get(key);
    const failures = row && now - row.updatedAt < FAILURE_WINDOW_MS ? row.failures + 1 : 1;
    await store.set(key, failures, now + backoffDelayMs(failures, freeAttempts));
  }
}

export async function clearFailures(db: Db, keys: readonly ThrottleKey[]): Promise<void> {
  const store = throttleStore(db);
  for (const { key } of keys) await store.clear(key);
}
