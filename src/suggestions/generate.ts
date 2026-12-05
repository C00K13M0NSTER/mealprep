import { z } from 'zod';
import { buildFilterContext } from '../planner';
import { extractJson } from '../shared/json';
import { normalizeExtracted } from '../shared/normalize';
import { extractedRecipeSchema } from '../shared/schemas';
import { buildSuggestionPrompt } from './prompt';
import { generateTemplateDrafts } from './template';
import type { GeneratedSuggestion, GenerationResult, LlmClient, StyleExample, SuggestionContext } from './types';
import { validateSuggestion } from './validate';

/** One initial attempt plus one retry with the validation errors (CLAUDE.md §6a.4). */
export const MAX_LLM_ATTEMPTS = 2;

const llmResponseSchema = z.union([
  z.object({ recipes: z.array(z.unknown()) }).transform((v) => v.recipes),
  z.array(z.unknown()),
]);

const normalizeTitle = (title: string) => title.toLowerCase().replace(/[^a-zäöüß0-9]/g, '');

function matchExamples(names: readonly string[], examples: readonly StyleExample[]): StyleExample[] {
  const out: StyleExample[] = [];
  for (const name of names) {
    const wanted = normalizeTitle(name);
    if (!wanted) continue;
    const hit = examples.find((e) => {
      const title = normalizeTitle(e.title);
      return title === wanted || title.includes(wanted) || wanted.includes(title);
    });
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

/**
 * Generates new dishes for a household (CLAUDE.md §6a): ask the LLM, validate every
 * candidate deterministically, retry once with the reasons, and fill what is still
 * missing with the rule-based generator so the caller always gets usable suggestions.
 */
export async function generateSuggestions(
  ctx: SuggestionContext,
  llm: LlmClient | null,
  now: number = Date.now(),
): Promise<GenerationResult> {
  const filter = buildFilterContext(ctx.settings, ctx.members);
  const suggestions: GeneratedSuggestion[] = [];
  const rejected: GenerationResult['rejected'] = [];
  const seenTitles = new Set(ctx.existingTitles.map(normalizeTitle));
  let usedFallback = false;

  const accept = (
    recipe: GeneratedSuggestion['recipe'],
    inspired: StyleExample[],
    provider: string,
    attempt: number,
  ): string[] => {
    const key = normalizeTitle(recipe.title);
    if (seenTitles.has(key)) return ['Gericht existiert bereits'];
    const result = validateSuggestion(recipe, ctx, filter);
    if (!result.ok) return result.reasons;
    seenTitles.add(key);
    suggestions.push({
      recipe: result.recipe,
      inspiredByTitles: inspired.map((e) => e.title),
      inspiredByRecipeIds: inspired.map((e) => e.id),
      meta: {
        provider,
        attempt,
        costPerServingCents: result.costPerServingCents,
        wish: ctx.wish ?? null,
        generatedAt: now,
      },
    });
    return [];
  };

  if (llm) {
    let feedback: string[] = [];
    for (let attempt = 1; attempt <= MAX_LLM_ATTEMPTS && suggestions.length < ctx.count; attempt++) {
      const missing = ctx.count - suggestions.length;
      const { system, prompt } = buildSuggestionPrompt({ ...ctx, count: missing }, feedback);
      feedback = [];
      let candidates: unknown[];
      try {
        const answer = await llm.complete({ system, prompt, maxTokens: Math.min(8000, 1200 * missing + 800) });
        candidates = llmResponseSchema.parse(extractJson(answer));
      } catch (error) {
        const reason = `Antwort war kein gültiges JSON im geforderten Format (${error instanceof Error ? error.message.slice(0, 200) : 'Fehler'}).`;
        rejected.push({ title: `(Antwort ${attempt} von ${llm.name})`, reasons: [reason] });
        feedback.push(reason);
        continue;
      }
      for (const candidate of candidates) {
        if (suggestions.length >= ctx.count) break;
        const parsed = extractedRecipeSchema.safeParse(candidate);
        if (!parsed.success) {
          const title = (candidate as { title?: unknown })?.title;
          const reason = `Format ungültig: ${parsed.error.issues[0]?.path.join('.') ?? ''} ${parsed.error.issues[0]?.message ?? ''}`.trim();
          rejected.push({ title: typeof title === 'string' ? title : '(ohne Titel)', reasons: [reason] });
          feedback.push(reason);
          continue;
        }
        const { recipe } = normalizeExtracted(parsed.data, ctx.index, { source: 'generated' });
        const reasons = accept(recipe, matchExamples(parsed.data.inspiredBy ?? [], ctx.examples), llm.name, attempt);
        if (reasons.length) {
          rejected.push({ title: recipe.title, reasons });
          feedback.push(`„${recipe.title}": ${reasons.join('; ')}`);
        }
      }
    }
  }

  if (suggestions.length < ctx.count) {
    usedFallback = true;
    const drafts = generateTemplateDrafts(ctx, filter, (ctx.count - suggestions.length) * 3);
    for (const draft of drafts) {
      if (suggestions.length >= ctx.count) break;
      const reasons = accept(draft.recipe, draft.inspiredBy, 'builtin', 1);
      if (reasons.length) rejected.push({ title: draft.recipe.title, reasons });
    }
  }

  return { suggestions, rejected, usedFallback };
}
