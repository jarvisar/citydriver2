import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PlayerFog, fitFogDistance } from '../src/player-fog.js';
import { ThirdPersonCamera } from '../src/third-person-camera.js';
import { WEATHER_PRESETS } from '../src/world/city-weather.js';
import { VIEW_DISTANCES } from '../src/graphics.js';

test('a haze shows the color it was made with before its first update', () => {
  const fog = new PlayerFog('#c2e2db'), made = new THREE.Color('#c2e2db').getRGB({}, THREE.SRGBColorSpace);
  for (const key of ['horizon', 'zenith']) assert.ok(fog.shown[key].distanceTo(new THREE.Vector3(made.r, made.g, made.b)) < 1e-6, key);
  assert.deepEqual(fog.shown.glow.toArray(), [0, 0, 0]);
});

test('haze thickens with distance in every weather and closes at the view distance, never as a wall', () => {
  const fog = new PlayerFog('white');
  for (const weather of Object.values(WEATHER_PRESETS)) for (const limit of VIEW_DISTANCES.slice(1)) {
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
  fog.setHaze(WEATHER_PRESETS.clear.visibility, VIEW_DISTANCES.at(-1)); fog.update();
  assert.ok(fog.haze(3200) > .4 && fog.haze(3200) < .75);
  // and bad weather closes in
  for (const id of ['rain', 'storm', 'snow']) { fog.setHaze(WEATHER_PRESETS[id].visibility, VIEW_DISTANCES.at(-1)); assert.ok(fog.reach < 3200, id); }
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
