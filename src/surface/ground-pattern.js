import * as THREE from 'three';

// The pattern puddles stand in, snow gathers by and waves take their facets
// from: heights over jittered triangles, so every edge drawn along one of its
// levels is a run of straight lines, as the city's own shapes are.
//   r: the triangles' height, spread evenly over 0 to 1: the share of the
//      ground under a level is that level
//   g, b: which way each triangle leans (east, south), .5 for level
//   a: a second one, FEW triangles across, for where patches gather
// It repeats every PATTERN_SIZE m, and is small enough to be made while loading.
export const PATTERN_SIZE = 64, PATTERN_TEXELS = 256, LEAN = .7;
const MANY = 16, FEW = 5;

function random(seed) {
  let state = seed >>> 0;
  return () => { state = (state + 0x6d2b79f5) >>> 0; let t = Math.imul(state ^ (state >>> 15), state | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// Heights at the corners of `count` x `count` jittered squares cut in two, and
// each texel's height and lean (per texel), the pattern meeting itself at its edges
function facets(count, size, next) {
  const step = size / count, corners = Array.from({ length: count * count }, (_, i) => ({ x: (i % count + .5 + (next() - .5) * .8) * step, y: (Math.floor(i / count) + .5 + (next() - .5) * .8) * step, h: next() }));
  const height = new Float32Array(size * size), lean = new Float32Array(size * size * 2);
  const corner = (i, j) => { const c = corners[(j + count) % count * count + (i + count) % count]; return { x: c.x + Math.floor(i / count) * size, y: c.y + Math.floor(j / count) * size, h: c.h }; };
  const fill = (a, b, c) => {
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x), gx = ((b.h - a.h) * (c.y - a.y) - (c.h - a.h) * (b.y - a.y)) / area, gy = ((c.h - a.h) * (b.x - a.x) - (b.h - a.h) * (c.x - a.x)) / area;
    for (let y = Math.floor(Math.min(a.y, b.y, c.y)); y <= Math.max(a.y, b.y, c.y); y++) for (let x = Math.floor(Math.min(a.x, b.x, c.x)); x <= Math.max(a.x, b.x, c.x); x++) {
      const px = x + .5, py = y + .5, u = ((b.x - px) * (c.y - py) - (b.y - py) * (c.x - px)) / area, v = ((c.x - px) * (a.y - py) - (c.y - py) * (a.x - px)) / area;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const at = (y + size) % size * size + (x + size) % size;
      height[at] = a.h + gx * (px - a.x) + gy * (py - a.y); lean[at * 2] = gx; lean[at * 2 + 1] = gy;
    }
  };
  for (let j = 0; j < count; j++) for (let i = 0; i < count; i++) {
    const a = corner(i, j), b = corner(i + 1, j), c = corner(i + 1, j + 1), d = corner(i, j + 1);
    if ((i + j) % 2) { fill(a, b, c); fill(a, c, d); } else { fill(a, b, d); fill(b, c, d); }
  }
  return { height, lean };
}
// The share of all the values under each one, 0 to 1 (counted in narrow bins: sorting them was most of the time this takes)
function spread(values) {
  const BINS = 4096, under = new Uint32Array(BINS + 1), bin = value => Math.min(BINS - 1, Math.floor(value * BINS));
  for (const value of values) under[bin(value) + 1]++;
  for (let i = 0; i < BINS; i++) under[i + 1] += under[i];
  return values.map(value => { const b = bin(value); return (under[b] + (under[b + 1] - under[b]) * (value * BINS - b)) / values.length; });
}
export function patternBytes(size = PATTERN_TEXELS) {
  const next = random(4817), many = facets(MANY, size, next), few = facets(FEW, size, next), height = spread(many.height), broad = spread(few.height);
  const bytes = new Uint8Array(size * size * 4), perMeter = size / PATTERN_SIZE, byte = value => Math.round(Math.max(0, Math.min(1, value)) * 255);
  for (let i = 0; i < size * size; i++) {
    bytes[i * 4] = byte(height[i]); bytes[i * 4 + 3] = byte(broad[i]);
    for (const k of [0, 1]) bytes[i * 4 + 1 + k] = byte(.5 + .5 * many.lean[i * 2 + k] * perMeter / LEAN);
  }
  return bytes;
}
let texture = null;
export function groundPattern() {
  if (texture) return texture;
  texture = new THREE.DataTexture(patternBytes(), PATTERN_TEXELS, PATTERN_TEXELS, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.needsUpdate = true; texture.name = 'ground-pattern';
  return texture;
}
