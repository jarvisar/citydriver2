import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { loadUnits, setUnits, unitSystem, onUnitsChange, speedNumber, speedUnit, distanceText, rangeText, lengthText, mileageText, scaleBar } from '../src/units.js';

const disk = value => { const kept = new Map(value === undefined ? [] : [['citydriver-units', value]]); return { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) }; };
afterEach(() => loadUnits(null));

test('units are imperial until metric is chosen, and the choice is kept', () => {
  for (const saved of [undefined, 'imperial', 'furlongs', '{"units":"metric"}']) { loadUnits(disk(saved)); assert.equal(unitSystem(), 'imperial', String(saved)); }
  loadUnits({ getItem() { throw Error(); } }); assert.equal(unitSystem(), 'imperial', 'no storage');
  const store = disk(); let told = 0; onUnitsChange(() => told++);
  setUnits('metric', store); assert.equal(unitSystem(), 'metric'); assert.equal(told, 1);
  setUnits('metric', store); setUnits('furlongs', store); setUnits('toString', store); assert.equal(told, 1, 'only a change is news'); assert.equal(unitSystem(), 'metric');
  loadUnits(null); loadUnits(store); assert.equal(unitSystem(), 'metric', 'as it was saved');
});

test('distances ahead go up in steps of feet, then tenths of a mile, or in meters and kilometers', () => {
  assert.deepEqual([0, 12, 45, 100, 230, 304, 305, 800, 1609.344, 3000].map(distanceText), ['0 ft', '40 ft', '150 ft', '350 ft', '750 ft', '0.2 mi', '0.2 mi', '0.5 mi', '1.0 mi', '1.9 mi']);
  assert.deepEqual([500, 1000, 2000, 4000].map(rangeText), ['0.3 mi', '0.6 mi', '1.2 mi', '2.5 mi']);
  assert.deepEqual([44, 90].map(m => lengthText(m)), ['144 ft', '295 ft']); assert.equal(lengthText(90, 10), '300 ft');
  assert.equal(mileageText(0), '0.0 mi'); assert.equal(mileageText(2e6), '1,242.7 mi');
  assert.equal(speedNumber(-20), 45); assert.equal(speedUnit(), 'mph');
  const feet = scaleBar(); assert.equal(feet.text, '300 ft'); assert.ok(Math.abs(feet.meters - 91.44) < 1e-9);
  setUnits('metric', null);
  assert.deepEqual([0, 12, 45, 230, 994, 996, 1240].map(distanceText), ['0 m', '10 m', '50 m', '230 m', '990 m', '1.0 km', '1.2 km']);
  assert.deepEqual([500, 1000, 2000, 4000].map(rangeText), ['500 m', '1 km', '2 km', '4 km']);
  assert.equal(lengthText(44), '44 m'); assert.equal(mileageText(2e6), '2,000.0 km'); assert.equal(speedNumber(20), 72); assert.equal(speedUnit(), 'km/h');
  assert.deepEqual(scaleBar(), { meters: 100, text: '100 m' });
});

test('a distance only ever goes down as the player nears', () => {
  for (const system of ['imperial', 'metric']) {
    setUnits(system, null);
    const size = text => { const [value, unit] = text.split(' '); return Number(value) * { ft: .3048, mi: 1609.344, m: 1, km: 1000 }[unit]; };
    let last = Infinity;
    for (let m = 5000; m >= 0; m -= .7) { const shown = size(distanceText(m)); assert.ok(shown <= last + 1e-9, `${m}: ${distanceText(m)}`); assert.ok(Math.abs(shown - m) < Math.max(8, m * .3)); last = shown; }
  }
});

test('nothing else in the game writes a unit or converts to one', () => {
  const files = dir => readdirSync(dir).flatMap(name => { const path = `${dir}/${name}`; return statSync(path).isDirectory() ? files(path) : /\.js$/.test(name) ? [path] : []; });
  const src = decodeURI(new URL('../src', import.meta.url).pathname).replace(/^\/(?=\w:)/, '');
  for (const path of files(src)) {
    if (path.endsWith('/units.js')) continue;
    const code = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
    assert.doesNotMatch(code, /\} ?(m|km|mi|ft|mph|km\/h|meters|miles|feet)\b(?=[`' ·,.])|\b\d+ (mph|km\/h|km|meters|miles|feet|ft)\b|1609|2\.2369|3\.2808/, path);
  }
});
