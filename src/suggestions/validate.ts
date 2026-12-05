import {
  buildFilterContext,
  checkHardFilters,
  costPerServingCents,
  estimateNutrition,
  NO_SIGNALS,
  toPlannerRecipe,
  type FilterContext,
} from '../planner';
import type { RecipeInput } from '../shared/schemas';
import type { SuggestionContext } from './types';

export interface ValidationResult {
  ok: boolean;
  /** German reasons, fed back to the model on the second attempt. */
  reasons: string[];
  /** The recipe with nutrition recalculated from the catalog. */
  recipe: RecipeInput;
  costPerServingCents: number;
}

const MIN_KCAL = 150;
const MAX_KCAL = 1300;
const HARMLESS_UNMAPPED = /^(wasser|leitungswasser|eiswürfel)$/i;

const normalizeTitle = (title: string) => title.toLowerCase().replace(/[^a-zäöüß0-9]/g, '');

/**
 * Deterministic check of a generated dish (CLAUDE.md §6a.4): never trust the model.
 * Hard filters run again, every ingredient must be in the catalog, and nutrition and
 * price are recalculated from our own data instead of taking the model's numbers.
 */
export function validateSuggestion(
  recipe: RecipeInput,
  ctx: SuggestionContext,
  filter: FilterContext = buildFilterContext(ctx.settings, ctx.members),
): ValidationResult {
  const reasons: string[] = [];

  const ingredients = recipe.ingredients.filter((i) => !(i.ingredientId === null && HARMLESS_UNMAPPED.test(i.rawText.trim())));
  const unmapped = ingredients.filter((i) => !i.ingredientId || !ctx.deps.catalog.has(i.ingredientId));
  if (unmapped.length) {
    reasons.push(`Zutaten nicht im Katalog: ${unmapped.map((i) => i.rawText).join(', ')}`);
  }
  if (ingredients.length < 3) reasons.push('zu wenige Zutaten');
  if (ingredients.some((i) => i.ingredientId && (i.qty === null || i.qty <= 0))) {
    reasons.push('Zutaten ohne Mengenangabe');
  }
  if (recipe.steps.length < 2) reasons.push('zu wenige Zubereitungsschritte');

  const title = normalizeTitle(recipe.title);
  if (ctx.existingTitles.some((t) => normalizeTitle(t) === title)) reasons.push('Gericht existiert bereits');

  const totalMin = recipe.prepMin + recipe.cookMin;
  if (totalMin <= 0) reasons.push('Zubereitungszeit fehlt');
  if (ctx.maxTimeMin !== null && totalMin > ctx.maxTimeMin) {
    reasons.push(`dauert ${totalMin} Min, erlaubt sind höchstens ${ctx.maxTimeMin} Min`);
  }

  const planner = toPlannerRecipe(
    {
      id: 'candidate',
      title: recipe.title,
      source: 'generated',
      status: 'suggested',
      favorite: false,
      servings: recipe.servings,
      prepMin: recipe.prepMin,
      cookMin: recipe.cookMin,
      // Ignore the model's nutrition claims.
      kcal: null,
      proteinG: null,
      carbsG: null,
      fatG: null,
      mealPrepFriendly: recipe.mealPrepFriendly,
      keepsDays: recipe.keepsDays,
      kidFriendly: recipe.kidFriendly,
      equipment: recipe.equipment,
      tags: recipe.tags,
      cuisine: recipe.cuisine,
      ingredients,
    },
    NO_SIGNALS,
    ctx.deps,
  );

  reasons.push(...checkHardFilters(planner, filter));

  const nutrition = estimateNutrition(planner.ingredients, recipe.servings, ctx.deps.catalog);
  if (!nutrition) {
    reasons.push('Nährwerte nicht berechenbar');
  } else if (nutrition.kcal < MIN_KCAL || nutrition.kcal > MAX_KCAL) {
    reasons.push(`unplausible Portion (${nutrition.kcal} kcal) – Mengen prüfen`);
  }

  const cost = costPerServingCents(planner);
  if (ctx.budgetPerServingCents !== null && cost > ctx.budgetPerServingCents * 1.5) {
    reasons.push(`zu teuer (ca. ${(cost / 100).toFixed(2)} € pro Portion)`);
  }

  return {
    ok: reasons.length === 0,
    reasons,
    recipe: {
      ...recipe,
      ingredients,
      source: 'generated',
      favorite: false,
      kcal: nutrition?.kcal ?? null,
      proteinG: nutrition?.proteinG ?? null,
      carbsG: nutrition?.carbsG ?? null,
      fatG: nutrition?.fatG ?? null,
    },
    costPerServingCents: cost,
  };
}
