import * as THREE from 'three';
import { PAVEMENT_LEVEL as G } from './city-route.js';
import { nightLit } from './city-glass.js';
import { signCore } from './city-signs.js';
import { bar } from './city-shapes.js';
import { rooftopSolid, tieredSolids } from './city-roof-forms.js';
import { clock } from './city-detail-assets.js';
import { Parts } from './city-assets.js';
import { randomAt } from './route.js';

// What power, gas and the harbor leave: a power station's chimneys, a
// gasholder, and the tower of a dock's old pump house. (See tall-landmarks.js
// for what a kind is.) All of it is faces in the cell's body mesh but the
// panes, which are drawn with every other window's.
const STONE = '#e3d7bd', TRIM = '#efe4c9', COPPER = '#62958b', SLATE = '#5f676e', DECK = '#8d8c80', IRON = '#3f4a4c', SOOT = '#2b2826', STEEL = '#737e7d';
const BRICK = '#b0705c', BRICK_DARK = '#965a4a', BRICK_PALE = '#c78f74', BUFF = '#cdb088', BUFF_DARK = '#b7966c';
const GLASS = '#4f7583', PANE = new THREE.PlaneGeometry(1, 1);
const TURN = Math.PI * 2;

// The pieces these are put together from, in the site's axes: u along the
// street, v into the lot, and heights over the pavement
function works(kit) {
  const { c, at, bodies } = kit, near = !c.distant;
  const spot = (u, v) => { const p = at(u, v); return { x: p.x, y: p.s }; };
  // Outlines, anticlockwise. A drum's first side faces the street.
  const rect = (u, v, w, d = w) => [spot(u - w / 2, v - d / 2), spot(u + w / 2, v - d / 2), spot(u + w / 2, v + d / 2), spot(u - w / 2, v + d / 2)];
  const disc = (u, v, r, sides) => Array.from({ length: sides }, (_, k) => { const a = -Math.PI / 2 + (k - .5) / sides * TURN; return spot(u + Math.cos(a) * r, v + Math.sin(a) * r); });
  // An outline by how far it stands out from the shape's own size, for `mass`
  const square = (u, v, w, d = w) => Object.assign(g => rect(u, v, w + 2 * g, d + 2 * g), { tip: spot(u, v) });
  const drum = (u, v, r, sides) => Object.assign(g => disc(u, v, r + g, sides), { tip: spot(u, v) });
  const tone = (paint, i) => Array.isArray(paint) ? paint[i % paint.length] : paint;
  // The sides from one ring up to another, a list of colors taken in turn
  const skin = (lower, y0, upper, y1, paint) => {
    for (let i = 0; i < lower.length; i++) {
      const j = (i + 1) % lower.length, a = lower[i], b = lower[j], p = upper[j], q = upper[i], colour = tone(paint, i);
      bodies.face(a.x, G + y0, -a.y, b.x, G + y0, -b.y, p.x, G + y1, -p.y, colour);
      bodies.face(a.x, G + y0, -a.y, p.x, G + y1, -p.y, q.x, G + y1, -q.y, colour);
    }
  };
  // A solid from its outline and a profile of [how far out, height, color]
  // from the ground up, each color that of the band above it: plinths,
  // courses, cornices and set-backs in one skin, with nothing hidden or
  // doubled. It comes to a point where a step has no size (null), and going
  // back down inside itself it is a chimney's mouth.
  const mass = (outline, profile, paint, cap = true) => {
    let ring = outline(profile[0][0]);
    for (let k = 0; k < profile.length - 1; k++) {
      const [, y0, own = paint] = profile[k], [g, y1] = profile[k + 1];
      if (g === null) {
        const t = outline.tip;
        ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]; bodies.face(a.x, G + y0, -a.y, b.x, G + y0, -b.y, t.x, G + y1, -t.y, tone(own, i)); });
        return;
      }
      const next = outline(g);
      skin(ring, y0, next, y1, own); ring = next;
    }
    const [, top, own] = profile.at(-1);
    if (cap) bodies.polygon(ring, G + top, own ?? tone(paint, 0));
  };
  // A wall from a to b with the outside on its right: o along it from its
  // middle, y up and `out` toward whoever looks at it
  const wall = (a, b) => {
    const span = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / span, uy = (b.y - a.y) / span, nx = uy, ny = -ux, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, yaw = Math.atan2(uy, ux);
    const place = (o, y, out) => [mx + ux * o + nx * out, G + y, -(my + uy * o + ny * out)];
    const point = (o, out) => ({ x: mx + ux * o + nx * out, y: my + uy * o + ny * out });
    // A flat piece, its corners [o, y, out] anticlockwise as it is looked at
    const face = (points, colour) => {
      const p = points.map(q => place(...q));
      for (let i = 1; i < p.length - 1; i++) bodies.face(...p[0], ...p[i], ...p[i + 1], colour);
    };
    const quad = (o0, y0, o1, y1, out, colour) => face([[o0, y0, out], [o1, y0, out], [o1, y1, out], [o0, y1, out]], colour);
    // A block standing out from the wall, open at its back (and at its foot
    // or its head if they are not to be seen); `slope`, how much lower the
    // front of its top is
    const block = (o0, y0, o1, y1, from, to, colour, { foot = true, head = true, slope = 0 } = {}) => {
      const low = y1 - slope;
      quad(o0, y0, o1, low, to, colour);
      face([[o0, y0, from], [o0, y0, to], [o0, low, to], [o0, y1, from]], colour); face([[o1, y0, to], [o1, y0, from], [o1, y1, from], [o1, low, to]], colour);
      if (head) face([[o0, low, to], [o1, low, to], [o1, y1, from], [o0, y1, from]], colour);
      if (foot) face([[o0, y0, from], [o1, y0, from], [o1, y0, to], [o0, y0, to]], colour);
    };
    const pane = (o, y, w, h, out, tint, lit = false) => {
      const p = place(o, y, out);
      if (near) c.box(p[0], p[1], -p[2], w, h, .1, tint, lit ? 'lit' : 'glass', yaw);
      else c.item(lit ? 'distant-lit' : 'distant-glass', PANE, c.materials[lit ? 'lit' : 'glass'], p, [w, h, 1], tint, yaw);
    };
    // Courses of brick or stone right across the wall: [y, color] from the
    // bottom up, each up to the next, the last only an end
    const courses = (list, from = -span / 2, to = span / 2) => { for (let k = 0; k < list.length - 1; k++) quad(from, list[k][0], to, list[k + 1][0], 0, list[k][1]); };
    // A row of tall openings let `deep` into the wall between y0 and y1:
    // `holes` are { o, w, rise }, side by side along it (`rise`: an arched
    // head's, half its width for a round one), under heads `trim` deep of
    // dressed stone or brick. They hold windows, or louvers, or (`blind`)
    // only the wall behind them. Far off, windows are panes on a plain wall
    // and the others a darker color in it.
    const openings = ({ from = -span / 2, to = span / 2, y0, y1, holes, paint, fill = 'glass', back = BRICK_DARK, deep = .5, trim = .3, dress = TRIM, jamb = null, light = 0, bars = [1, 3], barColour = '#d9d3c0', barWidth = .15, sill = TRIM }) => {
      const glass = nightLit(GLASS, light), top = y1 - trim;
      if (!near) {
        if (fill === 'glass') {
          quad(from, y0, to, y1, 0, paint);
          for (const h of holes) pane(h.o, (y0 + top) / 2 - (h.rise ?? 0) * .15, h.w, top - y0 - (h.rise ?? 0) * .3, .06, glass);
          return;
        }
        let done = from;
        for (const h of holes) { quad(done, y0, h.o - h.w / 2, y1, 0, paint); done = h.o + h.w / 2; quad(h.o - h.w / 2, y0, done, top - (h.rise ?? 0) * .3, 0, back); quad(h.o - h.w / 2, top - (h.rise ?? 0) * .3, done, y1, 0, paint); }
        quad(done, y0, to, y1, 0, paint);
        return;
      }
      // (the back of the openings, in one: also what shows through the hair's
      // breadth where a long edge meets two short ones)
      quad(from, y0, to, y1, -deep, back);
      let done = from;
      for (const h of holes) {
        const l = h.o - h.w / 2, r = h.o + h.w / 2, side = jamb ? trim : 0, L = l - side, R = r + side, rise = h.rise ?? 0, spring = top - rise, inside = jamb ?? paint;
        quad(done, y0, L, y1, 0, paint); done = R;
        if (jamb) { quad(L, y0, l, spring, 0, jamb); quad(r, y0, R, spring, 0, jamb); }
        face([[l, y0, 0], [l, y0, -deep], [l, spring, -deep], [l, spring, 0]], inside); face([[r, y0, -deep], [r, y0, 0], [r, spring, 0], [r, spring, -deep]], inside);
        if (rise) {
          const steps = h.w > 6 ? 8 : h.w > 2.2 ? 6 : 4;
          const arc = (k, grow) => { const a = Math.PI * (1 - k / steps); return [h.o + Math.cos(a) * (h.w / 2 + grow), spring + Math.sin(a) * (rise + grow)]; };
          for (let k = 0; k < steps; k++) {
            const [a0, b0] = arc(k, 0), [a1, b1] = arc(k + 1, 0), [p0, q0] = arc(k, side), [p1, q1] = arc(k + 1, side);
            if (side) face([[a0, b0, 0], [a1, b1, 0], [p1, q1, 0], [p0, q0, 0]], dress);
            if (y1 - Math.min(q0, q1) > .01) face([[p0, q0, 0], [p1, q1, 0], [p1, y1, 0], [p0, y1, 0]], paint);
            face([[a0, b0, 0], [a0, b0, -deep], [a1, b1, -deep], [a1, b1, 0]], inside);
          }
        } else {
          if (trim) quad(L, top, R, y1, 0, dress);
          face([[l, top, 0], [l, top, -deep], [r, top, -deep], [r, top, 0]], inside);
        }
        if (sill) { const b = y0 - .3; quad(L, b, R, y0, .16, sill); face([[L, y0, .16], [R, y0, .16], [R, y0, -deep], [L, y0, -deep]], sill); face([[L, b, 0], [R, b, 0], [R, b, .16], [L, b, .16]], sill); }
        else face([[l, y0, 0], [r, y0, 0], [r, y0, -deep], [l, y0, -deep]], inside);
        if (fill === 'louver') for (let y = y0 + .25; y < spring + rise * .4; y += .95) quad(l, y, r, y + .5, -.12, '#7d8886');
        if (fill !== 'glass') continue;
        pane(h.o, (y0 + top) / 2, h.w, top - y0, -deep + .06, glass);
        const flat = -deep + .15, [upright, level] = bars;
        for (let k = 1; k <= upright; k++) { const o = l + h.w * k / (upright + 1); quad(o - barWidth / 2, y0, o + barWidth / 2, top, flat, barColour); }
        for (let k = 1; k <= level; k++) { const y = y0 + (spring - y0) * k / (rise ? level : level + 1); quad(l, y - barWidth / 2, r, y + barWidth / 2, flat + .02, barColour); }
      }
      quad(done, y0, to, y1, 0, paint);
    };
    return { span, yaw, place, point, face, quad, block, pane, courses, openings };
  };
  // The four walls of a rectangle: front, right, back and left
  const walls = ring => ring.map((a, i) => wall(a, ring[(i + 1) % ring.length]));
  // `count` even places across a width
  const spread = (count, width) => Array.from({ length: count }, (_, k) => ((k + .5) / count - .5) * width);
  // A straight iron member between two points [u, y, v]
  const strut = (a, b, thick, colour) => { const p = spot(a[0], a[2]), q = spot(b[0], b[2]); bar(bodies, [p.x, p.y, G + a[1]], [q.x, q.y, G + b[1]], thick, colour); };
  // A turned shape lying on its side, its axis along u or v through
  // [u, y, v]: `profile` is [radius, how far along], round the section with
  // the outside on the left
  const lathe = ([u, y, v], axis, profile, sides, colour) => {
    const place = (r, o, k) => { const a = k / sides * TURN, x = Math.cos(a) * r, p = axis === 'u' ? spot(u + o, v + x) : spot(u + x, v + o); return [p.x, G + y + Math.sin(a) * r, -p.y]; };
    for (let j = 0; j < profile.length - 1; j++) for (let k = 0; k < sides; k++) {
      const [r0, o0] = profile[j], [r1, o1] = profile[j + 1], a = place(r0, o0, k), b = place(r0, o0, k + 1), p = place(r1, o1, k + 1), q = place(r1, o1, k), [m, n] = axis === 'u' ? [b, q] : [q, b];
      if (r0) bodies.face(...a, ...(axis === 'u' ? [...m, ...p] : [...p, ...n]), tone(colour, j));
      if (r1) bodies.face(...a, ...(axis === 'u' ? [...p, ...n] : [...m, ...p]), tone(colour, j));
    }
  };
  // An iron parapet round an outline: a broad rail on posts at its corners
  // and between them, seen from both sides, that keeps someone on foot in
  // (its solids as low as a deck's: see `rail` in tall-modern.js)
  const railing = (ring, y, { height = 1.05, rail = .32, colour = IRON, every = 3, post = .14 } = {}) => {
    if (!near) return;
    ring.forEach((a, i) => {
      const side = wall(a, ring[(i + 1) % ring.length]), h = side.span / 2, count = Math.max(1, Math.round(side.span / every));
      const both = (o0, y0, o1, y1) => { side.quad(o0, y0, o1, y1, 0, colour); side.face([[o1, y0, 0], [o0, y0, 0], [o0, y1, 0], [o1, y1, 0]], colour); };
      both(-h, y + height - rail, h, y + height);
      rooftopSolid(c, [side.point(-h, .08), side.point(h, .08), side.point(h, -.08), side.point(-h, -.08)], G + y + .65, G + y);
      for (let k = 0; k < count; k++) { const o = -h + side.span * k / count; both(o, y, o + post, y + height - rail); }
    });
  };
  // Rungs between two rails up a face of the wall `w`
  const ladder = (w, o, y0, y1, colour = IRON) => {
    if (!near) return;
    for (const side of [-1, 1]) w.block(o + side * .36 - .07, y0, o + side * .36 + .07, y1, 0, .22, colour, { foot: false, head: false });
    for (let y = y0 + .7; y < y1; y += 1.3) w.quad(o - .36, y - .07, o + .36, y + .07, .14, colour);
  };
  // The place's name on a board on the wall `out` before v, at (u, y)
  const board = (u, y, v, width) => {
    const { sign, facing, box } = kit;
    if (!near || !sign) return;
    const h = width / sign.aspect, p = at(u, v - .16), core = signCore(sign, width, h);
    c.signFace('sign-board', sign, p.x, G + y, p.s, facing, width, h, .06, .09);
    for (const side of [-1, 1]) box(u + side * core.width * .3, G + y + core.y, v - .05, .14, core.height * .8, .1, '#2f3538');
  };
  const solid = (ring, top, under) => kit.solidBody(ring, G + top, under);
  // The same under a pitched roof from its eaves up to a ridge between two
  // points, `run` across from it (see roofSurface in collision.js)
  const roofed = (ring, eaves, ridge, from, to, run, under) => {
    const end = p => ({ x: c.east + p.x, z: -(c.start + p.y) });
    for (const each of solid(ring, eaves, under)) { each.ridge = G + ridge; each.pitch = { from: end(from), to: end(to), run, eaves: G + eaves, gable: true }; }
  };
  // and under a dome or a spire, `outline` and `profile` as `mass` has them
  const domed = (outline, profile, under) => tieredSolids(c, profile.map(([g, y]) => [g === null ? Array(outline(0).length).fill(outline.tip) : outline(g), G + y]), under);
  return { near, bodies, spot, rect, disc, square, drum, skin, mass, wall, walls, spread, strut, lathe, railing, ladder, board, solid, roofed, domed };
}

// A pitched roof over a w by d rectangle, its ridge along the longer way, its
// eaves and verges `over` out and closed underneath, `end` the gables' color
function pitched(w, u, v, width, depth, y, rise, colour, end, over = .4, long = width >= depth) {
  const { bodies, spot } = w, L = (long ? width : depth) / 2, R = (long ? depth : width) / 2, drop = over * rise / R;
  const p = (a, b) => long ? spot(u + a, v + b) : spot(u - b, v + a);
  const quad = (points, tint, up = true) => { const q = points.map(([a, b, h]) => ({ ...p(a, b), h: G + h })); for (const [i, j, k] of [[0, 1, 2], [0, 2, 3]]) { const s = [q[i], q[j], q[k]]; if (!up) s.reverse(); bodies.face(...s.flatMap(m => [m.x, m.h, -m.y]), tint); } };
  const e = L + over, f = R + over, t = .22;
  quad([[-e, -f, y - drop + t], [e, -f, y - drop + t], [e, 0, y + rise + t], [-e, 0, y + rise + t]], colour);
  quad([[e, f, y - drop + t], [-e, f, y - drop + t], [-e, 0, y + rise + t], [e, 0, y + rise + t]], colour);
  if (w.near) {
    // (its edge, and what is seen of it from below)
    quad([[-e, -f, y - drop], [e, -f, y - drop], [e, -f, y - drop + t], [-e, -f, y - drop + t]], end); quad([[e, f, y - drop], [-e, f, y - drop], [-e, f, y - drop + t], [e, f, y - drop + t]], end);
    quad([[-e, -f, y - drop], [e, -f, y - drop], [e, -R, y], [-e, -R, y]], end, false); quad([[e, f, y - drop], [-e, f, y - drop], [-e, R, y], [e, R, y]], end, false);
    for (const s of [-1, 1]) for (const b of [-1, 1]) {
      const points = [[s * e, b * f, y - drop], [s * e, 0, y + rise], [s * e, 0, y + rise + t], [s * e, b * f, y - drop + t]];
      quad(points, end, s * b < 0 ? true : false);
      quad([[s * L, b * f, y - drop], [s * e, b * f, y - drop], [s * e, 0, y + rise], [s * L, 0, y + rise]], end, s * b > 0);
    }
  }
  for (const s of [-1, 1]) { const q = [[s * L, -R, y], [s * L, R, y], [s * L, 0, y + rise]].map(([a, b, h]) => ({ ...p(a, b), h: G + h })); if (s < 0) q.reverse(); bodies.face(...q.flatMap(m => [m.x, m.h, -m.y]), end); }
}

// A round louvered vent in a ring of stone, in the middle of a gable
function vent(side, y, r, ring = BUFF) {
  const n = 10, at = (k, radius, out) => { const a = (k + .5) / n * TURN; return [Math.cos(a) * radius, y + Math.sin(a) * radius, out]; };
  for (let k = 0; k < n; k++) {
    side.face([at(k, r, .14), at(k, r + .3, .14), at(k + 1, r + .3, .14), at(k + 1, r, .14)], ring);
    side.face([at(k, r + .3, .14), at(k, r + .3, 0), at(k + 1, r + .3, 0), at(k + 1, r + .3, .14)], ring);
  }
  side.face(Array.from({ length: n }, (_, k) => at(k, r, .05)), '#3a4448');
}

// A strip of glazing the length of a wall, lit after dark, between bars
function glazed(side, y0, y1, step, light = 0) {
  const w = side.span - .4, count = Math.max(1, Math.round(w / step));
  side.pane(0, (y0 + y1) / 2, w, y1 - y0, .06, nightLit(GLASS, light));
  for (let k = 1; k < count; k++) { const o = -w / 2 + w * k / count; side.quad(o - .1, y0, o + .1, y1, .15, TRIM); }
}

// --- Power station ---------------------------------------------------------
const FLUE = ['#e6dac2', '#d8cab0'];
// A round chimney at (u, v) from y0 to the top, its shaft tapering from r0 to
// r1: a collar at its foot, a band, a gallery under the lip with a rail round
// it, a ladder up to that and a sooty mouth
function chimney(w, kit, u, v, y0, top, r0, r1, { shaft = FLUE, band = BRICK_PALE, collar = STONE, lip = TRIM, sides = 10, foot = 1.3 } = {}) {
  const { near, drum, mass, disc, railing, ladder, wall, solid } = w, n = near ? sides : 8, outline = drum(u, v, 0, n), at = y => r0 + (r1 - r0) * (y - y0) / (top - y0);
  const b0 = top - 9, b1 = top - 6.4, g = top - 3.4;
  mass(outline, near ? [
    [r0 + .5, y0, collar], [r0 + .5, y0 + foot, collar], [at(y0 + foot + .4), y0 + foot + .4, shaft],
    [at(b0), b0, band], [at(b1), b1, shaft],
    [at(g), g, lip], [r1 + .95, g + .6, lip], [r1 + .95, g + .85, lip], [r1, g + .85, shaft],
    [r1, top - 1, lip], [r1 + .35, top - .7, lip], [r1 + .35, top, lip], [r1 - .45, top, SOOT], [r1 - .45, top - 1.2, SOOT],
  ] : [
    [r0, y0, shaft], [at(b0), b0, band], [at(b1), b1, shaft], [r1, g, lip], [r1 + .9, g + .7, lip], [r1, g + .7, shaft], [r1 + .2, top, SOOT],
  ], shaft);
  if (near) {
    railing(disc(u, v, r1 + .85, 8), g + .85, { every: 9 });
    // (up the back, in lengths that follow the taper)
    const back = Math.floor(sides / 2), from = y0 + foot + .4;
    for (const k of [0, 1, 2]) { const low = from + (g - from) * k / 3, ring = disc(u, v, at(low), sides); ladder(wall(ring[back], ring[(back + 1) % sides]), 0, low, low + (g - from) / 3); }
  }
  solid(disc(u, v, r0, 8), top);
  kit.beacon(u, G + top + .3, v, .5);
}

// A stepped block with a pale flue on the tower at each of its corners
function* fourFlues(kit, w) {
  const { W, D, box, entrance, bodies } = kit, { near, rect, square, mass, walls, spread, solid } = w;
  const T = Math.min(8.4, W * .2), hw = W / 2 - .4, hd = D / 2 - .4, cu = hw - T / 2, cv = hd - T / 2, inset = 1.3;
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const u = a * cu, v = b * cv, o = square(u, v, T), ring = rect(u, v, T), outer = [b < 0 ? 0 : 2, a > 0 ? 1 : 3];
    // (three slots up each of its two outer faces)
    if (near) mass(o, [[.35, 0, STONE], [.35, 1.5, STONE], [0, 1.7]], STONE, false);
    walls(ring).forEach((side, i) => {
      if (!near) { side.quad(-T / 2, 0, T / 2, 24, 0, BRICK); if (!outer.includes(i)) return; }
      else if (!outer.includes(i)) { side.quad(-T / 2, 1.7, T / 2, 20, 0, BRICK); return; }
      else side.courses([[1.7, BRICK], [2.5, BRICK_DARK], [2.9, BRICK], [3.8]]);
      const slots = spread(3, T - 1.7);
      if (near) side.openings({ y0: 3.8, y1: 17.8, paint: BRICK, deep: .45, trim: 0, bars: [0, 5], light: 2, sill: STONE, holes: slots.map(at => ({ o: at, w: .95 })) });
      else for (const at of slots) side.pane(at, 10.8, .95, 14, .06, nightLit(GLASS, 2));
      if (near) side.courses([[17.8, TRIM], [18.2, BRICK], [18.9, BRICK_DARK], [19.3, BRICK], [20]]);
    });
    if (near) mass(o, [[0, 20, TRIM], [.18, 20, TRIM], [.18, 20.6, TRIM], [0, 20.6, BRICK], [0, 23.4, TRIM], [.3, 24, TRIM], [.3, 24.5, TRIM], [-.75, 24.9, BRICK], [-.75, 27.6, TRIM], [-.45, 27.6, TRIM], [-.45, 28.2, TRIM]], TRIM, '#cfc3a8');
    else mass(o, [[0, 24, TRIM], [-.75, 24.9, BRICK], [-.75, 27.6, TRIM], [-.6, 28.2, TRIM]], TRIM, '#cfc3a8');
    chimney(w, kit, u, v, 28.2, 60, T * .305, T * .235);
    solid(ring, 24.5); solid(rect(u, v, T - 1), 28.2);
    yield;
  }
  // The turbine hall between the towers
  const S = 2 * (cu - T / 2), across = 2 * (cv - T / 2), bays = Math.max(3, Math.floor(S / 9) * 2 + 1), H = 15.4;
  const hall = rect(0, 0, 2 * (hw - inset), 2 * (hd - inset));
  walls(hall).forEach((side, i) => {
    const long = i % 2 === 0, room = long ? S : across, count = long ? bays : Math.max(2, Math.round(across / 4.8)), half = room / 2, middle = (count - 1) / 2;
    if (near) { side.block(-half, 0, half, 1.5, 0, .3, STONE, { foot: false }); side.courses([[1.5, BRICK], [2.5, BRICK_DARK], [2.9, BRICK], [3.5]], -half, half); }
    side.openings({ from: -half, to: half, y0: near ? 3.5 : 0, y1: near ? 12.6 : H, paint: BRICK, deep: .6, trim: near ? .4 : 0, jamb: BRICK_PALE, bars: [2, 4], light: i === 0 ? 0 : 2,
      holes: near ? spread(count, room).filter((_, k) => i !== 0 || k !== middle).map(o => ({ o, w: Math.min(3.1, room / count - 1.7) })) : [] });
    if (!near) for (const [k, o] of spread(count, room).entries()) if (i !== 0 || k !== middle) side.pane(o, 7.8, Math.min(3.1, room / count - 1.7), 8.7, .06, nightLit(GLASS, i === 0 ? 0 : 2));
    if (near) { side.courses([[12.6, BRICK], [13.3, BRICK_DARK], [13.7, BRICK], [14.1, BRICK_DARK], [14.5, BRICK], [H]], -half, half); side.block(-half, H, half, H + .5, 0, .3, TRIM); side.block(-half, H + .5, half, H + 1.2, -.3, 0, BRICK, { foot: false, head: false }); side.face([[half, H + .2, -.3], [-half, H + .2, -.3], [-half, H + 1.2, -.3], [half, H + 1.2, -.3]], BRICK_DARK); side.block(-half, H + 1.2, half, H + 1.45, -.4, .1, TRIM); }
    else side.quad(-half, H, half, H + 1.45, 0, TRIM);
  });
  bodies.polygon(hall, G + H + .2, DECK);
  solid(hall, H + .2);
  yield;
  // and the boiler house standing up out of it
  const bw = 2 * hw - 10, bd = 2 * hd - 6, y2 = H + .2, top2 = 22.4;
  walls(rect(0, 0, bw, bd)).forEach(side => {
    const count = Math.max(3, Math.round(side.span / 6.4)), holes = spread(count, side.span - .6).map(o => ({ o, w: 3.6 }));
    if (near) side.quad(-side.span / 2, y2, side.span / 2, y2 + 1.7, 0, BRICK);
    side.openings({ y0: near ? y2 + 1.7 : y2, y1: near ? y2 + 5.4 : top2, paint: BRICK, deep: .4, trim: near ? .35 : 1.5, bars: [3, 1], light: 2, holes });
    if (near) side.courses([[y2 + 5.4, BRICK], [y2 + 6, BRICK_DARK], [y2 + 6.4, BRICK], [top2]]);
  });
  mass(square(0, 0, bw, bd), near ? [[0, top2, TRIM], [.25, top2, TRIM], [.25, top2 + .5, TRIM], [0, top2 + .5, BRICK], [0, top2 + 1.2, TRIM], [-.35, top2 + 1.2, BRICK_DARK], [-.35, top2 + .5, DECK]] : [[0, top2, TRIM], [0, top2 + 1.2, TRIM], [-.35, top2 + 1.2, BRICK_DARK], [-.35, top2 + .5, DECK]], TRIM, DECK);
  solid(rect(0, 0, bw, bd), top2 + .5);
  yield;
  // A glazed lantern along its roof under a low copper pitch, and vents either side
  const y3 = top2 + .5, lw = bw * .74, ld = Math.min(9, bd * .4);
  mass(square(0, 0, lw, ld), near ? [[.15, y3, TRIM], [.15, y3 + .6, TRIM], [0, y3 + .6, BRICK_DARK], [0, y3 + 2.3]] : [[0, y3, GLASS], [0, y3 + 2.3]], TRIM, false);
  if (near) walls(rect(0, 0, lw, ld)).forEach(side => glazed(side, y3 + .7, y3 + 2.2, 2.6));
  pitched(w, 0, 0, lw, ld, y3 + 2.3, 1.9, COPPER, BRICK_DARK, .5);
  if (near) for (const side of [-1, 1]) for (const u of spread(3, bw * .8)) { const v = side * (ld / 2 + (bd - ld) / 4); box(u, G + y3 + .6, v, 1.5, 1.2, 1.5, '#c9bfa9'); box(u, G + y3 + 1.35, v, 2, .3, 2, SLATE); }
  solid(rect(0, 0, lw, ld), y3 + 2.4); w.roofed(rect(0, 0, lw + 1, ld + 1), y3 + 2.5, y3 + 4.4, w.spot(-lw / 2, 0), w.spot(lw / 2, 0), ld / 2, G + y3 + 2);
  yield;
  // The way in: a stone portal under the sign of what is made here, its doors
  // under a copper canopy and the name over them
  const front = -hd + inset, pw = Math.min(7.2, S / bays + 1.4), face = front - 1;
  mass(square(0, front - .4, pw, 1.2), near ? [[.15, 0, STONE], [.15, .6, STONE], [0, .6, STONE], [0, 8.4, TRIM], [.25, 8.4, TRIM], [.25, 8.9, TRIM]] : [[0, 0, STONE], [0, 8.9, TRIM]], STONE);
  mass(square(0, front - .35, pw - 2.2, .9), near ? [[0, 8.9, STONE], [0, 12.4, TRIM], [.12, 12.4, TRIM], [.12, 12.8, TRIM]] : [[0, 8.9, STONE], [0, 12.8, TRIM]], STONE);
  if (near) {
    box(0, G + 4.35, face - 1.3, pw - .6, .3, 2.6, COPPER); box(0, G + 4.62, face - 1.25, pw - 1, .24, 2.4, '#4d7a72');
    for (const side of [-1, 1]) box(side * (pw / 2 - .75), G + 2.2, face - .1, .7, 3.6, .2, TRIM);
    bolt(w, 0, 10.6, front - .8, 1.45);
  }
  entrance(0, face, 3.4, 3.5);
  w.board(0, 6.5, face, Math.min(pw - .8, 6.4));
  solid(rect(0, front - .4, pw, 1.2), 8.9); solid(rect(0, front - .35, pw - 2.2, .9), 12.8);
  return 60;
}

// A long hall with a high nave, a great square chimney standing in the middle of its front
function* turbineHall(kit, w) {
  const { W, D, box, entrance, bodies } = kit, { near, rect, square, mass, wall, walls, spread, solid, roofed, spot, drum } = w;
  const hw = W / 2 - .4, hd = D / 2 - .4, T = Math.min(10.4, W * .28), f = -hd + 1.6, aisle = Math.min(5.5, D * .18), n0 = f + aisle, n1 = hd - aisle, nave = n1 - n0, nv = (n0 + n1) / 2, eaves = 16.4, rise = Math.min(5.4, nave * .3), A = 10.2, lean = A + 2;
  const red = BRICK, arched = (width, room, count) => spread(count, room).map(o => ({ o, w: width, rise: width / 2 }));
  // The aisles along the front and the back, under lean-to roofs
  for (const end of [-1, 1]) {
    const v = end < 0 ? f : hd, inner = end < 0 ? n0 : n1, pieces = end < 0 ? [[-hw, -T / 2 + .4], [T / 2 - .4, hw]] : [[-hw, hw]];
    for (const [u0, u1] of pieces) {
      const side = end < 0 ? wall(spot(u0, v), spot(u1, v)) : wall(spot(u1, v), spot(u0, v)), count = Math.max(2, Math.round(side.span / 4.3)), width = Math.min(2.5, side.span / count - 1.3), h = side.span / 2;
      if (near) { side.block(-h, 0, h, 1.4, 0, .3, STONE, { foot: false }); side.courses([[1.4, BUFF], [2.4]]); }
      side.openings({ y0: near ? 2.4 : 0, y1: near ? 8.9 : A, paint: BUFF, back: BUFF_DARK, trim: near ? .45 : 1.3, dress: red, jamb: BUFF_DARK, bars: [1, 3], light: end < 0 ? 0 : 2, holes: arched(width, side.span, count) });
      if (near) { side.courses([[8.9, red], [9.3, BUFF], [A]]); side.block(-h, A - .5, h, A, 0, .28, TRIM, { head: false }); }
    }
    // (its slope from an eave to the nave's wall, and the ends of it)
    const e = v + end * .5, y0 = A, y1 = lean;
    bodies.slope(spot(-hw, e), G + y0, spot(hw, e), G + y0, spot(hw, inner), G + y1, SLATE); bodies.slope(spot(-hw, e), G + y0, spot(hw, inner), G + y1, spot(-hw, inner), G + y1, SLATE);
    if (near) {
      const eave = end < 0 ? wall(spot(-hw, e), spot(hw, e)) : wall(spot(hw, e), spot(-hw, e));
      eave.block(-hw, y0 - .25, hw, y0, -.5, 0, TRIM, { head: false });
      const up = y0 + (y1 - y0) * .5 / Math.abs(inner - e);
      eave.face([[-hw, y0, -.5], [-hw, y0, 0], [-hw, up, -.5]], TRIM); eave.face([[hw, y0, 0], [hw, y0, -.5], [hw, up, -.5]], TRIM);
    }
    roofed(rect(0, (v + inner) / 2, 2 * hw, Math.abs(inner - v)), y0, y1, spot(-hw, inner), spot(hw, inner), Math.abs(inner - e));
    yield;
  }
  // The nave: a clerestory of lunettes, and at each end an arch as big as the gable takes
  for (const end of [-1, 1]) {
    const v = end < 0 ? n0 : n1, side = end < 0 ? wall(spot(-hw, v), spot(hw, v)) : wall(spot(hw, v), spot(-hw, v)), count = Math.round(2 * hw / 4.8), h = side.span / 2;
    if (near) side.quad(-h, lean - 1, h, 13, 0, BUFF);
    side.openings({ y0: near ? 13 : lean - 1, y1: near ? 15.6 : eaves, paint: BUFF, back: BUFF_DARK, deep: .35, trim: near ? .35 : 1.1, dress: red, jamb: BUFF_DARK, bars: [1, 0], light: 2, holes: spread(count, side.span).filter(o => end > 0 || Math.abs(o) > T / 2 + .6).map(o => ({ o, w: 3, rise: 1.5 })) });
    if (near) side.courses([[15.6, red], [16, BUFF], [eaves]]);
    const gable = end < 0 ? wall(spot(-hw, n1), spot(-hw, n0)) : wall(spot(hw, n0), spot(hw, n1)), g = gable.span / 2, big = Math.min(9, nave * .55);
    if (near) { gable.block(-g, 0, g, 1.4, 0, .3, STONE, { foot: false }); gable.courses([[1.4, BUFF], [3]]); }
    gable.openings({ y0: near ? 3 : 0, y1: near ? 15.4 : eaves, paint: BUFF, back: BUFF_DARK, deep: .6, trim: near ? .6 : 1.4, dress: red, jamb: BUFF_DARK, bars: [3, 4], light: 0, barWidth: .2, holes: [{ o: 0, w: big, rise: big / 2 }] });
    if (near) {
      gable.courses([[15.4, red], [15.8, BUFF], [eaves]]);
      for (const k of [-1, 1]) gable.block(k * (g - .75) - .6, 0, k * (g - .75) + .6, 15.4, 0, .4, BUFF, { foot: false, slope: .5 });
      vent(gable, eaves + rise * .36, 1, red);
    }
    // (and the aisles' own ends either side of it)
    for (const [a, b] of [[f, n0], [n1, hd]]) {
      const small = end < 0 ? wall(spot(-hw, b), spot(-hw, a)) : wall(spot(hw, a), spot(hw, b)), h = small.span / 2, up = (a === f) === (end < 0) ? 1 : -1;
      if (near) { small.block(-h, 0, h, 1.4, 0, .3, STONE, { foot: false }); small.courses([[1.4, BUFF], [2.4]]); }
      small.openings({ y0: near ? 2.4 : 0, y1: near ? 8.9 : A, paint: BUFF, back: BUFF_DARK, trim: near ? .45 : 1.3, dress: red, jamb: BUFF_DARK, bars: [1, 3], light: 2, holes: [{ o: 0, w: 2.2, rise: 1.1 }] });
      if (near) small.courses([[8.9, red], [9.3, BUFF], [A]]);
      small.face(up < 0 ? [[-h, A, 0], [h, A, 0], [h, lean, 0]] : [[-h, A, 0], [h, A, 0], [-h, lean, 0]], BUFF);
    }
    yield;
  }
  pitched(w, 0, nv, 2 * hw, nave, eaves, rise, SLATE, BUFF, .5);
  roofed(rect(0, nv, 2 * hw, nave), eaves, eaves + rise, spot(-hw, nv), spot(hw, nv), nave / 2);
  // (a glazed monitor along the ridge)
  const ridge = eaves + rise, mw = hw * 1.5;
  mass(square(0, nv, mw, 3.4), near ? [[0, ridge - 1.4, BUFF_DARK], [0, ridge + 1.6]] : [[0, ridge - 1.2, GLASS], [0, ridge + 1.6]], TRIM, false);
  if (near) walls(rect(0, nv, mw, 3.4)).forEach((side, i) => { if (i % 2 === 0) glazed(side, ridge + .1, ridge + 1.3, 2.7); });
  pitched(w, 0, nv, mw, 3.4, ridge + 1.6, .9, COPPER, BUFF_DARK, .4);
  roofed(rect(0, nv, mw, 3.4), ridge + 1.8, ridge + 2.7, spot(-mw / 2, nv), spot(mw / 2, nv), 1.7);
  yield;
  // The chimney: a base with the way in under a tall arch, a shaft of blind
  // arches and a louvered head under a stepped stone cap, two steel flues out of its top
  const tv = -hd + T / 2, S = T - 1, y1 = 19, y2 = 46, y3 = 57, o = square(0, tv, T), base = walls(rect(0, tv, T));
  if (near) mass(o, [[.35, 0, STONE], [.35, 1.4, STONE], [0, 1.6]], STONE, false);
  base.forEach((side, i) => {
    if (i || !near) { side.quad(-T / 2, near ? 1.6 : 0, T / 2, y1, 0, BUFF); if (!i) side.pane(0, 9.6, 5, 9, .06, nightLit(GLASS, 0)); return; }
    side.courses([[1.6, BUFF], [6.9, red], [7.3]]);
    side.openings({ y0: 7.3, y1: 16.6, paint: BUFF, back: BUFF_DARK, deep: .7, trim: .6, dress: red, jamb: BUFF_DARK, bars: [2, 4], light: 0, barWidth: .18, holes: [{ o: 0, w: 5.2, rise: 2.6 }] });
    side.courses([[16.6, red], [17, BUFF], [17.6, red], [18, BUFF], [y1]]);
  });
  mass(o, near ? [[0, y1, TRIM], [.3, y1 + .3, TRIM], [.3, y1 + .8, TRIM], [-.5, y1 + 1.4]] : [[0, y1, TRIM], [-.5, y1 + 1.2]], TRIM, false);
  solid(rect(0, tv, T), y1 + .8);
  walls(rect(0, tv, S)).forEach(side => {
    const at = spread(3, S - .9), width = (S - .9) / 3 - .8, from = y1 + (near ? 1.4 : 1.2);
    if (near) side.quad(-S / 2, from, S / 2, 22, 0, BUFF);
    side.openings({ y0: near ? 22 : from, y1: y2 - 2, paint: BUFF, fill: 'blind', back: BUFF_DARK, deep: .45, trim: .3, dress: null, sill: near ? TRIM : null, holes: at.map(o => ({ o, w: width, rise: width / 2 })) });
    side.courses(near ? [[y2 - 2, red], [y2 - 1.5, BUFF], [y2 - 1, red], [y2 - .5, BUFF], [y2]] : [[y2 - 2, red], [y2]]);
  });
  yield;
  const top = square(0, tv, S);
  mass(top, near ? [[0, y2, TRIM], [.45, y2 + .5, TRIM], [.45, y2 + 1, TRIM], [.1, y2 + 1, TRIM]] : [[0, y2, TRIM], [.4, y2 + 1, TRIM], [.1, y2 + 1]], TRIM, false);
  walls(rect(0, tv, S + .2)).forEach(side => {
    side.quad(-S / 2 - .1, y2 + 1, S / 2 + .1, y2 + 2, 0, red);
    side.openings({ y0: y2 + 2, y1: y3 - 1.4, paint: red, fill: 'louver', back: '#3a4448', deep: .5, trim: near ? .4 : 0, dress: TRIM, sill: STONE, holes: [-1, 1].map(k => ({ o: k * S * .22, w: S * .25 })) });
    side.quad(-S / 2 - .1, y3 - 1.4, S / 2 + .1, y3 - .6, 0, red);
  });
  mass(square(0, tv, S + .2), near ? [[0, y3 - .6, TRIM], [.4, y3 - .1, TRIM], [.4, y3 + .6, TRIM], [-.5, y3 + .6, STONE], [-.5, y3 + 1.8, TRIM], [-1.3, y3 + 1.8, STONE], [-1.3, y3 + 2.8, TRIM], [-2, y3 + 2.8, SOOT], [-2, y3 + 1.6, SOOT]] : [[0, y3 - .6, TRIM], [.4, y3 + .6, TRIM], [-.5, y3 + .6, STONE], [-.5, y3 + 1.8, STONE], [-1.3, y3 + 2.8, TRIM], [-1.9, y3 + 2.8, SOOT]], TRIM);
  for (const k of [-1, 1]) {
    const r = S * .15, sides = near ? 10 : 6, ring = drum(k * S * .185, tv, r, sides);
    mass(ring, near ? [[0, y3 + 1.6, STEEL], [0, y3 + 6, TRIM], [.18, y3 + 6, TRIM], [.18, y3 + 6.6, TRIM], [-.3, y3 + 6.6, SOOT], [-.3, y3 + 5.6, SOOT]] : [[0, y3 + 2.6, STEEL], [0, y3 + 6.6, SOOT]], STEEL, SOOT);
  }
  solid(rect(0, tv, S + .2), y3 + 2.8); solid(rect(0, tv, S * .67, S * .3), y3 + 6.6);
  kit.beacon(S * .185, G + y3 + 6.9, tv, .5);
  // (its doors in a stone porch under a copper canopy, the name over that)
  const pw = T - 3, face = -hd - .6;
  mass(square(0, -hd - .05, pw, 1.1), near ? [[.15, 0, STONE], [.15, .6, STONE], [0, .6, STONE], [0, 4.7, TRIM]] : [[0, 0, STONE], [0, 4.7, TRIM]], STONE);
  if (near) {
    box(0, G + 4.35, face - 1.1, pw - .4, .3, 2.2, COPPER); box(0, G + 4.62, face - 1.05, pw - .8, .24, 2, '#4d7a72');
    for (const side of [-1, 1]) box(side * (pw / 2 - .75), G + 2.2, face - .1, .7, 3.6, .2, TRIM);
  }
  entrance(0, face, 3.4, 3.5);
  w.board(0, 5.8, -hd, Math.min(T - 2.4, 6.8));
  solid(rect(0, -hd - .05, pw, 1.1), 4.7);
  return y3 + 6.6;
}

// Three gabled boiler houses side by side behind a low engine hall, each with
// its brick stack at the back, the row stepping down along the street
function* boilerHouses(kit, w) {
  const { W, D, entrance, box, bodies } = kit, { near, rect, square, mass, wall, walls, spread, solid, roofed, spot } = w;
  const hw = W / 2 - .4, hd = D / 2 - .4, hall = Math.min(9.4, D * .32), low = 8.2, b = -hd + hall, bay = 2 * hw / 3, bv = (b + hd) / 2, bd = hd - b;
  const eaves = [17.5, 15, 12.5], rise = Math.min(4.6, bay * .34), tops = [58, 52, 46], dress = BUFF;
  for (let i = 0; i < 3; i++) {
    const u = -hw + (i + .5) * bay, H = eaves[i], half = bay / 2, big = Math.min(5.6, bay * .42);
    const front = wall(spot(u - half, b), spot(u + half, b)), back = wall(spot(u + half, hd), spot(u - half, hd));
    // (the gable over the hall's roof: an arch and a round vent; at the back
    // the arch comes down to the yard)
    if (near) front.quad(-half, low, half, low + 1.9, 0, BRICK);
    front.openings({ y0: near ? low + 1.9 : low, y1: H, paint: BRICK, trim: near ? .5 : 1.2, dress, jamb: BRICK_PALE, bars: [2, 2], light: 0, holes: [{ o: 0, w: big, rise: Math.min(big / 2, H - low - 3.4) }] });
    if (near) { back.block(-half, 0, half, 1.4, 0, .3, STONE, { foot: false }); back.courses([[1.4, BRICK], [2.6]]); }
    back.openings({ y0: near ? 2.6 : 0, y1: near ? 10.6 : H, paint: BRICK, trim: near ? .5 : H - 10, dress, jamb: BRICK_PALE, bars: [2, 3], light: 2, holes: [-1, 1].map(k => ({ o: k * bay * .27, w: 2.8, rise: 1.4 })) });
    if (near) back.courses([[10.6, dress], [11.1, BRICK], [H]]);
    for (const side of [front, back]) {
      if (near) { side.block(-half, H - .3, half, H + .1, 0, .16, dress); vent(side, H + rise * .36, .95); }
    }
    // (its outer wall, or what stands over the next one's roof)
    if (i === 0) {
      const side = wall(spot(-hw, hd), spot(-hw, b)), h = side.span / 2;
      if (near) { side.block(-h, 0, h, 1.4, 0, .3, STONE, { foot: false }); side.courses([[1.4, BRICK], [3]]); }
      side.openings({ y0: near ? 3 : 0, y1: near ? 13.4 : H, paint: BRICK, trim: near ? .5 : 3, dress, jamb: BRICK_PALE, bars: [1, 4], light: 2, holes: spread(Math.max(3, Math.round(side.span / 4.8)), side.span).map(o => ({ o, w: 2.6, rise: 1.3 })) });
      if (near) { side.courses([[13.4, dress], [13.9, BRICK], [15.4, BRICK_DARK], [15.9, BRICK], [H]]); side.block(-h, H - .5, h, H, 0, .28, dress); }
    }
    if (i === 2) {
      const side = wall(spot(hw, b), spot(hw, hd)), h = side.span / 2;
      if (near) { side.block(-h, 0, h, 1.4, 0, .3, STONE, { foot: false }); side.courses([[1.4, BRICK], [3]]); }
      side.openings({ y0: near ? 3 : 0, y1: near ? 9.9 : H, paint: BRICK, trim: near ? .5 : 3, dress, jamb: BRICK_PALE, bars: [1, 3], light: 2, holes: spread(Math.max(3, Math.round(side.span / 4.8)), side.span).map(o => ({ o, w: 2.6, rise: 1.3 })) });
      if (near) { side.courses([[9.9, dress], [10.4, BRICK], [H]]); side.block(-h, H - .5, h, H, 0, .28, dress); }
    } else { const side = wall(spot(u + half, b), spot(u + half, hd)); side.quad(-bd / 2, eaves[i + 1] - .3, bd / 2, H, 0, BRICK_DARK); }
    pitched(w, u, bv, bay, bd, H, rise, SLATE, BUFF_DARK, .35, false);
    roofed(rect(u, bv, bay, bd), H, H + rise, spot(u, b), spot(u, hd), half);
    // (a louvered ridge vent, short of the stack)
    const sv = hd - 4, long = bd - 9;
    if (long > 4) {
      const m = square(u, b + 1.6 + long / 2, 2.6, long), y = H + rise - 1;
      mass(m, near ? [[0, y, '#7d8886'], [0, y + 2.1]] : [[0, y, STEEL], [0, y + 2.1]], STEEL, false);
      if (near) walls(rect(u, b + 1.6 + long / 2, 2.6, long)).forEach((side, k) => { if (k % 2) for (const h of [1.25, 1.7]) side.quad(-long / 2 + .3, y + h, long / 2 - .3, y + h + .22, .05, '#3a4448'); });
      pitched(w, u, b + 1.6 + long / 2, 2.6, long, y + 2.1, .7, COPPER, STEEL, .3);
      solid(rect(u, b + 1.6 + long / 2, 2.6, long), y + 2.6);
    }
    yield;
    // The stack, on a square foot that comes up through the roof
    const foot = H + rise + 1.2, top = tops[i], fw = 5;
    mass(square(u, sv, fw), near ? [[0, H + .6, BRICK_DARK], [0, foot - .9, dress], [.2, foot - .6, dress], [.2, foot - .2, dress], [-.35, foot + .4, BRICK]] : [[0, H + .6, BRICK_DARK], [0, foot, dress]], BRICK_DARK, dress);
    solid(rect(u, sv, fw), foot);
    stack(w, kit, u, sv, foot + (near ? .4 : 0), top, 2, 1.45);
    yield;
  }
  // The engine hall along the street, a pitched roof of its own behind a parapet
  const count = Math.max(2, Math.floor((W - 7) / 2 / 4.2)), hv = -hd + hall / 2, front = wall(spot(-hw, -hd), spot(hw, -hd)), door = 6.4, h = front.span / 2;
  for (const s of [-1, 1]) {
    const from = s < 0 ? -h : door / 2, to = s < 0 ? -door / 2 : h, room = to - from;
    if (near) { front.block(from, 0, to, 1.3, 0, .3, STONE, { foot: false }); front.courses([[1.3, BRICK], [2]], from, to); }
    front.openings({ from, to, y0: near ? 2 : 0, y1: near ? 6.6 : low, paint: BRICK, trim: near ? .45 : 1.6, dress, jamb: BRICK_PALE, bars: [2, 2], light: 0, holes: spread(count, room).map(o => ({ o: o + (from + to) / 2, w: Math.min(3, room / count - 1.3), rise: Math.min(1.5, (room / count - 1.3) / 2) })) });
    if (near) front.courses([[6.6, BRICK], [7, BRICK_DARK], [7.4, BRICK], [low]], from, to);
    const end = s < 0 ? wall(spot(-hw, b), spot(-hw, -hd)) : wall(spot(hw, -hd), spot(hw, b)), e = end.span / 2;
    if (near) { end.block(-e, 0, e, 1.3, 0, .3, STONE, { foot: false }); end.courses([[1.3, BRICK], [2]]); }
    end.openings({ y0: near ? 2 : 0, y1: near ? 6.6 : low, paint: BRICK, trim: near ? .45 : 1.6, dress, jamb: BRICK_PALE, bars: [2, 2], light: 2, holes: [-1, 1].map(k => ({ o: k * hall * .24, w: 2.6, rise: 1.3 })) });
    if (near) end.courses([[6.6, BRICK], [7, BRICK_DARK], [7.4, BRICK], [low]]);
  }
  for (const ring of [[spot(-hw, b), spot(-hw, -hd)], [spot(-hw, -hd), spot(hw, -hd)], [spot(hw, -hd), spot(hw, b)]]) {
    const side = wall(...ring), e = side.span / 2;
    if (near) { side.block(-e, low, e, low + .45, 0, .28, dress); side.quad(-e, low + .45, e, low + 1.1, 0, BRICK); side.face([[e, low + .3, -.3], [-e, low + .3, -.3], [-e, low + 1.1, -.3], [e, low + 1.1, -.3]], BRICK_DARK); side.block(-e, low + 1.1, e, low + 1.35, -.4, .1, TRIM); }
    else side.quad(-e, low, e, low + 1.35, 0, dress);
  }
  bodies.polygon(rect(0, hv, 2 * hw, hall), G + low + .3, DECK);
  if (near) for (const s of [-1, 1]) for (const o of spread(2, hw - 4)) { const u = s * (hw + 4) / 2 + o, light = square(u, hv + .3, 4.6, 3); mass(light, [[0, low + .3, TRIM], [0, low + .9, GLASS], [-.5, low + 1.7, GLASS]], TRIM, '#6d9099'); rooftopSolid(kit.c, light(0), G + low + 1.5, G + low); }
  solid(rect(0, hv, 2 * hw, hall), low + .3);
  yield;
  // The way in, under a stepped gable with the maker's mark
  const pw = door, face = -hd - .4;
  mass(square(0, -hd + .3, pw, 1.4), near ? [[.15, 0, STONE], [.15, .6, STONE], [0, .6, BRICK_PALE], [0, 7, TRIM], [.2, 7, TRIM], [.2, 7.5, TRIM]] : [[0, 0, BRICK_PALE], [0, 7.5, TRIM]], BRICK_PALE);
  mass(square(0, -hd + .2, pw - 1.8, 1.1), near ? [[0, 7.5, BRICK_PALE], [0, 10.6, TRIM], [.15, 10.6, TRIM], [.15, 11, TRIM]] : [[0, 7.5, BRICK_PALE], [0, 11, TRIM]], BRICK_PALE);
  if (near) {
    box(0, G + 4.2, face - 1.2, pw - .6, .3, 2.4, COPPER); box(0, G + 4.46, face - 1.15, pw - 1, .22, 2.2, '#4d7a72');
    for (const s of [-1, 1]) box(s * (pw / 2 - .65), G + 2.1, face - .1, .6, 3.6, .2, TRIM);
    bolt(w, 0, 9.05, -hd - .35, 1.2);
  }
  entrance(0, face, 3.2, 3.3);
  w.board(0, 5.8, face, pw - .8);
  solid(rect(0, -hd + .3, pw, 1.4), 7.5); solid(rect(0, -hd + .2, pw - 1.8, 1.1), 11);
  return 58;
}

// A tapering brick stack: pale bands up it and a crown corbelled out round its mouth
function stack(w, kit, u, v, y0, top, r0, r1) {
  const { near, drum, mass, disc, wall, ladder, solid } = w, n = near ? 10 : 8, r = y => r0 + (r1 - r0) * (y - y0) / (top - y0), c = top - 5.4, span = c - y0;
  const bands = near ? [.36, .7] : [.7], shaft = [BRICK, '#a86a57'];
  mass(drum(u, v, 0, n), [[r0, y0, shaft], ...bands.flatMap(k => { const y = y0 + span * k; return [[r(y), y, BUFF], [r(y + 1.6), y + 1.6, shaft]]; }),
    ...(near ? [[r(c), c, BUFF], [r1 + .35, c + .7, BUFF], [r1 + .35, c + 1.3, BRICK_DARK], [r1 + .35, c + 2.8, BUFF], [r1 + .75, c + 3.4, BUFF], [r1 + .75, c + 4.1, BUFF], [r1 + .2, c + 4.4, SOOT], [r1 + .2, top, SOOT], [r1 - .35, top, SOOT], [r1 - .35, top - 1.2, SOOT]]
      : [[r(c), c, BUFF], [r1 + .35, c + 1, BRICK_DARK], [r1 + .35, c + 2.8, BUFF], [r1 + .75, c + 4.2, SOOT], [r1 + .2, top, SOOT]])], shaft, SOOT);
  if (near) for (const k of [0, 1, 2]) { const low = y0 + span * k / 3, ring = disc(u, v, r(low), n), back = n / 2; ladder(wall(ring[back], ring[(back + 1) % n]), 0, low, low + span / 3); }
  solid(disc(u, v, r0, 8), top);
  kit.beacon(u, G + top + .3, v, .5);
}

// What the place kept of its machines, on a stone plinth in the forecourt: a
// flywheel standing in it, or the rotor of a turbine lying on two bearings
const RELIC = { w: 6.4, d: 2.2 };
const relicAt = ({ front, setback, court }) => setback < 6.5 ? null : { u: court / 2 - RELIC.w / 2 - .6, v: front - Math.min(setback - 2.4, 5.6), ...RELIC };
function relic(kit, w) {
  const spot = relicAt(kit);
  if (!spot || !w.near) return;
  const { u, v } = spot, rotor = kit.variant === 1, long = rotor ? RELIC.w : 4;
  w.mass(w.square(u, v, long, 1.7), [[.12, 0, STONE], [.12, .25, STONE], [0, .25, STONE], [0, .8, TRIM], [.12, .8, TRIM], [.12, .98, TRIM]], STONE);
  kit.block(u, v, long + .24, 1.94, G + .98);
  if (rotor) {
    const y = 2.35;
    for (const k of [-1, 1]) w.mass(w.square(u + k * 2.5, v, .5, 1), [[.1, .98, IRON], [0, 1.6, IRON], [0, y + .25, IRON]], IRON);
    w.lathe([u, y, v], 'u', [[0, -3], [.2, -3], [.2, 3], [0, 3]], 8, STEEL);
    [.8, 1.05, 1.25, 1.05, .8].forEach((r, k) => w.lathe([u + (k - 2) * .8, y, v], 'u', [[.2, -.2], [r, -.2], [r, .2], [.2, .2]], 14, k % 2 ? ['#a06c45', '#c0885a', '#a06c45'] : ['#b57c50', '#d09a68', '#b57c50']));
    w.solid(w.rect(u, v, 6, 1), 3.4);
    return;
  }
  const y = 2.75, r = 2.05, paint = '#3f6259';
  w.lathe([u, y, v], 'v', [[r - .42, -.3], [r, -.3], [r, .3], [r - .42, .3], [r - .42, -.3]], 16, [paint, '#b98a5c', paint, '#34524a']);
  w.lathe([u, y, v], 'v', [[0, -.5], [.42, -.5], [.42, .5], [0, .5]], 8, ['#c69a68', '#a9784f', '#c69a68']);
  for (let k = 0; k < 6; k++) { const a = (k + .5) / 6 * TURN, c = Math.cos(a), d = Math.sin(a); w.strut([u + c * .35, y + d * .35, v], [u + c * (r - .3), y + d * (r - .3), v], .26, paint); }
  w.solid(w.rect(u, v, 4.1, .7), y + r);
}

// The mark of electric power: a bolt on a disc, on the wall at v
function bolt(w, u, y, v, r) {
  const side = w.wall(w.spot(-1, v), w.spot(1, v)), sides = 12, ring = Array.from({ length: sides }, (_, k) => { const a = (k + .5) / sides * TURN; return [u + Math.cos(a) * r, y + Math.sin(a) * r]; });
  side.face(ring.map(([a, b]) => [a, b, .16]), '#33444c');
  ring.forEach(([a, b], k) => { const [p, q] = ring[(k + 1) % sides]; side.face([[a, b, 0], [p, q, 0], [p, q, .16], [a, b, .16]].reverse(), TRIM); });
  const m = (a, b) => [u + a * r, y + b * r, .26];
  side.face([m(.12, .82), m(-.5, -.1), m(-.02, -.1)], '#e9b44c'); side.face([m(-.12, -.82), m(.5, .1), m(.02, .1)], '#e9b44c'); side.face([m(.12, .82), m(-.02, -.1), m(-.12, -.82), m(.02, .1)], '#e9b44c');
}

// --- Gasholder -------------------------------------------------------------
const OXIDE = ['#c79a80', '#bf9076'], GARDEN = '#7f9a5e', LEAVES = ['#63924d', '#80a85c', '#4f8054', '#93ab65'];
const holderRadius = (W, D) => Math.min(W, D - 4) / 2 - .6;

// The iron frame the drum rises in: columns round a low curb, each on a brick
// pier, joined by rings of latticed girders with the sky between them.
// Every piece is seen from inside the ring and out.
function* ironFrame(kit, w, { v, R, sides, H, tiers, iron, dark, braced = false }) {
  const { near, disc, drum, square, mass, wall, strut, solid } = w, c = R - .95, posts = disc(0, v, c, sides), at = k => { const a = -Math.PI / 2 + (k - .5) / sides * TURN; return [Math.cos(a) * c, v + Math.sin(a) * c]; };
  const bottom = 2.5, deep = 1.3;
  for (let k = 0; k < sides; k++) {
    const [u, s] = at(k), [u1, s1] = at(k + 1), side = wall(posts[k], posts[(k + 1) % sides]), h = side.span / 2;
    if (near) {
      mass(square(u, s, 1.5), [[0, .42, BRICK], [0, 2, STONE], [.13, 2.05, STONE], [.13, bottom, STONE]], STONE);
      let from = bottom;
      for (const y of tiers) {
        mass(drum(u, s, .44, 6), [[.06, from, iron], [0, y - deep - .3, iron]], iron, false);
        mass(drum(u, s, .62, 6), [[-.18, y - deep - .3, dark], [0, y - deep, dark], [0, y + .25, dark]], dark);
        from = y + .25;
      }
      mass(drum(u, s, .3, 6), [[0, H + .25, dark], [.2, H + .95, dark], [null, H + 2.1]], dark);
    // (darker up where it stands against the haze)
    } else mass(square(u, s, 1), [[0, 0, iron], [0, tiers[0], dark], [0, H + .4, dark], [null, H + 1.8]], iron);
    solid(w.rect(u, s, 1.5), bottom); solid(disc(u, s, .62, 6), H + 1.2);
    let from = bottom;
    for (const y of tiers) {
      const both = (points, colour) => { side.face(points, colour); side.face(points.slice().reverse(), colour); };
      if (near) {
        for (const y0 of [y - deep + .2, y]) strut([u, y0, s], [u1, y0, s1], .4, iron);
        for (let j = 0; j < 4; j++) { const o0 = -h + h * j / 2, o1 = o0 + h / 2, up = j % 2 ? [y, y - deep + .2] : [y - deep + .2, y]; both([[o0 - .16, up[0], 0], [o0 + .16, up[0], 0], [o1 + .16, up[1], 0], [o1 - .16, up[1], 0]], dark); }
        // (tie rods corner to corner of each panel)
        if (braced) for (const [a, b] of [[-1, 1], [1, -1]]) { const o0 = a * (h - .5), o1 = b * (h - .5); both([[o0 - .13, from + .3, a * .06], [o0 + .13, from + .3, a * .06], [o1 + .13, y - deep, a * .06], [o1 - .13, y - deep, a * .06]], iron); }
      } else both([[-h, y - .8, 0], [h, y - .8, 0], [h, y, 0], [-h, y, 0]], dark);
      // (what flies meets the girders, and fits between them)
      const across = [side.point(-h, .25), side.point(h, .25), side.point(h, -.25), side.point(-h, -.25)];
      solid(across.reverse(), y + .2, G + y - deep);
      from = y;
    }
    if (k % 4 === 3) yield;
  }
  // (a lamp on each column under the lowest ring)
  for (let k = 0; k < sides; k++) { const f = (c + .58) / c, [u, s] = at(k); kit.beacon(u * f, G + tiers[0] - deep - .8, v + (s - v) * f, .42, '#ffd9a0'); }
}

// The curb the frame stands on and the ground inside it, a step up
function curb(w, v, R, sides, ground, inner) {
  const { near, disc, drum, mass, skin, solid } = w;
  if (near) mass(drum(0, v, R, sides), [[0, 0, STONE], [0, .42, STONE], [-.5, .42, STONE]], STONE, false); else mass(drum(0, v, R, sides), [[0, 0, STONE], [0, .42]], STONE, false);
  skin(disc(0, v, R - (near ? .5 : 0), sides), .42, disc(0, v, inner, sides), .42, ground);
  solid(disc(0, v, R, sides), .42);
}

// The valve house at the gate: a small brick hall with the door and the name
function valveHouse(kit, w) {
  const { W, D, entrance } = kit, { near, rect, walls, square, mass, spot, roofed } = w, hw = Math.min(10.4, W * .36), hd = 4.8, v = -D / 2 + .5 + hd / 2, H = 5, face = v - hd / 2;
  walls(rect(0, v, hw, hd)).forEach((side, i) => {
    const h = side.span / 2;
    if (near) { if (i) side.block(-h, 0, h, .8, 0, .2, STONE, { foot: false }); else for (const k of [-1, 1]) side.block(k < 0 ? -h : 1.3, 0, k < 0 ? -1.3 : h, .8, 0, .2, STONE, { foot: false }); }
    if (i === 2) { side.quad(-h, near ? .8 : 0, h, H, 0, BRICK); return; }
    const holes = i ? [{ o: 0, w: 1.7, rise: .85 }] : [-1, 1].map(k => ({ o: k * hw * .34, w: 1.7, rise: .85 }));
    if (near) { side.quad(-h, .8, h, 1.3, 0, BRICK); if (!i) side.quad(-1.3, 0, 1.3, .8, 0, BRICK); }
    side.openings({ y0: near ? 1.3 : 0, y1: near ? 3.7 : H, paint: BRICK, trim: near ? .35 : 1.3, dress: BUFF, jamb: BRICK_PALE, bars: [1, 1], light: 0, deep: .35, holes });
    if (near) side.courses([[3.7, BRICK], [H]]);
  });
  pitched(w, 0, v, hw, hd, H, 2.5, SLATE, BUFF_DARK, .45);
  roofed(rect(0, v, hw, hd), H, H + 2.5, spot(-hw / 2, v), spot(hw / 2, v), hd / 2);
  if (near) mass(square(hw * .33, v + .9, 1), [[0, H + .8, BRICK], [0, H + 3, TRIM], [.14, H + 3, TRIM], [.14, H + 3.35, TRIM]], BRICK, SOOT);
  entrance(0, face, 2.2, 2.7);
  w.board(0, 4.05, face, Math.min(4.6, hw * .46));
}

// A round-headed bush or small tree on a roof
function shrub(w, u, v, y, size, colour, trunk = 0) {
  if (trunk) w.mass(w.drum(u, v, size * .12, 5), [[0, y, '#6f5a45'], [0, y + trunk]], '#6f5a45', false);
  const o = y + trunk;
  w.mass(w.drum(u, v, size, 6), [[-size * .45, o - .1, colour], [0, o + size * .7, colour], [-size * .35, o + size * 1.35, colour], [null, o + size * 1.7]], colour);
  if (trunk) w.bodies.polygon(w.disc(u, v, size * .55, 6), G + o - .1, colour, null, false);
}

// Fourteen columns round the old drum, which stands wherever it last came to rest
function* gasDrum(kit, w) {
  const { W, D, random } = kit, { near, disc, drum, mass, wall, railing, solid } = w, R = holderRadius(W, D), v = D / 2 - R - .4, sides = 14, H = 36, tiers = [12, 24, 36], iron = '#7b9c8e', dark = '#5d7d71';
  const top = 11 + Math.round(random() * 9), r = R - 2.9, n = near ? 20 : sides, lift = Math.max(6, top * .5);
  curb(w, v, R, sides, GARDEN, r);
  yield* ironFrame(kit, w, { v, R, sides, H, tiers, iron, dark });
  // The drum in two lifts, the upper sliding out of the lower, plate by
  // plate, under a shallow crown
  mass(drum(0, v, r, n), near ? [[0, .42, dark], [0, 1, OXIDE], [0, lift - .7, dark], [.22, lift - .7, dark], [.22, lift, dark], [-.35, lift, OXIDE], [-.35, top - .6, dark], [-.1, top - .6, dark], [-.1, top, dark], [-.7, top, ['#9aa694', '#8f9c8a']], [-r * .5, top + 1.3, ['#a3ae9c', '#98a592']], [-r + 1.4, top + 1.8, dark], [-r + 1.4, top + 2.2, dark]]
    : [[0, .42, OXIDE], [0, lift - .7, dark], [0, lift, OXIDE], [-.35, top - .6, dark], [-.35, top, '#959f8c'], [-r * .5, top + 1.3, '#9da996'], [null, top + 1.9]], OXIDE, dark);
  // (its crown in steps: the edge, and what can be stood or landed on)
  solid(disc(0, v, r, 12), top); w.domed(drum(0, v, r, n), [[-.7, top], [-r * .5, top + 1.3], [-r + 1.4, top + 2.2]]);
  yield;
  if (near) {
    railing(disc(0, v, r - .5, n), top, { every: 6 });
    // (rollers at the rim that run on the columns)
    for (let k = 0; k < sides; k++) { const a = -Math.PI / 2 + (k - .5) / sides * TURN, x = Math.cos(a), y = Math.sin(a); w.strut([x * (r - 1.4), top - .2, v + y * (r - 1.4)], [x * (R - 1.3), top + .4, v + y * (R - 1.3)], .3, dark); }
    // A stair winding up its side, a stretch along each plate
    const ring = disc(0, v, r - .36, n), out = disc(0, v, r + 1.1, n), first = Math.round(n * .82), steps = Math.max(4, Math.round((top - .4) / (2 * r * Math.sin(Math.PI / n) * .62)));
    for (let k = 0; k < steps; k++) {
      const i = (first + k) % n, j = (i + 1) % n, y0 = .42 + (top - .42) * k / steps, y1 = .42 + (top - .42) * (k + 1) / steps, side = wall(out[i], out[j]), h = side.span / 2, a = ring[i], b = ring[j], p = out[i], q = out[j];
      kit.bodies.slope(a, G + y0, p, G + y0, q, G + y1, '#98a592'); kit.bodies.slope(a, G + y0, q, G + y1, b, G + y1, '#98a592');
      side.face([[-h, y0 - .35, 0], [h, y1 - .35, 0], [h, y1, 0], [-h, y0, 0]], dark);
      const under = [[p, y0], [q, y1], [b, y1], [a, y0]].map(([m, y]) => [m.x, G + y - .35, -m.y]);
      for (const [d, e, f] of [[0, 2, 1], [0, 3, 2]]) kit.bodies.face(...under[d], ...under[e], ...under[f], dark);
      for (const flip of [false, true]) { const rail = [[-h, y0 + .8, 0], [h, y1 + .8, 0], [h, y1 + 1.05, 0], [-h, y0 + 1.05, 0]], post = [[-h, y0, 0], [-h + .14, y0, 0], [-h + .14, y0 + .8, 0], [-h, y0 + .8, 0]]; side.face(flip ? rail.reverse() : rail, dark); side.face(flip ? post.reverse() : post, dark); }
      solid([a, p, q, b], y1, k ? G + y0 - .35 : undefined);
    }
  }
  yield;
  valveHouse(kit, w);
  return H + 2.1;
}

// Twelve braced columns, and in the ring where the drum was a round glass
// pavilion with a garden on its roof
function* holderGarden(kit, w) {
  const { W, D, bodies } = kit, { near, spot, disc, drum, mass, walls, railing, solid } = w, R = holderRadius(W, D), v = D / 2 - R - .4, sides = 12, H = 33, iron = '#6d93a0', dark = '#4f7482', r = R - 3.2, top = 8.6;
  curb(w, v, R, sides, GARDEN, r);
  yield* ironFrame(kit, w, { v, R, sides, H, tiers: [11, 22, 33], iron, dark, braced: true });
  mass(drum(0, v, r, sides), near ? [[0, .42, STONE], [0, 1.2, TRIM], [-.35, 1.2, BRICK_DARK], [-.35, 4.2, TRIM], [0, 4.3, TRIM], [0, 4.7, TRIM], [-.35, 4.8, BRICK_DARK], [-.35, 7.7, TRIM], [.5, 7.9, TRIM], [.5, 8.6, TRIM], [-.2, 8.6, TRIM], [-.2, 8.3, TRIM]] : [[0, .42, '#5d828c'], [0, 7.7, TRIM], [.4, 7.9, TRIM], [.4, 8.6, TRIM]], TRIM, near ? '#cdbf9f' : GARDEN);
  walls(disc(0, v, r - (near ? .35 : 0), sides)).forEach(side => {
    if (!near) return;
    const wide = side.span - .7;
    for (const [low, high] of [[1.25, 4.15], [4.85, 7.65]]) {
      side.pane(0, (low + high) / 2, wide, high - low, .06, nightLit(GLASS, 0));
      for (const o of [-wide / 6, wide / 6]) side.quad(o - .08, low, o + .08, high, .14, '#e9e5d8');
    }
  });
  solid(disc(0, v, r, 12), top - .3);
  yield;
  // The garden up there: a lawn in a round walk, small trees and bushes, and a seat round the middle one
  if (near) {
    const y = top - .3;
    for (let k = 0; k < 4; k++) {
      const a0 = (k + .12) / 4 * TURN, bed = f => Array.from({ length: 5 }, (_, i) => { const a = a0 + i / 4 * TURN * .19; return spot(Math.cos(a) * f, v + Math.sin(a) * f); });
      const outer = bed(r - 1.7), inner = bed(r * .36), ring = [...outer, ...inner.reverse()];
      bodies.prism(ring, G + y, G + y + .35, STONE); bodies.polygon(ring, G + y + .35, GARDEN);
      for (let i = 0; i < 3; i++) { const a = a0 + (i + .5) / 3 * TURN * .19, f = r * [.72, .5, .74][i]; shrub(w, Math.cos(a) * f, v + Math.sin(a) * f, y + .35, i === 1 ? .8 : 1.35, LEAVES[(k + i) % 4], i === 1 ? 0 : 1.1); }
    }
    mass(drum(0, v, 1.7, 8), [[0, y, STONE], [0, y + .5, TRIM], [-.35, y + .5, '#6f5a45']], STONE);
    shrub(w, 0, v, y + .5, 1.7, LEAVES[1], 1.6);
    railing(disc(0, v, r + .3, sides), top, { every: 5 });
  } else for (let k = 0; k < 5; k++) { const a = k / 4 * TURN, f = k === 4 ? 0 : r * .6; mass(drum(Math.cos(a) * f, v + Math.sin(a) * f, 1.5, 4), [[-.6, top, LEAVES[k % 4]], [0, top + 2, LEAVES[k % 4]], [null, top + 4]], LEAVES[k % 4]); }
  yield;
  valveHouse(kit, w);
  return H + 2.1;
}

// A gasometer all in brick: arches between piers round a drum, and a copper
// dome over it with a lantern
function* gasometer(kit, w) {
  const { W, D, entrance } = kit, { near, spot, rect, disc, drum, square, mass, wall, walls, solid, roofed } = w, R = holderRadius(W, D), v = D / 2 - R - .4, sides = 16, r = R - .9, top = 25.5, apothem = r * Math.cos(Math.PI / sides);
  const corners = disc(0, v, r, sides), width = 2 * r * Math.sin(Math.PI / sides), hole = Math.min(3, width - 2.3);
  if (near) mass(drum(0, v, r, sides), [[.45, 0, STONE], [.45, 1.3, STONE], [0, 1.6]], STONE, false);
  const sidesOf = walls(corners);
  for (const [i, side] of sidesOf.entries()) {
    const h = side.span / 2, holes = [{ o: 0, w: hole, rise: hole / 2 }], covered = i === 0;
    if (near) {
      if (covered) side.quad(-h, 1.6, h, 11.6, 0, BRICK);
      else { side.courses([[1.6, BRICK], [3.4]]); side.openings({ y0: 3.4, y1: 11.6, paint: BRICK, trim: .45, dress: BUFF, jamb: BRICK_PALE, bars: [1, 3], light: 0, deep: .55, holes }); }
      side.courses([[11.6, BRICK], [12, BUFF], [12.6, BRICK], [13.8]]);
      side.openings({ y0: 13.8, y1: 21.4, paint: BRICK, trim: .45, dress: BUFF, jamb: BRICK_PALE, bars: [1, 3], light: 2, deep: .55, holes });
      side.courses([[21.4, BRICK], [22, BRICK_DARK], [22.4, BRICK], [22.8, BRICK_DARK], [23.2, BRICK], [23.8]]);
    } else {
      side.courses([[0, BRICK], [12, BUFF], [12.7, BRICK], [23.8]]);
      side.pane(0, 7.4, hole, 7, .06, nightLit(GLASS, 0)); side.pane(0, 17.4, hole, 7, .06, nightLit(GLASS, 2));
    }
    if (i % 4 === 3) yield;
  }
  mass(drum(0, v, r, sides), near ? [[0, 23.8, TRIM], [.4, 24.3, TRIM], [.4, 24.8, TRIM], [.05, 24.8, BRICK], [.05, top, TRIM], [-.5, top, BRICK_DARK], [-.5, 24.9, DECK], [-1.3, 24.9, DECK]] : [[0, 23.8, TRIM], [.3, 24.8, TRIM], [-1.3, top, TRIM]], TRIM, false);
  // Piers at its corners up to stone points over the parapet
  corners.forEach((p, k) => {
    const a = -Math.PI / 2 + (k - .5) / sides * TURN, x = Math.cos(a), y = Math.sin(a), at = f => [x * f, v + y * f];
    const post = (f, half, deep) => { const [u, s] = at(f), t = [-y * half, x * half], q = [x * deep, y * deep]; return [spot(u + q[0] - t[0], s + q[1] - t[1]), spot(u + q[0] + t[0], s + q[1] + t[1]), spot(u - q[0] + t[0], s - q[1] + t[1]), spot(u - q[0] - t[0], s - q[1] - t[1])]; };
    const outline = Object.assign(g => post(r + .05, .6 + g, .6 + g), { tip: spot(...at(r + .05)) });
    mass(outline, near ? [[.2, 0, STONE], [.2, 1.5, STONE], [0, 1.7, BRICK_PALE], [0, 12, BUFF], [.1, 12, BUFF], [.1, 12.6, BRICK_PALE], [0, 12.6, BRICK_PALE], [0, top + .6, TRIM], [.18, top + .7, TRIM], [.18, top + 1.1, TRIM], [null, top + 3]] : [[0, 0, BRICK_PALE], [0, top + .8, TRIM], [null, top + 3]], BRICK_PALE);
  });
  solid(disc(0, v, r + .5, sides), top);
  yield;
  // The dome
  const base = r - 1.3, rise = r * .78, y = top - .6, copper = [COPPER, '#5a8b81'], at = f => [-r + base * Math.cos(f * Math.PI / 2), y + rise * Math.sin(f * Math.PI / 2)], cut = .84;
  mass(drum(0, v, r, sides), [[-1.3, y, copper], ...(near ? [.2, .4, .6, .74] : [.33, .62]).map(f => [...at(f), copper]), [at(cut)[0], at(cut)[1], TRIM]], copper, false);
  const [inset, crown] = at(cut), n = r + inset;
  mass(drum(0, v, n, sides), near ? [[0, crown, TRIM], [.2, crown + .1, TRIM], [.2, crown + .7, TRIM], [-1.1, crown + .7, TRIM]] : [[0, crown, TRIM], [0, crown + .7, TRIM]], TRIM);
  // (a gabled dormer over every other wall)
  for (let k = 0; k < sides; k += 2) {
    const a = -Math.PI / 2 + k / sides * TURN, x = Math.cos(a), z = Math.sin(a), [di, dy] = at(.14), f = (r + di) * Math.cos(Math.PI / sides) + .5, side = wall(spot(x * f - z * -1.1, v + z * f + x * -1.1), spot(x * f - z * 1.1, v + z * f + x * 1.1));
    const b = dy - .3, t = b + 2.3, back = -2.6;
    side.quad(-1.1, b, 1.1, t, 0, BUFF); side.face([[-1.1, t, 0], [1.1, t, 0], [0, t + 1, 0]], BUFF);
    side.pane(0, b + 1.25, 1.3, 1.7, .06, nightLit(GLASS, 0));
    side.face([[1.1, b, 0], [1.1, b, back], [1.1, t, back], [1.1, t, 0]], BUFF); side.face([[-1.1, b, back], [-1.1, b, 0], [-1.1, t, 0], [-1.1, t, back]], BUFF);
    rooftopSolid(kit.c, [[-1.1, 0], [1.1, 0], [1.1, back], [-1.1, back]].map(([o, out]) => { const q = side.place(o, 0, out); return { x: q[0], y: -q[2] }; }), G + t + .5, G + b);
    side.face([[1.1, t, 0], [1.1, t, back], [0, t + 1, back], [0, t + 1, 0]], SLATE); side.face([[-1.1, t, back], [-1.1, t, 0], [0, t + 1, 0], [0, t + 1, back]], SLATE);
  }
  yield;
  // and the lantern on it, glazed between its posts, with a copper cap and a vane
  const c0 = crown + .7, c1 = c0 + 3.4;
  mass(drum(0, v, 2, 8), near ? [[0, c0, GLASS], [0, c1, TRIM], [.6, c1 + .1, TRIM], [.6, c1 + .55, TRIM], [.35, c1 + .55, COPPER], [-.7, c1 + 2.4, COPPER], [-1.75, c1 + 3.4, IRON], [-1.75, c1 + 5]] : [[0, c0, GLASS], [0, c1, TRIM], [.5, c1 + .5, COPPER], [-.7, c1 + 2.4, COPPER], [null, c1 + 4.4]], TRIM);
  if (near) walls(disc(0, v, 2, 8)).forEach(side => { side.pane(0, (c0 + c1) / 2, side.span - .45, c1 - c0 - .5, .06, nightLit(GLASS, 0)); side.block(-side.span / 2 - .1, c0, -side.span / 2 + .2, c1, 0, .22, TRIM, { head: false, foot: false }); });
  kit.beacon(0, G + c1 + (near ? 5.2 : 4.6), v, .5);
  w.domed(drum(0, v, r, sides), [0, .2, .4, .6, .74, cut].map(at));
  solid(disc(0, v, n, 10), crown + .7); solid(disc(0, v, 2.3, 8), c1 + .5); w.domed(drum(0, v, 2, 8), [[.35, c1 + .55], [-.7, c1 + 2.4], [-1.75, c1 + 3.4]]);
  // The way in, a gabled porch before the drum
  const pw = 7.4, face = -D / 2 + .5, deep = v - apothem - face + .4, pv = face + deep / 2, H = 6.4;
  walls(rect(0, pv, pw, deep)).forEach((side, i) => {
    if (i === 2) return;
    const h = side.span / 2;
    if (near) { side.block(-h, 0, i ? h : -1.6, .8, 0, .2, STONE, { foot: false }); if (!i) side.block(1.6, 0, h, .8, 0, .2, STONE, { foot: false }); }
    side.quad(-h, near ? .8 : 0, h, H, 0, STONE);
    if (near && !i) side.quad(-1.6, 0, 1.6, .8, 0, STONE);
  });
  pitched(w, 0, pv, pw, deep, H, 2.2, COPPER, TRIM, .35, false);
  roofed(rect(0, pv, pw, deep), H, H + 2.2, spot(0, face), spot(0, face + deep), pw / 2);
  if (near) for (const k of [-1, 1]) mass(square(k * (pw / 2 - .44), face - .1, 1, .6), [[.1, 0, STONE], [.1, .8, STONE], [0, .9, TRIM], [0, H - .5, TRIM], [.1, H - .5, TRIM], [.1, H - .15, TRIM]], TRIM);
  entrance(0, face, 2.8, 3.3);
  w.board(0, 4.75, face, Math.min(4.9, pw - 2.2));
  return c1 + 4.4;
}

// --- Dock tower ------------------------------------------------------------
// The foot of the tower, and which end of the pump house it stands at (by where the place is)
const TOWER = 9, FOOT = TOWER + 1;
const towerSide = place => { const { centre } = place.footprint; return randomAt(Math.round(centre.x), Math.round(centre.y), 0x70c4) < .5 ? -1 : 1; };
const towerAt = (place, W, D) => ({ u: towerSide(place) * (W / 2 - FOOT / 2 - .2), v: -D / 2 + FOOT / 2 + .2 });

// The pump house along the rest of the front: tall arched windows, its door
// between them under the name, a slate roof with a vent along it and the
// boiler's chimney at the far end
function pumpHouse(kit, w, s, paint, dress, jamb) {
  const { W, D, front, entrance } = kit, { near, rect, square, mass, walls, spot, spread, solid, roofed } = w;
  const width = W - FOOT - .7, u = -s * (W / 2 - width / 2 - .4), f = front + 1.8, depth = Math.min(D - 2.2, 13), v = f + depth / 2, H = 7.4, rise = Math.min(4, depth * .3);
  const bays = Math.max(3, Math.floor(width / 7.6) * 2 + 1), middle = (bays - 1) / 2, room = width / bays, pane = Math.min(2.4, room - 1.3);
  walls(rect(u, v, width, depth)).forEach((side, i) => {
    const h = side.span / 2;
    // (the end the tower stands against is mostly hidden by it)
    const across = i % 2 === 1, count = across ? Math.max(2, Math.round(side.span / 4.4)) : bays;
    const holes = spread(count, side.span).filter((_, k) => i || k !== middle).map(o => ({ o, w: Math.min(pane, side.span / count - 1.2), rise: Math.min(pane, side.span / count - 1.2) / 2 }));
    if (near) { side.block(-h, 0, h, 1, 0, .25, STONE, { foot: false }); side.quad(-h, 1, h, 1.7, 0, paint); }
    side.openings({ y0: near ? 1.7 : 0, y1: near ? 6.3 : H, paint, back: BRICK_DARK, trim: near ? .4 : 1.5, dress, jamb, bars: [1, 3], light: i ? 2 : 0, deep: .45, holes });
    if (near) { side.courses([[6.3, paint], [H - .45, dress], [H]]); }
  });
  pitched(w, u, v, width, depth, H, rise, SLATE, dress, .45, true);
  roofed(rect(u, v, width, depth), H, H + rise, spot(u - width / 2, v), spot(u + width / 2, v), depth / 2);
  const long = width * .5;
  mass(square(u, v, long, 1.8), [[0, H + rise - .7, near ? '#7d8886' : STEEL], [0, H + rise + .9]], STEEL, false);
  if (near) walls(rect(u, v, long, 1.8)).forEach((side, i) => { if (i % 2 === 0) for (const y of [.25, .6]) side.quad(-long / 2 + .2, H + rise + y, long / 2 - .2, H + rise + y + .18, .05, '#3a4448'); });
  pitched(w, u, v, long, 1.8, H + rise + .9, .6, COPPER, STEEL, .3, true);
  solid(rect(u, v, long, 1.8), H + rise + 1.3);
  // (the boiler's chimney, up through the back of the roof)
  const cu = u - s * (width / 2 - 1.6), cv = v + depth / 2 - 1.6, top = H + rise + 5;
  mass(square(cu, cv, 1.7), near ? [[0, H, paint], [0, top - 2.6, dress], [0, top - 2.1, paint], [0, top - 1.1, dress], [.22, top - .9, dress], [.22, top - .4, dress], [0, top - .4, dress], [0, top, SOOT], [-.35, top, SOOT], [-.35, top - .8, SOOT]] : [[0, H, paint], [0, top - 1.1, dress], [0, top, SOOT]], paint, SOOT);
  solid(rect(cu, cv, 1.7), top);
  // The way in, in a gabled stone surround that breaks the eaves
  const du = u + (middle + .5) * room - width / 2, pw = Math.min(room + .5, 5.4), face = f - .7;
  mass(square(du, f - .1, pw, 1.2), near ? [[.12, 0, STONE], [.12, .6, STONE], [0, .6, dress], [0, 6.6, TRIM], [.15, 6.6, TRIM], [.15, 7, TRIM]] : [[0, 0, dress], [0, 7, TRIM]], dress);
  pitched(w, du, f + 1.1, pw, 3.6, 7, pw * .3, SLATE, dress, .25, false);
  entrance(du, face, 2.4, 3);
  w.board(du, 4.6, face, Math.min(pw - .7, 4.6));
  solid(rect(du, f - .1, pw, 1.2), 7);
  return du;
}

// Buoys brought ashore, on the paving before the pump house and clear of its door
function buoys(kit, w, s, door) {
  const { W, front, onLot } = kit;
  if (!w.near) return;
  [['#b8453a', TRIM, 1.5], ['#4e7f72', TRIM, 3.9]].forEach(([paint, band, inset]) => {
    const u = -s * (W / 2 - inset), v = front + .35;
    if (Math.abs(u - door) < 3 || !onLot(u, v - .9)) return;
    // (a floating drum, an open cage on it and a ball for a topmark)
    w.mass(w.drum(u, v, .85, 8), [[-.3, 0, IRON], [0, .3, paint], [0, .75, band], [0, 1.05, paint], [-.25, 1.25, paint]], paint);
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) w.strut([u + a * .36, 1.2, v + b * .36], [u + a * .12, 2.75, v + b * .12], .1, paint);
    w.mass(w.square(u, v, .62), [[0, 1.85, paint], [0, 1.97]], paint); w.mass(w.drum(u, v, .34, 6), [[-.2, 2.7, paint], [0, 2.95, paint], [0, 3.15, paint], [-.2, 3.4, paint]], paint);
    w.solid(w.disc(u, v, .85, 6), 2.6);
  });
}

// A tall battered shaft of red brick, a gallery corbelled out round its head
// and a slim louvered stage under a steep copper pyramid
function oldTower(kit, w) {
  const { place, W, D } = kit, { near, square, mass, walls, wall, rect, solid, spread, spot } = w, { u, v } = towerAt(place, W, D), o = square(u, v, 0), half = y => 4.4 - 1.15 * (y - 1.8) / 43.2;
  const levels = [1.8, 12.6, 23.4, 34.2, 45], stone = '#dcc7a2';
  if (near) mass(o, [[FOOT / 2, 0, STONE], [FOOT / 2, 1.5, STONE], [half(1.8), 1.8]], STONE, false);
  levels.slice(0, 4).forEach((y0, k) => {
    const y1 = levels[k + 1], a = half(y0), b = half(y1);
    mass(o, near ? [[a, y0, BRICK], [half(y0 + 1), y0 + 1, BRICK_DARK], [half(y0 + 1.5), y0 + 1.5, BRICK], [half(y1 - .9), y1 - .9, BRICK_DARK], [half(y1 - .5), y1 - .5, k < 3 ? stone : BRICK], [b, y1]] : [[a, y0 - (k ? 0 : 1.8), BRICK], [half(y1 - .6), y1 - .6, k < 3 ? stone : BRICK], [b, y1]], BRICK, false);
    // (corner piers following the batter, and a tall slit in stone up each face)
    if (near) for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const foot = rect(u + p * (a - .55), v + q * (a - .55), 1.6), head = rect(u + p * (b - .55), v + q * (b - .55), 1.6); w.skin(foot, y0, head, y1, BRICK_PALE); }
    const ym = (y0 + y1) / 2, m = half(ym);
    walls(rect(u, v, 2 * m)).forEach(side => {
      if (near) { side.block(-1.05, ym - 2.9, 1.05, ym - 2.5, -.2, .35, stone); for (const e of [-1, 1]) side.block(e * .8 - .22, ym - 2.5, e * .8 + .22, ym + 2.2, -.2, .22, stone, { foot: false, head: false }); side.block(-1.15, ym + 2.2, 1.15, ym + 2.8, -.2, .3, stone, { slope: .12 }); }
      side.pane(0, ym - .15, 1.16, 4.7, near ? .06 : .16, nightLit(GLASS, 2));
    });
  });
  solid(rect(u, v, FOOT), 45);
  // The gallery, on corbels
  const g = half(45), out = 4.75;
  mass(o, near ? [[g, 45, stone], [g + .3, 45.6, BRICK], [g + .3, 47, stone], [out - .15, 47.5, stone], [out, 47.5, stone], [out, 48, BRICK], [out - .1, 48, BRICK], [out - .1, 49.1, stone], [out, 49.1, stone], [out, 49.4, stone], [out - .5, 49.4, BRICK_DARK], [out - .5, 48.3, DECK]] : [[g, 45, stone], [out, 47.5, BRICK], [out, 49.4, stone], [out - .5, 49.4, BRICK_DARK], [out - .5, 48.3, DECK]], stone, DECK);
  if (near) walls(rect(u, v, 2 * g + .6)).forEach(side => { for (const k of spread(5, 2 * g + .6)) side.block(k - .3, 45.4, k + .3, 47.45, 0, .95, stone, { head: false }); });
  solid(rect(u, v, 2 * out), 48.3);
  // The upper stage: tall louvered arches, pilasters at the corners
  const S = 5.2, y2 = 48.3, y3 = 58.6;
  walls(rect(u, v, S)).forEach(side => {
    if (near) side.quad(-S / 2, y2, S / 2, y2 + 1.5, 0, BRICK);
    side.openings({ y0: near ? y2 + 1.5 : y2, y1: near ? y3 - .9 : y3, paint: BRICK, fill: 'louver', back: '#3a4448', deep: .45, trim: near ? .4 : 1.4, dress: stone, jamb: BRICK_PALE, sill: stone, holes: [{ o: 0, w: 2, rise: 1 }] });
    if (near) side.quad(-S / 2, y3 - .9, S / 2, y3, 0, BRICK);
  });
  if (near) for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) mass(square(u + p * (S / 2 - .25), v + q * (S / 2 - .25), .9), [[0, y2, BRICK_PALE], [0, y3]], BRICK_PALE, false);
  mass(o, near ? [[S / 2, y3, stone], [S / 2 + .75, y3 + .7, stone], [S / 2 + .75, y3 + 1.2, COPPER], [S / 2 - .6, y3 + 3, COPPER], [null, y3 + 10.4]] : [[S / 2, y3, stone], [S / 2 + .75, y3 + 1.2, COPPER], [S / 2 - .6, y3 + 3, COPPER], [null, y3 + 10.4]], COPPER);
  solid(rect(u, v, S + .6), y3 + 1.2); w.domed(o, [[S / 2 + .75, y3 + 1.2], [S / 2 - .6, y3 + 3], [null, y3 + 10.4]], G + y3);
  if (near) { mass(square(u, v, .16), [[0, y3 + 9.8, IRON], [0, y3 + 12.4]], IRON); w.strut([u - 1, y3 + 11.4, v], [u + 1, y3 + 11.4, v], .12, IRON); const flag = wall(spot(u, v), spot(u + 1, v)); for (const back of [false, true]) { const p = [[-.2, y3 + 11.6, 0], [1, y3 + 11.85, 0], [-.2, y3 + 12.2, 0]]; flag.face(back ? p.reverse() : p, '#c69a68'); } }
  kit.beacon(u, G + y3 + (near ? 12.7 : 11), v, .5);
  return y3 + 10.4;
}

// A broad buff shaft with stone corners under a battlemented head, and a
// round stair turret climbing past it to a cap of its own
function turretTower(kit, w) {
  const { place, W, D } = kit, { near, square, drum, disc, mass, walls, wall, rect, solid, spread, spot } = w, { u, v } = towerAt(place, W, D), s = towerSide(place), S = 8.2, H = 38, stone = TRIM;
  const o = square(u, v, S);
  if (near) mass(o, [[.7, 0, STONE], [.7, 1.6, STONE], [0, 2.1]], STONE, false);
  walls(rect(u, v, S)).forEach((side, i) => {
    if (near) side.quad(-S / 2, 2.1, S / 2, 5, 0, BUFF);
    // (three tall blind arches a side, windows up the middle one)
    side.openings({ y0: near ? 5 : 0, y1: near ? 32 : H, paint: BUFF, fill: 'blind', back: BUFF_DARK, deep: .45, trim: near ? .4 : 6, dress: BRICK_PALE, jamb: BUFF, sill: near ? stone : null, holes: spread(3, S - 1.6).map(at => ({ o: at, w: 1.4, rise: .7 })) });
    for (const y of [9.5, 17.5, 25.5]) side.pane(0, y, 1, 3.4, near ? -.32 : .06, nightLit(GLASS, 2));
    if (near) { for (const y of [7.4, 15.4, 23.4]) side.block(-.7, y, .7, y + .35, -.45, -.1, stone); side.courses([[32, BUFF], [33, BRICK_PALE], [33.6, BUFF], [34.4]]); }
  });
  solid(rect(u, v, S + 1.2), H);
  // The head, corbelled out, with merlons round its walk
  const B = S / 2 + 1.25;
  mass(square(u, v, 0), near ? [[S / 2, 34.4, stone], [S / 2 + .3, 35, BUFF], [S / 2 + .3, 36, stone], [B, 36.6, stone], [B, 37.1, BUFF], [B, 39.6, stone], [B - .55, 39.6, BUFF_DARK], [B - .55, 38.4, DECK]] : [[S / 2, 34.4, stone], [B, 36.6, BUFF], [B, 39.6, stone], [B - .55, 39.6, BUFF_DARK], [B - .55, 38.4, DECK]], stone, DECK);
  walls(rect(u, v, 2 * B)).forEach(side => {
    if (near) for (const k of spread(5, S + .3)) side.block(k - .32, 34.9, k + .32, 36.55, -B + S / 2 + .3, -.1, stone, { head: false });
    if (near) for (const k of spread(4, 2 * B - 1.2)) side.block(k - .45, 37.4, k + .45, 38.6, 0, .08, BUFF_DARK);
    // (each merlon a block of the parapet, capped)
    for (const k of spread(5, 2 * B)) { const a = k - .62, b = k + .62; side.quad(a, 39.6, b, 41, 0, BUFF); side.face([[b, 39.6, -.55], [a, 39.6, -.55], [a, 41, -.55], [b, 41, -.55]], BUFF); side.face([[a, 41, 0], [b, 41, 0], [b, 41, -.55], [a, 41, -.55]], stone); if (near) { side.face([[b, 39.6, 0], [b, 39.6, -.55], [b, 41, -.55], [b, 41, 0]], BUFF); side.face([[a, 39.6, -.55], [a, 39.6, 0], [a, 41, 0], [a, 41, -.55]], BUFF); } }
  });
  solid(rect(u, v, 2 * B), 38.4);
  for (const [p, q, a, b] of [[0, -1, 2 * B, .55], [0, 1, 2 * B, .55], [-1, 0, .55, 2 * B], [1, 0, .55, 2 * B]]) solid(rect(u + p * (B - .275), v + q * (B - .275), a, b), 41);
  // The turret, up through its back corner away from the hall
  const tu = u + s * (S / 2 - 1.6), tv = v + S / 2 - 1.6, r = 2.1, top = 50;
  mass(drum(tu, tv, r, near ? 10 : 8), near ? [[.3, 0, STONE], [.3, 1.6, STONE], [0, 2.1, BUFF], [0, 14, stone], [.15, 14, stone], [.15, 14.6, stone], [0, 14.6, BUFF], [0, 27, stone], [.15, 27, stone], [.15, 27.6, stone], [0, 27.6, BUFF], [0, 44, stone], [.35, 44.6, BRICK], [.35, top - 1.4, stone], [.75, top - .7, stone], [.75, top, '#a35f4a'], [null, top + 7]]
    : [[0, 0, BUFF], [0, 44, stone], [.35, 44.8, BRICK], [.35, top - 1.2, stone], [.75, top - .6, '#a35f4a'], [null, top + 7]], BUFF);
  walls(disc(tu, tv, r + .35, near ? 10 : 8)).forEach((side, k) => { if (k % 2 === 0) side.pane(0, 46.7, .75, 2, .06, nightLit(GLASS, 0)); });
  if (near) mass(drum(tu, tv, .28, 6), [[0, top + 6.4, IRON], [.12, top + 6.8, '#c69a68'], [.12, top + 7.2, '#c69a68'], [null, top + 8.6]], '#c69a68');
  solid(disc(tu, tv, r + .4, 8), top); w.domed(drum(tu, tv, r, 8), [[.75, top], [null, top + 7]], G + top - .7);
  // (a flag on the walk's street corner)
  const fu = u - s * (B - 1.2), fv = v - (B - 1.2);
  mass(square(fu, fv, near ? .22 : .7), [[0, 38.4, TRIM], [0, near ? 47 : 41]], TRIM);
  if (near) { const flag = wall(spot(fu, fv), spot(fu + 1, fv)); for (const back of [false, true]) { const p = [[-.4, 44.6, 0], [2.4, 44.4, .3], [2.4, 46.4, .3], [-.4, 46.7, 0]]; flag.face(back ? p.reverse() : p, '#a8483c'); } }
  kit.beacon(tu, G + top + (near ? 8.9 : 7.5), tv, .5);
  return top + 7;
}

// Three set-back stages of pale stone with a clock, and over them a mast with
// a yard, where the time ball drops (see `movers`)
const BALL = { up: 48.4, down: 42, r: 1.8, every: 70 };
function timeTower(kit, w) {
  const { place, W, D, c, facing, box } = kit, { near, square, mass, walls, rect, solid, spread, strut } = w, { u, v } = towerAt(place, W, D), o = square(u, v, 0), pale = '#dccfb2', dim = '#c4b594';
  const stages = [[4.4, 1.9, 15.6], [3.7, 16.7, 29], [3.05, 30, 37]];
  if (near) mass(o, [[FOOT / 2, 0, STONE], [FOOT / 2, 1.5, STONE], [4.4, 1.9]], STONE, false);
  stages.forEach(([h, y0, y1], k) => {
    const S = 2 * h;
    walls(rect(u, v, S)).forEach((side, i) => {
      if (k === 0) {
        if (near) side.courses([[1.9, pale], [2.6, dim], [2.9, pale], [4]]);
        for (const [a, b] of near ? [[4, 8.2], [9.6, 14]] : [[0, y1]]) side.openings({ y0: a, y1: b, paint: pale, back: dim, trim: near ? .35 : 1.2, dress: TRIM, jamb: near ? TRIM : null, bars: [1, 2], light: 2, deep: .4, holes: near ? [-1, 1].map(q => ({ o: q * 2, w: 1.4, rise: .7 })) : [] });
        if (!near) for (const y of [5.9, 11.6]) for (const q of [-2, 2]) side.pane(q, y, 1.4, 3.7, .06, nightLit(GLASS, 2));
        if (near) side.courses([[8.2, pale], [8.7, TRIM], [9.1, pale], [9.6]]);
        if (near) side.courses([[14, pale], [y1]]);
      } else if (k === 1) {
        if (near) side.quad(-h, y0, h, y0 + 1.2, 0, pale);
        side.openings({ y0: near ? y0 + 1.2 : y0, y1: near ? 23.4 : y1, paint: pale, back: dim, trim: near ? .4 : 6.4, dress: TRIM, jamb: near ? TRIM : null, bars: [1, 3], light: 2, deep: .4, holes: [{ o: 0, w: 1.9, rise: .95 }] });
        if (near) side.quad(-h, 23.4, h, y1, 0, pale);
        // (the clock, in a stone surround)
        if (near) { side.block(-1.95, 24, 1.95, 28.2, 0, .2, TRIM); const p = side.place(0, 26.1, .24), yaw = facing + i * -Math.PI / 2; clock(c, p[0], p[1], -p[2], 3.4, yaw); }
        else side.quad(-1.7, 24.4, 1.7, 27.8, .12, '#f1ead8');
      } else {
        if (near) side.quad(-h, y0, h, y0 + 1, 0, pale);
        side.openings({ y0: near ? y0 + 1 : y0, y1: near ? y1 - .7 : y1, paint: pale, back: dim, trim: near ? .35 : 1.2, dress: TRIM, bars: [0, 2], light: 0, deep: .4, holes: spread(3, S - .6).map(q => ({ o: q, w: 1.1, rise: .55 })) });
        if (near) side.quad(-h, y1 - .7, h, y1, 0, pale);
      }
    });
    // (piers at the corners, and a cornice at each set-back)
    if (near) for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) mass(square(u + p * (h - .4), v + q * (h - .4), 1.1), [[0, y0, TRIM], [0, y1]], TRIM, false);
    const next = stages[k + 1]?.[0];
    if (next) mass(o, near ? [[h, y1, TRIM], [h + .55, y1 + .45, TRIM], [h + .55, y1 + .8, SLATE], [next, y1 + 1.1]] : [[h, y1, TRIM], [h + .5, y1 + .8, SLATE], [next, y1 + 1]], TRIM, false);
    solid(rect(u, v, k ? S + .6 : FOOT), y1 + .8);
  });
  // A flat top behind a balustrade, and the mast
  const t = 3.05;
  mass(o, near ? [[t, 37, TRIM], [t + .8, 37.7, TRIM], [t + .8, 38.1, TRIM], [t + .6, 38.1, pale], [t + .6, 39.2, TRIM], [t + .75, 39.2, TRIM], [t + .75, 39.5, TRIM], [t + .2, 39.5, dim], [t + .2, 38.3, DECK]] : [[t, 37, TRIM], [t + .75, 38, pale], [t + .75, 39.5, TRIM], [t + .2, 39.5, dim], [t + .2, 38.3, DECK]], TRIM, DECK);
  solid(rect(u, v, 2 * t + 1.6), 38.3);
  mass(square(u, v, 1.7), near ? [[0, 38.3, pale], [0, 39.6, TRIM], [.15, 39.6, TRIM], [.15, 40, TRIM]] : [[0, 38.3, TRIM], [0, 40]], TRIM);
  mass(square(u, v, near ? .5 : .75), [[0, 40, TRIM], [-.08, 53.4, TRIM]], TRIM, '#c69a68');
  const yard = near ? .3 : .75;
  box(u, G + 50.9, v, 6.4, yard, yard, TRIM);
  if (near) {
    box(u, G + 52.5, v, 3.4, .22, .22, TRIM);
    for (const k of [-1, 1]) strut([u + k * 3, 50.8, v], [u + k * (t + .3), 39.4, v], .1, IRON);
    mass(w.drum(u, v, .34, 6), [[-.1, 53.4, '#c69a68'], [0, 53.7, '#c69a68'], [-.1, 54.1, '#c69a68'], [null, 54.6]], '#c69a68');
  }
  solid(rect(u, v, 2.4), BALL.down + 1.6); solid(rect(u, v, 1), 53.4); solid(rect(u, v, 6.4, .5), 51.2, G + 50.6);
  kit.beacon(u, G + 54.9, v, .5);
  return 53.4;
}

let ball = null;
const timeBall = () => {
  if (ball) return ball;
  const p = new Parts(), r = BALL.r, ring = [[0, -r], [.62, -.79], [.95, -.3], [.95, .3], [.62, .79], [0, r]].map(([a, y], k) => [k % 5 ? a * r : .3, k % 5 ? y * r : y * .96]);
  for (let k = 0; k < ring.length - 1; k++) p.cylinder([0, (ring[k][1] + ring[k + 1][1]) / 2, 0], ring[k + 1][0], ring[k][0], ring[k + 1][1] - ring[k][1], k === 2 ? '#c9574a' : '#b8453a', 10);
  return ball = p.finish();
};

// How far the ball is from the top of its mast: it stands there most of the
// time, drops, rests at the foot and is wound slowly up again
export function ballDrop(time) {
  const t = ((time % BALL.every) + BALL.every) % BALL.every, fall = BALL.up - BALL.down;
  if (t < 44) return 0;
  if (t < 52) return Math.min(fall, 5 * (t - 44) ** 2);
  const k = (t - 52) / (BALL.every - 52);
  return fall * (1 - k * k * (3 - 2 * k));
}

const powerhouse = {
  court: W => Math.max(21, Math.min(24, W * .58)),
  keep: site => [relicAt(site)].filter(Boolean),
  grounds: { features: ['terrace'] },
  *build(kit) {
    const w = works(kit);
    relic(kit, w);
    kit.record(yield* [fourFlues, turbineHall, boilerHouses][kit.variant](kit, w));
  },
};

const gasholder = {
  grounds: { features: ['reading', 'terrace'] },
  *build(kit) {
    const w = works(kit);
    kit.record(yield* [gasDrum, holderGarden, gasometer][kit.variant](kit, w));
  },
};

const docktower = {
  grounds: { cover: '#c2b8a2', edge: true, features: ['terrace'] },
  *build(kit) {
    const w = works(kit), s = towerSide(kit.place), [paint, dress, jamb] = [[BRICK, '#dcc7a2', BRICK_PALE], [BUFF, BRICK_PALE, BUFF_DARK], ['#dccfb2', TRIM, '#c4b594']][kit.variant];
    kit.record([oldTower, turretTower, timeTower][kit.variant](kit, w));
    yield;
    buoys(kit, w, s, pumpHouse(kit, w, s, paint, dress, jamb));
  },
  // (the ball of the Time Ball Tower)
  movers(place) {
    if (place.variant !== 2 || !place.footprint) return [];
    const { centre, width, depth, tx, ty, nx, ny } = place.footprint, { u, v } = towerAt(place, width, depth);
    return [{ geometry: timeBall(), x: centre.x + tx * u + nx * v, y: G + BALL.up, z: -(centre.y + ty * u + ny * v), yaw: 0, move: (pose, time) => { pose.position.y -= ballDrop(time); } }];
  },
};

export const TALL_WORKS = { powerhouse, gasholder, docktower };
