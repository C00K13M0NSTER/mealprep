import { mainIngredient, type PlannerRecipe } from '../planner';
import { CUISINES, EQUIPMENT, SOURCES, labelOf } from '../shared/domain';
import type { TasteEntry, TasteProfile } from '../shared/schemas';

export interface TasteSignalRecipe extends PlannerRecipe {
  /** Suggestions that were archived unused or rated 👎 count as negative examples. */
  archivedUnused?: boolean;
}

const LIMITS: Record<string, number> = { ingredient: 12, cuisine: 4, method: 4, tag: 6, source: 4 };
const MIN_WEIGHT = 0.15;

/** How strongly one recipe speaks for (or against) the household's taste. */
export function recipeSignal(recipe: TasteSignalRecipe): number {
  if (recipe.archivedUnused) return -0.5;
  let signal = recipe.status === 'library' ? 0.3 : 0;
  if (recipe.favorite) signal += 1;
  if (recipe.rating !== null) signal += recipe.rating;
  signal += Math.min(recipe.cookedCount, 3) * 0.3;
  signal -= Math.min(recipe.swappedAwayCount, 3) * 0.4;
  return signal;
}

function weightedMedian(values: { value: number; weight: number }[]): number | null {
  const positive = values.filter((v) => v.weight > 0 && v.value > 0).sort((a, b) => a.value - b.value);
  const total = positive.reduce((acc, v) => acc + v.weight, 0);
  if (!total) return null;
  let run = 0;
  for (const v of positive) {
    run += v.weight;
    if (run >= total / 2) return v.value;
  }
  return null;
}

/**
 * Derives the household's taste profile from its library and feedback (CLAUDE.md §6a).
 * Entries the household pinned stay untouched, removed entries are never re-derived.
 */
export function deriveTasteProfile(recipes: readonly TasteSignalRecipe[], previous: TasteProfile | null): TasteProfile {
  const buckets = new Map<string, { kind: TasteEntry['kind']; key: string; label: string; sum: number }>();
  const add = (kind: TasteEntry['kind'], key: string, label: string, amount: number) => {
    const id = `${kind}:${key}`;
    const bucket = buckets.get(id) ?? { kind, key, label, sum: 0 };
    bucket.sum += amount;
    buckets.set(id, bucket);
  };

  const times: { value: number; weight: number }[] = [];
  let macro = { p: 0, c: 0, f: 0, weight: 0 };

  for (const recipe of recipes) {
    const signal = recipeSignal(recipe);
    if (signal === 0) continue;

    const main = mainIngredient(recipe);
    if (main?.ingredientId) add('ingredient', main.ingredientId, main.label, signal);
    for (const ing of recipe.ingredients) {
      if (!ing.ingredientId || ing.pantry || ing.optional || ing.ingredientId === main?.ingredientId) continue;
      if (ing.role === 'protein' || ing.role === 'vegetable' || ing.role === 'carb' || ing.role === 'dairy') {
        add('ingredient', ing.ingredientId, ing.label, signal * 0.4);
      }
    }
    if (recipe.cuisine) add('cuisine', recipe.cuisine, labelOf(CUISINES, recipe.cuisine), signal);
    for (const device of recipe.equipment) add('method', device, labelOf(EQUIPMENT, device), signal * 0.6);
    for (const tag of recipe.tags) add('tag', tag, tag, signal * 0.6);
    if (recipe.status === 'library' && recipe.source !== 'generated') {
      add('source', recipe.source, SOURCES.find((s) => s.key === recipe.source)?.short ?? recipe.source, signal * 0.6);
    }

    if (signal > 0) {
      times.push({ value: recipe.totalMin, weight: signal });
      if (recipe.proteinG !== null && recipe.carbsG !== null && recipe.fatG !== null) {
        const p = recipe.proteinG * 4;
        const c = recipe.carbsG * 4;
        const f = recipe.fatG * 9;
        const total = p + c + f;
        if (total > 0) {
          macro = {
            p: macro.p + (p / total) * signal,
            c: macro.c + (c / total) * signal,
            f: macro.f + (f / total) * signal,
            weight: macro.weight + signal,
          };
        }
      }
    }
  }

  const derived: TasteEntry[] = [];
  for (const kind of Object.keys(LIMITS)) {
    const items = [...buckets.values()].filter((b) => b.kind === kind);
    const max = Math.max(...items.map((b) => Math.abs(b.sum)), 0.0001);
    const normalized = items
      .map((b) => ({ ...b, weight: Math.round((b.sum / max) * 100) / 100 }))
      .filter((b) => Math.abs(b.weight) >= MIN_WEIGHT)
      .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight) || a.key.localeCompare(b.key))
      .slice(0, LIMITS[kind]);
    for (const b of normalized) {
      derived.push({ kind: b.kind, key: b.key, label: b.label, weight: b.weight, pinned: false, removed: false });
    }
  }

  // Merge with what the household edited.
  const kept = (previous?.entries ?? []).filter((e) => e.pinned || e.removed);
  const keptIds = new Set(kept.map((e) => `${e.kind}:${e.key}`));
  const entries = [...kept, ...derived.filter((e) => !keptIds.has(`${e.kind}:${e.key}`))];

  return {
    entries,
    typicalTimeMin: weightedMedian(times),
    macroSplit:
      macro.weight > 0
        ? {
            proteinPct: Math.round((macro.p / macro.weight) * 100),
            carbsPct: Math.round((macro.c / macro.weight) * 100),
            fatPct: Math.round((macro.f / macro.weight) * 100),
          }
        : null,
  };
}

/** Short German summary of the profile for prompts. */
export function describeTaste(profile: TasteProfile | null, freeTextLikes: string): string {
  const lines: string[] = [];
  const active = (profile?.entries ?? []).filter((e) => !e.removed);
  const list = (kind: TasteEntry['kind'], positive: boolean) =>
    active
      .filter((e) => e.kind === kind && (positive ? e.weight > 0 : e.weight < 0))
      .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
      .slice(0, 8)
      .map((e) => e.label);
  const likes = list('ingredient', true);
  if (likes.length) lines.push(`Beliebte Zutaten: ${likes.join(', ')}`);
  const cuisines = list('cuisine', true);
  if (cuisines.length) lines.push(`Lieblingsküchen: ${cuisines.join(', ')}`);
  const methods = list('method', true);
  if (methods.length) lines.push(`Bevorzugte Zubereitung: ${methods.join(', ')}`);
  const tags = list('tag', true);
  if (tags.length) lines.push(`Typische Eigenschaften: ${tags.join(', ')}`);
  const avoid = [
    ...list('ingredient', false),
    ...list('cuisine', false),
    ...list('tag', false),
    ...active.filter((e) => e.kind === 'avoid').map((e) => e.label),
  ];
  if (avoid.length) lines.push(`Kommt weniger gut an: ${[...new Set(avoid)].join(', ')}`);
  const notes = active.filter((e) => e.kind === 'note').map((e) => e.label);
  if (notes.length) lines.push(`Notizen: ${notes.join('; ')}`);
  if (profile?.typicalTimeMin) lines.push(`Typische Kochzeit: ca. ${Math.round(profile.typicalTimeMin)} Minuten`);
  if (freeTextLikes.trim()) lines.push(`Was wir sonst noch mögen: ${freeTextLikes.trim()}`);
  return lines.join('\n');
}
