import {
  buildFilterContext,
  buildPrepSession,
  computeWeekCost,
  entryKey,
  householdServings,
  passesHardFilters,
  planWeek,
  suggestAlternatives,
  weekSlots,
  type LockedEntry,
  type PlannedEntry,
  type PlanRequest,
  type PrepSession,
} from '../../planner';
import { isValidIsoDate, weekdayIndex, weekStartOf } from '../../shared/dates';
import type { SlotKey } from '../../shared/domain';
import type { NutritionDayDto, PlanDto, PlanEntryDto, SwapAlternativeDto } from '../../shared/types';
import { newId } from '../crypto';
import type { Db } from '../db/client';
import type { EntryRow, PlanRow, Repos } from '../db/repos';
import type { AppEnv } from '../env';
import { markPending } from '../integrations/bring/sync';
import { badRequest, notFound } from '../middleware/errors';
import { buildRecipePool, loadHousehold, loadRecipePool, poolReads, type HouseholdContext, type RecipePool } from './household';
import { toCardDto } from './recipes';
import { regenerateShoppingList } from './shopping';
import { ensurePool, generateIntoPool } from './suggestions';

export function assertWeekStart(weekStart: string): void {
  if (!isValidIsoDate(weekStart) || weekStartOf(weekStart) !== weekStart) {
    throw badRequest('Die Woche muss an einem Montag beginnen.');
  }
}

const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;

/** Recipe pool and plan entries in one D1 round trip. */
export async function loadPoolWithEntries(
  repos: Repos,
  household: HouseholdContext,
  planId: string,
  weekStart: string,
): Promise<{ pool: RecipePool; entries: EntryRow[] }> {
  const options = { excludePlanId: planId, referenceWeek: weekStart };
  const [stored, signals, lastPlanned, entries] = await repos.read([...poolReads(repos, options), repos.plans.entriesRead(planId)]);
  return { pool: buildRecipePool(household, [stored, signals, lastPlanned], options), entries };
}

function toPlannedEntries(entries: readonly EntryRow[]): PlannedEntry[] {
  const keyById = new Map(entries.map((e) => [e.id, entryKey(e)]));
  return entries.map((e) => ({
    date: e.date,
    slot: e.slot,
    recipeId: e.recipeId,
    servings: e.servings,
    locked: e.locked,
    leftoverOf: e.leftoverOf ? (keyById.get(e.leftoverOf) ?? null) : null,
    reason: e.reason ?? '',
    costCents: 0,
    score: 0,
  }));
}

function planRequest(
  household: HouseholdContext,
  pool: RecipePool,
  taste: PlanRequest['taste'],
  weekStart: string,
  seed: number,
  locked: LockedEntry[],
): PlanRequest {
  return {
    weekStart,
    seed,
    settings: household.settings,
    members: household.plannerMembers,
    recipes: pool.planner,
    locked,
    taste,
  };
}

/** Assembles the plan DTO with costs, statistics and hints. */
export async function buildPlanDto(
  repos: Repos,
  household: HouseholdContext,
  pool: RecipePool,
  plan: PlanRow,
  entries: readonly EntryRow[],
  extraNotices: string[] = [],
): Promise<PlanDto> {
  const titles = new Map(pool.stored.map((r) => [r.id, r.title]));
  const usable = entries.filter((e) => pool.plannerById.has(e.recipeId) && pool.storedById.has(e.recipeId));
  const cost = computeWeekCost(
    usable.map((e) => ({ key: e.id, recipe: pool.plannerById.get(e.recipeId)!, servings: e.servings })),
  );

  const dtoEntries: PlanEntryDto[] = usable.map((e) => ({
    id: e.id,
    date: e.date,
    slot: e.slot,
    servings: e.servings,
    locked: e.locked,
    cooked: e.cooked,
    leftoverOf: e.leftoverOf,
    reason: e.reason,
    costCents: cost.perEntry.get(e.id) ?? 0,
    recipe: toCardDto(pool.storedById.get(e.recipeId)!, pool.plannerById.get(e.recipeId)!, titles),
  }));

  let kcal = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  let counted = 0;
  for (const entry of dtoEntries) {
    const r = entry.recipe;
    if (r.kcal === null || r.proteinG === null || r.carbsG === null || r.fatG === null) continue;
    kcal += r.kcal;
    protein += r.proteinG * 4;
    carbs += r.carbsG * 4;
    fat += r.fatG * 9;
    counted++;
  }
  const macroTotal = protein + carbs + fat;
  const pct = (v: number) => (macroTotal > 0 ? Math.round((v / macroTotal) * 100) : null);

  const notices = [...extraNotices];
  const filter = buildFilterContext(household.settings, household.plannerMembers);
  const conflicts = dtoEntries.filter((e) => !passesHardFilters(pool.plannerById.get(e.recipe.id)!, filter));
  if (conflicts.length) {
    notices.push(
      `${conflicts.map((c) => `„${c.recipe.title}"`).join(', ')} passt nicht mehr zu euren Vorlieben – am besten tauschen.`,
    );
  }
  const shoppingCount = (await repos.shopping.listWithItems(plan.id))?.items.filter((i) => i.checked === 0).length ?? 0;

  return {
    id: plan.id,
    weekStart: plan.weekStart,
    status: plan.status,
    seed: plan.seed,
    entries: dtoEntries,
    stats: {
      totalCostCents: cost.totalCents,
      budgetCents: plan.budgetCents,
      budgetPct: plan.budgetCents > 0 ? Math.round((cost.totalCents / plan.budgetCents) * 100) : 0,
      avgKcal: counted ? Math.round(kcal / counted) : null,
      proteinPct: pct(protein),
      carbsPct: pct(carbs),
      fatPct: pct(fat),
      favorites: dtoEntries.filter((e) => e.recipe.status === 'library' && !e.leftoverOf).length,
      suggestions: dtoEntries.filter((e) => e.recipe.status === 'suggested' && !e.leftoverOf).length,
    },
    mainStore: household.settings.mainStore,
    mainStoreBranch: (household.settings.mainStore && household.settings.storeBranches[household.settings.mainStore]) || null,
    shoppingCount,
    notices,
  };
}

/** Everything that has to happen after a plan changed: new shopping list, debounced Bring! sync. */
async function afterPlanChange(repos: Repos, household: HouseholdContext, pool: RecipePool, plan: PlanRow): Promise<EntryRow[]> {
  const entries = await repos.plans.entries(plan.id);
  await regenerateShoppingList(repos, household, pool, plan.id, entries);
  if (plan.status === 'confirmed') await markPending(repos, plan.id);
  return entries;
}

export async function getPlan(db: Db, repos: Repos, weekStart: string): Promise<PlanDto | null> {
  assertWeekStart(weekStart);
  const plan = await repos.plans.getByWeek(weekStart);
  if (!plan) return null;
  const household = await loadHousehold(db, repos);
  const { pool, entries } = await loadPoolWithEntries(repos, household, plan.id, weekStart);
  return buildPlanDto(repos, household, pool, plan, entries);
}

/**
 * Plans (or re-plans) a week. Locked and already cooked dishes stay; everything else is
 * chosen anew with a fresh seed that is stored so the plan can be reproduced.
 */
export async function generatePlan(env: AppEnv, db: Db, repos: Repos, weekStart: string): Promise<PlanDto> {
  assertWeekStart(weekStart);
  const household = await loadHousehold(db, repos);
  const existing = await repos.plans.getByWeek(weekStart);
  const previousEntries = existing ? await repos.plans.entries(existing.id) : [];
  const kept = previousEntries.filter((e) => (e.locked || e.cooked) && !e.leftoverOf);

  // Make sure there are enough new dishes: the share the "Bewährt ↔ Neues" slider asks for,
  // and every slot the library cannot fill (a new household has no favourites yet).
  const openSlots = Math.max(0, weekSlots({ weekStart, settings: household.settings }).length - kept.length);
  const bySlider = Math.round((openSlots * (100 - household.settings.favoritesRatio)) / 100);
  const shortage = openSlots - (await repos.recipes.count('library'));
  const wantNew = Math.max(bySlider, shortage);
  if (wantNew > 0) {
    // Spare candidates so "Tauschen" and budget repair have something to work with.
    await ensurePool(env, repos, household, wantNew + (shortage > bySlider ? 1 : 2));
  }

  const options = { excludePlanId: existing?.id ?? null, referenceWeek: weekStart };
  const [stored, signals, lastPlanned, storedTaste] = await repos.read([...poolReads(repos, options), repos.taste.read()]);
  const pool = buildRecipePool(household, [stored, signals, lastPlanned], options);
  const taste = storedTaste.profile;
  const seed = randomSeed();
  const result = planWeek(
    planRequest(
      household,
      pool,
      taste,
      weekStart,
      seed,
      kept.map((e) => ({ date: e.date, slot: e.slot, recipeId: e.recipeId, servings: e.servings })),
    ),
  );

  const plan =
    existing ??
    (await repos.plans.create({ weekStart, seed, budgetCents: household.settings.weeklyBudgetCents }));
  if (existing) await repos.plans.update(plan.id, { seed, budgetCents: household.settings.weeklyBudgetCents });

  const keptByKey = new Map(kept.map((e) => [entryKey(e), e]));
  const idByKey = new Map(result.entries.map((e) => [entryKey(e), keptByKey.get(entryKey(e))?.id ?? newId()]));
  await repos.plans.replaceEntries(
    plan.id,
    result.entries.map((e) => {
      const previous = keptByKey.get(entryKey(e));
      return {
        id: idByKey.get(entryKey(e)),
        date: e.date,
        slot: e.slot,
        recipeId: e.recipeId,
        servings: e.servings,
        locked: previous?.locked ?? false,
        cooked: previous?.cooked ?? false,
        leftoverOf: e.leftoverOf ? (idByKey.get(e.leftoverOf) ?? null) : null,
        reason: previous?.reason ?? e.reason,
      };
    }),
  );

  const current: PlanRow = { ...plan, seed, budgetCents: household.settings.weeklyBudgetCents };
  const entries = await afterPlanChange(repos, household, pool, current);
  return buildPlanDto(repos, household, pool, current, entries, result.notices);
}

interface EntryContext {
  household: HouseholdContext;
  pool: RecipePool;
  plan: PlanRow;
  entry: EntryRow;
  entries: EntryRow[];
}

async function loadEntryContext(db: Db, repos: Repos, entryId: string): Promise<EntryContext> {
  const entry = await repos.plans.getEntry(entryId);
  if (!entry) throw notFound('Das Gericht');
  const plan = await repos.plans.getById(entry.planId);
  if (!plan) throw notFound('Der Wochenplan');
  const household = await loadHousehold(db, repos);
  return { household, plan, entry, ...(await loadPoolWithEntries(repos, household, plan.id, plan.weekStart)) };
}

async function finish(repos: Repos, ctx: EntryContext): Promise<PlanDto> {
  const entries = await afterPlanChange(repos, ctx.household, ctx.pool, ctx.plan);
  return buildPlanDto(repos, ctx.household, ctx.pool, ctx.plan, entries);
}

/** "Tauschen": three alternatives, at least one favourite and one new dish when available. */
export async function swapAlternatives(
  env: AppEnv,
  db: Db,
  repos: Repos,
  entryId: string,
  wish: string | undefined,
): Promise<SwapAlternativeDto[]> {
  let ctx = await loadEntryContext(db, repos, entryId);
  const used = new Set(ctx.entries.map((e) => e.recipeId));
  const freeSuggestions = ctx.pool.planner.filter((r) => r.status === 'suggested' && !used.has(r.id)).length;
  // A free-text wish is the one case that generates live (CLAUDE.md §6a pool strategy).
  if (wish || freeSuggestions === 0) {
    const plannedTitles = ctx.entries.map((e) => ctx.pool.storedById.get(e.recipeId)?.title).filter((t): t is string => !!t);
    await generateIntoPool(env, repos, ctx.household, { count: wish ? 2 : 3, wish, plannedTitles });
    ctx = await loadEntryContext(db, repos, entryId);
  }
  const taste = (await repos.taste.get()).profile;
  const request = planRequest(ctx.household, ctx.pool, taste, ctx.plan.weekStart, ctx.plan.seed, []);
  const titles = new Map(ctx.pool.stored.map((r) => [r.id, r.title]));
  return suggestAlternatives(request, toPlannedEntries(ctx.entries), entryKey(ctx.entry), { wish, count: 3 }).flatMap((alt) => {
    const stored = ctx.pool.storedById.get(alt.recipeId);
    const planner = ctx.pool.plannerById.get(alt.recipeId);
    return stored && planner ? [{ recipe: toCardDto(stored, planner, titles), reason: alt.reason, costCents: alt.costCents }] : [];
  });
}

export async function applySwap(
  db: Db,
  repos: Repos,
  entryId: string,
  recipeId: string,
  reason: string | null,
  wish: string | null,
): Promise<PlanDto> {
  const ctx = await loadEntryContext(db, repos, entryId);
  if (!ctx.pool.storedById.has(recipeId)) throw notFound('Das Rezept');
  if (recipeId !== ctx.entry.recipeId) {
    await repos.feedback.addFeedback({ planEntryId: entryId, recipeId: ctx.entry.recipeId, action: 'swapped', reason: wish });
    await repos.plans.updateEntry(entryId, { recipeId, reason, cooked: false });
    for (const dependent of ctx.entries.filter((e) => e.leftoverOf === entryId)) {
      await repos.plans.updateEntry(dependent.id, { recipeId });
    }
  }
  return finish(repos, ctx);
}

export async function patchEntry(
  db: Db,
  repos: Repos,
  entryId: string,
  patch: { locked?: boolean; servings?: number },
): Promise<PlanDto> {
  const ctx = await loadEntryContext(db, repos, entryId);
  if (patch.locked !== undefined && patch.locked !== ctx.entry.locked) {
    await repos.plans.updateEntry(entryId, { locked: patch.locked });
    if (patch.locked) await repos.feedback.addFeedback({ planEntryId: entryId, recipeId: ctx.entry.recipeId, action: 'locked' });
  }
  if (patch.servings !== undefined) await repos.plans.updateEntry(entryId, { servings: patch.servings });
  return finish(repos, ctx);
}

export async function removeEntry(db: Db, repos: Repos, entryId: string): Promise<PlanDto> {
  const ctx = await loadEntryContext(db, repos, entryId);
  await repos.feedback.addFeedback({ planEntryId: entryId, recipeId: ctx.entry.recipeId, action: 'removed' });
  await repos.plans.removeEntry(entryId);
  return finish(repos, ctx);
}

/**
 * "Selbst planen" for a week that already has a plan: takes every dish off it except the
 * locked and the cooked ones (and their leftover meals), so the household can fill the
 * days by hand. Unlike removing a single dish this is no verdict on the dishes, so
 * nothing is recorded for the taste profile.
 */
export async function clearPlan(db: Db, repos: Repos, weekStart: string): Promise<PlanDto> {
  assertWeekStart(weekStart);
  const plan = await repos.plans.getByWeek(weekStart);
  if (!plan) throw notFound('Der Wochenplan');
  const household = await loadHousehold(db, repos);
  const { pool, entries } = await loadPoolWithEntries(repos, household, plan.id, weekStart);
  const kept = new Set(entries.filter((entry) => entry.locked || entry.cooked).map((entry) => entry.id));
  await repos.plans.replaceEntries(
    plan.id,
    entries.filter((entry) => kept.has(entry.id) || (entry.leftoverOf !== null && kept.has(entry.leftoverOf))),
  );
  const remaining = await afterPlanChange(repos, household, pool, plan);
  return buildPlanDto(repos, household, pool, plan, remaining);
}

export async function addEntry(
  db: Db,
  repos: Repos,
  weekStart: string,
  input: { date: string; slot: SlotKey; recipeId: string },
): Promise<PlanDto> {
  assertWeekStart(weekStart);
  if (weekStartOf(input.date) !== weekStart) throw badRequest('Das Datum liegt nicht in dieser Woche.');
  const household = await loadHousehold(db, repos);
  const existing = await repos.plans.getByWeek(weekStart);
  const pool = await loadRecipePool(repos, household, { excludePlanId: existing?.id ?? null, referenceWeek: weekStart });
  // Checked before a plan is created, so a refused request leaves no empty plan behind.
  if (!pool.storedById.has(input.recipeId)) throw notFound('Das Rezept');
  const plan = existing ?? (await repos.plans.create({ weekStart, seed: randomSeed(), budgetCents: household.settings.weeklyBudgetCents }));
  const entries = await repos.plans.entries(plan.id);
  const occupied = entries.find((e) => e.date === input.date && e.slot === input.slot);
  if (occupied) {
    await repos.plans.updateEntry(occupied.id, { recipeId: input.recipeId, reason: 'Von euch ausgewählt.', cooked: false });
  } else {
    await repos.plans.addEntry(plan.id, {
      date: input.date,
      slot: input.slot,
      recipeId: input.recipeId,
      servings: householdServings(household.plannerMembers),
      reason: 'Von euch ausgewählt.',
    });
  }
  const updated = await afterPlanChange(repos, household, pool, plan);
  return buildPlanDto(repos, household, pool, plan, updated);
}

/** "Als gekocht markieren + Bewerten": the rating feeds future planning. */
export async function markCooked(
  db: Db,
  repos: Repos,
  entryId: string,
  rating: 1 | -1 | null,
  memberId: string | null,
): Promise<{ plan: PlanDto; offerAdopt: boolean }> {
  const ctx = await loadEntryContext(db, repos, entryId);
  await repos.plans.updateEntry(entryId, { cooked: true });
  await repos.feedback.addRating(ctx.entry.recipeId, memberId, rating ?? 0);
  await repos.feedback.addFeedback({ planEntryId: entryId, recipeId: ctx.entry.recipeId, action: 'cooked' });
  const recipe = ctx.pool.storedById.get(ctx.entry.recipeId);
  const household = ctx.household;
  // Reload so the DTO reflects the new rating.
  const { pool, entries } = await loadPoolWithEntries(repos, household, ctx.plan.id, ctx.plan.weekStart);
  return {
    plan: await buildPlanDto(repos, household, pool, ctx.plan, entries),
    offerAdopt: rating === 1 && recipe?.status === 'suggested',
  };
}

export async function confirmPlan(db: Db, repos: Repos, planId: string): Promise<{ plan: PlanDto; row: PlanRow }> {
  const plan = await repos.plans.getById(planId);
  if (!plan) throw notFound('Der Wochenplan');
  await repos.plans.update(planId, { status: 'confirmed', confirmedAt: Date.now() });
  const row: PlanRow = { ...plan, status: 'confirmed', confirmedAt: Date.now() };
  const household = await loadHousehold(db, repos);
  const { pool, entries } = await loadPoolWithEntries(repos, household, planId, plan.weekStart);
  await regenerateShoppingList(repos, household, pool, planId, entries);
  return { plan: await buildPlanDto(repos, household, pool, row, entries), row };
}

/** Data for the "Vorkoch-Session" view. */
export async function prepSession(db: Db, repos: Repos, weekStart: string): Promise<PrepSession | null> {
  assertWeekStart(weekStart);
  const plan = await repos.plans.getByWeek(weekStart);
  if (!plan) return null;
  const household = await loadHousehold(db, repos);
  const { pool, entries: allEntries } = await loadPoolWithEntries(repos, household, plan.id, weekStart);
  const entries = allEntries.filter((e) => !e.leftoverOf && !e.cooked);
  const extraServings = new Map<string, number>();
  for (const e of allEntries) {
    if (e.leftoverOf) extraServings.set(e.leftoverOf, (extraServings.get(e.leftoverOf) ?? 0) + e.servings);
  }
  return buildPrepSession(
    entries.flatMap((e) => {
      const recipe = pool.plannerById.get(e.recipeId);
      if (!recipe) return [];
      return [
        {
          id: recipe.id,
          title: recipe.title,
          date: e.date,
          servings: e.servings + (extraServings.get(e.id) ?? 0),
          recipeServings: recipe.servings,
          keepsDays: recipe.keepsDays,
          mealPrepFriendly: recipe.mealPrepFriendly,
          totalMin: recipe.totalMin,
          ingredients: recipe.ingredients.flatMap((i) => {
            const item = i.ingredientId ? household.catalog.index.byId.get(i.ingredientId) : undefined;
            return item
              ? [{ ingredientId: item.id, name: item.name, baseQty: i.baseQty, baseUnit: item.defaultUnit, role: i.role, pantry: i.pantry }]
              : [];
          }),
        },
      ];
    }),
    weekStart,
  );
}

/** Nutrition per day of a planned week (per person, i.e. one serving of each meal). */
export async function nutritionByDay(db: Db, repos: Repos, weekStart: string): Promise<NutritionDayDto[]> {
  const plan = await getPlan(db, repos, weekStart);
  if (!plan) return [];
  const days = new Map<string, NutritionDayDto>();
  for (const entry of plan.entries) {
    const r = entry.recipe;
    const day = days.get(entry.date) ?? { date: entry.date, kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 };
    day.kcal += r.kcal ?? 0;
    day.proteinG += r.proteinG ?? 0;
    day.carbsG += r.carbsG ?? 0;
    day.fatG += r.fatG ?? 0;
    days.set(entry.date, day);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export { weekdayIndex };
