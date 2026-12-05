/**
 * Local development seed (`npm run seed:local`):
 *   1. creates .dev.vars with random secrets and a random PIN if it does not exist,
 *   2. applies all D1 migrations to the local database (includes the ingredient catalog),
 *   3. creates the demo household from TENANT_BOOTSTRAP and fills it with demo recipes.
 * It only ever touches the local database in .wrangler/.
 */
import { execSync } from 'node:child_process';
import { pbkdf2Sync, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CATALOG } from './catalog';
import { DEMO_RECIPES } from './demo-recipes';

const root = fileURLToPath(new URL('..', import.meta.url));
const devVarsPath = `${root}.dev.vars`;
const DEMO_MARKER = 'Demo-Rezept';

const q = (value: string | null) => (value === null ? 'NULL' : `'${value.replace(/'/g, "''")}'`);
const b64url = (buffer: Buffer) => buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function ensureDevVars(): void {
  if (existsSync(devVarsPath)) return;
  const pin = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const lines = [
    '# Local development secrets. Never commit this file.',
    `TENANT_BOOTSTRAP=${JSON.stringify([{ slug: 'demo', name: 'Demo-Haushalt', pin }])}`,
    `SESSION_SECRET=${b64url(randomBytes(32))}`,
    `DATA_ENCRYPTION_KEY=${b64url(randomBytes(32))}`,
    '# Without an AI key the built-in generator creates new suggestions.',
    'LLM_PROVIDER=builtin',
    '',
  ];
  writeFileSync(devVarsPath, lines.join('\n'), 'utf8');
  console.log('Created .dev.vars with random secrets. Your local PIN is inside that file (TENANT_BOOTSTRAP).');
}

function readBootstrap(): { slug: string; name: string; pin: string }[] {
  const line = readFileSync(devVarsPath, 'utf8')
    .split(/\r?\n/)
    .find((l) => l.startsWith('TENANT_BOOTSTRAP='));
  if (!line) throw new Error('TENANT_BOOTSTRAP is missing in .dev.vars');
  return JSON.parse(line.slice('TENANT_BOOTSTRAP='.length).trim());
}

function wrangler(args: string[]): string {
  // All arguments are fixed strings from this file, never user input.
  return execSync(`npx wrangler ${args.join(' ')}`, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function hashPin(pin: string): { hash: string; salt: string } {
  const salt = randomBytes(16);
  // Same parameters and format as src/worker/crypto.ts (PBKDF2-SHA256, 256 bit, `<rounds>.<hash>`).
  return { hash: `10000.${b64url(pbkdf2Sync(pin, salt, 10_000, 32, 'sha256'))}`, salt: b64url(salt) };
}

ensureDevVars();
const [tenant] = readBootstrap();
if (!tenant) throw new Error('TENANT_BOOTSTRAP contains no tenant');

console.log('Applying migrations to the local D1 database …');
wrangler(['d1', 'migrations', 'apply', 'mealprep', '--local']);

const known = new Set(CATALOG.map((c) => c.id));
const { hash, salt } = hashPin(tenant.pin);
const now = Date.now();
const tenantIdSql = `(SELECT id FROM tenants WHERE slug = ${q(tenant.slug)})`;

const sql: string[] = [
  // Created only if missing; the worker's bootstrap keeps the PIN in sync afterwards.
  `INSERT OR IGNORE INTO tenants (id, slug, name, pin_hash, pin_salt, bootstrap_fingerprint, created_at) VALUES (${q(randomUUID())}, ${q(tenant.slug)}, ${q(tenant.name)}, ${q(hash)}, ${q(salt)}, NULL, ${now});`,
  // Re-running the seed replaces the demo recipes instead of duplicating them.
  `DELETE FROM recipe_ingredients WHERE tenant_id = ${tenantIdSql} AND recipe_id IN (SELECT id FROM recipes WHERE tenant_id = ${tenantIdSql} AND source_ref = ${q(DEMO_MARKER)});`,
  `DELETE FROM recipe_steps WHERE tenant_id = ${tenantIdSql} AND recipe_id IN (SELECT id FROM recipes WHERE tenant_id = ${tenantIdSql} AND source_ref = ${q(DEMO_MARKER)});`,
  `DELETE FROM recipe_tags WHERE tenant_id = ${tenantIdSql} AND recipe_id IN (SELECT id FROM recipes WHERE tenant_id = ${tenantIdSql} AND source_ref = ${q(DEMO_MARKER)});`,
  `DELETE FROM recipes WHERE tenant_id = ${tenantIdSql} AND source_ref = ${q(DEMO_MARKER)};`,
];

for (const recipe of DEMO_RECIPES) {
  const id = randomUUID();
  sql.push(
    `INSERT INTO recipes (id, tenant_id, title, description, source, status, source_ref, servings, prep_min, cook_min, nutrition_estimated, meal_prep_friendly, keeps_days, kid_friendly, favorite, equipment_json, cuisine, created_at, updated_at) VALUES (` +
      [
        q(id),
        tenantIdSql,
        q(recipe.title),
        q(recipe.description),
        q('own'),
        q('library'),
        q(DEMO_MARKER),
        recipe.servings,
        recipe.prepMin,
        recipe.cookMin,
        1,
        recipe.mealPrepFriendly ? 1 : 0,
        recipe.keepsDays,
        recipe.kidFriendly ? 1 : 0,
        recipe.favorite ? 1 : 0,
        q(JSON.stringify(recipe.equipment)),
        q(recipe.cuisine),
        now,
        now,
      ].join(', ') +
      ');',
  );
  recipe.ingredients.forEach((ing, position) => {
    if (!known.has(ing.ingredientId)) throw new Error(`Unknown ingredient "${ing.ingredientId}" in "${recipe.title}"`);
    const name = CATALOG.find((c) => c.id === ing.ingredientId)?.name ?? ing.ingredientId;
    sql.push(
      `INSERT INTO recipe_ingredients (id, tenant_id, recipe_id, ingredient_id, raw_text, qty, unit, note, optional, position) VALUES (${q(randomUUID())}, ${tenantIdSql}, ${q(id)}, ${q(ing.ingredientId)}, ${q(name)}, ${ing.qty}, ${q(ing.unit)}, ${q(ing.note ?? null)}, 0, ${position});`,
    );
  });
  recipe.steps.forEach((step, position) => {
    sql.push(
      `INSERT INTO recipe_steps (id, tenant_id, recipe_id, position, text, timer_sec) VALUES (${q(randomUUID())}, ${tenantIdSql}, ${q(id)}, ${position}, ${q(step.text)}, ${step.timerSec ?? 'NULL'});`,
    );
  });
  for (const tag of new Set(recipe.tags)) {
    sql.push(`INSERT INTO recipe_tags (tenant_id, recipe_id, tag) VALUES (${tenantIdSql}, ${q(id)}, ${q(tag)});`);
  }
}

mkdirSync(`${root}.wrangler`, { recursive: true });
const seedFile = `${root}.wrangler/seed-local.sql`;
writeFileSync(seedFile, sql.join('\n') + '\n', 'utf8');
wrangler(['d1', 'execute', 'mealprep', '--local', '--file', '.wrangler/seed-local.sql']);
console.log(`Seeded household "${tenant.name}" with ${DEMO_RECIPES.length} demo recipes.`);
console.log('Start the app with `npm run dev` and log in with the PIN from .dev.vars.');
