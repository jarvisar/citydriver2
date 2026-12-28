import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CITY, cityStyleDistrict } from '../src/world/city.js';
import { cityJumps, inJumpZone, inJumpRow } from '../src/world/city-jumps.js';
import { cityParks } from '../src/world/city-parks.js';
import { CitydriverWorld } from '../src/world/citydriver-world.js';
import { shapeHeight, collideScenery } from '../src/collision.js';
import { waterAt, roadAt, journeyStart, citydriverRoute, PAVEMENT_LEVEL, ROAD_LEVEL } from '../src/world/city-route.js';
import { CityTraffic } from '../src/city-traffic.js';
import { insidePolygon, distanceToPolyline } from '../src/mapgen/polygon-util.js';
import { LooseProps } from '../src/loose-props.js';
import { cityAssets } from '../src/world/city-assets.js';
import { PARKING_BAY } from '../src/world/city-streets.js';
import { DrivingController } from '../src/vehicle.js';
import { WALKER_SPEC } from '../src/walker.js';
import { JumpBook } from '../src/jump-book.js';
import { TaxiRun, TIPS } from '../src/taxi-run.js';
import { DemolitionRun, chainSeconds } from '../src/demolition-run.js';

const { sites } = cityJumps();
// A point `t` meters along a jump from its foot, as map points
const along = (site, t) => ({ x: site.u + Math.sin(site.heading) * t, y: site.s + Math.cos(site.heading) * t });
let world = null;
const built = () => world ??= new CitydriverWorld(new THREE.Scene());
const furniture = () => [...built().furnitureByChunk.values()].flat();

test('loading ramps stand in parking bays about the city, facing the traffic on their side', () => {
  const ramps = sites.filter(site => site.kind === 'loading'), districts = new Set();
  assert.ok(ramps.length >= 3 && ramps.length <= 14, `${ramps.length} ramps`);
  for (const ramp of ramps) {
    const at = `at ${ramp.u.toFixed(0)},${ramp.s.toFixed(0)}`, middle = along(ramp, ramp.size.run / 2);
    districts.add(cityStyleDistrict(ramp.s, ramp.u));
    const road = CITY.roadIndex.nearest(middle.x, middle.y, 20, (segment, distance) => segment.road.kind === 'path' ? Infinity : distance);
    assert.ok(road?.road.profile.parking, `on a street with parking ${at}`);
    assert.ok(road.distance > road.road.profile.parking - 1.3 && road.distance < road.road.profile.halfWidth, `in a bay ${at}: ${road.distance.toFixed(2)} m out`);
    assert.ok(Math.abs(Math.sin(ramp.heading) * road.ty - Math.cos(ramp.heading) * road.tx) < .06, `along the street ${at}`);
    // (and on the traffic's side: the right, going the way it faces)
    const right = (middle.x - road.x) * Math.cos(ramp.heading) - (middle.y - road.y) * Math.sin(ramp.heading);
    assert.ok(right > 0, `on the right of its way ${at}`);
    assert.ok(ramp.stars[0] < ramp.stars[1] && ramp.stars[1] < ramp.stars[2]);
    for (const other of ramps) assert.ok(other === ramp || Math.hypot(other.u - ramp.u, other.s - ramp.s) >= 220, `well apart ${at}`);
    // Steep at its lip, where it ends: a car leaves it nose up
    const e = .01, lip = along(ramp, ramp.size.run - e), before = along(ramp, ramp.size.run - 2 * e);
    const grade = (shapeHeight(ramp.shape, { x: lip.x, z: -lip.y }) - shapeHeight(ramp.shape, { x: before.x, z: -before.y })) / e;
    assert.ok(grade > .27 && grade < .33 && !ramp.size.flat, `${grade.toFixed(2)} at its lip ${at}`);
  }
  // (not all in one part of town, as they were in the warehouse district alone)
  assert.ok(ramps.length < 4 || districts.size >= 2, [...districts].join(', '));
});

test('past a loading ramp lip a row of parked cars is always there to jump, with clear bays behind it and beyond them', () => {
  const ramps = sites.filter(site => site.kind === 'loading'), pieces = furniture(), parked = pieces.filter(piece => piece.kind === 'parked');
  let full = 0;
  for (const ramp of ramps) {
    const at = `at ${ramp.u.toFixed(0)},${ramp.s.toFixed(0)}`, ju = Math.sin(ramp.heading), js = Math.cos(ramp.heading);
    const ahead = piece => (piece.u - ramp.u) * ju + (piece.s - ramp.s) * js, aside = piece => Math.abs((piece.u - ramp.u) * js - (piece.s - ramp.s) * ju);
    // (along its own curb: another ramp may stand further down the same street)
    const kerb = parked.filter(piece => aside(piece) < 1.6 && Math.abs(ahead(piece)) < 90), row = kerb.filter(piece => inJumpRow(piece.u, piece.s));
    const [from, to] = ramp.row;
    assert.ok(Math.abs(to - from - 3 * PARKING_BAY) < 1e-9 && from > ramp.size.run + 4, 'three bays of it, clear of the lip');
    assert.ok(row.length <= 3 && row.every(car => ahead(car) > from - .01 && ahead(car) < to + .01), `its row ${at}`);
    if (row.length === 3) full++;
    assert.ok(!kerb.some(car => ahead(car) > -ramp.runIn && ahead(car) < from - .01), `a clear run at it ${at}`);
    // (a long clear curb beyond them: with 28 m of it a car was down half a second before the next parked car)
    assert.ok(ramp.land >= 45 && !kerb.some(car => ahead(car) > to + .2 && ahead(car) < to + ramp.land - .1), `${ramp.land.toFixed(0)} m of clear bays to land in ${at}`);
    // Cones across the bays behind it, to drive through
    const cones = pieces.filter(piece => piece.kind === 'cone' && aside(piece) < 1.6 && ahead(piece) < 0 && ahead(piece) > -ramp.runIn);
    assert.equal(cones.length, 4, `cones ${at}`);
    assert.ok(cones.every(cone => cone.y === ROAD_LEVEL), 'standing in the road');
  }
  assert.ok(full >= ramps.length * .7, `${full} of ${ramps.length} ramps have all three cars to jump`);
});

test('the river jump is a bridge left unfinished: a half out from each bank, open water between their lips, clear of the bridges', () => {
  const rivers = sites.filter(site => site.kind === 'river');
  if (!CITY.hasRiver) { assert.equal(rivers.length, 0); return; }
  assert.ok(rivers.length >= 1 && rivers.length <= 2, 'a city with a river has its river jump');
  for (const river of rivers) {
    const [near, far] = river.halves, run = near.size.run;
    assert.equal(far, river.far);
    assert.ok(Math.abs(Math.atan2(Math.sin(far.heading - near.heading - Math.PI), Math.cos(far.heading - near.heading - Math.PI))) < 1e-9, 'facing each other');
    for (const half of river.halves) {
      const lip = along(half, run - .5), beyond = along(half, run + 2), top = along(half, run);
      assert.ok(!waterAt(half.s, half.u), 'its foot on the promenade');
      assert.ok(waterAt(lip.y, lip.x) && waterAt(beyond.y, beyond.x), 'its lip out over the water');
      assert.equal(shapeHeight(half.shape, { x: half.u, z: -half.s }), PAVEMENT_LEVEL);
      assert.ok(Math.abs(shapeHeight(half.shape, { x: top.x, z: -top.y }) - (PAVEMENT_LEVEL + half.size.rise)) < 1e-6, 'up to its rise at the lip');
      // (nearly level for its first third, as a bridge's deck is, and steep at the lip)
      const third = along(half, run / 3), e = .01, before = along(half, run - e);
      assert.ok(shapeHeight(half.shape, { x: third.x, z: -third.y }) - PAVEMENT_LEVEL < half.size.rise * .08, 'level at first');
      const grade = (half.top - shapeHeight(half.shape, { x: before.x, z: -before.y })) / e;
      assert.ok(Math.abs(grade - .35) < .01, `${grade.toFixed(3)} at its lip`);
    }
    // The lips are the gap apart, in line
    const gap = Math.hypot(far.lip.u - near.lip.u, far.lip.s - near.lip.s), across = along(near, run + river.gap);
    assert.ok(Math.abs(gap - river.gap) < 1e-6 && river.gap === 30 && Math.hypot(across.x - far.lip.u, across.y - far.lip.s) < 1e-6, `${gap.toFixed(2)} m between the lips`);
    assert.deepEqual(river.stars, [30, 42, 54]);
    // A straight street to run up, the bank road to come down onto, and no bridge anywhere near the flight
    assert.ok(roadAt(river.runup.s, river.runup.u, 16)?.score < 0, 'a run at it down a street');
    assert.equal(river.runups.length, 2);
    // Each run faces its own half: a car fished out is put back at the one going its way
    for (const [k, half] of river.halves.entries()) assert.ok(Math.cos(river.runups[k].heading - half.heading) > Math.cos(.2), 'a run at each half, within a few degrees of its line');
    // Laid toward a street on the far bank, that street is the far run, and the bank road's carriageway begins just behind each foot
    if (river.twoWay) assert.ok(roadAt(river.runups[1].s, river.runups[1].u, 16)?.score < 0, 'a run at it from the far bank too');
    for (const half of river.halves) { const back = along(half, -half.shore * 0 - 1.2); assert.ok(!waterAt(back.y, back.x), 'dry ground behind its foot'); }
    const flight = [along(near, 0), { x: far.u, y: far.s }];
    for (const bridge of CITY.bridges ?? []) assert.ok(bridge.points.every(p => distanceToPolyline(p, flight) >= 70), 'clear of the bridges');
    // Nothing on the promenade across either half, and barriers across each to drive through
    const pieces = furniture();
    for (const half of river.halves) {
      const ju = Math.sin(half.heading), js = Math.cos(half.heading);
      const on = piece => { const du = piece.u - half.u, ds = piece.s - half.s, ahead = du * ju + ds * js; return ahead > -1 && ahead < run + 1 && Math.abs(du * js - ds * ju) < half.size.width / 2 + 1; };
      const there = pieces.filter(piece => piece.kind !== 'jump' && on(piece));
      assert.deepEqual(there.map(piece => piece.kind), ['barrier', 'barrier', 'barrier'], 'only its barriers on it');
    }
  }
  assert.ok(rivers.length < 2 || Math.hypot(rivers[0].u - rivers[1].u, rivers[0].s - rivers[1].s) >= 450, 'two well apart');
});

test('a run at a loading ramp in the city: through its cones, over its row of cars and down in the clear bays beyond', () => {
  const pieces = furniture(), parked = pieces.filter(piece => piece.kind === 'parked');
  // (one with its whole row, as most have)
  const ramp = sites.filter(site => site.kind === 'loading').find(site => parked.filter(car => inJumpRow(car.u, car.s) && Math.hypot(car.u - site.u, car.s - site.s) < 40).length === 3);
  assert.ok(ramp, 'a ramp with three cars past its lip');
  const w = built(), props = new LooseProps(new THREE.Scene(), w.materials.props), c = new DrivingController(citydriverRoute, journeyStart(), 'coast');
  try {
    c.toggleFreeDriving(); c.scenery = w.chunks; c.props = props;
    const ju = Math.sin(ramp.heading), js = Math.cos(ramp.heading);
    // (from inside the bays kept clear behind it)
    c.s = ramp.runup.s + js * 2; c.u = ramp.runup.u + ju * 2; c.heading = c.slideHeading = ramp.heading; c.update(0, {});
    w.update(c.s, c.u); while (w.pending.length) w.update(c.s, c.u);
    const cones = [...w.chunks.values()].flatMap(chunk => chunk.features?.colliders ?? []).filter(solid => solid.prop?.pieces[0].kind === 'cone' && Math.hypot(solid.x - ramp.u, solid.z + ramp.s) < 30);
    assert.equal(cones.length, 4, 'its cones are there to be hit');
    c.speed = 31; c.update(0, {});
    const crashes = c.audioTelemetry.crashSerial, events = [];
    let over = 0;
    // (until it is down: what stands on down the street is another matter)
    for (let i = 0; i < 4 * 120 && !events.some(e => e.kind === 'jump'); i++) {
      c.update(1 / 120, { forward: c.speed < 31 ? 1 : 0 });
      collideScenery(c, w.chunks, 1 / 120, (solid, contact) => solid.prop ? props.hit(solid, contact, c) : false);
      props.update(1 / 120, c, null, w.chunks);
      // (how many of its row are under it as it flies)
      if (c.aloft) over = Math.max(over, parked.filter(car => inJumpRow(car.u, car.s) && ((car.u - ramp.u) * ju + (car.s - ramp.s) * js) < ((c.u - ramp.u) * ju + (c.s - ramp.s) * js) && Math.hypot(car.u - ramp.u, car.s - ramp.s) < 40).length);
      events.push(...c.drain());
    }
    const jump = events.find(e => e.kind === 'jump');
    assert.ok(cones.filter(cone => cone.woken).length >= 2, 'cones sent flying');
    assert.equal(c.audioTelemetry.crashSerial, crashes, 'which is no crash');
    assert.ok(jump && jump.jump === ramp && jump.landing === 'clean', JSON.stringify({ ...jump, from: null, jump: jump?.jump?.name }));
    assert.equal(over, 3, 'over all three cars');
    assert.ok(jump.distance >= ramp.stars[0] && !events.some(e => e.kind === 'stomp'), `${jump.distance.toFixed(1)} m, its first star and not onto a roof`);
    assert.ok(c.speed > 29 && !c.aloft, 'down beyond them with its speed');
  } finally { props.dispose(); c.disposeModel(); }
});

test('a named jump that comes down on its row of cars is a jump like any other: no stars, and not counted as landed', () => {
  const ramp = sites.find(site => site.kind === 'loading');
  if (!ramp) return;
  const book = new JumpBook(null);
  const onRoof = book.land({ jump: ramp, distance: 26, air: .9, turns: 0, landing: 'clean', roof: true });
  assert.ok(!onRoof?.name && !book.best.has(ramp.id) && book.landed === 0, 'down on a roof');
  const over = book.land({ jump: ramp, distance: 26, air: .9, turns: 0, landing: 'clean', roof: false });
  assert.ok(over.name === ramp.name && over.stars === 1 && book.best.get(ramp.id) === 26, 'over them: its first star');
});

test('mounds sit on the parks\' open lawns, clear of the walks, with nothing standing on them', () => {
  const mounds = sites.filter(site => site.kind === 'mound'), pieces = furniture();
  for (const mound of mounds) {
    const at = `at ${mound.u.toFixed(0)},${mound.s.toFixed(0)}`;
    const park = cityParks().find(entry => !entry.park.square && insidePolygon({ x: mound.u, y: mound.s }, entry.park.lawn));
    assert.ok(park && mound.outline.every(p => insidePolygon(p, park.park.lawn)), `on a park's lawn ${at}`);
    const path = CITY.roadIndex.nearest(mound.u, mound.s, 40, (segment, distance) => distance - segment.road.profile.halfWidth);
    assert.ok(!path || path.score > mound.size.rx, `clear of the walks ${at}`);
    const on = pieces.filter(piece => piece.kind !== 'jump' && insidePolygon({ x: piece.u, y: piece.s }, mound.outline));
    assert.equal(on.length, 0, `nothing on it ${at}: ${on.map(piece => piece.kind).join(' ')}`);
  }
});

test('nothing else stands in a jump\'s zone, and every jump is placed once', () => {
  const pieces = furniture(), jumps = pieces.filter(piece => piece.kind === 'jump' && !piece.part);
  assert.equal(jumps.length, sites.length);
  assert.deepEqual(new Set(jumps.map(piece => piece.site)), new Set(sites));
  // (and a river jump's other half in a piece of its own, in its own cell)
  const others = pieces.filter(piece => piece.part === 'far').map(piece => piece.site);
  assert.ok(others.length === sites.filter(site => site.far).length && sites.every(site => !site.far || others.includes(site)));
  // (what marks a jump stands in its zone: the cones and barriers placed with it)
  const markers = new Set(['jump', 'cone', 'barrier']);
  for (const piece of pieces) if (!markers.has(piece.kind)) assert.ok(!inJumpZone(piece.u, piece.s), `${piece.kind} at ${piece.u.toFixed(1)},${piece.s.toFixed(1)}`);
});

test('a jump\'s cell gives it a collider, the shape it is drawn with as its top', () => {
  const site = sites.find(each => each.kind === 'loading') ?? sites[0], w = built();
  w.update(site.s, site.u);
  const colliders = [...w.chunks.values()].flatMap(chunk => chunk.features?.colliders ?? []), solid = colliders.find(each => each.jump === site);
  assert.ok(solid && solid.shape === site.shape && solid.top === site.top);
  assert.equal(solid.corners.length, site.outline.length);
  for (let i = 0; i < site.outline.length; i++) assert.ok(Math.abs(solid.corners[i].x - site.outline[i].x) < 1e-9 && Math.abs(solid.corners[i].z + site.outline[i].y) < 1e-9);
  // A river jump's other half has its own, the same jump
  const river = sites.find(each => each.far);
  if (!river) return;
  w.update(river.far.s, river.far.u);
  const half = [...w.chunks.values()].flatMap(chunk => chunk.features?.colliders ?? []).find(each => each.shape === river.far.shape);
  assert.ok(half && half.jump === river && half.top === river.far.top, 'a collider for the far half');
});

test('the truck come down on a parked car wrecks it and stands on it, woken under it or not', () => {
  const w = built(), start = journeyStart(), scene = new THREE.Scene();
  w.update(start.s, start.u); while (w.pending.length) w.update(start.s, start.u);
  const parked = [...w.chunks.values()].flatMap(c => c.features.colliders).filter(c => c.parked?.profile && !c.woken)
    .sort((a, b) => Math.hypot(a.x - start.u, -a.z - start.s) - Math.hypot(b.x - start.u, -b.z - start.s))[0];
  assert.ok(parked, 'a parked car near the start');
  const truck = new DrivingController(citydriverRoute, start, 'rig'), traffic = new CityTraffic(scene, truck.route, truck.s, 'city', truck.u);
  try {
    truck.toggleFreeDriving(); truck.scenery = w.chunks; truck.traffic = traffic;
    const damage = []; traffic.onDamage = (car, closing) => damage.push({ car, closing });
    truck.s = -parked.z; truck.u = parked.x; truck.heading = Math.atan2(parked.parked.nose.u, parked.parked.nose.s); truck.update(0, {});
    truck.y = parked.parked.base + parked.parked.height + 4; truck.vy = 0; truck.aloft = true;
    for (let i = 0; i < 240; i++) {
      truck.update(1 / 120, {});
      for (const event of truck.drain()) if (event.kind === 'stomp') traffic.stomp(event.on, event.impact, event);
      collideScenery(truck, w.chunks, 1 / 120, (collider) => traffic.wake(collider));
      traffic.update(1 / 120, truck, w.chunks);
    }
    assert.ok(parked.woken, 'woken to take the blow');
    assert.equal(damage.length, 1, 'one blow');
    assert.ok(damage[0].closing > 16, `hard enough to write it off (${damage[0].closing.toFixed(1)} m/s)`);
    const car = traffic.woken.find(each => each.parked === parked);
    assert.ok(truck.y > ROAD_LEVEL + 1.2 && Math.hypot(car.u - parked.x, car.s + parked.z) < .1, `up on it, and it where it was (${(truck.y - ROAD_LEVEL).toFixed(2)} m)`);
  } finally { traffic.dispose(); truck.disposeModel(); }
});

// A ramp on the road at the start, facing along it, for what stands on it
function rampAt(start, t0 = 30) {
  const ju = Math.sin(start.heading), js = Math.cos(start.heading), foot = { u: start.u + ju * t0, s: start.s + js * t0 };
  const run = 7, flat = 1.5, width = 3, rise = 1.4, ru = js, rs = -ju;
  const at = (t, a) => ({ x: foot.u + ju * t + ru * a, z: -(foot.s + js * t + rs * a) });
  const corners = [at(0, -width / 2), at(0, width / 2), at(run + flat, width / 2), at(run + flat, -width / 2)];
  const x = corners.reduce((sum, p) => sum + p.x, 0) / 4, z = corners.reduce((sum, p) => sum + p.z, 0) / 4;
  const solid = { corners, x, z, heading: 0, reach: 6, top: ROAD_LEVEL + rise, shape: { kind: 'ramp', x: foot.u, z: -foot.s, dx: ju, dz: -js, run, rise, curve: .5, flat, base: ROAD_LEVEL } };
  return { solid, at, chunks: new Map([['ramp', { collisionBounds: { minX: x - 12, maxX: x + 12, minZ: z - 12, maxZ: z + 12 }, features: { colliders: [solid] } }]]) };
}

test('a loose piece dropped on a ramp comes to rest on it, not in it', () => {
  const start = journeyStart(), { solid, at, chunks } = rampAt(start), props = new LooseProps(new THREE.Scene(), new THREE.MeshBasicMaterial());
  try {
    const spot = at(4, 0), surface = shapeHeight(solid.shape, spot);
    const body = props.add({ kind: 'bin', geometry: cityAssets.bin }, new THREE.Matrix4().makeTranslation(spot.x, surface + .6, spot.z));
    for (let i = 0; i < 120 * 4 && !body.asleep; i++) props.step(body, 1 / 120, chunks);
    const under = shapeHeight(solid.shape, { x: body.p.x, z: body.p.z });
    assert.ok(body.p.y > under - .05 && body.p.y < under + .9, `resting at ${(body.p.y - under).toFixed(2)} m over the ramp, not the road under it`);
  } finally { props.dispose(); }
});

test('someone on foot walks up a ramp and drops off its end', () => {
  const start = journeyStart(), { solid, chunks } = rampAt(start, 12);
  const walker = new DrivingController(start.route ?? undefined, { s: start.s, u: start.u, heading: start.heading }, WALKER_SPEC.name);
  try {
    walker.freeDriving = true; walker.scenery = chunks; walker.update(0, {});
    const ahead = { x: Math.sin(start.heading), z: -Math.cos(start.heading) };
    let highest = -Infinity;
    for (let i = 0; i < 120 * 7; i++) {
      walker.update(1 / 120, { walk: ahead });
      highest = Math.max(highest, walker.groundedPosition.y);
    }
    assert.ok(highest > ROAD_LEVEL + 1.2, `up to ${(highest - ROAD_LEVEL).toFixed(2)} m`);
    assert.ok(Math.abs(walker.groundedPosition.y - ROAD_LEVEL) < .2, 'and down again past its end');
    assert.ok(solid.top > ROAD_LEVEL);
  } finally { walker.disposeModel(); }
});

test('free drive\'s book of jumps: stars by distance, a best for each jump, and records', () => {
  const site = sites.find(each => each.stars), book = new JumpBook();
  if (!site) return;
  const jump = (distance, extra = {}) => ({ kind: 'jump', distance, air: 1.2, turns: 0, landing: 'clean', jump: site, ...extra });
  const first = book.land(jump(site.stars[0] + 1));
  assert.equal(first.stars, 1); assert.equal(first.name, site.name); assert.equal(first.gained, 1); assert.equal(first.gold, true);
  const best = book.land(jump(site.stars[2] + 1));
  assert.equal(best.stars, 3);
  assert.equal(best.gained, 2, 'only the stars it newly took pay');
  assert.equal(book.land(jump(site.stars[0] + 1)).gained, 0);
  assert.equal(book.best.get(site.id), Math.round(site.stars[2] + 1));
  assert.equal(book.land(jump(site.stars[2] + 30, { landing: 'splash' })), null, 'a splash is no landing');
  assert.equal(book.best.get(site.id), Math.round(site.stars[2] + 1));
  assert.equal(book.landed, 1);
  // Off anything else there are no stars, and only a spin landed is worth a chime
  const loose = (distance, air, turns = 0) => book.land({ kind: 'jump', distance, air, turns, landing: 'clean', jump: null });
  assert.deepEqual(loose(40, 1.8), { gained: 0, gold: false });
  assert.deepEqual(loose(30, 1.2, 1), { gained: 0, gold: true });
  assert.ok(book.records.longest >= site.stars[2] && book.records.turns === 1 && book.records.air === 1.8);
  book.land(jump(900, { landing: 'spun', turns: 3 }));
  assert.ok(book.records.longest < 900 && book.records.turns === 1, 'a spin out sets no records');
});

test('jump records keep unsaved landings when another tab saves, then retry', () => {
  let text = JSON.stringify({ longest: 10, air: 1, turns: 0, jumps: 10 }), fail = false;
  const disk = { getItem: () => text, setItem(key, value) { if (fail) throw Error('Quota exceeded'); text = value; } };
  const a = new JumpBook(disk), b = new JumpBook(disk);
  const jump = distance => ({ distance, air: 1.2, turns: 0, landing: 'clean' });
  fail = true; a.land(jump(100));
  assert.equal(a.saved, false); assert.equal(a.records.longest, 100);
  fail = false; b.land(jump(50));
  a.land(jump(30));
  assert.equal(a.saved, true);
  assert.equal(a.records.longest, 100, 'the landing held only in memory survives another tab');
  assert.equal(new JumpBook(disk).records.longest, 100, 'the next landing retries the save');
  b.land(jump(60));
  assert.equal(b.records.longest, 100, 'successful saves still synchronize other tabs');
  assert.equal(b.records.jumps, 13);
});

test('a jump with a fare aboard tips as a Crazy jump, and a spin out loses the combo', () => {
  const run = new TaxiRun(null);
  Object.assign(run, { status: 'driving', fare: { mood: null, passengers: 1 }, onboard: 1, combo: 2, crashCooldown: 0 });
  run.onTheWay = () => true;
  run.jumped({ air: 1.5, turns: 0, landing: 'clean' }, {});
  const tip = run.drainEvents().find(event => event.kind === 'tip');
  assert.ok(tip && tip.trick === 'Crazy jump' && tip.tip === Math.round(TIPS.jump * 2 * 1.5) * 2, JSON.stringify(tip));
  run.jumped({ air: 1, turns: 1, landing: 'clean' }, {});
  assert.equal(run.drainEvents().find(event => event.kind === 'tip')?.trick, 'Crazy 360');
  run.jumped({ air: 1, turns: 0, landing: 'spun' }, {});
  assert.equal(run.combo, 1);
  // A nervous rider is shaken by a hard landing
  Object.assign(run, { fare: { mood: 'nervous', passengers: 1 }, shaken: false });
  run.jumped({ air: 1, turns: 0, landing: 'hard' }, {});
  assert.ok(run.shaken);
});

test('in a demolition run a jump landed keeps the chain going, and the wait holds in the air', () => {
  const run = new DemolitionRun(null);
  run.start(); run.chain = 5; run.chainTime = .2;
  run.update(.5, true);
  assert.equal(run.chain, 5, 'waiting while the truck is up');
  run.jumped({ distance: 30, landing: 'clean' });
  assert.equal(run.chainTime, chainSeconds(run.multiplier));
  run.update(chainSeconds(run.multiplier) + .1);
  assert.equal(run.chain, 0, 'banked once it is down and the wait runs out');
});
