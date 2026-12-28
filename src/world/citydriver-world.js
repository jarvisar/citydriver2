import * as THREE from 'three';
import { CITY, cityCell, CITY_CELL, cityStyleDistrict } from './city.js';
import { ROAD_LEVEL, PAVEMENT_LEVEL, WATER_LEVEL, DECK_UNDERSIDE, surfaceAt } from './city-route.js';
import { HarbourBoats } from './city-boats.js';
import { FarCity } from './city-far.js';
import { CityLights, LAMP_HEAD } from './city-lights.js';
import { FountainJets } from './fountain-jets.js';
import { beachBall, BEACH_BALL } from './venue-props.js';
import { Ducks } from './city-ducks.js';
import { Movers } from './city-movers.js';
import { BusStops } from './bus-stops.js';
import { cityAssets, cityTrees, CONIFER, looseTree, twinLamp, signalMastPiece, LANTERN_HEIGHT, SIGNAL_LENSES, LENS_RADIUS, LENS_OUT, SIGNAL_HEIGHT, MAST_HEIGHT, MAST_ARM, MAST_DROP, parkedCars, PARKED_PAINTS, boatModels } from './city-assets.js';
import { parkedSpec } from '../special-models.js';
import { carProfile } from '../car-profile.js';
import { seededRandom, randomAt } from './route.js';
import { residentWindow } from './resident.js';
import { buildCityBuildingSteps } from './city-buildings.js';
import { createSignMaterials, discoverySignFor, signCore } from './city-signs.js';
import { cityItemMatrix, cityRigidFrame, itemFrame } from './city-layout-render.js';
import { addSurfacePolygon, faceSlabEdges } from './city-surfaces.js';
import { buildGrassFringeSteps, grassGeometry, MAX_LAWN_TUFTS } from './city-grass.js';
import { createWaterMaterial } from './city-water.js';
import { cityRing, createGlassMaterial, DAY_WINDOW, mastLamp, roomShare, shopDaylight, shopsOpen } from './city-glass.js';
import { waterWatch } from '../surface/mirrored.js';
import { ROAD_SURFACE } from '../surface/shading.js';
import { streetMap } from '../surface/street-map.js';
import { CROSSWALK, junctionGeometry } from './junction-geometry.js';
import { Surface } from './surface.js';
import { cityWalker, walkerFloat, WALKER_COLORS, createWalkerMaterial, createWalkerAlert, addWalkerAlert, walkerAppearance, setWalkerTurn, pairWalkers, offsetWalkerPose, pairLag } from './city-life.js';
import { Bodies, applyShadowDetail, batchName, bodiesMesh, geometryBox, hideItem, mergedMaterial, renderBatchSteps } from './chunk-batches.js';
import { walkedAt, paceAt, standing, rejoinWalk, stopWalkers, regroupWalkers, lookYaw, lean, glance, walkPose } from './pedestrian-reactions.js';
import { stableShadowDepth, StaticShadows } from './shadow-depth.js';
import { navGraph } from './nav-graph.js';
import { cityGreen } from '../city-junctions.js';
import { signalLens, round, createClockMaterial, setClocks } from './city-detail-assets.js';
import { buildMonument } from './city-monuments.js';
import { buildYardPiece } from './city-yard-models.js';
import { YARD_LEVEL } from './city-yards.js';
import { cityPlaces } from '../city-exploration.js';
import { basinRim, basinWater } from './city-public-space-geometry.js';
import { buildStreetSurfaces, findBridges, bridgePiers, PARAPET } from './city-streets.js';
import { placeStreetFurniture, KERBSIDE } from './street-furniture.js';
import { buildJump } from './city-jump-models.js';
import { cityParks } from './city-parks.js';
import { WalkSpace, SHELTER_BOX } from './city-walks.js';
import { weld } from './compact-geometry.js';
import { offsetPolygon, calcPolygonArea, averagePoint, insidePolygon } from '../mapgen/polygon-util.js';

const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
const windowGeometry = new THREE.PlaneGeometry(1, 1);
const warmupMergedGeometry = new THREE.BufferGeometry();
for (const name of ['position', 'normal', 'color']) warmupMergedGeometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(9), 3));
const transform = new THREE.Object3D();
const residentItem = { p: [0, 0, 0], scale: [1, 1, 1], yaw: 0, roll: 0 }, watching = { x: 0, z: 0, set(x, z) { this.x = x; this.z = z; return this; } };
const residentFloat = {}, GONE = new THREE.Matrix4().makeScale(0, 0, 0);
// How far a resident can end up from their walk, shoved or knocked flying (m)
const WALKERS_STRAY = 40;
// and how far they reach from where they stand, whichever way up
const RESIDENT = 2.6, walkBox = new THREE.Box3();
const tint = new THREE.Color();
// (a lit room in its own color, as it shows by night: see DAY_WINDOW)
const NIGHT_WINDOW = new THREE.Color(1, 1, 1);
const GREENS = ['#63924d', '#80a85c', '#4f8054', '#93ab65'];
const SIGNAL_GREEN = new THREE.Color('#62d996'), SIGNAL_AMBER = new THREE.Color('#ffd571'), SIGNAL_RED = new THREE.Color('#ed654b'), SIGNAL_OFF = new THREE.Color('#293538');

// A detailed chunk this near the car is built at once, whatever the frame
// budget: a venue's grounds put colliders up to ~65 m beyond their own cell.
// The ring a car crosses into starts a whole cell away, so there is time to
// build it over several frames before it gets this close.
const URGENT_REACH = 80;
// Skyline chunks stay built this many cells past the ring they are drawn in
// (see streamSkyline): one cell is the time to build the next row.
const SKYLINE_KEEP = 1;
// The static streets are cut into tiles this size, so the renderer can leave
// out the tiles off screen instead of drawing the whole island every frame.
const STATIC_TILE = CITY_CELL * 3;
const pick = (items, random) => items[Math.floor(random() * items.length)];
const cullFrustum = new THREE.Frustum(), cullMatrix = new THREE.Matrix4(), cullSphere = new THREE.Sphere(), meshSphere = new THREE.Sphere(), walkPoint = new THREE.Vector3();
// Chunks and the static streets never move once placed (the world is never
// rebased), so the renderer's per-frame matrix walk skips them unless placing
// them flagged an update. That's hundreds of meshes a frame, mostly in skyline
// chunks hidden by fog.
function settledMatrixWorld(force) {
  if (force || this.matrixWorldNeedsUpdate) THREE.Object3D.prototype.updateMatrixWorld.call(this, force);
}
// A sphere round every mesh of a finished chunk, in the chunk's own frame;
// null if one of them is never culled (`reach`: the residents' own sphere
// moves with them, see animate)
function chunkBounds(group) {
  const bounds = new THREE.Sphere();
  for (const mesh of group.children) {
    const sphere = mesh.userData.reach ?? (mesh.isInstancedMesh ? mesh.boundingSphere : mesh.geometry?.boundingSphere);
    if (mesh.frustumCulled === false || !sphere) return null;
    bounds.union(meshSphere.copy(sphere).applyMatrix4(mesh.matrix));
  }
  return bounds;
}
// and the box round them, in the world, but for the residents, and each
// mesh's own (`userData.box`): a cell is square and low, and a sphere round it
// takes in half as much again
function chunkBox(chunk) {
  const box = new THREE.Box3();
  for (const mesh of chunk.group.children) if (mesh !== chunk.peopleMesh) box.union(mesh.userData.box = (mesh.boundingBox ?? geometryBox(mesh.geometry)).clone().translate(chunk.group.position));
  return box;
}
// How much of its own color a sign gives off at full night
const SIGN_GLOW = .66;
// and a lit shop window (see city-glass.js)
const SHOP_GLOW = .8;
// A curbside fitting's collider: a post's radius, or a box across and along the curb
const FITTINGS = { hydrant: [.2], 'post-box': [.28], cabinet: [.5, .9], 'news-boxes': [.5, 1.65], 'bike-rack': [.8, 1.3],
  // (and a jump's markers, see placeStreetFurniture: a barrier stands across the way)
  cone: [.17], barrier: [2.2, .5] };
// How tall a parked car stands along its length (see carProfile), for a car
// jumping over it or coming down on its roof (see CarAir)
const parkedProfiles = new Map();
function parkedProfile(model) {
  if (!parkedProfiles.has(model)) {
    const car = new THREE.Group(), spec = parkedSpec(model);
    for (const geometry of [parkedCars[model].paint, parkedCars[model].trim]) car.add(new THREE.Mesh(geometry));
    parkedProfiles.set(model, carProfile(car, spec.length));
  }
  return parkedProfiles.get(model);
}
// A bridge's parapet carries its truss (see TRUSS_TOP)
const TRUSS_HEIGHT = 6.9;

function resources() {
  const nav = navGraph(), junctions = junctionGeometry(nav);
  streetMap.draw(CITY, nav.edges, (edge, node) => { const clear = junctions.get(node)?.approaches.get(edge)?.clear; return clear === undefined ? undefined : clear + CROSSWALK; }, cityStyleDistrict, ROAD_LEVEL);
  // (`surface`: what lying snow, rain and the sky do to it, see surface/shading.js)
  const standard = ({ surface, ...options }) => { const material = new THREE.MeshStandardMaterial({ roughness: .9, flatShading: true, ...options }); material.userData.surface = surface; return material; };
  const lit = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
  const result = {
    solid: standard({ color: '#ffffff', surface: { snow: [.15, .6, .88], wet: .25 } }),
    // (the asphalt is drawn white, what is set in it in shades of that: see roadFittings)
    road: standard({ color: '#666c70', roughness: .6, vertexColors: true, surface: ROAD_SURFACE }),
    glass: createGlassMaterial(lit.color), lit,
    lens: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
    clock: createClockMaterial(),
    water: createWaterMaterial(),
    props: standard({ color: '#ffffff', vertexColors: true, roughness: .62, surface: { snow: [.2, .65, .8], wet: .2, still: false } }),
    residents: createWalkerMaterial(),
    bark: standard({ color: '#625548', vertexColors: true, roughness: .97 }),
    leaves: standard({ color: '#ffffff', vertexColors: true, roughness: .8, surface: { snow: [.1, .55, .82], still: false } }),
    // Ground, curbs, lawns, quays and markings share one vertex-colored material.
    ground: standard({ color: '#ffffff', vertexColors: true, roughness: .92, side: THREE.DoubleSide, surface: { snow: [0, .4, .92], wet: .55 } }),
  };
  for (const name of ['solid', 'props', 'bark', 'leaves']) result[`merged-${name}`] = mergedMaterial(result[name]);
  ({ signs: result.signs, edges: result.signEdges } = createSignMaterials());
  return result;
}

// A cell of the city: the lots and street furniture inside it, built either
// in full detail or as the distant skyline. Its item/box/solid calls are the
// placement API the buildings (city-buildings.js) build with.
export class CityChunk {
  constructor(world, ix, iz, distant = false, deferred = false) {
    this.world = world; this.ix = ix; this.iz = iz; this.start = iz * CITY_CELL; this.east = ix * CITY_CELL;
    this.index = `${ix},${iz}`; this.materials = world.materials; this.distant = distant;
    this.plan = { seed: Math.floor(randomAt(ix, iz + 7102, CITY.seed) * 0xffffffff) >>> 0, kind: 'blocks', ix, iz };
    this.group = new THREE.Group(); this.group.name = `citydriver-block-${this.index}`; this.group.updateMatrixWorld = settledMatrixWorld;
    this.features = { colliders: [], bridges: [], buildings: [], discoveries: [], medians: [], junctions: [], signals: [], lamps: [], shopLights: [] };
    this.batches = new Map(); this.bodies = new Bodies();
    // (a skyline block's frames, sills and parapets' insides, flat, which come last: the far city leaves them out)
    if (distant) this.bodies.trims = new Bodies();
    this.laid = []; this.frames = [];
    this.key0 = this.key1 = this.batch0 = this.batch1 = null; this.structure0 = this.structure1 = false;
    this.lots = world.lotsByChunk.get(this.index) ?? [];
    this.furniture = world.furnitureByChunk.get(this.index) ?? [];
    this.construction = this.buildSteps();
    if (!deferred) this.buildUntil();
  }
  buildUntil(deadline = Infinity) {
    while (this.construction && performance.now() < deadline) {
      if (this.construction.next().done) this.construction = null;
    }
    return this.construction === null;
  }
  *buildSteps() {
    yield* buildCityBuildingSteps(this);
    yield;
    yield* this.furnitureSteps(); yield;
    this.mapFeatures(); yield;
    // (the walks through this cell, round whatever its colliders show standing in them)
    if (!this.distant) yield* this.world.walks.survey(this, this.world.walksByChunk.get(this.index) ?? []);
    this.buildLife(); yield;
    yield* buildGrassFringeSteps(this); yield;
    yield* this.finishSteps();
    // (and what its fronts' signs kept clear of: see obstaclesBefore)
    this.surfacePoints = null; this.surfaceLayers = null; this.standing = null;
  }
  layoutFrame(s, u) { return cityRigidFrame(s, u); }
  item(key, geometry, material, p, scale = [1, 1, 1], color = '#ffffff', yaw = 0, roll = 0, structure = this.buildingStructure === true) {
    // (a building's boxes and panes come by the thousand, a batch or two at
    // a time: the last two batches asked for are at hand, by key and kind)
    let batch = key === this.key0 && structure === this.structure0 ? this.batch0 : null;
    if (!batch) {
      if (key === this.key1 && structure === this.structure1) batch = this.batch1;
      else {
        const name = batchName(key, structure);
        batch = this.batches.get(name);
        if (!batch) this.batches.set(name, batch = { geometry, material, items: [], structure });
      }
      this.key1 = this.key0; this.structure1 = this.structure0; this.batch1 = this.batch0;
      this.key0 = key; this.structure0 = structure; this.batch0 = batch;
    }
    const anchor = this.layoutAnchor ?? { s: this.start - p[2], u: this.east + p[0] };
    const item = { p, scale, color, yaw, roll, anchor, frame: this.layoutPlacement ?? this.layoutFrame(anchor.s, anchor.u) };
    batch.items.push(item);
    return item;
  }
  rigid(x, s, build, placement = null) {
    const previousAnchor = this.layoutAnchor, previousPlacement = this.layoutPlacement;
    this.layoutAnchor = { s: this.start + s, u: this.east + x };
    this.layoutPlacement = placement ?? this.layoutFrame(this.layoutAnchor.s, this.layoutAnchor.u);
    try { return build(); } finally { this.layoutAnchor = previousAnchor; this.layoutPlacement = previousPlacement; }
  }
  structure(x, s, build, placement = null) {
    const previous = this.buildingStructure;
    this.buildingStructure = true;
    try { return this.rigid(x, s, build, placement); }
    finally { this.buildingStructure = previous; }
  }
  // structure() round a builder that takes steps (nothing else builds in
  // this cell between them), and what it returns
  *structureSteps(x, s, steps) {
    const previous = this.buildingStructure, previousAnchor = this.layoutAnchor, previousPlacement = this.layoutPlacement;
    this.buildingStructure = true;
    this.layoutAnchor = { s: this.start + s, u: this.east + x };
    this.layoutPlacement = this.layoutFrame(this.layoutAnchor.s, this.layoutAnchor.u);
    try { return yield* steps; }
    finally { this.buildingStructure = previous; this.layoutAnchor = previousAnchor; this.layoutPlacement = previousPlacement; }
  }
  polygon(points, y, height, color, kind = 'solid') { addSurfacePolygon(this, points, y, height, color, kind); }
  // A building's footprint; `top` (its roof's height) makes it something the
  // chase camera cannot see through (see sightLine). A pitched roof sets
  // `ridge` on what this returns, which the helicopter lands on.
  polygonSolid(points, top) {
    if (this.distant) return null;
    // (its corners are kept beside it until mapFeatures gives it them: see `laid`)
    const solid = { top }, corners = new Array(points.length);
    for (let i = 0; i < points.length; i++) corners[i] = { x: this.east + points[i][0], z: -(this.start + points[i][1]) };
    (this.laid ??= [])[this.features.colliders.length] = corners;
    this.features.colliders.push(solid);
    return solid;
  }
  box(x, y, s, width, height, depth, color, kind = 'solid', yaw = 0, roll = 0) {
    return this.item(kind, boxGeometry, this.materials[kind], [x, y, -s], [width, height, depth], color, yaw, roll);
  }
  // A sign's painted face centered at (x, y, s), looking along its yaw (see
  // faceYaw), with its board `back` meters behind it: the sign's own
  // silhouette a `border` wider all round, so the board is the sign's shape
  signFace(key, sign, x, y, s, yaw, width, height, back = .05, border = .09) {
    if (this.distant || !sign) return;
    const nx = Math.sin(yaw), ns = -Math.cos(yaw);
    this.item(key, windowGeometry, this.materials.signs, [x, y, -s], [width, height, 1], '#ffffff', yaw).signTile = sign.tint;
    if (back !== null) this.item('sign-edge', windowGeometry, this.materials.signEdges, [x - nx * back, y, -(s - ns * back)], [width + 2 * border, height + 2 * border, 1], '#ffffff', yaw).signTile = sign.tint;
  }
  // One of the big ones up on the roofs and walls as a skyline block has it: `f`
  // the wall's facade, `p` its middle. Its board is drawn plain, and the glow is a point's (see CityLights)
  farSign(f, p, width, height, colour) { (this.features.signs ??= []).push({ x: this.east + p[0], y: p[1], z: p[2] - this.start, nx: f.normal.x, nz: -f.normal.y, width, height, colour }); }
  // A board painted on both faces, `gap` meters either side of its middle,
  // the dark silhouette between them: the first face looks along the yaw
  doubleSign(key, sign, x, y, s, yaw, width, height, gap = .045, border = .09) {
    if (this.distant || !sign) return;
    const nx = Math.sin(yaw), ns = -Math.cos(yaw);
    for (const side of [1, -1]) this.signFace(key, sign, x + nx * side * gap, y, s + ns * side * gap, side > 0 ? yaw : yaw + Math.PI, width, height, null);
    this.item('sign-edge', windowGeometry, this.materials.signEdges, [x, y, -s], [width + 2 * border, height + 2 * border, 1], '#ffffff', yaw).signTile = sign.tint;
  }
  // A free-standing board, painted on both faces, its bottom `bottom` above
  // the ground, on two posts or (`plinth`) a stone base: the posts and the
  // board's core run up behind the faces, wherever the sign's outline is
  standingSign(sign, x, s, yaw, width = 4.2, bottom = 1.9, plinth = null) {
    if (this.distant || !sign) return;
    const height = width / sign.aspect, y = PAVEMENT_LEVEL + bottom + height / 2, ex = Math.cos(yaw), es = Math.sin(yaw);
    this.doubleSign('sign-board', sign, x, y, s, yaw, width, height);
    const core = signCore(sign, width, height);
    this.box(x, y + core.y, s, core.width, core.height, .07, '#2f3538', 'solid', yaw);
    if (plinth) {
      // (a dark stem from the plinth up behind the board)
      const top = PAVEMENT_LEVEL + plinth.height, stem = y + core.y - top;
      this.box(x, top + stem / 2, s, core.width * .5, stem, .07, '#2f3538', 'solid', yaw);
      return;
    }
    for (const side of [-1, 1]) {
      const along = side * Math.min(width * .38, core.width / 2 - .08), px = x + ex * along, ps = s + es * along, top = y + core.y;
      // Both faces are only .09 m apart: a square .12 m post would poke
      // through their lettering. Flat posts stay inside the board's core.
      this.box(px, (PAVEMENT_LEVEL + top) / 2, ps, .12, top - PAVEMENT_LEVEL, .06, '#3d4246', 'solid', yaw);
      this.post(px, ps, .1);
    }
  }
  // (always inside rigid, which places it)
  solid(x, s, width, depth) {
    if (this.distant) return null;
    const solid = { x: this.east + x, z: -this.start - s, heading: 0, halfWidth: width / 2, halfLength: depth / 2, reach: Math.hypot(width, depth) / 2 };
    this.lay(solid);
    return solid;
  }
  post(x, s, radius) { if (!this.distant) this.lay({ x: this.east + x, z: -this.start - s, reach: radius }); }
  // A collider placed in the layout's frame, which mapFeatures moves it by.
  // Its anchor and frame are kept beside it till then (`laid`, `frames`, by
  // its place among the colliders), and a footprint's corners: held on the
  // collider and deleted once used, they left every collider a slow object
  // for good, as a deleted key does
  lay(solid) {
    const index = this.features.colliders.push(solid) - 1;
    if (this.layoutAnchor != null) (this.laid ??= [])[index] = this.layoutAnchor;
    if (this.layoutPlacement != null) (this.frames ??= [])[index] = this.layoutPlacement;
  }
  prop(name, x, s, yaw = 0, y = PAVEMENT_LEVEL, scale = [1, 1, 1]) {
    if (this.distant) return null;
    return this.item(name, cityAssets[name], this.materials.props, [x, y, -s], scale, '#ffffff', yaw, 0, ['shelter', 'tank', 'kiosk', 'bandstand'].includes(name));
  }
  // The furniture just given a collider can be knocked loose (see
  // LooseProps): the pieces that come away, each a kind, a model and where it
  // stands in the first item's frame, and the items hidden while it is loose.
  // A lamp's light goes out with it (see NightLighting).
  knockable(items, pieces) {
    if (this.distant) return;
    const world = this.world, east = this.east, start = this.start;
    for (const item of items) item.wakeable = true;
    this.features.colliders.at(-1).prop = {
      items, pieces,
      matrix(target) {
        cityItemMatrix(items[0], east, start, target);
        target.elements[12] += east; target.elements[14] -= start;
        return target;
      },
      get ready() { return items.every(item => item.render?.mesh); },
      hide(hidden = true) { for (const item of items) hideItem(item, hidden); world.lampRevision++; },
    };
  }
  // A car parked at (x, s), its nose along `yaw`, its tires on `base`: a
  // wall until a car knocks it loose (see CityTraffic.wake), and one the
  // player can get into on foot. A curb's cars, and a venue's own vans.
  parkedCar(model, x, s, yaw, colour, base = ROAD_LEVEL, frame = itemFrame(this.start + s, this.east + x, yaw)) {
    if (this.distant) return null;
    const shape = parkedCars[model], spec = parkedSpec(model), items = [
      // (never a structure, even on a venue's grounds: see addWalkerAlert)
      this.item(`parked-paint-${model}`, shape.paint, this.materials.props, [x, base, -s], [1, 1, 1], colour, yaw, 0, false),
      this.item(`parked-trim-${model}`, shape.trim, this.materials.props, [x, base, -s], [1, 1, 1], '#ffffff', yaw, 0, false),
    ];
    const solid = this.rigid(x, s, () => this.solid(x, s, spec.width, spec.length), frame);
    // (which car it is, which way its nose points, and its bay emptied or filled again)
    for (const item of items) item.wakeable = true;
    solid.parked = {
      model, colour, nose: { u: -Math.sin(yaw), s: Math.cos(yaw) },
      profile: parkedProfile(model), height: parkedProfile(model).height, base,
      get ready() { return items.every(item => item.render?.mesh); },
      get hidden() { return items.every(item => item.render?.hidden); },
      hide(hidden = true) { for (const item of items) hideItem(item, hidden); },
    };
    return solid;
  }
  tree(x, s, scale = 7, species = null) {
    // An address owns its tree: extra garden trees in a detailed chunk must
    // not change the street trees when the distant model hands over to it.
    // (`species` picks the model, a grove's conifer, and the draw is made anyway)
    const random = seededRandom(Math.floor(randomAt(Math.round((this.east + x) * 10), Math.round((this.start + s) * 10), CITY.seed) * 0xffffffff));
    const drawn = random() < .28 ? 1 : 0, index = species === 'conifer' ? CONIFER : drawn, variant = cityTrees[index], p = [x, PAVEMENT_LEVEL, -s];
    const width = scale * (.82 + random() * .24), size = [width, scale, width], colour = pick(GREENS, random), yaw = random() * Math.PI * 2;
    // (no part of a building, wherever it is planted, so a cell's trees draw
    // together; but far off the trunks draw with the buildings' boxes)
    if (this.distant) this.item('solid', boxGeometry, this.materials.solid, [x, PAVEMENT_LEVEL + scale * .24, -s], [width * variant.trunk * 1.8, scale * .48, width * variant.trunk * 1.8], '#625548', yaw, 0, true);
    const trunk = this.distant ? null : this.item(`tree-trunks-${index}`, variant.bark, this.materials.bark, p, size, '#ffffff', yaw, 0, false);
    const crown = this.item(`tree-crowns-${index}`, variant.leaves, this.materials.leaves, p, size, colour, yaw, 0, false);
    this.features.trees ??= [];
    this.features.trees.push({ x, s, scale });
    // (its trunk as drawn, which grows with the tree)
    this.post(x, s, width * variant.trunk);
    this.knockable([trunk, crown], [{ kind: 'tree', get geometry() { return looseTree(index, colour); } }]);
  }
  // A fountain's moving water (see FountainJets): { spout, plume, bowls,
  // pool, ring }, its spout's top, how high its jet rises, each bowl that
  // spills and its pool as [radius, water y], and how many jets arch in
  // from the pool's edge
  fountain(x, s, water) {
    if (this.distant) return;
    (this.features.fountains ??= []).push({ x: this.east + x, z: -(this.start + s), ...water, phase: randomAt(Math.round(x * 10), Math.round(s * 10), 7451) * 6 });
  }
  // A bandstand's colliders (see bandstand in city-assets.js): its four
  // octagonal steps, each one up, its columns, and the rail between them
  // but for the open bay that faces the model's +z
  bandstand(x, s, yaw) {
    if (this.distant) return;
    const cos = Math.cos(yaw), sin = Math.sin(yaw), point = (r, a) => {
      const lx = Math.sin(a) * r, lz = Math.cos(a) * r;
      return [x + lx * cos + lz * sin, s + lx * sin - lz * cos];
    };
    for (let i = 0; i < 4; i++) {
      const r = 5.5 - i * .25;
      this.polygonSolid(Array.from({ length: 8 }, (_, k) => point(r, (k + .5) / 8 * Math.PI * 2)), PAVEMENT_LEVEL + .17 * (i + 1));
    }
    const post = k => point(4.4, (k + .5) / 8 * Math.PI * 2);
    for (let k = 0; k < 8; k++) {
      const [px, ps] = post(k);
      this.post(px, ps, .18);
      if (k === 7) continue;
      const [nx, ns] = post(k + 1), mx = (px + nx) / 2, ms = (ps + ns) / 2, length = Math.hypot(nx - px, ns - ps);
      this.rigid(mx, ms, () => { const rail = this.solid(mx, ms, .12, length); if (rail) { rail.base = PAVEMENT_LEVEL + .68; rail.height = 1; } }, itemFrame(this.start + ms, this.east + mx, Math.atan2(ns - ps, nx - px) + Math.PI / 2));
    }
  }
  // A busy street's furniture, a few dozen pieces per step of a streamed build
  *furnitureSteps() {
    // (a cell with more lawn fringe than its budget keeps it evenly thinned)
    const tint = new THREE.Color(), fringe = this.furniture.reduce((n, piece) => n + (piece.kind === 'grass'), 0);
    const keep = Math.min(1, MAX_LAWN_TUFTS / Math.max(1, fringe));
    let tufts = 0;
    for (const [index, piece] of this.furniture.entries()) {
      if (index && index % 40 === 0) yield;
      const x = piece.u - this.east, s = piece.s - this.start;
      // Piers aren't colliders: cars on the deck above would hit them
      if (piece.kind === 'pier') {
        if (this.distant) continue;
        const corners = piece.outline.map(p => ({ x: p.x, z: -p.y }));
        const reach = Math.max(...corners.map(p => Math.hypot(p.x - piece.u, p.z + piece.s)));
        (this.features.piers ??= []).push({ corners, x: piece.u, z: -piece.s, reach, top: DECK_UNDERSIDE });
        continue;
      }
      if (piece.kind === 'yard') { buildYardPiece(this, piece); continue; }
      if (buildMonument(this, piece, x, s)) continue;
      // A ramp or a mound to jump (see city-jumps.js)
      if (piece.kind === 'jump') {
        const from = this.bodies.size / 3;
        buildJump(this, piece.site, piece.part);
        // (a river jump's chevrons and bars say what it is from far off too, thin as they are)
        if (this.distant && piece.site.kind === 'river') (this.bodies.whole ??= []).push([from, this.bodies.size / 3]);
        continue;
      }
      // Posts, signs, bins, benches and mast signals can be knocked loose,
      // trees and shelters only by a car that breaks them (see LooseProps).
      // Railings stand firm
      if (piece.kind === 'lamp') { const lamp = this.prop('lamp', x, s, piece.yaw); this.post(x, s, .19); this.knockable([lamp], [{ kind: 'lamp', geometry: cityAssets.lamp }]); }
      // Two lamps back to back on one column, an arm over each carriageway
      else if (piece.kind === 'median-lamp') {
        const lamps = [piece.yaw, piece.yaw + Math.PI].map(yaw => this.prop('lamp', x, s, yaw));
        this.post(x, s, .19); this.knockable(lamps, [{ kind: 'lamp', geometry: twinLamp }]);
      }
      else if (piece.kind === 'tree') {
        this.tree(x, s, piece.scale, piece.species);
        if (piece.pit && !this.distant) {
          const rim = piece.pit.map(p => ({ x: p.x - this.east, y: p.y - this.start })), soil = offsetPolygon(rim, -.12);
          if (soil.length >= 3) {
            const level = piece.pitLevel ?? PAVEMENT_LEVEL + .014;
            this.bodies.polygon(rim, level, '#989b8b', null, true, [soil]);
            this.bodies.polygon(soil, level, '#75664e');
          }
        }
      }
      else if (piece.kind === 'bench') {
        const bench = this.prop('bench', x, s, piece.yaw);
        this.rigid(x, s, () => this.solid(x, s, .7, 2), itemFrame(piece.s, piece.u, piece.yaw));
        this.knockable([bench], [{ kind: 'bench', geometry: cityAssets.bench }]);
      }
      else if (piece.kind === 'bin') { const bin = this.prop('bin', x, s); this.post(x, s, .29); this.knockable([bin], [{ kind: 'bin', geometry: cityAssets.bin }]); }
      else if (piece.kind === 'bollard') { this.prop('bollard', x, s); this.post(x, s, .16); }
      // The curbside fittings (see placeStreetFurniture), round or a box along the curb
      else if (FITTINGS[piece.kind]) {
        // (`y`: a cone stands in the road, a barrier on a river jump's deck)
        const item = this.prop(piece.kind, x, s, piece.yaw, piece.y ?? PAVEMENT_LEVEL), [width, length] = FITTINGS[piece.kind];
        if (length) this.rigid(x, s, () => this.solid(x, s, width, length), itemFrame(piece.s, piece.u, piece.yaw));
        else this.post(x, s, width);
        this.knockable([item], [{ kind: piece.kind, geometry: cityAssets[piece.kind] }]);
      }
      else if (piece.kind === 'railing') {
        // (a quay's lengths are all four meters; a bridge's are fitted between its posts)
        const length = piece.length ?? 4;
        // (and a bridge's parapet, drawn with the streets, only stops the car)
        if (!piece.parapet) this.prop('railing', x, s, piece.yaw, piece.y ?? PAVEMENT_LEVEL, [1, 1, length / 4]);
        // (`base`, what it stands on: a deck's edge is no wall to something flying under the deck.
        // And how tall it stands, a bridge's with its truss, for a car jumping over it)
        this.rigid(x, s, () => { const solid = this.solid(x, s, piece.parapet ? PARAPET : .24, length); if (solid) { solid.base = piece.y ?? PAVEMENT_LEVEL; solid.height = piece.parapet ? TRUSS_HEIGHT : 1.15; } }, itemFrame(piece.s, piece.u, piece.yaw));
      }
      else if (piece.kind === 'sign') this.standingSign(discoverySignFor(piece.type, piece.variant), x, s, piece.yaw, piece.width ?? 4.2, piece.bottom ?? 1.9);
      else if (piece.kind === 'stop' || piece.kind === 'yield') {
        const sign = this.prop(piece.kind, x, s, piece.yaw); this.post(x, s, .055);
        this.knockable([sign], [{ kind: 'sign', geometry: cityAssets[piece.kind] }]);
      }
      // A blue P on a post, read from along the street both ways (yaw lays
      // the panel across the pavement)
      else if (piece.kind === 'parking-sign') {
        const sign = this.prop('parking-sign', x, s, piece.yaw); this.post(x, s, .045);
        this.knockable([sign], [{ kind: 'sign', geometry: cityAssets['parking-sign'] }]);
      }
      else if (piece.kind === 'signal') {
        const yaw = piece.yaw, cos = Math.cos(yaw), sin = Math.sin(yaw);
        // A head `along` meters out along local -x from the pole, its middle lamp `height` up
        const head = (along, height) => {
          if (this.distant) return [];
          const hx = x - along * cos, hs = s - along * sin, indices = [], lenses = [];
          for (const dy of SIGNAL_LENSES) {
            lenses.push(this.item('signal-lens', signalLens, this.materials.lens, [hx + sin * LENS_OUT, PAVEMENT_LEVEL + height + dy, -hs + cos * LENS_OUT], [LENS_RADIUS, LENS_RADIUS, 1], '#293538', yaw));
            indices.push(this.batches.get('signal-lens').items.length - 1);
          }
          this.features.signals.push({ axis: piece.axis, indices });
          return lenses;
        };
        if (piece.mast) {
          // A tall pole with its arm out over the lanes and a head above each,
          // which comes down all together, dark (see signalMastPiece)
          const length = Math.max(...piece.mast) + .6, mast = piece.mast, items = [this.prop('signal-mast', x, s, yaw)];
          if (!this.distant) items.push(this.box(x - length / 2 * cos, PAVEMENT_LEVEL + MAST_HEIGHT - .2, s - length / 2 * sin, length, MAST_ARM, MAST_ARM, '#3d4246', 'solid', yaw));
          for (const along of mast) {
            if (!this.distant) items.push(this.item('signal-head', cityAssets['signal-head'], this.materials.props, [x - along * cos, PAVEMENT_LEVEL + MAST_HEIGHT - MAST_DROP, -(s - along * sin)], [1, 1, 1], '#ffffff', yaw));
            items.push(...head(along, MAST_HEIGHT - MAST_DROP));
          }
          this.post(x, s, .21);
          this.knockable(items, [{ kind: 'mast', get geometry() { return signalMastPiece(mast); } }]);
        } else {
          // (a pedestal signal knocked down goes dark)
          const pole = this.prop('signal', x, s, yaw); this.post(x, s, .08);
          this.knockable([pole, ...head(0, SIGNAL_HEIGHT)], [{ kind: 'signal', geometry: cityAssets.signal }]);
        }
      }
      else if (piece.kind === 'shelter') {
        const shelter = this.prop('shelter', x, s, piece.yaw);
        // (its back and its bench as one box: the bench had none, and people sat through it)
        this.rigid(x, s, () => this.solid(x + SHELTER_BOX[2], s, SHELTER_BOX[0], SHELTER_BOX[1]), itemFrame(piece.s, piece.u, piece.yaw));
        this.knockable([shelter], [{ kind: 'shelter', geometry: cityAssets.shelter }]);
      }
      else if (piece.kind === 'fountain') {
        // A round basin with a column in it carrying a bowl of water, and in
        // a big square's fountain a smaller bowl above that, and a finial
        const k = piece.size ?? 1, stone = '#d7ccb3', water = '#4f93a0', bowl = Math.min(2, .8 + .5 * k);
        this.item('basin-rim', basinRim, this.materials.solid, [x, PAVEMENT_LEVEL + .4, -s], [3.4 * k, .8, 3.4 * k], stone);
        this.item('basin-water', basinWater, this.materials.glass, [x, PAVEMENT_LEVEL + .62, -s], [3.2 * k, 1, 3.2 * k], water);
        round(this, x, PAVEMENT_LEVEL + 1.1, s, .6, 1.6, .6, stone);
        round(this, x, PAVEMENT_LEVEL + 1.95, s, bowl * 2, .3, bowl * 2, stone);
        round(this, x, PAVEMENT_LEVEL + 2.1, s, bowl * 1.8, .04, bowl * 1.8, water, 'y', 'glass');
        let top = PAVEMENT_LEVEL + 2.1;
        if (k > 1.3) {
          round(this, x, PAVEMENT_LEVEL + 2.7, s, .38, 1.2, .38, stone);
          round(this, x, PAVEMENT_LEVEL + 3.35, s, bowl, .24, bowl, stone);
          round(this, x, PAVEMENT_LEVEL + 3.47, s, bowl * .86, .04, bowl * .86, water, 'y', 'glass');
          top = PAVEMENT_LEVEL + 3.47;
        }
        round(this, x, top + .35, s, .24, .7, .24, stone);
        this.post(x, s, 3.5 * k);
        // (its water in motion, with jets arching in from the basin's edge: see FountainJets)
        const bowls = [[bowl, PAVEMENT_LEVEL + 2.1]];
        if (k > 1.3) bowls.unshift([bowl / 2, PAVEMENT_LEVEL + 3.47]);
        this.fountain(x, s, { spout: top + .7, plume: .9 + .5 * k, bowls, pool: [3.2 * k - .05, PAVEMENT_LEVEL + .62], ring: k < 1.05 ? 6 : k < 1.5 ? 8 : 10 });
      }
      else if (piece.kind === 'lantern') { const lantern = this.prop('lantern', x, s); this.post(x, s, .2); this.knockable([lantern], [{ kind: 'lantern', geometry: cityAssets.lantern }]); }
      // A boat's hull in its own paint, like a parked car's shell, and the
      // line to the quay of one moored alongside. From afar the hull is in
      // the props' material too, so a block's boats merge into one draw.
      else if (piece.kind === 'boat') {
        const model = boatModels[piece.model];
        this.item(`boat-paint-${piece.model}`, model.paint, this.distant ? this.materials.props : this.materials.solid, [x, WATER_LEVEL, -s], [1, 1, 1], piece.paint, piece.yaw);
        this.item(`boat-${piece.model}`, model.detail, this.materials.props, [x, WATER_LEVEL, -s], [1, 1, 1], '#ffffff', piece.yaw);
      }
      else if (piece.kind === 'mooring') this.prop('mooring-line', x, s, piece.yaw, WATER_LEVEL, [piece.span / 1.45, 1, 1]);
      else if (piece.kind === 'parked') this.parkedCar(piece.model, x, s, piece.yaw, PARKED_PAINTS[piece.colour % PARKED_PAINTS.length], piece.yard === undefined ? ROAD_LEVEL : YARD_LEVEL, itemFrame(piece.s, piece.u, piece.yaw));
      else if (piece.kind === 'bandstand') { this.prop('bandstand', x, s, piece.yaw); this.bandstand(x, s, piece.yaw); }
      // A ball on a park's lawn, to knock about or dribble on foot
      else if (piece.kind === 'ball' && !this.distant) {
        const item = this.item('venue-beach-ball', beachBall(), this.materials.props, [x, PAVEMENT_LEVEL, -s]);
        this.post(x, s, BEACH_BALL);
        this.knockable([item], [{ kind: 'ball', geometry: beachBall() }]);
      }
      else if (piece.kind === 'rim') this.post(x, s, piece.radius);
      // A public lawn's fringe (see lawnFringe in street-furniture.js), up to a budget a cell
      else if (piece.kind === 'grass' && !this.distant && Math.floor(++tufts * keep) > Math.floor((tufts - 1) * keep)) {
        tint.set(piece.colour).multiplyScalar(piece.tint);
        this.item('grass-fringe', grassGeometry, this.materials.props, [x, piece.level, -s], [piece.width, piece.height, piece.width], `#${tint.getHexString()}`, piece.yaw);
      }
    }
  }
  // Residents walk the pavement round their block; pairs stroll together.
  buildLife() {
    this.walkers = []; this.loops = [];
    if (this.distant) return;
    const random = seededRandom(this.plan.seed + 912);
    for (const block of this.world.blocksByChunk.get(this.index) ?? []) {
      // (a block's walk is routed when first wanted: see WalkSpace)
      const loop = block.resident ? this.world.walks.block(block.index) : block;
      if (!loop) continue;
      const count = block.walkers ?? (block.perimeter > 140 ? 3 : 2), walkers = [];
      // (residents dress for their district)
      const middle = block.middle ?? loop.points.reduce((sum, p) => ({ x: sum.x + p.x / loop.points.length, y: sum.y + p.y / loop.points.length }), { x: 0, y: 0 });
      const district = cityStyleDistrict(middle.y, middle.x);
      for (let i = 0; i < count; i++) walkers.push({
        loop, phase: random(), speed: 1.1 + random() * 1.1, side: 0,
        direction: 1, size: .9 + random() * .22, width: .92 + random() * .16, color: pick(WALKER_COLORS, random),
        appearance: walkerAppearance(this.plan.seed + block.index * 131 + i * 719, district),
      });
      pairWalkers(walkers, this.plan.seed + block.index);
      // (a pair's bobs stay out of step: each keeps their own draw's)
      for (const walker of walkers) if (walker.floatPhase !== undefined) walker.floatPhase *= block.perimeter;
      // Everyone on a loop goes round it the same way at the same pace, each
      // pair or person on their own stretch of it: going both ways at paces
      // of their own they met head on and overtook, through each other, on
      // the one line. (Strollers out and back along a walk keep to its right.)
      const units = walkers.filter(walker => !(walker.pairOffset > 0)), first = walkers[0].phase, pace = loop.pace ?? walkers[0].speed;
      // (each a little off their mark, by their own draw, but for the strollers)
      const marks = units.map((walker, k) => (first + (k + (block.walkers ? 0 : walker.phase * .5)) / units.length) * loop.perimeter);
      walkers.forEach((walker, i) => {
        walker.phase = marks[units.indexOf(walker.pairOffset > 0 ? walkers[i - 1] : walker)];
        walker.direction = loop.direction ?? 1; walker.speed = pace;
      });
      // (who is on it, for the bus stops' riders to keep clear of: see BusStops)
      (loop.people ??= new Set()).add(walkers); this.loops.push([loop, walkers]);
      this.walkers.push(...walkers);
    }
    for (const walker of this.walkers) {
      const pose = offsetWalkerPose(walkPose(walker, 0), walker);
      // (nobody is drawn on a walk a building stands right across: see animate)
      const motion = walkerFloat(walker, 0, residentFloat), width = walker.loop.blocked ? 0 : walker.size * walker.width;
      this.item('residents', cityWalker, this.materials.residents, [pose.x - this.east, PAVEMENT_LEVEL + motion.lift, -(pose.s - this.start)],
        [width, walker.size * motion.stretch, width], walker.color, pose.yaw, motion.roll);
      this.batches.get('residents').items.at(-1).appearance = walker.appearance;
    }
  }
  animate(time, signalTime = time, animatePeople = true, contacts = null) {
    this.animateSignals(signalTime);
    if (!animatePeople || !this.peopleMesh) return;
    const mesh = this.peopleMesh;
    // (from where the residents are drawn to the world, for those knocked flying)
    this.peopleFrame ??= new THREE.Matrix4().makeTranslation(this.east, 0, -this.start);
    // (the player, in the residents' frame, for them to look round at)
    const player = contacts?.player, watch = player ? watching.set(player.u - this.east, -player.s + this.start) : null;
    walkBox.makeEmpty();
    for (let i = 0; i < this.walkers.length; i++) {
      const walker = this.walkers[i], partner = walker.pairOffset ? this.walkers[i + (walker.pairOffset < 0 ? 1 : -1)] : null;
      // (nobody walks a pavement a building stands right across: see WalkSpace)
      if (walker.loop.blocked) { mesh.setMatrixAt(i, GONE); continue; }
      const pose = offsetWalkerPose(walkPose(walker, walkedAt(walker, time) - pairLag(walker)), walker);
      const motion = walkerFloat(walker, time, residentFloat), width = walker.size * walker.width;
      const x = pose.x - this.east, z = -(pose.s - this.start), pace = paceAt(walker, time);
      // The slower they go, the less they bob; standing still, barely. Waiting
      // for someone knocked over or catching up, they turn to watch them;
      // going back to meet them, they face that way. Shoved aside by the
      // player on foot, they look round at them.
      let look = null;
      if (pace < 0) look = pose.yaw + Math.PI;
      else if (walker.shovedBy && time < walker.shovedBy.until) look = Math.atan2(x - walker.shovedBy.x, z - walker.shovedBy.z);
      else if (standing(walker, time) && partner?.drawn && (partner.away || !standing(partner, time))) look = Math.atan2(x - partner.drawn.x, z - partner.drawn.z);
      const bob = .3 + .7 * Math.min(1, Math.abs(pace) / walker.speed);
      residentItem.p[0] = x; residentItem.p[1] = PAVEMENT_LEVEL + motion.lift * bob; residentItem.p[2] = z;
      residentItem.yaw = lookYaw(walker, pose.yaw, look, time); residentItem.roll = motion.roll * bob;
      setWalkerTurn(mesh, i, walker.away ? 0 : glance(walker, residentItem.yaw, x, z, watch, time, partner ? Math.sign(-walker.pairOffset) : 0));
      residentItem.scale[0] = residentItem.scale[2] = width; residentItem.scale[1] = walker.size * motion.stretch;
      const matrix = cityItemMatrix(residentItem, this.east, this.start, transform.matrix);
      lean(matrix, pace - walker.speed - .3);
      // Knocked over they stop, and so does anyone with them; up again, they
      // rejoin their walk from where they landed (see rejoinWalk), and once
      // back on it, catch up with each other (see regroupWalkers)
      const away = contacts?.person(walker, matrix, this.peopleFrame, .28 * width, time, rejoinWalk) ?? false;
      if (away && !walker.away) { walker.away = true; stopWalkers(walker, partner, time); }
      else if (!away && walker.away) { walker.away = false; regroupWalkers(walker, partner, time, walker.arrival ?? 0); walker.arrival = 0; }
      walker.drawn ??= { x: 0, y: 0, z: 0 };
      walker.drawn.x = matrix.elements[12]; walker.drawn.y = matrix.elements[13]; walker.drawn.z = matrix.elements[14];
      mesh.setMatrixAt(i, matrix);
      walkBox.expandByPoint(walkPoint.set(walker.drawn.x, walker.drawn.y, walker.drawn.z));
    }
    // (drawn while a sphere round where they are now is in view, not one round
    // all they might walk)
    if (!walkBox.isEmpty()) { walkBox.getBoundingSphere(mesh.boundingSphere); mesh.boundingSphere.radius += RESIDENT; }
    mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
  }
  animateSignals(signalTime) {
    const phase = Math.floor(signalTime % 24);
    // The lamps change at six moments in each cycle; recolor only then.
    const northGreen = cityGreen('north', signalTime), eastGreen = cityGreen('east', signalTime);
    const lights = (northGreen ? 1 : phase === 10 ? 2 : 0) + (eastGreen ? 3 : phase === 22 ? 6 : 0);
    if (lights === this.signalLights || !this.signalMesh) return;
    this.signalLights = lights;
    for (const signal of this.features.signals) {
      const north = signal.axis === 'north', green = north ? northGreen : eastGreen, amber = north ? phase === 10 : phase === 22;
      for (let i = 0; i < 3; i++) {
        this.signalMesh.setColorAt(signal.indices[i], (i === 2 && green) ? SIGNAL_GREEN : (i === 1 && amber) ? SIGNAL_AMBER : (i === 0 && !green && !amber) ? SIGNAL_RED : SIGNAL_OFF);
      }
    }
    this.signalMesh.instanceColor.needsUpdate = true;
  }
  *finishSteps() {
    // Street lamps light the road below their heads, lanterns the walk round them
    const lights = (key, head, drop) => (this.batches.get(key)?.items ?? []).map(item => {
      const matrix = cityItemMatrix(item, this.east, this.start, transform.matrix);
      const point = head.clone().applyMatrix4(matrix);
      return { kind: key, x: point.x + this.east, y: point.y, z: point.z - this.start, ground: point.y - drop, yaw: Math.atan2(matrix.elements[8], matrix.elements[10]), item };
    });
    this.features.lamps = [...lights('lamp', LAMP_HEAD, LAMP_HEAD.y), ...lights('lantern', new THREE.Vector3(0, LANTERN_HEIGHT, 0), LANTERN_HEIGHT)];
    // The cell's building bodies are one flat-shaded mesh, with the edges of its thin paving
    faceSlabEdges(this); yield;
    const bodies = bodiesMesh(this.bodies, this.materials['merged-solid']);
    if (bodies) this.group.add(bodies);
    this.bodies = null;
    yield;
    yield* renderBatchSteps(this.group, this.batches, this.east, this.start, this.distant);
    this.signalMesh = this.group.getObjectByName('citydriver-signal-lens');
    this.peopleMesh = this.group.getObjectByName('citydriver-residents');
    if (this.peopleMesh) {
      this.peopleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // Their initial positions don't bound the walk around the block, so bound
      // the loops they walk, with room for anyone shoved or knocked flying. The old
      // sphere round the whole cell and its neighbors kept every chunk's residents
      // drawn and animated, and the chunk itself couldn't be culled.
      const walks = new THREE.Box3();
      for (const loop of new Set(this.walkers.map(walker => walker.loop))) {
        for (const p of loop.points) walks.expandByPoint(walkPoint.set(p.x - this.east, PAVEMENT_LEVEL + 1, this.start - p.y));
      }
      const reach = this.peopleMesh.userData.reach = walks.getBoundingSphere(new THREE.Sphere());
      reach.radius += WALKERS_STRAY; this.peopleMesh.boundingSphere = reach.clone();
      addWalkerAlert(this.peopleMesh, this.world.peopleAlert);
    }
    this.group.matrixAutoUpdate = false;
    this.collisionBounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    for (const c of this.features.colliders) {
      this.collisionBounds.minX = Math.min(this.collisionBounds.minX, c.x - c.reach);
      this.collisionBounds.maxX = Math.max(this.collisionBounds.maxX, c.x + c.reach);
      this.collisionBounds.minZ = Math.min(this.collisionBounds.minZ, c.z - c.reach);
      this.collisionBounds.maxZ = Math.max(this.collisionBounds.maxZ, c.z + c.reach);
    }
    this.batches = this.batch0 = this.batch1 = null;
  }
  mapFeatures() {
    const colliders = this.features.colliders, laid = this.laid ?? [], frames = this.frames ?? [];
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      // A footprint: its corners (see polygonSolid; an outline of its own for
      // one a builder pushed itself, as city-jump-models.js does)
      const outline = c.logicalPolygon, corners = outline ? outline.map(([u, s]) => ({ x: u, z: -s })) : c.x === undefined ? laid[i] : null;
      if (corners) {
        const n = corners.length;
        let x = 0, z = 0, reach = -Infinity;
        for (let k = 0; k < n; k++) { x += corners[k].x; z += corners[k].z; }
        c.corners = corners; c.x = x / n; c.z = z / n;
        for (let k = 0; k < n; k++) reach = Math.max(reach, Math.hypot(corners[k].x - c.x, corners[k].z - c.z));
        c.reach = reach; c.heading = 0;
        if (outline) delete c.logicalPolygon;
        continue;
      }
      // (cityAffinePoint of each point in its frame, or one square to the map at its anchor: see cityRigidFrame)
      const s = -c.z, u = c.x, anchor = laid[i], frame = frames[i], as = anchor ? anchor.s : s, au = anchor ? anchor.u : u;
      let fs = as, fu = au, ns = 1, nu = 0, es = -0, eu = 1;
      if (frame) { fs = frame.s; fu = frame.u; ns = frame.ns; nu = frame.nu; es = frame.es; eu = frame.eu; }
      const ds = s - as, du = u - au;
      c.x = fu + ds * nu + du * eu; c.z = -(fs + ds * ns + du * es);
      if (c.halfWidth !== undefined) {
        const corners = new Array(4);
        let reach = -Infinity;
        for (let k = 0; k < 4; k++) {
          const ds = s + (k < 2 ? -1 : 1) * c.halfLength - as, du = u + (k === 1 || k === 2 ? 1 : -1) * c.halfWidth - au;
          const corner = corners[k] = { x: fu + ds * nu + du * eu, z: -(fs + ds * ns + du * es) };
          reach = Math.max(reach, Math.hypot(corner.x - c.x, corner.z - c.z));
        }
        c.corners = corners; c.reach = reach; c.heading = Math.atan2(nu, ns);
      }
    }
    this.laid = this.frames = null;
  }
  dispose() {
    this.construction?.return(); this.construction = null;
    for (const [loop, walkers] of this.loops ?? []) loop.people?.delete(walkers);
    this.loops = null;
    this.group.removeFromParent(); for (const mesh of this.group.children) mesh.dispose();
  }
}

// The stretch of a walk from `from` to `to` meters along it
function sliceWalk(walk, from, to) {
  const out = [];
  let travelled = 0;
  for (let i = 1; i < walk.length; i++) {
    const a = walk[i - 1], b = walk[i], length = Math.hypot(b.x - a.x, b.y - a.y);
    const at = d => ({ x: a.x + (b.x - a.x) * (d - travelled) / length, y: a.y + (b.y - a.y) * (d - travelled) / length });
    if (length > 1e-6 && travelled + length >= from && travelled <= to) {
      if (!out.length) out.push(at(Math.max(from, travelled)));
      out.push(at(Math.min(to, travelled + length)));
    }
    travelled += length;
  }
  return out;
}
// A walk's points moved `shift` meters to the right of the way it runs
function keepRight(walk, shift) {
  return walk.map((p, i) => {
    const a = walk[Math.max(0, i - 1)], b = walk[Math.min(walk.length - 1, i + 1)], length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: p.x + (b.y - a.y) / length * shift, y: p.y - (b.x - a.x) / length * shift };
  });
}

export class CitydriverWorld {
  constructor(scene) {
    this.scene = scene; this.chunks = new Map(); this.origin = 0; this.center = null; this.radius = 0;
    // Counts lamps knocked down or put back, for the night lighting to notice
    this.lampRevision = 0;
    // How many cells out the lit windows are the panes' own (see cityRing)
    this.lit = 0;
    this.pending = []; this.building = null; this.materials = resources(); this.nav = navGraph();
    // Demolition's red residents, off until setPeopleAlert
    this.peopleAlert = createWalkerAlert();
    this.animationFrustum = new THREE.Frustum(); this.animationMatrix = new THREE.Matrix4(); this.animationSphere = new THREE.Sphere();
    // Where people walk, and what stands on the pavements (see WalkSpace)
    this.walks = new WalkSpace();
    this.prepareLots(); this.bridges = findBridges(); this.placeFurniture();
    this.harbour = new HarbourBoats(scene, this.materials);
    this.fountainJets = new FountainJets(scene);
    this.ducks = new Ducks(scene, this.materials.props);
    this.movers = new Movers(scene, this.materials);
    this.busStops = new BusStops(scene, this.materials.residents, this.peopleAlert, this.shelters, this.nav, this.walks);
    // What never moves casts into the sun's cached shadows (see StaticShadows)
    this.shadows = StaticShadows.of(scene);
    this.staticGroup = new THREE.Group(); this.staticGroup.name = 'citydriver-static'; this.staticGroup.matrixAutoUpdate = false; this.staticGroup.updateMatrixWorld = settledMatrixWorld;
    scene.add(this.staticGroup);
    this.buildStatic(); this.staticGroup.updateMatrix();
    this.distantGroup = new THREE.Group(); this.distantGroup.name = 'citydriver-distant-city'; this.distantGroup.matrixAutoUpdate = false;
    // (soft shading is a couple of meters wide: on a block 300 m off and more it shows in no pixel, and drew the ring twice)
    this.distantGroup.userData.ambientOcclusion = false;
    scene.add(this.distantGroup);
    this.distant = new Map(); this.distantPending = [];
    // Past the skyline, the far city (see city-far.js), and the lights of the whole of it by night
    this.far = new FarCity(this, scene); this.lights = new CityLights(this, scene);
    // Detailed chunks the car has left, kept out of the scene for a while, and
    // the ones built ahead of it: crossing back over a cell edge, or into the
    // cell it was heading for, needs no build at all
    this.spare = new Map(); this.prefetching = null;
    // The skyline chunk being built in the frame budget, and the cells whose lit windows the lights have read
    this.distantBuilding = null; this.litCells = new Set();
    this.shadowDetail = true;
    for (let ix = CITY.ix0; ix <= CITY.ix1; ix++) for (let iz = CITY.iz0; iz <= CITY.iz1; iz++) this.distantPending.push({ ix, iz, key: `${ix},${iz}` });
  }
  inCity(ix, iz) { return ix >= CITY.ix0 && ix <= CITY.ix1 && iz >= CITY.iz0 && iz <= CITY.iz1; }
  prepareLots() {
    // (a square's loop has an index of its own, past the blocks', for its walkers' looks)
    const SQUARE_LOOPS = 1e5;
    this.lotsByChunk = new Map(); this.blocksByChunk = new Map(); this.walksByChunk = new Map();
    // People walk round every block big enough. Which blocks, how many
    // people and whose chunk they are go by the block's curb, as they always
    // have. The walk itself keeps to the lot line, clear of the furniture,
    // and is routed when its chunk is built (see WalkSpace.block).
    CITY.blocks.forEach((block, index) => {
      if (block.kerb.length < 3) return;
      // (the cells a block's pavement reaches into: each checks the walk against its own colliders)
      const bounds = block.kerb.reduce((b, p) => [Math.min(b[0], p.x), Math.max(b[1], p.x), Math.min(b[2], p.y), Math.max(b[3], p.y)], [Infinity, -Infinity, Infinity, -Infinity]);
      for (let ix = Math.floor(bounds[0] / CITY_CELL); ix <= Math.floor(bounds[1] / CITY_CELL); ix++) for (let iz = Math.floor(bounds[2] / CITY_CELL); iz <= Math.floor(bounds[3] / CITY_CELL); iz++) {
        const cell = `${ix},${iz}`;
        if (!this.walksByChunk.has(cell)) this.walksByChunk.set(cell, []);
        this.walksByChunk.get(cell).push(index);
      }
      const points = offsetPolygon(block.kerb, -1.5);
      if (points.length < 3) return;
      let perimeter = 0;
      for (let i = 0; i < points.length; i++) { const a = points[i], b = points[(i + 1) % points.length]; perimeter += Math.hypot(b.x - a.x, b.y - a.y); }
      if (perimeter < 70) return;
      const centre = averagePoint(points), key = cityCell(centre.y, centre.x).key;
      if (!this.blocksByChunk.has(key)) this.blocksByChunk.set(key, []);
      this.blocksByChunk.get(key).push({ index, resident: true, perimeter, middle: centre });
    });
    // and round each square's paved circle, past its fountain, tower or
    // stalls (nobody ever went into the squares)
    for (const entry of cityParks()) {
      const ring = entry.park.square && entry.plaza ? entry.walks.at(-1) : null;
      if (!ring || ring.length < 8 || Math.hypot(ring[0].x - ring.at(-1).x, ring[0].y - ring.at(-1).y) > .01) continue;
      const points = ring.slice(0, -1), cumulative = [0];
      for (let i = 0; i < points.length; i++) { const a = points[i], b = points[(i + 1) % points.length]; cumulative.push(cumulative[i] + Math.hypot(b.x - a.x, b.y - a.y)); }
      const key = cityCell(entry.plaza.y, entry.plaza.x).key;
      if (!this.blocksByChunk.has(key)) this.blocksByChunk.set(key, []);
      // (one way round at one pace, as round a block)
      this.blocksByChunk.get(key).push({ index: SQUARE_LOOPS + entry.index, points, cumulative, perimeter: cumulative[points.length], direction: randomAt(entry.index, 7743, CITY.seed) < .5 ? 1 : -1, pace: 1.2 + randomAt(entry.index, 7744, CITY.seed) * .6 });
    }
    // and out along the walks of the parks and squares and back, keeping to
    // their right, a stretch of up to about 90 m at a time so each stretch's
    // people stay in a chunk or two: one or two to a stretch (the big park
    // had nobody in it, its loop spanning too many chunks to cull)
    const STROLL_LOOPS = 2e5;
    const stroll = (walk, index) => {
      const length = walk.reduce((sum, p, i) => i ? sum + Math.hypot(p.x - walk[i - 1].x, p.y - walk[i - 1].y) : 0, 0);
      if (length < 14) return;
      const stretches = Math.max(1, Math.round(length / 90)), step = length / stretches;
      for (let k = 0; k < stretches; k++) {
        // (neighboring stretches turn back short of each other, not in one spot)
        const part = sliceWalk(walk, k * step + (k ? .8 : 0), (k + 1) * step - (k < stretches - 1 ? .8 : 0));
        if (part.length < 2) continue;
        const points = [...keepRight(part, .6), ...keepRight(part.slice().reverse(), .6)], cumulative = [0];
        for (let i = 0; i < points.length; i++) { const a = points[i], b = points[(i + 1) % points.length]; cumulative.push(cumulative[i] + Math.hypot(b.x - a.x, b.y - a.y)); }
        const middle = part[Math.floor(part.length / 2)], key = cityCell(middle.y, middle.x).key;
        if (!this.blocksByChunk.has(key)) this.blocksByChunk.set(key, []);
        this.blocksByChunk.get(key).push({ index: STROLL_LOOPS + index * 16 + k, points, cumulative, perimeter: cumulative[points.length], walkers: step > 45 ? 2 : 1 });
      }
    };
    // (a park's walk runs on across the pavement to the middle of the street
    // at its gate: only the stretch on its lawn is walked, a meter in)
    const lawns = cityParks().filter(entry => !entry.park.square && entry.park.lawn.length >= 3).map(entry => entry.park.lawn);
    const onLawn = walk => {
      const lawn = lawns.find(ring => walk.some(p => insidePolygon(p, ring)));
      if (!lawn) return [];
      const length = walk.reduce((sum, p, i) => i ? sum + Math.hypot(p.x - walk[i - 1].x, p.y - walk[i - 1].y) : 0, 0), inside = d => insidePolygon(sliceWalk(walk, d, d)[0] ?? walk[0], lawn);
      let from = 0, to = length;
      while (from < length && !inside(from)) from += .5;
      while (to > from && !inside(to)) to -= .5;
      return to - from > 2 ? sliceWalk(walk, from + 1, to - 1) : [];
    };
    CITY.roads.forEach((road, index) => { if (road.kind === 'path') stroll(onLawn(road.points), index); });
    for (const entry of cityParks()) if (entry.park.square) entry.walks.forEach((walk, k) => { if (walk.length === 2) stroll(walk, CITY.roads.length + entry.index * 8 + k); });
    CITY.lots.forEach((polygon, index) => {
      const centre = averagePoint(polygon), area = calcPolygonArea(polygon), cell = cityCell(centre.y, centre.x);
      const lot = { polygon, index, block: CITY.lotBlocks?.[index] ?? -1, edges: CITY.lotEdges?.[index] ?? null, depth: CITY.lotDepths?.[index] ?? 0, centre, area, seed: Math.floor(randomAt(Math.round(centre.x), Math.round(centre.y) + 7102, CITY.seed) * 0xffffffff) >>> 0 };
      if (!this.lotsByChunk.has(cell.key)) this.lotsByChunk.set(cell.key, []);
      this.lotsByChunk.get(cell.key).push(lot);
    });
    // A venue with a block to itself is built as one lot, the whole block
    for (const place of cityPlaces()) {
      if (place.block === undefined) continue;
      const polygon = place.polygon, centre = { x: place.u, y: place.s }, cell = cityCell(place.s, place.u);
      const lot = { polygon, block: place.block, edges: null, depth: 0, centre, area: calcPolygonArea(polygon), place, seed: Math.floor(randomAt(Math.round(centre.x), Math.round(centre.y) + 7104, CITY.seed) * 0xffffffff) >>> 0 };
      if (!this.lotsByChunk.has(cell.key)) this.lotsByChunk.set(cell.key, []);
      this.lotsByChunk.get(cell.key).push(lot);
    }
  }
  // Lamps, trees, signs and signals, railings and the parks' trees and
  // benches: placed once (see street-furniture.js) and handed to whichever chunk
  // they fall in.
  placeFurniture() {
    this.furnitureByChunk = new Map(); this.shelters = [];
    const signs = [], add = piece => {
      if (piece.kind === 'shelter') this.shelters.push(piece);
      // (a parking sign's place is settled once everything else stands: see below)
      if (piece.kind === 'parking-sign') signs.push(piece); else this.walks.add(piece);
      const key = cityCell(piece.s, piece.u).key;
      if (!this.furnitureByChunk.has(key)) this.furnitureByChunk.set(key, []);
      this.furnitureByChunk.get(key).push(piece);
    };
    placeStreetFurniture(this.nav, this.bridges, add);
    // A driveway's parking sign is placed by the lot line, where people
    // walk. It stands by the curb instead, on the lamps' line, wherever
    // nothing else has taken that spot: straight out from where it was
    // placed, so nothing else moves (everything was placed round its old
    // place), and at any width of pavement.
    for (const piece of signs) {
      const nx = Math.cos(piece.yaw), ny = Math.sin(piece.yaw);
      let out = 0;
      while (out < 12 && surfaceAt(piece.s - ny * (out + .1), piece.u - nx * (out + .1)) === 'pavement') out += .1;
      const u = piece.u - nx * (out - KERBSIDE.lamp), s = piece.s - ny * (out - KERBSIDE.lamp);
      if (out > KERBSIDE.lamp + .9 && out < 12 && this.walks.clear(u, s, .1, .5)) {
        const from = this.furnitureByChunk.get(cityCell(piece.s, piece.u).key), key = cityCell(s, u).key;
        piece.u = u; piece.s = s;
        if (this.furnitureByChunk.get(key) !== from) {
          from.splice(from.indexOf(piece), 1);
          if (!this.furnitureByChunk.has(key)) this.furnitureByChunk.set(key, []);
          this.furnitureByChunk.get(key).push(piece);
        }
      }
      this.walks.add(piece);
    }
    // (and the bridges' piers, drawn with the streets, which only something
    // flying under a bridge can meet: see features.piers)
    for (const { outline } of bridgePiers()) { const centre = averagePoint(outline); add({ kind: 'pier', s: centre.y, u: centre.x, outline }); }
  }
  buildStatic() {
    const ground = new Surface(), roads = new Surface(), paths = new Surface(), water = new Surface(), walls = new Surface();
    // The big surfaces are tiled (see STATIC_TILE); paths and water are small
    // (`order`: the roads and the paths lie on the land and the lawns, and
    // draw after them: see drawOrder in chunk-batches.js. The paths can't go in
    // the ground's tiles: a big lawn is a mesh of its own, and from the air hid them)
    const add = (surface, material, { castShadow = false, receiveShadow = true, ambientOcclusion = true, name = 'static', tiled = false, order = 0 } = {}) => {
      if (surface.empty) return;
      for (const geometry of tiled ? surface.tiles(STATIC_TILE) : [surface.build()]) {
        // (but the water, a few big triangles with their flow)
        const mesh = new THREE.Mesh(geometry.attributes.flowDirection ? geometry : weld(geometry), material);
        mesh.name = `citydriver-${name}`; mesh.castShadow = castShadow; mesh.receiveShadow = receiveShadow; mesh.renderOrder = order;
        if (!ambientOcclusion) mesh.userData.ambientOcclusion = false;
        if (surface === water) waterWatch.watch(mesh);
        stableShadowDepth(mesh); mesh.matrixAutoUpdate = false; mesh.updateMatrix();
        this.staticGroup.add(mesh); this.shadows.hold(mesh);
      }
    };
    buildStreetSurfaces({ ground, roads, paths, water, walls }, this.nav, this.bridges);
    add(ground, this.materials.ground, { name: 'ground', tiled: true });
    add(roads, this.materials.road, { name: 'roads', tiled: true, order: 1 });
    add(paths, this.materials.ground, { name: 'paths', order: 1 });
    // (after the ground and the far city, which hide most of it: it is dear to shade, and see WaterWatch)
    add(water, this.materials.water, { name: 'water', ambientOcclusion: false, order: .75 });
    add(walls, this.materials.ground, { name: 'walls', castShadow: true, tiled: true });
  }
  // (`skyline: false` leaves the skyline for a later call, so the loading
  // screen can say which it is building. `skyline: 'near'` builds the skyline
  // chunks the ring round the car can show and leaves the rest to later
  // calls with a budget: only the far city is made from those, and it is
  // built by the frames in any case. The loading screen asks for that: all
  // 320 at once were a sixth of its time.)
  // Whether any of the city round here, out to the horizon, is still to be built or shown
  get unfinished() { return Boolean(this.pending.length || this.distantPending.length || this.distantBuilding) || !this.far.finished; }
  update(s, u, { budgetMs = Infinity, skyline = true } = {}) {
    const deadline = performance.now() + budgetMs;
    // (in a frame's budget one chunk or far tile is drawn for the first time, at most: see skylineShown)
    this.reveals = Number.isFinite(budgetMs) ? 1 : Infinity;
    if (this.reveals === Infinity) this.lights.settle();
    const cell = cityCell(s, u), window = residentWindow(), radius = window.cells;
    // (skyline blocks are drawn this many cells out, and the far city beyond)
    const near = radius + window.skyline;
    this.track(s, u);
    if (this.center !== cell.key || this.radius !== radius || this.near !== near) {
      // After a jump (the first frame, a reset, a new route) the whole
      // collision neighborhood is built before the car moves
      const last = this.centerCell;
      this.jumped = !last || Math.max(Math.abs(last.ix - cell.ix), Math.abs(last.iz - cell.iz)) > 1;
      if (this.jumped) this.lit = radius;
      this.center = cell.key; this.centerCell = cell; this.radius = radius; this.near = near;
      for (const [key, chunk] of this.chunks) {
        if (Math.abs(chunk.ix - cell.ix) > radius || Math.abs(chunk.iz - cell.iz) > radius) {
          this.chunks.delete(key); chunk.group.removeFromParent(); this.spare.set(key, chunk); this.castersMoved(chunk);
        }
      }
      this.pending = [];
      for (let ix = cell.ix - radius; ix <= cell.ix + radius; ix++) for (let iz = cell.iz - radius; iz <= cell.iz + radius; iz++) {
        const key = `${ix},${iz}`;
        if (!this.inCity(ix, iz) || this.chunks.has(key)) continue;
        // (one kept from before is back as it was: one built ahead has yet to be drawn, and waits its turn below)
        const spare = this.spare.get(key);
        if (spare?.drawn) { this.spare.delete(key); this.place(spare); continue; }
        this.pending.push({ ix, iz, key, distance: Math.max(Math.abs(ix - cell.ix), Math.abs(iz - cell.iz)), gap: this.gap(ix, iz, s, u) });
      }
      this.pending.sort((a, b) => a.distance - b.distance || a.gap - b.gap || a.iz - b.iz || a.ix - b.ix);
      // A chunk built ahead of time for a cell the car has now reached goes on building as needed
      if (this.prefetching && this.pending.some(next => next.key === this.prefetching.index) && !this.building) { this.building = this.prefetching; this.prefetching = null; }
      if (this.building) {
        const at = this.pending.findIndex(next => next.key === this.building.index);
        if (at < 0) { this.building.dispose(); this.building = null; }
        else if (at > 0 && this.pending[at].distance === this.pending[0].distance) this.pending.unshift(...this.pending.splice(at, 1));
      }
      const ahead = this.prefetching;
      if (ahead && !this.pending.some(next => next.key === ahead.index) && !this.prefetchable(ahead.ix, ahead.iz)) { ahead.dispose(); this.prefetching = null; }
      this.trimSpare(s, u);
      this.streamSkyline(cell, near);
      // The skyline fills in from the car outward, and is only drawn where the fog can show it
      this.distantPending.sort((a, b) => Math.hypot(a.ix - cell.ix, a.iz - cell.iz) - Math.hypot(b.ix - cell.ix, b.iz - cell.iz));
      // (what is out of the ring now goes at once; one to be shown for the first time waits for revealSkyline)
      for (const chunk of this.distant.values()) this.showDistant(chunk, this.skylineShown(chunk, false));
    }
    let built = 0;
    // A chunk the car is about to reach is built now, whatever the budget
    for (let i = 0; i < this.pending.length; i++) {
      const next = this.pending[i];
      if (next.distance > 1 || !(this.jumped || this.gap(next.ix, next.iz, s, u) < URGENT_REACH)) continue;
      const chunk = this.spare.get(next.key) ?? this.claim(next.key) ?? new CityChunk(this, next.ix, next.iz, false, true);
      this.spare.delete(next.key); chunk.buildUntil();
      this.pending.splice(i--, 1); this.place(chunk); built++;
      // (it is the frame's first draw, if it has not been drawn before: nothing else is shown for the first time with it)
      if (chunk.fresh === 1) this.reveals--;
    }
    this.jumped = false;
    // and the rest nearest first, within the budget. A chunk built ahead, or
    // built just now, goes in as it is in a frame of its own: a cell crossed
    // brings a row of them, each a megabyte or two of buffers the graphics
    // card gets in its first render (see cull). Until its turn it waits
    // among the spare chunks, its skyline chunk standing, and the building
    // goes on to the next.
    for (let at = 0; at < this.pending.length;) {
      const next = this.pending[at];
      if (built > 0 && performance.now() >= deadline) break;
      let chunk = this.spare.get(next.key);
      if (!chunk) {
        if (this.building?.index !== next.key) {
          const started = this.claim(next.key);
          this.building?.dispose(); this.building = started ?? new CityChunk(this, next.ix, next.iz, false, true);
        }
        if (!this.building.buildUntil(deadline)) break;
        chunk = this.building; this.building = null;
        this.spare.set(next.key, chunk);
      }
      if (this.reveals <= 0) { at++; continue; }
      this.reveals--; this.spare.delete(next.key); this.pending.splice(at, 1);
      this.place(chunk); built++;
    }
    // then, in what time is left, the chunks the car is heading for
    if (!this.pending.length && Number.isFinite(budgetMs)) this.prefetch(s, u, deadline);
    if (skyline) {
      const far = next => Math.max(Math.abs(next.ix - cell.ix), Math.abs(next.iz - cell.iz)) > near + SKYLINE_KEEP;
      const later = skyline === 'near' ? this.distantPending.filter(far) : [];
      if (later.length) this.distantPending = this.distantPending.filter(next => !far(next));
      // (a far tile whose chunks are all built is made before more chunks
      // are: the far city fills in from the car outward as its chunks come,
      // not all at once after the last of them)
      if (Number.isFinite(budgetMs) && this.far.cell) this.far.build(deadline);
      this.buildDistant(deadline);
      if (later.length) this.distantPending.push(...later);
    }
    this.revealSkyline();
    this.far.update(cell, near, deadline);
    // (the windows are left to their panes only as far out as there are blocks
    // to have any: after a jump, or as the ring grows, they come over a while)
    if (this.lit > near || (this.lit < near && this.ringDrawn(cell, near))) this.lit = near;
    cityRing.value.set(u, -s, this.lit * CITY_CELL, radius * CITY_CELL);
    if (this.farRevision !== this.far.revision) { this.farRevision = this.far.revision; this.streamSkyline(cell, near); }
  }
  // The skyline chunks waiting to be built, nearest first, until `deadline`
  // (in steps within a frame's budget, as the detailed chunks are: one the
  // ring is coming to is built while driving, see streamSkyline; all of
  // them at once with no deadline)
  buildDistant(deadline = Infinity) {
    while ((this.distantBuilding || this.distantPending.length) && performance.now() < deadline) {
      if (!this.distantBuilding) { const next = this.distantPending.shift(); this.distantBuilding = new CityChunk(this, next.ix, next.iz, true, true); }
      if (!this.distantBuilding.buildUntil(deadline)) break;
      const chunk = this.distantBuilding; this.distantBuilding = null;
      chunk.group.position.set(chunk.east, 0, -chunk.start); chunk.group.updateMatrix();
      this.distant.set(chunk.index, chunk);
      this.far.add(chunk);
      // (its lit windows are the lights' from the first time it is built)
      if (!this.litCells.has(chunk.index)) { this.litCells.add(chunk.index); this.lights.add(chunk); }
      this.showDistant(chunk, this.skylineShown(chunk, false));
    }
  }
  // Whether every cell so many out has its block in the scene
  ringDrawn({ ix, iz }, near) {
    for (let x = ix - near; x <= ix + near; x++) for (let z = iz - near; z <= iz + near; z++) {
      const key = `${x},${z}`;
      if (this.inCity(x, z) && !this.chunks.has(key) && !this.distant.get(key)?.group.parent) return false;
    }
    return true;
  }
  // How far a point is from a cell's square
  gap(ix, iz, s, u) {
    const du = Math.max(ix * CITY_CELL - u, 0, u - (ix + 1) * CITY_CELL), ds = Math.max(iz * CITY_CELL - s, 0, s - (iz + 1) * CITY_CELL);
    return Math.hypot(du, ds);
  }
  // A detailed chunk into the scene, over its skyline
  place(chunk) {
    chunk.group.position.set(chunk.east, 0, -chunk.start); chunk.group.updateMatrix();
    chunk.group.visible = true; applyShadowDetail(chunk.group, this.shadowDetail);
    this.chunks.set(chunk.index, chunk); this.scene.add(chunk.group); this.castersMoved(chunk); this.lights.show(chunk.index);
    // (its buffers go to the graphics card in its first render, wherever the lens points: see cull)
    if (!chunk.drawn) { chunk.drawn = true; chunk.fresh = 1; }
    const distant = this.distant.get(chunk.index); if (distant) this.showDistant(distant, false);
    // (the far city drew its cell, if its skyline chunk was not built yet)
    else this.far.stale = true;
  }
  // Skyline chunks are kept only within SKYLINE_KEEP cells of their ring,
  // once the far city has their cells: the rest were a hundred megabytes of
  // buffers that nothing draws. One the ring is coming to is built again in
  // the frame budget, and the far city goes on drawing its cell until then.
  streamSkyline(cell, near) {
    const keep = near + SKYLINE_KEEP, off = at => Math.max(Math.abs(at.ix - cell.ix), Math.abs(at.iz - cell.iz));
    for (const [key, chunk] of this.distant) {
      if (off(chunk) <= keep || !this.far.has(chunk.ix, chunk.iz)) continue;
      if (chunk.group.parent) this.castersMoved(chunk);
      this.distant.delete(key); this.far.remove(chunk); chunk.dispose();
    }
    const building = this.distantBuilding;
    if (building && off(building) > keep && this.far.has(building.ix, building.iz)) { building.dispose(); this.distantBuilding = null; }
    this.distantPending = this.distantPending.filter(next => off(next) <= keep || !this.far.has(next.ix, next.iz));
    const waiting = new Set(this.distantPending.map(next => next.key));
    for (let ix = cell.ix - keep; ix <= cell.ix + keep; ix++) for (let iz = cell.iz - keep; iz <= cell.iz + keep; iz++) {
      const key = `${ix},${iz}`;
      if (this.inCity(ix, iz) && !this.distant.has(key) && !waiting.has(key) && this.distantBuilding?.index !== key) this.distantPending.push({ ix, iz, key });
    }
  }
  // A skyline chunk is drawn where no detailed chunk is, within the ring of
  // them round the car. Past it is the far city's, which builds in the first
  // seconds, nearest first: until a tile is built there are only its streets.
  // (Standing in for it with skyline chunks drew every one in view, about
  // 1,400 draws a frame for as long as the building took: ten seconds on a
  // phone.)
  //
  // A chunk's buffers go to the graphics card the first time the renderer
  // comes to it, a few hundred kilobytes each, and a cell crossed brings a
  // row of them into the ring. So one is shown for the first time a frame
  // (the far city draws the others' cells meanwhile), unculled for that one
  // render (`fresh`, see cull) so it is then and not when the lens first
  // turns to a row of them. Which one is revealSkyline's to say (`reveal`
  // false leaves a chunk not yet drawn for it): after the frame's detailed
  // chunks, and the nearest first. Asked in the order the chunks were made,
  // one four cells behind the car took the frame's first draw from a row
  // of furnished blocks ready ahead of it.
  skylineShown(chunk, reveal = true) {
    if (this.chunks.has(chunk.index)) return false;
    const cell = this.centerCell;
    if (Math.max(Math.abs(chunk.ix - cell.ix), Math.abs(chunk.iz - cell.iz)) > this.near) return false;
    if (chunk.drawn) return true;
    // (with no budget everything is shown at once: the loading screen, tests and kits)
    if (this.reveals !== Infinity && (!reveal || this.reveals <= 0)) { this.unshown = true; this.far.stale = true; return false; }
    this.reveals--; chunk.drawn = true; chunk.fresh = 1;
    return true;
  }
  // The nearest skyline chunk waiting to be shown for the first time, if the frame has a first draw left
  revealSkyline() {
    if (!this.unshown || this.reveals <= 0) return;
    const cell = this.centerCell;
    let best = null, gap = Infinity;
    for (const chunk of this.distant.values()) {
      if (chunk.drawn || this.chunks.has(chunk.index) || Math.max(Math.abs(chunk.ix - cell.ix), Math.abs(chunk.iz - cell.iz)) > this.near) continue;
      const d = Math.hypot(chunk.ix - cell.ix, chunk.iz - cell.iz);
      if (d < gap) { best = chunk; gap = d; }
    }
    this.unshown = Boolean(best);
    if (best) { this.showDistant(best, this.skylineShown(best)); this.far.stale = true; }
  }
  // A skyline chunk out of range or under a detailed chunk leaves the scene,
  // so the renderer does not walk its meshes every frame
  showDistant(chunk, shown) {
    chunk.group.visible = shown;
    if (shown && !chunk.group.parent) { this.distantGroup.add(chunk.group); this.castersMoved(chunk); this.lights.show(chunk.index); }
    else if (!shown && chunk.group.parent) { chunk.group.removeFromParent(); this.castersMoved(chunk); }
  }
  // A chunk's casters came into the scene or left it, everything but its
  // residents being static (see StaticShadows): the sun's cached shadows are
  // drawn again if it lies in their region
  castersMoved(chunk) {
    for (const mesh of chunk.group.children) if (mesh !== chunk.peopleMesh) this.shadows.hold(mesh);
    // (not kept: a sphere found while the chunk is first drawn unculled is none, see cull)
    const bounds = chunk.bounds === undefined ? chunkBounds(chunk.group) : chunk.bounds;
    this.shadows.changed(bounds && meshSphere.copy(bounds).applyMatrix4(chunk.group.matrix));
  }
  // A chunk being built already, for the budget or ahead of the car
  claim(key) {
    for (const slot of ['building', 'prefetching']) {
      const chunk = this[slot];
      if (chunk?.index === key) { this[slot] = null; return chunk; }
    }
    return null;
  }
  // The way the car has been going, over the last few meters
  track(s, u) {
    const moved = this.trail ? Math.hypot(s - this.trail.s, u - this.trail.u) : Infinity;
    if (moved > 60) { this.trail = { s, u }; this.heading = null; return; }
    if (moved < 8) return;
    this.heading = { s: (s - this.trail.s) / moved, u: (u - this.trail.u) / moved };
    this.trail = { s, u };
  }
  // A cell of the ring just outside the detailed square, not built yet
  prefetchable(ix, iz) {
    const cell = this.centerCell, key = `${ix},${iz}`;
    return this.inCity(ix, iz) && !this.chunks.has(key) && !this.spare.has(key)
      && Math.max(Math.abs(ix - cell.ix), Math.abs(iz - cell.iz)) === this.radius + 1;
  }
  get spareLimit() { return 2 * (2 * this.radius + 1); }
  // Keep the nearest spare chunks, and none that are far from the car
  trimSpare(s, u) {
    const cell = this.centerCell;
    const spares = [...this.spare.values()].map(chunk => ({ chunk, gap: this.gap(chunk.ix, chunk.iz, s, u) })).sort((a, b) => a.gap - b.gap);
    spares.forEach(({ chunk }, i) => {
      const off = Math.max(Math.abs(chunk.ix - cell.ix), Math.abs(chunk.iz - cell.iz));
      // (one inside the square is waiting its turn to be placed)
      if (off <= this.radius || (i < this.spareLimit && off <= this.radius + 2)) return;
      this.spare.delete(chunk.index); chunk.dispose();
    });
  }
  // Build, into the spare chunks, the nearest chunk the car will want once it
  // crosses into the cell it is heading for
  prefetch(s, u, deadline) {
    if (performance.now() >= deadline) return;
    if (!this.prefetching) {
      if (!this.heading) return;
      const ahead = cityCell(s + this.heading.s * CITY_CELL, u + this.heading.u * CITY_CELL);
      if (ahead.key === this.center) return;
      let target = null;
      for (let ix = ahead.ix - this.radius; ix <= ahead.ix + this.radius; ix++) for (let iz = ahead.iz - this.radius; iz <= ahead.iz + this.radius; iz++) {
        if (!this.prefetchable(ix, iz)) continue;
        const gap = this.gap(ix, iz, s, u);
        if (!target || gap < target.gap) target = { ix, iz, gap };
      }
      if (!target) return;
      // (not when it would only push out a nearer spare chunk)
      if (this.spare.size >= this.spareLimit && [...this.spare.values()].every(chunk => this.gap(chunk.ix, chunk.iz, s, u) <= target.gap)) return;
      this.prefetching = new CityChunk(this, target.ix, target.iz, false, true);
    }
    if (!this.prefetching.buildUntil(deadline)) return;
    const chunk = this.prefetching; this.prefetching = null;
    this.spare.set(chunk.index, chunk); this.trimSpare(s, u);
  }
  // Whole chunks that neither the camera nor the sun's shadow can see are
  // hidden before the renderer walks their meshes one by one. A chunk is
  // hidden when the box round it is outside the view or it is fully fogged,
  // and in a chunk in view so is any mesh whose own box is not. But hidden
  // casters can still shade the city: what is inside the sun's frustum is
  // shown again for the sun's pass (see StaticShadows.showUnseen).
  cull(camera, shadow = null, fog = null) {
    // (a headset camera carries one frustum round both eyes, which three culls with too)
    const view = camera
      ? cullFrustum.setFromProjectionMatrix(cullMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), THREE.WebGLCoordinateSystem, camera.reversedDepth)
      : null;
    const { unseen, gated } = this.shadows;
    unseen.length = 0;
    const seen = chunk => {
      if (!view) return true;
      if (chunk.bounds === undefined) { chunk.bounds = chunkBounds(chunk.group); chunk.box = chunk.bounds && chunkBox(chunk); }
      if (!chunk.bounds) return true;
      cullSphere.copy(chunk.bounds).applyMatrix4(chunk.group.matrixWorld);
      const shades = Boolean(shadow?.intersectsSphere(cullSphere)), people = chunk.peopleMesh;
      if (shades && !gated) return true;
      const near = (!fog?.isPlayerFog || fog.intersectsSphere(cullSphere)) && (view.intersectsBox(chunk.box)
        || (Boolean(people) && view.intersectsSphere(cullSphere.copy(people.boundingSphere).applyMatrix4(chunk.group.matrixWorld))));
      for (const mesh of chunk.group.children) {
        if (mesh === people) continue;
        mesh.visible = !near || view.intersectsBox(mesh.userData.box);
        if (!mesh.visible && shades) unseen.push(mesh);
      }
      if (!near && shades) unseen.push(chunk.group);
      return near;
    };
    // A chunk in the scene for the first time goes through this one render
    // with no mesh of it culled, and is culled as the rest from the next. The
    // renderer sends a mesh's buffers to the graphics card when it first
    // comes to it: that is now, a megabyte or so as each chunk is placed,
    // behind the loading screen for the first of them. Left to the lens,
    // every chunk behind the car went up in the frame it first turned round
    // (21 MB at once, with the long view: the fog used to keep most of them
    // undrawn).
    const fresh = chunk => {
      if (chunk.fresh === 1) {
        chunk.fresh = chunk.group.children.filter(mesh => mesh.frustumCulled);
        for (const mesh of chunk.fresh) mesh.frustumCulled = false;
        chunk.group.visible = true;
        return true;
      }
      if (chunk.fresh) { for (const mesh of chunk.fresh) mesh.frustumCulled = true; chunk.fresh = null; }
      return false;
    };
    // (the streets' tiles the same way, those the far city has not hidden; the walls among them cast)
    if (view) for (const mesh of this.staticGroup.children) {
      if (mesh.userData.far || !mesh.geometry.userData.tile) continue;
      mesh.visible = view.intersectsBox(mesh.geometry.boundingBox ??= geometryBox(mesh.geometry));
      if (!mesh.visible && gated) unseen.push(mesh);
    }
    for (const chunk of this.chunks.values()) if (!fresh(chunk)) chunk.group.visible = seen(chunk);
    for (const chunk of this.distant.values()) if (chunk.group.parent && !fresh(chunk)) chunk.group.visible = seen(chunk);
    this.far.cull(view, fog);
    if (view) { this.harbour.cull(view); this.lights.cull(view); }
  }
  // How brightly the lit rooms show against the light outside, and how many
  // of them are lit (see cityState), a lamp on a mast blinking by the clock
  setWindowGlow(amount, state = {}) {
    const glow = Math.max(0, Math.min(1, amount)), glass = this.materials.glass.userData;
    glass.roomShare.value = roomShare({ windowGlow: glow, rooms: state.rooms }); glass.mast.value = mastLamp(state.clock ?? 0, this.lights?.calm);
    // (the signs light up as the windows do, and half go out with the shops)
    this.materials.signs.userData.glow.value = glow * glow * SIGN_GLOW * (.45 + .55 * shopsOpen(state.hour ?? 21));
    if (glow === this.windowGlow) return;
    this.windowGlow = glow;
    this.materials.lit.color.copy(DAY_WINDOW).lerp(NIGHT_WINDOW, glow * glow);
    // (and the shop windows, from the daylight in them to their lamps)
    this.materials.glass.userData.shopGlow.value = glow * glow * SHOP_GLOW; this.materials.glass.userData.shopDay.value = shopDaylight(glow);
    this.fountainJets?.setGlow(glow * glow);
  }
  // A demolition run warns of the residents, whose every knock is a fine:
  // they glow red, and show through anything but buildings when `ghosts`
  // (a stencil buffer) allows
  setPeopleAlert(on, ghosts = true) {
    this.materials.residents.userData.alert.value = on ? 1 : 0;
    this.peopleAlert.mask.visible = this.peopleAlert.ghost.visible = on && ghosts;
  }
  // Whether people, short street furniture and facade trim cast (see SMALL_CASTERS in chunk-batches.js)
  setShadowDetail(full) {
    if (full === this.shadowDetail) return;
    this.shadowDetail = full;
    for (const chunk of this.chunks.values()) applyShadowDetail(chunk.group, full);
    this.busStops.mesh.castShadow = full; this.shadows.changed();
  }
  // What the hour and the weather do to the city itself (see cityState)
  setSky(state) { this.setWindowGlow(state.windowGlow, state); setClocks(state.hour); }
  animate(time, signalTime = time, camera = null, contacts = null) {
    this.materials.water.userData.time.value = time;
    this.harbour.update(time, camera, this.scene.fog?.reach);
    this.fountainJets.update(time, this.chunks.values(), camera, this.origin);
    this.ducks.update(time, camera, this.origin);
    this.movers.update(time, camera);
    // (where people can stand, shoved, diving or walking back, and where the taxi's fares wait)
    if (contacts) { contacts.scenery = this.chunks; contacts.space = this.walks; }
    this.busStops.animate(time, contacts);
    if (camera) {
      camera.updateMatrixWorld();
      this.animationMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.animationFrustum.setFromProjectionMatrix(this.animationMatrix);
    }
    for (const chunk of this.chunks.values()) {
      let visible = true;
      if (camera && chunk.peopleMesh) {
        this.animationSphere.copy(chunk.peopleMesh.userData.reach);
        this.animationSphere.center.add(chunk.group.position);
        // Include residents whose shadows can fall into the visible area.
        this.animationSphere.radius += 12;
        visible = this.animationFrustum.intersectsSphere(this.animationSphere);
      }
      chunk.animate(time, signalTime, visible, contacts);
    }
  }
  warmupObjects() {
    return [...Object.entries(this.materials).filter(([key]) => key !== 'residents').map(([key, material]) => {
      if (key.startsWith('merged-') || key === 'ground' || key === 'water') return new THREE.Mesh(warmupMergedGeometry, material);
      const mesh = new THREE.InstancedMesh(boxGeometry, material, 1);
      mesh.setColorAt(0, tint.setRGB(1, 1, 1));
      return mesh;
    }), ...this.fountainJets.warmupObjects(), ...this.ducks.warmupObjects(), ...this.far.warmupObjects(), ...this.lights.warmupObjects()];
  }
  dispose() {
    for (const chunk of this.chunks.values()) chunk.dispose(); this.chunks.clear(); this.pending = [];
    for (const chunk of this.spare.values()) chunk.dispose(); this.spare.clear();
    this.building?.dispose(); this.building = null; this.prefetching?.dispose(); this.prefetching = null;
    for (const chunk of this.distant.values()) chunk.dispose(); this.distant.clear(); this.distantPending = [];
    this.distantBuilding?.dispose(); this.distantBuilding = null;
    this.distantGroup.removeFromParent(); this.harbour.dispose(); this.fountainJets.dispose(); this.ducks.dispose(); this.movers.dispose(); this.busStops.dispose();
    this.far.dispose(); this.lights.dispose();
    for (const mesh of this.staticGroup.children) if (!mesh.isInstancedMesh) mesh.geometry.dispose(); else mesh.dispose();
    this.staticGroup.removeFromParent();
    for (const material of Object.values(this.materials)) { material.map?.dispose(); material.dispose(); }
    this.peopleAlert.mask.dispose(); this.peopleAlert.ghost.dispose();
  }
}
