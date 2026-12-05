import { describe, expect, it } from 'vitest';
import {
  buildFilterContext,
  buildPrepSession,
  checkHardFilters,
  computeWeekCost,
  entryKey,
  householdServings,
  parseWish,
  passesHardFilters,
  planWeek,
  suggestAlternatives,
} from '../src/planner';
import { weekdayIndex } from '../src/shared/dates';
import { libraryRecipes, makeMember, makeRecipe, makeRequest, makeSettings, suggestedRecipes } from './fixtures';

const byId = (id: string) => [...libraryRecipes(), ...suggestedRecipes()].find((r) => r.id === id)!;

describe('hard filters', () => {
  const allows = (id: string, settings = makeSettings(), members = [makeMember()]) =>
    passesHardFilters(byId(id), buildFilterContext(settings, members));

  it('lets everything through for an unrestricted household', () => {
    for (const recipe of [...libraryRecipes(), ...suggestedRecipes()]) {
      expect(checkHardFilters(recipe, buildFilterContext(makeSettings(), [makeMember()]))).toEqual([]);
    }
  });

  it('applies the diet', () => {
    const vegetarian = makeSettings({ diet: 'vegetarian' });
    expect(allows('chicken-rice', vegetarian)).toBe(false);
    expect(allows('salmon-potatoes', vegetarian)).toBe(false);
    expect(allows('veggie-traybake', vegetarian)).toBe(true);

    const vegan = makeSettings({ diet: 'vegan' });
    expect(allows('veggie-traybake', vegan)).toBe(false); // feta
    expect(allows('tofu-bowl', vegan)).toBe(true);

    const pescetarian = makeSettings({ diet: 'pescetarian' });
    expect(allows('salmon-potatoes', pescetarian)).toBe(true);
    expect(allows('beef-pasta', pescetarian)).toBe(false);
  });

  it('treats an allergy of a single member as binding for the whole table', () => {
    const members = [makeMember(), makeMember({ id: 'kid', allergies: ['gluten_free'] })];
    expect(allows('beef-pasta', makeSettings(), members)).toBe(false);
    expect(allows('chicken-rice', makeSettings(), members)).toBe(false); // soy sauce contains gluten
    expect(allows('salmon-potatoes', makeSettings(), members)).toBe(true);
  });

  it('applies restrictions', () => {
    expect(allows('pork-pan', makeSettings({ restrictions: ['no_pork'] }))).toBe(false);
    expect(allows('pork-pan', makeSettings({ restrictions: ['halal'] }))).toBe(false);
    expect(allows('beef-pasta', makeSettings({ restrictions: ['no_beef'] }))).toBe(false);
    // kosher: no mixing of meat and dairy
    expect(allows('pork-pan', makeSettings({ restrictions: ['kosher'] }))).toBe(false);
    expect(allows('chicken-rice', makeSettings({ restrictions: ['kosher'] }))).toBe(true);
  });

  it('respects dislikes of any member: ingredient, tag and free text', () => {
    expect(allows('mushroom-pasta', makeSettings(), [makeMember({ dislikes: ['ing:champignons'] })])).toBe(false);
    expect(allows('salmon-potatoes', makeSettings(), [makeMember({ dislikes: ['tag:fish'] })])).toBe(false);
    expect(allows('lentil-curry', makeSettings(), [makeMember({ dislikes: ['text:kokos'] })])).toBe(false);
    expect(allows('tofu-bowl', makeSettings(), [makeMember({ dislikes: ['ing:champignons'] })])).toBe(true);
  });

  it('drops recipes that need missing equipment and explains why in German', () => {
    const noOven = makeSettings({ equipment: ['stove'] });
    expect(allows('salmon-potatoes', noOven)).toBe(false);
    expect(checkHardFilters(byId('salmon-potatoes'), buildFilterContext(noOven, []))).toContain('benötigt Backofen');
  });

  it('enforces the carbohydrate limit for keto', () => {
    const keto = makeSettings({ diet: 'keto' });
    expect(allows('beef-pasta', keto)).toBe(false);
    const lowCarb = makeRecipe('steak-salad', [['rinderhueftsteak', 600, 'g'], ['rucola', 150, 'g'], ['olivenoel', 2, 'el']]);
    expect(passesHardFilters(lowCarb, buildFilterContext(keto, []))).toBe(true);
  });

  it('infers allergens for ingredients that are not in the catalog', () => {
    const recipe = makeRecipe('mystery', [['reis', 300, 'g']]);
    recipe.ingredients.push({
      ingredientId: null,
      name: 'geröstete erdnüsse',
      label: 'Geröstete Erdnüsse',
      baseQty: 0,
      grams: 0,
      tags: ['peanut'],
      role: 'other',
      optional: false,
      pantry: false,
      packageSize: 0,
      priceCents: 0,
      seasonMonths: [],
    });
    expect(passesHardFilters(recipe, buildFilterContext(makeSettings({ allergies: ['nut_allergy'] }), []))).toBe(false);
  });
});

describe('planWeek', () => {
  it('plans one dinner per cook day without repeating a dish', () => {
    const result = planWeek(makeRequest());
    expect(result.entries).toHaveLength(5);
    expect(result.entries.map((e) => weekdayIndex(e.date))).toEqual([0, 1, 2, 3, 4]);
    expect(result.entries.every((e) => e.slot === 'dinner')).toBe(true);
    expect(new Set(result.entries.map((e) => e.recipeId)).size).toBe(5);
    expect(result.entries.every((e) => e.reason.length > 5)).toBe(true);
  });

  it('is reproducible for the same seed', () => {
    const a = planWeek(makeRequest({ seed: 7 }));
    const b = planWeek(makeRequest({ seed: 7 }));
    expect(b.entries).toEqual(a.entries);
    expect(b.totalCostCents).toBe(a.totalCostCents);
  });

  it('does not depend on the order of the recipe list', () => {
    const request = makeRequest({ seed: 11 });
    const shuffled = { ...request, recipes: [...request.recipes].reverse() };
    expect(planWeek(shuffled).entries).toEqual(planWeek(request).entries);
  });

  it('never plans a dish that violates a hard filter', () => {
    const request = makeRequest({
      settings: makeSettings({ diet: 'vegetarian' }),
      members: [makeMember({ dislikes: ['ing:champignons'] })],
    });
    const filter = buildFilterContext(request.settings, request.members);
    for (const seed of [1, 2, 3, 4, 5]) {
      const result = planWeek({ ...request, seed });
      for (const entry of result.entries) {
        expect(passesHardFilters(request.recipes.find((r) => r.id === entry.recipeId)!, filter)).toBe(true);
      }
    }
  });

  it('keeps locked dishes where they are', () => {
    const locked = [{ date: '2026-12-09', slot: 'dinner' as const, recipeId: 'pork-pan', servings: 3 }];
    for (const seed of [1, 2, 3]) {
      const result = planWeek(makeRequest({ seed, locked }));
      const wednesday = result.entries.find((e) => e.date === '2026-12-09');
      expect(wednesday).toMatchObject({ recipeId: 'pork-pan', servings: 3, locked: true });
      expect(result.entries.filter((e) => e.recipeId === 'pork-pan')).toHaveLength(1);
      expect(result.entries).toHaveLength(5);
    }
  });

  it('mixes favourites and new suggestions according to the slider', () => {
    const count = (ratio: number) => {
      const request = makeRequest({ settings: makeSettings({ favoritesRatio: ratio }) });
      const result = planWeek(request);
      return result.entries.filter((e) => request.recipes.find((r) => r.id === e.recipeId)?.status === 'suggested').length;
    };
    expect(count(60)).toBe(2); // 40 % of 5 dinners
    expect(count(100)).toBe(0);
    expect(count(0)).toBe(5);
  });

  it('fills up with favourites and says so when there are no suggestions', () => {
    const result = planWeek(makeRequest({ recipes: libraryRecipes() }));
    expect(result.entries).toHaveLength(5);
    expect(result.notices.join(' ')).toContain('Neuvorschläge');
  });

  it('reports open meals when the pool is too small for the filters', () => {
    const result = planWeek(makeRequest({ recipes: libraryRecipes().slice(0, 3), settings: makeSettings({ favoritesRatio: 100 }) }));
    expect(result.entries).toHaveLength(3);
    expect(result.notices.join(' ')).toMatch(/nur 3 passende Rezepte/);
  });

  it('respects the maximum cooking time per day', () => {
    const request = makeRequest({ settings: makeSettings({ maxTimeWeekday: 25 }) });
    const result = planWeek(request);
    for (const entry of result.entries) {
      expect(request.recipes.find((r) => r.id === entry.recipeId)!.totalMin).toBeLessThanOrEqual(25);
    }
  });

  it('plans the configured meal slots and uses the household portions', () => {
    const request = makeRequest({
      settings: makeSettings({ cookDays: [0, 5], mealSlots: { '5': ['lunch', 'dinner'] } }),
      members: [makeMember(), makeMember({ id: 'kid', portionFactor: 0.5 })],
    });
    const result = planWeek(request);
    expect(result.entries.map((e) => `${weekdayIndex(e.date)}:${e.slot}`)).toEqual(['0:dinner', '5:lunch', '5:dinner']);
    expect(result.entries.every((e) => e.servings === 1.5)).toBe(true);
    expect(householdServings([])).toBe(2);
  });

  it('covers the next lunch with leftovers of a dish that keeps', () => {
    const request = makeRequest({
      settings: makeSettings({
        cookDays: [0, 1],
        mealSlots: { '1': ['lunch', 'dinner'] },
        leftoverLunch: true,
        favoritesRatio: 100,
      }),
    });
    const result = planWeek(request);
    const monday = result.entries.find((e) => e.date === '2026-12-07' && e.slot === 'dinner')!;
    const lunch = result.entries.find((e) => e.date === '2026-12-08' && e.slot === 'lunch')!;
    expect(request.recipes.find((r) => r.id === monday.recipeId)!.keepsDays).toBeGreaterThanOrEqual(2);
    expect(lunch.recipeId).toBe(monday.recipeId);
    expect(lunch.leftoverOf).toBe(entryKey(monday));
    expect(lunch.reason).toContain('Reste');
  });

  it('repairs an over-budget plan with cheaper dishes and flags what cannot be fixed', () => {
    const generous = planWeek(makeRequest({ settings: makeSettings({ weeklyBudgetCents: 50000 }) }));
    const tight = planWeek(makeRequest({ settings: makeSettings({ weeklyBudgetCents: Math.round(generous.totalCostCents * 0.8) }) }));
    expect(tight.totalCostCents).toBeLessThan(generous.totalCostCents);
    expect(tight.entries).toHaveLength(5);

    const impossible = planWeek(makeRequest({ settings: makeSettings({ weeklyBudgetCents: 500 }) }));
    expect(impossible.withinBudget).toBe(false);
    expect(impossible.notices.join(' ')).toContain('über eurem Budget');
  });

  it('avoids the same main ingredient on consecutive days when there is a choice', () => {
    const request = makeRequest({ settings: makeSettings({ favoritesRatio: 100 }) });
    const result = planWeek(request);
    const mains = result.entries.map((e) => request.recipes.find((r) => r.id === e.recipeId)!.ingredients[0]!.ingredientId);
    for (let i = 1; i < mains.length; i++) expect(mains[i]).not.toBe(mains[i - 1]);
  });

  it('explains why a dish was chosen', () => {
    const request = makeRequest();
    const result = planWeek(request);
    for (const entry of result.entries) {
      const recipe = request.recipes.find((r) => r.id === entry.recipeId)!;
      if (recipe.status === 'suggested') expect(entry.reason).toContain('Neu für euch');
      else if (recipe.favorite) expect(entry.reason).toContain('Euer Favorit');
      else expect(entry.reason).toContain('Aus eurer Sammlung');
    }
  });
});

describe('week cost', () => {
  it('pools shared ingredients into whole packages, so overlap is cheaper', () => {
    const a = makeRecipe('a', [['feta', 100, 'g'], ['paprika', 2, 'stk']]);
    const b = makeRecipe('b', [['feta', 100, 'g'], ['zucchini', 2, 'stk']]);
    const alone = (r: typeof a) => computeWeekCost([{ key: r.id, recipe: r, servings: 4 }]).totalCents;
    const together = computeWeekCost([
      { key: 'a', recipe: a, servings: 4 },
      { key: 'b', recipe: b, servings: 4 },
    ]);
    expect(together.totalCents).toBeLessThan(alone(a) + alone(b));
    expect([...together.perEntry.values()].reduce((x, y) => x + y, 0)).toBe(together.totalCents);
  });

  it('scales with servings and ignores pantry basics', () => {
    const recipe = makeRecipe('r', [['haehnchenbrust', 400, 'g'], ['salz', 1, 'tl'], ['olivenoel', 2, 'el']]);
    const four = computeWeekCost([{ key: 'r', recipe, servings: 4 }]).totalCents;
    const eight = computeWeekCost([{ key: 'r', recipe, servings: 8 }]).totalCents;
    const chickenOnly = computeWeekCost([{ key: 'r', recipe: makeRecipe('c', [['haehnchenbrust', 400, 'g']]), servings: 4 }]).totalCents;
    expect(four).toBe(chickenOnly);
    expect(eight).toBe(four * 2);
  });
});

describe('suggestAlternatives', () => {
  it('offers three unused dishes with at least one favourite and one new suggestion', () => {
    const request = makeRequest();
    const plan = planWeek(request);
    const target = plan.entries[0]!;
    const alternatives = suggestAlternatives(request, plan.entries, entryKey(target));
    expect(alternatives).toHaveLength(3);
    const used = new Set(plan.entries.map((e) => e.recipeId));
    const statuses = alternatives.map((a) => request.recipes.find((r) => r.id === a.recipeId)!.status);
    expect(alternatives.every((a) => !used.has(a.recipeId))).toBe(true);
    expect(statuses).toContain('library');
    expect(statuses).toContain('suggested');
    expect(alternatives.every((a) => a.reason.length > 0 && a.costCents > 0)).toBe(true);
  });

  it('puts dishes matching a free-text wish first and honours "ohne"', () => {
    const request = makeRequest({ settings: makeSettings({ favoritesRatio: 100 }) });
    const plan = planWeek({ ...request, recipes: request.recipes.filter((r) => r.id !== 'salmon-potatoes') });
    const alternatives = suggestAlternatives(request, plan.entries, entryKey(plan.entries[0]!), { wish: 'lieber was mit Lachs' });
    expect(alternatives[0]?.recipeId).toBe('salmon-potatoes');
    expect(parseWish('lieber was mit Lachs, ohne Reis')).toEqual({ want: ['lachs'], avoid: ['reis'] });
  });

  it('only offers dishes that pass the hard filters', () => {
    const request = makeRequest({ settings: makeSettings({ diet: 'vegan' }) });
    const plan = planWeek(request);
    const filter = buildFilterContext(request.settings, request.members);
    for (const alt of suggestAlternatives(request, plan.entries, entryKey(plan.entries[0]!))) {
      expect(passesHardFilters(request.recipes.find((r) => r.id === alt.recipeId)!, filter)).toBe(true);
    }
  });
});

describe('prep session', () => {
  it('batches shared bases, bundles the chopping and cooks ahead what keeps', () => {
    const toPrep = (id: string, date: string) => {
      const r = byId(id);
      return {
        id: r.id,
        title: r.title,
        date,
        servings: 4,
        recipeServings: r.servings,
        keepsDays: r.keepsDays,
        mealPrepFriendly: r.mealPrepFriendly,
        totalMin: r.totalMin,
        ingredients: r.ingredients.map((i) => ({
          ingredientId: i.ingredientId,
          name: i.name,
          baseQty: i.baseQty,
          baseUnit: 'g' as const,
          role: i.role,
          pantry: i.pantry,
        })),
      };
    };
    const session = buildPrepSession(
      [toPrep('chicken-rice', '2026-12-07'), toPrep('lentil-curry', '2026-12-08'), toPrep('mushroom-pasta', '2026-12-11')],
      '2026-12-07',
    );
    expect(session.prepDate).toBe('2026-12-06');
    const kinds = session.tasks.map((t) => t.kind);
    expect(kinds).toContain('batch'); // rice for two dishes
    expect(kinds).toContain('chop');
    expect(kinds[kinds.length - 1]).toBe('store');
    expect(session.tasks.find((t) => t.kind === 'batch')?.recipeTitles).toEqual(['chicken-rice', 'lentil-curry']);
    // The pasta on Friday does not keep long enough to be cooked on Sunday.
    expect(session.recipes.map((r) => r.id)).toEqual(['chicken-rice', 'lentil-curry']);
    expect(session.totalMinutes).toBeGreaterThan(0);
  });

  it('is empty when nothing is planned', () => {
    expect(buildPrepSession([], '2026-12-07').tasks).toEqual([]);
  });
});
