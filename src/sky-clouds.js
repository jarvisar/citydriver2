import * as THREE from 'three';
import { HAZE_HEIGHT, HAZE_SKY } from './player-fog.js';
import { WATER_LEVEL } from './world/city-route.js';

// The sky: a gradient dome with the sun and the moon, the stars, and clouds in
// four layers (fair-weather cumulus round the camera, a high thin layer, banks
// low on the horizon and an overcast deck). Everything is drawn on the unit
// sphere round the eye, the way it really lies, so a cloud keeps its true size
// and parallax whatever the far plane (500 m to 6 km), and passes overhead as
// the car drives. The sky draws after the city's opaque meshes, at the back
// of the depth range (see skyDepth): only pixels still showing sky are shaded,
// and the clouds still hide one another by distance. Four draws in all.
// Placement, light and motion are in the vertex shaders, as pure functions of
// the weather's clock: the CPU sets a few uniforms a frame.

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
export const SKY_DEPTH = { dome: 2, cirrus: 5, banks: 8, deck: 14, cumulus: 18, reach: 800, fall: 2500, base: 6 };
export const skyDepth = k => 1 - k * 2 ** -23;
// A cumulus (and the lightning) is drawn in front of what is further off, a
// few meters a step nearby. Its flat bases a few steps nearer still: seen
// from below, a base hides whatever is above it.
export const cloudDepth = distance => SKY_DEPTH.cumulus + SKY_DEPTH.reach * Math.exp(-distance / SKY_DEPTH.fall);
const CLOUD_DEPTH = far => `(${SKY_DEPTH.cumulus}.0 + ${SKY_DEPTH.reach}.0 * exp(-(${far}) / ${SKY_DEPTH.fall}.0))`;

const CUMULUS = 0, CIRRUS = 1, BANK = 2;
// Patches of sky that wrap round the camera (m), and the wind's drift in them
// (m/s along u and s). The banks circle the island 12-24 km out instead, too
// slowly to look like anything but a drift.
const CUMULUS_SPAN = 14000, CIRRUS_SPAN = 40000, BANK_TURN = 2.6e-4;
const WIND = { cumulus: [9, 4], cirrus: [17, 6.5], deck: [8, 3.5] };
// The overcast deck: a heightfield of cells, snapped to a lattice that drifts
// with the wind so every corner stays on the same piece of cloud
const DECK_CELLS = 40, DECK_CELL = 450, DECK_FADE = 3200;
// A corner is moved up to half this share of a cell each way. Under half a
// cell in all, no face can be turned over: one turned over is seen from
// behind and left out, a hole in a closed sky.
export const DECK_JITTER = .48;
// Lightning: one strike each 29 s, as weatherLightning flashes
const STRIKE_PERIOD = 29, BOLT_POINTS = 11, BOLT_SLOT = 9;

function stream(seed) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state ^ (state >>> 15), 1 | state) + 0x9e3779b9) >>> 0; return state / 4294967296; };
}

// hazeSky's own sum, but taking a world-space direction: the dome works a
// pixel at a time, and its colors must stay the haze's (see the tests)
export const HAZE_SKY_WORLD = HAZE_SKY.replace('vec3 hazeSky(', 'vec3 hazeSkyWorld(')
  .replace('dot(direction, viewMatrix[1].xyz)', 'direction.y').replace('(viewMatrix * vec4(sun, 0.0)).xyz', 'sun');

const GLSL_COMMON = /* glsl */`
  uniform vec3 hazeHorizon; uniform vec3 hazeZenith; uniform vec3 hazeGlow; uniform vec3 hazeSun;
  uniform vec3 skyHaze;      // density per m, falloff per m up, thinning at the eye's height
  uniform vec4 skyEye;       // u, s, height of the eye (m), the clock (s)
  uniform vec4 skyFlash;     // the strike from the eye (m), flash
  uniform vec3 cloudLit; uniform vec3 cloudShade; uniform vec3 cloudRim;
  uniform float skyOwnDepth; // 1: the depth buffer is the sky's own where it shows (see SKY_STENCIL)
  varying vec3 vColor;
  ${HAZE_SKY_WORLD}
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
    return vec3(0.8, 0.8, 1.0) * skyFlash.w * (0.16 + 0.9 * exp(-distance(rel.xz, skyFlash.xz) / 1500.0));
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
  // tallest, most with a heap on top a little off the middle
  for (let i = 0; i < 58; i++) {
    const width = 380 + random() ** 1.4 * 1100, depth = width * (.45 + random() * .35), count = 3 + Math.floor(random() * 3), parts = [];
    if (random() < .65) {
      const radius = width * (.17 + random() * .08);
      parts.push({ along: (random() - .5) * width * .3, out: (random() - .5) * depth * .2, up: width * (.08 + random() * .06), radius, across: radius * (.85 + random() * .3), height: radius * (.85 + random() * .3), turn: random() * 7 });
    }
    for (let k = 0; k < count; k++) {
      const t = k / (count - 1) - .5, middle = 1 - Math.abs(t * 2), radius = width * (.2 + middle * .14 + random() * .07);
      parts.push({ along: t * width * .72 + (random() - .5) * width * .1, out: (random() - .5) * depth * .55, up: 0, radius, across: radius * (.8 + random() * .4), height: radius * (.62 + middle * .38 + random() * .2), turn: random() * 7 });
    }
    cloud(CUMULUS, random() * CUMULUS_SPAN, random() * CUMULUS_SPAN, 720 + random() * 120, random() * Math.PI, parts);
  }
  // High, thin streaks, all leaning one way
  for (let i = 0; i < 22; i++) {
    const count = 1 + Math.floor(random() * 3), lean = .5 + (random() - .5) * .7, parts = [];
    for (let k = 0; k < count; k++) {
      const radius = 700 + random() * 1600;
      parts.push({ along: (k - (count - 1) / 2) * radius * .9 + (random() - .5) * 400, out: (random() - .5) * 600, up: random() * 60, radius, across: 110 + random() * 220, height: 14 + random() * 22, turn: (random() - .5) * .25 });
    }
    cloud(CIRRUS, random() * CIRRUS_SPAN, random() * CIRRUS_SPAN, 3300 + random() * 1000, lean, parts);
  }
  // Banks on the horizon: broad and low, their long sides to the island.
  // x is their angle round the island and s their distance from it.
  for (let i = 0; i < 22; i++) {
    const width = 2400 + random() * 3200, depth = width * (.3 + random() * .25), count = 3 + Math.floor(random() * 3), parts = [];
    for (let k = 0; k < count; k++) {
      const t = k / (count - 1) - .5, middle = 1 - Math.abs(t * 2), radius = width * (.2 + middle * .12 + random() * .06);
      parts.push({ along: t * width * .75 + (random() - .5) * width * .08, out: (random() - .5) * depth * .5, up: 0, radius, across: radius * (.6 + random() * .3), height: radius * (.42 + middle * .3 + random() * .15), turn: random() * 7 });
    }
    if (random() < .7) {
      const radius = width * (.13 + random() * .06);
      parts.push({ along: (random() - .5) * width * .35, out: 0, up: width * (.06 + random() * .04), radius, across: radius * .8, height: radius * (.8 + random() * .3), turn: random() * 7 });
    }
    cloud(BANK, (i + random() * .8) / 22 * Math.PI * 2, 12000 + random() * 11000, 480 + random() * 260, (random() - .5) * .5, parts);
  }
  // (in the order they come out, so the clouds a sky shows are the first ones drawn)
  return lobes.sort((a, b) => a.threshold - b.threshold);
}

function cloudMesh(uniforms) {
  const { positions, normals } = lobeGeometry(), lobes = layout(), geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  const cloud = new Float32Array(lobes.length * 4), lobe = new Float32Array(lobes.length * 4), extent = new Float32Array(lobes.length * 4), spin = new Float32Array(lobes.length * 2);
  lobes.forEach((p, i) => {
    // (a bank's place and heading as at the ring's first turn, its long side to the island)
    const bank = p.kind === BANK, heading = bank ? p.heading + Math.PI / 2 - p.x : p.heading, c = Math.cos(heading), s = Math.sin(heading);
    cloud.set(bank ? [p.s * Math.cos(p.x), p.s * Math.sin(p.x), p.altitude, p.kind] : [p.x, p.s, p.altitude, p.kind], i * 4);
    lobe.set([c * p.along - s * p.out, s * p.along + c * p.out, p.up, p.threshold], i * 4);
    extent.set([p.radius, p.across, p.height, p.cloudHeight], i * 4);
    spin.set([Math.cos(p.turn + heading), Math.sin(p.turn + heading)], i * 2);
  });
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
      uniform vec3 cumulusShift; uniform vec3 cirrusShift;
      uniform vec4 bankShift;  // the island's middle from the eye (m), the banks' ring's turn (cos, sin)
      uniform float cloudSoft; // how far an overcast deck evens out the sun's light
      ${GLSL_COMMON}
      vec2 turned(vec2 v, vec2 by) { return vec2(by.x * v.x - by.y * v.y, by.y * v.x + by.x * v.y); }
      // Where in a patch wrapping round the eye, and how far from its edge (0 to 1)
      float wrapped(inout vec2 at, vec3 shift, float fade) {
        at += shift.xy;
        at -= shift.z * floor(at / shift.z + 0.5);
        return clamp((shift.z * 0.5 - max(abs(at.x), abs(at.y))) / fade, 0.0, 1.0);
      }
      void main() {
        vec2 at = cloud.xy, shape = turned(position.xz * extent.xy, spin), offset = lobe.xy, planNormal = turned(normal.xz / extent.xy, spin);
        float edge = 1.0, grown, share = 1.0, k;
        if (cloud.w < 0.5) {
          edge = wrapped(at, cumulusShift, 1800.0);
          grown = clamp((skyCover.x * 1.1 - lobe.w) / 0.1, 0.0, 1.0) * skyCover.w;
        } else if (cloud.w < 1.5) {
          edge = wrapped(at, cirrusShift, 7000.0);
          grown = clamp((skyCover.y * 1.1 - lobe.w) / 0.1, 0.0, 1.0);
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
        k = cloud.w < 0.5 ? ${CLOUD_DEPTH('far')} + ${SKY_DEPTH.base}.0 * step(0.5, base) : cloud.w < 1.5 ? ${SKY_DEPTH.cirrus}.0 : ${SKY_DEPTH.banks}.0 + 3.0 * clamp((26000.0 - far) / 15000.0, 0.0, 1.0);
        gl_Position = skyPosition(rel, k, view);
        // Lit from the sun's side and brighter higher up, the base in shade
        // (its sunward facets a little lighter), and the edges glowing when
        // the sun is behind. Under an overcast deck the light is even.
        float high = clamp(rise / max(extent.w, 1.0), 0.0, 1.0);
        float lit = mix(clamp((dot(n, hazeSun) + 0.4) / 1.4, 0.0, 1.0) * (0.55 + 0.45 * high), 0.16 + 0.24 * high, cloudSoft);
        vec3 color = mix(cloudShade, cloudLit, lit);
        color = mix(color, cloudShade * (0.9 + 0.9 * dot(n.xz, normalize(hazeSun.xz + 1e-5))), base);
        float behind = max(dot(dir, hazeSun), 0.0), facing = 1.0 - abs(dot(n, dir));
        behind *= behind; behind *= behind;
        color += cloudRim * behind * sqrt(behind) * facing * facing * 2.2;
        color += skyLightning(rel);
        vec3 sky = hazeSkyWorld(dir, hazeHorizon, hazeZenith, hazeGlow, hazeSun);
        // (the high streaks are thin: much of the sky shows through)
        if (cloud.w > 0.5 && cloud.w < 1.5) color = mix(sky, mix(cloudShade, cloudLit, 0.8) + cloudRim * behind, 0.32);
        vColor = mix(color, sky, max(skyHazeAt(rel) * share, 1.0 - edge));
      }`,
    fragmentShader: FLAT_FRAGMENT,
    fog: false, toneMapped: false, ...ON_SKY,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'sky-clouds';
  return { mesh, thresholds: lobes.map(lobe => lobe.threshold) };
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
// part of it thick enough to show (see the shader). Then the lightning bolt, a
// ribbon turned to face the eye.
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
  for (let point = 0; point < BOLT_POINTS - 1; point++) {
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
      uniform vec3 boltPath[${BOLT_POINTS}];
      ${GLSL_COMMON}
      ${DECK_GLSL}
      // A corner from the eye (m), and how thick the cloud is there (0 to 1)
      vec4 deckCorner(vec2 c) {
        vec2 w = mod(c + deckGrid.zw, 1024.0);
        float thick = 0.62 * latticeNoise(w, 4.0) + 0.38 * latticeNoise(w, 16.0), fine = hash12(w);
        vec2 jitter = vec2(hash12(w + 17.0), hash12(w + 41.0)) - 0.5;
        float bulge = 0.7 * thick + 0.3 * fine + deckShape.w * 0.3 * sin(skyEye.w * 0.35 + fine * 6.2832);
        vec2 at = deckGrid.xy + (c + jitter * ${DECK_JITTER}) * ${DECK_CELL}.0;
        return vec4(at.x, deckShape.x - deckShape.y * bulge - skyEye.z, -at.y, thick);
      }
      void main() {
        vec3 rel, color, view;
        float k = ${SKY_DEPTH.deck}.0, share = 1.0, edge = 0.0;
        if (corner.z > ${BOLT_SLOT - .5}) {
          // (only while it flashes: until the first strike it has no path,
          // and a ribbon worked out round nowhere is not a number)
          if (skyFlash.w < 0.03) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); vColor = vec3(0.0); return; }
          rel = skyFlash.xyz + boltPath[int(corners.x + 0.5)];
          // (as wide as a few pixels from a few km)
          vec2 across = vec2(-rel.z, rel.x);
          rel.xz += across / max(length(across), 1.0) * corners.y * (9.0 - corners.x * 0.4);
          color = vec3(0.93, 0.92, 1.0);
          k = ${CLOUD_DEPTH('length(rel)')};
          share = 0.35;
        } else {
          vec4 v[3];
          v[0] = deckCorner(corners.xy); v[1] = deckCorner(corners.zw); v[2] = deckCorner(corner.xy);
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
          // The underside: lighter where it leans toward the sun or is thin,
          // darker where it hangs low, and lighter still round a hole
          float thick = (v[0].w + v[1].w + v[2].w) / 3.0;
          vec2 toward = hazeSun.xz / max(length(hazeSun.xz), 0.001);
          float light = clamp(0.42 + 1.3 * dot(n.xz, toward) + 0.7 * (0.5 - thick), 0.0, 1.0);
          color = mix(cloudShade * 0.86, cloudLit * 0.92, light * 0.75);
          float rim = 0.0;
          for (int i = 0; i < 3; i++) rim += step(distance(rel, v[i].xyz), 1.0) * (v[i].w - deckShape.z);
          if (deckShape.z > -0.5) color = mix(color, cloudLit, 0.35 * (1.0 - smoothstep(0.0, 0.08, count < 3 ? 1.0 : rim)));
          color += skyLightning(rel) * 1.3;
          // Lighter toward the horizon all the way out, as an overcast sky
          // is: the haze is thin up there, and fading only at the rim left a
          // dark sheet ending in an edge a few degrees over the horizon
          edge = max(1.0 - exp(-length(rel.xz) / ${DECK_FADE}.0), smoothstep(0.6, 0.97, max(abs(rel.x), abs(rel.z)) / ${DECK_CELL * DECK_CELLS / 2}.0));
        }
        gl_Position = skyPosition(rel, k, view);
        vec3 sky = hazeSkyWorld(normalize(rel), hazeHorizon, hazeZenith, hazeGlow, hazeSun);
        vColor = mix(color, sky, max(skyHazeAt(rel) * share, edge));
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

// Stars: fixed points on the sky above 6 degrees, a faint band of the galaxy
// across it, twinkling a little (not with reduced motion), dimmer in the haze
// low down. One draw, added onto the sky behind the clouds, and none by day.
// A star's size is in pixels of a view 720 high and grows with the view, to
// twice that at most: two pixels of a phone's or a headset's screen are a speck.
const STAR_COUNT = 900, BAND_COUNT = 700;
// The sun's corona and the moon's halo reach this far from their middles
// (rad). The dome draws both (see skyDome), in the pixels within that reach.
// They were two points among the stars, sprites a hundred pixels and more
// across, and a point is thrown out whole the moment its middle leaves the
// view: half the sun vanished at the edge of the screen.
const SUN_REACH = '0.07', MOON_REACH = '0.06', MOON_RADIUS = '0.017';
const GALAXY = (() => {
  const axis = new THREE.Vector3(.36, .52, .78).normalize(), across = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(0, 1, 0)).normalize();
  return { axis: axis.toArray().map(v => v.toFixed(4)), across: across.toArray().map(v => v.toFixed(4)) };
})();
function starfield(uniforms) {
  const random = stream(0x2f6b1d93), low = Math.sin(THREE.MathUtils.degToRad(6)), count = STAR_COUNT + BAND_COUNT;
  const positions = new Float32Array(count * 3), tints = new Float32Array(count * 3), stars = new Float32Array(count * 4);
  const axis = new THREE.Vector3(...GALAXY.axis), across = new THREE.Vector3(...GALAXY.across), along = new THREE.Vector3().crossVectors(axis, across);
  const dir = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const band = i >= STAR_COUNT;
    do {
      if (band) {
        const angle = random() * Math.PI * 2, spread = (random() + random() + random() - 1.5) * .16;
        dir.copy(across).multiplyScalar(Math.cos(angle)).addScaledVector(along, Math.sin(angle)).addScaledVector(axis, spread).normalize();
      } else {
        const y = low + random() * (1 - low), flat = Math.sqrt(1 - y * y), angle = random() * Math.PI * 2;
        dir.set(Math.cos(angle) * flat, y, Math.sin(angle) * flat);
      }
    } while (dir.y < low);
    positions.set([dir.x, dir.y, dir.z], i * 3);
    // (mostly faint, a few bright; a little blue or warm)
    const tint = random() - .5, bright = band ? .12 + random() * .22 : .22 + random() ** 4 * .9;
    tints.set([1 + tint * .18, 1, 1 - tint * .18], i * 3);
    stars.set([bright, band ? 2 : 2 + random() ** 3 * 2.2, random() * 6.283, 1.2 + random() * 2.6], i * 4);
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
      uniform vec3 starLight;  // how bright they are out, the clock, how much they twinkle
      uniform float skyPixels; // the view's height in pixels
      varying vec3 vColor;
      void main() {
        float time = starLight.y * star.w;
        float twinkle = 1.0 + starLight.z * (0.4 * sin(time + star.z) + 0.25 * sin(time * 2.7 + star.z * 1.7));
        vColor = tint * star.x * starLight.x * twinkle * smoothstep(0.1, 0.4, position.y);
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position.z = gl_Position.w * (1.0 - ${SKY_DEPTH.dome}.0 * exp2(-23.0));
        gl_PointSize = starLight.x > 0.0 ? star.y * clamp(skyPixels / 720.0, 1.0, 2.0) : 0.0;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vColor;
      void main() {
        vec2 q = (gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor * (1.0 - smoothstep(0.25, 1.0, length(q))), 1.0);
      }`,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'sky-stars';
  return points;
}

// The sky itself: the haze's color at the horizon, deepening overhead, with
// the sun's glow (see hazeSky), and the haze takes the same colors, so what
// fades into it fades into the sky behind. Then the sun's disc, the moon, a
// glow over the city at night and the lightning's flash, which are the sky's
// alone (the haze on the buildings has none of them).
function skyDome(uniforms) {
  const material = new THREE.ShaderMaterial({
    name: 'Sky', uniforms,
    vertexShader: /* glsl */`
      uniform vec4 skyEye;
      varying vec3 vWorldDirection; varying float vOverIsland;
      void main() {
        vWorldDirection = position;
        // (the city's own light at night is low over the island more than out to sea)
        vec2 island = vec2(-skyEye.x, skyEye.y);
        vOverIsland = mix(1.0, 0.3 + 0.7 * max(dot(normalize(position.xz + 1e-6), island / max(length(island), 1.0)), 0.0), smoothstep(600.0, 1800.0, length(island)));
        gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position.z = gl_Position.w * (1.0 - ${SKY_DEPTH.dome}.0 * exp2(-23.0));
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 hazeHorizon; uniform vec3 hazeZenith; uniform vec3 hazeGlow; uniform vec3 hazeSun;
      uniform vec4 skyLights;    // the sun's disc, the moon, the lightning's flash, the stars
      uniform vec3 horizonGlow; uniform vec4 skyFlash;
      uniform vec3 moonDirection; uniform vec3 sunDisc;
      varying vec3 vWorldDirection; varying float vOverIsland;
      ${HAZE_SKY_WORLD}
      ${DITHER}
      void main() {
        vec3 d = normalize(vWorldDirection);
        vec3 color = hazeSkyWorld(d, hazeHorizon, hazeZenith, hazeGlow, hazeSun);
        // At night the city's glow low down, and a faint band of the galaxy behind the stars
        if (skyLights.w + horizonGlow.r > 0.0) {
          color += horizonGlow * vOverIsland * exp(-max(d.y, 0.0) * 14.0);
          float off = dot(d, vec3(${GALAXY.axis.join(', ')})) / 0.13;
          color += vec3(0.03, 0.035, 0.05) * skyLights.w * exp(-off * off) * (0.75 + 0.25 * dot(d, vec3(${GALAXY.across.join(', ')}))) * smoothstep(0.0, 0.3, d.y);
        }
        // The sun's disc and its corona (its wider glow is the haze's)
        if (skyLights.x > 0.0) {
          float angle = length(d - hazeSun);
          if (angle < ${SUN_REACH}) {
            vec3 tint = sunDisc * skyLights.x;
            float corona = 1.0 - angle / ${SUN_REACH};
            color += mix(tint, vec3(skyLights.x), 0.6) * (1.0 - smoothstep(0.0115, 0.0135, angle)) + tint * (exp(-angle / 0.012) * 0.35 + corona * corona * corona * 0.12);
          }
        }
        // A waxing gibbous moon, 1 across its face at its rim, its seas, its
        // dark side a little over the sky, and a faint halo. Upright in the
        // world, however the head is tilted.
        if (skyLights.y > 0.0) {
          vec3 off = d - moonDirection;
          if (dot(off, off) < ${MOON_REACH} * ${MOON_REACH}) {
            vec3 right = normalize(cross(moonDirection, vec3(0.0, 1.0, 0.0))), up = cross(right, moonDirection);
            vec2 m = vec2(dot(off, right), dot(off, up)) / ${MOON_RADIUS};
            float rim = length(m), disc = 1.0 - smoothstep(0.9, 1.0, rim);
            float lit = smoothstep(-0.05, 0.05, m.x + 0.55 * sqrt(max(1.0 - m.y * m.y, 0.0)));
            float seas = 0.1 * (1.0 - smoothstep(0.15, 0.42, length(m - vec2(0.25, 0.3)))) + 0.08 * (1.0 - smoothstep(0.1, 0.36, length(m - vec2(-0.05, -0.3)))) + 0.07 * (1.0 - smoothstep(0.05, 0.26, length(m - vec2(0.5, -0.12))));
            float halo = max(1.0 - rim * ${MOON_RADIUS} / ${MOON_REACH}, 0.0);
            color += skyLights.y * (disc * mix(vec3(0.02, 0.025, 0.035), vec3(0.9, 0.92, 0.95) * (1.0 - seas), lit) + vec3(0.5, 0.58, 0.72) * 0.16 * halo * halo * halo);
          }
        }
        if (skyLights.z > 0.0) {
          vec3 strike = normalize(skyFlash.xyz + vec3(0.0, 600.0, 0.0));
          color += vec3(0.55, 0.56, 0.7) * skyLights.z * (0.2 + 0.8 * pow(max(dot(d, strike), 0.0), 6.0));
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

export class SkyClouds {
  constructor(scene, fog = null, { reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false } = {}) {
    this.fog = fog; this.reducedMotion = reducedMotion;
    // Without the player's haze the sky keeps colors of its own
    const shown = fog?.shown ?? { horizon: new THREE.Vector3(), zenith: new THREE.Vector3(), glow: new THREE.Vector3() };
    this.shown = shown; this.sun = fog?.sun ?? new THREE.Vector3(0, 1, 0);
    const uniform = value => ({ value });
    this.uniforms = {
      hazeHorizon: uniform(shown.horizon), hazeZenith: uniform(shown.zenith), hazeGlow: uniform(shown.glow), hazeSun: uniform(this.sun),
      skyHaze: uniform(new THREE.Vector3(3 / 9500, 1 / HAZE_HEIGHT, 1)), skyEye: uniform(new THREE.Vector4()), skyFlash: uniform(new THREE.Vector4()),
      cloudLit: uniform(new THREE.Vector3(1, 1, 1)), cloudShade: uniform(new THREE.Vector3(.7, .75, .8)), cloudRim: uniform(new THREE.Vector3()),
      skyCover: uniform(new THREE.Vector4(0, 0, 0, 1)), cumulusShift: uniform(new THREE.Vector3(0, 0, CUMULUS_SPAN)), cirrusShift: uniform(new THREE.Vector3(0, 0, CIRRUS_SPAN)), bankShift: uniform(new THREE.Vector4(0, 0, 1, 0)),
      deckGrid: uniform(new THREE.Vector4()), deckShape: uniform(new THREE.Vector4(1200, 160, 2, 0)),
      boltPath: uniform(Array.from({ length: BOLT_POINTS }, () => new THREE.Vector3())),
      skyLights: uniform(new THREE.Vector4()), sunDisc: uniform(new THREE.Vector3(1, 1, 1)), moonDirection: uniform(new THREE.Vector3(130, 220, -130).normalize()), horizonGlow: uniform(new THREE.Vector3()),
      starLight: uniform(new THREE.Vector3()), cloudSoft: uniform(0), skyPixels: uniform(720), skyOwnDepth: uniform(0),
    };
    const { mesh, thresholds } = cloudMesh(this.uniforms);
    this.mesh = mesh; this.thresholds = thresholds;
    this.deck = deckMesh(this.uniforms);
    this.dome = skyDome(this.uniforms);
    this.stars = starfield(this.uniforms);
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
    [this.mask, this.mesh, this.deck, this.dome, this.stars, this.reset].forEach((object, i) => {
      object.renderOrder = SKY_ORDER + i; object.frustumCulled = false;
      object.castShadow = object.receiveShadow = false; object.userData.ambientOcclusion = false;
    });
    this.group = new THREE.Group();
    this.group.name = 'sky-group';
    this.group.add(this.mask, this.mesh, this.deck, this.dome, this.stars, this.reset);
    scene.add(this.group);
    // The weather's numbers, eased by setWeather
    this.cover = -1; this.cirrus = 0; this.banks = 0; this.deckCover = 0; this.clock = 0; this.visibility = 9500;
    this.colors = { lit: new THREE.Color('#ffffff'), shade: new THREE.Color('#a9b9cc'), rim: new THREE.Color(0), disc: new THREE.Color('#fff0d5'), glow: new THREE.Color(0) };
    this.eye = new THREE.Vector3(); this.at = { u: 0, s: 0, y: 0 };
    this.strike = -1;
    this.quantiles = deckQuantiles();
    this.setCover(0);
  }
  setOwnDepth(own) {
    this.ownDepth = own;
    this.uniforms.skyOwnDepth.value = own ? 1 : 0;
    this.mesh.material.stencilWrite = this.deck.material.stencilWrite = own;
    // (neither pass draws without a stencil: the reset would clear the city's depth)
    this.passes.drawRange.count = own ? Infinity : -1;
  }
  // A cloud shows once its layer's cover passes its threshold, growing in as
  // it does, and a heavy sky's cumulus are bigger. Only the lobes that can be
  // out are drawn.
  setCover(cover, cirrus = this.cirrus, banks = this.banks) {
    // (every step is kept, however small: setWeather eases from what is kept,
    // and a step turned away as too small was turned away again every frame
    // after, so the cover stopped short of the weather's by more the faster
    // the display)
    if (cover === this.cover && cirrus === this.cirrus && banks === this.banks) return;
    this.cover = cover; this.cirrus = cirrus; this.banks = banks;
    this.uniforms.skyCover.value.set(cover, cirrus, banks, 1 + Math.max(0, cover - .5) * 1.1);
    const most = Math.max(cover, cirrus, banks) * 1.1, thresholds = this.thresholds;
    let low = 0, high = thresholds.length;
    while (low < high) { const middle = (low + high) >> 1; if (thresholds[middle] < most) low = middle + 1; else high = middle; }
    this.mesh.geometry.instanceCount = low;
    this.mesh.visible = low > 0;
  }
  setWeather(state, background, blend = 1, dt = 0) {
    const first = this.cover < 0, k = first || blend >= 1 ? 1 : blend, ease = (from, to) => from + ((to ?? 0) - from) * k;
    this.setCover(first ? state.cloudCover : ease(this.cover, state.cloudCover), ease(this.cirrus, state.cirrus), ease(this.banks, state.banks));
    this.clock = Number.isFinite(state.clock) ? state.clock : this.clock + Math.max(0, dt);
    this.visibility *= ((state.visibility ?? this.visibility) / this.visibility) ** k;
    const u = this.uniforms, colors = this.colors;
    colors.lit.lerp(state.cloudColor, k); colors.shade.lerp(state.cloudShade ?? state.cloudColor, k);
    colors.rim.lerp(state.sunGlow ?? display.setRGB(0, 0, 0), k); colors.disc.lerp(state.sunColor, k); colors.glow.lerp(state.horizonGlow ?? display.setRGB(0, 0, 0), k);
    toDisplay(colors.lit, u.cloudLit.value); toDisplay(colors.shade, u.cloudShade.value); toDisplay(colors.disc, u.sunDisc.value); toDisplay(colors.glow, u.horizonGlow.value);
    toDisplay(colors.rim, u.cloudRim.value).multiplyScalar(2.5);
    // Without the player's haze, the sky's colors are the weather's own
    if (!this.fog) { toDisplay(background, this.shown.horizon); toDisplay(state.zenith ?? background, this.shown.zenith); this.sun.set(state.sunX, state.sunY, state.sunZ).normalize(); }
    this.deckCover = ease(this.deckCover, state.deck);
    const deck = u.deckShape.value;
    deck.set(ease(deck.x, state.deckHeight ?? deck.x), ease(deck.y, state.deckRelief ?? deck.y), this.deckThreshold(this.deckCover), THREE.MathUtils.smoothstep(state.rain ?? 0, .6, 1) * (this.reducedMotion ? .3 : 1));
    this.deck.visible = this.deckCover > .01;
    u.cloudSoft.value = THREE.MathUtils.clamp(this.deckCover * 1.2, 0, 1);
    const lights = u.skyLights.value;
    const stars = ease(u.starLight.value.x, state.stars);
    lights.set(ease(lights.x, state.sunDisc), ease(lights.y, state.moon), state.flash ?? 0, stars);
    u.starLight.value.set(stars, this.clock, this.reducedMotion ? 0 : .5);
    this.stars.visible = stars > .01;
    u.skyFlash.value.w = state.flash ?? 0;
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
  // Nothing to draw over an overhead map.
  follow(camera, origin = 0, stereo = false) {
    this.group.visible = stereo || Boolean(camera.isPerspectiveCamera);
    if (!this.group.visible) return;
    this.mask.visible = this.reset.visible = this.mesh.visible || this.deck.visible;
    const eye = camera.getWorldPosition(this.eye), u = eye.x, s = origin - eye.z, t = this.clock, uniforms = this.uniforms;
    this.at.u = u; this.at.s = s; this.at.y = eye.y;
    uniforms.skyEye.value.set(u, s, eye.y, t);
    // (the city's haze as it is drawn, thicker than the weather's where the view distance is nearer: see PlayerFog.setHaze)
    uniforms.skyHaze.value.set(this.fog?.range.y || 3 / this.visibility, 1 / HAZE_HEIGHT, Math.exp(-Math.max(0, eye.y) / HAZE_HEIGHT));
    uniforms.cumulusShift.value.set(mod(WIND.cumulus[0] * t - u, CUMULUS_SPAN), mod(WIND.cumulus[1] * t - s, CUMULUS_SPAN), CUMULUS_SPAN);
    uniforms.cirrusShift.value.set(mod(WIND.cirrus[0] * t - u, CIRRUS_SPAN), mod(WIND.cirrus[1] * t - s, CIRRUS_SPAN), CIRRUS_SPAN);
    const turn = mod(BANK_TURN * t, Math.PI * 2);
    uniforms.bankShift.value.set(-u, -s, Math.cos(turn), Math.sin(turn));
    // The deck's lattice drifts with the wind; its grid stays round the eye a
    // whole cell at a time, and only to where a face keeps its diagonal: a
    // face is split by its place in the grid (see deckGeometry), and a step
    // of one cell turned every diagonal in the sky at once
    const du = WIND.deck[0] * t, ds = WIND.deck[1] * t, j = Math.floor((s - ds) / DECK_CELL);
    let i = Math.floor((u - du) / DECK_CELL);
    if ((i + j) & 1) i++;
    uniforms.deckGrid.value.set(i * DECK_CELL + du - u, j * DECK_CELL + ds - s, mod(i, 1024), mod(j, 1024));
    if (uniforms.skyFlash.value.w > 0 || uniforms.skyLights.value.z > 0) this.lightning(u, s, eye.y);
  }
  // Each strike somewhere off the island's edges, its bolt a jagged line from
  // the deck to the ground (see weatherLightning for when)
  lightning(u, s, y) {
    const index = Math.floor(this.clock / STRIKE_PERIOD), path = this.uniforms.boltPath.value;
    if (index !== this.strike) {
      this.strike = index;
      const random = stream(0x7f4a7c15 ^ Math.imul(index, 0x2c1b3c6d));
      random();
      const angle = random() * Math.PI * 2, distance = 2200 + random() * 2200, top = this.uniforms.deckShape.value.x - WATER_LEVEL;
      this.strikeAt = { u: Math.cos(angle) * distance, s: Math.sin(angle) * distance };
      let x = 0, z = 0;
      for (let n = 0; n < BOLT_POINTS; n++) {
        path[n].set(x, n / (BOLT_POINTS - 1) * top, z);
        x += (random() - .5) * 150; z += (random() - .5) * 150;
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
    const shift = kind === CUMULUS ? u.cumulusShift.value : u.cirrusShift.value, wrap = v => v - shift.z * Math.floor(v / shift.z + .5);
    return { u: wrap(lobe.getX(index) + shift.x), s: wrap(lobe.getY(index) + shift.y), up: lobe.getZ(index) - this.at.y, kind };
  }
  // The draws and triangles the sky takes as it stands (an eye's)
  get cost() {
    const parts = [this.mesh, this.deck, this.dome, this.stars, ...(this.ownDepth ? [this.mask, this.reset] : [])].filter(part => this.group.visible && part.visible);
    const faces = part => part.geometry.attributes.position.count / 3 * (part === this.mesh ? part.geometry.instanceCount : 1);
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

// The deck's thickness at its corners, sorted, to show a given share of it
function deckQuantiles() {
  const values = [];
  for (let i = 0; i < 128; i++) for (let j = 0; j < 128; j++) values.push(deckThickness(i * 7 + 3, j * 5 + 11));
  return Float32Array.from(values.sort((a, b) => a - b));
}
