import { CITY, SIDEWALK, QUAY, PolygonIndex } from './city.js';
import { ROAD_LEVEL, PAVEMENT_LEVEL, WATER_LEVEL, DECK_UNDERSIDE, waterAt, onRoadAt, surfaceAt } from './city-route.js';
import { junctionGeometry, CROSSWALK, stopLineDistance } from './junction-geometry.js';
import { junctionControls } from '../city-junctions.js';
import { cityMedians, MEDIAN_KERB, slicePolyline } from './city-medians.js';
import { cityParks, pondShore, circle, SQUARE_WALK } from './city-parks.js';
import { parkSurfaces } from './city-park-surfaces.js';
import { randomAt } from './route.js';
import { offsetPolyline, offsetPolygon, offsetPolygonMapped, insidePolygon, polygonBounds, signedArea, distanceToPolyline, SURELY } from '../mapgen/polygon-util.js';
import { cityPlaces } from '../city-exploration.js';
import { TALL_PLACES } from './city-places.js';
import { exitDistance } from './city-building-parts.js';
import { islandFor } from './city-islands.js';
import { yardParking, yardDrive, blockGround, yardPaving, YARD_BAY, YARD_LEVEL } from './city-yards.js';
import { yardPlan } from './city-yard-plans.js';
import { difference, grow, region, solids, union } from '../mapgen/booleans.js';
import { onJumpQuay } from './city-jumps.js';
import { reserved } from '../mapgen/road-hierarchy.js';
import { simplify } from '../mapgen/simplify.js';

// The streets as the city draws them: asphalt, paint, pavements, quays and
// bridges (what stands on them is placed in street-furniture.js). Everything
// here is laid out from the same few models: the road center lines and their
// profiles, the curbs (block pavements with rounded corners), the junction
// geometry and the quays. So a crosswalk starts where the curb corner ends,
// and the stop line lies behind it.

// A parking bay's length along the curb (its width is the profile's: 2.2 m)
export const PARKING_BAY = 5.6;
export const COLOURS = {
  road: '#666c70', marking: '#d8bd80', line: '#d7d8c9', stripe: '#deddd0', stop: '#e1dfce',
  pavement: '#acafa8', kerb: '#9a9d98', kerbstone: '#c6c7bf', lawn: '#79a05a', median: '#779757', medianKerb: '#c3bfab',
  quay: '#b3aea0', land: '#8e9b6a', path: '#b9ad8e', plaza: '#c2b9a3', flags: '#b1a78f', coping: '#c9c1ad', crossing: '#9c9e97',
  deck: '#8f8b80', deckUnder: '#6f6b63', pier: '#7d7a72', cap: '#d6cfbd', timber: '#a37758', iron: '#3d4246',
};
// The asphalt's faces are white: the road material's own color makes the
// road, and rain darkens it (see setWetness). What is set in it is a shade
// of that, so it darkens with it.
const ASPHALT = '#ffffff';
// A park pond's water, a little below its lawn and clear of the ground under
// it however its waves move
export const POND_LEVEL = ROAD_LEVEL + .08;

// Points every `step` meters along a polyline, with the unit tangent
export function alongPolyline(points, step, offset = 0) {
  const out = [];
  let travelled = 0, next = offset;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1], dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
    if (length < 1e-9) continue;
    const tx = dx / length, ty = dy / length;
    while (next <= travelled + length) {
      const d = next - travelled;
      out.push({ x: a.x + tx * d, y: a.y + ty * d, tx, ty, distance: next, segment: i });
      next += step;
    }
    travelled += length;
  }
  return out;
}
// The point `distance` along a polyline, with the unit tangent (null off either end)
export function pointAlong(points, distance) {
  let travelled = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1], dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
    if (length < 1e-9) continue;
    if (distance < travelled) return null;
    if (distance <= travelled + length) {
      const t = (distance - travelled) / length;
      return { x: a.x + dx * t, y: a.y + dy * t, tx: dx / length, ty: dy / length, distance, segment: i };
    }
    travelled += length;
  }
  return null;
}
// Things by the 40 m squares of the map they reach into, for asking a point
// only about those near it: thousands of spots are tried against every
// driveway, doorway, bus stop, and crosswalk of the city
const NOTHING = [], squareKey = (cx, cy) => cx * 65536 + cy;
export class Squares {
  #cells = new Map();
  add(x, y, reach, item) {
    for (let cx = Math.floor((x - reach) / 40); cx <= Math.floor((x + reach) / 40); cx++) for (let cy = Math.floor((y - reach) / 40); cy <= Math.floor((y + reach) / 40); cy++) {
      const key = squareKey(cx, cy), cell = this.#cells.get(key);
      if (cell) cell.push(item); else this.#cells.set(key, [item]);
    }
  }
  at(x, y) { return this.#cells.get(squareKey(Math.floor(x / 40), Math.floor(y / 40))) ?? NOTHING; }
}
export const polylineLength = points => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);

// Where a street's own markings may run: from beyond the crosswalk at one end
// to beyond the crosswalk at the other.
export function markedSpan(edge, geometry) {
  const end = id => { const clear = geometry.get(id)?.approaches.get(edge)?.clear; return clear === undefined ? 2 : clear + CROSSWALK + 1.2; };
  return [end(edge.a), edge.length - end(edge.b)];
}

// The way out behind each venue that is a way through its block (an old town
// gate), as the approach to a front: from the middle of its back to the curb
export const waysThrough = () => cityPlaces().filter(p => TALL_PLACES[p.type]?.through).map(({ footprint: f, polygon }) => {
  const back = { x: f.centre.x + f.nx * f.depth / 2, y: f.centre.y + f.ny * f.depth / 2 };
  return { ...f, front: back, nx: -f.nx, ny: -f.ny, reach: exitDistance(back, f.nx, f.ny, polygon) + SIDEWALK + 3 };
});

// Parking paint and parked cars share the openings in the curb. These
// rectangles are built once; they do not change the road or navigation.
let parkingOpenings = null;
export function parkingGaps() {
  if (parkingOpenings) return parkingOpenings;
  const index = new PolygonIndex(), gaps = [];
  const add = (x, y, tx, ty, width, into, out) => {
    const at = (along, depth) => ({ x: x + tx * along - ty * depth, y: y + ty * along + tx * depth });
    const polygon = [at(-width / 2, -out), at(width / 2, -out), at(width / 2, into), at(-width / 2, into)];
    gaps.push({ polygon, bounds: polygonBounds(polygon) }); index.add(polygon, true);
  };
  for (const block of CITY.blocks) {
    const d = yardDrive(block.index);
    if (d) add(d.mouth.x, d.mouth.y, d.tx, d.ty, d.width + 1.2, 1, SIDEWALK + 5);
  }
  // Crossings at every park gate span both sides of the road, including
  // gates other than the park's named passenger destination.
  for (const layout of CITY.parkLayouts ?? []) for (const gate of layout.gates) {
    const dx = gate.x - gate.street.x, dy = gate.y - gate.street.y, length = Math.hypot(dx, dy);
    if (length < 1) continue;
    add(gate.street.x, gate.street.y, dy / length, -dx / length, CROSSWALK + 2, gate.profile.halfWidth + 1, gate.profile.halfWidth + 1);
  }
  // A square's smaller walks also reach its surrounding streets. Reserve
  // just their own curb, rather than an empty circle across the whole road.
  for (const { park, walks } of cityParks()) if (park.square) for (const walk of walks) {
    if (walk.length < 2 || Math.hypot(walk[0].x - walk.at(-1).x, walk[0].y - walk.at(-1).y) < .1) continue;
    for (const end of [0, walk.length - 1]) {
      const p = walk[end];
      if (distanceToPolyline(p, [...park.lawn, park.lawn[0]]) > 1) continue;
      const road = CITY.roadIndex.nearest(p.x, p.y, 24, (s, d) => s.road.kind === 'path' ? Infinity : d);
      if (!road?.road.profile.parking) continue;
      const dx = p.x - road.x, dy = p.y - road.y, length = Math.hypot(dx, dy);
      if (length < 1) continue;
      add(p.x, p.y, dy / length, -dx / length, SQUARE_WALK * 2 + 2, 1, Math.max(0, length - road.road.profile.parking + .3));
    }
  }
  for (const p of cityPlaces()) if (p.footprint) {
    const f = p.footprint, service = p.type === 'depot' || p.type === 'firehouse';
    const reach = -((p.entrance.u - f.front.x) * f.nx + (p.entrance.s - f.front.y) * f.ny);
    add(f.front.x, f.front.y, f.tx, f.ty, service ? f.width + 2 : 7, 1, Math.max(0, reach));
  }
  for (const { front, tx, ty, reach } of waysThrough()) add(front.x, front.y, -tx, -ty, 7, 1, reach);
  parkingOpenings = { gaps, index };
  return parkingOpenings;
}

// Clip the full painted width, including ticks, so no thin line remains
// through a crossing. Bounds reject almost every opening before clipping.
export function clearParkingMark(polygon, gaps = parkingGaps().gaps) {
  const b = polygonBounds(polygon);
  const nearby = gaps.filter(({ bounds: q }) => q.minX <= b.maxX && q.maxX >= b.minX && q.minY <= b.maxY && q.maxY >= b.minY);
  return nearby.length ? difference(solids([polygon]), solids(nearby.map(g => g.polygon))) : [{ outer: polygon, holes: [] }];
}
// A point on an approach `distance` from its junction node, with the unit
// direction away from the node and the arriving driver's right-hand normal.
export function approachPoint(nav, edge, node, distance) {
  const away = edge.a === node.id ? 1 : -1, p = nav.pose(edge, distance, away);
  return { x: p.u, y: p.s, tx: p.tx, ty: p.ty, rx: -p.ty, ry: p.tx };
}

// A crosswalk where a road leaves a junction, as its stripes span it,
// wherever the junction's control marks one (see city-junctions.js: at a
// signal, wherever traffic stops, and downtown across the quieter streets; a
// link inside a junction complex has none). Two junctions a few meters apart
// can lay two crosswalks over each other: the one across the narrower road
// gives way.
const crosswalkCache = new WeakMap(), CONTROL_RANK = { signal: 3, stop: 2, yield: 1, priority: 0 };
export function cityCrosswalks(nav) {
  if (crosswalkCache.has(nav)) return crosswalkCache.get(nav);
  const geometry = junctionGeometry(nav), controls = junctionControls(nav), all = [];
  for (const [node, control] of controls) {
    const shape = geometry.get(node.id);
    for (const [edge, approach] of control.approaches) {
      const arm = shape.approaches.get(edge), halfWidth = edge.profile.halfWidth;
      if (arm.link || !approach.crosswalk) continue;
      const near = approachPoint(nav, edge, node, arm.clear + .2), far = approachPoint(nav, edge, node, arm.clear + CROSSWALK);
      const at = (p, across) => ({ x: p.x + p.rx * across, y: p.y + p.ry * across });
      // (across the carriageway, curb to curb)
      const left = -halfWidth + .8, right = halfWidth - .5;
      all.push({ node, edge, near, far, halfWidth, left, right, rank: CONTROL_RANK[approach.kind] ?? 0, outline: [at(near, left), at(near, right), at(far, right), at(far, left)] });
    }
  }
  // A street short enough that the crosswalks at its two ends all but meet
  // keeps one: the one where its traffic has to stop
  const byEdge = new Map();
  for (const walk of all) { if (!byEdge.has(walk.edge)) byEdge.set(walk.edge, []); byEdge.get(walk.edge).push(walk); }
  const middle = walk => ({ x: (walk.near.x + walk.far.x) / 2, y: (walk.near.y + walk.far.y) / 2 });
  for (const pair of byEdge.values()) {
    if (pair.length !== 2) continue;
    const [a, b] = pair, ma = middle(a), mb = middle(b);
    if (Math.hypot(ma.x - mb.x, ma.y - mb.y) >= CROSSWALK + 5) continue;
    const lesser = a.rank !== b.rank ? (a.rank < b.rank ? a : b) : a.node.id > b.node.id ? a : b;
    all.splice(all.indexOf(lesser), 1);
  }
  all.sort((a, b) => b.halfWidth - a.halfWidth || a.edge.id - b.edge.id || a.node.id - b.node.id);
  const kept = [], cells = new Map();
  for (const walk of all) {
    const c = walk.outline[0], cx = Math.floor(c.x / 40), cy = Math.floor(c.y / 40);
    let clear = true;
    for (let dx = -1; dx <= 1 && clear; dx++) for (let dy = -1; dy <= 1 && clear; dy++) {
      for (const other of cells.get(`${cx + dx},${cy + dy}`) ?? []) if (convexOverlap(other.outline, walk.outline, .3)) { clear = false; break; }
    }
    if (!clear) continue;
    kept.push(walk);
    const key = `${cx},${cy}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(walk);
  }
  crosswalkCache.set(nav, kept);
  return kept;
}
// Whether two convex polygons overlap by more than `margin` (separating axes)
export function convexOverlap(a, b, margin = 0) {
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], length = Math.hypot(q.x - p.x, q.y - p.y);
    if (length < 1e-9) continue;
    const ax = -(q.y - p.y) / length, ay = (q.x - p.x) / length;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const v of a) { const d = v.x * ax + v.y * ay; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const v of b) { const d = v.x * ax + v.y * ay; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (a1 < b0 + margin || b1 < a0 + margin) return false;
  }
  return true;
}

// Roads, markings, junctions, pavements, parks and water, into the static
// surfaces: ground (vertex colored), roads (the road material, which rain
// darkens), paths, water and walls.
// How far the open sea is drawn beyond the city's waters (m)
export const OPEN_SEA = 9000;
export function buildStreetSurfaces({ ground, roads, paths, water, walls }, nav, bridges) {
  const geometry = junctionGeometry(nav), controls = junctionControls(nav);
  // The island under everything
  for (const piece of CITY.land) ground.polygon(piece.outer, ROAD_LEVEL - .06, COLOURS.land, null, true, piece.holes);
  // Carriageways, and the corners the rounded curbs hand back to them
  const parkPaths = CITY.roads.filter(road => road.kind === 'path');
  // (the asphalt runs out to the road's reserve, under its curbs: a block
  // whose curb will not fit the carriageway as drawn stands on the reserve
  // line, and the strip between showed as bare ground)
  for (const road of CITY.roads) if (road.kind !== 'path') roads.ribbon(road.points, reserved(road.profile), ROAD_LEVEL, ASPHALT);
  for (const patch of CITY.cornerPatches) roads.polygon(patch, ROAD_LEVEL, ASPHALT);
  roadFittings(roads, nav, geometry);
  // Markings along each street between its junctions: lanes down a
  // boulevard, a double center line down an avenue, a dashed one down a
  // collector, and none on a local street
  const markings = ground;
  const dashed = (line, every, length, width, colour, offset = 0) => {
    for (const p of alongPolyline(line, every, offset)) {
      const dash = slicePolyline(line, p.distance, p.distance + length);
      if (dash.length > 1) markings.ribbon(dash, width, ROAD_LEVEL + .012, colour);
    }
  };
  for (const edge of nav.edges) {
    if (edge.kind === 'path') continue;
    const profile = edge.profile, [from, to] = markedSpan(edge, geometry);
    if (to - from < 4) continue;
    const span = slicePolyline(edge.points, from, to);
    // Two lanes each way (a boulevard's either side of its median, an
    // avenue's either side of its center line) have a dashed line between
    // them, and a road with room outside its lanes a line along each edge
    for (const side of [-1, 1]) {
      if (profile.divider) dashed(offsetPolyline(span, side * profile.divider), 9, 4.5, .11, COLOURS.line, 2);
      if (profile.edge) markings.ribbon(offsetPolyline(span, side * profile.edge), .12, ROAD_LEVEL + .012, COLOURS.line);
    }
    if (profile.centre === 'double') for (const side of [-1, 1]) markings.ribbon(offsetPolyline(span, side * .16), .11, ROAD_LEVEL + .012, COLOURS.marking);
    else if (profile.centre === 'dashed') dashed(span, 9, 3.5, .12, COLOURS.marking, 2.5);
    if (profile.parking) {
      // Parking bays along both curbs: a line along their outside, and a tick between bays
      // (of the openings, only those near this street are asked about: its paint reaches no further out than this)
      const b = polygonBounds(span), out = profile.halfWidth * 3 + 1;
      const gaps = parkingGaps().gaps.filter(({ bounds: q }) => q.minX <= b.maxX + out && q.maxX >= b.minX - out && q.minY <= b.maxY + out && q.maxY >= b.minY - out);
      const paint = polygon => {
        for (const p of clearParkingMark(polygon, gaps)) markings.polygon(p.outer, ROAD_LEVEL + .012, COLOURS.line, null, true, p.holes);
      };
      for (const side of [-1, 1]) {
        const line = offsetPolyline(span, side * profile.parking), left = offsetPolyline(line, .07), right = offsetPolyline(line, -.07);
        for (let i = 0; i < line.length - 1; i++) paint([left[i], right[i], right[i + 1], left[i + 1]]);
        for (const p of alongPolyline(span, PARKING_BAY, PARKING_BAY / 2)) {
          const nx = -p.ty * side, ny = p.tx * side, a = profile.parking, b = profile.halfWidth - .3;
          paint([{ x: p.x + nx * a - p.tx * .05, y: p.y + ny * a - p.ty * .05 }, { x: p.x + nx * b - p.tx * .05, y: p.y + ny * b - p.ty * .05 },
            { x: p.x + nx * b + p.tx * .05, y: p.y + ny * b + p.ty * .05 }, { x: p.x + nx * a + p.tx * .05, y: p.y + ny * a + p.ty * .05 }]);
        }
      }
    }
  }
  // Raised medians down the boulevards and the ring's parkway, curbed, with
  // grass on land and stone across the bridges (see city-medians.js)
  for (const median of cityMedians(nav).list) {
    const top = ROAD_LEVEL + MEDIAN_KERB;
    ground.polygon(median.polygon, top, COLOURS.medianKerb);
    for (const lawn of median.lawns) ground.polygon(lawn.outer, top + .015, COLOURS.median, null, true, lawn.holes);
    ground.wall(clockwise(median.polygon), top, ROAD_LEVEL - .02, COLOURS.medianKerb, true);
  }
  // Crosswalks where each road leaves a junction, stop lines behind them
  for (const { near, far, left, right } of cityCrosswalks(nav)) {
    const at = (p, across) => ({ x: p.x + p.rx * across, y: p.y + p.ry * across });
    for (let across = left; across < right; across += 1.6) {
      markings.polygon([at(near, across), at(near, across + .85), at(far, across + .85), at(far, across)], ROAD_LEVEL + .014, COLOURS.stripe);
    }
  }
  // (a stop line or a row of teeth that would fall on a crosswalk, where two
  // junctions are close, is left out: the crosswalk marks where to stop)
  // (only a crosswalk whose bounds reach the mark's can: two convex outlines
  // apart are apart along some edge's normal)
  const crosswalks = new Squares();
  for (const { outline } of cityCrosswalks(nav)) {
    const b = polygonBounds(outline);
    // (reached from any corner of a mark, none over 20 m across)
    crosswalks.add((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, Math.max(b.maxX - b.minX, b.maxY - b.minY) / 2 + 20, { outline, bounds: b });
  }
  const onCrosswalk = mark => {
    const b = polygonBounds(mark);
    return crosswalks.at(mark[0].x, mark[0].y).some(({ outline, bounds: q }) => q.minX <= b.maxX && q.maxX >= b.minX && q.minY <= b.maxY && q.maxY >= b.minY
      && convexOverlap(outline, mark, .02));
  };
  for (const [node, control] of controls) {
    const shape = geometry.get(node.id);
    for (const [edge, approach] of control.approaches) {
      const arm = shape.approaches.get(edge), halfWidth = edge.profile.halfWidth;
      if (arm.link || approach.kind === 'priority') continue;
      const at = (p, across) => ({ x: p.x + p.rx * across, y: p.y + p.ry * across });
      // (the teeth to the curb, or the line of the parking bays)
      const inner = edge.profile.median ? edge.profile.median + .2 : .25, outer = edge.profile.parking ? edge.profile.parking - .2 : halfWidth - .4;
      if (approach.kind === 'yield') {
        // A row of teeth across the lane, pointing at the driver who gives way
        const base = approachPoint(nav, edge, node, stopLineDistance(arm.clear) - .3), tip = approachPoint(nav, edge, node, stopLineDistance(arm.clear) + .6);
        const teeth = [];
        for (let across = inner + .15; across + .55 <= outer; across += .85) teeth.push([at(base, across), at(base, across + .55), at(tip, across + .275)]);
        if (!teeth.some(onCrosswalk)) for (const tooth of teeth) markings.polygon(tooth, ROAD_LEVEL + .014, COLOURS.stop);
        continue;
      }
      const line = approachPoint(nav, edge, node, stopLineDistance(arm.clear) - .2), back = approachPoint(nav, edge, node, stopLineDistance(arm.clear) + .25);
      const stop = [at(line, inner), at(line, halfWidth - .4), at(back, halfWidth - .4), at(back, inner)];
      if (!onCrosswalk(stop)) markings.polygon(stop, ROAD_LEVEL + .014, COLOURS.stop);
    }
  }
  // A zebra crossing over the street at each park gate (a median stops either side of it)
  for (const layout of CITY.parkLayouts ?? []) for (const gate of layout.gates) {
    const { street, profile } = gate, nx = gate.x - street.x, ny = gate.y - street.y, length = Math.hypot(nx, ny);
    if (length < 1) continue;
    const n = { x: nx / length, y: ny / length }, t = { x: -n.y, y: n.x }, half = CROSSWALK / 2;
    const at = (across, along) => ({ x: street.x + n.x * across + t.x * along, y: street.y + n.y * across + t.y * along });
    for (let across = -profile.halfWidth + .8; across < profile.halfWidth - .5; across += 1.6) {
      markings.polygon([at(across, -half), at(across + .85, -half), at(across + .85, half), at(across, half)], ROAD_LEVEL + .014, COLOURS.stripe);
    }
  }
  // Pavements with curbs, the parks and squares, and the ground inside each block
  for (const block of CITY.blocks) {
    if (block.kerb.length < 3) continue;
    kerbed(ground, block.kerb, COLOURS.pavement);
    // A block with no lot is a planted island
    const island = islandFor(block.index);
    if (island) { ground.polygon(island.lawn, PAVEMENT_LEVEL + .02, COLOURS.lawn); continue; }
    if (block.park || block.inner.length < 3) continue;
    ground.polygon(block.inner, PAVEMENT_LEVEL + .02, blockGround(block));
    // The yard inside it (see city-yard-plans.js), with a face down its edge
    const plan = yardPlan(block.index);
    if (plan) {
      for (const piece of plan.ground) ground.polygon(piece.outer, YARD_LEVEL, piece.colour, null, true, piece.holes);
      for (const { ring, colour } of plan.rims) slabEdges(ground, { outer: ring }, YARD_LEVEL, colour);
    }
    // The driveway into a car park, paved as its yard is, and a dropped curb
    // across the pavement at its mouth
    const drive = yardDrive(block.index);
    if (drive) {
      ground.polygon(drive.polygon, PAVEMENT_LEVEL + .035, yardPaving(block));
      if (drive.crossing) ground.polygon(drive.crossing, PAVEMENT_LEVEL + .01, COLOURS.crossing);
      // (and the driveway's edges, where it meets the pavement and the lot:
      // a face along the whole mouth stood alone where a slanting lot line
      // narrows the drive)
      slabEdges(ground, { outer: drive.polygon }, PAVEMENT_LEVEL + .035, yardPaving(block));
    }
    // A car park's bays, lined out down each side
    for (const bay of yardParking(block)) for (const side of [-1, 1]) {
      const cx = bay.x + bay.ux * side * YARD_BAY.width / 2, cy = bay.y + bay.uy * side * YARD_BAY.width / 2, along = YARD_BAY.depth / 2 - .3;
      markings.polygon([
        { x: cx - bay.ux * .05 - bay.vx * along, y: cy - bay.uy * .05 - bay.vy * along }, { x: cx + bay.ux * .05 - bay.vx * along, y: cy + bay.uy * .05 - bay.vy * along },
        { x: cx + bay.ux * .05 + bay.vx * along, y: cy + bay.uy * .05 + bay.vy * along }, { x: cx - bay.ux * .05 + bay.vx * along, y: cy - bay.uy * .05 + bay.vy * along },
      ], YARD_LEVEL + .01, COLOURS.line);
    }
  }
  for (const entry of cityParks()) {
    const park = entry.park, holes = entry.pond ? [pondShore(entry.pond)] : [];
    if (park.kerb.length >= 3 && !park.square) {
      kerbed(ground, park.kerb, COLOURS.pavement, holes);
    }
    const paved = entry.paved;
    if (park.lawn.length >= 3) ground.polygon(park.lawn, PAVEMENT_LEVEL + .02, paved ? COLOURS.plaza : COLOURS.lawn, null, true, holes);
    // A paved square's lawns
    for (const panel of entry.panels) ground.polygon(panel.outer, PAVEMENT_LEVEL + .03, COLOURS.lawn, null, true, panel.holes);
    // One joined network, flush at its junctions and clipped across its full
    // width at the street. Quiet stone edging only where paving meets lawn.
    const paving = parkSurfaces(entry, parkPaths, promenadeRibs(entry));
    for (const [pieces, colour] of [[paving.walks, paved ? COLOURS.flags : COLOURS.path], [paving.ribs, COLOURS.flags],
      [paving.plaza, paved ? COLOURS.flags : COLOURS.plaza], [paving.inlay, paved ? COLOURS.cap : COLOURS.flags], [paving.edging, COLOURS.coping]]) {
      for (const piece of pieces) {
        paths.polygon(piece.outer, PAVEMENT_LEVEL + .035, colour, null, true, piece.holes);
        slabEdges(paths, piece, PAVEMENT_LEVEL + .035, colour);
      }
    }
    // A pond: water a little below the lawn, inside a low stone coping
    if (entry.pond) {
      const shore = pondShore(entry.pond), ccw = signedArea(shore) > 0 ? shore : shore.slice().reverse(), top = PAVEMENT_LEVEL + .3;
      // (each line round it closed, and mitered where it closes as everywhere else)
      const around = d => offsetPolyline([ccw.at(-1), ...ccw, ccw[0], ccw[1]], d).slice(1, -1), inner = around(.03), outer = around(-.73);
      water.polygon(shore, POND_LEVEL, '#3f7f86', () => [1, 0]);
      walls.wallRight(around(0).reverse(), top, POND_LEVEL - .4, COLOURS.coping);
      for (let i = 0; i < ccw.length; i++) { walls.flat(inner[i], outer[i], outer[i + 1], top, COLOURS.coping); walls.flat(inner[i], outer[i + 1], inner[i + 1], top, COLOURS.coping); }
      // (and its outer face, down to the lawn)
      walls.wallRight(outer, top, PAVEMENT_LEVEL, COLOURS.coping);
    }
  }
  // Quays, promenades and the bridges' footways that carry them on: raised,
  // with a curb round them (under the wall's coping, along the water). They
  // run into one another, so as one: each on its own, one's curbstones lay
  // in the next one's paving. (And stepped in by Clipper: where two meet there
  // are notches too narrow for a curb to turn round in)
  const raised = region(union(solids([...CITY.quays, ...bridges.flatMap(bridge => bridge.footways)].map(walk => walk.polygon)))), paving = grow(raised, -KERBSTONE);
  for (const [pieces, colour] of [[paving, COLOURS.quay], [difference(raised, region(paving)), COLOURS.kerbstone]]) for (const piece of pieces) ground.polygon(piece.outer, PAVEMENT_LEVEL, colour, null, true, piece.holes);
  for (const ring of raised) ground.wall(ring.slice().reverse(), PAVEMENT_LEVEL, ROAD_LEVEL - .02, COLOURS.kerb, true);
  // Water and the quay walls that hold the city above it
  const riverCentre = CITY.riverCentre;
  const flowAt = (x, y) => {
    if (!riverCentre) return [1, 0];
    let best = 0, bestDistance = Infinity;
    for (let i = 0; i < riverCentre.length - 1; i += 2) {
      const dx = riverCentre[i].x - x, dy = riverCentre[i].y - y;
      if (dx * dx + dy * dy > bestDistance * bestDistance * SURELY) continue;
      const d = Math.hypot(dx, dy); if (d < bestDistance) { bestDistance = d; best = i; }
    }
    const a = riverCentre[best], b = riverCentre[Math.min(riverCentre.length - 1, best + 1)], length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return [(b.x - a.x) / length, -(b.y - a.y) / length];
  };
  for (const piece of CITY.seaWater) water.polygon(piece.outer, WATER_LEVEL, '#397780', () => [1, 0], true, piece.holes);
  // and the open sea beyond the city's own, out past the furthest the haze
  // lets anyone see (see PlayerFog): the sea meets the sky at the horizon.
  // One frame round the box the city's sea fills, which is the world's (the
  // sea is the world less the land). It went round every piece of sea with
  // four corners, taking that for the box: seed 253 has a pocket of sea 6 m
  // across with four, and got a second sea round it, under the whole island.
  const seaCorners = CITY.seaWater.flatMap(piece => piece.outer);
  if (seaCorners.length) {
    const xs = seaCorners.map(p => p.x), ys = seaCorners.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const box = reach => [{ x: x0 - reach, y: y0 - reach }, { x: x1 + reach, y: y0 - reach }, { x: x1 + reach, y: y1 + reach }, { x: x0 - reach, y: y1 + reach }];
    water.polygon(box(OPEN_SEA), WATER_LEVEL, '#397780', () => [1, 0], true, [box(0)]);
  }
  for (const piece of CITY.riverWater) water.polygon(piece.outer, WATER_LEVEL, '#397780', flowAt, true, piece.holes);
  // A quay run has the water on its right, which is the way its wall faces
  // (where the shore runs under a carriageway or a pavement carried on over
  // the water, at a bridge's abutment or a road along the water's edge, the
  // wall stops just under it and has no coping, rather than standing across it).
  // Elsewhere a stone coping runs along its top: a low curb on the promenade,
  // overhanging the wall a little, solid on every side
  // (darker where the water wets it, so the wall reads as a quay's)
  for (const run of CITY.walls) for (const { points, road } of shoreStretches(run)) {
    walls.wallRight(points, road === true ? ROAD_LEVEL - .03 : PAVEMENT_LEVEL, WATER_LEVEL + .75, QUAY_STONE[0]);
    walls.wallRight(points, WATER_LEVEL + .75, WATER_LEVEL - 1.6, QUAY_STONE[1]);
    // (not a scrap of coping on a meter or two of shore left between roads)
    if (road || polylineLength(points) < 2) continue;
    const top = PAVEMENT_LEVEL + .2, outer = offsetPolyline(points, -.05), inner = offsetPolyline(points, .55);
    for (let i = 0; i < points.length - 1; i++) {
      walls.flat(outer[i], inner[i], inner[i + 1], top, COLOURS.coping); walls.flat(outer[i], inner[i + 1], outer[i + 1], top, COLOURS.coping);
    }
    walls.wallRight(outer, top, PAVEMENT_LEVEL, COLOURS.coping);
    // (down to the road, where one comes right up to it)
    walls.wallRight(inner.slice().reverse(), top, ROAD_LEVEL - .02, COLOURS.coping);
    walls.wallRight([outer[0], inner[0]], top, ROAD_LEVEL - .02, COLOURS.coping);
    walls.wallRight([inner.at(-1), outer.at(-1)], top, ROAD_LEVEL - .02, COLOURS.coping);
    dressQuay(walls, points);
  }
  // Under all that is paved over the water, the deck (see layDecks in
  // city.js): its underside, its face along each edge over the water, and
  // along the top of that the quays' own stone coping, lipped a little over
  // the face (see deckEdges)
  for (const deck of CITY.decks) walls.polygon(deck.outer, DECK_BOTTOM, COLOURS.deckUnder, null, false, deck.holes);
  for (const { run, line, closed } of deckEdges()) {
    walls.wallRight(closed ? [...run, run[0]] : run, COPING_BOTTOM, DECK_BOTTOM, COLOURS.deck);
    const outer = offsetRun(line, closed, -COPING_LIP), inner = offsetRun(line, closed, COPING_WIDTH), edge = closed ? [...line, line[0]] : line;
    for (let i = 0; i < outer.length - 1; i++) {
      walls.flat(outer[i], inner[i], inner[i + 1], COPING_TOP, COLOURS.coping); walls.flat(outer[i], inner[i + 1], outer[i + 1], COPING_TOP, COLOURS.coping);
      walls.flat(edge[i], outer[i], outer[i + 1], COPING_BOTTOM, COLOURS.coping, null, false); walls.flat(edge[i], outer[i + 1], edge[i + 1], COPING_BOTTOM, COLOURS.coping, null, false);
    }
    walls.wallRight(outer, COPING_TOP, COPING_BOTTOM, COLOURS.coping);
    // (its back down to the road, where there is no footway beside it)
    walls.wallRight(inner.slice().reverse(), COPING_TOP, ROAD_LEVEL - .02, COLOURS.coping);
    if (!closed) {
      walls.wallRight([inner[0], outer[0]], COPING_TOP, ROAD_LEVEL - .02, COLOURS.coping);
      walls.wallRight([outer.at(-1), inner.at(-1)], COPING_TOP, ROAD_LEVEL - .02, COLOURS.coping);
    }
  }
  // and on the coping a bridge's rail (see deckEdges): the parapet, a stone
  // block at each post and the truss standing on them
  for (const { rail, truss, closed } of deckEdges()) {
    for (const span of rail.spans ?? []) {
      const left = offsetPolyline(span, PARAPET / 2), right = offsetPolyline(span, -PARAPET / 2);
      const capLeft = offsetPolyline(span, PARAPET / 2 + .05), capRight = offsetPolyline(span, -PARAPET / 2 - .05), capTop = PARAPET_TOP + .08;
      walls.wallRight(left.slice().reverse(), PARAPET_TOP, COPING_TOP, COLOURS.coping); walls.wallRight(right, PARAPET_TOP, COPING_TOP, COLOURS.coping);
      walls.wallRight(capLeft.slice().reverse(), capTop, PARAPET_TOP - .02, COLOURS.cap); walls.wallRight(capRight, capTop, PARAPET_TOP - .02, COLOURS.cap);
      for (let i = 0; i < span.length - 1; i++) {
        walls.flat(capLeft[i], capRight[i], capRight[i + 1], capTop, COLOURS.cap); walls.flat(capLeft[i], capRight[i + 1], capLeft[i + 1], capTop, COLOURS.cap);
        walls.flat(capLeft[i], capRight[i], capRight[i + 1], PARAPET_TOP - .02, COLOURS.cap, null, false); walls.flat(capLeft[i], capRight[i + 1], capLeft[i + 1], PARAPET_TOP - .02, COLOURS.cap, null, false);
      }
    }
    for (const { x, y, tx, ty } of rail.posts) {
      const square = h => [[-h, -h], [h, -h], [h, h], [-h, h]].map(([a, b]) => ({ x: x + tx * a - ty * b, y: y + ty * a + tx * b }));
      walls.prism(square(.3), COPING_TOP, BLOCK_TOP - .1, COLOURS.coping);
      walls.prism(square(.36), BLOCK_TOP - .1, BLOCK_TOP, COLOURS.cap);
      walls.polygon(square(.36), BLOCK_TOP, COLOURS.cap); walls.polygon(square(.36), BLOCK_TOP - .1, COLOURS.cap, null, false);
    }
    if (truss.length) trussAlong(walls, truss, closed);
  }
  // Piers, each with a cap under the deck (see bridgePiers)
  for (const { outline } of bridgePiers()) {
    walls.prism(outline, WATER_LEVEL + .75, DECK_BOTTOM + .05, COLOURS.pier);
    walls.prism(outline, WATER_LEVEL - 3, WATER_LEVEL + .75, '#6c6f63');
    const cap = offsetPolygon(outline, .15);
    if (cap.length < 3) continue;
    walls.prism(cap, DECK_BOTTOM - .35, DECK_BOTTOM, COLOURS.pier);
    walls.polygon(cap, DECK_BOTTOM - .35, COLOURS.pier, null, false);
  }
}
// A pavement: the stones along its curb, paler than the paving, the paving
// inside them, and the face down to the road. Side by side, so nothing lies
// on anything
const KERBSTONE = .3;
function kerbed(ground, kerb, colour, holes = []) {
  const paving = offsetPolygonMapped(kerb, -KERBSTONE);
  ground.polygon(paving?.points ?? kerb, PAVEMENT_LEVEL, colour, null, true, holes);
  if (paving) for (let i = 0, n = kerb.length; i < n; i++) {
    const j = (i + 1) % n, a = paving.points[paving.source[i]], b = paving.points[paving.source[j]];
    ground.flat(kerb[i], kerb[j], b, PAVEMENT_LEVEL, COLOURS.kerbstone); ground.flat(kerb[i], b, a, PAVEMENT_LEVEL, COLOURS.kerbstone);
  }
  ground.wall(clockwise(kerb), PAVEMENT_LEVEL, ROAD_LEVEL - .02, COLOURS.kerb, true);
}
// What breaks up a quay's wall along a stretch of open shore: a stone buttress
// every 15 m or so, up to under the coping and wet at its foot as the wall is,
// and every eighth gap an iron ladder from the coping down into the water
const QUAY_STONE = ['#9b9789', '#6c6f63'], BUTTRESS = '#a5a091';
function dressQuay(walls, points) {
  const length = polylineLength(points), count = Math.round(length / 15), wet = WATER_LEVEL + .75, foot = WATER_LEVEL - .8;
  // (the water is on the right, so a front drawn from its near side round to its far one faces it)
  const front = (p, half, from, to) => [[-half, from], [-half, to], [half, to], [half, from]].map(([along, out]) => ({ x: p.x + p.tx * along + p.ty * out, y: p.y + p.ty * along - p.tx * out }));
  for (let k = 0; k < count; k++) {
    const p = pointAlong(points, (k + .5) * length / count), ring = p && front(p, .55, -.1, .26), top = PAVEMENT_LEVEL - .42;
    if (!p) continue;
    walls.wallRight(ring, top, wet, BUTTRESS); walls.wallRight(ring, wet, foot, QUAY_STONE[1]);
    walls.flat(ring[0], ring[1], ring[2], top, COLOURS.coping); walls.flat(ring[0], ring[2], ring[3], top, COLOURS.coping);
    const q = k % 8 === 3 && k + 1 < count && pointAlong(points, (k + 1) * length / count);
    if (!q) continue;
    for (const side of [-1, 1]) walls.wallRight(front({ ...q, x: q.x + q.tx * side * .24, y: q.y + q.ty * side * .24 }, .035, 0, .19), PAVEMENT_LEVEL + .19, foot, COLOURS.iron);
    for (let y = PAVEMENT_LEVEL - .1; y > foot; y -= .42) {
      const rung = front(q, .21, 0, .15);
      walls.wallRight([rung[1], rung[2]], y, y - .06, COLOURS.iron);
    }
  }
}
// What is set in the asphalt along each street, clear of its crossings: a
// drain grating in the gutter by each curb every 30 m or so, a manhole cover
// down a lane now and then, and here and there a patch where the road was dug
// up and mended, a few right across a street with no paint to cross. Each is
// a shade of the asphalt (see ASPHALT), placed by the street's own hash,
// never a shared random stream. A patch lies 7 mm proud, under the paint at
// 12-14 mm, and gratings and covers 2 cm proud, clear of the paint, each laid as
// one flat piece, frame and grate side by side (a depth step is ~6 mm at
// 100 m, so a grate laid over its frame flickered).
const GRATING = ['#bebebe', '#4f4f4f'], COVER = ['#c8c8c8', '#8c8c8c'], MENDED = ['#ebebeb', '#e3e3e3'];
function roadFittings(roads, nav, geometry) {
  const { index: openings } = parkingGaps();
  const clear = (x, y) => !openings.find(x, y) && !onDeck(x, y, .5);
  // (a rectangle `along` by `across` at (x, y), square to the street there,
  // and an octagon, written straight out as triangles: there are thousands)
  const rect = (x, y, tx, ty, along, across, height, colour) => {
    const a = along / 2, b = across / 2, p = { x: x - tx * a + ty * b, y: y - ty * a - tx * b }, q = { x: x + tx * a + ty * b, y: y + ty * a - tx * b };
    const r = { x: x + tx * a - ty * b, y: y + ty * a + tx * b }, s = { x: x - tx * a - ty * b, y: y - ty * a + tx * b };
    roads.flat(p, q, r, height, colour); roads.flat(p, r, s, height, colour);
  };
  const ring = (x, y, radius) => Array.from({ length: 8 }, (_, k) => ({ x: x + Math.cos(k * Math.PI / 4 + .39) * radius, y: y + Math.sin(k * Math.PI / 4 + .39) * radius }));
  const cover = (x, y, height) => {
    const outer = ring(x, y, .46), inner = ring(x, y, .37);
    for (let k = 0; k < 8; k++) { const j = (k + 1) % 8; roads.flat(outer[k], outer[j], inner[j], height, COVER[0]); roads.flat(outer[k], inner[j], inner[k], height, COVER[0]); }
    for (let k = 1; k < 7; k++) roads.flat(inner[0], inner[k], inner[k + 1], height, COVER[1]);
  };
  // (the grate and round it its frame, each end and each side)
  const grating = (x, y, tx, ty, height) => {
    rect(x, y, tx, ty, .62, .3, height, GRATING[1]);
    for (const end of [-1, 1]) {
      rect(x + tx * end * .35, y + ty * end * .35, tx, ty, .08, .44, height, GRATING[0]);
      rect(x - ty * end * .185, y + tx * end * .185, tx, ty, .62, .07, height, GRATING[0]);
    }
  };
  for (const edge of nav.edges) {
    if (edge.kind === 'path') continue;
    const profile = edge.profile, [from, to] = markedSpan(edge, geometry), length = to - from;
    if (length < 10) continue;
    const span = slicePolyline(edge.points, from, to), salt = edge.id * 131;
    for (const p of alongPolyline(span, 29, 4 + randomAt(salt, 7430, CITY.seed) * 12)) {
      if (p.distance > length - 3) break;
      for (const side of [-1, 1]) {
        const nx = -p.ty * side, ny = p.tx * side, x = p.x + nx * (profile.halfWidth - .3), y = p.y + ny * (profile.halfWidth - .3);
        if (clear(x, y)) grating(x, y, p.tx, p.ty, ROAD_LEVEL + .02);
      }
    }
    // (down a lane's middle, where the wheels straddle them, and a side
    // street's unmarked middle too)
    const lanes = profile.divider ? [(profile.median + profile.divider) / 2, profile.lane] : profile.centre ? [profile.lane] : [0, profile.lane];
    for (const p of alongPolyline(span, 41, 12 + randomAt(salt, 7431, CITY.seed) * 20)) {
      const pick = randomAt(salt + Math.round(p.distance), 7432, CITY.seed);
      if (p.distance > length - 6 || pick > .62) continue;
      const lane = lanes[Math.floor(pick * 3.2) % lanes.length], side = (pick * 7) % 1 < .5 ? -1 : 1;
      const x = p.x - p.ty * side * lane, y = p.y + p.tx * side * lane;
      if (clear(x, y)) cover(x, y, ROAD_LEVEL + .02);
    }
    for (const p of alongPolyline(span, 37, 18 + randomAt(salt, 7433, CITY.seed) * 30)) {
      const pick = randomAt(salt + Math.round(p.distance), 7434, CITY.seed);
      if (pick > .28 || p.distance > length - 8 || !clear(p.x, p.y)) continue;
      const shade = MENDED[pick < .14 ? 0 : 1];
      // (a trench dug across a side street with no lines painted on it, curb to curb)
      if (pick < .05 && profile.kind === 'side' && !profile.parking) rect(p.x, p.y, p.tx, p.ty, .9 + pick * 12, profile.halfWidth * 2 - .7, ROAD_LEVEL + .007, shade);
      else {
        const lane = lanes[Math.floor(pick * 11) % lanes.length], side = (pick * 17) % 1 < .5 ? -1 : 1;
        const x = p.x - p.ty * side * lane, y = p.y + p.tx * side * lane;
        rect(x, y, p.tx, p.ty, 2.4 + ((pick * 13) % 1) * 4.5, 1.3 + ((pick * 29) % 1) * 1.4, ROAD_LEVEL + .007, shade);
      }
    }
  }
}
// Where the trees along a square's edge may stand: a row just inside it, and
// on a promenade wide enough a second, making an avenue of it (but at the
// corners, where one side's second row runs into the next side's)
export function squareRows({ park, paved, promenade }) {
  const ring = signedArea(park.lawn) > 0 ? park.lawn : park.lawn.slice().reverse(), edge = [...ring, ring[0]];
  return (promenade > 12 ? [4.5, 11.5] : [4.5]).flatMap(inset => alongPolyline(edge, paved ? 10 : 12, 5).map(p => ({ x: p.x - p.ty * inset, y: p.y + p.tx * inset, tx: p.tx, ty: p.ty }))
    .filter(p => inset < 5 || distanceToPolyline(p, edge) > inset - 1.5));
}
// The bands of darker stone in a paved square's promenade: one all round it
// between the rows of trees, or by the lawns where there is one row, and one
// across it halfway between each tree and the next
function promenadeRibs(entry) {
  const { park, promenade } = entry;
  if (!promenade) return [];
  const ring = signedArea(park.lawn) > 0 ? park.lawn : park.lawn.slice().reverse(), edge = [...ring, ring[0]], trees = squareRows(entry), ribs = [];
  const line = offsetPolygon(ring, promenade > 12 ? -7.6 : .8 - promenade);
  line.forEach((p, i) => ribs.push(bandBetween(p, line[(i + 1) % line.length], .4)));
  for (const p of alongPolyline(edge, 10, 0)) {
    const at = inset => ({ x: p.x - p.ty * inset, y: p.y + p.tx * inset }), a = at(.3), b = at(promenade);
    if (distanceToPolyline(b, edge) < promenade - .4 || trees.some(tree => distanceToPolyline(tree, [a, b]) < 1.7)) continue;
    ribs.push(bandBetween(a, b, .25));
  }
  return ribs;
}
// (its ends run on by its own half width, so bands that meet at a corner close it)
function bandBetween(a, b, half) {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1, dx = (b.x - a.x) / length * half, dy = (b.y - a.y) / length * half;
  return [{ x: a.x - dx - dy, y: a.y - dy + dx }, { x: a.x - dx + dy, y: a.y - dy - dx }, { x: b.x + dx + dy, y: b.y + dy - dx }, { x: b.x + dx - dy, y: b.y + dy + dx }];
}
// The edge of paving laid a little above the pavement and the lawns round it,
// faced down to the pavement: at a park's curb its walks meet the top of the
// curb's own face, rather than overhanging it as a sheet with a slot beneath
function slabEdges(surface, { outer, holes = [] }, top, colour) {
  const bottom = PAVEMENT_LEVEL;
  surface.prism(outer, bottom, top, colour);
  // (round a hole, facing into it)
  for (const hole of holes) if (hole.length >= 3) surface.wall(signedArea(hole) > 0 ? hole : hole.slice().reverse(), top, bottom, colour, true);
}
// Piers under each bridge, evenly between its banks: as long as the deck is
// wide there (a promenade carried over the water too), cut to a point up and
// down the stream, and never on the bank
let piers = null;
export function bridgePiers() {
  if (piers?.decks === CITY.decks) return piers.list;
  const list = [];
  for (const bridge of CITY.bridges) {
    const points = bridge.points, length = polylineLength(points), span = length - 10, count = Math.round(span / 30);
    const middle = pointAlong(points, length / 2), deck = middle && CITY.decks.find(d => insidePolygon(middle, d.outer));
    if (!deck) continue;
    const most = bridge.road.profile.halfWidth + QUAY + 1;
    for (let k = 1; k < count; k++) {
      const p = pointAlong(points, 5 + span * k / count);
      if (!p) continue;
      const nx = -p.ty, ny = p.tx, left = Math.min(most, deckReach(deck, p, nx, ny)) - .8, right = Math.min(most, deckReach(deck, p, -nx, -ny)) - .8, a = 1.1;
      if (left + right < 4) continue;
      const at = (across, along) => ({ x: p.x + nx * across + p.tx * along, y: p.y + ny * across + p.ty * along });
      const outline = [at(left, 0), at(left - a, -a), at(-right + a, -a), at(-right, 0), at(-right + a, a), at(left - a, a)];
      if (outline.some(q => [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].some(([dx, dy]) => !waterAt(q.y + dy, q.x + dx)))) continue;
      list.push({ outline, bridge });
    }
  }
  piers = { decks: CITY.decks, list };
  return list;
}
// How far from p, going (dx, dy), to the edge of a deck
function deckReach(deck, p, dx, dy) {
  let best = Infinity;
  for (const ring of [deck.outer, ...deck.holes]) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], ex = b.x - a.x, ey = b.y - a.y, d = dx * ey - dy * ex;
    if (Math.abs(d) < 1e-12) continue;
    const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / d, s = ((a.x - p.x) * dy - (a.y - p.y) * dx) / d;
    if (t > 0 && s >= 0 && s <= 1) best = Math.min(best, t);
  }
  return best;
}
// A polyline offset to the left (a closed one round and back to its start)
const offsetRun = (line, closed, distance) => closed ? offsetPolyline([line.at(-1), ...line, line[0], line[1]], distance).slice(1, -1) : offsetPolyline(line, distance);

// A deck's edge over the water (see layDecks in city.js): a stone coping as
// the quays have, level with theirs, lipped over the deck's face and carried
// on at each end past the bank, where it stands on paving, to close the
// corner with the quay's coping; and a railing. Along a promenade carried
// over the water the railing is the quay's own, as far in from the edge and
// carried on to meet it on the bank; elsewhere it stands on the coping,
// whatever it passes (a footway, or the road where a junction reaches out
// over the water): a stone parapet between a block at each end and at each
// sharp turn, and a timber truss on them, as City Driver 1's bridges had.
export const COPING_TOP = PAVEMENT_LEVEL + .2;
const COPING_BOTTOM = PAVEMENT_LEVEL - .2, COPING_WIDTH = .55, COPING_LIP = .06, RAIL_IN = .25, QUAY_RAIL_IN = 1.1, RAIL_POST = .42, RAIL_LENGTH = 4;
// (a bridge's rail: a stone parapet with a timber truss standing on it,
// posts every TRUSS_PANEL or so and braced corner to corner between them)
export const PARAPET = .45, PARAPET_TOP = PAVEMENT_LEVEL + 1.05, TRUSS_TOP = PAVEMENT_LEVEL + 6.6;
const TRUSS_PANEL = 11, BLOCK_TOP = PARAPET_TOP + .32, TRUSS_POST = .5, TRUSS_WIDE = .55, CHORD = .46, CHORD_WIDE = .48, BRACE_WIDE = .38, BRACE_DEEP = .3;
const DECK_BOTTOM = DECK_UNDERSIDE;
let edges = null;
export function deckEdges() {
  if (edges?.decks === CITY.decks) return edges.list;
  // A line carried on straight at an open end, while it is still over
  // paving, by up to `reach` (inward is to its left), the way its last two
  // meters run (not the way a last short hook turns)
  const carryOn = (points, reach, inward) => {
    const line = points.map(p => ({ x: p.x, y: p.y })), length = polylineLength(line);
    // (the far end first, so carrying on the start moves neither)
    for (const end of [line.length - 1, 0]) {
      const a = line[end], b = pointAlong(line, end ? Math.max(0, length - 2) : Math.min(length, 2)) ?? line[end ? 0 : line.length - 1];
      const l = Math.hypot(a.x - b.x, a.y - b.y) || 1, tx = (a.x - b.x) / l, ty = (a.y - b.y) / l;
      // (from the start, the left going along is the right going back)
      const side = end ? 1 : -1, ix = -ty * side, iy = tx * side;
      let d = 0;
      while (d < reach && CITY.pavement.find(a.x + tx * (d + .25) + ix * inward, a.y + ty * (d + .25) + iy * inward)) d = Math.min(reach, d + .25);
      if (d < .05) continue;
      const p = { x: a.x + tx * d, y: a.y + ty * d };
      if (end) line.push(p); else line.unshift(p);
    }
    return line;
  };
  const list = [];
  for (const deck of CITY.decks) for (const { points: run, closed } of deck.runs) {
    // (a promenade: most of the way along, a quay's walk just inside the edge)
    const inside = alongPolyline(closed ? [...run, run[0]] : run, 2, 1).map(p => CITY.pavement.find(p.x - p.ty * 1.5, p.y + p.tx * 1.5)?.kind);
    const quay = inside.filter(kind => kind === 'quay').length > inside.length / 2;
    const line = closed ? run.map(p => ({ x: p.x, y: p.y })) : carryOn(run, COPING_WIDTH, COPING_WIDTH / 2);
    // (straight on across the short jog where two pavings meet)
    const straight = points => closed ? simplify([...points, points[0]], .2).slice(0, -1) : simplify(points, .2);
    const rail = quay ? railAlong(straight(closed ? offsetRun(run, true, QUAY_RAIL_IN) : carryOn(offsetPolyline(run, QUAY_RAIL_IN), 2, 0)), closed, false)
      : railAlong(straight(offsetRun(line, closed, RAIL_IN)), closed, true);
    list.push({ run, line, closed, rail, y: quay ? PAVEMENT_LEVEL : COPING_TOP, truss: quay ? [] : (rail.spans ?? []).map(trussNodes) });
  }
  edges = { decks: CITY.decks, list };
  return list;
}
// A bridge's truss over its spans' panel points, in timber: a post at each
// (those at the ends and corners on the stone blocks), a chord along the top,
// mitered round the bends and corners and carried a little past the posts at
// an open end, and a brace across each panel from post to post, zigzagging
// up and down from each end of a span so its two halves mirror each other,
// and crossed in the middle panel of an odd number
function trussAlong(surface, spans, closed) {
  const top = TRUSS_TOP + CHORD / 2, under = TRUSS_TOP - CHORD / 2, same = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
  const dir = (a, b) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: (b.x - a.x) / l, y: (b.y - a.y) / l }; };
  // (spans meeting at a corner post are one chord, and a ring of them closes)
  const chains = [];
  for (const nodes of spans) {
    const chain = chains.at(-1);
    if (chain && same(chain.nodes.at(-1), nodes[0])) { chain.posts.add(chain.nodes.length - 1); chain.nodes.push(...nodes.slice(1)); }
    else chains.push({ nodes: nodes.slice(), posts: new Set([0]) });
    chains.at(-1).posts.add(chains.at(-1).nodes.length - 1);
  }
  const ring = closed && chains.length === 1 && same(chains[0].nodes[0], chains[0].nodes.at(-1));
  for (const { nodes, posts } of chains) {
    const count = nodes.length - 1;
    const first = dir(nodes[0], nodes[1]), last = dir(nodes[count - 1], nodes[count]), past = TRUSS_POST / 2 + .12;
    const line = ring ? nodes.slice(0, -1) : [{ x: nodes[0].x - first.x * past, y: nodes[0].y - first.y * past }, ...nodes.slice(1, -1), { x: nodes[count].x + last.x * past, y: nodes[count].y + last.y * past }];
    const left = ring ? offsetRun(line, true, CHORD_WIDE / 2) : offsetPolyline(line, CHORD_WIDE / 2), right = ring ? offsetRun(line, true, -CHORD_WIDE / 2) : offsetPolyline(line, -CHORD_WIDE / 2);
    if (ring) { left.push(left[0]); right.push(right[0]); }
    else { surface.wallRight([left[0], right[0]], top, under, COLOURS.timber); surface.wallRight([right.at(-1), left.at(-1)], top, under, COLOURS.timber); }
    surface.wallRight(left.slice().reverse(), top, under, COLOURS.timber); surface.wallRight(right, top, under, COLOURS.timber);
    for (let i = 0; i < left.length - 1; i++) {
      surface.flat(left[i], right[i], right[i + 1], top, COLOURS.timber); surface.flat(left[i], right[i + 1], left[i + 1], top, COLOURS.timber);
      surface.flat(left[i], right[i], right[i + 1], under, COLOURS.timber, null, false); surface.flat(left[i], right[i + 1], left[i + 1], under, COLOURS.timber, null, false);
    }
    // (the posts, square to the chord either side; once where a ring closes)
    nodes.forEach((p, i) => {
      if (ring && i === count) return;
      const back = i > 0 ? i - 1 : ring ? count - 1 : null, on = i < count ? i + 1 : null;
      const a = back === null ? dir(p, nodes[on]) : dir(nodes[back], p), b = on === null ? dir(nodes[back], p) : dir(p, nodes[on]);
      const l = Math.hypot(a.x + b.x, a.y + b.y) || 1, tx = (a.x + b.x) / l, ty = (a.y + b.y) / l, h = TRUSS_POST / 2, w = TRUSS_WIDE / 2;
      const box = grow => [[-h, -w], [h, -w], [h, w], [-h, w]].map(([s, n]) => ({ x: p.x + tx * (s + Math.sign(s) * grow) - ty * (n + Math.sign(n) * grow), y: p.y + ty * (s + Math.sign(s) * grow) + tx * (n + Math.sign(n) * grow) }));
      // (standing in an iron shoe)
      const foot = posts.has(i) ? BLOCK_TOP : PARAPET_TOP + .08, shoe = foot + .24;
      // (its top closed where a corner's post reaches out from under the chord)
      surface.prism(box(0), shoe, under + .02, COLOURS.timber);
      surface.polygon(box(0), under + .02, COLOURS.timber);
      surface.prism(box(.035), foot, shoe, COLOURS.iron);
      surface.polygon(box(.035), shoe, COLOURS.iron);
    });
  }
  // (the braces, span by span)
  const low = PARAPET_TOP + .3;
  for (const nodes of spans) {
    const count = nodes.length - 1;
    for (let k = 0; k < count; k++) {
      const a = nodes[k], b = nodes[k + 1], crossed = count % 2 && k === (count - 1) / 2, rises = (count % 2 && k > count / 2 ? k - 1 : k) % 2 === 0;
      if (crossed || rises) brace(surface, a, low, b, under);
      if (crossed || !rises) brace(surface, a, under, b, low);
    }
  }
}
// A straight timber from a (at height ha) to b, BRACE_WIDE across and
// BRACE_DEEP within the upright plane it leans in; its ends are in posts
function brace(surface, a, ha, b, hb) {
  const A = [a.x, ha, -a.y], B = [b.x, hb, -b.y], length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const across = [-(b.y - a.y) / length, 0, -(b.x - a.x) / length], axis = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const deep = cross(axis, across), l = Math.hypot(...deep); deep.forEach((v, i) => { deep[i] = v / l; });
  const at = (P, s, d) => P.map((v, i) => v + across[i] * s * BRACE_WIDE / 2 + deep[i] * d * BRACE_DEEP / 2);
  // (each long face as two triangles wound to face `out`)
  for (const [s, d, out] of [[1, 0, across], [-1, 0, across.map(v => -v)], [0, 1, deep], [0, -1, deep.map(v => -v)]]) {
    const u = s ? [s, s] : [1, -1], v = d ? [d, d] : [-1, 1];
    const p = at(A, u[0], v[0]), q = at(A, u[1], v[1]), r = at(B, u[1], v[1]), t = at(B, u[0], v[0]);
    const n = cross(q.map((c, i) => c - p[i]), r.map((c, i) => c - p[i])), [m, o] = n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0 ? [t, q] : [q, t];
    surface.face(...p, ...m, ...r, COLOURS.timber); surface.face(...p, ...r, ...o, COLOURS.timber);
  }
}
// A truss's panel points along a span, from post to post: at every bend of
// more than ten degrees, and between them as near TRUSS_PANEL apart as
// they fit while each chord keeps to the coping round a curve
function trussNodes(span) {
  const turn = i => {
    const a = span[i - 1], b = span[i], c = span[i + 1];
    return Math.abs(Math.atan2((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)));
  };
  const keys = [0];
  for (let i = 1; i < span.length - 1; i++) if (turn(i) > Math.PI / 18) keys.push(i);
  keys.push(span.length - 1);
  const nodes = [{ x: span[0].x, y: span[0].y }];
  for (let k = 0; k < keys.length - 1; k++) {
    const part = span.slice(keys[k], keys[k + 1] + 1), length = polylineLength(part), at = d => pointAlong(part, d) ?? part.at(-1);
    const strays = count => Array.from({ length: count }, (_, n) => {
      const a = at(length * n / count), b = at(length * (n + 1) / count);
      return Math.max(0, ...slicePolyline(part, length * n / count, length * (n + 1) / count).map(p => distanceToPolyline(p, [a, b])));
    });
    let count = Math.max(1, Math.round(length / TRUSS_PANEL));
    while (length / count > TRUSS_PANEL / 2 && Math.max(...strays(count)) > .3) count++;
    for (let n = 1; n <= count; n++) { const p = at(length * n / count); nodes.push({ x: p.x, y: p.y }); }
  }
  return nodes;
}
// A railing along a line: in lengths fitted end to end, each a chord of the
// line, so they meet round a curve, and split where it bends; with posts, a
// post at each end and at each turn sharper than 30 degrees
function railAlong(line, closed, withPosts) {
  const bend = points => i => {
    const a = points[i - 1], b = points[i], c = points[i + 1], u = Math.hypot(b.x - a.x, b.y - a.y) || 1, v = Math.hypot(c.x - b.x, c.y - b.y) || 1;
    return Math.acos(Math.max(-1, Math.min(1, ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / u / v)));
  };
  const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  // (a corner the deck's outline rounds over a few short edges, closing
  // round a notch, is one corner at the middle of its bend: bends each within
  // a meter of the last, in two and a half meters at most; and a short jog,
  // a corner and one back the other way, one slant across it)
  const rounded = closed ? [...line, line[0]] : line, turnOf = bend(rounded), sharp = Math.PI / 6, kink = Math.PI / 15, points = [rounded[0]];
  const hand = i => Math.sign((rounded[i].x - rounded[i - 1].x) * (rounded[i + 1].y - rounded[i].y) - (rounded[i].y - rounded[i - 1].y) * (rounded[i + 1].x - rounded[i].x));
  for (let i = 1; i < rounded.length - 1; i++) {
    let j = i;
    // (the last bend near enough, over any straight bits between)
    if (turnOf(i) > kink) for (let k = i + 1; k < rounded.length - 1 && apart(rounded[k], rounded[i]) < 2.4; k++) {
      const jog = turnOf(i) > sharp && turnOf(k) > sharp && hand(i) !== hand(k);
      if (turnOf(k) > kink && (apart(rounded[k], rounded[j]) < 1.2 || jog)) j = k;
    }
    points.push(j > i ? pointAlong(rounded.slice(i, j + 1), polylineLength(rounded.slice(i, j + 1)) / 2) ?? rounded[i] : rounded[i]);
    i = j;
  }
  points.push(rounded.at(-1));
  // (and no length too short to hold its balusters: a gentle bend just
  // short of an open end is straightened out, and where the edge turns a
  // corner into the bank a couple of meters from its end, the railing ends
  // at the corner and the coping goes on alone)
  if (!closed) for (let trimmed = true; trimmed && points.length > 2;) {
    trimmed = false;
    const last = bend(points)(points.length - 2), first = bend(points)(1);
    if (last > sharp && apart(points.at(-2), points.at(-1)) < 2.4) { points.pop(); trimmed = true; }
    else if (last > kink && apart(points.at(-2), points.at(-1)) < 2) { points.splice(-2, 1); trimmed = true; }
    if (points.length < 3) break;
    if (first > sharp && apart(points[0], points[1]) < 2.4) { points.shift(); trimmed = true; }
    else if (first > kink && apart(points[0], points[1]) < 2) { points.splice(1, 1); trimmed = true; }
  }
  // (where a deck touches the water for a meter or two, at a corner of the
  // bank, one post between the copings stands for it)
  if (withPosts && !closed && polylineLength(points) < 2.4) {
    const middle = pointAlong(points, polylineLength(points) / 2) ?? points[0];
    return { line: points, posts: [{ x: middle.x, y: middle.y, tx: middle.tx ?? 1, ty: middle.ty ?? 0 }], pieces: [] };
  }
  // Split at each corner, then at each gentler bend clear of them all, so
  // no length is too short
  const turn = bend(points), cuts = [0, points.length - 1];
  const clear = (i, d) => cuts.every(k => apart(points[i], points[k]) >= d);
  for (let i = 1; i < points.length - 1; i++) if (turn(i) > sharp && clear(i, 1.2)) cuts.push(i);
  for (let i = 1; i < points.length - 1; i++) if (turn(i) > kink && turn(i) <= sharp && clear(i, 2)) cuts.push(i);
  const splits = [...new Set(cuts)].sort((a, b) => a - b);
  const posted = i => withPosts && (((i === 0 || i === points.length - 1) && !closed) || (i > 0 && i < points.length - 1 && turn(i) > sharp) || (closed && i === 0));
  const posts = splits.filter(posted).map(i => {
    const j = Math.min(i, points.length - 2), a = points[j], b = points[j + 1], l = apart(a, b) || 1;
    return { x: points[i].x, y: points[i].y, tx: (b.x - a.x) / l, ty: (b.y - a.y) / l };
  });
  const pieces = [];
  for (let k = 0; k < splits.length - 1; k++) {
    const stretch = points.slice(splits[k], splits[k + 1] + 1), length = polylineLength(stretch);
    const from = posted(splits[k]) ? RAIL_POST / 2 : 0, to = length - (posted(splits[k + 1]) || (closed && k === splits.length - 2 && withPosts) ? RAIL_POST / 2 : 0);
    if (to - from < .05) continue;
    // (as near four meters as they fit, and none much longer)
    let count = Math.max(1, Math.round((to - from) / RAIL_LENGTH));
    if ((to - from) / count > RAIL_LENGTH * 1.2) count++;
    for (let n = 0; n < count; n++) {
      const a = pointAlong(stretch, from + (to - from) * n / count) ?? stretch[0], b = pointAlong(stretch, from + (to - from) * (n + 1) / count) ?? stretch.at(-1);
      const l = apart(a, b);
      if (l > .05) pieces.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, tx: (b.x - a.x) / l, ty: (b.y - a.y) / l, length: l });
    }
  }
  // (and from post to post, over any gentler bends, the line a truss spans)
  const ends = splits.filter(posted);
  if (closed && withPosts) ends.push(points.length - 1);
  const spans = ends.slice(1).map((end, k) => points.slice(ends[k], end + 1));
  return { line: points, posts, pieces, spans };
}
// Whether a point is on a deck, or within a few centimeters of one: where
// a deck meets the bank, the shore under it
const deckBounds = new WeakMap();
export function onDeck(x, y, margin = .05) {
  return CITY.decks.some(deck => {
    if (!deckBounds.has(deck)) deckBounds.set(deck, polygonBounds(deck.outer));
    const b = deckBounds.get(deck);
    if (x < b.minX - margin || x > b.maxX + margin || y < b.minY - margin || y > b.maxY + margin) return false;
    const p = { x, y };
    if (insidePolygon(p, deck.outer) && !deck.holes.some(hole => insidePolygon(p, hole))) return true;
    return [deck.outer, ...deck.holes].some(ring => distanceToPolyline(p, [...ring, ring[0]]) < margin);
  });
}
// Whether the shore at p (running along t, the water on its right) is built
// over: a carriageway on it, or a deck carried on from it over the water
// (or a curb corner rounded off a walk, which is road on the land side). So
// where a bank meets a deck's edge at a slant, its coping runs on to the deck.
const shoreCovered = (p, tx, ty) => Boolean(onRoadAt(p.y, p.x)) || onDeck(p.x, p.y) || surfaceAt(p.y + tx * .6, p.x - ty * .6) === 'road'
  // (or a river jump's ramp or far end, which stand on the wall: see city-jumps.js)
  || (onJumpQuay(p.x, p.y) ? 'jump' : false);
// A shore run in stretches, each either built over or not, split where it
// passes the edge of what covers it (found to a couple of centimeters, so a
// coping stops at the curb rather than running on into the road)
function shoreStretches(run) {
  const stretches = [];
  let current = null, last = null;
  for (let i = 0; i < run.length - 1; i++) {
    const a = run[i], b = run[i + 1], length = Math.hypot(b.x - a.x, b.y - a.y), count = Math.max(1, Math.ceil(length / 1.5));
    const tx = (b.x - a.x) / (length || 1), ty = (b.y - a.y) / (length || 1);
    for (let k = i ? 1 : 0; k <= count; k++) {
      const p = { x: a.x + (b.x - a.x) * k / count, y: a.y + (b.y - a.y) * k / count }, road = shoreCovered(p, tx, ty);
      if (current && current.road !== road) {
        let lo = last, hi = p;
        for (let step = 0; step < 7; step++) {
          const m = { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2 };
          if (shoreCovered(m, tx, ty) === current.road) lo = m; else hi = m;
        }
        const edge = { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2 };
        current.points.push(edge); stretches.push(current); current = { road, points: [edge] };
      }
      (current ??= { road, points: [] }).points.push(p);
      last = p;
    }
  }
  if (current?.points.length > 1) stretches.push(current);
  return stretches;
}
// Surface.wall faces the left of travel; a clockwise ring faces outward
const clockwise = polygon => signedArea(polygon) > 0 ? polygon.slice().reverse() : polygon;

// Bridges: the runs of a road over water, with their footways (see city.js)
export const findBridges = () => CITY.bridges;

// The boats that move (see city-boats.js) run slow loops off the longest
// open stretches of sea wall: out along a lane 30 m off the wall, round and
// back along one 46 m off, the two a boat's length apart everywhere. Every
// point on a loop has open water all round it and no bridge near it.
export const HARBOUR_LANES = [30, 46];
// Whether a point is within `margin` of a deck's bounding box: enough to keep
// boats out from under and beside the bridges, and cheap
export const nearDeck = (x, y, margin) => CITY.decks.some(deck => {
  if (!deckBounds.has(deck)) deckBounds.set(deck, polygonBounds(deck.outer));
  const b = deckBounds.get(deck);
  return x > b.minX - margin && x < b.maxX + margin && y > b.minY - margin && y < b.maxY + margin;
});
let harbourCache = null;
export function harbourRoutes() {
  if (harbourCache) return harbourCache;
  const open = (x, y) => surfaceAt(y, x) === 'water';
  const clear = (x, y) => open(x, y) && !nearDeck(x, y, 30) && circle(x, y, 10, 8).every(q => open(q.x, q.y));
  const routes = [];
  for (const run of CITY.walls) {
    const samples = alongPolyline(run, 8);
    if (samples.length < 30) continue;
    // (the water's side of the wall, the same all along it)
    const mid = samples[samples.length >> 1], side = open(mid.x + mid.ty * HARBOUR_LANES[0], mid.y - mid.tx * HARBOUR_LANES[0]) ? 1 : -1;
    const lane = (p, d, along = 0) => ({ x: p.x + p.ty * side * d + p.tx * along, y: p.y - p.tx * side * d + p.ty * along });
    const ok = samples.map(p => HARBOUR_LANES.every(d => { const q = lane(p, d); return clear(q.x, q.y); }));
    // (each clear stretch, cut into loops of at most 700 m with room between them)
    const stretches = [];
    for (let i = 0, from = 0; i <= samples.length; i++) {
      if (i < samples.length && ok[i]) continue;
      for (let start = from + 1; i - 2 - start >= 30; start += 96) stretches.push([start, Math.min(i - 2, start + 88)]);
      from = i + 1;
    }
    for (const [a, b] of stretches) {
      const middle = (HARBOUR_LANES[0] + HARBOUR_LANES[1]) / 2, turn = (HARBOUR_LANES[1] - HARBOUR_LANES[0]) / 2;
      const ends = [lane(samples[b], middle, turn), lane(samples[a], middle, -turn)];
      if (!ends.every(q => clear(q.x, q.y))) continue;
      const points = [...samples.slice(a, b + 1).map(p => lane(p, HARBOUR_LANES[0])), ends[0], ...samples.slice(a, b + 1).reverse().map(p => lane(p, HARBOUR_LANES[1])), ends[1]];
      points.push(points[0]);
      routes.push({ points, length: polylineLength(points) });
    }
  }
  harbourCache = routes.sort((p, q) => q.length - p.length).slice(0, 10);
  return harbourCache;
}
