import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NightLighting } from '../src/night-lighting.js';
import { lampOn } from '../src/surface/light-map.js';
import { stillState } from '../src/world/city-weather.js';
import { CityChunk, CitydriverWorld } from '../src/world/citydriver-world.js';
import { blockBatches } from '../src/world/chunk-batches.js';
import { CITY } from '../src/world/city.js';
import { streetMap } from '../src/surface/street-map.js';
import { LANTERN_HEIGHT } from '../src/world/city-assets.js';
import { DrivingController } from '../src/vehicle.js';
import { citydriverRoute, journeyStart } from '../src/world/city-route.js';
import { CityTraffic } from '../src/city-traffic.js';

// A row of the lights' own buffer (spot, glow, aim), and of the splashes they paint (at, turn, light)
const lightRow = (lighting, i) => { const a = lighting.rows.array.slice(i * 12, i * 12 + 12); return { x: a[0], y: a[1], z: a[2], size: a[3], color: [...a.slice(4, 7)], moment: a[7], dx: a[8], dz: a[9], wide: a[10], seen: a[11] }; };
const splashRow = (lighting, i) => { const a = lighting.painter.splashes.rows.array.slice(i * 12, i * 12 + 12); return { x: a[0], z: a[1], wide: a[2], deep: a[3], alongZ: a[4], alongX: a[5], kind: a[6], tight: a[7], color: [...a.slice(8, 11)], moment: a[11] }; };
const cars = lighting => Array.from({ length: lighting.painter.splashes.count }, (_, i) => splashRow(lighting, i)).filter(row => row.kind >= 2);

test('night lighting has a fixed budget, switches off by day, and survives rebasing and car changes', () => {
  const scene = new THREE.Scene(), world = new CitydriverWorld(scene);
  const player = new DrivingController(citydriverRoute, journeyStart()), traffic = new CityTraffic(scene, player.route, player.s, 'city', player.u);
  const lighting = new NightLighting(scene);
  try {
    world.update(player.s, player.u); player.render(0, world.origin); traffic.render(1, world.origin);
    lighting.update(world, player, traffic, { lamps: 1 });
    // (three draws in the scene, the lamps' lenses, the glows and by wet weather the reflections: their light on things is painted into a map, two more)
    assert.equal(lighting.group.children.length, 3); assert.equal(lighting.painter.scene.children.length, 2);
    assert.ok(lighting.halos.visible && lighting.lenses.visible && !lighting.streaks.visible, 'dry: no reflections');
    const { lamps, shops } = lighting, rows = lighting.halos.geometry.instanceCount;
    assert.ok(lamps.length > 0 && lamps.length <= 112 && shops.length <= 72 && lighting.signals.length <= 24);
    assert.ok(rows >= lamps.length + shops.length && rows <= lighting.most && lighting.streaks.geometry.instanceCount === rows);
    assert.ok(cars(lighting).length > 0 && cars(lighting).length <= 30);
    assert.equal(lighting.lenses.count, lamps.length);
    lighting.update(world, player, traffic, { ...stillState('rain', 22) });
    assert.ok(lighting.streaks.visible, 'wet: the street mirrors them');
    lighting.update(world, player, traffic, { lamps: 1, wetness: 1, snowCover: 1 });
    assert.ok(!lighting.streaks.visible, 'not under snow');
    lighting.update(world, player, traffic, { lamps: 1 });
    assert.equal(lighting.halos.material.depthTest, true, 'walls occlude lamp glows');
    lighting.group.traverse(object => {
      assert.ok(!object.isLight); assert.ok(!object.castShadow);
      if (object.isMesh) assert.equal(object.userData.ambientOcclusion, false);
    });
    const before = splashRow(lighting, 0), glowBefore = lightRow(lighting, 0), version = lighting.lenses.instanceMatrix.version;
    // What stands still goes to the card once: after that only the cars' and signals' rows, after the lamps' and shops'
    lighting.rows.clearUpdateRanges(); lighting.painter.splashes.rows.clearUpdateRanges();
    lighting.update(world, player, traffic, { lamps: .8 });
    assert.equal(lighting.lenses.instanceMatrix.version, version, 'weather changes do not upload static lamp matrices');
    for (const { updateRanges } of [lighting.rows, lighting.painter.splashes.rows]) { assert.equal(updateRanges.length, 1); assert.equal(updateRanges[0].start, (lamps.length + shops.length) * 12); }
    // (and one range, however many frames go by undrawn)
    lighting.update(world, player, traffic, { lamps: .8 }); assert.equal(lighting.rows.updateRanges.length, 1);
    world.origin += 1024; player.car.position.z += 1024; traffic.render(1, world.origin);
    lighting.update(world, player, traffic, { lamps: 1 });
    assert.ok(Math.abs(splashRow(lighting, 0).z - before.z - 1024) < .001);
    assert.ok(Math.abs(lightRow(lighting, 0).z - glowBefore.z - 1024) < .001);
    const [headlights] = cars(lighting);
    // Ahead of the car, whichever way it faces (x east, z south)
    const ahead = (headlights.x - player.car.position.x) * Math.sin(player.heading) - (headlights.z - player.car.position.z) * Math.cos(player.heading);
    assert.ok(ahead > 0, 'player beam points forward');
    traffic.setEnabled(false, player); lighting.update(world, player, traffic, { lamps: 1 });
    assert.equal(cars(lighting).length, 1); assert.ok(cars(lighting)[0].tight > 0);
    player.setCar('formula'); lighting.update(world, player, traffic, { lamps: 1 });
    assert.equal(cars(lighting)[0].tight, 0, 'rear-only race lights do not gain headlights');
    assert.ok(cars(lighting)[0].color[0] > 0, 'but redden the road behind');
    lighting.update(world, player, traffic, { lamps: 0 }); assert.equal(lighting.group.visible, false);
    lighting.update(world, player, traffic, { lamps: .8 }); assert.equal(lighting.group.visible, true);
  } finally { lighting.dispose(); traffic.dispose(); world.dispose(); }
  assert.equal(lighting.group.parent, null);
});

test('lighting prepares every instance-color shader before the first night', () => {
  const lighting = new NightLighting(new THREE.Scene());
  try {
    assert.equal(lighting.group.visible, false);
    assert.ok(lighting.lenses.instanceColor, 'the lenses can precompile the colored variant in daylight');
    for (const mesh of [lighting.halos, lighting.streaks]) assert.equal(mesh.geometry.instanceCount, 0);
    // The rest are drawn once whatever the hour, behind the loading screen, or dusk would compile them
    const painted = [], renderer = {}; lighting.renderer = renderer;
    lighting.painter.draw = (_, into, scene) => painted.push(scene);
    const world = { origin: 0, center: null, chunks: new Map(), lampRevision: 0, lights: { splashes: rows => { rows.count = 1; return { minX: 0, maxX: 60, minZ: 0, maxZ: 60 }; }, townRevision: 0 } };
    const player = { car: new THREE.Object3D(), nightLights: [], spec: {} }, day = stillState('clear', 12.6);
    lighting.update(world, player, { enabled: false }, day);
    assert.ok(painted.length === 2 && painted[0] === lighting.painter.townScene && painted[1] === lighting.painter.scene);
    assert.ok(lighting.group.visible && lighting.group.children.every(mesh => mesh.visible) && lighting.painter.splashes.mesh.visible);
    lighting.update(world, player, { enabled: false }, day); assert.equal(painted.length, 2, 'and by day never again');
    assert.equal(lighting.group.visible, false);
  } finally { lighting.dispose(); }
});

test('a street\'s lamps come on one by one, the same near and far, and all of them by night', () => {
  const scene = new THREE.Scene(), world = new CitydriverWorld(scene);
  const player = new DrivingController(citydriverRoute, journeyStart()), traffic = new CityTraffic(scene, player.route, player.s, 'city', player.u);
  const lighting = new NightLighting(scene);
  try {
    world.update(player.s, player.u); player.render(0, world.origin); traffic.render(1, world.origin);
    const lit = level => { lighting.update(world, player, traffic, { lamps: level }); return lighting.lamps.filter(lamp => lampOn(level, lamp.moment) > .5).length; };
    const counts = [0, .25, .5, .75, 1].map(lit), all = lighting.lamps.length;
    assert.equal(counts[0], 0); assert.equal(counts[4], all);
    for (let i = 1; i < 5; i++) assert.ok(counts[i] > counts[i - 1], counts.join(' '));
    assert.ok(Math.abs(counts[2] / all - .5) < .2, `${counts[2]} of ${all} half way`);
    // (the same moment as its point in the city's lights)
    for (const lamp of lighting.lamps.filter(lamp => lamp.kind === 'lamp').slice(0, 20)) {
      let found = null;
      for (const tile of world.lights.tiles.size ? world.lights.tiles.values() : (world.lights.build(), world.lights.tiles.values())) {
        const { position, facing } = tile.points.geometry.attributes;
        for (const n of tile.spots) if (Math.hypot(position.array[n * 3] - lamp.x, position.array[n * 3 + 2] - lamp.z) < .05) found = facing.array[n * 4 + 3] / 127;
      }
      assert.ok(Math.abs(found - lamp.moment) < 1e-6, `${found} against ${lamp.moment}`);
    }
  } finally { lighting.dispose(); traffic.dispose(); world.dispose(); }
});

test('a car\'s beams stop at the car in front, and its tail lamps brighten with its brakes', () => {
  const scene = new THREE.Scene(), world = { origin: 0, center: null, chunks: new Map(), lampRevision: 0, lights: null };
  // (out at sea, clear of any house)
  const OUT = 9000, body = z => { const car = new THREE.Group(); car.position.set(OUT, 24, z); return car; }, spec = { name: 'box', width: 1.6, length: 4 };
  const lighting = new NightLighting(scene), player = { car: body(0), spec, carId: 'box', nightLights: [{}, {}], brakeLamp: { value: 0 } };
  const ahead = { car: body(-14), spec, brakeLamp: { value: 0 } }, traffic = { enabled: true, vehicles: [ahead] };
  try {
    const step = clock => lighting.update(world, player, traffic, { lamps: 1, clock }), tail = car => lightRow(lighting, car * 4 + 2).color[0];
    step(1); step(1.02);
    const [own, other] = cars(lighting);
    assert.ok(own.moment > 10 && own.moment < 16, `${own.moment} m to the back of the car in front`); assert.equal(other.moment, 46, 'nothing ahead of that one');
    assert.ok(own.tight > other.tight && own.color[0] > 0);
    const cruising = tail(0);
    player.brakeLamp.value = 1; step(1.04);
    assert.ok(tail(0) > cruising * 1.5, `${tail(0)} braking, ${cruising} cruising`); assert.ok(Math.abs(tail(1) - cruising) < .05);
    // (two heads forward, two tails back, on its own two sides)
    const rows = [0, 1, 2, 3].map(i => lightRow(lighting, i));
    assert.ok(rows[0].z < -1.5 && rows[1].z < -1.5 && rows[2].z > 1.5 && rows[3].z > 1.5 && rows[0].x < OUT && rows[1].x > OUT);
    assert.ok(rows[0].dz < -.99 && rows[2].dz > .99);
  } finally { lighting.dispose(); }
});

test('the glow of the player\'s lamps stays on them as the body rocks', () => {
  const lighting = new NightLighting(new THREE.Scene()), world = { origin: 0, center: null, chunks: new Map(), lampRevision: 0, lights: null }, traffic = { enabled: false, vehicles: [] };
  for (const id of ['taxi', 'demolition']) {
    const player = new DrivingController(citydriverRoute, { ...journeyStart(), u: 9000 }, id);
    try {
      const body = player.body.children.find(mesh => mesh.geometry?.attributes.part), { part, position } = body.geometry.attributes;
      for (const [pitch, roll] of [[0, 0], [.05, 0], [-.05, .08]]) {
        player.body.rotation.set(pitch, 0, roll); player.car.updateMatrixWorld(true);
        lighting.update(world, player, traffic, { lamps: 1, clock: 1 });
        // (the nearest of the lens's own corners to each glow, which hangs a hand's width off the lens)
        for (const row of [0, 1, 2, 3].map(i => lightRow(lighting, i))) {
          let near = Infinity;
          for (let i = 0; i < part.count; i++) if (part.getY(i) === (row.dz < 0 ? 1 : 2)) near = Math.min(near, new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(body.matrixWorld).distanceTo(new THREE.Vector3(row.x, row.y, row.z)));
          row.near = near; (player.still ??= {})[row.dz < 0 ? 'head' : 'tail'] ??= near;
          assert.ok(Math.abs(near - player.still[row.dz < 0 ? 'head' : 'tail']) < .02, `${id}: ${near.toFixed(3)} m off its lens, pitched ${pitch}`);
        }
      }
    } finally { player.disposeModel(); }
  }
  lighting.dispose();
});

test('a lamp behind a building is not mirrored in the street', () => {
  const scene = new THREE.Scene(), lamp = (x, z) => ({ kind: 'lamp', x, y: 31.5, z, yaw: 0 }), open = lamp(0, -40), hidden = lamp(40, 0);
  const wall = { x: 20, z: 0, reach: 9, top: 40, corners: [{ x: 16, z: -8 }, { x: 24, z: -8 }, { x: 24, z: 8 }, { x: 16, z: 8 }] };
  const chunk = { features: { lamps: [open, hidden], shopLights: [], signals: [], colliders: [wall] }, collisionBounds: { minX: 0, maxX: 50, minZ: -50, maxZ: 50 } };
  const world = { origin: 0, center: null, chunks: new Map([['0,0', chunk]]), lampRevision: 0, lights: null }, lighting = new NightLighting(scene);
  const player = { car: new THREE.Group(), spec: {}, nightLights: [] }, traffic = { enabled: false }, state = { lamps: 1, wetness: 1 };
  try {
    lighting.update(world, player, traffic, { ...state, clock: 1 });
    assert.equal(open.seen, 1); assert.equal(hidden.seen, 0);
    // (it comes over a moment as the way to it opens, never at once)
    wall.x = 100; for (const corner of wall.corners) corner.x += 80;
    let most = 0, was = 0;
    for (let i = 1; i < 90; i++) { lighting.update(world, player, traffic, { ...state, clock: 1 + i / 30 }); most = Math.max(most, hidden.seen - was); was = hidden.seen; }
    assert.equal(hidden.seen, 1); assert.ok(most < .2, `${most} in a frame`);
  } finally { lighting.dispose(); }
});

test('lamp light sources match rendered lenses on curved streets and bridges', () => {
  const world = new CitydriverWorld(new THREE.Scene());
  try {
    let lit = 0;
    for (const [ix, iz] of [[0, 0], [3, 0], [-2, -3], [1, 1], [-1, 2]]) {
      const chunk = new CityChunk(world, ix, iz);
      // Street lamps light from the head of their arm, park lanterns from their glass
      for (const [name, head] of [['lamp', new THREE.Vector3(-1.75, 7.36, 0)], ['lantern', new THREE.Vector3(0, LANTERN_HEIGHT, 0)]]) {
        const lamps = [...blockBatches(chunk.group)].find(batch => batch.name === name), sources = chunk.features.lamps.filter(lamp => lamp.kind === name);
        if (!lamps) { assert.equal(sources.length, 0); continue; }
        if (name === 'lamp') lit++;
        assert.equal(sources.length, lamps.count);
        for (let i = 0; i < lamps.count; i++) {
          const matrix = new THREE.Matrix4(); lamps.matrixAt(i, matrix);
          const point = head.clone().applyMatrix4(matrix), source = sources[i];
          assert.ok(Math.abs(point.x + chunk.east - source.x) < .0001);
          assert.ok(Math.abs(point.y - source.y) < .0001);
          assert.ok(Math.abs(point.z - chunk.start - source.z) < .0001);
        }
      }
      assert.equal(chunk.features.lamps.length, chunk.features.lamps.filter(lamp => lamp.kind === 'lamp' || lamp.kind === 'lantern').length);
      chunk.dispose();
    }
    assert.ok(lit > 0, 'some chunk has lamps');
  } finally { world.dispose(); }
});

test('a car\'s beams stop at the house in front of it', () => {
  const scene = new THREE.Scene(), city = new CitydriverWorld(scene), lighting = new NightLighting(scene), spec = { name: 'box', width: 1.6, length: 4 };
  const world = { origin: 0, center: null, chunks: new Map(), lampRevision: 0, lights: null }, traffic = { enabled: false, vehicles: [] };
  try {
    let tried = 0;
    for (const lot of CITY.lots) {
      const x = lot.reduce((sum, p) => sum + p.x, 0) / lot.length, y = lot.reduce((sum, p) => sum + p.y, 0) / lot.length;
      // (a car south of it, facing it over open ground)
      let front = 0; while (front < 60 && streetMap.builtAt(x, y - front)) front++;
      if (front === 0 || front === 60 || Array.from({ length: 20 }, (_, i) => streetMap.builtAt(x, y - front - i)).some(Boolean)) continue;
      const car = new THREE.Group(); car.position.set(x, 24, -(y - front - 15));
      lighting.update(world, { car, spec, carId: 'box', nightLights: [{}, {}], speed: 5 }, traffic, { lamps: 1, clock: ++tried });
      const [own] = cars(lighting);
      assert.ok(own.moment > 12 && own.moment < 21, `${own.moment} m, with a house 13 m off`);
      if (tried > 20) break;
    }
    assert.ok(tried > 5);
  } finally { lighting.dispose(); city.dispose(); }
});

test('at dusk the town\'s map keeps up with the lamps, a few frames at a time, and a signal is gathered before its glow shows', () => {
  const scene = new THREE.Scene(), lighting = new NightLighting(scene, null), painted = [];
  const lights = { splashes: rows => { rows.count = 1; return { minX: 0, maxX: 60, minZ: 0, maxZ: 60 }; }, townRevision: 0, litRevision: 0 };
  const lens = (y, index) => ({ x: 0, y, z: -128, index }), colors = new Float32Array([0, 1, 0, 0, 0, 0, 0, 0, 0]), matrices = new Float32Array(48).fill(1);
  const signal = { mesh: { instanceColor: { array: colors }, instanceMatrix: { array: matrices } }, lenses: [lens(30, 0), lens(29, 1), lens(28, 2)], x: 0, z: -128, dx: 0, dz: 1 };
  const world = { origin: 0, center: null, chunks: new Map([['0,0', { features: { lamps: [], shopLights: [] }, signalLamps: [signal], signalMesh: {} }]]), lampRevision: 0, lights };
  const player = { car: new THREE.Object3D(), nightLights: [], spec: {} }, paint = lighting.painter.paintTown;
  lighting.painter.paintTown = function (...args) { painted.push({ frame, level }); return paint.apply(this, args); };
  // (all the street lamps come on in about 35 s)
  let frame = 0, level = 0;
  try {
    for (; level < 1; frame++, level = frame / (35 * 60)) lighting.update(world, player, { enabled: false }, { lamps: level });
    for (let i = 1; i < painted.length; i++) {
      const wait = painted[i].frame - painted[i - 1].frame, step = painted[i].level - painted[i - 1].level;
      // (a lamp's whole start is .06 of the level: a tenth of it at a time at most)
      assert.ok(wait >= 4 && step < .006, `${step.toFixed(4)} after ${wait} frames`);
    }
    assert.ok(painted.length > 200, `${painted.length} paintings`);
    assert.equal(lighting.painter.townLevels.value.w, 1, 'steadily, whatever the lamps near by do'); assert.ok(lighting.painter.townLevels.value.x > .99);
    // Steady again, it is left alone until a cell's lights come on
    let count = painted.length;
    for (let i = 0; i < 60; i++, frame++) lighting.update(world, player, { enabled: false }, { lamps: 1 });
    assert.ok(painted.length <= count + 1); count = painted.length;
    lights.litRevision++; for (let i = 0; i < 6; i++, frame++) lighting.update(world, player, { enabled: false }, { lamps: 1 });
    assert.equal(painted.length, count + 1);
    // (128 m off, inside the span its glow comes up over)
    assert.equal(lighting.signals.length, 1); assert.equal(lighting.halos.geometry.instanceCount, 1);
  } finally { lighting.dispose(); }
});
