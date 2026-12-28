/* src/view.js — screen helpers without the DOM: safe rich text, calculator fields, quiz builders.
   Kept apart from ui.js so they run under `node --test`. */

import { CONFIDENCE, GPU_GB, BASEL_MIN } from './calc.js';
import { shuffle } from './srs.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

/* The content files use a few tags (<strong>, <em>, <code>). Everything is escaped first and only
   those plain tags (no attributes) come back, so nothing else can ever turn into HTML. */
export function rich(s) {
  return esc(s).replace(/&lt;(\/?)(strong|em|code|b|i|br)\s*\/?&gt;/g, '<$1$2>');
}

export const fmt = (n, d = 1) => Number.isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';

/* Inputs per calculator: [key, label, unit, step] or a select with options. */
export const CALC_FIELDS = {
  var: [['portfolio', '保有額', '億円'], ['vol', '日次ボラティリティ', '%', 0.1], ['days', '保有期間', '日'],
        ['z', '信頼水準', '', 0, CONFIDENCE.map(c => [c.z, c.label])]],
  el: [['pd', 'PD（デフォルト率）', '%', 0.1], ['ead', 'EAD', '億円'], ['lgd', 'LGD', '%']],
  lcr: [['l1', 'レベル1資産', '億円'], ['l2a', 'レベル2A資産', '億円'], ['outflows', '30日の流出', '億円'], ['inflows', '30日の流入', '億円']],
  basel: [['cet1', 'CET1', '億円'], ['at1', 'AT1', '億円'], ['tier2', 'Tier 2', '億円'], ['creditRwa', '信用 RWA', '億円'], ['marketOpRwa', '市場・オペ RWA', '億円']],
  raroc: [['revA', 'A 収益', '億円'], ['revB', 'B 収益', '億円'], ['riskA', 'A リスクコスト', '億円'], ['riskB', 'B リスクコスト', '億円'], ['capA', 'A 経済資本', '億円'], ['capB', 'B 経済資本', '億円']],
  kvcache: [['layers', '層の数', ''], ['hidden', '隠れ次元', ''], ['context', 'コンテキスト長', 'tokens'],
            ['bytes', '1値のバイト数', '', 0, [[2, 'FP16 (2)'], [1, 'INT8 (1)'], [0.5, 'INT4 (0.5)']]]],
};

/* The result lines for a calculator: [{label, value, tone?, share?}] (share 0–1 draws a meter). */
export function calcLines(type, r) {
  switch (type) {
    case 'var': return [{ label: `σ × √${r.days}日 × 保有額`, value: `${fmt(r.sigma)} 億円` }, { label: 'VaR', value: `${fmt(r.var)} 億円`, main: true }];
    case 'el': return [{ label: '回収見込み', value: `${fmt(r.recovery, 2)} 億円` }, { label: '期待損失 EL', value: `${fmt(r.el, 2)} 億円`, main: true }];
    case 'lcr': return [{ label: 'HQLA', value: `${fmt(r.hqla)} 億円` }, { label: '純流出', value: `${fmt(r.net)} 億円` },
      { label: 'LCR（100% 以上が必要）', value: `${fmt(r.lcr)}%`, tone: r.ok ? 'ok' : 'bad', main: true, share: Math.min(r.lcr / 200, 1) }];
    case 'basel': return [
      { label: `CET1（最低 ${BASEL_MIN.cet1}%）`, value: `${fmt(r.cet1, 2)}%`, tone: r.cet1 >= BASEL_MIN.cet1 ? 'ok' : 'bad' },
      { label: `Tier 1（最低 ${BASEL_MIN.tier1}%）`, value: `${fmt(r.tier1, 2)}%`, tone: r.tier1 >= BASEL_MIN.tier1 ? 'ok' : 'bad' },
      { label: `総自己資本（最低 ${BASEL_MIN.total}%）`, value: `${fmt(r.total, 2)}%`, tone: r.total >= BASEL_MIN.total ? 'ok' : 'bad', main: true }];
    case 'raroc': return [{ label: 'A の RAROC', value: `${fmt(r.a.raroc)}%`, tone: r.winner === 'a' ? 'ok' : '' },
      { label: 'B の RAROC', value: `${fmt(r.b.raroc)}%`, tone: r.winner === 'b' ? 'ok' : '' },
      { label: '効率がよい部門', value: r.winner ? r.winner.toUpperCase() : '同じ', main: true }];
    case 'kvcache': return [{ label: 'KV キャッシュ', value: `${fmt(r.gb)} GB`, main: true },
      ...GPU_GB.map(g => ({ label: g.label, value: r.gb <= g.gb ? '収まる' : '収まらない', tone: r.gb <= g.gb ? 'ok' : 'bad', share: Math.min(r.gb / g.gb, 1) }))];
    default: return [];
  }
}

/* Dictionary test: up to 12 questions from the filtered words; each shows a definition and 4 terms. */
export function buildVocabQuiz(words, all, { rand = Math.random, max = 12 } = {}) {
  const pool = all.length >= 4 ? all : words;
  return shuffle(words, rand).slice(0, max).map(w => {
    const others = shuffle(pool.filter(x => x.term !== w.term), rand).slice(0, 3);
    const opts = shuffle([w, ...others], rand);
    return { def: w.def, full: w.full, opts: opts.map(o => o.term), ans: opts.indexOf(w) };
  });
}

export function filterVocab(vocab, { q = '', cat = '' } = {}) {
  const s = q.trim().toLowerCase();
  return vocab.filter(v => (!cat || v.cat === cat) &&
    (!s || [v.term, v.full, v.def].some(x => x && x.toLowerCase().includes(s))));
}

export function syncLabel(st) {
  if (st.state === 'relogin') return { text: '再ログインが必要', warn: true };
  if (st.state === 'sending') return { text: '送信中…' };
  if (st.state === 'pending') return { text: `未送信 ${st.pending} 件`, warn: true };
  return { text: '✓ 同期済み' };
}
