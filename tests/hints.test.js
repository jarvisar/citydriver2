import test from 'node:test';
import assert from 'node:assert/strict';
import { setupHints } from '../src/hints.js';
import { renderControls } from '../src/controls-list.js';

test('Controls follows touch layout and view, and updates drift help for each device', () => {
  const list = { dataset: {} };
  for (const device of ['keys', 'pad', 'touch']) {
    renderControls(list, device, { tap: false, swapped: false, overhead: false });
    assert.match(list.innerHTML, /Hold and steer to drift/);
    renderControls(list, device, { tap: true, swapped: false, overhead: false });
    assert.match(list.innerHTML, /Tap while steering/);
  }
  renderControls(list, 'touch', { tap: true, swapped: true, overhead: false });
  assert.match(list.innerHTML, /Right thumb.*Drag to steer/);
  assert.match(list.innerHTML, /Left thumb.*Drag to look around/);
  renderControls(list, 'touch', { tap: true, swapped: true, overhead: true });
  assert.match(list.innerHTML, /Drag anywhere to drive/);
  assert.match(list.innerHTML, /Hold to brake/);
  assert.doesNotMatch(list.innerHTML, /Tap while steering|Drag to look around|steer to spin/);
});

// A drive in a car, with nothing told yet
function drive({ device = 'keys', looking = () => true } = {}) {
  const said = [], game = { started: true, paused: false, mode: 'free' };
  const vehicle = { carId: 'coast', pilot: null, walker: null, drift: {}, drifting: false, driftMode: 'hold', speed: 20, s: 0, u: 0, stats: { topSpeed: 30 } };
  const hints = setupHints({ game, vehicle, traffic: { enabled: true, vehicles: [] }, taxi: {}, demolition: {}, autodrive: {}, emergency: {},
    input: { gamepad: {} }, rendering: { gaze: {} }, mouseLook: { mouse: {} }, looking, hasJetpack: () => false, device: () => device, toast: text => said.push(text) });
  return { said, game, vehicle, hints, wait(seconds) { for (let t = 0; t < seconds; t += .1) hints.step(.1); } };
}

test('how to drift is told once, after a while going fast, by the name of the button in hand', () => {
  for (const [device, button] of [['keys', 'Space'], ['pad', 'X'], ['vr', 'the left grip'], ['touch', 'Drift']]) {
    const { said, hints, wait } = drive({ device });
    wait(7); hints.frame(.1, 1e5, 0); assert.deepEqual(said, []);
    wait(2); hints.frame(.1, 1e5, 0);
    assert.deepEqual(said, [`Hold ${button} and steer to drift. Release for a turbo.`]);
    wait(20); hints.frame(.1, 2e5, 0); assert.equal(said.length, 1);
  }
});

test('overhead touch driving offers a trick and saves the spin hint for a view with steering', () => {
  let overhead = true;
  const { hints, said } = drive({ device: 'touch', looking: () => !overhead });
  hints.jumped({ air: 1.1 }); hints.frame(.1, 1e5, 0);
  assert.match(said[0], /Tap Drift at takeoff/);
  overhead = false;
  hints.jumped({ air: 1.1 }); hints.frame(.1, 2e5, 0);
  assert.match(said[1], /hold Drift and steer to spin/);
});

test('queued drift help follows Tap to drift and skips overhead touch driving', () => {
  let overhead = true;
  const { hints, said, vehicle, wait } = drive({ device: 'touch', looking: () => !overhead });
  wait(9); hints.frame(.1, 1e5, 0);
  assert.deepEqual(said, []);
  overhead = false;
  wait(9); hints.frame(.1, 2e5, 2e5);
  vehicle.driftMode = 'tap';
  wait(.2); hints.frame(.1, 2e5 + 900, 2e5);
  assert.deepEqual(said, ['Tap Drift while steering to drift. Tap again for a turbo.']);
});

test('hints wait for the toast showing, and for each other', () => {
  const { said, hints, wait } = drive();
  wait(9); hints.fellShort();
  hints.frame(.1, 1e5, 1e5); assert.equal(said.length, 0);
  hints.frame(.1, 1e5 + 900, 1e5); assert.equal(said.length, 1);
  hints.frame(.1, 1e5 + 5000, 1e5); assert.equal(said.length, 1);
  hints.frame(.1, 1e5 + 8000, 1e5); assert.match(said[1], /Hold Shift to clear the river/);
});

test('a hint that no longer applies when its turn comes is dropped, and asked for again later', () => {
  const { said, vehicle, hints, wait } = drive();
  wait(9); vehicle.walker = {};
  hints.frame(.1, 1e5, 0); assert.deepEqual(said, []);
  vehicle.walker = null; wait(.2); hints.frame(.1, 1e5, 0); assert.equal(said.length, 1);
});
