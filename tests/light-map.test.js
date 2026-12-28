import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LIGHT_MAP, LIGHT_ON, LAMPS_AT, PLAIN_LIGHT, LightMapPainter, Splashes, lampOn, lightMap, sendRows, shopHour, shopOpen, shopTurn } from '../src/surface/light-map.js';
import { EMPTY, HALL_COOL, HALL_DARK, HALL_WARM, ROOM_LIGHT, SHUT, createGlassMaterial, daylight, isLamp, isMast, lightOf, mastLamp, nightLit, roomColour, roomLit, roomNumber, roomOn, roomShare, shopColour, shopGroup, shopKind } from '../src/world/city-glass.js';
import { lampTint } from '../src/world/city-lights.js';
import { patchSurfaceShader } from '../src/surface/shading.js';
import { stillState } from '../src/world/city-weather.js';

test('a street lamp flickers once as it comes on, at its own moment, and never in reduced motion', () => {
  for (const moment of [0, .3, .97]) {
    let was = 0, falls = 0, falling = false;
    for (let level = 0; level <= 1.0001; level += .0005) {
      const on = lampOn(level, moment);
      assert.ok(on >= 0 && on <= 1);
      if (on < was - 1e-9) { if (!falling) falls++; falling = true; } else if (on > was) falling = false;
      was = on;
      assert.ok(lampOn(level + .0005, moment, true) >= lampOn(level, moment, true) - 1e-12, 'steady in reduced motion');
    }
    assert.equal(falls, 1); assert.equal(lampOn(0, moment), 0); assert.equal(lampOn(1, moment), 1);
  }
  assert.ok(lampOn(.3, .1) === 1 && lampOn(.3, .6) === 0);
});

test('shops close one by one round midnight, but for a few, and are open again by morning', () => {
  const open = hour => Array.from({ length: 32 }, (_, group) => shopOpen(shopHour(hour), group)).filter(on => on > .5).length;
  assert.equal(open(19), 32); assert.equal(open(22.9), 32); assert.equal(open(12), 32);
  assert.ok(open(24) < 32 && open(24) > open(.6), 'some shut by midnight'); assert.ok(open(1.6) >= 4 && open(1.6) <= 8, `${open(1.6)} of 32 at half past one`);
  assert.equal(open(3), open(1.6)); assert.ok(open(6) > open(3)); assert.equal(open(7.5), 32);
  // Each over a second or two of the clock, not at once
  let most = 0;
  for (let hour = 22; hour < 26; hour += .002) for (let group = 0; group < 32; group++) most = Math.max(most, Math.abs(shopOpen(shopHour(hour + .002), group) - shopOpen(shopHour(hour), group)));
  assert.ok(most < .12, `${most} in a tenth of a second`);
});

test('a pane keeps its shop\'s number and its color by day in one instance color', () => {
  for (const colour of ['#344e58', '#63818a', '#0a0a0a', '#e8efe8']) for (const light of [0, 1, 2, 3, 46, 95]) {
    const lit = nightLit(colour, light), stored = new Float32Array([lit.r, lit.g, lit.b]);
    assert.equal(lightOf(...stored), light, `${colour} ${light}`);
    assert.equal(daylight(lit), colour);
    // (as the far city reads one back: a channel over one less one)
    const r = stored[0] - 1, plain = new THREE.Color(colour);
    assert.ok(r >= 0 && r < 1 && Math.abs(r - plain.r) < .002, `${r} for ${plain.r}`);
    assert.equal(shopKind(light), light % 3); assert.equal(shopGroup(light), Math.floor(light / 3));
  }
  // (a hall is lit all night, and a shut or empty shop and a dark hall never are)
  for (const light of [HALL_COOL, HALL_WARM, SHUT, EMPTY, HALL_DARK]) {
    const lit = nightLit('#345660', light);
    assert.equal(lightOf(...new Float32Array([lit.r, lit.g, lit.b])), light);
    assert.equal(daylight(lit), '#345660'); assert.equal(shopGroup(light), 0);
    assert.equal(shopColour(light).r > 0, light === HALL_COOL || light === HALL_WARM);
  }
  assert.equal(lightOf(.2, .3, .4), -1);
});

test('a lit room, a lantern and a mast\'s red lamp are told apart by their marks', () => {
  const room = roomLit('#e3c38d'), lantern = roomLit('#f0c987'), mast = roomLit('#ff5a3c');
  assert.ok(!isLamp(room) && isLamp(lantern) && isLamp(mast)); assert.ok(!isMast(lantern) && isMast(mast));
  for (const [lit, hex] of [[room, '#e3c38d'], [lantern, '#f0c987'], [mast, '#ff5a3c']]) {
    assert.ok(lit.r < 1, 'no shop\'s mark');
    const back = roomColour(lit.clone()), plain = new THREE.Color(hex);
    for (const c of 'rgb') assert.ok(Math.abs(back[c] - Math.min(plain[c], .999)) < 1e-6);
  }
  // (unmarked, in a block with no other glass)
  assert.ok(isLamp(new THREE.Color('#ff5a3c')) && !isLamp(new THREE.Color('#e3c38d')));
});

test('rooms light up one by one, by where they are, the same near and far', () => {
  let same = 0; const numbers = [];
  for (let i = 0; i < 4000; i++) {
    const x = Math.sin(i * 12.9) * 1500, y = 26 + i % 9 * 3.6, z = Math.cos(i * 7.7) * 1200, n = roomNumber(x, y, z), near = roomNumber(x + .004, y - .003, z + .002);
    assert.ok(n >= 0 && n < 1); numbers.push(n);
    if (Math.min(Math.abs(near - n), 1 - Math.abs(near - n)) < .02) same++;
    assert.ok(Math.abs(roomNumber(x, y, z + 1024) - n) < 1e-6 || Math.abs(Math.abs(roomNumber(x, y, z + 1024) - n) - 1) < 1e-6, 'a rebased world changes none');
  }
  assert.equal(same, 4000);
  for (const share of [.2, .5, .8]) { const lit = numbers.filter(n => roomOn(share, n) > .5).length / 4000; assert.ok(Math.abs(lit - share) < .04, `${lit} for ${share}`); }
  assert.ok(numbers.every(n => roomOn(1, n) === 1 && roomOn(0, n) === 0));
  // None by day, more as the evening goes on, fewer in the small hours
  const share = hour => roomShare(stillState('clear', hour));
  assert.equal(share(12), 0); assert.ok(share(18.2) < share(18.8) && share(18.8) < share(19.5) && share(19.5) < share(21)); assert.ok(share(3.5) < .3 && share(3.5) > .1);
});

test('a mast\'s lamp blinks slowly, or not at all', () => {
  let rises = 0;
  for (let t = 0; t < 30; t += .05) { const a = mastLamp(t), b = mastLamp(t + .05); assert.ok(a >= .1 && a <= 1 && Math.abs(b - a) < .25); if (a <= .5 && b > .5) rises++; }
  assert.equal(rises, 10); assert.equal(mastLamp(.1, true), mastLamp(1.4, true));
});

test('every surface reads one map or the other, and the shaders go by the same numbers', () => {
  assert.equal(LIGHT_MAP.split('texture2D(').length - 1, 3, 'one read in lampsAt, and one of two in lampLight');
  assert.match(LIGHT_MAP, /if \( near \) lamps = texture2D\( lampMap[^;]+;\s+\/\/[^\n]+\s+else lamps = vec4\( texture2D\( townMap/);
  // (and the plain surfaces too: a phone's streets were dark under every lamp past 70 m)
  assert.match(PLAIN_LIGHT, /\) lamps = texture2D\( lampMap[^;]+;\s+else lamps = vec4\( texture2D\( townMap/);
  // (rain and snow bind these two alone)
  assert.deepEqual([...LAMPS_AT.matchAll(/uniform \w+ ?\w* (\w+);/g)].map(m => m[1]).filter(name => !(name in lightMap.uniforms)), []);
  assert.ok(!LAMPS_AT.includes('townMap'));
  const shader = { fragmentShader: '#include <lights_physical_fragment>\n#include <lights_fragment_begin>\n#include <aomap_fragment>\n#include <fog_fragment>' };
  patchSurfaceShader(shader); assert.match(shader.fragmentShader, /lampLight\( surfacePlace, surfaceNormal \)/);
  assert.match(LIGHT_ON, /float share = group \/ 32\.0/); assert.match(ROOM_LIGHT, /1\.70703125/);
  const glass = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>\n#include <tonemapping_fragment>' };
  createGlassMaterial().onBeforeCompile(glass);
  for (const name of ['shopGlow', 'shopDay', 'roomGlow', 'roomShare', 'mastLamp', 'lightLevels']) assert.ok(glass.uniforms[name] && glass.fragmentShader.includes(`${name}`), name);
});

test('the maps lie where the shaders look for them, on a grid that does not swim', () => {
  const painter = new LightMapPainter(4), place = lightMap.uniforms.lampMapPlace.value, town = lightMap.uniforms.townMapPlace.value;
  try {
    const texel = lightMap.span / painter.near.width;
    for (const [x, z] of [[0, 0], [103.37, -871.9], [104.1, -871.2]]) {
      painter.paint(null, x, z, true);
      assert.ok(Math.abs(place.x - x) <= texel / 2 + 1e-9 && Math.abs(place.y - z) <= texel / 2 + 1e-9);
      assert.ok(Math.abs(place.x / texel - Math.round(place.x / texel)) < 1e-6); assert.equal(place.w, 1);
    }
    painter.paint(null, 0, 0, false); assert.equal(place.w, 0, 'nothing is read by day');
    painter.paintTown(null, { minX: -100, maxX: 300, minZ: -50, maxZ: 150 }, 0);
    assert.deepEqual(town.toArray(), [-100, -50, 1 / 400, 1 / 200]);
    painter.setDetail('basic'); assert.equal(painter.near.width, 144); painter.setDetail('high'); assert.equal(painter.near.width, 384);
  } finally { painter.dispose(); }
  assert.equal(lightMap.uniforms.lampMap.value, null);
});

test('rows wait for the card as one range, however often they change', () => {
  const rows = new THREE.InstancedInterleavedBuffer(new Float32Array(1200), 12);
  sendRows(rows, 0, 40); sendRows(rows, 30, 60); sendRows(rows, 90, 90); sendRows(rows, 35, 50);
  assert.equal(rows.updateRanges.length, 1); assert.deepEqual({ ...rows.updateRanges[0] }, { start: 0, count: 720 });
  const splashes = new Splashes(2, new THREE.MeshBasicMaterial());
  splashes.room(9); assert.equal(splashes.rows.count, 9); assert.equal(splashes.geometry.attributes.light.data, splashes.rows);
  splashes.set(3, 1, 2, 3, 4, .6, .8, 0, 13, .1, .2, .3, .5); assert.equal(splashes.geometry.attributes.at.getX(3), 1); assert.ok(Math.abs(splashes.geometry.attributes.turn.getX(3) - .8) < 1e-6);
  splashes.count = 0; assert.equal(splashes.mesh.visible, false);
});

test('each district\'s lamps are warm, the old ones the warmest', () => {
  const found = new Map();
  for (let s = -1400; s <= 1400; s += 100) for (let u = -1700; u <= 1700; u += 100) { const tint = lampTint(s, u, 'lamp'); found.set(tint.getHexString(), tint); }
  assert.ok(found.size >= 5, `${found.size} kinds`);
  for (const { r, g, b } of found.values()) assert.ok(r > g && g > b, 'warm');
});

test('the town\'s map has a reason to be painted again only while shops open or close', () => {
  for (let hour = 0; hour < 24; hour += .05) {
    const now = shopHour(hour), next = shopHour(hour + .05), moved = Array.from({ length: 32 }, (_, group) => Math.abs(shopOpen(now, group) - shopOpen(next, group))).some(change => change > 1e-6);
    if (moved && next > now) assert.ok(shopTurn(next) > shopTurn(now), `a shop changes at ${hour}`);
  }
  assert.equal(shopTurn(shopHour(21)), shopTurn(shopHour(20))); assert.equal(shopTurn(shopHour(12)), shopTurn(shopHour(18)));
});
