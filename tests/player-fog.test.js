import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PlayerFog, fitFogDistance, hazeUniforms } from '../src/player-fog.js';
import { ThirdPersonCamera } from '../src/third-person-camera.js';
import { WEATHERS } from '../src/world/city-weather.js';
import { VIEW_DISTANCES } from '../src/graphics.js';

test('a haze shows the color it was made with before its first update', () => {
  const fog = new PlayerFog('#c2e2db'), made = new THREE.Color('#c2e2db').getRGB({}, THREE.SRGBColorSpace);
  for (const key of ['horizon', 'away', 'zenith']) assert.ok(fog.shown[key].distanceTo(new THREE.Vector3(made.r, made.g, made.b)) < 1e-6, key);
  assert.deepEqual(fog.shown.glow.toArray(), [0, 0, 0]);
});

test('haze thickens with distance in every weather and closes at the view distance, never as a wall', () => {
  const fog = new PlayerFog('white');
  for (const weather of Object.values(WEATHERS)) for (const limit of VIEW_DISTANCES.slice(1)) {
    fog.setHaze(weather.visibility, limit); fog.update();
    assert.ok(fog.reach <= limit && fog.reach >= Math.min(limit, weather.visibility));
    assert.equal(fog.haze(20), 0, 'the street round the player is clear');
    let previous = 0;
    for (let d = 0; d <= fog.reach; d += fog.reach / 64) {
      const haze = fog.haze(d);
      assert.ok(haze >= previous - 1e-9 && haze <= 1, 'haze only thickens with distance');
      // (no step anywhere: a wall of fog is a jump in a few meters)
      assert.ok(haze - previous < .12, `${weather.label} at ${Math.round(d)} m of ${limit}`);
      previous = haze;
    }
    assert.ok(Math.abs(fog.haze(fog.reach) - 1) < 1e-9, 'nothing shows at the limit');
    assert.ok(fog.haze(fog.reach * .7) > .5, 'the limit is hazed over before it closes');
    assert.ok(fog.haze(fog.reach * .25) < .75, 'and the near city is not');
  }
  // A clear day shows the far side of the island, about half hazed
  fog.setHaze(WEATHERS.clear.visibility, VIEW_DISTANCES.at(-1)); fog.update();
  assert.ok(fog.haze(3200) > .4 && fog.haze(3200) < .75);
  // and bad weather closes in
  for (const id of ['rain', 'storm', 'snow']) { fog.setHaze(WEATHERS[id].visibility, VIEW_DISTANCES.at(-1)); assert.ok(fog.reach < 3200, id); }
});

test('haze thins with height, and the overhead views have none', () => {
  const fog = new PlayerFog('white');
  fog.setHaze(9500, 6000); fog.update();
  assert.ok(fog.haze(2000, 100) < fog.haze(2000, 0) && fog.haze(2000, -5) > fog.haze(2000, 0));
  const ground = fog.haze(2000);
  fog.origin.y = 110; fog.update();
  assert.ok(fog.haze(2000) < ground, 'from the air the same distance is clearer');
  // (soft shading fades over the fog's near and far: near the player in the haze, nowhere in the overhead views)
  assert.ok(fog.near < fog.far && fog.far < 1000);
  fog.clear(3e4);
  assert.ok(fog.near >= 3e4 && fog.far > fog.near);
  assert.equal(fog.haze(5000), 0);
  fog.setHaze(9500, 6000);
  assert.ok(fog.near < fog.far && fog.far < 1000);
  fog.clear(3e4);
  assert.equal(fog.intersectsSphere({ center: fog.origin.clone().setX(9000), radius: 1 }), true);
});

test('mist lies on the ground: thick down a street, thin at a tower\'s top, and clear beside the player', () => {
  const fog = new PlayerFog('white');
  fog.origin.set(0, 26, 0); fog.setHaze(9500, 6000, 0); fog.update();
  const clear = fog.haze(420);
  fog.setHaze(9500, 6000, 1); fog.update();
  assert.equal(fog.haze(20), 0); assert.ok(fog.haze(420) > .9 && clear < .2);
  assert.ok(fog.haze(420, 100) < fog.haze(420, 0) - .35, 'towers stand out of it');
  let last = 0;
  for (let d = 0; d < 1500; d += 10) { const haze = fog.haze(d); assert.ok(haze >= last - 1e-9 && haze - last < .1); last = haze; }
  // From the air most of it is under the player
  fog.origin.y = 130; fog.update(); assert.ok(fog.haze(420, 0) < .3);
  fog.setHaze(9500, 6000); fog.update(); assert.equal(fog.mist.x, 0);
});

test('the haze\'s sky is warm toward the sun, another color away from it, and never burns out', () => {
  const fog = new PlayerFog('#f4a566'), way = (x, y, z) => fog.sky(new THREE.Vector3(x, y, z).normalize());
  fog.away.set('#a797b6'); fog.zenith.set('#5876a8'); fog.glow.set('#7a3a10'); fog.sun.set(-1, .02, 0).normalize(); fog.update();
  const toward = way(-1, 0, 0), away = way(1, 0, 0), up = way(0, 1, 0);
  assert.ok(toward.x > away.x + .2 && toward.z < away.z); assert.ok(away.distanceTo(fog.shown.away) < 1e-6); assert.ok(up.distanceTo(fog.shown.zenith) < .05);
  for (const color of [toward, away, up]) for (const channel of color) assert.ok(channel >= 0 && channel <= 1);
});

test('the far plane contains every visible point through zoom, orbit, flight and wall pull-ins', () => {
  const fog = new PlayerFog('white'), point = new THREE.Vector3(), direction = new THREE.Vector3();
  for (const altitude of [0, 120]) for (const scale of [.36, 1, 1.2]) for (const aspect of [.4, 16 / 9, 4]) {
    const car = new THREE.Object3D(), rig = new ThirdPersonCamera();
    car.position.set(347, altitude, -900); car.userData.chaseScale = scale;
    fog.origin.copy(car.position); rig.resize(aspect);
    for (const zoom of [.45, 1, 3, 6]) for (const yaw of [0, 1.8, -2.8]) for (const tilt of [-.2, .4, 1]) {
      rig.zoomTarget = zoom; rig.snap(); rig.look(yaw, tilt); rig.update(car, 0);
      for (const wall of [null, () => .08]) {
        rig.sight = wall; rig.update(car, 1 / 60); fitFogDistance(rig.camera, fog);
        // The furthest point on the fog sphere is just beyond its visible interior.
        rig.camera.getWorldDirection(direction);
        point.copy(fog.origin).addScaledVector(direction, fog.reach - .01).applyMatrix4(rig.camera.matrixWorldInverse);
        assert.ok(-point.z < rig.camera.far);
        assert.ok(rig.camera.far < fog.reach + rig.camera.position.distanceTo(fog.origin) + 2.01);
        assert.ok(rig.camera.near < rig.camera.far);
      }
      rig.sight = null;
    }
  }
});

test('XR clipping covers the current tracked head in every direction, independent of the old camera pose', () => {
  const fog = new PlayerFog('white'), camera = new THREE.PerspectiveCamera(), head = new THREE.Vector3(72, 20, -17);
  // (in steps of 50 m, so a headset's depth range is not set again every frame the weather changes)
  const expected = Math.ceil((head.distanceTo(fog.origin) + fog.reach) / 50) * 50 + 1;
  assert.ok(expected >= head.distanceTo(fog.origin) + fog.reach + 1);
  for (const yaw of [0, 1, 3]) {
    camera.position.set(-400, -400, -400); camera.rotation.y = yaw;
    fitFogDistance(camera, fog, head);
    assert.equal(camera.far, expected);
  }
});

test('fog bounds keep straddling geometry and reject only wholly hidden spheres', () => {
  const fog = new PlayerFog('white'), sphere = new THREE.Sphere(new THREE.Vector3(0, 0, -200), 15);
  assert.equal(fog.intersectsSphere(sphere), true);
  sphere.center.z = -230; assert.equal(fog.intersectsSphere(sphere), false);
  fog.origin.z = -30; assert.equal(fog.intersectsSphere(sphere), true);
  const camera = new THREE.OrthographicCamera(); camera.far = 1200;
  fitFogDistance(camera, fog); assert.equal(camera.far, 1200);
});

test('a shader bound to a fog follows it, and is bound once', () => {
  const fog = new PlayerFog('#8090a0'), plain = hazeUniforms(), sky = hazeUniforms(true);
  assert.ok(fog.bind(plain) && fog.bind(sky)); assert.ok(!fog.bind(plain) && !fog.bind(sky));
  fog.origin.set(4, 5, 6); fog.setHaze(2400, 3000, .5); fog.sun.set(1, 0, 0); fog.update();
  assert.equal(plain.hazeOrigin.value.y, 5); assert.equal(plain.hazeRange.value.w, fog.reach); assert.ok(plain.hazeMist.value.x > 0); assert.equal(plain.hazeSun, undefined);
  assert.equal(sky.hazeSun.value.x, 1); assert.deepEqual(sky.hazeHorizon.value, fog.shown.horizon);
  assert.ok(new PlayerFog('#ffffff').bind(plain), 'and to another fog when it is drawn with one');
});
