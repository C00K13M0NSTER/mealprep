import type { PlannerRecipe } from './types';

export interface CostEntry {
  key: string;
  recipe: PlannerRecipe;
  servings: number;
}

export interface WeekCost {
  totalCents: number;
  /** Cost allocated to each entry (sums up to the total). */
  perEntry: Map<string, number>;
}

/** Flat estimate for an ingredient that is not in the catalog. */
const UNMAPPED_INGREDIENT_CENTS = 60;
/** Share of a package assumed when a recipe gives no quantity ("etwas Petersilie"). */
const UNKNOWN_QTY_PACKAGE_SHARE = 0.1;

/**
 * Cost of a week based on opened packages (CLAUDE.md §7.3): ingredients shared by several
 * dishes are pooled before rounding up to whole packages, so overlap makes a plan cheaper.
 */
export function computeWeekCost(entries: readonly CostEntry[]): WeekCost {
  const perEntry = new Map<string, number>();
  const usage = new Map<string, { packageSize: number; priceCents: number; total: number; byEntry: Map<string, number> }>();

  for (const entry of entries) {
    perEntry.set(entry.key, perEntry.get(entry.key) ?? 0);
    const factor = entry.recipe.servings > 0 ? entry.servings / entry.recipe.servings : 1;
    for (const ing of entry.recipe.ingredients) {
      if (ing.optional || ing.pantry) continue;
      if (!ing.ingredientId || ing.priceCents <= 0 || ing.packageSize <= 0) {
        if (!ing.ingredientId) {
          perEntry.set(entry.key, (perEntry.get(entry.key) ?? 0) + UNMAPPED_INGREDIENT_CENTS * factor);
        }
        continue;
      }
      const qty = (ing.baseQty > 0 ? ing.baseQty : ing.packageSize * UNKNOWN_QTY_PACKAGE_SHARE) * factor;
      let u = usage.get(ing.ingredientId);
      if (!u) {
        u = { packageSize: ing.packageSize, priceCents: ing.priceCents, total: 0, byEntry: new Map() };
        usage.set(ing.ingredientId, u);
      }
      u.total += qty;
      u.byEntry.set(entry.key, (u.byEntry.get(entry.key) ?? 0) + qty);
    }
  }

  for (const u of usage.values()) {
    const packages = Math.max(1, Math.ceil(u.total / u.packageSize - 1e-9));
    const cost = packages * u.priceCents;
    for (const [key, qty] of u.byEntry) {
      perEntry.set(key, (perEntry.get(key) ?? 0) + (cost * qty) / u.total);
    }
  }

  let totalCents = 0;
  for (const [key, value] of perEntry) {
    const rounded = Math.round(value);
    perEntry.set(key, rounded);
    totalCents += rounded;
  }
  return { totalCents, perEntry };
}

/** Proportional (not package-rounded) cost of one serving, used for cards and scoring. */
export function costPerServingCents(recipe: PlannerRecipe): number {
  let cents = 0;
  for (const ing of recipe.ingredients) {
    if (ing.optional || ing.pantry) continue;
    if (!ing.ingredientId || ing.priceCents <= 0 || ing.packageSize <= 0) {
      if (!ing.ingredientId) cents += UNMAPPED_INGREDIENT_CENTS;
      continue;
    }
    const qty = ing.baseQty > 0 ? ing.baseQty : ing.packageSize * UNKNOWN_QTY_PACKAGE_SHARE;
    cents += (qty / ing.packageSize) * ing.priceCents;
  }
  return Math.round(cents / Math.max(1, recipe.servings));
}
