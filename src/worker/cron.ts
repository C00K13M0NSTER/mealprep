import { addDays, todayIso, weekdayIndex, weekStartOf } from '../shared/dates';
import { createDb } from './db/client';
import { ensureMigrated } from './db/migrate';
import { bringQueue, imageStore, tenantStore, throttleStore } from './db/global';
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

/*
 * Cloudflare's free plan allows 50 D1 queries and 10 ms of CPU time per invocation. A cron
 * run therefore does a bounded amount of work and leaves the rest to the next run five
 * minutes later, instead of looping over every household at once.
 */
/** One Bring! sync costs about ten D1 queries. */
const MAX_SYNCS_PER_RUN = 3;
/** Preparing one household (new dishes plus a draft plan) costs about 25 D1 queries. */
const PREPARATIONS_PER_RUN = 1;

type Outcome = { tenant: string; ok: boolean; detail?: string };

/**
 * Bring! auto-sync: pushes plan changes after the debounce window and retries failed
 * syncs with a growing delay (CLAUDE.md §8.2).
 */
export async function runBringSync(env: AppEnv, now = Date.now()): Promise<Outcome[]> {
  const db = createDb(env.DB);
  const due = (await bringQueue(db).pending()).filter((conn) => {
    if (!conn.pendingSince || conn.retryCount >= MAX_RETRIES) return false;
    // Debounce first, then back off: 5, 10, 20 … minutes between retries.
    const wait = conn.retryCount === 0 ? SYNC_DEBOUNCE_MS : Math.min(6 * 3600_000, 5 * 60_000 * 2 ** (conn.retryCount - 1));
    const reference = conn.retryCount === 0 ? conn.pendingSince : (conn.lastSyncedAt ?? conn.pendingSince);
    return now - Math.max(reference, conn.pendingSince) >= wait;
  });

  const outcomes: Outcome[] = [];
  for (const { tenantId, slug, pendingPlanId } of due.slice(0, MAX_SYNCS_PER_RUN)) {
    if (!pendingPlanId) continue;
    try {
      const repos = createRepos(db, tenantId);
      const household = await loadHousehold(db, repos);
      const list = await repos.shopping.listWithItems(pendingPlanId);
      const result = await syncPlanToBring(env, repos, pendingPlanId, list?.items ?? [], household.bringNames);
      outcomes.push({ tenant: slug, ok: result.ok });
    } catch (error) {
      outcomes.push({ tenant: slug, ok: false, detail: error instanceof Error ? error.name : 'error' });
    }
  }
  return outcomes;
}

/**
 * Weekly preparation per household (CLAUDE.md §6a pool strategy): archive stale
 * suggestions, refresh the taste profile, refill the pool of new dishes and prepare a
 * draft plan for the coming week if there is none yet. Handles at most `limit`
 * households that were not prepared for that week yet.
 */
export async function runWeeklyPreparation(env: AppEnv, today = todayIso(), limit = PREPARATIONS_PER_RUN): Promise<Outcome[]> {
  const db = createDb(env.DB);
  const store = tenantStore(db);
  const outcomes: Outcome[] = [];
  const nextWeek = addDays(weekStartOf(today), 7);
  const waiting = (await store.list()).filter((tenant) => tenant.preparedWeek !== nextWeek);
  for (const tenant of waiting.slice(0, limit)) {
    // Claimed before the work starts: overlapping runs skip it, and a household whose
    // preparation fails is reported once instead of being retried every five minutes.
    if (!(await store.claimPreparation(tenant.id, nextWeek))) continue;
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
  return outcomes;
}

/** Removes data nobody needs any more: old login throttle entries and unused images. */
export async function runHousekeeping(env: AppEnv, now = Date.now()): Promise<void> {
  const db = createDb(env.DB);
  await throttleStore(db).purgeOlderThan(now - 7 * 86_400_000);
  await imageStore(db).purgeUnused(now - 86_400_000);
}

export async function handleScheduled(controller: ScheduledController, env: AppEnv): Promise<void> {
  await ensureMigrated(env.DB);
  let outcomes: Outcome[];
  if (controller.cron === WEEKLY_CRON) {
    outcomes = await runWeeklyPreparation(env);
    await runHousekeeping(env);
  } else {
    outcomes = await runBringSync(env);
    // Households the weekly run did not get to are prepared over the weekend, one per quiet run.
    if (!outcomes.length && weekdayIndex(todayIso()) >= 5) outcomes = await runWeeklyPreparation(env);
  }
  const failed = outcomes.filter((o) => !o.ok);
  if (failed.length) {
    console.error(JSON.stringify({ level: 'error', scope: 'cron', cron: controller.cron, failed }));
  }
}
