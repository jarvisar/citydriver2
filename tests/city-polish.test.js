import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCityBuildingSteps, wallHasOutlook, shopFront, groundFloor, facadeRuns, runJoins, planLot, cityLot, wallPainting, VENUE_WALLS } from '../src/world/city-buildings.js';
import { edgeFacade, edgeWindows, shopAwning, cornice } from '../src/world/city-building-parts.js';
import { CityChunk } from '../src/world/citydriver-world.js';
import { seededRandom } from '../src/world/route.js';
import { Surface } from '../src/world/surface.js';
import { PAVEMENT_LEVEL } from '../src/world/city-route.js';
import { CITY } from '../src/world/city.js';
import { cityMedians } from '../src/world/city-medians.js';
import { calcPolygonArea, insidePolygon, distanceToPolyline } from '../src/mapgen/polygon-util.js';
import { intersection, region } from '../src/mapgen/booleans.js';
import { buildLandmark } from '../src/world/city-landmarks.js';
import { cityPlaces, placeForLot } from '../src/city-exploration.js';
import { TALL_PLACES } from '../src/world/city-places.js';
import { cityTrees, parkedCars } from '../src/world/city-assets.js';
import { buildHedge } from '../src/world/city-detail-assets.js';
import { buildMonument } from '../src/world/city-monuments.js';
import { daylight } from '../src/world/city-glass.js';

const rectangle = (x, y, w, h) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];

test('a curved front keeps its bays between its bends, with one pilaster at each', () => {
  // Eight 7.3 m walls round a 40 m radius (a 10.5 degree turn at each bend),
  // closed off behind by a long straight back wall
  const arc = Array.from({ length: 9 }, (_, k) => { const a = -.73 + k * .1825; return { x: Math.sin(a) * 40, y: Math.cos(a) * 40 }; });
  const ring = [...arc, { x: arc[8].x, y: -10 }, { x: arc[0].x, y: -10 }], n = ring.length;
  const runs = facadeRuns(ring, k => k < 8, () => true);
  assert.ok(runs.slice(0, 8).every(run => run && Math.abs(run.length - runs[0].length) < 1e-9), 'the curved walls share one run');
  assert.equal(runs[8], undefined, 'a wall turning a corner starts no run');
  for (const type of ['deco', 'pavilion', 'apartment']) {
    const pilasters = [], windows = [];
    for (let i = 0; i < 8; i++) {
      const c = { distant: false, bodies: new Surface(), materials: {}, item() {},
        box(x, y, s, w, h, d, colour, kind) { if (kind === 'glass') windows.push({ x, s, w, wall: i, f }); else if (h > 6 && w < 1) pilasters.push({ x, s }); } };
      const f = edgeFacade(c, ring[i], ring[(i + 1) % n]);
      f.street = true; f.run = runs[i];
      edgeWindows(c, { type, variation: 0, accent: '#386f73' }, f, PAVEMENT_LEVEL + 5.4, 3, seededRandom(i));
    }
    for (const [i, a] of pilasters.entries()) for (const b of pilasters.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.s - b.s) > 1, `${type}: two pilasters side by side at a bend`);
    // One floor's windows, in order round the curve, evenly spaced
    const floor = windows.filter((w, k) => windows.findIndex(v => Math.hypot(v.x - w.x, v.s - w.s) < .01) === k)
      .map(w => ({ ...w, angle: Math.atan2(w.x, w.s) })).sort((a, b) => a.angle - b.angle);
    const gaps = floor.slice(1).map((w, k) => Math.hypot(w.x - floor[k].x, w.s - floor[k].s)).sort((a, b) => a - b), median = gaps[gaps.length >> 1];
    assert.ok(floor.length >= 10, `${type}: windows all round the curve`);
    assert.ok(gaps[0] > median * .6 && gaps.at(-1) < median * 1.5, `${type}: bays keep near one spacing round the bends (${gaps[0].toFixed(2)} to ${gaps.at(-1).toFixed(2)} m)`);
    // (no pane runs round a bend)
    for (const w of floor) assert.ok(Math.abs(w.f.local(w.x, w.s).offset) + w.w / 2 <= w.f.span / 2 + 1e-6, `${type}: a window across a bend`);
  }
});

test('a front round a street\'s curve, drawn in 2 m chords, has its shop or its windows on every chord', () => {
  // (seed 2024: towers on a curved corner stood blank all the way up, each 2 m
  // wall too short for windows, and on seed 2 shops on Old town's winding streets,
  // no wall of them 5 m long, stood on a bare base with a door and no shop)
  const arc = Array.from({ length: 11 }, (_, k) => { const a = -.5 + k * .1; return { x: Math.sin(a) * 20, y: Math.cos(a) * 20 }; });
  const ring = [...arc, { x: arc[10].x, y: -8 }, { x: arc[0].x, y: -8 }], n = ring.length, street = ring.map((p, i) => i < 10);
  const runs = facadeRuns(ring, k => street[k], k => street[k]), joins = runJoins(ring, runs);
  assert.ok(runs.slice(0, 10).every(Boolean), 'the chords make one run');
  for (const shopfront of [true, false]) {
    const fascias = new Map(), glass = [];
    for (let i = 0; i < 10; i++) {
      const c = { distant: false, bodies: new Surface(), materials: {}, item() {},
        box(x, y, s, w, h, d, colour, kind) {
          if (kind === 'glass') glass.push({ i, y, w, span: f.span });
          else if (colour === '#386f73' && Math.abs(h - 1.57) < .01) fascias.set(i, w);
        } };
      const f = edgeFacade(c, ring[i], ring[(i + 1) % n]);
      f.street = true; f.run = runs[i]; f.joins = joins[i];
      groundFloor(c, { type: 'brick', variation: 0, accent: '#386f73', shopfront }, f, 5.4, false, seededRandom(i));
    }
    if (shopfront) {
      for (let i = 0; i < 10; i++) {
        assert.ok(fascias.has(i), `no fascia over chord ${i}`);
        assert.ok(glass.some(g => g.i === i), `no shop window on chord ${i}`);
      }
      // (over each bend the fascia runs on to meet the next chord's)
      for (let i = 1; i < 9; i++) assert.ok(fascias.get(i) > 2, `the fascia over chord ${i} stops short of its bends`);
    } else {
      const ground = glass.filter(g => g.y < PAVEMENT_LEVEL + 4);
      // (a bay every 5 m or so, as on the floors above)
      assert.ok(ground.length >= 4, `${ground.length} ground-floor windows round 20 m of curve`);
      for (const g of ground) assert.ok(g.w <= g.span, 'a window wider than its chord');
    }
  }
});

test('a wall with open ground before it has windows there, and none toward the building next door', () => {
  const world = { east: 0, start: 0 }, blocks = Map.groupBy(CITY.lots.map((_, index) => cityLot(index)), lot => lot.block);
  let backs = 0, partly = 0;
  for (const [block, lots] of blocks) {
    if (block % 3) continue;
    const plans = lots.map(lot => planLot(world, lot)), built = plans.map((b, k) => b.kind === 'building' ? b.footprint : b.kind === 'landmark' ? lots[k].polygon : null);
    plans.forEach((b, k) => {
      if (b.kind !== 'building') return;
      b.footprint.forEach((a, i) => {
        const q = b.footprint[(i + 1) % b.footprint.length], length = Math.hypot(q.x - a.x, q.y - a.y), others = built.filter((ring, j) => ring && j !== k);
        const at = (t, out) => ({ x: a.x + (q.x - a.x) * t + (q.y - a.y) / length * out, y: a.y + (q.y - a.y) * t - (q.x - a.x) / length * out });
        if (b.back[i]) { backs++; assert.ok(b.windows[i] && !others.some(ring => insidePolygon(at(.5, 2.5), ring)), 'a back with windows looks out'); }
        if (b.gaps[i]) {
          partly++;
          assert.ok(!b.windows[i] && !b.street[i]);
          for (const [from, to] of b.gaps[i]) {
            assert.ok(from >= -length / 2 && to <= length / 2 + 1e-6 && to - from > 4.5);
            for (const t of [.25, .5, .75]) assert.ok(!others.some(ring => insidePolygon(at((from + (to - from) * t) / length + .5, 2.5), ring)), 'windows over open ground only');
          }
        } else if (!b.windows[i] && length > 12) {
          // (nothing left bare that is clear from end to end)
          const open = [.1, .3, .5, .7, .9].every(t => [.9, 2, 3].every(out => ![...others, b.footprint].some(ring => insidePolygon(at(t, out), ring))));
          assert.ok(!open, `a bare wall ${length.toFixed(0)} m long over open ground at ${a.x.toFixed(0)},${a.y.toFixed(0)}`);
        }
      });
    });
  }
  assert.ok(backs > 60 && partly > 60, `${backs} backs, ${partly} walls partly open`);
});

test('a party wall is painted only on the band clear of the house next door, over its ground floor and under its cornice', () => {
  const world = { east: 0, start: 0 }, lots = CITY.lots.map((polygon, index) => cityLot(index));
  const byIndex = new Map(lots.map(lot => [lot.index, lot])), wallTop = b => (b.type === 'warehouse' ? 4.8 : b.domestic ? 3.6 : 5.4) + b.setbackFloors * 3.6;
  let painted = 0, ads = 0;
  for (const lot of lots.filter((lot, k) => k % 3 === 0)) {
    const b = planLot(world, lot);
    if (b.kind !== 'building') continue;
    const ring = b.footprint, top = wallTop(b);
    for (let i = 0; i < ring.length; i++) {
      if (b.street[i] || b.windows[i]) continue;
      const paint = wallPainting(world, b, ring, i, top);
      if (!paint) continue;
      painted++; ads += paint.ad;
      const a = ring[i], q = ring[(i + 1) % ring.length], length = Math.hypot(q.x - a.x, q.y - a.y);
      const probe = { x: (a.x + q.x) / 2 + (q.y - a.y) / length * 1.2, y: (a.y + q.y) / 2 - (q.x - a.x) / length * 1.2 };
      const other = lots.find(o => o.index !== lot.index && o.block === lot.block && insidePolygon(probe, o.polygon));
      const next = other ? planLot(world, byIndex.get(other.index)) : null;
      // (over a venue next door, only above its walls)
      if (next?.kind === 'landmark') assert.ok(paint.bottom >= VENUE_WALLS[placeForLot(other.index).type] + .8, `painted below a venue's walls at ${lot.centre.x.toFixed(0)},${lot.centre.y.toFixed(0)}`);
      if (next?.kind === 'building') assert.ok(paint.bottom >= wallTop(next) + .8, `painted below the neighbor's roof at ${lot.centre.x.toFixed(0)},${lot.centre.y.toFixed(0)}`);
      assert.ok(paint.bottom >= (b.domestic ? 3.6 : 5.4) - .7 && paint.ceiling <= top - .9 && paint.ceiling - paint.bottom >= 3.2, 'over the ground floor and under the cornice');
    }
  }
  assert.ok(painted > 50 && ads > 15 && painted - ads > 15, `${painted} walls painted, ${ads} with adverts`);
});

test('a cornice never reaches past its lot, where the neighbor\'s is', () => {
  // (seeds 3113444836 and 8675309: two neighbors' cornices overlapped in the
  // 20 cm between their walls, their tops flickering through each other)
  const ring = rectangle(0, 0, 12, 10), lot = rectangle(-.1, -1.5, 12.2, 13), top = 20, bodies = new Surface();
  cornice(bodies, ring, top, '#ffffff', '#777777', '#999999', .65, [], () => .32, lot);
  const p = bodies.positions, band = [];
  for (let i = 0; i < p.length; i += 3) if (p[i + 1] > top - .31 && p[i + 1] < top + .13) band.push({ x: p[i], y: -p[i + 2] });
  assert.ok(band.length && band.every(q => q.x > -.1 - 1e-6 && q.x < 12.1 + 1e-6), 'past a side lot line');
  // (and it still overhangs the front and back, where the lot has room)
  assert.ok(band.some(q => Math.abs(q.y + .32) < 1e-6) && band.some(q => Math.abs(q.y - 10.32) < 1e-6), 'no overhang front and back');
});

test('the streets\' tiles keep to their squares: a long face is drawn with the other long ones', () => {
  // (seed 39: faces up to a whole tile across swelled a tile's bounding
  // sphere half as big again, and a view took in more tiles than it showed)
  const surface = new Surface(), size = 480;
  for (let x = 0; x < 1440; x += 40) for (let y = 0; y < 1440; y += 40) surface.flat({ x, y }, { x: x + 30, y }, { x, y: y + 30 }, 24, '#777777');
  surface.flat({ x: 100, y: 100 }, { x: 350, y: 100 }, { x: 100, y: 110 }, 24, '#777777');
  const tiles = surface.tiles(size), across = (g, i) => { const p = g.attributes.position.array; return Math.max(Math.abs(p[i] - p[i + 3]), Math.abs(p[i] - p[i + 6]), Math.abs(p[i + 3] - p[i + 6])); };
  const wide = tiles.filter(g => [...Array(g.attributes.position.count / 3).keys()].some(f => across(g, f * 9) > size / 4));
  assert.equal(wide.length, 1, 'the long face in one group of its own kind');
  assert.equal(wide[0].attributes.position.count, 3);
  for (const g of tiles) if (g !== wide[0]) assert.ok(g.boundingSphere.radius < size * Math.SQRT1_2 + size / 8, `a tile ${g.boundingSphere.radius.toFixed(0)} m round`);
});

test('projecting facade courses leave domestic, lobby and loading thresholds clear', () => {
  for (const distant of [false, true]) for (const type of ['townhouse', 'brick', 'apartment', 'warehouse', 'office']) for (const primary of [false, true]) for (const variation of [0, 1]) {
    const pieces = [], c = { distant, bodies: new Surface(), materials: {}, item() {},
      box(x, y, s, w, h, d, colour) { pieces.push({ x, y, s, w, h, d, colour }); } };
    const f = edgeFacade(c, { x: 0, y: 0 }, { x: 24, y: 0 });
    groundFloor(c, { type, variation, accent: '#386f73', shopfront: false }, f, type === 'townhouse' ? 3.6 : 5.4, primary, seededRandom(1));
    const courses = pieces.filter(p => p.colour === '#d5c19e' || p.colour === '#939b98');
    const openings = type === 'warehouse' ? [[12, 8], ...(primary ? [[12 + (variation ? 1 : -1) * 6, 1.05]] : [])]
      : type === 'office' ? primary ? [[12, 2.4]] : [] : [[12 + (primary ? 0 : 7.2 * (variation ? 1 : -1)), 1.15]];
    assert.ok(courses.length, 'keep the stone footing beside the entrances');
    for (const [x, width] of openings) for (const p of courses) {
      assert.ok(p.x + p.w / 2 <= x - width / 2 || p.x - p.w / 2 >= x + width / 2, `${type}: no raised strip across the doorway`);
    }
    assert.equal(f.clear.length, 0, 'temporary threshold cuts do not remove the door or the upper windows');
  }
});

test('metal loading shutters fill their opening once, down to the pavement at both detail levels', () => {
  for (const distant of [false, true]) for (const variation of [0, 1, 2]) for (const span of [10, 24]) {
    const c = { distant, bodies: new Surface(), materials: {}, box() {}, item() {} };
    const f = edgeFacade(c, { x: 0, y: 0 }, { x: span, y: 0 });
    groundFloor(c, { type: 'warehouse', variation, accent: '#386f73' }, f, 5.4, true, seededRandom(1));
    const p = c.bodies.positions, width = Math.min(8, span * .5);
    let area = 0, low = Infinity, high = -Infinity;
    for (let i = 0; i < p.length; i += 9) {
      if (![2, 5, 8].every(k => Math.abs(p[i + k] - .22) < 1e-8)) continue;
      area += Math.abs((p[i + 3] - p[i]) * (p[i + 7] - p[i + 1]) - (p[i + 6] - p[i]) * (p[i + 4] - p[i + 1])) / 2;
      for (let j = 0; j < 9; j += 3) {
        assert.ok(Math.abs(p[i + j] - span / 2) <= width / 2 + 1e-8);
        low = Math.min(low, p[i + j + 1]); high = Math.max(high, p[i + j + 1]);
      }
    }
    assert.ok(Math.abs(low - PAVEMENT_LEVEL) < 1e-8 && Math.abs(high - PAVEMENT_LEVEL - 3.05) < 1e-8);
    assert.ok(Math.abs(area - width * 3.05) < 1e-8, 'solid panels and seams cover the opening without layered faces');
  }
});

test('office lobby glazing leaves a real opening for two framed door leaves', () => {
  for (const distant of [false, true]) for (const span of [12, 20, 27]) for (const primary of [false, true]) {
    // (a lobby lit after dark marks its panes' colors: see city-glass.js)
    const pieces = [], panes = [], c = { distant, bodies: new Surface(), materials: {},
      box(x, y, s, w, h, d, colour, kind) { pieces.push({ x, y, w, h, colour }); if (kind === 'glass') panes.push({ x, y, w, h, colour: daylight(colour) }); },
      item(key, geometry, material, p, scale, colour) { if (key === 'distant-glass') panes.push({ x: p[0], y: p[1], w: scale[0], h: scale[1], colour: daylight(colour) }); } };
    groundFloor(c, { type: 'office', variation: 0 }, edgeFacade(c, { x: 0, y: 0 }, { x: span, y: 0 }), 5.4, primary, seededRandom(1));
    const doors = panes.filter(p => p.colour === '#2f4b55');
    assert.equal(doors.length, primary ? 2 : 0, 'only the main frontage has an entrance');
    for (const door of doors) {
      assert.ok(Math.abs(door.y - door.h / 2 - PAVEMENT_LEVEL) < 1e-8, 'door reaches its threshold');
      for (const pane of panes.filter(p => p.colour === '#5e8a9a')) {
        const overlapX = Math.min(door.x + door.w / 2, pane.x + pane.w / 2) - Math.max(door.x - door.w / 2, pane.x - pane.w / 2);
        const overlapY = Math.min(door.y + door.h / 2, pane.y + pane.h / 2) - Math.max(door.y - door.h / 2, pane.y - pane.h / 2);
        assert.ok(overlapX <= 1e-8 || overlapY <= 1e-8, 'the facade pane does not continue behind the door');
      }
    }
    if (primary) for (const p of pieces.filter(p => p.colour === '#b6c9c8' && p.h > 3)) {
      assert.ok(Math.abs(p.x - span / 2) - p.w / 2 >= 1.34 - 1e-8 || p.y - p.h / 2 >= PAVEMENT_LEVEL + 2.75 - 1e-8, 'full-height mullions stop at the doorway');
    }
  }
});

test('residential door panels tile one opaque face from the doorstep to the head at both detail levels', () => {
  for (const distant of [false, true]) for (const variation of [0, 1, 2, 3]) for (const base of [3.6, 5.4]) {
    const c = { distant, bodies: new Surface(), materials: {}, box() {}, item() {} };
    const f = edgeFacade(c, { x: 0, y: 0 }, { x: 20, y: 0 });
    groundFloor(c, { type: 'townhouse', variation, accent: '#386f73' }, f, base, true, seededRandom(1));
    const p = c.bodies.positions, bottom = PAVEMENT_LEVEL + .12, top = PAVEMENT_LEVEL + (base > 4 ? 2.6 : 2.3);
    let area = 0, low = Infinity, high = -Infinity;
    for (let i = 0; i < p.length; i += 9) {
      if (![2, 5, 8].every(k => Math.abs(p[i + k] - .21) < 1e-8)) continue;
      area += Math.abs((p[i + 3] - p[i]) * (p[i + 7] - p[i + 1]) - (p[i + 6] - p[i]) * (p[i + 4] - p[i + 1])) / 2;
      for (let j = 0; j < 9; j += 3) {
        assert.ok(Math.abs(p[i + j] - 10) <= .575 + 1e-8, 'panels stay inside the jambs');
        low = Math.min(low, p[i + j + 1]); high = Math.max(high, p[i + j + 1]);
      }
    }
    assert.ok(Math.abs(low - bottom) < 1e-8 && Math.abs(high - top) < 1e-8, 'the leaf meets the doorstep and head');
    assert.ok(Math.abs(area - 1.15 * (top - bottom)) < 1e-8, 'panels and rails fill the opening once, without layered backing faces');
  }
});

test('refined tree crowns fit existing planting clearances and parked tires retain road contact', () => {
  for (const tree of cityTrees) {
    const g = tree.leaves, p = g.attributes.position;
    assert.ok((g.index?.count ?? p.count) / 3 <= 88, 'a crown stays a small shared mesh');
    for (let i = 0; i < p.count; i++) {
      assert.ok(Math.hypot(p.getX(i), p.getZ(i)) <= .52, 'crowns fit the street planner clearance');
      assert.ok(p.getY(i) > .27 && p.getY(i) < 1.26, 'keep headroom and the established tree height');
    }
  }
  for (const { paint, trim } of Object.values(parkedCars)) {
    paint.computeBoundingBox(); trim.computeBoundingBox();
    assert.ok(Math.abs(trim.boundingBox.min.y) < 1e-6, 'tires touch the road at model zero');
    assert.ok(paint.boundingBox.min.y > 0, 'the body sits above the tires');
  }
});

test('windows can overlook open ground but not neighboring plots or the return of a concave building', () => {
  const building = rectangle(0, 0, 20, 15);
  assert.ok(wallHasOutlook(building, 1, []), 'an exposed side has an outlook');
  assert.ok(wallHasOutlook(building, 1, [rectangle(24, 0, 20, 15)]), 'a wide gap admits windows');
  assert.equal(wallHasOutlook(building, 1, [rectangle(20.2, 0, 20, 15)]), false, 'a party wall stays blank');
  assert.equal(wallHasOutlook(building, 1, [rectangle(22, 11, 20, 4)]), false, 'the whole face needs clearance, not just its center');
  assert.equal(wallHasOutlook(building, 1, [rectangle(22, 7, .2, .2)]), false, 'a narrow intrusion between samples is still found');
  const courtyard = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 15 }, { x: 12, y: 15 }, { x: 12, y: 5 }, { x: 10, y: 5 }, { x: 10, y: 15 }, { x: 0, y: 15 }];
  assert.equal(wallHasOutlook(courtyard, 3, []), false, 'a tight return of the same building blocks the outlook');
});

// Exercise the rendering entry point with different chunk origins and random
// histories: the same physical tree must keep its silhouette at a LOD handover.
const tree = (east, start, x, s, distant, seed) => {
  const items = [], c = { east, start, distant, random: seededRandom(seed), materials: {}, features: {},
    item(key, geometry, material, position, scale, colour, yaw) { items.push({ key, scale, colour, yaw }); }, box() {}, post() {}, knockable() {} };
  CityChunk.prototype.tree.call(c, x, s, 8);
  return items.find(item => item.key.startsWith('tree-crowns-'));
};
test('tree shape, color and orientation belong to its world position at every detail level', () => {
  const detail = tree(160, -320, 30, 40, false, 1);
  assert.deepEqual(tree(160, -320, 30, 40, true, 937), detail);
  assert.deepEqual(tree(0, 0, 190, -280, false, 832), detail);
  const neighbours = Array.from({ length: 12 }, (_, i) => tree(160, -320, 30 + i * 18, 40, false, 1));
  assert.ok(new Set(neighbours.map(t => t.yaw)).size > 8, 'a row does not repeat the same orientation');
  assert.ok(neighbours.every(t => t.scale[0] <= 8 * 1.06 && t.scale[2] === t.scale[0]), 'rotation keeps the existing crown clearance');
});

// A lot's building as its cell builds it, its boxes recorded: { boxes, bodies, plan }
const cell = { x: 0, y: 0 };
function built(index, distant = false) {
  const lot = cityLot(index), boxes = [], bodies = new Surface(), nothing = () => {};
  const c = { distant, bodies, materials: {}, east: cell.x, start: cell.y, lots: [lot], batches: new Map(), features: { buildings: [], colliders: [], shopLights: [] },
    box(x, y, s, w, h, d, colour, kind) { boxes.push({ x, y, s, w, h, d, colour, kind }); }, *structureSteps(x, s, steps) { return yield* steps; }, rigid(x, s, build) { return build(); }, solid: () => ({}),
    polygonSolid: () => ({}), item: nothing, tree: nothing, post: nothing, polygon: nothing, signFace: nothing, doubleSign: nothing, lay: nothing };
  for (const _ of buildCityBuildingSteps(c)) void _;
  return { boxes, bodies };
}

test('a deco block\'s piers and a pavilion\'s fins stand on the ground, or on the hood over a door', () => {
  const depth = { deco: .4, pavilion: .85 }, seen = { deco: 0, pavilion: 0 };
  for (let i = 0; i < CITY.lots.length && Math.min(seen.deco, seen.pavilion) < 12; i++) {
    const plan = planLot({ east: 0, start: 0 }, cityLot(i));
    if (plan.kind !== 'building' || !depth[plan.type] || plan.shopfront || plan.court.length || seen[plan.type] >= 12) continue;
    const { boxes } = built(i), base = PAVEMENT_LEVEL + (plan.domestic ? 3.6 : 5.4), hoods = boxes.filter(b => Math.abs(b.h - .22) < 1e-9 && b.w > 1.69);
    const piers = boxes.filter(b => b.d === depth[plan.type] && b.w < .4 && b.h > 3 && b.y - b.h / 2 < base + .01);
    // (a one-story hall has none)
    if (piers.length) seen[plan.type]++;
    for (const pier of piers) {
      const foot = pier.y - pier.h / 2;
      if (Math.abs(foot - PAVEMENT_LEVEL) < 1e-6) continue;
      assert.ok(hoods.some(hood => Math.abs(hood.y + hood.h / 2 - foot) < 1e-6 && Math.hypot(hood.x - pier.x, hood.s - pier.s) < hood.w / 2), `lot ${i}: a pier ends in the air ${(foot - PAVEMENT_LEVEL).toFixed(2)} m up`);
    }
  }
  assert.ok(seen.deco && seen.pavilion);
});

test('a square\'s glasshouse has bars on its ends, inside the arch, and nothing planted behind its glass', () => {
  const boxes = [], c = { distant: false, materials: {}, box(x, y, s, w, h, d, colour, kind) { boxes.push({ x, y, s, w, h, d, kind }); }, item() {}, rigid() {}, tree() { assert.fail('a tree nobody can see'); } };
  buildMonument(c, { kind: 'glasshouse', u: 0, s: 0, yaw: 0, w: 24, d: 12 }, 0, 0);
  for (const end of [-1, 1]) {
    const bars = boxes.filter(b => b.kind === 'solid' && b.w === .14 && b.d === .14 && Math.sign(b.x) === end && Math.abs(b.x) > 11.5 && Math.abs(b.s) < 5);
    assert.equal(bars.length, 4);
    const base = PAVEMENT_LEVEL + 5.4, rise = Math.min(12 * .42, 5.5);
    for (const b of bars) { const over = b.y + b.h / 2 - base; assert.ok(over > .5 && over < rise * Math.sqrt(1 - ((Math.abs(b.s) + .07) / 5.75) ** 2), 'up to the arch and no further'); }
  }
});

test('a parapet starts where its wall ends, with no slit for the sun under it', () => {
  const ring = rectangle(0, 0, 20, 12), court = rectangle(7, 4, 6, 4), top = 30, bodies = new Surface();
  cornice(bodies, ring, top, '#ffffff', '#888888', '#aa5544', .6, [court]);
  const p = bodies.positions, foot = on => { let low = Infinity; for (let i = 0; i < p.length; i += 9) if ([0, 3, 6].every(k => on(p[i + k], -p[i + k + 2]))) low = Math.min(low, p[i + 1], p[i + 4], p[i + 7]); return low; };
  assert.equal(foot((x, y) => Math.abs(y) < 1e-9), top, 'round the outside');
  assert.equal(foot((x, y) => Math.abs(y - 4) < 1e-9 && x > 6.9 && x < 13.1), top, 'and round a courtyard');
});

test('fabric awnings slope outwards, clear heads and signs, and stay cheap from both sides', () => {
  for (const distant of [false, true]) for (const variation of [0, 1, 2, 3]) {
    const c = { distant, bodies: new Surface() }, f = edgeFacade(c, { x: 10, y: 20 }, { x: 18, y: 26 });
    shopAwning(c, f, 0, 7, '#386f73', variation);
    const p = c.bodies.positions, n = c.bodies.normals;
    assert.ok(p.length / 9 <= 48, 'striped fabric replaces 192 box triangles');
    if (!distant) for (const end of [-3.5, 3.5]) assert.ok(Array.from({ length: p.length / 9 }, (_, t) => [0, 3, 6].every(k => Math.abs(f.local(p[t * 9 + k], -p[t * 9 + k + 2]).offset - end) < 1e-8)).some(Boolean), 'its ends are closed');
    let nearest = Infinity, farthest = -Infinity, atWall = 0, atEdge = 0;
    for (let i = 0; i < p.length; i += 3) {
      const local = f.local(p[i], -p[i + 2]), height = p[i + 1] - PAVEMENT_LEVEL;
      assert.ok(Math.abs(local.offset) <= 3.5 + 1e-8 && local.outward > 0 && local.outward < 2);
      assert.ok(height > 2.8 && height < 3.65, 'headroom below and fascia above');
      if (local.outward < nearest - 1e-8) { nearest = local.outward; atWall = height; }
      if (local.outward > farthest + 1e-8) { farthest = local.outward; atEdge = height; }
      else if (Math.abs(local.outward - farthest) < 1e-8) atEdge = Math.max(atEdge, height);
      assert.ok(Math.abs(Math.hypot(n[i], n[i + 1], n[i + 2]) - 1) < 1e-8, 'no degenerate fabric faces');
    }
    assert.ok(atWall > atEdge + .3, 'a visible pitch away from the wall');
    assert.ok(n.some((v, i) => i % 3 === 1 && v > .5) && n.some((v, i) => i % 3 === 1 && v < -.5), 'fabric visible above and below');
  }
});

test('stacked balconies have doors meeting their decks and leave ordinary windows between them', () => {
  for (const variation of [0, 1, 2, 3]) {
    const pieces = [], f = { span: 28, street: true, clear: [], add(x, y, out, w, h, d, colour, kind = 'solid') { pieces.push({ x, y, out, w, h, d, kind }); } };
    edgeWindows({}, { type: 'apartment', variation, accent: '#386f73' }, f, 5, 3, seededRandom(123));
    const decks = pieces.filter(p => p.d === 1.5);
    assert.ok(decks.length >= 3);
    for (const deck of decks) {
      const door = pieces.find(p => ['glass', 'lit'].includes(p.kind) && p.x === deck.x && Math.abs(p.y - p.h / 2 - deck.y - deck.h / 2) < 1e-8);
      assert.ok(door && door.h > 2.4, 'each deck has a full-height door at its surface');
      assert.equal(decks.filter(p => p.x === deck.x).length, 3, 'balconies align through all three stories');
    }
    assert.ok(pieces.some(p => p.d === .48), 'ordinary window bays retain their sills');
  }
});

test('blinds meet the glazing without overlapping it and retain the window random budget', () => {
  for (const distant of [false, true]) for (const type of ['office', 'brick', 'loft', 'apartment']) {
    const pieces = [], f = { span: 28, street: true, clear: [], add(x, y, out, w, h, d, colour, kind = 'solid') { pieces.push({ x, y, out, w, h, d, kind }); } };
    let draws = 0;
    edgeWindows({ distant }, { type, variation: 0, accent: '#386f73' }, f, 5, 3, () => { draws++; return .95; });
    const glass = pieces.filter(p => p.kind === 'glass'), blinds = pieces.filter(p => p.kind === 'inlay');
    assert.equal(draws, glass.length, 'one existing draw per window');
    assert.equal(blinds.length > 0, type !== 'loft', 'industrial windows keep clear glazing');
    for (const blind of blinds) {
      const pane = glass.find(p => p.x === blind.x && Math.abs(p.y + p.h / 2 - (blind.y - blind.h / 2)) < 1e-8);
      assert.ok(pane, 'glazing ends exactly where the blind starts');
      assert.equal(pane.w, blind.w);
      assert.equal(blind.out + blind.d / 2, pane.out + (distant ? 0 : pane.d / 2), 'inserts share the visible glazing plane');
    }
  }
});

test('softened hedges keep the existing footprint and bake into twenty opaque faces', () => {
  const yaw = .7, width = 17, depth = .7, height = .95, bodies = new Surface();
  buildHedge(bodies, 23, PAVEMENT_LEVEL, -31, width, height, depth, '#587745', yaw);
  assert.equal(bodies.positions.length / 9, 20);
  for (let i = 0; i < bodies.positions.length; i += 3) {
    const x = bodies.positions[i] - 23, z = bodies.positions[i + 2] - 31, y = bodies.positions[i + 1] - PAVEMENT_LEVEL;
    const along = x * Math.cos(yaw) - z * Math.sin(yaw), across = x * Math.sin(yaw) + z * Math.cos(yaw);
    assert.ok(Math.abs(along) <= width / 2 + 1e-6 && Math.abs(across) <= depth / 2 + 1e-6);
    assert.ok(y >= -1e-6 && y <= height + 1e-6);
    if (y > height - 1e-6) assert.ok(Math.abs(across) < depth * .4, 'shoulders taper towards the crown');
    assert.ok(Math.abs(Math.hypot(...bodies.normals.slice(i, i + 3)) - 1) < 1e-6);
  }
});

test('shop entrances, glazing, awnings and signs fit narrow, wide and mirrored frontages', () => {
  for (const span of [5, 7.5, 11.9, 12, 18, 32, 55]) for (const variation of [0, 1, 2, 3]) for (const distant of [false, true]) {
    const boxes = [], signs = [], c = { distant, bodies: new Surface(), materials: { glass: {} },
      box(x, y, s, w, h, d, colour, kind) { boxes.push({ x, y, s, w, h, d, colour, kind }); },
      item(key, geometry, material, p, scale, colour) { boxes.push({ x: p[0], y: p[1], s: -p[2], w: scale[0], h: scale[1], colour, kind: 'glass' }); },
      signFace(key, sign, x, y, s, yaw, w, h) { signs.push({ x, y, s, w, h }); }, doubleSign() {} };
    const f = edgeFacade(c, { x: 13, y: 27 }, { x: 13 + span * .6, y: 27 + span * .8 });
    shopFront(c, { type: 'apartment', variation, accent: '#386f73', seed: 41 }, f, 5.4, true);
    const local = boxes.map(p => ({ ...p, offset: f.local(p.x, p.s).offset }));
    const doors = local.filter(p => p.kind === 'glass' && p.y - p.h / 2 < PAVEMENT_LEVEL + .25);
    assert.equal(doors.length, span >= 12 ? 2 : 1, 'one shop door, plus an upstairs entrance where there is room');
    for (const p of local) {
      assert.ok(p.w > 0 && p.h > 0 && Math.abs(p.offset) + p.w / 2 < span / 2 + 1e-8, 'all facade pieces fit');
    }
    for (const door of doors) {
      assert.ok(!local.some(p => p !== door && p.y < PAVEMENT_LEVEL + .75 && Math.abs(p.offset - door.offset) < (p.w + door.w) / 2), 'no display sill crosses a doorway');
    }
    const fascia = local.find(p => p.h > 1 && p.y - p.h / 2 > PAVEMENT_LEVEL + 3.6);
    for (const sign of signs) assert.ok(Math.abs(f.local(sign.x, sign.s).offset - fascia.offset) + sign.w / 2 <= fascia.w / 2, 'the name stays over the shop');
    const p = c.bodies.positions;
    for (let i = 0; i < p.length; i += 3) {
      const offset = f.local(p[i], -p[i + 2]).offset;
      assert.ok(Math.abs(offset - fascia.offset) <= fascia.w / 2 && p[i + 1] < fascia.y - fascia.h / 2, 'fabric stays below its own fascia, clear of the upstairs entrance');
    }
  }
});

test('median lawns stay on land while bridge separators retain their raised footprint', () => {
  const area = pieces => pieces.reduce((sum, p) => sum + calcPolygonArea(p.outer) - p.holes.reduce((n, h) => n + calcPolygonArea(h), 0), 0);
  const water = region([...CITY.seaWater, ...CITY.riverWater]), medians = cityMedians().list;
  let crossings = 0, grass = 0;
  for (const median of medians) {
    // Clipper rounds each new intersection to millimeters at the bank.
    assert.ok(area(intersection(region(median.lawns), water)) < .01, 'no lawn over water');
    if (area(intersection([median.polygon], water)) > 10) crossings++;
    grass += area(median.lawns);
  }
  assert.ok(crossings > 0, 'bridges retain their continuous raised separator');
  assert.ok(grass > 1000, 'the avenues still have lawns');
});

test('every enclosed venue has a doorway and vehicle bays open onto a paved apron', () => {
  // (the ones with their doors at the foot of a tower are checked in tall-gardens.test.js)
  for (const place of cityPlaces().filter(p => p.footprint && !['clock', 'art', 'watertower', 'windmill', 'pagoda'].includes(p.type))) for (const distant of [false, true]) {
    const boxes = [], paving = [], c = { east: 0, start: 0, distant, bodies: new Surface(), materials: { solid: {}, glass: {} }, features: { buildings: [] },
      box(x, y, s, w, h, d, colour, kind) { boxes.push({ x, y, s, w, h, d, colour, kind }); },
      polygon(points, y, depth, colour) { if (colour === '#c9bfa9') paving.push(points.map(([x, y]) => ({ x, y }))); }, polygonSolid() {},
      item(key, geometry, material, p, scale, colour) { if (key === 'distant-glass') boxes.push({ x: p[0], y: p[1], s: -p[2], w: scale[0], h: scale[1], colour, kind: 'glass' }); },
      tree() {}, post() {}, signFace() {}, standingSign() {}, solid() {}, rigid(x, s, fn) { fn(); }, parkedCar() {} };
    buildLandmark(c, { polygon: place.polygon, seed: 123 }, place);
    const site = place.footprint, D = site.depth, edge = [...place.polygon, place.polygon[0]];
    // Follow the actual approach to the edge of an irregular site. A fitted
    // building can stand much farther from that edge than its nominal setback.
    for (const side of [-1, 0, 1]) for (let d = 1; d < 200; d += .5) {
      const along = side * site.width * (['depot', 'firehouse'].includes(place.type) ? .4 : .2);
      const into = -D / 2 - d;
      const p = { x: site.centre.x + site.tx * along + site.nx * into, y: site.centre.y + site.ty * along + site.ny * into };
      // (the paving is clipped to the lot to the millimeter)
      if (!insidePolygon(p, place.polygon) || distanceToPolyline(p, edge) < .01) break;
      assert.ok(paving.some(ring => insidePolygon(p, ring)), `${place.name}: the approach stops ${d.toFixed(1)} m ahead of the building, before reaching the pavement`);
    }
    // (the tall landmarks' ways in are their own: an arch, a glass front, steps of another height. See the tests of their modules.)
    if (TALL_PLACES[place.type]) continue;
    const front = place.type === 'sports' ? D / 2 - Math.max(7, D * .32) : -D / 2 + (place.type === 'observatory' ? D * .1 : place.type === 'garden' ? D * .15 : 0);
    if (['depot', 'firehouse'].includes(place.type)) for (const side of [-1, 1]) {
      const into = front - Math.max(2, site.setback * .6), along = side * site.width * .4;
      const p = { x: site.centre.x + site.tx * along + site.nx * into, y: site.centre.y + site.ty * along + site.ny * into };
      if (insidePolygon(p, place.polygon)) assert.ok(paving.some(ring => insidePolygon(p, ring)), `${place.name}: the outer loading bays need paving too`);
    }
    const doors = boxes.filter(p => p.kind === 'glass' && daylight(p.colour) === '#375563' && p.h > 2.5);
    assert.ok(doors.length, `${place.name} needs a door at ${distant ? 'distant' : 'close'} range`);
    for (const door of doors) {
      const x = door.x - site.centre.x, y = door.s - site.centre.y, into = x * site.nx + y * site.ny;
      assert.ok(into < front - .2 && into > front - .5, `${place.name}: door is visible ahead of its front wall`);
      assert.ok(Math.abs(x * site.tx + y * site.ty) + door.w / 2 < site.width / 2, 'door fits within the facade');
      const bottom = door.y - door.h / 2 - PAVEMENT_LEVEL;
      assert.ok(Math.abs(bottom - .1) < 1e-8 || Math.abs(bottom - .8) < 1e-8, 'door meets the forecourt or portico landing');
    }
  }
});
