import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CITY } from '../src/world/city.js';
import { PAVEMENT_LEVEL } from '../src/world/city-route.js';
import { CitydriverWorld, CityChunk } from '../src/world/citydriver-world.js';
import { cityCell } from '../src/world/city.js';
import { placeForBlock } from '../src/city-exploration.js';
import { yardDrive, yardParking, YARD_BAY } from '../src/world/city-yards.js';
import { yardPlan, cutRing } from '../src/world/city-yard-plans.js';
import { buildYardPiece } from '../src/world/city-yard-models.js';
import { Surface } from '../src/world/surface.js';
import { rectangle } from '../src/world/city-shapes.js';
import { calcPolygonArea, distanceToPolyline, insidePolygon } from '../src/mapgen/polygon-util.js';
import { region, solids, union } from '../src/mapgen/booleans.js';

const world = new CitydriverWorld(new THREE.Scene());
// (a strip too thin for anything has no plan, and keeps the block's own ground)
const bare = [], yards = CITY.blocks.filter(block => block.yard?.length >= 3 && !block.park && !placeForBlock(block.index)).map(block => ({ block, plan: yardPlan(block.index) })).filter(yard => yard.plan || !bare.push(yard.block));
const areaOf = pieces => pieces.reduce((sum, piece) => sum + calcPolygonArea(piece.outer) - piece.holes.reduce((s, hole) => s + calcPolygonArea(hole), 0), 0);
const closed = ring => [...ring, ring[0]];
const LINES = new Set(['wall', 'hedge', 'fence']);

test('a ring cut along a line loses nothing, however often the line crosses it', () => {
  const comb = [[0, 0], [10, 0], [10, 8], [8, 8], [8, 2], [6, 2], [6, 8], [4, 8], [4, 2], [2, 2], [2, 8], [0, 8]].map(([x, y]) => ({ x, y }));
  const [above, below] = cutRing(comb, { x: 0, y: 5 }, 1, 0), area = pieces => pieces.reduce((sum, ring) => sum + calcPolygonArea(ring), 0);
  assert.equal(above.length, 3); assert.equal(below.length, 1);
  assert.ok(Math.abs(area(above) - 18) < 1e-6 && Math.abs(area(above) + area(below) - calcPolygonArea(comb)) < 1e-6);
});

test('the floor of every yard is one layer, and covers it', () => {
  for (const block of bare) assert.ok(calcPolygonArea(block.yard) < 900, `block ${block.index} has no plan for ${calcPolygonArea(block.yard).toFixed(0)} m2`);
  for (const { block, plan } of yards) {
    // (each piece as a region of its own, so an overlap is counted twice in the sum and once in the union)
    const floor = [...plan.ground, ...plan.bare], joined = union(...floor.map(piece => region([{ outer: solids([piece.outer])[0], holes: solids(piece.holes).map(hole => hole.slice().reverse()) }])));
    const sum = areaOf(floor), whole = areaOf(joined);
    assert.ok(Math.abs(sum - whole) < Math.max(1, whole * .004), `block ${block.index} (${plan.kinds}): pieces of ${sum.toFixed(1)} m2 cover ${whole.toFixed(1)}`);
    // (all but the smallest, which may be the block's own ground, and but for
    // a strip where its edge is drawn with fewer corners)
    if (plan.kinds.includes('pocket')) continue;
    const around = block.yard.reduce((s, p, i) => s + Math.hypot(p.x - block.yard.at(i - 1).x, p.y - block.yard.at(i - 1).y), 0);
    assert.ok(whole > calcPolygonArea(block.yard) - around * .2, `block ${block.index} (${plan.kinds}): ${whole.toFixed(1)} of a yard of ${calcPolygonArea(block.yard).toFixed(1)}`);
  }
});

test('every piece of floor is drawn whole', () => {
  for (const { block, plan } of yards) for (const piece of plan.ground) {
    const surface = new Surface(), whole = areaOf([piece]);
    surface.polygon(piece.outer, 0, '#ffffff', null, true, piece.holes);
    const p = surface.positions;
    let drawn = 0;
    for (let o = 0; o < p.length; o += 9) drawn += Math.abs((p[o + 3] - p[o]) * (p[o + 8] - p[o + 2]) - (p[o + 5] - p[o + 2]) * (p[o + 6] - p[o])) / 2;
    assert.ok(Math.abs(drawn - whole) < .05 + whole * .001, `block ${block.index} (${plan.kinds}): ${drawn.toFixed(2)} of ${whole.toFixed(2)} m2 of ${piece.colour}`);
  }
});

test('a yard runs under the backs of the houses at most, never out to a street', () => {
  for (const { block, plan } of yards) {
    // (but where the yard itself runs into a sharp corner of its block)
    const street = closed(block.inner), least = Math.min(3, Math.min(...block.yard.map(p => distanceToPolyline(p, street))) - .1);
    for (const { outer } of plan.ground) for (const p of outer) assert.ok(insidePolygon(p, block.inner) && distanceToPolyline(p, street) > least, `block ${block.index} (${plan.kinds}): floor at the street`);
  }
});

test('what stands in a yard stays in it, clear of its trees and of each other', () => {
  for (const { block, plan } of yards) {
    const edge = closed(block.yard);
    for (const tree of plan.trees) {
      assert.ok(insidePolygon(tree, block.yard), `block ${block.index} (${plan.kinds}): a tree out of its yard`);
      assert.ok(tree.scale * .52 - .9 < distanceToPolyline(tree, edge) + .5, `block ${block.index}: a crown in a wall`);
    }
    const standing = plan.pieces.filter(piece => piece.ring && !LINES.has(piece.kind) && piece.kind !== 'pitch');
    for (const piece of standing) {
      assert.ok(piece.ring.every(p => insidePolygon(p, block.yard)), `block ${block.index}: ${piece.kind} out of its yard`);
      assert.ok(!plan.trees.some(tree => insidePolygon(tree, piece.ring)), `block ${block.index}: a tree through a ${piece.kind}`);
      assert.ok(!standing.some(other => other !== piece && insidePolygon(piece, other.ring)), `block ${block.index}: ${piece.kind} inside another`);
    }
  }
});

test('car parks keep their cars, their aisles and their way in', () => {
  const parks = yards.filter(({ block }) => yardParking(block).length);
  assert.ok(parks.length > 10);
  for (const { block, plan } of parks) {
    const drive = yardDrive(block.index);
    for (const bay of yardParking(block).filter(bay => bay.taken)) {
      const ring = rectangle(bay.x, bay.y, YARD_BAY.width, YARD_BAY.depth, bay.ux, bay.uy);
      for (const piece of plan.pieces) assert.ok(!insidePolygon(piece, ring), `block ${block.index}: ${piece.kind} on a parked car`);
      for (const tree of plan.trees) assert.ok(!insidePolygon(tree, ring), `block ${block.index}: a tree on a parked car`);
    }
    // (goods stand in empty bays, so no aisle has any)
    for (const piece of plan.pieces) assert.ok(yardParking(block).some(bay => !bay.taken && Math.hypot(bay.x - piece.x, bay.y - piece.y) < .01), `block ${block.index}: ${piece.kind} in an aisle`);
    if (drive) for (const p of [...plan.trees, ...plan.pieces]) {
      const dx = p.x - drive.mouth.x, dy = p.y - drive.mouth.y;
      assert.ok(Math.abs(dx * drive.tx + dy * drive.ty) > drive.width / 2 + .5 || dx * drive.nx + dy * drive.ny < 0 || dx * drive.nx + dy * drive.ny > 80, `block ${block.index}: something across the way in`);
    }
  }
});

test('the yards are a mixture, and neighbors differ', () => {
  const made = yards.filter(({ plan }) => !['pocket', 'parking'].includes(plan.kind)), count = {};
  for (const { plan } of made) for (const kind of plan.kinds) count[kind] = (count[kind] ?? 0) + 1;
  const total = Object.values(count).reduce((a, b) => a + b, 0);
  assert.ok(Object.keys(count).length >= 9, JSON.stringify(count));
  assert.ok(Math.max(...Object.values(count)) < total * .34, JSON.stringify(count));
  let same = 0;
  for (const { block, plan } of made) {
    const away = other => Math.hypot(other.plan.shape.middle.x - plan.shape.middle.x, other.plan.shape.middle.y - plan.shape.middle.y);
    const near = made.filter(other => other.block !== block).sort((a, b) => away(a) - away(b))[0];
    if (near.plan.kind === plan.kind) same++;
  }
  // (left to chance it would be about one in four)
  assert.ok(same < made.length * .17, `${same} of ${made.length} yards are what the nearest is`);
});

test('each kind of piece is the same shape near and far, and solid close to', () => {
  const kinds = new Map();
  for (const { plan } of yards) for (const piece of plan.pieces) if (!kinds.has(piece.kind)) kinds.set(piece.kind, piece);
  assert.ok(kinds.size >= 12, [...kinds.keys()].join(' '));
  // Flat, or for close to only
  const low = new Set(['kerb', 'shore', 'crops', 'pitch', 'washing']);
  for (const [kind, piece] of kinds) {
    const build = distant => {
      const bodies = new Surface(), solid = [], add = () => { solid.push(1); return {}; };
      buildYardPiece({ distant, east: piece.x, start: piece.y, bodies, features: { colliders: [] }, box() {}, structure: (x, s, make) => make(), rigid: (x, s, make) => make(), solid: add, post: add, polygonSolid: add, fountain() {} }, { ...piece, model: kind });
      const p = bodies.positions, b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], p[i + k]); b[k + 3] = Math.max(b[k + 3], p[i + k]); }
      return { faces: p.length / 9, bounds: b, solid: solid.length };
    };
    const near = build(false), far = build(true);
    assert.ok(far.faces <= 40, `${kind}: ${far.faces} faces from afar`);
    assert.equal(kind === 'crops' || near.solid > 0, true, `${kind} is solid`);
    if (low.has(kind)) continue;
    assert.ok(far.faces > 0, `${kind} shows from afar`);
    for (let k = 0; k < 6; k++) assert.ok(Math.abs(near.bounds[k] - far.bounds[k]) < .35, `${kind}: ${near.bounds.map(v => v.toFixed(2))} near, ${far.bounds.map(v => v.toFixed(2))} far`);
    assert.ok(near.bounds[1] >= PAVEMENT_LEVEL - .01, `${kind} stands on the ground`);
  }
});

test('a yard\'s pieces are solid where they stand', () => {
  const cells = new Map();
  for (const { plan } of yards) for (const piece of plan.pieces) { const { ix, iz, key } = cityCell(piece.y, piece.x); if (!cells.has(key)) cells.set(key, { ix, iz, pieces: [] }); cells.get(key).pieces.push(piece); }
  const solid = new Set(['shed', 'workshop', 'glasshouse', 'container', 'timber', 'heap', 'basin', 'roundbed', 'hedge', 'wall', 'fence', 'shore', 'kerb']), seen = new Set();
  // (the cells with the most kinds not met yet)
  for (let k = 0; k < 6; k++) {
    const fresh = cell => new Set(cell.pieces.filter(piece => solid.has(piece.kind) && !seen.has(piece.kind)).map(piece => piece.kind)).size;
    const cell = [...cells.values()].sort((a, b) => fresh(b) - fresh(a))[0];
    if (!fresh(cell)) break;
    const chunk = new CityChunk(world, cell.ix, cell.iz);
    for (const piece of cell.pieces) if (solid.has(piece.kind)) {
      seen.add(piece.kind);
      assert.ok(chunk.features.colliders.some(c => Math.hypot(c.x - piece.x, c.z + piece.y) < c.reach + .01 && (!c.corners || insidePolygon({ x: piece.x, y: piece.y }, c.corners.map(p => ({ x: p.x, y: -p.z }))))), `${piece.kind} at ${piece.x.toFixed(1)}, ${piece.y.toFixed(1)}`);
    }
    chunk.dispose();
  }
  assert.ok(seen.size > 9, [...seen].join(' '));
});

test('the yards add no draw to a skyline chunk', () => {
  const { block } = yards.find(({ plan }) => plan.kinds.includes('gardens') && plan.pieces.length > 6), middle = yardPlan(block.index).shape.middle, cell = cityCell(middle.y, middle.x);
  const keys = furniture => { const chunk = new CityChunk(world, cell.ix, cell.iz, true); const names = new Set(chunk.group.children.map(mesh => mesh.name)); chunk.dispose(); return names; };
  const all = world.furnitureByChunk.get(cell.key), full = keys();
  world.furnitureByChunk.set(cell.key, all.filter(piece => piece.kind !== 'yard'));
  assert.ok(all.some(piece => piece.kind === 'yard'));
  assert.deepEqual([...full].sort(), [...keys()].sort());
});
