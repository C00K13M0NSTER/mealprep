import type { CatalogIngredient } from '../shared/catalog';
import { FITNESS_MEALS, type FitnessMealKey } from '../shared/domain';
import { FITNESS_FOODS, FITNESS_IDEAS, type FitnessFood, type FitnessIdea } from './foods';

export interface Macros {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

/** A dish from the week plan, already scaled to what this person eats of it. */
export interface PlannedMeal {
  slot: FitnessMealKey;
  recipeId: string;
  title: string;
  /** null when the recipe has no nutrition values. */
  macros: Macros | null;
}

export interface MealPart {
  ingredientId: string;
  /** "½ Becher Skyr (225 g)" */
  label: string;
  grams: number;
}

export interface FitnessMeal {
  slot: FitnessMealKey | 'extra';
  kind: 'planned' | 'suggested';
  title: string;
  recipeId: string | null;
  ideaKey: string | null;
  parts: MealPart[];
  prep: string | null;
  macros: Macros | null;
  /** Another suggestion is available for this meal. */
  canSwap: boolean;
}

export interface FitnessDay {
  date: string;
  meals: FitnessMeal[];
  total: Macros;
  notes: string[];
}

export interface FitnessWeekInput {
  targets: Pick<Macros, 'kcal' | 'proteinG'>;
  /** Meals to fill with suggestions where nothing is planned. */
  meals: readonly FitnessMealKey[];
  days: readonly { date: string; planned: readonly PlannedMeal[] }[];
  catalog: ReadonlyMap<string, CatalogIngredient>;
  /** Diet, allergies and dislikes of the person; false = must not be suggested. */
  isAllowed: (ingredient: CatalogIngredient) => boolean;
  /** Kosher households do not combine meat and dairy. */
  kosher?: boolean;
  /** Same seed = same plan. */
  seed: number;
  /** How often "another suggestion" was asked for, by `date|slot`. */
  swaps?: Readonly<Record<string, number>>;
}

/** Share of the open protein each meal should carry. */
const WEIGHT: Record<FitnessMealKey, number> = { breakfast: 0.3, lunch: 0.35, snack: 0.15, dinner: 0.35 };
/** Protein still missing at the end of the day that is worth an extra suggestion. */
const EXTRA_FROM_G = 12;
const KCAL_OVER_NOTE = 150;
const KCAL_UNDER_NOTE = 300;
/** Among how many of the best fitting ideas the days rotate. */
const ROTATE_AMONG = 4;

const FOOD_BY_ID = new Map(FITNESS_FOODS.map((food) => [food.id, food]));
const ZERO: Macros = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 };

const add = (a: Macros, b: Macros): Macros => ({
  kcal: a.kcal + b.kcal,
  proteinG: a.proteinG + b.proteinG,
  carbsG: a.carbsG + b.carbsG,
  fatG: a.fatG + b.fatG,
});
const rounded = (m: Macros): Macros => ({
  kcal: Math.round(m.kcal),
  proteinG: Math.round(m.proteinG),
  carbsG: Math.round(m.carbsG),
  fatG: Math.round(m.fatG),
});

function macrosOf(item: CatalogIngredient, grams: number): Macros {
  const f = grams / 100;
  return { kcal: item.kcal100 * f, proteinG: item.protein100 * f, carbsG: item.carbs100 * f, fatG: item.fat100 * f };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function roundGrams(food: FitnessFood, grams: number): number {
  const step = food.unit ? food.unit.grams * food.unit.step : (food.step ?? 10);
  return Math.max(1, Math.round(grams / step)) * step;
}

const FRACTIONS: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾' };

function quantity(value: number): string {
  const whole = Math.floor(value + 1e-9);
  const rest = Math.round((value - whole) * 100) / 100;
  const fraction = FRACTIONS[String(rest)];
  if (!rest) return String(whole);
  if (!fraction) return value.toLocaleString('de-DE', { maximumFractionDigits: 1 });
  return whole ? `${whole}${fraction}` : fraction;
}

/** "½ Becher Skyr (225 g)", "3 Eier", "100 g Beeren", "250 ml Milch". */
export function partLabel(food: FitnessFood, grams: number): string {
  if (food.unit) {
    const count = grams / food.unit.grams;
    const name = count > 1 ? food.unit.many : food.unit.one;
    return food.self ? `${quantity(count)} ${name}` : `${quantity(count)} ${name} ${food.label} (${grams} g)`;
  }
  return `${grams} ${food.liquid ? 'ml' : 'g'} ${food.label}`;
}

interface Scaled {
  idea: FitnessIdea;
  parts: MealPart[];
  macros: Macros;
}

/** Sizes an idea so that it delivers about `proteinG`: only its scalable foods grow or shrink. */
function scaleIdea(idea: FitnessIdea, proteinG: number, catalog: ReadonlyMap<string, CatalogIngredient>): Scaled {
  const protein = (part: { food: string; grams: number }) => ((catalog.get(part.food)?.protein100 ?? 0) * part.grams) / 100;
  const fixed = idea.parts.filter((p) => !p.scale).reduce((sum, p) => sum + protein(p), 0);
  const scalable = idea.parts.filter((p) => p.scale).reduce((sum, p) => sum + protein(p), 0);
  const factor = scalable > 0 ? Math.min(2, Math.max(0.5, (proteinG - fixed) / scalable)) : 1;
  let macros = ZERO;
  const parts = idea.parts.map((part) => {
    const food = FOOD_BY_ID.get(part.food) as FitnessFood;
    const item = catalog.get(part.food) as CatalogIngredient;
    const grams = roundGrams(food, part.scale ? Math.min(part.grams * factor, part.max ?? part.grams * 2) : part.grams);
    macros = add(macros, macrosOf(item, grams));
    return { ingredientId: part.food, label: partLabel(food, grams), grams };
  });
  return { idea, parts, macros };
}

function usable(idea: FitnessIdea, input: FitnessWeekInput): boolean {
  const items = idea.parts.map((part) => (FOOD_BY_ID.has(part.food) ? input.catalog.get(part.food) : undefined));
  if (items.some((item) => !item || !input.isAllowed(item))) return false;
  if (input.kosher) {
    const tags = items.flatMap((item) => item?.tags ?? []);
    if (tags.includes('meat') && tags.includes('dairy')) return false;
  }
  return true;
}

/**
 * Picks the idea for one meal: the ideas are ranked by how well they hit the protein
 * without overshooting the calories; the days rotate among the best few so the week
 * does not repeat itself, and every "another suggestion" moves one further down the list.
 */
function pick(
  candidates: readonly FitnessIdea[],
  want: Pick<Macros, 'kcal' | 'proteinG'>,
  used: { ideas: Set<string>; families: Set<string>; yesterday: ReadonlySet<string>; plantPenalty: number },
  rotation: number,
  swap: number,
  catalog: ReadonlyMap<string, CatalogIngredient>,
): { meal: Scaled; alternatives: number } | null {
  const ranked = candidates
    .filter((idea) => !used.ideas.has(idea.key))
    .map((idea) => {
      const scaled = scaleIdea(idea, want.proteinG, catalog);
      const cost =
        Math.abs(scaled.macros.proteinG - want.proteinG) +
        Math.max(0, scaled.macros.kcal - want.kcal) / 15 +
        (used.families.has(idea.family) ? 8 : 0) +
        // Not the same thing two days running, and plant-based stand-ins only first for people who need them.
        (used.yesterday.has(idea.key) ? 5 : 0) +
        (idea.plant ? used.plantPenalty : 0);
      return { scaled, cost };
    })
    .sort((a, b) => a.cost - b.cost || a.scaled.idea.key.localeCompare(b.scaled.idea.key));
  if (!ranked.length) return null;
  const start = rotation % Math.min(ROTATE_AMONG, ranked.length);
  const order = [ranked[start], ...ranked.filter((_, index) => index !== start)];
  const chosen = order[swap % order.length];
  return chosen ? { meal: chosen.scaled, alternatives: ranked.length - 1 } : null;
}

const suggested = (slot: FitnessMeal['slot'], scaled: Scaled, canSwap: boolean): FitnessMeal => ({
  slot,
  kind: 'suggested',
  title: scaled.idea.title,
  recipeId: null,
  ideaKey: scaled.idea.key,
  parts: scaled.parts,
  prep: scaled.idea.prep,
  macros: rounded(scaled.macros),
  canSwap,
});

/**
 * The fitness plan of a week: what is planned anyway, plus small meals that close the
 * gap to the protein target without overshooting the calories. Deterministic for the
 * same input, so the plan looks the same on every device.
 */
export function buildFitnessWeek(input: FitnessWeekInput): FitnessDay[] {
  const ideas = FITNESS_IDEAS.filter((idea) => usable(idea, input));
  const order = FITNESS_MEALS.map((meal) => meal.key);
  // Someone who eats dairy or eggs gets those first; tofu and soy stay available as another suggestion.
  const eats = (id: string) => {
    const item = input.catalog.get(id);
    return !!item && input.isAllowed(item);
  };
  const plantPenalty = eats('skyr') || eats('eier') ? 6 : 0;
  let yesterday: ReadonlySet<string> = new Set();

  return input.days.map((day, dayIndex) => {
    const meals: FitnessMeal[] = day.planned.map((meal) => ({
      slot: meal.slot,
      kind: 'planned',
      title: meal.title,
      recipeId: meal.recipeId,
      ideaKey: null,
      parts: [],
      prep: null,
      macros: meal.macros ? rounded(meal.macros) : null,
      canSwap: false,
    }));
    let total = day.planned.reduce((sum, meal) => (meal.macros ? add(sum, meal.macros) : sum), ZERO);

    const taken = new Set(day.planned.map((meal) => meal.slot));
    const open = order.filter((slot) => input.meals.includes(slot) && !taken.has(slot));
    const used = { ideas: new Set<string>(), families: new Set<string>(), yesterday, plantPenalty };
    let weightLeft = open.reduce((sum, slot) => sum + WEIGHT[slot], 0);

    for (const slot of open) {
      const share = WEIGHT[slot] / weightLeft;
      weightLeft -= WEIGHT[slot];
      const want = {
        proteinG: Math.max(0, input.targets.proteinG - total.proteinG) * share,
        kcal: Math.max(0, input.targets.kcal - total.kcal) * share,
      };
      const choice = pick(
        ideas.filter((idea) => idea.slots.includes(slot)),
        want,
        used,
        hash(`${input.seed}|${slot}`) + dayIndex,
        input.swaps?.[`${day.date}|${slot}`] ?? 0,
        input.catalog,
      );
      if (!choice) continue;
      meals.push(suggested(slot, choice.meal, choice.alternatives > 0));
      used.ideas.add(choice.meal.idea.key);
      used.families.add(choice.meal.idea.family);
      total = add(total, choice.meal.macros);
    }

    const missing = input.targets.proteinG - total.proteinG;
    if (missing >= EXTRA_FROM_G) {
      const choice = pick(
        ideas.filter((idea) => idea.booster),
        { proteinG: missing, kcal: Math.max(0, input.targets.kcal - total.kcal) },
        used,
        hash(`${input.seed}|extra`) + dayIndex,
        input.swaps?.[`${day.date}|extra`] ?? 0,
        input.catalog,
      );
      if (choice) {
        meals.push(suggested('extra', choice.meal, choice.alternatives > 0));
        used.ideas.add(choice.meal.idea.key);
        total = add(total, choice.meal.macros);
      }
    }

    const notes: string[] = [];
    const stillMissing = Math.round(input.targets.proteinG - total.proteinG);
    if (stillMissing >= EXTRA_FROM_G) {
      notes.push(`Es fehlen noch etwa ${stillMissing} g Eiweiß – zum Beispiel mit einer größeren Portion beim Hauptgericht.`);
    }
    const kcalDiff = Math.round((total.kcal - input.targets.kcal) / 10) * 10;
    if (kcalDiff > KCAL_OVER_NOTE) {
      notes.push(`Etwa ${kcalDiff} kcal über dem Ziel – nimm beim Hauptgericht etwas weniger oder lass einen Snack weg.`);
    } else if (kcalDiff < -KCAL_UNDER_NOTE) {
      notes.push(`Etwa ${-kcalDiff} kcal sind noch frei – zum Beispiel für Obst, Brot, Reis oder Nüsse.`);
    }
    if (day.planned.some((meal) => !meal.macros)) notes.push('Für ein geplantes Gericht fehlen Nährwerte; es zählt hier nicht mit.');

    const position = (slot: FitnessMeal['slot']) => (slot === 'extra' ? order.length : order.indexOf(slot));
    meals.sort((a, b) => position(a.slot) - position(b.slot));
    yesterday = used.ideas;
    return { date: day.date, meals, total: rounded(total), notes };
  });
}

/** What the suggestions of a week need from the shop, in grams per catalog ingredient. */
export function weekShoppingGrams(
  days: readonly { meals: readonly { parts: readonly Pick<MealPart, 'ingredientId' | 'grams'>[] }[] }[],
): Map<string, number> {
  const grams = new Map<string, number>();
  for (const day of days) {
    for (const meal of day.meals) {
      for (const part of meal.parts) grams.set(part.ingredientId, (grams.get(part.ingredientId) ?? 0) + part.grams);
    }
  }
  return grams;
}
