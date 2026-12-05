import type { PlannerRecipe } from '../../planner';
import type { BaseUnit, CategoryKey } from '../../shared/domain';
import { formatAmount, roundShoppingQty } from '../../shared/units';
import type { BringStatusDto, ShoppingItemDto, ShoppingListDto } from '../../shared/types';
import type { EntryRow, NewShoppingItem, PlanRow, Repos, ShoppingItemRow } from '../db/repos';
import type { HouseholdContext, RecipePool } from './household';

/** Marker in `sourceRecipeIds` for items the household added by hand. */
export const MANUAL_SOURCE = 'manual';

interface Aggregate {
  ingredientId: string | null;
  name: string;
  unit: string | null;
  qty: number;
  hasQty: boolean;
  category: CategoryKey;
  recipeIds: Set<string>;
  packageSize: number;
  priceCents: number;
}

const itemKey = (item: { ingredientId: string | null; name: string; unit: string | null }) =>
  item.ingredientId ? `id:${item.ingredientId}` : `name:${item.name.toLowerCase()}|${item.unit ?? ''}`;

/**
 * Builds the shopping list of a plan (CLAUDE.md §8.1): collect all ingredients scaled to
 * the planned servings, convert to base units, merge equal ingredients, round up to
 * amounts one can buy, drop what is always in stock and assign supermarket categories.
 */
export function buildShoppingItems(
  entries: readonly Pick<EntryRow, 'recipeId' | 'servings'>[],
  recipes: ReadonlyMap<string, PlannerRecipe>,
  household: HouseholdContext,
): NewShoppingItem[] {
  const aggregates = new Map<string, Aggregate>();
  for (const entry of entries) {
    const recipe = recipes.get(entry.recipeId);
    if (!recipe) continue;
    const factor = recipe.servings > 0 ? entry.servings / recipe.servings : 1;
    for (const ing of recipe.ingredients) {
      if (ing.optional || ing.pantry) continue;
      const item = ing.ingredientId ? household.catalog.index.byId.get(ing.ingredientId) : undefined;
      const base = {
        ingredientId: item?.id ?? null,
        name: item?.name ?? ing.label,
        unit: item ? item.defaultUnit : null,
      };
      const key = itemKey(base);
      let agg = aggregates.get(key);
      if (!agg) {
        agg = {
          ...base,
          qty: 0,
          hasQty: false,
          category: item?.category ?? 'other',
          recipeIds: new Set(),
          packageSize: ing.packageSize,
          priceCents: ing.priceCents,
        };
        aggregates.set(key, agg);
      }
      if (ing.baseQty > 0) {
        agg.qty += ing.baseQty * factor;
        agg.hasQty = true;
      }
      agg.recipeIds.add(recipe.id);
    }
  }

  return [...aggregates.values()].map((agg) => {
    const qty = agg.hasQty && agg.unit ? roundShoppingQty(agg.qty, agg.unit as BaseUnit) : null;
    const packages = agg.packageSize > 0 ? Math.max(1, Math.ceil(agg.qty / agg.packageSize - 1e-9)) : 0;
    return {
      ingredientId: agg.ingredientId,
      name: agg.name,
      qty,
      unit: agg.unit,
      category: agg.category,
      checked: 0 as const,
      costCents: agg.ingredientId ? packages * agg.priceCents : 0,
      sourceRecipeIds: [...agg.recipeIds],
    };
  });
}

/** Regenerates the stored list of a plan, keeping check marks and hand-added items. */
export async function regenerateShoppingList(
  repos: Repos,
  household: HouseholdContext,
  pool: RecipePool,
  planId: string,
  entries: readonly EntryRow[],
): Promise<void> {
  const existing = await repos.shopping.getList(planId);
  const previous = existing ? await repos.shopping.items(existing.id) : [];
  const previousBy = new Map(previous.map((p) => [itemKey(p), p]));
  const manual = previous.filter((p) => p.sourceRecipeIds.includes(MANUAL_SOURCE));
  const generated = buildShoppingItems(entries, pool.plannerById, household).map((item) => {
    const before = previousBy.get(itemKey(item));
    // Same ingredient as before: keep its id and its check mark.
    return { ...item, id: before?.id, checked: before?.checked ?? 0 };
  });
  await repos.shopping.save(planId, [...generated, ...manual.map(({ listId: _listId, ...rest }) => rest)]);
}

export function toShoppingItemDto(item: ShoppingItemRow, titles: ReadonlyMap<string, string>): ShoppingItemDto {
  return {
    id: item.id,
    ingredientId: item.ingredientId,
    name: item.name,
    qty: item.qty,
    unit: item.unit,
    amount: formatAmount(item.qty, item.unit),
    category: item.category as CategoryKey,
    checked: item.checked,
    costCents: item.costCents,
    recipeTitles: item.sourceRecipeIds.map((id) => titles.get(id)).filter((t): t is string => !!t),
    manual: item.sourceRecipeIds.includes(MANUAL_SOURCE),
  };
}

export async function bringStatus(repos: Repos, decryptEmail: (enc: string) => Promise<string>): Promise<BringStatusDto> {
  const conn = await repos.bring.get();
  if (!conn) {
    return {
      connected: false,
      email: null,
      listUuid: null,
      listName: null,
      autoSync: true,
      pending: false,
      lastSyncedAt: null,
      lastStatus: null,
      lastMessage: null,
    };
  }
  const email = await decryptEmail(conn.emailEnc).catch(() => null);
  return {
    connected: true,
    email,
    listUuid: conn.listUuid,
    listName: conn.listName,
    autoSync: conn.autoSync,
    pending: !!conn.pendingPlanId,
    lastSyncedAt: conn.lastSyncedAt,
    lastStatus: conn.lastStatus === 'ok' || conn.lastStatus === 'error' ? conn.lastStatus : null,
    lastMessage: conn.lastMessage,
  };
}

export async function toShoppingListDto(
  repos: Repos,
  plan: PlanRow,
  titles: ReadonlyMap<string, string>,
  bring: BringStatusDto,
): Promise<ShoppingListDto | null> {
  const list = await repos.shopping.getList(plan.id);
  if (!list) return null;
  const items = (await repos.shopping.items(list.id)).map((i) => toShoppingItemDto(i, titles));
  return {
    planId: plan.id,
    weekStart: plan.weekStart,
    planStatus: plan.status,
    generatedAt: list.generatedAt,
    items,
    totalCostCents: items.filter((i) => i.checked !== 2).reduce((sum, i) => sum + i.costCents, 0),
    bring,
  };
}
