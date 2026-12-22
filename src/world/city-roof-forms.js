import * as THREE from 'three';
import { edgeLength, cornerAngle, edgeFacade } from './city-building-parts.js';
import { rectangle, turned, circle } from './city-shapes.js';
import { footprintSolids } from './colliders.js';
import { dedupePolygon, offsetPolygon, offsetPolygonMapped } from '../mapgen/polygon-util.js';

// The shapes roofs are made of, as faces in a cell's body mesh, so none of
// them is a draw of its own. All are built at every distance alike: a face
// under .7 m across is lost in the far city (see `stout` in city-far.js), so
// what makes an outline is broader than that, and only what is finer than it
// (boards, soffits, caps, pots) waits for the detailed blocks.

const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const middle = (a, b) => lerp(a, b, .5);
const span = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
// The way out of a wall walked from a to b with the building on the left
const outward = (a, b) => { const l = span(a, b) || 1; return { x: (b.y - a.y) / l, y: -(b.x - a.x) / l }; };
const moved = (p, way, d) => ({ x: p.x + way.x * d, y: p.y + way.y * d });
export const GLAZING = '#5f7f8b', BRICK = '#8a6353', POT = '#6f5a4e';

// An upright face over the line a to b, seen from its right: its foot at y0
// and its head at y1, each a pair where the two ends differ
function upright(bodies, a, b, y0, y1, colour) {
  const [a0, b0] = Array.isArray(y0) ? y0 : [y0, y0], [a1, b1] = Array.isArray(y1) ? y1 : [y1, y1];
  if (b1 > b0) bodies.face(a.x, a0, -a.y, b.x, b0, -b.y, b.x, b1, -b.y, colour);
  if (a1 > a0) bodies.face(a.x, a0, -a.y, b.x, b1, -b.y, a.x, a1, -a.y, colour);
}
// A sloping triangle seen from below
function soffit(bodies, a, ay, b, by, d, dy, colour) {
  const up = -(b.y - a.y) * (d.x - a.x) + (b.x - a.x) * (d.y - a.y) >= 0;
  if (up) bodies.face(a.x, ay, -a.y, d.x, dy, -d.y, b.x, by, -b.y, colour);
  else bodies.face(a.x, ay, -a.y, b.x, by, -b.y, d.x, dy, -d.y, colour);
}

// The faces of a roof as they are laid, kept so that someone up there stands
// on what is drawn (see roofSurface in collision.js)
export class RoofFaces {
  constructor(c) { this.c = c; this.faces = c.distant ? null : []; this.ridge = -Infinity; }
  tri(a, ay, b, by, d, dy, colour = null) {
    if (Math.abs((b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x)) < 1e-4) return;
    // (no color: it is drawn already)
    if (colour) this.c.bodies.slope(a, ay, b, by, d, dy, colour);
    this.ridge = Math.max(this.ridge, ay, by, dy);
    if (this.faces) for (const [p, y] of [[a, ay], [b, by], [d, dy]]) this.faces.push(this.c.east + p.x, y, -(this.c.start + p.y));
  }
  quad(a, ay, b, by, d, dy, e, ey, colour = null) { this.tri(a, ay, b, by, d, dy, colour); this.tri(a, ay, d, dy, e, ey, colour); }
  deck(ring, y, colour = null) {
    const points = dedupePolygon(ring);
    if (points.length < 3) return;
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(points.map(p => new THREE.Vector2(p.x, p.y)), [])) this.tri(points[i], y, points[j], y, points[k], y, colour);
  }
  // The solids under it (see footprintSolids) take its shape for their tops
  stand(solids, eaves) {
    if (!solids.length || !this.faces?.length) return;
    const pitch = { faces: Float32Array.from(this.faces), eaves };
    for (const solid of solids) { solid.ridge = this.ridge; solid.pitch = pitch; }
  }
}
// The solids of a dome, a spire or a hip drawn some other way: `rings`, each
// [its corners, height] from the eaves up, with as many corners as the next (all
// of them at the point it comes to). Flying machines are held up at a solid's
// ridge, out over its eaves too, so a broad one is in levels of about LEVEL
// each. A `cap`, or one too small to set down on, is a single solid and
// `clutter`: a machine slides off it (off one level, it slid into the next).
const LEVEL = 3;
export function tieredSolids(c, rings, under, cap = false) {
  const solids = [];
  if (c.distant) return solids;
  const whole = cap || !broad(rings[0][0]);
  let roof = new RoofFaces(c);
  for (let i = 1; i < rings.length; i++) {
    const [low, y0] = rings[i - 1], [high, y1] = rings[i], n = whole ? 1 : Math.max(1, Math.round((y1 - y0) / LEVEL)), at = j => j < n ? low.map((p, k) => lerp(p, high[k], j / n)) : high;
    for (let j = 0; j < n; j++) {
      const a = at(j), b = at(j + 1), h0 = y0 + (y1 - y0) * j / n, h1 = y0 + (y1 - y0) * (j + 1) / n, last = i === rings.length - 1 && j === n - 1;
      a.forEach((p, k) => { const m = (k + 1) % a.length; roof.quad(p, h0, a[m], h0, b[m], h1, b[k], h1); });
      if (last) roof.deck(b, h1);
      if (whole && !last) continue;
      const [ring, eaves] = whole ? rings[0] : [a, h0], made = footprintSolids(c, ring, eaves, under);
      roof.stand(made, eaves); solids.push(...made); roof = new RoofFaces(c);
    }
  }
  if (whole) for (const solid of solids) solid.clutter = true;
  return solids;
}
// Whether a flying machine has room to set down on something with this
// outline: what is under about 5 m across is `clutter` to it (see roofUnder)
export const broad = ring => offsetPolygon(ring, -2.5).length >= 3;
// What stands on a roof, to walk into or climb onto: `ring` from `under` up to
// `top`. It is no wall down in the street, and nothing lands on it.
export function rooftopSolid(c, ring, top, under) {
  const solid = c.polygonSolid(ring.map(p => [p.x, p.y]), top);
  if (solid) { solid.clutter = true; solid.under = under; }
  return solid;
}

// A footprint with four corners, however its walls bend between them round a
// curved street: the corners' places in it, or null for any other shape
const BEND = .35;
export function fourCorners(ring) {
  const corners = [];
  for (let i = 0; i < ring.length; i++) {
    const angle = cornerAngle(ring, i);
    if (Math.abs(angle - Math.PI) < BEND) continue;
    if (angle > Math.PI || corners.length === 4) return null;
    corners.push(i);
  }
  return corners.length === 4 ? corners : null;
}
// The walls of side k of such a footprint, from corner to corner
function sideOf(ring, corners, k) {
  const out = [], n = ring.length, to = corners[(k + 1) % 4];
  for (let i = corners[k % 4]; ; i = (i + 1) % n) { out.push(ring[i]); if (i === to) return out; }
}
const along = points => { let sum = 0; for (let i = 1; i < points.length; i++) sum += span(points[i - 1], points[i]); return sum; };
const shares = points => { const all = along(points) || 1, out = [0]; let sum = 0; for (let i = 1; i < points.length; i++) out.push((sum += span(points[i - 1], points[i])) / all); out[out.length - 1] = 1; return out; };
function pointAt(points, marks, t) {
  let i = 1;
  while (i < marks.length - 1 && marks[i] < t) i++;
  return lerp(points[i - 1], points[i], (t - marks[i - 1]) / (marks[i] - marks[i - 1] || 1));
}
// The rows a ridged roof is laid in: wherever its front (side k) or its back
// bends, a point `p` on the front, `q` straight across on the back and `r`, the
// ridge, halfway between them
export function ridgeRows(ring, corners, k) {
  const front = sideOf(ring, corners, k), back = sideOf(ring, corners, k + 2).reverse(), a = shares(front), b = shares(back), at = [...a], gap = Math.max(.05, 1.4 / (along(front) || 1));
  for (const t of b) if (at.every(other => Math.abs(other - t) > gap)) at.push(t);
  return at.sort((s, t) => s - t).map(t => { const p = pointAt(front, a, t), q = pointAt(back, b, t); return { p, q, r: middle(p, q) }; });
}
// Which side of a four-cornered footprint a ridged roof has its eaves along,
// or -1 where none would sit: the one with the most street, or (`long`) the
// longer way, as sheds are roofed, or (`across`) a side of the front, so the
// gable looks down on the street. Its ends are single walls, no deeper than `deep`.
export function eavesSide(ring, street, corners, { long = false, across = false, deep = 18 } = {}) {
  const n = ring.length, length = [0, 0, 0, 0], front = [0, 0, 0, 0], walls = [0, 0, 0, 0];
  for (let k = 0; k < 4; k++) for (let i = corners[k]; i !== corners[(k + 1) % 4]; i = (i + 1) % n) { const l = edgeLength(ring, i); length[k] += l; walls[k]++; if (street[i]) front[k] += l; }
  let k = 0;
  if (long) { k = length[0] + length[2] >= length[1] + length[3] ? 0 : 1; if (front[k + 2] > front[k]) k += 2; }
  else { for (let j = 1; j < 4; j++) if (front[j] > front[k]) k = j; if (!front[k]) return -1; if (across) k = (k + 1) % 4; }
  const [near, end0, far, end1] = [0, 1, 2, 3].map(j => (k + j) % 4);
  if (walls[end0] > 1 || walls[end1] > 1 || Math.min(length[end0], length[end1]) < 4.5 || Math.max(length[end0], length[end1]) > deep || Math.min(length[near], length[far]) < 3.5) return -1;
  // (no fan: its rows about as long as one another, and turning gently)
  const rows = ridgeRows(ring, corners, k), across0 = rows.map(({ p, q }) => span(p, q));
  if (Math.min(...across0) < .55 * Math.max(...across0)) return -1;
  for (let i = 1; i < rows.length; i++) { const a = rows[i - 1], c = rows[i]; if (((a.p.x - a.q.x) * (c.p.x - c.q.x) + (a.p.y - a.q.y) * (c.p.y - c.q.y)) / (across0[i - 1] * across0[i]) < .8) return -1; }
  return k;
}

// A gabled roof over rows (see ridgeRows), its ridge following them round a
// bend: eaves `over` out from the front and the back on a band of trim, and
// at each end a gable in the plane of its wall, the roof `verge` out over it
// under a board where that is far enough to need one. `cut` ends it short of
// a wall that stands up past it (see gableFront). Returns what stands on it
// needs: the rows at the eaves, the ridge's height and the slope.
export function ridgedRoof(c, roof, rows, { top, rise, over = [.4, .4], verge = [0, 0], cut = [false, false], tile, trim, wall }) {
  const { bodies } = c, y0 = top + .06, y1 = y0 + rise, last = rows.length - 1;
  const ways = [outward(rows[0].q, rows[0].p), outward(rows[last].p, rows[last].q)];
  const shifted = (row, i, out) => { const way = i === 0 ? ways[0] : i === last ? ways[1] : null; return way ? { p: moved(row.p, way, out(i ? 1 : 0)), q: moved(row.q, way, out(i ? 1 : 0)), r: moved(row.r, way, out(i ? 1 : 0)) } : row; };
  const eave = rows.map(({ p, q, r }) => { const way = { x: (p.x - q.x) / span(p, q), y: (p.y - q.y) / span(p, q) }; return { p: moved(p, way, over[0]), q: moved(q, way, -over[1]), r }; });
  const band = eave.map((row, i) => shifted(row, i, end => verge[end])), laid = eave.map((row, i) => shifted(row, i, end => cut[end] ? -.25 : verge[end]));
  const outline = [...band.map(row => row.p), ...band.map(row => row.q).reverse()];
  bodies.prism(outline, top - .3, y0, trim);
  if (!c.distant) bodies.polygon(outline, top - .3, trim, null, false);
  for (let i = 1; i <= last; i++) {
    const a = laid[i - 1], b = laid[i];
    roof.quad(a.p, y0, b.p, y0, b.r, y1, a.r, y1, tile);
    roof.quad(b.q, y0, a.q, y0, a.r, y1, b.r, y1, tile);
  }
  for (const end of [0, 1]) {
    if (cut[end]) continue;
    const row = rows[end ? last : 0], half = span(row.p, row.q) / 2, [p1, q1] = over.map(out => y0 + rise * out / (half + out)), a = end ? row.p : row.q, b = end ? row.q : row.p, a1 = end ? p1 : q1, b1 = end ? q1 : p1;
    upright(bodies, a, b, top, [a1, b1], wall);
    bodies.face(a.x, a1, -a.y, b.x, b1, -b.y, row.r.x, y1, -row.r.y, wall);
    if (c.distant || verge[end] < .2) continue;
    // The verge: a board down each slope, and its underside back to the wall
    const e = laid[end ? last : 0], out = moved({ x: 0, y: 0 }, ways[end], -verge[end]), back = p => ({ x: p.x + out.x, y: p.y + out.y }), deep = .32;
    for (const [s, sy, t, ty] of [[end ? e.p : e.q, y0, e.r, y1], [e.r, y1, end ? e.q : e.p, y0]]) {
      upright(bodies, s, t, [sy - deep, ty - deep], [sy, ty], trim);
      soffit(bodies, s, sy - deep, t, ty - deep, back(t), ty - deep, trim); soffit(bodies, s, sy - deep, back(t), ty - deep, back(s), sy - deep, trim);
    }
  }
  return { eave: laid, rows, y0, y1, rise, ways };
}

// How far in from its open walls a roof can come up a footprint of any shape
// and still leave a flat a meter wide on top, at most `most`; 0 where it can't.
// It comes straight up over a `closed` wall, one next door's stands against.
export function skirtRun(ring, closed, most) {
  for (let run = most; run > 1.3; run *= .86) if (offsetPolygonMapped(ring, (p, q, k) => closed[k] ? 0 : -(run + .5))) return run;
  return 0;
}
// A roof stepped in from a footprint's open walls at one slope, `run` in and
// `rise` up from `y0` on `base`: every face is one plane, hips, valleys and
// all. Returns the outline it ends in at the top, for a cap or a deck.
export function skirtRoof(c, roof, base, { y0, run, rise, closed, tile, wall }) {
  const n = base.length, y1 = y0 + rise, mapped = offsetPolygonMapped(base, (p, q, k) => closed[k] ? 0 : -run);
  if (!mapped) return null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = base[i], b = base[j], up = mapped.points[mapped.source[i]], to = mapped.points[mapped.source[j]];
    // (the slopes either side of a short closed wall may meet before the top: it leans back to where they do)
    const way = outward(a, b), leans = p => Math.abs((p.x - a.x) * way.x + (p.y - a.y) * way.y) > .02;
    if (!closed[i] || leans(up) || leans(to)) { roof.quad(a, y0, b, y0, to, y1, up, y1, tile); continue; }
    c.bodies.face(a.x, y0, -a.y, b.x, y0, -b.y, to.x, y1, -to.y, wall);
    if (span(up, to) > .01) c.bodies.face(a.x, y0, -a.y, to.x, y1, -to.y, up.x, y1, -up.y, wall);
  }
  roof.ridge = Math.max(roof.ridge, y1);
  return mapped;
}

// A dormer on a roof coming up from an eave `out` in front of wall f at `y`,
// climbing `slope` a meter in: an upright face `w` by `h`, `set` in from the
// eave, a window in it, cheeks back to the roof and a small gable over them
// `peak` high (0 a flat lid). A broad one low on a hipped roof is its cross gable.
export function dormer(c, f, offset, { out, y, slope, set, w, h, peak = 0, foot = y + slope * set - .06, face, tile, glass = null, lit = false }) {
  const { bodies } = c, head = foot + h, front = out - set, half = w / 2;
  const at = (o, d) => { const p = f.position(offset + o, 0, d); return { x: p[0], y: -p[2] }; }, inward = level => out - (level - y) / slope - .05;
  const l = at(-half, front), r = at(half, front), lb = at(-half, inward(head)), rb = at(half, inward(head));
  upright(bodies, l, r, foot, head, face);
  bodies.face(lb.x, head, -lb.y, l.x, foot, -l.y, l.x, head, -l.y, tile);
  bodies.face(r.x, foot, -r.y, rb.x, head, -rb.y, r.x, head, -r.y, tile);
  // (its roof a hand's breadth out all round)
  const lip = .14, lid = head + (peak ? -.02 : .08), le = at(-half - lip, front + lip), re = at(half + lip, front + lip), lt = at(-half - lip, inward(lid)), rt = at(half + lip, inward(lid)), cover = new RoofFaces(c);
  if (peak) {
    const tip = lid + peak, a = at(0, front + lip), b = at(0, inward(tip));
    cover.quad(le, lid, a, tip, b, tip, lt, lid, tile); cover.quad(re, lid, a, tip, b, tip, rt, lid, tile);
    const g = at(0, front);
    bodies.face(l.x, head, -l.y, r.x, head, -r.y, g.x, head + peak * half / (half + lip), -g.y, face);
    if (!c.distant) { upright(bodies, le, a, [lid - .16, tip - .16], [lid, tip], face); upright(bodies, a, re, [tip - .16, lid - .16], [tip, lid], face); }
  } else {
    const back = at(-half - lip, inward(lid + .1)), other = at(half + lip, inward(lid + .1));
    cover.quad(le, lid, re, lid, other, lid + .1, back, lid + .1, tile);
    if (!c.distant) upright(bodies, le, re, lid - .18, lid, face);
  }
  if (glass) f.add(offset, foot + h * .54, front + .03, w - .5, h - .5, .08, lit ? '#e3c38d' : glass, lit ? 'lit' : 'glass');
  if (c.distant) return;
  const solid = rooftopSolid(c, [l, r, at(half, inward(lid + peak)), at(-half, inward(lid + peak))], lid + peak, y);
  if (solid) cover.stand([solid], head);
}

// A chimney stack `w` along its way (`yaw`) and `d` across, from inside the roof at
// `from` up to `to`; close to, its cap and a pair of pots stand on it
export function chimney(c, x, y, yaw, w, d, from, to, colour = BRICK) {
  const tx = Math.cos(yaw), ty = Math.sin(yaw), ring = rectangle(x, y, w, d, tx, ty), { bodies } = c;
  bodies.prism(ring, from, to, colour);
  if (c.distant) { bodies.polygon(ring, to, POT); return; }
  const cap = rectangle(x, y, w + .2, d + .2, tx, ty);
  bodies.prism(cap, to - .08, to + .08, POT); bodies.polygon(cap, to + .08, POT); bodies.polygon(cap, to - .08, POT, null, false);
  const longer = d > w, ux = longer ? -ty : tx, uy = longer ? tx : ty, reach = Math.max(w, d) * .25;
  for (const side of [-1, 1]) {
    const pot = circle(x + ux * side * reach, y + uy * side * reach, .13, 6, yaw);
    bodies.prism(pot, to + .06, to + .5, '#a8674f'); bodies.polygon(pot, to + .5, '#3b322e');
  }
  rooftopSolid(c, cap, to + .08, from);
}

// A lantern along the ridge of a shed or a long shop between two shares of
// its way: a glazed storey `high` and 2 x `half` wide, straddling the ridge
// under a small roof of its own
export function ridgeLantern(c, laid, { from = .2, to = .8, half = 1.3, high = 1.15, tile, trim }) {
  const { bodies } = c, ridge = laid.eave.map(row => row.r), marks = shares(ridge), length = along(ridge);
  if (length * (to - from) < 4) return;
  const ts = [from, ...marks.filter(t => t > from + .04 && t < to - .04), to], slope = laid.rise / (span(laid.eave[0].p, laid.eave[0].q) / 2);
  const across = ts.map(t => { let i = 1; while (i < marks.length - 1 && marks[i] < t) i++; const u = (t - marks[i - 1]) / (marks[i] - marks[i - 1] || 1), a = laid.eave[i - 1], b = laid.eave[i], p = lerp(a.p, b.p, u), q = lerp(a.q, b.q, u), l = span(p, q) || 1; return { x: (p.x - q.x) / l, y: (p.y - q.y) / l }; });
  const at = ts.map((t, i) => { const r = pointAt(ridge, marks, t), u = across[i]; return { r, p: moved(r, u, half), q: moved(r, u, -half), pe: moved(r, u, half + .3), qe: moved(r, u, -half - .3) }; });
  const foot = laid.y1 - slope * half - .1, head = laid.y1 + high, tip = head + .55, last = at.length - 1;
  for (let i = 1; i <= last; i++) {
    const a = at[i - 1], b = at[i];
    upright(bodies, a.p, b.p, foot, head, GLAZING); upright(bodies, b.q, a.q, foot, head, GLAZING);
    bodies.slope(a.pe, head, b.pe, head, b.r, tip, tile); bodies.slope(a.pe, head, b.r, tip, a.r, tip, tile);
    bodies.slope(a.qe, head, b.qe, head, b.r, tip, tile); bodies.slope(a.qe, head, b.r, tip, a.r, tip, tile);
    // (a curb under the glass, the bars between its panes and a board over it)
    if (!c.distant) for (const [s, e] of [[a.p, b.p], [b.q, a.q]]) {
      const f = edgeFacade(c, s, e), bars = Math.max(1, Math.round(f.span / 2.2));
      f.add(0, (foot + laid.y1) / 2 + .14, .03, f.span, laid.y1 - foot + .28, 0, trim, 'inlay'); f.add(0, head - .09, .03, f.span, .18, 0, trim, 'inlay');
      for (let k = 0; k <= bars; k++) f.add((k / bars - .5) * (f.span - .12), (laid.y1 + .28 + head - .18) / 2, .03, .12, head - laid.y1 - .46, 0, trim, 'inlay');
    }
  }
  for (const [a, b, r] of [[at[0].q, at[0].p, at[0].r], [at[last].p, at[last].q, at[last].r]]) { upright(bodies, a, b, foot, head, trim); bodies.face(a.x, head, -a.y, b.x, head, -b.y, r.x, tip, -r.y, trim); }
  if (!c.distant) for (let i = 1; i <= last; i++) rooftopSolid(c, [at[i - 1].p, at[i].p, at[i].q, at[i - 1].q], head + .3, laid.y0);
}

// The outline of a gable that stands up past the roof behind it, over a front
// `half` wide either way: points [out from its middle, height] from its foot at
// `y0` up to the middle. In steps, as a neck between shoulders, or straight.
// The roof's ridge is at `y1`, falling `slope` a meter either way.
export function gableProfile(kind, half, y0, y1, slope) {
  const over = x => y1 - slope * x, points = [[half, y0]];
  if (kind === 'steps') {
    const steps = half > 4.6 ? 4 : 3, wide = half / (steps - .35);
    for (let k = 0; k < steps; k++) {
      const x1 = Math.max(0, half - wide * (k + 1)), y = k === steps - 1 ? y1 + .75 : over(x1) + .35;
      points.push([half - wide * k, y], [x1, y]);
    }
  } else if (kind === 'neck') {
    const neck = Math.max(1.15, half * .42), low = over(half * .7), high = y1 + .3;
    points.push([half, low], [neck, over(neck) + .35], [neck, high], [0, high + .85]);
  } else points.push([half, y0 + .8], [0, y1 + .65]);
  return points;
}
// A wall in a front's own plane with such an outline, under a coping. Returns
// how high it stands. (Each rise of the outline is a band right across it;
// `backless` it is its front and its coping only.)
export function standingWall(c, f, points, { out = 0, thick = .42, wall, coping, backless = false }) {
  const { bodies } = c, at = (o, d) => { const p = f.position(o, 0, d); return { x: p[0], y: -p[2] }; };
  for (let i = 1; i < points.length; i++) {
    const [x0, h0] = points[i - 1], [x1, h1] = points[i], [fl0, fr0, fl1, fr1] = [-x0, x0, -x1, x1].map(o => at(o, out)), [bl0, br0, bl1, br1] = [-x0, x0, -x1, x1].map(o => at(o, out - thick));
    if (h1 > h0 + 1e-6) {
      bodies.face(fl0.x, h0, -fl0.y, fr0.x, h0, -fr0.y, fr1.x, h1, -fr1.y, wall); if (x1 > 0) bodies.face(fl0.x, h0, -fl0.y, fr1.x, h1, -fr1.y, fl1.x, h1, -fl1.y, wall);
      if (!backless) { bodies.face(br0.x, h0, -br0.y, bl0.x, h0, -bl0.y, bl1.x, h1, -bl1.y, wall); if (x1 > 0) bodies.face(br0.x, h0, -br0.y, bl1.x, h1, -bl1.y, br1.x, h1, -br1.y, wall); }
    }
    if (x0 === x1) { if (h1 > h0) { upright(bodies, bl0, fl0, h0, h1, wall); upright(bodies, fr0, br0, h0, h1, wall); } continue; }
    bodies.slope(fl0, h0, fl1, h1, bl1, h1, coping); bodies.slope(fl0, h0, bl1, h1, bl0, h0, coping);
    bodies.slope(fr0, h0, fr1, h1, br1, h1, coping); bodies.slope(fr0, h0, br1, h1, br0, h0, coping);
  }
  return points.at(-1)[1];
}

// A sawtooth roof over a four-sided shed: teeth along its length, each with an
// upright light at its high end, all looking the one way, north. `rows` as
// ridgeRows gives them, its first and last.
export function sawtoothRoof(c, roof, rows, { top, rise = 2.5, tile, trim, wall }) {
  const { bodies } = c, first = rows[0], last = rows.at(-1), y0 = top + .06, y1 = y0 + rise, length = (span(first.p, last.p) + span(first.q, last.q)) / 2, teeth = Math.max(2, Math.round(length / 7));
  const north = last.r.y >= first.r.y, solids = [];
  for (let k = 0; k < teeth; k++) {
    // (from its low end to its high one)
    const t0 = (north ? k : k + 1) / teeth, t1 = (north ? k + 1 : k) / teeth, a = lerp(first.p, last.p, t0), b = lerp(first.q, last.q, t0), p = lerp(first.p, last.p, t1), q = lerp(first.q, last.q, t1), foot = y0 + .1;
    const faces = new RoofFaces(c);
    faces.quad(a, foot, b, foot, q, y1, p, y1, tile);
    roof.ridge = Math.max(roof.ridge, y1);
    // The light, on a curb and under a board, and the shed's own walls up its sides
    const [l, r] = north ? [p, q] : [q, p];
    upright(bodies, l, r, y0, y1, GLAZING);
    if (north) { upright(bodies, a, p, y0, [foot, y1], wall); upright(bodies, q, b, y0, [y1, foot], wall); }
    else { upright(bodies, p, a, y0, [y1, foot], wall); upright(bodies, b, q, y0, [foot, y1], wall); }
    if (!c.distant) {
      const f = edgeFacade(c, l, r), bars = Math.max(2, Math.round(f.span / 2.4));
      f.add(0, y0 + .22, .03, f.span, .44, 0, wall, 'inlay'); f.add(0, y1 - .11, .03, f.span, .22, 0, trim, 'inlay');
      for (let i = 0; i <= bars; i++) f.add((i / bars - .5) * (f.span - .16), (y0 + .44 + y1 - .22) / 2, .03, .16, rise - .66, 0, trim, 'inlay');
      const solid = c.polygonSolid((north ? [a, p, q, b] : [p, a, b, q]).map(each => [each.x, each.y]), y0);
      if (solid) { solid.under = top; faces.stand([solid], y0); solids.push(solid); }
    }
  }
  return solids;
}

// A round-backed roof over a four-sided shed, its curve in `facets`, with the
// ends closed in its walls' color round a big light
export function vaultRoof(c, roof, rows, { top, rise, facets = 8, tile, trim, wall }) {
  const { bodies } = c, y0 = top + .06, ends = [rows[0], rows.at(-1)], ways = [outward(ends[0].q, ends[0].p), outward(ends[1].p, ends[1].q)];
  const curve = Array.from({ length: facets + 1 }, (_, i) => { const a = Math.PI * i / facets; return [(1 - Math.cos(a)) / 2, y0 + rise * Math.sin(a)]; });
  for (let i = 1; i <= facets; i++) {
    const [s0, h0] = curve[i - 1], [s1, h1] = curve[i], out = (row, s, end) => moved(lerp(row.p, row.q, s), ways[end], .3);
    roof.quad(out(ends[0], s0, 0), h0, out(ends[1], s0, 1), h0, out(ends[1], s1, 1), h1, out(ends[0], s1, 0), h1, tile);
  }
  for (const [end, row] of ends.entries()) {
    const [a, b] = end ? [row.p, row.q] : [row.q, row.p], at = s => lerp(row.p, row.q, s), order = end ? curve : curve.slice().reverse();
    for (let i = 1; i < facets; i++) { const [s0, h0] = order[i], [s1, h1] = order[i + 1], p = at(s0), q = at(s1); bodies.face(a.x, y0, -a.y, q.x, h1, -q.y, p.x, h0, -p.y, wall); }
    const f = edgeFacade(c, a, b), wide = f.span * .5;
    f.add(0, y0 + rise * .36, .04, wide, rise * .56, .08, GLAZING, 'glass');
    if (!c.distant) for (const k of [-1, 0, 1]) f.add(k * wide / 3, y0 + rise * .36, .1, .12, rise * .56, .05, trim);
  }
}

// A turret over a street corner: a drum of eight sides standing a little
// out from both walls on a corbel, windowed all round, under a bell cap.
// (`x`, `y`) is its middle, `top` the head of the walls it stands over.
export function turret(c, x, y, { radius, top, high, cap, wall, trim, tile, glass, seed }) {
  const { bodies } = c, turn = Math.PI / 8, y1 = top + high;
  turned(bodies, x, y, [[radius * .66, top - .95, wall], [radius, top - .2, trim], [radius + .14, top - .2, trim], [radius + .14, top + .14, trim], [radius, top + .14, wall], [radius, y1 - .3, trim], [radius + .34, y1 - .1, trim], [radius + .34, y1 + .14]], 8, wall, turn);
  turned(bodies, x, y, [[radius + .22, y1 + .12], [radius * .74, y1 + cap * .3], [radius * .36, y1 + cap * .66], [0, y1 + cap]], 8, tile, turn);
  const ring = circle(x, y, radius, 8, turn);
  ring.forEach((p, i) => {
    const f = edgeFacade(c, p, ring[(i + 1) % 8]), lit = (seed + i * 5) % 9 === 0, h = Math.min(2, high - 1.5);
    f.add(0, top + .75 + h / 2, .02, f.span * .56, h, .06, lit ? '#e3c38d' : glass, lit ? 'lit' : 'glass');
    if (!c.distant) f.add(0, top + .68, .1, f.span * .56 + .2, .14, .24, trim);
  });
  if (!c.distant) { turned(bodies, x, y, [[.09, y1 + cap - .35], [.07, y1 + cap + .7], [.2, y1 + cap + .85], [0, y1 + cap + 1.25]], 6, '#c9a24f'); rooftopSolid(c, circle(x, y, radius, 8, turn), y1 + cap * .3, top - .95); }
}

// A mill's round chimney, tapering from `foot` to `top` with a collar at its head
export function smokestack(c, x, y, { foot, top, radius, colour }) {
  const high = top - foot;
  turned(c.bodies, x, y, [[radius + .35, foot, colour], [radius + .35, foot + 2.2, '#d6c1a0'], [radius, foot + 2.5, colour], [radius * .7, top - high * .12, '#d6c1a0'], [radius * .7 + .28, top - high * .1, colour], [radius * .7 + .22, top, '#3d3835']], c.distant ? 6 : 8, colour, Math.PI / 8);
  if (!c.distant) rooftopSolid(c, circle(x, y, radius + .35, 8, Math.PI / 8), top, foot);
}

// A water tank: a wooden drum under a cone, on legs round its riser
export function waterTank(c, x, y, yaw, floor, size = 1) {
  const { bodies } = c, tx = Math.cos(yaw), ty = Math.sin(yaw), deck = floor + 2.6 * size, head = deck + 3 * size, r = 1.8 * size, iron = '#4d4f4c';
  if (!c.distant) for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) bodies.prism(rectangle(x + (tx * s - ty * t) * 1.2 * size, y + (ty * s + tx * t) * 1.2 * size, .3, .3, tx, ty), floor - .02, deck, iron);
  bodies.prism(rectangle(x, y, .9, .9, tx, ty), floor - .02, deck, '#6d6f6a');
  turned(bodies, x, y, [[r + .15, deck, iron], [r + .15, deck + .22, iron], [r, deck + .22, '#86634b'], [r * .95, head, '#59606a'], [r + .22, head - .04, '#59606a'], [0, head + 1.15 * size]], c.distant ? 8 : 10, '#86634b', yaw);
  if (c.distant) return;
  bodies.polygon(circle(x, y, r + .15, 10, yaw), deck, iron, null, false);
  for (const share of [.25, .5, .75]) bodies.prism(circle(x, y, r * (1 - .05 * share) + .03, 10, yaw), deck + (head - deck) * share, deck + (head - deck) * share + .12, '#5a4335');
  rooftopSolid(c, circle(x, y, r, 8, yaw), head + .4, floor - .18);
}
