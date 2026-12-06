import type {
  AllergyKey,
  CategoryKey,
  CuisineKey,
  EquipmentKey,
  FitnessMealKey,
  RecipeStatus,
  SlotKey,
  SourceKey,
  StoreKey,
  UnitKey,
} from './domain';
import type { FitnessProfile, RecipeInput, Settings, StoreBranch, TasteProfile } from './schemas';

/** API response DTOs. Inputs are described by the Zod schemas in `schemas.ts`. */

export interface SessionDto {
  tenant: { id: string; slug: string; name: string };
  memberId: string | null;
  onboardingDone: boolean;
  appName: string;
  /** Whether dishes without a photo can get an AI picture here. */
  dishImages: boolean;
}

export interface MemberDto {
  id: string;
  name: string;
  kind: 'adult' | 'child';
  portionFactor: number;
  avatar: string | null;
  dislikes: string[];
  allergies: AllergyKey[];
}

export interface SettingsDto extends Settings {
  members: MemberDto[];
}

/** A market of one of our chains near the household. */
export interface NearbyStoreDto extends StoreBranch {
  store: StoreKey;
  /** From the centre of the postal code area. */
  distanceM: number;
}

export interface NearbyStoresDto {
  postalCode: string;
  city: string;
  stores: NearbyStoreDto[];
}

export interface CatalogItemDto {
  id: string;
  name: string;
  category: CategoryKey;
  defaultUnit: 'g' | 'ml' | 'stk';
  bringName: string;
  pantryDefault: boolean;
  packageSize: number;
  priceCents: number;
}

export interface RecipeCardDto {
  id: string;
  title: string;
  description: string;
  source: SourceKey;
  status: RecipeStatus;
  sourceRef: string | null;
  favorite: boolean;
  imageUrl: string | null;
  /** True when the picture was made by the AI for a dish without a photo. */
  imageGenerated: boolean;
  /** Category of the main ingredient, used for the placeholder illustration. */
  illustration: string;
  tags: string[];
  cuisine: CuisineKey | null;
  totalMin: number;
  servings: number;
  kcal: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  nutritionEstimated: boolean;
  mealPrepFriendly: boolean;
  kidFriendly: boolean;
  equipment: EquipmentKey[];
  /** Estimated cost per serving in cents at the main store. */
  costPerServingCents: number;
  inspiredBy: string[];
  /** Average of 👍/👎 ratings (-1..1) or null when never rated. */
  rating: number | null;
  cookedCount: number;
}

export interface RecipeIngredientDto {
  id: string;
  ingredientId: string | null;
  /** Catalog name when mapped, else the raw text. */
  name: string;
  rawText: string;
  qty: number | null;
  unit: UnitKey | null;
  note: string | null;
  optional: boolean;
}

export interface RecipeDetailDto extends RecipeCardDto {
  sourceUrl: string | null;
  imageKey: string | null;
  prepMin: number;
  cookMin: number;
  keepsDays: number;
  ingredients: RecipeIngredientDto[];
  steps: { id: string; position: number; text: string; timerSec: number | null }[];
  createdAt: number;
}

export interface PlanEntryDto {
  id: string;
  date: string;
  slot: SlotKey;
  servings: number;
  locked: boolean;
  cooked: boolean;
  leftoverOf: string | null;
  reason: string | null;
  costCents: number;
  recipe: RecipeCardDto;
}

export interface PlanStatsDto {
  totalCostCents: number;
  budgetCents: number;
  budgetPct: number;
  avgKcal: number | null;
  proteinPct: number | null;
  carbsPct: number | null;
  fatPct: number | null;
  favorites: number;
  suggestions: number;
}

export interface PlanDto {
  id: string;
  weekStart: string;
  status: 'draft' | 'confirmed';
  seed: number;
  entries: PlanEntryDto[];
  stats: PlanStatsDto;
  mainStore: StoreKey | null;
  /** The branch of the main store the household chose, if any. */
  mainStoreBranch: StoreBranch | null;
  shoppingCount: number;
  /** German hints, e.g. when the recipe pool is too small for the filters. */
  notices: string[];
}

export interface SwapAlternativeDto {
  recipe: RecipeCardDto;
  reason: string;
  costCents: number;
}

export interface ShoppingItemDto {
  id: string;
  ingredientId: string | null;
  name: string;
  qty: number | null;
  unit: string | null;
  /** Human readable amount, e.g. "500 g" or "2 Stück". */
  amount: string;
  category: CategoryKey;
  checked: 0 | 1 | 2;
  costCents: number;
  recipeTitles: string[];
  /** Added by hand (not derived from the plan); only these can be deleted. */
  manual: boolean;
}

export interface BringStatusDto {
  connected: boolean;
  email: string | null;
  listUuid: string | null;
  listName: string | null;
  autoSync: boolean;
  pending: boolean;
  lastSyncedAt: number | null;
  lastStatus: 'ok' | 'error' | null;
  lastMessage: string | null;
}

export interface ShoppingListDto {
  planId: string;
  weekStart: string;
  /** Bring! auto-sync only applies once the plan is confirmed. */
  planStatus: 'draft' | 'confirmed';
  generatedAt: number;
  items: ShoppingItemDto[];
  totalCostCents: number;
  bring: BringStatusDto;
}

export interface PrepTaskDto {
  title: string;
  detail: string;
  minutes: number;
  recipeTitles: string[];
  kind: 'batch' | 'chop' | 'cook' | 'store';
  /** Minutes after the start of the session. */
  startMin: number;
}

export interface PrepSessionDto {
  /** Day of the session (the day before the first planned dish). */
  prepDate: string;
  totalMinutes: number;
  tasks: PrepTaskDto[];
  recipes: { id: string; title: string; keepsDays: number; date: string }[];
}

export interface TasteProfileDto extends TasteProfile {
  freeTextLikes: string;
  updatedAt: number;
}

export interface ImportDraftDto {
  jobId: string;
  /** Pre-filled recipe form values for the mandatory review step. */
  draft: RecipeInput;
  /** How the recipe was extracted. */
  method: 'jsonld' | 'microdata' | 'llm' | 'kptncook' | 'instagram';
  warnings: string[];
}

/** One of the recipes KptnCook shows everyone today, before it is imported. */
export interface KptnCookTeaserDto {
  uid: string;
  title: string;
  description: string;
  totalMin: number;
  kcal: number | null;
  proteinG: number | null;
}

export interface NutritionDayDto {
  date: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface ApiErrorBody {
  error: string;
  code?: string;
  details?: Record<string, string>;
}

// ------------------------------------------------------------------ fitness
export interface MacrosDto {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface FitnessTargetsDto extends MacrosDto {
  /** Basal metabolic rate and total daily energy expenditure in kcal. */
  bmr: number;
  tdee: number;
  recommendedProteinG: number;
  proteinPerKg: number;
  bmi: number;
  /** Expected change per week in kg, negative = losing. */
  weeklyChangeKg: number;
  notes: string[];
}

export interface FitnessMealDto {
  slot: FitnessMealKey | 'extra';
  /** `planned` comes from the week plan, `suggested` is put together by the fitness plan. */
  kind: 'planned' | 'suggested';
  title: string;
  recipeId: string | null;
  /** e.g. "½ Becher Skyr (225 g)" */
  parts: { ingredientId: string; label: string; grams: number }[];
  prep: string | null;
  /** null when a planned recipe has no nutrition values. */
  macros: MacrosDto | null;
  canSwap: boolean;
}

export interface FitnessDayDto {
  date: string;
  meals: FitnessMealDto[];
  total: MacrosDto;
  notes: string[];
}

export interface FitnessDto {
  member: { id: string; name: string; kind: 'adult' | 'child' };
  /** null until the person filled in the calculator. */
  profile: FitnessProfile | null;
  targets: FitnessTargetsDto | null;
  weekStart: string;
  /** Whether a week plan exists for this week (needed for the shopping list). */
  hasPlan: boolean;
  days: FitnessDayDto[];
}