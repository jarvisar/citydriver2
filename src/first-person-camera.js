import * as THREE from 'three';
import { Handoff, NEAR, airNear, cornerReach, nearPlane, setNear } from './third-person-camera.js';
import { Gaze, wrap } from './camera-gaze.js';

// The player looks round through their own eyes too (see Gaze). In a car that
// turns the driver's head, at most HEAD_TURN either way and from HEAD_DOWN to
// HEAD_UP, and it comes back to the road ahead as the chase camera does. On
// foot (`leash`, see Walker) the view is theirs to turn all the way round,
// from FOOT_DOWN to FOOT_UP, and they face where it looks (see
// walkingInput). Radians.
const HEAD_TURN = 2.3, HEAD_DOWN = 1, HEAD_UP = .9, FOOT_DOWN = 1.4, FOOT_UP = 1.35;
const UP = new THREE.Vector3(0, 1, 0);

export class FirstPersonCamera {
  constructor(gaze = new Gaze()) {
    this.camera = new THREE.PerspectiveCamera(70, 1, .1, 1200);
    this.initialized = false;
    this.clearance = null;
    this.pitch = 0;
    this.orientation = new THREE.Euler(0, 0, 0, 'YXZ');
    this.eye = new THREE.Vector3(); this.turn = new THREE.Quaternion(); this.glance = new THREE.Quaternion();
    // Where the view looks, as a heading (on foot, its own), and how far the
    // player has turned and tilted it
    this.heading = 0; this.gaze = gaze; this.facing = null;
    // Getting in or out, the eye glides over to its new seat (see Handoff)
    this.handoff = new Handoff(); this.followed = null;
  }
  resize(aspect) {
    this.camera.aspect = aspect;
    // Keep the road readable in portrait without an extreme vertical lens.
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(35)) / Math.max(.7, Math.min(aspect, 1))));
    this.camera.updateProjectionMatrix();
  }
  // Turns the view by these many radians: to the right, and down
  look(yaw, pitch, source) { this.gaze.look(yaw, pitch, source); }
  get lookYaw() { return this.gaze.yaw; }
  get lookPitch() { return this.gaze.pitch; }
  get yaw() { return this.heading + this.gaze.turned; }
  recenter(car, immediate = false) { this.gaze.recenter(immediate); }
  // Starts afresh, facing ahead, or on foot facing `heading` (a change of seat)
  snap(heading = null) { this.initialized = false; this.facing = heading; this.handoff.reset(); this.followed = null; }
  // `steady` leaves out the bob of someone's walk (see Walker's `eyeBob`): in a headset, and for reduced motion
  update(car, dt, steady = false) {
    // (in a headset a car in the air keeps the view level and looking the way
    // it flies, however its nose pitches and spins: see CarAir)
    const flying = steady && car.userData.travel != null;
    const pitch = flying ? 0 : THREE.MathUtils.clamp(car.rotation.x, -.5, .5), own = Boolean(car.userData.leash);
    const gaze = this.gaze, mine = !gaze.owner || gaze.owner === this;
    this.pitch = this.initialized ? THREE.MathUtils.damp(this.pitch, pitch, 7, dt) : pitch;
    if (!this.initialized) { this.heading = own && this.facing !== null ? this.facing : -car.rotation.y; this.handoff.reset(); }
    // Into a car, the view turns from where they were looking round to the
    // road ahead, rather than cutting to it
    else if (this.followed !== car && !own && !flying && mine) {
      gaze.yaw = wrap(car.rotation.y + this.heading + gaze.yaw); gaze.recenter();
    }
    this.initialized = true; this.followed = car;
    gaze.step(this, dt, { own, flying: Boolean(car.userData.flies), speed: car.userData.speed, rush: car.userData.speedRush ?? 0,
      up: own ? FOOT_UP : HEAD_UP, down: own ? FOOT_DOWN : HEAD_DOWN, side: own ? Infinity : HEAD_TURN });
    if (own) {
      if (mine) { this.heading = wrap(this.heading + gaze.yaw); gaze.yaw = 0; }
      if (!gaze.pitch) gaze.centering = false;
    } else this.heading = flying ? car.userData.travel : -car.rotation.y;
    // Follow the interpolated heading directly so steering never swings the
    // driver's view sideways. Ignore chassis roll and soften changes in slope.
    const look = gaze.turned;
    this.orientation.set((gaze.behind ? -this.pitch : this.pitch) - gaze.tilted, own || flying ? -this.heading - look : car.rotation.y - look, 0);
    this.camera.quaternion.setFromEuler(this.orientation);
    if (car.userData.driverEye) this.eye.copy(car.userData.driverEye);
    else this.eye.set(0, 1.73, -1.01);
    if (!steady) this.eye.y += car.userData.eyeBob ?? 0;
    // Through a plane's windscreen the view banks and loops with it, as its
    // body does about its pivot (never in a headset: see `steady`)
    const body = steady ? null : car.userData.flight?.body;
    if (body) {
      this.orientation.set(-gaze.tilted, -look, 0);
      this.camera.quaternion.setFromAxisAngle(UP, car.rotation.y).multiply(this.turn.setFromEuler(body.rotation)).multiply(this.glance.setFromEuler(this.orientation));
      this.eye.sub(body.position).applyEuler(body.rotation).add(body.position);
    }
    // Keep the eye fixed at the windshield as the chassis tilts.
    this.camera.position.copy(this.handoff.follow(car, this.eye.applyQuaternion(car.quaternion).add(car.position), dt));
    // Widest in open air; a nearby wall or roof needs the close view (see NEAR).
    // On the ground its corners also keep inside the car's own sides and nose
    // (`eyeRoom`), where nothing else can be: the clearance knows the
    // buildings, not the traffic, and the eye is at the windscreen, which on a
    // bus or a truck is the front of it. Reaching past, the near plane cut
    // into whatever the car was touching.
    const dip = THREE.MathUtils.clamp(car.userData.chaseDip ?? 0, 0, 1), lid = car.userData.lid;
    const rest = this.clearance && lid == null && !own ? nearPlane(this.camera, NEAR, car.userData.eyeRoom ?? Infinity) : .1;
    const wanted = Math.max(rest, airNear(dip));
    const room = wanted > .1 ? this.clearance?.(this.camera.position, Math.max(1, wanted * cornerReach(this.camera))) ?? .1 : .1;
    setNear(this.camera, nearPlane(this.camera, wanted, room, Infinity, lid == null ? Infinity : (lid - this.camera.position.y) * .5));
    this.camera.updateMatrixWorld();
  }
}
