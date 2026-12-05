import { env, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { hashPin, signToken, verifyPin, verifyToken } from '../src/worker/crypto';
import { createDb } from '../src/worker/db/client';
import { tenantStore, throttleStore } from '../src/worker/db/global';
import type { AppEnv } from '../src/worker/env';
import { backoffDelayMs, ensureBootstrap, parseBootstrap, registerFailure, throttleWaitSec } from '../src/worker/services/auth';
import type { ApiErrorBody, SessionDto } from '../src/shared/types';
import { ALPHA_PIN, BETA_PIN, client, freshIp, login, ORIGIN } from './http';

const loginRequest = (pin: unknown, ip: string) =>
  SELF.fetch(`${ORIGIN}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify({ pin }),
  });

describe('PIN login', () => {
  it('identifies the household by its PIN and sets a signed, HttpOnly session cookie', async () => {
    const res = await loginRequest(ALPHA_PIN, freshIp());
    expect(res.status).toBe(200);
    const session = (await res.json()) as SessionDto;
    expect(session.tenant).toMatchObject({ slug: 'alpha', name: 'Haushalt Alpha' });
    expect(session.onboardingDone).toBe(false);

    const cookie = res.headers.get('Set-Cookie') ?? '';
    expect(cookie).toMatch(/^mp_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Max-Age=2592000/); // 30 days

    const beta = await (await loginRequest(BETA_PIN, freshIp())).json<SessionDto>();
    expect(beta.tenant.slug).toBe('beta');
    expect(beta.tenant.id).not.toBe(session.tenant.id);
  });

  it('stores only a salted hash of the PIN', async () => {
    await loginRequest(ALPHA_PIN, freshIp());
    const tenant = (await tenantStore(createDb(env.DB)).getBySlug('alpha'))!;
    expect(JSON.stringify(tenant)).not.toContain(ALPHA_PIN);
    expect(tenant.pinHash.length).toBeGreaterThan(30);
    expect(await verifyPin(ALPHA_PIN, tenant.pinHash, tenant.pinSalt)).toBe(true);
    expect(await verifyPin('000000', tenant.pinHash, tenant.pinSalt)).toBe(false);
    const other = await hashPin(ALPHA_PIN);
    expect(other.hash).not.toBe(tenant.pinHash); // different salt
  });

  it('still accepts a hash from before the round count was stored and renews it at login', async () => {
    await loginRequest(BETA_PIN, freshIp());
    const store = tenantStore(createDb(env.DB));
    const before = (await store.getBySlug('beta'))!;
    // 100 000 rounds without a prefix: what the first deployed version wrote.
    const salt = new Uint8Array(16).fill(7);
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(BETA_PIN), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, key, 256);
    await store.updatePin(before.id, new Uint8Array(bits).toBase64({ alphabet: 'base64url', omitPadding: true }), salt.toBase64({ alphabet: 'base64url', omitPadding: true }));

    expect((await loginRequest('999999', freshIp())).status).toBe(401);
    expect((await loginRequest(BETA_PIN, freshIp())).status).toBe(200);
    const after = (await store.getBySlug('beta'))!;
    expect(after.pinHash).toMatch(/^10000\./);
    expect(await verifyPin(BETA_PIN, after.pinHash, after.pinSalt)).toBe(true);
    expect((await loginRequest(BETA_PIN, freshIp())).status).toBe(200);
  });

  it('rejects a wrong or malformed PIN with a German message', async () => {
    const wrong = await loginRequest('999999', freshIp());
    expect(wrong.status).toBe(401);
    expect(((await wrong.json()) as ApiErrorBody).error).toMatch(/^Diese PIN stimmt leider nicht\./);
    expect(wrong.headers.get('Set-Cookie')).toBeNull();

    const malformed = await loginRequest('12ab', freshIp());
    expect(malformed.status).toBe(400);
    expect(((await malformed.json()) as ApiErrorBody).error).toContain('PIN');
  });

  it('backs off exponentially after repeated failures, even for the correct PIN', async () => {
    const ip = freshIp();
    for (let i = 0; i < 3; i++) expect((await loginRequest('111111', ip)).status).toBe(401);
    const blocked = await loginRequest(ALPHA_PIN, ip);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(((await blocked.json()) as ApiErrorBody).error).toContain('Fehlversuche');
    // Another device is not affected.
    expect((await loginRequest(ALPHA_PIN, freshIp())).status).toBe(200);

    expect([0, 2, 3, 4, 5, 20].map((n) => backoffDelayMs(n))).toEqual([0, 0, 5000, 10000, 20000, 900000]);
  });

  it('tracks the backoff per key in the database', async () => {
    const db = createDb(env.DB);
    const keys = [{ key: `tenant:test-${Date.now()}`, freeAttempts: 2 }];
    expect(await throttleWaitSec(db, keys)).toBe(0);
    await registerFailure(db, keys);
    expect(await throttleWaitSec(db, keys)).toBe(0);
    await registerFailure(db, keys);
    expect(await throttleWaitSec(db, keys)).toBeGreaterThan(0);
    expect((await throttleStore(db).get(keys[0]!.key))?.failures).toBe(2);
  });
});

describe('session protection', () => {
  it('protects the API and the app shell, but not /health', async () => {
    const anonymous = client();
    for (const path of ['/api/settings', '/api/recipes', '/api/plans/2026-12-07', '/api/bring', '/api/auth/session']) {
      const res = await anonymous.get(path);
      expect(res.status, path).toBe(401);
      expect(((await res.json()) as ApiErrorBody).error).toBe('Bitte melde dich mit deiner PIN an.');
    }
    for (const path of ['/', '/woche', '/rezepte/abc']) {
      const res = await anonymous.get(path);
      expect(res.status, path).toBe(302);
      expect(res.headers.get('Location')).toBe('/login');
    }
    expect((await anonymous.get('/health')).status).toBe(200);
    expect((await anonymous.send('POST', '/api/does-not-exist', {})).status).toBe(401);
  });

  it('accepts a valid session and rejects tampered or expired ones', async () => {
    const alpha = await login(ALPHA_PIN);
    const session = await alpha.json<SessionDto>('GET', '/api/auth/session');
    expect(session.tenant.slug).toBe('alpha');

    const [name, token] = alpha.cookie.split('=');
    const [body, signature] = token!.split('.');
    const forgedBody = btoa(JSON.stringify({ tenantId: 'someone-else', memberId: null, exp: 9999999999 })).replace(/=+$/, '');
    for (const forged of [`${forgedBody}.${signature}`, `${body}.${signature!.slice(0, -2)}xx`, `${body}`, 'garbage']) {
      expect((await client(`${name}=${forged}`).get('/api/settings')).status).toBe(401);
    }

    const expired = await signToken({ tenantId: session.tenant.id, memberId: null, exp: 1 }, env.SESSION_SECRET, 'session');
    expect((await client(`${name}=${expired}`).get('/api/settings')).status).toBe(401);
    // A token signed for another purpose (e.g. an export link) is not a session.
    const wrongPurpose = await signToken({ tenantId: session.tenant.id, memberId: null, exp: 9999999999 }, env.SESSION_SECRET, 'bring-export');
    expect((await client(`${name}=${wrongPurpose}`).get('/api/settings')).status).toBe(401);
    expect(await verifyToken(wrongPurpose, env.SESSION_SECRET, 'bring-export')).not.toBeNull();
  });

  it('sends security headers and never caches API responses', async () => {
    const alpha = await login(ALPHA_PIN);
    const res = await alpha.get('/api/settings');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('rejects cross-site form posts (CSRF)', async () => {
    const alpha = await login(ALPHA_PIN);
    const forged = await SELF.fetch(`${ORIGIN}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: alpha.cookie, Origin: 'https://evil.example', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'x=1',
    });
    expect(forged.status).toBe(403);
    expect(forged.headers.get('Set-Cookie')).toBeNull();
  });

  it('logs out by clearing the cookie', async () => {
    const alpha = await login(ALPHA_PIN);
    const res = await alpha.send('POST', '/api/auth/logout', {});
    expect(res.status).toBe(200);
    expect(res.headers.get('Set-Cookie')).toMatch(/mp_session=;/);
  });

  it('answers unknown API routes with 404 for a logged-in household', async () => {
    const alpha = await login(ALPHA_PIN);
    const res = await alpha.get('/api/nope');
    expect(res.status).toBe(404);
    expect(((await res.json()) as ApiErrorBody).code).toBe('not_found');
  });
});

describe('changing the PIN', () => {
  it('requires the current PIN, refuses a PIN of another household and survives a re-bootstrap', async () => {
    const alpha = await login(ALPHA_PIN);
    const wrongCurrent = await alpha.send('POST', '/api/auth/pin', { currentPin: '000000', newPin: '424242' });
    expect(wrongCurrent.status).toBe(400);

    const taken = await alpha.send('POST', '/api/auth/pin', { currentPin: ALPHA_PIN, newPin: BETA_PIN });
    expect(taken.status).toBe(400);
    // The message must not reveal that the PIN belongs to someone else.
    expect(((await taken.json()) as ApiErrorBody).error).not.toMatch(/Haushalt|vergeben|Beta/i);

    expect((await alpha.send('POST', '/api/auth/pin', { currentPin: ALPHA_PIN, newPin: '424242' })).status).toBe(200);
    expect((await loginRequest(ALPHA_PIN, freshIp())).status).toBe(401);
    expect((await loginRequest('424242', freshIp())).status).toBe(200);

    // The unchanged bootstrap secret must not reset the PIN chosen in the app.
    await ensureBootstrap(env, createDb(env.DB));
    expect((await loginRequest('424242', freshIp())).status).toBe(200);

    // Restore for the other tests in this file.
    const changed = await login('424242');
    expect((await changed.send('POST', '/api/auth/pin', { currentPin: '424242', newPin: ALPHA_PIN })).status).toBe(200);
  });
});

describe('configuration', () => {
  it('fails closed when a configured secret is too weak', async () => {
    const { app } = await import('../src/worker/index');
    for (const [broken, problem] of [
      [{ ...env, SESSION_SECRET: 'change-me' }, 'SESSION_SECRET ist zu kurz'],
      [{ ...env, DATA_ENCRYPTION_KEY: 'kurz' }, 'DATA_ENCRYPTION_KEY ist zu kurz'],
    ] as const) {
      const api = await app.request('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: ALPHA_PIN }) }, broken);
      expect(api.status).toBe(503);
      const body = (await api.json()) as ApiErrorBody;
      expect(body.code).toBe('not_configured');
      // Names what is wrong, never a value.
      expect(body.error).toContain(problem);
      expect(body.error).not.toContain('change-me');
      expect(api.headers.get('Set-Cookie')).toBeNull();
      expect((await app.request('/woche', {}, broken)).status).toBe(503);
      expect((await app.request('/export/bring/x', {}, broken)).status).toBe(503);
      expect((await app.request('/health', {}, broken)).status).toBe(200);
    }
  });
});

describe('setup with nothing but APP_PIN', () => {
  // What a fresh Cloudflare setup looks like: one variable, no other secret.
  const bare = (pin: unknown): AppEnv => ({
    ...(env as unknown as AppEnv),
    APP_PIN: pin as string,
    HOUSEHOLD_SLUG: 'zuhause',
    HOUSEHOLD_NAME: 'Familie Zuhause',
    TENANT_BOOTSTRAP: undefined,
    SESSION_SECRET: undefined as unknown as string,
    DATA_ENCRYPTION_KEY: undefined,
  });
  const post = async (path: string, body: unknown, config: AppEnv, cookie = '') => {
    const { app } = await import('../src/worker/index');
    return app.request(
      path,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'CF-Connecting-IP': freshIp(), ...(cookie ? { Cookie: cookie } : {}) },
        body: JSON.stringify(body),
      },
      config,
    );
  };

  it('logs in, keeps the session and re-applies a changed PIN', async () => {
    const { app } = await import('../src/worker/index');
    const res = await post('/api/auth/login', { pin: '2468' }, bare('2468'));
    expect(res.status).toBe(200);
    expect(((await res.json()) as SessionDto).tenant).toMatchObject({ slug: 'zuhause', name: 'Familie Zuhause' });
    const cookie = (res.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';

    // The generated signing key is the same for the next request.
    const session = await app.request('/api/auth/session', { headers: { Cookie: cookie } }, bare('2468'));
    expect(session.status).toBe(200);
    // A session of one setup is worthless under a configured secret.
    expect((await app.request('/api/auth/session', { headers: { Cookie: cookie } }, env)).status).toBe(401);

    // A PIN typed into a variable of type JSON arrives as a number; a new value replaces the old PIN.
    expect((await post('/api/auth/login', { pin: '13579' }, bare(13579))).status).toBe(200);
    const old = await post('/api/auth/login', { pin: '2468' }, bare(13579));
    expect(old.status).toBe(401);
    expect(((await old.json()) as ApiErrorBody).error).toBe('Diese PIN stimmt leider nicht.');
    // Pasted with quotes or blanks, it is still the same PIN.
    expect((await post('/api/auth/login', { pin: '13579' }, bare(' "135 79"\n'))).status).toBe(200);
  });

  it('lifts waiting times when a new PIN is set in the configuration', async () => {
    const ip = freshIp();
    const { app } = await import('../src/worker/index');
    const attempt = (pin: string, config: AppEnv) =>
      app.request(
        '/api/auth/login',
        { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ pin }) },
        config,
      );
    // Five requests in total: the rate limit allows five per minute and address.
    for (let i = 0; i < 3; i++) expect((await attempt('0000', bare('2468'))).status).toBe(401);
    // Locked: even the right PIN has to wait.
    const locked = await attempt('2468', bare('2468'));
    expect(locked.status).toBe(429);
    expect(((await locked.json()) as ApiErrorBody).code).toBe('locked');
    // The administrator sets a new PIN: it works at once.
    expect((await attempt('8642', bare('8642'))).status).toBe(200);
  });

  it('accepts the PIN on any address, also one whose first label is a household name', async () => {
    const { app } = await import('../src/worker/index');
    const config = { ...bare('2468'), TENANT_BOOTSTRAP: '[{"slug":"mealprep","name":"Früher eingerichtet","pin":"9753"}]' };
    const res = await app.request(
      'https://mealprep.dahlmann.family/api/auth/login',
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': freshIp() }, body: JSON.stringify({ pin: '2468' }) },
      config,
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as SessionDto).tenant.slug).toBe('zuhause');
  });

  it('reports on /health which settings arrived, never their values', async () => {
    const { app } = await import('../src/worker/index');
    const health = async (config: AppEnv) => (await app.request('/health', {}, config)).text();
    expect(JSON.parse(await health(bare('2468')))).toEqual({
      ok: true,
      setup: { appPin: 'set', tenantBootstrap: 'missing', sessionSecret: 'generated', dataEncryptionKey: 'missing', ai: 'builtin' },
    });
    const full = { ...bare('24a8'), TENANT_BOOTSTRAP: '{kaputt 5512', SESSION_SECRET: 'kurz-7781', DATA_ENCRYPTION_KEY: 'ein-langer-schluessel-9364' };
    const text = await health(full);
    expect(JSON.parse(text).setup).toEqual({ appPin: 'invalid', tenantBootstrap: 'invalid', sessionSecret: 'too_short', dataEncryptionKey: 'set', ai: 'builtin' });
    expect(text).not.toMatch(/24a8|5512|7781|9364/);
    expect(JSON.parse(await health(bare(undefined))).setup.appPin).toBe('missing');
    const withKey = await health({ ...bare('2468'), LLM_PROVIDER: 'auto', ANTHROPIC_API_KEY: 'sk-geheim-4471' });
    expect(JSON.parse(withKey).setup.ai).toBe('anthropic');
    expect(withKey).not.toContain('4471');
  });

  it('asks for the encryption key only when Bring! is connected', async () => {
    const login = await post('/api/auth/login', { pin: '2468' }, bare('2468'));
    const cookie = (login.headers.get('Set-Cookie') ?? '').split(';')[0] ?? '';
    const connect = await post('/api/bring/connect', { email: 'familie@example.com', password: 'egal-4711' }, bare('2468'), cookie);
    expect(connect.status).toBe(503);
    const body = (await connect.json()) as ApiErrorBody;
    expect(body.code).toBe('bring_config');
    expect(body.error).toContain('DATA_ENCRYPTION_KEY');
  });

  it('names a missing or unusable APP_PIN', async () => {
    await env.DB.prepare('DELETE FROM tenants').run();
    const missing = await post('/api/auth/login', { pin: '2468' }, bare(undefined));
    expect(missing.status).toBe(503);
    expect(((await missing.json()) as ApiErrorBody).error).toContain('APP_PIN');
    const unusable = await post('/api/auth/login', { pin: '2468' }, bare('24a8'));
    expect(unusable.status).toBe(503);
    const body = (await unusable.json()) as ApiErrorBody;
    expect(body.error).toContain('APP_PIN muss aus 4 bis 8 Ziffern bestehen');
    expect(body.error).not.toContain('24a8');
  });

  it('decides for its household when TENANT_BOOTSTRAP names the same one', async () => {
    const db = createDb(env.DB);
    const both = { ...bare('1357'), TENANT_BOOTSTRAP: '[{"slug":"zuhause","name":"Alt","pin":"9999"},{"slug":"nachbarn","name":"Nachbarn","pin":"8642"}]' };
    expect(await ensureBootstrap({ ...both, SESSION_SECRET: env.SESSION_SECRET }, db)).toEqual({ state: 'ok' });
    const main = (await tenantStore(db).getBySlug('zuhause'))!;
    expect(await verifyPin('1357', main.pinHash, main.pinSalt)).toBe(true);
    const hashBefore = main.pinHash;
    // Stable: a second run does not flip between the two PINs.
    await ensureBootstrap({ ...both, SESSION_SECRET: env.SESSION_SECRET }, db);
    expect((await tenantStore(db).getBySlug('zuhause'))!.pinHash).toBe(hashBefore);
    expect(await tenantStore(db).getBySlug('nachbarn')).not.toBeNull();
  });
});

describe('bootstrap', () => {
  it('re-applies a PIN only when the secret itself changed', async () => {
    const db = createDb(env.DB);
    await ensureBootstrap(env, db);
    const before = (await tenantStore(db).getBySlug('beta'))!;
    await ensureBootstrap(env, db);
    expect((await tenantStore(db).getBySlug('beta'))!.pinHash).toBe(before.pinHash);

    const rotated = { ...env, TENANT_BOOTSTRAP: JSON.stringify([{ slug: 'beta', name: 'Haushalt Beta', pin: '777777' }]) };
    await ensureBootstrap(rotated, db);
    const after = (await tenantStore(db).getBySlug('beta'))!;
    expect(after.id).toBe(before.id);
    expect(await verifyPin('777777', after.pinHash, after.pinSalt)).toBe(true);
    await ensureBootstrap(env, db); // back to the configured PIN
    expect((await loginRequest(BETA_PIN, freshIp())).status).toBe(200);
  });

  it('reports a malformed secret without crashing or repeating its content', async () => {
    const status = await ensureBootstrap({ ...env, TENANT_BOOTSTRAP: '{not json 918273' }, createDb(env.DB));
    expect(status).toEqual({ state: 'invalid', problem: 'TENANT_BOOTSTRAP ist ungültig – der Wert ist kein gültiges JSON' });
  });

  it('accepts a dashboard variable of type JSON, which arrives already parsed', async () => {
    const db = createDb(env.DB);
    const parsed = [{ slug: 'gamma', name: 'Haushalt Gamma', pin: '864209' }] as unknown as string;
    await ensureBootstrap({ ...env, TENANT_BOOTSTRAP: parsed }, db);
    const gamma = (await tenantStore(db).getBySlug('gamma'))!;
    expect(await verifyPin('864209', gamma.pinHash, gamma.pinSalt)).toBe(true);
  });

  it('reads the secret the way it gets pasted into the dashboard', () => {
    const expected = { entries: [{ slug: 'dahlmann', name: 'Familie Dahlmann', pin: '482915' }] };
    for (const pasted of [
      '[{"slug":"dahlmann","name":"Familie Dahlmann","pin":"482915"}]',
      ' {"slug":"dahlmann","name":"Familie Dahlmann","pin":"482915"}\n', // one household without brackets
      '[{"slug":"Dahlmann","name":"Familie Dahlmann","pin":482915}]', // capital letter, PIN without quotes
      `'[{"slug":"dahlmann","name":"Familie Dahlmann","pin":"482915"}]'`, // quotes of a shell example
      '[{“slug”:“dahlmann”,“name”:“Familie Dahlmann”,“pin”:“482915”}]', // typographic quotes
    ]) {
      expect(parseBootstrap(pasted), pasted).toEqual(expected);
    }
    // Typographic quotes inside a name stay as they are.
    expect(parseBootstrap('[{"slug":"a-b","name":"Familie „Dahlmann“","pin":"4829"}]')).toEqual({
      entries: [{ slug: 'a-b', name: 'Familie „Dahlmann“', pin: '4829' }],
    });
  });

  it('names what is wrong with the secret, never a value from it', () => {
    const problem = (raw: string) => (parseBootstrap(raw) as { problem: string }).problem;
    expect(problem('[{"slug":"dahlmann","name":"Familie Dahlmann","pin":"######"}]')).toContain('„pin" muss aus 4 bis 8 Ziffern bestehen');
    expect(problem('[{"slug":"dahlmann","name":"Familie Dahlmann","pin":"123"}]')).toContain('1. Haushalt');
    expect(problem('[{"slug":"dahlmann","name":"A","pin":"1234"},{"slug":"fam müller","name":"B","pin":"5678"}]')).toMatch(/2\. Haushalt.*„slug"/);
    expect(problem('[{"slug":"dahlmann","pin":"1234"}]')).toContain('„name"');
    expect(problem('[]')).toContain('mindestens ein Haushalt');
    expect(problem('"dahlmann"')).toContain('mindestens ein Haushalt');
    for (const raw of ['[{"slug":"geheim-slug","name":"Geheimname","pin":"98x76"}]', 'geheim 987654']) {
      expect(problem(raw)).not.toMatch(/geheim|98x76|987654/i);
    }
  });

  it('tells a wrong PIN apart from a secret that is currently unusable', async () => {
    const { app } = await import('../src/worker/index');
    await loginRequest(ALPHA_PIN, freshIp());
    const broken = { ...env, TENANT_BOOTSTRAP: '[{"slug":"alpha","name":"Haushalt Alpha","pin":"12"}]' };
    const attempt = (pin: string) =>
      app.request(
        '/api/auth/login',
        { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': freshIp() }, body: JSON.stringify({ pin }) },
        broken,
      );
    const wrong = await attempt('999999');
    expect(wrong.status).toBe(401);
    const body = (await wrong.json()) as ApiErrorBody;
    expect(body.code).toBe('invalid_pin');
    expect(body.error).toContain('TENANT_BOOTSTRAP ist ungültig');
    expect(body.error).toContain('zuvor eingerichtete PIN');
    // The household that was set up before still gets in.
    expect((await attempt(ALPHA_PIN)).status).toBe(200);
    // With a usable configuration a wrong PIN is a wrong PIN; without APP_PIN the message says which PIN applies.
    expect(((await (await loginRequest('999999', freshIp())).json()) as ApiErrorBody).error).toBe(
      'Diese PIN stimmt leider nicht. Hinweis zur Einrichtung: Beim Worker ist keine Variable APP_PIN angekommen; es gilt die zuvor eingerichtete PIN.',
    );
  });

  it('says that no household is set up instead of rejecting the PIN', async () => {
    const { app } = await import('../src/worker/index');
    await env.DB.prepare('DELETE FROM tenants').run();
    // The placeholder from the README is not a valid PIN, so no household gets created.
    const placeholder = { ...env, TENANT_BOOTSTRAP: '[{"slug":"dahlmann","name":"Familie Dahlmann","pin":"######"}]' };
    const res = await app.request(
      '/api/auth/login',
      { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': freshIp() }, body: JSON.stringify({ pin: '123456' }) },
      placeholder,
    );
    expect(res.status).toBe(503);
    const body = (await res.json()) as ApiErrorBody;
    expect(body.code).toBe('not_configured');
    expect(body.error).toContain('TENANT_BOOTSTRAP');
    // The configured households come back with the next login.
    expect((await loginRequest(ALPHA_PIN, freshIp())).status).toBe(200);
  });
});
