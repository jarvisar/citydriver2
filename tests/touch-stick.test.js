import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { touchDrivingInput, thirdPersonDrivingInput, pressOnRelease } from '../src/touch-stick.js';
import { DrivingController } from '../src/vehicle.js';
import { citydriverRoute, journeyStart } from '../src/world/city-route.js';

function cameraAt(offset, aspect) {
  const camera = new THREE.OrthographicCamera(-80 * aspect, 80 * aspect, 80, -80, 1, 1200);
  camera.position.set(...offset); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  return camera;
}

test('HUD pointer presses free keyboard focus while keyboard activation keeps it', () => {
  const listeners = {}, button = {
    addEventListener(type, handler) { listeners[type] = handler; },
    getBoundingClientRect() { return { left: 0, top: 0, right: 100, bottom: 100 }; },
    blur() { focused = false; },
  };
  let focused = true, presses = 0;
  pressOnRelease(button, () => presses++);
  listeners.click({ pointerType: 'mouse', detail: 1 });
  assert.equal(presses, 1); assert.equal(focused, false);
  focused = true;
  listeners.click({ pointerType: '', detail: 0 });
  assert.equal(presses, 2); assert.equal(focused, true);
  listeners.pointerdown({ pointerType: 'touch', pointerId: 4 }); listeners.pointerup({ pointerType: 'touch', pointerId: 4, clientX: 50, clientY: 50, preventDefault() {} });
  listeners.click({ pointerType: 'touch', detail: 1 });
  assert.equal(presses, 3, 'a touch and its compatibility click activate once');
  assert.equal(focused, false);
  // A menu's button keeps the focus a click gave it, for the keyboard to go on from
  focused = true; pressOnRelease(button, () => presses++, { keepFocus: true });
  listeners.click({ pointerType: 'mouse', detail: 1 });
  assert.equal(presses, 4); assert.equal(focused, true);
});
const directions = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];

test('touch travel follows screen direction across city cameras and distant coordinates', () => {
  // (some cities have no street as far out as this goes, and a car sinks in the sea: dry land here)
  for (const route of [{ ...citydriverRoute, water: null }]) {
    for (const offset of [[-220, 245, 260], [260, 245, 220]]) {
      for (const aspect of [390 / 844, 844 / 390]) {
        const camera = cameraAt(offset, aspect);
        for (const s of [24, 148, 420, 1025]) for (const [x, y] of directions) {
          const car = new DrivingController(route); car.s = s; car.reset();
          car.heading = -2; car.speed = 3;
          const before = car.car.position.clone().project(camera), length = Math.hypot(x, y);
          car.update(1 / 60, { touchDrive: touchDrivingInput({ x: x / length, y: y / length }, camera, route, car.s, car.u) });
          const after = car.car.position.clone().project(camera);
          const dx = (after.x - before.x) * aspect, dy = after.y - before.y;
          const alignment = (dx * x + dy * y) / (Math.hypot(dx, dy) * length);
          assert.ok(alignment > .999, `screen direction ${x},${y} at ${s}: ${alignment}`);
        }
      }
    }
  }
});

test('joystick distance controls speed and release stops without reversing', () => {
  const car = new DrivingController(), camera = cameraAt([-220, 245, 260], 1);
  const m = camera.matrixWorld.elements, frame = car.route.frame(car.s);
  const dx = Math.sin(frame.angle), dz = -Math.cos(frame.angle);
  const x = dx * m[0] + dz * m[2], y = dx * m[4] + dz * m[6], length = Math.hypot(x, y);
  for (let i = 0; i < 50; i++) car.update(1 / 60, { touchDrive: touchDrivingInput({ x: x / length * .25, y: y / length * .25 }, camera, car.route, car.s, car.u) });
  assert.ok(car.speed > 5 && car.speed <= 8.25);
  for (let i = 0; i < 60; i++) {
    car.update(1 / 60, { touchDrive: { amount: 0 } });
    assert.ok(car.speed >= 0);
  }
  assert.equal(car.speed, 0);
});

test('a thumb set down again keeps the speed, and one let go stops as short as a ring needs', () => {
  const stops = idle => thirdPersonDrivingInput({ x: 0, y: 0 }, idle).stop;
  assert.equal(stops(0), 0); assert.equal(stops(.12), 0); assert.ok(stops(.18) > 0 && stops(.18) < 1); assert.equal(stops(.24), 1); assert.equal(thirdPersonDrivingInput({ x: 0, y: 0 }).stop, 1);
  const run = lifted => {
    // (on the street the drive starts on: the city's origin can be a lawn)
    const car = new DrivingController(citydriverRoute, journeyStart()); car.speed = 25; let gone = 0;
    for (let t = 0; t < lifted; t += 1 / 120) { const { s, u } = car; car.update(1 / 120, thirdPersonDrivingInput({ x: 0, y: 0 }, t)); gone += Math.hypot(car.s - s, car.u - u); }
    return { speed: car.speed, gone };
  };
  assert.ok(run(.12).speed > 24, 'a change of grip');
  const stop = run(1.5); assert.ok(Math.abs(stop.speed) < .1); assert.ok(stop.gone < 12, `let go at 25 m/s it goes ${stop.gone.toFixed(1)} m`);
});

test('touch direction is independent of prior car heading and reverse speed', () => {
  const camera = cameraAt([-220, 245, 260], 1);
  for (const heading of [-Math.PI, -1, 0, 2]) {
    const car = new DrivingController(); car.heading = heading; car.speed = -3;
    const before = car.car.position.clone().project(camera);
    car.update(1 / 60, { touchDrive: touchDrivingInput({ x: 0, y: 1 }, camera, car.route, car.s, car.u) });
    assert.ok(car.car.position.clone().project(camera).y > before.y);
    assert.ok(car.speed > 0);
  }
});

test('touch keeps the car grounded throughout an unbounded city', () => {
  // (from the drive's start: the city's origin can be in the river, as on seed 90210)
  const camera = cameraAt([-220, 245, 260], 1), car = new DrivingController(citydriverRoute, journeyStart());
  for (let i = 0; i < 500; i++) {
    car.update(1 / 60, { touchDrive: touchDrivingInput({ x: 1, y: 0 }, camera, car.route, car.s, car.u) });
    const [lo, hi] = car.route.bounds(car.s);
    assert.ok(car.u >= lo && car.u <= hi);
    // (this route keeps no car back from a quay, as free driving does: on
    // some cities the drive ends at the water, off the edge)
    if (car.carAir.ground.some(h => h < car.route.height(car.s, car.u) - 2)) break;
    // (curbs come and go under the wheels, within the suspension's reach)
    assert.ok(!car.aloft && Math.abs(car.car.position.y - car.route.height(car.s, car.u)) < .3);
  }
});
