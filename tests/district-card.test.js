import test from 'node:test';
import assert from 'node:assert/strict';
import { DistrictCard } from '../src/district-card.js';

const driving = { free: true, moving: true };
const card = () => { const element = { dataset: {} }, card = new DistrictCard(element); return { up: (place, time, balance = 0, state = driving) => { card.update(place, balance, time, state); return element.dataset.show === 'true'; } }; };

test('the district card comes up for a few seconds on driving into a district', () => {
  const { up } = card();
  assert.equal(up('Downtown', 0), true);
  assert.equal(up('Downtown', 3.9), true);
  assert.equal(up('Downtown', 4), false);
  // (a new name has to hold first)
  assert.equal(up('Midtown', 10), false);
  assert.equal(up('Midtown', 11), false);
  assert.equal(up('Midtown', 11.6), true);
  assert.equal(up('Midtown', 16), false);
  // (and one shown in the last half minute is not shown again)
  up('Downtown', 20); assert.equal(up('Downtown', 22), false);
  up('Midtown', 50); assert.equal(up('Midtown', 52), true);
});

test('the district card shows a change of balance, and never outside free drive or behind a menu', () => {
  const { up } = card();
  up('Downtown', 0); assert.equal(up('Downtown', 10), false);
  assert.equal(up('Downtown', 11, 250), true);
  assert.equal(up('Downtown', 12, 250, { free: true, moving: false }), false);
  assert.equal(up('Downtown', 13, 250), true);
  assert.equal(up('Downtown', 20, 900, { free: false, moving: true }), false);
  // (back in free drive, it is named again)
  assert.equal(up('Downtown', 21, 900), true);
});
