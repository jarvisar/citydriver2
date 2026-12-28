import { inTheAir, skylineRing } from '../src/world/resident.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CitydriverWorld, CityChunk } from '../src/world/citydriver-world.js';
import { CITY, CITY_CELL } from '../src/world/city.js';
import { journeyStart, ROAD_LEVEL, WATER_LEVEL, waterAt } from '../src/world/city-route.js';
import { residentWindow, setResidentWindow } from '../src/world/resident.js';
import { PlayerFog } from '../src/player-fog.js';
import { farTile } from '../src/world/city-far.js';
import { TRUSS_TOP } from '../src/world/city-streets.js';
import { cityRing } from '../src/world/city-glass.js';

// One world for the file, with the smallest ring of detail (Basic's): it
// leaves the most to the far city, and each move builds only nine chunks
const saved = residentWindow();
setResidentWindow({ cells: 1, skyline: 1 });
const scene = new THREE.Scene(), world = new CitydriverWorld(scene), far = world.far;
test.after(() => { world.dispose(); setResidentWindow(saved); });

const goTo = (s, u) => { world.update(s, u); while (world.pending.length) world.update(s, u); };
// A cell's skyline chunk: the world's while it keeps one (see streamSkyline), else one built for the test
const skylines = new Map();
const skylineChunk = cell => world.distant.get(cell.key) ?? skylines.get(cell.key) ?? skylines.set(cell.key, new CityChunk(world, cell.ix, cell.iz, true)).get(cell.key);
test.after(() => { for (const chunk of skylines.values()) chunk.dispose(); });
const cheb = (a, b) => Math.max(Math.abs(a.ix - b.ix), Math.abs(a.iz - b.iz));

function triangleArea(p, o) {
  const ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2], wx = p[o + 6] - p[o], wy = p[o + 7] - p[o + 1], wz = p[o + 8] - p[o + 2];
  const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, twice = Math.hypot(nx, ny, nz);
  return { area: twice / 2, up: twice ? ny / twice : 0 };
}
// A mesh's corners as its triangles use them, three a triangle
const corners = mesh => mesh.geometry.toNonIndexed().attributes;
// The triangles a tile draws now, as [first, last) ranges of triangles
const drawn = tile => tile.mesh?.visible ? tile.geometry.groups.map(group => [group.start / 3, (group.start + group.count) / 3]) : [];
const draws = (tile, first, count) => count > 0 && drawn(tile).some(([a, b]) => a <= first && first + count <= b);
const drawsAny = (tile, first, count) => count > 0 && drawn(tile).some(([a, b]) => a < first + count && first < b);

test('the far city builds nothing without a frame budget, and only the streets are drawn past the ring meanwhile', () => {
  const start = journeyStart();
  goTo(start.s, start.u);
  assert.equal(world.distant.size, (CITY.ix1 - CITY.ix0 + 1) * (CITY.iz1 - CITY.iz0 + 1));
  for (const tile of far.tiles.values()) assert.ok(!tile.built && !tile.mesh, `${tile.key} built on an infinite deadline`);
  assert.equal(far.group.children.length, 0);
  // (skyline chunks only in their ring: every one in view would be a thousand draws a frame)
  const cell = world.centerCell;
  for (const chunk of world.distant.values()) assert.equal(Boolean(chunk.group.parent) && chunk.group.visible, !world.chunks.has(chunk.index) && cheb(chunk, cell) <= world.near, chunk.index);
  for (const mesh of world.staticGroup.children) assert.ok(mesh.visible, `${mesh.name} hidden before the far city stands in for it`);
});

test('the far city builds within a frame\'s budget and shows one new tile a frame at most', () => {
  const start = journeyStart(), cell = world.centerCell;
  far.update(cell, world.near, performance.now() + 1e9);
  const built = [...far.tiles.values()].filter(tile => tile.built).length;
  assert.equal(built, far.tiles.size, 'everything built in a long budget');
  let shown = [...far.tiles.values()].filter(tile => tile.shown).length;
  assert.ok(shown <= 1, `${shown} tiles shown in one frame`);
  // (it comes up out of the ground over a moment)
  const first = [...far.tiles.values()].find(tile => tile.shown), now = performance.now, began = first.since;
  try {
    const up = [0, .1, .4, .8, 2].map(seconds => { performance.now = () => began + seconds * 1000; far.cull(null, null); return first.mesh.matrixWorld.elements[5]; });
    assert.ok(up[0] < .01 && up.every((y, i) => !i || y > up[i - 1] || y === 1) && up.at(-1) === 1, up.join(' '));
    assert.ok(Math.abs(first.mesh.matrixWorld.elements[13]) < 1e-9); assert.equal(far.rising.length, 0);
  } finally { performance.now = now; first.fresh = 1; first.mesh.frustumCulled = false; }
  for (let frame = 0; frame < 80 && shown < far.tiles.size; frame++) {
    world.update(start.s, start.u, { budgetMs: 4 });
    const now = [...far.tiles.values()].filter(tile => tile.shown).length;
    assert.ok(now - shown <= 1, `${now - shown} tiles shown in one frame`);
    shown = now;
  }
  assert.equal(shown, far.tiles.size);
  // The car never moved: the skyline chunks past the ring went as their tiles were built
  assert.ok(world.distant.size <= (2 * (world.near + 1) + 1) ** 2, `${world.distant.size} skyline chunks kept`);
  assert.ok(world.distant.has(world.center));
});

test('every cell of the city is drawn by exactly one tier, wherever the player is', () => {
  const start = journeyStart(), corner = { s: CITY.iz0 * CITY_CELL + 40, u: CITY.ix0 * CITY_CELL + 40 }, middle = { s: 10, u: 10 };
  const edge = { s: (CITY.iz1 + 1) * CITY_CELL - 60, u: 0 }, east = { s: -200, u: (CITY.ix1 + 1) * CITY_CELL - 30 };
  let wholeTiles = 0;
  for (const at of [start, corner, middle, edge, east]) {
    goTo(at.s, at.u);
    const cell = world.centerCell, near = world.near;
    for (const tile of far.tiles.values()) {
      tile.cells.forEach((each, i) => {
        const range = tile.ranges[i], chunk = world.distant.get(each.key), detailed = world.chunks.get(each.key);
        const tiers = [detailed?.group.parent && detailed.group.visible, chunk?.group.parent && chunk.group.visible, draws(tile, range.start, range.count)].filter(Boolean).length;
        if (range.count) assert.equal(tiers, 1, `cell ${each.key} drawn by ${tiers} tiers from ${cell.key}`);
        else assert.ok(tiers <= 1);
        if (range.count) assert.equal(drawsAny(tile, range.start, range.count), cheb(each, cell) > near, `cell ${each.key} far from ${cell.key}`);
      });
      // The static ground hides exactly where the tile's own is drawn
      const whole = tile.cells.every(each => cheb(each, cell) > near);
      assert.equal(draws(tile, 0, tile.ground), whole && tile.ground > 0, `${tile.key} ground`);
      for (const mesh of world.staticGroup.children) {
        const key = mesh.geometry.userData.tile;
        if (key && `${key[0]},${key[1]}` === tile.key) assert.equal(mesh.visible, !whole, `${mesh.name} ${tile.key} from ${cell.key}`);
      }
      // A tile wholly in the far city is one draw
      if (whole && tile.triangles) { assert.equal(tile.geometry.groups.length, 1); assert.deepEqual(drawn(tile), [[0, tile.triangles]]); wholeTiles++; }
      else assert.ok(tile.geometry.groups.length <= 4, `${tile.geometry.groups.length} draws for ${tile.key}`);
    }
    // (the wide faces, paths and water always draw)
    for (const mesh of world.staticGroup.children) if (!mesh.geometry.userData.tile) assert.ok(mesh.visible, mesh.name);
  }
  assert.ok(wholeTiles > 100, `${wholeTiles} tiles wholly far`);
});

test('skyline chunks are kept only near their ring once the far city has their cells, and built again as it comes', () => {
  const start = journeyStart();
  goTo(start.s, start.u);
  const kept = () => {
    const cell = world.centerCell, keep = world.near + 1;
    for (let ix = CITY.ix0; ix <= CITY.ix1; ix++) for (let iz = CITY.iz0; iz <= CITY.iz1; iz++) {
      assert.equal(world.distant.has(`${ix},${iz}`), cheb({ ix, iz }, cell) <= keep, `skyline chunk ${ix},${iz} from ${cell.key}`);
    }
    assert.ok(world.distant.size <= (2 * keep + 1) ** 2);
    for (const tile of far.tiles.values()) for (const [key, chunk] of tile.chunks) assert.equal(world.distant.get(key), chunk, 'the far city holds no chunk the world let go');
  };
  kept();
  // A cell over, the next row is built already (it is kept a cell past the
  // ring). A jump further, on a frame with no time to build: the far city
  // draws the ring's new cells meanwhile
  const from = world.centerCell, over = { s: start.s, u: (from.ix + 4) * CITY_CELL + CITY_CELL / 2 };
  world.update(over.s, over.u, { budgetMs: 0 });
  const cell = world.centerCell;
  assert.equal(cell.ix, from.ix + 4);
  // (a chunk built already is shown one a frame the first time, its buffers going up then: see skylineShown)
  const ring = () => {
    let waiting = 0, unshown = 0;
    for (const tile of far.tiles.values()) tile.cells.forEach((each, i) => {
      const range = tile.ranges[i];
      if (!range.count || cheb(each, cell) > world.near || world.chunks.has(each.key)) return;
      const chunk = world.distant.get(each.key);
      if (chunk?.group.parent) assert.ok(!drawsAny(tile, range.start, range.count), `${each.key} is its skyline chunk's`);
      else { chunk ? unshown++ : waiting++; assert.ok(draws(tile, range.start, range.count), `${each.key} is the far city's until its skyline chunk is built and shown`); }
    });
    return { waiting, unshown };
  };
  const first = ring();
  assert.ok(first.waiting > 0, 'a new row of the ring was waiting to be built');
  assert.ok(first.unshown > 0, 'and chunks built already wait their turn to be shown');
  const shown = () => [...world.distant.values()].filter(chunk => chunk.group.parent).length;
  for (let frame = 0, before = shown(); frame < 6; frame++) {
    world.update(over.s, over.u, { budgetMs: 0 });
    assert.ok(shown() - before <= 1, 'one skyline chunk shown for the first time a frame');
    before = shown(); ring();
  }
  // then they are built in the frames' budgets, a step at a time, and take their cells
  let frames = 0;
  while ((world.pending.length || world.distantPending.length || world.distantBuilding) && frames++ < 4000) world.update(over.s, over.u, { budgetMs: 1 });
  assert.ok(frames > 1 && frames < 4000, `${frames} frames`);
  kept();
  for (const tile of far.tiles.values()) tile.cells.forEach((each, i) => {
    const range = tile.ranges[i];
    if (range.count && cheb(each, cell) <= world.near) assert.ok(!drawsAny(tile, range.start, range.count), `${each.key} left to its chunk`);
  });
  goTo(start.s, start.u);
  kept();
});

test('windows are left to their panes only as far out as there are blocks', () => {
  const start = journeyStart(), wide = residentWindow();
  goTo(start.s, start.u);
  const ring = () => cityRing.value.z / CITY_CELL;
  assert.equal(ring(), world.near);
  // The ring grows (a machine takes off), and its new blocks are built in the frames' budgets
  setResidentWindow({ ...wide, skyline: wide.skyline + 1 });
  try {
    world.update(start.s, start.u, { budgetMs: 0 });
    const { near } = world, cell = world.centerCell, drawn = () => { for (let ix = cell.ix - near; ix <= cell.ix + near; ix++) for (let iz = cell.iz - near; iz <= cell.iz + near; iz++) if (world.inCity(ix, iz) && !world.chunks.has(`${ix},${iz}`) && !world.distant.get(`${ix},${iz}`)?.group.parent) return false; return true; };
    assert.equal(ring(), near - 1); assert.ok(!drawn());
    let frames = 0;
    while (ring() < near && frames++ < 4000) { world.update(start.s, start.u, { budgetMs: 2 }); assert.equal(ring(), drawn() ? near : near - 1); }
    assert.ok(frames > 1 && frames < 4000);
  } finally { setResidentWindow(wide); }
  goTo(start.s, start.u); assert.equal(ring(), world.near, 'and at once as it shrinks');
});

test('a reset builds the streets round the car at once and leaves its skyline to the frames', () => {
  const start = journeyStart();
  goTo(start.s, start.u);
  // (as recoverCar does: no budget, and no skyline)
  const there = { s: start.s + 5 * CITY_CELL, u: start.u };
  world.update(there.s, there.u, { skyline: false });
  const cell = world.centerCell;
  assert.equal(world.pending.length, 0, 'every detailed chunk round the car is built');
  for (let ix = cell.ix - 1; ix <= cell.ix + 1; ix++) for (let iz = cell.iz - 1; iz <= cell.iz + 1; iz++) if (world.inCity(ix, iz)) assert.ok(world.chunks.has(`${ix},${iz}`));
  assert.ok(world.distantPending.length > 0, 'but no skyline chunk: a row of them is tens of milliseconds');
  // and every cell is drawn meanwhile
  for (const tile of far.tiles.values()) tile.cells.forEach((each, i) => {
    const range = tile.ranges[i];
    if (!range.count) return;
    const tiers = [world.chunks.get(each.key)?.group.parent, world.distant.get(each.key)?.group.parent, draws(tile, range.start, range.count)].filter(Boolean).length;
    assert.equal(tiers, 1, `cell ${each.key} drawn by ${tiers} tiers after a reset`);
  });
  let frames = 0;
  while ((world.distantPending.length || world.distantBuilding) && frames++ < 4000) world.update(there.s, there.u, { budgetMs: 1 });
  assert.ok(frames > 1 && frames < 4000);
  goTo(start.s, start.u);
});

test('the far city keeps the buildings and ground within its budget, and nothing hangs in the air', () => {
  let triangles = 0, bytes = 0;
  for (const tile of far.tiles.values()) {
    assert.ok(tile.geometry, `${tile.key} has geometry`);
    triangles += tile.triangles;
    for (const attribute of [...Object.values(tile.geometry.attributes), tile.geometry.index]) bytes += attribute.array.byteLength;
    const p = tile.geometry.attributes.position.array;
    assert.ok(p.every(Number.isFinite), `${tile.key} positions`);
    const sphere = tile.geometry.boundingSphere;
    assert.ok(Number.isFinite(sphere.radius) && sphere.center.toArray().every(Number.isFinite));
    // Every cell with a skyline chunk has far geometry
    tile.cells.forEach((cell, i) => {
      if (skylineChunk(cell).group.getObjectByName('citydriver-bodies')) assert.ok(tile.ranges[i].bodies.count > 0, `${cell.key} has far buildings`);
    });
    // and its tile's ground, for the tiles with static ground
    if (world.staticGroup.children.some(mesh => mesh.name === 'citydriver-ground' && `${mesh.geometry.userData.tile}` === `${tile.tx},${tile.tz}`)) assert.ok(tile.ground > 0, `${tile.key} ground`);
  }
  // (585,000 to 650,000 by seed, a seventh of the skyline chunks' own. It was
  // 610,000 at most before the trees had trunks, every garden its trees and the
  // cornices their bands: about 80,000 more, so that a block looks the same as the ring takes it)
  assert.ok(triangles <= 660000, `${triangles} triangles`);
  assert.ok(bytes < 26e6, `${(bytes / 1e6).toFixed(1)} MB`);
});

test('far buildings keep nearly all of the skyline\'s roofs', () => {
  for (const tile of far.tiles.values()) {
    let sky = 0, kept = 0, pitched = 0, whole = 0;
    const q = corners(tile).position.array;
    tile.cells.forEach((cell, i) => {
      const bodies = skylineChunk(cell).group.getObjectByName('citydriver-bodies'), range = tile.ranges[i].bodies;
      if (!bodies) return;
      const p = corners(bodies).position.array;
      // (but the block's own trim, the parapets' tops among it)
      const end = Math.min(p.length, (bodies.geometry.userData.trimFrom ?? Infinity) * 3);
      for (let o = 0; o < end; o += 9) { const { area, up } = triangleArea(p, o); if (up > .3) sky += area; if (up > .3 && up < .99) pitched += area; }
      for (let t = range.start; t < range.start + range.count; t++) { const { area, up } = triangleArea(q, t * 9); if (up > .3) kept += area; if (up > .3 && up < .99) whole += area; }
    });
    if (sky > 0) assert.ok(kept >= sky * .9, `${tile.key} keeps ${(kept / sky * 100).toFixed(1)}% of the roofs`);
    // (a spire is all long thin facets, and a roof round a bend all strips: some left out, they were holes)
    if (pitched > 0) assert.ok(whole >= pitched * .985, `${tile.key} keeps ${(whole / pitched * 100).toFixed(1)}% of the pitched ones`);
  }
});

test('far walls carry the skyline\'s windows, less what their trim hides, and the roads are marked for the road tint', () => {
  let skyline = 0, painted = 0, roads = 0;
  const m = new THREE.Matrix4();
  for (const tile of far.tiles.values()) {
    for (const cell of tile.cells) for (const mesh of skylineChunk(cell).group.children) {
      if (!/distant-(glass|lit)$/.test(mesh.name)) continue;
      for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); const e = m.elements; skyline += Math.hypot(e[0], e[1], e[2]) * Math.hypot(e[4], e[5], e[6]); }
    }
    const { position: { array: p }, farGlass: { array: glass }, farColour: { array: colour } } = corners(tile);
    for (let t = 0; t < tile.triangles; t++) {
      const width = glass[t * 12 + 3] / 255, height = colour[t * 12 + 3] / 255;
      // (no panes and the full mark: asphalt, which lies at ROAD_LEVEL)
      if (!width && height === 1) { roads++; assert.ok(Math.abs(p[t * 9 + 1] - ROAD_LEVEL) < 1e-4); continue; }
      if (!width || (width === 1 && height === 1)) continue;
      painted += triangleArea(p, t * 9).area * width * height;
    }
  }
  assert.ok(roads > 5000, `${roads} road triangles`);
  assert.ok(painted / skyline > .8 && painted / skyline < 1.02, `panes painted over ${(painted / skyline * 100).toFixed(1)}% of the skyline's glass`);
});

test('far tiles cast and take no shadows, keep out of soft shading and hide past the haze', () => {
  const tiles = [...far.tiles.values()];
  for (const { mesh } of tiles) {
    assert.equal(mesh.castShadow, false); assert.equal(mesh.receiveShadow, false);
    assert.equal(mesh.userData.ambientOcclusion, false); assert.equal(mesh.renderOrder, .5); assert.equal(mesh.matrixAutoUpdate, false);
    assert.ok(Array.isArray(mesh.material) && mesh.material.length === 1 && mesh.material[0].fog);
    assert.equal(mesh.material[0].side, THREE.FrontSide, 'drawn from one side');
  }
  // (so a sea wall's face, which its own material draws from both, is wound to look out over the water)
  let wet = 0, dry = 0;
  for (const tile of tiles) {
    const p = corners(tile).position.array;
    for (let t = 0; t < tile.ground; t++) {
      const o = t * 9, u = [p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]], w = [p[o + 6] - p[o], p[o + 7] - p[o + 1], p[o + 8] - p[o + 2]];
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
      // (the walls' wet feet, which stand in the water)
      if (Math.abs(n[1] / l) > .1 || Math.min(p[o + 1], p[o + 4], p[o + 7]) > WATER_LEVEL - 1) continue;
      const x = (p[o] + p[o + 3] + p[o + 6]) / 3, z = (p[o + 2] + p[o + 5] + p[o + 8]) / 3, over = way => waterAt(-(z + n[2] / l * way), x + n[0] / l * way);
      if (over(6) && !over(-6)) wet++; else if (over(-6) && !over(6)) dry++;
    }
  }
  assert.ok(wet > 300 && dry < wet * .02, `${wet} sea walls look out over the water and ${dry} inland`);
  const fog = new PlayerFog('white');
  fog.origin.set(world.centerCell.ix * CITY_CELL, ROAD_LEVEL, -world.centerCell.iz * CITY_CELL); fog.reach = 700;
  // (a tile just revealed goes through one render unculled, so its buffers are uploaded then: see REVEAL)
  far.buildAll();
  for (const tile of tiles) tile.fresh = 1;
  far.cull(null, fog);
  for (const tile of tiles) assert.ok(tile.mesh.visible && !tile.mesh.frustumCulled, 'unculled for its first render');
  far.cull(null, fog);
  for (const tile of tiles) assert.ok(tile.mesh.frustumCulled && !tile.fresh);
  for (const tile of tiles) {
    const sphere = tile.geometry.boundingSphere, inReach = sphere.center.distanceTo(fog.origin) < fog.reach + sphere.radius;
    assert.equal(tile.mesh.visible, inReach && tile.geometry.groups.length > 0, tile.key);
  }
  assert.ok(tiles.some(tile => !tile.mesh.visible) && tiles.some(tile => tile.mesh.visible));
  fog.reach = 1e5; far.cull(null, fog);
  for (const tile of tiles) assert.equal(tile.mesh.visible, tile.geometry.groups.length > 0);
  // (and draws only its cells the lens can see: here those east of a line)
  const line = (world.centerCell.ix + 1) * CITY_CELL, east = { intersectsBox: box => box.max.x > line };
  far.cull(east, fog);
  for (const tile of tiles) for (const part of tile.parts) if (part.shown && east.intersectsBox(part.box)) assert.ok(draws(tile, part.start / 3, part.count / 3), `${tile.key} in view`);
  assert.ok(tiles.every(tile => tile.mesh.visible === tile.parts.some(part => part.shown && east.intersectsBox(part.box))));
  far.cull(null, fog);
  // (the stand-in compiles the material behind the loading screen)
  const [standIn] = far.warmupObjects();
  assert.equal(standIn.material[0], tiles[0].mesh.material[0]);
  assert.deepEqual(Object.keys(standIn.geometry.attributes).sort(), Object.keys(tiles[0].mesh.geometry.attributes).sort());
  assert.deepEqual(farTile(0, 0), farTile(2, 2));
});

test('moored boats are drawn from afar too: one draw of a skyline block, and their decks in the far city', () => {
  far.buildAll();
  let boats = 0, blocks = 0;
  for (const [key, list] of world.furnitureByChunk) {
    const moored = list.filter(piece => piece.kind === 'boat');
    const [ix, iz] = key.split(',').map(Number);
    // (a few lie on buoys past the last cells, which no tier draws)
    if (!moored.length || !world.inCity(ix, iz)) continue;
    if (blocks++ < 6) {
      const chunk = skylineChunk({ ix, iz, key });
      const meshes = chunk.group.children.filter(mesh => mesh.name.includes('boat') || Object.keys(mesh.userData.batches ?? {}).some(name => name.startsWith('boat')));
      assert.equal(meshes.length, 1, `${key}: its boats in one draw`);
      assert.equal(meshes[0].castShadow, false);
    }
    // (the middle of each deck, a little over its freeboard)
    const p = far.tiles.get(farTile(ix, iz).join(',')).geometry.attributes.position.array;
    for (const boat of moored) {
      let found = false;
      for (let i = 0; i < p.length && !found; i += 3) found = Math.abs(p[i] - boat.u) < .05 && Math.abs(p[i + 2] + boat.s) < .05 && p[i + 1] > WATER_LEVEL + .5 && p[i + 1] < WATER_LEVEL + 1.3;
      assert.ok(found, `the ${boat.model} at ${boat.u.toFixed(0)}, ${boat.s.toFixed(0)}`);
    }
    boats += moored.length;
  }
  assert.ok(boats > 20, `${boats} boats`);
});

test('the boats going by are drawn as far as the haze reaches', () => {
  const camera = new THREE.PerspectiveCamera(), harbour = world.harbour;
  camera.position.set(1e5, 30, 1e5); camera.updateMatrixWorld();
  const shown = () => Object.values(harbour.meshes).reduce((sum, { paint }) => sum + paint.count, 0);
  harbour.update(0, camera);
  assert.equal(shown(), 0, 'none within its least range');
  harbour.update(0, camera, 1e6);
  assert.equal(shown(), harbour.boats.length);
  harbour.update(0, camera, 500);
  assert.equal(shown(), 0);
  // (no reach to go by is the least range, not every boat)
  for (const reach of [null, undefined, NaN]) { harbour.update(0, camera, reach); assert.equal(shown(), 0, `${reach}`); }
});

test('in the air every level but Basic keeps two skyline blocks between the furnished ones and the far city', () => {
  assert.equal(skylineRing({ id: 'balanced', skyline: 1 }, false), 1);
  assert.equal(skylineRing({ id: 'balanced', skyline: 1 }, true), 2);
  assert.equal(skylineRing({ id: 'high', skyline: 2 }, true), 2);
  assert.equal(skylineRing({ id: 'basic', skyline: 1 }, true), 1);
  // (a machine holding at a height does not flip between the two)
  assert.equal(inTheAir(24, false), false); assert.equal(inTheAir(31, false), true); assert.equal(inTheAir(24, true), true); assert.equal(inTheAir(17, true), false);
});

test('far walls have their windows in rows a story apart', () => {
  let right = 0, all = 0;
  for (const tile of far.tiles.values()) {
    const { position: { array: p }, farGlass: { array: glass }, farWall: { array: wall } } = corners(tile);
    for (const { bodies } of tile.ranges) for (let t = bodies?.start ?? 0; t < (bodies?.start ?? 0) + (bodies?.count ?? 0); t++) {
      if (!glass[t * 12 + 3] || glass[t * 12 + 3] === 255) continue;
      // (between two of its corners at different heights, so many rows)
      const y = [0, 1, 2].map(k => p[t * 9 + k * 3 + 1]), low = y.indexOf(Math.min(...y)), high = y.indexOf(Math.max(...y)), rows = (wall[t * 6 + high * 2 + 1] - wall[t * 6 + low * 2 + 1]) / 256;
      if (y[high] - y[low] < 9 || rows < .5) continue;
      const { area } = triangleArea(p, t * 9);
      all += area; if (Math.abs((y[high] - y[low]) / rows - 3.6) < .1) right += area;
    }
  }
  assert.ok(right > all * .85, `${(right / all * 100).toFixed(1)}% of ${Math.round(all)} m2`);
});

test('the same trees stand in a cell at every distance, on trunks', () => {
  let trees = 0, gardens = 0;
  const cells = [...far.tiles.values()].flatMap(tile => tile.cells.map((cell, i) => ({ cell, tile, range: tile.ranges[i] }))).filter((_, i) => i % 13 === 0);
  for (const { cell, tile, range } of cells) {
    const near = new CityChunk(world, cell.ix, cell.iz), sky = skylineChunk(cell), places = chunk => (chunk.features.trees ?? []).map(({ x, s }) => `${x.toFixed(1)},${s.toFixed(1)}`).sort();
    // (a venue's paving may take the odd one close to)
    const a = places(near), b = new Set(places(sky)), missing = a.filter(at => !b.has(at));
    assert.ok(missing.length <= 1, `${missing.length} of ${a.length} trees in ${cell.key} are planted only close to`);
    trees += a.length; if (a.length > 40) gardens++;
    // (each a crown and three sides of a trunk, which stands on the pavement)
    const { position: { array: p }, farColour: { array: c } } = corners(tile);
    let feet = 0;
    for (let t = range.start; t < range.start + range.count; t++) if (c[t * 12] === 0x62 && c[t * 12 + 1] === 0x55 && c[t * 12 + 2] === 0x48) feet++;
    assert.ok(feet >= sky.features.trees?.length * 3 || !sky.features.trees?.length, `${feet} for ${sky.features.trees?.length} trees`);
    near.dispose();
  }
  assert.ok(trees > 300 && gardens > 1, `${trees} trees`);
});

test('a bridge keeps its trusses from afar, and a skyline block its window frames, which the far city leaves out', () => {
  let chords = 0;
  for (const tile of far.tiles.values()) { const p = corners(tile).position.array; for (let t = 0; t < tile.ground; t++) if (Math.min(p[t * 9 + 1], p[t * 9 + 4], p[t * 9 + 7]) > TRUSS_TOP - .3) chords++; }
  assert.ok(chords > CITY.bridges.length * 8, `${chords} faces of top chords on ${CITY.bridges.length} bridges`);
  let trims = 0, panes = 0;
  for (const chunk of [...world.distant.values()].slice(0, 20)) {
    const { geometry } = chunk.group.getObjectByName('citydriver-bodies') ?? {};
    if (!geometry) continue;
    trims += (geometry.index.count - geometry.userData.trimFrom) / 3;
    for (const mesh of chunk.group.children) if (/distant-(glass|lit)$/.test(mesh.name)) panes += mesh.count;
  }
  assert.ok(trims > panes * 2, `${trims} faces of trim for ${panes} panes`);
});
