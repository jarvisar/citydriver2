import * as THREE from 'three';

// Where the player has turned the view: how far round (`yaw`, to the right)
// and down (`pitch`) from where the camera would look by itself, in radians.
// The chase and first-person cameras share one, so a change of seat keeps it.
// Input is added as it comes, never smoothed.
//
// In anything driven or flown the view comes back by itself, as GTA's does:
// once the player has let go for WAIT s of moving (a moving car, not a parked
// one: looking round at a standstill, then pulling away, keeps the view a
// moment), and eased from rest, so it never starts with a jerk. A mouse says
// nothing when it stops, so it waits longest. Something flying waits FLIGHT
// times as long: there is more to look at and nothing to steer round. On foot
// the view is the player's own, and stays.
const WAIT = { mouse: 1.8, touch: 1.2, controller: .9 }, FLIGHT = 1.8;
const MOVING = 2;
// The springs' rates (1/s) for coming back by itself, slow and at speed, and when asked to (`recenter`)
const RETURN = 2.6, RETURN_FAST = 3.6, RECENTER = 9;

export const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
// A critically damped spring ({ value, velocity }) toward `goal`, landing on it exactly once there
export function ease(state, goal, rate, dt) {
  const x = state.value - goal, v = state.velocity, decay = Math.exp(-rate * dt), k = (v + rate * x) * dt;
  state.value = goal + (x + k) * decay; state.velocity = (v - rate * k) * decay;
  if (Math.abs(state.value - goal) < 1e-4 && Math.abs(state.velocity) < 1e-3) { state.value = goal; state.velocity = 0; }
  return state.value;
}

export class Gaze {
  constructor() {
    this.turn = { value: 0, velocity: 0 }; this.tilt = { value: 0, velocity: 0 };
    // Whether it comes back by itself (the Auto-center setting), and the
    // camera in use, whose steps alone count while two are drawn (a glide)
    this.auto = true; this.owner = null;
    this.reset();
  }
  get yaw() { return this.turn.value; } set yaw(value) { this.turn.value = value; }
  get pitch() { return this.tilt.value; } set pitch(value) { this.tilt.value = value; }
  // (how far round and down the view is now: straight behind, while that is held)
  get turned() { return this.behind ? Math.PI : this.yaw; }
  get tilted() { return this.behind ? 0 : this.pitch; }
  // Whether the camera looks where it would by itself
  get resting() { return !this.yaw && !this.pitch && !this.behind; }
  reset() {
    this.yaw = this.pitch = 0; this.behind = false;
    // `idle`: since the player last turned it. `moved`: how much of that was on the move.
    this.idle = Infinity; this.moved = 0; this.wait = WAIT.mouse;
    this.centering = this.returning = false; this.stop();
  }
  stop() { this.turn.velocity = this.tilt.velocity = 0; }
  // Turned by the player: (0, 0) for a finger or a stick held still, which keeps it theirs
  look(yaw, pitch, source = 'mouse') {
    if (this.behind) return;
    this.yaw += yaw; this.pitch += pitch;
    this.wait = WAIT[source] ?? WAIT.mouse; this.idle = this.moved = 0;
    this.centering = this.returning = false; this.stop();
  }
  // Scrolling is no look, but the view waits for it too
  touch() { this.moved = 0; if (!this.centering) { this.returning = false; this.stop(); } }
  recenter(immediate = false) {
    this.returning = false; this.centering = !immediate;
    if (immediate) { this.yaw = this.pitch = 0; this.stop(); }
  }
  // Looking behind while a button is held: a cut there and back, as in most
  // driving games. Let go in a car, the view is ahead again.
  lookBehind(on, ahead = true) {
    if (on === this.behind) return false;
    this.behind = on;
    if (!on && ahead) this.recenter(true);
    return true;
  }
  // A frame: kept within `up`, `down` and `side`, and on its way back.
  // `own`: on foot. `speed` in m/s, `rush` 0 to 1 toward top speed.
  step(owner, dt, { own = false, flying = false, speed = 0, rush = 0, up = Infinity, down = Infinity, side = Infinity } = {}) {
    if (this.owner && this.owner !== owner) return;
    this.yaw = side < Infinity ? THREE.MathUtils.clamp(this.yaw, -side, side) : wrap(this.yaw); this.pitch = THREE.MathUtils.clamp(this.pitch, -up, down);
    this.idle += dt;
    const moving = Math.abs(speed) > MOVING;
    if (moving) this.moved += dt;
    if (!this.yaw && !this.pitch) { this.returning = false; if (!own) this.centering = false; this.stop(); return; }
    if (!this.centering && !this.returning) this.returning = this.auto && !own && moving && this.moved > this.wait * (flying ? FLIGHT : 1);
    if (!this.centering && !this.returning) return;
    const rate = this.centering ? RECENTER : THREE.MathUtils.lerp(RETURN, RETURN_FAST, rush);
    ease(this.turn, 0, rate, dt); ease(this.tilt, 0, rate, dt);
  }
}
