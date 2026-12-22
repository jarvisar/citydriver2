import { CITY } from './city.js';
import { randomAt, seededRandom } from './route.js';
import { placeForBlock } from '../city-exploration.js';
import { blockGround, blockLots, onLawns, yardDrive, yardParking, yardPaving, YARD_BAY } from './city-yards.js';
import { treeRoom } from './city-buildings.js';
import { circle, rectangle } from './city-shapes.js';
import { alongYaw } from './city-layout-render.js';
import { difference, growRound, intersection } from '../mapgen/booleans.js';
import { simplify } from '../mapgen/simplify.js';
import { averagePoint, calcPolygonArea, dedupePolygon, distanceToPolyline, insidePolygon, offsetPolygon, offsetPolygonMapped, polygonBounds, signedArea } from '../mapgen/polygon-util.js';

// What the inside of each block is. The yards are the largest open shapes in
// the city from above, so each has a use of its own that suits its district
// and its shape: back gardens divided between the houses, a paved court round
// a planted bed, workshops down the middle, an orchard, a pitch. A yard picks
// by a hash of where it stands, seldom the same as the yards beside it, and
// one too small for any of them is a simple pocket of green or paving.
//
// A plan is { kinds, ground, trees, pieces, fittings }. `ground` is the yard's
// floor as pieces { outer, holes, colour } that never overlap (laid over one
// another a few centimeters apart they flickered from the air), but for what
// is the block's own ground. `trees` are { x, y, scale, species, pit },
// `fittings` benches and lanterns, and `pieces` whatever else stands there (see
// buildYardPiece in city-yard-models.js), all in map coordinates.

export const GREENS = ['#83a05e', '#8fa765', '#76925a', '#97ab6c'];
const PATH = '#c4baa3', PAVING = '#b9ae98', COBBLE = '#a59d8d', GRAVEL = '#cbbf9f', CONCRETE = '#a19e92';
const CROPS = ['#6f8f4a', '#8d7648', '#a0a865', '#5d7f4d', '#8a6f52', '#b09a62'];
const WATER = '#4f8f99';
// (dug earth, with rows of green on it: see crops in city-yard-models.js)
const BED = '#8d7648';

// What each district's yards are, by weight
const USES = {
  'Old town': { gardens: 46, court: 24, mews: 16, green: 12, orchard: 8 },
  'Market district': { gardens: 34, court: 18, allotments: 22, mews: 12, play: 10, orchard: 5, green: 6 },
  'Garden quarter': { gardens: 46, pond: 22, orchard: 11, play: 14, green: 18 },
  'Civic quarter': { formal: 46, pond: 16, court: 20, green: 12, play: 6 },
  'Warehouse district': { works: 76, play: 12, court: 12 },
  Midtown: { plaza: 60, court: 20, play: 20 },
  Downtown: { plaza: 70, court: 30 },
};
// How far out from a yard its floor is laid, under the backs of the houses:
// each stands back from its yard by its own few meters, and the strip between
// drew a pale ring round every yard. Never as far as a building's front.
const UNDER = 7;
// How far from its street a house is sure to reach, by district (see INSETS in
// city-buildings.js): a boundary run this near the street along a lot's side
// ends against its house, or between two, and never out on the grass
const HOUSED = { 'Old town': 8.5, 'Market district': 9.5, 'Garden quarter': 10.5, 'Civic quarter': 12.5, 'Warehouse district': 16.5, Midtown: 18, Downtown: 22 };
// Two yards within the first of these hardly ever have the same use, and
// within the second less often than chance would have it (m)
const NEXT = 150, NEAR = 230;

const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const gap = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const ccw = ring => signedArea(ring) < 0 ? ring.slice().reverse() : ring;
const closed = ring => [...ring, ring[0]];
const place = (f, u, v) => ({ x: f.x + f.ux * u - f.uy * v, y: f.y + f.uy * u + f.ux * v });
const along = (f, p) => (p.x - f.x) * f.ux + (p.y - f.y) * f.uy;
const across = (f, p) => (p.y - f.y) * f.ux - (p.x - f.x) * f.uy;
const box = (f, u0, u1, v0, v1) => [place(f, u0, v0), place(f, u1, v0), place(f, u1, v1), place(f, u0, v1)];
const pick = (items, random) => items[Math.floor(random() * items.length)];

// How far p is from a ring's edge, or 0 once that is known to be under `least`
function reach(p, ring, least) {
  let best = Infinity;
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i], b = ring[i + 1 === n ? 0 : i + 1], ex = b.x - a.x, ey = b.y - a.y, px = p.x - a.x, py = p.y - a.y, l2 = ex * ex + ey * ey;
    const t = l2 ? Math.max(0, Math.min(1, (px * ex + py * ey) / l2)) : 0, dx = px - ex * t, dy = py - ey * t, d = dx * dx + dy * dy;
    if (d < best) { best = d; if (d <= least * least) return 0; }
  }
  return Math.sqrt(best);
}
// The point furthest inside a ring and how far that is: a coarse grid, refined
// twice. (`off`: rings to keep clear of too)
function deepest(ring, off = []) {
  const b = polygonBounds(ring);
  let x = (b.minX + b.maxX) / 2, y = (b.minY + b.maxY) / 2, w = b.maxX - b.minX, h = b.maxY - b.minY, best = null, room = 0;
  for (let pass = 0; pass < 3; pass++) {
    const steps = pass ? 4 : 8;
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps; j++) {
      const p = { x: x - w / 2 + w * i / steps, y: y - h / 2 + h * j / steps };
      let d = reach(p, ring, room);
      if (d <= room || !insidePolygon(p, ring)) continue;
      for (const other of off) { d = Math.min(d, reach(p, other, room)); if (d <= room || insidePolygon(p, other)) { d = 0; break; } }
      if (d > room) { room = d; best = p; }
    }
    if (!best) return null;
    ({ x, y } = best); w /= 4; h /= 4;
  }
  return { point: best, room };
}
// The way a yard runs: along its longest side, a side that bends by a few
// degrees at a time counted as one
function heading(ring) {
  const n = ring.length, way = i => Math.atan2(ring[(i + 1) % n].y - ring[i].y, ring[(i + 1) % n].x - ring[i].x);
  const bend = i => Math.abs(Math.atan2(Math.sin(way((i + 1) % n) - way(i)), Math.cos(way((i + 1) % n) - way(i))));
  let first = 0;
  for (let i = 0; i < n; i++) if (bend((i - 1 + n) % n) > .3) { first = i; break; }
  let best = null, longest = 0;
  for (let k = 0; k < n;) {
    const from = ring[(first + k) % n];
    let end = k + 1;
    while (end < n && bend((first + end - 1) % n) <= .3) end++;
    const to = ring[(first + end) % n], length = gap(from, to);
    if (length > longest) { longest = length; best = { ux: (to.x - from.x) / length, uy: (to.y - from.y) / length }; }
    k = end;
  }
  return { ...(best ?? { ux: 1, uy: 0 }), longest };
}

// A ring cut along the line through p the way (tx, ty) points: the pieces to
// its left and those to its right, however often the ring crosses it
export function cutRing(ring, p, tx, ty) {
  const side = q => tx * (q.y - p.y) - ty * (q.x - p.x), sides = ring.map(q => { const d = side(q); return Math.abs(d) < 1e-6 ? 1e-6 : d; });
  if (sides.every(d => d > 0)) return [[ring], []];
  if (sides.every(d => d < 0)) return [[], [ring]];
  const nodes = [];
  ring.forEach((q, i) => {
    const j = (i + 1) % ring.length;
    nodes.push({ p: q, left: sides[i] > 0 });
    if (sides[i] > 0 !== sides[j] > 0) { const x = lerp(q, ring[j], sides[i] / (sides[i] - sides[j])); nodes.push({ p: x, cut: true, at: tx * (x.x - p.x) + ty * (x.y - p.y) }); }
  });
  const crossings = nodes.map((node, i) => i).filter(i => nodes[i].cut).sort((a, b) => nodes[a].at - nodes[b].at);
  crossings.forEach((i, k) => { nodes[i].mate = crossings[k ^ 1]; });
  const out = [[], []];
  for (const left of [true, false]) {
    const used = new Set();
    for (let s = 0; s < nodes.length; s++) {
      if (nodes[s].cut || nodes[s].left !== left || used.has(s)) continue;
      const piece = [];
      for (let i = s, guard = 0; guard < nodes.length * 2; guard++) {
        piece.push(nodes[i].p);
        if (nodes[i].cut) { i = nodes[i].mate; piece.push(nodes[i].p); } else used.add(i);
        i = (i + 1) % nodes.length;
        if (i === s) break;
      }
      const clean = dedupePolygon(piece, 1e-4);
      if (clean.length >= 3 && calcPolygonArea(clean) > .05) out[left ? 0 : 1].push(clean);
    }
  }
  return out;
}
// A ring in strips square to the frame's v, cut at each of `cuts` (rising)
function strips(ring, f, cuts) {
  const out = [];
  let rest = [ring];
  for (const v of cuts) {
    const p = place(f, 0, v), below = [], above = [];
    for (const piece of rest) { const [left, right] = cutRing(piece, p, f.ux, f.uy); above.push(...left); below.push(...right); }
    out.push(below); rest = above;
  }
  out.push(rest);
  return out;
}
// Whether one ring takes in all of another
const around = (outer, ring) => outer.length >= 3 && ring.every(p => insidePolygon(p, outer));
// A ring stepped in by d, or none (stepped in too far it can turn inside out)
const inset = (ring, d) => { const inner = offsetPolygon(ring, -d); return inner.length >= 3 && around(ring, inner) ? inner : []; };
const turned = f => ({ ...f, ux: -f.uy, uy: f.ux });

// A yard, or part of one, as its uses see it: `ring` its outline, `middle`
// and `room` the point furthest in and how far, a frame there along its
// longest side, and `floor`, the outline this much further out
function shapeOf(outline, floor, tolerance = calcPolygonArea(outline) < 300 ? .25 : .5) {
  const ring = simplify(closed(ccw(dedupePolygon(outline, .05))), tolerance).slice(0, -1).map(p => ({ x: p.x, y: p.y }));
  if (ring.length < 3) return null;
  const inner = deepest(ring);
  if (!inner) return null;
  const { ux, uy, longest } = heading(ring), frame = { ...inner.point, ux, uy };
  const us = ring.map(p => along(frame, p)), vs = ring.map(p => across(frame, p));
  return { ring, floor: floor ?? (() => ring), edge: closed(ring), area: calcPolygonArea(ring), middle: inner.point, room: inner.room, frame, longest, u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
}
// A ring with its pointed corners cut off: stepped out, a point runs on for
// several times the step
const blunt = (ring, most) => ring.flatMap((p, i) => {
  const a = ring[(i || ring.length) - 1], b = ring[(i + 1) % ring.length], la = gap(p, a), lb = gap(p, b);
  if (((a.x - p.x) * (b.x - p.x) + (a.y - p.y) * (b.y - p.y)) / (la * lb || 1) < .4) return [p];
  return [lerp(p, a, Math.min(most, la * .4) / la), lerp(p, b, Math.min(most, lb * .4) / lb)];
});
function yardShape(block) {
  // (a car park to its very edge: its bays and its drive were laid out to that)
  const shape = shapeOf(block.yard, undefined, yardParking(block).length ? .05 : undefined);
  // (a drive's paving comes up to the yard's own edge)
  if (shape && !yardDrive(block.index)) shape.floor = out => out && [out, out / 2].flatMap(each => { const ring = offsetPolygon(shape.ring, each); return [blunt(ring, each), ring]; }).find(ring => around(ring, shape.ring)) || shape.ring;
  return shape;
}
// A point at a yard's edge carried on out, the way (dx, dy) points, to the house behind it
function housed(block, p, dx, dy) {
  const lot = blockLots(block.index).find(i => insidePolygon({ x: p.x + dx * 3, y: p.y + dy * 3 }, CITY.lots[i])), run = lot === undefined ? 1 : Math.max(1, Math.min(14, 1 + (CITY.lotDepths?.[lot] ?? 0) - HOUSED[block.style]));
  return { x: p.x + dx * run, y: p.y + dy * run };
}
// A long yard cut across into two, each with its own use, and the line between them
function divide(shape, share) {
  const f = shape.frame, p = place(f, shape.u0 + (shape.u1 - shape.u0) * share, 0), sides = ring => cutRing(ring, p, -f.uy, f.ux);
  const parts = sides(shape.ring).flatMap((pieces, side) => pieces.map(ring => {
    // (a hair in from its own outline, which ends on the cut as the floor's does)
    const middle = averagePoint(ring), within = ring.map(p => lerp(p, middle, .01));
    return shapeOf(ring, out => sides(shape.floor(out))[side].find(piece => around(piece, within)) ?? ring);
  }));
  const reach = [-1, 1].map(way => { let d = 0; while (d < 80 && insidePolygon(place(f, along(f, p), way * (d + .5)), shape.ring)) d += .5; return way * (d - 1); });
  return { parts, line: reach[1] - reach[0] > 6 ? reach.map(v => place(f, along(f, p), v)) : null };
}

class Plan {
  constructor(block, shape, random) {
    // (`lawn`: the lots round it are lawns, up to its edge)
    Object.assign(this, { block, shape, random, lawn: onLawns(block), own: blockGround(block), ground: [], bare: [], rims: [], trees: [], pieces: [], fittings: [], kinds: [] });
  }
  // (`bare`: what is the color of the block's own ground is left to it)
  lay(outer, colour, holes = []) { if (outer?.length >= 3) this[colour === this.own ? 'bare' : 'ground'].push({ outer, holes, colour }); }
  // Where the floor ends in the open, and shows its edge
  rim(ring, colour) { if (colour !== this.own && !this.nested) this.rims.push({ ring, colour }); }
  // The floor under everything, out to the backs of the houses
  under(out = UNDER) { return this.shape.floor(this.lawn ? 0 : out); }
  room(p) { return insidePolygon(p, this.shape.ring) ? distanceToPolyline(p, this.shape.edge) : 0; }
  // Whether something `reach` round could stand at p clear of what does
  clear(p, reach) {
    return !this.trees.some(t => gap(t, p) < reach + t.scale * .3) && !this.pieces.some(piece => piece.ring && (insidePolygon(p, piece.ring) || distanceToPolyline(p, closed(piece.ring)) < reach));
  }
  // A tree no bigger than its room from the houses (which stand back from the
  // yard's edge), clear of the others by `apart`
  tree(p, scale, { species, apart = 3.4, least = 1.6 } = {}) {
    const room = this.room(p);
    if (room < least || this.trees.some(t => gap(t, p) < apart) || this.pieces.some(piece => piece.ring && (insidePolygon(p, piece.ring) || distanceToPolyline(p, closed(piece.ring)) < scale * .32))) return false;
    this.trees.push({ x: p.x, y: p.y, scale: Math.min(scale, treeRoom(room - .25)), ...(species ? { species } : {}) });
    return true;
  }
  // Trees gathered round a point: the first in its middle, the rest about it
  clump(p, count, [least, most], spread, { within, off, ...options } = {}) {
    const turn = this.random() * Math.PI * 2;
    let made = 0;
    for (let k = 0; k < count * 3 && made < count; k++) {
      const r = spread * Math.sqrt((k + .3) / (count + .5)), a = turn + k * 2.4, q = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
      if ((within && !insidePolygon(q, within)) || (off && distanceToPolyline(q, off) < 1.7)) continue;
      if (this.tree(q, least + this.random() * (most - least), options)) made++;
    }
    return made;
  }
  // A bench at p looking the way (dx, dy) points, or a lantern
  bench(p, dx, dy) { if (this.room(p) > 1 && this.clear(p, 1.1)) this.fittings.push({ kind: 'bench', x: p.x, y: p.y, yaw: alongYaw(-dx, -dy) }); }
  lantern(p) { if (this.room(p) > .8 && this.clear(p, .8)) this.fittings.push({ kind: 'lantern', x: p.x, y: p.y }); }
  // Another use inside this one
  inside(ring, uses) {
    const shape = shapeOf(ring, () => ring);
    if (!shape) return false;
    for (const kind of uses) {
      if (shape.room < NEEDS[kind][0] || shape.area < NEEDS[kind][1] || this.taken?.includes(kind)) continue;
      const plan = new Plan(this.block, shape, this.random);
      plan.nested = true;
      if (!MAKERS[kind](plan)) continue;
      this.add(plan); this.kinds.push(kind);
      return true;
    }
    return false;
  }
  add(plan) { for (const key of ['ground', 'bare', 'rims', 'trees', 'pieces', 'fittings']) this[key].push(...plan[key]); }
}

// Where the lots round a yard meet, as distances `s` round `ring`, each with
// the line between the two from beside their houses, `house`, to the yard, `p`
function lotCorners(block, ring) {
  const at = [], n = ring.length, lengths = ring.map((p, i) => gap(p, ring[(i + 1) % n])), start = [];
  lengths.reduce((sum, length, i) => { start[i] = sum; return sum + length; }, 0);
  for (const i of blockLots(block.index)) {
    const lot = CITY.lots[i], kinds = CITY.lotEdges?.[i];
    if (!kinds || kinds.length !== lot.length) continue;
    lot.forEach((p, k) => {
      const before = (k - 1 + lot.length) % lot.length, next = kinds[k] === 'rear';
      if (next === (kinds[before] === 'rear')) return;
      let best = Infinity, s = 0;
      ring.forEach((a, e) => {
        const b = ring[(e + 1) % n], l = lengths[e] || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (l * l))), d = gap(p, lerp(a, b, t));
        if (d < best) { best = d; s = start[e] + t * l; }
      });
      if (best > UNDER + 2) return;
      const far = lot[next ? before : (k + 1) % lot.length], length = gap(p, far), run = length - (HOUSED[block.style] ?? length);
      // (a side much longer than a lot is deep runs out along a sharp corner of the block, not to a house)
      at.push({ s, p, house: kinds[next ? before : k] === 'side' && run > .5 ? lerp(p, far, run / length) : null, long: run > 15 });
    });
  }
  const perimeter = lengths.reduce((sum, length) => sum + length, 0);
  return { corners: at.sort((a, b) => a.s - b.s), start, lengths, perimeter };
}
// Gardens behind the houses: the band round the yard's edge, divided where
// the lots round it meet, from the houses down, and closed along the bottom
// but for a gate, each with its own lawn, vegetables, tree or shed. They go
// round what is left in the middle.
function gardens(plan) {
  const { shape, random, block, lawn: open } = plan, out = open ? 5 : 1.4, ring = shape.floor(out), out0 = ring === shape.ring ? 0 : out;
  const least = open ? 11 : 10, { corners, start, lengths, perimeter } = lotCorners(block, ring), cuts = [], sides = [];
  // (a narrow lot shares a garden with the next, and so do some others)
  for (const corner of corners) {
    const last = cuts.at(-1);
    if (cuts.length && corner.s - last < 1) sides[sides.length - 1] = sides.at(-1)?.house ? sides.at(-1) : corner;
    else if (!cuts.length || (corner.s - last > least && (corner.s - last > least * 1.6 || random() > .35))) { cuts.push(corner.s); sides.push(corner); }
  }
  while (cuts.length > 1 && cuts[0] + perimeter - cuts.at(-1) < least) { cuts.pop(); sides.pop(); }
  if (cuts.length < 4) return false;
  const big = shape.room > 12, deep = Math.min(open ? 9 : 10.5, shape.room - (big ? 3.5 : .9)) + out0;
  // (as deep as the band between the two outlines goes without folding over itself)
  const flat = ({ points, source }) => around(ring, points) && ring.every((a, i) => {
    const j = (i + 1) % ring.length, b = ring[j], c = points[source[j]], d = points[source[i]];
    return [[a, b, c], [a, b, d], [a, c, d], [b, c, d]].every(corners => signedArea(corners) > -1e-6);
  });
  let mapped = null, depth = deep;
  for (const share of [1, .85, .7, .55]) {
    const made = offsetPolygonMapped(ring, -(depth = deep * share));
    if (made && flat(made)) { mapped = made; break; }
  }
  if (!mapped) return false;
  // (hedges round a middle no wider than a path run to and fro in the grass:
  // detached houses' gardens want a green between them)
  const middle = mapped.points, core = deepest(middle);
  if (!core || core.room < (open ? 3.4 : 1) || calcPolygonArea(middle) < 40) return false;
  // The point at `s` round the ring, `t` of the way in
  const inner = i => mapped.points[mapped.source[i % ring.length]];
  const at = (s, t) => {
    const d = (s % perimeter + perimeter) % perimeter;
    let e = ring.length - 1;
    while (e > 0 && start[e] > d) e--;
    const f = lengths[e] ? Math.min(1, (d - start[e]) / lengths[e]) : 0;
    return lerp(lerp(ring[e], ring[(e + 1) % ring.length], f), lerp(inner(e), inner(e + 1), f), t);
  };
  const bends = (s0, s1) => [s0, ...[0, perimeter].flatMap(lap => start.map(s => s + lap)).filter(s => s > s0 + .05 && s < s1 - .05), s1];
  const cell = (s0, s1, t0, t1) => {
    const stops = bends(s0, s1);
    return dedupePolygon([...stops.map(s => at(s, t0)), ...stops.reverse().map(s => at(s, t1))], .01);
  };
  // (the garden at a yard's corner takes the whole corner: a boundary slanting
  // off into it, or turning sharply where it leaves the houses, is left out)
  const square = cuts.map((s0, k) => {
    const from = at(s0, 0), to = at(s0, 1), l = gap(from, to), { house, p } = sides[k], h = house ? gap(house, p) : 0;
    return l > 3 && l < depth * 1.25 && !sides[k].long && (!h || ((p.x - house.x) * (to.x - from.x) + (p.y - house.y) * (to.y - from.y)) / (h * l) > .86);
  });
  const kept = square.filter(Boolean).length;
  if (kept < 4 || kept < cuts.length * .5) return false;
  for (const list of [cuts, sides]) list.splice(0, list.length, ...list.filter((each, k) => square[k]));
  // (one kind of boundary to a yard: the row was built together)
  const wall = pick(['#a3694f', '#b08a68', '#9d7560'], random), hedge = pick(['#5d7f47', '#587a4c', '#698a50'], random), green = Math.floor(random() * 3);
  const made = random() < (block.style === 'Old town' ? .7 : open ? 0 : .3) ? { kind: 'wall', h: 1.7, w: .35, colour: wall } : random() < (open ? .65 : .35) ? { kind: 'hedge', h: 1.35, w: .8, colour: hedge } : { kind: 'fence', h: 1.35, colour: pick(['#8d7a60', '#a08a6a'], random) };
  const bound = (from, to) => { if (gap(from, to) > .8) plan.pieces.push({ ...lerp(from, to, .5), from, to, ...made }); };
  cuts.forEach((s0, k) => {
    const s1 = k + 1 < cuts.length ? cuts[k + 1] : cuts[0] + perimeter, use = random(), mid = (s0 + s1) / 2, lawn = cell(s0, s1, 0, 1);
    const width = gap(at(s0, .8), at(s1, .8)), a = at(mid - .5, .5), b = at(mid + .5, .5), l = gap(a, b) || 1;
    // (vegetables in rows at the bottom of two in five, a shed in one in eight, a tree in another two in five)
    const wide = Math.min(6.5, width * .5), f = { ux: (b.x - a.x) / l, uy: (b.y - a.y) / l }, spot = at(mid - width * .16, 1 - 3.1 / depth), bed = rectangle(spot.x, spot.y, wide, 3.4, f.ux, f.uy);
    const foot = at(mid, 1 - 2.6 / depth), shed = rectangle(foot.x, foot.y, 4, 2.6, f.ux, f.uy);
    const planted = use < .4 && width > 6 && around(lawn, bed) && bed.every(p => distanceToPolyline(p, closed(lawn)) > .7);
    plan.lay(lawn, GREENS[(green + k * (k % 2 ? 1 : 2)) % GREENS.length], planted ? [bed] : []);
    if (planted) { plan.lay(bed, BED); plan.pieces.push({ kind: 'crops', ...averagePoint(bed), ...f, outline: bed, colour: BED }); }
    else if (use < .52 && around(lawn, shed) && shed.every(p => distanceToPolyline(p, closed(lawn)) > .6) && plan.room(foot) > 2) {
      plan.pieces.push({ kind: 'shed', ...foot, ...f, w: 3 + random(), d: 2.4, h: 2.05, wall: pick(['#8a7358', '#7d8a72', '#9c8b74'], random), roof: pick(['#6b6f70', '#8c5f4c', '#77685a'], random), ring: shed });
    } else if (use < .92 && width > 3.4) plan.tree(at(s0 + (s1 - s0) * (.35 + random() * .3), .45 + random() * .2), 5 + random() * 2, { apart: 5 });
    // Down the side from the houses to the bottom,
    const { house, p } = sides[k], to = at(s0, .97), from = house ?? at(s0, 0);
    if (house && distanceToPolyline(p, [from, to]) > .35) { bound(from, p); bound(p, to); } else bound(from, to);
    // and along the bottom, from a gate
    const stops = bends(s0, s1).map(s => at(s, .97)), first = gap(stops[0], stops[1]);
    if (first > 2.4) stops[0] = lerp(stops[0], stops[1], 1.6 / first);
    for (let i = 1; i < stops.length; i++) bound(stops[i - 1], stops[i]);
  });
  plan.rim(ring, GREENS[green]);
  // What is left in the middle: a back lane, or a green shared by them all
  const lawn = core.room > 3.4 ? inset(middle, 1.3) : [];
  if (lawn.length < 3 || calcPolygonArea(lawn) < 20) { plan.lay(middle, PATH); return true; }
  plan.lay(middle, PATH, [lawn]);
  const shared = ['orchard', 'play', 'pond', 'allotments'], first = Math.floor(random() * 4);
  if (plan.inside(lawn, [...shared.slice(first), ...shared.slice(0, first)])) return true;
  plan.lay(lawn, GREENS[(green + 1) % 3]);
  plan.clump(core.point, Math.min(3, 1 + Math.floor(calcPolygonArea(lawn) / 60)), [6.8, 9.2], core.room * .8, { apart: 4.6, within: lawn });
  return true;
}

// A paved court. Either a planted bed fills the middle of it, following the
// court's own shape, with trees gathered in it, or the trees stand in a ring
// round a basin.
function court(plan) {
  const { shape, random } = plan, ring = plan.under(), paving = pick([PAVING, '#bfb59f', '#b3a48c'], random), m = shape.middle;
  if (random() < .3 && shape.room > 7 && shape.area < 1500) {
    const r = Math.min(6.2, shape.room - 2.6), count = r > 5 ? 7 : 6, turn = random();
    plan.lay(ring, paving); plan.rim(ring, paving);
    plan.pieces.push({ kind: 'basin', x: m.x, y: m.y, r: Math.min(2, r * .36), ring: circle(m.x, m.y, 2.6, 8) });
    for (let k = 0; k < count; k++) {
      const a = turn + (k + .5) / count * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a), q = { x: m.x + dx * r, y: m.y + dy * r };
      if (plan.tree(q, 5.4, { apart: 3 })) plan.trees.at(-1).pit = rectangle(q.x, q.y, 1.8, 1.8, dx, dy);
      if (k % 2) { const b = turn + k / count * Math.PI * 2; plan.bench({ x: m.x + Math.cos(b) * (r - .4), y: m.y + Math.sin(b) * (r - .4) }, -Math.cos(b), -Math.sin(b)); }
    }
    return true;
  }
  const walk = Math.min(5.5, shape.room * (.4 + random() * .14)), round = Math.min(4, shape.room * .36), core = inset(shape.ring, walk + round);
  let bed = core.length >= 3 ? growRound([core], round, .4)[0]?.outer : null;
  if (!bed || calcPolygonArea(bed) < 40 || bed.some(p => plan.room(p) < 1.2)) bed = circle(m.x, m.y, shape.room * .5, 9, random());
  // (rounded that much, a yard running to a point leaves no needle of lawn)
  bed = simplify(closed(bed), .35).slice(0, -1);
  // (a long one in two, a walk through between them)
  const f = turned(shape.frame), us = bed.map(p => along(shape.frame, p)), mid = -(Math.min(...us) + Math.max(...us)) / 2;
  const beds = calcPolygonArea(bed) < 230 ? [bed] : strips(bed, f, [mid - 1.1, mid + 1.1]).flatMap((pieces, k) => k === 1 ? [] : pieces), green = pick(GREENS, random);
  plan.lay(ring, paving, beds); plan.rim(ring, paving);
  for (const each of beds) {
    const middle = deepest(each);
    if (!middle) continue;
    plan.lay(each, green);
    plan.pieces.push({ kind: 'kerb', ...middle.point, outline: each, colour: '#d3c8b0', soil: green });
    plan.clump(middle.point, beds.length > 1 && calcPolygonArea(each) < 260 ? 2 : 3, [6.8, 9.6], Math.max(3.4, middle.room * .75), { apart: 4, within: each });
  }
  // (benches on the paving, looking in at it)
  bed.forEach((a, i) => {
    const b = bed[(i + 1) % bed.length], l = gap(a, b), p = lerp(a, b, .5), nx = (b.y - a.y) / l, ny = (a.x - b.x) / l;
    if (l > 5 && plan.fittings.length < 4) { plan.bench({ x: p.x + nx * 1.3, y: p.y + ny * 1.3 }, nx, ny); plan.lantern({ x: a.x + nx * 1.2, y: a.y + ny * 1.2 }); }
  });
  return true;
}

// Rows of low workshops down the middle of a cobbled court
function mews(plan) {
  const { shape, random } = plan, f = shape.frame, w = 6, d = 6.4;
  const fits = (u, v) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => plan.room(place(f, u + a * w / 2, v + b * d / 2)) > 1.7);
  // (two rows across a lane where there is the width for them, and a gap
  // with a tree in it every few units)
  const rows = [], run = 3 + Math.floor(random() * 3);
  for (const layout of shape.room > 13 ? [[-7.5, 7.5], [0]] : [[0], [1.5], [-1.5]]) {
    for (const v of layout) {
      const units = [];
      for (let u = shape.u0 + w / 2 + 1, k = 0; u < shape.u1 - w / 2 && units.length < (layout.length > 1 ? 5 : 7); u += w) {
        if (!fits(u, v)) { k = 0; continue; }
        if (k++ === run) { k = 0; plan.tree(place(f, u, v), 6 + random() * 2, { apart: 4 }); u -= w * .1; } else units.push(u);
      }
      if (units.length >= 3) rows.push({ v, units });
    }
    if (rows.length) break;
  }
  if (!rows.length) return false;
  const roofs = plan.block.style === 'Old town' ? ['#a35f4a', '#935443', '#ad7259'] : ['#6b7883', '#997f58', '#7e8a90'], roof = pick(roofs, random), walls = pick([['#c9b18c', '#b98d6f'], ['#d6c5a2', '#a65e52'], ['#bfae93', '#ae7a5e']], random);
  for (const { v, units } of rows) units.forEach((u, k) => {
    // (which sides stand open, as its own frame has them)
    const p = place(f, u, v), face = rows.length > 1 ? Math.sign(v) : 1, open = [!(u - units[k - 1] < w + .1), !(units[k + 1] - u < w + .1)];
    plan.pieces.push({ kind: 'workshop', x: p.x, y: p.y, ux: f.ux * face, uy: f.uy * face, w, d, h: 3.1, rise: 2.1, wall: walls[k % 2], roof: random() < .75 ? roof : pick(roofs, random), door: pick(['#4d6b63', '#7a4a3c', '#5b6470'], random), ends: face > 0 ? open : open.reverse(), ring: rectangle(p.x, p.y, w, d, f.ux, f.uy) });
  });
  plan.trees = plan.trees.filter(t => plan.pieces.every(piece => distanceToPolyline(t, closed(piece.ring)) > 2.2));
  // (and round planted beds in what is left open)
  const beds = [];
  for (let k = 0; k < 2; k++) {
    const open = deepest(shape.ring, [...plan.pieces.map(piece => piece.ring), ...beds.map(bed => bed.ring)]);
    if (!open || open.room < 5) break;
    const r = Math.min(4.2, open.room - 2.8);
    beds.push({ p: open.point, r, ring: circle(open.point.x, open.point.y, r, 8, random()) });
  }
  const cobbles = pick([COBBLE, '#aca28f'], random), floor = plan.under();
  plan.lay(floor, cobbles, beds.map(bed => bed.ring)); plan.rim(floor, cobbles);
  for (const { p, r, ring } of beds) {
    plan.lay(ring, GREENS[0]);
    plan.clump(p, 3, [5.8, 8.4], r * .62, { apart: 2.6 });
    plan.pieces.push({ kind: 'kerb', ...p, outline: ring, colour: '#d3c8b0', soil: GREENS[0] });
  }
  for (const u of [shape.u0 * .5, shape.u1 * .5]) plan.lantern(place(f, u, rows.length > 1 ? 0 : -5));
  return true;
}

// Fruit trees in rows over mown and unmown grass
function orchard(plan) {
  // (spread to fill it, two dozen trees at most)
  const { shape, random } = plan, f = shape.frame, row = Math.max(6.2, Math.sqrt(shape.area / 26)), cuts = [];
  for (let v = Math.ceil(shape.v0 / row) * row; v < shape.v1; v += row) { cuts.push(v - 1.1, v + 1.1); }
  const floor = plan.under(2.5);
  strips(floor, f, cuts).forEach((pieces, k) => { for (const piece of pieces) plan.lay(piece, k % 2 ? '#8ea35f' : '#7f9d59'); });
  plan.rim(floor, '#7f9d59');
  const spots = [];
  for (let v = Math.ceil(shape.v0 / row) * row, k = 0; v < shape.v1; v += row, k++) for (let u = Math.floor(shape.u0 / row) * row + (k % 2 ? row / 2 : 0); u < shape.u1; u += row) spots.push({ u, v, d: Math.hypot(u * .75, v) });
  let made = 0;
  for (const { u, v } of spots.sort((a, b) => a.d - b.d)) if (made < 24 && plan.tree(place(f, u, v), 4.7 + random() * .9, { least: 2, apart: 4 })) made++;
  return made >= 5;
}

// Vegetable plots in rows with paths between, their sheds and a glasshouse
function allotments(plan) {
  const { shape, random } = plan, ring = plan.under(2.5), inner = inset(shape.ring, 1.5);
  if (inner.length < 3) return false;
  // (rows across the yard, so none is longer than the yard is wide)
  const f = turned(shape.frame), bed = 5, path = 1.2, lo = Math.min(...inner.map(p => across(f, p))), hi = Math.max(...inner.map(p => across(f, p))), cuts = [];
  for (let v = lo + ((hi - lo - path) % (bed + path)) / 2; v < hi; v += bed + path) cuts.push(v, v + path);
  plan.lay(ring, '#86995c', [inner]); plan.rim(ring, '#86995c');
  let glass = 0;
  strips(inner, f, cuts).forEach((pieces, k) => {
    for (const piece of pieces) {
      if (k % 2) { plan.lay(piece, '#b5a27c'); continue; }
      const us = piece.map(p => along(f, p)), vs = piece.map(p => across(f, p)), u0 = Math.min(...us), u1 = Math.max(...us), v = (Math.min(...vs) + Math.max(...vs)) / 2;
      const parts = Math.max(1, Math.round((u1 - u0) / (7 + random() * 3))), at = [];
      for (let i = 1; i < parts; i++) at.push(u0 + (u1 - u0) * (i + (random() - .5) * .3) / parts);
      strips(piece, turned(f), at.map(u => -u).sort((a, b) => a - b)).forEach(plots => {
        for (const plot of plots) {
          const crop = pick(CROPS, random), c = averagePoint(plot), size = calcPolygonArea(plot);
          plan.lay(plot, crop);
          const q = { ...c, ux: f.ux, uy: f.uy }, fits = (w, d) => rectangle(c.x, c.y, w, d, f.ux, f.uy).every(p => insidePolygon(p, plot));
          if (glass < 1 && random() < .2 && fits(5.4, 3)) { glass++; plan.pieces.push({ kind: 'glasshouse', ...q, w: 5, d: 2.8, ring: rectangle(c.x, c.y, 5, 2.8, f.ux, f.uy) }); }
          else if (random() < .13 && fits(3, 2.6)) plan.pieces.push({ kind: 'shed', ...q, w: 2.6, d: 2.2, h: 2.05, wall: pick(['#8a7358', '#7d8a72', '#a08c6c'], random), roof: pick(['#6b6f70', '#8c5f4c', '#5d7a70'], random), ring: rectangle(c.x, c.y, 2.6, 2.2, f.ux, f.uy) });
          else if (size > 8) plan.pieces.push({ kind: 'crops', ...q, outline: plot, colour: crop, v });
        }
      });
    }
  });
  return true;
}

// Lawns either side of crossing walks, trees in rows down them, and a basin
// or a bed where the walks meet
function formal(plan) {
  const { shape, random } = plan, ring = plan.under(3), inner = inset(shape.ring, 1.6);
  if (inner.length < 3) return false;
  // (where they meet: halfway along if there is room there, else where there is most)
  let f = shape.frame;
  const half = 1.3, far = 200, middle = place(f, (shape.u0 + shape.u1) / 2, 0), at = plan.room(middle);
  if (at > shape.room * .75) f = { ...f, ...middle };
  const hub = Math.min(5.2, Math.min(shape.room, at || shape.room) * .45), turn = Math.atan2(f.uy, f.ux) + Math.PI / 8;
  const lawns = difference([inner], [ccw(box(f, -far, far, -half, half))], [ccw(box(f, -half, half, -far, far))], [circle(f.x, f.y, hub, 8, turn)]).filter(piece => calcPolygonArea(piece.outer) > 12);
  if (lawns.length < 3) return false;
  const green = pick(GREENS.slice(0, 3), random);
  plan.lay(ring, GRAVEL, lawns.map(piece => piece.outer)); plan.rim(ring, GRAVEL);
  for (const { outer } of lawns) plan.lay(outer, green);
  plan.pieces.push({ kind: random() < .55 ? 'basin' : 'roundbed', x: f.x, y: f.y, r: Math.max(1.5, hub - 2.4), flower: pick(['#c98a6b', '#cdb15f', '#a9839b'], random), ring: circle(f.x, f.y, hub - 1, 8) });
  // (a row down each side of the longer walk, and benches between them)
  const spacing = Math.max(7.4, (shape.u1 - shape.u0) / 4.6), scale = 5.8 + random() * 1.4;
  for (const v of [-half - 2.6, half + 2.6]) for (let u = hub + 2; u < shape.u1 - shape.u0; u += spacing) for (const side of [-1, 1]) {
    const p = place(f, side * u, v);
    if (lawns.some(piece => insidePolygon(p, piece.outer)) && plan.tree(p, scale, { apart: 4 }) && u < hub + spacing) plan.bench(place(f, side * (u + spacing / 2), Math.sign(v) * (half + .7)), Math.sign(v) * f.uy, -Math.sign(v) * f.ux);
  }
  for (const a of [.25, .75, 1.25, 1.75]) plan.lantern(place(f, Math.cos(a * Math.PI) * (hub + .4), Math.sin(a * Math.PI) * (hub + .4)));
  return true;
}

// A pond in a lawn, a walk round it, and trees gathered to one side
function pond(plan) {
  const { shape, random } = plan, m = shape.middle, r = Math.min(9, shape.room * .54), turn = random() * 6, f = shape.frame, sides = 9;
  // (longer the way the yard is, and not quite round)
  const reach = Math.min(1.7, Math.max(1, (shape.u1 - shape.u0) / (shape.v1 - shape.v0) * .8));
  const line = out => Array.from({ length: sides }, (_, k) => { const a = k / sides * Math.PI * 2, d = r * (.86 + .13 * Math.sin(a * 2 + turn) + .07 * Math.sin(a * 3 - turn)) + out; return place(f, Math.cos(a) * (d + r * (reach - 1)), Math.sin(a) * d); });
  const shore = line(0), bank = line(1), verge = line(2.5);
  if (verge.some(p => plan.room(p) < .5)) return false;
  const grass = plan.lawn ? plan.own : pick(GREENS, random), floor = plan.under(2.5);
  plan.lay(floor, grass, [verge]); plan.rim(floor, grass);
  if (plan.lawn) plan.rim(verge, PATH);
  plan.lay(verge, PATH, [bank]);
  plan.lay(bank, '#76925a', [shore]);
  plan.lay(shore, WATER);
  plan.pieces.push({ kind: 'shore', x: m.x, y: m.y, outline: shore, colour: '#a9a08c' });
  const side = random() < .5 ? -1 : 1, conifers = random() < .4, round = closed(verge);
  for (const [u, v, count] of [[side * (shape.u1 - shape.u0) * .36, 0, 3], [-side * (shape.u1 - shape.u0) * .3, r * 1.2, 1]]) plan.clump(place(f, u, v), count, [7, 10], 6, { apart: 4.4, species: conifers && count > 1 ? 'conifer' : undefined });
  plan.trees = plan.trees.filter(t => !insidePolygon(t, verge) && distanceToPolyline(t, round) > .6);
  for (const k of [1, 5]) { const p = lerp(verge[k], shore[k], -.3), l = gap(verge[k], shore[k]); plan.bench(p, (verge[k].x - shore[k].x) / l, (verge[k].y - shore[k].y) / l); }
  return true;
}

// A lawn with a worn path across it, trees gathered at either end, and lines
// of washing out where the houses have no gardens of their own
function green(plan) {
  const { shape, random, block } = plan, f = shape.frame, ring = plan.lawn ? shape.floor(5) : plan.under(2.5), bend = (random() - .5) * shape.room * .9, tone = Math.floor(random() * 3);
  const reach = Math.max(-shape.u0, shape.u1) + 12, line = Array.from({ length: 7 }, (_, k) => { const t = k / 6 * 2 - 1; return place(f, t * reach, bend * Math.cos(t * 2.4) * (1 - .3 * t)); });
  const side = d => line.map((p, k) => { const a = line[Math.max(0, k - 1)], b = line[Math.min(6, k + 1)], l = gap(a, b); return { x: p.x - (b.y - a.y) / l * d, y: p.y + (b.x - a.x) / l * d }; });
  const ribbon = ccw([...side(-.9), ...side(.9).reverse()]), lawns = difference([ring], [ribbon]), paths = intersection([ring], [ribbon]);
  for (const { outer, holes } of lawns) plan.lay(outer, plan.lawn ? plan.own : GREENS[(tone + (across(f, averagePoint(outer)) > 0 ? 1 : 0)) % 3], holes);
  for (const { outer, holes } of paths) { plan.lay(outer, PATH, holes); if (plan.lawn) plan.rim(outer, PATH); }
  if (!plan.lawn) plan.rim(ring, GREENS[tone]);
  if (block.style !== 'Civic quarter' && shape.room > 6) for (let k = 0, made = 0; k < 6 && made < 2; k++) {
    const v = (shape.room - 3) * (k % 2 ? -1 : 1) * (.4 + .2 * Math.floor(k / 2)), from = place(f, -4.5, v), to = place(f, 4.5, v);
    if (Math.min(plan.room(from), plan.room(to)) < 1.5 || plan.pieces.some(other => gap(other.from, from) < 2.8) || distanceToPolyline(lerp(from, to, .5), line) < 2.4 || distanceToPolyline(from, line) < 1.6 || distanceToPolyline(to, line) < 1.6) continue;
    plan.pieces.push({ kind: 'washing', ...lerp(from, to, .5), from, to, seed: Math.floor(random() * 1e6), ring: rectangle((from.x + to.x) / 2, (from.y + to.y) / 2, 10, 2, f.ux, f.uy) }); made++;
  }
  for (const u of [shape.u0 * .62, shape.u1 * .62]) plan.clump(place(f, u, (random() - .5) * 4), shape.area > 1300 ? 3 : 2, [7.4, 10.4], Math.min(9, shape.room), { apart: 4.6, off: line });
  for (const k of [2, 4]) { const a = line[k], b = line[k + 1], l = gap(a, b); plan.bench({ x: a.x - (b.y - a.y) / l * 1.5, y: a.y + (b.x - a.x) / l * 1.5 }, (b.y - a.y) / l, (a.x - b.x) / l); }
  return true;
}

// A court to play on, painted for its game
const GAMES = [
  { game: 'football', turf: ['#6f9a58', '#7ca564'], sizes: [[30, 17], [25, 14], [20, 11]] },
  { game: 'basketball', turf: ['#a8674f', '#b87a5c'], sizes: [[26, 14], [21, 12], [16, 10]] },
  { game: 'tennis', turf: ['#4f7f78', '#55898a'], sizes: [[24, 11], [20, 9.5]] },
];
const LINE = '#e4e1d2';
function play(plan) {
  const { shape, random, block } = plan, f = shape.frame, green = plan.nested || ['Garden quarter', 'Civic quarter', 'Market district'].includes(block.style), k = Math.floor(random() * 3);
  for (let i = 0; i < 3; i++) {
    const { game, turf, sizes } = GAMES[(k + i) % 3];
    for (const [w, d] of sizes) for (const [du, dv] of [[0, 0], [3, 0], [-3, 0], [0, 2], [0, -2], [6, 0], [-6, 0]]) {
      const at = { ...f, ...place(f, du, dv) }, apron = box(at, -w / 2 - 1.8, w / 2 + 1.8, -d / 2 - 1.8, d / 2 + 1.8);
      if (apron.some(p => plan.room(p) < 1)) continue;
      const pitch = box(at, -w / 2, w / 2, -d / 2, d / 2), l = .09;
      const floor = plan.under(green ? 2.5 : UNDER), grass = plan.lawn ? plan.own : green ? pick(GREENS, random) : CONCRETE, edge = game === 'football' ? '#8fa765' : '#8d8f88';
      plan.lay(floor, grass, [apron]); plan.rim(floor, grass);
      plan.lay(apron, edge, [pitch]);
      if (plan.lawn) plan.rim(apron, edge);
      // (the lines are what is left between the panels)
      const halves = [box(at, -w / 2 + l * 2, -l, -d / 2 + l * 2, d / 2 - l * 2), box(at, l, w / 2 - l * 2, -d / 2 + l * 2, d / 2 - l * 2)];
      plan.lay(pitch, LINE, halves);
      if (game === 'football') for (const [side, half] of halves.entries()) strips(half, turned(at), [-1, 1].map(s => s * w / 12 + (side ? -w / 4 : w / 4)).sort((a, b) => a - b)).forEach((pieces, j) => { for (const piece of pieces) plan.lay(piece, turf[j % 2]); });
      else for (const [side, half] of halves.entries()) {
        // (the keys, or the service boxes)
        const s = side ? 1 : -1, near = game === 'tennis' ? .6 : w / 2 - l * 2 - w * .2, far = game === 'tennis' ? w * .27 : w / 2 - l * 4, wide = d * (game === 'tennis' ? .36 : .17), key = ccw(box(at, s * near, s * far, -wide, wide));
        plan.lay(half, turf[0], [key]); plan.lay(key, turf[1]);
      }
      plan.pieces.push({ kind: 'pitch', x: at.x, y: at.y, ux: f.ux, uy: f.uy, w, d, game, ring: apron });
      for (const u of [shape.u0 * .8, shape.u1 * .8]) plan.clump(place(f, u, 0), 2, [6.6, 9.4], 5, { apart: 4.4 });
      return true;
    }
  }
  return false;
}

// Goods stacked in a yard, on concrete laid at different times
const BOXES = ['#8a5646', '#4f6d78', '#a08250', '#6b7f6e', '#77716a'];
const TRADES = { container: [6.1, 2.5, .5], timber: [5, 2.4, .5], heap: [5.4, 5, .3] };
// Up to `most` stacks of one trade, in a block from one end of the yard (`from`, -1 or 1)
function stack(plan, trade, most, from) {
  const { shape, random } = plan, f = shape.frame, [w, d, between] = TRADES[trade];
  let made = 0;
  for (let i = 0; i < 12 && made < most; i++) for (let j = -4; j <= 4 && made < most; j++) {
    const p = place(f, -from * ((from < 0 ? shape.u0 : -shape.u1) + 1 + w / 2 + i * (w + .9)), j * (d + between)), spot = rectangle(p.x, p.y, w, d, f.ux, f.uy);
    if (spot.some(q => plan.room(q) < .5) || plan.pieces.some(piece => piece.ring && (insidePolygon(p, piece.ring) || spot.some(q => insidePolygon(q, piece.ring) || distanceToPolyline(q, closed(piece.ring)) < between * .6)))) continue;
    made++;
    plan.pieces.push({ kind: trade, x: p.x, y: p.y, ux: f.ux, uy: f.uy, w, d, high: random() < .4 ? 2 : 1, colour: trade === 'heap' ? pick(['#c0a676', '#8b8680', '#a88a62'], random) : pick(BOXES, random), top: pick(BOXES, random), ring: spot });
  }
  return made;
}
function works(plan) {
  const { shape, random } = plan, split = shape.u0 + (shape.u1 - shape.u0) * (.3 + random() * .4), tones = random() < .5 ? ['#a8a598', '#96948a'] : ['#96948a', '#aaa595'];
  strips(plan.under(4), turned(shape.frame), [-split]).forEach((pieces, k) => { for (const piece of pieces) { plan.lay(piece, tones[k]); plan.rim(piece, tones[k]); } });
  // (one trade at one end, and in a big yard another at the other)
  const trades = ['container', 'timber', 'heap'], first = Math.floor(random() * 3), from = random() < .5 ? -1 : 1, big = shape.area > 520;
  const made = stack(plan, trades[first], Math.min(5, 1 + Math.floor(shape.area / 80)), from);
  return made + (big ? stack(plan, trades[(first + 1) % 3], 3, -from) : 0) > 0;
}

// A car park. Between the offices its rows of bays are a shade apart from the
// asphalt between them, with trees where a row stops short. Behind the
// warehouses goods are stacked in some of the empty bays.
const BAYS = '#989a92';
function parking(plan) {
  const { shape, random, block } = plan, bays = yardParking(block), drive = yardDrive(block.index), works = block.style === 'Warehouse district';
  const { ux, uy } = bays[0], f = { x: bays[0].x, y: bays[0].y, ux, uy }, rows = [], { width, depth } = YARD_BAY;
  for (const bay of bays) {
    const u = along(f, bay), v = across(f, bay), last = rows.at(-1);
    if (last && Math.abs(last.v - v) < .1 && u - last.u1 < width * 1.1) last.u1 = u; else rows.push({ v, u0: u, u1: u });
  }
  const strip = row => box(f, row.u0 - width / 2 - .15, row.u1 + width / 2 + .15, row.v - depth / 2 + .15, row.v + depth / 2 - .15), outlines = rows.map(strip);
  plan.lay(shape.ring, yardPaving(block), works ? [] : outlines); plan.rim(shape.ring, yardPaving(block));
  if (!works) for (const outline of outlines) plan.lay(outline, BAYS);
  // (the way in from the street stays open right across the yard)
  const entry = p => { if (!drive) return false; const dx = p.x - drive.mouth.x, dy = p.y - drive.mouth.y; return dx * drive.nx + dy * drive.ny > 0 && Math.abs(dx * drive.tx + dy * drive.ty) < drive.width / 2 + 1.5; };
  const off = (p, least) => outlines.every(outline => !insidePolygon(p, outline) && distanceToPolyline(p, closed(outline)) > least);
  if (works) {
    // (a few of the empty bays at one end, never an aisle)
    const trade = random() < .7 ? 'container' : 'timber', end = random() < .5 ? -1 : 1, empty = bays.filter(bay => !bay.taken).sort((a, b) => end * (along(f, a) - along(f, b)));
    for (const bay of empty.slice(0, Math.min(4, Math.ceil(empty.length * .3)))) {
      const at = { x: bay.x, y: bay.y, ux: bay.vx, uy: bay.vy }, w = trade === 'timber' ? 4.6 : 5, d = 2.35;
      plan.pieces.push({ kind: trade, ...at, w, d, high: random() < .35 ? 2 : 1, colour: pick(BOXES, random), top: pick(BOXES, random), ring: rectangle(bay.x, bay.y, w, d, bay.vx, bay.vy) });
    }
  } else for (const [k, row] of rows.entries()) for (const u of k % 2 ? [] : [row.u0 - width / 2 - 1.5, row.u1 + width / 2 + 1.5]) {
    const p = place(f, u, row.v);
    if (!entry(p) && off(p, 1.1) && plan.tree(p, 5 + random() * 1.6, { apart: 4 })) plan.trees.at(-1).pit = rectangle(p.x, p.y, 1.8, 1.8, ux, uy);
  }
  return true;
}

// Beds and a long pool set in pale paving, between offices
function plaza(plan) {
  const { shape, random } = plan, f = shape.frame, ring = plan.under(), paving = pick(['#c1bcae', '#b5b4a8', '#c6bda8'], random), holes = [], beds = [], w = 6.5, d = 3.4;
  const water = random() < .45, rows = shape.room > 7 ? [-4.4, 4.4] : [0];
  if (water && shape.room > 5.5) {
    const pool = box(f, -Math.min(9, shape.longest * .22), Math.min(9, shape.longest * .22), -1.6, 1.6);
    // (alone in the middle of a yard with room for one row)
    if (pool.every(p => plan.room(p) > 1.5)) { if (rows.length < 2) rows.length = 0; holes.push(pool); beds.push([pool, WATER]); plan.pieces.push({ kind: 'shore', x: f.x, y: f.y, outline: pool, colour: '#d5cfbf' }); }
  }
  for (const v of rows) for (let u = Math.ceil(shape.u0 / 9) * 9; u < shape.u1; u += 9) {
    const bed = box(f, u - w / 2, u + w / 2, v - d / 2, v + d / 2);
    if (bed.some(p => plan.room(p) < 1) || holes.some(hole => bed.some(p => insidePolygon(p, hole)) || hole.some(p => insidePolygon(p, bed)))) continue;
    holes.push(bed); beds.push([bed, pick(['#7d9c5c', '#6f8f58', '#8fa765'], random)]);
    plan.pieces.push({ kind: 'kerb', ...place(f, u, v), outline: bed, colour: '#d5cfbf', soil: beds.at(-1)[1] });
    plan.tree(place(f, u + (random() - .5) * 3, v), 5.4 + random() * 2, { apart: 3, least: 2 });
  }
  if (!holes.length) return false;
  plan.lay(ring, paving, holes); plan.rim(ring, paving);
  for (const [bed, colour] of beds) plan.lay(bed, colour);
  return true;
}

// A ring with its corners rounded `r` and whatever is narrower than twice that
// left off: a yard running to a point had a needle of lawn in it
const opened = (ring, r) => { const core = inset(ring, r); return core.length < 3 ? ring : simplify(closed(growRound([core], r, .3)[0]?.outer ?? ring), .3).slice(0, -1); };
// A yard too small for more: a lawn with a tree or two, a bed in the paving
// between offices, or just the block's own ground
function pocket(plan) {
  const { shape, random, block } = plan, old = block.style === 'Old town' || block.style === 'Market district';
  if (old && shape.room > 1.6) { const floor = opened(plan.under(2), Math.min(2.4, shape.room * .6)), grass = pick(GREENS, random); plan.lay(floor, grass); plan.rim(floor, grass); }
  else if (!plan.lawn && block.style !== 'Warehouse district' && shape.room > 3) {
    const bed = inset(shape.ring, 1.2);
    if (bed.length >= 3 && calcPolygonArea(bed) > 12) { plan.lay(plan.under(), PAVING, [bed]); plan.rim(plan.under(), PAVING); plan.lay(bed, pick(GREENS, random)); }
  }
  // (a row of trees down it, unevenly spaced: one alone looked forgotten)
  if ((old || plan.lawn || shape.room > 3) && block.style !== 'Warehouse district') for (let u = shape.u0 + 3 + random() * 2, made = 0; u < shape.u1 - 2 && made < 6; u += 6 + random() * 3) {
    if (plan.tree(place(shape.frame, u, (random() - .5) * Math.min(3, shape.room)), 4.4 + random() * 2.4, { least: 1.3, apart: 4.4 })) made++;
  }
  return true;
}

const MAKERS = { gardens, court, mews, orchard, allotments, formal, pond, green, play, works, plaza, pocket };
// The least a yard needs for each: the room at its deepest and its area
const NEEDS = { gardens: [4.2, 260], court: [5, 220], mews: [6.2, 450], orchard: [5.5, 380], allotments: [7, 600], formal: [7, 480], pond: [8, 520], green: [5, 300], play: [6.8, 420], works: [2.1, 90], plaza: [4, 160] };

// Uses that suit a big yard whole. Any other over this many square meters is
// divided across, and each part has its own.
const WHOLE = new Set(['gardens', 'formal']), BIG = 2600;

let plans = null;
// Every yard's plan by its block, chosen in one pass so neighbors differ
function yardPlans() {
  if (plans?.city === CITY.blocks) return plans;
  plans = new Map(); plans.city = CITY.blocks;
  const chosen = [];
  // The uses that fit, best first: a hash of each by where the yard is,
  // sharpened by its weight, which falls with each neighbor that has it
  const suited = (block, shape) => {
    const { x, y } = shape.middle, near = {};
    for (const other of chosen) { const d2 = (other.x - x) ** 2 + (other.y - y) ** 2; if (d2 < NEAR * NEAR) near[other.kind] = (near[other.kind] ?? 1) * (d2 < NEXT * NEXT ? .02 : .4); }
    return Object.entries(USES[block.style] ?? USES['Market district']).filter(([kind]) => shape.room >= NEEDS[kind][0] && shape.area >= NEEDS[kind][1])
      .map(([kind, weight], k) => [kind, randomAt(Math.round(x) + k * 37, Math.round(y) + 7612, CITY.seed) ** (1 / (weight * (near[kind] ?? 1)))])
      .sort((a, b) => b[1] - a[1]).map(([kind]) => kind);
  };
  const lay = (whole, shape) => {
    const { x, y } = shape.middle, uses = suited(whole.block, shape), random = seededRandom(Math.floor(randomAt(Math.round(x), Math.round(y) + 7611, CITY.seed) * 0xffffffff) >>> 0);
    if (shape.area > BIG && shape.u1 - shape.u0 > 44 && uses.length && !WHOLE.has(uses[0])) {
      const { parts, line } = divide(shape, .4 + random() * .2);
      if (parts.length > 1 && parts.every(Boolean)) {
        for (const part of parts) lay(whole, part);
        if (line) {
          const [a, b] = line, l = gap(a, b), dx = (b.x - a.x) / l, dy = (b.y - a.y) / l, from = housed(whole.block, a, -dx, -dy), to = housed(whole.block, b, dx, dy);
          whole.pieces.push({ kind: whole.lawn ? 'hedge' : 'wall', ...lerp(from, to, .5), from, to, h: whole.lawn ? 1.35 : 1.9, w: whole.lawn ? .8 : .4, colour: whole.lawn ? '#5d7f47' : '#a98468' });
        }
        return;
      }
    }
    // (and no use twice in one yard, if another fits)
    for (const kind of [...uses.filter(kind => !whole.kinds.includes(kind)), ...uses, 'pocket']) {
      const plan = new Plan(whole.block, shape, random);
      plan.taken = whole.kinds;
      if (!MAKERS[kind](plan)) continue;
      whole.add(plan);
      for (const each of [kind, ...plan.kinds]) { whole.kinds.push(each); if (each !== 'pocket') chosen.push({ x, y, kind: each }); }
      return;
    }
  };
  for (const block of CITY.blocks) {
    if (!(block.yard?.length >= 3) || block.park || placeForBlock(block.index)) continue;
    const shape = yardShape(block);
    if (!shape) continue;
    const whole = new Plan(block, shape, seededRandom(CITY.seed * 137 + block.index * 7919));
    if (yardParking(block).length) { parking(whole); whole.kinds.push('parking'); } else lay(whole, shape);
    whole.kind = whole.kinds[0];
    plans.set(block.index, whole);
  }
  return plans;
}
// A block's yard: { kinds, ground, trees, pieces, fittings }, or null for a
// park, a venue's block or a block with no yard
export const yardPlan = index => yardPlans().get(index) ?? null;
