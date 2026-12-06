/**
 * Domain vocabulary shared by worker, planner, suggestions and web.
 * Keys are stable English identifiers, labels are German UI texts.
 */

export const STORES = [
  { key: 'edeka', label: 'EDEKA', priceFactor: 1.08 },
  { key: 'rewe', label: 'REWE', priceFactor: 1.05 },
  { key: 'lidl', label: 'Lidl', priceFactor: 0.93 },
  { key: 'kaufland', label: 'Kaufland', priceFactor: 0.97 },
  { key: 'aldi_sued', label: 'ALDI Süd', priceFactor: 0.92 },
  { key: 'aldi_nord', label: 'ALDI Nord', priceFactor: 0.92 },
  { key: 'netto', label: 'Netto', priceFactor: 0.94 },
  { key: 'penny', label: 'Penny', priceFactor: 0.94 },
  { key: 'norma', label: 'Norma', priceFactor: 0.93 },
  { key: 'globus', label: 'Globus', priceFactor: 1.02 },
] as const;
export type StoreKey = (typeof STORES)[number]['key'];
export const STORE_KEYS = STORES.map((s) => s.key) as [StoreKey, ...StoreKey[]];

export const DIETS = [
  { key: 'omnivore', label: 'Ich esse alles', icon: 'utensils' },
  { key: 'pescetarian', label: 'Pescetarisch', icon: 'fish' },
  { key: 'vegetarian', label: 'Vegetarisch', icon: 'carrot' },
  { key: 'vegan', label: 'Vegan', icon: 'leaf' },
  { key: 'keto', label: 'Keto', icon: 'avocado' },
] as const;
export type DietKey = (typeof DIETS)[number]['key'];
export const DIET_KEYS = DIETS.map((d) => d.key) as [DietKey, ...DietKey[]];

export const RESTRICTIONS = [
  { key: 'low_fodmap', label: 'Low FODMAP', icon: 'cucumber' },
  { key: 'halal', label: 'Halal', icon: 'moon' },
  { key: 'kosher', label: 'Koscher', icon: 'hexagram' },
  { key: 'no_pork', label: 'Ohne Schwein', icon: 'pig' },
  { key: 'no_beef', label: 'Ohne Rind', icon: 'cow' },
  { key: 'no_lamb', label: 'Ohne Lamm', icon: 'sheep' },
  { key: 'no_seed_oils', label: 'Ohne Saatenöle', icon: 'bottle' },
] as const;
export type RestrictionKey = (typeof RESTRICTIONS)[number]['key'];
export const RESTRICTION_KEYS = RESTRICTIONS.map((d) => d.key) as [RestrictionKey, ...RestrictionKey[]];

export const ALLERGIES = [
  { key: 'gluten_free', label: 'Glutenfrei', icon: 'wheat' },
  { key: 'dairy_free', label: 'Milchfrei', icon: 'milk' },
  { key: 'nut_allergy', label: 'Nussallergie', icon: 'nut' },
  { key: 'no_seafood', label: 'Ohne Meeresfrüchte', icon: 'shrimp' },
  { key: 'no_fish', label: 'Ohne Fisch', icon: 'fish' },
] as const;
export type AllergyKey = (typeof ALLERGIES)[number]['key'];
export const ALLERGY_KEYS = ALLERGIES.map((d) => d.key) as [AllergyKey, ...AllergyKey[]];

export const GOALS = [
  { key: 'more_protein', label: 'Mehr Protein', icon: 'dumbbell' },
  { key: 'healthy', label: 'Gesund', icon: 'apple' },
  { key: 'low_carb', label: 'Low Carb', icon: 'broccoli' },
  { key: 'less_fat', label: 'Weniger Fett', icon: 'droplet' },
  { key: 'low_calorie', label: 'Kalorienarm', icon: 'flame' },
  { key: 'less_sugar', label: 'Weniger Zucker', icon: 'candy' },
  { key: 'high_fiber', label: 'Ballaststoffreich', icon: 'wheat' },
  { key: 'anti_inflammatory', label: 'Entzündungshemmend', icon: 'shield' },
  { key: 'less_meat', label: 'Weniger Fleisch', icon: 'leaf' },
  { key: 'more_meat', label: 'Mehr Fleisch', icon: 'steak' },
  { key: 'quick', label: 'Schnell', icon: 'zap' },
  { key: 'family_favorites', label: 'Familienlieblinge', icon: 'users' },
  { key: 'soulfood', label: 'Soulfood', icon: 'pot' },
  { key: 'meal_prep', label: 'Vorkochen', icon: 'box' },
  { key: 'macro_goals', label: 'Makro-Ziele', icon: 'target' },
] as const;
export type GoalKey = (typeof GOALS)[number]['key'];
export const GOAL_KEYS = GOALS.map((d) => d.key) as [GoalKey, ...GoalKey[]];

export const EQUIPMENT = [
  { key: 'stove', label: 'Herd', icon: 'pan' },
  { key: 'oven', label: 'Backofen', icon: 'oven' },
  { key: 'airfryer', label: 'Airfryer', icon: 'airfryer' },
  { key: 'microwave', label: 'Mikrowelle', icon: 'microwave' },
  { key: 'thermomix', label: 'Thermomix', icon: 'foodProcessor' },
  { key: 'slow_cooker', label: 'Slow Cooker', icon: 'slowCooker' },
  { key: 'grill', label: 'Grill', icon: 'grill' },
  { key: 'blender', label: 'Mixer', icon: 'blender' },
] as const;
export type EquipmentKey = (typeof EQUIPMENT)[number]['key'];
export const EQUIPMENT_KEYS = EQUIPMENT.map((d) => d.key) as [EquipmentKey, ...EquipmentKey[]];

/**
 * Common dislike chips. `tag:` chips exclude every ingredient carrying that catalog tag,
 * `ing:` chips exclude one catalog ingredient. `terms` additionally match ingredient names
 * as a safety net for ingredients that could not be mapped to the catalog.
 */
export const COMMON_DISLIKES = [
  { key: 'tag:fish', label: 'Fisch', terms: ['fisch', 'lachs', 'thunfisch', 'kabeljau', 'forelle'] },
  { key: 'tag:seafood', label: 'Meeresfrüchte', terms: ['meeresfrüchte', 'muschel', 'tintenfisch', 'garnele'] },
  { key: 'tag:beef', label: 'Rindfleisch', terms: ['rind'] },
  { key: 'tag:lamb', label: 'Lamm', terms: ['lamm'] },
  { key: 'ing:koriander', label: 'Koriander', terms: ['koriander'] },
  { key: 'ing:champignons', label: 'Pilze', terms: ['pilz', 'champignon', 'pfifferling'] },
  { key: 'ing:oliven', label: 'Oliven', terms: ['oliven'] },
  { key: 'ing:gurke', label: 'Gurken', terms: ['gurke'] },
  { key: 'ing:tomaten', label: 'Tomaten', terms: ['tomate'] },
  { key: 'ing:zwiebel', label: 'Zwiebeln', terms: ['zwiebel'] },
  { key: 'ing:kapern', label: 'Kapern', terms: ['kapern'] },
  { key: 'ing:tofu', label: 'Tofu', terms: ['tofu'] },
  { key: 'ing:feta', label: 'Feta', terms: ['feta', 'hirtenkäse'] },
  { key: 'ing:halloumi', label: 'Halloumi', terms: ['halloumi'] },
  { key: 'ing:garnelen', label: 'Garnelen', terms: ['garnele', 'shrimp', 'scampi'] },
  { key: 'ing:chorizo', label: 'Chorizo', terms: ['chorizo'] },
  { key: 'ing:kokosmilch', label: 'Kokos', terms: ['kokos'] },
  { key: 'ing:erdnuesse', label: 'Erdnüsse', terms: ['erdnuss', 'erdnüsse'] },
  { key: 'ing:chili', label: 'Chili', terms: ['chili'] },
  { key: 'ing:eier', label: 'Eier', terms: ['eier'] },
] as const;

export const SOURCES = [
  { key: 'kptncook', label: 'KptnCook', short: 'KptnCook' },
  { key: 'instagram', label: 'therawberry (Instagram)', short: 'therawberry' },
  { key: 'sizezero', label: 'Size Zero', short: 'Size Zero' },
  { key: 'jamie', label: 'Jamie Oliver', short: 'Jamie Oliver' },
  { key: 'web', label: 'Webseite', short: 'Web' },
  { key: 'own', label: 'Eigene Rezepte', short: 'Eigenes' },
  { key: 'generated', label: 'Neuvorschlag', short: 'Neu für euch' },
] as const;
export type SourceKey = (typeof SOURCES)[number]['key'];
export const SOURCE_KEYS = SOURCES.map((d) => d.key) as [SourceKey, ...SourceKey[]];
/** Sources that can be weighted in the favourites mix (everything but generated). */
export const FAVORITE_SOURCE_KEYS = ['kptncook', 'instagram', 'sizezero', 'jamie', 'web', 'own'] as const;
export type FavoriteSourceKey = (typeof FAVORITE_SOURCE_KEYS)[number];

export const RECIPE_STATUSES = ['library', 'suggested', 'archived'] as const;
export type RecipeStatus = (typeof RECIPE_STATUSES)[number];

export const SLOTS = [
  { key: 'breakfast', label: 'Frühstück' },
  { key: 'lunch', label: 'Mittagessen' },
  { key: 'dinner', label: 'Abendessen' },
] as const;
export type SlotKey = (typeof SLOTS)[number]['key'];
export const SLOT_KEYS = SLOTS.map((d) => d.key) as [SlotKey, ...SlotKey[]];

export const WEEKDAYS_SHORT = ['M', 'D', 'M', 'D', 'F', 'S', 'S'] as const;
export const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'] as const;

/** Supermarket aisle categories, in walking order. */
export const CATEGORIES = [
  { key: 'produce', label: 'Obst & Gemüse', icon: 'apple' },
  { key: 'bakery', label: 'Brot & Backwaren', icon: 'bread' },
  { key: 'meat_fish', label: 'Fleisch & Fisch', icon: 'steak' },
  { key: 'dairy', label: 'Kühlregal', icon: 'cheese' },
  { key: 'frozen', label: 'Tiefkühl', icon: 'snowflake' },
  { key: 'dry', label: 'Trockenware', icon: 'sack' },
  { key: 'canned', label: 'Konserven & Gläser', icon: 'can' },
  { key: 'spices', label: 'Gewürze & Öle', icon: 'shaker' },
  { key: 'sauces', label: 'Saucen & Würzmittel', icon: 'bottle' },
  { key: 'baking', label: 'Backzutaten & Nüsse', icon: 'nut' },
  { key: 'drinks', label: 'Getränke', icon: 'glass' },
  { key: 'other', label: 'Sonstiges', icon: 'cart' },
] as const;
export type CategoryKey = (typeof CATEGORIES)[number]['key'];
export const CATEGORY_KEYS = CATEGORIES.map((d) => d.key) as [CategoryKey, ...CategoryKey[]];

/** Canonical units. Base units for aggregation are g, ml and stk. */
export const UNITS = [
  { key: 'g', label: 'g' },
  { key: 'ml', label: 'ml' },
  { key: 'stk', label: 'Stück' },
  { key: 'el', label: 'EL' },
  { key: 'tl', label: 'TL' },
  { key: 'prise', label: 'Prise' },
  { key: 'bund', label: 'Bund' },
  { key: 'dose', label: 'Dose' },
  { key: 'zehe', label: 'Zehe' },
  { key: 'scheibe', label: 'Scheibe' },
  { key: 'pck', label: 'Packung' },
  { key: 'becher', label: 'Becher' },
] as const;
export type UnitKey = (typeof UNITS)[number]['key'];
export const UNIT_KEYS = UNITS.map((d) => d.key) as [UnitKey, ...UnitKey[]];
export const BASE_UNITS = ['g', 'ml', 'stk'] as const;
export type BaseUnit = (typeof BASE_UNITS)[number];

/**
 * Semantic ingredient tags that drive the deterministic hard filters.
 * A catalog ingredient lists every tag that applies to it.
 */
export const INGREDIENT_TAGS = [
  'meat', // any land animal flesh (includes poultry, pork, beef, lamb, sausages)
  'poultry',
  'pork',
  'beef',
  'lamb',
  'fish',
  'seafood', // shellfish, crustaceans, squid
  'dairy',
  'egg',
  'animal', // other animal products (honey, gelatine)
  'gluten',
  'nuts', // tree nuts
  'peanut',
  'soy',
  'seed_oil', // sunflower, rapeseed, corn, soy oil, margarine
  'high_fodmap',
  'alcohol',
  'added_sugar',
  'whole_grain',
  'legume',
  'anti_inflammatory', // oily fish, turmeric, ginger, berries, leafy greens, olive oil
  'spicy',
] as const;
export type IngredientTag = (typeof INGREDIENT_TAGS)[number];

/** Culinary role, used for main-ingredient detection and the template generator. */
export const INGREDIENT_ROLES = [
  'protein',
  'carb',
  'vegetable',
  'fruit',
  'dairy',
  'fat',
  'herb',
  'spice',
  'sauce',
  'other',
] as const;
export type IngredientRole = (typeof INGREDIENT_ROLES)[number];

export const CUISINES = [
  { key: 'german', label: 'Deutsch' },
  { key: 'italian', label: 'Italienisch' },
  { key: 'asian', label: 'Asiatisch' },
  { key: 'mexican', label: 'Mexikanisch' },
  { key: 'mediterranean', label: 'Mediterran' },
  { key: 'oriental', label: 'Orientalisch' },
  { key: 'indian', label: 'Indisch' },
  { key: 'american', label: 'Amerikanisch' },
  { key: 'other', label: 'Sonstige' },
] as const;
export type CuisineKey = (typeof CUISINES)[number]['key'];
export const CUISINE_KEYS = CUISINES.map((d) => d.key) as [CuisineKey, ...CuisineKey[]];

/** Display tags shown on recipe cards. */
export const CARD_TAGS = [
  'Proteinreich',
  'Soulfood',
  'Familie',
  'Gesund',
  'Schnell',
  'Low Carb',
  'Vegetarisch',
  'Vegan',
  'Vorkochen',
  'Kalorienarm',
  'Ofengericht',
  'One Pot',
] as const;

// ------------------------------------------------------------------ fitness
/** Activity levels with the usual multipliers on the basal metabolic rate (PAL). */
export const ACTIVITY_LEVELS = [
  { key: 'sedentary', label: 'Kaum Bewegung', hint: 'Sitzende Arbeit, kein Sport', factor: 1.2 },
  { key: 'light', label: 'Leicht aktiv', hint: '1–2× Sport pro Woche oder viel zu Fuß', factor: 1.375 },
  { key: 'moderate', label: 'Aktiv', hint: '3–4× Sport pro Woche', factor: 1.55 },
  { key: 'active', label: 'Sehr aktiv', hint: '5–6× Sport pro Woche oder körperliche Arbeit', factor: 1.725 },
  { key: 'very_active', label: 'Extrem aktiv', hint: 'Tägliches hartes Training oder Schwerarbeit', factor: 1.9 },
] as const;
export type ActivityKey = (typeof ACTIVITY_LEVELS)[number]['key'];
export const ACTIVITY_KEYS = ACTIVITY_LEVELS.map((d) => d.key) as [ActivityKey, ...ActivityKey[]];

export const FITNESS_GOALS = [
  { key: 'lose', label: 'Abnehmen', icon: 'flame' },
  { key: 'maintain', label: 'Gewicht halten', icon: 'scale' },
  { key: 'gain', label: 'Muskeln aufbauen', icon: 'dumbbell' },
] as const;
export type FitnessGoalKey = (typeof FITNESS_GOALS)[number]['key'];
export const FITNESS_GOAL_KEYS = FITNESS_GOALS.map((d) => d.key) as [FitnessGoalKey, ...FitnessGoalKey[]];

export const FITNESS_PACES = [
  { key: 'slow', label: 'Sanft' },
  { key: 'normal', label: 'Normal' },
  { key: 'fast', label: 'Zügig' },
] as const;
export type FitnessPaceKey = (typeof FITNESS_PACES)[number]['key'];
export const FITNESS_PACE_KEYS = FITNESS_PACES.map((d) => d.key) as [FitnessPaceKey, ...FitnessPaceKey[]];

/** Meals of a day in the fitness plan, in eating order. Unlike `SLOTS` they include the snack. */
export const FITNESS_MEALS = [
  { key: 'breakfast', label: 'Frühstück' },
  { key: 'lunch', label: 'Mittagessen' },
  { key: 'snack', label: 'Snack' },
  { key: 'dinner', label: 'Abendessen' },
] as const;
export type FitnessMealKey = (typeof FITNESS_MEALS)[number]['key'];
export const FITNESS_MEAL_KEYS = FITNESS_MEALS.map((d) => d.key) as [FitnessMealKey, ...FitnessMealKey[]];

export function labelOf<T extends { key: string; label: string }>(list: readonly T[], key: string): string {
  return list.find((i) => i.key === key)?.label ?? key;
}
