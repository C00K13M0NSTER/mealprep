/**
 * Client for the unofficial Bring! REST API.
 *
 * Bring! has no official public list API. Endpoints, headers and the API key are taken
 * 1:1 from the open-source reference implementations (CLAUDE.md §8.2) – nothing is guessed:
 *   - node-bring-api  https://github.com/foxriver76/node-bring-api  (src/bring.ts)
 *   - bring-api (Home Assistant)  https://github.com/miaucl/bring-api  (token refresh, expires_in, batch update)
 * If Bring! changes the API, only this file needs to change; callers get a `BringError`
 * and the app falls back to the official recipe import (§8.3).
 */

const BASE_URL = 'https://api.getbring.com/rest/v2/';
const TIMEOUT_MS = 15_000;

/** Public client headers used by the Bring! web app (from node-bring-api). */
const BASE_HEADERS: Record<string, string> = {
  'X-BRING-API-KEY': 'cof4Nc6D8saplXjE3h3HXqHH8m7VU2i1Gs0g85Sp',
  'X-BRING-CLIENT': 'webApp',
  'X-BRING-CLIENT-SOURCE': 'webApp',
  'X-BRING-COUNTRY': 'DE',
};

export type BringErrorKind = 'auth' | 'network' | 'api' | 'config';

export class BringError extends Error {
  constructor(
    readonly kind: BringErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export interface BringAuth {
  userUuid: string;
  accessToken: string;
  refreshToken: string | null;
  /** Epoch milliseconds. */
  expiresAt: number;
}

export interface BringList {
  listUuid: string;
  name: string;
}

export interface BringItem {
  name: string;
  specification: string;
}

/** One change to a list: put an article on it (or update its amount), or take it off. */
export interface BringChange extends BringItem {
  operation: 'TO_PURCHASE' | 'REMOVE';
}

/** Changes per request. A whole week fits into one or two requests, far below the 50 subrequests of Cloudflare's free plan. */
const CHANGES_PER_REQUEST = 50;

type Fetcher = typeof fetch;

/** Lifetime assumed when the API does not report `expires_in`. */
const FALLBACK_TOKEN_TTL_SEC = 3600;

export class BringClient {
  /**
   * The default must not be the bare global: stored on the instance and called as
   * `this.fetcher(…)`, `fetch` would run with the client as `this`, which the Workers
   * runtime rejects ("Illegal invocation") before any request leaves.
   */
  constructor(private readonly fetcher: Fetcher = (input, init) => fetch(input, init)) {}

  private async request(path: string, init: RequestInit, auth?: BringAuth): Promise<Response> {
    const headers: Record<string, string> = { ...BASE_HEADERS, ...((init.headers as Record<string, string>) ?? {}) };
    if (auth) {
      headers['Authorization'] = `Bearer ${auth.accessToken}`;
      headers['X-BRING-USER-UUID'] = auth.userUuid;
    }
    let response: Response;
    try {
      response = await this.fetcher(`${BASE_URL}${path}`, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      // The cause goes to the log (name and message of the error, never credentials).
      console.error(
        JSON.stringify({ level: 'error', scope: 'bring', path: path.split('/')[0], name: error instanceof Error ? error.name : 'unknown', detail: error instanceof Error ? error.message.slice(0, 160) : '' }),
      );
      throw new BringError('network', 'Bring! ist gerade nicht erreichbar.');
    }
    if (response.status === 401 || response.status === 403) {
      throw new BringError('auth', 'Bring! hat die Anmeldung abgelehnt.', response.status);
    }
    if (!response.ok) {
      throw new BringError('api', `Bring! hat mit Status ${response.status} geantwortet.`, response.status);
    }
    return response;
  }

  private toAuth(data: Record<string, unknown>, userUuid?: string): BringAuth {
    const accessToken = typeof data.access_token === 'string' ? data.access_token : '';
    const uuid = typeof data.uuid === 'string' ? data.uuid : (userUuid ?? '');
    if (!accessToken || !uuid) throw new BringError('api', 'Bring! hat eine unerwartete Antwort geliefert.');
    const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : FALLBACK_TOKEN_TTL_SEC;
    return {
      userUuid: uuid,
      accessToken,
      refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : null,
      // Renew a little early.
      expiresAt: Date.now() + Math.max(60, expiresIn - 120) * 1000,
    };
  }

  /** POST bringauth with e-mail and password. */
  async login(email: string, password: string): Promise<BringAuth> {
    // Accounts created with Google, Apple or Facebook have no password until one is set in Bring!.
    const rejected =
      'E-Mail oder Passwort für Bring! stimmen nicht. Meldet ihr euch bei Bring! über Google, Apple oder Facebook an, ' +
      'legt dort zuerst ein Passwort fest (Profil → Weitere Einstellungen → Passwort ändern).';
    let response: Response;
    try {
      response = await this.request('bringauth', {
        method: 'POST',
        body: new URLSearchParams({ email, password }),
      });
    } catch (error) {
      if (error instanceof BringError && (error.kind === 'auth' || error.status === 400)) {
        throw new BringError('auth', rejected, error.status);
      }
      throw error;
    }
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if ('error' in data) throw new BringError('auth', rejected);
    return this.toAuth(data);
  }

  /** POST bringauth/token with grant_type=refresh_token. */
  async refresh(auth: BringAuth): Promise<BringAuth> {
    if (!auth.refreshToken) throw new BringError('auth', 'Kein Refresh-Token vorhanden.');
    const response = await this.request(
      'bringauth/token',
      {
        method: 'POST',
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: auth.refreshToken }),
      },
      auth,
    );
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const next = this.toAuth(data, auth.userUuid);
    return { ...next, refreshToken: next.refreshToken ?? auth.refreshToken };
  }

  /** GET bringusers/{uuid}/lists */
  async loadLists(auth: BringAuth): Promise<BringList[]> {
    const response = await this.request(`bringusers/${auth.userUuid}/lists`, { method: 'GET' }, auth);
    const data = (await response.json()) as { lists?: { listUuid: string; name: string }[] };
    return (data.lists ?? []).map((l) => ({ listUuid: l.listUuid, name: l.name }));
  }

  /** GET bringlists/{listUuid} – articles currently on the list ("purchase"). */
  async getItems(auth: BringAuth, listUuid: string): Promise<BringItem[]> {
    const response = await this.request(`bringlists/${listUuid}`, { method: 'GET' }, auth);
    const data = (await response.json()) as { purchase?: { name: string; specification?: string }[] };
    return (data.purchase ?? []).map((i) => ({ name: i.name, specification: i.specification ?? '' }));
  }

  /**
   * PUT bringlists/{listUuid}/items with a JSON list of changes – `batch_update_list` of
   * bring-api (Home Assistant), including the fixed position fields it sends. Without an
   * item uuid Bring! addresses the article by name, like the single-item endpoint does.
   */
  async applyChanges(auth: BringAuth, listUuid: string, changes: readonly BringChange[]): Promise<void> {
    for (let i = 0; i < changes.length; i += CHANGES_PER_REQUEST) {
      await this.request(
        `bringlists/${listUuid}/items`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            changes: changes.slice(i, i + CHANGES_PER_REQUEST).map((change) => ({
              accuracy: '0.0',
              altitude: '0.0',
              latitude: '0.0',
              longitude: '0.0',
              itemId: change.name,
              spec: change.specification,
              uuid: null,
              operation: change.operation,
            })),
            sender: '',
          }),
        },
        auth,
      );
    }
  }
}
