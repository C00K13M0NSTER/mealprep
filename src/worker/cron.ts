import { addDays, todayIso, weekStartOf } from '../shared/dates';
import { createDb } from './db/client';
import { ensureMigrated } from './db/migrate';
import { imageStore, tenantStore, throttleStore } from './db/global';
import { createRepos } from './db/repos';
import type { AppEnv } from './env';
import { MAX_RETRIES, SYNC_DEBOUNCE_MS, syncPlanToBring } from './integrations/bring/sync';
import { loadHousehold } from './services/household';
import { generatePlan } from './services/plans';
import { archiveStaleSuggestions, ensurePool, POOL_TARGET, refreshTasteProfile } from './services/suggestions';

/**
 * Cron expression of the weekly preparation run (Saturday 02:00 UTC = Friday night).
 * Must be identical to the entry in wrangler.jsonc: the runtime passes that string back.
 */
export const WEEKLY_CRON = '0 2 * * SAT';

type Outcome = { tenant: string; ok: boolean; detail?: string };

/**
 * Bring! auto-sync: pushes plan changes after the debounce window and retries failed
 * syncs with a growing delay (CLAUDE.md §8.2).
 */
export async function runBringSync(env: AppEnv, now = Date.now()): Promise<Outcome[]> {
  const db = createDb(env.DB);
  const outcomes: Outcome[] = [];
  for (const tenant of await tenantStore(db).list()) {
    const repos = createRepos(db, tenant.id);
    const conn = await repos.bring.get();
    if (!conn?.pendingPlanId || !conn.pendingSince || !conn.autoSync || !conn.listUuid) continue;
    if (conn.retryCount >= MAX_RETRIES) continue;
    // Debounce first, then back off: 5, 10, 20 … minutes between retries.
    const wait = conn.retryCount === 0 ? SYNC_DEBOUNCE_MS : Math.min(6 * 3600_000, 5 * 60_000 * 2 ** (conn.retryCount - 1));
    const reference = conn.retryCount === 0 ? conn.pendingSince : (conn.lastSyncedAt ?? conn.pendingSince);
    if (now - Math.max(reference, conn.pendingSince) < wait) continue;
    try {
      const household = await loadHousehold(db, repos);
      const list = await repos.shopping.getList(conn.pendingPlanId);
      const items = list ? await repos.shopping.items(list.id) : [];
      const result = await syncPlanToBring(env, repos, conn.pendingPlanId, items, household.bringNames);
      outcomes.push({ tenant: tenant.slug, ok: result.ok });
    } catch (error) {
      outcomes.push({ tenant: tenant.slug, ok: false, detail: error instanceof Error ? error.name : 'error' });
    }
  }
  return outcomes;
}

/**
 * Weekly preparation per household (CLAUDE.md §6a pool strategy): archive stale
 * suggestions, refresh the taste profile, refill the pool of new dishes and prepare a
 * draft plan for the coming week if there is none yet.
 */
export async function runWeeklyPreparation(env: AppEnv, today = todayIso()): Promise<Outcome[]> {
  const db = createDb(env.DB);
  const outcomes: Outcome[] = [];
  const nextWeek = addDays(weekStartOf(today), 7);
  for (const tenant of await tenantStore(db).list()) {
    try {
      const repos = createRepos(db, tenant.id);
      const household = await loadHousehold(db, repos);
      if (!household.settings.onboardingDone) continue;
      await archiveStaleSuggestions(repos);
      await refreshTasteProfile(repos, household);
      await ensurePool(env, repos, household, POOL_TARGET, POOL_TARGET);
      if (!(await repos.plans.getByWeek(nextWeek))) await generatePlan(env, db, repos, nextWeek);
      outcomes.push({ tenant: tenant.slug, ok: true });
    } catch (error) {
      outcomes.push({ tenant: tenant.slug, ok: false, detail: error instanceof Error ? error.name : 'error' });
    }
  }
  await throttleStore(db).purgeOlderThan(Date.now() - 7 * 86_400_000);
  await imageStore(db).purgeUnused(Date.now() - 86_400_000);
  return outcomes;
}

export async function handleScheduled(controller: ScheduledController, env: AppEnv): Promise<void> {
  await ensureMigrated(env.DB);
  const outcomes = controller.cron === WEEKLY_CRON ? await runWeeklyPreparation(env) : await runBringSync(env);
  const failed = outcomes.filter((o) => !o.ok);
  if (failed.length) {
    console.error(JSON.stringify({ level: 'error', scope: 'cron', cron: controller.cron, failed }));
  }
}
