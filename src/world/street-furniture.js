import { CITY, SIDEWALK, cityStyleDistrict } from './city.js';
import { ROAD_LEVEL, PAVEMENT_LEVEL, WIDEST_ROAD, waterAt, onRoadAt, surfaceAt } from './city-route.js';
import { junctionGeometry, CROSSWALK, stopLineDistance } from './junction-geometry.js';
import { junctionControls } from '../city-junctions.js';
import { cityMedians } from './city-medians.js';
import { BLADE_TINT } from './city-grass.js';
import { cityParks, parkClear, pondShore, circle, SQUARE_WALK, BED_COLOURS } from './city-parks.js';
import { faceYaw, alongYaw } from './city-layout-render.js';
import { randomAt, seededRandom } from './route.js';
import { offsetPolylineClean, insidePolygon, polygonBounds, calcPolygonArea, signedArea, distanceToPolyline, averagePoint } from '../mapgen/polygon-util.js';
import { cityPlaces, dropOffStretch } from '../city-exploration.js';
import { cityIslands, islandFor } from './city-islands.js';
import { rectanglePolygon } from './city-surfaces.js';
import { frontSetback, treeRoom } from './city-buildings.js';
import { yardParking, yardDrive, YARD_LEVEL, PARKED_MODELS } from './city-yards.js';
import { yardPlan } from './city-yard-plans.js';
import { BUS_ROADS } from '../traffic-models.js';
import { cityJumps, inJumpZone, inJumpRow } from './city-jumps.js';
import { COLOURS, PARKING_BAY, Squares, alongPolyline, pointAlong, polylineLength, markedSpan, approachPoint, parkingGaps, waysThrough, squareRows, deckEdges, onDeck, nearDeck, harbourRoutes } from './city-streets.js';

// Everything that stands on the streets, in the parks and yards and along the
// water, placed once for the whole city by the passes in PASSES, one after
// another. Each asks the Placer for its spots and the first to ask has one,
// so the order of the passes is the rule for who stands where.
//
// To add a kind of street object, write a pass for it and list it just before
// `jumps`. Place it by position (randomAt, never a stream of random numbers
// another pass draws from), and nothing that stands today moves. Then
// CityChunk.furnitureSteps (citydriver-world.js) draws the piece and gives it
// a collider, WalkSpace.add (city-walks.js) leads people round it, and one a
// car can knock loose has an entry in KINDS (loose-props.js).
//
// Something that crosses the streets, an elevated railway say, is laid out
// before any of this in a module of its own, as the jumps are (city-jumps.js):
// its ground goes in keptClear, its piers down last through `placer.place`,
// and its deck with the static streets (buildStreetSurfaces, city-streets.js).

const LAMP_SPACING = 27;
// A signal hangs from a mast arm over a road at least this wide to a side
// (the avenues and wider, the bank roads and a collector with parking)
const MAST_ROAD = 7;
// The old town's and the garden quarter's own streets are lit by lanterns on
// short posts, closer together, where a tall street lamp would stand over the
// houses; their avenues and every busier road keep the tall lamps
const LANTERN_DISTRICTS = new Set(['Old town', 'Garden quarter']);
const LANTERN_SPACING = 21;
// Street trees by district: the garden and civic quarters' streets are
// avenues of big trees, the old town's lanes are too narrow for any and its
// other streets have small ones, and the warehouses have them only here and
// there. Each district's trees are sized to its pavements, so their crowns
// clear the house fronts. `share` is the share of blocks planted.
const STREET_TREES = {
  'Garden quarter': { share: 1, spacing: 16, scale: [7.6, 10] },
  'Civic quarter': { share: 1, spacing: 17, scale: [7.2, 9.4] },
  'Market district': { share: .85, spacing: 19, scale: [6, 7.8] },
  'Old town': { share: .8, spacing: 21, scale: [5.4, 6.8] },
  'Warehouse district': { share: .4, spacing: 22, scale: [6.4, 8.4] },
  Midtown: { share: .5, spacing: 19, scale: [7, 9] },
  Downtown: { share: .6, spacing: 19, scale: [7, 9] },
};
const PARK_TREES = { share: 1, spacing: 19, scale: [7.2, 9.6] };
// A tree's crown reaches about half its scale from the trunk (see
// city-assets.js), and keeps that far and a little more from whatever a crown
// would swallow or hide: a lamp's column and the head on its arm, a sign or
// signal a driver has to see, and a bus shelter's roof
const TREE_CROWN = .5;
// How far in from the curb each line of pavement furniture stands (m). The
// pavement is 4.7 m: its furniture keeps to the curb's half, far enough in
// that a car with a wheel over the curb misses it, and people walk the
// other half, along the buildings (see WalkSpace in city-walks.js).
export const KERBSIDE = { lamp: 1, lantern: 1.1, fitting: .95, tree: 2.1, shelter: 1.9 };
const CROWN_CLEAR = { lamp: .5, 'median-lamp': .5, 'street-lantern': .3, stop: 1.2, yield: 1.2, signal: 1.2, sign: 2, 'parking-sign': .4, shelter: 2.4 }, MOST_CLEAR = Math.max(...Object.values(CROWN_CLEAR));
// The share of street corners with a litter bin by the crossing, as busy as
// each district's pavements are
const CORNER_BINS = { Downtown: .6, 'Market district': .55, Midtown: .55, 'Old town': .45, 'Civic quarter': .4, 'Warehouse district': .12, 'Garden quarter': .1 };
// Curbside fittings along a block's pavement, on the lamps' line (the
// residents walk further in): each so many meters apart round the curb, a
// share of those spots taken, in the districts that have them (all without)
const BUSY = new Set(['Downtown', 'Midtown', 'Market district', 'Civic quarter', 'Old town']);
const FITTINGS = [
  { kind: 'hydrant', every: 85, share: .8, room: 1.2 },
  { kind: 'cabinet', every: 140, share: .35, room: 1.5 },
  { kind: 'post-box', every: 190, share: .45, room: 1.5, districts: BUSY },
  { kind: 'bike-rack', every: 160, share: .35, room: 2.2, districts: BUSY },
  { kind: 'news-boxes', every: 170, share: .35, room: 2, districts: new Set(['Downtown', 'Midtown', 'Market district', 'Civic quarter']) },
];
// The share of parking bays with a car in them: they are a sixth more to a
// street than the 6.5 m ones were, and the city has as many parked cars
const BAYS_TAKEN = .345;
// What only ever stands on a pavement, whatever placed it
const PAVED = new Set(['lamp', 'bin', 'shelter', 'stop', 'yield', 'signal', 'sign', 'parking-sign', ...FITTINGS.map(fitting => fitting.kind)]);
// and what keeps off the way in to a venue. Traffic controls still take their
// required positions at junctions.
const OFF_APPROACHES = new Set(['tree', 'lamp', 'lantern', 'shelter', 'bench', 'bin', 'bollard', 'parking-sign', ...FITTINGS.map(fitting => fitting.kind)]);
// How far parked cars keep from a bus stop, and as far as a big tree's crown reaches (m)
const STOP_CLEAR = 9, CROWN_MOST = 8;
const NOTHING = [];

// Ground that something laid out before the furniture keeps for itself: the
// jumps, and the bays and water round them (see city-jumps.js)
const keptClear = (u, s) => inJumpZone(u, s);

const zoneCell = (x, y) => Math.floor(x / 60) * 65536 + Math.floor(y / 60), placedCell = (x, y) => Math.floor(x / 10) * 65536 + Math.floor(y / 10);
// What stands where, and where nothing may
class Placer {
  #zones = new Map(); #placed = new Map(); #stops = new Squares(); #drives = new Squares(); #gates = new Squares(); #walkEnds = new Squares();
  // (`place` takes a piece wherever it is: for what the ground was kept for)
  constructor(nav, bridges, place) {
    this.nav = nav; this.bridges = bridges; this.place = place; this.geometry = junctionGeometry(nav);
    // Junction zones: nothing stands on a corner or in a crosswalk's path
    for (const shape of this.geometry.values()) {
      const { x, y } = shape.node, key = zoneCell(x, y);
      if (!this.#zones.has(key)) this.#zones.set(key, []);
      this.#zones.get(key).push({ x, y, r: shape.arms.reduce((sum, arm) => sum + arm.clear, 0) / shape.arms.length + CROSSWALK + 2.5, corner: Math.min(...shape.arms.map(arm => arm.clear)) });
    }
    // The car parks' driveways
    this.drives = CITY.blocks.map(block => yardDrive(block.index)).filter(Boolean);
    for (const d of this.drives) this.#drives.add(d.mouth.x, d.mouth.y, SIDEWALK + d.width / 2 + 10, d);
    // A venue's forecourt continues across the pavement to its drop-off. Keep
    // the central approach open (the full apron for vehicle bays), including
    // tree crowns that would hide the doorway from the road.
    const gates = cityPlaces().filter(p => p.footprint).map(p => {
      const f = p.footprint, service = p.type === 'depot' || p.type === 'firehouse';
      const reach = -((p.entrance.u - f.front.x) * f.nx + (p.entrance.s - f.front.y) * f.ny);
      return { ...f, reach, half: service ? (f.width + 1) / 2 : Math.max(2.2, Math.min(3.5, f.width * .12)) };
    });
    gates.push(...waysThrough().map(way => ({ ...way, half: 3.5 })));
    // (each by the ground before it, and as far round that as a big tree's crown reaches)
    for (const f of gates) this.#gates.add(f.front.x, f.front.y, Math.max(f.reach, 0) + f.half + CROWN_MOST * 2, f);
    // and a square's walks meet the pavement: nothing stands across the end of
    // one either (a park's paths are roads, and kept clear as roads are)
    for (const { park, walks } of cityParks()) if (park.square) for (const walk of walks) {
      if (walk.length < 2 || Math.hypot(walk[0].x - walk.at(-1).x, walk[0].y - walk.at(-1).y) < .1) continue;
      for (const p of [walk[0], walk.at(-1)]) {
        if (distanceToPolyline(p, [...park.lawn, park.lawn[0]]) > 1.2) continue;
        const road = CITY.roadIndex.nearest(p.x, p.y, 24, (segment, distance) => segment.road.kind === 'path' ? Infinity : distance);
        const length = road && Math.hypot(road.x - p.x, road.y - p.y);
        if (length > 1) this.#walkEnds.add(p.x, p.y, length + SQUARE_WALK + CROWN_MOST * 2, { x: p.x, y: p.y, ox: (road.x - p.x) / length, oy: (road.y - p.y) / length, reach: length - road.road.profile.halfWidth + .3 });
      }
    }
  }
  // The zones that could reach a ring, so a walk round it asks only those
  zonesNear(ring) {
    const b = polygonBounds(ring), near = [];
    for (let cx = Math.floor(b.minX / 60) - 1; cx <= Math.floor(b.maxX / 60) + 1; cx++) for (let cy = Math.floor(b.minY / 60) - 1; cy <= Math.floor(b.maxY / 60) + 1; cy++) near.push(...this.#zones.get(cx * 65536 + cy) ?? []);
    return near;
  }
  // Within a junction's corners, where only its own signs stand
  inCorner(x, y) { return this.zonesNear([{ x, y }]).some(zone => Math.hypot(zone.x - x, zone.y - y) < zone.corner); }
  // Junction corners and crosswalks, and wherever a road or park path crosses
  // a pavement (a median stands in its own road, so asks only of junctions)
  inZone(x, y, junctionsOnly = false) {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const zone of this.#zones.get(zoneCell(x + dx * 60, y + dy * 60)) ?? NOTHING) if (Math.abs(zone.x - x) < zone.r && Math.hypot(zone.x - x, zone.y - y) < zone.r) return true;
    }
    if (junctionsOnly) return false;
    const road = CITY.roadIndex.nearest(x, y, 12, (segment, distance) => distance - segment.road.profile.halfWidth);
    return Boolean(road && (road.score < 0 || road.road.kind === 'path' && road.score < 1.5));
  }
  // What already stands, by 10 m cell, so nothing is placed on top of anything
  // else, and no tree's crown takes in a lamp, a sign or a shelter, whichever
  // of them stood first
  remember(x, y, kind, crown = 0) {
    const key = placedCell(x, y);
    if (!this.#placed.has(key)) this.#placed.set(key, []);
    this.#placed.get(key).push({ x, y, kind, crown });
  }
  // (or, given `only`, clear of that kind alone)
  free(x, y, radius, kind = null, crown = 0, only = null) {
    const room = CROWN_CLEAR[kind] ?? -Infinity, most = Math.max(radius, crown && crown + MOST_CLEAR);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const p of this.#placed.get(placedCell(x + dx * 10, y + dy * 10)) ?? NOTHING) {
        if (only && p.kind !== only) continue;
        const reach = p.crown ? Math.max(most, p.crown + room) : most;
        if (Math.abs(p.x - x) > reach || Math.abs(p.y - y) > reach) continue;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < radius || (crown && d < crown + (CROWN_CLEAR[p.kind] ?? -Infinity)) || (p.crown && d < p.crown + room)) return false;
      }
    }
    return true;
  }
  // Bus stops, which the parked cars leave clear
  addStop(x, y) { this.#stops.add(x, y, STOP_CLEAR, { x, y }); }
  nearStop(x, y) { return this.#stops.at(x, y).some(stop => Math.hypot(stop.x - x, stop.y - y) < STOP_CLEAR); }
  // Across the mouth of a car park's driveway: nothing stands there, and
  // nobody parks in front of it (`reach` is how far out from the buildings'
  // line to keep clear)
  acrossDrive(x, y, reach, margin) {
    return this.#drives.at(x, y).some(d => {
      const dx = x - d.mouth.x, dy = y - d.mouth.y, out = -(dx * d.nx + dy * d.ny);
      return out > -1 && out < reach && Math.abs(dx * d.tx + dy * d.ty) < d.width / 2 + margin;
    });
  }
  // Across the way in to a venue or a square
  acrossEntrance(piece) {
    if (piece.median || !OFF_APPROACHES.has(piece.kind)) return false;
    const margin = piece.kind === 'tree' ? TREE_CROWN * piece.scale : piece.kind === 'shelter' ? 2.4 : .6;
    return this.#gates.at(piece.u, piece.s).some(f => {
      const dx = piece.u - f.front.x, dy = piece.s - f.front.y, out = -(dx * f.nx + dy * f.ny);
      return out > -margin && out < f.reach && Math.abs(dx * f.tx + dy * f.ty) < f.half + margin;
    }) || this.#walkEnds.at(piece.u, piece.s).some(w => {
      const dx = piece.u - w.x, dy = piece.s - w.y, out = dx * w.ox + dy * w.oy;
      return out > -margin && out < w.reach && Math.abs(dx * w.oy - dy * w.ox) < SQUARE_WALK / 2 + margin;
    });
  }
  // A piece where its pass wants it, whatever stands there
  add(piece) { if (!keptClear(piece.u, piece.s)) this.place(piece); }
  // A piece if it may stand there and nothing else does within `radius`; false if not
  put(piece, radius = 1.5) {
    if (keptClear(piece.u, piece.s)) return false;
    // on a pavement, and not where a road or park path runs across it
    if ((PAVED.has(piece.kind) || piece.street) && (!CITY.pavement.find(piece.u, piece.s) || onRoadAt(piece.s, piece.u))) return false;
    if (piece.kind !== 'parking-sign' && this.acrossDrive(piece.u, piece.s, SIDEWALK + .5, .6)) return false;
    if (this.acrossEntrance(piece)) return false;
    const crown = piece.kind === 'tree' ? TREE_CROWN * piece.scale : 0, kind = piece.street ? 'street-lantern' : piece.kind;
    if (!this.free(piece.u, piece.s, Math.min(radius, 10), kind, crown)) return false;
    this.remember(piece.u, piece.s, kind, crown);
    const { street, ...item } = piece;
    this.place(item);
    return true;
  }
}

const PASSES = [driveSigns, trafficControls, parkBoards, kerbs, medians, bridgeLamps, quayLamps, quayBenches, quayRailings, bridgeRailings,
  boats, parks, yards, islands, carParks, parkedCars, lawnFringe, fittings, balls, jumps];
// Hands `add` every piece of the city's street furniture, as the chunks stand
// them up: { kind, u, s, yaw, ... } with yaw an item yaw (see city-layout-render.js)
export function placeStreetFurniture(nav, bridges, add) {
  const placer = new Placer(nav, bridges, add);
  for (const pass of PASSES) pass(placer);
}

// A parking sign on the pavement beside each driveway, to one side of it
function driveSigns(placer) {
  for (const d of placer.drives) for (const end of [1, -1]) {
    const along = end * (d.width / 2 + .9), u = d.mouth.x + d.tx * along - d.nx * .7, y = d.mouth.y + d.ty * along - d.ny * .7;
    if (placer.put({ kind: 'parking-sign', u, s: y, yaw: alongYaw(d.nx, d.ny), tx: d.tx, ty: d.ty }, 1)) break;
  }
}
// Signals, stop signs and give-way signs stand on the approach's right-hand
// pavement just behind the line, facing the drivers who have to obey them
function trafficControls(placer) {
  const { nav, geometry } = placer;
  for (const [node, control] of junctionControls(nav)) {
    const shape = geometry.get(node.id);
    for (const [edge, approach] of control.approaches) {
      if (approach.kind === 'priority') continue;
      // A few meters further back if a path crosses the pavement there
      const arm = shape.approaches.get(edge);
      for (const back of [0, 2.5, 5]) {
        const p = approachPoint(nav, edge, node, stopLineDistance(arm.clear) + .9 + back);
        const reach = edge.profile.halfWidth + 1.1, u = p.x + p.rx * reach, y = p.y + p.ry * reach;
        if (waterAt(y, u)) continue;
        const yaw = faceYaw(p.tx, p.ty);
        // On a wide road the signal hangs over the lanes from a mast arm, a
        // head above each lane the approach's traffic can take
        const lanes = edge.profile.divider ? [(edge.profile.median + edge.profile.divider) / 2, edge.profile.lane] : [edge.profile.lane];
        const mast = edge.profile.halfWidth >= MAST_ROAD ? lanes.map(lane => reach - lane) : null;
        if (placer.put(approach.kind === 'signal' ? { kind: 'signal', u, s: y, yaw, axis: approach.axis, mast } : { kind: approach.kind === 'yield' ? 'yield' : 'stop', u, s: y, yaw }, 1)) break;
      }
    }
  }
}
// A park or a square has its name on a board by its gate, before the lamps
// and trees take the curb: just inside its lawn, beside the walk in (not
// across the pavement or the walk), facing the street at a height a
// passer-by reads it at. A venue's name is on its own building or on a
// plinth in its grounds (see city-landmarks.js).
function parkBoards(placer) {
  const parkEntries = new Map(cityParks().map(entry => [entry.index, entry]));
  for (const place of cityPlaces()) {
    const entry = place.park === undefined ? null : parkEntries.get(place.park), lawn = entry?.park.lawn;
    if (!(lawn?.length >= 3)) continue;
    // A spot on the lawn by its gate (see lawnSpots) clear of the walks and
    // whatever stands on it, with the board all on the lawn
    const walkClear = (x, y) => { const road = CITY.roadIndex.nearest(x, y, 20, (segment, distance) => segment.road.kind === 'path' ? distance - segment.road.profile.halfWidth : Infinity); return !road || road.score > 1.4; };
    for (const { u, y, ox, oy, ends, width } of lawnSpots(lawn, { x: place.entrance.u, y: place.entrance.s })) {
      if (![{ x: u, y }, ...ends].every(p => insidePolygon(p, lawn) && walkClear(p.x, p.y) && parkClear(entry, p.x, p.y, .6) && !placer.inZone(p.x, p.y))) continue;
      if (!placer.free(u, y, 3, 'sign')) continue;
      // (and the lamps and trees along the curb keep out of the way between
      // it and the street)
      for (const out of [0, 4.5, 8]) placer.remember(u + ox * out, y + oy * out, 'sign');
      placer.add({ kind: 'sign', type: place.type, variant: place.variant, u, s: y, yaw: faceYaw(ox, oy), width, bottom: .75 });
      break;
    }
  }
}
// Where a park's name board may stand, best first: just inside its lawn by
// the gate, round the lawn's edge either way from the point nearest the gate
// (following the edge where it bends: straight on, a spot soon left a round
// lawn, and those near the gate of a circus's garden are all in the junctions
// round it), and failing those, further in (where a circus's junctions reach
// round its garden's whole edge). Each is the board's middle (u, y), which way
// is out of the lawn (ox, oy) and the board's two ends.
export function* lawnSpots(lawn, gate, width = 3.6) {
  const edge = [...lawn, lawn[0]];
  let best = null;
  for (let i = 0, round = 0; i < lawn.length; i++) {
    const a = edge[i], b = edge[i + 1], dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy), l2 = length * length || 1;
    const t = Math.max(0, Math.min(1, ((gate.x - a.x) * dx + (gate.y - a.y) * dy) / l2)), d = Math.hypot(a.x + dx * t - gate.x, a.y + dy * t - gate.y);
    if (!best || d < best.d) best = { d, at: round + length * t };
    round += length;
  }
  const around = polylineLength(edge);
  for (const inset of [2.4, 5, 8]) for (const along of [4, -4, 6.5, -6.5, 9, -9, 12, -12, 16, -16, 20, -20, 25, -25]) {
    const p = pointAlong(edge, ((best.at + along) % around + around) % around) ?? pointAlong(edge, 0);
    let ox = p.ty, oy = -p.tx;
    if (insidePolygon({ x: p.x + ox * .5, y: p.y + oy * .5 }, lawn)) { ox = -ox; oy = -oy; }
    const u = p.x - ox * inset, y = p.y - oy * inset;
    yield { u, y, ox, oy, width, ends: [-1, 1].map(k => ({ x: u + p.tx * k * (width / 2 + .3), y: y + p.ty * k * (width / 2 + .3) })) };
  }
}

// Lamps near the curb and trees in the pavement, round every block and park,
// clear of the junctions. The ring of a curb runs anticlockwise, so the road
// is on the right and the pavement on the left.
function kerbs(placer) {
  const setbackNear = buildingLines(), stopAllowed = shelterRule();
  for (const { ring, block, park } of [...CITY.blocks.map(block => ({ ring: block.kerb, block })), ...CITY.parkPlans.filter(park => !park.square).map(park => ({ ring: park.kerb, park }))]) {
    if (ring.length < 3) continue;
    const loop = [...ring, ring[0]], perimeter = polylineLength(loop);
    if (perimeter < 40) continue;
    const kerb = { ring, loop, perimeter, block, park, lampStart: randomAt(block?.index ?? 0, 7403, CITY.seed) * LAMP_SPACING };
    shelters(placer, kerb, stopAllowed);
    lamps(placer, kerb);
    cornerBins(placer, kerb);
    trees(placer, kerb, setbackNear);
  }
}
// A bus shelter now and then where the pavement runs along a main road
// (one the bus runs on), its open side to the curb
function shelters(placer, { loop, block }, allowed) {
  let sinceShelter = 120 + randomAt(block?.index ?? 0, 7404, CITY.seed) * 120;
  for (const p of alongPolyline(loop, 30, 15)) {
    sinceShelter += 30;
    const nx = -p.ty, ny = p.tx, x = p.x + nx * KERBSIDE.shelter, y = p.y + ny * KERBSIDE.shelter;
    const road = CITY.roadIndex.nearest(p.x, p.y, 16);
    if (sinceShelter < 240 || !road || !BUS_ROADS.has(road.road.kind) || placer.inZone(x, y) || !allowed(x, y, block)) continue;
    if (!placer.put({ kind: 'shelter', u: x, s: y, yaw: alongYaw(nx, ny) }, 6)) continue;
    sinceShelter = 0; placer.addStop(x, y);
    // (with a bin beside it, just past one end)
    [2.9, -2.9, 3.6, -3.6].some(along => placer.put({ kind: 'bin', u: x + p.tx * along - nx * .5, s: y + p.ty * along - ny * .5 }, 1));
  }
}
// No bus stops in the middle of a circus, nor where a place's riders get
// out (a big park's gate is on its busiest street, usually a bus road)
function shelterRule() {
  const circuses = new Set(CITY.parkPlans.filter(park => park.circus).map(park => park.block)), dropOffs = cityPlaces().flatMap(place => dropOffStretch(place));
  return (x, y, block) => !circuses.has(block?.index) && !dropOffs.some(p => Math.abs(p.u - x) < 14 && Math.abs(p.s - y) < 14 && Math.hypot(p.u - x, p.s - y) < 14);
}
// Street lamps, and lanterns along the smaller streets of LANTERN_DISTRICTS
function lamps(placer, { loop, block, lampStart }) {
  const lanterns = block && LANTERN_DISTRICTS.has(block.style), local = p => (CITY.roadIndex.nearest(p.x, p.y, 16)?.road.profile.rank ?? 9) <= 1;
  for (const p of alongPolyline(loop, LAMP_SPACING, lampStart)) {
    const nx = -p.ty, ny = p.tx, x = p.x + nx * KERBSIDE.lamp, y = p.y + ny * KERBSIDE.lamp;
    if (placer.inZone(x, y) || (lanterns && local(p))) continue;
    placer.put({ kind: 'lamp', u: x, s: y, yaw: alongYaw(nx, ny) }, 4);
  }
  if (lanterns) for (const p of alongPolyline(loop, LANTERN_SPACING, lampStart)) {
    const nx = -p.ty, ny = p.tx, x = p.x + nx * KERBSIDE.lantern, y = p.y + ny * KERBSIDE.lantern;
    if (!placer.inZone(x, y) && local(p)) placer.put({ kind: 'lantern', street: true, u: x, s: y }, 4);
  }
}
// A litter bin where people wait to cross: at the end of a street's
// pavement, just short of the corner, at some corners in every district
// and at most in the busy ones
function cornerBins(placer, { ring, loop, block }) {
  const bins = block ? CORNER_BINS[block.style] ?? .3 : 0;
  if (!bins) return;
  // (the junction corners alone decide where a corner ends; the bin's own spot is asked the rest)
  const corners = placer.zonesNear(ring), samples = alongPolyline(loop, 1.5), n = samples.length;
  const open = samples.map(p => { const x = p.x - p.ty, y = p.y + p.tx; return !corners.some(zone => Math.abs(zone.x - x) < zone.r && Math.hypot(zone.x - x, zone.y - y) < zone.r); });
  for (let i = 0; i < n; i++) {
    if (!open[i]) continue;
    // (two samples, 3 m, in from where the corner ends, on a run of pavement long enough to be a street's)
    const inward = !open[(i - 1 + n) % n] ? 1 : !open[(i + 1) % n] ? -1 : 0;
    if (!inward || !open[(i + inward * 2 + n) % n] || !open[(i + inward * 8 + n) % n]) continue;
    const p = samples[(i + inward * 2 + n) % n];
    if (randomAt(Math.round(p.x * 3), Math.round(p.y * 3) + 7409, CITY.seed) >= bins || placer.inZone(p.x - p.ty, p.y + p.tx)) continue;
    placer.put({ kind: 'bin', u: p.x - p.ty, s: p.y + p.tx }, 1.5);
  }
}
// Each tree no bigger than its room to the building line behind the
// pavement, so its crown only brushes the house fronts, and slid a
// little along the curb where its crown would take in a lamp or a sign
function trees(placer, { ring, loop, perimeter, block, park, lampStart }, setbackNear) {
  const planting = block ? STREET_TREES[block.style] ?? STREET_TREES.Midtown : PARK_TREES;
  if (randomAt(block?.index ?? 0, 7402, CITY.seed) >= planting.share) return;
  const [low, high] = planting.scale, line = block?.inner?.length >= 3 ? [...block.inner, block.inner[0]] : null;
  const roomAt = (x, y) => line ? distanceToPolyline({ x, y }, line) + setbackNear(block, { x, y }) : Infinity;
  for (const slot of alongPolyline(loop, planting.spacing, lampStart + planting.spacing / 2)) {
    if (placer.inZone(slot.x - slot.ty * KERBSIDE.tree, slot.y + slot.tx * KERBSIDE.tree) || CITY.roadIndex.nearest(slot.x, slot.y, 12)?.road.profile.narrow) continue;
    // (the room at the slot says how big a tree could be; a spot a step
    // along is measured again only once nothing else stands in its way)
    const room = roomAt(slot.x - slot.ty * KERBSIDE.tree, slot.y + slot.tx * KERBSIDE.tree);
    for (const shift of [0, 1.5, -1.5, 3, -3, 4.5, -4.5]) {
      const p = shift ? pointAlong(loop, ((slot.distance + shift) % perimeter + perimeter) % perimeter) : slot;
      if (!p) continue;
      const nx = -p.ty, ny = p.tx, x = p.x + nx * KERBSIDE.tree, y = p.y + ny * KERBSIDE.tree, grown = low + randomAt(Math.round(x), Math.round(y) + 31, CITY.seed) * (high - low);
      let scale = Math.min(grown, treeRoom(room));
      if (scale < 4.8 || !placer.free(x, y, 3, 'tree', TREE_CROWN * scale)) continue;
      if (shift && (placer.inZone(x, y) || (scale = Math.min(grown, treeRoom(roomAt(x, y)))) < 4.8)) continue;
      // A small soil opening, square to the curb, wholly within the paved
      // strip. Park lawns come closer to the curb than building lots do.
      const pit = rectanglePolygon(x, y, 1.8, 1.6, Math.atan2(p.ty, p.tx)).map(([x, y]) => ({ x, y }));
      const inner = block?.inner ?? park?.lawn ?? [];
      if (!pit.every(p => insidePolygon(p, ring) && !insidePolygon(p, inner) && !onRoadAt(p.y, p.x))) continue;
      if (placer.put({ kind: 'tree', u: x, s: y, scale, pit }, 3)) break;
    }
  }
}
// How far back a block's buildings stand from its pavement near a point:
// each lot builds as the district its middle is in, so where two districts
// meet it is the nearer building line of the lots beside the point
function buildingLines() {
  const lotSetbacks = new Map();
  CITY.lots.forEach((lot, i) => {
    const block = CITY.lotBlocks?.[i], c = averagePoint(lot);
    if (block === undefined) return;
    if (!lotSetbacks.has(block)) lotSetbacks.set(block, []);
    lotSetbacks.get(block).push({ ring: [...lot, lot[0]], bounds: polygonBounds(lot), setback: frontSetback(cityStyleDistrict(c.y, c.x)) });
  });
  return (block, { x, y }) => {
    let least = frontSetback(block.style);
    // (only a lot that would bring the line nearer, and that reaches within 8 m, is measured)
    for (const { ring, bounds: b, setback } of lotSetbacks.get(block.index) ?? NOTHING) {
      if (setback < least && x > b.minX - 9 && x < b.maxX + 9 && y > b.minY - 9 && y < b.maxY + 9 && distanceToPolyline({ x, y }, ring) < 8) least = setback;
    }
    return least;
  };
}
// Down each median: trees on a boulevard's, and now and then a lamp with an
// arm over each carriageway; the parkway's grass has only the lamps
function medians(placer) {
  for (const median of cityMedians(placer.nav).list) {
    alongPolyline(median.points, 13, 6.5).forEach((p, i) => {
      if (waterAt(p.y, p.x) || placer.inZone(p.x, p.y, true)) return;
      if (i % 3 === 1) placer.put({ kind: 'median-lamp', u: p.x, s: p.y, yaw: alongYaw(-p.ty, p.tx) }, 3);
      else if (median.planted) placer.put({ kind: 'tree', u: p.x, s: p.y, scale: 6.2 + randomAt(Math.round(p.x), Math.round(p.y) + 7405, CITY.seed) * 1.8, median: true }, 3);
    });
  }
}
// Lamps along a bridge's footways, facing each other across the deck, as
// far in from the curb as a street's and their arms over the road (over
// the water, so it asks only that nothing else stands there)
function bridgeLamps(placer) {
  for (const bridge of placer.bridges) for (const footway of bridge.footways) {
    for (const p of alongPolyline(footway.line, LAMP_SPACING, footway.side > 0 ? 6 : 6 + LAMP_SPACING / 2)) {
      const nx = -p.ty * footway.side, ny = p.tx * footway.side, x = p.x - nx * (footway.width / 2 - .7), y = p.y - ny * (footway.width / 2 - .7);
      if (!placer.free(x, y, 4, 'lamp') || placer.inZone(x, y, true)) continue;
      placer.remember(x, y, 'lamp');
      placer.add({ kind: 'lamp', u: x, s: y, yaw: alongYaw(nx, ny), bridge: true });
    }
  }
}
// Lamps along the quays and promenades
function quayLamps(placer) {
  for (const walk of CITY.quays) {
    for (const p of alongPolyline(walk.points, LAMP_SPACING, 8)) {
      if (placer.inZone(p.x, p.y)) continue;
      // The lamp stands on the road side of the walk, its arm over the road
      const road = CITY.roadIndex.nearest(p.x, p.y, 20);
      if (!road) continue;
      const ax = p.x - road.x, ay = p.y - road.y, l = Math.hypot(ax, ay) || 1, x = road.x + ax / l * (road.road.profile.halfWidth + .7), y = road.y + ay / l * (road.road.profile.halfWidth + .7);
      placer.put({ kind: 'lamp', u: x, s: y, yaw: alongYaw(ax / l, ay / l) }, 4);
    }
  }
}
// Benches along a wide promenade, on the water side facing the view, and a
// bin beside every other one
function quayBenches(placer) {
  for (const walk of CITY.quays) {
    if (walk.halfWidth < 2.5 || walk.points.length < 2) continue;
    alongPolyline(walk.points, 46, 23).forEach((p, i) => {
      const road = CITY.roadIndex.nearest(p.x, p.y, 20);
      if (!road) return;
      const ax = p.x - road.x, ay = p.y - road.y, l = Math.hypot(ax, ay) || 1, reach = walk.halfWidth - 1.9;
      const x = p.x + ax / l * reach, y = p.y + ay / l * reach;
      if (waterAt(y, x) || placer.inZone(x, y) || !insidePolygon({ x, y }, walk.polygon)) return;
      if (placer.put({ kind: 'bench', u: x, s: y, yaw: alongYaw(-ax / l, -ay / l) }, 2.5) && i % 2) placer.put({ kind: 'bin', u: x + p.tx * 1.6, s: y + p.ty * 1.6 }, 1);
    });
  }
}
// Railings along the quay walls in four-meter lengths, with a gap wherever
// a road meets the water: each stretch between roads is railed right up to
// the curb, its last length set back to end there
function quayRailings(placer) {
  const kerbClear = p => !CITY.roadIndex.some(p.x, p.y, WIDEST_ROAD + 1, (segment, distance) => distance - segment.road.profile.halfWidth <= .3);
  // (and none where the walk carries on over the water on a deck, which has
  // its own, nor within reach of a deck's coping, where the two meet)
  const decks = deckEdges().map(edge => ({ line: edge.line, bounds: polygonBounds(edge.line) }));
  const deckClear = p => !decks.some(({ line, bounds: b }) => p.x > b.minX - 1 && p.x < b.maxX + 1 && p.y > b.minY - 1 && p.y < b.maxY + 1 && distanceToPolyline(p, line) < .9);
  for (const run of CITY.walls) {
    const samples = alongPolyline(offsetPolylineClean(run, 1.1), .5), clear = samples.map(p => kerbClear(p) && !onDeck(p.x + p.ty * 1.1, p.y - p.tx * 1.1) && deckClear(p));
    // (a length centered on sample i spans samples i - 4 to i + 4)
    const fits = i => i >= 4 && i + 4 < samples.length && clear[i - 4] && clear[i] && clear[i + 4];
    let next = 0, last = -Infinity;
    for (let i = 0; i < samples.length; i++) {
      if (!fits(i)) continue;
      const end = !fits(i + 1);
      if (i < next && !(end && i - last >= 2)) continue;
      const p = samples[i];
      placer.add({ kind: 'railing', u: p.x, s: p.y, yaw: faceYaw(p.tx, p.ty), y: PAVEMENT_LEVEL });
      last = i; next = i + 8;
    }
  }
}
// Bridges: the railing along each edge of a deck over the water, on its
// coping or along its promenade, all the way round a corner where two
// bridges meet (see deckEdges); on a coping only to stop a car, since the
// parapet and its truss are drawn with the coping
function bridgeRailings(placer) {
  for (const { rail, y, truss } of deckEdges()) for (const piece of rail.pieces) {
    placer.add({ kind: 'railing', u: piece.x, s: piece.y, yaw: faceYaw(piece.tx, piece.ty), y, length: piece.length, ...(truss.length ? { parapet: true } : {}) });
  }
}
// Boats: moored a few meters off the quay walls along the stretches of
// harbor and river where they gather, and now and then one on a buoy out
// in open water, headed into the breeze. Each wholly over the water and
// clear of the others, and none under or beside a bridge.
function boats(placer) {
  const BOATS = [['launch', 6, 2.3], ['yacht', 8.6, 2.8], ['work', 7.6, 2.7]], moored = [];
  const PAINTS = { launch: ['#2f4b68', '#ecebe4', '#6f9fbf', '#2f5d4f', '#b8413a'], yacht: ['#ecebe4', '#ecebe4', '#2f4b68', '#d8cbb0', '#1f2a33'], work: ['#a1433a', '#2f5d4f', '#35536e', '#2b2f31', '#c0892f'] };
  const clearOfBoats = (x, y, room) => moored.every(b => Math.hypot(b.x - x, b.y - y) > room);
  const open = (x, y) => surfaceAt(y, x) === 'water';
  const grid = (count, half = .5) => Array.from({ length: count }, (_, k) => -half + k * 2 * half / (count - 1));
  const afloat = (x, y, tx, ty, length, beam) => grid(9).every(a => grid(5).every(b => open(x + tx * a * length - ty * b * beam, y + ty * a * length + tx * b * beam)));
  const moor = (model, x, y, yaw, salt) => {
    moored.push({ x, y });
    const paints = PAINTS[model];
    placer.add({ kind: 'boat', model, u: x, s: y, yaw, paint: paints[Math.floor(randomAt(salt, 7420, CITY.seed) * paints.length)] });
  };
  const seaward = p => waterAt(p.y + p.tx * 4, p.x - p.ty * 4) ? [-p.ty, p.tx] : [p.ty, -p.tx];
  for (const run of CITY.walls) {
    const samples = alongPolyline(run, 2);
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i], salt = Math.round(p.x * 2) * 7919 + Math.round(p.y * 2);
      if (CITY.field.noise2D(p.x / 160 + 31.7, p.y / 160 - 12.3) < .15 || randomAt(salt, 7411, CITY.seed) > .3) continue;
      const [model, length, beam] = BOATS[Math.floor(randomAt(salt, 7412, CITY.seed) * BOATS.length)], [nx, ny] = seaward(p);
      const x = p.x + nx * (beam / 2 + 1.3) + p.tx * length / 2, y = p.y + ny * (beam / 2 + 1.3) + p.ty * length / 2;
      if (nearDeck(x, y, 18) || !clearOfBoats(x, y, length / 2 + 4.5) || !afloat(x, y, p.tx, p.ty, length + 1.5, beam + 1)) continue;
      const bow = randomAt(salt, 7413, CITY.seed) < .5 ? 1 : -1;
      moor(model, x, y, faceYaw(p.tx * bow, p.ty * bow), salt);
      // (made fast fore and aft, a line from each end of its deck straight up to the quay's edge)
      for (const end of [-.36, .36]) {
        const cx = x + p.tx * end * length - nx * beam * .4, cy = y + p.ty * end * length - ny * beam * .4;
        placer.add({ kind: 'mooring', u: cx, s: cy, yaw: alongYaw(-nx, -ny), span: beam * .1 + 1.3 });
      }
      i += Math.ceil((length + 1 + randomAt(salt, 7414, CITY.seed) * 4) / 2);
    }
  }
  const breeze = randomAt(3, 7415, CITY.seed) * Math.PI * 2;
  for (const run of CITY.walls) for (const p of alongPolyline(run, 55, 20)) {
    const salt = Math.round(p.x) * 7919 + Math.round(p.y);
    if (randomAt(salt, 7416, CITY.seed) > .45) continue;
    const [nx, ny] = seaward(p), out = 16 + randomAt(salt, 7417, CITY.seed) * 50, x = p.x + nx * out, y = p.y + ny * out;
    const yaw = breeze + (randomAt(salt, 7419, CITY.seed) - .5) * .5, fx = Math.sin(yaw), fy = -Math.cos(yaw);
    if (nearDeck(x, y, 30) || !clearOfBoats(x, y, 24) || ![7, 14].every(r => circle(x, y, r, 12).every(q => open(q.x, q.y))) || !afloat(x, y, fx, fy, 14, 8)) continue;
    // (and out of the way of the boats going by)
    if (harbourRoutes().some(route => distanceToPolyline({ x, y }, route.points) < 16)) continue;
    moor(randomAt(salt, 7418, CITY.seed) < .7 ? 'yacht' : 'launch', x, y, yaw, salt);
  }
}

// How far a point is from the nearest road or walk's edge
function pathClear(x, y) {
  const road = CITY.roadIndex.nearest(x, y, 30, (segment, distance) => distance - segment.road.profile.halfWidth);
  return road ? road.score : Infinity;
}
// Conifers stand together in parts of the parks and gardens, where a noise
// field is over `over`, a few of the rest among them, and nowhere else
const conifer = (x, y, over) => CITY.field.noise2D(x / 60 + 41.3, y / 60 - 17.9) > over && randomAt(Math.round(x * 2), Math.round(y * 2) + 7481, CITY.seed) < .8;
// Parks and squares: what a square is for (its fountain, tower, sculptures,
// glasshouse or stalls) or a park's fountain or bandstand in the middle,
// lanterns and benches along the walks, a ring of benches round the plaza,
// and trees: a row just inside a square's edge, and within it rows over
// paving or groves over a lawn, down both sides of a park's loop walk and
// clear of every walk, plaza, pond and whatever stands in the square
function parks(placer) {
  for (const entry of cityParks()) {
    const park = entry.park, lawn = park.lawn;
    if (lawn.length < 3) continue;
    // (each park's own random numbers, which its three parts draw in turn)
    const random = seededRandom(CITY.seed + entry.index * 7919), onLawn = (x, y) => insidePolygon({ x, y }, lawn) && !placer.inZone(x, y);
    parkMiddle(placer, entry, random, onLawn);
    parkWalks(placer, entry, onLawn);
    parkTrees(placer, entry, random, onLawn);
  }
}
function parkMiddle(placer, entry, random, onLawn) {
  const { park, plaza } = entry;
  for (const { x, y, ...feature } of entry.features) if (!placer.inCorner(x, y)) placer.add({ ...feature, u: x, s: y });
  if (plaza && !park.square) {
    if (plaza.kind === 'bandstand') placer.put({ kind: 'bandstand', u: plaza.x, s: plaza.y, yaw: random() * Math.PI * 2 }, 7);
    else placer.put({ kind: 'fountain', u: plaza.x, s: plaza.y, size: Math.max(.8, Math.min(1.5, (plaza.radius - 1) / 3.4)) }, 7);
  }
  if (plaza) {
    // Benches facing in round the outside of the plaza's walk, where no walk leaves it
    const reach = park.square ? plaza.radius + SQUARE_WALK * 2 + .2 : plaza.radius + 4.9;
    for (const p of circle(plaza.x, plaza.y, reach, Math.max(6, Math.round(reach * Math.PI * 2 / 7)))) {
      const nx = (plaza.x - p.x) / reach, ny = (plaza.y - p.y) / reach;
      if (!onLawn(p.x, p.y) || pathClear(p.x, p.y) < 1 || entry.walks.some(walk => walk.length === 2 && distanceToPolyline(p, walk) < SQUARE_WALK + 1.2)) continue;
      placer.put({ kind: 'bench', u: p.x, s: p.y, yaw: alongYaw(-nx, -ny) }, 2);
    }
  }
  if (entry.pond) {
    // The pond's coping is solid all round
    const shore = pondShore(entry.pond);
    for (const p of alongPolyline([...shore, shore[0]], 1.6)) placer.add({ kind: 'rim', u: p.x, s: p.y, radius: .8 });
  }
}
// Lanterns and benches beside the walks, on alternate sides
function parkWalks(placer, entry, onLawn) {
  const { park } = entry;
  const walks = park.square ? entry.walks.map(points => ({ points, halfWidth: SQUARE_WALK })) : CITY.roads.filter(road => road.kind === 'path').map(road => ({ points: road.points, halfWidth: road.profile.halfWidth }));
  for (const { points, halfWidth } of walks) {
    alongPolyline(points, 26, 9).forEach((p, i) => {
      const side = i % 2 ? 1 : -1, nx = -p.ty * side, ny = p.tx * side, x = p.x + nx * (halfWidth + 1.8), y = p.y + ny * (halfWidth + 1.8);
      if (onLawn(x, y) && pathClear(x, y) > 1.6 && parkClear(entry, x, y, .5)) placer.put({ kind: 'lantern', u: x, s: y }, 3);
    });
    alongPolyline(points, 40, 22).forEach((p, i) => {
      const side = i % 2 ? -1 : 1, nx = -p.ty * side, ny = p.tx * side, x = p.x + nx * (halfWidth + 2), y = p.y + ny * (halfWidth + 2);
      if (!onLawn(x, y) || pathClear(x, y) < 1.6 || !parkClear(entry, x, y, .5)) return;
      // The seat faces its local -x: turn +x away from the walk
      if (placer.put({ kind: 'bench', u: x, s: y, yaw: alongYaw(nx, ny) }, 2) && i % 3 === 0) placer.put({ kind: 'bin', u: x + p.tx * 1.5, s: y + p.ty * 1.5 }, 1);
    });
  }
}
function parkTrees(placer, entry, random, onLawn) {
  const { park, paved } = entry, { lawn } = park, bounds = polygonBounds(lawn), area = calcPolygonArea(lawn);
  // An avenue of trees down both sides of the loop walk
  if (entry.loop) for (const p of alongPolyline(entry.loop, 15, 7)) for (const side of [-1, 1]) {
    const x = p.x - p.ty * side * 7.5, y = p.y + p.tx * side * 7.5;
    if (onLawn(x, y) && pathClear(x, y) > 3 && parkClear(entry, x, y)) placer.put({ kind: 'tree', u: x, s: y, scale: 8 + random() * 2 }, 6);
  }
  if (park.square) {
    // Trees just inside the square's edge
    for (const { x, y, ...p } of squareRows(entry)) {
      if (onLawn(x, y) && pathClear(x, y) > 3 && parkClear(entry, x, y, 1.5)) {
        const opening = rectanglePolygon(x, y, 1.8, 1.8, Math.atan2(p.ty, p.tx)).map(([x, y]) => ({ x, y }));
        const pit = paved && opening.every(p => insidePolygon(p, lawn) && !entry.panels.some(panel => insidePolygon(p, panel.outer))) ? opening : null;
        placer.put({ kind: 'tree', u: x, s: y, scale: 7.5 + random() * 2, ...(pit ? { pit, pitLevel: PAVEMENT_LEVEL + .034 } : {}) }, 5);
      }
    }
    // and a few in its lawns
    for (const panel of entry.panels) {
      const b = polygonBounds(panel.outer), edge = [...panel.outer, panel.outer[0]], wanted = Math.floor(calcPolygonArea(panel.outer) / 700);
      for (let attempt = 0, count = 0; attempt < wanted * 8 && count < wanted; attempt++) {
        const x = b.minX + random() * (b.maxX - b.minX), y = b.minY + random() * (b.maxY - b.minY);
        if (!insidePolygon({ x, y }, panel.outer) || distanceToPolyline({ x, y }, edge) < 3.5 || !parkClear(entry, x, y, 2)) continue;
        if (placer.put({ kind: 'tree', u: x, s: y, scale: 7 + random() * 2.5 }, 8)) count++;
      }
    }
  }
  // Groves: trees gather where the noise is high and leave open lawns elsewhere
  const wanted = paved ? 0 : Math.min(420, Math.floor(area / (park.square ? 420 : 170)));
  const grove = (x, y) => CITY.field.noise2D(x / 75 + entry.index * 13, y / 75 - entry.index * 7);
  for (let attempt = 0, count = 0; attempt < wanted * 8 && count < wanted; attempt++) {
    const x = bounds.minX + random() * (bounds.maxX - bounds.minX), y = bounds.minY + random() * (bounds.maxY - bounds.minY);
    const g = grove(x, y);
    if (!park.square && random() > (g > .15 ? .95 : g > -.15 ? .3 : .04)) continue;
    if (!onLawn(x, y) || pathClear(x, y) < 3.5 || !parkClear(entry, x, y)) continue;
    if (placer.put({ kind: 'tree', u: x, s: y, scale: 7 + random() * 4.5, ...(!park.square && conifer(x, y, -.1) ? { species: 'conifer' } : {}) }, park.square ? 8 : 6.5)) count++;
  }
}
// What stands in the yards behind the houses (see city-yard-plans.js)
function yards(placer) {
  for (const block of CITY.blocks) {
    const plan = yardPlan(block.index);
    if (!plan) continue;
    for (const { x, y, pit, ...tree } of plan.trees) placer.put({ kind: 'tree', u: x, s: y, ...tree, ...(pit ? { pit, pitLevel: YARD_LEVEL + .014 } : {}) }, 2.6);
    for (const { x, y, ...fitting } of plan.fittings) placer.put({ u: x, s: y, ...fitting }, 1);
    for (const piece of plan.pieces) placer.add({ ...piece, kind: 'yard', model: piece.kind, u: piece.x, s: piece.y });
  }
}
// Planted islands: in the middle of a big enough one a flower bed, or on a
// bigger one a sculpture, square to its longest side, and trees over the
// lawn, all clear of the junctions' corners and crosswalks
function islands(placer) {
  for (const island of cityIslands()) {
    const { lawn, area, deepest } = island, ring = [...lawn, lawn[0]], random = seededRandom(CITY.seed * 57 + island.index * 4099);
    if (deepest && deepest.distance >= 2 && !placer.inZone(deepest.point.x, deepest.point.y)) {
      const { x, y } = deepest.point;
      let yaw = 0, longest = 0;
      for (let i = 0; i < lawn.length; i++) {
        const a = lawn[i], b = lawn[(i + 1) % lawn.length], length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length > longest) { longest = length; yaw = Math.atan2(b.y - a.y, b.x - a.x); }
      }
      const tx = Math.cos(yaw), ty = Math.sin(yaw);
      const fits = (w, d) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => {
        const p = { x: x + tx * a * w / 2 - ty * b * d / 2, y: y + ty * a * w / 2 + tx * b * d / 2 };
        return insidePolygon(p, lawn) && distanceToPolyline(p, ring) > .3;
      });
      if (deepest.distance >= 4.5 && area >= 260 && random() < .5) placer.put({ kind: 'sculpture', u: x, s: y, yaw, form: Math.floor(random() * 4), size: .62 }, 3);
      else {
        const w = [6.5, 4.6, 3.2].find(w => fits(w, 2.2));
        if (w) placer.put({ kind: 'bed', u: x, s: y, yaw, w, d: 2.2, colour: BED_COLOURS[Math.floor(random() * BED_COLOURS.length)] }, w / 2 + .5);
      }
    }
    const bounds = polygonBounds(lawn), wanted = Math.floor(area / 170);
    for (let attempt = 0, count = 0; attempt < wanted * 8 && count < wanted; attempt++) {
      const x = bounds.minX + random() * (bounds.maxX - bounds.minX), y = bounds.minY + random() * (bounds.maxY - bounds.minY);
      if (!insidePolygon({ x, y }, lawn) || distanceToPolyline({ x, y }, ring) < 2 || placer.inZone(x, y)) continue;
      if (placer.put({ kind: 'tree', u: x, s: y, scale: 6.5 + random() * 2.5 }, 6)) count++;
    }
  }
}
// Cars in the car parks behind the offices and warehouses
function carParks(placer) {
  for (const block of CITY.blocks) for (const bay of yardParking(block)) {
    if (bay.taken) placer.add({ kind: 'parked', u: bay.x, s: bay.y, yaw: -bay.heading, model: bay.model, colour: bay.colour, yard: block.index });
  }
}
// Cars parked in a share of the bays along a street with parking, clear of
// the crosswalks, the park gates, bus stops and the venues' doors
function parkedCars(placer) {
  const { nav, geometry } = placer;
  const entrances = cityPlaces().map(place => place.entrance);
  const openings = parkingGaps().index;
  // (the streets with a loading ramp on them: only their bays are asked about its row)
  const ramped = new Set(cityJumps().sites.filter(site => site.cars).map(site => site.edge));
  for (const edge of nav.edges) {
    const profile = edge.profile;
    if (!profile.parking || edge.kind === 'path') continue;
    const [from, to] = markedSpan(edge, geometry);
    for (let d = from + PARKING_BAY; d + PARKING_BAY / 2 < to; d += PARKING_BAY) for (const side of [-1, 1]) {
      const salt = edge.id * 131 + Math.round(d) * 2 + (side > 0 ? 1 : 0), taken = randomAt(salt, 7406, CITY.seed) <= BAYS_TAKEN;
      // (on a street with a loading ramp, the bays past its lip are always
      // taken: the row of cars it is there to jump, see city-jumps.js)
      if (!taken && !ramped.has(edge)) continue;
      const p = nav.pose(edge, d, 1), across = (profile.parking + profile.halfWidth) / 2, own = CITY.roadIndex.nearest(p.u, p.s, 2)?.road;
      const x = p.u + p.ty * side * across, y = p.s - p.tx * side * across;
      if (!taken && !inJumpRow(x, y)) continue;
      if (waterAt(y, x) || entrances.some(e => Math.hypot(e.u - x, e.s - y) < 16)) continue;
      if ([-.4, 0, .4].some(along => openings.find(x + p.tx * along * PARKING_BAY, y + p.ty * along * PARKING_BAY))) continue;
      // (where the lane's curve and the drawn road part a little, the car
      // must still be in the drawn road's bay, not over its curb)
      const kerbside = own && CITY.roadIndex.nearest(x, y, 12, segment => segment.road === own ? 0 : Infinity);
      const out = kerbside ? Math.hypot(kerbside.x - x, kerbside.y - y) : -1;
      if (out < profile.parking || out > profile.halfWidth - .3) continue;
      const path = CITY.roadIndex.nearest(x, y, 12, segment => segment.road.kind === 'path' ? 0 : Infinity);
      if (path && Math.hypot(path.x - x, path.y - y) < 8) continue;
      // and well clear of any other road's carriageway, where a street meets another at a slant
      const other = CITY.roadIndex.nearest(x, y, 24, (segment, distance) => segment.road === own || segment.road.kind === 'path' ? Infinity : distance - segment.road.profile.halfWidth);
      if (other && other.score < 3.5) continue;
      if (placer.nearStop(x, y) || placer.acrossDrive(x, y, SIDEWALK + 5, 2)) continue;
      // Cars face the way their side's traffic goes
      const heading = side > 0 ? Math.atan2(p.tx, p.ty) : Math.atan2(-p.tx, -p.ty);
      const model = PARKED_MODELS[Math.floor(randomAt(salt, 7407, CITY.seed) * PARKED_MODELS.length)];
      placer.add({ kind: 'parked', u: x, s: y, yaw: -heading, model, colour: Math.floor(randomAt(salt, 7408, CITY.seed) * 1e6) });
    }
  }
}

// Longer grass on the public lawns, as the gardens have a fringe (see
// city-grass.js): along a park's lawn by the pavement and down both sides of
// its walks, round a square's lawns and a planted island's edge, and in
// clumps over the open lawn. Placed last
// and seeded by position, so nothing else moves, and it keeps nothing clear.
function lawnFringe(placer) {
  const sow = (x, y, tx, ty, nx, ny, level, fits) => {
    const random = seededRandom(Math.imul(Math.round(x * 4), 73856093) ^ Math.imul(Math.round(y * 4), 19349663) ^ CITY.seed);
    if (random() > .7) return;
    const count = random() < .5 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const along = i ? .8 + random() * .5 : 0, inset = .55 + random() * .6;
      const u = x + tx * along + nx * inset, s = y + ty * along + ny * inset;
      // (blades reach ~.45 m from the tuft's middle)
      if (!fits(u, s) || pathClear(u, s) < .7 || placer.inZone(u, s, true) || !placer.free(u, s, 1.4)) continue;
      placer.add({ kind: 'grass', u, s, level, colour: COLOURS.lawn, yaw: random() * Math.PI * 2, width: .65 + random() * .3, height: .4 + random() * .25, tint: (.92 + random() * .35) * BLADE_TINT });
    }
  };
  // Round a lawn's edge, just inside it
  const edge = (ring, level, fits, step = 4) => {
    const ccw = signedArea(ring) > 0 ? ring : ring.slice().reverse();
    for (const p of alongPolyline([...ccw, ccw[0]], step, step / 2)) sow(p.x, p.y, p.tx, p.ty, -p.ty, p.tx, level, fits);
  };
  // and over the open lawn in clumps, gathered in patches where a noise
  // field is high and thin elsewhere (a clump may stand at a tree's foot)
  const scatter = (polygon, level, fits, step = 6) => {
    const b = polygonBounds(polygon);
    for (let i = Math.floor(b.minX / step); i * step < b.maxX; i++) for (let j = Math.floor(b.minY / step); j * step < b.maxY; j++) {
      const random = seededRandom(Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(CITY.seed, 83492791) ^ 0x5f1d);
      const x = (i + random()) * step, y = (j + random()) * step, g = CITY.field.noise2D(x / 45 + 5.3, y / 45 - 8.1);
      if (random() > (g > .25 ? .7 : g > -.1 ? .3 : .08) || !fits(x, y)) continue;
      const count = 1 + Math.floor(random() * 3);
      for (let k = 0; k < count; k++) {
        const angle = random() * Math.PI * 2, reach = k ? .7 + random() * .6 : 0, u = x + Math.cos(angle) * reach, s = y + Math.sin(angle) * reach;
        if (!fits(u, s) || pathClear(u, s) < .7 || placer.inZone(u, s, true) || !placer.free(u, s, 1)) continue;
        placer.add({ kind: 'grass', u, s, level, colour: COLOURS.lawn, yaw: random() * Math.PI * 2, width: .6 + random() * .3, height: .35 + random() * .25, tint: (.9 + random() * .35) * BLADE_TINT });
      }
    }
  };
  const within = (polygon, margin) => {
    const ring = [...polygon, polygon[0]];
    return (x, y) => insidePolygon({ x, y }, polygon) && distanceToPolyline({ x, y }, ring) > margin;
  };
  const lawns = [];
  for (const entry of cityParks()) {
    const park = entry.park;
    if (park.lawn.length < 3) continue;
    if (entry.paved) {
      for (const panel of entry.panels) {
        const onPanel = within(panel.outer, .4), fits = (x, y) => onPanel(x, y) && !panel.holes?.some(hole => insidePolygon({ x, y }, hole));
        edge(panel.outer, PAVEMENT_LEVEL + .03, fits); scatter(panel.outer, PAVEMENT_LEVEL + .03, fits);
      }
      continue;
    }
    const onLawn = within(park.lawn, .4), fits = (x, y) => onLawn(x, y) && parkClear(entry, x, y, .3);
    edge(park.lawn, PAVEMENT_LEVEL + .02, fits); scatter(park.lawn, PAVEMENT_LEVEL + .02, fits);
    if (!park.square) lawns.push({ bounds: polygonBounds(park.lawn), fits });
    else for (const walk of entry.walks) for (const p of alongPolyline(walk, 4.5, 2.25)) for (const side of [-1, 1]) {
      const nx = -p.ty * side, ny = p.tx * side;
      sow(p.x + nx * SQUARE_WALK, p.y + ny * SQUARE_WALK, p.tx, p.ty, nx, ny, PAVEMENT_LEVEL + .02, fits);
    }
  }
  // down both sides of a park's walks
  for (const road of CITY.roads) {
    if (road.kind !== 'path') continue;
    const reach = road.profile.halfWidth;
    for (const p of alongPolyline(road.points, 4.5, 2.25)) {
      const lawn = lawns.find(({ bounds: b }) => p.x > b.minX && p.x < b.maxX && p.y > b.minY && p.y < b.maxY);
      if (!lawn) continue;
      for (const side of [-1, 1]) {
        const nx = -p.ty * side, ny = p.tx * side;
        sow(p.x + nx * reach, p.y + ny * reach, p.tx, p.ty, nx, ny, PAVEMENT_LEVEL + .02, lawn.fits);
      }
    }
  }
  // (clear of an island's flower bed or sculpture, in its middle)
  for (const { lawn, deepest } of cityIslands()) {
    const onLawn = within(lawn, .4), bed = deepest?.distance >= 2 ? deepest.point : null;
    const fits = (x, y) => onLawn(x, y) && !(bed && Math.hypot(x - bed.x, y - bed.y) < 4);
    edge(lawn, PAVEMENT_LEVEL + .02, fits); scatter(lawn, PAVEMENT_LEVEL + .02, fits);
  }
}

// The curbside fittings, late and placed by position, so nothing else
// moves: a spot taken is tried again a step or two along the curb
function fittings(placer) {
  for (const block of CITY.blocks) {
    if (block.kerb.length < 3 || islandFor(block.index)) continue;
    const loop = [...block.kerb, block.kerb[0]], perimeter = polylineLength(loop);
    FITTINGS.forEach(({ kind, every, share, room, districts }, k) => {
      if (districts && !districts.has(block.style)) return;
      for (const p of alongPolyline(loop, every, randomAt(block.index, 7440 + k, CITY.seed) * every)) {
        if (randomAt(Math.round(p.x * 2), Math.round(p.y * 2) + 7450 + k, CITY.seed) > share) continue;
        for (const shift of [0, 2, -2, 4, -4]) {
          const q = shift ? pointAlong(loop, ((p.distance + shift) % perimeter + perimeter) % perimeter) : p;
          if (!q) continue;
          const nx = -q.ty, ny = q.tx, x = q.x + nx * KERBSIDE.fitting, y = q.y + ny * KERBSIDE.fitting;
          // (where the curb turns back on itself, in from one side is by the other)
          if (placer.inZone(x, y) || !placer.free(x, y, 5, null, 0, 'shelter') || distanceToPolyline({ x, y }, loop) < KERBSIDE.fitting - .15) continue;
          if (placer.put({ kind, u: x, s: y, yaw: alongYaw(nx, ny) }, room)) break;
        }
      }
    });
  }
}
// A ball or two out on each park's lawn, toward its middle, to knock about
// (see `kick` in loose-props.js): placed by position, so nothing else moves
function balls(placer) {
  for (const entry of cityParks()) {
    const lawn = entry.park.lawn;
    if (entry.park.square || lawn.length < 3) continue;
    const middle = averagePoint(lawn), bounds = polygonBounds(lawn), reach = Math.min(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) * .35;
    for (let k = 0, balls = 0; k < 40 && balls < 2; k++) {
      const a = randomAt(entry.index, 7470 + k, CITY.seed) * Math.PI * 2, r = reach * Math.sqrt(randomAt(entry.index, 7510 + k, CITY.seed));
      const x = middle.x + Math.cos(a) * r, y = middle.y + Math.sin(a) * r;
      if (!insidePolygon({ x, y }, lawn) || placer.inZone(x, y) || pathClear(x, y) < 3 || !parkClear(entry, x, y, 2)) continue;
      if (placer.put({ kind: 'ball', u: x, s: y }, 4)) balls++;
    }
  }
}
// The jumps themselves, on the ground kept for them (see city-jumps.js)
function jumps(placer) {
  for (const site of cityJumps().sites) {
    placer.place({ kind: 'jump', u: site.u, s: site.s, site });
    // (the river jump's other half, in its own cell)
    if (site.far) placer.place({ kind: 'jump', u: site.far.u, s: site.far.s, site, part: 'far' });
    // What says a jump is there, and gives way to a car taking it: cones
    // across the bays before a loading ramp, and a row of barriers across
    // the foot of each half of a river jump
    const marker = (kind, piece, t, a, y) => {
      const ju = Math.sin(piece.heading), js = Math.cos(piece.heading);
      placer.place({ kind, u: piece.u + ju * t + js * a, s: piece.s + js * t - ju * a, yaw: -piece.heading, y });
    };
    if (site.kind === 'loading') {
      const half = site.size.width / 2 - .2;
      [[-21, half], [-18.4, half / 3], [-15.8, -half / 3], [-13.2, -half]].forEach(([t, a]) => marker('cone', site, t, a, ROAD_LEVEL));
    } else if (site.kind === 'river') {
      // (the middle one set back: a car meets one whatever its line, and
      // someone on foot walks between them)
      for (const half of site.halves) for (const [t, a] of [[2.2, -2.6], [3.8, 0], [2.2, 2.6]]) marker('barrier', half, t, a, PAVEMENT_LEVEL + .02);
    }
  }
}
