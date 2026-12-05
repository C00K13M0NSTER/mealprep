import { formatAmount } from '../../../shared/units';
import type { BringItem } from './client';

export interface MappableItem {
  ingredientId: string | null;
  name: string;
  qty: number | null;
  unit: string | null;
  checked: 0 | 1 | 2;
}

/**
 * Maps our shopping list to Bring! articles (CLAUDE.md §8.2): `name` is the article name
 * of the German Bring! catalog (so it gets its icon), `specification` is the amount.
 * Items already bought or at home are left out; items sharing an article name are merged.
 */
export function toBringItems(items: readonly MappableItem[], bringNames: ReadonlyMap<string, string>): BringItem[] {
  const merged = new Map<string, string[]>();
  for (const item of items) {
    if (item.checked !== 0) continue;
    const name = ((item.ingredientId && bringNames.get(item.ingredientId)) || item.name).trim();
    if (!name) continue;
    const amount = formatAmount(item.qty, item.unit);
    const parts = merged.get(name) ?? [];
    if (amount) parts.push(amount);
    merged.set(name, parts);
  }
  return [...merged.entries()].map(([name, parts]) => ({ name, specification: parts.join(' + ') }));
}

export interface SyncPlan {
  /** Articles to create or update. */
  save: BringItem[];
  /** Article names to remove. */
  remove: string[];
  /** Articles that are on the list but are not ours: never touched. */
  skipped: string[];
  /** What we own after the sync, to be remembered for the next run. */
  owned: BringItem[];
}

/**
 * Decides what to change in Bring! so that syncing is idempotent and never touches
 * articles the family added themselves.
 *
 * - `current`: what is on the Bring! list right now
 * - `ours`: what we set for this plan during the last sync
 * - `desired`: what the plan needs now
 */
export function planSync(current: readonly BringItem[], ours: readonly BringItem[], desired: readonly BringItem[]): SyncPlan {
  const onList = new Map(current.map((i) => [i.name, i.specification]));
  const owned = new Map(ours.map((i) => [i.name, i.specification]));
  const plan: SyncPlan = { save: [], remove: [], skipped: [], owned: [] };

  for (const item of desired) {
    const listed = onList.get(item.name);
    const previous = owned.get(item.name);
    const isOurs = previous !== undefined;

    if (listed !== undefined) {
      // On the list. Ours only if we set it and nobody changed the amount since.
      if (!isOurs || listed !== previous) {
        plan.skipped.push(item.name);
        continue;
      }
      if (listed !== item.specification) plan.save.push(item);
      plan.owned.push(item);
      continue;
    }
    // Not on the list. If we already put exactly this on the list before, it was bought
    // or removed on purpose – do not bring it back.
    if (isOurs && previous === item.specification) {
      plan.owned.push(item);
      continue;
    }
    plan.save.push(item);
    plan.owned.push(item);
  }

  const wanted = new Set(desired.map((i) => i.name));
  for (const [name, specification] of owned) {
    if (wanted.has(name)) continue;
    // Only remove what is still exactly as we left it.
    if (onList.get(name) === specification) plan.remove.push(name);
  }
  return plan;
}
