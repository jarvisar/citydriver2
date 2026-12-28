import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DrivingController } from '../src/vehicle.js';
import { CARS, GARAGE_IDS } from '../src/cars.js';
import { RISE, FALL, HARD_LANDING } from '../src/car-air.js';
import { collideScenery, shapeHeight, shapeSlope } from '../src/collision.js';
import { CityTraffic } from '../src/city-traffic.js';
import { DriveSoundModel } from '../src/audio/model.js';
import { engineFor } from '../src/audio/profiles.js';
import { ThirdPersonCamera } from '../src/third-person-camera.js';
import { citydriverRoute, journeyStart } from '../src/world/city-route.js';

// A straight road north at 24 m, unless `height` and `water` say otherwise
const GROUND = 24, WATER = 17.8;
const road = (height = () => GROUND, water = () => false) => ({
  grid: true, laneAssist: false, frame: () => ({ angle: 0, scale: 1 }), position: (s, u, y = height(s, u)) => ({ x: u, y, z: -s }),
  height, water, bounds: () => [-1e9, 1e9], looseness: () => 0,
});
// A ramp in the road, its foot `at` meters north, climbing `rise` over `run`
// and a level top `flat` long, facing north
function ramp({ at = 40, rise = 1.4, run = 7, curve = .5, flat = 1.5, width = 3, base = GROUND } = {}) {
  const length = run + flat, z0 = -at, z1 = -(at + length);
  const corners = [{ x: -width / 2, z: z0 }, { x: width / 2, z: z0 }, { x: width / 2, z: z1 }, { x: -width / 2, z: z1 }];
  return { corners, x: 0, z: (z0 + z1) / 2, reach: Math.hypot(width / 2, length / 2), heading: 0, top: base + rise, shape: { kind: 'ramp', x: 0, z: z0, dx: 0, dz: -1, run, rise, curve, flat, base } };
}
function mound({ at = 40, rx = 10, rz = 7, height = 1.8, base = GROUND } = {}) {
  const corners = Array.from({ length: 16 }, (_, k) => ({ x: Math.cos(k / 16 * Math.PI * 2) * (rz + .2), z: -at + Math.sin(k / 16 * Math.PI * 2) * (rx + .2) }));
  // (its long axis along the road: the ellipse turned a quarter)
  return { corners, x: 0, z: -at, reach: rx + .2, heading: 0, top: base + height, shape: { kind: 'mound', x: 0, z: -at, rx, rz, cos: 0, sin: 1, height, base } };
}
const chunks = (...solids) => new Map([['test', { collisionBounds: { minX: -50, maxX: 50, minZ: -400, maxZ: 50 }, features: { colliders: solids } }]]);
function car(route = road(), scenery = null, id = 'taxi') {
  const c = new DrivingController(route, { s: 0, u: 0, heading: 0 }, id);
  c.freeDriving = true; c.scenery = scenery; c.update(0, {});
  return c;
}
// Holds `speed` along the road for `seconds` (the throttle only, as a player
// would), with the scenery met as the game meets it. Returns what happened on the way
function drive(c, seconds, speed, input = {}) {
  c.speed = speed; c.update(0, {});
  const seen = { events: [], peak: -Infinity, air: 0, lowest: Infinity, aloft: false, took: null };
  for (let i = 0; i < Math.round(seconds * 120); i++) {
    const keep = typeof input === 'function' ? input(c) : input;
    c.update(1 / 120, { forward: c.speed < speed ? 1 : 0, ...keep });
    if (c.scenery) collideScenery(c, c.scenery, 1 / 120);
    seen.peak = Math.max(seen.peak, c.y - GROUND); seen.lowest = Math.min(seen.lowest, c.y - c.route.height(c.s, c.u));
    if (c.aloft) { seen.air += 1 / 120; seen.aloft = true; if (!seen.took) seen.took = { speed: c.speed }; }
    seen.events.push(...c.drain());
  }
  return seen;
}

test('shapes: a ramp climbs from its foot to its lip, steeper at the lip, and a mound is a smooth hump', () => {
  const r = ramp().shape, at = t => ({ x: 0, z: -40 - t });
  assert.equal(shapeHeight(r, at(-1)), GROUND); assert.equal(shapeHeight(r, at(0)), GROUND);
  assert.ok(Math.abs(shapeHeight(r, at(7)) - (GROUND + 1.4)) < 1e-9 && shapeHeight(r, at(8)) === GROUND + 1.4, 'up to its top, then level');
  const slope = t => -shapeSlope(r, at(t)).z;
  assert.ok(slope(.5) < slope(3.5) && slope(3.5) < slope(6.9), 'steepening toward the lip');
  assert.ok(Math.abs(slope(6.99) - 1.4 / 7 * 1.5) < .01, 'as steep at the lip as curve says');
  const m = mound().shape, p = { x: 0, z: -40 };
  assert.ok(Math.abs(shapeHeight(m, p) - (GROUND + 1.8)) < 1e-9 && shapeHeight(m, { x: 0, z: -40 - 10.1 }) === GROUND, 'its top in the middle, the lawn at its rim');
  // (the slope agrees with the height)
  const q = { x: 1.3, z: -44.1 }, e = 1e-4, g = shapeSlope(m, q, {});
  assert.ok(Math.abs(g.x - (shapeHeight(m, { x: q.x + e, z: q.z }) - shapeHeight(m, { x: q.x - e, z: q.z })) / (2 * e)) < 1e-4);
  assert.ok(Math.abs(g.z - (shapeHeight(m, { x: q.x, z: q.z + e }) - shapeHeight(m, { x: q.x, z: q.z - e })) / (2 * e)) < 1e-4);
});

test('a ramp throws a car into the air, and it comes down on its wheels with nearly all its speed', () => {
  const c = car(road(), chunks(ramp()));
  try {
    const seen = drive(c, 4, 25);
    assert.ok(seen.aloft && seen.air > .7 && seen.air < 1.6, `in the air ${seen.air.toFixed(2)} s`);
    assert.ok(seen.peak > 2 && seen.peak < 4.5, `up to ${seen.peak.toFixed(2)} m`);
    const jump = seen.events.find(e => e.kind === 'jump');
    assert.ok(jump && jump.distance > 18 && jump.distance < 32 && jump.landing === 'clean', JSON.stringify({ ...jump, from: null }));
    assert.ok(!c.aloft && Math.abs(c.y - GROUND) < .02 && Math.abs(c.pitch) < .05, 'back on the road, level');
    assert.ok(seen.lowest > -.02, 'never through the road');
    assert.ok(jump.speed > 24 && c.speed > 23, 'the air takes little of its speed');
  } finally { c.disposeModel(); }
});

test('the faster the run at a ramp, the further the jump', () => {
  const distance = speed => { const c = car(road(), chunks(ramp())); try { return drive(c, 5, speed).events.find(e => e.kind === 'jump')?.distance ?? 0; } finally { c.disposeModel(); } };
  const slow = distance(18), fast = distance(30), faster = distance(38);
  assert.ok(slow < fast && fast < faster, `${slow.toFixed(1)} < ${fast.toFixed(1)} < ${faster.toFixed(1)} m`);
});

test('curbs up and down never lift a car off its tires', () => {
  // A pavement 12 cm up, 20 m long, and back down
  const c = car(road(s => s > 30 && s < 50 ? GROUND + .12 : GROUND));
  try {
    const seen = drive(c, 3, 30);
    assert.ok(!seen.aloft && !seen.events.some(e => e.kind === 'jump'), 'no jump');
    // (astride a curb it rests on the plane through its wheels)
    assert.ok(seen.lowest > -.08, `never into the ground (${seen.lowest.toFixed(3)})`);
    assert.ok(c.audioTelemetry.bumpSerial >= 2, 'each curb thumps');
  } finally { c.disposeModel(); }
});

test('a hump taken fast leaves the ground, and taken slowly keeps its tires on it', () => {
  const air = speed => { const c = car(road(), chunks(mound({ rx: 9, height: 2 }))); try { return drive(c, 4, speed); } finally { c.disposeModel(); } };
  assert.ok(!air(8).aloft, 'slowly, it goes over');
  const fast = air(24);
  assert.ok(fast.aloft && fast.peak > 2, `fast, it flies: ${fast.peak.toFixed(2)} m`);
});

test('steering leans the nose in the air; with drift held it spins, and let go in time it lands straight', () => {
  const big = () => ramp({ rise: 3, run: 10, curve: .6, flat: 0 });
  // A lean: the nose off the way the car flies, straight again once let go
  const c = car(road(), chunks(big()));
  try {
    let lean = 0;
    drive(c, 3.2, 30, car => { if (car.aloft) lean = Math.max(lean, Math.abs(Math.atan2(Math.sin(car.heading - car.slideHeading), Math.cos(car.heading - car.slideHeading)))); return car.aloft ? { right: 1 } : {}; });
    assert.ok(lean > .3 && lean < .5, `leaned ${lean.toFixed(2)} rad`);
  } finally { c.disposeModel(); }
  // A spin, let go with time to come round: a whole turn, landed
  const spin = car(road(), chunks(big()));
  try {
    let held = 0;
    const seen = drive(spin, 4, 34, car => { if (car.aloft) held += 1 / 120; return car.aloft && held < .8 ? { right: 1, handbrake: true } : {}; });
    const jump = seen.events.find(e => e.kind === 'jump');
    assert.ok(jump && Math.abs(jump.turns) >= 1 && jump.landing !== 'spun', JSON.stringify({ ...jump, from: null }));
  } finally { spin.disposeModel(); }
  // Held all the way down, it lands part way round and spins out
  const out = car(road(), chunks(big()));
  try {
    const seen = drive(out, 4, 34, car => car.aloft ? { right: 1, handbrake: true } : {});
    const jump = seen.events.find(e => e.kind === 'jump');
    assert.ok(jump, 'a jump');
    if (jump.landing === 'spun') assert.ok(Math.abs(out.knock.spin) > 0 || Math.hypot(out.knock.x, out.knock.z) > 0 || out.speed < 30, 'the tires take the slide');
  } finally { out.disposeModel(); }
});

test('up a ramp the car passes over it; into its side, it is a wall', () => {
  const r = ramp(), c = car(road(), chunks(r));
  try {
    // Beside the ramp, heading into its side at road level
    c.s = 44; c.u = -4; c.heading = Math.PI / 2; c.update(0, {});
    c.speed = 8;
    for (let i = 0; i < 120; i++) { c.update(1 / 120, { forward: 1 }); collideScenery(c, c.scenery, 1 / 120); }
    assert.ok(c.u < -1.4 && c.y < GROUND + .2, `kept out of it: u ${c.u.toFixed(2)}`);
    assert.ok(!c.passes(r, { point: { x: -1.5, z: -44 } }), 'its side is no step');
    // Up on it, it is the ground
    c.s = 44; c.u = 0; c.heading = 0; c.update(0, {});
    assert.ok(Math.abs(c.y - shapeHeight(r.shape, { x: 0, z: -44 })) < .35 && c.passes(r, { point: { x: 0, z: -44 } }));
  } finally { c.disposeModel(); }
});

test('in the air a car clears what it is over: a parked car, a railing, a wall, not a building', () => {
  const c = car(road());
  try {
    const parked = { parked: { height: 1.7 } }, railing = { base: GROUND, height: 1.15 }, wall = {}, building = { top: GROUND + 9, corners: [], x: 0, z: 0 };
    assert.ok(![parked, railing, wall].some(solid => c.passes(solid)), 'on the road it meets them all');
    c.y = GROUND + 3; c.aloft = true;
    assert.ok(c.passes(parked) && c.passes(railing) && c.passes(wall), 'three meters up it clears them');
    assert.ok(!c.passes(building, { point: { x: 0, z: 0 } }), 'but not a building');
  } finally { c.disposeModel(); }
});

test('traffic neither meets a car jumping over its roof nor one under a bridge it crosses', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
  const traffic = new CityTraffic(new THREE.Scene(), player.route, player.s, 'city', player.u);
  try {
    player.toggleFreeDriving();
    const other = traffic.vehicles.find(v => v.edge);
    for (const v of traffic.vehicles) if (v !== other) { v.edge = null; v.position.set(1e6, 0, 1e6); }
    player.s = other.s; player.u = other.u; player.heading = other.heading + Math.PI / 2; player.update(0, {});
    const on = player.groundedPosition.clone();
    // Over its roof: nothing moves
    player.groundedPosition.y = other.position.y + other.profile.height + .1;
    const over = player.groundedPosition.clone();
    traffic.collidePlayer(other, player);
    assert.ok(player.groundedPosition.equals(over), 'over it');
    // Down beside it on the road, they meet
    player.groundedPosition.copy(on);
    traffic.collidePlayer(other, player);
    assert.ok(!player.groundedPosition.equals(on), 'on the road they meet');
  } finally { traffic.dispose(); player.disposeModel(); }
});

// A curb-parked car 40 m up the road, facing north: bonnet and boot low, the roof high
function parkedCar(at = 40) {
  const heights = new Float32Array(18).map((_, k) => k < 4 ? .8 : k < 7 ? .95 : k < 12 ? 1.45 : k < 14 ? 1.1 : .85);
  const corners = [{ x: -.9, z: -at + 2.2 }, { x: .9, z: -at + 2.2 }, { x: .9, z: -at - 2.2 }, { x: -.9, z: -at - 2.2 }];
  return { corners, x: 0, z: -at, reach: 2.5, heading: 0, parked: { model: 'sedan', nose: { u: 0, s: 1 }, profile: { heights, slice: .25, length: 4.5, height: 1.45 }, height: 1.45, base: GROUND } };
}

test('a car come down on a parked car lands on its roof, not beside it, and the car takes the blow', () => {
  const solid = parkedCar(), c = car(road(), chunks(solid));
  try {
    // Dropped onto its roof
    c.s = 40; c.u = .2; c.update(0, {});
    c.y = GROUND + 3.5; c.vy = 0; c.aloft = true; c.speed = 0;
    const events = [];
    for (let i = 0; i < 120; i++) { c.update(1 / 120, {}); collideScenery(c, c.scenery, 1 / 120); events.push(...c.drain()); }
    assert.ok(Math.abs(c.u - .2) < .05, `not shoved aside (${c.u.toFixed(2)})`);
    assert.ok(c.y > GROUND + 1, `on its roof, ${(c.y - GROUND).toFixed(2)} m up`);
    const stomp = events.find(e => e.kind === 'stomp');
    assert.ok(stomp && stomp.on === solid && stomp.impact > 5, JSON.stringify(stomp && { impact: stomp.impact }));
    // Down on its belly it still gets along, and driven off the end drops back to the street
    for (let i = 0; i < 360; i++) { c.update(1 / 120, { forward: c.speed < 6 ? 1 : 0 }); collideScenery(c, c.scenery, 1 / 120); }
    assert.ok(c.s > 44 && Math.abs(c.y - GROUND) < .05, `off it at ${c.s.toFixed(1)}, ${(c.y - GROUND).toFixed(2)} m up`);
    // From the street it is a wall, as ever: no driving up onto it
    // (a short car drops from the roof onto the bonnet on its way off: that stomp is not this one)
    c.drain(); c.s = 30; c.u = 0; c.update(0, {});
    const into = drive(c, 3, 8);
    assert.ok(c.s < 38 && !into.events.some(e => e.kind === 'stomp'), `stopped at ${c.s.toFixed(1)}`);
  } finally { c.disposeModel(); }
});

test('a car come down on a traffic car stands on its roof, and its driver stops', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
  const traffic = new CityTraffic(new THREE.Scene(), player.route, player.s, 'city', player.u);
  try {
    player.toggleFreeDriving(); player.traffic = traffic;
    const other = traffic.vehicles.find(v => v.edge);
    for (const v of traffic.vehicles) if (v !== other) { v.edge = null; v.position.set(1e6, 0, 1e6); }
    player.s = other.s; player.u = other.u; player.heading = other.heading; player.update(0, {});
    player.y = other.position.y + other.profile.height + 2; player.vy = 0; player.aloft = true;
    const events = [], start = { s: player.s, u: player.u };
    // (the car standing where it is: the traffic's own update would move it on, or away)
    for (let i = 0; i < 120; i++) {
      player.update(1 / 120, {});
      traffic.collidePlayer(other, player);
      for (const event of player.drain()) { events.push(event); if (event.kind === 'stomp') traffic.stomp(event.on, event.impact, event); }
    }
    const stomp = events.find(e => e.kind === 'stomp');
    assert.ok(stomp?.on.car === other, events.map(e => e.kind).join(' '));
    assert.ok(player.y > other.position.y + 1, `up on it, ${(player.y - other.position.y).toFixed(2)} m`);
    assert.ok(Math.hypot(player.s - start.s, player.u - start.u) < .5, 'not shoved off it');
    assert.ok(other.dazed > 0 && other.rock, 'its driver stops, its body rocked');
  } finally { traffic.dispose(); player.disposeModel(); }
});

test('short of the far bank a car splashes into the water, sinks, and asks to be fished out', () => {
  // Water from 50 m north, 6 m down
  const c = car(road(s => s > 50 ? WATER : GROUND, s => s > 50), chunks(ramp({ at: 40, rise: 1.4 })));
  try {
    const seen = drive(c, 6, 20);
    const kinds = seen.events.map(e => e.kind);
    assert.ok(kinds.includes('splash') && kinds.includes('sunk'), kinds.join(' '));
    assert.equal(seen.events.find(e => e.kind === 'jump')?.landing, 'splash');
    const sunk = seen.events.find(e => e.kind === 'sunk');
    assert.ok(sunk.from && Math.abs(sunk.from.heading) < .01, 'saying where it left the ground');
    // A step of no time puts it back on dry ground, done sinking
    c.s = 10; c.update(0, {});
    assert.ok(!c.sinking && Math.abs(c.y - GROUND) < 1e-9);
  } finally { c.disposeModel(); }
});

test('in the air the engine revs free and the tires go quiet', () => {
  const model = new DriveSoundModel(); model.setProfile(engineFor('taxi'), 40);
  let ground; for (let i = 0; i < 60; i++) ground = model.update({ speed: 25, throttle: 1 }, 1 / 60);
  let air; for (let i = 0; i < 60; i++) air = model.update({ speed: 25, throttle: 1, aloft: 1 }, 1 / 60);
  assert.ok(air.roadLevel === 0 && ground.roadLevel > 0, 'no tire noise in the air');
  assert.ok(air.rpm > ground.rpm, 'the revs rise with the wheels free');
});

test('the chase camera looks the way a car flies, and follows its jump loosely', () => {
  const camera = new ThirdPersonCamera(), target = new THREE.Group();
  target.rotation.y = -1.2; target.userData.travel = 0; target.position.set(0, GROUND, 0);
  for (let i = 0; i < 240; i++) camera.update(target, 1 / 60);
  const look = new THREE.Vector3(); camera.camera.getWorldDirection(look);
  assert.ok(Math.abs(Math.atan2(look.x, -look.z)) < .05, 'along the flight, not the nose');
  target.position.y = GROUND + 1.5; camera.update(target, 1 / 60);
  const rose = camera.height - GROUND;
  assert.ok(rose > 0 && rose < .2, `a jump's height it follows gently (${rose.toFixed(3)} m in a frame)`);
  // (but never so far behind that the car leaves the frame)
  target.position.y = GROUND + 12; camera.update(target, 1 / 60);
  assert.ok(target.position.y - camera.height < 14 * .14 + 1e-9, `${(target.position.y - camera.height).toFixed(2)} m behind`);
});

// A loading ramp as the city has them (see city-jumps.js): no level top, steepest at its lip
const kicker = () => ramp({ rise: 1.5, run: 7, curve: .4, flat: 0 });

test('thrown up, a car comes down faster than it went up', () => {
  const c = car(road(), chunks(kicker()), 'coast');
  try {
    // (the gravity on each side of the top, off two steps in the air)
    let up = 0, down = 0, last = null;
    drive(c, 4, 30, car => {
      if (car.aloft && last !== null && car.y - GROUND > 2.5) { if (last > .5 && car.vy > .5) up = (last - car.vy) * 120; if (last < -.5) down = (last - car.vy) * 120; }
      last = car.aloft ? car.vy : null;
      return {};
    });
    assert.ok(Math.abs(up - RISE) < 1e-6 && Math.abs(down - FALL) < 1e-6 && FALL > RISE * 1.3, `${up.toFixed(1)} up, ${down.toFixed(1)} down`);
  } finally { c.disposeModel(); }
});

test('off a ramp that ends at its steepest a car leaves nose up, noses over the top and comes down nose first with its speed', () => {
  const c = car(road(), chunks(kicker()), 'coast');
  try {
    let up = 0, down = 0;
    const seen = drive(c, 4, 30, car => { if (car.aloft) { if (car.vy > 3) up = Math.max(up, car.pitch); if (car.vy < -8) down = Math.min(down, car.pitch); } return {}; });
    const jump = seen.events.find(e => e.kind === 'jump');
    assert.ok(up > .2, `nose up as it leaves (${up.toFixed(2)} rad)`);
    assert.ok(down < -.06, `nose down coming in (${down.toFixed(2)} rad)`);
    assert.ok(jump && jump.landing === 'clean' && jump.air > .85 && jump.air < 1.3 && jump.distance > 26 && jump.distance < 40, JSON.stringify({ ...jump, from: null }));
    assert.ok(jump.impact > 9 && jump.impact < HARD_LANDING, `down at ${jump.impact.toFixed(1)} m/s: with weight, not a hard landing`);
    assert.ok(c.speed > 29.5 && Math.abs(c.pitch) < .03 && Math.abs(c.y - GROUND) < .02, `landed, level and still doing ${c.speed.toFixed(1)}`);
  } finally { c.disposeModel(); }
});

test('a truck and a bus leave a ramp with its throw as a car does, and fly further the faster they go', () => {
  const far = (id, speed) => { const c = car(road(), chunks(kicker()), id); try { return drive(c, 5, speed).events.find(e => e.kind === 'jump')?.distance ?? 0; } finally { c.disposeModel(); } };
  // (with its middle half way up a ramp a truck's front wheels are off the
  // lip: it left from there, and its jump was never counted)
  const truck = [16, 22, 28].map(speed => far('demolition', speed)), bus = [20, 27].map(speed => far('bus', speed)), small = far('coast', 28);
  assert.ok(truck[0] > 8 && truck[0] < truck[1] && truck[1] < truck[2], `the truck ${truck.map(d => d.toFixed(1)).join(' < ')} m`);
  assert.ok(bus[0] > 12 && bus[0] < bus[1], `the bus ${bus.map(d => d.toFixed(1)).join(' < ')} m`);
  assert.ok(Math.abs(truck[2] - small) < small * .3, `the truck ${truck[2].toFixed(1)} m, a car ${small.toFixed(1)} m`);
});

// The river jump on a test road (see riverJumps in city-jumps.js): a half
// out from each bank 88 m apart, 30 m of water between their lips
function bridge() {
  const shore = 6, river = 88, gap = 30, run = shore + (river - gap) / 2, power = 2.7, rise = .35 * run / power, width = 8, foot = 200, far = foot + 2 * shore + river;
  const wet = s => s > foot + shore && s < foot + shore + river;
  const half = (at, way) => {
    const z0 = -at, z1 = -(at + way * run), corners = [{ x: -width / 2, z: z0 }, { x: width / 2, z: z0 }, { x: width / 2, z: z1 }, { x: -width / 2, z: z1 }];
    return { corners: way > 0 ? corners : corners.reverse(), x: 0, z: (z0 + z1) / 2, reach: Math.hypot(width / 2, run / 2), heading: 0, top: GROUND + rise, shape: { kind: 'ramp', x: 0, z: z0, dx: 0, dz: -way, run, rise, curve: 0, flat: 0, power, base: GROUND } };
  };
  const scenery = new Map([['test', { collisionBounds: { minX: -50, maxX: 50, minZ: -900, maxZ: 50 }, features: { colliders: [half(foot, 1), half(far, -1)] } }]]);
  return { route: road(s => wet(s) ? WATER : GROUND, s => wet(s)), scenery, lip: foot + run, landing: foot + run + gap, far, run, rise, shape: half(foot, 1).shape };
}

test('a ramp with a power to its climb is nearly level at its foot and steep at its lip, and its slope agrees with its height', () => {
  const { shape, run, rise } = bridge(), at = t => ({ x: 0, z: -200 - t }), e = 1e-4;
  assert.equal(shapeHeight(shape, at(0)), GROUND);
  assert.ok(Math.abs(shapeHeight(shape, at(run)) - GROUND - rise) < 1e-9 && shapeHeight(shape, at(run / 3)) - GROUND < rise * .06);
  for (const t of [3, run / 2, run - .5]) {
    const slope = -shapeSlope(shape, at(t), {}).z, measured = (shapeHeight(shape, at(t + e)) - shapeHeight(shape, at(t - e))) / (2 * e);
    assert.ok(Math.abs(slope - measured) < 1e-4, `at ${t.toFixed(1)} m`);
  }
  assert.ok(Math.abs(-shapeSlope(shape, at(run - 1e-6), {}).z - .35) < 1e-3, 'as steep at its lip as it was made');
});

test('the river jump: flat out the starter car flies the gap and comes down softly on the other half, and too slow it is in the river', () => {
  const run = (id, speed, boost = false) => {
    const b = bridge(), c = car(b.route, b.scenery, id);
    try {
      c.s = 150; c.speed = speed; c.update(0, {});
      const seen = { events: [], down: null };
      for (let i = 0; i < 8 * 120 && !seen.events.some(e => e.kind === 'jump'); i++) {
        const was = c.aloft;
        c.update(1 / 120, { forward: c.speed < speed ? 1 : 0, boost });
        collideScenery(c, c.scenery, 1 / 120);
        if (was && !c.aloft && seen.down === null) seen.down = c.s;
        seen.events.push(...c.drain());
      }
      // (and on down the far half to the bank)
      for (let i = 0; i < 2 * 120 && !c.sinking; i++) { c.update(1 / 120, { forward: 1 }); collideScenery(c, c.scenery, 1 / 120); }
      return { jump: seen.events.find(e => e.kind === 'jump'), down: seen.down, bridge: b, speed: c.speed, y: c.y, s: c.s, sinking: Boolean(c.sinking) };
    } finally { c.disposeModel(); }
  };
  const flat = run('coast', 33);
  assert.equal(flat.jump?.landing, 'clean', JSON.stringify({ ...flat.jump, from: null }));
  assert.ok(flat.down > flat.bridge.landing && flat.down < flat.bridge.far, `down ${(flat.down - flat.bridge.landing).toFixed(1)} m along the other half`);
  assert.ok(flat.jump.distance >= 30 && flat.jump.impact < HARD_LANDING, `${flat.jump.distance.toFixed(1)} m, down at ${flat.jump.impact.toFixed(1)} m/s onto its slope`);
  assert.ok(flat.speed > 30 && flat.s > flat.bridge.far && Math.abs(flat.y - GROUND) < .05, 'and on down it to the far bank with its speed');
  // A little off the pace it still makes it, and well off it does not
  assert.equal(run('coast', 30).jump?.landing, 'clean');
  const slow = run('coast', 24);
  assert.ok(slow.jump?.landing === 'splash' && slow.sinking, 'short of the other half');
  // The slowest car in the garage needs its boost, the truck does not
  assert.equal(run('micro', 25.4).jump?.landing, 'splash');
  assert.notEqual(run('micro', 35, true).jump?.landing, 'splash');
  assert.notEqual(run('demolition', 31.9).jump?.landing, 'splash');
});

test('a landing kicks up dust from under the wheels, and spray off a wet street', () => {
  for (const underfoot of ['dust', 'spray']) {
    const c = car(road(), chunks(kicker()), 'coast'), bursts = [];
    try {
      c.props = { bits: { burst: (...args) => bursts.push(args) }, underfoot };
      drive(c, 4, 30);
      assert.ok(bursts.length >= 1 && bursts.every(([kind]) => kind === (underfoot === 'spray' ? 'spray' : 'landing')), `${underfoot}: ${bursts.map(b => b[0]).join(' ')}`);
      assert.ok(Math.abs(bursts[0][2] - GROUND) < .5, 'at the road, where it came down');
    } finally { c.disposeModel(); }
  }
});

test('in the air the chase lens opens a little and the seat drops back, and not for someone who asked for less motion', () => {
  const view = calm => {
    const camera = new ThirdPersonCamera(), target = new THREE.Group();
    camera.calm = calm; target.position.set(0, GROUND, 0);
    for (let i = 0; i < 120; i++) camera.update(target, 1 / 60);
    const ground = { fov: camera.camera.fov, back: camera.camera.position.distanceTo(target.position) };
    target.userData.travel = 0;
    for (let i = 0; i < 60; i++) camera.update(target, 1 / 60);
    const air = { fov: camera.camera.fov, back: camera.camera.position.distanceTo(target.position) };
    target.userData.travel = null;
    for (let i = 0; i < 180; i++) camera.update(target, 1 / 60);
    return { ground, air, after: { fov: camera.camera.fov, back: camera.camera.position.distanceTo(target.position) } };
  };
  const { ground, air, after } = view(false);
  assert.ok(air.fov > ground.fov * 1.03 && air.fov < ground.fov * 1.06, `${ground.fov.toFixed(1)} to ${air.fov.toFixed(1)} degrees`);
  assert.ok(air.back > ground.back * 1.08 && air.back < ground.back * 1.16, `${ground.back.toFixed(1)} to ${air.back.toFixed(1)} m back`);
  assert.ok(Math.abs(after.fov - ground.fov) < .05 && Math.abs(after.back - ground.back) < .05, 'and back as it was once it is down');
  const calm = view(true);
  assert.ok(Math.abs(calm.air.fov - calm.ground.fov) < 1e-9 && Math.abs(calm.air.back - calm.ground.back) < 1e-6, 'steady with reduced motion');
});

test('crawled off a ramp\'s lip a car tips down onto the road: no jump, and never left hanging deaf to the pedals', () => {
  for (const speed of [2, 4, 7]) {
    const c = car(road(), chunks(kicker()), 'coast');
    try {
      // (from just short of its foot, for as long as it takes to be over the lip and down)
      c.s = 36; c.update(0, {});
      const seen = drive(c, 14 / speed + 3, speed);
      assert.ok(seen.peak > 1.2 && !seen.events.some(e => e.kind === 'jump'), `up it and off its lip at ${speed} m/s, and no jump`);
      assert.ok(!c.aloft && Math.abs(c.y - GROUND) < .03 && Math.abs(c.pitch) < .04, `down on the road at ${speed} m/s`);
      // (and it answers the throttle)
      const before = c.speed;
      for (let i = 0; i < 120; i++) c.update(1 / 120, { forward: 1 });
      assert.ok(c.speed > before + 4, 'it drives on');
    } finally { c.disposeModel(); }
  }
});

test('a jump\'s time in the air is the time nothing holds the car up, and one that came down on a roof says so', () => {
  const c = car(road(), chunks(kicker()), 'coast');
  try {
    let free = 0;
    const seen = drive(c, 4, 30, car => { if (car.carAir.free > 0 && car.carAir.flight) free += 1 / 120; return {}; });
    const jump = seen.events.find(e => e.kind === 'jump');
    assert.ok(Math.abs(jump.air - free) < .03, `${jump.air.toFixed(2)} s counted, ${free.toFixed(2)} s clear of the ground`);
    assert.equal(jump.roof, false);
  } finally { c.disposeModel(); }
});

test('a car picked with the last one\'s nose at a wall stands in the street behind it, not on the roof', () => {
  // (a building 20 m wide and 30 deep across the road, 12 m high)
  const wall = at => ({ corners: [{ x: -10, z: -at }, { x: 10, z: -at }, { x: 10, z: -at - 30 }, { x: -10, z: -at - 30 }], x: 0, z: -at - 15, reach: Math.hypot(10, 15), top: GROUND + 12 });
  for (const id of GARAGE_IDS.filter(id => !CARS[id].flies)) {
    const c = car(road(), null, 'coast'), nose = c.spec.length / 2 + .1;
    try {
      c.scenery = chunks(wall(nose)); c.update(0, {});
      c.setCar(id); collideScenery(c, c.scenery, 0);
      assert.ok(Math.abs(c.y - GROUND) < .01 && Math.abs(c.pitch) < .01, `${id} ${(c.y - GROUND).toFixed(1)} m up`);
      assert.ok(c.s + c.spec.length / 2 < nose + .01, `${id}'s nose is no further on than the last car's`);
    } finally { c.disposeModel(); }
  }
  // (on a ramp or a mound it sits on that, however high, and on a roof it stays up there)
  for (const [solid, height] of [[mound({ at: 0 }), 1.8], [{ corners: [{ x: -9, z: 9 }, { x: 9, z: 9 }, { x: 9, z: -9 }, { x: -9, z: -9 }], x: 0, z: 0, reach: 13, top: GROUND + 9 }, 9]]) {
    const c = car(road(), chunks(solid), 'coast');
    try {
      c.y = GROUND + height; c.update(0, {}); c.setCar('bus');
      assert.ok(c.y > GROUND + height * .5 && c.y <= GROUND + height, `${(c.y - GROUND).toFixed(2)} m up on what is ${height} m high`);
    } finally { c.disposeModel(); }
  }
});

test('a car clears a hedge it jumps over, slides off one it comes down on, and is stopped by one it drives into', () => {
  const hedge = at => ({ corners: [{ x: -8, z: -at + .3 }, { x: 8, z: -at + .3 }, { x: 8, z: -at - .3 }, { x: -8, z: -at - .3 }], x: 0, z: -at, halfWidth: 8, halfLength: .3, heading: 0, reach: Math.hypot(8, .3), tall: 1.1 });
  // (let down across it)
  const c = car(road(), chunks(hedge(.8)), 'coast');
  try {
    c.y = GROUND + 2; let most = 0;
    for (let i = 0; i < 240; i++) {
      c.update(1 / 120, {}); const { x, z } = c.groundedPosition;
      collideScenery(c, c.scenery, 1 / 120); most = Math.max(most, Math.hypot(c.groundedPosition.x - x, c.groundedPosition.z - z));
    }
    assert.ok(most < .25, `put out ${most.toFixed(2)} m in a step`);
    assert.ok(Math.abs(c.y - GROUND) < .01 && c.s < -c.spec.length / 2 + .8, 'down beside it');
  } finally { c.disposeModel(); }
  // (at speed, a hand's breadth off the ground on a drift's hop, from wherever its steps happen to meet it)
  for (const speed of [12, 32]) for (let start = 20; start < 20.27; start += .03) {
    const d = car(road(), chunks(hedge(42)), 'coast');
    try {
      let nose = 0, hopped = false;
      d.s = start; d.speed = speed; d.update(0, {});
      for (let i = 0; i < 160; i++) {
        if (!hopped && d.s + d.spec.length / 2 > 41.7 - speed * .06) hopped = d.carAir.hop(4.6);
        d.update(1 / 120, { forward: 1 }); collideScenery(d, d.scenery, 1 / 120); nose = Math.max(nose, d.s + d.spec.length / 2 - 41.7);
      }
      assert.ok(hopped);
      assert.ok(nose < .1, `${nose.toFixed(2)} m into it at ${speed} m/s`);
    } finally { d.disposeModel(); }
  }
});

test('a run ended or a car changed out over the river leaves a car that sinks, never one that drives on the water', () => {
  const river = road(s => s > 20 ? WATER : GROUND, s => s > 20);
  for (const sinking of [false, true]) for (const swap of [false, true]) {
    const c = car(river, null, 'coast');
    try {
      c.s = 40; c.y = GROUND + 3; c.speed = 8;
      for (let i = 0; i < 400 && !(sinking ? c.sinking?.time > .3 : i > 5); i++) c.update(1 / 120, {});
      assert.equal(Boolean(c.sinking), sinking); c.drain();
      if (swap) c.setCar('sedan'); else { c.speed = 0; c.update(0, {}); }
      assert.ok(c.sinking, 'put down on the water it goes on sinking');
      const from = c.s, events = [];
      for (let i = 0; i < 240; i++) { c.update(1 / 120, { forward: 1 }); events.push(...c.drain()); }
      assert.ok(Math.abs(c.s - from) < 6 && c.y < WATER, `${(c.s - from).toFixed(0)} m on, ${(c.y - WATER).toFixed(1)} m over the water`);
      assert.equal(events.filter(e => e.kind === 'sunk').length, 1, 'and is fished out');
    } finally { c.disposeModel(); }
  }
});
