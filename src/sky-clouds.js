import * as THREE from 'three';
import { HAZE_HEIGHT, HAZE_SKY } from './player-fog.js';
import { WATER_LEVEL } from './world/city-route.js';
import { DARK } from './world/city-weather.js';
import { POLE } from './world/city-time.js';
import { CLOUD_SPAN, bakeCloudShade, cloudShade } from './surface/cloud-shade.js';

// The sky: a gradient dome with the sun and the moon, the stars, clouds in
// three layers (fair-weather cumulus round the camera, banks low on the
// horizon and an overcast deck), and veils drawn over them (high streaks,
// curtains of rain, a rainbow, a shooting star). Everything is drawn on the
// unit sphere round the eye, the way it really lies, so a cloud keeps its true
// size and parallax whatever the far plane (500 m to 6 km), and passes
// overhead as the car drives. The sky draws after the city's opaque meshes, at
// the back of the depth range (see skyDepth): only pixels still showing sky
// are shaded, and the clouds still hide one another by distance. Seven draws
// at most, the mask and the reset round them included.
// Placement, light and motion are in the vertex shaders, as pure functions of
// the weather's clock and its wind: the CPU sets a few uniforms a frame.

// Drawn after the city's opaque meshes (their render orders are -2 to 2), and
// before anything transparent: rain, halos, panes
export const SKY_ORDER = 20;
// Where the sky shows, nothing has been drawn and the depth buffer is still
// clear, so the clouds take all of it there: a mask marks those pixels in the
// stencil (SKY_STENCIL), the clouds and the deck draw only on them at their
// own depths (a lens of their own, SKY_NEAR to infinity: millimeters a step
// overhead, a meter at 10 km), and a last pass clears both again for the
// rain and the halos drawn after. Lobes that cross then meet along a clean
// line. Kept at the far end of the city's depth instead (below), a step was
// meters of cloud, and crossing lobes flickered in combs.
export const SKY_STENCIL = 0x80, SKY_NEAR = 10;
// Without a stencil buffer (a render target without one, or a context that
// was refused it), the far end of the city's depth:
// k steps of a 24-bit depth buffer before the far end (NDC z = 1 - k 2^-23).
// The city's own depth only comes this close to the far end where the haze
// has nearly closed: a cloud is never drawn over anything nearer than 90% of
// the far plane, however short, as low as the tallest tower can stand in
// front of it (see the tests). A reversed or logarithmic depth buffer would
// need this changed. Layers are three steps apart or more: the divide by w
// can round a depth a step either way, and the dome, drawn last, would show
// through a streak one step in front of it in dots.
export const SKY_DEPTH = { dome: 2, veils: 5, banks: 8, deck: 14, cumulus: 18, reach: 800, fall: 2500, base: 6 };
export const skyDepth = k => 1 - k * 2 ** -23;
// A cumulus (and the lightning) is drawn in front of what is further off, a
// few meters a step nearby. Its flat bases a few steps nearer still: seen
// from below, a base hides whatever is above it.
export const cloudDepth = distance => SKY_DEPTH.cumulus + SKY_DEPTH.reach * Math.exp(-distance / SKY_DEPTH.fall);
const CLOUD_DEPTH = far => `(${SKY_DEPTH.cumulus}.0 + ${SKY_DEPTH.reach}.0 * exp(-(${far}) / ${SKY_DEPTH.fall}.0))`;

const CUMULUS = 0, BANK = 2;
// Patches of sky that wrap round the camera (m), and how far each layer is
// carried in them (along u and s) for each meter the wind blows (the state's
// `blown`): a cumulus goes at 9 m/s in a fair breeze. The banks circle the
// island 12-24 km out instead, too slowly to look like anything but a drift.
const CUMULUS_SPAN = CLOUD_SPAN, STREAK_SPAN = 40000, BANK_TURN = 3.8e-4;
export const DRIFT = { cumulus: [13.3, 5.9], streaks: [25, 9.6], deck: [11.8, 5.2] };
// The overcast deck: a heightfield of cells, snapped to a lattice that drifts
// with the wind so every corner stays on the same piece of cloud
export const DECK_CELL = 340;
const DECK_CELLS = 40;
// A corner is moved up to half this share of a cell each way. Under half a
// cell in all, no face can be turned over: one turned over is seen from
// behind and left out, a hole in a closed sky.
export const DECK_JITTER = .48;
// The bolt's path (its last FORK points a branch off it), and the slot its corners are marked by
const BOLT_POINTS = 11, FORK_POINTS = 4, FORK_FROM = 6, BOLT_SLOT = 9;
// A shooting star each METEOR_PERIOD s, up to METEOR_JITTER more or less apart, over in METEOR_TIME
const METEOR_PERIOD = 65, METEOR_JITTER = 25, METEOR_TIME = .5;

function stream(seed) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state ^ (state >>> 15), 1 | state) + 0x9e3779b9) >>> 0; return state / 4294967296; };
}
const glsl = value => Number(value).toFixed(5);

const GLSL_COMMON = /* glsl */`
  uniform vec3 hazeHorizon; uniform vec3 hazeAway; uniform vec3 hazeZenith; uniform vec3 hazeGlow; uniform vec3 hazeSun;
  uniform vec4 skySide;      // the sun's way along the horizon (x, z), how high the dusk's pink belt is (sine), how dark the earth's shadow under it
  uniform vec3 skyBelt;      // the belt
  uniform vec4 skyEmber;     // the last light low on the sun's side, how much of it
  uniform vec3 skySlot;      // the clear strip under a storm's shelf
  uniform float skyDip;      // how far under level the sea's edge is seen, from high up (sine)
  uniform vec3 horizonGlow; uniform vec3 skyIsland; // the town's light at night, the way to the town (x, z) and how far out of it the eye is
  ${HAZE_SKY}
  // The sky any way: the haze's own color (see hazeSky), and over the horizon
  // what a sky has and haze has not. All of that is nothing at the edge of
  // the sea itself, where the haze over it and the city meets it.
  vec3 skyAt(vec3 d) {
    vec3 color = hazeSky(d, hazeHorizon, hazeAway, hazeZenith, hazeGlow, hazeSun);
    float up = d.y + skyDip;
    if (up <= 0.0) return color;
    vec2 along = d.xz / max(length(d.xz), 0.001);
    float side = dot(along, skySide.xy), rise = smoothstep(0.0, 0.05, up);
    if (skyBelt.r > 0.0) {
      // The earth's shadow opposite the sun, and the pink belt over it, which is
      // there first (on the shadow's own strength it came on all at once)
      float opposite = 1.0 - smoothstep(-0.8, 0.45, side), off = (up - skySide.z) / (0.035 + 0.42 * skySide.z);
      color *= 1.0 - vec3(0.24, 0.15, 0.03) * (skySide.w * opposite * rise * (1.0 - smoothstep(0.3, 1.1, up / skySide.z)));
      color += skyBelt * (opposite * rise * exp(-off * off)) * (1.0 - color);
    }
    if (skyEmber.w > 0.0) {
      float near = max(side, 0.0), low = up / 0.085;
      color = mix(color, skyEmber.rgb, skyEmber.w * near * near * near * smoothstep(0.0, 0.02, up) * exp(-low * low));
    }
    if (skySlot.r > 0.0) color += skySlot * (smoothstep(0.0, 0.085, up) * exp(-max(up - 0.05, 0.0) * 9.0));
    float over = mix(1.0, 0.25 + 0.75 * max(dot(along, skyIsland.xy), 0.0), skyIsland.z);
    return color + horizonGlow * (over * smoothstep(-0.004, 0.02, up) * exp(-up * 7.0));
  }
`;
// Placing and hazing whatever hangs in it
const GLSL_CLOUD = /* glsl */`
  uniform vec3 cloudSun;     // where the light on the clouds comes from: the sun, or the moon at night
  uniform vec3 skyHaze;      // density per m, falloff per m up, thinning at the eye's height
  uniform vec4 skyEye;       // u, s, height of the eye (m), the clock (s)
  uniform vec4 skyFlash;     // the strike from the eye (m), flash
  uniform vec3 cloudLit; uniform vec3 cloudShade; uniform vec3 cloudRim;
  uniform vec4 cloudDusk;    // how far the light comes from below, how high the earth's shadow has risen (m), the town's light on their bases, the moon's
  uniform vec3 moonDirection;
  uniform float skyOwnDepth; // 1: the depth buffer is the sky's own where it shows (see SKY_STENCIL)
  // How hazed over something is, seen from the eye: PlayerFog's sum, with the weather's own density
  float skyHazeAt(vec3 rel) {
    float t = rel.y * skyHaze.y;
    float thin = skyHaze.z * (abs(t) > 0.001 ? (1.0 - exp(-t)) / t : 1.0 - 0.5 * t);
    return 1.0 - exp(-length(rel) * skyHaze.x * thin);
  }
  // On the unit sphere round the eye, at its own depth (as a lens from
  // SKY_NEAR to infinity would give it), or k depth steps before the far end
  vec4 skyPosition(vec3 rel, float k, out vec3 view) {
    float far = length(rel);
    view = mat3(viewMatrix) * (rel / far);
    vec4 position = projectionMatrix * vec4(view, 1.0);
    position.z = skyOwnDepth > 0.5 ? position.w - ${(2 * SKY_NEAR).toFixed(1)} / far : position.w * (1.0 - k * exp2(-23.0));
    return position;
  }
  vec3 skyLightning(vec3 rel) {
    if (skyFlash.w <= 0.0) return vec3(0.0);
    return vec3(0.8, 0.8, 1.0) * skyFlash.w * (0.12 + 0.95 * exp(-distance(rel.xz, skyFlash.xz) / 1500.0));
  }
  // How much of the sun still reaches so high up (m) after it has set: the
  // earth's shadow climbs from below, and later on the sun's side
  float sunReaches(float height, vec2 way) { return smoothstep(-300.0, 300.0, height - cloudDusk.y + dot(way, skySide.xy) * 0.05); }
  // The town's light over the town and round it, on the clouds of a night
  float overTown(vec2 way) { vec2 off = (vec2(skyEye.x, -skyEye.y) + way) / 3000.0; return exp(-dot(off, off)); }
  // Where in a patch wrapping round the eye, and how far from its edge (0 to 1)
  float wrapped(inout vec2 at, vec3 shift, float fade) {
    at += shift.xy;
    at -= shift.z * floor(at / shift.z + 0.5);
    return clamp((shift.z * 0.5 - max(abs(at.x), abs(at.y))) / fade, 0.0, 1.0);
  }
`;
const DITHER = /* glsl */`
  // (interleaved gradient noise: a gradient over a wide sky shows no bands)
  float skyDither() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5; }
`;
// Only on the sky's pixels, once the mask has marked them (off without a stencil buffer)
const ON_SKY = { stencilWrite: false, stencilFunc: THREE.EqualStencilFunc, stencilRef: SKY_STENCIL, stencilFuncMask: SKY_STENCIL, stencilWriteMask: 0 };

const FLAT_FRAGMENT = /* glsl */`
  varying vec3 vColor;
  ${DITHER}
  void main() { gl_FragColor = vec4(vColor + skyDither() / 255.0, 1.0); }
`;

// A lobe of cloud: a low-poly bun on a shallow base, 1 across and 1 high,
// seven sides, its rings turned half a step from each other. 42 faces.
const SIDES = 7;
export function lobeGeometry() {
  const random = stream(0x51a7e3c1);
  const ring = (radius, height, offset) => Array.from({ length: SIDES }, (_, k) => {
    const angle = (k + offset) / SIDES * Math.PI * 2, r = radius * (.94 + random() * .12);
    return new THREE.Vector3(Math.cos(angle) * r, height, Math.sin(angle) * r);
  });
  const base = ring(1, 0, 0), middle = ring(.86, .46, .5), shoulder = ring(.5, .84, 1), top = new THREE.Vector3(0, 1, 0);
  const positions = [], normals = [], ab = new THREE.Vector3(), ac = new THREE.Vector3(), normal = new THREE.Vector3(), out = new THREE.Vector3();
  const face = (a, b, c) => {
    normal.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a)).normalize();
    // (facing out from the lobe's middle)
    out.copy(a).add(b).add(c).divideScalar(3).sub(ab.set(0, .45, 0));
    if (normal.dot(out) < 0) { [b, c] = [c, b]; normal.negate(); }
    for (const p of [a, b, c]) { positions.push(p.x, p.y, p.z); normals.push(normal.x, normal.y, normal.z); }
  };
  const under = new THREE.Vector3(0, -.1, 0);
  for (let k = 0; k < SIDES; k++) face(under, base[k], base[(k + 1) % SIDES]);
  for (const [lower, upper] of [[base, middle], [middle, shoulder]]) for (let k = 0; k < SIDES; k++) {
    const next = (k + 1) % SIDES;
    face(lower[k], lower[next], upper[k]);
    face(upper[k], lower[next], upper[next]);
  }
  for (let k = 0; k < SIDES; k++) face(shoulder[k], shoulder[(k + 1) % SIDES], top);
  return { positions: new Float32Array(positions), normals: new Float32Array(normals) };
}

// Every lobe of every cloud, from the sky's own fixed stream, never the city's.
// Each cloud has a threshold: it is out once its layer's cover passes it.
function layout() {
  const random = stream(0x6d2b79f5), lobes = [];
  const cloud = (kind, x, s, altitude, heading, parts) => {
    const threshold = random(), height = Math.max(...parts.map(part => part.up + part.height));
    for (const part of parts) lobes.push({ kind, x, s, altitude, heading, threshold, cloudHeight: height, ...part });
  };
  // Fair-weather cumulus: a row of lobes on one flat base, the middle ones
  // tallest, and on a bigger one a heap or two on top, a little off the middle
  for (let i = 0; i < 76; i++) {
    const size = random() ** 1.5, width = 330 + size * 1250, depth = width * (.45 + random() * .35), count = 2 + Math.round(size * 2.6 + random() * .8), heaps = size > .5 ? 2 : random() < .25 + size ? 1 : 0, parts = [];
    const lean = random() - .5;
    for (let k = 0; k < heaps; k++) {
      const radius = width * (.16 + random() * .06) * (k ? .72 : 1);
      parts.push({ along: (lean * .3 + (k ? (random() < .5 ? -1 : 1) * .16 : 0)) * width, out: (random() - .5) * depth * .2, up: width * (k ? .05 : .11 + random() * .05), radius, across: radius * (.85 + random() * .3), height: radius * (1 + random() * .35), turn: random() * 7 });
    }
    for (let k = 0; k < count; k++) {
      const t = count > 1 ? k / (count - 1) - .5 : 0, middle = 1 - Math.abs(t * 2 - lean * .5), radius = width * (.19 + Math.max(0, middle) * .13 + random() * .07) * (count < 3 ? 1.25 : 1);
      parts.push({ along: t * width * .74 + (random() - .5) * width * .08, out: (random() - .5) * depth * .6, up: 0, radius, across: radius * (.8 + random() * .4), height: radius * (.58 + Math.max(0, middle) * .42 + random() * .2), turn: random() * 7 });
    }
    cloud(CUMULUS, random() * CUMULUS_SPAN, random() * CUMULUS_SPAN, 720 + random() * 120, random() * Math.PI, parts);
  }
  // Banks on the horizon: broad and low, their long sides to the island.
  // x is their angle round the island and s their distance from it.
  for (let i = 0; i < 21; i++) {
    const width = 2400 + random() * 3200, depth = width * (.3 + random() * .25), count = 3 + Math.floor(random() * 3), parts = [];
    for (let k = 0; k < count; k++) {
      const t = k / (count - 1) - .5, middle = 1 - Math.abs(t * 2), radius = width * (.17 + middle * .12 + random() * .08);
      parts.push({ along: t * width * .78 + (random() - .5) * width * .08, out: (random() - .5) * depth * .5, up: 0, radius, across: radius * (.6 + random() * .3), height: radius * (.36 + middle * .34 + random() * .22), turn: random() * 7 });
    }
    if (random() < .7) {
      const radius = width * (.12 + random() * .06);
      parts.push({ along: (random() - .5) * width * .4, out: 0, up: width * (.06 + random() * .04), radius, across: radius * .8, height: radius * (.85 + random() * .35), turn: random() * 7 });
    }
    cloud(BANK, (i + random() * .8) / 21 * Math.PI * 2, 12000 + random() * 11000, 480 + random() * 260, (random() - .5) * .5, parts);
  }
  // (in the order they come out, so the clouds a sky shows are the first ones drawn)
  return lobes.sort((a, b) => a.threshold - b.threshold);
}

function cloudMesh(uniforms) {
  const { positions, normals } = lobeGeometry(), lobes = layout(), geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  const cloud = new Float32Array(lobes.length * 4), lobe = new Float32Array(lobes.length * 4), extent = new Float32Array(lobes.length * 4), spin = new Float32Array(lobes.length * 2), plan = [];
  lobes.forEach((p, i) => {
    // (a bank's place and heading as at the ring's first turn, its long side to the island)
    const bank = p.kind === BANK, heading = bank ? p.heading + Math.PI / 2 - p.x : p.heading, c = Math.cos(heading), s = Math.sin(heading), x = c * p.along - s * p.out, z = s * p.along + c * p.out;
    cloud.set(bank ? [p.s * Math.cos(p.x), p.s * Math.sin(p.x), p.altitude, p.kind] : [p.x, p.s, p.altitude, p.kind], i * 4);
    lobe.set([x, z, p.up, p.threshold], i * 4);
    extent.set([p.radius, p.across, p.height, p.cloudHeight], i * 4);
    spin.set([Math.cos(p.turn + heading), Math.sin(p.turn + heading)], i * 2);
    if (!bank) plan.push({ u: p.x + x, s: p.s - z, along: p.radius, across: p.across, cos: spin[i * 2], sin: spin[i * 2 + 1], threshold: p.threshold });
  });
  cloudShade.uniforms.cloudShadeMap.value ??= bakeCloudShade(plan);
  geometry.setAttribute('cloud', new THREE.InstancedBufferAttribute(cloud, 4));
  geometry.setAttribute('lobe', new THREE.InstancedBufferAttribute(lobe, 4));
  geometry.setAttribute('extent', new THREE.InstancedBufferAttribute(extent, 4));
  geometry.setAttribute('spin', new THREE.InstancedBufferAttribute(spin, 2));
  geometry.instanceCount = 0;
  const material = new THREE.ShaderMaterial({
    name: 'Sky clouds', uniforms,
    vertexShader: /* glsl */`
      attribute vec4 cloud;    // u, s (m: in its patch; a bank, from the island's middle), base height (m), kind
      attribute vec4 lobe;     // the lobe from the cloud's middle (m: x, z and up), the cloud's threshold
      attribute vec4 extent;   // radius along, across and height of the lobe, the cloud's height (m)
      attribute vec2 spin;     // the lobe's turn (cos, sin)
      uniform vec4 skyCover;   // cumulus, high streaks, banks, how much bigger a heavy sky's cumulus are
      uniform vec3 cumulusShift;
      uniform vec4 bankShift;  // the island's middle from the eye (m), the banks' ring's turn (cos, sin)
      uniform float cloudSoft; // how far an overcast deck evens out the sun's light
      uniform float cloudLift; // and how far a night deck, lit by the town, lightens what hangs under it
      varying vec3 vColor;
      ${GLSL_COMMON}
      ${GLSL_CLOUD}
      vec2 turned(vec2 v, vec2 by) { return vec2(by.x * v.x - by.y * v.y, by.y * v.x + by.x * v.y); }
      void main() {
        vec2 at = cloud.xy, shape = turned(position.xz * extent.xy, spin), offset = lobe.xy, planNormal = turned(normal.xz / extent.xy, spin);
        float edge = 1.0, grown, share = 1.0, k;
        if (cloud.w < 0.5) {
          edge = wrapped(at, cumulusShift, 1700.0);
          grown = clamp((skyCover.x * 1.1 - lobe.w) / 0.1, 0.0, 1.0) * skyCover.w;
        } else {
          // (round the ring, and turned with it)
          at = bankShift.xy + turned(at, bankShift.zw);
          vec2 back = vec2(bankShift.z, -bankShift.w);
          shape = turned(shape, back); offset = turned(offset, back); planNormal = turned(planNormal, back);
          grown = clamp((skyCover.z * 1.1 - lobe.w) / 0.1, 0.0, 1.0);
          share = 0.62;
        }
        // (dissolving into the haze before the patch wraps, then shrinking away)
        grown *= smoothstep(0.0, 0.35, edge);
        vec2 plan = (shape + offset) * grown;
        float rise = position.y * extent.z + lobe.z;
        vec3 rel = vec3(at.x + plan.x, cloud.z + rise * grown - skyEye.z, -at.y + plan.y);
        vec3 n = normalize(vec3(planNormal.x, normal.y / extent.z, planNormal.y));
        float far = length(rel), base = 1.0 - smoothstep(-0.9, -0.5, n.y);
        vec3 dir = rel / far, view;
        k = cloud.w < 0.5 ? ${CLOUD_DEPTH('far')} + ${SKY_DEPTH.base}.0 * step(0.5, base) : ${SKY_DEPTH.banks}.0 + 3.0 * clamp((26000.0 - far) / 15000.0, 0.0, 1.0);
        gl_Position = skyPosition(rel, k, view);
        // Lit from the sun's side, by the way the whole cloud faces there as
        // well as the face itself, and brighter higher up. Once the sun is
        // down it lights them from beneath, and the earth's shadow climbs
        // them from their bases. Under an overcast deck the light is even.
        float high = clamp(rise / max(extent.w, 1.0), 0.0, 1.0), sun = sunReaches(cloud.z + rise, rel.xz), under = cloudDusk.x;
        vec3 body = normalize(n + 0.55 * vec3((shape.x + offset.x) / (extent.w * 1.7), high * 1.1 - 0.35, (shape.y + offset.y) / (extent.w * 1.7)));
        float lit = smoothstep(-0.45, 0.8, dot(body, cloudSun)) * mix(0.55 + 0.45 * high, 1.0 - 0.3 * high, under) * mix(0.25, 1.0, sun);
        lit = mix(lit, 0.12 + 0.3 * high, cloudSoft);
        vec3 color = mix(cloudShade, cloudLit, lit);
        // The base in shade, darkest in the middle, its sunward side a little lighter
        float middle = step(position.y, -0.05), sunward = base * dot(n.xz, normalize(cloudSun.xz + 1e-5));
        vec3 bottom = cloudShade * mix(1.05 - 0.13 * middle, 0.9 - 0.06 * middle, cloudSoft) * (1.0 + 0.9 * (1.0 - cloudSoft) * sunward);
        bottom = mix(bottom, cloudLit, under * sun * (1.0 - cloudSoft) * (0.62 - 0.22 * middle));
        // (a lobe's foot takes the shade of the base, so a row of them seen from below is one underside)
        color = mix(color, bottom, max(base, 0.7 - 0.7 * smoothstep(0.0, 0.34, high)));
        // (under a night deck, which the town lights, a cloud is a shade darker than it and no hole in it)
        color = mix(color, cloudLit, cloudLift);
        color += horizonGlow * (cloudDusk.z * 0.45 * overTown(rel.xz) * (1.0 - 0.8 * high));
        // The edge of the whole cloud glows with the sun behind it, and silver
        // before the moon (each lobe's own edge did, and they read as bubbles)
        float behind = max(dot(dir, hazeSun), 0.0), facing = 1.0 - abs(dot(body, dir)), moon = max(dot(dir, moonDirection), 0.0);
        behind *= behind; behind *= behind; moon *= moon; moon *= moon; moon *= moon; moon *= moon;
        color = mix(color, cloudLit, 0.38 * behind * behind * sun * (1.0 - under) * step(0.0, hazeSun.y));
        color += cloudRim * (behind * sqrt(behind) * facing * facing * 2.2 * sun * (1.0 - 0.7 * base * under)) * (1.1 - color);
        color += vec3(0.30, 0.34, 0.42) * (cloudDusk.w * moon * facing * facing);
        color += skyLightning(rel);
        vColor = mix(color, skyAt(dir), max(max(skyHazeAt(rel) * share, 1.0 - edge), 0.8 * cloudLift));
      }`,
    fragmentShader: FLAT_FRAGMENT,
    fog: false, toneMapped: false, ...ON_SKY,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'sky-clouds';
  // (the biggest cumulus, for the rain to fall from)
  const wide = new Map();
  for (const p of lobes) if (p.kind === CUMULUS) { const own = wide.get(p.x) ?? wide.set(p.x, { u: p.x, s: p.s, base: p.altitude, threshold: p.threshold, reach: 0 }).get(p.x); own.reach = Math.max(own.reach, Math.hypot(p.along, p.out) + p.radius); }
  const heavy = [...wide.values()].filter(({ reach }) => reach > 380).slice(0, 16);
  return { mesh, heavy, thresholds: lobes.map(lobe => lobe.threshold) };
}

// The deck's corners, as its shader works them out (JS mirror for the cover's
// calibration and the tests)
const fract = x => x - Math.floor(x), mod = (x, y) => x - y * Math.floor(x / y);
export function hash12(x, y) {
  let a = fract(x * .1031), b = fract(y * .1031), c = fract(x * .1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
}
function latticeNoise(x, y, period) {
  const cx = x / period, cy = y / period, bx = Math.floor(cx), by = Math.floor(cy), n = 1024 / period, o = period * 7, p = period * 3;
  let fx = cx - bx, fy = cy - by; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const h = (i, j) => hash12(mod(i, n) + o, mod(j, n) + p);
  const top = h(bx, by) + (h(bx + 1, by) - h(bx, by)) * fx, bottom = h(bx, by + 1) + (h(bx + 1, by + 1) - h(bx, by + 1)) * fx;
  return top + (bottom - top) * fy;
}
export const deckThickness = (x, y) => .62 * latticeNoise(x, y, 4) + .38 * latticeNoise(x, y, 16);

const DECK_GLSL = /* glsl */`
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float latticeNoise(vec2 w, float period) {
    vec2 c = w / period, b = floor(c), f = c - b, o = vec2(7.0, 3.0) * period;
    float n = 1024.0 / period;
    f = f * f * (3.0 - 2.0 * f);
    float h00 = hash12(mod(b, n) + o), h10 = hash12(mod(b + vec2(1.0, 0.0), n) + o);
    float h01 = hash12(mod(b + vec2(0.0, 1.0), n) + o), h11 = hash12(mod(b + 1.0, n) + o);
    return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
  }
`;

// The deck's faces, furthest from the middle first: seen from below, a nearer
// face is then drawn over any it hides. Each face is two triangles, for the
// part of it thick enough to show (see the shader). Then the lightning bolt
// and its fork, ribbons turned to face the eye.
function deckGeometry() {
  const half = DECK_CELLS / 2, faces = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = -half; i < half; i++) for (let j = -half; j < half; j++) {
    const quad = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
    for (const tri of (i + j) & 1 ? [[0, 1, 2], [0, 2, 3]] : [[0, 1, 3], [1, 2, 3]]) {
      let [p, q, r] = tri.map(n => quad[n]);
      // (wound to face down, the way it is seen: u is x and s is -z)
      a.set(p[0], 0, -p[1]); b.set(q[0], 0, -q[1]); c.set(r[0], 0, -r[1]);
      if (b.sub(a).cross(c.sub(a)).y > 0) [q, r] = [r, q];
      faces.push([p, q, r]);
    }
  }
  const far = face => Math.hypot(...[0, 1].map(axis => face.reduce((sum, p) => sum + p[axis], 0) / 3 - .5));
  faces.sort((x, y) => far(y) - far(x));
  const corners = [], corner = [];
  for (const [p, q, r] of faces) for (let n = 0; n < 6; n++) { corners.push(p[0], p[1], q[0], q[1]); corner.push(r[0], r[1], n); }
  for (let point = 0; point < BOLT_POINTS + FORK_POINTS - 1; point++) {
    if (point === BOLT_POINTS - 1) continue;
    const bl = [point, -1], br = [point, 1], tr = [point + 1, 1], tl = [point + 1, -1];
    for (const v of [bl, br, tr, bl, tr, tl]) { corners.push(v[0], v[1], 0, 0); corner.push(0, 0, BOLT_SLOT); }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('corners', new THREE.Float32BufferAttribute(corners, 4));
  geometry.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 3));
  // (three wants a position to count the vertices by)
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(corner.length), 3));
  return geometry;
}

function deckMesh(uniforms) {
  const material = new THREE.ShaderMaterial({
    name: 'Sky deck', uniforms,
    vertexShader: /* glsl */`
      attribute vec4 corners;   // two corners of the face (lattice steps from the grid's origin); the bolt's point and side
      attribute vec3 corner;    // the third, and which of the six vertices this is (${BOLT_SLOT}: the bolt)
      uniform vec4 deckGrid;    // the grid's origin from the eye (m, u and s), its world lattice index (mod 1024)
      uniform vec4 deckShape;   // base height, relief (m), the thickness a face shows from, churn
      uniform vec4 deckLight;   // how much its slopes toward the light show, how far off it opens to the horizon's light (m), the light through it round the sun, the bolt
      uniform vec3 boltPath[${BOLT_POINTS + FORK_POINTS}];
      uniform float cloudSoft;  // how far the light is even (see the clouds)
      varying vec3 vColor;
      ${GLSL_COMMON}
      ${GLSL_CLOUD}
      ${DECK_GLSL}
      // A corner from the eye (m), and how thick the cloud is there (0 to 1).
      // Its underside hangs in rolls, with creases between them.
      float hang[3];
      vec4 deckCorner(vec2 c, int n) {
        vec2 w = mod(c + deckGrid.zw, 1024.0);
        float thick = 0.62 * latticeNoise(w, 4.0) + 0.38 * latticeNoise(w, 16.0), fine = hash12(w);
        vec2 jitter = vec2(hash12(w + 17.0), hash12(w + 41.0)) - 0.5;
        float roll = 1.0 - abs(2.0 * latticeNoise(w + 512.0, 4.0) - 1.0);
        float bulge = 0.4 * thick + 0.4 * roll + 0.2 * fine + deckShape.w * 0.22 * sin(skyEye.w * 0.35 + fine * 6.2832);
        vec2 at = deckGrid.xy + (c + jitter * ${DECK_JITTER}) * ${DECK_CELL}.0;
        hang[n] = bulge;
        return vec4(at.x, deckShape.x - deckShape.y * bulge - skyEye.z, -at.y, thick);
      }
      void main() {
        vec3 rel, color, view;
        float k = ${SKY_DEPTH.deck}.0, share = 0.6, edge = 0.0;
        if (corner.z > ${BOLT_SLOT - .5}) {
          // (only while it flashes: until the first strike it has no path,
          // and a ribbon worked out round nowhere is not a number)
          if (skyFlash.w < 0.03) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); vColor = vec3(0.0); return; }
          rel = skyFlash.xyz + boltPath[int(corners.x + 0.5)];
          // (as wide as a few pixels from a few km, and none for a strike within the clouds)
          vec2 across = vec2(-rel.z, rel.x);
          float along = corners.x < ${BOLT_POINTS}.0 ? corners.x : 19.0 - 1.4 * (corners.x - ${BOLT_POINTS}.0);
          rel.xz += across / max(length(across), 1.0) * corners.y * (8.0 - along * 0.32) * deckLight.w;
          color = vec3(0.98, 0.97, 1.0);
          k = ${CLOUD_DEPTH('length(rel)')};
          share = 0.08;
        } else {
          vec4 v[3];
          v[0] = deckCorner(corners.xy, 0); v[1] = deckCorner(corners.zw, 1); v[2] = deckCorner(corner.xy, 2);
          // The part of the face where the cloud is thicker than the
          // threshold, a triangle or a quad: its corners and where its edges
          // cross the threshold. A neighbor works out the same crossing on
          // their shared edge, so the holes have no cracks.
          vec3 part[4];
          int count = 0;
          for (int i = 0; i < 3; i++) {
            vec4 p = v[i], q = v[(i + 1) % 3];
            float dp = p.w - deckShape.z, dq = q.w - deckShape.z;
            if (dp >= 0.0) part[count++] = p.xyz;
            if ((dp >= 0.0) != (dq >= 0.0)) part[count++] = mix(p.xyz, q.xyz, dp / (dp - dq));
          }
          int slot = int(corner.z + 0.5);
          slot = slot < 3 ? slot : slot == 3 ? 0 : slot == 4 ? 2 : 3;
          rel = count < 3 ? v[0].xyz : part[min(slot, count - 1)];
          vec3 n = normalize(cross(v[1].xyz - v[0].xyz, v[2].xyz - v[0].xyz));
          n *= -sign(n.y);
          vec3 dir = normalize(rel);
          // The underside: lighter where it leans toward the sun, is thin or
          // lies in a crease, darker where it hangs low, and lighter still
          // round a hole and before the sun
          float thick = (v[0].w + v[1].w + v[2].w) / 3.0, low = (hang[0] + hang[1] + hang[2]) / 3.0;
          vec2 toward = cloudSun.xz / max(length(cloudSun.xz), 0.001);
          float light = clamp(0.5 + deckLight.x * dot(n.xz, toward) + 0.6 * (0.5 - thick) + 1.1 * (0.55 - low), 0.0, 1.0);
          color = mix(cloudShade * 0.84, cloudLit * 0.97, light * 0.85);
          float through = max(dot(dir, hazeSun), 0.0);
          through *= through; through *= through;
          color += (cloudLit - color) * (deckLight.z * through * through);
          color = mix(color, mix(cloudShade, cloudLit, 0.8), cloudDusk.x * (1.0 - cloudSoft) * sunReaches(deckShape.x, rel.xz) * 0.6);
          float rim = 0.0;
          for (int i = 0; i < 3; i++) rim += step(distance(rel, v[i].xyz), 1.0) * (v[i].w - deckShape.z);
          if (deckShape.z > -0.5) color = mix(color, cloudLit, 0.35 * (1.0 - smoothstep(0.0, 0.08, count < 3 ? 1.0 : rim)));
          // (the town below lights what hangs lowest most)
          color += horizonGlow * (cloudDusk.z * overTown(rel.xz) * (0.55 + 0.9 * low));
          color += skyLightning(rel) * 1.3;
          // Lighter toward the horizon all the way out, as an overcast sky
          // is: the haze is thin up there, and fading only at the rim left a
          // dark sheet ending in an edge a few degrees over the horizon
          edge = max(1.0 - exp(-length(rel.xz) / deckLight.y), smoothstep(0.55, 0.96, max(abs(rel.x), abs(rel.z)) / ${DECK_CELL * DECK_CELLS / 2}.0));
        }
        gl_Position = skyPosition(rel, k, view);
        vColor = mix(color, skyAt(normalize(rel)), max(skyHazeAt(rel) * share, edge));
      }`,
    fragmentShader: FLAT_FRAGMENT,
    fog: false, toneMapped: false, ...ON_SKY,
  });
  const mesh = new THREE.Mesh(deckGeometry(), material);
  mesh.name = 'sky-deck';
  return mesh;
}

// The two passes round the clouds (see SKY_STENCIL), each a triangle over
// the whole view that draws no color. The mask, before them: where the depth
// buffer is still clear, the stencil's sky bit. The reset, after everything
// of the sky: on those pixels the depth clear again, and the bit.
function skyPass(geometry, reset) {
  const material = new THREE.ShaderMaterial({
    name: reset ? 'Sky reset' : 'Sky mask',
    uniforms: { passDepth: { value: reset ? 1 : skyDepth(SKY_DEPTH.dome) } },
    vertexShader: /* glsl */`
      uniform float passDepth;
      void main() { gl_Position = vec4(position.xy, passDepth, 1.0); }`,
    fragmentShader: /* glsl */`void main() { gl_FragColor = vec4(0.0); }`,
    colorWrite: false, fog: false, toneMapped: false,
    depthFunc: reset ? THREE.AlwaysDepth : THREE.LessEqualDepth, depthWrite: reset,
    stencilWrite: true, stencilRef: SKY_STENCIL, stencilFuncMask: SKY_STENCIL, stencilWriteMask: SKY_STENCIL,
    stencilFunc: reset ? THREE.EqualStencilFunc : THREE.AlwaysStencilFunc, stencilZPass: reset ? THREE.ZeroStencilOp : THREE.ReplaceStencilOp,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = reset ? 'sky-reset' : 'sky-mask';
  return mesh;
}

// What is drawn over the clouds and the dome, seen through: one mesh, soft
// edged, of flat ribbons and sheets that fold away to nothing while they have
// nothing to do.
//   STREAK  the high thin clouds, combed one way, their ends drawn out
//   CURTAIN rain or snow falling from one of the cumulus some way off, always side on
//   BOW     a rainbow and its faint reversed second, round the point opposite the sun
//   METEOR  a shooting star
// `place` is where a streak or a curtain hangs in its patch (m), its height
// and the cover it is out from; `shape` its corner from there, how much of it
// shows, and which of the four it is.
const STREAK = 0, CURTAIN = 1, BOW = 2, METEOR = 3;
// A bow's rows: how far from the point opposite the sun (degrees), and the
// color there. Real bows are 40.6 to 42.4 and 50.4 to 53.5.
const BOW_ROWS = [
  [[31, 0, 0, 0], [38.9, .13, .13, .15], [39.8, .26, .10, .42], [40.5, .08, .26, .5], [41.1, .10, .48, .22], [41.7, .5, .46, .06], [42.3, .58, .22, .04], [42.9, .44, .05, .04], [43.7, 0, 0, 0]],
  [[49.8, 0, 0, 0], [50.9, .20, .04, .03], [51.8, .2, .15, .03], [52.7, .04, .18, .1], [53.6, .07, .06, .2], [54.8, 0, 0, 0]],
];
function veilGeometry(heavy) {
  const random = stream(0x3c6ef35f), place = [], shape = [], index = [];
  // A sheet of `rows` by `columns` corners, `at(row, column)` giving each one's [x, y, alpha] or [place, x, y, alpha]
  const sheet = (kind, from, rows, columns, at) => {
    const first = place.length / 4;
    for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) {
      const corner = at(i, j), own = corner.length > 3 ? corner.shift() : from;
      place.push(...own); shape.push(...corner, kind);
    }
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < columns - 1; j++) {
      const a = first + i * columns + j, b = a + columns;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  };
  for (let i = 0; i < 16; i++) {
    // (dealt over the patch a square of it each, so no part of the sky goes without)
    const u = (i % 4 + random()) / 4 * STREAK_SPAN, s = (Math.floor(i / 4) + random()) / 4 * STREAK_SPAN, altitude = 3300 + random() * 1000, threshold = random(), lean = .52 + (random() - .5) * .7, count = 5 + Math.floor(random() * 3), size = .8 + random() * .5, sweep = (random() < .5 ? -1 : 1) * (.18 + random() * .3);
    for (let k = 0; k < count; k++) {
      // (wisps of one brushstroke: each its own length, starting where it likes along it, all bent the same way)
      const length = (2600 + random() ** 1.6 * 6400) * size, width = (380 + random() * 800) * size, out = (random() - .5) * 3600 * size, along = (random() - .5) * 5200 * size, turn = lean + (random() - .5) * .22, thick = .22 + random() * .5, wave = random() * 7, c = Math.cos(turn), n = Math.sin(turn);
      const rows = 8;
      sheet(STREAK, [u, s, altitude + random() * 120, threshold], rows, 3, (row, column) => {
        const t = row / (rows - 1), x = along + (t - .5) * length, bend = sweep * length * (t - .4) ** 2 + Math.sin(wave + t * 4) * width * .22, half = width * (.35 + .65 * Math.sin(Math.PI * Math.min(1, t * 1.15) ** .8)) * (.8 + .35 * Math.sin(wave * 3 + t * 9));
        const y = out + bend + (column - 1) * half * (column ? .6 : 1.4);
        return [c * x - n * y, n * x + c * y, column === 1 && row > 0 && row < rows - 1 ? thick * Math.sin(Math.PI * t) * (.72 + .28 * Math.sin(wave * 5 + t * 13)) : 0];
      });
    }
  }
  for (const { u, s, base, threshold, reach } of heavy) {
    const shafts = Array.from({ length: 5 }, () => .4 + random() * .6);
    // (from inside the cloud down: thickest under it, gone by the ground)
    const down = [[1.04, .9], [.9, 1], [.45, .7], [.0, 0]];
    sheet(CURTAIN, [u, s, base, threshold], down.length, 7, (row, column) => [(column / 6 - .5) * reach * 1.5, down[row][0], column > 0 && column < 6 ? down[row][1] * shafts[column - 1] : 0]);
  }
  const ARC = 60;
  for (const rows of BOW_ROWS) sheet(BOW, null, rows.length, ARC + 1, (row, column) => { const [angle, r, g, b] = rows[row]; return [[r, g, b, 0], column / ARC * Math.PI * 2, THREE.MathUtils.degToRad(angle), 1]; });
  // (x along it, tail to head, and y across)
  sheet(METEOR, [0, 0, 0, 0], 2, 3, (row, column) => [row, column - 1, column === 1 ? row : 0]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('place', new THREE.Float32BufferAttribute(place, 4));
  geometry.setAttribute('shape', new THREE.Float32BufferAttribute(shape, 4));
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(place.length / 4 * 3), 3));
  geometry.setIndex(index);
  return geometry;
}

function veilMesh(uniforms, heavy) {
  const material = new THREE.ShaderMaterial({
    name: 'Sky veils', uniforms,
    vertexShader: /* glsl */`
      attribute vec4 place; attribute vec4 shape;
      uniform vec4 skyCover;      // (see the clouds)
      uniform vec3 streakShift; uniform vec3 cumulusShift;
      uniform vec4 veilStreak;    // the streaks' color, how much of the sky they take
      uniform vec4 veilCurtain;   // the rain's, or the snow's, off in the distance
      uniform vec3 veilFall;      // how far the wind slants it (m along x and z), the rainbow's strength
      uniform vec4 meteorHead; uniform vec3 meteorTail; // where the shooting star is and was, how bright
      varying vec4 vVeil; varying vec3 vDirection;
      ${GLSL_COMMON}
      ${GLSL_CLOUD}
      void none() { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); vVeil = vec4(0.0); vDirection = vec3(0.0, 1.0, 0.0); }
      void main() {
        vec3 rel, color, view;
        float alpha = shape.z, light = 1.0;
        vec2 at = place.xy;
        if (shape.w < 0.5) {
          float shown = clamp((skyCover.y * 1.1 - place.w) / 0.1, 0.0, 1.0) * veilStreak.a;
          if (shown <= 0.0) { none(); return; }
          alpha *= shown * smoothstep(0.0, 1.0, wrapped(at, streakShift, 7000.0));
          rel = vec3(at.x + shape.x, place.z - skyEye.z, -at.y + shape.y);
          // (they hold the last of the sun, and lose it from the dark side of the sky)
          color = mix(cloudShade, veilStreak.rgb, mix(0.2, 1.0, sunReaches(place.z, rel.xz * 1.6)));
          alpha *= 1.0 - 0.8 * skyHazeAt(rel);
        } else if (shape.w < 1.5) {
          float shown = clamp((skyCover.x * 1.1 - place.w) / 0.1 - 0.5, 0.0, 1.0) * veilCurtain.a;
          if (shown <= 0.0) { none(); return; }
          float edge = wrapped(at, cumulusShift, 1700.0);
          vec2 middle = vec2(at.x, -at.y);
          float off = length(middle);
          // (never near enough to drive into)
          alpha *= shown * smoothstep(0.2, 1.0, edge) * smoothstep(1300.0, 2400.0, off);
          middle += vec2(-middle.y, middle.x) / max(off, 1.0) * shape.x + veilFall.xy * (1.0 - shape.y);
          rel = vec3(middle.x, mix(${WATER_LEVEL.toFixed(1)}, place.z, shape.y) - skyEye.z, middle.y);
          color = veilCurtain.rgb;
          alpha *= 1.0 - 0.6 * skyHazeAt(rel);
        } else if (shape.w < 2.5) {
          if (veilFall.z <= 0.0) { none(); return; }
          vec3 axis = -hazeSun, right = normalize(cross(axis, vec3(0.0, 1.0, 0.0))), up = cross(right, axis);
          vec3 way = axis * cos(shape.y) + (right * sin(shape.x) + up * cos(shape.x)) * sin(shape.y);
          // (additive, before the clouds, and none of it at the horizon or under it)
          rel = way * 400.0;
          color = place.rgb; light = veilFall.z * smoothstep(0.01, 0.16, way.y); alpha = 0.0;
        } else {
          if (meteorHead.w <= 0.0) { none(); return; }
          vec3 head = meteorHead.xyz, across = normalize(cross(head, meteorTail));
          vec3 way = normalize(mix(meteorTail, head, shape.x) + across * shape.y * mix(0.0006, 0.0025, shape.x));
          rel = way * 60000.0; color = vec3(0.92, 0.96, 1.0); light = alpha * meteorHead.w; alpha = 0.0;
        }
        vDirection = normalize(rel);
        vVeil = shape.w < 1.5 ? vec4(color * alpha, alpha) : vec4(color * light, 0.0);
        gl_Position = skyPosition(rel, ${SKY_DEPTH.veils}.0, view);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 hazeSun; uniform vec3 moonDirection; uniform vec4 veilThrough; // the light of the sun's glow through them (color), and of the moon's
      varying vec4 vVeil; varying vec3 vDirection;
      ${DITHER}
      void main() {
        // (thin enough for the sun or the moon behind to light them through)
        vec3 d = normalize(vDirection);
        float sun = max(dot(d, hazeSun), 0.0), moon = max(dot(d, moonDirection), 0.0);
        sun *= sun; sun *= sun; sun *= sun; sun *= sun; moon *= moon; moon *= moon; moon *= moon; moon *= moon; moon *= moon; moon *= moon;
        vec3 through = veilThrough.rgb * sun + vec3(0.42, 0.47, 0.56) * (veilThrough.a * moon);
        gl_FragColor = vec4(vVeil.rgb + through * vVeil.a + skyDither() / 255.0 * step(0.004, vVeil.a), vVeil.a);
      }`,
    // (its color comes multiplied by how much of it shows, so a bow only adds)
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, fog: false, toneMapped: false, ...ON_SKY,
  });
  const mesh = new THREE.Mesh(veilGeometry(heavy), material);
  mesh.name = 'sky-veils';
  return mesh;
}

// Stars: over the whole sphere in the sky's own frame (z its pole), which
// turns about the city's POLE with the hour, a band of the galaxy among them,
// and the sixty-odd brightest where they really are: the night turns the
// Plough, Orion and the Pleiades over the island. They set into the haze,
// and twinkle a little (not with reduced motion). One draw, added onto the
// sky behind the clouds, and none by day.
// A star's size is in pixels of a view 720 high and grows with the view, to
// twice that at most: two pixels of a phone's or a headset's screen are a speck.
const STAR_COUNT = 1500, BAND_COUNT = 1000;
// Right ascension (hours), declination (degrees), magnitude, and how warm it is (-1 blue to 1 orange)
const BRIGHT = [
  [6.752, -16.7, -1.4, -.6], [14.26, 19.2, 0, .8], [18.615, 38.8, 0, -.6], [5.278, 46, .1, .4], [5.242, -8.2, .1, -.8], [7.655, 5.2, .4, .1], [5.919, 7.4, .4, 1], [19.846, 8.9, .8, -.2],
  [4.599, 16.5, .9, .9], [13.42, -11.2, 1, -.9], [16.49, -26.4, 1, 1], [7.755, 28, 1.1, .6], [22.96, -29.6, 1.2, -.3], [20.69, 45.3, 1.3, -.3], [10.139, 12, 1.4, -.6], [7.577, 31.9, 1.6, -.2],
  [5.418, 6.3, 1.6, -.9], [5.438, 28.6, 1.7, -.6], [5.604, -1.2, 1.7, -.9], [5.679, -1.9, 1.8, -.9], [5.533, -.3, 2.2, -.8], [5.796, -9.7, 2.1, -.8], [5.588, -5.4, 2.8, -.5],
  [11.062, 61.8, 1.8, .6], [11.031, 56.4, 2.4, -.2], [11.897, 53.7, 2.4, -.2], [12.257, 57, 3.3, -.2], [12.9, 56, 1.8, -.2], [13.399, 54.9, 2.2, -.2], [13.792, 49.3, 1.9, -.8],
  [2.53, 89.3, 2, .3], [14.845, 74.2, 2.1, .8], [15.345, 71.8, 3, -.2], [.675, 56.5, 2.2, .6], [.153, 59.1, 2.3, .1], [.945, 60.7, 2.5, -.8], [1.43, 60.2, 2.7, -.2], [1.907, 63.7, 3.4, -.7],
  [.14, 29.1, 2.1, -.6], [1.162, 35.6, 2.1, .9], [2.065, 42.3, 2.2, .7], [23.063, 28.1, 2.4, .9], [23.079, 15.2, 2.5, -.4], [.22, 15.2, 2.8, -.8], [3.405, 49.9, 1.8, .1], [3.136, 41, 2.1, -.6],
  [2.12, 23.5, 2, .6], [11.818, 14.6, 2.1, -.2], [10.333, 19.8, 2.1, .6], [9.46, -8.7, 2, .9], [6.977, -29, 1.5, -.8], [7.14, -26.4, 1.8, .2], [6.378, -18, 2, -.8], [6.628, 16.4, 1.9, -.2], [5.992, 44.9, 1.9, -.2],
  [17.56, -37.1, 1.6, -.9], [16.005, -22.6, 2.3, -.8], [16.09, -19.8, 2.6, -.8], [16.836, -34.3, 2.3, .6], [18.403, -34.4, 1.9, -.4], [18.921, -26.3, 2.1, -.7], [17.582, 12.6, 2.1, -.2], [15.578, 26.7, 2.2, -.2],
  [20.37, 40.3, 2.2, .2], [20.77, 34, 2.5, .6], [19.75, 45.1, 2.9, -.5], [19.512, 28, 3.1, .5],
  // (the Pleiades, and the Hyades round Aldebaran)
  [3.791, 24.1, 2.9, -.7], [3.819, 24.05, 3.6, -.7], [3.748, 24.1, 3.7, -.7], [3.763, 24.37, 3.9, -.7], [3.772, 23.95, 4, -.7], [3.753, 24.47, 4.3, -.7], [3.82, 24.14, 4.6, -.7], [3.78, 24.55, 4.8, -.7],
  [4.478, 15.9, 3.4, .1], [4.33, 15.6, 3.6, .6], [4.382, 17.5, 3.8, .6], [4.477, 19.2, 3.5, .6],
];
// How far the sky is turned when the city's stars are at 0: Orion rises as the evening's light goes
const STAR_START = THREE.MathUtils.degToRad(64.5);
// The sun's radius high up and at the horizon, how far round it and the moon their light reaches, and the moon's radius (rad)
export const SUN_RADIUS = [.0145, .031];
const SUN_REACH = '0.5', MOON_REACH = '0.16', MOON_RADIUS = '0.0205';
const equatorial = (hours, degrees, out) => { const a = hours / 12 * Math.PI, d = THREE.MathUtils.degToRad(degrees); return out.set(Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)); };
// The galaxy's pole and its heart, in the stars' frame, and the way round it from there
const GALAXY_POLE = equatorial(12.857, 27.1, new THREE.Vector3()), GALAXY_HEART = equatorial(17.76, -29, new THREE.Vector3()), GALAXY_ROUND = new THREE.Vector3().crossVectors(GALAXY_POLE, GALAXY_HEART);
function starfield(uniforms) {
  const random = stream(0x2f6b1d93), count = STAR_COUNT + BAND_COUNT + BRIGHT.length;
  const positions = new Float32Array(count * 3), tints = new Float32Array(count * 3), stars = new Float32Array(count * 4), dir = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const real = BRIGHT[i - STAR_COUNT - BAND_COUNT];
    let bright, size, warm = (random() - .5) * 1.6;
    if (real) {
      equatorial(real[0], real[1], dir);
      const strong = THREE.MathUtils.clamp((4.8 - real[2]) / 5, 0, 1.2);
      bright = .42 + strong * .75; size = 2.4 + strong * 3.4; warm = real[3];
    } else if (i >= STAR_COUNT) {
      // (thicker toward the galaxy's heart)
      const angle = (random() + random() - 1) * Math.PI, spread = (random() + random() + random() - 1.5) * .17;
      dir.copy(GALAXY_HEART).multiplyScalar(Math.cos(angle)).addScaledVector(GALAXY_ROUND, Math.sin(angle)).addScaledVector(GALAXY_POLE, spread).normalize();
      bright = .2 + random() ** 2 * .36; size = 2;
    } else {
      const z = random() * 2 - 1, flat = Math.sqrt(1 - z * z), angle = random() * Math.PI * 2;
      dir.set(Math.cos(angle) * flat, Math.sin(angle) * flat, z);
      const strong = random() ** 5;
      bright = .3 + random() * .28 + strong * .5; size = 2.1 + strong * 1.6;
    }
    positions.set([dir.x, dir.y, dir.z], i * 3);
    tints.set([1 + Math.min(warm, 0) * .3, 1 - Math.abs(warm) * .13, 1 - Math.max(warm, 0) * .42], i * 3);
    stars.set([bright, size, random() * 6.283, 1.2 + random() * 2.6], i * 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('tint', new THREE.BufferAttribute(tints, 3));
  geometry.setAttribute('star', new THREE.BufferAttribute(stars, 4));
  const material = new THREE.ShaderMaterial({
    name: 'Sky stars', uniforms,
    vertexShader: /* glsl */`
      attribute vec3 tint;
      attribute vec4 star;     // brightness, size (px of a view 720 high), twinkle's phase and pace
      uniform mat3 starFrame;  // the way the sky is turned
      uniform vec3 starLight;  // how bright they are out, the clock, how much they twinkle
      uniform vec4 skyLights; uniform vec3 moonDirection;
      uniform float skyPixels; // the view's height in pixels
      varying vec3 vColor;
      void main() {
        vec3 way = starFrame * position;
        // (none in the haze or under it, nor behind the moon, and few in its light)
        float clear = smoothstep(0.03, 0.34, way.y), moon = distance(way, moonDirection);
        clear *= 1.0 - skyLights.y * (step(moon, ${MOON_RADIUS} * 1.15) + 0.75 * exp(-moon * 6.0) * step(${MOON_RADIUS} * 1.15, moon));
        if (clear * starLight.x <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); gl_PointSize = 0.0; vColor = vec3(0.0); return; }
        float time = starLight.y * star.w;
        float twinkle = 1.0 + starLight.z * (1.3 - 0.7 * way.y) * (0.4 * sin(time + star.z) + 0.25 * sin(time * 2.7 + star.z * 1.7));
        vColor = tint * star.x * starLight.x * twinkle * clear;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * way, 1.0);
        gl_Position.z = gl_Position.w * (1.0 - ${SKY_DEPTH.dome}.0 * exp2(-23.0));
        gl_PointSize = star.y * clamp(skyPixels / 720.0, 1.0, 2.0);
      }`,
    // (a tent across its pixels: a small star keeps its light as it turns
    // from one pixel to the next, and does not blink)
    fragmentShader: /* glsl */`
      varying vec3 vColor;
      void main() {
        vec2 q = 1.0 - abs(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor * (q.x * q.y * 1.7), 1.0);
      }`,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'sky-stars';
  return points;
}

// The sky itself: the haze's color at the horizon, deepening overhead, with
// the sun's glow (see hazeSky), and the haze takes the same colors, so what
// fades into it fades into the sky behind. Over the horizon, what is the
// sky's alone (see skyAt). Then the galaxy, the sun, the moon and the
// lightning's flash. The dome draws the sun and the moon a pixel at a time:
// as two points among the stars, half of each vanished the moment its middle
// left the view.
function skyDome(uniforms) {
  const material = new THREE.ShaderMaterial({
    name: 'Sky', uniforms,
    vertexShader: /* glsl */`
      varying vec3 vWorldDirection;
      void main() {
        vWorldDirection = position;
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position.z = gl_Position.w * (1.0 - ${SKY_DEPTH.dome}.0 * exp2(-23.0));
      }`,
    fragmentShader: /* glsl */`
      uniform vec4 skyLights;    // the sun's disc, the moon, the lightning's flash, the stars
      uniform vec4 skyFlash;
      uniform vec3 sunHigh; uniform vec3 sunLow; uniform vec3 sunCorona; // its face's upper and lower edge, the light round it
      uniform vec4 sunShape;     // its radius (rad), how soft its edge is, how wide its light spreads, how much it is flattened
      uniform vec3 moonDirection; uniform vec3 moonWest; uniform vec3 moonShape; // its way along the sky, its terminator (cosine), which side is lit, how much light round it
      uniform vec3 galaxyPole; uniform vec3 galaxyHeart; uniform vec3 galaxyRound;
      varying vec3 vWorldDirection;
      // (the moon's seas as they lie, west to the right: Crisium, Tranquillitatis, Serenitatis, Imbrium, Procellarum, Nubium)
      const vec3 moonSeas[6] = vec3[6](vec3(0.68, 0.30, 55.0), vec3(0.36, 0.10, 14.0), vec3(0.18, 0.40, 22.0), vec3(-0.26, 0.48, 11.0), vec3(-0.56, 0.08, 9.0), vec3(-0.20, -0.36, 16.0));
      ${GLSL_COMMON}
      ${DITHER}
      void main() {
        vec3 d = normalize(vWorldDirection);
        vec3 color = skyAt(d);
        // The band of the galaxy behind the stars: broadest at its heart, in
        // clouds, with a dark lane down it
        if (skyLights.w > 0.01) {
          float off = dot(d, galaxyPole);
          if (abs(off) < 0.42) {
            float x = dot(d, galaxyHeart), y = dot(d, galaxyRound), heart = 0.5 + 0.5 * x;
            heart *= heart;
            float cloud = sin(x * 7.3 + off * 9.0 + 1.0) * sin(y * 8.7 - off * 13.0) + 0.6 * sin(x * 17.0 - off * 19.0) * sin(y * 15.0 + off * 23.0 + 2.0);
            float width = 0.10 + 0.05 * heart, lane = (off - 0.012 - 0.016 * sin(x * 6.0 + y * 9.0)) / (0.022 + 0.012 * heart);
            float band = exp(-off * off / (width * width)) * (0.62 + 0.24 * cloud + 0.5 * heart) * (1.0 - 0.5 * exp(-lane * lane) * smoothstep(-0.6, 0.5, x + 0.4 * cloud));
            color += mix(vec3(0.092, 0.105, 0.160), vec3(0.150, 0.130, 0.140), heart) * (max(band, 0.0) * skyLights.w * (1.0 - 0.45 * skyLights.y) * smoothstep(0.04, 0.4, d.y));
          }
        }
        // The sun: a disc with a soft edge that swells, flattens and reddens
        // from below as it sinks, and sets behind the edge of the sea. The
        // light round it is wider than the haze's own glow and the sky's
        // alone, so none at the horizon.
        if (skyLights.x > 0.0) {
          vec3 off = d - hazeSun;
          float angle = length(off);
          if (angle < ${SUN_REACH}) {
            float window = 1.0 - angle / ${SUN_REACH}, height = off.y * sunShape.w, round = length(vec3(off.x, height, off.z)) / sunShape.x;
            window *= window;
            float light = window * (0.42 * exp(-angle / sunShape.z) + 0.6 * exp(-max(round - 1.0, 0.0) * 0.75)) * smoothstep(0.0, 0.045, d.y + skyDip);
            color += sunCorona * (light * skyLights.x) * (1.0 - color);
            float disc = (1.0 - smoothstep(1.0 - sunShape.y, 1.0 + 0.35 * sunShape.y, round)) * smoothstep(-0.001, 0.006, d.y + skyDip);
            color = mix(color, mix(sunLow, sunHigh, clamp(0.5 + 0.5 * height / sunShape.x, 0.0, 1.0)), disc * skyLights.x);
          }
        }
        // The moon: lit on the side the sun is on, along its own way across
        // the sky, with its seas, a little earthlight on its dark side, and
        // a soft light round it. Warm as it rises.
        if (skyLights.y > 0.0) {
          vec3 off = d - moonDirection;
          float away = dot(off, off);
          if (away < ${MOON_REACH} * ${MOON_REACH}) {
            vec3 up = cross(moonWest, moonDirection);
            vec2 m = vec2(dot(off, moonWest), dot(off, up)) / ${MOON_RADIUS};
            float rim = length(m), disc = 1.0 - smoothstep(0.93, 1.0, rim), across = m.x * moonShape.y;
            float lit = smoothstep(-0.05, 0.07, across - moonShape.x * sqrt(max(1.0 - m.y * m.y, 0.0)));
            float seas = 0.0;
            if (rim < 1.0) for (int i = 0; i < 6; i++) seas += exp2(-dot(m - moonSeas[i].xy, m - moonSeas[i].xy) * moonSeas[i].z);
            seas = 0.17 * smoothstep(0.35, 0.95, seas);
            vec3 tint = mix(vec3(1.0, 0.80, 0.58), vec3(0.96, 0.97, 1.0), smoothstep(0.05, 0.42, moonDirection.y));
            float halo = max(1.0 - sqrt(away) / ${MOON_REACH}, 0.0), close = exp(-max(rim - 1.0, 0.0) * 0.85);
            color += tint * vec3(0.52, 0.60, 0.76) * (skyLights.y * moonShape.z * (0.17 * halo * halo * halo + 0.2 * close) * smoothstep(0.0, 0.05, d.y)) * (1.0 - color);
            color = mix(color, mix(color * 0.6 + vec3(0.035, 0.045, 0.07), tint * (0.97 - seas), lit), disc * skyLights.y * smoothstep(-0.001, 0.02, d.y));
          }
        }
        if (skyLights.z > 0.0) {
          vec3 strike = normalize(skyFlash.xyz + vec3(0.0, 600.0, 0.0));
          color += vec3(0.55, 0.56, 0.7) * skyLights.z * (0.2 + 0.8 * pow(max(dot(d, strike), 0.0), 6.0)) * smoothstep(0.0, 0.04, d.y);
        }
        gl_FragColor = vec4(color + skyDither() / 255.0, 1.0);
      }`,
    depthWrite: false, fog: false, toneMapped: false, side: THREE.BackSide,
  });
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), material);
  mesh.name = 'sky';
  return mesh;
}

const display = new THREE.Color();
const toDisplay = (color, target) => { color.getRGB(display, THREE.SRGBColorSpace); return target.set(display.r, display.g, display.b); };
const between = (from, to, value) => { const t = Math.max(0, Math.min(1, (value - from) / (to - from))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
// Which strike the lightning is on: { index, near (0 to 1), hidden (within
// the clouds) }. The weather names it where it times it (state.strike);
// without that, one every 29 s, as weatherLightning flashes.
const strike = { index: 0, near: .5, hidden: false };
const strikeOf = state => state.strike ?? (strike.index = Math.floor(state.clock / 29), strike);
// The pink of the last sun on the high streaks
const AFTERGLOW = new THREE.Vector3(1, .56, .55);

export class SkyClouds {
  constructor(scene, fog = null, { reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false } = {}) {
    this.fog = fog; this.reducedMotion = reducedMotion;
    // Without the player's haze the sky keeps colors of its own
    const shown = fog?.shown ?? { horizon: new THREE.Vector3(), away: new THREE.Vector3(), zenith: new THREE.Vector3(), glow: new THREE.Vector3() };
    this.shown = shown; this.sun = fog?.sun ?? new THREE.Vector3(0, 1, 0);
    const uniform = value => ({ value }), v3 = (...at) => uniform(new THREE.Vector3(...at)), v4 = (...at) => uniform(new THREE.Vector4(...at));
    this.uniforms = {
      hazeHorizon: uniform(shown.horizon), hazeAway: uniform(shown.away), hazeZenith: uniform(shown.zenith), hazeGlow: uniform(shown.glow), hazeSun: uniform(this.sun),
      skySide: v4(1, 0, .2, 0), skyBelt: v3(), skyEmber: v4(), skySlot: v3(), horizonGlow: v3(), skyIsland: v3(1, 0, 0), skyDip: uniform(0),
      cloudSun: v3(0, 1, 0), skyHaze: v3(3 / 9500, 1 / HAZE_HEIGHT, 1), skyEye: v4(), skyFlash: v4(),
      cloudLit: v3(1, 1, 1), cloudShade: v3(.7, .75, .8), cloudRim: v3(), cloudDusk: v4(0, -9999, 0, 0), cloudSoft: uniform(0), cloudLift: uniform(0),
      skyCover: v4(0, 0, 0, 1), cumulusShift: v3(0, 0, CUMULUS_SPAN), bankShift: v4(0, 0, 1, 0),
      deckGrid: v4(), deckShape: v4(1200, 160, 2, 0), deckLight: v4(1.6, 3600, 0, 1),
      boltPath: uniform(Array.from({ length: BOLT_POINTS + FORK_POINTS }, () => new THREE.Vector3())),
      streakShift: v3(0, 0, STREAK_SPAN), veilStreak: v4(), veilCurtain: v4(), veilFall: v3(), veilThrough: v4(), meteorHead: v4(), meteorTail: v3(0, 1, 0),
      skyLights: v4(), sunHigh: v3(1, 1, 1), sunLow: v3(1, 1, 1), sunCorona: v3(), sunShape: v4(.02, .2, .1, 1),
      moonDirection: v3(130, 220, -130), moonWest: v3(-1, 0, 0), moonShape: v3(-1, 1, 1),
      starFrame: uniform(new THREE.Matrix3()), galaxyPole: v3(0, 1, 0), galaxyHeart: v3(1, 0, 0), galaxyRound: v3(0, 0, 1),
      starLight: v3(), skyPixels: uniform(720), skyOwnDepth: uniform(0),
    };
    this.uniforms.moonDirection.value.normalize();
    const { mesh, heavy, thresholds } = cloudMesh(this.uniforms);
    this.mesh = mesh; this.thresholds = thresholds;
    this.deck = deckMesh(this.uniforms);
    this.dome = skyDome(this.uniforms);
    this.stars = starfield(this.uniforms);
    this.veils = veilMesh(this.uniforms, heavy);
    // (the stars are sized by the height of the view each eye is drawn in)
    const viewport = new THREE.Vector4();
    this.stars.onBeforeRender = renderer => { this.uniforms.skyPixels.value = renderer.getCurrentViewport(viewport).w; };
    // The mask and the reset (see SKY_STENCIL), only while there are clouds
    // to draw between them. Whether the clouds have the depth buffer to
    // themselves is settled as each render comes to the mask, by what it
    // draws into.
    this.passes = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mask = skyPass(this.passes, false); this.reset = skyPass(this.passes, true);
    this.ownDepth = false; this.stencil = null;
    this.mask.onBeforeRender = renderer => {
      const target = renderer.getRenderTarget();
      this.stencil ??= renderer.getContext().getContextAttributes()?.stencil === true;
      this.setOwnDepth(target ? target.stencilBuffer === true : this.stencil);
    };
    // (the clouds nearest first: what they cover of the dome is never shaded)
    [this.mask, this.mesh, this.deck, this.dome, this.stars, this.veils, this.reset].forEach((object, i) => {
      object.renderOrder = SKY_ORDER + i; object.frustumCulled = false;
      object.castShadow = object.receiveShadow = false; object.userData.ambientOcclusion = false;
    });
    this.group = new THREE.Group();
    this.group.name = 'sky-group';
    this.group.add(this.mask, this.mesh, this.deck, this.dome, this.stars, this.veils, this.reset);
    scene.add(this.group);
    this.cover = -1; this.cirrus = 0; this.banks = 0; this.deckCover = 0; this.clock = 0; this.blown = 0; this.visibility = 9500;
    this.eye = new THREE.Vector3(); this.at = { u: 0, s: 0, y: 0 };
    this.shade = 0; this.light = new THREE.Vector3(0, 1, 0);
    this.strike = { index: null, near: .5, hidden: false }; this.struck = null; this.strikeAt = { u: 0, s: 0 };
    this.meteor = null; this.meteorFrom = new THREE.Vector3(); this.meteorWay = new THREE.Vector3();
    this.quantiles = deckQuantiles();
    this.setCover(0);
  }
  setOwnDepth(own) {
    this.ownDepth = own;
    this.uniforms.skyOwnDepth.value = own ? 1 : 0;
    this.mesh.material.stencilWrite = this.deck.material.stencilWrite = this.veils.material.stencilWrite = own;
    // (neither pass draws without a stencil: the reset would clear the city's depth)
    this.passes.drawRange.count = own ? Infinity : -1;
  }
  // A cloud shows once its layer's cover passes its threshold, growing in as
  // it does, and a heavy sky's cumulus are bigger. Only the lobes that can be
  // out are drawn.
  setCover(cover, cirrus = this.cirrus, banks = this.banks) {
    if (cover === this.cover && cirrus === this.cirrus && banks === this.banks) return;
    this.cover = cover; this.cirrus = cirrus; this.banks = banks;
    this.uniforms.skyCover.value.set(cover, cirrus, banks, 1 + Math.max(0, cover - .5) * .8);
    const most = Math.max(cover, banks) * 1.1, thresholds = this.thresholds;
    let low = 0, high = thresholds.length;
    while (low < high) { const middle = (low + high) >> 1; if (thresholds[middle] < most) low = middle + 1; else high = middle; }
    this.mesh.geometry.instanceCount = low;
    this.mesh.visible = low > 0;
  }
  // The sky as the state has it (see cityState), at once
  setWeather(state) {
    this.setCover(state.cover, state.cirrus, state.banks);
    this.clock = state.clock; this.blown = state.blown ?? 0; this.visibility = state.visibility;
    const u = this.uniforms, height = state.sunHeight, { closure, dim } = state;
    toDisplay(state.cloudLit, u.cloudLit.value); toDisplay(state.cloudShade, u.cloudShade.value); toDisplay(state.townGlow, u.horizonGlow.value).multiplyScalar(1 - .4 * closure);
    toDisplay(state.glow, u.cloudRim.value).multiplyScalar(2.5);
    // Without the player's haze, the sky's colors are the weather's own
    if (!this.fog) { for (const [key, color] of [['horizon', state.horizon], ['away', state.away], ['zenith', state.zenith], ['glow', state.glow]]) toDisplay(color, this.shown[key]); this.sun.copy(state.sunDirection); }
    this.setDusk(state, height);
    this.setSun(state, height);
    this.setMoon(state);
    // The deck
    this.deckCover = state.deck;
    u.deckShape.value.set(state.deckHeight, state.deckRelief, this.deckThreshold(state.deck), between(.6, 1, state.rain) * (this.reducedMotion ? .3 : 1));
    this.deck.visible = this.deckCover > .01;
    u.cloudLift.value = .7 * closure * state.night;
    u.cloudSoft.value = Math.max(THREE.MathUtils.clamp(closure * 1.2, 0, 1), 1 - state.oneSided);
    // (a storm's shelf keeps its dark further out, and opens on a clear strip along the horizon)
    const day = between(-6, 8, height), sunlit = between(-1, 12, height);
    u.deckLight.value.set(2.2 * state.oneSided, 3400 + between(.12, .46, dim) * 2200, sunlit * .5 * (1 - between(.05, .3, dim)), 1);
    u.skySlot.value.set(.21, .23, .20).multiplyScalar(between(.2, .46, dim) * mix(.12, 1, day));
    this.setVeils(state, height, sunlit);
    u.skyLights.value.z = state.flash; u.skyLights.value.w = state.stars;
    u.starLight.value.set(state.stars, this.clock, this.reducedMotion ? 0 : .5);
    this.stars.visible = state.stars > .01;
    u.skyFlash.value.w = state.flash;
    const { index, near, hidden } = strikeOf(state);
    this.strike.index = index; this.strike.near = near; this.strike.hidden = hidden;
    u.deckLight.value.w = hidden ? 0 : 1;
    // How much of the sun the cumulus take off the streets: less under a
    // closing deck, none as the shadows grow long
    this.shade = .45 * between(5, 17, height) * (1 - between(.1, .75, closure)) * between(0, .08, state.cover);
    this.light.copy(state.lightDirection);
  }
  // What the sun's height does to the sky and the clouds beyond their colors
  setDusk(state, height) {
    const u = this.uniforms, sun = state.sunDirection, flat = Math.hypot(sun.x, sun.z) || 1, open = 1 - state.closure;
    // The belt rises over the earth's shadow as the sun sinks, from the horizon to about 20 degrees up
    toDisplay(state.band, u.skyBelt.value);
    const belt = Math.max(u.skyBelt.value.x, u.skyBelt.value.y, u.skyBelt.value.z);
    u.skySide.value.set(sun.x / flat, sun.z / flat, Math.sin(THREE.MathUtils.degToRad(THREE.MathUtils.clamp(6.5 - height * 1.7, 4, 24))), Math.min(1, belt * 3.2) * between(1.5, -4, height));
    // The last light, deeper than the horizon's own color and close along it
    const ember = u.skyEmber.value, { x, y, z } = toDisplay(state.horizon, _ember);
    ember.set(Math.min(1, x * 1.16), y * .74, z * .52, .85 * between(4, -2.5, height) * between(-15, -8, height) * open);
    // The light on the clouds: the sun's own, sinking under them, or the moon's
    const light = u.cloudSun.value;
    if (height > DARK) {
      const lean = THREE.MathUtils.degToRad(height - 6 * between(7, -2, height));
      light.set(sun.x / flat * Math.cos(lean), Math.sin(lean), sun.z / flat * Math.cos(lean));
    } else light.copy(state.lightDirection);
    // (the shadow stands over them all where the one light changes hands, and draws off as the moon's comes up: gone at once, the sky changed in a frame)
    u.cloudDusk.value.set(height > DARK ? between(6, 0, height) : 0, height > DARK ? -900 - height * 560 : mix(-900 - DARK * 560, -900, between(DARK, -14, height)), 2.1 + 1.4 * state.closure, state.moonDisc);
    // The high streaks: pinker and brighter than the clouds under them after the sun has set
    const pink = between(4, -3, height) * between(-10, -6.5, height) * open, streak = u.veilStreak.value, lit = u.cloudLit.value;
    streak.set(mix(lit.x, AFTERGLOW.x, pink * .85), mix(lit.y, AFTERGLOW.y, pink * .8), mix(lit.z, AFTERGLOW.z, pink * .7), mix(.62, .85, pink) * mix(1, .5, state.night));
  }
  setSun(state, height) {
    // How far it is into the thick of the air, and whether the sky before it is clear or mist
    const u = this.uniforms, low = between(15, .5, height), mist = Math.min(1, state.mist + state.pale);
    // (it sinks out of sight: only a deck fades it)
    u.skyLights.value.x = (1 - between(.35, .95, state.closure)) * between(-2.4, -1.4, height);
    u.sunHigh.value.set(1, mix(.99, .95, low), mix(.93, .70, low)); u.sunLow.value.set(1, mix(.99, .74, low), mix(.93, .40, low));
    // (in mist a pale disc, and no glare)
    u.sunCorona.value.set(1, mix(.95, .74, low), mix(.82, .42, low)).multiplyScalar(mix(.75, .95, low) * (1 - .55 * mist));
    u.sunShape.value.set(mix(SUN_RADIUS[0], SUN_RADIUS[1], low), mix(.22, .12, low), mix(.05, .13, low), mix(1, 1.12, low));
  }
  setMoon(state) {
    const u = this.uniforms, moon = u.moonDirection.value.copy(state.moonDirection), phase = state.moonPhase ?? .5;
    // Its lit side leads it across the sky while it waxes, toward where the
    // sun went down, and trails it as it wanes, toward where it will rise
    u.moonWest.value.crossVectors(moon, POLE).normalize();
    u.moonShape.value.set(Math.cos(phase * Math.PI * 2), phase <= .5 ? 1 : -1, 1 + state.mist * 1.5 + state.cirrus * .3);
    u.skyLights.value.y = state.moonDisc;
    // The stars' frame: turned about the pole from the meridian, south and up of it, toward the west
    const turn = (state.starTurn ?? 0) + STAR_START, c = Math.cos(turn), s = Math.sin(turn), up = -POLE.z, south = POLE.y;
    u.starFrame.value.set(-s, c, 0, up * c, up * s, POLE.y, south * c, south * s, POLE.z);
    u.galaxyPole.value.copy(GALAXY_POLE).applyMatrix3(u.starFrame.value); u.galaxyHeart.value.copy(GALAXY_HEART).applyMatrix3(u.starFrame.value); u.galaxyRound.value.copy(GALAXY_ROUND).applyMatrix3(u.starFrame.value);
    // A shooting star now and then: where and when from its own number
    const head = u.meteorHead.value, index = Math.floor(state.clock / METEOR_PERIOD);
    head.w = 0;
    if (this.reducedMotion || state.stars < .3) return;
    if (this.meteor !== index) {
      this.meteor = index;
      const random = stream(0x1b873593 ^ Math.imul(index + 1, 0x2c1b3c6d));
      random();
      const angle = random() * Math.PI * 2, rise = .58 + random() * .45, way = random() * Math.PI * 2;
      this.meteorAt = index * METEOR_PERIOD + 20 + random() * METEOR_JITTER;
      this.meteorFrom.set(Math.cos(angle) * Math.cos(rise), Math.sin(rise), Math.sin(angle) * Math.cos(rise));
      this.meteorWay.set(Math.cos(way), -.35 - random() * .5, Math.sin(way)).cross(this.meteorFrom).cross(this.meteorFrom).negate().normalize();
    }
    const t = (state.clock - this.meteorAt) / METEOR_TIME;
    if (t <= 0 || t >= 1) return;
    const far = t * .42, tail = Math.max(0, far - .2 * Math.min(1, t * 3));
    head.set(0, 0, 0, state.stars * between(0, .2, t) * between(1, .55, t));
    _way.copy(this.meteorFrom).multiplyScalar(Math.cos(far)).addScaledVector(this.meteorWay, Math.sin(far)); head.x = _way.x; head.y = _way.y; head.z = _way.z;
    u.meteorTail.value.copy(this.meteorFrom).multiplyScalar(Math.cos(tail)).addScaledVector(this.meteorWay, Math.sin(tail));
  }
  setVeils(state, height, sunlit) {
    const u = this.uniforms, { rain, snow, wetness = 0 } = state, fall = Math.max(Math.min(1, rain * 1.8), snow);
    // Rain falling elsewhere, seen under the clouds from the air and over the sea
    const lit = u.cloudLit.value, dark = u.cloudShade.value, white = snow > rain ? .85 : 0;
    u.veilCurtain.value.set(mix(dark.x * .70, lit.x, white), mix(dark.y * .76, lit.y, white), mix(dark.z * .84, lit.z, white), .72 * fall);
    // A rainbow: rain in the air, or the last of it, and a sun low enough behind to make one
    const wet = Math.max(between(.05, .4, rain), between(.25, .85, wetness) * between(.2, .02, snow));
    u.veilFall.value.set(-Math.min(1, state.wind) * 340, Math.min(1, state.wind) * 150, .36 * wet * u.skyLights.value.x * between(1, 6, height) * between(41, 35, height) * (1 - between(.25, .6, state.closure)));
    // The light behind them
    const near = u.veilThrough.value, glow = u.sunCorona.value, amount = .45 * sunlit * state.oneSided;
    near.set(glow.x * amount, glow.y * amount, glow.z * amount, state.moonDisc * .8);
    this.veils.visible = (state.cirrus > .01 && u.veilStreak.value.w > 0) || fall > 0 || u.veilFall.value.z > .004 || u.meteorHead.value.w > 0;
  }
  // The thickness from which the deck's faces show, so a share `cover` of them do
  deckThreshold(cover) {
    if (cover >= .995) return -1;
    if (cover <= .005) return 2;
    const q = this.quantiles;
    return q[Math.min(q.length - 1, Math.floor((1 - cover) * q.length))];
  }
  // Round the lens about to draw: each layer where its place in the sky is
  // seen from there (map s is measured from the world's current origin).
  // Nothing to draw over an overhead map, but the clouds' shade is on it.
  follow(camera, origin = 0, stereo = false) {
    const uniforms = this.uniforms, blown = this.blown;
    cloudShade.set(this.cover * 1.1, this.shade, DRIFT.cumulus[0] * blown, DRIFT.cumulus[1] * blown, this.light, origin);
    this.group.visible = stereo || Boolean(camera.isPerspectiveCamera);
    if (!this.group.visible) return;
    this.mask.visible = this.reset.visible = this.mesh.visible || this.deck.visible || this.veils.visible;
    const eye = camera.getWorldPosition(this.eye), u = eye.x, s = origin - eye.z;
    this.at.u = u; this.at.s = s; this.at.y = eye.y;
    uniforms.skyEye.value.set(u, s, eye.y, this.clock);
    const out = Math.hypot(u, s);
    // (the sea is drawn as far as the haze reaches, and from the air its edge is under level: the sun sets behind it there)
    uniforms.skyDip.value = THREE.MathUtils.clamp((eye.y - WATER_LEVEL) / (this.fog?.reach || this.visibility), 0, .02);
    uniforms.skyIsland.value.set(-u / Math.max(out, 1), s / Math.max(out, 1), between(600, 1900, out));
    // (the city's haze as it is drawn, thicker than the weather's where the view distance is nearer: see PlayerFog.setHaze)
    uniforms.skyHaze.value.set(this.fog?.range.y || 3 / this.visibility, 1 / HAZE_HEIGHT, Math.exp(-Math.max(0, eye.y) / HAZE_HEIGHT));
    shiftTo(uniforms.cumulusShift.value, DRIFT.cumulus, blown, u, s); shiftTo(uniforms.streakShift.value, DRIFT.streaks, blown, u, s);
    const turn = mod(BANK_TURN * blown, Math.PI * 2);
    uniforms.bankShift.value.set(-u, -s, Math.cos(turn), Math.sin(turn));
    // The deck's lattice drifts with the wind; its grid stays round the eye a
    // whole cell at a time, and only to where a face keeps its diagonal: a
    // face is split by its place in the grid (see deckGeometry), and a step
    // of one cell turned every diagonal in the sky at once
    const du = DRIFT.deck[0] * blown, ds = DRIFT.deck[1] * blown, j = Math.floor((s - ds) / DECK_CELL);
    let i = Math.floor((u - du) / DECK_CELL);
    if ((i + j) & 1) i++;
    uniforms.deckGrid.value.set(i * DECK_CELL + du - u, j * DECK_CELL + ds - s, mod(i, 1024), mod(j, 1024));
    if (uniforms.skyFlash.value.w > 0 || uniforms.skyLights.value.z > 0) this.lightning(u, s, eye.y);
  }
  // Each strike somewhere off the island's edges, near or far, its bolt a
  // jagged line from the deck to the ground with a fork off it
  lightning(u, s, y) {
    const { index, near } = this.strike, path = this.uniforms.boltPath.value;
    if (index !== this.struck) {
      this.struck = index;
      const random = stream(0x7f4a7c15 ^ Math.imul(index, 0x2c1b3c6d));
      random();
      const angle = random() * Math.PI * 2, distance = 2200 + (1 - near) * 2600 * (.6 + random() * .8), top = this.uniforms.deckShape.value.x - WATER_LEVEL;
      this.strikeAt.u = Math.cos(angle) * distance; this.strikeAt.s = Math.sin(angle) * distance;
      let x = 0, z = 0;
      for (let n = 0; n < BOLT_POINTS; n++) {
        path[n].set(x, n / (BOLT_POINTS - 1) * top, z);
        x += (random() - .5) * 150; z += (random() - .5) * 150;
      }
      // (the fork to one side, as the town sees it, from its tip up: a ribbon that ran down would face away)
      const side = random() < .5 ? -1 : 1, from = path[FORK_FROM], across = Math.sin(angle) * side, along = Math.cos(angle) * side;
      x = from.x; z = from.z;
      for (let n = 0; n < FORK_POINTS; n++) {
        path[BOLT_POINTS + FORK_POINTS - 1 - n].set(x, from.y - n * top * .085, z);
        const step = 55 + random() * 75; x += across * step; z += along * step;
      }
    }
    this.uniforms.skyFlash.value.set(this.strikeAt.u - u, WATER_LEVEL - y, -(this.strikeAt.s - s), this.uniforms.skyFlash.value.w);
  }
  // Where a lobe's cloud is from the eye (m: u, s and up), as the shader puts it
  centreOf(index) {
    const lobe = this.mesh.geometry.attributes.cloud, kind = lobe.getW(index), u = this.uniforms;
    if (kind === BANK) {
      const { x, y, z, w } = u.bankShift.value, a = lobe.getX(index), b = lobe.getY(index);
      return { u: x + z * a - w * b, s: y + w * a + z * b, up: lobe.getZ(index) - this.at.y, kind };
    }
    const shift = u.cumulusShift.value, wrap = v => v - shift.z * Math.floor(v / shift.z + .5);
    return { u: wrap(lobe.getX(index) + shift.x), s: wrap(lobe.getY(index) + shift.y), up: lobe.getZ(index) - this.at.y, kind };
  }
  // The draws and triangles the sky takes as it stands (an eye's)
  get cost() {
    const parts = [this.mesh, this.deck, this.dome, this.stars, this.veils, ...(this.ownDepth ? [this.mask, this.reset] : [])].filter(part => this.group.visible && part.visible);
    const faces = part => (part.geometry.index ?? part.geometry.attributes.position).count / 3 * (part === this.mesh ? part.geometry.instanceCount : 1);
    return { draws: parts.length, triangles: parts.filter(part => !part.isPoints).reduce((sum, part) => sum + faces(part), 0), points: this.stars.visible ? this.stars.geometry.attributes.position.count : 0 };
  }
  // Every part of the sky shown, for compiling and first drawing its programs
  // behind the loading screen; returns what puts it back
  reveal() {
    const objects = [this.group, ...this.group.children], shown = objects.map(object => object.visible), count = this.mesh.geometry.instanceCount;
    for (const object of objects) object.visible = true;
    this.mesh.geometry.instanceCount = Math.max(1, count);
    return () => { objects.forEach((object, i) => { object.visible = shown[i]; }); this.mesh.geometry.instanceCount = count; };
  }
}
const _ember = new THREE.Vector3(), _way = new THREE.Vector3();
// Where a patch that wraps every `shift.z` m is from the eye
const shiftTo = (shift, drift, blown, u, s) => shift.set(mod(drift[0] * blown - u, shift.z), mod(drift[1] * blown - s, shift.z), shift.z);

// The deck's thickness at its corners, sorted, to show a given share of it
function deckQuantiles() {
  const values = [];
  for (let i = 0; i < 128; i++) for (let j = 0; j < 128; j++) values.push(deckThickness(i * 7 + 3, j * 5 + 11));
  return Float32Array.from(values.sort((a, b) => a - b));
}
