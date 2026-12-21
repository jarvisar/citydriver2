import test from 'node:test';
import assert from 'node:assert/strict';
import { CameraPreferences } from '../src/camera-preferences.js';

const storage = value => ({ value, writes: 0, getItem() { return this.value; }, setItem(key, value) { this.value = value; this.writes++; } });
test('camera settings survive reload, isolate input devices and keep driving separate from walking', () => {
  const saved = storage(), preferences = new CameraPreferences(saved), calls = [];
  preferences.setInput('touch', { sensitivity: .5, invertY: true });
  preferences.setInput('controller', { sensitivity: 1.5 });
  preferences.setProfile('walking', { view: 2, zoom: .75 });
  preferences.setProfile('driving', { view: 0, zoom: 4, height: .5 });
  preferences.toggle('autoCenter'); preferences.setInput('mouse', { invertX: true });
  const restored = new CameraPreferences(saved);
  for (const source of ['touch', 'mouse', 'controller']) restored.look(source, .2, .4, (...args) => calls.push(args));
  assert.deepEqual(calls.slice(0, 2), [[.1, -.2, 'touch'], [-.2, .4, 'mouse']]);
  assert.equal(restored.autoCenter, false); assert.equal(restored.mouseLook, true);
  assert.ok(Math.abs(calls[2][0] - .3) < 1e-9 && Math.abs(calls[2][1] - .6) < 1e-9);
  assert.deepEqual(restored.profiles, { driving: { view: 0, zoom: 4, height: .5 }, walking: { view: 2, zoom: .75, height: 1 } });
  restored.resetInput('touch'); assert.deepEqual(restored.inputs.touch, { sensitivity: 1, invertX: false, invertY: false });
  assert.equal(restored.inputs.controller.sensitivity, 1.5);
  const writes = saved.writes;
  restored.setProfile('driving', { zoom: 4 }); restored.setProfile(null, { view: 2 });
  assert.equal(saved.writes, writes, 'unchanged and title views do not write');
});

test('bad saved camera data and denied storage cannot break controls', () => {
  for (const raw of ['bad json', 'null', '42', JSON.stringify({ inputs: { touch: { sensitivity: -1, invertY: 'yes' } }, profiles: { driving: { view: 99, zoom: -2 } } })]) {
    const preferences = new CameraPreferences(storage(raw));
    assert.deepEqual(preferences.inputs.touch, { sensitivity: 1, invertX: false, invertY: false });
    assert.deepEqual(preferences.profiles.driving, { view: 1, zoom: 1, height: 1 });
    preferences.setProfile('walking', { view: NaN, zoom: Infinity });
    assert.deepEqual(preferences.profiles.walking, { view: 1, zoom: 1, height: 1 });
  }
  const preferences = new CameraPreferences({ getItem() { throw Error('blocked'); }, setItem() { throw Error('quota'); } });
  preferences.setInput('mouse', { sensitivity: 100, invertY: true });
  assert.deepEqual(preferences.inputs.mouse, { sensitivity: 2, invertX: false, invertY: true });
});

test('old camera saves keep their perspective, distance, height and look controls in the three views', () => {
  const four = [[0, 1], [0, .45], [1, 1], [2, 1]], six = [0, 0, 1, 1, 2, 3].map(view => four[view]);
  for (const [version, expected] of [[undefined, six], [2, four]]) for (let view = 0; view < expected.length; view++) {
    const saved = storage(JSON.stringify({ version, inputs: { mouse: { sensitivity: .75, invertY: true } },
      profiles: { driving: { view, zoom: 2.5 }, walking: { view: expected.length - 1, zoom: .6 } } }));
    const preferences = new CameraPreferences(saved), [now, height] = expected[view];
    assert.deepEqual(preferences.profiles.driving, { view: now, zoom: 2.5, height });
    assert.deepEqual(preferences.profiles.walking, { view: 2, zoom: .6, height: 1 });
    assert.deepEqual(preferences.inputs.mouse, { sensitivity: .75, invertX: false, invertY: true });
    assert.equal(saved.writes, 0, 'loading a title camera does not write preferences');
    preferences.setProfile('walking', { zoom: .8 });
    assert.equal(JSON.parse(saved.value).version, 3);
    assert.deepEqual(new CameraPreferences(saved).profiles, preferences.profiles, 'new indices do not migrate a second time');
  }
});
