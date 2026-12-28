import * as THREE from 'three';
import { Parts } from './city-assets.js';

// Rolling stock for a tram depot's yard and a station's platforms (see
// landmark-grounds.js): panels and boxes baked with their colors into the
// props batch, as the squares' stalls are, made once per paint. Each runs
// along local z, its wheels on rails GAUGE apart whose tops are local y 0.
export const GAUGE = 1.435;
const GLASS = '#2e4650', UNDER = '#34383a', CREAM = '#ece2c6', LAMP = '#f2e6b8', DARK = '#1f2528', WHEEL = '#858b8d', ROOF = '#b9b6ac';
const cache = new Map();
const made = (key, build) => { if (!cache.has(key)) cache.set(key, build()); return cache.get(key); };

// Flat four-cornered panels, each given low corner, low corner, high, high,
// round the outside, and patches laid on part of one (a window, a band)
class Panels {
  constructor() { this.colors = new Map(); }
  add([a, b, c, d], out, color) {
    const [p, q, r, s] = [a, b, c, d].map(point => new THREE.Vector3(...point)), n = q.clone().sub(p).cross(s.clone().sub(p));
    const faces = n.dot(new THREE.Vector3(...out)) >= 0 ? [p, q, r, p, r, s] : [p, r, q, p, s, r];
    if (!this.colors.has(color)) this.colors.set(color, []);
    this.colors.get(color).push(...faces.flatMap(point => point.toArray()));
  }
  // From `u` to `u1` along its foot and `v` to `v1` up it, a little proud
  patch(panel, out, [u, u1], [v, v1], color, proud = .014) {
    const [a, b, c, d] = panel.map(point => new THREE.Vector3(...point)), n = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
    if (n.dot(new THREE.Vector3(...out)) < 0) n.negate();
    const at = (s, t) => a.clone().lerp(b, s).lerp(d.clone().lerp(c, s), t).addScaledVector(n, proud).toArray();
    this.add([at(u, v), at(u1, v), at(u1, v1), at(u, v1)], out, color);
  }
  into(parts) {
    for (const [color, positions] of this.colors) {
      const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.computeVertexNormals(); parts.add(geometry, [0, 0, 0], color);
    }
  }
}
// Two axles at `z` in a frame, the outer faces of their wheels showing under the body
function bogie(p, z, radius, apart, frame) {
  for (const x of [-1, 1]) {
    for (const dz of [-apart / 2, apart / 2]) {
      p.add(new THREE.CylinderGeometry(radius, radius, .12, 9, 1, true), [x * GAUGE / 2, radius, z + dz], WHEEL, [0, 0, Math.PI / 2]);
      p.add(new THREE.CircleGeometry(radius, 9).rotateY(x * Math.PI / 2), [x * (GAUGE / 2 + .06), radius, z + dz], WHEEL);
      p.box([x * frame, radius, z + dz], [.14, .24, .3], UNDER);
    }
    p.box([x * frame, radius + .14, z], [.1, .16, apart + .5], UNDER);
  }
  p.box([0, radius + .1, z], [1.2, .3, apart * .6], UNDER);
}

// A single-deck tram, 13 m: painted below and cream above, narrower at each
// end round a raked windscreen, doors on its right, and a pantograph on its roof
export const TRAM_LENGTH = 13;
export function tram(paint) {
  return made(`tram-${paint}`, () => {
    const p = new Parts(), panels = new Panels(), end = TRAM_LENGTH / 2, long = end - 1.15;
    for (const z of [-end + 2.8, end - 2.8]) bogie(p, z, .33, 1.5, .98);
    p.box([0, .72, 0], [2, .3, TRAM_LENGTH - 1.6], UNDER);
    // Heights up the side, and at each how far out the straight and the end
    // face stand, and how far along the end face is
    const rows = [[.68, 1.2, .84, end], [1.95, 1.2, .84, end], [3.02, 1.2, .8, end - .32], [3.28, .96, .6, end - .62]], tones = [paint, CREAM, ROOF];
    for (let k = 0; k < 3; k++) {
      const [y0, w0, e0, z0] = rows[k], [y1, w1, e1, z1] = rows[k + 1], up = k === 2 ? 1.5 : 0;
      for (const x of [-1, 1]) {
        const side = [[x * w0, y0, -long], [x * w0, y0, long], [x * w1, y1, long], [x * w1, y1, -long]];
        panels.add(side, [x, up, 0], tones[k]);
        if (k === 1) for (const [from, to, count] of x < 0 ? [[-long, long, 7]] : [[-long, -3.95, 1], [-2.55, 2.55, 3], [3.95, long, 1]]) {
          const step = (to - from) / count, along = z => (z + long) / (2 * long);
          for (let i = 0; i < count; i++) panels.patch(side, [x, 0, 0], [along(from + step * i + .09), along(from + step * (i + 1) - .09)], [.12, .88], GLASS);
        }
        for (const z of [-1, 1]) {
          const corner = [[x * w0, y0, z * long], [x * e0, y0, z * z0], [x * e1, y1, z * z1], [x * w1, y1, z * long]];
          panels.add(corner, [x, up, z], tones[k]);
          if (k === 1) panels.patch(corner, [x, 0, z], [.1, .9], [.12, .88], GLASS);
        }
      }
      for (const z of [-1, 1]) {
        const face = [[-e0, y0, z * z0], [e0, y0, z * z0], [e1, y1, z * z1], [-e1, y1, z * z1]], out = [0, up, z];
        panels.add(face, out, tones[k]);
        if (k === 1) { panels.patch(face, out, [.06, .94], [.08, .72], GLASS); panels.patch(face, out, [.18, .82], [.78, .96], DARK); }
        if (k === 0) for (const u of [.12, .7]) panels.patch(face, out, [u, u + .18], [.42, .54], LAMP, .03);
      }
    }
    const [y, w, e, z] = rows[3];
    for (const [a, wa, b, wb] of [[-z, e, -long, w], [-long, w, long, w], [long, w, z, e]]) panels.add([[-wa, y, a], [wa, y, a], [wb, y, b], [-wb, y, b]], [0, 1, 0], ROOF);
    // The doors, a pair of glazed leaves each, over both colors
    for (const at of [-3.25, 3.25]) for (const leaf of [-1, 1]) panels.add([[1.222, .8, at + leaf * .03], [1.222, .8, at + leaf * .62], [1.222, 2.9, at + leaf * .62], [1.222, 2.9, at + leaf * .03]], [1, 0, 0], '#3b4a4f');
    panels.into(p);
    for (const side of [-1, 1]) p.box([0, .74, side * (end + .02)], [1.5, .16, .16], DARK);
    // The pantograph: a frame on the roof, arms up to a bar across under the wire
    p.box([0, 3.36, 0], [.9, .14, 1.3], DARK); p.box([0, 3.36, -3.4], [1.1, .16, 1.7], '#a3a197');
    p.beam([0, 3.42, -.55], [0, 4.22, .05], .035, DARK, 4);
    p.beam([0, 4.22, .05], [0, 3.62, .5], .035, DARK, 4);
    p.box([0, 4.25, .05], [1.5, .05, .1], DARK);
    return p.finish();
  });
}

// A railway carriage, 17 m, in the tram's two tones under a rounded roof, with its gangway at each end and doors by them
export const CARRIAGE_LENGTH = 17;
export function carriage(paint) {
  return made(`carriage-${paint}`, () => {
    const p = new Parts(), panels = new Panels(), end = CARRIAGE_LENGTH / 2, doors = end - 1.2;
    for (const z of [-end + 3, end - 3]) bogie(p, z, .44, 1.9, 1.02);
    p.box([0, 1.1, 0], [2.2, .32, CARRIAGE_LENGTH - .8], UNDER);
    for (const x of [-1, 1]) p.box([x * .8, .78, 0], [.6, .5, 3], UNDER);
    const rows = [[1.24, 1.4], [2.2, 1.4], [3.4, 1.4], [3.76, 1.16], [3.98, .6]], tones = [paint, CREAM, ROOF, ROOF];
    for (const x of [-1, 1]) for (let k = 0; k < 4; k++) {
      const [y0, w0] = rows[k], [y1, w1] = rows[k + 1], out = [x, k > 1 ? 1 : 0, 0], side = [[x * w0, y0, -end], [x * w0, y0, end], [x * w1, y1, end], [x * w1, y1, -end]], along = z => (z + end) / CARRIAGE_LENGTH;
      panels.add(side, out, tones[k]);
      if (k !== 1) continue;
      for (let i = 0; i < 8; i++) { const z = (i - 3.5) * 1.55; panels.patch(side, out, [along(z - .62), along(z + .62)], [.12, .82], GLASS); }
      for (const z of [-doors, doors]) {
        panels.add([[x * 1.414, 1.3, z - .46], [x * 1.414, 1.3, z + .46], [x * 1.414, 3.32, z + .46], [x * 1.414, 3.32, z - .46]], out, '#3a3f40');
        panels.add([[x * 1.43, 2.35, z - .3], [x * 1.43, 2.35, z + .3], [x * 1.43, 3.1, z + .3], [x * 1.43, 3.1, z - .3]], out, GLASS);
      }
    }
    panels.add([[-.6, 3.98, -end], [.6, 3.98, -end], [.6, 3.98, end], [-.6, 3.98, end]], [0, 1, 0], ROOF);
    for (const z of [-1, 1]) {
      for (let k = 0; k < 4; k++) { const [y0, w0] = rows[k], [y1, w1] = rows[k + 1]; panels.add([[-w0, y0, z * end], [w0, y0, z * end], [w1, y1, z * end], [-w1, y1, z * end]], [0, 0, z], tones[k]); }
      p.box([0, 2.4, z * (end + .12)], [1.25, 2.2, .26], DARK);
    }
    panels.into(p);
    for (const z of [-5.4, -1.8, 1.8, 5.4]) p.box([0, 4.02, z], [.6, .14, .8], '#8d9291');
    return p.finish();
  });
}
