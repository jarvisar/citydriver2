import test from 'node:test';
import assert from 'node:assert/strict';
import { Surface } from '../src/world/surface.js';
import { circle, rectangle, loft, spire, turned, bar, gabled, hipped } from '../src/world/city-shapes.js';

// Every face of a shape round `middle` looks away from it, and none is empty
function facesOut(build, middle, count) {
  const surface = new Surface();
  build(surface);
  const p = surface.positions, n = surface.normals, faces = p.length / 9;
  assert.equal(faces, count);
  for (let t = 0; t < faces; t++) {
    const o = t * 9, at = [0, 1, 2].map(k => (p[o + k] + p[o + 3 + k] + p[o + 6 + k]) / 3 - middle[k]);
    assert.ok(Math.abs(Math.hypot(n[o], n[o + 1], n[o + 2]) - 1) < 1e-9, `face ${t} has no area`);
    assert.ok(at[0] * n[o] + at[1] * n[o + 1] + at[2] * n[o + 2] > 0, `face ${t} looks inward`);
  }
}

test('shapes for towers and roofs face outward, whichever way their rings wind', () => {
  const square = rectangle(5, 7, 6, 4, Math.cos(.4), Math.sin(.4));
  for (const ring of [square, square.slice().reverse()]) {
    const small = ring.map(p => ({ x: 5 + (p.x - 5) * .5, y: 7 + (p.y - 7) * .5 }));
    facesOut(s => loft(s, ring, 0, small, 3, '#fff'), [5, 1, -7], 8);
    facesOut(s => loft(s, small, 0, ring, 3, '#fff'), [5, 2, -7], 8);
    facesOut(s => spire(s, ring, 0, { x: 5, y: 7 }, 9, '#fff'), [5, 2, -7], 4);
    facesOut(s => gabled(s, ring, 0, 3, '#fff', '#000'), [5, .5, -7], 6);
    facesOut(s => hipped(s, ring, 0, 3, '#fff'), [5, .5, -7], 6);
    facesOut(s => hipped(s, ring, 0, 3, '#fff', 9), [5, .5, -7], 4);
  }
});

test('a turned shape closes at its top, and a bar runs any way in space', () => {
  // (a drum, a flat step in, a cone; and an onion that widens from a point)
  facesOut(s => turned(s, 2, 3, [[2, 0], [2, 4], [1, 4], [0, 7]], 8, '#fff'), [2, 2, -3], 16 + 16 + 8);
  facesOut(s => turned(s, 2, 3, [[0, 0], [2, 2], [1, 4]], 8, '#fff'), [2, 2, -3], 8 + 16 + 6);
  for (const to of [[4, 3, 9], [2, 9, 0], [2, 3, 6], [-3, -4, -5]]) {
    const middle = [(2 + to[0]) / 2, to[2] / 2, -(3 + to[1]) / 2];
    facesOut(s => bar(s, [2, 3, 0], to, .5, '#fff'), middle, 8);
    facesOut(s => bar(s, [2, 3, 0], to, .5, '#fff', 1), middle, 10);
    facesOut(s => bar(s, [2, 3, 0], to, .5, '#fff', 2), middle, 12);
  }
  assert.equal(circle(0, 0, 2, 12).length, 12);
});
