import { extractJson } from '../../shared/json';
import { extractedRecipeSchema, type ExtractedRecipe } from '../../shared/schemas';
import type { LlmImage, LlmProvider } from '../llm';

const SYSTEM = [
  'Du extrahierst Kochrezepte aus Text oder Fotos (Buchseiten, App-Screenshots, Social-Media-Captions).',
  'Du antwortest ausschließlich mit einem JSON-Objekt, ohne Erklärungen und ohne Markdown.',
  'Du erfindest nichts: Was nicht erkennbar ist, lässt du weg oder setzt es auf null.',
  'Zutaten und Schritte gibst du auf Deutsch wieder; englische Rezepte übersetzt du.',
].join(' ');

const FORMAT = [
  'Gib genau dieses JSON zurück:',
  '{"title":"…","description":"ein kurzer Satz","servings":4,"prepMin":10,"cookMin":20,',
  '"cuisine":"german|italian|asian|mexican|mediterranean|oriental|indian|american|other oder null",',
  '"tags":["…"],"equipment":["stove|oven|airfryer|microwave|thermomix|slow_cooker|grill|blender"],',
  '"mealPrepFriendly":false,"keepsDays":1,"kidFriendly":false,',
  '"kcal":null,"proteinG":null,"carbsG":null,"fatG":null,',
  '"ingredients":[{"name":"Hähnchenbrust","qty":500,"unit":"g","note":"gewürfelt"}],',
  '"steps":["…","…"]}',
  'Regeln: qty ist eine Zahl oder null; unit ist eine von g, kg, ml, l, EL, TL, Prise, Stück, Bund, Dose, Zehe, Scheibe, Packung oder null.',
  'Nährwerte nur übernehmen, wenn sie im Original pro Portion angegeben sind, sonst null.',
  'Emojis, Hashtags, Werbung und Kommentare ignorieren.',
].join('\n');

export class ExtractionError extends Error {}

/**
 * Extracts a recipe with the LLM and validates the answer against the Zod schema.
 * On an invalid answer the model gets the error once more, then we give up
 * (CLAUDE.md §9: "bei Fehler einmal mit Fehlermeldung nachfragen, dann manuell").
 */
export async function extractWithLlm(
  llm: LlmProvider,
  input: { text?: string; images?: LlmImage[]; hint?: string },
): Promise<ExtractedRecipe> {
  const parts = [FORMAT];
  if (input.hint) parts.push(`Hinweis zur Quelle: ${input.hint}`);
  if (input.images?.length) parts.push('Das Rezept steht auf den beigefügten Bildern (ggf. über mehrere Bilder verteilt).');
  if (input.text) parts.push(`REZEPTTEXT:\n${input.text}`);
  const basePrompt = parts.join('\n\n');

  let feedback = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const answer = await llm.complete({
      system: SYSTEM,
      prompt: feedback ? `${basePrompt}\n\nDEINE LETZTE ANTWORT WAR UNGÜLTIG: ${feedback}\nAntworte nur mit dem korrigierten JSON.` : basePrompt,
      images: input.images,
      maxTokens: 3000,
    });
    try {
      const parsed = extractedRecipeSchema.safeParse(extractJson(answer));
      if (parsed.success) return parsed.data;
      const issue = parsed.error.issues[0];
      feedback = `${issue?.path.join('.') ?? ''}: ${issue?.message ?? 'Schema verletzt'}`;
    } catch (error) {
      feedback = error instanceof Error ? error.message : 'kein gültiges JSON';
    }
  }
  throw new ExtractionError(feedback);
}
