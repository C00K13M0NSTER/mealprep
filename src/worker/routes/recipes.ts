import { Hono } from 'hono';
import { z } from 'zod';
import { recipeInputSchema, recipeListQuerySchema } from '../../shared/schemas';
import type { RecipeCardDto } from '../../shared/types';
import { newId } from '../crypto';
import { createDb } from '../db/client';
import { imageBytes, MAX_IMAGE_BYTES } from '../db/repos/images';
import type { AppContext } from '../env';
import { createLlmProvider } from '../llm';
import { createImageGenerator } from '../llm/image';
import { WorkersAiProvider } from '../llm/workers-ai';
import { badRequest, HttpError, notFound, parseBody, parseWith } from '../middleware/errors';
import { loadHousehold, loadRecipePool } from '../services/household';
import { createRecipe, ensureDishImage, ownsImageKey, toCardDto, toDetailDto, updateRecipe } from '../services/recipes';
import { adoptSuggestion, generateIntoPool, POOL_TARGET, refreshTasteProfile } from '../services/suggestions';

export const recipeRoutes = new Hono<AppContext>();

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
    await c.var.repos.images.remove(previous.imageKey);
  }
  return c.json({ id: c.req.param('id') });
});

recipeRoutes.delete('/recipes/:id', async (c) => {
  const recipe = await c.var.repos.recipes.get(c.req.param('id'));
  if (!recipe) throw notFound('Das Rezept');
  await c.var.repos.recipes.remove(recipe.id);
  if (recipe.imageKey && ownsImageKey(c.var.tenantId, recipe.imageKey)) await c.var.repos.images.remove(recipe.imageKey);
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

/**
 * Gives a dish without a photo an AI picture; answers with the existing one when there is
 * one. `replace` makes an AI picture anew ("Anderes Bild").
 */
recipeRoutes.post('/recipes/:id/image', async (c) => {
  const { replace } = await parseBody(c, z.object({ replace: z.boolean().default(false) }));
  return c.json({ imageUrl: await ensureDishImage(c.env, createDb(c.env.DB), c.var.repos, c.req.param('id'), replace) });
});

/** Models that may be tried with the self-test; all of them are included in the free plan. */
const TESTABLE_MODELS = [
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/openai/gpt-oss-120b',
  '@cf/openai/gpt-oss-20b',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
  '@cf/google/gemma-4-26b-a4b-it',
  '@cf/qwen/qwen3.8-27b',
  '@cf/moonshotai/kimi-k2.5',
  '@cf/nvidia/nemotron-3-120b-a12b',
] as const;

/**
 * AI self-test: lets the configured model (or one from the list) write one dish for this
 * household and reports what the validation says. Nothing is stored.
 */
recipeRoutes.post('/ai/test', async (c) => {
  const { model } = await parseBody(c, z.object({ model: z.enum(TESTABLE_MODELS).optional() }));
  const household = await loadHousehold(createDb(c.env.DB), c.var.repos);
  const llm = model && c.env.AI ? new WorkersAiProvider(c.env.AI, model) : createLlmProvider(c.env);
  const started = Date.now();
  const { result } = await generateIntoPool(c.env, c.var.repos, household, { count: 1, dryRun: true, llm });
  return c.json({
    provider: llm?.name ?? 'builtin',
    model: model ?? (llm?.name === 'workers-ai' ? c.env.WORKERS_AI_MODEL : llm?.name === 'anthropic' ? c.env.ANTHROPIC_MODEL : null) ?? null,
    ms: Date.now() - started,
    usedFallback: result.usedFallback,
    accepted: result.suggestions.map((s) => ({ by: s.meta.provider, attempt: s.meta.attempt, recipe: s.recipe })),
    rejected: result.rejected,
  });
});

// TEMPORARY: picture preview for tuning prompt and model. Stores nothing. Remove after tuning.
recipeRoutes.post('/ai/test-image', async (c) => {
  const body = await parseBody(
    c,
    z.object({
      recipeId: z.string().optional(),
      prompt: z.string().max(2000).optional(),
      system: z.string().max(1500).optional(),
      style: z.string().max(1000).optional(),
      model: z
        .enum(['@cf/black-forest-labs/flux-2-klein-4b', '@cf/black-forest-labs/flux-1-schnell', '@cf/bytedance/stable-diffusion-xl-lightning'])
        .optional(),
      width: z.number().int().min(256).max(1280).optional(),
      height: z.number().int().min(256).max(1280).optional(),
      steps: z.number().int().min(1).max(8).optional(),
      fields: z.record(z.string(), z.string().max(40)).optional(),
    }),
  );
  const generator = createImageGenerator(c.env, body.model);
  if (!generator) throw new HttpError(503, 'Bilder können hier nicht erstellt werden.', 'ai_unavailable');
  let prompt = body.prompt;
  if (!prompt) {
    const recipe = body.recipeId ? await c.var.repos.recipes.get(body.recipeId) : null;
    if (!recipe) throw notFound('Das Rezept');
    const llm = createLlmProvider(c.env);
    if (!llm) throw new HttpError(503, 'Keine KI.', 'ai_unavailable');
    const sentence = await llm.complete({
      system: body.system ?? '',
      prompt: `Dish: ${recipe.title}\nIngredients: ${recipe.ingredients.slice(0, 12).map((i) => i.rawText).join(', ')}\nPreparation: ${recipe.steps.map((s) => s.text).join(' ').slice(0, 600)}`,
      maxTokens: 160,
    });
    prompt = `${sentence.replace(/\s+/g, ' ').trim()} ${body.style ?? ''}`.trim();
  }
  try {
    const image = await generator.generate(prompt, { width: body.width, height: body.height, steps: body.steps, fields: body.fields });
    return new Response(Uint8Array.fromBase64(image.base64), {
      headers: { 'content-type': image.contentType, 'x-image-prompt': encodeURIComponent(prompt).slice(0, 6000), 'cache-control': 'no-store' },
    });
  } catch (error) {
    throw new HttpError(502, error instanceof Error ? error.message.slice(0, 300) : 'failed', 'ai_failed');
  }
});

// ------------------------------------------------------------------ images (D1, private per household)
recipeRoutes.post('/uploads', async (c) => {
  const contentType = (c.req.header('content-type') ?? '').split(';')[0]?.trim() ?? '';
  const extension = UPLOAD_TYPES[contentType];
  if (!extension) throw badRequest('Bitte ein Bild im Format JPEG, PNG oder WebP hochladen.');
  const kind = c.req.query('kind') === 'import' ? 'imports' : 'recipes';
  const body = await c.req.arrayBuffer();
  if (!body.byteLength) throw badRequest('Die Datei ist leer.');
  if (body.byteLength > MAX_IMAGE_BYTES) throw new HttpError(413, 'Das Bild ist zu groß (max. 1,4 MB).', 'too_large');
  const key = `t/${c.var.tenantId}/${kind}/${newId()}.${extension}`;
  await c.var.repos.images.put(key, kind, contentType, body);
  return c.json({ key, url: `/api/images/${key}` }, 201);
});

recipeRoutes.get('/images/*', async (c) => {
  const key = decodeURIComponent(new URL(c.req.url).pathname.replace(/^\/api\/images\//, ''));
  if (!key.startsWith(`t/${c.var.tenantId}/`)) throw notFound('Das Bild');
  const image = await c.var.repos.images.get(key);
  if (!image) throw notFound('Das Bild');
  return new Response(imageBytes(image), {
    headers: {
      'Content-Type': image.contentType,
      'Cache-Control': 'private, max-age=604800, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});
