-- Values the app keeps for itself. Today: the session signing key that is generated on
-- first use when no SESSION_SECRET is configured, so a PIN is all a new setup needs.
CREATE TABLE app_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
