import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CameraTransition } from '../src/camera-transition.js';
import { Gaze } from '../src/camera-gaze.js';
import { ThirdPersonCamera } from '../src/third-person-camera.js';
import { FirstPersonCamera } from '../src/first-person-camera.js';

const forward = camera => camera.getWorldDirection(new THREE.Vector3());

test('the chase seat and the driver\'s eyes share where the player looks, and on foot the way they face', () => {
  for (const walking of [false, true]) for (const heading of [-2.9, 0, 2.9]) {
    const car = new THREE.Object3D(), gaze = new Gaze(), chase = new ThirdPersonCamera(gaze), first = new FirstPersonCamera(gaze);
    car.rotation.y = heading; car.userData.leash = walking;
    const way = rig => { const d = forward(rig.camera); return Math.atan2(d.x, -d.z); }, near = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 1e-9;
    gaze.owner = chase; chase.update(car, 0); chase.look(.7, .2); chase.update(car, 0);
    const looked = way(chase), tilt = gaze.pitch;
    gaze.owner = first; first.snap(chase.heading); first.update(car, 0);
    assert.ok(near(way(first), looked), 'into first person'); assert.equal(gaze.pitch, tilt);
    first.look(-.3, 0); first.update(car, 1 / 60);
    gaze.owner = chase; chase.snap(first.heading); chase.update(car, 0); assert.ok(near(way(chase), looked - .3), 'and back out');
    // Both drawn in a glide, only the seat gone to moves on
    chase.look(.2, 0); chase.update(car, 1 / 60); first.update(car, 1 / 60); chase.update(car, 1 / 60); assert.ok(near(way(chase), looked - .1));
  }
});

test('getting out into another seat keeps the view turned as far as it was, looking behind included', () => {
  const near = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 1e-9, way = rig => { const d = forward(rig.camera); return Math.atan2(d.x, -d.z); };
  for (const swap of [false, true]) {
    const gaze = new Gaze(), chase = new ThirdPersonCamera(gaze), first = new FirstPersonCamera(gaze), [from, to] = swap ? [first, chase] : [chase, first];
    const car = new THREE.Object3D(), walker = new THREE.Object3D(); walker.userData.leash = true; car.rotation.y = -.4;
    gaze.owner = from; from.update(car, 0); from.look(1, 0); from.update(car, 1 / 60); const looked = way(from);
    // (as rendering.setView hands over: the heading alone, the gaze being shared)
    gaze.owner = to; to.snap(from.heading); to.update(walker, 0); assert.ok(near(way(to), looked), `${way(to)} for ${looked}`);
    gaze.lookBehind(true, false); to.update(walker, 1 / 60); gaze.owner = from; from.snap(to.heading); from.update(walker, 0);
    assert.ok(near(way(from), looked + Math.PI), 'still behind'); gaze.lookBehind(false, false); from.update(walker, 1 / 60); assert.ok(near(way(from), looked));
  }
});

test('zoom glide starts at the drawn lens and settles at the destination at different frame rates', () => {
  for (const fps of [30, 60, 120]) {
    const car = new THREE.Object3D(), source = new THREE.PerspectiveCamera(45, 16 / 9, .4, 1200);
    const target = new THREE.PerspectiveCamera(70, 16 / 9, .1, 1200), glide = new CameraTransition();
    source.position.set(0, 4, 7); source.lookAt(0, 2, -4);
    target.position.set(-.5, 1.7, -1); target.rotation.y = .6; target.updateMatrixWorld();
    glide.start(source, car); glide.update(target, car, 0);
    assert.ok(glide.camera.position.distanceTo(source.position) < 1e-9);
    assert.ok(glide.camera.quaternion.angleTo(source.quaternion) < 1e-7);
    let distance = source.position.distanceTo(target.position);
    for (let frame = 0; frame < fps; frame++) {
      glide.update(target, car, 1 / fps);
      const next = glide.camera.position.distanceTo(target.position);
      assert.ok(next <= distance + 1e-9, 'the glide approaches without overshoot');
      assert.ok(glide.camera.fov >= source.fov && glide.camera.fov <= target.fov);
      assert.equal(glide.camera.near, .1, 'keep the close clipping plane throughout the glide');
      distance = next;
    }
    assert.equal(glide.active, false);
    assert.ok(distance < 1e-9);
    assert.ok(glide.camera.quaternion.angleTo(target.quaternion) < 1e-7);
    assert.equal(glide.camera.fov, target.fov);
  }
});

test('gliding into or out of a body that is drawn, the near plane keeps its corners clear of it', () => {
  const body = new THREE.Group(), shell = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.5, 4.2));
  shell.position.y = .75; body.add(shell);
  const chase = new THREE.PerspectiveCamera(50, 16 / 9, .5, 1200), eyes = new THREE.PerspectiveCamera(70, 16 / 9, .5, 1200);
  chase.position.set(0, 4, 12); chase.lookAt(0, 2, -4); eyes.position.set(0, 1.3, -.6); eyes.updateMatrixWorld();
  let outside = 0;
  for (const [from, to] of [[chase, eyes], [eyes, chase]]) {
    const glide = new CameraTransition(); glide.start(from, body);
    for (let frame = 0; frame < 30; frame++) {
      glide.update(to, body, frame ? 1 / 60 : 0);
      const camera = glide.camera, bounds = new THREE.Box3().setFromObject(body), slope = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      // (the body is hidden once the lens is all but inside it: see draw in rendering.js)
      if (bounds.clone().expandByScalar(.2).containsPoint(camera.position)) continue;
      outside++;
      assert.ok(camera.near <= .1 + 1e-9 || camera.near * Math.hypot(1, slope, slope * camera.aspect) <= bounds.distanceToPoint(camera.position) + 1e-9);
    }
  }
  assert.ok(outside > 20);
  const glide = new CameraTransition(); glide.start(chase, body); glide.update(eyes, body, 0);
  assert.equal(glide.camera.near, .5, 'clear of it, the wider plane');
  // A wall can pull the lens in toward the body after the glide has placed it: fitted again, its corners still clear
  const lens = glide.camera, bounds = new THREE.Box3().setFromObject(body), slope = Math.tan(THREE.MathUtils.degToRad(lens.fov) / 2);
  lens.position.set(0, 1.8, 2.5); glide.fit();
  assert.ok(lens.near < .5 && lens.near >= .1);
  assert.ok(lens.near * Math.hypot(1, slope, slope * lens.aspect) <= bounds.distanceToPoint(lens.position) + 1e-9);
  const projected = lens.projectionMatrix.clone(); lens.updateProjectionMatrix();
  assert.deepEqual(lens.projectionMatrix.elements, projected.elements, 'and its projection with it');
});

test('reversing a glide starts from the current lens and follows movement and world rebasing', () => {
  const car = new THREE.Object3D(), source = new THREE.PerspectiveCamera(45), target = new THREE.PerspectiveCamera(70);
  source.position.set(0, 4, 7); target.position.set(0, 1.7, -1);
  const glide = new CameraTransition(); glide.start(source, car); glide.update(target, car, .1);
  const position = glide.camera.position.clone(), rotation = glide.camera.quaternion.clone(), fov = glide.camera.fov;
  glide.start(glide.camera, car); glide.update(source, car, 0);
  assert.ok(glide.camera.position.distanceTo(position) < 1e-9);
  assert.ok(glide.camera.quaternion.angleTo(rotation) < 1e-7);
  assert.equal(glide.camera.fov, fov);
  const moved = new THREE.Vector3(3, 2, 20000);
  car.position.add(moved); source.position.add(moved);
  glide.update(source, car, 0);
  assert.ok(glide.camera.position.distanceTo(position.add(moved)) < 1e-9, 'a rebase adds no extra travel');
  // Getting out in the middle of it, the glide goes on from where it was. A teleport ends it.
  const stood = glide.camera.position.clone(), walker = new THREE.Object3D(); walker.position.copy(car.position).x += 1.5;
  glide.update(source, walker, 0);
  assert.ok(glide.active && glide.camera.position.distanceTo(stood) < 1e-6);
  glide.update(source, new THREE.Object3D(), .1);
  assert.equal(glide.active, false);
});
