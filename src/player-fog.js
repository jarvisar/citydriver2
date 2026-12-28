import * as THREE from 'three';

// Haze stops being told from the sky a little past the weather's visibility
const CLOSED = 1.35;
// How thin the haze is at 95% (see setHaze), where the eye takes it as the limit of sight
const DENSE = 3;
// The haze thins by 1/e this far up (m)
export const HAZE_HEIGHT = 320;
// Mist lies on the ground (at MIST_GROUND, m) and thins by 1/e this far up:
// towers stand out of it. At its thickest it hides a street in MIST_DENSE m
// (95%), and never what is nearer the player than MIST_START.
const MIST_HEIGHT = 15, MIST_DENSE = 420, MIST_START = 28, MIST_GROUND = 24;
// Soft shading fades out over this far from the player (m): a shaded corner half a kilometer off is under a pixel
const SHADING = [140, 420];
// How fast the horizon's color gives way to the zenith's: halfway a fifth of the way up
const SKY_RISE = 5;
const display = new THREE.Color();
// The mean of exp(-t) along a way that climbs t falloffs
const thinned = t => Math.abs(t) > .001 ? (1 - Math.exp(-t)) / t : 1 - .5 * t;

// The visible city follows the player, not the lens. Zoom, orbit and a wall
// pulling the camera in must all leave a building's haze alone.
//
// It is haze, not a wall: clear near the player, then thickening with
// distance (exponentially, thinner higher up) to the color the sky has that
// way, and closed only at `reach`, past which nothing is drawn.
// `near` and `far` are where soft shading fades out (N8AO reads them).
export class PlayerFog extends THREE.Fog {
  constructor(color) {
    super(color, SHADING[0], SHADING[1]);
    this.isPlayerFog = true;
    this.origin = new THREE.Vector3();
    this.reach = 205;
    // start, density per meter, closing from, closed at (m)
    this.range = new THREE.Vector4(100, 0, 100, 205);
    // falloff per meter of height, and how thin the haze is at the player's own height
    this.height = new THREE.Vector2(1 / HAZE_HEIGHT, 1);
    // The mist: its density per meter at the player's height, its falloff per
    // meter up, and how near it begins (see setHaze: 0 to 1 of it)
    this.mist = new THREE.Vector3(0, 1 / MIST_HEIGHT, MIST_START); this.mistiness = 0;
    // The sky low down on the sun's side (the fog's own color) and away from
    // it, overhead, and the glow round the sun, and which way the sun is.
    // The shaders mix them in after tone mapping, as the display's own colors.
    this.away = new THREE.Color(color); this.zenith = new THREE.Color(color); this.glow = new THREE.Color(0, 0, 0); this.sun = new THREE.Vector3(0, 1, 0);
    this.shown = { horizon: new THREE.Vector3(), away: new THREE.Vector3(), zenith: new THREE.Vector3(), glow: new THREE.Vector3() };
    // (the colors it was made with, until the first update: not black)
    this.update();
  }

  // `visibility`: how far off the weather's haze reaches 95% (m). `limit`:
  // the furthest anything is drawn (the graphics level's view distance). A
  // limit nearer than the weather's haze thickens it, so the limit is hazed
  // over and not a wall. `mist`: how much ground mist (0 to 1).
  setHaze(visibility, limit = Infinity, mist = 0) {
    const seen = Math.min(visibility, limit * 1.6);
    const start = THREE.MathUtils.clamp(seen * .05, 30, 120);
    this.reach = Math.min(limit, seen * CLOSED);
    this.range.set(start, DENSE / Math.max(1, seen - start), this.reach * .72, this.reach);
    this.mistiness = mist;
    this.near = SHADING[0]; this.far = SHADING[1];
  }
  // How hazed over something is `distance` m from the player and `rise` m
  // above them, 0 to 1: the shaders' sum (see HAZE_PARS in rendering-compat.js)
  haze(distance, rise = 0) {
    const [start, density, closing, closed] = this.range.toArray(), [mist, falloff, near] = this.mist.toArray();
    const depth = Math.max(distance - start, 0) * density * this.height.y * thinned(rise * this.height.x) + Math.max(distance - near, 0) * mist * thinned(rise * falloff);
    return Math.max(1 - Math.exp(-depth), THREE.MathUtils.smoothstep(distance, closing, closed));
  }
  // The sky's color a way (a unit vector), as the display shows it: hazeSky's sum
  sky(direction, out = new THREE.Vector3()) {
    const { horizon, away, zenith, glow } = this.shown, side = direction.dot(this.sun), toward = (.5 + .5 * side) ** 2, up = Math.max(direction.y, 0), t = Math.max(side, 0) ** 8 * (1 - .75 * Math.min(up / .6, 1));
    out.copy(away).lerp(horizon, toward).lerp(zenith, 1 - 2 ** (-SKY_RISE * up));
    return out.set(out.x + glow.x * t * (1 - out.x), out.y + glow.y * t * (1 - out.y), out.z + glow.z * t * (1 - out.z));
  }
  // No haze at all (the overhead views), with nothing out of reach, and soft shading all the way across them
  clear(reach) {
    this.reach = reach; this.range.set(reach, 0, reach, 2 * reach); this.mistiness = 0;
    this.near = reach; this.far = 2 * reach;
  }
  // Once the colors and the player's place are set, before drawing
  update(colorSpace = THREE.SRGBColorSpace) {
    this.height.y = Math.exp(-Math.max(0, this.origin.y) * this.height.x);
    this.mist.x = this.mistiness * DENSE / MIST_DENSE * Math.exp(-Math.max(0, this.origin.y - MIST_GROUND) * this.mist.y);
    for (const [key, color] of [['horizon', this.color], ['away', this.away], ['zenith', this.zenith], ['glow', this.glow]]) {
      color.getRGB(display, colorSpace); this.shown[key].set(display.r, display.g, display.b);
    }
  }

  // Gives a shader's haze uniforms (see hazeUniforms) this fog's own objects,
  // which follow it from then on. True if they were not its already.
  bind(uniforms) {
    if (uniforms.hazeRange.value === this.range) return false;
    uniforms.hazeOrigin.value = this.origin; uniforms.hazeRange.value = this.range; uniforms.hazeHeight.value = this.height; uniforms.hazeMist.value = this.mist;
    if (uniforms.hazeSun) {
      const { horizon, away, zenith, glow } = this.shown;
      uniforms.hazeHorizon.value = horizon; uniforms.hazeAway.value = away; uniforms.hazeZenith.value = zenith; uniforms.hazeGlow.value = glow; uniforms.hazeSun.value = this.sun;
    }
    return true;
  }

  intersectsSphere(sphere) {
    return sphere.center.distanceToSquared(this.origin) < (this.reach + sphere.radius) ** 2;
  }
}

// The sky's color a way (a unit vector in the world), as the display shows
// it: along the horizon `toward` the sun and `away` from it, blending to the
// zenith's above, with the sun's glow round the sun (screened on: added, it
// burned a sunset out to yellow). Haze takes the color of the sky behind it,
// and so do windows and wet streets, of the sky they mirror.
export const HAZE_SKY = /* glsl */`
  vec3 hazeSky(vec3 direction, vec3 toward, vec3 away, vec3 zenith, vec3 glow, vec3 sun) {
    float side = dot(direction, sun), up = max(direction.y, 0.0), near = 0.5 + 0.5 * side;
    vec3 color = mix(mix(away, toward, near * near), zenith, 1.0 - exp2(-${SKY_RISE.toFixed(1)} * up));
    float round = max(side, 0.0);
    round *= round; round *= round; round *= round;
    return color + glow * (round * (1.0 - 0.75 * min(up / 0.6, 1.0))) * (1.0 - color);
  }
`;

// How hazed over something is, 0 to 1 (see PlayerFog.haze): `offset` is the
// way to it from the player in the world, the rest the fog's own. For any
// shader, vertex or fragment, that must fade with the haze.
export const HAZE_AMOUNT = /* glsl */`
  float hazeThinned(float t) { return abs(t) > 0.001 ? (1.0 - exp(-t)) / t : 1.0 - 0.5 * t; }
  float hazeAmount(vec3 offset, vec4 range, vec2 height, vec3 mist) {
    float distance = length(offset);
    float depth = max(distance - range.x, 0.0) * range.y * height.y * hazeThinned(offset.y * height.x);
    if (mist.x > 0.0) depth += max(distance - mist.z, 0.0) * mist.x * hazeThinned(offset.y * mist.y);
    return max(1.0 - exp(-depth), smoothstep(range.z, range.w, distance));
  }
`;

// What a shader reads the haze from (see HAZE_AMOUNT), and with `sky` its
// colors (see HAZE_SKY): no haze until a PlayerFog is bound to them
export const hazeUniforms = (sky = false) => ({
  hazeOrigin: { value: new THREE.Vector3() }, hazeRange: { value: new THREE.Vector4(1e9, 0, 1e9, 2e9) }, hazeHeight: { value: new THREE.Vector2(0, 1) }, hazeMist: { value: new THREE.Vector3(0, 1, 0) },
  ...(sky ? { hazeHorizon: { value: new THREE.Vector3(.7, .75, .8) }, hazeAway: { value: new THREE.Vector3(.7, .75, .8) }, hazeZenith: { value: new THREE.Vector3(.7, .75, .8) }, hazeGlow: { value: new THREE.Vector3() }, hazeSun: { value: new THREE.Vector3(0, 1, 0) } } : {}),
});

const centre = new THREE.Vector3(), XR_STEP = 50;
export function fitFogDistance(camera, fog, trackedHead = null) {
  if (!camera.isPerspectiveCamera || !fog?.isFog) return;
  let reach = fog.isPlayerFog ? fog.reach : fog.far;
  if (fog.isPlayerFog) {
    // A sphere's furthest depth is its center's depth plus its radius. XR
    // can look anywhere, so include the whole offset from the tracked head.
    camera.updateMatrixWorld();
    reach += trackedHead ? trackedHead.distanceTo(fog.origin)
      : -centre.copy(fog.origin).applyMatrix4(camera.matrixWorldInverse).z;
  }
  // (a headset is told its depth range whenever it changes, and the weather
  // moves the haze's reach every frame of a change: in steps there)
  const far = Math.max(camera.near + 1, (trackedHead ? Math.ceil(reach / XR_STEP) * XR_STEP : Math.ceil(reach)) + 1);
  if (camera.far !== far) { camera.far = far; camera.updateProjectionMatrix(); }
}
