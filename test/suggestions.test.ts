import { describe, expect, it } from 'vitest';
import { CATALOG } from '../seed/catalog';
import { buildFilterContext, passesHardFilters, toPlannerRecipe, NO_SIGNALS } from '../src/planner';
import type { RecipeInput, TasteProfile } from '../src/shared/schemas';
import {
  buildSuggestionPrompt,
  deriveTasteProfile,
  describeTaste,
  generateSuggestions,
  validateSuggestion,
  type LlmClient,
  type SuggestionContext,
} from '../src/suggestions';
import { catalogIndex, deps, libraryRecipes, makeMember, makeRecipe, makeSettings } from './fixtures';

function makeContext(overrides: Partial<SuggestionContext> = {}): SuggestionContext {
  return {
    settings: { ...makeSettings(), inspiredBy: { sources: [], recipeIds: [] }, mainStore: 'rewe' },
    members: [makeMember(), makeMember({ id: 'm2', name: 'Kim' })],
    catalog: CATALOG,
    index: catalogIndex,
    deps,
    taste: null,
    freeTextLikes: '',
    examples: [{ id: 'fav-1', title: 'Hähnchen-Reis-Pfanne', source: 'kptncook', totalMin: 30, ingredients: ['hähnchenbrust', 'reis', 'brokkoli'] }],
    plannedTitles: [],
    existingTitles: [],
    month: 12,
    count: 3,
    maxTimeMin: null,
    budgetPerServingCents: null,
    seed: 1,
    ...overrides,
  };
}

const recipeJson = (title: string, proteinId: string, extra: object = {}) => ({
  title,
  description: 'Schnell und lecker.',
  servings: 4,
  prepMin: 10,
  cookMin: 20,
  cuisine: 'asian',
  tags: ['Schnell'],
  equipment: ['stove'],
  mealPrepFriendly: true,
  keepsDays: 3,
  kidFriendly: true,
  // The model's nutrition claims must be ignored.
  kcal: 1,
  ingredients: [
    { ingredientId: proteinId, name: 'Protein', qty: 500, unit: 'g' },
    { ingredientId: 'reis', name: 'Reis', qty: 300, unit: 'g' },
    { ingredientId: 'brokkoli', name: 'Brokkoli', qty: 400, unit: 'g' },
    { ingredientId: 'sojasauce', name: 'Sojasauce', qty: 3, unit: 'EL' },
  ],
  steps: ['Reis kochen.', 'Alles 10 Minuten braten.', 'Servieren.'],
  inspiredBy: ['Hähnchen-Reis-Pfanne'],
  ...extra,
});

function fakeLlm(answers: (string | Error)[]): LlmClient & { prompts: string[] } {
  const prompts: string[] = [];
  return {
    name: 'fake',
    prompts,
    async complete({ prompt }) {
      prompts.push(prompt);
      const answer = answers[prompts.length - 1];
      if (answer === undefined) throw new Error('no more answers');
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}

const toInput = (json: ReturnType<typeof recipeJson>): RecipeInput => ({
  title: json.title,
  description: json.description,
  source: 'generated',
  sourceRef: null,
  sourceUrl: null,
  imageKey: null,
  servings: 4,
  prepMin: 10,
  cookMin: 20,
  kcal: 1,
  proteinG: null,
  carbsG: null,
  fatG: null,
  mealPrepFriendly: true,
  keepsDays: 3,
  kidFriendly: true,
  favorite: false,
  equipment: ['stove'],
  cuisine: 'asian',
  tags: [],
  ingredients: json.ingredients.map((i) => ({
    ingredientId: i.ingredientId,
    rawText: i.name,
    qty: i.qty,
    unit: i.unit === 'EL' ? 'el' : 'g',
    note: null,
    optional: false,
  })),
  steps: json.steps.map((text) => ({ text, timerSec: null })),
});

describe('validateSuggestion', () => {
  it('accepts a valid dish and recalculates nutrition and price from the catalog', () => {
    const result = validateSuggestion(toInput(recipeJson('Hähnchen-Brokkoli-Reis', 'haehnchenbrust')), makeContext());
    expect(result.reasons).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.recipe.kcal).toBeGreaterThan(300); // not the model's "1"
    expect(result.recipe.proteinG).toBeGreaterThan(25);
    expect(result.costPerServingCents).toBeGreaterThan(50);
    expect(result.recipe.source).toBe('generated');
  });

  it('rejects dishes that break a hard constraint', () => {
    const vegetarian = makeContext({ settings: { ...makeContext().settings, diet: 'vegetarian' } });
    const result = validateSuggestion(toInput(recipeJson('Hähnchen-Brokkoli-Reis', 'haehnchenbrust')), vegetarian);
    expect(result.ok).toBe(false);
    expect(result.reasons.join(' ')).toMatch(/Fleisch|Geflügel/);

    const allergic = makeContext({ members: [makeMember({ allergies: ['gluten_free'] })] });
    expect(validateSuggestion(toInput(recipeJson('Tofu-Reis', 'tofu')), allergic).ok).toBe(false); // soy sauce
  });

  it('rejects ingredients outside the catalog, missing amounts, duplicates and overlong dishes', () => {
    const base = toInput(recipeJson('Hähnchen-Brokkoli-Reis', 'haehnchenbrust'));
    const unknown = { ...base, ingredients: [...base.ingredients, { ...base.ingredients[0]!, ingredientId: null, rawText: 'Einhornstaub' }] };
    expect(validateSuggestion(unknown, makeContext()).reasons.join(' ')).toContain('Einhornstaub');

    const noQty = { ...base, ingredients: base.ingredients.map((i, n) => (n === 0 ? { ...i, qty: null } : i)) };
    expect(validateSuggestion(noQty, makeContext()).ok).toBe(false);

    expect(validateSuggestion(base, makeContext({ existingTitles: ['hähnchen brokkoli reis'] })).reasons).toContain('Gericht existiert bereits');
    expect(validateSuggestion(base, makeContext({ maxTimeMin: 20 })).ok).toBe(false);
    expect(validateSuggestion({ ...base, equipment: ['airfryer'] }, makeContext()).reasons).toContain('benötigt Airfryer');
  });

  it('rejects implausible portions', () => {
    const base = toInput(recipeJson('Riesenportion', 'haehnchenbrust'));
    const huge = { ...base, ingredients: base.ingredients.map((i) => ({ ...i, qty: (i.qty ?? 1) * 20 })) };
    expect(validateSuggestion(huge, makeContext()).reasons.join(' ')).toContain('unplausible Portion');
  });
});

describe('generateSuggestions', () => {
  it('stores validated LLM dishes with their inspiration', async () => {
    const llm = fakeLlm([
      JSON.stringify({
        recipes: [recipeJson('Hähnchen-Brokkoli-Reis', 'haehnchenbrust'), recipeJson('Puten-Brokkoli-Reis', 'putenbrust'), recipeJson('Tofu-Brokkoli-Reis', 'tofu')],
      }),
    ]);
    const result = await generateSuggestions(makeContext(), llm);
    expect(result.suggestions.map((s) => s.recipe.title)).toEqual(['Hähnchen-Brokkoli-Reis', 'Puten-Brokkoli-Reis', 'Tofu-Brokkoli-Reis']);
    expect(result.usedFallback).toBe(false);
    expect(result.suggestions[0]?.inspiredByRecipeIds).toEqual(['fav-1']);
    expect(result.suggestions[0]?.meta.provider).toBe('fake');
    expect(llm.prompts).toHaveLength(1);
  });

  it('never trusts the model: a violating dish is discarded and regenerated with the reason', async () => {
    const vegetarian = makeContext({ count: 1, settings: { ...makeContext().settings, diet: 'vegetarian' } });
    const llm = fakeLlm([
      '```json\n' + JSON.stringify({ recipes: [recipeJson('Hähnchen-Brokkoli-Reis', 'haehnchenbrust')] }) + '\n```',
      JSON.stringify({ recipes: [recipeJson('Tofu-Brokkoli-Reis', 'tofu')] }),
    ]);
    const result = await generateSuggestions(vegetarian, llm);
    expect(result.suggestions.map((s) => s.recipe.title)).toEqual(['Tofu-Brokkoli-Reis']);
    expect(result.suggestions[0]?.meta.attempt).toBe(2);
    expect(result.rejected[0]?.title).toBe('Hähnchen-Brokkoli-Reis');
    expect(llm.prompts[1]).toContain('ABGELEHNT');
    expect(llm.prompts[1]).toContain('Hähnchen-Brokkoli-Reis');
  });

  it('gives up on the model after two attempts and falls back to the built-in generator', async () => {
    const llm = fakeLlm(['das ist kein json', new Error('boom')]);
    const result = await generateSuggestions(makeContext({ count: 2 }), llm);
    expect(llm.prompts).toHaveLength(2);
    expect(result.usedFallback).toBe(true);
    expect(result.suggestions).toHaveLength(2);
    expect(result.suggestions.every((s) => s.meta.provider === 'builtin')).toBe(true);
  });

  it('works without any LLM and still respects every hard filter', async () => {
    const ctx = makeContext({
      count: 6,
      settings: { ...makeContext().settings, diet: 'vegetarian', equipment: ['stove'], kidFriendly: true },
      members: [makeMember({ allergies: ['dairy_free'], dislikes: ['ing:tofu', 'tag:spicy'] })],
      maxTimeMin: 35,
    });
    const result = await generateSuggestions(ctx, null);
    expect(result.suggestions.length).toBeGreaterThanOrEqual(4);
    const filter = buildFilterContext(ctx.settings, ctx.members);
    const titles = new Set<string>();
    for (const { recipe } of result.suggestions) {
      titles.add(recipe.title);
      expect(recipe.prepMin + recipe.cookMin).toBeLessThanOrEqual(35);
      expect(recipe.equipment).toEqual(['stove']);
      expect(recipe.ingredients.every((i) => i.ingredientId && i.ingredientId !== 'tofu')).toBe(true);
      const planner = toPlannerRecipe(
        { id: 'x', title: recipe.title, source: 'generated', status: 'suggested', favorite: false, servings: recipe.servings, prepMin: recipe.prepMin, cookMin: recipe.cookMin, kcal: null, proteinG: null, carbsG: null, fatG: null, mealPrepFriendly: recipe.mealPrepFriendly, keepsDays: recipe.keepsDays, kidFriendly: recipe.kidFriendly, equipment: recipe.equipment, tags: recipe.tags, cuisine: recipe.cuisine, ingredients: recipe.ingredients },
        NO_SIGNALS,
        deps,
      );
      expect(passesHardFilters(planner, filter)).toBe(true);
      expect(recipe.kcal).toBeGreaterThan(150);
    }
    expect(titles.size).toBe(result.suggestions.length);
  });

  it('is deterministic for a seed and does not repeat existing dishes', async () => {
    const a = await generateSuggestions(makeContext({ seed: 5 }), null, 0);
    const b = await generateSuggestions(makeContext({ seed: 5 }), null, 0);
    expect(b.suggestions.map((s) => s.recipe.title)).toEqual(a.suggestions.map((s) => s.recipe.title));
    const again = await generateSuggestions(makeContext({ seed: 5, existingTitles: a.suggestions.map((s) => s.recipe.title) }), null, 0);
    for (const s of again.suggestions) expect(a.suggestions.map((x) => x.recipe.title)).not.toContain(s.recipe.title);
  });
});

describe('suggestion prompt', () => {
  it('contains the hard constraints, the taste, the examples and the catalog ids', () => {
    const taste: TasteProfile = {
      entries: [{ kind: 'ingredient', key: 'lachsfilet', label: 'Lachsfilet', weight: 1, pinned: false, removed: false }],
      typicalTimeMin: 25,
      macroSplit: null,
    };
    const { prompt, system } = buildSuggestionPrompt(
      makeContext({
        taste,
        freeTextLikes: 'cremige Saucen',
        wish: 'etwas mit Lachs',
        plannedTitles: ['Chili con Carne'],
        members: [makeMember({ allergies: ['nut_allergy'], dislikes: ['ing:koriander'] })],
        settings: { ...makeContext().settings, diet: 'pescetarian', goals: ['more_protein'] },
      }),
    );
    expect(system).toContain('JSON');
    for (const part of ['Pescetarisch', 'Nussallergie', 'Koriander', 'Mehr Protein', 'Lachsfilet', 'cremige Saucen', 'etwas mit Lachs', 'Chili con Carne', 'Hähnchen-Reis-Pfanne', 'haehnchenbrust=', 'Dezember']) {
      expect(prompt).toContain(part);
    }
  });
});

describe('taste profile', () => {
  it('learns from favourites, ratings and swaps', () => {
    const recipes = libraryRecipes().map((r) =>
      r.id === 'salmon-potatoes'
        ? { ...r, rating: 1, cookedCount: 3 }
        : r.id === 'mushroom-pasta'
          ? { ...r, rating: -1, swappedAwayCount: 3 }
          : r,
    );
    const profile = deriveTasteProfile(recipes, null);
    const weight = (kind: string, key: string) => profile.entries.find((e) => e.kind === kind && e.key === key)?.weight;
    expect(weight('ingredient', 'lachsfilet')).toBeGreaterThan(0.5);
    expect(weight('ingredient', 'haehnchenbrust')).toBeGreaterThan(0); // favourite
    expect(weight('ingredient', 'champignons')).toBeLessThan(0);
    expect(profile.typicalTimeMin).toBeGreaterThan(0);
    expect(profile.macroSplit).not.toBeNull();
    expect(describeTaste(profile, 'Ofengerichte')).toContain('Ofengerichte');
  });

  it('treats archived, unused suggestions as negative signals', () => {
    const unused = { ...makeRecipe('unused', [['aubergine', 400, 'g'], ['reis', 300, 'g']], { status: 'suggested' }), archivedUnused: true };
    const profile = deriveTasteProfile([unused], null);
    expect(profile.entries.find((e) => e.key === 'aubergine')?.weight).toBeLessThan(0);
  });

  it('keeps what the household pinned and never re-adds what it removed', () => {
    const first = deriveTasteProfile(libraryRecipes(), null);
    const chicken = first.entries.find((e) => e.key === 'haehnchenbrust')!;
    const edited: TasteProfile = {
      ...first,
      entries: [
        ...first.entries.filter((e) => e !== chicken && e.key !== 'feta'),
        { ...chicken, weight: -0.8, pinned: true },
        { kind: 'ingredient', key: 'feta', label: 'Feta', weight: 0.4, pinned: false, removed: true },
        { kind: 'note', key: 'sonntags aufwendiger', label: 'Sonntags aufwendiger', weight: 1, pinned: true, removed: false },
      ],
    };
    const next = deriveTasteProfile(libraryRecipes(), edited);
    expect(next.entries.find((e) => e.key === 'haehnchenbrust')).toMatchObject({ weight: -0.8, pinned: true });
    expect(next.entries.filter((e) => e.key === 'feta')).toEqual([expect.objectContaining({ removed: true })]);
    expect(next.entries.some((e) => e.kind === 'note')).toBe(true);
  });
});
