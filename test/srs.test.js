import test from 'node:test';
import assert from 'node:assert/strict';
import { schedule, ivLabel, blankState, buildQueue, counts, isNew, DAY, MIN_EASE } from '../src/srs.js';

/* The old schedule from hachi-public vocab/flashcards.js, copied as it is, as the reference. */
function oldSchedule(s, grade, now) {
  s = { ...s }; const r = s.reps;
  if (grade === 'again')     { s.ease = Math.max(1.3, s.ease - 0.2);  s.reps = 0; s.lapses++; s.interval = 0; }
  else if (grade === 'hard') { s.ease = Math.max(1.3, s.ease - 0.15); s.interval = r === 0 ? 1 : Math.max(1, Math.round(s.interval * 1.2)); s.reps = r + 1; }
  else if (grade === 'good') { s.interval = r === 0 ? 1 : (r === 1 ? 3 : Math.round(s.interval * s.ease)); s.reps = r + 1; }
  else                       { s.ease = s.ease + 0.15; s.interval = r === 0 ? 2 : (r === 1 ? 4 : Math.round(s.interval * s.ease * 1.3)); s.reps = r + 1; }
  s.due = grade === 'again' ? now : now + s.interval * 864e5;
  return s;
}
const strip = ({ t, ...s }) => s;
const NOW = 1_800_000_000_000;

test('2. SM-2: 4 grades x 1st, 2nd and later reviews match the old schedule', () => {
  const grades = ['again', 'hard', 'good', 'easy'];
  for (const g of grades) {
    let a = blankState(), b = blankState();
    for (let rep = 0; rep < 5; rep++) {
      // Warm up with 'good' so the 2nd and 3rd+ branches are reached even for 'again'.
      a = schedule(a, rep < 2 && g === 'again' ? 'good' : g, NOW);
      b = oldSchedule(b, rep < 2 && g === 'again' ? 'good' : g, NOW);
      assert.deepEqual(strip(a), b, `${g} rep ${rep}`);
      assert.equal(a.t, NOW);
    }
  }
  // Mixed sequence from a later card.
  let a = blankState(), b = blankState();
  for (const g of ['good', 'good', 'easy', 'hard', 'again', 'good', 'easy', 'easy']) {
    a = schedule(a, g, NOW); b = oldSchedule(b, g, NOW);
    assert.deepEqual(strip(a), b, g);
  }
});

test('2. ease never goes under 1.3', () => {
  let s = blankState();
  for (let i = 0; i < 30; i++) s = schedule(s, i % 2 ? 'again' : 'hard', NOW);
  assert.equal(s.ease, MIN_EASE);
});

test('2. button labels on a new card are <1m / 1d / 1d / 2d', () => {
  assert.deepEqual(['again', 'hard', 'good', 'easy'].map(g => ivLabel(blankState(), g, NOW)), ['<1m', '1d', '1d', '2d']);
  assert.equal(ivLabel({ ease: 2.5, interval: 40, reps: 3, lapses: 0, due: 0 }, 'good', NOW), '3.3mo');
});

test('queue: due cards first (oldest first), then new cards up to the limit', () => {
  const cards = ['a', 'b', 'c', 'd', 'e'].map(term => ({ term }));
  const srs = {
    a: { ...blankState(), reps: 1, interval: 1, due: NOW - 2 * DAY },
    b: { ...blankState(), reps: 1, interval: 1, due: NOW - 5 * DAY },
    c: { ...blankState(), reps: 2, interval: 3, due: NOW + DAY },
  };
  const q = buildQueue(cards, srs, { now: NOW, rand: () => 0, newPerSession: 1 });
  assert.deepEqual(q.map(v => v.term).slice(0, 2), ['b', 'a']);
  assert.equal(q.length, 3);
  assert.deepEqual(counts(cards, srs, NOW), { nw: 2, due: 2, total: 5 });
  assert.ok(isNew({ ...blankState(), t: NOW }));
});
