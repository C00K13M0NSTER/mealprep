import { env, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { applyMigrations, splitStatements } from '../src/worker/db/migrate';
import { MIGRATIONS } from '../src/worker/db/migrations.generated';

describe('splitStatements', () => {
  it('splits on semicolons but not inside string literals or comments', () => {
    const sql = `-- header; with a semicolon
CREATE TABLE a (
  kind TEXT CHECK (kind IN ('x', 'y')) -- trailing; comment
);
INSERT INTO a VALUES ('semi;colon'), ('it''s; quoted'), ('--not a comment');

  `;
    expect(splitStatements(sql)).toEqual([
      "CREATE TABLE a (\n  kind TEXT CHECK (kind IN ('x', 'y')) \n)",
      "INSERT INTO a VALUES ('semi;colon'), ('it''s; quoted'), ('--not a comment')",
    ]);
    expect(splitStatements('  \n-- only a comment\n')).toEqual([]);
    expect(splitStatements('SELECT 1')).toEqual(['SELECT 1']);
  });
});

describe('bundled migrations', () => {
  it('are in sync with the files in migrations/ (run `npm run seed:build` if this fails)', () => {
    // TEST_MIGRATIONS is read from the migrations folder by the test runner.
    expect(MIGRATIONS.map((m) => m.name)).toEqual(env.TEST_MIGRATIONS.map((m) => m.name));
    // Wrangler's reader keeps SQL comments inside the statements, ours drops them.
    const normalize = (statements: string[]) =>
      statements.map((s) => s.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').trim().replace(/;$/, '').trim());
    for (const [index, migration] of MIGRATIONS.entries()) {
      expect(normalize(splitStatements(migration.sql)), migration.name).toEqual(normalize(env.TEST_MIGRATIONS[index]!.queries));
    }
  });

  it('stay small enough for the worker to apply them within D1 limits', () => {
    for (const migration of MIGRATIONS) {
      const statements = splitStatements(migration.sql);
      expect(statements.length, migration.name).toBeLessThanOrEqual(45);
      for (const statement of statements) expect(statement.length).toBeLessThan(90_000);
    }
  });
});

describe('applyMigrations', () => {
  it("does nothing when everything is applied and agrees with wrangler's bookkeeping", async () => {
    expect(await applyMigrations(env.DB)).toEqual([]);
    const rows = await env.DB.prepare('SELECT name FROM d1_migrations ORDER BY id').all<{ name: string }>();
    expect(rows.results.map((r) => r.name)).toEqual(MIGRATIONS.map((m) => m.name));
  });

  it('applies pending migrations once, in order, and records them', async () => {
    const pending = [
      ...MIGRATIONS,
      { name: '9001_test_a.sql', sql: "CREATE TABLE zz_migrate_a (tenant_id TEXT NOT NULL, v TEXT); INSERT INTO zz_migrate_a VALUES ('t', 'a;b');" },
      { name: '9002_test_b.sql', sql: 'ALTER TABLE zz_migrate_a ADD COLUMN extra TEXT;' },
    ];
    try {
      expect(await applyMigrations(env.DB, pending)).toEqual(['9001_test_a.sql', '9002_test_b.sql']);
      expect(await applyMigrations(env.DB, pending)).toEqual([]);
      expect(await env.DB.prepare('SELECT v, extra FROM zz_migrate_a').first()).toEqual({ v: 'a;b', extra: null });
    } finally {
      await env.DB.batch([
        env.DB.prepare('DROP TABLE IF EXISTS zz_migrate_a'),
        env.DB.prepare("DELETE FROM d1_migrations WHERE name LIKE '900%'"),
      ]);
    }
  });

  it('rolls a failing migration back completely and does not record it', async () => {
    const broken = [{ name: '9003_broken.sql', sql: 'CREATE TABLE zz_migrate_broken (tenant_id TEXT NOT NULL); INSERT INTO does_not_exist VALUES (1);' }];
    await expect(applyMigrations(env.DB, broken)).rejects.toThrow();
    expect(await env.DB.prepare("SELECT name FROM sqlite_master WHERE name = 'zz_migrate_broken'").first()).toBeNull();
    expect(await env.DB.prepare("SELECT name FROM d1_migrations WHERE name = '9003_broken.sql'").first()).toBeNull();
  });

  it('builds the complete schema on an empty database, as on a first deploy', async () => {
    // Simulate a fresh database: drop everything the migrations created.
    const tables = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
    ).all<{ name: string }>();
    const before = tables.results.map((t) => t.name).sort();
    await env.DB.batch(before.map((name) => env.DB.prepare(`DROP TABLE "${name}"`)));

    expect(await applyMigrations(env.DB)).toEqual(MIGRATIONS.map((m) => m.name));
    const after = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
    ).all<{ name: string }>();
    expect(after.results.map((t) => t.name).sort()).toEqual(before);
    const catalog = await env.DB.prepare('SELECT COUNT(*) AS n FROM ingredients_catalog').first<{ n: number }>();
    expect(catalog?.n).toBeGreaterThan(150);

    // …and the app works on it right away.
    const res = await SELF.fetch('https://mealprep.test/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://mealprep.test', 'CF-Connecting-IP': '198.51.100.7' },
      body: JSON.stringify({ pin: '135790' }),
    });
    expect(res.status).toBe(200);
  });
});
