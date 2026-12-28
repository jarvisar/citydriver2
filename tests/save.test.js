import test from 'node:test';
import assert from 'node:assert/strict';
import { Save } from '../src/save.js';
import { TaxiFleet, FLEET_KEY } from '../src/taxi-fleet.js';
import { TaxiCareer, CAREER_KEY } from '../src/taxi-career.js';
import { DemolitionRecords, SCORES_KEY } from '../src/demolition-run.js';
import { JumpBook } from '../src/jump-book.js';

const JUMPS_KEY = 'citydriver-jumps';
function disk(start = {}) {
  const kept = new Map(Object.entries(start)); let writes = 0;
  return { getItem: key => kept.get(key) ?? null, setItem(key, value) { if (this.full) throw Error('Quota'); writes++; kept.set(key, String(value)); }, full: false, get writes() { return writes; }, read: key => JSON.parse(kept.get(key) ?? 'null') };
}
// Saves as real builds of the game wrote them
const V1 = JSON.stringify({ version: 1, balance: 4200, owned: ['taxi', 'taxiGT'], selected: 'taxiGT', livery: 'cream' });
const V2 = JSON.stringify({ version: 2, balance: 50000, owned: ['taxi', 'coast', 'exotic', 'taxiGT'], selected: 'taxiGT', livery: 'signal', tried: ['plane'], goal: 'plane', paint: '#b8232f', konami: true });
const CAREER = JSON.stringify({ version: 1, shifts: 4, fares: 30, riders: 44, groups: 6, earnings: 7000, tips: 320, goals: 5, goalCash: 900, records: { fares: 9, combo: 6, streak: 4, tips: 120, shift: 380 } });
const SCORES = JSON.stringify({ version: 1, runs: 3, lifetime: 900000, scores: [{ score: 618160, smashed: 80, wrecked: 9, chain: 24, date: '2026-12-01' }] });
const JUMPS = JSON.stringify({ longest: 74, air: 2.1, turns: 1, jumps: 40 });
// Each save, and one change to it
const SAVES = [
  [FLEET_KEY, V2, 3, storage => new TaxiFleet(storage), fleet => fleet.credit(100)],
  [CAREER_KEY, CAREER, 2, storage => new TaxiCareer(storage), career => career.earn(100)],
  [SCORES_KEY, SCORES, 2, storage => new DemolitionRecords(storage), records => records.record({ score: 900, smashed: 1, wrecked: 0, bestChain: 1 })],
  [JUMPS_KEY, JUMPS, 2, storage => new JumpBook(storage), book => book.land({ distance: 20, air: 1, turns: 0, landing: 'clean' })],
];

test('loading writes nothing for a new player or a save of the present version', () => {
  for (const [key, text, , open] of SAVES) for (const start of [{}, { [key]: text }]) {
    const storage = disk(start); assert.equal(open(storage).saved, true); assert.equal(storage.writes, 0, key);
  }
  const fleet = new TaxiFleet(disk({ [FLEET_KEY]: V2 }));
  assert.equal(fleet.balance, 50000); assert.deepEqual([...fleet.owned], ['taxi', 'coast', 'exotic', 'taxiGT']); assert.equal(fleet.paint, '#b8232f'); assert.equal(fleet.goal, 'plane'); assert.equal(fleet.konami, true); assert.equal(fleet.livery, 'signal');
});

test('a version 1 fleet moves to version 2 once, with the car and the jetpack the player had', () => {
  const storage = disk({ [FLEET_KEY]: V1, 'citydriver-car': 'helicopter', 'citydriver-jetpack-hint': 'shown' }), fleet = new TaxiFleet(storage);
  assert.equal(fleet.balance, 4200); assert.equal(fleet.selected, 'taxiGT'); assert.deepEqual([...fleet.owned].sort(), ['coast', 'helicopter', 'jetpack', 'taxi', 'taxiGT']);
  assert.equal(storage.writes, 1); assert.equal(storage.read(FLEET_KEY).version, 2); assert.equal(storage.getItem(`${FLEET_KEY}-backup`), null);
  new TaxiFleet(storage); assert.equal(storage.writes, 1, 'and is not written again');
  const none = disk({ 'citydriver-car': 'sports' }); assert.ok(new TaxiFleet(none).owned.has('sports')); assert.equal(none.writes, 1, 'nor is a car carried over with no save yet lost');
});

test('a save from a newer build is left as it is, by loading and by playing on', () => {
  for (const [key, text, newer, open, change] of SAVES) {
    const later = JSON.stringify({ ...JSON.parse(text), version: newer }), storage = disk({ [key]: later }), model = open(storage);
    assert.equal(model.saved, false, `${key}: says progress is not saved`);
    change(model); change(model);
    assert.equal(storage.getItem(key), later); assert.equal(storage.writes, 0);
    // (or found while playing: another tab has the newer build)
    const old = disk({ [key]: text }), tab = open(old); old.setItem(key, later); change(tab); change(tab);
    assert.equal(old.getItem(key), later); assert.equal(tab.saved, false);
  }
  const fleet = new TaxiFleet(disk({ [FLEET_KEY]: JSON.stringify({ ...JSON.parse(V2), version: 3 }) }));
  assert.equal(fleet.credit(500), true); assert.equal(fleet.balance, 500, 'the visit can still be played');
});

test('a save that cannot be read is kept as a backup before anything is written over it', () => {
  for (const [key, text, , open, change] of SAVES) for (const damaged of [text.slice(0, 40), '[]', '7', '""']) {
    const storage = disk({ [key]: damaged }), model = open(storage);
    assert.equal(storage.getItem(key), damaged, 'not by loading'); assert.equal(storage.writes, 0);
    change(model); assert.equal(model.saved, true);
    assert.equal(storage.getItem(`${key}-backup`), damaged, key); assert.ok(storage.read(key));
    change(model); assert.equal(storage.getItem(`${key}-backup`), damaged);
    // (with no room for the copy, the damaged save itself stays)
    const full = disk({ [key]: damaged }); full.full = true; const stuck = open(full); change(stuck);
    assert.equal(full.getItem(key), damaged); assert.equal(stuck.saved, false);
  }
});

test('a fleet save with an odd balance keeps its cars, and a copy of itself', () => {
  for (const [balance, read] of [[50000.5, 50000], [-1, 0], ['lots', 0], [null, 0]]) {
    const text = JSON.stringify({ ...JSON.parse(V2), balance }), storage = disk({ [FLEET_KEY]: text }), fleet = new TaxiFleet(storage);
    assert.equal(fleet.balance, read); assert.ok(fleet.owned.has('exotic')); assert.equal(storage.writes, 0);
    fleet.credit(100); assert.equal(storage.read(FLEET_KEY).balance, read + 100); assert.ok(storage.read(FLEET_KEY).owned.includes('exotic')); assert.equal(storage.getItem(`${FLEET_KEY}-backup`), text);
  }
});

test('blocked storage plays on in memory, and saving picks up again once it can', () => {
  const none = new Save(null, 'x', 1); assert.equal(none.read(), null); none.write({ a: 1 }); assert.equal(none.kept, false);
  const open = disk({ x: '{"version":1,"a":2}' }), other = new Save(open, 'x', 1); assert.equal(other.read().a, 2); assert.equal(other.read(), null, 'only what is new');
  open.full = true; other.write({ a: 3 }); open.full = false; assert.equal(other.read(), null, 'what is only in memory is not swapped for the save'); other.write({ a: 3 }); assert.equal(open.read('x').a, 3);
});
