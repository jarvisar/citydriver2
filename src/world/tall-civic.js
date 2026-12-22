import { PAVEMENT_LEVEL as G } from './city-route.js';
import { edgeFacade } from './city-building-parts.js';
import { loft, spire, bar, hipped } from './city-shapes.js';
import { rooftopSolid, tieredSolids } from './city-roof-forms.js';
import { nightLit } from './city-glass.js';
import { clock } from './city-detail-assets.js';
import { flagpole } from './venue-props.js';
import { itemFrame } from './city-layout-render.js';
import { cityAssets } from './city-assets.js';

// The civic city's tall ones, each with a block to itself: the law courts
// under their dome, the university and its tower, and the opera house. (See
// tall-landmarks.js for what a kind is.) All of it is faces in the cell's
// body mesh and the boxes and panes every building is made of. From afar the
// trim, the reveals and the undersides are left out, never a shape.
const STONE = '#e3d7bd', TRIM = '#efe4c9', BASE = '#cfc0a0', JOINT = '#a99a7b', DECK = '#8d9a92', COPPER = '#62958b', SLATE = '#5f676e', GOLD = '#d2a23c', IRON = '#3b4247';
const PANE = '#4a5f69', LANTERN = '#ffd896';
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

// Shapes in a building's own axes, u along its street and v into its lot,
// heights over the pavement
function drafting({ c, at, bodies, box: place }) {
  const near = !c.distant;
  const P = (u, v) => { const p = at(u, v); return { x: p.x, y: p.s }; };
  const L = ([u, y, v]) => { const p = at(u, v); return [p.x, G + y, -p.s]; };
  const box = (u, y, v, w, h, d, colour, kind) => place(u, G + y, v, w, h, d, colour, kind);
  const rect = (w, d, u = 0, v = 0) => CORNERS.map(([a, b]) => P(u + a * w / 2, v + b * d / 2));
  // (a flat side to the street where the sides come in fours)
  const ngon = (sides, r, u = 0, v = 0, turn = Math.PI / sides) => Array.from({ length: sides }, (_, k) => P(u + Math.cos(turn + k / sides * Math.PI * 2) * r, v + Math.sin(turn + k / sides * Math.PI * 2) * r));
  const cap = (ring, y, colour, up = true) => { for (let i = 1; i < ring.length - 1; i++) bodies.flat(ring[0], ring[i], ring[i + 1], G + y, colour, null, up); };
  // A prism and its top (none if `top` is null), and its underside where it hangs over what is below
  const solid = (ring, y0, y1, colour, top = colour, under = false) => {
    bodies.prism(ring, G + y0, G + y1, colour);
    if (top) cap(ring, y1, top);
    if (under && near) cap(ring, y0, colour, false);
  };
  const slab = (ring, y0, y1, colour, top = colour) => solid(ring, y0, y1, colour, top, true);
  // `shape(r)` rings one over another, [height, r, the color above it]; 0 comes to a point at (u, v)
  const stack = (shape, profile, colour, u = 0, v = 0) => {
    for (let i = 0; i < profile.length - 1; i++) {
      const [y0, r0, own] = profile[i], [y1, r1] = profile[i + 1];
      if (r1 > 0) loft(bodies, shape(r0), G + y0, shape(r1), G + y1, own ?? colour);
      else spire(bodies, shape(r0), G + y0, P(u, v), G + y1, own ?? colour);
    }
  };
  // A flat face through points [u, y, v], looking `towards` [u, y, v]
  const poly = (points, colour, towards) => {
    const q = points.map(L), o = L([0, 0, 0]), t = L(towards).map((x, k) => x - o[k]);
    for (let i = 1; i < q.length - 1; i++) {
      const a = q[0], b = q[i], d = q[i + 1], e = b.map((x, k) => x - a[k]), f = d.map((x, k) => x - a[k]);
      const facing = (e[1] * f[2] - e[2] * f[1]) * t[0] + (e[2] * f[0] - e[0] * f[2]) * t[1] + (e[0] * f[1] - e[1] * f[0]) * t[2];
      if (facing >= 0) bodies.face(...a, ...b, ...d, colour); else bodies.face(...a, ...d, ...b, colour);
    }
  };
  const beam = (from, to, thick, colour) => { const map = ([u, y, v]) => { const p = P(u, v); return [p.x, p.y, G + y]; }; bar(bodies, map(from), map(to), thick, colour); };
  // The wall over side `i` of a ring (0 is a rectangle's front, then round by
  // its right), and a face on it through points [offset, height, out from the wall]
  const side = (ring, i) => edgeFacade(c, ring[i], ring[(i + 1) % ring.length]);
  const on = (f, points, colour) => {
    const q = points.map(([o, y, out]) => f.position(o, G + y, out));
    for (let i = 1; i < q.length - 1; i++) bodies.face(...q[0], ...q[i], ...q[i + 1], colour);
  };
  // A surround `deep` out from a wall, round an opening `w` wide from y0 up
  // to `spring` and under an arch `rise` over that (flat for 0), out to
  // `band` either side and `head` over it: its face, its reveals from `back`
  // out to there (none, or in a color of their own) and its `outer` sides
  const surround = (f, o, y0, w, spring, rise, { band = .28, deep = .24, colour = TRIM, head = band, back = 0, pointed = false, outer: sides = true, reveal = true } = {}) => {
    const h = w / 2, H = h + band, top = spring + rise + head;
    const arch = !rise ? [] : (pointed ? [[-.8, .55], [-.45, .84], [0, 1], [.45, .84], [.8, .55]] : [[-.87, .5], [-.5, .87], [0, 1], [.5, .87], [.87, .5]]).map(([a, b]) => [a * h, spring + b * rise]);
    const inner = [[-h, y0], [-h, spring], ...arch, [h, spring], [h, y0]], outer = [[-H, y0], [-H, top], ...arch.map(([a]) => [a, top]), [H, top], [H, y0]];
    for (let i = 0; i < inner.length - 1; i++) {
      const [a, b] = [inner[i], inner[i + 1]], [p, q] = [outer[i], outer[i + 1]];
      on(f, [[o + p[0], p[1], deep], [o + a[0], a[1], deep], [o + b[0], b[1], deep], [o + q[0], q[1], deep]], colour);
      if (reveal) on(f, [[o + a[0], a[1], back], [o + b[0], b[1], back], [o + b[0], b[1], deep], [o + a[0], a[1], deep]], reveal === true ? colour : reveal);
    }
    if (sides) for (const [p, q] of [[[-H, y0], [-H, top]], [[-H, top], [H, top]], [[H, top], [H, y0]]]) on(f, [[o + p[0], p[1], deep], [o + q[0], q[1], deep], [o + q[0], q[1], back], [o + p[0], p[1], back]], colour);
  };
  // A window centered at `y`, its glass set back in a surround. `rise` of its
  // height is an arch; `light` lights it after dark (see nightLit); `bars`
  // crosses it with a mullion (1) and a transom (2). `bare` leaves out the
  // surround's depth, for one too high up to show it.
  const pane = (f, o, y, w, h, { rise = 0, light = null, sill = false, bars = 0, frame = TRIM, glass = PANE, bare = false, ...rest } = {}) => {
    const paint = light === null ? glass : nightLit(glass, light);
    if (!near) { f.add(o, G + y - rise * .12, .12, w, h - rise * .24, .1, paint, 'glass'); return; }
    if (bare) { f.add(o, G + y, .03, w + .4, h + .4, .06, frame, 'inlay'); f.add(o, G + y, .1, w, h, .1, paint, 'glass'); }
    else { f.add(o, G + y, .03, w, h, .08, paint, 'glass'); surround(f, o, y - h / 2, w, y + h / 2 - rise, rise, { colour: frame, ...rest }); }
    const out = bare ? .2 : .12;
    if (sill) f.add(o, G + y - h / 2 - .1, .2, w + .9, .22, .44, frame);
    if (bars) f.add(o, G + y, out, .15, h, 0, frame, 'inlay');
    if (bars > 1) f.add(o, G + y + h * .16, out + .01, w, .15, 0, frame, 'inlay');
  };
  // A plain oak door from y0 up, in a deep surround that stands clear of the wall's plinth
  const door = (f, o, y0, w, h, { rise = 0, frame = TRIM } = {}) => {
    if (!near) return;
    f.add(o, G + y0 + h / 2, .28, w, h, .1, '#6f4e37');
    f.add(o, G + y0 + h / 2, .34, .07, h, 0, '#3f2d22', 'inlay'); f.add(o + .2, G + y0 + 1.2, .38, .08, .3, .08, '#cfb88a');
    surround(f, o, y0, w, y0 + h - rise, rise, { colour: frame, band: .4, deep: .55 });
  };
  // A column on a base, under a cap
  const column = (u, v, r, y0, y1, colour = TRIM, sides = 8) => {
    bodies.prism(near ? ngon(sides, r, u, v) : ngon(4, r * 1.15, u, v), G + y0, G + y1, colour);
    if (!near || sides < 8) return;
    box(u, y0 + r * .35, v, r * 2.7, r * .7, r * 2.7, colour);
    box(u, y1 - r * .3, v, r * 2.7, r * .6, r * 2.7, colour);
  };
  // Courses of cut stone up a base, dark joints between them. `ring(out)` is
  // the wall's outline so far out.
  const courses = (ring, y0, y1, count, colour = BASE, joint = JOINT) => {
    if (!near) { solid(ring(.14), y0, y1, colour); return; }
    bodies.prism(ring(0), G + y0, G + y1, joint);
    const step = (y1 - y0) / count;
    for (let k = 0; k < count; k++) solid(ring(.14), y0 + k * step + (k ? .08 : 0), y0 + (k + 1) * step - .08, colour, k === count - 1 ? colour : null);
  };
  // A pitched roof over a rectangle w by d at (u, v), whose walls are `y`
  // high, its ridge along `axis`: `rise` to its ridge, its eaves `over` out
  // and its verges `verge` out, `thick` deep along its edges, the gables in `wall`
  const pitched = ({ u = 0, v = 0, w, d, y, rise, colour, wall, axis = 'v', over = .45, verge = .3, thick = .3, edge = TRIM, gables = [1, 1] }) => {
    const map = axis === 'v' ? (a, h, b) => [u + a, h, v + b] : (a, h, b) => [u + b, h, v + a], way = axis === 'v' ? (a, h, b) => [a, h, b] : (a, h, b) => [b, h, a];
    const hw = (axis === 'v' ? w : d) / 2, hl = (axis === 'v' ? d : w) / 2, e = hw + over, low = y - over * rise / hw, l0 = -hl - (gables[0] ? verge : 0), l1 = hl + (gables[1] ? verge : 0);
    for (const s of [-1, 1]) {
      poly([map(s * e, low + thick, l0), map(s * e, low + thick, l1), map(0, y + rise + thick, l1), map(0, y + rise + thick, l0)], colour, way(s * rise, hw, 0));
      if (!near) continue;
      poly([map(s * e, low, l0), map(s * e, low, l1), map(s * e, low + thick, l1), map(s * e, low + thick, l0)], edge, way(s, 0, 0));
      poly([map(s * e, low, l0), map(s * e, low, l1), map(0, y + rise, l1), map(0, y + rise, l0)], edge, way(-s * rise, -hw, 0));
      for (const [k, end] of [[0, l0], [1, l1]]) if (gables[k]) poly([map(s * e, low, end), map(0, y + rise, end), map(0, y + rise + thick, end), map(s * e, low + thick, end)], edge, way(0, 0, k ? 1 : -1));
    }
    for (const [k, end] of [[0, -hl], [1, hl]]) if (gables[k]) poly([map(-hw, y, end), map(hw, y, end), map(0, y + rise, end)], wall, way(0, 0, k ? 1 : -1));
  };
  // A pitched roof's shape on its footprint's colliders (see roofSurface in collision.js)
  const ridge = (solids, { u = 0, v = 0, w, d, y: walls, rise, axis = 'v', thick = .3 }) => {
    const y = walls + thick;
    const half = (axis === 'v' ? d : w) / 2, run = (axis === 'v' ? w : d) / 2, end = s => { const p = P(...(axis === 'v' ? [u, v + s * half] : [u + s * half, v])); return { x: c.east + p.x, z: -(c.start + p.y) }; };
    for (const made of solids) { made.ridge = G + y + rise; made.pitch = { from: end(-1), to: end(1), run, eaves: G + y, gable: true }; }
  };
  // What stands on a roof from `under` up: flat, or with a pitched roof of its own
  const perched = (ring, top, under) => { const made = rooftopSolid(c, ring, G + top, G + under); return made ? [made] : []; };
  const housed = (roof, under) => ridge(perched(rect(roof.w, roof.d, roof.u, roof.v), roof.y, under), roof);
  // A dome or a spire, `shape` and `profile` as `stack` has them
  const domed = (shape, profile, under) => tieredSolids(c, profile.map(([y, r]) => [shape(r), G + y]), under === undefined ? undefined : G + under);
  return { near, P, box, rect, ngon, cap, solid, slab, stack, poly, beam, side, on, surround, pane, door, column, courses, pitched, ridge, perched, housed, domed };
}

// Steps up to a landing `level` high, in from a line `into`, `w` wide: each a
// step on foot and a wall to a car
function flight(kit, draw, w, into, level, count, tread = .5, colour = TRIM) {
  if (!draw.near) { draw.solid(draw.rect(w + 1, tread * count, 0, into - tread * count / 2), 0, level * .55, colour); return; }
  for (let k = 0; k < count; k++) {
    const h = level * (k + 1) / (count + 1), v = into - (count - k) * tread + tread / 2, wide = w + (count - k) * .5;
    draw.box(0, h / 2, v, wide, h, tread, colour);
    kit.block(0, v, wide, tread, G + h);
  }
}
// A pair of flags either side of a forecourt
function flags(kit, u, v) {
  if (kit.c.distant) return;
  for (const s of [-1, 1]) if (kit.onLot(s * (u + .8), v - .8)) kit.loose(`venue-flag-${kit.colour}`, 'flag', flagpole(kit.colour), s * u, v, G + .07, kit.along + (s > 0 ? 0 : Math.PI), p => kit.c.post(p.x, p.s, .3));
}

// ---- The law courts: corner pavilions round a tall columned hall, and over
// it a round dome (0), a square one (1) or a stepped pyramid (2)
const PLINTH = 1.2, ORDER = 14.2, EAVES = 15.4, LEAD = '#4c6575', LEAD2 = '#6d8694';
const courtsFront = W => W > 38 ? 20 : 15;
function* buildCourts(kit) {
  const { W, D, front: F, variant, solidBody, block, setback } = kit, draw = drafting(kit);
  const { near, box, rect, solid, slab, side, pane, courses } = draw;
  const q = 9.4, pw = courtsFront(W), wall = F + 4.4, back = D / 2 - 1, depth = back - wall, mid = (wall + back) / 2;
  const body = out => rect(W - 2 + 2 * out, depth + 2 * out, 0, mid);
  const pavilions = [[-1, F + 1.4 + q / 2], [1, F + 1.4 + q / 2], [1, D / 2 - q / 2], [-1, D / 2 - q / 2]].map(([s, v]) => ({ u: s * (W / 2 - q / 2), v, out: [v < 0 ? 0 : 2, s < 0 ? 3 : 1], ring: out => rect(q + 2 * out, q + 2 * out, s * (W / 2 - q / 2), v) }));
  // The base, a ground floor in courses, the courtrooms' tall windows and one
  // entablature round it all
  const storeys = ring => {
    courses(ring, PLINTH - .06, 5.6, 4);
    solid(ring(0), 5.6, ORDER, STONE, null);
    if (near) { slab(ring(.3), 5.5, 6, TRIM); slab(ring(.15), ORDER, EAVES - .3, TRIM, null); }
    slab(ring(.7), near ? EAVES - .3 : ORDER + .3, EAVES + .1, TRIM);
  };
  const bay = (low, f, o, best = false) => {
    if (best) pane(low, o, 3.5, 1.5, 2.3, { bars: 1, band: .22, sill: true }); else pane(low, o, 3.5, 1.5, 2.3, { bars: 1, bare: true });
    pane(f, o, 8.4, 1.6, 4.4, { bars: 2 });
    if (near) pane(f, o, 12.6, 1.3, 1.1, { bare: true });
  };
  // (the base a little under the landing's floor, which laps over it)
  solid(rect(W + .7, D - .7, 0, .7), 0, PLINTH - .04, '#b7a988');
  storeys(body); solid(body(.1), EAVES + .1, EAVES + 1, STONE, DECK);
  yield;
  for (const p of pavilions) {
    storeys(p.ring);
    for (const i of p.out) {
      const f = side(p.ring(0), i);
      for (const o of [-2, 2]) bay(side(p.ring(.14), i), f, o, i === 0);
      if (near) for (const o of [-1, 1]) f.add(o * (q / 2 - .6), G + 10.1, .1, 1, 8.2, .3, TRIM);
    }
  }
  yield;
  // The sides and the back between the pavilions
  const run = D - 1.4 - 2 * q, between = run > 11 ? [-4.2, 0, 4.2] : run > 6 ? [-run / 4.4, run / 4.4] : [0], shift = (pavilions[0].v + pavilions[3].v) / 2 - mid;
  for (const i of [1, 3]) for (const o of between) bay(side(body(.14), i), side(body(0), i), (i === 1 ? shift : -shift) + o);
  const gap = W - 2 * q, bays = Math.max(3, Math.floor(gap / 4.4) | 1), rear = side(body(.14), 2), upper = side(body(0), 2);
  for (let k = 0; k < bays; k++) {
    const o = (k - (bays - 1) / 2) * gap / bays;
    if (k !== (bays - 1) / 2) bay(rear, upper, o);
    else { pane(upper, o, 8.4, 1.6, 4.4, { bars: 2 }); if (near) pane(upper, o, 12.6, 1.3, 1.1, { bare: true }); }
  }
  // (the judges' own door)
  if (near) {
    pane(rear, 0, 2.65, 1.9, 2.9, { light: 2, bars: 1 }); rear.add(0, G + 4.55, .5, 3.2, .3, 1.1, TRIM);
    box(0, .6, D / 2 + .15, 3.4, 1.2, 1.4, TRIM); box(0, .35, D / 2 + 1.1, 3.4, .7, .5, TRIM);
    block(0, D / 2 + .15, 3.4, 1.4, G + 1.2); block(0, D / 2 + 1.1, 3.4, .5, G + .7);
  }
  yield;
  // The front: a landing up a broad flight, a lamp either side
  solid(rect(pw + 1.6, 6, 0, F + 2.9), 0, PLINTH, TRIM);
  flight(kit, draw, pw + .6, F - .1, PLINTH, 3);
  for (const s of [-1, 1]) {
    const u = s * (pw / 2 + 1.5);
    if (near) { box(u, .95, F - .85, 1.3, 1.9, 1.7, STONE); box(u, 2, F - .85, 1.6, .22, 2, TRIM); }
    block(u, F - .85, 1.6, 2, G + 2.1);
    if (variant === 2) { draw.stack(r => rect(2 * r, 2 * r, u, F - .85), [[2.1, .55], [6.8, .36], [7.5, 0]], STONE, u, F - .85); continue; }
    kit.beacon(u, G + 4.2, F - .85, .7, LANTERN);
    if (near) { box(u, 3, F - .85, .2, 1.9, .2, IRON); box(u, 4.62, F - .85, .94, .14, .94, IRON); box(u, 3.82, F - .85, .8, .1, .8, IRON); }
  }
  [templeFront, archedFront, pillaredFront][variant](kit, draw, { pw, wall });
  yield;
  // (rooflights over the courtrooms either side)
  const hall = { v: mid, depth }, a = [Math.min(2 * depth * .32, 18.4) + 2.8, 22, 22][variant], room = W / 2 - 1 - a / 2;
  if (room > 6) for (const s of [-1, 1]) {
    const u = s * (a / 2 + room / 2), v = shift + mid, d = Math.min(9, run - 2);
    if (d < 3) continue;
    const light = { u, v, w: room - 4.4, d, y: EAVES + 1.7, rise: 1.5, thick: .1 };
    solid(rect(light.w, d, u, v), EAVES + 1, EAVES + 1.7, TRIM, null);
    draw.pitched({ ...light, colour: '#6f939d', wall: TRIM, over: .2, verge: .2 }); draw.housed(light, EAVES + 1);
  }
  const top = [roundDome, squareDome, steppedTomb][variant](kit, draw, hall, pavilions);
  kit.record(top);
  // What stands in the way, and what can be landed on
  solidBody(rect(W + .7, D - .7, 0, .7), G + PLINTH); solidBody(rect(pw + 1.6, 6, 0, F + 2.9), G + PLINTH);
  solidBody(body(0), G + EAVES + 1);
  for (const p of pavilions) for (const [out, high] of p.tiers) solidBody(p.ring(out), G + high);
  // The forecourt: the name on its plinth, and flags
  const edge = kit.court / 2 - 1;
  // (or over its columns, close to the street)
  if (setback > 5) { if (variant !== 1) kit.plinthSign(-(edge - 3), F - setback * .5 - 2.4, 4.8); flags(kit, edge, F - setback - 1); }
  else if (variant !== 1) kit.nameBoard(G + ORDER, G + EAVES - .1, 6, variant ? F - .8 : F - .4);
}
// The scales of justice, gilded, standing at `y` before `v`
function scales({ near, box, beam }, y, v, k = 1) {
  if (!near) return;
  box(0, y + 1.15 * k, v, .2 * k, 2.1 * k, .16, GOLD); box(0, y + .08, v, 1.1 * k, .16, .2, GOLD); box(0, y + 1.95 * k, v, 3.1 * k, .16 * k, .16, GOLD);
  for (const s of [-1, 1]) {
    for (const o of [-.4, .4]) beam([s * 1.45 * k, y + 1.9 * k, v], [(s * 1.45 + o) * k, y + .9 * k, v], .08 * k, GOLD);
    box(s * 1.45 * k, y + .8 * k, v, 1.05 * k, .18 * k, .22, GOLD);
  }
}
// The doors and the windows behind a row of columns
function porch(kit, { side, rect, pane }, { pw, wall }, n, step) {
  const low = side(rect(pw, 1, 0, wall + .36), 0), high = side(rect(pw, 1, 0, wall + .5), 0);
  kit.entrance(0, wall - .14, 2.8, 3.9, PLINTH);
  for (let k = 1 - n / 2; k < n / 2; k++) {
    if (k) pane(low, k * step, 3.3, 1.6, 2.7, { bars: 1, light: 2 });
    pane(high, k * step, 9, 1.6, 4.4, { bars: 2, light: 0 });
  }
}
// A temple front: six columns under a pediment with the scales in it
function templeFront(kit, draw, o) {
  const { front: F, solidBody } = kit, { rect, slab, column } = draw, { pw } = o, n = pw > 16 ? 6 : 4, step = pw / n;
  porch(kit, draw, o, n, step);
  for (let k = 0; k < n; k++) {
    const u = (k + .5 - n / 2) * step, p = kit.at(u, F + 1);
    column(u, F + 1, .62, PLINTH, ORDER); kit.c.post(p.x, p.s, .7);
  }
  slab(rect(pw + .2, 5.6, 0, F + 2.4), ORDER, EAVES - .3, TRIM, null); slab(rect(pw + 1.4, 6.2, 0, F + 2.1), EAVES - .3, EAVES + .1, TRIM);
  const roof = { v: F + 4.35, w: pw + .4, d: 9.5, y: EAVES + .1, rise: 3.6, thick: .55 };
  draw.pitched({ ...roof, colour: LEAD2, wall: '#d8cbaf', over: .5, verge: .75, gables: [1, 0] });
  scales(draw, EAVES + .45, F - .5);
  draw.ridge(solidBody(rect(pw + .4, 9, 0, F + 4), G + EAVES, G + ORDER), roof);
}
// Three deep arches between columns, like a triumphal arch, its attic with
// the name on it and the scales on top
function archedFront(kit, draw, { pw, wall }) {
  const { front: F, solidBody } = kit, { near, rect, solid, slab, column, side, surround, poly, pane, stack } = draw;
  const v = F + 1, step = pw / 3, w = Math.min(4.2, step - 2), f = side(rect(pw, 1, 0, v + .5), 0), high = side(rect(pw, 1, 0, wall + .5), 0), spring = 8.6;
  for (const k of [-1, 0, 1]) {
    surround(f, k * step, PLINTH, w, spring, w / 2, { band: (step - w) / 2, deep: 0, head: ORDER - spring - w / 2, back: v - wall, colour: STONE, outer: false });
    kit.entrance(k * step, wall - .14, w - 1.4, 3.7, PLINTH);
    pane(high, k * step, 8.1, w - 1.3, 4.2, { rise: (w - 1.3) / 2, bars: 2, light: 0 });
  }
  for (const s of [-1, 1]) poly([[s * pw / 2, PLINTH, v], [s * pw / 2, PLINTH, wall], [s * pw / 2, ORDER, wall], [s * pw / 2, ORDER, v]], STONE, [s, 0, 0]);
  for (const u of [-pw / 2 + .7, -step / 2 - .62, -step / 2 + .62, step / 2 - .62, step / 2 + .62, pw / 2 - .7]) column(u, v - .3, .46, PLINTH, ORDER);
  slab(rect(pw + .2, wall - F + .4, 0, (F + wall) / 2 - .2), ORDER, EAVES - .3, TRIM, null); slab(rect(pw + 1.2, wall - F + .8, 0, (F + wall) / 2 - .4), EAVES - .3, EAVES + .1, TRIM);
  const attic = rect(pw - .8, wall - F + 1.4, 0, (F + wall) / 2 + 1.1);
  solid(attic, EAVES + .1, 19.4, STONE, null); slab(rect(pw, wall - F + 2.2, 0, (F + wall) / 2 + 1.1), 19.4, 19.9, TRIM);
  kit.nameBoard(G + 16, G + 19, pw * .42, F + .4);
  scales(draw, 19.9, F + 1.4, 1.35);
  if (near) for (const s of [-1, 1]) stack(r => rect(2 * r, 2 * r, s * (pw / 2 - 1.3), F + 1.4), [[19.9, .6], [20.5, .4], [21, .75], [22, .75], [22.9, 0]], TRIM, s * (pw / 2 - 1.3), F + 1.4);
  // (the piers between the arches, and the wall over them)
  for (const s of [-1, 1]) { kit.block(s * step / 2, (v + wall) / 2, step - w, wall - v + .8); kit.block(s * (pw / 2 - (step - w) / 4), (v + wall) / 2, (step - w) / 2, wall - v + .8); }
  solidBody(rect(pw, wall - F + 1.4, 0, (F + wall) / 2 + 1.1), G + 19.9, G + 8);
}
// Eight square pillars under a plain stepped block, the scales before it
function pillaredFront(kit, draw, o) {
  const { front: F, solidBody } = kit, { near, rect, slab, box, solid } = draw, { pw, wall } = o, n = pw > 16 ? 8 : 6, step = (pw + .4) / n;
  porch(kit, draw, o, n, step);
  for (let k = 0; k < n; k++) {
    const u = (k + .5 - n / 2) * step, p = kit.at(u, F + 1);
    box(u, (PLINTH + ORDER) / 2, F + 1, 1.05, ORDER - PLINTH, 1.05, TRIM); kit.c.post(p.x, p.s, .7);
    if (near) { box(u, PLINTH + .25, F + 1, 1.45, .5, 1.45, TRIM); box(u, ORDER - .2, F + 1, 1.45, .4, 1.45, TRIM); }
  }
  slab(rect(pw + .6, wall - F + 1, 0, (F + wall) / 2 - .3), ORDER, EAVES - .3, TRIM, null); slab(rect(pw + 1.8, wall - F + 1.6, 0, (F + wall) / 2 - .6), EAVES - .3, EAVES + .1, TRIM);
  const block = rect(pw - 3, 5.4, 0, F + 3.7);
  solid(block, EAVES + .1, 18.6, STONE, null); slab(rect(pw - 2.4, 6, 0, F + 3.7), 18.6, 19, TRIM); solid(rect(pw - 7, 4, 0, F + 3.7), 19, 20, STONE, TRIM);
  scales(draw, EAVES + .2, F + .86, 1.35);
  solidBody(rect(pw + .4, wall - F + 1, 0, (F + wall) / 2), G + EAVES + .1, G + ORDER); solidBody(block, G + 19, G + ORDER); solidBody(rect(pw - 7, 4, 0, F + 3.7), G + 20, G + 19);
}

// A great round dome on a drum ringed with columns, gilded ribs down it and a lantern on top
function roundDome(kit, draw, { v, depth }, pavilions) {
  const { near, solid, slab, ngon, rect, stack, side, column, box, pane, poly } = draw, { solidBody } = kit, r = Math.min(depth * .32, 9.2), a = 2 * r + 2.8, turn = Math.PI / 8;
  const drum = s => ngon(16, r + s, 0, v), eight = s => ngon(8, s, 0, v);
  for (const p of pavilions) {
    solid(p.ring(-.1), EAVES + .1, EAVES + 2, STONE, null); slab(p.ring(.35), EAVES + 2, EAVES + 2.4, TRIM);
    const cap = [s => rect(2 * s, 2 * s, p.u, p.v), [[EAVES + 2.4, 4.6], [EAVES + 5.3, 0]]];
    stack(...cap, LEAD2, p.u, p.v); draw.domed(...cap);
    if (near) box(p.u, EAVES + 5.6, p.v, .62, .8, .62, GOLD);
    p.tiers = [[0, EAVES + 2.4]];
  }
  // (a square attic with a low window or two to a side)
  const attic = rect(a, a, 0, v);
  solid(attic, EAVES, 20.6, STONE, null); slab(rect(a + 1.1, a + 1.1, 0, v), 20.6, 21.4, TRIM);
  for (let i = 0; i < 4; i++) for (const o of [-6.4, -3.2, 0, 3.2, 6.4]) pane(side(attic, i), o, 18.6, 1.7, 1.7, { bare: true });
  solid(drum(1.3), 21.4, 22.6, STONE, TRIM); solid(drum(-.5), 22.6, 31.2, STONE, null);
  for (let i = 0; i < 16; i++) {
    const t = i * turn;
    pane(side(drum(-.5), i), 0, 26.9, 1.5, 5.6, { bare: true, light: 2 });
    column(Math.cos(t) * (r + .6), v + Math.sin(t) * (r + .6), .52, 22.6, 31.2, TRIM, 6);
  }
  slab(drum(1.35), 31.2, 32.6, TRIM);
  solid(drum(0), 32.6, 35.6, STONE, null); slab(drum(.5), 35.6, 36.3, TRIM);
  const curve = [[36.3, 1], [39.8, .965], [43.2, .86], [46.2, .68], [48.6, .45], [50, .26]];
  stack(s => ngon(16, r * s, 0, v), curve, LEAD);
  for (let i = 0; i < 16; i += 2) for (let k = 0; k < curve.length - 1; k++) {
    const t = (i + .5) * turn, on = ([y, s], out, across) => [Math.cos(t) * (r * s + out) - Math.sin(t) * across, y, v + Math.sin(t) * (r * s + out) + Math.cos(t) * across];
    // (flat from afar, and wide enough to be kept there)
    if (!near) poly([on(curve[k], .1, -.42), on(curve[k], .1, .42), on(curve[k + 1], .1, .42), on(curve[k + 1], .1, -.42)], GOLD, [Math.cos(t), .3, Math.sin(t)]);
    else for (const s of [-1, 1]) poly([on(curve[k], -.05, s * .32), on(curve[k + 1], -.05, s * .32), on(curve[k + 1], .3, 0), on(curve[k], .3, 0)], GOLD, [Math.cos(t) - Math.sin(t) * s * 1.2, .3, Math.sin(t) + Math.cos(t) * s * 1.2]);
  }
  // The lantern
  slab(eight(3), 49.8, 50.6, GOLD); solid(eight(1.7), 50.6, 55.4, TRIM, null);
  for (let i = 0; i < 8; i++) side(eight(1.7), i).add(0, G + 52.9, .06, .85, 3.3, .1, LANTERN, 'lit');
  slab(eight(2.35), 55.4, 56, TRIM);
  stack(eight, [[56, 2], [57.4, 1.65], [58.6, .6], [59.6, .3]], LEAD);
  stack(eight, [[59.4, .3], [60.2, .85], [61, .85], [61.8, 0]], GOLD, 0, v);
  box(0, 62.6, v, .26, 2, .26, GOLD);
  solidBody(attic, G + 21.4); solidBody(drum(1.35), G + 32.6); solidBody(drum(.2), G + 36.3); draw.domed(s => ngon(16, r * s, 0, v), curve); solidBody(eight(3), G + 50.6); solidBody(eight(1.75), G + 58);
  return 63.6;
}
// A square slate dome with stone ribs up its corners and a dormer in each
// side, a kiosk on the platform at its top
function squareDome(kit, draw, { v }, pavilions) {
  const { near, solid, slab, rect, stack, side, box, pane, pitched, poly } = draw, { solidBody } = kit, square = r => rect(2 * r, 2 * r, 0, v);
  for (const p of pavilions) {
    // (steep French roofs on the pavilions)
    const ring = s => rect(2 * s, 2 * s, p.u, p.v), roof = [[EAVES + .1, 4.75], [EAVES + 4.9, 3.2]];
    stack(ring, roof, SLATE); draw.domed(ring, roof); slab(ring(3.5), EAVES + 4.9, EAVES + 5.3, TRIM); solid(ring(2.6), EAVES + 5.3, EAVES + 5.9, SLATE);
    if (near) for (const i of p.out) {
      const f = side(ring(4.75), i);
      f.add(0, G + EAVES + 1.65, -.5, 2.1, 3, 1.2, TRIM); f.add(0, G + EAVES + 1.6, .13, 1.2, 1.9, .1, PANE, 'glass'); f.add(0, G + EAVES + 3.3, -.4, 2.6, .35, 1.7, SLATE);
    }
    p.tiers = [[0, EAVES + .1], [-1.2, EAVES + 5.3], [-2.1, EAVES + 5.9]];
  }
  const hall = square(11);
  solid(hall, EAVES, 24, STONE, null); slab(square(12), 24, 25.2, TRIM);
  for (let i = 0; i < 4; i++) {
    const f = side(hall, i);
    for (const o of [-6.4, 0, 6.4]) pane(f, o, 19.9, 2.5, 5.8, { rise: 1.25, bars: 2, light: 2, band: .4 });
    if (near) for (const o of [-9.9, -3.2, 3.2, 9.9]) f.add(o, G + 20.2, .15, 1.2, 7.6, .4, TRIM);
  }
  const curve = [[25.2, 10.8], [30, 10.4], [35, 9.2], [39.5, 7.1], [43, 4.5]];
  stack(square, curve, SLATE);
  for (const [a, b] of CORNERS) for (let k = 0; k < 4; k++) {
    // (each rib turns the corner: its two faces out, and their edges close to)
    const [y0, r0] = curve[k], [y1, r1] = curve[k + 1], e = .16, w = 1.1;
    const at = (y, r, i, o) => { const m = r + o - i; return [m, r + o, y]; };
    for (const flip of [0, 1]) {
      const point = (y, r, i, o) => { const [m, n] = at(y, r, i, o); return flip ? [a * n, y, v + b * m] : [a * m, y, v + b * n]; }, out = flip ? [a, .2, 0] : [0, .2, b];
      poly([point(y0, r0, 0, e), point(y0, r0, w, e), point(y1, r1, w, e), point(y1, r1, 0, e)], TRIM, out);
      if (near) poly([point(y0, r0, w, e), point(y0, r0, w, -.1), point(y1, r1, w, -.1), point(y1, r1, w, e)], TRIM, flip ? [0, 0, -b] : [-a, 0, 0]);
    }
  }
  for (const [a, b, i] of [[0, -1, 0], [1, 0, 1], [0, 1, 2], [-1, 0, 3]]) {
    const u = a * 10, w = v + b * 10, ring = rect(a ? 2.8 : 4, a ? 4 : 2.8, u, w), f = side(ring, i);
    solid(ring, 25.2, 30, STONE, null); solidBody(ring, G + 31); pane(f, 0, 27.7, 1.9, 3.2, { rise: .95, light: 2 });
    pitched({ u, v: w, w: a ? 2.8 : 4, d: a ? 4 : 2.8, y: 30, rise: 1.6, colour: SLATE, wall: STONE, axis: a ? 'u' : 'v', over: .4, verge: .35, thick: .35, gables: [a < 0 || b < 0, a > 0 || b > 0] });
  }
  slab(square(5.3), 43, 43.8, TRIM); solid(square(4.7), 43.8, 44.8, TRIM);
  for (const [a, b] of CORNERS) {
    stack(r => rect(2 * r, 2 * r, a * 4.2, v + b * 4.2), [[44.8, .42], [46, .42], [47.2, 0]], GOLD, a * 4.2, v + b * 4.2);
    box(a * 1.75, 47.4, v + b * 1.75, .8, 5.2, .8, TRIM);
  }
  solid(square(1.1), 44.8, 50, '#d8cbaf', null);
  for (let i = 0; i < 4; i++) side(square(1.1), i).add(0, G + 47.6, .06, 1.4, 3.8, .1, LANTERN, 'lit');
  slab(square(2.7), 50, 50.7, TRIM);
  stack(square, [[50.7, 2.4], [52.6, 1.9], [54.4, .8], [57, 0]], SLATE, 0, v); box(0, 57.7, v, .28, 2.6, .28, GOLD);
  solidBody(square(12), G + 25.2, G + EAVES); draw.domed(square, curve); solidBody(square(5.3), G + 43.8); solidBody(square(4.7), G + 44.8); solidBody(square(2.5), G + 53);
  return 59;
}
// A square temple ringed with columns, under a stepped copper pyramid
function steppedTomb(kit, draw, { v }, pavilions) {
  const { near, solid, slab, rect, ngon, stack, side, column, pane } = draw, { solidBody } = kit, square = r => rect(2 * r, 2 * r, 0, v), DARK = '#55837a';
  for (const p of pavilions) {
    solid(p.ring(-.1), EAVES + .1, EAVES + 1.6, STONE, null); slab(p.ring(.3), EAVES + 1.6, EAVES + 2, TRIM);
    for (let k = 0; k < 3; k++) solid(p.ring(-.7 - k * 1.25), EAVES + 2 + k * 1.1, EAVES + 3.1 + k * 1.1, k % 2 ? COPPER : DARK);
    p.tiers = [[0, EAVES + 2], [-.7, EAVES + 3.1], [-1.95, EAVES + 4.2], [-3.2, EAVES + 5.3]];
  }
  const attic = square(11);
  solid(attic, EAVES, 20, STONE, null); slab(square(11.6), 20, 20.8, TRIM);
  for (let i = 0; i < 4; i++) for (const o of [-6.6, -3.3, 0, 3.3, 6.6]) pane(side(attic, i), o, 18.3, 1.7, 1.6, { bare: true });
  if (near) solid(square(10.9), 20.8, 21.3, TRIM);
  solid(square(10.4), near ? 21.3 : 20.8, 21.8, TRIM);
  const cella = square(7.6);
  solid(cella, 21.8, 32.6, '#cdbf9f', null);
  for (let i = 0; i < 4; i++) for (const o of [-4.7, -1.57, 1.57, 4.7]) side(cella, i).add(o, G + 27, .06, 1.3, 7.6, .1, LANTERN, 'lit');
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) {
    const o = -9.4 + i * 9.4 / 3;
    column(o, v + s * 9.4, .6, 21.8, 32.6, TRIM, 6); if (i && i < 6) column(s * 9.4, v + o, .6, 21.8, 32.6, TRIM, 6);
  }
  if (near) slab(square(10.2), 32.6, 33.8, TRIM, null);
  slab(square(near ? 10.7 : 10.6), near ? 33.8 : 32.6, 35.4, TRIM);
  const STEPS = 8, first = 9.9, run = 1;
  for (let k = 0; k < STEPS; k++) solid(square(first - k * run), 35.4 + k * 1.45, 36.85 + k * 1.45, k % 2 ? COPPER : DARK);
  slab(square(2.3), 47, 48.8, TRIM);
  stack(r => ngon(8, r, 0, v), [[48.8, 1], [49.6, .8], [50.8, 1.7], [52.4, 1.9], [53.4, 1.2], [54, 1.45], [54.6, .6], [57, 0]], GOLD, 0, v);
  solidBody(attic, G + 20.8); solidBody(square(10.4), G + 35.4);
  for (let k = 0; k < STEPS; k++) solidBody(square(first - k * run), G + 35.4 + (k + 1) * 1.45);
  solidBody(square(2.3), G + 48.8); solidBody(ngon(8, 1.7, 0, v), G + 53.4);
  return 57;
}

// ---- The university: ranges of rooms round a court, a cloister along its
// back, and a gate tower over the way in with an open crown (0), a bell cap
// (1) or a tall octagon ringed with pinnacles (2)
const COLLEGE = [
  { wall: '#d8c49a', trim: '#eee3c8', roof: SLATE, base: '#b9a57c', pointed: true },
  { wall: '#d8ccb0', trim: '#efe7d3', roof: '#6d7f7d', base: '#aba38d' },
  { wall: '#b06a53', trim: '#ead9bb', roof: '#59636b', base: '#8d5443' },
];
const TOWER = 10, RANGE = 9, WALLS = 10.6, RISE = 6;
function* buildCollege(kit) {
  const { W, D, front: F, variant, solidBody, c, at } = kit, draw = drafting(kit), look = COLLEGE[variant], { wall, trim, roof, base } = look;
  const { near, rect, solid, slab, side, pane, door, box, poly, stack, pitched, housed, surround, on } = draw, stepped = variant === 2, castle = variant === 1;
  const wing = W / 2 - RANGE / 2, v0 = F + .4, inner = W / 2 - RANGE, start = F + .8, walls = castle ? 11.6 : WALLS;
  const lawn = { from: start + RANGE - .4, to: D / 2 - 4 };
  // The ranges' walls and roofs: one either side of the tower, and two back
  // from the street to the cloister
  const ranges = [-1, 1].flatMap(s => [
    { s, u: s * (inner + TOWER / 2) / 2, v: start + (RANGE - .4) / 2, w: inner - TOWER / 2 + .8, d: RANGE - .4, axis: 'u', gables: [0, 0] },
    { s, u: s * wing, v: (v0 + D / 2) / 2, w: RANGE, d: D / 2 - v0, axis: 'v', gables: [1, 1] },
  ]);
  for (const r of ranges) {
    const ring = out => rect(r.w + 2 * out, r.d + 2 * out, r.u, r.v), long = r.axis === 'v';
    if (near) { solid(ring(.22), 0, .9, base); solid(ring(.12), 5.1, 5.45, trim, trim, true); }
    solid(ring(0), 0, walls, wall, castle ? roof : null);
    if (castle) {
      // (battlements, and a low lead roof behind them)
      slab(ring(.16), walls - .9, walls - .5, trim);
      if (long) hipped(kit.bodies, ring(-1.1), G + walls, 2.1, roof); else pitched({ ...r, d: r.d - 2.2, y: walls, rise: 2.1, colour: roof, wall, over: 0, thick: .02, edge: roof });
      const row = (length, put) => { const n = Math.max(2, Math.round(length / 3.2)); for (let k = 0; k < n; k++) put((k + .5 - n / 2) * length / n); };
      if (near) {
        for (const e of [-1, 1]) if (long) row(r.d - .6, o => box(r.u + e * (r.w / 2 - .3), walls + .5, r.v + o, .6, 1, 1.7, wall)); else row(r.w - 1, o => box(r.u + o, walls + .5, r.v + e * (r.d / 2 - .3), 1.7, 1, .6, wall));
        if (long) for (const e of [-1, 1]) row(r.w, o => box(r.u + o, walls + .5, r.v + e * (r.d / 2 - .3), 1.6, 1, .6, wall));
      }
    } else pitched({ ...r, y: walls, rise: RISE, colour: roof, wall, over: .45, verge: stepped ? 0 : .25, thick: .32, edge: trim });
    const made = solidBody(ring(0), G + walls);
    if (castle && long) draw.domed(q => rect(2 * q, r.d - r.w + 2 * q, r.u, r.v), [[walls, r.w / 2 - 1.1], [walls + 2.1, 0]]);
    else draw.ridge(made, { ...r, y: walls, rise: castle ? 2.1 : RISE, thick: castle ? 0 : .32 });
    // Their windows, two floors of them, buttressed on the street sides
    for (const i of long ? [1, 3] : [0, 2]) {
      const f = side(ring(0), i), street = long ? (i === 1) === (r.s > 0) : i === 0;
      const from = long ? street ? v0 + 1.2 : lawn.from + .6 : TOWER / 2 + [1.3, 2.1, .8][variant], span = (long ? street ? D / 2 - 1.2 : lawn.to - .4 : inner - .6) - from;
      if (span < 2.4) continue;
      const bays = Math.max(1, Math.round(span / (long ? 4.7 : 3.4)));
      const middle = long ? (from + span / 2 - r.v) * (i === 1 ? 1 : -1) : (r.s * (from + span / 2) - r.u) * (i ? -1 : 1);
      for (let k = 0; k < bays; k++) {
        const o = middle + (k + .5 - bays / 2) * span / bays, stair = !street && long && k === (r.s > 0 ? Math.floor(bays / 2) : Math.floor((bays - 1) / 2));
        if (stair) door(f, o, 0, 1.7, 3.2, { rise: .5, frame: trim });
        else pane(f, o, 3.05, 1.9, 2.5, { bare: !(street && !long), bars: 2, frame: trim, light: (k + i) % 3 ? null : 2 });
        pane(f, o, 7.9, 1.9, 2.5, { bare: !(street && !long), bars: 2, frame: trim, light: (k + i) % 3 === 1 ? 2 : null });
        if (near && street && long && k) { const b = o - span / bays / 2, p = (y, out, e) => [b + e * .4, y, out]; f.add(b, G + 3.4, .4, .8, 6.8, .8, wall); on(f, [p(6.8, .8, -1), p(6.8, .8, 1), p(8.4, 0, 1), p(8.4, 0, -1)], trim); for (const e of [-1, 1]) on(f, e < 0 ? [p(6.8, 0, e), p(6.8, .8, e), p(8.4, 0, e)] : [p(6.8, .8, e), p(6.8, 0, e), p(8.4, 0, e)], wall); }
      }
    }
    yield;
  }
  // The gables at the ends of the two long ranges, each with a great window
  for (const s of [-1, 1]) for (const b of [0, 2]) {
    const v = b ? D / 2 - .3 : v0 - .1, ring = rect(RANGE + .7, 1.5, s * wing, v + (b ? -.25 : .55)), f = side(ring, b), H = walls + 1.2;
    if (!castle) {
      solid(ring, 0, H, wall, trim);
      if (stepped) for (let k = 0; k < 4; k++) { const w = RANGE + .7 - (k + 1) * 1.9, r = rect(w, 1.5, s * wing, v + (b ? -.25 : .55)); solid(r, H + k * 1.55, H + (k + 1) * 1.55, wall, trim); draw.perched(r, H + (k + 1) * 1.55, walls); }
      else { const gable = { u: s * wing, v: v + (b ? -.25 : .55), w: RANGE + .7, d: 1.5, y: H, rise: RISE + .8, thick: .4 }; pitched({ ...gable, colour: trim, wall, over: 0, verge: .12, edge: trim }); housed(gable, walls); }
      if (near) box(s * wing, H + (stepped ? 7.2 : RISE + 2), v + (b ? -.25 : .55), .5, 1.6, .5, trim);
      if (near) solid(rect(RANGE + 1, 1.9, s * wing, v + (b ? -.25 : .55)), 0, .95, base);
    }
    const face = castle ? side(rect(RANGE, D / 2 - v0, s * wing, (v0 + D / 2) / 2), b) : f;
    pane(face, 0, castle ? 7.6 : 8.4, castle ? 3.6 : 3.8, castle ? 4 : 5.6, { rise: castle ? 0 : 1.9, pointed: look.pointed, light: 0, bars: 2, band: .4, deep: .35, frame: trim });
    if (near) for (const o of [-.95, .95]) face.add(o, G + (castle ? 7.6 : 7.9), .15, .14, castle ? 4 : 4.6, 0, trim, 'inlay');
    for (const o of [-1.9, 1.9]) pane(face, o, 2.9, 1.7, 2.4, { bars: 2, frame: trim, light: 2 });
    if (!castle) pane(face, 0, 14.6, 1, 1.7, { bare: true, frame: trim });
  }
  yield;
  // Chimneys, and dormers in the steep roofs
  for (const s of [-1, 1]) {
    const top = castle ? walls + 4.2 : walls + RISE + 2.6;
    for (const [u, v, w, d] of [[s * (TOWER / 2 + (inner - TOWER / 2) * .5), start + 4.3, 2.4, 1.2], [s * wing, F + D * .47, 1.2, 2.4], [s * wing, F + D * .8, 1.2, 2.4]]) {
      draw.perched(rect(w, d, u, v), top, walls);
      if (castle) { solid(rect(w, d, u, v), walls + 1, top, wall, trim); continue; }
      solid(rect(w, d, u, v), walls + RISE - 1, top, stepped ? '#a45f4b' : '#b9a27a', null); if (near) slab(rect(w + .3, d + .3, u, v), top - .5, top - .1, trim);
    }
    if (!castle) for (const v of [F + D * .33, F + D * .62]) for (const e of [-1, 1]) {
      const u = s * wing + e * 2.9;
      if (e !== s && v < lawn.from + 1) continue;
      solid(rect(2.4, 1.9, u, v), walls - .2, walls + 2.7, wall, null);
      pane(side(rect(2.4, 1.9, u, v), e > 0 ? 1 : 3), 0, walls + 1.7, 1, 1.3, { bare: true, frame: trim });
      const dormer = { u, v, w: 2.4, d: 1.9, y: walls + 2.7, rise: 1.1, axis: 'u', thick: .2 };
      pitched({ ...dormer, colour: roof, wall, over: .3, verge: .25, edge: trim, gables: [e < 0, e > 0] }); housed(dormer, walls);
    }
  }
  yield;
  cloister(kit, draw, look, lawn, inner);
  yield;
  // The gate tower, a clear arch through its foot
  const tv = F + TOWER / 2, tower = out => rect(TOWER + 2 * out, TOWER + 2 * out, 0, tv), fronts = [side(tower(0), 0), side(tower(0), 2)], ARCH = 4.8, spring = 3.7, rise = 2.3, OVER = 9.2;
  fronts.forEach((f, k) => {
    surround(f, 0, 0, ARCH, spring, rise, { band: (TOWER - ARCH) / 2, deep: 0, head: OVER - spring - rise, back: -TOWER, colour: wall, reveal: k ? false : base, outer: false, pointed: look.pointed });
    if (near) surround(f, 0, 0, ARCH, spring, rise, { band: .55, deep: .35, head: .45, colour: trim, pointed: look.pointed });
  });
  for (const s of [-1, 1]) poly([[s * TOWER / 2, 0, F], [s * TOWER / 2, 0, F + TOWER], [s * TOWER / 2, OVER, F + TOWER], [s * TOWER / 2, OVER, F]], wall, [s, 0, 0]);
  if (near) { box(0, 5.75, tv, .06, .9, .06, IRON); box(0, 5.35, tv, .7, .1, .7, IRON); }
  kit.beacon(0, G + 4.95, tv, .55, LANTERN); kit.glow(0, F + 2, ARCH, 0); kit.glow(0, F + TOWER + 6, ARCH, 0);
  kit.nameBoard(G + 6.75, G + 8.9, 6.4);
  // (an oriel over the arch, on a corbel, before and behind)
  fronts.forEach((f, k) => {
    const v = k ? F + TOWER + .1 : F - .1, out = k ? 1 : -1, bay = (w, d) => k ? [[-w, v - .4], [-w, v], [-w * .62, v + d], [w * .62, v + d], [w, v], [w, v - .4]] : [[-w, v + .4], [-w, v], [-w * .62, v - d], [w * .62, v - d], [w, v], [w, v + .4]];
    const ring = (w, d) => bay(w, d).map(([u, y]) => draw.P(u, y));
    if (near) loft(kit.bodies, ring(1.1, .2), G + 9.8, ring(2, 1.2), G + 10.8, trim);
    solid(ring(2, 1.2), 10.8, 15, trim, null);
    stack(r => ring(2 * r, 1.2 * r), [[15, 1.12], [16.2, .5]], roof);
    pane(side(rect(2.6, 1, 0, v + out * .7), k ? 2 : 0), 0, 13, 2, 3, { bare: true, light: 0, bars: 2, frame: trim });
  });
  for (const u of [-(TOWER + ARCH) / 4, (TOWER + ARCH) / 4]) solidBody(rect((TOWER - ARCH) / 2, TOWER, u, tv), G + OVER);
  yield;
  kit.record([openCrown, bellCap, pinnacles][variant](kit, draw, look, tv, tower, OVER));
  // The court: a lawn in four, walks between, and one great tree in the middle
  const cw = inner - 1.8, cv = (lawn.from + lawn.to) / 2, cd = (lawn.to - lawn.from) / 2 - 1.8, R = 3.2;
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const corner = [[1.4, R], [R * .72, R * .72], [R, 1.4], [cw, 1.4], [cw, cd], [1.4, cd]].map(([u, v]) => { const p = at(a * u, cv + b * v); return [p.x, p.s]; });
    c.polygon(corner, G + .1, .06, '#84a063');
  }
  const middle = at(0, cv); c.polygon(Array.from({ length: 10 }, (_, k) => { const p = at(Math.cos(k * Math.PI / 5) * 1.5, cv + Math.sin(k * Math.PI / 5) * 1.5); return [p.x, p.s]; }), G + .1, .06, '#5b4a3a');
  c.tree(middle.x, middle.s, Math.min(10.5, cw * .8));
  // (a bench either side of the arch, its back to the range)
  if (near && inner > 10) for (const s of [-1, 1]) {
    const p = at(s * (TOWER / 2 + 3.6), lawn.from + .8), item = c.prop?.('bench', p.x, p.s, kit.along - Math.PI / 2, G + .07);
    if (!item) continue;
    c.rigid(p.x, p.s, () => c.solid(p.x, p.s, 2, .7), itemFrame(c.start + p.s, c.east + p.x, kit.along));
    c.knockable?.([item], [{ kind: 'bench', geometry: cityAssets.bench }]);
  }
}
// The cloister that closes the court: arches to the lane behind, posts to the
// lawn, and a gabled way out in the middle
function cloister(kit, { near, rect, solid, slab, side, pitched, ridge, housed, surround, box }, { wall, trim, roof, pointed }, lawn, inner) {
  const { D, solidBody, block } = kit, back = D / 2 - .5, front = lawn.to + .4, mid = (front + back) / 2, n = Math.max(3, Math.round(inner * 2 / 4.4) | 1), step = inner * 2 / n, top = 4.5, w = step - 1.1;
  const out = side(rect(inner * 2, 1, 0, back - .5), 2), into = side(rect(inner * 2, 1, 0, back - .05), 0);
  for (let k = 0; k <= n; k++) {
    const u = (k - n / 2) * step, end = k === 0 || k === n;
    if (near) { box(u, top / 2 - .2, front, .6, top - .4, .6, trim); box(u, .3, front, .9, .6, .9, trim); }
    else solid(rect(.8, .8, u, front), 0, top, trim, null);
    if (!near) solid(rect(1.1, .55, u, back - .27), 0, top, wall, null);
    if (!end) { block(u, front, .6, .6); block(u, back - .27, 1.1, .6); }
    if (k === n || !near) continue;
    const o = u + step / 2, arch = { band: .55, deep: 0, head: top - 2.5 - w * .36, colour: wall, outer: false, pointed };
    surround(out, -o, 0, w, 2.5, w * .36, { ...arch, back: -.55, reveal: trim }); surround(into, o, 0, w, 2.5, w * .36, { ...arch, reveal: false });
  }
  if (near) slab(rect(inner * 2, .7, 0, front), top - .5, top, trim, null); else { solid(rect(inner * 2, .8, 0, front), top - 1, top, trim, null); solid(rect(inner * 2, .8, 0, back - .4), top - 1, top, wall, null); }
  const range = { u: 0, v: mid, w: inner * 2, d: back - front + .5, y: top, rise: 1.8, axis: 'u', thick: .25 };
  pitched({ ...range, colour: roof, wall, over: .35, verge: 0, edge: trim, gables: [0, 0] });
  // (the gable over the middle arch)
  const gable = { u: 0, v: mid + .2, w: step + .6, d: back - front + 1.1, y: top, rise: 2.4 };
  pitched({ ...gable, colour: roof, wall, over: .25, verge: .2, edge: trim }); housed(gable, 3.2);
  ridge(solidBody(rect(inner * 2, back - front + .6, 0, mid), G + top, G + 3.2), range);
}
// The tower's walls over its arch, up to `H`, with bands round it
function shaft(kit, { near, solid, slab, side, pane }, { wall, trim, pointed }, tower, over, H, belfry) {
  solid(tower(0), over, H, wall, null);
  if (near) for (const y of [over, 16.8]) slab(tower(.25), y, y + .45, trim);
  // (`belfry` is the height of its louvered openings, two a side)
  if (belfry) for (let i = 0; i < 4; i++) for (const o of [-1.75, 1.75]) {
    const f = side(tower(0), i);
    pane(f, o, belfry, 1.7, 6.2, { rise: .85, pointed, frame: trim, glass: '#3f4a4d', light: 2 });
    if (near) for (const y of [-2.2, -1, .2, 1.4]) f.add(o, G + belfry + y, .13, 1.7, .22, 0, wall, 'inlay');
  }
}
// Four ribs that spring from the corners and meet under a lantern, sky between them
function openCrown(kit, draw, look, tv, tower, over) {
  const { near, ngon, solid, slab, stack, side, box, P } = draw, { wall, trim } = look, { solidBody } = kit, H = 30, eight = r => ngon(8, r, 0, tv), T = TOWER / 2;
  shaft(kit, draw, look, tower, over, H, 23.4);
  slab(tower(.35), H - .4, H + .3, trim); solid(tower(.1), H + .3, H + 1.5, wall, DECK);
  if (near) for (const [a, b] of CORNERS) for (const o of [1.3, 3]) { box(a * o, H + 1.9, tv + b * (T - .25), 1, .8, .6, trim); box(a * (T - .25), H + 1.9, tv + b * o, .6, .8, 1, trim); }
  for (const [a, b] of CORNERS) {
    const u = a * (T - .1), v = tv + b * (T - .1), turret = r => ngon(8, r, u, v);
    solid(turret(1.35), 0, H + 4.6, wall, null); if (near) { solid(turret(1.6), 0, 1, look.base, trim); for (const y of [over, 16.8]) slab(turret(1.55), y, y + .45, trim); }
    slab(turret(1.65), H + 4.4, H + 5, trim); stack(turret, [[H + 5, 1.4], [H + 9.6, 0]], trim, u, v); box(u, H + 9.7, v, .5, .8, .5, GOLD);
    solidBody(turret(1.35), G + H + 5);
    // (each rib set diagonally, tapering as it climbs)
    const arc = [[4.3, H + 1.3], [3.9, H + 5.4], [3, H + 9], [1.2, H + 11.6]], rib = (r, y) => { const w = .74, q = Math.SQRT1_2; return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const x = i * w, z = j * w; return P(a * r + (x - z) * q, tv + b * r + (x + z) * q); }); };
    for (let i = 0; i < 3; i++) loft(kit.bodies, rib(arc[i][0]), G + arc[i][1], rib(arc[i + 1][0]), G + arc[i + 1][1], look.base);
  }
  if (near) draw.cap(eight(1.3), H + 9.8, trim, false);
  loft(kit.bodies, eight(1.3), G + H + 9.8, eight(2.2), G + H + 11.6, trim); solid(eight(2.2), H + 11.6, H + 12.4, trim);
  solid(eight(1.45), H + 12.4, H + 16.8, wall, null);
  for (let i = 0; i < 8; i++) side(eight(1.45), i).add(0, G + H + 14.6, .06, .8, 3.2, .1, LANTERN, 'lit');
  slab(eight(2.05), H + 16.8, H + 17.4, trim); stack(eight, [[H + 17.4, 1.8], [H + 24.4, 0]], SLATE, 0, tv);
  stack(eight, [[H + 23.4, .2], [H + 24, .6], [H + 24.6, .6], [H + 25.2, 0]], GOLD, 0, tv); box(0, H + 26.2, tv, .24, 2.4, .24, GOLD); if (near) box(.55, H + 26.8, tv, 1.1, .6, .1, GOLD);
  solidBody(tower(0), G + H + 1.5, G + over); solidBody(eight(2.2), G + H + 12.4, G + H + 9); solidBody(eight(1.6), G + H + 21, G + H + 9);
  return H + 27.4;
}
// A tower with a clock between two capped turrets, and on it an octagon of
// tall lit windows under a great copper bell
function bellCap(kit, draw, look, tv, tower, over) {
  const { near, ngon, solid, slab, stack, side, pane, box } = draw, { wall, trim } = look, { solidBody, W, D, front: F, c, at } = kit, H = 22.4, T = TOWER / 2, eight = r => ngon(8, r, 0, tv);
  shaft(kit, draw, look, tower, over, H, 0);
  if (near) for (const [v, yaw] of [[F - .04, kit.facing], [F + TOWER + .04, kit.facing + Math.PI]]) { const p = at(0, v); clock(c, p.x, G + 19.6, p.s, 3.6, yaw); }
  for (let i = 1; i < 4; i += 2) pane(side(tower(0), i), 0, 14, 1.8, 3.4, { bare: true, bars: 2, frame: trim });
  slab(tower(.45), H - .5, H + .3, trim); solid(tower(-.2), H + .3, H + 1.2, wall, DECK);
  // (turrets up both sides of the front, and at the ends of the ranges)
  for (const s of [-1, 1]) {
    for (const [u, v, r, top, cap] of [[s * (T + .2), F + .5, 1.8, H + 2.4, 6.6], [s * (T - .1), F + TOWER - .3, 1.4, H + 1.6, 5.2], [s * (W / 2 - .3), F + .8, 1.5, 14.4, 5], [s * (W / 2 - .3), D / 2 - .6, 1.5, 14.4, 5]]) {
      const ring = k => ngon(8, k, u, v);
      solid(ring(r), 0, top, wall, null); if (near) { solid(ring(r + .22), 0, 1, look.base, trim); slab(ring(r + .18), top - 3.4, top - 3, trim); }
      if (near) slab(ring(r + .3), top - .1, top + .5, trim);
      stack(ring, [[top + (near ? .5 : 0), r + .1], ...near ? [[top + .5 + cap * .24, r * .92]] : [], [top + .5 + cap * .46, r * .5], [top + .5 + cap, 0]], COPPER, u, v);
      if (near) box(u, top + cap + .6, v, .34, .7, .34, GOLD);
      solidBody(ring(r), G + top + .5);
    }
  }
  solid(eight(5), H + 1.2, H + 10.6, wall, null);
  if (near) solid(eight(5.25), H + 1.2, H + 2.2, trim);
  for (let i = 0; i < 8; i++) {
    const f = side(eight(5), i);
    if (near || i % 2) pane(f, 0, H + 6.3, 1.9, 6.2, { rise: .95, frame: trim, light: 0, bars: 2, band: .3 }); else f.add(0, G + H + 6.3, .12, 1.9, 6, .1, LANTERN, 'lit');
    if (near) { const t = i * Math.PI / 4 + Math.PI / 8; box(Math.cos(t) * 5, H + 12.3, tv + Math.sin(t) * 5, .7, 1.9, .7, trim); }
  }
  slab(eight(5.6), H + 10.6, H + 11.4, trim);
  const bell = [[H + 11.4, 5], [H + 14, 4.75], [H + 16.4, 3.9], [H + 18.4, 2.6], [H + 20, 1.75], [H + 21.4, 1.4]];
  stack(eight, bell, COPPER); draw.domed(eight, bell, over);
  slab(eight(1.95), H + 21.2, H + 21.8, trim); solid(eight(1.1), H + 21.8, H + 24.8, trim, null);
  for (let i = 0; i < 8; i += 2) side(eight(1.1), i).add(0, G + H + 23.3, .06, .62, 2.1, .1, LANTERN, 'lit');
  slab(eight(1.75), H + 24.8, H + 25.3, trim); stack(eight, [[H + 25.3, 1.55], [H + 26.5, 1.1], [H + 29.4, 0]], COPPER, 0, tv);
  stack(eight, [[H + 28.6, .2], [H + 29.1, .5], [H + 29.6, .5], [H + 30.1, 0]], GOLD, 0, tv); box(0, H + 31, tv, .22, 2.2, .22, GOLD);
  solidBody(tower(0), G + H + 1.2, G + over); solidBody(eight(5.1), G + H + 11.4, G + over); solidBody(eight(1.7), G + H + 28, G + over);
  return H + 32.1;
}
// Corner piers with pinnacles, and between them a tall octagon of eight open
// piers, each with a pinnacle of its own
function pinnacles(kit, draw, look, tv, tower, over) {
  const { near, rect, ngon, solid, slab, stack, side, box, P } = draw, { trim, wall } = look, { solidBody } = kit, H = 28, T = TOWER / 2, eight = r => ngon(8, r, 0, tv);
  shaft(kit, draw, look, tower, over, H, 22.2);
  slab(tower(.3), H - .4, H + .3, trim); solid(tower(0), H + .3, H + 1.4, wall, DECK);
  for (const [a, b] of CORNERS) {
    const u = a * (T - .35), v = tv + b * (T - .35), pier = r => rect(2 * r, 2 * r, u, v);
    solid(pier(.95), 0, H + 3.4, trim, null); if (near) solid(pier(1.2), 0, 1.1, look.base, trim);
    slab(pier(1.2), H + 3.4, H + 4, trim); stack(pier, [[H + 4, .85], [H + 9.4, 0]], trim, u, v);
    if (near) box(u, H + 9.3, v, .4, .7, .4, GOLD);
    solidBody(pier(.95), G + H + 4);
  }
  const lean = (w, u, v, t) => CORNERS.map(([i, j]) => P(u + (i * Math.cos(t) - j * Math.sin(t)) * w, v + (i * Math.sin(t) + j * Math.cos(t)) * w));
  for (let i = 0; i < 8; i++) {
    const t = (i + .5) * Math.PI / 4, u = Math.cos(t) * 3.7, v = tv + Math.sin(t) * 3.7;
    solid(lean(.62, u, v, t), H + 1.4, H + 15.8, wall, null);
    if (near) solid(lean(.74, u, v, t), H + 15.8, H + 16.3, trim, null);
    stack(r => lean(r, u, v, t), [[H + (near ? 16.3 : 15.8), .66], [H + 20.6, 0]], trim, u, v);
  }
  solid(eight(3.2), H + 1.4, H + 2.4, wall, trim);
  // (a lit lantern hung in the open stage)
  solid(eight(1.15), H + 2.4, H + 7.4, trim, null); for (let i = 0; i < 8; i += near ? 1 : 2) side(eight(1.15), i).add(0, G + H + 4.9, .06, .62, 3.6, .1, LANTERN, 'lit');
  slab(eight(4.15), H + 7.4, H + 8.6, trim); slab(eight(4.25), H + 14.2, H + 15.8, trim);
  stack(eight, [[H + 15.8, 3], [H + 24, 0]], SLATE, 0, tv); box(0, H + 24.6, tv, .26, 2.6, .26, GOLD); if (near) box(0, H + 24.2, tv, .7, .7, .7, GOLD);
  solidBody(tower(0), G + H + 1.4, G + over); solidBody(eight(4.2), G + H + 15.8, G + over); draw.domed(eight, [[H + 15.8, 3], [H + 24, 0]], over);
  return H + 25.9;
}

// ---- The opera house: foyers, a round hall under a broad roof and behind it
// the tall stage house, where the scenery hangs. Columns and a gable with a
// lyre on it (0), a glass front under a wide flat roof (1), or a brick
// rotunda under glass (2)
const ZINC = '#7d929b', ROSE = '#c08f78', GLAZING = ['#7f9fa6', '#8fb0b4', '#718f98'];
// A gilded lyre standing at (u, y, v)
function lyre({ near, beam, box }, u, y, v, k = 1) {
  const arm = [[.35, .3], [1.05, 1.25], [.75, 2.4], [1.15, 3.2]];
  box(u, y + .2 * k, v, 1.7 * k, .4 * k, .7 * k, GOLD);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) beam([u + s * arm[i][0] * k, y + arm[i][1] * k, v], [u + s * arm[i + 1][0] * k, y + arm[i + 1][1] * k, v], .34 * k, GOLD);
  beam([u - .9 * k, y + 2.65 * k, v], [u + .9 * k, y + 2.65 * k, v], .26 * k, GOLD);
  if (near) for (const o of [-.35, 0, .35]) beam([u + o * k, y + .4 * k, v], [u + o * k, y + 2.65 * k, v], .08 * k, GOLD);
}
// The way in for the scenery and the players, at the back
function stageDoors(kit, { near, side, pane, door }, ring, trim, wide) {
  const f = side(ring, 2);
  if (!near) { f.add(-wide * .22, G + 3.2, .1, 4.8, 6, .1, '#6d807c', 'solid', true); return; }
  f.add(-wide * .22, G + 3.3, .14, 5.4, 6.6, .28, trim); f.add(-wide * .22, G + 3.05, .3, 4.6, 6.1, .12, '#6d807c');
  for (const y of [1.2, 2.4, 3.6, 4.8]) f.add(-wide * .22, G + y, .4, 4.6, .12, 0, '#8fa19c', 'inlay');
  door(f, wide * .2, 0, 1.8, 3.1, { frame: trim }); f.add(wide * .2, G + 3.75, .6, 3.2, .25, 1.3, trim);
  for (const o of [.02, .36]) pane(f, wide * o, 3, 1.6, 2.2, { bare: true, bars: 2, frame: trim });
}
// Glazed double doors and a fanlight in oak, filling the back of an arch `w` wide from y0 to y1
function archDoors({ near }, f, o, y0, w, y1, out) {
  const y = (y0 + y1) / 2, h = y1 - y0, OAK = '#86603f';
  f.add(o, G + y, out, w, h, .1, nightLit('#5c7078', 0), 'glass');
  if (!near) return;
  for (const [e, t] of [[-1, .16], [-.5, .12], [0, .26], [.5, .12], [1, .16]]) f.add(o + e * (w - .16) / 2, G + y, out + .06, t, h, 0, OAK, 'inlay');
  f.add(o, G + y0 + 2.9, out + .1, w, .34, .12, OAK); f.add(o, G + y0 + .28, out + .07, w, .56, 0, OAK, 'inlay');
}
// Glazed lanterns over the workshops either side of a stage house
function skylights({ rect, solid, pitched, housed }, s0, v, y, d, trim) {
  for (const s of [-1, 1]) {
    const light = { u: s * s0, v, w: 3, d, y: y + .7, rise: 1.1, thick: .1 };
    solid(rect(3, d, s * s0, v), y, y + .7, trim, null);
    pitched({ ...light, colour: '#6f939d', wall: trim, over: .15, verge: .15 }); housed(light, y);
  }
}
function* buildOpera(kit) {
  kit.record(yield* [grandOpera, lyricTheater, rotunda][kit.variant](kit, drafting(kit), Math.min(kit.W, 38)));
}
// Rows of tall windows round a wing's sides
function wingWindows({ side, pane }, ring, sides, from, trim, rows, light = null, step = 4.6) {
  for (const i of sides) {
    const f = side(ring, i), n = Math.max(1, Math.floor((f.span - from * 2) / step));
    for (let k = 0; k < n; k++) for (const [y, w, h, options] of rows) pane(f, (k + .5 - n / 2) * (f.span - from * 2) / n, y, w, h, { bare: true, frame: trim, light, ...options });
  }
}
function* grandOpera(kit, draw, w) {
  const { D, front: F, solidBody, block, at } = kit, { near, rect, ngon, solid, slab, stack, side, pane, box, column, surround, pitched } = draw, WALL = '#dccdb0';
  const r = Math.min(14, w * .38, (D - 23.5) / 1.6), fw = Math.min(27, w * .72), fp = F + 2.4, hall = F + 10 + r * .82, stage = hall + r * .78 + 6.5, sw = Math.min(23, w * .62), back = D / 2 - .5, H = 34;
  const foyer = out => rect(fw + 2 * out, 9 + out, 0, fp + 4.5 - out / 2), wings = out => rect(w + 2 * out, back - F - 6 + 2 * out, 0, (back + F + 6) / 2), bay = fw / 5;
  // The wings and back of the house
  solid(wings(.25), 0, 1, BASE); solid(wings(0), 1, 12.4, WALL, null);
  if (near) slab(wings(.2), 5.7, 6.1, TRIM); slab(wings(.6), 12.4, 13.2, TRIM); solid(wings(-.1), 13.2, 14, WALL, DECK);
  wingWindows(draw, wings(0), [1, 3], 1.6, TRIM, [[3.4, 1.7, 2.7, { bars: 2 }], [8.9, 1.7, 4, { bars: 2 }]]);
  { const f = side(wings(0), 0); for (const s of [-1, 1]) { const o = s * (fw / 2 + w / 2) / 2; if (w - fw > 6) { pane(f, o, 3.4, 1.7, 2.7, { bars: 2 }); pane(f, o, 8.9, 1.7, 4, { bars: 2 }); } } }
  stageDoors(kit, draw, wings(0), TRIM, w); for (const o of [-.38, -.13, .13, .38]) pane(side(wings(0), 2), o * w, 9.2, 1.7, 3.4, { bare: true, bars: 2 });
  yield;
  // The front: five arches to the doors, a balcony and the great foyer's
  // windows between pairs of rose columns
  const f = side(foyer(0), 0);
  solid(rect(fw + 1.4, 11, 0, F + 5.5), 0, .9, TRIM); flight(kit, draw, fw + .6, F, .9, 2);
  for (let k = -2; k <= 2; k++) {
    const o = k * bay, a = bay - 2.4;
    surround(f, o, .9, a, 3.3, a / 2, { band: 1.2, deep: 0, back: -1.8, head: 6.4 - 3.3 - a / 2, colour: BASE, outer: false });
    archDoors(draw, f, o, .9, a, 3.3 + a / 2, -1.75);
    pane(f, o, 10, bay - 3, 5.4, { rise: (bay - 3) / 2, light: 0, bars: 2, band: .3 });
  }
  // (joints across the piers, and a keystone to each arch)
  if (near) for (let k = 0; k <= 5; k++) {
    const e = k === 0 || k === 5, o = (k - 2.5) * bay + (k ? k === 5 ? -.6 : 0 : .6);
    for (const y of [1.7, 2.5, 3.3]) f.add(o, G + y, .02, e ? 1.2 : 2.4, .1, 0, JOINT, 'inlay');
    if (k < 5) f.add((k - 2) * bay, G + 5.5, .12, .55, 1.3, .3, TRIM);
  }
  kit.glow(0, F + 1, fw * .6, 0);
  // (the walls behind the arches' face)
  solid(rect(fw, 9, 0, fp + 4.5), 6.4, 13.6, WALL, null); for (const s of [-1, 1]) draw.poly([[s * fw / 2, .9, fp], [s * fw / 2, .9, fp + 9], [s * fw / 2, 6.4, fp + 9], [s * fw / 2, 6.4, fp]], BASE, [s, 0, 0]);
  slab(rect(fw + .8, 2.4, 0, fp), 6.4, 7, TRIM); if (near) for (let k = 0; k < 5; k++) box((k - 2) * bay, 7.5, fp - 1.02, bay - 1.7, .9, .2, TRIM);
  for (let k = 0; k <= 5; k++) for (const e of k === 0 ? [.42] : k === 5 ? [-.42] : [-.48, .48]) column((k - 2.5) * bay + e, fp - .7, .36, 7, 13.6, ROSE);
  slab(rect(fw + .8, 10.4, 0, fp + 4), 13.6, 14.8, TRIM, null); slab(rect(fw + 2, 11.2, 0, fp + 3.8), 14.8, 15.3, TRIM);
  const attic = rect(bay * 3 + .4, 6, 0, fp + 3); solid(attic, 15.3, 18.6, WALL, null); slab(rect(bay * 3 + 1.2, 6.8, 0, fp + 3), 18.6, 19.1, TRIM);
  kit.nameBoard(G + 15.5, G + 18.4, bay * 2, fp);
  for (const s of [-1, 1]) {
    const u = s * bay * 2, v = fp + 1.2;
    const gable = { u, v: fp + 3, w: bay - .2, d: 6, y: 15.3, rise: 1.7, thick: .4 };
    pitched({ ...gable, colour: ZINC, wall: WALL, over: .15, verge: .35 }); draw.housed(gable, 15.3);
    stack(q => ngon(6, q, u, v - 1), [[17.3, .5], [17.8, .3], [18.3, .75], [19.3, .85], [19.8, .5], [20.9, 0]], GOLD, u, v - 1);
  }
  yield;
  // The hall: a round drum under a zinc roof with a lantern at its crown
  const ring = q => ngon(16, q, 0, hall), drum = ring(r);
  solid(drum, 14, 18.8, WALL, null); slab(ring(r + .7), 18.8, 19.6, TRIM);
  for (let i = 0; i < 16; i++) pane(side(drum, i), 0, 16.6, 1.9, 2.3, { bare: true, light: 2 });
  const dome = [[19.6, r + .2, ZINC], [22.6, r * .8, ZINC], [25, r * .5, '#71868f'], [26.4, 2.3]];
  stack(ring, dome, ZINC);
  if (near) for (let i = 0; i < 16; i++) { const t = (i + .5) * Math.PI / 8, p = (q, y) => [Math.cos(t) * q, y, hall + Math.sin(t) * q]; draw.beam(p(r + .15, 19.65), p(r * .8, 22.65), .22, '#93a6ad'); draw.beam(p(r * .8, 22.65), p(r * .5, 25.05), .22, '#93a6ad'); }
  slab(ngon(8, 2.6, 0, hall), 26.2, 26.8, TRIM); solid(ngon(8, 1.9, 0, hall), 26.8, 29.4, TRIM, null);
  for (let i = 0; i < 8; i++) side(ngon(8, 1.9, 0, hall), i).add(0, G + 28.1, .06, 1, 1.8, .1, LANTERN, 'lit');
  const cap = [q => ngon(8, q, 0, hall), [[29.4, 2.4], [32, 0]]];
  stack(...cap, ZINC, 0, hall);
  yield;
  // The stage house, its gable to the street
  skylights(draw, (w + sw) / 4, stage, 14, Math.min(9, back - stage + 4), TRIM);
  const house = q => rect(sw + 2 * q, 13 + 2 * q, 0, stage);
  solid(house(0), 13.2, H, WALL, null); if (near) { slab(house(.25), 23, 23.5, TRIM); slab(house(.25), H - 3, H - 2.5, TRIM); }
  for (let i = 0; i < 4; i++) {
    const g = side(house(0), i), n = i % 2 ? 3 : 4, step = g.span / n;
    for (let k = 0; k <= n; k++) g.add((k - n / 2) * step * (1 - 1.64 / g.span), G + (14 + H) / 2, .15, 1.5, H - 14, .7, '#cfbd9b', 'solid', true);
    for (let k = 0; k < n; k++) { const o = (k + .5 - n / 2) * step * (1 - 1.5 / g.span); pane(g, o, 27.2, 1.9, 5, { rise: .95, bare: !near, glass: '#5b6a6c', deep: .2 }); }
  }
  slab(house(.7), H, H + .8, TRIM);
  const roof = { v: stage, w: sw + .6, d: 13.6, y: H + .8, rise: 6.6, thick: .6 };
  pitched({ ...roof, colour: COPPER, wall: '#d2c19f', over: .6, verge: .7 });
  for (const i of [0, 2]) pane(side(house(.3), i), 0, H + 3.4, 2.4, 2.4, { rise: 1.2, light: 0 });
  lyre(draw, 0, H + 7.9, stage - 6.6, 1.35); if (near) stack(q => ngon(6, q, 0, stage + 6.4), [[H + 7.9, .4], [H + 8.8, .7], [H + 10, 0]], GOLD, 0, stage + 6.4);
  solidBody(rect(fw + 1.4, 11, 0, F + 5.5), G + .9); solidBody(wings(0), G + 14);
  // (the arcade's piers, solid to the wall behind the doors)
  solidBody(rect(fw, 7.2, 0, fp + 5.4), G + 15.3); for (let k = 0; k <= 5; k++) block((k - 2.5) * bay + (k ? k === 5 ? -.6 : 0 : .6), fp + .9, k % 5 ? 2.4 : 1.2, 1.8);
  solidBody(rect(fw + 1, 3.2, 0, fp + .4), G + 15.3, G + 4.9); solidBody(attic, G + 19.1, G + 4.9);
  solidBody(ring(r + .3), G + 19.6); draw.domed(ring, dome); draw.domed(...cap);
  draw.ridge(solidBody(house(.3), G + H + .8), roof);
  return H + 12.3;
}
// A modern house: a bowed glass front three floors high under a wide flat
// roof on thin posts, the hall a timber drum through the roof, and a ribbed
// copper stage house
function* lyricTheater(kit, draw, w) {
  const { D, front: F, solidBody, c, at } = kit, { near, P, box, rect, ngon, cap, solid, slab, stack, side, pane, beam } = draw, TIMBER = '#a8714a', PALE = '#7fa79c', RIB = '#94b9ad', WALL = '#ded5c0', DARK = '#3f5a58';
  const r = Math.min(13, w * .35, (D - 23) / 1.55), glass = F + 6.5, hall = F + 9 + r, stage = hall + r * .62 + 6.5, sw = Math.min(22, w * .6), back = D / 2 - .5, H = 39, half = w / 2 - 3.6;
  // A line bowed toward the street, `out` before the glass, and back to v
  const bow = (reach, out, v, n = 7) => [...Array.from({ length: n + 1 }, (_, k) => { const e = k / n * 2 - 1; return P(e * reach, glass - out - 3.4 * (1 - e * e)); }), P(reach, v), P(-reach, v)];
  solid(bow(half + 1.2, 1.4, F + 15), 0, .4, '#cbbfa6', TRIM);
  // The glass front: floors behind it, posts between its panes
  const front = bow(half, 0, hall), storeys = [[2.65, 3.9], [6.75, 3.5], [10.75, 3.5]];
  solid(front, .4, 12.6, '#c9b48f', null);
  for (let i = 0; i < 7; i++) {
    const f = side(front, i);
    storeys.forEach(([y, h], k) => { if (k || i !== 3) f.add(0, G + y, .12, f.span - .24, h, .1, nightLit(GLAZING[(i * 2 + k) % 3], 0), 'glass'); });
    if (!near) continue;
    for (const y of [4.8, 8.8]) f.add(0, G + y, .1, f.span + .05, .42, .3, TRIM);
    { const [u, v] = local(kit, front[i]); beam([u, .4, v], [u, 12.6, v], .26, TRIM); }
    f.add(0, G + 6.7, .19, .12, 11.6, .1, TRIM);
  }
  // (and round its ends as far as the wings)
  for (const [i, e] of [[7, -1], [9, 1]]) {
    const f = side(front, i), o = e * (f.span / 2 - 3.2);
    storeys.forEach(([y, h], k) => f.add(o, G + y, .12, 6, h, .1, nightLit(GLAZING[(i + k) % 3], 0), 'glass'));
    if (near) { for (const y of [4.8, 8.8]) f.add(o, G + y, .1, 6.3, .42, .3, TRIM); for (const x of [-1, 0, 1]) f.add(o + x * 1.95, G + 6.7, .19, .12, 11.6, .1, TRIM); f.add(o - e * 3.1, G + 6.6, .1, .3, 12, .3, TRIM); }
  }
  // (the doors, in a deep timber porch in the middle, and the season's banners either side)
  const door = side(front, 3), wide = door.span + .5;
  door.add(0, G + 4.75, .96, wide, .5, 1.9, TIMBER, 'solid', true);
  for (const s of [-1, 1]) {
    door.add(s * (wide / 2 - .2), G + 2.45, .96, .4, 4.1, 1.9, TIMBER);
    const [x, , z] = door.position(s * (wide / 2 - .2), 0, .96); kit.block(...local(kit, { x, y: -z }), .4, 1.9, G + 5);
  }
  door.add(0, G + 2.55, .14, wide - .8, 3.9, .1, nightLit('#5c7078', 0), 'glass');
  if (near) {
    for (const [e, t] of [[-1, .14], [-.5, .14], [0, .26], [.5, .14], [1, .14]]) door.add(e * (wide - .95) / 2, G + 2.55, .21, t, 3.9, 0, '#86603f', 'inlay');
    door.add(0, G + 3.7, .24, wide - .8, .16, .1, '#86603f');
    for (const i of [1, 5]) { const f = side(front, i); f.add(0, G + 7.4, .5, 1.7, 7.2, .1, '#a8433b'); f.add(0, G + 10.2, .56, 1.7, .5, 0, GOLD, 'inlay'); f.add(0, G + 4.6, .56, 1.7, .5, 0, GOLD, 'inlay'); f.add(0, G + 11.1, .4, 2, .16, .4, IRON); }
  }
  kit.glow(0, glass - 3.2, half * 1.2, 0); for (const s of [-1, 1]) kit.glow(s * half * .7, glass - 1.6, half * .6, 0);
  if (near) { const [u, v] = local(kit, front[7]); beam([u, .4, v], [u, 12.6, v], .26, TRIM); }
  yield;
  // The roof, timber underneath, on four thin posts, with the name along its edge
  const roof = q => bow(half + 3.2 + q, 3 + q, F + 16);
  kit.bodies.prism(roof(0), G + 12.6, G + 13.5, TRIM); cap(roof(0), 13.5, '#cfd2c6'); if (near) cap(roof(0), 12.6, TIMBER, false);
  for (const u of [-half * .92, -half * .34, half * .34, half * .92]) {
    const v = glass - 2.2 - 3.4 * (1 - (u / half) ** 2), p = at(u, v);
    solid(ngon(6, .24, u, v), 0, 12.6, TRIM, null); c.post(p.x, p.s, .35);
  }
  kit.nameBoard(G + 14, G + 16.9, 9, glass - 5.6); if (near) for (const s of [-1, 1]) box(s * 2.4, 14.2, glass - 5.45, .16, 1.6, .16, '#2f3538');
  // The wings: rehearsal rooms in stone, strips of window round them, planted roofs
  const wings = q => rect(w + 2 * q, back - F - 13 + 2 * q, 0, (back + F + 13) / 2);
  solid(wings(0), 0, 9.6, WALL, null); if (near) solid(wings(.16), 0, .8, '#b7ab93'); slab(wings(.3), 9.6, 10.1, TRIM); solid(wings(0), 10.1, 10.6, WALL, TRIM);
  for (const i of [1, 3]) {
    const f = side(wings(0), i), n = Math.max(2, Math.round((f.span - 2) / 5.4)), step = (f.span - 2) / n;
    for (let k = 0; k < n; k++) for (const y of [2.9, 6.9]) { pane(f, (k + .5 - n / 2) * step, y, step - .9, 1.9, { bare: true, light: (k + y | 0) % 3 ? null : 2 }); if (near) f.add((k + .5 - n / 2) * step, G + y, .16, .14, 1.9, 0, TRIM, 'inlay'); }
  }
  for (const s of [-1, 1]) { const d = back - stage + 5; solid(rect((w - sw) / 2 - 2.2, d, s * (w + sw) / 4, back - 1 - d / 2), 10.6, 10.95, '#7c955f'); }
  stageDoors(kit, draw, wings(0), TRIM, w);
  for (const o of [-.36, -.12, .12, .36]) pane(side(wings(0), 2), o * w, 7.4, 6.4, 1.6, { bare: true, light: o > .3 ? 2 : null, bars: 1 });
  yield;
  // The hall, clad in timber fins, its top drawn in
  const ring = q => ngon(16, q, 0, hall), eaves = 20.4;
  stack(ring, [[12, r], [eaves, r * 1.03]], TIMBER); cap(ring(r * 1.03), eaves, '#8d5c3b');
  // (its roof stands clear on a band of glass)
  for (let i = 0; i < 16; i++) side(ring(r * .92), i).add(0, G + eaves + .8, 0, r * .92 * .39, 1.6, .1, nightLit(GLAZING[0], 0), 'glass');
  if (!near) solid(ring(r * .92), eaves, eaves + 1.6, '#c9b48f', null);
  slab(ring(r * 1.08), eaves + 1.6, eaves + 2.2, TRIM); stack(ring, [[eaves + 2.2, r], [eaves + 4.2, r * .7], [eaves + 5, r * .4]], PALE);
  slab(ring(r * .44), eaves + 4.8, eaves + 5.3, TRIM); stack(ring, [[eaves + 5.3, r * .38], [eaves + 6.5, 0]], '#6f939d', 0, hall);
  if (near) for (let i = 0; i < 16; i++) { const t = (i + .5) * Math.PI / 8, m = i * Math.PI / 8; beam([Math.cos(t) * (r + .1), 13.4, hall + Math.sin(t) * (r + .1)], [Math.cos(t) * (r * 1.03 + .1), eaves, hall + Math.sin(t) * (r * 1.03 + .1)], .34, '#c08a5e'); beam([Math.cos(m) * r * .99, 13.4, hall + Math.sin(m) * r * .99], [Math.cos(m) * r * 1.02, eaves, hall + Math.sin(m) * r * 1.02], .26, '#c08a5e'); }
  yield;
  // The stage house: copper sheets between ribs, a band of louvers and a lit
  // stair up one side
  const house = q => rect(sw + 2 * q, 13 + 2 * q, 0, stage);
  solid(house(0), 10.1, H, PALE, null);
  for (let i = 0; i < 4; i++) {
    const f = side(house(0), i), n = i % 2 ? 5 : 8;
    for (let k = 0; k <= n; k++) f.add((k / n - .5) * (f.span - .4), G + (H + 12.8) / 2, .2, .8, H - 8.4, .8, RIB, 'solid', true);
    f.add(0, G + H - 4.4, .12, f.span - 1, 2.6, .1, '#3f5559', 'glass');
    if (near) for (const y of [-5.2, -4.4, -3.6]) f.add(0, G + H + y, .2, f.span - 1, .2, 0, PALE, 'inlay');
  }
  solid(house(0), H, H + 1, PALE, '#5d7a76');
  const stair = q => rect(4 + 2 * q, 5 + 2 * q, sw / 2 + 2, stage + 1.5);
  solid(stair(0), 10.1, H - 6, WALL, null); slab(stair(.25), H - 6, H - 5.4, TRIM);
  for (const i of [0, 1, 2]) for (let y = 14; y < H - 8; y += 4.6) { const f = side(stair(0), i); f.add(0, G + y, .08, 1.7, 3.8, .1, LANTERN, 'lit'); }
  // (what is on the flat top: the lifting gear's housing, and plant)
  solid(rect(sw * .55, 6, -sw * .08, stage), H + 1, H + 4.2, PALE, null); slab(rect(sw * .55 + .8, 6.8, -sw * .08, stage), H + 4.2, H + 4.8, DARK);
  if (near) { solid(rect(2.6, 2.6, sw * .32, stage - 2.6), H + 1, H + 2.5, '#919b9b', '#58656d'); solid(rect(2.6, 2.6, sw * .32, stage + 2), H + 1, H + 2.5, '#919b9b', '#58656d'); }
  solidBody(bow(half + 1.2, 1.4, F + 15), G + .4); solidBody(front, G + 13.5); solidBody(roof(0), G + 13.5, G + 12.6); solidBody(wings(0), G + 10.6);
  solidBody(ring(r * 1.05), G + eaves + 2.2); draw.domed(ring, [[eaves + 2.2, r], [eaves + 4.2, r * .7], [eaves + 5.3, r * .42], [eaves + 6.5, 0]]); solidBody(house(.4), G + H + 1); solidBody(stair(.2), G + H - 5.4); solidBody(rect(sw * .55 + .6, 6.6, -sw * .08, stage), G + H + 4.8);
  return H + 4.8;
}
// A brick rotunda to the street, two tiers of arches round it under a glazed
// dome, and a stage house with a lantern on its copper roof
function* rotunda(kit, draw, w) {
  const { D, front: F, solidBody, block } = kit, { near, rect, ngon, solid, slab, stack, side, pane, box, column, surround, beam } = draw, WALL = '#bd8064', CREAM = '#ecdcbd', BAND = '#a86a51';
  const r = Math.min(17.2, w * .46, (D - 17) / 2), hall = F + 3.6 + r, sw = Math.min(20, w * .54), stage = hall + r * .62 + 6, back = D / 2 - .5, H = 34.5, N = 20;
  const ring = q => ngon(N, r + q, 0, hall), wings = q => rect(w + 2 * q, back - hall - 1 + 2 * q, 0, (back + hall + 1) / 2), wide = 2 * r * Math.sin(Math.PI / N);
  // (the sides of the drum that face the street and round to the wings)
  const faces = Array.from({ length: N }, (_, i) => ({ i, a: (i + 1) / N * Math.PI * 2 })).filter(({ a }) => Math.sin(a) < .35);
  solid(ring(.35), 0, 1, BASE); solid(ring(0), 1, 13.4, WALL, null);
  if (near) { slab(ring(.3), 5.9, 6.5, CREAM); slab(ring(.2), 12.4, 12.8, CREAM, null); } slab(ring(.75), near ? 13.4 : 12.9, 14.3, CREAM);
  for (const { i, a } of faces) {
    const lower = side(ring(0), i), front = Math.abs(a - Math.PI * 1.5) < .5;
    if (!front) pane(lower, 0, 3.6, wide * .42, 3.2, { rise: wide * .21, bars: 1, frame: CREAM, light: 2, band: .35, deep: .3 });
    pane(lower, 0, 9.3, wide * .48, 5, { rise: wide * .24, bars: 2, frame: CREAM, light: 0, band: .4, deep: .35 });
    if (near) lower.add(lower.span / 2, G + 9.4, .1, .8, 5.8, .5, CREAM);
  }
  yield;
  // The upper drum, a ring of lit windows, and the shallow glass dome
  solid(ring(-1.6), 14.3, 18.8, WALL, null); slab(ring(-1), 18.8, 19.6, CREAM);
  for (let i = 0; i < N; i++) pane(side(ring(-1.6), i), 0, 16.6, wide * .5, 2, { bare: true, frame: CREAM, light: 0 });
  const dome = [[19.6, r - 1.6], [22.4, (r - 1.6) * .84], [24.6, (r - 1.6) * .56], [25.8, 2.6]];
  stack(q => ngon(N, q, 0, hall), dome, '#6b97a3');
  if (near) for (let i = 0; i < N; i += 2) for (let k = 0; k < 3; k++) { const t = (i + .5) / N * Math.PI * 2, p = ([y, q]) => [Math.cos(t) * q, y + .05, hall + Math.sin(t) * q]; beam(p(dome[k]), p(dome[k + 1]), .3, CREAM); }
  const eight = q => ngon(8, q, 0, hall);
  slab(eight(3), 25.6, 26.2, CREAM); solid(eight(2.1), 26.2, 28.6, CREAM, null); for (let i = 0; i < 8; i++) side(eight(2.1), i).add(0, G + 27.4, .06, 1.2, 1.7, .1, LANTERN, 'lit');
  slab(eight(2.6), 28.6, 29, CREAM); stack(eight, [[29, 2.3], [30.4, 1.2], [32, 0]], COPPER, 0, hall);
  yield;
  // The porch: three arches under a terrace, the name over them and a lyre on top
  const pw = Math.min(15, r * .95), step = pw / 3, v0 = F + .9, porch = rect(pw, hall - r + 3 - v0, 0, (hall - r + 3 + v0) / 2), f = side(porch, 0), a = step - 1.7;
  solid(rect(pw + 1.6, 7, 0, F + 3.4), 0, .8, CREAM); flight(kit, draw, pw + 1.2, F - .1, .8, 2);
  for (const k of [-1, 0, 1]) {
    surround(f, k * step, .8, a, 3.6, a / 2, { band: (step - a) / 2, deep: 0, back: -2.4, head: 6.6 - 3.6 - a / 2, colour: CREAM, outer: false });
    archDoors(draw, f, k * step, .8, a, 3.6 + a / 2, -2.3);
  }
  for (const s of [-1, 1]) draw.poly([[s * pw / 2, .8, v0], [s * pw / 2, .8, hall - r + 3], [s * pw / 2, 6.6, hall - r + 3], [s * pw / 2, 6.6, v0]], CREAM, [s, 0, 0]);
  for (let k = 0; k <= 3; k++) column((k - 1.5) * step * .97, v0 - .35, .34, .8, 6.6, CREAM);
  slab(rect(pw + .9, hall - r + 3.6 - v0, 0, (hall - r + 3 + v0) / 2 - .5), 6.6, 7.6, CREAM);
  solid(rect(pw * .74, 1.2, 0, v0 + .8), 7.6, 10.2, CREAM, TRIM); kit.nameBoard(G + 7.7, G + 10.1, 9, v0 + .2); lyre(draw, 0, 10.2, v0 + .8, 1);
  kit.glow(0, F + .6, pw * .8, 0);
  yield;
  // The wings behind the drum, and the stage house
  solid(wings(.2), 0, 1, BASE); solid(wings(0), 1, 11.4, WALL, null); if (near) slab(wings(.2), 5.9, 6.4, CREAM); slab(wings(.55), 11.4, 12.2, CREAM); solid(wings(-.1), 12.2, 13, WALL, DECK);
  wingWindows(draw, wings(0), [1, 3], 1.4, CREAM, [[3.5, 1.7, 2.7, { bars: 2 }], [8.9, 1.7, 2.8, { bars: 2 }]]);
  { const g = side(wings(0), 0); for (const s of [-1, 1]) if (w / 2 - r > 2.6) pane(g, s * (w / 2 - 1.4), 8.9, 1.2, 2.8, { bare: true, frame: CREAM }); }
  stageDoors(kit, draw, wings(0), CREAM, w); for (const o of [-.38, -.13, .13, .38]) pane(side(wings(0), 2), o * w, 9, 1.7, 2.6, { bare: true, bars: 2, frame: CREAM });
  skylights(draw, (w + sw) / 4, stage, 13, Math.min(9, back - stage + 3), CREAM);
  const house = q => rect(sw + 2 * q, 12 + 2 * q, 0, stage);
  solid(house(0), 12.2, H, WALL, null);
  for (const y of near ? [18, 23, 28] : []) slab(house(.12), y, y + .55, CREAM);
  for (let i = 0; i < 4; i++) {
    const g = side(house(0), i), n = i % 2 ? 2 : 3, gap = (g.span - 2.4) / n;
    if (near) for (const o of [-1, 1]) g.add(o * (g.span / 2 - .62), G + (12.2 + H) / 2, .1, 1.1, H - 12.2, .5, CREAM);
    for (let k = 0; k < n; k++) pane(g, (k + .5 - n / 2) * gap, 25.9, 2.6, 11.6, { rise: 1.3, bare: !near, frame: BAND, glass: BAND, deep: .16, band: .5 });
    for (let k = 0; k < n; k++) pane(g, (k + .5 - n / 2) * gap, 33, 1.5, 1.2, { bare: true, frame: CREAM });
  }
  slab(house(.8), H, H + 1, CREAM);
  const base = sw / 2 + .5, cone = q => rect(2 * q, q * 13 / base, 0, stage);
  const hood = [[H + 1, base], [H + 4.2, base * .72], [H + 7.6, 2.9]];
  stack(cone, hood, COPPER); slab(cone(3.3), H + 7.6, H + 8.1, CREAM);
  solid(cone(2.4), H + 8.1, H + 11, CREAM, null); for (let i = 0; i < 4; i++) for (const o of i % 2 ? [0] : [-1.1, 1.1]) side(cone(2.4), i).add(o, G + H + 9.6, .06, 1.3, 2.1, .1, LANTERN, 'lit');
  slab(cone(2.9), H + 11, H + 11.4, CREAM); stack(cone, [[H + 11.4, 2.7], [H + 14.4, 0]], COPPER, 0, stage); box(0, H + 14.9, stage, .5, 1.6, .5, GOLD);
  solidBody(rect(pw + 1.6, 7, 0, F + 3.4), G + .8); solidBody(ring(.6), G + 14.3); solidBody(wings(0), G + 13); solidBody(ring(-1.2), G + 19.6); draw.domed(q => ngon(N, q, 0, hall), dome); solidBody(eight(2.4), G + 29); draw.domed(eight, [[29, 2.3], [30.4, 1.2], [32, 0]]);
  solidBody(rect(pw + .4, hall - r + 3 - v0, 0, (hall - r + 3 + v0) / 2 - .3), G + 7.6, G + 5); for (let k = 0; k <= 3; k++) block((k - 1.5) * step + (k ? k === 3 ? -.4 : 0 : .4), v0 + 1, k % 3 ? 1.7 : .9, 2.6);
  solidBody(house(.3), G + H + 1); draw.domed(cone, hood); solidBody(cone(2.8), G + H + 11.4); draw.domed(cone, [[H + 11.4, 2.7], [H + 14.4, 0]]);
  return H + 15.7;
}
// A map point back in the building's own axes, [u, v]
function local({ at, tx, ty, nx, ny }, p) { const o = at(0, 0), x = p.x - o.x, y = p.y - o.s; return [x * tx + y * ty, x * nx + y * ny]; }

export const TALL_CIVIC = {
  opera: { build: buildOpera, court: W => Math.min(30, W * .75), keep: ({ W, front }) => [{ u: 0, v: front - .8, w: W * .75 + 2, d: 3, steps: true }], grounds: { edge: true, features: ['fountains', 'posters'] } },
  college: { build: buildCollege, court: W => Math.min(20, W * .45), grounds: { features: ['bikes', 'reading'] } },
  courts: { build: buildCourts, court: W => courtsFront(W) + 9, keep: ({ W, front }) => [{ u: 0, v: front - 1, w: courtsFront(W) + 5, d: 5, steps: true }], grounds: { features: ['fountains', 'reading'] } },
};
