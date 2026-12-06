import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { RecipeInput } from '../src/shared/schemas';
import { createDb } from '../src/worker/db/client';
import { imageStore, tenantStore } from '../src/worker/db/global';
import { createRepos, type Repos } from '../src/worker/db/repos';
import { imageBytes } from '../src/worker/db/repos/images';

/**
 * CLAUDE.md §3 rule 4: for every repository a test "Tenant A sieht keine Daten von
 * Tenant B" – reading, and also changing or deleting by a known id.
 */

let counter = 0;
async function twoTenants(): Promise<{ a: Repos; b: Repos }> {
  const db = createDb(env.DB);
  const store = tenantStore(db);
  const suffix = `${Date.now()}-${++counter}`;
  const a = await store.create({ slug: `iso-a-${suffix}`, name: 'Haushalt A', pinHash: 'h', pinSalt: 's', bootstrapFingerprint: null });
  const b = await store.create({ slug: `iso-b-${suffix}`, name: 'Haushalt B', pinHash: 'h', pinSalt: 's', bootstrapFingerprint: null });
  return { a: createRepos(db, a.id), b: createRepos(db, b.id) };
}

const recipeInput = (title: string): RecipeInput => ({
  title,
  description: 'Nur für Haushalt A',
  source: 'own',
  sourceRef: null,
  sourceUrl: null,
  imageKey: null,
  servings: 4,
  prepMin: 10,
  cookMin: 20,
  kcal: null,
  proteinG: null,
  carbsG: null,
  fatG: null,
  mealPrepFriendly: false,
  keepsDays: 1,
  kidFriendly: false,
  favorite: false,
  equipment: ['stove'],
  cuisine: null,
  tags: ['Geheim'],
  ingredients: [{ ingredientId: 'reis', rawText: 'Reis', qty: 300, unit: 'g', note: null, optional: false }],
  steps: [{ text: 'Kochen.', timerSec: null }],
});

describe('tenant isolation', () => {
  it('refuses to create repositories without a tenant', () => {
    expect(() => createRepos(createDb(env.DB), '')).toThrow();
  });

  it('every business table has a NOT NULL tenant_id', async () => {
    const globalTables = new Set(['tenants', 'auth_throttle', 'app_config', 'ingredients_catalog', 'd1_migrations']);
    const tables = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
    ).all<{ name: string }>();
    const business = tables.results.map((t) => t.name).filter((name) => !globalTables.has(name));
    expect(business.length).toBeGreaterThanOrEqual(20);
    for (const table of business) {
      const columns = await env.DB.prepare(`PRAGMA table_info(${table})`).all<{ name: string; notnull: number; pk: number }>();
      const tenantId = columns.results.find((c) => c.name === 'tenant_id');
      expect(tenantId, `${table} must have tenant_id`).toBeDefined();
      expect(tenantId!.notnull === 1 || tenantId!.pk > 0, `${table}.tenant_id must be NOT NULL`).toBe(true);
    }
  });

  it('members', async () => {
    const { a, b } = await twoTenants();
    const id = await a.members.create({ name: 'Anna', kind: 'adult', portionFactor: 1, avatar: null, dislikes: ['tag:fish'], allergies: ['gluten_free'] });
    expect(await b.members.list()).toEqual([]);
    expect(await b.members.update(id, { name: 'Gekapert', kind: 'child', portionFactor: 0.5, avatar: null, dislikes: [], allergies: [] })).toBe(false);
    await b.members.remove(id);
    expect(await a.members.list()).toEqual([expect.objectContaining({ id, name: 'Anna', dislikes: ['tag:fish'], allergies: ['gluten_free'] })]);
  });

  it('fitness profiles', async () => {
    const { a, b } = await twoTenants();
    const id = await a.members.create({ name: 'Anna', kind: 'adult', portionFactor: 1, avatar: null, dislikes: [], allergies: [] });
    const profile = { sex: 'female', age: 34, heightCm: 168, weightKg: 64, activity: 'light', goal: 'lose', pace: 'normal', proteinTargetG: 120, meals: ['breakfast', 'snack'] } as const;
    expect(await a.fitness.save(id, { ...profile, meals: [...profile.meals] })).toBe(true);

    // B neither reads nor overwrites nor swaps in A's profile, also when it knows the member id.
    expect(await b.fitness.get(id)).toBeNull();
    expect(await b.fitness.save(id, { ...profile, meals: ['dinner'], weightKg: 99 })).toBe(false);
    await b.fitness.swap(id, '2026-12-07|breakfast');
    expect(await a.fitness.get(id)).toMatchObject({ profile: { weightKg: 64, proteinTargetG: 120, meals: ['breakfast', 'snack'] }, swaps: {} });

    await a.fitness.swap(id, '2026-12-07|breakfast');
    expect((await a.fitness.get(id))?.swaps).toEqual({ '2026-12-07|breakfast': 1 });
    // The profile goes when the person leaves the household.
    await a.members.remove(id);
    expect(await a.fitness.get(id)).toBeNull();
  });

  it('settings', async () => {
    const { a, b } = await twoTenants();
    await a.settings.update({ weeklyBudgetCents: 12300, diet: 'vegan', onboardingDone: true });
    expect(await b.settings.get()).toMatchObject({ weeklyBudgetCents: 9000, diet: 'omnivore', onboardingDone: false });
    await b.settings.update({ weeklyBudgetCents: 5000 });
    expect((await a.settings.get()).weeklyBudgetCents).toBe(12300);
  });

  it('recipes with ingredients, steps and tags', async () => {
    const { a, b } = await twoTenants();
    const id = await a.recipes.create(recipeInput('Geheimrezept'));
    expect(await b.recipes.list(['library', 'suggested', 'archived'])).toEqual([]);
    expect(await b.recipes.get(id)).toBeNull();
    expect(await b.recipes.count('library')).toBe(0);
    expect(await b.recipes.update(id, recipeInput('Übernommen'))).toBe(false);
    await b.recipes.patch(id, { favorite: true, status: 'archived' });
    await b.recipes.remove(id);

    const mine = await a.recipes.get(id);
    expect(mine).toMatchObject({ title: 'Geheimrezept', favorite: false, status: 'library', tags: ['Geheim'] });
    expect(mine?.ingredients).toHaveLength(1);
    expect(mine?.steps).toHaveLength(1);
  });

  it('ratings and plan feedback', async () => {
    const { a, b } = await twoTenants();
    await a.feedback.addRating('recipe-1', null, 1);
    await a.feedback.addFeedback({ planEntryId: 'e1', recipeId: 'recipe-1', action: 'swapped', reason: 'lieber Lachs' });
    expect((await b.feedback.signals()).size).toBe(0);
    expect(await b.feedback.listFeedback()).toEqual([]);
    expect((await a.feedback.signals()).get('recipe-1')).toMatchObject({ rating: 1, cookedCount: 1, swappedAwayCount: 1 });
  });

  it('taste profile', async () => {
    const { a, b } = await twoTenants();
    await a.taste.save(
      { entries: [{ kind: 'note', key: 'x', label: 'Wir lieben Curry', weight: 1, pinned: true, removed: false }], typicalTimeMin: 30, macroSplit: null },
      'asiatisch',
    );
    expect(await b.taste.get()).toMatchObject({ profile: { entries: [] }, freeTextLikes: '' });
    await b.taste.save({ entries: [], typicalTimeMin: null, macroSplit: null }, 'B mag Pizza');
    expect((await a.taste.get()).freeTextLikes).toBe('asiatisch');
  });

  it('pantry, prices and ingredient overrides', async () => {
    const { a, b } = await twoTenants();
    await a.pantry.set(['salz', 'reis'], []);
    await a.prices.set({ store: 'rewe', ingredientId: 'reis', packageSize: 1000, packageUnit: 'g', priceCents: 199 });
    await a.overrides.setBringName('reis', 'Basmatireis');

    expect(await b.pantry.ids()).toBeNull();
    expect(await b.prices.list()).toEqual([]);
    expect(await b.overrides.list()).toEqual([]);

    await b.pantry.set([], []);
    await b.prices.remove('rewe', 'reis');
    await b.overrides.setBringName('reis', null);
    expect((await a.pantry.ids())?.sort()).toEqual(['reis', 'salz']);
    expect(await a.prices.list()).toHaveLength(1);
    expect(await a.overrides.list()).toEqual([expect.objectContaining({ bringName: 'Basmatireis' })]);
  });

  it('meal plans and entries', async () => {
    const { a, b } = await twoTenants();
    const plan = await a.plans.create({ weekStart: '2026-12-07', seed: 1, budgetCents: 9000 });
    const entryId = await a.plans.addEntry(plan.id, { date: '2026-12-07', slot: 'dinner', recipeId: 'r1', servings: 4 });

    expect(await b.plans.getByWeek('2026-12-07')).toBeNull();
    expect(await b.plans.getById(plan.id)).toBeNull();
    expect(await b.plans.listRecent()).toEqual([]);
    expect(await b.plans.entries(plan.id)).toEqual([]);
    expect(await b.plans.getEntry(entryId)).toBeNull();
    expect((await b.plans.lastPlannedWeeks(null)).size).toBe(0);

    await b.plans.update(plan.id, { status: 'confirmed', budgetCents: 1 });
    await b.plans.updateEntry(entryId, { recipeId: 'hijacked', locked: true });
    await b.plans.removeEntry(entryId);
    await b.plans.replaceEntries(plan.id, []);

    expect(await a.plans.getById(plan.id)).toMatchObject({ status: 'draft', budgetCents: 9000 });
    expect(await a.plans.entries(plan.id)).toEqual([expect.objectContaining({ id: entryId, recipeId: 'r1', locked: false })]);
    // The same week can exist independently for both households.
    await expect(b.plans.create({ weekStart: '2026-12-07', seed: 2, budgetCents: 5000 })).resolves.toBeDefined();
  });

  it('shopping lists and items', async () => {
    const { a, b } = await twoTenants();
    const listId = await a.shopping.save('plan-a', [
      { ingredientId: 'reis', name: 'Reis', qty: 500, unit: 'g', category: 'dry', checked: 0, costCents: 199, sourceRecipeIds: ['r1'] },
    ]);
    const [item] = await a.shopping.items(listId);

    expect(await b.shopping.getList('plan-a')).toBeNull();
    expect(await b.shopping.items(listId)).toEqual([]);
    expect(await b.shopping.getItem(item!.id)).toBeNull();
    await b.shopping.setChecked(item!.id, 1);
    await b.shopping.removeItem(item!.id);
    // B saving a list for the same plan id must not replace A's list.
    await b.shopping.save('plan-a', []);

    expect(await a.shopping.items(listId)).toEqual([expect.objectContaining({ name: 'Reis', checked: 0 })]);
  });

  it('Bring! connection, sync items and log', async () => {
    const { a, b } = await twoTenants();
    await a.bring.connect({ emailEnc: 'enc-mail', passwordEnc: 'enc-pass', userUuid: 'u', tokenEnc: null, tokenExpiresAt: null });
    await a.bring.update({ listUuid: 'list-a', listName: 'Familie A' });
    await a.bring.replaceSyncItems('plan-a', [{ bringName: 'Milch', specification: '1 l' }]);
    await a.bring.log('ok', 'A synchronisiert');

    expect(await b.bring.get()).toBeNull();
    expect(await b.bring.syncItems('plan-a')).toEqual([]);
    expect(await b.bring.recentLog()).toEqual([]);

    await b.bring.update({ listUuid: 'hijacked' });
    await b.bring.replaceSyncItems('plan-a', []);
    await b.bring.disconnect();

    expect(await a.bring.get()).toMatchObject({ listUuid: 'list-a', emailEnc: 'enc-mail' });
    expect(await a.bring.syncItems('plan-a')).toHaveLength(1);
    expect(await a.bring.recentLog()).toHaveLength(1);
  });

  it('import jobs', async () => {
    const { a, b } = await twoTenants();
    const id = await a.importJobs.create('url', []);
    expect(await b.importJobs.get(id)).toBeNull();
    expect(await b.importJobs.recent(0)).toEqual([]);
    await b.importJobs.finish(id, { status: 'failed', error: 'hijacked' });
    expect(await a.importJobs.get(id)).toMatchObject({ status: 'running', error: null });
  });

  it('images', async () => {
    const { a, b } = await twoTenants();
    const key = `t/${a.tenantId}/recipes/photo.jpg`;
    await a.images.put(key, 'recipes', 'image/jpeg', new Uint8Array([1, 2, 3]));
    expect(await b.images.get(key)).toBeNull();
    await b.images.remove(key);
    const stored = await a.images.get(key);
    expect(stored).toEqual({ contentType: 'image/jpeg', base64: 'AQID' });
    expect([...imageBytes(stored!)]).toEqual([1, 2, 3]);
  });

  it('image housekeeping keeps photos in use and fresh uploads', async () => {
    const { a } = await twoTenants();
    const db = createDb(env.DB);
    const inUse = `t/${a.tenantId}/recipes/in-use.jpg`;
    const abandoned = `t/${a.tenantId}/recipes/abandoned.jpg`;
    const screenshot = `t/${a.tenantId}/imports/screenshot.jpg`;
    await a.images.put(inUse, 'recipes', 'image/jpeg', new Uint8Array([1]));
    await a.images.put(abandoned, 'recipes', 'image/jpeg', new Uint8Array([2]));
    await a.images.put(screenshot, 'imports', 'image/jpeg', new Uint8Array([3]));
    await a.recipes.create({ ...recipeInput('Mit Foto'), imageKey: inUse });

    await imageStore(db).purgeUnused(Date.now() - 60_000);
    expect(await a.images.get(abandoned)).not.toBeNull();
    expect(await a.images.get(screenshot)).not.toBeNull();

    await imageStore(db).purgeUnused(Date.now() + 60_000);
    expect(await a.images.get(inUse)).not.toBeNull();
    expect(await a.images.get(abandoned)).toBeNull();
    expect(await a.images.get(screenshot)).toBeNull();
  });
});
