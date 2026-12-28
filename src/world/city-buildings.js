import * as THREE from 'three';
import { seededRandom, randomAt } from './route.js';
import { PAVEMENT_LEVEL as G } from './city-route.js';
import { CITY, cityStyleDistrict } from './city.js';
import { buildingSignage, shopSigns, upstairsSign, lobbySign, worksSign, COMMERCIAL } from './city-building-signs.js';
import { SIGNS_BY_USE } from './city-signs.js';
import { grassArea } from './city-grass.js';
import { placeForLot, placeForBlock } from '../city-exploration.js';
import { buildLandmarkSteps } from './city-landmarks.js';
import { pick, integer, edgeLength, cornerAngle, insidePoint, creamTrim, ccw, edgeFacade, bayLayout, windowBays, shownBays, edgeWindows, shopAwning, exitDistance, wallTop } from './city-building-parts.js';
import { lotFloors, lotRelief, settle } from './city-relief.js';
import { drawTop, planTop, oddOutline, buildTopSteps } from './city-rooftops.js';
import { inCentre, centrePlan } from './city-towers.js';
import { footprintSolids } from './colliders.js';
import { averagePoint, insidePolygon, polygonBounds, offsetPolygon, offsetPolygonMapped, calcPolygonArea, signedArea, distanceToPolyline, dedupePolygon, isSimple, fitRectangle } from '../mapgen/polygon-util.js';
import { union, intersection } from '../mapgen/booleans.js';
import { simplify } from '../mapgen/simplify.js';
import { itemFrame } from './city-layout-render.js';
import { lotWithoutDrive } from './city-yards.js';
import { buildHedge } from './city-detail-assets.js';
import { EMPTY, HALL_COOL, HALL_DARK, SHUT, nightLit } from './city-glass.js';

// Buildings follow their lots. A lot is one plot of a block's frontage strip
// (see mapgen/lots.js) and knows which of its edges face the street, which
// its neighbors and which the yard behind. The building is the lot stepped
// in edge by edge: a small step from the pavement in front, a party wall or a
// garden gap at the sides by district, and a yard behind so the building is
// only as deep as its kind of building is. Facades bend with the streets and
// corner buildings wrap their corners.
const ACCENTS = ['#386f73', '#a9503e', '#cc9a48', '#456282', '#687b59'];
const LAWN = '#7f9a5e';
const BASE_STONE = new THREE.Color('#6f6c64');
// Each district's building kinds (for narrow and for wide frontages), walls,
// share of shopfronts, and the stories its street walls rise to
const STYLES = {
  'Old town': { narrow: ['townhouse', 'townhouse', 'brick', 'shop'], wide: ['brick', 'deco', 'apartment'], walls: ['#c88368', '#d4bb91', '#a65e52', '#ead2b0', '#7b9d95'], shops: .75, floors: [3, 5] },
  'Garden quarter': { narrow: ['townhouse', 'pavilion', 'townhouse'], wide: ['apartment', 'townhouse', 'pavilion'], walls: ['#cbd6b5', '#86b1a1', '#e6d1ad', '#d5a998', '#9daec1'], shops: .12, floors: [1, 3] },
  Midtown: { narrow: ['deco', 'office', 'apartment'], wide: ['office', 'atrium', 'deco', 'office'], walls: ['#8eafb9', '#accad0', '#ded0b4', '#7897a7', '#b4aaa3'], shops: .7, floors: [5, 10] },
  Downtown: { narrow: ['office', 'deco', 'office'], wide: ['office', 'atrium', 'office', 'deco'], walls: ['#7f9fb0', '#9fbccb', '#d3cab6', '#6c8799', '#a9b3ba', '#c2ccd0'], shops: .8, floors: [8, 13] },
  'Warehouse district': { narrow: ['loft', 'brick', 'loft'], wide: ['warehouse', 'loft', 'warehouse', 'pavilion'], walls: ['#b7795b', '#cfac84', '#87a19a', '#a67b69', '#c8b58c'], shops: .3, floors: [1, 4] },
  'Market district': { narrow: ['shop', 'townhouse', 'brick'], wide: ['apartment', 'shop', 'brick', 'pavilion'], walls: ['#d08a70', '#dec29a', '#74a39a', '#d6ab7d', '#859aaf'], shops: .85, floors: [2, 4] },
  'Civic quarter': { narrow: ['brick', 'deco', 'townhouse'], wide: ['deco', 'brick', 'apartment', 'deco', 'atrium'], walls: ['#dbcfb8', '#a1b8bc', '#c99a83', '#ddc19e', '#afc8b4'], shops: .4, floors: [3, 6] },
};
// How a building stands on its lot: its step back from the pavement, the gap
// to each neighbor (a hair for a party wall), how deep the building itself
// is, the least yard behind it, and whether its plot is a garden.
const INSETS = {
  'Old town': { front: .45, side: .08, depth: [11, 15], rear: 1.5, lawn: false },
  'Market district': { front: .6, side: .08, depth: [12, 16], rear: 1.5, lawn: false },
  Midtown: { front: 1.2, side: .1, depth: [20, 30], rear: 1.2, lawn: false },
  Downtown: { front: 1.6, side: .1, depth: [24, 34], rear: 1.2, lawn: false },
  'Warehouse district': { front: 1.6, side: .9, depth: [18, 28], rear: 2, lawn: false },
  'Garden quarter': { front: 4.5, side: 2.4, depth: [9, 13], rear: 3, lawn: true },
  'Civic quarter': { front: 2.4, side: 1.1, depth: [13, 19], rear: 2.5, lawn: true },
};
// How far a district's buildings stand back from the pavement
export const frontSetback = district => (INSETS[district] ?? INSETS.Midtown).front;
// The biggest tree (its scale) whose crown only brushes a wall `room` meters
// from its trunk (see city-assets.js: the widest cluster on the widest tree)
export const treeRoom = room => (room + .9) / .52;
const local = (polygon, c) => polygon.map(p => ({ x: p.x - c.east, y: p.y - c.start }));
// Which edges of a lot face the street, when the lot does not say: those on
// its block's inner edge, or failing that its longest edge
function streetEdges(polygon, block) {
  const n = polygon.length, inner = CITY.blocks[block]?.inner ?? [], boundary = inner.length >= 3 ? [...inner, inner[0]] : null;
  const kinds = polygon.map((a, i) => {
    const b = polygon[(i + 1) % n];
    return boundary && distanceToPolyline({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, boundary) < .6 ? 'street' : 'side';
  });
  if (!kinds.includes('street')) {
    let best = 0;
    for (let i = 1; i < n; i++) if (edgeLength(polygon, i) > edgeLength(polygon, best)) best = i;
    kinds[best] = 'street';
  }
  return kinds;
}
const SHARP = 70 * Math.PI / 180;

// How a building sits on an awkward lot. Real buildings are wings a room or
// two deep along their streets, whatever the lot's shape: so the building
// is the lot, stepped in, cut to a strip `depth` deep behind each street
// wall, and the odd shape left over behind it is yard. A fan-shaped lot keeps
// its front and loses its tail; a corner lot becomes an L of two wings. Any
// corner still sharper than SHARP gets a blunt corner facade, a flatiron's
// nose, rather than a knife edge. Returns the footprint and its wall kinds
// (street, side or rear), or null to keep the one given.
function massBuilding(footprint, wallKinds, depth) {
  const n = footprint.length, streets = wallKinds.map((kind, i) => kind === 'street' ? i : -1).filter(i => i >= 0);
  if (!streets.length) return null;
  // Already a building's shape: no sharp corner, and no deeper than a wing
  const sharp = footprint.some((p, i) => cornerAngle(footprint, i) < SHARP);
  const inward = i => {
    const a = footprint[i], b = footprint[(i + 1) % n], length = edgeLength(footprint, i) || 1;
    return { a, b, tx: (b.x - a.x) / length, ty: (b.y - a.y) / length, nx: -(b.y - a.y) / length, ny: (b.x - a.x) / length };
  };
  const reach = Math.max(...footprint.map(p => Math.min(...streets.map(i => { const w = inward(i); return (p.x - w.a.x) * w.nx + (p.y - w.a.y) * w.ny; }))));
  if (!sharp && reach <= depth * 1.15) return null;
  // Wings: a strip behind each street wall, run on past its ends to meet the next
  const wings = streets.map(i => {
    const { a, b, tx, ty, nx, ny } = inward(i), run = depth;
    return [{ x: a.x - tx * run, y: a.y - ty * run }, { x: b.x + tx * run, y: b.y + ty * run }, { x: b.x + tx * run + nx * depth, y: b.y + ty * run + ny * depth }, { x: a.x - tx * run + nx * depth, y: a.y - ty * run + ny * depth }];
  });
  let best = null;
  for (const piece of intersection([footprint], union(wings).flatMap(p => [p.outer, ...p.holes]))) {
    if (!best || calcPolygonArea(piece.outer) > calcPolygonArea(best)) best = piece.outer;
  }
  if (!best) return null;
  // Blunt the sharp corners: a facade about as wide as a wing is deep
  let shape = best;
  for (let pass = 0; pass < 2; pass++) {
    const out = [];
    shape.forEach((p, i) => {
      const angle = cornerAngle(shape, i);
      if (angle >= SHARP) { out.push(p); return; }
      const m = shape.length, a = shape[(i - 1 + m) % m], b = shape[(i + 1) % m], la = Math.hypot(a.x - p.x, a.y - p.y), lb = Math.hypot(b.x - p.x, b.y - p.y);
      const cut = Math.min(Math.min(6, depth * .5) / 2 / Math.sin(Math.max(.05, angle / 2)), la * .45, lb * .45);
      out.push({ x: p.x + (a.x - p.x) / la * cut, y: p.y + (a.y - p.y) / la * cut }, { x: p.x + (b.x - p.x) / lb * cut, y: p.y + (b.y - p.y) / lb * cut });
    });
    shape = out;
  }
  // Tidy: no slivers of wall, no corners that are not corners. A front round
  // a curve is a chain of slight corners, so it keeps those that hold it
  // within a few centimeters of the curve, not one wall straight across it
  // (from the sharpest corner, which always stays)
  shape = dedupePolygon(shape, .6);
  if (shape.length >= 3) {
    const first = shape.reduce((best, p, i) => Math.abs(cornerAngle(shape, i) - Math.PI) > Math.abs(cornerAngle(shape, best) - Math.PI) ? i : best, 0);
    shape = simplify([...shape.slice(first), ...shape.slice(0, first + 1)], .1).slice(0, -1).map(p => ({ x: p.x, y: p.y }));
  }
  if (shape.length < 3 || !isSimple(shape) || calcPolygonArea(shape) < 45) return null;
  if (signedArea(shape) < 0) shape.reverse();
  // Each wall is what it stands on: along a street wall of the stepped-in lot
  // it is a street front, along a side a party wall; a wall across a street
  // corner is a corner facade; anything else looks onto the yard
  const kinds = shape.map((p, i) => {
    const q = shape[(i + 1) % shape.length], m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    let nearest = -1, nearestDistance = Infinity;
    for (let j = 0; j < n; j++) {
      const d = distanceToPolyline(m, [footprint[j], footprint[(j + 1) % n]]);
      if (d < nearestDistance) { nearestDistance = d; nearest = j; }
    }
    if (nearestDistance < .5) return wallKinds[nearest];
    // Between two street fronts: the corner facade
    const near = j => distanceToPolyline(p, [footprint[j], footprint[(j + 1) % n]]) < .5 || distanceToPolyline(q, [footprint[j], footprint[(j + 1) % n]]) < .5;
    const touching = footprint.map((_, j) => j).filter(near);
    return touching.length && touching.every(j => wallKinds[j] === 'street') ? 'street' : 'rear';
  });
  return { footprint: shape, wallKinds: kinds };
}

const convex = polygon => polygon.every((p, i) => {
  const a = polygon[(i - 1 + polygon.length) % polygon.length], b = polygon[(i + 1) % polygon.length];
  return (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x) >= -1e-6;
});
// Which of its block's lots a lot is, counting round the block, so the block
// can deal its buildings their signs in turn (see dealSign in city-signs.js)
let firstLots = null;
function shopSlot(lot) {
  if (lot.index === undefined || !(lot.block >= 0) || !CITY.lotBlocks) return {};
  if (!firstLots || firstLots.city !== CITY.lotBlocks) {
    firstLots = new Map();
    firstLots.city = CITY.lotBlocks;
    CITY.lotBlocks.forEach((block, i) => { if (!firstLots.has(block)) firstLots.set(block, i); });
  }
  return { shopBlock: (lot.block + Math.imul(CITY.seed, 7919)) | 0, shopSlot: lot.index - (firstLots.get(lot.block) ?? lot.index) };
}

// Lot subdivision also calls an exposed edge beside a yard or a missing lot
// a 'side'. Only a wall with another plot close outside it is a party wall.
// Keep three meters of outlook over the whole face, including concave corners.
export function wallHasOutlook(ring, i, neighbours) {
  const a = ring[i], b = ring[(i + 1) % ring.length], length = edgeLength(ring, i);
  if (length < 3.2) return false;
  const tx = (b.x - a.x) / length, ty = (b.y - a.y) / length;
  const at = (along, out) => ({ x: a.x + tx * along + ty * out, y: a.y + ty * along - tx * out });
  const strip = [at(.6, .05), at(length - .6, .05), at(length - .6, 3), at(.6, 3)], bounds = polygonBounds(strip), middle = at(length / 2, 1.5);
  return [ring, ...neighbours].every(polygon => {
    const other = polygonBounds(polygon);
    if (other.maxX < bounds.minX || other.minX > bounds.maxX || other.maxY < bounds.minY || other.minY > bounds.maxY) return true;
    // (nor a plot wholly to one side of the strip, along the wall or out
    // from it, by more than the booleans' millimeters could close)
    let first = Infinity, last = -Infinity, near = Infinity, far = -Infinity;
    for (const p of polygon) {
      const along = (p.x - a.x) * tx + (p.y - a.y) * ty, out = (p.x - a.x) * ty - (p.y - a.y) * tx;
      first = Math.min(first, along); last = Math.max(last, along); near = Math.min(near, out); far = Math.max(far, out);
    }
    if (last < .6 - .002 || first > length - .6 + .002 || far < .05 - .002 || near > 3 + .002) return true;
    // (and one that takes in the strip's middle and the ground round it is
    // in the way: a neighbor's lot across the lot line, as most are)
    if (insidePolygon(middle, polygon) && distanceToPolyline(middle, [...polygon, polygon[0]]) > .2) return false;
    return !intersection([strip], [polygon]).some(piece => calcPolygonArea(piece.outer) > .01);
  });
}
// A lot as the world builds it, by its index in CITY.lots
const lotSeed = centre => Math.floor(randomAt(Math.round(centre.x), Math.round(centre.y) + 7102, CITY.seed) * 0xffffffff) >>> 0;
export function cityLot(index) {
  const polygon = CITY.lots[index], centre = averagePoint(polygon);
  return { polygon, index, block: CITY.lotBlocks?.[index] ?? -1, edges: CITY.lotEdges?.[index] ?? null, depth: CITY.lotDepths?.[index] ?? 0, centre, area: calcPolygonArea(polygon),
    seed: lotSeed(centre) };
}
let plotsByBlock = null;
// A block's lots: each one's polygon, its bounds, and index
function blockPlots(block) {
  if (!plotsByBlock) {
    plotsByBlock = new Map();
    CITY.lots.forEach((polygon, index) => {
      const block = CITY.lotBlocks[index];
      if (!plotsByBlock.has(block)) plotsByBlock.set(block, []);
      plotsByBlock.get(block).push({ polygon, index, bounds: polygonBounds(polygon) });
    });
  }
  return plotsByBlock.get(block) ?? [];
}
// The block's other lots whose bounds come within `reach` meters of those of `points`
function neighboursOf(lot, points, reach) {
  const b = polygonBounds(points);
  return blockPlots(lot.block).filter(({ index, bounds: q }) => index !== lot.index && q.maxX > b.minX - reach && q.minX < b.maxX + reach && q.maxY > b.minY - reach && q.minY < b.maxY + reach);
}
// Whether wall i of the building planned on a lot (its footprint `ring`) has
// an outlook (see wallHasOutlook), found once a lot: a lot is planned for the
// skyline, again close to, and again whenever its cell comes back, and the
// answer was a twentieth of building a cell
let outlooks = null;
function outlook(lot, ring, i) {
  if (!outlooks || outlooks.city !== CITY.lots) { outlooks = new Map(); outlooks.city = CITY.lots; }
  let walls = outlooks.get(lot.index);
  if (!walls) outlooks.set(lot.index, walls = []);
  return walls[i] ??= wallHasOutlook(ring, i, neighboursOf(lot, [ring[i], ring[(i + 1) % ring.length]], 3.2).map(plot => plot.polygon));
}

// Where a wall that something stands before for part of its length looks out
// over the yard or a garden lot: the stretches of it, along the wall from its
// middle, clear for 3 m out, or null. A long hall between its neighbors' yards
// had a whole bare side.
function wallGaps(lot, ring, i) {
  const a = ring[i], b = ring[(i + 1) % ring.length], length = edgeLength(ring, i);
  if (length < 8) return null;
  const tx = (b.x - a.x) / length, ty = (b.y - a.y) / length;
  const near = [ring, ...neighboursOf(lot, [a, b], 3.2).map(plot => builtOn(plot.index)).filter(Boolean)].map(polygon => ({ polygon, bounds: polygonBounds(polygon) }));
  const clear = t => [.9, 2, 3].every(out => {
    const x = a.x + tx * t + ty * out, y = a.y + ty * t - tx * out;
    return !near.some(({ polygon, bounds: q }) => x >= q.minX && x <= q.maxX && y >= q.minY && y <= q.maxY && insidePolygon({ x, y }, polygon));
  });
  const steps = Math.ceil(length / 1.2), gaps = [];
  for (let k = 0, from = null; k <= steps + 1; k++) {
    const t = Math.min(length - .3, Math.max(.3, k * length / steps)), open = k <= steps && clear(t);
    if (open && from === null) from = t;
    if (!open && from !== null) { const to = (k - 1) * length / steps; if (to - from > 4.5) gaps.push([from - length / 2, to - length / 2]); from = null; }
  }
  return gaps.length ? gaps : null;
}
let gapsByLot = null, outlines = null;
function gapsBefore(lot, ring, i) {
  if (!gapsByLot || gapsByLot.city !== CITY.lots) { gapsByLot = new Map(); gapsByLot.city = CITY.lots; }
  let walls = gapsByLot.get(lot.index);
  if (!walls) gapsByLot.set(lot.index, walls = []);
  if (walls[i] === undefined) walls[i] = wallGaps(lot, ring, i);
  return walls[i];
}
// The outline of what stands on a lot: its building's, the whole of a
// landmark's lot, or null for a garden. (A lot stepped in for this before it
// is planned waits in `stepped` for its plan.)
const stepped = new Map();
function builtOn(index) {
  if (!outlines || outlines.city !== CITY.lots) { outlines = new Map(); outlines.city = CITY.lots; }
  let outline = outlines.get(index);
  if (outline === undefined) {
    if (placeForLot(index)) outline = CITY.lots[index];
    else { const lot = stepIn(cityLot(index)); stepped.set(index, lot); outline = lot.footprint ?? null; }
    outlines.set(index, outline);
  }
  return outline;
}

// What stands on a lot: a building shaped like the lot, or a garden where
// the lot is too small or too awkward for one.
export function planLot(c, lot) {
  // (what is kept of a lot is the city's own: a test may plan one under another seed)
  const own = lot.index !== undefined && lot.polygon === CITY.lots[lot.index] && lot.seed === lotSeed(lot.centre), plan = planFor(c, lot, own);
  // (how high it reaches is all its neighbors ask of it: see lotTop)
  if (own && !lotTops.has(lot.index)) lotTops.set(lot.index, topOf(plan));
  return plan;
}
function planFor(c, lot, own) {
  // A place worth a taxi ride is a landmark of its own kind; one with a
  // whole block to itself stands in for the block's lots
  const place = lot.place ?? (lot.index === undefined ? null : placeForLot(lot.index));
  if (place) return { kind: 'landmark', lot, place };
  if (lot.block !== undefined && lot.block >= 0 && placeForBlock(lot.block)) return { kind: 'none', lot };
  const laid = own && stepped.get(lot.index) || stepIn(lot);
  if (own) stepped.delete(lot.index);
  if (!laid.footprint) return { kind: 'garden', lot: laid.lot };
  return planBuilding(c, laid);
}
// The lot stepped in edge by edge, with no `footprint` where that leaves too
// little to build on
function stepIn(lot) {
  // A lot that gives up a driveway to the car park behind it builds on the rest
  const rest = lot.index === undefined ? null : lotWithoutDrive(lot.index, lot.polygon);
  if (rest?.length >= 3) lot = { ...lot, polygon: rest, edges: null, area: calcPolygonArea(rest) };
  let polygon = dedupePolygon(lot.polygon);
  if (polygon.length < 3) return { lot };
  let kinds = lot.edges?.length === polygon.length ? lot.edges : null;
  if (signedArea(polygon) < 0) { polygon = polygon.slice().reverse(); kinds = null; }
  kinds ??= streetEdges(polygon, lot.block);
  const n = polygon.length, random = seededRandom(lot.seed);
  const district = cityStyleDistrict(lot.centre.y, lot.centre.x), style = STYLES[district] ?? STYLES['Market district'], insets = INSETS[district] ?? INSETS.Midtown;
  // The building's own depth decides how much yard is left behind it
  const depth = insets.depth[0] + random() * (insets.depth[1] - insets.depth[0]);
  const rear = Math.max(insets.rear, (lot.depth || depth + insets.front + insets.rear) - insets.front - depth);
  const front = insets.front + (district === 'Old town' || district === 'Market district' ? random() * .35 : 0);
  const setback = i => kinds[i] === 'street' ? front : kinds[i] === 'rear' ? rear : insets.side;
  const mapped = offsetPolygonMapped(polygon, (a, b, i) => -setback(i));
  const footprint = mapped?.points ?? [];
  const area = footprint.length >= 3 ? calcPolygonArea(footprint) : 0;
  const perimeter = footprint.reduce((sum, p, i) => sum + edgeLength(footprint, i), 0);
  if (area < 45 || area / (perimeter * perimeter) < .035) return { lot };
  // Each wall of the footprint takes the kind of the lot edge it was stepped from
  const wallKinds = footprint.map(() => 'side');
  for (let j = 0; j < n; j++) {
    const k0 = mapped.source[j], k1 = mapped.source[(j + 1) % n];
    if (k0 !== k1 && (k0 + 1) % footprint.length === k1) wallKinds[k0] = kinds[j];
  }
  // A detached house on a wedge or L-shaped lot is a plain rectangle, square
  // to its longest street; a terrace follows its streets in wings
  let footprintOut = footprint;
  if (insets.side <= 1.5) {
    const massed = massBuilding(footprint, wallKinds, depth);
    if (massed) { footprintOut = massed.footprint; wallKinds.length = 0; wallKinds.push(...massed.wallKinds); }
  }
  if (insets.side > 1.5 && (!convex(footprint) || footprint.length > 5 || footprint.some((p, i) => cornerAngle(footprint, i) < SHARP))) {
    let best = -1;
    for (let j = 0; j < n; j++) if (kinds[j] === 'street' && (best < 0 || edgeLength(polygon, j) > edgeLength(polygon, best))) best = j;
    const a = polygon[Math.max(0, best)], b = polygon[(Math.max(0, best) + 1) % n], length = edgeLength(polygon, Math.max(0, best)) || 1;
    const rect = best >= 0 ? fitRectangle(footprint, (b.x - a.x) / length, (b.y - a.y) / length) : null;
    if (rect && calcPolygonArea(rect) > 45) {
      footprintOut = signedArea(rect) < 0 ? rect.reverse() : rect;
      // A wall faces a street when a street edge of the lot lies beyond it
      const centre = averagePoint(footprintOut);
      wallKinds.length = 0;
      for (let i = 0; i < 4; i++) {
        const p = footprintOut[i], q = footprintOut[(i + 1) % 4], nx = q.y - p.y, ny = p.x - q.x, nl = Math.hypot(nx, ny) || 1;
        let facing = 'side';
        for (let j = 0; j < n; j++) {
          if (kinds[j] !== 'street') continue;
          const m = { x: (polygon[j].x + polygon[(j + 1) % n].x) / 2 - centre.x, y: (polygon[j].y + polygon[(j + 1) % n].y) / 2 - centre.y }, ml = Math.hypot(m.x, m.y) || 1;
          if ((m.x * nx + m.y * ny) / (ml * nl) > .8) facing = 'street';
        }
        wallKinds.push(facing);
      }
    }
  }
  // A house that could only be a wedge is a garden instead
  if (insets.side > 1.5 && footprintOut === footprint && footprint.some((p, i) => cornerAngle(footprint, i) < SHARP)) return { lot };
  return { lot, polygon, kinds, random, district, style, insets, footprint: footprintOut, wallKinds, yard: rear > 2.4 || footprintOut !== footprint };
}
function planBuilding(c, { lot, polygon, kinds, random, district, style, insets, footprint: footprintOut, wallKinds, yard }) {
  const street = wallKinds.map(kind => kind === 'street');
  if (!street.some(Boolean)) street[0] = true;
  const massedArea = calcPolygonArea(footprintOut);
  const frontage = footprintOut.reduce((sum, p, i) => sum + (street[i] ? edgeLength(footprintOut, i) : 0), 0);
  const downtown = Math.hypot(lot.centre.x - CITY.downtown.u, lot.centre.y - CITY.downtown.s) / Math.max(1, CITY.downtown.radius);
  let type = pick(frontage < 16 ? style.narrow : style.wide, random);
  if (massedArea < 150 && ['office', 'atrium', 'deco', 'warehouse'].includes(type)) type = pick(['shop', 'townhouse', 'brick'], random);
  const breadth = Math.sqrt(calcPolygonArea(footprintOut));
  let floors = lotFloors({ lot, district, type, storeys: style.floors, downtown, breadth, frontage, area: massedArea, random });
  // A small detached house has a hipped roof; a terraced one, between its
  // neighbors' party walls, takes a pitched one below
  const house = footprintOut.length === 4 && massedArea < 330 && ['townhouse', 'pavilion', 'shop', 'brick'].includes(type) && insets.side > .5 && random() < (district === 'Garden quarter' ? .9 : .5);
  // A big lot becomes a perimeter block round a courtyard; a huge one that
  // cannot is a low hall.
  let court = [], hall = false;
  if (massedArea > 2600 && !house && type !== 'warehouse') {
    const inner = offsetPolygon(footprintOut, -Math.min(18, Math.max(11, breadth * .3)));
    if (inner.length >= 3 && calcPolygonArea(inner) > 160 && isSimple(inner)) court = inner;
  }
  if (court.length) {
    if (!['apartment', 'brick', 'deco', 'office'].includes(type)) type = pick(['apartment', 'brick', 'deco', 'office'], random);
    floors = Math.max(3, Math.min(floors, 8));
  } else if (massedArea > 5000) { type = pick(['warehouse', 'pavilion'], random); floors = integer(random, 1, 2); hall = true; }
  drawTop({ footprint: footprintOut, street, court, house, type, floors, area: massedArea, random });
  // (a shop needs a front for its window: 4 m of straight wall, or 5 m round a
  // curve. Without one its tall base stood bare, with a door and no shop.)
  const shopfront = type !== 'warehouse' && type !== 'pavilion' && random() < style.shops && shopRoom(footprintOut, street);
  // A house or a terrace of houses has an ordinary ground floor in its own
  // walls, not the tall stone base of a block over shops
  const domestic = !shopfront && (house || type === 'townhouse' || (type === 'pavilion' && insets.lawn));
  // Windows on the street, on the yard when there is room behind, and on the
  // sides, or the back of a building as deep as its lot, only where there is
  // a gap to look out of (`back`: such a back)
  const looksOut = i => lot.index !== undefined && outlook(lot, footprintOut, i);
  const back = wallKinds.map((kind, i) => kind === 'rear' && !street[i] && !yard && looksOut(i));
  const windows = wallKinds.map((kind, i) => street[i] || back[i] || (kind === 'rear' && yard) || (kind === 'side' && (insets.side > 1.5 || looksOut(i))));
  const gaps = windows.map((windowed, i) => windowed || lot.index === undefined ? null : gapsBefore(lot, footprintOut, i));
  const wall = pick(style.walls, random), accent = pick(ACCENTS, random);
  random(); // (once the roof's color)
  // What was drawn so far keeps every street's shops, doors and colors where
  // they were; how high it stands, and under what, is the relief's to say
  const relief = lot.index === undefined ? null : lotRelief(lot.index);
  const over = relief?.odd && !court.length && !hall ? oddOutline({ footprint: footprintOut, street, area: massedArea, free: insets.side > 1.5, seed: lot.seed }) : null;
  const built = settle(relief, { type, floors, breadth, court: court.length > 0, hall, over });
  ({ type, floors } = built);
  const closed = wallKinds.map((kind, i) => kind === 'side' && !windows[i]);
  const top = planTop({ footprint: footprintOut, street, closed, court, house, type, floors, base: built.base, area: massedArea, district, relief, seed: lot.seed });
  const plan = { kind: 'building', lot, district, footprint: local(footprintOut, c), lotLocal: local(polygon, c), court: local(court, c), street, windows, back, gaps, type, floors, area: massedArea, breadth,
    wall, accent, seed: (lot.seed + 9973) >>> 0, variation: integer(random, 0, 3), relief, ...top, over: built.base ? local(over.shape, c) : null,
    ...shopSlot(lot), shopfront, domestic, lawn: insets.lawn, side: insets.side, party: wallKinds.map(kind => kind === 'side'), lotStreet: kinds.map(kind => kind === 'street') };
  // (the middle of town has a skyline of its own, over the draws made here: see city-towers.js)
  if (inCentre(district) && !house && !court.length) Object.assign(plan, centrePlan({ lot, footprint: footprintOut, street, type, area: massedArea }));
  // (what it says on it: see city-building-signs.js)
  plan.signs = buildingSignage(plan);
  return plan;
}

// A shop takes a street wall of 4 m or more, or every wall of a curved front
// (see facadeRuns) 5 m round, however short: a street's curve is drawn in
// 2 m chords, so a shop on a bend is all short walls.
const shopWall = (b, span, run) => b.shopfront && (span >= 4 || run?.length >= 5);
function shopRoom(ring, street) {
  const runs = facadeRuns(ring, k => street[k], k => street[k]);
  return ring.some((p, i) => street[i] && (edgeLength(ring, i) >= 4 || runs[i]?.length >= 5));
}
// How a street wall is entered: the whole of a shopfront, an office's lobby
// door, a warehouse's loading door, or a front door, in the middle of the
// main front and to one side of a long secondary one. Null for a wall with no
// way in. `offset` runs along the wall from its middle.
function entrance(b, span, primary, run = null) {
  if (shopWall(b, span, run)) return { shop: true, offset: 0, width: span };
  if (b.type === 'office' || b.type === 'atrium') return primary ? { offset: 0, width: 3.2 } : null;
  if (b.type === 'warehouse') return { offset: 0, width: Math.min(8, span * .5) + 1 };
  if (primary) return { offset: 0, width: 1.6 };
  return span > 9 ? { offset: span * .3 * (b.variation % 2 ? 1 : -1), width: 1.6 } : null;
}

// Where a deco block's piers and a pavilion's fins stand on a wall that is
// not a shop's: on the pavement, or one over the door on the door's hood
// (`hood`: its top, and how far it stands out and reaches either side)
const PIERED = { deco: .5, pavilion: .95 }, hoodTop = base => base > 4 ? 4.21 : 2.51;
const overDoor = (pier, door) => door && Math.abs(pier - door.offset) < .9;
const pierFoot = (b, base, door) => PIERED[b.type] && !door?.shop ? pier => G + (overDoor(pier, door) ? hoodTop(base) : 0) : null;
function doorHood(b, f, base, door) {
  const pier = f.foot ? windowBays(b, f).piers.find(offset => overDoor(offset, door)) : undefined;
  return { top: hoodTop(base), out: pier === undefined ? .4 : PIERED[b.type], half: pier === undefined ? .85 : Math.max(.85, Math.abs(pier - door.offset) + .3) };
}

// Thin fabric, falling away from the fascia to a short valance. Both sides
// are faces in the building's existing mesh, a third of the triangles of a
// pair of boxes per stripe.
// Most shops are lit after dark (see city-glass.js), never one to let: by
// the building's seed, warm, cool white or dimmer, or -1 for a dark one, and
// three times the shop's number, by which it closes at night (see nightLit)
const shopLight = b => b.signs?.vacant || (b.seed >>> 3) % 8 === 0 ? -1 : [0, 0, 0, 1, 1, 2][(b.seed >>> 6) % 6] + 3 * ((b.seed >>> 9) % 32);

// One business per frontage, with display bays and a single shop door. A
// broad mixed-use front also has a separate way up to the flats or offices.
export function shopFront(c, b, facade, base, primary) {
  const side = b.variation % 2 ? -1 : 1, light = shopLight(b), inside = light >= 0 ? light : b.signs?.vacant ? EMPTY : SHUT, glazed = colour => nightLit(colour, inside);
  const lobby = primary && facade.span >= 12 && !['shop', 'warehouse', 'pavilion'].includes(b.type) ? 2.8 : 0;
  if (lobby) {
    const at = side * (facade.span / 2 - lobby / 2);
    // (its frame, as every doorway's, stands on the ground: the glass stops at a kick plate)
    facade.add(at, G + 1.6, .075, 1.7, 3.2, .11, creamTrim, 'solid', true);
    facade.add(at, G + 1.43, .17, 1.35, 2.66, .1, glazed('#344e58'), 'glass');
    facade.add(at, G + 2.97, .17, 1.35, .36, .1, glazed('#63818a'), 'glass');
    facade.add(at + side * .43, G + 1.35, .29, .06, .4, .08, '#d7c3a0');
    facade.add(at, G + 3.3, .22, 1.95, .16, .5, creamTrim, 'solid', true);
  }
  // Work in the shop's own span so its fascia, sign and awnings all end at
  // the lobby pier. The obstruction lookup uses these coordinates too.
  const shift = -side * lobby / 2, span = facade.span - lobby;
  // (and its light on the pavement after dark, see NightLighting)
  if (light >= 0 && !c.distant && c.features?.shopLights) {
    const p = facade.position(shift, G, 1.9);
    c.features.shopLights.push({ x: p[0] + c.east, z: p[2] - c.start, yaw: facade.yaw, width: span, light });
  }
  const f = { ...facade, span,
    add: (offset, ...args) => facade.add(offset + shift, ...args),
    position: (offset, ...args) => facade.position(offset + shift, ...args),
    local(x, s) { const p = facade.local(x, s); p.offset -= shift; return p; } };
  // A shop round a curve (see facadeRuns) carries on over each bend: its
  // fascia meets the next wall's and its bays run up to the bend. A free end
  // keeps a pier, narrower on a short front, and so does the lobby's side.
  const joins = facade.joins ?? [null, null];
  const open = [joins[0] !== null && !(lobby && side < 0), joins[1] !== null && !(lobby && side > 0)];
  const pier = span < 5 ? .35 : .8, inset = open.map(o => o ? .12 : pier);
  // (over a bend the fascia runs on as far as its depth takes to close the outside of the turn)
  const reach = k => open[k] ? -(.3 * Math.tan(joins[k] / 2) + .02) : .25, from = -span / 2 + reach(0), to = span / 2 - reach(1);
  const signBottom = 3.65, signTop = base - .18, signY = (signBottom + signTop) / 2;
  f.add((from + to) / 2, G + signY, .13, to - from, signTop - signBottom, .28, b.accent, 'solid', true);
  const usable = span - inset[0] - inset[1], units = usable < .8 ? 0 : Math.max(1, Math.round(usable / 5.5)), spacing = usable / Math.max(1, units);
  const doorBay = side > 0 ? units - 1 : 0, panes = [], centres = [];
  let doorAt = side * span / 2;
  for (let i = 0; i < units; i++) {
    const offset = -span / 2 + inset[0] + (i + .5) * spacing, width = spacing - .45;
    // (a unit too narrow for a window beside its door is all door)
    let door = i === doorBay && (primary || facade.shopSign) ? Math.min(1.25, Math.max(width * .32, Math.min(.95, width - .6))) : 0;
    if (door && width - door - .16 < .5) door = width;
    const gap = door && door < width ? .16 : 0, doorOffset = offset + side * (width - door) / 2;
    const display = width - door - gap, displayOffset = offset - side * (door + gap) / 2;
    centres.push(offset, offset + spacing * .25);
    if (display > 0) panes.push({ offset: displayOffset, width: display, mullion: display > 3.1 });
    if (door) doorAt = doorOffset;
    // (the bay's frame reaches the ground, below the lot's own, as the wall does)
    f.add(offset, G + 1.705, .075, width + .24, 3.41, .11, b.accent);
    if (display > 0) {
      f.add(displayOffset, G + 1.69, .17, display, 2.03, .1, glazed('#456971'), 'glass');
      f.add(displayOffset, G + 3.04, .17, display, .57, .1, glazed('#729299'), 'glass');
      // A sill and the occasional mullion give large panes a readable scale.
      f.add(displayOffset, G + .6, .22, display + .14, .12, .32, b.accent);
      if (display > 3.1) f.add(displayOffset, G + 1.69, .24, .08, 2.03, .08, b.accent);
    }
    if (door) {
      f.add(doorOffset, G + 1.73, .17, door, 3.1, .1, glazed('#345660'), 'glass');
      f.add(doorOffset - side * Math.min(door * .32, .4), G + 1.35, .3, .06, .4, .08, '#e5d0a0');
    }
    f.add(offset, G + 2.75, .24, width + .1, .1, .1, '#bbd2c8');
    // (round a curve's short walls two bays in three have their awning, by where they stand on the run)
    const bay = facade.run && span < 5.5 ? Math.round((facade.run.from + inset[0] + (i + .5) * spacing) / 5.5) : i;
    if ((b.variation + bay) % 3 !== 0 && b.type !== 'office') {
      shopAwning(c, f, offset, spacing - .3, b.accent, b.variation);
    }
  }
  // The shop's name on its fascia board, over one of its windows or its door
  // if a tree stands in front of the middle, and its other signs
  if ((primary || facade.shopSign) && units) {
    shopSigns(c, b, f, { bottom: signBottom, top: signTop, centres, panes, door: doorAt, primary });
  }
}

// A framed residential entrance: the leaf's rails and panels share a single
// opaque face, so small inset details cannot flicker against a backing box.
function frontDoor(c, b, f, offset, head) {
  const bottom = .12, height = head - bottom, paint = b.variation % 2 ? '#655044' : b.accent;
  const panel = new THREE.Color(paint).multiplyScalar(.72), trim = b.type === 'townhouse' || b.type === 'brick' ? creamTrim : '#b3c5bc';
  const frameKind = c.distant ? 'inlay' : 'solid';
  for (const side of [-1, 1]) f.add(offset + side * .635, G + bottom + height / 2, .15, .12, height, .18, trim, frameKind, true);
  f.add(offset, G + head + .065, .15, 1.39, .13, .18, trim, frameKind, true);
  // Two wide panels read from the opposite curb. Some doors have upper
  // glazing; the building's existing variation chooses it without new draws.
  const rows = [[.16, paint], [.67, panel], [.16, paint], [height - 1.17, b.variation % 2 ? panel : '#42616a'], [.18, paint]];
  for (const side of [-1, 1]) f.add(offset + side * .495, G + bottom + height / 2, .21, .16, height, 0, paint, 'inlay');
  let y = bottom;
  for (const [h, colour] of rows) {
    f.add(offset, G + y + h / 2, .21, .83, h, 0, colour, 'inlay');
    y += h;
  }
  f.add(offset + (b.variation % 2 ? -.45 : .45), G + 1.15, .28, .07, .18, .08, '#ccb88c');
}

// The ground floor along a street: a shopfront with its sign and awnings, a
// loading bay, or a front door with windows either side.
export function groundFloor(c, b, f, base, primary, random) {
  const { span } = f;
  const entry = entrance(b, span, primary, f.run), canopy = Math.min(9, span * .55);
  const staffSide = b.variation % 2 ? 1 : -1;
  const staff = b.type === 'warehouse' && primary && span / 2 - canopy / 2 > 3 ? staffSide * (canopy / 2 + 1.5) : null;
  // The projecting base course must stop at the threshold. Shopfronts have
  // their own continuous frames and sills, including the upstairs entrance.
  if (!entry?.shop && !(f.plain && c.distant)) {
    const openings = [entry && { offset: entry.offset, width: entry.width }, staff !== null && { offset: staff, width: 1.45 }].filter(Boolean);
    const footing = { ...f, clear: [...f.clear, ...openings.map(p => ({ from: p.offset - p.width / 2, to: p.offset + p.width / 2, bottom: G - 1, top: G + .6 }))] };
    footing.add(0, G + .08, .3, span + .4, .16, .8, '#d5c19e', 'solid', true);
    // (the plinth stands on the ledge: running down through it, their cut ends
    // at a doorway shared a plane and flickered. It runs on past each end of
    // the front as far as the gap to a neighbor's, so a terrace's plinths meet)
    footing.add(0, G + .32, .06, span + .2, .32, .16, '#939b98', 'solid', true);
  }
  if (entry?.shop) shopFront(c, b, f, base, primary);
  else if (b.type === 'office' || b.type === 'atrium') {
    // (a sliver of a curved front is only the pier between its neighbors' glazing)
    if (span < .9) return;
    // The lobby's double door interrupts the glazing and its mullions.
    // Keeping glass beside/above the opening avoids two overlapping panes
    // and a full-height mullion running through the middle of the doorway.
    const bays = Math.max(1, Math.floor((span - 1.2) / 3.2)), spacing = (span - 1.2) / bays;
    const lobby = primary ? { ...f, clear: [...f.clear, { from: -1.34, to: 1.34, bottom: G - 1, top: G + 2.75 }] } : f;
    // (three lobbies in five are lit after dark)
    const hall = (b.seed >>> 5) % 5 < 3 ? HALL_COOL : HALL_DARK, glazed = colour => nightLit(colour, hall);
    lobby.add(0, G + base / 2 + .1, .1, span - .3, base - .6, .12, glazed('#5e8a9a'), 'glass');
    // (a transom level with the canopy over the door)
    lobby.add(0, G + 3.05, .2, span - .3, .14, .12, '#b6c9c8');
    for (let i = 0; i <= bays; i++) lobby.add(-(span - 1.2) / 2 + i * spacing, G + base / 2 + .1, .2, .14, base - .6, .12, '#b6c9c8');
    if (primary) {
      for (const side of [-1, 1]) {
        f.add(side * .605, G + 1.3, .17, 1.11, 2.6, .1, glazed('#2f4b55'), 'glass');
        f.add(side * 1.25, G + 1.3, .24, .18, 2.6, .14, '#b6c9c8', c.distant ? 'inlay' : 'solid');
        f.add(side * .22, G + 1.28, .29, .065, .48, .08, '#d8dbd2');
        f.add(side * .605, G + .12, .24, 1.11, .24, 0, '#7c9698', 'inlay');
      }
      f.add(0, G + 1.3, .24, .1, 2.6, .14, '#b6c9c8', c.distant ? 'inlay' : 'solid');
      f.add(0, G + 2.675, .24, 2.68, .15, .14, '#d8dbd2', c.distant ? 'inlay' : 'solid');
      f.add(0, G + 3.05, 1.1, 4.2, .18, 2.2, '#b6c9c8', 'solid', true);
      lobbySign(c, f, b.signs?.lobby, G + 3.14, 2.2, 4.2);
    }
  } else if (b.type === 'warehouse') {
    const door = Math.min(8, span * .5);
    // Painted metal, not the window material: broad panels and quiet seams
    // read as a shutter from the driving lane. Tile a single opaque face
    // at both detail levels, without seven projecting bars per opening.
    const paint = ['#82918b', '#77868c', '#9a9381'][b.variation % 3], seam = '#566764';
    const rows = b.variation === 2 ? 4 : 6, height = 3.05 / rows;
    for (let i = 0; i < rows; i++) {
      f.add(0, G + i * height + (height - .035) / 2, .22, door, height - .035, 0, paint, 'inlay');
      f.add(0, G + (i + 1) * height - .0175, .22, door, .035, 0, seam, 'inlay');
    }
    for (const side of [-1, 1]) f.add(side * (door / 2 + .07), G + 1.525, .2, .14, 3.05, .2, '#85968f', 'solid', true);
    f.add(0, G + 3.3, .3, canopy, .35, .7, b.accent, 'solid', true);
    if (primary) worksSign(c, f, b.signs?.works, G + 3.475, canopy);
    // Beside the loading door on the main front, a door for the people who
    // work there, and along the rest of a long front a row of high windows
    if (staff !== null) {
      f.add(staff, G + 1.15, .12, 1.05, 2.3, .12, b.accent);
      f.add(staff, G + 2.45, .2, 1.45, .14, .5, '#85968f', 'solid', true);
    }
    for (const way of [-1, 1]) {
      const from = canopy / 2 + (staff !== null && way === staffSide ? 3.4 : 1.4), to = span / 2 - 1, count = Math.floor((to - from) / 3.4);
      for (let k = 0; k < count; k++) {
        const offset = way * (from + (to - from) * (k + .5) / count);
        f.add(offset, G + 3.05, .075, 2, 1.3, .11, '#b3c5bc');
        f.add(offset, G + 3.05, .17, 1.75, 1.05, .08, '#455b61', 'glass');
      }
    }
  } else {
    // A house's ground floor is a story like the ones above it; the tall
    // ground floor of a block has windows as tall as it is, their transoms
    // level with the head of a door that has a fanlight over it
    const tall = base > 4, loft = b.type === 'loft', frame = b.type === 'brick' || b.type === 'townhouse' ? '#e0ccab' : '#b3c5bc';
    const head = tall ? 2.6 : 2.3;
    const door = entrance(b, span, primary), doorOffset = door ? door.offset : span * .3 * (b.variation % 2 ? 1 : -1);
    if (door) {
      frontDoor(c, b, f, doorOffset, head);
      if (tall) {
        f.add(doorOffset, G + 3.3, .075, 1.45, 1.35, .11, frame);
        f.add(doorOffset, G + 3.3, .17, 1.15, 1.1, .08, '#435b65', 'glass');
      }
      const hood = doorHood(b, f, base, door);
      f.add(doorOffset, G + hood.top - .11, hood.out / 2, hood.half * 2, .22, hood.out, creamTrim, 'solid', true);
      // (a step up from the garden path, whose top is at G + .09)
      f.add(doorOffset, G + .06, .5, 1.9, .12, 1.1, '#c7bba3', 'solid', true);
    }
    // Windows in bays along the whole front, as on the floors above, clear of the door
    // (or, where the door takes the only bay, one either side of it)
    const target = tall && loft ? 6.5 : b.variation === 1 ? 5.6 : 4.8, { spacing } = bayLayout(f, target);
    const width = tall ? Math.min(loft ? Math.min(3.7, spacing - 1) : b.variation === 2 ? 2.25 : 1.65, spacing - .5) : 1.4;
    let offsets = bayLayout(f, target, (tall ? width : 1.4) + .25).windows.map(w => w.offset).filter(offset => !door || Math.abs(offset - doorOffset) >= width / 2 + 1.3);
    // (and there between the door and the piers, where those stand on the ground)
    const beside = f.foot && door ? span / 2 - 2.05 : Infinity;
    if (!offsets.length && !f.run) offsets = beside < Infinity ? (beside > 1.75 ? [-1, 1].map(side => side * (.95 + beside / 2)) : []) : [-span * .3, span * .3].filter(offset => !door || Math.abs(offset - doorOffset) > 1.9);
    // (as on the floors above: a short wall and each wall of a curved front
    // too, where the ground floor used to stand blank under windowed floors)
    if (span >= 3.2 || f.run) for (const offset of offsets) {
      if (!tall) {
        if (f.run && span < 1.9) continue;
        f.add(offset, G + 2, .075, 1.65, 2.05, .11, '#e0ccab');
        f.add(offset, G + 2, .17, 1.4, 1.8, .08, '#435b65', 'glass');
        continue;
      }
      const w = Math.min(width, f.run ? span - .35 : span * .3, beside - .5), y = G + 2.5, h = 3.2;
      if (w < .6) continue;
      f.add(offset, y, .075, w + .25, h + .25, .11, frame);
      f.add(offset, y, .17, w, h, .08, '#435b65', 'glass');
      f.add(offset, G + head + .06, .23, w, .1, .08, frame);
      if (loft || b.variation === 1) f.add(offset, y, .25, .09, h, .07, frame);
      f.add(offset, y - h / 2 - .14, .25, w + .44, .14, .48, frame);
    }
  }
  void random;
}

// The ground floor at the back, on the yard: a door under the windows of the
// floors above, or a works' loading door, and windows in the other bays. Flat
// in the body's own faces, since it is mostly seen from the air.
const BACK_DOORS = ['#4f6a64', '#6d4a3c', '#55636c', '#7b6a4c'];
function backDoors(c, b, f, base) {
  if (c.distant || f.span < 3.2 || b.type === 'office' || b.type === 'atrium') return;
  const works = b.type === 'warehouse', { bays, windowWidth } = shownBays(b, f), shown = bays.filter(bay => bay.offset !== null), frame = b.type === 'brick' || b.type === 'townhouse' ? '#e0ccab' : '#b3c5bc';
  const pick = randomAt(b.seed >>> 6, 7480, CITY.seed), door = f.span > 5 ? Math.floor(pick * shown.length) : -1, low = base < 4, sill = low ? 1.1 : 1.3, h = low ? 1.7 : 2.3;
  shown.forEach(({ offset }, k) => {
    const w = Math.min(works ? 2.4 : windowWidth, f.span - .6);
    if (k === door) {
      const wide = works ? Math.min(3.6, f.span - 1.4) : 1.15, high = works ? 3.4 : 2.35, o = Math.max(-f.span / 2 + wide / 2 + .4, Math.min(f.span / 2 - wide / 2 - .4, offset));
      f.add(o, G + high / 2 + .1, .1, wide + .36, high + .2, .06, works ? '#85968f' : creamTrim, 'inlay');
      f.add(o, G + high / 2, .13, wide, high, .06, works ? '#77868c' : BACK_DOORS[Math.floor(pick * 97) % 4], 'inlay');
      return;
    }
    if (w < .8) return;
    f.add(offset, G + sill + h / 2, .1, w + .26, h + .26, .06, frame, 'inlay');
    f.add(offset, G + sill + h / 2, .13, w, h, .06, '#33474f', 'inlay');
  });
}

// The front of a building that stands back behind a garden: a paved path
// from the pavement to each door, the whole strip before a shop paved as its
// forecourt, and along the pavement a clipped hedge (in the civic quarter a
// low stone wall) with a gap where each path comes through, so no door opens
// onto the lawn and the gardens have an edge to the street.
const PATH = '#c4baa3', HEDGES = ['#4e7545', '#57804a', '#476c40'];
function frontGarden(c, b, ring, primary, random, runs = []) {
  const lot = b.lotLocal, n = ring.length, gaps = [], strips = [];
  let open = false;
  for (let i = 0; i < n; i++) {
    const a = ring[i], q = ring[(i + 1) % n], span = edgeLength(ring, i);
    if (!b.street[i] || (span < 2.5 && !runs[i])) continue;
    const door = entrance(b, span, i === primary, runs[i]);
    if (!door) continue;
    open ||= door.shop;
    const tx = (q.x - a.x) / span, ty = (q.y - a.y) / span, nx = ty, ny = -tx;
    const at = (u, v) => ({ x: (a.x + q.x) / 2 + tx * u + nx * v, y: (a.y + q.y) / 2 + ty * u + ny * v });
    // (to the pavement: the lot's edge straight out from the door, or from
    // wherever along a shop's front it is furthest)
    const reach = Math.max(...[-.45, 0, .45].map(k => exitDistance(at(door.offset + k * door.width, .05), nx, ny, lot)));
    if (!(reach < 14)) continue;
    // (a shop's forecourt runs on past its front to the lot's own edges, where
    // the next shop's meets it: as wide as the front only, a sliver of lawn
    // showed between the two)
    const half = door.width / 2 + (door.shop ? 3 : 0);
    strips.push([at(door.offset - half, 0), at(door.offset + half, 0), at(door.offset + half, reach + 1), at(door.offset - half, reach + 1)]);
    if (!door.shop) gaps.push({ ...at(door.offset, reach), half: door.width / 2 + .45 });
  }
  // (one paving: the strips of a shop round a curve overlap at its bends)
  if (strips.length) for (const piece of intersection(union(strips).map(p => p.outer), [lot])) c.polygon(piece.outer.map(p => [p.x, p.y]), G + .06, .06, PATH);
  if (open || !b.lotStreet) return;
  // The hedge, just inside the lot along each of its street edges
  const civic = b.district === 'Civic quarter', height = civic ? .55 : .8 + random() * .25, depth = civic ? .4 : .7;
  const colour = civic ? '#cdc3ab' : HEDGES[Math.floor(random() * HEDGES.length)];
  for (let j = 0; j < lot.length; j++) {
    if (!b.lotStreet[j]) continue;
    const a = lot[j], q = lot[(j + 1) % lot.length], length = edgeLength(lot, j);
    if (length < 2) continue;
    const tx = (q.x - a.x) / length, ty = (q.y - a.y) / length, inset = depth / 2 + .2;
    // Where the line down the middle of this run meets a line through p along
    // (dx, dy), as a distance along the edge (null if they run nearly parallel)
    const cx = a.x - ty * inset, cy = a.y + tx * inset;
    const meet = (p, dx, dy) => { const den = tx * dy - ty * dx; return Math.abs(den) < .2 ? null : ((p.x - cx) * dy - (p.y - cy) * dx) / den; };
    // How far the run reaches at the corner before (side -1) or after (+1) this edge:
    // round a street corner to where the next run's middle line crosses its
    // own and half a wall on, so the two close the corner between them
    // instead of one standing out past the other; a stone wall a little over
    // a lot line, meeting the next lot's however the street bends there
    // (stopped short, a row of them showed a notch at every lot line); a
    // hedge, each its own height and green, a little short of it
    const reach = side => {
      const k = (j + side + lot.length) % lot.length, p = lot[k], r = lot[(k + 1) % lot.length], l = Math.hypot(r.x - p.x, r.y - p.y) || 1;
      const dx = (r.x - p.x) / l, dy = (r.y - p.y) / l, vertex = side < 0 ? 0 : length;
      if (b.lotStreet[k] && l >= 2) {
        const t = meet({ x: p.x - dy * inset, y: p.y + dx * inset }, dx, dy);
        return t === null ? vertex : Math.max(-depth - .5, Math.min(length + depth + .5, t + side * depth / 2));
      }
      if (!civic) return vertex - side * .1;
      const t = meet(p, dx, dy);
      return t === null ? vertex : Math.max(-.5, Math.min(length + .5, t + side * .1));
    };
    // The runs between the gates, including a gate on the next edge that a
    // run carried round the corner would reach
    const start = reach(-1), end = reach(1);
    const cuts = gaps.map(g => ({ along: (g.x - a.x) * tx + (g.y - a.y) * ty, off: Math.abs((g.x - a.x) * -ty + (g.y - a.y) * tx), half: g.half }))
      .filter(g => g.off < 1.5 && g.along > Math.min(0, start) - g.half && g.along < Math.max(length, end) + g.half).sort((p, r) => p.along - r.along);
    let from = start;
    for (const cut of [...cuts, { along: length + 1e9, half: 0 }]) {
      const to = Math.min(end, cut.along - cut.half);
      if (to - from > .6) {
        const mid = (from + to) / 2, x = a.x + tx * mid - ty * inset, y = a.y + ty * mid + tx * inset, yaw = Math.atan2(ty, tx);
        if (civic) c.box(x, G + height / 2, y, to - from, height, depth, colour, 'solid', yaw);
        else buildHedge(c.bodies, x, G, y, to - from, height, depth, colour, yaw);
        if (civic) c.box(x, G + height + .04, y, to - from + .06, .08, depth + .1, '#e0d6bf', 'solid', yaw);
        c.rigid(x, y, () => { const solid = c.solid(x, y, to - from, depth); if (solid) solid.tall = height + .12; }, itemFrame(c.start + y, c.east + x, yaw));
      }
      from = Math.max(from, cut.along + cut.half);
    }
  }
}

// How high whatever stands on a lot reaches beside its party walls, above
// the pavement: a building's walls and its roof (a pitched roof's gable
// stands on the party wall), nothing for a garden, and no limit for a
// landmark, whose walls nothing is painted over. Kept from whenever a lot is
// first planned.
const lotTops = new Map();
export const VENUE_WALLS = { cinema: 13, music: 13, hotel: 9, firehouse: 9, postoffice: 12.5, donut: 5, campanile: 6, watertower: 5, docktower: 7 };
function lotTop(index) {
  if (!lotTops.has(index)) planLot({ east: 0, start: 0 }, cityLot(index));
  return lotTops.get(index);
}
// (a venue's is the height of its walls, so a wall standing over its grounds
// may be painted too; they were all left blank)
const topOf = b => b.kind === 'landmark' ? VENUE_WALLS[b.place.type] ?? Infinity : b.kind !== 'building' ? 0
  : baseHeight(b) + (b.tower ? b.setbackFloors : b.floors) * 3.6 + b.rise + .4;
// A party wall that stands well clear of the building next door is painted
// as city firewalls are, with an advert for one of the city's businesses on
// a panel of flat paint, or a mural of low-poly triangles in one palette's
// shades. Which walls, and what, by a hash of the building, never a stream.
// Only on the band of wall between the top of the neighbor's roof and the
// cornice. Far off it is one panel in its mean color.
const MURALS = [['#f3c47a', '#e0735b', '#6d4d86'], ['#a6dcd6', '#5fa0bf', '#355d8c'], ['#c3d98a', '#6fa25c', '#33614c'], ['#f6cbd8', '#c98ec7', '#6f69ad'], ['#f1e2a6', '#e39c4b', '#a8483f']];
const AD_PAINT = ['#e9e0c9', '#d8e0dc', '#e8d3c2', '#2f3f4a'];
const AD_SIGNS = [...new Set([...SIGNS_BY_USE.shop, ...SIGNS_BY_USE.works])].filter(sign => sign.aspect > 1.3 && sign.aspect < 6 && !sign.letters);
// Whether a party wall is painted, and the band it may have: { ad, bottom,
// ceiling } in meters above the pavement, or null
export function wallPainting(c, b, ring, i, top) {
  const pick = randomAt(b.seed >>> 8, 7460 + i, CITY.seed), band = pick > .5 ? null : bareBand(c, b, ring, i, top);
  return band && { ad: pick < .3, ...band, pick };
}
// The band of a party wall that stands clear of the lot next door, or null
// where it is too low or too short to have anything on it
function bareBand(c, b, ring, i, top) {
  const a = ring[i], q = ring[(i + 1) % ring.length], span = edgeLength(ring, i);
  if (span < 7) return null;
  // (the lot the wall looks onto, a pace out from its middle)
  const nx = (q.y - a.y) / span, ny = -(q.x - a.x) / span, probe = { x: c.east + (a.x + q.x) / 2 + nx * 1.2, y: c.start + (a.y + q.y) / 2 + ny * 1.2 };
  const across = blockPlots(b.lot.block).find(plot => plot.index !== b.lot.index && insidePolygon(probe, plot.polygon));
  // (and above the ground floor, whose stone base stands out from the wall)
  const bottom = Math.max((across ? lotTop(across.index) : 0) + .8, baseHeight(b) + .5), ceiling = top - .9;
  return ceiling - bottom < 3.2 ? null : { bottom, ceiling };
}
// One left unpainted has a few small high windows, as such walls do: a
// landing's or a bathroom's
function lotLineWindows(c, b, ring, i, top) {
  const band = bareBand(c, b, ring, i, top);
  if (!band) return;
  const f = edgeFacade(c, ring[i], ring[(i + 1) % ring.length]), count = Math.max(1, Math.round(f.span / 6.5));
  for (let k = 0; k < count; k++) for (let y = baseHeight(b) + 2.35; y + .8 < band.ceiling + .5; y += 3.6) if (y - .85 > band.bottom) {
    const offset = ((k + .5) / count - .5) * f.span;
    const kind = c.distant ? 'trim' : 'inlay';
    f.add(offset, G + y, .05, 1.4, 1.7, 0, '#d9ccb0', kind); f.add(offset, G + y, .08, 1.14, 1.44, 0, '#33474f', kind);
  }
}
function paintWall(c, b, ring, i, top) {
  const paint = wallPainting(c, b, ring, i, top);
  if (!paint) { lotLineWindows(c, b, ring, i, top); return; }
  const a = ring[i], q = ring[(i + 1) % ring.length], span = edgeLength(ring, i), { bottom, ceiling, pick } = paint;
  const f = edgeFacade(c, a, q), mid = (bottom + ceiling) / 2, room = ceiling - bottom, wide = span - 1.8;
  if (paint.ad) {
    const sign = AD_SIGNS[Math.floor(randomAt(b.seed >>> 4, 7461 + i, CITY.seed) * AD_SIGNS.length)];
    const h = Math.min(room - 1, 5.5, (wide - .9) / sign.aspect), w = h * sign.aspect;
    if (h < 1.5 || w < 4) return;
    if (c.distant) { f.add(0, G + mid, .06, w + .9, h + .9, 0, sign.mean, 'inlay'); c.farSign(f, f.position(0, G + mid, .075), w, h, sign.mean); return; }
    f.add(0, G + mid, .03, w + .9, h + .9, .06, AD_PAINT[Math.floor(pick * 40) % AD_PAINT.length]);
    const p = f.position(0, G + mid, .075);
    c.signFace('shop-signs', sign, p[0], p[1], -p[2], f.yaw, w, h, null);
    return;
  }
  // A mural: a grid of triangles over a panel, its inner corners jittered,
  // colored along a slant from one end of the palette to the other, in a frame
  const w = Math.min(wide, room * 2.4), h = Math.min(room - .4, w * .9), columns = Math.max(3, Math.round(w / 1.6)), rows = Math.max(2, Math.round(h / 1.6));
  const palette = MURALS[Math.floor(randomAt(b.seed >>> 4, 7462 + i, CITY.seed) * MURALS.length)].map(colour => new THREE.Color(colour));
  if (c.distant) { f.add(0, G + mid, .06, w, h, 0, palette[0].lerp(palette[2], .5).lerp(palette[1], .5), 'inlay'); return; }
  const slant = randomAt(b.seed >>> 4, 7463 + i, CITY.seed) * Math.PI, sx = Math.cos(slant), sy = Math.sin(slant), jitter = (k, salt) => randomAt(b.seed >>> 4, 7470 + k * 7 + salt + i * 1013, CITY.seed) - .5;
  const corner = (col, row) => {
    const inner = col > 0 && col < columns && row > 0 && row < rows, k = col * (rows + 1) + row;
    return { o: -w / 2 + (col + (inner ? jitter(k, 1) * .6 : 0)) * w / columns, y: mid - h / 2 + (row + (inner ? jitter(k, 2) * .6 : 0)) * h / rows };
  };
  const shade = new THREE.Color(), at = p => f.position(p.o, G + p.y, .06);
  const tri = (p, r, s, k) => {
    const cx = (p.o + r.o + s.o) / 3 / w, cy = (p.y + r.y + s.y - 3 * mid) / 3 / h, t = Math.max(0, Math.min(1, .5 + (cx * sx + cy * sy) * .95 + jitter(k, 3) * .18));
    if (t < .5) shade.copy(palette[0]).lerp(palette[1], t * 2); else shade.copy(palette[1]).lerp(palette[2], t * 2 - 1);
    shade.multiplyScalar(.94 + jitter(k, 4) * .12);
    const [pa, pb, pc] = [p, r, s].map(at);
    c.bodies.face(...pa, ...pb, ...pc, `#${shade.getHexString()}`);
  };
  for (let col = 0; col < columns; col++) for (let row = 0; row < rows; row++) {
    const p00 = corner(col, row), p10 = corner(col + 1, row), p11 = corner(col + 1, row + 1), p01 = corner(col, row + 1), k = col * rows + row;
    if ((col + row) % 2) { tri(p00, p10, p11, k * 2); tri(p00, p11, p01, k * 2 + 1); }
    else { tri(p00, p10, p01, k * 2); tri(p10, p11, p01, k * 2 + 1); }
  }
  const frame = '#e4dccb';
  for (const side of [-1, 1]) {
    f.add(side * (w / 2 + .06), G + mid, .04, .12, h + .24, .08, frame);
    f.add(0, G + mid + side * (h / 2 + .06), .04, w + .24, .12, .08, frame);
  }
}

// Close-range ironwork, chosen by the building's hash, never its stream.
const ESCAPE_DISTRICTS = new Set(['Old town', 'Warehouse district', 'Market district']), IRON = '#33383a';
function fireEscape(c, b, f, bottom, floors) {
  if (c.distant || floors < 3 || f.span < 8 || !['brick', 'loft'].includes(b.type) || !ESCAPE_DISTRICTS.has(b.district)) return;
  if (randomAt(b.seed >>> 6, 7490, CITY.seed) > .35) return;
  const { windows, spacing } = windowBays(b, f);
  if (windows.length < 2) return;
  // (the end of the front away from the door, the lobby or the upstairs sign)
  const end = b.variation % 2 ? 1 : -1, bay = windows.reduce((best, w) => end * w.offset > end * best.offset ? w : best);
  const width = Math.min(spacing - .3, 3.8), h = b.type === 'loft' ? 2.45 : 2.2, at = bay.offset;
  const levels = Array.from({ length: floors }, (_, k) => bottom + 1.7 + k * 3.6 - h / 2 - .3);
  if (levels.some(y => f.blocked(at, y + .6, width + .2, 1.4))) return;
  if (![-1, 0, 1].every(side => f.open(at + side * (width / 2 - .1), 1.16))) return;
  const slope = (o0, y0, o1, y1, outward, thickness) => {
    const p = f.position((o0 + o1) / 2, (y0 + y1) / 2, outward), run = o1 - o0, rise = y1 - y0;
    c.box(p[0], p[1], -p[2], Math.hypot(run, rise), thickness, .055, IRON, 'solid', f.yaw, Math.atan2(rise, run));
  };
  const tread = '#515956', ladderAt = at + end * (width / 2 - .38);
  levels.forEach((y, k) => {
    // A strip by the wall and an end landing leave the stairwell open.
    f.add(at, y, .22, width, .1, .34, IRON);
    if (k) {
      const arrival = k % 2 ? 1 : -1;
      f.add(at + arrival * (width / 2 - .325), y, .77, .65, .1, .76, IRON);
    } else {
      const left = at - width / 2, right = at + width / 2;
      for (const [a, b] of [[left, ladderAt - .28], [ladderAt + .28, right]]) {
        if (b > a) f.add((a + b) / 2, y, .77, b - a, .1, .76, IRON);
      }
    }
    for (const rail of [.12, 1]) f.add(at, y + rail, 1.12, width, .05, .05, IRON);
    const bars = Math.ceil(width / .55);
    for (let j = 0; j <= bars; j++) f.add(at - width / 2 + .025 + (width - .05) * j / bars, y + .55, 1.12, .035, .9, .035, IRON);
    for (const side of [-1, 1]) {
      const offset = at + side * (width / 2 - .025);
      f.add(offset, y + 1, .6, .05, .05, 1.1, IRON);
      f.add(offset, y + .55, .6, .035, .9, .035, IRON);
      f.add(offset, y + .5, .08, .055, 1, .055, IRON);
      f.add(offset, y - .3, .06, .12, .65, .12, IRON);
      const p = f.position(offset, y - .31, .55);
      c.box(p[0], p[1], -p[2], Math.hypot(.94, .5), .065, .065, IRON, 'solid', f.yaw - Math.PI / 2, Math.atan2(.5, .94));
    }
    const up = k % 2 ? -1 : 1;
    if (k < floors - 1) {
      const from = at - up * (width / 2 - .325), to = at + up * (width / 2 - .65), rise = levels[k + 1] - y;
      for (const out of [.46, 1.04]) {
        slope(from, y, to, y + rise, out, .11);
        slope(from, y + .88, to, y + rise + .88, out, .045);
        for (const t of [0, .5, 1]) f.add(from + (to - from) * t, y + rise * t + .44, out, .035, .88, .035, IRON);
      }
      const steps = 12, going = Math.abs(to - from) / steps;
      for (let j = 1; j <= steps; j++) f.add(from + (to - from) * (j - .5) / steps, y + rise * j / steps, .75, going + .025, .055, .64, tread);
    }
  });
  for (const side of [-1, 1]) f.add(ladderAt + side * .225, levels[0] - 1.05, .85, .045, 2, .06, IRON);
  for (let j = 0; j < 7; j++) f.add(ladderAt, levels[0] - .2 - j * .28, .85, .45, .045, .045, tread);
}

// The runs of walls round a ring that turn less than 30 degrees where they
// meet: for each wall in a run of two or more, where along the run it
// starts, how long the run is, and its walls in groups for bayLayout (each
// at least 3.6 m of front, so a short wall joins its neighbors)
export function facadeRuns(ring, facade, kind) {
  const n = ring.length, runs = new Array(n);
  const gentle = k => {
    const j = (k - 1 + n) % n, p = ring[j], q = ring[k], r = ring[(k + 1) % n];
    const turn = Math.abs(Math.atan2((q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x), (q.x - p.x) * (r.x - q.x) + (q.y - p.y) * (r.y - q.y)));
    return turn < .52 && facade(j) && facade(k) && kind(j) === kind(k);
  };
  let first = 0;
  while (first < n && gentle(first)) first++;
  if (first === n) return runs;
  for (let m = 0, k = first; m < n;) {
    const walls = [k];
    for (m++, k = (k + 1) % n; m < n && gentle(k); m++, k = (k + 1) % n) walls.push(k);
    if (walls.length < 2) continue;
    const length = walls.reduce((sum, w) => sum + edgeLength(ring, w), 0), groups = [];
    let from = 0, start = 0;
    for (const [i, w] of walls.entries()) {
      runs[w] = { from, length, groups };
      from += edgeLength(ring, w);
      const front = from - start - (start === 0 ? .9 : 0) - (i === walls.length - 1 ? .9 : 0);
      if (front >= 3.6 || i === walls.length - 1) { groups.push([start, from]); start = from; }
    }
    // (a short last group joins the one before it)
    const last = groups.at(-1);
    if (groups.length > 1 && last[1] - last[0] - .9 < 3.6) { groups.pop(); groups.at(-1)[1] = last[1]; }
  }
  return runs;
}

// For each wall of a run, how far the ring turns where it meets the wall
// before it and the one after it in the run: [start, end], null at an end of
// the run (and null for a wall in none)
export function runJoins(ring, runs) {
  const n = ring.length, turn = k => {
    const p = ring[(k - 1 + n) % n], q = ring[k % n], r = ring[(k + 1) % n];
    return Math.abs(Math.atan2((q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x), (q.x - p.x) * (r.x - q.x) + (q.y - p.y) * (r.y - q.y)));
  };
  return ring.map((p, i) => {
    const run = runs[i];
    return run ? [run.from > 1e-6 ? turn(i) : null, run.from + edgeLength(ring, i) < run.length - 1e-6 ? turn(i + 1) : null] : null;
  });
}

// How tall a building's ground floor is: a shed's loading bay, a house's
// story, or a block's tall shop or lobby floor
const baseHeight = b => b.type === 'warehouse' ? 4.8 : b.domestic ? 3.6 : 5.4;

// (a wall's front a step: a tower's was up to a millisecond here)
function* buildBuildingSteps(c, b) {
  const random = seededRandom(b.seed ^ 0x3c6ef372), bodies = c.bodies, ring = b.footprint, n = ring.length;
  const base = baseHeight(b), height = base + b.floors * 3.6, lower = b.setbackFloors, lowerTop = G + base + lower * 3.6;
  const centre = averagePoint(ring);
  c.features.buildings.push({ x: c.east + centre.x, s: c.start + centre.y, area: b.area, height, type: b.type, floors: b.floors, roofType: b.roofType, wall: b.wall });
  const solids = footprintSolids(c, ring, G + height);
  if (b.lawn) {
    const lot = b.lotLocal.map(p => [p.x, p.y]);
    grassArea(c, lot, LAWN, G + .05);
    // A tree or two in the garden, each no bigger than its room from the house.
    // (at every distance: a garden's trees came up all at once as its block was furnished)
    const walls = [...ring, ring[0]], edge = [...b.lotLocal, b.lotLocal[0]], trees = [];
    const wanted = Math.min(2, 1 + Math.floor((calcPolygonArea(b.lotLocal) - b.area) / 320));
    for (let i = 0; i < 24 && trees.length < wanted; i++) {
      const p = insidePoint(b.lotLocal, random);
      if (!p || insidePolygon(p, ring) || distanceToPolyline(p, edge) < 1.6 || trees.some(t => Math.hypot(t.x - p.x, t.y - p.y) < 5.5)) continue;
      // (a neighbor's wall may stand on the lot line)
      const room = Math.min(distanceToPolyline(p, walls), distanceToPolyline(p, edge) + .2);
      if (room < 2.2) continue;
      const size = Math.min(5 + random() * 3, treeRoom(room));
      c.tree(p.x, p.y, size);
      trees.push(p);
    }
  }
  // The body and its ground-floor band, and the courtyard inside a big block
  // (stone under shops, and under flats a darker course of the building's own walls)
  const baseColour = b.type === 'office' ? '#839b9e' : b.type === 'warehouse' ? '#8e8a7d' : b.shopfront || COMMERCIAL.has(b.type) ? '#a4a69b' : `#${new THREE.Color(b.wall).lerp(BASE_STONE, .45).getHexString()}`;
  const court = b.court, courts = court.length ? [court] : [];
  bodies.prism(ring, G, wallTop(c, lowerTop), b.wall);
  // (a house stands on a low stone plinth, a string course over its ground floor.
  // Far off their tops are left out: all but a hand's breadth is inside the walls)
  const plinth = offsetPolygon(ring, .08), courtPlinth = court.length ? offsetPolygon(court, -.08) : [], plinthTop = b.domestic ? .7 : base;
  if (plinth.length >= 3) { bodies.prism(plinth, G, G + plinthTop, baseColour); if (!c.distant) bodies.polygon(plinth, G + plinthTop, baseColour, null, true, courtPlinth.length >= 3 ? [courtPlinth] : courts); }
  if (b.domestic && plinth.length >= 3) { bodies.prism(plinth, G + base - .22, G + base, creamTrim); if (!c.distant) bodies.polygon(plinth, G + base, creamTrim); }
  if (court.length) {
    bodies.wall(ccw(court), lowerTop, G, b.wall, true);
    if (courtPlinth.length >= 3) bodies.wall(ccw(courtPlinth), G + base, G, baseColour, true);
    const floor = court.map(p => [p.x, p.y]);
    c.polygon(floor, G + .05, .06, LAWN); grassArea(c, floor, LAWN, G + .08);
    const garden = offsetPolygon(court, -3);
    for (let i = 0, placed = 0; i < 12 && placed < 2; i++) { const p = insidePoint(garden, random); if (p) { c.tree(p.x, p.y, 5 + random() * 3); placed++; } }
    let longest = 0;
    for (let i = 1; i < court.length; i++) if (edgeLength(court, i) > edgeLength(court, longest)) longest = i;
    for (let i = 0; i < court.length; i++) {
      const f = edgeFacade(c, court[(i + 1) % court.length], court[i]);
      f.street = true;
      if (f.span < 2.5) continue;
      f.foot = pierFoot(b, base, entrance({ ...b, shopfront: false }, f.span, i === longest));
      groundFloor(c, { ...b, shopfront: false }, f, base, i === longest, random);
      edgeWindows(c, b, f, G + base, lower, random);
      yield;
    }
  }
  // Facades, wall by wall: the longest street wall carries the door or the sign
  let primary = -1;
  for (let i = 0; i < n; i++) if (b.street[i] && (primary < 0 || edgeLength(ring, i) > edgeLength(ring, primary))) primary = i;
  // A corner business also names its other street, once. Small bevels and
  // the almost parallel segments of a curved frontage are not extra shops.
  let secondary = -1;
  if (b.shopfront && primary >= 0) {
    const front = edgeFacade(c, ring[primary], ring[(primary + 1) % n]);
    for (let i = 0; i < n; i++) {
      if (!b.street[i] || i === primary || edgeLength(ring, i) < Math.max(6, front.span * .35)) continue;
      const f = edgeFacade(c, ring[i], ring[(i + 1) % n]);
      if (f.normal.x * front.normal.x + f.normal.y * front.normal.y > .8) continue;
      if (secondary < 0 || f.span > edgeLength(ring, secondary)) secondary = i;
    }
  }
  // Windowed walls of the same kind that meet at gentle bends, the segments
  // of a curved front, share one run of bays (see bayLayout)
  // (however short: a street's curve is drawn in 2 m chords, and a curved
  // corner of a tower left out as short walls stood blank all the way up)
  const runs = facadeRuns(ring, k => b.windows[k], k => b.street[k]), joins = runJoins(ring, runs);
  // (what a sign standing out from a wall has to keep clear of, of the
  // block's lots those near this one: worked out for the first sign that asks)
  let around = null;
  const plots = () => around ??= c.distant ? [] : [ring, ...(b.lot?.index === undefined ? [] : neighboursOf(b.lot, b.lot.polygon, 5).map(plot => local(plot.polygon, c)))];
  for (let i = 0; i < n; i++) {
    const f = edgeFacade(c, ring[i], ring[(i + 1) % n]), run = runs[i];
    f.plots = plots;
    f.street = b.street[i];
    f.run = run;
    f.joins = joins[i];
    f.shopSign = i === secondary;
    if (f.span < 2.5 && !run) continue;
    f.foot = pierFoot(b, base, f.street ? entrance(b, f.span, i === primary, run) : null);
    if (f.street) groundFloor(c, b, f, base, i === primary, random);
    else if (b.windows[i] && (b.type === 'office' || b.type === 'atrium')) groundFloor(c, { ...b, shopfront: false }, f, base, false, random);
    if (i === primary && b.signs?.upstairs && b.windows[i]) upstairsSign(c, f, b.signs.upstairs, windowBays(b, f), b.variation % 2 ? -1 : 1, G + base, lowerTop);
    // (a detached house's ground floor is a story like the others, windowed
    // round its garden)
    const garden = b.domestic && b.lawn && !f.street;
    // (a deep building's back has a stream of its own: its windows came later,
    // and the others keep theirs)
    f.gaps = b.gaps?.[i];
    const later = b.back?.[i] || f.gaps;
    f.plain = Boolean(later || (!f.street && !garden && !b.party[i]));
    if ((b.windows[i] || f.gaps) && (garden || lower)) edgeWindows(c, b, f, garden ? G : G + base, garden ? lower + 1 : lower, later ? seededRandom((b.seed ^ Math.imul(i + 1, 0x2f6b1d35)) >>> 0) : random);
    if ((b.windows[i] || f.gaps) && !f.street && !garden) backDoors(c, b, f, base);
    if (i === primary && b.windows[i]) fireEscape(c, b, f, G + base, lower);
    yield;
  }
  if (b.lawn && !c.distant) frontGarden(c, b, ring, primary, random, runs);
  // (a party wall standing clear of the house next door: see paintWall)
  if (b.lot?.index !== undefined) for (let i = 0; i < n; i++) if (!b.street[i] && !b.windows[i] && !b.gaps[i]) paintWall(c, b, ring, i, lowerTop - G);
  yield;
  yield* buildTopSteps(c, b, { ring, lowerTop, height, primary, solids, courts, random, runs });
}

// A lot with no room for a building. Where the houses have gardens it is one
// more lawn; in the built-up districts (most often the sharp wedge where two
// streets meet at a slant) it is laid out as a little public garden, as the
// planted islands are: a lawn inside a paved rim, with trees sized to it.
const GARDEN_RIM = 1.4;
export function buildGarden(c, lot) {
  const random = seededRandom(lot.seed ^ 0x2545f491), district = cityStyleDistrict(lot.centre.y, lot.centre.x);
  const polygon = local(ccw(dedupePolygon(lot.polygon)), c), points = polygon.map(p => [p.x, p.y]);
  const planted = (INSETS[district] ?? INSETS.Midtown).lawn ? [] : offsetPolygon(polygon, -GARDEN_RIM);
  const lawn = planted.length >= 3 && calcPolygonArea(planted) > 12 && isSimple(planted) ? planted : null;
  if (lawn) c.polygon(points, G + .03, .04, '#bdb5a2');
  const turf = (lawn ?? polygon).map(p => [p.x, p.y]);
  c.polygon(turf, G + .05, .06, LAWN);
  grassArea(c, turf, LAWN, G + .08);
  const bed = lawn ?? polygon, edge = [...bed, bed[0]], count = Math.max(1, Math.min(5, Math.floor(calcPolygonArea(bed) / 150))), trees = [];
  for (let i = 0; i < 30 && trees.length < count; i++) {
    const p = insidePoint(bed, random);
    if (!p || trees.some(t => Math.hypot(t.x - p.x, t.y - p.y) < 6)) continue;
    const room = distanceToPolyline(p, edge);
    if (room < (lawn ? 1.4 : 2.2)) continue;
    // (as big as the garden, or where a neighbor's wall may stand on the lot line, as that allows)
    c.tree(p.x, p.y, Math.min(6 + random() * 3, 3.5 + room * 1.6, treeRoom(room + (lawn ? GARDEN_RIM : 0)))); trees.push(p);
  }
}

// One lot per step, all planned before any is built. Planning a busy cell's
// lots in one step took 2-3 ms here, so 10-15 ms on a phone.
export function* buildCityBuildingSteps(c) {
  const plan = [];
  for (const lot of c.lots) { plan.push(planLot(c, lot)); yield; }
  for (const b of plan) {
    if (b.kind === 'landmark') { if (!(yield* c.structureSteps(0, 0, buildLandmarkSteps(c, b.lot, b.place)))) buildGarden(c, b.lot); }
    else if (b.kind === 'building') yield* c.structureSteps(0, 0, buildBuildingSteps(c, b));
    else if (b.kind === 'garden') buildGarden(c, b.lot);
    yield;
  }
}

