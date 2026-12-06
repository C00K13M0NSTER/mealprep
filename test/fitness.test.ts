import { describe, expect, it } from 'vitest';
import { CATALOG } from '../seed/catalog';
import { buildFitnessWeek, calculateTargets, FITNESS_FOODS, FITNESS_IDEAS, weekShoppingGrams, type FitnessWeekInput, type PlannedMeal } from '../src/fitness';
import type { CatalogIngredient } from '../src/shared/catalog';
import type { FitnessProfile } from '../src/shared/schemas';

const catalog = new Map(CATALOG.map((item) => [item.id, item]));

const profile = (patch: Partial<FitnessProfile> = {}): FitnessProfile => ({
  sex: 'male',
  age: 35,
  heightCm: 180,
  weightKg: 80,
  activity: 'moderate',
  goal: 'maintain',
  pace: 'normal',
  proteinTargetG: null,
  meals: ['breakfast', 'lunch', 'snack', 'dinner'],
  ...patch,
});

const dinner = (proteinG: number, kcal: number): PlannedMeal => ({
  slot: 'dinner',
  recipeId: 'r1',
  title: 'Lachs mit Kartoffeln',
  macros: { kcal, proteinG, carbsG: 50, fatG: 25 },
});

const week = (patch: Partial<FitnessWeekInput> = {}): FitnessWeekInput => ({
  targets: { kcal: 2400, proteinG: 150 },
  meals: ['breakfast', 'lunch', 'snack', 'dinner'],
  days: Array.from({ length: 7 }, (_, i) => ({ date: `2026-12-${String(7 + i).padStart(2, '0')}`, planned: [dinner(45, 700)] })),
  catalog,
  isAllowed: () => true,
  seed: 1,
  ...patch,
});

describe('fitness calculator', () => {
  it('derives energy and macros from body data (Mifflin-St Jeor)', () => {
    const t = calculateTargets(profile());
    // 10·80 + 6.25·180 − 5·35 + 5 = 1755; × 1.55 = 2720
    expect(t.bmr).toBe(1755);
    expect(t.tdee).toBe(2720);
    expect(t.kcal).toBe(2720);
    expect(t.proteinG).toBe(130); // 1.6 g per kg
    expect(t.weeklyChangeKg).toBe(0);
    // The macros add up to the energy target.
    expect(Math.abs(t.proteinG * 4 + t.carbsG * 4 + t.fatG * 9 - t.kcal)).toBeLessThan(10);
    expect(t.notes).toEqual([]);
  });

  it('plans a deficit for losing and a surplus for gaining, with more protein in the deficit', () => {
    const lose = calculateTargets(profile({ goal: 'lose' }));
    const gain = calculateTargets(profile({ goal: 'gain' }));
    expect(lose.kcal).toBe(2230); // −18 %
    expect(lose.proteinG).toBe(160); // 2.0 g per kg
    expect(lose.weeklyChangeKg).toBeCloseTo(-0.45, 1);
    expect(gain.kcal).toBe(2990); // +10 %
    expect(gain.weeklyChangeKg).toBeGreaterThan(0);
  });

  it('never goes below the basal metabolic rate', () => {
    const t = calculateTargets(profile({ sex: 'female', age: 40, heightCm: 165, weightKg: 62, activity: 'sedentary', goal: 'lose', pace: 'fast' }));
    expect(t.kcal).toBeGreaterThanOrEqual(t.bmr - 5);
    expect(t.kcal).toBeLessThan(t.tdee);
    expect(t.notes.join(' ')).toContain('Grundumsatz');
  });

  it('plans no deficit for someone who is already underweight', () => {
    const t = calculateTargets(profile({ sex: 'female', heightCm: 175, weightKg: 52, goal: 'lose' }));
    expect(t.bmi).toBeLessThan(18.5);
    expect(t.kcal).toBe(t.tdee);
    expect(t.notes.join(' ')).toContain('kein Kaloriendefizit');
  });

  it('scales the recommendation by a capped weight when there is a lot of body fat', () => {
    const t = calculateTargets(profile({ weightKg: 130, goal: 'lose' }));
    // 2.0 g × the weight for BMI 27 (87.5 kg), not × 130 kg
    expect(t.recommendedProteinG).toBe(175);
  });

  it('uses the protein the person chose and says when it is more than useful or does not fit', () => {
    const chosen = calculateTargets(profile({ proteinTargetG: 180 }));
    expect(chosen.proteinG).toBe(180);
    expect(chosen.recommendedProteinG).toBe(130);
    expect(chosen.carbsG).toBeGreaterThan(50);

    const much = calculateTargets(profile({ proteinTargetG: 220 }));
    expect(much.notes.join(' ')).toContain('2,5 g');

    const tooMuch = calculateTargets(profile({ sex: 'female', heightCm: 160, weightKg: 50, activity: 'sedentary', proteinTargetG: 350 }));
    expect(tooMuch.carbsG).toBe(0);
    expect(tooMuch.notes.join(' ')).toContain('passt nicht');
  });
});

describe('fitness plan', () => {
  it('only uses foods that are in the catalog', () => {
    for (const food of FITNESS_FOODS) expect(catalog.has(food.id), food.id).toBe(true);
    const known = new Set(FITNESS_FOODS.map((food) => food.id));
    for (const idea of FITNESS_IDEAS) for (const part of idea.parts) expect(known.has(part.food), `${idea.key}: ${part.food}`).toBe(true);
  });

  it('fills the open meals so that the day reaches the protein target', () => {
    const days = buildFitnessWeek(week());
    expect(days).toHaveLength(7);
    for (const day of days) {
      expect(day.meals[day.meals.length - 1]?.kind === 'planned' || day.meals.some((m) => m.kind === 'planned')).toBe(true);
      expect(day.meals.filter((m) => m.kind === 'suggested').map((m) => m.slot)).toEqual(expect.arrayContaining(['breakfast', 'lunch', 'snack']));
      expect(day.total.proteinG).toBeGreaterThanOrEqual(138);
      expect(day.total.proteinG).toBeLessThanOrEqual(175);
      // The total is what the meals add up to.
      expect(Math.abs(day.total.proteinG - day.meals.reduce((sum, m) => sum + (m.macros?.proteinG ?? 0), 0))).toBeLessThanOrEqual(3);
    }
    // The week does not serve the same breakfast every day.
    expect(new Set(days.map((d) => d.meals.find((m) => m.slot === 'breakfast')?.title)).size).toBeGreaterThanOrEqual(3);
  });

  it('writes amounts the way people measure them', () => {
    const days = buildFitnessWeek(week({ meals: ['breakfast'], targets: { kcal: 2400, proteinG: 95 } }));
    const skyr = days.flatMap((d) => d.meals).find((m) => m.title === 'Skyr mit Whey und Beeren');
    expect(skyr).toBeDefined();
    // Half a tub of skyr with whey: about 50 g of protein.
    expect(skyr?.parts.map((p) => p.label)).toEqual(['½ Becher Skyr (225 g)', '1 Messlöffel Whey (30 g)', '100 g Beeren']);
    expect(skyr?.macros?.proteinG).toBeGreaterThanOrEqual(47);
    expect(skyr?.macros?.proteinG).toBeLessThanOrEqual(51);
    const eggs = buildFitnessWeek(week({ meals: ['snack'], isAllowed: (i) => !i.tags.includes('dairy') && !i.tags.includes('soy') && !i.tags.includes('fish') }))
      .flatMap((d) => d.meals)
      .find((m) => m.title === 'Hart gekochte Eier');
    expect(eggs?.parts[0]?.label).toMatch(/^\d Eier$/);
  });

  it('respects diet, allergies and dislikes', () => {
    const vegan = (item: CatalogIngredient) => !item.tags.some((tag) => ['meat', 'fish', 'seafood', 'dairy', 'egg', 'animal'].includes(tag));
    const days = buildFitnessWeek(week({ isAllowed: vegan }));
    const parts = days.flatMap((d) => d.meals).flatMap((m) => m.parts);
    expect(parts.length).toBeGreaterThan(10);
    for (const part of parts) expect(vegan(catalog.get(part.ingredientId) as CatalogIngredient), part.label).toBe(true);

    const noSkyr = buildFitnessWeek(week({ isAllowed: (item) => item.id !== 'skyr' }));
    expect(noSkyr.flatMap((d) => d.meals).flatMap((m) => m.parts).some((p) => p.ingredientId === 'skyr')).toBe(false);

    const kosher = buildFitnessWeek(week({ kosher: true }));
    expect(kosher.flatMap((d) => d.meals).map((m) => m.title)).not.toContain('Vollkornbrot mit Hüttenkäse und Kochschinken');
  });

  it('adds an extra when the regular meals are not enough, and nothing when the plan covers the target', () => {
    const snackOnly = buildFitnessWeek(week({ meals: ['snack'], targets: { kcal: 2400, proteinG: 150 } }));
    expect(snackOnly[0]?.meals.map((m) => m.slot)).toEqual(['snack', 'dinner', 'extra']);
    expect(snackOnly[0]?.total.proteinG).toBeGreaterThanOrEqual(138);

    // Nothing protein-rich is allowed: the plan says what is missing instead of pretending.
    const nutsOnly = buildFitnessWeek(week({ meals: ['snack'], isAllowed: (item) => item.id === 'mandeln' }));
    expect(nutsOnly[0]?.meals.map((m) => m.title)).toEqual(['Eine Handvoll Mandeln', 'Lachs mit Kartoffeln']);
    expect(nutsOnly[0]?.notes.join(' ')).toContain('fehlen noch');

    const covered = buildFitnessWeek(week({ targets: { kcal: 2400, proteinG: 40 } }));
    expect(covered[0]?.meals.filter((m) => m.slot === 'extra')).toEqual([]);
    expect(covered[0]?.meals.every((m) => m.kind === 'planned' || (m.macros?.proteinG ?? 0) < 30)).toBe(true);
  });

  it('is the same for the same input and changes one meal on "another suggestion"', () => {
    const first = buildFitnessWeek(week());
    expect(buildFitnessWeek(week())).toEqual(first);

    const swapped = buildFitnessWeek(week({ swaps: { '2026-12-07|breakfast': 1 } }));
    const breakfast = (days: typeof first, index: number) => days[index]?.meals.find((m) => m.slot === 'breakfast')?.title;
    expect(breakfast(swapped, 0)).not.toBe(breakfast(first, 0));
    expect(breakfast(swapped, 1)).toBe(breakfast(first, 1));
    expect(first[0]?.meals.find((m) => m.slot === 'breakfast')?.canSwap).toBe(true);
  });

  it('says when the day is over or under the calories and when planned dishes lack values', () => {
    const over = buildFitnessWeek(week({ targets: { kcal: 1500, proteinG: 170 }, days: [{ date: '2026-12-07', planned: [dinner(40, 1100)] }] }));
    expect(over[0]?.notes.join(' ')).toContain('über dem Ziel');
    const under = buildFitnessWeek(week({ targets: { kcal: 3500, proteinG: 100 }, days: [{ date: '2026-12-07', planned: [dinner(40, 600)] }] }));
    expect(under[0]?.notes.join(' ')).toContain('noch frei');
    const unknown = buildFitnessWeek(week({ days: [{ date: '2026-12-07', planned: [{ ...dinner(0, 0), macros: null }] }] }));
    expect(unknown[0]?.notes.join(' ')).toContain('fehlen Nährwerte');
  });

  it('sums up what the week needs from the shop', () => {
    const days = buildFitnessWeek(week({ meals: ['breakfast'], targets: { kcal: 2400, proteinG: 95 } }));
    const grams = weekShoppingGrams(days);
    const expected = days.flatMap((d) => d.meals).flatMap((m) => m.parts).filter((p) => p.ingredientId === 'beeren_tk').reduce((sum, p) => sum + p.grams, 0);
    expect(grams.get('beeren_tk')).toBe(expected);
    expect([...grams.values()].every((g) => g > 0)).toBe(true);
  });
});
