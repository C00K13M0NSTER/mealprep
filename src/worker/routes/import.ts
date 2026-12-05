import { Hono } from 'hono';
import { SOURCES } from '../../shared/domain';
import { importPhotosSchema, importTextSchema, importUrlSchema } from '../../shared/schemas';
import type { ImportDraftDto } from '../../shared/types';
import { newId } from '../crypto';
import { createDb } from '../db/client';
import { loadCatalog } from '../db/global';
import type { AppContext } from '../env';
import { fetchImage, fetchPage, htmlToText } from '../import/fetch';
import { parseJsonLdRecipe, parseMicrodataRecipe } from '../import/jsonld';
import { ExtractionError, extractWithLlm } from '../import/llm-extract';
import { detectSourceFromUrl, normalizeExtracted } from '../import/normalize';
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

/** URL import: JSON-LD → microdata → LLM on the cleaned page text. */
importRoutes.post('/import/url', async (c) => {
  const { url } = await parseBody(c, importUrlSchema);
  const source = detectSourceFromUrl(url);
  if (source === 'instagram') {
    throw badRequest(
      'Instagram lässt sich nicht direkt abrufen. Kopiere die Caption und füge sie als Text ein oder lade Screenshots hoch.',
    );
  }
  const repos = c.var.repos;
  const jobId = await repos.importJobs.create('url');
  try {
    const catalog = await loadCatalog(createDb(c.env.DB));
    const { html, finalUrl } = await fetchPage(url);
    let method: ImportDraftDto['method'] = 'jsonld';
    let parsed = parseJsonLdRecipe(html);
    if (!parsed) {
      method = 'microdata';
      parsed = parseMicrodataRecipe(html);
    }
    if (!parsed) {
      method = 'llm';
      const llm = createLlmProvider(c.env);
      if (!llm) {
        throw new HttpError(
          422,
          'Auf dieser Seite wurden keine strukturierten Rezeptdaten gefunden. Füge den Rezepttext als Text ein oder lege das Rezept manuell an.',
          'no_recipe_found',
        );
      }
      parsed = { recipe: await extractWithLlm(llm, { text: htmlToText(html), hint: `Webseite ${new URL(finalUrl).hostname}` }), imageUrl: null };
    }

    let imageKey: string | null = null;
    if (parsed.imageUrl) {
      const image = await fetchImage(new URL(parsed.imageUrl, finalUrl).toString());
      if (image) {
        const extension = image.contentType.split('/')[1] === 'jpeg' ? 'jpg' : image.contentType.split('/')[1];
        imageKey = `t/${c.var.tenantId}/recipes/${newId()}.${extension}`;
        await repos.images.put(imageKey, 'recipes', image.contentType, image.bytes);
      }
    }

    const sourceLabel = SOURCES.find((s) => s.key === source)?.short ?? null;
    const { recipe, warnings } = normalizeExtracted(parsed.recipe, catalog.index, {
      source,
      sourceUrl: finalUrl,
      sourceRef: source === 'web' ? new URL(finalUrl).hostname.replace(/^www\./, '') : sourceLabel,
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
