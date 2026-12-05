import { costPerServingCents, mainIngredient, type PlannerRecipe } from '../../planner';
import { matchIngredient } from '../../shared/ingredients';
import type { RecipeInput } from '../../shared/schemas';
import type { RecipeCardDto, RecipeDetailDto } from '../../shared/types';
import type { Repos, StoredRecipe, StoredRecipeWithSteps } from '../db/repos';
import type { HouseholdContext } from './household';

export const imageUrl = (key: string | null) => (key ? `/api/images/${key.split('/').map(encodeURIComponent).join('/')}` : null);

/** Key of the placeholder illustration shown when a recipe has no photo. */
export function illustrationFor(recipe: PlannerRecipe): string {
  const title = recipe.title.toLowerCase();
  if (/suppe|eintopf|curry|chili/.test(title)) return 'soup';
  if (/bowl|salat/.test(title)) return 'bowl';
  if (recipe.tags.includes('Frühstück')) return 'breakfast';
  const main = mainIngredient(recipe);
  const tags = main?.tags ?? [];
  if (tags.includes('fish') || tags.includes('seafood')) return 'fish';
  if (tags.includes('poultry')) return 'poultry';
  if (tags.includes('meat')) return 'meat';
  if (tags.includes('egg')) return 'egg';
  if (/pasta|nudel|spaghetti|lasagne|gnocchi/.test(title) || main?.role === 'carb') return 'pasta';
  if (recipe.equipment.includes('oven')) return 'oven';
  return 'veggie';
}

export function toCardDto(recipe: StoredRecipe, planner: PlannerRecipe, titles: ReadonlyMap<string, string>): RecipeCardDto {
  const metaTitles = (recipe.generationMeta?.inspiredByTitles as string[] | undefined) ?? [];
  const inspiredBy = recipe.inspiredByRecipeIds.map((id) => titles.get(id)).filter((t): t is string => !!t);
  return {
    id: recipe.id,
    title: recipe.title,
    description: recipe.description,
    source: recipe.source,
    status: recipe.status,
    sourceRef: recipe.sourceRef,
    favorite: recipe.favorite,
    imageUrl: imageUrl(recipe.imageKey),
    illustration: illustrationFor(planner),
    tags: recipe.tags,
    cuisine: recipe.cuisine,
    totalMin: recipe.prepMin + recipe.cookMin,
    servings: recipe.servings,
    kcal: planner.kcal,
    proteinG: planner.proteinG,
    carbsG: planner.carbsG,
    fatG: planner.fatG,
    nutritionEstimated: recipe.kcal === null || recipe.nutritionEstimated,
    mealPrepFriendly: recipe.mealPrepFriendly,
    kidFriendly: recipe.kidFriendly,
    equipment: recipe.equipment,
    costPerServingCents: costPerServingCents(planner),
    inspiredBy: inspiredBy.length ? inspiredBy : metaTitles,
    rating: planner.rating,
    cookedCount: planner.cookedCount,
  };
}

export function toDetailDto(
  recipe: StoredRecipeWithSteps,
  planner: PlannerRecipe,
  household: HouseholdContext,
  titles: ReadonlyMap<string, string>,
): RecipeDetailDto {
  return {
    ...toCardDto(recipe, planner, titles),
    sourceUrl: recipe.sourceUrl,
    imageKey: recipe.imageKey,
    prepMin: recipe.prepMin,
    cookMin: recipe.cookMin,
    keepsDays: recipe.keepsDays,
    ingredients: recipe.ingredients.map((ing) => ({
      id: ing.id,
      ingredientId: ing.ingredientId,
      name: (ing.ingredientId && household.catalog.index.byId.get(ing.ingredientId)?.name) || ing.rawText,
      rawText: ing.rawText,
      qty: ing.qty,
      unit: ing.unit,
      note: ing.note,
      optional: ing.optional,
    })),
    steps: recipe.steps,
    createdAt: recipe.createdAt,
  };
}

/** Maps free-text ingredients to the catalog where the client did not pick one. */
export function withCatalogMapping(input: RecipeInput, household: HouseholdContext): RecipeInput {
  return {
    ...input,
    ingredients: input.ingredients.map((ing) => {
      const known = ing.ingredientId && household.catalog.index.byId.has(ing.ingredientId) ? ing.ingredientId : null;
      return { ...ing, ingredientId: known ?? matchIngredient(ing.rawText, household.catalog.index) };
    }),
  };
}

/** Image keys must live inside the tenant's own prefix. */
export function ownsImageKey(tenantId: string, key: string | null): boolean {
  return key === null || key.startsWith(`t/${tenantId}/`);
}

export async function createRecipe(repos: Repos, household: HouseholdContext, input: RecipeInput): Promise<string> {
  const mapped = withCatalogMapping(input, household);
  return repos.recipes.create(mapped, { status: 'library', nutritionEstimated: mapped.kcal === null });
}

export async function updateRecipe(repos: Repos, household: HouseholdContext, id: string, input: RecipeInput): Promise<boolean> {
  const mapped = withCatalogMapping(input, household);
  return repos.recipes.update(id, mapped, { nutritionEstimated: mapped.kcal === null });
}
