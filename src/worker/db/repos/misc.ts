import { and, desc, eq, gt, isNotNull, lt } from 'drizzle-orm';
import { safeJsonParse } from '../../../shared/json';
import { tasteProfileSchema, type TasteProfile } from '../../../shared/schemas';
import { newId } from '../../crypto';
import { chunkRows, runBatch, type BatchItem, type Db } from '../client';
import {
  bringConnections,
  bringSyncItems,
  bringSyncLog,
  importJobs,
  pantryItems,
  planFeedback,
  prices,
  recipeRatings,
  tasteProfiles,
  tenantIngredientOverrides,
} from '../schema';

// ------------------------------------------------------------------ ratings & feedback
export interface RecipeFeedbackSignals {
  rating: number | null;
  cookedCount: number;
  swappedAwayCount: number;
}

export function feedbackRepo(db: Db, tenantId: string) {
  return {
    /** `rating` 1 / -1, or 0 for "cooked without rating". */
    async addRating(recipeId: string, memberId: string | null, rating: number): Promise<void> {
      await db.insert(recipeRatings).values({ id: newId(), tenantId, recipeId, memberId, rating, cookedAt: Date.now() });
    },

    async addFeedback(input: {
      planEntryId: string | null;
      recipeId: string | null;
      action: 'swapped' | 'removed' | 'locked' | 'cooked';
      reason?: string | null;
    }): Promise<void> {
      await db.insert(planFeedback).values({
        id: newId(),
        tenantId,
        planEntryId: input.planEntryId,
        recipeId: input.recipeId,
        action: input.action,
        reason: input.reason ?? null,
        at: Date.now(),
      });
    },

    /** Aggregated signals per recipe: average rating, cook count, how often it was swapped away. */
    async signals(): Promise<Map<string, RecipeFeedbackSignals>> {
      const map = new Map<string, RecipeFeedbackSignals & { ratingSum: number; ratingCount: number }>();
      const entry = (id: string) => {
        let e = map.get(id);
        if (!e) {
          e = { rating: null, cookedCount: 0, swappedAwayCount: 0, ratingSum: 0, ratingCount: 0 };
          map.set(id, e);
        }
        return e;
      };
      const ratings = await db.select().from(recipeRatings).where(eq(recipeRatings.tenantId, tenantId));
      for (const r of ratings) {
        const e = entry(r.recipeId);
        e.cookedCount++;
        if (r.rating !== 0) {
          e.ratingSum += r.rating;
          e.ratingCount++;
          e.rating = e.ratingSum / e.ratingCount;
        }
      }
      const feedback = await db
        .select()
        .from(planFeedback)
        .where(and(eq(planFeedback.tenantId, tenantId), eq(planFeedback.action, 'swapped'), isNotNull(planFeedback.recipeId)));
      for (const f of feedback) if (f.recipeId) entry(f.recipeId).swappedAwayCount++;
      return map;
    },

    async listFeedback(limit = 50) {
      return db.select().from(planFeedback).where(eq(planFeedback.tenantId, tenantId)).orderBy(desc(planFeedback.at)).limit(limit);
    },
  };
}

// ------------------------------------------------------------------ taste profile
export function tasteRepo(db: Db, tenantId: string) {
  return {
    async get(): Promise<{ profile: TasteProfile; freeTextLikes: string; updatedAt: number }> {
      const row = (await db.select().from(tasteProfiles).where(eq(tasteProfiles.tenantId, tenantId)).limit(1))[0];
      const parsed = tasteProfileSchema.safeParse(safeJsonParse(row?.profileJson, {}));
      return {
        profile: parsed.success ? parsed.data : { entries: [], typicalTimeMin: null, macroSplit: null },
        freeTextLikes: row?.freeTextLikes ?? '',
        updatedAt: row?.updatedAt ?? 0,
      };
    },
    async save(profile: TasteProfile, freeTextLikes: string): Promise<void> {
      const row = { tenantId, profileJson: JSON.stringify(profile), freeTextLikes, updatedAt: Date.now() };
      const { tenantId: _omit, ...set } = row;
      await db.insert(tasteProfiles).values(row).onConflictDoUpdate({ target: tasteProfiles.tenantId, set });
    },
  };
}

// ------------------------------------------------------------------ pantry, prices, overrides
export function pantryRepo(db: Db, tenantId: string) {
  const scope = eq(pantryItems.tenantId, tenantId);
  return {
    /** Null when the household never configured its pantry (catalog defaults apply). */
    async ids(): Promise<string[] | null> {
      const rows = await db.select().from(pantryItems).where(scope);
      if (!rows.length) return null;
      return rows.filter((r) => r.alwaysInStock).map((r) => r.ingredientId);
    },
    /** Replaces the pantry. Removed defaults are kept as explicit "not in stock" rows. */
    async set(inStock: readonly string[], notInStock: readonly string[]): Promise<void> {
      const rows = [
        ...[...new Set(inStock)].map((ingredientId) => ({ tenantId, ingredientId, alwaysInStock: true })),
        ...[...new Set(notInStock)]
          .filter((id) => !inStock.includes(id))
          .map((ingredientId) => ({ tenantId, ingredientId, alwaysInStock: false })),
      ];
      const statements: BatchItem[] = [db.delete(pantryItems).where(scope)];
      for (const chunk of chunkRows(rows, 3)) statements.push(db.insert(pantryItems).values(chunk));
      await runBatch(db, statements);
    },
    async add(ingredientId: string): Promise<void> {
      await db
        .insert(pantryItems)
        .values({ tenantId, ingredientId, alwaysInStock: true })
        .onConflictDoUpdate({
          target: [pantryItems.tenantId, pantryItems.ingredientId],
          set: { alwaysInStock: true },
        });
    },
  };
}

export function pricesRepo(db: Db, tenantId: string) {
  const scope = eq(prices.tenantId, tenantId);
  return {
    list: (store?: string) => db.select().from(prices).where(store ? and(scope, eq(prices.store, store)) : scope),
    async set(input: { store: string; ingredientId: string; packageSize: number; packageUnit: string; priceCents: number }) {
      const row = { tenantId, ...input, updatedAt: Date.now() };
      await db
        .insert(prices)
        .values(row)
        .onConflictDoUpdate({
          target: [prices.tenantId, prices.store, prices.ingredientId],
          set: { packageSize: row.packageSize, packageUnit: row.packageUnit, priceCents: row.priceCents, updatedAt: row.updatedAt },
        });
    },
    async remove(store: string, ingredientId: string) {
      await db.delete(prices).where(and(scope, eq(prices.store, store), eq(prices.ingredientId, ingredientId)));
    },
  };
}

export function overridesRepo(db: Db, tenantId: string) {
  const scope = eq(tenantIngredientOverrides.tenantId, tenantId);
  return {
    list: () => db.select().from(tenantIngredientOverrides).where(scope),
    async setBringName(ingredientId: string, bringName: string | null) {
      if (!bringName) {
        await db.delete(tenantIngredientOverrides).where(and(scope, eq(tenantIngredientOverrides.ingredientId, ingredientId)));
        return;
      }
      await db
        .insert(tenantIngredientOverrides)
        .values({ tenantId, ingredientId, bringName })
        .onConflictDoUpdate({
          target: [tenantIngredientOverrides.tenantId, tenantIngredientOverrides.ingredientId],
          set: { bringName },
        });
    },
  };
}

// ------------------------------------------------------------------ Bring!
export type BringConnectionRow = typeof bringConnections.$inferSelect;

export function bringRepo(db: Db, tenantId: string) {
  const scope = eq(bringConnections.tenantId, tenantId);
  const itemScope = eq(bringSyncItems.tenantId, tenantId);
  return {
    get: async () => (await db.select().from(bringConnections).where(scope).limit(1))[0] ?? null,

    async connect(input: { emailEnc: string; passwordEnc: string; userUuid: string | null; tokenEnc: string | null; tokenExpiresAt: number | null }) {
      await runBatch(db, [
        db.delete(bringConnections).where(scope),
        db.insert(bringConnections).values({ tenantId, ...input }),
      ]);
    },

    async update(values: Partial<Omit<BringConnectionRow, 'tenantId'>>): Promise<void> {
      await db.update(bringConnections).set(values).where(scope);
    },

    async disconnect(): Promise<void> {
      await runBatch(db, [db.delete(bringConnections).where(scope), db.delete(bringSyncItems).where(itemScope)]);
    },

    syncItems: (planId: string) => db.select().from(bringSyncItems).where(and(itemScope, eq(bringSyncItems.planId, planId))),

    /** Remembers which articles we set for a plan (idempotency, CLAUDE.md §8.2). */
    async replaceSyncItems(planId: string, items: readonly { bringName: string; specification: string }[]): Promise<void> {
      const now = Date.now();
      const rows = items.map((i) => ({ tenantId, planId, bringName: i.bringName, specification: i.specification, syncedAt: now }));
      const statements: BatchItem[] = [db.delete(bringSyncItems).where(and(itemScope, eq(bringSyncItems.planId, planId)))];
      for (const chunk of chunkRows(rows, 5)) statements.push(db.insert(bringSyncItems).values(chunk));
      await runBatch(db, statements);
    },

    async log(status: 'ok' | 'error', message: string): Promise<void> {
      const now = Date.now();
      await runBatch(db, [
        db.insert(bringSyncLog).values({ id: newId(), tenantId, at: now, status, message: message.slice(0, 500) }),
        // keep the log small
        db.delete(bringSyncLog).where(and(eq(bringSyncLog.tenantId, tenantId), lt(bringSyncLog.at, now - 30 * 86_400_000))),
      ]);
    },

    recentLog: (limit = 10) =>
      db.select().from(bringSyncLog).where(eq(bringSyncLog.tenantId, tenantId)).orderBy(desc(bringSyncLog.at)).limit(limit),
  };
}

// ------------------------------------------------------------------ import jobs
export function importJobsRepo(db: Db, tenantId: string) {
  const scope = eq(importJobs.tenantId, tenantId);
  return {
    async create(kind: string, inputKeys: string[] = []): Promise<string> {
      const id = newId();
      await db.insert(importJobs).values({
        id,
        tenantId,
        kind,
        status: 'running',
        inputR2KeysJson: JSON.stringify(inputKeys),
        createdAt: Date.now(),
      });
      return id;
    },
    async finish(id: string, result: { status: 'done' | 'failed'; resultJson?: string | null; error?: string | null }) {
      await db
        .update(importJobs)
        .set({ status: result.status, resultJson: result.resultJson ?? null, error: result.error ?? null })
        .where(and(scope, eq(importJobs.id, id)));
    },
    get: async (id: string) => (await db.select().from(importJobs).where(and(scope, eq(importJobs.id, id))).limit(1))[0] ?? null,
    recent: (sinceMs: number) => db.select().from(importJobs).where(and(scope, gt(importJobs.createdAt, sinceMs))),
  };
}
