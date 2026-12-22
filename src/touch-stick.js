import * as THREE from 'three';

// Where the view can be turned, this much of the scene, from its left, drives
// and the rest looks round (the other way about with the sides swapped). An
// overhead view is all drive stick.
const DRIVE_SIDE = .45;
// How far (a share of the stick's size) the thumb goes for a full push
const TRAVEL = .38;
// Radians a drag across the shorter side of the screen turns the view, and the share of that it tilts it
const TURN = 1.2 * Math.PI, TILT = .7;
// Overhead, two fingers landing this close together (ms) pinch
const PINCH_TIME = 250;
// Fingers closer than this (px) are too close to zoom by
const PINCH_MIN = 20;
// The least (px) a thumb down near the screen's edge has to go for a full push that way
const EDGE_TRAVEL = 18;

// What a push past the rim steers by (in pushes, y up). A thumb creeps up the
// screen as it drives, and by its angle alone a swerve from up there took twice
// the reach. With its height cut off at the rim's, the same few millimeters
// aside steer as hard from there. (Not its width too: that stopped a thumb up
// there short of full lock however far it went aside.) Pulled down it is the
// same, but never so far as to leave the angle that brakes.
const BRAKING = 1.2;
const leveled = (x, y) => [x, y > 0 ? Math.min(1, y) : Math.max(y, Math.min(-1, -Math.abs(x) * BRAKING))];
// A push as a stick gives it: nothing in the middle, then 0 to 1 at the rim
const DEAD = .12;
function pushed(x, y) {
  const length = Math.hypot(x, y), strength = length <= DEAD ? 0 : (Math.min(1, length) - DEAD) / (1 - DEAD);
  return { x: length ? x / length * strength : 0, y: length ? y / length * strength : 0 };
}

// The stick is out of sight until a thumb lands on the scene, comes up right
// there and stays put: only the knob moves, up to the rim, and lifting puts it
// away. (It followed a thumb that went on past the rim, which felt like
// dragging it about.)
// A finger on the other side drags the camera, and two of them pinch to zoom.
// Each role lasts until that finger lifts; releasing movement never promotes
// the look finger into driving.
export class TouchStick {
  constructor(element, onDrive, zone) {
    this.element = element; this.onDrive = onDrive; this.zone = zone;
    // `vector` points the way the thumb is, for walking and the overhead views, and `wheel` is what drives and flies (see leveled)
    this.pointer = null; this.engaged = false; this.vector = { x: 0, y: 0 }; this.wheel = { x: 0, y: 0 };
    // Other fingers down on the driving side, where each is: the last one takes the stick once the first lifts, as when changing grip
    this.waiting = new Map(); this.width = window.innerWidth;
    // The fingers on the view, where each was last, and whether they turn it (overhead they only pinch)
    this.fingers = new Map(); this.turns = false; this.buttonPointer = null;
    this.lookable = () => false; this.onLook = () => {}; this.onZoom = () => {}; this.swapped = () => false;
    zone.addEventListener('pointerdown', event => this.start(event));
    zone.addEventListener('pointermove', event => this.move(event));
    // Safari's swipe back from the screen's edge starts on a touch nobody has canceled
    zone.addEventListener('touchstart', event => { if (event.cancelable && this.available()) event.preventDefault(); }, { passive: false });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) zone.addEventListener(type, event => {
      this.waiting.delete(event.pointerId);
      if (event.pointerId === this.pointer) {
        const waiting = [...this.waiting], next = waiting.pop();
        this.release();
        if (next) { this.take(next[0], next[1].x, next[1].y, event.timeStamp); this.waiting = new Map(waiting); }
      }
      this.fingers.delete(event.pointerId);
    });
    // (a phone turned over starts again. Its browser's bars sliding away only change the height, under a thumb still driving)
    window.addEventListener('resize', () => {
      if (window.innerWidth === this.width) return;
      this.width = window.innerWidth; this.release(); this.releaseLook();
    });
  }
  // The finger turning the view, if any: one on the scene, or one dragged off a drive button
  get lookPointer() { return !this.fingers.size ? this.buttonPointer : this.turns ? this.fingers.keys().next().value : null; }
  // Only while the touch controls are on screen: not in menus, pauses or with a controller.
  available() {
    const controls = this.element.parentElement, style = getComputedStyle(controls);
    return style.display !== 'none' && style.visibility === 'visible' && !controls.closest('[inert]');
  }
  start(event) {
    if (event.pointerType === 'mouse' || event.pointerId === this.pointer || this.fingers.has(event.pointerId) || !this.available()) return;
    const turns = this.lookable();
    if (this.fingers.size && this.turns !== turns) this.releaseLook();
    let looks;
    if (turns) {
      const box = this.zone.getBoundingClientRect();
      looks = this.swapped() ? event.clientX < box.left + box.width * (1 - DRIVE_SIDE) : event.clientX >= box.left + box.width * DRIVE_SIDE;
    // (a finger left from a pinch waits for another, and never drives)
    } else looks = this.fingers.size > 0 || this.pointer !== null && !this.dragged && event.timeStamp - this.landed <= PINCH_TIME;
    if (!looks && this.pointer !== null) { this.waiting.set(event.pointerId, { x: event.clientX, y: event.clientY }); return; }
    if (looks && this.fingers.size > 1) return;
    event.preventDefault();
    this.zone.setPointerCapture(event.pointerId);
    if (looks) {
      if (!turns && this.pointer !== null) { this.fingers.set(this.pointer, this.at); this.pointer = null; this.release(); }
      this.turns = turns; this.fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (turns) this.startLook();
      return;
    }
    this.take(event.pointerId, event.clientX, event.clientY, event.timeStamp);
  }
  // A finger takes the stick, which goes to it
  take(id, x, y, time) {
    this.fade?.cancel(); this.pointer = id; this.origin = { x, y }; this.at = { x, y };
    this.landed = time; this.dragged = false; this.box = this.zone.getBoundingClientRect();
    this.element.style.left = `${x}px`; this.element.style.top = `${y}px`; this.knob(0, 0);
    this.element.classList.add('active');
    this.radius = this.element.offsetWidth * TRAVEL;
  }
  knob(x, y) { this.element.style.setProperty('--stick-x', `${x}px`); this.element.style.setProperty('--stick-y', `${y}px`); }
  move(event) {
    const finger = this.fingers.get(event.pointerId);
    if (finger) {
      if (this.lookable() !== this.turns || !this.available()) { this.releaseLook(); return; }
      event.preventDefault();
      const pinching = this.fingers.size > 1, spread = pinching && this.spread(), dx = event.clientX - finger.x, dy = event.clientY - finger.y;
      finger.x = event.clientX; finger.y = event.clientY;
      if (pinching) this.onZoom(spread / this.spread());
      else if (this.turns) this.turn(dx, dy);
      return;
    }
    if (this.waiting.has(event.pointerId)) this.waiting.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (event.pointerId !== this.pointer) return;
    event.preventDefault();
    this.at.x = event.clientX; this.at.y = event.clientY;
    // (down by the edge of the screen, what room there is that way is the full push)
    const dx = event.clientX - this.origin.x, dy = event.clientY - this.origin.y, { box } = this;
    const reach = room => Math.min(this.radius, Math.max(EDGE_TRAVEL, room - 4));
    const x = dx / reach(dx < 0 ? this.origin.x - box.left : box.left + box.width - this.origin.x), y = -dy / reach(dy < 0 ? this.origin.y - box.top : box.top + box.height - this.origin.y);
    const shown = this.radius / Math.max(1, Math.hypot(x, y));
    this.vector = pushed(x, y); this.wheel = pushed(...leveled(x, y));
    this.knob(x * shown, -y * shown);
    // A tap is not a drive: only a drag past the dead zone takes control.
    if (this.vector.x || this.vector.y) { this.dragged = this.engaged = true; this.onDrive(); }
  }
  startLook() {
    this.lookScale = TURN / Math.max(320, Math.min(window.innerWidth, window.innerHeight));
    this.onLook(0, 0);
  }
  turn(dx, dy) { this.onLook(dx * this.lookScale, dy * this.lookScale * TILT); }
  spread() {
    const [a, b] = this.fingers.values();
    return Math.max(PINCH_MIN, Math.hypot(a.x - b.x, a.y - b.y));
  }
  // A finger holding a drive button (see Input) turns the view as well, once
  // it is dragged off the buttons: the thumb that boosts is the one that
  // looks. `held` is where it was last, and `off` whether it is off them. A
  // finger on the scene goes first.
  dragButton(held, event, off) {
    if (event.pointerType === 'mouse') return;
    const dx = event.clientX - held.x, dy = event.clientY - held.y, id = event.pointerId;
    held.x = event.clientX; held.y = event.clientY;
    if (!off || !this.lookable() || this.fingers.size || (this.buttonPointer ?? id) !== id) { this.liftButton(id); return; }
    if (this.buttonPointer === null) { this.buttonPointer = id; this.startLook(); return; }
    this.turn(dx, dy);
  }
  liftButton(id) { if (this.buttonPointer === id) this.buttonPointer = null; }
  release() {
    const pointer = this.pointer; this.pointer = null; this.waiting.clear(); this.vector = { x: 0, y: 0 }; this.wheel = { x: 0, y: 0 };
    this.element.classList.remove('active'); this.knob(0, 0);
    // (a first visit's stick goes back to waiting in its corner instead: see hud.css)
    if (pointer !== null && this.element.animate && getComputedStyle(this.element).opacity === '0') this.fade = this.element.animate([{ opacity: .7 }, { opacity: 0 }], 140);
    if (pointer !== null && this.zone.hasPointerCapture(pointer)) this.zone.releasePointerCapture(pointer);
  }
  releaseLook() {
    this.buttonPointer = null;
    if (!this.fingers.size) return;
    const pointers = [...this.fingers.keys()]; this.fingers.clear();
    for (const pointer of pointers) if (this.zone.hasPointerCapture(pointer)) this.zone.releasePointerCapture(pointer);
  }
  clear() { if (this.engaged || this.pointer !== null) this.release(); this.releaseLook(); this.engaged = false; }
}

// A button a touch presses on release (pointerup): with a thumb on the stick,
// a second finger's tap may make no click. The touch has to have landed on it
// too: a thumb still down from the drive as a menu comes up lifts over
// whatever is under it there. Sliding well off the button first cancels it. The click a tap would make afterwards is
// stopped (touchend), since it lands on whatever has taken the button's
// place: the pause screen's Resume took the pause button's, so a tap paused
// and resumed at once and only a long press (no click) paused. A pen is a
// finger here: some send touch events too, whose click is stopped with them.
// A mouse or key presses it with the click, as usual.
// (when a list a finger flicked last moved. The browser cancels the touch as it takes it for the scroll)
let flicked = false, moved = -Infinity;
for (const [type, note] of Object.entries({ pointercancel: () => { flicked = true; }, pointerdown: () => { flicked = false; }, scroll: () => { if (flicked) moved = performance.now(); } }))
  globalThis.document?.addEventListener?.(type, note, { capture: true, passive: true });
const tapped = event => event.pointerType === 'touch' || event.pointerType === 'pen';
export function pressOnRelease(button, press, { slop = 16, keepFocus = false } = {}) {
  button.addEventListener('click', event => {
    if (tapped(event)) return;
    press();
    // A mouse click must not leave Space activating the HUD instead of jumping
    // (a menu keeps its place for the keyboard).
    if (event.detail && !keepFocus) button.blur();
  });
  let landed = null;
  // (a finger set down to stop a list still scrolling presses nothing)
  button.addEventListener('pointerdown', event => { if (tapped(event)) landed = performance.now() - moved < 80 ? null : event.pointerId; });
  button.addEventListener('pointerup', event => {
    if (!tapped(event) || event.pointerId !== landed) return;
    landed = null; event.preventDefault();
    // (a menu came up over it meanwhile)
    if (button.checkVisibility?.({ visibilityProperty: true }) === false) return;
    const box = button.getBoundingClientRect();
    if (event.clientX > box.left - slop && event.clientX < box.right + slop && event.clientY > box.top - slop && event.clientY < box.bottom + slop) press();
    if (!keepFocus) button.blur();
  });
  button.addEventListener('touchend', event => { if (event.cancelable) event.preventDefault(); }, { passive: false });
}

const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
// How a push on the stick drives a car. The gas comes from how far the thumb is
// pushed, not how far up: with it all in the upward part, full lock was no gas
// at all, and a thumb a little low braked and reversed in the middle of a
// corner. Angles are from straight up, in degrees. The gas is full from GAS of
// the way out. Past the first EASE angle it eases to HELD of that at straight
// sideways, so the harder the turn, the slower and tighter it is taken. It
// is gone between the two COAST angles, and the brake comes in between the two
// BRAKE ones. Full lock is at LOCK of the way across (64 degrees).
const GAS = .6, LOCK = .9, EASE = [45, 90], HELD = .2, COAST = [112, 122], BRAKE = [126, 140];
// Let go, the car rolls on for a moment, for a thumb being set down again,
// then stops hard: the handbrake comes on between these two (seconds). Any
// slower and a cab let go at a passenger's ring runs through it.
const STOP = [.12, .24];
// In the chase view the stick controls the car, independent of camera
// rotation. `idle` is how long the stick has been let go, in seconds.
export function thirdPersonDrivingInput(stick, idle = Infinity) {
  const push = Math.min(1, Math.hypot(stick.x, stick.y));
  if (!push) return { forward: 0, brake: 0, left: 0, right: 0, stop: clamp((idle - STOP[0]) / (STOP[1] - STOP[0])) };
  const angle = Math.acos(clamp(stick.y / push, -1)) * 180 / Math.PI, between = ([from, to]) => clamp((angle - from) / (to - from));
  const pedal = Math.min(1, push / GAS), steer = clamp(stick.x / LOCK, -1);
  return {
    forward: pedal * (1 - (1 - HELD) * between(EASE)) * (1 - between(COAST)), brake: pedal * between(BRAKE),
    left: Math.max(0, -steer), right: Math.max(0, steer), stop: 0,
  };
}
// The helicopter and the plane turn without going forward, so they fly on the
// stick's two ways apart. Let go, they hover or cruise.
export function flyingStickInput(stick) {
  return { forward: Math.max(0, stick.y), brake: Math.max(0, -stick.y), left: Math.max(0, -stick.x), right: Math.max(0, stick.x) };
}

// Invert the terrain's local screen projection. Including terrain height and the
// actual road coordinates keeps cardinal and diagonal drags aligned with pixels
// even on slopes, bends, or after rotating/resizing the camera.
export function touchDrivingInput(stick, camera, route, s, u, origin = 0) {
  const amount = Math.min(1, Math.hypot(stick.x, stick.y));
  if (!amount) return { amount: 0 };
  const step = .1, p = route.position(s, u), a = route.position(s + step, u), b = route.position(s, u + step);
  const along = { x: (a.x - p.x) / step, y: (a.y - p.y) / step, z: (a.z - p.z) / step };
  const across = { x: (b.x - p.x) / step, y: (b.y - p.y) / step, z: (b.z - p.z) / step };
  camera.updateMatrixWorld();
  const m = camera.matrixWorld.elements;
  // Perspective also changes scale with depth. Evaluate its local derivative
  // at the car, in the same rebased coordinates used to render the scene.
  const point = camera.isPerspectiveCamera
    ? new THREE.Vector3(p.x, p.y + .13, p.z + origin).applyMatrix4(camera.matrixWorldInverse) : null;
  if (point && point.z >= -.1) return { amount: 0 };
  const depth = v => m[8] * v.x + m[9] * v.y + m[10] * v.z;
  const screenX = v => m[0] * v.x + m[1] * v.y + m[2] * v.z - (point ? point.x / point.z * depth(v) : 0);
  const screenY = v => m[4] * v.x + m[5] * v.y + m[6] * v.z - (point ? point.y / point.z * depth(v) : 0);
  const ax = screenX(along), ay = screenY(along), bx = screenX(across), by = screenY(across);
  const determinant = ax * by - ay * bx;
  if (Math.abs(determinant) < .001) return { amount: 0 };
  let ds = (stick.x * by - stick.y * bx) / determinant;
  let du = (ax * stick.y - ay * stick.x) / determinant;
  const dx = along.x * ds + across.x * du, dz = along.z * ds + across.z * du;
  const length = Math.hypot(dx, dz);
  if (length < .0001) return { amount: 0 };
  ds /= length; du /= length;
  return { amount, along: ds, across: du, heading: Math.atan2(dx, -dz) };
}
