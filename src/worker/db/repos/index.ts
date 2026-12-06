import { readAll, type Db, type Read } from '../client';
import { fitnessRepo } from './fitness';
import { membersRepo, settingsRepo } from './household';
import { imagesRepo } from './images';
import { bringRepo, feedbackRepo, importJobsRepo, overridesRepo, pantryRepo, pricesRepo, tasteRepo } from './misc';
import { plansRepo, shoppingRepo } from './plans';
import { recipesRepo } from './recipes';

/**
 * The only way routes and services reach business data (CLAUDE.md §3 rule 2):
 * every repository is bound to one tenant and adds `tenant_id` to each query.
 */
export function createRepos(db: Db, tenantId: string) {
  if (!tenantId) throw new Error('createRepos requires a tenant id');
  return {
    tenantId,
    /** Sends several reads of this household to D1 in one batch (one query against the free plan's limit). */
    read: <const R extends readonly Read<unknown>[]>(reads: R) => readAll(db, reads),
    members: membersRepo(db, tenantId),
    settings: settingsRepo(db, tenantId),
    fitness: fitnessRepo(db, tenantId),
    recipes: recipesRepo(db, tenantId),
    feedback: feedbackRepo(db, tenantId),
    taste: tasteRepo(db, tenantId),
    pantry: pantryRepo(db, tenantId),
    prices: pricesRepo(db, tenantId),
    overrides: overridesRepo(db, tenantId),
    plans: plansRepo(db, tenantId),
    shopping: shoppingRepo(db, tenantId),
    bring: bringRepo(db, tenantId),
    importJobs: importJobsRepo(db, tenantId),
    images: imagesRepo(db, tenantId),
  };
}

export type Repos = ReturnType<typeof createRepos>;
export type { StoredRecipe, StoredRecipeWithSteps, StoredIngredient } from './recipes';
export type { PlanRow, EntryRow, NewEntry, ShoppingItemRow, NewShoppingItem } from './plans';
export type { BringConnectionRow } from './misc';
