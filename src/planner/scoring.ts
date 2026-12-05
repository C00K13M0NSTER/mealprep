import type { GoalKey } from '../shared/domain';
import type { TasteProfile } from '../shared/schemas';
import { costPerServingCents } from './cost';
import type { PlannerIngredient, PlannerRecipe, PlannerSettings, ScoreBreakdown } from './types';

export interface ChosenDish {
  recipe: PlannerRecipe;
  /** 0 = Monday … 6 = Sunday */
  dayIndex: number;
}

export interface ScoreContext {
  settings: PlannerSettings;
  taste: TasteProfile | null;
  /** Month (1-12) of the planned week, for seasonality. */
  month: number;
  /** Dishes already placed in the week (excluding the one being scored). */
  chosen: readonly ChosenDish[];
  dayIndex: number;
  /** True when the next day's lunch should be covered by leftovers of this dish. */
  wantsLeftovers: boolean;
}

/** Weeks within which a repeated dish is penalised. */
export const REPEAT_WINDOW_WEEKS = 3;

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
/** 1 at `good`, 0 at `bad`, linear in between (works for both directions). */
const ramp = (value: number, good: number, bad: number) => clamp((value - bad) / (good - bad));

/** The ingredient a dish is "about": the heaviest protein, else the heaviest carb or vegetable. */
export function mainIngredient(recipe: PlannerRecipe): PlannerIngredient | null {
  const byRole = (roles: string[]) =>
    recipe.ingredients
      .filter((i) => roles.includes(i.role) && !i.optional)
      .sort((a, b) => b.grams - a.grams)[0] ?? null;
  return byRole(['protein']) ?? byRole(['carb', 'vegetable']) ?? recipe.ingredients[0] ?? null;
}

const hasTag = (recipe: PlannerRecipe, tag: string) => recipe.ingredients.some((i) => i.tags.includes(tag as never));

function macroSplit(recipe: PlannerRecipe): { p: number; c: number; f: number } | null {
  if (recipe.proteinG === null || recipe.carbsG === null || recipe.fatG === null) return null;
  const p = recipe.proteinG * 4;
  const c = recipe.carbsG * 4;
  const f = recipe.fatG * 9;
  const total = p + c + f;
  if (total <= 0) return null;
  return { p: (p / total) * 100, c: (c / total) * 100, f: (f / total) * 100 };
}

/** How well a recipe serves one goal, 0..1 (0.5 = unknown). */
export function goalFit(recipe: PlannerRecipe, goal: GoalKey, settings: PlannerSettings): number {
  const vegetables = recipe.ingredients.filter((i) => i.role === 'vegetable').length;
  switch (goal) {
    case 'more_protein':
      return recipe.proteinG === null ? 0.5 : ramp(recipe.proteinG, 40, 10);
    case 'healthy':
      if (recipe.tags.includes('Gesund')) return 1;
      return clamp(vegetables / 4) * 0.7 + (recipe.kcal !== null && recipe.kcal <= 650 ? 0.3 : 0);
    case 'low_carb':
      return recipe.carbsG === null ? 0.5 : ramp(recipe.carbsG, 20, 70);
    case 'less_fat':
      return recipe.fatG === null ? 0.5 : ramp(recipe.fatG, 12, 40);
    case 'low_calorie':
      return recipe.kcal === null ? 0.5 : ramp(recipe.kcal, 400, 800);
    case 'less_sugar':
      return hasTag(recipe, 'added_sugar') ? 0.2 : 1;
    case 'high_fiber': {
      const fibre = recipe.ingredients.filter(
        (i) => i.tags.includes('whole_grain') || i.tags.includes('legume') || i.role === 'vegetable',
      ).length;
      return clamp(fibre / 4);
    }
    case 'anti_inflammatory':
      return clamp(recipe.ingredients.filter((i) => i.tags.includes('anti_inflammatory')).length / 3);
    case 'less_meat':
      return hasTag(recipe, 'meat') ? 0 : hasTag(recipe, 'fish') ? 0.8 : 1;
    case 'more_meat':
      return hasTag(recipe, 'meat') ? 1 : 0;
    case 'quick':
      return ramp(recipe.totalMin, 20, 60);
    case 'family_favorites':
      return recipe.favorite || (recipe.rating ?? 0) > 0 ? 1 : recipe.kidFriendly ? 0.6 : 0.2;
    case 'soulfood':
      return recipe.tags.includes('Soulfood') ? 1 : 0.2;
    case 'meal_prep':
      return recipe.mealPrepFriendly ? 1 : recipe.keepsDays >= 2 ? 0.7 : 0;
    case 'macro_goals': {
      const split = macroSplit(recipe);
      if (!split) return 0.5;
      const target = settings.macroTargets ?? { proteinPct: 30, carbsPct: 40, fatPct: 30 };
      const distance =
        Math.abs(split.p - target.proteinPct) + Math.abs(split.c - target.carbsPct) + Math.abs(split.f - target.fatPct);
      return clamp(1 - distance / 80);
    }
  }
}

function goalsScore(recipe: PlannerRecipe, settings: PlannerSettings): number {
  if (!settings.goals.length) return 0.5;
  let sum = 0;
  for (const goal of settings.goals) sum += goalFit(recipe, goal, settings);
  return sum / settings.goals.length;
}

function favoriteScore(recipe: PlannerRecipe, settings: PlannerSettings): number {
  let score = 0;
  if (recipe.favorite) score += 1;
  if (recipe.rating !== null) score += recipe.rating * 0.5;
  score += (Math.min(recipe.cookedCount, 5) / 5) * 0.3;
  score -= Math.min(recipe.swappedAwayCount, 3) * 0.2;
  if (recipe.status === 'library' && recipe.source !== 'generated') {
    const weight = settings.sourceWeights[recipe.source] ?? 50;
    score += ((weight - 50) / 50) * 0.5;
  }
  return clamp(score, -1, 1.5);
}

/** Similarity to the household's taste profile in -1..1 plus the best matching entry. */
export function tasteScore(recipe: PlannerRecipe, taste: TasteProfile | null): { score: number; match: string | null } {
  if (!taste || !taste.entries.length) return { score: 0, match: null };
  const ingredientIds = new Set(recipe.ingredients.map((i) => i.ingredientId).filter(Boolean));
  const title = recipe.title.toLowerCase();
  let sum = 0;
  let best: { label: string; weight: number } | null = null;
  for (const entry of taste.entries) {
    if (entry.removed) continue;
    let matched = false;
    switch (entry.kind) {
      case 'ingredient':
        matched = ingredientIds.has(entry.key);
        break;
      case 'cuisine':
        matched = recipe.cuisine === entry.key;
        break;
      case 'method':
        matched = recipe.equipment.includes(entry.key as never);
        break;
      case 'tag':
        matched = recipe.tags.includes(entry.key);
        break;
      case 'source':
        matched = recipe.source === entry.key;
        break;
      case 'avoid':
        matched =
          ingredientIds.has(entry.key) ||
          recipe.cuisine === entry.key ||
          recipe.tags.includes(entry.key) ||
          title.includes(entry.key.toLowerCase());
        break;
      case 'note':
        break;
    }
    if (!matched) continue;
    const weight = entry.kind === 'avoid' ? -Math.abs(entry.weight) : entry.weight;
    sum += weight;
    if (weight > 0 && entry.kind !== 'source' && (!best || weight > best.weight)) best = { label: entry.label, weight };
  }
  return { score: clamp(sum / 3, -1, 1), match: best?.label ?? null };
}

function varietyScore(recipe: PlannerRecipe, ctx: ScoreContext): number {
  let score = 0;
  if (recipe.weeksSincePlanned !== null && recipe.weeksSincePlanned <= REPEAT_WINDOW_WEEKS) {
    score -= (REPEAT_WINDOW_WEEKS + 1 - Math.max(0, recipe.weeksSincePlanned)) / (REPEAT_WINDOW_WEEKS + 1);
  }
  const main = mainIngredient(recipe);
  for (const other of ctx.chosen) {
    const adjacent = Math.abs(other.dayIndex - ctx.dayIndex) <= 1;
    const otherMain = mainIngredient(other.recipe);
    const sameMain =
      main && otherMain && (main.ingredientId ? main.ingredientId === otherMain.ingredientId : main.name === otherMain.name);
    if (sameMain) score -= adjacent ? 1 : 0.3;
    if (recipe.cuisine && recipe.cuisine === other.recipe.cuisine) score -= adjacent ? 0.5 : 0.1;
  }
  return clamp(score, -2, 0);
}

const WEEKDAY_DATIVE = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

function overlapScore(recipe: PlannerRecipe, ctx: ScoreContext): { score: number; shared: string[] } {
  const shared: string[] = [];
  for (const ing of recipe.ingredients) {
    if (!ing.ingredientId || ing.pantry || ing.optional) continue;
    // Staples bought in bulk do not create leftovers worth optimising for.
    if (ing.role === 'spice' || ing.role === 'fat') continue;
    const other = ctx.chosen.find((c) => c.recipe.ingredients.some((o) => o.ingredientId === ing.ingredientId && !o.pantry));
    if (other) shared.push(`${ing.label} vom ${WEEKDAY_DATIVE[other.dayIndex] ?? 'anderen Tag'}`);
  }
  return { score: clamp(shared.length / 3), shared };
}

function seasonScore(recipe: PlannerRecipe, month: number): number {
  const seasonal = recipe.ingredients.filter((i) => i.seasonMonths.length > 0);
  if (!seasonal.length) return 0;
  const inSeason = seasonal.filter((i) => i.seasonMonths.includes(month)).length;
  return (inSeason / seasonal.length) * 2 - 1;
}

/** Weighted sum of all scoring components (CLAUDE.md §7.2). */
export function scoreRecipe(recipe: PlannerRecipe, ctx: ScoreContext): ScoreBreakdown {
  const w = ctx.settings.plannerWeights;
  const taste = tasteScore(recipe, ctx.taste);
  const overlap = overlapScore(recipe, ctx);
  const mealPrepActive = ctx.settings.goals.includes('meal_prep');

  const parts = {
    goals: goalsScore(recipe, ctx.settings) * w.goals,
    favorite: favoriteScore(recipe, ctx.settings) * w.favorite,
    taste: taste.score * w.taste,
    variety: varietyScore(recipe, ctx) * w.variety,
    overlap: overlap.score * w.overlap,
    season: seasonScore(recipe, ctx.month) * w.season,
    kidFriendly: ctx.settings.kidFriendly ? (recipe.kidFriendly ? 1 : -0.5) * w.kidFriendly : 0,
    mealPrep:
      ((mealPrepActive ? (recipe.mealPrepFriendly ? 0.6 : recipe.keepsDays >= 2 ? 0.3 : 0) : 0) +
        (ctx.wantsLeftovers ? (recipe.keepsDays >= 2 ? 1.5 : -0.5) : 0)) *
      w.mealPrep,
    cost: (1 - clamp(costPerServingCents(recipe) / 600)) * w.cost,
  };
  const total = Object.values(parts).reduce((a, b) => a + b, 0);
  return { total, ...parts, sharedIngredients: overlap.shared, tasteMatch: taste.match };
}
