import { costPerServingCents, mainIngredient, type PlannerRecipe } from '../../planner';
import { matchIngredient } from '../../shared/ingredients';
import type { RecipeInput } from '../../shared/schemas';
import type { RecipeCardDto, RecipeDetailDto } from '../../shared/types';
import { newId } from '../crypto';
import type { Db } from '../db/client';
import { loadCatalog } from '../db/global';
import type { Repos, StoredRecipe, StoredRecipeWithSteps } from '../db/repos';
import { AI_IMAGE_PREFIX, isAiImageKey } from '../db/repos/images';
import type { AppEnv } from '../env';
import { createLlmProvider } from '../llm';
import { createImageGenerator, describeDishForPhoto } from '../llm/image';
import { HttpError, notFound } from '../middleware/errors';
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
    imageGenerated: isAiImageKey(recipe.imageKey),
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

/** AI pictures per household and day: protects the free daily allowance of Workers AI (about 60 neurons each). */
export const DAILY_AI_IMAGES = 40;

/**
 * Gives a dish without a photo an AI picture and returns its URL (CLAUDE.md §6a.5). The
 * picture is created once and then stored like an uploaded photo. With `replace` an
 * existing AI picture is made anew; a photo of the household is never replaced.
 */
export async function ensureDishImage(env: AppEnv, db: Db, repos: Repos, recipeId: string, replace = false): Promise<string> {
  const recipe = await repos.recipes.get(recipeId);
  if (!recipe) throw notFound('Das Rezept');
  const previous = recipe.imageKey;
  const existing = imageUrl(previous);
  if (existing && !(replace && isAiImageKey(previous))) return existing;

  const generator = createImageGenerator(env);
  if (!generator) throw new HttpError(503, 'Bilder können hier nicht erstellt werden.', 'ai_unavailable');
  if ((await repos.images.countAiSince(Date.now() - 86_400_000)) >= DAILY_AI_IMAGES) {
    throw new HttpError(429, 'Für heute sind genug Bilder erstellt – morgen geht es weiter.', 'image_quota');
  }

  const catalog = await loadCatalog(db);
  const visible = recipe.ingredients.flatMap((ingredient) => {
    const item = ingredient.ingredientId ? catalog.index.byId.get(ingredient.ingredientId) : undefined;
    // Salt, oil and spices are in every dish and tell the picture nothing.
    return ingredient.optional || item?.pantryDefault ? [] : [item?.name ?? ingredient.rawText];
  });
  let key: string;
  try {
    const prompt = await describeDishForPhoto(createLlmProvider(env), recipe.title, visible, recipe.steps.map((step) => step.text));
    const image = await generator.generate(prompt);
    key = `t/${repos.tenantId}/recipes/${AI_IMAGE_PREFIX}${newId()}.${image.contentType === 'image/jpeg' ? 'jpg' : image.contentType.slice(6)}`;
    await repos.images.putBase64(key, 'recipes', image.contentType, image.base64);
  } catch (error) {
    console.error(JSON.stringify({ level: 'error', scope: 'dish-image', detail: error instanceof Error ? error.message.slice(0, 200) : 'unknown' }));
    throw new HttpError(503, 'Das Bild konnte gerade nicht erstellt werden.', 'ai_unavailable');
  }
  if (await repos.recipes.swapImage(recipeId, previous, key)) {
    if (previous) await repos.images.remove(previous);
    return imageUrl(key) as string;
  }
  // Another request was faster: keep its picture.
  await repos.images.remove(key);
  const current = imageUrl((await repos.recipes.get(recipeId))?.imageKey ?? null);
  if (!current) throw notFound('Das Rezept');
  return current;
}
