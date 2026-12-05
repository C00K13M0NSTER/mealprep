import { and, asc, eq, inArray } from 'drizzle-orm';
import type { CuisineKey, EquipmentKey, RecipeStatus, SourceKey, UnitKey } from '../../../shared/domain';
import { safeJsonParse } from '../../../shared/json';
import type { RecipeInput } from '../../../shared/schemas';
import { newId } from '../../crypto';
import { chunkRows, runBatch, type BatchItem, type Db } from '../client';
import { recipeIngredients, recipes, recipeSteps, recipeTags } from '../schema';

export interface StoredIngredient {
  id: string;
  ingredientId: string | null;
  rawText: string;
  qty: number | null;
  unit: UnitKey | null;
  note: string | null;
  optional: boolean;
}

export interface StoredRecipe {
  id: string;
  title: string;
  description: string;
  source: SourceKey;
  status: RecipeStatus;
  inspiredByRecipeIds: string[];
  generationMeta: Record<string, unknown> | null;
  sourceRef: string | null;
  sourceUrl: string | null;
  imageKey: string | null;
  servings: number;
  prepMin: number;
  cookMin: number;
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  nutritionEstimated: boolean;
  mealPrepFriendly: boolean;
  keepsDays: number;
  kidFriendly: boolean;
  favorite: boolean;
  equipment: EquipmentKey[];
  cuisine: CuisineKey | null;
  tags: string[];
  ingredients: StoredIngredient[];
  createdAt: number;
  updatedAt: number;
}

export interface StoredRecipeWithSteps extends StoredRecipe {
  steps: { id: string; position: number; text: string; timerSec: number | null }[];
}

export interface RecipeExtras {
  status?: RecipeStatus;
  inspiredByRecipeIds?: string[];
  generationMeta?: Record<string, unknown> | null;
  nutritionEstimated?: boolean;
}

type RecipeRow = typeof recipes.$inferSelect;

function toStored(row: RecipeRow, tags: string[], ingredients: StoredIngredient[]): StoredRecipe {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    source: row.source as SourceKey,
    status: row.status as RecipeStatus,
    inspiredByRecipeIds: safeJsonParse<string[]>(row.inspiredByRecipeIdsJson, []),
    generationMeta: safeJsonParse<Record<string, unknown> | null>(row.generationMetaJson, null),
    sourceRef: row.sourceRef,
    sourceUrl: row.sourceUrl,
    imageKey: row.imageR2Key,
    servings: row.servings,
    prepMin: row.prepMin,
    cookMin: row.cookMin,
    kcal: row.kcal,
    proteinG: row.proteinG,
    carbsG: row.carbsG,
    fatG: row.fatG,
    nutritionEstimated: row.nutritionEstimated,
    mealPrepFriendly: row.mealPrepFriendly,
    keepsDays: row.keepsDays,
    kidFriendly: row.kidFriendly,
    favorite: row.favorite,
    equipment: safeJsonParse<EquipmentKey[]>(row.equipmentJson, []),
    cuisine: (row.cuisine as CuisineKey | null) ?? null,
    tags,
    ingredients,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function recipesRepo(db: Db, tenantId: string) {
  const scope = eq(recipes.tenantId, tenantId);

  const childStatements = (recipeId: string, input: RecipeInput): BatchItem[] => {
    const statements: BatchItem[] = [];
    const ingredientRows = input.ingredients.map((ing, position) => ({
      id: newId(),
      tenantId,
      recipeId,
      ingredientId: ing.ingredientId,
      rawText: ing.rawText,
      qty: ing.qty,
      unit: ing.unit,
      note: ing.note,
      optional: ing.optional,
      position,
    }));
    for (const rows of chunkRows(ingredientRows, 10)) statements.push(db.insert(recipeIngredients).values(rows));
    const stepRows = input.steps.map((step, position) => ({
      id: newId(),
      tenantId,
      recipeId,
      position,
      text: step.text,
      timerSec: step.timerSec,
    }));
    for (const rows of chunkRows(stepRows, 6)) statements.push(db.insert(recipeSteps).values(rows));
    const tagRows = [...new Set(input.tags)].map((tag) => ({ tenantId, recipeId, tag }));
    for (const rows of chunkRows(tagRows, 3)) statements.push(db.insert(recipeTags).values(rows));
    return statements;
  };

  const baseValues = (input: RecipeInput) => ({
    title: input.title,
    description: input.description,
    source: input.source,
    sourceRef: input.sourceRef,
    sourceUrl: input.sourceUrl,
    imageR2Key: input.imageKey,
    servings: input.servings,
    prepMin: input.prepMin,
    cookMin: input.cookMin,
    kcal: input.kcal,
    proteinG: input.proteinG,
    carbsG: input.carbsG,
    fatG: input.fatG,
    mealPrepFriendly: input.mealPrepFriendly,
    keepsDays: input.keepsDays,
    kidFriendly: input.kidFriendly,
    favorite: input.favorite,
    equipmentJson: JSON.stringify(input.equipment),
    cuisine: input.cuisine,
  });

  const deleteChildren = (recipeId: string): BatchItem[] => [
    db.delete(recipeIngredients).where(and(eq(recipeIngredients.tenantId, tenantId), eq(recipeIngredients.recipeId, recipeId))),
    db.delete(recipeSteps).where(and(eq(recipeSteps.tenantId, tenantId), eq(recipeSteps.recipeId, recipeId))),
    db.delete(recipeTags).where(and(eq(recipeTags.tenantId, tenantId), eq(recipeTags.recipeId, recipeId))),
  ];

  return {
    /** All recipes of the household in the given statuses, with tags and ingredients (no steps). */
    async list(statuses: RecipeStatus[] = ['library', 'suggested']): Promise<StoredRecipe[]> {
      if (!statuses.length) return [];
      const rows = await db
        .select()
        .from(recipes)
        .where(and(scope, inArray(recipes.status, statuses)))
        .orderBy(asc(recipes.title));
      const tagRows = await db.select().from(recipeTags).where(eq(recipeTags.tenantId, tenantId));
      const ingRows = await db
        .select()
        .from(recipeIngredients)
        .where(eq(recipeIngredients.tenantId, tenantId))
        .orderBy(asc(recipeIngredients.position));
      const tagsBy = new Map<string, string[]>();
      for (const t of tagRows) tagsBy.set(t.recipeId, [...(tagsBy.get(t.recipeId) ?? []), t.tag]);
      const ingBy = new Map<string, StoredIngredient[]>();
      for (const i of ingRows) {
        const list = ingBy.get(i.recipeId) ?? [];
        list.push({
          id: i.id,
          ingredientId: i.ingredientId,
          rawText: i.rawText,
          qty: i.qty,
          unit: i.unit as UnitKey | null,
          note: i.note,
          optional: i.optional,
        });
        ingBy.set(i.recipeId, list);
      }
      return rows.map((r) => toStored(r, tagsBy.get(r.id) ?? [], ingBy.get(r.id) ?? []));
    },

    async get(id: string): Promise<StoredRecipeWithSteps | null> {
      const row = (await db.select().from(recipes).where(and(scope, eq(recipes.id, id))).limit(1))[0];
      if (!row) return null;
      const tagRows = await db
        .select()
        .from(recipeTags)
        .where(and(eq(recipeTags.tenantId, tenantId), eq(recipeTags.recipeId, id)));
      const ingRows = await db
        .select()
        .from(recipeIngredients)
        .where(and(eq(recipeIngredients.tenantId, tenantId), eq(recipeIngredients.recipeId, id)))
        .orderBy(asc(recipeIngredients.position));
      const stepRows = await db
        .select()
        .from(recipeSteps)
        .where(and(eq(recipeSteps.tenantId, tenantId), eq(recipeSteps.recipeId, id)))
        .orderBy(asc(recipeSteps.position));
      const stored = toStored(
        row,
        tagRows.map((t) => t.tag),
        ingRows.map((i) => ({
          id: i.id,
          ingredientId: i.ingredientId,
          rawText: i.rawText,
          qty: i.qty,
          unit: i.unit as UnitKey | null,
          note: i.note,
          optional: i.optional,
        })),
      );
      return {
        ...stored,
        steps: stepRows.map((s) => ({ id: s.id, position: s.position, text: s.text, timerSec: s.timerSec })),
      };
    },

    async create(input: RecipeInput, extras: RecipeExtras = {}): Promise<string> {
      const id = newId();
      const now = Date.now();
      await runBatch(db, [
        db.insert(recipes).values({
          id,
          tenantId,
          ...baseValues(input),
          status: extras.status ?? 'library',
          inspiredByRecipeIdsJson: JSON.stringify(extras.inspiredByRecipeIds ?? []),
          generationMetaJson: extras.generationMeta ? JSON.stringify(extras.generationMeta) : null,
          nutritionEstimated: extras.nutritionEstimated ?? false,
          createdAt: now,
          updatedAt: now,
        }),
        ...childStatements(id, input),
      ]);
      return id;
    },

    async update(id: string, input: RecipeInput, extras: Pick<RecipeExtras, 'nutritionEstimated'> = {}): Promise<boolean> {
      const existing = await db.select({ id: recipes.id }).from(recipes).where(and(scope, eq(recipes.id, id))).limit(1);
      if (!existing.length) return false;
      await runBatch(db, [
        db
          .update(recipes)
          .set({
            ...baseValues(input),
            ...(extras.nutritionEstimated === undefined ? {} : { nutritionEstimated: extras.nutritionEstimated }),
            updatedAt: Date.now(),
          })
          .where(and(scope, eq(recipes.id, id))),
        ...deleteChildren(id),
        ...childStatements(id, input),
      ]);
      return true;
    },

    async patch(id: string, values: { favorite?: boolean; status?: RecipeStatus; source?: SourceKey }): Promise<void> {
      await db
        .update(recipes)
        .set({ ...values, updatedAt: Date.now() })
        .where(and(scope, eq(recipes.id, id)));
    },

    async remove(id: string): Promise<void> {
      await runBatch(db, [...deleteChildren(id), db.delete(recipes).where(and(scope, eq(recipes.id, id)))]);
    },

    async count(status: RecipeStatus): Promise<number> {
      const rows = await db.select({ id: recipes.id }).from(recipes).where(and(scope, eq(recipes.status, status)));
      return rows.length;
    },
  };
}
