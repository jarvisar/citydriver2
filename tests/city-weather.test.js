import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CityWeather, sampleCityWeather, weatherLightning, WEATHER_CYCLE, WEATHER_INTERVAL, WEATHER_PRESETS, WEATHER_START, WEATHER_TRANSITION } from '../src/world/city-weather.js';
import { cityAmbience } from '../src/audio/model.js';
import { SkyClouds, DECK_JITTER, HAZE_SKY_WORLD, SKY_DEPTH, SKY_NEAR, SKY_ORDER, SKY_STENCIL, cloudDepth, deckThickness, hash12, lobeGeometry, skyDepth } from '../src/sky-clouds.js';
import { HAZE_SKY, PlayerFog } from '../src/player-fog.js';
import { WATER_LEVEL } from '../src/world/city-route.js';
import { SoundDirector } from '../src/audio/director.js';

test('new cities default to automatic weather, starting in golden hour before cycling', () => {
  const weather = new CityWeather(new THREE.Scene());
  assert.equal(weather.mode, 'auto');
  assert.equal(weather.state.label, 'Golden hour');
  weather.update(WEATHER_INTERVAL);
  assert.equal(weather.state.id, WEATHER_CYCLE[1]);
  weather.update(WEATHER_INTERVAL * (WEATHER_CYCLE.length - 1));
  assert.equal(weather.state.id, 'night');
  weather.update(WEATHER_INTERVAL * WEATHER_CYCLE.length);
  assert.equal(weather.state.id, 'sunset');
  weather.dispose();
});

test('lit rooms glow only as the light fails, and the sky clouds over with the weather', () => {
  const glow = id => sampleCityWeather(0, id).windowGlow, value = (id, key) => sampleCityWeather(0, id)[key];
  assert.equal(glow('clear'), 0);
  assert.equal(glow('night'), 1);
  assert.ok(glow('sunset') > glow('overcast') && glow('storm') > glow('rain') && glow('rain') > glow('clear'));
  for (const id of Object.keys(WEATHER_PRESETS)) {
    for (const key of ['cloudCover', 'cirrus', 'banks', 'deck', 'sunDisc', 'moon']) assert.ok(value(id, key) >= 0 && value(id, key) <= 1, `${id} ${key}`);
    // (the deck is the sky's highest layer bar the streaks, above the cumulus' tops)
    assert.ok(value(id, 'deckHeight') - value(id, 'deckRelief') > 400, `${id} deck height`);
  }
  // Rain, snow and storms close the sky over with the deck, and overcast nearly
  assert.ok(value('rain', 'deck') === 1 && value('storm', 'deck') === 1 && value('snow', 'deck') > .9 && value('overcast', 'deck') > .8);
  for (const id of ['clear', 'sunset', 'night']) assert.equal(value(id, 'deck'), 0, `${id} is open`);
  // (fair weather still has a few cumulus, and the storm's are many)
  assert.ok(value('clear', 'cloudCover') > .3 && value('storm', 'cloudCover') >= value('rain', 'cloudCover'));
  // The sun's disc only shows in an open sky by day, the moon at night
  for (const id of Object.keys(WEATHER_PRESETS)) {
    assert.equal(value(id, 'sunDisc') > 0, id === 'clear' || id === 'sunset', `${id} sun`);
    assert.equal(value(id, 'moon') > 0, id === 'night', `${id} moon`);
  }
});

const blend = (a, b, t) => {
  const from = sampleCityWeather(0, a), to = sampleCityWeather(0, b), state = sampleCityWeather(0, a);
  for (const [key, value] of Object.entries(from)) {
    if (typeof value === 'number') state[key] = value + (to[key] - value) * t;
    else if (value?.isColor) state[key].copy(value).lerp(to[key], t);
  }
  return state;
};

test('the sky takes four draws and under 20k triangles in every weather and every change between them', () => {
  const sky = new SkyClouds(new THREE.Scene()), camera = new THREE.PerspectiveCamera(50, 1.6, .1, 6000);
  const ids = Object.keys(WEATHER_PRESETS);
  let most = 0;
  for (const a of ids) for (const b of ids) for (const t of [0, .25, .5, .75]) {
    const state = blend(a, b, t);
    sky.setWeather(state, state.background, 1);
    sky.follow(camera);
    const { draws, triangles } = sky.cost;
    assert.ok(draws <= 4, `${a} to ${b}: ${draws} draws`);
    assert.ok(triangles <= 20000, `${a} to ${b} at ${t}: ${triangles} triangles`);
    most = Math.max(most, triangles);
  }
  assert.ok(most > 10000, 'a heavy sky has clouds to draw');
  // An open sky draws no deck, and the stars are a draw only at night: the
  // dome draws the sun and the moon
  sky.setWeather(sampleCityWeather(0, 'clear'), new THREE.Color(), 1);
  assert.equal(sky.deck.visible, false); assert.equal(sky.stars.visible, false);
  assert.equal(sky.uniforms.starLight.value.x, 0, 'no stars by day');
  sky.setWeather(sampleCityWeather(0, 'night'), new THREE.Color(), 1);
  assert.equal(sky.stars.visible, true);
  sky.setWeather(sampleCityWeather(0, 'rain'), new THREE.Color(), 1);
  assert.equal(sky.deck.visible, true); assert.equal(sky.stars.visible, false);
});

test('the sun and the moon are the dome\'s, so they leave the view a pixel at a time', () => {
  // (a point is thrown out whole when its middle leaves the view: as sprites
  // 100 to 320 pixels across, half of each vanished at the screen's edge)
  const sky = new SkyClouds(new THREE.Scene()), dome = sky.dome.material, stars = sky.stars.material;
  assert.match(dome.fragmentShader, /float angle = length\(d - hazeSun\);/);
  assert.match(dome.fragmentShader, /vec3 off = d - moonDirection;/);
  // (upright in the world: a sprite turned with the head)
  assert.match(dome.fragmentShader, /cross\(moonDirection, vec3\(0\.0, 1\.0, 0\.0\)\)/);
  for (const name of ['skyLights', 'sunDisc', 'moonDirection', 'hazeSun']) assert.ok(dome.uniforms[name], name);
  assert.doesNotMatch(stars.vertexShader, /skyLights|moonDirection|hazeSun/);
  // Every point left is a star, sized by the view's height: 2 to 4.2 pixels at 720, twice that from 1440
  const star = sky.stars.geometry.attributes.star;
  for (let i = 0; i < star.count; i++) assert.ok(star.getY(i) >= 2 && star.getY(i) <= 4.2);
  assert.match(stars.vertexShader, /star\.y \* clamp\(skyPixels \/ 720\.0, 1\.0, 2\.0\)/);
  // The moon's direction is well off straight up, where its frame would have no way round
  assert.ok(Math.abs(sky.uniforms.moonDirection.value.y) < .9);
});

test('the clouds reach the weather\'s cover at any frame rate', () => {
  // (steps under .002 were turned away, and the easing took each from where
  // the last was kept: at 240 Hz the cover stopped .12 short)
  const background = new THREE.Color();
  for (const hz of [30, 60, 120, 144, 240]) for (const [from, to] of [['clear', 'rain'], ['overcast', 'snow'], ['snow', 'rain'], ['overcast', 'storm'], ['storm', 'clear']]) {
    const sky = new SkyClouds(new THREE.Scene()), target = sampleCityWeather(0, to), dt = 1 / hz, blend = 1 - Math.exp(-dt * 4);
    sky.setWeather(sampleCityWeather(0, from), background, 1);
    for (let frame = 0; frame < hz * 5; frame++) sky.setWeather(target, background, blend, dt);
    for (const [key, name] of [['cover', 'cloudCover'], ['cirrus', 'cirrus'], ['banks', 'banks']]) {
      assert.ok(Math.abs(sky[key] - (target[name] ?? 0)) < 1e-6 + Math.abs((sampleCityWeather(0, from)[name] ?? 0) - (target[name] ?? 0)) * Math.exp(-19), `${from} to ${to} at ${hz} Hz: ${name} ${sky[key]} for ${target[name]}`);
    }
    assert.deepEqual(sky.uniforms.skyCover.value.toArray().slice(0, 3), [sky.cover, sky.cirrus, sky.banks]);
  }
});

test('the overcast deck keeps every face\'s diagonal as its grid moves, and turns no face over', () => {
  const sky = new SkyClouds(new THREE.Scene()), camera = new THREE.PerspectiveCamera(50, 16 / 9, .5, 6000), rain = sampleCityWeather(0, 'rain');
  // A face is split by its place in the grid, so the grid's place in the world keeps one parity
  const cell = 450;
  let moved = 0, last = null;
  for (let step = 0; step < 4000; step++) {
    rain.clock = step * .9;
    camera.position.set(step * 31.7 - 9000, 30, 5000 - step * 17.3); camera.updateMatrixWorld();
    sky.setWeather(rain, new THREE.Color(), 1); sky.follow(camera);
    const { x, y, z, w } = sky.uniforms.deckGrid.value;
    assert.equal((z + w) % 2, 0, `step ${step}: the grid at ${z}, ${w}`);
    // (the eye stays within a cell of its origin)
    assert.ok(x <= cell && x > -cell && y <= 0 && y > -cell, `${x}, ${y}`);
    if (last !== null && last !== `${z},${w}`) moved++;
    last = `${z},${w}`;
  }
  assert.ok(moved > 100, `the grid moved ${moved} times`);
  // No corner moves far enough to turn a face over (under a quarter of a cell each way)
  assert.ok(DECK_JITTER < .5);
  assert.match(sky.deck.material.vertexShader, new RegExp(`jitter \\* ${DECK_JITTER}\\)`));
  const corner = (i, j) => [i + (hash12(i + 17, j + 17) - .5) * DECK_JITTER, j + (hash12(i + 41, j + 41) - .5) * DECK_JITTER];
  const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let least = Infinity;
  for (let i = 0; i < 256; i++) for (let j = 0; j < 256; j++) {
    const quad = [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)];
    for (const [a, b, c] of [[0, 1, 2], [0, 2, 3], [0, 1, 3], [1, 2, 3]]) least = Math.min(least, area(quad[a], quad[b], quad[c]));
  }
  assert.ok(least > 0, `the flattest face keeps ${least.toFixed(3)} of its area`);
  // The bolt is thrown out whole between flashes, before its path is ever set
  assert.match(sky.deck.material.vertexShader, /if \(skyFlash\.w < 0\.03\) \{ gl_Position = vec4\(0\.0, 0\.0, 2\.0, 1\.0\);/);
});

test('the sky draws after the city and never in front of it, and weather never changes its programs', () => {
  const sky = new SkyClouds(new THREE.Scene()), parts = [sky.mesh, sky.deck, sky.dome, sky.stars];
  for (const part of parts) {
    // (after the city's opaque meshes, whose render orders are -2 to 2, before anything transparent)
    assert.ok(part.renderOrder >= SKY_ORDER && SKY_ORDER > 2);
    assert.equal(part.material.transparent, false);
    assert.equal(part.material.depthTest, true);
    assert.equal(part.frustumCulled, false);
    assert.equal(part.userData.ambientOcclusion, false);
  }
  assert.equal(sky.dome.material.depthWrite, false); assert.equal(sky.stars.material.depthWrite, false);
  // Nearer first: the clouds hide the deck, and both hide the dome and the stars
  assert.ok(sky.mesh.renderOrder < sky.deck.renderOrder && sky.deck.renderOrder < sky.dome.renderOrder && sky.dome.renderOrder < sky.stars.renderOrder);
  const versions = parts.map(part => part.material.version);
  for (const id of Object.keys(WEATHER_PRESETS)) sky.setWeather(sampleCityWeather(0, id), new THREE.Color(), 1);
  assert.deepEqual(parts.map(part => part.material.version), versions);
  // Its depths are all at the back of the range, ordered layer by layer
  // (three steps apart: a depth can round a step either way, and the dome draws last)
  assert.ok(SKY_DEPTH.dome + 3 <= SKY_DEPTH.cirrus && SKY_DEPTH.cirrus + 3 <= SKY_DEPTH.banks && SKY_DEPTH.banks + 3 + 3 <= SKY_DEPTH.deck && SKY_DEPTH.deck + 3 <= SKY_DEPTH.cumulus);
  assert.ok(cloudDepth(700) > cloudDepth(3000) && cloudDepth(3000) > cloudDepth(9000) && cloudDepth(1e6) >= SKY_DEPTH.cumulus);
  assert.ok(skyDepth(cloudDepth(0) + SKY_DEPTH.base) > 1 - 2 ** -13 && skyDepth(SKY_DEPTH.dome) < 1);
  // A cloud never draws over a building nearer than 90% of the far plane
  // (whatever is further is hazed nearly to the sky's own color): the
  // tallest tower (120 m) only reaches up to a cloud's base so far off
  const ndc = (distance, near, far) => (far + near) / (far - near) - 2 * far * near / ((far - near) * distance);
  for (const near of [.1, .5]) for (const far of [500, 1000, 2000, 4000, 6000]) for (const eye of [26, 70]) {
    for (let distance = 700; distance <= 10000; distance += 100) {
      const rise = 720 - eye;
      if (rise >= distance) continue;
      const elevation = Math.asin(rise / distance), tower = Math.min(.9 * far, (24 + 120 - eye) / Math.tan(elevation));
      if (tower <= near) continue;
      assert.ok(ndc(tower, near, far) < skyDepth(cloudDepth(distance) + SKY_DEPTH.base), `near ${near}, far ${far}: a cloud ${distance} m off over a tower ${tower.toFixed(0)} m off`);
    }
  }
});

test('where the sky shows the clouds have the depth buffer to themselves, between a mask and a reset', () => {
  const sky = new SkyClouds(new THREE.Scene()), camera = new THREE.PerspectiveCamera(50, 16 / 9, .5, 6000);
  camera.updateMatrixWorld();
  sky.setWeather(sampleCityWeather(0, 'clear'), new THREE.Color(), 1);
  sky.follow(camera);
  // (in this order: the mask, the clouds and the deck, the dome and the stars, the reset)
  const order = [sky.mask, sky.mesh, sky.deck, sky.dome, sky.stars, sky.reset].map(part => part.renderOrder);
  assert.deepEqual(order, [0, 1, 2, 3, 4, 5].map(i => SKY_ORDER + i));
  for (const pass of [sky.mask, sky.reset]) {
    assert.ok(pass.visible && pass.material.colorWrite === false && pass.userData.ambientOcclusion === false && !pass.frustumCulled && !pass.castShadow);
    assert.deepEqual([pass.material.stencilRef, pass.material.stencilWriteMask, pass.material.stencilFuncMask], [SKY_STENCIL, SKY_STENCIL, SKY_STENCIL]);
  }
  // The mask marks whatever is still clear of the city and writes no depth; the reset clears the depth and the mark where it was made
  const { mask, reset } = sky;
  assert.ok(mask.material.depthTest && !mask.material.depthWrite && mask.material.depthFunc === THREE.LessEqualDepth && mask.material.stencilFunc === THREE.AlwaysStencilFunc && mask.material.stencilZPass === THREE.ReplaceStencilOp);
  assert.ok(reset.material.depthWrite && reset.material.depthFunc === THREE.AlwaysDepth && reset.material.stencilFunc === THREE.EqualStencilFunc && reset.material.stencilZPass === THREE.ZeroStencilOp);
  assert.ok(mask.material.uniforms.passDepth.value < 1 && reset.material.uniforms.passDepth.value === 1);
  assert.equal(mask.material.vertexShader, reset.material.vertexShader, 'one program for both');
  // A render into something with a stencil buffer: the clouds at their own depths, only where marked
  const renderer = (target, stencil) => ({ getRenderTarget: () => target, getContext: () => ({ getContextAttributes: () => ({ stencil }) }) });
  mask.onBeforeRender(renderer(null, true));
  assert.ok(sky.ownDepth && sky.uniforms.skyOwnDepth.value === 1 && sky.passes.drawRange.count === Infinity);
  for (const { material } of [sky.mesh, sky.deck]) {
    assert.ok(material.stencilWrite && material.stencilFunc === THREE.EqualStencilFunc && material.depthWrite && material.depthTest);
    assert.deepEqual([material.stencilRef, material.stencilFuncMask, material.stencilWriteMask], [SKY_STENCIL, SKY_STENCIL, 0]);
    assert.match(material.vertexShader, /skyOwnDepth > 0\.5 \? position\.w - 20\.0 \/ far :/);
  }
  assert.equal(sky.cost.draws, 4, 'the mask, the clouds, the dome and the reset');
  // Into a target without one, the far end of the city's depth as before, and neither pass draws
  mask.onBeforeRender(renderer({ stencilBuffer: false }, true));
  assert.ok(!sky.ownDepth && sky.uniforms.skyOwnDepth.value === 0 && !sky.mesh.material.stencilWrite && !sky.deck.material.stencilWrite && sky.passes.drawRange.count < 0);
  assert.equal(sky.cost.draws, 2);
  mask.onBeforeRender(renderer({ stencilBuffer: true }, true));
  assert.ok(sky.ownDepth);
  const refused = new SkyClouds(new THREE.Scene());
  refused.mask.onBeforeRender(renderer(null, false));
  assert.ok(!refused.ownDepth && refused.passes.drawRange.count < 0);
  // Its own depths (NDC, as the shader's): nearer is less, everything in front of the dome, a step
  // of 24 bits a few millimeters overhead and under a meter at 10 km (it was 4 m and 170 m)
  const own = distance => 1 - 2 * SKY_NEAR / distance, step = distance => distance ** 2 * 2 ** -23 / (2 * SKY_NEAR);
  assert.ok(own(600) < own(3000) && own(3000) < own(60000) && own(60000) < skyDepth(SKY_DEPTH.dome) && own(SKY_NEAR * 2) >= 0);
  assert.ok(step(700) < .005 && step(10000) < 1);
  // Without clouds there is nothing to mask
  for (const id of ['clear', 'rain']) {
    sky.setWeather({ ...sampleCityWeather(0, id), cloudCover: 0, cirrus: 0, banks: 0, deck: 0 }, new THREE.Color(), 1);
    sky.follow(camera);
  }
  assert.ok(!sky.mesh.visible && !sky.deck.visible && !mask.visible && !reset.visible);
});

test('the sky is drawn round any lens but not over the overhead views', () => {
  const sky = new SkyClouds(new THREE.Scene());
  sky.follow(new THREE.PerspectiveCamera());
  assert.equal(sky.group.visible, true);
  sky.follow(new THREE.OrthographicCamera());
  assert.equal(sky.group.visible, false, 'no sky over the overhead map');
  assert.equal(sky.cost.draws, 0);
  // (a headset's pair of eyes draws it, whatever the lens it reports)
  sky.follow(new THREE.OrthographicCamera(), 0, true);
  assert.equal(sky.group.visible, true);
  // Everything is shown for compiling behind the loading screen, then put back
  sky.setWeather(sampleCityWeather(0, 'rain'), new THREE.Color(), 1);
  const count = sky.mesh.geometry.instanceCount, restore = sky.reveal();
  for (const part of [sky.group, sky.mesh, sky.deck, sky.dome, sky.stars]) assert.equal(part.visible, true);
  restore();
  assert.equal(sky.deck.visible, true); assert.equal(sky.stars.visible, false); assert.equal(sky.mesh.geometry.instanceCount, count);
});

test('the clouds are where the world has them: they pass as the car drives and drift only with the clock', () => {
  const sky = new SkyClouds(new THREE.Scene()), camera = new THREE.PerspectiveCamera(50, 1.6, .1, 6000);
  const state = sampleCityWeather(0, 'sunset');
  state.clock = 400;
  sky.setWeather(state, state.background, 1);
  const look = (u, s, origin = 0) => { camera.position.set(u, 30, origin - s); camera.updateMatrixWorld(); sky.follow(camera, origin); };
  const centres = () => Array.from({ length: sky.mesh.geometry.instanceCount }, (_, i) => sky.centreOf(i));
  look(100, -200);
  const before = centres();
  assert.ok(before.length > 100);
  // Driving 500 m east and 300 m south (and with the world's origin elsewhere)
  look(600, -500, 1024);
  const after = centres();
  let moved = 0;
  before.forEach((was, i) => {
    const now = after[i];
    if (Math.abs(now.u - was.u) > 2000 || Math.abs(now.s - was.s) > 2000) return; // (wrapped round)
    assert.ok(Math.abs(now.u - (was.u - 500)) < 1e-6 && Math.abs(now.s - (was.s + 300)) < 1e-6, `cloud ${i} rode with the car`);
    moved++;
  });
  assert.ok(moved > before.length * .8);
  // The clock moves them on with the wind, and the same clock puts them back
  state.clock = 410; sky.setWeather(state, state.background, .1, 1 / 60); look(600, -500, 1024);
  const drifted = centres();
  const cumulus = after.findIndex((centre, i) => centre.kind === 0 && Math.abs(centre.u) < 4000 && Math.abs(centre.s) < 4000 && drifted[i]);
  assert.ok(Math.abs(drifted[cumulus].u - after[cumulus].u - 90) < 1e-6 && Math.abs(drifted[cumulus].s - after[cumulus].s - 40) < 1e-6);
  // Paused: the clock stands, and so does the sky
  const uniforms = JSON.stringify(sky.uniforms);
  sky.setWeather(state, state.background, 0, 0); look(600, -500, 1024);
  assert.equal(JSON.stringify(sky.uniforms), uniforms);
  // Frame by frame or at once, the sky is the same
  const other = new SkyClouds(new THREE.Scene());
  for (let t = 0; t <= 410; t += 5) { state.clock = t; other.setWeather(state, state.background, 1, 5); }
  look(600, -500, 1024); other.follow(camera, 1024);
  assert.equal(JSON.stringify(other.uniforms), JSON.stringify(sky.uniforms));
  // The banks keep to the horizon, 12 to 23 km from the island
  for (const centre of after.filter(centre => centre.kind === 2)) {
    const off = Math.hypot(centre.u + 600, centre.s - 500);
    assert.ok(off > 11900 && off < 23100, `a bank ${off.toFixed(0)} m off`);
  }
});

test('the overcast deck closes the share of the sky its cover asks for', () => {
  const sky = new SkyClouds(new THREE.Scene());
  for (const cover of [.3, .6, .88, .97]) {
    const threshold = sky.deckThreshold(cover);
    let shown = 0, count = 0;
    // (elsewhere on its lattice than the calibration looked)
    for (let i = 0; i < 90; i++) for (let j = 0; j < 90; j++) { count++; if (deckThickness(500 + i * 3, 200 + j * 4) >= threshold) shown++; }
    assert.ok(Math.abs(shown / count - cover) < .06, `cover ${cover} shows ${(shown / count).toFixed(2)}`);
  }
  assert.equal(sky.deckThreshold(1), -1);
  assert.ok(sky.deckThreshold(0) > 1);
  // (and its pattern is the shader's own hash, the same each time)
  assert.equal(hash12(3, 7), hash12(3, 7));
  assert.ok(hash12(3, 7) >= 0 && hash12(3, 7) < 1 && hash12(3, 7) !== hash12(7, 3));
});

test('stars come out only at night, above the haze, and twinkle only with motion allowed', () => {
  for (const id of Object.keys(WEATHER_PRESETS)) assert.equal(sampleCityWeather(0, id).stars, id === 'night' ? 1 : 0, `${id} stars`);
  const sky = new SkyClouds(new THREE.Scene()), still = new SkyClouds(new THREE.Scene(), null, { reducedMotion: true });
  sky.setWeather(sampleCityWeather(0, 'clear'), new THREE.Color());
  assert.equal(sky.uniforms.starLight.value.x, 0);
  // (the sun's disc is out instead, in the dome's draw)
  assert.equal(sky.uniforms.skyLights.value.x, 1); assert.equal(sky.uniforms.skyLights.value.y, 0);
  assert.equal(sky.stars.visible, false);
  const night = sampleCityWeather(0, 'night');
  night.clock = 120;
  sky.setWeather(night, new THREE.Color(), 1); still.setWeather(night, new THREE.Color(), 1);
  assert.equal(sky.stars.visible, true);
  assert.deepEqual(sky.uniforms.starLight.value.toArray(), [1, 120, .5]);
  assert.equal(sky.uniforms.skyLights.value.x, 0); assert.equal(sky.uniforms.skyLights.value.y, 1);
  assert.equal(still.uniforms.starLight.value.z, 0, 'no twinkle with reduced motion');
  const points = sky.stars.geometry.attributes.position;
  for (let i = 0; i < points.count; i++) {
    assert.ok(points.getY(i) > Math.sin(THREE.MathUtils.degToRad(6)) - 1e-6);
    assert.ok(Math.abs(Math.hypot(points.getX(i), points.getY(i), points.getZ(i)) - 1) < 1e-6, 'a direction, drawn round the eye');
  }
});

test('lightning strikes off the island while it flashes, one place a strike', () => {
  const sky = new SkyClouds(new THREE.Scene()), camera = new THREE.PerspectiveCamera(), storm = sampleCityWeather(0, 'storm');
  camera.position.set(200, 30, -100); camera.updateMatrixWorld();
  storm.clock = 8.4; storm.flash = weatherLightning(8.4, 1);
  sky.setWeather(storm, storm.background, 1);
  sky.follow(camera);
  const flash = sky.uniforms.skyFlash.value.clone(), path = sky.uniforms.boltPath.value.map(point => point.clone());
  assert.ok(flash.w > .5);
  const strike = Math.hypot(flash.x + 200, flash.z - 100);
  assert.ok(strike > 2100 && strike < 4500, `struck ${strike.toFixed(0)} m from the island's middle`);
  assert.equal(path[0].y, 0);
  assert.ok(Math.abs(path.at(-1).y - (storm.deckHeight - WATER_LEVEL)) < 1e-6, 'from the ground up to the deck');
  // (the second pulse of the same strike is in the same place; the next strike elsewhere)
  storm.clock = 8.78; storm.flash = weatherLightning(8.78, 1);
  sky.setWeather(storm, storm.background, 1); sky.follow(camera);
  assert.deepEqual(sky.uniforms.skyFlash.value.toArray().slice(0, 3), flash.toArray().slice(0, 3));
  storm.clock = 37.4; storm.flash = weatherLightning(37.4, 1);
  sky.setWeather(storm, storm.background, 1); sky.follow(camera);
  assert.notDeepEqual(sky.uniforms.skyFlash.value.toArray().slice(0, 3), flash.toArray().slice(0, 3));
  // No flash, no bolt and no light in the clouds
  storm.flash = 0; sky.setWeather(storm, storm.background, 1);
  assert.equal(sky.uniforms.skyFlash.value.w, 0); assert.equal(sky.uniforms.skyLights.value.z, 0);
});

test('the dome works out the haze\'s own sky, in world space', () => {
  // (the same sum, only its two view-space inputs taken in world space)
  assert.ok(!HAZE_SKY_WORLD.includes('viewMatrix'));
  assert.equal(HAZE_SKY_WORLD.replace('hazeSkyWorld(', 'hazeSky(').replace('direction.y', 'dot(direction, viewMatrix[1].xyz)').replace('dot(direction, sun)', 'dot(direction, (viewMatrix * vec4(sun, 0.0)).xyz)'), HAZE_SKY);
});

test('every lobe of cloud is a closed low-poly bun on a shallow base', () => {
  const { positions, normals } = lobeGeometry(), faces = positions.length / 9;
  assert.equal(faces, 42);
  for (let f = 0; f < faces; f++) {
    const at = [0, 1, 2].map(n => new THREE.Vector3().fromArray(positions, f * 9 + n * 3)), normal = new THREE.Vector3().fromArray(normals, f * 9);
    const middle = at[0].clone().add(at[1]).add(at[2]).divideScalar(3);
    assert.ok(normal.dot(middle.sub(new THREE.Vector3(0, .45, 0))) > 0, 'faces outward');
    for (const p of at) assert.ok(p.y >= -.1 - 1e-6 && p.y <= 1 + 1e-6 && Math.hypot(p.x, p.z) <= 1.07);
  }
});

test('an explicitly selected golden hour stays fixed', () => {
  const weather = new CityWeather(new THREE.Scene(), { mode: 'sunset' });
  weather.update(WEATHER_INTERVAL * 12);
  assert.equal(weather.state.id, 'sunset');
  weather.dispose();
});

test('automatic weather covers every condition, repeats, and stays continuous at phase boundaries', () => {
  // Street lamps and headlights are on only at night and in a thunderstorm.
  for (const id of Object.keys(WEATHER_PRESETS)) {
    const level = sampleCityWeather(0, id).lightLevel;
    if (id === 'night' || id === 'storm') assert.ok(level >= .8, `${id} turns the lights on`);
    else assert.equal(level, 0, `${id} is daylight`);
  }
  const period = WEATHER_CYCLE.length * WEATHER_INTERVAL;
  assert.equal(WEATHER_CYCLE[0], 'sunset');
  assert.equal(WEATHER_CYCLE.at(-1), 'night');
  assert.deepEqual(WEATHER_CYCLE.slice(1, -1).sort(), ['clear', 'clear', 'overcast', 'rain', 'snow', 'storm']);
  assert.deepEqual(new Set(WEATHER_CYCLE), new Set(Object.keys(WEATHER_PRESETS)));
  // (the opening golden hour is half as long; every later phase is full length)
  assert.equal(sampleCityWeather(WEATHER_INTERVAL - WEATHER_START - WEATHER_TRANSITION - .001).id, 'sunset');
  assert.equal(sampleCityWeather(WEATHER_INTERVAL - WEATHER_START).id, WEATHER_CYCLE[1]);
  for (let phase = 1; phase <= WEATHER_CYCLE.length; phase++) {
    const start = phase * WEATHER_INTERVAL - WEATHER_START;
    assert.equal(sampleCityWeather(start).id, WEATHER_CYCLE[phase % WEATHER_CYCLE.length]);
    assert.deepEqual(sampleCityWeather(start + 11), sampleCityWeather(start + 11 + period));
    const before = sampleCityWeather(start + WEATHER_INTERVAL - .001);
    const after = sampleCityWeather(start + WEATHER_INTERVAL + .001);
    for (const field of ['rain', 'snow', 'wetness', 'lightLevel', 'exposure', 'fogNear', 'sunY']) {
      assert.ok(Math.abs(before[field] - after[field]) < .00001, `${field} jumps between weather phases`);
    }
    for (const channel of ['r', 'g', 'b']) assert.ok(Math.abs(before.background[channel] - after.background[channel]) < .00001);
  }
});

test('the clock makes weather independent of frame delivery and leaves paused rain still', () => {
  const first = new CityWeather(new THREE.Scene(), { mode: 'auto' });
  const second = new CityWeather(new THREE.Scene(), { mode: 'auto' });
  const car = { u: 500, s: -320, car: { position: { y: 24 } } };
  const rainTime = WEATHER_INTERVAL * WEATHER_CYCLE.indexOf('rain');
  for (let tick = 0; tick <= rainTime * 2; tick++) first.update(tick / 2, car, -1024);
  second.update(rainTime, car, -1024);
  assert.deepEqual(first.state, second.state);
  assert.ok(first.state.rain > 0);
  const drops = first.rainfall.geometry.attributes.position.array.slice();
  const sky = first.state.background.clone();
  first.update(rainTime, car, -1024);
  assert.deepEqual(first.rainfall.geometry.attributes.position.array, drops);
  assert.deepEqual(first.state.background, sky);
  first.dispose(); second.dispose();
});

test('rain follows east and west movement, bridges, and the rebased north-south origin', () => {
  const scene = new THREE.Scene();
  const weather = new CityWeather(scene, { mode: 'rain' });
  for (const u of [-5000, 0, 8400]) {
    weather.update(10, { u, s: 3180, car: { position: { y: 39 } } }, 3072);
    assert.deepEqual(weather.rainfall.points.position.toArray(), [u, 94, -108]);
    const points = weather.rainfall.geometry.attributes.position;
    for (let i = 0; i < points.count; i++) {
      assert.ok(Math.abs(points.getX(i)) <= 150);
      assert.ok(Math.abs(points.getY(i)) <= 100);
      assert.ok(Math.abs(points.getZ(i)) <= 180);
    }
  }
  let disposed = false;
  weather.rainfall.geometry.addEventListener('dispose', () => { disposed = true; });
  weather.dispose();
  assert.equal(scene.children.length, 0); assert.equal(disposed, true);
});

test('snow crossfades, stays still when paused, and does no particle work when inactive', () => {
  const weather = new CityWeather(new THREE.Scene(), { mode: 'clear' });
  weather.update(10);
  const positions = weather.snowfall.geometry.attributes.position;
  const dormantVersion = positions.version;
  weather.update(11);
  assert.equal(positions.version, dormantVersion);
  assert.equal(weather.snowfall.points.visible, false);
  weather.setMode('snow'); weather.update(14);
  assert.equal(weather.state.snow, .5);
  assert.equal(weather.snowfall.points.visible, true);
  weather.update(17);
  assert.equal(weather.state.snow, 1);
  assert.equal(weather.state.rain, 0);
  assert.equal(weather.flash, 0);
  assert.equal(weather.rainfall.points.visible, false);
  const flakes = positions.array.slice();
  weather.update(17);
  assert.deepEqual(positions.array, flakes);
  weather.update(18);
  assert.notDeepEqual(positions.array, flakes);
  weather.setMode('clear', { immediate: true }); weather.update(18);
  const stoppedVersion = positions.version;
  weather.update(19);
  assert.equal(weather.snowfall.points.visible, false);
  assert.equal(positions.version, stoppedVersion);
  weather.dispose();
});

test('snow stays world-anchored through driving and origin rebases and releases its resources', () => {
  const scene = new THREE.Scene(), weather = new CityWeather(scene, { mode: 'snow' });
  const car = { u: -5000, s: 3180, car: { position: { y: 39 } } };
  weather.update(10, car, 3072);
  const points = weather.snowfall.geometry.attributes.position;
  assert.ok(points.count <= 2000);
  assert.deepEqual(weather.snowfall.points.position.toArray(), [-5000, 94, -108]);
  const before = points.array.slice();
  car.u += 1;
  weather.update(10, car, 3200);
  assert.deepEqual(weather.snowfall.points.position.toArray(), [-4999, 94, 20]);
  for (let i = 0; i < points.count; i++) {
    assert.ok(Math.abs(points.getX(i)) <= 120);
    assert.ok(Math.abs(points.getY(i)) <= 80);
    assert.ok(Math.abs(points.getZ(i)) <= 140);
    assert.equal(points.getY(i), before[i * 3 + 1]);
    assert.equal(points.getZ(i), before[i * 3 + 2]);
    const dx = points.getX(i) - before[i * 3];
    assert.ok([-1, 71, 239].some(expected => Math.abs(dx - expected) < .00002));
  }
  let disposed = 0;
  weather.snowfall.geometry.addEventListener('dispose', () => disposed++);
  weather.snowfall.material.addEventListener('dispose', () => disposed++);
  weather.dispose();
  assert.equal(disposed, 2);
  assert.equal(scene.children.length, 0);
});

test('manual weather transitions can be interrupted and paused selections apply immediately', () => {
  const weather = new CityWeather(new THREE.Scene());
  weather.update(20);
  assert.equal(weather.setMode('storm'), true);
  weather.update(23);
  assert.ok(weather.state.rain > .4 && weather.state.rain < .6);
  const halfway = weather.state.rain;
  weather.setMode('clear'); weather.update(23);
  assert.equal(weather.state.rain, halfway);
  weather.update(29); assert.equal(weather.state.rain, 0);
  weather.setMode('rain', { immediate: true }); weather.update(29);
  assert.equal(weather.state.rain, WEATHER_PRESETS.rain.rain);
  assert.equal(weather.setMode('invalid'), false);
  assert.equal(weather.mode, 'rain');
  const stormTime = WEATHER_INTERVAL * WEATHER_CYCLE.indexOf('storm');
  weather.setMode('auto', { immediate: true }); weather.update(stormTime);
  assert.equal(weather.state.id, 'storm');
  weather.setMode('night'); weather.update(stormTime + 1);
  assert.ok(weather.state.rain > 0);
  weather.update(0);
  assert.equal(weather.state.rain, 0);
  assert.equal(weather.state.lightLevel, 1);
  for (const value of Object.values(weather.state)) if (typeof value === 'number') assert.ok(Number.isFinite(value));
  weather.dispose();
});

test('lightning appears only in heavy storms and honors reduced motion', () => {
  assert.ok(weatherLightning(8.4, 1) > .5);
  assert.equal(weatherLightning(8.4, .65), 0);
  assert.equal(weatherLightning(8.4, 1, true), 0);
  const weather = new CityWeather(new THREE.Scene(), { mode: 'storm', reducedMotion: true });
  weather.update(8.4);
  assert.equal(weather.flash, 0);
  assert.equal(weather.state.rain, 1);
  weather.dispose();
});

test('city rain audio follows rain intensity and dry skies have no drips or thunder', () => {
  assert.equal(cityAmbience({}, { rain: 0 }, 20).rain, 0);
  assert.equal(cityAmbience({}, { rain: 1 }, 20).rain, cityAmbience({}, { rain: .5 }, 20).rain * 2);
  const events = [], director = new SoundDirector();
  const ambience = { place: { urban: .3 }, mix: { ambience: 1 }, graph: { event: (...args) => events.push(args) } };
  director.update(ambience, { motion: 0 }, 100, { rain: 0, lightning: 0 });
  assert.deepEqual(events, []);
  director.update(ambience, { motion: 0 }, 101, { rain: 1, lightning: .5 });
  director.update(ambience, { motion: 0 }, 105, { rain: 1, lightning: 0 });
  assert.ok(events.some(([kind]) => kind === 'weather'));
});

test('the clouds are hazed as the city is: thicker where the view distance is nearer than the weather', () => {
  const fog = new PlayerFog('white'), camera = new THREE.PerspectiveCamera(50, 1.6, .5, 6000);
  const sky = new SkyClouds(new THREE.Scene(), fog), bare = new SkyClouds(new THREE.Scene());
  const state = sampleCityWeather(0, 'clear');
  for (const each of [sky, bare]) each.setWeather(state, state.background, 1, 0);
  camera.position.set(0, 26, 0); camera.updateMatrixWorld();
  const density = each => { each.follow(camera, 0); return each.uniforms.skyHaze.value.x; };
  // The whole city in view: the weather's own haze, for the sky and the city alike
  fog.setHaze(state.visibility, 6000);
  assert.ok(Math.abs(density(sky) / (3 / state.visibility) - 1) < .05);
  assert.ok(Math.abs(density(bare) - 3 / state.visibility) < 1e-12, 'with no haze of the player\'s, the weather\'s');
  // A kilometer of it: the city is hazed over by then, and so are the clouds beyond it
  fog.setHaze(state.visibility, 1000);
  assert.equal(density(sky), fog.range.y);
  assert.ok(density(sky) > 4 * 3 / state.visibility);
});
