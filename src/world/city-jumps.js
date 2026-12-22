import { CITY, PolygonIndex, cityStyleDistrict } from './city.js';
import { ROAD_LEVEL, PAVEMENT_LEVEL, waterAt, surfaceAt } from './city-route.js';
import { navGraph } from './nav-graph.js';
import { randomAt } from './route.js';
import { cityParks, parkClear } from './city-parks.js';
import { yardDrive } from './city-yards.js';
import { cityPlaces } from '../city-exploration.js';
import { insidePolygon, distanceToPolyline, polygonBounds, calcPolygonArea } from '../mapgen/polygon-util.js';

// Things to jump (see CarAir), placed once a city from its streets, parks and
// river, each where it makes sense and each with something to clear:
//   - a loading ramp left in a parking bay, facing the traffic on its side
//     of the street, with a row of parked cars past its lip to fly over and
//     clear bays either side: a run at it behind, somewhere to come down
//     beyond. A couple in every district that parks on its streets.
//   - the river jump: a bridge left unfinished, a half reaching out from
//     each bank and open water between their lips. Each half is a ramp, so
//     it is jumped either way and landed on the other half's slope.
//   - mounds on a park's open lawn, clear of its walks, trees and pond
// Each is a collider with a sloping top (`shape`, see shapeHeight in
// collision.js) that cars, people, loose pieces and the helicopter all stand
// on, and a `jump` the game names and counts. Placed from hashes of where
// they are, never the city's shared random stream.

// A loading ramp: its width, the slope's run and rise, and how much steeper
// it gets toward its lip, where it ends. (It was 1.3 m up with a level top,
// which threw a car flat: ending at its steepest, it leaves nose up.)
const LOADING = { width: 2.8, run: 7, rise: 1.5, curve: .4, flat: 0 };
// Along its curb: RUN_IN of bays kept clear behind it for a run at it; past
// its lip CLEAR of room (a van parked nearer stood in the way of a car's
// nose as it left the lip), then CARS bays whose cars are always there (see
// placeStreetFurniture), then clear bays to come down in: LAND of them at
// least and as many as the street has, up to LAND_MOST. (With 28 m a car
// was down for half a second before the next parked car, on the line it
// had flown.) It stands END from either end of its street, SPACING from
// the next ramp, and no district has more than PER_DISTRICT. BAY is
// city-streets' PARKING_BAY.
const RUN_IN = 28, CLEAR = 4.4, CARS = 3, BAY = 5.6, LAND = 45, LAND_MOST = 90, END = 20, SPACING = 220, PER_DISTRICT = 2;
// The river jump's halves: their width (a street's two lanes), how steep
// each is at its lip and how sharply it kicks up to that (see shapeHeight's
// `power`): a bridge deck, nearly level till its last third. GAP of open
// water between the lips is what the starter car clears flat out, and any
// car with its boost. The river has to be RIVER wide there, the street
// straight for RUN_UP, and two bridges APART.
const BRIDGE = { width: 8, slope: .35, power: 2.7 }, GAP = 30, RIVER = [70, 104], RUN_UP = 90, BRIDGES = 2, APART = 450;
// Where a street ends across the river within SKEW (radians) of straight on,
// the deck is laid from one street's end to the other's
const SKEW = .19;
// Mounds: a park's open lawn gets one for every MOUND_AREA m² of it, at most
// MOUND_MOST, MOUND_APART meters apart
const MOUND_AREA = 5500, MOUND_MOST = 4, MOUND_APART = 34;

let planned = null;
// The city's jumps: `sites` (each placed piece and its collider), `zones`,
// outlines nothing else is put in (the bays either side of a loading ramp,
// the promenade under a river jump's halves and the water between them), and
// `rows`, the bays past a loading ramp where a car is always parked
export function cityJumps() {
  if (planned) return planned;
  const nav = navGraph(), sites = [], zones = new PolygonIndex(), rows = new PolygonIndex(), used = new Set();
  for (const site of [...loadingRamps(nav, used), ...riverJumps(nav, used), ...mounds()]) {
    sites.push(site);
    for (const outline of site.keep) zones.add(outline, true);
    if (site.cars) rows.add(site.cars, true);
  }
  sites.forEach((site, index) => { site.id = index; });
  planned = { sites, zones, rows };
  return planned;
}
// Whether (u, s) is in a jump's zone, where nothing else stands
export const inJumpZone = (u, s) => cityJumps().zones.find(u, s) !== null;
// Whether a parking bay at (u, s) is one of the row past a loading ramp,
// where a car is always parked: the cars the ramp is there to jump
export const inJumpRow = (u, s) => cityJumps().rows.find(u, s) !== null;

// A rectangle `length` along (ju, js) from (u, s) and `width` across it, as
// map points ({ x: u, y: s }), and grown by `margin` all round
function strip(u, s, ju, js, length, width, margin = 0) {
  const ru = js, rs = -ju, half = width / 2 + margin;
  const at = (along, across) => ({ x: u + ju * along + ru * across, y: s + js * along + rs * across });
  return [at(-margin, -half), at(-margin, half), at(length + margin, half), at(length + margin, -half)];
}
// A ramp's collider shape (see shapeHeight), from its foot (u, s) up (ju, js)
function rampShape(u, s, ju, js, { run, rise, curve = 0, flat = 0, power }, base) {
  return { kind: 'ramp', x: u, z: -s, dx: ju, dz: -js, run, rise, curve, flat, power, base };
}
// Whether an edge runs straight (within `tolerance` radians) from `from` to `to` along it
function straight(nav, edge, from, to, tolerance = .05) {
  const first = nav.pose(edge, from, 1, 0);
  for (let d = from + 4; d <= to; d += 4) {
    const p = nav.pose(edge, Math.min(d, to), 1, 0);
    if (first.tx * p.tx + first.ty * p.ty < Math.cos(tolerance)) return false;
  }
  return true;
}
// Where a jump is, for its name in the notebook: the nearest place within
// reach that no other jump is named by, else its district
function whereabouts(u, s, used) {
  let best = null, nearest = 320;
  for (const place of cityPlaces()) {
    const d = Math.hypot(place.u - u, place.s - s);
    if (d < nearest && !used.has(place.name)) { nearest = d; best = place; }
  }
  let name = best ? best.name : cityStyleDistrict(s, u);
  for (let n = 2; used.has(name); n++) name = `${best ? best.name : cityStyleDistrict(s, u)} ${n}`;
  used.add(name);
  return name;
}

// Loading ramps in the parking bays of straight streets, clear of driveways,
// park gates and the venues' doors
function loadingRamps(nav, used) {
  // What opens onto a curb, each a point and how far to keep from it
  const openings = [...cityPlaces().map(place => ({ x: place.entrance.u, y: place.entrance.s, r: 22 })),
    ...(CITY.parkLayouts ?? []).flatMap(layout => layout.gates.map(gate => ({ x: gate.street.x, y: gate.street.y, r: 16 }))),
    ...CITY.blocks.map(block => yardDrive(block.index)).filter(Boolean).map(drive => ({ x: drive.mouth.x, y: drive.mouth.y, r: drive.width / 2 + 9 }))];
  // (from its foot: the ramp, the room past its lip, the row of cars, the landing)
  const length = LOADING.run + LOADING.flat, row = length + CLEAR, landing = row + CARS * BAY, ahead = landing + LAND;
  const candidates = [];
  for (const edge of nav.edges) {
    const profile = edge.profile;
    if (!profile.parking || edge.kind === 'path' || edge.length < 2 * END + RUN_IN + ahead) continue;
    const middle = nav.pose(edge, edge.length / 2, 1, 0), district = cityStyleDistrict(middle.s, middle.u);
    // (only what is near this street is asked about along it)
    const near = openings.filter(o => Math.hypot(o.x - middle.u, o.y - middle.s) < edge.length / 2 + 60);
    const clear = point => !near.some(o => Math.hypot(o.x - point.x, o.y - point.y) < o.r);
    // (in the bay and a little over its line, its outer edge at the curb)
    const across = profile.halfWidth - LOADING.width / 2;
    // Its foot `a` along the edge, the traffic on its side (`side`) going the
    // way the edge runs or against it: a run at it behind, the cars and the
    // landing ahead
    for (const side of [1, -1]) for (let a = END; a <= edge.length - END; a += 10) {
      // (clear bays beyond its row for as far as the street runs on)
      const land = Math.min(LAND_MOST, (side > 0 ? edge.length - END - a : a - END) - landing), reach = landing + land;
      const lo = side > 0 ? a - RUN_IN : a - reach, hi = side > 0 ? a + reach : a + RUN_IN;
      if (land < LAND || lo < END || hi > edge.length - END + 1e-6) continue;
      const p = nav.pose(edge, a, 1, 0), u = p.u + p.ty * side * across, s = p.s - p.tx * side * across;
      const ju = p.tx * side, js = p.ty * side, at = t => ({ x: u + ju * t, y: s + js * t });
      // Nothing opens onto its cones, the ramp or its row of cars, and none of it is over the water
      let free = true;
      for (let t = -23; t <= landing + 2 && free; t += 3) free = clear(at(t));
      for (let t = -RUN_IN; t <= reach && free; t += 7) free = !waterAt(at(t).y, at(t).x);
      if (!free || !straight(nav, edge, lo, hi)) continue;
      candidates.push({ edge, a, side, u, s, ju, js, land, district, score: randomAt(edge.id * 131 + Math.round(a), side > 0 ? 7501 : 7502, CITY.seed) });
    }
  }
  const chosen = [], per = new Map();
  for (const c of candidates.sort((a, b) => a.score - b.score)) {
    if ((per.get(c.district) ?? 0) >= PER_DISTRICT || chosen.some(o => Math.hypot(o.u - c.u, o.s - c.s) < SPACING)) continue;
    chosen.push(c); per.set(c.district, (per.get(c.district) ?? 0) + 1);
  }
  const wide = LOADING.width + .2;
  // (the landing's bays kept clear along the curb as it runs: a street straight
  // within 3 degrees still drifts a meter and a half off a line over 100 m,
  // and a parked car stood in the landing on seed 7)
  const landingBays = (edge, a, side, land) => {
    const across = edge.profile.halfWidth - LOADING.width / 2, pieces = [];
    for (let t = landing; t < landing + land - 1e-6; t += 10) {
      const p = nav.pose(edge, a + side * t, 1, 0);
      pieces.push(strip(p.u + p.ty * side * across, p.s - p.tx * side * across, p.tx * side, p.ty * side, Math.min(10.5, landing + land - t), wide));
    }
    return pieces;
  };
  return chosen.map(({ edge, a, side, u, s, ju, js, land }) => ({
    kind: 'loading', name: 'Loading ramp', where: whereabouts(u, s, used), u, s, heading: Math.atan2(ju, js), edge,
    outline: strip(u, s, ju, js, length, LOADING.width), shape: rampShape(u, s, ju, js, LOADING, ROAD_LEVEL), top: ROAD_LEVEL + LOADING.rise,
    // (how far along from its foot the bays behind it are clear, and its row of cars stands)
    size: LOADING, runIn: RUN_IN, row: [row, landing], land,
    keep: [strip(u - ju * RUN_IN, s - js * RUN_IN, ju, js, RUN_IN + row, wide), ...landingBays(edge, a, side, land)],
    cars: strip(u + ju * row, s + js * row, ju, js, CARS * BAY, wide),
    // (how far from where it left the ramp, and not down on a roof: over the
    // cars, then what the starter car reaches flat out, then what takes a
    // boost or a quicker car)
    stars: [24, 35, 48],
    runup: { u: u - ju * RUN_IN, s: s - js * RUN_IN, heading: Math.atan2(ju, js) },
  }));
}

// The river jumps, each off the end of a street running straight at the
// river: across the bank road, up over the promenade and out over the water
// toward the other half, which comes back from the far bank the same way
function riverJumps(nav, used) {
  if (!CITY.hasRiver) return [];
  const bank = new Set(nav.edges.filter(edge => edge.kind === 'riverbank'));
  if (!bank.size) return [];
  const bridges = (CITY.bridges ?? []).map(bridge => bridge.points), parks = cityParks().filter(entry => !entry.park.square && entry.park.lawn.length >= 3);
  // The streets that end at a bank road (not a boulevard: its median would
  // run onto the deck), each with the way it runs away from the river and
  // the middle of its mouth at the bank road's far curb
  const ends = [];
  for (const node of nav.nodes) {
    const along = node.edges.find(edge => bank.has(edge));
    if (!along) continue;
    for (const edge of node.edges) {
      if (bank.has(edge) || edge.kind === 'path' || edge.kind === 'riverbank' || edge.profile.median || edge.length < 60) continue;
      const end = edge.a === node.id ? 0 : edge.length, toward = end ? 1 : -1;
      const tail = nav.pose(edge, end - toward * 2, 1, 0), ju = tail.tx * toward, js = tail.ty * toward;
      const run = len => edge.length >= len + 10 && straight(nav, edge, end ? edge.length - len : 0, end ? edge.length : len, .06);
      if (!run(50)) continue;
      const half = along.profile.halfWidth;
      ends.push({ node, along, ju, js, long: run(RUN_UP), u: node.x + ju * (half + .3), s: node.y + js * (half + .3) });
    }
  }
  const candidates = [];
  for (const from of ends) {
    const { node, along, ju, js } = from;
    if (!from.long) continue;
    // It has to meet the river square on (the bank road's way, where they meet)
    const across = nav.pose(along, along.a === node.id ? 1 : along.length - 1, 1, 0);
    if (Math.abs(ju * across.ty - js * across.tx) < Math.cos(.45)) continue;
    // Straight on, or toward a street that ends on the other bank nearly in
    // line: a run at it from that side too, and somewhere to go having landed
    const ways = [{ du: ju, ds: js, to: null }];
    for (const to of ends) {
      const dx = to.u - from.u, dy = to.s - from.s, span = Math.hypot(dx, dy);
      if (to === from || span < RIVER[0] || span > RIVER[1] + 40) continue;
      const du = dx / span, ds = dy / span;
      // (the two streets face each other, and the line between their ends is nearly both their ways)
      if (du * ju + ds * js < Math.cos(SKEW) || -(du * to.ju + ds * to.js) < Math.cos(SKEW)) continue;
      ways.push({ du, ds, to });
    }
    for (const { du, ds, to } of ways) {
      const at = t => ({ x: from.u + du * t, y: from.s + ds * t });
      // The quay walls say where the banks are (the water mask is in 4 m
      // cells): the near one, then the far one across open water
      const near = quayCrossing(from.u, from.s, du, ds, 0, 34);
      if (!near || near.t < 2) continue;
      const far = quayCrossing(from.u, from.s, du, ds, near.t + 20, near.t + RIVER[1]);
      if (!far || far.t - near.t < RIVER[0]) continue;
      let open = true;
      for (let t = near.t + 3; t < far.t - 3 && open; t += 3) open = waterAt(at(t).y, at(t).x);
      // (both walls near enough square to the jump for a half to stand on)
      if (!open || [near, far].some(wall => Math.abs(du * wall.ws - ds * wall.wu) < Math.cos(.6))) continue;
      // The far bank's road, to come down onto: how far past its wall its
      // carriageway begins. Each half's foot is the same way back from its
      // own wall, as far as the narrower promenade allows. (Mirrored off the
      // near bank's, the far foot was out in the road where that promenade
      // was the narrower, and a river went without its jump.)
      let kerb = 1;
      while (kerb < 30 && surfaceAt(at(far.t + kerb).y, at(far.t + kerb).x) !== 'road') kerb += .5;
      if (kerb >= 30 || kerb < 3) continue;
      const shore = Math.min(near.t, kerb - .3), reach = (far.t - near.t - GAP) / 2, foot = at(near.t - shore), other = at(far.t + shore);
      if (surfaceAt(foot.y, foot.x) !== 'pavement' || surfaceAt(other.y, other.x) !== 'pavement') continue;
      // Clear of every bridge by a good way, over the whole flight
      if (bridges.some(line => line.some(p => distanceToPolyline(p, [foot, other]) < 70))) continue;
      // (failing a street to carry on down, a park's lawn beyond the far
      // bank road rather than a row of housefronts)
      const lawn = !to && [26, 42].every(d => parks.some(entry => insidePolygon(at(far.t + shore + d), entry.park.lawn)));
      const score = (to ? (1 - Math.min(du * ju + ds * js, -(du * to.ju + ds * to.js))) * 20 : lawn ? .6 : 1.2) + randomAt(node.id, 7511, CITY.seed) * .3;
      candidates.push({ from, to, du, ds, foot, other, shore, reach, score });
    }
  }
  const chosen = [];
  for (const c of candidates.sort((a, b) => a.score - b.score)) {
    if (chosen.length >= BRIDGES) break;
    if (!chosen.some(o => Math.hypot(o.foot.x - c.foot.x, o.foot.y - c.foot.y) < APART)) chosen.push(c);
  }
  return chosen.map(({ from, to, du, ds, foot, other, shore, reach }) => {
    const run = shore + reach, size = { width: BRIDGE.width, run, rise: BRIDGE.slope * run / BRIDGE.power, power: BRIDGE.power, flat: 0 };
    const heading = Math.atan2(du, ds), top = PAVEMENT_LEVEL + size.rise;
    // A half: its foot, the way it climbs, its collider and the quay wall it crosses
    const half = (u, s, hu, hs) => ({
      u, s, heading: Math.atan2(hu, hs), size, shore, top,
      outline: strip(u, s, hu, hs, run, size.width), shape: rampShape(u, s, hu, hs, size, PAVEMENT_LEVEL),
      lip: { u: u + hu * run, s: s + hs * run },
    });
    const near = half(foot.x, foot.y, du, ds), far = half(other.x, other.y, -du, -ds);
    // A run at it from each bank, for a car fished out of the river: up the
    // street on this side, and on the far one its street or the bank road
    const runups = [{ u: from.u - from.ju * (RUN_UP + 12), s: from.s - from.js * (RUN_UP + 12), heading: Math.atan2(from.ju, from.js) },
      to ? { u: to.u - to.ju * 62, s: to.s - to.js * 62, heading: Math.atan2(to.ju, to.js) } : { u: other.x + du * 12, s: other.y + ds * 12, heading: heading + Math.PI }];
    return {
      kind: 'river', name: 'River jump', where: whereabouts((foot.x + other.x) / 2, (foot.y + other.y) / 2, used), ...near, far, halves: [near, far], gap: GAP, twoWay: Boolean(to),
      // Nothing on the promenade under either half (a gap in the railing,
      // the lamps and benches cleared), nor on the water between them
      keep: [strip(near.u, near.s, du, ds, run, size.width, 3), strip(far.u, far.s, -du, -ds, run, size.width, 3), strip(near.lip.u, near.lip.s, du, ds, GAP, 34)],
      // (no coping where a half crosses its quay wall: it would stand through the deck)
      quays: [near, far].map(h => { const hu = Math.sin(h.heading), hs = Math.cos(h.heading); return strip(h.u + hu * (shore - 1.5), h.s + hs * (shore - 1.5), hu, hs, 3, size.width + .3); })
        .map(outline => ({ outline, bounds: polygonBounds(outline) })),
      // (onto the other half, and stars for how far down it or past it)
      stars: [GAP, GAP + 12, GAP + 24],
      runup: runups[0], runups,
    };
  });
}
// Where the line from (u, s) along (ju, js) first crosses a quay wall, from
// `from` to `to` meters along it: how far, and the wall's way there
function quayCrossing(u, s, ju, js, from, to) {
  const ax = u + ju * from, ay = s + js * from, bx = u + ju * to, by = s + js * to;
  const minX = Math.min(ax, bx), maxX = Math.max(ax, bx), minY = Math.min(ay, by), maxY = Math.max(ay, by);
  let best = null;
  for (const wall of CITY.walls) for (let i = 0; i < wall.length - 1; i++) {
    const p = wall[i], q = wall[i + 1];
    if (Math.max(p.x, q.x) < minX || Math.min(p.x, q.x) > maxX || Math.max(p.y, q.y) < minY || Math.min(p.y, q.y) > maxY) continue;
    const ex = q.x - p.x, ey = q.y - p.y, denom = ju * ey - js * ex;
    if (Math.abs(denom) < 1e-9) continue;
    const dx = p.x - u, dy = p.y - s, t = (dx * ey - dy * ex) / denom, k = (dx * js - dy * ju) / denom;
    if (t < from || t > to || k < 0 || k > 1 || (best && t >= best.t)) continue;
    const length = Math.hypot(ex, ey);
    best = { t, wu: ex / length, ws: ey / length };
  }
  return best;
}
// Whether (u, s) is on a quay wall a river jump crosses, where the wall's
// coping stops (see buildStreetSurfaces)
export function onJumpQuay(u, s) {
  const p = { x: u, y: s };
  return cityJumps().sites.some(site => site.quays?.some(({ outline, bounds }) => u >= bounds.minX && u <= bounds.maxX && s >= bounds.minY && s <= bounds.maxY && insidePolygon(p, outline)));
}

// Mounds on the parks' open lawns (not the squares): where the groves leave
// the grass open, clear of the walks, the pond, the plaza and the lawn's edge
function mounds() {
  const sites = [];
  for (const entry of cityParks()) {
    const park = entry.park, lawn = park.lawn;
    if (park.square || lawn.length < 3) continue;
    const bounds = polygonBounds(lawn), area = calcPolygonArea(lawn), ring = [...lawn, lawn[0]];
    const wanted = Math.min(MOUND_MOST, Math.floor(area / MOUND_AREA));
    const grove = (x, y) => CITY.field.noise2D(x / 75 + entry.index * 13, y / 75 - entry.index * 7);
    const candidates = [];
    for (let x = bounds.minX + 12; x < bounds.maxX - 12; x += 9) for (let y = bounds.minY + 12; y < bounds.maxY - 12; y += 9) {
      const salt = Math.round(x) * 7919 + Math.round(y);
      const rx = 8 + randomAt(salt, 7521, CITY.seed) * 5, rz = rx * (.62 + randomAt(salt, 7522, CITY.seed) * .3), reach = rx + 3;
      const p = { x, y };
      if (!insidePolygon(p, lawn) || distanceToPolyline(p, ring) < reach + 2 || grove(x, y) > -.12) continue;
      if (!parkClear(entry, x, y, reach) || nearPath(x, y, reach + 2)) continue;
      candidates.push({ x, y, rx, rz, salt, score: grove(x, y) + randomAt(salt, 7523, CITY.seed) * .3 });
    }
    const chosen = [];
    for (const c of candidates.sort((a, b) => a.score - b.score)) {
      if (chosen.length >= wanted) break;
      if (chosen.some(o => Math.hypot(o.x - c.x, o.y - c.y) < MOUND_APART + o.rx + c.rx)) continue;
      chosen.push(c);
    }
    for (const { x, y, rx, rz, salt } of chosen) {
      const height = rx * (.12 + randomAt(salt, 7524, CITY.seed) * .06), angle = randomAt(salt, 7525, CITY.seed) * Math.PI;
      const cos = Math.cos(angle), sin = Math.sin(angle), base = PAVEMENT_LEVEL + .02;
      // (its outline a little outside the hump, so a wheel meets it at the lawn)
      const outline = Array.from({ length: 16 }, (_, k) => {
        const t = k / 16 * Math.PI * 2, a = Math.cos(t) * (rx + .2), b = Math.sin(t) * (rz + .2);
        return { x: x + a * cos - b * sin, y: y + a * sin + b * cos };
      });
      // (the collider lies with z south, so the ellipse turns the other way)
      sites.push({
        kind: 'mound', name: 'Mound', where: null, u: x, s: y, heading: angle, outline, top: base + height,
        shape: { kind: 'mound', x, z: -y, rx, rz, cos, sin: -sin, height, base }, size: { rx, rz, height, angle },
        keep: [outline.map(p => ({ x: x + (p.x - x) * 1.25, y: y + (p.y - y) * 1.25 }))], stars: null, runup: null,
      });
    }
  }
  return sites;
}
function nearPath(x, y, reach) {
  const road = CITY.roadIndex.nearest(x, y, reach + 12, (segment, distance) => distance - segment.road.profile.halfWidth);
  return Boolean(road && road.score < reach);
}
