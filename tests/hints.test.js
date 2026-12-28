import test from 'node:test';
import assert from 'node:assert/strict';
import { setupHints } from '../src/hints.js';

// A drive in a car, with nothing told yet
function drive({ device = 'keys' } = {}) {
  const said = [], game = { started: true, paused: false, mode: 'free' };
  const vehicle = { carId: 'coast', pilot: null, walker: null, drift: {}, drifting: false, driftMode: 'hold', speed: 20, s: 0, u: 0, stats: { topSpeed: 30 } };
  const hints = setupHints({ game, vehicle, traffic: { enabled: true, vehicles: [] }, taxi: {}, demolition: {}, autodrive: {}, emergency: {},
    input: { gamepad: {} }, rendering: { gaze: {} }, mouseLook: { mouse: {} }, looking: () => false, hasJetpack: () => false, device: () => device, toast: text => said.push(text) });
  return { said, game, vehicle, hints, wait(seconds) { for (let t = 0; t < seconds; t += .1) hints.step(.1); } };
}

test('how to drift is told once, after a while going fast, by the name of the button in hand', () => {
  for (const [device, button] of [['keys', 'Space'], ['pad', 'X'], ['vr', 'the left grip'], ['touch', 'Drift']]) {
    const { said, hints, wait } = drive({ device });
    wait(7); hints.frame(.1, 1e5, 0); assert.deepEqual(said, []);
    wait(2); hints.frame(.1, 1e5, 0);
    assert.deepEqual(said, [`Hold ${button} and steer to drift \u00b7 Let go for a turbo`]);
    wait(20); hints.frame(.1, 2e5, 0); assert.equal(said.length, 1);
  }
});

test('hints wait for the toast showing, and for each other', () => {
  const { said, hints, wait } = drive();
  wait(9); hints.fellShort();
  hints.frame(.1, 1e5, 1e5); assert.equal(said.length, 0);
  hints.frame(.1, 1e5 + 900, 1e5); assert.equal(said.length, 1);
  hints.frame(.1, 1e5 + 5000, 1e5); assert.equal(said.length, 1);
  hints.frame(.1, 1e5 + 8000, 1e5); assert.match(said[1], /^The river jump requires a long run-up\. Hold Shift/);
});

test('a hint that no longer applies when its turn comes is dropped, and asked for again later', () => {
  const { said, vehicle, hints, wait } = drive();
  wait(9); vehicle.walker = {};
  hints.frame(.1, 1e5, 0); assert.deepEqual(said, []);
  vehicle.walker = null; wait(.2); hints.frame(.1, 1e5, 0); assert.equal(said.length, 1);
});
