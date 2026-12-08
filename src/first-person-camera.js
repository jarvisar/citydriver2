import * as THREE from 'three';
import { Handoff, LOOK_REST, LOOK_MOVING, LOOK_RETURN, NEAR, nearPlane, setNear, settle } from './third-person-camera.js';

// The mouse and the right stick look round through the player's eyes (see
// MouseLook and `look`). In a car they turn the driver's head, at most
// HEAD_TURN either way and from HEAD_DOWN to HEAD_UP, and once the mouse has
// rested a moving car brings it back to the road ahead, as the chase camera
// does. On foot (`leash`, see Walker) the view is theirs to turn all the
// way round, from FOOT_DOWN to FOOT_UP, and they face where it looks (see
// walkingInput). Radians.
const HEAD_TURN = 2.3, HEAD_DOWN = -.9, HEAD_UP = .6, FOOT_DOWN = -1.3, FOOT_UP = 1.2;
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const UP = new THREE.Vector3(0, 1, 0);

export class FirstPersonCamera {
  constructor() {
    this.camera = new THREE.PerspectiveCamera(70, 1, .1, 1200);
    this.initialized = false;
    this.clearance = null;
    this.pitch = 0;
    this.orientation = new THREE.Euler(0, 0, 0, 'YXZ');
    this.eye = new THREE.Vector3(); this.turn = new THREE.Quaternion(); this.gaze = new THREE.Quaternion();
    // Where the view looks, as a heading (on foot, its own), and how far the
    // mouse has turned and tilted it
    this.heading = 0; this.lookYaw = 0; this.lookPitch = 0; this.rested = 0;
    this.centering = false;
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
  look(yaw, pitch) { if (yaw || pitch) this.centering = false; this.lookYaw += yaw; this.lookPitch -= pitch; this.rested = 0; }
  recenter(car, immediate = false) {
    this.centering = !immediate;
    if (immediate) this.lookYaw = this.lookPitch = 0;
  }
  // (looking ahead again)
  snap() { this.initialized = false; this.lookYaw = 0; this.lookPitch = 0; this.centering = false; this.handoff.reset(); this.followed = null; }
  // `steady` leaves out the bob of someone's walk (see Walker's `eyeBob`): in a headset, and for reduced motion
  update(car, dt, steady = false) {
    // (in a headset a car in the air keeps the view level and looking the way
    // it flies, however its nose pitches and spins: see CarAir)
    const flying = steady && car.userData.travel != null;
    const pitch = flying ? 0 : THREE.MathUtils.clamp(car.rotation.x, -.5, .5), own = Boolean(car.userData.leash);
    this.pitch = this.initialized ? THREE.MathUtils.damp(this.pitch, pitch, 7, dt) : pitch;
    if (!this.initialized) { this.heading = -car.rotation.y; this.handoff.reset(); }
    // Into a car, the view turns from where they were looking round to the
    // road ahead, rather than cutting to it
    else if (this.followed !== car && !own && !flying) {
      this.lookYaw = THREE.MathUtils.clamp(wrap(car.rotation.y + this.heading + this.lookYaw), -HEAD_TURN, HEAD_TURN);
      this.centering = true;
    }
    this.initialized = true; this.followed = car;
    if (this.centering) {
      this.lookYaw = settle(this.lookYaw, 0, 8, dt); this.lookPitch = settle(this.lookPitch, 0, 8, dt);
      if (!this.lookYaw && !this.lookPitch) this.centering = false;
    }
    if (own) {
      this.heading = wrap(this.heading + this.lookYaw); this.lookYaw = 0;
      this.lookPitch = THREE.MathUtils.clamp(this.lookPitch, FOOT_DOWN, FOOT_UP);
    } else {
      this.heading = flying ? car.userData.travel : -car.rotation.y;
      this.lookYaw = THREE.MathUtils.clamp(this.lookYaw, -HEAD_TURN, HEAD_TURN);
      this.lookPitch = THREE.MathUtils.clamp(this.lookPitch, HEAD_DOWN, HEAD_UP);
      if (this.lookYaw || this.lookPitch) {
        this.rested += dt;
        if (this.rested > LOOK_REST && Math.abs(car.userData.speed ?? 0) > LOOK_MOVING) {
          this.lookYaw = settle(this.lookYaw, 0, LOOK_RETURN, dt); this.lookPitch = settle(this.lookPitch, 0, LOOK_RETURN, dt);
        }
      }
    }
    // Follow the interpolated heading directly so steering never swings the
    // driver's view sideways. Ignore chassis roll and soften changes in slope.
    this.orientation.set(this.pitch + this.lookPitch, own ? -this.heading : (flying ? -this.heading : car.rotation.y) - this.lookYaw, 0);
    this.camera.quaternion.setFromEuler(this.orientation);
    if (car.userData.driverEye) this.eye.copy(car.userData.driverEye);
    else this.eye.set(0, 1.73, -1.01);
    if (!steady) this.eye.y += car.userData.eyeBob ?? 0;
    // Through a plane's windscreen the view banks and loops with it, as its
    // body does about its pivot (never in a headset: see `steady`)
    const body = steady ? null : car.userData.flight?.body;
    if (body) {
      this.orientation.set(this.lookPitch, -this.lookYaw, 0);
      this.camera.quaternion.setFromAxisAngle(UP, car.rotation.y).multiply(this.turn.setFromEuler(body.rotation)).multiply(this.gaze.setFromEuler(this.orientation));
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
    const wanted = Math.max(rest, .1 + dip * .9);
    const room = wanted > .1 ? this.clearance?.(this.camera.position) ?? .1 : .1;
    setNear(this.camera, nearPlane(this.camera, wanted, room, Infinity, lid == null ? Infinity : (lid - this.camera.position.y) * .5));
    this.camera.updateMatrixWorld();
  }
}
