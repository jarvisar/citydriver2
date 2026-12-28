import * as THREE from 'three';
import { CITY, cityStyleDistrict } from './city.js';
import { PAVEMENT_LEVEL as G } from './city-route.js';
import { randomAt, seededRandom } from './route.js';
import { integer, edgeLength, edgeFacade, edgeWindows, cornice, wallTop } from './city-building-parts.js';
import { crownSign } from './city-building-signs.js';
import { footprintSolids } from './colliders.js';
import { bar, circle, gabled, hipped, loft, rectangle, spire, turned } from './city-shapes.js';
import { broad, tieredSolids } from './city-roof-forms.js';
import { averagePoint, calcPolygonArea, distanceToPolyline, insidePolygon, interiorPoint, offsetPolygon, offsetPolygonMapped, polygonBounds, signedArea } from '../mapgen/polygon-util.js';
import { difference } from '../mapgen/booleans.js';
import { simplify } from '../mapgen/simplify.js';

// The middle of town: how high its buildings stand, the shapes of its towers
// and what they end in. Downtown has the skyline, a main summit, most often a
// lower one and a shoulder between, wherever its own seed and shape put them;
// Midtown the lower half of the same family of buildings.
//
// Every tall building is a base over its whole lot, no more than a floor or
// two over the houses next door, whose party walls are blank, and a tower on
// it that stands clear of its neighbors, with windows all round.
export const inCentre = district => district === 'Downtown' || district === 'Midtown';

// The most stories anything has (102.6 m to its roof), and the highest a mast
// may reach over the pavement: the helicopter's ceiling is 120 m, and shadows
// are cast from 130 at most
const TALLEST = 27, MAST = 118;
const FLOOR = 3.6, BASE = 5.4;
const LAMP = new THREE.PlaneGeometry(1, 1);
const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);

// The stories planLot used to give a building in the middle of town. What
// they come to is no longer used (see centrePlan), but the draws they make
// are: every shop, door and sign after them comes from the same stream.
export function centreFloors({ floors, district, downtown, random }) {
  if (district === 'Downtown') {
    floors += Math.round(Math.max(0, 1.1 - downtown) * 7 * random());
    if (random() < .2) floors += integer(random, 4, 9);
    return Math.min(floors, 30);
  }
  return downtown < 1.6 ? floors + Math.round((1.6 - downtown) * 3 * random()) : floors;
}

// The floors of any other district's building over its setback: a narrower
// block on its podium. Returns the roof it ends in, or null where it is too
// small to have one.
export function* upperFloorsSteps(c, b, { ring, lowerTop, height, trim, solids, random }) {
  const inset = Math.min(4, b.breadth * .15), upper = offsetPolygon(ring, -inset);
  if (upper.length < 3 || calcPolygonArea(upper) <= 50) return null;
  const top = G + height, wall = b.type === 'office' ? '#7898a6' : b.wall;
  c.bodies.prism(upper, lowerTop + .12, wallTop(c, top), wall);
  for (let i = 0; i < upper.length; i++) {
    const f = edgeFacade(c, upper[i], upper[(i + 1) % upper.length]);
    f.street = true;
    if (f.span >= 2.5) { edgeWindows(c, b, f, lowerTop + .12, b.floors - b.setbackFloors, random); yield; }
  }
  const { deck, holes } = cornice(c.bodies, upper, top, trim, b.roof, wall, .85, [], null, null, c.distant);
  // (the podium's roof, round the tower, is lower: someone up there stood on air over it)
  for (const solid of solids) solid.top = lowerTop;
  footprintSolids(c, upper, top);
  return { deck, holes, top };
}

// ---- The skyline: worked out once a city, from its lots

let skyline = null;
// Where the skyline peaks ({ x, y, reach, high, tx, ty, long }) and, for each
// lot of the middle of town by its index, how near the top of it the lot is
// (`e`, 0 to 1), its stories and those of its base
export function centreSkyline() {
  if (skyline?.city === CITY.lots) return skyline;
  const traits = seededRandom((CITY.seed ^ 0x5e1f3a) >>> 0), lots = new Map(), town = [], around = [];
  CITY.lots.forEach((ring, index) => {
    const at = averagePoint(ring), district = cityStyleDistrict(at.y, at.x);
    if (district !== 'Downtown') around.push(at);
    if (!inCentre(district)) return;
    const lot = lotTraits(ring, index, at, district);
    lots.set(index, lot);
    if (district === 'Downtown') town.push(lot);
  });
  skyline = { city: CITY.lots, lots, peaks: summits(town, around, traits) };
  // (how near downtown a lot of Midtown is, 1 at its edge to 0 at 190 m)
  for (const lot of lots.values()) if (lot.district !== 'Downtown') {
    let least = 1e9;
    for (const p of town) { const d = (p.x - lot.x) ** 2 + (p.y - lot.y) ** 2; if (d < least) least = d; }
    lot.skirt = smooth(1.15 - Math.sqrt(least) / 190);
  }
  const { peaks } = skyline, noise = (x, y) => CITY.field.noise2D(x / 170 + 71.3, y / 170 - 18.9);
  for (const lot of lots.values()) {
    const rough = 1 + .4 * noise(lot.x, lot.y);
    lot.e = 0;
    for (const p of peaks) {
      // (an oval along the peak's own ridge, its edge roughened: no cone)
      const dx = lot.x - p.x, dy = lot.y - p.y, u = (dx * p.tx + dy * p.ty) / p.long, v = (dx * p.ty - dy * p.tx) * p.long;
      lot.e = Math.max(lot.e, p.high * Math.exp(-.8 * (u * u + v * v) / (p.reach * p.reach) * rough));
    }
    // (and it comes down to the streets round it at downtown's own edge)
    lot.e *= lot.district === 'Downtown' ? .55 + .45 * smooth(lot.inside / 110) : .55;
  }
  stories(lots, town);
  return skyline;
}
// What a lot's stories go by: where it is, its size, whether it stands on a
// broad street, and draws of its own, from its place alone
function lotTraits(ring, index, at, district) {
  const hx = Math.round(at.x), hy = Math.round(at.y), hash = salt => randomAt(hx, hy + salt, CITY.seed);
  const kinds = CITY.lotEdges?.[index];
  let front = null, longest = 0;
  ring.forEach((a, k) => {
    const b = ring[(k + 1) % ring.length], l = Math.hypot(b.x - a.x, b.y - a.y);
    if ((!kinds || kinds[k] === 'street') && l > longest) { longest = l; front = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  });
  const rank = front ? CITY.roadIndex.nearest(front.x, front.y, 26)?.road.profile.rank ?? 1 : 1;
  return { index, ring, kinds, x: at.x, y: at.y, district, hash, block: CITY.lotBlocks?.[index] ?? -1, area: calcPolygonArea(ring), rank, inside: 0, skirt: 0, e: 0, u: hash(911), v: hash(1733), w: hash(2467), beside: [] };
}
// The summits of the skyline: the main one well inside downtown, three times
// in four a lower one across it, and now and then a small knot of towers
function summits(town, around, traits) {
  if (!town.length) return [];
  let x = 0, y = 0;
  for (const lot of town) { x += lot.x / town.length; y += lot.y / town.length; }
  let xx = 0, xy = 0, yy = 0;
  const near = around.filter(p => Math.hypot(p.x - x, p.y - y) < CITY.downtown.radius * 2.4);
  for (const lot of town) {
    xx += (lot.x - x) ** 2; xy += (lot.x - x) * (lot.y - y); yy += (lot.y - y) ** 2;
    let least = 1e9;
    for (const p of near) { const d = (p.x - lot.x) ** 2 + (p.y - lot.y) ** 2; if (d < least) least = d; }
    lot.inside = Math.sqrt(least);
  }
  // Downtown's long axis, which its summits lean along
  const axis = Math.atan2(2 * xy, xx - yy) / 2, size = CITY.downtown.radius, peaks = [];
  const add = (score, high, reach, long) => {
    const lot = town.reduce((best, each) => { const s = score(each); return s > best.s ? { s, each } : best; }, { s: -Infinity }).each, turn = axis + (traits() - .5) * 1.1;
    if (lot) peaks.push({ x: lot.x, y: lot.y, high, reach, tx: Math.cos(turn), ty: Math.sin(turn), long });
  };
  const from = (lot, k = 0) => peaks[k] ? Math.hypot(lot.x - peaks[k].x, lot.y - peaks[k].y) : 0;
  add(lot => smooth(lot.inside / 170) + lot.u * .75, 1, Math.max(150, Math.min(260, size * (.38 + traits() * .12))), 1.08 + traits() * .3);
  const far = Math.max(...town.map(lot => from(lot)));
  if (traits() < .78) {
    const high = .64 + traits() * .22;
    add(lot => from(lot) < Math.min(210, far * .55) ? -1 : smooth(lot.inside / 120) * .7 + lot.v * .6 + from(lot) / far * .5, high, Math.max(100, Math.min(175, size * (.23 + traits() * .11))), 1 + traits() * .4);
  }
  if (traits() < .5) add(lot => from(lot) < 170 || (peaks[1] && from(lot, 1) < 170) ? -1 : lot.w + smooth(lot.inside / 70) * .3, .5 + traits() * .16, 75 + traits() * 35, 1);
  return peaks;
}

// Each lot's stories, and those of its base
function stories(lots, town) {
  const blocks = new Map(), cell = 60, grid = new Map(), key = (x, y) => Math.floor(x / cell) * 4096 + Math.floor(y / cell);
  for (const lot of lots.values()) {
    if (!blocks.has(lot.block)) blocks.set(lot.block, []);
    blocks.get(lot.block).push(lot);
    if (lot.area < 380) continue;
    const k = key(lot.x, lot.y);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(lot);
  }
  // (whether it was dealt the highest draw of the lots big enough for a tower within `reach` of it, 60 m at most)
  const first = (lot, reach) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const other of grid.get(key(lot.x + i * cell, lot.y + j * cell)) ?? [])
      if (other !== lot && other.u > lot.u && Math.hypot(other.x - lot.x, other.y - lot.y) < reach) return false;
    return true;
  };
  const slow = (x, y) => CITY.field.noise2D(x / 330 - 44.1, y / 330 + 9.7);
  for (const lot of lots.values()) {
    const { e, v, w, area, rank, skirt } = lot, town = lot.district === 'Downtown', broad = rank >= 3 ? 1 : 0;
    // The walls along the street: a block's, a floor or two either way
    const street = (town ? 4.7 : 3.7) + randomAt(lot.block, 7611, CITY.seed) * 2.8 + broad * .8 + e * 1.4 + (v < .24 ? -1.2 : v > .86 ? 2 : v > .6 ? 1 : 0);
    lot.base = Math.max(2, Math.round(street));
    // (what stands out where there is no summit gathers in some quarters and
    // is missing from others: evenly spaced it reads as a fence on the horizon)
    const gathered = smooth(.5 + slow(lot.x, lot.y) * .7), odd = lot.hash(3181);
    lot.tower = area > 380 && (town ? w < .14 + .34 * gathered + e && first(lot, 30 + 28 * (1 - e)) : w < .1 + (.45 + .35 * skirt) * gathered + e && first(lot, 58 - 16 * skirt));
    if (lot.tower) lot.floors = town ? 10 + 5 * gathered * v + 16 * e ** .9 * (.7 + .34 * v) : 8.2 + 3.6 * v + 12 * e + 3.4 * skirt * gathered;
    // (the shoulder: buildings of a middling height between the towers)
    else if (town && area > 300 && odd < .16 + e * .8) lot.floors = 8.5 + 6 * v + 5 * e;
    else lot.floors = street + (town ? .6 + 2.4 * w + 2 * e : odd < .3 ? 2.4 : w * 1.4) + 2 * e + skirt * .8;
    lot.floors = Math.max(2, Math.min(TALLEST, Math.round(lot.floors)));
  }
  // The top of the main summit is a building worth the name
  const best = town.filter(lot => lot.area > 620).sort((a, b) => b.e + b.u * .12 - a.e - a.u * .12);
  best.slice(0, 4).forEach((lot, k) => { lot.tower = true; lot.mast = k === 0; lot.floors = Math.max(lot.floors, TALLEST - k - (k ? Math.round(lot.v) : 0)); });
  // (now and then the lower summit has a mast of its own)
  if (skyline.peaks[1] && randomAt(CITY.seed, 7617) < .6) {
    const p = skyline.peaks[1], next = town.filter(lot => lot.tower && !lot.mast).reduce((a, b) => Math.hypot(a.x - p.x, a.y - p.y) < Math.hypot(b.x - p.x, b.y - p.y) ? a : b, best[0]);
    if (next) next.mast = true;
  }
  // No base stands more than two floors over the base next door: its party walls are blank
  for (const list of blocks.values()) for (const lot of list) lot.ring.forEach((a, k) => {
    if (lot.kinds?.[k] !== 'side') return;
    const b = lot.ring[(k + 1) % lot.ring.length], l = Math.hypot(b.x - a.x, b.y - a.y) || 1, turn = signedArea(lot.ring) < 0 ? -1 : 1;
    const p = { x: (a.x + b.x) / 2 + (b.y - a.y) / l * .8 * turn, y: (a.y + b.y) / 2 - (b.x - a.x) / l * .8 * turn };
    const other = list.find(each => each !== lot && Math.abs(each.x - p.x) < 60 && insidePolygon(p, each.ring));
    if (other) lot.beside.push(other);
  });
  for (const lot of lots.values()) lot.base = Math.min(lot.base, lot.floors);
  for (let lowered = true; lowered;) {
    lowered = false;
    for (const lot of lots.values()) for (const other of lot.beside) if (lot.base > other.base + 2) { lot.base = other.base + 2; lowered = true; }
  }
}

// ---- What stands on a lot: a base and the parts of a tower over it

// The shapes a tall building may take over its base, by its kind and how near
// a summit it is ([shape, weight, least e]):
//   slab     a thin block, along the street or end on to it
//   steps    two or three tiers, each stepped in from the one below
//   shaft    a slim square tower
//   cut      a tower with its corners cut, the top floors stepped in again
//   pair     two slabs of different heights on one base
//   offset   two slabs side by side, slipped past each other, one the taller
//   sheer    straight up from the street, clear of the neighbors to each side
//   attic    the whole of it over the lot but the top floor or two, set back
const SHAPES = {
  office: [['slab', 20], ['offset', 28], ['cut', 17], ['shaft', 24, .36], ['pair', 28], ['sheer', 17], ['steps', 8]],
  atrium: [['slab', 16], ['offset', 24], ['cut', 24], ['shaft', 20, .36], ['pair', 28], ['sheer', 20], ['steps', 6]],
  deco: [['steps', 56], ['sheer', 18], ['shaft', 16, .42], ['cut', 10]],
  other: [['slab', 44], ['steps', 22], ['sheer', 34]],
};
const FAMILY = { office: 'office', atrium: 'atrium', deco: 'deco' };
const weighted = (list, u) => {
  let at = u * list.reduce((sum, [, w]) => sum + w, 0);
  for (const [value, w] of list) if ((at -= w) <= 0) return value;
  return list[0][0];
};
// The way a building's main front runs, along the longest of its streets (a
// front round a curve by its chord), and out from it
function frontage(ring, street) {
  const n = ring.length, way = ring.map((a, i) => { const b = ring[(i + 1) % n], l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (b.x - a.x) / l, y: (b.y - a.y) / l, l }; });
  let best = null, most = -1;
  way.forEach((w, i) => {
    if (!street[i]) return;
    let x = 0, y = 0, l = 0;
    way.forEach((o, j) => { if (street[j] && o.x * w.x + o.y * w.y > .93) { x += o.x * o.l; y += o.y * o.l; l += o.l; } });
    if (l > most) { most = l; const d = Math.hypot(x, y) || 1; best = { x: x / d, y: y / d }; }
  });
  return best ?? way[0];
}
// A rectangle about `w` along the street by `d` back from it that stands
// wholly inside `ring`, near the front and at `side` of it (-1 to 1), as
// near its full size as fits, or null under `least` square meters
function plate(ring, way, w, d, side, least) {
  // (the ring as it lies along the street, u, and out toward it, v)
  const n = ring.length, U = ring.map(p => p.x * way.x + p.y * way.y), V = ring.map(p => p.x * way.y - p.y * way.x);
  const u0 = Math.min(...U), u1 = Math.max(...U), v0 = Math.min(...V), v1 = Math.max(...V);
  w = Math.min(w, u1 - u0); d = Math.min(d, v1 - v0);
  // Whether a box about (u, v) is inside: its middle is, and no side of the ring runs into it
  const holds = (u, v, a, b) => {
    let inside = false;
    for (let i = 0, k = n - 1; i < n; k = i++) {
      const p = U[i] - u, q = V[i] - v, r = U[k] - u, s = V[k] - v;
      if ((q > 0) !== (s > 0) && 0 < (r - p) * -q / (s - q) + p) inside = !inside;
      if ((p >= a && r >= a) || (p <= -a && r <= -a) || (q >= b && s >= b) || (q <= -b && s <= -b)) continue;
      // (the side's line passes to one side of the whole box, or cuts it)
      const du = r - p, dv = s - q;
      if (Math.abs(p * dv - q * du) < a * Math.abs(dv) + b * Math.abs(du)) return false;
    }
    return inside;
  };
  // (the biggest that fits of its own size and three smaller ones each way, tried at closer steps on an awkward lot)
  const sizes = [1, .86, .73, .6].flatMap(a => [1, .86, .73, .6].map(b => [Math.max(Math.min(w, 11), w * a), Math.max(Math.min(d, 11), d * b)])).filter(([W, D]) => W * D >= least).sort((a, b) => b[0] * b[1] - a[0] * a[1]);
  const across = n > 6 ? 16 : 12, back = n > 6 ? 8 : 4;
  for (const [W, D] of sizes) {
    let u = 0, v = 0, nearest = Infinity;
    for (let i = 0; i <= across; i++) for (let j = 0; j <= back; j++) {
      const off = Math.abs(i / across * 2 - 1 - side) + j / back * 1.4;
      if (off >= nearest) break;
      const x = u0 + W / 2 + (u1 - u0 - W) * i / across, y = v1 - D / 2 - (v1 - v0 - D) * j / back;
      if (holds(x, y, W / 2 - .05, D / 2 - .05)) { u = x; v = y; nearest = off; }
    }
    if (nearest < Infinity) return rectangle(u * way.x + v * way.y, u * way.y - v * way.x, W, D, way.x, way.y);
  }
  return null;
}
// A ring with its corners cut `by` meters
const cutCorners = (ring, by) => ring.flatMap((p, i) => {
  const n = ring.length, a = ring[(i + n - 1) % n], b = ring[(i + 1) % n], la = Math.hypot(a.x - p.x, a.y - p.y), lb = Math.hypot(b.x - p.x, b.y - p.y);
  return [{ x: p.x + (a.x - p.x) / la * by, y: p.y + (a.y - p.y) / la * by }, { x: p.x + (b.x - p.x) / lb * by, y: p.y + (b.y - p.y) / lb * by }];
});
const breadthOf = ring => { let least = Infinity; for (let i = 0; i < ring.length; i++) least = Math.min(least, Math.max(...ring.map(p => ((p.x - ring[i].x) * (ring[(i + 1) % ring.length].y - ring[i].y) - (p.y - ring[i].y) * (ring[(i + 1) % ring.length].x - ring[i].x)) / -(edgeLength(ring, i) || 1)))); return least; };
// A ring stepped in from itself, its curves drawn in a few straight walls
function stepped(ring, inset) {
  const inner = offsetPolygon(ring, -inset);
  if (inner.length < 3) return [];
  if (inner.length <= 6) return inner;
  const first = inner.reduce((best, p, i) => turnAt(inner, i) > turnAt(inner, best) ? i : best, 0);
  const plain = simplify([...inner.slice(first), ...inner.slice(0, first + 1)], .8).slice(0, -1).map(p => ({ x: p.x, y: p.y }));
  return plain.length >= 3 ? plain : [];
}
function turnAt(ring, i) {
  const n = ring.length, a = ring[(i + n - 1) % n], p = ring[i], b = ring[(i + 1) % n];
  return Math.abs(Math.atan2((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x), (p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y)));
}
const areaOf = ring => ring?.length >= 3 ? calcPolygonArea(ring) : 0;
// The stories a tower on this ring may have in all: at most seven times as tall as it is broad
const slender = ring => Math.floor((breadthOf(ring) * 7 - BASE) / FLOOR);
// A tier of a tower is worth its walls down to this much floor (square meters)
const LEAST = 105;

// The parts over a base of `base` stories, `floors` in all: [{ ring, from,
// to, crown }], each standing on the one before it or on the base; `crown`
// on what ends in the sky. Null where the lot has no room for them.
function towerParts(shape, { ring, street, way, base, floors, hash }) {
  const up = floors - base, clear = 2.7 + hash(3301) * .8, step = 2.4 + hash(3302) * 2.4, side = hash(3303) * 2 - 1;
  const room = (front, other) => offsetPolygonMapped(ring, (a, b, i) => street[i] ? -front : -other)?.points ?? stepped(ring, Math.max(front, other));
  const done = parts => parts.some(p => areaOf(p.ring) < LEAST * (p.top ? .6 : 1)) ? null : parts;
  if (shape === 'attic') return done([{ ring: stepped(ring, 2 + hash(3304) * .8), from: base, to: Math.min(floors, base + 4), crown: true }]);
  if (shape === 'steps') {
    const rise = up < 5 ? [1] : up < 9 ? [.62, .38] : [.5, .3, .2];
    let first = stepped(ring, step * .6 + 1.2);
    // (over a big lot, a tower on part of it and not the lot itself going up)
    if (up > 6 && areaOf(first) > 760) first = plate(room(step, clear), way, 27 + hash(3308) * 5, 24 + hash(3309) * 4, side, 200) ?? first;
    if (areaOf(first) < LEAST) return null;
    const parts = [], most = Math.min(floors, slender(first), areaOf(first) > 760 ? base + 5 : TALLEST);
    if (most < base + 2) return null;
    let from = base, inner = first;
    for (const [k, share] of rise.entries()) {
      const to = k === rise.length - 1 ? most : Math.min(most - 2, from + Math.max(2, Math.round((most - base) * share)));
      if (k) {
        const next = stepped(inner, 2 + hash(3305 + k) * 1.3);
        if (to <= from || next.length < 4 || areaOf(next) < 90 || breadthOf(next) < 8.5) { parts.at(-1).to = most; break; }
        inner = next;
      }
      parts.push({ ring: inner, from, to }); from = to;
    }
    parts.at(-1).crown = true;
    return parts;
  }
  if (shape === 'sheer') {
    // (its street walls carry straight on up from the base's, a hair proud of
    // them: a curved front, drawn in short chords, has another shape)
    if (street.some((s, i) => s && edgeLength(ring, i) < 5)) return null;
    const body = room(-.04, clear + .4);
    if (areaOf(body) < 150 || breadthOf(body) < 10 || (up > 7 && areaOf(body) > 640)) return null;
    const top = up >= 7 ? stepped(body, 1.5) : [], last = areaOf(top) > 110 ? floors - (up > 11 ? 3 : 2) : floors;
    const parts = [{ ring: body, from: base, to: last, sheer: true }];
    if (last < floors) parts.push({ ring: top, from: last, to: floors, top: true });
    parts.at(-1).crown = true;
    return parts;
  }
  const open = room(step, clear);
  if (areaOf(open) < LEAST) return null;
  if (shape === 'slab') {
    const long = 25 + hash(3306) * 10, thin = 14.5 + hash(3307) * 3.5, end = hash(3308) < .36, body = plate(open, way, end ? thin : long, end ? long : thin, side, 150);
    return body && [{ ring: body, from: base, to: Math.min(floors, slender(body)), crown: true }];
  }
  if (shape === 'shaft') {
    const wide = 17.5 + hash(3306) * 4, body = plate(open, way, wide, wide * (.92 + hash(3307) * .16), side, 230);
    if (!body) return null;
    const waist = up > 12 && hash(3309) < .5 ? Math.round(base + up * (.62 + hash(3310) * .2)) : 0, inner = waist ? offsetPolygon(body, -1.6) : null;
    return waist ? [{ ring: body, from: base, to: waist }, { ring: inner, from: waist, to: floors, crown: true }] : [{ ring: body, from: base, to: floors, crown: true }];
  }
  if (shape === 'cut') {
    const wide = 20 + hash(3306) * 6, body = plate(open, way, wide, wide * (.8 + hash(3307) * .3), side, 250);
    if (!body) return null;
    const ring = cutCorners(body, 3.2 + hash(3309) * 1.2), most = Math.min(floors, slender(body));
    if (most - base < 8) return [{ ring, from: base, to: most, crown: true }];
    const last = most - 3 - Math.round(hash(3310) * 2);
    return done([{ ring, from: base, to: last }, { ring: offsetPolygon(ring, -1.9), from: last, to: most, top: true, crown: true }]);
  }
  if (shape === 'offset') {
    const body = plate(room(2.4, 2.4), way, 24 + hash(3306) * 7, 17 + hash(3307) * 6, side, 280);
    if (!body) return null;
    const { at, w, d } = lie(body), slip = 3.3 + hash(3309) * 1.5, most = Math.min(floors, slender(body)), step = Math.max(2, Math.round((most - base) * (.18 + hash(3310) * .24)));
    if (w < 20 || d < 13.5 || most - base < 5) return null;
    const turn = hash(3308) < .5 ? 1 : -1, ring = points => points.map(([u, v]) => at(u * turn, v * turn)), u = w / 2, v = d / 2;
    return [{ ring: ring([[0, -v], [u, -v], [u, v - slip], [0, v - slip], [0, v], [-u, v], [-u, slip - v], [0, slip - v]]), from: base, to: most - step },
      { ring: ring([[-u - .04, slip - v - .04], [0, slip - v - .04], [0, v + .04], [-u - .04, v + .04]]), from: most - step, to: most, crown: true }];
  }
  if (shape === 'pair') {
    // (a street's width between them, near enough: the light has to get in)
    const open = room(2.4, 2.3), along = open.map(p => p.x * way.x + p.y * way.y), wide = Math.max(...along) - Math.min(...along);
    const long = Math.min(13 + hash(3306) * 4, (wide - 5.8) / 2), deep = 16 + hash(3307) * 8, lead = hash(3308) < .5 ? -1 : 1, one = long < 10 ? null : plate(open, way, long, deep, lead, 130);
    const nx = way.y, ny = -way.x, across = one && plate(open, way, long, deep * (.8 + hash(3309) * .3), -lead, 120);
    if (!across) return null;
    const middle = averagePoint(one), other = averagePoint(across), half = r => [Math.hypot(r[1].x - r[0].x, r[1].y - r[0].y) / 2, Math.hypot(r[2].x - r[1].x, r[2].y - r[1].y) / 2];
    const [a, b] = [half(one), half(across)], dx = other.x - middle.x, dy = other.y - middle.y;
    if (Math.max(Math.abs(dx * way.x + dy * way.y) - a[0] - b[0], Math.abs(dx * nx + dy * ny) - a[1] - b[1]) < 5.4) return null;
    const most = Math.min(floors, slender(one));
    return [{ ring: one, from: base, to: most, crown: true }, { ring: across, from: base, to: base + Math.max(2, Math.round((most - base) * (.6 + hash(3310) * .24))), crown: true }];
  }
  return null;
}

// Colors of the middle of town, over the street fronts every district shares:
// a deco block is stone or brick, the rest glass and concrete, and the roofs
// are concrete, gravel and dark membrane, with copper or slate on the crowns
const STONES = ['#d9c8a6', '#cdb48c', '#c6b6a0', '#ddd2bb', '#b98a6c', '#a9705a', '#c9a07a'];
const FRAMES = ['#c9c4b4', '#b7b2a4', '#bfa98c', '#d6d1c4', '#a5aca6'];
const TOWERS = ['#7898a6', '#8fa9b0', '#a9b6b3', '#b7b2a4', '#93a39c', '#c9c4b4', '#8b8a85', '#bfa98c', '#d6d1c4'];
const DECKS = [['#b9b6a8', 4], ['#8f9593', 4], ['#6a7275', 3], ['#a59f90', 2]];
const COPPER = '#6f9a8b', SLATE = '#4d5963', LEAD = '#75838a', PLANTED = '#8aa06a', LOUVER = '#4e5a60', PANEL = '#7d9aa2', PANEL2 = '#8dabb1';
// What a tower or a slab ends in, by its shape and kind ([crown, weight, least breadth])
const CROWNS = {
  slab: [['penthouse', 26], ['wedge', 18, 12], ['vault', 12, 12], ['frame', 16], ['garden', 14]],
  pair: [['penthouse', 24], ['wedge', 20, 11], ['garden', 20], ['frame', 14]],
  offset: [['penthouse', 28], ['wedge', 24, 9], ['frame', 14], ['garden', 14]],
  shaft: [['frame', 34], ['penthouse', 26], ['stepcap', 22]],
  cut: [['frame', 26], ['stepcap', 24], ['penthouse', 34], ['cone', 16]],
  sheer: [['penthouse', 38], ['garden', 18], ['frame', 20], ['vault', 12, 12], ['wedge', 8, 12]],
  steps: [['penthouse', 36], ['garden', 24], ['frame', 24], ['stepcap', 16]],
  attic: [['plant', 76], ['garden', 24]],
};
const DECO_CROWNS = {
  steps: [['pyramid', 40], ['stepcap', 34], ['mansard', 16], ['penthouse', 10]],
  shaft: [['pyramid', 50], ['stepcap', 50]], cut: [['cone', 60], ['stepcap', 40]], sheer: [['mansard', 44], ['stepcap', 26], ['penthouse', 30]], attic: [['plant', 50], ['mansard', 50]],
};

// The plan of a building in the middle of town, over what planLot drew for
// it (see centreFloors): its stories, its base's, what stands on it, and its
// colors. Null for a lot that is not one of the city's, and for a low hall.
export function centrePlan({ lot, footprint, street, type, area }) {
  const own = centreSkyline().lots.get(lot.index);
  if (!own || type === 'warehouse' || type === 'pavilion') return null;
  if (own.plan?.footprint === footprint.length && own.plan.type === type) return own.plan.made;
  const { hash, e } = own, breadth = Math.sqrt(area), most = { shop: 2, townhouse: 4, brick: 7 }[type] ?? TALLEST;
  let floors = Math.max(2, Math.min(own.floors, most, Math.round(breadth * 1.25))), base = Math.min(own.base, floors), parts = [], shape = 'plain';
  const deco = type === 'deco', stone = deco || type === 'brick' || type === 'townhouse';
  if (floors - base >= 2 || own.tower) {
    const list = (SHAPES[FAMILY[type]] ?? SHAPES.other).filter(([, , least = 0]) => e >= least), way = frontage(footprint, street), at = { ring: footprint, street, way, base, floors, hash };
    // (a building a floor or two over its base only steps its top in; a shape
    // the lot has no room for gives way to a plainer one)
    const tries = floors - base < 3 ? hash(3403) < .45 ? ['attic'] : [] : [weighted(list, hash(3401)), weighted(list, hash(3402)), ...(deco ? ['steps', 'cut'] : ['offset', 'slab', 'cut', 'sheer', 'steps']), 'attic'];
    for (const wanted of tries) {
      const made = towerParts(wanted, at);
      if (!made) continue;
      parts = made; shape = wanted;
      break;
    }
    parts = parts.filter(part => part.to > part.from);
  }
  floors = Math.max(base, ...parts.map(part => part.to));
  const crowns = (deco && DECO_CROWNS[shape]) || CROWNS[shape];
  parts.forEach((part, k) => {
    if (!part.crown) return;
    const wide = breadthOf(part.ring);
    // (a mast stands on a roof that has something to carry it)
    part.crown = weighted(own.mast ? [['frame', deco ? 0 : 40], ['stepcap', 40], ['penthouse', deco ? 0 : 20]] : crowns.filter(([name, , least = 0]) => wide >= least && !(name === 'garden' && part.to > 17)), hash(3410 + k));
  });
  // (stone or brick for a deco block, and for some of the glass ones a
  // concrete frame in place of the blue every one of them had)
  const wall = stone ? STONES[Math.floor(hash(3420) * STONES.length)] : hash(3425) < .38 ? FRAMES[Math.floor(hash(3420) * FRAMES.length)] : null;
  own.plan = { footprint: footprint.length, type, made: {
    floors, setbackFloors: base, roofType: parts.length ? 'terrace' : 'flat', roof: weighted(DECKS, randomAt(own.block, 7613, CITY.seed) * .6 + hash(3421) * .4), ...(wall ? { wall } : {}),
    tower: { shape, parts, mast: Boolean(own.mast), top: parts.length ? null : plainTop(type, area, hash),
      wall: wall && (stone || hash(3426) < .7) ? wall : TOWERS[Math.floor(hash(3423) * TOWERS.length)], skin: stone ? 'stone' : type === 'apartment' ? 'flats' : weighted(type === 'atrium' ? [['fins', 55], ['ribbon', 20], ['curtain', 25]] : [['curtain', 40], ['ribbon', 45], ['fins', 15]], hash(3424)),
      hash },
  } };
  return own.plan.made;
}
function plainTop(type, area, hash) {
  const u = hash(3430);
  if (type === 'atrium' && area > 380 && u < .5) return 'lantern';
  if ((type === 'deco' || type === 'brick' || type === 'apartment') && u < .3) return 'tank';
  return area > 300 && hash(3431) < .16 ? 'garden' : 'plant';
}

// ---- Building it

// A flat roof's edge over a tower's walls: a cornice band, a parapet and the
// deck inside it, which it returns. (Far off only the band's edge and the deck.)
function rim(c, ring, top, { trim, wall, deck }) {
  const { bodies } = c, band = offsetPolygon(ring, .3), inner = offsetPolygon(ring, -.32);
  if (c.distant || inner.length !== ring.length || band.length !== ring.length) {
    const edge = band.length >= 3 ? band : ring;
    bodies.prism(edge, top - .3, top + .39, trim); bodies.polygon(edge, top + .18, deck);
    return inner.length >= 3 ? inner : ring;
  }
  const high = top + .78;
  bodies.prism(band, top - .3, top + .12, trim); ledge(bodies, band, ring, top + .12, trim);
  bodies.prism(ring, top, high, wall); ledge(bodies, ring, inner, high, wall);
  bodies.wall(inner, high, top + .18, wall, true); bodies.polygon(inner, top + .18, deck);
  return inner;
}
// The flat face between two rings of as many corners, facing up (or down)
function ledge(bodies, a, b, y, colour, up = true) {
  for (let i = 0; i < a.length; i++) {
    const j = (i + 1) % a.length;
    bodies.flat(a[i], a[j], b[j], y, colour, null, up); bodies.flat(a[i], b[j], b[i], y, colour, null, up);
  }
}
// A block on a roof: its walls and its top
const block = (bodies, ring, y0, y1, wall, roof) => { bodies.prism(ring, y0, y1, wall); bodies.polygon(ring, y1, roof); };
// How a ring lies: its middle, the way of its longest wall, and its size along
// and across it, with `at` a point and `box` a rectangle so far from its middle
function lie(ring) {
  let k = 0;
  for (let i = 1; i < ring.length; i++) if (edgeLength(ring, i) > edgeLength(ring, k)) k = i;
  const a = ring[k], b = ring[(k + 1) % ring.length], l = edgeLength(ring, k) || 1, tx = (b.x - a.x) / l, ty = (b.y - a.y) / l;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const p of ring) { const u = p.x * tx + p.y * ty, v = -p.x * ty + p.y * tx; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const u = (u0 + u1) / 2, v = (v0 + v1) / 2, at = (du, dv) => ({ x: (u + du) * tx - (v + dv) * ty, y: (u + du) * ty + (v + dv) * tx });
  return { ...at(0, 0), at, tx, ty, w: u1 - u0, d: v1 - v0, yaw: Math.atan2(ty, tx), box: (du, dv, w, d) => { const p = at(du, dv); return rectangle(p.x, p.y, w, d, tx, ty); } };
}
const bent = ring => ring.some((p, i) => { const n = ring.length, a = ring[(i + n - 1) % n], b = ring[(i + 1) % n]; return (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x) < -.05; });
// The middle of a ring, or a place well inside one bent round a corner
const heart = ring => { const at = lie(ring); return bent(ring) ? { ...at, ...interiorPoint(ring) } : at; };
// Louvers in the wall of a plant room, `w` by `h`: a dark opening, and close to its slats
function louvers(c, f, offset, y, w, h) {
  f.add(offset, y, .06, w, h, 0, LOUVER, 'inlay');
  if (!c.distant) for (let k = 0, n = Math.max(2, Math.round(h / .5)); k < n; k++) f.add(offset, y + (k + .5) * h / n - h / 2, .13, w, .16, 0, '#7b878b', 'inlay');
}
// Panes on the four sides of a lantern `r` across that glow after dark, and
// show as lights from as far as the windows do
function lamplit(c, x, y, h, r, tall, yaw) {
  for (let k = 0; k < 4; k++) {
    const a = yaw + k * Math.PI / 2, px = x + Math.sin(a) * (r + .08), py = y - Math.cos(a) * (r + .08);
    if (c.distant) c.item('distant-lit', LAMP, c.materials.lit, [px, h, -py], [r * .74, tall, 1], '#f0c987', a);
    else c.box(px, h, py, r * .74, tall, .16, '#f0c987', 'lit', a);
  }
}
// Something on a roof someone up there walks round or climbs onto. A machine
// sets down on it only where it is broad: a penthouse's deck, a flat crown.
function clutter(c, ring, top) {
  if (c.distant) return;
  const small = !broad(ring);
  for (const solid of footprintSolids(c, ring, top)) solid.clutter = small;
}
// Where the slopes of a hip or a spire over a ring come up to (see hipped), a
// point for each of its corners
function ridgeOver(ring) {
  const at = lie(ring), run = ring.length === 4 ? Math.max(0, at.w - at.d) / 2 : 0, ends = [at.at(-run, 0), at.at(run, 0)];
  return ring.map(p => Math.hypot(p.x - ends[0].x, p.y - ends[0].y) < Math.hypot(p.x - ends[1].x, p.y - ends[1].y) ? ends[0] : ends[1]);
}

// Bands of glass a floor high right round, in panes some 9 m long, with a
// mullion here and there: the plainest of the towers' walls
function ribbons(c, f, bottom, floors, random) {
  if (f.span < 3.2) return;
  const panes = Math.max(1, Math.round((f.span - 1) / 9)), each = (f.span - 1) / panes;
  for (let floor = 0; floor < floors; floor++) {
    const y = bottom + 1.85 + floor * FLOOR;
    for (let k = 0; k < panes; k++) {
      const offset = (k + .5 - panes / 2) * each, draw = random(), lit = draw < .1, w = each - (panes > 1 ? .24 : 0);
      f.add(offset, y, .13, w, 2.05, .08, lit ? '#e3c38d' : ['#5b7f8c', '#4f7280', '#69909b'][Math.min(2, Math.floor(draw * 3))], lit ? 'lit' : 'glass');
      if (!c.distant) for (let m = 1, n = Math.round(w / 3); m < n; m++) f.add(offset - w / 2 + m * w / n, y, .23, .14, 2.05, 0, '#a9b6b3', 'inlay');
    }
  }
}
// A tier's walls, windowed all round
function* tierWalls(c, b, ring, bottom, top, floors, skin, wall, random) {
  c.bodies.prism(ring, bottom, wallTop(c, top), wall);
  const type = { stone: 'deco', fins: 'atrium', flats: 'brick' }[skin] ?? 'office';
  for (let i = 0; i < ring.length; i++) {
    const f = edgeFacade(c, ring[i], ring[(i + 1) % ring.length]);
    if (skin === 'ribbon') ribbons(c, f, bottom, floors, random);
    else edgeWindows(c, { ...b, type }, f, bottom, floors, random);
    yield;
  }
}

// Everything over the walls of a building in the middle of town: the roof of
// its base (at `lowerTop`), its tower and their crowns
export function* centreTopSteps(c, b, { ring, lowerTop, primary, solids, random }) {
  const { tower } = b, place = ring => ring.map(p => ({ x: p.x - c.east, y: p.y - c.start })), level = floors => lowerTop + (floors - b.setbackFloors) * FLOOR;
  const trim = b.type === 'office' ? '#b8c6c4' : b.type === 'atrium' ? '#c9d2cf' : '#d9ccb2', parapet = b.type === 'deco' ? 1.2 : .65;
  // (what only carries the base on up has its walls)
  const plain = tower.shape === 'attic' || tower.shape === 'sheer', skin = plain && tower.skin === 'ribbon' ? 'curtain' : tower.skin;
  const parts = tower.parts.map(part => ({ ...part, ring: place(part.ring) })), sheer = parts.find(part => part.sheer), look = { c, trim, wall: tower.wall, deck: b.roof, hash: tower.hash };
  // (to within a hair of the lot line over a party wall: bases side by side
  // are often as high as each other, and their cornices of two colors)
  const { deck } = cornice(c.bodies, ring, lowerTop, trim, b.roof, b.wall, parapet, [], k => b.party?.[k] && b.side < .32 ? b.side - .005 : .32, b.lotLocal, c.distant);
  // The firm's name over the main front: the base's, or the tower's where that rises straight from the street
  const front = primary >= 0 && b.signs?.crown ? edgeFacade(c, ring[primary], ring[(primary + 1) % ring.length]) : null;
  const keep = front && !sheer ? crownSign(c, front, b.signs.crown, lowerTop + .18, lowerTop + .12 + parapet) : null;
  yield;
  if (!parts.length) { TOPS[tower.top](look, deck, lowerTop + .18, keep); return; }
  for (const solid of solids) solid.top = lowerTop;
  for (const part of parts) {
    const bottom = level(part.from) + .12, top = level(part.to), wall = plain ? b.wall : tower.wall;
    yield* tierWalls(c, b, part.ring, bottom, top, part.to - part.from, skin, wall, random);
    footprintSolids(c, part.ring, top);
    const inner = rim(c, part.ring, top, { trim, wall, deck: b.roof });
    if (part.crown) {
      const over = sheer && front && ['penthouse', 'garden'].includes(part.crown) ? facing(c, part.ring, front.normal) : null;
      const foot = TOPS[part.crown]({ ...look, wall, outer: part.ring }, inner, top + .18, over && crownSign(c, over, b.signs.crown, top + .18, top + .78));
      if (tower.mast && foot && part.to === b.floors) { const { x, y } = heart(inner); mast(c, x, y, foot, Math.min(G + MAST, foot + 13)); }
      yield;
    } else podium(look, inner, top + .18, null, parts.filter(other => other !== part && other.from === part.to).map(other => other.ring));
  }
  // (and what is left of the base's roof round it)
  podium(look, deck, lowerTop + .18, keep, parts.filter(part => part.from === b.setbackFloors).map(part => part.ring));
}
// The wall of a ring that looks the way `normal` does
function facing(c, ring, normal) {
  return ring.map((p, i) => edgeFacade(c, p, ring[(i + 1) % ring.length])).filter(f => f.normal.x * normal.x + f.normal.y * normal.y > .97).sort((p, q) => q.span - p.span)[0] ?? null;
}
// A podium's roof: planted round the tower, with a paved way between, or
// bare but for the vents and skylights of the floors below
function podium({ c, trim, hash }, deck, y, keep, towers) {
  const { bodies } = c, free = areaOf(deck) - towers.reduce((sum, ring) => sum + areaOf(ring), 0);
  if (free < 110) return;
  const clear = [...towers.map(ring => offsetPolygon(ring, 1.7)), ...(keep ? [offsetPolygon(keep, .4)] : [])].filter(ring => ring.length >= 3);
  if (free > 150 && hash(3422) < .36) {
    const beds = difference([offsetPolygon(deck, -1.1)], clear).filter(piece => piece.holes.length || calcPolygonArea(piece.outer) > 26);
    const trees = [];
    for (const { outer, holes } of beds) {
      bodies.polygon(outer, y + .34, PLANTED, null, true, holes); bodies.prism(outer, y, y + .34, '#cfc7b2');
      for (const hole of holes) bodies.wall(signedArea(hole) < 0 ? hole.slice().reverse() : hole, y + .34, y, '#cfc7b2', true);
      const bounds = polygonBounds(outer), least = Math.min(10, Math.round(calcPolygonArea(outer) / 30));
      for (let k = 0; k < 26 && trees.length < least; k++) {
        const p = { x: bounds.minX + hash(3700 + k) * (bounds.maxX - bounds.minX), y: bounds.minY + hash(3730 + k) * (bounds.maxY - bounds.minY) }, r = .95 + hash(3760 + k) * .5;
        if (!insidePolygon(p, outer) || holes.some(hole => insidePolygon(p, hole)) || distanceToPolyline(p, [...outer, outer[0]]) < r * .8 || trees.some(t => Math.hypot(t.x - p.x, t.y - p.y) < 3.2)) continue;
        roofTree(c, p, y + .34, r, hash(3790 + k)); trees.push(p);
      }
    }
    return;
  }
  // (along the deck, wherever the tower leaves room)
  const at = lie(deck), room = offsetPolygon(deck, -1.6), taken = clear.slice(), most = Math.min(8, Math.round(free / 75));
  if (room.length < 3) return;
  for (let k = 0, n = 0; k < 12 && n < most; k++) {
    // (round a grid of twelve places, its corners first)
    const u = [-.4, .4, .4, -.4, -.14, .14, .14, -.14, -.4, .4, -.14, .14][k], v = [-.36, .36, -.36, .36, -.36, .36, -.36, .36, 0, 0, 0, 0][k];
    const kind = Math.floor(hash(3710 + k) * 3), [w, d, h] = [[4.6, 2.2, .5], [3.2, 2.4, 1.8], [2.4, 2.4, 1.2]][kind], unit = at.box(u * at.w, v * at.d, w, d);
    if (!unit.every(p => insidePolygon(p, room)) || taken.some(ring => unit.some(p => insidePolygon(p, ring)) || ring.some(p => insidePolygon(p, unit)))) continue;
    if (kind) block(bodies, unit, y, y + h, '#919b9b', '#58656d'); else block(bodies, unit, y, y + h, trim, PANEL);
    clutter(c, unit, y + h); taken.push(offsetPolygon(unit, 1)); n++;
  }
}
// A small tree in a roof's beds: a trunk and a faceted crown
const GREENS = ['#5f8a4c', '#6f9a55', '#4f7a49'];
function roofTree(c, p, y, r, u) {
  const paint = GREENS[Math.floor(u * 3)];
  if (c.distant) { turned(c.bodies, p.x, p.y, [[0, y + .5], [r, y + .8 + r * .75], [0, y + .8 + r * 1.75]], 4, paint, u * 3); return; }
  bar(c.bodies, [p.x, p.y, y], [p.x, p.y, y + 1], .28, '#6b5647');
  turned(c.bodies, p.x, p.y, [[0, y + .62], [r * .86, y + .8 + r * .3], [r, y + .8 + r * .75], [r * .66, y + .8 + r * 1.4], [0, y + .8 + r * 1.75]], 6, paint, u * 3);
}
// A mast on the highest roofs, a red lamp at its tip and one halfway that
// glow after dark and show from as far as the city does
function mast(c, x, y, foot, tip) {
  const mid = foot + (tip - foot) * .55;
  turned(c.bodies, x, y, [[1.1, foot], [1.1, foot + 1, '#8a9496'], [.5, foot + 1], [.36, mid, '#d9d6cc'], [.5, mid], [.5, mid + .5, '#8a9496'], [.3, mid + .5], [.16, tip, '#b8473c']], 6, '#d9d6cc');
  for (const [h, size] of [[tip + .2, .55], [mid + .25, .95]]) {
    if (!c.distant) c.box(x, h, y, size, size, size, '#ff5a3c', 'lit');
    else for (const yaw of [0, Math.PI]) c.item('distant-lit', LAMP, c.materials.lit, [x, h, -y], [size, size, 1], '#ff5a3c', yaw);
  }
  clutter(c, rectangle(x, y, 1, 1), tip);
}

// ---- What stands on the roofs, each at every distance: only the small
// pieces are left out far off. `deck` is the roof inside its parapet, `y` its
// surface, and `keep` a strip of it that is taken.

const TOPS = {
  penthouse({ c, wall, trim, deck: roof, hash }, deck, y) {
    const { bodies } = c, wide = breadthOf(deck), room = offsetPolygon(deck, -Math.max(1.3, Math.min(3, wide * .17))), high = y + 3.7 + hash(3501) * .9;
    if (areaOf(room) < 24) { TOPS.plant(...arguments); return; }
    const dark = hash(3502) < .5, side = dark ? '#6d7a80' : wall;
    bodies.prism(room, y, high, side);
    for (let i = 0; i < room.length; i++) {
      const f = edgeFacade(c, room[i], room[(i + 1) % room.length]);
      if (f.span > 3.5) louvers(c, f, 0, (y + high) / 2, f.span - 1.6, 1.9);
    }
    const lid = offsetPolygon(room, .28);
    bodies.prism(lid, high - .06, high + .4, trim); bodies.polygon(lid, high + .4, roof); bodies.polygon(lid, high - .06, trim, null, false, [room]);
    clutter(c, room, high + .4);
    // The lift house on that, to one side, and its fans
    const at = lie(room), side2 = hash(3503) < .5 ? -1 : 1, w = Math.max(3, at.w * .32), d = Math.max(2.8, at.d * .5), house = at.box(side2 * at.w * .22, 0, w, d);
    if (house.every(p => insidePolygon(p, room))) { block(bodies, house, high + .4, high + 2.9, side, roof); clutter(c, house, high + 2.9); }
    if (!c.distant) for (const along of [-.16, -.34]) fan(c, at.at(side2 * at.w * along, (hash(3504) - .5) * at.d * .3), high + .4, at.yaw, 1.7);
    return high + .4;
  },
  // A tall screen round the roof, open to the sky over a ring beam: the
  // tower's own frame carried on up
  frame({ c, trim, outer, hash }, deck, y) {
    const { bodies } = c, ring = outer ?? deck, inner = offsetPolygon(ring, -.95), top = y + 5 + hash(3501) * 1.4, beam = top - 1.5;
    // (round a big lot of many corners it would be a fence)
    if (inner.length !== ring.length || bent(ring) || areaOf(ring) > 760) return TOPS.penthouse(...arguments);
    bodies.prism(ring, beam, top, trim); bodies.wall(inner, top, beam, trim, true);
    ledge(bodies, ring, inner, top, trim); ledge(bodies, ring, inner, beam, trim, false);
    // (its posts: one at each corner and along each side every seven meters or so)
    for (let i = 0; i < ring.length; i++) {
      const f = edgeFacade(c, ring[i], ring[(i + 1) % ring.length]), n = Math.max(1, Math.round(f.span / 7));
      for (let k = 0; k < n; k++) { const p = f.position(-f.span / 2 + (k ? k * f.span / n : .52), 0, -.475); bodies.prism(rectangle(p[0], -p[2], .95, .85, f.normal.y, -f.normal.x), y + .5, beam, trim); }
    }
    const room = offsetPolygon(deck, -Math.max(2.2, breadthOf(deck) * .2));
    if (areaOf(room) <= 14) return y;
    block(bodies, room, y, y + 3.1, '#6d7a80', '#8f9593'); clutter(c, room, y + 3.1);
    return y + 3.1;
  },
  // A roof of glass sloping up from the street side, its high back wall louvered
  wedge({ c, wall, trim, hash }, deck, y) {
    const { bodies } = c, ring = offsetPolygon(deck, -.7);
    if (ring.length !== 4) { TOPS.penthouse(...arguments); return; }
    const at = lie(ring), turn = hash(3502) < .5 ? 1 : -1, rise = Math.max(4.6, Math.min(9.5, at.d * .56)), foot = y + .9;
    const corner = (u, v) => at.at(u * at.w / 2, v * at.d / 2 * turn), a = corner(-1, -1), b = corner(1, -1), d = corner(1, 1), e = corner(-1, 1);
    bodies.prism(at.box(0, 0, at.w, at.d), y, foot, trim);
    const strips = Math.max(3, Math.round(at.w / 4.5)), along = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    for (let k = 0; k < strips; k++) {
      const p = along(a, b, k / strips), q = along(a, b, (k + 1) / strips), r = along(e, d, (k + 1) / strips), s = along(e, d, k / strips), paint = k % 2 ? PANEL : PANEL2;
      bodies.slope(p, foot, q, foot, r, foot + rise, paint); bodies.slope(p, foot, r, foot + rise, s, foot + rise, paint);
    }
    // (its back and two ends, wound to look outward)
    const back = turn > 0 ? [d, e] : [e, d], face = (points, colour) => bodies.face(...points.flatMap(([p, h]) => [p.x, h, -p.y]), colour);
    face([[back[0], foot], [back[1], foot], [back[1], foot + rise]], wall); face([[back[0], foot], [back[1], foot + rise], [back[0], foot + rise]], wall);
    for (const [low, high] of [[a, e], [b, d]]) { const out = (low === a ? -1 : 1) * turn; face(out > 0 ? [[low, foot], [high, foot], [high, foot + rise]] : [[high, foot], [low, foot], [high, foot + rise]], wall); }
    const f = edgeFacade(c, back[0], back[1]);
    louvers(c, f, 0, foot + rise * .55, f.span - 2.4, rise * .5);
    tieredSolids(c, [[[a, b, d, e], foot], [[e, d, d, e], foot + rise]]);
  },
  // A barrel of glass or copper along the roof
  vault({ c, trim, hash }, deck, y) {
    const { bodies } = c, ring = offsetPolygon(deck, -.8);
    if (ring.length !== 4) { TOPS.penthouse(...arguments); return; }
    const at = lie(ring), copper = hash(3502) < .5, rise = Math.min(7, at.d * .44), foot = y + 1.1, n = 7;
    block(bodies, at.box(0, 0, at.w, at.d), y, foot, trim, trim);
    const rib = k => { const t = k / n * Math.PI; return { v: -Math.cos(t) * (at.d / 2 - .35), h: foot + Math.sin(t) * rise }; };
    const bays = Math.max(2, Math.round(at.w / 7)), long = at.w - .8;
    for (let k = 0; k < n; k++) {
      const p = rib(k), q = rib(k + 1);
      for (let j = 0; j < bays; j++) {
        const u0 = (j / bays - .5) * long, u1 = ((j + 1) / bays - .5) * long, paint = copper ? (j % 2 ? COPPER : '#7ba595') : j % 2 ? PANEL : PANEL2;
        const a = at.at(u0, p.v), b = at.at(u1, p.v), d = at.at(u1, q.v), e = at.at(u0, q.v);
        bodies.slope(a, p.h, b, p.h, d, q.h, paint); bodies.slope(a, p.h, d, q.h, e, q.h, paint);
      }
      for (const end of [-1, 1]) {
        const m = at.at(end * long / 2, 0), a = at.at(end * long / 2, p.v), b = at.at(end * long / 2, q.v), points = end < 0 ? [[m, foot], [a, p.h], [b, q.h]] : [[m, foot], [b, q.h], [a, p.h]];
        bodies.face(...points.flatMap(([r, h]) => [r.x, h, -r.y]), PANEL);
      }
    }
    clutter(c, at.box(0, 0, at.w, at.d), foot);
    tieredSolids(c, [0, 1, 2, 3].map(k => [at.box(0, 0, long, -2 * rib(k).v), rib(k).h]));
  },
  // A steep pyramid or hip of copper or slate on a drum with louvered openings
  pyramid({ c, wall, trim, hash }, deck, y) {
    const { bodies } = c, drum = offsetPolygon(deck, -Math.max(.9, breadthOf(deck) * .1)), eave = offsetPolygon(drum, .5), tile = hash(3502) < .62 ? COPPER : SLATE;
    if (drum.length < 3 || eave.length !== drum.length || areaOf(drum) < 20 || bent(drum) || (drum.length !== 4 && lie(drum).w > breadthOf(drum) * 1.5)) { TOPS.mansard(...arguments); return; }
    const top = y + 3.4, wide = breadthOf(eave), rise = wide * (.5 + hash(3503) * .22), at = lie(eave);
    bodies.prism(drum, y, top, wall);
    for (let i = 0; i < drum.length; i++) {
      const f = edgeFacade(c, drum[i], drum[(i + 1) % drum.length]), n = Math.max(1, Math.floor(f.span / 3.4));
      if (f.span > 2.4) for (let k = 0; k < n; k++) louvers(c, f, (k + .5 - n / 2) * f.span / n, y + 1.75, 1.35, 2);
    }
    bodies.prism(eave, top - .05, top + .4, trim); ledge(bodies, eave, drum, top - .05, trim, false);
    const tip = [];
    if (eave.length === 4) {
      hipped(bodies, eave, top + .4, rise, tile);
      const run = (at.w - at.d) / 2;
      if (run > 1.2) tip.push(at.at(-run, 0), at.at(run, 0)); else tip.push(at);
    } else { spire(bodies, eave, top + .4, at, top + .4 + rise, tile); tip.push(at); }
    for (const p of tip) turned(bodies, p.x, p.y, [[.75, top + rise - .7], [.75, top + rise + .9, trim], [0, top + rise + 3.4, tile]], c.distant ? 4 : 6, trim);
    corners(c, deck, y, wall, tile);
    clutter(c, drum, top + .4); tieredSolids(c, [[eave, top + .4], [ridgeOver(eave), top + .4 + rise]], top - .05);
  },
  // A cut-cornered tower's: a faceted cone over a drum
  cone(look, deck, y) { TOPS.pyramid(look, deck, y); },
  // Two or three steps in, fins up the middle of each side, a lantern on top
  stepcap({ c, wall, trim, hash }, deck, y) {
    // (over a broad roof its steps would end in a bare one)
    if (areaOf(deck) > 480) return TOPS.mansard(...arguments);
    const { bodies } = c, tile = hash(3502) < .6 ? COPPER : LEAD;
    let ring = deck, at = y;
    for (const [k, rise] of [3.2, 2.7, 2.3].entries()) {
      const next = offsetPolygon(ring, k ? -1.7 : -1.2);
      if (next.length < 3 || breadthOf(next) < 4.2) break;
      block(bodies, next, at, at + rise, wall, trim);
      clutter(c, next, at + rise);
      for (let i = 0; i < next.length; i++) {
        const f = edgeFacade(c, next[i], next[(i + 1) % next.length]);
        if (f.span < 3) continue;
        const n = Math.max(1, Math.round(f.span / 4.4));
        for (let j = 0; j < n; j++) louvers(c, f, (j + .5 - n / 2) * f.span / n, at + rise * .5, 1.5, rise - 1);
        if (!c.distant) f.add(0, at + rise - .1, .1, f.span + .3, .3, .3, trim);
      }
      ring = next; at += rise;
    }
    const m = heart(ring), r = Math.max(1.4, Math.min(3.2, breadthOf(ring) * .3));
    turned(bodies, m.x, m.y, c.distant ? [[r, at], [r, at + 2.9, wall], [r * .72, at + 4.3, tile], [0, at + 7.6, tile]]
      : [[r, at], [r, at + 2.6, wall], [r + .35, at + 2.6, trim], [r + .35, at + 3, trim], [r * .72, at + 4.3, tile], [.3, at + 5.4, tile], [0, at + 7.6, trim]], c.distant ? 6 : 8, wall, m.yaw + Math.PI / 8);
    lamplit(c, m.x, m.y, at + 1.4, r * .924, 1.8, m.yaw);
    tieredSolids(c, [[r + .35, at + 3], [r * .72, at + 4.3], [.3, at + 5.4]].map(([q, h]) => [circle(m.x, m.y, q, 8, m.yaw + Math.PI / 8), h]));
    corners(c, deck, y, wall, trim);
    return at + 4.8;
  },
  // A steep slate or copper roof with dormers, a flat deck on top
  mansard({ c, wall, trim, outer, deck: roof, hash }, deck, y) {
    const { bodies } = c, foot = offsetPolygon(outer ?? deck, -.1), head = offsetPolygon(foot, -1.7), tile = hash(3502) < .7 ? SLATE : COPPER, rise = 4.4, top = y + .5 + rise;
    if (head.length !== foot.length || areaOf(head) < 30) return TOPS.penthouse(...arguments);
    loft(bodies, foot, y + .5, head, top, tile);
    const lip = offsetPolygon(head, .18);
    bodies.prism(lip, top - .1, top + .35, trim); bodies.polygon(lip, top + .35, roof);
    for (let i = 0; i < foot.length; i++) {
      const f = edgeFacade(c, foot[i], foot[(i + 1) % foot.length]), n = Math.floor((f.span - 2.4) / 5);
      for (let k = 0; k < n; k++) {
        const o = (k + .5 - n / 2) * (f.span - 2.4) / n, face = [f.position(o - .8, 0, -.25), f.position(o + .8, 0, -.25), f.position(o + .8, 0, -1.6), f.position(o - .8, 0, -1.6)].map(p => ({ x: p[0], y: -p[2] }));
        // (its back is inside the roof)
        bodies.wall([face[2], face[1], face[0], face[3]], y + 3, y + 1, trim); gabled(bodies, [face[1], face[2], face[3], face[0]], y + 3, .8, tile, trim);
        f.add(o, y + 2, -.18, 1, 1.5, 0, '#3f545c', 'inlay');
      }
    }
    tieredSolids(c, [[foot, y + .5], [head, top]]); clutter(c, lip, top + .35);
    TOPS.plant({ c, wall, trim, deck: roof, hash }, offsetPolygon(lip, -.5), top + .35);
    return top + .35;
  },
  // A planted roof: lawn inside a paved rim, trees, and a glazed pavilion
  garden({ c, trim, hash }, deck, y, keep) {
    const { bodies } = c, lawn = offsetPolygon(deck, -1.5);
    if (areaOf(lawn) < 60) { TOPS.plant(...arguments); return; }
    bodies.polygon(lawn, y + .3, PLANTED); bodies.prism(lawn, y, y + .3, '#cfc7b2');
    const at = lie(lawn), side = hash(3503) < .5 ? -1 : 1, taken = keep ? [keep] : [];
    const w = Math.min(9.5, Math.max(4.4, at.w * .3)), d = Math.min(6.5, Math.max(3.4, at.d * .42)), house = at.box(side * at.w * .26, 0, w, d);
    if (house.every(p => insidePolygon(p, lawn)) && !house.some(p => taken.some(t => insidePolygon(p, t)))) {
      // (a garden room: glass between white posts under a hipped roof. Under a
      // flat lid it was a box on a lawn)
      bodies.prism(house, y, y + 2.9, PANEL); taken.push(offsetPolygon(house, 1.6));
      const lid = offsetPolygon(house, .55), rise = Math.min(2, d * .32);
      bodies.prism(lid, y + 2.75, y + 3.05, trim); if (!c.distant) bodies.polygon(lid, y + 2.75, trim, null, false, [house]);
      hipped(bodies, lid, y + 3.05, rise, hash(3506) < .5 ? COPPER : SLATE);
      if (!c.distant) for (let i = 0; i < 4; i++) {
        const f = edgeFacade(c, house[i], house[(i + 1) % 4]), n = Math.max(2, Math.round(f.span / 1.7));
        for (let k = 0; k <= n; k++) f.add((k / n - .5) * (f.span - .2), y + 1.5, .04, .2, 2.6, 0, '#e4e6dc', 'inlay');
        f.add(0, y + .5, .03, f.span, .5, 0, '#e4e6dc', 'inlay');
      }
      clutter(c, house, y + 3.05); tieredSolids(c, [[lid, y + 3.05], [ridgeOver(lid), y + 3.05 + rise]], y + 2.75);
    }
    const count = Math.max(3, Math.min(9, Math.round(areaOf(lawn) / 48)));
    for (let k = 0, placed = 0; k < count * 3 && placed < count; k++) {
      const p = at.at((hash(3510 + k) - .5) * at.w * .86, (hash(3540 + k) - .5) * at.d * .84), r = 1 + hash(3570 + k) * .6;
      if (!insidePolygon(p, lawn) || taken.some(t => insidePolygon(p, t))) continue;
      taken.push(circle(p.x, p.y, r * 1.7, 6)); placed++;
      roofTree(c, p, y + .3, r, hash(3600 + k));
    }
  },
  // A glazed ridge down the middle of the roof, over the atrium under it
  lantern({ c, trim, hash }, deck, y, keep) {
    const at = lie(deck), { bodies } = c, wide = Math.min(6, at.d * .3), long = Math.min(24, at.w * .56), room = at.box(0, 0, long, wide);
    if (wide < 3 || !room.every(p => insidePolygon(p, deck)) || (keep && room.some(p => insidePolygon(p, keep)))) { TOPS.plant(...arguments); return; }
    bodies.prism(room, y, y + 1.1, trim);
    const eave = offsetPolygon(room, .2), bays = Math.max(2, Math.round(long / 4)), rise = wide * .5;
    bodies.prism(eave, y + 1.1, y + 1.35, trim);
    for (let k = 0; k < bays; k++) {
      const a = (k / bays - .5) * (long + .4), b = ((k + 1) / bays - .5) * (long + .4), paint = k % 2 ? PANEL : PANEL2;
      for (const s of [-1, 1]) { const p = at.at(a, s * (wide / 2 + .2)), q = at.at(b, s * (wide / 2 + .2)), r = at.at(b, 0), t = at.at(a, 0); bodies.slope(p, y + 1.35, q, y + 1.35, r, y + 1.35 + rise, paint); bodies.slope(p, y + 1.35, r, y + 1.35 + rise, t, y + 1.35 + rise, paint); }
    }
    for (const s of [-1, 1]) {
      const m = at.at(s * (long / 2 + .2), 0), p = at.at(s * (long / 2 + .2), -wide / 2 - .2), q = at.at(s * (long / 2 + .2), wide / 2 + .2), [i, j] = s > 0 ? [p, q] : [q, p];
      bodies.face(i.x, y + 1.35, -i.y, j.x, y + 1.35, -j.y, m.x, y + 1.35 + rise, -m.y, PANEL);
    }
    tieredSolids(c, [[at.box(0, 0, long + .4, wide + .4), y + 1.35], [[-1, 1, 1, -1].map(s => at.at(s * (long / 2 + .2), 0)), y + 1.35 + rise]]);
    if (!c.distant) for (const s of [-1, 1]) { const p = at.at(s * (long / 2 + 3.4), (hash(3504) - .5) * at.d * .4); if (insidePolygon(p, offsetPolygon(deck, -1.4))) fan(c, p, y, at.yaw, 1.9); }
  },
  // A water tank on legs, as the older blocks have, beside the stair head
  tank({ c, wall, trim, hash }, deck, y, keep) {
    const { bodies } = c, at = lie(deck), room = offsetPolygon(deck, -2.6), side = hash(3503) < .5 ? -1 : 1, p = at.at(side * at.w * .2, (hash(3504) - .5) * at.d * .3), r = 1.9;
    if (room.length < 3 || !insidePolygon(p, room) || (keep && insidePolygon(p, keep))) { TOPS.plant(...arguments); return; }
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const q = { x: p.x + (at.tx * s - at.ty * t) * 1.15, y: p.y + (at.ty * s + at.tx * t) * 1.15 }; bar(bodies, [q.x, q.y, y], [q.x, q.y, y + 2.5], .3, '#5a5148'); }
    turned(bodies, p.x, p.y, [[0, y + 2.4], [r, y + 2.4, '#6b5a4a'], [r, y + 5.6, '#8b6f55'], [r + .25, y + 5.6, '#5f564c'], [0, y + 7.3, '#5f564c']], 8, '#8b6f55');
    tieredSolids(c, [[circle(p.x, p.y, r, 8), y + 5.8], [Array(8).fill(p), y + 7.3]]);
    stair({ c, wall, trim }, room, at, y, -side, keep);
  },
  // A stair head and the plant beside it
  plant({ c, wall, trim, hash }, deck, y, keep) {
    // (a small mansard can have no deck left at all)
    const room = deck.length >= 3 ? offsetPolygon(deck, -1.7) : [], side = hash(3503) < .5 ? -1 : 1;
    if (room.length < 3) return;
    const at = lie(deck);
    stair({ c, wall, trim }, room, at, y, side, keep);
    const free = ring => ring.every(p => insidePolygon(p, room) && !(keep && insidePolygon(p, keep)));
    if (areaOf(room) > 70) {
      const unit = at.box(-side * at.w * .16, (hash(3505) - .5) * at.d * .3, 3.6, 2.6);
      if (free(unit)) { block(c.bodies, unit, y, y + 1.9, '#919b9b', '#58656d'); clutter(c, unit, y + 1.9); }
    }
    // (over a broad floor, a row of rooflights along each side of it)
    if (areaOf(room) > 330) {
      const n = Math.min(5, Math.floor(at.w / 6.5));
      for (const v of areaOf(room) > 560 ? [-.32, .32] : [hash(3507) < .5 ? -.32 : .32]) for (let k = 0; k < n; k++) {
        const light = at.box((k + .5 - n / 2) * at.w * .84 / n, v * at.d, 3.4, 1.9);
        if (!free(light)) continue;
        block(c.bodies, light, y, y + .55, trim, c.distant ? PANEL : trim);
        if (!c.distant) c.bodies.polygon(offsetPolygon(light, -.22), y + .63, k % 2 ? PANEL : PANEL2);
      }
    }
    if (!c.distant) for (let k = 0, n = areaOf(room) > 260 ? 3 : 2; k < n; k++) {
      const p = at.at(-side * at.w * (.32 - k * .3), (hash(3506 + k) - .5) * at.d * .66);
      if (insidePolygon(p, room) && !(keep && insidePolygon(p, keep)) && Math.hypot(p.x - at.x, p.y - at.y) > 3.4) fan(c, p, y, at.yaw, 1.5 + hash(3509 + k) * .7);
    }
  },
};
// A stair head or lift overrun with a door to the roof
function stair({ c, wall, trim }, room, at, y, side, keep) {
  const w = Math.min(4.8, at.w * .3), d = Math.min(3.6, at.d * .34), house = at.box(side * at.w * .24, 0, w, d);
  if (w < 2 || d < 1.8 || !house.every(p => insidePolygon(p, room) && !(keep && insidePolygon(p, keep)))) return;
  const { bodies } = c, lid = offsetPolygon(house, .18);
  bodies.prism(house, y, y + 2.9, wall); bodies.prism(lid, y + 2.8, y + 3.05, trim); bodies.polygon(lid, y + 3.05, '#8f9593');
  clutter(c, house, y + 3.05);
  if (!c.distant) edgeFacade(c, house[0], house[1]).add(w * .2, y + 1.05, .04, 1.05, 2.1, 0, '#4a5456', 'inlay');
}
// A plant unit with two fans in its top (close to only)
function fan(c, p, y, yaw, size) {
  const { bodies } = c, tx = Math.cos(yaw), ty = Math.sin(yaw), body = rectangle(p.x, p.y, size * 1.2, size, tx, ty);
  block(bodies, body, y, y + size * .7, '#919b9b', '#58656d');
  for (const side of [-1, 1]) { const ring = circle(p.x + tx * side * size * .3, p.y + ty * side * size * .3, size * .25, 8); bodies.prism(ring, y + size * .7, y + size * .7 + .14, '#7d898b'); bodies.polygon(ring, y + size * .7 + .14, '#2b3336'); }
  clutter(c, body, y + size * .7);
}
// Little obelisks on the corners of a crowned tower's parapet
function corners(c, deck, y, wall, tile) {
  if (deck.length > 8) return;
  const inner = offsetPolygon(deck, -.55);
  if (inner.length !== deck.length) return;
  for (const p of inner) {
    if (c.distant) spire(c.bodies, circle(p.x, p.y, .8, 4, Math.PI / 4), y, p, y + 4, wall);
    else turned(c.bodies, p.x, p.y, [[.75, y], [.75, y + 2.1, wall], [0, y + 4, tile]], 4, wall, Math.PI / 4);
  }
}
