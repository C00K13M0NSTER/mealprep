/**
 * Client for the unofficial KptnCook API.
 *
 * KptnCook has no official public API. Endpoints, headers and the app key are taken 1:1
 * from the open-source reference implementation (CLAUDE.md §15) – nothing is guessed:
 *   - kptncook  https://github.com/ephes/kptncook  (src/kptncook/api.py, models.py, README)
 * Recipes are read one at a time when someone pastes a share link, plus the public list
 * of today's recipes. There is no login to a KptnCook account and no bulk download
 * (CLAUDE.md §2 and §9). If the API changes, the import falls back to the web page.
 */
import type { ExtractedRecipe } from '../../../shared/schemas';
import type { KptnCookTeaserDto } from '../../../shared/types';

const BASE_URL = 'https://mobile.kptncook.com';
/** Public key of the mobile app, the same for everyone (README of the reference implementation). */
const API_KEY = '6q7QNKy-oIgk-IMuWisJ-jfN7s6';
const HEADERS: Record<string, string> = {
  'content-type': 'application/json',
  Accept: 'application/vnd.kptncook.mobile-v8+json',
  'User-Agent': 'Platform/Android/12.0.1 App/7.10.1',
  hasIngredients: 'yes',
};
const TIMEOUT_MS = 12_000;
/** KptnCook gives amounts for one serving; recipes without a fixed batch size are written for two. */
const DEFAULT_SERVINGS = 2;
const MAX_REDIRECTS = 4;

export type KptnCookId = { kind: 'uid' | 'oid'; value: string };
export type KptnCookErrorKind = 'not_found' | 'network' | 'api';

export class KptnCookError extends Error {
  constructor(
    readonly kind: KptnCookErrorKind,
    message: string,
  ) {
    super(message);
  }
}

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;
// Not the bare global: called as a plain function it must not lose its `this`.
const defaultFetcher: Fetcher = (input, init) => fetch(input, init);

/** Text that comes either as a plain string (German answer) or as `{ de, en, … }`. */
type Localized = string | { de?: string | null; en?: string | null } | null | undefined;

interface KptnCookIngredient {
  quantity?: number | null;
  measure?: string | null;
  ingredient?: {
    title?: Localized;
    localizedTitle?: Localized;
    uncountableTitle?: Localized;
    numberTitle?: { singular?: Localized; plural?: Localized } | Localized;
  };
}

export interface KptnCookRecipe {
  _id?: { $oid?: string };
  uid?: string | null;
  title?: Localized;
  localizedTitle?: Localized;
  authorComment?: Localized;
  preparationTime?: number | null;
  cookingTime?: number | null;
  fixedPortionCount?: number | null;
  recipeNutrition?: { calories?: number; protein?: number; fat?: number; carbohydrate?: number; carbohydrates?: number };
  activeTags?: string[] | null;
  ingredients?: KptnCookIngredient[];
  steps?: { title?: Localized; timers?: { minOrExact?: number | null; max?: number | null }[] | null }[];
  imageList?: { type?: string | null; url?: string }[];
}

const isUid = (token: string) => /^[A-Za-z0-9]{7,8}$/.test(token);
const isOid = (token: string) => /^[0-9a-fA-F]{24}$/.test(token);
const isKptnCookHost = (host: string) => host === 'kptncook.com' || host.endsWith('.kptncook.com');

/**
 * Reads the recipe id out of a KptnCook link: the last part of the path, as in
 * `share.kptncook.com/<code>/<uid>`, `mobile.kptncook.com/recipe/pinterest/<title>/<uid>`
 * and `app.kptncook.com/de/recipes/<title>/<uid>`. Null when the link carries no id.
 */
export function parseKptnCookId(link: string): KptnCookId | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (!isKptnCookHost(url.hostname.toLowerCase())) return null;
  const leaf = url.pathname.split('/').filter(Boolean).pop() ?? '';
  if (isOid(leaf)) return { kind: 'oid', value: leaf };
  if (isUid(leaf)) return { kind: 'uid', value: leaf };
  return null;
}

async function request(fetcher: Fetcher, path: string, init: RequestInit = {}): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(`${BASE_URL}${path}`, { ...init, headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    throw new KptnCookError('network', `kptncook request failed: ${error instanceof Error ? error.name : 'unknown'}`);
  }
  if (!response.ok) throw new KptnCookError('api', `kptncook answered ${response.status}`);
  try {
    return await response.json();
  } catch {
    throw new KptnCookError('api', 'kptncook answered without JSON');
  }
}

const asRecipes = (payload: unknown): KptnCookRecipe[] =>
  Array.isArray(payload) ? payload.filter((item): item is KptnCookRecipe => !!item && typeof item === 'object') : [];

/** One recipe by its id (`POST /recipes/search`, as the reference implementation resolves ids). */
export async function fetchKptnCookRecipe(id: KptnCookId, fetcher: Fetcher = defaultFetcher): Promise<KptnCookRecipe> {
  const payload = await request(fetcher, `/recipes/search?kptnkey=${API_KEY}`, {
    method: 'POST',
    body: JSON.stringify([id.kind === 'oid' ? { identifier: id.value } : { uid: id.value }]),
  });
  const recipe = asRecipes(payload)[0];
  if (!recipe) throw new KptnCookError('not_found', 'kptncook knows no recipe with this id');
  return recipe;
}

/** The recipes KptnCook shows everyone today (`GET /recipes/de/<time>`). */
export async function fetchKptnCookToday(fetcher: Fetcher = defaultFetcher): Promise<KptnCookRecipe[]> {
  return asRecipes(await request(fetcher, `/recipes/de/${Date.now() / 1000}?kptnkey=${API_KEY}`));
}

/**
 * Finds the recipe behind a KptnCook link. Short share links carry a code instead of
 * the id; they are followed (within kptncook.com only) until a link with an id turns up.
 */
export async function resolveKptnCookLink(link: string, fetcher: Fetcher = defaultFetcher): Promise<KptnCookRecipe> {
  let current = link;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const id = parseKptnCookId(current);
    if (id) {
      try {
        return await fetchKptnCookRecipe(id, fetcher);
      } catch (error) {
        // A code that only looks like an id: keep following the link.
        if (!(error instanceof KptnCookError) || error.kind !== 'not_found') throw error;
      }
    }
    let next: string | null;
    try {
      const url = new URL(current);
      if (!isKptnCookHost(url.hostname.toLowerCase())) break;
      const response = await fetcher(url.toString(), { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
      const location = response.headers.get('location');
      next = location && response.status >= 300 && response.status < 400 ? new URL(location, url).toString() : null;
    } catch {
      next = null;
    }
    if (!next) break;
    current = next;
  }
  throw new KptnCookError('not_found', 'no recipe id behind this link');
}

const text = (value: Localized): string => (typeof value === 'string' ? value : (value?.de ?? value?.en ?? '')).trim();

function ingredientName(item: KptnCookIngredient, quantity: number | null): string {
  const details = item.ingredient ?? {};
  const number = details.numberTitle;
  const forms = number && typeof number === 'object' && ('singular' in number || 'plural' in number) ? (number as { singular?: Localized; plural?: Localized }) : null;
  const counted = forms ? text(quantity !== null && quantity > 1 ? forms.plural : forms.singular) : '';
  return counted || text(details.title) || text(details.localizedTitle) || text(details.uncountableTitle);
}

/** "10–15 Min." for a step timer; KptnCook marks its place in the text with `<timer>`. */
function timerText(timer: { minOrExact?: number | null; max?: number | null } | undefined): string {
  if (!timer || typeof timer.minOrExact !== 'number') return 'kurz';
  return typeof timer.max === 'number' && timer.max > timer.minOrExact ? `${timer.minOrExact}–${timer.max} Min.` : `${timer.minOrExact} Min.`;
}

/** Our card tags that a KptnCook tag stands for. */
const TAGS: [RegExp, string][] = [
  [/high_protein/, 'Proteinreich'],
  [/low_carb/, 'Low Carb'],
  [/low_calorie/, 'Kalorienarm'],
  [/vegan/, 'Vegan'],
  [/vegetarian/, 'Vegetarisch'],
  [/comfort/, 'Soulfood'],
  [/freezer_friendly|meal_prep/, 'Vorkochen'],
  [/kid|family/, 'Familie'],
  [/one_pot/, 'One Pot'],
];

/** Converts a KptnCook recipe into the shape every import goes through before the review step. */
export function kptnCookToExtracted(recipe: KptnCookRecipe): { recipe: ExtractedRecipe; imageUrl: string | null; uid: string | null } {
  const servings = recipe.fixedPortionCount && recipe.fixedPortionCount > 0 ? recipe.fixedPortionCount : DEFAULT_SERVINGS;
  const tags = recipe.activeTags ?? [];
  const nutrition = recipe.recipeNutrition ?? {};
  const prepMin = Math.max(0, recipe.preparationTime ?? 0);
  const cookMin = Math.max(0, recipe.cookingTime ?? 0);

  const ingredients = (recipe.ingredients ?? []).flatMap((item) => {
    const perServing = typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : null;
    const qty = perServing === null ? null : Math.round(perServing * servings * 100) / 100;
    const name = ingredientName(item, qty);
    if (!name) return [];
    // "Zehe(n)", "Prise(n)", "Zweig(e)": the bracket is only the plural ending.
    const unit = item.measure?.replace(/\([a-zäöü]+\)/gi, '').trim() || null;
    return [{ name: name.slice(0, 160), qty, unit: unit?.slice(0, 20) ?? null, note: null, ingredientId: null }];
  });

  const steps = (recipe.steps ?? []).flatMap((step) => {
    const timers = step.timers ?? [];
    let used = 0;
    const title = text(step.title).replace(/<timer>/g, () => timerText(timers[used++]));
    // Every KptnCook recipe opens with this screen; it is no step.
    if (!title || /^alles parat\??$/i.test(title)) return [];
    const first = timers[0]?.minOrExact;
    return [{ text: title.slice(0, 2000), timerSec: typeof first === 'number' && first > 0 ? first * 60 : null }];
  });

  const cover = (recipe.imageList ?? []).find((image) => image.type === 'cover')?.url ?? null;
  let imageUrl: string | null = null;
  if (cover) {
    try {
      const url = new URL(cover);
      // The key belongs to KptnCook's own image host only.
      if (url.protocol === 'https:' && isKptnCookHost(url.hostname.toLowerCase())) {
        url.searchParams.set('kptnkey', API_KEY);
        imageUrl = url.toString();
      }
    } catch {
      imageUrl = null;
    }
  }

  const cardTags = TAGS.filter(([pattern]) => tags.some((tag) => pattern.test(tag))).map(([, label]) => label);
  if (prepMin + cookMin > 0 && prepMin + cookMin <= 30) cardTags.push('Schnell');

  return {
    uid: recipe.uid ?? null,
    imageUrl,
    recipe: {
      title: (text(recipe.title) || text(recipe.localizedTitle) || 'KptnCook-Rezept').slice(0, 200),
      description: text(recipe.authorComment).slice(0, 800),
      servings,
      prepMin,
      cookMin,
      cuisine: null,
      tags: cardTags.slice(0, 12),
      equipment: [],
      mealPrepFriendly: tags.some((tag) => /freezer_friendly|meal_prep/.test(tag)),
      keepsDays: 1,
      kidFriendly: tags.some((tag) => /kid|family/.test(tag)),
      kcal: nutrition.calories ?? null,
      proteinG: nutrition.protein ?? null,
      carbsG: nutrition.carbohydrates ?? nutrition.carbohydrate ?? null,
      fatG: nutrition.fat ?? null,
      ingredients,
      steps,
      inspiredBy: [],
    },
  };
}

/** What the list of today's recipes shows before one of them is imported. */
export function toKptnCookTeaser(recipe: KptnCookRecipe): KptnCookTeaserDto | null {
  const title = text(recipe.title) || text(recipe.localizedTitle);
  if (!recipe.uid || !isUid(recipe.uid) || !title) return null;
  return {
    uid: recipe.uid,
    title,
    description: text(recipe.authorComment),
    totalMin: Math.max(0, recipe.preparationTime ?? 0) + Math.max(0, recipe.cookingTime ?? 0),
    kcal: recipe.recipeNutrition?.calories ?? null,
    proteinG: recipe.recipeNutrition?.protein ?? null,
  };
}

/** The link under which a recipe can be opened again, used as its source. */
export const kptnCookRecipeUrl = (uid: string) => `${BASE_URL}/recipe/pinterest/${uid}`;
