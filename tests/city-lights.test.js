import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CitydriverWorld } from '../src/world/citydriver-world.js';
import { POINT_BYTES, LAMP_FADE, DEPTH_BIAS, BIAS_MOST, pointKind } from '../src/world/city-lights.js';
import { NightLighting } from '../src/night-lighting.js';
import { cellLit } from '../src/surface/light-map.js';
import { ROOM_FADE, cityRing } from '../src/world/city-glass.js';
import { boatModels } from '../src/world/city-assets.js';
import { journeyStart, WATER_LEVEL } from '../src/world/city-route.js';
import { WEATHERS, stillState } from '../src/world/city-weather.js';
import { PlayerFog } from '../src/player-fog.js';
import { CITY, CITY_CELL } from '../src/world/city.js';

const scene = new THREE.Scene(), world = new CitydriverWorld(scene), start = journeyStart();
world.update(start.s, start.u);
while (world.pending.length) world.update(start.s, start.u);
world.far.buildAll();
const lights = world.lights, car = new THREE.Object3D();
test.after(() => world.dispose());
car.position.set(start.u, 24, -start.s);
lights.update(car, { lamps: 0, windowGlow: 0 });
const points = (...kinds) => [...lights.tiles.values()].flatMap(tile => {
  const position = tile.points.geometry.attributes.position.array, facing = tile.points.geometry.attributes.facing.array, found = [];
  for (let n = 0; n < position.length / 3; n++) if (kinds.includes(pointKind(facing[n * 4 + 2]))) found.push({ tile, n, x: position[n * 3], y: position[n * 3 + 1], z: position[n * 3 + 2] });
  return found;
});
// (a block's lit panes draw with its glass, after it)
const litPanes = chunk => chunk.group.children.filter(mesh => mesh.isInstancedMesh && (mesh.name.endsWith('distant-lit') || mesh.userData.rooms !== undefined));
// How far the nearest of `list` is from a point
function nearestOf(list) {
  const near = new Map(), key = (x, z) => `${Math.round(x)},${Math.round(z)}`;
  for (const p of list) {
    if (!near.has(key(p.x, p.z))) near.set(key(p.x, p.z), []);
    near.get(key(p.x, p.z)).push(p);
  }
  return ({ x, y, z }) => {
    let best = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const p of near.get(key(x + dx, z + dz)) ?? []) {
      best = Math.min(best, Math.hypot(p.x - x, p.y - y, p.z - z));
    }
    return best;
  };
}

test('every street lamp is a point at the head the detailed chunks light', () => {
  const lamps = points('lamp'), nearest = nearestOf(lamps);
  let lit = 0, missed = 0;
  for (const chunk of world.chunks.values()) for (const lamp of chunk.features.lamps) {
    const gap = nearest(lamp);
    // (a venue's own forecourt lanterns are built with its grounds, not placed as street furniture)
    if (lamp.kind === 'lantern' && gap > .03) { missed++; continue; }
    assert.ok(gap < .03, `${lamp.kind} at ${lamp.x.toFixed(1)}, ${lamp.z.toFixed(1)} is ${gap.toFixed(3)} m from its point`);
    lit++;
  }
  assert.ok(lit > 500 && missed <= lit * .02, `${lit} lamps matched, ${missed} venue lanterns`);
  // and every lamp in the city has one
  let pieces = 0;
  for (const list of world.furnitureByChunk.values()) for (const piece of list) pieces += piece.kind === 'median-lamp' ? 2 : ['lamp', 'lantern'].includes(piece.kind);
  assert.equal(lamps.length, pieces);
});

test('every skyline block\'s lit panes are points at their centers', () => {
  const nearest = nearestOf(points('room', 'own', 'mast')), matrix = new THREE.Matrix4(), centre = new THREE.Vector3();
  let panes = 0;
  assert.equal(world.distantPending.length, 0, 'every skyline block is built');
  for (const chunk of world.distant.values()) for (const mesh of litPanes(chunk)) for (let i = mesh.userData.rooms ?? 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix); centre.setFromMatrixPosition(matrix).add(chunk.group.position);
    assert.ok(nearest(centre) < .002, `pane ${i} of block ${chunk.index}`);
    panes++;
  }
  assert.ok(panes > 2000, `${panes} lit panes`);
  assert.equal(points('room', 'own', 'mast').length, panes);
  assert.ok(points('mast').length, 'and a mast\'s red lamps, which blink');
  const lamps = points('lamp', 'anchor').length - world.harbour.boats.length, windows = panes + points('sign').length;
  assert.deepEqual(lights.counts, { lamps, windows, tiles: lights.tiles.size, bytes: (lamps + windows) * POINT_BYTES });
  // A block built again replaces its windows, not adds to them
  const chunk = [...world.distant.values()].find(c => litPanes(c).length);
  lights.add(chunk); lights.update(car, { lamps: 1, windowGlow: 1 });
  assert.equal(points('room', 'own', 'mast').length, panes);
});

test('the lights are tiled, each tile bounded round its points, one draw each', () => {
  // (as many as an island 4 km long needs)
  assert.ok(lights.tiles.size >= 6 && lights.tiles.size <= 24, `${lights.tiles.size} tiles`);
  // (a lot is its middle's cell's, however far it reaches past it: how far
  // the lots of each tile's cells reach out of their cells)
  const reach = new Map();
  for (const [key, lots] of world.lotsByChunk) {
    const [ix, iz] = key.split(',').map(Number), tile = `${Math.floor(ix / 6)},${Math.floor(iz / 6)}`;
    for (const lot of lots) for (const p of lot.polygon) reach.set(tile, Math.max(reach.get(tile) ?? 0, ix * CITY_CELL - p.x, p.x - (ix + 1) * CITY_CELL, iz * CITY_CELL - p.y, p.y - (iz + 1) * CITY_CELL));
  }
  for (const tile of lights.tiles.values()) {
    const { points: object } = tile, geometry = object.geometry, sphere = geometry.boundingSphere, position = geometry.attributes.position.array;
    assert.ok(object.isPoints && object.material === lights.material && object.parent === lights.group);
    assert.equal(object.userData.ambientOcclusion, false);
    const [tx, tz] = tile.key.split(',').map(Number), span = 6 * CITY_CELL, p = new THREE.Vector3(), margin = Math.max(40, (reach.get(tile.key) ?? 0) + 5);
    // (but for the boats that go about, last in it: a tile with any is drawn for them too)
    const afloat = lights.boats.get(tile.key) ?? [];
    assert.equal(object.frustumCulled, !afloat.length);
    for (let n = 0; n < position.length / 3 - afloat.length; n++) {
      p.fromArray(position, n * 3);
      assert.ok(p.distanceTo(sphere.center) <= sphere.radius + 1e-3);
      // (its cells' squares, give or take a lamp's arm or a building over its lot line: 21.4 m on seed 42,
      // or its cells' lots: up to 57 m past their cell downtown on seed 1065425237)
      assert.ok(p.x > tx * span - margin && p.x < (tx + 1) * span + margin && -p.z > tz * span - margin && -p.z < (tz + 1) * span + margin, `${tile.key}: ${p.x}, ${p.z}`);
    }
    assert.ok(sphere.radius < span, 'a tile is no bigger than its cells');
    if (!afloat.length) continue;
    lights.cull({ intersectsSphere: () => false, containsPoint: () => false }); assert.equal(object.visible, false);
    lights.cull({ intersectsSphere: () => false, containsPoint: ({ x, z }) => x === afloat[0].x && z === afloat[0].z }); assert.equal(object.visible, true);
  }
});

test('nothing shows by day, the windows come on at dusk and the lamps with the night', () => {
  for (const id of Object.keys(WEATHERS)) for (const hour of [12, 18.3, 19.3, 23]) {
    const state = stillState(id, hour);
    lights.update(car, state);
    if (hour === 12 && ['clear', 'cloudy', 'overcast', 'snow'].includes(id)) assert.equal(lights.group.visible, false, `${id}: no draws at all`);
    if (!lights.group.visible) continue;
    assert.ok(state.lamps > 0 ? lights.strength.x > 0 : lights.strength.x === 0, id);
    assert.ok(lights.strength.y < 2.1 * (state.windowGlow ** 2 + .01), `${id}: windows follow windowGlow squared`);
  }
  lights.update(car, stillState('clear', 18.75));
  assert.ok(lights.group.visible && lights.strength.x === 0 && lights.strength.y > 0, 'golden hour: faint windows, no lamps');
  lights.update(car, { lamps: 1, windowGlow: 1 });
  assert.ok(lights.group.visible && lights.strength.x > 0 && lights.strength.y > 0);
});

test('the points fade with the fog\'s own haze, sized for the viewport each is drawn in, and sit out the AO prepass', () => {
  const fog = new PlayerFog('#222c44'), renderer = { getCurrentViewport: target => target.set(0, 0, 1832, 1920) };
  const tile = [...lights.tiles.values()][0], geometry = tile.points.geometry, uniforms = lights.material.uniforms;
  tile.points.onBeforeRender(renderer, { fog }, null, geometry, lights.material);
  assert.equal(uniforms.hazeRange.value, fog.range);
  assert.equal(uniforms.hazeHeight.value, fog.height);
  assert.equal(uniforms.hazeMist.value, fog.mist);
  assert.equal(uniforms.hazeOrigin.value, fog.origin);
  assert.equal(uniforms.viewHeight.value, 1920);
  assert.equal(geometry.drawRange.count, Infinity);
  assert.match(lights.material.vertexShader, /hazeAmount\(offset, hazeRange, hazeHeight, hazeMist\)/);
  // A point is drawn a few steps of depth nearer than it stands, and never more meters than BIAS_MOST:
  // as the shader works it out, for the page's near planes and a headset's
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, .5, 6000), at = new THREE.Vector3(), step = 2 ** -23;
  assert.match(lights.material.vertexShader, /float pull = min\(0\.0000006000 \* ahead \* ahead \/ abs\(projectionMatrix\[3\]\[2\]\), 8\.0\);/);
  // (only in front of the eye: the pull scales a point toward the eye, and one behind it would be turned round into the view)
  assert.match(lights.material.vertexShader, /float ahead = -mvPosition\.z;/); assert.match(lights.material.vertexShader, /if \(projectionMatrix\[3\]\[3\] < 0\.5 && ahead > 0\.001\)/);
  assert.match(lights.material.vertexShader, /mvPosition\.xyz \* \(1\.0 - pull \/ ahead\)/);
  for (const near of [.1, .2, .5]) for (const depth of [150, 400, 1000, 2000, 3000, 5000]) {
    camera.near = near; camera.updateProjectionMatrix();
    const p32 = Math.abs(camera.projectionMatrix.elements[14]), pull = Math.min(DEPTH_BIAS * depth * depth / p32, BIAS_MOST);
    assert.ok(pull <= BIAS_MOST && pull > 0);
    const ndc = d => at.set(0, 0, -d).applyMatrix4(camera.projectionMatrix).z, steps = (ndc(depth) - ndc(depth - pull)) / step;
    // (five steps where the limit is not reached, and still more than one at 3 km with the nearest plane)
    if (pull < BIAS_MOST) assert.ok(Math.abs(steps - DEPTH_BIAS / step) < .05, `near ${near}, ${depth} m: ${steps.toFixed(2)} steps`);
    else assert.ok(steps > (depth <= 3000 ? 1 : .4), `near ${near}, ${depth} m: ${steps.toFixed(2)} steps for ${pull} m`);
  }
  assert.ok(lights.material.blending === THREE.AdditiveBlending && lights.material.depthTest && !lights.material.depthWrite && !lights.material.fog && !lights.material.toneMapped);
  tile.points.onBeforeRender(renderer, { fog }, null, geometry, new THREE.MeshDepthMaterial());
  assert.ok(geometry.drawRange.count < 0, 'no draw in another material');
  tile.points.onBeforeRender(renderer, { fog }, null, geometry, lights.material);
  assert.equal(geometry.drawRange.count, Infinity);
  // A stand-in compiles the program behind the loading screen
  const [standIn] = lights.warmupObjects();
  assert.ok(standIn.isPoints && standIn.material === lights.material);
  for (const name of ['position', 'light', 'facing']) assert.equal(standIn.geometry.attributes[name].itemSize, geometry.attributes[name].itemSize);
});

test('a knocked down lamp goes dark until it is put back', () => {
  lights.update(car, { lamps: 1, windowGlow: 1 });
  const lamp = [...world.chunks.values()].flatMap(chunk => chunk.features.lamps).find(lamp => lamp.kind === 'lamp' && lamp.item?.render);
  const point = points('lamp').find(p => Math.hypot(p.x - lamp.x, p.y - lamp.y, p.z - lamp.z) < .03);
  const light = point.tile.points.geometry.attributes.light, color = [...light.array.slice(point.n * 4, point.n * 4 + 4)];
  assert.ok(color[0] > 0);
  lamp.item.render.hidden = true; world.lampRevision++;
  lights.update(car, { lamps: 1, windowGlow: 1 });
  assert.deepEqual([...light.array.slice(point.n * 4, point.n * 4 + 4)], [0, 0, 0, color[3]]);
  lamp.item.render.hidden = false; world.lampRevision++;
  lights.update(car, { lamps: 1, windowGlow: 1 });
  assert.deepEqual([...light.array.slice(point.n * 4, point.n * 4 + 4)], color);
});

test('a frame\'s update is a few assignments', () => {
  lights.update(car, { lamps: 1, windowGlow: 1 });
  const runs = 20000, began = performance.now();
  for (let i = 0; i < runs; i++) lights.update(car, i & 1 ? 1 : .8, .9);
  const each = (performance.now() - began) / runs * 1000;
  assert.ok(each < 5, `${each.toFixed(2)} us`);
});

test('a lamp\'s halo and its point hand over to each other, and a room\'s pane and its point', () => {
  const night = new NightLighting(new THREE.Scene()), halo = night.halos.material.vertexShader, { vertexShader } = lights.material;
  night.dispose();
  // One span for both: what the one loses the other gains
  const [from, to] = LAMP_FADE;
  assert.match(vertexShader, new RegExp(`smoothstep\\(${from}\\.0, ${to}\\.0, along\\)`));
  const [, share, reach] = halo.match(/aim\.z > 0\.45 \? [\d.]+ : ([\d.]+);\s[^;]*reach \* ([\d.]+), reach, length/) ?? [];
  assert.ok(Math.abs(share * reach - from) < .01 && Number(share) === to, `the halo goes from ${share * reach} to ${share} m`);
  // (and the light in the air spreads both alike)
  assert.equal(lights.material.uniforms.air, night.halos.material.uniforms.air);
  // The panes dim over the last of the ring of blocks that draw them, inside the last cell line it surely reaches
  assert.deepEqual(cityRing.value.toArray(), [start.u, -start.s, world.near * CITY_CELL, world.radius * CITY_CELL]);
  assert.equal(lights.material.uniforms.cityRing, cityRing);
  const glass = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>\n#include <tonemapping_fragment>' };
  world.materials.glass.onBeforeCompile(glass);
  const ring = /float pastRing[^}]+}/;
  assert.equal(glass.uniforms.cityRing, cityRing); assert.equal(glass.vertexShader.match(ring)[0], vertexShader.match(ring)[0]);
  assert.ok(Number(vertexShader.match(/pastRing[^}]+smoothstep\( from, ([\d.]+)/)[1]) < 1);
  for (const shader of [glass.vertexShader, vertexShader]) assert.match(shader, new RegExp(`cityRing\\.xy, cityRing\\.z, ${ROOM_FADE.toFixed(2)}`));
});

test('the big signs glow on as points once their blocks are far off, and boats at their moorings carry a light', () => {
  const signs = points('sign');
  assert.ok(signs.length > 200, `${signs.length} signs`);
  // Each stands on the board its furnished block has there
  let found = 0;
  const matrix = new THREE.Matrix4(), centre = new THREE.Vector3(), nearest = nearestOf(signs);
  for (const chunk of world.chunks.values()) for (const mesh of chunk.group.children) if (mesh.name.endsWith('shop-signs')) for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix); centre.setFromMatrixPosition(matrix).add(chunk.group.position).add(mesh.position);
    if (nearest(centre) < .02) found++;
  }
  assert.ok(found > 10, `${found} of them round the car`);
  const boats = [...world.furnitureByChunk].flatMap(([key, list]) => list.filter(piece => piece.kind === 'boat' && piece.model !== 'launch').map(piece => ({ key, ...piece })));
  const lit = points('anchor'), at = nearestOf(lit), afloat = world.harbour.boats;
  assert.equal(lit.length, boats.length + afloat.length);
  // (those under way take theirs with them)
  world.harbour.update(77); lights.update(car, { lamps: 1, windowGlow: 1 });
  const carried = nearestOf(points('anchor'));
  for (const { x, z, model } of afloat) assert.ok(carried({ x, y: WATER_LEVEL + new THREE.Box3().setFromBufferAttribute(boatModels[model].detail.attributes.position).max.y, z }) < .01, `the ${model} at ${x.toFixed(0)}, ${z.toFixed(0)}`);
  // (at the masthead, as the blocks' own model stands)
  let checked = 0;
  for (const chunk of world.distant.values()) for (const mesh of chunk.group.children) for (const [key, batch] of Object.entries(mesh.userData.batches ?? {})) {
    const model = key.match(/^boat-(yacht|work)$/)?.[1];
    if (!model) continue;
    const p = boatModels[model].detail.attributes.position; let top = 0;
    for (let i = 1; i < p.count; i++) if (p.getY(i) > p.getY(top)) top = i;
    for (let i = 0; i < batch.length / 16; i++) {
      centre.fromBufferAttribute(p, top).applyMatrix4(matrix.fromArray(batch, i * 16)).add(chunk.group.position);
      assert.ok(at(centre) < 1.2, `${model} ${at(centre)} m from its light`); checked++;
    }
  }
  assert.ok(checked > 5, `${checked} boats`);
});

test('a cell\'s lights wait until something is drawn there, and then come on over a moment', () => {
  const fresh = new CitydriverWorld(new THREE.Scene()), own = fresh.lights, state = { lamps: 1, windowGlow: 1 }, now = performance.now;
  let clock = now.call(performance);
  performance.now = () => clock;
  try {
    // (as the loading screen leaves it)
    fresh.update(start.s, start.u, { skyline: false }); while (fresh.pending.length) fresh.update(start.s, start.u, { skyline: false });
    fresh.update(start.s, start.u, { skyline: 'near' }); own.update(car, state);
    const { data } = own.lit.image, shown = cell => Boolean(fresh.chunks.has(cell.key) || fresh.distant.get(cell.key)?.group.parent || [...fresh.far.tiles.values()].some(tile => tile.shown && tile.cells.some(({ key }) => key === cell.key)));
    const cells = [...own.cells.values()].filter(cell => cell.at >= 0);
    assert.equal(cellLit.map.value, own.lit); assert.equal(cells.length, data.length);
    const check = () => { let lit = 0; for (const cell of cells) { if (data[cell.at]) { lit++; assert.ok(shown(cell), `${cell.key} is lit and nothing is drawn there`); } } return lit; };
    const first = check();
    assert.ok(first > 20 && first < cells.length / 2, `${first} of ${cells.length} cells lit at the start`);
    assert.ok([...own.cells.values()].every(cell => !data[cell.at] || data[cell.at] === 255), 'and those at once: the title does not fade its lights in');
    let built = 0, most = 0; const build = own.build; own.build = function () { built += this.dirty.size; return build.call(this); };
    let was = data.slice();
    for (let frame = 0; frame < 4000 && (own.waiting.size || own.easing.length); frame++) {
      // (the clock runs on inside a frame's budget, so that each does a little)
      let reads = 0; performance.now = () => clock + (reads++ >> 4) * .5;
      fresh.update(start.s, start.u, { budgetMs: 3 });
      performance.now = () => clock; clock += 16.7; own.update(car, state);
      check();
      for (let i = 0; i < data.length; i++) { assert.ok(data[i] >= was[i], 'none goes out again'); most = Math.max(most, data[i] - was[i]); }
      was = data.slice();
    }
    assert.equal(own.waiting.size, 0); assert.ok(data.every(value => value === 255));
    assert.ok(most < 24, `${most} of 255 in a frame`);
    // (a tile is made again as a far tile is shown, not for every block read)
    assert.ok(built <= fresh.far.tiles.size + 8, `${built} tiles made again for ${fresh.far.tiles.size} far tiles`);
  } finally { performance.now = now; fresh.dispose(); cellLit.map.value = lights.lit; }
});
