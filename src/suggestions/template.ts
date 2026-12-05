import { createRng, type FilterContext } from '../planner';
import type { CatalogIngredient } from '../shared/catalog';
import type { CuisineKey, EquipmentKey, UnitKey } from '../shared/domain';
import type { RecipeInput } from '../shared/schemas';
import type { StyleExample, SuggestionContext } from './types';

/**
 * Rule-based dish generator. It needs no network and no AI, so the plan is never empty:
 * it is used when no LLM is configured and as the last resort when the LLM keeps failing
 * validation. Everything it produces still goes through `validateSuggestion`.
 */

interface Part {
  id: string;
  /** Short name used in titles. */
  title: string;
  grams: number;
  /** Formats this part works in; omitted = all. */
  formats?: string[];
}

const PROTEINS: Part[] = [
  { id: 'haehnchenbrust', title: 'Hähnchen', grams: 500 },
  { id: 'putenbrust', title: 'Pute', grams: 500 },
  { id: 'rinderhackfleisch', title: 'Rinderhack', grams: 500 },
  { id: 'hackfleisch_gemischt', title: 'Hackfleisch', grams: 500 },
  { id: 'schweinefilet', title: 'Schweinefilet', grams: 500 },
  { id: 'lachsfilet', title: 'Lachs', grams: 500 },
  { id: 'kabeljaufilet', title: 'Kabeljau', grams: 500 },
  { id: 'garnelen', title: 'Garnelen', grams: 400 },
  { id: 'tofu', title: 'Tofu', grams: 400 },
  { id: 'tempeh', title: 'Tempeh', grams: 400 },
  { id: 'kichererbsen', title: 'Kichererbsen', grams: 480 },
  { id: 'linsen_rot', title: 'Linsen', grams: 250, formats: ['onepot'] },
  { id: 'halloumi', title: 'Halloumi', grams: 400 },
  { id: 'eier', title: 'Eier', grams: 360, formats: ['pan', 'bowl'] },
];

const CARBS: Part[] = [
  { id: 'reis', title: 'Reis', grams: 300 },
  { id: 'nudeln', title: 'Nudeln', grams: 400 },
  { id: 'vollkornnudeln', title: 'Vollkornnudeln', grams: 400 },
  { id: 'kartoffeln', title: 'Kartoffeln', grams: 800 },
  { id: 'suesskartoffeln', title: 'Süßkartoffeln', grams: 800 },
  { id: 'couscous', title: 'Couscous', grams: 300 },
  { id: 'quinoa', title: 'Quinoa', grams: 250 },
  { id: 'bulgur', title: 'Bulgur', grams: 300 },
  { id: 'reisnudeln', title: 'Reisnudeln', grams: 300 },
  { id: 'gnocchi', title: 'Gnocchi', grams: 800 },
];

const VEGETABLES: Part[] = [
  { id: 'paprika', title: 'Paprika', grams: 360 },
  { id: 'zucchini', title: 'Zucchini', grams: 500 },
  { id: 'brokkoli', title: 'Brokkoli', grams: 500 },
  { id: 'karotten', title: 'Karotten', grams: 400 },
  { id: 'spinat', title: 'Spinat', grams: 300 },
  { id: 'champignons', title: 'Champignons', grams: 300 },
  { id: 'aubergine', title: 'Aubergine', grams: 400 },
  { id: 'blumenkohl', title: 'Blumenkohl', grams: 600 },
  { id: 'lauch', title: 'Lauch', grams: 300 },
  { id: 'gruene_bohnen', title: 'Bohnen', grams: 400 },
  { id: 'kuerbis_hokkaido', title: 'Kürbis', grams: 700 },
  { id: 'kirschtomaten', title: 'Tomaten', grams: 300 },
  { id: 'erbsen', title: 'Erbsen', grams: 300 },
];

interface Flavor {
  key: string;
  cuisine: CuisineKey;
  /** Completes a title: "… mit Ingwer-Soja-Sauce". */
  suffix: string;
  /** Short label for bowls and descriptions. */
  label: string;
  sauce: { id: string; qty: number; unit: UnitKey }[];
  spicy?: boolean;
}

const FLAVORS: Flavor[] = [
  {
    key: 'asian',
    cuisine: 'asian',
    suffix: 'mit Ingwer-Soja-Sauce',
    label: 'Ingwer-Soja',
    sauce: [
      { id: 'sojasauce', qty: 4, unit: 'el' },
      { id: 'ingwer', qty: 20, unit: 'g' },
      { id: 'knoblauch', qty: 2, unit: 'zehe' },
      { id: 'sesamoel', qty: 1, unit: 'el' },
      { id: 'fruehlingszwiebeln', qty: 4, unit: 'stk' },
    ],
  },
  {
    key: 'curry',
    cuisine: 'indian',
    suffix: 'in Kokos-Curry-Sauce',
    label: 'Kokos-Curry',
    sauce: [
      { id: 'kokosmilch', qty: 400, unit: 'ml' },
      { id: 'currypulver', qty: 2, unit: 'el' },
      { id: 'ingwer', qty: 20, unit: 'g' },
      { id: 'knoblauch', qty: 2, unit: 'zehe' },
      { id: 'zwiebel', qty: 1, unit: 'stk' },
    ],
  },
  {
    key: 'tomato',
    cuisine: 'italian',
    suffix: 'in Tomaten-Basilikum-Sauce',
    label: 'Tomate-Basilikum',
    sauce: [
      { id: 'passierte_tomaten', qty: 500, unit: 'g' },
      { id: 'tomatenmark', qty: 1, unit: 'el' },
      { id: 'knoblauch', qty: 2, unit: 'zehe' },
      { id: 'zwiebel', qty: 1, unit: 'stk' },
      { id: 'basilikum', qty: 1, unit: 'bund' },
      { id: 'olivenoel', qty: 2, unit: 'el' },
    ],
  },
  {
    key: 'lemon',
    cuisine: 'mediterranean',
    suffix: 'mit Zitrone und Petersilie',
    label: 'Zitrone-Petersilie',
    sauce: [
      { id: 'zitrone', qty: 1, unit: 'stk' },
      { id: 'olivenoel', qty: 3, unit: 'el' },
      { id: 'knoblauch', qty: 2, unit: 'zehe' },
      { id: 'petersilie', qty: 1, unit: 'bund' },
      { id: 'oregano', qty: 1, unit: 'tl' },
    ],
  },
  {
    key: 'creamy',
    cuisine: 'german',
    suffix: 'in Senf-Sahne-Sauce',
    label: 'Senf-Sahne',
    sauce: [
      { id: 'sahne', qty: 200, unit: 'ml' },
      { id: 'senf', qty: 1, unit: 'el' },
      { id: 'gemuesebruehe', qty: 200, unit: 'ml' },
      { id: 'zwiebel', qty: 1, unit: 'stk' },
      { id: 'petersilie', qty: 1, unit: 'bund' },
    ],
  },
  {
    key: 'mexican',
    cuisine: 'mexican',
    suffix: 'mit Bohnen, Mais und Limette',
    label: 'Tex-Mex',
    sauce: [
      { id: 'kidneybohnen', qty: 1, unit: 'dose' },
      { id: 'mais', qty: 1, unit: 'dose' },
      { id: 'kreuzkuemmel', qty: 1, unit: 'tl' },
      { id: 'paprikapulver', qty: 2, unit: 'tl' },
      { id: 'limette', qty: 1, unit: 'stk' },
      { id: 'olivenoel', qty: 2, unit: 'el' },
    ],
  },
  {
    key: 'paprika',
    cuisine: 'oriental',
    suffix: 'mit Paprika und Kreuzkümmel',
    label: 'Paprika-Kreuzkümmel',
    sauce: [
      { id: 'paprikapulver', qty: 2, unit: 'tl' },
      { id: 'kreuzkuemmel', qty: 1, unit: 'tl' },
      { id: 'knoblauch', qty: 2, unit: 'zehe' },
      { id: 'olivenoel', qty: 3, unit: 'el' },
      { id: 'joghurt', qty: 200, unit: 'g' },
    ],
  },
];

interface Format {
  key: string;
  equipment: EquipmentKey[];
  prepMin: number;
  cookMin: number;
  keepsDays: number;
  mealPrep: boolean;
  tag: string | null;
  /** Carbs this format works with; empty = any. */
  carbs: string[];
  title: (p: Part, v: Part[], c: Part, f: Flavor) => string;
  description: (p: Part, v: Part[], c: Part, f: Flavor) => string;
  steps: (p: Part, v: Part[], c: Part, f: Flavor) => { text: string; timerSec: number | null }[];
}

/** "A", "A und B", "A, B und C" */
const list = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} und ${items[items.length - 1]}`;
const veg = (v: Part[]) => list(v.map((x) => x.title));
const names = (...parts: Part[]) => list(parts.map((x) => x.title));

const FORMATS: Format[] = [
  {
    key: 'pan',
    equipment: ['stove'],
    prepMin: 10,
    cookMin: 20,
    keepsDays: 2,
    mealPrep: true,
    tag: null,
    carbs: ['reis', 'nudeln', 'vollkornnudeln', 'couscous', 'quinoa', 'bulgur', 'reisnudeln', 'gnocchi'],
    title: (p, v, c, f) => `${p.title}-${v[0]?.title ?? 'Gemüse'}-Pfanne ${f.suffix} und ${c.title}`,
    description: (p, v, c, f) => `Schnelle Pfanne mit ${names(p, ...v, c)} – gewürzt à la ${f.label}.`,
    steps: (p, v, c, f) => [
      { text: `${c.title} nach Packungsangabe garen.`, timerSec: 720 },
      { text: `${veg(v)} waschen und in mundgerechte Stücke schneiden. ${p.title} ebenfalls vorbereiten und würfeln.`, timerSec: null },
      { text: `${p.title} in einer großen Pfanne mit etwas Öl rundum 5 Minuten kräftig anbraten, salzen und pfeffern, herausnehmen.`, timerSec: 300 },
      { text: `Das Gemüse in derselben Pfanne 6 Minuten bissfest braten.`, timerSec: 360 },
      { text: `Die Zutaten für die Sauce (${f.label}) zugeben, ${p.title} zurück in die Pfanne geben und alles 4 Minuten durchziehen lassen.`, timerSec: 240 },
      { text: `Abschmecken und mit ${c.title} servieren.`, timerSec: null },
    ],
  },
  {
    key: 'tray',
    equipment: ['oven'],
    prepMin: 15,
    cookMin: 30,
    keepsDays: 3,
    mealPrep: true,
    tag: 'Ofengericht',
    carbs: ['kartoffeln', 'suesskartoffeln', 'gnocchi'],
    title: (p, v, c, f) => `Ofenblech mit ${names(p, ...v, c)} (${f.label})`,
    description: (p, v, c, f) => `Alles auf ein Blech: ${names(p, ...v, c)} mit ${f.label} – der Ofen macht die Arbeit.`,
    steps: (p, v, c, f) => [
      { text: 'Backofen auf 200 °C Ober-/Unterhitze (180 °C Umluft) vorheizen und ein Blech mit Backpapier belegen.', timerSec: null },
      { text: `${c.title} in 2 cm große Stücke schneiden, ${veg(v)} grob würfeln.`, timerSec: null },
      { text: `Die Würzzutaten (${f.label}) verrühren und Gemüse, ${c.title} und ${p.title} darin wenden. Mit Salz und Pfeffer würzen.`, timerSec: null },
      { text: 'Alles nebeneinander auf dem Blech verteilen und 30 Minuten backen, nach der Hälfte der Zeit einmal wenden.', timerSec: 1800 },
      { text: 'Abschmecken und direkt vom Blech servieren.', timerSec: null },
    ],
  },
  {
    key: 'bowl',
    equipment: ['stove'],
    prepMin: 15,
    cookMin: 15,
    keepsDays: 2,
    mealPrep: true,
    tag: 'Gesund',
    carbs: ['reis', 'quinoa', 'couscous', 'bulgur', 'reisnudeln'],
    title: (p, v, c, f) => `${c.title}-Bowl mit ${names(p, ...v)} (${f.label}-Dressing)`,
    description: (p, v, c, f) => `Bunte Bowl mit ${names(c, p, ...v)}, dazu ein ${f.label}-Dressing.`,
    steps: (p, v, c, f) => [
      { text: `${c.title} nach Packungsangabe garen und etwas abkühlen lassen.`, timerSec: 720 },
      { text: `${veg(v)} putzen und klein schneiden; festes Gemüse 5 Minuten in der Pfanne anbraten.`, timerSec: 300 },
      { text: `${p.title} würzen und 6 Minuten goldbraun braten.`, timerSec: 360 },
      { text: `Die Zutaten für das Dressing (${f.label}) glatt rühren und abschmecken.`, timerSec: null },
      { text: `${c.title} auf Schüsseln verteilen, ${p.title} und Gemüse darauf anrichten und mit dem Dressing beträufeln.`, timerSec: null },
    ],
  },
  {
    key: 'onepot',
    equipment: ['stove'],
    prepMin: 10,
    cookMin: 25,
    keepsDays: 3,
    mealPrep: true,
    tag: 'One Pot',
    carbs: ['nudeln', 'vollkornnudeln', 'reis', 'kartoffeln', 'suesskartoffeln', 'bulgur'],
    title: (p, v, c, f) => `One-Pot-${c.title} mit ${names(p, ...v)} ${f.suffix}`,
    description: (p, v, c, f) => `Ein Topf, wenig Abwasch: ${c.title} mit ${names(p, ...v)} und ${f.label}.`,
    steps: (p, v, c, f) => [
      { text: `${veg(v)} klein schneiden, ${p.title} vorbereiten.`, timerSec: null },
      { text: `${p.title} in einem großen Topf mit etwas Öl 4 Minuten anbraten.`, timerSec: 240 },
      { text: `Gemüse und die Würzzutaten (${f.label}) zugeben und 2 Minuten mitbraten.`, timerSec: 120 },
      { text: `${c.title} und 600 ml Wasser zugeben, aufkochen und zugedeckt 15 Minuten köcheln lassen, dabei gelegentlich umrühren.`, timerSec: 900 },
      { text: 'Mit Salz und Pfeffer abschmecken und 2 Minuten ruhen lassen.', timerSec: 120 },
    ],
  },
];

const amountFor = (item: CatalogIngredient, grams: number): { qty: number; unit: UnitKey } => {
  if (item.defaultUnit === 'stk' && item.gramsPerPiece) {
    return { qty: Math.max(1, Math.round((grams / item.gramsPerPiece) * 2) / 2), unit: 'stk' };
  }
  return { qty: grams, unit: item.defaultUnit === 'ml' ? 'ml' : 'g' };
};

function allowed(id: string, ctx: SuggestionContext, filter: FilterContext): CatalogIngredient | null {
  const item = ctx.deps.catalog.get(id);
  if (!item) return null;
  if (item.tags.some((t) => filter.forbiddenTags.has(t))) return null;
  if (filter.dislikedIngredientIds.has(id)) return null;
  const name = item.name.toLowerCase();
  if (filter.dislikedTerms.some((term) => name.includes(term))) return null;
  return item;
}

function tasteWeight(id: string, ctx: SuggestionContext): number {
  const entry = ctx.taste?.entries.find((e) => e.kind === 'ingredient' && e.key === id && !e.removed);
  return entry?.weight ?? 0;
}

export interface TemplateDraft {
  recipe: RecipeInput;
  inspiredBy: StyleExample[];
}

/** Produces up to `limit` distinct drafts, best taste matches first, varied by seed. */
export function generateTemplateDrafts(ctx: SuggestionContext, filter: FilterContext, limit: number): TemplateDraft[] {
  const rng = createRng(ctx.seed ^ 0x5bd1e995);
  const rank = (parts: Part[]) =>
    parts
      .filter((p) => allowed(p.id, ctx, filter))
      .map((p) => ({ p, value: tasteWeight(p.id, ctx) + rng.next() }))
      .sort((a, b) => b.value - a.value)
      .map((x) => x.p);

  const wish = (ctx.wish ?? '').toLowerCase();
  const wishFirst = <T extends { title: string }>(items: T[]) =>
    wish ? [...items].sort((a, b) => Number(wish.includes(b.title.toLowerCase())) - Number(wish.includes(a.title.toLowerCase()))) : items;

  const proteins = wishFirst(rank(PROTEINS));
  const carbs = wishFirst(rank(CARBS));
  const inSeason = (p: Part) => {
    const months = ctx.deps.catalog.get(p.id)?.seasonMonths ?? [];
    return months.length === 0 || months.includes(ctx.month) ? 1 : 0;
  };
  const vegetables = wishFirst(rank(VEGETABLES).sort((a, b) => inSeason(b) - inSeason(a)));
  const flavors = rng
    .shuffle(FLAVORS)
    .filter((f) => !(ctx.settings.kidFriendly && f.spicy))
    .filter((f) => f.sauce.filter((s) => allowed(s.id, ctx, filter)).length >= Math.min(3, f.sauce.length));
  const formats = rng.shuffle(FORMATS).filter((f) => f.equipment.every((e) => ctx.settings.equipment.includes(e)));
  if (!proteins.length || !vegetables.length || !flavors.length || !formats.length) return [];

  const drafts: TemplateDraft[] = [];
  const titles = new Set<string>();
  for (let i = 0; drafts.length < limit && i < limit * 6; i++) {
    const protein = proteins[i % proteins.length];
    const format = formats[i % formats.length];
    const flavor = flavors[(i + Math.floor(i / flavors.length)) % flavors.length];
    if (!protein || !format || !flavor) continue;
    if (protein.formats && !protein.formats.includes(format.key)) continue;
    const carbOptions = carbs.filter((c) => !format.carbs.length || format.carbs.includes(c.id));
    const carb = carbOptions[(i + Math.floor(i / Math.max(1, proteins.length))) % Math.max(1, carbOptions.length)];
    if (!carb) continue;
    const v1 = vegetables[i % vegetables.length];
    const v2 = vegetables[(i + 1 + Math.floor(i / vegetables.length)) % vegetables.length];
    const veggies = [v1, v2].filter((v, idx, arr): v is Part => !!v && arr.findIndex((o) => o?.id === v.id) === idx);
    if (!veggies.length) continue;
    if (ctx.maxTimeMin !== null && format.prepMin + format.cookMin > ctx.maxTimeMin) continue;

    const title = format.title(protein, veggies, carb, flavor);
    if (titles.has(title)) continue;
    titles.add(title);

    const ingredients: RecipeInput['ingredients'] = [];
    const push = (id: string, qty: number, unit: UnitKey) => {
      const item = allowed(id, ctx, filter);
      if (!item || ingredients.some((x) => x.ingredientId === id)) return;
      ingredients.push({ ingredientId: id, rawText: item.name, qty, unit, note: null, optional: false });
    };
    for (const part of [protein, carb, ...veggies]) {
      const item = ctx.deps.catalog.get(part.id);
      if (!item) continue;
      const a = amountFor(item, part.grams);
      push(part.id, a.qty, a.unit);
    }
    for (const s of flavor.sauce) push(s.id, s.qty, s.unit);
    // A neutral cooking fat when the flavour brings none of its own.
    if (!ingredients.some((x) => ['olivenoel', 'sesamoel', 'kokosoel', 'butter'].includes(x.ingredientId ?? ''))) {
      push('olivenoel', 1, 'el');
    }
    push('salz', 1, 'tl');
    push('pfeffer', 1, 'prise');

    const meatFree = !ingredients.some((x) => {
      const tags = ctx.deps.catalog.get(x.ingredientId ?? '')?.tags ?? [];
      return tags.includes('meat') || tags.includes('fish') || tags.includes('seafood');
    });
    const tags = [format.tag, meatFree ? 'Vegetarisch' : null, format.mealPrep ? 'Vorkochen' : null].filter(
      (t): t is string => !!t,
    );
    if (format.prepMin + format.cookMin <= 30) tags.push('Schnell');

    const inspiredBy = ctx.examples
      .filter((e) => e.ingredients.some((name) => name.toLowerCase().includes(protein.title.toLowerCase())))
      .slice(0, 1);

    drafts.push({
      inspiredBy,
      recipe: {
        title,
        description: format.description(protein, veggies, carb, flavor),
        source: 'generated',
        sourceRef: null,
        sourceUrl: null,
        imageKey: null,
        servings: 4,
        prepMin: format.prepMin,
        cookMin: format.cookMin,
        kcal: null,
        proteinG: null,
        carbsG: null,
        fatG: null,
        mealPrepFriendly: format.mealPrep,
        keepsDays: format.keepsDays,
        kidFriendly: !flavor.spicy,
        favorite: false,
        equipment: format.equipment,
        cuisine: flavor.cuisine,
        tags: tags.slice(0, 4),
        ingredients,
        steps: format.steps(protein, veggies, carb, flavor),
      },
    });
  }
  return drafts;
}
