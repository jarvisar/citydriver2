import { roofAt } from '../src/collision.js';
import { insidePolygon, polygonBounds } from '../src/mapgen/polygon-util.js';

// How a roof is stood on against how it is drawn, over the outline `ring`
// ({ x, y } map points) and from `floor` up: the highest faces of `bodies` (a
// Surface) that look up, wherever they are even enough to stand on, and the
// colliders under them ({ top, corners, pitch }). Returns the area looked at,
// the area where the two are more than `most` apart, and the worst of it.
export function roofSpots(bodies, solids, ring, floor, most = .5) {
  const CELL = .4, EVEN = 2, { minX, minY, maxX, maxY } = polygonBounds(ring), nx = Math.ceil((maxX - minX) / CELL), ny = Math.ceil((maxY - minY) / CELL), top = new Float32Array(nx * ny).fill(-Infinity), steep = new Float32Array(nx * ny), p = bodies.positions;
  for (let o = 0; o < p.length; o += 9) {
    const ax = p[o], ay = -p[o + 2], ah = p[o + 1], ux = p[o + 3] - ax, uy = -p[o + 5] - ay, uh = p[o + 4] - ah, vx = p[o + 6] - ax, vy = -p[o + 8] - ay, vh = p[o + 7] - ah, up = ux * vy - uy * vx, rise = Math.hypot(uy * vh - uh * vy, uh * vx - ux * vh);
    if (up < 1e-6) continue;
    const from = (a, b, c, low) => Math.max(0, Math.ceil((Math.min(a, b, c) - low) / CELL - .5)), to = (a, b, c, low, n) => Math.min(n - 1, Math.floor((Math.max(a, b, c) - low) / CELL - .5));
    for (let i = from(ax, ax + ux, ax + vx, minX); i <= to(ax, ax + ux, ax + vx, minX, nx); i++) for (let j = from(ay, ay + uy, ay + vy, minY); j <= to(ay, ay + uy, ay + vy, minY, ny); j++) {
      const x = minX + (i + .5) * CELL - ax, y = minY + (j + .5) * CELL - ay, s = (x * vy - y * vx) / up, t = (ux * y - uy * x) / up, h = ah + uh * s + vh * t;
      if (s >= 0 && t >= 0 && s + t <= 1 && h > top[i * ny + j]) { top[i * ny + j] = h; steep[i * ny + j] = rise / up; }
    }
  }
  const colliders = solids.filter(solid => solid.corners && solid.top !== undefined).map(solid => {
    const x = solid.corners.reduce((sum, q) => sum + q.x, 0) / solid.corners.length, z = solid.corners.reduce((sum, q) => sum + q.z, 0) / solid.corners.length;
    return { ...solid, x, z, reach: Math.max(...solid.corners.map(q => Math.hypot(q.x - x, q.z - z))) };
  }), chunks = [{ collisionBounds: { minX: -Infinity, maxX: Infinity, minZ: -Infinity, maxZ: Infinity }, features: { colliders } }];
  let seen = 0, off = 0, worst = null;
  for (let i = EVEN; i < nx - EVEN; i++) for (let j = EVEN; j < ny - EVEN; j++) {
    const k = i * ny + j, h = top[k], at = { x: minX + (i + .5) * CELL, y: minY + (j + .5) * CELL };
    if (h < floor || steep[k] > 3 || [k - EVEN, k + EVEN, k - EVEN * ny, k + EVEN * ny].some(next => Math.abs(top[next] - h) > steep[k] * EVEN * CELL * 1.6 + .35) || !insidePolygon(at, ring)) continue;
    const by = h - roofAt(chunks, { x: at.x, z: -at.y }, Infinity);
    seen++;
    if (Math.abs(by) <= most) continue;
    off++; if (!worst || Math.abs(by) > Math.abs(worst.by)) worst = { by, h, ...at };
  }
  return { seen: seen * CELL * CELL, off: off * CELL * CELL, worst: worst && `${worst.by.toFixed(1)} m at ${worst.x.toFixed(1)}, ${worst.y.toFixed(1)}, drawn ${worst.h.toFixed(1)} up` };
}
