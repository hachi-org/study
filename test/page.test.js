import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const ui = fs.readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');

test('the page has the CSP from the spec and loads no outside script', () => {
  assert.match(html, /default-src 'none'; script-src 'self';/);
  assert.match(html, /connect-src https:\/\/hachi-core-685554938840\.asia-northeast1\.run\.app;/);
  assert.doesNotMatch(html, /<script(?![^>]*src="src\/ui\.js)/);
  assert.doesNotMatch(html, /\son[a-z]+=/i);
});

test('the screen code never uses inline handlers or raw innerHTML', () => {
  assert.doesNotMatch(ui, /\son[a-z]+=["']/i);
  assert.equal((ui.match(/innerHTML/g) || []).length, 1);      // the one in h(), fed by rich()
  assert.match(ui, /el\.innerHTML = rich\(v\)/);
  assert.match(ui, /rel: 'noopener noreferrer'/);
});
