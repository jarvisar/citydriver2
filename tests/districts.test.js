import test from 'node:test';
import assert from 'node:assert/strict';
import Vector from '../src/mapgen/vector.js';
import { mulberry32 } from '../src/mapgen/random.js';
import { landRaster, planDistricts, settleDistricts } from '../src/mapgen/districts.js';
import { DISTRICT_STYLES, CENTRE_STYLES } from '../src/world/city.js';

// A made-up island, 3200 x 2400 m, with a river up it and avenues across it
// at a slant, laid out without the rest of the generator
const WIDTH = 3200, HEIGHT = 2400, SLANT = .3, [downtown, midtown] = CENTRE_STYLES;
const across = new Vector(Math.cos(SLANT), Math.sin(SLANT)), up = new Vector(-Math.sin(SLANT), Math.cos(SLANT));
const river = y => 700 + 120 * Math.sin(y / 500), onLand = p => Math.abs(p.x) < 1500 && Math.abs(p.y) < 1100 && Math.abs(p.x - river(p.y)) > 45;
const field = { samplePoint: () => ({ getMajor: () => across.clone(), getMinor: () => up.clone() }) };
const avenue = (along, off, away) => [-2200, 2200].map(t => along.clone().multiplyScalar(t).add(off.clone().multiplyScalar(away)));
const avenues = [-1600, -1180, -800, -370, 20, 440, 830, 1240, 1650].flatMap(away => [avenue(across, up, away), avenue(up, across, away * 1.05 + 30)]);
const options = { styles: DISTRICT_STYLES, downtown, midtown, prefer: { 'Warehouse district': { water: -1 }, 'Garden quarter': { downtown: 1 }, 'Old town': { downtown: -1 } },
  shares: { [downtown]: [.085, .125], [midtown]: [.125, .19] } };

function lay(seed, given = options) {
  const random = mulberry32(seed), raster = landRaster(new Vector(-WIDTH / 2, -HEIGHT / 2), new Vector(WIDTH, HEIGHT), 16, onLand);
  const settled = settleDistricts(planDistricts(given, raster, random), raster, { avenues, field, random });
  const { landCells, xOf, yOf, cols, land } = raster, own = new Map(landCells.map(i => [i, settled.districtAt(xOf(i), yOf(i))]));
  return { ...settled, raster, own, share: style => landCells.filter(i => own.get(i) === style).length / landCells.length,
    // the land borders of a style: what is across each
    borders: style => landCells.filter(i => own.get(i) === style).flatMap(i => [i + 1, i - 1, i + cols, i - cols].filter(n => land[n] && own.get(n) !== style).map(n => own.get(n))) };
}
const layouts = Array.from({ length: 24 }, (_, k) => lay(k + 1));

test('every district is there, a fair size, and in one piece on its own bank', () => {
  layouts.forEach(({ own, raster, share, neighbourhoods }, k) => {
    assert.deepEqual(neighbourhoods.map(d => d.style).sort(), [...DISTRICT_STYLES, ...CENTRE_STYLES].sort());
    for (const { style } of neighbourhoods) {
      assert.ok(share(style) > .04 && share(style) < .34, `seed ${k + 1}: ${style} is ${(share(style) * 100).toFixed(0)}% of the land`);
      const cells = raster.landCells.filter(i => own.get(i) === style), seen = new Set(cells.slice(0, 1));
      for (const i of seen) for (const n of [i + 1, i - 1, i + raster.cols, i - raster.cols]) if (own.get(n) === style) seen.add(n);
      assert.equal(seen.size, cells.length, `seed ${k + 1}: ${style} in pieces`);
    }
  });
});

test('borders run along the avenues', () => {
  // (the avenue between two cells: their middles are either side of it)
  const beside = (p, q) => avenues.some(([a, b]) => { const side = o => (b.x - a.x) * (o.y - a.y) - (b.y - a.y) * (o.x - a.x); return side(p) * side(q) <= 0; });
  let border = 0, along = 0;
  for (const { own, raster: { landCells, xOf, yOf, land, cols } } of layouts) for (const i of landCells) for (const n of [i + 1, i + cols]) {
    if (!land[n] || own.get(n) === own.get(i)) continue;
    border++;
    if (beside({ x: xOf(i), y: yOf(i) }, { x: xOf(n), y: yOf(n) })) along++;
  }
  assert.ok(along > border * .8, `${Math.round(along / border * 100)}% of the borders are on avenues`);
});

test('no two cities are the same diagram: downtown is not ringed by Midtown, and sizes and neighbors differ', () => {
  const ringed = layouts.map(({ borders }) => { const round = borders(downtown); return round.filter(style => style === midtown).length / round.length; });
  assert.ok(ringed.every(share => share > .1), `Midtown is ${ringed.map(share => share.toFixed(2)).join(' ')} of what borders downtown`);
  assert.ok(ringed.toSorted((a, b) => a - b)[12] < .7, 'Midtown is a ring round downtown in most cities');
  const neighbors = new Set(layouts.map(({ borders }) => [...new Set(borders(downtown))].sort().join()));
  assert.ok(neighbors.size >= 10, `downtown has the same ${neighbors.size} sets of neighbors in ${layouts.length} cities`);
  for (const style of ['Garden quarter', 'Warehouse district']) {
    const sizes = layouts.map(({ share }) => share(style));
    assert.ok(Math.max(...sizes) > Math.min(...sizes) * 1.4, `${style} is always the same size`);
  }
});

test('the same seed lays out the same districts, and a claimed block is all in one', () => {
  const [a, b] = [lay(7), lay(7)];
  assert.deepEqual([...a.own], [...b.own]);
  assert.deepEqual(a.downtown, b.downtown);
  // (a block across a border: downtown's edge)
  const { landCells, xOf, yOf, cols } = a.raster, edge = landCells.find(i => a.own.get(i) === downtown && a.own.get(i + 1) && a.own.get(i + 1) !== downtown && a.own.get(i + cols)), x = xOf(edge), y = yOf(edge);
  const block = [[-60, -60], [60, -60], [60, 60], [-60, 60]].map(([dx, dy]) => new Vector(x + dx, y + dy));
  assert.equal(a.claim(block, { x, y }), downtown);
  for (let dx = -48; dx <= 48; dx += 16) for (let dy = -48; dy <= 48; dy += 16) assert.equal(a.districtAt(x + dx, y + dy), downtown);
});

test('a city with no center, or no districts at all, is still laid out', () => {
  const plain = lay(3, { styles: ['North', 'South', 'East'] });
  assert.deepEqual([...new Set(plain.own.values())].sort(), ['East', 'North', 'South']);
  assert.equal(plain.downtown, null);
  assert.deepEqual([...new Set(lay(3, {}).own.values())], [null]);
});
