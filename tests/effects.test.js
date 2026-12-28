import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Effects } from '../src/effects/effects.js';
import { airOf } from '../src/effects/air.js';
import { mirrored, WaterWatch } from '../src/surface/mirrored.js';
import { setSurfaceDetail, sharedSurfaceUniforms } from '../src/surface/shading.js';
import { CityWeather, WEATHERS, stillState } from '../src/world/city-weather.js';

// A renderer that only writes down what it is asked for
function setup({ copies = true } = {}) {
  const drawn = [], canvas = {}, sun = new THREE.DirectionalLight();
  const renderer = { target: canvas, color: new THREE.Color('red'), alpha: .5, autoClear: true, xr: { enabled: true }, shadowMap: { autoUpdate: true }, info: { autoReset: true },
    getRenderTarget() { return this.target; }, setRenderTarget(target) { this.target = target; }, clear() {}, getClearAlpha() { return this.alpha; }, getClearColor(out) { return out.copy(this.color); },
    setClearColor(color, alpha) { this.color.set(color); this.alpha = alpha; }, getDrawingBufferSize: size => size.set(1920, 1080), render(object) { if (this.broken) throw new Error('GPU failure'); drawn.push(object.material.name); } };
  const frame = { target: { width: 1920, height: 1080, texture: {}, depthTexture: {} }, depths: 0, colors: 0, depth() { this.depths++; return copies; }, color() { this.colors++; return copies; } };
  const effects = new Effects(renderer, frame, sun), camera = new THREE.PerspectiveCamera();
  return { effects, renderer, frame, camera, canvas, drawn, picture(lens = camera) { drawn.length = 0; effects.before(lens); const before = [...drawn]; effects.after(lens); return { before, after: drawn.slice(before.length) }; } };
}
const WALK = ['AirWalk', 'AirBlur', 'AirOver'];

test('clear air has nothing in it to light, at any hour, and each weather its own', () => {
  for (const hour of [3, 7, 12, 18, 22]) for (const kind of ['clear', 'cloudy', 'overcast']) assert.equal(airOf(stillState(kind, hour)).seen, false, `${kind} at ${hour}`);
  for (const kind of ['rain', 'storm', 'snow', 'fog']) assert.ok(airOf(stillState(kind, 22)).lamps > .3, `lamps in ${kind}`);
  const morning = airOf(stillState('fog', 8)), noonRain = airOf(stillState('rain', 12));
  assert.ok(morning.sun > .5 && morning.bank > 0 && morning.lamps === 0, 'the sun and the banks in a morning mist');
  assert.equal(noonRain.sun, 0); assert.equal(noonRain.bank, 0);
});

test('the light in the air comes and goes with the weather, never in a step', () => {
  for (const hour of [6.5, 21]) {
    const weather = new CityWeather(new THREE.Scene(), { mode: 'clear', hour, dayLength: 0 }), was = {}, now = {};
    try {
      airOf(weather.state, was);
      for (const kind of [...Object.keys(WEATHERS), 'clear']) {
        weather.setMode(kind);
        for (let i = 0; i < 60 * 20; i++) {
          airOf(weather.update(weather.time + 1 / 60, null), now);
          // (a thirtieth of the most there is of each, a frame)
          for (const [name, most] of [['dense', .009], ['bank', .05], ['lamps', 1.5], ['beams', .1], ['sun', 3.2]]) assert.ok(Math.abs(now[name] - was[name]) <= most / 30, `${name} into ${kind} at ${hour}: ${was[name]} to ${now[name]}`);
          if (!now.seen) assert.ok(now.lamps < .01 && now.sun < .01 && now.bank < .001, 'nothing is cut off');
          Object.assign(was, now);
        }
      }
    } finally { weather.dispose(); }
  }
});

test('effects are drawn only for a sky that has work for them, a mirror from the last picture', () => {
  const { effects, frame, picture } = setup();
  try {
    effects.set(stillState('rain', 22));
    assert.deepEqual(picture(), { before: [], after: [] }, 'off: nothing drawn');
    assert.equal(frame.depths + frame.colors, 0, 'and nothing copied');
    effects.setLevel(2);
    assert.deepEqual(picture(), { before: [], after: ['SoftPicture', ...WALK] }, 'no last picture yet');
    assert.equal(mirrored.at.value.z, 0); assert.equal(effects.unmirrored, true, 'a paused picture is drawn once more');
    assert.deepEqual(picture().before, ['Mirrored']); assert.equal(effects.unmirrored, false); assert.equal(mirrored.at.value.z, 1); assert.equal(mirrored.at.value.w, 0, 'no water in view');
    mirrored.waterSeen = true; assert.deepEqual(picture().before, ['Mirrored', 'Mirrored'], 'the street and the water');
    // A dry clear night by the water, then away from it
    effects.set(stillState('clear', 22)); mirrored.waterSeen = true;
    assert.deepEqual(picture(), { before: ['Mirrored'], after: [] });
    frame.colors = frame.depths = 0;
    assert.deepEqual(picture(), { before: [], after: [] }); assert.equal(frame.depths + frame.colors, 0, 'dry and inland: not even copied'); assert.equal(effects.unmirrored, false);
    // Mist needs the depth alone
    effects.set({ ...stillState('fog', 8), wetness: 0 }); assert.deepEqual(picture().after, WALK); assert.deepEqual([frame.depths, frame.colors], [1, 0]);
  } finally { effects.dispose(); }
});

test('the street\'s mirror comes and goes with the snow and the wet, never in a step', () => {
  const { effects } = setup(), state = stillState('rain', 12);
  try {
    const wet = (wetness, snowCover) => { effects.set({ ...state, wetness, snowCover }); return effects.wet; };
    assert.equal(wet(1, 0), 1); assert.equal(wet(.02, 0), 0); assert.equal(wet(1, 1), 0);
    for (let i = 1; i <= 100; i++) for (const [a, b] of [[wet(i / 100, 0), wet((i - 1) / 100, 0)], [wet(1, i / 100), wet(1, (i - 1) / 100)]]) assert.ok(Math.abs(a - b) < .2, `${i}`);
  } finally { effects.dispose(); }
});

test('an overhead view, a headset, a lost picture and level 0 show no mirror, and a lower level works in fewer pixels', () => {
  const { effects, picture } = setup(), overhead = new THREE.OrthographicCamera();
  try {
    effects.setLevel(2); effects.set(stillState('storm', 22)); picture(); picture();
    assert.deepEqual([effects.soft.width, effects.soft.height], [960, 540]);
    assert.deepEqual(picture(overhead), { before: [], after: [] }); assert.equal(mirrored.at.value.z, 0);
    assert.deepEqual(picture().before, [], 'the first picture after it has nothing to mirror');
    picture(); assert.equal(mirrored.at.value.z, 1);
    effects.rest(); assert.equal(mirrored.at.value.z, 0); assert.deepEqual(picture().before, []);
    effects.setLevel(1); picture(); picture();
    assert.deepEqual([effects.soft.width, effects.soft.height, effects.air.smooth.width], [480, 270, 480]);
    effects.setLevel(0); assert.equal(mirrored.at.value.z, 0); assert.equal(effects.soft.width, 1, 'its memory given back');
  } finally { effects.dispose(); }
  const none = setup({ copies: false });
  try { none.effects.setLevel(2); none.effects.set(stillState('storm', 22)); none.picture(); assert.deepEqual(none.picture(), { before: [], after: [] }, 'a canvas that cannot be copied'); } finally { none.effects.dispose(); }
});

test('what the player drives is mirrored where it is now, and not across the city after a reset', () => {
  const { effects, picture } = setup(), car = effects.subject = { position: new THREE.Vector3(10, 24, -30) }, { own, moved } = effects.shared;
  try {
    effects.setLevel(2); effects.set(stillState('rain', 12)); picture();
    car.position.x += .5; effects.before(new THREE.PerspectiveCamera());
    assert.deepEqual(moved.value.toArray(), [.5, 0, 0]); assert.ok(own.value.w > 2);
    effects.after(new THREE.PerspectiveCamera()); car.position.x += 400; effects.before(new THREE.PerspectiveCamera());
    assert.deepEqual(moved.value.toArray(), [0, 0, 0]);
  } finally { effects.dispose(); }
});

test('the renderer is left as it was, whatever happens', () => {
  const { effects, renderer, camera, canvas } = setup();
  try {
    effects.setLevel(2); effects.set(stillState('storm', 22)); effects.after(camera); renderer.broken = true;
    for (const draw of [() => effects.before(camera), () => effects.after(camera), () => effects.warm()]) {
      assert.throws(draw, /GPU failure/);
      assert.equal(renderer.target, canvas); assert.equal(renderer.alpha, .5); assert.equal(renderer.color.getHexString(), 'ff0000');
      assert.deepEqual([renderer.autoClear, renderer.xr.enabled, renderer.shadowMap.autoUpdate, renderer.info.autoReset], [true, true, true, true]);
    }
  } finally { effects.dispose(); }
});

test('every lit surface reads the same two mirrors', () => {
  assert.equal(sharedSurfaceUniforms.mirroredStreet, mirrored.street); assert.equal(sharedSurfaceUniforms.mirroredWater, mirrored.water); assert.equal(sharedSurfaceUniforms.mirroredAt, mirrored.at);
});

test('the water counts as in view while the card says some of it came through, and a while after', () => {
  const watch = new WaterWatch(), mesh = {}, answers = [];
  let ready = false, asked = 0, open = 0;
  const gl = { QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2, createQuery: () => ({}), isContextLost: () => false,
    beginQuery() { asked++; assert.equal(++open, 1, 'one question at a time'); }, endQuery() { open--; }, getQueryParameter: (query, name) => name === 1 ? ready : answers.shift() };
  const renderer = { getContext: () => gl }, picture = () => { mirrored.waterSeen = false; mesh.onBeforeRender(renderer); mesh.onAfterRender(renderer); return mirrored.waterSeen; };
  watch.watch(mesh);
  assert.equal(picture(), false); assert.equal(picture(), false); assert.equal(asked, 1, 'not asked again before it answers');
  ready = true; answers.push(true); assert.equal(picture(), true);
  let after = 0; for (let i = 0; i < 60; i++) { answers.push(false); if (picture()) after++; }
  assert.ok(after > 10 && after < 60, `${after} pictures more`);
  // A page whose surfaces have no mirrors never asks, and its streets need none
  asked = 0;
  const { effects, picture: drawn } = setup();
  try { setSurfaceDetail(false); picture(); assert.equal(asked, 0); effects.setLevel(2); effects.set({ ...stillState('rain', 12), wetness: 1 }); drawn(); assert.deepEqual(drawn().before, []); }
  finally { setSurfaceDetail(true); effects.dispose(); }
});
