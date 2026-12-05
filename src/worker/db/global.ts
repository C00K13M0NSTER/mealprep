import { and, eq, isNotNull, isNull, lt, ne, notInArray, or } from 'drizzle-orm';
import type { CatalogIngredient } from '../../shared/catalog';
import type { BaseUnit, CategoryKey, IngredientRole, IngredientTag } from '../../shared/domain';
import { buildCatalogIndex, type CatalogIndex } from '../../shared/ingredients';
import { safeJsonParse } from '../../shared/json';
import { newId, randomToken } from '../crypto';
import type { Db } from './client';
import { appConfig, authThrottle, bringConnections, images, ingredientsCatalog, recipes, tenants } from './schema';

let sessionSecret: string | null = null;

/**
 * Signing key for sessions when no SESSION_SECRET is configured: random, created on first
 * use and kept in the database, so setting a PIN is enough to run the app. Whoever can
 * read the database could forge a session with it – but can read all data anyway.
 * Setting SESSION_SECRET keeps the key out of the database.
 */
export async function generatedSessionSecret(db: Db): Promise<string> {
  if (sessionSecret) return sessionSecret;
  const stored = () => db.select().from(appConfig).where(eq(appConfig.key, 'session_secret')).limit(1);
  let row = (await stored())[0];
  if (!row) {
    // Two first requests at once: only one insert wins, both read the same value back.
    await db.insert(appConfig).values({ key: 'session_secret', value: randomToken(32) }).onConflictDoNothing();
    row = (await stored())[0];
  }
  if (!row) throw new Error('session secret could not be stored');
  sessionSecret = row.value;
  return sessionSecret;
}

/**
 * Global (not tenant-scoped) data access: the tenant registry, login throttling and the
 * shared ingredient catalog. Only auth, bootstrap and cron may use the tenant registry;
 * business data always goes through the tenant-scoped repositories.
 */

export type TenantRow = typeof tenants.$inferSelect;

export function tenantStore(db: Db) {
  return {
    list: () => db.select().from(tenants).orderBy(tenants.createdAt),
    getById: async (id: string) => (await db.select().from(tenants).where(eq(tenants.id, id)).limit(1))[0] ?? null,
    getBySlug: async (slug: string) => (await db.select().from(tenants).where(eq(tenants.slug, slug)).limit(1))[0] ?? null,
    async create(input: { slug: string; name: string; pinHash: string; pinSalt: string; bootstrapFingerprint: string | null }) {
      const row: TenantRow = { id: newId(), createdAt: Date.now(), preparedWeek: null, ...input };
      await db.insert(tenants).values(row);
      return row;
    },
    /**
     * Claims the weekly preparation of a household for the given week. False when another
     * cron run already took it, so two overlapping runs never prepare the same household.
     */
    async claimPreparation(id: string, week: string): Promise<boolean> {
      const claimed = await db
        .update(tenants)
        .set({ preparedWeek: week })
        .where(and(eq(tenants.id, id), or(isNull(tenants.preparedWeek), ne(tenants.preparedWeek, week))))
        .returning({ id: tenants.id });
      return claimed.length > 0;
    },
    async updatePin(id: string, pinHash: string, pinSalt: string, bootstrapFingerprint?: string | null) {
      await db
        .update(tenants)
        .set(bootstrapFingerprint === undefined ? { pinHash, pinSalt } : { pinHash, pinSalt, bootstrapFingerprint })
        .where(eq(tenants.id, id));
    },
    async rename(id: string, name: string) {
      await db.update(tenants).set({ name }).where(eq(tenants.id, id));
    },
  };
}

export function throttleStore(db: Db) {
  return {
    get: async (key: string) => (await db.select().from(authThrottle).where(eq(authThrottle.key, key)).limit(1))[0] ?? null,
    async set(key: string, failures: number, lockedUntil: number) {
      const row = { key, failures, lockedUntil, updatedAt: Date.now() };
      await db.insert(authThrottle).values(row).onConflictDoUpdate({ target: authThrottle.key, set: row });
    },
    async clear(key: string) {
      await db.delete(authThrottle).where(eq(authThrottle.key, key));
    },
    async clearAll() {
      await db.delete(authThrottle);
    },
    async purgeOlderThan(timestamp: number) {
      await db.delete(authThrottle).where(lt(authThrottle.updatedAt, timestamp));
    },
  };
}

/** Which households wait for a Bring! sync – one query for the cron instead of one per household. */
export function bringQueue(db: Db) {
  return {
    pending: () =>
      db
        .select({
          tenantId: bringConnections.tenantId,
          slug: tenants.slug,
          pendingPlanId: bringConnections.pendingPlanId,
          pendingSince: bringConnections.pendingSince,
          retryCount: bringConnections.retryCount,
          lastSyncedAt: bringConnections.lastSyncedAt,
        })
        .from(bringConnections)
        .innerJoin(tenants, eq(tenants.id, bringConnections.tenantId))
        .where(
          and(
            isNotNull(bringConnections.pendingPlanId),
            isNotNull(bringConnections.pendingSince),
            isNotNull(bringConnections.listUuid),
            eq(bringConnections.autoSync, true),
          ),
        )
        .orderBy(bringConnections.pendingSince),
  };
}

/** Housekeeping across all households; image content itself is only reachable through the tenant repositories. */
export function imageStore(db: Db) {
  return {
    /** Deletes import screenshots and photos no recipe refers to (abandoned forms), once they are old enough. */
    async purgeUnused(olderThan: number) {
      const inUse = db.select({ key: recipes.imageR2Key }).from(recipes).where(isNotNull(recipes.imageR2Key));
      await db
        .delete(images)
        .where(and(lt(images.createdAt, olderThan), or(eq(images.kind, 'imports'), notInArray(images.key, inUse))));
    },
  };
}

function toCatalogIngredient(row: typeof ingredientsCatalog.$inferSelect): CatalogIngredient {
  return {
    id: row.id,
    name: row.name,
    synonyms: safeJsonParse<string[]>(row.synonymsJson, []),
    category: row.category as CategoryKey,
    defaultUnit: row.defaultUnit as BaseUnit,
    bringName: row.bringName,
    kcal100: row.kcal100g,
    protein100: row.protein100g,
    carbs100: row.carbs100g,
    fat100: row.fat100g,
    gramsPerPiece: row.gramsPerPiece,
    tags: safeJsonParse<IngredientTag[]>(row.tagsJson, []),
    role: row.role as IngredientRole,
    pantryDefault: row.pantryDefault,
    packageSize: row.packageSize,
    packageUnit: row.packageUnit as BaseUnit,
    priceCents: row.priceCents,
    seasonMonths: safeJsonParse<number[]>(row.seasonJson, []),
  };
}

export interface Catalog {
  items: CatalogIngredient[];
  index: CatalogIndex;
}

let cached: Catalog | null = null;

/**
 * The global ingredient catalog. It changes only with a migration, i.e. with a deploy,
 * which starts fresh isolates – so it is loaded once per isolate and kept.
 */
export async function loadCatalog(db: Db): Promise<Catalog> {
  if (cached?.items.length) return cached;
  const rows = await db.select().from(ingredientsCatalog).orderBy(ingredientsCatalog.name);
  const items = rows.map(toCatalogIngredient);
  cached = { items, index: buildCatalogIndex(items) };
  return cached;
}

export function resetCatalogCache(): void {
  cached = null;
}
