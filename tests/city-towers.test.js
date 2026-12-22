import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CITY, CITY_CELL, cityStyleDistrict } from '../src/world/city.js';
import { PAVEMENT_LEVEL as G } from '../src/world/city-route.js';
import { planLot, cityLot } from '../src/world/city-buildings.js';
import { centreSkyline, centreTopSteps, inCentre } from '../src/world/city-towers.js';
import { through } from '../src/world/city-building-parts.js';
import { circle, rectangle } from '../src/world/city-shapes.js';
import { Surface } from '../src/world/surface.js';
import { CitydriverWorld, CityChunk } from '../src/world/citydriver-world.js';
import { roofUnder, roofAt } from '../src/collision.js';
import { roofSpots } from './roof-spots.js';
import { averagePoint, calcPolygonArea, insidePolygon, interiorPoint } from '../src/mapgen/polygon-util.js';

const FLOOR = 3.6, BASE = 5.4, roofOf = b => BASE + b.floors * FLOOR;
const lots = CITY.lots.map((_, i) => cityLot(i)).filter(lot => inCentre(cityStyleDistrict(lot.centre.y, lot.centre.x)));
const world = { east: 0, start: 0 }, plans = lots.map(lot => planLot(world, lot)).filter(b => b.kind === 'building'), towers = plans.filter(b => b.tower);

test('the middle of town rises to a summit inside downtown, with a shoulder and street-height blocks round it', () => {
  const { lots: traits, peaks } = centreSkyline(), town = towers.filter(b => b.district === 'Downtown'), midtown = towers.filter(b => b.district === 'Midtown');
  assert.ok(peaks.length >= 1 && peaks.length <= 3 && peaks[0].high === 1);
  assert.equal(cityStyleDistrict(peaks[0].y, peaks[0].x), 'Downtown');
  const near = (p, r) => town.filter(b => Math.hypot(b.lot.centre.x - p.x, b.lot.centre.y - p.y) < r), mean = list => list.reduce((sum, b) => sum + b.floors, 0) / list.length;
  const summit = near(peaks[0], 110), low = town.filter(b => traits.get(b.lot.index).e < .08);
  assert.ok(mean(summit) > mean(low) + 4, `${mean(summit).toFixed(1)} stories at the summit, ${mean(low).toFixed(1)} at the edges`);
  assert.ok(mean(low) > mean(midtown), 'downtown stands over Midtown');
  const heights = towers.map(roofOf).sort((a, b) => a - b), over = h => heights.filter(v => v > h).length;
  assert.ok(over(90) >= 1 && over(90) <= 16, `${over(90)} over 90 m`);
  assert.ok(over(45) > heights.length * .07 && over(45) < heights.length * .3, `${over(45)} of ${heights.length} over 45 m`);
  assert.ok(heights.at(-1) <= 103, `${heights.at(-1)} m to the highest roof`);
  assert.ok(heights[Math.floor(heights.length / 2)] < 40, 'most of it is no taller than a street is wide');
});

test('the towers differ: in shape, in what they end in, and in where they step in', () => {
  const tall = towers.filter(b => b.floors >= 11), shapes = new Map(), crowns = new Map();
  for (const b of tall) { shapes.set(b.tower.shape, (shapes.get(b.tower.shape) ?? 0) + 1); for (const part of b.tower.parts) if (part.crown) crowns.set(part.crown, (crowns.get(part.crown) ?? 0) + 1); }
  assert.ok(shapes.size >= 6, [...shapes.keys()].join(' '));
  assert.ok(crowns.size >= 8, [...crowns.keys()].join(' '));
  for (const [shape, n] of shapes) assert.ok(n < tall.length * .5, `${n} of ${tall.length} are ${shape}`);
  const steps = new Set(tall.map(b => b.setbackFloors));
  assert.ok(steps.size >= 5, `bases of ${[...steps]} stories`);
});

test('a building in the middle of town keeps the shop, door and colors planLot always drew for it', () => {
  // (a lot with no number is planned without the skyline: the draws alone)
  let checked = 0;
  for (const b of towers) {
    const plain = planLot(world, { ...cityLot(b.lot.index), index: undefined, edges: CITY.lotEdges?.[b.lot.index] ?? null });
    if (plain.kind !== 'building' || plain.footprint.length !== b.footprint.length || Math.abs(plain.area - b.area) > .01) continue;
    for (const key of ['type', 'shopfront', 'accent', 'variation', 'domestic', 'seed']) assert.equal(b[key], plain[key], `${key} at ${b.lot.centre.x.toFixed(0)},${b.lot.centre.y.toFixed(0)}`);
    checked++;
  }
  assert.ok(checked > towers.length * .8, `${checked} of ${towers.length}`);
});

test('a tower stands on its own base, clear of its neighbors, and no base stands far over the next', () => {
  for (const b of towers) {
    const { parts } = b.tower, at = `${b.lot.centre.x.toFixed(0)},${b.lot.centre.y.toFixed(0)}`;
    assert.equal(b.floors, Math.max(b.setbackFloors, ...parts.map(part => part.to)), at);
    for (const part of parts) {
      const under = parts.find(other => other.to === part.from && other !== part), below = under ? under.ring : b.footprint;
      assert.ok(part.from >= b.setbackFloors && part.to > part.from, `${b.tower.shape} at ${at}`);
      const middle = averagePoint(part.ring);
      // (a sheer front stands a few centimeters proud of the base's)
      for (const p of part.ring) assert.ok(insidePolygon({ x: p.x + (middle.x - p.x) * .02, y: p.y + (middle.y - p.y) * .02 }, below), `${b.tower.shape} over its base's edge at ${at}`);
      assert.ok(calcPolygonArea(part.ring) > 55, `${b.tower.shape} at ${at}`);
    }
  }
  const { lots: traits } = centreSkyline();
  for (const lot of traits.values()) for (const other of lot.beside) assert.ok(lot.base <= other.base + 2, `a base of ${lot.base} stories beside one of ${other.base}`);
});

// One building with one crown, on its own: `ring` 24 x 18 m or an octagon
const KINDS = ['penthouse', 'frame', 'wedge', 'vault', 'pyramid', 'cone', 'stepcap', 'mansard', 'garden', 'plant', 'lantern', 'tank'];
function crowned(crown, distant, u = .3, round = false) {
  const lot = rectangle(0, 0, 40, 34), ring = round ? circle(0, 0, 13, 8, Math.PI / 8) : rectangle(0, 0, 24, 18), colliders = [];
  const c = { distant, east: 0, start: 0, bodies: new Surface(), materials: {}, features: { colliders }, boxes: 0, box() { this.boxes++; }, item() {},
    polygonSolid(points, top) { const solid = { top, corners: points.map(([x, y]) => ({ x, z: -y })) }; colliders.push(solid); return solid; } };
  const b = { type: 'office', wall: '#7898a6', roof: '#8f9593', side: .1, party: [], signs: {}, lotLocal: lot, setbackFloors: 4, floors: 10, tower: { shape: 'slab', skin: 'ribbon', wall: '#c9c4b4', mast: false, top: null, hash: salt => (u + salt * .618) % 1, parts: [{ ring, from: 4, to: 10, crown }] } };
  through(centreTopSteps(c, b, { ring: lot, lowerTop: 20, primary: 0, solids: [], random: () => .5 }));
  return c;
}
test('every kind of roof is closed: seen from outside and above, no face shows its back', () => {
  for (const crown of KINDS) for (const distant of [false, true]) for (const [u, round] of [[.3, false], [.8, false], [.55, true]]) {
    const p = crowned(crown, distant, u, round).bodies.positions, triangles = [], ray = new THREE.Ray(), hit = new THREE.Vector3();
    for (let i = 0; i < p.length; i += 9) triangles.push([0, 3, 6].map(k => new THREE.Vector3(p[i + k], p[i + k + 1], p[i + k + 2])));
    const roof = 20 + 6 * FLOOR;
    let wrong = 0, seen = 0;
    for (let k = 0; k < 220; k++) {
      const a = k * 2.39996, tilt = .12 + (k % 11) / 11 * 1.2, target = new THREE.Vector3(Math.cos(k * 1.7) * (k % 7), roof + 1 + (k % 9) * .8, Math.sin(k * 2.3) * (k % 6));
      ray.direction.set(-Math.cos(a) * Math.cos(tilt), -Math.sin(tilt), -Math.sin(a) * Math.cos(tilt)); ray.origin.copy(target).addScaledVector(ray.direction, -80);
      let nearest = Infinity, back = false;
      for (const [q, r, s] of triangles) {
        if (!ray.intersectTriangle(q, r, s, false, hit)) continue;
        const d = hit.distanceTo(ray.origin);
        if (d < nearest) { nearest = d; back = r.clone().sub(q).cross(s.clone().sub(q)).dot(ray.direction) > 0; }
      }
      if (nearest < Infinity) { seen++; if (back) wrong++; }
    }
    // (a ray or two may slip into the crack under an overhanging band)
    assert.ok(seen > 120 && wrong <= seen * .02, `${crown}${distant ? ' far off' : ''}: ${wrong} of ${seen} rays meet the back of a face`);
  }
});
test('a roof is as high far off as close to', () => {
  const top = c => { const p = c.bodies.positions; let high = -Infinity; for (let i = 1; i < p.length; i += 3) high = Math.max(high, p[i]); return high; };
  for (const crown of KINDS) for (const u of [.3, .8]) {
    const near = top(crowned(crown, false, u)), far = top(crowned(crown, true, u));
    assert.ok(Math.abs(near - far) < .5, `${crown}: ${near.toFixed(1)} and ${far.toFixed(1)} m`);
    assert.ok(near < 20 + 6 * FLOOR + 17, `${crown} is ${(near - 20 - 6 * FLOOR).toFixed(1)} m tall`);
  }
});
test('someone on foot stands on a crown where it is drawn, and a flying machine sets down where it is broad', () => {
  const roof = 20 + 6 * FLOOR, landed = new Map();
  for (const crown of KINDS) for (const [u, round] of [[.3, false], [.8, false], [.55, true]]) {
    const c = crowned(crown, false, u, round), { colliders } = c.features, { seen, off, worst } = roofSpots(c.bodies, colliders, round ? circle(0, 0, 13, 8, Math.PI / 8) : rectangle(0, 0, 24, 18), roof - 1);
    // (the trees of a roof garden have no solids)
    assert.ok(seen > 60 && off < (crown === 'garden' ? 40 : 2), `${crown}: ${off.toFixed(0)} of ${seen.toFixed(0)} m2 stood on elsewhere, as by ${worst}`);
    // The highest it is held up at, by all four skids, over the tower's own roof
    const solids = colliders.map(solid => ({ ...solid, x: 0, z: 0, reach: 40 })), chunk = { collisionBounds: { minX: -99, maxX: 99, minZ: -99, maxZ: 99 }, features: { colliders: solids } };
    let high = -Infinity;
    for (let x = -10; x <= 10; x += .5) for (let z = -8; z <= 8; z += .5) high = Math.max(high, roofUnder([chunk], [[-1, -1.6], [1, -1.6], [1, 1.6], [-1, 1.6]].map(([a, b]) => ({ x: x + a, z: z + b })), Infinity, true));
    landed.set(crown, Math.max(landed.get(crown) ?? -Infinity, high - roof));
  }
  for (const [crown, least] of [['penthouse', 3.7], ['mansard', 4], ['stepcap', 5], ['pyramid', 6], ['wedge', 5], ['vault', 3]]) assert.ok(landed.get(crown) > least, `${crown}: landed on ${landed.get(crown).toFixed(1)} m over the tower's roof`);
});

test('the towers as built: under the ceiling, landed on tier by tier, nothing over a lot line', () => {
  const scene = new THREE.Scene(), city = new CitydriverWorld(scene);
  try {
    const chunkOf = b => [Math.floor(b.lot.centre.x / CITY_CELL), Math.floor(b.lot.centre.y / CITY_CELL)];
    // The cell of the tallest, of a mast, and the two with the most towers in them
    const cells = new Map();
    for (const b of towers) { const key = chunkOf(b).join(','); if (!cells.has(key)) cells.set(key, []); cells.get(key).push(b); }
    const tallest = towers.reduce((a, b) => a.floors >= b.floors ? a : b), chosen = new Set([chunkOf(tallest).join(','), ...towers.filter(b => b.tower.mast).map(b => chunkOf(b).join(',')), ...[...cells].sort((a, b) => b[1].length - a[1].length).slice(0, 2).map(([key]) => key)]);
    let masts = 0, landed = 0;
    for (const key of chosen) {
      const [ix, iz] = key.split(',').map(Number), chunk = new CityChunk(city, ix, iz), far = new CityChunk(city, ix, iz, true);
      const top = each => { const body = each.group.children.find(mesh => mesh.name === 'citydriver-bodies').geometry; body.computeBoundingBox(); return body.boundingBox.max.y - G; };
      assert.ok(top(chunk) <= 119, `${top(chunk).toFixed(1)} m over the pavement`);
      // (give or take the chimney pots, masts and tanks that are only drawn close to)
      assert.ok(Math.abs(top(chunk) - top(far)) < 2.6, `${top(chunk).toFixed(1)} m close to, ${top(far).toFixed(1)} far off`);
      if (cells.get(key)?.some(b => b.tower.mast)) masts++;
      for (const b of cells.get(key) ?? []) {
        if (!b.tower.parts.length) continue;
        const { x, y } = interiorPoint(b.tower.parts.at(-1).ring), roof = G + roofOf(b);
        // (someone falling on the middle of it stands on its roof, or on what is on that)
        const stood = roofAt([chunk], { x, z: -y }, 1000);
        assert.ok(stood >= G + BASE + b.tower.parts.at(-1).to * FLOOR - .01 && stood < roof + 25, `${b.tower.shape} at ${x.toFixed(0)},${y.toFixed(0)}: ${stood.toFixed(1)} against ${roof.toFixed(1)}`);
        // The base round a tower is landed on at its own height
        const base = G + BASE + b.setbackFloors * FLOOR, on = b.footprint.map((p, i) => { const q = b.footprint[(i + 1) % b.footprint.length], m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, l = Math.hypot(q.x - p.x, q.y - p.y) || 1; return { x: m.x - (q.y - p.y) / l * .7, y: m.y + (q.x - p.x) / l * .7 }; })
          .find(p => insidePolygon(p, b.footprint) && !b.tower.parts.some(part => insidePolygon(p, part.ring)));
        if (on) { const height = roofUnder([chunk], [{ x: on.x, z: -on.y }], base + 1); if (Math.abs(height - base) < .02) landed++; }
      }
      chunk.dispose(); far.dispose();
    }
    assert.ok(landed > 5, `${landed} bases stood on`);
    assert.ok(masts >= 1, 'a mast');
  } finally { city.dispose(); }
});
