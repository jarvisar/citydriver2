// The controller's sticks as the camera and the aircraft take them.

// The right stick's dead zone is a circle, so a small diagonal is a diagonal
// (one on each axis snapped it to the nearest), and past it the push is
// scaled up again from nothing to OUTER, where worn sticks stop, and curved:
// gentle near the middle to follow something, quick at the rim. A push nearly
// straight across keeps level, and one straight up keeps from turning (WAIST).
const INNER = .14, OUTER = .95, CURVE = 1.7, WAIST = .14;
// Radians a second at the rim, across and up, and how quickly it gets there
// (1/s): a moment's build-up for a fine touch. Let go, it stops at once.
const YAW = 3.5, PITCH = 2.2, BUILD = 14;

// A stick's push past a round dead zone, scaled up again from nothing, into `out`
export function roundStick(x = 0, y = 0, inner = .12, out = { x: 0, y: 0 }) {
  const push = Math.hypot(x, y), scale = push <= inner ? 0 : Math.min(1, (push - inner) / (1 - inner)) / push;
  out.x = x * scale; out.y = y * scale;
  return out;
}
// The right stick's push (x right, y down) shaped as above, into `out`, 0 to 1 long
export function lookStick(x = 0, y = 0, out = { x: 0, y: 0 }) {
  const waist = (across, along) => { const least = WAIST * Math.abs(along); return Math.abs(across) <= least ? 0 : (Math.abs(across) - least) / (1 - WAIST) * Math.sign(across); };
  const push = Math.min(1, Math.max(0, (Math.hypot(x, y) - INNER) / (OUTER - INNER)));
  const across = waist(x, y), along = waist(y, x), length = Math.hypot(across, along);
  out.x = out.y = 0;
  if (push && length) { const amount = push ** CURVE / length; out.x = across * amount; out.y = along * amount; }
  return out;
}

export class StickLook {
  constructor() { this.x = 0; this.y = 0; this.held = false; }
  // The turn for this frame, as `look(yaw, pitch)`. Held still off its
  // center it still counts as looking, so the view waits.
  update(x, y, dt, look) {
    this.held = Boolean(x || y);
    if (!this.held) { this.x = this.y = 0; return; }
    const build = 1 - Math.exp(-BUILD * dt);
    this.x += (x - this.x) * build; this.y += (y - this.y) * build;
    look(this.x * YAW * dt, this.y * PITCH * dt);
  }
}

// The left stick in something flying does what every game's does: back
// brings a plane's nose up and forward puts it down, and forward tips a
// helicopter that way. (Past TIP, and further while it is steering, so a turn
// doesn't climb.) The triggers and the shoulders fly them as they do on the
// keyboard, whatever the stick does. `push` is the stick's, forward positive.
const TIP = .3, STEERING = .25;
export function flyingStick(state, push = 0, plane = false) {
  const least = TIP + STEERING * Math.abs((state.right || 0) - (state.left || 0)), amount = Math.max(0, (Math.abs(push) - least) / (1 - least));
  if (!amount) return state;
  const key = plane ? push > 0 ? 'descend' : 'climb' : push > 0 ? 'forward' : 'brake';
  return { ...state, [key]: Math.max(Number(state[key]) || 0, amount) };
}
