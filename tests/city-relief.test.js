import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CITY, CENTRE_STYLES } from '../src/world/city.js';
import { buildRelief, cityRelief, lotRelief } from '../src/world/city-relief.js';
import { planLot, cityLot } from '../src/world/city-buildings.js';
import { oddOutline } from '../src/world/city-rooftops.js';
import { CitydriverWorld, CityChunk } from '../src/world/citydriver-world.js';
import { roofAt } from '../src/collision.js';
import { cityPlaces } from '../src/city-exploration.js';
import { TALL_PLACES } from '../src/world/city-places.js';
import { PAVEMENT_LEVEL } from '../src/world/city-route.js';
import { insidePolygon, distanceToPolyline, signedArea } from '../src/mapgen/polygon-util.js';

const relief = cityRelief(), origin = { east: 0, start: 0 };
const plans = CITY.lots.map((_, index) => planLot(origin, cityLot(index))), buildings = plans.filter(plan => plan.kind === 'building');
const outer = buildings.filter(b => !CENTRE_STYLES.includes(b.district)), wallTop = b => (b.type === 'warehouse' ? 4.8 : b.domestic ? 3.6 : 5.4) + b.setbackFloors * 3.6;
const share = (list, test) => list.filter(test).length / list.length;
const deviation = list => { const mean = list.reduce((sum, v) => sum + v, 0) / list.length; return Math.sqrt(list.reduce((sum, v) => sum + (v - mean) ** 2, 0) / list.length); };

test('the relief is the same however often it is worked out, and the same lot is planned the same way', () => {
  const again = buildRelief(), facts = lot => [lot.floors, lot.usual, lot.base, lot.odd, lot.low, lot.tile, lot.deck, lot.trim, lot.planted, lot.rank, lot.corner].join();
  relief.lots.forEach((lot, i) => assert.equal(facts(lot), facts(again.lots[i])));
  for (let i = 0; i < plans.length; i += 97) { const plan = planLot(origin, cityLot(i)); for (const key of ['kind', 'floors', 'type', 'roofType', 'roof', 'deck', 'trim']) assert.equal(plan[key], plans[i][key]); }
});

test('every district keeps its own height, some of it low and a little of it tall', () => {
  // (the meters its middle building stands between, and how much of it is over 30 m)
  const middles = { 'Old town': [14, 22], 'Market district': [9, 17], 'Garden quarter': [7, 15], 'Warehouse district': [9, 17], 'Civic quarter': [16, 25] };
  for (const [district, [low, high]] of Object.entries(middles)) {
    const heights = outer.filter(b => b.district === district).map(b => wallTop(b) + (b.floors - b.setbackFloors) * 3.6).sort((a, b) => a - b), middle = heights[heights.length >> 1];
    assert.ok(middle >= low && middle <= high, `${district}: ${middle.toFixed(1)} m in the middle`);
    const tall = share(heights, h => h > 30);
    assert.ok(heights.at(-1) > 27 && tall < .14, `${district}: ${heights.at(-1).toFixed(0)} m at the most, ${(tall * 100).toFixed(1)}% over 30 m`);
  }
});

test('one part of a district stands unlike the next', () => {
  for (const district of ['Old town', 'Market district', 'Civic quarter']) {
    const patches = new Map();
    for (const b of outer) if (b.district === district) { const key = `${Math.floor(b.lot.centre.x / 120)},${Math.floor(b.lot.centre.y / 120)}`; if (!patches.has(key)) patches.set(key, []); patches.get(key).push(b.floors * 3.6); }
    const means = [...patches.values()].filter(list => list.length >= 5).map(list => list.reduce((sum, v) => sum + v, 0) / list.length);
    if (means.length > 8) assert.ok(deviation(means) > 1.5, `${district}: ${deviation(means).toFixed(2)} m between its patches`);
  }
});

test('an estate is one height under one tile, and there are many', () => {
  const runs = new Set(relief.lots.map(lot => lot.run).filter(run => run.estate && run.lots.length > 2 && run.lots[0].floors !== null));
  assert.ok(runs.size > 60, `${runs.size} estates`);
  for (const run of runs) {
    assert.ok(run.lots.every(lot => lot.usual === run.lots[0].usual), 'an estate of more than one height');
    assert.ok(run.lots.every(lot => lot.tile === run.lots[0].tile || lot.district !== run.lots[0].district), 'an estate of more than one tile');
  }
});

test('neighbors in a row differ by no more than two floors but for the odd one out, which stands in over a base', () => {
  const blocks = new Map();
  for (const lot of relief.lots) { if (!blocks.has(lot.block)) blocks.set(lot.block, []); blocks.get(lot.block).push(lot); }
  for (const list of blocks.values()) list.forEach((lot, slot) => {
    const next = list[(slot + 1) % list.length];
    if (next === lot || lot.usual === null || next.usual === null || lot.place || next.place || Math.hypot(lot.x - next.x, lot.y - next.y) >= 44) return;
    assert.ok(Math.abs(lot.usual - next.usual) <= 2, `${lot.usual} floors beside ${next.usual} at ${lot.x.toFixed(0)},${lot.y.toFixed(0)}`);
  });
});

test('the odd buildings out stand clear of their neighbors, inside their own walls, and gather', () => {
  const odd = outer.filter(b => b.roofType === 'odd');
  assert.ok(odd.length > 45 && odd.length < 190, `${odd.length} odd buildings`);
  for (const b of odd) {
    const at = `${b.district} ${b.lot.centre.x.toFixed(0)},${b.lot.centre.y.toFixed(0)}`;
    assert.ok(b.floors <= 13 && b.floors >= b.relief.usual + 2, `${b.floors} floors over ${b.relief.usual} at ${at}`);
    if (b.setbackFloors === b.floors) { assert.ok(b.side > 1.5, `straight up beside its neighbors at ${at}`); continue; }
    assert.ok(b.over.length === 4 && signedArea(b.over) > 0, at);
    const ring = [...b.footprint, b.footprint[0]];
    for (const p of b.over) assert.ok(insidePolygon(p, b.footprint) && distanceToPolyline(p, ring) > .5, `its upper part reaches its walls at ${at}`);
    // Clear of the party walls, so there is room for its windows
    b.footprint.forEach((p, i) => { if (!b.street[i]) for (const q of b.over) assert.ok(distanceToPolyline(q, [p, b.footprint[(i + 1) % b.footprint.length]]) > (b.side > 1.5 ? .7 : 1.5), `against a party wall at ${at}`); });
  }
  // (some stand near another and some far from any: at one spacing they are a fence)
  const nearest = odd.map(b => Math.min(...odd.filter(o => o !== b).map(o => Math.hypot(o.lot.centre.x - b.lot.centre.x, o.lot.centre.y - b.lot.centre.y)))).sort((a, b) => a - b);
  assert.ok(nearest[Math.floor(nearest.length * .9)] > nearest[Math.floor(nearest.length * .1)] * 1.6, 'evenly spaced');
});

test('an odd building out is as high close to as from afar, and as the roof someone lands on', () => {
  const world = new CitydriverWorld(new THREE.Scene()), points = new THREE.Vector3();
  // (the highest face over a point, of what is drawn as faces)
  const highest = (chunk, x, z) => {
    let top = -Infinity;
    chunk.group.traverse(mesh => {
      if (!mesh.isMesh || mesh.isInstancedMesh || !mesh.geometry.attributes.position) return;
      const { position } = mesh.geometry.attributes, { index } = mesh.geometry, count = index?.count ?? position.count, at = i => points.fromBufferAttribute(position, index ? index.getX(i) : i).toArray();
      for (let i = 0; i < count; i += 3) {
        const [a, b, c] = [at(i), at(i + 1), at(i + 2)], area = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
        if (Math.abs(area) < 1e-6) continue;
        const v = ((x - a[0]) * (c[2] - a[2]) - (z - a[2]) * (c[0] - a[0])) / area, w = ((b[0] - a[0]) * (z - a[2]) - (b[2] - a[2]) * (x - a[0])) / area;
        if (v >= 0 && w >= 0 && v + w <= 1) top = Math.max(top, a[1] + v * (b[1] - a[1]) + w * (c[1] - a[1]));
      }
    });
    return top;
  };
  try {
    const odd = outer.filter(b => b.roofType === 'odd' && b.setbackFloors < b.floors);
    for (let k = 0; k < odd.length; k += Math.ceil(odd.length / 7)) {
      const b = odd[k], ix = Math.floor(b.lot.centre.x / CITY.cell), iz = Math.floor(b.lot.centre.y / CITY.cell), near = new CityChunk(world, ix, iz), far = new CityChunk(world, ix, iz, true);
      near.collisionBounds ??= { minX: -Infinity, maxX: Infinity, minZ: -Infinity, maxZ: Infinity };
      const middle = b.over.reduce((sum, p) => ({ x: sum.x + p.x / 4, y: sum.y + p.y / 4 }), { x: 0, y: 0 });
      // (near its middle and out toward its corners, off the lines its faces meet on)
      for (const [share, aside] of [[.05, .02], [.5, .11], [-.52, .13], [.1, .78]]) {
        const [p, q] = b.over, x = middle.x + (p.x - middle.x) * share + (q.x - middle.x) * aside, z = -(middle.y + (p.y - middle.y) * share + (q.y - middle.y) * aside), stands = roofAt([near], { x, z }, Infinity), 
          // (or a finger's breadth to one side, where the point falls on an edge of what is drawn)
          drawn = (chunk, height) => { let best = -Infinity; for (const [dx, dz] of [[0, 0], [.03, 0], [-.03, 0], [0, .03], [0, -.03]]) { const h = highest(chunk, x - chunk.east + dx, z + chunk.start + dz); if (Math.abs(h - height) < Math.abs(best - height)) best = h; if (Math.abs(best - height) < .5) break; } return best; },
          close = drawn(near, stands), afar = drawn(far, close), at = `${b.district} ${b.lot.index}`;
        assert.ok(stands > PAVEMENT_LEVEL + (b.floors + 1) * 3.6 - .5, `${at}: only ${stands.toFixed(1)} m to stand on`);
        assert.ok(Math.abs(stands - close) < .5 || close - stands < 3 && close > stands, `${at}: drawn to ${close.toFixed(2)} m, stood on at ${stands.toFixed(2)}`);
        assert.ok(Math.abs(afar - close) < .8 || close > afar && close - afar < 3, `${at}: ${close.toFixed(2)} m close to and ${afar.toFixed(2)} from afar`);
      }
      near.dispose(); far.dispose();
    }
  } finally { world.dispose(); }
});

test('the streets round a tall landmark stay lower than it, with no odd building by it', () => {
  const tall = cityPlaces().filter(place => TALL_PLACES[place.type]);
  for (const b of outer) for (const place of tall) {
    const d = Math.hypot(place.u - b.lot.centre.x, place.s - b.lot.centre.y);
    if (d < 85) assert.notEqual(b.roofType, 'odd', `an odd building ${d.toFixed(0)} m from the ${place.type}`);
    if (d < 55 && !b.court.length) assert.ok(b.floors <= 10, `${b.floors} floors by the ${place.type}`);
  }
});

test('the city climbs to the middle of town', () => {
  for (const district of ['Old town', 'Market district', 'Civic quarter', 'Warehouse district']) {
    const floors = test => { const list = outer.filter(b => b.district === district && test(b.relief.town)).map(b => b.relief.usual); return list.length > 25 ? list.reduce((sum, v) => sum + v, 0) / list.length : null; };
    const near = floors(d => d < 70), far = floors(d => d > 160);
    if (near !== null && far !== null) assert.ok(near > far + .2, `${district}: ${near.toFixed(1)} floors by the middle of town, ${far.toFixed(1)} away from it`);
  }
});

test('each district has roofs of its own colors, dealt by the block', () => {
  const tiles = new Map();
  for (const lot of relief.lots) { if (!tiles.has(lot.district)) tiles.set(lot.district, new Set()); tiles.get(lot.district).add(lot.tile); }
  const names = [...tiles.keys()].filter(name => !CENTRE_STYLES.includes(name));
  names.forEach((a, i) => { for (const b of names.slice(i + 1)) assert.ok(![...tiles.get(a)].some(tile => tiles.get(b).has(tile)), `${a} and ${b} share a tile`); });
  // Next-door lots are far likelier to match than two of the district at random
  let same = 0, pairs = 0;
  const counts = {}, total = {};
  relief.lots.forEach((lot, i) => {
    if (lot.usual === null) return;
    (counts[lot.district] ??= {})[lot.tile] = (counts[lot.district][lot.tile] ?? 0) + 1; total[lot.district] = (total[lot.district] ?? 0) + 1;
    const next = relief.lots[i + 1];
    if (next?.block === lot.block && next.district === lot.district) { pairs++; same += lot.tile === next.tile; }
  });
  const chance = Object.keys(counts).reduce((sum, name) => sum + Object.values(counts[name]).reduce((s, n) => s + (n / total[name]) ** 2, 0) * total[name], 0) / Object.values(total).reduce((s, n) => s + n, 0);
  assert.ok(same / pairs > chance * 1.7, `neighbors match ${(same / pairs * 100).toFixed(0)}% of the time, ${(chance * 100).toFixed(0)}% by chance`);
  for (const b of buildings) assert.ok(/^#[0-9a-f]{6}$/.test(b.roof) && /^#[0-9a-f]{6}$/.test(b.deck) && /^#[0-9a-f]{6}$/.test(b.trim));
});

test('a lot outside the city still gets a building', () => {
  const lot = cityLot(relief.lots.find(lot => lot.usual !== null && plans[lot.index].kind === 'building').index), plan = planLot(origin, { ...lot, index: undefined });
  assert.equal(plan.kind, 'building');
  assert.ok(plan.floors >= 1 && plan.relief === null);
  assert.equal(lotRelief(lot.index).index, lot.index);
  assert.equal(oddOutline({ footprint: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }], street: [true, false, false, false], area: 36, free: false, seed: 1 }), null);
});
