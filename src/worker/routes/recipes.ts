import { Hono } from 'hono';
import { z } from 'zod';
import { recipeInputSchema, recipeListQuerySchema } from '../../shared/schemas';
import type { RecipeCardDto } from '../../shared/types';
import { newId } from '../crypto';
import { createDb } from '../db/client';
import type { AppContext } from '../env';
import { badRequest, HttpError, notFound, parseBody, parseWith } from '../middleware/errors';
import { loadHousehold, loadRecipePool } from '../services/household';
import { createRecipe, ownsImageKey, toCardDto, toDetailDto, updateRecipe } from '../services/recipes';
import { adoptSuggestion, generateIntoPool, POOL_TARGET, refreshTasteProfile } from '../services/suggestions';

export const recipeRoutes = new Hono<AppContext>();

const MAX_UPLOAD_BYTES = 8_000_000;
const UPLOAD_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

recipeRoutes.get('/recipes', async (c) => {
  const query = parseWith(recipeListQuerySchema, c.req.query());
  const household = await loadHousehold(createDb(c.env.DB), c.var.repos);
  const pool = await loadRecipePool(c.var.repos, household, {
    statuses: query.status ? [query.status] : ['library', 'suggested'],
  });
  const titles = new Map(pool.stored.map((r) => [r.id, r.title]));
  const needle = query.q?.trim().toLowerCase();
  const cards: RecipeCardDto[] = [];
  for (const recipe of pool.stored) {
    const planner = pool.plannerById.get(recipe.id);
    if (!planner) continue;
    if (query.source && recipe.source !== query.source) continue;
    if (query.favorite && !recipe.favorite) continue;
    if (query.tag && !recipe.tags.includes(query.tag)) continue;
    if (query.equipment && !recipe.equipment.includes(query.equipment)) continue;
    if (query.maxTime && recipe.prepMin + recipe.cookMin > query.maxTime) continue;
    if (needle) {
      const haystack = [recipe.title, recipe.description, ...recipe.tags, ...planner.ingredients.map((i) => i.name)]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(needle)) continue;
    }
    cards.push(toCardDto(recipe, planner, titles));
  }
  return c.json(cards);
});

recipeRoutes.get('/recipes/:id', async (c) => {
  const recipe = await c.var.repos.recipes.get(c.req.param('id'));
  if (!recipe) throw notFound('Das Rezept');
  const household = await loadHousehold(createDb(c.env.DB), c.var.repos);
  const pool = await loadRecipePool(c.var.repos, household, { statuses: ['library', 'suggested', 'archived'] });
  const planner = pool.plannerById.get(recipe.id);
  if (!planner) throw notFound('Das Rezept');
  return c.json(toDetailDto(recipe, planner, household, new Map(pool.stored.map((r) => [r.id, r.title]))));
});

recipeRoutes.post('/recipes', async (c) => {
  const input = await parseBody(c, recipeInputSchema);
  if (!ownsImageKey(c.var.tenantId, input.imageKey)) throw badRequest('Das Bild gehört nicht zu diesem Haushalt.');
  if (input.source === 'generated') input.source = 'own';
  const household = await loadHousehold(createDb(c.env.DB), c.var.repos);
  const id = await createRecipe(c.var.repos, household, input);
  return c.json({ id }, 201);
});

recipeRoutes.put('/recipes/:id', async (c) => {
  const input = await parseBody(c, recipeInputSchema);
  if (!ownsImageKey(c.var.tenantId, input.imageKey)) throw badRequest('Das Bild gehört nicht zu diesem Haushalt.');
  const household = await loadHousehold(createDb(c.env.DB), c.var.repos);
  const previous = await c.var.repos.recipes.get(c.req.param('id'));
  if (!(await updateRecipe(c.var.repos, household, c.req.param('id'), input))) throw notFound('Das Rezept');
  // A replaced or removed photo is no longer needed.
  if (previous?.imageKey && previous.imageKey !== input.imageKey && ownsImageKey(c.var.tenantId, previous.imageKey)) {
    await c.env.IMAGES.delete(previous.imageKey);
  }
  return c.json({ id: c.req.param('id') });
});

recipeRoutes.delete('/recipes/:id', async (c) => {
  const recipe = await c.var.repos.recipes.get(c.req.param('id'));
  if (!recipe) throw notFound('Das Rezept');
  await c.var.repos.recipes.remove(recipe.id);
  if (recipe.imageKey && ownsImageKey(c.var.tenantId, recipe.imageKey)) await c.env.IMAGES.delete(recipe.imageKey);
  return c.json({ ok: true });
});

recipeRoutes.post('/recipes/:id/favorite', async (c) => {
  const { favorite } = await parseBody(c, z.object({ favorite: z.boolean() }));
  const recipe = await c.var.repos.recipes.get(c.req.param('id'));
  if (!recipe) throw notFound('Das Rezept');
  await c.var.repos.recipes.patch(recipe.id, { favorite });
  return c.json({ ok: true });
});

/** "In Favoriten übernehmen" for a suggestion the household liked. */
recipeRoutes.post('/recipes/:id/adopt', async (c) => {
  if (!(await adoptSuggestion(c.var.repos, c.req.param('id')))) throw notFound('Der Vorschlag');
  const household = await loadHousehold(createDb(c.env.DB), c.var.repos);
  await refreshTasteProfile(c.var.repos, household);
  return c.json({ ok: true });
});

/** Manually tops up the pool of new suggestions. */
recipeRoutes.post('/suggestions/generate', async (c) => {
  const household = await loadHousehold(createDb(c.env.DB), c.var.repos);
  const available = await c.var.repos.recipes.count('suggested');
  const count = Math.min(4, Math.max(1, POOL_TARGET - available));
  if (available >= POOL_TARGET) return c.json({ created: 0, message: 'Es gibt bereits genug Neuvorschläge.' });
  const { ids, result } = await generateIntoPool(c.env, c.var.repos, household, { count });
  return c.json({ created: ids.length, usedFallback: result.usedFallback });
});

// ------------------------------------------------------------------ images (R2, private per household)
recipeRoutes.post('/uploads', async (c) => {
  const contentType = (c.req.header('content-type') ?? '').split(';')[0]?.trim() ?? '';
  const extension = UPLOAD_TYPES[contentType];
  if (!extension) throw badRequest('Bitte ein Bild im Format JPEG, PNG oder WebP hochladen.');
  const kind = c.req.query('kind') === 'import' ? 'imports' : 'recipes';
  const body = await c.req.arrayBuffer();
  if (!body.byteLength) throw badRequest('Die Datei ist leer.');
  if (body.byteLength > MAX_UPLOAD_BYTES) throw new HttpError(413, 'Das Bild ist zu groß (max. 8 MB).', 'too_large');
  const key = `t/${c.var.tenantId}/${kind}/${newId()}.${extension}`;
  await c.env.IMAGES.put(key, body, { httpMetadata: { contentType } });
  return c.json({ key, url: `/api/images/${key}` }, 201);
});

recipeRoutes.get('/images/*', async (c) => {
  const key = decodeURIComponent(new URL(c.req.url).pathname.replace(/^\/api\/images\//, ''));
  if (!key.startsWith(`t/${c.var.tenantId}/`)) throw notFound('Das Bild');
  const object = await c.env.IMAGES.get(key);
  if (!object) throw notFound('Das Bild');
  return new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType ?? 'application/octet-stream',
      'Cache-Control': 'private, max-age=604800, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});
