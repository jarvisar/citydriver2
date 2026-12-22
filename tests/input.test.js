import test from 'node:test';
import assert from 'node:assert/strict';
import { Input } from '../src/input.js';

function fixture(t) {
  const listeners = new Map(), captures = new Map(), actions = [];
  const element = { style: { setProperty() {} }, classList: { add() {}, remove() {} }, offsetWidth: 120 };
  // (the round drive buttons where a phone has them, and the scene behind everything)
  const boxes = { boost: { left: 298, top: 738, width: 84, height: 84 }, drift: { left: 203, top: 766, width: 84, height: 84 } };
  const node = name => ({
    addEventListener(type, handler) { const key = `${name}:${type}`; listeners.set(key, [...(listeners.get(key) ?? []), handler]); },
    setPointerCapture(id) { captures.set(id, this); },
    hasPointerCapture(id) { return captures.get(id) === this; },
    releasePointerCapture(id) { captures.delete(id); },
    getBoundingClientRect() { return boxes[name] ?? { left: 0, top: 0, width: 390, height: 844 }; },
    blur() {}, matches: () => false, closest: () => null, offsetWidth: 120,
  });
  const scene = node('scene'), target = node('target'), boost = node('boost'), drift = node('drift');
  const previous = ['window', 'document'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  t.after(() => { for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });
  globalThis.window = Object.assign(node('window'), { innerWidth: 390, innerHeight: 844 });
  globalThis.document = {
    body: { dataset: {} },
    querySelector(selector) { return { '#touch-stick': element, '#scene': scene, '[data-drive-button="boost"]': boost, '[data-drive-button="handbrake"]': drift }[selector] ?? null; },
  };
  const input = new Input(action => actions.push(action));
  const pointer = (id, x = 0, y = 0, pointerType = 'touch') => ({ pointerId: id, clientX: x, clientY: y, pointerType, preventDefault() {} });
  const key = (code, more) => ({ code, target, preventDefault() {}, ...more });
  const looked = [], stick = input.touchStick;
  stick.available = () => true; stick.lookable = () => true; stick.onLook = (x, y) => looked.push([x, y]);
  return { input, stick, looked, captures, actions, pointer, key, event: (name, event = {}) => { for (const handler of listeners.get(name) ?? []) handler(event); } };
}

test('rotating the viewport releases HUD holds and captures before another gesture', t => {
  const f = fixture(t);
  f.event('boost:pointerdown', f.pointer(1)); f.event('drift:pointerdown', f.pointer(2));
  assert.equal(f.input.state.boost, true); assert.equal(f.input.state.handbrake, true);
  window.innerHeight = 760; f.event('window:resize');
  assert.equal(f.input.state.boost, true, 'the browser\'s bars sliding away let go of nothing');
  window.innerWidth = 844; f.event('window:resize');
  assert.equal(f.input.state.boost, false); assert.equal(f.input.state.handbrake, false);
  assert.equal(f.captures.size, 0);
  f.event('boost:pointerdown', f.pointer(3));
  assert.equal(f.input.state.boost, true);
  f.event('boost:pointercancel', f.pointer(3));
  assert.equal(f.input.state.boost, false);
});

test('pausing clears every held touch button and capture', t => {
  const f = fixture(t);
  f.event('boost:pointerdown', f.pointer(1)); f.event('drift:pointerdown', f.pointer(2));
  f.input.clear();
  assert.equal(f.captures.size, 0);
  assert.equal(f.input.state.sprint, false); assert.equal(f.input.state.jump, false);
});

test('releasing one of two fingers on a HUD button keeps the other hold', t => {
  const f = fixture(t);
  f.event('boost:pointerdown', f.pointer(1)); f.event('boost:pointerdown', f.pointer(2));
  f.event('boost:pointerup', f.pointer(1));
  assert.equal(f.input.state.boost, true);
  f.event('boost:lostpointercapture', f.pointer(2));
  assert.equal(f.input.state.boost, false);
});

const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-9, message ?? `${a} against ${b}`);
const TURN = 1.2 * Math.PI / 390;

test('a finger dragged off a held drive button looks round, and the button stays held', t => {
  const f = fixture(t), { stick, looked } = f;
  f.event('boost:pointerdown', f.pointer(1, 340, 780)); f.event('boost:pointermove', f.pointer(1, 340, 745));
  assert.equal(looked.length, 0, 'a thumb rolling about on it turns nothing'); assert.equal(stick.lookPointer, null);
  f.event('boost:pointermove', f.pointer(1, 340, 700));
  assert.equal(stick.lookPointer, 1); assert.equal(f.input.state.boost, true); assert.deepEqual(looked, [[0, 0]], 'the way off it is not a jump');
  f.event('boost:pointermove', f.pointer(1, 320, 680));
  near(looked[1][0], -20 * TURN); near(looked[1][1], -20 * TURN * .7);
  assert.equal(stick.pointer, null, 'and drives nothing'); assert.equal(f.input.state.touchStick, null);
  f.event('boost:pointermove', f.pointer(1, 340, 760)); assert.equal(stick.lookPointer, null, 'back on it, it looks no more'); assert.equal(looked.length, 2);
  f.event('boost:pointerup', f.pointer(1, 340, 760));
  assert.equal(stick.lookPointer, null); assert.equal(f.input.state.boost, false);
});

test('one thumb has both drive buttons from between them, and slides from one to the other', t => {
  const f = fixture(t), { input, looked } = f, held = () => [input.state.boost, input.state.handbrake];
  f.event('boost:pointerdown', f.pointer(1, 293, 794)); assert.deepEqual(held(), [true, true], 'between them');
  f.event('boost:pointermove', f.pointer(1, 340, 780)); assert.deepEqual(held(), [true, false]);
  f.event('boost:pointermove', f.pointer(1, 293, 794)); assert.deepEqual(held(), [true, true]);
  f.event('boost:pointermove', f.pointer(1, 245, 808)); assert.deepEqual(held(), [false, true]);
  assert.equal(looked.length, 0, 'and the view stays put');
  f.event('boost:pointermove', f.pointer(1, 245, 700)); assert.deepEqual(held(), [false, true], 'off them, the last one is still held');
  f.event('drift:pointerdown', f.pointer(2, 245, 808)); f.event('boost:pointerup', f.pointer(1, 245, 700));
  assert.deepEqual(held(), [false, true], 'and another finger keeps its own'); f.event('drift:pointerup', f.pointer(2, 245, 808));
  assert.deepEqual(held(), [false, false]);
  f.event('boost:pointerdown', f.pointer(3, 293, 794, 'mouse')); assert.deepEqual(held(), [true, false], 'a mouse presses what it clicks');
});

test('a drag off a drive button waits for a view that turns, and for a finger on the scene', t => {
  const f = fixture(t), { stick, looked } = f;
  stick.lookable = () => false;
  f.event('drift:pointerdown', f.pointer(1, 250, 780)); f.event('drift:pointermove', f.pointer(1, 150, 780));
  assert.equal(looked.length, 0); assert.equal(f.input.state.handbrake, true);
  stick.lookable = () => true;
  f.event('drift:pointermove', f.pointer(1, 125, 780)); assert.equal(stick.lookPointer, 1);
  assert.deepEqual(looked, [[0, 0]], 'what was dragged overhead is not made up for');
  f.event('boost:pointerdown', f.pointer(2, 340, 780)); f.event('boost:pointermove', f.pointer(2, 340, 700));
  assert.equal(stick.lookPointer, 1, 'one button finger at a time');
  f.event('scene:pointerdown', f.pointer(3, 300, 400));
  const before = looked.length; f.event('drift:pointermove', f.pointer(1, 60, 780));
  assert.equal(looked.length, before); assert.equal(stick.lookPointer, 3);
  f.event('scene:pointerup', f.pointer(3, 300, 400)); f.event('drift:pointermove', f.pointer(1, 55, 780));
  assert.deepEqual(looked.slice(before), [[0, 0]], 'and it starts over once that finger lifts');
  const over = looked.length;
  f.event('boost:pointerdown', f.pointer(9, 340, 780, 'mouse')); f.event('boost:pointermove', f.pointer(9, 200, 600, 'mouse'));
  assert.equal(looked.length, over, 'a mouse has a look of its own');
});

test('pause, resize and a new view end a look from a drive button', t => {
  const f = fixture(t), { stick, looked } = f;
  let id = 0;
  for (const [end, holds] of [[() => f.input.clear(), false], [() => { window.innerWidth = 844; f.event('window:resize'); }, false], [() => stick.releaseLook(), true]]) {
    f.event('boost:pointerdown', f.pointer(++id, 340, 780)); f.event('boost:pointermove', f.pointer(id, 340, 700));
    assert.equal(stick.lookPointer, id); end();
    assert.equal(stick.lookPointer, null); assert.equal(f.input.state.boost, holds);
    const before = looked.length; f.event('boost:pointermove', f.pointer(id, 340, 690));
    assert.ok(looked.slice(before).every(([x, y]) => !x && !y), 'nothing turns until it moves on');
  }
});

test('C looks behind while it is held, along with whatever drives, and G alone opens the garage', t => {
  const f = fixture(t), { input, stick } = f;
  assert.equal(input.state.lookBehind, false);
  f.event('scene:pointerdown', f.pointer(1, 60, 600)); f.event('scene:pointermove', f.pointer(1, 60, 560));
  f.event('window:keydown', f.key('KeyC'));
  assert.equal(input.state.lookBehind, true); assert.equal(input.state.lookBehind, true);
  assert.equal(stick.pointer, 1, 'the stick keeps its thumb'); assert.ok(input.state.touchStick.y > 0);
  f.event('window:keyup', f.key('KeyC')); assert.equal(input.state.lookBehind, false);
  f.event('window:keydown', f.key('KeyC', { ctrlKey: true })); assert.equal(input.state.lookBehind, false, 'copying is not looking');
  assert.ok(!f.actions.includes('car'));
  f.event('window:keydown', f.key('KeyG')); assert.equal(f.actions.at(-1), 'car');
  input.gamepad.state = { lookBehind: true }; assert.equal(input.state.lookBehind, true);
  input.xrActive = true; assert.equal(input.state.lookBehind, false);
});
