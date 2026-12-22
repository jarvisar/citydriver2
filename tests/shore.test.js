import test from 'node:test';
import assert from 'node:assert/strict';
import Vector from '../src/mapgen/vector.js';
import { CITY, CITY_WIDTH, CITY_HEIGHT } from '../src/world/city.js';
import { waterAt } from '../src/world/city-route.js';
import { islandOutline, landAndWater } from '../src/mapgen/shore.js';
import { islandRing } from '../src/mapgen/island.js';
import { mulberry32 } from '../src/mapgen/random.js';
import { insidePolygon, distanceToPolyline, interiorPoint, segmentIntersection, calcPolygonArea, polygonBounds, isSimple } from '../src/mapgen/polygon-util.js';

const inPiece = (p, piece) => insidePolygon(p, piece.outer) && !piece.holes.some(hole => insidePolygon(p, hole));
const nearEdge = (p, pieces, distance) => pieces.some(piece => [piece.outer, ...piece.holes].some(ring => distanceToPolyline(p, [...ring, ring[0]]) < distance));

test('land, sea and river cover the whole world exactly once, and the tires see the same water', () => {
  let land = 0;
  for (let x = CITY.minX + 11; x < CITY.maxX; x += 37) for (let y = CITY.minY + 11; y < CITY.maxY; y += 37) {
    const p = { x, y };
    const count = CITY.land.filter(piece => inPiece(p, piece)).length + CITY.seaWater.filter(piece => inPiece(p, piece)).length + CITY.riverWater.filter(piece => inPiece(p, piece)).length;
    if (nearEdge(p, CITY.land, .5)) continue;
    assert.equal(count, 1, `${count} surfaces at ${x},${y}`);
    const dry = CITY.land.some(piece => inPiece(p, piece));
    if (dry) land++;
    // The 4 m mask may round a shore by a cell
    if (!nearEdge(p, CITY.land, 3)) assert.equal(waterAt(y, x), !dry, `mask at ${x},${y}`);
  }
  assert.ok(land > 1000);
  // The world beyond the island is sea, all the way to the fog and past it
  for (const [x, y] of [[CITY.minX + 5, 0], [CITY.maxX - 5, 0], [0, CITY.minY + 5], [0, CITY.maxY - 5], [CITY.maxX + 900, CITY.maxY + 900]]) assert.ok(waterAt(y, x), `sea at ${x},${y}`);
});

test('every city has room: its land is the share of its size it should be, and its blocks cover most of it', () => {
  const land = CITY.land.reduce((sum, piece) => sum + calcPolygonArea(piece.outer) - piece.holes.reduce((holes, hole) => holes + calcPolygonArea(hole), 0), 0);
  const blocks = CITY.blocks.reduce((sum, block) => sum + calcPolygonArea(block.polygon), 0), size = CITY_WIDTH * CITY_HEIGHT;
  assert.ok(land > size * .8 && land < size * .95, `${(100 * land / size).toFixed(0)}% land`);
  assert.ok(blocks > size * .7, `blocks cover ${(100 * blocks / size).toFixed(0)}%`);
});

// The outlines of 60 islands of the city's size
const islands = Array.from({ length: 60 }, (_, seed) => islandRing({ area: CITY_WIDTH * CITY_HEIGHT * .9 }, mulberry32(seed * 7919 + 1)));

test('an island is as big as it is asked to be, and its ring road bends gently all the way round, with room for blocks across every neck', () => {
  for (const ring of islands) {
    const loop = ring.slice(0, -1), n = loop.length, around = loop.reduce((sum, p, i) => sum + p.distanceTo(loop[(i + 1) % n]), 0);
    assert.ok(ring[0].distanceTo(ring.at(-1)) < 1e-9 && isSimple(loop));
    assert.ok(Math.abs(calcPolygonArea(loop) / (CITY_WIDTH * CITY_HEIGHT * .9) - 1) < .001);
    for (let i = 0; i < n; i++) {
      const a = loop[(i - 4 + n) % n], b = loop[i], c = loop[(i + 4) % n], twice = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
      const radius = a.distanceTo(b) * b.distanceTo(c) * a.distanceTo(c) / (2 * twice || 1e-9);
      assert.ok(radius > 140, `a bend of ${radius.toFixed(0)} m`);
    }
    for (let i = 0; i < n; i += 4) for (let j = i + 4; j < n; j += 4) {
      const across = loop[i].distanceTo(loop[j]), along = Math.min(j - i, n - j + i) / n * around;
      if (across < 480 && along > across * 1.9 + 300) assert.ok(!insidePolygon({ x: (loop[i].x + loop[j].x) / 2, y: (loop[i].y + loop[j].y) / 2 }, loop), `a neck ${across.toFixed(0)} m across`);
    }
  }
});

test('no island is a box or an oval, and no two are alike', () => {
  const shapes = islands.map(ring => {
    const loop = ring.slice(0, -1), around = loop.reduce((sum, p, i) => sum + p.distanceTo(loop[(i + 1) % loop.length]), 0), area = calcPolygonArea(loop);
    let box = Infinity;
    for (let a = 0; a < Math.PI / 2; a += .05) { const b = polygonBounds(loop.map(p => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) }))); box = Math.min(box, (b.maxX - b.minX) * (b.maxY - b.minY)); }
    // (a circle's roundness is 1, a square's fill of its box 1 and an oval's .79)
    assert.ok(4 * Math.PI * area / around ** 2 < .81 && area / box < .8, `roundness ${(4 * Math.PI * area / around ** 2).toFixed(2)}, fills ${(area / box).toFixed(2)} of its box`);
    return Array.from({ length: 36 }, (_, k) => { const p = new Vector(Math.cos(k * Math.PI / 18) * 9000, Math.sin(k * Math.PI / 18) * 9000); return Math.min(...loop.map(q => q.distanceTo(p))); });
  });
  for (let i = 0; i < shapes.length; i++) for (let j = 0; j < i; j++) {
    const apart = shapes[i].reduce((sum, d, k) => sum + Math.abs(d - shapes[j][k]), 0) / 36;
    assert.ok(apart > 25, `islands ${i} and ${j} are ${apart.toFixed(0)} m apart`);
  }
});

test('the city stands on land: lots and curbs never in the water, roads only over it on bridges across the river', () => {
  for (const lot of CITY.lots) for (const p of lot) assert.ok(!waterAt(p.y, p.x), `lot corner in the water at ${p.x.toFixed(0)},${p.y.toFixed(0)}`);
  for (const block of CITY.blocks) for (const p of block.kerb) assert.ok(!waterAt(p.y, p.x) || nearEdge(p, CITY.land, 3), 'curb in the water');
  for (const road of CITY.roads) for (let i = 1; i < road.points.length; i++) {
    const a = road.points[i - 1], b = road.points[i];
    for (let t = 0; t <= 1; t += .25) {
      const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      if (nearEdge(p, CITY.land, 2)) continue;
      assert.ok(!CITY.seaWater.some(piece => inPiece(p, piece)), `${road.kind} road out at sea`);
    }
  }
});

test('the city meets the water in quay walls all round, with the water on their right', () => {
  assert.ok(CITY.shores.length && CITY.shores.every(run => run.kind === 'quay'));
  for (const run of CITY.shores) {
    for (let i = 0; i + 1 < run.points.length; i += 3) {
      const a = run.points[i], b = run.points[i + 1], dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
      if (length < 1) continue;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const right = { x: mid.x + dy / length * 1.5, y: mid.y - dx / length * 1.5 }, left = { x: mid.x - dy / length * 1.5, y: mid.y + dx / length * 1.5 };
      assert.ok(!CITY.land.some(piece => inPiece(right, piece)) && CITY.land.some(piece => inPiece(left, piece)), 'water on the right of a shore');
    }
  }
});

test('the island ends at the promenade outside the ring road', () => {
  const ring = islands[0];
  const outline = islandOutline(ring, 17);
  for (const p of ring) {
    assert.ok(insidePolygon(p, outline), 'ring inside the shore');
    assert.ok(Math.abs(distanceToPolyline(p, [...outline, outline[0]]) - 17) < 1, 'shore a promenade beyond the ring');
  }
  const n = outline.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    assert.equal(segmentIntersection(outline[i], outline[(i + 1) % n], outline[j], outline[(j + 1) % n]), null, 'shore crosses itself');
  }
  // In the generated city every stretch of the ring road has its promenade before the water
  for (const road of CITY.roads.filter(road => road.kind === 'ring')) for (const p of road.points) {
    if (nearEdge(p, CITY.riverWater, 30)) continue;
    const q = { x: p.x, y: p.y };
    assert.ok(!waterAt(q.y, q.x), 'ring road over the sea');
  }
});

test('a river that loops still leaves land and water tiling the world', () => {
  const island = [];
  for (let k = 0; k < 200; k++) { const a = k / 200 * Math.PI * 2; island.push(new Vector(Math.cos(a) * 1000, Math.sin(a) * 800)); }
  // A river doubling back on itself
  const centre = [];
  for (let k = 0; k <= 120; k++) { const t = k / 120; centre.push(new Vector(-1200 + t * 2400, Math.sin(t * Math.PI * 3) * 300 + 100)); }
  const bounds = { minX: -3000, minY: -3000, maxX: 3000, maxY: 3000 };
  const { land, sea, river } = landAndWater({ island, river: { centre, halfWidth: 40 }, bounds });
  assert.ok(land.length >= 2 && river.length >= 1);
  for (let x = -2900; x < 3000; x += 97) for (let y = -2900; y < 3000; y += 97) {
    const p = { x, y };
    if (nearEdge(p, land, .5)) continue;
    const count = [...land, ...sea, ...river].filter(piece => inPiece(p, piece)).length;
    assert.equal(count, 1, `${count} surfaces at ${x},${y}`);
  }
});

test('a point inside a U-shaped polygon is inside it, as its centroid is not', () => {
  const u = [[0, 0], [100, 0], [100, 100], [80, 100], [80, 20], [20, 20], [20, 100], [0, 100]].map(([x, y]) => new Vector(x, y));
  const p = interiorPoint(u);
  assert.ok(insidePolygon(p, u));
  assert.ok(distanceToPolyline(p, [...u, u[0]]) > 5);
});
