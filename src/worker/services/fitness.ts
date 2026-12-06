import { buildFitnessWeek, calculateTargets, weekShoppingGrams, type PlannedMeal } from '../../fitness';
import { buildFilterContext } from '../../planner';
import type { CatalogIngredient } from '../../shared/catalog';
import { addDays } from '../../shared/dates';
import type { FitnessProfile } from '../../shared/schemas';
import type { FitnessDto, MemberDto } from '../../shared/types';
import { roundShoppingQty } from '../../shared/units';
import type { Db } from '../db/client';
import type { NewShoppingItem, PlanRow, Repos } from '../db/repos';
import { markPending } from '../integrations/bring/sync';
import { badRequest, notFound } from '../middleware/errors';
import { loadHousehold, type HouseholdContext } from './household';
import { assertWeekStart, loadPoolWithEntries } from './plans';
import { MANUAL_SOURCE, regenerateShoppingList } from './shopping';

/** Marks shopping items that come from a person's fitness plan, so a new plan replaces the old ones. */
export const fitnessSource = (memberId: string) => `fitness:${memberId}`;

/** The plan is made for adults; children get no calorie targets. */
function adultMember(household: HouseholdContext, memberId: string): MemberDto {
  const member = household.members.find((m) => m.id === memberId);
  if (!member) throw notFound('Die Person');
  if (member.kind !== 'adult') throw badRequest('Für Kinder erstellen wir keinen Fitness-Plan.');
  return member;
}

interface FitnessView {
  dto: FitnessDto;
  household: HouseholdContext;
  plan: PlanRow | null;
}

async function loadFitness(db: Db, repos: Repos, memberId: string, weekStart: string): Promise<FitnessView> {
  assertWeekStart(weekStart);
  const [household, stored, plan] = await Promise.all([loadHousehold(db, repos), repos.fitness.get(memberId), repos.plans.getByWeek(weekStart)]);
  const member = adultMember(household, memberId);
  const base = { member: { id: member.id, name: member.name, kind: member.kind }, weekStart, hasPlan: !!plan };
  if (!stored) return { dto: { ...base, profile: null, targets: null, days: [] }, household, plan };

  const targets = calculateTargets(stored.profile);
  const planned = new Map<string, PlannedMeal[]>();
  if (plan) {
    const { pool, entries } = await loadPoolWithEntries(repos, household, plan.id, weekStart);
    for (const entry of entries) {
      const recipe = pool.plannerById.get(entry.recipeId);
      if (!recipe) continue;
      const known = recipe.kcal !== null && recipe.proteinG !== null;
      // One serving is the portion of an adult with factor 1; this person eats their own share of it.
      const share = member.portionFactor;
      const meals = planned.get(entry.date) ?? [];
      meals.push({
        slot: entry.slot,
        recipeId: recipe.id,
        title: recipe.title,
        macros: known
          ? {
              kcal: (recipe.kcal ?? 0) * share,
              proteinG: (recipe.proteinG ?? 0) * share,
              carbsG: (recipe.carbsG ?? 0) * share,
              fatG: (recipe.fatG ?? 0) * share,
            }
          : null,
      });
      planned.set(entry.date, meals);
    }
  }

  const filter = buildFilterContext(household.settings, household.plannerMembers.filter((m) => m.id === memberId));
  const isAllowed = (item: CatalogIngredient) => {
    const name = item.name.toLowerCase();
    return (
      !item.tags.some((tag) => filter.forbiddenTags.has(tag)) &&
      !filter.dislikedIngredientIds.has(item.id) &&
      !filter.dislikedTerms.some((term) => name.includes(term))
    );
  };
  const days = buildFitnessWeek({
    targets,
    meals: stored.profile.meals,
    days: Array.from({ length: 7 }, (_, index) => {
      const date = addDays(weekStart, index);
      return { date, planned: planned.get(date) ?? [] };
    }),
    catalog: household.catalog.index.byId,
    isAllowed,
    kosher: filter.kosher,
    seed: stored.seed,
    swaps: stored.swaps,
  });

  return {
    dto: {
      ...base,
      profile: stored.profile,
      targets,
      days: days.map((day) => ({
        ...day,
        meals: day.meals.map(({ ideaKey: _ideaKey, ...meal }) => meal),
      })),
    },
    household,
    plan,
  };
}

export async function getFitness(db: Db, repos: Repos, memberId: string, weekStart: string): Promise<FitnessDto> {
  return (await loadFitness(db, repos, memberId, weekStart)).dto;
}

export async function saveFitnessProfile(db: Db, repos: Repos, memberId: string, weekStart: string, profile: FitnessProfile): Promise<FitnessDto> {
  adultMember(await loadHousehold(db, repos), memberId);
  if (!(await repos.fitness.save(memberId, profile))) throw notFound('Die Person');
  return getFitness(db, repos, memberId, weekStart);
}

/** "Anderer Vorschlag" for one meal of one day. */
export async function swapFitnessMeal(db: Db, repos: Repos, memberId: string, weekStart: string, date: string, slot: string): Promise<FitnessDto> {
  assertWeekStart(weekStart);
  if (date < weekStart || date > addDays(weekStart, 6)) throw badRequest('Der Tag gehört nicht zu dieser Woche.');
  await repos.fitness.swap(memberId, `${date}|${slot}`);
  return getFitness(db, repos, memberId, weekStart);
}

/**
 * Puts what the suggestions of the week need onto the shopping list of that week.
 * Items of an earlier fitness plan of the same person are replaced, everything else stays.
 */
export async function addFitnessToShopping(db: Db, repos: Repos, memberId: string, weekStart: string): Promise<{ added: number }> {
  const { dto, household, plan } = await loadFitness(db, repos, memberId, weekStart);
  if (!dto.profile) throw badRequest('Bitte zuerst den Rechner ausfüllen.');
  if (!plan) throw badRequest('Für diese Woche gibt es noch keinen Wochenplan – die Einkaufsliste gehört zum Plan.');

  const source = fitnessSource(memberId);
  const items: NewShoppingItem[] = [];
  for (const [ingredientId, grams] of weekShoppingGrams(dto.days)) {
    const item = household.catalog.index.byId.get(ingredientId);
    if (!item || household.deps.pantry.has(ingredientId)) continue;
    const baseQty = item.defaultUnit === 'stk' ? grams / (item.gramsPerPiece || grams) : grams;
    const price = household.deps.prices.get(ingredientId);
    const packages = price && price.packageSize > 0 ? Math.max(1, Math.ceil(baseQty / price.packageSize - 1e-9)) : 0;
    items.push({
      // Not linked to the catalog on purpose: a plan dish with the same ingredient keeps its own line.
      ingredientId: null,
      name: item.name,
      qty: roundShoppingQty(baseQty, item.defaultUnit),
      unit: item.defaultUnit,
      category: item.category,
      checked: 0,
      costCents: packages * (price?.priceCents ?? 0),
      sourceRecipeIds: [MANUAL_SOURCE, source],
    });
  }

  let existing = await repos.shopping.listWithItems(plan.id);
  if (!existing) {
    // The plan's own list was never built: do that first so it is not replaced by ours.
    const { pool, entries } = await loadPoolWithEntries(repos, household, plan.id, weekStart);
    await regenerateShoppingList(repos, household, pool, plan.id, entries);
    existing = await repos.shopping.listWithItems(plan.id);
  }
  const kept = (existing?.items ?? []).filter((i) => !i.sourceRecipeIds.includes(source)).map(({ listId: _listId, ...rest }) => rest);
  await repos.shopping.save(plan.id, [...kept, ...items], existing?.list.id ?? null);
  if (plan.status === 'confirmed') await markPending(repos, plan.id);
  return { added: items.length };
}
