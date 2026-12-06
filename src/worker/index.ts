import { Hono } from 'hono';
import { csrf } from 'hono/csrf';
import { handleScheduled } from './cron';
import { createDb } from './db/client';
import { generatedSessionSecret } from './db/global';
import { ensureMigrated } from './db/migrate';
import type { AppContext, AppEnv } from './env';
import { handleError, HttpError } from './middleware/errors';
import { requireTenant, resolveTenant } from './middleware/tenant';
import { authRoutes } from './routes/auth';
import { bringRoutes } from './routes/bring';
import { exportRoutes } from './routes/export';
import { importRoutes } from './routes/import';
import { fitnessRoutes } from './routes/fitness';
import { planRoutes } from './routes/plans';
import { recipeRoutes } from './routes/recipes';
import { settingsRoutes } from './routes/settings';
import { shoppingRoutes } from './routes/shopping';
import { setupStatus } from './services/auth';

const app = new Hono<AppContext>();

app.onError(handleError);

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('X-Frame-Options', 'DENY');
});

// ---------------------------------------------------------------- public routes
// Reports which settings reached the worker (states, never values), so a setup can be checked.
app.get('/health', (c) => c.json({ ok: true, setup: setupStatus(c.env) }));

/**
 * Fail closed on weak secrets: SESSION_SECRET and DATA_ENCRYPTION_KEY are optional, but a
 * configured value that is too short would give a false sense of protection, so nothing
 * but /health is served until it is fixed or removed.
 */
const MIN_SECRET_LENGTH = 16;
const OPTIONAL_SECRETS = ['SESSION_SECRET', 'DATA_ENCRYPTION_KEY'] as const;

/** What is wrong with the configured secrets – names only, never a value. */
function secretProblems(env: AppEnv): string[] {
  return OPTIONAL_SECRETS.flatMap((name) => {
    const value: unknown = env[name];
    if (value === undefined || value === null || value === '') return [];
    return typeof value !== 'string' || value.length < MIN_SECRET_LENGTH
      ? [`${name} ist zu kurz (mindestens ${MIN_SECRET_LENGTH} Zeichen)`]
      : [];
  });
}

app.use('*', async (c, next) => {
  const isApi = new URL(c.req.url).pathname.startsWith('/api/');
  const unavailable = (message: string, code: string) => (isApi ? c.json({ error: message, code }, 503) : c.text(message, 503));

  const problems = secretProblems(c.env);
  if (problems.length) {
    console.error(JSON.stringify({ level: 'error', message: 'configured secrets are too short', problems }));
    return unavailable(
      `Die App ist noch nicht fertig eingerichtet: ${problems.join(', ')}. ` +
        'Den Wert im Cloudflare-Dashboard beim Worker unter „Settings → Variables and Secrets" verlängern oder die Variable löschen.',
      'not_configured',
    );
  }
  // Bring the database schema up to date before anything touches it (no-op once applied).
  try {
    await ensureMigrated(c.env.DB);
    if (!c.env.SESSION_SECRET) c.env = { ...c.env, SESSION_SECRET: await generatedSessionSecret(createDb(c.env.DB)) };
  } catch (error) {
    console.error(JSON.stringify({ level: 'error', message: 'database migration failed', detail: error instanceof Error ? error.message.slice(0, 300) : 'unknown' }));
    return unavailable('Die Datenbank konnte nicht vorbereitet werden. Bitte versuche es gleich noch einmal.', 'database_unavailable');
  }
  return next();
});

app.route('/', exportRoutes);

// ---------------------------------------------------------------- API
app.use('/api/*', csrf());
app.use('/api/*', async (c, next) => {
  await next();
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
});
app.route('/api/auth', authRoutes);

const api = new Hono<AppContext>();
api.use('*', requireTenant);
api.route('/', settingsRoutes);
api.route('/', recipeRoutes);
api.route('/', importRoutes);
api.route('/', planRoutes);
api.route('/', fitnessRoutes);
api.route('/', shoppingRoutes);
api.route('/', bringRoutes);
api.all('*', () => {
  throw new HttpError(404, 'Diese Funktion gibt es nicht.', 'not_found');
});
app.route('/api', api);

// ---------------------------------------------------------------- app shell and static files
/** Paths that never need a PIN (CLAUDE.md §4): the login page and static files without household data. */
const PUBLIC_PATHS = /^\/(login|assets\/.*|icons\/.*|manifest\.webmanifest|sw\.js|favicon\.svg|robots\.txt)$/;
/** Module requests of the Vite dev server; they only exist during `npm run dev`. */
const DEV_PATHS = /^\/(@vite|@id|@fs|@react-refresh|src\/|node_modules\/)/;

app.all('*', async (c) => {
  const path = new URL(c.req.url).pathname;
  // `import.meta.env` only exists in Vite builds; a plain wrangler build must not break here.
  const isDev = (import.meta as { env?: { DEV?: boolean } }).env?.DEV === true;
  const isPublic = PUBLIC_PATHS.test(path) || (isDev && DEV_PATHS.test(path));
  if (!isPublic && !(await resolveTenant(c))) return c.redirect('/login', 302);
  return c.env.ASSETS.fetch(c.req.raw);
});

export default {
  fetch: app.fetch,
  scheduled: (controller: ScheduledController, env: AppEnv, ctx: ExecutionContext) => {
    ctx.waitUntil(handleScheduled(controller, env));
  },
} satisfies ExportedHandler<AppEnv>;

export { app };
