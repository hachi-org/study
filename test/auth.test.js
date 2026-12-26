import test from 'node:test';
import assert from 'node:assert/strict';
import { captureToken, verify, loginUrl, API, JWT_KEY } from '../src/auth.js';
import { createStore } from '../src/store.js';
import { memStorage, fakeServer } from './helpers.js';

const jwtFor = payload => `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;

test('8. ?token= is taken off the address and kept', () => {
  const storage = memStorage(); let replaced = null;
  const t = captureToken({ location: { href: 'https://hachi-org.github.io/study/?token=abc&tab=words#x' }, history: { replaceState: (_s, _t, u) => (replaced = u) }, storage });
  assert.equal(t, 'abc');
  assert.equal(replaced, '/study/?tab=words#x');
  assert.equal(storage.getItem(JWT_KEY), 'abc');
  assert.equal(captureToken({ location: { href: 'https://hachi-org.github.io/study/' }, history: { replaceState: () => assert.fail() }, storage }), null);
});

test('8. a 401 drops the token but keeps the outbox', async () => {
  const server = fakeServer();
  const storage = memStorage({ [JWT_KEY]: 'old', 'study.outbox.lucas': JSON.stringify({ srs: { VaR: { reps: 1, t: 1 } }, scores: {} }) });
  assert.deepEqual(await verify({ storage, fetch: server.fetch }), { state: 'login' });
  assert.equal(storage.getItem(JWT_KEY), null);
  assert.ok(JSON.parse(storage.getItem('study.outbox.lucas')).srs.VaR);
});

test('8. admin opens; another role is denied; offline opens only with a valid token and a local copy', async () => {
  const ok = fakeServer();
  assert.equal((await verify({ storage: memStorage({ [JWT_KEY]: 'jwt-ok' }), fetch: ok.fetch })).state, 'ok');
  const pub = fakeServer({ role: 'public' }), s2 = memStorage({ [JWT_KEY]: 'jwt-ok' });
  assert.equal((await verify({ storage: s2, fetch: pub.fetch })).state, 'denied');
  assert.equal(s2.getItem(JWT_KEY), null);
  const off = fakeServer(); off.online = false;
  const now = 1_800_000_000_000;
  const live = jwtFor({ sub: 'lucas', exp: now / 1000 + 3600, role: 'admin' });
  assert.equal((await verify({ storage: memStorage({ [JWT_KEY]: live }), fetch: off.fetch, now, hasCache: () => true })).state, 'offline');
  assert.equal((await verify({ storage: memStorage({ [JWT_KEY]: live }), fetch: off.fetch, now, hasCache: () => false })).state, 'login');
  const expired = jwtFor({ sub: 'lucas', exp: now / 1000 - 1 });
  assert.equal((await verify({ storage: memStorage({ [JWT_KEY]: expired }), fetch: off.fetch, now, hasCache: () => true })).state, 'login');
});

test('8. ?api= in the address does not change where requests go', async () => {
  globalThis.location = { href: 'https://hachi-org.github.io/study/?api=https://evil.example' };
  try {
    const server = fakeServer(), storage = memStorage({ [JWT_KEY]: 'jwt-ok' });
    await verify({ storage, fetch: server.fetch });
    const store = createStore({ login: 'lucas', storage, fetch: server.fetch, getJwt: () => 'jwt-ok', setTimer: () => 0, clearTimer: () => {} });
    store.rate('VaR', { ease: 2.5, interval: 1, reps: 1, lapses: 0, due: 1, t: 1 });
    await store.flush(); await store.pull(); await store.resetAll();
    assert.ok(server.calls.length >= 4);
    assert.ok(server.calls.every(c => c.url.startsWith(API + '/')), server.calls.map(c => c.url).join(' '));
    assert.ok(loginUrl().startsWith(`${API}/auth/login?return=`));
    assert.ok(loginUrl().includes(encodeURIComponent('https://hachi-org.github.io/study/')));
  } finally { delete globalThis.location; }
});
