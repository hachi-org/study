/* src/srs.js — SM-2 spaced repetition, without any screen code.
   Ported from hachi-public vocab/flashcards.js (schedule, ivLabel, buildQueue, counts).
   The formulas are unchanged; the only addition is `t`, the time the card was rated (ms). */

export const DAY = 864e5, NEW_PER_SESSION = 20, MIN_EASE = 1.3;
export const GRADES = ['again', 'hard', 'good', 'easy'];

export function blankState() { return { ease: 2.5, interval: 0, reps: 0, lapses: 0, due: 0 }; }

/* A card is "new" when it was never passed and has no due date (also true after a deck reset). */
export function isNew(s) { return !s || (!s.reps && !s.due); }

export function schedule(s, grade, now = Date.now()) {
  s = { ...s }; const r = s.reps;
  if (grade === 'again')     { s.ease = Math.max(MIN_EASE, s.ease - 0.2);  s.reps = 0; s.lapses++; s.interval = 0; }
  else if (grade === 'hard') { s.ease = Math.max(MIN_EASE, s.ease - 0.15); s.interval = r === 0 ? 1 : Math.max(1, Math.round(s.interval * 1.2)); s.reps = r + 1; }
  else if (grade === 'good') { s.interval = r === 0 ? 1 : (r === 1 ? 3 : Math.round(s.interval * s.ease)); s.reps = r + 1; }
  else                       { s.ease = s.ease + 0.15; s.interval = r === 0 ? 2 : (r === 1 ? 4 : Math.round(s.interval * s.ease * 1.3)); s.reps = r + 1; }
  s.due = grade === 'again' ? now : now + s.interval * DAY;
  s.t = now;
  return s;
}

export function ivLabel(s, grade, now = Date.now()) {
  if (grade === 'again') return '<1m';
  const d = schedule(s || blankState(), grade, now).interval;
  if (d < 1) return '<1d'; if (d < 30) return d + 'd';
  const mo = d / 30; return (mo < 10 ? mo.toFixed(1) : Math.round(mo)) + 'mo';
}

export function shuffle(a, rand = Math.random) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* Due cards first (oldest due first), then up to `newPerSession` new cards in random order. */
export function buildQueue(cards, srs, { now = Date.now(), rand = Math.random, newPerSession = NEW_PER_SESSION } = {}) {
  const due = [], fresh = [];
  for (const v of cards) {
    const s = srs[v.term];
    if (isNew(s)) fresh.push(v); else if (s.due <= now) due.push(v);
  }
  due.sort((a, b) => srs[a.term].due - srs[b.term].due);
  return [...due, ...shuffle(fresh, rand).slice(0, newPerSession)];
}

export function counts(cards, srs, now = Date.now()) {
  let nw = 0, due = 0;
  for (const v of cards) { const s = srs[v.term]; if (isNew(s)) nw++; else if (s.due <= now) due++; }
  return { nw, due, total: cards.length };
}
