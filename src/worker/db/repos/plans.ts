import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import type { SlotKey } from '../../../shared/domain';
import { newId } from '../../crypto';
import { chunkRows, defineRead, readOne, runBatch, type BatchItem, type Db, type Read } from '../client';
import { mealPlanEntries, mealPlans, shoppingListItems, shoppingLists } from '../schema';

export type PlanRow = typeof mealPlans.$inferSelect;
export interface EntryRow {
  id: string;
  planId: string;
  date: string;
  slot: SlotKey;
  recipeId: string;
  servings: number;
  locked: boolean;
  cooked: boolean;
  leftoverOf: string | null;
  reason: string | null;
}

export interface NewEntry {
  id?: string;
  date: string;
  slot: SlotKey;
  recipeId: string;
  servings: number;
  locked?: boolean;
  cooked?: boolean;
  leftoverOf?: string | null;
  reason?: string | null;
}

export function plansRepo(db: Db, tenantId: string) {
  const scope = eq(mealPlans.tenantId, tenantId);
  const entryScope = eq(mealPlanEntries.tenantId, tenantId);

  const toEntry = (r: typeof mealPlanEntries.$inferSelect): EntryRow => ({
    id: r.id,
    planId: r.planId,
    date: r.date,
    slot: r.slot as SlotKey,
    recipeId: r.recipeId,
    servings: r.servings,
    locked: r.locked,
    cooked: r.cooked,
    leftoverOf: r.leftoverOf,
    reason: r.reason,
  });

  const insertEntries = (planId: string, entries: readonly NewEntry[]): BatchItem[] => {
    const rows = entries.map((e) => ({
      id: e.id ?? newId(),
      tenantId,
      planId,
      date: e.date,
      slot: e.slot,
      recipeId: e.recipeId,
      servings: e.servings,
      locked: e.locked ?? false,
      cooked: e.cooked ?? false,
      leftoverOf: e.leftoverOf ?? null,
      reason: e.reason ?? null,
    }));
    return chunkRows(rows, 11).map((chunk) => db.insert(mealPlanEntries).values(chunk));
  };

  const SLOT_ORDER: Record<string, number> = { breakfast: 0, lunch: 1, dinner: 2 };
  const entriesRead = (planId: string): Read<EntryRow[]> =>
    defineRead(
      [db.select().from(mealPlanEntries).where(and(entryScope, eq(mealPlanEntries.planId, planId))).orderBy(asc(mealPlanEntries.date))],
      ([rows]) =>
        rows.map(toEntry).sort((a, b) => a.date.localeCompare(b.date) || (SLOT_ORDER[a.slot] ?? 0) - (SLOT_ORDER[b.slot] ?? 0)),
    );

  /** Latest week each recipe was planned in, ignoring the given plan. */
  const lastPlannedWeeksRead = (excludePlanId: string | null): Read<Map<string, string>> =>
    defineRead(
      [
        db
          .select({ recipeId: mealPlanEntries.recipeId, weekStart: mealPlans.weekStart })
          .from(mealPlanEntries)
          .innerJoin(mealPlans, and(eq(mealPlans.id, mealPlanEntries.planId), eq(mealPlans.tenantId, tenantId)))
          .where(excludePlanId ? and(entryScope, ne(mealPlanEntries.planId, excludePlanId)) : entryScope),
      ],
      ([rows]) => {
        const latest = new Map<string, string>();
        for (const row of rows) {
          const current = latest.get(row.recipeId);
          if (!current || row.weekStart > current) latest.set(row.recipeId, row.weekStart);
        }
        return latest;
      },
    );

  const byWeekRead = (weekStart: string): Read<PlanRow | null> =>
    defineRead([db.select().from(mealPlans).where(and(scope, eq(mealPlans.weekStart, weekStart))).limit(1)], ([rows]) => rows[0] ?? null);

  return {
    byWeekRead,
    getByWeek: (weekStart: string): Promise<PlanRow | null> => readOne(db, byWeekRead(weekStart)),

    getById: async (id: string) => (await db.select().from(mealPlans).where(and(scope, eq(mealPlans.id, id))).limit(1))[0] ?? null,

    listRecent: (limit = 12) => db.select().from(mealPlans).where(scope).orderBy(desc(mealPlans.weekStart)).limit(limit),

    async create(input: { weekStart: string; seed: number; budgetCents: number }): Promise<PlanRow> {
      const row: PlanRow = {
        id: newId(),
        tenantId,
        weekStart: input.weekStart,
        seed: input.seed,
        status: 'draft',
        budgetCents: input.budgetCents,
        createdAt: Date.now(),
        confirmedAt: null,
      };
      await db.insert(mealPlans).values(row);
      return row;
    },

    async update(id: string, values: Partial<Pick<PlanRow, 'seed' | 'status' | 'budgetCents' | 'confirmedAt'>>): Promise<void> {
      await db.update(mealPlans).set(values).where(and(scope, eq(mealPlans.id, id)));
    },

    entriesRead,
    entries: (planId: string): Promise<EntryRow[]> => readOne(db, entriesRead(planId)),

    async getEntry(id: string): Promise<EntryRow | null> {
      const row = (await db.select().from(mealPlanEntries).where(and(entryScope, eq(mealPlanEntries.id, id))).limit(1))[0];
      return row ? toEntry(row) : null;
    },

    /** Replaces every entry of a plan atomically. */
    async replaceEntries(planId: string, entries: readonly NewEntry[]): Promise<void> {
      await runBatch(db, [
        db.delete(mealPlanEntries).where(and(entryScope, eq(mealPlanEntries.planId, planId))),
        ...insertEntries(planId, entries),
      ]);
    },

    async addEntry(planId: string, entry: NewEntry): Promise<string> {
      const id = entry.id ?? newId();
      await runBatch(db, insertEntries(planId, [{ ...entry, id }]));
      return id;
    },

    async updateEntry(
      id: string,
      values: Partial<Pick<EntryRow, 'recipeId' | 'servings' | 'locked' | 'cooked' | 'reason' | 'leftoverOf'>>,
    ): Promise<void> {
      await db.update(mealPlanEntries).set(values).where(and(entryScope, eq(mealPlanEntries.id, id)));
    },

    async removeEntry(id: string): Promise<void> {
      await runBatch(db, [
        db.delete(mealPlanEntries).where(and(entryScope, eq(mealPlanEntries.leftoverOf, id))),
        db.delete(mealPlanEntries).where(and(entryScope, eq(mealPlanEntries.id, id))),
      ]);
    },

    lastPlannedWeeksRead,
    lastPlannedWeeks: (excludePlanId: string | null): Promise<Map<string, string>> => readOne(db, lastPlannedWeeksRead(excludePlanId)),
  };
}

export interface ShoppingItemRow {
  id: string;
  listId: string;
  ingredientId: string | null;
  name: string;
  qty: number | null;
  unit: string | null;
  category: string;
  checked: 0 | 1 | 2;
  costCents: number;
  sourceRecipeIds: string[];
}

export type NewShoppingItem = Omit<ShoppingItemRow, 'id' | 'listId'> & {
  /** Keep the id of an existing item so open clients can still address it after a regeneration. */
  id?: string;
};

export function shoppingRepo(db: Db, tenantId: string) {
  const listScope = eq(shoppingLists.tenantId, tenantId);
  const itemScope = eq(shoppingListItems.tenantId, tenantId);

  const toItem = (r: typeof shoppingListItems.$inferSelect): ShoppingItemRow => ({
    id: r.id,
    listId: r.listId,
    ingredientId: r.ingredientId,
    name: r.name,
    qty: r.qty,
    unit: r.unit,
    category: r.category,
    checked: (r.checked === 1 || r.checked === 2 ? r.checked : 0) as 0 | 1 | 2,
    costCents: r.costCents,
    sourceRecipeIds: JSON.parse(r.sourceRecipeIdsJson || '[]') as string[],
  });

  const itemRows = (listId: string, items: readonly NewShoppingItem[]) =>
    items.map((item) => ({
      id: item.id ?? newId(),
      tenantId,
      listId,
      ingredientId: item.ingredientId,
      name: item.name,
      qty: item.qty,
      unit: item.unit,
      category: item.category,
      checked: item.checked,
      costCents: item.costCents,
      sourceRecipeIdsJson: JSON.stringify(item.sourceRecipeIds),
    }));

  /** The stored list of a plan together with its items, or null when none was generated yet. */
  const listRead = (planId: string): Read<{ list: typeof shoppingLists.$inferSelect; items: ShoppingItemRow[] } | null> =>
    defineRead(
      [
        db.select().from(shoppingLists).where(and(listScope, eq(shoppingLists.planId, planId))).limit(1),
        db
          .select()
          .from(shoppingListItems)
          .where(
            and(
              itemScope,
              inArray(
                shoppingListItems.listId,
                db.select({ id: shoppingLists.id }).from(shoppingLists).where(and(listScope, eq(shoppingLists.planId, planId))),
              ),
            ),
          )
          .orderBy(asc(shoppingListItems.name)),
      ],
      ([lists, items]) => (lists[0] ? { list: lists[0], items: items.map(toItem) } : null),
    );

  return {
    listRead,
    listWithItems: (planId: string) => readOne(db, listRead(planId)),

    getList: async (planId: string) =>
      (await db.select().from(shoppingLists).where(and(listScope, eq(shoppingLists.planId, planId))).limit(1))[0] ?? null,

    getListById: async (listId: string) =>
      (await db.select().from(shoppingLists).where(and(listScope, eq(shoppingLists.id, listId))).limit(1))[0] ?? null,

    async items(listId: string): Promise<ShoppingItemRow[]> {
      const rows = await db
        .select()
        .from(shoppingListItems)
        .where(and(itemScope, eq(shoppingListItems.listId, listId)))
        .orderBy(asc(shoppingListItems.name));
      return rows.map(toItem);
    },

    /**
     * Creates or regenerates the list of a plan with the given items. Pass the id of the
     * existing list (or null) when it is already known, to save the lookup.
     */
    async save(planId: string, items: readonly NewShoppingItem[], knownListId?: string | null): Promise<string> {
      const existingId =
        knownListId !== undefined
          ? knownListId
          : ((await db.select({ id: shoppingLists.id }).from(shoppingLists).where(and(listScope, eq(shoppingLists.planId, planId))).limit(1))[0]
              ?.id ?? null);
      const listId = existingId ?? newId();
      const statements: BatchItem[] = existingId
        ? [
            db.update(shoppingLists).set({ generatedAt: Date.now() }).where(and(listScope, eq(shoppingLists.id, listId))),
            db.delete(shoppingListItems).where(and(itemScope, eq(shoppingListItems.listId, listId))),
          ]
        : [db.insert(shoppingLists).values({ id: listId, tenantId, planId, generatedAt: Date.now() })];
      for (const chunk of chunkRows(itemRows(listId, items), 11)) statements.push(db.insert(shoppingListItems).values(chunk));
      await runBatch(db, statements);
      return listId;
    },

    async getItem(id: string): Promise<ShoppingItemRow | null> {
      const row = (await db.select().from(shoppingListItems).where(and(itemScope, eq(shoppingListItems.id, id))).limit(1))[0];
      return row ? toItem(row) : null;
    },

    async setChecked(id: string, checked: 0 | 1 | 2): Promise<void> {
      await db.update(shoppingListItems).set({ checked }).where(and(itemScope, eq(shoppingListItems.id, id)));
    },

    async addItem(listId: string, item: NewShoppingItem): Promise<string> {
      const [row] = itemRows(listId, [item]);
      if (!row) throw new Error('No item');
      await db.insert(shoppingListItems).values(row);
      return row.id;
    },

    async removeItem(id: string): Promise<void> {
      await db.delete(shoppingListItems).where(and(itemScope, eq(shoppingListItems.id, id)));
    },
  };
}
