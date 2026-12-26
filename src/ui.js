/* src/ui.js — the screens: sign-in, the three tabs (Quiz, Flashcards, Dictionary) and the data sheet.
   No inline handlers (CSP allows only 'self' scripts): every handler is added with addEventListener.
   Content from data/*.js goes through rich(); anything imported by the user is only ever shown as text. */

import { TOPICS } from '../data/topics.js';
import { VOCAB, VOCAB_WIKI_BASE } from '../data/vocab.js';
import { captureToken, verify, getJwt, loginUrl, signOut } from './auth.js';
import { createStore } from './store.js';
import { schedule, ivLabel, buildQueue, counts, GRADES, blankState, isNew } from './srs.js';
import { CALCS, DEFAULTS, SW30 } from './calc.js';
import { rich, CALC_FIELDS, calcLines, buildVocabQuiz, filterVocab, syncLabel } from './view.js';

const WIKI = 'https://github.com/hachi-admin/hachi-wiki/blob/main/';
const ls = window.localStorage;
const $app = document.getElementById('app');
const CATS = [...new Set(VOCAB.map(v => v.cat))];
const GRADE_JA = { again: 'もう一度', hard: '難しい', good: 'できた', easy: '簡単' };
const KP_COLORS = new Set(['blue', 'green', 'yellow', 'red']);

const PREFS = 'study.prefs';
const prefs = (() => { try { return JSON.parse(ls.getItem(PREFS)) || {}; } catch { return {}; } })();
const savePrefs = () => ls.setItem(PREFS, JSON.stringify(prefs));

const S = {
  user: null, store: null, tab: ['quiz', 'cards', 'dict'].includes(prefs.tab) ? prefs.tab : 'quiz',
  quiz: { view: 'list' }, cards: { view: 'decks' }, dict: { view: 'list', q: '', cat: '' },
  calc: {}, sheet: false, sheetMsg: '',
};

/* ── tiny DOM helper ───────────────────────────────────────── */
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'rich') el.innerHTML = rich(v);          // content files only, sanitised
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
const card = (...kids) => h('div', { class: 'card stack' }, ...kids);
const btn = (label, onclick, cls = 'btn', disabled = false) => h('button', { class: cls, type: 'button', onclick, disabled }, label);
const extLink = (href, label) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label);
const bar = (...kids) => h('div', { class: 'bar' }, h('div', null, ...kids));
const progress = share => h('div', { class: 'progress' }, h('u', { style: `width:${Math.round(share * 100)}%` }));

/* ── sign-in ───────────────────────────────────────────────── */
function showLogin(note = '') {
  $app.replaceChildren(h('div', { class: 'login' },
    h('h1', null, 'Study'),
    h('p', { class: 'muted' }, 'クイズ・単語帳・辞書', h('br'), 'メンバー限定です'),
    note && h('p', { class: 'bad small' }, note),
    h('a', { class: 'btn', href: loginUrl() }, 'Hachi アカウントでログイン'),
    h('p', { class: 'muted small foot' }, '進み具合は iPhone と PC で同期します')));
}

async function boot() {
  captureToken({ location, history, storage: ls });
  const res = await verify({ storage: ls, fetch: (...a) => fetch(...a), hasCache: sub => ls.getItem(`study.cache.${sub}`) !== null });
  if (res.state === 'login') return showLogin();
  if (res.state === 'denied') return showLogin('このアカウントには使う権限がありません。');
  start(res.user);
}

function start(user) {
  S.user = user;
  S.store = createStore({
    login: user.sub || user.login, storage: ls, fetch: (...a) => fetch(...a), getJwt: () => getJwt(ls),
    terms: VOCAB.map(v => v.term), topics: TOPICS.map(t => t.id), onChange: updateSync,
  });
  render();
  const refresh = () => S.store.pull().then(() => { if (S.tab !== 'dict' && !S.sheet) render(false); });
  refresh();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); else S.store.flush(); });
  window.addEventListener('online', () => refresh().then(() => S.store.flush()));
  document.addEventListener('keydown', onKey);
}

/* Every sync label on screen ([data-sync]) follows the store's status. */
function updateSync(st = S.store.status()) {
  const l = syncLabel(st);
  for (const el of document.querySelectorAll('[data-sync]')) { el.textContent = l.text; el.classList.toggle('warn', !!l.warn); }
}

/* ── frame ─────────────────────────────────────────────────── */
function header() {
  const l = syncLabel(S.store.status());
  const pill = h('button', { class: `pill${l.warn ? ' warn' : ''}`, type: 'button', 'data-sync': true,
    onclick: () => { if (S.store.status().state === 'relogin') location.href = loginUrl(); else S.store.flush(); } }, l.text);
  const tab = (id, label) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(S.tab === id),
    onclick: () => { S.tab = id; prefs.tab = id; savePrefs(); render(); } }, label);
  return h('header', { class: 'top' },
    h('div', { class: 'row' }, h('h1', null, 'Study'), h('span', { class: 'sp' }), pill,
      h('button', { class: 'iconbtn', type: 'button', 'aria-label': 'データ管理', onclick: () => { S.sheet = true; S.sheetMsg = ''; render(false); } }, '⚙︎')),
    h('nav', { class: 'tabs', role: 'tablist' }, tab('quiz', 'クイズ'), tab('cards', '単語帳'), tab('dict', '辞書')));
}

function render(scroll = true) {
  const v = ({ quiz: quizTab, cards: cardsTab, dict: dictTab })[S.tab]();
  const main = h('main', { class: v.bar ? 'withbar' : '' }, v.body);
  $app.replaceChildren(header(), main, v.bar || '', S.sheet ? sheet() : '');
  if (scroll) window.scrollTo(0, 0);
}

/* ── Quiz tab: topics → slides (with calculators) → 4-choice quiz → result ── */
function quizTab() {
  const q = S.quiz, t = TOPICS.find(x => x.id === q.topic);
  if (!t || q.view === 'list') return topicList();
  if (q.view === 'slides') return slideView(t);
  if (q.view === 'quiz') return questionView(t);
  return resultView(t);
}

function topicList() {
  const hidden = new Set(S.store.hidden);
  const shown = TOPICS.filter(t => prefs.showHidden || !hidden.has(t.id));
  const nHidden = TOPICS.filter(t => hidden.has(t.id)).length;
  const toggleHide = t => () => {
    const next = hidden.has(t.id) ? [...hidden].filter(x => x !== t.id) : [...hidden, t.id];
    S.store.setHidden(next); render(false);
  };
  const body = shown.map(t => {
    const sc = S.store.scores[t.id];
    return card(
      h('button', { class: 'topic', type: 'button', onclick: () => { S.quiz = { view: 'slides', topic: t.id, i: 0 }; render(); } },
        h('span', { class: 'ic', 'aria-hidden': 'true' }, t.icon),
        h('span', { class: 'stack', style: 'gap:2px' }, h('b', null, t.title),
          h('span', { class: 'meta' }, `スライド ${t.slides.length} ・ 問題 ${t.questions.length}`,
            sc ? ` ・ 最高 ${sc.best} / ${sc.total}` : ''))),
      h('div', { class: 'row' }, h('span', { class: 'sp' }),
        btn(hidden.has(t.id) ? '表示に戻す' : '非表示にする', toggleHide(t), 'link small')));
  });
  if (nHidden) body.push(btn(prefs.showHidden ? '非表示のテーマを隠す' : `非表示のテーマ ${nHidden} 件を表示`,
    () => { prefs.showHidden = !prefs.showHidden; savePrefs(); render(false); }, 'link'));
  return { body };
}

function slideView(t) {
  const i = S.quiz.i, s = t.slides[i], last = i === t.slides.length - 1;
  const toQuiz = () => { S.quiz = { view: 'quiz', topic: t.id, i: 0, picked: null, right: 0 }; render(); };
  return {
    body: [
      h('div', { class: 'row small' }, h('b', null, t.title), h('span', { class: 'sp' }), h('span', { class: 'muted' }, `${i + 1} / ${t.slides.length}`)),
      progress((i + 1) / t.slides.length),
      card(
        h('h2', { rich: s.title }),
        s.body && h('p', { rich: s.body }),
        s.formula && h('div', { class: 'inset formula', rich: s.formula }),
        s.riskMap && riskMap(),
        s.table && tableNode(s.table),
        (s.keyPoints || []).map(k => h('div', { class: `inset kp ${KP_COLORS.has(k.color) ? k.color : ''}`, rich: k.text })),
        s.wikiSource?.length && h('div', { class: 'sources' }, h('span', { class: 'muted small' }, '出典'),
          s.wikiSource.map(p => extLink(WIKI + p.split('/').map(encodeURIComponent).join('/'), '📂 ' + p.replace(/^wiki\//, ''))))),
      s.calc && calcNode(s.calc),
      btn('スライドを飛ばしてクイズへ', toQuiz, 'link small'),
    ],
    bar: bar(
      btn('戻る', () => { if (i) S.quiz.i--; else S.quiz = { view: 'list' }; render(); }, 'btn ghost'),
      btn(last ? 'クイズへ' : '次へ', () => { if (last) toQuiz(); else { S.quiz.i++; render(); } }, 'btn wide')),
  };
}

function riskMap() {
  const cell = (a, b) => h('div', { class: 'inset' }, h('b', null, a), h('br'), h('span', { class: 'muted' }, b));
  return h('div', { class: 'riskmap' },
    cell('Market', '日々のリスク'), cell('Credit', '日々のリスク'),
    cell('Operational', '突発的なリスク'), cell('Liquidity', '突発的なリスク'));
}

function tableNode(tb) {
  return h('div', { class: 'tablewrap' }, h('table', null,
    h('thead', null, h('tr', null, tb.headers.map(x => h('th', { rich: x })))),
    h('tbody', null, tb.rows.map(r => h('tr', null, r.map(c => h('td', { rich: c })))))));
}

function calcNode(type) {
  if (type === 'sw30') {
    return card(h('b', null, '比べてみる'), SW30.series.map(sr => h('div', { class: 'stack', style: 'gap:6px' },
      h('span', { class: 'small' }, sr.label),
      sr.data.map((d, j) => h('div', { class: 'stack', style: 'gap:2px' },
        h('div', { class: 'row small muted' }, SW30.labels[j], h('span', { class: 'sp' }), String(d)),
        h('div', { class: 'meter' }, h('u', { style: `width:${d * 10}%` })))))));
  }
  const vals = S.calc[type] ||= { ...DEFAULTS[type] };
  const out = h('div', { class: 'stack' });
  const update = () => out.replaceChildren(...calcLines(type, CALCS[type](vals)).map(l => h('div', { class: 'stack', style: 'gap:4px' },
    h('div', { class: 'result' }, h('span', { class: 'muted small' }, l.label),
      l.main ? h('b', { class: l.tone || '' }, l.value) : h('span', { class: `small ${l.tone || ''}`, style: 'margin-left:auto' }, l.value)),
    l.share != null && h('div', { class: 'meter' }, h('u', { style: `width:${Math.round(l.share * 100)}%` })))));
  const fields = CALC_FIELDS[type].map(([key, label, unit, step, options]) => {
    const set = e => { vals[key] = +e.target.value; update(); };
    const input = options
      ? h('select', { onchange: set }, options.map(([v, l]) => h('option', { value: v, selected: +vals[key] === v }, l)))
      : h('input', { type: 'number', inputmode: 'decimal', step: step || 'any', min: '0', value: vals[key], oninput: set });
    return h('label', null, unit ? `${label}（${unit}）` : label, input);
  });
  update();
  return card(h('b', null, '計算してみる'), h('div', { class: 'calc' }, fields), out);
}

function questionView(t) {
  const q = S.quiz, qs = t.questions, x = qs[q.i], done = q.picked != null, last = q.i === qs.length - 1;
  const pick = j => () => { if (done) return; q.picked = j; if (j === x.ans) q.right++; render(false); };
  return {
    body: [
      h('div', { class: 'row small' }, h('b', null, x.cat || t.title), h('span', { class: 'sp' }), h('span', { class: 'muted' }, `${q.i + 1} / ${qs.length}`)),
      progress((q.i + 1) / qs.length),
      card(h('h2', { rich: x.q }),
        x.hint && !done && (q.hint ? h('p', { class: 'muted small', rich: x.hint }) : btn('ヒントを見る', () => { q.hint = true; render(false); }, 'link small'))),
      h('div', { class: 'stack', style: 'gap:10px' }, x.opts.map((o, j) => {
        const cls = done && j === x.ans ? ' right' : done && j === q.picked ? ' wrong' : '';
        return h('button', { class: `opt${cls}`, type: 'button', disabled: done, onclick: pick(j) },
          h('span', { class: 'k' }, 'ABCD'[j]), h('span', { rich: o }),
          cls && h('span', { class: 'mark' }, cls === ' right' ? '✓ 正解' : '✗'));
      })),
      done && h('div', { class: 'card small', rich: x.exp }),
    ],
    bar: bar(btn(last ? '結果を見る' : '次の問題', () => {
      if (!done) return;
      if (last) { S.store.recordScore(t.id, q.right, qs.length); S.quiz = { view: 'result', topic: t.id, right: q.right }; }
      else { q.i++; q.picked = null; q.hint = false; }
      render();
    }, 'btn wide', !done)),
  };
}

function resultView(t) {
  const n = t.questions.length, sc = S.store.scores[t.id];
  return {
    body: [card(h('b', null, t.title), h('div', { class: 'score' }, `${S.quiz.right} / ${n}`),
      h('p', { class: 'muted', style: 'text-align:center' }, sc ? `最高 ${sc.best} / ${sc.total}` : ''))],
    bar: bar(btn('テーマ一覧', () => { S.quiz = { view: 'list' }; render(); }, 'btn ghost'),
      btn('もう一度', () => { S.quiz = { view: 'quiz', topic: t.id, i: 0, picked: null, right: 0 }; render(); }, 'btn wide')),
  };
}

/* ── Flashcards tab: decks → session (flip, 4 grades) → done ── */
const deckCards = cat => (cat ? VOCAB.filter(v => v.cat === cat) : VOCAB);
const deckName = cat => cat || 'すべての分野';

function cardsTab() {
  const c = S.cards;
  if (c.view === 'session') return c.i < c.queue.length ? sessionView() : doneView();
  return deckList();
}

function deckList() {
  const dir = prefs.dir === 'rev' ? 'rev' : 'fwd';
  const setDir = d => () => { prefs.dir = d; savePrefs(); render(false); };
  const deck = cat => {
    const n = counts(deckCards(cat), S.store.srs);
    const learned = n.total - n.nw;
    return card(
      h('button', { class: 'topic', type: 'button', style: 'grid-template-columns:1fr', onclick: () => startSession(cat) },
        h('span', { class: 'stack', style: 'gap:2px' }, h('b', null, deckName(cat)),
          h('span', { class: 'meta' }, `新規 ${n.nw} ・ 今日の復習 ${n.due} ・ 全 ${n.total}`))),
      progress(n.total ? learned / n.total : 0),
      h('div', { class: 'row' }, h('span', { class: 'sp' }), btn('このデッキをリセット', () => {
        if (!confirm(`「${deckName(cat)}」の ${n.total} 枚を新規に戻しますか？`)) return;
        S.store.resetDeck(deckCards(cat).map(v => v.term)); render(false);
      }, 'link small')));
  };
  return {
    body: [
      h('div', { class: 'chips', role: 'group', 'aria-label': '向き' },
        h('button', { class: 'chip', type: 'button', 'aria-pressed': String(dir === 'fwd'), onclick: setDir('fwd') }, '用語 → 意味'),
        h('button', { class: 'chip', type: 'button', 'aria-pressed': String(dir === 'rev'), onclick: setDir('rev') }, '意味 → 用語')),
      deck(''), CATS.map(deck),
    ],
  };
}

function startSession(cat) {
  S.cards = { view: 'session', cat, queue: buildQueue(deckCards(cat), S.store.srs), i: 0, flipped: false };
  render();
}

function sessionView() {
  const c = S.cards, v = c.queue[c.i], s = S.store.srs[v.term] || blankState();
  const rev = prefs.dir === 'rev', left = c.queue.length - c.i;
  const n = counts(deckCards(c.cat), S.store.srs);
  const flip = () => { c.flipped = !c.flipped; render(false); };
  const front = rev ? [h('p', { class: 'def', rich: v.def })] : [h('div', { class: 'term' }, v.term)];
  const back = [h('div', { class: 'term' }, v.term), v.full && h('p', { class: 'muted' }, v.full), h('p', { class: 'def', rich: v.def })];
  return {
    body: [
      h('div', { class: 'row small' }, h('b', null, deckName(c.cat)), h('span', { class: 'sp' }),
        h('span', { class: 'muted' }, `新規 ${n.nw} ・ 復習 ${n.due} ・ 残り ${left}`)),
      h('button', { class: 'card flash', type: 'button', 'aria-label': 'カードをめくる', onclick: flip },
        c.flipped ? back : front, !c.flipped && h('span', { class: 'muted small' }, 'タップでめくる')),
      c.flipped && v.wiki && h('div', { class: 'sources' }, extLink(VOCAB_WIKI_BASE + v.wiki.split('/').map(encodeURIComponent).join('/'), '📂 ' + v.wiki.replace(/^wiki\//, ''))),
      btn('デッキ一覧へ', () => { S.cards = { view: 'decks' }; render(); }, 'link small'),
    ],
    bar: c.flipped
      ? bar(h('div', { class: 'grades' }, GRADES.map((g, k) => h('button', { class: `g-${g}`, type: 'button', 'aria-keyshortcuts': String(k + 1), onclick: () => grade(g) },
          GRADE_JA[g], h('small', null, ivLabel(s, g))))))
      : bar(btn('めくる', flip, 'btn wide')),
  };
}

function grade(g) {
  const c = S.cards, v = c.queue[c.i];
  const next = schedule(S.store.srs[v.term] || blankState(), g);
  S.store.rate(v.term, next);
  if (g === 'again') c.queue.push(v);      // shown again later in this session
  c.i++; c.flipped = false;
  render(false);
}

function doneView() {
  const c = S.cards, n = counts(deckCards(c.cat), S.store.srs);
  return {
    body: [card(h('b', null, deckName(c.cat)), h('h2', null, '今日の分は終わりました'),
      h('p', { class: 'muted' }, `新規 ${n.nw} ・ 今日の復習 ${n.due} ・ 全 ${n.total}`))],
    bar: bar(btn('デッキ一覧へ', () => { S.cards = { view: 'decks' }; render(); }, 'btn wide')),
  };
}

function onKey(e) {
  if (S.sheet || e.target.closest?.('input,select,textarea')) return;
  if (S.tab === 'cards' && S.cards.view === 'session' && S.cards.i < S.cards.queue.length) {
    if (e.key === ' ') { e.preventDefault(); S.cards.flipped = !S.cards.flipped; render(false); }
    else if (S.cards.flipped && e.key.length === 1 && '1234'.includes(e.key)) grade(GRADES[+e.key - 1]);
  }
}

/* ── Dictionary tab: search and filter → 4-choice word test ── */
function dictTab() {
  const d = S.dict;
  if (d.view === 'test') return d.i < d.qs.length ? vocabQuestion() : vocabResult();
  const list = h('div', { class: 'stack' });
  const count = h('span', { class: 'muted small' });
  const testBtn = btn('この絞り込みで4択テスト', () => {
    const words = filterVocab(VOCAB, d);
    if (!words.length) return;
    S.dict = { ...d, view: 'test', qs: buildVocabQuiz(words, VOCAB), i: 0, picked: null, right: 0 }; render();
  }, 'btn ghost');
  const fill = () => {
    const words = filterVocab(VOCAB, d);
    count.textContent = `${words.length} 語`;
    testBtn.disabled = !words.length;
    list.replaceChildren(...(words.length ? words.map(v => h('div', { class: 'card entry stack', style: 'gap:6px' },
      h('h3', null, v.term), v.full && h('span', { class: 'full' }, v.full), h('p', { class: 'small', rich: v.def }),
      h('div', { class: 'row small muted' }, v.cat, h('span', { class: 'sp' }),
        v.wiki && extLink(VOCAB_WIKI_BASE + v.wiki.split('/').map(encodeURIComponent).join('/'), '📂 出典'))))
      : [h('p', { class: 'muted' }, '見つかりませんでした。')]));
  };
  const chip = (cat, label) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(d.cat === cat),
    onclick: () => { d.cat = cat; render(false); } }, label);
  fill();
  return {
    body: [
      h('input', { class: 'search', type: 'search', placeholder: '用語・意味で検索', 'aria-label': '検索', value: d.q,
        oninput: e => { d.q = e.target.value; fill(); } }),
      h('div', { class: 'chips' }, chip('', 'すべて'), CATS.map(c => chip(c, c))),
      h('div', { class: 'row' }, count, h('span', { class: 'sp' }), testBtn),
      list,
    ],
  };
}

function vocabQuestion() {
  const d = S.dict, x = d.qs[d.i], done = d.picked != null, last = d.i === d.qs.length - 1;
  const pick = j => () => { if (done) return; d.picked = j; if (j === x.ans) d.right++; render(false); };
  return {
    body: [
      h('div', { class: 'row small' }, h('b', null, 'この意味の用語は？'), h('span', { class: 'sp' }), h('span', { class: 'muted' }, `${d.i + 1} / ${d.qs.length}`)),
      progress((d.i + 1) / d.qs.length),
      card(h('p', { rich: x.def })),
      h('div', { class: 'stack', style: 'gap:10px' }, x.opts.map((o, j) => {
        const cls = done && j === x.ans ? ' right' : done && j === d.picked ? ' wrong' : '';
        return h('button', { class: `opt${cls}`, type: 'button', disabled: done, onclick: pick(j) },
          h('span', { class: 'k' }, 'ABCD'[j]), h('span', null, o), cls && h('span', { class: 'mark' }, cls === ' right' ? '✓ 正解' : '✗'));
      })),
      done && x.full && h('p', { class: 'muted small' }, `${x.opts[x.ans]}: ${x.full}`),
    ],
    bar: bar(btn('辞書へ', () => { d.view = 'list'; render(); }, 'btn ghost'),
      btn(last ? '結果を見る' : '次の問題', () => { if (!done) return; d.i++; d.picked = null; render(); }, 'btn wide', !done)),
  };
}

function vocabResult() {
  const d = S.dict;
  return {
    body: [card(h('b', null, '単語テスト'), h('div', { class: 'score' }, `${d.right} / ${d.qs.length}`))],
    bar: bar(btn('辞書へ', () => { d.view = 'list'; render(); }, 'btn ghost'),
      btn('もう一度', () => { S.dict = { ...d, qs: buildVocabQuiz(filterVocab(VOCAB, d), VOCAB), i: 0, picked: null, right: 0 }; render(); }, 'btn wide')),
  };
}

/* ── Data sheet: sync, counts, export / import, reset, sign out ── */
function sheet() {
  const st = S.store, u = S.user;
  const msg = h('p', { class: 'msg', role: 'status' }, S.sheetMsg);
  const say = t => { S.sheetMsg = t; msg.textContent = t; };
  const close = () => { S.sheet = false; render(false); };
  const file = h('input', { type: 'file', accept: 'application/json,.json', class: 'hide', onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    const r = st.importData(await f.text());
    say(r.ok ? `取り込みました: カード ${r.cards} 件・点数 ${r.scores} 件（読み飛ばし ${r.skipped} 件）` : 'このファイルは読めませんでした。何も変えていません。');
    e.target.value = '';
  } });
  const exportJson = () => {
    const blob = new Blob([JSON.stringify(st.exportData(), null, 1)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `study-progress-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say('書き出しました。');
  };
  const resetAll = async () => {
    if (!confirm('すべての進み具合（単語・点数・非表示）を消します。元に戻せません。よろしいですか？')) return;
    say('消しています…');
    const r = await st.resetAll();
    say(r.ok ? 'すべて消しました。' : '消せませんでした。通信を確かめてもう一度試してください。何も消していません。');
  };
  const learned = Object.values(st.srs).filter(s => !isNew(s)).length;
  const avatar = typeof u.avatar === 'string' && u.avatar.startsWith('https://avatars.githubusercontent.com/') ? h('img', { class: 'avatar', src: u.avatar, alt: '' }) : '';
  return h('div', { class: 'sheet', onclick: e => { if (e.target === e.currentTarget) close(); } }, h('div', { role: 'dialog', 'aria-label': 'データ管理' },
    h('div', { class: 'row' }, h('h2', null, 'データ管理'), h('span', { class: 'sp' }), btn('閉じる', close, 'btn ghost')),
    h('div', { class: 'card row' }, avatar, h('b', null, u.name || u.sub || ''), h('span', { class: 'sp' }),
      h('span', { class: 'pill', 'data-sync': true }, syncLabel(st.status()).text)),
    h('div', { class: 'stats' },
      h('div', { class: 'card' }, h('b', null, String(learned)), h('span', { class: 'small muted' }, '学習した語')),
      h('div', { class: 'card' }, h('b', null, String(Object.keys(st.scores).length)), h('span', { class: 'small muted' }, '点数あり')),
      h('div', { class: 'card' }, h('b', null, String(st.hidden.length)), h('span', { class: 'small muted' }, '非表示'))),
    btn('今すぐ同期', async () => { say('同期しています…'); await st.pull(); await st.flush(); say(syncLabel(st.status()).text); }, 'btn ghost'),
    h('div', { class: 'row' }, btn('書き出し', exportJson, 'btn ghost wide'), btn('取り込み', () => file.click(), 'btn ghost wide'), file),
    h('p', { class: 'muted small' }, '取り込みは、このアプリの書き出しと、旧単語帳の書き出し（sb-srs-v1）に対応しています。'),
    msg,
    btn('進み具合をすべて消す', resetAll, 'btn danger'),
    btn('サインアウト', () => { signOut(ls); location.reload(); }, 'link')));
}

boot();
