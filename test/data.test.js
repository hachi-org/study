import test from 'node:test';
import assert from 'node:assert/strict';
import { TOPICS } from '../data/topics.js';
import { VOCAB } from '../data/vocab.js';

test('1. content counts are 6 topics / 32 slides / 70 questions / 90 words', () => {
  assert.equal(TOPICS.length, 6);
  assert.equal(TOPICS.reduce((n, t) => n + (t.slides || []).length, 0), 32);
  assert.equal(TOPICS.reduce((n, t) => n + (t.questions || []).length, 0), 70);
  assert.equal(VOCAB.length, 90);
});

test('1. every answer index is inside its options; no duplicate words or topic ids', () => {
  for (const t of TOPICS) for (const q of t.questions || []) {
    assert.ok(Number.isInteger(q.ans) && q.ans >= 0 && q.ans < q.opts.length, `${t.id}: ${q.q}`);
  }
  assert.equal(new Set(VOCAB.map(v => v.term)).size, VOCAB.length);
  assert.equal(new Set(TOPICS.map(t => t.id)).size, TOPICS.length);
});

test('1. every slide calculator is one of the seven', () => {
  const calcs = new Set(TOPICS.flatMap(t => (t.slides || []).map(s => s.calc).filter(Boolean)));
  assert.deepEqual([...calcs].sort(), ['basel', 'el', 'kvcache', 'lcr', 'raroc', 'sw30', 'var']);
});
