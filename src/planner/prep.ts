import { parseIsoDate, addDays, weekdayIndex } from '../shared/dates';
import { WEEKDAYS, type IngredientRole } from '../shared/domain';
import { formatAmount, roundShoppingQty } from '../shared/units';

export interface PrepRecipe {
  id: string;
  title: string;
  /** Date the dish is planned for. */
  date: string;
  /** Planned servings and the servings the recipe is written for. */
  servings: number;
  recipeServings: number;
  keepsDays: number;
  mealPrepFriendly: boolean;
  totalMin: number;
  ingredients: {
    ingredientId: string | null;
    name: string;
    baseQty: number;
    baseUnit: 'g' | 'ml' | 'stk';
    role: IngredientRole;
    pantry: boolean;
  }[];
}

export interface PrepTask {
  title: string;
  detail: string;
  minutes: number;
  recipeTitles: string[];
  kind: 'batch' | 'chop' | 'cook' | 'store';
  /** Minutes after the start of the session. */
  startMin: number;
}

export interface PrepSession {
  /** Day of the session (the day before the first planned dish). */
  prepDate: string;
  totalMinutes: number;
  tasks: PrepTask[];
  recipes: { id: string; title: string; keepsDays: number; date: string }[];
}

interface Pooled {
  name: string;
  unit: 'g' | 'ml' | 'stk';
  qty: number;
  titles: Set<string>;
}

function pool(recipes: readonly PrepRecipe[], role: IngredientRole): Pooled[] {
  const map = new Map<string, Pooled>();
  for (const recipe of recipes) {
    const factor = recipe.recipeServings > 0 ? recipe.servings / recipe.recipeServings : 1;
    for (const ing of recipe.ingredients) {
      if (ing.role !== role || !ing.ingredientId || ing.pantry) continue;
      const entry = map.get(ing.ingredientId) ?? { name: ing.name, unit: ing.baseUnit, qty: 0, titles: new Set<string>() };
      entry.qty += ing.baseQty * factor;
      entry.titles.add(recipe.title);
      map.set(ing.ingredientId, entry);
    }
  }
  return [...map.values()].sort((a, b) => b.titles.size - a.titles.size || a.name.localeCompare(b.name));
}

const amount = (p: Pooled) => formatAmount(roundShoppingQty(p.qty, p.unit), p.unit);

/**
 * "Vorkoch-Session" (CLAUDE.md §6.2): bundles the work of several dishes of the week into
 * one prep session – shared bases cooked in one batch, all vegetables chopped at once, and
 * dishes that keep long enough cooked in advance.
 */
export function buildPrepSession(recipes: readonly PrepRecipe[], weekStart: string): PrepSession {
  const sorted = [...recipes].sort((a, b) => a.date.localeCompare(b.date));
  const first = sorted[0];
  const prepDate = first ? addDays(first.date, -1) : addDays(weekStart, -1);
  const daysAhead = (date: string) => Math.round((parseIsoDate(date).getTime() - parseIsoDate(prepDate).getTime()) / 86_400_000);
  const cookAhead = sorted.filter((r) => (r.mealPrepFriendly || r.keepsDays >= 2) && daysAhead(r.date) <= r.keepsDays);

  const tasks: Omit<PrepTask, 'startMin'>[] = [];

  for (const carb of pool(sorted, 'carb').filter((c) => c.titles.size >= 2)) {
    tasks.push({
      kind: 'batch',
      title: `${carb.name} für ${carb.titles.size} Gerichte kochen`,
      detail: `${amount(carb)} auf einmal garen, abkühlen lassen und portionsweise kühl stellen.`,
      minutes: 20,
      recipeTitles: [...carb.titles],
    });
  }

  const vegetables = pool(sorted, 'vegetable');
  if (vegetables.length) {
    tasks.push({
      kind: 'chop',
      title: 'Gemüse waschen und schneiden',
      detail: vegetables.map((v) => `${v.name} (${amount(v)})`).join(', '),
      minutes: Math.min(35, Math.max(10, vegetables.length * 3)),
      recipeTitles: [...new Set(vegetables.flatMap((v) => [...v.titles]))],
    });
  }

  for (const recipe of cookAhead) {
    tasks.push({
      kind: 'cook',
      title: `${recipe.title} vorkochen`,
      detail: `Hält ${recipe.keepsDays} Tage im Kühlschrank – für ${WEEKDAYS[weekdayIndex(recipe.date)] ?? recipe.date}.`,
      minutes: Math.max(10, recipe.totalMin),
      recipeTitles: [recipe.title],
    });
  }

  if (tasks.length) {
    tasks.push({
      kind: 'store',
      title: 'Abfüllen und beschriften',
      detail: 'In Dosen portionieren, mit Gericht und Wochentag beschriften und kalt stellen.',
      minutes: 10,
      recipeTitles: [],
    });
  }

  // Batches simmer in the background while chopping, everything else runs in sequence.
  let cursor = 0;
  const scheduled: PrepTask[] = tasks.map((task) => {
    const startMin = task.kind === 'batch' ? 0 : cursor;
    if (task.kind !== 'batch') cursor += task.minutes;
    return { ...task, startMin };
  });
  const totalMinutes = scheduled.reduce((max, t) => Math.max(max, t.startMin + t.minutes), 0);

  return {
    prepDate,
    totalMinutes,
    tasks: scheduled,
    recipes: cookAhead.map((r) => ({ id: r.id, title: r.title, keepsDays: r.keepsDays, date: r.date })),
  };
}
