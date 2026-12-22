import * as THREE from 'three';
import { PAVEMENT_LEVEL as G } from './city-route.js';
import { edgeFacade } from './city-building-parts.js';
import { nightLit } from './city-glass.js';
import { bar } from './city-shapes.js';
import { RoofFaces, tieredSolids } from './city-roof-forms.js';
import { Surface } from './surface.js';
import { randomAt } from './route.js';
import { faceYaw, itemFrame } from './city-layout-render.js';
import { insidePolygon } from '../mapgen/polygon-util.js';
import { buildMonument } from './city-monuments.js';
import { STALL_COLOURS } from './city-parks.js';
import { basinRim, basinWater } from './city-public-space-geometry.js';

// The tall ones of the quieter streets: water towers, windmills on their
// greens and a garden's pagoda. (See tall-landmarks.js for what a kind is.)
const TAU = Math.PI * 2;
const STONE = '#e3d7bd', TRIM = '#efe4c9', COPPER = '#62958b', COPPER_DEEP = '#578880', GOLD = '#d8b25a', IRON = '#687c7b', PANE = '#435660', LIT = '#e3c38d', DOOR = '#4d6b62', SLATE = '#5f676e', BRICK = '#a65e52', BRICK_PALE = '#b7795b', TILE = '#a35f4a', TIMBER = '#7a644e';

// The pieces these are made of, in a building's own axes: u along its street,
// v into its lot, and heights over the pavement. All but the panes and small
// boxes are faces in the cell's body mesh. The far city leaves out what faces
// down, so a flare over .31 m out per meter of rise is gone from there.
function pieces({ c, at, bodies = c.bodies, solidBody, onLot }) {
  const near = !c.distant, paint = (colour, i) => Array.isArray(colour) ? colour[i % colour.length] : colour;
  const point = (u, v) => { const p = at(u, v); return { x: p.x, y: p.s }; };
  const spot = (u, y, v) => { const p = at(u, v); return [p.x, p.s, G + y]; };
  // n corners round (u, v), side k running on from corner k and side 0 square to the street
  const ring = (n, r, u = 0, v = 0) => Array.from({ length: n }, (_, k) => { const a = -Math.PI / 2 + (k - .5) / n * TAU; return point(u + Math.cos(a) * r, v + Math.sin(a) * r); });
  const rect = (w, d, u = 0, v = 0) => [point(u - w / 2, v - d / 2), point(u + w / 2, v - d / 2), point(u + w / 2, v + d / 2), point(u - w / 2, v + d / 2)];
  const loft = (a, ya, b, yb, colour) => a.forEach((p, i) => {
    const j = (i + 1) % a.length, q = a[j], s = b[j], t = b[i], own = paint(colour, i);
    bodies.face(p.x, G + ya, -p.y, q.x, G + ya, -q.y, s.x, G + yb, -s.y, own); bodies.face(p.x, G + ya, -p.y, s.x, G + yb, -s.y, t.x, G + yb, -t.y, own);
  });
  const cone = (a, y, [tip, top], colour) => a.forEach((p, i) => { const q = a[(i + 1) % a.length]; bodies.face(p.x, G + y, -p.y, q.x, G + y, -q.y, tip.x, G + top, -tip.y, paint(colour, i)); });
  // A flat top (or underside) over a convex ring, and one between two rings
  const flat = (a, y, colour, up = true) => { for (let i = 1; i < a.length - 1; i++) bodies.flat(a[0], a[i], a[i + 1], G + y, colour, null, up); };
  const shelf = (inner, outer, y, colour, up = true) => inner.forEach((p, i) => {
    const j = (i + 1) % inner.length;
    bodies.flat(p, inner[j], outer[j], G + y, colour, null, up); bodies.flat(p, outer[j], outer[i], G + y, colour, null, up);
  });
  // A turned shape of n sides: [radius, height, colour] from the bottom up,
  // each color its band's; two radii at one height are a flat step
  const turned = (n, profile, colour, u = 0, v = 0) => {
    for (let i = 0; i < profile.length - 1; i++) {
      const [r0, y0, own = colour] = profile[i], [r1, y1] = profile[i + 1], a = ring(n, r0, u, v);
      if (r1 < 1e-3) cone(a, y0, [point(u, v), y1], own);
      else if (y0 === y1) shelf(r1 < r0 ? ring(n, r1, u, v) : a, r1 < r0 ? a : ring(n, r1, u, v), y0, paint(own, 0), r1 < r0);
      else loft(a, y0, ring(n, r1, u, v), y1, own);
    }
  };
  // A course standing `out` from a wall of radius r, weathered on top; from afar its face alone
  const band = (n, r, y0, y1, out, colour, u = 0, v = 0) => turned(n, near ? [[r - .1, y0], [r + out, y0], [r + out, y1], [r - .1, y1 + out * .7]] : [[r + out, y0], [r + out, y1]], colour, u, v);
  const block = (a, y0, y1, colour, top = colour, under = false) => { loft(a, y0, a, y1, colour); if (top) flat(a, y1, paint(top, 0)); if (under) flat(a, y0, paint(colour, 0), false); };
  // A straight beam between two points [u, height, v] (see bar, for `ends`)
  const beam = (from, to, thick, colour, ends) => bar(bodies, spot(...from), spot(...to), thick, colour, near ? ends : 0);
  // and a flat one, seen from both sides, for a brace a long way off
  const strap = (from, to, wide, colour) => {
    const [a, b, d, e] = [[from, -1], [from, 1], [to, 1], [to, -1]].map(([q, side]) => { const p = point(q[0], q[2]); return [p.x, G + q[1] + side * wide / 2, -p.y]; });
    for (const [x, y, z] of [[a, b, d], [a, d, e], [d, b, a], [e, d, a]]) bodies.face(...x, ...y, ...z, colour);
  };
  // The wall over side k of a ring (see edgeFacade)
  const wall = (n, r, k, u = 0, v = 0) => { const a = ring(n, r, u, v); return edgeFacade(c, a[k % n], a[(k + 1) % n]); };
  const patch = (f, points, colour) => { const p = points.map(([o, y, out]) => f.position(o, G + y, out)); for (let i = 1; i < p.length - 1; i++) bodies.face(...p[0], ...p[i], ...p[i + 1], colour); };
  // A pane of a room that is lit after dark, seen from any distance
  const lamp = near ? { kind: 'glass', glass: nightLit(PANE, 0) } : { kind: 'lit', glass: LIT };
  // An opening in a wall under a round arch, w by h from `y` up: a pane set
  // back in a stone surround that stands `proud` of the wall. `lean` is how
  // much further back the wall is at the opening's top than at its foot,
  // where `f` stands. A `plain` one, high up, is flat.
  const arched = (f, o, y, w, h, { frame = TRIM, glass = PANE, kind = 'glass', border = .24, proud = .24, lean = 0, sill = true, plain = false, fill = null } = {}) => {
    if (!near) { f.add(o, G + y + h / 2, .1, w, h * .95, .1, glass, kind); return; }
    const a = w / 2, b = a + border, spring = y + h - a, top = y + h + border, foot = -lean - .04;
    if (fill) fill(); else f.add(o, G + y + h / 2, .04, w, h, .1, glass, kind);
    const arc = [0, 1, 2, 3, 4].map(k => [o - Math.cos(k * Math.PI / 4) * a, spring + Math.sin(k * Math.PI / 4) * a]);
    for (const side of [-1, 1]) {
      const wind = points => side < 0 ? points : points.slice().reverse(), x = d => o + side * d, curve = side < 0 ? arc.slice(0, 3) : arc.slice(2).reverse();
      patch(f, wind([[x(b), y, proud], [x(a), y, proud], [x(a), spring, proud], [x(b), spring, proud]]), frame);
      patch(f, wind([[x(b), top, proud], [x(b), spring, proud], ...curve.map(([cx, cy]) => [cx, cy, proud]), [o, top, proud]]), frame);
      if (plain) continue;
      patch(f, wind([[x(b), y, foot], [x(b), y, proud], [x(b), top, proud], [x(b), top, foot]]), frame);
      patch(f, wind([[x(a), y, proud], [x(a), y, .08], [x(a), spring, .08], [x(a), spring, proud]]), frame);
    }
    if (plain) return;
    patch(f, [[o - b, top, proud], [o + b, top, proud], [o + b, top, foot], [o - b, top, foot]], frame);
    for (let k = 0; k < 4; k++) patch(f, [[...arc[k], proud], [...arc[k], .08], [...arc[k + 1], .08], [...arc[k + 1], proud]], frame);
    if (sill) f.add(o, G + y - .1, proud / 2 + .02, w + border * 2 + .2, .22, proud + .22, frame);
  };
  // Double doors under an arch, a fanlight over them lit after dark
  const doorway = (f, o, y, w, h, colour, frame = STONE, lean = 0) => {
    const leaf = h - w / 2 - .06;
    arched(f, o, y, w, h, { frame, border: .38, proud: .34, lean, sill: false, glass: nightLit(PANE, 0), fill: () => {
      f.add(o, G + y + leaf + (h - leaf) / 2, .02, w, h - leaf, .08, nightLit(PANE, 0), 'glass');
      for (const side of [-1, 1]) {
        f.add(o + side * w / 4, G + y + leaf / 2, .13, w / 2 - .05, leaf, .16, colour);
        f.add(o + side * w / 4, G + y + leaf * .72, .22, w / 2 - .5, leaf * .3, .05, nightLit(PANE, 2), 'glass');
        f.add(o + side * .16, G + y + 1.15, .26, .06, .36, .1, GOLD);
      }
    } });
  };
  // A square-headed window: a frame, its pane, a sill and glazing bars
  const window = (f, o, y, w, h, { frame = TRIM, glass = PANE, kind = 'glass', bars = true } = {}) => {
    f.add(o, G + y + h / 2, .06, w + .3, h + .3, .16, frame); f.add(o, G + y + h / 2, .15, w, h, .08, glass, kind);
    if (!near) return;
    if (bars) { f.add(o, G + y + h / 2, .2, .08, h, .06, frame); f.add(o, G + y + h * .6, .2, w, .08, .06, frame); }
    f.add(o, G + y - .22, .16, w + .6, .16, .4, frame);
  };
  // A rail round a gallery of radius r whose deck is at y, that keeps someone
  // on foot in (its solids as low as a deck's: see `rail` in tall-modern.js)
  const railing = (n, r, y, colour, u = 0, v = 0, height = 1.05) => {
    if (!near) return;
    const at = k => { const a = -Math.PI / 2 + (k - .5) / n * TAU; return [u + Math.cos(a) * r, v + Math.sin(a) * r]; }, wide = 2 * r * Math.sin(Math.PI / n) > 3.2;
    const outer = ring(n, r + .08, u, v), inner = ring(n, r - .08, u, v);
    for (let k = 0; k < n; k++) {
      const [u0, v0] = at(k), [u1, v1] = at(k + 1), next = (k + 1) % n;
      solid([outer[k], outer[next], inner[next], inner[k]], y + .65, y);
      beam([u0, y, v0], [u0, y + height + .12, v0], .16, colour, 1);
      if (wide) beam([(u0 + u1) / 2, y, (v0 + v1) / 2], [(u0 + u1) / 2, y + height, (v0 + v1) / 2], .1, colour);
      for (const h of [height, height * .52]) beam([u0, y + h, v0], [u1, y + h, v1], h === height ? .13 : .08, colour);
    }
  };
  // Colliders: a flat top, or a roof that rises to a point. Flying machines
  // set down on a terrace or a `deck` and nothing else: with a skid on the
  // step between two tiers they hung in the air.
  const solid = (a, top, under, deck = false) => { for (const each of solidBody(a, G + top, under === undefined ? undefined : G + under)) if (top > 2 && !deck) each.clutter = true; };
  // (`long` one with a ridge that far either way into the lot)
  const peak = (a, eaves, top, run, u = 0, v = 0, long = 0) => {
    const [from, to] = [-long, long].map(dv => { const p = at(u, v + dv); return { x: c.east + p.x, z: -(c.start + p.s) }; });
    for (const each of solidBody(a, G + eaves, G + eaves - 1)) Object.assign(each, { ridge: G + top, clutter: true, pitch: { from, to, run, eaves: G + eaves, gable: !long } });
  };
  // or a cap drawn as rings [corners, height] of as many corners each
  const capped = (rings, under) => tieredSolids(c, rings.map(([a, y]) => [a, G + y]), G + under, true);
  // A roof of the eastern kind between two rings of as many corners: from
  // `inner` at `top` down to `outer` at y, hollowed on the way, its corners
  // swept up by `lift`, an edge round it, and closed underneath back to the
  // ring `wall`, `rise` over the edge
  const swept = (inner, top, outer, y, { lift, colours, edge, under = '#c9a27a', thick = .26, hollow = 0, wall = null, rise = .3 }) => {
    const n = inner.length;
    if (!near && n > 4) { loft(outer, y + lift * .4 - thick, outer, y + lift * .4, edge); loft(outer, y + lift * .4, inner, top, colours); return; }
    const knots = near && n === 4 ? [0, .18, .5, .82, 1] : [0, .5, 1], middle = (knots.length - 1) / 2, mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    const tri = (a, ya, b, yb, d, yd, colour) => bodies.face(a.x, G + ya, -a.y, b.x, G + yb, -b.y, d.x, G + yd, -d.y, colour);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, colour = paint(colours, i), run = knots.map(t => [mix(outer[i], outer[j], t), y + lift * Math.abs(2 * t - 1) ** 3]);
      let [a, b, ya] = [inner[i], inner[j], top], low = run;
      const fan = (row, up, a, b, ya, colour) => {
        for (let k = 0; k < row.length - 1; k++) { const own = k < middle ? a : b; up ? tri(row[k][0], row[k][1], row[k + 1][0], row[k + 1][1], own, ya, colour) : tri(row[k + 1][0], row[k + 1][1], row[k][0], row[k][1], own, ya, colour); }
        const m = row[middle]; up ? tri(m[0], m[1], b, ya, a, ya, colour) : tri(m[0], m[1], a, ya, b, ya, colour);
      };
      if (hollow) {
        const ma = mix(outer[i], a, .5), mb = mix(outer[j], b, .5), ym = y + (top - y) * hollow, upper = knots.map(t => [mix(ma, mb, t), ym + lift * .3 * Math.abs(2 * t - 1) ** 3]);
        for (let k = 0; k < run.length - 1; k++) { tri(run[k][0], run[k][1], run[k + 1][0], run[k + 1][1], upper[k + 1][0], upper[k + 1][1], colour); tri(run[k][0], run[k][1], upper[k + 1][0], upper[k + 1][1], upper[k][0], upper[k][1], colour); }
        low = upper;
      }
      fan(low, true, a, b, ya, colour);
      for (let k = 0; k < run.length - 1; k++) { const [p, yp] = run[k], [q, yq] = run[k + 1]; tri(p, yp - thick, q, yq - thick, q, yq, edge); tri(p, yp - thick, q, yq, p, yp, edge); }
      if (wall && near) fan(run.map(([p, yp]) => [p, yp - thick]), false, wall[i], wall[j], y - thick + rise, under);
    }
  };
  // A small house or shed: walls on a stone footing, a pitched roof with its
  // ridge along the street (or `across` it), closed under its eaves
  const cottage = (u, v, w, d, h, rise, { wall: colour, roof, across = false, trim = TRIM, over = .45 }) => {
    const body = rect(w, d, u, v), order = across ? [1, 2, 3, 0] : [0, 1, 2, 3], span = (across ? w : d) / 2;
    const e = rect(w + (across ? over * 2 : .5), d + (across ? .5 : over * 2), u, v), [a, b, p, q] = order.map(i => e[i]), [wa, wb, wp, wq] = order.map(i => body[i]);
    const mid = (m, k) => ({ x: (m.x + k.x) / 2, y: (m.y + k.y) / 2 }), y0 = h + .1, y1 = y0 + rise, r0 = mid(q, a), r1 = mid(b, p), wall0 = y0 + over * rise / (span + over);
    if (near) block(rect(w + .24, d + .24, u, v), 0, .55, '#cfc3aa');
    loft(body, 0, body, h, colour);
    loft(e, h - .18, e, y0, trim); if (near) shelf(body, e, h - .18, trim, false);
    const slope = (i, yi, j, yj, k, yk) => bodies.slope(i, G + yi, j, G + yj, k, G + yk, roof);
    slope(a, y0, b, y0, r1, y1); slope(a, y0, r1, y1, r0, y1); slope(p, y0, q, y0, r0, y1); slope(p, y0, r0, y1, r1, y1);
    // (each gable in its wall's plane up to the roof over it, and the roof's underside past it)
    for (const [i, j, ei, ej, r, w0] of [[wb, wp, b, p, r1, mid(wb, wp)], [wq, wa, q, a, r0, mid(wq, wa)]]) {
      for (const [m, ym, k, yk, l, yl] of [[i, h, j, h, j, wall0], [i, h, j, wall0, w0, y1], [i, h, w0, y1, i, wall0]]) bodies.face(m.x, G + ym, -m.y, k.x, G + yk, -k.y, l.x, G + yl, -l.y, colour);
      if (near) for (const [m, em, flip] of [[i, ei, false], [j, ej, true]]) {
        const under = [[em, y0 - .01], [m, wall0 - .01], [w0, y1 - .01], [r, y1 - .01]], f = (x, y, z) => bodies.face(...[x, y, z].flatMap(([k, yk]) => [k.x, G + yk, -k.y]), trim);
        const faces = [[under[0], under[1], under[2]], [under[0], under[2], under[3]]];
        for (const [x, y, z] of faces) flip ? f(x, z, y) : f(x, y, z);
      }
    }
    const from = { x: c.east + r0.x, z: -(c.start + r0.y) }, to = { x: c.east + r1.x, z: -(c.start + r1.y) };
    for (const each of solidBody(body, G + h)) Object.assign(each, { ridge: G + y1, pitch: { from, to, run: span + over, eaves: G + y0, gable: true } });
    // (its walls, as facades: front, right, back, left)
    return { front: edgeFacade(c, body[0], body[1]), right: edgeFacade(c, body[1], body[2]), back: edgeFacade(c, body[2], body[3]), left: edgeFacade(c, body[3], body[0]) };
  };
  // How far out from (0, v) the lot is clear all round, up to `most`
  const room = (v, most) => {
    let r = most;
    for (let k = 0; k < 24; k++) { const a = k / 24 * TAU; while (r > 3 && !onLot(Math.cos(a) * r, v + Math.sin(a) * r)) r -= .1; }
    return r;
  };
  // Whether a round of ground is all on the lot
  const open = (u, v, r) => [0, 1, 2, 3, 4, 5, 6, 7].every(k => onLot(u + Math.cos(k * TAU / 8) * r, v + Math.sin(k * TAU / 8) * r));
  return { near, lamp, open, swept, point, ring, rect, loft, cone, flat, shelf, turned, band, block, beam, strap, wall, patch, arched, doorway, window, railing, solid, peak, capped, cottage, room };
}

// A gilded ball and a spike over a roof's point
function finial({ turned }, y, r = .42, spike = 2.2, u = 0, v = 0) {
  turned(6, [[.14, y - .7], [.14, y], [r, y + r * .7], [r, y + r * 1.3], [.12, y + r * 2], [.08, y + r * 2 + spike * .6], [0, y + r * 2 + spike]], GOLD, u, v);
}
// A round stone basin with a jet in it
function basin({ c, at }, u, v, r, jets = 0) {
  if (c.distant) return;
  const p = at(u, v);
  c.item('basin-rim', basinRim, c.materials.solid, [p.x, G + .34, -p.s], [r, .68, r], '#d7ccb3');
  c.item('basin-water', basinWater, c.materials.glass, [p.x, G + .52, -p.s], [r * .94, 1, r * .94], '#4f93a0');
  c.post(p.x, p.s, r);
  c.fountain?.(p.x, p.s, { spout: G + .52, plume: .9, bowls: [], pool: [r * .94 - .05, G + .52], ring: jets });
}

// A cafe table and its chairs under a parasol
function cafe({ c, at, along }, u, v, colour) {
  if (c.distant) return;
  const p = at(u, v);
  buildMonument(c, { kind: 'cafe', u: c.east + p.x, s: c.start + p.s, yaw: along, colour }, p.x, p.s);
}
// Two tables out on the grass, their parasols alike (each color is a draw)
const tables = (g, { spot }) => [0, 1].map(() => { const r = spot(3.4, 3.4, ['front', 'right', 'left']); return r && { ...r, build: h => cafe(h, r.u, r.v, STALL_COLOURS[(g.variant * 2) % STALL_COLOURS.length]) }; });

// ---- Water tower: the big sister of the tanks on the city's roofs, on a
// stem between the houses. Its axis is at (0, v), and `k` is how much its plan
// is drawn in to stay on its lot.

// A brick shaft in blind arches, a tank room corbeled out over it and a copper
// roof with a lantern
function* coppertop(kit, w, v, k) {
  const { nameBoard, glow, box, block } = kit, { near, lamp, turned, band, wall, arched, beam, patch, ring } = w, n = 12, brick = [BRICK_PALE, '#ae7155'];
  const r = y => (4.9 - .95 * (y - 1.9) / 26.1) * k, at = (i, q, y) => { const a = -Math.PI / 2 + i / n * TAU; return [Math.cos(a) * q, y, v + Math.sin(a) * q]; };
  turned(n, [[5.75 * k, 0], [5.75 * k, .5], [5.45 * k, .5], [5.4 * k, 1.5], [r(1.9), 1.9]], STONE, 0, v);
  turned(n, [[r(1.9), 1.9], [r(28), 28]], brick, 0, v);
  yield;
  // Piers up every other side, and arches over the ones between
  const low = ring(n, r(1.9), 0, v), high = ring(n, r(28), 0, v), lean = (r(1.9) - r(28)) * Math.cos(Math.PI / n);
  for (let i = 1; i < n; i += 2) {
    const f = edgeFacade(kit.c, low[i], low[(i + 1) % n]), a = f.span / 2, b = r(28) * Math.sin(Math.PI / n), out = .3;
    patch(f, [[-a, 1.6, out], [a, 1.6, out], [b, 28, out - lean], [-b, 28, out - lean]], brick[1]);
    patch(f, [[a, 1.6, out], [a, 1.6, -.02], [b, 28, -.02 - lean], [b, 28, out - lean]], brick[1]);
    patch(f, [[-a, 1.6, -.02], [-a, 1.6, out], [-b, 28, out - lean], [-b, 28, -.02 - lean]], brick[1]);
  }
  for (let i = 0; i < n; i += 2) {
    if (near) {
      const f = wall(n, r(28), i, 0, v), a = f.span / 2 + .06, b = a - .26, arc = [0, 1, 2, 3, 4].map(j => [-Math.cos(j * Math.PI / 4) * b, 26.3 + Math.sin(j * Math.PI / 4) * b * .9]);
      patch(f, [[-a, 28, .28], [-a, 25.2, .36], [-b, 25.2, .36], ...arc.slice(0, 3).map(([o, y]) => [o, y, .33]), [0, 28, .28]], brick[1]);
      patch(f, [[0, 28, .28], ...arc.slice(2).map(([o, y]) => [o, y, .33]), [b, 25.2, .36], [a, 25.2, .36], [a, 28, .28]], brick[1]);
      for (let j = 0; j < 4; j++) patch(f, [[...arc[j], .33], [...arc[j], 0], [...arc[j + 1], 0], [...arc[j + 1], .33]], brick[1]);
    }
    for (const y of [6, 13.4, 22.2]) if (i || y > 6) arched(wall(n, r(y), i, 0, v), 0, y, .95 * k, 2.5, { lean: .09, ...(i % 4 === 0 && y > 20 ? lamp : {}) });
    yield;
  }
  for (const y of [10.4, 19.4]) band(n, r(y) + .28, y, y + .6, .16, TRIM, 0, v);
  // Corbels out to the tank room, a window in each of its sides
  band(n, r(28) + .28, 27.9, 28.7, .16, TRIM, 0, v);
  turned(n, near ? [[r(28), 28.7], [5.85 * k, 32.5]] : [[r(28), 28.7], [r(28), 32.5]], '#9c6048', 0, v);
  if (near) for (let i = 0; i < n; i++) beam(at(i + .5, 4.05 * k, 28.8), at(i + .5, 5.9 * k, 32.5), .5, TRIM);
  yield;
  turned(n, [[5.85 * k, 32.5], [6.4 * k, 32.5], [6.4 * k, 33.2], [6.05 * k, 33.4, ['#c99a78', '#c2916f']], [6.05 * k, 39], [6.7 * k, 39.5], [6.7 * k, 40.1], [7.05 * k, 40.1], [7.05 * k, 40.4]], TRIM, 0, v);
  for (let i = 0; i < n; i++) {
    arched(wall(n, 6.05 * k, i, 0, v), 0, 34.6, 1.45 * k, 3.3, lamp);
    if (near) beam(at(i + .5, 6 * k, 33.2), at(i + .5, 6 * k, 39.2), .42, TRIM);
    if (i % 4 === 3) yield;
  }
  // The roof, bell-shaped, with four dormers and a lantern
  const roof = [[7.05 * k, 40.4], [6.1 * k, 41.2], [4.55 * k, 42.8], [3.05 * k, 44.9], [1.75, 46.8]];
  turned(n, roof, [COPPER, COPPER_DEEP], 0, v);
  for (const i of [0, 3, 6, 9]) {
    const f = wall(n, 5.9 * k, i, 0, v), p = (o, y, out) => [o, y, out], b = .8;
    patch(f, [p(-b, 41, 0), p(b, 41, 0), p(b, 42.5, 0), p(0, 43.4, 0), p(-b, 42.5, 0)], TRIM);
    f.add(0, G + 41.95, .04, .9, 1.2, .1, lamp.glass, lamp.kind);
    patch(f, [p(b, 41, 0), p(b, 41, -2), p(b, 42.5, -2), p(b, 42.5, 0)], TRIM); patch(f, [p(-b, 41, -2), p(-b, 41, 0), p(-b, 42.5, 0), p(-b, 42.5, -2)], TRIM);
    patch(f, [p(0, 43.55, .2), p(b + .25, 42.3, .2), p(b + .25, 42.3, -2.4), p(0, 43.55, -2.8)], COPPER_DEEP); patch(f, [p(-b - .25, 42.3, .2), p(0, 43.55, .2), p(0, 43.55, -2.8), p(-b - .25, 42.3, -2.4)], COPPER);
  }
  yield;
  turned(8, [[1.95, 46.5], [1.95, 47], [1.3, 47, '#46565a'], [1.3, 49.1]], TRIM, 0, v);
  if (near) for (let i = 0; i < 8; i++) { const a = (i + .5) / 8 * TAU; beam([Math.cos(a) * 1.4, 47, v + Math.sin(a) * 1.4], [Math.cos(a) * 1.4, 49.1, v + Math.sin(a) * 1.4], .34, TRIM); }
  turned(8, [[1.3, 48.9, TRIM], [1.95, 49], [1.95, 49.25], [1.15, 50.1], [.3, 51.2], [.16, 51.6]], [COPPER, COPPER_DEEP], 0, v);
  finial(w, 51.6, .4, 1.8, 0, v);
  // The valve house at its foot: the way in, under the tower's name
  const front = v - 7.7 * k, back = v - 4 * k, d = back - front, middle = (front + back) / 2, wide = 6.4, house = w.rect(wide, d, 0, middle), f = edgeFacade(kit.c, house[0], house[1]);
  if (near) w.block(w.rect(wide + .3, d + .3, 0, middle), 0, .6, '#cfc3aa');
  w.loft(house, 0, house, 5, BRICK_PALE);
  w.loft(w.rect(wide + .7, d + .7, 0, middle), 4.8, w.rect(wide + .7, d + .7, 0, middle), 5.2, TRIM); if (near) w.shelf(house, w.rect(wide + .7, d + .7, 0, middle), 4.8, TRIM, false);
  // (its copper roof hips back to the shaft)
  { const e = w.rect(wide + .7, d + .7, 0, middle), t = [w.point(-1.9, back), w.point(1.9, back)], slope = (a, ya, b, yb, q, yq) => kit.bodies.slope(a, G + ya, b, G + yb, q, G + yq, COPPER);
    slope(e[0], 5.2, e[1], 5.2, t[1], 6.9); slope(e[0], 5.2, t[1], 6.9, t[0], 6.9); slope(e[1], 5.2, e[2], 5.2, t[1], 6.9); slope(e[3], 5.2, e[0], 5.2, t[0], 6.9); }
  w.doorway(f, 0, .3, 1.8, 2.8, DOOR);
  for (const side of [-1, 1]) {
    arched(f, side * 2.15, 1.1, .75, 1.7, { glass: nightLit(PANE, 0), border: .16, proud: .16 });
    if (near) box(side * (wide / 2 - .06), G + 2.4, front + .14, .4, 4.8, .4, STONE);
  }
  box(0, G + .15, front - .55, 3.2, .3, 1.1, TRIM); block(0, front - .55, 3.2, 1.1, G + .3);
  glow(0, front, 3.6, 0);
  nameBoard(G + 3.62, G + 4.72, 4.6, front);
  // Colliders, each stage its own, and nothing lands on the roof
  w.solid(house, 5.2); w.solid(ring(n, 5.5 * k, 0, v), 1.9); w.solid(ring(n, 4.95 * k, 0, v), 15); w.solid(ring(n, 4.5 * k, 0, v), 32);
  w.solid(ring(n, 5.2 * k, 0, v), 32.5, 30.5); w.solid(ring(n, 6.4 * k, 0, v), 40, 32.5); w.capped(roof.map(([q, y]) => [ring(n, q, 0, v), y]), 39.5); w.peak(ring(8, 1.8, 0, v), 49, 52, 1.9, 0, v);
  return 54.4;
}

// A riveted steel tank on six braced legs, a pump house between them. It has a
// heart, as a tin man should.
const HEART = [[0, -1.4], [.95, -.4], [1.36, .35], [1.24, .9], [.8, 1.2], [.34, 1.1], [0, .72], [-.34, 1.1], [-.8, 1.2], [-1.24, .9], [-1.36, .35], [-.95, -.4]], FAR_HEART = [[0, -1.4], [1.36, .5], [.7, 1.2], [0, .75], [-.7, 1.2], [-1.36, .5]];
function* tinman(kit, w, v, k) {
  const { nameBoard, glow, beacon, box, block } = kit, { near, turned, band, beam, patch, ring, solid } = w, n = 12, T = 31.7;
  const tin = ['#c6cfc6', '#b9c3ba'], red = '#a5543f', reach = y => (6.7 - 1.7 * y / T) * k;
  const leg = (i, y, out = 0) => { const a = -Math.PI / 2 + (i - .5) / 6 * TAU, q = reach(y) + out; return [Math.cos(a) * q, y, v + Math.sin(a) * q]; };
  const ties = [6.2, 14.7, 23.2, 31.3];
  for (let i = 0; i < 6; i++) {
    const [u, , into] = leg(i, 0);
    turned(6, near ? [[.95, 0], [.95, .45], [.6, .7], [0, .72]] : [[.95, 0], [.5, .7]], STONE, u, into);
    beam(leg(i, .5), leg(i, T), .75, IRON);
    for (const [j, y] of ties.entries()) {
      beam(leg(i, y), leg(i + 1, y), .44, IRON);
      if (near && j < 3) beam(leg(i, y - .55), leg(i, y + .55), 1, IRON);
      if (near && j < 3) beam([0, y, v], leg(i, y), .16, IRON);
      // (the front is open at the foot, the way in to the pump house)
      if (j || i) for (const [a, b] of [[i, i + 1], [i + 1, i]]) (near ? beam : w.strap)(leg(a, j ? ties[j - 1] + .3 : .8), leg(b, y - .3), near ? .2 : .34, IRON);
    }
    yield;
  }
  // The riser, the tank's bowl and its sides
  turned(8, near ? [[1.3, 0], [1.3, .9], [.85, 1.2], [.85, 27.4]] : [[.85, 0], [.85, 27.4]], '#a4afa6', 0, v);
  turned(n, [[.85, 27.2], [2.7 * k, 27.7], [4.5 * k, 29], [5.5 * k, 30.5], [5.9 * k, 32]], ['#aab5ab', '#9da89f'], 0, v);
  turned(n, [[5.9 * k, 32], [5.9 * k, 40]], tin, 0, v);
  for (const y of [32.6, 38.6]) band(n, 5.9 * k, y, y + .75, .08, red, 0, v);
  for (const i of [0, 3, 6, 9]) { const f = w.wall(n, 5.9 * k, i, 0, v); patch(f, (near ? HEART : FAR_HEART).map(([o, y]) => [o * k, 36 + y, .1]), red); }
  yield;
  turned(n, [[5.9 * k, 39.8], [6.45 * k, 39.9], [6.45 * k, 40.25, [red, '#98493a']], [1.05, 44]], '#8f4636', 0, v);
  turned(8, [[.85, 43.6], [.85, 44.8, red], [1.25, 44.8], [1.25, 45], [0, 46.2]], '#b9c3ba', 0, v);
  beacon(0, G + 46.4, v, .42);
  // A walk round the tank's foot, and the ladder up a leg to it
  turned(n, near ? [[5.8 * k, 31.7], [7 * k, 31.7], [7 * k, 31.95], [5.8 * k, 31.95]] : [[7 * k, 31.95], [5.8 * k, 31.95]], IRON, 0, v);
  w.railing(n, 6.9 * k, 31.95, IRON, 0, v);
  for (let i = 0; i < n; i += 2) { const a = -Math.PI / 2 + (i - .5) / n * TAU; beacon(Math.cos(a) * 6.9 * k, G + 33.3, v + Math.sin(a) * 6.9 * k, .5, '#ffd49a'); }
  if (near) {
    const a = -Math.PI / 2 + .5 / 6 * TAU, side = (y, s) => { const [u, , into] = leg(1, y, .72); return [u - Math.sin(a) * s * .3, y, into + Math.cos(a) * s * .3]; };
    for (const s of [-1, 1]) beam(side(2.4, s), side(33, s), .1, '#8b9690');
    for (let y = 2.8; y < 32; y += .9) beam(side(y, -1), side(y, 1), .08, '#8b9690');
  }
  yield;
  const front = v - 5.05 * k, house = w.cottage(0, front + 1.8, 5.2 * k, 3.6, 3.1, 1.6, { wall: BRICK, roof: SLATE });
  w.doorway(house.front, 0, .1, 1.5, 2.5, '#46616a', TRIM);
  for (const side of [-1, 1]) { w.window(house.front, side * 1.72 * k, 1.2, .85, 1.2, { glass: nightLit(PANE, 2) }); w.window(side < 0 ? house.left : house.right, 0, 1.2, 1.2, 1.2); }
  block(0, front - .5, 2.4, 1, G + .12); box(0, G + .06, front - .5, 2.4, .12, 1, TRIM);
  glow(0, front, 3, 2);
  // Its name between two rails across the front legs
  const sign = v - reach(5) * Math.cos(Math.PI / 6);
  beam(leg(0, 4.35), leg(1, 4.35), .26, IRON);
  nameBoard(G + 4.45, G + 5.95, 5.2 * k, sign - .12);
  for (let i = 0; i < 6; i++) for (const [y, top, r] of [[4, 11, .62], [15, 21, .62], [26, T, .7]]) { const [u, , into] = leg(i, y); solid(ring(6, r, u, into), top, top > 11 ? top - 10 : undefined); }
  solid(ring(8, 1.2, 0, v), 28); solid(ring(n, 5.6 * k, 0, v), 40, 28.6); solid(ring(n, 7 * k, 0, v), 31.95, 31.6);
  w.peak(ring(n, 6.3 * k, 0, v), 40.25, 44.4, 6.5 * k, 0, v); solid(ring(8, 1.2, 0, v), 46, 40);
  return 46.8;
}

// A concrete goblet from the sixties, ribbed from its lobby to its rim, tiled
// round the tank and glazed round the gallery over it
function* goblet(kit, w, v, k) {
  const { nameBoard, entrance, beacon, box } = kit, { near, lamp, turned, beam, wall, ring, solid } = w, n = 12, concrete = ['#d8cfba', '#c9bea6'], tiles = ['#3f8c8b', '#55a19b'];
  const stem = [[3.6, 4.2], [3, 9], [2.75, 16], [3.05, 21.5], [4.15, 26], [5.5, 30.6], [6.65, 34.4]].map(([r, y]) => [r * k, y]);
  const at = (i, q, y) => { const a = -Math.PI / 2 + (i - .5) / n * TAU; return [Math.cos(a) * q, y, v + Math.sin(a) * q]; };
  turned(n, stem, concrete, 0, v);
  if (near) for (let i = 0; i < n; i++) for (let j = 0; j < stem.length - 1; j++) beam(at(i, stem[j][0] + .12, stem[j][1]), at(i, stem[j + 1][0] + .12, stem[j + 1][1]), .46, '#e2dac6');
  // (slots up the stair on three sides)
  for (const i of [0, 4, 8]) for (const [y, r] of [[8, 3.12], [12.6, 2.87], [17.2, 2.82], [21.8, 3.12]]) {
    const f = wall(n, r * k, i, 0, v);
    f.add(0, G + y, .06, .62, 2, .16, TRIM); f.add(0, G + y, .13, .36, 1.7, .08, PANE, 'glass');
  }
  yield;
  turned(n, [[6.65 * k, 34.4], [6.95 * k, 37.4]], tiles, 0, v);
  turned(n, [[6.95 * k, 37.4], [7.3 * k, 37.4], [7.3 * k, 38.1], [6.5 * k, 38.1, '#3d5058'], [6.5 * k, 41], [7.75 * k, 41], [7.75 * k, 41.8], [7.4 * k, 41.8], [7.4 * k, 41.4, '#8d9a92'], [2.3, 41.4]], TRIM, 0, v);
  for (let i = 0; i < n; i++) {
    const f = wall(n, 6.5 * k, i, 0, v);
    f.add(0, G + 39.55, .06, f.span - .5, 2.5, .1, lamp.glass, lamp.kind);
    if (near) { beam(at(i, 6.55 * k, 38), at(i, 6.55 * k, 41), .34, TRIM); f.add(0, G + 39.2, .14, f.span - .3, .1, .1, TRIM); }
  }
  yield;
  turned(8, [[2.3, 41.4], [2.3, 43.8], [2.6, 43.8], [2.6, 44.2], [0, 44.6]], '#c9bea6', 0, v);
  beam([0, 44.4, v], [0, 52, v], .36, '#5b6a6c');
  for (const [y, r] of [[47, 1.05], [49, .75]]) turned(8, [[.1, y], [r, y], [r, y + .28], [.1, y + .28]], '#a5543f', 0, v);
  beacon(0, G + 52.1, v, .46);
  // The lobby: glass between piers under a flat round roof
  turned(n, [[6.15 * k, 0], [6.15 * k, .55], [5.95 * k, .55, '#3d5058'], [5.95 * k, 3.6], [6.9 * k, 3.6], [6.9 * k, 4.2], [3 * k, 4.2]], TRIM, 0, v);
  for (let i = 0; i < n; i++) {
    const f = wall(n, 5.95 * k, i, 0, v);
    if (near) beam(at(i, 6.02 * k, .5), at(i, 6.02 * k, 3.6), .4, TRIM);
    if (i) { f.add(0, G + 2.06, .05, f.span - .5, 2.98, .1, nightLit('#4c7280', 0), 'glass'); if (near) f.add(0, G + 2.75, .13, f.span - .4, .09, .08, TRIM); }
  }
  const front = v - 5.95 * k * Math.cos(Math.PI / n);
  entrance(0, front - .22, 2.1, 2.7, .1);
  if (near) for (const side of [-1, 1]) box(side * 1.9, G + 4.7, front - .45, .16, 1, .16, '#5b6a6c');
  nameBoard(G + 4.35, G + 6, 4.6, front - .5);
  solid(ring(n, 6.2 * k, 0, v), 3.6); solid(ring(n, 6.9 * k, 0, v), 4.2, 3.6); solid(ring(n, 3.5 * k, 0, v), 26);
  solid(ring(n, 4.8 * k, 0, v), 34, 25); solid(ring(n, 6.9 * k, 0, v), 41, 32.5); solid(ring(n, 7.6 * k, 0, v), 41.4, 37.5, true); solid(ring(8, 2.4, 0, v), 44.4); solid(ring(6, .5, 0, v), 52);
  return 52.4;
}

// Where a water tower's axis stands on its lot and how much of its full
// width it takes: as big round as the lot allows, a little forward of the
// middle if that helps
function stem(kit) {
  const { room } = pieces(kit), most = [7.1, 7.7, 7.9][kit.variant];
  let v = 0, r = 0;
  for (const into of [0, -.5, -1, -1.5]) { const clear = room(into, most + .15); if (clear > r + .05) { r = clear; v = into; } }
  return { v, k: Math.min(1, (r - .15) / most) };
}
// In its little court, a basin to one side of the door, or cafe tables either side
function court(kit) {
  const { open } = pieces(kit), { v, k } = stem(kit), v0 = v - 7.4 * k, out = [];
  if (kit.variant === 2) { for (const side of [-1, 1]) if (open(side * 6.2, v0, 1.8)) out.push({ u: side * 6.2, v: v0, w: 3.4, d: 3.4, build: g => cafe(g, side * 6.2, v0, STALL_COLOURS[3]) }); }
  else for (const side of [-1, 1]) if (!out.length && open(side * 5.7, v0, 1.7)) out.push({ u: side * 5.7, v: v0, w: 3, d: 3, build: g => basin(g, side * 5.7, v0, 1.35) });
  return out;
}

// ---- Windmill: a tower mill on a green, its sails turning over the roofs.
// Each stands on the middle of its site and faces the street; `hub` is how
// high its sails turn, `out` how far before its axis and `reach` how long.
const MILLS = [
  { hub: 32, out: 6, reach: 13.4, sails: 4, cloth: ['#b4573f', '#a84e38'] },
  { hub: 32.4, out: 5.9, reach: 13.2, sails: 4, cloth: ['#cf9a58', '#c28d4d'] },
  { hub: 34.6, out: 5.5, reach: 11.8, sails: 8, cloth: ['#b4573f', '#a84e38'] },
];
const TILT = .1, SPEED = .45;

// The sails and their hub, facing +z and turning about it, the wide side of
// each behind as they turn anticlockwise and its far edge set back, so the
// wind from in front drives it round
const sails = new Map();
function sailGeometry(variant) {
  if (sails.has(variant)) return sails.get(variant);
  const { reach: R, sails: count, cloth } = MILLS[variant], s = new Surface(), few = count > 4, wide = few ? 1.6 : 2.1, root = R * (few ? .3 : .2), steps = few ? 4 : 6;
  for (let i = 0; i < count; i++) {
    const a = i / count * TAU, cos = Math.cos(a), sin = Math.sin(a), at = (x, y, z) => [x * cos - y * sin, x * sin + y * cos, z];
    const beam = (p, q, thick, colour) => bar(s, ...[p, q].map(([x, y, z]) => { const [px, py, pz] = at(x, y, z); return [px, -pz, py]; }), thick, colour);
    const both = (points, colour, back = colour) => { const p = points.map(q => at(...q)); for (const [i, j, k] of [[0, 1, 2], [0, 2, 3]]) { s.face(...p[i], ...p[j], ...p[k], colour); s.face(...p[k], ...p[j], ...p[i], back); } };
    const set = y => -.75 + .45 * (y - root) / (R - root), y = k => root + (R * .985 - root) * k / steps;
    beam([0, 0, 0], [0, R, 0], .4, TRIM);
    both([[-.16, R, .16], [.16, R, .16], [.16, R, -.16], [-.16, R, -.16]], TRIM);
    for (let k = 0; k < steps; k++) both([[.2, y(k), -.02], [wide, y(k), set(y(k))], [wide, y(k + 1), set(y(k + 1))], [.2, y(k + 1), -.02]], cloth[k % 2]);
    both([[-.62, y(0), .08], [-.2, y(0), .02], [-.2, y(steps), .02], [-.62, y(steps), .08]], TRIM);
    for (let k = 0; k <= steps; k++) beam([-.62, y(k), .1], [wide + .06, y(k), set(y(k)) + .05], .11, TIMBER);
    beam([wide, y(0), set(y(0))], [wide, y(steps), set(y(steps))], .13, TIMBER);
  }
  // (the iron hub, and the shaft back into the cap)
  const round = (r0, z0, r1, z1, colour) => { for (let k = 0; k < 8; k++) { const [a, b] = [k, k + 1].map(j => [Math.cos(j / 8 * TAU), Math.sin(j / 8 * TAU)]), p = [a[0] * r0, a[1] * r0, z0], q = [b[0] * r0, b[1] * r0, z0], t = [b[0] * r1, b[1] * r1, z1], v = [a[0] * r1, a[1] * r1, z1]; if (r0 > 0) s.face(...p, ...q, ...t, colour); if (r1 > 0) s.face(...p, ...t, ...v, colour); } };
  round(.5, -3.4, .5, -.5, TIMBER); round(.5, -.5, .85, -.5, IRON); round(.85, -.5, .85, .45, IRON); round(.85, .45, 0, .75, IRON);
  const geometry = s.build();
  sails.set(variant, geometry);
  return geometry;
}
// Its sails as a moving part (see Movers), drawn in to stay over its own
// green. They turn anticlockwise as mills' do, a little quicker and slower
// with the wind, each mill at a point of its own.
function turning(place) {
  const { variant, footprint: f, polygon } = place, { hub, out, reach } = MILLS[variant], clear = (along, into) => insidePolygon({ x: f.centre.x + f.tx * along + f.nx * into, y: f.centre.y + f.ty * along + f.ny * into }, polygon);
  let r = reach;
  for (const side of [-1, 1]) for (const into of [out - 1.5, out + 1.5]) while (r > 8 && !clear(side * (r + .3), -into)) r -= .2;
  const start = randomAt(Math.round(f.centre.x), Math.round(f.centre.y), 7461) * TAU, lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -TILT), spin = new THREE.Quaternion(), axis = new THREE.Vector3(0, 0, 1);
  return [{ geometry: sailGeometry(variant), x: f.centre.x - f.nx * out, y: G + hub, z: -(f.centre.y - f.ny * out), yaw: faceYaw(-f.nx, -f.ny),
    move(pose, time) { pose.quaternion.multiply(lean).multiply(spin.setFromAxisAngle(axis, start + time * SPEED + .3 * Math.sin(time * .17 + start))); pose.scale.setScalar(r / reach); } }];
}

// A gallery round a mill of n sides: a timber deck from the wall at r0 out to
// r1, its top at y, on raking struts `drop` down the wall, and a rail
function gallery({ near, turned, beam, railing }, n, r0, r1, y, drop, colours) {
  const [deck, frame] = colours;
  turned(n, near ? [[r0 - .2, y - .38], [r1, y - .38], [r1, y], [r0 - .2, y]] : [[r1, y - .38], [r1, y], [r0 - .2, y]], deck);
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i - .5) / n * TAU, p = (r, h) => [Math.cos(a) * r, h, Math.sin(a) * r];
    beam(p(r0 + drop * .06, y - drop), p(r1 - .5, y - .3), near ? .34 : .4, frame);
  }
  railing(n, r1 - .16, y, frame);
}
// A fan at the back of a cap that keeps the sails to the wind, square to them
function fantail({ near, beam }, y, v, r, colours, cap) {
  for (const side of [-1, 1]) {
    beam([side * 1.2, cap, v - 3.4], [side * .42, y + .1, v], .24, TRIM);
    if (near) beam([side * 1.2, cap + 1.9, v - 4], [side * .42, y + .1, v], .18, TRIM);
  }
  beam([-.75, y, v], [.75, y, v], .3, IRON);
  for (let i = 0; i < 8; i++) { const a = (i + .5) / 8 * TAU, p = q => [0, y + Math.sin(a) * q, v + Math.cos(a) * q]; beam(p(.3), p(r), .1, TRIM); beam(p(r * .42), p(r), near ? .5 : .62, colours[i % 2], 2); }
}
// Its door, in a gabled stone porch that stands out past the tower's foot to v
function porch(kit, w, v, wide, high, colour, stone = STONE) {
  const back = v + 1.7, body = w.rect(wide + 1.5, 1.7, 0, v + .85), top = high + .75, [a, b] = body, e = w.rect(wide + 2, 2.1, 0, v + .8), ridge = [w.point(0, v - .25), w.point(0, back)], rise = 1.1;
  w.loft(body, 0, body, top, stone); w.loft(e, top - .1, e, top + .12, TRIM); if (w.near) w.shelf(body, e, top - .1, TRIM, false);
  const slope = (p, yp, q, yq, r, yr) => kit.bodies.slope(p, G + yp, q, G + yq, r, G + yr, TILE);
  for (const [p, q] of [[e[0], e[3]], [e[1], e[2]]]) { slope(p, top + .12, q, top + .12, ridge[1], top + .12 + rise); slope(p, top + .12, ridge[1], top + .12 + rise, ridge[0], top + .12 + rise); }
  kit.bodies.face(e[0].x, G + top + .12, -e[0].y, e[1].x, G + top + .12, -e[1].y, ridge[0].x, G + top + .12 + rise, -ridge[0].y, stone);
  w.doorway(edgeFacade(kit.c, a, b), 0, .25, wide, high, colour, TRIM);
  w.solid(body, top); kit.glow(0, v, wide + 1.4, 0);
  kit.box(0, G + .125, v - .6, wide + 1.2, .25, 1.2, TRIM); kit.block(0, v - .6, wide + 1.2, 1.2, G + .25);
}
// The mill house, which bakes what it grinds, and a store across the yard:
// the walls and roof of each, and whether the house has its gable to the street
const YARDS = [['#dcc39b', TILE, false, '#8d7357', SLATE], [BRICK_PALE, SLATE, true, '#93503f', '#7d6a55'], ['#ece6d8', SLATE, false, '#5f6a68', TILE]];
function yard(kit, w) {
  const { W, variant, glow } = kit, [wall, roof, across, boards, sheds] = YARDS[variant];
  if (W < 28.5) return;
  const wide = Math.min(8.4, W / 2 - 7.6), deep = across ? 9 : 7, u = W / 2 - wide / 2, house = w.cottage(u, 1.5, wide, deep, 4.2, across ? 4 : 3.2, { wall, roof, across });
  if (across) w.arched(house.front, 0, 4.9, 1, 1.6, w.lamp);
  w.doorway(house.front, wide * .24, .1, 1.5, 2.6, DOOR, TRIM);
  w.window(house.front, -wide * .22, .95, 2.5, 1.8, { glass: nightLit(PANE, 0) }); glow(u - wide * .22, 1.5 - deep / 2, 3, 0);
  for (const f of [house.right, house.back]) for (const o of [-1.7, 1.7]) w.window(f, o, 1.2, 1.1, 1.5);
  const s = across ? kit.at(u + .1, 4.2) : kit.at(u + wide * .3, 2.4);
  kit.c.box(s.x, G + 7.6, s.s, 1.1, 2.6, 1.1, BRICK, 'solid', kit.along); kit.c.box(s.x, G + 8.98, s.s, 1.35, .22, 1.35, '#cfc3aa', 'solid', kit.along);
  const barn = w.cottage(-(W / 2 - 2.9), 2, 5.8, 9.5, 3.8, 2.9, { wall: boards, roof: sheds, across: true });
  // (its cart doors, ledged and braced)
  barn.front.add(0, G + 1.6, .05, 3.1, 3.2, .16, TRIM); barn.front.add(0, G + 1.5, .12, 2.7, 3, .1, '#7c4438', 'solid', true);
  if (w.near) { barn.front.add(0, G + 1.5, .19, .08, 3, .06, TRIM); for (const o of [-.68, .68]) for (const y of [.5, 2.5]) barn.front.add(o, G + y, .19, 1.2, .16, .06, TRIM); }
  for (const f of [barn.left, barn.right]) for (const o of [-2.4, 2.4]) w.window(f, o, 1.6, 1, 1, { frame: TRIM });
}
// Millstones lying either side of the door
function stones(w, v) {
  if (!w.near) return;
  for (const [u, r] of [[-3.4, .95], [3.5, .85]]) { w.turned(10, [[r, 0], [r, .4], [r * .28, .4, '#8f8778'], [r * .28, 0]], '#c9c0ae', u, v); w.solid(w.ring(8, r, u, v), .4); }
}

// A brick tower with a gallery at its waist and a boat-shaped cap, turned to
// the wind by the poles at its back
function* stageMill(kit, w) {
  const { nameBoard } = kit, { near, turned, wall, arched, beam, band } = w, n = 12, brick = ['#b36c58', '#a86350'], r = y => y < 15.4 ? 6.5 - 1.15 * (y - 1) / 14.4 : 5.35 - 1.25 * (y - 15.4) / 13;
  turned(n, [[7, 0], [7, .6], [6.6, 1]], STONE);
  turned(n, [[6.5, 1], [r(15.4), 15.4], [r(28.4), 28.4]], brick);
  band(n, r(7.6), 7.6, 8.05, .16, TRIM);
  yield;
  for (const [y, sides, tall] of [[3, [2, 4, 6, 8, 10], 2.1], [9.6, [2, 4, 6, 8, 10], 1.9], [18.6, [0, 2, 4, 6, 8, 10], 1.8], [23.6, [1, 3, 5, 7, 9, 11], 1.7]]) {
    for (const i of sides) arched(wall(n, r(y), i), 0, y, y < 15 ? 1.2 : 1, tall, { lean: .18, ...(i === 0 || (y > 20 && i % 4 === 1) ? w.lamp : {}) });
    yield;
  }
  porch(kit, w, -7.3, 2, 2.9, DOOR);
  nameBoard(G + 5.15, G + 6.5, 3.1, -r(5.2) * Math.cos(Math.PI / n));
  // The loading door over it, a sack on its hoist
  const f = wall(n, r(9.2), 0);
  f.add(0, G + 10.4, .06, 1.9, 2.5, .3, TRIM); f.add(0, G + 10.35, .2, 1.5, 2.2, .14, DOOR);
  if (near) { const v = -r(12.4) * .966; beam([0, 12.5, v + .4], [0, 12.5, v - 2.3], .28, TIMBER, 1); beam([0, 10.2, v - 2], [0, 12.4, v - 2], .07, '#d8cba8'); turned(6, [[0, 8.7], [.45, 8.9], [.5, 9.6], [.18, 10.1], [.3, 10.35], [0, 10.4]], '#dccfae', 0, v - 2); }
  gallery(w, n, r(15.8), 8.7, 15.8, 3.4, ['#8a7256', TRIM]);
  yield;
  // The cap: an upturned hull, planked in green, its bow over the sails' shaft
  turned(n, near ? [[r(28.4), 27.9], [4.55, 28.4], [4.55, 29.2], [4, 29.2]] : [[4.55, 28.4], [4.55, 29.2], [4, 29.2]], TRIM);
  const cut = (v, a, y, h) => [[-a, y, v], [-a * .97, y + h * .34, v], [-a * .66, y + h * .76, v], [0, y + h, v], [a * .66, y + h * .76, v], [a * .97, y + h * .34, v], [a, y, v]];
  const hull = [cut(-4.9, 2.2, 29.2, 5), cut(-1.6, 4.55, 29.2, 6), cut(1.8, 4.5, 29.2, 5.7), cut(5.2, 2.3, 29.2, 3.8)], green = ['#5d7d6c', '#547363'], at = p => { const q = kit.at(p[0], p[2]); return [q.x, G + p[1], -q.s]; };
  const quad = (a, b, c, d, colour) => { const p = [a, b, c, d].map(at); kit.bodies.face(...p[0], ...p[1], ...p[2], colour); kit.bodies.face(...p[0], ...p[2], ...p[3], colour); };
  for (let i = 0; i < 3; i++) for (let j = 0; j < 6; j++) quad(hull[i][j], hull[i][j + 1], hull[i + 1][j + 1], hull[i + 1][j], green[(i + j) % 2]);
  for (const [ring, colour, flip] of [[hull[0], TRIM, true], [hull[3], green[1], false]]) for (let j = 1; j < 6; j++) { const p = [ring[0], ...(flip ? [ring[j + 1], ring[j]] : [ring[j], ring[j + 1]])].map(at); kit.bodies.face(...p[0], ...p[1], ...p[2], colour); }
  if (near) {
    w.flat([...hull].map(c => w.point(c[6][0], c[6][2])).concat([...hull].reverse().map(c => w.point(c[0][0], c[0][2]))), 29.2, '#3f4a45', false);
    for (let j = 0; j < 6; j++) beam(hull[0][j].map((x, i) => i === 2 ? x - .06 : x), hull[0][j + 1].map((x, i) => i === 2 ? x - .06 : x), .28, '#e6d9b8');
  }
  // (the beams across the cap, and from their ends down to the gallery)
  beam([-5.6, 30, 1.6], [5.6, 30, 1.6], .42, TRIM, 2);
  beam([0, 32, 4.6], [0, 16.6, 8.6], .4, TRIM);
  for (const side of [-1, 1]) { beam([side * 5.4, 30, 1.6], [side * .3, 17, 8.5], .3, TRIM); beam([side * 3, 30.4, 4], [side * .2, 18.4, 8], .26, TRIM); }
  yield;
  yard(kit, w); stones(w, -8.2);
  w.solid(w.ring(n, 6.8), 8); w.solid(w.ring(n, 5.95), 15.8); w.solid(w.ring(n, 8.7), 15.8, 15.4); w.solid(w.ring(n, 5.1), 23); w.solid(w.ring(n, 4.5), 29.2);
  if (near) {
    const roof = new RoofFaces(kit.c), on = ([u, y, v]) => [w.point(u, v), G + y], side = j => hull.map(c => w.point(c[j][0], c[j][2]));
    for (let i = 0; i < 3; i++) for (let j = 0; j < 6; j++) roof.quad(...on(hull[i][j]), ...on(hull[i][j + 1]), ...on(hull[i + 1][j + 1]), ...on(hull[i + 1][j]));
    const cap = kit.solidBody([...side(0), ...side(6).reverse()], G + 29.2, G + 28);
    roof.stand(cap, G + 29.2); for (const each of cap) each.clutter = true;
  }
  return 45.4;
}

// The box over the sails' shaft where it comes out of a round cap
function hood(kit, w, y, v, colour) {
  const a = w.rect(2.3, 2.6, 0, v);
  w.loft(a, y - 1.5, a, y + .9, colour);
  w.beam([0, y + .95, v - 1.5], [0, y + .95, v + 1.4], .3, colour);
  for (const side of [-1, 1]) { const p = w.point(side * 1.35, v - 1.5), q = w.point(side * 1.35, v + 1.3), t = w.point(0, v - 1.5), b = w.point(0, v + 1.3); kit.bodies.slope(p, G + y + .7, t, G + y + 1.7, b, G + y + 1.7, colour); kit.bodies.slope(p, G + y + .7, b, G + y + 1.7, q, G + y + .7, colour); }
  const f = [w.point(-1.15, v - 1.3), w.point(1.15, v - 1.3), w.point(0, v - 1.3)];
  kit.bodies.face(f[0].x, G + y + .9, -f[0].y, f[1].x, G + y + .9, -f[1].y, f[2].x, G + y + 1.7, -f[2].y, colour);
}

// A smock mill: a boarded timber body on two floors of brick, under a white
// cap with a fantail
function* smockMill(kit, w) {
  const { nameBoard } = kit, { near, turned, wall, arched, beam, ring } = w, n = 8, r = y => 6.8 - .4 * (y - .9) / 11.1, base = 12.4;
  const smock = [[6, 12.4], [5.05, 17.6], [4.3, 23.4], [3.85, 29.4]], boards = ['#83694f', '#765d46'], white = ['#f1ead9', '#e3dbc7'];
  turned(n, [[7.25, 0], [7.25, .5], [6.85, .9]], STONE);
  turned(n, [[r(.9), .9], [r(12), 12]], [BRICK_PALE, '#ab7056']);
  turned(n, [[r(6) + .02, 6.1], [6.85, 6.1], [6.85, 6.5], [6.55, 6.6]], TRIM);
  for (let i = 0; i < n; i++) {
    const f = wall(n, r(.9), i), side = i % 2 ? 1 : 0;
    if (i) arched(f, 0, 2.2, 1.7, 2.5, { lean: .1 });
    arched(wall(n, r(7.4), i), 0, 8.4, 1.5, 2.2, { lean: .1, ...(side ? {} : w.lamp) });
    // (brick piers at the corners)
    if (near) { const a = -Math.PI / 2 + (i - .5) / n * TAU; beam([Math.cos(a) * 6.82, .5, Math.sin(a) * 6.82], [Math.cos(a) * 6.42, 12, Math.sin(a) * 6.42], .62, '#a2634d'); }
    if (i % 3 === 2) yield;
  }
  porch(kit, w, -7.3, 2.1, 2.9, '#8a4b3b');
  nameBoard(G + 6.75, G + 7.85, 3.4, -r(6.8) * Math.cos(Math.PI / n) - .02);
  gallery(w, n, r(12), 9.3, base, 3, ['#8a7256', TRIM]);
  yield;
  turned(n, smock, boards);
  // (white boards down its corners and round it at each bend)
  if (near) for (let j = 0; j < 3; j++) for (let i = 0; i < n; i++) {
    const [r0, y0] = smock[j], [r1, y1] = smock[j + 1], a = -Math.PI / 2 + (i - .5) / n * TAU, p = (q, y) => [Math.cos(a) * q, y, Math.sin(a) * q];
    beam(p(r0 - .02, y0), p(r1 - .02, y1), .24, TRIM);
  }
  if (near) for (const [q, y] of smock.slice(1, 3)) turned(n, [[q - .1, y - .12], [q + .14, y - .12], [q + .14, y + .16], [q - .1, y + .24]], TRIM);
  yield;
  for (const [y, q, sides, h] of [[18.8, 4.86, [0, 2, 4, 6], 1.7], [24.6, 4.17, [1, 3, 5, 7], 1.6]]) for (const i of sides) w.window(wall(n, q, i), 0, y, 1.1, h, { ...(i === 0 ? w.lamp : {}) });
  { const f = wall(n, 5.55, 0); f.add(0, G + 13.7, .1, 1.5, 2.5, .5, TRIM); f.add(0, G + 13.6, .32, 1.15, 2.2, .1, '#8a4b3b'); }
  const cap = [[4.6, 30.1], [4.45, 31.5], [3.75, 33.2], [2.4, 34.7], [.9, 35.6], [0, 35.8]];
  turned(n, [[3.85, 29], [4.6, 29.4], ...cap], white);
  finial(w, 35.9, .34, 1.3);
  hood(kit, w, 32.4, -3.6, TRIM);
  fantail(w, 33.6, 7.4, 2.5, [TRIM, '#b4573f'], 30);
  yield;
  yard(kit, w); stones(w, -8.2);
  w.solid(ring(n, 7), 6.5); w.solid(ring(n, 6.65), base); w.solid(ring(n, 9.3), base, base - .4); w.solid(ring(n, 5.5), 18); w.solid(ring(n, 4.7), 24); w.solid(ring(n, 4.3), 30);
  w.capped(cap.map(([q, y]) => [ring(n, q), y]), 29.4);
  return 45.6;
}

// A slim whitewashed tower on a tarred foot, a balcony high up under a copper
// onion cap, and eight sails
function* whiteMill(kit, w) {
  const { nameBoard } = kit, { near, turned, wall, arched, beam, ring } = w, n = 12, white = ['#efe9db', '#e1d9c8'], blue = '#5b7f8f', r = y => 5.6 - 2 * (y - 1.7) / 29.9;
  turned(n, [[5.95, 0], [5.95, .5], [5.75, .5], [5.7, 1.7], [r(1.7), 1.7]], '#5a5d5c');
  turned(n, [[r(1.7), 1.7], [r(31.6), 31.6]], white);
  yield;
  // Its windows climb round it with the stair
  for (const [j, y] of [3.4, 8.2, 13, 17.8, 22.6, 27].entries()) {
    for (const i of [0, 1, 2, 3]) { const side = (i * 3 + j) % n; if (side || y > 7) arched(wall(n, r(y), side), 0, y, j < 2 ? 1.1 : .92, j < 2 ? 2 : 1.75, { frame: blue, border: .2, lean: .13, ...((j === 0 && side === 0) || (j > 2 && i === (j === 4 ? 3 : 0)) ? w.lamp : {}) }); }
    if (j % 2) yield;
  }
  porch(kit, w, -6.3, 1.9, 2.8, blue, '#c9bea6');
  nameBoard(G + 5.1, G + 6.3, 2.75, -r(5.2) * Math.cos(Math.PI / n));
  gallery(w, n, r(31.6), 5.4, 31.9, 1.5, ['#d8cdb6', TRIM]);
  yield;
  turned(n, [[3.6, 31.9], [3.6, 32.7], [4.25, 34], [4.3, 35.2], [3.55, 36.8], [2.1, 38.2], [1, 39.3], [.45, 40.6], [.2, 41.4]], [COPPER, COPPER_DEEP]);
  finial(w, 41.4, .5, 2);
  hood(kit, w, 34.6, -3.4, TRIM);
  fantail(w, 35.4, 7.2, 2.3, [TRIM, blue], 32.8);
  yield;
  yard(kit, w); stones(w, -7.6);
  w.solid(ring(n, 5.85), 8); w.solid(ring(n, 5.2), 16); w.solid(ring(n, 4.65), 24); w.solid(ring(n, 4.1), 31.9); w.solid(ring(n, 5.4), 31.9, 31.5); w.solid(ring(n, 4.2), 35);
  w.peak(ring(n, 4.2), 35.2, 41, 4.3);
  return 46.2;
}

// ---- Pagoda: a garden's folly with a tea house on its ground floor, of the
// kind parks have had since the 1760s. A small site draws in its plan (`k`).
const RED = '#a8483a';
// Paper lanterns hung under a roof's corners [u, v], glowing after dark, with
// red caps on the ones low enough to be seen from the garden
function lanterns({ beacon }, { near, beam, turned }, points, eave, size = .5) {
  for (const [u, v] of near || points.length < 5 ? points : points.filter((_, i) => i % 2)) {
    const top = eave - .3, foot = top - size;
    beacon(u, G + top - size / 2, v, near ? size : size * 1.2, '#ffb765');
    if (near) beam([u, top, v], [u, eave + .3, v], .08, '#5a4438');
    if (near && eave < 9) { turned(4, [[.42, top - .02], [0, top + .2]], '#b8443a', u, v); turned(4, [[.3, foot - .04], [.34, foot + .06], [.2, foot + .06]], '#b8443a', u, v); }
  }
}
// A rail along a line of points [u, v], a post at least every 2.4 m
function fence({ near, beam }, points, y, colour, height = .95, rails = [height, height * .5]) {
  if (!near) return;
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]], count = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.6)), p = (t, h) => [a[0] + (b[0] - a[0]) * t, y + h, a[1] + (b[1] - a[1]) * t];
    for (let k = i ? 1 : 0; k <= count; k++) beam(p(k / count, 0), p(k / count, height + .14), .2, colour, 1);
    for (const h of rails) beam(p(0, h), p(1, h), h === height ? .15 : .1, colour);
  }
}
// and what stops someone at a terrace's: a wall as high as the rail, from the floor at y up
function firm({ c, at }, points, y, height = 1) {
  for (let i = 0; i < points.length - 1; i++) {
    const [p, q] = [points[i], points[i + 1]].map(([u, v]) => at(u, v)), x = (p.x + q.x) / 2, s = (p.s + q.s) / 2;
    c.rigid(x, s, () => { const rail = c.solid(x, s, Math.hypot(q.x - p.x, q.s - p.s), .16); if (rail) { rail.base = G + y; rail.height = height; } }, itemFrame(c.start + s, c.east + x, Math.atan2(q.s - p.s, q.x - p.x)));
  }
}
const corners = (n, r, open = false) => Array.from({ length: n + (open ? 0 : 1) }, (_, k) => { const a = -Math.PI / 2 + (k + .5) / n * TAU; return [Math.cos(a) * r, Math.sin(a) * r]; });
// Steps up to a terrace from the walk, `top` high at v
function flight({ box, block }, v, top, width, colour) {
  const count = Math.round(top / .22);
  for (let k = 0; k < count; k++) {
    const h = top * (count - k) / (count + 1), d = .42 * (k + 1);
    box(0, G + h / 2, v - d + .21, width, h, .42, colour); block(0, v - d + .21, width, .42, G + h);
  }
}
// A gilded mast of rings on a roof's point
function mast({ near, turned }, y, rings, height) {
  if (!near) { turned(5, [[1, y - .4], [.9, y + .5], [.45, y + 1], [.3, y + height * .8], [0, y + height]], GOLD); return; }
  turned(8, [[1, y - .5], [1, y + .35], [.45, y + .9], [.16, y + 1]], GOLD);
  turned(6, [[.16, y + .9], [.12, y + height * .8]], GOLD);
  for (let i = 0; i < rings; i++) { const r = .95 - .09 * i, h = y + 1.7 + i * (height * .62 - 1.7) / rings; turned(6, [[.12, h], [r, h + .08], [r, h + .36], [.12, h + .44]], GOLD); }
  turned(6, [[.1, y + height * .74], [.42, y + height * .79], [.42, y + height * .84], [.08, y + height * .9], [0, y + height]], GOLD);
}

// Eight sides of brick and nine floors, after the one at Kew: a green roof and
// a cream balcony at each, and a colonnade round the foot
function* brickPagoda(kit, w, k) {
  const { c, at, glow } = kit, { near, turned, ring, wall, arched, beam, swept, solid } = w, n = 8, roofs = ['#54796c', '#4b6e62'];
  turned(n, near ? [[10 * k, 0], [10 * k, .4], [9.65 * k, .4], [9.65 * k, .8], [9.3 * k, .8], [9.3 * k, 1.2], [6 * k, 1.2]] : [[10 * k, 0], [9.3 * k, 1.2], [6 * k, 1.2]], STONE);
  for (const [r, y] of [[10, .4], [9.65, .8], [9.3, 1.2]]) solid(ring(n, r * k), y);
  let y = 1.2, r = 6.2 * k;
  for (let i = 0; i < 9; i++) {
    const h = i ? 3.95 - .17 * i : 4.9, out = i ? r + 1.65 - .05 * i : 9 * k, next = i < 8 ? (5.85 - .4 * i) * k : 0, deck = next + .62, eave = y + h - .35, up = y + h + (i ? .75 : 1.2);
    turned(n, [[r, y], [r, y + h]], i ? [BRICK_PALE, '#ad7055'] : ['#e3d3b4', '#d8c7a6']);
    if (near && i && i < 5) turned(n, [[r + .1, y + h - .8], [r + .1, y + h - .45], [r - .05, y + h - .4]], TRIM);
    // (windows on every other side, turned a side from floor to floor)
    for (let j = i % 2; j < n; j += i || !near ? 2 : 1) if (i || j) arched(wall(n, r, j), 0, y + (i ? .9 : .5), i ? 1.4 - .07 * i : 1.7 * k, i ? h - 1.8 : 3.2, { plain: i > 2, border: .18, proud: .14, sill: i < 3, ...w.lamp });
    if (i < 8) {
      swept(ring(n, deck), up, ring(n, out), eave, { lift: .32, colours: roofs, edge: TRIM, wall: ring(n, r), rise: .2 });
      turned(n, near && i < 4 ? [[deck, up - .1], [deck, up + .85], [deck - .14, up + .85], [deck - .14, up + .05], [next - .05, up + .05]] : [[deck, up - .1], [deck, up + .85], [next - .05, up + .85]], TRIM);
      if (near && i < 6) for (let j = 0; j < n; j++) { const f = wall(n, deck, j), a = f.span / 2 - .22; w.patch(f, [[-a, up + .16, .03], [a, up + .16, .03], [a, up + .64, .03], [-a, up + .64, .03]], RED); }
    } else swept(ring(n, .5), up + 3.1, ring(n, out), eave, { lift: .32, colours: roofs, edge: TRIM, wall: ring(n, r), rise: .2 });
    solid(ring(n, r), up); solid(ring(n, out - .1), eave + .5, eave - .3); if (i === 8) w.capped([[ring(n, out - .1), eave + .1], [ring(n, .5), up + 3.1]], eave - .3);
    if (i % 4 === 0) lanterns(kit, w, corners(n, out - .2, true), eave);
    if (i === 0) {
      // The colonnade that carries the lowest roof, a post at each corner and between
      const q = out - .8;
      for (let j = 0; j < 2 * n; j++) {
        const a = -Math.PI / 2 + (j + 1) / (2 * n) * TAU, reach = j % 2 ? q * Math.cos(Math.PI / n) : q, u = Math.cos(a) * reach, v = Math.sin(a) * reach, p = at(u, v);
        if (Math.abs(u) < .5 && v < 0) continue;
        if (near || j % 2 === 0) beam([u, y, v], [u, eave - .1, v], .42, RED);
        if (near) turned(6, [[.45, y], [.45, y + .28], [.24, y + .3]], TRIM, u, v);
        c.post(p.x, p.s, .24);
      }
      if (near) { const p = corners(n, q); for (let j = 0; j < n; j++) beam([p[j][0], eave - .3, p[j][1]], [p[j + 1][0], eave - .3, p[j + 1][1]], .36, TRIM); }
      w.doorway(wall(n, r, 0), 0, y, 2, 3.4, '#8a4b3b', TRIM); glow(0, -r, 3.4, 0);
    }
    y = up + .05; r = next;
    yield;
  }
  mast(w, y + 3, 4, 6.4);
  w.peak(ring(6, .6), y + 2.4, y + 9, .7);
  return y + 9.4;
}

// Five floors of timber, square, each under a broad slate roof swept up at its corners
function* timberPagoda(kit, w, k) {
  const { glow } = kit, { near, ring, rect, loft, flat, shelf, beam, swept, solid } = w, square = h => rect(h * 2, h * 2), cream = ['#eadcbd', '#ddcfae'];
  const half = [5.1, 4.55, 4, 3.45, 2.95].map(h => h * k), eaves = [8.4, 7.7, 7, 6.35, 5.75].map(h => h * k), tall = [5.2, 4.3, 4.1, 3.9, 3.7], rise = [2.7, 2.6, 2.5, 2.4];
  const base = 8.7 * k, floor = 1.3, gap = 2.2;
  loft(square(base + .35), 0, square(base + .35), .5, '#cfc3aa'); shelf(square(base), square(base + .35), .5, '#d8ccb2');
  loft(square(base), .5, square(base), floor, STONE); flat(square(base), floor, '#d9c7a4');
  solid(square(base + .35), .5); solid(square(base), floor);
  flight(kit, -base, floor, gap * 2 - .3, STONE);
  const e = base - .2, rail = [[-gap, -e], [-e, -e], [-e, e], [e, e], [e, -e], [gap, -e]];
  fence(w, rail, floor, RED); firm(kit, rail, floor);
  yield;
  let y = floor;
  for (let i = 0; i < 5; i++) {
    const a = half[i], h = tall[i], body = square(a), eave = y + h - .7, up = i < 4 ? y + h + rise[i] - .7 : y + h + 3.8, inner = i < 4 ? half[i + 1] + .75 : .3;
    loft(body, y, body, y + h, cream);
    for (let j = 0; j < 4; j++) {
      const f = edgeFacade(kit.c, body[j], body[(j + 1) % 4]), bay = a * .4, high = Math.min(h - 1.3, 2.9), trim = i < 2 ? 'solid' : 'inlay';
      if (near) {
        f.add(0, G + y + .2, .08, a * 2 + .3, .4, .3, RED, trim); f.add(0, G + y + h - .62, .08, a * 2 + .3, .42, .3, RED, trim);
        for (const o of [-bay, bay]) f.add(o, G + y + h / 2, .07, .36, h, .28, RED, trim);
      }
      // (sliding screens in the middle bay, lattice windows either side)
      if (i || j) { f.add(0, G + y + .5 + high / 2, .06, bay * 2 - .5, high, .12, ...[w.lamp.glass, w.lamp.kind]); if (near) { for (const o of [-bay / 3, bay / 3]) f.add(o, G + y + .5 + high / 2, .13, .1, high, .08, RED, trim); f.add(0, G + y + .5 + high * .62, .12, bay * 2 - .4, .1, .08, RED, trim); } }
      for (const side of [-1, 1]) { const o = side * (bay + a) / 2, wide = a - bay - .95; f.add(o, G + y + h * .5, .06, wide, 1.3, .12, PANE, 'glass'); if (near && i < 3) { f.add(o, G + y + h * .5, .13, .09, 1.3, .08, RED); f.add(o, G + y + h * .5, .13, wide, .09, .08, RED); } }
      if (i === 0 && j === 0) { f.add(0, G + y + 1.65, .1, 2.3, 3.3, .24, '#7c3a30'); for (const side of [-1, 1]) f.add(side * .5, G + y + 1.5, .2, .92, 2.8, .1, nightLit(PANE, 0), 'glass'); f.add(0, G + y + 1.5, .24, .1, 2.8, .1, RED); glow(0, -a, 3.4, 0); }
    }
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) beam([s * a, y, t * a], [s * a, y + h, t * a], near ? .55 : .8, RED);
    if (i % 2 === 0) lanterns(kit, w, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => [s * (eaves[i] - .5), t * (eaves[i] - .5)]), eave + .45);
    // The roof, its rafters showing under the two that are seen from below
    swept(square(inner), up, square(eaves[i]), eave, { lift: .95, hollow: .34, colours: [SLATE, '#565e66'], edge: '#8a3b30', under: '#bd9068', thick: .3, wall: body, rise: .45 });
    if (near && i < 2) for (let j = 0; j < 4; j++) for (let m = i - 3; m <= 3 - i; m++) {
      const o = m * a / (3.2 - i), [cos, sin] = [[1, 0], [0, 1], [-1, 0], [0, -1]][j], p = (out, h) => [cos * o + sin * out, h, sin * o - cos * out];
      beam(p(a - .05, eave + .02), p(eaves[i] - .3, eave - .4), .2, '#d8c39a');
    }
    if (i < 4) { const g = half[i + 1] + .55; if (near) { flat(square(inner), up + .02, '#b59a78'); fence(w, [[-g, -g], [g, -g], [g, g], [-g, g], [-g, -g]], up, RED, .8, i < 2 ? undefined : [.8]); } else { loft(square(g), up - .1, square(g), up + .8, RED); flat(square(g), up + .8, RED); } }
    solid(body, i < 4 ? up : y + h); solid(square(eaves[i] - .15), eave + .7, eave - .3);
    if (i === 4) w.capped([[square(eaves[i] - .15), eave + .1], [square((eaves[i] + inner) / 2), eave + (up - eave) * .34], [square(inner), up]], eave - .3);
    y = up;
    yield;
  }
  mast(w, y - .1, 5, 9);
  w.peak(ring(6, .6), y - .5, y + 8.5, .7);
  return y + 8.9;
}

// A slim one of glazed white brick, six sides and ten floors, a gilded edge to
// its turquoise roofs and lanterns at their corners
function* porcelainPagoda(kit, w, k) {
  const { glow } = kit, { near, turned, ring, wall, arched, swept, solid } = w, n = 6, white = ['#eee8dc', '#e0d8c8'], roofs = ['#3f8f88', '#37827c'];
  turned(n, near ? [[10 * k, 0], [10 * k, .5], [9.5 * k, .5], [9.5 * k, 1.4], [4.6 * k, 1.4]] : [[10 * k, 0], [9.5 * k, 1.4], [4.6 * k, 1.4]], '#e6dfd0');
  solid(ring(n, 10 * k), .5); solid(ring(n, 9.5 * k), 1.4);
  const p = corners(n, 9.25 * k, true), front = p[n - 1][1], rail = [[2, front], ...p, [-2, front]];
  flight(kit, -9.5 * k * Math.cos(Math.PI / n), 1.4, 3.6, TRIM);
  fence(w, rail, 1.4, TRIM); firm(kit, rail, 1.4);
  let y = 1.4, r = 5.1 * k;
  for (let i = 0; i < 10; i++) {
    const h = i ? 3.75 - .13 * i : 4.8, out = r + (i ? 1.55 - .04 * i : 2.3), next = (4.75 - .3 * i) * k, eave = y + h - .3, up = y + h + (i ? .7 : 1.1), last = i === 9;
    turned(n, [[r, y], [r, y + h]], white);
    // (a band of blue tiles under the eaves)
    if (near) turned(n, [[r + .07, y + h - .95], [r + .07, y + h - .4], [r - .05, y + h - .4]], '#4f7fa0');
    for (let j = 0; j < n; j++) if (i || j) arched(wall(n, r, j), 0, y + (i ? .55 : .6), i ? 1.35 - .07 * i : 1.8 * k, i ? h - 1.75 : 3, { plain: i > 1, border: .16, proud: .14, frame: '#cfd9cf', sill: i < 2, ...w.lamp });
    swept(ring(n, last ? .45 : next + .1), last ? up + 3 : up, ring(n, out), eave, { lift: .5, colours: roofs, edge: GOLD, wall: ring(n, r), rise: .25, thick: .22 });
    if (i % 3 === 0) lanterns(kit, w, corners(n, out - .12, true), eave + .1);
    if (i === 0) { w.doorway(wall(n, r, 0), 0, y, 2, 3.3, RED, TRIM); glow(0, -r, 3.4, 0); }
    solid(ring(n, r), up); solid(ring(n, out - .1), eave + .45, eave - .3); if (last) w.capped([[ring(n, out - .1), eave + .1], [ring(n, .45), up + 3]], eave - .3);
    y = up - .02; r = next;
    yield;
  }
  mast(w, y + 2.9, 3, 5.6);
  w.peak(ring(6, .6), y + 2.4, y + 8.2, .7);
  return y + 8.5;
}

// How far in a pagoda's plan is drawn, and where its gate stands on the walk
const drawn = ({ W, D }) => Math.min(1, (Math.min(W, D) / 2 + 1.3) / 10.4);
const gateAt = ({ front, setback }) => front - setback - 2.6;
const GATES = [[BRICK_PALE, '#54796c', TRIM], ['#86614b', SLATE, '#6f4c3b'], ['#e9e3d5', '#3f8f88', GOLD]];
// The way in from the street: a little tiled gate with the garden's name on it
function gate(kit, w) {
  const { variant, onLot, nameBoard } = kit, v = gateAt(kit), { near, swept, rect, beam, block, solid } = w, [post, roof, edge] = GATES[variant];
  if (![-3.4, 3.4].every(u => [-1.1, 1.1].every(d => onLot(u, v + d)))) return false;
  for (const side of [-1, 1]) {
    const u = side * 2.5;
    if (near) block(rect(1, 1, u, v), 0, .55, STONE);
    if (variant === 1 || !near) beam([u, 0, v], [u, 4.4, v], .5, post); else { block(rect(.72, .72, u, v), .55, 4.3, post, null); if (near) block(rect(.9, .9, u, v), 2.7, 3, TRIM, TRIM, true); }
    solid(rect(.9, .9, u, v), 4.3);
  }
  if (near) beam([-3.1, 3.02, v], [3.1, 3.02, v], .3, post, 2);
  beam([-3.4, 4.35, v], [3.4, 4.35, v], .36, post, 2);
  swept(rect(5.6, .2, 0, v), 5.6, rect(7.7, 2.5, 0, v), 4.55, { lift: .36, colours: roof, edge, wall: rect(5.6, .3, 0, v), rise: .1, thick: .2 });
  beam([-2.95, 5.62, v], [2.95, 5.62, v], .26, edge, 2);
  solid(rect(7, 2, 0, v), 5.2, 2.85);
  nameBoard(G + 3.14, G + 4.24, 4, v);
  return true;
}
// A stone lantern
function lantern(kit, w, u, v) {
  if (!w.near) return;
  w.turned(6, [[.45, 0], [.45, .2], [.18, .3], [.15, .9], [.4, 1.02], [.4, 1.16], [.25, 1.16]], '#c4bdac', u, v);
  kit.box(u, G + 1.38, v, .36, .44, .36, '#ffcf8a', 'lit');
  w.turned(6, [[.3, 1.58], [.62, 1.6], [.57, 1.72], [.14, 2.02], [.14, 2.14], [0, 2.28]], '#aea796', u, v);
  const p = kit.at(u, v); kit.c.post(p.x, p.s, .42);
}
// Where they stand, in pairs down the walk: in place of the street's lanterns
// that another venue has there (see planGrounds), benches between them
const lanternsAt = g => Array.from({ length: Math.max(1, Math.floor((g.setback + 2) / 8)) }, (_, k) => g.front - 2.5 - k * 8).filter(v => v > gateAt(g) + 1.8).flatMap(v => [[-3.3, v], [3.3, v]]);

// A pond in the lawn with a red bridge over its narrow way, lilies and rocks
function pond(g, { spot }) {
  const r = spot(17, 13, ['left', 'right', 'back', 'front']) ?? spot(13, 11, ['left', 'right', 'back', 'front']);
  return r && { ...r, build: pondSteps };
}
function pondSteps(g, { u, v, w: wide, d: deep }) {
  if (g.c.distant) return;
  const { c, at, along } = g, { turned, beam, point } = pieces(g), rx = wide / 2 - 1, rz = deep / 2 - 1.6, p = at(u, v), over = u - rx * .3, water = G + .3;
  c.item('basin-rim', basinRim, c.materials.solid, [p.x, G + .23, -p.s], [rx, .46, rz], '#b3ac9b', along);
  c.item('basin-water', basinWater, c.materials.glass, [p.x, water, -p.s], [rx * .95, 1, rz * .95], '#4f8f94', along);
  // (a wall either side of the bridge)
  const arc = (from, to) => Array.from({ length: 9 }, (_, i) => { const x = from + (to - from) * i / 8; return [x, rz * Math.sqrt(Math.max(0, 1 - ((x - u) / rx) ** 2))]; });
  for (const [from, to] of [[u - rx, over - .95], [over + .95, u + rx]]) { const half = arc(from, to), ring = [...half.map(([x, h]) => [x, v - h]), ...half.reverse().map(([x, h]) => [x, v + h])]; c.polygonSolid(ring.map(([x, y]) => { const q = at(x, y); return [q.x, q.s]; })); }
  // The bridge, up over the rim and the water in ten straight pieces, each a step up
  const reach = rz * Math.sqrt(1 - .09) + 1.5, parts = 10, height = t => .12 + 1.25 * Math.sin(Math.PI * t), deck = '#9c6a4c', q = (side, t, h) => { const m = point(over + side * .85, v - reach + 2 * reach * t); return [m.x, G + h, -m.y]; };
  const quad = (a, b, d, e, colour) => { g.c.bodies.face(...a, ...b, ...d, colour); g.c.bodies.face(...a, ...d, ...e, colour); };
  for (let i = 0; i < parts; i++) {
    const t0 = i / parts, t1 = (i + 1) / parts, h0 = height(t0), h1 = height(t1);
    quad(q(-1, t0, h0), q(1, t0, h0), q(1, t1, h1), q(-1, t1, h1), deck);
    quad(q(1, t0, h0 - .24), q(-1, t0, h0 - .24), q(-1, t1, h1 - .24), q(1, t1, h1 - .24), '#6f4a38');
    quad(q(1, t0, h0 - .24), q(1, t1, h1 - .24), q(1, t1, h1), q(1, t0, h0), RED); quad(q(-1, t1, h1 - .24), q(-1, t0, h0 - .24), q(-1, t0, h0), q(-1, t1, h1), RED);
    for (const side of [-1, 1]) {
      const at = (t, h) => [over + side * .8, h, v - reach + 2 * reach * t];
      beam(at(t0, h0 + .85), at(t1, h1 + .85), .15, RED); for (const [t, h] of i === parts - 1 ? [[t1, h1]] : i % 2 ? [] : [[t0, h0]]) beam(at(t, h - .1), at(t, h + .98), .17, RED, 1);
    }
    const step = at(over, v - reach + 2 * reach * (t0 + t1) / 2), top = G + height((t0 + t1) / 2);
    c.rigid(step.x, step.s, () => { const made = c.solid(step.x, step.s, 1.7, 2 * reach / parts); if (made) made.top = top; }, itemFrame(c.start + step.s, c.east + step.x, along));
  }
  for (const [a, b, r] of [[.35, -.45, .5], [.62, .1, .42], [.2, .5, .55], [-.72, .2, .45], [.5, .42, .36]]) { const x = u + a * rx, y = v + b * rz; turned(7, [[r, water - G + .02], [0, water - G + .05]], '#6f9a54', x, y); if (r > .45) turned(5, [[.05, water - G + .05], [.2, water - G + .2], [0, water - G + .26]], '#e8a9b8', x, y); }
  for (const [a, r] of [[.5, .8], [.85, .55], [2.6, .9], [4.4, .6]]) turned(5, [[r, 0], [r * 1.1, r * .4], [r * .6, r * .95], [0, r * 1.05]], '#9a9588', u + Math.cos(a) * (rx + .1), v + Math.sin(a) * (rz + .1));
}
// What a pagoda's garden holds: its walk kept clear for the gate and the lanterns, and a pond
const walk = g => [{ u: 0, v: gateAt(g), w: 8, d: 3, build() {} }, ...lanternsAt(g).map(([u, v]) => ({ u, v, w: 1.2, d: 1.2, build() {} }))];

export const TALL_GARDENS = {
  watertower: {
    grounds: { edge: true, features: [court] },
    *build(kit) {
      const w = pieces(kit), { v, k } = stem(kit);
      kit.record(yield* [coppertop, tinman, goblet][kit.variant](kit, w, v, k));
    },
  },
  windmill: {
    court: () => 10,
    grounds: { edge: true, features: [tables] },
    movers: turning,
    *build(kit) { kit.record(yield* [stageMill, smockMill, whiteMill][kit.variant](kit, pieces(kit))); },
  },
  pagoda: {
    court: () => 5,
    grounds: { features: [walk, pond, tables] },
    *build(kit) {
      const w = pieces(kit), top = yield* [brickPagoda, timberPagoda, porcelainPagoda][kit.variant](kit, w, drawn(kit));
      if (!gate(kit, w)) kit.plinthSign(kit.court / 2 + 3.2, kit.front - Math.max(1.6, kit.setback * .5), 3.6);
      for (const [u, v] of lanternsAt(kit)) lantern(kit, w, u, v);
      kit.record(top);
    },
  },
};
