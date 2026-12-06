-- Fitness profile of a person: body data for the calculator, the chosen protein target
-- and which suggestion was swapped on which day. One row per member.
CREATE TABLE member_fitness (
  member_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  profile_json TEXT NOT NULL,
  plan_seed INTEGER NOT NULL DEFAULT 1,
  swaps_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_member_fitness_tenant ON member_fitness (tenant_id);
