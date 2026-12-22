import { PAVEMENT_LEVEL as G } from './city-route.js';
import { edgeFacade } from './city-building-parts.js';
import { nightLit } from './city-glass.js';
import { clock } from './city-detail-assets.js';
import { bar, gabled, hipped, loft, turned } from './city-shapes.js';
import { rooftopSolid, tieredSolids } from './city-roof-forms.js';
import { insidePolygon } from '../mapgen/polygon-util.js';

// The last hundred years' tall ones: a viewing tower, a radio house and its
// mast, and a department store. (See tall-landmarks.js for what a kind is.)
const HARBOR = '#4e7686', STONE = '#e3d7bd', TRIM = '#efe4c9', DECK = '#8d9a92', CONCRETE = '#ddd0b7', IRON = '#46565a';
// Glazing by day, and the color of a lit pane (see edgeWindows)
const GLASSES = ['#3a4f59', '#30434c', '#435a63'], GLASS = '#3f5f6c', PALE_GLASS = '#5e8a9a', LIT = '#e3c38d';
const GOLD = '#d8b25a', LEAF = '#6b8f55', SIGNALS = ['#c9463d', '#f2ead6', '#e8b64a', '#3f6f9c', '#f2ead6'];

// The pieces these three share, in a building's own axes: u along the street,
// v into the lot, heights in meters over the pavement. A ring is a list of
// [u, v], anticlockwise.
function pieces({ c, at, bodies, along, solidBody, beacon }) {
  const point = (u, v) => { const p = at(u, v); return { x: p.x, y: p.s }; };
  const map = ring => ring.map(([u, v]) => point(u, v));
  // `n` corners round (u, v), a flat side to the street
  const ngon = (r, n, u = 0, v = 0) => Array.from({ length: n }, (_, k) => { const a = (k - .5) / n * Math.PI * 2 - Math.PI / 2; return [u + Math.cos(a) * r, v + Math.sin(a) * r]; });
  const rect = (w, d, u = 0, v = 0) => [[u - w / 2, v - d / 2], [u + w / 2, v - d / 2], [u + w / 2, v + d / 2], [u - w / 2, v + d / 2]];
  const drum = (ring, y0, y1, colour, lid = colour) => { const m = map(ring); bodies.prism(m, G + y0, G + y1, colour); if (lid) bodies.polygon(m, G + y1, lid); };
  // (what can be seen from below has an underside; the far city leaves them all out)
  const under = (ring, y, colour) => { if (!c.distant) bodies.polygon(map(ring), G + y, colour, null, false); };
  const slab = (ring, y0, y1, colour, lid = colour, below = colour) => { drum(ring, y0, y1, colour, lid); under(ring, y0, below); };
  const taper = (lower, y0, upper, y1, colour) => loft(bodies, map(lower), G + y0, map(upper), G + y1, colour);
  // A turned shape round (u, v), a flat side to the street (see `turned`)
  const turn = (u, v, n, profile, colour) => { const p = at(u, v); turned(bodies, p.x, p.s, profile.map(([r, y, own]) => [r, G + y, own]), n, colour, along - Math.PI / 2 - Math.PI / n); };
  const beam = ([u0, y0, v0], [u1, y1, v1], thick, colour) => { const p = at(u0, v0), q = at(u1, v1); bar(bodies, [p.x, p.s, G + y0], [q.x, q.s, G + y1], thick, colour); };
  // A red lamp for aircraft, bigger far off, where it is a point of light
  const lamp = (u, y, v, size) => beacon(u, G + y, v, c.distant ? size * 1.9 : size);
  // Each side of a ring as a wall (see edgeFacade)
  const walls = ring => { const m = map(ring); return m.map((a, i) => edgeFacade(c, a, m[(i + 1) % m.length])); };
  // A pane on a wall, `light` at night as nightLit has it, or dark. A lit one
  // is a light over the roofs far off.
  const pane = (f, offset, y0, y1, w, colour = GLASS, light = null, out = .05) => {
    const lit = light !== null && c.distant;
    f.add(offset, G + (y0 + y1) / 2, out, w, y1 - y0, .1, lit ? LIT : light === null ? colour : nightLit(colour, light), lit ? 'lit' : 'glass');
  };
  // A pier, a sill or a frame standing `d` out from a wall, from y0 to y1: its
  // faces only, in the body's own mesh, with a face under it if that shows
  const relief = (f, o, y0, y1, w, d, colour, { out = 0, below = false } = {}) => {
    const q = (x, y, z) => f.position(o + x * w / 2, G + y, out + z * d), quad = (i, j, k, l) => { bodies.face(...i, ...j, ...k, colour); bodies.face(...i, ...k, ...l, colour); };
    const [a, b, e, g, h, i, j, k] = [q(-1, y0, 1), q(1, y0, 1), q(1, y1, 1), q(-1, y1, 1), q(-1, y0, 0), q(1, y0, 0), q(1, y1, 0), q(-1, y1, 0)];
    quad(a, b, e, g); quad(h, a, g, k); quad(b, i, j, e); quad(g, e, j, k);
    if (below) quad(h, i, b, a);
  };
  // A pane in each side of a ring, the wall behind them left as their frame
  const glazed = (ring, y0, y1, { colour, light = 0, share = .84, skip = null } = {}) => walls(ring).forEach((f, i) => { if (!skip?.(i)) pane(f, 0, y0, y1, f.span * share, colour, light); });
  // A wall's windows, `floors` of them from `bottom` up and as near `pitch`
  // apart as fits, one in ten lit; `plain` ones (a back's, or high over the
  // street) are only faces on the wall. `skip` leaves out what is offset so.
  const openings = (f, bottom, floors, random, { pitch = 4, w = 1.9, h = 2.2, step = 3.6, frame = TRIM, plain = 2, skip = null } = {}) => {
    const count = Math.max(1, Math.floor((f.span - 1) / pitch)), gap = (f.span - 1) / count, wide = Math.min(w, gap - .7);
    for (let floor = 0; floor < floors; floor++) for (let k = 0; k < count; k++) {
      const o = (k - (count - 1) / 2) * gap, y = G + bottom + floor * step + h / 2, draw = random(), lit = draw < .1;
      if (skip?.(o, floor)) continue;
      const flat = floor >= plain && !c.distant, glass = GLASSES[Math.floor(draw * 30) % 3];
      if (!c.distant) f.add(o, y, .02, wide + .34, h + .34, .08, frame, 'inlay');
      f.add(o, y, flat && !lit ? .06 : .08, wide, h, .1, lit ? LIT : glass, lit ? 'lit' : flat ? 'inlay' : 'glass');
      if (!flat) f.add(o, y - h / 2 - .2, .16, wide + .6, .2, .36, frame);
    }
  };
  // An open rail round the edge of a deck. Its solids have a top, since up
  // here someone on foot is `airborne` and passes whatever has none, and a low
  // one: a helicopter on the deck, its tail out over the rail, clears .7 m
  const rail = (ring, y, colour = IRON, height = 1.1) => {
    if (c.distant) return;
    ring.forEach(([u, v], i) => {
      const [s, t] = ring[(i + 1) % ring.length], long = Math.hypot(s - u, t - v), a = -(t - v) / long * .08, b = (s - u) / long * .08;
      rooftopSolid(c, map([[u + a, v + b], [u - a, v - b], [s - a, t - b], [s + a, t + b]]), G + y + .65, G + y);
      beam([u, y, v], [u, y + height, v], .09, colour);
      for (const h of [height, height * .55]) beam([u, y + h, v], [s, y + h, t], h === height ? .11 : .06, colour);
    });
  };
  // A fin or a leg standing out from (u, v) along the angle `a`: each level is
  // [its outer face's distance, height, width across, thickness], the last closed
  const fin = (a, levels, colour, u = 0, v = 0) => {
    const e = [Math.cos(a), Math.sin(a)], ring = ([r, , w, d]) => [[r - d, -w / 2], [r, -w / 2], [r, w / 2], [r - d, w / 2]].map(([o, t]) => [u + e[0] * o - e[1] * t, v + e[1] * o + e[0] * t]);
    for (let i = 0; i < levels.length - 1; i++) taper(ring(levels[i]), levels[i][1], ring(levels[i + 1]), levels[i + 1][1], colour);
    bodies.polygon(map(ring(levels.at(-1))), G + levels.at(-1)[1], colour);
  };
  // What is solid: a ring up to `top`, from the ground or from `base` up
  const solid = (ring, top, base) => solidBody(map(ring), G + top, base === undefined ? undefined : G + base);
  // or too small or steep for the helicopter to set down on (see roofUnder)
  const peak = (...args) => { for (const made of solid(...args)) made.clutter = true; };
  // and one under a pitched roof, its eaves at `top`: a ridge from one [u, v]
  // to another, `run` from it down to the eaves (see roofSurface)
  const pitched = (ring, top, ridge, from, to, run, { base, gable = false, steep = false } = {}) => {
    const at = ([u, v]) => { const q = point(u, v); return { x: c.east + q.x, z: -(c.start + q.y) }; };
    for (const made of solid(ring, top, base)) { made.ridge = G + ridge; made.pitch = { from: at(from), to: at(to), run, eaves: G + top, gable }; made.clutter = steep; }
  };
  // and under a dome or a vault: [size, height] from its eaves up, `shape` the ring of a size
  const domed = (shape, profile, base) => tieredSolids(c, profile.map(([r, y]) => [map(shape(r)), G + y]), G + base);
  return { bodies, point, map, ngon, rect, drum, under, slab, taper, turn, beam, walls, pane, relief, glazed, openings, rail, fin, solid, peak, pitched, domed, lamp };
}

// The ground a leg stands on that runs out along the angle `a`, from r0 to r1 and w across
const across = (a, r0, r1, w) => [[r0, -w / 2], [r1, -w / 2], [r1, w / 2], [r0, w / 2]].map(([o, t]) => [Math.cos(a) * o - Math.sin(a) * t, Math.sin(a) * o + Math.cos(a) * t]);

// A viewing tower: a glazed cafe at its foot and a gallery over the roofs
const lookout = {
  court: () => 14,
  grounds: { edge: true, features: ['stars', 'terrace'] },
  *build(kit) {
    const { c, variant, W, D, box, bodies, entrance, nameBoard, record } = kit, p = pieces(kit), { ngon, rect } = p;
    const R = Math.min(W, D) / 2;
    if (variant === 0) {
      // A stem of eight ribs that part under the gallery and close round it as petals
      const petal = [[4.6, 5, 1.1, 1.8], [3.3, 13, .95, 1.4], [2.75, 23, .85, 1], [2.6, 34, .8, .9], [3.2, 41, .85, .9], [4.8, 47, 1.05, .8], [6.4, 52, 1.35, .7], [7, 57, 1.5, .65], [6.9, 61, 1.1, .6], [6.3, 64, .45, .45]];
      p.drum(ngon(R - .3, 16), 0, .3, STONE); p.solid(ngon(R - .3, 16), .3); p.solid(ngon(7.4, 16), 4.3);
      { const fall = 1.35 / (R - 5.5) * (R - .5); p.pitched(ngon(R - .5, 16), 4.95, 4.95 + fall, [0, 0], [0, 0], R - .5, { base: 4.3, steep: true }); }
      p.drum(ngon(7.4, 16), .3, 4.3, TRIM, null);
      for (const [y0, y1] of c.distant ? [[.8, 4]] : [[.8, 3.1], [3.25, 4.05]]) p.glazed(ngon(7.4, 16), y0, y1, { share: .9, colour: PALE_GLASS, skip: i => i === 0 });
      p.turn(0, 0, 16, [[7.3, 4.3], [R - .5, 4.3, TRIM], [R - .5, 4.95, HARBOR], [R - .9, 4.95, HARBOR], [4.6, 6.3]], TRIM);
      yield;
      // (far off, a drum behind the ribs for the soffit that is left out there)
      p.turn(0, 0, 8, c.distant ? [[2.3, 5], [1.9, 30], [1.9, 49], [4.2, 49], [4.2, 52.2]] : [[2.3, 5], [1.9, 30], [1.9, 47], [2.6, 50], [5.6, 52.2]], '#ab9d84');
      const ribs = c.distant ? petal.filter((_, i) => i % 2 === 0 || i === 9) : petal;
      for (let k = 0; k < 8; k++) { const a = (k + .5) / 8 * Math.PI * 2; p.fin(a, ribs, '#e8dfca'); p.peak(across(a, 5.5, 7.1, 1.5), 63.4, 48); }
      p.solid(ngon(4.4, 8), 15); p.solid(ngon(3.4, 8), 47); p.solid(ngon(5, 8), 47.5, 41.5); p.solid(ngon(6.2, 12), 60.7, 46.5); p.peak(ngon(2.7, 8), 64.4); p.peak(ngon(.8, 6), 77);
      yield;
      p.drum(ngon(5.6, 16), 52.2, 59.8, TRIM, null);
      for (const y of [52.2, 56.1]) if (!c.distant) p.slab(ngon(5.95, 16), y, y + .7, TRIM);
      for (const y of [53.1, 57]) p.glazed(ngon(5.6, 16), y, y + 2.7, { share: .86 });
      p.slab(ngon(6.2, 16), 59.8, 60.7, HARBOR, DECK);
      p.rail(ngon(6.05, 16), 60.7);
      yield;
      p.drum(ngon(2.1, 8), 60.7, 63.4, TRIM, null);
      p.glazed(ngon(2.1, 8), 61, 63.1, { share: .75 });
      p.turn(0, 0, 8, c.distant ? [[2.7, 63.2], [2.7, 64], [.6, 65.2], [.3, 76.4]] : [[2, 63.2], [2.7, 63.2], [2.7, 63.8], [.8, 65.2], [.55, 68], [1, 68], [1, 68.6], [.42, 68.6], [.3, 76.4]], HARBOR);
      p.lamp(0, 76.7, 0, .7);
      // The way in: a stone porch through the canopy, the name over its doors
      const v = -R + .1;
      p.drum(rect(4.4, R - 7.4, 0, (v - 6.5) / 2), 0, 6, STONE, null);
      for (const side of [-1, 1]) p.slab(rect(.9, R - 6, side * 2.55, (v - 6.4) / 2 - .45), 0, 7.2, CONCRETE);
      p.slab(rect(4.2, R - 6.6, 0, (v - 6.5) / 2 - .3), 6, 6.5, HARBOR);
      p.solid(rect(4.4, R - 7.4, 0, (v - 6.5) / 2), 6.5); for (const side of [-1, 1]) p.solid(rect(.9, R - 6, side * 2.55, (v - 6.4) / 2 - .45), 7.2);
      box(0, G + .15, v - .6, 6.2, .3, 1.3, TRIM); box(0, G + .075, v - 1.1, 6.8, .15, 1.7, STONE); p.solid(rect(6.2, 1.3, 0, v - .6), .3);
      entrance(0, v, 3, 3.2, .3);
      nameBoard(G + 4.05, G + 5.8, 4, v);
      record(77);
    }
    if (variant === 1) {
      // A mast through the roof of a boathouse, a barrel of a gallery round it and a small one over that, stayed like a ship's
      const OAK = '#b08058', STAVES = '#cda474', PITCH = '#566a74', w = R * 2 - 4.4, v = -w / 2;
      p.drum(rect(w + 1.4, w + 1.4), 0, .3, STONE);
      p.drum(rect(w, w), .3, 4.3, '#e6dcc4', null); p.solid(rect(w + 1.4, w + 1.4), .3); p.solid(rect(w, w), 4.3);
      { const half = w / 2 + 1.3; p.pitched(rect(half * 2, half * 2), 4.75, 4.75 + 4.65 / (half - 2.5) * half, [-.01, 0], [.01, 0], half, { base: 4.3, steep: true }); }
      p.slab(rect(w + 2.6, w + 2.6), 4.3, 4.75, OAK, null, '#c9b08a');
      p.taper(rect(w + 2.6, w + 2.6), 4.75, rect(5, 5), 9.4, PITCH);
      p.slab(rect(5, 5), 9.4, 10.3, OAK, OAK);
      yield;
      // (four bays a side between oak posts; the way in takes the middle two)
      p.walls(rect(w, w)).forEach((f, side) => {
        const bay = f.span / 4;
        for (let k = 0; k <= 4; k++) if (side || k !== 2) f.add((k - 2) * (bay - .08), G + 2.3, .1, .36, 4, .32, OAK, 'solid');
        for (let k = 0; k < 4; k++) if (side || k === 0 || k === 3) { p.pane(f, (k - 1.5) * bay, 1.15, 3.65, bay - 1, GLASS, 0); f.add((k - 1.5) * bay, G + .95, .16, bay - .7, .16, .4, TRIM); }
      });
      // Its porch: a gable on two posts, the name across it
      const out = -R + .2, deep = v - out;
      box(0, G + .15, out + deep / 2, 7, .3, deep, STONE);
      for (const u of [-2.9, 2.9]) { p.slab(rect(.5, .5, u, out + .45), .3, 4.2, OAK); p.solid(rect(.5, .5, u, out + .45), 4.2); }
      p.solid(rect(7, deep, 0, out + deep / 2), .3); p.pitched(rect(7, deep + .4, 0, out + deep / 2), 4.75, 7.25, [0, out], [0, v], 3.9, { base: 4.2, gable: true });
      p.slab(rect(7, deep + .4, 0, out + deep / 2), 4.2, 4.75, OAK, null, '#c9b08a');
      { const y = G + 4.75, a = p.point(-3.9, out - .4), b = p.point(3.9, out - .4), d = p.point(3.9, v + 1.6), e = p.point(-3.9, v + 1.6); gabled(bodies, [b, d, e, a], y, 2.5, PITCH, '#e6dcc4'); }
      entrance(0, v, 3, 3.1, .3);
      nameBoard(G + 4.85, G + 6.6, 3.6, out - .4);
      yield;
      const mast = y => 2.4 - (y - 10) * .032;
      p.solid(ngon(2.5, 8), 10.3); p.solid(ngon(2.2, 8), 40); p.solid(ngon(3.6, 12), 40, 31.5); p.pitched(ngon(6, 12), 44.3, 47.6, [0, 0], [0, 0], 6, { base: 35.5, steep: true }); p.peak(ngon(3.7, 8), 52, 44); p.peak(ngon(2.3, 10), 56.8, 51); p.peak(ngon(.8, 6), 71.4);
      p.turn(0, 0, 12, [[mast(9.8), 9.8], [mast(29), 29]], OAK);
      if (!c.distant) {
        for (const y of [13.2, 18.4, 23.6]) p.turn(0, 0, 12, [[mast(y), y], [mast(y) + .2, y], [mast(y) + .2, y + .4], [mast(y), y + .4]], PITCH);
        // (the stair's windows, winding up it)
        const shaft = p.walls(ngon(mast(19), 12));
        for (let k = 0; k < 7; k++) { const y = 11.9 + k * 2.6; shaft[(k * 2) % 12].add(0, G + y + .1, mast(y) - mast(19) + .02, .62, 1.3, .16, TRIM); p.pane(shaft[(k * 2) % 12], 0, y - .4, y + .6, .4, GLASS, 0, mast(y) - mast(19) + .1); }
      }
      p.turn(0, 0, 12, [[mast(28), 28], [3.5, 34], [5, 40.2], [4.7, 40.2], [4.4, 39.1]], STAVES);
      if (!c.distant) for (const y of [34, 38.2]) { const r = 3.5 + (y - 34) * .242; p.turn(0, 0, 12, [[r, y], [r + .2, y], [r + .31, y + .45], [r + .11, y + .45]], PITCH); }
      p.drum(ngon(3.3, 12), 39, 43.5, TRIM, null);
      p.glazed(ngon(3.3, 12), 39.9, 43.1, { share: .84 });
      for (const [a, b] of ngon(4.75, 12)) p.beam([a, 40.2, b], [a, 43.6, b], .3, OAK);
      yield;
      p.turn(0, 0, 12, [[1, 43.5], [6, 43.5], [6, 44.3], [1.5, 47], [1.05, 47], [.85, 53]], PITCH);
      p.turn(0, 0, 10, [[.85, 51], [1.8, 54.2], [2.3, 56.8], [2.1, 56.8], [1.9, 55.8]], STAVES);
      p.turn(0, 0, 8, [[.8, 55.8], [.5, 63], [.3, 71]], OAK);
      // Shrouds from the eaves up to the small nest, rungs across them
      if (!c.distant) for (let k = 0; k < 4; k++) {
        const on = (side, t) => { const a = k * Math.PI / 2 + side * .3 * (1 - t * .35), r = 5.85 + (1.85 - 5.85) * t; return [Math.cos(a) * r, 44.3 + 9.8 * t, Math.sin(a) * r]; };
        for (const side of [-1, 1]) p.beam(on(side, 0), on(side, 1), .13, IRON);
        for (let j = 1; j < 7; j++) p.beam(on(-1, j / 7), on(1, j / 7), .1, IRON);
      }
      // and its signal flags out, down two stays from the masthead (each just
      // too small for the far city to keep: there they would be specks)
      for (const side of [-1, 1]) {
        const on = t => [side * (.35 + 5.45 * t), 69.6 - 25.4 * t], stay = t => { const [u, y] = on(t); return [u, y, 0]; };
        if (!c.distant) p.beam(stay(0), stay(1), .1, IRON);
        for (let k = 0; k < 9; k++) {
          const [a, b] = [on(.08 + k * .1), on(.08 + k * .1 + .038)], corners = [[a[0], a[1]], [b[0], b[1]], [b[0] + side * .95, b[1] + .2], [a[0] + side * .95, a[1] + .2]].map(([u, y]) => { const q = p.point(u, 0); return [q.x, G + y, -q.y]; });
          for (const [i, j, l] of [[0, 1, 2], [0, 2, 3], [2, 1, 0], [3, 2, 0]]) bodies.face(...corners[i], ...corners[j], ...corners[l], SIGNALS[(k * 3 + side + 1) % SIGNALS.length]);
        }
      }
      record(71);
      p.lamp(0, 71.3, 0, .7);
    } else if (variant === 2) {
      // Three legs drawn in to a waist and out again under a wide saucer, a lift up the shaft between them
      const RUST = '#b5654a', STEEL = '#50656d', leg = [[R - .7, .9, 1.7, 2.1], [6.9, 9, 1.45, 1.8], [4.9, 20, 1.25, 1.55], [3.7, 31, 1.15, 1.4], [3.9, 38, 1.2, 1.4], [5.1, 44, 1.4, 1.4], [6.8, 49.6, 1.7, 1.3]];
      const legs = [0, 1, 2].map(k => Math.PI / 2 + k * Math.PI * 2 / 3);
      for (const a of legs) {
        p.fin(a, leg, '#e8dfca');
        const x = R - 1.75, block = (r, y0, y1) => p.drum(ngon(r, 8, Math.cos(a) * x, Math.sin(a) * x), y0, y1, STONE);
        block(1.75, 0, .5); block(1.4, .5, .95); p.solid(ngon(1.75, 8, Math.cos(a) * x, Math.sin(a) * x), .95);
        // (a raked leg is solid in lengths, each as far in and out as it goes there)
        for (let i = 0; i < leg.length - 1; i++) { const [r0, y0, w0, d0] = leg[i], [r1, y1, w1, d1] = leg[i + 1], half = i < 2 ? 2 : 1; for (let k = 0; k < half; k++) { const at = t => r0 + (r1 - r0) * t, s = k / half, e = (k + 1) / half; p.solid(across(a, Math.min(at(s), at(e)) - Math.max(d0, d1), Math.max(at(s), at(e)), Math.max(w0, w1)), y0 + (y1 - y0) * e, i || k ? y0 + (y1 - y0) * s : undefined); } }
      }
      yield;
      // The hall between their feet, six-sided under a wide flat roof
      const hall = ngon(5.4, 6);
      p.drum(ngon(6.2, 6), 0, .3, STONE); p.drum(hall, .3, 4.4, TRIM, null); p.solid(ngon(6.2, 6), .3); p.solid(hall, 4.4); p.solid(ngon(6.6, 6), 5.2, 4.4);
      p.walls(hall).forEach((f, i) => { if (i) for (const k of [-1, 1]) p.pane(f, k * f.span / 4, .8, 4.1, f.span / 2 - .35, PALE_GLASS, 0); });
      p.slab(ngon(6.6, 6), 4.4, 5.2, RUST, DECK, TRIM);
      // (its porch out to the street between the two front legs, the name on its edge)
      const v = -R + .15, deep = R - 5;
      for (const side of [-1, 1]) { p.slab(rect(.45, .45, side * 2.5, v + .35), 0, 4.1, STEEL); p.solid(rect(.45, .45, side * 2.5, v + .35), 4.1); }
      p.solid(rect(6, 4.8, 0, v + 2.4), .3); p.solid(rect(5.8, deep, 0, v + deep / 2), 6.1, 4.1);
      box(0, G + .15, v + 2.4, 6, .3, 4.8, STONE);
      p.slab(rect(5.8, deep, 0, v + deep / 2), 4.1, 6.1, '#e8dfca', DECK, TRIM);
      entrance(0, -5.4 * Math.cos(Math.PI / 6), 3, 3.2, .3);
      nameBoard(G + 4.25, G + 5.95, 5.2, v);
      yield;
      // The lift shaft, ringed, and two decks that tie the legs together
      p.turn(0, 0, 6, [[1.8, 5.2], [1.8, 50]], STEEL);
      if (!c.distant) for (let y = 9; y < 46; y += 4.4) p.slab(ngon(1.98, 6), y, y + .35, TRIM);
      p.slab(ngon(4.6, 6), 15.6, 16.5, RUST, RUST, TRIM);
      p.slab(ngon(3.9, 6), 33.4, 34.3, RUST, RUST, TRIM);
      p.solid(ngon(1.95, 6), 50); p.solid(ngon(4.6, 6), 16.5, 15.6); p.solid(ngon(3.9, 6), 34.3, 33.4);
      p.solid(ngon(5, 12), 50.6, 47.6); p.solid(ngon(8.1, 18), 55.6, 49.8); p.pitched(ngon(5, 12), 59.3, 61.9, [0, 0], [0, 0], 5, { base: 55.6, steep: true }); p.peak(ngon(.9, 6), 71.5, 59);
      yield;
      // The saucer: a ribbed bowl, the gallery, and an open deck on its roof
      p.turn(0, 0, 18, c.distant ? [[5.2, 48], [5.2, 50.6], [7.7, 50.6], [7.7, 51.5], [6.7, 51.5]] : [[1.8, 47], [4.6, 48.6], [7.7, 50.6], [7.7, 51.5], [6.7, 51.5]], TRIM);
      if (!c.distant) for (let k = 0; k < 18; k += 2) { const a = k / 18 * Math.PI * 2 - Math.PI / 2; p.beam([Math.cos(a) * 2, 47, Math.sin(a) * 2], [Math.cos(a) * 7.5, 50.5, Math.sin(a) * 7.5], .3, '#cdbfa2'); }
      p.drum(ngon(6.6, 18), 51.5, 54.7, TRIM, null);
      p.glazed(ngon(6.6, 18), 51.75, 54.5, { share: .88 });
      p.slab(ngon(8.1, 18), 54.7, 55.6, RUST, DECK, TRIM);
      p.rail(ngon(7.9, 18), 55.6);
      yield;
      p.drum(ngon(3.6, 12), 55.6, 58.4, TRIM, null);
      p.glazed(ngon(3.6, 12), 55.9, 58.1, { share: .82 });
      p.turn(0, 0, 12, [[3.4, 58.4], [5, 58.4], [5, 59.3], [1.1, 61.4], [.6, 64], [.32, 71]], RUST);
      record(72);
      p.lamp(0, 71.3, 0, .7);
    }
  },
};

// An open mast: four legs drawing in from `w0` to `w1` apart, crossed in each
// side of each bay. The bays shorten as it narrows, and take the colors in
// turn. Far off its legs are thicker, and it has one brace to a side of each
// bay and not two, a flat strip: the near ones are under a pixel there.
function lattice(p, distant, { u = 0, v = 0, y0, y1, w0, w1, bays, colours, leg = .55, brace = .24 }) {
  const at = i => 1 - (1 - i / bays) ** 1.12;
  const corner = (t, k) => { const h = (w0 + (w1 - w0) * t) / 2, [a, b] = [[-1, -1], [1, -1], [1, 1], [-1, 1]][k % 4]; return [u + a * h, y0 + (y1 - y0) * t, v + b * h]; };
  for (let i = 0; i < bays; i++) {
    const a = at(i), b = at(i + 1), colour = colours[i % colours.length], slim = 1 - .35 * a;
    for (let k = 0; k < 4; k++) {
      p.beam(corner(a, k), corner(b, k), (distant ? leg * 1.35 : leg) * slim, colour);
      const other = (i + k) % 2;
      if (distant) {
        const [ends, wide] = [[corner(a, k + other), corner(b, k + 1 - other)], brace * 1.1];
        const [s, t] = ends.map(([eu, y, ev]) => { const q = p.point(eu, ev); return [[q.x, G + y - wide, -q.y], [q.x, G + y + wide, -q.y]]; });
        for (const [x, y, z] of [[s[0], t[0], t[1]], [s[0], t[1], s[1]]]) { p.bodies.face(...x, ...y, ...z, colour); p.bodies.face(...z, ...y, ...x, colour); }
        continue;
      }
      p.beam(corner(a, k + other), corner(b, k + 1 - other), brace, colour);
      p.beam(corner(a, k + 1 - other), corner(b, k + other), brace, colour);
      p.beam(corner(b, k), corner(b, k + 1), brace * 1.25, colour);
    }
  }
}

// What an open mast is to run into: square lengths of it, each to the height it ends at
function mastSolids(p, u, v, y0, y1, w0, w1, tip, base) {
  for (let i = 0; i < 3; i++) { const w = w0 + (w1 - w0) * i / 3 + .6; p.peak([[u - w / 2, v - w / 2], [u + w / 2, v - w / 2], [u + w / 2, v + w / 2], [u - w / 2, v + w / 2]], y0 + (y1 - y0) * (i + 1) / 3, base); }
  if (tip) p.peak([[u - .4, v - .4], [u + .4, v - .4], [u + .4, v + .4], [u - .4, v + .4]], tip, base);
}
// A dish aerial at (u, v), its face turned the way `a` points
function dish({ point }, bodies, u, y, v, a, r) {
  const e = [Math.cos(a), Math.sin(a)], on = (out, across, up) => { const q = point(u + e[0] * out - e[1] * across, v + e[1] * out + e[0] * across); return [q.x, G + y + up, -q.y]; };
  const rim = Array.from({ length: 10 }, (_, k) => { const t = k / 10 * Math.PI * 2; return on(r * .42, Math.cos(t) * r, Math.sin(t) * r); }), deep = on(0, 0, 0), back = on(-.25, 0, 0);
  rim.forEach((p, k) => { const q = rim[(k + 1) % 10]; bodies.face(...p, ...q, ...deep, '#f1ead8'); bodies.face(...q, ...p, ...back, '#c9c0aa'); });
}

// A station's badge over its door: waves going out in gilt, `size` across half of it
function waves(p, y, v, size, near) {
  if (near) for (const radius of [size * .34, size * .67, size]) for (let k = 0; k < 6; k++) { const on = a => [Math.cos(a) * radius, y + Math.sin(a) * radius, v]; p.beam(on(k / 6 * Math.PI), on((k + 1) / 6 * Math.PI), .16, GOLD); }
}

// Broadcasting studios and their mast
const radio = {
  court: W => Math.min(W, 13),
  grounds: { features: ['posters'] },
  *build(kit) {
    const { c, variant, W, D, front, at, box, bodies, random, entrance, nameBoard, record, facing } = kit, p = pieces(kit), { ngon, rect } = p, near = !c.distant;
    if (variant === 0) {
      // A ship's bow of pale stone in three stages, the mast over it
      const WALL = '#ded3bd', BASE = '#a89c88', BRONZE = '#6f5a3e', STEEL = '#6d8087', OXIDE = '#a04f3f';
      const bow = (w, d, r, v = 0) => { const s = r * (1 - Math.SQRT1_2); return [[-w / 2, v - d / 2 + r], [-w / 2 + s, v - d / 2 + s], [-w / 2 + r, v - d / 2], [w / 2 - r, v - d / 2], [w / 2 - s, v - d / 2 + s], [w / 2, v - d / 2 + r], [w / 2, v + d / 2], [-w / 2, v + d / 2]]; };
      const r = Math.min(8, W * .32), A = bow(W, D, r), B = bow(W - 5, D - 6, r - 1.6, .4), C = ngon(5.6, 8, 0, 1.2);
      p.drum(A, 0, 24.9, WALL, null); p.slab(bow(W + .9, D + .9, r + .2), 24.9, 25.8, TRIM, DECK);
      if (near) p.drum(bow(W + .3, D + .3, r), 0, 1.1, BASE, TRIM);
      p.walls(A).forEach((f, side) => {
        p.openings(f, 7.4, 5, random, { pitch: side > 4 ? 5.2 : 3.05, w: side > 4 ? 2.4 : 1.7, plain: side > 4 ? 0 : 2, frame: '#c3b59b', skip: side === 2 ? (o, floor) => floor === 0 && Math.abs(o) < 4.9 : null });
        if (side < 5) for (const y of [16.9, 24]) f.add(0, G + y, .1, f.span + .1, .4, .3, TRIM);
      });
      yield;
      // The ground floor's tall windows, under a course of stone
      p.walls(A).forEach((f, side) => {
        if (near) f.add(0, G + 6.2, .12, f.span + .1, .6, .34, TRIM);
        const count = Math.max(1, Math.floor((f.span - .6) / 3.1)), step = (f.span - .6) / count;
        for (let k = 0; k < count; k++) {
          const o = (k - (count - 1) / 2) * step;
          if (side === 2 && Math.abs(o) < 4.4) continue;
          f.add(o, G + 3.5, .06, step - .75, 4.1, .14, TRIM);
          p.pane(f, o, 1.6, 5.4, step - 1.05, GLASS, side === 6 ? 2 : 0, .12);
          if (near) f.add(o, G + 4.1, .2, step - 1.05, .12, .1, BRONZE);
        }
      });
      yield;
      p.drum(B, 25.8, 33.6, WALL, null); p.slab(bow(W - 4.2, D - 5.2, r - 1.4, .4), 33.6, 34.5, TRIM, DECK);
      p.walls(B).forEach((f, side) => p.openings(f, 26.9, 2, random, { pitch: side > 4 ? 5.2 : 2.9, w: 1.6, plain: 0, frame: '#c3b59b' }));
      p.drum(C, 34.5, 39.6, WALL, null); p.slab(ngon(6.1, 8, 0, 1.2), 39.6, 40.5, STEEL, DECK);
      p.walls(C).forEach((f, side) => { if (side) for (const k of [-1, 0, 1]) f.add(k * 1.25, G + 37, .1, .62, 3.4, .3, '#8a8477'); });
      if (near) { const q = at(0, 1.2 - 5.6 * Math.cos(Math.PI / 8) - .02); clock(c, q.x, G + 37, q.s, 3.5, facing); }
      yield;
      lattice(p, c.distant, { v: 1.2, y0: 40.5, y1: 66, w0: 5.4, w1: 1.3, bays: 7, colours: [OXIDE] });
      p.slab(rect(4.4, 4.4, 0, 1.2), 53.2, 54, TRIM);
      p.beam([0, 65.4, 1.2], [0, 74, 1.2], .42, TRIM);
      for (const [a, b] of [[-1, -1], [1, 1]]) p.lamp(a * 1.9, 54.4, 1.2 + b * 1.9, .55);
      p.lamp(0, 74.3, 1.2, .7);
      p.solid(A, 25.8); p.solid(B, 34.5); p.solid(ngon(6.1, 8, 0, 1.2), 40.5); mastSolids(p, 0, 1.2, 40.5, 66, 5.4, 1.3, 74.6); p.solid(rect(8, 1.8, 0, front - .5), 8.8);
      // The way in: a stone portal, the waves going out over its name
      p.slab(rect(7.4, 1.3, 0, front - .5), 0, 8.2, TRIM);
      p.slab(rect(8, 1.8, 0, front - .5), 8.2, 8.8, TRIM);
      box(0, G + .06, front - 1.9, 8, .12, 1.6, BASE);
      entrance(0, front - 1.15, 3.4, 3.7);
      nameBoard(G + 4.25, G + 6.2, 6.6, front - 1.15);
      waves(p, 6.35, front - 1.2, 1.55, near);
      record(74.5);
    } else if (variant === 1) {
      // Low studios under a vaulted roof, and a thin slab of a tower end on to the street
      const BRICK = '#b9785c', BAND = '#e6dcc6', sw = 6.4, tu = W / 2 - sw / 2, sd = Math.min(D - 1.5, 19), tv = front + .4 + sd / 2, lw = W - sw + .3, lu = -W / 2 + lw / 2, H = 44;
      p.drum(rect(lw, D, lu), 0, 9.4, BRICK, null); p.slab(rect(lw + .5, D + .8, lu - .15), 9.4, 10.2, BAND, DECK);
      yield;
      // (the big studio's roof, a vault standing out of the flat one)
      p.drum(rect(lw - 4.4, D - 7, lu, 1.6), 10.2, 11.4, BAND, null);
      const half = lw / 2 - 2.2, rise = Math.min(3.6, (lw - 4.4) * .24);
      lunette(p, lu, 1.6, 11.4, half, D - 7, BAND, { rise, roof: HARBOR, n: 6 });
      yield;
      // Its glazed lobby along the street under a deep canopy
      const f = p.walls(rect(lw, D, lu))[0], count = Math.max(3, Math.round((lw - 1) / 3)), step = (lw - 1) / count;
      f.add(0, G + 2.25, .05, lw - .5, 4.5, .12, BAND, 'solid', true);
      for (let k = 0; k < count; k++) { const o = (k - (count - 1) / 2) * step; if (Math.abs(o + lu) < 1.9 + step / 2 - .3) continue; p.pane(f, o, .5, 4.2, step - .3, PALE_GLASS, 0, .14); }
      p.slab(rect(lw - .6, 2.8, lu, front - 1.4), 4.5, 5, BAND);
      for (let k = 0; k <= 2; k++) if (near) p.beam([lu - lw / 2 + 1.1 + k * (lw - 2.2) / 2, 0, front - 2.4], [lu - lw / 2 + 1.1 + k * (lw - 2.2) / 2, 4.5, front - 2.4], .22, IRON);
      entrance(0, front - .02, 3, 3.3, .1);
      nameBoard(G + 5.6, G + 8.8, Math.min(8, lw * .45));
      p.walls(rect(lw, D, lu)).forEach((f, side) => { if (side > 1) p.openings(f, 1.6, 2, random, { pitch: 4.4, w: 2.6, h: 2.1, step: 4, plain: 1, frame: BAND }); });
      { // The meridian: a globe of hoops standing on the canopy
        const u = lu - lw / 2 + 2.9, y = 7.9, r = 2.2, v = front - 1.4;
        p.drum(ngon(.7, 8, u, v), 5, 5.55, BAND);
        if (near) for (let h = 0; h < 3; h++) for (let k = 0; k < 14; k++) {
          const on = t => { const a = t / 14 * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r, b = (h + .5) * Math.PI / 2; return h === 2 ? [u + x, y, v + z] : [u + x * Math.cos(b), y + z, v + x * Math.sin(b)]; };
          p.beam(on(k), on(k + 1), .17, GOLD);
        }
      }
      yield;
      // The tower: ribs up its long sides, windows between them, a lit strip up its end
      const T = rect(sw, sd, tu, tv), sides = p.walls(T), floors = 11, bays = Math.max(3, Math.round((sd - 1.6) / 3.4)), wide = (sd - 1.6) / bays;
      p.drum(T, 0, H - 1, BRICK, null); p.slab(rect(sw + 1, sd + 1, tu, tv), H - 1, H, BAND, DECK);
      for (const i of [1, 3]) {
        for (let k = 0; k <= bays; k++) p.relief(sides[i], (k - bays / 2) * wide, i === 1 ? 0 : 10.2, H - 1, .5, .6, BAND);
        for (let floor = i === 1 ? 0 : 2; floor < floors; floor++) {
          yield;
          for (let k = 0; k < bays; k++) { const lit = random() < .14, y = 3 + floor * 3.6; sides[i].add((k - (bays - 1) / 2) * wide, G + y + 1.25, .05, wide - 1.1, 2.3, .1, lit ? LIT : '#4d6a75', lit ? 'lit' : 'glass'); }
        }
      }
      for (const i of [0, 2]) {
        sides[i].add(0, G + H / 2 + 2.3, .05, 2.9, H - 7.4, .14, BAND, 'solid', true);
        for (let floor = 0; floor < floors - 1; floor++) p.pane(sides[i], 0, 6.4 + floor * 3.6, 9.55 + floor * 3.6, 2.3, PALE_GLASS, i ? 2 : 1, .14);
      }
      yield;
      p.drum(rect(4.4, 6, tu, tv + sd / 2 - 4), H, H + 3.2, BAND, null);
      p.glazed(rect(4.4, 6, tu, tv + sd / 2 - 4), H + .5, H + 2.9, { share: .8 });
      p.slab(rect(5.2, 6.8, tu, tv + sd / 2 - 4), H + 3.2, H + 4.1, HARBOR);
      const mv = tv - sd / 2 + 3.4, IRONWORK = '#59625f';
      p.slab(rect(4.6, 4.6, tu, mv), H, H + 1, BAND);
      lattice(p, c.distant, { u: tu, v: mv, y0: H + 1, y1: 65, w0: 3.7, w1: 1.1, bays: 5, colours: [IRONWORK], leg: .44, brace: .15 });
      p.slab(rect(3.3, 3.3, tu, mv), 54, 54.8, BAND);
      for (const [a, y] of [[-Math.PI * .5, 57.4], [Math.PI * .85, 57], [Math.PI * .2, 51.4]]) dish(p, bodies, tu + Math.cos(a) * 1.5, y, mv + Math.sin(a) * 1.5, a, 1.5);
      p.beam([tu, 64.6, mv], [tu, 72.4, mv], .4, BAND);
      p.lamp(tu - 1.4, 55.2, mv - 1.4, .5); p.lamp(tu, 72.7, mv, .7);
      p.solid(rect(lw, D, lu), 10.2); p.solid(rect(lw - 4.4, D - 7, lu, 1.6), 11.4); p.domed(q => rect(2 * q, D - 7, lu, 1.6), [0, 1, 2, 3].map(k => [Math.cos(k * Math.PI / 6) * half, 11.4 + Math.sin(k * Math.PI / 6) * rise]), 10.2);
      p.solid(rect(lw - .6, 2.8, lu, front - 1.4), 5, 4.5); p.solid(ngon(2.2, 8, lu - lw / 2 + 2.9, front - 1.4), 10.1, 5); for (let k = 0; k <= 2; k++) p.solid(rect(.3, .3, lu - lw / 2 + 1.1 + k * (lw - 2.2) / 2, front - 2.4), 4.5);
      p.solid(rect(sw + 1, sd + 1, tu, tv), H); p.solid(rect(5.2, 6.8, tu, tv + sd / 2 - 4), H + 4.1); mastSolids(p, tu, mv, H + 1, 65, 3.7, 1.1, 73);
      record(73);
    } else {
      // A round studio and a street range, and the great mast standing in the yard behind
      const BRICK = '#b98566', RED = '#b04a3a', WHITE = '#efe6d2', foot = Math.min(7.8, W * .34, D * .36), r = Math.min((W - foot - 2) / 2, D * .31), range = Math.min(7.4, D - foot - 2.6);
      const S = rect(W * .94, range, 0, front + range / 2), su = -W / 2 + r + .3, sv = D / 2 - r - .3, mu = W / 2 - foot / 2 - 1, mv = D / 2 - foot / 2 - 1;
      p.drum(S, 0, 8, STONE, null); p.slab(rect(W * .94 + .8, range + .8, 0, front + range / 2), 8, 8.8, TRIM, DECK);
      if (near) p.drum(rect(W * .94 + .24, range + .24, 0, front + range / 2), 0, .9, '#b3a78f', TRIM);
      p.walls(S).forEach((f, side) => {
        if (!near) return;
        f.add(0, G + 4.55, .1, f.span + .1, .34, .3, TRIM);
        if (!side) for (const o of [-1, 1]) for (const at of [f.span / 2 - .5, 4.05]) f.add(o * at, G + 4.4, .12, .9, 7.2, .34, TRIM);
      });
      p.walls(S).forEach((f, side) => p.openings(f, 1.6, 2, random, { pitch: 3.3, w: 1.8, step: 3.5, frame: '#c9bc9f', plain: side ? 0 : 2, skip: side === 0 ? o => Math.abs(o) < 4.2 : side === 2 ? o => -o < su + r + .6 : null }));
      // (its way in under a taller front, the waves going out over the name)
      p.slab(rect(6.4, 2.4, 0, front + .2), 0, 11.6, TRIM); p.slab(rect(7, 3, 0, front + .2), 11.6, 12.2, HARBOR);
      box(0, G + .06, front - 1.7, 6.6, .12, 1.4, '#b3a78f');
      entrance(0, front - 1, 3, 3.3);
      nameBoard(G + 4.1, G + 6.8, 5.6, front - 1);
      waves(p, 7.4, front - 1.05, 2.3, near);
      yield;
      // (the studio: brick between ribs, a lit lantern on its roof)
      p.drum(ngon(r, 16, su, sv), 0, 13, BRICK, null);
      p.walls(ngon(r, 16, su, sv)).forEach((f, i) => { f.add(0, G + 6.4, .16, .5, 12.8, .34, STONE); if (i % 2 === 0) p.pane(f, f.span / 4 + .1, 9, 11.4, f.span / 2 - .5, GLASS, null); });
      p.turn(su, sv, 16, near ? [[r - .1, 12.8], [r + .55, 12.8], [r + .55, 13.7], [r - .2, 13.7], [r * .62, 15.4]] : [[r + .55, 12.8], [r + .55, 13.7], [r * .62, 15.4]], TRIM);
      p.turn(su, sv, 16, [[r + .1, 13.75], [r * .6, 15.5]], HARBOR);
      p.drum(ngon(r * .56, 12, su, sv), 15, 18, TRIM, null); p.glazed(ngon(r * .56, 12, su, sv), 15.6, 17.8, { share: .86 });
      p.turn(su, sv, 12, [[r * .5, 18], [r * .72, 18], [r * .72, 18.7], [0, 20.6]], HARBOR);
      yield;
      // The mast's yard, walled, and its four feet
      { const yard = foot + 1.9; parapet(p, rect(yard, yard, mu, mv), rect(yard - .6, yard - .6, mu, mv), 0, 1.3, .12, STONE, near, '#a9a08e'); }
      for (const [a, b] of rect(foot - .4, foot - .4, mu, mv)) p.drum(rect(1.5, 1.5, a, b), 0, 1.1, TRIM);
      lattice(p, c.distant, { u: mu, v: mv, y0: 1, y1: 28, w0: foot, w1: 3.9, bays: 5, colours: [RED, WHITE], leg: .75, brace: .3 });
      p.slab(rect(5.2, 5.2, mu, mv), 28, 28.9, WHITE, DECK); p.rail(rect(5, 5, mu, mv), 28.9);
      yield;
      lattice(p, c.distant, { u: mu, v: mv, y0: 28.9, y1: 64, w0: 3.6, w1: 1.1, bays: 8, colours: [RED, WHITE], leg: .55, brace: .22 });
      for (const [a, y] of [[-Math.PI * .5, 31.4], [Math.PI * .95, 31], [-Math.PI * .7, 40]]) dish(p, bodies, mu + Math.cos(a) * 2, y, mv + Math.sin(a) * 2, a, 1.6);
      p.beam([mu, 63.6, mv], [mu, 73, mv], .42, WHITE);
      for (const [a, b] of [[-1, -1], [1, 1]]) p.lamp(mu + a * 2.4, 30.3, mv + b * 2.4, .55);
      p.lamp(mu, 73.3, mv, .7);
      p.solid(S, 8.8); p.solid(rect(7, 3, 0, front + .2), 12.2); p.solid(ngon(r + .4, 16, su, sv), 13.7); p.domed(q => ngon(q, 16, su, sv), [[r + .1, 13.75], [r * .6, 15.5]], 13); p.solid(ngon(r * .58, 12, su, sv), 18); p.pitched(ngon(r * .72, 12, su, sv), 18.7, 20.6, [su, sv], [su, sv], r * .72, { base: 18 });
      p.solid(rect(foot + 1.9, foot + 1.9, mu, mv), 1.3); mastSolids(p, mu, mv, 1, 28, foot, 3.9); p.solid(rect(5.2, 5.2, mu, mv), 28.9, 27); mastSolids(p, mu, mv, 28.9, 64, 3.6, 1.1, 73.6);
      record(73.6);
    }
  },
};

// A rectangle with its corners rounded in `n` facets each. Its sides in order:
// the front left corner's, the front, the front right's, the right side, and so on.
const soft = (w, d, r, n = 3, v = 0) => [[-1, -1, Math.PI], [1, -1, Math.PI * 1.5], [1, 1, 0], [-1, 1, Math.PI / 2]].flatMap(([a, b, from]) =>
  Array.from({ length: n + 1 }, (_, k) => { const t = from + k / n * Math.PI / 2; return [a * (w / 2 - r) + Math.cos(t) * r, v + b * (d / 2 - r) + Math.sin(t) * r]; }));

// One with its front corners cut off `k` in: the left cut, the front, the right cut, the right side, the back and the left side
const trim = (w, d, k, v = 0) => [[-w / 2, v - d / 2 + k], [-w / 2 + k, v - d / 2], [w / 2 - k, v - d / 2], [w / 2, v - d / 2 + k], [w / 2, v + d / 2], [-w / 2, v + d / 2]];

// What stands in a store's window, on a floor at `y`, `out` from the wall
const BACKDROP = '#c3b08c', DRESSES = ['#c9463d', '#3f6f9c', '#e8b64a', '#7a3b5a', '#4f8a72', '#efe4d2'];
function display(p, f, o, y, out, w, pick) {
  const form = (u, colour) => {
    const q = f.position(o + u, 0, out);
    turned(p.bodies, q[0], -q[2], [[.06, 0, '#3d3a36'], [.06, .45], [.42, .45], [.17, 1.15], [.25, 1.5], [.08, 1.72, '#e6d6bd'], [.08, 1.86]].map(([r, h, own]) => [r, G + y + h, own]), 6, colour);
  };
  const thing = (u, h0, w1, h, d, colour, back = 0) => p.relief(f, o + u, y + h0, y + h0 + h, w1, d, colour, { out: out - back - d / 2 });
  const tint = k => DRESSES[(pick * 7 + k) % DRESSES.length];
  if (pick % 4 === 0) { form(-w * .28, tint(0)); form(0, tint(1)); form(w * .28, tint(2)); }
  else if (pick % 4 === 1) { // an armchair and a standard lamp
    thing(-.5, .12, 1.3, .4, .5, tint(0)); thing(-.5, .5, 1.3, .7, .16, tint(0), .2); for (const s of [-1, 1]) thing(-.5 + s * .6, .12, .16, .66, .5, tint(0));
    const q = f.position(o + w * .3, 0, out); turned(p.bodies, q[0], -q[2], [[.06, 0, '#6f5a3e'], [.06, 1.4], [.42, 1.4], [.2, 1.9]].map(([r, h, own]) => [r, G + y + h, own]), 6, '#f0dcae');
  } else if (pick % 4 === 2) { // presents, piled up
    for (const [u, h0, s, k] of [[-.95, 0, .9, 0], [.1, 0, 1.05, 1], [1, 0, .7, 2], [-.4, .9, .7, 3]]) { thing(u, h0, s, s * .85, .5, tint(k)); thing(u, h0, s * .16, s * .85 + .03, .54, '#f4ecd8'); }
  } else { form(-w * .3, tint(3)); thing(.1, 0, 1.1, .7, .46, '#8a5a3c'); thing(.1, .7, .85, .5, .4, '#b98a5c'); thing(1.1, 0, .55, 1.1, .4, tint(1)); }
}
// Bays as near BAY wide as fit along a wall from one offset to another (none
// where there is hardly room for one)
const BAY = 5.4;
const between = (from, to) => { if (to - from < 2.4) return []; const n = Math.max(1, Math.round((to - from) / BAY)), w = (to - from) / n; return Array.from({ length: n }, (_, k) => ({ o: from + (k + .5) * w, w })); };
// A store's ground floor round a ring: display windows .9 m deep between
// piers, lit from behind, under whatever stands over them from `top` up.
// `bays(side, f)` lists a wall's windows (see between); the rest is wall.
function* shopfront(p, near, ring, top, { pier, base, frame, bays, seed = 0 }) {
  const depth = .9;
  if (!near) p.drum(ring, 0, top, pier, null);
  else {
    const inner = ring.map((q, i) => { const a = ring[(i + ring.length - 1) % ring.length], b = ring[(i + 1) % ring.length], n = (s, t) => { const l = Math.hypot(t[0] - s[0], t[1] - s[1]); return [(t[1] - s[1]) / l, -(t[0] - s[0]) / l]; }, [m, o] = [n(a, q), n(q, b)], k = depth / (1 + m[0] * o[0] + m[1] * o[1]); return [q[0] - (m[0] + o[0]) * k, q[1] - (m[1] + o[1]) * k]; });
    p.drum(inner, 0, top, pier, null);
  }
  for (const [side, f] of p.walls(ring).entries()) {
    yield;
    const list = bays(side, f), half = f.span / 2, slim = f.span < 4, wide = slim ? .3 : .8, edges = new Set();
    let at = -half;
    for (const { o, w } of [...list, { o: half + 1, w: 2 }]) {
      if (near && o - w / 2 - at > .05) p.relief(f, (at + o - w / 2) / 2, 0, top, o - w / 2 - at, depth, pier, { out: -depth });
      at = o + w / 2;
      if (o <= half) { edges.add((o - w / 2).toFixed(3)); edges.add(at.toFixed(3)); }
    }
    if (near) for (const edge of edges) {
      const o = Math.max(-half + wide / 2, Math.min(half - wide / 2, Number(edge)));
      p.relief(f, o, 0, top, wide, depth + .07, pier, { out: -depth }); if (!slim) p.relief(f, o, 0, .6, wide + .16, depth + .15, base, { out: -depth });
    }
    list.forEach(({ o, w: bay }, k) => {
      const w = bay - wide;
      if (!near) { p.pane(f, o, .6, top - .3, w - .1, GLASS, 0); return; }
      p.relief(f, o, 0, .56, w, depth + .02, base, { out: -depth });
      p.pane(f, o, .56, top - .05, w, BACKDROP, 0, -depth + .05);
      p.relief(f, o, top - .61, top - .49, w, .14, frame, { out: -.17, below: true });
      if (slim) return;
      for (const s of [-1, 1]) p.relief(f, o + s * w / 6, .56, top, .08, .1, frame, { out: -.15 });
      display(p, f, o, .56, -.48, w, k + side * 3 + seed);
    });
  }
}
// A store's front door is in the middle of a DOOR wide wall, with glass either side of it
const DOOR = 9.8;
const flanks = (p, f, frame, near) => { for (const s of [-1, 1]) { if (near) p.relief(f, s * 3.55, .1, 3.75, 1.9, .12, frame); p.pane(f, s * 3.55, .5, 3.6, 1.6, GLASS, 0, .12); } };
// Doors on any wall, as `entrance` has them on the front
function doorway(p, f, o, w, h, { frame = TRIM, level = .1, out = 0, near } = {}) {
  f.add(o, G + level + h / 2, out + .04, w + .3, h + .24, .16, frame, 'solid', true);
  p.pane(f, o, level, level + h, w, '#375563', 0, out + .14);
  if (!near) return;
  f.add(o, G + level + h / 2, out + .2, .08, h, .08, frame); f.add(o, G + level + 2.3, out + .2, w, .08, .08, frame);
  for (const s of [-1, 1]) f.add(o + s * .16, G + level + 1.2, out + .26, .05, .42, .07, GOLD);
}
// The ground floor of a store's back: loading doors under a hood between high
// windows, and a staff door
function yardDoors(p, f, frame, near) {
  if (!near) return;
  const count = Math.max(4, Math.round(f.span / 6) & ~1), step = f.span / count;
  for (let k = 0; k < count; k++) {
    const o = (k - (count - 1) / 2) * step;
    if (Math.abs(o) > step) { if (k === count / 2 + 1) continue; p.relief(f, o, 1.95, 3.75, 3.7, .1, frame, { below: true }); p.pane(f, o, 2.1, 3.6, 3.4, GLASS, 2, .08); continue; }
    p.relief(f, o, 0, 3.75, 4.3, .12, frame);
    for (let i = 0; i < 4; i++) f.add(o, G + .47 + i * .88, .15, 3.8, .8, 0, '#8d9893', 'inlay');
  }
  p.relief(f, 0, 3.9, 4.1, step * 2 + .6, 1.6, frame, { below: true });
  p.relief(f, step * 1.5, 0, 2.6, 1.7, .1, frame); f.add(step * 1.5, G + 1.25, .13, 1.3, 2.4, 0, '#5d6b68', 'inlay');
}

// What goes on a store's roof: a lantern light over the hall below, a stair
// head, tables under parasols and long planters
function lanternLight(p, u, v, w, d, y, colour, near) {
  const ring = [[u - w / 2, v - d / 2], [u + w / 2, v - d / 2], [u + w / 2, v + d / 2], [u - w / 2, v + d / 2]], out = ring.map(([a, b]) => [a + Math.sign(a - u) * .5, b + Math.sign(b - v) * .5]);
  p.drum(ring, y, y + 2.2, TRIM, null);
  p.walls(ring).forEach(f => { const n = Math.max(1, Math.round(f.span / 3.2)); for (let k = 0; k < n; k++) p.pane(f, (k - (n - 1) / 2) * f.span / n, y + .5, y + 1.95, f.span / n - .35, PALE_GLASS, 0); });
  p.drum(out, y + 2.2, y + 2.6, colour, null); if (near) p.under(out, y + 2.2, TRIM);
  hipped(p.bodies, p.map(out), G + y + 2.6, 1.7, colour);
  { const h = Math.min(w, d) / 2 + .5, along = Math.max(0, (w - d) / 2); p.pitched(out, y + 2.6, y + 4.3, [u - along - .01, v], [u + along + .01, v], h); }
}
function stairHead(p, u, v, y, colour, wall) {
  const ring = [[u - 1.9, v - 1.5], [u + 1.9, v - 1.5], [u + 1.9, v + 1.5], [u - 1.9, v + 1.5]];
  p.drum(ring, y, y + 2.9, wall, null); p.slab(ring.map(([a, b]) => [a + Math.sign(a - u) * .25, b + Math.sign(b - v) * .25]), y + 2.9, y + 3.3, colour);
  p.pane(p.walls(ring)[0], .6, y + .1, y + 2.3, 1.1, GLASS, 2); p.solid(ring, y + 3.3);
}
const parasol = (p, u, v, y, colour, near) => { p.pitched(p.ngon(1.75, 8, u, v), y + 2.15, y + 3, [u, v], [u, v], 1.75, { base: y + 2.1, steep: true }); p.turn(u, v, 8, near ? [[.06, y], [.06, y + 2.1], [1.75, y + 2.1], [0, y + 3]] : [[1.75, y + 2.1], [0, y + 3]], colour); if (near) p.turn(u, v, 6, [[.12, y, '#8a7a5c'], [.1, y + .72], [.62, y + .72], [.62, y + .8]], '#d9c49a'); };
function planter(p, u, v, w, d, y) {
  const ring = (a, b) => [[u - a / 2, v - b / 2], [u + a / 2, v - b / 2], [u + a / 2, v + b / 2], [u - a / 2, v + b / 2]];
  p.drum(ring(w, d), y, y + .5, '#c3b596'); p.taper(ring(w - .2, d - .2), y + .5, ring(w - .5, d - .5), y + 1.25, LEAF); p.bodies.polygon(p.map(ring(w - .5, d - .5)), G + y + 1.25, LEAF); p.solid(ring(w, d), y + 1.2);
}
// A roof's edge: a low wall round it, the deck inside
function parapet(p, outer, inner, y0, y1, deck, colour, near, floor = DECK) {
  p.drum(outer, y0, y1, colour, null);
  p.bodies.polygon(p.map(inner), G + deck, floor);
  if (near) { p.bodies.wall(p.map(inner), G + y1, G + deck, colour, true); p.bodies.polygon(p.map(outer), G + y1, colour, null, true, [p.map(inner)]); }
  else p.bodies.polygon(p.map(outer), G + deck - .02, colour);
}
// A half-round gable on a wall's top at `y`, `r` across half of it and `d`
// thick: with a `roof` and a lower `rise`, a barrel vault from front to back
function lunette(p, u, v, y, r, d, colour, { rise = r, roof = colour, n = 8 } = {}) {
  const on = (k, b) => { const a = k / n * Math.PI, q = p.point(u + Math.cos(a) * r, v + b * d / 2); return [q.x, G + y + Math.sin(a) * rise, -q.y]; }, mid = b => { const q = p.point(u, v + b * d / 2); return [q.x, G + y, -q.y]; };
  for (let k = 0; k < n; k++) {
    p.bodies.face(...mid(-1), ...on(k, -1), ...on(k + 1, -1), colour); p.bodies.face(...mid(1), ...on(k + 1, 1), ...on(k, 1), colour);
    p.bodies.face(...on(k, 1), ...on(k + 1, 1), ...on(k + 1, -1), roof); p.bodies.face(...on(k, 1), ...on(k + 1, -1), ...on(k, -1), roof);
  }
}
// A flag flying along the street from its pole
function flag(p, u, v, y, high, colour, near) {
  if (!near) return;
  p.beam([u, y, v], [u, y + high, v], .14, TRIM);
  const at = (a, b, w) => { const q = p.point(u + a, v + w); return [q.x, G + y + high - .15 - b, -q.y]; }, [a, b, d, e, g, h] = [at(.07, 0, 0), at(.07, 1.5, 0), at(1.2, 1.6, .28), at(1.2, .1, .28), at(2.3, 1.45, -.1), at(2.3, -.05, -.1)];
  for (const q of [[a, b, d, e], [e, d, g, h]]) { p.bodies.face(...q[0], ...q[1], ...q[2], colour); p.bodies.face(...q[0], ...q[2], ...q[3], colour); p.bodies.face(...q[2], ...q[1], ...q[0], colour); p.bodies.face(...q[3], ...q[2], ...q[0], colour); }
}
// A striped awning over a window, `drop` under its top at its front edge
function awning(p, f, o, w, top, colour, near) {
  const stripes = near ? Math.max(5, Math.round(w / .62) | 1) : 1, reach = 1.5, drop = .75;
  // (from `l` to `r`: the slope and the valance hanging off it, seen from over it or from beneath)
  const cloth = (l, r, tint, over) => {
    const at = (x, y, out) => f.position(x, G + y, out), a = at(l, top, .1), b = at(r, top, .1), d = at(r, top - drop, reach), e = at(l, top - drop, reach), g = at(r, top - drop - .3, reach), h = at(l, top - drop - .3, reach);
    for (const q of [[a, e, d, b], [e, h, g, d]]) { const [s, t, u, v] = over ? q : q.reverse(); p.bodies.face(...s, ...t, ...u, tint); p.bodies.face(...s, ...u, ...v, tint); }
  };
  for (let k = 0; k < stripes; k++) cloth(o + (k / stripes - .5) * w, o + ((k + 1) / stripes - .5) * w, k % 2 ? '#efe4cb' : colour, true);
  if (near) cloth(o - w / 2, o + w / 2, colour, false);
}
// The corners over a round-headed window: the wall in front of a square pane
function archHead(p, f, o, w, spring, colour, out = .12) {
  const r = w / 2, at = (x, y) => f.position(o + x, G + y, out), n = 3;
  for (const s of [-1, 1]) for (let k = 0; k < n; k++) {
    const on = t => at(s * Math.cos(t / n * Math.PI / 2) * r, spring + Math.sin(t / n * Math.PI / 2) * r), corner = at(s * r, spring + r), a = on(k), b = on(k + 1);
    if (s > 0) p.bodies.face(...a, ...corner, ...b, colour); else p.bodies.face(...b, ...corner, ...a, colour);
  }
}

// The front corner nearest a street corner, which has the tower: -1 the left, 1 the right
function cornerOf({ W, front, onLot }) {
  const reach = side => { let out = 0; while (out < 40 && onLot(side * (W / 2 + out), front + 2)) out += 1; return out; };
  return reach(-1) <= reach(1) ? -1 : 1;
}
// A department store: windows to look in at all along its streets, a tower
// over the corner and something to go up to the roof for
const emporium = {
  court: W => W * .6,
  grounds: { cover: '#cbbd9e', edge: true, features: ['terrace', 'reading'] },
  // (no tree before the doors at the corner)
  held: g => { const hand = cornerOf(g); return [{ u: hand * (g.W / 2 + 3), v: g.front - 3, w: 7, d: 7 }]; },
  *build(kit) {
    const { c, place, variant, W, D, front, random, onLot, at, facing, sign, entrance, nameBoard, record, glow } = kit, p = pieces(kit), { ngon, rect } = p, near = !c.distant;
    const hand = cornerOf({ W, front, onLot }), seed = Math.abs(Math.round(place.s + place.u));
    // (the name again over the corner's doors, square to the corner)
    const cornerName = (u, v, y, h, side) => { if (near && sign) { const q = at(u, v); c.signFace('sign-board', sign, q.x, G + y, q.s, facing + side * Math.PI / 4, h * sign.aspect, h, .06, .09); } };
    if (variant === 0) {
      // Long bands of glass round soft corners, and a glass stair at one of them like a lantern
      const WALL = '#ead9bd', GREEN = '#4d7f6e', DARK = '#3f4a47', H0 = 5, step = 4.3, floors = 4, top = H0 + floors * step, r = 5.4;
      const du = hand * (W / 2 - 4.7), dv = front + 4.7, inDrum = (margin = .3) => (x, y) => { const q = p.point(du, dv); return Math.hypot(x - q.x, y - q.y) < r + margin; };
      const body = soft(W, D, 5), over = 4.8;
      // (its windows stop short of the drum, which hides the corner behind it, and the back is a plain wall)
      const drumBy = hand < 0 ? { corner: [0, 1, 2], wall: 15 } : { corner: [4, 5, 6], wall: 7 }, reachOf = { [-hand]: W / 2 - 5, [hand]: W / 2 - 7.7 };
      const bays = (side, { span }) => side === 11 || drumBy.corner.includes(side) ? []
        : side === 3 ? [...between(-reachOf[-1], -DOOR / 2), ...between(DOOR / 2, reachOf[1])]
        : side === drumBy.wall ? (hand < 0 ? between(-span / 2, span / 2 - 2.7) : between(-span / 2 + 2.7, span / 2)) : between(-span / 2, span / 2);
      yield* shopfront(p, near, body, 4.4, { pier: WALL, base: DARK, frame: DARK, bays, seed });
      yardDoors(p, p.walls(body)[11], DARK, near);
      yield;
      // (the canopy all round, and one of its own round the drum)
      p.slab(soft(W + 3.4, D + 3.4, 6.7), 4.4, 5, GREEN, '#5b8d7c', TRIM);
      p.drum(body, 5, top + 1.5, WALL, null);
      yield;
      for (let floor = 0; floor < floors; floor++) {
        const y0 = H0 + 1.25 + floor * step, y1 = y0 + 2.5;
        for (const [side, f] of p.walls(body).entries()) {
          const count = f.span > 6 ? Math.max(2, Math.round(f.span / 8)) : 1, w = f.span / count, back = side > 9 && side < 13 && near;
          for (let k = 0; k < count; k++) {
            const o = (k - (count - 1) / 2) * w, draw = random(), q = f.position(o, 0, 0);
            if (inDrum()(q[0], -q[2]) || (side === 3 && Math.abs(o) + w / 2 < over)) continue;
            // (the front's glass stops against the bay over its door)
            const cut = side === 3 && Math.abs(o) - w / 2 < over ? over - (Math.abs(o) - w / 2) : 0, wide = w - cut - (count > 1 ? .12 : .02), mid = o + Math.sign(o) * cut / 2;
            if (back && draw >= .3) f.add(mid, G + (y0 + y1) / 2, .02, wide, y1 - y0, .1, '#2f424b', 'inlay');
            else p.pane(f, mid, y0, y1, wide, draw < .6 ? GLASS : '#466873', draw < .3 ? 0 : draw < .45 ? 2 : null, .02);
            if (near && count > 1) for (let m = 1; m < 4; m++) f.add(mid - wide / 2 + m * wide / 4, G + (y0 + y1) / 2, .08, .1, y1 - y0, 0, WALL, 'inlay');
          }
          yield;
        }
        if (near) p.slab(soft(W + .36, D + .36, 5.18), y0 - .3, y0 - .02, TRIM);
      }
      p.slab(soft(W + .7, D + .7, 5.35), top + 1.2, top + 2, GREEN, null, TRIM);
      p.bodies.polygon(p.map(body), G + top + 1.5, DECK); if (near) p.bodies.wall(p.map(soft(W - .3, D - .3, 4.85)), G + top + 2, G + top + 1.5, WALL, true);
      yield;
      // The bay over the front door: the name, and three tall lights up it
      const bay = rect(over * 2, 1.2, 0, front + .2);
      p.slab(bay, 5, top + 4, WALL, TRIM); p.slab(rect(over * 2 + .5, 1.7, 0, front + .2), top + 4, top + 4.6, GREEN);
      for (const o of [-1, 0, 1]) p.pane(p.walls(bay)[0], o * 2.7, 9.6, top + 2.6, 1.7, PALE_GLASS, 0);
      if (near) for (const y of [13.4, 17.4]) p.walls(bay)[0].add(0, G + y, .14, 7.6, .3, .16, GREEN);
      entrance(0, front - .02, 4.2, 3.5); flanks(p, p.walls(body)[3], DARK, near); nameBoard(G + 5.3, G + 8.7, 8.4, front - .4);
      yield;
      // The drum: three pairs of doors at its foot, glass all the way up, and discs stacked on it round a flagstaff
      const drum = ngon(r, 12, du, dv), doorSide = hand < 0 ? 10.5 : 1.5, high = 36.6;
      p.drum(drum, 0, high, '#dccaa9', null);
      p.walls(drum).forEach((f, i) => {
        const q = f.position(0, 0, .5), hidden = insidePolygon({ x: q[0], y: -q[2] }, p.map(body));
        if (Math.min(Math.abs(i - doorSide), 12 - Math.abs(i - doorSide)) < 1) doorway(p, f, 0, f.span - .6, 3.4, { frame: DARK, near });
        else if (!hidden) p.pane(f, 0, .6, 4.1, f.span - .3, GLASS, 0);
        // (a pane to two floors, the floor between a band across it)
        for (let k = hidden ? 4 : 0; k < 7; k += 2) { const two = Math.min(2, 7 - k); p.pane(f, 0, 5.9 + k * step, 1.6 + (k + two) * step + 3.3, f.span - .4, GLASS, 0); if (two > 1) f.add(0, G + 5.4 + (k + 1) * step, .12, f.span - .4, 1, 0, WALL, 'inlay'); }
      });
      yield;
      p.slab(ngon(r + 1.9, 12, du, dv), 4.4, 5.3, GREEN, '#5b8d7c', TRIM);
      const lean = Math.SQRT1_2 * (r + 1.2); cornerName(du + hand * lean, dv - lean, 6.5, 1.9, hand);
      p.turn(du, dv, 12, [[r, 36], [r + 1.2, 36], [r + 1.2, 36.9], [3.9, 36.9]], GREEN);
      p.drum(ngon(3.9, 12, du, dv), 36.9, 39, WALL, null); p.glazed(ngon(3.9, 12, du, dv), 37.3, 38.8, { share: .82 });
      p.turn(du, dv, 12, [[3.8, 39], [4.9, 39], [4.9, 39.8], [2.4, 39.8]], GREEN);
      p.drum(ngon(2.4, 10, du, dv), 39.8, 41.7, WALL, null); p.glazed(ngon(2.4, 10, du, dv), 40.1, 41.5, { share: .8 });
      p.turn(du, dv, 10, [[2.3, 41.7], [3.3, 41.7], [3.3, 42.5], [.5, 42.9], [.28, 52]], GREEN);
      if (near) for (const [y, s] of [[45, 1.3], [46.2, 1.05], [47.4, .8]]) p.slab(ngon(s, 10, du, dv), y, y + .22, GREEN);
      p.lamp(du, 52.2, dv, .6);
      yield;
      // Up on the roof: light for the hall below, and tables among the planters
      const y = top + 1.5;
      lanternLight(p, 0, D * .16, Math.min(16, W * .4), 6, y, GREEN, near); stairHead(p, -hand * (W / 2 - 6.5), D / 2 - 5.5, y, GREEN, WALL);
      p.drum(rect(19, 8.6, -hand * (W * .36 - 6.9), -D * .2 + .9), y, y + .14, '#c4a57e');
      for (let k = 0; k < 4; k++) parasol(p, -hand * (W * .36 - k * 4.6), -D * .2 + (k % 2) * 2.2, y + .14, k % 2 ? '#efe4cb' : '#c9553f', near);
      planter(p, -hand * W * .2, -D / 2 + 3, W * .34, 1.3, y); planter(p, -hand * (W / 2 - 2.6), -D * .1, 1.3, D * .34, y);
      p.solid(body, y); p.solid(soft(W + 3.4, D + 3.4, 6.7), 5, 4.4); p.solid(rect(over * 2 + .5, 1.7, 0, front + .2), top + 4.6, 5);
      for (const [size, n, high, base] of [[r, 12, 36.9], [r + 1.9, 12, 5.3, 4.4], [r + 1.2, 12, 36.9, 36], [4.9, 12, 39.8], [3.3, 10, 42.5], [.6, 6, 52.4]]) (high > 37 ? p.peak : p.solid)(ngon(size, n, du, dv), high, base);
      glow(du, front, 6, 0);
      record(52.4);
    }
    if (variant === 1) {
      // Round-headed windows two floors high, a zinc mansard, a domed tower at each front corner and a glass dome over the hall
      const WALL = '#e8dcc3', BASE = '#8f816c', WINE = '#8f4653', ZINC = '#7f949c', OAK = '#5a4a3c', H1 = 17.4, H2 = 22.8, r = 4.9, tu = W / 2 - 4.2, tv = front + 4.2;
      // (the walls are cut back behind the towers, which stand round the corners)
      const cut = 4.4, body = trim(W, D, cut), porch = DOOR / 2, end = 7.2;
      // (the windows' bays between the towers and the front's middle, on every floor)
      const bays = (side, { span }) => side === 1 ? [...between(-W / 2 + end, -porch - .3), ...between(porch + .3, W / 2 - end)] : side === 3 ? between(-span / 2 + end - cut, span / 2) : side === 5 ? between(-span / 2, span / 2 - end + cut) : [];
      yield* shopfront(p, near, body, 4.5, { pier: WALL, base: BASE, frame: OAK, bays, seed });
      yardDoors(p, p.walls(body)[4], OAK, near);
      yield;
      p.slab(trim(W + .8, D + .8, cut), 4.5, 5.3, TRIM, TRIM);
      p.drum(body, 5.3, H1, WALL, null);
      for (const [side, f] of p.walls(body).entries()) {
        yield;
        if (side === 4) { p.openings(f, 6.6, 3, random, { pitch: 5, w: 2.6, plain: 0, frame: TRIM }); continue; }
        const list = bays(side, f), edges = new Set(list.flatMap(({ o, w }) => [(o - w / 2).toFixed(3), (o + w / 2).toFixed(3)]));
        if (near) for (const edge of edges) { const o = Math.max(-f.span / 2 + .45, Math.min(f.span / 2 - .45, Number(edge))); p.relief(f, o, 5.3, H1, .9, .4, TRIM); p.relief(f, o, H1 - 1.1, H1 - .6, 1.3, .54, TRIM, { below: true }); }
        for (const { o, w: gap } of list) {
          const w = Math.min(3.2, gap - 1.7), spring = H1 - 1 - w / 2, draw = random(), light = draw < .35 ? 0 : draw < .5 ? 2 : null;
          p.pane(f, o, 5.9, H1 - 1, w, GLASS, light);
          f.add(o, G + 9.95, .07, w, 1.1, .1, WINE, 'inlay');
          // (a dormer in the mansard over each)
          p.relief(f, o, H1 + .9, H1 + 3.9, 2.1, 2, TRIM, { out: -2.1 }); p.pane(f, o, H1 + 1.7, H1 + 3.5, 1.3, GLASS, light, -.08);
          if (!near) continue;
          archHead(p, f, o, w + .04, spring, WALL);
          f.add(o, G + (4.9 + H1) / 2, .13, .14, H1 - 6.9, 0, WALL, 'inlay'); p.relief(f, o, 5.6, 5.9, w + .6, .42, TRIM);
          p.relief(f, o, H1 + 3.9, H1 + 4.2, 2.6, 2.4, ZINC, { out: -2.2, below: true });
          rooftopSolid(c, [[-1.3, .2], [1.3, .2], [1.3, -2.2], [-1.3, -2.2]].map(([x, out]) => { const q = f.position(o + x, 0, out); return { x: q[0], y: -q[2] }; }), G + H1 + 4.2, G + H1 + .9);
          awning(p, f, o, gap - 1.1, 4.4, WINE, near);
        }
      }
      yield;
      p.slab(trim(W + 1.5, D + 1.5, cut), H1, H1 + .9, TRIM, TRIM);
      p.taper(trim(W - .2, D - .2, cut), H1 + .9, trim(W - 5, D - 5, cut), H2, ZINC); p.domed(q => trim(W - q, D - q, cut), [[.2, H1 + .9], [5, H2]], H1);
      parapet(p, trim(W - 4.8, D - 4.8, cut), trim(W - 5.6, D - 5.6, cut), H2 - .1, H2 + .5, H2, TRIM, near);
      yield;
      // The front's middle: doors, the name, and one great window under a round gable with the store's clock
      const face = rect(porch * 2, 1.6, 0, front + .2), wall = front - .6, F = p.walls(face)[0];
      p.drum(face, 0, 20.4, WALL, null); p.slab(rect(porch * 2 + .7, 2.3, 0, front + .2), 20.4, 21.2, TRIM);
      for (const s of [-1, 1]) F.add(s * (porch - .6), G + 10.2, .16, 1, 20.4, .4, TRIM, 'solid', near);
      p.slab(rect(porch * 2 + .5, 1.9, 0, front - .2), 4.5, 5.2, TRIM);
      p.pane(F, 0, 8.9, 19.6, 6.4, PALE_GLASS, 0);
      if (near) { archHead(p, F, 0, 6.44, 16.4, WALL); for (const u of [-1.1, 1.1]) F.add(u, G + 13.8, .16, .2, 9.8, .12, TRIM); for (const y of [12.4, 15.9]) F.add(0, G + y, .16, 6.3, .24, .12, TRIM); }
      lunette(p, 0, front + .2, 21.2, 4.2, 1.6, TRIM);
      if (near) { const q = at(0, wall - .02); clock(c, q.x, G + 23, q.s, 2.7, facing); }
      entrance(0, wall, 4.2, 3.6); nameBoard(G + 5.3, G + 8.4, 7.6, wall);
      yield;
      for (const s of [-1, 1]) {
        const u = s * tu, tower = ngon(r, 12, u, tv), door = s < 0 ? 10.5 : 1.5;
        p.drum(tower, 0, 27, WALL, null);
        for (const [i, f] of p.walls(tower).entries()) {
          // (its sides within the store have nothing to show under the roof)
          const q = f.position(0, 0, .4), inside = insidePolygon({ x: q[0], y: -q[2] }, p.map(body)), w = 1.5;
          if (!inside) {
            if (s === hand && Math.abs(i - door) < 1) doorway(p, f, 0, f.span - .5, 3.5, { frame: OAK, near }); else p.pane(f, 0, .7, 4.1, f.span - .5, GLASS, 0);
            p.pane(f, 0, 5.9, H1 - 1, w, GLASS, 0); f.add(0, G + 9.95, .07, w, 1.1, .1, WINE, 'inlay'); if (near) archHead(p, f, 0, w + .04, H1 - 1 - w / 2, WALL);
          }
          p.pane(f, 0, inside ? 23.3 : 19.5, 25.6, w, GLASS, 0); if (near) archHead(p, f, 0, w + .04, 25.6 - w / 2, WALL);
        }
        for (const [y, out, high] of [[4.5, .5, .8], [H1, .6, .9], [27, .75, .9]]) if (near || y > 5) p.slab(ngon(r + out, 12, u, tv), y, y + high, TRIM);
        yield;
        p.turn(u, tv, 12, near ? [[5.1, 27.9], [5.25, 29.4], [4.8, 31.3], [3.8, 33.1], [2.4, 34.5], [1.5, 35]] : [[5.2, 27.9], [4.8, 31.3], [3.8, 33.1], [1.5, 35]], ZINC);
        p.drum(ngon(1.4, 8, u, tv), 34.9, 37.6, TRIM, null); p.glazed(ngon(1.4, 8, u, tv), 35.3, 37.3, { share: .7 });
        p.turn(u, tv, 8, near ? [[1.3, 37.6], [2, 37.6], [2, 38.1], [.9, 39.6], [.2, 40.6], [.14, 47]] : [[2, 37.6], [2, 38.1], [.3, 40.6], [.2, 47]], ZINC); flag(p, u, tv, 38.6, 8.2, s === hand ? WINE : '#efe4cb', near);
      }
      cornerName(hand * (tu + Math.SQRT1_2 * (r + .3)), tv - Math.SQRT1_2 * (r + .3), 6.75, 1.7, hand);
      yield;
      // The dome over the hall, and the roof cafe behind it
      const R = Math.min(7.6, D * .22), dv = D * .06, y = H2;
      p.drum(ngon(R, 16, 0, dv), y, y + 2.8, TRIM, null); p.glazed(ngon(R, 16, 0, dv), y + .6, y + 2.4, { share: .82, colour: PALE_GLASS });
      p.slab(ngon(R + .5, 16, 0, dv), y + 2.8, y + 3.3, TRIM);
      const curve = [[R + .1, y + 3.3], [R * .93, y + 5.3], [R * .72, y + 7.1], [R * .42, y + 8.3], [1.4, y + 8.8]];
      p.turn(0, dv, 16, curve, '#8db4bb');
      if (near) for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + Math.PI / 16; for (let j = 0; j < 4; j++) { const [s, t] = [curve[j], curve[j + 1]]; p.beam([Math.cos(a) * s[0], s[1], dv + Math.sin(a) * s[0]], [Math.cos(a) * t[0], t[1], dv + Math.sin(a) * t[0]], .24, TRIM); } }
      p.drum(ngon(1.4, 8, 0, dv), y + 8.6, y + 10.4, TRIM, null); p.turn(0, dv, 8, [[1.9, y + 10.4], [1.9, y + 10.8], [.2, y + 12.4]], GOLD);
      stairHead(p, -hand * (W / 2 - 5.4), D / 2 - 4.9, y, ZINC, WALL);
      for (let k = 0; k < 4; k++) parasol(p, hand * (W / 2 - 7 - (k % 2) * 3.4), D / 2 - 6 - Math.floor(k / 2) * 4, y, k % 2 ? '#efe4cb' : WINE, near);
      for (const s of [-1, 1]) planter(p, s * (R + (W / 2 - 3.4 - R) / 2), -D / 2 + 7.4, Math.max(2, W / 2 - R - 9), 1.2, y);
      p.solid(trim(W + .1, D + .1, cut), H1 + .9); p.solid(trim(W - 4.8, D - 4.8, cut), H2); p.solid(face, 21.2); p.solid(rect(7.4, 1.6, 0, front + .2), 24.4);
      for (const s of [-1, 1]) {
        p.solid(ngon(r + .4, 12, s * tu, tv), 27.9); p.domed(q => ngon(q, 12, s * tu, tv), [[5.2, 27.9], [4.8, 31.3], [3.8, 33.1], [1.5, 35]], 27);
        for (const [size, high] of [[2, 38.1], [.5, 47]]) p.peak(ngon(size, 12, s * tu, tv), high);
      }
      p.solid(ngon(R + .5, 16, 0, dv), y + 3.3); p.domed(q => ngon(q, 16, 0, dv), curve, y + 2.8); p.peak(ngon(1.9, 16, 0, dv), y + 10.8);
      glow(hand * tu, front, 6, 0);
      record(47);
    } else if (variant === 2) {
      // Brick between tall piers, terraces stepping back over it, and a thin tower set square to the corner
      const BRICK = '#ba7b5e', PIER = '#e4d1b0', BRONZE = '#5b4c3c', BASE = '#4a5150', TEAL = '#3f7377', H0 = 5, floors = 4, step = 4, top = H0 + floors * step, cut = 4.8;
      const corner = hand < 0 ? 0 : 2;
      const body = trim(W, D, cut);
      const bays = (side, { span }) => side === 4 || side === corner ? [] : side === 1 ? [...between(-span / 2, -DOOR / 2), ...between(DOOR / 2, span / 2)] : between(-span / 2, span / 2);
      yield* shopfront(p, near, body, 4.4, { pier: PIER, base: BASE, frame: BRONZE, bays, seed: seed + 1 });
      yardDoors(p, p.walls(body)[4], BRONZE, near);
      yield;
      p.slab(trim(W + .6, D + .6, cut + .1), 4.4, 5.1, PIER, PIER, TRIM);
      // (a flat canopy over the windows, out over the pavement)
      p.slab(rect(W - cut * 2 - 1, 2.4, 0, front - 1.5), 4.05, 4.4, BRONZE, BRONZE, '#d9c49a');
      p.drum(body, 5.1, top, BRICK, null);
      const storey = function* (ring, y0, count, high, back) {
        for (const [side, f] of p.walls(ring).entries()) {
          yield;
          if (side === corner && y0 < top + 1) continue;
          const n = Math.max(1, Math.round((f.span - 1) / 4.6)), gap = (f.span - 1) / n, w = gap - 1.7, h = count * step;
          for (let k = 0; k <= n; k++) { const o = (k - n / 2) * gap; if (near) p.relief(f, o, y0, y0 + h + high, .85, .52, PIER); else if (side !== back) f.add(o, G + y0 + h / 2, .1, .9, h, 0, PIER, 'inlay'); }
          for (let k = 0; k < n; k++) {
            const o = (k - (n - 1) / 2) * gap;
            if (near) f.add(o, G + y0 + h / 2 - .1, .03, w + .3, h - .5, 0, BRONZE, 'inlay');
            for (let i = 0; i < count; i += 2) {
              // (a pane to every two floors, a band of bronze across it between them)
              const draw = random(), light = draw < .35 ? 0 : draw < .5 ? 2 : null, at = y0 + .75 + i * step, two = Math.min(count - i, 2) * step - 1.4, tint = draw < .7 ? GLASS : '#466873';
              if (side === back && near && light === null) f.add(o, G + at + two / 2, .08, w, two, 0, '#2f424b', 'inlay'); else p.pane(f, o, at, at + two, w, tint, light, .02);
              if (two > step) f.add(o, G + at + step - .7, .09, w, 1.4, 0, BRONZE, 'inlay');
              if (near && side !== back) f.add(o, G + at + two / 2, .11, .12, two, 0, BRONZE, 'inlay');
            }
          }
        }
      };
      yield* storey(body, 5.1, floors, .9, 4);
      yield;
      // The terraces: each storey set back behind a parapet, hedges along the edge
      const levels = [[W, D, cut, 0, top], [W - 8, D - 8, 3.4, .8, top + step + .4], [W - 17, D - 15, 2.4, 1.6, top + step * 2 + .8]];
      for (const [i, [w, d, k, v, y]] of levels.entries()) {
        p.solid(trim(w, d, k, v), y);
        parapet(p, trim(w + .1, d + .1, k, v), trim(w - .7, d - .7, k - .2, v), y - .1, y + .55, y, PIER, near);
        if (i === 2) break;
        const [w1, d1, k1, v1] = levels[i + 1], next = trim(w1, d1, k1, v1);
        p.drum(next, y, y + step + .4, BRICK, null); yield* storey(next, y, 1, .5, 4);
        planter(p, 0, v - d / 2 + 1.7, w1 - 6, 1.2, y); planter(p, -hand * (w / 2 - 1.7), v + 1, 1.2, d1 - 6, y);
        for (let j = 0; j < 3; j++) parasol(p, hand * (w / 2 - 2.6), v - d / 2 + k + 5 + j * 4.4, y, (i + j) % 2 ? '#efe4cb' : TEAL, near);
      }
      yield;
      { const [w, d, , v, y] = levels[2]; lanternLight(p, 0, v + .6, w * .5, Math.max(3, d * .3), y, TEAL, near); stairHead(p, -hand * (w / 2 - 3), v + d / 2 - 2.6, y, PIER, BRICK);
        // (the house flags along the front parapet)
        for (let j = 0; j < 5; j++) flag(p, (j - 2) * (W - cut * 2 - 6) / 5, front + .5, top + .5, 5.4, j % 2 ? '#efe4cb' : TEAL, near); }
      entrance(0, front - .02, 4.2, 3.5); flanks(p, p.walls(body)[1], BRONZE, near); nameBoard(G + 5.2, G + 8, 8.4, front - .55);
      yield;
      // The tower, its face to the corner: doors, the name, a lit slot up it and shoulders stepping in to a mast
      const e = [hand * Math.SQRT1_2, -Math.SQRT1_2], mu = hand * (W / 2 - cut / 2), mv = front + cut / 2;
      const block = (w, back, out) => { const on = (a, b) => [mu + e[0] * b - e[1] * a, mv + e[1] * b + e[0] * a]; return [on(-w / 2, -back), on(-w / 2, out), on(w / 2, out), on(w / 2, -back)]; };
      const shaft = block(6.6, 6, .8);
      p.drum(shaft, 0, 36, BRICK, null); p.slab(block(7.1, 6.25, 1.05), 36, 36.8, PIER);
      p.drum(block(4.7, 5, -.1), 36.8, 40.6, BRICK, null); p.slab(block(5.2, 5.25, .15), 40.6, 41.4, PIER);
      p.drum(block(2.9, 4.1, -1), 41.4, 44.2, PIER, null); p.slab(block(3.4, 4.35, -.75), 44.2, 45, TEAL);
      { const [u, v] = [mu - e[0] * 2.55, mv - e[1] * 2.55]; p.turn(u, v, 8, [[.6, 45], [.42, 47], [.24, 56]], TEAL); p.lamp(u, 56.2, v, .6); }
      yield;
      p.walls(shaft).forEach((f, i) => {
        const face = Math.abs(f.span - 6.6) < .1, front = face && i === 1, foot = front ? 9.2 : i === 3 ? 30.1 : 22.6;
        for (const s of face ? [-1, 1] : [-1, 0, 1]) if (near || front) p.relief(f, s * (f.span / 2 - (s ? .55 : 0)), foot, 37.6, .9, .52, PIER);
        for (const o of face ? [0] : [-1.65, 1.65]) for (let k = 0; k < (front ? 7 : i === 3 ? 2 : 4); k++) p.pane(f, o, foot + .4 + k * 3.75, foot + 3.4 + k * 3.75, face ? 2.6 : 1.5, PALE_GLASS, 0, .06);
        if (front) doorway(p, f, 0, 3.8, 3.6, { frame: BRONZE, near });
      });
      p.slab(block(7.4, -.4, 2.3), 4.4, 5, BRONZE, BRONZE, '#d9c49a');
      for (const [ring, high, base] of [[shaft, 36.8], [block(5.2, 5.25, .15), 41.4], [block(3.4, 4.35, -.75), 45], [block(7.4, -.4, 2.3), 5, 4.4], [rect(W - cut * 2 - 1, 2.4, 0, front - 1.5), 4.4, 4.05], [ngon(.5, 6, mu - e[0] * 2.55, mv - e[1] * 2.55), 56.4]]) (high > 6 ? p.peak : p.solid)(ring, high, base);
      cornerName(mu + e[0] * .98, mv + e[1] * .98, 6.9, 1.5, hand);
      glow(mu, front, 6, 0);
      record(56.4);
    }
  },
};

export const TALL_MODERN = { lookout, radio, emporium };
