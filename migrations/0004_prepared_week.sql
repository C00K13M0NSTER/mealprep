-- Week (its Monday) the weekly preparation last ran for a household. The cron prepares
-- one household per run so that each run stays within the free plan's limits; this
-- column tells the next run who is still waiting.
ALTER TABLE tenants ADD COLUMN prepared_week TEXT;
