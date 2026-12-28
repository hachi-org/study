import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rich, esc, calcLines, buildVocabQuiz, filterVocab, syncLabel, CALC_FIELDS } from '../src/view.js';
import { CALCS, DEFAULTS } from '../src/calc.js';
import { VOCAB } from '../data/vocab.js';
import { TOPICS } from '../data/topics.js';

test('rich keeps only plain <strong>, <em>, <code>; everything else stays text', () => {
  assert.equal(rich('a <strong>b</strong> <em>c</em> <code>d</code>'), 'a <strong>b</strong> <em>c</em> <code>d</code>');
  assert.equal(rich('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(rich('<strong onclick="x">'), '&lt;strong onclick=&quot;x&quot;&gt;');
  assert.equal(rich('<script>x</script>'), '&lt;script&gt;x&lt;/script&gt;');
  assert.equal(esc('"&\''), '&quot;&amp;&#39;');
});

test('every tag used in the content survives rich() and nothing else does', () => {
  const texts = [];
  for (const t of TOPICS) {
    for (const s of t.slides) texts.push(s.title, s.body, s.formula, ...(s.keyPoints || []).map(k => k.text), ...(s.table?.rows.flat() || []));
    for (const q of t.questions) texts.push(q.q, q.hint, q.exp, ...q.opts);
  }
  for (const v of VOCAB) texts.push(v.def);
  for (const x of texts.filter(Boolean)) assert.doesNotMatch(rich(x), /<(?!\/?(strong|em|code|b|i|br)>)/, x);
});

test('calculator fields cover every default input; VaR shows 110.3 億円', () => {
  for (const [type, fields] of Object.entries(CALC_FIELDS)) {
    assert.deepEqual(fields.map(f => f[0]).sort(), Object.keys(DEFAULTS[type]).sort(), type);
    assert.ok(calcLines(type, CALCS[type](DEFAULTS[type])).length > 0, type);
  }
  const main = calcLines('var', CALCS.var(DEFAULTS.var)).find(l => l.main);
  assert.equal(main.value, '110.3 億円');
});

test('every calc on a slide has a screen', () => {
  const used = new Set(TOPICS.flatMap(t => t.slides.map(s => s.calc).filter(Boolean)));
  for (const c of used) assert.ok(c === 'sw30' || CALC_FIELDS[c], c);
});

test('word test: at most 12 questions, 4 different options, the answer is the asked word', () => {
  let seed = 1; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const qs = buildVocabQuiz(VOCAB, VOCAB, { rand });
  assert.equal(qs.length, 12);
  for (const q of qs) {
    assert.equal(new Set(q.opts).size, 4);
    assert.equal(VOCAB.find(v => v.term === q.opts[q.ans]).def, q.def);
  }
  const one = filterVocab(VOCAB, { q: 'value at risk' });
  assert.equal(buildVocabQuiz(one, VOCAB, { rand }).length, one.length);
});

test('dictionary filter: text and category', () => {
  assert.equal(filterVocab(VOCAB).length, 90);
  assert.ok(filterVocab(VOCAB, { q: 'var' }).some(v => v.term === 'VaR'));
  const cat = VOCAB[0].cat;
  assert.ok(filterVocab(VOCAB, { cat }).every(v => v.cat === cat));
  assert.equal(filterVocab(VOCAB, { q: 'zzzz-none' }).length, 0);
});

test('sync label: the four states only', () => {
  assert.equal(syncLabel({ state: 'synced', pending: 0 }).text, '✓ 同期済み');
  assert.equal(syncLabel({ state: 'sending', pending: 1 }).text, '送信中…');
  assert.equal(syncLabel({ state: 'pending', pending: 3 }).text, '未送信 3 件');
  assert.equal(syncLabel({ state: 'relogin', pending: 0 }).text, '再ログインが必要');
});
