import { Hono } from 'hono';
import { z } from 'zod';
import { shoppingItemAddSchema, shoppingItemPatchSchema } from '../../shared/schemas';
import { matchIngredient } from '../../shared/ingredients';
import { loadCatalog } from '../db/global';
import type { ShoppingListDto } from '../../shared/types';
import { decryptSecret } from '../crypto';
import { createDb } from '../db/client';
import type { Repos } from '../db/repos';
import type { AppContext, AppEnv } from '../env';
import { dataKey, markPending } from '../integrations/bring/sync';
import { badRequest, notFound, parseBody } from '../middleware/errors';
import { fitnessSource } from '../services/fitness';
import { loadHousehold, loadRecipePool } from '../services/household';
import { assertWeekStart } from '../services/plans';
import { bringStatus, MANUAL_SOURCE, regenerateShoppingList, toShoppingListDto } from '../services/shopping';

export const shoppingRoutes = new Hono<AppContext>();

export const bringStatusFor = (env: AppEnv, repos: Repos) =>
  bringStatus(repos, async (enc) => decryptSecret(enc, dataKey(env), repos.tenantId));

async function listDto(env: AppEnv, repos: Repos, weekStart: string): Promise<ShoppingListDto | null> {
  assertWeekStart(weekStart);
  const plan = await repos.plans.getByWeek(weekStart);
  if (!plan) return null;
  const [recipes, members] = await Promise.all([repos.recipes.list(['library', 'suggested', 'archived']), repos.members.list()]);
  const titles = new Map(recipes.map((r) => [r.id, r.title]));
  // Items from a fitness plan say whose plan they belong to.
  for (const member of members) titles.set(fitnessSource(member.id), `Fitness-Plan ${member.name}`);
  return toShoppingListDto(repos, plan, titles, await bringStatusFor(env, repos));
}

async function touchPlan(repos: Repos, listId: string): Promise<void> {
  // A changed list has to reach Bring! again when the plan is already confirmed.
  const list = await repos.shopping.getListById(listId);
  const plan = list ? await repos.plans.getById(list.planId) : null;
  if (plan?.status === 'confirmed') await markPending(repos, plan.id);
}

shoppingRoutes.get('/shopping/:weekStart', async (c) => {
  const weekStart = c.req.param('weekStart');
  const repos = c.var.repos;
  let list = await listDto(c.env, repos, weekStart);
  if (!list) {
    // A plan without a list yet (e.g. created before the list existed): build it once.
    const plan = await repos.plans.getByWeek(weekStart);
    if (plan) {
      const household = await loadHousehold(createDb(c.env.DB), repos);
      const pool = await loadRecipePool(repos, household, { excludePlanId: plan.id, referenceWeek: weekStart });
      await regenerateShoppingList(repos, household, pool, plan.id, await repos.plans.entries(plan.id));
      list = await listDto(c.env, repos, weekStart);
    }
  }
  return c.json({ list });
});

shoppingRoutes.patch('/shopping/items/:id', async (c) => {
  const input = await parseBody(c, shoppingItemPatchSchema.extend({ pantry: z.boolean().optional() }));
  const repos = c.var.repos;
  const item = await repos.shopping.getItem(c.req.param('id'));
  if (!item) throw notFound('Der Artikel');
  await repos.shopping.setChecked(item.id, input.checked);
  // "Habe ich immer da": remember it as a pantry basic.
  if (input.pantry && item.ingredientId) await repos.pantry.add(item.ingredientId);
  await touchPlan(repos, item.listId);
  return c.json({ ok: true });
});

shoppingRoutes.post('/shopping/:weekStart/items', async (c) => {
  const input = await parseBody(c, shoppingItemAddSchema);
  const repos = c.var.repos;
  const weekStart = c.req.param('weekStart');
  assertWeekStart(weekStart);
  const plan = await repos.plans.getByWeek(weekStart);
  if (!plan) throw badRequest('Für diese Woche gibt es noch keinen Plan.');
  const list = await repos.shopping.getList(plan.id);
  const listId = list?.id ?? (await repos.shopping.save(plan.id, []));
  // Put a known ingredient into its aisle; it stays a hand-added item either way.
  const catalog = await loadCatalog(createDb(c.env.DB));
  const match = matchIngredient(input.name, catalog.index);
  await repos.shopping.addItem(listId, {
    ingredientId: null,
    name: input.name,
    qty: input.qty,
    unit: input.unit,
    category: (match && catalog.index.byId.get(match)?.category) || 'other',
    checked: 0,
    costCents: 0,
    sourceRecipeIds: [MANUAL_SOURCE],
  });
  await touchPlan(repos, listId);
  return c.json({ list: await listDto(c.env, repos, weekStart) }, 201);
});

shoppingRoutes.delete('/shopping/items/:id', async (c) => {
  const repos = c.var.repos;
  const item = await repos.shopping.getItem(c.req.param('id'));
  if (!item) throw notFound('Der Artikel');
  if (!item.sourceRecipeIds.includes(MANUAL_SOURCE)) {
    throw badRequest('Artikel aus dem Wochenplan lassen sich nicht löschen – hake sie stattdessen ab.');
  }
  await repos.shopping.removeItem(item.id);
  await touchPlan(repos, item.listId);
  return c.json({ ok: true });
});
