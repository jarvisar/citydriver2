import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildLandmark } from '../src/world/city-landmarks.js';
import { TALL_GARDENS } from '../src/world/tall-gardens.js';
import { cityPlaces } from '../src/city-exploration.js';
import { landmarkSite, venueFootprint, VENUE_SIZE } from '../src/world/landmark-site.js';
import { SPACE_NAMES, TALL_PLACES } from '../src/world/city-places.js';
import { Surface } from '../src/world/surface.js';
import { insidePolygon } from '../src/mapgen/polygon-util.js';
import { insideConvex, roofSurface, roofUnder } from '../src/collision.js';
import { PAVEMENT_LEVEL as G } from '../src/world/city-route.js';

// A stand-in chunk that keeps what a place is built from: its body faces, its
// boxes and other items, and its colliders
function recorder(distant) {
  const boxes = [], items = [], solids = [], posts = [], signs = [];
  return {
    boxes, items, solids, posts, signs, east: 0, start: 0, distant, bodies: new Surface(), materials: { solid: {}, glass: {}, lit: {}, props: {} }, features: { buildings: [], shopLights: [] }, grassAreas: null,
    box(x, y, s, w, h, d, colour, kind = 'solid', yaw = 0) { boxes.push({ x, y, s, w, h, d, colour, kind, yaw }); return {}; },
    item(key, geometry, material, p) { items.push({ key, p, triangles: geometry ? (geometry.index?.count ?? geometry.attributes.position.count) / 3 : 0 }); return {}; },
    prop() { return {}; }, polygon() {}, tree() {}, post(x, s, r) { posts.push({ x, s, r }); }, signFace(...args) { signs.push(args); }, standingSign(...args) { signs.push(args); }, fountain() {},
    polygonSolid(points, top) { if (distant) return null; const made = { corners: points.map(([x, y]) => ({ x, z: -y })), top }; solids.push(made); return made; },
    solid(x, s, w, d) { if (distant) return null; const made = { x, s, w, d }; solids.push(made); return made; },
    parkedCar() { return {}; }, rigid(x, s, fn) { return fn(); }, knockable() {},
  };
}
const point = (x, y) => ({ x, y, distanceTo(o) { return Math.hypot(o.x - this.x, o.y - this.y); } });
// The least site a kind takes, with no forecourt to spare, and one with room, off square to the map
const LEAST = { watertower: [14, 11] };
function site(type, small) {
  const whole = Boolean(TALL_PLACES[type].whole), [w, d] = LEAST[type] ?? VENUE_SIZE[type], side = whole ? 2 : 1.2;
  const wide = w + side * 2 + (small ? 3.4 : 24), deep = d + 4.5 + side + (small ? 3.4 : 40), [cos, sin] = [Math.cos(.4), Math.sin(.4)];
  const polygon = [[-wide / 2, 0], [wide / 2, 0], [wide / 2, deep], [-wide / 2, deep]].map(([u, v]) => point(u * cos - v * sin, u * sin + v * cos));
  const edges = whole ? undefined : ['street', 'side', 'back', 'side'], footprint = venueFootprint(landmarkSite({ polygon, edges }), type, whole);
  return { polygon, footprint, small };
}
function build(type, variant, where, distant = false) {
  const c = recorder(distant), { polygon, footprint } = where;
  assert.ok(footprint, `${type}: no room on its own least site`);
  const place = { type, variant, name: SPACE_NAMES[type][variant], color: '#cccccc', polygon, footprint, u: footprint.centre.x, s: footprint.centre.y };
  buildLandmark(c, { polygon, seed: 77 }, place);
  c.place = place;
  c.triangles = c.bodies.size / 9 + c.boxes.length * 12 + c.items.reduce((sum, item) => sum + item.triangles, 0);
  return c;
}
const every = visit => { for (const type of Object.keys(TALL_GARDENS)) for (let variant = 0; variant < 3; variant++) for (const small of [true, false]) visit(type, variant, site(type, small), `${SPACE_NAMES[type][variant]} (${small ? 'least' : 'open'} site)`); };
// (its corners are drawn at map positions here: east and start are 0)
const vertices = c => { const p = c.bodies.positions, out = []; for (let i = 0; i < p.length; i += 3) out.push({ x: p[i], y: p[i + 1] - G, s: -p[i + 2] }); return out; };

test('each variant is as tall from afar as close to, within its triangles', () => {
  every((type, variant, where, name) => {
    const near = build(type, variant, where), far = build(type, variant, where, true);
    const top = c => c.features.buildings.find(b => b.type === `landmark-${type}`).height, drawn = c => Math.max(...vertices(c).map(p => p.y));
    assert.equal(top(near), top(far), `${name}: recorded heights`);
    if (type === 'pagoda' || type === 'watertower') for (const c of [near, far]) assert.ok(Math.abs(drawn(c) - top(c)) < 1.2, `${name}: ${drawn(c).toFixed(1)} m drawn, ${top(c)} recorded`);
    assert.ok(top(near) >= 40 && top(near) <= 60, `${name}: ${top(near)} m`);
    // (what stands on an open site's grounds is counted too: a pond, tables, a mill's yard)
    assert.ok(near.triangles <= (where.small ? 5200 : 7200) && far.triangles <= 1000, `${name}: ${near.triangles} triangles near, ${far.triangles} far`);
    assert.equal(far.solids.length, 0);
  });
});

test('nothing hangs over the lot line, but a windmill\'s sails over its own green', () => {
  every((type, variant, where, name) => {
    for (const distant of [false, true]) {
      const c = build(type, variant, where, distant), over = vertices(c).filter(p => p.y > .2 && !insidePolygon({ x: p.x, y: p.s }, where.polygon));
      assert.deepEqual(over.slice(0, 3), [], `${name}: ${over.length} corners past the lot`);
    }
  });
});

// Every face as { points, normal, plane, look }, the boxes' too
function faces(c) {
  const p = c.bodies.positions, colours = c.bodies.colors, out = [];
  const add = (points, look, box) => {
    const [a, b, d] = points.map(q => new THREE.Vector3(...q)), n = b.clone().sub(a).cross(d.clone().sub(a));
    if (n.length() < 1e-6) return;
    n.normalize(); out.push({ points, n, plane: n.dot(a), look, box });
  };
  for (let i = 0; i < p.length; i += 9) add([0, 3, 6].map(k => [p[i + k], p[i + k + 1], p[i + k + 2]]), [0, 1, 2].map(k => colours[i + k].toFixed(3)).join());
  for (const { x, y, s, w, h, d, colour, yaw } of c.boxes) {
    const look = new THREE.Color(colour), key = [look.r % 1, look.g % 1, look.b % 1].map(v => v.toFixed(3)).join(), cos = Math.cos(yaw), sin = Math.sin(yaw);
    const at = (a, b, e) => { const lx = a * w / 2, lz = e * d / 2; return [x + lx * cos + lz * sin, y + b * h / 2, -s - lx * sin + lz * cos]; };
    for (const [q, r, t, u] of [[[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]]) { add([at(...q), at(...r), at(...t)], key, { h }); add([at(...q), at(...t), at(...u)], key, { h }); }
  }
  return out;
}
// The area two triangles in one plane share
function shared(a, b, n) {
  const u = Math.abs(n.y) < .9 ? new THREE.Vector3(0, 1, 0).cross(n).normalize() : new THREE.Vector3(1, 0, 0).cross(n).normalize(), v = n.clone().cross(u);
  const flat = t => t.points.map(p => { const q = new THREE.Vector3(...p); return [q.dot(u), q.dot(v)]; });
  let poly = flat(a); const clip = flat(b);
  for (let i = 0; i < 3 && poly.length; i++) {
    const [p, q] = [clip[i], clip[(i + 1) % 3]], side = r => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]), next = [];
    poly.forEach((r, k) => { const t = poly[(k + 1) % poly.length], d0 = side(r), d1 = side(t); if (d0 >= 0) next.push(r); if (d0 * d1 < 0) { const f = d0 / (d0 - d1); next.push([r[0] + (t[0] - r[0]) * f, r[1] + (t[1] - r[1]) * f]); } });
    poly = next;
  }
  return Math.abs(poly.reduce((sum, r, k) => { const t = poly[(k + 1) % poly.length]; return sum + r[0] * t[1] - t[0] * r[1]; }, 0)) / 2;
}
test('no two faces of different colors share a plane', () => {
  for (const type of Object.keys(TALL_GARDENS)) for (let variant = 0; variant < 3; variant++) for (const distant of [false, true]) {
    const buckets = new Map(), fights = [];
    for (const face of faces(build(type, variant, site(type, false), distant))) {
      const key = q => `${Math.round(face.n.x * 50)},${Math.round(face.n.y * 50)},${Math.round(face.n.z * 50)},${q}`, cell = Math.round(face.plane * 20);
      for (const near of [cell - 1, cell, cell + 1]) for (const other of buckets.get(key(near)) ?? []) {
        if (other.look === face.look || face.n.dot(other.n) < .99995) continue;
        if (Math.max(...face.points.map(p => Math.abs(other.n.dot(new THREE.Vector3(...p)) - other.plane))) > .008) continue;
        const area = shared(face, other, face.n);
        if (area > .01) fights.push([face.look, other.look, area.toFixed(2), face.points[0].map((v, i) => +(v - (i === 1 ? G : 0)).toFixed(2)).join()]);
      }
      if (!buckets.has(key(cell))) buckets.set(key(cell), []);
      buckets.get(key(cell)).push(face);
    }
    assert.deepEqual(fights.slice(0, 6), [], `${SPACE_NAMES[type][variant]}${distant ? ', from afar' : ''}: ${fights.length} pairs of faces in one plane`);
  }
});

// The solids over a point of a place's own axes (along, into)
function over(c, along, into) {
  const f = c.place.footprint, x = f.centre.x + f.tx * along + f.nx * into, s = f.centre.y + f.ty * along + f.ny * into;
  return c.solids.filter(solid => {
    if (solid.base !== undefined) return false;
    if (solid.corners) return insideConvex({ x, z: -s }, solid.corners);
    const dx = x - solid.x, ds = s - solid.s;
    return Math.abs(dx * f.tx + ds * f.ty) < solid.w / 2 && Math.abs(dx * f.nx + ds * f.ny) < solid.d / 2;
  });
}
test('someone can walk in from the street to the door, up its steps', () => {
  every((type, variant, where, name) => {
    const c = build(type, variant, where), f = where.footprint, patch = c.features.shopLights.map(p => ({ along: (p.x - f.centre.x) * f.tx + (-p.z - f.centre.y) * f.ty, into: (p.x - f.centre.x) * f.nx + (-p.z - f.centre.y) * f.ny })).find(p => Math.abs(p.along) < .1);
    assert.ok(patch, `${name}: no light before its door`);
    const wall = patch.into + 1.9;
    let floor = 0, into = -f.depth / 2 - f.setback - 4;
    for (; into < wall + 1; into += .05) {
      const met = over(c, 0, into).filter(solid => !(solid.under - G >= floor + 1.9)), step = Math.max(0, ...met.map(solid => (solid.top ?? Infinity) - G));
      if (step > floor + .45) break;
      floor = step;
    }
    assert.ok(into > wall - .75, `${name}: stopped ${(wall - into).toFixed(2)} m short of the door`);
    // (and the door's foot is at the floor there)
    const p = { x: f.centre.x + f.nx * wall, s: f.centre.y + f.ny * wall }, leaves = c.boxes.filter(b => b.h > 1.6 && b.h < 3.4 && b.y - G < 4 && Math.hypot(b.x - p.x, b.s - p.s) < 1.3);
    assert.ok(leaves.some(b => Math.abs(b.y - b.h / 2 - G - floor) < .16), `${name}: its door stands ${leaves.map(b => (b.y - b.h / 2 - G - floor).toFixed(2))} m off the step`);
    // (and nothing is drawn across it at knee height: a tower's plinth ran on past one)
    const eye = new THREE.Vector3(p.x - f.nx * 1.1 + f.tx * .3, G + floor + .45, -(p.s - f.ny * 1.1 + f.ty * .3)), ray = new THREE.Ray(eye, new THREE.Vector3(f.nx, 0, -f.ny)), hit = new THREE.Vector3();
    const first = faces(c).map(face => ({ face, d: ray.intersectTriangle(...face.points.map(q => new THREE.Vector3(...q)), true, hit) ? hit.distanceTo(eye) : Infinity })).sort((a, b) => a.d - b.d)[0];
    assert.ok(first.d < 1.6 && first.face.box?.h > 1.6, `${name}: ${first.d.toFixed(2)} m ahead a ${first.face.box ? 'low box' : 'wall'} stands across the door`);
  });
});

test('its colliders reach its top, and stand where it is drawn', () => {
  every((type, variant, where, name) => {
    const c = build(type, variant, where), { centre } = where.footprint, tops = c.solids.map(solid => (solid.ridge ?? solid.top ?? 0) - G), high = c.features.buildings[0].height;
    assert.ok(Math.max(...tops) >= (type === 'windmill' ? 33 : high - 3), `${name}: solid to ${Math.max(...tops).toFixed(1)} of ${high} m`);
    for (const solid of c.solids) if (solid.under !== undefined) assert.ok(solid.under < solid.top, `${name}: a solid upside down`);
    // (round the axis at each height, the outermost solid against the outermost corner drawn)
    for (const y of [10, 20, 30, 38]) {
      const reach = Math.max(0, ...c.solids.filter(solid => solid.corners && (solid.under ?? G) - G <= y && (solid.ridge ?? solid.top) - G >= y).flatMap(solid => solid.corners.map(p => Math.hypot(p.x - centre.x, -p.z - centre.y))));
      const drawn = vertices(c).filter(p => Math.abs(p.y - y) < 1.5).map(p => Math.hypot(p.x - centre.x, p.s - centre.y));
      if (drawn.length) assert.ok(reach > Math.min(...drawn) - 1, `${name}: nothing solid ${y} m up`);
    }
  });
});

test('a windmill\'s sails turn clear of its gallery, its tower and the lot line, each mill in its own time', () => {
  const pose = new THREE.Object3D(), v = new THREE.Vector3();
  for (let variant = 0; variant < 3; variant++) for (const small of [true, false]) {
    const where = site('windmill', small), c = build('windmill', variant, where), parts = TALL_GARDENS.windmill.movers(c.place), name = `${SPACE_NAMES.windmill[variant]} (${small ? 'least' : 'open'} site)`;
    assert.equal(parts.length, 1);
    const [part] = parts, corners = part.geometry.attributes.position, tower = c.solids.filter(solid => solid.corners && solid.top > G + 7);
    let turned = null;
    for (let time = 0; time < 14; time += .37) {
      pose.position.set(part.x, part.y, part.z); pose.rotation.set(0, part.yaw, 0); pose.scale.setScalar(1); part.move(pose, time); pose.updateMatrix();
      for (let i = 0; i < corners.count; i++) {
        v.fromBufferAttribute(corners, i);
        if (Math.hypot(v.x, v.y) < 3) continue;
        v.applyMatrix4(pose.matrix);
        assert.ok(v.y > G + 14, `${name}: a sail ${(v.y - G).toFixed(1)} m over the ground`);
        assert.ok(insidePolygon({ x: v.x, y: -v.z }, where.polygon), `${name}: a sail over the lot line`);
        // (a gallery's rail stands 1.3 m over its deck)
        for (const solid of tower) if (v.y < roofSurface(solid, v) + (solid.top - solid.under < 1 ? 1.3 : 0) && v.y > (solid.under ?? 0)) assert.ok(!insideConvex(v, solid.corners), `${name}: a sail in the tower ${(v.y - G).toFixed(1)} m up`);
      }
      const angle = v.set(0, 1, 0).applyQuaternion(pose.quaternion).clone();
      if (turned) assert.ok(angle.angleTo(turned) > .1 && angle.angleTo(turned) < .25, `${name}: turned ${angle.angleTo(turned)} rad`);
      turned = angle;
    }
    // (and the chunk draws none of them, near or far)
    for (const distant of [false, true]) { const reach = Math.max(...vertices(build('windmill', variant, where, distant)).filter(p => p.y > 20).map(p => Math.hypot(p.x - where.footprint.centre.x, p.s - where.footprint.centre.y))); assert.ok(reach < 10.5, `${name}: ${reach.toFixed(1)} m out`); }
  }
  const [a, b] = [0, 200].map(shift => {
    const where = site('windmill', false), f = where.footprint, place = { variant: 0, polygon: where.polygon.map(p => point(p.x + shift, p.y)), footprint: { ...f, centre: { x: f.centre.x + shift, y: f.centre.y } } }, [part] = TALL_GARDENS.windmill.movers(place);
    pose.rotation.set(0, part.yaw, 0); part.move(pose, 5); return pose.quaternion.clone();
  });
  assert.ok(a.angleTo(b) > .05, 'two mills turning in step');
});

test('the city\'s own ones build on every site they are dealt', () => {
  const kinds = Object.keys(TALL_GARDENS), places = cityPlaces().filter(place => kinds.includes(place.type));
  assert.ok(places.length >= 2, `only ${places.map(place => place.type)}`);
  for (const place of places) for (let variant = 0; variant < 3; variant++) {
    const c = build(place.type, variant, { polygon: place.polygon, footprint: place.footprint }), over = vertices(c).filter(p => p.y > .2 && !insidePolygon({ x: p.x, y: p.s }, place.polygon));
    assert.deepEqual(over.slice(0, 2), [], `${place.id} as ${SPACE_NAMES[place.type][variant]}: past its lot`);
  }
});

test('a helicopter can set down on a flat top but not on a cap, an eave or a gallery', () => {
  const landing = (c, along, into) => {
    const f = c.place.footprint, feet = [[-1, -1.6], [1, -1.6], [1, 1.6], [-1, 1.6]].map(([a, b]) => ({ x: f.centre.x + f.tx * (along + a) + f.nx * (into + b), z: -(f.centre.y + f.ty * (along + a) + f.ny * (into + b)) }));
    const colliders = c.solids.filter(solid => solid.corners).map(solid => ({ ...solid, x: f.centre.x, z: -f.centre.y, reach: 60 }));
    return roofUnder([{ collisionBounds: { minX: -1e4, maxX: 1e4, minZ: -1e4, maxZ: 1e4 }, features: { colliders } }], feet, 200, true) - G;
  };
  const goblet = build('watertower', 2, site('watertower', false));
  assert.ok(Math.abs(landing(goblet, 4.6, 0) - 41.4) < .01, `on the goblet's roof: ${landing(goblet, 4.6, 0)}`);
  every((type, variant, where, name) => {
    if (type === 'watertower' && variant === 2) return;
    const c = build(type, variant, where), caps = c.solids.filter(solid => solid.corners && solid.pitch && solid.clutter);
    assert.ok(caps.length > 0 || c.solids.some(solid => solid.clutter), `${name}: nothing marked to keep a machine off`);
    // (out over the eaves or the gallery, all its feet clear of the tower itself)
    for (const [u, v] of [[6.4, 0], [-6.4, 0], [0, 6.6]]) { const y = landing(c, u, v); assert.ok(!(y > 9), `${name}: lands ${y.toFixed(1)} m up at ${u}, ${v}`); }
  });
});
