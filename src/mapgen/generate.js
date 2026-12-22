import Vector from './vector.js';
import { mulberry32 } from './random.js';
import TensorField from './tensor-field.js';
import { RK4Integrator } from './integrator.js';
import StreamlineGenerator from './streamlines.js';
import WaterGenerator from './water-generator.js';
import Graph from './graph.js';
import PolygonFinder from './polygon-finder.js';
import { RoadIndex } from './road-index.js';
import { averagePoint, calcPolygonArea, offsetPolygon, insidePolygon, insideIndexed, polygonCentroid, bufferPolyline, polygonBounds, polylineLength } from './polygon-util.js';
import { islandRing } from './island.js';
import { layGrids, layCentre, grandAvenue } from './street-field.js';
import { filletPolyline, closeLoop, clipInside, circuses, cleanNetwork, spreadJunctions, pruneNetwork, joinCorners, easeKinks, endJoints, looseEnds, mendEnds } from './road-network.js';
import { frontageLots, throughLots, chamferAcute } from './lots.js';
import { islandOutline, landAndWater } from './shore.js';
import { insetPolygon, difference, solids } from './booleans.js';
import { CLASS_PROFILES, PROFILES, RESERVE, reserved, assignProfiles } from './road-hierarchy.js';
import { parkLayout, deepestPoint } from './park-paths.js';
import { infillStreets } from './infill.js';
import GridStorage from './grid-storage.js';
import { landRaster, planDistricts, settleDistricts } from './districts.js';

// The whole MapGenerator pipeline in meters, seeded: an island and the ring
// road round its edge, a tensor field of a few grids, a river, main, major
// and minor roads, parks, then blocks and lots. x runs east and y runs north.
//
// Road widths are the game's street profiles (see road-hierarchy.js); the
// generator needs them for setbacks, and the world draws them.
export const ROAD_PROFILES = CLASS_PROFILES;
export const SIDEWALK = 4.7;
// From the edge of a road's reserve to its lot line: the pavement the lots
// were laid out behind, before it took its share of the road (see RESERVE)
const LOT_SETBACK = SIDEWALK - RESERVE;
// How round each class of road bends, at most, in meters
const BEND_RADIUS = { main: 80, major: 60, minor: 35, path: 14 };

export const DEFAULT_OPTIONS = {
  seed: 1, width: 2880, height: 2160,
  minor: { dsep: 90, dtest: 60, dstep: 4, dlookahead: 160, dcirclejoin: 20, joinangle: .1, pathIterations: 900, seedTries: 100, simplifyTolerance: 2, collideEarly: 0 },
  major: { dsep: 400, dtest: 140, dlookahead: 700 },
  main: { dsep: 1400, dtest: 600, dlookahead: 1800 },
  water: { riverNoise: { noiseEnabled: true, noiseSize: 150, noiseAngle: 20 }, riverBankSize: 14, riverSize: 58, pathIterations: 10000, simplifyTolerance: 5, riverRadius: 90 },
  noise: { globalNoise: false, noiseSizePark: 80, noiseAnglePark: 90, noiseSizeGlobal: 150, noiseAngleGlobal: 20 },
  // A big park is a face of the main and major roads no bigger than maxArea,
  // chosen before the minor roads, which stop at its edge (park-paths.js lays
  // out its walks). Small parks are finished blocks between smallArea[0] and
  // [1], picked last.
  parks: { big: 1, small: 6, clusterBig: false, maxLength: 80, minArea: 2000, maxArea: 280000, bigArea: 110000, smallArea: [4500, 30000], spacing: 320 },
  // Lots in a strip round each block (see lots.js); style(centre, district,
  // downtown) may give each block its own depth and frontages. Thin blocks
  // are cut across into lots between minArea and twice that.
  lots: { maxLength: 400, minArea: 380, downtownMinArea: 640, style: null },
  // The island inside the ring road is `land` of width x height, whatever its
  // shape (see island.js). Streets within `align` meters of the ring turn to
  // meet it square.
  island: { land: .88, inset: 45 }, ring: { align: 300 },
  // The city is an island whose edge is a harbor all round: the shore is a
  // quay wall `quay` beyond the curb of the ring road, and the sea runs on to
  // the edge of the world.
  shore: { quay: 6.5, sea: 2400 },
  // Every dead end reaches the next street or is cut back to its last junction:
  // a road that stops inside a block would run under its pavement and lots
  network: { stub: 18, reach: 150, keepOver: Infinity },
  // Meters of boulevard every city has (the longest avenues through the
  // middle are promoted), the share of cities that may have an avenue cut
  // straight across the grids (see grandAvenue), and style(point, district,
  // downtown), the profile name for a side street there (see
  // road-hierarchy.js)
  streets: { boulevards: 2700, grand: .3, style: null },
  // One district each of `downtown`, `midtown` and `styles`, made of whole
  // superblocks (see districts.js). `shares` is the least and most of the land
  // each may want, by style: the city draws its own, and those of `styles`
  // share what the center leaves. A style's `prefer` { downtown, water } says
  // whether it would be near (-) or far from (+) downtown and the water.
  // `winding` gives a style rotational noise { angle, size } over its streets.
  // `cell` is the raster they are laid out on, in meters.
  districts: { cell: 16, styles: [], downtown: null, midtown: null, shares: {}, prefer: {}, winding: {} },
  river: true,
};

function merge(base, extra) {
  const out = { ...base };
  for (const [key, value] of Object.entries(extra ?? {})) {
    out[key] = value && typeof value === 'object' && !Array.isArray(value) && base[key] && typeof base[key] === 'object' ? merge(base[key], value) : value;
  }
  return out;
}

// A city run straight through its stages
export function generateCityMap(options = {}) { return finish(generateCityStages(options)); }
// A staged build run to its end, its stages passed over
export function finish(stages) {
  for (;;) { const { done, value } = stages.next(); if (done) return value; }
}

// The city in stages: yields the name of each as it begins, so a page can
// show what it is building (see loading-status.js), and returns the city
export function* generateCityStages(options = {}) {
  const o = merge(DEFAULT_OPTIONS, options), seed = o.seed >>> 0, random = mulberry32(seed);
  const timings = {}, started = performance.now();
  let mark = started;
  const lap = name => { const now = performance.now(); timings[name] = Math.round(now - mark); mark = now; };
  yield 'coast';
  // The ring road is the island's outline, a shape of its own in every city
  // (from its own random numbers), and the domain is the box round it
  const ring = islandRing({ area: o.width * o.height * o.island.land }, mulberry32(seed ^ 0x51ab0c3d)), box = polygonBounds(ring);
  const width = box.maxX - box.minX + 2 * o.island.inset, height = box.maxY - box.minY + 2 * o.island.inset;
  const ringPolygon = ring.slice(0, -1), ringArea = offsetPolygon(ringPolygon, 3);
  const origin = new Vector(-width / 2, -height / 2), dimensions = new Vector(width, height);
  const field = new TensorField({ ...o.noise }, random);
  layGrids(field, ringPolygon, Math.hypot(width, height), random);

  const minorParams = { ...o.minor }, majorParams = { ...minorParams, ...o.major }, mainParams = { ...minorParams, ...o.main };
  // (two reaches of a river no nearer than both their bank roads need)
  const waterParams = { riverApart: 2 * (o.water.riverSize + reserved(PROFILES.riverbank)), ...minorParams, ...o.water };
  const integrator = new RK4Integrator(field, minorParams);
  const water = new WaterGenerator(integrator, origin, dimensions, waterParams, field, random);
  if (o.river) water.createRiver(ringPolygon);
  // (the river runs through; the streets stop just past the ring)
  field.land = ringArea;
  lap('water');
  yield 'streets';
  // The districts are planned before the streets, whose middle and winding
  // depend on them, and settled once the avenues are there (see districts.js).
  // They have their own random numbers: a draw more or less there leaves the
  // generator's own as they were.
  const districtRandom = mulberry32(seed ^ 0x2c1b3c6d);
  const raster = landRaster(origin, dimensions, o.districts.cell, p => field.onLand(p));
  const plan = planDistricts(o.districts, raster, districtRandom), { centre } = plan;
  const downtownReach = plan.districts.find(d => d.role === 'downtown')?.radius ?? plan.radius * .35;
  layCentre(field, centre, downtownReach, random);
  // 0 at the middle of town, 1 at the edge of a round downtown
  const downtown = { x: centre.x, y: centre.y, radius: downtownReach };
  const downtownDistance = p => Math.hypot(p.x - downtown.x, p.y - downtown.y) / downtown.radius;
  // The streets of a neighborhood with noise wind (not the river, which has
  // its own): the avenues about where it is planned to be, the side streets
  // where it is
  const winding = shareOf => Object.entries(o.districts.winding).filter(([style]) => plan.districts.some(d => d.style === style)).map(([style, noise]) => ({ ...noise, share: shareOf(style) }));
  field.districtNoise = winding(plan.shareOf);
  // A road not traced from the field as it is now, as an existing streamline
  // of the family that runs along it at each point, as MapGenerator keeps its
  // coast: a street beside it stays a street's spacing from it, and the
  // streets across it run on to it
  const asStreamline = line => {
    const grids = { majorGrid: new GridStorage(dimensions, origin, minorParams.dsep), minorGrid: new GridStorage(dimensions, origin, minorParams.dsep) };
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i], b = line[i + 1], length = a.distanceTo(b), steps = Math.ceil(length / minorParams.dstep);
      if (!length) continue;
      const tx = (b.x - a.x) / length, ty = (b.y - a.y) / length;
      for (let k = 0; k < steps; k++) {
        const p = new Vector(a.x + tx * length * k / steps, a.y + ty * length * k / steps);
        if (!field.onLand(p)) continue;
        const major = field.samplePoint(p).getMajor();
        (Math.abs(major.x * tx + major.y * ty) >= Math.SQRT1_2 ? grids.majorGrid : grids.minorGrid).addSample(p);
      }
    }
    return grids;
  };
  const asStreamlines = roads => roads.allStreamlinesSimple.map(asStreamline);
  // Near the ring the streets turn to meet it square or run along it. (The
  // avenues are left their own spacing, which the ring would crowd out.)
  // (its longer chords are near enough)
  field.alignWith([...ringPolygon.filter((p, i) => i % 3 === 0), ringPolygon[0]], o.ring.align);
  // An avenue through the middle of town, in half the cities one across it,
  // and in some one more from there across the grids to the shore. Where
  // there is a circus they meet in the middle of it, and are traced as if it
  // were not there: by its own field an avenue would go round and round it.
  const patches = field.patches, circus = patches.find(patch => patch.radial);
  const middle = circus?.centre ?? new Vector(centre.x + (random() - .5) * downtownReach, centre.y + (random() - .5) * downtownReach);
  const starts = circus || random() < .5 ? [middle, middle] : [middle];
  field.patches = patches.filter(patch => patch !== circus);
  const grand = random() < o.streets.grand ? grandAvenue(field, middle, ringPolygon, water.riverCentre, random) : null;
  // Each class of road is integrated, joined, simplified and then rounded,
  // so everything built on it later sees the final center lines.
  const roads = (params, existing, ignoreRiver, radius, starts = []) => {
    const generator = new StreamlineGenerator(integrator, origin, dimensions, { ...params }, random);
    for (const s of existing) generator.addExistingStreamlines(s);
    field.ignoreRiver = ignoreRiver;
    generator.starts = starts;
    generator.createAllStreamlines();
    field.ignoreRiver = false;
    generator.allStreamlinesSimple = generator.allStreamlinesSimple.map(s => filletPolyline(closeLoop(s), radius));
    return generator;
  };
  lap('districts');
  const main = roads(mainParams, [water], true, BEND_RADIUS.main, starts); lap('main');
  field.patches = patches;
  if (grand) main.allStreamlinesSimple.push(grand);
  const major = roads(majorParams, [water, ...asStreamlines(main)], true, BEND_RADIUS.major); lap('major');
  const pickParks = (streamlines, count, cluster = false, target = 0) => {
    const graph = new Graph(streamlines, minorParams.dstep, false);
    const finder = new PolygonFinder(graph.nodes, { maxLength: o.parks.maxLength }, field);
    finder.findPolygons();
    // A park is a face of the finished network, so it must be closed inside the ring
    // (and not the middle of downtown, which is built up)
    const polygons = finder.polygons.filter(p => { const area = calcPolygonArea(p); return area >= o.parks.minArea && area <= o.parks.maxArea && p.every(v => insideIndexed(v, ringArea)) && p.every(v => downtownDistance(v) > .7) && !insidePolygon(centre, p); }), parks = [];
    // Prefer faces near the size a park should be, then choose among the closest
    if (target) polygons.sort((a, b) => Math.abs(Math.log(calcPolygonArea(a) / target)) - Math.abs(Math.log(calcPolygonArea(b) / target))).splice(Math.max(count * 3, 3));
    if (polygons.length > count) {
      if (cluster) {
        const start = Math.floor(random() * (polygons.length - count));
        for (let i = start; i < start + count; i++) parks.push(polygons[i]);
      } else for (let i = 0; i < count; i++) {
        const park = polygons[Math.floor(random() * polygons.length)];
        if (!parks.includes(park)) parks.push(park);
      }
    } else parks.push(...polygons);
    return parks;
  };
  const bigParks = pickParks(major.allStreamlinesSimple.concat(main.allStreamlinesSimple, water.banks, [ring]), o.parks.big, o.parks.clusterBig, o.parks.bigArea);
  field.parks = bigParks.slice();
  const { neighbourhoods, neighbourhoodAt, districtAt, shareOf, claim, downtown: settled } = settleDistricts(plan, raster, { avenues: [...main.allStreamlinesSimple, ...major.allStreamlinesSimple], parks: bigParks, field, random: districtRandom });
  Object.assign(downtown, settled);
  field.districtNoise = winding(shareOf); lap('superblocks');
  const minor = roads(minorParams, [water, ...asStreamlines(main), major, asStreamline(ring)], false, BEND_RADIUS.minor); lap('minor');
  yield 'junctions';

  let roadList = [];
  for (const points of main.allStreamlinesSimple) roadList.push({ kind: 'main', points });
  for (const points of major.allStreamlinesSimple) roadList.push({ kind: 'major', points });
  for (const points of minor.allStreamlinesSimple) roadList.push({ kind: 'minor', points });
  for (const points of water.banks) roadList.push({ kind: 'riverbank', points });
  // Minor streets stop at a park's edge, carried just across the street
  // round it; the park's own walks are laid out once the streets are final
  for (const park of field.parks) roadList = roadList.flatMap(road => road.kind !== 'minor' ? [road] : clipInside(road.points, park, .6, false).map(points => ({ ...road, points })));
  // Streets end on the ring
  roadList = roadList.flatMap(road => clipInside(road.points, ringPolygon).map(points => ({ ...road, points })));
  roadList.push({ kind: 'ring', points: ring });
  // Loops too small for a block become circuses round a garden
  let circusList;
  ({ roads: roadList, circuses: circusList } = circuses(roadList, { canPlace: p => field.onLand(p) && !field.inParks(p) }));
  // Trim overshoots, carry dead ends on to the next street, drop orphans
  roadList = cleanNetwork(roadList, { ...o.network, halfWidthOf: kind => reserved(ROAD_PROFILES[kind] ?? ROAD_PROFILES.minor),
    canCross: (p, road) => field.onLand(p) && (road.kind === 'path') === field.inParks(p) });
  // Streets stopping on a road a few meters apart meet it in one place, or one gives way
  roadList = spreadJunctions(roadList);
  roadList = pruneNetwork(roadList, { stub: o.network.stub, Graph });
  // Roads meeting end to end at an angle: a dog-leg by a junction goes, any other corner is rounded
  roadList = joinCorners(roadList, { radiusOf: kind => BEND_RADIUS[kind] ?? BEND_RADIUS.minor });
  // and kinks between junctions are eased into curves
  roadList = easeKinks(roadList);
  // A block much wider than the streamlines' spacing gets the street they missed
  roadList = infillStreets(roadList, {
    faces: roads => {
      const graph = new Graph(roads.map(road => road.points), minorParams.dstep, true), faces = new PolygonFinder(graph.nodes, { maxLength: o.lots.maxLength }, field);
      faces.findPolygons();
      return faces.polygons;
    },
    directions: p => { const tensor = field.samplePoint(p); return [tensor.getMajor(), tensor.getMinor()]; },
    canPlace: p => field.onLand(p) && !field.inParks(p),
  });
  // Boulevards, the ring's parkway, avenues, and each district's side streets
  // (the meters of boulevard are for a city the default size: a smaller one has fewer)
  assignProfiles(roadList, { downtownDistance, boulevards: o.streets.boulevards * o.width * o.height / (DEFAULT_OPTIONS.width * DEFAULT_OPTIONS.height),
    streetStyle: p => o.streets.style?.(p, districtAt(p.x, p.y), downtownDistance(p)) ?? 'side' });
  // The streets round a big park can have moved since it was chosen (one cut
  // back where it met the ring at a slant, say, leaving the park open to the
  // block beside it): each park is the face of the finished streets its
  // middle is in, so long as that is still a park's size
  if (bigParks.length) {
    const graph = new Graph(roadList.filter(road => road.kind !== 'path').map(road => road.points), minorParams.dstep, true);
    const faces = new PolygonFinder(graph.nodes, { maxLength: 2000 }, { onLand: p => field.onLand(p), inParks: () => false });
    faces.findPolygons();
    bigParks.forEach((park, i) => {
      const middle = deepestPoint(park)?.point, face = middle && faces.polygons.find(polygon => insidePolygon(middle, polygon));
      if (face && calcPolygonArea(face) <= o.parks.maxArea) bigParks[i] = face;
    });
    field.parks = bigParks.slice();
  }
  // Each big park's walks: gates on its streets, a loop round it and walks
  // across the lawn to a plaza or a pond (see park-paths.js)
  const streetIndex = new RoadIndex(roadList);
  const parkLayouts = bigParks.map(polygon => parkLayout(polygon, {
    sidewalk: LOT_SETBACK, random, pathHalfWidth: PROFILES.path.halfWidth,
    halfWidthAt: (a, b) => reserved(streetIndex.nearest((a.x + b.x) / 2, (a.y + b.y) / 2, 30)?.road.profile ?? PROFILES.avenue),
    streetAt: p => { const hit = streetIndex.nearest(p.x, p.y, 40); return hit && { x: hit.x, y: hit.y, road: hit.road }; },
    junctionNear: (p, road, reach) => Boolean(streetIndex.nearest(p.x, p.y, reach + 14, (segment, distance) => segment.road !== road && distance - reserved(segment.road.profile) < reach ? 0 : Infinity)),
  }));
  for (const layout of parkLayouts) for (const points of layout.paths) roadList.push({ kind: 'path', points, profile: PROFILES.path });
  lap('network');
  let roadIndex = new RoadIndex(roadList), streamlines = roadList.map(road => road.points);
  // The navigation graph keeps dead ends; the lot graph drops them
  let navGraph = new Graph(streamlines, minorParams.dstep, false);
  // (a street the steps above left a little short of the one it met is
  // carried on to it: see mendEnds)
  const loose = looseEnds(navGraph);
  if (loose.length) {
    roadList = mendEnds(roadList, loose, { Graph });
    roadIndex = new RoadIndex(roadList); streamlines = roadList.map(road => road.points);
    navGraph = new Graph(streamlines, minorParams.dstep, false);
  }
  lap('graph');
  const lotGraph = navGraph.trimmed();
  // Each block edge is set back by the width of the road it actually runs
  // along, which the graph knows; the nearest road is only a fallback.
  const edgeProfiles = new Map();
  const nearestProfile = (a, b) => roadIndex.nearest((a.x + b.x) / 2, (a.y + b.y) / 2, 30)?.road.profile ?? ROAD_PROFILES.minor;
  const profileAt = (a, b) => edgeProfiles.get(a)?.get(b) ?? nearestProfile(a, b);
  const finder = new PolygonFinder(lotGraph.nodes, { maxLength: o.lots.maxLength, shrinkSpacing: (a, b) => reserved(profileAt(a, b)) + LOT_SETBACK }, field);
  finder.findPolygons();
  const blockRoads = finder.polygons.map((polygon, f) => {
    const nodes = finder.faceNodes[f], n = polygon.length, roads = [];
    for (let i = 0; i < n; i++) {
      const road = lotGraph.edgeRoads.get(Graph.edgeKey(nodes[i], nodes[(i + 1) % n])) ?? -1;
      roads.push(road);
      if (road < 0) continue;
      const a = polygon[i], b = polygon[(i + 1) % n], profile = roadList[road].profile;
      if (!edgeProfiles.has(a)) edgeProfiles.set(a, new Map());
      if (!edgeProfiles.has(b)) edgeProfiles.set(b, new Map());
      edgeProfiles.get(a).set(b, profile); edgeProfiles.get(b).set(a, profile);
    }
    return roads;
  });
  // A block: its face between the road centerlines, the curb line, and the
  // inner edge of its pavement, which is where its lots begin.
  const blocks = finder.polygons.map((polygon, i) => ({ polygon, roads: blockRoads[i], sidewalk: insetPolygon(polygon, (a, b) => -profileAt(a, b).halfWidth), inner: [], yard: [] }));
  // Where two roads meet at a shallow angle, or a road runs on a few meters
  // past a junction, a block's curb line can reach onto a carriageway, and
  // where a wide road carries on round a bend as a narrower one the corner of
  // its square end can poke into the block on the outside of the bend. The
  // carriageways are cut out of the block, which keeps the rest of it; only a
  // sliver with little left, or a road through its middle, is left as verge.
  // (the corners of each road end where another road carries on from it)
  const ends = [];
  for (const road of roadList) {
    const points = road.points, n = points.length;
    if (road.kind === 'path' || n < 2 || points[0].distanceTo(points[n - 1]) < 1e-6) continue;
    for (const [end, before] of [[points[0], points[1]], [points[n - 1], points[n - 2]]]) {
      const length = end.distanceTo(before);
      if (length >= 1) ends.push({ road, end, tx: (end.x - before.x) / length, ty: (end.y - before.y) / length });
    }
  }
  const meeting = ends.filter(a => ends.some(b => b.road !== a.road && b.end.distanceTo(a.end) < .5));
  // A line round a block fitted to the carriageways, each widthOf(road) to a
  // side: left as it is, cut clear of them, or [] where too little is left
  const fitter = widthOf => {
    const score = carriagewayScorer(widthOf), joints = endJoints(roadList, widthOf), widest = Math.max(...roadList.map(widthOf));
    // How far a point stands outside the nearest carriageway (negative: on it)
    const clearOfRoads = p => { const hit = roadIndex.nearest(p.x, p.y, 25, score); return hit ? hit.score : Infinity; };
    const endCorners = meeting.flatMap(({ road, end, tx, ty }) => {
      const w = widthOf(road) - 1;
      return [-1, 1].map(side => new Vector(end.x - tx * .5 - ty * side * w, end.y - ty * .5 + tx * side * w));
    });
    // (on a carriageway by more than a graze, which only a segment within
    // its width can say: asked of every corner of every block's line)
    const onRoad = p => roadIndex.some(p.x, p.y, widest, (segment, distance, t) => score(segment, distance, t, p.x, p.y) < -.75);
    const poked = polygon => {
      const b = polygonBounds(polygon);
      return endCorners.some(p => p.x > b.minX && p.x < b.maxX && p.y > b.minY && p.y < b.maxY && insidePolygon(p, polygon) && onRoad(p));
    };
    const clear = polygon => !polygon.some(onRoad);
    const fit = line => {
      if (!line.length) return line;
      const reaches = !clear(line);
      if (!reaches && !poked(line)) return line;
      // Cut round the joints if that leaves a clean line; failing that one
      // that reaches onto a road is cut without them, and one only poked is kept
      let kept = clearOfCarriageways(line, roadIndex, widthOf, joints);
      if (!(kept && clear(kept) && !poked(kept))) kept = reaches ? clearOfCarriageways(line, roadIndex, widthOf) : line;
      return kept === line || (kept && clear(kept)) ? kept : [];
    };
    return { fit, joints, clearOfRoads };
  };
  // The lots are measured from each road's reserve (see RESERVE), so a block
  // is whole, cut or broken as its reserve line says, and its curb, fitted to
  // the carriageways as drawn, only follows: a curb that will not fit where
  // the reserve line did stands on that
  const drawn = fitter(road => road.profile.halfWidth), laid = fitter(road => reserved(road.profile)), joints = drawn.joints, clearOfRoads = laid.clearOfRoads;
  const reserveLines = blocks.map(block => {
    const line = insetPolygon(block.polygon, (a, b) => -reserved(profileAt(a, b))), kept = laid.fit(line);
    if (line.length && !kept.length) { block.sidewalk = []; block.broken = true; return null; }
    const kerb = drawn.fit(block.sidewalk);
    block.sidewalk = kerb.length ? kerb : kept;
    if (kept === line) return null;
    block.repaired = true;
    return kept;
  });
  // Land and water for the whole world, from the ring road's promenade and
  // the river's channel
  yield 'waterfront';
  const island = islandOutline(ring, CLASS_PROFILES.ring.halfWidth + o.shore.quay);
  const river = water.hasRiver ? { centre: water.riverCentre, halfWidth: waterParams.riverSize - waterParams.riverBankSize } : null;
  const bounds = { minX: origin.x - o.shore.sea, minY: origin.y - o.shore.sea, maxX: origin.x + width + o.shore.sea, maxY: origin.y + height + o.shore.sea };
  const shore = { island, ...landAndWater({ island, river, bounds }), bounds };
  lap('shore');
  yield 'pavements';
  // Small parks and squares: whole blocks, well apart, away from the water
  const parks = bigParks.map((polygon, i) => ({ polygon, kind: 'park', block: -1, layout: parkLayouts[i] }));
  // The garden in the middle of each circus
  for (const circus of circusList) {
    const index = blocks.findIndex(block => !block.park && calcPolygonArea(block.polygon) < Math.PI * circus.radius ** 2 && insidePolygon(circus.centre, block.polygon));
    if (index < 0) continue;
    blocks[index].park = true;
    parks.push({ polygon: blocks[index].polygon, kind: 'square', block: index, circus: true });
  }
  const squares = o.parks.small + parks.length - bigParks.length;
  const candidates = blocks.map((block, index) => ({ block, index, area: calcPolygonArea(block.polygon), centre: polygonCentroid(block.polygon) }))
    .filter(({ block, area }) => !block.park && area >= o.parks.smallArea[0] && area <= o.parks.smallArea[1] && block.polygon.every(p => field.onLand(p)));
  for (let tries = 0; tries < 60 && parks.length < bigParks.length + squares && candidates.length; tries++) {
    const pick = candidates[Math.floor(random() * candidates.length)];
    if (parks.some(park => polygonCentroid(park.polygon).distanceTo(pick.centre) < o.parks.spacing)) continue;
    pick.block.park = true;
    parks.push({ polygon: pick.block.polygon, kind: 'square', block: pick.index });
  }
  lap('parks');
  finder.shrink();
  const lots = [], lotBlocks = [], lotEdges = [], lotDepths = [];
  const defaultStyle = (centre, district, downtown) => downtown < .7 ? { depth: 28, frontage: [24, 36], corner: [15, 22], minArea: o.lots.downtownMinArea }
    : downtown < 1.2 ? { depth: 25, frontage: [17, 26], corner: [12, 18], minArea: (o.lots.downtownMinArea + o.lots.minArea) / 2 }
      : { depth: 22, frontage: [14, 21], corner: [10, 15], minArea: o.lots.minArea };
  const centres = finder.shrunkPolygons.map((shrunk, index) => {
    const block = blocks[index];
    // A repaired block steps in from the line it was left with
    if (block.repaired) shrunk = insetPolygon(reserveLines[index], -LOT_SETBACK);
    const inner = shrunk.length >= 3 ? chamferAcute(shrunk) : shrunk;
    block.inner = block.broken ? [] : inner;
    const centre = polygonCentroid(block.inner.length >= 3 ? inner : block.polygon);
    block.district = claim(block.polygon, centre);
    return centre;
  });
  // A block with none of its own district across any of its streets (those
  // between went to another, their middles being there) joins the district it
  // shares most street with
  const sides = new Map(), nameOf = p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
  const facing = blocks.map(block => block.polygon.map((a, i) => { const b = block.polygon[(i + 1) % block.polygon.length], p = nameOf(a), q = nameOf(b); return { key: p < q ? p + q : q + p, length: a.distanceTo(b) }; }));
  facing.forEach((list, index) => { for (const { key } of list) (sides.get(key) ?? sides.set(key, []).get(key)).push(index); });
  blocks.forEach((block, index) => {
    const shared = new Map();
    for (const { key, length } of facing[index]) for (const other of sides.get(key)) if (other !== index) shared.set(blocks[other].district, (shared.get(blocks[other].district) ?? 0) + length);
    if (!shared.size || shared.has(block.district) || bigParks.some(park => block.polygon.some(p => park.some(q => p.distanceTo(q) < .5)))) return;
    block.district = claim(block.polygon, centres[index], [...shared].reduce((most, each) => each[1] > most[1] ? each : most)[0]);
  });
  blocks.forEach((block, index) => {
    const { inner, district } = block, centre = centres[index], downtown = downtownDistance(centre);
    if (inner.length < 3 || block.park) return;
    const style = { ...defaultStyle(centre, district, downtown), ...(o.lots.style?.(centre, district, downtown) ?? {}) };
    // (A draw that once meant to keep a few blocks whole, though none ever
    // were; it stays so every city keeps the same lots.)
    random();
    const result = frontageLots(inner, style, random) ?? frontageLots(inner, { ...style, depth: style.depth * .65 }, random);
    if (result?.yard) block.yard = result.yard;
    // Every lot keeps its pavement between it and the street
    // (A block cut across keeps only the lots on its streets: any in its
    // middle, which a big winding block can leave, are its yard)
    const pieces = (result?.lots ?? throughLots(inner, style.minArea, random).filter(lot => lot.edges.includes('street')))
      .filter(lot => lot.polygon.every(p => clearOfRoads(p) > LOT_SETBACK * .7));
    for (const lot of pieces) { lots.push(lot.polygon); lotBlocks.push(index); lotEdges.push(lot.edges); lotDepths.push(lot.depth ?? 0); }
  });
  lap('lots');

  const nodeIndex = new Map(navGraph.nodes.map((node, index) => [node, index]));
  const nav = navGraph.nodes.map(node => {
    const adj = [], roads = [];
    for (const neighbor of node.neighbors) {
      adj.push(nodeIndex.get(neighbor));
      roads.push(navGraph.edgeRoads.get(Graph.edgeKey(node, neighbor)) ?? -1);
    }
    return { x: node.value.x, y: node.value.y, adj, roads };
  });
  timings.total = Math.round(performance.now() - started);
  return {
    seed, width, height, origin: { x: origin.x, y: origin.y },
    roads: roadList, roadIndex, streamlines, ring,
    river: water.riverPolygon, riverCentre: water.riverCentre, riverWidth: waterParams.riverSize - waterParams.riverBankSize, shore, hasRiver: water.hasRiver,
    parks: parks.map(park => park.polygon), parkInfo: parks, parkLayouts, blocks, lots, lotBlocks, lotEdges, lotDepths, nav, field, joints, reserveJoints: laid.joints,
    districts: neighbourhoods, neighbourhoodAt, districtAt, downtown, downtownDistance,
    sampleDirection: (x, y) => field.samplePoint(new Vector(x, y)).getMajor(),
    timings,
  };
}

// How far a point is outside a road segment's carriageway, which ends square
// across the road's own ends, as the carriageway is drawn: beyond the end of
// a road is not on it, however its last few meters bend, nor is the few
// centimeters a road is carried past the one it meets. (x, y) is the point.
// widthOf(road) is the carriageway's half width.
export function carriagewayScorer(widthOf) {
  const spans = new WeakMap();
  return (segment, distance, t, x, y) => {
    const road = segment.road;
    let span = spans.get(road);
    if (!span) {
      // The segments within a couple of meters of either end are its overshoot
      const points = road.points, n = points.length;
      let first = 0, last = n - 2, run = 0;
      while (first < last && (run += points[first].distanceTo(points[first + 1])) < 2) first++;
      run = 0;
      while (last > first && (run += points[last].distanceTo(points[last + 1])) < 2) last--;
      // Each end, square across the road, and which segments are near enough to it to reach past it
      const along = [0];
      for (let i = 1; i < n; i++) along.push(along[i - 1] + points[i].distanceTo(points[i - 1]));
      const closed = points[0].distanceTo(points[n - 1]) < 1e-6, width = widthOf(road), reach = width * 2;
      const end = (at, towards) => { const d = points[at].clone().sub(points[towards]), l = d.length() || 1; return { x: points[at].x, y: points[at].y, dx: d.x / l, dy: d.y / l }; };
      span = { first, last, along, closed, reach, width, start: end(first, first + 1), end: end(last + 1, last) };
      spans.set(road, span);
    }
    if (segment.index < span.first || segment.index > span.last) return Infinity;
    if ((t <= 0 && segment.index === span.first) || (t >= 1 && segment.index === span.last)) return Infinity;
    if (x !== undefined && !span.closed) {
      const { along, start, end, reach } = span;
      if (along[segment.index] - along[span.first] < reach && (x - start.x) * start.dx + (y - start.y) * start.dy > 0) return Infinity;
      if (along[span.last + 1] - along[segment.index + 1] < reach && (x - end.x) * end.dx + (y - end.y) * end.dy > 0) return Infinity;
    }
    return distance - span.width;
  };
}
export const carriagewayScore = carriagewayScorer(road => road.profile.halfWidth);

// A curb line less every carriageway that reaches onto it, and the joints
// where one road carries on as another: the biggest piece left, if it keeps
// most of the block and no road runs through its middle. The carriageways are
// cut a little narrow, so a curb that only grazes one keeps its line.
function clearOfCarriageways(polygon, roadIndex, widthOf, joints = [], graze = .3) {
  const b = polygonBounds(polygon), margin = 30, near = new Map();
  roadIndex.each((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, Math.hypot(b.maxX - b.minX, b.maxY - b.minY) / 2 + margin, segment => {
    if (segment.road.kind === 'path') return;
    if (!near.has(segment.road)) near.set(segment.road, new Set());
    near.get(segment.road).add(segment.index);
  });
  const cuts = [];
  for (const [road, indices] of near) {
    // Each run of the road's segments near the block, as one carriageway
    const sorted = [...indices].sort((p, q) => p - q);
    let run = [];
    const flush = () => { if (run.length) cuts.push(bufferPolyline(road.points.slice(run[0], run[run.length - 1] + 2), widthOf(road) - graze)); run = []; };
    for (const i of sorted) { if (run.length && i !== run[run.length - 1] + 1) flush(); run.push(i); }
    flush();
  }
  for (const joint of joints) {
    const j = polygonBounds(joint);
    if (j.maxX > b.minX - margin && j.minX < b.maxX + margin && j.maxY > b.minY - margin && j.minY < b.maxY + margin) cuts.push(joint);
  }
  const area = calcPolygonArea(polygon);
  let best = null;
  for (const piece of difference([polygon], solids(cuts))) {
    const pieceArea = calcPolygonArea(piece.outer);
    if (!best || pieceArea > best.area) best = { ...piece, area: pieceArea };
  }
  return best && !best.holes.length && best.area > area * .45 ? best.outer : null;
}

export function cityStats(city) {
  const length = kind => city.roads.filter(r => r.kind === kind).reduce((sum, r) => sum + polylineLength(r.points), 0);
  const areas = city.lots.map(calcPolygonArea).sort((a, b) => a - b);
  return {
    seed: city.seed, timings: city.timings,
    roads: Object.fromEntries(['main', 'major', 'minor', 'ring', 'riverbank', 'path'].map(kind => [kind, { count: city.roads.filter(r => r.kind === kind).length, km: Math.round(length(kind) / 100) / 10 }])),
    hasRiver: city.hasRiver, riverVertices: city.river.length,
    parks: city.parks.length, blocks: city.blocks.length, sidewalks: city.blocks.filter(b => b.sidewalk.length).length, lots: city.lots.length,
    lotArea: { min: Math.round(areas[0]), median: Math.round(areas[Math.floor(areas.length / 2)]), max: Math.round(areas[areas.length - 1]) },
    navNodes: city.nav.length, navEdges: city.nav.reduce((sum, n) => sum + n.adj.length, 0) / 2,
    deadEnds: city.nav.filter(n => n.adj.length === 1).length,
    lotCentre: city.lots.length ? averagePoint(city.lots[0]) : null,
  };
}
