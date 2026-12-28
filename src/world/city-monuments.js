import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Parts, cityAssets } from './city-assets.js';
import { PAVEMENT_LEVEL as G } from './city-route.js';
import { clock } from './city-detail-assets.js';
import { vaultGeometry, vaultRibs } from './city-roofs.js';
import { basinRim, basinWater } from './city-public-space-geometry.js';
import { balancingBeam, standingBeam, STANDING_BEAM } from './city-sculptures.js';
import { itemFrame } from './city-layout-render.js';
import { STALL_COLOURS, BED_COLOURS } from './city-parks.js';

// What stands in the city's squares (see city-parks.js): a clocktower on its
// steps, a glasshouse, sculptures on plinths, a market's stalls, a cafe's
// tables, planters and flower beds. Each piece is laid out square to its
// square: its yaw turns local +x along the square's axis (see
// city-layout-render.js). The tower and the glasshouse are landmarks seen
// across the city, so they stand at both detail levels; the rest are near
// detail only.
const STONE = '#e3d7bd', TRIM = '#efe4c9', COPPER = '#62958b';
const spire = new THREE.ConeGeometry(1, 1, 4);
const gable = new THREE.CircleGeometry(1, 14, 0, Math.PI);

// Templates baked with their colors, made once per color
const cache = new Map();
const template = (key, build) => { if (!cache.has(key)) cache.set(key, build()); return cache.get(key); };

// Thin fabric, visible from underneath in the ordinary opaque prop batch.
// Reversed faces cost less than closed boxes and need no extra material.
function fabric(triangles) {
  const vertices = triangles.flatMap(([a, b, c]) => [...a, ...b, ...c, ...c, ...b, ...a]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.computeVertexNormals();
  return g;
}

// A market stall: a counter and a table of produce under a striped awning,
// its front to local +z
function stall(colour) {
  const p = new Parts(), cream = '#f1e6cc';
  p.box([0, .5, .55], [3.2, 1, 1.1], '#9c7c58');
  p.box([0, 1.03, .55], [3.3, .06, 1.2], '#b8986c');
  const roofAt = z => 2.63 - (z - .05) * .22;
  for (const x of [-1.55, 1.55]) for (const z of [-1, 1.15]) {
    const h = roofAt(z);
    p.box([x, h / 2, z], [.1, h, .1], '#5d4a38');
  }
  // The awning, sloping down to the front in stripes
  for (let i = 0; i < 6; i++) {
    const x = -1.8 + i * .6, a = [x, roofAt(-1.45), -1.45], b = [x + .6, roofAt(-1.45), -1.45];
    const d = [x, roofAt(1.55), 1.55], e = [x + .6, roofAt(1.55), 1.55];
    const f = [x, roofAt(1.55) - .22, 1.55], h = [x + .6, roofAt(1.55) - .22, 1.55];
    p.add(fabric([[a, d, e], [a, e, b], [d, f, h], [d, h, e]]), [0, 0, 0], i % 2 ? cream : colour);
  }
  // Modest fruit in three timber trays, rather than four oversized balls.
  // Everything is baked into the stall template, never separate instances.
  const fruit = ['#c96246', '#d8af51', '#819d4e', '#d58c43'];
  const variant = parseInt(colour.replace('#', ''), 16) >>> 0;
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 1.03;
    p.box([x, 1.1, .53], [.96, .08, .86], '#68543d');
    for (const side of [-1, 1]) {
      p.box([x + side * .455, 1.19, .53], [.05, .1, .86], '#b29368');
      p.box([x, 1.19, .53 + side * .405], [.86, .1, .05], '#b29368');
    }
    for (let row = 0; row < 2; row++) for (let col = 0; col < 3; col++) {
      const g = new THREE.IcosahedronGeometry(.135, 0), size = .9 + .05 * ((col + row + i) % 3);
      g.scale(size, size * .85, size);
      p.add(g, [x + (col - 1) * .28 + (row ? .025 : -.015), 1.25, .34 + row * .36], fruit[(i + variant) % fruit.length], [0, col + row * .7, 0]);
    }
  }
  p.box([0, .45, -.75], [3, .9, .8], '#7d6650');
  return p.finish();
}
// A cafe table for four under a parasol: the table and parasol, a chair, and
// where each chair stands, so a car can scatter them (see LooseProps). The
// whole set stands as one piece until then.
function cafeTable(colour) {
  const p = new Parts(), iron = '#3d4246';
  p.cylinder([0, .035, 0], .27, .3, .07, iron, 8);
  p.cylinder([0, .37, 0], .05, .05, .74, iron, 5);
  p.cylinder([0, .75, 0], .55, .55, .05, '#e9e4d6', 12);
  p.cylinder([0, 1.69, 0], .03, .03, 1.88, '#d8d2c0', 5);
  const canopy = [], point = (k, r, y) => [Math.cos(k * Math.PI / 6) * r, y, Math.sin(k * Math.PI / 6) * r];
  for (let k = 0; k < 12; k++) {
    const a = point(k, .75, 2.48), b = point(k + 1, .75, 2.48), d = point(k, 1.7, 2.075), e = point(k + 1, 1.7, 2.075);
    canopy.push([[0, 2.625, 0], b, a], [a, b, e], [a, e, d]);
  }
  p.add(fabric(canopy), [0, 0, 0], colour);
  return p.finish();
}
// A chair facing the table along local -z, its back at +z
function cafeChair() {
  const p = new Parts(), iron = '#3d4246';
  p.box([0, .44, 0], [.46, .06, .44], '#85745d');
  // (the back legs stop inside the back, whose faces stand clear of theirs:
  // flush, the timber and the iron flickered through each other)
  for (const side of [-.18, .18]) for (const back of [-.17, .17]) {
    const h = back > 0 ? .84 : .42;
    p.box([side, h / 2, back], [.045, h, .045], iron);
  }
  p.box([0, .73, .17], [.46, .24, .06], '#85745d');
  return p.finish();
}
const chair = cafeChair();
const seats = [0, 1, 2, 3].map(k => {
  const a = k * Math.PI / 2;
  return new THREE.Matrix4().makeRotationY(Math.PI / 2 - a).setPosition(Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05);
});
function cafe(colour) {
  const table = cafeTable(colour), whole = mergeGeometries([table, ...seats.map(at => chair.clone().applyMatrix4(at))]);
  whole.computeBoundingSphere();
  return { whole, table, chair, seats };
}

// A low flowering clump: a green mound with five faceted heads of two tones of
// the bed's color on it, at different heights. Thirty-three faces.
const HEADS = [[0, 0, .36, .18], [.2, .05, .29, .155], [-.06, .21, .3, .16], [-.2, -.04, .27, .15], [.07, -.2, .31, .155]];
function flowers(colour) {
  const positions = [], colours = [], normal = new THREE.Color(colour), pale = normal.clone().lerp(new THREE.Color('#f7ecd4'), .38);
  const green = new THREE.Color('#59724b'), leaf = new THREE.Color('#5f7f4c');
  const face = (a, b, c, tint) => {
    positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) colours.push(tint.r, tint.g, tint.b);
  };
  for (let i = 0; i < 6; i++) {
    const point = (k, r, y) => [Math.cos(k * Math.PI / 3) * r, y, Math.sin(k * Math.PI / 3) * r];
    // (the flanks start just in the soil rather than hovering over it)
    const a = point(i, .38, -.01), b = point(i + 1, .38, -.01), c = point(i, .31, .18), d = point(i + 1, .31, .18);
    face(a, c, d, green); face(a, d, b, green);
    face(c, [0, .25, 0], d, leaf);
  }
  // (a head's three faces run down into the mound)
  HEADS.forEach(([x, z, y, r], k) => {
    const corner = i => [x + Math.cos(i * Math.PI * 2 / 3 + k) * r, y - .11, z + Math.sin(i * Math.PI * 2 / 3 + k) * r];
    for (let i = 0; i < 3; i++) face(corner(i), [x, y, z], corner(i + 1), k % 2 ? pale : normal);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.computeVertexNormals();
  return g;
}
// Four sculptures, each on its plinth, about 5 m tall at full size: stacked
// tilted blocks, an upright ring, a sphere on a column, and a pair of arches
function sculpture(form) {
  const p = new Parts(), plinth = '#d9d1bf';
  p.box([0, .45, 0], [2.2, .9, 2.2], plinth);
  if (form === 1) {
    p.box([0, 1.6, 0], [1.5, 1.4, 1.5], '#b5503f', [0, .3, .12]);
    p.box([.1, 2.9, 0], [1.1, 1.1, 1.1], '#d19a3c', [0, .9, -.2]);
    p.box([0, 3.95, .05], [.75, .75, .75], '#5f9a8c', [0, 1.6, .25]);
  } else if (form === 2) {
    p.add(new THREE.TorusGeometry(1.55, .32, 8, 20), [0, 2.75, 0], '#5f9a8c');
    p.box([0, 1.15, 0], [.8, .5, .6], '#7a7f7c');
  } else if (form === 3) {
    p.cylinder([0, 2, 0], .22, .32, 2.2, '#8a6a45', 6);
    p.add(new THREE.IcosahedronGeometry(1.05, 1), [0, 4, 0], '#c9a15a');
  } else {
    for (const x of [-.55, .55]) p.box([x, 2.1, 0], [.34, 2.4, .5], '#8b78c4');
    p.box([0, 3.45, 0], [1.8, .34, .5], '#8b78c4');
    p.box([0, 1.2, .6], [2.1, .5, .3], '#d19a3c', [0, 0, .5]);
  }
  return p.finish();
}
// Build every square template up front, about 30 ms at load. Built on first
// use, a market's stalls took 3-9 ms each, up to 35 ms in one build step.
for (const colour of STALL_COLOURS) { template(`stall-${colour}`, () => stall(colour)); template(`cafe-${colour}`, () => cafe(colour)); }
template('cafe-#f1e6cc', () => cafe('#f1e6cc'));
for (const colour of BED_COLOURS) template(`flowers-${colour}`, () => flowers(colour));
for (const form of [1, 2, 3]) template(`sculpture-${form}`, () => sculpture(form));

// A square's piece, at (x, s) in the chunk; false if it is no square's
export function buildMonument(c, piece, x, s) {
  const yaw = piece.yaw ?? 0, ux = Math.cos(yaw), us = Math.sin(yaw);
  const at = (along, across) => [x + ux * along - us * across, s + us * along + ux * across];
  // (with a `top`, a step or a ledge someone on foot can climb onto)
  const solid = (w, d, top) => c.rigid(x, s, () => { const made = c.solid(x, s, w, d); if (made && top !== undefined) made.top = top; }, itemFrame(piece.s, piece.u, yaw));
  if (piece.kind === 'clocktower') {
    const H = piece.height ?? 17, shaft = 3.4, stage = 3.8;
    // Three steps up to a stone shaft, the clock stage, a cornice and a copper spire
    [7.4, 6.2, 5].forEach((w, k) => c.box(x, G + .15 + k * .3, s, w, .3, w, k % 2 ? TRIM : STONE, 'solid', yaw));
    c.box(x, G + .9 + (H - 5.2) / 2, s, shaft, H - 5.2, shaft, STONE, 'solid', yaw);
    c.box(x, G + H - 4.3, s, shaft + .5, .4, shaft + .5, TRIM, 'solid', yaw);
    // The shaft on a plinth, framed by pilasters at its corners, with a band
    // two thirds up and a slit window in each face
    if (!c.distant) {
      c.box(x, G + 1.5, s, shaft + .3, 1.2, shaft + .3, TRIM, 'solid', yaw);
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const [px, ps] = at(a * (shaft / 2 - .19), b * (shaft / 2 - .19));
        c.box(px, G + 2.1 + (H - 6.6) / 2, ps, .5, H - 6.6, .5, TRIM, 'solid', yaw);
      }
      c.box(x, G + 2.1 + (H - 6.6) * .66, s, shaft + .16, .3, shaft + .16, TRIM, 'solid', yaw);
      for (let k = 0; k < 4; k++) {
        const face = k * Math.PI / 2, [wx, ws] = at(Math.cos(face) * (shaft / 2 + .02), Math.sin(face) * (shaft / 2 + .02));
        c.box(wx, G + 2.1 + (H - 6.6) * .38, ws, k % 2 ? .4 : .06, 1.8, k % 2 ? .06 : .4, '#3a3f45', 'solid', yaw);
      }
    }
    c.box(x, G + H - 2.2, s, stage, 3.8, stage, STONE, 'solid', yaw);
    c.box(x, G + H - .15, s, stage + .7, .5, stage + .7, TRIM, 'solid', yaw);
    c.item('landmark-spire', spire, c.materials.solid, [x, G + H + 2.1, -s], [stage * .78, 4.4, stage * .78], COPPER, yaw + Math.PI / 4);
    for (let k = 0; k < 4; k++) {
      const face = yaw + k * Math.PI / 2, q = [x + Math.sin(face) * (stage / 2 + .06), s - Math.cos(face) * (stage / 2 + .06)];
      clock(c, q[0], G + H - 2.2, q[1], stage * .72, face);
    }
    // (its steps to sit on, and the shaft)
    [7.4, 6.2, 5].forEach((w, k) => solid(w, w, G + .3 + k * .3));
    solid(shaft + .3, shaft + .3);
    return true;
  }
  if (piece.kind === 'glasshouse') {
    const w = piece.w, d = piece.d, H = 4.2, rise = Math.min(d * .42, 5.5);
    // A stone base, glazed walls and a glazed barrel vault along the square
    c.box(x, G + .5, s, w, 1, d, STONE, 'solid', yaw);
    c.box(x, G + 1 + H / 2, s, w - .5, H, d - .5, '#8fb9b5', 'glass', yaw);
    c.box(x, G + 1 + H + .12, s, w - .1, .24, d - .1, TRIM, 'solid', yaw);
    c.item('roof-vault', vaultGeometry, c.materials.glass, [x, G + 1 + H + .2, -s], [d / 2 - .25, rise, w - .5], '#8fb9b5', yaw + Math.PI / 2);
    vaultRibs(c, x, s, d / 2 - .25, rise, w - .5, G + 1 + H + .2, yaw + Math.PI / 2, G + 1);
    for (const end of [-1, 1]) {
      const [ex, es] = at(end * (w / 2 - .3), 0);
      c.item('landmark-gable', gable, c.materials.glass, [ex, G + 1 + H + .2, -es], [d / 2 - .35, rise - .1, 1], '#8fb9b5', yaw + Math.PI / 2 + (end < 0 ? Math.PI : 0));
    }
    // The square's glasshouse is separate from the landmark venue. Give its
    // long faces an entrance too, down through the stone base to the paving.
    for (const side of [-1, 1]) {
      const [dx, ds] = at(0, side * (d / 2 + .06));
      c.box(dx, G + 1.72, ds, 2.65, 3.24, .12, TRIM, 'solid', yaw);
      const [gx, gs] = at(0, side * (d / 2 + .14));
      c.box(gx, G + 1.65, gs, 2.3, 3.1, .08, '#375563', 'glass', yaw);
      c.box(gx, G + 1.65, gs, .08, 3.1, .12, TRIM, 'solid', yaw);
      c.box(dx, G + .07, ds, 2.8, .14, .65, STONE, 'solid', yaw);
    }
    if (!c.distant) {
      // A lantern along the ridge; the wall bars align with the roof ribs.
      c.box(x, G + 1 + H + rise + .2, s, w - 2, .5, 1.6, '#eef0e8', 'solid', yaw);
      // The ends' bars, up through the wall and on to the arch, and a transom
      // round all four walls level with the doors' heads
      const a = d / 2 - .35, bar = '#e1e5d7';
      for (const end of [-1, 1]) {
        for (const k of [-.3, -.1, .1, .3]) {
          const high = H + .2 + (rise - .1) * Math.sqrt(1 - ((Math.abs(k * d) + .07) / a) ** 2) - .04, [bx, bs] = at(end * (w / 2 - .24), k * d);
          c.box(bx, G + 1 + high / 2, bs, .14, high, .14, bar, 'solid', yaw);
        }
        const [tx, ts] = at(end * (w / 2 - .24), 0), [lx, ls] = at(0, end * (d / 2 - .22));
        c.box(tx, G + 3.3, ts, .12, .12, d - .5, bar, 'solid', yaw);
        c.box(lx, G + 3.3, ls, w - .5, .12, .12, bar, 'solid', yaw);
      }
      // and vents by the ridge, every other bay each side, open a hand's breadth
      const bays = Math.min(8, Math.max(2, Math.round((w - .5) / 3.5))), half = d / 2 - .25, on = t => [Math.cos(t) * half, Math.sin(t) * rise];
      const [low, top] = [on(Math.PI / 3), on(Math.PI * 5 / 12)], length = Math.hypot(low[0] - top[0], top[1] - low[1]) * .8, tilt = Math.atan2(top[1] - low[1], low[0] - top[0]) - .13;
      for (let k = 0; k < bays; k++) {
        const side = k % 2 ? 1 : -1, [vx, vs] = at(((k + .5) / bays - .5) * (w - .66), side * (top[0] + Math.cos(tilt) * length / 2));
        c.box(vx, G + 1 + H + .23 + top[1] - Math.sin(tilt) * length / 2, vs, length, .15, 1.7, bar, 'solid', yaw + Math.PI / 2, -side * tilt);
      }
    }
    solid(w, d);
    return true;
  }
  // (stone boxes drawn with the buildings', which every cell has: on their own
  // they were a draw more for each cell with a planter or a bed in it)
  const masonry = (y, w, h, d, colour) => {
    const kept = c.buildingStructure;
    c.buildingStructure = true; c.box(x, y, s, w, h, d, colour, 'solid', yaw); c.buildingStructure = kept;
  };
  if (piece.kind === 'planter') {
    masonry(G + .35, 2.4, .7, 2.4, STONE);
    masonry(G + .72, 2.1, .06, 2.1, '#5b4a3a');
    // (the stone box stands firm round its tree, a ledge to sit or stand on)
    solid(2.4, 2.4, G + .75);
    c.tree(x, s, 6);
    return true;
  }
  if (c.distant) return ['sculpture', 'stall', 'cafe', 'bed', 'kiosk'].includes(piece.kind);
  if (piece.kind === 'sculpture') {
    const k = piece.size ?? 1;
    if (piece.pool) {
      c.item('basin-rim', basinRim, c.materials.solid, [x, G + .4, -s], [piece.pool, .8, piece.pool], '#d7ccb3');
      c.item('basin-water', basinWater, c.materials.glass, [x, G + .62, -s], [piece.pool * .94, 1, piece.pool * .94], '#4f93a0');
    }
    const lift = piece.pool ? .45 : 0;
    if (piece.form === 0) {
      c.box(x, G + lift + .45, s, 2.2 * k, .9, 2.2 * k, '#d9d1bf', 'solid', yaw);
      c.item('landmark-sculpture', balancingBeam, c.materials.solid, [x, G + lift + .9, -s], [.22 * k, .22 * k, .22 * k], '#8b78c4', yaw);
      c.item('landmark-sculpture-base', standingBeam, c.materials.solid, [x, G + lift + .9, -s], [.22 * k, .22 * k, .22 * k], STANDING_BEAM, yaw);
    } else c.item(`square-sculpture-${piece.form}`, template(`sculpture-${piece.form}`, () => sculpture(piece.form)), c.materials.props, [x, G + lift, -s], [k, k, k], '#ffffff', yaw);
    c.post(x, s, piece.pool ?? 1.4 * k);
    return true;
  }
  // A car can knock a stall over, and scatter a cafe's chairs (see LooseProps)
  if (piece.kind === 'stall') {
    const geometry = template(`stall-${piece.colour}`, () => stall(piece.colour));
    const item = c.item(`square-stall-${piece.colour}`, geometry, c.materials.props, [x, G, -s], [1, 1, 1], '#ffffff', yaw);
    solid(3.4, 2.6);
    c.knockable?.([item], [{ kind: 'stall', geometry }]);
    return true;
  }
  if (piece.kind === 'cafe') {
    const set = template(`cafe-${piece.colour}`, () => cafe(piece.colour));
    const item = c.item(`square-cafe-${piece.colour}`, set.whole, c.materials.props, [x, G, -s], [1, 1, 1], '#ffffff', yaw);
    c.post(x, s, 1.2);
    c.knockable?.([item], [{ kind: 'table', geometry: set.table }, ...set.seats.map(at => ({ kind: 'chair', geometry: set.chair, at }))]);
    return true;
  }
  if (piece.kind === 'bed') {
    // A raised bed with staggered clumps, green at the sides and color above.
    masonry(G + .2, piece.w, .4, piece.d, '#cfc5ad');
    masonry(G + .43, piece.w - .35, .1, piece.d - .35, '#5b4a3a');
    for (let along = -piece.w / 2 + .7; along < piece.w / 2 - .5; along += 1) for (const side of [-1, 1]) {
      const shifted = Math.min(piece.w / 2 - .55, along + (side > 0 ? .22 : 0));
      const [fx, fs] = at(shifted, side * Math.min(.45, piece.d / 2 - .5));
      const size = 1.06 + .12 * Math.sin(along * 7 + side);
      c.item(`square-flowers-${piece.colour}`, template(`flowers-${piece.colour}`, () => flowers(piece.colour)), c.materials.props,
        [fx, G + .48, -fs], [size, .8 + size * .3, size], '#ffffff', yaw + along * 2 + side);
    }
    solid(piece.w, piece.d);
    return true;
  }
  if (piece.kind === 'kiosk') {
    c.item('kiosk', cityAssets.kiosk, c.materials.props, [x, G, -s], [1, 1, 1], '#ffffff', yaw, 0, true);
    // (its low base a step up to the hatch)
    solid(4, 4.8, G + .28);
    solid(3.4, 4.1);
    return true;
  }
  return false;
}
