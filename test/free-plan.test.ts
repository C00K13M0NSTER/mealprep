import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { RecipeInput } from '../src/shared/schemas';
import type { PlanDto, RecipeCardDto, SettingsDto, ShoppingListDto, SwapAlternativeDto } from '../src/shared/types';
import { handleScheduled, runWeeklyPreparation, WEEKLY_CRON } from '../src/worker/cron';
import type { AppEnv } from '../src/worker/env';
import { app } from '../src/worker/index';
import { ALPHA_PIN, freshIp, ORIGIN } from './http';

/**
 * Cloudflare's free plan allows 50 D1 queries per invocation (a `batch()` counts once);
 * beyond that the request fails with "Too many API requests by single Worker invocation".
 * https://developers.cloudflare.com/d1/platform/limits/
 * These tests drive a household with a realistic amount of data through every heavy
 * endpoint and both cron jobs and count what each invocation sends to D1.
 */
const FREE_PLAN_D1_QUERIES = 50;
/** Half of the limit: head room for flows and data that go beyond this fixture. */
const BUDGET = 25;

function countingEnv(): { env: AppEnv; counter: { queries: number } } {
  const counter = { queries: 0 };
  const targets = new WeakMap<object, D1PreparedStatement>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const proxy = new Proxy(statement, {
      get(target, prop) {
        const value = Reflect.get(target, prop, target) as unknown;
        if (typeof value !== 'function') return value;
        const fn = value as (...args: unknown[]) => unknown;
        if (prop === 'bind') return (...args: unknown[]) => wrap(fn.apply(target, args) as D1PreparedStatement);
        if (prop === 'first' || prop === 'run' || prop === 'all' || prop === 'raw') {
          return (...args: unknown[]) => {
            counter.queries++;
            return fn.apply(target, args);
          };
        }
        return fn.bind(target);
      },
    });
    targets.set(proxy, statement);
    return proxy;
  };
  const real = env.DB;
  const db = {
    prepare: (query: string) => wrap(real.prepare(query)),
    batch: (statements: D1PreparedStatement[]) => {
      counter.queries++;
      return real.batch(statements.map((s) => targets.get(s) ?? s));
    },
    exec: (query: string) => {
      counter.queries++;
      return real.exec(query);
    },
    withSession: real.withSession.bind(real),
    dump: real.dump.bind(real),
  } as unknown as D1Database;
  return { env: { ...(env as unknown as AppEnv), DB: db }, counter };
}

const proteins = ['Hähnchenbrust', 'Rinderhackfleisch', 'Lachsfilet', 'Tofu', 'rote Linsen', 'Kichererbsen'];
const sides = ['Reis', 'Nudeln', 'Kartoffeln', 'Couscous', 'Gnocchi'];
const vegetables = ['Brokkoli', 'Paprika', 'Zucchini', 'Karotten', 'Spinat', 'Champignons'];

const libraryRecipe = (i: number): Partial<RecipeInput> & { title: string } => ({
  title: `Familiengericht ${i + 1}`,
  description: 'Schnell gemacht.',
  source: 'own',
  servings: 4,
  prepMin: 10,
  cookMin: 20,
  equipment: ['stove'],
  tags: ['Familie', 'Schnell'],
  favorite: i % 4 === 0,
  keepsDays: 3,
  mealPrepFriendly: i % 2 === 0,
  ingredients: [
    { rawText: proteins[i % proteins.length]!, qty: 500, unit: 'g' },
    { rawText: sides[i % sides.length]!, qty: 300, unit: 'g' },
    { rawText: vegetables[i % vegetables.length]!, qty: 400, unit: 'g' },
    { rawText: vegetables[(i + 2) % vegetables.length]!, qty: 300, unit: 'g' },
    { rawText: 'Zwiebel', qty: 1, unit: 'stk' },
    { rawText: 'Olivenöl', qty: 2, unit: 'el' },
    { rawText: 'Salz', qty: 1, unit: 'tl' },
  ] as RecipeInput['ingredients'],
  steps: [{ text: 'Alles vorbereiten.' }, { text: '15 Minuten garen.', timerSec: 900 }, { text: 'Abschmecken.' }] as RecipeInput['steps'],
});

describe('free plan budget', () => {
  it(`keeps every invocation below ${BUDGET} D1 queries`, async () => {
    const { env: counted, counter } = countingEnv();
    const ip = freshIp();
    let cookie = '';
    const used: [label: string, queries: number][] = [];

    async function call<T = unknown>(label: string, method: string, path: string, body?: unknown): Promise<T> {
      counter.queries = 0;
      const ctx = createExecutionContext();
      const res = await app.fetch(
        new Request(`${ORIGIN}${path}`, {
          method,
          headers: {
            'CF-Connecting-IP': ip,
            ...(cookie ? { Cookie: cookie } : {}),
            ...(method !== 'GET' ? { Origin: ORIGIN } : {}),
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        }),
        counted,
        ctx,
      );
      await waitOnExecutionContext(ctx);
      used.push([label, counter.queries]);
      if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${await res.text()}`);
      const setCookie = res.headers.get('Set-Cookie');
      if (setCookie) cookie = setCookie.split(';')[0] ?? '';
      return (res.headers.get('Content-Type') ?? '').includes('json') ? ((await res.json()) as T) : (undefined as T);
    }

    await call('login', 'POST', '/api/auth/login', { pin: ALPHA_PIN });
    await call('session', 'GET', '/api/auth/session');
    await call('settings patch', 'PATCH', '/api/settings', {
      stores: ['rewe', 'lidl'],
      mainStore: 'rewe',
      weeklyBudgetCents: 16000,
      cookDays: [0, 1, 2, 3, 4, 5, 6],
      equipment: ['stove', 'oven'],
      favoritesRatio: 50,
      leftoverLunch: true,
      onboardingDone: true,
    });
    for (const name of ['Anna', 'Ben', 'Mia']) {
      await call('member create', 'POST', '/api/members', { name, kind: name === 'Mia' ? 'child' : 'adult', portionFactor: name === 'Mia' ? 0.5 : 1 });
    }
    await call('settings get', 'GET', '/api/settings');
    await call('catalog', 'GET', '/api/catalog');

    let recipeId = '';
    for (let i = 0; i < 30; i++) recipeId = (await call<{ id: string }>('recipe create', 'POST', '/api/recipes', libraryRecipe(i))).id;
    await call('recipe update', 'PUT', `/api/recipes/${recipeId}`, { ...libraryRecipe(29), title: 'Familiengericht 30b' });
    await call('recipe list', 'GET', '/api/recipes');
    await call('recipe detail', 'GET', `/api/recipes/${recipeId}`);
    await call('recipe favorite', 'POST', `/api/recipes/${recipeId}/favorite`, { favorite: true });

    const WEEK = '2026-12-07';
    // The very first plan also has to invent new dishes for the household.
    const { plan } = await call<{ plan: PlanDto }>('plan generate (first)', 'POST', `/api/plans/${WEEK}/generate`);
    expect(plan.entries.length).toBeGreaterThanOrEqual(7);
    await call('plan get', 'GET', `/api/plans/${WEEK}`);
    await call('plan generate (again)', 'POST', `/api/plans/${WEEK}/generate`);
    const current = (await call<{ plan: PlanDto }>('plan get', 'GET', `/api/plans/${WEEK}`)).plan;
    const entry = current.entries.find((e) => !e.leftoverOf)!;
    const { alternatives } = await call<{ alternatives: SwapAlternativeDto[] }>('alternatives', 'POST', `/api/entries/${entry.id}/alternatives`, {});
    await call('alternatives with wish', 'POST', `/api/entries/${entry.id}/alternatives`, { wish: 'etwas mit Nudeln' });
    await call('swap', 'POST', `/api/entries/${entry.id}/swap`, { recipeId: alternatives[0]!.recipe.id });
    const other = current.entries.find((e) => !e.leftoverOf && e.id !== entry.id)!;
    await call('entry patch', 'PATCH', `/api/entries/${other.id}`, { locked: true, servings: 5 });
    await call('entry cooked', 'POST', `/api/entries/${other.id}/cooked`, { rating: 1 });
    await call('plan confirm', 'POST', `/api/plans/${WEEK}/confirm`);
    const { list } = await call<{ list: ShoppingListDto }>('shopping get', 'GET', `/api/shopping/${WEEK}`);
    expect(list.items.length).toBeGreaterThan(10);
    await call('shopping check', 'PATCH', `/api/shopping/items/${list.items[0]!.id}`, { checked: 1 });
    await call('shopping add', 'POST', `/api/shopping/${WEEK}/items`, { name: 'Küchenrolle' });
    await call('prep session', 'GET', `/api/plans/${WEEK}/prep`);
    await call('nutrition', 'GET', `/api/plans/${WEEK}/nutrition`);
    await call('taste profile', 'GET', '/api/taste');
    await call('suggestions generate', 'POST', '/api/suggestions/generate');
    const pool = await call<RecipeCardDto[]>('suggestion list', 'GET', '/api/recipes?status=suggested');
    await call('adopt suggestion', 'POST', `/api/recipes/${pool[0]!.id}/adopt`);
    const anna = (await call<SettingsDto>('settings get', 'GET', '/api/settings')).members.find((m) => m.name === 'Anna')!;
    const fitnessProfile = { sex: 'female', age: 34, heightCm: 168, weightKg: 64, activity: 'light', goal: 'lose', pace: 'normal', proteinTargetG: null, meals: ['breakfast', 'lunch', 'snack', 'dinner'] };
    await call('fitness save', 'PUT', `/api/fitness/${anna.id}?week=${WEEK}`, fitnessProfile);
    await call('fitness get', 'GET', `/api/fitness/${anna.id}?week=${WEEK}`);
    await call('fitness swap', 'POST', `/api/fitness/${anna.id}/swap`, { date: WEEK, slot: 'breakfast' });
    await call('fitness shopping', 'POST', `/api/fitness/${anna.id}/shopping`, { weekStart: WEEK });
    await call('shopping get', 'GET', `/api/shopping/${WEEK}`);
    await call('bring status', 'GET', '/api/bring');
    await call('recipe delete', 'DELETE', `/api/recipes/${recipeId}`);

    for (const cron of [WEEKLY_CRON, '*/5 * * * *']) {
      counter.queries = 0;
      await handleScheduled({ cron, scheduledTime: Date.now(), noRetry() {} } as ScheduledController, counted);
      used.push([`cron ${cron}`, counter.queries]);
    }
    // The expensive case of the weekly run: refill the pool and draft a plan for a week that has none.
    counter.queries = 0;
    const prepared = await runWeeklyPreparation(counted, '2026-12-19', 10);
    expect(prepared).toEqual([{ tenant: 'alpha', ok: true }]);
    used.push(['weekly preparation of a household', counter.queries]);

    const worst = new Map<string, number>();
    for (const [label, queries] of used) worst.set(label, Math.max(worst.get(label) ?? 0, queries));
    const report = [...worst].sort((a, b) => b[1] - a[1]).map(([label, queries]) => `${String(queries).padStart(3)}  ${label}`);
    console.log(`D1 queries per invocation (free plan limit ${FREE_PLAN_D1_QUERIES}):\n${report.join('\n')}`);
    const over = [...worst].filter(([, queries]) => queries > BUDGET).map(([label, queries]) => `${label}: ${queries}`);
    expect(over).toEqual([]);
  });
});
