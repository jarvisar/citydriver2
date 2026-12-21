import * as THREE from 'three';

// Between the chase seat and the player's eyes the lens glides, for
// DURATION s. Where the player looks is the same from either (see Gaze).
// Getting in or out can change seats too, and with them who is followed:
// the glide goes on from where it is, unless they are LEAP m off (a teleport).
const DURATION = .35, LEAP = 20;
const bounds = new THREE.Box3();

export class CameraTransition {
  constructor() {
    this.camera = new THREE.PerspectiveCamera();
    this.offset = new THREE.Vector3(); this.rotation = new THREE.Quaternion();
    this.active = false; this.subject = null; this.elapsed = 0;
  }
  start(source, subject) {
    this.camera.copy(source);
    // Follow the subject through movement and origin shifts during the glide.
    this.offset.copy(source.position).sub(subject.position); this.reach = this.offset.length();
    this.rotation.copy(source.quaternion); this.fov = source.fov; this.near = source.near;
    this.widestFov = source.userData.widestFov ?? source.fov;
    this.subject = subject; this.elapsed = 0; this.active = true;
  }
  update(target, subject, dt) {
    if (!this.active) return;
    if (subject !== this.subject) {
      this.offset.add(this.subject.position).sub(subject.position); this.subject = subject;
      if (this.offset.length() > LEAP + Math.max(0, this.reach)) { this.cancel(); return; }
    }
    this.elapsed += Math.max(0, dt);
    const t = THREE.MathUtils.smoothstep(this.elapsed / DURATION, 0, 1);
    const camera = this.camera;
    camera.position.copy(subject.position).add(this.offset).lerp(target.position, t);
    camera.quaternion.copy(this.rotation).slerp(target.quaternion, t);
    camera.fov = THREE.MathUtils.lerp(this.fov, target.fov, t);
    camera.aspect = target.aspect; camera.far = target.far;
    this.limit = Math.min(this.near, target.near);
    bounds.setFromObject(subject);
    camera.near = this.fitted();
    camera.userData.widestFov = Math.max(this.widestFov, target.userData.widestFov ?? target.fov);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    if (this.elapsed >= DURATION) this.cancel();
  }
  // The lens glides into or out of a body that is drawn until the lens is
  // all but inside it: the corners keep clear of its bounds till then
  fitted() {
    const camera = this.camera, slope = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    return Math.min(this.limit, Math.max(.1, bounds.distanceToPoint(camera.position) / Math.hypot(1, slope, slope * camera.aspect)));
  }
  // and again where something has moved the lens since (a wall pulls it in toward the car: see rendering.js)
  fit() {
    const near = this.fitted();
    if (near !== this.camera.near) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
  }
  cancel() { this.active = false; this.subject = null; }
}
