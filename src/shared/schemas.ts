import { z } from 'zod';
import {
  ACTIVITY_KEYS,
  ALLERGY_KEYS,
  CUISINE_KEYS,
  DIET_KEYS,
  EQUIPMENT_KEYS,
  FAVORITE_SOURCE_KEYS,
  FITNESS_GOAL_KEYS,
  FITNESS_MEAL_KEYS,
  FITNESS_PACE_KEYS,
  GOAL_KEYS,
  RESTRICTION_KEYS,
  SLOT_KEYS,
  SOURCE_KEYS,
  STORE_KEYS,
  UNIT_KEYS,
} from './domain';

export const BUDGET_MIN_CENTS = 2000;
export const BUDGET_MAX_CENTS = 25000;

/** Only web links: `z.url()` alone would also accept `javascript:` or `data:` URLs. */
export const httpUrl = z.url({ protocol: /^https?$/, error: 'Bitte eine gültige Web-Adresse (http oder https) eingeben.' }).max(1000);
// ------------------------------------------------------------------ auth
export const pinSchema = z
  .string()
  .regex(/^\d{4,8}$/, 'Die PIN muss aus 4 bis 8 Ziffern bestehen.');

export const loginSchema = z.object({ pin: pinSchema });
export const changePinSchema = z.object({ currentPin: pinSchema, newPin: pinSchema });

// ------------------------------------------------------------------ members
/** `tag:<ingredient tag>`, `ing:<catalog id>` or `text:<free text>` */
export const dislikeKeySchema = z.string().regex(/^(tag|ing|text):.{1,60}$/);

export const memberInputSchema = z.object({
  name: z.string().trim().min(1, 'Bitte einen Namen eingeben.').max(40),
  kind: z.enum(['adult', 'child']),
  portionFactor: z.number().min(0.25).max(2),
  avatar: z.string().max(8).nullable().default(null),
  dislikes: z.array(dislikeKeySchema).max(80).default([]),
  allergies: z.array(z.enum(ALLERGY_KEYS)).default([]),
});
export type MemberInput = z.infer<typeof memberInputSchema>;

// ------------------------------------------------------------------ settings
export const plannerWeightsSchema = z.object({
  goals: z.number().min(0).max(5).default(1),
  favorite: z.number().min(0).max(5).default(1),
  taste: z.number().min(0).max(5).default(1),
  variety: z.number().min(0).max(5).default(1),
  overlap: z.number().min(0).max(5).default(1),
  season: z.number().min(0).max(5).default(0.5),
  kidFriendly: z.number().min(0).max(5).default(1),
  mealPrep: z.number().min(0).max(5).default(1),
  cost: z.number().min(0).max(5).default(0.5),
});
export type PlannerWeights = z.infer<typeof plannerWeightsSchema>;
export const DEFAULT_PLANNER_WEIGHTS: PlannerWeights = plannerWeightsSchema.parse({});

export const macroTargetsSchema = z.object({
  proteinPct: z.number().min(5).max(70),
  carbsPct: z.number().min(5).max(80),
  fatPct: z.number().min(5).max(80),
});

export const POSTAL_CODE_PATTERN = /^\d{5}$/;

/** The concrete market of a chain, as found by the nearby search. */
export const storeBranchSchema = z.object({
  name: z.string().trim().min(1).max(80),
  street: z.string().trim().max(120),
  postalCode: z.string().trim().max(10),
  city: z.string().trim().max(80),
});
export type StoreBranch = z.infer<typeof storeBranchSchema>;

export const settingsSchema = z.object({
  stores: z.array(z.enum(STORE_KEYS)).max(10),
  mainStore: z.enum(STORE_KEYS).nullable(),
  /** German postal code; only used to find the markets nearby. */
  postalCode: z.string().regex(POSTAL_CODE_PATTERN).nullable(),
  /** Where exactly the household shops, per chain. */
  storeBranches: z.partialRecord(z.enum(STORE_KEYS), storeBranchSchema),
  weeklyBudgetCents: z.number().int().min(BUDGET_MIN_CENTS).max(BUDGET_MAX_CENTS),
  kidFriendly: z.boolean(),
  diet: z.enum(DIET_KEYS),
  restrictions: z.array(z.enum(RESTRICTION_KEYS)),
  /** Household-wide allergies; members can add their own on top. */
  allergies: z.array(z.enum(ALLERGY_KEYS)),
  goals: z.array(z.enum(GOAL_KEYS)),
  /** 0 = Monday … 6 = Sunday */
  cookDays: z.array(z.number().int().min(0).max(6)).max(7),
  /** Planned meals per weekday index ("0".."6"); days without an entry default to dinner. */
  mealSlots: z.record(z.string().regex(/^[0-6]$/), z.array(z.enum(SLOT_KEYS)).max(3)),
  equipment: z.array(z.enum(EQUIPMENT_KEYS)),
  /** 0-100 per favourite source, 50 = neutral. */
  sourceWeights: z.partialRecord(z.enum(FAVORITE_SOURCE_KEYS), z.number().min(0).max(100)),
  /** Share of favourites per week in percent; the rest are new suggestions. */
  favoritesRatio: z.number().int().min(0).max(100),
  inspiredBy: z.object({
    sources: z.array(z.enum(FAVORITE_SOURCE_KEYS)).max(6),
    recipeIds: z.array(z.string().max(64)).max(8),
  }),
  maxTimeWeekday: z.number().int().min(10).max(240).nullable(),
  maxTimeWeekend: z.number().int().min(10).max(240).nullable(),
  /** Plan double portions so the next day's lunch is covered by leftovers. */
  leftoverLunch: z.boolean(),
  macroTargets: macroTargetsSchema.nullable(),
  plannerWeights: plannerWeightsSchema,
  onboardingDone: z.boolean(),
});
export type Settings = z.infer<typeof settingsSchema>;
export const settingsPatchSchema = settingsSchema.partial();
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export const DEFAULT_SETTINGS: Settings = {
  stores: [],
  mainStore: null,
  postalCode: null,
  storeBranches: {},
  weeklyBudgetCents: 9000,
  kidFriendly: false,
  diet: 'omnivore',
  restrictions: [],
  allergies: [],
  goals: [],
  cookDays: [0, 1, 2, 3, 4],
  mealSlots: {},
  equipment: ['stove', 'oven'],
  sourceWeights: {},
  favoritesRatio: 60,
  inspiredBy: { sources: [], recipeIds: [] },
  maxTimeWeekday: null,
  maxTimeWeekend: null,
  leftoverLunch: false,
  macroTargets: null,
  plannerWeights: DEFAULT_PLANNER_WEIGHTS,
  onboardingDone: false,
};

// ------------------------------------------------------------------ recipes
export const recipeIngredientInputSchema = z.object({
  ingredientId: z.string().max(64).nullable().default(null),
  rawText: z.string().trim().min(1).max(200),
  qty: z.number().min(0).max(100000).nullable().default(null),
  unit: z.enum(UNIT_KEYS).nullable().default(null),
  note: z.string().max(200).nullable().default(null),
  optional: z.boolean().default(false),
});
export type RecipeIngredientInput = z.infer<typeof recipeIngredientInputSchema>;

export const recipeStepInputSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  timerSec: z.number().int().min(0).max(86400).nullable().default(null),
});

export const recipeInputSchema = z.object({
  title: z.string().trim().min(1, 'Bitte einen Titel eingeben.').max(140),
  description: z.string().max(600).default(''),
  source: z.enum(SOURCE_KEYS).default('own'),
  /** Human readable origin, e.g. book title and page. */
  sourceRef: z.string().max(200).nullable().default(null),
  sourceUrl: httpUrl.nullable().default(null),
  imageKey: z.string().max(300).nullable().default(null),
  servings: z.number().min(1).max(24).default(4),
  prepMin: z.number().int().min(0).max(1440).default(0),
  cookMin: z.number().int().min(0).max(1440).default(0),
  /** Nutrition per serving; null = estimate from the catalog. */
  kcal: z.number().min(0).max(5000).nullable().default(null),
  proteinG: z.number().min(0).max(500).nullable().default(null),
  carbsG: z.number().min(0).max(800).nullable().default(null),
  fatG: z.number().min(0).max(500).nullable().default(null),
  mealPrepFriendly: z.boolean().default(false),
  keepsDays: z.number().int().min(1).max(7).default(1),
  kidFriendly: z.boolean().default(false),
  favorite: z.boolean().default(false),
  equipment: z.array(z.enum(EQUIPMENT_KEYS)).default([]),
  cuisine: z.enum(CUISINE_KEYS).nullable().default(null),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  ingredients: z.array(recipeIngredientInputSchema).max(60).default([]),
  steps: z.array(recipeStepInputSchema).max(40).default([]),
});
export type RecipeInput = z.infer<typeof recipeInputSchema>;

/**
 * Shape the LLM must return for imports and generated suggestions.
 * Deliberately lenient about units and numbers – normalisation happens afterwards.
 */
export const extractedRecipeSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(800).optional().default(''),
  servings: z.coerce.number().min(1).max(24).optional().default(4),
  prepMin: z.coerce.number().min(0).max(1440).optional().default(0),
  cookMin: z.coerce.number().min(0).max(1440).optional().default(0),
  cuisine: z.string().max(40).nullish(),
  tags: z.array(z.string().max(40)).max(12).optional().default([]),
  equipment: z.array(z.string().max(40)).max(8).optional().default([]),
  mealPrepFriendly: z.boolean().optional().default(false),
  keepsDays: z.coerce.number().min(1).max(7).optional().default(1),
  kidFriendly: z.boolean().optional().default(false),
  kcal: z.coerce.number().min(0).max(5000).nullish(),
  proteinG: z.coerce.number().min(0).max(500).nullish(),
  carbsG: z.coerce.number().min(0).max(800).nullish(),
  fatG: z.coerce.number().min(0).max(500).nullish(),
  ingredients: z
    .array(
      z.object({
        name: z.string().min(1).max(160),
        qty: z.coerce.number().min(0).max(100000).nullish(),
        unit: z.string().max(20).nullish(),
        note: z.string().max(200).nullish(),
        /** Catalog id when the model was given the catalog (suggestions). */
        ingredientId: z.string().max(64).nullish(),
      }),
    )
    .min(1)
    .max(60),
  steps: z
    .array(
      z.union([
        z.string().min(1).max(2000),
        z.object({ text: z.string().min(1).max(2000), timerSec: z.coerce.number().min(0).max(86400).nullish() }),
      ]),
    )
    .min(1)
    .max(40),
  /** Only for suggestions: why this fits, shown as "Inspiriert von …". */
  inspiredBy: z.array(z.string().max(140)).max(5).optional().default([]),
});
export type ExtractedRecipe = z.infer<typeof extractedRecipeSchema>;

export const recipeListQuerySchema = z.object({
  q: z.string().max(100).optional(),
  source: z.enum(SOURCE_KEYS).optional(),
  status: z.enum(['library', 'suggested', 'archived']).optional(),
  tag: z.string().max(40).optional(),
  maxTime: z.coerce.number().int().min(1).max(1440).optional(),
  equipment: z.enum(EQUIPMENT_KEYS).optional(),
  favorite: z.enum(['1']).optional(),
});

// ------------------------------------------------------------------ import
export const importUrlSchema = z.object({ url: httpUrl });
export const importTextSchema = z.object({
  text: z.string().trim().min(20, 'Bitte den Rezepttext einfügen.').max(20000),
  source: z.enum(SOURCE_KEYS).default('own'),
  sourceUrl: httpUrl.nullable().default(null),
  sourceRef: z.string().max(200).nullable().default(null),
});
export const importPhotosSchema = z.object({
  imageKeys: z.array(z.string().max(300)).min(1, 'Bitte mindestens ein Foto hochladen.').max(6),
  source: z.enum(SOURCE_KEYS).default('own'),
  sourceUrl: httpUrl.nullable().default(null),
  sourceRef: z.string().max(200).nullable().default(null),
});

// ------------------------------------------------------------------ plans
export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ungültiges Datum.');

export const planGenerateSchema = z.object({ weekStart: isoDateSchema });
export const entryPatchSchema = z.object({
  locked: z.boolean().optional(),
  servings: z.number().min(0.5).max(24).optional(),
  recipeId: z.string().max(64).optional(),
});
export const entryAddSchema = z.object({
  date: isoDateSchema,
  slot: z.enum(SLOT_KEYS),
  recipeId: z.string().max(64),
});
export const swapRequestSchema = z.object({ wish: z.string().trim().max(200).optional() });
export const cookedSchema = z.object({
  rating: z.union([z.literal(1), z.literal(-1)]).nullable().default(null),
  memberId: z.string().max(64).nullable().default(null),
});

// ------------------------------------------------------------------ shopping / pantry / prices
export const shoppingItemPatchSchema = z.object({ checked: z.union([z.literal(0), z.literal(1), z.literal(2)]) });
export const shoppingItemAddSchema = z.object({
  name: z.string().trim().min(1).max(80),
  qty: z.number().min(0).max(100000).nullable().default(null),
  unit: z.enum(UNIT_KEYS).nullable().default(null),
});
export const pantrySetSchema = z.object({ ingredientIds: z.array(z.string().max(64)).max(500) });
export const priceInputSchema = z.object({
  ingredientId: z.string().max(64),
  store: z.enum(STORE_KEYS),
  packageSize: z.number().min(0.01).max(100000),
  priceCents: z.number().int().min(0).max(100000),
});
export const overrideInputSchema = z.object({
  ingredientId: z.string().max(64),
  bringName: z.string().trim().max(60).nullable(),
});

// ------------------------------------------------------------------ bring
export const bringConnectSchema = z.object({
  email: z.email('Bitte eine gültige E-Mail-Adresse eingeben.').max(200),
  password: z.string().min(1, 'Bitte das Passwort eingeben.').max(200),
});
export const bringListSchema = z.object({ listUuid: z.string().min(1).max(80), listName: z.string().max(120) });
export const bringSettingsSchema = z.object({ autoSync: z.boolean() });

// ------------------------------------------------------------------ taste profile
export const TASTE_KINDS = ['ingredient', 'cuisine', 'method', 'tag', 'source', 'avoid', 'note'] as const;
export const tasteEntrySchema = z.object({
  kind: z.enum(TASTE_KINDS),
  /** Stable key within the kind, e.g. catalog id, cuisine key, tag. */
  key: z.string().min(1).max(80),
  label: z.string().min(1).max(120),
  /** -1 (avoid) … 1 (love) */
  weight: z.number().min(-1).max(1),
  /** True once the household edited or added the entry: automatic refresh keeps it. */
  pinned: z.boolean().default(false),
  /** Removed by the household: stays hidden and is never re-derived. */
  removed: z.boolean().default(false),
});
export type TasteEntry = z.infer<typeof tasteEntrySchema>;

export const tasteProfileSchema = z.object({
  entries: z.array(tasteEntrySchema).max(200).default([]),
  typicalTimeMin: z.number().min(0).max(600).nullable().default(null),
  macroSplit: macroTargetsSchema.nullable().default(null),
});
export type TasteProfile = z.infer<typeof tasteProfileSchema>;

export const tasteProfilePatchSchema = z.object({
  entries: z.array(tasteEntrySchema).max(200).optional(),
  freeTextLikes: z.string().max(600).optional(),
});

// ------------------------------------------------------------------ fitness
/** What the fitness calculator needs to know about one adult. */
export const fitnessProfileSchema = z.object({
  sex: z.enum(['male', 'female']),
  age: z.number().int().min(18, 'Der Rechner ist für Erwachsene ab 18 Jahren gedacht.').max(99),
  heightCm: z.number().min(130).max(230),
  weightKg: z.number().min(35).max(250),
  activity: z.enum(ACTIVITY_KEYS),
  goal: z.enum(FITNESS_GOAL_KEYS),
  pace: z.enum(FITNESS_PACE_KEYS),
  /** Protein per day the person chose themselves, in grams; null = the recommendation. */
  proteinTargetG: z.number().int().min(40).max(350).nullable(),
  /** Meals the plan fills with suggestions where the week plan has nothing. */
  meals: z.array(z.enum(FITNESS_MEAL_KEYS)).min(1).max(4),
});
export type FitnessProfile = z.infer<typeof fitnessProfileSchema>;

export const fitnessSwapSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  slot: z.enum([...FITNESS_MEAL_KEYS, 'extra']),
});
export const fitnessShoppingSchema = z.object({ weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });