import { and, asc, eq } from 'drizzle-orm';
import type { AllergyKey } from '../../../shared/domain';
import { safeJsonParse } from '../../../shared/json';
import {
  DEFAULT_PLANNER_WEIGHTS,
  DEFAULT_SETTINGS,
  type MemberInput,
  type Settings,
  type SettingsPatch,
} from '../../../shared/schemas';
import type { MemberDto } from '../../../shared/types';
import { newId } from '../../crypto';
import { defineRead, readOne, runBatch, type Db, type Read } from '../client';
import { memberFitness, memberPreferences, members, tenantSettings } from '../schema';

export function membersRepo(db: Db, tenantId: string) {
  const scope = eq(members.tenantId, tenantId);
  const listRead = (): Read<MemberDto[]> =>
    defineRead(
      [
        db.select().from(members).where(scope).orderBy(asc(members.position), asc(members.name)),
        db.select().from(memberPreferences).where(eq(memberPreferences.tenantId, tenantId)),
      ],
      ([rows, prefs]) => {
        const byMember = new Map(prefs.map((p) => [p.memberId, p]));
        return rows.map((m) => ({
          id: m.id,
          name: m.name,
          kind: m.kind,
          portionFactor: m.portionFactor,
          avatar: m.avatar,
          dislikes: safeJsonParse<string[]>(byMember.get(m.id)?.dislikesJson, []),
          allergies: safeJsonParse<AllergyKey[]>(byMember.get(m.id)?.allergiesJson, []),
        }));
      },
    );
  return {
    listRead,
    list: (): Promise<MemberDto[]> => readOne(db, listRead()),

    async create(input: MemberInput): Promise<string> {
      const id = newId();
      const position = (await db.select({ id: members.id }).from(members).where(scope)).length;
      await runBatch(db, [
        db.insert(members).values({
          id,
          tenantId,
          name: input.name,
          kind: input.kind,
          portionFactor: input.portionFactor,
          avatar: input.avatar,
          position,
        }),
        db.insert(memberPreferences).values({
          memberId: id,
          tenantId,
          dislikesJson: JSON.stringify(input.dislikes),
          allergiesJson: JSON.stringify(input.allergies),
        }),
      ]);
      return id;
    },

    async update(id: string, input: MemberInput): Promise<boolean> {
      const existing = await db.select({ id: members.id }).from(members).where(and(scope, eq(members.id, id))).limit(1);
      if (!existing.length) return false;
      const prefs = {
        memberId: id,
        tenantId,
        dislikesJson: JSON.stringify(input.dislikes),
        allergiesJson: JSON.stringify(input.allergies),
      };
      await runBatch(db, [
        db
          .update(members)
          .set({ name: input.name, kind: input.kind, portionFactor: input.portionFactor, avatar: input.avatar })
          .where(and(scope, eq(members.id, id))),
        db
          .insert(memberPreferences)
          .values(prefs)
          .onConflictDoUpdate({
            target: memberPreferences.memberId,
            set: { dislikesJson: prefs.dislikesJson, allergiesJson: prefs.allergiesJson },
            setWhere: eq(memberPreferences.tenantId, tenantId),
          }),
      ]);
      return true;
    },

    async remove(id: string): Promise<void> {
      await runBatch(db, [
        db.delete(memberPreferences).where(and(eq(memberPreferences.tenantId, tenantId), eq(memberPreferences.memberId, id))),
        db.delete(memberFitness).where(and(eq(memberFitness.tenantId, tenantId), eq(memberFitness.memberId, id))),
        db.delete(members).where(and(scope, eq(members.id, id))),
      ]);
    },
  };
}

type SettingsRow = typeof tenantSettings.$inferSelect;

function rowToSettings(row: SettingsRow): Settings {
  return {
    stores: safeJsonParse(row.storesJson, DEFAULT_SETTINGS.stores),
    mainStore: (row.mainStore as Settings['mainStore']) ?? null,
    postalCode: row.postalCode ?? null,
    storeBranches: safeJsonParse(row.storeBranchesJson, DEFAULT_SETTINGS.storeBranches),
    weeklyBudgetCents: row.weeklyBudgetCents,
    kidFriendly: row.kidFriendly,
    diet: row.diet as Settings['diet'],
    restrictions: safeJsonParse(row.restrictionsJson, DEFAULT_SETTINGS.restrictions),
    allergies: safeJsonParse(row.allergiesJson, DEFAULT_SETTINGS.allergies),
    goals: safeJsonParse(row.goalsJson, DEFAULT_SETTINGS.goals),
    cookDays: safeJsonParse(row.cookDaysJson, DEFAULT_SETTINGS.cookDays),
    mealSlots: safeJsonParse(row.mealSlotsJson, DEFAULT_SETTINGS.mealSlots),
    equipment: safeJsonParse(row.equipmentJson, DEFAULT_SETTINGS.equipment),
    sourceWeights: safeJsonParse(row.sourceWeightsJson, DEFAULT_SETTINGS.sourceWeights),
    favoritesRatio: row.favoritesRatio,
    inspiredBy: safeJsonParse(row.inspiredByJson, DEFAULT_SETTINGS.inspiredBy),
    maxTimeWeekday: row.maxTimeWeekday,
    maxTimeWeekend: row.maxTimeWeekend,
    leftoverLunch: row.leftoverLunch,
    macroTargets: safeJsonParse(row.macroTargetsJson, null),
    plannerWeights: { ...DEFAULT_PLANNER_WEIGHTS, ...safeJsonParse(row.plannerWeightsJson, {}) },
    onboardingDone: row.onboardingDone,
  };
}

function settingsToRow(tenantId: string, s: Settings): SettingsRow {
  return {
    tenantId,
    storesJson: JSON.stringify(s.stores),
    mainStore: s.mainStore,
    postalCode: s.postalCode,
    storeBranchesJson: JSON.stringify(s.storeBranches),
    weeklyBudgetCents: s.weeklyBudgetCents,
    diet: s.diet,
    restrictionsJson: JSON.stringify(s.restrictions),
    allergiesJson: JSON.stringify(s.allergies),
    goalsJson: JSON.stringify(s.goals),
    cookDaysJson: JSON.stringify(s.cookDays),
    mealSlotsJson: JSON.stringify(s.mealSlots),
    equipmentJson: JSON.stringify(s.equipment),
    sourceWeightsJson: JSON.stringify(s.sourceWeights),
    kidFriendly: s.kidFriendly,
    plannerWeightsJson: JSON.stringify(s.plannerWeights),
    favoritesRatio: s.favoritesRatio,
    inspiredByJson: JSON.stringify(s.inspiredBy),
    maxTimeWeekday: s.maxTimeWeekday,
    maxTimeWeekend: s.maxTimeWeekend,
    leftoverLunch: s.leftoverLunch,
    macroTargetsJson: s.macroTargets ? JSON.stringify(s.macroTargets) : null,
    onboardingDone: s.onboardingDone,
    updatedAt: Date.now(),
  };
}

export function settingsRepo(db: Db, tenantId: string) {
  const read = (): Read<Settings> =>
    defineRead([db.select().from(tenantSettings).where(eq(tenantSettings.tenantId, tenantId)).limit(1)], ([rows]) =>
      rows[0] ? rowToSettings(rows[0]) : { ...DEFAULT_SETTINGS },
    );
  const get = (): Promise<Settings> => readOne(db, read());
  return {
    read,
    get,
    async update(patch: SettingsPatch): Promise<Settings> {
      const next: Settings = { ...(await get()), ...patch };
      if (next.mainStore && !next.stores.includes(next.mainStore)) next.stores = [...next.stores, next.mainStore];
      if (!next.mainStore && next.stores.length) next.mainStore = next.stores[0] ?? null;
      // A branch only makes sense for a chain the household shops at.
      next.storeBranches = Object.fromEntries(Object.entries(next.storeBranches).filter(([store]) => (next.stores as string[]).includes(store)));
      const row = settingsToRow(tenantId, next);
      const { tenantId: _omit, ...set } = row;
      await db.insert(tenantSettings).values(row).onConflictDoUpdate({ target: tenantSettings.tenantId, set });
      return next;
    },
  };
}
