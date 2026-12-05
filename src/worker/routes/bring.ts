import { Hono } from 'hono';
import { bringConnectSchema, bringListSchema, bringSettingsSchema } from '../../shared/schemas';
import { encryptSecret, signToken } from '../crypto';
import { createDb } from '../db/client';
import type { AppContext } from '../env';
import { BringClient, BringError } from '../integrations/bring/client';
import { dataKey, syncPlanToBring, withAuth } from '../integrations/bring/sync';
import { badRequest, HttpError, parseBody } from '../middleware/errors';
import { loadHousehold } from '../services/household';
import { assertWeekStart } from '../services/plans';
import { bringStatusFor } from './shopping';

export const bringRoutes = new Hono<AppContext>();

export const EXPORT_PURPOSE = 'bring-export';
export const EXPORT_TTL_SEC = 24 * 60 * 60;

export interface ExportToken {
  tenantId: string;
  planId: string;
  exp: number;
}

const toHttpError = (error: unknown): HttpError => {
  if (error instanceof HttpError) return error;
  if (error instanceof BringError) {
    const status = error.kind === 'auth' ? 400 : error.kind === 'config' ? 503 : 502;
    return new HttpError(status, error.message, `bring_${error.kind}`);
  }
  throw error;
};

bringRoutes.get('/bring', async (c) => c.json(await bringStatusFor(c.env, c.var.repos)));

/** Stores the Bring! credentials encrypted (AES-GCM, CLAUDE.md §3 rule 5) after a successful login. */
bringRoutes.post('/bring/connect', async (c) => {
  const { email, password } = await parseBody(c, bringConnectSchema);
  const repos = c.var.repos;
  const client = new BringClient();
  try {
    // Checked before Bring! is contacted: without the key the credentials could not be stored.
    const key = dataKey(c.env);
    const auth = await client.login(email, password);
    await repos.bring.connect({
      emailEnc: await encryptSecret(email, key, repos.tenantId),
      passwordEnc: await encryptSecret(password, key, repos.tenantId),
      userUuid: auth.userUuid,
      tokenEnc: await encryptSecret(JSON.stringify(auth), key, repos.tenantId),
      tokenExpiresAt: auth.expiresAt,
    });
    const lists = await client.loadLists(auth);
    // A single list needs no extra choice.
    if (lists.length === 1 && lists[0]) await repos.bring.update({ listUuid: lists[0].listUuid, listName: lists[0].name });
    return c.json({ status: await bringStatusFor(c.env, repos), lists });
  } catch (error) {
    throw toHttpError(error);
  }
});

bringRoutes.get('/bring/lists', async (c) => {
  const repos = c.var.repos;
  if (!(await repos.bring.get())) throw badRequest('Bring! ist nicht verbunden.');
  const client = new BringClient();
  try {
    return c.json({ lists: await withAuth(c.env, repos, client, (auth) => client.loadLists(auth)) });
  } catch (error) {
    throw toHttpError(error);
  }
});

bringRoutes.put('/bring/list', async (c) => {
  const input = await parseBody(c, bringListSchema);
  if (!(await c.var.repos.bring.get())) throw badRequest('Bring! ist nicht verbunden.');
  await c.var.repos.bring.update({ listUuid: input.listUuid, listName: input.listName });
  return c.json(await bringStatusFor(c.env, c.var.repos));
});

bringRoutes.put('/bring/settings', async (c) => {
  const input = await parseBody(c, bringSettingsSchema);
  await c.var.repos.bring.update({ autoSync: input.autoSync });
  return c.json(await bringStatusFor(c.env, c.var.repos));
});

bringRoutes.delete('/bring', async (c) => {
  await c.var.repos.bring.disconnect();
  return c.json(await bringStatusFor(c.env, c.var.repos));
});

/** "An Bring! senden" and the client's debounced auto-sync. */
bringRoutes.post('/bring/sync/:weekStart', async (c) => {
  const weekStart = c.req.param('weekStart');
  assertWeekStart(weekStart);
  const repos = c.var.repos;
  const plan = await repos.plans.getByWeek(weekStart);
  if (!plan) throw badRequest('Für diese Woche gibt es noch keinen Plan.');
  const household = await loadHousehold(createDb(c.env.DB), repos);
  const list = await repos.shopping.getList(plan.id);
  const items = list ? await repos.shopping.items(list.id) : [];
  const result = await syncPlanToBring(c.env, repos, plan.id, items, household.bringNames);
  return c.json({ result, status: await bringStatusFor(c.env, repos) });
});

/**
 * Fallback (CLAUDE.md §8.3): a signed link, valid for 24 hours, that exposes the week's
 * shopping list as a schema.org Recipe so Bring!'s official recipe import can read it.
 */
bringRoutes.post('/bring/export-link/:weekStart', async (c) => {
  const weekStart = c.req.param('weekStart');
  assertWeekStart(weekStart);
  const plan = await c.var.repos.plans.getByWeek(weekStart);
  if (!plan) throw badRequest('Für diese Woche gibt es noch keinen Plan.');
  const payload: ExportToken = {
    tenantId: c.var.tenantId,
    planId: plan.id,
    exp: Math.floor(Date.now() / 1000) + EXPORT_TTL_SEC,
  };
  const token = await signToken(payload, c.env.SESSION_SECRET, EXPORT_PURPOSE);
  const url = `${new URL(c.req.url).origin}/export/bring/${token}`;
  // Format from the Bring! Import Dev Guide (web-to-app integration).
  const deeplink = `https://api.getbring.com/rest/bringrecipes/deeplink?url=${encodeURIComponent(url)}&source=web&baseQuantity=1&requestedQuantity=1`;
  return c.json({ url, deeplink, expiresAt: payload.exp * 1000 });
});
