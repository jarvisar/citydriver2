import * as THREE from 'three';
import { PAVEMENT_LEVEL as G } from './city-route.js';
import { edgeFacade } from './city-building-parts.js';
import { bar, loft, spire, turned } from './city-shapes.js';
import { tieredSolids } from './city-roof-forms.js';
import { nightLit } from './city-glass.js';
import { clock } from './city-detail-assets.js';
import { cityAssets } from './city-assets.js';
import { intersection, solids } from '../mapgen/booleans.js';

// What centuries of town building leave over the roofs: the churches, a bell
// tower in a row of houses and a gate of the old town wall. (See tall-landmarks.js for what a kind is.)
const STONE = '#e3d7bd', TRIM = '#efe4c9', PAVING = '#c9bfa9', SLATE = '#5f676e', LEAD = '#7f8a90', COPPER = '#62958b', TILE = '#a35f4a', GOLD = '#d9a93f';
const SOFFIT = '#a89c84', OAK = '#6f4c35', IRON = '#3b4247', LOUVER = '#6b6358', DARK = '#3a3934', LAMP = '#e3b878', GLASS = ['#56687c', '#6e5d6b', '#5f7062'];
const TAU = Math.PI * 2;

// Arches, from the left springing to the right: [across, up], each of a unit
const ARCHES = {
  pointed: [[-1, 0], [-.84, .42], [-.48, .78], [0, 1], [.48, .78], [.84, .42], [1, 0]],
  lancet: [[-1, 0], [-.6, .64], [0, 1], [.6, .64], [1, 0]],
  round: [[-1, 0], [-.87, .5], [-.5, .87], [0, 1], [.5, .87], [.87, .5], [1, 0]],
  arc: [[-1, 0], [-.71, .71], [0, 1], [.71, .71], [1, 0]],
  // (steep at first, so that a tall load clears the haunches)
  gate: [[-1, 0], [-.86, .4], [-.5, .78], [0, 1], [.5, .78], [.86, .4], [1, 0]],
};
// The glass in an arch's head, over the square pane below it. (Its height
// runs on from that pane's top, so the two are lit as one: see city-glass.js.)
const heads = new Map();
function head(kind) {
  let geometry = heads.get(kind);
  if (!geometry) {
    const p = ARCHES[kind].map(([a, b]) => [a / 2, .5 + b * .2, 0]), positions = [];
    for (let i = 1; i < p.length - 1; i++) positions.push(...p[0], ...p[i + 1], ...p[i]);
    geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    heads.set(kind, geometry);
  }
  return geometry;
}

// The pieces these buildings are drawn with, all but the glass and a few
// boxes as faces in the cell's body mesh. Heights are over the pavement; u
// runs along the street and v into the site, as in buildLandmarkSteps.
function drawing(kit) {
  const { c, at, bodies } = kit, near = !c.distant;
  const P = (u, v) => { const p = at(u, v); return { x: p.x, y: p.s }; };
  const L = (u, y, v) => { const p = at(u, v); return [p.x, G + y, -p.s]; };
  const tri = (a, b, d, colour) => bodies.face(a[0], a[1], a[2], b[0], b[1], b[2], d[0], d[1], d[2], colour);
  const quad = (a, b, d, e, colour) => { tri(a, b, d, colour); tri(a, d, e, colour); };
  const rect = (w, d, u = 0, v = 0) => [P(u - w / 2, v - d / 2), P(u + w / 2, v - d / 2), P(u + w / 2, v + d / 2), P(u - w / 2, v + d / 2)];
  // (its flat sides square to the building's)
  const ring = (n, r, u = 0, v = 0, turn = Math.PI / n) => Array.from({ length: n }, (_, k) => P(u + Math.cos(turn + k / n * TAU) * r, v + Math.sin(turn + k / n * TAU) * r));
  const cap = (r, y, colour, up = true) => { for (let i = 1; i < r.length - 1; i++) bodies.flat(r[0], r[i], r[i + 1], G + y, colour, null, up); };
  const sides = (r, y0, y1, colour) => bodies.prism(r, G + y0, G + y1, colour);
  const taper = (a, y0, b, y1, colour) => loft(bodies, a, G + y0, b, G + y1, colour);
  const point = (r, y0, u, v, y1, colour) => spire(bodies, r, G + y0, P(u, v), G + y1, colour);
  const block = (r, y0, y1, colour, { top = colour, under = false } = {}) => { sides(r, y0, y1, colour); if (top) cap(r, y1, top); if (under) cap(r, y0, under === true ? colour : under, false); };
  // A string course round a shaft: `shape(k)` is the shaft's ring grown by k. Flat below, weathered above.
  const course = (shape, y, colour, out = .3, h = .5, rest = 0) => {
    const r = shape(out);
    if (!near) { block(r, y, y + h * .8, colour); return; }
    cap(r, y, colour, false); sides(r, y, y + h * .6, colour); taper(r, y + h * .6, shape(rest), y + h, colour);
  };
  const knob = (u, v, y, r, colour, n = 8) => { const p = P(u, v); turned(bodies, p.x, p.y, [[r * .3, G + y - r], [r, G + y - r * .35], [r, G + y + r * .35], [0, G + y + r]], n, colour); };
  // A profile [across, up], anticlockwise, drawn out along v (seen from the
  // street: across is u) or along u (across is v); a corner all its others see comes first
  const extrude = (axis, profile, from, to, colour, { ends = [true, true], side = () => colour } = {}) => {
    const face = axis === 'v' ? from : to, back = axis === 'v' ? to : from, at3 = axis === 'v' ? ([p, y], a) => L(p, y, a) : ([p, y], a) => L(a, y, p);
    for (let i = 1; i < profile.length - 1; i++) {
      if (ends[0]) tri(at3(profile[0], face), at3(profile[i], face), at3(profile[i + 1], face), colour);
      if (ends[1]) tri(at3(profile[0], back), at3(profile[i + 1], back), at3(profile[i], back), colour);
    }
    profile.forEach((p, i) => { const q = profile[(i + 1) % profile.length], paint = side(i); if (paint) quad(at3(p, face), at3(p, back), at3(q, back), at3(q, face), paint); });
  };
  // A pitched roof with thickness, its ridge along `axis`, over walls `span`
  // apart about `mid` whose tops are at y: eaves out by `over`, and out past the gables by `verge`
  const saddle = (axis, mid, span, from, to, y, rise, colour, { over = .45, verge = .3, thick = .28, trim = SOFFIT, open = [true, true] } = {}) => {
    const h = span / 2, slope = rise / h, e = h + over, low = y - over * slope, a = from - verge, b = to + verge;
    if (!near) {
      const at3 = axis === 'v' ? (p, h, q) => L(mid + p, h, q) : (p, h, q) => L(q, h, mid + p), [p, q] = axis === 'v' ? [a, b] : [b, a];
      quad(at3(e, low + thick, p), at3(e, low + thick, q), at3(0, y + rise + thick, q), at3(0, y + rise + thick, p), colour);
      quad(at3(-e, low + thick, q), at3(-e, low + thick, p), at3(0, y + rise + thick, p), at3(0, y + rise + thick, q), colour);
      return;
    }
    extrude(axis, [[mid, y + rise + thick], [mid - e, low + thick], [mid - e, low], [mid, y + rise]], a, b, trim, { ends: open, side: i => i === 0 ? colour : i === 3 ? null : trim });
    extrude(axis, [[mid, y + rise + thick], [mid, y + rise], [mid + e, low], [mid + e, low + thick]], a, b, trim, { ends: open, side: i => i === 3 ? colour : i === 0 ? null : trim });
  };
  // A wall's frame: offsets along side `i` of a ring, heights and distance out (see edgeFacade)
  const wall = (r, i) => edgeFacade(c, r[i], r[(i + 1) % r.length]);
  const edge = (a, b) => edgeFacade(c, a, b);
  const on = (f, o, y, out) => f.position(o, G + y, out);
  // A plate on a wall from `back` out to `out`, its outline [offset, up] anticlockwise from outside
  const plate = (f, outline, back, out, colour, { edges = colour, skip = null } = {}) => {
    for (let i = 1; i < outline.length - 1; i++) tri(on(f, ...outline[0], out), on(f, ...outline[i], out), on(f, ...outline[i + 1], out), colour);
    if (edges) outline.forEach((p, i) => { if (skip?.includes(i)) return; const q = outline[(i + 1) % outline.length]; quad(on(f, ...p, out), on(f, ...p, back), on(f, ...q, back), on(f, ...q, out), edges); });
  };
  // The outline of an arched opening w wide from y up to y + h, its arch the top `rise` of it
  const opening = (o, y, w, h, kind, rise) => [[o - w / 2, y], ...ARCHES[kind].map(([a, b]) => [o + a * w / 2, y + h - rise + b * rise]), [o + w / 2, y]];
  const riseOf = (w, h, kind) => kind === 'round' || kind === 'arc' ? w / 2 : Math.min(w * .92, h * .5);
  // A sill or a hood: a ledge on a wall, its top sloping out
  const ledge = (f, o, y, w, h, out, colour) => {
    const a = o - w / 2, b = o + w / 2, m = y + h * .45;
    quad(on(f, a, y, out), on(f, b, y, out), on(f, b, m, out), on(f, a, m, out), colour);
    quad(on(f, a, m, out), on(f, b, m, out), on(f, b, y + h, 0), on(f, a, y + h, 0), colour);
    quad(on(f, a, y, 0), on(f, b, y, 0), on(f, b, y, out), on(f, a, y, out), colour);
    quad(on(f, a, y, 0), on(f, a, y, out), on(f, a, m, out), on(f, a, y + h, 0), colour);
    quad(on(f, b, y, out), on(f, b, y, 0), on(f, b, y + h, 0), on(f, b, m, out), colour);
  };
  // The stone round an arched opening, standing out from the wall so that
  // what is in the opening lies deep in it
  const surround = (f, o, y, w, h, kind, colour, { margin = .3, out = .3, sill = true, rise = riseOf(w, h, kind) } = {}) => {
    const inner = opening(o, y, w, h, kind, rise), outer = opening(o, y, w + margin * 2, h + margin * 1.25, kind, rise + margin * 1.25 * (kind === 'round' || kind === 'arc' ? .8 : 1));
    for (let i = 0; i < inner.length - 1; i++) {
      const p = inner[i], q = inner[i + 1], r = outer[i + 1], s = outer[i];
      quad(on(f, ...p, out), on(f, ...q, out), on(f, ...r, out), on(f, ...s, out), colour);
      quad(on(f, ...p, out), on(f, ...p, .02), on(f, ...q, .02), on(f, ...q, out), colour);
      quad(on(f, ...r, out), on(f, ...r, 0), on(f, ...s, 0), on(f, ...s, out), colour);
    }
    if (sill) ledge(f, o, y - .3, w + margin * 2 + .3, .34, out + .16, colour);
  };
  // (a lancet's glass is the pointed one: its corners go in behind the stone)
  const pane = (kind, p, w, tall, paint, yaw) => { const cut = kind === 'lancet' ? 'pointed' : kind === 'arc' ? 'round' : kind; c.item(`glass-${cut}`, head(cut), c.materials.glass, [p[0], p[1] - tall * .5, p[2]], [w, tall, 1], paint, yaw); };
  // An arched window: a stone surround, its glass deep in it, and bars
  const window = (f, o, y, w, h, { kind = 'pointed', colour = TRIM, glass = GLASS[0], light = 2, margin = .3, out = .3, bars = 0, sill = true, rise = riseOf(w, h, kind) } = {}) => {
    const paint = nightLit(glass, light), spring = h - rise;
    if (!near) {
      // (the glass well out from its frame: closer, the two flickered half a kilometer off)
      if (w >= 1.5) f.add(o, G + y + (h - rise * .2) / 2, .06, w + margin * 1.6, h - rise * .2 + margin, .16, colour, 'solid', true);
      f.add(o, G + y + (h - rise * .35) / 2, .42, w, h - rise * .35, .09, paint, 'glass');
      return;
    }
    surround(f, o, y, w, h, kind, colour, { margin, out, sill, rise });
    f.add(o, G + y + spring / 2, .055, w, spring, .09, paint, 'glass');
    const p = on(f, o, y + spring, .1), tall = rise / .2;
    pane(kind, p, w, tall, paint, f.yaw);
    for (let k = 1; k <= bars; k++) f.add(o + (k / (bars + 1) - .5) * w, G + y + (spring + rise * (bars === 1 ? 1 : .72)) / 2, .15, .13, spring + rise * (bars === 1 ? 1 : .72), .12, colour);
    if (bars) f.add(o, G + y + spring, .15, w, .13, .1, colour);
  };
  // A belfry's opening: louvers across the dark, and a light behind them after dark
  const louvers = (f, o, y, w, h, { kind = 'pointed', colour = TRIM, margin = .3, out = .4, sill = true, rise = riseOf(w, h, kind) } = {}) => {
    const tall = h - rise * .45;
    if (!near) { f.add(o, G + y + (h - rise * .2) / 2, .06, w + margin * 1.8, h + margin, .16, colour, 'solid', true); f.add(o, G + y + tall / 2, .42, w, tall, .1, LAMP, 'lit'); return; }
    surround(f, o, y, w, h, kind, colour, { margin, out, sill, rise });
    plate(f, opening(o, y, w, h, kind, rise).reverse(), 0, .03, DARK, { edges: null });
    f.add(o, G + y + (h - rise) / 2, .06, w, h - rise, .05, LAMP, 'lit');
    const step = .62, count = Math.floor((h - rise * .3) / step);
    for (let k = 0; k < count; k++) {
      const top = y + .5 + k * step, half = top < y + h - rise ? w / 2 : w / 2 * Math.max(.3, 1 - (top - (y + h - rise)) / rise * .8);
      const a = on(f, o - half, top, .1), b = on(f, o + half, top, .1), d = on(f, o + half, top - .32, out - .06), e = on(f, o - half, top - .32, out - .06);
      quad(e, d, b, a, LOUVER); quad(a, b, d, e, LOUVER);
    }
  };
  // A wall w wide on a frame from y0 to y1 with arched openings [{ o, w,
  // spring, rise, kind }] right through it, `deep` from its outer face at `out`
  const pierced = (f, from, to, y0, y1, openings, { out = 0, deep = 1, colour = STONE, reveal = colour, inside = colour, back = true, ends = false } = {}) => {
    const inner = out - deep;
    openings.forEach((hole, k) => {
      const a = k ? (openings[k - 1].o + openings[k - 1].w / 2 + hole.o - hole.w / 2) / 2 : from, b = k < openings.length - 1 ? (hole.o + hole.w / 2 + openings[k + 1].o - openings[k + 1].w / 2) / 2 : to;
      const l = hole.o - hole.w / 2, r = hole.o + hole.w / 2, arch = ARCHES[hole.kind ?? 'round'].map(([x, y]) => [hole.o + x * hole.w / 2, hole.spring + y * hole.rise]);
      const both = (p, q, s, t) => { quad(on(f, ...p, out), on(f, ...q, out), on(f, ...s, out), on(f, ...t, out), colour); if (back) quad(on(f, ...q, inner), on(f, ...p, inner), on(f, ...t, inner), on(f, ...s, inner), inside); };
      both([a, y0], [l, y0], [l, y1], [a, y1]); both([r, y0], [b, y0], [b, y1], [r, y1]);
      const edge = (p, q) => quad(on(f, ...p, out), on(f, ...p, inner), on(f, ...q, inner), on(f, ...q, out), reveal);
      edge([l, y0], [l, hole.spring]); edge([r, hole.spring], [r, y0]);
      for (let i = 0; i < arch.length - 1; i++) { both(arch[i], arch[i + 1], [arch[i + 1][0], y1], [arch[i][0], y1]); edge(arch[i], arch[i + 1]); }
    });
    if (ends) { quad(on(f, from, y0, inner), on(f, from, y0, out), on(f, from, y1, out), on(f, from, y1, inner), colour); quad(on(f, to, y0, out), on(f, to, y0, inner), on(f, to, y1, inner), on(f, to, y1, out), colour); }
  };
  // A buttress against a wall, w wide: [out, up] from the ground to where it dies into the wall
  const buttress = (f, o, w, profile, colour, slopes = colour) => {
    const a = o - w / 2, b = o + w / 2;
    for (let i = 0; i < profile.length - 1; i++) {
      const [r0, y0] = profile[i], [r1, y1] = profile[i + 1];
      quad(on(f, a, y0, r0), on(f, b, y0, r0), on(f, b, y1, r1), on(f, a, y1, r1), r0 === r1 ? colour : slopes);
      for (const [x, way] of [[a, 1], [b, -1]]) {
        const p = [on(f, x, y0, 0), on(f, x, y0, r0), on(f, x, y1, r1), on(f, x, y1, 0)];
        if (way < 0) p.reverse();
        if (r1 > 0 || way > 0) tri(p[0], p[1], p[2], colour);
        if (r1 > 0 || way < 0) tri(p[0], p[2], p[3], colour);
      }
    }
  };
  const box = (u, y, v, w, h, d, colour, kind) => kit.box(u, G + y, v, w, h, d, colour, kind);
  const pinnacle = (u, v, w, y0, y1, y2, colour, roof, tip = null) => {
    block(rect(w, w, u, v), y0, y1, colour, { top: null });
    const r = rect(w + .36, w + .36, u, v);
    if (near) cap(r, y1, colour, false);
    point(r, y1, u, v, y2, roof);
    if (tip && near) knob(u, v, y2 + .1, .24, tip, 6);
  };
  // A wall `thick` round a flat top, its coping out over both faces; `shape(k)` is the top's ring grown by k
  const parapet = (shape, thick, y0, y1, colour, coping) => {
    if (!near) { block(shape(0), y0, y1 + .2, colour, { top: LEAD }); return; }
    const outer = shape(0), inner = shape(-thick);
    sides(outer, y0, y1, colour); bodies.wall(inner, G + y1, G + y0, colour, true);
    const a = shape(.12), b = shape(-thick - .1), strip = (p, q, y, up) => p.forEach((_, i) => { const j = (i + 1) % p.length; bodies.flat(p[i], p[j], q[j], G + y, coping, null, up); bodies.flat(p[i], q[j], q[i], G + y, coping, null, up); });
    strip(a, b, y1 + .22, true); sides(a, y1, y1 + .22, coping); strip(a, outer, y1, false);
    bodies.wall(b, G + y1 + .22, G + y1, coping, true);
  };
  // A small gabled opening standing out of a roof or a spire, facing `s` along `axis`
  const dormer = (axis, s, mid, y, w, h, rise, outer, inner, colour, roof, { dark = DARK, over = .16, shift = 0 } = {}) => {
    const from = Math.min(s * outer, s * inner) + shift, to = Math.max(s * outer, s * inner) + shift, shown = (axis === 'v') === (s < 0) ? [true, false] : [false, true];
    extrude(axis, [[mid, y + h + rise], [mid - w / 2, y + h], [mid - w / 2, y], [mid + w / 2, y], [mid + w / 2, y + h]], from, to, colour, { ends: shown, side: i => i === 1 || i === 3 ? colour : null });
    const a = shown[axis === 'v' ? 0 : 1] ? from - over : from, b = shown[axis === 'v' ? 1 : 0] ? to + over : to;
    saddle(axis, mid, w, a, b, y + h, rise, roof, { over, verge: 0, thick: .16, trim: roof, open: shown });
    if (!near) return;
    const face = s * (outer + .03) + shift, m = w * .29, spring = y + h * .72, top = y + h + rise * .34, L3 = axis === 'v' ? (p, q) => L(p, q, face) : (p, q) => L(face, q, p);
    const p = [L3(mid, top), L3(mid - m, spring), L3(mid - m, y + .2), L3(mid + m, y + .2), L3(mid + m, spring)];
    if (!shown[0]) p.reverse();
    for (let i = 1; i < 4; i++) tri(p[0], p[i], p[i + 1], dark);
  };
  // A flat strip up a wall: a pilaster, a rib, a band
  const strip = (f, o, w, y0, y1, out, colour, { caps = false } = {}) => plate(f, [[o - w / 2, y0], [o + w / 2, y0], [o + w / 2, y1], [o - w / 2, y1]], 0, out, colour, { skip: caps ? null : [0, 2], edges: near ? colour : null });
  const column = (u, v, r, y0, y1, colour, n = 8) => { block(ring(n, r * 1.35, u, v), y0, y0 + .3, colour); sides(ring(n, r, u, v), y0 + .3, y1 - .3, colour); block(ring(n, r * 1.35, u, v), y1 - .3, y1, colour, { under: true }); };
  // A clock on a wall, in a round frame; from afar a pale disc
  const dial = (f, o, y, d, colour, out = .2) => {
    const disc = r => Array.from({ length: near ? 12 : 10 }, (_, i) => { const a = i / (near ? 12 : 10) * TAU; return [o + Math.cos(a) * r, y + Math.sin(a) * r]; });
    plate(f, disc(d / 2 + .22), 0, near ? out : .6, near ? colour : '#efe3bd', { edges: near ? colour : null });
    if (near) { const q = f.position(o, 0, out - .03); clock(c, q[0], G + y, -q[2], d, f.yaw); }
  };
  // A gilded sun on a wall: a round boss and its rays
  const sun = (f, o, y, r, out) => {
    const disc = (n, q, turn = 0) => Array.from({ length: n }, (_, i) => { const a = turn + i / n * TAU; return [o + Math.cos(a) * q, y + Math.sin(a) * q]; });
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU, p = d => [o + Math.cos(a + d) * r * .55, y + Math.sin(a + d) * r * .55]; tri(on(f, ...p(.2), out), on(f, ...p(-.2), out), on(f, o + Math.cos(a) * r * (i % 2 ? 1.15 : 1.4), y + Math.sin(a) * r * (i % 2 ? 1.15 : 1.4), out), GOLD); }
    plate(f, disc(10, r * .62), .1, out + .12, GOLD);
  };
  // One tooth of a battlement at (u, v), its long way along v if `side`; forked like a swallow's tail
  const merlon = (u, v, side, w, h, thick, y, colour, fork = true) => {
    const m = side ? v : u, t = side ? u : v, axis = side ? 'u' : 'v';
    extrude(axis, fork ? [[m, y + h * .55], [m - w / 2, y + h], [m - w / 2, y], [m + w / 2, y], [m + w / 2, y + h]] : [[m - w / 2, y], [m + w / 2, y], [m + w / 2, y + h], [m - w / 2, y + h]], t - thick / 2, t + thick / 2, colour, { side: i => (fork ? i === 2 : i === 0) ? null : colour });
  };
  const bench = (u, v) => { if (near) kit.loose('bench', 'bench', cityAssets.bench, u, v, G + .07, kit.along + Math.PI / 2, () => kit.block(u, v, 2, .7)); };
  // A bell under its headstock, its mouth at y
  const bell = (u, v, y, r, colour = '#b8903f') => {
    if (!near) { taper(ring(4, r, u, v), y, ring(4, r * .5, u, v), y + r * 1.6, colour); return; }
    const q = P(u, v);
    turned(bodies, q.x, q.y, [[r, G + y], [r * .72, G + y + r * .5], [r * .56, G + y + r * 1.3], [r * .22, G + y + r * 1.7]], 8, colour);
    cap(ring(8, r, u, v, 0), y, '#5a4522', false);
  };
  // Lamplight on the paving at (u, v), `y` high (see NightLighting)
  const pool = (u, v, width, y = .1) => {
    if (!near || !c.features.shopLights) return;
    const p = at(u, v);
    c.features.shopLights.push({ x: c.east + p.x, z: -(c.start + p.s), yaw: Math.atan2(kit.ty, kit.tx), width, light: 0, ground: G + y });
  };
  // Colliders: one tier of a building over another, from `from` up; a slope
  // of a roof, for someone to stand on (see roofSurface in collision.js): its
  // corners [u, v], two along its eave at y0, one where it is y1 high; and the two of a pitched roof
  const tier = (r, from, y) => kit.solidBody(r, G + y, G + from);
  // a dome or a spire, in rings [corners, height] of as many corners each (see tieredSolids)
  const tapered = (rings, from) => tieredSolids(c, rings.map(([r, y]) => [r, G + y]), G + from);
  const slope = (corners, a, b, top, y0, y1) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], world = (u, v) => { const p = P(u, v); return { x: c.east + p.x, z: -(c.start + p.y) }; };
    const pitch = { from: world(...top), to: world(top[0] + d[0], top[1] + d[1]), run: Math.abs((top[0] - a[0]) * d[1] - (top[1] - a[1]) * d[0]), eaves: G + y0, gable: true };
    for (const solid of tier(corners.map(q => P(...q)), y0 - .3, y0)) { solid.ridge = G + y1; solid.pitch = pitch; }
  };
  const pitched = (axis, mid, span, from, to, y0, y1) => {
    const at2 = (p, q) => axis === 'v' ? [mid + p, q] : [q, mid + p], h = span / 2;
    for (const s of [-1, 1]) slope([at2(s * h, from), at2(s * h, to), at2(0, to), at2(0, from)], at2(s * h, from), at2(s * h, to), at2(0, from), y0, y1);
  };
  return { ...kit, hold: kit.block, pool, tier, tapered, slope, pitched, sun, merlon, bench, pane, strip, column, dial, bell, near, P, L, tri, quad, rect, ring, edge, cap, sides, taper, point, block, course, knob, extrude, saddle, wall, on, plate, opening, ledge, surround, window, louvers, pierced, buttress, box, pinnacle, parapet, dormer };
}
const mirrored = (profile, side) => side > 0 ? profile : [profile[0], ...profile.slice(1).reverse()].map(([p, y]) => [-p, y]);

// ---- The churches

// Three steps up to a door from its front and sides, each one up on foot, and
// the landing they lead to, back to the wall
function flight(k, w, wall, deep, face = STONE) {
  if (!k.near) { k.block(k.rect(w + .9, deep + .45, 0, wall - (deep + .45) / 2), 0, .6, TRIM); return; }
  for (let i = 0; i < 3; i++) {
    const out = (2 - i) * .45, h = .2 + i * .3;
    // (each runs in under the wall a little further than the last, so that no two backs share a plane)
    k.block(k.rect(w + out * 2, deep + out + .1 + i * .1, 0, wall - (deep + out) / 2 + .05 + i * .05), 0, h, i % 2 ? TRIM : face);
    k.hold(0, wall - (deep + out) / 2, w + out * 2, deep + out, G + h);
  }
}
// A gable carried up over the roof behind it and coped, `from` to `to` thick
function coped(k, axis, mid, span, from, to, y, rise, colour, coping, foot = y) {
  const h = span / 2 + .28, top = y + rise + .7, low = y + .45;
  if (!k.near) { k.extrude(axis, [[mid, top + .2], [mid - h, low + .2], [mid - h, foot], [mid + h, foot], [mid + h, low + .2]], from, to, colour, { side: i => i === 2 ? null : i === 0 || i === 4 ? coping : colour }); return; }
  k.extrude(axis, [[mid, top], [mid - h, low], [mid - h, foot], [mid + h, foot], [mid + h, low]], from, to, colour, { side: i => i === 1 || i === 3 ? colour : null });
  const line = [[mid, top + .26], [mid - h - .14, low + .26], [mid - h - .14, low - .02], [mid, top - .02]];
  k.extrude(axis, line, from - .1, to + .1, coping, { side: i => i === 3 ? null : coping });
  k.extrude(axis, [line[0], ...line.slice(1).reverse()].map(([p, q]) => [2 * mid - p, q]), from - .1, to + .1, coping, { side: i => i === 0 ? null : coping });
}
// A light under a belfry's whole ceiling: from the street its bells stand out
// against it after dark
function lamp(k, u, v, y, size) {
  if (k.near) { k.box(u, y - .16, v, size, .3, size, LAMP, 'lit'); return; }
  k.beacon(u, G + y - .6, v, 1.4, LAMP);
}
// A weathercock on its rod, or a plain vane, looking into the harbor's breeze
function vane(k, u, v, y, size, cock) {
  const { L, tri, near } = k, a = .6, x = Math.cos(a), z = Math.sin(a), at = ([p, q]) => L(u + p * size * x, y + q * size, v + p * size * z);
  k.block(k.rect(.16, .16, u, v), y - 1.9 * size, y + .1 * size, GOLD, { top: null });
  const shape = cock ? [[[-.1, 0], [.35, .02], [.62, .3], [.3, .55], [-.2, .5], [-.45, .3]], [[-.45, .3], [-.2, .5], [-.62, 1.02], [-1.05, .95], [-1.12, .5], [-.85, .25]], [[.3, .55], [.62, .3], [.78, .72], [.7, 1.02], [.5, 1.05], [.36, .85]], [[.78, .72], [1, .66], [.76, .84]], [[.5, 1.05], [.7, 1.02], [.66, 1.24], [.5, 1.2], [.42, 1.28]]]
    : [[[0, .1], [1.1, .1], [.8, .42], [1.1, .74], [0, .74]], [[-.95, .3], [-.95, .54], [0, .54], [0, .3]], [[-.95, .08], [-1.45, .42], [-.95, .76]]];
  for (const part of shape) for (let i = 1; i < part.length - 1; i++) { const p = [at(part[0]), at(part[i]), at(part[i + 1])]; tri(p[0], p[1], p[2], GOLD); tri(p[0], p[2], p[1], GOLD); }
  if (near) for (const [du, dv] of [[1, 0], [0, 1]]) k.block(k.rect(du ? 1.5 * size : .1, dv ? 1.5 * size : .1, u, v), y - .75 * size, y - .65 * size, GOLD, { under: true });
}
// Church doors under a deep gabled porch: glazed doors in the wall, oak
// leaves folded back beside them, and a fanlight over
function porch(k, wall, { w, deep, spring, rise, top, peak, door, kind = 'pointed', colour, reveal, roof }) {
  const { rect, extrude, saddle, near } = k, face = wall - deep, f = k.wall(rect(w, deep, 0, wall - deep / 2), 0);
  if (!near) kind = 'lancet';
  flight(k, w + .5, wall, deep + 1); k.pool(0, wall - deep - 3.8, w + 3);
  k.pierced(f, -w / 2, w / 2, 0, top, [{ o: 0, w: door + .5, spring, rise, kind }], { deep, colour, reveal, back: false });
  for (const s of [-1, 1]) { const q = [k.L(s * w / 2, 0, face), k.L(s * w / 2, 0, wall), k.L(s * w / 2, top, wall), k.L(s * w / 2, top, face)]; if (s < 0) q.reverse(); k.quad(...q, colour); }
  extrude('v', [[0, peak], [-w / 2, top], [w / 2, top]], face, wall, colour, { ends: [true, false], side: () => null });
  saddle('v', 0, w, face - .3, wall, top, peak - top, roof, { over: .32, verge: 0, thick: .24, trim: TRIM, open: [true, false] });
  k.entrance(0, wall, door, spring - 1, .8);
  if (near) {
    const inner = k.wall(rect(w, deep, 0, wall + deep / 2), 0);
    k.surround(inner, 0, .8, door + .02, spring + rise - 1.05, kind, reveal, { margin: .28, out: deep * .42, sill: false, rise: rise * .9 });
    const y = spring + .1, tall = rise * .82, p = k.on(inner, 0, y, .3);
    k.pane(kind, p, door, tall / .2, nightLit(GLASS[0], 0), inner.yaw);
    for (const s of [-1, 1]) {
      k.box(s * (door / 2 + .13), .8 + (spring - 1.1) / 2, face + .62, .12, spring - 1.1, door / 2 - .1, OAK);
      for (const h of [1.3, spring - .85]) k.box(s * (door / 2 + .06), h, face + .62, .04, .16, door / 2 - .16, IRON);
    }
  }
  for (const s of [-1, 1]) k.hold(s * (w + door + .5) / 4, wall - deep / 2, (w - door - .5) / 2, deep, G + top);
  k.solidBody(rect(door + .5, deep, 0, wall - deep / 2), G + top, G + spring);
}

// A tower's foot, `out` from its shaft t square about (0, tv), open where its door is
function foot(k, t, tv, out, y0, y1, colour) {
  const gap = 1.5, h = t / 2 + out, w = h - gap, block = (inset, s) => k.rect(w - inset, h * 2 - inset * 2, s * (gap + (w - inset) / 2), tv);
  for (const s of [-1, 1]) { k.sides(block(0, s), 0, y0, colour); k.taper(block(0, s), y0, block(out - .06, s), y1, colour); k.solidBody(block(0, s), G + y1); }
}

function* needle(k) {
  const { W, D, front: F, rect, ring, near, wall, block, sides, cap, extrude, saddle, window, buttress } = k, S = '#cbbd9d', X = '#e8dec4', R = SLATE;
  const t = 8.4, tv = F + t / 2, H = 26, shaft = (r = 0) => rect(t + r * 2, t + r * 2, 0, tv);
  // The nave between its aisles, and on a deep site a crossing and a chancel
  const nw = W * .56, n = nw / 2, aw = W / 2 - n - .9, long = D > 29, n0 = F + t - .3, back = D / 2 - .9, n1 = long ? back - 5.4 : back, eaves = 10.8, rise = 7.4, half = [-1, 1];
  const wide = (a, b, w, u = 0) => rect(w, b - a, u, (a + b) / 2);
  block(wide(n0 - .2, n1 + .25, nw + .5), 0, 1, X);
  sides(wide(n0, n1, nw), .9, eaves, S);
  extrude('v', [[0, eaves + rise], [-n, eaves], [n, eaves]], n0, n1, S, { ends: [true, false], side: () => null });
  saddle('v', 0, nw, n0 - .1, n1 - .5, eaves, rise, R, { verge: 0, open: [true, false] });
  coped(k, 'v', 0, nw, n1 - .55, n1, eaves, rise, S, X);
  const a0 = n0 + .9, a1 = long ? n1 - 6.4 : n1 - .9, bays = Math.max(2, Math.round((a1 - a0) / 3.9)), bay = (a1 - a0) / bays, out = n + aw;
  const steps = near ? [[.9, 0], [.9, 2.5], [.55, 3.1], [.55, 4.1], [0, 4.8]] : [[.9, 0], [.55, 4.1], [0, 4.8]];
  for (const s of half) {
    const u = s * (n + aw / 2);
    block(wide(a0 - .22, a1 + .22, aw + .25, u + s * .12), 0, .9, X);
    const inner = mirrored([[n, 7.3], [n, .8], [out, .8], [out, 4.9]], s), lean = mirrored([[n, 7.6], [n, 7.3], [out + .4, 4.65], [out + .4, 4.93]], s);
    extrude('v', inner, a0, a1, S, { side: i => (s > 0 ? i : 3 - i) === 2 ? S : null });
    extrude('v', lean, a0 - .2, a1 + .2, X, { side: i => { const e = s > 0 ? i : 3 - i; return e === 3 ? R : e === 0 ? null : e === 1 ? SOFFIT : X; } });
    const f = wall(wide(a0, a1, aw, u), s > 0 ? 1 : 3), over = wall(wide(a0, a1, nw), s > 0 ? 1 : 3);
    for (let i = 0; i <= bays; i++) {
      const o = -(a1 - a0) / 2 + i * bay;
      buttress(f, Math.max(-(a1 - a0) / 2 + .4, Math.min((a1 - a0) / 2 - .4, o)), .8, steps, S, X);
      if (i === bays) continue;
      window(f, o + bay / 2, 1.5, 1.35, 2.9, { kind: 'lancet', colour: X, glass: GLASS[(i + (s > 0 ? 1 : 0)) % 3], bars: 1 });
      window(over, o + bay / 2, 8.15, 1.15, 2.1, { kind: 'lancet', colour: X, margin: .22, out: .22 });
    }
    // (the aisles' ends either side of the tower)
    window(wall(wide(a0, a1, aw, u), 0), 0, 1.7, 1, 2.9, { kind: 'lancet', colour: X });
    if (near) for (let i = 0; i < bays; i += bays > 3 ? 2 : 1) k.dormer('u', s, a0 + (i + .5) * bay, 13.2, 1.1, .7, .8, n * (eaves + rise - 13.2) / rise + .25, .8, X, R, { dark: LOUVER });
    yield;
    if (long) {
      const c0 = n1 - 6.3, c1 = n1 - .3, cm = (c0 + c1) / 2, e = W / 2 - .4;
      block(rect(e - n + .8, 6.5, s * (n + e - .8) / 2 + s * .33, cm), 0, 1, X);
      sides(rect(e - n + .5, 6, s * (n + e - .5) / 2, cm), .9, 9.8, S);
      saddle('u', cm, 6, s > 0 ? .8 : -e + .5, s > 0 ? e - .5 : -.8, 9.8, 5.6, R, { verge: 0, open: [s > 0, s < 0] });
      coped(k, 'u', cm, 6, s > 0 ? e - .55 : -e, s > 0 ? e : -e + .55, 9.8, 5.6, S, X);
      const g = wall(rect(e * 2, 6, 0, cm), s > 0 ? 1 : 3);
      window(g, 0, 3, 2.3, 5.6, { colour: X, glass: GLASS[s > 0 ? 0 : 1], bars: 2 });
      for (const o of half) buttress(g, o * 2.55, .8, near ? [[.9, 0], [.9, 4.4], [.55, 5.2], [.55, 8], [0, 9]] : [[.9, 0], [.55, 8], [0, 9]], S, X);
    }
  }
  if (long) {
    const m = nw - 2.2;
    block(wide(n1 - .2, back + .25, m + .5), 0, 1, X); sides(wide(n1 - .3, back, m), .9, 8.4, S);
    saddle('v', 0, m, n1, back - .5, 8.4, 5.6, R, { verge: 0, open: [false, false] });
    coped(k, 'v', 0, m, back - .55, back, 8.4, 5.6, S, X);
    for (const i of [1, 3]) for (const o of [-1.2, 1.3]) window(wall(wide(n1, back, m), i), (i === 1 ? 1 : -1) * o, 2.6, 1.05, 3.9, { kind: 'lancet', colour: X, glass: GLASS[2] });
  }
  const east = wall(wide(n0, back, long ? nw - 2.2 : nw), 2), sill = long ? 2.8 : 3.4;
  window(east, 0, sill, long ? 3 : 3.8, long ? 6 : 7.4, { colour: X, glass: GLASS[1], bars: 2, margin: .4 });
  for (const o of half) buttress(east, o * ((long ? nw - 2.2 : nw) / 2 - .45), .9, near ? [[.9, 0], [.9, 4], [.55, 4.8], [.55, 7.4], [0, 8.4]] : [[.9, 0], [.55, 7.4], [0, 8.4]], S, X);
  yield;
  // The tower: a battered foot, buttresses stepping back up its corners, a
  // tall window over the porch and paired louvers to the bells
  foot(k, t, tv, .5, 1, 1.45, X); sides(shaft(), 0, H, S);
  k.course(shaft, 9.5, X); k.course(shaft, 17.3, X);
  const lofty = near ? [[1.15, 0], [1.15, 7.2], [.85, 8.1], [.85, 14.4], [.5, 15.4], [.5, 22.4], [0, 23.6]] : [[1.1, 0], [.6, 21.6], [0, 23.6]];
  for (let i = 0; i < 4; i++) {
    const f = wall(shaft(), i);
    for (const o of half) { buttress(f, o * (t / 2 - .5), .98, i === 2 ? [[.5, 16], [.5, 22.4], [0, 23.6]] : lofty, S, X); k.louvers(f, o * 1.32, 18.9, 1.5, 5, { colour: X, margin: .26 }); }
    if (i === 1 || i === 3) { window(f, 0, 11.2, 1.3, 4.2, { colour: X }); window(f, 0, 3.2, 1, 3.2, { kind: 'lancet', colour: X }); }
  }
  window(wall(shaft(), 0), 0, 10.6, 2.5, 5.6, { colour: X, bars: 2, light: 0 });
  porch(k, F, { w: 5, deep: 1.7, spring: 3.9, rise: 1.9, top: 6, peak: 9.1, door: 2.4, colour: X, reveal: '#cfbd97', roof: R });
  yield;
  k.taper(shaft(), H - 1.6, shaft(.5), H - .8, X);
  k.parapet(r => shaft(.5 + r), .45, H - .8, H + .9, S, X); cap(shaft(.05), H, LEAD);
  for (const a of half) for (const b of half) k.pinnacle(a * (t / 2 + .05), tv + b * (t / 2 + .05), 1.35, H - 1, H + 3.2, H + 7, X, LEAD, X);
  if (near) for (const a of half) for (const o of [-1.7, 0, 1.7]) { k.box(o, H + 1.4, tv + a * (t / 2 + .28), 1, .6, .45, X); k.box(a * (t / 2 + .28), H + 1.4, tv + o, .45, .6, 1, X); }
  // (two courses of paler slate round it, too thin to show from afar)
  const bands = near ? [[3.8, H, R], [3.12, 33.4, R], [2.5, 39.6, '#76818a'], [2.36, 41.1, R], [1.62, 49, '#76818a'], [1.5, 50.3, R], [.17, 64.6]] : [[3.8, H, R], [2.9, 35.6, R], [.17, 64.6]];
  for (let i = 0; i < bands.length - 1; i++) k.taper(ring(8, bands[i][0], 0, tv), bands[i][1], ring(8, bands[i + 1][0], 0, tv), bands[i + 1][1], bands[i][2]);
  for (const axis of ['u', 'v']) for (const s of half) {
    k.dormer(axis, s, axis === 'u' ? tv : 0, H + 3.6, 1.7, 2.3, 2, 3.5, 1.6, X, R, { shift: axis === 'v' ? tv : 0, dark: LOUVER });
    if (near) k.dormer(axis, s, axis === 'u' ? tv : 0, 43.4, .95, 1, 1.1, 2.2, 1, X, R, { shift: axis === 'v' ? tv : 0, dark: LOUVER });
  }
  k.block(ring(8, .5, 0, tv), 62.6, 63, GOLD, { under: true }); k.knob(0, tv, 65, .62, GOLD);
  vane(k, 0, tv, 67.6, 1.15, true);
  k.solidBody(shaft(.05), G + H); k.tier(shaft(.5), H - 1.6, H + .9); for (const [r, y] of [[3, 41], [2.1, 50], [1.2, 60]]) k.tier(ring(8, r, 0, tv), H, y);
  k.solidBody(wide(n0, n1, nw), G + eaves); k.pitched('v', 0, nw, n0, n1, eaves + .2, eaves + rise + .3);
  for (const s of half) {
    const u = s * (n + aw / 2);
    k.solidBody(wide(a0, a1, aw, u), G + 4.9); k.slope([[s * out, a0], [s * out, a1], [s * n, a1], [s * n, a0]], [s * out, a0], [s * out, a1], [s * n, a0], 5.1, 7.6);
    for (let i = 0; i <= bays; i++) k.hold(s * (out + .4), Math.max(a0 + .4, Math.min(a1 - .4, a0 + i * bay)), .8, .8, G + 4.2);
    for (const v of [tv - t / 2 + .5, tv + t / 2 - .5]) k.hold(s * (t / 2 + .5), v, 1, .98, G + 20);
    k.hold(s * (t / 2 - .5), F - .5, .98, 1, G + 20);
    if (long) { const e = W / 2 - .4, cm = n1 - 3.3; k.solidBody(rect(e - n, 6, s * (n + e) / 2, cm), G + 9.8); k.pitched('u', cm, 6, s > 0 ? 1.5 : -e, s > 0 ? e : -1.5, 10, 15.7); }
  }
  if (long) { k.solidBody(wide(n1, back, nw - 2.2), G + 8.4); k.pitched('v', 0, nw - 2.2, n1, back, 8.6, 14.3); }
  return { height: 69, stone: '#b9ad92', coping: X, roof: '#8a5a48' };
}

// Corner piers up a square shaft, standing out from its brick
function piers(k, half, tv, w, y0, y1, colour) {
  for (const a of [-1, 1]) for (const b of [-1, 1]) k.sides(k.rect(w, w, a * (half - w / 2 + .28), tv + b * (half - w / 2 + .28)), y0, y1, colour);
}
// A tall hall roof over walls w wide with its ridge along v, hipped `run` in
// at the ends asked for: eaves `over` out on a boxed soffit
function hallRoof(k, w, from, to, y, rise, colour, { front = 0, back = 0, over = .5 } = {}) {
  const { L, tri, quad } = k, h = w / 2, e = h + over, low = y - .05, a = from - (front ? over : 0), b = to + (back ? over : 0), top = y + rise;
  const p = L(0, top, from + front), q = L(0, top, to - back), A = L(-e, low, a), B = L(e, low, a), C = L(e, low, b), D = L(-e, low, b);
  quad(B, C, q, p, colour); quad(D, A, p, q, colour);
  if (front) tri(A, B, p, colour);
  if (back) tri(C, D, q, colour);
  const a2 = [-e, a], b2 = [e, a], c2 = [e, b], d2 = [-e, b], p2 = [0, from + front], q2 = [0, to - back];
  k.slope([b2, c2, q2, p2], b2, c2, p2, low, top); k.slope([d2, a2, p2, q2], d2, a2, p2, low, top);
  if (front) k.slope([a2, b2, p2], a2, b2, p2, low, top);
  if (back) k.slope([c2, d2, q2], c2, d2, q2, low, top);
  k.cap(k.rect(e * 2, b - a, 0, (a + b) / 2), low, SOFFIT, false);
}

function* corkscrew(k) {
  const { W, D, front: F, rect, ring, near, wall, block, sides, cap, taper, window, strip, L, tri, quad } = k, B = '#a76b5a', X = '#e6d8bb', R = '#6d5b51', half = [-1, 1];
  const t = 8.4, tv = F + t / 2, H = 25, shaft = (r = 0) => rect(t + r * 2, t + r * 2, 0, tv), wide = (a, b, w, u = 0) => rect(w, b - a, u, (a + b) / 2);
  // The hall: brick between giant pilasters under one great hipped roof, a
  // gabled bay standing out in the middle of each side, and an apse behind
  const hw = W - 1.8, n0 = F + t - .3, n1 = D / 2 - 3.5, m = (n0 + n1) / 2, len = n1 - n0, eaves = 11.6, rise = 8.4;
  block(wide(n0 - .25, n1 + .25, hw + .5), 0, 1.2, X); sides(wide(n0, n1, hw), 1.1, eaves, B);
  const hall = r => rect(hw + r * 2, len + r * 2, 0, m);
  sides(hall(.18), eaves - 1.3, eaves - .5, X); cap(hall(.18), eaves - 1.3, X, false);
  cap(hall(.5), eaves - .5, X, false); sides(hall(.5), eaves - .5, eaves, X);
  hallRoof(k, hw, n0, n1, eaves, rise, R, { front: 3.2, back: Math.min(6.2, len * .42), over: .62 });
  const cross = 6.6, bays = len > 19 ? 2 : 1, side = (len - cross) / 2, step = side / bays;
  for (const s of half) {
    const i = s > 0 ? 1 : 3, f = wall(hall(0), i), g = wall(rect(hw + 1.2, cross, 0, m), i), e = hw / 2 + .6;
    for (const way of half) for (let j = 0; j < bays; j++) {
      const o = way * (cross / 2 + (j + .5) * step);
      window(f, o, 3, Math.min(2, step - 1.8), 5.8, { kind: 'round', colour: X, glass: GLASS[(j + (way > 0 ? 1 : 0)) % 3], bars: 1 });
      strip(f, way * (cross / 2 + (j + 1) * step - .55), 1, 1.2, eaves - 1.3, .3, X);
      if (near) k.dormer('u', s, m + (s > 0 ? o : -o), eaves + 2.2, 1.5, 1, .8, (hw / 2 + .5) * (1 - 2.2 / rise) + .1, 2, X, R, { dark: LOUVER });
    }
    block(rect(1.6, cross + .5, s * (e - .55), m), 0, 1.2, X, { top: null }); cap(rect(1.6, cross + .5, s * (e - .55), m), 1.2, X);
    sides(rect(1.4, cross, s * (e - .7), m), 1.1, eaves, B);
    k.saddle('u', m, cross, s > 0 ? 2.5 : -e + .3, s > 0 ? e - .3 : -2.5, eaves, 4.4, R, { verge: 0, open: [s > 0, s < 0] });
    coped(k, 'u', m, cross, s > 0 ? e - .5 : -e, s > 0 ? e : -e + .5, eaves, 4.4, B, X, eaves - .5);
    for (const o of half) strip(g, o * (cross / 2 - .5), 1, 1.2, eaves - .5, .3, X);
    k.ledge(g, 0, eaves - .5, cross + .9, .5, .5, X);
    window(g, 0, 2.8, 2.5, 6.8, { kind: 'round', colour: X, glass: GLASS[0], bars: 2 });
    window(g, 0, eaves + .9, 1.4, 1.4, { kind: 'round', colour: X, margin: .26, sill: false });
    // (either side of the tower)
    const w = (hw - t) / 2, front = wall(wide(n0, n1, w, s * (t / 2 + w / 2)), 0);
    window(front, s * -.1, 3, 1.5, 5.4, { kind: 'round', colour: X, glass: GLASS[2], bars: 1 });
    strip(front, s * (w / 2 - .5), 1, 1.2, eaves - 1.3, .3, X);
    const back = wall(hall(0), 2);
    window(back, s * (hw / 2 - 2.3), 3, 1.4, 5.4, { kind: 'arc', colour: X, glass: GLASS[2], bars: 1 }); strip(back, s * (hw / 2 - .5), 1, 1.2, eaves - 1.3, .3, X);
    yield;
  }
  // The apse, five sides of a round end under half a cone
  const r = Math.min(4.6, hw * .28), at = (q, y, d = r) => L(Math.cos(q) * d, y, n1 + Math.sin(q) * d * .74), sweep = [0, 1, 2, 3, 4, 5].map(i => i / 5 * Math.PI);
  for (let i = 0; i < 5; i++) {
    const [a, b] = [sweep[i], sweep[i + 1]], P = (q, d) => k.P(Math.cos(q) * d, n1 + Math.sin(q) * d * .74), f = k.edge(P(a, r), P(b, r));
    quad(at(a, 0, r + .25), at(b, 0, r + .25), at(b, 1.2, r + .25), at(a, 1.2, r + .25), X); tri(at(a, 1.2, r + .25), at(b, 1.2, r + .25), L(0, 1.2, n1), X);
    quad(at(a, 1.1), at(b, 1.1), at(b, 8.2), at(a, 8.2), B);
    quad(at(a, 7.4, r + .4), at(b, 7.4, r + .4), at(b, 8.2, r + .4), at(a, 8.2, r + .4), X); tri(L(0, 7.4, n1), at(b, 7.4, r + .4), at(a, 7.4, r + .4), X);
    tri(at(a, 8.2, r + .55), at(b, 8.2, r + .55), L(0, 11.2, n1), R); tri(at(b, 8.2, r + .55), at(a, 8.2, r + .55), L(0, 8.2, n1), SOFFIT);
    if (i % 2 === 0) window(f, 0, 2.6, 1.1, 3.8, { kind: 'round', colour: X, glass: GLASS[1] });
  }
  yield;
  // The tower, brick between corner piers
  foot(k, t, tv, .55, 1.2, 1.5, X); sides(shaft(), 0, H, B); piers(k, t / 2, tv, 1.5, 1.2, H, X);
  for (const y of [8.6, 16.6]) k.course(shaft, y, X, .62, .8, .28);
  for (let i = 0; i < 4; i++) {
    const f = wall(shaft(), i);
    k.louvers(f, 0, 18.4, 2.5, 5, { kind: 'round', colour: X });
    if (i !== 2) window(f, 0, 10, 1.7, 5.2, { kind: 'round', colour: X, light: i ? 2 : 0, bars: 1 });
    if (i === 1 || i === 3) window(f, 0, 3, 1.5, 3.6, { kind: 'round', colour: X });
  }
  porch(k, F, { w: 5, deep: 1.7, spring: 3.9, rise: 1.45, top: 5.9, peak: 7.9, door: 2.4, kind: 'round', colour: X, reveal: '#cfbd97', roof: COPPER });
  if (near) for (const s of half) { k.column(s * 2.05, F - 2.05, .27, .8, 5.6, TRIM); }
  yield;
  // A balcony round an eight-sided lantern of tall windows, and the spire
  taper(shaft(.28), H - .9, shaft(1), H, X); block(shaft(1), H, H + .5, X, { top: LEAD });
  k.parapet(q => shaft(.85 + q), .28, H + .5, H + 1.5, X, TRIM);
  for (const a of half) for (const b of half) { const u = a * (t / 2 + .6), v = tv + b * (t / 2 + .6); block(rect(1, 1, u, v), H + .4, H + 2, X); k.point(rect(.8, .8, u, v), H + 2, u, v, H + 4.6, X); k.knob(u, v, H + 4.8, .34, GOLD, 6); }
  const o8 = q => ring(8, q, 0, tv), y1 = H + 7.6;
  if (near) block(o8(4.2), H + .4, H + 1.5, X);
  sides(o8(near ? 3.7 : 3.9), H + (near ? 1.5 : .5), y1, near ? B : X);
  for (let i = 0; i < 8; i++) {
    const a = (i + .5) / 8 * TAU, f = wall(o8(near ? 3.7 : 3.9), i);
    if (!near) { f.add(0, G + H + 4.4, .2, 1.4, 4.4, .09, i % 2 ? LAMP : '#6f6a5c', i % 2 ? 'lit' : 'glass'); continue; }
    sides(k.ring(4, .5, Math.cos(a) * 3.62, tv + Math.sin(a) * 3.62, a), H + 1.5, y1, X);
    window(f, 0, H + 2.2, 1.25, 4.4, { kind: 'round', colour: X, margin: .22, out: .2, light: 0, glass: '#6f6a5c', sill: false });
  }
  taper(o8(3.8), y1 - .5, o8(4.5), y1 + .2, X); block(o8(4.5), y1 + .2, y1 + .8, X, { top: LEAD });
  yield;
  if (!near) { sides(shaft(), H, H + .9, X); sides(o8(3.8), y1 - .1, y1 + 1, X); }  // (the bands between are too thin for the far city)
  yield* stair(k, tv, y1 + .8, 57.4);
  k.solidBody(shaft(.3), G + H); k.tier(shaft(1), H - .8, H + 1.7); k.tier(o8(4.3), H, y1 + .8); k.tier(o8(4.2), y1, 46); k.tier(o8(2.6), 45, 56); k.tier(o8(1.9), 55, 61);
  k.solidBody(hall(.2), G + eaves); k.solidBody(rect(hw + 1.2, cross, 0, m), G + eaves); k.pitched('u', m, cross, -hw / 2 - .6, hw / 2 + .6, eaves + .2, eaves + 4.7); k.solidBody([[-r, 0], [-r * .6, r * .7], [r * .6, r * .7], [r, 0]].map(([u, v]) => k.P(u, n1 + v)).reverse(), G + 9);
  return { height: 66, stone: '#a5705f', coping: X, roof: R };
}
// A dark cone with a gilded stair winding up round the outside of it to a
// great gold ball. The steps' slabs, parapets and undersides share their corners.
function* stair(k, tv, y0, y1) {
  const { L, quad, ring, taper, near } = k, cone = '#4f4a44', inner = '#b58933', n = near ? 12 : 8, turns = 4, count = n * turns, at = (r, a, y) => L(Math.cos(a) * r, y, tv + Math.sin(a) * r);
  const r = y => 3.35 + (.62 - 3.35) * (y - y0) / (y1 - y0), sides = [0, .34, .67, 1].map(q => y0 + (y1 - y0) * q);
  if (near) for (let i = 0; i < 3; i++) taper(ring(12, r(sides[i]), 0, tv), sides[i], ring(12, r(sides[i + 1]), 0, tv), sides[i + 1], cone);
  else taper(ring(8, r(y0), 0, tv), y0, ring(8, r(y1), 0, tv), y1 + .4, cone);
  const step = i => { const q = i / count, y = y0 + .35 + (y1 - y0 - 2.1) * q, a = -Math.PI / 2 - i / n * TAU; return { a, y, r: r(y) - .12, o: r(y) + 1.2 - .5 * q }; };
  for (let i = 0; i < count; i++) {
    if (i % n === 0) yield;
    const p = step(i), q = step(i + 1), wall = 1;
    quad(at(q.o, q.a, q.y - .45), at(p.o, p.a, p.y - .45), at(p.o, p.a, p.y + wall), at(q.o, q.a, q.y + wall), GOLD);
    if (!near) continue;
    quad(at(p.r, p.a, p.y - .45), at(p.o, p.a, p.y - .45), at(q.o, q.a, q.y - .45), at(q.r, q.a, q.y - .45), '#6a5436');
    quad(at(p.o - .12, p.a, p.y), at(q.o - .12, q.a, q.y), at(q.o - .12, q.a, q.y + wall), at(p.o - .12, p.a, p.y + wall), inner);
    quad(at(q.o, q.a, q.y + wall), at(p.o, p.a, p.y + wall), at(p.o - .12, p.a, p.y + wall), at(q.o - .12, q.a, q.y + wall), GOLD);
    quad(at(q.r, q.a, q.y), at(q.o - .12, q.a, q.y), at(p.o - .12, p.a, p.y), at(p.r, p.a, p.y), '#b9a88a');
  }
  // (the way onto it closed by a post, and its top step's end)
  for (const [i, way] of [[0, 1], [count, -1]]) { const p = step(i), e = [at(p.r, p.a, p.y - .45), at(p.o, p.a, p.y - .45), at(p.o, p.a, p.y + 1), at(p.r, p.a, p.y + 1)]; if (way < 0) e.reverse(); quad(...e, GOLD); }
  k.block(ring(8, 1, 0, tv), y1 - .5, y1 + .1, GOLD, { under: true });
  const q = k.P(0, tv);
  turned(k.bodies, q.x, q.y, near ? [[.75, G + y1 + .1], [1.5, G + y1 + .9], [1.8, G + y1 + 2], [1.5, G + y1 + 3.1], [.75, G + y1 + 3.8], [0, G + y1 + 4]] : [[1.55, G + y1], [1.9, G + y1 + 1.5], [1.9, G + y1 + 2.7], [0, G + y1 + 4.2]], near ? 10 : 6, GOLD);
  vane(k, 0, tv, y1 + 6.4, 1.2, false);
}

function* threeBells(k) {
  const { W, D, front: F, rect, ring, near, wall, block, sides, cap, taper, window, buttress, L, tri, quad } = k, S = '#d9bf8d', X = '#f0e7d2', R = TILE, half = [-1, 1];
  const t = 8.4, tv = F + t / 2, H = 27, shaft = (r = 0) => rect(t + r * 2, t + r * 2, 0, tv), wide = (a, b, w, u = 0) => rect(w, b - a, u, (a + b) / 2);
  // One great hall under a roof as tall again as its walls, its far end three-sided
  const hw = W - 2.2, h = hw / 2, n0 = F + t - .3, b1 = D / 2 - .9, b0 = b1 - 4.6, e = h * .5, eaves = 9.4, rise = 11.4, over = .55, top = eaves + rise;
  const plan = (g, y0 = n0) => [k.P(-h - g, y0), k.P(h + g, y0), k.P(h + g, b0 + g * .4), k.P(e + g * .55, b1 + g), k.P(-e - g * .55, b1 + g), k.P(-h - g, b0 + g * .4)];
  block(plan(.28, n0 - .2), 0, 1.1, X); sides(plan(0), 1, eaves, S);
  sides(plan(.24, n0 - .3), eaves - .7, eaves - .1, X); cap(plan(.24, n0 - .3), eaves - .7, X, false);
  const ends = plan(over, n0 + .1), low = eaves - .1, p = L(0, top, n0 + .1), q = L(0, top, b0 - 1.2), E = ends.map(({ x, y }) => [x, G + low, -y]);
  quad(E[1], E[2], q, p, R); quad(E[5], E[0], p, q, R); tri(E[2], E[3], q, R); tri(E[3], E[4], q, R); tri(E[4], E[5], q, R); cap(ends, low, SOFFIT, false);
  k.extrude('v', [[0, top + .55], [-h - .2, eaves + .55], [-h - .2, eaves - .7], [h + .2, eaves - .7], [h + .2, eaves + .55]], n0 - .12, n0 + .4, S, { side: i => i === 1 || i === 3 ? S : null });
  coped(k, 'v', 0, hw, n0 - .15, n0 + .42, eaves, rise, S, X, eaves - .1);
  const len = b0 - n0, bays = Math.max(2, Math.round(len / 4.4)), bay = len / bays, steps = near ? [[.95, 0], [.95, 4.6], [.6, 5.4], [.6, 7.4], [0, 8.5]] : [[.95, 0], [.6, 7.4], [0, 8.5]];
  for (const s of half) {
    const f = wall(wide(n0, b0, hw), s > 0 ? 1 : 3);
    for (let i = 0; i <= bays; i++) {
      const o = -len / 2 + i * bay; buttress(f, Math.max(-len / 2 + .45, Math.min(len / 2 - .45, o)), .9, steps, S, X);
      if (i < bays) window(f, o + bay / 2, 1.7, 1.8, 6.4, { kind: 'lancet', colour: X, glass: GLASS[(i + (s > 0 ? 1 : 0)) % 3], bars: 1 });
    }
    const c = k.edge(...(s > 0 ? [k.P(h, b0), k.P(e, b1)] : [k.P(-e, b1), k.P(-h, b0)]));
    window(c, 0, 1.7, 1.8, 6.4, { kind: 'lancet', colour: X, glass: GLASS[1], bars: 1 });
    const g = wall(wide(n0, b0, (hw - t) / 2, s * (t / 2 + (hw - t) / 4)), 0);
    window(g, 0, 2.2, 1.4, 5.8, { kind: 'lancet', colour: X, glass: GLASS[2], bars: 1 }); window(g, s * -.7, 10.2, .9, 2.4, { kind: 'lancet', colour: X, margin: .22 });
    if (near) for (const [y, list] of [[eaves + 2, Array.from({ length: bays }, (_, i) => i + .5)], [eaves + 5.6, Array.from({ length: bays - 1 }, (_, i) => i + 1)]]) for (const i of list) k.dormer('u', s, n0 + i * bay, y, 1.4, .9, .8, (h + over) * (1 - (y - eaves) / rise) + .1, 1.2, X, COPPER, { dark: LOUVER });
    yield;
  }
  const east = k.edge(k.P(e, b1), k.P(-e, b1));
  window(east, 0, 1.7, Math.min(3, e * 2 - 2.6), 6.8, { colour: X, glass: GLASS[0], bars: 2 });
  for (const o of half) buttress(east, o * (e - .45), .9, steps, S, X);
  // (a little copper bell-cote on the ridge)
  if (near) { const v = b0 - 2.6; block(ring(8, 1.05, 0, v), top - 1, top + .6, COPPER); sides(ring(8, .7, 0, v), top + .6, top + 2.6, X); cap(ring(8, 1.1, 0, v), top + 2.6, COPPER, false); taper(ring(8, 1.1, 0, v), top + 2.6, ring(8, .5, 0, v), top + 3.8, COPPER); k.point(ring(8, .5, 0, v), top + 3.8, 0, v, top + 7.6, COPPER); }
  else { const v = b0 - 2.6; sides(ring(6, .85, 0, v), top - 1, top + 2.6, X); k.point(ring(6, 1.15, 0, v), top + 2.6, 0, v, top + 7.6, COPPER); }
  yield;
  // The tower: a porch, a tall window, the clock, and the bells in an open arcade
  foot(k, t, tv, .5, 1.1, 1.4, X); sides(shaft(), 0, 20.6, S); piers(k, t / 2 - .08, tv, 1.2, 1.1, 20.2, X);
  for (const y of [9.2, 14.8]) k.course(shaft, y, X, .5, .6, .2);
  for (let i = 0; i < 4; i++) {
    const f = wall(shaft(), i);
    if (i !== 2) { k.dial(f, 0, 17.6, 3.5, X); for (const o of half) window(f, o * 1.15, 10.3, 1.15, 3.7, { kind: 'lancet', colour: X, light: i ? 2 : 0 }); }
    if (i === 1 || i === 3) window(f, 0, 2.6, 1.5, 4.6, { colour: X, bars: 1 });
    if (near) k.pierced(f, -t / 2, t / 2, 20.6, 26.2, [-2.35, 0, 2.35].map(o => ({ o, w: 1.65, spring: 24.2, rise: .85, kind: 'arc' })), { deep: .9, colour: X, reveal: X, inside: '#b7ab93' });
    else for (const o of [-1.18, 1.18]) k.strip(f, o, .75, 20.6, 25, -.1, X);
  }
  if (near) { const c = shaft(.55); cap(c, 20.2, X, false); sides(c, 20.2, 20.6, X); cap(c, 20.6, X); cap(shaft(-.8), 26, SOFFIT, false); block(rect(6.8, .5, 0, tv), 24.7, 25.2, OAK, { under: true }); }
  else { block(shaft(.4), 20, 20.6, X); sides(shaft(), 24.8, H + .8, X); piers(k, t / 2 - .28, tv, 1.1, 20.6, 24.8, X); }
  for (const [u, r, y] of [[-2.35, .82, 23.1], [0, 1, 22.7], [2.35, .82, 23.1]]) k.bell(u, tv, y, r);
  lamp(k, 0, tv, 25.95, 6.4);
  porch(k, F, { w: 5, deep: 1.7, spring: 3.9, rise: 1.9, top: 6, peak: 8.8, door: 2.4, colour: X, reveal: '#dcc9a0', roof: COPPER });
  yield;
  // Three tiers of copper, each on an open lantern
  taper(shaft(), H - .9, shaft(.7), H, X); block(shaft(.7), H, H + .6, X, { top: LEAD });
  const lowest = [[.6, 4.9], [1.6, 4.85], [3.8, 4.05], [5.4, 2.95], [6.6, 2.5]];
  const o8 = q => ring(8, q, 0, tv), dome = (list, colour = COPPER) => { for (let i = 0; i < list.length - 1; i++) taper(o8(list[i][1]), H + list[i][0], o8(list[i + 1][1]), H + list[i + 1][0], colour); };
  for (const a of half) for (const b of half) { const u = a * (t / 2 + .1), v = tv + b * (t / 2 + .1); block(rect(1.1, 1.1, u, v), H + .5, H + 1.7, X); k.point(rect(1.1, 1.1, u, v), H + 1.7, u, v, H + 3.9, COPPER); if (near) k.knob(u, v, H + 4, .26, GOLD, 6); }
  const lantern = (y, h, r, w) => { for (let i = 0; i < 8; i++) { const a = (i + .5) / 8 * TAU; sides(k.ring(4, w * .71, Math.cos(a) * r, tv + Math.sin(a) * r, a + Math.PI / 4), H + y, H + y + h, X); } }, slab = (r, y, h) => block(o8(r), H + y, H + y + h, X, { under: true });
  if (near) {
    dome(lowest); slab(3.1, 6.6, .6); lantern(7.2, 4.3, 2.4, .6); slab(3.2, 11.5, .6);
    dome([[12.1, 2.7], [13.2, 3.2], [14.8, 3], [16.4, 2.05], [17.4, 1.5]]); slab(1.95, 17.4, .5); lantern(17.9, 3.4, 1.35, .5); slab(1.95, 21.3, .5);
    dome([[21.8, 1.55], [22.8, 1.95], [24.4, 1.3], [26.4, .8], [35.6, .12]]);
  } else {
    // (the same shape in fewer, broader faces: what is thin the far city leaves out)
    const six = q => ring(6, q, 0, tv), stack = list => { for (let i = 0; i < list.length - 1; i++) taper(six(list[i][1]), H + list[i][0], six(list[i + 1][1]), H + list[i + 1][0], COPPER); };
    dome([[.6, 4.9], [2.8, 4.5], [7, 2.6]]); cap(o8(2.6), H + 7, X); lantern(7, 4.8, 2.35, .62);
    stack([[11.7, 2.9], [14, 3.25], [17.6, 1.6]]); cap(six(2.9), H + 11.7, X, false); lantern(17.6, 4, 1.3, .55);
    stack([[21.5, 1.6], [22.9, 2], [26, 1], [35.6, .12]]); cap(six(1.6), H + 21.5, X, false);
  }
  lamp(k, 0, tv, H + 11.5, 2.4);
  k.block(ring(8, .42, 0, tv), H + 33, H + 33.4, GOLD, { under: true }); k.knob(0, tv, H + 36.2, .55, GOLD); vane(k, 0, tv, H + 38.6, 1.05, false);
  k.solidBody(shaft(.3), G + H); k.tier(shaft(.7), H - .9, H + .6); k.tapered(lowest.map(([y, q]) => [o8(q), H + y]), H); k.tier(o8(3), H + 4, H + 17); k.tier(o8(1.7), H + 16, H + 27);
  // (the bays of the roof, and the three slopes over its far end)
  const g = over, corner = [[-h - g, n0], [h + g, n0], [h + g, b0 + g * .4], [e + g * .55, b1 + g], [-e - g * .55, b1 + g], [-h - g, b0 + g * .4]], peak = [0, b0 - 1.2];
  k.solidBody(plan(0), G + eaves);
  for (const [i, j] of [[1, 2], [5, 0]]) k.slope([corner[i], corner[j], i === 1 ? peak : [0, n0], i === 1 ? [0, n0] : peak], corner[i], corner[j], peak, low, top);
  for (const [i, j] of [[2, 3], [3, 4], [4, 5]]) k.slope([corner[i], corner[j], peak], corner[i], corner[j], peak, low, top);
  for (const s of half) for (let i = 0; i <= bays; i++) k.hold(s * (h + .4), Math.max(n0 + .45, Math.min(b0 - .45, n0 + i * bay)), .8, .9, G + 7.4);
  return { height: H + 39.4, stone: '#c2b597', coping: X, roof: R };
}

// ---- The churchyard

// The lot's outline in the building's own axes, its slight bends straightened
function outline({ place, site }) {
  const { centre, tx, ty, nx, ny } = site;
  // (`past`: the bends straightened between a corner and the next)
  const ring = place.polygon.map(p => ({ u: (p.x - centre.x) * tx + (p.y - centre.y) * ty, v: (p.x - centre.x) * nx + (p.y - centre.y) * ny, past: [] }));
  if (ring.reduce((sum, a, i) => { const b = ring[(i + 1) % ring.length]; return sum + a.u * b.v - a.v * b.u; }, 0) < 0) ring.reverse();
  for (let bent = true; bent && ring.length > 4;) {
    bent = false;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[(i + ring.length - 1) % ring.length], p = ring[i], b = ring[(i + 1) % ring.length], l = Math.hypot(b.u - a.u, b.v - a.v) || 1, past = [...a.past, p, ...p.past];
      // (hardly past the lot's own line, where it bends inward)
      if (past.every(q => { const out = ((q.v - a.v) * (b.u - a.u) - (q.u - a.u) * (b.v - a.v)) / l; return out < .03 && out > -.12; })) { a.past = past; ring.splice(i, 1); bent = true; break; }
    }
  }
  return ring;
}
// Where a line from (u, v) along (du, dv) leaves the lot, as a distance
function reach(ring, u, v, du, dv) {
  let best = Infinity;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length], eu = b.u - a.u, ev = b.v - a.v, den = du * ev - dv * eu;
    if (Math.abs(den) < 1e-9) return;
    const t = ((a.u - u) * ev - (a.v - v) * eu) / den, w = ((a.u - u) * dv - (a.v - v) * du) / den;
    if (t > 0 && w >= 0 && w <= 1) best = Math.min(best, t);
  });
  return best;
}
// The churchyard's ways in: the walk from the street, and paths out to its
// other sides, each { u, v, du, dv, length, gate } from the building to the
// lot's edge. (Asked for before the building is: see held.)
function yardWays({ W, D, front }, ring) {
  const ways = [{ u: 0, v: front, du: 0, dv: -1, length: reach(ring, 0, front, 0, -1), gate: 'front' }], v = front + 11;
  for (const s of [-1, 1]) { const length = reach(ring, s * (W / 2 + 1), v, s, 0); if (length > 9 && length < 200) ways.push({ u: s * (W / 2 + 1), v, du: s, dv: 0, length, gate: 'side' }); }
  const back = reach(ring, 0, D / 2 + 1, 0, 1);
  if (back > 9 && back < 200) ways.push({ u: 0, v: D / 2 + 1, du: 0, dv: 1, length: back, gate: 'back' });
  return ways;
}
const WAY = 2.6, AVENUE = 3.6;
// A low wall round the churchyard, piers at its gates and corners, a
// lychgate over the walk in, and paths between dark clipped trees
function* churchyard(k, { stone, coping, roof }) {
  const { place, site, c, L, quad, near, front, P } = k, ring = outline({ place, site }), ways = yardWays(k, ring), lot = place.polygon.map(p => ({ x: p.x - c.east, y: p.y - c.start }));
  for (const way of ways) if (way.gate !== 'front') {
    const { u, v, du, dv, length } = way, h = WAY / 2, a = [u - dv * h, v - du * h], b = [u + dv * h, v + du * h], e = length + 1;
    for (const piece of intersection(solids([[P(...a), P(...b), P(b[0] + du * e, b[1] + dv * e), P(a[0] + du * e, a[1] + dv * e)]]), solids([lot]))) c.polygon(piece.outer.map(p => [p.x, p.y]), G + .07, .06, PAVING);
    // (a pair of trees every few meters, as far as the wall)
    for (let d = 3.4; d < length - 3.2; d += 6.4) for (const s of [-1, 1]) { const p = k.at(u + du * d + dv * s * AVENUE, v + dv * d + du * s * AVENUE); c.tree(p.x, p.s, 4.6, 'conifer'); }
  }
  yield;
  if (!near) return;
  const n = ring.length, D0 = .46, D1 = .88, H = .95, turn = i => { const a = ring[(i + n - 1) % n], p = ring[i], b = ring[(i + 1) % n], l0 = Math.hypot(p.u - a.u, p.v - a.v) || 1, l1 = Math.hypot(b.u - p.u, b.v - p.v) || 1; return { x0: (p.u - a.u) / l0, y0: (p.v - a.v) / l0, x1: (b.u - p.u) / l1, y1: (b.v - p.v) / l1 }; };
  // (a corner's place `d` in from both its walls)
  const corner = (i, d) => { const { x0, y0, x1, y1 } = turn(i), q = 1 + x0 * x1 + y0 * y1, m = Math.max(.35, q); return { u: ring[i].u + d * (-y0 - y1) / m, v: ring[i].v + d * (x0 + x1) / m }; };
  const pier = (u, v, size = .74) => { k.block(k.rect(size, size, u, v), 0, 1.3, stone, { top: null }); const r = k.rect(size + .18, size + .18, u, v); k.cap(r, 1.3, coping, false); k.sides(r, 1.3, 1.44, coping); k.point(r, 1.44, u, v, 1.78, coping); k.solidBody(k.rect(size, size, u, v), G + 1.6); };
  const lych = ways[0].length > 9.5, gates = ways.map(way => ({ u: way.u + way.du * way.length, v: way.v + way.dv * way.length, half: way.gate !== 'front' ? 1.5 : lych ? 1.75 : k.court / 2 }));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, { x1: x, y1: y } = turn(i), a = ring[i], length = Math.hypot(ring[j].u - a.u, ring[j].v - a.v), spot = (t, d) => ({ u: a.u + x * t - y * d, v: a.v + y * t + x * d });
    const cuts = gates.map(g => ({ t: (g.u - a.u) * x + (g.v - a.v) * y, off: Math.abs((g.v - a.v) * x - (g.u - a.u) * y), half: g.half })).filter(g => g.off < 1 && g.t > -g.half && g.t < length + g.half).sort((p, q) => p.t - q.t);
    let from = 0;
    for (const cut of [...cuts, { t: Infinity, half: 0 }]) {
      const to = Math.min(length, cut.t - cut.half);
      if (to - from > .4) {
        const at = (t, d) => t <= 0 ? corner(i, d) : t >= length ? corner(j, d) : spot(t, d), wall = (y0, y1, d0, d1, colour, top) => {
          const p = at(from, d0), q = at(to, d0), r = at(to, d1), s = at(from, d1), F = (o, h) => L(o.u, h, o.v);
          quad(F(p, y0), F(q, y0), F(q, y1), F(p, y1), colour); quad(F(r, y0), F(s, y0), F(s, y1), F(r, y1), colour);
          if (top) quad(F(p, y1), F(q, y1), F(r, y1), F(s, y1), colour);
          return [p, q, r, s];
        };
        const foot = wall(0, H, D0, D1, stone, false); wall(H, H + .13, D0 - .07, D1 + .07, coping, true);
        k.solidBody(foot.map(o => P(o.u, o.v)), G + H + .1);
        for (const [t, end] of [[from, from > 0], [to, to < length]]) if (end) { const o = spot(t, (D0 + D1) / 2); pier(o.u, o.v); }
      }
      from = Math.max(from, cut.t + cut.half);
    }
    const { x0, y0 } = turn(i); if (x0 * x + y0 * y < .9 && !gates.some(g => Math.hypot(g.u - a.u, g.v - a.v) < g.half + 1.2)) { const o = corner(i, (D0 + D1) / 2); pier(o.u, o.v); }
    if (i % 6 === 5) yield;
  }
  // The lychgate, a tiled roof on oak posts over the way in
  if (lych) {
    const v = front - ways[0].length + 2.5, w = 1.5, d = 1.05, half = [-1, 1];
    for (const s of half) { k.block(k.rect(.5, d * 2 + .4, s * w, v), 0, .75, stone, { top: coping }); k.solidBody(k.rect(.5, d * 2 + .4, s * w, v), G + .75); for (const e of half) { k.sides(k.rect(.24, .24, s * w, v + e * d), .75, 2.6, OAK); k.solidBody(k.rect(.24, .24, s * w, v + e * d), G + 2.7); } k.block(k.rect(.24, d * 2 + .7, s * w, v), 2.45, 2.7, OAK, { under: true }); }
    for (const e of half) { k.block(k.rect(w * 2 + .24, .22, 0, v + e * d), 2.6, 2.84, OAK, { under: true }); k.extrude('v', [[0, 4.1], [-w - .1, 2.8], [w + .1, 2.8]], v + e * d - .06, v + e * d + .06, OAK, { side: () => null }); }
    k.saddle('v', 0, w * 2 + .2, v - d - .1, v + d + .1, 2.78, 1.42, roof, { over: .42, verge: .3, thick: .16, trim: OAK });
    k.pitched('v', 0, w * 2 + 1, v - d - .4, v + d + .4, 2.6, 4.36);
  }
}

const CHURCHES = [needle, corkscrew, threeBells];
const church = {
  court: () => 8.4,
  // (what the trees and benches keep off: the paths and the trees along them, and the name on the lawn)
  held(site) {
    const ring = outline(site), rects = yardWays(site, ring).filter(way => way.gate !== 'front').map(({ u, v, du, dv, length }) => ({ u: u + du * length / 2, v: v + dv * length / 2, w: du ? length : AVENUE * 2 + 1, d: dv ? length : AVENUE * 2 + 1 }));
    return [...rects, { u: 7.8, v: site.front - Math.max(2.2, site.setback * .5), w: 6, d: 5 }];
  },
  *build(kit) {
    const k = drawing(kit), made = yield* CHURCHES[kit.variant](k);
    kit.plinthSign(7.8, kit.front - Math.max(2.2, kit.setback * .5), 4.4);
    yield* churchyard(k, made);
    kit.record(made.height);
  },
};

// ---- The bell towers

// An open loggia of three arches before the hall at a tower's foot, its flat
// roof a terrace, in line with the houses either side. Returns the hall's
// height, how far the loggia stands out and the wall's color.
function* loggia(k, { colour, wall: brick, trim, kind = 'round', h = 6, crest = 'rail', shaft, tv }) {
  const { W, D, front: F, rect, near, wall, block, sides, cap } = k, ring = outline(k);
  const room = Math.min(...[-W / 2, 0, W / 2].map(u => reach(ring, u, F, 0, -1))), deep = Math.max(2, Math.min(3.4, room - 1.1)), out = F - deep, half = [-1, 1];
  const hall = rect(W, D), pier = .8, bay = (W - pier) / 3, w = bay - pier, spring = kind === 'round' ? 2.7 : 2.5, rise = kind === 'round' ? w / 2 : w * .72, open = [-1, 0, 1].map(i => ({ o: i * bay, w, spring, rise, kind }));
  // The hall: brick on a stone foot, windows to its yard
  block(rect(W + .3, D + .3), 0, .8, trim, { top: null }); cap(rect(W + .3, D + .3), .8, trim); sides(hall, .7, near ? h : h + .24, brick);
  const f = wall(rect(W, deep, 0, F - deep / 2), 0);
  if (near) {
    k.pierced(f, -W / 2, W / 2, 0, h - .2, open, { deep: .7, colour });
    for (const s of half) {
      const g = wall(rect(W, deep, 0, F - deep / 2), s > 0 ? 1 : 3), gap = Math.min(w, deep - 1.5);
      k.pierced(g, -deep / 2 + (s > 0 ? .7 : 0), deep / 2 - (s > 0 ? 0 : .7), 0, h - .2, [{ o: s * .35, w: gap, spring: spring + rise - gap / 2, rise: gap / 2, kind: 'arc' }], { deep: .5, colour });
    }
    cap(rect(W, deep, 0, F - deep / 2), h - 1.1, SOFFIT, false);
    // (a half column on each pier, up to the band under the terrace)
    for (let i = 0; i < 4; i++) k.column((i - 1.5) * bay, out - .16, .26, 0, h - 1.3, trim);
    const back = wall(hall, 0);
    for (const s of half) k.window(back, s * bay, .9, Math.min(2, w), 3, { kind: 'round', colour: trim, light: 0, bars: 1, out: .22 });
    for (const s of half) k.bench(s * bay, F - .75);
    const yard = wall(hall, 2);
    for (const o of [-W * .3, W * .3]) k.window(yard, o, 1.6, 1.6, 2.6, { kind: 'arc', colour: trim, bars: 1 });
    for (const i of [1, 3]) for (const o of [-D * .27, D * .27]) k.window(wall(hall, i), o, 1.6, 1.4, 2.6, { kind: 'arc', colour: trim, sill: false });
  } else {
    block(rect(W, deep, 0, F - deep / 2), 0, h - .2, colour, { top: null });
    for (const { o } of open) f.add(o, G + (spring + rise * .6) / 2, .1, w, spring + rise * .6, .1, '#4a5257', 'glass');
  }
  k.entrance(0, F, Math.min(2.6, w), 2.9); k.pool(0, F - 1.7, W - 1.6); k.pool(0, out - 1.5, W);
  yield;
  // The band that carries the name, its cornice, and the terrace
  const all = g => rect(W + g * 2, D + deep + g * 2, 0, -deep / 2), top = h + .34;
  if (near) cap(all(.4), h - .25, trim, false);
  sides(all(.4), h - .25, h + .1, trim); block(all(.55), h + .1, top, trim, { top: '#b9ab91', under: near });
  const edge = ([au, av], [bu, bv], y0, y1, colour, thick = .24) => { const along = au === bu; block(rect(along ? thick : Math.abs(bu - au) + thick, along ? Math.abs(bv - av) + thick : thick, (au + bu) / 2, (av + bv) / 2), y0, y1, colour, { under: y0 > top + .05 }); };

  const x = W / 2 + .1, v0 = out - .1, v1 = D / 2 + .1, corners = [[-x, v1], [-x, v0], [x, v0], [x, v1]];
  if (crest === 'rail' && near) {
    // a stone balustrade: posts, a rail and stout balusters between
    for (let i = 0; i < 3; i++) {
      const a = corners[i], b = corners[i + 1], length = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(length / (i === 1 ? bay : 4));
      edge(a, b, top + .68, top + .88, trim);
      for (let j = 0; j <= n; j++) { const q = j / n; block(rect(.44, .44, a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q), top - .02, top + 1, trim); }
      const m = Math.round(length / .62);
      for (let j = 0; j < m; j++) { const q = (j + .5) / m; k.sides(k.ring(4, .15, a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q), top, top + .7, trim); }
    }
  } else {
    for (let i = 0; i < 3; i++) edge(corners[i], corners[i + 1], top - .02, top + .9, colour, .4);
    if (crest === 'merlons' && near) for (let i = 0; i < 3; i++) { const a = corners[i], b = corners[i + 1], length = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.round(length / 1.9)); for (let j = 0; j <= n; j++) k.merlon(a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n, i !== 1, .95, 1.1, .4, top + .88, colour); }
  }
  if (near) {
    k.nameBoard(G + h - 1.28, G + h - .2, W * .5, out);
    // (bay trees in pots on the terrace, where there is room by the tower)
    for (const s of half) for (const v of [out + 1.1, D / 2 - 1.2]) if (W / 2 - 1.2 - shaft / 2 > .7 || v < tv - shaft / 2 - 1) { const q = k.P(s * (W / 2 - 1.1), v); turned(k.bodies, q.x, q.y, [[.3, G + top, '#a35f4a'], [.42, G + top + .6, '#4e7545'], [.62, G + top + 1.1], [.45, G + top + 1.8], [0, G + top + 2.5]], 7, '#4e7545'); }
  }
  k.solidBody(hall, G + top);
  for (let i = 0; i < 4; i++) k.solidBody(rect(pier, .9, (i - 1.5) * bay, out + .3), G + top);
  for (const s of half) k.solidBody(rect(.5, .7, s * (W / 2 - .25), F - .35), G + top);
  k.solidBody(rect(W, deep, 0, F - deep / 2), G + top, G + spring + rise * .5);

  return { top, out, deep };
}

function* campanileOne(k) {
  const { D, rect, near, wall, block, sides, cap, taper, strip } = k, B = '#b87a62', RIB = '#a86a54', X = '#ece2cc', half = [-1, 1];
  const t = 7.6, tv = D / 2 - t / 2 - .5, sq = (r = 0) => rect(t + r * 2, t + r * 2, 0, tv), base = yield* loggia(k, { colour: X, wall: B, trim: '#f2ead8', shaft: t, tv });
  // The shaft: brick, ribbed from its stone foot up to blind arches
  block(sq(.7), base.top - .1, base.top + 1.3, X, { top: null }); taper(sq(.7), base.top + 1.3, sq(.32), base.top + 1.9, X);
  const foot = base.top + 1.8, head = 43.4;
  sides(sq(), foot, head, B);
  for (let i = 0; i < 4; i++) {
    const f = wall(sq(), i), e = i % 2 ? 0 : .34;
    if (near) k.pierced(f, -t / 2 - e, t / 2 + e, foot, head, [-2.35, 0, 2.35].map(o => ({ o, w: 1.6, spring: head - 2, rise: .85, kind: 'arc' })), { out: .34, deep: .34, colour: RIB, reveal: '#8f5845', back: false, ends: !(i % 2) });
    else { for (const o of [-1.18, 1.18]) strip(f, o, .75, foot, head, .34, RIB); for (const s of half) strip(f, s * (t / 2 - .27), .85, foot, head, .34, RIB); }
    // (the windows of the ramp that winds up inside, a line of lights after dark)
    for (let j = 0; j < 5; j++) f.add(0, G + foot + 4 + j * 6.4 + i * 1.6, .1, .75, 1.7, .12, nightLit('#4d4a46', 2), 'glass');
  }
  yield;
  if (near) taper(sq(.34), head - .5, sq(1), head + .7, X);
  block(sq(1), head + (near ? .7 : 0), head + 1.5, X);
  // The belfry, open on every side round its great bell
  const y0 = head + 1.5, y1 = y0 + 6.2, bell = rect(t - .2, t - .2, 0, tv), n = [-2.2, 0, 2.2];
  if (near) { for (let i = 0; i < 4; i++) k.pierced(wall(bell, i), -t / 2 + .1, t / 2 - .1, y0, y1, n.map(o => ({ o, w: 1.55, spring: y1 - 1.75, rise: .8, kind: 'arc' })), { deep: .8, colour: X, inside: '#b7ab93' }); cap(bell, y1 - .2, SOFFIT, false); block(rect(5.8, .45, 0, tv), y1 - 1, y1 - .55, OAK, { under: true }); }
  else { piers(k, t / 2 - .38, tv, 1.5, y0, y1 - 1, X); for (let i = 0; i < 4; i++) for (const o of [-1.1, 1.1]) strip(wall(bell, i), o, .75, y0, y1 - 1, -.1, X); sides(bell, y1 - 1.1, y1, X); }
  k.bell(0, tv, y0 + 1.9, 1.35);
  lamp(k, 0, tv, y1 - .25, t - 2.1);
  if (near) taper(rect(t - .2, t - .2, 0, tv), y1 - .1, sq(.5), y1 + .5, X);
  block(sq(.6), y1 + (near ? .5 : 0), y1 + 1.1, X);
  yield;
  // The attic with a gilded sun on each face, and the green pyramid
  const a0 = y1 + 1.1, a1 = a0 + 4.8, attic = r => rect(t - .7 + r * 2, t - .7 + r * 2, 0, tv);
  sides(attic(0), a0, a1, B);
  for (let i = 0; i < 4; i++) {
    const f = wall(attic(0), i);
    k.plate(f, [[-2.2, a0 + .7], [2.2, a0 + .7], [2.2, a1 - .7], [-2.2, a1 - .7]], 0, .2, X, { edges: near ? X : null });
    if (near) k.sun(f, 0, (a0 + a1) / 2, 1.15, .32);
  }
  block(attic(.55), a1, a1 + .7, X, { under: near });
  taper(attic(.3), a1 + (near ? .7 : -.1), attic(-.35), a1 + 2.2, COPPER); k.point(attic(-.35), a1 + 2.2, 0, tv, 70.6, COPPER);
  k.knob(0, tv, 71, .75, GOLD); vane(k, 0, tv, 73.4, 1.05, false);
  k.solidBody(sq(.34), G + head); k.tier(sq(.9), head - .3, a0); k.tier(attic(.3), a0 - 1, a1 + .7); k.tapered([[attic(.3), a1 + .7], [attic(-.35), a1 + 2.2], [Array(4).fill(k.P(0, tv)), 70.6]], a1);
  return 74.5;
}

// The guilds' tower: a plain brick shaft that opens into a stone crown wider
// than itself, with swallow-tailed battlements, and a bell in an iron cage
const GUILDS = ['#a4483c', '#3f6286', '#c39a45', '#4f7a5c', '#6d4a63'];
function* guildTower(k) {
  const { D, rect, near, wall, block, sides, cap, taper } = k, B = '#b27660', X = '#e4dac4', S = '#d5c8ab', half = [-1, 1];
  const t = 6.9, tv = D / 2 - t / 2 - .7, sq = r => rect(r * 2, r * 2, 0, tv), base = yield* loggia(k, { colour: B, wall: B, trim: X, kind: 'pointed', crest: 'merlons', shaft: t, tv });
  block(sq(t / 2 + .7), base.top - .1, base.top + 2.2, S, { top: null }); taper(sq(t / 2 + .7), base.top + 2.2, sq(t / 2 + .05), base.top + 2.9, S);
  const foot = base.top + 2.8, neck = 46.5, r = y => t / 2 - .25 * (y - foot) / (neck - foot);
  taper(sq(t / 2), foot, sq(r(neck)), neck, B);
  // (the guilds' shields in a row over the terrace, and stone bands between the windows up the shaft)
  for (const y of [17.6, 27.4, 37.2]) k.course(q => sq(r(y) + q), y, S, .2, .5);
  for (let i = 0; i < 4; i++) for (const [j, y] of [12.2, 20.6, 30.4, 40.2].entries()) {
    const f = wall(sq(r(y)), i);
    if (j) k.window(f, 0, y, 1.3, 3.4, { kind: 'pointed', colour: S, margin: .28, bars: 1 });
    else for (let g = 0; g < 3; g++) shield(k, f, (g - 1) * 1.75, y, 1.3, GUILDS[(g + i * 2) % 5]);
  }
  yield;
  // The crown: corbels bearing out a gallery
  const c0 = neck, c1 = c0 + 3.6, wide = 5;
  taper(sq(r(neck)), c0, sq(3.7), c0 + 1.2, S);
  if (near) {
    sides(sq(3.7), c0 + 1.2, c1, '#a99a7e');
    for (let i = 0; i < 4; i++) { const f = wall(sq(3.7), i); for (let j = 0; j < 6; j++) { const o = (j - 2.5) * 1.42, a = o - .32, b = o + .32, on = k.on; k.quad(on(f, a, c0 + 1.1, .02), on(f, b, c0 + 1.1, .02), on(f, b, c1, wide - 3.7), on(f, a, c1, wide - 3.7), S); k.tri(on(f, a, c1, .0), on(f, a, c0 + 1.1, 0), on(f, a, c1, wide - 3.7), S); k.tri(on(f, b, c0 + 1.1, 0), on(f, b, c1, 0), on(f, b, c1, wide - 3.7), S); } }
  } else { taper(sq(3.7), c0 + 1.2, sq(wide), c1, S); sides(sq(3.6), c0, c1 + .8, S); }  // (the far city leaves out what faces down)
  block(sq(wide), c1, c1 + .5, X, { top: '#a99f8c', under: near });
  const y0 = c1 + .5, gallery = q => sq(wide + q);
  k.parapet(gallery, .42, y0, y0 + 1.2, S, X);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const o = (j - 1.5) * 2.62, side = i % 2 === 1, at = (i === 0 || i === 3 ? -1 : 1) * (wide - .2); if (side) k.merlon(at, tv + o, true, 1.35, 1.6, near ? .45 : .7, y0 + 1.3, S, near); else k.merlon(o, tv + at, false, 1.35, 1.6, near ? .45 : .7, y0 + 1.3, S, near); }
  yield;
  // The bell stage, an arch in each side, its own small battlements, and the cage
  const b1 = y0 + 8.6, stage = sq(2.7);
  if (near) { for (let i = 0; i < 4; i++) k.pierced(wall(stage, i), -2.7, 2.7, y0, b1, [{ o: 0, w: 2.7, spring: y0 + 5.2, rise: 1.7, kind: 'pointed' }], { deep: .85, colour: S, reveal: X, inside: '#a3967c' }); cap(stage, b1 - .3, SOFFIT, false); }
  else { sides(stage, y0, b1 + 1, S); for (let i = 0; i < 4; i++) wall(stage, i).add(0, G + y0 + 3.2, .1, 2.6, 6, .1, i % 2 ? LAMP : '#4a4640', i % 2 ? 'lit' : 'glass'); }
  if (near) { lamp(k, 0, tv, b1 - .35, 3.5); }
  taper(stage, b1 - .4, sq(3.5), b1 + .7, X); k.parapet(q => sq(3.5 + q), .35, b1 + .7, b1 + 1.6, S, X); if (near) cap(sq(3.2), b1 + .9, '#a99f8c');
  if (near) for (const a of half) for (const o of [-2.3, 0, 2.3]) { k.merlon(o, tv + a * 3.32, false, 1.1, 1.2, .35, b1 + 1.7, S); if (o) continue; k.merlon(a * 3.32, tv, true, 1.1, 1.2, .35, b1 + 1.7, S); }
  const top = b1 + .8, crown = 69.8, P = (u, v, y) => { const p = k.P(u, v); return [p.x, p.y, G + y]; };
  for (const a of half) for (const b of half) {
    const leg = near ? [[1.95, top], [1.95, top + 4.2], [1.35, top + 6], [.15, crown]] : [[1.95, top], [1.8, top + 4.6], [.15, crown]];
    for (let i = 0; i < leg.length - 1; i++) bar(k.bodies, P(a * leg[i][0], tv + b * leg[i][0], leg[i][1]), P(a * leg[i + 1][0], tv + b * leg[i + 1][0], leg[i + 1][1]), near ? .26 : .62, IRON);
  }
  if (near) for (const [q, y] of [[1.95, top + 2.2], [1.95, top + 4.2], [1.35, top + 6]]) for (const [u0, v0, u1, v1] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) bar(k.bodies, P(u0 * q, tv + v0 * q, y), P(u1 * q, tv + v1 * q, y), .16, IRON);
  k.bell(0, tv, top + 1.7, 1.3);
  k.knob(0, tv, crown + .3, .5, GOLD); vane(k, 0, tv, crown + 2.5, .95, false);
  k.solidBody(sq(t / 2), G + c1); k.tier(sq(wide), c1 - .6, y0 + 1.4); k.tier(sq(4), c0, c1); k.tier(stage, c1, b1); k.tier(sq(3.5), b1 - .4, b1 + 1.6); k.tier(sq(2.1), b1, top + 5);
  return crown + 3.6;
}
// A painted shield on a wall, its foot at y
function shield(k, f, o, y, w, colour, band = true) {
  const h = w * 1.25, line = q => [[o, y + (1 - q) * h * .5], [o + w * .36 * q, y + h * (.5 - .2 * q)], [o + w * .5 * q, y + h * (.5 + .1 * q)], [o + w * .5 * q, y + h * (.5 + .5 * q)], [o - w * .5 * q, y + h * (.5 + .5 * q)], [o - w * .5 * q, y + h * (.5 + .1 * q)], [o - w * .36 * q, y + h * (.5 - .2 * q)]];
  k.plate(f, line(1), 0, .16, TRIM, { edges: k.near ? TRIM : null });
  if (k.near) k.plate(f, line(.8), .1, .22, colour);
  if (k.near && band) { k.plate(f, [[o - w * .37, y + h * .56], [o + w * .37, y + h * .56], [o + w * .37, y + h * .72], [o - w * .37, y + h * .72]], .1, .26, GOLD); }
}

// The swallow tower: a banded shaft with a sky-blue clock, and two arcaded
// octagons one on the other under a tall tiled cone
function* swallowTower(k) {
  const { D, rect, ring, near, wall, block, sides, cap, taper } = k, B = '#c28d6c', X = '#efe6d2', half = [-1, 1];
  const t = 7.7, tv = D / 2 - t / 2 - .5, sq = (r = 0) => rect(t + r * 2, t + r * 2, 0, tv), base = yield* loggia(k, { colour: X, wall: B, trim: '#f4ecdb', shaft: t, tv });
  block(sq(.6), base.top - .1, base.top + 1.6, X, { top: null }); taper(sq(.6), base.top + 1.6, sq(.02), base.top + 2.1, X);
  const foot = base.top + 2, head = 38.4;
  sides(sq(), foot, head, B); piers(k, t / 2, tv, 1.15, foot, head, X);
  for (const y of [13, 21.4, 29.8]) k.course(sq, y, X, .5, .7, .28);
  for (let i = 0; i < 4; i++) {
    const f = wall(sq(), i);
    // (the clock looks over the roofs, on a blue field with gilded corners)
    k.plate(f, [[-2.75, 14.5], [2.75, 14.5], [2.75, 20.7], [-2.75, 20.7]], 0, .14, '#446a8f', { edges: near ? X : null });
    if (near) for (const a of half) for (const b of half) k.plate(f, [[-.32, 0], [0, -.32], [.32, 0], [0, .32]].map(([p, q]) => [a * 2.2 + p, 17.6 + b * 2.5 + q]), .14, .24, GOLD, { edges: null });
    k.dial(f, 0, 17.6, 4.3, GOLD, .26);
    k.window(f, 0, 9.2, 1.5, 3, { kind: 'arc', colour: X, bars: 1 });
    k.window(f, 0, 23.4, 2.3, 4.6, { kind: 'round', colour: X, bars: 1 });
    for (const o of half) k.window(f, o * 1.35, 31.8, 1.5, 4.8, { kind: 'arc', colour: X, light: i % 2 ? 2 : 0 });
    if (i % 2 === 0) yield;
  }
  if (near) taper(sq(.28), head - .6, sq(.95), head + .4, X);
  block(sq(.95), head + (near ? .4 : -.4), head + 1.2, X, { top: '#b9ab91' });
  const o8 = q => ring(8, q, 0, tv), y0 = head + 1.2;
  if (near) k.parapet(q => sq(.8 + q), .28, y0, y0 + .9, X, TRIM);
  for (const a of half) for (const b of half) k.pinnacle(a * (t / 2 + .3), tv + b * (t / 2 + .3), 1.15, y0 - .1, y0 + 2, y0 + 5, X, TILE, X);
  // Each octagon an open arcade round a brick core that glows after dark
  const arcade = (y, h, r, core, post) => {
    sides(o8(core), y, y + h, near ? '#8a5f4b' : '#7d5a49');
    for (let i = 0; i < 8; i++) {
      const f = wall(o8(core), i), mid = (i + .5) / 8 * TAU;
      if (i % 2) f.add(0, G + y + h * .48, .07, core * .5, h * .62, .08, LAMP, 'lit');
      if (near) k.pierced(wall(o8(r), i), -r * Math.sin(Math.PI / 8), r * Math.sin(Math.PI / 8), y, y + h, [{ o: 0, w: 2 * r * Math.sin(Math.PI / 8) - post, spring: y + h - 1.9 * r / 3.9, rise: r * Math.sin(Math.PI / 8) - post / 2, kind: 'arc' }], { deep: post * .8, colour: X, inside: '#b7ab93' });
      else sides(k.ring(4, post * .75, Math.cos(mid) * r * .94, tv + Math.sin(mid) * r * .94, mid), y, y + h + .9, X);
    }
    cap(o8(r), y + h - .1, SOFFIT, false); taper(o8(r), y + h - .35, o8(r + .7), y + h + .25, X); block(o8(r + .7), y + h + .25, y + h + .8, X, { under: false, top: '#b9ab91' });
  };
  arcade(y0, 7.4, 3.95, 2.6, .8);
  yield;
  arcade(y0 + 8.2, 5.8, 3, 1.8, .7);
  const c0 = y0 + 14.8;
  if (near) { taper(o8(3.55), c0 - .1, o8(2.7), c0 + 1.7, TILE); cap(o8(3.55), c0 - .1, SOFFIT, false); taper(o8(2.7), c0 + 1.7, o8(.14), c0 + 13.4, TILE); for (const axis of ['u', 'v']) for (const s of half) k.dormer(axis, s, axis === 'u' ? tv : 0, c0 + 2.4, .95, 1, .9, 2.5, 1.2, X, TILE, { shift: axis === 'v' ? tv : 0 }); }
  else k.point(o8(3.6), c0 - .3, 0, tv, c0 + 13.4, TILE);
  k.knob(0, tv, c0 + 13.7, .55, GOLD); swallow(k, 0, tv, c0 + 16);
  k.solidBody(sq(.3), G + head); k.tier(sq(.95), head - .6, y0 + 1); k.tier(o8(4.3), y0, y0 + 8.2); k.tier(o8(3.4), y0 + 8, c0); k.tier(o8(2.2), c0 - 1, c0 + 8);
  return c0 + 17.6;
}
// A gilded swallow for a vane, wings back and tail forked
function swallow(k, u, v, y) {
  const x = Math.cos(.6), z = Math.sin(.6), at = ([p, q]) => k.L(u + p * x, y + q, v + p * z);
  k.block(k.rect(.15, .15, u, v), y - 2.2, y + .1, GOLD, { top: null });
  for (const part of [[[1.25, .32], [.7, .5], [-.5, .3], [-.5, .06], [.6, .02]], [[-.05, .4], [.6, .46], [-.8, 1.8], [-.3, .95]], [[0, .06], [.55, .04], [-.95, -.95], [-.4, -.4]], [[-.4, .3], [-1.7, .62], [-.95, .2]], [[-.4, .06], [-.95, .2], [-1.75, -.12]]])
    for (let i = 1; i < part.length - 1; i++) { const p = [at(part[0]), at(part[i]), at(part[i + 1])]; k.tri(p[0], p[1], p[2], GOLD); k.tri(p[0], p[2], p[1], GOLD); }
}

const CAMPANILES = [campanileOne, guildTower, swallowTower];
const campanile = {
  court: W => W + 1,
  held: ({ W, front }) => [{ u: 0, v: front - 2.4, w: W + 1.4, d: 5 }],
  *build(kit) { const k = drawing(kit); kit.record(yield* CAMPANILES[kit.variant](k)); },
};

// ---- The gate of the old town wall

// The way through: 5.5 m wide and high clear of everything, room for a bus
const WAY_WIDE = 6.4, SPRING = 4.6, CROWN = 2.8, ARCH = { o: 0, w: WAY_WIDE, spring: SPRING, rise: CROWN, kind: 'gate' };
// Stones up a corner, long and short by turns: `shape` a tower's four-cornered ring
function quoins(k, r, y0, y1, colour, sides = [0, 1, 2, 3]) {
  if (!k.near) return;
  const n = Math.round((y1 - y0) / 1.15), h = (y1 - y0) / n;
  for (const i of sides) { const f = k.wall(r, i), e = f.span / 2; for (let j = 0; j < n; j++) for (const s of [-1, 1]) { const w = (j + i) % 2 ? 1.25 : .75, a = s > 0 ? e - w : -e, b = s > 0 ? e : -e + w; k.plate(f, [[a, y0 + j * h + .05], [b, y0 + j * h + .05], [b, y0 + (j + 1) * h - .05], [a, y0 + (j + 1) * h - .05]], 0, .05, colour, { edges: null }); } }
}
// The passage's own: the arch's stones front and back, the raised portcullis,
// a lantern in the crown, and the colliders of a gate `w` wide and `d` deep:
// a leg either side and what is over the arch, higher in the middle
function passage(k, w, d, top, colour) {
  const { rect, near, solidBody } = k, half = WAY_WIDE / 2;
  if (near) {
    for (const i of [0, 2]) {
      const f = k.wall(rect(w, d), i);
      k.surround(f, 0, 0, WAY_WIDE, SPRING + CROWN, 'gate', colour, { margin: .6, out: .34, sill: false, rise: CROWN });
      // (a lantern on a bracket either side)
      for (const s of [-1, 1]) {
        const o = s * (half + 1.15);
        f.add(o, G + 4.35, .5, .34, .56, .34, '#f2c67a', 'lit');
        k.ledge(f, o, 4.64, .52, .2, .76, IRON); k.strip(f, o, .12, 3.7, 4.64, .1, IRON); f.add(o, G + 4.03, .4, .4, .08, .6, IRON);
      }
    }
    for (let j = -4; j <= 4; j++) { const u = j * .58, crown = SPRING + CROWN * (1 - Math.abs(u) / half * .62); k.sides(rect(.13, .13, u, -d / 2 + 1), 5.95, crown + .3, IRON); k.point(rect(.13, .13, u, -d / 2 + 1), 5.95, u, -d / 2 + 1, 5.62, IRON); }
    for (const y of [6.2, 6.8]) k.block(rect(y > 6.5 ? 3.4 : 5, .11, 0, -d / 2 + 1), y, y + .13, IRON, { under: true });
    k.sides(rect(.07, .07), 6.75, 7.4, IRON); k.box(0, 6.32, 0, .6, .8, .6, '#f2c67a', 'lit'); k.block(rect(.84, .84), 6.72, 6.86, IRON, { under: true }); k.block(rect(.72, .72), 5.82, 5.92, IRON, { under: true });
    for (const [v, wide] of [[-d / 2 - 2, 11], [0, WAY_WIDE - .3], [d / 2 + 2, 11]]) k.pool(0, v, wide, .13);
  } else k.beacon(0, G + 6.2, -d / 2 + .2, .6, '#f2c67a');
  const leg = (w - WAY_WIDE) / 2;
  for (const s of [-1, 1]) { solidBody(rect(leg, d, s * (half + leg / 2)), G + top); solidBody(rect(half - 1.7, d, s * (half + 1.7) / 2), G + top, G + 5.6); }
  solidBody(rect(3.4, d), G + top, G + 6.6);
}
// The town wall either side of the gate from `start` out, as far as the lot
// lets it, a walk along its top behind the battlements, up a stair by the gate; its ends in ruins
const WALL = 6.3;
function* townWall(k, start, colour, coping) {
  const { rect, near, wall, block, sides, cap, taper, strip } = k, T = 2.3, half = [-1, 1];
  for (const s of half) {
    let length = 44;
    while (length > 7 && ![.25, .5, .75, 1].every(q => half.every(e => k.onLot(s * (start + (length + 1.4) * q), e * 3)))) length -= 1;
    if (length <= 7) continue;
    const ruin = Math.min(6.6, length * .5), long = length - ruin, u = q => s * (start + q), piece = (a, b, h, deep = T, v = 0) => rect(b - a, deep, s * (start + (a + b) / 2), v);
    const f = wall(piece(0, long, WALL), 0), g = wall(piece(0, long, WALL), 2);
    block(piece(-.4, long, WALL), 0, WALL, colour, { top: '#b9a985' });
    for (const [a, b, h] of [[long, long + ruin * .36, 5], [long + ruin * .36, long + ruin * .7, 3.3], [long + ruin * .7, length, 1.5]]) { block(piece(a, b, h, T - .06 * h), 0, h, colour, { top: '#b9a985' }); k.solidBody(piece(a, b, h), G + h); }
    k.solidBody(piece(0, long, WALL), G + WALL);
    // the battlements, along the side that faced the country
    const front = -T / 2 + .28;
    block(piece(0, long, 0, .56, front), WALL - .05, WALL + .95, colour, { top: coping }); k.solidBody(piece(0, long, 0, .56, front), G + WALL + 1.6);
    if (near) {
      for (let q = .9; q < long - .5; q += 2.5) block(rect(1.35, .56, u(q), front), WALL + .9, WALL + 1.8, colour, { top: coping });
      for (const w of [f, g]) { const a = -long / 2, b = long / 2; k.quad(k.on(w, a, 0, .5), k.on(w, b, 0, .5), k.on(w, b, 1.5, 0), k.on(w, a, 1.5, 0), colour); const e = [k.on(w, a, 0, 0), k.on(w, a, 0, .5), k.on(w, a, 1.5, 0)], c = [k.on(w, b, 0, .5), k.on(w, b, 0, 0), k.on(w, b, 1.5, 0)]; k.tri(...e, colour); k.tri(...c, colour); k.ledge(w, 0, WALL - .5, long, .3, .16, coping); }
      for (let q = 3.4; q < long - 1; q += 5) { const o = s * (q - long / 2); strip(f, o, .8, 2.5, 4.7, .06, coping, { caps: true }); strip(f, o, .28, 2.8, 4.4, .08, DARK); }
      const stands = new Set();
      for (let q = 6; q < long - 1; q += 6.5) { const o = s < 0 ? q : q + 8.5 < long - 1 ? q + 8.5 : long / 2; stands.add(o); k.buttress(g, -s * (o - long / 2), 1, [[.95, 0], [.95, 3.4], [.5, 4.4], [.5, 5], [0, 5.8]], colour); }
      // (none that would shut the stair's foot off)
      for (const o of stands) if (s < 0 || o > 9.9) { k.hold(u(o), T / 2 + .475, 1, .95, G + 3.9); k.hold(u(o), T / 2 + .25, 1, .5, G + 5.2); }
    }
    // A round bastion where the wall runs long enough
    if (long > 19) {
      const c = u(long * .62), v = -T / 2 - .4, r = 3, ten = q => k.ring(10, q, c, v);
      if (near) taper(ten(r + .5), 0, ten(r), 1.6, colour);
      sides(ten(r), near ? 1.6 : 0, 8.2, colour);
      if (near) { cap(ten(r + .3), 7.6, coping, false); sides(ten(r + .3), 7.6, 8.3, coping); k.parapet(q => ten(r + .3 + q), .5, 8.3, 9.2, colour, coping); cap(ten(r), 8.35, '#b9a985'); for (let i = 0; i < 10; i += 2) { const a = (i + .5) / 10 * TAU; k.sides(k.ring(4, .62, c + Math.cos(a) * (r - .02), v + Math.sin(a) * (r - .02), a), 9.3, 10.2, colour); k.cap(k.ring(4, .62, c + Math.cos(a) * (r - .02), v + Math.sin(a) * (r - .02), a), 10.2, coping); } for (const i of [6, 7, 8]) strip(wall(ten(r), i), 0, .24, 3.4, 5.2, .04, DARK); }
      else block(ten(r + .3), 7.6, 9.4, colour, { top: '#b9a985' });
      k.solidBody(ten(r), G + 9.2);
    }
    // The stair up to the walk, behind the wall by the gate
    if (near && s > 0 && long > 9) {
      const n = 15, run = .5, wide = 1.4, v = T / 2 + wide / 2 - .02, rise = WALL / n, first = 1.2;
      const profile = [[u(first), 0], [u(first + n * run), 0]];
      for (let i = 0; i < n; i++) profile.push([u(first + (n - i) * run), (i + 1) * rise], [u(first + (n - i - 1) * run), (i + 1) * rise]);
      k.extrude('v', profile, v - wide / 2, v + wide / 2, colour, { side: i => i < 1 ? null : i % 2 ? colour : coping });
      for (let i = 0; i < n; i++) k.hold(u(first + (n - i - .5) * run), v, run, wide, G + (i + 1) * rise);
    }
    yield;
  }
}
// An old cannon on its carriage, looking out over the street
function cannon(k, u, v) {
  if (!k.near || !k.onLot(u, v - 1.6) || !k.onLot(u, v + 1.4)) return;
  const { rect } = k, tube = [[.3, .9, .82], [.27, .1, .98], [.2, -1.5, 1.22], [.27, -1.62, 1.24]], L = (r, z, y, a) => k.L(u + Math.cos(a) * r, y + Math.sin(a) * r, v + z);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 8; j++) { const a = j / 8 * TAU, b = (j + 1) / 8 * TAU, [r0, z0, y0] = tube[i], [r1, z1, y1] = tube[i + 1]; k.quad(L(r0, z0, y0, b), L(r0, z0, y0, a), L(r1, z1, y1, a), L(r1, z1, y1, b), IRON); }
  for (const [n, way] of [[0, 1], [3, -1]]) for (let j = 1; j < 7; j++) { const [r, z, y] = tube[n], p = [L(r, z, y, 0), L(r, z, y, j / 8 * TAU), L(r, z, y, (j + 1) / 8 * TAU)]; if (way > 0) k.tri(p[0], p[2], p[1], IRON); else k.tri(p[0], p[1], p[2], '#1d2022'); }
  for (const s of [-1, 1]) {
    k.block(rect(.14, 2, u + s * .36, v + .5), .32, .86, OAK, { under: true });
    k.extrude('u', Array.from({ length: 10 }, (_, j) => [v - .05 + Math.cos(j / 10 * TAU) * .56, .6 + Math.sin(j / 10 * TAU) * .56]), u + s * .56 - .07, u + s * .56 + .07, OAK);
  }
  k.hold(u, v, 1.4, 2.6);
}

// The foot of a leg of the gate, flush in front where the guard's door is
function plinth(k, s, w, d, colour) {
  const leg = (w - WAY_WIDE) / 2 - .06, u = s * ((WAY_WIDE + w) / 4 + .03), front = s < 0 ? -.08 : .35, wide = k.rect(leg + .35, d + .35 + front, u + s * .175, (.35 - front) / 2);
  k.sides(wide, 0, 1.2, colour); k.taper(wide, 1.2, k.rect(leg - .02, d - .16, u - s * .01), 1.7, colour);
}

function* fourSpires(k) {
  const { rect, ring, near, wall, block, sides, cap, taper } = k, S = '#cbb78f', X = '#e9dfc6', half = [-1, 1], w = 12, d = 9.6, body = (r = 0) => rect(w + r * 2, d + r * 2);
  // The tower on its two legs, pierced by the arch
  const f = wall(body(), 0);
  k.pierced(f, -w / 2, w / 2, 0, 9, [ARCH], { deep: d, colour: S, reveal: '#b7a27a' });
  for (const i of [1, 3]) k.plate(wall(body(), i), [[-d / 2, 0], [d / 2, 0], [d / 2, 9], [-d / 2, 9]], 0, 0, S, { edges: null });
  sides(body(), 9, 24.8, S); quoins(k, body(), 1.8, 9, X); quoins(k, body(), 10, 17, X); quoins(k, body(), 18, 21, X);
  if (near) for (const s of half) plinth(k, s, w, d, X);
  for (const y of [9, 17]) k.course(body, y, X, .34, .6);
  yield;
  for (let i = 0; i < 4; i++) {
    const g = wall(body(), i), wide = i % 2 ? d : w;
    for (const s of half) { k.window(g, s * wide * .31, 11.4, 1.35, 3.5, { kind: 'pointed', colour: X, bars: 1, light: 2 }); k.window(g, s * wide * .17, 18.6, 1.1, 2.6, { kind: 'lancet', colour: X, light: s > 0 ? 0 : 2 }); }
    if (i % 2 === 0) arms(k, g, 0, 10.8, 2.6);
    else postern(k, g, X);
  }
  passage(k, w, d, 26.9, X); guardDoor(k, -(WAY_WIDE / 2 + (w - WAY_WIDE) / 4) , -d / 2);
  yield;
  // Out over the walls on corbels to a walk behind a parapet, a turret hung on each corner
  taper(body(), 23, body(.9), 24.6, X); k.parapet(r => body(.9 + r), .45, 24.6, 26.6, S, X); cap(body(.6), 25.2, LEAD);
  const R = SLATE, turret = (u, v) => {
    const o = r => ring(8, r, u, v);
    if (near) { taper(o(.25), 19.4, o(1.15), 21.2, X); taper(o(1.15), 21.2, o(1.35), 21.4, X); taper(o(1.35), 21.4, o(1.85), 23, X); }
    else taper(o(.4), 19.4, o(1.85), 23, X);
    sides(o(1.85), 23, 30.2, S); if (near) k.course(r => o(1.85 + r), 26.6, X, .18, .4);
    if (near) { for (let i = 0; i < 8; i += 2) k.strip(wall(o(1.85), i), 0, .4, 27.6, 29.4, .04, DARK); cap(o(2.2), 30, SOFFIT, false); taper(o(2.2), 30, o(1.55), 31.8, R); k.point(o(1.55), 31.8, u, v, 38.4, R); k.knob(u, v, 38.6, .3, GOLD, 6); k.sides(rect(.1, .1, u, v), 38.8, 40, GOLD); }
    else k.point(o(2.1), 30.1, u, v, 38.4, R);
    k.tier(o(1.8), 20.6, 31.5); k.tier(o(1), 31, 36);
  };
  for (const a of half) for (const b of half) { turret(a * (w / 2 + .45), b * (d / 2 + .45)); if (a > 0) yield; }
  // The roof, as steep as a wedge, gilded at both ends of its ridge
  const e = [-w / 2 + .2, w / 2 - .2, -d / 2 + .2, d / 2 - .2], y0 = 25.2, y1 = 41.4, q = 2.6, A = (u, v) => k.L(u, y0, v), p = k.L(-q, y1, 0), r = k.L(q, y1, 0);
  k.quad(A(e[0], e[2]), A(e[1], e[2]), r, p, R); k.quad(A(e[1], e[3]), A(e[0], e[3]), p, r, R); k.tri(A(e[1], e[2]), A(e[1], e[3]), r, R); k.tri(A(e[0], e[3]), A(e[0], e[2]), p, R);
  if (near) k.block(rect(q * 2, .3), y1 - .2, y1 + .15, LEAD);
  for (const s of half) { for (const o of near ? [-2.6, 2.6] : []) k.dormer('v', s, o, 28.8, 1.5, 1.5, 1.2, (d / 2 - .2) * (1 - 3.6 / 16.2) + .25, 1.5, X, R); k.dormer('v', s, 0, 33.4, 1.5, 1.4, 1.2, (d / 2 - .2) * (1 - 8.2 / 16.2) + .3, .6, X, R); k.knob(s * q, 0, y1 + .5, .5, GOLD, near ? 8 : 5); }
  vane(k, q, 0, y1 + 2.6, .9, false); if (near) k.sides(rect(.12, .12, -q, 0), y1 + .8, y1 + 2.8, GOLD);
  k.tier(body(.9), 23.6, 26.6); k.tier(rect(w - 2.4, d - 2.2), 26, 31); k.tier(rect(w - 4.6, d - 5), 30, 36); k.tier(rect(6.4, 2), 35, y1);
  yield* townWall(k, w / 2, S, X);
  return 44.6;
}
// The town's arms over an arch: a gilded key on a shield
function arms(k, f, o, y, w) {
  shield(k, f, o, y, w, '#a4483c', false);
  if (!k.near) return;
  const h = w * 1.25, at = (a, b) => [o + a * w, y + b * h], part = (a, b, c, d) => k.plate(f, [at(a, b), at(c, b), at(c, d), at(a, d)], .2, .32, GOLD);
  const eight = r => Array.from({ length: 8 }, (_, i) => { const a = (i + .5) / 8 * TAU; return [o + Math.cos(a) * w * r, y + h * .77 + Math.sin(a) * w * r]; });
  k.plate(f, eight(.17), .2, .32, GOLD); k.plate(f, eight(.075), .3, .34, '#a4483c', { edges: null });
  part(-.045, .2, .045, .66); part(.045, .22, .2, .3); part(.045, .37, .16, .45);
}
// A door out of a tower onto the walk along the wall
function postern(k, f, colour) {
  if (!k.near) return;
  k.surround(f, 0, WALL, 1, 2, 'lancet', colour, { margin: .22, out: .2, sill: false, rise: .7 });
  k.plate(f, k.opening(0, WALL, 1, 2, 'lancet', .7).reverse(), 0, .05, OAK, { edges: null });
}
// The guard's door in a leg of the gate, to the street
const guardDoor = (k, u, face) => k.entrance(u, face, 1.3, 2.6);

// Two fat round towers under tall cones, and a stepped gable between them
const drum = W => Math.max(3.1, Math.min(4.6, (W / 2 - 4.3) / 2));
function* twinDrums(k) {
  const { W, rect, ring, near, wall, block, sides, cap, taper, strip } = k, B = '#a4644f', X = '#e6dac0', S = '#7f4c3e', CONE = '#58636a', half = [-1, 1], R = drum(W), c = 3.5 + R, w = c * 2, d = Math.min(8, R * 2 - 1), body = rect(w, d);
  k.pierced(wall(body, 0), -c, c, 0, 9, [ARCH], { deep: d, colour: B, reveal: '#8a5343' });
  sides(body, 9, 18.6, B); cap(body, 18.6, LEAD);
  passage(k, w, d, 18.8, X); guardDoor(k, -4.75, -d / 2);
  for (const i of [0, 2]) {
    const f = wall(body, i);
    arms(k, f, 0, 8.3, 2);
    strip(f, 0, 8.8, 11.4, 11.8, .22, X, { caps: true });
    for (const o of near ? [-2.7, -.9, .9, 2.7] : [-1.8, 1.8]) k.window(f, o, 12.9, 1.05, 3.6, { kind: 'lancet', colour: X, margin: .26, light: o === -.9 ? 0 : 2 });
  }
  yield;
  // The stepped gables front and back, pierced and coped, and the roof between them
  const step = near ? 5 : 3, each = 8.2 / step;
  for (const s of half) {
    const v = s * (d / 2 - .45), f = wall(rect(8.4, d), s < 0 ? 0 : 2);
    for (let i = 0; i < step; i++) {
      const e = 4.2 - i * each * .52, y = 18 + i * each;
      block(rect(e * 2, .9, 0, v), y, y + each, B, { top: near ? null : X });
      if (near) block(rect(e * 2 + .3, 1.2, 0, v), y + each, y + each + .26, X, { under: true });
    }
    if (near) { for (const o of [-1.35, 1.35]) k.window(f, o, 19.4, 1, 2.6, { kind: 'lancet', colour: X, margin: .22 }); k.window(f, 0, 21.4, 1.05, 2.9, { kind: 'lancet', colour: X, margin: .22, light: 0 }); k.knob(0, v, 26.8, .4, GOLD); }
  }
  k.saddle('v', 0, 8, -d / 2 + .8, d / 2 - .8, 18.6, 5.6, SLATE, { over: 0, verge: 0 });
  if (near) {
    const o = r => ring(8, r);
    block(o(1.25), 22.6, 25.2, COPPER); for (let i = 0; i < 8; i++) { const a = (i + .5) / 8 * TAU; sides(ring(4, .24, Math.cos(a) * 1.02, Math.sin(a) * 1.02, a), 25.2, 27.8, X); }
    cap(o(1.6), 27.8, SOFFIT, false); taper(o(1.6), 27.8, o(.8), 29.4, COPPER); k.point(o(.8), 29.4, 0, 0, 35.8, COPPER); k.bell(0, 0, 25.7, .55);
  } else { sides(ring(6, 1.2), 22.6, 27.8, X); k.point(ring(6, 1.6), 27.8, 0, 0, 35.8, COPPER); }
  k.knob(0, 0, 36, .34, GOLD, 6); vane(k, 0, 0, 37.9, .8, false);
  yield;
  // The round towers
  const n = near ? 12 : 10;
  for (const s of half) {
    const u = s * c, o = r => ring(n, r, u, 0), foot = R + 1.3;
    if (near) { sides(o(R + .45), 0, 1.2, X); taper(o(R + .45), 1.2, o(R), 1.7, X); }
    sides(o(R), near ? 1.6 : 0, 18.5, B);
    k.course(r => o(R + r), 8.4, X, .32, .6); if (near) k.course(r => o(R + r), 10.9, X, .22, .4);
    for (let i = 0; i < n; i++) {
      const f = wall(o(R), i), a = (i + 1) / n * TAU;
      if (s * Math.cos(a) < -.75) continue;
      if (s * Math.cos(a) > .99) postern(k, f, X);
      if (!near) { if (i % 2) f.add(0, G + 13.6, .1, 1, 3.4, .1, '#435660', 'glass'); continue; }
      if (i % 3 === 2) k.window(f, 0, 12, .95, 3.4, { kind: 'lancet', colour: X, margin: .24, light: i % 2 ? 2 : 0 });
      else k.plate(f, k.opening(0, 12, 1.25, 3.7, 'lancet', 1.1).reverse(), 0, .06, S, { edges: null });
      if (i % 3 === 1 && Math.abs(Math.sin(a)) > .3) { strip(f, 0, .8, 3.4, 5.8, .06, X, { caps: true }); strip(f, 0, .28, 3.7, 5.5, .08, DARK); }
    }
    // (corbels out to the wall walk, and a cone with a swept foot over it)
    if (near) { taper(o(R), 16.8, o(R + .3), 17.3, X); taper(o(R + .3), 17.3, o(R + .75), 18.4, X); } else taper(o(R), 16.8, o(R + .75), 18.4, X);
    sides(o(R + .75), 18.4, 21.2, B);
    if (near) { for (let i = 0; i < n; i += 2) strip(wall(o(R + .75), i), 0, .8, 19.3, 20.3, .04, DARK); cap(o(foot), 21, SOFFIT, false); }
    taper(o(foot), 21, o(R + .1), 23.6, CONE); k.point(o(R + .1), 23.6, u, 0, 37.4, CONE);
    if (near) for (const e of half) k.dormer('v', e, u, 25.4, 1.4, 1.3, 1.1, (R + .1) * .845 + .2, 1.4, X, CONE);
    k.knob(u, 0, 37.7, .42, GOLD, near ? 8 : 5); sides(rect(.13, .13, u, 0), 37.2, 41.2, GOLD);
    if (near) { const a = k.L(u, 41.1, 0), b = k.L(u, 39.7, 0), e = k.L(u + 2, 40.4, .5); k.tri(a, b, e, '#b8453a'); k.tri(a, e, b, '#b8453a'); }
    k.solidBody(o(R + .1), G + 18); k.tier(o(R + .8), 17.6, 21); k.tapered([[o(foot), 21], [o(R + .1), 23.6], [o(0), 37.4]], 20.8);
    yield;
  }
  k.pitched('v', 0, 8, -d / 2, d / 2, 18.6, 24.2); k.tier(ring(8, 1.4), 20, 31);
  for (const s of half) for (const [e, y] of [[8, 21.4], [4.4, 24.8]]) k.tier(rect(e, .9, 0, s * (d / 2 - .45)), 18, y);
  yield* townWall(k, c + R - .3, B, X);
  return 41.2;
}

// A square tower with a great clock to both sides, under a flared red roof
// that ends in an open lantern
function* clockGate(k) {
  const { rect, near, wall, block, sides, cap, taper } = k, S = '#dac8a2', X = '#efe6d0', R = TILE, half = [-1, 1], w = 12, d = 9.6, body = (r = 0) => rect(w + r * 2, d + r * 2);
  k.pierced(wall(body(), 0), -w / 2, w / 2, 0, 9, [ARCH], { deep: d, colour: S, reveal: '#c4b18b' });
  for (const i of [1, 3]) k.plate(wall(body(), i), [[-d / 2, 0], [d / 2, 0], [d / 2, 9], [-d / 2, 9]], 0, 0, S, { edges: null });
  sides(body(), 9, 24.2, S); quoins(k, body(), 1.8, 9, X); quoins(k, body(), 9.8, 17.8, X); quoins(k, body(), 18.6, 23.2, X);
  if (near) for (const s of half) plinth(k, s, w, d, X);
  for (const y of [9, 17.8]) k.course(body, y, X, .34, .6);
  passage(k, w, d, 24.4, X); guardDoor(k, -(WAY_WIDE + w) / 4, -d / 2);
  yield;
  for (let i = 0; i < 4; i++) {
    const f = wall(body(), i), front = i % 2 === 0, square = (r, out, from, colour) => k.plate(f, [[-r, 13.55 - r], [r, 13.55 - r], [r, 13.55 + r], [-r, 13.55 + r]], from, out, colour, { edges: near && !from ? colour : null });
    if (front) {
      // the clock on its painted field, a gilded stud in each corner
      if (near) square(3.5, .16, 0, X);
      square(3.2, .24, near ? .1 : 0, '#8b4a40');
      if (near) for (const a of half) for (const b of half) k.plate(f, [[-.42, 0], [0, -.42], [.42, 0], [0, .42]].map(([p, q]) => [a * 2.6 + p, 13.55 + b * 2.6 + q]), .24, .32, GOLD, { edges: null });
      k.dial(f, 0, 13.55, 5.2, GOLD, .36);
      if (near) for (const s of half) k.window(f, s * 4.6, 11.6, .9, 3.2, { kind: 'arc', colour: X, margin: .2 });
    } else { for (const s of half) k.window(f, s * 2.1, 11.4, 1.3, 3.6, { kind: 'arc', colour: X, bars: 1 }); postern(k, f, X); }
    for (const o of front ? [-3.2, 0, 3.2] : [-2.1, 2.1]) k.window(f, o, 19.4, 1.45, 3, { kind: 'arc', colour: X, bars: 1, light: o > 0 ? 0 : 2 });
  }
  yield;
  // The roof flares out over the walls, on a boxed eave
  if (near) taper(body(), 23.4, body(.55), 24.1, X); else sides(body(.4), 23.4, 24.1, X);
  const eave = body(1.7), knee = body(-.5), neck = rect(4.7, 4.3);
  cap(eave, 24.1, '#c9b48f', false); if (near) sides(eave, 24.1, 24.35, X);
  taper(eave, near ? 24.35 : 24.1, knee, 27.2, R); taper(knee, 27.2, neck, 36, R); cap(neck, 36, R);
  for (const s of half) {
    k.dormer('v', s, 0, 28.2, 2.6, 2.1, 1.5, d / 2 - .4, 1.8, X, R);
    if (near) { for (const o of [-3, 3]) k.dormer('v', s, o, 28.2, 1.2, 1.1, .9, d / 2 - .6, 2.6, X, R); k.dormer('u', s, 0, 28.6, 1.5, 1.3, 1.1, w / 2 - .8, 2.6, X, R); }
  }
  // and an open lantern over it for the hour bell
  block(rect(5, 4.6), 35.8, 36.5, X, { under: near, top: LEAD });
  for (const a of half) for (const b of half) sides(rect(.62, .62, a * 1.74, b * 1.54), near ? 36.5 : 35.9, near ? 39 : 40.1, X);
  if (near) {
    for (let i = 0; i < 4; i++) { const e = i % 2 ? 1.85 : 2.05; k.pierced(wall(rect(4.1, 3.7), i), -e, e, 39, 41.2, [{ o: 0, w: e * 2 - 1.24, spring: 39.2, rise: 1.4, kind: 'arc' }], { deep: .6, colour: X }); }
    for (const s of half) { block(rect(2.9, .2, 0, s * 1.6), 36.5, 37.4, X); block(rect(.2, 2.5, s * 1.8, 0), 36.5, 37.4, X); }
    cap(rect(4, 3.6), 41, SOFFIT, false); cap(rect(5.4, 5), 41.2, SOFFIT, false); sides(rect(5.4, 5), 41.2, 41.45, X);
  } else sides(rect(4.1, 3.7), 40, 41.2, X);
  k.bell(0, 0, 38, .95); lamp(k, 0, 0, 41, 2.4);
  taper(rect(5.4, 5), near ? 41.45 : 41.2, rect(3, 2.8), 43, R); k.point(rect(3, 2.8), 43, 0, 0, 49.4, R);
  k.knob(0, 0, 49.7, .45, GOLD, near ? 8 : 5); vane(k, 0, 0, 51.9, .95, false);
  k.tapered([[eave, 24.35], [knee, 27.2], [neck, 36]], 24); k.tier(rect(5, 4.6), 33, 41.4); k.tapered([[rect(5.4, 5), 41.45], [rect(3, 2.8), 43], [Array(4).fill(k.P(0, 0)), 49.4]], 41);
  yield* townWall(k, w / 2, '#c9b78f', X);
  return 52.8;
}

const GATES = [fourSpires, twinDrums, clockGate];
const gate = {
  court: W => Math.max(14, W * .42),
  // (where its door is, from the building's middle: see the doorway test in city-polish.test.js)
  door: ({ W, variant }) => variant === 1 ? -Math.min(8, drum(W) * 2 - 1) / 2 : -4.8,
  // (the way through from street to street, the wall, and the name on its plinth)
  held({ place, site, front, setback, court }) {
    const ring = outline({ place, site }), back = reach(ring, 0, 0, 0, 1), fore = reach(ring, 0, 0, 0, -1), left = reach(ring, 0, 0, -1, 0), right = reach(ring, 0, 0, 1, 0);

    return [{ u: 0, v: (back - fore) / 2, w: 11, d: back + fore }, { u: (right - left) / 2, v: 0, w: Math.min(100, right + left), d: 9 }, { u: -(court / 2 + 3.2), v: front - Math.max(.6, setback * .4), w: 3.2, d: .8 }];
  },
  *build(kit) {
    const k = drawing(kit), { c, near, P } = k, lot = kit.place.polygon.map(p => ({ x: p.x - c.east, y: p.y - c.start })), ring = outline(kit), back = reach(ring, 0, 0, 0, 1) + 2, fore = reach(ring, 0, 0, 0, -1) + 2;
    const lay = (w, from, to, y, colour) => { for (const piece of intersection(solids([[P(-w / 2, from), P(w / 2, from), P(w / 2, to), P(-w / 2, to)]]), solids([lot]))) c.polygon(piece.outer.map(p => [p.x, p.y]), y, .05, colour); };
    // The road through, cobbled, from street to street, on paving as wide as the gate's forecourt
    for (const piece of intersection(solids([[P(-5.5, 0), P(5.5, 0), P(5.5, back), P(-5.5, back)]]), solids([lot]))) c.polygon(piece.outer.map(p => [p.x, p.y]), G + .07, .06, PAVING);
    lay(WAY_WIDE - .5, -fore, back, G + .105, '#a99e88');
    yield;
    // (an avenue up to it from the street behind)
    const deep = back - 2;
    for (let v = 13; v < deep - 4; v += 8.5) for (const s of [-1, 1]) if (near && k.onLot(s * 8.4, v) && k.onLot(s * 11, v)) { const p = k.at(s * 8.4, v); c.tree(p.x, p.s, 7.2); }
    const height = yield* GATES[kit.variant](k);
    for (const s of [-1, 1]) cannon(k, s * 10.2, -5.2);
    kit.plinthSign(-(kit.court / 2 + 3.2), kit.front - Math.max(.6, kit.setback * .4), 4.2);
    kit.record(height);
  },
};

export const TALL_OLD = { church, campanile, gate };
