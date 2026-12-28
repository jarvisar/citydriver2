import * as THREE from 'three';
import { cityItemMatrix } from './city-layout-render.js';
import { roomLit } from './city-glass.js';
import { Surface, setColor, boundGeometry } from './surface.js';
import { setWalkerAppearance } from './city-life.js';
import { stableShadowDepth, shadowChanged } from './shadow-depth.js';
import { weld } from './compact-geometry.js';

// How a block's items become the few meshes it is drawn with. What a builder
// gives CityChunk.item goes into a batch by its key, one model in one
// material. Each batch is an instanced mesh, or part of one merged mesh with
// the block's other small batches, and the building bodies are a mesh of their own.
//
// A batch's name is its key, with 'structure-' before it for a part of a
// building, and kindOf is the one place that reads it. A new kind of object
// needs only a key of its own, and gets the ordinary treatment: it casts,
// takes shadows, may be merged, and the far city keeps its bigger faces. If it
// should have another, that is a line in kindOf, which the shadows, the draw
// order, the far city (city-far.js) and the city's lights (city-lights.js) all go by.

const transform = new THREE.Object3D(), tint = new THREE.Color();
const STRUCTURE = 'structure-', structureNames = new Map();
// A structure's name is made once for each key: made afresh for every window
// of every building, it is hashed afresh by every lookup
export function batchName(key, structure) {
  if (!structure) return key;
  let name = structureNames.get(key);
  if (name === undefined) structureNames.set(key, name = STRUCTURE + key);
  return name;
}
// What casts no shadow, and what glows and so takes none
const CASTLESS = new Set(['lit', 'signal-lens', 'detail-clock', 'glass', 'grass-fringe', 'distant-glass', 'distant-lit']), GLOWING = new Set(['lit', 'signal-lens', 'detail-clock']);
// At low shadow detail (see QUALITY_LEVELS' shadowDetail) only buildings,
// trees, vehicles and tall posts cast (a street lamp's or a signal mast's
// evening shadow crosses the road). People and short street furniture keep
// out of the shadow pass, and so does facade trim: frames, sills, ledges,
// pilasters and courses, nine in ten of a building's boxes and most of the
// pass's triangles, for shadows a texel or two wide. A box casts if it is
// 30 cm or more every way (a cornice, a chimney, a column) or a slab 60 cm
// deep (a balcony). A mesh keeps what always casts first and the pass draws
// only that much of it (`shadowFrom`: its instances, or a merged mesh's
// indices), so no split costs another draw; one with nothing before that
// point stops casting.
const SMALL_CASTERS = new Set(['residents', 'lantern', 'bin', 'bollard', 'railing', 'signal', 'signal-head', 'stop', 'yield', 'parking-sign', 'mooring-line',
  'hydrant', 'post-box', 'cabinet', 'news-boxes', 'bike-rack', 'cone']);
// What moves or changes once it is built, and so is never merged
const LIVE_BATCHES = new Set(['residents', 'signal-lens']);
const PANES = /glass|(^|-)lit$/;
const kinds = new Map();
// What a batch is, by its name
export function kindOf(name) {
  let kind = kinds.get(name);
  if (!kind) kinds.set(name, kind = readKind(name));
  return kind;
}
function readKind(name) {
  const structure = name.startsWith(STRUCTURE), key = structure ? name.slice(STRUCTURE.length) : name;
  const slab = key.startsWith('surface-'), boat = key.startsWith('boat'), casts = !slab && !CASTLESS.has(key);
  return Object.freeze({
    name, key, structure,
    // The plain boxes: frames, sills, trim, roof plant
    boxes: key === 'solid',
    // A lot's paving and lawns
    slab,
    boat,
    // Which of the tree models its crowns are (city-assets.js), or -1
    crown: key.startsWith('tree-crowns-') ? Number(key.slice('tree-crowns-'.length)) : -1,
    // A skyline block's windows: 'glass' or 'lit'
    window: key === 'distant-glass' ? 'glass' : key === 'distant-lit' ? 'lit' : null,
    // In a skyline chunk only buildings cast. It's at least a cell from the
    // car, and a tree's shadow (30 m at the lowest sun) can't reach the area
    // the sun's map covers (140 m at most), while a tower's evening shadow can.
    casts, castsFar: casts && !boat && !key.startsWith('tree-'),
    shaded: !GLOWING.has(key),
    ambientOcclusion: key !== 'grass-fringe',
    small: SMALL_CASTERS.has(key) || key.startsWith('square-flowers-'),
    live: LIVE_BATCHES.has(key),
    order: drawOrder(key, structure, slab),
  });
}
// Where one flat thing lies on another a few centimeters under it, the depth
// buffer can't tell them apart from far off, and the tie goes to whichever
// is drawn later. So what lies on top is drawn after what it lies on: panes
// after their walls, and a lot's slabs after the ground under them (the
// streets' layers the same way: see buildStatic in citydriver-world.js).
// Buildings still all draw before the residents' mask at -1 (see
// createWalkerAlert).
function drawOrder(key, structure, slab) {
  const pane = PANES.test(key);
  // (and a building's boxes, its frames, sills and trim, after the walls they stand out from)
  return structure ? (pane ? -1.5 : key === 'solid' ? -1.75 : -2) : slab ? 1 : pane ? .5 : 0;
}
const mergedOrder = kinds => kinds[0].structure ? -2 : kinds.every(kind => kind.slab) ? 1 : 0;
function batchFlags(kind, material, distant) {
  // (signs take the shade of what stands round them, but cast none, and
  // keep out of the AO prepass, which would see their whole rectangles)
  const sign = Boolean(material.userData.signAtlas);
  return { castShadow: !sign && (distant ? kind.castsFar : kind.casts), receiveShadow: kind.shaded, ambientOcclusion: !sign && kind.ambientOcclusion };
}
const facadeTrim = ({ scale }) => Math.min(scale[0], scale[1], scale[2]) < .3 && Math.min(scale[0], scale[2]) < .6;
function castFirst() {
  if (!this.userData.lowShadow) return;
  if (this.isInstancedMesh) { this.userData.drawn = this.count; this.count = Math.min(this.count, this.userData.shadowFrom); }
  else { this.userData.drawn = this.geometry.drawRange.count; this.geometry.drawRange.count = this.userData.shadowFrom; }
}
function castAll() {
  if (this.userData.drawn === undefined) return;
  if (this.isInstancedMesh) this.count = this.userData.drawn; else this.geometry.drawRange.count = this.userData.drawn;
  this.userData.drawn = undefined;
}
function castFrom(mesh, from) {
  if (from === undefined) return;
  mesh.userData.shadowFrom = from;
  if (from > 0) { mesh.onBeforeShadow = castFirst; mesh.onAfterShadow = castAll; }
}
// Whether small casters and trim cast: at full shadow detail only
export function applyShadowDetail(group, full) {
  for (const mesh of group.children) {
    const from = mesh.userData.shadowFrom;
    if (from === 0) mesh.castShadow = full;
    else if (from !== undefined) mesh.userData.lowShadow = !full;
  }
}

export function geometryBox(geometry) {
  // (the residents' model takes many shapes: three knows how far they reach)
  if (geometry.morphAttributes.position) { geometry.computeBoundingBox(); return geometry.boundingBox; }
  const p = geometry.attributes.position.array, box = new THREE.Box3(), { min, max } = box;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    if (x < min.x) min.x = x; if (x > max.x) max.x = x; if (y < min.y) min.y = y; if (y > max.y) max.y = y; if (z < min.z) min.z = z; if (z > max.z) max.z = z;
  }
  return box;
}
// An instanced mesh's box, and its sphere: round the middle of the box, out to
// the furthest corner of the instances' own. (Three's joins their spheres one
// at a time, slower and for a bigger one.)
export function boundInstances(mesh) {
  const model = mesh.geometry.boundingBox ??= geometryBox(mesh.geometry), m = mesh.instanceMatrix.array, n = mesh.count * 16;
  const cx = (model.min.x + model.max.x) / 2, cy = (model.min.y + model.max.y) / 2, cz = (model.min.z + model.max.z) / 2, hx = model.max.x - cx, hy = model.max.y - cy, hz = model.max.z - cz;
  const middle = (o, k) => m[o + k] * cx + m[o + 4 + k] * cy + m[o + 8 + k] * cz + m[o + 12 + k];
  const half = (o, k) => Math.abs(m[o + k]) * hx + Math.abs(m[o + 4 + k]) * hy + Math.abs(m[o + 8 + k]) * hz;
  const box = mesh.boundingBox = new THREE.Box3(), { min, max } = box;
  for (let o = 0; o < n; o += 16) {
    const x = middle(o, 0), y = middle(o, 1), z = middle(o, 2), a = half(o, 0), b = half(o, 1), c = half(o, 2);
    min.set(Math.min(min.x, x - a), Math.min(min.y, y - b), Math.min(min.z, z - c)); max.set(Math.max(max.x, x + a), Math.max(max.y, y + b), Math.max(max.z, z + c));
  }
  const { center, radius } = box.getBoundingSphere(mesh.boundingSphere = new THREE.Sphere());
  let most = 0;
  for (let o = 0; o < n; o += 16) most = Math.max(most, Math.hypot(Math.abs(middle(o, 0) - center.x) + half(o, 0), Math.abs(middle(o, 1) - center.y) + half(o, 1), Math.abs(middle(o, 2) - center.z) + half(o, 2)));
  mesh.boundingSphere.radius = Math.min(radius, most);
}
function finishMesh(mesh, { castShadow, receiveShadow, ambientOcclusion }, order) {
  mesh.renderOrder = order;
  mesh.castShadow = castShadow; mesh.receiveShadow = receiveShadow;
  if (!ambientOcclusion) mesh.userData.ambientOcclusion = false;
  stableShadowDepth(mesh);
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  if (mesh.isInstancedMesh) boundInstances(mesh);
  // (a surface's geometry comes with its sphere)
  else if (!mesh.geometry.boundingSphere) boundGeometry(mesh.geometry);
  return mesh;
}

// Small batches that share a material draw as one merged mesh per chunk,
// with each instance's transform and color baked into the vertices; big
// batches stay instanced. A chunk bakes at most this many vertices in all:
// the cheapest groups merge first, so the draws saved come cheap and a busy
// street corner stays instanced. (At 21000 a cell drew 17 meshes, and at
// 42000 it draws 14 for .3 MB more, which its bodies gave up when they were
// welded: see weld.)
const MERGE_INSTANCE_LIMIT = 32, MERGE_VERTEX_LIMIT = 6000, MERGE_CHUNK_VERTICES = 42000;
const mergedMaterials = new WeakMap(), unitColors = new WeakMap();
// Lets batches in `material` be merged, and gives what they draw with then: the
// same material, but its colors come from the vertices
export function mergedMaterial(material) {
  const merged = material.clone();
  merged.vertexColors = true;
  mergedMaterials.set(material, merged);
  return merged;
}
function inUnitRange(color) {
  if (!unitColors.has(color)) unitColors.set(color, color.array.every(value => value >= 0 && value <= 1));
  return unitColors.get(color);
}
function mergeable(kind, { geometry, material, items }) {
  const { position, normal, color } = geometry.attributes;
  return mergedMaterials.has(material) && !kind.live && Boolean(normal)
    && (!color || (color.itemSize === 3 && inUnitRange(color))) && Object.keys(geometry.morphAttributes).length === 0
    && items.length <= MERGE_INSTANCE_LIMIT && items.length * position.count <= MERGE_VERTEX_LIMIT
    && items.every(item => item.signTile === undefined);
}
function vectors(attribute) {
  if (!attribute) return null;
  if (!attribute.isInterleavedBufferAttribute && !attribute.normalized && attribute.itemSize === 3) return attribute.array;
  const values = new Float32Array(attribute.count * 3);
  for (let i = 0; i < attribute.count; i++) {
    values[i * 3] = attribute.getX(i); values[i * 3 + 1] = attribute.getY(i); values[i * 3 + 2] = attribute.getZ(i);
  }
  return values;
}
// A model's corners (positions p, normals n and colors c, if it has them)
// turned by an item's matrix and tinted its color, into a merged mesh's
// columns from `at`
function bake(m, tint, p, n, c, count, position, normal, color, at) {
  const f = Math.fround;
  const e0 = f(m[0]), e1 = f(m[1]), e2 = f(m[2]), e4 = f(m[4]), e5 = f(m[5]), e6 = f(m[6]), e8 = f(m[8]), e9 = f(m[9]), e10 = f(m[10]), e12 = f(m[12]), e13 = f(m[13]), e14 = f(m[14]);
  const sx = e0 * e0 + e1 * e1 + e2 * e2, sy = e4 * e4 + e5 * e5 + e6 * e6, sz = e8 * e8 + e9 * e9 + e10 * e10;
  const r = f(tint.r), g = f(tint.g), b = f(tint.b);
  // (a corner's normal and color are most often those of the corner before: each is worked out once a run)
  let ax = NaN, ay = NaN, az = NaN, n0 = 0, n1 = 0, n2 = 0, cr = NaN, cg = NaN, cb = NaN, c0 = 0, c1 = 0, c2 = 0;
  for (let j = 0, o = at, end = count * 3; j < end; j += 3, o += 3) {
    const x = p[j], y = p[j + 1], z = p[j + 2];
    position[o] = e0 * x + e4 * y + e8 * z + e12;
    position[o + 1] = e1 * x + e5 * y + e9 * z + e13;
    position[o + 2] = e2 * x + e6 * y + e10 * z + e14;
    if (n[j] !== ax || n[j + 1] !== ay || n[j + 2] !== az) {
      ax = n[j]; ay = n[j + 1]; az = n[j + 2];
      const nx = ax / sx, ny = ay / sy, nz = az / sz;
      const wx = e0 * nx + e4 * ny + e8 * nz, wy = e1 * nx + e5 * ny + e9 * nz, wz = e2 * nx + e6 * ny + e10 * nz;
      // Math.hypot is slow, and a square root is within a few parts in 1e16
      // of it: that can round a component another way only from a hair off
      // halfway between two numbers, and there hypot is asked
      const square = wx * wx + wy * wy + wz * wz;
      let unit = 32767 / Math.sqrt(square);
      n0 = Math.round(wx * unit); n1 = Math.round(wy * unit); n2 = Math.round(wz * unit);
      if (!(square > 1e-200 && square < 1e200) || Math.abs(wx * unit - n0) > .499999 || Math.abs(wy * unit - n1) > .499999 || Math.abs(wz * unit - n2) > .499999) {
        unit = 32767 / (Math.hypot(wx, wy, wz) || 1);
        n0 = Math.round(wx * unit); n1 = Math.round(wy * unit); n2 = Math.round(wz * unit);
      }
    }
    normal[o] = n0; normal[o + 1] = n1; normal[o + 2] = n2;
    const vr = c ? c[j] : 1, vg = c ? c[j + 1] : 1, vb = c ? c[j + 2] : 1;
    if (vr !== cr || vg !== cg || vb !== cb) {
      cr = vr; cg = vg; cb = vb;
      c0 = Math.round(vr * r * 65535); c1 = Math.round(vg * g * 65535); c2 = Math.round(vb * b * 65535);
    }
    color[o] = c0; color[o + 1] = c1; color[o + 2] = c2;
  }
}
function* mergeBatchSteps(entries, east, start, casting) {
  // (what casts at low shadow detail first: see SMALL_CASTERS)
  const small = ([name]) => casting && kindOf(name).small;
  entries = [...entries.filter(entry => !small(entry)), ...entries.filter(small)];
  const batches = entries.map(([, batch]) => batch);
  let vertexCount = 0, indexCount = 0;
  for (const { geometry, items } of batches) {
    vertexCount += geometry.attributes.position.count * items.length;
    indexCount += (geometry.index ?? geometry.attributes.position).count * items.length;
  }
  const position = new Float32Array(vertexCount * 3), normal = new Int16Array(vertexCount * 3), color = new Uint16Array(vertexCount * 3);
  const index = vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
  let vertex = 0, next = 0;
  // (and where each batch lies in it: its first corner and index, and how many of each an item has)
  const record = {}, ranges = {}, wakeable = [];
  let shadowFrom;
  for (const [name, { geometry, items }] of entries) {
    if (shadowFrom === undefined && small([name])) shadowFrom = next;
    const matrices = record[name] = new Float32Array(items.length * 16);
    const count = geometry.attributes.position.count, source = geometry.index?.array;
    ranges[name] = { vertex, each: count, index: next, eachIndex: source ? source.length : count };
    const p = vectors(geometry.attributes.position), n = vectors(geometry.attributes.normal), c = vectors(geometry.attributes.color);
    for (let k = 0; k < items.length; k++) {
      const item = items[k], matrix = cityItemMatrix(item, east, start, transform.matrix);
      matrix.toArray(matrices, k * 16);
      bake(matrix.elements, setColor(tint, item.color), p, n, c, count, position, normal, color, vertex * 3);
      if (source) for (let i = 0; i < source.length; i++) index[next++] = vertex + source[i];
      else for (let i = 0; i < count; i++) index[next++] = vertex + i;
      if (item.wakeable) wakeable.push(item.render = { start: vertex, count });
      vertex += count;
    }
    yield;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3, true));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3, true));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  const mesh = new THREE.Mesh(geometry, mergedMaterials.get(batches[0].material));
  mesh.name = 'citydriver-merged'; mesh.userData.batches = record; mesh.userData.ranges = ranges;
  castFrom(mesh, shadowFrom);
  for (const render of wakeable) render.mesh = mesh;
  mesh.dispose = mergedDisposal(mesh);
  return mesh;
}
// (Made out here, so that it holds the mesh and nothing else. Made inside the
// merge, it held everything the chunk's render steps had in hand: every item
// of every batch of every detailed chunk stayed in memory as long as its
// merged mesh did.)
const mergedDisposal = mesh => () => { mesh.geometry.dispose(); mesh.dispatchEvent({ type: 'dispose' }); };
// Every batch a block is drawn from: the mesh it is in, how many items it has
// and where each stands, and in a merged mesh all their `matrices` and its
// own stretch of it (`at`)
export function* blockBatches(group) {
  for (const mesh of group.children) {
    if (mesh.isInstancedMesh) {
      const name = mesh.name.slice('citydriver-'.length);
      yield { name, kind: kindOf(name), mesh, count: mesh.count, matrixAt: (i, target) => mesh.getMatrixAt(i, target) };
    } else for (const [name, matrices] of Object.entries(mesh.userData.batches ?? {})) {
      yield { name, kind: kindOf(name), mesh, count: matrices.length / 16, matrices, at: mesh.userData.ranges[name], matrixAt: (i, target) => target.fromArray(matrices, i * 16) };
    }
  }
}
// A cell's lit rooms draw with its windows, after them from `rooms` on
function joinRooms(batches, glass, lit) {
  const panes = batches.get(glass), rooms = batches.get(lit);
  if (!panes?.items.length || !rooms?.items.length || !sameModel(panes.geometry, rooms.geometry)) return;
  panes.rooms = panes.items.length;
  for (const item of rooms.items) { item.color = roomLit(item.color); panes.items.push(item); }
  batches.delete(lit);
}
const sameModel = (a, b) => a === b || (a.attributes.position.count === b.attributes.position.count && a.attributes.position.array.every((v, i) => v === b.attributes.position.array[i]));
// A block's batches as meshes in its group, a step at a time
export function* renderBatchSteps(group, batches, east = 0, start = 0, distant = false) {
  if (distant) joinRooms(batches, 'structure-distant-glass', 'structure-distant-lit'); else joinRooms(batches, 'structure-glass', 'structure-lit');
  const groups = new Map();
  for (const [name, batch] of batches) {
    const kind = kindOf(name);
    if (!batch.items.length || !mergeable(kind, batch)) continue;
    const flags = batchFlags(kind, batch.material, distant);
    const id = [batch.material.uuid, batch.structure, flags.castShadow, flags.receiveShadow, flags.ambientOcclusion].join();
    if (!groups.has(id)) groups.set(id, { flags, names: [], sizes: new Map(), vertices: 0 });
    const group = groups.get(id), vertices = batch.items.length * batch.geometry.attributes.position.count;
    group.names.push(name); group.sizes.set(name, vertices); group.vertices += vertices;
  }
  // Only two or more batches together save a draw. Cheapest groups first; a
  // group too big for what is left merges its cheapest batches.
  const merges = new Map();
  let budget = MERGE_CHUNK_VERTICES;
  for (const [id, group] of [...groups].filter(([, group]) => group.names.length > 1).sort((a, b) => a[1].vertices - b[1].vertices)) {
    const names = [];
    let spent = 0;
    for (const name of group.names.slice().sort((a, b) => group.sizes.get(a) - group.sizes.get(b))) {
      if (spent + group.sizes.get(name) > budget) break;
      names.push(name); spent += group.sizes.get(name);
    }
    if (names.length < 2) continue;
    budget -= spent; merges.set(id, { flags: group.flags, names });
  }
  const merged = new Set([...merges.values()].flatMap(merge => merge.names));
  for (const [name, { geometry, material, items: built, rooms }] of batches) {
    const kind = kindOf(name);
    if (!built.length || merged.has(name)) continue;
    // (a building's trim last, from `trimFrom`: see facadeTrim)
    let items = built, trimFrom = -1;
    if (kind.structure && kind.boxes) {
      const trim = [];
      items = [];
      for (const item of built) (facadeTrim(item) ? trim : items).push(item);
      if (trim.length) trimFrom = items.length;
      for (const item of trim) items.push(item);
    }
    const mesh = new THREE.InstancedMesh(geometry, material, items.length); mesh.name = `citydriver-${name}`;
    if (rooms) mesh.userData.rooms = rooms;
    // (`painted`: the color `tint` holds, most often the next item's too)
    let painted = null;
    for (let i = 0; i < items.length; i++) {
      // (a big batch, such as a block's window frames, spans several steps)
      if (i && i % 500 === 0) { yield; painted = null; }
      const item = items[i];
      const matrix = cityItemMatrix(item, east, start, transform.matrix);
      if (item.color !== painted || typeof painted !== 'string') { setColor(tint, item.color); painted = item.color; }
      mesh.setMatrixAt(i, matrix); mesh.setColorAt(i, tint);
      if (item.wakeable) item.render = { mesh, index: i };
      if (item.signTile !== undefined) { mesh.setColorAt(i, tint.setRGB(...item.signTile)); painted = null; }
      if (name === 'residents') setWalkerAppearance(mesh, i, item.appearance);
    }
    const flags = batchFlags(kind, material, distant);
    finishMesh(mesh, flags, kind.order);
    if (flags.castShadow) castFrom(mesh, kind.small ? 0 : trimFrom === -1 ? undefined : trimFrom);
    group.add(mesh);
    yield;
  }
  for (const { names, flags } of merges.values()) {
    const mesh = yield* mergeBatchSteps(names.map(name => [name, batches.get(name)]), east, start, flags.castShadow);
    // (batches merge only with others that cast as they do, so a lot's slabs with each other)
    group.add(finishMesh(mesh, flags, mergedOrder(names.map(kindOf))));
    yield;
  }
}

// Hides an item, or puts it back, in whichever mesh it is drawn: its instance,
// or its stretch of a merged one, is folded to a point. (A parked car knocked
// loose leaves its bay empty.)
const folded = new THREE.Matrix4().makeScale(0, 0, 0);
export function hideItem(item, hidden) {
  const render = item.render;
  if (!render || Boolean(render.hidden) === hidden) return;
  render.hidden = hidden;
  if (render.mesh.isInstancedMesh) {
    render.saved ??= render.mesh.getMatrixAt(render.index, new THREE.Matrix4());
    render.mesh.setMatrixAt(render.index, hidden ? folded : render.saved);
    render.mesh.instanceMatrix.needsUpdate = true;
    shadowChanged(render.mesh);
    return;
  }
  const position = render.mesh.geometry.attributes.position, from = render.start * 3, to = (render.start + render.count) * 3;
  render.saved ??= position.array.slice(from, to);
  if (hidden) for (let i = from; i < to; i += 3) position.array.set(render.saved.subarray(0, 3), i);
  else position.array.set(render.saved, from);
  position.addUpdateRange(from, to - from); position.needsUpdate = true;
  shadowChanged(render.mesh);
}

// A cell's building bodies: a Surface whose faces go straight into the
// single-precision columns its mesh is drawn from, the same numbers to the
// bit. (A Surface keeps them in full precision, for the static streets that
// read them back, in blocks it joins and rounds at the end: a cell's bodies
// are a million faces a load, and that was a tenth of building them.)
const OVER = 1 + 4e-15, UNDER = 1 - 4e-15;
// The last cell's columns, up to KEEP floats each, are the next cell's to
// fill: made afresh for every cell and doubled as they filled, they were
// zeroed and copied several times over
const KEEP = 9 * 2 ** 14;
let spareColumns = null;
export class Bodies extends Surface {
  constructor() {
    super();
    this.columns = spareColumns ?? [new Float32Array(9 * 1024), new Float32Array(9 * 1024), new Float32Array(9 * 1024)];
    spareColumns = null; this.painted = null;
  }
  // Another's faces after its own
  append({ columns, size }) {
    let room = this.columns[0].length;
    while (room < this.size + size) room *= 2;
    if (room > this.columns[0].length) this.columns = this.columns.map(column => { const next = new Float32Array(room); next.set(column); return next; });
    this.columns.forEach((column, i) => column.set(columns[i].subarray(0, size), this.size));
    this.size += size;
  }
  // Its faces are read out: nothing more is added
  release() { if (this.columns[0].length <= KEEP) spareColumns = this.columns; this.columns = null; }
  face(ax, ay, az, bx, by, bz, cx, cy, cz, color, flow = null) {
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    // The normal by a square root, which is within a few parts in 1e16 of
    // Math.hypot (many times slower): hypot is asked only where a component
    // is so near halfway between two single-precision numbers that its last
    // bit could round it the other way
    const square = nx * nx + ny * ny + nz * nz, root = Math.sqrt(square), f = Math.fround;
    let x = nx / root, y = ny / root, z = nz / root;
    if (!(square > 1e-200 && square < 1e200) || f(x * OVER) !== f(x * UNDER) || f(y * OVER) !== f(y * UNDER) || f(z * OVER) !== f(z * UNDER)) {
      const length = Math.hypot(nx, ny, nz) || 1;
      x = nx / length; y = ny / length; z = nz / length;
    }
    const o = this.size;
    if (o + 9 > this.columns[0].length) this.columns = this.columns.map(column => { const next = new Float32Array(column.length * 2); next.set(column); return next; });
    const p = this.columns[0], n = this.columns[1], c = this.columns[2];
    p[o] = ax; p[o + 1] = ay; p[o + 2] = az; p[o + 3] = bx; p[o + 4] = by; p[o + 5] = bz; p[o + 6] = cx; p[o + 7] = cy; p[o + 8] = cz;
    // (a color named as the face before's is the one already read; a Color itself may have changed)
    if (color !== this.painted || typeof color !== 'string') { setColor(this.color, color); this.painted = color; }
    const { r, g, b } = this.color;
    for (let k = o; k < o + 9; k += 3) { n[k] = x; n[k + 1] = y; n[k + 2] = z; c[k] = r; c[k + 1] = g; c[k + 2] = b; }
    this.size = o + 9;
    if (flow) { this.flows ??= []; for (let i = 0; i < 3; i++) this.flows.push(flow[0], flow[1]); }
  }
  joined(name, Type = Float32Array) {
    const column = this.columns[name === 'positions' ? 0 : name === 'normals' ? 1 : 2];
    return Type === Float32Array ? column.slice(0, this.size) : new Type(column.subarray(0, this.size));
  }
}
// As Surface.build makes them, but welded, and read straight from the columns
// they were written to
function bodiesGeometry(bodies) {
  if (bodies.flows) return bodies.build();
  const geometry = new THREE.BufferGeometry();
  ['position', 'normal', 'color'].forEach((name, i) => geometry.setAttribute(name, new THREE.BufferAttribute(bodies.columns[i].subarray(0, bodies.size), 3)));
  boundGeometry(weld(geometry));
  return geometry;
}
// A cell's bodies as a mesh, or null if it has none. A skyline block's trim
// (`trims`) goes last, from `trimFrom` on: the far city leaves it out.
export function bodiesMesh(bodies, material) {
  const { trims } = bodies, trimFrom = bodies.size / 3;
  if (trims) { bodies.append(trims); trims.release(); }
  let mesh = null;
  if (!bodies.empty) {
    mesh = new THREE.Mesh(bodiesGeometry(bodies), material);
    if (trims) Object.assign(mesh.geometry.userData, { trimFrom, whole: bodies.whole });
    mesh.name = 'citydriver-bodies'; mesh.userData.bodies = true; mesh.dispose = () => mesh.geometry.dispose();
    finishMesh(mesh, { castShadow: true, receiveShadow: true, ambientOcclusion: true }, -2);
  }
  bodies.release();
  return mesh;
}
