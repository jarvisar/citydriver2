import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { Precipitation } from '../src/world/precipitation.js';
import { CityWeather, WEATHERS, stillState } from '../src/world/city-weather.js';
import { PlayerFog } from '../src/player-fog.js';
import { whiteUnder } from '../src/surface/air-light.js';

const SPAN = 216, TALL = 72, mod = (value, span) => value - Math.floor(value / span) * span;
const near = (a, b, span, slack = 1e-6) => { const d = mod(a - b, span); return Math.min(d, span - d) < slack; };
const renderer = { getCurrentViewport: out => out.set(0, 0, 1280, 720) };
const fog = new PlayerFog('#ffffff');
// A car standing somewhere, as the player is to the weather
function standing({ x = 0, y = 24, z = 0, speed = 0, length = 4, width = 1.7, ...rest } = {}) {
  return { speed, spec: { length, width }, car: { position: new THREE.Vector3(x, y, z), quaternion: new THREE.Quaternion(), userData: {}, visible: true }, ...rest };
}
function lens(x = 0, y = 28, z = 8) { const camera = new THREE.PerspectiveCamera(50, 16 / 9, .5, 500); camera.position.set(x, y, z); camera.updateMatrixWorld(); return camera; }
const draw = (precipitation, camera) => { for (const mesh of precipitation.group.children) if (mesh.visible) { mesh.onBeforeRender(renderer, { fog }, camera); mesh.onAfterRender(); } };
const state = (weather, extra = {}) => ({ ...stillState(weather, 13), ...extra });
const by = (precipitation, name) => precipitation.group.children.find(mesh => mesh.name === name);
function make(options) { const scene = new THREE.Scene(), precipitation = new Precipitation(scene, options); return { scene, precipitation }; }

test('every part is drawn once whatever the weather, and after that only while it is in play', () => {
  const { precipitation } = make(), car = standing();
  precipitation.update(state('clear'), .016, car);
  assert.ok(precipitation.group.children.length >= 4 && precipitation.group.children.every(mesh => mesh.visible && mesh.geometry.instanceCount === 1), 'behind the loading screen');
  draw(precipitation, lens());
  precipitation.update(state('clear'), .016, car);
  assert.ok(precipitation.group.children.every(mesh => !mesh.visible));
  const shown = weather => { precipitation.update(state(weather), .016, car); return precipitation.group.children.filter(mesh => mesh.visible).map(mesh => mesh.name).sort(); };
  assert.deepEqual(shown('rain'), ['falling-rain', 'rain-splashes']); assert.deepEqual(shown('snow'), ['falling-snow']); assert.deepEqual(shown('overcast'), []);
  // None of it is a caster for the soft shading, or hidden with its own place
  for (const mesh of precipitation.group.children) assert.ok(mesh.userData.ambientOcclusion === false && !mesh.frustumCulled && !mesh.material.depthWrite && !mesh.castShadow);
});

test('how hard it rains is how many drops are drawn, by the graphics level, and fewer for reduced motion', () => {
  const { precipitation } = make(), car = standing(), rain = by(precipitation, 'falling-rain'), count = weather => { precipitation.update(state(weather), .016, car); return rain.geometry.instanceCount; };
  draw(precipitation, lens());
  const [showers, steady, storm] = ['showers', 'rain', 'storm'].map(count);
  assert.ok(showers < steady && steady < storm);
  const levels = ['high', 'balanced', 'smooth', 'basic'].map(id => { precipitation.setDetail(id); return count('storm'); });
  assert.ok(levels.every((n, i) => !i || n < levels[i - 1])); assert.ok(levels[0] <= 5000 && levels[2] < levels[0] * .5);
  assert.ok(levels[0] <= rain.geometry.attributes.seed.count);
  precipitation.setDetail('unknown'); assert.equal(count('storm'), levels[0]);
  const calm = make({ reducedMotion: true }).precipitation;
  calm.update(state('storm'), .016, car); assert.equal(by(calm, 'falling-rain').geometry.instanceCount, levels[0] / 2);
  const { gust } = calm; calm.update(state('storm', { clock: 4 }), .016, car); assert.equal(calm.gust, gust);
  // It comes on a drop at a time
  let last = 0;
  for (let amount = 0; amount <= .7; amount += .01) { precipitation.update({ ...state('rain'), rain: amount }, .016, car); const n = rain.visible ? rain.geometry.instanceCount : 0; assert.ok(n >= last && n - last < 420, `${amount}`); last = n; }
});

test('drops keep their place in the world while the lens moves and turns, and when the world is rebased', () => {
  for (const weather of ['rain', 'snow']) {
    const { precipitation } = make(), car = standing(), mesh = by(precipitation, `falling-${weather}`), carried = mesh.material.uniforms.carried.value;
    precipitation.update(state(weather, { clock: 7 }), .016, car, 0);
    const camera = lens(3, 28, 8);
    mesh.onBeforeRender(renderer, { fog }, camera);
    // (a drop is at its seed + carried + the lens, repeating each SPAN or TALL)
    const world = carried.map(c => [c.x + camera.position.x, c.y + camera.position.y, c.z + camera.position.z]);
    const same = (camera, origin, label) => { mesh.onBeforeRender(renderer, { fog }, camera); carried.forEach((c, i) => assert.ok(near(c.x + camera.position.x, world[i][0], SPAN) && near(c.y + camera.position.y, world[i][1], TALL) && near(c.z + camera.position.z - origin, world[i][2], SPAN), label)); };
    same(lens(41.7, 30, -160), 0, 'driven on');
    const turned = lens(3, 28, 8); turned.rotation.set(-.3, 2, 0); turned.updateMatrixWorld(); same(turned, 0, 'turned');
    precipitation.update(state(weather, { clock: 7 }), 0, car, 128); same(lens(3, 28, 136), 128, 'rebased');
  }
});

test('a change of wind does not move what has already fallen, and paused nothing moves', () => {
  const { precipitation } = make(), car = standing(), x = () => precipitation.blown.rain[0];
  for (let i = 0; i < 60; i++) precipitation.update(state('rain', { clock: 1000 + i / 60 }), 1 / 60, car);
  const before = x(), fallen = precipitation.fallen.rain[0];
  precipitation.update(state('rain', { clock: 1001, wind: 1 }), 1 / 60, car);
  assert.ok(x() - before > 0 && x() - before < .2); assert.ok(precipitation.fallen.rain[0] - fallen < .25);
  const still = [x(), ...precipitation.fallen.rain];
  precipitation.update(state('rain', { clock: 1001, wind: .2 }), 0, car); assert.deepEqual([x(), ...precipitation.fallen.rain], still);
  // The rain leans with the wind, 35 degrees at the most, and snow 65
  for (const [name, most] of [['rain', 36], ['snow', 66]]) for (let t = 0; t < 60; t += .5) {
    precipitation.update(state(name, { clock: t, wind: 1 }), 1 / 60, car);
    const wind = Math.hypot(...precipitation.wind[name]), slow = { rain: 10, snow: 1.1 }[name], quick = { rain: 14, snow: 2.1 }[name];
    assert.ok(Math.atan2(wind, quick) * 180 / Math.PI < most && Math.atan2(wind, slow) * 180 / Math.PI < most + 14, `${name} ${t}`);
  }
});

test('a streak is drawn by the car\'s speed and not by the lens, and a teleport is no speed', () => {
  const { precipitation } = make(), car = standing(), rain = by(precipitation, 'falling-rain'), motion = rain.material.uniforms.motion.value;
  const drive = (speed, frames) => { for (let i = 0; i < frames; i++) { car.car.position.z -= speed / 60; precipitation.update(state('rain'), 1 / 60, car); } };
  drive(0, 30);
  const fall = motion[0].y; assert.ok(fall < 0 && Math.abs(motion[0].z) < .06);
  draw(precipitation, lens(0, 28, 500)); const before = motion[0].clone(); draw(precipitation, lens(90, 28, -500)); assert.deepEqual(motion[0], before);
  drive(40, 40);
  assert.ok(motion[0].z > .5 && motion[0].z < .75, `${motion[0].z}`); assert.equal(motion[0].y, fall);
  car.car.position.x += 900; const held = precipitation.speed.x; precipitation.update(state('rain'), 1 / 60, car); assert.equal(precipitation.speed.x, held);
});

test('after dark some drops fall under the lamps ahead, each lamp kept in its slot', () => {
  const { precipitation } = make(), car = standing(), lamps = Array.from({ length: 24 }, (_, i) => ({ x: i % 2 ? 7 : -7, y: 31.4, z: -i * 9 }));
  car.scenery = new Map([['a', { features: { lamps } }], ['b', { features: {} }]]);
  const night = state('rain', { lamps: 1 }); draw(precipitation, lens());
  precipitation.update(state('rain', { lamps: 0 }), .016, car); assert.ok(precipitation.spots.every(spot => spot.w === 0)); assert.equal(precipitation.clear.z, 0);
  precipitation.update(night, .016, car);
  const lit = () => precipitation.spots.filter(spot => spot.w > 0);
  assert.ok(lit().length >= 5); assert.ok(lit().some(spot => spot.w === 1)); assert.ok(precipitation.clear.z > .5);
  // Driving on, a lamp goes and another comes only while no rain is under it
  for (let z = 0; z > -150; z -= .6) {
    const was = precipitation.spots.map(spot => spot.clone());
    car.car.position.z = z; draw(precipitation, lens(0, 28, z + 8)); precipitation.update(night, .016, car);
    precipitation.spots.forEach((spot, i) => { if (spot.w && was[i].w && (spot.x !== was[i].x || spot.z !== was[i].z)) assert.ok(was[i].w < .02 && spot.w < .1, `${z}`); assert.ok(Math.abs(spot.w - was[i].w) < .1, `${z}: ${was[i].w} to ${spot.w}`); });
  }
  car.scenery = undefined; precipitation.update(night, .016, car); assert.equal(lit().length, 0);
});

test('splashes know the ground they fall on, looked up a few places at a time', () => {
  const { precipitation } = make();
  let asked = 0;
  const car = standing({ route: { height: (s, u) => { asked++; return u > 10 ? 17.8 : 24; } } }), data = precipitation.heights.image.data;
  draw(precipitation, lens());
  for (let i = 0; i < 12; i++) { const was = asked; precipitation.update(state('rain'), .016, car); assert.ok(asked - was <= 40); }
  assert.equal(asked, 400); assert.ok(data.every(height => height > 0));
  // (the world's place of each cell: see splashVertex)
  const at = (x, z) => data[mod(Math.floor(z / 2), 20) * 20 + mod(Math.floor(x / 2), 20)];
  assert.equal(at(1, -5), 24); assert.ok(Math.abs(at(15, -5) - 17.8) < 1e-5);
  precipitation.update(state('rain'), .016, car); assert.equal(asked, 400);
  // None from high up
  draw(precipitation, lens(0, 90, 0)); precipitation.update(state('rain'), .016, car); assert.equal(by(precipitation, 'rain-splashes').visible, false);
});

test('a car throws up spray at speed on a wet street, powder in lying snow, and nothing when it is dry', () => {
  const run = (weather, speed, { frames = 60, extra = {}, traffic } = {}) => {
    const { precipitation } = make(), car = standing({ speed, traffic, ...extra }); draw(precipitation, lens());
    for (let i = 0; i < frames; i++) { car.car.position.z -= speed / 60; precipitation.update(state(weather), 1 / 60, car); }
    const { rows, mesh } = precipitation.spray, puffs = [];
    for (let i = 0; i < rows.count; i++) { const o = i * 12, a = rows.array; if (a[o + 7] > 0) puffs.push({ x: a[o], y: a[o + 1], z: a[o + 2], at: a[o + 3], thick: a[o + 7], snow: a[o + 10] }); }
    return { precipitation, car, mesh, puffs };
  };
  assert.equal(run('clear', 30).puffs.length, 0); assert.equal(run('rain', 3).puffs.length, 0);
  const wet = run('rain', 25), slow = run('rain', 12);
  assert.ok(wet.mesh.visible && wet.puffs.length > 40 && wet.puffs.every(puff => !puff.snow)); assert.ok(Math.max(...wet.puffs.map(p => p.thick)) > Math.max(...slow.puffs.map(p => p.thick)) * 2);
  assert.ok(run('snow', 25).puffs.every(puff => puff.snow === 1));
  // Behind the car, across its width, and evenly along the way it has come whatever the frame rate
  const spread = wet.puffs.map(p => p.z).sort((a, b) => a - b), gaps = spread.slice(1).map((z, i) => z - spread[i]);
  assert.ok(wet.puffs.every(p => Math.abs(p.x) < 1 && p.z > wet.car.car.position.z)); assert.ok(Math.max(...gaps) < .5 && Math.min(...gaps) > .2);
  // None from a car in the air, a pilot or someone on foot
  for (const extra of [{ aloft: true }, { pilot: {} }, { walker: {} }]) assert.equal(run('rain', 25, { extra }).puffs.length, 0);
  // Once it stops, the plume is gone and so is the draw
  for (let i = 0; i < 60; i++) wet.precipitation.update(state('rain'), 1 / 60, wet.car);
  assert.equal(wet.mesh.visible, false);
  // The traffic near the player has its own
  const other = standing({ x: 5, z: -10, speed: 14 }), far = standing({ x: 5, z: -400, speed: 14 }), traffic = { enabled: true, vehicles: [other, far] }, { precipitation } = make(), car = standing({ traffic });
  for (let i = 0; i < 60; i++) { other.car.position.z -= 14 / 60; far.car.position.z -= 14 / 60; precipitation.update(state('rain'), 1 / 60, car); }
  assert.ok(precipitation.spray.next > 8 && precipitation.spray.next < 20);
});

test('a dry gust carries a few leaves, and reduced motion has none', () => {
  const most = (weather, options, car = standing()) => { const { precipitation } = make(options), snow = by(precipitation, 'falling-snow'); draw(precipitation, lens()); let top = 0, on = 0; for (let t = 0; t < 120; t += .1) { precipitation.update(state(weather, { clock: t }), .1, car); if (snow.visible) { on++; top = Math.max(top, snow.geometry.instanceCount); assert.equal(snow.material.uniforms.leafy.value, 1); } } return [top, on / 1200]; };
  const [top, share] = most('cloudy');
  assert.ok(WEATHERS.cloudy.wind >= .5 && top > 20 && top <= 44 && share > .05 && share < .4, `${top} ${share}`);
  assert.equal(most('clear')[0], 0); assert.equal(most('cloudy', { reducedMotion: true })[0], 0); assert.equal(most('cloudy', {}, standing({ y: 90 }))[0], 0);
  const { precipitation } = make(); precipitation.update(state('snow'), .1, standing()); assert.equal(by(precipitation, 'falling-snow').material.uniforms.leafy.value, 0);
});

test('nothing falls near the lens, and under a bridge\'s deck the shelter reaches further', () => {
  const { precipitation } = make(), car = standing();
  precipitation.update(state('rain'), 1, car); assert.ok(precipitation.clear.x >= 1 && precipitation.clear.y < 4);
  car.car.userData.lid = 22.6; for (let i = 0; i < 60; i++) precipitation.update(state('rain'), 1 / 60, car);
  assert.ok(precipitation.clear.x > 10);
  car.car.userData.lid = null; for (let i = 0; i < 90; i++) precipitation.update(state('rain'), 1 / 60, car); assert.ok(precipitation.clear.x < 1.5);
});

test('a flake takes the light lying snow has at any hour', () => {
  // (measured from a roof under snow at each hour, as the display shows it)
  for (const [hour, r, g, b] of [[8.5, .564, .606, .639], [13, .627, .663, .695], [18.4, .488, .527, .579], [22, .274, .327, .465]]) {
    const white = whiteUnder(stillState('snow', hour), new THREE.Vector3());
    for (const [a, c] of [[white.x, r], [white.y, g], [white.z, b]]) assert.ok(Math.abs(a - c) < .06, `${hour}: ${a.toFixed(3)} for ${c}`);
  }
});

test('the weather drives it and lets go of all of it', () => {
  const scene = new THREE.Scene(), weather = new CityWeather(scene, { mode: 'rain' }), { precipitation } = weather, car = { ...standing({ x: 500, y: 39, z: -108 }), u: 500, s: 3180 };
  weather.update(10, car, 3072);
  assert.equal(by(precipitation, 'falling-rain').visible, true); assert.deepEqual(precipitation.player.toArray(), [500, 39, -108]);
  weather.update(10.1, undefined, 3072); assert.ok(Number.isFinite(precipitation.player.z));
  let disposed = 0;
  for (const mesh of precipitation.group.children) for (const part of [mesh.geometry, mesh.material]) part.addEventListener('dispose', () => disposed++);
  precipitation.heights.addEventListener('dispose', () => disposed++);
  weather.dispose();
  assert.equal(disposed, precipitation.group.children.length * 2 + 1); assert.equal(scene.children.length, 0);
});

test('an overhead view has fewer flakes in a smaller piece of the city, and never more than its share', () => {
  const { precipitation } = make(), car = standing(), snow = by(precipitation, 'falling-snow');
  const above = tall => { const camera = new THREE.OrthographicCamera(-tall * 8 / 9, tall * 8 / 9, tall / 2, -tall / 2, 1, 900); camera.position.set(0, 300, 200); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); return camera; };
  const drawn = camera => { precipitation.update(state('snow'), .016, car); draw(precipitation, camera); return snow.material.uniforms.screen.value.z; };
  const street = drawn(lens()), usual = drawn(above(165)), close = drawn(above(58)), far = drawn(above(222));
  assert.ok(Math.abs(usual / street - 1) < .05 && far <= street); assert.ok(close / street > .25 && close / street < .45, `${close} of ${street}`);
});
