// The mouse looks round the chase camera, as GTA's does, and through the
// player's eyes. While the drive runs in the third-person or the
// first-person view the pointer is locked to the scene, and moving it turns
// the camera round the car, or the view. `engaged()` has it taken as the drive
// starts, while the click that started it still counts as a gesture. Without
// that a click on the scene takes it, and it is held, over menus and pauses,
// until the player takes it back (Escape). The wheel brings the camera nearer
// or farther, whether the pointer is locked or not.
// Radians of turn for each count the mouse reports, a tenth of a degree
const TURN = .0018;
// Each pixel of scroll takes the camera e^ZOOM times as far out: a notch (100 px) about 15%
const ZOOM = .0014;
// Chromium refuses a lock for 1250 ms after Escape frees the pointer
const COOLDOWN = 1300;
// Without raw input Chromium puts the hidden cursor back in the middle once it
// is within 15% of the view's edge, and that jump can come through as a move:
// 35% of the view, less what the hand did meanwhile, against the way it was going
const SPIKE = .33;

export class MouseLook {
  // `lookable()` says whether the mouse may look round now, `engaged()`
  // whether it holds the pointer without a click on the scene, `automatic()`
  // the same in fullscreen, where once taken it stays wanted, `zoomable()`
  // whether the wheel may zoom; `look(yaw, pitch)` and `zoom(factor)` move
  // the camera (see ThirdPersonCamera). `released()` hears the player take
  // the pointer back while it may still look round (Escape frees a locked
  // pointer before the page hears the key); returning false says the
  // browser let it go on its own, and it is taken again. `captured()` hears
  // it taken.
  constructor(element, { lookable, engaged = () => false, automatic = () => false, zoomable, look, zoom, released = () => {}, captured = () => {} }) {
    this.element = element; this.lookable = lookable; this.engaged = engaged; this.automatic = automatic;
    // Only with a mouse to look with
    this.mouse = globalThis.matchMedia?.('(any-pointer: fine)') ?? { matches: true };
    // Raw input, with no pointer acceleration, until the browser turns out not to have it
    this.raw = true;
    // Taken, and wanted until the player takes it back; and let go by the
    // game itself (a menu, an overhead view), which is no taking back
    this.wanted = false; this.letGo = false;
    this.releasedAt = -Infinity; this.retryAt = Infinity;
    document.addEventListener('pointerlockchange', () => {
      if (this.locked) { this.fresh = true; this.lastX = this.lastY = 0; this.want(); captured(); return; }
      const ours = this.letGo; this.letGo = false;
      if (ours) return;
      this.releasedAt = performance.now();
      if (!lookable()) return;
      if (released() !== false) this.wanted = false;
      else this.asked = false;
    });
    // The lock is asked for once, then again after the next click or key: a
    // browser may want one of those before it grants it
    this.asked = false;
    document.addEventListener('mousedown', () => { this.asked = false; }, true);
    document.addEventListener('keydown', event => { if (!event.repeat) this.asked = false; }, true);
    // Going fullscreen uses up the click that asked for it, so a lock asked
    // for by the same click may be refused. Fullscreen itself allows one.
    document.addEventListener('fullscreenchange', () => { this.asked = false; });
    // A click on the scene takes it at once, inside the click, as every browser allows
    element.addEventListener('mousedown', event => {
      if (event.button !== 0 || this.locked || !this.mouse.matches || !lookable()) return;
      this.want(); this.request();
    });
    // (a locked pointer's moves all go to the scene)
    element.addEventListener('mousemove', event => {
      const { movementX: x, movementY: y } = event;
      if (this.locked && (x || y) && !this.jumped(x, y) && lookable()) look(x * TURN, y * TURN);
    });
    element.addEventListener('wheel', event => {
      // (Ctrl and the wheel, or a pinch, zoom the page)
      if (event.ctrlKey || !zoomable()) return;
      event.preventDefault();
      // deltaMode is read before the deltas: Firefox otherwise gives them in
      // pixels, about half a notch. With Shift held (the boost) Chromium
      // turns the wheel sideways.
      const unit = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? globalThis.innerHeight : 1;
      const delta = event.deltaY || (event.shiftKey ? event.deltaX : 0);
      if (delta) zoom(Math.exp(delta * unit * ZOOM));
    }, { passive: false });
  }
  get locked() { return document.pointerLockElement === this.element; }
  // Whether the pointer should be held now
  get holding() { return this.mouse.matches && this.lookable() && (this.wanted || this.engaged() || this.automatic()); }
  // (not noted while `engaged()` holds the pointer, or switching that off would not let it go)
  want() { if (!this.engaged()) this.wanted = true; }
  // Whether a move is the browser's own (see SPIKE): the first after a lock,
  // which may start from wherever the cursor was, or one thrown back
  jumped(x, y) {
    if (this.raw) return false;
    const { fresh, lastX, lastY, element } = this;
    this.fresh = false; this.lastX = x || lastX; this.lastY = y || lastY;
    return fresh || (x * lastX < 0 && Math.abs(x) > SPIKE * element.clientWidth) || (y * lastY < 0 && Math.abs(y) > SPIKE * element.clientHeight);
  }
  request() {
    this.asked = true; this.retryAt = Infinity;
    if (!this.element.requestPointerLock) return;
    const { raw } = this, since = performance.now();
    // An older browser takes the option and says nothing: it never reads it, or returns no promise
    let read = false, answer;
    try {
      answer = raw ? this.element.requestPointerLock({ get unadjustedMovement() { return read = true; } }) : this.element.requestPointerLock();
    } catch { /* Asked again at the next click or key. */ }
    if (!read || !answer?.then) this.raw = false;
    answer?.then?.(null, error => {
      if (raw && error?.name === 'NotSupportedError') {
        this.raw = false;
        if (this.holding && !this.locked) this.request();
      } else if (error?.name === 'SecurityError' && since < this.releasedAt + COOLDOWN) this.retryAt = this.releasedAt + COOLDOWN;
    });
  }
  // Each frame: holds the pointer while the mouse may look round, and lets it go otherwise
  update() {
    if (!this.holding) {
      this.asked = false;
      if (this.locked) { this.letGo = true; document.exitPointerLock(); }
    } else if (!this.locked && (!this.asked || performance.now() >= this.retryAt)) this.request();
  }
}
