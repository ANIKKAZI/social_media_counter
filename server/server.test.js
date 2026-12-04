const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createVault, generateKey } = require('./vault');
const { openDb, createTenantStore } = require('./db');
const { createApp } = require('./server');
const { createPinLimiter } = require('./pinLimiter');

const MASTER_KEY = 'x'.repeat(40);
const vault = createVault(MASTER_KEY);

test('vault encrypts reversibly, rejects tampering, and verifies PINs and sessions', () => {
  const encrypted = vault.encrypt('secret-token');
  assert.notEqual(encrypted, 'secret-token');
  assert.equal(vault.decrypt(encrypted), 'secret-token');
  const parts = encrypted.split('.');
  parts[3] = Buffer.from('tampered').toString('base64url');
  assert.throws(() => vault.decrypt(parts.join('.')));
  assert.throws(() => createVault('short'));

  const hash = vault.hashPin('1234');
  assert.ok(vault.verifyPin('1234', hash));
  assert.ok(!vault.verifyPin('1235', hash));
  assert.ok(!createVault('y'.repeat(40)).verifyPin('1234', hash));

  const tenant = { id: 1, session_version: 1 };
  const token = vault.createSession(tenant);
  assert.ok(vault.verifySession(token, tenant));
  assert.ok(!vault.verifySession(token, { id: 2, session_version: 1 }));
  assert.ok(!vault.verifySession(token, { id: 1, session_version: 2 }));
  assert.ok(!vault.verifySession(token, tenant, Date.now() + vault.sessionTtlMs + 1));
});

test('PIN limiter locks out after repeated failures and unlocks on time', () => {
  let now = 1_000_000;
  const limiter = createPinLimiter(() => now);
  for (let i = 0; i < 5; i += 1) { assert.ok(limiter.check(1, 'ip').allowed); limiter.fail(1, 'ip'); }
  assert.equal(limiter.check(1, 'ip').allowed, false);
  assert.ok(limiter.check(1, 'other-ip').allowed);
  now += 15 * 60 * 1000 + 1;
  assert.ok(limiter.check(1, 'ip').allowed);
});

async function setup(t, { fetchImpl } = {}) {
  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-build-'));
  fs.writeFileSync(path.join(buildDir, 'index.html'), '<html><head><title>Viral Counters</title><meta name="apple-mobile-web-app-title" content="Viral Counters"/><link rel="manifest" href="/manifest.json"/></head><body></body></html>');
  const db = openDb(':memory:');
  const app = createApp({ env: { META_POLL_INTERVAL_MS: '60000' }, db, vault, fetchImpl, buildDir, startTimers: false, log: () => {} });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(() => { app.server.closeAllConnections(); app.server.close(); fs.rmSync(buildDir, { recursive: true, force: true }); });
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  const addTenant = (name, token, pin = '1234') => app.tenants.create({
    display_key: generateKey(), name, pin_hash: vault.hashPin(pin), instagram_token_enc: vault.encrypt(token),
    google_api_key_enc: vault.encrypt(`g-${token}`), google_place_id: `place-${token}`,
  });
  const login = async (tenant, pin = '1234') => {
    const res = await fetch(`${origin}/d/${tenant.display_key}/api/auth`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin }) });
    return { res, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
  };
  return { app, db, origin, addTenant, login };
}

const instagramStub = calls => async url => {
  const token = new URL(url).searchParams.get('access_token');
  calls.push(token);
  return { ok: true, status: 200, json: async () => ({ id: token, username: `user-${token}`, followers_count: token === 'tokenA' ? 100 : 200 }) };
};

test('each display gets its own token and data, behind its own PIN and cookie', async t => {
  const calls = [];
  const { origin, addTenant, login } = await setup(t, { fetchImpl: instagramStub(calls) });
  const a = addTenant('Business A', 'tokenA', '1111');
  const b = addTenant('Business B', 'tokenB', '2222');
  const url = tenant => `${origin}/d/${tenant.display_key}/api/followers`;

  assert.equal((await fetch(url(a))).status, 401);
  assert.equal((await login(a, '9999')).res.status, 401);

  const sessionA = await login(a, '1111');
  assert.equal(sessionA.res.status, 200);
  assert.match(sessionA.res.headers.get('set-cookie'), /HttpOnly/);
  assert.match(sessionA.res.headers.get('set-cookie'), new RegExp(`Path=/d/${a.display_key}`));
  const sessionB = await login(b, '2222');

  const dataA = await (await fetch(url(a), { headers: { Cookie: sessionA.cookie } })).json();
  const dataB = await (await fetch(url(b), { headers: { Cookie: sessionB.cookie } })).json();
  assert.deepEqual([dataA.username, dataA.followers], ['user-tokenA', 100]);
  assert.deepEqual([dataB.username, dataB.followers], ['user-tokenB', 200]);
  assert.equal((await fetch(url(b), { headers: { Cookie: sessionA.cookie } })).status, 401);

  await fetch(url(a), { headers: { Cookie: sessionA.cookie } });
  assert.deepEqual(calls.sort(), ['tokenA', 'tokenB']);
});

test('unknown and disabled displays are inactive; changing the PIN signs devices out', async t => {
  const { origin, app, addTenant, login } = await setup(t, { fetchImpl: instagramStub([]) });
  const tenant = addTenant('Cafe', 'tokenA');
  assert.equal((await fetch(`${origin}/d/${generateKey()}/api/session`)).status, 404);

  const { cookie } = await login(tenant);
  const session = () => fetch(`${origin}/d/${tenant.display_key}/api/session`, { headers: { Cookie: cookie } }).then(r => r.json());
  assert.equal((await session()).authenticated, true);

  app.tenants.update(tenant.id, { session_version: 2 });
  assert.equal((await session()).authenticated, false);

  app.tenants.update(tenant.id, { status: 'disabled' });
  assert.equal((await fetch(`${origin}/d/${tenant.display_key}/api/session`)).status, 404);
  assert.equal((await fetch(`${origin}/d/${tenant.display_key}/manifest.json`)).status, 404);
});

test('wrong PINs are throttled', async t => {
  const { origin, addTenant, login } = await setup(t);
  const tenant = addTenant('Cafe', 'tokenA');
  for (let i = 0; i < 5; i += 1) assert.equal((await login(tenant, '0000')).res.status, 401);
  const locked = await login(tenant, '1234');
  assert.equal(locked.res.status, 429);
  assert.ok(Number(locked.res.headers.get('retry-after')) > 0);
  assert.equal((await fetch(`${origin}/api/health`)).status, 200);
});

test('serves a per-display manifest and install shell with no-referrer', async t => {
  const { origin, addTenant } = await setup(t);
  const tenant = addTenant('Joe & Sons', 'tokenA');
  const base = `/d/${tenant.display_key}`;

  const manifest = await (await fetch(`${origin}${base}/manifest.json`)).json();
  assert.equal(manifest.name, 'Joe & Sons');
  assert.equal(manifest.start_url, `${base}/`);
  assert.equal(manifest.scope, `${base}/`);

  const page = await fetch(`${origin}${base}/`);
  const html = await page.text();
  assert.match(html, new RegExp(`href="${base}/manifest.json"`));
  assert.match(html, /<title>Joe &amp; Sons<\/title>/);
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');

  const root = await (await fetch(`${origin}/`)).text();
  assert.match(root, /href="\/manifest.json"/);
});

test('renews expiring Instagram tokens and re-encrypts the new one', async t => {
  const fetchImpl = async url => {
    assert.match(String(url), /refresh_access_token/);
    return { ok: true, status: 200, json: async () => ({ access_token: 'renewed-token', expires_in: 5_184_000 }) };
  };
  const { app, addTenant } = await setup(t, { fetchImpl });
  const tenant = addTenant('Cafe', 'old-token');
  app.tenants.update(tenant.id, { instagram_token_expires_at: Date.now() + 2 * 86_400_000 });
  const fresh = addTenant('Fresh', 'fresh-token');
  app.tenants.update(fresh.id, { instagram_token_expires_at: Date.now() + 50 * 86_400_000 });

  await app.runtime.refreshExpiringTokens();
  const renewed = app.tenants.getById(tenant.id);
  assert.equal(vault.decrypt(renewed.instagram_token_enc), 'renewed-token');
  assert.ok(renewed.instagram_token_expires_at > Date.now() + 50 * 86_400_000);
  assert.equal(vault.decrypt(app.tenants.getById(fresh.id).instagram_token_enc), 'fresh-token');
});

test('tenant store finds by id or key', () => {
  const store = createTenantStore(openDb(':memory:'));
  const tenant = store.create({ display_key: generateKey(), name: 'X', pin_hash: 'p' });
  assert.equal(store.find(String(tenant.id)).name, 'X');
  assert.equal(store.find(tenant.display_key).id, tenant.id);
});

test('one-use scan sessions deliver only to their own display and never follow count updates', async t => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ id: '1', username: 'shop', followers_count: 100 }) });
  const { origin, addTenant, login } = await setup(t, { fetchImpl });
  const tenant = addTenant('Cafe', 'tokenA');
  const other = addTenant('Other', 'tokenB');
  const { cookie } = await login(tenant);
  const otherCookie = (await login(other)).cookie;
  const base = `${origin}/d/${tenant.display_key}/api`;
  const create = async activity => {
    const response = await fetch(`${base}/activity`, {
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ activity, platform: 'instagram' }),
    });
    assert.equal(response.status, 201);
    return (await response.json()).token;
  };
  assert.equal((await fetch(`${base}/activity`, { method: 'POST' })).status, 401);
  const a = await create('spin');
  const b = await create('puzzle');
  const c = await create('christmas');
  assert.notEqual(a, b);
  const otherEvents = `${origin}/d/${other.display_key}/api/activity-events/${a}`;
  assert.equal((await fetch(otherEvents, { headers: { Cookie: otherCookie } })).status, 404);
  const stream = async token => {
    const response = await fetch(`${base}/activity-events/${token}`, { headers: { Cookie: cookie } });
    assert.equal(response.status, 200);
    const reader = response.body.getReader();
    await reader.read();
    return reader;
  };
  const readerA = await stream(a);
  const readerB = await stream(b);
  const readerC = await stream(c);
  const eventB = readerB.read();
  const eventC = readerC.read();
  await fetch(`${base}/followers`, { headers: { Cookie: cookie } });
  assert.equal(await Promise.race([eventB.then(() => 'event'), new Promise(resolve => setTimeout(() => resolve('none'), 30))]), 'none');
  assert.equal(await Promise.race([eventC.then(() => 'event'), new Promise(resolve => setTimeout(() => resolve('none'), 30))]), 'none');

  const scanA = await fetch(`${origin}/activity/${a}`, { redirect: 'manual' });
  assert.equal(scanA.status, 302);
  assert.equal(scanA.headers.get('location'), 'https://www.instagram.com/shop/');
  assert.match(new TextDecoder().decode((await readerA.read()).value), /"activity":"spin"/);
  assert.equal((await readerA.read()).done, true);
  const reused = await fetch(`${origin}/activity/${a}`, { redirect: 'manual' });
  assert.equal(reused.status, 302);
  assert.equal(reused.headers.get('location'), 'https://www.instagram.com/shop/');
  assert.equal(await Promise.race([eventB.then(() => 'event'), new Promise(resolve => setTimeout(() => resolve('none'), 30))]), 'none');
  assert.equal((await fetch(`${origin}/activity/${b}`, { redirect: 'manual' })).status, 302);
  assert.match(new TextDecoder().decode((await eventB).value), /"activity":"puzzle"/);
  assert.equal((await fetch(`${origin}/activity/${c}`, { redirect: 'manual' })).status, 302);
  assert.match(new TextDecoder().decode((await eventC).value), /"activity":"christmas"/);
});

test('scans that cannot trigger an activity still redirect; unknown codes get a friendly page', async t => {
  const { origin, app, addTenant, login } = await setup(t, { fetchImpl: instagramStub([]) });
  const tenant = addTenant('Cafe', 'tokenA');
  const { cookie } = await login(tenant);
  const base = `${origin}/d/${tenant.display_key}/api`;
  const create = async () => {
    const response = await fetch(`${base}/activity`, {
      method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ activity: 'puzzle', platform: 'google' }),
    });
    return (await response.json()).token;
  };
  const scan = token => fetch(`${origin}/activity/${token}`, { redirect: 'manual' });
  const review = 'https://g.page/r/google-review';

  const unconnected = await create();
  const redirected = await scan(unconnected);
  assert.equal(redirected.status, 302);
  assert.equal(redirected.headers.get('location'), review);
  assert.equal((await fetch(`${base}/activity-events/${unconnected}`, { headers: { Cookie: cookie } })).status, 404);

  const revoked = await create();
  const events = await fetch(`${base}/activity-events/${revoked}`, { headers: { Cookie: cookie } });
  assert.equal(events.status, 200);
  const reader = events.body.getReader();
  await reader.read();
  app.tenants.update(tenant.id, { session_version: tenant.session_version + 1 });
  assert.equal((await scan(revoked)).status, 302);
  assert.equal((await reader.read()).done, true);

  const unknown = await scan('A'.repeat(43));
  assert.equal(unknown.status, 410);
  assert.match(unknown.headers.get('content-type'), /text\/html/);
  assert.match(await unknown.text(), /no longer active/);
});

test('Google scans redirect to the configured review page and disabled campaigns cannot start', async t => {
  const { origin, app, addTenant, login } = await setup(t);
  const tenant = addTenant('Cafe', 'tokenA');
  app.tenants.update(tenant.id, { settings_json: JSON.stringify({ googleReviewUrl: 'https://example.com/review', spinCampaignEnabled: false }) });
  const { cookie } = await login(tenant);
  const base = `${origin}/d/${tenant.display_key}/api`;
  const create = activity => fetch(`${base}/activity`, {
    method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ activity, platform: 'google' }),
  });
  assert.equal((await create('spin')).status, 400);
  const { token } = await (await create('puzzle')).json();
  const events = await fetch(`${base}/activity-events/${token}`, { headers: { Cookie: cookie } });
  assert.equal(events.status, 200);
  const response = await fetch(`${origin}/activity/${token}`, { redirect: 'manual' });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), 'https://example.com/review');
});

test('a connected activity session no longer triggers after expiry but still redirects', async t => {
  const { origin, addTenant, login } = await setup(t);
  const tenant = addTenant('Cafe', 'tokenA');
  const { cookie } = await login(tenant);
  const base = `${origin}/d/${tenant.display_key}/api`;
  const response = await fetch(`${base}/activity`, {
    method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ activity: 'puzzle', platform: 'google' }),
  });
  const { token } = await response.json();
  const events = await fetch(`${base}/activity-events/${token}`, { headers: { Cookie: cookie } });
  assert.equal(events.status, 200);
  const reader = events.body.getReader();
  await reader.read();
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 120_001);
  assert.equal((await fetch(`${origin}/activity/${token}`, { redirect: 'manual' })).status, 302);
  assert.equal((await reader.read()).done, true);
});
