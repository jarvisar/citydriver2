import { shapeHeight } from '../collision.js';
import { WATER_LEVEL } from './city-route.js';
import { COLOURS } from './city-streets.js';

// What the jumps look like (see city-jumps.js), built into a cell's bodies,
// the one flat-shaded mesh its buildings are (see CityChunk), in the cell's
// own coordinates: no draws of their own. Each is also its collider, the top
// the shape the cars and everything else stand on. They share one language,
// so a jump reads as one from down the street: yellow chevrons pointing up
// the deck, and black and yellow bars where it ends.

// Loading ramp: a steel yard ramp on a pair of wheels, a grated deck between
// yellow edges with chevrons up it, and chevrons painted on the bays behind it
const STEEL = { deck: '#4a5054', rib: '#5f666a', edge: '#e0ad2c', plate: '#6d7579', frame: '#3b4043', dark: '#25292b', tyre: '#2c2f30', chevron: '#e7b62f', paint: '#d8b446' };
// River jump: a bridge deck poured as far as it got, on columns in the river,
// rebar standing out of its broken end
const CONCRETE = { deck: '#5d6163', lane: '#d7d3c4', edge: '#bcb8ac', side: '#b2ad9f', under: '#8e8a7f', column: '#a9a497', steel: '#5b4c3f', rebar: '#8c5d3c', stripe: '#1f2224', hazard: '#e3b02c', chevron: '#e0b233' };
// (drawn a centimeter over the surface driven on, off the ground's plane at
// the foot, and what is painted on a deck that much again over it)
const LIFT = .01, PAINT = .012, ROAD_PAINT = .032;
// A site lamp on a ramp's edge: amber, and lit after dark as the windows are
const LAMP = '#ffb648';
function lamp(c, f, t, a, y, heading) {
  if (c.distant) return;
  const p = f.at(t, a);
  c.box(p.x, y + .13, p.y, .2, .26, .2, LAMP, 'lit', -heading);
}

// `part` 'far' is a river jump's other half, in its own cell
export function buildJump(c, site, part = null) {
  const piece = part === 'far' ? site.far : site;
  if (!c.distant) c.features.colliders.push({ logicalPolygon: piece.outline.map(p => [p.x, p.y]), top: piece.top, shape: piece.shape, jump: site });
  if (site.kind === 'mound') mound(c, site);
  else if (site.kind === 'river') bridgeHalf(c, piece);
  else loadingRamp(c, site);
}

// A frame along a ramp: `t` meters up it from its foot, `a` across (right
// positive), in the cell's own map coordinates, and the deck's height there.
// The deck is drawn in flat lengths between `steps`: `deck(t)` is its height
// as drawn, for what is painted on it.
function frame(c, piece, steps) {
  const ju = Math.sin(piece.heading), js = Math.cos(piece.heading), ru = js, rs = -ju;
  const u = piece.u - c.east, s = piece.s - c.start;
  const shape = piece.shape, world = { x: 0, z: 0 };
  // (the collider's own shape, so what is drawn is what is driven on)
  const height = t => { world.x = shape.x + shape.dx * t; world.z = shape.z + shape.dz * t; return shapeHeight(shape, world) + LIFT; };
  const heights = steps.map(height);
  const deck = t => {
    if (t <= steps[0]) return heights[0];
    for (let i = 1; i < steps.length; i++) if (t <= steps[i]) return heights[i - 1] + (heights[i] - heights[i - 1]) * (t - steps[i - 1]) / (steps[i] - steps[i - 1]);
    return heights.at(-1);
  };
  return { at: (t, a) => ({ x: u + ju * t + ru * a, y: s + js * t + rs * a }), height, deck, ju, js, ru, rs };
}
// The lengths a slope is drawn in, closer toward the lip where it curves most
function lengths(run, count, flat = 0) {
  const steps = [0];
  for (let i = 1; i <= count; i++) steps.push(run * Math.sqrt(i / count));
  if (flat > 0) steps.push(run + flat);
  return steps;
}
// Two triangles of a quad p q r w (map points and heights), wound so the face
// looks the way (nu, ns) points on the map
function quad(surface, p, hp, q, hq, r, hr, w, hw, colour, nu, ns) {
  // (the normal of p q r in the scene, x east and z south, against the way wanted)
  const ax = q.x - p.x, ay = hq - hp, az = -(q.y - p.y), bx = r.x - p.x, by = hr - hp, bz = -(r.y - p.y);
  const nx = ay * bz - az * by, nz = ax * by - ay * bx;
  if (nx * nu - nz * ns >= 0) {
    surface.face(p.x, hp, -p.y, q.x, hq, -q.y, r.x, hr, -r.y, colour);
    surface.face(p.x, hp, -p.y, r.x, hr, -r.y, w.x, hw, -w.y, colour);
  } else {
    surface.face(p.x, hp, -p.y, r.x, hr, -r.y, q.x, hq, -q.y, colour);
    surface.face(p.x, hp, -p.y, w.x, hw, -w.y, r.x, hr, -r.y, colour);
  }
}
// A wall standing from a to b, its top sloping from ha to hb and its foot
// from fa to fb, facing (nu, ns)
function side(surface, a, ha, b, hb, fa, fb, colour, nu, ns) { quad(surface, a, ha, b, hb, b, fb, a, fa, colour, nu, ns); }
// A sloping strip of deck from t0 to t1, from a0 to a1 across
function deck(surface, f, t0, t1, a0, a1, colour, lift = 0) {
  const h0 = f.height(t0) + lift, h1 = f.height(t1) + lift;
  surface.slope(f.at(t0, a0), h0, f.at(t1, a0), h1, f.at(t1, a1), h1, colour);
  surface.slope(f.at(t0, a0), h0, f.at(t1, a1), h1, f.at(t0, a1), h0, colour);
}
// A chevron painted on the deck, pointing up it: its tips at `t`, `w` either
// side of the middle, its point `d` further on, each arm `thick` along the
// ramp, `lift` over the deck
function chevron(surface, f, t, w, d, thick, colour, lift = PAINT) {
  const y = x => f.deck(x) + lift;
  for (const way of [-1, 1]) {
    const a = f.at(t, way * w), b = f.at(t + thick, way * w), cc = f.at(t + d + thick, 0), e = f.at(t + d, 0);
    surface.slope(a, y(t), b, y(t + thick), cc, y(t + d + thick), colour);
    surface.slope(a, y(t), cc, y(t + d + thick), e, y(t + d), colour);
  }
}
// A triangle facing down (see Surface.slope, which faces up)
function underside(surface, a, ha, b, hb, c, hc, colour) {
  const ux = b.x - a.x, uz = -(b.y - a.y), vx = c.x - a.x, vz = -(c.y - a.y);
  if (uz * vx - ux * vz >= 0) surface.face(a.x, ha, -a.y, c.x, hc, -c.y, b.x, hb, -b.y, colour);
  else surface.face(a.x, ha, -a.y, b.x, hb, -b.y, c.x, hc, -c.y, colour);
}
// A box `w` across and `d` along the ramp at (t, a), from y0 up to y1
function block(surface, f, t, a, w, d, y0, y1, colour) {
  const corners = [f.at(t - d / 2, a - w / 2), f.at(t + d / 2, a - w / 2), f.at(t + d / 2, a + w / 2), f.at(t - d / 2, a + w / 2)], centre = f.at(t, a);
  for (let i = 0; i < 4; i++) {
    const p = corners[i], q = corners[(i + 1) % 4];
    side(surface, p, y1, q, y1, y0, y0, colour, (p.x + q.x) / 2 - centre.x, (p.y + q.y) / 2 - centre.y);
  }
  surface.slope(corners[0], y1, corners[1], y1, corners[2], y1, colour);
  surface.slope(corners[0], y1, corners[2], y1, corners[3], y1, colour);
}
// Black and yellow bars across an end `t`, from `top` down `deep`, facing (nu, ns)
function hazardBars(surface, f, t, half, top, deep, bars, yellow, black, nu, ns) {
  for (let k = 0; k < bars; k++) {
    const a0 = -half + 2 * half * k / bars, a1 = -half + 2 * half * (k + 1) / bars;
    side(surface, f.at(t, a0), top, f.at(t, a1), top, top - deep, top - deep, k % 2 ? yellow : black, nu, ns);
  }
}

function loadingRamp(c, site) {
  const size = site.size, half = size.width / 2, run = size.run, end = run + (size.flat ?? 0), steps = lengths(run, 6, size.flat ?? 0);
  const f = frame(c, site, steps), surface = c.bodies, look = STEEL, base = site.shape.base, edge = .26, band = .18;
  for (let i = 0; i < steps.length - 1; i++) {
    const t0 = steps[i], t1 = steps[i + 1], h0 = f.height(t0), h1 = f.height(t1);
    deck(surface, f, t0, t1, -half, -half + edge, look.edge);
    deck(surface, f, t0, t1, half - edge, half, look.edge);
    deck(surface, f, t0, t1, -half + edge, half - edge, look.deck);
    // Its sides: a yellow rail along the top of a steel plate, down to the street
    const under = h => Math.max(base, h - band);
    for (const way of [-1, 1]) {
      const a = f.at(t0, way * half), b = f.at(t1, way * half);
      side(surface, a, h0, b, h1, under(h0), under(h1), look.edge, f.ru * way, f.rs * way);
      side(surface, a, under(h0), b, under(h1), base, base, look.plate, f.ru * way, f.rs * way);
    }
  }
  // Chevrons up the deck, and three more painted on the bays behind it
  for (const t of [.7, 2.5, 4.3]) chevron(surface, f, t, half - edge - .12, .85, .5, look.chevron);
  // (clear of the gutter's gratings, and over the bays' own lines)
  for (const t of [-15.5, -10.5, -5.5]) chevron(surface, f, t, half - .45, 1.1, .6, look.paint, ROAD_PAINT);
  // A lamp on each corner of its high end, to find it by after dark
  for (const way of [-1, 1]) lamp(c, f, end - .14, way * (half - .13), f.height(end), site.heading);
  // Where it drops away: black and yellow bars over its frame
  const top = f.height(end), bars = Math.min(.9, top - base - .3);
  hazardBars(surface, f, end, half, top, bars, 7, look.edge, look.dark, f.ju, f.js);
  side(surface, f.at(end, -half), top - bars, f.at(end, half), top - bars, base, base, look.frame, f.ju, f.js);
  // It stands on two wheels under its high end, and a pair of legs at its foot
  for (const a of [-half + .35, half - .35]) {
    block(surface, f, end - .5, a, .26, .62, base, base + .58, look.tyre);
    block(surface, f, 1.4, a * .8, .14, .14, base, f.height(1.4) - .03, look.frame);
  }
}

// Half of the river jump's bridge (see riverJumps in city-jumps.js): two
// lanes of deck from the promenade out over the water, kicked up to its
// broken end, chevrons across its last stretch
function bridgeHalf(c, piece) {
  const size = piece.size, half = size.width / 2, run = size.run, shore = piece.shore, steps = lengths(run, 12);
  const f = frame(c, piece, steps), surface = c.bodies, look = CONCRETE, base = piece.shape.base, slab = 1.1, edge = .5;
  for (let i = 0; i < steps.length - 1; i++) {
    const t0 = steps[i], t1 = steps[i + 1], h0 = f.height(t0), h1 = f.height(t1);
    deck(surface, f, t0, t1, -half, -half + edge, look.edge);
    deck(surface, f, t0, t1, half - edge, half, look.edge);
    // (a carriageway's worth of asphalt with a broken line down its middle)
    deck(surface, f, t0, t1, -half + edge, -.09, look.deck);
    deck(surface, f, t0, t1, .09, half - edge, look.deck);
    deck(surface, f, t0, t1, -.09, .09, i % 2 ? look.deck : look.lane);
    // Over the promenade its sides come down to it. Out over the water it
    // is a slab on its columns, its underside open
    const foot = t => t <= shore ? base : Math.max(base, f.height(t) - slab), f0 = foot(t0), f1 = foot(t1);
    for (const way of [-1, 1]) side(surface, f.at(t0, way * half), h0, f.at(t1, way * half), h1, f0, f1, look.side, f.ru * way, f.rs * way);
    if (t1 > shore) {
      const a = f.at(t0, -half), b = f.at(t1, -half), cc = f.at(t1, half), d = f.at(t0, half);
      underside(surface, a, f0, b, f1, cc, f1, look.under);
      underside(surface, a, f0, cc, f1, d, f0, look.under);
    }
  }
  for (const back of [15.5, 11.5, 7.5, 3.5]) chevron(surface, f, run - back, half - edge - .3, 1.7, .8, look.chevron);
  // Its broken end: hazard bars on a steel edge, and the rebar left standing out
  const top = f.height(run), bottom = top - slab;
  hazardBars(surface, f, run, half, top, .4, 11, look.hazard, look.stripe, f.ju, f.js);
  side(surface, f.at(run, -half), top - .4, f.at(run, half), top - .4, bottom, bottom, look.steel, f.ju, f.js);
  for (let k = 0; k < 9; k++) {
    const a = -half + .5 + (2 * half - 1) * k / 8, out = .5 + ((k * 37) % 5) * .18, y = bottom + .25 + ((k * 53) % 3) * .28;
    block(surface, f, run + out / 2, a, .06, out, y, y + .06, look.rebar);
  }
  // Lamps along its edges, to find it by after dark
  for (const t of [shore + (run - shore) * .45, run - .3]) for (const way of [-1, 1]) lamp(c, f, t, way * (half - .25), f.height(t), piece.heading);
  // Two pairs of columns in the river under the slab
  for (const at of [shore + (run - shore) * .38, shore + (run - shore) * .8]) {
    for (const a of [-half * .6, half * .6]) block(surface, f, at, a, 1, 1, WATER_LEVEL - .3, f.height(at) - slab, look.column);
  }
}

// A mound: turf rising gently from the lawn to a rounded top, with a pair of
// worn tire tracks over it the short way, where it is steepest, so it reads
// as something to jump. Faceted in strips along its long axis (the tracks
// are strips of their own), each spanning the mound from edge to edge.
const TURF = { lawn: COLOURS.lawn, worn: '#869c62', rut: '#7f6c50' };
function mound(c, site) {
  const { rx, rz, height, angle } = site.size, cx = site.u - c.east, cy = site.s - c.start, base = site.shape.base + LIFT;
  const cos = Math.cos(angle), sin = Math.sin(angle), surface = c.bodies, columns = 12;
  // (q is across the tracks, along the long axis, and p along them)
  const point = (q, p) => ({ x: cx + q * cos - p * sin, y: cy + q * sin + p * cos });
  const reach = q => rz * Math.sqrt(Math.max(0, 1 - (q / rx) ** 2));
  const h = (q, p) => { const f = (q / rx) ** 2 + (p / rz) ** 2; return base + height * Math.max(0, 1 - f) ** 2; };
  const rows = [.55, 1.05];
  for (let q = 1.05 + 2.2; q < rx - .6; q += 2.2) rows.push(q);
  rows.push(rx);
  const lines = [...rows.map(q => -q).reverse(), ...rows];
  for (let j = 0; j < lines.length - 1; j++) {
    const q0 = lines[j], q1 = lines[j + 1], r0 = reach(q0), r1 = reach(q1), middle = Math.abs(q0 + q1) / 2;
    const look = middle < .55 ? TURF.worn : middle < 1.05 ? TURF.rut : TURF.lawn;
    for (let i = 0; i < columns; i++) {
      const x0 = -1 + 2 * i / columns, x1 = -1 + 2 * (i + 1) / columns;
      // (the tracks stop short of the lawn, where the mound is barely off it)
      const colour = Math.max(Math.abs(x0), Math.abs(x1)) > .85 ? TURF.lawn : look;
      const a = point(q0, x0 * r0), b = point(q0, x1 * r0), cc = point(q1, x1 * r1), d = point(q1, x0 * r1);
      const ha = h(q0, x0 * r0), hb = h(q0, x1 * r0), hc = h(q1, x1 * r1), hd = h(q1, x0 * r1);
      // (a strip's outer edge at the mound's end is a point)
      if (r0 > 1e-6) surface.slope(a, ha, b, hb, cc, hc, colour);
      if (r1 > 1e-6) surface.slope(a, ha, cc, hc, d, hd, colour);
    }
  }
}
