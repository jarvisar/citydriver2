import * as THREE from 'three';
import { CAMERA_ZOOM_MIN, CAMERA_ZOOM_MAX } from './camera-preferences.js';
import { Gaze, ease, wrap } from './camera-gaze.js';

// How far the chase lens opens between a standstill and full speed, and a
// moment more as a turbo fires (see Drift), unless the player is `calm`
// (prefers reduced motion)
const RUSH_FOV = 1.09, TURBO_FOV = 1.06;
// A car in the air: the lens opens a little more and the chase seat drops
// back AIR_BACK of its distance, so a jump shows where it is coming down
const AIR_FOV = 1.05, AIR_BACK = .14;
// The lens's height in degrees on a screen wider than tall. It was 45: a long
// lens stacks the buildings up behind the car and shows little to either
// side, which made the streets look shorter and tighter than they are.
const LENS = 50;
// The point over the car (m) the camera turns about, which keeps its place in
// the frame however the view is turned (a tall machine's lift on top)
const PIVOT = 1.8;
// High up, a flying machine's chase seat rises this much and looks this much
// further down (radians) than on the ground: the streets fill the view, with
// the horizon still at the top of it (see `chaseDip`).
const DIP_RISE = 4, DIP_TILT = .21;
// How far the player can turn the view up and down from where it rests: to
// 50 degrees above level or so, and nearly straight down
const TILT_UP = 1, TILT_DOWN = 1.25;
// Zoomed out past an arm of FAR_ARM m it tilts further down with it, FAR_TILT
// (radians) at FULL_ARM: at a car's low angle it stood 70 m back among the
// houses of the street before, and lunged past each of them
const FAR_ARM = 26, FULL_ARM = 66, FAR_TILT = .5;
// The wheel takes it this much nearer or farther, easing there at ZOOM_RATE
const ZOOM_RATE = 10;
// However it is turned, it keeps this far over the ground under it (and
// this far under a bridge's deck, see `lid`). Looking up, it comes down to
// the ground over the last GROUND_EASE m, then slides in along it, to
// GROUND_IN of its distance or just behind the car, as the view goes on up.
// The ground moves the camera, never the angle the player looks at.
// The ground is never lower than what a car or someone on foot stands on: out
// past a quay it was the water, and looking up put the lens down behind the
// wall. It eases to what they stand on next at FOOT_RATE.
const GROUND_CLEAR = .6, LID_CLEAR = .5, GROUND_EASE = .5, GROUND_IN = .4, FOOT_RATE = 5;
// Walls (see CameraSight). Behind a car running along one, the camera swings
// up to SLIDE_MOST round it, at SLIDE_RATE, rather than come in. With a
// wall right behind the car and less than CROWDED m of room, it rises over
// the car instead, up to RISE_MOST further round, easing at RISE_RATE. It
// looks down with it, RISE_AIM at most: any more and the street the car is
// about to pull into was out of the picture. (Not in a headset, which takes
// no tilt from the camera and would hang over the car.) What is left it comes in for: gently at
// PULL_RATE where the wall is only near, at HIDDEN_RATE where it hides the
// car (a corner in the way for a moment is easier on the eyes than a lunge),
// at once where the lens would be in it, and back out at OPEN_RATE once the
// way has been clear OPEN_WAIT s (each gap between two houses had it lunge
// out and in again).
const SLIDE_MOST = .34, SLIDE_RATE = 5, CROWDED = 5.5, RISE_MOST = .9, RISE_RATE = 7, RISE_AIM = .46;
const PULL_RATE = 4, HIDDEN_RATE = 9, OPEN_RATE = 5, OPEN_WAIT = .2;
// A view the player is swinging round toward a wall starts coming in this
// long (s) before it gets there, looking no further round than SWEEP_MOST
const SWEEP = .18, SWEEP_MOST = .6;
// Depth precision at every distance goes with the near plane, so it rests at
// NEAR (five times finer than .1) where the camera is told what stands round
// it (`clearance`), and at .1 where it is not: under a bridge, whose piers it
// knows nothing of, and through the eyes of someone on foot, whom cars and
// people walk right up to. Following someone on foot, the lens is low among
// them, so its corners keep above FIGURES (as high as the sight line counts a
// car: see sightLine).
export const NEAR = .5;
const FIGURES = 2.1;
// High up it goes out to AIR_NEAR. Streets are layers a few centimeters thick,
// and looked down on they are only that far apart in depth, where from a car
// they are seen edge-on: at .7 m the paint, pavements and lawns of the city
// below still flickered. No further: rain falls from 1.3 m off the lens, all
// of it from 3.2 (CLEAR in precipitation.js). BULK is how far whatever flies
// reaches from the pivot, rotor, wings or parachute.
const AIR_NEAR = 3, BULK = 5.5;
export const airNear = dip => .1 + dip * (AIR_NEAR - .1);
// How far off the near plane's corners are, for each meter it is
export function cornerReach(camera) {
  const slope = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  return Math.hypot(1, slope, slope * camera.aspect);
}
// The most a lens's near plane can be, up to `wanted`: its corners stay
// within `room` of the lens in any direction, and within `below` and `above`
// straight down and up
export function nearPlane(camera, wanted, room, below = Infinity, above = Infinity) {
  const upright = Math.hypot(1, Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  return Math.max(.1, Math.min(wanted, room / cornerReach(camera), Math.min(below, above) / upright));
}
// (a drop is taken at once; a rise under 2 cm is not worth a new projection)
export function setNear(camera, near) {
  if (near < camera.near || near - camera.near > .02) { camera.near = near; camera.updateProjectionMatrix(); }
}
// Someone on foot (see Walker) says how much closer and lower to frame them,
// as a share of a car's distances (`chaseScale`), which the camera eases to
// on a spring at SCALE_RATE as they get out or in, so it starts and ends
// gently (and the same for a jetpack's or a parachute's framing). It follows them on a leash
// (`leash`) rather than swinging round behind: it turns only as they walk
// across its view (`velocity`), so walking toward it shows their face
// instead of spinning it round, as Hit & Run's and Mario 64's cameras do.
// It is a slack one: LEASH of what a taut one would turn it, and no faster
// than LEASH_MOST rad/s (taut, holding a sideways key walked them round the
// camera in a 5 m circle), and none of it until the player has left the view
// alone LEASH_WAIT s. They turn it for good.
const SCALE_RATE = 5, LEASH = .4, LEASH_MOST = .7, LEASH_WAIT = .5, RECENTER_FOOT = 9;
// On foot, something low can stand between them and the camera (a car, most
// often). Rather than come in to their head, it rises by the least of CRANES
// (m) that sees over it, easing at CRANE_RATE, and looks down by CRANE_AIM of
// what keeps them where they were in the frame.
const CRANES = [.6, 1.1, 1.8, 2.6], CRANE_RATE = 7, CRANE_AIM = .85;
// It follows the car's height at FOLLOW, or loosely at FOLLOW_AIR through a
// jump (see `travel`, and `loose` for a long drop on foot), coming back up to FOLLOW at FOLLOW_EASE once it is down
// so a landing doesn't jerk the view. However fast something falls, it lags
// no more than HEIGHT_LAG of its distance, so a bail-out stays in frame (half
// of that freely, the rest softly, so reaching it doesn't jolt the view; and
// only while it is falling behind, so catching up after a landing stays gentle).
const FOLLOW = 9, FOLLOW_AIR = 1.6, FOLLOW_EASE = 5, HEIGHT_LAG = .14;
// (eases toward a goal, and lands on it exactly, so the camera comes back bit for bit)
export const settle = (value, goal, rate, dt) => {
  const next = THREE.MathUtils.damp(value, goal, rate, dt);
  return Math.abs(next - goal) < 1e-4 ? goal : next;
};
// Pressed against a wall, someone on foot has the camera at their shoulder:
// within SHOULDER m it rises up to OVER m so as to look past their head, and
// within HIDE m they are not drawn (see `inside`)
const SHOULDER = 1.8, OVER = .4, HIDE = .75;
// Getting in or out, the camera's subject changes (the car's middle, then
// where they stand by its door): it glides over from where it was at
// HANDOFF_RATE rather than cutting. Anything further than HANDOFF_MOST is a
// teleport and cuts.
// Into a car, the camera swings round behind it more gently at first,
// taking SWING_IN s to come up to its usual stiffness.
const HANDOFF_RATE = 6, HANDOFF_MOST = 15, SWING_IN = .8;
export class Handoff {
  constructor() { this.object = null; this.offset = new THREE.Vector3(); this.at = new THREE.Vector3(); }
  // Where to follow `object`, standing at `position`, from now on
  follow(object, position, dt) {
    if (this.object && this.object !== object) {
      this.offset.copy(this.at).sub(position);
      if (this.offset.lengthSq() > HANDOFF_MOST * HANDOFF_MOST) this.offset.set(0, 0, 0);
    }
    this.object = object;
    if (dt > 0) this.offset.multiplyScalar(Math.exp(-HANDOFF_RATE * dt));
    if (this.offset.lengthSq() < 1e-8) this.offset.set(0, 0, 0);
    return this.at.copy(position).add(this.offset);
  }
  reset() { this.object = null; this.offset.set(0, 0, 0); }
}

export class ThirdPersonCamera {
  constructor(gaze = new Gaze()) {
    this.camera = new THREE.PerspectiveCamera(LENS, 1, .1, 1200);
    // The sun's shadows were budgeted for a 45 degree lens: this one is
    // wider and nearer the car, so they end that much nearer (see fitSunShadow)
    this.camera.userData.shadowReach = Math.tan(THREE.MathUtils.degToRad(45 / 2)) / Math.tan(THREE.MathUtils.degToRad(LENS / 2));
    this.initialized = false;
    // Where the player has turned the view (see Gaze), and which way it starts out facing (see `snap`)
    this.gaze = gaze; this.facing = null;
    this.heading = 0;
    this.headingVelocity = 0;
    this.pitch = 0;
    this.height = 0;
    this.forward = new THREE.Vector3();
    this.aim = new THREE.Euler(0, 0, 0, 'YXZ');
    this.baseFov = LENS;
    this.rush = 0; this.punch = 0; this.air = 0; this.calm = false;
    this.dip = 0;
    // `sight(from, to, hard)` answers how far from the car toward the camera
    // the view is clear, and `sight.holds(point)` whether that is in a wall
    // (see CameraSight; `sight.near(point, reach)` is told first where it will
    // be asked about), and `reach` how far out the camera stands.
    this.sight = null;
    this.reach = null; this.reachDistance = 0; this.cleared = 0;
    this.sweep = 0; this.swept = 0; this.headset = false; this.ahead = 0;
    this.sliding = { value: 0, velocity: 0 }; this.rising = { value: 0, velocity: 0 }; this.side = 1;
    this.pivot = new THREE.Vector3(); this.spot = new THREE.Vector3(); this.eased = new THREE.Vector3();
    // `ground(x, z)` is the height of the ground under a point, `decked(x, z)`
    // whether a bridge's deck is over it, and `lid` the deck it keeps under
    this.ground = null; this.decked = null; this.lid = null; this.footing = -Infinity;
    this.zoom = 1; this.zoomTarget = 1;
    // How far toward framing someone on foot it has come (see SCALE_RATE),
    // the lift it has come to, and how far it has risen over something low (see CRANE)
    this.scale = 1; this.lift = 0; this.crane = 0;
    this.rest = null; this.clearance = null;
    // Who it follows, the rate it follows their height at (see FOLLOW), how
    // far into a new car's swing it is (see SWING_IN), and the springs its
    // framing and lift ease on (see SCALE_RATE)
    this.handoff = new Handoff(); this.follow = FOLLOW; this.swing = 1; this.behind = 0;
    this.framing = { value: 1, velocity: 0 }; this.raising = { value: 0, velocity: 0 };
    this.turning = { value: 0, velocity: 0 };
  }
  // Turns the camera round the car by these many radians: to the right, and
  // up to look down on it
  look(yaw, pitch, source) { this.gaze.look(yaw, pitch, source); }
  get lookYaw() { return this.gaze.yaw; }
  get lookPitch() { return this.gaze.pitch; }
  // Which way it looks round the compass, as a heading
  get yaw() { return this.heading + this.gaze.turned; }
  // Takes the camera this many times as far out
  zoomBy(factor) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    this.setZoom(this.zoomTarget * factor);
  }
  setZoom(value) {
    if (!Number.isFinite(value)) return;
    this.zoomTarget = THREE.MathUtils.clamp(value, CAMERA_ZOOM_MIN, CAMERA_ZOOM_MAX);
    this.gaze.touch();
  }
  recenter(car, immediate = false) {
    // (on foot, behind them as they face now: chasing them as they turned to
    // walk aside from the camera spun it round for as long as the key was held)
    this.gaze.recenter(immediate); this.turning.velocity = 0; this.ahead = -car.rotation.y;
    if (immediate) { this.heading = -car.rotation.y; this.headingVelocity = 0; }
  }
  resize(aspect) {
    this.camera.aspect = aspect;
    // Preserve enough horizontal room for the car on narrow phones.
    this.baseFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(LENS / 2)) / Math.min(aspect, 1)));
    // The sun's shadow is fitted to the lens, and has to cover
    // the frame the car will have at full speed rather than the narrower one it
    // has standing still, so say how wide this lens ever gets.
    // (not the air's: a jump's second is under the widest the speed and a
    // turbo open it together, and sizing the shadows for all three made
    // them coarser for every street driven)
    this.camera.userData.widestFov = this.baseFov * RUSH_FOV * TURBO_FOV;
    this.camera.fov = this.baseFov * (1 + (RUSH_FOV - 1) * this.rush);
    this.camera.updateProjectionMatrix();
  }
  // Starts afresh behind the car, or on foot facing `heading` (a change of
  // seat), at the distance the player chose. Where the player has turned the
  // view is the Gaze's.
  snap(heading = null) {
    this.initialized = false; this.facing = heading; this.rush = 0; this.punch = 0; this.air = 0; this.dip = 0; this.rest = null;
    this.cut(); this.crane = 0; this.lid = null; this.handoff.reset(); this.follow = FOLLOW;
  }
  // The next frame shows somewhere else (looking behind, a new view): nothing eases over from this one
  cut() { this.reach = null; this.cleared = 0; this.sliding.value = this.sliding.velocity = this.rising.value = this.rising.velocity = 0; }
  update(car, dt) {
    const data = car.userData, own = Boolean(data.leash);
    if (!this.initialized) this.handoff.reset();
    else if (this.handoff.object && this.handoff.object !== car && !own) this.swing = 0;
    const focus = this.handoff.follow(car, car.position, dt);
    this.swing = Math.min(1, this.swing + dt / SWING_IN);
    // Past two fifths of the car's top speed the lens opens up and the chase
    // seat slides back, so a boulevard at full throttle feels quick and a
    // junction crawl does not.
    const rush = THREE.MathUtils.clamp(data.speedRush ?? 0, 0, 1);
    this.rush = this.initialized ? THREE.MathUtils.damp(this.rush, rush, 3.5, dt) : rush;
    // A flying machine says how far to look down, 0 on the ground to 1 high up
    const dip = THREE.MathUtils.clamp(data.chaseDip ?? 0, 0, 1);
    this.dip = this.initialized ? THREE.MathUtils.damp(this.dip, dip, 1.5, dt) : dip;
    const framing = data.chaseScale ?? 1, raised = data.chaseLift ?? 0;
    if (!this.initialized) Object.assign(this.framing, { value: framing, velocity: 0 }), Object.assign(this.raising, { value: raised, velocity: 0 });
    this.scale = ease(this.framing, framing, SCALE_RATE, dt); this.lift = ease(this.raising, raised, SCALE_RATE, dt);
    const turbo = this.calm ? 0 : THREE.MathUtils.clamp(data.turbo ?? 0, 0, 1);
    this.punch = this.initialized ? THREE.MathUtils.damp(this.punch, turbo, turbo > this.punch ? 14 : 2.5, dt) : 0;
    // (a jump, not a drift's hop: quick out as it leaves the ground, back as it lands)
    const flying = !this.calm && data.travel != null && !own ? 1 : 0;
    this.air = this.initialized ? THREE.MathUtils.damp(this.air, flying, flying ? 4.5 : 3, dt) : 0;
    const fov = this.baseFov * (1 + (RUSH_FOV - 1) * this.rush) * (1 + (TURBO_FOV - 1) * this.punch) * (1 + (AIR_FOV - 1) * this.air);
    if (Math.abs(fov - this.camera.fov) > .01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    // Look partly along travel during a slide so the exit stays in view and
    // the player can see the car's angle. The pose supplies interpolated slip.
    // (a car in the air says which way it flies, and the camera looks that
    // way whatever its nose is doing: see CarAir)
    const heading = data.travel ?? -car.rotation.y - (data.slip ?? 0) * .65;
    // Let the horizon suggest the slope without copying every chassis movement.
    // (a plane says how far to lean with its climb or dive: see Plane)
    const pitch = data.chasePitch ?? THREE.MathUtils.clamp(car.rotation.x * .45, -.18, .18);
    const gaze = this.gaze, mine = !gaze.owner || gaze.owner === this;
    // (how fast the player is swinging the view round: see SWEEP)
    const swung = wrap(gaze.yaw - (own ? 0 : this.swept)); this.swept = gaze.yaw;
    if (dt > 0) this.sweep = gaze.idle > .1 ? 0 : THREE.MathUtils.damp(this.sweep, swung / dt, 25, dt);
    gaze.step(this, dt, { own, flying: Boolean(data.flies), speed: data.speed, rush: this.rush, up: TILT_UP, down: TILT_DOWN });
    if (!this.initialized) {
      this.heading = own && this.facing !== null ? this.facing : heading; this.headingVelocity = 0;
      this.pitch = pitch; this.height = focus.y; this.zoom = this.zoomTarget; this.initialized = true;
      if (own && mine) { this.heading += gaze.yaw; gaze.yaw = 0; }
    } else {
      if (own) {
        // On a leash: turned toward where they have walked to from where the
        // camera stood, and wherever the player has turned it
        if (gaze.yaw && mine) { this.heading += gaze.yaw; gaze.yaw = 0; }
        this.headingVelocity = 0;
        const velocity = data.velocity, distance = (14 + 2.2 * this.rush) * this.scale;
        if (velocity && dt > 0 && !gaze.centering) {
          const taut = wrap(Math.atan2(Math.sin(this.heading) * distance + velocity.x * dt, Math.cos(this.heading) * distance - velocity.z * dt) - this.heading);
          this.heading += THREE.MathUtils.clamp(taut * LEASH, -LEASH_MOST * dt, LEASH_MOST * dt) * THREE.MathUtils.smoothstep(gaze.idle, LEASH_WAIT, LEASH_WAIT * 2);
        }
        if (gaze.centering) {
          this.turning.value = wrap(this.heading - this.ahead);
          this.heading = this.ahead + ease(this.turning, 0, RECENTER_FOOT, dt);
          if (!this.turning.value && !gaze.pitch) gaze.centering = false;
        }
      }
      // A critically damped spring eases into and out of turns. Limit its error
      // so even a sudden U-turn produces a controlled orbit (about 125 deg/s).
      // Small steps keep the speed limit consistent across display refresh rates.
      else for (let remaining = dt; remaining > 1e-8;) {
        const step = Math.min(remaining, 1 / 120);
        const difference = wrap(heading - this.heading);
        const frequency = 10 * (.3 + .7 * THREE.MathUtils.smoothstep(this.swing, 0, 1)), change = THREE.MathUtils.clamp(difference, -.43, .43);
        const spring = this.headingVelocity - frequency * change;
        const decay = Math.exp(-frequency * step);
        this.heading += change + (-change + spring * step) * decay;
        this.headingVelocity = (this.headingVelocity - frequency * spring * step) * decay;
        remaining -= step;
      }
      this.pitch = THREE.MathUtils.damp(this.pitch, pitch, 2.5, dt);
      // (and it follows a jump up and down loosely, so the car rises in the
      // frame and the view doesn't bob with every arc, nor with a drift's
      // hop, a headset's view included: see FOLLOW)
      const follow = data.travel == null && !data.hopping && !data.loose ? FOLLOW : FOLLOW_AIR;
      this.follow = follow < this.follow ? follow : settle(this.follow, follow, FOLLOW_EASE, dt);
      this.height = THREE.MathUtils.damp(this.height, focus.y, this.follow, dt);
      this.zoom = settle(this.zoom, this.zoomTarget, ZOOM_RATE, dt);
      const knee = HEIGHT_LAG / 2 * (14 + 2.2 * this.rush) * this.scale * this.zoom, behind = this.height - focus.y, over = Math.abs(behind) - knee;
      if (over > 0 && Math.abs(behind) > Math.abs(this.behind)) this.height = focus.y + Math.sign(behind) * knee * (1 + Math.tanh(over / knee));
    }
    this.behind = this.height - focus.y;
    // Where it stands left to itself. A low chase position and a farther aim
    // show more of the road and horizon, with the car sitting in the lower
    // part of the frame. A tall machine lifts the camera with it, so the road
    // stays in view over its roof.
    const scale = this.scale, lift = this.lift, distance = (14 + 2.2 * this.rush) * scale * (1 + AIR_BACK * this.air), lean = Math.sin(this.pitch);
    const rise = (4.5 - PIVOT) * scale - lean * distance + this.dip * DIP_RISE;
    const rest = Math.atan2(-2.3 * scale - .65 * lift + lean * (distance + 7 * scale), distance + 7 * scale) - this.dip * DIP_TILT;
    this.pivot.set(focus.x, this.height + PIVOT * scale + lift, focus.z);
    let footing = data.flies ? -Infinity : this.ground?.(focus.x, focus.z) ?? -Infinity;
    // (a roof or a jump's deck they are up on counts too)
    if (footing > -Infinity && data.travel == null && !data.loose) footing = Math.max(footing, focus.y);
    this.footing = this.reach === null || !Number.isFinite(footing + this.footing) ? footing : settle(this.footing, footing, FOOT_RATE, dt);
    // On foot, once the player has looked up or down, what they look at stays put however the framing changes
    if (own && mine && gaze.pitch && !gaze.centering && this.rest !== null) gaze.pitch += rest - this.rest;
    this.rest = rest;
    // The view is its angles, turned from there by the player, and the camera
    // stands back along an arm from the pivot, whose place in the frame that keeps
    const yaw = this.yaw, arm = Math.hypot(rise, distance) * this.zoom, steep = THREE.MathUtils.smoothstep(arm, FAR_ARM, FULL_ARM) * FAR_TILT * (1 - this.dip), tilt = Math.atan2(rise, distance) + steep + gaze.tilted;
    const room = this.walls(car, yaw, tilt, arm, dt);
    const over = this.crane ? Math.atan(this.crane / Math.max(2, this.reachDistance)) * CRANE_AIM : 0;
    this.aim.set(Math.max(-1.5, rest - steep - gaze.tilted - Math.min(RISE_AIM, this.rising.value * RISE_AIM / RISE_MOST * 1.6) - over), -yaw - this.sliding.value, 0);
    this.camera.quaternion.setFromEuler(this.aim);
    this.camera.position.copy(this.spot);
    if (this.crane) { this.camera.position.y += this.crane; this.pivot.y += this.crane; }
    const lid = this.lid;
    // How far it was just pulled in, and how fast it is easing out, for the
    // headset's comfort vignette (see ComfortVignette)
    this.stand(room, dt);
    if (own && this.reachDistance < SHOULDER) this.camera.position.y += OVER * (1 - this.reachDistance / SHOULDER) ** 2;
    // A pull-in can land on a different hillside. Both ends already lie under
    // the lid, so this correction only raises the lens; raising a clear ray
    // cannot enter one of the footprints bounded by a roof height.
    this.clampHeight(this.camera.position, lid);
    // Whether it has come in so close that whoever it follows would fill the view (see draw in rendering.js)
    this.camera.userData.inside = own ? this.reachDistance < HIDE : this.reachDistance < (data.reach ?? 2) + .4;
    const floor = this.floor(this.camera.position);
    // Zoomed out or flying, give thin road and paving layers more depth precision.
    // Fit after collision/ground clamps so a wall pulling us in cannot clip the car:
    // the corners reach no further than a tenth of the way to the pivot, or in
    // the air half the way to whatever is flying.
    const near = this.clearance && lid == null ? NEAR : .1;
    const high = this.dip >= .005, wantedNear = Math.max(near, airNear(high ? this.dip : 0) + Math.max(0, this.zoom - 1) * .5);
    const away = this.camera.position.distanceTo(this.pivot), clear = Math.max(away * .1, high ? (away - BULK) * .5 : 0);
    const space = Math.min(wantedNear > .1 ? this.clearance?.(this.camera.position, Math.max(1, wantedNear * cornerReach(this.camera))) ?? Infinity : Infinity, clear);
    const height = this.camera.position.y - floor + GROUND_CLEAR, below = Math.min(height * .5, own ? height - FIGURES : Infinity);
    setNear(this.camera, nearPlane(this.camera, wantedNear, space, below, lid != null ? (lid - this.camera.position.y) * .5 : Infinity));
    this.camera.updateMatrixWorld();
  }
  // The least height the lens may be at over (or under) a point
  floor(at) { return Math.max(this.footing, this.ground?.(at.x, at.z) ?? -Infinity) + GROUND_CLEAR; }
  // Where the camera would stand, `yaw` round and `tilt` up from the pivot at
  // the end of an arm, over the ground and under a lid, into `out`
  place(car, yaw, tilt, arm, out) {
    const pivot = this.pivot, sin = Math.sin(yaw), cos = Math.cos(yaw);
    let back = arm * Math.cos(tilt);
    const y = pivot.y + arm * Math.sin(tilt);
    out.set(pivot.x - sin * back, y, pivot.z + cos * back);
    let floor = this.floor(out), over = y - floor;
    if (over < GROUND_EASE && tilt < 0) {
      // (in along the ground, by how much further up than where they met it looks)
      const met = Math.asin(THREE.MathUtils.clamp((floor + GROUND_EASE - pivot.y) / arm, -1, 0)), k = THREE.MathUtils.smoothstep(met - tilt, 0, TILT_UP);
      const least = Math.min(back, Math.max(back * GROUND_IN, (car.userData.reach ?? 0) + 1.8 * this.scale));
      back += (least - back) * k;
      out.x = pivot.x - sin * back; out.z = pivot.z + cos * back;
      floor = this.floor(out); over = y - floor;
    }
    if (over < GROUND_EASE) out.y = floor + (over > -GROUND_EASE ? (over + GROUND_EASE) ** 2 / (4 * GROUND_EASE) : 0);
    // Under a bridge the arm is held down: cast after this, never before, or
    // a clear high ray brought down under the deck could end in a wall
    const lid = this.lid = car.userData.lid ?? (this.lid !== null && this.decked?.(out.x, out.z) ? this.lid : null);
    if (lid != null) { out.y = Math.min(out.y, lid - LID_CLEAR); pivot.y = Math.min(pivot.y, lid - LID_CLEAR); }
    return out;
  }
  // How much of the way out to where it would stand is clear, in meters
  clear(point, hard = false) { return this.sight(this.pivot, point, hard) * point.distanceTo(this.pivot); }
  // Finds where to stand among the walls (into `spot`), swung aside or risen
  // as need be. Returns how much of the way there is clear, as { soft, hard }.
  walls(car, yaw, tilt, arm, dt) {
    const own = Boolean(car.userData.leash), { sliding, rising, spot } = this, room = this.room ??= { soft: 0, hard: 0 };
    if (!this.sight) {
      sliding.value = rising.value = 0; this.place(car, yaw, tilt, arm, spot);
      room.soft = room.hard = spot.distanceTo(this.pivot);
      return room;
    }
    this.sight.near?.(this.pivot, arm + 1);
    let slide = 0, over = 0, goal = 0;
    if (!own && !car.userData.flies) {
      this.place(car, yaw, tilt, arm, spot);
      const whole = spot.distanceTo(this.pivot), need = whole * .98;
      let clear = this.clear(spot);
      const along = (turn, up) => this.clear(this.place(car, yaw + turn, tilt + up, arm, spot));
      // Swung to the side with the least of it, the last side first (not
      // while the player has the view: it is where they put it)
      if (clear < need && this.gaze.resting) {
        let blocked = 0;
        for (let turn = SLIDE_MOST / 4; turn <= SLIDE_MOST + 1e-9 && !slide; turn += SLIDE_MOST / 4) {
          for (const side of [this.side, -this.side]) if (along(side * turn, 0) >= need) { slide = side * turn; this.side = side; break; }
          if (!slide) blocked = turn;
        }
        for (let i = 0; i < 3 && slide; i++) { const half = this.side * (blocked + Math.abs(slide)) / 2; if (along(half, 0) >= need) slide = half; else blocked = Math.abs(half); }
        if (slide) clear = need;
      }
      const crowded = Math.min(CROWDED * this.scale + (car.userData.reach ?? 2) - 2, whole);
      if (clear < crowded && !this.headset) {
        let best = clear;
        for (const up of [RISE_MOST / 3, RISE_MOST * 2 / 3, RISE_MOST]) {
          const risen = along(slide, Math.min(up, 1.35 - tilt));
          if (risen > best + .05) { best = risen; over = Math.min(up, 1.35 - tilt); }
          if (risen >= crowded) break;
        }
        clear = best;
      }
      goal = clear;
    }
    if (this.reach === null) { sliding.value = slide; rising.value = over; sliding.velocity = rising.velocity = 0; }
    else { ease(sliding, slide, SLIDE_RATE, dt); ease(rising, over, RISE_RATE, dt); }
    this.place(car, yaw + sliding.value, tilt + rising.value, arm, spot);
    // On foot, rising over a car beside them rather than coming in to their
    // head: the camera and the point it keeps its view from both go up
    let crane = 0;
    if (own) {
      const whole = spot.distanceTo(this.pivot), low = this.clear(spot), foot = this.pivot.y, seat = spot.y;
      if (low < whole * .95) for (const up of CRANES) {
        this.pivot.y = foot + up; spot.y = seat + up;
        if (this.clear(spot) >= Math.max(low + .5, whole * .9)) { crane = up; goal = whole * .9; break; }
      }
      this.pivot.y = foot; spot.y = seat;
    }
    this.crane = this.reach === null ? crane : settle(this.crane, crane, CRANE_RATE, dt);
    if (this.crane) { spot.y += this.crane; this.pivot.y += this.crane; }
    // (on its way to a better place, it need not come in for what it is passing)
    room.soft = Math.max(goal, this.clear(spot)); room.hard = this.clear(spot, true);
    const round = THREE.MathUtils.clamp(this.sweep * SWEEP, -SWEEP_MOST, SWEEP_MOST);
    if (Math.abs(round) > .03) for (const part of [.5, 1]) {
      this.place(car, yaw + sliding.value + round * part, tilt + rising.value, arm, this.eased); this.eased.y += this.crane;
      room.soft = Math.min(room.soft, this.clear(this.eased));
    }
    if (this.crane) { spot.y -= this.crane; this.pivot.y -= this.crane; }
    return room;
  }
  // Brings the camera in along its arm to what is clear
  stand({ soft, hard }, dt) {
    const camera = this.camera, line = camera.position.distanceTo(this.pivot);
    // Ease meters, not a fraction of a line that changes while zooming.
    // Free zoom already eases on its own; only an obstruction needs this lag.
    const before = this.reach === null ? soft : this.reach === 1 ? line : Math.min(this.reachDistance, line);
    const previous = this.reach === null ? soft : this.reachDistance;
    this.cleared = soft > before ? this.cleared + dt : 0;
    let eased = before;
    // (in a headset at once, for the vignette to blink: see ComfortVignette)
    if (soft < before) eased = this.headset ? soft : THREE.MathUtils.damp(before, soft, hard < before || this.sweep ? HIDDEN_RATE : PULL_RATE, dt);
    else if (this.cleared > OPEN_WAIT) eased = THREE.MathUtils.damp(before, soft, OPEN_RATE * Math.min(1, (this.cleared - OPEN_WAIT) / .3), dt);
    // (`sight.holds` says whether a lens there would be in a wall. Not told, any wall between is one)
    if (eased > hard && (this.sight?.holds?.(this.eased.copy(camera.position).sub(this.pivot).multiplyScalar(eased / line).add(this.pivot)) ?? true)) eased = hard;
    this.reachDistance = Math.abs(soft - eased) < line * 1e-3 ? soft : eased;
    this.reach = line > 1e-8 ? Math.min(1, this.reachDistance / line) : 1;
    // (the view keeps its angle, so the player keeps their place in the frame through a pull-in)
    if (this.reach < 1) camera.position.sub(this.pivot).multiplyScalar(this.reach).add(this.pivot);
    camera.userData.jump = Math.max(0, Math.min(before, previous) - this.reachDistance);
    camera.userData.glide = dt > 0 ? Math.max(0, this.reachDistance - before) / dt : 0;
  }
  clampHeight(point, lid) {
    const before = point.y;
    point.y = Math.max(point.y, this.floor(point));
    if (lid != null) point.y = Math.min(point.y, lid - LID_CLEAR);
    return point.y !== before;
  }
}
