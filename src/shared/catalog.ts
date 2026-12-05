import type { BaseUnit, CategoryKey, IngredientRole, IngredientTag } from './domain';

/** One row of the global `ingredients_catalog` (no tenant_id, shared master data). */
export interface CatalogIngredient {
  /** Stable ASCII slug, e.g. `haehnchenbrust`. */
  id: string;
  /** German display name as written on a shopping list, e.g. `Hähnchenbrust`. */
  name: string;
  /** Lowercase alternative spellings found in recipes (German, a few English). */
  synonyms: string[];
  category: CategoryKey;
  /** Unit used for aggregation and shopping: g, ml or stk. */
  defaultUnit: BaseUnit;
  /** Name of the matching article in the German Bring! catalog. */
  bringName: string;
  /** Nutrition per 100 g (or per 100 ml for liquids). */
  kcal100: number;
  protein100: number;
  carbs100: number;
  fat100: number;
  /** Grams of one piece / bunch / can / pack, needed to convert piece units. */
  gramsPerPiece: number | null;
  tags: IngredientTag[];
  role: IngredientRole;
  /** True for basics most households always have (salt, oil, spices). */
  pantryDefault: boolean;
  /** Typical retail package and its approximate mid-range price in Germany. */
  packageSize: number;
  packageUnit: BaseUnit;
  priceCents: number;
  /** Months (1-12) in which the item is in season in Germany; empty = all year. */
  seasonMonths: number[];
}
