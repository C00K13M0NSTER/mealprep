import type { CatalogIngredient } from '../shared/catalog';
import type { CatalogIndex } from '../shared/ingredients';
import type { RecipeInput, Settings, TasteProfile } from '../shared/schemas';
import type { BuildDeps, PlannerMember, PlannerSettings } from '../planner';

/** Minimal text-completion contract; the worker's LlmProvider satisfies it structurally. */
export interface LlmClient {
  readonly name: string;
  complete(request: { system: string; prompt: string; maxTokens?: number }): Promise<string>;
}

/** A favourite shown to the model as a style example. */
export interface StyleExample {
  id: string;
  title: string;
  source: string;
  totalMin: number;
  ingredients: string[];
}

export interface SuggestionContext {
  settings: PlannerSettings & Pick<Settings, 'inspiredBy' | 'mainStore'>;
  members: PlannerMember[];
  catalog: readonly CatalogIngredient[];
  index: CatalogIndex;
  deps: BuildDeps;
  taste: TasteProfile | null;
  freeTextLikes: string;
  /** 3-5 favourites that define the style. */
  examples: StyleExample[];
  /** Dishes already planned for the week (variety, ingredient overlap). */
  plannedTitles: string[];
  /** Titles that already exist for this household (no duplicates). */
  existingTitles: string[];
  /** Month 1-12 for seasonality. */
  month: number;
  /** Optional free-text wish from "Tauschen". */
  wish?: string;
  count: number;
  maxTimeMin: number | null;
  /** Rough budget per serving that is still available, null = no hint. */
  budgetPerServingCents: number | null;
  seed: number;
}

export interface GeneratedSuggestion {
  recipe: RecipeInput;
  inspiredByTitles: string[];
  inspiredByRecipeIds: string[];
  meta: {
    provider: string;
    attempt: number;
    costPerServingCents: number;
    wish: string | null;
    generatedAt: number;
  };
}

export interface GenerationResult {
  suggestions: GeneratedSuggestion[];
  /** Candidates the deterministic validation threw away, with German reasons. */
  rejected: { title: string; reasons: string[] }[];
  usedFallback: boolean;
}
