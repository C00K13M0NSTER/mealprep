import type { AppEnv } from '../env';
import { LlmError, type LlmProvider } from './provider';

/** About 45 neurons per picture at 768×576 (pricing: 26 neurons per 512×512 tile), so well within the free plan. */
const DEFAULT_IMAGE_MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
/** 4:3 like the recipe cards; small enough to load fast and to be stored in D1. */
const WIDTH = 768;
const HEIGHT = 576;

export interface GeneratedImage {
  /** The picture as base64, exactly as the model returns it. */
  base64: string;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
}

export interface ImageOptions {
  width?: number;
  height?: number;
  steps?: number;
  fields?: Record<string, string>;
}

export interface ImageGenerator {
  readonly model: string;
  generate(prompt: string, options?: ImageOptions): Promise<GeneratedImage>;
}

/** The models return bare base64; the first bytes tell the format. */
function sniffContentType(base64: string): GeneratedImage['contentType'] {
  if (base64.startsWith('iVBOR')) return 'image/png';
  if (base64.startsWith('UklGR')) return 'image/webp';
  return 'image/jpeg';
}

/** Pictures for dishes without a photo. Only Workers AI offers this; null when it is not bound or switched off. */
export function createImageGenerator(env: AppEnv, modelOverride?: string): ImageGenerator | null {
  const ai = env.AI;
  if (!ai || ['builtin', 'none'].includes((env.LLM_PROVIDER ?? 'auto').toLowerCase())) return null;
  const model = modelOverride || env.WORKERS_AI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL;
  return {
    model,
    async generate(prompt, options = {}) {
      const text = prompt.slice(0, 2000);
      let input: unknown = { prompt: text, steps: options.steps ?? 4 };
      if (model.includes('flux-2')) {
        // FLUX.2 takes multipart form data, also for a bare prompt (Cloudflare changelog 2026-01-15).
        const form = new FormData();
        form.append('prompt', text);
        form.append('width', String(options.width ?? WIDTH));
        form.append('height', String(options.height ?? HEIGHT));
        if (options.steps) form.append('steps', String(options.steps));
        for (const [name, value] of Object.entries(options.fields ?? {})) form.append(name, value);
        const serialized = new Response(form);
        input = { multipart: { body: serialized.body, contentType: serialized.headers.get('content-type') } };
      }
      let output: { image?: unknown };
      try {
        // Model names are configuration, so the typed model union cannot be used here.
        const run = ai.run.bind(ai) as unknown as (model: string, input: unknown) => Promise<{ image?: unknown }>;
        output = await run(model, input);
      } catch (error) {
        throw new LlmError(`Workers AI image request failed: ${error instanceof Error ? error.message.slice(0, 300) : 'unknown'}`);
      }
      if (typeof output?.image !== 'string' || output.image.length < 1000) throw new LlmError('Workers AI returned no image');
      return { base64: output.image, contentType: sniffContentType(output.image) };
    },
  };
}

const PHOTO_STYLE =
  'Appetizing food photography, one serving on a simple ceramic plate or bowl on a light wooden table, soft natural daylight,' +
  ' shallow depth of field, photographed from a 45 degree angle, realistic, no text, no labels, no people, no hands.';

/** Prompt straight from the recipe. Used when no text model is available to describe the dish in English. */
export function dishImagePrompt(title: string, ingredients: readonly string[]): string {
  const visible = ingredients.slice(0, 6).join(', ');
  return `A freshly cooked home-style dish: "${title}".${visible ? ` Main ingredients clearly visible: ${visible}.` : ''} ${PHOTO_STYLE}`;
}

/**
 * Lets the text model say in English what is on the plate. Image models follow English
 * far better than German ingredient names – without this step the picture shows some
 * dish, but not this one.
 */
export async function describeDishForPhoto(
  llm: LlmProvider | null,
  title: string,
  ingredients: readonly string[],
  steps: readonly string[],
): Promise<string> {
  const fallback = dishImagePrompt(title, ingredients);
  if (!llm) return fallback;
  try {
    const answer = await llm.complete({
      system:
        'You describe dishes for a food photographer. Answer with ONE English sentence of at most 45 words that says exactly what is' +
        ' on the plate: every main component, how it is cut and cooked, its colours, sauce and garnish. Translate all German food' +
        ' names. No preamble, no quotes, no line breaks.',
      prompt: `Dish: ${title}\nIngredients: ${ingredients.slice(0, 10).join(', ')}\nPreparation: ${steps.join(' ').slice(0, 600)}`,
      maxTokens: 120,
    });
    const sentence = answer.replace(/\s+/g, ' ').replace(/^["'\s]+|["'\s]+$/g, '');
    return sentence.length >= 20 ? `${sentence.slice(0, 500)} ${PHOTO_STYLE}` : fallback;
  } catch {
    return fallback;
  }
}
