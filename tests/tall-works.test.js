import test from 'node:test';
import assert from 'node:assert/strict';
import { cityPlaces } from '../src/city-exploration.js';
import { buildLandmark } from '../src/world/city-landmarks.js';
import { Surface } from '../src/world/surface.js';
import { VENUE_SIZE } from '../src/world/landmark-site.js';
import { insidePolygon } from '../src/mapgen/polygon-util.js';
import { PAVEMENT_LEVEL as G } from '../src/world/city-route.js';
import { TALL_WORKS, ballDrop } from '../src/world/tall-works.js';

const TYPES = Object.keys(TALL_WORKS), VARIANTS = [0, 1, 2];
// A city's own place of a kind, in any variant, on its own footprint or
// (`least`) the smallest the kind takes
function placeOf(type, variant, least = false) {
  const place = cityPlaces().find(p => p.type === type);
  if (!place) return null;
  const f = place.footprint, [w, d] = VENUE_SIZE[type];
  if (!least) return { ...place, variant };
  const into = -f.depth / 2 + d / 2;
  return { ...place, variant, footprint: { ...f, width: w, depth: d, centre: { x: f.centre.x + f.nx * into, y: f.centre.y + f.ny * into } } };
}
// Only the building, without its grounds, on a stand-in chunk that keeps its
// boxes, panes, signs and solids. Points come back in the building's own
// axes: [along the street, up from the pavement, into the lot].
function built(place, distant = false) {
  const boxes = [], panes = [], solids = [], signs = [], f = place.footprint, kind = TALL_WORKS[place.type];
  const c = {
    east: 0, start: 0, distant, bodies: new Surface(), materials: { solid: {}, glass: {}, lit: {}, props: {}, clock: {} }, features: { buildings: [], shopLights: [] }, grassAreas: null, live: false,
    box(x, y, s, w, h, d, colour, material = 'solid', yaw = 0) { if (this.live) boxes.push({ x, y, s, w, h, d, yaw, material }); return {}; },
    item(key, geometry, material, p, scale, colour) { if (this.live) panes.push({ key, y: p[1] - G, h: scale[1], colour }); return {}; },
    signFace(key, sign, x, y) { if (this.live) signs.push(y - G); }, polygonSolid(points, top) { const solid = { points: points.map(([x, y]) => ({ x, y })), top }; if (this.live) solids.push(solid); return solid; },
    solid(x, s, w, d) { const solid = { w, d }; if (this.live) solids.push(solid); return solid; },
    prop: () => null, polygon() {}, tree() {}, post() {}, standingSign() {}, parkedCar() {}, knockable() {}, fountain() {}, rigid: (x, s, fn) => fn(),
  };
  const build = kind.build;
  let ground = 0;
  kind.build = function* (kit) { ground = c.bodies.size / 9; c.live = true; yield* build.call(kind, kit); };
  try { buildLandmark(c, { polygon: place.polygon, seed: 77 }, place); } finally { kind.build = build; }
  const local = (x, y, s) => { const dx = x - f.centre.x, ds = s - f.centre.y; return [dx * f.tx + ds * f.ty, y - G, dx * f.nx + ds * f.ny]; };
  const p = c.bodies.positions, triangles = [];
  for (let t = ground; t < p.length / 9; t++) triangles.push([0, 3, 6].map(k => local(p[t * 9 + k], p[t * 9 + k + 1], -p[t * 9 + k + 2])));
  for (const { x, y, s, w, h, d, yaw } of boxes) {
    const at = (a, b, k) => { const cos = Math.cos(yaw), sin = Math.sin(yaw), X = a * w / 2, Z = k * d / 2; return local(x + X * cos + Z * sin, y + b * h / 2, s + X * sin - Z * cos); };
    for (const [n, u, v] of [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]]]) for (const side of [-1, 1]) {
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => at(...[0, 1, 2].map(k => side * n[k] + i * u[k] + j * side * v[k])));
      triangles.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]);
    }
  }
  return { triangles, faces: triangles.length + (distant ? panes.length * 2 : 0), panes, boxes, signs, local,
    solids: solids.map(s => ({ ...s, ring: s.points?.map(q => { const [u, , v] = local(q.x, 0, q.y); return { x: u, y: v }; }), top: (s.ridge ?? s.top) - G, under: s.under === undefined ? undefined : s.under - G })), height: c.features.buildings[0].height };
}
const each = check => { for (const type of TYPES) for (const variant of VARIANTS) for (const least of [false, true]) { const place = placeOf(type, variant, least); if (place) check(place, `${place.type} ${variant}${least ? ', least footprint' : ''}`); } };

test('the works are as tall from afar as near, within their triangles, with their name and a door to the ground', () => {
  each((place, name) => {
    const near = built(place), far = built(place, true);
    assert.equal(near.height, far.height, `${name}: another height from afar`);
    assert.ok(near.height > 34 && near.height < 80, `${name}: ${near.height} m tall`);
    for (const [made, what] of [[near, 'near'], [far, 'far']]) {
      const top = Math.max(...made.triangles.flat().map(p => p[1]));
      assert.ok(top > made.height - .7 && top < made.height + 2.6, `${name}, ${what}: drawn to ${top.toFixed(1)} m of ${made.height.toFixed(1)}`);
    }
    assert.ok(near.faces < 6200, `${name}: ${near.faces} triangles near`);
    assert.ok(far.faces < 900, `${name}: ${far.faces} triangles from afar`);
    assert.equal(near.signs.length, 1, `${name}: its name`);
    assert.ok(near.signs[0] > 3 && near.signs[0] < 9, `${name}: its name is ${near.signs[0]} m up`);
    const doors = near.boxes.filter(b => b.material === 'glass' && b.h > 2.6 && b.y - b.h / 2 - G < .12);
    assert.ok(doors.length >= 1, `${name}: no door to the ground`);
  });
});

test('the works keep to their footprint and their lot', () => {
  each((place, name) => {
    const f = place.footprint, { triangles, solids } = built(place), lot = place.polygon;
    for (const p of triangles.flat()) {
      assert.ok(Math.abs(p[0]) < f.width / 2 + .3, `${name}: ${p.map(x => x.toFixed(1))} is out at its side`);
      // (a canopy and an old machine stand out on the forecourt)
      assert.ok(p[2] < f.depth / 2 + .3 && p[2] > -f.depth / 2 - (p[1] < 5 ? 8 : .3), `${name}: ${p.map(x => x.toFixed(1))} is out at its front or back`);
      const x = f.centre.x + f.tx * p[0] + f.nx * p[2], y = f.centre.y + f.ty * p[0] + f.ny * p[2];
      assert.ok(insidePolygon({ x, y }, lot), `${name}: ${p.map(v => v.toFixed(1))} is off its lot`);
    }
    for (const { ring } of solids) if (ring) for (const p of ring) assert.ok(Math.abs(p.x) < f.width / 2 + .3 && Math.abs(p.y) < f.depth / 2 + .5 || p.y < 0, `${name}: a solid stands out of it`);
  });
});

test('what is solid reaches the tops, and nobody is kept from the door', () => {
  each((place, name) => {
    const { triangles, solids, height, boxes, local } = built(place), over = (u, v, y) => solids.filter(s => s.ring && insidePolygon({ x: u, y: v }, s.ring) && s.top > y && !(s.under > y));
    assert.ok(Math.max(...solids.filter(s => s.ring).map(s => s.top)) > height - 7, `${name}: open air over ${Math.max(...solids.filter(s => s.ring).map(s => s.top))} m`);
    // Whatever stands up broad and high is solid where it is drawn: the middle of each big face, a step in from it
    let open = 0, faces = 0;
    for (const [a, b, d] of triangles) {
      const e = b.map((x, k) => x - a[k]), g = d.map((x, k) => x - a[k]), n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], area = Math.hypot(...n);
      if (area < 12 || Math.abs(n[1]) > area * .3 || Math.max(a[1], b[1], d[1]) - Math.min(a[1], b[1], d[1]) < 2.2) continue;
      const m = [0, 1, 2].map(k => (a[k] + b[k] + d[k]) / 3), l = Math.hypot(n[0], n[2]);
      // (either side of it: the winding is another test's)
      faces++;
      if (![-.6, .6].some(k => over(m[0] + n[0] / l * k, m[2] + n[2] / l * k, m[1]).length)) open++;
    }
    assert.ok(faces > 4 && open <= faces * .04, `${name}: ${open} of ${faces} big faces are not solid`);
    // Up the forecourt to the door
    const door = boxes.find(b => b.material === 'glass' && b.h > 2.6 && b.y - b.h / 2 - G < .12), [u, , v] = local(door.x, 0, door.s);
    for (let out = .7; out < 3; out += .3) for (const s of [-.5, 0, .5]) assert.equal(over(u + s, v - out, .5).length, 0, `${name}: something stands ${out.toFixed(1)} m before its door`);
  });
});

// Rays at the building from all round: the first face met looks back at the
// eye, or there is a gap to see in through
test('the works are closed from every side', () => {
  each((place, name) => {
    if (place.footprint.width === VENUE_SIZE[place.type][0]) return;
    const { triangles, height } = built(place), { width: W, depth: D } = place.footprint;
    const faces = triangles.map(([a, d, b]) => { const e = b.map((x, k) => x - a[k]), g = d.map((x, k) => x - a[k]); return { a, e, g, n: [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]] }; });
    let seed = 11, met = 0, backs = 0;
    const next = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 500; i++) {
      const angle = next() * Math.PI * 2, r = Math.max(W, D) * (.65 + next()), p = [Math.cos(angle) * r, i % 2 ? 1.7 : next() * height * 1.4, Math.sin(angle) * r], d = [(next() - .5) * W, next() * height, (next() - .5) * D].map((x, k) => x - p[k]);
      let best = Infinity, facing = true;
      for (const { a, e, g, n } of faces) {
        const px = d[1] * g[2] - d[2] * g[1], py = d[2] * g[0] - d[0] * g[2], pz = d[0] * g[1] - d[1] * g[0], det = e[0] * px + e[1] * py + e[2] * pz;
        if (Math.abs(det) < 1e-9) continue;
        const sx = p[0] - a[0], sy = p[1] - a[1], sz = p[2] - a[2], u = (sx * px + sy * py + sz * pz) / det;
        if (u < 0 || u > 1) continue;
        const qx = sy * e[2] - sz * e[1], qy = sz * e[0] - sx * e[2], qz = sx * e[1] - sy * e[0], w = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
        if (w < 0 || u + w > 1) continue;
        const k = (g[0] * qx + g[1] * qy + g[2] * qz) / det;
        if (k < 1e-6 || k > best + 4e-5) continue;
        // (thin iron is two faces back to back, one of them for each side)
        const toward = n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < 0;
        if (k < best - 4e-5) { best = k; facing = toward; } else facing ||= toward;
      }
      if (best < Infinity) { met++; if (!facing) backs++; }
    }
    assert.ok(met > 120, `${name}: ${met} rays meet it`);
    assert.ok(backs <= 2, `${name}: ${backs} of ${met} rays see the back of a face`);
  });
});

test('a gasholder is flown through between its girders, and its drum stands at its own height', () => {
  for (const variant of [0, 1]) {
    const place = placeOf('gasholder', variant), { solids } = built(place), girders = solids.filter(s => s.under !== undefined && !s.clutter && s.top - s.under < 2 && s.top > 8);
    const levels = [...new Set(girders.map(s => s.top.toFixed(2)))];
    assert.equal(levels.length, 3, `three rings of girders: ${levels}`);
    for (const ring of girders) assert.ok(!girders.some(s => s !== ring && s.top < ring.under && s.top > ring.under - 8), 'the rings leave room between them');
  }
});

test('the time ball rests at the top, drops quickly and is wound back up', () => {
  assert.equal(ballDrop(0), 0); assert.equal(ballDrop(40), 0);
  const samples = Array.from({ length: 1401 }, (_, i) => ballDrop(i * .05)), most = Math.max(...samples);
  assert.ok(most > 6, `it falls ${most} m`);
  const fallen = samples.findIndex(d => d > most - 1e-6), left = samples.findIndex(d => d > 0);
  assert.ok((fallen - left) * .05 < 1.5, 'the fall takes a moment');
  for (let i = 1; i < samples.length; i++) assert.ok(Math.abs(samples[i] - samples[i - 1]) < .65, `it jumps at ${i * .05} s`);
  assert.ok(ballDrop(69.99) < .01 && ballDrop(-1) < .1, 'it is back at the top as the next round begins');
});
