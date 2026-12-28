import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ShadowCache, frameCovers, regionFrame, fadeBox } from '../src/shadow-cache.js';
import { fitSunShadow, shadowBounds } from '../src/shadows.js';
import { StaticShadows, shadowChanged } from '../src/world/shadow-depth.js';
import { shadowFade, shadowFadeFar, createShadowMap } from '../src/rendering-compat.js';

// A chase lens, the sun following its car, and a cache fitted to it
function rig({ margin = .2, distance = 100, size = 2048, enabled = true } = {}) {
  const scene = new THREE.Scene(), sun = new THREE.DirectionalLight(), car = new THREE.Vector3(), toSun = new THREE.Vector3(-150, 210, 110);
  sun.shadow.mapSize.set(size, size); scene.add(sun, sun.target);
  const lens = new THREE.PerspectiveCamera(50, 16 / 9, .5, 6000);
  const cache = new ShadowCache({}, scene, sun, { toSun, margin, copy: enabled ? {} : null, place() { sun.position.copy(car).add(toSun); sun.target.position.copy(car); } });
  cache.setMapSize(size);
  // (the same view's shadows as they were: fitted to it alone, every frame, on the level's map)
  const plain = new THREE.DirectionalLight(); plain.shadow.mapSize.set(size, size);
  const fitPlain = () => { plain.position.copy(car).add(toSun); plain.target.position.copy(car); return fitSunShadow(lens, plain, 0, 0, view.distance); };
  const view = { distance };
  const measure = bounds => shadowBounds(lens, sun, 0, view.distance, bounds);
  const drive = (x, z, heading = 0) => {
    car.set(x, 0, z);
    lens.position.set(x - 9 * Math.sin(heading), 4, z - 9 * Math.cos(heading)); lens.lookAt(x, 1.5, z);
    lens.updateMatrixWorld();
    return cache.fit(measure, 0);
  };
  return { scene, sun, car, toSun, lens, cache, view, drive, plain, fitPlain };
}
const extent = camera => [camera.left, camera.right, camera.bottom, camera.top, camera.near, camera.far];

test('static casters stay out of three\'s shadow pass while cached, and keep what they were set to', () => {
  const statics = new StaticShadows(), mesh = new THREE.Mesh();
  mesh.castShadow = true; statics.hold(mesh); statics.dirty = false;
  assert.equal(mesh.castShadow, true, 'uncached it casts as set');
  statics.cached = true;
  assert.equal(mesh.castShadow, false, 'cached, three\'s own pass leaves it out');
  statics.drawing = true; assert.equal(mesh.castShadow, true, 'and the cache\'s redraw draws it');
  statics.drawing = false;
  mesh.castShadow = true; assert.equal(statics.dirty, false, 'setting what it was changes nothing');
  mesh.castShadow = false; assert.equal(statics.dirty, true, 'low shadow detail draws the cache again');
  statics.cached = false; assert.equal(mesh.castShadow, false);
  assert.ok(statics.held(mesh) && !statics.held(new THREE.Mesh()));
  // A change is in the region or not
  statics.frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.OrthographicCamera(-10, 10, 10, -10, -10, 10).projectionMatrix);
  statics.dirty = false;
  statics.changed(new THREE.Sphere(new THREE.Vector3(500, 0, 0), 20)); assert.equal(statics.dirty, false, 'far off');
  statics.changed(new THREE.Sphere(new THREE.Vector3(12, 0, 0), 5)); assert.equal(statics.dirty, true, 'overlapping');
  statics.dirty = false; statics.changed(); assert.equal(statics.dirty, true, 'anywhere');
});

test('frames, regions and fade boxes', () => {
  const region = { left: -10, right: 10, bottom: -5, top: 15, near: -50, far: 20 };
  assert.ok(frameCovers(region, { left: -8, right: 9, bottom: 0, top: 15, near: -40, far: 20 }));
  assert.ok(!frameCovers(region, { left: -8, right: 11, bottom: 0, top: 15, near: -40, far: 20 }));
  assert.ok(!frameCovers(region, { left: -8, right: 9, bottom: 0, top: 15, near: -60, far: 20 }), 'casters nearer the sun than it holds');
  const wide = regionFrame({ left: -4, right: 4, bottom: -1, top: 1, width: 8, height: 2, near: -30, far: 5, texel: 1 / 8 }, 8, 12);
  assert.deepEqual([wide.left, wide.right, wide.bottom, wide.top, wide.near, wide.far, wide.texel], [-6, 6, -1.5, 1.5, -32, 7, 1 / 8], 'the same texels, half as many again each way');
  assert.deepEqual(fadeBox(region, region).toArray(), [.5, .5, .5, .5]);
  assert.deepEqual(fadeBox(region, { left: 0, right: 10, bottom: -5, top: 5 }).toArray(), [.75, .25, .25, .25]);
});

test('with no margin the cache fits exactly as fitSunShadow, and its shadows fade where they did', () => {
  const { sun, drive, plain, fitPlain } = rig({ margin: 0 });
  for (const [x, z, heading] of [[0, 0, 0], [3.3, -7.1, .4], [140, 90, 2], [140.2, 90.4, 2.1]]) {
    const texel = drive(x, z, heading);
    assert.equal(texel, fitPlain());
    extent(sun.shadow.camera).forEach((value, i) => assert.ok(Math.abs(value - extent(plain.shadow.camera)[i]) < 1e-9));
    assert.ok(Math.abs(sun.shadow.bias / plain.shadow.bias - 1) < 1e-9); assert.equal(sun.shadow.normalBias, plain.shadow.normalBias);
    assert.deepEqual(shadowFade.toArray(), [.5, .5, .5, .5]); assert.ok(Math.abs(shadowFadeFar.value - 1) < 1e-12);
  }
});

test('the region holds while the view moves inside it, at the texels the view had, on their grid', () => {
  const { sun, cache, drive, plain, fitPlain } = rig();
  // (where a world point falls in a map, in texels, and a texel's size)
  const point = new THREE.Vector3(13.25, 7.75, -29.5), where = (shadow, size) => {
    const p = point.clone().project(shadow.camera);
    return [(p.x + 1) * size / 2, (p.y + 1) * size / 2, (shadow.camera.right - shadow.camera.left) / size];
  };
  const same = () => {
    fitPlain();
    const [x, y, texel] = where(sun.shadow, sun.shadow.mapSize.x), [px, py, plainTexel] = where(plain.shadow, 2048);
    assert.ok(Math.abs(texel / plainTexel - 1) < 1e-9, 'the texels the view had');
    for (const delta of [x - px, y - py]) assert.ok(Math.abs(delta - Math.round(delta)) < 1e-5, 'on the grid it had');
  };
  drive(0, 0); same();
  assert.equal(sun.shadow.mapSize.x, 2458, 'a map a fifth bigger each way');
  const shadow = extent(sun.shadow.camera), at = sun.position.clone();
  let z = 0;
  while (cache.fits === 1) {
    z += .5;
    drive(0, z);
    if (cache.fits > 1) break;
    assert.deepEqual(extent(sun.shadow.camera), shadow, 'the shadow camera stays where it was fitted');
    assert.ok(sun.position.equals(at), 'and so does the sun');
    same();
    const [x, y, w, h] = shadowFade.toArray();
    assert.ok(x - w >= 0 && x + w <= 1 && y - h >= 0 && y + h <= 1, 'the shadows of the view lie inside the map');
    assert.ok(shadowFadeFar.value > .5 && shadowFadeFar.value < 1, 'and end where its own map did, short of the region\'s far side');
  }
  // (a fifth of the half width of what the view needs, with the fade band's share)
  assert.ok(z > 20 && z < 50, `held for ${z} m`);
  assert.equal(cache.drawn, false, 'a new region is drawn again');
  same();
});

test('a turn of the view past the margin fits again, a small one does not', () => {
  const { cache, drive } = rig();
  drive(0, 0, 0); drive(0, 0, .08);
  assert.equal(cache.fits, 1);
  drive(0, 0, .5);
  assert.equal(cache.fits, 2);
});

test('a nearer reach, another window or another quality level fits again, at the texels the view has then', () => {
  const { cache, drive, view, sun, lens } = rig({ distance: 140 });
  const texel = drive(0, 0);
  view.distance = 45; drive(0, 0);
  assert.equal(cache.fits, 2, 'the reach came in');
  assert.ok(cache.region.texel < texel * .5);
  lens.aspect = 1; lens.updateProjectionMatrix(); drive(0, 0);
  assert.equal(cache.fits, 3, 'a narrower window');
  const before = drive(0, 0);
  cache.setMapSize(1024); drive(0, 0);
  assert.equal(cache.fits, 4, 'the map of another level');
  assert.equal(sun.shadow.mapSize.x, 1230);
  assert.ok(Math.abs(cache.region.texel / before - 2) < .01);
  drive(0, 0, 0); assert.equal(cache.fits, 4);
});

test('the sun running over the sky is followed every frame, and kept again once it stops', () => {
  const { cache, drive, toSun, sun } = rig();
  drive(0, 0);
  const turnBy = angle => toSun.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
  const direction = () => sun.position.clone().sub(sun.target.position);
  for (let frame = 0; frame < 5; frame++) {
    turnBy(.004); drive(0, 0);
    assert.ok(direction().angleTo(toSun) < 1e-9, 'lighting and shadows turn with it, frame by frame');
    assert.equal(cache.turning, true);
  }
  assert.equal(cache.fits, 6);
  drive(0, 0);
  assert.equal(cache.turning, false); assert.equal(cache.fits, 6, 'still: nothing to fit again');
  assert.equal(cache.drawn, false, 'and drawn and kept again from the frame it stopped');
});

for (const [going, speed, few, many, reach] of [['standing still', 0, 200, 60 * 25, .13], ['driving', 20, 20, 60 * 5, .6]]) test(`at the clock's own pace the light steps by less than can be seen, ${going}`, () => {
  const { cache, drive, toSun, sun, car } = rig(), axis = new THREE.Vector3(0, .59, -.81).normalize();
  cache.speed = speed; drive(0, 0);
  // (a minute of the usual day at 60 Hz, near its fastest)
  let fits = cache.fits, held = sun.position.clone().sub(sun.target.position), most = 0;
  for (let frame = 0; frame < 3600; frame++) {
    toSun.applyAxisAngle(axis, .0065 / 60); drive(0, 0);
    assert.equal(cache.turning, false);
    const now = sun.position.clone().sub(sun.target.position), tip = 10 * Math.hypot(now.x / now.y - held.x / held.y, now.z / now.y - held.z / held.y);
    most = Math.max(most, tip); held = now;
  }
  fits = cache.fits - fits;
  assert.ok(fits > few && fits < many, `${fits} redraws in a minute`);
  assert.ok(most > 0 && most < cache.region.texel * reach, `a shadow's tip moves ${most.toFixed(3)} m a step`);
  // The texels are laid from near the car, so a step hardly moves them under the streets there
  drive(1500, -900); toSun.applyAxisAngle(axis, .003); drive(1500, -900);
  assert.ok(Math.hypot(cache.anchor.x - car.x, cache.anchor.z - car.z) < 61);
});

test('the view\'s shadows wavering by their rounding are no new map', () => {
  const { cache, drive, lens } = rig();
  drive(0, 0);
  for (const fov of [50.02, 49.98, 50.01]) { lens.fov = fov; lens.updateProjectionMatrix(); drive(0, 0); }
  assert.equal(cache.fits, 1);
  lens.fov = 56; lens.updateProjectionMatrix(); drive(0, 0);
  assert.equal(cache.fits, 2, 'a wider lens is');
});

test('something knocked or put back redraws the kept shadows only if it lies in their region', () => {
  const statics = new StaticShadows(), lens = new THREE.OrthographicCamera(-50, 50, 50, -50, 0, 200);
  lens.position.set(0, 100, 0); lens.lookAt(0, 0, 0); lens.updateMatrixWorld();
  statics.frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(lens.projectionMatrix, lens.matrixWorldInverse));
  const at = (mesh, x) => { mesh.position.set(x, 0, 0); mesh.updateMatrixWorld(); statics.hold(mesh); statics.dirty = false; return mesh; };
  const box = new THREE.BoxGeometry(2, 2, 2);
  const merged = at(new THREE.Mesh(box.clone()), 0), far = at(new THREE.Mesh(box.clone()), 400);
  merged.geometry.computeBoundingSphere(); far.geometry.computeBoundingSphere();
  shadowChanged(far); assert.equal(statics.dirty, false, 'put back 400 m off');
  shadowChanged(merged); assert.equal(statics.dirty, true, 'knocked inside');
  // An instanced mesh by its instances' bounds, and anywhere while those are unknown
  const lamps = at(new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), 2), 0);
  lamps.setMatrixAt(0, new THREE.Matrix4().makeTranslation(300, 0, 0)); lamps.setMatrixAt(1, new THREE.Matrix4().makeTranslation(320, 0, 0));
  shadowChanged(lamps); assert.equal(statics.dirty, true, 'bounds not known yet');
  statics.dirty = false; lamps.computeBoundingSphere();
  shadowChanged(lamps); assert.equal(statics.dirty, false, 'its instances 300 m off');
  lamps.setMatrixAt(1, new THREE.Matrix4().makeTranslation(10, 0, 0)); lamps.computeBoundingSphere();
  shadowChanged(lamps); assert.equal(statics.dirty, true, 'one of them in the region');
});

test('switched off, it fits as fitSunShadow every frame and nothing is cached', () => {
  const { sun, lens, cache, drive, scene } = rig({ enabled: false });
  const plain = new THREE.DirectionalLight(); plain.shadow.mapSize.set(2048, 2048);
  for (const z of [0, .5, 1]) {
    drive(0, z);
    plain.position.set(0, 0, z).add(new THREE.Vector3(-150, 210, 110)); plain.target.position.set(0, 0, z);
    fitSunShadow(lens, plain, 0, 0, 100);
    assert.deepEqual(extent(sun.shadow.camera), extent(plain.shadow.camera));
  }
  assert.equal(StaticShadows.of(scene).cached, false);
  assert.equal(shadowFade.z, 0, 'the map\'s own edge fades');
  assert.equal(cache.fits, 0);
  // and so with no room for the margin past the largest texture
  const tight = rig();
  tight.cache.renderer = { capabilities: { maxTextureSize: 2048 } };
  tight.drive(0, 0);
  assert.equal(tight.cache.live, false); assert.equal(tight.sun.shadow.mapSize.x, 2048);
  tight.cache.renderer = { capabilities: { maxTextureSize: 4096 } };
  tight.drive(0, 0);
  assert.equal(tight.cache.live, true); assert.equal(tight.sun.shadow.mapSize.x, 2458);
});

test('the widest map keeps its texels, the margin made of more, and its color is a byte a texel', () => {
  const { sun, cache, drive, fitPlain } = rig({ size: 4096, distance: 140 });
  const texel = drive(0, 0);
  assert.equal(sun.shadow.mapSize.x, 4916, 'a fifth wider each way');
  assert.equal(cache.viewSize.x, 4096);
  assert.ok(Math.abs(texel / fitPlain() - 1) < 1e-9, 'at the texels it had');
  // Without the cache the level's own map
  const off = rig({ size: 4096, distance: 140, enabled: false });
  off.drive(0, 0);
  assert.equal(off.sun.shadow.mapSize.x, 4096);
  // The map three is given: its depth as three's own, its color one channel of bytes
  const renderer = { shadowMap: { type: THREE.PCFShadowMap }, state: { buffers: { depth: { getReversed: () => false } } } };
  const map = createShadowMap(renderer, 1230), depth = map.depthTexture;
  assert.deepEqual([map.width, map.height, map.texture.format, map.texture.type], [1230, 1230, THREE.RedFormat, THREE.UnsignedByteType]);
  assert.deepEqual([depth.isDepthTexture, depth.format, depth.type, depth.compareFunction, depth.minFilter, depth.magFilter, depth.image.width],
    [true, THREE.DepthFormat, THREE.UnsignedShortType, THREE.LessEqualCompare, THREE.LinearFilter, THREE.LinearFilter, 1230]);
  map.dispose();
  assert.equal(createShadowMap(renderer, 1024, '999'), null, 'another three makes its own');
  assert.equal(createShadowMap({ shadowMap: { type: THREE.VSMShadowMap } }, 1024), null);
  assert.equal(createShadowMap({}, 1024), null);
});

test('the gate draws what the view needs at once, the rest of the region a batch a frame, and copies them back otherwise', () => {
  const { scene, sun, cache, drive } = rig();
  const statics = StaticShadows.of(scene);
  drive(0, 0);
  const { view, region } = cache, box = new THREE.BoxGeometry();
  // (a meter box at a point of the light's frame, halfway into its depth)
  const at = (x, y) => { const mesh = new THREE.Mesh(box); mesh.castShadow = true; mesh.position.set(x, y, -(region.near + region.far) / 2).applyMatrix4(sun.shadow.camera.matrixWorld); mesh.updateMatrixWorld(); return mesh; };
  const middle = (view.bottom + view.top) / 2;
  const wall = at((view.left + view.right) / 2, middle), lamp = at((view.right + region.right) / 2, middle), far = at(region.right + 50, middle), resident = at(view.left + 5, middle);
  const block = new THREE.Group(); block.add(wall, lamp, far, resident); scene.add(block);
  for (const mesh of [wall, lamp, far]) statics.hold(mesh);
  assert.equal(scene.children[0], cache.gate, 'the gate is the first thing the sun\'s pass comes to');
  const calls = [], passes = [];
  cache.renderer = { shadowMap: { render(lights, root) { passes.push(root.children.map(mesh => [mesh, mesh.castShadow])); } } };
  let fresh = 'fresh', works = true;
  cache.copy = { prepare: () => fresh, save: () => { calls.push('save'); return works; }, restore: (...rect) => { calls.push(rect.length ? rect : 'restore'); return works; },
    drawOver(draw) { calls.push('over'); draw(); } };
  sun.shadow.map = { width: 2458, height: 2458, dispose() {} };
  assert.equal(wall.castShadow, false, 'cached');
  // (three's pass sets the sun's matrices and frustum as it starts)
  const pass = () => { sun.shadow.updateMatrices(sun); cache.beforeCasters(); };
  pass();
  assert.deepEqual(passes.pop(), [[wall, true]], 'what never moves and the view needs, drawn');
  assert.deepEqual(calls.splice(0), ['save']); assert.deepEqual(cache.pending, [lamp], 'the rest of the region next');
  assert.ok(!lamp.intersectsFrustum(sun.shadow.getFrustum()) && wall.intersectsFrustum(sun.shadow.getFrustum()), 'what moves is drawn only where the view\'s shadows are');
  assert.ok(lamp.intersectsFrustum(statics.frustum) && !far.intersectsFrustum(statics.frustum), 'changes count over the whole region');
  fresh = 'kept';
  pass();
  assert.deepEqual(passes.pop(), [[lamp, true]]); assert.deepEqual(calls.splice(0), ['restore', 'over', 'save']);
  pass(); pass();
  const [first, second] = calls.splice(0); assert.equal(passes.length, 0);
  assert.deepEqual(first, second); assert.ok(first[0] > 150 && first[2] < 2308 && first[2] - first[0] > 2048, 'only where the shadows of the view are');
  // Hidden from the sun, a block is not drawn
  block.visible = false; statics.changed(); pass();
  assert.deepEqual(passes.pop(), []); assert.deepEqual(calls.splice(0), ['save']);
  block.visible = true;
  drive(0, 200); pass();
  assert.equal(passes.length, 1, 'a new region'); assert.deepEqual(calls.splice(0), ['save']);
  fresh = 'fresh'; pass();
  assert.equal(passes.length, 2, 'a new copy holds nothing'); calls.length = 0;
  // A copy that fails: all of them drawn this time, and left to three from then on
  fresh = 'kept'; works = false; pass();
  assert.equal(calls.length, 1); assert.deepEqual(passes.pop(), [[wall, true], [lamp, true], [far, true]]);
  assert.equal(statics.cached, false); assert.equal(wall.castShadow, true);
  drive(0, 200); assert.equal(cache.live, false); assert.equal(shadowFade.z, 0);
  assert.equal(sun.shadow.mapSize.x, 2048, 'the map of the level again');
});

test('the world holds what never moves, its residents aside, and says when it changes', async () => {
  const { CitydriverWorld } = await import('../src/world/citydriver-world.js');
  const { journeyStart } = await import('../src/world/city-route.js');
  const scene = new THREE.Scene(), world = new CitydriverWorld(scene), statics = StaticShadows.of(scene);
  try {
    const start = journeyStart();
    world.update(start.s, start.u, { skyline: false });
    while (world.pending.length) world.update(start.s, start.u, { skyline: false });
    const chunks = [...world.chunks.values()], people = chunks.map(chunk => chunk.peopleMesh).filter(Boolean);
    for (const chunk of chunks) for (const mesh of chunk.group.children) assert.equal(statics.held(mesh), mesh !== chunk.peopleMesh, mesh.name);
    assert.ok(people.length > 2, 'residents about');
    const walls = world.staticGroup.children.filter(mesh => mesh.castShadow);
    assert.ok(walls.length && walls.every(mesh => statics.held(mesh)));
    // Cached, three's own pass sees only what moves
    const casting = chunks.flatMap(chunk => chunk.group.children).filter(mesh => mesh.castShadow);
    statics.cached = true;
    assert.deepEqual(chunks.flatMap(chunk => chunk.group.children).filter(mesh => mesh.castShadow), people);
    statics.drawing = true;
    assert.deepEqual(chunks.flatMap(chunk => chunk.group.children).filter(mesh => mesh.castShadow && !people.includes(mesh)).length, casting.length - people.length);
    statics.drawing = statics.cached = false;
    // A knocked lamp, low detail, and a chunk leaving: drawn again, unless that is outside the region held
    const lamp = chunks.flatMap(chunk => chunk.features.colliders).find(c => c.prop?.ready && c.prop.pieces.some(piece => piece.kind === 'lamp'));
    statics.dirty = false; lamp.prop.hide(true); assert.equal(statics.dirty, true, 'knocked'); lamp.prop.hide(false);
    statics.dirty = false; world.setShadowDetail(false); assert.equal(statics.dirty, true, 'low detail'); world.setShadowDetail(true);
    const region = (x, z) => {
      const sun = new THREE.OrthographicCamera(-100, 100, 100, -100, 0, 2000);
      sun.position.set(x, 1000, z); sun.up.set(0, 0, -1); sun.lookAt(x, 0, z); sun.updateMatrixWorld();
      return new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse));
    };
    const chunk = chunks[0], middle = new THREE.Vector3(chunk.east + 80, 0, -chunk.start - 80);
    statics.frustum = region(middle.x + 5000, middle.z); statics.dirty = false;
    world.castersMoved(chunk); assert.equal(statics.dirty, false, 'far from the region');
    statics.frustum = region(middle.x, middle.z);
    world.castersMoved(chunk); assert.equal(statics.dirty, true, 'in it');
  } finally { world.dispose(); }
});

test('a new map is drawn once even while there are no shadows', () => {
  const { cache } = rig();
  cache.renderer.shadowMap = { autoUpdate: false, needsUpdate: false };
  cache.setMapSize(2048); assert.equal(cache.renderer.shadowMap.needsUpdate, false, 'the same size is the same map');
  cache.setMapSize(1024); assert.equal(cache.renderer.shadowMap.needsUpdate, true);
});
