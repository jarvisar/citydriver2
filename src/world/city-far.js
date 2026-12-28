import * as THREE from 'three';
import { CITY } from './city.js';
import { ROAD_LEVEL, PAVEMENT_LEVEL, WATER_LEVEL } from './city-route.js';
import { COLOURS, PARAPET_TOP } from './city-streets.js';
import { cityTrees } from './city-assets.js';
import { DAY_WINDOW, roomColour } from './city-glass.js';
import { blockBatches } from './chunk-batches.js';

// The far city: everything past the ring of skyline blocks, out to the view
// distance. A tile of 3 x 3 cells, the static streets' tiles (STATIC_TILE in
// citydriver-world.js), is one mesh in one material, made from meshes already
// built: the tile's static land, asphalt, pavements and walls, then each cell's skyline
// chunk, its buildings and then its trees. Thin trim, furniture and the window
// panes are left out; the panes are painted on the walls instead (see
// farMaterial), so it all agrees with the tiers nearer the car.
//
// A cell is drawn by one tier: within `near` cells of the player's (a square)
// by its skyline or detailed chunk, past that by its tile here. A tile's
// ground stands in for the static tiles only where none of its cells is near.

// Cells a side of a tile
const SPAN = 3;
export const farTile = (ix, iz) => [Math.floor(ix / SPAN), Math.floor((-iz - 1) / SPAN)];
const tileKey = (tx, tz) => `${tx},${tz}`;
// What is kept of a triangle: nothing facing down, and no strip under THIN
// across (a sill, a curb, paint) unless it is a wall at least TALL high (a
// curved front's chords), a cornice's band (BAND deep and BROAD m2 or more: a
// parapet is a little deeper, and in its wall's own color), a sloping face of
// SLOPE m2 or more (a spire's facets, or a roof's strips round a bend: left
// out here and there, they were holes), or on the ground a level sliver of
// SPREAD or more (the long thin triangles a pavement is cut into). A tile is
// drawn from one side, as the blocks it stands for are: drawn from both, the
// backs of its buildings were a third of what it cost a card that shades slowly.
const THIN = .7, TALL = 2.5, SPREAD = 1, BAND = [.38, .56], BROAD = 2, SLOPE = .5, HAIR = .15, STEEP = .1, DOWN = -.3, UPRIGHT = .3, LEVEL = .99;
// A box is kept only this big every way (roof plant and chimneys, not frames
// and sills), or as a slab this wide both ways (a station's canopy)
const BOX = .6, SLAB = 3;
// The stones along a curb are 30 cm wide and all slivers, and the asphalt or
// the land under them does as well from here
const KERB = new THREE.Color(COLOURS.kerbstone).toArray().map(c => Math.round(c * 65535));
// The asphalt lies at ROAD_LEVEL and its paint up to this far over it
const ROAD = Math.fround(ROAD_LEVEL), PAINT = ROAD_LEVEL + .05;
// Of a moored boat, only the faces this big (twice their area, m²) that reach this far over the water
const BOAT_FACE = .5, BOAT_ABOVE = WATER_LEVEL + .2;
// A road's asphalt and a quay's wall are quads end to end, one every couple
// of meters: they go in as one for as far as they stay this near a straight
// line (m), and asphalt slivers thinner than this are left out. Every join on
// the way is checked, so MOST coordinates of them at a time.
const STRAIGHT = .15, MOST = 3 * 64;
// A window pane is drawn up to this far in front of its wall (m)
const PANE_OUT = .45;
// Tiles revealed a frame at most. A tile's buffers go to the graphics card
// the first time the renderer comes to it, so a tile just revealed is left
// unculled for one render (see cull): one tile's megabyte a frame, and not
// every tile ahead at once when the lens first turns to them.
const REVEAL = 1;
// A tile just revealed comes up out of the ground over this long (ms): at
// once, its 480 m of houses and trees were a jolt on the horizon
const RISE = 700;
// Up to this many corners out of view between two cells in view are drawn
// with them: that costs less than another draw
const BRIDGE = 9000;
// Work between yields while building, about half a millisecond on a desktop:
// triangles of the ground or a building's bodies read, or panes found
const GROUND_STEP = 4000, BODY_STEP = 1200, PANE_STEP = 400, WELD_STEP = 8000;
// A corner is looked for among the last few thousand kept (see finish)
const RECENT = 1 << 13;
// Wall coordinates are kept in 256ths of a window cell
const CELL_UNITS = 256, MOST_CELLS = 32767 / CELL_UNITS;

// Linear to sRGB bytes, by table: colors are kept 8 bits a channel in sRGB,
// so dark ones don't band, and decoded in the vertex shader
const ENCODE = new Uint8Array(16385);
for (let i = 0; i <= 16384; i++) {
  const c = i / 16384;
  ENCODE[i] = Math.round((c <= .0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - .055) * 255);
}
const srgb = c => ENCODE[c >= 1 ? 16384 : c > 0 ? Math.round(c * 16384) : 0];

// A crown's model, once: from how low to how high it reaches and how wide, and its mean color
// (its offshoots are paler than the main lobe)
const crowns = cityTrees.map(({ leaves }) => {
  const p = leaves.attributes.position, c = leaves.attributes.color, index = leaves.index;
  let top = -Infinity, bottom = Infinity, radius = 0, weight = 0, r = 0, g = 0, b = 0, middle = 0;
  for (let i = 0; i < p.count; i++) { top = Math.max(top, p.getY(i)); bottom = Math.min(bottom, p.getY(i)); radius = Math.max(radius, Math.hypot(p.getX(i), p.getZ(i))); middle += p.getY(i); }
  const corner = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3();
  const count = index ? index.count : p.count;
  for (let i = 0; i < count; i += 3) {
    const a = index ? index.getX(i) : i, k = index ? index.getX(i + 1) : i + 1, l = index ? index.getX(i + 2) : i + 2;
    corner.fromBufferAttribute(p, a); u.fromBufferAttribute(p, k).sub(corner); w.fromBufferAttribute(p, l).sub(corner);
    const area = u.cross(w).length();
    weight += area;
    if (c) { r += c.getX(a) * area; g += c.getY(a) * area; b += c.getZ(a) * area; } else { r += area; g += area; b += area; }
  }
  return { top, bottom, radius, middle: middle / p.count, first: c ? [c.getX(0), c.getY(0), c.getZ(0)] : [1, 1, 1], colour: [r / weight, g / weight, b / weight] };
});

// One material for every tile: the solid meshes' look (flat shaded, lit),
// with each corner's own color, the asphalt tinted by the road material's
// color (which rain darkens), and the walls' windows painted on as a grid of
// panes. A pane's coverage is box filtered over the pixel, so far off the grid
// fades to the wall's exact mix of wall and glass and never shimmers.
function farMaterial(road) {
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .9, flatShading: true });
  // (its asphalt and its panes are marked for what the weather and the sky do to them: see surface/shading.js)
  material.userData.surface = { snow: [.1, .6, .88], wet: .3, mirror: [.14, .6] };
  const uniforms = { farRoad: { value: road.color }, farRoadRoughness: { get value() { return road.roughness; } } };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 farColour;
attribute vec4 farGlass;
attribute vec2 farWall;
varying vec3 vFarColour;
varying vec3 vFarGlass;
varying vec4 vFarPane;
vec3 farLinear( vec3 c ) { return mix( c / 12.92, pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), step( 0.04045, c ) ); }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
	vFarColour = farLinear( farColour.rgb );
	vFarGlass = farLinear( farGlass.rgb );
	// (the grid's place in cells, the panes' width and height in a cell; no
	// panes and a full mark is asphalt)
	vFarPane = vec4( farWall / ${CELL_UNITS.toFixed(1)}, farGlass.a, farGlass.a > 0.0 ? farColour.a : - farColour.a );`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 farRoad;
uniform float farRoadRoughness;
varying vec3 vFarColour;
varying vec3 vFarGlass;
varying vec4 vFarPane;
// How much of [x - d / 2, x + d / 2] panes cover, each the given width of a
// cell in its middle: the difference of the running total at each end
float farTotal( float x, float width ) { return floor( x ) * width + clamp( fract( x ) - 0.5 + 0.5 * width, 0.0, width ); }
float farCover( float x, float d, float width ) {
	d = max( d, 1e-3 );
	return ( farTotal( x + 0.5 * d, width ) - farTotal( x - 0.5 * d, width ) ) / d;
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
	float farRoadMark = step( 0.5, - vFarPane.w );
	diffuseColor.rgb *= vFarColour * mix( vec3( 1.0 ), farRoad, farRoadMark );
	// (derivatives outside any branch; a face with no panes has a width of none)
	vec2 farStep = fwidth( vFarPane.xy );
	float farPanes = clamp( farCover( vFarPane.x, farStep.x, vFarPane.z ) * farCover( vFarPane.y, farStep.y, max( vFarPane.w, 0.0 ) ), 0.0, 1.0 );
	diffuseColor.rgb = mix( diffuseColor.rgb, vFarGlass, farPanes );
#ifdef USE_FOG
	surfaceRoad = farRoadMark; surfacePanes = farPanes;
#endif`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
	roughnessFactor = mix( mix( roughnessFactor, farRoadRoughness, farRoadMark ), 0.2, farPanes );`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
	metalnessFactor = mix( metalnessFactor, 0.25, farPanes );`);
  };
  material.customProgramCacheKey = () => 'city-far-v2';
  return material;
}

// A tile's triangles as they are made, one color a triangle: positions; then
// for each corner its color (sRGB, and the panes' height or the asphalt's
// mark), its panes' glass (sRGB, and their width) and its place on the
// wall's grid of windows (in cells). Grown as needed, and reused tile to tile.
class Writer {
  constructor() { this.size = 0; this.room = 0; this.grow(1 << 15); }
  grow(least) {
    const room = Math.max(least, this.room * 2), keep = this.size;
    const position = new Float32Array(room * 9), colour = new Uint8Array(room * 12), glass = new Uint8Array(room * 12), wall = new Int16Array(room * 6);
    if (keep) {
      position.set(this.position.subarray(0, keep * 9)); colour.set(this.colour.subarray(0, keep * 12));
      glass.set(this.glass.subarray(0, keep * 12)); wall.set(this.wall.subarray(0, keep * 6));
    }
    Object.assign(this, { position, colour, glass, wall, room });
  }
  // A triangle in the color held in r, g, b, a (sRGB bytes)
  tri(ax, ay, az, bx, by, bz, cx, cy, cz) {
    if (this.size === this.room) this.grow(this.size + 1);
    const t = this.size++, p = this.position, o = t * 9;
    p[o] = ax; p[o + 1] = ay; p[o + 2] = az; p[o + 3] = bx; p[o + 4] = by; p[o + 5] = bz; p[o + 6] = cx; p[o + 7] = cy; p[o + 8] = cz;
    const c = this.colour, k = t * 12, r = this.r, g = this.g, b = this.b, a = this.a;
    c[k] = c[k + 4] = c[k + 8] = r; c[k + 1] = c[k + 5] = c[k + 9] = g; c[k + 2] = c[k + 6] = c[k + 10] = b; c[k + 3] = c[k + 7] = c[k + 11] = a;
    const q = this.glass, w = this.wall;
    for (let i = k; i < k + 12; i++) q[i] = 0;
    for (let i = t * 6; i < t * 6 + 6; i++) w[i] = 0;
    return t;
  }
  // The color of the next triangles (linear)
  paint(r, g, b, mark = 0) {
    if (r === this.lr && g === this.lg && b === this.lb) { this.a = mark; return; }
    this.lr = r; this.lg = g; this.lb = b;
    this.r = srgb(r); this.g = srgb(g); this.b = srgb(b); this.a = mark;
  }
  // All glass: a landmark's glazed vault or dome
  glazed(t) {
    const c = this.colour, q = this.glass, k = t * 12;
    for (let i = k; i < k + 12; i += 4) { q[i] = c[i]; q[i + 1] = c[i + 1]; q[i + 2] = c[i + 2]; q[i + 3] = 255; c[i + 3] = 255; }
  }
}

// The quads a layer of the streets is laid in, two triangles each, on their
// way into a tile: `add` takes the triangles in turn, and `end` what is left
const same = (p, a, q, b) => p[a] === q[b] && p[a + 1] === q[b + 1] && p[a + 2] === q[b + 2];
// Whether points (three numbers each) all lie within STRAIGHT of the line from a to b
function straight(points, p, a, q, b) {
  const x = q[b] - p[a], y = q[b + 1] - p[a + 1], z = q[b + 2] - p[a + 2], length2 = x * x + y * y + z * z || 1;
  for (let i = 0; i < points.length; i += 3) {
    const u = points[i] - p[a], v = points[i + 1] - p[a + 1], w = points[i + 2] - p[a + 2], t = Math.max(0, Math.min(1, (u * x + v * y + w * z) / length2));
    if ((u - x * t) ** 2 + (v - y * t) ** 2 + (w - z * t) ** 2 > STRAIGHT * STRAIGHT) return false;
  }
  return true;
}
class Strip {
  constructor(out) {
    this.out = out; this.half = new Float64Array(9); this.quad = new Float64Array(12); this.run = new Float64Array(12);
    this.halved = this.running = false; this.left = []; this.right = []; this.r = this.g = this.b = this.mark = NaN;
  }
  add(p, r, g, b, mark) {
    const { half: h, quad: q } = this;
    if (r !== this.r || g !== this.g || b !== this.b || mark !== this.mark) { this.end(); this.r = r; this.g = g; this.b = b; this.mark = mark; }
    if (this.halved) {
      // (the two halves of a quad share their first corner and the one across
      // from it; its corners in order, a and b its near side, c and d its far)
      if (same(h, 0, p, 0) && (same(h, 6, p, 3) || same(h, 3, p, 6))) {
        const [first, second] = same(h, 6, p, 3) ? [h, p] : [p, h];
        for (let k = 0; k < 9; k++) q[k] = first[k];
        for (let k = 0; k < 3; k++) q[9 + k] = second[6 + k];
        this.halved = false; this.join();
        return;
      }
      this.end();
    }
    h.set(p); this.halved = true;
  }
  // A quad that begins where the run ends carries it on, if it stays straight
  join() {
    const { run, quad: q, left, right } = this;
    if (this.running && left.length < MOST && same(run, 9, q, 0) && same(run, 6, q, 3)) {
      left.push(run[9], run[10], run[11]); right.push(run[6], run[7], run[8]);
      if (straight(left, run, 0, q, 9) && straight(right, run, 3, q, 6)) { for (let k = 6; k < 12; k++) run[k] = q[k]; return; }
    }
    this.end();
    run.set(q); this.running = true;
  }
  end() {
    const { out, run: q, half: h } = this;
    if (this.running || this.halved) out.paint(this.r, this.g, this.b, this.mark);
    if (this.running) { out.tri(q[0], q[1], q[2], q[3], q[4], q[5], q[6], q[7], q[8]); out.tri(q[0], q[1], q[2], q[6], q[7], q[8], q[9], q[10], q[11]); }
    if (this.halved) out.tri(h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], h[8]);
    this.running = this.halved = false; this.left.length = this.right.length = 0;
  }
}

// A far tree's trunk: its feet round it, how far out for its height, and its bark
const FEET = [0, 1, .866, -.5, -.866, -.5], TRUNK = .055, BARK = new THREE.Color('#625548');
const element = new THREE.Matrix4(), instance = new THREE.Matrix4(), tint = new THREE.Color();
// The corners of a triangle, and its normal, area and how thin it is
const corner = new Float64Array(9);
let normalX = 0, normalY = 0, normalZ = 0, twiceArea = 0;
function measure() {
  const p = corner, ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2], wx = p[6] - p[0], wy = p[7] - p[1], wz = p[8] - p[2];
  const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
  twiceArea = Math.sqrt(nx * nx + ny * ny + nz * nz);
  if (!(twiceArea > 1e-9)) { twiceArea = 0; normalX = normalY = normalZ = 0; return; }
  normalX = nx / twiceArea; normalY = ny / twiceArea; normalZ = nz / twiceArea;
}
// Its longest side, which its least altitude stands on
function longest() {
  const p = corner, ab = (p[3] - p[0]) ** 2 + (p[4] - p[1]) ** 2 + (p[5] - p[2]) ** 2, ac = (p[6] - p[0]) ** 2 + (p[7] - p[1]) ** 2 + (p[8] - p[2]) ** 2,
    bc = (p[6] - p[3]) ** 2 + (p[7] - p[4]) ** 2 + (p[8] - p[5]) ** 2;
  return Math.sqrt(Math.max(ab, ac, bc));
}
// Whether the triangle measured is kept by the thin rule
function stout(ground = false) {
  if (!twiceArea || normalY < DOWN) return false;
  const p = corner, long = longest();
  if (twiceArea >= THIN * long) return true;
  if (normalY > STEEP && normalY < LEVEL && twiceArea >= 2 * SLOPE && twiceArea >= HAIR * long) return true;
  if (ground && normalY > LEVEL) return twiceArea >= 2 * SPREAD;
  if (!ground && Math.abs(normalY) < UPRIGHT && twiceArea >= 2 * BROAD && twiceArea > BAND[0] * long && twiceArea < BAND[1] * long) return true;
  return Math.abs(normalY) < UPRIGHT && Math.max(p[1], p[4], p[7]) - Math.min(p[1], p[4], p[7]) >= TALL;
}

// Whether a box is too small to keep, by its matrix's columns
const slight = e => {
  const a = Math.hypot(e[0], e[1], e[2]), b = Math.hypot(e[4], e[5], e[6]), c = Math.hypot(e[8], e[9], e[10]), least = Math.min(a, b, c);
  return least < BOX && a + b + c - least - Math.max(a, b, c) < SLAB;
};

export class FarCity {
  constructor(world, scene) {
    this.world = world; this.scene = scene;
    this.group = new THREE.Group(); this.group.name = 'citydriver-far-city'; this.group.matrixAutoUpdate = false;
    scene.add(this.group);
    this.material = farMaterial(world.materials.road);
    // (`rising`: the tiles still coming up. While there are any, or lights easing in, the picture is not finished)
    this.writer = null; this.job = null; this.ready = []; this.rising = []; this.statics = null;
    this.cell = null; this.near = -1; this.stale = true; this.revision = 0;
    // Every tile with a cell of the city in it, its cells in rows
    this.tiles = new Map();
    for (let iz = CITY.iz1; iz >= CITY.iz0; iz--) for (let ix = CITY.ix0; ix <= CITY.ix1; ix++) {
      const [tx, tz] = farTile(ix, iz), key = tileKey(tx, tz);
      if (!this.tiles.has(key)) this.tiles.set(key, { key, tx, tz, cells: [], chunks: new Map(), built: false, shown: false, mesh: null, parts: [], runs: [] });
      this.tiles.get(key).cells.push({ ix, iz, key: `${ix},${iz}` });
    }
    // (how long the building took, for the kits: all of it and the longest step)
    this.timing = { total: 0, longest: 0, steps: 0 };
  }
  // A skyline chunk has just been built: the far city is made from these
  add(chunk) {
    const tile = this.tiles.get(tileKey(...farTile(chunk.ix, chunk.iz)));
    tile?.chunks.set(chunk.index, chunk);
    // (built again near the ring: its cell is its own to draw from here)
    if (tile?.built) this.stale = true;
  }
  // The world lets go of a skyline chunk its tile no longer needs (see streamSkyline)
  remove(chunk) { this.tiles.get(tileKey(...farTile(chunk.ix, chunk.iz)))?.chunks.delete(chunk.index); }
  // Whether a cell's tile is built: its skyline chunk is no longer needed to make it
  has(ix, iz) { return Boolean(this.tiles.get(tileKey(...farTile(ix, iz)))?.built); }

  // Every tile built and in the scene
  get finished() { for (const tile of this.tiles.values()) if (!tile.shown) return false; return true; }

  // The cell the player is in, and how many cells out from it (a square) are
  // drawn as detailed or skyline chunks; `deadline` is when this frame's
  // building budget ends (performance.now()). Nothing is built without one.
  update(cell, near, deadline) {
    if (cell.key !== this.cell?.key || near !== this.near) { this.cell = cell; this.near = near; this.stale = true; }
    if (Number.isFinite(deadline)) this.build(deadline);
    // (and none in a frame a chunk is drawn for the first time: see CitydriverWorld.skylineShown)
    for (let shown = 0; shown < REVEAL && this.ready.length && !(this.world.reveals <= 0); shown++) {
      this.world.reveals--; this.reveal(this.ready.shift());
    }
    if (this.stale) this.refresh();
  }
  // Every tile built and shown at once (tests and kits), and the skyline
  // chunks they are made from, which the frames build otherwise
  buildAll() {
    if (this.world.centerCell) this.world.buildDistant();
    while (this.build(Infinity)) ;
    while (this.ready.length) this.reveal(this.ready.shift());
    for (const tile of this.rising) tile.since = -Infinity;
    this.world.lights?.settle();
    if (this.cell) this.refresh();
  }
  // Builds in steps until the deadline; false once there is nothing left to build
  build(deadline) {
    while (performance.now() < deadline) {
      if (!this.job) {
        const tile = this.next();
        // (the scratch buffers go once every tile is built, not while the
        // skyline chunks the rest are made from are still to come)
        if (!tile) { if ([...this.tiles.values()].every(made => made.built)) this.writer = null; return false; }
        this.job = { tile, steps: this.tileSteps(tile) };
      }
      const begun = performance.now(), done = this.job.steps.next().done, took = performance.now() - begun;
      this.timing.total += took; this.timing.longest = Math.max(this.timing.longest, took); this.timing.steps++;
      // (`revision`: the world lets go of the skyline chunks a newly built tile no longer needs)
      if (done) { this.job.tile.built = true; this.revision++; this.ready.push(this.job.tile); this.job = null; }
    }
    return true;
  }
  // The nearest tile not built yet whose cells all have their skyline chunks
  next() {
    let best = null, gap = Infinity;
    const at = this.cell ?? { ix: 0, iz: 0 };
    for (const tile of this.tiles.values()) {
      if (tile.built || tile.chunks.size < tile.cells.length) continue;
      const d = Math.hypot(tile.tx * SPAN + 1 - at.ix, -tile.tz * SPAN - 2 - at.iz);
      if (d < gap) { best = tile; gap = d; }
    }
    return best;
  }
  reveal(tile) {
    const mesh = tile.mesh = new THREE.Mesh(tile.geometry, [this.material]);
    // (after the streets' own ground, which a far cell's lot slabs lie on where the ring cuts a tile: see drawOrder)
    mesh.name = 'citydriver-far'; mesh.castShadow = mesh.receiveShadow = false; mesh.renderOrder = .5;
    mesh.userData.ambientOcclusion = false; mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    mesh.visible = false; mesh.frustumCulled = false;
    this.group.add(mesh); mesh.updateMatrixWorld();
    tile.shown = true; tile.fresh = 1; this.stale = true;
    tile.since = performance.now(); this.rising.push(tile);
    for (const cell of tile.cells) this.world.lights?.show(cell.key);
  }
  // Each tile just revealed a little further up (by its own matrix, which is
  // all an object of a shared material has to itself)
  lift() {
    const now = performance.now();
    let left = 0;
    for (const tile of this.rising) {
      const { mesh } = tile, t = Math.min(1, (now - tile.since) / RISE), up = Math.max(.001, 1 - (1 - t) ** 3);
      mesh.scale.y = up; mesh.position.y = PAVEMENT_LEVEL * (1 - up); mesh.updateMatrix(); mesh.matrixWorld.copy(mesh.matrix);
      if (t < 1) this.rising[left++] = tile;
    }
    this.rising.length = left;
  }
  // Which cells each tile draws, and so which skyline chunks and static tiles show
  refresh() {
    if (!this.cell) return;
    this.stale = false;
    this.statics ??= this.staticTiles();
    const { ix, iz } = this.cell, near = this.near;
    for (const tile of this.tiles.values()) {
      for (const cell of tile.cells) {
        const chunk = tile.chunks.get(cell.key);
        // (one not drawn yet is shown in its turn: see CitydriverWorld.revealSkyline)
        if (chunk) this.world.showDistant(chunk, this.world.skylineShown(chunk, false));
      }
      const past = tile.cells.map(cell => Math.max(Math.abs(cell.ix - ix), Math.abs(cell.iz - iz)) > near);
      // (and a cell in the ring whose skyline chunk is not built again or not shown yet: see streamSkyline)
      const far = tile.cells.map((cell, i) => past[i] || !(this.world.chunks.has(cell.key) || this.world.distant.get(cell.key)?.group.parent));
      const ground = tile.shown && past.every(Boolean);
      for (const mesh of this.statics.get(tile.key) ?? []) { mesh.visible = !ground; mesh.userData.far = ground; }
      if (!tile.shown) continue;
      tile.parts.forEach((part, i) => { part.shown = part.count > 0 && (i ? far[i - 1] : ground); });
      tile.mesh.visible = this.draw(tile);
    }
  }
  // One draw for each run of what a tile shows, in the order it lies, less
  // the cells out of the lens's `view` (a frustum), if given
  draw(tile, view = null) {
    const { groups } = tile.geometry;
    let size = 0, last = null;
    for (const { start, count, shown, box } of tile.parts) {
      if (!shown) { if (count) last = null; continue; }
      if (view && !view.intersectsBox(box)) continue;
      if (last && start - last.start - last.count <= BRIDGE) { last.count = start + count - last.start; continue; }
      // (each tile's own, used again frame after frame)
      last = groups[size] = tile.runs[size] ??= { start: 0, count: 0, materialIndex: 0 };
      last.start = start; last.count = count; size++;
    }
    groups.length = size;
    return size > 0;
  }
  // The static ground, roads and walls by tile
  staticTiles() {
    const statics = new Map();
    for (const mesh of this.world.staticGroup.children) {
      const tile = mesh.geometry.userData.tile;
      if (!tile || !['citydriver-ground', 'citydriver-roads', 'citydriver-walls'].includes(mesh.name)) continue;
      const key = tileKey(tile[0], tile[1]);
      if (!statics.has(key)) statics.set(key, []);
      statics.get(key).push(mesh);
    }
    return statics;
  }
  // Before each render: the lens's frustum and the haze (see CitydriverWorld.cull)
  cull(view, fog) {
    if (this.rising.length) this.lift();
    for (const tile of this.tiles.values()) {
      if (!tile.mesh) continue;
      // (just revealed: in the scene unculled for this render, whatever it draws, and culled as the rest from the next)
      if (tile.fresh === 1) { tile.fresh = 2; tile.mesh.visible = true; continue; }
      if (tile.fresh) { tile.fresh = 0; tile.mesh.frustumCulled = true; }
      const { boundingSphere, boundingBox } = tile.geometry;
      tile.mesh.visible = (!fog?.isPlayerFog || fog.intersectsSphere(boundingSphere)) && (!view || view.intersectsBox(boundingBox)) && this.draw(tile, view);
    }
  }
  warmupObjects() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    geometry.setAttribute('farColour', new THREE.BufferAttribute(new Uint8Array(12).fill(255), 4, true));
    geometry.setAttribute('farGlass', new THREE.BufferAttribute(new Uint8Array(12), 4, true));
    geometry.setAttribute('farWall', new THREE.BufferAttribute(new Int16Array(6), 2));
    geometry.addGroup(0, 3, 0);
    const mesh = new THREE.Mesh(geometry, [this.material]);
    mesh.userData.ambientOcclusion = false;
    return [mesh];
  }
  dispose() {
    this.job?.steps.return(); this.job = null; this.ready = []; this.rising = [];
    for (const tile of this.tiles.values()) { tile.geometry?.dispose(); tile.geometry = tile.mesh = null; tile.shown = false; }
    for (const meshes of this.statics?.values() ?? []) for (const mesh of meshes) { mesh.visible = true; mesh.userData.far = false; }
    this.group.removeFromParent(); this.material.dispose(); this.writer = null;
  }

  // A tile's geometry, in steps: its ground, then each cell in turn
  *tileSteps(tile) {
    const out = this.writer ??= new Writer();
    out.size = 0; out.lr = NaN;
    this.statics ??= this.staticTiles();
    const statics = this.statics.get(tile.key) ?? [];
    // Bottom to top: the land, the asphalt, then the pavements and whatever
    // else stands over it, and the walls. The asphalt runs on under the
    // curbs and the medians, 12 cm down: far off that is less than a step of
    // depth, the later draw wins the tie, and drawn after them it flickered
    // through along every curb.
    for (const [name, layer] of [['citydriver-ground', 'land'], ['citydriver-roads', 'roads'], ['citydriver-ground', 'ground'], ['citydriver-walls', 'walls']]) {
      const mesh = statics.find(each => each.name === name);
      if (mesh) yield* this.groundSteps(out, mesh.geometry, layer);
    }
    tile.ground = out.size; tile.ranges = [];
    for (const cell of tile.cells) {
      const start = out.size, range = { start, count: 0, bodies: null };
      yield* this.cellSteps(out, tile.chunks.get(cell.key), range);
      range.count = out.size - start;
      tile.ranges.push(range);
    }
    yield* this.finish(out, tile);
  }
  // A layer of the static surfaces less what is thin, and the paint and
  // fittings on the asphalt: the ground's flat faces under the asphalt
  // (`land`), the asphalt (`roads`), the rest of the ground, or the walls
  *groundSteps(out, geometry, layer) {
    const p = geometry.attributes.position.array, c = geometry.attributes.color.array, ids = geometry.index.array, roads = layer === 'roads', land = layer === 'land', ground = layer === 'ground', truss = layer === 'walls';
    const strip = roads || layer === 'walls' ? new Strip(out) : null;
    for (let t = 0; t < ids.length; t += 3) {
      if (t && t % (GROUND_STEP * 3) === 0) yield;
      for (let j = 0; j < 3; j++) { const v = ids[t + j] * 3; corner[j * 3] = p[v]; corner[j * 3 + 1] = p[v + 1]; corner[j * 3 + 2] = p[v + 2]; }
      measure();
      const flat = corner[1] === corner[4] && corner[4] === corner[7];
      if (roads) { if (!flat || corner[1] !== ROAD || twiceArea <= STRAIGHT * longest()) continue; }
      else if ((land || ground) && (flat && corner[1] < ROAD) !== land) continue;
      // (a bridge's truss is thin timbers and nothing else)
      else if (!(stout(true) || (truss && twiceArea && normalY >= DOWN && Math.min(corner[1], corner[4], corner[7]) > PARAPET_TOP)) || (ground && flat && corner[1] < PAINT)) continue;
      const v = ids[t] * 3, r = c[v] / 65535, g = c[v + 1] / 65535, b = c[v + 2] / 65535;
      if (ground && c[v] === KERB[0] && c[v + 1] === KERB[1] && c[v + 2] === KERB[2]) continue;
      if (strip) strip.add(corner, r, g, b, roads ? 255 : 0);
      else { out.paint(r, g, b); out.tri(corner[0], corner[1], corner[2], corner[3], corner[4], corner[5], corner[6], corner[7], corner[8]); }
    }
    strip?.end();
  }
  // A cell from its skyline chunk: the lots' paving, the buildings with their
  // windows painted on, the bigger boxes and the landmarks' own shapes, then the trees
  *cellSteps(out, chunk, range) {
    if (!chunk) return;
    const x0 = chunk.east, z0 = -chunk.start, bodies = chunk.group.children.find(mesh => mesh.userData.bodies);
    const trees = [], panes = new Panes(), slabs = [], solids = [];
    // (the trees first: their trunks are left out)
    for (const batch of blockBatches(chunk.group)) {
      const { kind, mesh, count, matrices, at } = batch;
      if (kind.window) yield* panes.add(mesh, kind.window === 'lit' ? 0 : mesh.userData.rooms ?? Infinity, x0, z0);
      else if (kind.crown >= 0) for (let i = 0; i < count; i++) trees.push(matrices ? this.mergedTree(mesh, matrices, i, at, kind.crown, x0, z0) : this.instancedTree(mesh, i, kind.crown, x0, z0));
      else (kind.slab ? slabs : solids).push(batch);
    }
    const trunks = new Set(trees.map(tree => `${Math.round(tree.x * 20)},${Math.round(tree.z * 20)}`));
    for (const piece of solids) if (piece.kind.structure && piece.kind.boxes) yield* panes.trim(piece, x0, z0, trunks);
    yield;
    for (const piece of slabs) yield* this.pieceSteps(out, piece, x0, z0, trunks);
    range.bodies = { start: out.size, count: 0 };
    if (bodies) yield* this.bodySteps(out, bodies.geometry, panes, x0, z0);
    range.bodies.count = out.size - range.bodies.start;
    for (const piece of solids) yield* this.pieceSteps(out, piece, x0, z0, trunks);
    for (const tree of trees) this.tree(out, tree);
    yield;
  }
  instancedTree(mesh, i, crown, x0, z0) {
    mesh.getMatrixAt(i, instance);
    if (mesh.instanceColor) mesh.getColorAt(i, tint); else tint.copy(mesh.material.color);
    return this.treeFrom(instance.elements, tint.r, tint.g, tint.b, crown, x0, z0);
  }
  mergedTree(mesh, matrices, i, at, crown, x0, z0) {
    // (its color baked into its first corner, the main lobe's: see bake in chunk-batches.js)
    const c = mesh.geometry.attributes.color, first = at.vertex + i * at.each, model = crowns[crown].first;
    const scale = c.normalized ? 1 / 65535 : 1, read = k => c.array[first * 3 + k] * scale / (model[k] || 1);
    return this.treeFrom(element.fromArray(matrices, i * 16).elements, read(0), read(1), read(2), crown, x0, z0);
  }
  treeFrom(e, r, g, b, crown, x0, z0) {
    const model = crowns[crown];
    return { x: e[12] + x0, y: e[13], z: e[14] + z0, ex: e[0], ez: e[2], fx: e[8], fz: e[10], height: Math.hypot(e[4], e[5], e[6]),
      r: r * model.colour[0], g: g * model.colour[1], b: b * model.colour[2], model };
  }
  // A tree as one small blob in its crown's color, eight faces widest at the
  // height of the crown's middle, on three sides of a trunk
  tree(out, { x, y, z, ex, ez, fx, fz, height, r, g, b, model }) {
    const spread = model.radius, top = y + model.top * height, middle = y + model.middle * height, low = y + model.bottom * height, foot = height * TRUNK;
    const ax = x + ex * spread, az = z + ez * spread, bx = x + fx * spread, bz = z + fz * spread, cx = x - ex * spread, cz = z - ez * spread, dx = x - fx * spread, dz = z - fz * spread;
    out.paint(BARK.r, BARK.g, BARK.b);
    for (let k = 0; k < 6; k += 2) { const j = (k + 2) % 6; out.tri(x + FEET[k] * foot, y, z + FEET[k + 1] * foot, x + FEET[j] * foot, y, z + FEET[j + 1] * foot, x, (low + middle) / 2, z); }
    out.paint(r, g, b);
    const ring = [ax, az, bx, bz, cx, cz, dx, dz];
    for (let k = 0; k < 8; k += 2) {
      const j = (k + 2) % 8;
      out.tri(ring[j], middle, ring[j + 1], ring[k], middle, ring[k + 1], x, top, z);
      out.tri(ring[k], middle, ring[k + 1], ring[j], middle, ring[j + 1], x, low, z);
    }
  }
  // A building's bodies less their trim: what the thin rule keeps, in their
  // own order (a roof after the band under it), each run of upright faces in one plane a wall
  // whose windows are painted on
  *bodySteps(out, geometry, panes, x0, z0) {
    const p = geometry.attributes.position.array, c = geometry.attributes.color.array, ids = geometry.index.array;
    const { trimFrom = ids.length, whole = [] } = geometry.userData, kept = t => twiceArea > 0 && normalY >= DOWN && whole.some(([from, to]) => t >= from && t < to);
    let wall = null;
    for (let t = 0; t < trimFrom; t += 3) {
      if (t && t % (BODY_STEP * 3) === 0) yield;
      for (let j = 0; j < 3; j++) { const v = ids[t + j] * 3; corner[j * 3] = p[v] + x0; corner[j * 3 + 1] = p[v + 1]; corner[j * 3 + 2] = p[v + 2] + z0; }
      measure();
      if (!stout() && !kept(t)) continue;
      const v = ids[t] * 3;
      out.paint(c[v] / 65535, c[v + 1] / 65535, c[v + 2] / 65535);
      const written = out.tri(corner[0], corner[1], corner[2], corner[3], corner[4], corner[5], corner[6], corner[7], corner[8]);
      if (Math.abs(normalY) >= UPRIGHT) { if (wall) { panes.paint(out, wall); wall = null; } continue; }
      const across = Math.hypot(normalX, normalZ), nx = normalX / across, nz = normalZ / across, d = nx * corner[0] + nz * corner[2];
      if (wall && nx * wall.nx + nz * wall.nz > .9999 && Math.abs(d - wall.d) < .01) { wall.to = written + 1; continue; }
      if (wall) panes.paint(out, wall);
      wall = { from: written, to: written + 1, nx, nz, d };
    }
    if (wall) panes.paint(out, wall);
  }
  // Another batch of the chunk: its boxes if big enough, or a landmark's
  // shape whole (but what faces down), glass drawn as glass
  *pieceSteps(out, { kind, mesh, count, matrices, at }, x0, z0, trunks) {
    const geometry = mesh.geometry, position = geometry.attributes.position, colours = geometry.attributes.color, index = geometry.index;
    const glass = mesh.material === this.world.materials.glass || (Array.isArray(mesh.material) && mesh.material[0] === this.world.materials.glass);
    const { boxes, boat } = kind, base = mesh.material.color ?? tint.setRGB(1, 1, 1), br = base.r, bg = base.g, bb = base.b;
    const colourScale = colours?.normalized ? 1 / 65535 : 1;
    const least = boat ? BOAT_FACE : 0, above = boat ? BOAT_ABOVE : -Infinity;
    // A merged batch: its own stretch of the baked mesh, item by item
    if (matrices) {
      for (let i = 0; i < count; i++) {
        const e = element.fromArray(matrices, i * 16).elements;
        if (boxes && (slight(e) || trunks.has(`${Math.round((e[12] + x0) * 20)},${Math.round((e[14] + z0) * 20)}`))) continue;
        this.triangles(out, position.array, index?.array, at.index + i * at.eachIndex, at.eachIndex, null, x0, z0, colours?.array, colourScale, br, bg, bb, glass, least, above);
      }
      return;
    }
    const e = instance.elements, p = position.array, ids = index?.array, corners = index ? index.count : position.count;
    for (let i = 0; i < count; i++) {
      if (i && i % 500 === 0) yield;
      mesh.getMatrixAt(i, instance);
      if (boxes && (slight(e) || trunks.has(`${Math.round((e[12] + x0) * 20)},${Math.round((e[14] + z0) * 20)}`))) continue;
      let r = br, g = bg, b = bb;
      if (mesh.instanceColor) { mesh.getColorAt(i, tint); r *= tint.r; g *= tint.g; b *= tint.b; }
      this.triangles(out, p, ids, 0, corners, e, x0, z0, colours?.array, colourScale, r, g, b, glass, least, above);
    }
    yield;
  }
  // Triangles of a model's corners `from` on (through its index, if any),
  // turned by `e` if given, tinted, all but what faces down. (A merged
  // batch's corners are baked and tinted already.) `least` and `above` leave
  // out small faces and what lies lower.
  triangles(out, p, ids, from, corners, e, x0, z0, colours, scale, r, g, b, glass, least = 0, above = -Infinity) {
    for (let k = from; k < from + corners; k += 3) {
      for (let j = 0; j < 3; j++) {
        const v = (ids ? ids[k + j] : k + j) * 3, x = p[v], y = p[v + 1], z = p[v + 2];
        if (e) { corner[j * 3] = e[0] * x + e[4] * y + e[8] * z + e[12] + x0; corner[j * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; corner[j * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14] + z0; }
        else { corner[j * 3] = x + x0; corner[j * 3 + 1] = y; corner[j * 3 + 2] = z + z0; }
      }
      measure();
      if (!twiceArea || normalY < DOWN || twiceArea < least || Math.max(corner[1], corner[4], corner[7]) < above) continue;
      const v = (ids ? ids[k] : k) * 3;
      if (colours) out.paint(colours[v] * scale * r, colours[v + 1] * scale * g, colours[v + 2] * scale * b);
      else out.paint(r, g, b);
      const t = out.tri(corner[0], corner[1], corner[2], corner[3], corner[4], corner[5], corner[6], corner[7], corner[8]);
      if (glass) out.glazed(t);
    }
  }
  // The tile's buffers at their own size, a corner that triangles share kept
  // once (see weld in compact-geometry.js), and the sphere round them
  *finish(out, tile) {
    const n = out.size, corners = n * 3, geometry = new THREE.BufferGeometry(), index = new Uint32Array(corners), recent = new Int32Array(RECENT).fill(-1);
    const p = new Uint32Array(out.position.buffer), c = new Uint32Array(out.colour.buffer), g = new Uint32Array(out.glass.buffer), w = new Uint32Array(out.wall.buffer);
    let size = 0;
    for (let i = 0; i < corners; i++) {
      if (i && i % WELD_STEP === 0) yield;
      const o = i * 3;
      let hash = Math.imul(p[o], 0xc2b2ae3d) ^ Math.imul(p[o + 1], 0x27d4eb2f) ^ Math.imul(p[o + 2], 0x165667b1) ^ Math.imul(c[i], 0x9e3779b1) ^ Math.imul(w[i], 0x85ebca77);
      hash = (hash ^ hash >>> 13) & RECENT - 1;
      let at = recent[hash];
      if (at < 0 || p[at * 3] !== p[o] || p[at * 3 + 1] !== p[o + 1] || p[at * 3 + 2] !== p[o + 2] || c[at] !== c[i] || g[at] !== g[i] || w[at] !== w[i]) {
        // (kept in the writer's own columns, never ahead of the corner being read)
        at = recent[hash] = size++;
        p[at * 3] = p[o]; p[at * 3 + 1] = p[o + 1]; p[at * 3 + 2] = p[o + 2]; c[at] = c[i]; g[at] = g[i]; w[at] = w[i];
      }
      index[i] = at;
    }
    yield;
    geometry.setAttribute('position', new THREE.BufferAttribute(out.position.slice(0, size * 3), 3));
    geometry.setAttribute('farColour', new THREE.BufferAttribute(out.colour.slice(0, size * 4), 4, true));
    geometry.setAttribute('farGlass', new THREE.BufferAttribute(out.glass.slice(0, size * 4), 4, true));
    geometry.setAttribute('farWall', new THREE.BufferAttribute(out.wall.slice(0, size * 2), 2));
    geometry.setIndex(new THREE.BufferAttribute(size < 65535 ? new Uint16Array(index) : index, 1)); yield;
    this.bound(geometry, tile, n);
  }
  // The boxes round a tile and each part of it: its ground, then its cells
  bound(geometry, tile, triangles) {
    const p = geometry.attributes.position.array, ids = geometry.index.array, box = geometry.boundingBox = new THREE.Box3();
    tile.parts = [{ start: 0, count: tile.ground }, ...tile.ranges].map(({ start, count }) => {
      const part = { start: start * 3, count: count * 3, box: new THREE.Box3(), shown: false }, { min, max } = part.box;
      for (let i = part.start; i < part.start + part.count; i++) {
        const v = ids[i] * 3, x = p[v], y = p[v + 1], z = p[v + 2];
        if (x < min.x) min.x = x; if (x > max.x) max.x = x; if (y < min.y) min.y = y; if (y > max.y) max.y = y; if (z < min.z) min.z = z; if (z > max.z) max.z = z;
      }
      box.union(part.box);
      return part;
    });
    geometry.boundingSphere = triangles ? box.getBoundingSphere(new THREE.Sphere()) : new THREE.Sphere();
    tile.geometry = geometry; tile.triangles = triangles;
  }
}

// A chunk's window panes and the facade trim left out (frames, mullions,
// sills, pilasters), found by the walls they lie on through a hash of 4 m
// squares. Each is a row of numbers (a pane's middle, facing, size and
// daylight color; a box's middle, size each way, axes and color), and
// whether a wall has had it yet. (Kept in typed rows, as there are a few
// hundred thousand of them a city.)
const HASH = 4;
const hashKey = (x, z) => (Math.floor(x / HASH) + 4096) * 8192 + Math.floor(z / HASH) + 4096;
const PANE = 11, TRIM = 16;
// Trim stands with its middle up to this far in front of its wall (m), and
// covers at most this much of it
const TRIM_OUT = .6, TRIM_MOST = .8;
const DECODE = Float64Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
// (what a wall found, reused wall to wall)
const foundPanes = [], foundTrims = [];
let along = new Float64Array(256), up = new Float64Array(256), centres = new Float64Array(256);
class Panes {
  constructor() { this.panes = new Float64Array(PANE * 64); this.paneCount = 0; this.trims = new Float64Array(TRIM * 64); this.trimCount = 0; this.hash = new Map(); }
  // (a pane is filed by its number, a box by minus one less than its number)
  file(x, z, id) { const key = hashKey(x, z), list = this.hash.get(key); if (list) list.push(id); else this.hash.set(key, [id]); }
  // (`rooms`: the first of a mesh's panes that is a lit room, as all after it are)
  *add(mesh, rooms, x0, z0) {
    const e = instance.elements;
    if ((this.paneCount + mesh.count) * PANE > this.panes.length) { const next = new Float64Array((this.paneCount + mesh.count) * PANE * 2); next.set(this.panes); this.panes = next; }
    for (let i = 0; i < mesh.count; i++) {
      if (i && i % PANE_STEP === 0) yield;
      mesh.getMatrixAt(i, instance);
      const depth = Math.hypot(e[8], e[9], e[10]) || 1;
      if (mesh.instanceColor) mesh.getColorAt(i, tint); else tint.setRGB(1, 1, 1);
      // (a lit shop pane is marked by a channel over one: see nightLit; a lit room is the day's dark glass)
      if (i >= rooms) roomColour(tint);
      let { r, g, b } = tint;
      if (i >= rooms) { r *= DAY_WINDOW.r; g *= DAY_WINDOW.g; b *= DAY_WINDOW.b; }
      else if (r >= 1) { r -= 1; if (g >= 1) g -= 1; if (b >= 1) b -= 1; }
      const id = this.paneCount++, o = id * PANE, q = this.panes;
      q[o] = e[12] + x0; q[o + 1] = e[13]; q[o + 2] = e[14] + z0; q[o + 3] = e[8] / depth; q[o + 4] = e[10] / depth;
      q[o + 5] = Math.hypot(e[0], e[1], e[2]); q[o + 6] = Math.hypot(e[4], e[5], e[6]); q[o + 7] = r; q[o + 8] = g; q[o + 9] = b; q[o + 10] = 0;
      this.file(q[o], q[o + 2], id);
    }
  }
  // A building's boxes too small to keep, which tint the wall they stand on
  *trim({ mesh, count, matrices, at }, x0, z0, trunks) {
    const e = instance.elements, colours = mesh.geometry.attributes.color;
    if ((this.trimCount + count) * TRIM > this.trims.length) { const next = new Float64Array((this.trimCount + count) * TRIM * 2); next.set(this.trims); this.trims = next; }
    for (let i = 0; i < count; i++) {
      if (i && i % PANE_STEP === 0) yield;
      if (matrices) instance.fromArray(matrices, i * 16); else mesh.getMatrixAt(i, instance);
      if (!slight(e) || trunks.has(`${Math.round((e[12] + x0) * 20)},${Math.round((e[14] + z0) * 20)}`)) continue;
      // (a merged box's color is baked into its corners)
      if (matrices) { const v = (at.vertex + i * at.each) * 3, scale = colours.normalized ? 1 / 65535 : 1; tint.setRGB(colours.array[v] * scale, colours.array[v + 1] * scale, colours.array[v + 2] * scale); }
      else if (mesh.instanceColor) mesh.getColorAt(i, tint).multiply(mesh.material.color);
      else tint.copy(mesh.material.color);
      const s0 = Math.hypot(e[0], e[1], e[2]) || 1, s1 = Math.hypot(e[4], e[5], e[6]) || 1, s2 = Math.hypot(e[8], e[9], e[10]) || 1;
      const id = this.trimCount++, o = id * TRIM, q = this.trims;
      q[o] = e[12] + x0; q[o + 1] = e[13]; q[o + 2] = e[14] + z0; q[o + 3] = s0; q[o + 4] = s1; q[o + 5] = s2;
      q[o + 6] = e[0] / s0; q[o + 7] = e[2] / s0; q[o + 8] = e[4] / s1; q[o + 9] = e[6] / s1; q[o + 10] = e[8] / s2; q[o + 11] = e[10] / s2;
      q[o + 12] = tint.r; q[o + 13] = tint.g; q[o + 14] = tint.b; q[o + 15] = 0;
      this.file(q[o], q[o + 2], -1 - id);
    }
  }
  // A wall's panes, and from them its grid of windows (the panes' share of
  // the wall, their mean color, and the rows and columns they stand in), and
  // its trim, mixed into its color by the share it covers. What trim covers
  // hides as much of the panes as of the wall.
  paint(out, wall) {
    if (!this.paneCount && !this.trimCount) return;
    const { from, to, nx, nz, d } = wall, tx = -nz, tz = nx, p = out.position, panes = this.panes, trims = this.trims;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, area = 0;
    for (let t = from; t < to; t++) for (let k = t * 9; k < t * 9 + 9; k += 3) { x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]); z0 = Math.min(z0, p[k + 2]); z1 = Math.max(z1, p[k + 2]); }
    foundPanes.length = foundTrims.length = 0;
    for (let hx = Math.floor((x0 - TRIM_OUT) / HASH); hx <= Math.floor((x1 + TRIM_OUT) / HASH); hx++) for (let hz = Math.floor((z0 - TRIM_OUT) / HASH); hz <= Math.floor((z1 + TRIM_OUT) / HASH); hz++) {
      const list = this.hash.get((hx + 4096) * 8192 + hz + 4096);
      if (list) for (const id of list) {
        if (id >= 0) {
          const o = id * PANE;
          if (panes[o + 10] || Math.abs(panes[o + 3] * nx + panes[o + 4] * nz) < .98) continue;
          const ahead = panes[o] * nx + panes[o + 2] * nz - d;
          if (ahead < -.05 || ahead > PANE_OUT) continue;
          if (inside(p, from, to, panes[o] * tx + panes[o + 2] * tz, panes[o + 1], tx, tz)) { panes[o + 10] = 1; foundPanes.push(o); }
        } else {
          const o = (-1 - id) * TRIM;
          if (trims[o + 15]) continue;
          const ahead = trims[o] * nx + trims[o + 2] * nz - d;
          if (ahead < -.3 || ahead > TRIM_OUT) continue;
          let facing = -1;
          for (let k = 0; k < 3; k++) if (Math.abs(trims[o + 6 + k * 2] * nx + trims[o + 7 + k * 2] * nz) > .98) facing = k;
          if (facing < 0 || !inside(p, from, to, trims[o] * tx + trims[o + 2] * tz, trims[o + 1], tx, tz)) continue;
          trims[o + 15] = trims[o + 3 + (facing + 1) % 3] * trims[o + 3 + (facing + 2) % 3];
          foundTrims.push(o);
        }
      }
    }
    if (!foundPanes.length && !foundTrims.length) return;
    for (let t = from; t < to; t++) area += triangleArea(p, t * 9);
    let glass = 0, r = 0, g = 0, b = 0, width = 0, height = 0, covered = 0, tr = 0, tg = 0, tb = 0;
    const n = foundPanes.length;
    if (n > along.length) { along = new Float64Array(n * 2); up = new Float64Array(n * 2); centres = new Float64Array(n * 2); }
    for (let i = 0; i < n; i++) {
      const o = foundPanes[i], a = panes[o + 5] * panes[o + 6];
      glass += a; r += panes[o + 7] * a; g += panes[o + 8] * a; b += panes[o + 9] * a; width += panes[o + 5]; height += panes[o + 6];
      along[i] = panes[o] * tx + panes[o + 2] * tz; up[i] = panes[o + 1] - panes[o + 6] / 2;
    }
    for (const o of foundTrims) { const face = trims[o + 15]; covered += face; tr += trims[o + 12] * face; tg += trims[o + 13] * face; tb += trims[o + 14] * face; }
    const trim = Math.min(TRIM_MOST, covered / area), share = Math.min(1, glass / area) * (1 - trim);
    const c = out.colour, q = out.glass, w = out.wall;
    // (the wall's own color takes the trim's share of what the panes leave)
    if (trim > 0) {
      const mix = trim / (1 - share), mr = tr / covered * mix, mg = tg / covered * mix, mb = tb / covered * mix;
      for (let k = from * 12; k < to * 12; k += 4) {
        c[k] = srgb(DECODE[c[k]] * (1 - mix) + mr); c[k + 1] = srgb(DECODE[c[k + 1]] * (1 - mix) + mg); c[k + 2] = srgb(DECODE[c[k + 2]] * (1 - mix) + mb);
      }
    }
    if (share < .004) return;
    // The grid: the commonest step between columns and rows, through the first
    // of each. Rows go by the windows' sills, since a blind part way down one
    // leaves its glass lower than its neighbors', and where there are more
    // than one, all by those over the lowest, which may be a shop's glazing.
    const length = wallLength(p, from, to, tx, tz);
    let ground = Infinity, m = 0, sill = Infinity, tall = 0;
    for (let i = 0; i < n; i++) ground = Math.min(ground, up[i]);
    ground += STORY;
    for (let i = 0; i < n; i++) if (up[i] > ground) { along[m++] = along[i]; sill = Math.min(sill, up[i]); tall += panes[foundPanes[i] + 6]; }
    if (!m) { m = n; sill = ground - STORY; tall = height; }
    const a0 = firstLine(along, m, .3), sx = commonStep(Math.max(1.5, length)), y0 = sill + tall / m / 2;
    firstLine(up, n, STORY); const sy = commonStep(3.6);
    const cellX = Math.max(sx, length / (MOST_CELLS - 2));
    // Panes in proportion to the real ones, scaled to cover the share the real ones do
    const fx0 = Math.min(1, width / n / cellX), fy0 = Math.min(1, height / n / sy), k = Math.sqrt(share / Math.max(1e-6, fx0 * fy0));
    let fx = fx0 * k, fy = fy0 * k;
    if (fx > 1) { fx = 1; fy = share; } else if (fy > 1) { fy = 1; fx = share; }
    const gr = srgb(r / glass), gg = srgb(g / glass), gb = srgb(b / glass), wide = Math.max(1, Math.round(fx * 255)), high = Math.max(1, Math.round(fy * 255));
    // (the grid's origin at the wall's near end, so its cells count up from 0)
    let least = Infinity;
    for (let t = from; t < to; t++) for (let k = t * 9; k < t * 9 + 9; k += 3) least = Math.min(least, p[k] * tx + p[k + 2] * tz);
    const shift = Math.floor((least - a0) / cellX) * cellX + a0;
    for (let t = from; t < to; t++) {
      for (let j = 0; j < 3; j++) {
        const v = t * 3 + j, o = v * 3, u = (p[o] * tx + p[o + 2] * tz - shift) / cellX + .5, h = (p[o + 1] - y0) / sy + .5;
        q[v * 4] = gr; q[v * 4 + 1] = gg; q[v * 4 + 2] = gb; q[v * 4 + 3] = wide; c[v * 4 + 3] = high;
        w[v * 2] = Math.max(-32767, Math.min(32767, Math.round(u * CELL_UNITS))); w[v * 2 + 1] = Math.max(-32767, Math.min(32767, Math.round(h * CELL_UNITS)));
      }
    }
  }
}
// Window sills nearer each other than this are one row's (m)
const STORY = 1.2;
// The lines a set of windows (their middles along a wall, or their sills up
// it) stand on, `apart` or more: the first, and (from the lines firstLine
// found) the commonest step between them, or `alone` if there is one
let lineCount = 0;
function firstLine(values, n, apart) {
  const sorted = values.subarray(0, n).sort();
  lineCount = 0;
  for (let i = 0; i < n; i++) if (!lineCount || sorted[i] - centres[lineCount - 1] > apart) centres[lineCount++] = sorted[i];
  return centres[0];
}
function commonStep(alone) {
  if (lineCount < 2) return alone;
  for (let i = 0; i < lineCount - 1; i++) centres[i] = centres[i + 1] - centres[i];
  const steps = centres.subarray(0, lineCount - 1).sort();
  return steps[Math.floor((lineCount - 1) / 2)];
}
function wallLength(p, from, to, tx, tz) {
  let a0 = Infinity, a1 = -Infinity;
  for (let k = from * 9; k < to * 9; k += 3) { const a = p[k] * tx + p[k + 2] * tz; a0 = Math.min(a0, a); a1 = Math.max(a1, a); }
  return a1 - a0;
}
function triangleArea(p, o) {
  const ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2], wx = p[o + 6] - p[o], wy = p[o + 7] - p[o + 1], wz = p[o + 8] - p[o + 2];
  return Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
}
// Whether a point (along the wall, up it) is in one of a wall's triangles, a few centimeters' grace
function inside(p, from, to, a, y, tx, tz) {
  for (let t = from; t < to; t++) {
    const o = t * 9, ax = p[o] * tx + p[o + 2] * tz, ay = p[o + 1], bx = p[o + 3] * tx + p[o + 5] * tz, by = p[o + 4], cx = p[o + 6] * tx + p[o + 8] * tz, cy = p[o + 7];
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (!area) continue;
    const s = ((bx - a) * (cy - y) - (by - y) * (cx - a)) / area, u = ((cx - a) * (ay - y) - (cy - y) * (ax - a)) / area, w = 1 - s - u;
    const grace = .05 / Math.sqrt(Math.abs(area));
    if (s >= -grace && u >= -grace && w >= -grace) return true;
  }
  return false;
}
