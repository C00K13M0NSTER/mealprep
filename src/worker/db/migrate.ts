import { MIGRATIONS, type Migration } from './migrations.generated';

/**
 * Applies pending D1 migrations from inside the worker.
 *
 * `wrangler d1 migrations apply` stays the tool for creating and running migrations by
 * hand or in CI, but not every deploy path runs it (Cloudflare's Git integration only
 * runs `wrangler deploy`), and on the very first deploy the database does not exist
 * before the worker does. Applying what is pending at startup makes every path safe.
 * Bookkeeping uses wrangler's own `d1_migrations` table, so both stay in agreement.
 */

const MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS d1_migrations(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE,
  applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
)`;

/** Splits a migration file into statements; semicolons inside string literals and comments are left alone. */
export function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inString = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i] as string;
    if (inString) {
      current += ch;
      if (ch === "'") {
        // '' is an escaped quote inside a string literal
        if (sql[i + 1] === "'") current += sql[++i];
        else inString = false;
      }
      continue;
    }
    if (ch === "'") {
      inString = true;
      current += ch;
    } else if (ch === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      current += '\n';
    } else if (ch === ';') {
      if (current.trim()) statements.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

/** Applies every migration that is not recorded yet, in order. Returns the names it applied. */
export async function applyMigrations(d1: D1Database, migrations: readonly Migration[] = MIGRATIONS): Promise<string[]> {
  await d1.prepare(MIGRATIONS_TABLE).run();
  const done = new Set((await d1.prepare('SELECT name FROM d1_migrations').all<{ name: string }>()).results.map((r) => r.name));
  const applied: string[] = [];
  for (const migration of migrations) {
    if (done.has(migration.name)) continue;
    try {
      // One atomic batch: recording the migration and running it succeed or fail together.
      await d1.batch([
        d1.prepare('INSERT INTO d1_migrations (name) VALUES (?)').bind(migration.name),
        ...splitStatements(migration.sql).map((statement) => d1.prepare(statement)),
      ]);
      applied.push(migration.name);
    } catch (error) {
      // Another isolate was faster: its batch recorded the name first, ours rolled back.
      const recorded = await d1.prepare('SELECT 1 FROM d1_migrations WHERE name = ?').bind(migration.name).first();
      if (!recorded) throw error;
    }
  }
  return applied;
}

let ready: Promise<void> | null = null;

/** Runs the check once per isolate; a failed attempt is retried on the next request. */
export function ensureMigrated(d1: D1Database): Promise<void> {
  ready ??= applyMigrations(d1).then(
    (applied) => {
      if (applied.length) console.log(JSON.stringify({ level: 'info', message: 'applied migrations', applied }));
    },
    (error: unknown) => {
      ready = null;
      throw error;
    },
  );
  return ready;
}
