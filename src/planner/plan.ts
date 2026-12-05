import { addDays, parseIsoDate, weekdayIndex } from '../shared/dates';
import { SLOT_KEYS, type SlotKey } from '../shared/domain';
import { computeWeekCost, type CostEntry } from './cost';
import { buildFilterContext, fitsSlot, maxTimeForDay, passesHardFilters, type FilterContext } from './filters';
import { buildReason } from './reasons';
import { createRng, hashString } from './rng';
import { scoreRecipe, type ChosenDish, type ScoreContext } from './scoring';
import { entryKey, type PlannedEntry, type PlannerRecipe, type PlanRequest, type PlanResult } from './types';

/** Bonus for a recipe of the kind (favourite / new) a slot was earmarked for. */
const KIND_BONUS = 2;
/** Maximum seeded jitter, keeps re-plans varied without overruling real preferences. */
const JITTER = 0.4;
/** Cents of saving that justify giving up one score point during budget repair. */
const CENTS_PER_SCORE_POINT = 150;
const MAX_BUDGET_SWAPS = 40;

interface Slot {
  date: string;
  slot: SlotKey;
  dayIndex: number;
}

interface WorkingEntry extends Slot {
  recipe: PlannerRecipe;
  servings: number;
  locked: boolean;
  leftoverOf: string | null;
}

/** Portions for one meal: the sum of all members' portion factors, in half steps. */
export function householdServings(members: readonly { portionFactor: number }[]): number {
  if (!members.length) return 2;
  const sum = members.reduce((acc, m) => acc + m.portionFactor, 0);
  return Math.max(1, Math.round(sum * 2) / 2);
}

export function weekSlots(req: Pick<PlanRequest, 'weekStart' | 'settings'>): Slot[] {
  const slots: Slot[] = [];
  const days = [...new Set(req.settings.cookDays)].sort((a, b) => a - b);
  for (const dayIndex of days) {
    const configured = req.settings.mealSlots[String(dayIndex)];
    const daySlots = configured && configured.length ? configured : (['dinner'] as SlotKey[]);
    for (const slot of SLOT_KEYS) {
      if (daySlots.includes(slot)) slots.push({ date: addDays(req.weekStart, dayIndex), slot, dayIndex });
    }
  }
  return slots;
}

function slotAllows(recipe: PlannerRecipe, slot: Slot, req: PlanRequest): boolean {
  if (!fitsSlot(recipe, slot.slot)) return false;
  const maxTime = maxTimeForDay(req.settings, slot.dayIndex);
  return maxTime === null || recipe.totalMin <= maxTime;
}

function toCostEntries(entries: readonly WorkingEntry[]): CostEntry[] {
  return entries.map((e) => ({ key: entryKey(e), recipe: e.recipe, servings: e.servings }));
}

function contextFor(req: PlanRequest, entries: readonly WorkingEntry[], target: Slot, wantsLeftovers: boolean): ScoreContext {
  const chosen: ChosenDish[] = entries
    .filter((e) => !(e.date === target.date && e.slot === target.slot) && !e.leftoverOf)
    .map((e) => ({ recipe: e.recipe, dayIndex: e.dayIndex }));
  return {
    settings: req.settings,
    taste: req.taste,
    month: parseIsoDate(req.weekStart).getUTCMonth() + 1,
    chosen,
    dayIndex: target.dayIndex,
    wantsLeftovers,
  };
}

/**
 * Builds a week plan: hard filters → scoring → greedy selection → budget repair by
 * local swaps (CLAUDE.md §7). Pure and deterministic for a given request.
 */
export function planWeek(req: PlanRequest): PlanResult {
  const notices: string[] = [];
  const filter: FilterContext = buildFilterContext(req.settings, req.members);
  const all = [...req.recipes].sort((a, b) => a.id.localeCompare(b.id));
  const byId = new Map(all.map((r) => [r.id, r]));
  const pool = all.filter((r) => passesHardFilters(r, filter));
  const rejected = all.length - pool.length;
  const servings = householdServings(req.members);
  const rng = createRng(req.seed);
  const jitter = (recipe: PlannerRecipe) => (hashString(`${req.seed}:${recipe.id}`) / 4294967296) * JITTER;

  const slots = weekSlots(req);
  const entries: WorkingEntry[] = [];
  const used = new Set<string>();

  // 1. Locked dishes stay exactly where they are.
  for (const locked of req.locked) {
    const recipe = byId.get(locked.recipeId);
    if (!recipe) continue;
    entries.push({
      date: locked.date,
      slot: locked.slot,
      dayIndex: weekdayIndex(locked.date),
      recipe,
      servings: locked.servings,
      locked: true,
      leftoverOf: null,
    });
    used.add(recipe.id);
  }
  const isTaken = (s: Slot) => entries.some((e) => e.date === s.date && e.slot === s.slot);
  const open = slots.filter((s) => !isTaken(s));

  // 2. Lunch slots that leftovers of the previous evening can cover.
  const leftoverSource = new Map<string, Slot>();
  if (req.settings.leftoverLunch) {
    for (const lunch of open.filter((s) => s.slot === 'lunch')) {
      const previousDinner = slots.find((s) => s.slot === 'dinner' && s.date === addDays(lunch.date, -1));
      if (previousDinner) leftoverSource.set(entryKey(lunch), previousDinner);
    }
  }
  const feedsLeftovers = (s: Slot) => [...leftoverSource.values()].some((src) => src.date === s.date && src.slot === s.slot);

  // 3. Earmark slots for favourites vs. new suggestions according to the slider.
  const mainOpen = open.filter((s) => s.slot !== 'breakfast');
  const availableNew = pool.filter((r) => r.status === 'suggested' && !used.has(r.id)).length;
  const availableFav = pool.filter((r) => r.status === 'library' && !used.has(r.id)).length;
  const fillable = mainOpen.filter((s) => !leftoverSource.has(entryKey(s)));
  const toFill = fillable.length;
  let wantNew = Math.round((toFill * (100 - req.settings.favoritesRatio)) / 100);
  if (wantNew > availableNew) {
    if (toFill > 0 && req.settings.favoritesRatio < 100) {
      notices.push(
        availableNew === 0
          ? 'Gerade gibt es keine passenden Neuvorschläge – wir haben mit euren Favoriten aufgefüllt.'
          : `Es gibt nur ${availableNew} passende Neuvorschläge – der Rest kommt aus euren Favoriten.`,
      );
    }
    wantNew = availableNew;
  }
  if (toFill - wantNew > availableFav) wantNew = Math.min(availableNew, toFill - availableFav);
  const kinds = rng.shuffle(
    fillable.map((_, i) => (i < wantNew ? 'suggested' : 'library') as PlannerRecipe['status']),
  );
  const kindOf = new Map(fillable.map((s, i) => [entryKey(s), kinds[i] ?? 'library']));

  // 4. Greedy selection, slot by slot.
  let emptySlots = 0;
  for (const slot of open) {
    const key = entryKey(slot);
    const source = leftoverSource.get(key);
    if (source) {
      const sourceEntry = entries.find((e) => e.date === source.date && e.slot === source.slot);
      if (sourceEntry && sourceEntry.recipe.keepsDays >= 2 && slotAllows(sourceEntry.recipe, slot, req)) {
        entries.push({ ...slot, recipe: sourceEntry.recipe, servings, locked: false, leftoverOf: entryKey(sourceEntry) });
        continue;
      }
    }
    const ctx = contextFor(req, entries, slot, feedsLeftovers(slot));
    let best: { recipe: PlannerRecipe; value: number } | null = null;
    for (const recipe of pool) {
      if (used.has(recipe.id) || !slotAllows(recipe, slot, req)) continue;
      const value =
        scoreRecipe(recipe, ctx).total + (kindOf.get(key) === recipe.status ? KIND_BONUS : 0) + jitter(recipe);
      if (!best || value > best.value) best = { recipe, value };
    }
    if (!best) {
      emptySlots++;
      continue;
    }
    entries.push({ ...slot, recipe: best.recipe, servings, locked: false, leftoverOf: null });
    used.add(best.recipe.id);
  }

  if (emptySlots > 0) {
    notices.push(
      `Für eure Filter gibt es nur ${pool.length} passende Rezepte – ${emptySlots} Mahlzeit(en) bleiben offen. ` +
        'Importiert mehr Favoriten oder lockert die Vorlieben.',
    );
  }

  // 5. Budget repair: swap dishes for cheaper ones with the smallest loss in score.
  const budget = req.settings.weeklyBudgetCents;
  let cost = computeWeekCost(toCostEntries(entries));
  for (let i = 0; i < MAX_BUDGET_SWAPS && cost.totalCents > budget; i++) {
    let bestSwap: { index: number; recipe: PlannerRecipe; value: number } | null = null;
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[index];
      if (!entry || entry.locked || entry.leftoverOf) continue;
      const dependents = entries.filter((e) => e.leftoverOf === entryKey(entry));
      const ctx = contextFor(req, entries, entry, dependents.length > 0);
      const currentScore = scoreRecipe(entry.recipe, ctx).total;
      for (const candidate of pool) {
        if (used.has(candidate.id) || !slotAllows(candidate, entry, req)) continue;
        if (dependents.length && candidate.keepsDays < 2) continue;
        const trial = entries.map((e) =>
          e === entry || e.leftoverOf === entryKey(entry) ? { ...e, recipe: candidate } : e,
        );
        const saving = cost.totalCents - computeWeekCost(toCostEntries(trial)).totalCents;
        if (saving <= 0) continue;
        const loss = currentScore - scoreRecipe(candidate, ctx).total;
        const value = saving - loss * CENTS_PER_SCORE_POINT;
        if (!bestSwap || value > bestSwap.value) bestSwap = { index, recipe: candidate, value };
      }
    }
    if (!bestSwap) break;
    const target = entries[bestSwap.index];
    if (!target) break;
    const targetKey = entryKey(target);
    used.delete(target.recipe.id);
    used.add(bestSwap.recipe.id);
    for (const e of entries) {
      if (e === target || e.leftoverOf === targetKey) e.recipe = bestSwap.recipe;
    }
    cost = computeWeekCost(toCostEntries(entries));
  }
  if (cost.totalCents > budget && entries.length) {
    const over = ((cost.totalCents - budget) / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
    notices.push(`Der Plan liegt ca. ${over} über eurem Budget – günstigere passende Gerichte gibt es gerade nicht.`);
  }

  // 6. Final scores, costs and reasons.
  const slotOrder = (s: string) => SLOT_KEYS.indexOf(s as SlotKey);
  entries.sort((a, b) => a.date.localeCompare(b.date) || slotOrder(a.slot) - slotOrder(b.slot));
  const planned: PlannedEntry[] = entries.map((entry) => {
    const ctx = contextFor(req, entries, entry, entries.some((e) => e.leftoverOf === entryKey(entry)));
    const score = scoreRecipe(entry.recipe, ctx);
    return {
      date: entry.date,
      slot: entry.slot,
      recipeId: entry.recipe.id,
      servings: entry.servings,
      locked: entry.locked,
      leftoverOf: entry.leftoverOf,
      reason: entry.leftoverOf ? 'Reste vom Vortag – einmal kochen, zweimal essen.' : buildReason(entry.recipe, score, req.settings),
      costCents: cost.perEntry.get(entryKey(entry)) ?? 0,
      score: score.total,
    };
  });

  return {
    entries: planned,
    totalCostCents: cost.totalCents,
    withinBudget: cost.totalCents <= budget,
    notices,
    pool: {
      library: pool.filter((r) => r.status === 'library').length,
      suggested: pool.filter((r) => r.status === 'suggested').length,
      rejected,
    },
  };
}
