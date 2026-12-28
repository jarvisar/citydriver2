import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DrivingController } from '../src/vehicle.js';
import { Surface } from '../src/world/surface.js';
import { CITY } from '../src/world/city.js';
import { planLot, cityLot } from '../src/world/city-buildings.js';
import { buildTopSteps } from '../src/world/city-rooftops.js';
import { RoofFaces, fourCorners, eavesSide, ridgeRows, skirtRun, skirtRoof, gableProfile, GLAZING } from '../src/world/city-roof-forms.js';
import { footprintSolids } from '../src/world/colliders.js';
import { collideScenery, roofAt, roofSurface, roofUnder } from '../src/collision.js';
import { PAVEMENT_LEVEL as G } from '../src/world/city-route.js';
import { insidePolygon, distanceToPolyline, polygonBounds, calcPolygonArea } from '../src/mapgen/polygon-util.js';

// Stands in for a cell a roof is built in, at the origin
function cell(distant) {
  const colliders = [], c = { distant, east: 0, start: 0, bodies: new Surface(), materials: {}, features: { buildings: [], colliders }, boxes: [],
    // (and its windows, however they are drawn)
    glass: 0,
    box: (x, y, s, w, h, d, colour, kind) => { if (kind === 'glass' || kind === 'lit') c.glass++; c.boxes.push({ x, y, s, w, h, d }); }, item: key => { if (/^distant-(glass|lit)$/.test(key)) c.glass++; return {}; }, signFace: () => {}, farSign: () => {},
    polygonSolid(points, top) {
      if (distant) return null;
      const corners = points.map(([x, s]) => ({ x, z: -s })), x = corners.reduce((sum, p) => sum + p.x, 0) / corners.length, z = corners.reduce((sum, p) => sum + p.z, 0) / corners.length;
      const solid = { top, corners, x, z, reach: Math.max(...corners.map(p => Math.hypot(p.x - x, p.z - z))) };
      colliders.push(solid);
      return solid;
    } };
  return c;
}
const base = b => b.type === 'warehouse' ? 4.8 : b.domestic ? 3.6 : 5.4;
const lengthOf = (ring, i) => { const q = ring[(i + 1) % ring.length]; return Math.hypot(q.x - ring[i].x, q.y - ring[i].y); };
// A building's roof alone, near or far off: its faces, its solids and the head of its walls
function raise(b, distant) {
  const c = cell(distant), ring = b.footprint, lowerTop = G + base(b) + b.setbackFloors * 3.6, height = base(b) + b.floors * 3.6, own = footprintSolids(c, ring, G + height);
  let primary = -1;
  ring.forEach((p, i) => { if (b.street[i] && (primary < 0 || lengthOf(ring, i) > lengthOf(ring, primary))) primary = i; });
  const steps = buildTopSteps(c, b, { ring, lowerTop, height, primary, solids: own, courts: b.court.length ? [b.court] : [], random: () => .5 });
  while (!steps.next().done);
  const p = c.bodies.positions, faces = [];
  for (let o = 0; o < p.length; o += 9) {
    const [a, d, e] = [0, 3, 6].map(k => ({ x: p[o + k], h: p[o + k + 1], y: -p[o + k + 2] })), up = (d.x - a.x) * (e.y - a.y) - (d.y - a.y) * (e.x - a.x);
    faces.push({ a, d, e, up });
  }
  return { c, faces, own, lowerTop, chunk: { collisionBounds: { minX: -1e9, maxX: 1e9, minZ: -1e9, maxZ: 1e9 }, features: c.features } };
}
// The highest face over a point that looks up, or -Infinity
function drawnOver({ faces }, x, y, slack = 1e-6) {
  let best = -Infinity;
  for (const { a, d, e, up } of faces) {
    if (up < 1e-7) continue;
    const s = ((x - a.x) * (e.y - a.y) - (y - a.y) * (e.x - a.x)) / up, t = ((d.x - a.x) * (y - a.y) - (d.y - a.y) * (x - a.x)) / up;
    if (s >= -slack && t >= -slack && s + t <= 1 + slack) best = Math.max(best, a.h + (d.h - a.h) * s + (e.h - a.h) * t);
  }
  return best;
}
const CENTRE = new Set(['Downtown', 'Midtown']), PITCHED = ['hip', 'gable', 'bent', 'front', 'skirt', 'mansard', 'sawtooth', 'vault'];
const plans = CITY.lots.map((_, i) => planLot({ east: 0, start: 0 }, cityLot(i))).filter(b => b.kind === 'building' && !CENTRE.has(b.district)), forms = Map.groupBy(plans, b => b.roofType);
// Some of each kind of roof, from all over the city
const some = (kind, most = 12) => { const list = forms.get(kind) ?? []; return list.filter((_, i) => i % Math.max(1, Math.floor(list.length / most)) === 0).slice(0, most); };
const spots = (ring, step = 1.7) => { const { minX, minY, maxX, maxY } = polygonBounds(ring), edge = [...ring, ring[0]], out = []; for (let x = minX + .7; x < maxX; x += step) for (let y = minY + .7; y < maxY; y += step) if (insidePolygon({ x, y }, ring) && distanceToPolyline({ x, y }, edge) > .6) out.push({ x, y }); return out; };

test('every kind of roof is built, in its own district\'s shares', () => {
  for (const kind of [...PITCHED, 'flat', 'odd']) assert.ok((forms.get(kind)?.length ?? 0) >= 3, `${kind}: ${forms.get(kind)?.length ?? 0}`);
  const share = (district, ...kinds) => { const all = plans.filter(b => b.district === district); return all.filter(b => kinds.includes(b.roofType)).length / all.length; };
  assert.ok(share('Old town', 'gable', 'bent', 'front', 'skirt', 'hip') > .5, 'Old town is a hill of tiled ridges');
  assert.ok(share('Old town', 'flat') < .36 && share('Garden quarter', 'flat', 'terrace') < .2, 'few flat roofs there');
  assert.ok(share('Garden quarter', 'hip') > .45, 'the Garden quarter\'s houses have hips');
  const mansards = share('Civic quarter', 'mansard');
  assert.ok(mansards > .2 && mansards <= .46, `the Civic quarter's mansards ${mansards.toFixed(2)}`);
  assert.ok(share('Warehouse district', 'sawtooth', 'vault') > .03 && plans.every(b => !['sawtooth', 'vault'].includes(b.roofType) || ['warehouse', 'pavilion'].includes(b.type)), 'sheds have the sheds\' roofs');
  for (const b of plans) {
    if (b.signs.crown) assert.ok(['flat', 'terrace'].includes(b.roofType), `a name on a ${b.roofType} roof`);
    if (b.roofType !== 'flat' && b.roofType !== 'terrace' && b.roofType !== 'odd') assert.ok(!b.court.length && b.floors <= 9, 'nothing pitched over a court or a tall block');
  }
});

test('a roof covers its building, keeps to its lot and is stood on as it is drawn', () => {
  for (const kind of [...PITCHED, 'flat', 'odd']) for (const b of some(kind)) {
    const near = raise(b, false), far = raise(b, true), where = `${kind} at ${b.lot.centre.x.toFixed(0)},${b.lot.centre.y.toFixed(0)}`, edge = [...b.lotLocal, b.lotLocal[0]];
    for (const { a, d, e } of [...near.faces, ...far.faces]) for (const p of [a, d, e]) {
      assert.ok(Number.isFinite(p.x + p.y + p.h), where);
      assert.ok(insidePolygon(p, b.lotLocal) || distanceToPolyline(p, edge) < .05, `${where}: over the lot line`);
    }
    const chunks = [near.chunk], clutter = near.c.features.colliders.filter(solid => solid.clutter), corner = solid => solid.corners.map(p => ({ x: p.x, y: -p.z }));
    for (const p of spots(b.footprint)) {
      const drawn = drawnOver(near, p.x, p.y), off = drawnOver(far, p.x, p.y);
      assert.ok(drawn > near.lowerTop - .35 && off > near.lowerTop - .35, `${where}: a hole in it at ${p.x.toFixed(1)},${p.y.toFixed(1)}`);
      // (dormers, chimneys and whatever else stands up there have solids of their own, not their eaves)
      if (clutter.some(solid => { const ring = corner(solid); return insidePolygon(p, ring) || distanceToPolyline(p, [...ring, ring[0]]) < .55; })) continue;
      if (!['flat', 'odd', 'mansard'].includes(kind)) assert.ok(Math.abs(drawn - off) < .5, `${where}: ${(drawn - off).toFixed(2)} m from one tier to the next`);
      const stood = roofAt(chunks, { x: p.x, z: -p.y }, Infinity);
      // (at the foot of a sawtooth's light, either side of it)
      const about = [[0, 0], [.03, 0], [-.03, 0], [0, .03], [0, -.03]].map(([x, y]) => drawnOver(near, p.x + x, p.y + y));
      if (kind !== 'flat' && kind !== 'odd') assert.ok(about.some(h => Math.abs(stood - h) < .4), `${where}: stood on at ${stood.toFixed(2)}, drawn at ${drawn.toFixed(2)}`);
    }
  }
});

test('a pitched roof has eaves out over the street, and its ridge is no higher than next door is told', () => {
  let flush = 0;
  for (const kind of ['hip', 'gable', 'bent', 'skirt', 'mansard']) for (const b of some(kind, 8)) {
    const near = raise(b, false), i = b.street.findIndex((street, k) => street && lengthOf(b.footprint, k) > 4);
    if (i < 0) continue;
    const p = b.footprint[i], q = b.footprint[(i + 1) % b.footprint.length], l = lengthOf(b.footprint, i), m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, out = { x: (q.y - p.y) / l, y: -(q.x - p.x) / l };
// (a crooked outline can have none that fit it: its roof is flush with its walls)
    if (!(drawnOver(near, m.x + out.x * .2, m.y + out.y * .2) > near.lowerTop - .1)) { flush++; continue; }
    const ridge = Math.max(...near.own.map(solid => solid.ridge ?? solid.top));
    assert.ok(ridge - near.lowerTop > 1 && ridge - near.lowerTop < b.rise + .4, `${kind}: ${(ridge - near.lowerTop).toFixed(2)} m, planned ${b.rise.toFixed(2)}`);
  }
  assert.ok(flush <= 3, `${flush} roofs with no eaves`);
});

test('a sawtooth roof\'s lights look north, and each tooth is a wall to someone at its foot', () => {
  const [r, g, bl] = (() => { const s = new Surface(); s.face(0, 0, 0, 1, 0, 0, 0, 1, 0, GLAZING); return s.colors.slice(0, 3); })();
  for (const b of some('sawtooth', 4)) {
    const { c, chunk, lowerTop } = raise(b, false), n = c.bodies.normals, k = c.bodies.colors;
    let lights = 0;
    for (let o = 0; o < n.length; o += 9) if (Math.abs(k[o] - r) + Math.abs(k[o + 1] - g) + Math.abs(k[o + 2] - bl) < 1e-6) { lights++; assert.ok(n[o + 2] < 0, 'looks north'); }
    const teeth = c.features.colliders.filter(solid => solid.under !== undefined && !solid.clutter);
    assert.ok(lights >= 4 && teeth.length === lights / 2);
    for (const tooth of teeth) {
      const heights = tooth.corners.map(p => roofSurface(tooth, p));
      assert.ok(Math.max(...heights) - Math.min(...heights) > 2, 'it slopes');
      assert.equal(roofAt([{ ...chunk, features: { colliders: [tooth] } }], { x: tooth.x, z: tooth.z }, lowerTop + .2), -Infinity, 'out of a step\'s reach from below');
    }
  }
});

test('the helicopter sets down on a mansard\'s deck, not on what stands there', () => {
  let landed = 0;
  for (const b of some('mansard', 10)) {
    const { chunk, lowerTop } = raise(b, false), solids = chunk.features.colliders, clutter = solids.filter(solid => solid.clutter);
    for (const p of spots(b.footprint, 2.3)) {
      const feet = [[0, 0], [.9, 1.2], [-.9, 1.2], [.9, -1.2], [-.9, -1.2]].map(([x, z]) => ({ x: p.x + x, z: -p.y + z })), top = roofUnder([chunk], feet, Infinity, true);
      if (top === -Infinity) continue;
      // (or on the flat step a tall deco block has in the middle of it)
      const over = top - (lowerTop + .14 + b.rise);
      assert.ok(Math.abs(over) < .05 || (b.type === 'deco' && over > 2 && over < 3.2), `at its deck: ${over.toFixed(2)} m over it`);
      landed++;
    }
    assert.ok(clutter.every(solid => solid.under >= lowerTop - 1), 'nothing on the roof is a wall down in the street');
  }
  assert.ok(landed > 10);
});

// Open ground at the pavement's height, however far
const OPEN = { grid: true, frame: () => ({ angle: 0, scale: 1 }), position: (s, u, y = G) => ({ x: u, y, z: -s }), height: () => G, water: () => false, bounds: () => [-1e9, 1e9], nearestLane: (s, u, heading) => ({ s, u, heading }) };
function flown(kind) {
  const scene = new THREE.Scene(), vehicle = new DrivingController(OPEN, { s: 0, u: 0, heading: 0 }, kind);
  vehicle.freeDriving = true; scene.add(vehicle.car);
  return vehicle;
}
test('someone on foot walks a roof as it lies, over its ridge and round what stands on it, and never through it', () => {
  const vehicle = flown('sedan');
  let walked = 0;
  vehicle.stepOut();
  try {
    for (const kind of ['hip', 'gable', 'bent', 'skirt', 'mansard', 'sawtooth', 'vault']) for (const b of some(kind, 3)) {
      const near = raise(b, false), chunks = new Map([[0, near.chunk]]), outline = [...b.footprint, b.footprint[0]], start = spots(b.footprint, 2.6).find((p, _, all) => distanceToPolyline(p, outline) > 1.5 && !near.c.features.colliders.some(solid => solid.clutter && insidePolygon(p, solid.corners.map(q => ({ x: q.x, y: -q.z }))))) ?? null;
      if (!start) continue;
      vehicle.scenery = chunks;
      for (let way = 0; way < 4; way++) {
        vehicle.s = start.y; vehicle.u = start.x; vehicle.walker.takeOver(roofAt([near.chunk], { x: start.x, z: -start.y }, Infinity));
        const a = way * Math.PI / 2 + .3;
        for (let i = 0; i < 120 * 4; i++) {
          const { u, s } = vehicle;
          vehicle.update(1 / 120, { walk: { x: Math.cos(a), z: Math.sin(a) } });
          collideScenery(vehicle, chunks, 1 / 120);
          walked += Math.hypot(vehicle.u - u, vehicle.s - s);
          const p = { x: vehicle.u, y: vehicle.s };
          if (!insidePolygon(p, b.footprint) || distanceToPolyline(p, outline) < .4) break;
          assert.ok(vehicle.groundedPosition.y > near.lowerTop - .5, `${kind} at ${b.lot.centre.x.toFixed(0)},${b.lot.centre.y.toFixed(0)}: through the roof at ${p.x.toFixed(1)},${p.y.toFixed(1)}`);
        }
      }
    }
    assert.ok(walked > 100, `${walked.toFixed(0)} m walked`);
  } finally { vehicle.disposeModel(); }
});
test('the helicopter comes down on a pitched roof at its ridge, and on a mansard\'s deck', () => {
  const vehicle = flown('helicopter');
  let landings = 0;
  try {
    for (const kind of ['gable', 'skirt', 'mansard']) for (const b of some(kind, 3)) {
      const near = raise(b, false), chunks = new Map([[0, near.chunk]]), clutter = near.c.features.colliders.filter(solid => solid.clutter).map(solid => solid.corners.map(q => ({ x: q.x, y: -q.z }))), ridge = Math.max(...near.own.map(solid => solid.ridge));
      const p = spots(b.footprint, 1.3).filter(p => clutter.every(ring => distanceToPolyline(p, [...ring, ring[0]]) > 5 && !insidePolygon(p, ring))).sort((p, q) => distanceToPolyline(q, [...b.footprint, b.footprint[0]]) - distanceToPolyline(p, [...b.footprint, b.footprint[0]]))[0];
      if (!p || distanceToPolyline(p, [...b.footprint, b.footprint[0]]) < 3.6) continue;
      vehicle.scenery = chunks; vehicle.s = p.y; vehicle.u = p.x; vehicle.pilot.takeOver(0, 0, ridge + 6);
      for (let i = 0; i < 120 * 12 && !(i > 200 && vehicle.pilot.landed); i++) { vehicle.update(1 / 120, { descend: true }); collideScenery(vehicle, chunks, 1 / 120); }
      assert.ok(vehicle.pilot.landed && Math.abs(vehicle.groundedPosition.y - ridge) < .1, `${kind}: down at ${vehicle.groundedPosition.y.toFixed(2)}, its ridge ${ridge.toFixed(2)}`);
      landings++;
    }
    assert.ok(landings >= 3, `${landings} landings`);
  } finally { vehicle.disposeModel(); }
});

// A street front in a bend, and an L round a corner
const arc = (r, from, to, n) => Array.from({ length: n + 1 }, (_, i) => { const a = from + (to - from) * i / n; return { x: Math.cos(a) * r, y: Math.sin(a) * r }; });
test('a gable follows a bent front, and an L is roofed by slopes in one plane each', () => {
  const bent = [...arc(30, 0, .6, 5), ...arc(42, 0, .6, 5).reverse()].reverse(), street = bent.map((_, i) => i < 5);
  const corners = fourCorners(bent);
  assert.equal(corners?.length, 4);
  const side = eavesSide(bent, street, corners);
  assert.ok(side >= 0);
  const rows = ridgeRows(bent, corners, side);
  assert.ok(rows.length >= 6 && rows.every(({ p, q, r }) => Math.abs(Math.hypot(p.x - q.x, p.y - q.y) - 12) < .4 && Math.abs(Math.hypot(r.x, r.y) - 36) < .4), 'its ridge halfway round the bend');
  const ell = [[0, 0], [24, 0], [24, 11], [11, 11], [11, 26], [0, 26]].map(([x, y]) => ({ x, y })), closed = [false, true, false, false, true, false];
  assert.equal(fourCorners(ell), null);
  const run = skirtRun(ell, closed, 5);
  assert.ok(run > 3 && run <= 5, `${run}`);
  const c = cell(false), roof = new RoofFaces(c), made = skirtRoof(c, roof, ell, { y0: 10, run, rise: 3, closed, tile: '#a35f4a', wall: '#ffffff' });
  assert.ok(calcPolygonArea(made.points) > 20 && made.points.some(p => Math.abs(p.x - 24) < 1e-9), 'up against the next lot\'s wall');
  // (each slope as steep as the rest)
  const n = c.bodies.normals;
  for (let o = 0; o < n.length; o += 9) assert.ok(Math.abs(n[o + 1]) < 1e-6 || Math.abs(n[o + 1] - run / Math.hypot(run, 3)) < 1e-6);
});

test('a roof\'s faces are stood on where they are, the highest where they lap, and its eaves where there are none', () => {
  const c = cell(false), roof = new RoofFaces(c), solid = { top: 10 };
  roof.quad({ x: 0, y: 0 }, 10, { x: 8, y: 0 }, 10, { x: 8, y: 4 }, 12, { x: 0, y: 4 }, 12, '#a35f4a');
  roof.quad({ x: 0, y: 8 }, 10, { x: 8, y: 8 }, 10, { x: 8, y: 4 }, 12, { x: 0, y: 4 }, 12, '#a35f4a');
  roof.stand([solid], 10);
  assert.equal(solid.ridge, 12);
  for (const [x, y, h] of [[4, 0, 10], [4, 2, 11], [1, 4, 12], [7, 6, 11], [4, 20, 10]]) assert.ok(Math.abs(roofSurface(solid, { x, z: -y }) - h) < 1e-4, `${x},${y}`);
});

test('a gable front climbs to its middle and stands over the roof behind it', () => {
  for (const kind of ['steps', 'neck', 'plain']) for (const half of [2.6, 3.8, 5.6]) {
    const slope = .68, points = gableProfile(kind, half, 0, half * slope, slope);
    points.forEach(([x, y], i) => { if (i) assert.ok(x <= points[i - 1][0] + 1e-9 && y >= points[i - 1][1] - 1e-9, `${kind} ${half}`); });
    assert.deepEqual([points[0][0], points.at(-1)[0]], [half, 0]);
    for (let i = 1; i < points.length; i++) assert.ok(points[i][1] >= (half - points[i][0]) * slope + .1, `${kind} ${half}: the roof shows over it`);
  }
});

test('a mansard has the same dormers from afar', () => {
  let dormers = 0;
  for (const b of some('mansard', 40)) {
    const near = raise(b, false).c.glass, far = raise(b, true).c.glass;
    assert.equal(far, near, `${b.district}: ${far} windows in the roof far off and ${near} close to`);
    dormers += near;
  }
  assert.ok(dormers > 20, `${dormers} dormers`);
});
