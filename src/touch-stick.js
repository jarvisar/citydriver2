import * as THREE from 'three';

// Where the view can be turned, this much of the scene, from its left, drives
// and the rest looks round. An overhead view is all drive stick.
const DRIVE_SIDE = .45;
// Radians a drag across the shorter side of the screen turns the view, and the share of that it tilts it
const TURN = 1.2 * Math.PI, TILT = .7;
// Overhead, two fingers landing this close together (ms) pinch
const PINCH_TIME = 250;
// Fingers closer than this (px) are too close to zoom by
const PINCH_MIN = 20;
// How far (px) a finger drags off where it pressed a drive button before it looks round
const BUTTON_SLOP = 12;

// The stick stays hidden until a thumb lands on the scene, then anchors right
// there: the knob follows the thumb up to the rim and lifting hides it again.
// A finger on the other side drags the camera, and two of them pinch to zoom.
// Each role lasts until that finger lifts; releasing movement never promotes
// the look finger into driving.
export class TouchStick {
  constructor(element, onDrive, zone) {
    this.element = element; this.onDrive = onDrive; this.zone = zone;
    this.pointer = null; this.engaged = false; this.vector = { x: 0, y: 0 };
    // The fingers on the view, where each was last, and whether they turn it (overhead they only pinch)
    this.fingers = new Map(); this.turns = false; this.buttonPointer = null;
    this.lookable = () => false; this.onLook = () => {}; this.onZoom = () => {};
    zone.addEventListener('pointerdown', event => this.start(event));
    zone.addEventListener('pointermove', event => this.move(event));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) zone.addEventListener(type, event => {
      if (event.pointerId === this.pointer) this.release();
      this.fingers.delete(event.pointerId);
    });
    window.addEventListener('resize', () => { this.release(); this.releaseLook(); });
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
      looks = event.clientX >= box.left + box.width * DRIVE_SIDE;
    // (a finger left from a pinch waits for another, and never drives)
    } else looks = this.fingers.size > 0 || this.pointer !== null && !this.dragged && event.timeStamp - this.landed <= PINCH_TIME;
    if (looks ? this.fingers.size > 1 : this.pointer !== null) return;
    event.preventDefault();
    this.zone.setPointerCapture(event.pointerId);
    if (looks) {
      if (!turns && this.pointer !== null) { this.fingers.set(this.pointer, this.at); this.pointer = null; this.release(); }
      this.turns = turns; this.fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (turns) this.startLook();
      return;
    }
    this.pointer = event.pointerId; this.origin = { x: event.clientX, y: event.clientY }; this.at = { ...this.origin };
    this.landed = event.timeStamp; this.dragged = false;
    const style = this.element.style;
    style.left = `${event.clientX}px`; style.top = `${event.clientY}px`;
    style.setProperty('--stick-x', '0px'); style.setProperty('--stick-y', '0px');
    this.element.classList.add('active');
    this.radius = this.element.offsetWidth * .3;
  }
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
    if (event.pointerId !== this.pointer) return;
    event.preventDefault();
    this.at.x = event.clientX; this.at.y = event.clientY;
    const x = (event.clientX - this.origin.x) / this.radius, y = (this.origin.y - event.clientY) / this.radius;
    const length = Math.hypot(x, y), amount = Math.min(1, length);
    const strength = amount <= .12 ? 0 : (amount - .12) / .88;
    this.vector = { x: length ? x / length * strength : 0, y: length ? y / length * strength : 0 };
    this.element.style.setProperty('--stick-x', `${length ? x / length * amount * this.radius : 0}px`);
    this.element.style.setProperty('--stick-y', `${length ? -y / length * amount * this.radius : 0}px`);
    // A tap is not a drive: only a drag past the dead zone takes control.
    if (strength) { this.dragged = this.engaged = true; this.onDrive(); }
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
  // it drags: the thumb that boosts is the one that looks. `held` is where it
  // was last. A finger on the scene goes first.
  dragButton(held, event) {
    if (event.pointerType === 'mouse') return;
    let dx = event.clientX - held.x, dy = event.clientY - held.y;
    const id = event.pointerId, looks = this.lookable() && !this.fingers.size && (this.buttonPointer ?? id) === id;
    if (looks && this.buttonPointer === null) {
      const length = Math.hypot(dx, dy);
      if (length <= BUTTON_SLOP) return;
      // (only what is past the slop turns it)
      dx *= 1 - BUTTON_SLOP / length; dy *= 1 - BUTTON_SLOP / length;
      this.buttonPointer = id; this.startLook();
    } else if (!looks) this.liftButton(id);
    held.x = event.clientX; held.y = event.clientY;
    if (looks) this.turn(dx, dy);
  }
  liftButton(id) { if (this.buttonPointer === id) this.buttonPointer = null; }
  release() {
    const pointer = this.pointer; this.pointer = null; this.vector = { x: 0, y: 0 };
    this.element.classList.remove('active');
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

// A driving HUD button a touch presses on release (pointerup): with a thumb
// on the stick, a second finger's tap may make no click. Sliding well off
// the button first cancels it. The click a tap would make afterwards is
// stopped (touchend), since it lands on whatever has taken the button's
// place: the pause screen's Resume took the pause button's, so a tap paused
// and resumed at once and only a long press (no click) paused. A mouse, pen
// or key presses it with the click, as usual.
export function pressOnRelease(button, press, slop = 16) {
  button.addEventListener('click', event => {
    if (event.pointerType === 'touch') return;
    press();
    // A mouse click must not leave Space activating the HUD instead of jumping.
    if (event.detail) button.blur();
  });
  button.addEventListener('pointerup', event => {
    if (event.pointerType !== 'touch') return;
    event.preventDefault();
    const box = button.getBoundingClientRect();
    if (event.clientX > box.left - slop && event.clientX < box.right + slop && event.clientY > box.top - slop && event.clientY < box.bottom + slop) press();
    button.blur();
  });
  button.addEventListener('touchend', event => { if (event.cancelable) event.preventDefault(); }, { passive: false });
}

// In the chase view the stick controls the car, independent of camera rotation.
// Use the existing analog driving physics for gradual steering and brake/reverse.
export function thirdPersonDrivingInput(stick) {
  return {
    forward: Math.max(0, stick.y), brake: Math.max(0, -stick.y),
    left: Math.max(0, -stick.x), right: Math.max(0, stick.x),
    // (let go, the car stops and holds: the Drift button no longer does at speed)
    stop: Math.hypot(stick.x, stick.y) === 0,
  };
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
