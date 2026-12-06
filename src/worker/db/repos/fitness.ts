import { and, eq } from 'drizzle-orm';
import { safeJsonParse } from '../../../shared/json';
import { fitnessProfileSchema, type FitnessProfile } from '../../../shared/schemas';
import { defineRead, readOne, type Db, type Read } from '../client';
import { memberFitness, members } from '../schema';

export interface StoredFitness {
  profile: FitnessProfile;
  /** Same seed = same suggestions. */
  seed: number;
  /** How often "another suggestion" was pressed, by `date|slot`. */
  swaps: Record<string, number>;
}

/** Swaps of weeks long gone are dropped so the row does not grow forever. */
const KEEP_SWAPS_DAYS = 35;

function recentSwaps(swaps: Record<string, number>, now: number): Record<string, number> {
  const oldest = new Date(now - KEEP_SWAPS_DAYS * 86_400_000).toISOString().slice(0, 10);
  return Object.fromEntries(Object.entries(swaps).filter(([key]) => key.slice(0, 10) >= oldest));
}

/** Fitness profiles of the household's members. Every query is bound to the tenant. */
export function fitnessRepo(db: Db, tenantId: string) {
  const mine = (memberId: string) => and(eq(memberFitness.tenantId, tenantId), eq(memberFitness.memberId, memberId));
  const read = (memberId: string): Read<StoredFitness | null> =>
    defineRead([db.select().from(memberFitness).where(mine(memberId)).limit(1)], ([rows]) => {
      const row = rows[0];
      const parsed = row ? fitnessProfileSchema.safeParse(safeJsonParse(row.profileJson, null)) : null;
      if (!row || !parsed?.success) return null;
      return { profile: parsed.data, seed: row.planSeed, swaps: safeJsonParse(row.swapsJson, {}) };
    });
  const get = (memberId: string): Promise<StoredFitness | null> => readOne(db, read(memberId));

  return {
    read,
    get,
    /** Stores the profile of a member of this household; false when the member is not one of them. */
    async save(memberId: string, profile: FitnessProfile): Promise<boolean> {
      const owner = await db
        .select({ id: members.id })
        .from(members)
        .where(and(eq(members.tenantId, tenantId), eq(members.id, memberId)))
        .limit(1);
      if (!owner.length) return false;
      const row = { memberId, tenantId, profileJson: JSON.stringify(profile), updatedAt: Date.now() };
      await db
        .insert(memberFitness)
        .values(row)
        .onConflictDoUpdate({
          target: memberFitness.memberId,
          set: { profileJson: row.profileJson, updatedAt: row.updatedAt },
          setWhere: eq(memberFitness.tenantId, tenantId),
        });
      return true;
    },
    /** Counts one "another suggestion" for a meal of a day. */
    async swap(memberId: string, key: string): Promise<void> {
      const current = await get(memberId);
      if (!current) return;
      const now = Date.now();
      const swaps = recentSwaps({ ...current.swaps, [key]: (current.swaps[key] ?? 0) + 1 }, now);
      await db.update(memberFitness).set({ swapsJson: JSON.stringify(swaps), updatedAt: now }).where(mine(memberId));
    },
  };
}
