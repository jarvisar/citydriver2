import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CitydriverWorld } from '../src/world/citydriver-world.js';
import { citydriverRoute, journeyStart, roadAt, surfaceAt, ROAD_LEVEL, PAVEMENT_LEVEL } from '../src/world/city-route.js';
import { DrivingController } from '../src/vehicle.js';
import { collideScenery } from '../src/collision.js';
import { LooseProps, overlap, pieceInCar } from '../src/loose-props.js';
import { cityAssets, looseTree } from '../src/world/city-assets.js';
import { cityWalker } from '../src/world/city-walkers.js';
import { DemolitionRun, PRICES } from '../src/demolition-run.js';
import { posterColumn, ticketBooth, basketballHoop, tennisNet, flagpole, sunLounger, beachBall, BEACH_BALL } from '../src/world/venue-props.js';

// One city for every test here, built round the start
let city = null;
function world() {
  if (city) return city;
  const scene = new THREE.Scene(), built = new CitydriverWorld(scene), start = journeyStart();
  built.update(start.s, start.u); while (built.pending.length) built.update(start.s, start.u);
  city = { scene, world: built, start };
  return city;
}
test.after(() => city?.world.dispose());
const colliders = () => [...world().world.chunks.values()].flatMap(chunk => chunk.features.colliders);
// The nearest standing piece of a kind to the start that a car driven along
// its street (see drive) meets: beside the carriageway, square off it, with
// nothing else standing (a tree, a shelter) in the car's way over the last
// ten meters to it, or `beyond` meters after it (where the car pushes on
// what it has knocked over). (Not one past a street's end or back in a
// square, which the car would miss, nor one behind a tree, which would stop
// it short.)
const besideStreet = (c, beyond = 3, behind = 10) => {
  const road = roadAt(-c.z, c.x, 40);
  if (!road || road.distance > road.road.profile.halfWidth + 4 || Math.abs((c.x - road.x) * road.tx + (-c.z - road.y) * road.ty) > .05) return false;
  const run = [{ x: c.x - road.tx * behind, y: -c.z - road.ty * behind }, { x: c.x + road.tx * beyond, y: -c.z + road.ty * beyond }];
  return colliders().every(o => o === c || o.woken || Math.hypot(o.x - c.x, o.z - c.z) > 20 || distanceToSegment({ x: o.x, y: -o.z }, run) > 1.8 + o.reach);
};
// Whether a point is inside a collider, as a loose piece meets it (a convex
// outline, a turned box or a post)
const within = (c, x, z) => {
  const dx = x - c.x, dz = z - c.z;
  if (c.corners) return c.corners.every((a, i) => {
    const b = c.corners[(i + 1) % c.corners.length], m = { x: (a.x + b.x) / 2 - c.x, z: (a.z + b.z) / 2 - c.z }, ex = b.z - a.z, ez = -(b.x - a.x), out = ex * m.x + ez * m.z < 0 ? -1 : 1;
    return ((a.x - x) * ex + (a.z - z) * ez) * out > 0;
  });
  if (c.heading === undefined) return Math.hypot(dx, dz) < c.reach;
  const cos = Math.cos(c.heading), sin = Math.sin(c.heading);
  return Math.abs(dx * cos + dz * sin) < c.halfWidth && Math.abs(dx * sin - dz * cos) < c.halfLength;
};
const distanceToSegment = (p, [a, b]) => {
  const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
};
const nearest = (kind, test = () => true, beyond = 3, behind = 10) => colliders().filter(c => c.prop?.ready && !c.woken && c.prop.pieces[0].kind === kind && besideStreet(c, beyond, behind) && test(c))
  .sort((a, b) => Math.hypot(a.x - world().start.u, -a.z - world().start.s) - Math.hypot(b.x - world().start.u, -b.z - world().start.s))[0];
// Every point of a loose piece above the ground under it
function aboveGround(body) {
  const points = body.shape.points, p = new THREE.Vector3();
  for (let i = 0; i < points.length; i += 3) {
    p.set(points[i], points[i + 1], points[i + 2]).applyQuaternion(body.q).add(body.p);
    const surface = surfaceAt(-p.z, p.x);
    if (surface !== 'water' && p.y < (surface === 'pavement' ? PAVEMENT_LEVEL : ROAD_LEVEL) - .05) return false;
  }
  return true;
}
// A car driven along the nearest road into `target`, its side over it by .6 m
// (or its middle, `headOn`), its nose `run` meters short of it, for
// `seconds` (braking half a second after it, with `brake`), told of each step
// (`onStep(props, car)`): its speed just before the knock and just after, and
// the loose pieces
function drive(target, id = 'taxi', speed = 20, seconds = 4, brake = false, city = world(), onSmash = null, { onStep = null, headOn = false, run = 6 } = {}) {
  const { scene, world: built } = city, props = new LooseProps(scene, built.materials.props), car = new DrivingController(citydriverRoute, journeyStart(), id);
  props.onSmash = onSmash;
  car.toggleFreeDriving();
  const road = roadAt(-target.z, target.x, 40), heading = Math.atan2(road.tx, road.ty);
  let du = road.x - target.x, ds = road.y + target.z;
  const l = Math.hypot(du, ds) || 1, lateral = headOn ? 0 : car.spec.width / 2 - .6, back = run + car.spec.length / 2;
  du /= l; ds /= l;
  car.u = target.x + du * lateral - Math.sin(heading) * back; car.s = -target.z + ds * lateral - Math.cos(heading) * back;
  car.heading = car.slideHeading = heading; car.speed = speed; car.update(0, {});
  const result = { props, car, before: null, after: null };
  for (let i = 0, knocked = null; i < seconds * 120; i++) {
    const was = car.speed;
    car.update(1 / 120, { brake: brake && knocked !== null && i > knocked + 60 });
    collideScenery(car, built.chunks, 1 / 120, (c, contact) => c.prop ? props.hit(c, contact, car) : false);
    props.update(1 / 120, car, null, built.chunks);
    onStep?.(props, car);
    if (target.woken && knocked === null) { knocked = i; result.before = was; }
    if (i === knocked + 4) result.after = car.speed;
  }
  return result;
}
const tilt = body => Math.acos(new THREE.Vector3(0, 1, 0).applyQuaternion(body.q).y) * 180 / Math.PI;
// How far a loose piece is inside a car's body, as the pieces meet it (see pieceInCar)
const inside = (props, body, car) => pieceInCar(body, props.carOf(car));
// A straight bit of road from the start, and walls (convex outlines) set
// along it: `along` meters on from the start, `across` to its right, as a
// chunk of scenery of their own
// The road by the start, at its middle; or in a lane of it, where its middle
// is a median (a boulevard's raised strip of lawn, with its trees and lamps)
function startRoad() {
  const start = journeyStart(), road = roadAt(start.s, start.u, 40), lane = road.road.profile.median ? road.road.profile.lane : 0;
  return { ...road, x: road.x + road.ty * lane, y: road.y - road.tx * lane };
}
function street() {
  const start = journeyStart(), road = startRoad(), heading = Math.atan2(road.tx, road.ty);
  const fx = road.tx, fz = -road.ty, ax = Math.cos(heading), az = Math.sin(heading);
  const at = (along, across) => ({ x: road.x + fx * along + ax * across, z: -road.y + fz * along + az * across });
  const wall = (along0, along1, across0, across1) => {
    const corners = [at(along0, across0), at(along0, across1), at(along1, across1), at(along1, across0)];
    return { corners, x: (corners[0].x + corners[2].x) / 2, z: (corners[0].z + corners[2].z) / 2, reach: Math.hypot(along1 - along0, across1 - across0), top: ROAD_LEVEL + 6 };
  };
  const chunks = walls => new Map([['walls', { collisionBounds: { minX: -1e5, maxX: 1e5, minZ: -1e5, maxZ: 1e5 }, features: { colliders: walls } }]]);
  // (a car on it at `speed`, headed along it)
  const car = (id, speed) => {
    const vehicle = new DrivingController(citydriverRoute, start, id);
    vehicle.toggleFreeDriving(); vehicle.u = road.x; vehicle.s = road.y; vehicle.heading = vehicle.slideHeading = heading; vehicle.speed = speed; vehicle.update(0, {});
    return vehicle;
  };
  return { start, road, heading, fx, fz, ax, az, at, wall, chunks, car };
}
// Pieces at rest on their own, with no car (the player lying down, a body themselves)
const alone = { groundedPosition: new THREE.Vector3(), spec: {}, walker: { down: true } };

test('every car knocks over a tree and a bus shelter, and the heavy ones plow on through', () => {
  // (bus shelters stand on main roads, not always near the start: a second city round the nearest)
  const piece = [...world().world.furnitureByChunk.values()].flat().filter(p => p.kind === 'shelter')
    .sort((a, b) => Math.hypot(a.u - world().start.u, a.s - world().start.s) - Math.hypot(b.u - world().start.u, b.s - world().start.s))[0];
  assert.ok(piece, 'a bus shelter in the city');
  const scene = new THREE.Scene(), there = new CitydriverWorld(scene);
  there.update(piece.s, piece.u); while (there.pending.length) there.update(piece.s, piece.u);
  // (one with nothing but a bin in the car's way over the last 12 m to it, if there is one)
  const near = [...there.chunks.values()].flatMap(c => c.features.colliders);
  const clear = c => {
    const road = roadAt(-c.z, c.x, 40);
    if (!road) return false;
    const run = [{ x: c.x - road.tx * 12, y: -c.z - road.ty * 12 }, { x: c.x, y: -c.z }];
    return near.every(o => o === c || o.prop?.pieces[0].kind === 'bin' || Math.hypot(o.x - c.x, o.z - c.z) > 20 || distanceToSegment({ x: o.x, y: -o.z }, run) > 2 + o.reach);
  };
  const shelter = near.filter(c => c.prop?.pieces[0].kind === 'shelter').map(c => ({ c, clear: clear(c) }))
    .sort((a, b) => b.clear - a.clear || Math.hypot(a.c.x - piece.u, -a.c.z - piece.s) - Math.hypot(b.c.x - piece.u, -b.c.z - piece.s))[0]?.c;
  try {
    // (clear for as long a run as the bus is staged back: the truck started with its tail in the tree behind on seed 7)
    for (const [target, kind, city] of [[nearest('tree', undefined, 3, 20), 'tree', world()], [shelter, 'shelter', { scene, world: there }]]) {
      assert.ok(target, `a ${kind} to drive into`);
      for (const [id, heavy] of [['rig', true], ['bus', true], ['monster', true], ['taxi', false], ['buggy', false], ['taxiFormula', false]]) {
        const { props, car, before, after } = drive(target, id, 18, 3, false, city);
        try {
          assert.ok(target.woken, `${id} into a ${kind}`);
          const [body] = target.prop.bodies;
          assert.ok(tilt(body) > 45 || Math.hypot(body.p.x - target.x, body.p.z - target.z) > 2, `${id}: the ${kind} goes over or flies (${tilt(body).toFixed(0)}°, ${Math.hypot(body.p.x - target.x, body.p.z - target.z).toFixed(1)} m)`);
          // (a light car loses about half its speed to a tree, the buggy three quarters, but is never stopped dead)
          assert.ok(after > before * (heavy ? .75 : .15), `${id} carries on (${before.toFixed(1)} -> ${after.toFixed(1)} m/s)`);
        } finally { props.reset(); props.dispose(); car.disposeModel(); }
      }
    }
  } finally { there.dispose(); }
});

test('a lamp post hit at speed snaps and falls over, dark, and the car carries on with a bite taken out of its speed', () => {
  const lamp = nearest('lamp', undefined, 12);
  assert.ok(lamp, 'a lamp post near the start');
  const light = [...world().world.chunks.values()].flatMap(chunk => chunk.features.lamps).find(l => lamp.prop.items.includes(l.item));
  // (six seconds: pushed on by the car, it can lean on it a while before it lies still)
  const { props, car, before, after } = drive(lamp, 'taxi', 20, 6);
  try {
    assert.ok(lamp.woken && lamp.prop.bodies.length === 1, 'knocked loose');
    const [post] = lamp.prop.bodies;
    assert.ok(tilt(post) > 70, `lying down (${tilt(post).toFixed(0)}°)`);
    assert.ok(post.asleep && aboveGround(post), 'and still, on the ground');
    // (pushed on a few meters by the car as it falls: 8-17 m on five seeds)
    assert.ok(Math.hypot(post.p.x - lamp.x, post.p.z - lamp.z) < 20, 'near where it stood, not flung down the street');
    const lost = (before - after) / before;
    assert.ok(lost > .05 && lost < .3, `the car lost ${(lost * 100).toFixed(0)}% of its speed`);
    assert.ok(light?.item.render.hidden, 'and its light is out');
    // (the post's own clang, within its length of its foot: the car may run
    // on into a bin further along)
    assert.ok(props.sounds.filter(s => Math.hypot(s.x - lamp.x, s.z - lamp.z) < 7).every(s => ['metal'].includes(s.kind)), JSON.stringify(props.sounds));
    assert.ok(car.trauma < .3, 'a post is no wall: the camera barely shakes');
  } finally { props.reset(); props.dispose(); car.disposeModel(); }
});

test('a demolition run is told of each piece knocked loose, by kind and where it stood', () => {
  const lamp = nearest('lamp'), run = new DemolitionRun(); run.start();
  const { props, car } = drive(lamp, 'rig', 18, 1, false, world(), (kinds, at) => run.smash(kinds, at));
  try {
    const smash = run.drainEvents().find(event => event.kind === 'smash' && event.label === 'Lamp post');
    assert.ok(smash, 'the lamp post is paid for');
    assert.equal(smash.price, PRICES.lamp);
    assert.ok(Math.hypot(smash.x - lamp.x, smash.z - lamp.z) < 2, 'where it stood');
  } finally { props.reset(); props.dispose(); car.disposeModel(); }
});

test('a post landed on its lamp\'s arm rolls straight off it and lies still, not in slow motion', () => {
  // (as one landed in seed 248: the jitter hold slowed the start of its roll
  // so much that it took three seconds to lie flat)
  const props = new LooseProps(new THREE.Scene(), new THREE.MeshBasicMaterial()), start = journeyStart();
  const body = props.add({ kind: 'lamp', geometry: cityAssets.lamp }, new THREE.Matrix4());
  try {
    // (six degrees round its own shaft from the pose it had then: there the
    // slimmer lamp balances arm up, and this is as far off balance as it was)
    body.q.set(-.2599, .0533, -.669, .6943).normalize();
    body.p.set(start.u, ROAD_LEVEL + .473, -start.s); body.v.set(-.022, -.164, .043); body.w.set(.135, -.014, .048);
    body.rest.p.copy(body.p); body.rest.q.copy(body.q);
    let still = null;
    for (let i = 0; i < 120 * 4 && still === null; i++) { props.step(body, 1 / 120, null); if (body.asleep) still = i / 120; }
    assert.ok(still !== null && still < 2.5, `lay still after ${still} s`);
    assert.ok(body.p.y - ROAD_LEVEL < .2 && aboveGround(body), 'flat on the road');
  } finally { props.dispose(); }
});

test('a bin rolled over a curb comes to rest on the pavement, not sunk into it', () => {
  // (seed 3499445261: each point kept the ground it had looked up 30 cm
  // back, the road's, and the bin lay 12 cm into the pavement)
  const road = startRoad(), nx = road.ty, ny = -road.tx;
  // (out from the middle of the street, or of its lane past a median, square to it, to its curb)
  let side = 0, reach = 0;
  for (const k of [1, -1]) {
    let t = 0;
    while (t < 20 && surfaceAt(road.y + ny * k * t, road.x + nx * k * t) === 'road') t += .01;
    if (t < 20) { side = k; reach = t; break; }
  }
  assert.ok(side, 'a curb beside the start');
  const kerb = { x: road.x + nx * side * reach, y: road.y + ny * side * reach };
  for (const [back, speed] of [[.3, .8], [.25, 1.2], [.2, .6], [.15, 1]]) {
    const props = new LooseProps(new THREE.Scene(), new THREE.MeshBasicMaterial());
    const at = new THREE.Vector3(kerb.x - nx * side * back, ROAD_LEVEL + .35, -(kerb.y - ny * side * back));
    // (on its side along the street, so it rolls: end on, it butted the curb whichever way the street ran)
    const lying = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(road.tx, 0, -road.ty).normalize());
    const body = props.add({ kind: 'bin', geometry: cityAssets.bin }, new THREE.Matrix4().compose(at, lying, new THREE.Vector3(1, 1, 1)));
    try {
      body.v.set(nx * side * speed, 0, -ny * side * speed);
      // (still by itself, well before the 12 s after which anything is put to sleep: rocking against the curb it can take 6.2 s)
      for (let i = 0; i < 120 * 10 && !body.asleep; i++) props.step(body, 1 / 120, null);
      assert.ok(body.asleep && aboveGround(body), `rolled from ${back} m short of the curb at ${speed} m/s: ${body.asleep ? 'asleep' : 'awake'}, ${aboveGround(body) ? 'on' : 'in'} the ground`);
    } finally { props.dispose(); }
  }
});

test('a post stands firm against a slow nudge, as a wall would', () => {
  const lamp = nearest('lamp');
  // (from a meter off: from six, a car rolling at 3 m/s can stop short of it)
  const { props, car } = drive(lamp, 'taxi', 3, 2, false, world(), null, { run: 1 });
  try {
    assert.ok(!lamp.woken, 'still standing');
    assert.equal(props.bodies.length, 0);
    assert.ok(car.speed < 1, 'and the car stopped against it');
  } finally { props.reset(); props.dispose(); car.disposeModel(); }
});

test('weight decides what a post costs: the light racer loses most, the truck hardly anything', () => {
  const lost = id => {
    const lamp = nearest('lamp'), { props, car, before, after } = drive(lamp, id, 20, .5);
    try { return (before - after) / before; } finally { props.reset(); props.dispose(); car.disposeModel(); }
  };
  const taxi = lost('taxi'), racer = lost('taxiFormula'), truck = lost('rig');
  assert.ok(racer > taxi && taxi > truck && truck < .05, JSON.stringify({ racer, taxi, truck }));
});

test('a bin is knocked flying with hardly a check to the car, and comes to rest on the ground', () => {
  // (one with nothing standing for some way past it: the bin flies into whatever is)
  const bin = nearest('bin', () => true, 9);
  assert.ok(bin, 'a bin near the start');
  // (a bin rolled far on its side can take seven seconds to lie still)
  const { props, car, before, after } = drive(bin, 'taxi', 18, 9, true);
  try {
    const [body] = bin.prop.bodies;
    assert.ok((before - after) / before < .03, `the car lost ${before - after} m/s`);
    assert.ok(Math.hypot(body.p.x - bin.x, body.p.z - bin.z) > 5, 'thrown clear');
    assert.ok(body.asleep && aboveGround(body), `and settled on the ground: ${body.asleep ? 'asleep' : 'awake'} ${body.v.length().toFixed(2)} m/s ${body.w.length().toFixed(2)} rad/s ${aboveGround(body) ? 'above' : 'below'} ground`);
    assert.ok(props.bodies.every(b => [b.p.x, b.p.y, b.p.z, b.q.w].every(Number.isFinite)));
  } finally { props.reset(); props.dispose(); car.disposeModel(); }
});

test('loose pieces go back where they stood once the player has driven well away', () => {
  const lamp = nearest('lamp'), bin = nearest('bin'), { props, car } = drive(lamp, 'taxi', 20, 1);
  try {
    const { props: others, car: other } = drive(bin, 'taxi', 18, 1);
    for (const [set, driver, piece] of [[props, car, lamp], [others, other, bin]]) {
      assert.ok(piece.woken && piece.prop.items.every(item => item.render.hidden), 'loose, its standing model hidden');
      driver.s += 400; driver.update(0, {});
      set.update(1 / 120, driver, null, world().world.chunks);
      assert.equal(set.loose.length, 0);
      assert.ok(!piece.woken && piece.prop.items.every(item => !item.render.hidden), 'standing again');
    }
    other.disposeModel(); others.dispose();
  } finally { props.reset(); props.dispose(); car.disposeModel(); }
});

test('a hydrant knocked off its stump sprays a jet of water a while, no more than two at once', () => {
  const hydrant = colliders().find(c => c.prop?.pieces[0].kind === 'hydrant' && c.prop.ready);
  assert.ok(hydrant, 'a hydrant near the start');
  const car = new DrivingController(citydriverRoute, journeyStart(), 'taxi'), props = new LooseProps(new THREE.Scene(), new THREE.MeshBasicMaterial());
  try {
    // (the player's own car well out of the way)
    car.groundedPosition.set(hydrant.x + 60, ROAD_LEVEL, hydrant.z); car.u = hydrant.x + 60; car.s = -hydrant.z;
    const motion = { ...props.carOf(car), x: hydrant.x - 3, z: hydrant.z, vx: 12, vz: 0 };
    assert.ok(props.knock(hydrant, { x: -1, z: 0, point: { x: hydrant.x - .2, z: hydrant.z } }, motion), 'knocked loose');
    assert.equal(props.spouts.length, 1, 'spraying');
    let highest = 0;
    for (let t = 0; t < 1.5; t += 1 / 60) {
      props.update(1 / 60, car);
      for (const bit of props.bits.list) if (bit.style.streak) highest = Math.max(highest, bit.y - hydrant.prop.bodies[0].rest.p.y);
    }
    assert.ok(highest > 3, `the jet rises ${highest.toFixed(1)} m`);
    for (let t = 0; t < 7; t += 1 / 60) props.update(1 / 60, car);
    assert.equal(props.spouts.length, 0, 'dry again');
    // Three at once: the oldest stops
    for (let k = 0; k < 3; k++) props.spout(hydrant.x + k * 5, hydrant.z);
    assert.equal(props.spouts.length, 2);
    props.reset();
    assert.equal(props.spouts.length, 0, 'a reset stops them');
  } finally { props.dispose(); car.disposeModel(); }
});

test('buildings stand firm, and trees and shelters do against someone on foot; lamps, signals, signs, bins, benches and the curbside fittings can be knocked loose', () => {
  const all = colliders(), loose = all.filter(c => c.prop);
  const kinds = new Set(loose.map(c => c.prop.pieces[0].kind));
  for (const kind of ['lamp', 'lantern', 'sign', 'bin', 'bench', 'tree', 'hydrant']) assert.ok(kinds.has(kind), `${kind} can be knocked loose`);
  const fittings = ['hydrant', 'post-box', 'cabinet', 'news-boxes', 'bike-rack'];
  // (and a venue's own: see venue-props.js)
  const venues = ['column', 'booth', 'hoop', 'net', 'flag', 'lounger', 'ball'];
  // (and what marks a jump: see city-jumps.js)
  const markers = ['cone', 'barrier'];
  for (const kind of kinds) assert.ok(['lamp', 'lantern', 'signal', 'mast', 'sign', 'bin', 'bench', 'table', 'chair', 'stall', 'tree', 'shelter', ...fittings, ...venues, ...markers].includes(kind), `nothing else: ${kind}`);
  let trees = 0;
  for (const chunk of world().world.chunks.values()) for (const tree of chunk.features.trees ?? []) {
    const at = { x: chunk.east + tree.x, z: -(chunk.start + tree.s) }, post = all.find(c => !c.corners && c.heading === undefined && Math.hypot(c.x - at.x, c.z - at.z) < .01);
    if (post) { trees++; assert.equal(post.prop?.pieces[0].kind, 'tree'); }
  }
  assert.ok(trees > 50, `${trees} trees checked`);
  assert.ok(all.some(c => c.corners && !c.prop), 'buildings stand firm');
  // Driven into at 15 m/s by each car, it goes; walked into, it doesn't
  const tree = loose.find(c => c.prop.pieces[0].kind === 'tree' && c.prop.ready);
  const shelter = { prop: { pieces: [{ kind: 'shelter', geometry: cityAssets.shelter }], ready: true, matrix: m => m.makeTranslation(tree.x, PAVEMENT_LEVEL, tree.z), hide() {} }, x: tree.x, z: tree.z };
  for (const [car, breaks] of [['taxi', ['tree', 'shelter']], ['monster', ['tree', 'shelter']], ['rig', ['tree', 'shelter']], ['walker', []]]) {
    const vehicle = new DrivingController(citydriverRoute, journeyStart(), car);
    vehicle.groundedPosition.set(tree.x - 3, ROAD_LEVEL, tree.z); vehicle.heading = Math.PI / 2;
    for (const collider of [tree, shelter]) {
      const props = new LooseProps(new THREE.Scene(), new THREE.MeshBasicMaterial()), kind = collider.prop.pieces[0].kind;
      const motion = { ...props.carOf(vehicle), vx: 15, vz: 0 }, contact = { x: -1, z: 0, point: { x: collider.x - .3, z: collider.z } };
      const knocked = props.knock(collider, contact, motion);
      assert.equal(Boolean(knocked), breaks.includes(kind), `${car} and a ${kind}`);
      if (knocked) props.restore(collider);
      // and while the player drives it, so does anything else, however slow:
      // a traffic car it has shoved into one
      const shoved = { x: collider.x - 2.5, z: collider.z, heading: Math.PI / 2, halfWidth: 1, halfLength: 2.2, mass: 1.5, vx: 1.5, vz: 0, spin: 0, y: ROAD_LEVEL, height: 1.5 };
      const pushed = props.knock(collider, contact, shoved);
      assert.equal(Boolean(pushed), breaks.includes(kind), `a car shoved by the ${car} into a ${kind}`);
      if (pushed) props.restore(collider);
    }
    vehicle.disposeModel();
  }
});

test("a venue's own pieces stand firm against a nudge, come loose to a car at speed, and lie on the ground", () => {
  const { scene, world: built, start } = world();
  const pieces = { column: posterColumn(), booth: ticketBooth(), hoop: basketballHoop(), net: tennisNet(9.4), flag: flagpole('#c9463d'), lounger: sunLounger() };
  const player = new DrivingController(citydriverRoute, start, 'taxi');
  try {
    player.toggleFreeDriving(); player.update(0, {});
    // (each out in the middle of the start's wide street, ahead of the car)
    const x = start.u + Math.sin(start.heading) * 12, z = -(start.s + Math.cos(start.heading) * 12), y = ROAD_LEVEL;
    for (const [kind, geometry] of Object.entries(pieces)) {
      assert.ok(PRICES[kind] > 0, `${kind} has a price`);
      const props = new LooseProps(scene, built.materials.props);
      const collider = { prop: { pieces: [{ kind, geometry }], ready: true, matrix: m => m.makeTranslation(x, y, z), hide() {} }, x, z };
      const dx = Math.sin(start.heading), dz = -Math.cos(start.heading), contact = { x: -dx, z: -dz, depth: .05, point: { x: x - dx * .4, z: z - dz * .4 } };
      const car = speed => ({ x: x - dx * 2.6, z: z - dz * 2.6, y, height: 1.5, heading: start.heading, halfWidth: .9, halfLength: 2.3, vx: dx * speed, vz: dz * speed, spin: 0, mass: 2.2 });
      if (['column', 'booth', 'hoop', 'flag'].includes(kind)) assert.ok(!props.knock(collider, contact, car(1.5)), `a ${kind} stands a nudge`);
      assert.ok(props.knock(collider, contact, car(15)), `a ${kind} comes loose at 15 m/s`);
      for (let i = 0; i < 120 * 8 && collider.prop.bodies.some(b => !b.asleep); i++) props.update(1 / 120, player, null, built.chunks);
      assert.ok(collider.prop.bodies.every(b => b.asleep), `a ${kind} settles`);
      assert.ok(collider.prop.bodies.every(aboveGround), `a ${kind} lies on the ground`);
      props.reset(); props.dispose();
    }
  } finally { player.disposeModel(); }
});

test('a ball a car hits flies off ahead, bounces and rolls a long way, turning as it rolls', () => {
  const { scene, world: built, start } = world();
  const player = new DrivingController(citydriverRoute, start, 'taxi'), props = new LooseProps(scene, built.materials.props);
  try {
    player.toggleFreeDriving(); player.update(0, {});
    // (12 m on, and 3 m in from the curb lane the drive starts in: beside the curb, its posts are in the ball's way)
    const dx = Math.sin(start.heading), dz = -Math.cos(start.heading), x = start.u + dx * 12 - Math.cos(start.heading) * 3, z = -(start.s + Math.cos(start.heading) * 12 + Math.sin(start.heading) * 3);
    const collider = { prop: { pieces: [{ kind: 'ball', geometry: beachBall() }], ready: true, matrix: m => m.makeTranslation(x, ROAD_LEVEL, z), hide() {} }, x, z };
    const car = { x: x - dx * 2.6, z: z - dz * 2.6, y: ROAD_LEVEL, height: 1.5, heading: start.heading, halfWidth: .9, halfLength: 2.3, vx: dx * 10, vz: dz * 10, spin: 0, mass: 2.2 };
    assert.ok(props.knock(collider, { x: -dx, z: -dz, depth: .05, point: { x: x - dx * BEACH_BALL, z: z - dz * BEACH_BALL } }, car));
    const ball = collider.prop.bodies[0], from = ball.p.clone();
    assert.ok(Math.hypot(ball.v.x, ball.v.z) > 12 && ball.v.y > 1, 'it leaves faster than the car and up');
    let rolling = 0;
    for (let i = 0; i < 120 * 4; i++) {
      props.update(1 / 120, player, null, built.chunks);
      const speed = Math.hypot(ball.v.x, ball.v.z);
      if (ball.grounded && speed > 1 && Math.abs(ball.w.length() * BEACH_BALL / speed - 1) < .1) rolling++;
    }
    assert.ok(ball.p.distanceTo(from) > 20, `it went ${ball.p.distanceTo(from).toFixed(1)} m in 4 s`);
    assert.ok(rolling > 120, `it rolled, not slid (${rolling} steps)`);
    // (its bottom on the ground under its middle: by a curb it may lean over the curb's edge)
    const surface = surfaceAt(-ball.p.z, ball.p.x), ground = surface === 'pavement' ? PAVEMENT_LEVEL : ROAD_LEVEL;
    assert.ok(surface === 'water' || Math.abs(ball.p.y - BEACH_BALL - ground) < .08, `on the ground (${(ball.p.y - BEACH_BALL - ground).toFixed(2)} m over it, ${surface})`);
  } finally { props.reset(); props.dispose(); player.disposeModel(); }
});

test('a cafe table and its four chairs come loose as five pieces, and settle apart', () => {
  const { scene, world: built } = world();
  const piece = [...built.furnitureByChunk.values()].flat().filter(p => p.kind === 'cafe')
    .sort((a, b) => Math.hypot(a.u - world().start.u, a.s - world().start.s) - Math.hypot(b.u - world().start.u, b.s - world().start.s))[0];
  assert.ok(piece, 'a cafe in the city');
  built.update(piece.s, piece.u); while (built.pending.length) built.update(piece.s, piece.u);
  const cafe = [...built.chunks.values()].flatMap(chunk => chunk.features.colliders).find(c => c.prop?.pieces.length === 5 && Math.hypot(c.x - piece.u, c.z + piece.s) < .1);
  assert.ok(cafe?.prop.ready, 'its collider knows its pieces');
  const props = new LooseProps(scene, built.materials.props), player = new DrivingController(citydriverRoute, journeyStart(), 'taxi');
  try {
    player.toggleFreeDriving(); player.s = piece.s + 60; player.u = piece.u; player.update(0, {});
    // (met from the side it has most room on: from the street, a table
    // thrown into a shopfront a meter off was never thrown clear)
    const all = [...built.chunks.values()].flatMap(chunk => chunk.features.colliders);
    const room = a => {
      const dx = Math.cos(a), dz = Math.sin(a);
      let clear = 0;
      for (let d = 1.5; d <= 8 && !all.some(c => c !== cafe && !c.woken && within(c, cafe.x + dx * d, cafe.z + dz * d)); d += .25) clear = d;
      return clear;
    };
    const way = Array.from({ length: 8 }, (_, k) => k * Math.PI / 4).reduce((best, a) => room(a) > room(best) ? a : best, 0), dx = Math.cos(way), dz = Math.sin(way);
    const car = { x: cafe.x - dx * 3, z: cafe.z - dz * 3, y: PAVEMENT_LEVEL, height: 1.5, heading: Math.atan2(dx, -dz), halfWidth: .9, halfLength: 2.3, vx: dx * 16, vz: dz * 16, spin: 0, mass: 2.2 };
    const blow = props.knock(cafe, { x: -dx, z: -dz, depth: .05, point: { x: cafe.x - dx * 1.2, z: cafe.z - dz * 1.2 } }, car);
    assert.ok(blow && blow.x * dx + blow.z * dz < 0, 'the car takes a little of the blow');
    assert.equal(cafe.prop.bodies.length, 5);
    assert.deepEqual(cafe.prop.bodies.map(b => b.piece.kind).sort(), ['chair', 'chair', 'chair', 'chair', 'table']);
    // (the one it met, and where each stood)
    const met = cafe.prop.bodies.reduce((a, b) => a.v.length() >= b.v.length() ? a : b), stood = new Map(cafe.prop.bodies.map(b => [b, b.p.clone()]));
    // (a table that tips over late takes a chair leaning on it a few seconds more)
    for (let i = 0; i < 120 * 8 && cafe.prop.bodies.some(b => !b.asleep); i++) props.update(1 / 120, player, null, built.chunks);
    assert.deepEqual(cafe.prop.bodies.filter(b => !b.asleep).map(b => `${b.piece.kind} ${b.v.length().toFixed(2)} ${b.w.length().toFixed(2)} ${b.grounded}`), [], 'all settled');
    assert.ok(cafe.prop.bodies.every(aboveGround), 'on the ground');
    // Thrown into the rest of the set, which it knocks about rather than passing through
    assert.ok(met.p.distanceTo(stood.get(met)) > .8, `the ${met.piece.kind} it met was thrown (${met.p.distanceTo(stood.get(met)).toFixed(2)} m)`);
    assert.ok(cafe.prop.bodies.some(b => b !== met && b.p.distanceTo(stood.get(b)) > .1), 'and knocked on into the rest');
    for (const a of cafe.prop.bodies) for (const b of cafe.prop.bodies) if (a !== b) assert.ok(overlap(a, b) < .05, `a ${a.piece.kind} in a ${b.piece.kind} by ${overlap(a, b).toFixed(2)} m`);
  } finally { props.reset(); props.dispose(); player.disposeModel(); }
});

test('a post knocked over is pushed by the car that hit it, head on or glancing: never far into it, and it lies near where it stood', () => {
  const lamp = nearest('lamp', undefined, 12);
  assert.ok(lamp, 'a lamp post near the start');
  for (const [id, headOn] of [['taxi', true], ['taxi', false], ['rig', true], ['formula', true]]) {
    let deepest = 0, seen = null, time = 0;
    const onStep = (props, car) => { for (const body of lamp.prop.bodies ?? []) { const d = inside(props, body, car); if (d > .05) time += 1 / 120; if (d > deepest) { deepest = d; seen = tilt(body); } } };
    const { props, car } = drive(lamp, id, 20, 3, false, world(), null, { onStep, headOn });
    try {
      assert.ok(lamp.woken, `${id} knocked it loose`);
      const [post] = lamp.prop.bodies;
      assert.ok(deepest < .7 && time < .15, `${id}${headOn ? ' head on' : ''}: the post was ${deepest.toFixed(2)} m inside the car (${seen?.toFixed(0)}° over), for ${time.toFixed(2)} s`);
      assert.ok(tilt(post) > 70 && Math.hypot(post.p.x - lamp.x, post.p.z - lamp.z) < 20, `${id}: it lies near where it stood (${tilt(post).toFixed(0)}°, ${Math.hypot(post.p.x - lamp.x, post.p.z - lamp.z).toFixed(1)} m)`);
    } finally { props.reset(); props.dispose(); car.disposeModel(); }
  }
});

test('a post knocked loose starts exactly where it stood, and its foot never jumps: it moves no faster than the car pushes it', () => {
  // (its foot was once kicked clear of the car at the knock: a meter's jump)
  // (the truck starts 14 m back, its own length and all)
  const lamp = nearest('lamp', undefined, 12, 14), stood = new THREE.Vector3().setFromMatrixPosition(lamp.prop.matrix(new THREE.Matrix4()));
  const foot = body => body.p.clone().sub(body.shape.com.clone().applyQuaternion(body.q));
  for (const headOn of [true, false]) {
    let last = null, fastest = 0;
    const onStep = (props, car) => {
      const body = lamp.prop.bodies?.[0];
      if (!body) return;
      const at = foot(body);
      fastest = Math.max(fastest, at.distanceTo(last ?? stood) / (Math.hypot(car.velocity.x, car.velocity.z) / 120));
      last = at;
    };
    const { props, car } = drive(lamp, 'rig', 20, 1, false, world(), null, { onStep, headOn });
    try {
      assert.ok(lamp.woken, 'knocked loose');
      assert.ok(fastest < 3, `${headOn ? 'head on' : 'glancing'}: its foot moved ${fastest.toFixed(1)} times as far as the truck in a step`);
    } finally { props.reset(); props.dispose(); car.disposeModel(); }
  }
});

test('loose pieces meet each other: dropped on a bench, a bin and a person come to rest on it, not in it', () => {
  const props = new LooseProps(new THREE.Scene(), new THREE.MeshBasicMaterial()), road = startRoad();
  try {
    const at = up => new THREE.Matrix4().makeTranslation(road.x, ROAD_LEVEL + up, -road.y);
    const bench = props.add({ kind: 'bench', geometry: cityAssets.bench }, at(0));
    for (let i = 0; i < 120 * 2; i++) props.update(1 / 120, alone);
    assert.ok(bench.asleep, 'the bench stands still');
    const top = bench.p.y + bench.shape.size.y / 2;
    for (const [kind, geometry, person] of [['bin', cityAssets.bin, false], ['person', cityWalker, true]]) {
      const body = props.add({ kind, geometry, person }, at(bench.shape.size.y + .6));
      for (let i = 0; i < 120 * 4; i++) props.update(1 / 120, alone);
      assert.ok(overlap(body, bench) < .05, `the ${kind} is not in the bench (${overlap(body, bench).toFixed(2)} m)`);
      const point = new THREE.Vector3(), lowest = Math.min(...Array.from({ length: body.shape.points.length / 3 }, (_, k) => point.fromArray(body.shape.points, k * 3).applyQuaternion(body.q).y + body.p.y));
      // (on it, or slid off it to the ground beside it)
      assert.ok(lowest > top - .2 || lowest < ROAD_LEVEL + .2, `the ${kind} rests on the bench (${(lowest - top).toFixed(2)} m over its top) or on the ground beside it`);
      assert.ok(body.asleep, `and lies still (${body.v.length().toFixed(2)} m/s)`);
      props.remove(body);
    }
  } finally { props.dispose(); }
});

test('pieces that stood tangled, as a lamp in a tree\'s crown, are left to come apart rather than thrown apart', () => {
  const props = new LooseProps(new THREE.Scene(), new THREE.MeshBasicMaterial()), road = startRoad();
  try {
    const tree = props.add({ kind: 'tree', geometry: looseTree(0, '#63924d') }, new THREE.Matrix4().makeTranslation(road.x, ROAD_LEVEL, -road.y));
    const lamp = props.add({ kind: 'lamp', geometry: cityAssets.lamp }, new THREE.Matrix4().makeTranslation(road.x + .5, ROAD_LEVEL, -road.y));
    assert.ok(overlap(tree, lamp) > 0 && tree.tangled?.has(lamp), 'standing tangled');
    let fastest = 0;
    for (let i = 0; i < 60; i++) { props.update(1 / 120, alone); fastest = Math.max(fastest, lamp.v.length(), tree.v.length()); }
    assert.ok(fastest < 3, `nothing is thrown (${fastest.toFixed(1)} m/s)`);
  } finally { props.dispose(); }
});

test('a piece a car jams against a wall is crushed, not pressed into it: the truck meets the wall itself', () => {
  const props = new LooseProps(new THREE.Scene(), new THREE.MeshBasicMaterial()), { heading, fx, fz, at, wall, chunks: of, car: drive } = street();
  // A wall across the road 12 m on, a bench lying against it, and the truck coming up the road at it
  const chunks = of([wall(12, 13, -6, 6)]), face = at(12, 0);
  const bench = props.add({ kind: 'bench', geometry: cityAssets.bench }, new THREE.Matrix4().makeRotationY(Math.PI / 2 - heading).setPosition(face.x - fx * .5, ROAD_LEVEL, face.z - fz * .5));
  for (let i = 0; i < 120; i++) props.update(1 / 120, alone, null, chunks);
  const car = drive('rig', 6);
  try {
    let inWall = 0;
    const p = new THREE.Vector3();
    for (let i = 0; i < 120 * 3; i++) {
      car.update(1 / 120, { forward: true });
      collideScenery(car, chunks, 1 / 120);
      props.update(1 / 120, car, null, chunks);
      if (!bench.sunk) for (let k = 0; k < bench.shape.points.length; k += 3) {
        p.fromArray(bench.shape.points, k).applyQuaternion(bench.q).add(bench.p);
        inWall = Math.max(inWall, (p.x - face.x) * fx + (p.z - face.z) * fz);
      }
    }
    assert.ok(bench.sunk, 'the bench is crushed');
    assert.ok(inWall < .15, `and was never pressed into the wall (${inWall.toFixed(2)} m)`);
    const front = (car.groundedPosition.x - face.x) * fx + (car.groundedPosition.z - face.z) * fz + car.spec.length / 2;
    assert.ok(Math.abs(front) < .15 && Math.abs(car.speed) < 1.5, `the truck is stopped by the wall itself (its front ${front.toFixed(2)} m from it, ${car.speed.toFixed(1)} m/s)`);
  } finally { props.dispose(); car.disposeModel(); }
});

test('barrelling along a wall, the truck is not held up by what it catches against it', () => {
  const { heading, at, wall, chunks: of, car: drive } = street();
  for (const [kind, geometry] of [['bench', cityAssets.bench], ['lamp', cityAssets.lamp], ['bin', cityAssets.bin]]) {
    const props = new LooseProps(new THREE.Scene(), new THREE.MeshBasicMaterial()), car = drive('rig', 12), half = car.spec.width / 2;
    // (a wall along the road just clear of the truck's side, and the piece lying against it 20 m on, in the truck's way)
    const chunks = of([wall(-40, 60, half + .4, half + 1.4)]), lies = at(20, half + .15);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -heading, kind === 'bench' ? 0 : Math.PI / 2, 'YXZ'));
    const body = props.add({ kind, geometry }, new THREE.Matrix4().compose(new THREE.Vector3(lies.x, ROAD_LEVEL + (kind === 'bench' ? 0 : .2), lies.z), q, new THREE.Vector3(1, 1, 1)));
    try {
      for (let i = 0; i < 120; i++) props.update(1 / 120, alone, null, chunks);
      let slowest = Infinity;
      for (let i = 0; i < 120 * 4; i++) {
        car.update(1 / 120, { forward: car.speed < 12 ? 1 : 0 });
        collideScenery(car, chunks, 1 / 120);
        props.update(1 / 120, car, null, chunks);
        slowest = Math.min(slowest, car.speed);
      }
      assert.ok(slowest > 11, `a ${kind}: the truck kept to ${slowest.toFixed(1)} m/s`);
      assert.ok(body.sunk || pieceInCar(body, props.carOf(car)) < .05, `and the ${kind} is crushed or clear of it`);
    } finally { props.dispose(); car.disposeModel(); }
  }
});

test('what lands on a moving car\'s roof slides off it rather than riding along', () => {
  const { heading, ax, az, car: drive } = street();
  for (const off of [.3, -.5]) {
    const props = new LooseProps(new THREE.Scene(), new THREE.MeshBasicMaterial()), car = drive('taxi', 10);
    try {
      // (a post lying along the car, off its middle, dropped on its roof as the car drives)
      const g = car.groundedPosition, over = new THREE.Vector3(g.x + ax * off, g.y + car.spec.height + .3, g.z + az * off);
      const post = props.add({ kind: 'lamp', geometry: cityAssets.lamp }, new THREE.Matrix4().compose(over, new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, -heading, 0, 'YXZ')), new THREE.Vector3(1, 1, 1)));
      post.p.copy(over); post.v.set(Math.sin(heading) * 10, 0, -Math.cos(heading) * 10);
      let rode = 0;
      for (let i = 0; i < 120 * 4; i++) {
        car.update(1 / 120, { forward: car.speed < 10 ? 1 : 0 });
        props.update(1 / 120, car, null, new Map());
        if (post.riding >= props.steps - 1) rode = i / 120;
      }
      assert.ok(rode > 0, 'it landed on the roof');
      assert.ok(rode < 2 && post.p.y - g.y < .5, `${off} m off its middle: it rode ${rode.toFixed(2)} s, and lies ${(post.p.y - g.y).toFixed(2)} m over the road`);
    } finally { props.dispose(); car.disposeModel(); }
  }
});

test('a wall in two pieces is one wall to what is thrown at it: back off its face, never left in it, never along it across the seam', () => {
  const props = new LooseProps(new THREE.Scene(), new THREE.MeshBasicMaterial()), { heading, fx, fz, ax, az, at, wall, chunks: of } = street();
  // A building across the road 12 m on, in two pieces that meet in the middle of the road (see convexPieces)
  const pieces = [{ ...wall(12, 20, -6, 0), seams: [false, true, false, false] }, { ...wall(12, 20, 0, 6), seams: [false, false, false, true] }], face = at(12, 0);
  const point = new THREE.Vector3();
  // How far its deepest point is past the wall's face, and where its middle is across the road
  const into = body => Math.max(...Array.from({ length: body.shape.points.length / 3 }, (_, k) => { point.fromArray(body.shape.points, k * 3).applyQuaternion(body.q).add(body.p); return (point.x - face.x) * fx + (point.z - face.z) * fz; }));
  const across = body => (body.p.x - face.x) * ax + (body.p.z - face.z) * az;
  const turned = new THREE.Matrix4().makeRotationY(Math.PI / 2 - heading);
  try {
    for (const order of [0, 1]) for (const kind of ['bin', 'bench']) for (const drift of [-3, 0, 3]) {
      const chunks = of(order ? [...pieces].reverse() : pieces), from = at(9, -drift * .25);
      // Thrown at the seam, drifting across it either way as it comes
      const body = props.add({ kind, geometry: cityAssets[kind] }, turned.clone().setPosition(from.x, ROAD_LEVEL + .3, from.z));
      body.v.set(fx * 12 + ax * drift, 1, fz * 12 + az * drift);
      let deepest = -Infinity;
      for (let i = 0; i < 120 * 4; i++) { props.update(1 / 120, alone, null, chunks); deepest = Math.max(deepest, into(body)); }
      assert.ok(deepest < .02, `the ${kind} was ${deepest.toFixed(2)} m into the wall`);
      assert.ok(into(body) < .01 && body.asleep && !body.sunk, `and lies in front of it (${into(body).toFixed(2)} m, ${body.v.length().toFixed(2)} m/s)`);
      props.remove(body);
      // Set down part of the way into the wall beside the seam: put out through the face, and no further along the wall than it tumbles
      const start = at(12 + .2, .15), set = props.add({ kind, geometry: cityAssets[kind] }, turned.clone().setPosition(start.x, ROAD_LEVEL, start.z)), was = across(set);
      assert.ok(into(set) > .2);
      for (let i = 0; i < 120 * 2; i++) props.update(1 / 120, alone, null, chunks);
      assert.ok(into(set) < .01, `the ${kind} set in the wall is put out of it (${into(set).toFixed(2)} m)`);
      assert.ok(Math.abs(across(set) - was) < 1, `through its face (${(across(set) - was).toFixed(2)} m along it)`);
      props.remove(set);
    }
  } finally { props.dispose(); }
});
