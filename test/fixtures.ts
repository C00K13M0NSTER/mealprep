import { CATALOG } from '../seed/catalog';
import {
  NO_SIGNALS,
  toPlannerRecipe,
  type BuildDeps,
  type PlannerMember,
  type PlannerRecipe,
  type PlannerSettings,
  type PlanRequest,
  type RecipeSignals,
} from '../src/planner';
import type { EquipmentKey, UnitKey } from '../src/shared/domain';
import { buildCatalogIndex } from '../src/shared/ingredients';
import { DEFAULT_PLANNER_WEIGHTS } from '../src/shared/schemas';

export const catalogIndex = buildCatalogIndex(CATALOG);

export const deps: BuildDeps = {
  catalog: catalogIndex.byId,
  prices: new Map(CATALOG.map((c) => [c.id, { packageSize: c.packageSize, priceCents: c.priceCents }])),
  pantry: new Set(CATALOG.filter((c) => c.pantryDefault).map((c) => c.id)),
};

type Ing = [ingredientId: string, qty: number, unit: UnitKey];

export interface RecipeOptions {
  status?: 'library' | 'suggested';
  favorite?: boolean;
  prepMin?: number;
  cookMin?: number;
  equipment?: EquipmentKey[];
  tags?: string[];
  cuisine?: string | null;
  keepsDays?: number;
  mealPrepFriendly?: boolean;
  kidFriendly?: boolean;
  servings?: number;
  signals?: Partial<RecipeSignals>;
}

/** Builds a planner recipe from catalog ingredients, exactly as the worker does for stored recipes. */
export function makeRecipe(id: string, ingredients: Ing[], options: RecipeOptions = {}): PlannerRecipe {
  for (const [ingredientId] of ingredients) {
    if (!catalogIndex.byId.has(ingredientId)) throw new Error(`Unknown catalog id in test fixture: ${ingredientId}`);
  }
  return toPlannerRecipe(
    {
      id,
      title: id,
      source: options.status === 'suggested' ? 'generated' : 'own',
      status: options.status ?? 'library',
      favorite: options.favorite ?? false,
      servings: options.servings ?? 4,
      prepMin: options.prepMin ?? 10,
      cookMin: options.cookMin ?? 20,
      kcal: null,
      proteinG: null,
      carbsG: null,
      fatG: null,
      mealPrepFriendly: options.mealPrepFriendly ?? false,
      keepsDays: options.keepsDays ?? 1,
      kidFriendly: options.kidFriendly ?? true,
      equipment: options.equipment ?? ['stove'],
      tags: options.tags ?? [],
      cuisine: options.cuisine ?? null,
      ingredients: ingredients.map(([ingredientId, qty, unit]) => ({
        ingredientId,
        rawText: catalogIndex.byId.get(ingredientId)?.name ?? ingredientId,
        qty,
        unit,
        optional: false,
      })),
    },
    { ...NO_SIGNALS, ...options.signals },
    deps,
  );
}

export function makeSettings(overrides: Partial<PlannerSettings> = {}): PlannerSettings {
  return {
    diet: 'omnivore',
    restrictions: [],
    allergies: [],
    goals: [],
    cookDays: [0, 1, 2, 3, 4],
    mealSlots: {},
    equipment: ['stove', 'oven'],
    sourceWeights: {},
    favoritesRatio: 60,
    kidFriendly: false,
    plannerWeights: DEFAULT_PLANNER_WEIGHTS,
    maxTimeWeekday: null,
    maxTimeWeekend: null,
    leftoverLunch: false,
    macroTargets: null,
    weeklyBudgetCents: 20000,
    ...overrides,
  };
}

export function makeMember(overrides: Partial<PlannerMember> = {}): PlannerMember {
  return { id: 'm1', name: 'Alex', portionFactor: 1, dislikes: [], allergies: [], ...overrides };
}

/** A varied library: poultry, beef, pork, fish, vegetarian and vegan dishes. */
export function libraryRecipes(): PlannerRecipe[] {
  return [
    makeRecipe('chicken-rice', [['haehnchenbrust', 500, 'g'], ['reis', 300, 'g'], ['brokkoli', 400, 'g'], ['sojasauce', 3, 'el']], { favorite: true, cuisine: 'asian', keepsDays: 3, mealPrepFriendly: true }),
    makeRecipe('beef-pasta', [['rinderhackfleisch', 500, 'g'], ['nudeln', 400, 'g'], ['passierte_tomaten', 500, 'g'], ['zwiebel', 1, 'stk']], { cuisine: 'italian', keepsDays: 3, mealPrepFriendly: true }),
    makeRecipe('salmon-potatoes', [['lachsfilet', 500, 'g'], ['kartoffeln', 800, 'g'], ['brokkoli', 400, 'g'], ['zitrone', 1, 'stk']], { equipment: ['oven'], cuisine: 'german', prepMin: 15, cookMin: 30 }),
    makeRecipe('lentil-curry', [['linsen_rot', 250, 'g'], ['kokosmilch', 400, 'ml'], ['karotten', 300, 'g'], ['reis', 300, 'g'], ['currypulver', 2, 'el']], { cuisine: 'indian', keepsDays: 4, mealPrepFriendly: true }),
    makeRecipe('veggie-traybake', [['kartoffeln', 800, 'g'], ['paprika', 2, 'stk'], ['zucchini', 2, 'stk'], ['feta', 200, 'g'], ['olivenoel', 3, 'el']], { equipment: ['oven'], cuisine: 'mediterranean', favorite: true }),
    makeRecipe('mushroom-pasta', [['nudeln', 400, 'g'], ['champignons', 400, 'g'], ['sahne', 200, 'ml'], ['parmesan', 60, 'g']], { cuisine: 'italian', prepMin: 5, cookMin: 15 }),
    makeRecipe('pork-pan', [['schweinefilet', 500, 'g'], ['paprika', 2, 'stk'], ['reis', 300, 'g'], ['sahne', 200, 'ml']], { cuisine: 'german' }),
    makeRecipe('tofu-bowl', [['tofu', 400, 'g'], ['reis', 300, 'g'], ['karotten', 300, 'g'], ['sojasauce', 3, 'el'], ['sesam', 1, 'el']], { cuisine: 'asian', prepMin: 10, cookMin: 15 }),
    makeRecipe('chickpea-stew', [['kichererbsen', 2, 'dose'], ['gehackte_tomaten', 2, 'dose'], ['spinat', 300, 'g'], ['zwiebel', 1, 'stk']], { cuisine: 'oriental', keepsDays: 4, mealPrepFriendly: true }),
    makeRecipe('turkey-wraps', [['putenbrust', 400, 'g'], ['tortilla_wraps', 8, 'stk'], ['paprika', 2, 'stk'], ['mais', 1, 'dose']], { cuisine: 'mexican', prepMin: 10, cookMin: 10 }),
  ];
}

export function suggestedRecipes(): PlannerRecipe[] {
  return [
    makeRecipe('new-chicken-curry', [['haehnchenbrust', 500, 'g'], ['kokosmilch', 400, 'ml'], ['reis', 300, 'g'], ['paprika', 2, 'stk']], { status: 'suggested', cuisine: 'indian', keepsDays: 3 }),
    makeRecipe('new-cod-tray', [['kabeljaufilet', 500, 'g'], ['kartoffeln', 800, 'g'], ['zucchini', 2, 'stk']], { status: 'suggested', equipment: ['oven'], cuisine: 'mediterranean' }),
    makeRecipe('new-halloumi-couscous', [['halloumi', 400, 'g'], ['couscous', 300, 'g'], ['zucchini', 2, 'stk'], ['kirschtomaten', 250, 'g']], { status: 'suggested', cuisine: 'oriental' }),
    makeRecipe('new-gnocchi-spinach', [['gnocchi', 800, 'g'], ['spinat', 300, 'g'], ['sahne', 200, 'ml']], { status: 'suggested', cuisine: 'italian', prepMin: 5, cookMin: 10 }),
    makeRecipe('new-quinoa-bowl', [['quinoa', 250, 'g'], ['kichererbsen', 1, 'dose'], ['karotten', 300, 'g'], ['avocado', 2, 'stk']], { status: 'suggested', cuisine: 'other' }),
  ];
}

export function makeRequest(overrides: Partial<PlanRequest> = {}): PlanRequest {
  return {
    weekStart: '2026-12-07',
    seed: 42,
    settings: makeSettings(),
    members: [makeMember(), makeMember({ id: 'm2', name: 'Kim' })],
    recipes: [...libraryRecipes(), ...suggestedRecipes()],
    locked: [],
    taste: null,
    ...overrides,
  };
}
