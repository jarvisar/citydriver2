import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WEATHERS, cityState, mixSky, stillState } from '../src/world/city-weather.js';
import { POLE } from '../src/world/city-time.js';
import { SkyClouds, DECK_CELL, DECK_JITTER, DRIFT, SKY_DEPTH, SKY_NEAR, SKY_ORDER, SKY_STENCIL, SUN_RADIUS, cloudDepth, deckThickness, hash12, lobeGeometry, skyDepth } from '../src/sky-clouds.js';
import { CLOUD_BASE, CLOUD_SPAN, cloudShade } from '../src/surface/cloud-shade.js';
import { PlayerFog } from '../src/player-fog.js';
import { WATER_LEVEL } from '../src/world/city-route.js';

test('the sky takes seven draws and under 30k triangles at most in every weather and every change between them', () => {
  const sky = new SkyClouds(new THREE.Scene()), camera = new THREE.PerspectiveCamera(50, 1.6, .1, 6000);
  const ids = Object.keys(WEATHERS);
  let most = 0;
  for (const a of ids) for (const b of ids) for (const t of [0, .25, .5, .75]) for (const hour of [12, 19.4, 23]) {
    const state = cityState(mixSky(WEATHERS[a], WEATHERS[b], t, {}), hour);
    Object.assign(state, { flash: 0, clock: 0, blown: 0, wetness: 1 });
    sky.setWeather(state);
    sky.follow(camera);
    // (and the mask and the reset round them)
    const { draws, triangles } = sky.cost;
    assert.ok(draws <= 5, `${a} to ${b} at ${hour}: ${draws} draws`);
    assert.ok(triangles <= 30000, `${a} to ${b} at ${t}: ${triangles} triangles`);
    most = Math.max(most, triangles);
  }
  assert.ok(most > 10000, 'a heavy sky has clouds to draw');
  // An open sky draws no deck, and the stars are a draw only at night: the
  // dome draws the sun and the moon
  sky.setWeather(stillState('clear'));
  assert.equal(sky.deck.visible, false); assert.equal(sky.stars.visible, false);
  assert.equal(sky.uniforms.starLight.value.x, 0, 'no stars by day');
  sky.setWeather(stillState('clear', 23));
  assert.equal(sky.stars.visible, true);
  sky.setWeather(stillState('rain'));
  assert.equal(sky.deck.visible, true); assert.equal(sky.stars.visible, false);
});

test('the sun and the moon are the dome\'s, so they leave the view a pixel at a time', () => {
  // (a point is thrown out whole when its middle leaves the view: as sprites
  // 100 to 320 pixels across, half of each vanished at the screen's edge)
  const sky = new SkyClouds(new THREE.Scene()), dome = sky.dome.material, stars = sky.stars.material;
  assert.match(dome.fragmentShader, /vec3 off = d - hazeSun;/);
  assert.match(dome.fragmentShader, /vec3 off = d - moonDirection;/);
  // (upright on its way across the sky: a sprite turned with the head)
  assert.match(dome.fragmentShader, /cross\(moonWest, moonDirection\)/);
  for (const name of ['skyLights', 'sunShape', 'moonDirection', 'moonWest', 'hazeSun']) assert.ok(dome.uniforms[name], name);
  // Every point left is a star, sized by the view's height: 2 to 6.6 pixels at 720, twice that from 1440
  const star = sky.stars.geometry.attributes.star;
  for (let i = 0; i < star.count; i++) assert.ok(star.getY(i) >= 2 && star.getY(i) <= 6.6, `${star.getY(i)}`);
  assert.match(stars.vertexShader, /star\.y \* clamp\(skyPixels \/ 720\.0, 1\.0, 2\.0\)/);
  // The moon's direction is well off straight up, where its frame would have no way round
  assert.ok(Math.abs(sky.uniforms.moonDirection.value.y) < .9);
});

test('the overcast deck keeps every face\'s diagonal as its grid moves, and turns no face over', () => {
  const sky = new SkyClouds(new THREE.Scene()), camera = new THREE.PerspectiveCamera(50, 16 / 9, .5, 6000), rain = stillState('rain');
  // A face is split by its place in the grid, so the grid's place in the world keeps one parity
  const cell = DECK_CELL;
  let moved = 0, last = null;
  for (let step = 0; step < 4000; step++) {
    rain.clock = step * .9; rain.blown = step * .72;
    camera.position.set(step * 31.7 - 9000, 30, 5000 - step * 17.3); camera.updateMatrixWorld();
    sky.setWeather(rain); sky.follow(camera);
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
  const sky = new SkyClouds(new THREE.Scene()), parts = [sky.mesh, sky.deck, sky.dome, sky.stars, sky.veils];
  for (const part of parts) {
    // (after the city's opaque meshes, whose render orders are -2 to 2, before anything transparent)
    assert.ok(part.renderOrder >= SKY_ORDER && SKY_ORDER > 2);
    assert.equal(part.material.transparent, false);
    assert.equal(part.material.depthTest, true);
    assert.equal(part.frustumCulled, false);
    assert.equal(part.userData.ambientOcclusion, false);
  }
  assert.equal(sky.dome.material.depthWrite, false); assert.equal(sky.stars.material.depthWrite, false); assert.equal(sky.veils.material.depthWrite, false);
  // Nearer first: the clouds hide the deck, and both hide the dome and the stars. What is seen through goes over them all.
  assert.ok(sky.mesh.renderOrder < sky.deck.renderOrder && sky.deck.renderOrder < sky.dome.renderOrder && sky.dome.renderOrder < sky.stars.renderOrder && sky.stars.renderOrder < sky.veils.renderOrder);
  const versions = parts.map(part => part.material.version);
  for (const id of Object.keys(WEATHERS)) sky.setWeather(stillState(id));
  assert.deepEqual(parts.map(part => part.material.version), versions);
  // Its depths are all at the back of the range, ordered layer by layer
  // (three steps apart: a depth can round a step either way, and the dome draws last)
  assert.ok(SKY_DEPTH.dome + 3 <= SKY_DEPTH.veils && SKY_DEPTH.veils + 3 <= SKY_DEPTH.banks && SKY_DEPTH.banks + 3 + 3 <= SKY_DEPTH.deck && SKY_DEPTH.deck + 3 <= SKY_DEPTH.cumulus);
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
  sky.setWeather(stillState('clear'));
  sky.follow(camera);
  // (in this order: the mask, the clouds and the deck, the dome and the stars, the veils, the reset)
  const order = [sky.mask, sky.mesh, sky.deck, sky.dome, sky.stars, sky.veils, sky.reset].map(part => part.renderOrder);
  assert.deepEqual(order, [0, 1, 2, 3, 4, 5, 6].map(i => SKY_ORDER + i));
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
  for (const { material } of [sky.mesh, sky.deck, sky.veils]) {
    assert.ok(material.stencilWrite && material.stencilFunc === THREE.EqualStencilFunc && material.depthWrite === (material !== sky.veils.material) && material.depthTest);
    assert.deepEqual([material.stencilRef, material.stencilFuncMask, material.stencilWriteMask], [SKY_STENCIL, SKY_STENCIL, 0]);
    assert.match(material.vertexShader, /skyOwnDepth > 0\.5 \? position\.w - 20\.0 \/ far :/);
  }
  assert.equal(sky.cost.draws, 5, 'the mask, the clouds, the dome, the veils and the reset');
  // Into a target without one, the far end of the city's depth as before, and neither pass draws
  mask.onBeforeRender(renderer({ stencilBuffer: false }, true));
  assert.ok(!sky.ownDepth && sky.uniforms.skyOwnDepth.value === 0 && !sky.mesh.material.stencilWrite && !sky.deck.material.stencilWrite && !sky.veils.material.stencilWrite && sky.passes.drawRange.count < 0);
  assert.equal(sky.cost.draws, 3);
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
    sky.setWeather({ ...stillState(id), cover: 0, cirrus: 0, banks: 0, deck: 0, rain: 0, wetness: 0 });
    sky.follow(camera);
  }
  assert.ok(!sky.mesh.visible && !sky.deck.visible && !sky.veils.visible && !mask.visible && !reset.visible);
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
  sky.setWeather(stillState('rain'));
  const count = sky.mesh.geometry.instanceCount, restore = sky.reveal();
  for (const part of [sky.group, sky.mesh, sky.deck, sky.dome, sky.stars, sky.veils]) assert.equal(part.visible, true);
  restore();
  assert.equal(sky.deck.visible, true); assert.equal(sky.stars.visible, false); assert.equal(sky.mesh.geometry.instanceCount, count);
});

test('the clouds are where the world has them: they pass as the car drives and drift only with the wind', () => {
  const sky = new SkyClouds(new THREE.Scene()), camera = new THREE.PerspectiveCamera(50, 1.6, .1, 6000);
  const state = stillState('clear', 18);
  state.blown = 400;
  sky.setWeather(state);
  const look = (u, s, origin = 0) => { camera.position.set(u, 30, origin - s); camera.updateMatrixWorld(); sky.follow(camera, origin); };
  const centres = () => Array.from({ length: sky.mesh.geometry.instanceCount }, (_, i) => sky.centreOf(i));
  look(100, -200);
  const before = centres();
  assert.ok(before.length > 90, `${before.length}`);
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
  // The wind moves them on by what it has blown, not by the clock: a change of
  // wind goes on from where they are, and the same blow puts them back
  state.clock = 9000; sky.setWeather(state); look(600, -500, 1024);
  assert.deepEqual(centres(), after);
  state.blown = 410; sky.setWeather(state); look(600, -500, 1024);
  const drifted = centres();
  const cumulus = after.findIndex((centre, i) => centre.kind === 0 && Math.abs(centre.u) < 4000 && Math.abs(centre.s) < 4000 && drifted[i]);
  assert.ok(Math.abs(drifted[cumulus].u - after[cumulus].u - 10 * DRIFT.cumulus[0]) < 1e-6 && Math.abs(drifted[cumulus].s - after[cumulus].s - 10 * DRIFT.cumulus[1]) < 1e-6);
  // Paused: the clock stands, and so does the sky
  const uniforms = JSON.stringify(sky.uniforms);
  sky.setWeather(state); look(600, -500, 1024);
  assert.equal(JSON.stringify(sky.uniforms), uniforms);
  // Frame by frame or at once, the sky is the same
  const other = new SkyClouds(new THREE.Scene());
  for (let t = 0; t <= 410; t += 5) { state.blown = t; state.clock = t * 9000 / 410; other.setWeather(state); }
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
  for (const id of Object.keys(WEATHERS)) { assert.equal(stillState(id, 12).stars, 0, `${id} by day`); assert.equal(stillState(id, 23).stars > .8, WEATHERS[id].closure < .3, `${id} by night`); }
  const sky = new SkyClouds(new THREE.Scene()), still = new SkyClouds(new THREE.Scene(), null, { reducedMotion: true });
  sky.setWeather(stillState('clear'));
  assert.equal(sky.uniforms.starLight.value.x, 0);
  // (the sun's disc is out instead, in the dome's draw)
  assert.equal(sky.uniforms.skyLights.value.x, 1); assert.equal(sky.uniforms.skyLights.value.y, 0);
  assert.equal(sky.stars.visible, false);
  const night = stillState('clear', 23);
  night.clock = 120;
  sky.setWeather(night); still.setWeather(night);
  assert.equal(sky.stars.visible, true);
  assert.deepEqual(sky.uniforms.starLight.value.toArray(), [1, 120, .5]);
  assert.equal(sky.uniforms.skyLights.value.x, 0); assert.equal(sky.uniforms.skyLights.value.y, 1);
  assert.equal(still.uniforms.starLight.value.z, 0, 'no twinkle with reduced motion');
  // They turn, all of them, about the city's pole, as the sun does, and none shows low in the haze
  const points = sky.stars.geometry.attributes.position, star = new THREE.Vector3(), turned = new THREE.Vector3(), frame = sky.uniforms.starFrame.value;
  let under = 0;
  for (let i = 0; i < points.count; i++) {
    star.fromBufferAttribute(points, i);
    assert.ok(Math.abs(star.length() - 1) < 1e-6, 'a direction, drawn round the eye');
    if (star.applyMatrix3(frame).y < 0) under++;
  }
  assert.ok(under > points.count * .35 && under < points.count * .65, 'over the whole sphere');
  assert.match(sky.stars.material.vertexShader, /smoothstep\(0\.03, 0\.34, way\.y\)/);
  assert.ok(turned.set(0, 0, 1).applyMatrix3(frame).distanceTo(POLE) < 1e-6);
  // (an hour on, a star over the south has gone fifteen degrees to the west)
  const south = new THREE.Vector3(0, -POLE.z, POLE.y).applyMatrix3(frame.clone().transpose());
  sky.setWeather({ ...night, starTurn: night.starTurn + Math.PI / 12 });
  turned.copy(south).applyMatrix3(frame);
  assert.ok(Math.abs(turned.x + Math.sin(Math.PI / 12)) < 1e-6 && Math.abs(turned.length() - 1) < 1e-6);
});

test('the moon is lit on the side the sun went down, and grows from night to night', () => {
  const sky = new SkyClouds(new THREE.Scene()), u = sky.uniforms;
  for (const phase of [.27, .39, .5, .64, .72]) for (const hour of [20, 22, 1, 4]) {
    const night = stillState('clear', hour); night.moonPhase = phase;
    sky.setWeather(night);
    const { x: edge, y: side } = u.moonShape.value, west = u.moonWest.value, moon = u.moonDirection.value;
    assert.ok(Math.abs(west.length() - 1) < 1e-6 && Math.abs(west.dot(moon)) < 1e-6);
    // A little on, it has moved the way its west points
    const later = stillState('clear', hour + .05).moonDirection;
    assert.ok(later.clone().sub(night.moonDirection).normalize().dot(west) > .99);
    assert.equal(side, phase <= .5 ? 1 : -1);
    // (the share of its face lit, from new to full)
    assert.ok(Math.abs((1 - edge) / 2 - (1 - Math.cos(phase * Math.PI * 2)) / 2) < 1e-9);
  }
});

test('a dusk has its belt opposite the sun, rising as it sinks, and the sun swells and sets behind the sea', () => {
  const sky = new SkyClouds(new THREE.Scene()), u = sky.uniforms, camera = new THREE.PerspectiveCamera(50, 1.6, .5, 6000);
  const at = hour => { const state = stillState('clear', hour); sky.setWeather(state); return state; };
  at(12.6);
  assert.equal(u.skySide.value.w, 0); assert.equal(u.skyEmber.value.w, 0); assert.equal(u.cloudDusk.value.x, 0);
  assert.ok(Math.abs(u.sunShape.value.x - SUN_RADIUS[0]) < 1e-9);
  let last = 0, shadow = -Infinity;
  for (let hour = 18.9; hour < 19.8; hour += .05) {
    const state = at(hour), up = THREE.MathUtils.radToDeg(Math.asin(u.skySide.value.z));
    assert.ok(up >= last && up >= 3.9 && up <= 24.1, `${up} degrees up at ${hour}`);
    assert.ok(u.cloudDusk.value.y >= shadow, 'the earth\'s shadow only climbs');
    assert.ok(Math.hypot(u.skySide.value.x - state.sunDirection.x / Math.hypot(state.sunDirection.x, state.sunDirection.z)) < 1e-6);
    last = up; shadow = u.cloudDusk.value.y;
  }
  assert.ok(last > 15 && shadow > 2000);
  assert.ok(at(18.95).sunHeight < 3 && u.sunShape.value.x > SUN_RADIUS[1] * .9);
  // The sun hands its light over to the moon without a step in what the clouds have of it
  const night = height => { const state = stillState('clear', 19.8); state.sunHeight = height; sky.setDusk(state, height); return u.cloudDusk.value.y; };
  assert.ok(Math.abs(night(-8.99) - night(-9.01)) < 20 && night(-15) < 700);
  // Nothing of the sky's own at the sea's edge, which is under level from the air (see hazeSky): the sun sets there
  camera.position.set(0, WATER_LEVEL + 90, 0); camera.updateMatrixWorld(); sky.follow(camera);
  assert.ok(u.skyDip.value > .005 && u.skyDip.value <= .02);
  assert.match(sky.dome.material.fragmentShader, /float up = d\.y \+ skyDip;\s+if \(up <= 0\.0\) return color;/);
});

test('a rainbow wants rain in the air and a low sun out to light it', () => {
  const sky = new SkyClouds(new THREE.Scene()), bow = (id, hour, more = {}) => { sky.setWeather({ ...stillState(id, hour), ...more }); return sky.uniforms.veilFall.value.z; };
  assert.ok(bow('showers', 16.5) > .2);
  assert.equal(bow('showers', 12.6), 0, 'the sun too high');
  assert.equal(bow('showers', 23), 0); assert.equal(bow('rain', 16.5), 0, 'no sun'); assert.equal(bow('clear', 16.5), 0, 'no rain');
  assert.ok(bow('clear', 16.5, { wetness: .8 }) > .2, 'the last of a shower');
});

test('a shooting star comes every 40 to 90 s, is gone in half a second, and never with reduced motion', () => {
  const sky = new SkyClouds(new THREE.Scene()), still = new SkyClouds(new THREE.Scene(), null, { reducedMotion: true }), night = stillState('clear', 23), seen = [];
  let on = false, lit = 0;
  for (let clock = 0; clock < 1500; clock += .05) {
    night.clock = clock; sky.setMoon(night); still.setMoon(night);
    assert.equal(still.uniforms.meteorHead.value.w, 0);
    const { x, y, z, w } = sky.uniforms.meteorHead.value;
    if (w > 0) { lit++; assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6 && y > 0); }
    if (w > 0 && !on) seen.push(clock);
    on = w > 0;
  }
  const gaps = seen.slice(1).map((at, i) => at - seen[i]);
  assert.ok(gaps.every(gap => gap >= 39.9 && gap <= 90.1), gaps.map(gap => gap.toFixed(1)).join(' '));
  assert.ok(lit * .05 / seen.length < .6);
  night.stars = 0; night.clock = seen[0] + .2; sky.setMoon(night);
  assert.equal(sky.uniforms.meteorHead.value.w, 0, 'none by day');
});

test('the shade on the streets lies under the clouds that cast it, and goes with a low sun or a closing sky', () => {
  const sky = new SkyClouds(new THREE.Scene()), camera = new THREE.PerspectiveCamera(), { cloud, lobe, extent } = sky.mesh.geometry.attributes;
  for (const [hour, blown, origin] of [[12.6, 0, 0], [15.5, 730, 0], [10, 5210, 1024]]) {
    const state = stillState('cloudy', hour); state.blown = blown;
    sky.setWeather(state); camera.position.set(120, 30, origin - 80); camera.updateMatrixWorld(); sky.follow(camera, origin);
    assert.ok(sky.shade > .3 && sky.shade <= .45);
    const light = state.lightDirection, ground = 24;
    let under = 0, out = 0;
    for (let i = 0; i < sky.mesh.geometry.instanceCount; i++) {
      // (well out by now, and big enough for the map to hold)
      if (cloud.getW(i) !== 0 || lobe.getW(i) > .75 || extent.getX(i) < 150) continue;
      const centre = sky.centreOf(i), lean = (CLOUD_BASE - ground) / light.y;
      const x = 120 + centre.u + lobe.getX(i) - light.x * lean, z = origin - (80 + centre.s) + lobe.getY(i) - light.z * lean;
      out++; if (cloudShade.at({ x, y: ground, z }) < 1 - sky.shade * .8) under++;
    }
    assert.ok(out > 60 && under > out * .97, `${under} of ${out} lobes at ${hour}`);
  }
  // Open sky between them, and never more than 45% of the sun gone
  let least = 1, open = 0, count = 0;
  for (let x = 0; x < CLOUD_SPAN; x += 90) for (let z = 0; z < CLOUD_SPAN; z += 90) { const left = cloudShade.at({ x, y: 24, z }); least = Math.min(least, left); count++; if (left > .99) open++; }
  assert.ok(least >= .55 - 1e-6 && open > count * .4, `${(open / count).toFixed(2)} open`);
  for (const [id, hour] of [['clear', 19], ['clear', 23], ['rain', 12.6], ['overcast', 12.6]]) {
    sky.setWeather(stillState(id, hour)); sky.follow(camera);
    assert.equal(sky.shade, 0, `${id} at ${hour}`); assert.equal(cloudShade.at({ x: 0, y: 24, z: 0 }), 1);
  }
  // (the overhead map has no sky over it, but the shade is on its streets)
  sky.setWeather(stillState('cloudy')); sky.follow(new THREE.OrthographicCamera());
  assert.ok(cloudShade.uniforms.cloudShadeAmount.value.y > .3);
});

test('lightning strikes off the island while it flashes, one place a strike', () => {
  const sky = new SkyClouds(new THREE.Scene()), camera = new THREE.PerspectiveCamera(), storm = stillState('storm');
  camera.position.set(200, 30, -100); camera.updateMatrixWorld();
  storm.clock = 8.4; storm.flash = .58;
  sky.setWeather(storm);
  sky.follow(camera);
  const flash = sky.uniforms.skyFlash.value.clone(), path = sky.uniforms.boltPath.value.map(point => point.clone());
  assert.ok(flash.w > .5);
  const strike = Math.hypot(flash.x + 200, flash.z - 100);
  assert.ok(strike > 2100 && strike < 4100, `struck ${strike.toFixed(0)} m from the island's middle`);
  assert.equal(path[0].y, 0);
  assert.ok(Math.abs(path[10].y - (storm.deckHeight - WATER_LEVEL)) < 1e-6, 'from the ground up to the deck');
  assert.deepEqual(path[14], path[6], 'and a fork off it');
  assert.ok(path[11].y < path[12].y && path[12].y < path[13].y);
  // (the second pulse of the same strike is in the same place; the next strike elsewhere)
  storm.clock = 8.78; storm.flash = .32;
  sky.setWeather(storm); sky.follow(camera);
  assert.deepEqual(sky.uniforms.skyFlash.value.toArray().slice(0, 3), flash.toArray().slice(0, 3));
  storm.clock = 37.4; storm.flash = .58;
  sky.setWeather(storm); sky.follow(camera);
  assert.notDeepEqual(sky.uniforms.skyFlash.value.toArray().slice(0, 3), flash.toArray().slice(0, 3));
  // Where the weather names its strikes, a near one, a far one and one within the clouds
  const distance = (index, near) => { storm.strike = { index, near, hidden: false }; sky.setWeather(storm); sky.follow(camera); const { x, z } = sky.uniforms.skyFlash.value; return Math.hypot(x + 200, z - 100); };
  for (let index = 100; index < 120; index++) { const near = distance(index, 1); assert.ok(near > 2100 && near < 2300 && distance(index + 50, 0) > 3700); }
  storm.strike = { index: 200, near: .5, hidden: true }; sky.setWeather(storm);
  assert.equal(sky.uniforms.deckLight.value.w, 0, 'a glow and no bolt');
  // No flash, no bolt and no light in the clouds
  storm.flash = 0; sky.setWeather(storm);
  assert.equal(sky.uniforms.skyFlash.value.w, 0); assert.equal(sky.uniforms.skyLights.value.z, 0);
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

test('the clouds are hazed as the city is: thicker where the view distance is nearer than the weather', () => {
  const fog = new PlayerFog('white'), camera = new THREE.PerspectiveCamera(50, 1.6, .5, 6000);
  const sky = new SkyClouds(new THREE.Scene(), fog), bare = new SkyClouds(new THREE.Scene());
  const state = stillState('clear');
  for (const each of [sky, bare]) each.setWeather(state);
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

test('the sun\'s light and the deck\'s facets never change in a step', () => {
  const sky = new SkyClouds(new THREE.Scene()), u = sky.uniforms;
  for (const weather of ['clear', 'showers', 'overcast', 'snow']) {
    let sun = null, slope = null, bySun = null;
    for (let hour = 4; hour < 21; hour += .004) {
      const state = stillState(weather, hour), now = state.lightDirection.dot(state.sunDirection) > .5; sky.setWeather(state);
      const light = u.skyLights.value.x, facets = u.deckLight.value.x;
      if (sun !== null) { assert.ok(Math.abs(light - sun) < .08, `${weather} at ${hour}: the sun's light goes from ${sun} to ${light}`); assert.ok(Math.abs(facets - slope) < .1, `${weather} at ${hour}: the deck's from ${slope} to ${facets}`); }
      if (bySun !== null && now !== bySun) assert.ok(facets < .1, `${weather} at ${hour}: the light changes hands with the facets at ${facets}`);
      sun = light; slope = facets; bySun = now;
    }
  }
});
