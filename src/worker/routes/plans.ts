import { Hono } from 'hono';
import { z } from 'zod';
import { cookedSchema, entryAddSchema, entryPatchSchema, swapRequestSchema } from '../../shared/schemas';
import { createDb } from '../db/client';
import type { AppContext } from '../env';
import { syncPlanToBring } from '../integrations/bring/sync';
import { parseBody } from '../middleware/errors';
import { loadHousehold } from '../services/household';
import {
  addEntry,
  applySwap,
  clearPlan,
  confirmPlan,
  generatePlan,
  getPlan,
  markCooked,
  nutritionByDay,
  patchEntry,
  prepSession,
  removeEntry,
  swapAlternatives,
} from '../services/plans';
import { refreshTasteProfile } from '../services/suggestions';

export const planRoutes = new Hono<AppContext>();

planRoutes.get('/plans/:weekStart', async (c) => {
  return c.json({ plan: await getPlan(createDb(c.env.DB), c.var.repos, c.req.param('weekStart')) });
});

/** "Wir planen deine Woche" and "Neu planen". */
planRoutes.post('/plans/:weekStart/generate', async (c) => {
  return c.json({ plan: await generatePlan(c.env, createDb(c.env.DB), c.var.repos, c.req.param('weekStart')) });
});

planRoutes.post('/plans/:weekStart/entries', async (c) => {
  const input = await parseBody(c, entryAddSchema);
  return c.json({ plan: await addEntry(createDb(c.env.DB), c.var.repos, c.req.param('weekStart'), input) });
});

/** "Woche leeren": the start of planning an existing week by hand. */
planRoutes.delete('/plans/:weekStart/entries', async (c) => {
  return c.json({ plan: await clearPlan(createDb(c.env.DB), c.var.repos, c.req.param('weekStart')) });
});

/** "Plan bestätigen": triggers the immediate Bring! sync when a list is connected. */
planRoutes.post('/plans/:weekStart/confirm', async (c) => {
  const db = createDb(c.env.DB);
  const repos = c.var.repos;
  const existing = await getPlan(db, repos, c.req.param('weekStart'));
  if (!existing) return c.json({ plan: null, bring: null });
  const { plan } = await confirmPlan(db, repos, existing.id);

  let bring: { ok: boolean; message: string } | null = null;
  const conn = await repos.bring.get();
  if (conn?.autoSync && conn.listUuid) {
    const household = await loadHousehold(db, repos);
    const list = await repos.shopping.listWithItems(plan.id);
    const result = await syncPlanToBring(c.env, repos, plan.id, list?.items ?? [], household.bringNames);
    bring = { ok: result.ok, message: result.message };
  }
  return c.json({ plan, bring });
});

planRoutes.get('/plans/:weekStart/prep', async (c) => {
  return c.json({ session: await prepSession(createDb(c.env.DB), c.var.repos, c.req.param('weekStart')) });
});

planRoutes.get('/plans/:weekStart/nutrition', async (c) => {
  return c.json({ days: await nutritionByDay(createDb(c.env.DB), c.var.repos, c.req.param('weekStart')) });
});

planRoutes.patch('/entries/:id', async (c) => {
  const patch = await parseBody(c, entryPatchSchema);
  return c.json({ plan: await patchEntry(createDb(c.env.DB), c.var.repos, c.req.param('id'), patch) });
});

planRoutes.delete('/entries/:id', async (c) => {
  return c.json({ plan: await removeEntry(createDb(c.env.DB), c.var.repos, c.req.param('id')) });
});

planRoutes.post('/entries/:id/alternatives', async (c) => {
  const { wish } = await parseBody(c, swapRequestSchema);
  return c.json({
    alternatives: await swapAlternatives(c.env, createDb(c.env.DB), c.var.repos, c.req.param('id'), wish || undefined),
  });
});

planRoutes.post('/entries/:id/swap', async (c) => {
  const input = await parseBody(
    c,
    z.object({
      recipeId: z.string().max(64),
      reason: z.string().max(300).nullable().default(null),
      wish: z.string().max(200).nullable().default(null),
    }),
  );
  return c.json({
    plan: await applySwap(createDb(c.env.DB), c.var.repos, c.req.param('id'), input.recipeId, input.reason, input.wish),
  });
});

planRoutes.post('/entries/:id/cooked', async (c) => {
  const db = createDb(c.env.DB);
  const input = await parseBody(c, cookedSchema);
  const memberId = input.memberId ?? c.var.session.memberId;
  const result = await markCooked(db, c.var.repos, c.req.param('id'), input.rating, memberId);
  // Ratings change the taste profile; keep it current without blocking the response.
  c.executionCtx.waitUntil(
    loadHousehold(db, c.var.repos)
      .then((household) => refreshTasteProfile(c.var.repos, household))
      .catch(() => undefined),
  );
  return c.json(result);
});
