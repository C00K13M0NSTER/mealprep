import { decryptSecret, encryptSecret } from '../../crypto';
import type { Repos } from '../../db/repos';
import type { AppEnv } from '../../env';
import { BringClient, BringError, type BringAuth } from './client';
import { planSync, toBringItems, type MappableItem } from './mapper';

/** Delay before a plan change is pushed, so quick successive edits become one sync. */
export const SYNC_DEBOUNCE_MS = 30_000;
export const MAX_RETRIES = 8;

export interface SyncResult {
  ok: boolean;
  message: string;
  added: number;
  removed: number;
  skipped: number;
}

/**
 * Key for the stored Bring! credentials (CLAUDE.md §3 rule 5). It is the one secret the
 * app cannot make up itself: kept next to the data it protects, it would protect nothing.
 */
export function dataKey(env: AppEnv): string {
  if (!env.DATA_ENCRYPTION_KEY) {
    throw new BringError(
      'config',
      'Für Bring! fehlt noch das Secret DATA_ENCRYPTION_KEY (beliebige Zeichenkette, mindestens 16 Zeichen) – ' +
        'zu setzen in Cloudflare beim Worker unter „Settings → Variables and Secrets".',
    );
  }
  return env.DATA_ENCRYPTION_KEY;
}

/** Returns a valid token: cached → refresh → fresh login, and stores it encrypted. */
export async function authenticate(env: AppEnv, repos: Repos, client: BringClient, forceLogin = false): Promise<BringAuth> {
  const conn = await repos.bring.get();
  if (!conn) throw new BringError('auth', 'Bring! ist nicht verbunden.');
  const tenantId = repos.tenantId;
  const key = dataKey(env);

  let cached: BringAuth | null = null;
  if (!forceLogin && conn.tokenEnc) {
    try {
      cached = JSON.parse(await decryptSecret(conn.tokenEnc, key, tenantId)) as BringAuth;
    } catch {
      cached = null;
    }
  }
  if (cached && cached.expiresAt > Date.now()) return cached;

  let auth: BringAuth | null = null;
  if (cached?.refreshToken && !forceLogin) {
    try {
      auth = await client.refresh(cached);
    } catch {
      auth = null;
    }
  }
  if (!auth) {
    const email = await decryptSecret(conn.emailEnc, key, tenantId);
    const password = await decryptSecret(conn.passwordEnc, key, tenantId);
    auth = await client.login(email, password);
  }
  await repos.bring.update({
    userUuid: auth.userUuid,
    tokenEnc: await encryptSecret(JSON.stringify(auth), key, tenantId),
    tokenExpiresAt: auth.expiresAt,
  });
  return auth;
}

/** Runs an authenticated call and retries once with a fresh login if the token was rejected. */
export async function withAuth<T>(
  env: AppEnv,
  repos: Repos,
  client: BringClient,
  action: (auth: BringAuth) => Promise<T>,
): Promise<T> {
  const auth = await authenticate(env, repos, client);
  try {
    return await action(auth);
  } catch (error) {
    if (error instanceof BringError && error.kind === 'auth') {
      return action(await authenticate(env, repos, client, true));
    }
    throw error;
  }
}

/**
 * Pushes the shopping list of a plan to the selected Bring! list (CLAUDE.md §8.2).
 * Idempotent: only articles we set ourselves are updated or removed.
 */
export async function syncPlanToBring(
  env: AppEnv,
  repos: Repos,
  planId: string,
  items: readonly MappableItem[],
  bringNames: ReadonlyMap<string, string>,
  client: BringClient = new BringClient(),
): Promise<SyncResult> {
  const conn = await repos.bring.get();
  if (!conn) return { ok: false, message: 'Bring! ist nicht verbunden.', added: 0, removed: 0, skipped: 0 };
  if (!conn.listUuid) {
    return { ok: false, message: 'Bitte wähle zuerst eine Bring!-Liste aus.', added: 0, removed: 0, skipped: 0 };
  }
  const listUuid = conn.listUuid;

  try {
    const result = await withAuth(env, repos, client, async (auth) => {
      const [current, ours] = await Promise.all([client.getItems(auth, listUuid), repos.bring.syncItems(planId)]);
      const plan = planSync(
        current,
        ours.map((o) => ({ name: o.bringName, specification: o.specification })),
        toBringItems(items, bringNames),
      );
      // One request for everything: a call per article would exceed the free plan's 50 subrequests.
      await client.applyChanges(auth, listUuid, [
        ...plan.remove.map((name) => ({ name, specification: '', operation: 'REMOVE' as const })),
        ...plan.save.map((item) => ({ ...item, operation: 'TO_PURCHASE' as const })),
      ]);
      await repos.bring.replaceSyncItems(
        planId,
        plan.owned.map((o) => ({ bringName: o.name, specification: o.specification })),
      );
      return plan;
    });

    const message =
      `${result.save.length} Artikel gesendet` +
      (result.remove.length ? `, ${result.remove.length} entfernt` : '') +
      (result.skipped.length ? `, ${result.skipped.length} standen schon auf eurer Liste` : '') +
      '.';
    await repos.bring.update({
      lastSyncedAt: Date.now(),
      lastStatus: 'ok',
      lastMessage: message,
      pendingPlanId: null,
      pendingSince: null,
      retryCount: 0,
    });
    await repos.bring.log('ok', message);
    return { ok: true, message, added: result.save.length, removed: result.remove.length, skipped: result.skipped.length };
  } catch (error) {
    const message =
      error instanceof BringError
        ? error.kind === 'auth'
          ? 'Bring! hat die Anmeldung abgelehnt. Bitte verbinde Bring! in den Einstellungen neu.'
          : error.kind === 'config'
            ? error.message
            : `${error.message} Wir versuchen es automatisch erneut.`
        : 'Die Synchronisation mit Bring! ist fehlgeschlagen. Wir versuchen es automatisch erneut.';
    await repos.bring.update({
      lastStatus: 'error',
      lastMessage: message,
      pendingPlanId: planId,
      pendingSince: conn.pendingSince ?? Date.now(),
      retryCount: conn.retryCount + 1,
    });
    await repos.bring.log('error', message);
    if (!(error instanceof BringError)) {
      console.error(JSON.stringify({ level: 'error', scope: 'bring-sync', name: error instanceof Error ? error.name : 'unknown' }));
    }
    return { ok: false, message, added: 0, removed: 0, skipped: 0 };
  }
}

/** Marks a plan as waiting for the debounced auto-sync. */
export async function markPending(repos: Repos, planId: string): Promise<void> {
  const conn = await repos.bring.get();
  if (!conn || !conn.autoSync || !conn.listUuid) return;
  await repos.bring.update({ pendingPlanId: planId, pendingSince: Date.now() });
}
