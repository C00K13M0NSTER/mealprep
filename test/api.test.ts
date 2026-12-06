import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { RecipeInput } from '../src/shared/schemas';
import type {
  FitnessDto,
  ApiErrorBody,
  CatalogItemDto,
  NutritionDayDto,
  PlanDto,
  PrepSessionDto,
  RecipeCardDto,
  RecipeDetailDto,
  SettingsDto,
  ShoppingListDto,
  SwapAlternativeDto,
  TasteProfileDto,
} from '../src/shared/types';
import { verifyToken } from '../src/worker/crypto';
import { runBringSync, runWeeklyPreparation, WEEKLY_CRON } from '../src/worker/cron';
import { createDb } from '../src/worker/db/client';
import { tenantStore } from '../src/worker/db/global';
import { createRepos } from '../src/worker/db/repos';
import type { AppEnv } from '../src/worker/env';
import { DAILY_AI_IMAGES } from '../src/worker/services/recipes';
import { ALPHA_PIN, BETA_PIN, client, login, type Client } from './http';

const WEEK = '2026-12-07';

type Ing = [name: string, qty: number, unit: RecipeInput['ingredients'][number]['unit']];
const recipe = (title: string, ingredients: Ing[], extra: Partial<RecipeInput> = {}) => ({
  title,
  description: `${title} – schnell gemacht.`,
  source: 'own',
  servings: 4,
  prepMin: 10,
  cookMin: 20,
  equipment: ['stove'],
  tags: ['Familie'],
  ingredients: ingredients.map(([rawText, qty, unit]) => ({ rawText, qty, unit })),
  steps: [{ text: 'Alles vorbereiten.' }, { text: '15 Minuten garen.', timerSec: 900 }],
  ...extra,
});

const LIBRARY = [
  recipe('Hähnchen-Reis-Pfanne', [['Hähnchenbrust', 500, 'g'], ['Reis', 300, 'g'], ['Brokkoli', 400, 'g'], ['Salz', 1, 'tl']], { favorite: true, keepsDays: 3, mealPrepFriendly: true, cuisine: 'asian' }),
  recipe('Linsen-Curry', [['rote Linsen', 250, 'g'], ['Kokosmilch', 400, 'ml'], ['Karotten', 300, 'g'], ['Reis', 300, 'g']], { keepsDays: 4, mealPrepFriendly: true, cuisine: 'indian' }),
  recipe('Nudeln mit Tomatensauce', [['Nudeln', 400, 'g'], ['Passierte Tomaten', 500, 'g'], ['Zwiebel', 1, 'stk'], ['Parmesan', 60, 'g']], { cuisine: 'italian' }),
  recipe('Lachs mit Kartoffeln', [['Lachsfilet', 500, 'g'], ['Kartoffeln', 800, 'g'], ['Zitrone', 1, 'stk']], { equipment: ['oven'], cuisine: 'german' }),
  recipe('Ofengemüse mit Feta', [['Kartoffeln', 800, 'g'], ['Paprika', 2, 'stk'], ['Zucchini', 2, 'stk'], ['Feta', 200, 'g']], { equipment: ['oven'], cuisine: 'mediterranean', favorite: true }),
  recipe('Rinderhack-Pfanne', [['Rinderhackfleisch', 500, 'g'], ['Paprika', 2, 'stk'], ['Reis', 300, 'g']], { cuisine: 'mexican' }),
];

async function setupHousehold(pin: string): Promise<{ api: Client; recipeIds: string[] }> {
  const api = await login(pin);
  await api.json('PATCH', '/api/settings', {
    stores: ['rewe', 'lidl'],
    mainStore: 'rewe',
    postalCode: '50823',
    storeBranches: { rewe: { name: 'REWE City', street: 'Venloer Straße 287', postalCode: '50823', city: 'Köln' } },
    weeklyBudgetCents: 15000,
    cookDays: [0, 1, 2, 3, 4],
    equipment: ['stove', 'oven'],
    favoritesRatio: 60,
    onboardingDone: true,
  });
  await api.json('POST', '/api/members', { name: 'Anna', kind: 'adult', portionFactor: 1 });
  await api.json('POST', '/api/members', { name: 'Ben', kind: 'adult', portionFactor: 1 });
  await api.json('POST', '/api/members', { name: 'Mia', kind: 'child', portionFactor: 0.5 });
  const recipeIds: string[] = [];
  for (const input of LIBRARY) recipeIds.push((await api.json<{ id: string }>('POST', '/api/recipes', input)).id);
  return { api, recipeIds };
}

describe('household flow: settings → recipes → plan → shopping list', () => {
  it('remembers the market of a chain only while the chain is selected', async () => {
    const api = await login(BETA_PIN);
    const branch = { name: 'Lidl', street: 'Hornstraße 88', postalCode: '50823', city: 'Köln' };
    const saved = await api.json<SettingsDto>('PATCH', '/api/settings', { stores: ['lidl', 'penny'], mainStore: 'lidl', postalCode: '50823', storeBranches: { lidl: branch } });
    expect(saved).toMatchObject({ postalCode: '50823', storeBranches: { lidl: branch } });

    const without = await api.json<SettingsDto>('PATCH', '/api/settings', { stores: ['penny'], mainStore: 'penny' });
    expect(without.storeBranches).toEqual({});
    expect(without.postalCode).toBe('50823');

    expect((await api.send('PATCH', '/api/settings', { postalCode: '5082' })).status).toBe(400);
  });
  it('runs end to end for one household', async () => {
    const { api, recipeIds } = await setupHousehold(ALPHA_PIN);

    // ---- settings and members
    const settings = await api.json<SettingsDto>('GET', '/api/settings');
    expect(settings).toMatchObject({ mainStore: 'rewe', weeklyBudgetCents: 15000, onboardingDone: true });
    expect(settings.members.map((m) => m.name)).toEqual(['Anna', 'Ben', 'Mia']);
    const invalid = await api.send('PATCH', '/api/settings', { weeklyBudgetCents: 5 });
    expect(invalid.status).toBe(400);

    // ---- recipes: catalog mapping, estimated nutrition, cost, filters
    const detail = await api.json<RecipeDetailDto>('GET', `/api/recipes/${recipeIds[0]}`);
    expect(detail.ingredients.map((i) => i.ingredientId)).toEqual(['haehnchenbrust', 'reis', 'brokkoli', 'salz']);
    expect(detail.nutritionEstimated).toBe(true);
    expect(detail.kcal).toBeGreaterThan(300);
    expect(detail.costPerServingCents).toBeGreaterThan(50);
    expect(detail.steps[1]).toMatchObject({ timerSec: 900 });

    const favorites = await api.json<RecipeCardDto[]>('GET', '/api/recipes?favorite=1');
    expect(favorites.map((r) => r.title).sort()).toEqual(['Hähnchen-Reis-Pfanne', 'Ofengemüse mit Feta']);
    const search = await api.json<RecipeCardDto[]>('GET', '/api/recipes?q=lachs');
    expect(search.map((r) => r.title)).toEqual(['Lachs mit Kartoffeln']);
    const ovenOnly = await api.json<RecipeCardDto[]>('GET', '/api/recipes?equipment=oven');
    expect(ovenOnly).toHaveLength(2);

    // ---- plan: favourites mixed with newly generated dishes
    expect((await api.json<{ plan: PlanDto | null }>('GET', `/api/plans/${WEEK}`)).plan).toBeNull();
    const { plan } = await api.json<{ plan: PlanDto }>('POST', `/api/plans/${WEEK}/generate`);
    expect(plan.entries).toHaveLength(5);
    expect(plan.status).toBe('draft');
    expect(plan.stats.suggestions).toBe(2);
    expect(plan.stats.favorites).toBe(3);
    expect(plan.entries.every((e) => e.servings === 2.5)).toBe(true); // 1 + 1 + 0.5
    expect(plan.entries.every((e) => e.reason && e.costCents > 0)).toBe(true);
    expect(plan.stats.totalCostCents).toBe(plan.entries.reduce((sum, e) => sum + e.costCents, 0));
    expect(plan.stats.avgKcal).toBeGreaterThan(200);
    expect((plan.stats.proteinPct ?? 0) + (plan.stats.carbsPct ?? 0) + (plan.stats.fatPct ?? 0)).toBeGreaterThanOrEqual(99);
    expect(plan.mainStore).toBe('rewe');
    expect(plan.mainStoreBranch).toMatchObject({ name: 'REWE City', street: 'Venloer Straße 287' });

    const generated = plan.entries.filter((e) => e.recipe.status === 'suggested');
    for (const entry of generated) {
      expect(entry.recipe.source).toBe('generated');
      expect(entry.reason).toContain('Neu für euch');
      expect(entry.recipe.nutritionEstimated).toBe(true);
    }
    // More suggestions than planned are kept as a pool for "Tauschen".
    const pool = await api.json<RecipeCardDto[]>('GET', '/api/recipes?status=suggested');
    expect(pool.length).toBeGreaterThanOrEqual(3);

    // ---- shopping list: merged, rounded, pantry basics left out
    const { list } = await api.json<{ list: ShoppingListDto }>('GET', `/api/shopping/${WEEK}`);
    expect(list.items.length).toBeGreaterThan(5);
    expect(list.items.some((i) => i.ingredientId === 'salz')).toBe(false);
    expect(new Set(list.items.map((i) => i.ingredientId)).size).toBe(list.items.length);
    expect(list.items.every((i) => i.recipeTitles.length > 0 && !i.manual)).toBe(true);
    expect(list.totalCostCents).toBeGreaterThan(0);
    expect(list.bring.connected).toBe(false);
    expect(plan.shoppingCount).toBe(list.items.length);

    // ---- lock, change portions, re-plan
    const favoriteEntry = plan.entries.find((e) => e.recipe.status === 'library')!;
    const locked = await api.json<{ plan: PlanDto }>('PATCH', `/api/entries/${favoriteEntry.id}`, { locked: true, servings: 5 });
    expect(locked.plan.entries.find((e) => e.id === favoriteEntry.id)).toMatchObject({ locked: true, servings: 5 });
    const replanned = await api.json<{ plan: PlanDto }>('POST', `/api/plans/${WEEK}/generate`);
    expect(replanned.plan.id).toBe(plan.id);
    expect(replanned.plan.seed).not.toBe(plan.seed);
    expect(replanned.plan.entries).toHaveLength(5);
    expect(replanned.plan.entries.find((e) => e.date === favoriteEntry.date)).toMatchObject({
      id: favoriteEntry.id,
      locked: true,
      servings: 5,
      recipe: { id: favoriteEntry.recipe.id },
    });

    // ---- swap: three alternatives with a favourite and a new dish, never one already planned
    const target = replanned.plan.entries.find((e) => !e.locked)!;
    const { alternatives } = await api.json<{ alternatives: SwapAlternativeDto[] }>('POST', `/api/entries/${target.id}/alternatives`, {});
    expect(alternatives.length).toBeGreaterThanOrEqual(2);
    expect(alternatives.length).toBeLessThanOrEqual(3);
    const plannedIds = new Set(replanned.plan.entries.map((e) => e.recipe.id));
    expect(alternatives.every((a) => !plannedIds.has(a.recipe.id))).toBe(true);
    expect(alternatives.some((a) => a.recipe.status === 'suggested')).toBe(true);

    const pick = alternatives[0]!;
    const swapped = await api.json<{ plan: PlanDto }>('POST', `/api/entries/${target.id}/swap`, { recipeId: pick.recipe.id, reason: pick.reason });
    expect(swapped.plan.entries.find((e) => e.id === target.id)?.recipe.id).toBe(pick.recipe.id);

    // ---- cooked + rating: a liked suggestion can be adopted into the library
    const suggestion = swapped.plan.entries.find((e) => e.recipe.status === 'suggested')!;
    const cooked = await api.json<{ plan: PlanDto; offerAdopt: boolean }>('POST', `/api/entries/${suggestion.id}/cooked`, { rating: 1 });
    expect(cooked.offerAdopt).toBe(true);
    expect(cooked.plan.entries.find((e) => e.id === suggestion.id)).toMatchObject({ cooked: true, recipe: { rating: 1, cookedCount: 1 } });
    await api.json('POST', `/api/recipes/${suggestion.recipe.id}/adopt`, {});
    const adopted = await api.json<RecipeDetailDto>('GET', `/api/recipes/${suggestion.recipe.id}`);
    expect(adopted).toMatchObject({ status: 'library', favorite: true, source: 'generated' });

    // ---- taste profile learns and stays editable
    const taste = await api.json<TasteProfileDto>('POST', '/api/taste/refresh', {});
    expect(taste.entries.length).toBeGreaterThan(3);
    const edited = await api.json<TasteProfileDto>('PATCH', '/api/taste', {
      freeTextLikes: 'cremige Saucen',
      entries: taste.entries.map((e, i) => (i === 0 ? { ...e, removed: true, pinned: true } : e)),
    });
    expect(edited.freeTextLikes).toBe('cremige Saucen');
    const afterRefresh = await api.json<TasteProfileDto>('POST', '/api/taste/refresh', {});
    expect(afterRefresh.entries.find((e) => e.kind === taste.entries[0]!.kind && e.key === taste.entries[0]!.key)?.removed).toBe(true);

    // ---- shopping list interaction
    const fresh = (await api.json<{ list: ShoppingListDto }>('GET', `/api/shopping/${WEEK}`)).list;
    const first = fresh.items.find((i) => i.ingredientId)!;
    await api.json('PATCH', `/api/shopping/items/${first.id}`, { checked: 1 });
    const added = await api.json<{ list: ShoppingListDto }>('POST', `/api/shopping/${WEEK}/items`, { name: 'Küchenrolle' });
    const manual = added.list.items.find((i) => i.name === 'Küchenrolle')!;
    expect(manual.manual).toBe(true);
    // Check marks and manual items survive a plan change.
    const other = swapped.plan.entries.find((e) => !e.locked && !e.cooked && e.id !== target.id)!;
    await api.json('PATCH', `/api/entries/${other.id}`, { servings: 6 });
    const regenerated = (await api.json<{ list: ShoppingListDto }>('GET', `/api/shopping/${WEEK}`)).list;
    expect(regenerated.items.find((i) => i.ingredientId === first.ingredientId)?.checked).toBe(1);
    expect(regenerated.items.some((i) => i.name === 'Küchenrolle' && i.manual)).toBe(true);
    // Only hand-added items can be deleted.
    expect((await api.send('DELETE', `/api/shopping/items/${first.id}`)).status).toBe(400);
    expect((await api.send('DELETE', `/api/shopping/items/${manual.id}`)).status).toBe(200);
    // "Immer vorrätig" moves an ingredient into the pantry.
    const second = regenerated.items.find((i) => i.ingredientId && i.ingredientId !== first.ingredientId)!;
    await api.json('PATCH', `/api/shopping/items/${second.id}`, { checked: 2, pantry: true });
    expect((await api.json<{ ingredientIds: string[] }>('GET', '/api/pantry')).ingredientIds).toContain(second.ingredientId);

    // ---- confirm, prep session, nutrition
    const confirmed = await api.json<{ plan: PlanDto; bring: unknown }>('POST', `/api/plans/${WEEK}/confirm`, {});
    expect(confirmed.plan.status).toBe('confirmed');
    expect(confirmed.bring).toBeNull();
    const { session } = await api.json<{ session: PrepSessionDto }>('GET', `/api/plans/${WEEK}/prep`);
    expect(session.tasks.length).toBeGreaterThan(0);
    expect(session.tasks.at(-1)?.kind).toBe('store');
    const { days } = await api.json<{ days: NutritionDayDto[] }>('GET', `/api/plans/${WEEK}/nutrition`);
    expect(days).toHaveLength(5);
    expect(days.every((d) => d.kcal > 0)).toBe(true);

    // ---- removing a dish leaves the slot open
    const removable = confirmed.plan.entries.find((e) => !e.locked && !e.cooked)!;
    const removed = await api.json<{ plan: PlanDto }>('DELETE', `/api/entries/${removable.id}`);
    expect(removed.plan.entries).toHaveLength(4);
    const readded = await api.json<{ plan: PlanDto }>('POST', `/api/plans/${WEEK}/entries`, { date: removable.date, slot: 'dinner', recipeId: recipeIds[3] });
    expect(readded.plan.entries.find((e) => e.date === removable.date)?.recipe.id).toBe(recipeIds[3]);

    // ---- fitness: calculator, protein target, plan around the dishes of the week, shopping
    const anna = settings.members.find((m) => m.name === 'Anna')!;
    const mia = settings.members.find((m) => m.name === 'Mia')!;
    const empty = await api.json<FitnessDto>('GET', `/api/fitness/${anna.id}?week=${WEEK}`);
    expect(empty).toMatchObject({ profile: null, targets: null, days: [], hasPlan: true });
    expect((await api.get(`/api/fitness/${mia.id}?week=${WEEK}`)).status).toBe(400); // no plan for children
    expect((await api.get(`/api/fitness/unbekannt?week=${WEEK}`)).status).toBe(404);

    const body = { sex: 'female', age: 34, heightCm: 168, weightKg: 64, activity: 'light', goal: 'lose', pace: 'normal', proteinTargetG: 130, meals: ['breakfast', 'lunch', 'snack', 'dinner'] };
    expect((await api.send('PUT', `/api/fitness/${anna.id}?week=${WEEK}`, { ...body, age: 15 })).status).toBe(400);
    const fitness = await api.json<FitnessDto>('PUT', `/api/fitness/${anna.id}?week=${WEEK}`, body);
    expect(fitness.targets).toMatchObject({ proteinG: 130, recommendedProteinG: 130 });
    expect(fitness.targets!.kcal).toBeLessThan(fitness.targets!.tdee);
    expect(fitness.days).toHaveLength(7);
    const planDay = fitness.days.find((d) => d.meals.some((m) => m.kind === 'planned'))!;
    const fromPlan = planDay.meals.find((m) => m.kind === 'planned')!;
    expect(readded.plan.entries.map((e) => e.recipe.id)).toContain(fromPlan.recipeId);
    expect(fromPlan.macros!.proteinG).toBeGreaterThan(5);
    // The dish of the week plan counts, the rest of the day is filled up to the chosen protein.
    expect(planDay.meals.filter((m) => m.kind === 'suggested').length).toBeGreaterThanOrEqual(3);
    expect(planDay.total.proteinG).toBeGreaterThanOrEqual(118);

    const breakfast = planDay.meals.find((m) => m.slot === 'breakfast')!;
    const swappedDay = (await api.json<FitnessDto>('POST', `/api/fitness/${anna.id}/swap`, { date: planDay.date, slot: 'breakfast' })).days.find((d) => d.date === planDay.date)!;
    expect(swappedDay.meals.find((m) => m.slot === 'breakfast')?.title).not.toBe(breakfast.title);

    const before = (await api.json<{ list: ShoppingListDto }>('GET', `/api/shopping/${WEEK}`)).list.items.length;
    const { added: fitnessItems } = await api.json<{ added: number }>('POST', `/api/fitness/${anna.id}/shopping`, { weekStart: WEEK });
    expect(fitnessItems).toBeGreaterThan(3);
    const withFitness = (await api.json<{ list: ShoppingListDto }>('GET', `/api/shopping/${WEEK}`)).list;
    expect(withFitness.items).toHaveLength(before + fitnessItems);
    const mine = withFitness.items.filter((i) => i.recipeTitles.includes('Fitness-Plan Anna'));
    expect(mine).toHaveLength(fitnessItems);
    expect(mine.every((i) => i.manual && i.amount)).toBe(true);
    // Adding again replaces the person's items instead of doubling them.
    await api.json('POST', `/api/fitness/${anna.id}/shopping`, { weekStart: WEEK });
    expect((await api.json<{ list: ShoppingListDto }>('GET', `/api/shopping/${WEEK}`)).list.items).toHaveLength(before + fitnessItems);
  });

  it('lets the household put a week together by hand, starting from nothing', async () => {
    const api = await login(ALPHA_PIN);
    const week = '2027-02-01';
    expect((await api.json<{ plan: PlanDto | null }>('GET', `/api/plans/${week}`)).plan).toBeNull();
    const [first, second] = await api.json<RecipeCardDto[]>('GET', '/api/recipes?favorite=1');
    // The first dish creates the plan; nothing is planned around it.
    const started = await api.json<{ plan: PlanDto }>('POST', `/api/plans/${week}/entries`, { date: '2027-02-03', slot: 'dinner', recipeId: first!.id });
    expect(started.plan.entries.map((e) => [e.date, e.recipe.id])).toEqual([['2027-02-03', first!.id]]);
    expect(started.plan.entries[0]?.reason).toBe('Von euch ausgewählt.');
    const two = await api.json<{ plan: PlanDto }>('POST', `/api/plans/${week}/entries`, { date: '2027-02-05', slot: 'dinner', recipeId: second!.id });
    expect(two.plan.entries).toHaveLength(2);
    expect(two.plan.stats.totalCostCents).toBeGreaterThan(0);
    // The shopping list follows the hand-picked dishes.
    expect((await api.json<{ list: ShoppingListDto }>('GET', `/api/shopping/${week}`)).list.items.length).toBeGreaterThan(3);
  });

  it('empties a planned week for planning by hand, keeping locked and cooked dishes', async () => {
    const api = await login(ALPHA_PIN);
    const week = '2027-02-08';
    const { plan } = await api.json<{ plan: PlanDto }>('POST', `/api/plans/${week}/generate`);
    expect(plan.entries.length).toBeGreaterThanOrEqual(4);
    const [locked, cooked, replaced] = plan.entries;
    await api.json('PATCH', `/api/entries/${locked!.id}`, { locked: true });
    await api.json('POST', `/api/entries/${cooked!.id}/cooked`, {});
    const taste = async () => JSON.stringify((await api.json<TasteProfileDto>('POST', '/api/taste/refresh')).entries);
    const before = await taste();

    const emptied = (await api.json<{ plan: PlanDto }>('DELETE', `/api/plans/${week}/entries`)).plan;
    expect(emptied.entries.map((e) => e.id).sort()).toEqual([locked!.id, cooked!.id].sort());
    expect(emptied.stats.totalCostCents).toBeLessThan(plan.stats.totalCostCents);
    // Emptying a week is no verdict on its dishes: the taste profile stays as it was.
    expect(await taste()).toBe(before);

    // A dish of one's own goes into a freed day – and can replace a dish that is still there.
    const own = (await api.json<RecipeCardDto[]>('GET', '/api/recipes?favorite=1'))[0]!;
    const filled = (await api.json<{ plan: PlanDto }>('POST', `/api/plans/${week}/entries`, { date: replaced!.date, slot: replaced!.slot, recipeId: own.id })).plan;
    expect(filled.entries.find((e) => e.date === replaced!.date)?.recipe.id).toBe(own.id);
    const swapped = (await api.json<{ plan: PlanDto }>('POST', `/api/plans/${week}/entries`, { date: locked!.date, slot: locked!.slot, recipeId: own.id })).plan;
    expect(swapped.entries.find((e) => e.id === locked!.id)).toMatchObject({ locked: true, recipe: { id: own.id } });
    expect(swapped.entries).toHaveLength(3);

    expect((await api.send('DELETE', '/api/plans/2027-06-07/entries')).status).toBe(404);
  });

  it('applies hard filters and prices when settings change', async () => {
    const { api } = await setupHousehold(BETA_PIN);
    await api.json('PATCH', '/api/settings', { diet: 'vegetarian', favoritesRatio: 50 });
    const { plan } = await api.json<{ plan: PlanDto }>('POST', '/api/plans/2026-12-14/generate');
    expect(plan.entries.length).toBeGreaterThan(0);
    const meaty = /Hähnchen|Lachs|Rinderhack|Pute|Schwein|Kabeljau|Garnelen|Hackfleisch/;
    expect(plan.entries.every((e) => !meaty.test(e.recipe.title))).toBe(true);

    // A household-specific price changes the estimate.
    const before = (await api.json<CatalogItemDto[]>('GET', '/api/catalog')).find((c) => c.id === 'feta')!;
    await api.json('PUT', '/api/prices', { ingredientId: 'feta', store: 'rewe', packageSize: before.packageSize, priceCents: 999 });
    const after = (await api.json<CatalogItemDto[]>('GET', '/api/catalog')).find((c) => c.id === 'feta')!;
    expect(after.priceCents).toBe(999);
    expect(before.priceCents).not.toBe(999);
    // …and a custom Bring! article name is used for the household.
    await api.json('PUT', '/api/overrides', { ingredientId: 'feta', bringName: 'Schafskäse' });
    expect((await api.json<CatalogItemDto[]>('GET', '/api/catalog')).find((c) => c.id === 'feta')?.bringName).toBe('Schafskäse');
  });
});

describe('cross-tenant access through the API', () => {
  it('household B cannot read or change anything of household A', async () => {
    const alpha = await login(ALPHA_PIN);
    const beta = await login(BETA_PIN);
    const { id } = await alpha.json<{ id: string }>('POST', '/api/recipes', recipe('Geheimes Familienrezept', [['Reis', 300, 'g'], ['Karotten', 200, 'g'], ['Tofu', 300, 'g']]));
    await alpha.json('PATCH', '/api/settings', { cookDays: [0], favoritesRatio: 100 });
    const { plan } = await alpha.json<{ plan: PlanDto }>('POST', '/api/plans/2026-12-21/generate');
    const entry = plan.entries[0]!;
    const list = (await alpha.json<{ list: ShoppingListDto }>('GET', '/api/shopping/2026-12-21')).list;

    expect((await beta.get(`/api/recipes/${id}`)).status).toBe(404);
    expect((await beta.send('PUT', `/api/recipes/${id}`, recipe('Übernommen', [['Reis', 1, 'g']]))).status).toBe(404);
    expect((await beta.send('DELETE', `/api/recipes/${id}`)).status).toBe(404);
    expect((await beta.send('POST', `/api/recipes/${id}/favorite`, { favorite: true })).status).toBe(404);
    expect((await beta.json<RecipeCardDto[]>('GET', '/api/recipes?q=Geheimes')).length).toBe(0);
    expect((await beta.json<{ plan: PlanDto | null }>('GET', '/api/plans/2026-12-21')).plan).toBeNull();
    expect((await beta.send('PATCH', `/api/entries/${entry.id}`, { locked: true })).status).toBe(404);
    expect((await beta.send('DELETE', `/api/entries/${entry.id}`)).status).toBe(404);
    expect((await beta.send('POST', `/api/entries/${entry.id}/alternatives`, {})).status).toBe(404);
    expect((await beta.send('POST', `/api/entries/${entry.id}/cooked`, { rating: -1 })).status).toBe(404);
    expect((await beta.send('PATCH', `/api/shopping/items/${list.items[0]!.id}`, { checked: 1 })).status).toBe(404);
    // B cannot plan with A's recipe either.
    expect((await beta.send('POST', '/api/plans/2026-12-21/entries', { date: '2026-12-21', slot: 'dinner', recipeId: id })).status).toBe(404);
    // … nor empty A's week: for B that week has no plan.
    expect((await beta.send('DELETE', '/api/plans/2026-12-21/entries')).status).toBe(404);

    const mine = await alpha.json<RecipeDetailDto>('GET', `/api/recipes/${id}`);
    expect(mine).toMatchObject({ title: 'Geheimes Familienrezept', favorite: false });
    expect((await alpha.json<{ plan: PlanDto }>('GET', '/api/plans/2026-12-21')).plan.entries[0]).toMatchObject({ id: entry.id, locked: false, cooked: false });
  });

  it('images are private to the household that uploaded them', async () => {
    const alpha = await login(ALPHA_PIN);
    const beta = await login(BETA_PIN);
    const upload = await fetchUpload(alpha, new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), 'image/jpeg');
    expect(upload.status).toBe(201);
    const { key, url } = (await upload.json()) as { key: string; url: string };
    expect(key).toMatch(/^t\/[^/]+\/recipes\/.+\.jpg$/);

    const own = await alpha.get(url);
    expect(own.status).toBe(200);
    expect(own.headers.get('Content-Type')).toBe('image/jpeg');
    expect(own.headers.get('Cache-Control')).toContain('private');
    expect([...new Uint8Array(await own.arrayBuffer())]).toEqual([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    expect((await beta.get(url)).status).toBe(404);
    expect((await client().get(url)).status).toBe(401);
    // B cannot attach A's image to its own recipe.
    const hijack = await beta.send('POST', '/api/recipes', recipe('Mit fremdem Bild', [['Reis', 300, 'g']], { imageKey: key }));
    expect(hijack.status).toBe(400);

    expect((await fetchUpload(alpha, new Uint8Array([1, 2, 3]), 'application/pdf')).status).toBe(400);
  });
});

describe('AI pictures for dishes without a photo', () => {
  const PICTURE = 'QUJD'.repeat(400); // "ABC" × 400 as base64
  function withFakeAi() {
    const descriptions: string[] = [];
    const prompts: string[] = [];
    const ai = {
      run: async (_model: string, input: { messages?: { content: string }[]; prompt?: string; multipart?: { body: ReadableStream; contentType: string } }) => {
        if (input.messages) {
          // The text model describes the dish in English for the image model.
          descriptions.push(input.messages.map((m) => m.content).join('\n'));
          return { response: 'A pan-seared salmon fillet with steamed broccoli florets and white rice.' };
        }
        const form = input.multipart
          ? await new Response(input.multipart.body, { headers: { 'content-type': input.multipart.contentType } }).formData()
          : null;
        prompts.push(form ? `${String(form.get('prompt'))} [${String(form.get('width'))}x${String(form.get('height'))}]` : (input.prompt ?? ''));
        return { image: PICTURE };
      },
    };
    return { descriptions, prompts, config: { ...(env as unknown as AppEnv), LLM_PROVIDER: 'auto', AI: ai as unknown as Ai } satisfies AppEnv };
  }
  const call = async (config: AppEnv, api: Client, method: string, path: string, body?: unknown) => {
    const { app } = await import('../src/worker/index');
    return app.request(
      path,
      {
        method,
        headers: { Cookie: api.cookie, ...(method !== 'GET' ? { Origin: 'https://mealprep.test', 'Content-Type': 'application/json' } : {}) },
        body: method !== 'GET' ? JSON.stringify(body ?? {}) : undefined,
      },
      config,
    );
  };

  it('creates the picture once, stores it for the household and marks it as AI-made', async () => {
    const alpha = await login(ALPHA_PIN);
    const beta = await login(BETA_PIN);
    const { id } = await alpha.json<{ id: string }>('POST', '/api/recipes', recipe('Lachs mit Brokkoli und Reis', [['Lachsfilet', 500, 'g'], ['Brokkoli', 400, 'g'], ['Reis', 300, 'g'], ['Salz', 1, 'tl']]));
    const { descriptions, prompts, config } = withFakeAi();

    const session = (await (await call(config, alpha, 'GET', '/api/auth/session')).json()) as { dishImages: boolean };
    expect(session.dishImages).toBe(true);

    const first = await call(config, alpha, 'POST', `/api/recipes/${id}/image`);
    expect(first.status).toBe(200);
    const { imageUrl } = (await first.json()) as { imageUrl: string };
    expect(imageUrl).toMatch(/^\/api\/images\/t\/[^/]+\/recipes\/ai-.+\.jpg$/);
    // The text model gets the dish and what is visibly in it; pantry basics are left out.
    expect(descriptions).toHaveLength(1);
    expect(descriptions[0]).toContain('Lachs mit Brokkoli und Reis');
    expect(descriptions[0]).toContain('Lachsfilet');
    expect(descriptions[0]).not.toContain('Salz');
    // Its English description is what the image model sees, in card format.
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('pan-seared salmon fillet');
    expect(prompts[0]).toContain('[896x672]');
    // A phone photo at home, not styled food photography: that keeps the picture from looking generated.
    expect(prompts[0]).toContain('smartphone at home');

    const picture = await alpha.get(imageUrl);
    expect(picture.headers.get('Content-Type')).toBe('image/jpeg');
    expect(new TextDecoder().decode(await picture.arrayBuffer())).toBe('ABC'.repeat(400));
    expect((await beta.get(imageUrl)).status).toBe(404);
    expect((await call(config, beta, 'POST', `/api/recipes/${id}/image`)).status).toBe(404);

    // Asking again returns the stored picture without another AI call.
    expect(((await (await call(config, alpha, 'POST', `/api/recipes/${id}/image`)).json()) as { imageUrl: string }).imageUrl).toBe(imageUrl);
    expect(prompts).toHaveLength(1);
    expect(await alpha.json<RecipeDetailDto>('GET', `/api/recipes/${id}`)).toMatchObject({ imageUrl, imageGenerated: true });

    // "Anderes Bild": a new picture replaces the AI one, the old one is gone.
    const again = (await (await call(config, alpha, 'POST', `/api/recipes/${id}/image`, { replace: true })).json()) as { imageUrl: string };
    expect(again.imageUrl).not.toBe(imageUrl);
    expect(prompts).toHaveLength(2);
    expect((await alpha.get(imageUrl)).status).toBe(404);
    expect((await alpha.get(again.imageUrl)).status).toBe(200);
  });

  it('never replaces a photo of the household', async () => {
    const alpha = await login(ALPHA_PIN);
    const upload = await fetchUpload(alpha, new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9]), 'image/jpeg');
    const { key, url } = (await upload.json()) as { key: string; url: string };
    const { id } = await alpha.json<{ id: string }>('POST', '/api/recipes', recipe('Omas Eintopf', [['Kartoffeln', 800, 'g']], { imageKey: key }));
    const { prompts, config } = withFakeAi();
    const res = (await (await call(config, alpha, 'POST', `/api/recipes/${id}/image`, { replace: true })).json()) as { imageUrl: string };
    expect(res.imageUrl).toBe(url);
    expect(prompts).toHaveLength(0);
    expect(await alpha.json<RecipeDetailDto>('GET', `/api/recipes/${id}`)).toMatchObject({ imageUrl: url, imageGenerated: false });
  });

  it('says so when no AI is available and stops at the daily allowance', async () => {
    const alpha = await login(ALPHA_PIN);
    const { id } = await alpha.json<{ id: string }>('POST', '/api/recipes', recipe('Nudeln mit Pesto', [['Nudeln', 400, 'g']]));
    // The test configuration has no AI (LLM_PROVIDER = builtin).
    const unavailable = await alpha.send('POST', `/api/recipes/${id}/image`, {});
    expect(unavailable.status).toBe(503);
    expect(((await unavailable.json()) as ApiErrorBody).code).toBe('ai_unavailable');
    expect((await alpha.json<{ dishImages: boolean }>('GET', '/api/auth/session')).dishImages).toBe(false);

    const tenantId = (await alpha.json<{ tenant: { id: string } }>('GET', '/api/auth/session')).tenant.id;
    const repos = createRepos(createDb(env.DB), tenantId);
    for (let i = 0; i < DAILY_AI_IMAGES; i++) await repos.images.putBase64(`t/${tenantId}/recipes/ai-voll-${i}.jpg`, 'recipes', 'image/jpeg', 'QUJD');
    const { prompts, config } = withFakeAi();
    const full = await call(config, alpha, 'POST', `/api/recipes/${id}/image`);
    expect(full.status).toBe(429);
    expect(((await full.json()) as ApiErrorBody).code).toBe('image_quota');
    expect(prompts).toHaveLength(0);
  });

  it('lets the self-test write a dish without storing it', async () => {
    const { api } = await setupHousehold(ALPHA_PIN);
    const before = (await api.json<RecipeCardDto[]>('GET', '/api/recipes?status=suggested')).length;
    const result = await api.json<{ provider: string; usedFallback: boolean; accepted: { recipe: { title: string } }[] }>('POST', '/api/ai/test', {});
    expect(result).toMatchObject({ provider: 'builtin', usedFallback: true });
    expect(result.accepted).toHaveLength(1);
    expect(result.accepted[0]!.recipe.title.length).toBeGreaterThan(3);
    expect((await api.json<RecipeCardDto[]>('GET', '/api/recipes?status=suggested')).length).toBe(before);
    expect((await api.send('POST', '/api/ai/test', { model: '@cf/irgendein/modell' })).status).toBe(400);
  });
});

async function fetchUpload(api: Client, bytes: Uint8Array<ArrayBuffer>, type: string): Promise<Response> {
  const { SELF } = await import('cloudflare:test');
  return SELF.fetch('https://mealprep.test/api/uploads?kind=recipe', { method: 'POST', headers: { Cookie: api.cookie, 'Content-Type': type }, body: bytes });
}

describe('Bring! fallback export (signed link, no PIN)', () => {
  it('serves the open shopping items as schema.org Recipe for 24 hours', async () => {
    const alpha = await login(ALPHA_PIN);
    await alpha.json('POST', '/api/recipes', recipe('Reis mit Gemüse', [['Reis', 300, 'g'], ['Karotten', 300, 'g'], ['Brokkoli', 400, 'g']]));
    await alpha.json('PATCH', '/api/settings', { cookDays: [2], favoritesRatio: 100, onboardingDone: true });
    await alpha.json('POST', '/api/plans/2026-12-28/generate');
    const list = (await alpha.json<{ list: ShoppingListDto }>('GET', '/api/shopping/2026-12-28')).list;
    await alpha.json('PATCH', `/api/shopping/items/${list.items[0]!.id}`, { checked: 1 });

    const link = await alpha.json<{ url: string; deeplink: string; expiresAt: number }>('POST', '/api/bring/export-link/2026-12-28', {});
    expect(link.deeplink).toBe(
      `https://api.getbring.com/rest/bringrecipes/deeplink?url=${encodeURIComponent(link.url)}&source=web&baseQuantity=1&requestedQuantity=1`,
    );
    expect(link.expiresAt - Date.now()).toBeGreaterThan(23 * 3600_000);
    expect(link.expiresAt - Date.now()).toBeLessThanOrEqual(24 * 3600_000);

    // No cookie needed – the signature is the credential.
    const path = new URL(link.url).pathname;
    const page = await client().get(path);
    expect(page.status).toBe(200);
    expect(page.headers.get('X-Robots-Tag')).toContain('noindex');
    const html = await page.text();
    const jsonLd = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)![1]!) as { '@type': string; recipeIngredient: string[] };
    expect(jsonLd['@type']).toBe('Recipe');
    expect(jsonLd.recipeIngredient).toHaveLength(list.items.length - 1); // the bought item is left out
    expect(html).toContain('itemprop="ingredients"');
    expect(html).not.toContain(list.items[0]!.name === 'Reis' ? '>300 g Reis<' : `>${list.items[0]!.amount} ${list.items[0]!.name}<`);

    // Tampered, truncated and expired tokens are refused.
    const token = path.split('/').pop()!;
    expect((await client().get(`/export/bring/${token.slice(0, -3)}abc`)).status).toBe(410);
    expect((await client().get('/export/bring/garbage')).status).toBe(410);
    const payload = (await verifyToken<{ tenantId: string; planId: string; exp: number }>(token, env.SESSION_SECRET, 'bring-export'))!;
    expect(payload.planId).toBeTruthy();
    // A session cookie is not an export token.
    expect((await client().get(`/export/bring/${alpha.cookie.split('=')[1]}`)).status).toBe(410);
  });
});

describe('import and AI availability', () => {
  it('explains in German when the AI is needed but not configured', async () => {
    const alpha = await login(ALPHA_PIN);
    const res = await alpha.send('POST', '/api/import/text', { text: 'Zutaten: 200 g Reis, 1 Zwiebel. Zubereitung: Reis kochen.', source: 'instagram' });
    expect(res.status).toBe(503);
    expect(((await res.json()) as ApiErrorBody).code).toBe('ai_unavailable');
  });

  it('refuses Instagram links that are no post, and private addresses', async () => {
    const alpha = await login(ALPHA_PIN);
    const profile = await alpha.send('POST', '/api/import/url', { url: 'https://www.instagram.com/therawberry/' });
    expect(profile.status).toBe(400);
    expect(((await profile.json()) as ApiErrorBody).error).toContain('Beitrag oder Reel');
    // A reel needs the AI to read its caption; without it nothing is fetched at all.
    const reel = await alpha.send('POST', '/api/import/url', { url: 'https://www.instagram.com/reel/DXHJYQCAik1/' });
    expect(reel.status).toBe(503);
    expect(((await reel.json()) as ApiErrorBody).code).toBe('ai_unavailable');
    for (const url of ['http://localhost:8787/x', 'http://192.168.0.1/rezept', 'http://intranet/rezept']) {
      expect((await alpha.send('POST', '/api/import/url', { url })).status, url).toBe(400);
    }
  });
});

describe('first plan of a new household', () => {
  it('fills every cook day although there is no recipe of its own yet', async () => {
    // A household that never existed before, created the way a real setup does it.
    const { app } = await import('../src/worker/index');
    const fresh = { ...(env as unknown as AppEnv), APP_PIN: '864213', HOUSEHOLD_SLUG: 'frisch-eingezogen', HOUSEHOLD_NAME: 'Frisch eingezogen' };
    const signIn = await app.request(
      '/api/auth/login',
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.250' }, body: JSON.stringify({ pin: '864213' }) },
      fresh,
    );
    expect(signIn.status).toBe(200);
    const household = client((signIn.headers.get('Set-Cookie') ?? '').split(';')[0]);

    await household.json('PATCH', '/api/settings', { cookDays: [0, 1, 2, 3, 4, 5, 6], favoritesRatio: 60, onboardingDone: true });
    expect(await household.json<RecipeCardDto[]>('GET', '/api/recipes?status=library')).toEqual([]);
    const { plan } = await household.json<{ plan: PlanDto }>('POST', '/api/plans/2027-01-11/generate');
    // The slider alone would ask for 3 new dishes; the empty library needs all 7.
    expect(plan.entries).toHaveLength(7);
    expect(plan.stats).toMatchObject({ favorites: 0, suggestions: 7 });
  });
});

describe('cron jobs', () => {
  it('prepares next week for onboarded households and keeps the pool filled', async () => {
    const { api } = await setupHousehold(ALPHA_PIN);
    const outcomes = await runWeeklyPreparation(env, '2026-12-05', 10);
    expect(outcomes.find((o) => o.tenant === 'alpha')).toMatchObject({ ok: true });
    const { plan } = await api.json<{ plan: PlanDto | null }>('GET', `/api/plans/${WEEK}`);
    expect(plan?.entries.length).toBe(5);
    const pool = await api.json<RecipeCardDto[]>('GET', '/api/recipes?status=suggested');
    expect(pool.length).toBeGreaterThanOrEqual(8);
    // A household is prepared once per week: later runs leave it alone.
    expect(await runWeeklyPreparation(env, '2026-12-05', 10)).toEqual([]);
    expect((await api.json<RecipeCardDto[]>('GET', '/api/recipes?status=suggested')).length).toBe(pool.length);
  });

  it('prepares one household per run, so a run stays within the free plan limits', async () => {
    await login(ALPHA_PIN);
    const db = createDb(env.DB);
    const before = (await tenantStore(db).list()).filter((t) => t.preparedWeek !== '2027-01-04').length;
    expect(before).toBeGreaterThanOrEqual(2);
    await runWeeklyPreparation(env, '2026-12-30');
    expect((await tenantStore(db).list()).filter((t) => t.preparedWeek !== '2027-01-04')).toHaveLength(before - 1);
  });

  it('has nothing to sync when no household connected Bring!', async () => {
    expect(await runBringSync(env)).toEqual([]);
  });

  it('uses exactly the weekly cron expression that is configured in wrangler.jsonc', () => {
    // The runtime hands the configured string back; a mismatch would silently skip the weekly run.
    expect(env.TEST_CRONS).toHaveLength(2);
    expect(env.TEST_CRONS).toContain(WEEKLY_CRON);
    // Cloudflare counts 1 = Sunday … 7 = Saturday, so the weekday is spelled out.
    expect(WEEKLY_CRON).toMatch(/\bSAT$/);
  });
});
