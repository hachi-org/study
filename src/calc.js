/* src/calc.js — the seven slide calculators, numbers only (drawing lives in the screen code).
   Ported from hachi-public quiz/app.js (dVaR, dEL, dLCR, dBasel, dRAROC, dKV, dSW30); the
   fallbacks for empty or zero inputs are the same as there. */

const num = (x, d) => +x || d;

export const CONFIDENCE = [{ label: '95%', z: 1.645 }, { label: '99%', z: 2.326 }, { label: '99.9%', z: 3.090 }];

export const DEFAULTS = {
  var:     { portfolio: 1000, vol: 1.5, days: 10, z: 2.326 },
  el:      { pd: 2, ead: 100, lgd: 45 },
  lcr:     { l1: 500, l2a: 100, outflows: 600, inflows: 100 },
  basel:   { cet1: 400, at1: 100, tier2: 150, creditRwa: 5000, marketOpRwa: 1000 },
  raroc:   { revA: 100, riskA: 10, capA: 50, revB: 100, riskB: 50, capB: 50 },
  kvcache: { layers: 32, hidden: 4096, context: 128000, bytes: 2 },
};

/* VaR: portfolio in 億円, daily volatility in %, holding period in days, z for the confidence. */
export function varCalc(i = DEFAULTS.var) {
  const P = num(i.portfolio, 1000), V = num(i.vol, 1.5) / 100, D = num(i.days, 10), z = num(i.z, 2.326);
  const sigma = V * Math.sqrt(D) * P;
  return { sigma, var: z * sigma, days: D, z };
}

/* Expected loss: PD and LGD in %, EAD in 億円. */
export function elCalc(i = DEFAULTS.el) {
  const pd = num(i.pd / 100, 0.02), ead = num(i.ead, 100), lgd = num(i.lgd / 100, 0.45);
  const el = pd * ead * lgd;
  return { pd, ead, lgd, el, recovery: Math.max(ead - el, 0) };
}

/* Liquidity coverage ratio: Level 2A counts at 85 %. */
export function lcrCalc(i = DEFAULTS.lcr) {
  const l1 = num(i.l1, 0), l2a = num(i.l2a, 0), out = num(i.outflows, 1), inf = num(i.inflows, 0);
  const hqla = l1 + l2a * 0.85, net = Math.max(out - inf, 0.001), lcr = hqla / net * 100;
  return { l1, l2aWeighted: l2a * 0.85, hqla, net, lcr, ok: lcr >= 100 };
}

/* Basel III ratios against the minimums 4.5 % / 6 % / 8 %. */
export const BASEL_MIN = { cet1: 4.5, tier1: 6.0, total: 8.0 };
export function baselCalc(i = DEFAULTS.basel) {
  const c1 = num(i.cet1, 0), a1 = num(i.at1, 0), t2 = num(i.tier2, 0), cr = num(i.creditRwa, 1), mo = num(i.marketOpRwa, 0);
  const rwa = cr + mo || 1;
  const cet1 = c1 / rwa * 100, tier1 = (c1 + a1) / rwa * 100, total = (c1 + a1 + t2) / rwa * 100;
  return { rwa, cet1, tier1, total, ok: total >= BASEL_MIN.total && cet1 >= BASEL_MIN.cet1 };
}

/* RAROC for two departments: (revenue - risk cost) / economic capital. */
export function rarocCalc(i = DEFAULTS.raroc) {
  const dept = (rev, risk, cap) => {
    const r = num(rev, 0), x = num(risk, 0), c = Math.max(+cap, 1);
    return { revenue: r, risk: x, adjusted: r - x, raroc: (r - x) / c * 100 };
  };
  const a = dept(i.revA, i.riskA, i.capA), b = dept(i.revB, i.riskB, i.capB);
  return { a, b, winner: a.raroc > b.raroc ? 'a' : b.raroc > a.raroc ? 'b' : null };
}

/* KV cache size: 2 × layers × hidden × context × bytes, in GiB. */
export const GPU_GB = [{ label: 'A100 80GB', gb: 80 }, { label: 'H100 80GB', gb: 80 }, { label: 'RTX 4090 24GB', gb: 24 }];
export function kvCalc(i = DEFAULTS.kvcache) {
  const L = num(i.layers, 32), H = num(i.hidden, 4096), C = num(i.context, 128000), B = num(i.bytes, 2);
  return { layers: L, hidden: H, context: C, bytes: B, gb: 2 * L * H * C * B / 1073741824 };
}

/* Software 3.0: a fixed comparison, no inputs. */
export const SW30 = {
  labels: ['Software 1.0 (Explicit Code)', 'Software 2.0 (Neural Nets)', 'Software 3.0 (LLMs/Prompts)'],
  series: [
    { label: 'Adaptability', data: [2, 7, 9.5] },
    { label: 'Interpretability', data: [9.5, 5, 3] },
    { label: 'Dev Speed', data: [3, 6, 9] },
  ],
};

export const CALCS = { var: varCalc, el: elCalc, lcr: lcrCalc, basel: baselCalc, raroc: rarocCalc, kvcache: kvCalc, sw30: () => SW30 };
