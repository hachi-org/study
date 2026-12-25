/* Test doubles: localStorage, a fake hachi-core (same merge rules as quiz-progress.js), timers, a clock. */

export function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    keys: () => [...m.keys()],
  };
}

/* set(..., {merge:true}): srs and scores merge card by card, hidden is replaced. */
export function fakeServer({ token = 'jwt-ok', role = 'admin' } = {}) {
  const doc = { srs: {}, scores: {}, hidden: [] };
  const s = { doc, online: true, calls: [], failDelete: false, hold: null };
  s.fetch = async (url, opts = {}) => {
    const method = opts.method || 'GET';
    s.calls.push({ url, method, body: opts.body ? JSON.parse(opts.body) : undefined });
    if (!s.online) throw new TypeError('Failed to fetch');
    if (s.hold) await s.hold;
    const auth = (opts.headers || {}).Authorization;
    const res = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
    if (auth !== `Bearer ${token}`) return res(401, { error: 'Login required' });
    const path = new URL(url).pathname;
    if (path === '/auth/verify') return res(200, { ok: true, user: { sub: 'lucas', role } });
    if (path !== '/api/quiz/progress') return res(404, {});
    if (method === 'GET') return res(200, JSON.parse(JSON.stringify(doc)));
    if (method === 'POST') {
      const b = JSON.parse(opts.body);
      if (b.srs) Object.assign(doc.srs, b.srs);
      if (b.scores) Object.assign(doc.scores, b.scores);
      if (b.hidden) doc.hidden = b.hidden;
      return res(200, { ok: true });
    }
    if (method === 'DELETE') {
      if (s.failDelete) return res(500, { error: 'boom' });
      doc.srs = {}; doc.scores = {}; doc.hidden = [];
      return res(200, { ok: true });
    }
    return res(405, {});
  };
  s.posts = () => s.calls.filter(c => c.method === 'POST');
  return s;
}

export function fakeTimers() {
  let next = 1; const live = new Map();
  return {
    setTimer: (fn) => { const id = next++; live.set(id, fn); return id; },
    clearTimer: id => live.delete(id),
    async run() { const fns = [...live.values()]; live.clear(); for (const fn of fns) await fn(); },
    get count() { return live.size; },
  };
}

export function clock(start = 1_800_000_000_000) {
  let t = start;
  const now = () => t;
  now.tick = (ms = 1) => (t += ms);
  return now;
}
