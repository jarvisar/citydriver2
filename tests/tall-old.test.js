import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { cityPlaces } from '../src/city-exploration.js';
import { buildLandmark } from '../src/world/city-landmarks.js';
import { TALL_OLD } from '../src/world/tall-old.js';
import { Surface } from '../src/world/surface.js';
import { PAVEMENT_LEVEL as G } from '../src/world/city-route.js';
import { VENUE_SIZE } from '../src/world/landmark-site.js';
import { placeStreetFurniture } from '../src/world/street-furniture.js';
import { navGraph } from '../src/world/nav-graph.js';
import { CITY } from '../src/world/city.js';
import { insidePolygon } from '../src/mapgen/polygon-util.js';

// A made-up lot round a building of the least or the most size its kind
// takes, its axes the map's: the building's middle is (0, 0), its front looks to -y
const corner = (x, y) => ({ x, y, distanceTo(p) { return Math.hypot(p.x - x, p.y - y); } });
function staged(type, variant, size, round = type === 'campanile' ? 1.2 : 28) {
  const [minW, minD, maxW, maxD] = VENUE_SIZE[type], [W, D] = size === 'least' ? [minW, minD] : [maxW, maxD], setback = type === 'campanile' ? 1.5 : 7;
  const polygon = [corner(-W / 2 - round, -D / 2 - setback - 4.5), corner(W / 2 + round, -D / 2 - setback - 4.5), corner(W / 2 + round, D / 2 + round), corner(-W / 2 - round, D / 2 + round)];
  return { type, variant, name: `${type} ${variant} (${size})`, id: 'staged', color: '#ffffff', s: 0, u: 0, polygon, footprint: { centre: { x: 0, y: 0 }, width: W, depth: D, setback, tx: 1, ty: 0, nx: 0, ny: 1, front: { x: 0, y: -D / 2 } } };
}
const boxGeometry = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
// A place built into a stand-in chunk: every triangle { p, colour, body } and
// what it stands on the ground, solids as { ring, top, under }, all in the building's own axes (u, up, v)
function build(place, distant = false) {
  const f = place.footprint, faces = [], solid = [], paving = [], lit = [];
  const local = (x, y) => [(x - f.centre.x) * f.tx + (y - f.centre.y) * f.ty, (x - f.centre.x) * f.nx + (y - f.centre.y) * f.ny];
  const put = (geometry, p, scale, yaw, colour, body) => {
    const position = (geometry.index ? geometry.toNonIndexed() : geometry).attributes.position, m = new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(...scale)), v = new THREE.Vector3();
    for (let i = 0; i < position.count; i += 3) faces.push({ p: [0, 1, 2].map(k => { v.fromBufferAttribute(position, i + k).applyMatrix4(m); const [a, b] = local(v.x, -v.z); return [a, v.y - G, b]; }), colour, body });
  };
  const c = { east: 0, start: 0, distant, bodies: new Surface(), materials: { solid: {}, glass: {}, props: {}, lit: {}, clock: {} }, features: { buildings: [], shopLights: [] }, grassAreas: null,
    box(x, y, s, w, h, d, colour, kind = 'solid', yaw = 0) { put(boxGeometry, [x, y, -s], [w, h, d], yaw, String(colour?.getHexString?.() ?? colour), kind === 'solid'); if (kind === 'lit') lit.push(kind); return {}; },
    item(key, geometry, material, p, scale, colour, yaw = 0) { put(geometry, p, scale, yaw, key, false); if (key === 'distant-lit') lit.push(key); return {}; },
    polygon(points, y, depth, colour) { paving.push({ ring: points.map(([x, y]) => { const [a, b] = local(x, y); return { x: a, y: b }; }), y: y + depth / 2, colour }); },
    polygonSolid(points, top) { const made = { ring: points.map(([x, y]) => { const [a, b] = local(x, y); return { x: a, y: b }; }), get top() { return this.at - G; }, at: top }; if (!distant) solid.push(made); return made; },
    solid(x, s, w, d) { const [a, b] = local(x, s), made = { ring: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: a + i * w / 2, y: b + j * d / 2 })), set top(v) { this.at = v; }, get top() { return this.at === undefined ? Infinity : this.at - G; } }; if (!distant) solid.push(made); return made; },
    rigid(x, s, fn) { return fn(); }, prop() { return null; }, tree() {}, post() {}, signFace() { c.named = true; }, standingSign() { c.named = true; }, knockable() {}, parkedCar() {}, fountain() {} };
  assert.equal(buildLandmark(c, { polygon: place.polygon, seed: 123 }, place), true);
  const p = c.bodies.positions, q = c.bodies.colors, tint = new THREE.Color();
  for (let i = 0; i < p.length; i += 9) faces.push({ p: [0, 3, 6].map(k => { const [a, b] = local(p[i + k], -p[i + k + 2]); return [a, p[i + k + 1] - G, b]; }), colour: tint.setRGB(q[i], q[i + 1], q[i + 2]).getHexString(), body: true });
  return { faces, solids: solid, paving, lit, named: c.named, record: c.features.buildings };
}
const top = faces => faces.reduce((most, { p }) => Math.max(most, p[0][1], p[1][1], p[2][1]), 0);
const kinds = Object.keys(TALL_OLD), variants = [0, 1, 2];
const every = fn => { for (const type of kinds) for (const variant of variants) for (const size of ['least', 'most']) fn(staged(type, variant, size)); };

test('each is as tall from afar as near and as its record says, within its triangles', () => {
  every(place => {
    const near = build(place), far = build(place, true), height = near.record[0].height;
    assert.equal(near.record.length, 1);
    assert.equal(far.record[0].height, height, place.name);
    assert.ok(Math.abs(top(near.faces) - height) < 1.5, `${place.name}: ${top(near.faces).toFixed(1)} m built, ${height} m on record`);
    assert.ok(Math.abs(top(near.faces) - top(far.faces)) < 1.2, `${place.name}: ${top(near.faces).toFixed(1)} m near, ${top(far.faces).toFixed(1)} m from afar`);
    assert.ok(height > 40 && height < 80, `${place.name} is ${height} m`);
    assert.ok(near.named, `${place.name} has no name up`);
    assert.ok(near.lit.length && far.lit.length, `${place.name} is dark at night`);
    assert.ok(near.faces.length < 6300, `${place.name}: ${near.faces.length} triangles`);
    assert.ok(far.faces.length < 1250, `${place.name}: ${far.faces.length} triangles from afar`);
  });
});

test('the far city, which leaves out thin faces and those that look down, keeps each whole to its tip', () => {
  every(place => {
    // (as `stout` in city-far.js has it)
    const kept = build(place, true).faces.filter(({ p: [a, b, c], body }) => {
      const u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], twice = Math.hypot(...n), ys = [a[1], b[1], c[1]];
      const up = -n[1] / twice, longest = Math.max(Math.hypot(...u), Math.hypot(...v), Math.hypot(...c.map((x, k) => x - b[k])));
      return body && up > -.3 && (twice >= .7 * longest || Math.abs(up) < .3 && Math.max(...ys) - Math.min(...ys) >= 2.5);
    }).map(({ p }) => [Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[1]))]), tip = Math.max(...kept.map(([, high]) => high)), holes = [];
    for (let y = 1; y < tip; y += .2) if (!kept.some(([low, high]) => low <= y && high >= y)) holes.push(y.toFixed(1));
    assert.deepEqual(holes, [], `${place.name}: nothing left at these heights`);
    assert.ok(tip > build(place, true).record[0].height * .87, `${place.name}: cut off at ${tip.toFixed(1)} m`);
  });
});

test('each has solids up through its shaft, and none higher than what is drawn', () => {
  every(place => {
    const { faces, solids, record: [{ height }] } = build(place), tall = Math.max(...solids.map(s => s.top).filter(Number.isFinite));
    assert.ok(tall > height * .72 && tall < height, `${place.name}: solid to ${tall.toFixed(1)} m of ${height}`);
    // (what is drawn over the roofs, but for a thin tip or an eave, is within a solid of its height)
    const loose = faces.filter(({ p, body }) => { const y = Math.max(...p.map(q => q[1])), u = (p[0][0] + p[1][0] + p[2][0]) / 3, v = (p[0][2] + p[1][2] + p[2][2]) / 3; return body && y > 12 && y < tall && !solids.some(s => s.top >= y - 9 && insidePolygon({ x: u * .8, y: v }, grown(s.ring, 2.2))); });
    assert.ok(loose.length < faces.length * .05, `${place.name}: ${loose.length} faces stand clear of every solid, as at ${loose[0]?.p[0].map(n => n.toFixed(1))}`);
  });
});
const grown = (ring, by) => { const m = ring.reduce((s, p) => ({ x: s.x + p.x / ring.length, y: s.y + p.y / ring.length }), { x: 0, y: 0 }); return ring.map(p => { const d = Math.hypot(p.x - m.x, p.y - m.y) || 1; return { x: p.x + (p.x - m.x) / d * by, y: p.y + (p.y - m.y) / d * by }; }); };

test('nothing hangs over the lot line on any of the city\'s own sites', () => {
  for (const place of cityPlaces().filter(p => TALL_OLD[p.type])) for (const variant of variants) {
    const f = place.footprint, { faces, solids } = build({ ...place, variant });
    const onLot = (u, v) => insidePolygon({ x: f.centre.x + f.tx * u + f.nx * v, y: f.centre.y + f.ty * u + f.ny * v }, place.polygon);
    const over = faces.filter(({ p }) => p.some(([u, , v]) => !onLot(u, v)));
    assert.equal(over.length, 0, `${place.name} v${variant}: ${over.length} faces over the line, as at ${over[0]?.p[0].map(n => n.toFixed(1))}`);
    assert.ok(solids.every(({ ring }) => ring.every(p => onLot(p.x, p.y))), `${place.name} v${variant}: a solid over the line`);
  }
});

test('no two faces of different colors share a plane', () => {
  const clip = (poly, a, b) => {
    const out = [], side = p => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q); if (sp >= 0) out.push(p); if (sp * sq < 0) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } });
    return out;
  };
  const area = p => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - a[1] * b[0]; }, 0)) / 2, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], minus = (a, b) => a.map((x, k) => x - b[k]);
  for (const distant of [false, true]) every(place => {
    const planes = new Map(), fights = [];
    for (const { p, colour, body } of build(place, distant).faces) {
      if (!body) continue;
      const a = minus(p[1], p[0]), b = minus(p[2], p[0]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], length = Math.hypot(...n);
      assert.ok(length > 1e-6, `${place.name}: an empty face at ${p[0]}`);
      for (let k = 0; k < 3; k++) n[k] /= length;
      const key = [...n.map(x => Math.round(x * 100)), Math.round(dot(n, p[0]) * 40)].join();
      if (!planes.has(key)) planes.set(key, []);
      planes.get(key).push({ p, n, colour });
    }
    for (const list of planes.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const s = list[i], t = list[j];
      if (s.colour === t.colour || dot(s.n, t.n) < .9999 || [0, 1, 2].some(k => Math.abs(dot(s.n, minus(t.p[k], s.p[0]))) > .008)) continue;
      const drop = [0, 1, 2].reduce((m, k) => Math.abs(s.n[k]) > Math.abs(s.n[m]) ? k : m, 0), flat = q => { const r = q.p.map(p => p.filter((_, k) => k !== drop)); return (r[1][0] - r[0][0]) * (r[2][1] - r[0][1]) - (r[1][1] - r[0][1]) * (r[2][0] - r[0][0]) < 0 ? r.reverse() : r; };
      let shared = flat(s); const other = flat(t);
      for (let k = 0; k < 3 && shared.length > 2; k++) shared = clip(shared, other[k], other[(k + 1) % 3]);
      if (shared.length > 2 && area(shared) > .02) fights.push([s.colour, t.colour, s.p[0].map(n => +n.toFixed(1)).join(' ')]);
    }
    assert.deepEqual(fights.slice(0, 4), [], `${place.name}${distant ? ' from afar' : ''}`);
  });
});

// Someone on foot along a line of points [u, v], up steps no higher than one
// can climb (see STEP in walker.js) and under what has room for them: the
// height they get to, or where something stops them
function walk(solids, points) {
  let y = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [[u0, v0], [u1, v1]] = [points[i], points[i + 1]], n = Math.ceil(Math.hypot(u1 - u0, v1 - v0) / .1);
    for (let k = 0; k <= n; k++) {
      const p = { x: u0 + (u1 - u0) * k / n, y: v0 + (v1 - v0) * k / n }, here = solids.filter(s => insidePolygon(p, s.ring)), floor = Math.max(0, ...here.map(s => s.top).filter(top => top <= y + .45));
      const wall = here.find(s => s.top > floor + .45 && !(s.under - G >= floor + 1.9));
      if (wall) return `stopped at ${p.x.toFixed(1)}, ${p.y.toFixed(1)} by something ${wall.top.toFixed(1)} m high`;
      y = floor;
    }
  }
  return y;
}
test('the doors can be walked up to, and the stair by the gate climbs to the wall walk', () => {
  every(place => {
    const { solids, faces } = build(place), { depth: D, width: W, setback } = place.footprint, front = -D / 2;
    if (place.type === 'gate') {
      const door = TALL_OLD.gate.door({ W, variant: place.variant });
      for (const s of solids) assert.ok(!(s.top > .5 && s.under === undefined && insidePolygon({ x: -4.6, y: door - 1 }, s.ring)), `${place.name}: something before the guard's door`);
      // (from the foot of the stair behind the wall to its top, by the tower)
      const steps = solids.filter(s => s.at !== undefined && s.ring.length === 4 && Math.abs(Math.max(...s.ring.map(p => p.x)) - Math.min(...s.ring.map(p => p.x)) - .5) < .01 && s.ring.some(p => p.y > 1.5)), xs = steps.flatMap(s => s.ring.map(p => p.x)), v = 1.83;
      assert.equal(steps.length, 15, `${place.name}: its stair`);
      assert.ok(walk(solids, [[Math.max(...xs) + .6, v], [Math.min(...xs) + .1, v], [Math.min(...xs) + .1, .6]]) > 6, `${place.name}: ${walk(solids, [[Math.max(...xs) + .6, v], [Math.min(...xs) + .1, v], [Math.min(...xs) + .1, .6]])}`);
      return;
    }
    const at = walk(solids, [[0, front - setback - 4.4], [0, front - .45]]);
    assert.ok(Math.abs(at - (place.type === 'church' ? .8 : 0)) < .01, `${place.name}: ${at}`);
    assert.ok(faces.length);
  });
});

// The old gate is a way through its block
const WIDE = 5.5, HIGH = 5.5;
test('the gate leaves a way 5.5 m wide and high from street to street', () => {
  const across = r => r.some(p => p.x > -WIDE / 2) && r.some(p => p.x < WIDE / 2) && (r.some(p => Math.abs(p.x) < WIDE / 2) || Math.min(...r.map(p => p.x)) < 0 && Math.max(...r.map(p => p.x)) > 0);
  const places = [...variants.flatMap(v => ['least', 'most'].map(size => staged('gate', v, size))), ...cityPlaces().filter(p => p.type === 'gate').flatMap(p => variants.map(variant => ({ ...p, variant })))];
  for (const place of places) {
    const { faces, solids, paving } = build(place), f = place.footprint;
    const low = faces.filter(({ p }) => Math.min(...p.map(q => q[1])) < HIGH && Math.max(...p.map(q => q[1])) > .3 && p.every(q => Math.abs(q[0]) < WIDE / 2 - .01));
    assert.deepEqual(low.slice(0, 2).map(t => t.p), [], `${place.name}: something in the way`);
    const shut = solids.filter(s => (s.under === undefined || s.under - G < HIGH) && s.top > .3 && across(s.ring) && Math.max(...s.ring.map(p => p.x)) > -WIDE / 2 + .01 && Math.min(...s.ring.map(p => p.x)) < WIDE / 2 - .01);
    assert.deepEqual(shut.map(s => [s.top, s.under - G, s.ring.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")]), [], `${place.name}: a wall across the way`);
    assert.ok(solids.some(s => s.under - G >= HIGH && s.top > 18), `${place.name}: nothing solid over the arch`);
    // paved from one side of the lot to the other
    const at = (u, v) => ({ x: f.centre.x + f.tx * u + f.nx * v, y: f.centre.y + f.ty * u + f.ny * v });
    for (const u of [-2.6, 0, 2.6]) for (let v = -90; v < 90; v += .5) if (insidePolygon(at(u, v), place.polygon) && [-.3, .3].every(d => insidePolygon(at(u, v + d), place.polygon))) assert.ok(paving.some(({ ring, y }) => y > G + .09 && insidePolygon({ x: u, y: v }, ring)), `${place.name}: bare at ${u}, ${v}`);
  }
});

test('nothing on the pavements stands across the way through the gate', () => {
  const pieces = [], KEPT = new Set(['signal', 'stop', 'yield', 'grass']);
  placeStreetFurniture(navGraph(), CITY.bridges, piece => pieces.push(piece));
  for (const place of cityPlaces().filter(p => p.type === 'gate')) {
    const f = place.footprint, edge = way => { let d = 0; while (d < 160 && insidePolygon({ x: f.centre.x + f.nx * way * d, y: f.centre.y + f.ny * way * d }, place.polygon)) d += .25; return d; };
    const ends = [-edge(-1), edge(1)];
    const across = pieces.filter(piece => { const x = piece.u - f.centre.x, y = piece.s - f.centre.y, u = x * f.tx + y * f.ty, v = x * f.nx + y * f.ny; return !KEPT.has(piece.kind) && !piece.median && Math.abs(u) < 3.2 && (v < ends[0] && v > ends[0] - 7 || v > ends[1] && v < ends[1] + 7); });
    assert.deepEqual(across.map(p => p.kind), [], `${place.name}: across its way`);
  }
});
