import * as THREE from 'three';
import { PROFILES } from '../mapgen/road-hierarchy.js';

// The streets as a surface's shader finds them, wherever it is in the city:
// how far it is from the middle of its street and from the next junction,
// which way the street runs and what kind it is, and how high the buildings
// stand round it. Wet ground works out from it what it mirrors (the end of the
// street and the houses along it, not a whole sky), and snow where the cars'
// wheels go. Two small textures, made once a city.
//
// lines (half floats, a texel LINE m): r the way from the middle of the
//   street, left or right of its own direction, g the way to the nearer
//   junction's crosswalk (under 0 past it, FAR where the street has no end),
//   b its kind (its place in KINDS, -1 for none near), a its direction. The
//   first two are read between texels, the others at one.
// walls (a byte, a texel WALL m): the buildings' height, TALLEST m for a full one.
export const LINE = 6, WALL = 8, TALLEST = 64, FAR = 60;
export const KINDS = Object.values(PROFILES).filter(profile => profile.kind !== 'path');
// The usual height of a district's buildings (m): what one mirrors needs no
// more, and planning every lot to be exact took a third of a second
const HEIGHTS = { Downtown: 42, Midtown: 28, 'Civic quarter': 19, 'Old town': 15, 'Market district': 13, 'Warehouse district': 11, 'Garden quarter': 9 };
// How far past a street's curb its line is still told (m): the pavement, and a texel to read between
export const BESIDE = 11;

// Which way round each edge is taken, 1 or -1, so a street cut in several (at
// a park's gate) has its left on one side all along it
function ways(edges) {
  const at = new Map(), way = new Map();
  for (const edge of edges) for (const node of [edge.a, edge.b]) { if (!at.has(node)) at.set(node, []); at.get(node).push(edge); }
  for (const first of edges) {
    if (way.has(first)) continue;
    way.set(first, 1);
    const next = [first];
    while (next.length) {
      const edge = next.pop();
      for (const node of [edge.a, edge.b]) {
        const pair = at.get(node), other = pair.length === 2 && pair[0] !== pair[1] ? pair[pair[0] === edge ? 1 : 0] : null;
        if (!other || way.has(other)) continue;
        way.set(other, way.get(edge) * ((edge.b === node) === (other.a === node) ? 1 : -1)); next.push(other);
      }
    }
  }
  return way;
}
// (`clear` is how far from the node an end of an edge is marked, or undefined where it has no junction)
export function drawLines(edges, clear, bounds) {
  const width = Math.ceil((bounds.maxX - bounds.minX) / LINE), height = Math.ceil((bounds.maxY - bounds.minY) / LINE), nearest = new Float32Array(width * height).fill(BESIDE);
  const aside = new Float32Array(width * height), ahead = new Float32Array(width * height), stretch = new Uint32Array(width * height), stretches = [];
  const streets = edges.filter(edge => KINDS.includes(edge.profile)), way = ways(streets);
  for (const edge of streets) {
    const kind = KINDS.indexOf(edge.profile), turned = way.get(edge);
    const reach = edge.profile.halfWidth + BESIDE, from = clear(edge, edge.a) ?? -FAR, to = edge.length - (clear(edge, edge.b) ?? -FAR);
    for (let k = 0, along = 0; k < edge.points.length - 1; k++) {
      const a = edge.points[k], b = edge.points[k + 1], length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 1e-6) continue;
      const tx = (b.x - a.x) / length, ty = (b.y - a.y) / length, half = edge.profile.halfWidth, id = stretches.push([kind, Math.atan2(ty * turned, tx * turned)]);
      const x0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - reach - bounds.minX) / LINE)), x1 = Math.min(width - 1, Math.ceil((Math.max(a.x, b.x) + reach - bounds.minX) / LINE));
      const y0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - reach - bounds.minY) / LINE)), y1 = Math.min(height - 1, Math.ceil((Math.max(a.y, b.y) + reach - bounds.minY) / LINE));
      for (let y = y0; y <= y1; y++) {
        const py = bounds.minY + (y + .5) * LINE - a.y;
        for (let x = x0, at = y * width + x0; x <= x1; x++, at++) {
          const px = bounds.minX + (x + .5) * LINE - a.x, side = py * tx - px * ty, t = px * tx + py * ty, beyond = t < 0 ? t : t > length ? t - length : 0;
          // (measured from the curb, so a wide street keeps its own width where a narrow one meets it)
          const away = (beyond === 0 ? Math.abs(side) : Math.sqrt(side * side + beyond * beyond)) - half;
          if (away >= nearest[at]) continue;
          nearest[at] = away; aside[at] = side * turned; ahead[at] = Math.min(along + t - from, to - along - t); stretch[at] = id;
        }
      }
      along += length;
    }
  }
  const half = THREE.DataUtils.toHalfFloat, data = new Uint16Array(width * height * 4), far = half(FAR), none = half(-1), ends = stretches.map(([kind, way]) => [half(kind), half(way)]);
  for (let i = 0, o = 0; i < width * height; i++, o += 4) {
    if (!stretch[i]) { data[o] = data[o + 1] = far; data[o + 2] = none; continue; }
    const end = ends[stretch[i] - 1];
    data[o] = half(aside[i]); data[o + 1] = half(Math.max(-FAR, Math.min(FAR, ahead[i]))); data[o + 2] = end[0]; data[o + 3] = end[1];
  }
  return { data, width, height };
}
export function drawWalls(lots, heightOf, bounds) {
  const width = Math.ceil((bounds.maxX - bounds.minX) / WALL), height = Math.ceil((bounds.maxY - bounds.minY) / WALL), data = new Uint8Array(width * height);
  const crossings = [];
  lots.forEach((ring, index) => {
    const value = Math.round(Math.min(1, heightOf(ring, index) / TALLEST) * 255);
    let low = Infinity, high = -Infinity;
    for (const p of ring) { low = Math.min(low, p.y); high = Math.max(high, p.y); }
    for (let y = Math.max(0, Math.ceil((low - bounds.minY) / WALL - .5)); y < height; y++) {
      const at = bounds.minY + (y + .5) * WALL;
      if (at >= high) break;
      crossings.length = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[j], b = ring[i]; if (a.y > at !== b.y > at) crossings.push(a.x + (at - a.y) / (b.y - a.y) * (b.x - a.x)); }
      crossings.sort((a, b) => a - b);
      for (let k = 0; k + 1 < crossings.length; k += 2) for (let x = Math.max(0, Math.ceil((crossings[k] - bounds.minX) / WALL - .5)); x < width && bounds.minX + (x + .5) * WALL < crossings[k + 1]; x++) data[y * width + x] = value;
    }
  });
  return { data, width, height };
}

const lines = { value: null }, walls = { value: null };
// The map's west and south edges and the asphalt's level, and one over the size of each texture (m)
const frame = { value: new THREE.Vector3() }, scale = { value: new THREE.Vector4() };
// Each kind's lanes (the inner one, 0 for none, and the curb lane), the half
// width of its carriageway and the way out to its housefronts
const kinds = { value: KINDS.map(({ lane, divider, median, halfWidth }) => new THREE.Vector4(divider ? (divider + median) / 2 : 0, lane, halfWidth, halfWidth + 6.5)) };
let drawn = null;
let built = null;
export const streetMap = {
  // Whether a building's lot is at a place of the city
  builtAt(x, y) {
    if (!built) return false;
    const i = Math.floor((x - built.minX) / WALL), j = Math.floor((y - built.minY) / WALL);
    return i >= 0 && j >= 0 && i < built.width && j < built.height && built.data[j * built.width + i] > 0;
  },
  uniforms: { streetLines: lines, streetWalls: walls, streetFrame: frame, streetScale: scale, streetKinds: kinds },
  // `clear` as for drawLines, `districtAt` the style of the district at a place
  draw(city, edges, clear, districtAt, level) {
    if (drawn === city) return;
    drawn = city; lines.value?.dispose(); walls.value?.dispose();
    const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    for (const edge of edges) for (const p of edge.points) { bounds.minX = Math.min(bounds.minX, p.x - 40); bounds.maxX = Math.max(bounds.maxX, p.x + 40); bounds.minY = Math.min(bounds.minY, p.y - 40); bounds.maxY = Math.max(bounds.maxY, p.y + 40); }
    const streets = drawLines(edges, clear, bounds);
    const tops = drawWalls(city.lots, (ring, index) => (HEIGHTS[districtAt(ring[0].y, ring[0].x)] ?? 14) * (.84 + .32 * ((index * .618034) % 1)), bounds);
    built = { ...tops, minX: bounds.minX, minY: bounds.minY };
    const texture = (from, format, type, filter) => {
      const map = new THREE.DataTexture(from.data, from.width, from.height, format, type);
      map.magFilter = map.minFilter = filter; map.unpackAlignment = 1; map.needsUpdate = true;
      return map;
    };
    lines.value = texture(streets, THREE.RGBAFormat, THREE.HalfFloatType, THREE.LinearFilter); walls.value = texture(tops, THREE.RedFormat, THREE.UnsignedByteType, THREE.LinearFilter);
    frame.value.set(bounds.minX, bounds.minY, level); scale.value.set(1 / (streets.width * LINE), 1 / (streets.height * LINE), 1 / (tops.width * WALL), 1 / (tops.height * WALL));
  },
};
const number = value => value.toFixed(3);
export const STREET_MAP = /* glsl */`
uniform sampler2D streetLines;
uniform sampler2D streetWalls;
uniform vec3 streetFrame;
uniform vec4 streetScale;
uniform vec4 streetKinds[ ${KINDS.length} ]; // see kinds
// The street a place is on: the way from its middle, the way to its next
// crosswalk, its kind (-1 off the streets) and its direction
vec4 streetAt( vec2 place ) {
	vec2 at = ( vec2( place.x, - place.y ) - streetFrame.xy ) * streetScale.xy;
	return vec4( textureLod( streetLines, at, 0.0 ).xy, texelFetch( streetLines, ivec2( clamp( at, 0.0, 0.9999 ) * vec2( textureSize( streetLines, 0 ) ) ), 0 ).zw );
}
float wallAt( vec2 place ) {
	return textureLod( streetWalls, ( vec2( place.x, - place.y ) - streetFrame.xy ) * streetScale.zw, 0.0 ).r * ${number(TALLEST)};
}`;
