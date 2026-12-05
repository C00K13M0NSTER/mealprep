import { z } from 'zod';
import { pinSchema } from '../../shared/schemas';
import { hashPin, hmac, verifyPin } from '../crypto';
import type { Db } from '../db/client';
import { tenantStore, throttleStore, type TenantRow } from '../db/global';
import type { AppEnv } from '../env';
import { createLlmProvider } from '../llm';

const bootstrapSchema = z
  .array(
    z.object({
      slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,40}$/),
      name: z.string().trim().min(1).max(80),
      // A PIN written without quotes is a JSON number; it is meant as the same digits.
      pin: z.preprocess((value) => (typeof value === 'number' ? String(value) : value), pinSchema),
    }),
  )
  .min(1);

type BootstrapEntries = z.infer<typeof bootstrapSchema>;

/** Whether the household configuration could be used. `problem` is German text without any configured value. */
export type BootstrapStatus = { state: 'ok' } | { state: 'missing' } | { state: 'invalid'; problem: string };

const FIELD_PROBLEMS: Record<string, string> = {
  slug: '„slug" darf nur Kleinbuchstaben, Ziffern und Bindestriche enthalten (2 bis 40 Zeichen)',
  name: '„name" fehlt oder ist länger als 80 Zeichen',
  pin: '„pin" muss aus 4 bis 8 Ziffern bestehen',
};

/**
 * Reads the secret the way people paste it into the dashboard: as text or as a variable
 * of type JSON (already parsed), one household without the surrounding brackets, wrapped
 * in quotes copied from a shell example, or with typographic quotes from a text editor.
 */
export function parseBootstrap(raw: unknown): { entries: BootstrapEntries } | { problem: string } {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    const text = raw.trim();
    const unwrapped = /^(['`])([\s\S]*)\1$/.exec(text)?.[2]?.trim() ?? text;
    const candidates = [text, unwrapped, unwrapped.replace(/[\u201C\u201D\u201E\u201F\u00AB\u00BB]/g, '"')];
    value = undefined;
    for (const candidate of candidates) {
      try {
        value = JSON.parse(candidate);
        break;
      } catch {
        // try the next reading
      }
    }
    if (value === undefined) return { problem: 'der Wert ist kein gültiges JSON' };
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) value = [value];
  const parsed = bootstrapSchema.safeParse(value);
  if (parsed.success) return { entries: parsed.data };
  const [index, field] = parsed.error.issues[0]?.path ?? [];
  if (typeof index !== 'number') return { problem: 'es muss mindestens ein Haushalt in eckigen Klammern angegeben sein' };
  const detail = typeof field === 'string' ? FIELD_PROBLEMS[field] : undefined;
  return { problem: `beim ${index + 1}. Haushalt ${detail ? `stimmt etwas nicht: ${detail}` : 'fehlen Angaben'}` };
}

const DEFAULT_SLUG = 'haushalt';
const DEFAULT_NAME = 'Unser Haushalt';

const isUnset = (value: unknown) => value === undefined || value === null || value === '';

/** APP_PIN as digits. Quotes and blanks around or between them come from pasting and are dropped. */
function readAppPin(env: AppEnv): { pin: string } | { problem: string } | null {
  const raw: unknown = env.APP_PIN;
  if (isUnset(raw)) return null;
  // A variable of type JSON arrives as a number.
  const pin = pinSchema.safeParse(String(raw).replace(/["'`\s]/g, ''));
  return pin.success ? { pin: pin.data } : { problem: 'APP_PIN muss aus 4 bis 8 Ziffern bestehen' };
}

/**
 * Which settings reached the worker – states only, never a value. Shown by /health so a
 * setup can be checked without guessing ("is the variable in the right place?").
 */
export function setupStatus(env: AppEnv) {
  const appPin = readAppPin(env);
  const secret = (value: unknown, absent: string) =>
    isUnset(value) ? absent : typeof value === 'string' && value.length >= 16 ? 'set' : 'too_short';
  return {
    appPin: !appPin ? 'missing' : 'pin' in appPin ? 'set' : 'invalid',
    tenantBootstrap: isUnset(env.TENANT_BOOTSTRAP) ? 'missing' : 'entries' in parseBootstrap(env.TENANT_BOOTSTRAP) ? 'set' : 'invalid',
    sessionSecret: secret(env.SESSION_SECRET, 'generated'),
    dataEncryptionKey: secret(env.DATA_ENCRYPTION_KEY, 'missing'),
    /** Which AI writes new dishes and reads imports: anthropic, workers-ai or builtin (rule-based, no import from text or photos). */
    ai: createLlmProvider(env)?.name ?? 'builtin',
  };
}

/** The household that the single variable APP_PIN stands for; null when APP_PIN is not set. */
function mainHousehold(env: AppEnv): { entry: BootstrapEntries[number] } | { problem: string } | null {
  const appPin = readAppPin(env);
  if (!appPin || 'problem' in appPin) return appPin;
  const slug = (env.HOUSEHOLD_SLUG ?? '').trim().toLowerCase();
  return {
    entry: {
      slug: /^[a-z0-9-]{2,40}$/.test(slug) ? slug : DEFAULT_SLUG,
      name: (env.HOUSEHOLD_NAME ?? '').trim().slice(0, 80) || DEFAULT_NAME,
      pin: appPin.pin,
    },
  };
}

/**
 * Creates households from the configuration (CLAUDE.md §4): APP_PIN is the PIN of the
 * main household, TENANT_BOOTSTRAP optionally lists further ones. Only a PBKDF2 hash of
 * a PIN is stored. A PIN is re-applied only when its variable changed, so a PIN changed
 * in the app is not overwritten later. Runs on every login attempt: for unchanged
 * variables that is one indexed lookup and one HMAC per household.
 */
export async function ensureBootstrap(env: AppEnv, db: Db): Promise<BootstrapStatus> {
  const main = mainHousehold(env);
  const raw: unknown = env.TENANT_BOOTSTRAP;
  if (!main && !raw) return { state: 'missing' };

  const problems: string[] = [];
  let entries: BootstrapEntries = [];
  if (raw) {
    const result = parseBootstrap(raw);
    if ('problem' in result) problems.push(`TENANT_BOOTSTRAP ist ungültig – ${result.problem}`);
    else entries = result.entries;
  }
  if (main && 'problem' in main) problems.push(main.problem);
  // APP_PIN decides for its household, whatever TENANT_BOOTSTRAP says about the same slug.
  if (main && 'entry' in main) entries = [...entries.filter((e) => e.slug !== main.entry.slug), main.entry];
  if (problems.length) {
    // Never log a configured value, only what is wrong with its shape.
    console.error(JSON.stringify({ level: 'error', message: 'household configuration cannot be used', problems }));
  }

  const store = tenantStore(db);
  let pinApplied = false;
  for (const entry of entries) {
    const fingerprint = await hmac(env.SESSION_SECRET, `bootstrap:${entry.slug}:${entry.pin}`);
    const existing = await store.getBySlug(entry.slug);
    if (!existing) {
      const { hash, salt } = await hashPin(entry.pin);
      await store.create({ slug: entry.slug, name: entry.name, pinHash: hash, pinSalt: salt, bootstrapFingerprint: fingerprint });
      pinApplied = true;
    } else if (existing.bootstrapFingerprint !== fingerprint) {
      const { hash, salt } = await hashPin(entry.pin);
      await store.updatePin(existing.id, hash, salt, fingerprint);
      if (existing.name !== entry.name) await store.rename(existing.id, entry.name);
      pinApplied = true;
    }
  }
  // Whoever can set a PIN in Cloudflare is the administrator: waiting times collected with
  // the previous PIN end here, so a new PIN can be used right away.
  if (pinApplied) await throttleStore(db).clearAll();
  return problems.length ? { state: 'invalid', problem: problems.join('; ') } : { state: 'ok' };
}

/** Finds the household a PIN belongs to: the PIN alone identifies it (CLAUDE.md §3). */
export async function findTenantByPin(db: Db, pin: string): Promise<TenantRow | null> {
  let match: TenantRow | null = null;
  // Check every household so the timing does not reveal which one matched.
  for (const tenant of await tenantStore(db).list()) {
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
