import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Gaze } from '../src/camera-gaze.js';
import { ThirdPersonCamera } from '../src/third-person-camera.js';
import { FirstPersonCamera } from '../src/first-person-camera.js';
import { CameraSight } from '../src/collision.js';

const run = (gaze, seconds, options = {}, fps = 60, each = () => {}) => { for (let i = 0; i < seconds * fps; i++) { gaze.step(null, 1 / fps, { speed: 12, ...options }); each(i); } };

test('the view waits for the player to have let go on the move, longest for a mouse, then comes back from rest', () => {
  for (const [source, wait] of [['controller', .9], ['touch', 1.2], ['mouse', 1.8]]) for (const fps of [30, 60, 144]) {
    const gaze = new Gaze(); gaze.look(1.5, .3, source);
    run(gaze, wait - .05, {}, fps); assert.equal(gaze.yaw, 1.5, `${source} waits ${wait} s`);
    let previous = gaze.yaw, rate = 0, most = 0, jolt = 0;
    run(gaze, 6, {}, fps, () => {
      const now = (previous - gaze.yaw) * fps; assert.ok(now >= -1e-9, 'straight back, no overshoot');
      jolt = Math.max(jolt, Math.abs(now - rate) * fps); most = Math.max(most, now); rate = now; previous = gaze.yaw;
    });
    assert.equal(gaze.yaw, 0); assert.equal(gaze.pitch, 0);
    assert.ok(most < 2.6 && jolt < 14, `no whip (${most.toFixed(1)} rad/s) and no jerk (${jolt.toFixed(1)} rad/s2)`);
  }
});

test('looking round parked is kept, and pulling away keeps it a while longer', () => {
  const gaze = new Gaze(); gaze.look(1.2, 0, 'mouse');
  run(gaze, 20, { speed: 0 }); assert.equal(gaze.yaw, 1.2);
  run(gaze, 1.5); assert.equal(gaze.yaw, 1.2, 'the wait begins as the car moves off');
  run(gaze, 6); assert.equal(gaze.yaw, 0);
});

test('a small nudge now and then keeps the view the player is holding', () => {
  const gaze = new Gaze(); gaze.look(1, 0, 'mouse');
  for (let i = 0; i < 6; i++) { run(gaze, 1.7); gaze.look(.01, 0, 'mouse'); }
  assert.ok(Math.abs(gaze.yaw - 1.06) < 1e-9);
  // and one while it is on its way back stops it dead where it is
  run(gaze, 2.3); const caught = gaze.yaw; assert.ok(caught < 1 && caught > 0);
  gaze.look(.01, 0, 'mouse'); run(gaze, 1.5); assert.ok(Math.abs(gaze.yaw - caught - .01) < 1e-9);
});

test('it waits longer in the air, never comes back on foot, and not at all with Auto-center off', () => {
  const flying = new Gaze(); flying.look(1, 0, 'controller'); run(flying, 1.5, { flying: true }); assert.equal(flying.yaw, 1);
  run(flying, 5, { flying: true }); assert.equal(flying.yaw, 0);
  const foot = new Gaze(); foot.look(0, .5, 'mouse'); run(foot, 20, { own: true }); assert.equal(foot.pitch, .5);
  const off = new Gaze(); off.auto = false; off.look(1, .2, 'controller'); run(off, 20); assert.equal(off.yaw, 1);
  off.recenter(); run(off, 1.5); assert.equal(off.yaw, 0, 'the button still brings it back');
});

test('looking behind is a cut there and back: ahead again in a car, as it was on foot', () => {
  for (const own of [false, true]) for (const rig of [new ThirdPersonCamera(), new FirstPersonCamera()]) {
    const car = new THREE.Object3D(), way = () => { const d = rig.camera.getWorldDirection(new THREE.Vector3()); return Math.atan2(d.x, -d.z); };
    car.userData.leash = own; rig.update(car, 0); rig.look(.7, .1); rig.update(car, 1 / 60);
    const before = way();
    assert.equal(rig.gaze.lookBehind(true), true); rig.cut?.(); rig.update(car, 1 / 60);
    assert.ok(Math.cos(way() - (own ? before : 0)) < -.999, 'straight back');
    rig.look(1, 1); rig.update(car, 1 / 60); assert.ok(Math.cos(way() - (own ? before : 0)) < -.999, 'the mouse waits');
    rig.gaze.lookBehind(false, !own); rig.cut?.(); rig.update(car, 1 / 60);
    assert.ok(Math.abs(way() - (own ? before : 0)) < 1e-6);
  }
});

const street = height => 0;
const viewUp = rig => Math.asin(rig.camera.getWorldDirection(new THREE.Vector3()).y);
test('the chase camera looks up at the towers from the street, down on the car, and the ground never bends the aim', () => {
  for (const [name, data] of [['a car', { reach: 1.7, chaseScale: .82 }], ['a bus', { reach: 5.5 }], ['on foot', { leash: true, chaseScale: .36, chaseLift: .75, velocity: { x: 0, z: 0 } }]]) {
    const rig = new ThirdPersonCamera(), car = new THREE.Object3D(); Object.assign(car.userData, data); rig.ground = street; rig.resize(16 / 9);
    rig.update(car, 0); const rest = viewUp(rig);
    let y = rig.camera.position.y, z = rig.camera.position.z, step = 0;
    for (let i = 0; i < 200; i++) {
      rig.look(0, -.005); rig.update(car, 1 / 60);
      if (i) assert.ok(Math.abs(viewUp(rig) - rest - Math.min(1, .005 * (i + 1))) < 1e-6, `${name}: every turn of the mouse turns the view as far`);
      const moved = Math.hypot(rig.camera.position.y - y, rig.camera.position.z - z);
      assert.ok(!i || Math.abs(moved - step) < .02, `${name}: with no jump where it meets the ground (${moved.toFixed(3)} after ${step.toFixed(3)})`);
      y = rig.camera.position.y; z = rig.camera.position.z; step = moved;
      assert.ok(y >= .6 - 1e-9); assert.ok(z > (data.reach ?? .3) + .3, `${name}: behind whoever it follows, not in them`);
    }
    assert.ok(viewUp(rig) > .75, `${name}: up ${(viewUp(rig) * 57.3).toFixed(0)} degrees`);
    rig.look(0, 9); rig.update(car, 1 / 60); assert.ok(viewUp(rig) < -1.2, `${name}: and nearly straight down`);
  }
});

test('high up the horizon stays in the frame, and a view the player set on foot keeps its angle as the framing changes', () => {
  const rig = new ThirdPersonCamera(), heli = new THREE.Object3D(); rig.resize(16 / 9);
  heli.position.y = 80; Object.assign(heli.userData, { chaseDip: 1, chaseLift: 1.4, flies: true }); rig.update(heli, 0);
  assert.ok(viewUp(rig) + THREE.MathUtils.degToRad(rig.camera.fov / 2) > .03, 'the top of the view is over the horizon');
  assert.ok(viewUp(rig) < -.25, 'and most of it is the streets');
  const foot = new ThirdPersonCamera(), walker = new THREE.Object3D(); Object.assign(walker.userData, { leash: true, chaseScale: .36, chaseLift: .75, velocity: { x: 0, z: 0 } });
  foot.update(walker, 0); foot.look(0, .3); foot.update(walker, 1 / 60); const set = viewUp(foot);
  Object.assign(walker.userData, { chaseScale: .7, chaseDip: .45, loose: true });
  for (let i = 0; i < 180; i++) { walker.position.y += .1; foot.update(walker, 1 / 60); assert.ok(Math.abs(viewUp(foot) - set) < 1e-6); }
});

test('holding a sideways key on foot goes somewhere: the camera follows round slowly, and leaves a view just turned alone', () => {
  const rig = new ThirdPersonCamera(), walker = new THREE.Object3D(), velocity = { x: 0, z: 0 };
  Object.assign(walker.userData, { leash: true, chaseScale: .36, chaseLift: .75, velocity }); rig.update(walker, 0);
  let most = 0;
  for (let i = 0; i < 360; i++) {
    const h = rig.heading; velocity.x = Math.cos(h) * 4.4; velocity.z = Math.sin(h) * 4.4;
    walker.position.x += velocity.x / 60; walker.position.z += velocity.z / 60; rig.update(walker, 1 / 60); most = Math.max(most, Math.abs(rig.heading - h) * 60);
  }
  assert.ok(Math.hypot(walker.position.x, walker.position.z) > 16, `got ${Math.hypot(walker.position.x, walker.position.z).toFixed(1)} m in six seconds`);
  assert.ok(most > .2 && most <= .7 + 1e-9, 'but it does follow');
  rig.look(.5, 0); const turned = rig.yaw;
  for (let i = 0; i < 24; i++) { walker.position.x += velocity.x / 60; rig.update(walker, 1 / 60); }
  assert.ok(Math.abs(rig.yaw - turned) < 1e-9);
});

// A wall along x = `at`, `long` m each way, as the city's buildings are
const wall = (at, from = -60, to = 60) => [{ collisionBounds: { minX: at, maxX: at + 12, minZ: from, maxZ: to }, features: { colliders: [
  { x: at + 6, z: (from + to) / 2, reach: Math.hypot(6, (to - from) / 2), top: 20, corners: [{ x: at, z: from }, { x: at + 12, z: from }, { x: at + 12, z: to }, { x: at, z: to }] }] } }];
function beside(chunks, data = {}) {
  const rig = new ThirdPersonCamera(), car = new THREE.Object3D(), sight = new CameraSight(); rig.resize(16 / 9);
  Object.assign(car.userData, { reach: 1.7, chaseScale: .82, ...data }); rig.ground = () => 0;
  rig.sight = (from, to, hard) => sight.open(from, to, hard); rig.sight.holds = (point, cars) => sight.holds(point, cars);
  rig.sight.near = (point, reach) => sight.gather(chunks, point.x - reach, point.x + reach, point.z - reach, point.z + reach, 0, data.leash ? { ground: 0, bodies: [] } : null);
  return { rig, car, out: () => rig.camera.position.distanceTo(rig.pivot) };
}
test('beside a wall the camera keeps its distance, swinging a little way round rather than coming in', () => {
  for (const off of [1.1, 1.5, 2, 2.4, 3]) for (const heading of [0, .12, -.12]) {
    const { rig, car, out } = beside(wall(0)); car.rotation.y = -heading; car.position.set(-off, 0, 0); rig.update(car, 0);
    assert.ok(out() > 11, `${off} m off, heading ${heading}: ${out().toFixed(1)} m back`);
    assert.ok(rig.camera.position.x < -.5 && Math.abs(rig.sliding.value) <= .34 + 1e-9);
  }
  // Driven along past the wall's end and back, nothing in the view jumps
  const { rig, car } = beside(wall(0, -400, 0)); car.position.set(-1.4, 0, 30); rig.update(car, 0);
  let last = rig.camera.position.clone(), way = rig.camera.quaternion.clone();
  for (let i = 0; i < 300; i++) {
    car.position.z -= .3; rig.update(car, 1 / 60);
    assert.ok(rig.camera.position.distanceTo(last) < .85, `moved ${rig.camera.position.distanceTo(last).toFixed(2)} m in a frame`);
    assert.ok(rig.camera.quaternion.angleTo(way) < .03); last = rig.camera.position.clone(); way = rig.camera.quaternion.clone();
  }
});

test('with a wall right behind the car the camera rises over it, with the street ahead and the front of the car in the picture', () => {
  for (const gap of [.2, 1, 2.5]) {
    const { rig, car, out } = beside(wall(0)); car.rotation.y = Math.PI / 2; car.position.set(-1.7 - gap, 0, 0); rig.update(car, 0);
    assert.ok(out() > 2.2 && rig.camera.position.x < -.3, `${gap} m behind: ${out().toFixed(1)} m`);
    const at = (ahead, y) => new THREE.Vector3(car.position.x - ahead, y, 0).project(rig.camera), nose = at(1.7, 1), road = at(24, 0);
    assert.ok(Math.abs(nose.y) < 1, `${gap} m: the bonnet at ${nose.y.toFixed(2)}`); assert.ok(road.y < 1, `${gap} m: the road 24 m on at ${road.y.toFixed(2)}`);
    // A headset takes no tilt from the camera: it stays low behind the car, and comes in at once
    const worn = beside(wall(0)); worn.rig.headset = true; worn.car.rotation.y = Math.PI / 2; worn.car.position.copy(car.position); worn.rig.update(worn.car, 0);
    assert.equal(worn.rig.rising.value, 0); assert.ok(worn.rig.camera.position.y < 4);
  }
});

test('with a car between, the camera on foot looks over it and keeps them well up in the frame', () => {
  const { rig, car: walker } = beside([], { reach: undefined, leash: true, chaseScale: .36, chaseLift: .75, velocity: { x: 0, z: 0 } }), sight = new CameraSight();
  const parked = { ground: 0, bodies: [{ x: 0, z: 1.8, y: 0, heading: Math.PI / 2, halfWidth: .8, halfLength: 1.7, height: 1.7 }] };
  rig.sight = (from, to, hard) => sight.open(from, to, hard); rig.sight.holds = (point, cars) => sight.holds(point, cars);
  rig.sight.near = (point, reach) => sight.gather([], point.x - reach, point.x + reach, point.z - reach, point.z + reach, 0, parked);
  for (let i = 0; i < 90; i++) rig.update(walker, i ? 1 / 60 : 0);
  assert.ok(rig.crane > .5 && rig.crane < 1.5 && rig.reachDistance > 4.5);
  const seen = walker.position.clone().setY(1).project(rig.camera); assert.ok(seen.y > -.5, `at ${seen.y.toFixed(2)}`);
  assert.equal(sight.holds({ x: 0, y: 1, z: 1.8 }), true); assert.equal(sight.holds({ x: 0, y: 1, z: 1.8 }, false), false);
});

test('recentering on foot ends behind them as they faced, whatever key is held', () => {
  for (const key of [Math.PI / 2, Math.PI, -2]) {
    const rig = new ThirdPersonCamera(), walker = new THREE.Object3D(), velocity = { x: 0, z: 0 }; walker.rotation.y = -1;
    Object.assign(walker.userData, { leash: true, chaseScale: .36, chaseLift: .75, velocity }); rig.update(walker, 0); rig.look(1.2, .3); rig.update(walker, 1 / 60);
    rig.recenter(walker); let turned = 0;
    for (let i = 0; i < 90; i++) { const h = rig.heading; walker.rotation.y = -(h + key); rig.update(walker, 1 / 60); turned += Math.abs(rig.heading - h); }
    assert.equal(rig.gaze.centering, false); assert.ok(turned < 1.4, `turned ${turned.toFixed(2)} rad for 1.2`);
  }
});

test('a view swung quickly round into a wall comes in ahead of it, not in one step', () => {
  const { rig, car, out } = beside(wall(0)); car.position.set(-4, 0, 0); rig.update(car, 0);
  let last = out(), most = 0;
  for (let i = 0; i < 90; i++) { rig.look(-Math.PI / 90, 0); rig.update(car, 1 / 60); most = Math.max(most, last - out()); last = out(); assert.ok(rig.camera.position.x < -.15); }
  assert.ok(last < 9 && most < 1.2, `${last.toFixed(1)} m out, at most ${most.toFixed(2)} m in a frame`);
});

test('with their back to a wall, someone on foot has the camera look past their head at the same angle', () => {
  const { rig, car: walker, out } = beside(wall(0), { reach: undefined, leash: true, chaseScale: .36, chaseLift: .75, velocity: { x: 0, z: 0 } });
  walker.rotation.y = Math.PI / 2; walker.position.set(-8, 0, 0); rig.update(walker, 0); const aim = viewUp(rig);
  for (let i = 0; i < 180; i++) { walker.position.x = Math.min(-.35, walker.position.x + .06); rig.update(walker, 1 / 60); assert.ok(Math.abs(viewUp(rig) - aim) < 1e-6); assert.ok(rig.camera.position.x < -.02, 'never in the wall'); }
  assert.ok(out() < .8 && rig.camera.userData.inside, 'too near to draw them');
  assert.ok(rig.camera.position.y > 1.55);
});
