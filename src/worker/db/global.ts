import { and, eq, isNotNull, lt, notInArray, or } from 'drizzle-orm';
import type { CatalogIngredient } from '../../shared/catalog';
import type { BaseUnit, CategoryKey, IngredientRole, IngredientTag } from '../../shared/domain';
import { buildCatalogIndex, type CatalogIndex } from '../../shared/ingredients';
import { safeJsonParse } from '../../shared/json';
import { newId } from '../crypto';
import type { Db } from './client';
import { authThrottle, images, ingredientsCatalog, recipes, tenants } from './schema';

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
      const row: TenantRow = { id: newId(), createdAt: Date.now(), ...input };
      await db.insert(tenants).values(row);
      return row;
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
    async purgeOlderThan(timestamp: number) {
      await db.delete(authThrottle).where(lt(authThrottle.updatedAt, timestamp));
    },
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

const CATALOG_TTL_MS = 5 * 60_000;
let cached: { at: number; catalog: Catalog } | null = null;

/** The global ingredient catalog; cached per isolate because it changes only with migrations. */
export async function loadCatalog(db: Db, now: number = Date.now()): Promise<Catalog> {
  if (cached && now - cached.at < CATALOG_TTL_MS && cached.catalog.items.length) return cached.catalog;
  const rows = await db.select().from(ingredientsCatalog).orderBy(ingredientsCatalog.name);
  const items = rows.map(toCatalogIngredient);
  const catalog = { items, index: buildCatalogIndex(items) };
  cached = { at: now, catalog };
  return catalog;
}

export function resetCatalogCache(): void {
  cached = null;
}
