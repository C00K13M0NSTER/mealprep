import { env } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';
import { decryptSecret, encryptSecret } from '../src/worker/crypto';
import { createDb } from '../src/worker/db/client';
import { tenantStore } from '../src/worker/db/global';
import { createRepos, type Repos } from '../src/worker/db/repos';
import { BringClient, BringError, type BringItem } from '../src/worker/integrations/bring/client';
import { planSync, toBringItems } from '../src/worker/integrations/bring/mapper';
import { syncPlanToBring } from '../src/worker/integrations/bring/sync';

const item = (name: string, specification = ''): BringItem => ({ name, specification });

describe('toBringItems', () => {
  const names = new Map([
    ['tomaten', 'Tomaten'],
    ['kirschtomaten', 'Tomaten'],
    ['haehnchenbrust', 'Hähnchen'],
  ]);

  it('uses Bring! article names, amounts as specification, and skips done items', () => {
    const result = toBringItems(
      [
        { ingredientId: 'haehnchenbrust', name: 'Hähnchenbrust', qty: 500, unit: 'g', checked: 0 },
        { ingredientId: 'tomaten', name: 'Tomaten', qty: 4, unit: 'stk', checked: 0 },
        { ingredientId: 'kirschtomaten', name: 'Kirschtomaten', qty: 250, unit: 'g', checked: 0 },
        { ingredientId: null, name: 'Küchenrolle', qty: null, unit: null, checked: 0 },
        { ingredientId: 'reis', name: 'Reis', qty: 500, unit: 'g', checked: 1 },
        { ingredientId: 'salz', name: 'Salz', qty: null, unit: null, checked: 2 },
      ],
      names,
    );
    expect(result).toEqual([
      item('Hähnchen', '500 g'),
      item('Tomaten', '4 Stück + 250 g'),
      item('Küchenrolle', ''),
    ]);
  });
});

describe('planSync (idempotent, never touches manual articles)', () => {
  it('adds everything on the first sync', () => {
    const plan = planSync([], [], [item('Milch', '1 l'), item('Eier', '10 Stück')]);
    expect(plan.save).toEqual([item('Milch', '1 l'), item('Eier', '10 Stück')]);
    expect(plan.remove).toEqual([]);
    expect(plan.owned).toHaveLength(2);
  });

  it('does nothing when nothing changed', () => {
    const ours = [item('Milch', '1 l')];
    const plan = planSync([item('Milch', '1 l'), item('Schokolade')], ours, ours);
    expect(plan.save).toEqual([]);
    expect(plan.remove).toEqual([]);
    expect(plan.owned).toEqual(ours);
  });

  it('updates and removes only our own articles', () => {
    const current = [item('Milch', '1 l'), item('Reis', '500 g'), item('Schokolade', '2 Tafeln')];
    const ours = [item('Milch', '1 l'), item('Reis', '500 g')];
    const plan = planSync(current, ours, [item('Milch', '2 l')]);
    expect(plan.save).toEqual([item('Milch', '2 l')]);
    expect(plan.remove).toEqual(['Reis']);
    expect(plan.remove).not.toContain('Schokolade');
  });

  it('leaves an article alone that the family put on the list themselves', () => {
    const plan = planSync([item('Milch', 'die gute')], [], [item('Milch', '1 l')]);
    expect(plan.save).toEqual([]);
    expect(plan.skipped).toEqual(['Milch']);
    expect(plan.owned).toEqual([]);
  });

  it('gives up ownership when the family edited our article', () => {
    const plan = planSync([item('Milch', '3 l bitte')], [item('Milch', '1 l')], [item('Milch', '1 l')]);
    expect(plan.save).toEqual([]);
    expect(plan.skipped).toEqual(['Milch']);
    // …and does not delete it later either
    expect(planSync([item('Milch', '3 l bitte')], [item('Milch', '1 l')], []).remove).toEqual([]);
  });

  it('does not bring back an article that was already bought', () => {
    const ours = [item('Milch', '1 l')];
    const plan = planSync([], ours, ours);
    expect(plan.save).toEqual([]);
    expect(plan.owned).toEqual(ours);
    // a changed amount is a new need
    expect(planSync([], ours, [item('Milch', '2 l')]).save).toEqual([item('Milch', '2 l')]);
  });
});

describe('tenant secrets', () => {
  it('are encrypted with AES-GCM and bound to their tenant', async () => {
    const key = env.DATA_ENCRYPTION_KEY!;
    const a = await encryptSecret('geheimes-passwort', key, 'tenant-a');
    const b = await encryptSecret('geheimes-passwort', key, 'tenant-a');
    expect(a).not.toContain('geheimes');
    expect(a).not.toBe(b); // fresh IV every time
    expect(await decryptSecret(a, key, 'tenant-a')).toBe('geheimes-passwort');
    await expect(decryptSecret(a, key, 'tenant-b')).rejects.toThrow();
    await expect(decryptSecret(a, 'another-key', 'tenant-a')).rejects.toThrow();
  });
});

// Long and distinctive, so "is not contained in the ciphertext" cannot fail by chance.
const BRING_PASSWORD = 'bring-test-passwort-4711';

/** In-memory stand-in for the Bring! API with the same endpoints the client calls. */
function fakeBring(initial: BringItem[] = [], options: { password?: string } = {}) {
  const list = new Map(initial.map((i) => [i.name, i.specification]));
  const calls: string[] = [];
  let token = 0;
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const path = url.replace('https://api.getbring.com/rest/v2/', '');
    calls.push(`${method} ${path}`);
    const headers = new Headers(init?.headers);
    if (path === 'bringauth') {
      const body = init?.body as URLSearchParams;
      if (body.get('password') !== (options.password ?? BRING_PASSWORD)) return Response.json({ error: 'x', message: 'no' }, { status: 401 });
      token++;
      return Response.json({ uuid: 'user-1', name: 'Test', access_token: `token-${token}`, refresh_token: 'refresh', expires_in: 3600 });
    }
    if (headers.get('Authorization') !== `Bearer token-${token}` || headers.get('X-BRING-API-KEY') === null) {
      return new Response('unauthorized', { status: 401 });
    }
    if (path === 'bringusers/user-1/lists') return Response.json({ lists: [{ listUuid: 'list-1', name: 'Zuhause', theme: 'x' }] });
    if (path === 'bringlists/list-1' && method === 'GET') {
      return Response.json({ uuid: 'list-1', purchase: [...list].map(([name, specification]) => ({ name, specification })), recently: [] });
    }
    if (path === 'bringlists/list-1/items' && method === 'PUT') {
      const body = JSON.parse(String(init?.body)) as { changes: { itemId: string; spec: string; operation: string }[] };
      for (const change of body.changes) {
        if (change.operation === 'TO_PURCHASE') list.set(change.itemId, change.spec);
        if (change.operation === 'REMOVE') list.delete(change.itemId);
      }
      return new Response(null, { status: 204 });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { list, calls, client: new BringClient(fetcher), expireToken: () => (token += 100) };
}

async function connectedRepos(slug: string): Promise<Repos> {
  const db = createDb(env.DB);
  const tenant = await tenantStore(db).create({ slug, name: slug, pinHash: 'x', pinSalt: 'y', bootstrapFingerprint: null });
  const repos = createRepos(db, tenant.id);
  await repos.bring.connect({
    emailEnc: await encryptSecret('familie@example.com', env.DATA_ENCRYPTION_KEY!, tenant.id),
    passwordEnc: await encryptSecret(BRING_PASSWORD, env.DATA_ENCRYPTION_KEY!, tenant.id),
    userUuid: null,
    tokenEnc: null,
    tokenExpiresAt: null,
  });
  await repos.bring.update({ listUuid: 'list-1', listName: 'Zuhause' });
  return repos;
}

const shopping = (entries: [id: string, name: string, qty: number, unit: string, checked?: 0 | 1 | 2][]) =>
  entries.map(([ingredientId, name, qty, unit, checked = 0]) => ({ ingredientId, name, qty, unit, checked }));

describe('syncPlanToBring', () => {
  const names = new Map([
    ['milch', 'Milch'],
    ['reis', 'Reis'],
  ]);

  it('logs in, pushes the list and stores credentials and token only encrypted', async () => {
    const repos = await connectedRepos('bring-a');
    const bring = fakeBring([item('Schokolade', '2 Tafeln')]);
    const result = await syncPlanToBring(env, repos, 'plan-1', shopping([['milch', 'Milch', 1000, 'ml'], ['reis', 'Reis', 500, 'g']]), names, bring.client);
    expect(result).toMatchObject({ ok: true, added: 2, removed: 0 });
    expect(Object.fromEntries(bring.list)).toEqual({ Schokolade: '2 Tafeln', Milch: '1 l', Reis: '500 g' });

    const conn = (await repos.bring.get())!;
    expect(conn.lastStatus).toBe('ok');
    expect(conn.pendingPlanId).toBeNull();
    expect(conn.tokenEnc).toBeTruthy();
    for (const stored of [conn.emailEnc, conn.passwordEnc, conn.tokenEnc!]) {
      expect(stored).not.toContain('familie@example.com');
      expect(stored).not.toContain(BRING_PASSWORD);
      expect(stored).not.toContain('token-');
    }
    expect((await repos.bring.syncItems('plan-1')).map((i) => i.bringName).sort()).toEqual(['Milch', 'Reis']);
  });

  it('is idempotent and only touches its own articles on re-sync', async () => {
    const repos = await connectedRepos('bring-b');
    const bring = fakeBring([item('Schokolade', '2 Tafeln')]);
    const first = shopping([['milch', 'Milch', 1000, 'ml'], ['reis', 'Reis', 500, 'g']]);
    await syncPlanToBring(env, repos, 'plan-1', first, names, bring.client);

    const before = bring.calls.filter((c) => c.startsWith('PUT')).length;
    const again = await syncPlanToBring(env, repos, 'plan-1', first, names, bring.client);
    expect(again).toMatchObject({ ok: true, added: 0, removed: 0 });
    expect(bring.calls.filter((c) => c.startsWith('PUT')).length).toBe(before);
    // The cached token is reused: still only one login.
    expect(bring.calls.filter((c) => c === 'POST bringauth')).toHaveLength(1);

    // Re-plan: rice is gone, milk doubled, the family's chocolate stays.
    const changed = await syncPlanToBring(env, repos, 'plan-1', shopping([['milch', 'Milch', 2000, 'ml']]), names, bring.client);
    expect(changed).toMatchObject({ ok: true, added: 1, removed: 1 });
    expect(Object.fromEntries(bring.list)).toEqual({ Schokolade: '2 Tafeln', Milch: '2 l' });
  });

  it('logs in again when the token was rejected', async () => {
    const repos = await connectedRepos('bring-c');
    const bring = fakeBring();
    await syncPlanToBring(env, repos, 'plan-1', shopping([['milch', 'Milch', 1000, 'ml']]), names, bring.client);
    bring.expireToken();
    const result = await syncPlanToBring(env, repos, 'plan-1', shopping([['reis', 'Reis', 500, 'g']]), names, bring.client);
    expect(result.ok).toBe(true);
    expect(bring.calls.filter((c) => c === 'POST bringauth').length).toBeGreaterThanOrEqual(2);
    expect(bring.list.has('Reis')).toBe(true);
  });

  it('records a clear error and keeps the plan pending for the retry', async () => {
    const repos = await connectedRepos('bring-d');
    const bring = fakeBring([], { password: 'changed-in-bring' });
    const result = await syncPlanToBring(env, repos, 'plan-9', shopping([['milch', 'Milch', 1000, 'ml']]), names, bring.client);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('Bring!');
    const conn = (await repos.bring.get())!;
    expect(conn).toMatchObject({ lastStatus: 'error', pendingPlanId: 'plan-9', retryCount: 1 });
    expect((await repos.bring.recentLog())[0]?.status).toBe('error');
  });

  it('sends a whole week in a few requests, not one per article', async () => {
    // Cloudflare's free plan allows 50 subrequests per invocation.
    const repos = await connectedRepos('bring-f');
    const bring = fakeBring();
    const many = Array.from({ length: 70 }, (_, i) => [`artikel-${i}`, `Artikel ${i}`, 100 + i, 'g'] as [string, string, number, string]);
    const result = await syncPlanToBring(env, repos, 'plan-1', shopping(many), new Map(many.map(([id, name]) => [id, name])), bring.client);
    expect(result).toMatchObject({ ok: true, added: 70 });
    expect(bring.list.size).toBe(70);
    expect(bring.calls.length).toBeLessThanOrEqual(5);
  });

  it('reports a missing connection or list instead of throwing', async () => {
    const db = createDb(env.DB);
    const tenant = await tenantStore(db).create({ slug: 'bring-e', name: 'e', pinHash: 'x', pinSalt: 'y', bootstrapFingerprint: null });
    const result = await syncPlanToBring(env, createRepos(db, tenant.id), 'plan-1', [], names, fakeBring().client);
    expect(result).toMatchObject({ ok: false, message: 'Bring! ist nicht verbunden.' });
  });
});

describe('BringClient', () => {
  it('sends the reference headers, a form-encoded login and JSON list changes', async () => {
    const seen: { url: string; headers: Headers; body: string }[] = [];
    const client = new BringClient((async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push({ url: String(input), headers: new Headers(init?.headers), body: String(init?.body ?? '') });
      return String(input).endsWith('bringauth')
        ? Response.json({ uuid: 'u', access_token: 't', refresh_token: 'r', expires_in: 600 })
        : new Response(null, { status: 204 });
    }) as typeof fetch);
    const auth = await client.login('a@b.de', 'geheim & sicher');
    await client.applyChanges(auth, 'list', [
      { name: 'Crème fraîche', specification: '200 g', operation: 'TO_PURCHASE' },
      { name: 'Reis', specification: '', operation: 'REMOVE' },
    ]);

    expect(seen[0]?.url).toBe('https://api.getbring.com/rest/v2/bringauth');
    expect(seen[0]?.headers.get('X-BRING-API-KEY')).toBeTruthy();
    expect(seen[0]?.headers.get('X-BRING-CLIENT')).toBe('webApp');
    expect(new URLSearchParams(seen[0]?.body).get('password')).toBe('geheim & sicher');
    expect(seen[1]?.url).toBe('https://api.getbring.com/rest/v2/bringlists/list/items');
    expect(seen[1]?.headers.get('Authorization')).toBe('Bearer t');
    expect(seen[1]?.headers.get('X-BRING-USER-UUID')).toBe('u');
    expect(seen[1]?.headers.get('Content-Type')).toBe('application/json');
    expect(JSON.parse(seen[1]?.body ?? '{}')).toEqual({
      changes: [
        { accuracy: '0.0', altitude: '0.0', latitude: '0.0', longitude: '0.0', itemId: 'Crème fraîche', spec: '200 g', uuid: null, operation: 'TO_PURCHASE' },
        { accuracy: '0.0', altitude: '0.0', latitude: '0.0', longitude: '0.0', itemId: 'Reis', spec: '', uuid: null, operation: 'REMOVE' },
      ],
      sender: '',
    });
  });

  it('calls the global fetch the way the Workers runtime accepts it', async () => {
    // workerd rejects `fetch` when it is called as a method of another object ("Illegal invocation").
    const strictFetch = function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      return Promise.resolve(Response.json({ uuid: 'u', access_token: 't', refresh_token: 'r', expires_in: 600 }));
    };
    vi.stubGlobal('fetch', strictFetch);
    try {
      await expect(new BringClient().login('a@b.de', 'x')).resolves.toMatchObject({ userUuid: 'u', accessToken: 't' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('turns failures into typed errors without leaking details', async () => {
    const down = new BringClient((async () => {
      throw new Error('socket hang up at 10.0.0.1');
    }) as unknown as typeof fetch);
    await expect(down.login('a@b.de', 'x')).rejects.toMatchObject({ kind: 'network' });

    const rejecting = new BringClient((async () => new Response('{}', { status: 401 })) as unknown as typeof fetch);
    const error = await rejecting.login('a@b.de', 'x').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BringError);
    expect((error as BringError).kind).toBe('auth');
    expect((error as BringError).message).not.toContain('a@b.de');
  });
});
