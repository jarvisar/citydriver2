import { BufferAttribute } from 'three';

// Indexes a flat-shaded mesh made face by face (a normal and a color a face,
// all in single precision), with normals and colors in 16 bits as the merged
// batches have them: a third to a half of the memory and half the corners to
// shade. A corner is looked for only among the last few thousand kept, where
// nearly all of those it can share are, so this is quick enough to stream.
const RECENT = 1 << 13, recent = new Int32Array(RECENT);
let kept = { position: new Float32Array(0), normal: new Int16Array(0), color: new Uint16Array(0) };
export function weld(geometry) {
  const p = geometry.attributes.position.array, n = geometry.attributes.normal.array, c = geometry.attributes.color.array, corners = p.length / 3;
  const bits = new Uint32Array(p.buffer, p.byteOffset, p.length), index = new Uint32Array(corners);
  if (kept.position.length < p.length) kept = { position: new Float32Array(p.length), normal: new Int16Array(p.length), color: new Uint16Array(p.length) };
  const { position, normal, color } = kept;
  recent.fill(-1);
  let size = 0;
  for (let i = 0; i < corners; i += 3) {
    const o = i * 3, nx = Math.round(n[o] * 32767), ny = Math.round(n[o + 1] * 32767), nz = Math.round(n[o + 2] * 32767);
    const r = Math.round(c[o] * 65535), g = Math.round(c[o + 1] * 65535), b = Math.round(c[o + 2] * 65535);
    const face = Math.imul(nx + ny * 7 + nz * 31, 0x9e3779b1) ^ Math.imul(r + g * 7 + b * 31, 0x85ebca77);
    for (let k = o; k < o + 9; k += 3) {
      let hash = face ^ Math.imul(bits[k], 0xc2b2ae3d) ^ Math.imul(bits[k + 1], 0x27d4eb2f) ^ Math.imul(bits[k + 2], 0x165667b1);
      hash = (hash ^ hash >>> 13) & RECENT - 1;
      let at = recent[hash];
      const v = at * 3;
      if (at < 0 || position[v] !== p[k] || position[v + 1] !== p[k + 1] || position[v + 2] !== p[k + 2]
        || normal[v] !== nx || normal[v + 1] !== ny || normal[v + 2] !== nz || color[v] !== r || color[v + 1] !== g || color[v + 2] !== b) {
        at = recent[hash] = size / 3;
        position[size] = p[k]; position[size + 1] = p[k + 1]; position[size + 2] = p[k + 2];
        normal[size] = nx; normal[size + 1] = ny; normal[size + 2] = nz;
        color[size] = r; color[size + 1] = g; color[size + 2] = b;
        size += 3;
      }
      index[k / 3] = at;
    }
  }
  geometry.setAttribute('position', new BufferAttribute(position.slice(0, size), 3));
  geometry.setAttribute('normal', new BufferAttribute(normal.slice(0, size), 3, true));
  geometry.setAttribute('color', new BufferAttribute(color.slice(0, size), 3, true));
  geometry.setIndex(new BufferAttribute(size / 3 < 65535 ? new Uint16Array(index) : index, 1));
  return geometry;
}

// Index exact duplicates only. Normals, UV seams and vertex colors are part
// of the key, so hard edges, smooth residents and shadow bias stay unchanged.
// Run once on shared static assets, never while streaming or rendering.
export function compactGeometry(geometry) {
  const attributes = Object.entries(geometry.attributes);
  if (geometry.index || !attributes.length || Object.keys(geometry.morphAttributes).length ||
      attributes.some(([, attribute]) => attribute.isInterleavedBufferAttribute || attribute.isInstancedBufferAttribute)) return geometry;
  const count = geometry.attributes.position.count, unique = new Map(), sources = [], indices = [];
  for (let i = 0; i < count; i++) {
    let key = '';
    for (const [, attribute] of attributes) {
      for (let n = 0; n < attribute.itemSize; n++) {
        const value = attribute.array[i * attribute.itemSize + n];
        key += `${Object.is(value, -0) ? '-0' : value},`;
      }
    }
    let index = unique.get(key);
    if (index === undefined) { index = sources.length; unique.set(key, index); sources.push(i); }
    indices.push(index);
  }
  const bytesPerVertex = attributes.reduce((sum, [, attribute]) => sum + attribute.itemSize * attribute.array.BYTES_PER_ELEMENT, 0);
  // Three.js reserves 65535 for primitive restart and selects Uint32 there.
  const indexBytes = sources.length >= 65535 ? 4 : 2;
  if (sources.length * bytesPerVertex + count * indexBytes >= count * bytesPerVertex) return geometry;
  for (const [name, attribute] of attributes) {
    const values = new attribute.array.constructor(sources.length * attribute.itemSize);
    for (let i = 0; i < sources.length; i++) {
      const offset = sources[i] * attribute.itemSize;
      values.set(attribute.array.subarray(offset, offset + attribute.itemSize), i * attribute.itemSize);
    }
    const compact = new BufferAttribute(values, attribute.itemSize, attribute.normalized);
    compact.name = attribute.name; compact.setUsage(attribute.usage); compact.gpuType = attribute.gpuType;
    geometry.setAttribute(name, compact);
  }
  geometry.setIndex(indices);
  return geometry;
}
