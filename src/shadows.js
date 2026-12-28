import * as THREE from 'three';
import { SHADOW_FADE } from './rendering-compat.js';
export { SHADOW_FADE, stabilizeShadowFiltering } from './rendering-compat.js';

const bounds = new THREE.Box3(), point = new THREE.Vector3(), direction = new THREE.Vector3(), toSun = new THREE.Vector3(), fitted = {};

// The highest anything can cast from: the tallest towers (110-120 m) and the
// helicopter at its ceiling.
export const CASTER_TOP = 130;
// A lit surface looks its shadow up a texel and a bit out along its normal
// (about a texel keeps it from shadowing itself, and more lifts contact
// shadows off the ground: the tires), and a few centimeters towards the sun.
const NORMAL_BIAS = 1.15, DEPTH_BIAS = .035;

// The shadow camera round `bounds` (in the light's frame, see shadowBounds),
// with the fade band beyond it (and a texel over, which snapping may take):
// its extent and depth, and its texel's size in meters, into `out`. For a
// map of `size` texels a side, the sun's own otherwise. `anchor` is where in
// the world the texels are laid from.
const MIDDLE = new THREE.Vector3();
export function shadowFrame(sun, bounds, worldOrigin = 0, out = {}, size = sun.shadow.mapSize, anchor = MIDDLE) {
  const lightCamera = sun.shadow.camera, { x: across, y: up } = size;
  const width = Math.ceil((bounds.max.x - bounds.min.x) / SHADOW_FADE * (1 + 2 / across) * 16) / 16;
  const height = Math.ceil((bounds.max.y - bounds.min.y) / SHADOW_FADE * (1 + 2 / up) * 16) / 16;
  const texelX = width / across, texelY = height / up;
  // Anchor to the absolute world, including floating-origin rebases. Camera
  // motion may shift the map by whole texels but cannot slide between them.
  point.set(anchor.x, anchor.y, anchor.z + worldOrigin).applyMatrix4(lightCamera.matrixWorldInverse);
  const centerX = point.x + Math.round(((bounds.min.x + bounds.max.x) / 2 - point.x) / texelX) * texelX;
  const centerY = point.y + Math.round(((bounds.min.y + bounds.max.y) / 2 - point.y) / texelY) * texelY;
  out.left = centerX - width / 2;
  out.right = centerX + width / 2;
  out.bottom = centerY - height / 2;
  out.top = centerY + height / 2;
  out.width = width; out.height = height;
  // Depth: from as far towards the sun as anything covered can have a caster
  // (out of view, so a tower's evening shadow still reaches in; the low sun
  // needs more than the 250 m this once was, a high one far less) to the far
  // side of what is covered, past which nothing can shadow it.
  const rise = toSun.setFromMatrixPosition(sun.matrixWorld).sub(direction.setFromMatrixPosition(sun.target.matrixWorld)).normalize().y;
  out.near = -bounds.max.z - CASTER_TOP / Math.max(.15, rise);
  out.far = -bounds.min.z + 1;
  out.texel = Math.max(texelX, texelY);
  return out;
}

// The shadow camera set to a frame, with the biases for its texels and depth.
// Returns a texel's size in meters.
export function applyShadowFrame(sun, frame) {
  const lightCamera = sun.shadow.camera;
  lightCamera.left = frame.left; lightCamera.right = frame.right; lightCamera.bottom = frame.bottom; lightCamera.top = frame.top;
  lightCamera.near = frame.near; lightCamera.far = frame.far;
  lightCamera.updateProjectionMatrix();
  sun.shadow.normalBias = THREE.MathUtils.clamp(frame.texel * NORMAL_BIAS, .05, .2);
  sun.shadow.bias = -DEPTH_BIAS / (lightCamera.far - lightCamera.near);
  return frame.texel;
}

function lightFrame(sun) {
  sun.updateMatrixWorld();
  sun.target.updateMatrixWorld();
  sun.shadow.updateMatrices(sun);
  return sun.shadow.camera.matrixWorldInverse;
}

// Enclose the visible terrain, from valleys to peaks, with shadows out to
// `distance` from a perspective camera. heightOrigin moves both height planes
// to a local elevation datum; translating them preserves the shadow map's
// texel density. Returns the shadow texel's size in meters.
export function fitSunShadow(camera, sun, heightOrigin = 0, worldOrigin = 0, distance = 100) {
  return applyShadowFrame(sun, shadowFrame(sun, shadowBounds(camera, sun, heightOrigin, distance, bounds), worldOrigin, fitted));
}

// What fitSunShadow covers: a box in the light's frame, into `out`
// How much further the shadows reach for a lens `lift` m over the street: the
// ground is that much further from it, and the city lost its shadows as a
// machine climbed. In steps, and only when the last (`was`) no longer fits, so
// a climb doesn't fit the shadow map again every frame.
const LIFT = 25;
export function shadowLift(lift, was = 0) {
  if (lift <= was && lift > was - LIFT * 1.5) return was;
  return lift < LIFT ? 0 : Math.ceil(lift / LIFT) * LIFT;
}

export function shadowBounds(camera, sun, heightOrigin = 0, distance = 100, out = new THREE.Box3()) {
  camera.updateMatrixWorld();
  const toLight = lightFrame(sun);
  out.makeEmpty();
  if (camera.isPerspectiveCamera) {
    // Enclose the nearby chase frustum in a sphere. Its size depends only on
    // the widest the lens gets (it opens with speed), so steering, pitching
    // and speeding up cannot stretch the shadow texels.
    // (a lens that stands nearer its car and sees wider says how much nearer
    // the shadows may end, `shadowReach`, so the map covers the ground it did
    // and its texels stay their size)
    const far = Math.min(distance * (camera.userData.shadowReach ?? 1), camera.far);
    const fov = Math.max(camera.userData.widestFov ?? 0, camera.getEffectiveFOV());
    const slope = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    const middle = Math.min(far, (camera.near + far) * (1 + slope * slope * (1 + camera.aspect * camera.aspect)) / 2);
    const halfHeight = far * slope;
    const radius = Math.ceil(Math.hypot(halfHeight * camera.aspect, halfHeight, far - middle) * 16) / 16;
    camera.getWorldDirection(point).multiplyScalar(middle).add(camera.position);
    point.applyMatrix4(toLight);
    out.min.copy(point).addScalar(-radius);
    out.max.copy(point).addScalar(radius);
  } else {
    camera.getWorldDirection(direction);
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const height of [-40, 180]) {
      point.set(x, y, -1).unproject(camera);
      point.addScaledVector(direction, (heightOrigin + height - point.y) / direction.y);
      out.expandByPoint(point.applyMatrix4(toLight));
    }
  }
  return out;
}

// A headset can look any way at any moment, so its shadows reach `distance`
// every way round the head. The head turning changes nothing, and moving it
// shifts the map by whole texels. Returns the texel's size in meters.
export function fitSunShadowAround(position, sun, distance, worldOrigin = 0) {
  return applyShadowFrame(sun, shadowFrame(sun, shadowBoundsAround(position, sun, distance, bounds), worldOrigin, fitted));
}

export function shadowBoundsAround(position, sun, distance, out = new THREE.Box3()) {
  point.copy(position).applyMatrix4(lightFrame(sun));
  out.min.copy(point).addScalar(-distance);
  out.max.copy(point).addScalar(distance);
  return out;
}
