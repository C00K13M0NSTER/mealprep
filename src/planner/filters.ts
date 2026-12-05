import {
  COMMON_DISLIKES,
  EQUIPMENT,
  labelOf,
  type AllergyKey,
  type DietKey,
  type EquipmentKey,
  type IngredientTag,
  type RestrictionKey,
} from '../shared/domain';
import type { PlannerIngredient, PlannerMember, PlannerRecipe, PlannerSettings } from './types';

const DIET_FORBIDDEN: Record<DietKey, IngredientTag[]> = {
  omnivore: [],
  pescetarian: ['meat'],
  vegetarian: ['meat', 'fish', 'seafood'],
  vegan: ['meat', 'fish', 'seafood', 'dairy', 'egg', 'animal'],
  keto: [],
};

const RESTRICTION_FORBIDDEN: Record<RestrictionKey, IngredientTag[]> = {
  low_fodmap: ['high_fodmap'],
  halal: ['pork', 'alcohol'],
  kosher: ['pork', 'seafood'],
  no_pork: ['pork'],
  no_beef: ['beef'],
  no_lamb: ['lamb'],
  no_seed_oils: ['seed_oil'],
};

const ALLERGY_FORBIDDEN: Record<AllergyKey, IngredientTag[]> = {
  gluten_free: ['gluten'],
  dairy_free: ['dairy'],
  nut_allergy: ['nuts', 'peanut'],
  no_seafood: ['seafood'],
  no_fish: ['fish'],
};

const TAG_LABEL: Record<IngredientTag, string> = {
  meat: 'Fleisch',
  poultry: 'Geflügel',
  pork: 'Schweinefleisch',
  beef: 'Rindfleisch',
  lamb: 'Lamm',
  fish: 'Fisch',
  seafood: 'Meeresfrüchte',
  dairy: 'Milchprodukte',
  egg: 'Ei',
  animal: 'tierische Produkte',
  gluten: 'Gluten',
  nuts: 'Nüsse',
  peanut: 'Erdnüsse',
  soy: 'Soja',
  seed_oil: 'Saatenöl',
  high_fodmap: 'FODMAP-reiche Zutaten',
  alcohol: 'Alkohol',
  added_sugar: 'Zucker',
  whole_grain: 'Vollkorn',
  legume: 'Hülsenfrüchte',
  anti_inflammatory: 'entzündungshemmende Zutaten',
  spicy: 'Schärfe',
};

/** Maximum carbohydrates per serving that still counts as keto. */
export const KETO_MAX_CARBS_G = 25;

export interface FilterContext {
  forbiddenTags: Set<IngredientTag>;
  /** Catalog ids nobody at the table wants. */
  dislikedIngredientIds: Set<string>;
  /** Lowercase terms matched against ingredient names. */
  dislikedTerms: string[];
  equipment: Set<EquipmentKey>;
  keto: boolean;
  kosher: boolean;
}

/** Collects the constraints of the household and of every member eating along. */
export function buildFilterContext(settings: PlannerSettings, members: readonly PlannerMember[]): FilterContext {
  const forbiddenTags = new Set<IngredientTag>(DIET_FORBIDDEN[settings.diet]);
  for (const r of settings.restrictions) for (const t of RESTRICTION_FORBIDDEN[r]) forbiddenTags.add(t);
  const allergies = new Set<AllergyKey>(settings.allergies);
  for (const m of members) for (const a of m.allergies) allergies.add(a);
  for (const a of allergies) for (const t of ALLERGY_FORBIDDEN[a]) forbiddenTags.add(t);

  const dislikedIngredientIds = new Set<string>();
  const dislikedTerms = new Set<string>();
  for (const member of members) {
    for (const key of member.dislikes) {
      const common = COMMON_DISLIKES.find((d) => d.key === key);
      if (common) for (const term of common.terms) dislikedTerms.add(term.toLowerCase());
      const [kind, ...rest] = key.split(':');
      const value = rest.join(':').trim().toLowerCase();
      if (!value) continue;
      if (kind === 'tag') forbiddenTags.add(value as IngredientTag);
      else if (kind === 'ing') dislikedIngredientIds.add(value);
      else if (kind === 'text') dislikedTerms.add(value);
    }
  }

  return {
    forbiddenTags,
    dislikedIngredientIds,
    dislikedTerms: [...dislikedTerms],
    equipment: new Set(settings.equipment),
    keto: settings.diet === 'keto',
    kosher: settings.restrictions.includes('kosher'),
  };
}

function ingredientViolation(ing: PlannerIngredient, ctx: FilterContext): string | null {
  for (const tag of ing.tags) {
    if (ctx.forbiddenTags.has(tag)) return `enthält ${TAG_LABEL[tag] ?? tag} (${ing.name})`;
  }
  if (ing.ingredientId && ctx.dislikedIngredientIds.has(ing.ingredientId)) return `enthält ${ing.name}`;
  for (const term of ctx.dislikedTerms) {
    if (ing.name.includes(term)) return `enthält ${ing.name}`;
  }
  return null;
}

/**
 * Deterministic hard filters (CLAUDE.md §7.1). Returns German reasons why the recipe
 * must not be planned; an empty array means it is allowed.
 */
export function checkHardFilters(recipe: PlannerRecipe, ctx: FilterContext): string[] {
  const reasons: string[] = [];
  for (const ing of recipe.ingredients) {
    const violation = ingredientViolation(ing, ctx);
    if (violation && !reasons.includes(violation)) reasons.push(violation);
  }
  if (ctx.kosher) {
    const hasMeat = recipe.ingredients.some((i) => i.tags.includes('meat'));
    const hasDairy = recipe.ingredients.some((i) => i.tags.includes('dairy'));
    if (hasMeat && hasDairy) reasons.push('kombiniert Fleisch und Milchprodukte');
  }
  if (ctx.keto && recipe.carbsG !== null && recipe.carbsG > KETO_MAX_CARBS_G) {
    reasons.push(`zu viele Kohlenhydrate für Keto (${Math.round(recipe.carbsG)} g pro Portion)`);
  }
  for (const device of recipe.equipment) {
    if (!ctx.equipment.has(device)) reasons.push(`benötigt ${labelOf(EQUIPMENT, device)}`);
  }
  return reasons;
}

export function passesHardFilters(recipe: PlannerRecipe, ctx: FilterContext): boolean {
  return checkHardFilters(recipe, ctx).length === 0;
}

/** Maximum total time for a weekday index (0 = Monday), null = unlimited. */
export function maxTimeForDay(settings: PlannerSettings, dayIndex: number): number | null {
  return dayIndex >= 5 ? settings.maxTimeWeekend : settings.maxTimeWeekday;
}

export const BREAKFAST_TAG = 'Frühstück';

/** Breakfast recipes are only planned for breakfast, everything else for lunch and dinner. */
export function fitsSlot(recipe: PlannerRecipe, slot: string): boolean {
  const isBreakfast = recipe.tags.includes(BREAKFAST_TAG);
  return slot === 'breakfast' ? isBreakfast : !isBreakfast;
}
