import { CUISINES, EQUIPMENT, type CuisineKey, type EquipmentKey, type SourceKey, type UnitKey } from './domain';
import { matchIngredient, parseIngredientLine, type CatalogIndex } from './ingredients';
import type { ExtractedRecipe, RecipeInput } from './schemas';
import { parseUnit } from './units';

const EQUIPMENT_ALIASES: Record<string, EquipmentKey> = {
  herd: 'stove',
  pfanne: 'stove',
  topf: 'stove',
  kochfeld: 'stove',
  stove: 'stove',
  backofen: 'oven',
  ofen: 'oven',
  oven: 'oven',
  airfryer: 'airfryer',
  heißluftfritteuse: 'airfryer',
  heissluftfritteuse: 'airfryer',
  mikrowelle: 'microwave',
  microwave: 'microwave',
  thermomix: 'thermomix',
  'slow cooker': 'slow_cooker',
  slow_cooker: 'slow_cooker',
  schongarer: 'slow_cooker',
  grill: 'grill',
  mixer: 'blender',
  blender: 'blender',
  pürierstab: 'blender',
  stabmixer: 'blender',
};

const CUISINE_ALIASES: Record<string, CuisineKey> = {
  deutsch: 'german',
  italienisch: 'italian',
  asiatisch: 'asian',
  chinesisch: 'asian',
  japanisch: 'asian',
  thai: 'asian',
  thailändisch: 'asian',
  vietnamesisch: 'asian',
  koreanisch: 'asian',
  mexikanisch: 'mexican',
  'tex-mex': 'mexican',
  mediterran: 'mediterranean',
  griechisch: 'mediterranean',
  spanisch: 'mediterranean',
  französisch: 'mediterranean',
  orientalisch: 'oriental',
  türkisch: 'oriental',
  arabisch: 'oriental',
  levante: 'oriental',
  indisch: 'indian',
  amerikanisch: 'american',
};

export function mapCuisine(raw: string | null | undefined): CuisineKey | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  const direct = CUISINES.find((c) => c.key === key || c.label.toLowerCase() === key);
  return direct?.key ?? CUISINE_ALIASES[key] ?? null;
}

export function mapEquipment(raw: readonly string[]): EquipmentKey[] {
  const out = new Set<EquipmentKey>();
  for (const value of raw) {
    const key = value.trim().toLowerCase();
    const direct = EQUIPMENT.find((e) => e.key === key || e.label.toLowerCase() === key);
    const mapped = direct?.key ?? EQUIPMENT_ALIASES[key];
    if (mapped) out.add(mapped);
  }
  return [...out];
}

/** "… 15 Minuten köcheln lassen" → 900. Only clear waiting times become timers. */
export function detectTimerSec(text: string): number | null {
  const range = text.match(/(\d{1,3})\s*(?:-|–|bis)\s*(\d{1,3})\s*(min|minuten|std|stunden?)\b/i);
  if (range) {
    const value = (Number(range[1]) + Number(range[2])) / 2;
    return Math.round(value * (/^std|^stund/i.test(range[3] ?? '') ? 3600 : 60));
  }
  const single = text.match(/(\d{1,3})\s*(min|minuten|std|stunden?)\b/i);
  if (!single) return null;
  return Number(single[1]) * (/^std|^stund/i.test(single[2] ?? '') ? 3600 : 60);
}

export interface NormalizeMeta {
  source: SourceKey;
  sourceUrl?: string | null;
  sourceRef?: string | null;
  imageKey?: string | null;
}

export interface NormalizeResult {
  recipe: RecipeInput;
  warnings: string[];
  unmapped: string[];
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Turns the lenient LLM / JSON-LD shape into a validated recipe draft with catalog-mapped
 * ingredients and canonical units (pipeline step "Normalisierung", CLAUDE.md §9).
 */
export function normalizeExtracted(extracted: ExtractedRecipe, index: CatalogIndex, meta: NormalizeMeta): NormalizeResult {
  const warnings: string[] = [];
  const unmapped: string[] = [];

  const ingredients: RecipeInput['ingredients'] = extracted.ingredients.map((raw) => {
    let name = raw.name.trim();
    let qty = raw.qty ?? null;
    let unit: UnitKey | null = null;
    let note = raw.note?.trim() || null;

    const parsedUnit = parseUnit(raw.unit);
    if (parsedUnit) {
      unit = parsedUnit.unit;
      if (qty !== null) qty *= parsedUnit.factor;
    }
    // Models sometimes leave the amount inside the name ("200 g Reis").
    if (qty === null || /^\d|^[½¼¾]/.test(name)) {
      const line = parseIngredientLine(name);
      if (line.name) {
        name = line.name;
        if (qty === null) {
          qty = line.qty;
          unit = line.unit ?? unit;
        }
        if (line.note) note = note ? `${note}; ${line.note}` : line.note;
      }
    }

    const hinted = raw.ingredientId && index.byId.has(raw.ingredientId) ? raw.ingredientId : null;
    const ingredientId = hinted ?? matchIngredient(name, index);
    if (!ingredientId) unmapped.push(name);
    return {
      ingredientId,
      rawText: name.slice(0, 200),
      qty: qty !== null && Number.isFinite(qty) ? round(qty) : null,
      unit,
      note: note ? note.slice(0, 200) : null,
      optional: /optional|nach belieben|nach geschmack/i.test(`${name} ${note ?? ''}`),
    };
  });

  if (unmapped.length) {
    warnings.push(
      `${unmapped.length} Zutat(en) konnten nicht zugeordnet werden: ${unmapped.slice(0, 6).join(', ')}. ` +
        'Bitte prüfen – sie erscheinen sonst ohne Preis und Nährwerte.',
    );
  }

  const steps: RecipeInput['steps'] = extracted.steps.map((step) => {
    const text = (typeof step === 'string' ? step : step.text).trim().replace(/^\d+[.)]\s*/, '');
    const explicit = typeof step === 'string' ? null : (step.timerSec ?? null);
    return { text: text.slice(0, 2000), timerSec: explicit && explicit > 0 ? Math.round(explicit) : detectTimerSec(text) };
  });

  const recipe: RecipeInput = {
    title: extracted.title.trim().slice(0, 140),
    description: (extracted.description ?? '').trim().slice(0, 600),
    source: meta.source,
    sourceRef: meta.sourceRef ?? null,
    sourceUrl: meta.sourceUrl ?? null,
    imageKey: meta.imageKey ?? null,
    servings: extracted.servings || 4,
    prepMin: Math.round(extracted.prepMin ?? 0),
    cookMin: Math.round(extracted.cookMin ?? 0),
    kcal: extracted.kcal ?? null,
    proteinG: extracted.proteinG ?? null,
    carbsG: extracted.carbsG ?? null,
    fatG: extracted.fatG ?? null,
    mealPrepFriendly: extracted.mealPrepFriendly ?? false,
    keepsDays: Math.round(extracted.keepsDays ?? 1),
    kidFriendly: extracted.kidFriendly ?? false,
    favorite: false,
    equipment: mapEquipment(extracted.equipment ?? []),
    cuisine: mapCuisine(extracted.cuisine),
    tags: [...new Set((extracted.tags ?? []).map((t) => t.trim()).filter(Boolean))].slice(0, 12),
    ingredients,
    steps,
  };
  if (!recipe.prepMin && !recipe.cookMin) warnings.push('Die Zubereitungszeit wurde nicht erkannt – bitte ergänzen.');
  return { recipe, warnings, unmapped };
}
