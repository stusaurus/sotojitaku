import assert from 'node:assert/strict';
import test from 'node:test';
import { readData, supplyCoverage } from '../scripts/report_camp_supply.mjs';
const catalog = readData('products');
const equipment = readData('equipment');
const inputs = [equipment, readData('questions'), readData('recipes')];

test('supply cells follow planner quantities, unique families, and exact evidence expiry', () => {
  const mat = {...catalog.products.find(p => p.category === 'mat'), price:4000, referencePrice:5000};
  const stamp = Date.parse(mat.verifiedAt);
  const row = r => r.rows.find(c => c.category === 'mat' && c.adults === 2 &&
    c.children === 0 && c.stay === 'one_night' && c.transport === 'car');
  const r = supplyCoverage({products:[mat, {...mat}]}, ...inputs, stamp);
  assert.equal(r.summary.length, equipment.categories.length);
  assert.equal(row(r).families, 1);
  assert.equal(row(r).quantity, 2);
  assert.deepEqual(row(r).price, [0,1,0,0,0]);
  assert.equal(row(supplyCoverage({products:[mat]}, ...inputs, stamp + 7 * 86400000)).families, 0);
  assert.ok(r.rows.every(c => c.adults+c.children <= 4));
  assert.ok(!r.rows.some(c => c.category === 'mat' && c.stay === 'daytrip'));
});
