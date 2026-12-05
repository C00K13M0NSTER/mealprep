import type {
  AllergyKey,
  EquipmentKey,
  IngredientRole,
  IngredientTag,
  SlotKey,
  SourceKey,
} from '../shared/domain';
import type { Settings, TasteProfile } from '../shared/schemas';

export interface PlannerIngredient {
  ingredientId: string | null;
  /** Lowercase name, used for dislike term matching. */
  name: string;
  /** Name as shown to people, e.g. in reasons and the taste profile. */
  label: string;
  /** Quantity in the ingredient's base unit for the recipe's own servings (0 = unknown). */
  baseQty: number;
  /** Approximate weight in grams for the recipe's own servings (0 = unknown). */
  grams: number;
  tags: IngredientTag[];
  role: IngredientRole;
  optional: boolean;
  /** Always in stock: needs no shopping and costs nothing. */
  pantry: boolean;
  /** Retail package in base units and its price. */
  packageSize: number;
  priceCents: number;
  seasonMonths: number[];
}

export interface PlannerRecipe {
  id: string;
  title: string;
  source: SourceKey;
  status: 'library' | 'suggested';
  favorite: boolean;
  servings: number;
  totalMin: number;
  /** Nutrition per serving. */
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  mealPrepFriendly: boolean;
  keepsDays: number;
  kidFriendly: boolean;
  equipment: EquipmentKey[];
  tags: string[];
  cuisine: string | null;
  ingredients: PlannerIngredient[];
  /** Average 👍/👎 rating in -1..1, null when never rated. */
  rating: number | null;
  cookedCount: number;
  /** Weeks since the recipe was last part of a plan, null = never. */
  weeksSincePlanned: number | null;
  /** How often the household swapped this recipe away. */
  swappedAwayCount: number;
}

export interface PlannerMember {
  id: string;
  name: string;
  portionFactor: number;
  dislikes: string[];
  allergies: AllergyKey[];
}

export type PlannerSettings = Pick<
  Settings,
  | 'diet'
  | 'restrictions'
  | 'allergies'
  | 'goals'
  | 'cookDays'
  | 'mealSlots'
  | 'equipment'
  | 'sourceWeights'
  | 'favoritesRatio'
  | 'kidFriendly'
  | 'plannerWeights'
  | 'maxTimeWeekday'
  | 'maxTimeWeekend'
  | 'leftoverLunch'
  | 'macroTargets'
  | 'weeklyBudgetCents'
>;

export interface LockedEntry {
  date: string;
  slot: SlotKey;
  recipeId: string;
  servings: number;
}

export interface PlanRequest {
  /** Monday of the week, ISO date. */
  weekStart: string;
  /** Same seed + same input = same plan. */
  seed: number;
  settings: PlannerSettings;
  members: PlannerMember[];
  recipes: PlannerRecipe[];
  locked: LockedEntry[];
  taste: TasteProfile | null;
}

export interface PlannedEntry {
  date: string;
  slot: SlotKey;
  recipeId: string;
  servings: number;
  locked: boolean;
  /** `date|slot` key of the entry whose leftovers this is, else null. */
  leftoverOf: string | null;
  reason: string;
  costCents: number;
  score: number;
}

export interface PlanResult {
  entries: PlannedEntry[];
  totalCostCents: number;
  withinBudget: boolean;
  /** German hints for the household. */
  notices: string[];
  pool: { library: number; suggested: number; rejected: number };
}

export interface ScoreBreakdown {
  total: number;
  goals: number;
  favorite: number;
  taste: number;
  variety: number;
  overlap: number;
  season: number;
  kidFriendly: number;
  mealPrep: number;
  cost: number;
  /** Ingredient names shared with other dishes of the week. */
  sharedIngredients: string[];
  /** Title of the profile entry that matched best, for reasons. */
  tasteMatch: string | null;
}

export const entryKey = (e: { date: string; slot: string }) => `${e.date}|${e.slot}`;
