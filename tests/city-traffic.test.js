import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CityTraffic, lanesOf } from '../src/city-traffic.js';
import { CityAutodrive } from '../src/city-autodrive.js';
import { junctionControls, cityGreen, JunctionTraffic } from '../src/city-junctions.js';
import { turnPath } from '../src/world/lane-paths.js';
import { navGraph } from '../src/world/nav-graph.js';
import { DrivingController } from '../src/vehicle.js';
import { citydriverRoute, journeyStart, onRoadAt, roadAt, surfaceAt, ROAD_LEVEL } from '../src/world/city-route.js';
import { trafficContact, collideScenery, sceneryContacts } from '../src/collision.js';
import { LooseProps } from '../src/loose-props.js';
import { cityAssets } from '../src/world/city-assets.js';
import { cityWalker } from '../src/world/city-walkers.js';

test('traffic spawns on the streets around the car, drives on and stays on the road', () => {
  const scene = new THREE.Scene(), player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
  const traffic = new CityTraffic(scene, player.route, player.s, 'city', player.u);
  try {
    // (24 cars, a bus and the cars with a job, which may be resting out of sight: see buses.test.js)
    assert.equal(traffic.vehicles.length, 28);
    for (const car of traffic.vehicles) {
      if ((car.service || car.duty) && !car.edge) continue;
      assert.ok(car.edge && Number.isFinite(car.s) && Number.isFinite(car.u));
      assert.ok(Math.hypot(car.s - player.s, car.u - player.u) < 400);
      assert.ok(onRoadAt(car.s, car.u), 'spawned on a street');
      assert.ok(Math.abs(car.position.y - 24) < 1e-6);
    }
    let moved = 0;
    for (let i = 0; i < 600; i++) traffic.update(1 / 60, player);
    for (const car of traffic.vehicles) {
      assert.ok(Number.isFinite(car.speed) && car.speed >= 0);
      if (!car.edge) continue;
      // On the carriageway: a road, or a corner the curb rounds off
      assert.equal(surfaceAt(car.s, car.u), 'road', 'still on a street after ten seconds');
      if (car.speed > 1) moved++;
    }
    assert.ok(moved > 8, `${moved} cars moving`);
    traffic.render(1, 0);
    for (const car of traffic.vehicles) assert.ok(Number.isFinite(car.car.position.x));
  } finally { traffic.dispose(); player.disposeModel(); }
});

test('traffic shows its brake lamps as it slows and stands, without blinking them, and turns its wheels as it rolls', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi'), traffic = new CityTraffic(new THREE.Scene(), player.route, player.s, 'city', player.u);
  try {
    const seen = new Map();
    let standing = 0, braking = 0, cruising = 0, changes = 0, blinks = 0, rolled = 0;
    for (let i = 0; i < 40 * 60; i++) {
      const before = new Map(traffic.vehicles.map(car => [car, { speed: car.speed, along: car.along, edge: car.edge, rolled: car.rolling.value.x }]));
      traffic.update(1 / 60, player);
      for (const car of traffic.vehicles) {
        const was = before.get(car), last = seen.get(car) ?? { steady: 0, slowing: 0, still: 0, lit: null, at: -99 };
        if (!car.edge || car.edge !== was.edge || car.loose || car.recover || !(car.along >= was.along)) { seen.delete(car); continue; }
        const slowed = (was.speed - car.speed) * 60, lit = car.brakeLamp.value;
        last.slowing = slowed > 3 ? last.slowing + 1 : 0; last.steady = slowed <= .3 && car.speed > 2 ? last.steady + 1 : 0; last.still = car.speed < .2 ? last.still + 1 : 0;
        if (last.slowing > 12) { braking++; assert.ok(lit > .85, `${lit} braking`); }
        if (last.still > 12) { standing++; assert.ok(lit > .85, `${lit} standing`); }
        if (last.steady > 60) { cruising++; assert.ok(lit < .05, `${lit} cruising`); }
        if (last.lit !== null && lit > .5 !== last.lit) { changes++; if (i - last.at < 9) blinks++; last.at = i; }
        last.lit = lit > .5;
        // (as far as it has gone, in its model's own meters)
        const turned = car.rolling.value.x - was.rolled;
        if (turned >= 0 && car.speed > 1) { rolled++; assert.ok(Math.abs(turned * (car.spec.scale ?? 1) - car.speed / 60) < 1e-6, 'its wheels turn with the road'); }
        seen.set(car, last);
      }
    }
    assert.ok(braking > 100 && standing > 100 && cruising > 1000 && rolled > 1000, `${braking} braking, ${standing} standing, ${cruising} cruising`);
    assert.ok(changes > 10 && blinks <= changes * .1, `${blinks} blinks in ${changes} changes`);
  } finally { traffic.dispose(); player.disposeModel(); }
});

test('traffic turns up out of the player\'s sight, or failing that as far off as it can, growing to its size', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
  const traffic = new CityTraffic(new THREE.Scene(), player.route, player.s, 'city', player.u), cars = traffic.vehicles.filter(car => !car.service && !car.duty);
  const off = car => Math.hypot(car.s - player.s, car.u - player.u);
  try {
    traffic.update(1 / 60, player);
    traffic.sees = s => s > player.s;
    for (const car of cars) {
      assert.ok(traffic.spawn(car, player.s, player.u));
      assert.ok(car.s < player.s + 3 && off(car) >= 150 && car.since === undefined, `${(car.s - player.s).toFixed(0)} m on, in sight`);
    }
    // (everywhere in sight)
    traffic.sees = () => true;
    let sum = 0;
    for (const car of cars) { assert.ok(traffic.spawn(car, player.s, player.u)); sum += off(car); }
    assert.ok(sum / cars.length > 290, `${(sum / cars.length).toFixed(0)} m off`);
    traffic.render(1, 0); assert.ok(cars.every(car => car.car.scale.x < .2));
    for (let i = 0; i < 40; i++) traffic.update(1 / 60, player);
    traffic.render(1, 0); assert.ok(cars.every(car => car.car.scale.x === 1 || car.since !== undefined) && cars.filter(car => car.car.scale.x === 1).length > cars.length * .8);
    // (borrowed as it turns up, a car is its own size)
    traffic.spawn(cars[0], player.s, player.u); traffic.render(1, 0); traffic.take(cars[0]);
    assert.equal(cars[0].car.scale.x, 1); traffic.giveBack(cars[0]);
  } finally { traffic.dispose(); player.disposeModel(); }
});

test('every junction is controlled and the signal cycle alternates', () => {
  const nav = navGraph(), controls = junctionControls(nav);
  assert.ok(controls.size > 30);
  let signals = 0, stops = 0, priority = 0;
  for (const [node, control] of controls) {
    assert.ok(node.edges.length >= 3);
    for (const [edge, approach] of control.approaches) {
      assert.ok(['signal', 'stop', 'yield', 'priority'].includes(approach.kind));
      // The stop line stands behind the crosswalk, which starts where the
      // road leaves the junction: under half its street, or what the junction
      // at the street's other end and a car waiting at this one leave of it
      const far = controls.get(nav.nodes[edge.a === node.id ? edge.b : edge.a])?.approaches.get(edge)?.clear ?? 0;
      assert.ok(approach.clear >= 1 && approach.clear <= 34 && (approach.clear <= edge.length * .45 + 1e-9 || approach.clear + far + 8 <= edge.length + 1e-9), `clear ${approach.clear} on a ${Math.round(edge.length)} m street`);
      assert.ok(approach.stopDistance > approach.clear + 3 && (!approach.link || approach.kind === 'priority'));
      if (approach.kind === 'signal') signals++; else if (approach.kind === 'stop') stops++; else priority++;
    }
    if (control.signal) assert.ok([...control.approaches.values()].some(a => a.axis === 'north') && [...control.approaches.values()].some(a => a.axis === 'east'));
  }
  assert.ok(signals > 4 && stops > 4 && priority > 4, `${signals} signal, ${stops} stop, ${priority} priority approaches`);
  assert.equal(cityGreen('north', 5), true); assert.equal(cityGreen('east', 5), false);
  assert.equal(cityGreen('north', 15), false); assert.equal(cityGreen('east', 15), true);
  // A car on red stops at the line; on green it carries on
  const [node, control] = [...controls].find(([, c]) => c.signal);
  const [edge, approach] = [...control.approaches].find(([, a]) => a.kind === 'signal');
  const direction = edge.b === node.id ? 1 : -1, junctions = new JunctionTraffic(nav);
  const next = nav.choices(edge, direction)[0], spec = { width: 2, length: 4.4 };
  const driver = { edge, direction, next, turn: turnPath(nav, edge, direction, next), along: edge.length - approach.stopDistance - 20, speed: 10, spec };
  junctions.tick(approach.axis === 'north' ? 15 : 5);
  const red = junctions.limit(driver, [], null, 1 / 60);
  assert.ok(red < 20 && red > 0, `red limit ${red}`);
  junctions.tick(junctions.time + 10);
  driver.along = edge.length - approach.stopDistance - 10;
  assert.equal(junctions.limit(driver, [], null, 1 / 60), Infinity);
});

test('two cars never cross paths in a junction: the second waits until the first is through', () => {
  const nav = navGraph(), controls = junctionControls(nav), spec = { width: 2, length: 4.4 };
  // A junction where a side street stops for a road that does not
  const [node, control] = [...controls].find(([, c]) => !c.signal && [...c.approaches.values()].some(a => a.kind === 'stop') && [...c.approaches.values()].some(a => a.kind === 'priority' && !a.link));
  const arm = kind => [...control.approaches].find(([, a]) => a.kind === kind && !a.link);
  const drive = ([edge, approach], along) => {
    const direction = edge.b === node.id ? 1 : -1, choices = nav.choices(edge, direction);
    return { edge, direction, choices, approach, along: edge.length - approach.stopDistance - along, speed: 0, spec };
  };
  const junctions = new JunctionTraffic(nav);
  const main = drive(arm('priority'), 10), side = drive(arm('stop'), 1.9);
  // The main road's car goes straight on; the side street's crosses its path
  const plan = (driver, choice) => { driver.next = choice; driver.turn = turnPath(nav, driver.edge, driver.direction, choice); };
  plan(main, main.choices[0]);
  const crossing = side.choices.find(choice => { plan(side, choice); return junctions.conflict(junctions.movement(main.edge, main.direction, main.next, main.turn), junctions.movement(side.edge, side.direction, side.next, side.turn)); });
  assert.ok(crossing, 'the side street crosses the main road');
  plan(side, crossing);
  main.speed = 12;
  // The side street's car has stopped at its line; the main road's car, close, has the right of way
  for (let i = 0; i < 60; i++) junctions.limit(side, [main], null, 1 / 60);
  assert.ok(junctions.limit(side, [main], null, 1 / 60) < 1, 'gives way to the main road');
  assert.equal(junctions.limit(main, [side], null, 1 / 60), Infinity);
  // Once the main road's car has the junction, the side street's cannot take it
  main.speed = 0;
  assert.ok(junctions.limit(side, [main], null, 1 / 60) < 1, 'waits while the junction is taken');
  // and once it is through and clear, it can
  main.edge = main.next.edge; main.direction = main.next.direction; main.along = 30; main.next = null; main.turn = null;
  junctions.limit(main, [side], null, 1 / 60);
  assert.equal(junctions.limit(side, [main], null, 1 / 60), Infinity);
});

test('turns worked out ahead change nothing: the traffic drives the same with it or without', () => {
  const run = warm => {
    const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
    const traffic = new CityTraffic(new THREE.Scene(), player.route, player.s, 'city', player.u), states = [];
    let jobs = 0;
    if (warm) { const next = traffic.warmNext.bind(traffic); traffic.warmNext = () => { const job = next(); if (job) jobs++; return job; }; }
    else traffic.warm = () => {};
    try {
      for (let i = 0; i < 60 * 20; i++) {
        traffic.update(1 / 60, player);
        states.push(traffic.vehicles.map(car => [car.s, car.u, car.heading, car.speed, car.lane, car.generation, car.edge?.id, car.along].join()).join('|'));
      }
      return { states, jobs };
    } finally { traffic.dispose(); player.disposeModel(); }
  };
  const warmed = run(true), plain = run(false);
  assert.ok(warmed.jobs > 20, `${warmed.jobs} pieces of work done ahead`);
  const first = warmed.states.findIndex((state, i) => state !== plain.states[i]);
  assert.equal(first, -1, `first differs at step ${first}`);
});

test('a minute of traffic round the start: no two cars ever overlap and none is left stuck', () => {
  const scene = new THREE.Scene(), start = journeyStart();
  // The player's car parked off the road near the start, out of everyone's way
  const spot = (() => { for (let r = 10; r < 90; r += 4) for (let a = 0; a < 12; a++) { const s = start.s + Math.sin(a) * r, u = start.u + Math.cos(a) * r, road = roadAt(s, u, 30); if (!road || road.distance > road.road.profile.halfWidth + 6) return { s, u }; } return start; })();
  const player = { s: spot.s, u: spot.u, heading: 0, speed: 0, groundedPosition: new THREE.Vector3(1e5, 0, 1e5), velocity: new THREE.Vector3(), spec: { width: 1.9, length: 4.4, mass: 1300 }, resolveTrafficCollision() {} };
  const traffic = new CityTraffic(scene, citydriverRoute, spot.s, 'city', spot.u);
  try {
    const still = new Map(), box = car => ({ x: car.u, z: -car.s, heading: car.heading, halfWidth: car.spec.width / 2 - .05, halfLength: car.spec.length / 2 - .1 });
    let longest = 0, travelled = 0;
    for (let f = 0; f < 60 * 60; f++) {
      traffic.update(1 / 60, player);
      const cars = traffic.vehicles.filter(car => car.edge && car.car.visible);
      for (const car of cars) {
        travelled += car.speed / 60;
        still.set(car, car.speed < .3 ? (still.get(car) ?? 0) + 1 / 60 : 0);
        longest = Math.max(longest, still.get(car));
      }
      for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i], b = cars[j];
        if (Math.abs(a.s - b.s) > 8 || Math.abs(a.u - b.u) > 8) continue;
        const contact = trafficContact(box(a), box(b));
        assert.ok(!contact || contact.depth < .1, `cars ${a.index} and ${b.index} overlap at ${a.u.toFixed(0)},${a.s.toFixed(0)}`);
      }
    }
    assert.ok(longest < 40, `a car stood still for ${longest.toFixed(0)} s`);
    assert.ok(travelled / 60 / 24 > 4, `traffic moved at ${(travelled / 60 / 24).toFixed(1)} m/s`);
  } finally { traffic.dispose(); }
});

test('autodrive follows the street ahead and keeps the car on the road through junctions', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi'), autodrive = new CityAutodrive({ random: () => .1 });
  const traffic = { enabled: false, vehicles: [], time: 0 };
  try {
    player.toggleFreeDriving();
    assert.ok(autodrive.canStart(player));
    assert.ok(autodrive.toggle());
    let offRoad = 0;
    for (let i = 0; i < 60 * 40; i++) {
      const state = autodrive.update(player, traffic, player.stats.topSpeed, 1 / 60);
      assert.ok(state.touchDrive || state.handbrake, 'autodrive always answers');
      player.update(1 / 60, state);
      const road = roadAt(player.s, player.u);
      if (!road || road.distance > road.road.profile.halfWidth + .5) offRoad++;
    }
    assert.ok(player.distance > 250, `drove ${player.distance} m`);
    assert.ok(offRoad < 60, `${offRoad} ticks off the road`);
  } finally { player.disposeModel(); }
});

test('autodrive never loses its way: it never whips round, circles on the spot or leaves the tarmac', () => {
  // (the streams of turns that, before, lost the car in a wide road's outer
  // lane beside a side street leaving at a slant, and in a junction's turns)
  for (const seed of [7, 108, 209]) {
    const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
    const traffic = new CityTraffic(new THREE.Scene(), player.route, player.s, 'city', player.u);
    let k = seed;
    const autodrive = new CityAutodrive({ random: () => (k = (k * 16807) % 2147483647) / 2147483647 });
    try {
      player.toggleFreeDriving(); autodrive.toggle();
      let heading = player.heading, whips = 0, offRoad = 0;
      const trail = [];
      for (let i = 0; i < 60 * 150; i++) {
        const state = autodrive.update(player, traffic, player.stats.topSpeed, 1 / 60);
        player.update(1 / 60, state);
        traffic.update(1 / 60, player);
        const turned = Math.abs(Math.atan2(Math.sin(player.heading - heading), Math.cos(player.heading - heading)));
        if (turned > Math.PI / 2 && Math.abs(player.speed) > 2) whips++;
        heading = player.heading;
        if (surfaceAt(player.s, player.u) !== 'road') offRoad++;
        trail.push({ s: player.s, u: player.u, moving: Math.abs(player.speed) > 3 });
        // Moving, it gets somewhere: over ten seconds at speed it covers ground
        if (i >= 600 && i % 60 === 0 && trail.slice(i - 600).every(p => p.moving)) {
          const then = trail[i - 600];
          assert.ok(Math.hypot(player.s - then.s, player.u - then.u) > 20, `circling at ${player.u.toFixed(0)},${player.s.toFixed(0)}`);
        }
      }
      assert.equal(whips, 0, `whipped round ${whips} times`);
      assert.ok(offRoad < 60, `${offRoad} ticks off the tarmac`);
      assert.ok(player.distance > 800, `drove ${player.distance.toFixed(0)} m`);
    } finally { traffic.dispose(); player.disposeModel(); }
  }
});

// Cars pinned to a long, plain street near the start (with no median, or
// one that `where` picks), the rest out of the way: [along, speed, model
// name, lane (its curb lane), direction (1)] each
function pinnedStreet(player, cars, where = e => !e.profile.median, reach = 100) {
  const traffic = new CityTraffic(new THREE.Scene(), player.route, player.s, 'city', player.u), start = journeyStart();
  // (plain: straight over its first 100 m, or as far as the test stages cars,
  // within a meter, so no car slows there for a bend and meets a blow late; or
  // the nearest to that the city has)
  const straight = (e, within) => {
    const a = traffic.nav.pose(e, 0, 1, 0), b = traffic.nav.pose(e, reach, 1, 0), l = Math.hypot(b.u - a.u, b.s - a.s) || 1;
    return Array.from({ length: reach / 10 + 1 }, (_, k) => traffic.nav.pose(e, k * 10, 1, 0)).every(p => Math.abs((p.u - a.u) * (b.s - a.s) - (p.s - a.s) * (b.u - a.u)) / l < within);
  };
  const long = traffic.nav.edges.filter(e => e.kind !== 'path' && e.length > Math.max(160, reach) && where(e)), plain = [1, 2, 4, 8].map(within => long.filter(e => straight(e, within))).find(list => list.length) ?? [];
  const edge = plain.sort((a, b) => {
    const m = e => e.points[Math.floor(e.points.length / 2)];
    return Math.hypot(m(a).y - start.s, m(a).x - start.u) - Math.hypot(m(b).y - start.s, m(b).x - start.u);
  })[0];
  for (const car of traffic.vehicles) { car.edge = null; car.car.visible = false; car.s = car.u = 1e6; car.position.set(1e6, 0, 1e6); }
  traffic.spawn = () => false; traffic.junctions.limit = () => Infinity;
  const used = new Set(), pinned = cars.map(([along, speed, model = 'hatchback', lane = edge.profile.lane, direction = 1]) => {
    const car = traffic.vehicles.find(c => c.spec.name === model && !used.has(c));
    used.add(car);
    Object.assign(car, { edge, direction, along, next: null, turn: null, after: null, stopWait: 0, loose: null, recover: null, rock: null, dazed: 0, shoved: false, tries: 0, stranded: 0 });
    traffic.settle(car, lane);
    car.cruiseSpeed = car.speed = speed; car.pace = speed / edge.profile.speed; car.car.visible = true;
    traffic.choose(car); traffic.pose(car);
    return car;
  });
  return { traffic, edge, pinned };
}
// Someone watching from well off the street, out of everyone's way
function onlooker(traffic, edge, along) {
  const p = traffic.nav.pose(edge, along, 1, -edge.profile.halfWidth - 15);
  traffic.lastS = p.s; traffic.lastU = p.u;
  return { s: p.s, u: p.u, heading: 0, speed: 0, airborne: true, groundedPosition: new THREE.Vector3(1e5, 0, 1e5) };
}

test('an aircraft parked on a roof does not block or collide with traffic below', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
  const { traffic, edge, pinned: [car] } = pinnedStreet(player, [[30, 10]]);
  const rail = traffic.nav.pose(edge, 50, 1, edge.profile.lane);
  const aircraft = new DrivingController(citydriverRoute, rail, 'helicopter'), parked = aircraft.actor.body;
  parked.loose = { vx: 0, vz: 0, spin: 0 }; parked.handbrake = true; aircraft.actor.transfer('parked');
  traffic.playerCars.push(parked);
  const observer = onlooker(traffic, edge, 30);
  try {
    const ground = parked.position.y;
    parked.perch = ground + 30; parked.position.y = parked.perch;
    assert.equal(traffic.following(car, observer), Infinity, 'no braking for an aircraft above the lane');
    const nearby = []; traffic.others(car, observer, other => nearby.push(other));
    assert.ok(!nearby.includes(parked), 'lane changes ignore it too');
    car.loose = { vx: 0, vz: -10, spin: 0 }; car.s = parked.s; car.u = parked.u; traffic.pose(car);
    assert.equal(traffic.crowded(car), false, 'the road below it is free');
    const before = { s: parked.s, u: parked.u, y: parked.position.y };
    traffic.knockOn(car);
    assert.deepEqual({ s: parked.s, u: parked.u, y: parked.position.y }, before, 'a crash below leaves the aircraft alone');
    assert.deepEqual(parked.loose, { vx: 0, vz: 0, spin: 0 });
    car.loose = null; car.along = 30; traffic.pose(car);
    parked.perch = undefined; parked.position.y = ground;
    assert.ok(Number.isFinite(traffic.following(car, observer)), 'the same aircraft on the road still blocks it');
  } finally { traffic.playerCars.length = 0; traffic.dispose(); aircraft.disposeModel(); player.disposeModel(); }
});

test('nudging a parked aircraft on its roof preserves its height', () => {
  const aircraft = new DrivingController(citydriverRoute, journeyStart(), 'helicopter');
  const traffic = new CityTraffic(new THREE.Scene(), aircraft.route, aircraft.s, 'city', aircraft.u);
  try {
    const car = aircraft.actor.body;
    car.perch = car.position.y + 30; car.position.y = car.perch;
    traffic.nudge(car, .2, .1);
    assert.equal(car.position.y, car.perch);
  } finally { traffic.dispose(); aircraft.disposeModel(); }
});

test('rear, head-on and reversing impacts with city traffic separate the cars and report the blow', () => {
  for (const kind of ['rear', 'head-on', 'reverse', 'hit from behind']) {
    const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
    player.toggleFreeDriving();
    const { traffic, pinned: [car] } = pinnedStreet(player, [[60, 16]]);
    try {
      const heading = car.heading, gap = (player.spec.length + car.spec.length) / 2 - .3;
      const ahead = kind === 'rear' ? -gap : gap;
      player.s = car.s + Math.cos(heading) * ahead; player.u = car.u + Math.sin(heading) * ahead;
      player.heading = player.slideHeading = heading + (kind === 'head-on' ? Math.PI : 0);
      player.speed = kind === 'reverse' ? -7 : kind === 'hit from behind' ? 4 : 28;
      player.update(0, {});
      const distance = player.distance, impacts = player.audioTelemetry.impactSerial;
      const before = { player: player.velocity, traffic: traffic.motion(car) };
      assert.ok(trafficContact(player.motion(), traffic.motion(car)), kind);
      traffic.collidePlayer(car, player);
      assert.equal(trafficContact(player.motion(), traffic.motion(car)), null, kind);
      assert.equal(player.distance, distance);
      assert.equal(player.audioTelemetry.impactSerial, impacts + 1, kind);
      assert.equal(player.audioTelemetry.speed, player.speed);
      assert.deepEqual(player.currentPose.position, player.groundedPosition);
      assert.notDeepEqual(player.velocity, before.player, kind);
      const after = traffic.motion(car);
      assert.ok(Math.hypot(after.vx - before.traffic.vx, after.vz - before.traffic.vz) > 1, kind);
      if (kind === 'rear') assert.ok(car.speed > 16 && player.speed < 28);
      if (kind === 'hit from behind') assert.ok(player.speed > 4 && car.speed < 16);
    } finally { traffic.dispose(); player.disposeModel(); }
  }
});

test('a full-speed drive hits a stopped city car without tunnelling through it', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
  player.toggleFreeDriving();
  const { traffic, edge, pinned: [car] } = pinnedStreet(player, [[60, 0]]);
  try {
    const pose = traffic.nav.pose(edge, 45, 1, car.lane);
    player.s = pose.s; player.u = pose.u; player.heading = player.slideHeading = pose.heading; player.speed = 28;
    player.update(0, {});
    const impacts = player.audioTelemetry.impactSerial;
    let hit = false;
    for (let i = 0; i < 60; i++) {
      player.update(1 / 60, { forward: true }); traffic.update(1 / 60, player);
      const ahead = (car.u - player.u) * Math.sin(pose.heading) + (car.s - player.s) * Math.cos(pose.heading);
      assert.ok(ahead > 0, 'the player stays behind the car it hits');
      if (player.audioTelemetry.impactSerial > impacts) hit = true;
    }
    assert.ok(hit, 'the simulation resolved an impact');
  } finally { traffic.dispose(); player.disposeModel(); }
});

test('a city car shoved above its cruise speed coasts down without hard braking', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
  const { traffic, edge, pinned: [car] } = pinnedStreet(player, [[40, 16]]);
  try {
    const observer = onlooker(traffic, edge, 40);
    car.speed = 24; car.shoved = true;
    for (let i = 0; i < 60; i++) traffic.update(1 / 60, observer);
    assert.ok(car.speed > 19 && car.speed < 21, `shoved car is doing ${car.speed} m/s`);
  } finally { traffic.dispose(); player.disposeModel(); }
});

// The player's car square to the lane at `along`, `across` meters to its left and `ahead` meters on
function besideLane(traffic, edge, player, along, across, ahead, speed) {
  const rail = traffic.nav.pose(edge, along, 1, edge.profile.lane), h = rail.heading;
  player.s = rail.s + Math.sin(h) * across + Math.cos(h) * ahead; player.u = rail.u - Math.cos(h) * across + Math.sin(h) * ahead;
  player.heading = player.slideHeading = h + Math.PI / 2; player.speed = speed; player.update(0, {});
}
// A side-on hit, coasting into it from 18 m/s so every car meets it at the
// same speed: how fast the blow sent the struck car across its lane, and the
// player's speed just after. (Not how far it went: that was as far as the
// buildings along the street let it, and on to wherever it drove back to its
// lane from; and with the throttle held, a quick car hit harder than a heavy one.)
function tBone(id, model) {
  const player = new DrivingController(citydriverRoute, journeyStart(), id);
  player.toggleFreeDriving();
  const { traffic, edge, pinned: [car] } = pinnedStreet(player, [[40, 10, model]]);
  // (and the struck car holds its speed: braking for the player it saw
  // coming, sooner for a longer car and on a bending street, it was met by a
  // glancing blow or none)
  traffic.following = () => Infinity;
  try {
    besideLane(traffic, edge, player, 40, 9, 5, 18);
    let thrown = 0, after = null;
    for (let i = 0; i < 120 * 2; i++) {
      player.update(1 / 120, {}); traffic.update(1 / 120, player);
      if (car.loose) thrown = Math.max(thrown, Math.abs(car.loose.vx * Math.cos(car.laneHeading) + car.loose.vz * Math.sin(car.laneHeading)));
      if (car.loose && after === null) after = i + 36;
      if (i === after) after = Math.hypot(player.velocity.x, player.velocity.z);
    }
    return { thrown, speed: after };
  } finally { traffic.dispose(); player.disposeModel(); }
}

test('a car struck side-on is knocked loose, skids to rest, then steers back onto its lane and drives on', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
  player.toggleFreeDriving();
  const { traffic, edge, pinned: [car] } = pinnedStreet(player, [[40, 12]]);
  try {
    besideLane(traffic, edge, player, 40, 9, 5.5, 17);
    const impacts = player.audioTelemetry.impactSerial, seen = new Set(), blows = [];
    traffic.onDamage = (struck, closing) => { if (struck === car) blows.push(closing); };
    let spun = 0, rocked = 0, restedOff = 0;
    for (let i = 0; i < 120 * 16; i++) {
      player.update(1 / 120, { forward: i < 120, brake: i >= 120 }); traffic.update(1 / 120, player);
      const state = car.loose ? 'loose' : car.recover ? 'back' : 'lane';
      if (state === 'back' && !seen.has('back')) {
        const line = traffic.nav.pose(edge, car.along, 1, car.lane);
        restedOff = Math.hypot(car.s - line.s, car.u - line.u);
      }
      seen.add(state);
      if (car.loose) spun = Math.max(spun, Math.abs(Math.atan2(Math.sin(car.heading - car.laneHeading), Math.cos(car.heading - car.laneHeading))));
      rocked = Math.max(rocked, Math.abs(car.rock?.roll ?? 0));
      assert.ok([car.s, car.u, car.heading, car.speed].every(Number.isFinite));
      assert.notEqual(surfaceAt(car.s, car.u), 'water');
    }
    assert.ok(player.audioTelemetry.impactSerial > impacts, 'they met');
    assert.ok(Math.max(...blows) > 10, `and the blow was reported, for a demolition run to price (${blows.map(b => b.toFixed(1))})`);
    assert.ok(seen.has('loose') && seen.has('back'), [...seen].join());
    assert.ok(spun > .5 && rocked > .02 && restedOff > 2, `spun ${spun}, rocked ${rocked}, came to rest ${restedOff} m off its lane`);
    assert.ok(!car.loose && !car.recover && car.speed > 3, `back in its lane at ${car.speed} m/s`);
  } finally { traffic.dispose(); player.disposeModel(); }
});

test('weight decides a side-on hit: a truck throws a hatchback further than the taxi does, and a light racer barely shifts a van', () => {
  const taxi = tBone('taxi', 'hatchback'), truck = tBone('rig', 'hatchback'), racer = tBone('taxiFormula', 'van'), taxiVan = tBone('taxi', 'van');
  assert.ok(truck.thrown > taxi.thrown && taxi.thrown > taxiVan.thrown && taxiVan.thrown > racer.thrown, JSON.stringify({ taxi, truck, taxiVan, racer }));
  assert.ok(truck.speed > 14 && truck.speed > taxi.speed && taxi.speed > racer.speed, 'and the heavier car carries on the faster');
});

test('pushing another car goes only as hard as the tires grip: a truck shoves a stopped van aside, a light racer cannot', () => {
  const shove = id => {
    const player = new DrivingController(citydriverRoute, journeyStart(), id);
    player.toggleFreeDriving();
    const { traffic, edge, pinned: [van] } = pinnedStreet(player, [[40, 0, 'van']]);
    try {
      van.cruiseSpeed = 0;
      besideLane(traffic, edge, player, 40, 1.05 + player.spec.length / 2 + .3, 0, 2);
      const from = { s: van.s, u: van.u };
      for (let i = 0; i < 120 * 3; i++) { player.update(1 / 120, { forward: true }); traffic.update(1 / 120, player); }
      return Math.hypot(van.s - from.s, van.u - from.u);
    } finally { traffic.dispose(); player.disposeModel(); }
  };
  const truck = shove('rig'), racer = shove('taxiFormula');
  assert.ok(truck > 5 && racer < 1.5, `truck ${truck} m, racer ${racer} m`);
});

test('a car shoved into the one ahead knocks it on, and the two are kept apart', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
  player.toggleFreeDriving();
  // (a car's length and a little over three meters between them)
  const { traffic, edge, pinned: [behind, ahead] } = pinnedStreet(player, [[50, 8], [55.7, 8]]);
  try {
    const rail = traffic.nav.pose(edge, 50, 1, edge.profile.lane), h = rail.heading;
    // From behind and a little to one side, so the blow sets the first car turning
    // (half a car's width over: less, and its corner only shoulders the car aside)
    player.s = rail.s - Math.cos(h) * 14 + Math.sin(h) * .8; player.u = rail.u - Math.sin(h) * 14 - Math.cos(h) * .8; player.heading = player.slideHeading = h; player.speed = 30; player.update(0, {});
    const box = car => ({ x: car.position.x, z: car.position.z, heading: car.heading, halfWidth: car.spec.width / 2 - .05, halfLength: car.spec.length / 2 - .1 });
    let knocked = false;
    for (let i = 0; i < 120 * 4; i++) {
      player.update(1 / 120, { forward: i < 60 }); traffic.update(1 / 120, player);
      knocked ||= Boolean(ahead.rock || ahead.loose);
      const contact = trafficContact(box(behind), box(ahead));
      assert.ok(!contact || contact.depth < .2, `overlapping by ${contact?.depth}`);
      for (const car of [behind, ahead]) assert.ok([car.s, car.u, car.heading, car.speed].every(Number.isFinite));
    }
    assert.ok(knocked, 'the car ahead took a blow too');
  } finally { traffic.dispose(); player.disposeModel(); }
});

test('traffic brakes for furniture lying in its lane and waits for anyone knocked down; held up by furniture, it edges through, shoving it aside', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
  player.toggleFreeDriving();
  const { traffic, edge, pinned: [car] } = pinnedStreet(player, [[30, 10]]);
  const props = new LooseProps(new THREE.Scene(), new THREE.MeshBasicMaterial());
  traffic.props = props;
  // (the player well behind it, in the same lane)
  const back = traffic.nav.pose(edge, 2, 1, edge.profile.lane);
  player.s = back.s; player.u = back.u; player.heading = player.slideHeading = back.heading; player.update(0, {});
  // Something lying across its lane `along` the street, settled
  const lying = (kind, geometry, along, person = false) => {
    const rail = traffic.nav.pose(edge, along, 1, edge.profile.lane), h = rail.heading, across = new THREE.Vector3(Math.cos(h), 0, Math.sin(h));
    const at = new THREE.Vector3(rail.u, ROAD_LEVEL + .3, -rail.s).addScaledVector(across, -.6), turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), across);
    const body = props.add({ kind, geometry, person }, new THREE.Matrix4().compose(at, turn, new THREE.Vector3(1, 1, 1)));
    for (let i = 0; i < 120 * 3 && !body.asleep; i++) props.update(1 / 120, player, traffic);
    return body;
  };
  const matrix = new THREE.Matrix4(), run = (seconds, body, watch) => {
    for (let i = 0; i < seconds * 120; i++) {
      traffic.update(1 / 120, player); props.update(1 / 120, player, traffic);
      if (body.piece.person) props.personMatrix(body, matrix);
      watch?.(i);
    }
  };
  try {
    // A bench lying in the lane 25 m on: it stops short of it, and after a
    // while edges on into it, at a walk, shoving it out of the way
    const bench = lying('bench', cityAssets.bench, 55), from = bench.p.clone();
    let stopped = null, touched = null;
    run(5, bench, i => { if (car.speed < .05 && stopped === null) stopped = i; if (bench.p.distanceTo(from) > .05 && touched === null) touched = i; });
    assert.ok(stopped !== null && touched === null, 'stopped short of the bench');
    // (the pace it pushes at, while the bench is still ahead of it; past it, it drives on)
    let fastest = 0, past = false;
    run(10, bench, () => {
      const ahead = (bench.p.x - car.position.x) * Math.sin(car.heading) - (bench.p.z - car.position.z) * Math.cos(car.heading);
      if (bench.p.distanceTo(from) > .05 && ahead > 0) fastest = Math.max(fastest, car.speed);
      past ||= car.along > 60;
    });
    assert.ok(bench.p.distanceTo(from) > .5, `then shoved it on (${bench.p.distanceTo(from).toFixed(2)} m)`);
    assert.ok(fastest < 2.5, `at a walk (${fastest.toFixed(1)} m/s)`);
    assert.ok(past, 'and drove on past it');
    props.remove(bench);
    // A bus shelter, too heavy to shove at once: it goes round it, or after
    // a while pushes it on (it waited behind one, or a fallen tree, for ever)
    car.along = 20; car.speed = car.cruiseSpeed; car.waited = 0; traffic.pose(car);
    const shelter = lying('shelter', cityAssets.shelter, 55);
    let by = null;
    run(40, shelter, i => { if (by === null && (car.edge !== edge || car.along > 64)) by = i / 120; });
    assert.ok(by !== null && by > 4, `past the shelter after ${by?.toFixed(0)} s`);
    props.remove(shelter);
    Object.assign(car, { edge, direction: 1, next: null, turn: null, after: null }); traffic.settle(car, edge.profile.lane); traffic.choose(car);
    // Someone knocked down in the lane: it stops and waits, however long
    car.along = 30; car.speed = car.cruiseSpeed; car.waited = 0; traffic.pose(car);
    const person = lying('person', cityWalker, 55, true), lies = person.p.clone();
    run(8, person);
    assert.ok(car.speed < .05 && car.along < 55 - car.spec.length / 2 - 1, `stopped short of them (${(55 - car.along).toFixed(1)} m off)`);
    assert.ok(person.p.distanceTo(lies) < .02, 'and never touched them');
  } finally { traffic.dispose(); props.dispose(); player.disposeModel(); }
});

test('a loose car pinned against a building gives no further: the player pushing it is stopped instead of pressing it into the wall', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'rig');
  player.toggleFreeDriving();
  const { traffic, edge, pinned: [car] } = pinnedStreet(player, [[50, 0]]);
  try {
    // Knocked loose and at rest, a building's wall hard against its right side
    Object.assign(car, { loose: { vx: 0, vz: 0, spin: 0 }, stranded: 100 });
    const rail = traffic.nav.pose(edge, 50, 1, edge.profile.lane), h = rail.heading, fx = Math.sin(h), fz = -Math.cos(h), ax = Math.cos(h), az = Math.sin(h);
    const side = car.spec.width / 2 + .02, corner = (along, across) => ({ x: rail.u + fx * along + ax * across, z: -rail.s + fz * along + az * across });
    const building = { corners: [corner(-6, side), corner(6, side), corner(6, side + 8), corner(-6, side + 8)], x: rail.u + ax * (side + 4), z: -rail.s + az * (side + 4), reach: 10, top: ROAD_LEVEL + 12 };
    const chunks = new Map([['a', { collisionBounds: { minX: -1e5, maxX: 1e5, minZ: -1e5, maxZ: 1e5 }, features: { colliders: [building] } }]]);
    // The truck coming at its left side, square on
    besideLane(traffic, edge, player, 50, 9, 0, 8);
    player.heading = player.slideHeading = h + Math.PI / 2; player.update(0, {});
    let pressed = 0;
    for (let i = 0; i < 120 * 3; i++) {
      player.update(1 / 120, { forward: true }); collideScenery(player, chunks, 1 / 120); traffic.update(1 / 120, player, chunks);
      sceneryContacts(() => ({ x: car.u, z: -car.s, heading: car.heading, halfWidth: car.spec.width / 2, halfLength: car.spec.length / 2 }), chunks.values(), contact => { pressed = Math.max(pressed, contact.depth); });
    }
    assert.ok(pressed < .15, `the car is not pressed into the building (${pressed.toFixed(2)} m)`);
    const contact = trafficContact(player.motion(), traffic.motion(car));
    assert.ok(!contact || contact.depth < .2, `nor the truck into the car (${contact?.depth.toFixed(2)} m)`);
    assert.ok(Math.abs(player.speed) < 1.5, `the truck is stopped (${player.speed.toFixed(1)} m/s)`);
  } finally { traffic.dispose(); player.disposeModel(); }
});

// Changing lanes
const box = car => ({ x: car.u, z: -car.s, heading: car.heading, halfWidth: car.spec.width / 2 - .05, halfLength: car.spec.length / 2 - .1 });
const apart = (a, b) => { const contact = trafficContact(box(a), box(b)); return !contact || contact.depth < .05; };
// How far `b` is ahead of `a`, along `a`'s way
const aheadOf = (a, b) => (b.u - a.u) * Math.sin(a.laneHeading ?? a.heading) + (b.s - a.s) * Math.cos(a.laneHeading ?? a.heading);
// Send a car straight on into the next boulevard, or round a real turn off it
const wayOn = (edge, direction, straight) => navGraph().choices(edge, direction).find(c => c.edge !== edge && (straight ? Math.abs(c.turn) < .35 && c.edge.profile.divider : Math.abs(c.turn) > .6));
// (a two-lane street that carries straight on into another, for a car to go straight on into)
const carriesStraightOn = e => e.profile.divider && Boolean(wayOn(e, 1, true));
function headFor(traffic, car, straight) {
  const next = wayOn(car.edge, car.direction, straight);
  if (!next) return false;
  Object.assign(car, { next, turn: turnPath(traffic.nav, car.edge, car.direction, next), after: null });
  return true;
}

test('a car left standing across the lane is waited behind, driven round once the oncoming lane is clear, and the driver goes back to its lane', () => {
  const start = journeyStart(), side = e => e.profile.kind === 'side' && !e.profile.parking && !e.profile.narrow;
  // (a pickup square across the lane, its nose at the center line: nothing smaller fills a side street's lane, and a car gets by a hatchback without leaving its own half)
  // (straight as far as the car coming the other way starts: oncoming cars are
  // judged where they are, not where their lane is, and a bend shifts them)
  const { traffic, edge, pinned: [wreck, follower, coming] } = pinnedStreet({ route: citydriverRoute, s: start.s, u: start.u }, [[80, 0, 'pickup', 2], [30, 8], [0, 8, 'hatchback', undefined, -1]], side, 170);
  try {
    // A car knocked across its lane and left there, and another coming the other way, 85 m past it
    Object.assign(wreck, { loose: { vx: 0, vz: 0, spin: 0 }, stranded: 1e9 }); wreck.heading += Math.PI / 2; traffic.pose(wreck);
    coming.along = Math.max(5, edge.length - 165); traffic.choose(coming); traffic.pose(coming);
    const watcher = onlooker(traffic, edge, 80), home = edge.profile.lane;
    let waited = 0, startedWith = null, widest = 0, passed = false;
    for (let i = 0; i < 60 * 30; i++) {
      traffic.update(1 / 60, watcher);
      if (!follower.around && follower.speed < .3 && !passed) waited += 1 / 60;
      if (follower.around && !startedWith) startedWith = { waited, coming: aheadOf(follower, coming) };
      if (follower.edge === edge) widest = Math.max(widest, Math.abs(follower.lane - home));
      passed ||= aheadOf(wreck, follower) > 10 || follower.edge !== edge;
      assert.ok(apart(follower, wreck) && apart(follower, coming) && apart(coming, wreck), `no one touches (${(i / 60).toFixed(1)} s)`);
      assert.ok([follower.s, follower.u, follower.heading, follower.lane].every(Number.isFinite));
    }
    assert.ok(startedWith, 'it went round');
    assert.ok(startedWith.waited > 1, `after waiting behind it (${startedWith.waited.toFixed(1)} s)`);
    // (round the side toward the center line: a side street has no room at the curb)
    assert.ok(widest > 2.5 && home - widest - follower.spec.width / 2 < 0, `across the center line, ${widest.toFixed(1)} m out of its lane`);
    assert.ok(startedWith.coming < 0, `only once the car coming the other way was past (${startedWith.coming.toFixed(0)} m)`);
    assert.ok(passed && !follower.around && follower.lane === follower.edge.profile.lane && follower.speed > 3, `back in its lane at ${follower.speed.toFixed(1)} m/s`);
  } finally { traffic.dispose(); }
});

test('traffic held up by the player stopped in the lane sounds the horn, then drives round them', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
  player.toggleFreeDriving();
  // (a street with one lane each way: with two, the driver just changes lane)
  const { traffic, edge, pinned: [car] } = pinnedStreet(player, [[20, 8]], e => !e.profile.divider);
  try {
    const rail = traffic.nav.pose(edge, 75, 1, edge.profile.lane);
    player.s = rail.s; player.u = rail.u; player.heading = player.slideHeading = rail.heading; player.speed = 0; player.update(0, {});
    traffic.lastS = player.s; traffic.lastU = player.u;
    const impacts = player.audioTelemetry.impactSerial;
    let honked = false, honkedFirst = null, passed = false;
    for (let i = 0; i < 60 * 25; i++) {
      player.update(1 / 60, {}); traffic.update(1 / 60, player);
      honked ||= car.held > 3;
      if (car.around && honkedFirst === null) honkedFirst = honked;
      passed ||= aheadOf(player, car) > 10;
    }
    assert.equal(player.audioTelemetry.impactSerial, impacts, 'never touched them');
    assert.ok(honked && honkedFirst, 'the horn first');
    assert.ok(passed && !car.around && car.lane === car.edge.profile.lane, 'then round them and back in lane');
  } finally { traffic.dispose(); player.disposeModel(); }
});

test('a car stopped close to the junction is driven round too, after a longer wait', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
  player.toggleFreeDriving();
  const { traffic, edge, pinned: [car] } = pinnedStreet(player, [[20, 8]], e => !e.profile.divider);
  try {
    // (12 m short of the stop line, where the pass ends nearer it than usual)
    const rail = traffic.nav.pose(edge, traffic.lineAt(car) - 12, 1, edge.profile.lane);
    player.s = rail.s; player.u = rail.u; player.heading = player.slideHeading = rail.heading; player.speed = 0; player.update(0, {});
    traffic.lastS = player.s; traffic.lastU = player.u;
    const impacts = player.audioTelemetry.impactSerial;
    let passed = null;
    for (let i = 0; i < 60 * 60 && passed === null; i++) { player.update(1 / 60, {}); traffic.update(1 / 60, player); if (aheadOf(player, car) > 8 || car.edge !== edge) passed = i / 60; }
    assert.ok(passed !== null && passed > 12, `${passed?.toFixed(0)} s`);
    assert.equal(player.audioTelemetry.impactSerial, impacts, 'never touched them');
  } finally { traffic.dispose(); player.disposeModel(); }
});

test('the player standing in a junction, in a car or on foot, holds up only the drivers they are in the way of', () => {
  const start = journeyStart(), nav = navGraph(), controls = junctionControls(nav);
  // (the crossroads nearest the start, all its streets long enough to queue in)
  const node = [...controls.keys()].filter(node => node.edges.length === 4 && node.edges.every(e => e.kind !== 'path' && e.length > 60))
    .sort((a, b) => Math.hypot(a.y - start.s, a.x - start.u) - Math.hypot(b.y - start.s, b.x - start.u))[0];
  let honked = false;
  for (const walking of [false, true]) {
    const player = new DrivingController(citydriverRoute, { s: node.y, u: node.x, heading: .8 }, 'taxi');
    player.toggleFreeDriving(); player.s = node.y; player.u = node.x; player.update(0, {});
    if (walking) player.stepOut();
    const traffic = new CityTraffic(new THREE.Scene(), player.route, player.s, 'city', player.u), still = new Map();
    let longest = 0;
    try {
      for (let i = 0; i < 60 * 150; i++) {
        player.update(1 / 60, {}); traffic.update(1 / 60, player);
        for (const car of traffic.vehicles) {
          const near = car.edge && Math.hypot(car.s - node.y, car.u - node.x) < 60;
          still.set(car, near && car.speed < .1 ? (still.get(car) ?? 0) + 1 / 60 : 0); longest = Math.max(longest, still.get(car));
          honked ||= car.held > 3;
        }
      }
      assert.ok(longest < 75, `a car stood ${longest.toFixed(0)} s${walking ? ' for someone on foot' : ''}`);
      assert.ok(honked || longest < 10, 'who sound the horn');
      assert.ok(!player.walker?.down && Math.hypot(player.s - node.y, player.u - node.x) < .5, 'and none touched them');
    } finally { traffic.dispose(); player.disposeModel(); }
  }
});

test('on a boulevard a car catching a slower one pulls out by the median, passes it and, keeping right, moves back over', () => {
  const start = journeyStart();
  const { traffic, edge, pinned: [slow, fast] } = pinnedStreet({ route: citydriverRoute, s: start.s, u: start.u }, [[45, 5], [5, 15]], carriesStraightOn);
  try {
    // (both going straight on, so neither must keep to the curb lane for a turn)
    for (const car of [slow, fast]) assert.ok(headFor(traffic, car, true), 'straight on into another two-lane street');
    traffic.random = (car, salt) => (salt === 41 ? 0 : CityTraffic.prototype.random.call(traffic, car, salt));
    const watcher = onlooker(traffic, edge, 80), [kerb, median] = lanesOf(edge.profile);
    let out = false, passed = false, back = false;
    for (let i = 0; i < 60 * 20; i++) {
      traffic.update(1 / 60, watcher);
      out ||= fast.edge === edge && fast.lane === median;
      passed ||= aheadOf(slow, fast) > 8;
      back ||= passed && fast.lane === fast.edge.profile.lane;
      assert.ok(apart(slow, fast), `they never touch (${(i / 60).toFixed(1)} s)`);
      // (and moving across no faster than a driver would, a couple of meters a second)
      assert.ok(fast.speed * Math.abs(Math.sin(fast.heading - fast.laneHeading)) < 2.05, 'a gentle lane change');
    }
    assert.ok(kerb !== median && out && passed && back, JSON.stringify({ out, passed, back }));
  } finally { traffic.dispose(); }
});

test('on a boulevard a car by the median that must turn gets over in time, let in by the curb lane, or else goes straight on', () => {
  const start = journeyStart();
  const { traffic, edge, pinned: [merger, ...stream] } = pinnedStreet({ route: citydriverRoute, s: start.s, u: start.u }, [[62, 10], [60, 10], [49, 10], [38, 10], [27, 10]], e => carriesStraightOn(e) && Boolean(wayOn(e, 1, false)));
  try {
    const [kerb, median] = lanesOf(edge.profile);
    traffic.settle(merger, median); traffic.pose(merger);
    assert.ok(headFor(traffic, merger, false), 'a turn off the boulevard');
    for (const car of stream) assert.ok(headFor(traffic, car, true), 'the curb lane going straight on');
    const planned = merger.next.edge, watcher = onlooker(traffic, edge, 100);
    let waitedToMerge = false, turnedFromMedian = false, onto = null;
    for (let i = 0; i < 60 * 40; i++) {
      traffic.update(1 / 60, watcher);
      waitedToMerge ||= merger.merging;
      if (merger.edge !== edge) onto ??= merger.edge;
      if (merger.edge === edge && merger.turn && merger.along > merger.turn.start && Math.abs(merger.lane - kerb) > .6 && !traffic.carriesOn(merger)) turnedFromMedian = true;
      for (const car of stream) assert.ok(apart(merger, car), `the merger touches nobody (${(i / 60).toFixed(1)} s)`);
    }
    assert.ok(waitedToMerge, 'the curb lane was busy: it had to wait to be let in');
    assert.ok(!turnedFromMedian, 'never turning off from the median lane');
    assert.ok(onto, 'and on its way');
    assert.ok(onto === planned || onto.profile.divider, `round its turn, or straight on (${onto.kind})`);
  } finally { traffic.dispose(); }
});

test('a minute of traffic by each of the two longest boulevards: cars change lanes, never overlap, and never turn off from the median lane', () => {
  const nav = navGraph();
  let changes = 0, wrong = 0;
  for (const edge of nav.edges.filter(e => e.profile.divider).sort((a, b) => b.length - a.length).slice(0, 2)) {
    const traffic = new CityTraffic(new THREE.Scene(), citydriverRoute, 0, 'city', 0), watcher = onlooker(traffic, edge, edge.length / 2);
    traffic.reset(citydriverRoute, watcher.s, 'city', watcher.u);
    const was = new Map();
    try {
      for (let f = 0; f < 60 * 60; f++) {
        traffic.update(1 / 60, watcher);
        const cars = traffic.vehicles.filter(car => car.edge && car.car.visible);
        for (const car of cars) {
          const key = `${car.index}:${car.generation}:${car.edge.id}`, to = car.laneTo;
          if (was.has(key) && was.get(key) !== to && !car.around) changes++;
          was.set(key, to);
          if (car.turn && car.along > car.turn.start + 1 && Math.abs(car.lane - car.edge.profile.lane) > .6 && !traffic.carriesOn(car)) wrong++;
        }
        for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
          if (Math.abs(cars[i].s - cars[j].s) < 8 && Math.abs(cars[i].u - cars[j].u) < 8) assert.ok(apart(cars[i], cars[j]), `cars ${cars[i].index} and ${cars[j].index} overlap`);
        }
      }
    } finally { traffic.dispose(); }
  }
  assert.ok(changes >= 1, `${changes} lane changes`);
  assert.equal(wrong, 0, 'turns off from the median lane');
});

test('cabs and the demolition truck come by now and then, and stay off the road while the player does their job', () => {
  const start = journeyStart(), player = { s: start.s, u: start.u, heading: 0, speed: 0, airborne: true, groundedPosition: new THREE.Vector3(1e5, 0, 1e5), velocity: new THREE.Vector3(), spec: { width: 1.9, length: 4.4 } };
  const traffic = new CityTraffic(new THREE.Scene(), citydriverRoute, player.s, 'city', player.u);
  try {
    const jobs = traffic.vehicles.filter(car => car.job), on = new Map(jobs.map(car => [car, 0]));
    assert.deepEqual(jobs.map(car => car.job), ['taxi', 'taxi', 'demolition']);
    for (let f = 0; f < 60 * 240; f++) { traffic.update(1 / 60, player); for (const car of jobs) if (car.edge) on.set(car, on.get(car) + 1); }
    for (const [car, frames] of on) assert.ok(frames > 60 * 15 && frames < 60 * 235, `${car.job} on duty ${(frames / 60).toFixed(0)} s of 240, resting the rest`);
    // Working as a cab, no other cab out on the road past OUT_OF_SIGHT, and none coming back
    traffic.offDuty = 'taxi';
    let seen = 0, back = 0, truck = 0;
    for (let f = 0; f < 60 * 180; f++) {
      const off = jobs.slice(0, 2).map(car => !car.edge);
      traffic.update(1 / 60, player);
      // (one may cross OUT_OF_SIGHT in the step's move, after it was
      // checked, and one held up nearer, in a jam, stays where it is)
      for (const car of jobs) if (car.edge && car.job === 'taxi' && Math.hypot(car.s - player.s, car.u - player.u) > 125) seen++;
      back += jobs.slice(0, 2).filter((car, k) => off[k] && car.edge).length;
      if (jobs[2].edge) truck++;
    }
    assert.equal(seen, 0); assert.equal(back, 0, 'no cab comes back on duty meanwhile');
    assert.ok(truck > 0, 'the truck still comes by');
    traffic.offDuty = null;
    for (let f = 0; f < 60 * 120 && !jobs.slice(0, 2).some(car => car.edge); f++) traffic.update(1 / 60, player);
    assert.ok(jobs.slice(0, 2).some(car => car.edge), 'and back on duty after');
  } finally { traffic.dispose(); }
});

// The player's siren behind a car (see CityTraffic.giveWay): the player on
// the street's own rails, `along` meters along it, `across` right of its center line
function sirenBehind(traffic, edge, along, across, speed) {
  const pose = traffic.nav.pose(edge, along, 1, across), y = traffic.route.position(pose.s, pose.u).y;
  // (out of reach of a blow, but at the street's height)
  return { s: pose.s, u: pose.u, heading: pose.heading, speed, airborne: false, groundedPosition: new THREE.Vector3(1e5, y, 1e5), spec: { width: 2.5, length: 8.4 } };
}

test('with the siren on behind it, a car pulls over toward the curb and slows to let the player by, then goes back to its lane and its speed', () => {
  const start = journeyStart(), side = e => e.profile.kind === 'side' && !e.profile.parking && !e.profile.narrow;
  const { traffic, edge, pinned: [car] } = pinnedStreet({ route: citydriverRoute, s: start.s, u: start.u }, [[45, 9]], side);
  try {
    headFor(traffic, car, false) || traffic.choose(car);
    const home = edge.profile.lane, player = { along: 5, speed: 13 };
    traffic.siren = true;
    let widest = 0, slowest = Infinity, passed = false, regained = 0, watcher = null;
    for (let i = 0; i < 60 * 25; i++) {
      // Up the middle of the street, past the car, then off out of the way, the siren off
      player.along += player.speed / 60;
      const me = watcher ?? sirenBehind(traffic, edge, player.along, home - 2, player.speed);
      traffic.update(1 / 60, me);
      if (car.edge === edge) widest = Math.max(widest, car.lane - home);
      if (!passed) slowest = Math.min(slowest, car.speed);
      if (passed && !car.yielding && car.lane === car.edge.profile.lane) regained = Math.max(regained, car.speed);
      if (!passed && aheadOf(car, me) > 15) { passed = true; traffic.siren = false; watcher = onlooker(traffic, edge, car.along); }
      assert.ok(car.speed * Math.abs(Math.sin(car.heading - car.laneHeading)) < 2.05, 'a gentle pull over');
      // (the player keeps to the middle of the street, a little over its lane: the car must pull over for them)
      assert.ok(watcher || apart(car, { u: me.u, s: me.s, heading: me.heading, spec: me.spec }), `the car is in the player\'s way (${(i / 60).toFixed(1)} s)`);
      assert.ok([car.s, car.u, car.lane, car.speed].every(Number.isFinite));
    }
    assert.ok(widest > 1 && home + widest + car.spec.width / 2 < edge.profile.halfWidth - .2, `pulled over ${widest.toFixed(2)} m, short of the curb`);
    assert.ok(slowest < 4.5 && slowest > 3, `eased off to ${slowest.toFixed(1)} m/s, never stopping`);
    assert.ok(passed, 'and the player got by');
    assert.ok(regained > 7, `back in its lane at ${regained.toFixed(1)} m/s`);
  } finally { traffic.dispose(); }
});

test('a minute and a half of autodriving a fire engine with its siren on: traffic gives way, never overlaps, keeps to the road and none is left standing', () => {
  const player = new DrivingController(citydriverRoute, journeyStart(), 'fireengine');
  const traffic = new CityTraffic(new THREE.Scene(), player.route, player.s, 'city', player.u);
  let k = 11;
  const autodrive = new CityAutodrive({ random: () => (k = (k * 16807) % 2147483647) / 2147483647 });
  try {
    player.toggleFreeDriving(); autodrive.toggle();
    traffic.siren = true;
    // Every few seconds a car is put on the street ahead of them, their way
    // (the autodrive alone may meet nobody going its way on some cities)
    const stage = () => {
      const hit = traffic.nav.nearest(player.s, player.u);
      if (!hit || hit.edge.kind === 'path') return false;
      const edge = hit.edge, direction = Math.sin(player.heading) * hit.tx + Math.cos(player.heading) * hit.ty >= 0 ? 1 : -1;
      const along = (direction > 0 ? hit.along : edge.length - hit.along) + 30, pose = traffic.nav.pose(edge, along, direction, edge.profile.lane);
      if (along > edge.length - 45 || traffic.vehicles.some(other => other.edge && Math.hypot(other.s - pose.s, other.u - pose.u) < 14)) return false;
      const far = other => Math.hypot(other.s - player.s, other.u - player.u);
      const car = traffic.vehicles.filter(other => other.edge && !other.service && !other.duty && !other.loose && !other.recover).sort((a, b) => far(b) - far(a))[0];
      traffic.junctions.release(car);
      Object.assign(car, { edge, direction, along, next: null, turn: null, after: null, stopWait: 0, claim: null, leaving: null, pending: null, speed: 6 });
      traffic.settle(car, edge.profile.lane); traffic.choose(car); traffic.pose(car);
      car.previousPosition.copy(car.position); car.previousQuaternion.copy(car.quaternion);
      return true;
    };
    const still = new Map(), gave = new Set();
    let longest = 0, offRoad = 0, next = 60 * 4;
    for (let f = 0; f < 60 * 90; f++) {
      if (f >= next && f % 30 === 0 && stage()) next = f + 60 * 8;
      player.update(1 / 60, autodrive.update(player, traffic, player.stats.topSpeed, 1 / 60));
      traffic.update(1 / 60, player);
      const cars = traffic.vehicles.filter(car => car.edge && car.car.visible);
      for (const car of cars) {
        if (car.yielding) gave.add(`${car.index}:${car.generation}`);
        still.set(car, car.speed < .3 && !car.loose ? (still.get(car) ?? 0) + 1 / 60 : 0);
        longest = Math.max(longest, still.get(car));
        if (!car.loose && !car.recover && surfaceAt(car.s, car.u) !== 'road') offRoad++;
      }
      for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
        if (Math.abs(cars[i].s - cars[j].s) < 8 && Math.abs(cars[i].u - cars[j].u) < 8) assert.ok(apart(cars[i], cars[j]), `cars ${cars[i].index} and ${cars[j].index} overlap`);
      }
    }
    assert.ok(gave.size >= 1, `${gave.size} cars gave way`);
    assert.ok(longest < 40, `a car stood still for ${longest.toFixed(0)} s`);
    assert.ok(offRoad < 30, `${offRoad} car steps off the road`);
    assert.ok(player.distance > 300, `drove ${player.distance.toFixed(0)} m`);
  } finally { traffic.dispose(); player.disposeModel(); }
});

test('a lane says nothing of a junction claimed ahead, from a street its driver is not on yet', () => {
  // (a truck holding the junction past a short street kept the car standing at that street's line from it for good)
  const { acrossLanes } = JunctionTraffic.prototype, street = {}, before = {}, straight = { edge: street, direction: 1, kind: 0 }, left = { edge: street, direction: 1, kind: 2 };
  assert.equal(acrossLanes({ edge: street, lane: 6.4 }, left, { edge: street, lane: 2.1 }, straight), true, 'a left turn from the curb lane beside a car going on');
  assert.equal(acrossLanes({ edge: before, lane: 8.7 }, left, { edge: street, lane: 2.6 }, straight), false);
  assert.equal(acrossLanes({ edge: street, lane: 2.6 }, straight, { edge: before, lane: 8.7 }, left), false);
  // (one just leaving the curb lane for the other is in its way already, however near the two still are)
  assert.equal(acrossLanes({ edge: street, lane: 7 }, left, { edge: street, lane: 6.1, laneTo: 3.6, laneOn: street }, straight), true);
  assert.equal(acrossLanes({ edge: street, lane: 7 }, left, { edge: street, lane: 6.1, laneTo: 3.6, laneOn: before }, straight), false);
});
