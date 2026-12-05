-- Initial schema. Every business table carries tenant_id (CLAUDE.md §3);
-- ingredients_catalog and auth_throttle are global.

CREATE TABLE tenants (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  bootstrap_fingerprint TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE auth_throttle (
  key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE ingredients_catalog (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  synonyms_json TEXT NOT NULL DEFAULT '[]',
  category TEXT NOT NULL,
  default_unit TEXT NOT NULL,
  bring_name TEXT NOT NULL,
  kcal_100g REAL NOT NULL DEFAULT 0,
  protein_100g REAL NOT NULL DEFAULT 0,
  carbs_100g REAL NOT NULL DEFAULT 0,
  fat_100g REAL NOT NULL DEFAULT 0,
  tags_json TEXT NOT NULL DEFAULT '[]',
  grams_per_piece REAL,
  role TEXT NOT NULL DEFAULT 'other',
  pantry_default INTEGER NOT NULL DEFAULT 0,
  package_size REAL NOT NULL DEFAULT 1,
  package_unit TEXT NOT NULL DEFAULT 'g',
  price_cents INTEGER NOT NULL DEFAULT 0,
  season_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE members (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('adult', 'child')),
  portion_factor REAL NOT NULL DEFAULT 1,
  avatar TEXT,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_members_tenant ON members (tenant_id);

CREATE TABLE member_preferences (
  member_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  dislikes_json TEXT NOT NULL DEFAULT '[]',
  allergies_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX idx_member_preferences_tenant ON member_preferences (tenant_id);

CREATE TABLE tenant_settings (
  tenant_id TEXT PRIMARY KEY,
  stores_json TEXT NOT NULL DEFAULT '[]',
  main_store TEXT,
  weekly_budget_cents INTEGER NOT NULL DEFAULT 9000,
  diet TEXT NOT NULL DEFAULT 'omnivore',
  restrictions_json TEXT NOT NULL DEFAULT '[]',
  allergies_json TEXT NOT NULL DEFAULT '[]',
  goals_json TEXT NOT NULL DEFAULT '[]',
  cook_days_json TEXT NOT NULL DEFAULT '[0,1,2,3,4]',
  meal_slots_json TEXT NOT NULL DEFAULT '{}',
  equipment_json TEXT NOT NULL DEFAULT '["stove","oven"]',
  source_weights_json TEXT NOT NULL DEFAULT '{}',
  kid_friendly INTEGER NOT NULL DEFAULT 0,
  planner_weights_json TEXT NOT NULL DEFAULT '{}',
  favorites_ratio INTEGER NOT NULL DEFAULT 60,
  inspired_by_json TEXT NOT NULL DEFAULT '{"sources":[],"recipeIds":[]}',
  max_time_weekday INTEGER,
  max_time_weekend INTEGER,
  leftover_lunch INTEGER NOT NULL DEFAULT 0,
  macro_targets_json TEXT,
  onboarding_done INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE recipes (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'library',
  inspired_by_recipe_ids_json TEXT NOT NULL DEFAULT '[]',
  generation_meta_json TEXT,
  source_ref TEXT,
  source_url TEXT,
  image_r2_key TEXT,
  servings REAL NOT NULL DEFAULT 4,
  prep_min INTEGER NOT NULL DEFAULT 0,
  cook_min INTEGER NOT NULL DEFAULT 0,
  kcal REAL,
  protein_g REAL,
  carbs_g REAL,
  fat_g REAL,
  nutrition_estimated INTEGER NOT NULL DEFAULT 0,
  meal_prep_friendly INTEGER NOT NULL DEFAULT 0,
  keeps_days INTEGER NOT NULL DEFAULT 1,
  kid_friendly INTEGER NOT NULL DEFAULT 0,
  favorite INTEGER NOT NULL DEFAULT 0,
  equipment_json TEXT NOT NULL DEFAULT '[]',
  cuisine TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_recipes_tenant ON recipes (tenant_id, status);

CREATE TABLE recipe_ingredients (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  ingredient_id TEXT,
  raw_text TEXT NOT NULL,
  qty REAL,
  unit TEXT,
  note TEXT,
  optional INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_recipe_ingredients_tenant ON recipe_ingredients (tenant_id, recipe_id);

CREATE TABLE recipe_steps (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  text TEXT NOT NULL,
  timer_sec INTEGER
);
CREATE INDEX idx_recipe_steps_tenant ON recipe_steps (tenant_id, recipe_id);

CREATE TABLE recipe_tags (
  tenant_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  tag TEXT NOT NULL,
  PRIMARY KEY (recipe_id, tag)
);
CREATE INDEX idx_recipe_tags_tenant ON recipe_tags (tenant_id);

CREATE TABLE recipe_ratings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  member_id TEXT,
  rating INTEGER NOT NULL,
  cooked_at INTEGER NOT NULL
);
CREATE INDEX idx_recipe_ratings_tenant ON recipe_ratings (tenant_id, recipe_id);

CREATE TABLE taste_profiles (
  tenant_id TEXT PRIMARY KEY,
  profile_json TEXT NOT NULL DEFAULT '{"entries":[]}',
  free_text_likes TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE TABLE plan_feedback (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  plan_entry_id TEXT,
  recipe_id TEXT,
  action TEXT NOT NULL CHECK (action IN ('swapped', 'removed', 'locked', 'cooked')),
  reason TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX idx_plan_feedback_tenant ON plan_feedback (tenant_id, at);

CREATE TABLE tenant_ingredient_overrides (
  tenant_id TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  bring_name TEXT,
  package_size REAL,
  package_unit TEXT,
  PRIMARY KEY (tenant_id, ingredient_id)
);

CREATE TABLE prices (
  tenant_id TEXT NOT NULL,
  store TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  package_size REAL NOT NULL,
  package_unit TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, store, ingredient_id)
);

CREATE TABLE pantry_items (
  tenant_id TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  always_in_stock INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, ingredient_id)
);

CREATE TABLE meal_plans (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  week_start TEXT NOT NULL,
  seed INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed')),
  budget_cents INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  confirmed_at INTEGER
);
CREATE UNIQUE INDEX idx_meal_plans_tenant_week ON meal_plans (tenant_id, week_start);

CREATE TABLE meal_plan_entries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  date TEXT NOT NULL,
  slot TEXT NOT NULL,
  recipe_id TEXT NOT NULL,
  servings REAL NOT NULL,
  locked INTEGER NOT NULL DEFAULT 0,
  cooked INTEGER NOT NULL DEFAULT 0,
  leftover_of TEXT,
  reason TEXT
);
CREATE INDEX idx_meal_plan_entries_tenant ON meal_plan_entries (tenant_id, plan_id);

CREATE TABLE shopping_lists (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  generated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_shopping_lists_tenant_plan ON shopping_lists (tenant_id, plan_id);

CREATE TABLE shopping_list_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  list_id TEXT NOT NULL,
  ingredient_id TEXT,
  name TEXT NOT NULL,
  qty REAL,
  unit TEXT,
  category TEXT NOT NULL DEFAULT 'other',
  checked INTEGER NOT NULL DEFAULT 0,
  cost_cents INTEGER NOT NULL DEFAULT 0,
  source_recipe_ids_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX idx_shopping_list_items_tenant ON shopping_list_items (tenant_id, list_id);

CREATE TABLE bring_connections (
  tenant_id TEXT PRIMARY KEY,
  email_enc TEXT NOT NULL,
  password_enc TEXT NOT NULL,
  user_uuid TEXT,
  list_uuid TEXT,
  list_name TEXT,
  token_enc TEXT,
  token_expires_at INTEGER,
  auto_sync INTEGER NOT NULL DEFAULT 1,
  pending_plan_id TEXT,
  pending_since INTEGER,
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_synced_at INTEGER,
  last_status TEXT,
  last_message TEXT
);

CREATE TABLE bring_sync_items (
  tenant_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  bring_name TEXT NOT NULL,
  specification TEXT NOT NULL DEFAULT '',
  synced_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, plan_id, bring_name)
);

CREATE TABLE bring_sync_log (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  status TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_bring_sync_log_tenant ON bring_sync_log (tenant_id, at);

CREATE TABLE import_jobs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  input_r2_keys_json TEXT NOT NULL DEFAULT '[]',
  result_json TEXT,
  error TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_import_jobs_tenant ON import_jobs (tenant_id, created_at);
