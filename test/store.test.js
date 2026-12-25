import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/store.js';
import { schedule, blankState, isNew } from '../src/srs.js';
import { memStorage, fakeServer, fakeTimers, clock } from './helpers.js';

function setup({ server = fakeServer(), storage = memStorage(), now = clock(), terms = ['VaR', 'EL', 'LCR', 'RAG'] } = {}) {
  const timers = fakeTimers();
  const store = createStore({
    login: 'lucas', storage, fetch: server.fetch, getJwt: () => 'jwt-ok', now,
    setTimer: timers.setTimer, clearTimer: timers.clearTimer, terms, topics: ['finance', 'llm'],
  });
  return { store, server, storage, now, timers };
}
const rateGood = (store, term, now) => store.rate(term, schedule(store.srs[term] || blankState(), 'good', now()));

test('3. offline: 3 ratings wait in the outbox, then one POST sends them and empties it', async () => {
  const { store, server, now, timers } = setup();
  server.online = false;
  for (const term of ['VaR', 'EL', 'LCR']) { rateGood(store, term, now); now.tick(); }
  assert.equal(timers.count, 1, 'ratings are batched into one send');
  await timers.run();
  assert.equal(Object.keys(store.outbox.srs).length, 3);
  assert.deepEqual(store.status(), { state: 'pending', pending: 3 });
  server.online = true; server.calls.length = 0;
  await store.flush();
  assert.equal(server.posts().length, 1);
  assert.deepEqual(Object.keys(server.posts()[0].body.srs).sort(), ['EL', 'LCR', 'VaR']);
  assert.equal(Object.keys(store.outbox.srs).length, 0);
  assert.equal(store.status().state, 'synced');
});

test('4. a card rated again while sending stays in the outbox with the new rating', async () => {
  const { store, server, now } = setup();
  rateGood(store, 'VaR', now);
  let release; server.hold = new Promise(r => (release = r));
  const sending = store.flush();
  assert.equal(store.status().state, 'sending');
  now.tick(500);
  store.rate('VaR', schedule(store.srs.VaR, 'again', now()));
  release(); await sending; server.hold = null;
  assert.ok(store.outbox.srs.VaR, 'the newer rating is still unsent');
  assert.equal(store.outbox.srs.VaR.reps, 0);
  await store.flush();
  assert.equal(server.doc.srs.VaR.reps, 0);
  assert.equal(Object.keys(store.outbox.srs).length, 0);
});

test('5. two devices: different cards both stay; the same card keeps the newer t', async () => {
  const server = fakeServer(), now = clock();
  const a = setup({ server, now }), b = setup({ server, now });
  a.store.rate('VaR', { ...schedule(blankState(), 'good', now()) });
  a.store.rate('EL', { ...schedule(blankState(), 'hard', now()) });
  await a.store.flush();
  now.tick(1000);
  b.store.rate('LCR', schedule(blankState(), 'easy', now()));
  b.store.rate('EL', schedule(blankState(), 'easy', now()));   // newer than device A's EL
  server.online = false; await b.store.flush(); server.online = true;
  await b.store.pull();
  assert.deepEqual(Object.keys(b.store.srs).sort(), ['EL', 'LCR', 'VaR']);
  assert.equal(b.store.srs.EL.interval, 2, 'B\'s newer easy wins over A\'s hard');
  // An older unsent rating loses to a newer one on the server.
  const c = setup({ server, now: clock(1) });
  c.store.rate('VaR', schedule(blankState(), 'again', 1));
  await c.store.pull();
  assert.equal(c.store.srs.VaR.reps, 1, 'server VaR (newer t) wins');
  assert.equal(c.store.outbox.srs.VaR, undefined, 'the older unsent rating is not sent later');
});

test('6. after a deck reset a GET keeps the cards new', async () => {
  const { store, server, now } = setup();
  rateGood(store, 'VaR', now); rateGood(store, 'EL', now);
  await store.flush();
  now.tick(1000);
  store.resetDeck(['VaR', 'EL']);
  await store.flush();
  await store.pull();
  assert.ok(isNew(store.srs.VaR) && isNew(store.srs.EL));
  assert.ok(isNew(server.doc.srs.VaR));
});

test('7. if DELETE fails, the local copy and the outbox stay', async () => {
  const { store, server, now } = setup();
  rateGood(store, 'VaR', now); await store.flush();
  rateGood(store, 'EL', now);
  server.failDelete = true;
  const r = await store.resetAll();
  assert.equal(r.ok, false);
  assert.ok(store.srs.VaR && store.srs.EL);
  assert.ok(store.outbox.srs.EL);
  server.failDelete = false;
  assert.equal((await store.resetAll()).ok, true);
  assert.deepEqual(store.srs, {});
  assert.deepEqual(server.doc.srs, {});
});

test('9. import of the old sb-srs-v1 value: unknown words are dropped and counted', () => {
  const { store } = setup();
  const old = { VaR: { ease: 2.6, interval: 4, reps: 2, lapses: 0, due: 5 }, Nope: { ease: 2.5, interval: 1, reps: 1, lapses: 0, due: 1 } };
  const r = store.importData(JSON.stringify(old));
  assert.deepEqual(r, { ok: true, cards: 1, scores: 0, skipped: 1 });
  assert.equal(store.srs.VaR.interval, 4);
  assert.ok(store.outbox.srs.VaR, 'imported cards are sent');
});

test('9. import keeps the newer t for an existing card, and the app export round-trips', () => {
  const { store, now } = setup();
  store.rate('VaR', schedule(blankState(), 'easy', now()));
  store.recordScore('finance', 4, 5);
  const r = store.importData({ VaR: { ease: 2.5, interval: 1, reps: 1, lapses: 0, due: 1 } });
  assert.equal(r.cards, 0);
  assert.equal(store.srs.VaR.interval, 2);
  const other = setup();
  const r2 = other.store.importData(JSON.stringify(store.exportData()));
  assert.deepEqual(r2, { ok: true, cards: 1, scores: 1, skipped: 0 });
  assert.deepEqual(other.store.scores.finance.best, 4);
});

test('9. broken JSON or text in fields changes nothing', () => {
  const { store, storage } = setup();
  store.rate('EL', schedule(blankState(), 'good', 5));
  const snap = () => JSON.stringify(storage.keys().sort().map(k => [k, storage.getItem(k)]));
  const before = snap();
  assert.equal(store.importData('{"VaR": {').ok, false);
  assert.equal(store.importData('[1,2]').ok, false);
  assert.equal(snap(), before);
  const r = store.importData({ VaR: { ease: '<img src=x onerror=alert(1)>', reps: 1 } });
  assert.equal(r.skipped, 1);
  assert.equal(store.srs.VaR, undefined);
});

test('scores keep the best; hidden topics: the last save wins; local keys start with study.', async () => {
  const { store, server, storage } = setup();
  store.recordScore('finance', 4, 5); store.recordScore('finance', 2, 5);
  assert.deepEqual([store.scores.finance.best, store.scores.finance.last], [4, 2]);
  store.setHidden(['llm']); store.setHidden(['finance']);
  await store.flush();
  assert.deepEqual(server.doc.hidden, ['finance']);
  assert.equal(store.outbox.hidden, undefined);
  assert.ok(storage.keys().every(k => k.startsWith('study.')));
});

test('a 401 while sending shows "relogin" and keeps the outbox', async () => {
  const storage = memStorage(), timers = fakeTimers(), server = fakeServer();
  const store = createStore({ login: 'lucas', storage, fetch: server.fetch, getJwt: () => 'expired', setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  store.rate('VaR', schedule(blankState(), 'good', 1));
  await store.flush();
  assert.equal(store.status().state, 'relogin');
  assert.ok(store.outbox.srs.VaR);
});
