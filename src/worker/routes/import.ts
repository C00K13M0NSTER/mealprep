import { Hono } from 'hono';
import { SOURCES, type SourceKey } from '../../shared/domain';
import { importPhotosSchema, importTextSchema, importUrlSchema, type ExtractedRecipe } from '../../shared/schemas';
import type { ImportDraftDto, KptnCookTeaserDto } from '../../shared/types';
import { newId } from '../crypto';
import { createDb } from '../db/client';
import { loadCatalog } from '../db/global';
import type { AppContext } from '../env';
import { fetchImage, fetchPage, htmlToText } from '../import/fetch';
import { captionHoldsRecipe, fetchInstagramPost, InstagramError, parseInstagramUrl } from '../import/instagram';
import { parseJsonLdRecipe, parseMicrodataRecipe } from '../import/jsonld';
import { ExtractionError, extractWithLlm } from '../import/llm-extract';
import { detectSourceFromUrl, normalizeExtracted } from '../import/normalize';
import {
  fetchKptnCookToday,
  kptnCookRecipeUrl,
  kptnCookToExtracted,
  resolveKptnCookLink,
  toKptnCookTeaser,
} from '../integrations/kptncook/client';
import { createLlmProvider, LlmError, type LlmImage, type LlmProvider } from '../llm';
import { badRequest, HttpError, parseBody } from '../middleware/errors';

export const importRoutes = new Hono<AppContext>();

const NO_AI_MESSAGE =
  'Für diesen Import wird die KI benötigt, sie ist aber gerade nicht eingerichtet. Du kannst das Rezept manuell anlegen.';

function requireLlm(c: { env: AppContext['Bindings'] }): LlmProvider {
  const llm = createLlmProvider(c.env);
  if (!llm) throw new HttpError(503, NO_AI_MESSAGE, 'ai_unavailable');
  return llm;
}

function toUserError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  if (error instanceof ExtractionError) {
    return new HttpError(
      422,
      'Die KI konnte daraus kein Rezept lesen. Versuche es mit einem deutlicheren Foto oder lege das Rezept manuell an.',
      'extraction_failed',
    );
  }
  if (error instanceof LlmError) {
    console.error(JSON.stringify({ level: 'error', scope: 'import', message: error.message }));
    return new HttpError(503, 'Die KI ist gerade nicht erreichbar. Bitte versuche es später noch einmal.', 'ai_unavailable');
  }
  throw error;
}

interface ReadRecipe {
  recipe: ExtractedRecipe;
  imageUrl: string | null;
  method: ImportDraftDto['method'];
  /** Where the recipe can be opened again. */
  sourceUrl: string;
  sourceRef: string | null;
}

const INSTAGRAM_BLOCKED =
  'Instagram hat den Abruf gerade nicht erlaubt – das passiert bei einem Teil der Anfragen. Mach einen Screenshot vom Text unter dem Reel und lade ihn unter „Fotos“ hoch, oder füge die Caption als Text ein. Den Link übernehmen wir als Quelle.';

/** Instagram: the caption from the link preview, then the AI reads the recipe out of it. */
async function readInstagram(env: AppContext['Bindings'], url: string): Promise<ReadRecipe> {
  if (!parseInstagramUrl(url)) {
    throw badRequest('Das ist kein Link zu einem Beitrag oder Reel. Öffne das Reel, tippe auf „Teilen“ und dann auf „Link kopieren“.');
  }
  const llm = createLlmProvider(env);
  if (!llm) throw new HttpError(503, NO_AI_MESSAGE, 'ai_unavailable');
  let post;
  try {
    post = await fetchInstagramPost(url);
  } catch (error) {
    if (!(error instanceof InstagramError)) throw error;
    console.error(JSON.stringify({ level: 'error', scope: 'import-instagram', detail: error.message.slice(0, 120) }));
    if (error.kind === 'no_caption') {
      throw new HttpError(422, 'Zu diesem Beitrag gibt es keinen Text. Steht das Rezept im Video, lade Screenshots davon hoch.', 'instagram_no_caption');
    }
    // The reason names only Instagram's status, so it may travel with the answer.
    throw new HttpError(502, INSTAGRAM_BLOCKED, 'instagram_blocked', { reason: error.message.slice(0, 120) });
  }
  let recipe: ExtractedRecipe;
  try {
    recipe = await extractWithLlm(llm, { text: post.caption, hint: `Instagram-Caption${post.handle ? ` von @${post.handle}` : ''}` });
    // Never trust the AI: what it read has to stand in the caption.
    if (!captionHoldsRecipe(post.caption, recipe.ingredients.map((ingredient) => ingredient.name))) throw new ExtractionError('recipe is not in the caption');
  } catch (error) {
    if (!(error instanceof ExtractionError)) throw error;
    throw new HttpError(
      422,
      'In der Caption steht kein vollständiges Rezept – oft ist es nur im Video zu sehen oder wird per Nachricht verschickt. Lade in dem Fall Screenshots hoch.',
      'instagram_no_recipe',
    );
  }
  return {
    recipe,
    imageUrl: post.imageUrl,
    method: 'instagram',
    sourceUrl: post.url,
    sourceRef: post.handle ? `@${post.handle}` : post.author,
  };
}

/** KptnCook: the recipe behind a share link, straight from the app's data. Null when that does not work. */
async function readKptnCook(url: string): Promise<ReadRecipe | null> {
  try {
    const { recipe, imageUrl, uid } = kptnCookToExtracted(await resolveKptnCookLink(url));
    if (!recipe.ingredients.length || !recipe.steps.length) return null;
    return { recipe, imageUrl, method: 'kptncook', sourceUrl: uid ? kptnCookRecipeUrl(uid) : url, sourceRef: 'KptnCook' };
  } catch (error) {
    console.error(JSON.stringify({ level: 'error', scope: 'import-kptncook', detail: error instanceof Error ? error.message.slice(0, 120) : 'unknown' }));
    return null;
  }
}

/** Any other page: JSON-LD → microdata → LLM on the cleaned page text. */
async function readWebPage(env: AppContext['Bindings'], url: string, source: SourceKey): Promise<ReadRecipe> {
  const { html, finalUrl } = await fetchPage(url);
  let method: ImportDraftDto['method'] = 'jsonld';
  let parsed = parseJsonLdRecipe(html);
  if (!parsed) {
    method = 'microdata';
    parsed = parseMicrodataRecipe(html);
  }
  if (!parsed) {
    method = 'llm';
    const llm = createLlmProvider(env);
    if (!llm) {
      throw new HttpError(
        422,
        'Auf dieser Seite wurden keine strukturierten Rezeptdaten gefunden. Füge den Rezepttext als Text ein oder lege das Rezept manuell an.',
        'no_recipe_found',
      );
    }
    parsed = { recipe: await extractWithLlm(llm, { text: htmlToText(html), hint: `Webseite ${new URL(finalUrl).hostname}` }), imageUrl: null };
  }
  return {
    recipe: parsed.recipe,
    imageUrl: parsed.imageUrl ? new URL(parsed.imageUrl, finalUrl).toString() : null,
    method,
    sourceUrl: finalUrl,
    sourceRef: source === 'web' ? new URL(finalUrl).hostname.replace(/^www\./, '') : (SOURCES.find((s) => s.key === source)?.short ?? null),
  };
}

/** Link import: Instagram post, KptnCook share link or any recipe page. */
importRoutes.post('/import/url', async (c) => {
  const { url } = await parseBody(c, importUrlSchema);
  const source = detectSourceFromUrl(url);
  const repos = c.var.repos;
  const jobId = await repos.importJobs.create('url');
  try {
    const catalog = await loadCatalog(createDb(c.env.DB));
    const parsed =
      source === 'instagram'
        ? await readInstagram(c.env, url)
        : ((source === 'kptncook' ? await readKptnCook(url) : null) ?? (await readWebPage(c.env, url, source)));
    const { method } = parsed;

    let imageKey: string | null = null;
    if (parsed.imageUrl) {
      const image = await fetchImage(parsed.imageUrl);
      if (image) {
        const extension = image.contentType.split('/')[1] === 'jpeg' ? 'jpg' : image.contentType.split('/')[1];
        imageKey = `t/${c.var.tenantId}/recipes/${newId()}.${extension}`;
        await repos.images.put(imageKey, 'recipes', image.contentType, image.bytes);
      }
    }

    const { recipe, warnings } = normalizeExtracted(parsed.recipe, catalog.index, {
      source,
      sourceUrl: parsed.sourceUrl,
      sourceRef: parsed.sourceRef,
      imageKey,
    });
    if (parsed.imageUrl && !imageKey) {
      warnings.push('Das Foto der Seite konnte nicht übernommen werden. Du kannst gleich ein eigenes hinzufügen.');
    }
    await repos.importJobs.finish(jobId, { status: 'done', resultJson: JSON.stringify({ title: recipe.title, method }) });
    return c.json<ImportDraftDto>({ jobId, draft: recipe, method, warnings });
  } catch (error) {
    const userError = toUserError(error);
    await repos.importJobs.finish(jobId, { status: 'failed', error: userError.code ?? 'error' });
    throw userError;
  }
});

/** What KptnCook shows everyone today, to pick a recipe from without leaving the app. */
importRoutes.get('/import/kptncook/today', async (c) => {
  try {
    const recipes = (await fetchKptnCookToday()).flatMap((recipe) => toKptnCookTeaser(recipe) ?? []);
    return c.json<{ recipes: KptnCookTeaserDto[] }>({ recipes: recipes.slice(0, 12) });
  } catch (error) {
    console.error(JSON.stringify({ level: 'error', scope: 'kptncook-today', detail: error instanceof Error ? error.message.slice(0, 120) : 'unknown' }));
    throw new HttpError(502, 'KptnCook ist gerade nicht erreichbar.', 'kptncook_unavailable');
  }
});

/** Text import: pasted caption or recipe text → LLM extraction. */
importRoutes.post('/import/text', async (c) => {
  const input = await parseBody(c, importTextSchema);
  const llm = requireLlm(c);
  const repos = c.var.repos;
  const jobId = await repos.importJobs.create('text');
  try {
    const catalog = await loadCatalog(createDb(c.env.DB));
    const extracted = await extractWithLlm(llm, { text: input.text });
    const { recipe, warnings } = normalizeExtracted(extracted, catalog.index, {
      source: input.source,
      sourceUrl: input.sourceUrl,
      sourceRef: input.sourceRef,
    });
    await repos.importJobs.finish(jobId, { status: 'done', resultJson: JSON.stringify({ title: recipe.title }) });
    return c.json<ImportDraftDto>({ jobId, draft: recipe, method: 'llm', warnings });
  } catch (error) {
    const userError = toUserError(error);
    await repos.importJobs.finish(jobId, { status: 'failed', error: userError.code ?? 'error' });
    throw userError;
  }
});

/** Photo import: screenshots or book pages → LLM vision extraction. */
importRoutes.post('/import/photos', async (c) => {
  const input = await parseBody(c, importPhotosSchema);
  const prefix = `t/${c.var.tenantId}/`;
  if (input.imageKeys.some((key) => !key.startsWith(prefix))) throw badRequest('Die Bilder gehören nicht zu diesem Haushalt.');
  const llm = requireLlm(c);
  if (!llm.supportsVision) throw new HttpError(503, NO_AI_MESSAGE, 'ai_unavailable');
  const repos = c.var.repos;
  const jobId = await repos.importJobs.create('photos', input.imageKeys);
  try {
    const images: LlmImage[] = [];
    for (const key of input.imageKeys) {
      const image = await repos.images.get(key);
      if (!image) throw badRequest('Ein hochgeladenes Bild wurde nicht gefunden. Bitte lade es erneut hoch.');
      images.push({ mediaType: image.contentType, base64: image.base64 });
    }
    const catalog = await loadCatalog(createDb(c.env.DB));
    const extracted = await extractWithLlm(llm, { images, hint: input.sourceRef ?? undefined });
    const { recipe, warnings } = normalizeExtracted(extracted, catalog.index, {
      source: input.source,
      sourceUrl: input.sourceUrl,
      sourceRef: input.sourceRef,
    });
    await repos.importJobs.finish(jobId, { status: 'done', resultJson: JSON.stringify({ title: recipe.title }) });
    // The screenshots only fed the extraction; they are not kept once it worked.
    await repos.images.remove(input.imageKeys);
    return c.json<ImportDraftDto>({ jobId, draft: recipe, method: 'llm', warnings });
  } catch (error) {
    const userError = toUserError(error);
    await repos.importJobs.finish(jobId, { status: 'failed', error: userError.code ?? 'error' });
    throw userError;
  }
});
