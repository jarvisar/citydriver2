import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PATTERN_SIZE, PATTERN_TEXELS, groundPattern, patternBytes } from '../src/surface/ground-pattern.js';
import { BESIDE, FAR, KINDS, LINE, TALLEST, WALL, drawLines, drawWalls, streetMap } from '../src/surface/street-map.js';
import { groundWeather } from '../src/surface/ground-weather.js';
import { PAINT_SURFACE, ROAD_SURFACE, isSurface, sharedSurfaceUniforms, surfaceUniforms, setSurfaceDetail, surfaceKey } from '../src/surface/shading.js';
import { patchPlayerFogShader } from '../src/rendering-compat.js';
import { createWaterMaterial } from '../src/world/city-water.js';
import { createGlassMaterial } from '../src/world/city-glass.js';
import { CITY, cityStyleDistrict } from '../src/world/city.js';
import { navGraph } from '../src/world/nav-graph.js';
import { CROSSWALK, junctionGeometry } from '../src/world/junction-geometry.js';

const value = THREE.DataUtils.fromHalfFloat;
const nav = navGraph(), junctions = junctionGeometry(nav);
const clear = (edge, node) => { const far = junctions.get(node)?.approaches.get(edge)?.clear; return far === undefined ? undefined : far + CROSSWALK; };

test('the ground pattern covers each share of the ground evenly and meets itself at its edges', () => {
  const bytes = patternBytes(), size = PATTERN_TEXELS, count = size * size;
  for (const channel of [0, 3]) for (const level of [.13, .5, .87]) {
    let under = 0;
    for (let i = 0; i < count; i++) if (bytes[i * 4 + channel] < level * 255) under++;
    assert.ok(Math.abs(under / count - level) < .02, `${(under / count).toFixed(3)} of channel ${channel} is under ${level}`);
  }
  // Across the seam it changes no more than from any texel to the next
  const step = (a, b) => Math.abs(bytes[a * 4] - bytes[b * 4]);
  let most = 0, seam = 0;
  for (let y = 0; y < size; y++) { for (let x = 1; x < size; x++) most = Math.max(most, step(y * size + x, y * size + x - 1)); seam = Math.max(seam, step(y * size, y * size + size - 1), step(y, (size - 1) * size + y)); }
  assert.ok(seam <= most, `${seam} at the seam, ${most} within`);
  // (level on the whole: snow and waves lean no way in particular)
  for (const channel of [1, 2]) { let sum = 0; for (let i = 0; i < count; i++) sum += bytes[i * 4 + channel]; assert.ok(Math.abs(sum / count - 127.5) < 1.5); }
  assert.equal(groundPattern(), groundPattern()); assert.equal(groundPattern().wrapS, THREE.RepeatWrapping);
  assert.ok(PATTERN_SIZE > 0);
});

test('the street map tells a place how far it is across its street and from the next junction', () => {
  const [a, b] = [{ x: 0, y: 0 }, { x: 60, y: 0 }], profile = KINDS[2], bounds = { minX: -40, maxX: 160, minY: -40, maxY: 40 };
  // One street in two edges drawn toward each other, a junction at its far end only
  const edges = [{ points: [a, b], length: 60, a: 1, b: 2, profile }, { points: [{ x: 120, y: 0 }, b], length: 60, a: 3, b: 2, profile }];
  const { data, width } = drawLines(edges, (edge, node) => node === 3 ? 10 : undefined, bounds);
  const at = (x, y) => { const i = (Math.floor((y - bounds.minY) / LINE) * width + Math.floor((x - bounds.minX) / LINE)) * 4; return Array.from(data.subarray(i, i + 4), value); };
  const middle = (cell, low) => low + (cell + .5) * LINE;
  for (const x of [20, 50, 70, 100]) for (const y of [-5, 5]) {
    const [across, ahead, kind, way] = at(x, y), row = middle(Math.floor((y - bounds.minY) / LINE), bounds.minY), column = middle(Math.floor((x - bounds.minX) / LINE), bounds.minX);
    assert.ok(Math.abs(across - row) < .02, `the same side is the same sign all along (${across} at ${row})`);
    assert.ok(Math.abs(ahead - Math.min(FAR, 110 - column)) < .1 || column < 60 && ahead === FAR, `${ahead} m from the crosswalk at ${column}`);
    assert.equal(kind, 2); assert.ok(Math.abs(Math.sin(way)) < .01);
  }
  assert.equal(at(150, 35)[2], -1);
  assert.ok(BESIDE > LINE);
});

test('every traffic lane of the city finds itself in the street map', () => {
  streetMap.draw(CITY, nav.edges, clear, cityStyleDistrict, 24);
  const { streetLines: lines, streetFrame: frame, streetWalls: walls } = streetMap.uniforms, { data, width, height } = lines.value.image;
  let far = 0, count = 0;
  for (const edge of nav.edges) {
    if (edge.kind === 'path' || edge.length < 80) continue;
    const pose = nav.pose(edge, edge.length / 2, 1, edge.profile.lane), x = (pose.u - frame.value.x) / LINE - .5, y = (pose.s - frame.value.y) / LINE - .5;
    const ix = Math.floor(x), iy = Math.floor(y), read = (i, j) => value(data[(j * width + i) * 4]);
    assert.ok(ix >= 0 && iy >= 0 && ix + 1 < width && iy + 1 < height);
    const across = (read(ix, iy) * (1 - x + ix) + read(ix + 1, iy) * (x - ix)) * (1 - y + iy) + (read(ix, iy + 1) * (1 - x + ix) + read(ix + 1, iy + 1) * (x - ix)) * (y - iy);
    count++; if (Math.abs(Math.abs(across) - edge.profile.lane) > .35) far++;
  }
  // (a few streets run by another so near that it is the nearer one's map there)
  assert.ok(count > 40 && far <= count * .06, `${far} of ${count} lanes are out by over a third of a meter`);
  assert.ok(walls.value.image.data.some(h => h > 0));
  const before = lines.value;
  streetMap.draw(CITY, nav.edges, clear, cityStyleDistrict, 24);
  assert.equal(lines.value, before, 'one map a city');
});

test('buildings stand in the wall map where their lots are', () => {
  const lot = [{ x: 10, y: 10 }, { x: 50, y: 10 }, { x: 50, y: 40 }, { x: 10, y: 40 }], { data, width } = drawWalls([lot], () => TALLEST / 2, { minX: 0, maxX: 80, minY: 0, maxY: 80 });
  const at = (x, y) => data[Math.floor(y / WALL) * width + Math.floor(x / WALL)];
  assert.equal(at(28, 28), 128); assert.equal(at(70, 28), 0); assert.equal(at(28, 70), 0);
});

test('the weather reaches every lit surface through one set of uniforms', () => {
  groundWeather.set(.5, .25, .7, 4100, .8, .6);
  assert.deepEqual(sharedSurfaceUniforms.groundAmount.value.toArray(), [.5, .25, .7, .8]);
  assert.deepEqual(sharedSurfaceUniforms.groundSky.value.toArray(), [4, .6]);
  groundWeather.set(0, 0);
  assert.deepEqual(sharedSurfaceUniforms.groundAmount.value.toArray(), [0, 0, 0, 0]);
  const material = new THREE.MeshStandardMaterial(); material.userData.surface = PAINT_SURFACE;
  const { surfaceSnow, surfaceMirror } = surfaceUniforms(material);
  assert.deepEqual(surfaceSnow.value.toArray(), [...PAINT_SURFACE.snow, PAINT_SURFACE.wet]);
  assert.deepEqual(surfaceMirror.value.toArray(), [...PAINT_SURFACE.mirror, PAINT_SURFACE.lamps, 0]);
  // (nothing without its say: no snow, rain or sky)
  const plain = surfaceUniforms(new THREE.MeshStandardMaterial());
  assert.ok(plain.surfaceSnow.value.x > 1 && plain.surfaceSnow.value.w === 0 && plain.surfaceMirror.value.y === 0);
  assert.equal(ROAD_SURFACE.wet, 1);
});

test('a weak machine gets the plain surfaces, chosen before anything is compiled, with programs of their own', () => {
  const make = surface => {
    const material = new THREE.MeshStandardMaterial(), shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    material.userData.surface = surface; patchPlayerFogShader(shader, undefined, undefined, material);
    return { fragment: shader.fragmentShader, key: surfaceKey(material) };
  };
  const rich = make(ROAD_SURFACE);
  setSurfaceDetail(false);
  try {
    const road = make(ROAD_SURFACE), wall = make({ snow: [.15, .6, .88], wet: .25 });
    assert.equal(new Set([rich.key, road.key, wall.key]).size, 3);
    // (no puddles, housefronts, town map or cloud map to look up; still snow, wet, lamps and the sky in the road)
    for (const { fragment } of [road, wall]) { for (const name of ['streetMirror', 'streetAt', 'townMap', 'cloudShadeMap']) assert.ok(!fragment.includes(name), name); for (const name of ['void groundWeather(', 'vec3 lampLight(', 'float cloudShade(']) assert.equal(fragment.split(name).length, 2, name); }
    assert.ok(road.fragment.includes('= skyMirror(') && !wall.fragment.includes('= skyMirror('), 'a wall mirrors nothing');
  } finally { setSurfaceDetail(true); }
});

test('the surface shader takes water and glass, and each function is declared once', () => {
  for (const material of [new THREE.MeshStandardMaterial(), createWaterMaterial(), createGlassMaterial()]) {
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    material.onBeforeCompile(shader);
    assert.ok(isSurface(shader));
    patchPlayerFogShader(shader);
    for (const name of ['void groundWeather(', 'vec3 skyMirror(', 'vec3 streetMirror(', 'vec4 streetAt(', 'float dropRings(']) assert.equal(shader.fragmentShader.split(name).length, 2, name);
    assert.ok(!shader.fragmentShader.includes('undefined') && !shader.fragmentShader.includes('NaN'));
  }
});
