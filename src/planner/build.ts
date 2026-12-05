import type { CatalogIngredient } from '../shared/catalog';
import type { EquipmentKey, SourceKey, UnitKey } from '../shared/domain';
import { inferTagsFromName } from '../shared/ingredients';
import { baseQtyToGrams, toBaseQty } from '../shared/units';
import type { PlannerIngredient, PlannerRecipe } from './types';

export interface PriceInfo {
  /** Package size in the ingredient's base unit. */
  packageSize: number;
  priceCents: number;
}

export interface BuildDeps {
  catalog: ReadonlyMap<string, CatalogIngredient>;
  /** Effective price per ingredient for the household's main store. */
  prices: ReadonlyMap<string, PriceInfo>;
  /** Ingredient ids that are always in stock. */
  pantry: ReadonlySet<string>;
}

export interface RawIngredient {
  ingredientId: string | null;
  rawText: string;
  qty: number | null;
  unit: UnitKey | null;
  optional: boolean;
}

export interface RawRecipe {
  id: string;
  title: string;
  source: SourceKey;
  status: 'library' | 'suggested';
  favorite: boolean;
  servings: number;
  prepMin: number;
  cookMin: number;
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  mealPrepFriendly: boolean;
  keepsDays: number;
  kidFriendly: boolean;
  equipment: EquipmentKey[];
  tags: string[];
  cuisine: string | null;
  ingredients: RawIngredient[];
}

export interface RecipeSignals {
  rating: number | null;
  cookedCount: number;
  weeksSincePlanned: number | null;
  swappedAwayCount: number;
}

export const NO_SIGNALS: RecipeSignals = { rating: null, cookedCount: 0, weeksSincePlanned: null, swappedAwayCount: 0 };

export function toPlannerIngredient(raw: RawIngredient, deps: BuildDeps): PlannerIngredient {
  const item = raw.ingredientId ? deps.catalog.get(raw.ingredientId) : undefined;
  if (!item) {
    return {
      ingredientId: null,
      name: raw.rawText.toLowerCase(),
      label: raw.rawText,
      baseQty: 0,
      grams: 0,
      tags: inferTagsFromName(raw.rawText),
      role: 'other',
      optional: raw.optional,
      pantry: false,
      packageSize: 0,
      priceCents: 0,
      seasonMonths: [],
    };
  }
  const ctx = { defaultUnit: item.defaultUnit, gramsPerPiece: item.gramsPerPiece };
  const baseQty = toBaseQty(raw.qty, raw.unit, ctx) ?? 0;
  const price = deps.prices.get(item.id) ?? { packageSize: item.packageSize, priceCents: item.priceCents };
  return {
    ingredientId: item.id,
    name: item.name.toLowerCase(),
    label: item.name,
    baseQty,
    grams: baseQty > 0 ? baseQtyToGrams(baseQty, ctx) : 0,
    tags: item.tags,
    role: item.role,
    optional: raw.optional,
    pantry: deps.pantry.has(item.id),
    packageSize: price.packageSize,
    priceCents: price.priceCents,
    seasonMonths: item.seasonMonths,
  };
}

export interface NutritionEstimate {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** Share of ingredients that contributed (mapped and with a usable quantity). */
  coverage: number;
}

/** Nutrition per serving calculated from the catalog (CLAUDE.md §9: marked as "geschätzt"). */
export function estimateNutrition(
  ingredients: readonly PlannerIngredient[],
  servings: number,
  catalog: ReadonlyMap<string, CatalogIngredient>,
): NutritionEstimate | null {
  let kcal = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  let counted = 0;
  let relevant = 0;
  for (const ing of ingredients) {
    if (ing.optional) continue;
    relevant++;
    const item = ing.ingredientId ? catalog.get(ing.ingredientId) : undefined;
    if (!item || ing.grams <= 0) continue;
    counted++;
    const f = ing.grams / 100;
    kcal += item.kcal100 * f;
    protein += item.protein100 * f;
    carbs += item.carbs100 * f;
    fat += item.fat100 * f;
  }
  if (!counted || servings <= 0) return null;
  const per = (v: number) => Math.round((v / servings) * 10) / 10;
  return {
    kcal: Math.round(kcal / servings),
    proteinG: per(protein),
    carbsG: per(carbs),
    fatG: per(fat),
    coverage: relevant ? counted / relevant : 0,
  };
}

/** Converts a stored recipe into the planner's view; missing nutrition is estimated. */
export function toPlannerRecipe(raw: RawRecipe, signals: RecipeSignals, deps: BuildDeps): PlannerRecipe {
  const ingredients = raw.ingredients.map((i) => toPlannerIngredient(i, deps));
  const estimate = raw.kcal === null ? estimateNutrition(ingredients, raw.servings, deps.catalog) : null;
  return {
    id: raw.id,
    title: raw.title,
    source: raw.source,
    status: raw.status,
    favorite: raw.favorite,
    servings: raw.servings,
    totalMin: raw.prepMin + raw.cookMin,
    kcal: raw.kcal ?? estimate?.kcal ?? null,
    proteinG: raw.proteinG ?? estimate?.proteinG ?? null,
    carbsG: raw.carbsG ?? estimate?.carbsG ?? null,
    fatG: raw.fatG ?? estimate?.fatG ?? null,
    mealPrepFriendly: raw.mealPrepFriendly,
    keepsDays: raw.keepsDays,
    kidFriendly: raw.kidFriendly,
    equipment: raw.equipment,
    tags: raw.tags,
    cuisine: raw.cuisine,
    ingredients,
    ...signals,
  };
}
