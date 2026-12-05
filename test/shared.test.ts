import { describe, expect, it } from 'vitest';
import { addDays, formatWeekRange, isValidIsoDate, isoWeekNumber, weekdayIndex, weekLabel, weeksBetween, weekStartOf } from '../src/shared/dates';
import { inferTagsFromName, matchIngredient, parseIngredientLine } from '../src/shared/ingredients';
import { extractJson } from '../src/shared/json';
import { detectTimerSec, mapCuisine, mapEquipment, normalizeExtracted } from '../src/shared/normalize';
import { extractedRecipeSchema, recipeInputSchema, settingsSchema, DEFAULT_SETTINGS } from '../src/shared/schemas';
import { formatAmount, parseUnit, roundShoppingQty, toBaseQty, toGrams } from '../src/shared/units';
import { catalogIndex } from './fixtures';

describe('ingredient lines', () => {
  it.each([
    ['200 g Hähnchenbrust, gewürfelt', { qty: 200, unit: 'g', name: 'Hähnchenbrust', note: 'gewürfelt' }],
    ['1,5 kg Kartoffeln', { qty: 1500, unit: 'g', name: 'Kartoffeln', note: null }],
    ['1/2 Bund Petersilie', { qty: 0.5, unit: 'bund', name: 'Petersilie', note: null }],
    ['2 EL Olivenöl', { qty: 2, unit: 'el', name: 'Olivenöl', note: null }],
    ['½ TL Kreuzkümmel', { qty: 0.5, unit: 'tl', name: 'Kreuzkümmel', note: null }],
    ['2-3 Zehen Knoblauch', { qty: 2.5, unit: 'zehe', name: 'Knoblauch', note: null }],
    ['3 Eier', { qty: 3, unit: null, name: 'Eier', note: null }],
    ['400ml Kokosmilch (1 Dose)', { qty: 400, unit: 'ml', name: 'Kokosmilch', note: '1 Dose' }],
    ['Salz', { qty: null, unit: null, name: 'Salz', note: null }],
    ['• 1 Dose Kichererbsen', { qty: 1, unit: 'dose', name: 'Kichererbsen', note: null }],
  ])('parses %s', (line, expected) => {
    expect(parseIngredientLine(line)).toEqual(expected);
  });
});

describe('catalog matching', () => {
  it.each([
    ['Hähnchenbrust', 'haehnchenbrust'],
    ['frische Champignons', 'champignons'],
    ['rote Zwiebel', 'rote_zwiebel'],
    ['2 kleine Zwiebeln', 'zwiebel'],
    ['Knoblauchzehen', 'knoblauch'],
    ['Olivenöl zum Braten', 'olivenoel'],
    ['Kokosmilch', 'kokosmilch'],
    ['Cherrytomaten', 'kirschtomaten'],
    ['Eier', 'eier'],
  ])('maps "%s" to %s', (name, id) => {
    expect(matchIngredient(name, catalogIndex)).toBe(id);
  });

  it('returns null for unknown things and never confuses plant milk with dairy', () => {
    expect(matchIngredient('Einhornstaub', catalogIndex)).toBeNull();
    expect(matchIngredient('', catalogIndex)).toBeNull();
    expect(catalogIndex.byId.get(matchIngredient('Kokosmilch', catalogIndex)!)?.tags).not.toContain('dairy');
  });

  it('infers allergen tags from names as a safety net', () => {
    expect(inferTagsFromName('Geräucherter Schinken')).toEqual(expect.arrayContaining(['meat', 'pork']));
    expect(inferTagsFromName('Erdnussmus')).toContain('peanut');
    expect(inferTagsFromName('Hafermilch')).not.toContain('dairy');
    expect(inferTagsFromName('Ziegenkäse')).toContain('dairy');
    expect(inferTagsFromName('Weißwein')).toContain('alcohol');
    expect(inferTagsFromName('Paprika')).toEqual([]);
  });
});

describe('units', () => {
  const grams = { defaultUnit: 'g' as const, gramsPerPiece: 100 };
  const pieces = { defaultUnit: 'stk' as const, gramsPerPiece: 180 };

  it('converts recipe units to base units', () => {
    expect(toGrams(2, 'el', grams)).toBe(30);
    expect(toBaseQty(2, 'stk', grams)).toBe(200);
    expect(toBaseQty(360, 'g', pieces)).toBe(2);
    expect(toBaseQty(1, 'bund', pieces)).toBe(1);
    expect(toBaseQty(null, 'g', grams)).toBeNull();
    expect(toBaseQty(2, 'stk', { defaultUnit: 'g', gramsPerPiece: null })).toBeNull();
  });

  it('understands free-text units', () => {
    expect(parseUnit('kg')).toEqual({ unit: 'g', factor: 1000 });
    expect(parseUnit('Esslöffel')).toEqual({ unit: 'el', factor: 1 });
    expect(parseUnit('Dosen')).toEqual({ unit: 'dose', factor: 1 });
    expect(parseUnit('Quäntchen')).toBeNull();
  });

  it('formats and rounds amounts for shopping', () => {
    expect(formatAmount(500, 'g')).toBe('500 g');
    expect(formatAmount(1500, 'g')).toBe('1,5 kg');
    expect(formatAmount(2, 'dose')).toBe('2 Dosen');
    expect(formatAmount(0.5, 'bund')).toBe('½ Bund');
    expect(formatAmount(null, 'g')).toBe('');
    expect(roundShoppingQty(1.2, 'stk')).toBe(2);
    expect(roundShoppingQty(2, 'stk')).toBe(2);
    expect(roundShoppingQty(333, 'g')).toBe(350);
    expect(roundShoppingQty(62, 'g')).toBe(70);
  });
});

describe('dates', () => {
  it('finds week starts and labels weeks', () => {
    expect(weekStartOf('2026-12-05')).toBe('2026-11-30'); // Saturday → Monday
    expect(weekStartOf('2026-12-07')).toBe('2026-12-07');
    expect(weekdayIndex('2026-12-13')).toBe(6);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(formatWeekRange('2026-12-07')).toBe('7.–13. Dez');
    expect(formatWeekRange('2026-12-28')).toBe('28. Dez – 3. Jan');
    expect(weekLabel('2026-12-07', '2026-12-05')).toBe('Nächste Woche');
    expect(weekLabel('2026-11-30', '2026-12-05')).toBe('Diese Woche');
    expect(weeksBetween('2026-11-30', '2026-12-14')).toBe(2);
    expect(isoWeekNumber('2026-12-28')).toBe(53);
    expect(isValidIsoDate('2026-02-30')).toBe(false);
  });
});

describe('extractJson', () => {
  it('finds JSON inside fences and prose', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Hier ist das Rezept: {"a":"} noch drin"} Guten Appetit!')).toEqual({ a: '} noch drin' });
    expect(extractJson('[1,2]')).toEqual([1, 2]);
    expect(() => extractJson('leider nichts')).toThrow();
    expect(() => extractJson('{"a":')).toThrow();
  });
});

describe('normalizeExtracted', () => {
  it('maps ingredients, units, timers, cuisine and equipment', () => {
    const extracted = extractedRecipeSchema.parse({
      title: '  Schnelle Hähnchenpfanne ',
      servings: '4',
      prepMin: 10,
      cookMin: 15,
      cuisine: 'Asiatisch',
      equipment: ['Pfanne', 'Backofen', 'Zauberstab'],
      tags: ['Schnell', 'Schnell', ' Familie '],
      ingredients: [
        { name: 'Hähnchenbrust', qty: 0.5, unit: 'kg' },
        { name: '2 EL Sojasauce' },
        { name: 'Einhornstaub', qty: 1, unit: 'Prise' },
        { name: 'Koriander', note: 'nach Belieben' },
      ],
      steps: ['1. Fleisch anbraten.', { text: 'Alles 15 Minuten köcheln lassen.' }],
    });
    const { recipe, warnings, unmapped } = normalizeExtracted(extracted, catalogIndex, { source: 'instagram', sourceUrl: 'https://example.com/p/1' });
    expect(recipe.title).toBe('Schnelle Hähnchenpfanne');
    expect(recipe.source).toBe('instagram');
    expect(recipe.cuisine).toBe('asian');
    expect(recipe.equipment).toEqual(['stove', 'oven']);
    expect(recipe.tags).toEqual(['Schnell', 'Familie']);
    expect(recipe.ingredients[0]).toMatchObject({ ingredientId: 'haehnchenbrust', qty: 500, unit: 'g' });
    expect(recipe.ingredients[1]).toMatchObject({ ingredientId: 'sojasauce', qty: 2, unit: 'el', rawText: 'Sojasauce' });
    expect(recipe.ingredients[2]).toMatchObject({ ingredientId: null, unit: 'prise' });
    expect(recipe.ingredients[3]).toMatchObject({ ingredientId: 'koriander', optional: true });
    expect(recipe.steps).toEqual([
      { text: 'Fleisch anbraten.', timerSec: null },
      { text: 'Alles 15 Minuten köcheln lassen.', timerSec: 900 },
    ]);
    expect(unmapped).toEqual(['Einhornstaub']);
    expect(warnings.join(' ')).toContain('Einhornstaub');
    expect(recipeInputSchema.safeParse(recipe).success).toBe(true);
  });

  it('recognises timers and aliases', () => {
    expect(detectTimerSec('10-12 Min backen')).toBe(660);
    expect(detectTimerSec('1 Stunde ziehen lassen')).toBe(3600);
    expect(detectTimerSec('gut umrühren')).toBeNull();
    expect(mapCuisine('italienisch')).toBe('italian');
    expect(mapCuisine('marsianisch')).toBeNull();
    expect(mapEquipment(['Heißluftfritteuse', 'Mixer'])).toEqual(['airfryer', 'blender']);
  });
});

describe('schemas', () => {
  it('accept the defaults and reject out-of-range input with German messages', () => {
    expect(settingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true);
    expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, weeklyBudgetCents: 10 }).success).toBe(false);
    expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, cookDays: [7] }).success).toBe(false);
    const result = recipeInputSchema.safeParse({ title: '' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('Bitte einen Titel eingeben.');
  });

  it('only accept web links as source, never script or data URLs', () => {
    const withUrl = (sourceUrl: string) => recipeInputSchema.safeParse({ title: 'Test', sourceUrl }).success;
    expect(withUrl('https://www.chefkoch.de/rezepte/1')).toBe(true);
    expect(withUrl('http://example.com/rezept')).toBe(true);
    for (const bad of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'kein link']) {
      expect(withUrl(bad), bad).toBe(false);
    }
  });
});
