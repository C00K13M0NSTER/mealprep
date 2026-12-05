import { weekdayIndex } from '../shared/dates';
import { computeWeekCost } from './cost';
import { buildFilterContext, fitsSlot, maxTimeForDay, passesHardFilters } from './filters';
import { buildReason } from './reasons';
import { scoreRecipe, type ScoreContext } from './scoring';
import { entryKey, type PlannedEntry, type PlannerRecipe, type PlanRequest } from './types';
import { parseIsoDate } from '../shared/dates';

export interface Alternative {
  recipeId: string;
  reason: string;
  score: number;
  /** Cost of the dish within the week if it replaced the current one. */
  costCents: number;
}

const WISH_STOPWORDS = new Set([
  'lieber',
  'gerne',
  'gern',
  'bitte',
  'was',
  'etwas',
  'mit',
  'und',
  'oder',
  'ein',
  'eine',
  'einen',
  'mal',
  'mehr',
  'heute',
  'wir',
  'wollen',
  'möchten',
  'hätten',
  'das',
  'der',
  'die',
  'den',
  'für',
  'als',
  'statt',
  'irgendwas',
  'gericht',
  'essen',
]);

/** Splits a free-text wish ("lieber was mit Lachs, ohne Reis") into wanted and unwanted terms. */
export function parseWish(wish: string | undefined): { want: string[]; avoid: string[] } {
  const want: string[] = [];
  const avoid: string[] = [];
  if (!wish) return { want, avoid };
  let negate = false;
  for (const raw of wish.toLowerCase().split(/[\s,.;!?]+/)) {
    const word = raw.replace(/[^a-zäöüß-]/g, '');
    if (!word) continue;
    if (word === 'ohne' || word === 'kein' || word === 'keine' || word === 'keinen' || word === 'nicht') {
      negate = true;
      continue;
    }
    if (word === 'aber' || word === 'sondern' || word === 'dafür') {
      negate = false;
      continue;
    }
    if (word.length < 3 || WISH_STOPWORDS.has(word)) continue;
    (negate ? avoid : want).push(word);
  }
  return { want, avoid };
}

function wishScore(recipe: PlannerRecipe, wish: { want: string[]; avoid: string[] }): number {
  if (!wish.want.length && !wish.avoid.length) return 0;
  const haystack = [recipe.title, recipe.cuisine ?? '', ...recipe.tags, ...recipe.ingredients.map((i) => i.name)]
    .join(' ')
    .toLowerCase();
  let score = 0;
  for (const term of wish.want) if (haystack.includes(term)) score += 3;
  for (const term of wish.avoid) if (haystack.includes(term)) score -= 5;
  return score;
}

/**
 * Alternatives for one planned dish ("Tauschen", CLAUDE.md §6.2): the best candidates that
 * are not in the plan yet, with at least one favourite and one new suggestion when available.
 */
export function suggestAlternatives(
  req: PlanRequest,
  current: readonly PlannedEntry[],
  targetKey: string,
  options: { wish?: string; count?: number } = {},
): Alternative[] {
  const count = options.count ?? 3;
  const target = current.find((e) => entryKey(e) === targetKey);
  if (!target) return [];
  const byId = new Map(req.recipes.map((r) => [r.id, r]));
  const filter = buildFilterContext(req.settings, req.members);
  const dayIndex = weekdayIndex(target.date);
  const maxTime = maxTimeForDay(req.settings, dayIndex);
  const usedIds = new Set(current.map((e) => e.recipeId));
  const hasDependents = current.some((e) => e.leftoverOf === targetKey);
  const wish = parseWish(options.wish);

  const others = current.filter((e) => entryKey(e) !== targetKey && e.leftoverOf !== targetKey);
  const ctx: ScoreContext = {
    settings: req.settings,
    taste: req.taste,
    month: parseIsoDate(req.weekStart).getUTCMonth() + 1,
    chosen: others
      .filter((e) => !e.leftoverOf)
      .flatMap((e) => {
        const recipe = byId.get(e.recipeId);
        return recipe ? [{ recipe, dayIndex: weekdayIndex(e.date) }] : [];
      }),
    dayIndex,
    wantsLeftovers: hasDependents,
  };

  const scored = req.recipes
    .filter(
      (r) =>
        !usedIds.has(r.id) &&
        passesHardFilters(r, filter) &&
        fitsSlot(r, target.slot) &&
        (maxTime === null || r.totalMin <= maxTime) &&
        (!hasDependents || r.keepsDays >= 2),
    )
    .map((recipe) => {
      const breakdown = scoreRecipe(recipe, ctx);
      return { recipe, breakdown, value: breakdown.total + wishScore(recipe, wish) };
    })
    .sort((a, b) => b.value - a.value || a.recipe.id.localeCompare(b.recipe.id));

  const picked: typeof scored = [];
  const take = (item: (typeof scored)[number] | undefined) => {
    if (item && !picked.includes(item) && picked.length < count) picked.push(item);
  };
  take(scored.find((s) => s.recipe.status === 'library'));
  take(scored.find((s) => s.recipe.status === 'suggested'));
  for (const item of scored) take(item);
  picked.sort((a, b) => b.value - a.value);

  return picked.map(({ recipe, breakdown, value }) => {
    const trial = [
      ...others.flatMap((e) => {
        const r = byId.get(e.recipeId);
        return r ? [{ key: entryKey(e), recipe: r, servings: e.servings }] : [];
      }),
      { key: targetKey, recipe, servings: target.servings },
    ];
    return {
      recipeId: recipe.id,
      reason: buildReason(recipe, breakdown, req.settings),
      score: value,
      costCents: computeWeekCost(trial).perEntry.get(targetKey) ?? 0,
    };
  });
}
