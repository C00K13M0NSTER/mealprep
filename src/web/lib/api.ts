import type { z } from 'zod';
import type {
  FitnessProfile,
  MemberInput,
  RecipeInput,
  SettingsPatch,
  TasteEntry,
  importPhotosSchema,
  importTextSchema,
} from '../../shared/schemas';
import type {
  ApiErrorBody,
  BringStatusDto,
  CatalogItemDto,
  FitnessDto,
  ImportDraftDto,
  KptnCookTeaserDto,
  MemberDto,
  NutritionDayDto,
  PlanDto,
  PrepSessionDto,
  RecipeCardDto,
  RecipeDetailDto,
  SessionDto,
  SettingsDto,
  ShoppingListDto,
  SwapAlternativeDto,
  TasteProfileDto,
} from '../../shared/types';
import type { SlotKey, UnitKey } from '../../shared/domain';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly details?: Record<string, string>,
  ) {
    super(message);
  }
}

/** Fired when the server no longer accepts the session, so the app can show the login. */
export const UNAUTHORIZED_EVENT = 'mealprep:unauthorized';
/** localStorage key of the last known session (household name and id only), used to open the app offline. */
export const SESSION_CACHE_KEY = 'mealprep.session';

async function request<T>(method: string, path: string, body?: unknown, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      ...init,
    });
  } catch {
    throw new ApiError(0, 'Keine Verbindung. Bitte prüfe dein Netz und versuche es noch einmal.', 'offline');
  }
  if (response.ok) return (await response.json()) as T;
  let error: ApiErrorBody = { error: 'Da ist etwas schiefgelaufen. Bitte versuche es noch einmal.' };
  try {
    error = (await response.json()) as ApiErrorBody;
  } catch {
    // keep the generic message
  }
  // The session probe and the login answer 401 as part of normal operation; only an
  // unexpected 401 on a data request means the session expired.
  if (response.status === 401 && !path.startsWith('/api/auth/')) {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
  throw new ApiError(response.status, error.error, error.code, error.details);
}

const get = <T>(path: string) => request<T>('GET', path);
const post = <T>(path: string, body: unknown = {}) => request<T>('POST', path, body);
const put = <T>(path: string, body: unknown) => request<T>('PUT', path, body);
const patch = <T>(path: string, body: unknown) => request<T>('PATCH', path, body);
const del = <T>(path: string) => request<T>('DELETE', path);

export interface RecipeFilters {
  q?: string;
  source?: string;
  status?: 'library' | 'suggested' | 'archived';
  tag?: string;
  maxTime?: number;
  equipment?: string;
  favorite?: boolean;
}

export interface BringList {
  listUuid: string;
  name: string;
}

export const api = {
  // ---- auth
  session: () => get<SessionDto>('/api/auth/session'),
  login: (pin: string) => post<SessionDto>('/api/auth/login', { pin }),
  logout: () => post<{ ok: true }>('/api/auth/logout'),
  changePin: (currentPin: string, newPin: string) => post<{ ok: true }>('/api/auth/pin', { currentPin, newPin }),
  setMember: (memberId: string | null) => post<SessionDto>('/api/auth/member', { memberId }),

  // ---- settings & household
  settings: () => get<SettingsDto>('/api/settings'),
  patchSettings: (values: SettingsPatch) => patch<SettingsDto>('/api/settings', values),
  // ---- fitness
  fitness: (memberId: string, weekStart: string) => get<FitnessDto>(`/api/fitness/${memberId}?week=${weekStart}`),
  saveFitness: (memberId: string, weekStart: string, profile: FitnessProfile) =>
    put<FitnessDto>(`/api/fitness/${memberId}?week=${weekStart}`, profile),
  swapFitness: (memberId: string, date: string, slot: string) => post<FitnessDto>(`/api/fitness/${memberId}/swap`, { date, slot }),
  fitnessShopping: (memberId: string, weekStart: string) => post<{ added: number }>(`/api/fitness/${memberId}/shopping`, { weekStart }),

  createMember: (input: MemberInput) => post<{ id: string; members: MemberDto[] }>('/api/members', input),
  updateMember: (id: string, input: MemberInput) => put<{ members: MemberDto[] }>(`/api/members/${id}`, input),
  deleteMember: (id: string) => del<{ members: MemberDto[] }>(`/api/members/${id}`),
  catalog: () => get<CatalogItemDto[]>('/api/catalog'),
  pantry: () => get<{ ingredientIds: string[] }>('/api/pantry'),
  setPantry: (ingredientIds: string[]) => put<{ ingredientIds: string[] }>('/api/pantry', { ingredientIds }),
  prices: () => get<{ store: string; ingredientId: string; packageSize: number; priceCents: number }[]>('/api/prices'),
  setPrice: (input: { ingredientId: string; store: string; packageSize: number; priceCents: number }) =>
    put<{ ok: true }>('/api/prices', input),
  deletePrice: (store: string, ingredientId: string) => del<{ ok: true }>(`/api/prices/${store}/${ingredientId}`),
  setBringName: (ingredientId: string, bringName: string | null) =>
    put<{ ok: true }>('/api/overrides', { ingredientId, bringName }),
  taste: () => get<TasteProfileDto>('/api/taste'),
  patchTaste: (values: { entries?: TasteEntry[]; freeTextLikes?: string }) => patch<TasteProfileDto>('/api/taste', values),
  refreshTaste: () => post<TasteProfileDto>('/api/taste/refresh'),

  // ---- recipes
  recipes: (filters: RecipeFilters = {}) => {
    const params = new URLSearchParams();
    if (filters.q) params.set('q', filters.q);
    if (filters.source) params.set('source', filters.source);
    if (filters.status) params.set('status', filters.status);
    if (filters.tag) params.set('tag', filters.tag);
    if (filters.maxTime) params.set('maxTime', String(filters.maxTime));
    if (filters.equipment) params.set('equipment', filters.equipment);
    if (filters.favorite) params.set('favorite', '1');
    const query = params.toString();
    return get<RecipeCardDto[]>(`/api/recipes${query ? `?${query}` : ''}`);
  },
  recipe: (id: string) => get<RecipeDetailDto>(`/api/recipes/${id}`),
  createRecipe: (input: RecipeInput) => post<{ id: string }>('/api/recipes', input),
  updateRecipe: (id: string, input: RecipeInput) => put<{ id: string }>(`/api/recipes/${id}`, input),
  deleteRecipe: (id: string) => del<{ ok: true }>(`/api/recipes/${id}`),
  setFavorite: (id: string, favorite: boolean) => post<{ ok: true }>(`/api/recipes/${id}/favorite`, { favorite }),
  adoptSuggestion: (id: string) => post<{ ok: true }>(`/api/recipes/${id}/adopt`),
  generateSuggestions: () => post<{ created: number; usedFallback?: boolean; message?: string }>('/api/suggestions/generate'),
  /** Creates (or returns) the AI picture of a dish without a photo; `replace` makes an AI picture anew. */
  dishImage: (id: string, replace = false) => post<{ imageUrl: string }>(`/api/recipes/${id}/image`, { replace }),
  /** Uploads an image (JPEG, PNG or WebP) and returns its storage key. */
  upload: (blob: Blob, kind: 'recipe' | 'import') =>
    request<{ key: string; url: string }>('POST', `/api/uploads?kind=${kind}`, undefined, {
      headers: { 'Content-Type': blob.type || 'image/jpeg' },
      body: blob,
    }),

  // ---- import (always followed by the review step)
  importUrl: (url: string) => post<ImportDraftDto>('/api/import/url', { url }),
  kptncookToday: () => get<{ recipes: KptnCookTeaserDto[] }>('/api/import/kptncook/today'),
  importText: (input: z.input<typeof importTextSchema>) => post<ImportDraftDto>('/api/import/text', input),
  importPhotos: (input: z.input<typeof importPhotosSchema>) => post<ImportDraftDto>('/api/import/photos', input),

  // ---- week plan
  plan: (weekStart: string) => get<{ plan: PlanDto | null }>(`/api/plans/${weekStart}`),
  generatePlan: (weekStart: string) => post<{ plan: PlanDto }>(`/api/plans/${weekStart}/generate`),
  addEntry: (weekStart: string, input: { date: string; slot: SlotKey; recipeId: string }) =>
    post<{ plan: PlanDto }>(`/api/plans/${weekStart}/entries`, input),
  confirmPlan: (weekStart: string) =>
    post<{ plan: PlanDto | null; bring: { ok: boolean; message: string } | null }>(`/api/plans/${weekStart}/confirm`),
  prepSession: (weekStart: string) => get<{ session: PrepSessionDto | null }>(`/api/plans/${weekStart}/prep`),
  nutrition: (weekStart: string) => get<{ days: NutritionDayDto[] }>(`/api/plans/${weekStart}/nutrition`),
  patchEntry: (id: string, values: { locked?: boolean; servings?: number }) =>
    patch<{ plan: PlanDto }>(`/api/entries/${id}`, values),
  removeEntry: (id: string) => del<{ plan: PlanDto }>(`/api/entries/${id}`),
  clearPlan: (weekStart: string) => del<{ plan: PlanDto }>(`/api/plans/${weekStart}/entries`),
  alternatives: (id: string, wish?: string) =>
    post<{ alternatives: SwapAlternativeDto[] }>(`/api/entries/${id}/alternatives`, wish ? { wish } : {}),
  swap: (id: string, input: { recipeId: string; reason?: string | null; wish?: string | null }) =>
    post<{ plan: PlanDto }>(`/api/entries/${id}/swap`, input),
  cooked: (id: string, input: { rating: 1 | -1 | null; memberId?: string | null }) =>
    post<{ plan: PlanDto; offerAdopt: boolean }>(`/api/entries/${id}/cooked`, input),

  // ---- shopping list
  shopping: (weekStart: string) => get<{ list: ShoppingListDto | null }>(`/api/shopping/${weekStart}`),
  patchShoppingItem: (id: string, values: { checked: 0 | 1 | 2; pantry?: boolean }) =>
    patch<{ ok: true }>(`/api/shopping/items/${id}`, values),
  addShoppingItem: (weekStart: string, input: { name: string; qty?: number | null; unit?: UnitKey | null }) =>
    post<{ list: ShoppingListDto | null }>(`/api/shopping/${weekStart}/items`, input),
  deleteShoppingItem: (id: string) => del<{ ok: true }>(`/api/shopping/items/${id}`),

  // ---- Bring!
  bring: () => get<BringStatusDto>('/api/bring'),
  bringConnect: (email: string, password: string) =>
    post<{ status: BringStatusDto; lists: BringList[] }>('/api/bring/connect', { email, password }),
  bringLists: () => get<{ lists: BringList[] }>('/api/bring/lists'),
  bringSetList: (listUuid: string, listName: string) => put<BringStatusDto>('/api/bring/list', { listUuid, listName }),
  bringSettings: (autoSync: boolean) => put<BringStatusDto>('/api/bring/settings', { autoSync }),
  bringDisconnect: () => del<BringStatusDto>('/api/bring'),
  bringSync: (weekStart: string) =>
    post<{ result: { ok: boolean; message: string; added: number; removed: number; skipped: number }; status: BringStatusDto }>(
      `/api/bring/sync/${weekStart}`,
    ),
  bringExportLink: (weekStart: string) =>
    post<{ url: string; deeplink: string; expiresAt: number }>(`/api/bring/export-link/${weekStart}`),
};

/** Stable TanStack Query keys. */
export const keys = {
  session: ['session'] as const,
  settings: ['settings'] as const,
  nearbyStores: (postalCode: string) => ['stores-nearby', postalCode] as const,
  fitness: (memberId: string, weekStart: string) => ['fitness', memberId, weekStart] as const,
  kptncookToday: ['kptncook-today'] as const,
  catalog: ['catalog'] as const,
  pantry: ['pantry'] as const,
  prices: ['prices'] as const,
  taste: ['taste'] as const,
  recipes: (filters: RecipeFilters = {}) => ['recipes', filters] as const,
  recipe: (id: string) => ['recipe', id] as const,
  plan: (weekStart: string) => ['plan', weekStart] as const,
  prep: (weekStart: string) => ['prep', weekStart] as const,
  nutrition: (weekStart: string) => ['nutrition', weekStart] as const,
  shopping: (weekStart: string) => ['shopping', weekStart] as const,
  bring: ['bring'] as const,
};

export const errorMessage = (error: unknown): string =>
  error instanceof ApiError ? error.message : 'Da ist etwas schiefgelaufen. Bitte versuche es noch einmal.';
