import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const bool = (name: string) => integer(name, { mode: 'boolean' });

// ---------------------------------------------------------------- global tables
export const tenants = sqliteTable('tenants', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  pinHash: text('pin_hash').notNull(),
  pinSalt: text('pin_salt').notNull(),
  bootstrapFingerprint: text('bootstrap_fingerprint'),
  createdAt: integer('created_at').notNull(),
  preparedWeek: text('prepared_week'),
});

export const authThrottle = sqliteTable('auth_throttle', {
  key: text('key').primaryKey(),
  failures: integer('failures').notNull().default(0),
  lockedUntil: integer('locked_until').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
});

export const appConfig = sqliteTable('app_config', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const ingredientsCatalog = sqliteTable('ingredients_catalog', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  synonymsJson: text('synonyms_json').notNull().default('[]'),
  category: text('category').notNull(),
  defaultUnit: text('default_unit').notNull(),
  bringName: text('bring_name').notNull(),
  kcal100g: real('kcal_100g').notNull().default(0),
  protein100g: real('protein_100g').notNull().default(0),
  carbs100g: real('carbs_100g').notNull().default(0),
  fat100g: real('fat_100g').notNull().default(0),
  tagsJson: text('tags_json').notNull().default('[]'),
  gramsPerPiece: real('grams_per_piece'),
  role: text('role').notNull().default('other'),
  pantryDefault: bool('pantry_default').notNull().default(false),
  packageSize: real('package_size').notNull().default(1),
  packageUnit: text('package_unit').notNull().default('g'),
  priceCents: integer('price_cents').notNull().default(0),
  seasonJson: text('season_json').notNull().default('[]'),
});

// ---------------------------------------------------------------- tenant tables
export const members = sqliteTable(
  'members',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['adult', 'child'] }).notNull(),
    portionFactor: real('portion_factor').notNull().default(1),
    avatar: text('avatar'),
    position: integer('position').notNull().default(0),
  },
  (t) => [index('idx_members_tenant').on(t.tenantId)],
);

export const memberPreferences = sqliteTable(
  'member_preferences',
  {
    memberId: text('member_id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    dislikesJson: text('dislikes_json').notNull().default('[]'),
    allergiesJson: text('allergies_json').notNull().default('[]'),
  },
  (t) => [index('idx_member_preferences_tenant').on(t.tenantId)],
);

export const memberFitness = sqliteTable(
  'member_fitness',
  {
    memberId: text('member_id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    profileJson: text('profile_json').notNull(),
    planSeed: integer('plan_seed').notNull().default(1),
    swapsJson: text('swaps_json').notNull().default('{}'),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('idx_member_fitness_tenant').on(t.tenantId)],
);
export const tenantSettings = sqliteTable('tenant_settings', {
  tenantId: text('tenant_id').primaryKey(),
  storesJson: text('stores_json').notNull().default('[]'),
  mainStore: text('main_store'),
  postalCode: text('postal_code'),
  storeBranchesJson: text('store_branches_json').notNull().default('{}'),
  weeklyBudgetCents: integer('weekly_budget_cents').notNull().default(9000),
  diet: text('diet').notNull().default('omnivore'),
  restrictionsJson: text('restrictions_json').notNull().default('[]'),
  allergiesJson: text('allergies_json').notNull().default('[]'),
  goalsJson: text('goals_json').notNull().default('[]'),
  cookDaysJson: text('cook_days_json').notNull().default('[0,1,2,3,4]'),
  mealSlotsJson: text('meal_slots_json').notNull().default('{}'),
  equipmentJson: text('equipment_json').notNull().default('["stove","oven"]'),
  sourceWeightsJson: text('source_weights_json').notNull().default('{}'),
  kidFriendly: bool('kid_friendly').notNull().default(false),
  plannerWeightsJson: text('planner_weights_json').notNull().default('{}'),
  favoritesRatio: integer('favorites_ratio').notNull().default(60),
  inspiredByJson: text('inspired_by_json').notNull().default('{"sources":[],"recipeIds":[]}'),
  maxTimeWeekday: integer('max_time_weekday'),
  maxTimeWeekend: integer('max_time_weekend'),
  leftoverLunch: bool('leftover_lunch').notNull().default(false),
  macroTargetsJson: text('macro_targets_json'),
  onboardingDone: bool('onboarding_done').notNull().default(false),
  updatedAt: integer('updated_at').notNull(),
});

export const recipes = sqliteTable(
  'recipes',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    source: text('source').notNull(),
    status: text('status').notNull().default('library'),
    inspiredByRecipeIdsJson: text('inspired_by_recipe_ids_json').notNull().default('[]'),
    generationMetaJson: text('generation_meta_json'),
    sourceRef: text('source_ref'),
    sourceUrl: text('source_url'),
    imageR2Key: text('image_r2_key'),
    servings: real('servings').notNull().default(4),
    prepMin: integer('prep_min').notNull().default(0),
    cookMin: integer('cook_min').notNull().default(0),
    kcal: real('kcal'),
    proteinG: real('protein_g'),
    carbsG: real('carbs_g'),
    fatG: real('fat_g'),
    nutritionEstimated: bool('nutrition_estimated').notNull().default(false),
    mealPrepFriendly: bool('meal_prep_friendly').notNull().default(false),
    keepsDays: integer('keeps_days').notNull().default(1),
    kidFriendly: bool('kid_friendly').notNull().default(false),
    favorite: bool('favorite').notNull().default(false),
    equipmentJson: text('equipment_json').notNull().default('[]'),
    cuisine: text('cuisine'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [index('idx_recipes_tenant').on(t.tenantId, t.status)],
);

export const recipeIngredients = sqliteTable(
  'recipe_ingredients',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    recipeId: text('recipe_id').notNull(),
    ingredientId: text('ingredient_id'),
    rawText: text('raw_text').notNull(),
    qty: real('qty'),
    unit: text('unit'),
    note: text('note'),
    optional: bool('optional').notNull().default(false),
    position: integer('position').notNull().default(0),
  },
  (t) => [index('idx_recipe_ingredients_tenant').on(t.tenantId, t.recipeId)],
);

export const recipeSteps = sqliteTable(
  'recipe_steps',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    recipeId: text('recipe_id').notNull(),
    position: integer('position').notNull(),
    text: text('text').notNull(),
    timerSec: integer('timer_sec'),
  },
  (t) => [index('idx_recipe_steps_tenant').on(t.tenantId, t.recipeId)],
);

export const recipeTags = sqliteTable(
  'recipe_tags',
  {
    tenantId: text('tenant_id').notNull(),
    recipeId: text('recipe_id').notNull(),
    tag: text('tag').notNull(),
  },
  (t) => [primaryKey({ columns: [t.recipeId, t.tag] }), index('idx_recipe_tags_tenant').on(t.tenantId)],
);

export const recipeRatings = sqliteTable(
  'recipe_ratings',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    recipeId: text('recipe_id').notNull(),
    memberId: text('member_id'),
    rating: integer('rating').notNull(),
    cookedAt: integer('cooked_at').notNull(),
  },
  (t) => [index('idx_recipe_ratings_tenant').on(t.tenantId, t.recipeId)],
);

export const tasteProfiles = sqliteTable('taste_profiles', {
  tenantId: text('tenant_id').primaryKey(),
  profileJson: text('profile_json').notNull().default('{"entries":[]}'),
  freeTextLikes: text('free_text_likes').notNull().default(''),
  updatedAt: integer('updated_at').notNull(),
});

export const planFeedback = sqliteTable(
  'plan_feedback',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    planEntryId: text('plan_entry_id'),
    recipeId: text('recipe_id'),
    action: text('action', { enum: ['swapped', 'removed', 'locked', 'cooked'] }).notNull(),
    reason: text('reason'),
    at: integer('at').notNull(),
  },
  (t) => [index('idx_plan_feedback_tenant').on(t.tenantId, t.at)],
);

export const tenantIngredientOverrides = sqliteTable(
  'tenant_ingredient_overrides',
  {
    tenantId: text('tenant_id').notNull(),
    ingredientId: text('ingredient_id').notNull(),
    bringName: text('bring_name'),
    packageSize: real('package_size'),
    packageUnit: text('package_unit'),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.ingredientId] })],
);

export const prices = sqliteTable(
  'prices',
  {
    tenantId: text('tenant_id').notNull(),
    store: text('store').notNull(),
    ingredientId: text('ingredient_id').notNull(),
    packageSize: real('package_size').notNull(),
    packageUnit: text('package_unit').notNull(),
    priceCents: integer('price_cents').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.store, t.ingredientId] })],
);

export const pantryItems = sqliteTable(
  'pantry_items',
  {
    tenantId: text('tenant_id').notNull(),
    ingredientId: text('ingredient_id').notNull(),
    alwaysInStock: bool('always_in_stock').notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.ingredientId] })],
);

export const mealPlans = sqliteTable(
  'meal_plans',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    weekStart: text('week_start').notNull(),
    seed: integer('seed').notNull(),
    status: text('status', { enum: ['draft', 'confirmed'] }).notNull().default('draft'),
    budgetCents: integer('budget_cents').notNull(),
    createdAt: integer('created_at').notNull(),
    confirmedAt: integer('confirmed_at'),
  },
  (t) => [uniqueIndex('idx_meal_plans_tenant_week').on(t.tenantId, t.weekStart)],
);

export const mealPlanEntries = sqliteTable(
  'meal_plan_entries',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    planId: text('plan_id').notNull(),
    date: text('date').notNull(),
    slot: text('slot').notNull(),
    recipeId: text('recipe_id').notNull(),
    servings: real('servings').notNull(),
    locked: bool('locked').notNull().default(false),
    cooked: bool('cooked').notNull().default(false),
    leftoverOf: text('leftover_of'),
    reason: text('reason'),
  },
  (t) => [index('idx_meal_plan_entries_tenant').on(t.tenantId, t.planId)],
);

export const shoppingLists = sqliteTable(
  'shopping_lists',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    planId: text('plan_id').notNull(),
    generatedAt: integer('generated_at').notNull(),
  },
  (t) => [uniqueIndex('idx_shopping_lists_tenant_plan').on(t.tenantId, t.planId)],
);

export const shoppingListItems = sqliteTable(
  'shopping_list_items',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    listId: text('list_id').notNull(),
    ingredientId: text('ingredient_id'),
    name: text('name').notNull(),
    qty: real('qty'),
    unit: text('unit'),
    category: text('category').notNull().default('other'),
    /** 0 = open, 1 = bought, 2 = already at home */
    checked: integer('checked').notNull().default(0),
    costCents: integer('cost_cents').notNull().default(0),
    sourceRecipeIdsJson: text('source_recipe_ids_json').notNull().default('[]'),
  },
  (t) => [index('idx_shopping_list_items_tenant').on(t.tenantId, t.listId)],
);

export const bringConnections = sqliteTable('bring_connections', {
  tenantId: text('tenant_id').primaryKey(),
  emailEnc: text('email_enc').notNull(),
  passwordEnc: text('password_enc').notNull(),
  userUuid: text('user_uuid'),
  listUuid: text('list_uuid'),
  listName: text('list_name'),
  tokenEnc: text('token_enc'),
  tokenExpiresAt: integer('token_expires_at'),
  autoSync: bool('auto_sync').notNull().default(true),
  pendingPlanId: text('pending_plan_id'),
  pendingSince: integer('pending_since'),
  retryCount: integer('retry_count').notNull().default(0),
  lastSyncedAt: integer('last_synced_at'),
  lastStatus: text('last_status'),
  lastMessage: text('last_message'),
});

export const bringSyncItems = sqliteTable(
  'bring_sync_items',
  {
    tenantId: text('tenant_id').notNull(),
    planId: text('plan_id').notNull(),
    bringName: text('bring_name').notNull(),
    specification: text('specification').notNull().default(''),
    syncedAt: integer('synced_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.planId, t.bringName] })],
);

export const bringSyncLog = sqliteTable(
  'bring_sync_log',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    at: integer('at').notNull(),
    status: text('status').notNull(),
    message: text('message').notNull().default(''),
  },
  (t) => [index('idx_bring_sync_log_tenant').on(t.tenantId, t.at)],
);

export const importJobs = sqliteTable(
  'import_jobs',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    kind: text('kind').notNull(),
    status: text('status').notNull(),
    inputR2KeysJson: text('input_r2_keys_json').notNull().default('[]'),
    resultJson: text('result_json'),
    error: text('error'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('idx_import_jobs_tenant').on(t.tenantId, t.createdAt)],
);

export const images = sqliteTable(
  'images',
  {
    tenantId: text('tenant_id').notNull(),
    key: text('key').notNull(),
    kind: text('kind').notNull(),
    contentType: text('content_type').notNull(),
    dataBase64: text('data_base64').notNull(),
    size: integer('size').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.key] }), index('idx_images_cleanup').on(t.kind, t.createdAt)],
);
