/* src/store.js — progress: the local copy, the unsent outbox, sync with hachi-core, export and import.
   Shapes (the API is unchanged):
     srs:    { "<term>": { ease, interval, reps, lapses, due, t } }   t = time it was rated (ms)
     scores: { "<topicId>": { best, last, total, t } }
     hidden: [ "<topicId>" ]
   Every change is written locally first, then sent after 1 s. The server copy is the truth;
   unsent changes are laid on top, and for the same card the newer `t` wins. */

import { API } from './auth.js';
import { blankState } from './srs.js';

export const FLUSH_MS = 1000;
const URL_PROGRESS = `${API}/api/quiz/progress`;
const SRS_FIELDS = ['ease', 'interval', 'reps', 'lapses', 'due', 't'];
const SCORE_FIELDS = ['best', 'last', 'total', 't'];

const tOf = x => (x && +x.t) || 0;
const newer = (a, b) => (!a ? b : !b ? a : tOf(b) > tOf(a) ? b : a);
const isObj = x => x && typeof x === 'object' && !Array.isArray(x);

/* Keeps only known numeric fields, so imported data can never carry text into the screen. */
function clean(rec, fields) {
  if (!isObj(rec)) return null;
  const out = {};
  for (const f of fields) if (rec[f] !== undefined) { const n = +rec[f]; if (!Number.isFinite(n)) return null; out[f] = n; }
  return out;
}

function emptyBox() { return { srs: {}, scores: {} }; }

export function createStore({
  login, storage, fetch, getJwt,
  now = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id),
  terms = null, topics = null, onChange = () => {},
}) {
  const CACHE = `study.cache.${login}`, OUTBOX = `study.outbox.${login}`;
  const read = (k, d) => { try { const v = JSON.parse(storage.getItem(k)); return isObj(v) ? v : d; } catch { return d; } };

  let cache = { srs: {}, scores: {}, hidden: [], ...read(CACHE, {}) };
  let box = { ...emptyBox(), ...read(OUTBOX, {}) };
  let sending = false, again = false, timer = null, relogin = false;

  const saveCache = () => storage.setItem(CACHE, JSON.stringify(cache));
  const saveBox = () => storage.setItem(OUTBOX, JSON.stringify(box));
  const pending = () => Object.keys(box.srs).length + Object.keys(box.scores).length + (box.hidden ? 1 : 0);
  const changed = () => onChange(status());

  function status() {
    if (relogin) return { state: 'relogin', pending: pending() };
    if (sending) return { state: 'sending', pending: pending() };
    const n = pending();
    return n ? { state: 'pending', pending: n } : { state: 'synced', pending: 0 };
  }

  function queue() {
    if (timer) clearTimer(timer);
    timer = setTimer(() => { timer = null; flush(); }, FLUSH_MS);
  }

  function putCard(term, state) {
    cache.srs[term] = state; box.srs[term] = state;
    saveCache(); saveBox(); queue(); changed();
  }

  /* Rule 1: write locally first, then the screen moves on. */
  function rate(term, state) { putCard(term, { ...state, t: state.t ?? now() }); }

  function recordScore(topicId, score, total) {
    const prev = cache.scores[topicId];
    const rec = { best: Math.max(score, prev?.best ?? 0), last: score, total, t: now() };
    cache.scores[topicId] = rec; box.scores[topicId] = rec;
    saveCache(); saveBox(); queue(); changed();
  }

  /* Rule 6: hidden topics, the last save wins. */
  function setHidden(ids) {
    const h = [...new Set(ids)];
    cache.hidden = h; box.hidden = h;
    saveCache(); saveBox(); queue(); changed();
  }

  /* Rule 4: a deck reset overwrites each card with the "new" state, so a later GET keeps it new. */
  function resetDeck(deckTerms) {
    const t = now();
    for (const term of deckTerms) { cache.srs[term] = { ...blankState(), t }; box.srs[term] = { ...blankState(), t }; }
    saveCache(); saveBox(); queue(); changed();
  }

  const auth = () => ({ Authorization: `Bearer ${getJwt()}` });

  /* Rule 2: send what is unsent; on success drop only entries whose `t` is still the one sent. */
  async function flush() {
    if (timer) { clearTimer(timer); timer = null; }
    if (sending) { again = true; return status(); }
    if (!pending() || !getJwt()) { changed(); return status(); }
    const sent = JSON.parse(JSON.stringify(box));
    const body = {};
    if (Object.keys(sent.srs).length) body.srs = sent.srs;
    if (Object.keys(sent.scores).length) body.scores = sent.scores;
    if (sent.hidden) body.hidden = sent.hidden;
    sending = true; changed();
    try {
      const r = await fetch(URL_PROGRESS, { method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (r.status === 401) relogin = true;
      else if (r.ok) {
        relogin = false;
        for (const k of ['srs', 'scores']) for (const id in sent[k]) if (tOf(box[k][id]) === tOf(sent[k][id])) delete box[k][id];
        if (sent.hidden && JSON.stringify(box.hidden) === JSON.stringify(sent.hidden)) delete box.hidden;
        saveBox();
      }
    } catch { /* offline: keep the outbox */ }
    sending = false;
    if (again) { again = false; if (pending() && !relogin) queue(); }
    changed();
    return status();
  }

  /* Rule 3: on open, return to the screen, or back online. */
  async function pull() {
    if (!getJwt()) return status();
    let data;
    try {
      const r = await fetch(URL_PROGRESS, { headers: auth() });
      if (r.status === 401) { relogin = true; changed(); return status(); }
      if (!r.ok) return status();
      data = await r.json();
      relogin = false;
    } catch { return status(); }
    const srs = isObj(data.srs) ? { ...data.srs } : {};
    const scores = isObj(data.scores) ? { ...data.scores } : {};
    // An unsent change that is older than the server's copy is dropped, so it can't overwrite it later.
    for (const k of ['srs', 'scores']) {
      const merged = k === 'srs' ? srs : scores;
      for (const id in box[k]) {
        if (newer(merged[id], box[k][id]) === box[k][id]) merged[id] = box[k][id]; else delete box[k][id];
      }
    }
    saveBox();
    const hidden = box.hidden || (Array.isArray(data.hidden) ? data.hidden : []);
    cache = { srs, scores, hidden };
    saveCache(); changed();
    if (pending()) queue();
    return status();
  }

  /* Rule 5: empty the outbox, then DELETE; only on success empty the local copy too. */
  async function resetAll() {
    const kept = box;
    box = emptyBox(); saveBox();
    if (timer) { clearTimer(timer); timer = null; }
    try {
      const r = await fetch(URL_PROGRESS, { method: 'DELETE', headers: auth() });
      if (!r.ok) throw new Error(String(r.status));
    } catch {
      box = kept; saveBox(); changed();
      return { ok: false };
    }
    cache = { srs: {}, scores: {}, hidden: [] };
    saveCache(); changed();
    return { ok: true };
  }

  function exportData() {
    return { version: 1, srs: cache.srs, scores: cache.scores, hidden: cache.hidden };
  }

  /* Rule 7: accepts this app's export or the old sb-srs-v1 value as it is.
     Unknown words are dropped and counted; for a card that exists the newer `t` stays.
     Broken JSON changes nothing. */
  function importData(text) {
    let data;
    try { data = typeof text === 'string' ? JSON.parse(text) : text; } catch { return { ok: false, error: 'json' }; }
    if (!isObj(data)) return { ok: false, error: 'shape' };
    const fromApp = data.version === 1;
    const inSrs = fromApp ? (isObj(data.srs) ? data.srs : {}) : data;
    const inScores = fromApp && isObj(data.scores) ? data.scores : {};
    const known = terms ? new Set(terms) : null, knownTopics = topics ? new Set(topics) : null;
    const res = { ok: true, cards: 0, scores: 0, skipped: 0 };
    const srs = {}, scores = {};
    for (const [term, rec] of Object.entries(inSrs)) {
      const c = clean(rec, SRS_FIELDS);
      if (!c || (known && !known.has(term))) { res.skipped++; continue; }
      srs[term] = { ...blankState(), ...c };
    }
    for (const [id, rec] of Object.entries(inScores)) {
      const c = clean(rec, SCORE_FIELDS);
      if (!c || (knownTopics && !knownTopics.has(id))) { res.skipped++; continue; }
      scores[id] = c;
    }
    for (const term in srs) {
      const keep = newer(cache.srs[term], srs[term]);
      if (keep === srs[term] && keep !== cache.srs[term]) { cache.srs[term] = keep; box.srs[term] = keep; res.cards++; }
    }
    for (const id in scores) {
      const keep = newer(cache.scores[id], scores[id]);
      if (keep === scores[id] && keep !== cache.scores[id]) { cache.scores[id] = keep; box.scores[id] = keep; res.scores++; }
    }
    if (fromApp && Array.isArray(data.hidden)) {
      const h = data.hidden.filter(x => typeof x === 'string' && (!knownTopics || knownTopics.has(x)));
      cache.hidden = h; box.hidden = h;
    }
    saveCache(); saveBox(); queue(); changed();
    return res;
  }

  return {
    get srs() { return cache.srs; }, get scores() { return cache.scores; }, get hidden() { return cache.hidden; },
    get outbox() { return box; },
    hasCache: () => storage.getItem(CACHE) !== null,
    status, rate, recordScore, setHidden, resetDeck, flush, pull, resetAll, exportData, importData,
  };
}
