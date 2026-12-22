import { CITY, cityStyleDistrict } from './world/city.js';
import { navGraph } from './world/nav-graph.js';
import { randomAt } from './world/route.js';
import { landmarkSite, venueFits } from './world/landmark-site.js';
import { TALL_PLACES } from './world/city-places.js';
import { averagePoint, calcPolygonArea, distanceToPolyline } from './mapgen/polygon-util.js';

// Where the tall landmarks stand (see TALL_PLACES): the steeples, stacks and
// towers that rise over the roofs. They are dealt after every other venue,
// onto lots and blocks the others left, so a city's other places stay where
// they were. Each kind asks for what suits it (a street that runs up to it
// and stops, a corner, the water, a park, a busy street), and they keep well
// apart, so each has a stretch of the skyline to itself.
const APART = [460, 400, 340, 290, 240], CLEAR = [190, 175, 160];
const LEAST_LOT = 220, LEAST_BLOCK = 1500, MOST_BLOCK = 14000;
const STREETS = { main: 1, ring: .8, major: .8, riverbank: .7 };

// The ends of street views: where a street runs into a junction and doesn't
// carry on across it, the way it was going and how far it had run
function vistas() {
  const nav = navGraph(), out = [];
  for (const node of nav.nodes) {
    const arms = node.edges.filter(e => e.kind !== 'path').map(edge => {
      const away = edge.a === node.id ? 1 : -1, p = nav.pose(edge, Math.min(18, edge.length / 2), away), length = Math.hypot(p.u - node.x, p.s - node.y) || 1;
      return { edge, x: (node.x - p.u) / length, y: (node.y - p.s) / length };
    });
    for (const arm of arms) if (arm.edge.length > 45 && !arms.some(other => other !== arm && other.x * arm.x + other.y * arm.y < -.8)) out.push({ x: node.x, y: node.y, tx: arm.x, ty: arm.y, length: arm.edge.length });
  }
  return out;
}

// The lots and blocks one could stand on, `far` its distance from the nearest
// of the city's other venues. What suits it (see `likes`) is worked out only
// for a site some kind asks about.
function candidates(taken, open, used) {
  const out = [], near = (list, p) => { let least = Infinity; for (const { centre: q } of list) least = Math.min(least, (q.x - p.x) ** 2 + (q.y - p.y) ** 2); return Math.sqrt(least); };
  const kinds = Object.keys(TALL_PLACES), lots = kinds.filter(type => !TALL_PLACES[type].whole), blocks = kinds.filter(type => TALL_PLACES[type].whole);
  const add = (polygon, edges, own, area, types) => {
    // (most lots are near a venue, or too small: found out before a rectangle is fitted)
    const middle = averagePoint(polygon);
    if (near(taken, middle) < CLEAR.at(-1) - 25) return;
    const site = landmarkSite({ polygon, edges });
    if (!site || !types.some(type => venueFits(site, type))) return;
    const { centre, width, depth } = site, far = near(taken, centre);
    if (far < CLEAR.at(-1) || near(open, centre) < 60) return;
    out.push({ ...own, polygon, edges, site, centre, far, tall: Infinity, district: cityStyleDistrict(centre.y, centre.x), room: Math.min(1, width * depth / 900), fill: calcPolygonArea(site.rect) / area, features: null });
  };
  CITY.lots.forEach((lot, index) => { if (used.has(CITY.lotBlocks?.[index])) return; const area = calcPolygonArea(lot); if (area >= LEAST_LOT) add(lot, CITY.lotEdges?.[index], { lot: index, salt: index }, area, lots); });
  CITY.blocks.forEach((block, index) => {
    if (block.park || used.has(index) || !(block.inner?.length >= 3) || !(block.kerb?.length >= 3)) return;
    const area = calcPolygonArea(block.inner);
    if (area >= LEAST_BLOCK && area <= MOST_BLOCK) add(block.inner, undefined, { block: index, salt: 100000 + index }, area, blocks);
  });
  return out;
}
// What a site has that a kind might like, each 0 to 1, or null off any street
function featuresOf({ polygon, edges, site }, ends, parks) {
  const { centre, depth, nx, ny } = site;
  const front = CITY.roadIndex.nearest(centre.x - nx * (depth / 2 + 8), centre.y - ny * (depth / 2 + 8), 16, (segment, distance) => segment.road.kind === 'path' ? Infinity : distance);
  if (!front) return null;
  let vista = 0;
  for (const end of ends) {
    const dx = centre.x - end.x, dy = centre.y - end.y, along = dx * end.tx + dy * end.ty;
    if (along < 6 || along > 34 + depth / 2) continue;
    const across = Math.abs(dx * end.ty - dy * end.tx);
    if (across < 9) vista = Math.max(vista, Math.min(1, end.length / 200) * (1 - across / 18));
  }
  const sides = [];
  polygon.forEach((a, i) => { const b = polygon[(i + 1) % polygon.length], l = a.distanceTo(b); if ((edges?.[i] ?? 'street') === 'street' && l > 5) sides.push([(b.x - a.x) / l, (b.y - a.y) / l]); });
  const wet = r => [0, 1, 2, 3, 4, 5, 6, 7].some(k => CITY.mask.at(centre.x + Math.cos(k * Math.PI / 4) * r, centre.y + Math.sin(k * Math.PI / 4) * r));
  let green = Infinity;
  for (const { ring, x, y, reach } of parks) if (Math.hypot(centre.x - x, centre.y - y) < reach + 90) green = Math.min(green, distanceToPolyline(centre, ring));
  return { vista, corner: sides.some(([ax, ay]) => sides.some(([bx, by]) => Math.abs(ax * bx + ay * by) < .6)) ? 1 : 0, water: wet(70) ? 1 : wet(110) ? .6 : 0, park: green < 45 ? 1 : green < 90 ? .5 : 0, busy: STREETS[front.road.kind] ?? 0 };
}

const apart = (a, b) => Math.hypot(a.centre.x - b.centre.x, a.centre.y - b.centre.y);
// Deals the tall kinds out: returns [site, type] pairs. `taken` are the sites
// of the city's other venues (with their `centre`, and `block` if they have
// one), `open` the middles of its parks and squares.
export function dealTall(taken, open) {
  const dealt = [], types = Object.keys(TALL_PLACES), hash = (a, b) => randomAt(a, b, CITY.seed), block = site => site.block ?? CITY.lotBlocks?.[site.lot];
  const used = new Set(taken.map(block)), sites = candidates(taken, open, used), ends = vistas();
  const parks = CITY.parkPlans.map(park => { const { x, y } = averagePoint(park.polygon); return { ring: [...park.polygon, park.polygon[0]], x, y, reach: Math.max(...park.polygon.map(p => Math.hypot(p.x - x, p.y - y))) }; });
  // (the kinds that need a block to themselves first, then by how few places
  // suit them; the ones a city has a second of are its own)
  const order = types.slice().sort((a, b) => Number(Boolean(TALL_PLACES[b].whole)) - Number(Boolean(TALL_PLACES[a].whole)) || TALL_PLACES[a].home.length - TALL_PLACES[b].home.length || hash(types.indexOf(a), 7220) - hash(types.indexOf(b), 7220));
  const twice = order.filter(type => hash(types.indexOf(type), 7221) < (TALL_PLACES[type].again ?? 0));
  const place = (type, tries) => {
    const { whole = false, home, likes = {} } = TALL_PLACES[type], salt = 7230 + types.indexOf(type);
    for (const anywhere of tries) {
      const scored = [];
      for (const site of sites) {
        const rank = home.indexOf(site.district);
        if ((site.block !== undefined) !== whole || (rank < 0) !== anywhere || used.has(block(site)) || site.tall < APART.at(-1) || !venueFits(site.site, type)) continue;
        const features = site.features ??= featuresOf(site, ends, parks) ?? false;
        if (!features) continue;
        let score = -Math.max(0, rank) * .35 + site.fill + site.room * .5 + hash(site.salt, salt) * 1.2;
        for (const [what, weight] of Object.entries(likes)) score += features[what] * weight;
        scored.push([score, site]);
      }
      for (const gap of APART) for (const clear of CLEAR) {
        let best = null, bestScore = -Infinity;
        for (const [score, site] of scored) if (score > bestScore && site.tall >= gap && site.far >= clear) { best = site; bestScore = score; }
        if (!best) continue;
        dealt.push([best, type]); used.add(block(best));
        for (const site of sites) site.tall = Math.min(site.tall, apart(site, best));
        return true;
      }
    }
    return false;
  };
  for (const type of order) place(type, [false, true]);
  for (const type of twice) place(type, [false]);
  return dealt;
}
