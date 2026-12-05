import type { AppEnv } from '../env';
import { LlmError, type LlmProvider } from './provider';

/** About 60 neurons per picture at 896×672 (pricing: 26 neurons per 512×512 tile), so well within the free plan. */
const DEFAULT_IMAGE_MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
/** 4:3 like the recipe cards; small enough to load fast and to be stored in D1. */
const WIDTH = 896;
const HEIGHT = 672;

export interface GeneratedImage {
  /** The picture as base64, exactly as the model returns it. */
  base64: string;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
}

export interface ImageGenerator {
  readonly model: string;
  generate(prompt: string): Promise<GeneratedImage>;
}

/** The models return bare base64; the first bytes tell the format. */
function sniffContentType(base64: string): GeneratedImage['contentType'] {
  if (base64.startsWith('iVBOR')) return 'image/png';
  if (base64.startsWith('UklGR')) return 'image/webp';
  return 'image/jpeg';
}

/** Pictures for dishes without a photo. Only Workers AI offers this; null when it is not bound or switched off. */
export function createImageGenerator(env: AppEnv): ImageGenerator | null {
  const ai = env.AI;
  if (!ai || ['builtin', 'none'].includes((env.LLM_PROVIDER ?? 'auto').toLowerCase())) return null;
  const model = env.WORKERS_AI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL;
  return {
    model,
    async generate(prompt) {
      const text = prompt.slice(0, 2000);
      let input: unknown = { prompt: text, steps: 4 };
      if (model.includes('flux-2')) {
        // FLUX.2 takes multipart form data, also for a bare prompt (Cloudflare changelog 2026-01-15).
        const form = new FormData();
        form.append('prompt', text);
        form.append('width', String(WIDTH));
        form.append('height', String(HEIGHT));
        const serialized = new Response(form);
        input = { multipart: { body: serialized.body, contentType: serialized.headers.get('content-type') } };
      }
      let output: { image?: unknown };
      try {
        // Model names are configuration, so the typed model union cannot be used here.
        const run = ai.run.bind(ai) as unknown as (model: string, input: unknown) => Promise<{ image?: unknown }>;
        output = await run(model, input);
      } catch (error) {
        throw new LlmError(`Workers AI image request failed: ${error instanceof Error ? error.message.slice(0, 160) : 'unknown'}`);
      }
      if (typeof output?.image !== 'string' || output.image.length < 1000) throw new LlmError('Workers AI returned no image');
      return { base64: output.image, contentType: sniffContentType(output.image) };
    },
  };
}

const SCENES = [
  'it stands on a wooden kitchen table near a window',
  'it stands on a white kitchen worktop',
  'it stands on a light grey linen tablecloth with a fork and knife beside it',
  'it stands on an oak dining table with a glass of water beside it',
  'it stands on a dark slate-coloured kitchen counter',
];
const ANGLES = ['seen from above at a 45 degree angle', 'seen straight from above', 'seen from above at a slight angle'];

const pick = <T>(list: readonly T[], random: () => number): T => list[Math.floor(random() * list.length) % list.length] as T;

/**
 * How the picture is taken. Food-photography wording (studio light, blurred background,
 * styled plate) is what makes these pictures look generated; a phone photo at home does
 * not. Table and angle change from picture to picture so that the dishes of a week do
 * not all sit on the same table.
 */
export function photoStyle(random: () => number = Math.random): string {
  return (
    `Photo taken with a smartphone at home in daylight, ${pick(ANGLES, random)}, the dish fills most of the picture,` +
    ` ${pick(SCENES, random)}, plain home cooking, loosely plated the way someone serves themselves, natural matte textures,` +
    ' true-to-life colours, everything in focus.'
  );
}

/** Prompt straight from the recipe. Used when no text model is available to describe the dish in English. */
export function dishImagePrompt(title: string, ingredients: readonly string[], random?: () => number): string {
  const visible = ingredients.slice(0, 6).join(', ');
  return `A plate with a normal home portion of "${title}".${visible ? ` Clearly visible: ${visible}.` : ''} ${photoStyle(random)}`;
}

const DESCRIBE_SYSTEM =
  'You describe how a finished home-cooked dish looks when it is served, for an image model. Write ONE plain English sentence of' +
  ' at most 45 words: start with the dishware that fits (a plate, a deep plate or a bowl), then what is seen in it: a normal,' +
  ' filling home portion for one person. Things cooked together in one pan or pot are mixed together. Never name tomato paste,' +
  ' stock, cream, cheese spread or anything else that dissolves: say instead which colour the sauce has that coats the food.' +
  ' Say how each main component is cut and cooked and give its natural colour. No numbers, weights or measures. Translate German' +
  ' food names exactly (Blumenkohl = cauliflower, Rosenkohl = Brussels sprouts, Grünkohl = kale, Rotkohl = red cabbage,' +
  ' Hähnchenschenkel = chicken leg, Pute = turkey). Leave out salt, oil, spices, onions, garlic and anything that cannot be seen.' +
  ' No words like delicious, vibrant or perfect. No preamble, no quotes, no line breaks.';

/**
 * Lets the text model say in English how the finished dish looks. Image models follow
 * English far better than German ingredient names, and a list of ingredients gets
 * painted literally (a blob of tomato paste next to the food) – without this step the
 * picture shows some dish, but not this one.
 */
export async function describeDishForPhoto(
  llm: LlmProvider | null,
  title: string,
  ingredients: readonly string[],
  steps: readonly string[],
  random?: () => number,
): Promise<string> {
  const fallback = dishImagePrompt(title, ingredients, random);
  if (!llm) return fallback;
  try {
    const answer = await llm.complete({
      system: DESCRIBE_SYSTEM,
      prompt: `Dish: ${title}\nIngredients: ${ingredients.slice(0, 10).join(', ')}\nPreparation: ${steps.join(' ').slice(0, 600)}`,
      maxTokens: 120,
    });
    const sentence = answer.replace(/\s+/g, ' ').replace(/^["'\s]+|["'\s]+$/g, '');
    return sentence.length >= 20 ? `${sentence.slice(0, 500)} ${photoStyle(random)}` : fallback;
  } catch {
    return fallback;
  }
}
