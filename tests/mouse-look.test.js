import test from 'node:test';
import assert from 'node:assert/strict';
import { MouseLook } from '../src/mouse-look.js';

// Node has no page: a stand-in document and scene that grant every lock, with
// raw input as a current browser does, or as an older one that ignores the option
function fixture({ mouse = true, automatic = false, engaged = false, raw = true } = {}) {
  const document = new EventTarget(), element = new EventTarget(), calls = { requests: 0, options: [], exits: 0, releases: 0, captures: 0, looks: [], zooms: [] };
  const fire = (target, type, fields = {}) => { const event = Object.assign(new Event(type, { cancelable: true }), fields); target.dispatchEvent(event); return event; };
  document.pointerLockElement = null;
  document.exitPointerLock = () => { document.pointerLockElement = null; calls.exits++; fire(document, 'pointerlockchange'); };
  element.clientWidth = 1280; element.clientHeight = 720;
  const grant = () => { document.pointerLockElement = element; fire(document, 'pointerlockchange'); };
  element.requestPointerLock = options => {
    calls.requests++; calls.options.push(raw && Boolean(options?.unadjustedMovement)); grant();
    return raw ? Promise.resolve() : undefined;
  };
  globalThis.document = document;
  globalThis.matchMedia = () => ({ matches: mouse });
  const state = { lookable: true, automatic, engaged, zoomable: true, release: undefined };
  const look = new MouseLook(element, { lookable: () => state.lookable, automatic: () => state.automatic, engaged: () => state.engaged, zoomable: () => state.zoomable,
    look: (yaw, pitch) => calls.looks.push([yaw, pitch]), zoom: factor => calls.zooms.push(factor),
    released: () => { calls.releases++; return state.release; }, captured: () => calls.captures++ });
  // (the player taking the pointer back: Escape)
  const escape = () => { document.pointerLockElement = null; fire(document, 'pointerlockchange'); };
  const click = (button = 0) => { fire(document, 'mousedown', { button }); fire(element, 'mousedown', { button }); };
  const move = (movementX, movementY = 0) => fire(element, 'mousemove', { movementX, movementY });
  return { document, element, calls, state, look, fire, escape, click, move, grant };
}
const refusal = name => Promise.reject(new DOMException('refused', name)), settled = () => new Promise(resolve => setImmediate(resolve));
test.afterEach(() => { delete globalThis.document; delete globalThis.matchMedia; });

test('in a window a click on the scene takes the pointer, and it looks round from then on', () => {
  const { document, element, calls, state, look, fire, click } = fixture();
  look.update(); look.update();
  assert.equal(calls.requests, 0, 'nothing is taken unasked');
  fire(element, 'mousemove', { movementX: 40, movementY: -20 });
  assert.equal(calls.looks.length, 0, 'a free pointer does not look round');
  click(2);
  assert.equal(calls.requests, 0, 'only the main button takes it');
  click();
  assert.equal(calls.requests, 1); assert.equal(document.pointerLockElement, element); assert.equal(calls.captures, 1);
  look.update(); assert.equal(calls.requests, 1, 'asked once');
  fire(element, 'mousemove', { movementX: 40, movementY: -20 });
  assert.equal(calls.looks.length, 1);
  assert.ok(calls.looks[0][0] > 0 && calls.looks[0][1] < 0, 'right turns right, up looks up');
  // Paused or in a menu: moves are ignored at once, and the pointer is let go
  state.lookable = false;
  fire(element, 'mousemove', { movementX: 40, movementY: 0 });
  assert.equal(calls.looks.length, 1);
  look.update();
  assert.equal(calls.exits, 1); assert.equal(document.pointerLockElement, null); assert.equal(calls.releases, 0, 'the game let it go');
  // Back to the drive, it is taken again without another click
  state.lookable = true; look.update();
  assert.equal(calls.requests, 2); assert.equal(document.pointerLockElement, element);
});

test('a click while it may not look round takes nothing', () => {
  const { calls, state, look, click } = fixture();
  state.lookable = false; click(); look.update();
  assert.equal(calls.requests, 0);
  state.lookable = true; look.update();
  assert.equal(calls.requests, 0, 'nor is it wanted later');
});

test('in fullscreen the pointer is taken without a click', () => {
  const { calls, state, look } = fixture({ automatic: true });
  look.update();
  assert.equal(calls.requests, 1);
  // Taken once, it stays wanted after fullscreen is left by F or the switch
  state.automatic = false; look.update();
  assert.equal(calls.exits, 0);
});

test('engaged, the pointer is taken as the drive starts, and let go when that no longer holds', () => {
  const { document, element, calls, state, look, click } = fixture({ engaged: true });
  state.lookable = false; look.update();
  assert.equal(calls.requests, 0, 'nothing is taken on the title');
  state.lookable = true; look.update(); look.update();
  assert.equal(calls.requests, 1); assert.equal(look.locked, true);
  // A click on the scene meanwhile notes nothing: switched off in the settings, or a controller taken up, it is let go
  click(); state.engaged = false; look.update();
  assert.equal(document.pointerLockElement, null); assert.equal(calls.exits, 1); assert.equal(calls.releases, 0);
  look.update(); assert.equal(calls.requests, 1);
  // Then a click on the scene still takes it
  click(); look.update();
  assert.equal(calls.requests, 2); assert.equal(document.pointerLockElement, element);
});

test('engaged, the pointer is taken again on resuming after Escape, once the browser allows it', async t => {
  const { document, element, calls, state, look, fire, escape, grant } = fixture({ engaged: true });
  let now = 5000, refuse = null;
  t.mock.method(performance, 'now', () => now);
  element.requestPointerLock = options => { calls.requests++; assert.ok(options.unadjustedMovement); if (refuse) return refusal(refuse); grant(); return Promise.resolve(); };
  look.update(); assert.equal(look.locked, true);
  escape(); state.lookable = false; look.update();
  assert.equal(calls.releases, 1); assert.equal(look.locked, false);
  // Resumed .4 s later: too soon for Chromium
  now += 400; refuse = 'SecurityError'; state.lookable = true;
  look.update(); await settled();
  for (; now < 6290; now += 16) look.update();
  assert.equal(calls.requests, 2, 'refused, and not asked for every frame');
  now = 6301; refuse = null; look.update();
  assert.equal(calls.requests, 3); assert.equal(look.locked, true); assert.equal(calls.captures, 2);
  // Refused for good after that, it waits for a click or a key
  escape(); now += 1000; refuse = 'SecurityError';
  look.update(); assert.equal(calls.requests, 3, 'nor is it asked for unprompted');
  fire(document, 'keydown'); look.update(); await settled();
  now += 400; look.update(); await settled();
  assert.equal(calls.requests, 5);
  for (let i = 0; i < 200; i++) { now += 16; look.update(); }
  assert.equal(calls.requests, 5);
  fire(document, 'keydown'); refuse = null; look.update();
  assert.equal(calls.requests, 6); assert.equal(look.locked, true);
});

test('Escape takes the pointer back: the drive hears it, and a click is wanted again', () => {
  const { document, calls, look, escape, click } = fixture();
  click(); escape();
  assert.equal(calls.releases, 1);
  look.update(); look.update();
  assert.equal(calls.requests, 1, 'not taken again unclicked');
  click(); assert.equal(calls.requests, 2); assert.equal(document.pointerLockElement !== null, true);
});

test('the browser letting go with fullscreen is no taking back', () => {
  const { calls, state, look, escape, click } = fixture();
  click(); state.release = false; escape();
  assert.equal(calls.releases, 1);
  look.update();
  assert.equal(calls.requests, 2, 'still wanted: taken again');
});

test('a refused lock is asked for again only after a click or a key', async () => {
  const { document, element, calls, look, fire } = fixture({ engaged: true });
  element.requestPointerLock = options => { calls.requests++; void options.unadjustedMovement; return refusal(calls.requests > 1 ? 'SecurityError' : 'NotAllowedError'); };
  for (let i = 0; i < 5; i++) { look.update(); await settled(); }
  assert.equal(calls.requests, 1);
  fire(document, 'keydown', { repeat: true }); look.update();
  assert.equal(calls.requests, 1, 'a held key is no new press');
  fire(document, 'keydown'); look.update();
  fire(document, 'mousedown'); look.update();
  for (let i = 0; i < 5; i++) { look.update(); await settled(); }
  assert.equal(calls.requests, 3, 'with no Escape before it, a security error is a refusal like any other');
  fire(document, 'fullscreenchange'); look.update(); look.update();
  assert.equal(calls.requests, 4, 'nor does going fullscreen, which allows one, go by');
});

test('raw input is asked for, and a browser without it is asked plainly from then on', async () => {
  const known = fixture({ engaged: true });
  known.look.update();
  assert.deepEqual(known.calls.options, [true]);
  const { element, calls, state, look, grant } = fixture({ engaged: true });
  element.requestPointerLock = options => {
    calls.requests++; calls.options.push(Boolean(options?.unadjustedMovement));
    if (options) return refusal('NotSupportedError');
    grant(); return Promise.resolve();
  };
  look.update(); assert.equal(look.locked, false);
  await settled();
  assert.deepEqual(calls.options, [true, false]); assert.equal(look.locked, true, 'asked again at once, with the click still fresh');
  state.lookable = false; look.update(); state.lookable = true; look.update();
  assert.deepEqual(calls.options, [true, false, false]);
  // Paused before the answer came, it is not taken
  const late = fixture({ engaged: true });
  late.element.requestPointerLock = () => { late.calls.requests++; return refusal('NotSupportedError'); };
  late.look.update(); late.state.lookable = false; await settled();
  assert.equal(late.calls.requests, 1);
  // An older browser gives no sign of the option, and grants the lock
  const older = fixture({ engaged: true, raw: false });
  older.element.requestPointerLock = options => { older.calls.options.push(options); older.grant(); };
  older.look.update(); older.state.lookable = false; older.look.update(); older.state.lookable = true; older.look.update();
  assert.equal(older.calls.options.length, 2); assert.equal(older.calls.options[1], undefined);
});

test('the same turn a count both ways, however fast the flick', () => {
  const { calls, look, move } = fixture({ engaged: true });
  look.update();
  move(10, 0); move(0, 10); move(-900, 0); move(900, 0); move(0, 0);
  assert.deepEqual(calls.looks.map(([yaw, pitch]) => [Math.round(yaw * 1e4), Math.round(pitch * 1e4)]), [[180, 0], [0, 180], [-16200, 0], [16200, 0]]);
});

test('without raw input, the jumps the browser makes putting the cursor back are left out', () => {
  const { calls, state, look, move } = fixture({ engaged: true, raw: false });
  const taken = () => { const n = calls.looks.length; calls.looks.length = 0; return n; };
  look.update();
  move(300, 40); assert.equal(taken(), 0, 'the first move after a lock');
  move(30, 0); move(50, 5); assert.equal(taken(), 2);
  move(-455, 20); assert.equal(taken(), 0, 'back to the middle from the right');
  move(440, 0); assert.equal(taken(), 0, 'and the answer to it');
  move(60, 0); move(-60, 0); move(-700, 0); move(-900, 300); assert.equal(taken(), 4, 'fast flicks are the player\'s');
  move(0, 400); assert.equal(taken(), 1);
  move(5, -260); assert.equal(taken(), 0, 'back up from the bottom');
  state.lookable = false; look.update(); state.lookable = true; look.update();
  move(20, 0); assert.equal(taken(), 0, 'the first after every lock');
  move(20, 0); assert.equal(taken(), 1);
});

test('without a mouse nothing is locked, and the wheel zooms by how far it turns', () => {
  const { calls, look, state, element, fire, click } = fixture({ mouse: false, automatic: true });
  look.update(); click(); look.update();
  assert.equal(calls.requests, 0);
  const notch = fire(element, 'wheel', { deltaY: 100, deltaMode: 0 });
  assert.ok(notch.defaultPrevented && Math.abs(calls.zooms[0] - Math.exp(.14)) < 1e-9, 'down takes it out');
  fire(element, 'wheel', { deltaY: -3, deltaMode: 1 });
  assert.ok(Math.abs(calls.zooms[1] * calls.zooms[0] - 1) < .02, 'three lines are about a notch');
  // A trackpad's small steps come to the same as a notch
  calls.zooms.length = 0;
  for (let i = 0; i < 25; i++) fire(element, 'wheel', { deltaY: 4, deltaMode: 0 });
  assert.ok(calls.zooms.every(factor => factor < 1.006) && Math.abs(calls.zooms.reduce((a, b) => a * b) - Math.exp(.14)) < 1e-9);
  // Sideways is no zoom, but with Shift held (the boost) Chromium turns the wheel sideways
  calls.zooms.length = 0;
  fire(element, 'wheel', { deltaX: 100, deltaY: 0, deltaMode: 0 }); assert.equal(calls.zooms.length, 0);
  fire(element, 'wheel', { deltaX: 100, deltaY: 0, deltaMode: 0, shiftKey: true }); assert.equal(calls.zooms.length, 1);
  // (Ctrl and the wheel zoom the page, and there is nothing to zoom in a menu)
  assert.equal(fire(element, 'wheel', { deltaY: 100, deltaMode: 0, ctrlKey: true }).defaultPrevented, false);
  state.zoomable = false; fire(element, 'wheel', { deltaY: 100, deltaMode: 0 });
  assert.equal(calls.zooms.length, 1);
});

test('the game letting the pointer go is never heard as the player taking it back', () => {
  const { document, calls, state, look, fire, click } = fixture();
  click();
  // The browser says so a moment later, by when the camera is back in the
  // chase view (V pressed twice): only the game's own note tells them apart
  document.exitPointerLock = () => { document.pointerLockElement = null; calls.exits++; };
  state.lookable = false; look.update(); state.lookable = true;
  fire(document, 'pointerlockchange');
  assert.equal(calls.releases, 0);
  look.update();
  assert.equal(calls.requests, 2, 'it is taken again');
});
