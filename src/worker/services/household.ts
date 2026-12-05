import {
  NO_SIGNALS,
  toPlannerRecipe,
  type BuildDeps,
  type PlannerMember,
  type PlannerRecipe,
  type PriceInfo,
} from '../../planner';
import type { CatalogIngredient } from '../../shared/catalog';
import { todayIso, weeksBetween } from '../../shared/dates';
import { STORES } from '../../shared/domain';
import type { Settings, TasteProfile } from '../../shared/schemas';
import type { MemberDto } from '../../shared/types';
import { loadCatalog, type Catalog } from '../db/global';
import type { Db } from '../db/client';
import type { Repos, StoredRecipe } from '../db/repos';
import type { RecipeFeedbackSignals } from '../db/repos/misc';

/** Everything the planner, the suggestion generator and the DTO mappers need for one household. */
export interface HouseholdContext {
  catalog: Catalog;
  settings: Settings;
  members: MemberDto[];
  plannerMembers: PlannerMember[];
  deps: BuildDeps;
  /** Bring! article names after tenant overrides. */
  bringNames: Map<string, string>;
}

export function effectivePrices(
  catalog: readonly CatalogIngredient[],
  store: string | null,
  tenantPrices: readonly { store: string; ingredientId: string; packageSize: number; priceCents: number }[],
): Map<string, PriceInfo> {
  const factor = STORES.find((s) => s.key === store)?.priceFactor ?? 1;
  const prices = new Map<string, PriceInfo>();
  for (const item of catalog) {
    prices.set(item.id, { packageSize: item.packageSize, priceCents: Math.round(item.priceCents * factor) });
  }
  for (const price of tenantPrices) {
    if (store && price.store !== store) continue;
    prices.set(price.ingredientId, { packageSize: price.packageSize, priceCents: price.priceCents });
  }
  return prices;
}

export async function loadHousehold(db: Db, repos: Repos): Promise<HouseholdContext> {
  const [catalog, [settings, members, pantryIds, tenantPrices, overrides]] = await Promise.all([
    loadCatalog(db),
    repos.read([
      repos.settings.read(),
      repos.members.listRead(),
      repos.pantry.idsRead(),
      repos.prices.listRead(),
      repos.overrides.listRead(),
    ]),
  ]);
  const pantry = new Set(pantryIds ?? catalog.items.filter((i) => i.pantryDefault).map((i) => i.id));
  const bringNames = new Map(catalog.items.map((i) => [i.id, i.bringName]));
  for (const o of overrides) if (o.bringName) bringNames.set(o.ingredientId, o.bringName);
  return {
    catalog,
    settings,
    members,
    plannerMembers: members.map((m) => ({
      id: m.id,
      name: m.name,
      portionFactor: m.portionFactor,
      dislikes: m.dislikes,
      allergies: m.allergies,
    })),
    deps: {
      catalog: catalog.index.byId,
      prices: effectivePrices(catalog.items, settings.mainStore, tenantPrices),
      pantry,
    },
    bringNames,
  };
}

export interface RecipePool {
  stored: StoredRecipe[];
  storedById: Map<string, StoredRecipe>;
  planner: PlannerRecipe[];
  plannerById: Map<string, PlannerRecipe>;
}

export interface PoolOptions {
  statuses?: StoredRecipe['status'][];
  excludePlanId?: string | null;
  referenceWeek?: string;
}

/** The reads behind a recipe pool, so callers can send them along with their own in one batch. */
export const poolReads = (repos: Repos, options: PoolOptions = {}) =>
  [
    repos.recipes.listRead(options.statuses ?? ['library', 'suggested']),
    repos.feedback.signalsRead(),
    repos.plans.lastPlannedWeeksRead(options.excludePlanId ?? null),
  ] as const;

type PoolData = [stored: StoredRecipe[], signals: Map<string, RecipeFeedbackSignals>, lastPlanned: Map<string, string>];

export function buildRecipePool(household: HouseholdContext, [stored, signals, lastPlanned]: PoolData, options: PoolOptions = {}): RecipePool {
  const reference = options.referenceWeek ?? todayIso();
  const planner = stored.map((recipe) => toPlanner(recipe, household, {
    ...NO_SIGNALS,
    ...(signals.get(recipe.id) ?? {}),
    weeksSincePlanned: lastPlanned.has(recipe.id)
      ? Math.abs(weeksBetween(lastPlanned.get(recipe.id) as string, reference))
      : null,
  }));
  return {
    stored,
    storedById: new Map(stored.map((r) => [r.id, r])),
    planner,
    plannerById: new Map(planner.map((r) => [r.id, r])),
  };
}

/** Loads the household's recipes together with their feedback signals in the planner's shape. */
export async function loadRecipePool(repos: Repos, household: HouseholdContext, options: PoolOptions = {}): Promise<RecipePool> {
  return buildRecipePool(household, await repos.read(poolReads(repos, options)), options);
}

export function toPlanner(
  recipe: StoredRecipe,
  household: HouseholdContext,
  signals: Parameters<typeof toPlannerRecipe>[1] = NO_SIGNALS,
): PlannerRecipe {
  return toPlannerRecipe(
    {
      id: recipe.id,
      title: recipe.title,
      source: recipe.source,
      status: recipe.status === 'suggested' ? 'suggested' : 'library',
      favorite: recipe.favorite,
      servings: recipe.servings,
      prepMin: recipe.prepMin,
      cookMin: recipe.cookMin,
      kcal: recipe.kcal,
      proteinG: recipe.proteinG,
      carbsG: recipe.carbsG,
      fatG: recipe.fatG,
      mealPrepFriendly: recipe.mealPrepFriendly,
      keepsDays: recipe.keepsDays,
      kidFriendly: recipe.kidFriendly,
      equipment: recipe.equipment,
      tags: recipe.tags,
      cuisine: recipe.cuisine,
      ingredients: recipe.ingredients,
    },
    signals,
    household.deps,
  );
}

export type { TasteProfile };
