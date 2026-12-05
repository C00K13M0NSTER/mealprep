/**
 * Client for the unofficial Bring! REST API.
 *
 * Bring! has no official public list API. Endpoints, headers and the API key are taken
 * 1:1 from the open-source reference implementations (CLAUDE.md §8.2) – nothing is guessed:
 *   - node-bring-api  https://github.com/foxriver76/node-bring-api  (src/bring.ts)
 *   - bring-api (Home Assistant)  https://github.com/miaucl/bring-api  (token refresh, expires_in)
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

export type BringErrorKind = 'auth' | 'network' | 'api';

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

type Fetcher = typeof fetch;

/** Lifetime assumed when the API does not report `expires_in`. */
const FALLBACK_TOKEN_TTL_SEC = 3600;

export class BringClient {
  constructor(private readonly fetcher: Fetcher = fetch) {}

  private async request(path: string, init: RequestInit, auth?: BringAuth): Promise<Response> {
    const headers: Record<string, string> = { ...BASE_HEADERS, ...((init.headers as Record<string, string>) ?? {}) };
    if (auth) {
      headers['Authorization'] = `Bearer ${auth.accessToken}`;
      headers['X-BRING-USER-UUID'] = auth.userUuid;
    }
    let response: Response;
    try {
      response = await this.fetcher(`${BASE_URL}${path}`, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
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
    let response: Response;
    try {
      response = await this.request('bringauth', {
        method: 'POST',
        body: new URLSearchParams({ email, password }),
      });
    } catch (error) {
      if (error instanceof BringError && (error.kind === 'auth' || error.status === 400)) {
        throw new BringError('auth', 'E-Mail oder Passwort für Bring! stimmen nicht.', error.status);
      }
      throw error;
    }
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if ('error' in data) throw new BringError('auth', 'E-Mail oder Passwort für Bring! stimmen nicht.');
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

  private async putList(auth: BringAuth, listUuid: string, fields: Record<string, string>): Promise<void> {
    await this.request(
      `bringlists/${listUuid}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: new URLSearchParams({ purchase: '', recently: '', specification: '', remove: '', sender: 'null', ...fields }).toString(),
      },
      auth,
    );
  }

  /** PUT bringlists/{listUuid} with purchase=<name>&specification=<amount> */
  saveItem(auth: BringAuth, listUuid: string, name: string, specification: string): Promise<void> {
    return this.putList(auth, listUuid, { purchase: name, specification });
  }

  /** PUT bringlists/{listUuid} with remove=<name> */
  removeItem(auth: BringAuth, listUuid: string, name: string): Promise<void> {
    return this.putList(auth, listUuid, { remove: name });
  }
}
