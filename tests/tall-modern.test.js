import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TALL_MODERN } from '../src/world/tall-modern.js';
import { buildLandmark } from '../src/world/city-landmarks.js';
import { PAVEMENT_LEVEL as G } from '../src/world/city-route.js';
import { VENUE_SIZE } from '../src/world/landmark-site.js';
import { CITY_PLACES } from '../src/world/city-places.js';
import { Surface } from '../src/world/surface.js';
import { insidePolygon } from '../src/mapgen/polygon-util.js';

// One place of any kind, variant and size on a made-up lot, its axes the
// map's, built into a stand-in chunk that keeps what it is made of: bodies,
// boxes, items and solids. Its middle is (0, 0) and its front looks to -s.
const SETBACK = 6;
function build(type, variant, { distant = false, size = 'most', lift = 0, mark = () => {} } = {}) {
  const [minW, minD, maxW, maxD] = VENUE_SIZE[type], W = size === 'least' ? minW : maxW, D = size === 'least' ? minD : maxD;
  const lot = [[-W / 2 - 3, -D / 2 - SETBACK - 4.5], [W / 2 + 3, -D / 2 - SETBACK - 4.5], [W / 2 + 3, D / 2 + 3], [-W / 2 - 3, D / 2 + 3]].map(([x, y]) => ({ x, y, distanceTo(p) { return Math.hypot(p.x - x, p.y - y); } }));
  const boxes = [], items = [], solids = [], signs = [], trees = [];
  const c = {
    distant, east: 0, start: 0, bodies: new Surface(), materials: new Proxy({}, { get: (_, name) => ({ name }) }), features: { buildings: [], shopLights: [] }, grassAreas: null,
    box(x, y, s, w, h, d, colour, kind = 'solid', yaw = 0) { const b = { x, y, s, w, h, d, colour, kind, yaw }; boxes.push(b); mark(12); return b; },
    item(key, geometry, material, p, scale = [1, 1, 1], colour) { const item = { key, geometry, p, scale, colour }; items.push(item); mark((geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3); return item; },
    prop() { return distant ? null : {}; }, polygon() {}, tree(x, s) { trees.push({ x, s }); }, post(x, s, r) { solids.push({ x, s, r }); }, knockable() {}, parkedCar() { return {}; }, fountain() {},
    signFace(key, sign, x, y, s, yaw, w, h) { signs.push({ x, y, s, w, h }); }, standingSign(sign, x, s) { signs.push({ x, s }); },
    polygonSolid(points, top) { if (distant) return null; const made = { points: points.map(([x, y]) => ({ x, y })), top }; solids.push(made); return made; },
    solid(x, s, w, d) { if (distant) return null; const made = { x, s, w, d }; solids.push(made); return made; },
    rigid(x, s, fn) { return fn(); },
  };
  const footprint = { centre: { x: 0, y: 0 }, width: W, depth: D, setback: SETBACK, tx: 1, ty: 0, nx: 0, ny: 1, paved: false, front: { x: 0, y: -D / 2 } };
  const place = { type, variant, name: type, id: 'test', footprint, polygon: lot, color: CITY_PLACES[type].color, s: lift, u: lift };
  assert.equal(buildLandmark(c, { polygon: lot, seed: 4242 }, place), true);
  const p = c.bodies.positions;
  const triangles = p.length / 9 + boxes.length * 12 + items.reduce((n, { geometry: g }) => n + (g.index ? g.index.count : g.attributes.position.count) / 3, 0);
  return { W, D, lot, boxes, items, solids, signs, trees, positions: p, normals: c.bodies.normals, colours: c.bodies.colors, triangles, buildings: c.features.buildings };
}
const topOf = made => { let top = -Infinity; for (let i = 1; i < made.positions.length; i += 3) top = Math.max(top, made.positions[i]); for (const b of made.boxes) top = Math.max(top, b.y + b.h / 2); return top; };
const every = fn => {
  const wrong = [];
  for (const type of Object.keys(TALL_MODERN)) for (let variant = 0; variant < 3; variant++) for (const size of ['most', 'least']) {
    try { fn(type, variant, size, `${type} ${variant} (${size})`); } catch (error) { if (error.code !== 'ERR_ASSERTION') throw error; wrong.push(`${error.message.split('\n')[0]} ${error.actual?.length ? JSON.stringify(error.actual) : ''}`); }
  }
  assert.deepEqual(wrong, []);
};

test('each variant builds near and from afar, as tall as it says and the same height both ways', () => {
  every((type, variant, size, name) => {
    const near = build(type, variant, { size }), far = build(type, variant, { size, distant: true });
    const [{ height }] = near.buildings, top = topOf(near) - G;
    assert.equal(near.buildings.length, 1, name); assert.equal(far.buildings[0].height, height, name);
    assert.ok(Math.abs(top - height) < 1.6, `${name}: ${top.toFixed(1)} m of building, ${height} m on record`);
    assert.ok(Math.abs(topOf(far) - G - top) < 1, `${name}: ${top.toFixed(1)} m near and ${(topOf(far) - G).toFixed(1)} m from afar`);
    assert.ok(height <= 80, `${name} is ${height} m tall`);
    assert.equal(near.signs.length > 0, true, `${name} has no name`);
  });
});

const inRing = (points, x, y) => { let inside = 0; points.forEach((a, i) => { const b = points[(i + 1) % points.length]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside ^= 1; }); return Boolean(inside); };

test('what stands is solid as high as it goes, and open where it is raised off the ground', () => {
  every((type, variant, size, name) => {
    const near = build(type, variant, { size }), tall = near.solids.filter(solid => solid.points);
    assert.ok(Math.abs(Math.max(...tall.map(solid => solid.top)) - G - near.buildings[0].height) < 1.2, `${name}: its solids stop short of its top`);
    for (const solid of tall) assert.ok(solid.under === undefined || solid.under < solid.top, `${name}: a solid from ${solid.under} up to ${solid.top}`);
    // (every big face of a wall over 4 m up is a solid's as high as that, a little to spare for sills and parapets)
    const p = near.positions, n = near.normals, open = [];
    for (let i = 0; i < p.length; i += 9) {
      const x = (p[i] + p[i + 3] + p[i + 6]) / 3, y = (p[i + 1] + p[i + 4] + p[i + 7]) / 3, s = -(p[i + 2] + p[i + 5] + p[i + 8]) / 3,
        [ux, uy, uz, vx, vy, vz] = [3, 4, 5, 6, 7, 8].map(k => p[i + k] - p[i + k % 3]), area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2, longest = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz));
      if (y < G + 4 || Math.abs(n[i + 1]) > .3 || area < 4 || area * 2 / longest < .8) continue;
      if (!tall.some(solid => (solid.ridge ?? solid.top) > y - .8 && (solid.under ?? -Infinity) < y + .8 && [-.5, .15, .5, .9].some(deep => inRing(solid.points, x - n[i] * deep, s + n[i + 2] * deep)))) open.push([x, y - G, s].map(v => +v.toFixed(1)));
    }
    assert.deepEqual(open.slice(0, 6), [], `${name}: ${open.length} walls with nothing solid behind them (where)`);
  });
});

test('nothing hangs over the lot line, and doors and windows are clear of the way in', () => {
  every((type, variant, size, name) => {
    const { positions: p, boxes, lot, W, D, solids } = build(type, variant, { size });
    const [a, , b] = lot;
    for (let i = 0; i < p.length; i += 3) assert.ok(p[i] > a.x && p[i] < b.x && -p[i + 2] > a.y && -p[i + 2] < b.y, `${name} reaches over its lot at ${p[i].toFixed(1)}, ${(-p[i + 2]).toFixed(1)}`);
    // Its front door: a pane from the ground up on the middle of the front, nothing solid for 2 m before it
    const doors = boxes.filter(box => box.kind === 'glass' && Math.abs(box.x) < .01 && box.w >= 2.8 && box.y - box.h / 2 < G + .35 && box.s < 0), door = doors.sort((s, t) => s.s - t.s)[0];
    assert.ok(door, `${name} has no front door`);
    assert.ok(door.s > -D / 2 - 1.8, `${name}: its door stands ${(-D / 2 - door.s).toFixed(1)} m out from its front`);
    for (const solid of solids) if (solid.points && solid.top > G + .5 && (solid.under ?? -Infinity) < G + 2.2) for (const out of [.6, 1.2, 1.8]) for (const x of [-.9, 0, .9]) assert.ok(!inRing(solid.points, x, door.s - out), `${name}: something stands ${out} m before its door (${solid.top - G} m high)`);
    assert.ok(W >= VENUE_SIZE[type][0]);
  });
});

test('every pane looks out: none is behind a wall or turned to face one', () => {
  every((type, variant, size, name) => {
    // (a viewing tower's gallery is solid out to its rail, and on the least site roofs crowd each other)
    if (type === 'lookout' || size === 'least') return;
    const { boxes, solids } = build(type, variant, { size }), buried = [];
    for (const pane of boxes) {
      if (pane.kind !== 'glass' && pane.kind !== 'lit') continue;
      // (a lamp has no front)
      if (pane.w === pane.d) continue;
      const x = pane.x + Math.sin(pane.yaw) * .95, s = pane.s - Math.cos(pane.yaw) * .95;
      if (solids.some(solid => solid.points && solid.top > pane.y && (solid.under ?? -Infinity) < pane.y && inRing(solid.points, x, s))) buried.push([pane.x, pane.y - G, pane.s].map(v => +v.toFixed(1)));
    }
    assert.deepEqual(buried.slice(0, 6), [], `${name}: ${buried.length} panes behind something solid (where)`);
  });
});

test('a budget for each: a tower\'s worth near, a silhouette from afar', () => {
  const most = { lookout: [3800, 1000], radio: [4200, 1200], emporium: [9700, 1550] };
  every((type, variant, size, name) => {
    const near = build(type, variant, { size }).triangles, far = build(type, variant, { size, distant: true }).triangles;
    assert.ok(near <= most[type][0], `${name}: ${near} triangles near`); assert.ok(far <= most[type][1], `${name}: ${far} triangles from afar`);
  });
});

// Every face drawn, its bodies' and its boxes', as { points, n, colour }
function faces({ positions: p, normals: n, colours, boxes }) {
  const list = [];
  for (let i = 0; i < p.length; i += 9) list.push({ points: [0, 3, 6].map(k => [p[i + k], p[i + k + 1], p[i + k + 2]]), n: [n[i], n[i + 1], n[i + 2]], colour: `${colours[i].toFixed(3)} ${colours[i + 1].toFixed(3)} ${colours[i + 2].toFixed(3)}` });
  for (const b of boxes) {
    const cos = Math.cos(b.yaw), sin = Math.sin(b.yaw), at = ([x, y, z]) => [b.x + cos * x * b.w / 2 + sin * z * b.d / 2, b.y + y * b.h / 2, -b.s - sin * x * b.w / 2 + cos * z * b.d / 2];
    for (const [axis, side] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
      const [i, j] = [0, 1, 2].filter(k => k !== axis), corner = (a, c) => { const v = [0, 0, 0]; v[axis] = side; v[i] = a; v[j] = c; return at(v); }, unit = [0, 0, 0]; unit[axis] = side;
      const normal = [cos * unit[0] + sin * unit[2], unit[1], -sin * unit[0] + cos * unit[2]], [a, c, d, e] = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      const tint = new THREE.Color(b.colour), colour = [tint.r, tint.g, tint.b].map(v => v.toFixed(3)).join(' ');
      list.push({ points: [a, c, d], n: normal, colour }, { points: [a, d, e], n: normal, colour });
    }
  }
  return list;
}
// How much two triangles in one plane lie over each other
function overlap(a, b) {
  const n = a.n, drop = [0, 1, 2].sort((i, j) => Math.abs(n[j]) - Math.abs(n[i]))[0], flat = q => q.filter((_, k) => k !== drop), scale = 1 / Math.abs(n[drop]);
  const area = r => r.reduce((sum, q, i) => { const t = r[(i + 1) % r.length]; return sum + q[0] * t[1] - t[0] * q[1]; }, 0) / 2, ccw = r => area(r) < 0 ? r.slice().reverse() : r;
  let shape = ccw(a.points.map(flat));
  const clip = ccw(b.points.map(flat));
  for (let i = 0; i < 3 && shape.length; i++) {
    const [s, t] = [clip[i], clip[(i + 1) % 3]], inside = q => (t[0] - s[0]) * (q[1] - s[1]) - (t[1] - s[1]) * (q[0] - s[0]), out = [];
    shape.forEach((q, k) => { const r = shape[(k + 1) % shape.length], dq = inside(q), dr = inside(r); if (dq >= 0) out.push(q); if (dq * dr < 0) out.push([0, 1].map(m => q[m] + (r[m] - q[m]) * dq / (dq - dr))); });
    shape = out;
  }
  return shape.length < 3 ? 0 : Math.abs(area(shape)) * scale;
}
test('its faces are whole, and none lies in one plane with another of a different color', () => {
  every((type, variant, size, name) => {
    const list = faces(build(type, variant, { size })), planes = new Map(), fights = [];
    for (const face of list) {
      // (what stands on the ground is not seen from beneath)
      if (face.n[1] < -.9 && face.points[0][1] < G + .05) continue;
      assert.ok(Math.abs(Math.hypot(...face.n) - 1) < 1e-6 && face.points.flat().every(Number.isFinite), `${name}: an empty face`);
      const d = face.n.reduce((sum, v, k) => sum + v * face.points[0][k], 0), at = Math.round(d * 100);
      face.d = d;
      const key = k => `${face.n.map(v => Math.round(v * 200)).join()} ${k}`;
      for (const k of [at - 1, at, at + 1]) for (const other of planes.get(key(k)) ?? []) {
        if (other.colour === face.colour || Math.abs(other.d - d) > .008 || face.n.reduce((sum, v, m) => sum + v * other.n[m], 0) < .9999) continue;
        const shared = overlap(face, other);
        if (shared > .02) fights.push(`${face.points[0].map(v => v.toFixed(1))} ${face.colour} / ${other.colour}: ${shared.toFixed(2)} m2`);
      }
      if (!planes.has(key(at))) planes.set(key(at), []);
      planes.get(key(at)).push(face);
    }
    assert.deepEqual(fights.slice(0, 6), [], `${name}: ${fights.length} pairs of faces in one plane`);
  });
});

test('the rail round an open deck stops someone on foot, and a helicopter still sets down inside it', () => {
  for (const [variant, deck, reach] of [[0, 60.7, 6.05], [2, 55.6, 7.9]]) for (const size of ['most', 'least']) {
    const { solids } = build('lookout', variant, { size }), rails = solids.filter(solid => solid.points && Math.abs(solid.under - G - deck) < .01 && solid.points.length === 4);
    // (over a step on foot, see Walker, and under what the skids and a tail clear, see Helicopter)
    for (const rail of rails) assert.ok(rail.top - rail.under > .5 && rail.top - rail.under < .7 && rail.clutter, `${size}: a rail ${(rail.top - rail.under).toFixed(2)} m high`);
    for (let a = 0; a < Math.PI * 2; a += .05) assert.ok(Array.from({ length: 40 }, (_, k) => reach - .4 + k * .012).some(r => rails.some(rail => inRing(rail.points, Math.cos(a) * r, Math.sin(a) * r))), `lookout ${variant} (${size}): a gap in the rail at ${a.toFixed(2)}`);
  }
});
