import { Hono } from 'hono';
import { STORE_KEYS, STORES } from '../../shared/domain';
import {
  POSTAL_CODE_PATTERN,
  memberInputSchema,
  overrideInputSchema,
  pantrySetSchema,
  priceInputSchema,
  settingsPatchSchema,
  tasteProfilePatchSchema,
} from '../../shared/schemas';
import type { CatalogItemDto, NearbyStoresDto, SettingsDto, TasteProfileDto } from '../../shared/types';
import { createDb } from '../db/client';
import { loadCatalog } from '../db/global';
import type { AppContext } from '../env';
import { findNearbyStores, StoreLookupError } from '../integrations/stores/nearby';
import { badRequest, HttpError, notFound, parseBody } from '../middleware/errors';
import { loadHousehold } from '../services/household';
import { refreshTasteProfile } from '../services/suggestions';

export const settingsRoutes = new Hono<AppContext>();

settingsRoutes.get('/settings', async (c) => {
  const [settings, members] = await Promise.all([c.var.repos.settings.get(), c.var.repos.members.list()]);
  return c.json<SettingsDto>({ ...settings, members });
});

settingsRoutes.patch('/settings', async (c) => {
  const patch = await parseBody(c, settingsPatchSchema);
  const settings = await c.var.repos.settings.update(patch);
  return c.json<SettingsDto>({ ...settings, members: await c.var.repos.members.list() });
});

// ------------------------------------------------------------------ markets nearby
settingsRoutes.get('/stores/nearby', async (c) => {
  const postalCode = (c.req.query('plz') ?? '').trim();
  if (!POSTAL_CODE_PATTERN.test(postalCode)) throw badRequest('Bitte eine Postleitzahl mit fünf Ziffern eingeben.');
  try {
    return c.json<NearbyStoresDto>(await findNearbyStores(postalCode));
  } catch (error) {
    if (error instanceof StoreLookupError && error.kind === 'not_found') {
      throw new HttpError(404, 'Zu dieser Postleitzahl haben wir nichts gefunden.', 'postal_code_unknown');
    }
    const reason = error instanceof Error ? error.message.slice(0, 120) : 'unknown';
    console.error(JSON.stringify({ level: 'error', scope: 'stores-nearby', detail: reason }));
    // The reason names only the map service and its status, so it may travel with the answer.
    throw new HttpError(503, 'Die Marktsuche ist gerade nicht erreichbar. Ihr könnt eure Märkte auch direkt auswählen.', 'stores_unavailable', { reason });
  }
});

// ------------------------------------------------------------------ members
settingsRoutes.post('/members', async (c) => {
  const input = await parseBody(c, memberInputSchema);
  if ((await c.var.repos.members.list()).length >= 12) throw badRequest('Mehr als 12 Personen sind nicht möglich.');
  const id = await c.var.repos.members.create(input);
  return c.json({ id, members: await c.var.repos.members.list() }, 201);
});

settingsRoutes.put('/members/:id', async (c) => {
  const input = await parseBody(c, memberInputSchema);
  if (!(await c.var.repos.members.update(c.req.param('id'), input))) throw notFound('Die Person');
  return c.json({ members: await c.var.repos.members.list() });
});

settingsRoutes.delete('/members/:id', async (c) => {
  await c.var.repos.members.remove(c.req.param('id'));
  return c.json({ members: await c.var.repos.members.list() });
});

// ------------------------------------------------------------------ catalog, pantry, prices
settingsRoutes.get('/catalog', async (c) => {
  const household = await loadHousehold(createDb(c.env.DB), c.var.repos);
  const items: CatalogItemDto[] = household.catalog.items.map((i) => ({
    id: i.id,
    name: i.name,
    category: i.category,
    defaultUnit: i.defaultUnit,
    bringName: household.bringNames.get(i.id) ?? i.bringName,
    pantryDefault: i.pantryDefault,
    packageSize: household.deps.prices.get(i.id)?.packageSize ?? i.packageSize,
    priceCents: household.deps.prices.get(i.id)?.priceCents ?? i.priceCents,
  }));
  return c.json(items);
});

settingsRoutes.get('/pantry', async (c) => {
  const household = await loadHousehold(createDb(c.env.DB), c.var.repos);
  return c.json({ ingredientIds: [...household.deps.pantry] });
});

settingsRoutes.put('/pantry', async (c) => {
  const { ingredientIds } = await parseBody(c, pantrySetSchema);
  const catalog = await loadCatalog(createDb(c.env.DB));
  const valid = ingredientIds.filter((id) => catalog.index.byId.has(id));
  // Defaults the household removed are stored explicitly so they do not come back.
  const removedDefaults = catalog.items.filter((i) => i.pantryDefault && !valid.includes(i.id)).map((i) => i.id);
  await c.var.repos.pantry.set(valid, removedDefaults);
  return c.json({ ingredientIds: valid });
});

settingsRoutes.get('/prices', async (c) => {
  const rows = await c.var.repos.prices.list();
  return c.json(
    rows.map((r) => ({ store: r.store, ingredientId: r.ingredientId, packageSize: r.packageSize, priceCents: r.priceCents })),
  );
});

settingsRoutes.put('/prices', async (c) => {
  const input = await parseBody(c, priceInputSchema);
  const item = (await loadCatalog(createDb(c.env.DB))).index.byId.get(input.ingredientId);
  if (!item) throw notFound('Die Zutat');
  await c.var.repos.prices.set({ ...input, packageUnit: item.defaultUnit });
  return c.json({ ok: true });
});

settingsRoutes.delete('/prices/:store/:ingredientId', async (c) => {
  const store = c.req.param('store');
  if (!(STORE_KEYS as readonly string[]).includes(store)) throw badRequest(`Unbekannter Markt. Erlaubt: ${STORES.map((s) => s.label).join(', ')}`);
  await c.var.repos.prices.remove(store, c.req.param('ingredientId'));
  return c.json({ ok: true });
});

settingsRoutes.put('/overrides', async (c) => {
  const input = await parseBody(c, overrideInputSchema);
  await c.var.repos.overrides.setBringName(input.ingredientId, input.bringName);
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ taste profile
settingsRoutes.get('/taste', async (c) => {
  const taste = await c.var.repos.taste.get();
  return c.json<TasteProfileDto>({ ...taste.profile, freeTextLikes: taste.freeTextLikes, updatedAt: taste.updatedAt });
});

settingsRoutes.patch('/taste', async (c) => {
  const patch = await parseBody(c, tasteProfilePatchSchema);
  const current = await c.var.repos.taste.get();
  const profile = patch.entries ? { ...current.profile, entries: patch.entries } : current.profile;
  await c.var.repos.taste.save(profile, patch.freeTextLikes ?? current.freeTextLikes);
  const saved = await c.var.repos.taste.get();
  return c.json<TasteProfileDto>({ ...saved.profile, freeTextLikes: saved.freeTextLikes, updatedAt: saved.updatedAt });
});

settingsRoutes.post('/taste/refresh', async (c) => {
  const household = await loadHousehold(createDb(c.env.DB), c.var.repos);
  await refreshTasteProfile(c.var.repos, household);
  const saved = await c.var.repos.taste.get();
  return c.json<TasteProfileDto>({ ...saved.profile, freeTextLikes: saved.freeTextLikes, updatedAt: saved.updatedAt });
});
