import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { cityPlaces } from '../src/city-exploration.js';
import { buildLandmark } from '../src/world/city-landmarks.js';
import { TALL_LANDMARKS } from '../src/world/tall-landmarks.js';
import { TALL_CIVIC } from '../src/world/tall-civic.js';
import { Surface } from '../src/world/surface.js';
import { PAVEMENT_LEVEL as G } from '../src/world/city-route.js';
import { insidePolygon } from '../src/mapgen/polygon-util.js';

// One building of a kind and variant on the city's site for that kind, its
// grounds left out: its faces ({ points, normal, area, colour }, boxes and
// all), the triangles it draws, and its colliders in the site's own axes (u
// along the street, v into the lot)
const cube = new THREE.BoxGeometry(1, 1, 1).toNonIndexed().attributes.position;
function raise(type, variant, distant = false) {
  const place = cityPlaces().find(p => p.type === type), f = place.footprint, kind = TALL_LANDMARKS[type], faces = [], solids = [];
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  let own = false, triangles = 0, first = 0;
  const local = (x, s) => ({ x: (x - f.centre.x) * f.tx + (s - f.centre.y) * f.ty, y: (x - f.centre.x) * f.nx + (s - f.centre.y) * f.ny });
  const face = (points, colour) => {
    const normal = points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])), area = normal.length() / 2;
    faces.push({ points, colour, area, normal: normal.normalize() });
  };
  const solid = (ring, top) => { const made = { ring, top }; if (own) solids.push(made); return made; };
  const c = {
    east: 0, start: 0, distant, bodies: new Surface(), materials: { solid: {}, glass: {}, props: {}, lit: {} }, features: { buildings: [], shopLights: [] },
    item(key, geometry) { if (own) triangles += (geometry.index ?? geometry.attributes.position).count / 3; return {}; },
    box(x, y, s, w, h, d, colour, kind, yaw = 0) {
      if (!own) return {};
      triangles += 12; matrix.compose(new THREE.Vector3(x, y, -s), turn.setFromAxisAngle(up, yaw), new THREE.Vector3(w, h, d));
      for (let i = 0; i < 36; i += 3) face([0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(cube, i + k).applyMatrix4(matrix)), typeof colour === 'string' ? colour : 'lit');
      return {};
    },
    prop: () => ({}), polygon() {}, tree() {}, signFace() {}, standingSign() {}, parkedCar: () => ({}), knockable() {}, fountain() {}, rigid: (x, s, build) => build(),
    post(x, s, radius) { if (own) solids.push({ post: local(x, s), radius }); },
    polygonSolid: (points, top) => solid(points.map(([x, s]) => local(x, s)), top),
    solid(x, s, w, d) { const p = local(x, s); return solid([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: p.x + a * w / 2, y: p.y + b * d / 2 }))); },
  };
  TALL_LANDMARKS[type] = { ...kind, *build(kit) { own = true; first = c.bodies.size / 9; yield* kind.build(kit); own = false; } };
  try { buildLandmark(c, { polygon: place.polygon, seed: 123 }, { ...place, variant }); } finally { TALL_LANDMARKS[type] = kind; }
  const p = c.bodies.positions, k = c.bodies.colors, tint = new THREE.Color();
  triangles += p.length / 9 - first;
  for (let o = first * 9; o < p.length; o += 9) face([0, 3, 6].map(i => new THREE.Vector3(p[o + i], p[o + i + 1], p[o + i + 2])), `#${tint.setRGB(k[o], k[o + 1], k[o + 2]).getHexString()}`);
  return { place, faces, triangles, solids, height: c.features.buildings[0].height, front: -f.depth / 2, back: f.depth / 2, local };
}
const each = check => { for (const type of Object.keys(TALL_CIVIC)) for (const variant of [0, 1, 2]) check(type, variant, `${type} ${variant}`); };
const highest = faces => Math.max(...faces.flatMap(t => t.points.map(p => p.y))) - G;

test('a tall civic building is as high as it says, near and from afar, within its lot and its triangles', () => {
  each((type, variant, name) => {
    const near = raise(type, variant), far = raise(type, variant, true);
    assert.ok(near.height > 40 && near.height < 80, `${name}: ${near.height} m`);
    assert.equal(far.height, near.height);
    for (const built of [near, far]) assert.ok(Math.abs(highest(built.faces) - built.height) < .9, `${name}: drawn ${highest(built.faces).toFixed(1)} m high, says ${built.height}`);
    for (const { faces, place } of [near, far]) for (const t of faces) {
      assert.ok(t.area > 1e-6, `${name}: a face with no area`);
      for (const p of t.points) {
        assert.ok(p.y > G - .01, `${name}: a face under the pavement`);
        assert.ok(insidePolygon({ x: p.x, y: -p.z }, place.polygon), `${name}: out over the lot line`);
      }
    }
    assert.ok(near.triangles < 6600, `${name}: ${near.triangles} triangles near`);
    assert.ok(far.triangles < 1400, `${name}: ${far.triangles} triangles from afar`);
  });
});

test('no two faces of a tall civic building in different colors share a plane', () => {
  // (the area two triangles in one plane share, by cutting one by the other's sides)
  const shared = (s, t) => {
    const across = Math.abs(s.normal.y) > .9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), e = across.cross(s.normal).normalize(), g = s.normal.clone().cross(e);
    const flat = face => face.points.map(p => [p.dot(e), p.dot(g)]), clip = flat(t);
    let out = flat(s);
    for (let i = 0; i < 3; i++) {
      const [p, q] = [clip[i], clip[(i + 1) % 3]], side = x => (q[0] - p[0]) * (x[1] - p[1]) - (q[1] - p[1]) * (x[0] - p[0]);
      out = out.flatMap((a, k) => { const b = out[(k + 1) % out.length], sa = side(a), sb = side(b), r = sa / (sa - sb); return [...sa >= 0 ? [a] : [], ...sa * sb < 0 ? [[a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r]] : []]; });
    }
    return Math.abs(out.reduce((sum, a, k) => { const b = out[(k + 1) % out.length]; return sum + a[0] * b[1] - a[1] * b[0]; }, 0)) / 2;
  };
  each((type, variant, name) => {
    for (const distant of [false, true]) {
      const planes = new Map(), fights = [];
      // (what looks down is hidden on whatever it stands on)
      for (const t of raise(type, variant, distant).faces) {
        if (t.normal.y < -.9) continue;
        const key = [t.normal.x, t.normal.y, t.normal.z].map(x => Math.round(x * 50)).join();
        if (!planes.has(key)) planes.set(key, []);
        planes.get(key).push(Object.assign(t, { d: t.normal.dot(t.points[0]) }));
      }
      for (const list of planes.values()) {
        list.sort((a, b) => a.d - b.d);
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && list[j].d - list[i].d < .004; j++) {
          if (list[i].colour !== list[j].colour && shared(list[i], list[j]) > .02) fights.push(`${list[i].colour} ~ ${list[j].colour} ${(list[i].points[0].y - G).toFixed(1)} m up`);
        }
      }
      assert.deepEqual([...new Set(fights)], [], `${name}${distant ? ' from afar' : ''}`);
    }
  });
});

// How far someone (or a car, `half` wide to each side and `tall`) gets along
// the middle of a site from its forecourt, up what is no more than a step
function walk({ solids, front, back }, half, tall, step = .45) {
  let floor = G + .07;
  for (let v = front - 4; v < back + 2; v += .1) {
    for (const u of [-half, 0, half]) {
      for (const s of solids) {
        if (s.post) { if (Math.hypot(s.post.x - u, s.post.y - v) < s.radius) return v; continue; }
        if (!insidePolygon({ x: u, y: v }, s.ring)) continue;
        if (s.top !== undefined && s.top <= floor + step) { floor = Math.max(floor, s.top); continue; }
        if (s.under === undefined || floor + tall > s.under) return v;
      }
    }
  }
  return Infinity;
}
test('the doors can be walked up to, and a college walked or driven into through its arch', () => {
  each((type, variant, name) => {
    const built = raise(type, variant), on = walk(built, .33, 1.9);
    if (type === 'college') {
      assert.equal(on, Infinity, `${name}: the way through its arch and cloister ends at ${on}`);
      assert.ok(walk(built, 1.3, 3.2) > built.front + 20, `${name}: no way in for a car`);
    } else assert.ok(on > built.front + [[3.9, 3.9, 3.9], [3.4, 2.4, 2.4]][type === 'opera' ? 1 : 0][variant], `${name}: stopped ${(on - built.front).toFixed(1)} m in from its front`);
  });
});

test('what is drawn of a tall civic building is solid, up to near its top', () => {
  each((type, variant, name) => {
    const { faces, solids, height, local } = raise(type, variant), tiers = solids.filter(s => s.top !== undefined);
    const over = (p, y) => tiers.some(s => (s.ridge ?? s.top) > y && insidePolygon(p, s.ring));
    assert.ok(Math.max(...tiers.map(s => s.ridge ?? s.top)) > G + height - 7, `${name}: its top is open air to a helicopter`);
    for (const s of tiers) assert.ok((s.ridge ?? s.top) < G + height + .01, `${name}: a collider over its top`);
    for (const t of faces) {
      if (t.area < 3 || t.normal.y < .2) continue;
      const middle = t.points[0].clone().add(t.points[1]).add(t.points[2]).divideScalar(3);
      assert.ok(over(local(middle.x, -middle.z), middle.y - 3), `${name}: a roof ${(middle.y - G).toFixed(1)} m up with nothing under it`);
    }
  });
});
