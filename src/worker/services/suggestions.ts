import { householdServings, weekSlots, type PlannerRecipe } from '../../planner';
import { todayIso, parseIsoDate } from '../../shared/dates';
import type { TasteProfile } from '../../shared/schemas';
import {
  deriveTasteProfile,
  generateSuggestions,
  type GenerationResult,
  type StyleExample,
  type SuggestionContext,
} from '../../suggestions';
import type { Repos } from '../db/repos';
import { isAiImageKey } from '../db/repos/images';
import type { AppEnv } from '../env';
import { createLlmProvider, type LlmProvider } from '../llm';
import { buildRecipePool, poolReads, toPlanner, type HouseholdContext, type RecipePool } from './household';

/** Size of the pre-generated pool the cron job keeps per household (CLAUDE.md §6a). */
export const POOL_TARGET = 12;
/** Upper bound for generation inside a user request, to keep it responsive: a full week of dinners. */
export const MAX_LIVE_GENERATION = 7;
/** Suggestions nobody cooked are archived after this many weeks. */
export const STALE_AFTER_WEEKS = 4;

const WEEK_MS = 7 * 86_400_000;

/** Favourites that define the household's style, the explicitly chosen ones first. */
export function pickStyleExamples(pool: RecipePool, household: HouseholdContext, limit = 5): StyleExample[] {
  const chosenIds = new Set(household.settings.inspiredBy.recipeIds);
  const chosenSources = new Set<string>(household.settings.inspiredBy.sources);
  const weight = (r: PlannerRecipe) =>
    (chosenIds.has(r.id) ? 10 : 0) +
    (chosenSources.has(r.source) ? 3 : 0) +
    (r.favorite ? 2 : 0) +
    (r.rating ?? 0) +
    Math.min(r.cookedCount, 3) * 0.5;
  return pool.planner
    .filter((r) => r.status === 'library')
    .map((r) => ({ r, w: weight(r) }))
    .filter((x) => x.w > 0)
    .sort((a, b) => b.w - a.w || a.r.id.localeCompare(b.r.id))
    .slice(0, limit)
    .map(({ r }) => ({
      id: r.id,
      title: r.title,
      source: r.source,
      totalMin: r.totalMin,
      ingredients: r.ingredients.filter((i) => !i.pantry).map((i) => i.name),
    }));
}

/** Recomputes the taste profile from library and feedback and stores it. */
export async function refreshTasteProfile(repos: Repos, household: HouseholdContext): Promise<TasteProfile> {
  const [stored, signals, lastPlanned, archived, current] = await repos.read([
    ...poolReads(repos),
    repos.recipes.listRead(['archived']),
    repos.taste.read(),
  ]);
  const pool = buildRecipePool(household, [stored, signals, lastPlanned]);
  const negatives = archived
    .filter((r) => r.source === 'generated')
    .map((r) => ({ ...toPlanner(r, household), archivedUnused: true }));
  const profile = deriveTasteProfile([...pool.planner, ...negatives], current.profile);
  await repos.taste.save(profile, current.freeTextLikes);
  return profile;
}

export interface GenerateOptions {
  count: number;
  wish?: string;
  plannedTitles?: string[];
  maxTimeMin?: number | null;
  seed?: number;
  /** Generate and validate, but store nothing (used by the AI self-test). */
  dryRun?: boolean;
  /** Use this provider instead of the configured one; null forces the rule-based generator. */
  llm?: LlmProvider | null;
}

/** Generates validated new dishes and stores them as `source = generated`, `status = suggested`. */
export async function generateIntoPool(
  env: AppEnv,
  repos: Repos,
  household: HouseholdContext,
  options: GenerateOptions,
): Promise<{ ids: string[]; result: GenerationResult }> {
  if (options.count <= 0) return { ids: [], result: { suggestions: [], rejected: [], usedFallback: false } };
  const [stored, signals, lastPlanned, archived, taste] = await repos.read([
    ...poolReads(repos),
    repos.recipes.listRead(['archived']),
    repos.taste.read(),
  ]);
  const pool = buildRecipePool(household, [stored, signals, lastPlanned]);
  const { settings } = household;
  const slots = Math.max(1, weekSlots({ weekStart: todayIso(), settings }).length);
  const servings = householdServings(household.plannerMembers);
  const maxTimes = [settings.maxTimeWeekday, settings.maxTimeWeekend].filter((t): t is number => t !== null);

  const ctx: SuggestionContext = {
    settings,
    members: household.plannerMembers,
    catalog: household.catalog.items,
    index: household.catalog.index,
    deps: household.deps,
    taste: taste.profile,
    freeTextLikes: taste.freeTextLikes,
    examples: pickStyleExamples(pool, household),
    plannedTitles: options.plannedTitles ?? [],
    existingTitles: [...pool.stored, ...archived].map((r) => r.title),
    month: parseIsoDate(todayIso()).getUTCMonth() + 1,
    wish: options.wish,
    count: options.count,
    maxTimeMin: options.maxTimeMin !== undefined ? options.maxTimeMin : maxTimes.length ? Math.max(...maxTimes) : null,
    budgetPerServingCents: Math.round(settings.weeklyBudgetCents / (slots * servings)),
    seed: options.seed ?? (Date.now() & 0x7fffffff),
  };

  const result = await generateSuggestions(ctx, options.llm !== undefined ? options.llm : createLlmProvider(env));
  if (options.dryRun) return { ids: [], result };
  const ids = await repos.recipes.createMany(
    result.suggestions.map((suggestion) => ({
      input: suggestion.recipe,
      extras: {
        status: 'suggested',
        inspiredByRecipeIds: suggestion.inspiredByRecipeIds,
        generationMeta: { ...suggestion.meta, inspiredByTitles: suggestion.inspiredByTitles },
        nutritionEstimated: true,
      },
    })),
  );
  return { ids, result };
}

/** Makes sure at least `needed` suggestions exist; generates the missing ones. */
export async function ensurePool(
  env: AppEnv,
  repos: Repos,
  household: HouseholdContext,
  needed: number,
  cap = MAX_LIVE_GENERATION,
): Promise<number> {
  const available = await repos.recipes.count('suggested');
  const missing = Math.min(cap, needed - available);
  if (missing <= 0) return 0;
  const { ids } = await generateIntoPool(env, repos, household, { count: missing });
  return ids.length;
}

/**
 * Archives suggestions that were rated 👎 or stayed uncooked for weeks (CLAUDE.md §6a.6).
 * Archived suggestions feed the taste profile as negative signals.
 */
export async function archiveStaleSuggestions(repos: Repos, now = Date.now()): Promise<number> {
  const [suggested, signals] = await repos.read([repos.recipes.listRead(['suggested']), repos.feedback.signalsRead()]);
  const stale = suggested.filter((recipe) => {
    const signal = signals.get(recipe.id);
    const disliked = (signal?.rating ?? 0) < 0;
    return disliked || (now - recipe.createdAt > STALE_AFTER_WEEKS * WEEK_MS && !signal?.cookedCount);
  });
  const ids = stale.map((recipe) => recipe.id);
  await repos.recipes.patch(ids, { status: 'archived' });
  // Archived suggestions are never shown again; their AI pictures only cost storage.
  await repos.recipes.clearImages(stale.filter((recipe) => isAiImageKey(recipe.imageKey)).map((recipe) => recipe.id));
  return stale.length;
}

/** "In Favoriten übernehmen": a cooked and liked suggestion becomes part of the library. */
export async function adoptSuggestion(repos: Repos, recipeId: string): Promise<boolean> {
  const recipe = await repos.recipes.get(recipeId);
  if (!recipe || recipe.source !== 'generated') return false;
  await repos.recipes.patch(recipeId, { status: 'library', favorite: true });
  return true;
}
