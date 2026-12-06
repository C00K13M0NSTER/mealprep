-- Postal code of the household and the branch it shops at per chain
-- (found through the nearby-market search, CLAUDE.md §6.1 step 1).
ALTER TABLE tenant_settings ADD COLUMN postal_code TEXT;
ALTER TABLE tenant_settings ADD COLUMN store_branches_json TEXT NOT NULL DEFAULT '{}';
