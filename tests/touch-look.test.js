import test from 'node:test';
import assert from 'node:assert/strict';
import { TouchStick, thirdPersonDrivingInput } from '../src/touch-stick.js';

function fixture(t, { width = 390, height = 844, box = { left: 0, top: 0, width, height } } = {}) {
  const previous = globalThis.window, events = new Map(), handlers = new Map(), captures = new Set(), looked = [], zoomed = [];
  globalThis.window = { innerWidth: width, innerHeight: height, addEventListener(type, fn) { events.set(type, fn); } };
  t.after(() => { globalThis.window = previous; });
  const zone = { addEventListener(type, fn) { handlers.set(type, fn); }, getBoundingClientRect: () => box, setPointerCapture(id) { captures.add(id); }, hasPointerCapture: id => captures.has(id), releasePointerCapture(id) { captures.delete(id); } };
  const element = { style: { setProperty() {} }, classList: { add() {}, remove() {} }, offsetWidth: 120 };
  let drives = 0;
  const stick = new TouchStick(element, () => drives++, zone);
  stick.available = () => true; stick.lookable = () => true; stick.onLook = (x, y) => looked.push([x, y]); stick.onZoom = factor => zoomed.push(factor);
  const event = (id, x, y, timeStamp = 0) => ({ pointerId: id, clientX: x, clientY: y, timeStamp, pointerType: 'touch', preventDefault() {} });
  const send = type => (...args) => handlers.get(type)(event(...args));
  return { stick, looked, zoomed, captures, events, event, down: send('pointerdown'), move: send('pointermove'),
    up: id => { handlers.get('pointerup')(event(id, 0, 0)); captures.delete(id); handlers.get('lostpointercapture')(event(id, 0, 0)); }, get drives() { return drives; } };
}
const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-9, message ?? `${a} against ${b}`);
const product = factors => factors.reduce((a, b) => a * b, 1);

test('the left of the scene drives and the rest looks round, each on its own', t => {
  // (the scene can be narrower than the window, and off its edge)
  const f = fixture(t, { width: 1000, height: 500, box: { left: 100, top: 0, width: 800, height: 500 } }), { stick, looked } = f;
  f.down(1, 459, 300); assert.equal(stick.pointer, 1); assert.equal(stick.lookPointer, null); f.up(1);
  f.down(2, 461, 300); assert.equal(stick.pointer, null); assert.equal(stick.lookPointer, 2);
  assert.deepEqual(looked, [[0, 0]], 'landing says a finger holds the view');
  f.move(2, 511, 280);
  near(looked[1][0], 50 / 500 * 1.2 * Math.PI); near(looked[1][1], -20 / 500 * 1.2 * Math.PI * .7);
  assert.equal(f.drives, 0); assert.equal(stick.engaged, false, 'looking takes no control of the car');
  assert.deepEqual(stick.vector, { x: 0, y: 0 });
  f.move(2, 200, 280); assert.equal(stick.lookPointer, 2, 'a finger keeps its role across the scene');
  f.up(2); assert.equal(stick.lookPointer, null);
});

test('the stick stays where the thumb came down, however far it goes, and steers as well from out there', t => {
  const f = fixture(t), { stick } = f, { style } = stick.element;
  f.down(1, 90, 600);
  assert.deepEqual([style.left, style.top], ['90px', '600px'], 'it comes up under the thumb');
  // Creeping up the screen past the rim (46 px), then aside: the base does not come along
  f.move(1, 90, 554); const rim = { ...stick.wheel }; f.move(1, 90, 460);
  assert.deepEqual([style.left, style.top], ['90px', '600px']); assert.deepEqual(stick.wheel, rim, 'past the rim is no harder a push');
  const steer = (x, y) => { f.move(1, 90 + x, 600 - y); return stick.wheel.x; };
  near(steer(30, 140), steer(30, 46), 'as much aside steers as hard from 140 px up as from the rim');
  assert.ok(steer(30, 140) > .5); assert.ok(stick.vector.x < .3, 'while on foot the way to go is the way the thumb is');
  // and further aside it goes on to full lock, whatever the height
  f.move(1, 250, 540); assert.equal(thirdPersonDrivingInput(stick.wheel).right, 1); assert.ok(thirdPersonDrivingInput(stick.wheel).forward < .7, 'easing the gas for the turn');
  // Within the rim, and out to the side, the two are one
  for (const [x, y] of [[20, 25], [-30, 10], [90, 0], [90, -20], [20, -30]]) { f.move(1, 90 + x, 600 - y); near(stick.wheel.x, stick.vector.x); near(stick.wheel.y, stick.vector.y); }
  // Pulled well down and aside it steers more, and still brakes in full
  f.move(1, 130, 740); assert.ok(stick.wheel.x > stick.vector.x + .1); assert.equal(thirdPersonDrivingInput(stick.wheel).brake, 1);
  f.up(1); assert.deepEqual(stick.wheel, { x: 0, y: 0 }); assert.deepEqual([style.left, style.top], ['90px', '600px'], 'and fades where it was');
  f.down(2, 60, 700); assert.deepEqual([style.left, style.top], ['60px', '700px']);
});

test('a small screen turns no faster than one 320 px across', t => {
  const f = fixture(t, { width: 280, height: 600 });
  f.down(1, 200, 300); f.move(1, 232, 300);
  near(f.looked.at(-1)[0], 32 / 320 * 1.2 * Math.PI);
});

test('one thumb drives and another drags the view without changing the stick', t => {
  const f = fixture(t), { stick, looked } = f;
  f.down(1, 60, 600); f.move(1, 70, 570);
  const vector = { ...stick.vector };
  f.down(2, 280, 430); f.move(2, 320, 410);
  assert.deepEqual(stick.vector, vector); assert.equal(f.drives, 1);
  assert.ok(looked.at(-1)[0] > 0 && looked.at(-1)[1] < 0);
  assert.deepEqual([...f.captures], [1, 2]);
  f.down(3, 100, 420); f.move(3, 140, 500);
  assert.equal(stick.pointer, 1); assert.equal(stick.lookPointer, 2); assert.equal(looked.length, 2, 'another on the left does nothing');
  assert.deepEqual(stick.vector, vector); assert.deepEqual([...f.captures], [1, 2]);
});

test('lifting the driving thumb never promotes the look thumb or jumps a replacement stick', t => {
  const f = fixture(t), { stick, looked } = f;
  f.down(1, 60, 600); f.move(1, 60, 550); f.down(2, 280, 430);
  f.up(1); f.move(2, 100, 430);
  assert.equal(stick.pointer, null); assert.equal(stick.lookPointer, 2);
  assert.deepEqual(stick.vector, { x: 0, y: 0 }); assert.ok(looked.at(-1)[0] < 0);
  f.down(3, 80, 600); assert.deepEqual(stick.vector, { x: 0, y: 0 }); f.move(3, 80, 590);
  assert.equal(stick.pointer, 3); assert.equal(stick.lookPointer, 2);
  assert.ok(stick.vector.y > 0 && stick.vector.y < .3);
  f.up(2); assert.equal(stick.pointer, 3); assert.equal(stick.lookPointer, null);
});

test('two fingers on the view pinch, and the one left looks on without a jump', t => {
  const f = fixture(t), { stick, looked, zoomed } = f;
  f.down(1, 60, 600); f.move(1, 60, 560);
  const vector = { ...stick.vector };
  f.down(2, 200, 300); f.down(3, 300, 300);
  assert.equal(stick.lookPointer, 2, 'a pinch holds the view too');
  const before = looked.length;
  f.move(2, 190, 300); near(zoomed[0], 100 / 110); f.move(3, 390, 300); near(zoomed[1], 110 / 200);
  f.move(3, 240, 300); assert.ok(zoomed[2] > 1, 'fingers closing move the camera out');
  assert.equal(looked.length, before, 'and nothing turns'); assert.deepEqual(stick.vector, vector);
  f.down(4, 350, 500); assert.equal(stick.fingers.size, 2, 'a third finger is left out');
  f.up(2); assert.equal(stick.lookPointer, 3);
  f.move(3, 250, 300); near(looked.at(-1)[0], 10 / 390 * 1.2 * Math.PI); assert.equal(zoomed.length, 3);
  // Fingers all but touching can't throw the camera
  f.down(5, 251, 300); f.move(5, 252, 300); f.move(5, 270, 300); near(product(zoomed.slice(3)), 1);
});

test('overhead the whole scene drives, and two fingers landing together pinch', t => {
  const f = fixture(t), { stick, looked, zoomed } = f;
  stick.lookable = () => false;
  f.down(1, 300, 400, 1000); assert.equal(stick.pointer, 1, 'the right side drives too');
  f.move(1, 302, 400, 1050); f.down(2, 202, 400, 1200);
  assert.equal(stick.pointer, null); assert.equal(stick.lookPointer, null, 'nothing holds a view that cannot turn');
  assert.deepEqual([...f.captures], [1, 2]);
  f.move(1, 352, 400); near(product(zoomed), 100 / 150); f.move(2, 252, 400); near(product(zoomed), 1);
  assert.equal(f.drives, 0); assert.equal(looked.length, 0);
  f.up(2); f.move(1, 352, 200);
  assert.equal(stick.pointer, null, 'the finger left never turns into a drive'); assert.equal(f.drives, 0); assert.equal(zoomed.length, 2);
  f.down(3, 352, 300); f.move(3, 352, 400); near(zoomed[2], .5); f.up(3); f.up(1);
  f.down(4, 300, 400, 5000); f.move(4, 300, 360, 5020); assert.equal(f.drives, 1, 'lifted, the next one drives');
  f.down(5, 200, 400, 5040); assert.equal(stick.pointer, 4, 'a finger already driving is no pinch'); assert.equal(stick.fingers.size, 0); f.up(5); f.up(4);
  f.down(6, 300, 400, 6000); f.down(7, 200, 400, 6251); assert.equal(stick.pointer, 6, 'nor is one that came late'); assert.equal(stick.fingers.size, 0);
});

test('pause, resize and an unavailable camera release capture without moving either control', t => {
  const f = fixture(t), { stick, captures, events, looked, zoomed } = f;
  f.down(1, 60, 600); window.innerHeight = 700; events.get('resize')(); assert.equal(stick.pointer, 1, 'the browser\'s bars sliding away take nothing from the thumb'); f.up(1);
  for (const clear of [() => stick.clear(), () => { window.innerWidth = 844; events.get('resize')(); }]) {
    f.down(1, 60, 600); f.down(2, 280, 430); f.down(3, 280, 530); clear();
    assert.equal(stick.pointer, null); assert.equal(stick.lookPointer, null); assert.equal(captures.size, 0);
    const before = looked.length; f.move(2, 320, 430); f.move(3, 300, 530); f.move(1, 60, 500);
    assert.equal(looked.length, before); assert.equal(zoomed.length, 0); assert.equal(f.drives, 0);
  }
  f.down(2, 280, 430); stick.lookable = () => false;
  const before = looked.length; f.move(2, 320, 430);
  assert.equal(looked.length, before); assert.equal(stick.lookPointer, null); assert.equal(captures.size, 0);
  // and a pinch overhead ends with its view as well
  f.down(4, 280, 430, 100); f.down(5, 280, 530, 110); stick.lookable = () => true; f.move(5, 280, 600);
  assert.equal(zoomed.length, 0); assert.equal(captures.size, 0);
  // so does one the camera changes under as it zooms
  f.down(6, 280, 430); f.down(7, 280, 530); stick.onZoom = factor => { zoomed.push(factor); stick.releaseLook(); };
  f.move(7, 280, 600); f.move(7, 280, 650); assert.equal(zoomed.length, 1); assert.equal(captures.size, 0);
});
