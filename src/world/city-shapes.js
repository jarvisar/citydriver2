import { signedArea } from '../mapgen/polygon-util.js';

// Tapering, turned and pitched shapes for towers and roofs, as faces in a
// cell's body mesh (see Surface), so none of them is a draw of its own. Rings
// are map points {x, y}, wound either way; heights are world heights. Every
// face looks outward. None has a bottom, and only what says so has a top.
// The far city leaves out faces under .7 m across unless they stand 2.5 m
// tall (see `stout` in city-far.js), so what should show from afar is chunky.
const ccw = ring => signedArea(ring) < 0 ? ring.slice().reverse() : ring;

// A ring of `sides` corners round (x, y); `turn` turns the first of them
export const circle = (x, y, radius, sides = 10, turn = 0) => Array.from({ length: sides }, (_, k) => {
  const a = turn + k / sides * Math.PI * 2;
  return { x: x + Math.cos(a) * radius, y: y + Math.sin(a) * radius };
});
// A rectangle `w` along the unit direction (tx, ty) and `d` across it
export const rectangle = (x, y, w, d, tx = 1, ty = 0) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: x + tx * a * w / 2 - ty * b * d / 2, y: y + ty * a * w / 2 + tx * b * d / 2 }));

// The sides between two rings of as many corners each, wound the same way,
// `lower` at y0 and `upper` over it at y1: a batter, a mansard, a drum
export function loft(bodies, lower, y0, upper, y1, colour) {
  const n = lower.length, back = signedArea(lower) < 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, k = back ? j : i, m = back ? i : j, a = lower[k], b = lower[m], c = upper[m], d = upper[k];
    bodies.face(a.x, y0, -a.y, b.x, y0, -b.y, c.x, y1, -c.y, colour);
    bodies.face(a.x, y0, -a.y, c.x, y1, -c.y, d.x, y1, -d.y, colour);
  }
}
// The sides from a ring up to a point
export function spire(bodies, ring, y0, apex, y1, colour) {
  const points = ccw(ring);
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    bodies.face(a.x, y0, -a.y, b.x, y0, -b.y, apex.x, y1, -apex.y, colour);
  });
}
// A turned shape round (x, y): `profile` is [radius, height, colour] from the
// bottom up, each color that of the band above it (or `colour`). A radius of
// 0 comes to a point; two rings at one height are a flat step, facing up
// where the shape narrows and down where it widens. The top is closed.
export function turned(bodies, x, y, profile, sides, colour, turn = 0) {
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, y0, own] = profile[i], [r1, y1] = profile[i + 1], paint = own ?? colour;
    if (r0 < 1e-3 && r1 < 1e-3) continue;
    if (r1 < 1e-3) spire(bodies, circle(x, y, r0, sides, turn), y0, { x, y }, y1, paint);
    else if (r0 < 1e-3) circle(x, y, r1, sides, turn).forEach((a, k, ring) => { const b = ring[(k + 1) % sides]; bodies.face(x, y0, -y, b.x, y1, -b.y, a.x, y1, -a.y, paint); });
    else loft(bodies, circle(x, y, r0, sides, turn), y0, circle(x, y, r1, sides, turn), y1, paint);
  }
  const [r, top, own] = profile.at(-1);
  if (r >= 1e-3) bodies.polygon(circle(x, y, r, sides, turn), top, own ?? profile.at(-2)?.[2] ?? colour);
}
// A straight bar between two points in space ([x, y, height]), `thick` square,
// open at its ends (`ends` 1 closes the far one, 2 both): a mast's leg, a
// brace, a crane's jib
export function bar(bodies, from, to, thick, colour, ends = 0) {
  const [ax, ay, ah] = from, [bx, by, bh] = to, dx = bx - ax, dh = bh - ah, dz = ay - by, length = Math.hypot(dx, dh, dz);
  if (length < 1e-6) return;
  // (two directions square to it, one of them level)
  const level = Math.hypot(dx, dz), ux = level > 1e-6 ? -dz / level : 1, uz = level > 1e-6 ? dx / level : 0;
  const vx = dh * uz / length, vh = (dz * ux - dx * uz) / length, vz = -dh * ux / length, h = thick / 2;
  const corner = ([x, y, up], s, t) => [x + (ux * s + vx * t) * h, up + vh * t * h, -y + (uz * s + vz * t) * h];
  const round = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let k = 0; k < 4; k++) {
    const [s0, t0] = round[k], [s1, t1] = round[(k + 1) % 4], a = corner(from, s0, t0), b = corner(from, s1, t1), c = corner(to, s1, t1), d = corner(to, s0, t0);
    bodies.face(...a, ...b, ...c, colour); bodies.face(...a, ...c, ...d, colour);
  }
  for (const [at, order] of [[to, [0, 1, 2, 3]], [from, [3, 2, 1, 0]]].slice(0, ends)) {
    const [a, b, c, d] = order.map(k => corner(at, ...round[k]));
    bodies.face(...a, ...b, ...c, colour); bodies.face(...a, ...c, ...d, colour);
  }
}

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
// A gabled roof over a four-cornered ring, its ridge from the middle of side
// 1 to the middle of side 3 (so along sides 0 and 2), `wall` closing the gables
export function gabled(bodies, ring, y0, rise, colour, wall) {
  const [a, b, c, d] = ccw(ring), p = mid(d, a), q = mid(b, c), y1 = y0 + rise;
  bodies.slope(a, y0, b, y0, q, y1, colour); bodies.slope(a, y0, q, y1, p, y1, colour);
  bodies.slope(c, y0, d, y0, p, y1, colour); bodies.slope(c, y0, p, y1, q, y1, colour);
  bodies.face(b.x, y0, -b.y, c.x, y0, -c.y, q.x, y1, -q.y, wall);
  bodies.face(d.x, y0, -d.y, a.x, y0, -a.y, p.x, y1, -p.y, wall);
}
// A hipped roof over a four-cornered ring, its ridge along the longer way
// and `run` in from each end (half the shorter side by default)
export function hipped(bodies, ring, y0, rise, colour, run = null) {
  let r = ccw(ring);
  const side = i => Math.hypot(r[(i + 1) % 4].x - r[i].x, r[(i + 1) % 4].y - r[i].y);
  if (side(0) < side(1)) r = [r[1], r[2], r[3], r[0]];
  const [a, b, c, d] = r, p = mid(d, a), q = mid(b, c), length = Math.hypot(q.x - p.x, q.y - p.y) || 1, t = Math.min(.5, (run ?? side(1) / 2) / length), y1 = y0 + rise;
  const e = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }, f = { x: q.x + (p.x - q.x) * t, y: q.y + (p.y - q.y) * t };
  if (t > .499) { spire(bodies, r, y0, mid(e, f), y1, colour); return; }
  bodies.slope(a, y0, b, y0, f, y1, colour); bodies.slope(a, y0, f, y1, e, y1, colour);
  bodies.slope(c, y0, d, y0, e, y1, colour); bodies.slope(c, y0, e, y1, f, y1, colour);
  bodies.slope(b, y0, c, y0, f, y1, colour); bodies.slope(d, y0, a, y0, e, y1, colour);
}
