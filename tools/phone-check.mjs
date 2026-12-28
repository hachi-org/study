// Phone check: opens the real app at 390×844 against a fake hachi-core and screenshots every screen.
// Nothing reaches the network. Needs Chrome and playwright-core (not a dependency of the app):
//   npm i --no-save playwright-core && node tools/phone-check.mjs
// Output: tools/out/NN-name.png (the screen), NN-name-bottom.png (scrolled to the end) and tools/out/report.md.
// Each screen is checked: no console errors, no sideways scroll, nothing wider than the screen,
// and when the fixed bottom bar is shown the last thing on the page ends above it.
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'tools', 'out');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const API = 'https://hachi-core-685554938840.asia-northeast1.run.app';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };

// a token with a readable payload; the fake server accepts it, the real one never sees it
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT = `${b64({ alg: 'none' })}.${b64({ sub: 'tester', name: 'Test User', role: 'admin', exp: 4102444800 })}.x`;
const DAY = 864e5, now = Date.now();
const PROGRESS = {   // some cards learned and due, two scores, one hidden topic
  srs: {
    'Capital Markets': { ease: 2.5, interval: 6, reps: 2, lapses: 0, due: now - DAY, t: now - 7 * DAY },
    'Basel III': { ease: 2.36, interval: 1, reps: 1, lapses: 0, due: now + DAY, t: now - DAY },
  },
  scores: { finance: { best: 12, last: 11, total: 15, t: now - 2 * DAY }, llm: { best: 8, last: 8, total: 10, t: now - DAY } },
  hidden: ['algo-trading'],
};

const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
    const idx = path.join(p, 'index.html');
    if (fs.existsSync(idx)) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(fs.readFileSync(idx)); }
    res.writeHead(404); return res.end();
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  res.end(fs.readFileSync(p));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const rows = [];
let n = 0;

async function open({ signedIn = true } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });
  if (signedIn) await ctx.addInitScript(t => { if (!localStorage.getItem('study.jwt')) localStorage.setItem('study.jwt', t); }, JWT);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const r = route.request(), u = new URL(r.url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body),
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,DELETE' } });
    if (r.method() === 'OPTIONS') return json({});
    if (u.origin !== API) return route.abort();
    if (r.headers().authorization !== `Bearer ${JWT}`) return json({ error: 'Login required' }, 401);
    if (u.pathname === '/auth/verify') return json({ ok: true, user: { sub: 'tester', name: 'Test User', role: 'admin' } });
    if (u.pathname === '/api/quiz/progress') return json(r.method() === 'GET' ? PROGRESS : { ok: true });
    return json({}, 404);
  });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') page.errors.push(m.text()); });
  page.on('dialog', d => d.accept());
  await page.goto(base);
  await page.waitForSelector(signedIn ? 'header.top' : '.login');
  await page.waitForTimeout(300);
  return page;
}

async function shot(page, name) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
  const file = `${String(++n).padStart(2, '0')}-${name}`;
  await page.screenshot({ path: path.join(out, `${file}.png`) });
  const m = await page.evaluate(async () => {
    const W = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll('main *, header *, .bar *, .sheet *')]
      .filter(el => { const r = el.getBoundingClientRect(); return r.width && (r.right > W + 1 || r.left < -1) && !el.closest('.tablewrap'); })
      .map(el => el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).split(' ')[0] : '')).slice(0, 3);
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise(r => setTimeout(r, 150));
    const bar = document.querySelector('.bar'), main = document.querySelector('main');
    let hidden = 0;
    if (bar && main && !document.querySelector('.sheet')) {
      const last = [...main.querySelectorAll('*')].filter(el => el.getBoundingClientRect().height).pop();
      if (last) hidden = Math.max(0, Math.round(last.getBoundingClientRect().bottom - bar.getBoundingClientRect().top));
    }
    return { sideways: document.documentElement.scrollWidth > W, wide, hidden, tall: document.documentElement.scrollHeight > innerHeight };
  });
  if (m.tall) await page.screenshot({ path: path.join(out, `${file}-bottom.png`) });
  const problems = [...page.errors.splice(0)];
  if (m.sideways) problems.push('page scrolls sideways');
  if (m.wide.length) problems.push('wider than the screen: ' + m.wide.join(', '));
  if (m.hidden) problems.push(`last item ends ${m.hidden}px under the bottom bar`);
  rows.push({ file, name, ok: !problems.length, problems, bottom: m.tall });
}

const tap = (page, text) => page.getByRole('button', { name: text, exact: true }).first().click();
const tab = (page, text) => page.getByRole('tab', { name: text, exact: true }).click();

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

let p = await open({ signedIn: false });
await shot(p, 'sign-in');
await p.context().close();

p = await open();
await shot(p, 'quiz-topics');
await tap(p, '非表示のテーマ 1 件を表示');
await shot(p, 'quiz-topics-with-hidden');
await p.locator('button.topic').first().click();
await shot(p, 'slide-table');
await tap(p, '次へ');
await shot(p, 'slide-calculator');
await tap(p, 'スライドを飛ばしてクイズへ');
await shot(p, 'question');
await tap(p, 'ヒントを見る').catch(() => {});
await p.locator('button.opt').nth(1).click();
await shot(p, 'question-answered');
for (let i = 1; i < 15; i++) { await tap(p, '次の問題'); await p.locator('button.opt').first().click(); }
await tap(p, '結果を見る');
await shot(p, 'quiz-result');
await tap(p, 'テーマ一覧');
await p.locator('button.topic').nth(1).click();
await shot(p, 'slide-compare-bars');
await p.locator('.tablewrap').first().evaluate(el => { el.scrollLeft = el.scrollWidth; });
await shot(p, 'slide-table-scrolled');

await tab(p, '単語帳');
await shot(p, 'cards-decks');
await p.locator('button.topic').first().click();
await shot(p, 'card-front');
await tap(p, 'めくる');
await shot(p, 'card-back-grades');
await tab(p, '単語帳');
await tap(p, 'デッキ一覧へ');
await tap(p, '意味 → 用語');
await p.locator('button.topic').nth(1).click();
await shot(p, 'card-front-reverse');

await tab(p, '辞書');
await shot(p, 'dictionary');
await p.getByRole('searchbox').fill('risk');
await shot(p, 'dictionary-search');
await p.getByRole('searchbox').fill('');
await p.locator('.chips .chip').nth(1).click();
await tap(p, 'この絞り込みで4択テスト');
await p.locator('button.opt').first().click();
await shot(p, 'word-test-answered');

await p.getByRole('button', { name: 'データ管理' }).click();
await shot(p, 'data-sheet');
await p.context().close();

await browser.close();
server.close();

const pass = rows.filter(r => r.ok).length;
fs.writeFileSync(path.join(out, 'report.md'), [
  `# Phone check (390×844): ${pass} / ${rows.length} screens pass`, '',
  '| # | Screen | Result | Pictures |', '|---|---|---|---|',
  ...rows.map(r => `| ${r.file.slice(0, 2)} | ${r.name} | ${r.ok ? 'pass' : 'FAIL: ' + r.problems.join('; ')} | ${r.file}.png${r.bottom ? `, ${r.file}-bottom.png` : ''} |`),
  '',
].join('\n'));
console.log(`${pass} / ${rows.length} screens pass`);
for (const r of rows.filter(r => !r.ok)) console.log(`FAIL ${r.file}: ${r.problems.join('; ')}`);
process.exit(pass === rows.length ? 0 : 1);
