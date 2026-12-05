import type { AppEnv } from '../env';
import { LlmError } from './provider';

/** Cheap enough for the free plan: about 60 neurons per picture (pricing: 4 tiles × 4.8 + 4 steps × 9.6). */
const DEFAULT_IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';

export interface GeneratedImage {
  /** JPEG as base64, exactly as the model returns it. */
  base64: string;
  contentType: 'image/jpeg';
}

export interface ImageGenerator {
  readonly model: string;
  generate(prompt: string): Promise<GeneratedImage>;
}

/** Pictures for dishes without a photo. Only Workers AI offers this; null when it is not bound or switched off. */
export function createImageGenerator(env: AppEnv): ImageGenerator | null {
  const ai = env.AI;
  if (!ai || ['builtin', 'none'].includes((env.LLM_PROVIDER ?? 'auto').toLowerCase())) return null;
  const model = env.WORKERS_AI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL;
  return {
    model,
    async generate(prompt) {
      let output: { image?: unknown };
      try {
        // Model names are configuration, so the typed model union cannot be used here.
        const run = ai.run.bind(ai) as unknown as (model: string, input: unknown) => Promise<{ image?: unknown }>;
        output = await run(model, { prompt: prompt.slice(0, 2000), steps: 4 });
      } catch (error) {
        throw new LlmError(`Workers AI image request failed: ${error instanceof Error ? error.message.slice(0, 120) : 'unknown'}`);
      }
      if (typeof output?.image !== 'string' || output.image.length < 1000) throw new LlmError('Workers AI returned no image');
      return { base64: output.image, contentType: 'image/jpeg' };
    },
  };
}

/**
 * Prompt for a photo of a dish. The frame is English because the image model follows it
 * best; title and ingredients stay German – its text encoder handles German dish names.
 */
export function dishImagePrompt(title: string, ingredients: readonly string[]): string {
  const visible = ingredients.slice(0, 6).join(', ');
  return (
    `Appetizing food photography of a freshly cooked home-style dish: "${title}".` +
    (visible ? ` Main ingredients clearly visible: ${visible}.` : '') +
    ' One serving on a simple ceramic plate or bowl on a light wooden table, soft natural daylight, shallow depth of field,' +
    ' photographed from a 45 degree angle, realistic, no text, no labels, no people, no hands.'
  );
}
