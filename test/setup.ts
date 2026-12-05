import { applyD1Migrations, env } from 'cloudflare:test';

// Runs once per test file: the schema and the global ingredient catalog.
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
