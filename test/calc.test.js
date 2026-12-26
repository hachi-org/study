import test from 'node:test';
import assert from 'node:assert/strict';
import { varCalc, elCalc, lcrCalc, baselCalc, rarocCalc, kvCalc, CALCS, DEFAULTS } from '../src/calc.js';

test('10. VaR with the defaults is 110.3 億円 (1000 x 1.5% x sqrt(10) x 2.326)', () => {
  assert.equal(varCalc().var.toFixed(1), '110.3');
  assert.equal(varCalc({ ...DEFAULTS.var, z: 1.645 }).var.toFixed(1), '78.0');
});

test('10. the other calculators give the old results for their defaults', () => {
  assert.equal(elCalc().el.toFixed(3), '0.900');
  assert.equal(lcrCalc().lcr.toFixed(1), '117.0');
  assert.equal(lcrCalc().ok, true);
  const b = baselCalc();
  assert.equal(b.total.toFixed(2), '10.83');
  assert.equal(b.cet1.toFixed(2), '6.67');
  assert.equal(b.ok, true);
  const r = rarocCalc();
  assert.equal(r.a.raroc, 180); assert.equal(r.b.raroc, 100); assert.equal(r.winner, 'a');
  assert.equal(kvCalc().gb.toFixed(2), '62.50');
  assert.equal(Object.keys(CALCS).length, 7);
});

test('10. empty inputs fall back like the old screens', () => {
  assert.equal(varCalc({}).var.toFixed(1), '110.3');
  assert.equal(lcrCalc({ l1: 0, l2a: 0, outflows: 0, inflows: 0 }).net, 1);
});
