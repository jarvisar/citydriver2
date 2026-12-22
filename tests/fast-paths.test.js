import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import Vector from '../src/mapgen/vector.js';
import Tensor from '../src/mapgen/tensor.js';
import { Grid } from '../src/mapgen/basis-field.js';
import { RoadIndex } from '../src/mapgen/road-index.js';
import { deepestPoint } from '../src/mapgen/park-paths.js';
import { mulberry32 } from '../src/mapgen/random.js';
import { insidePolygon, insideIndexed, polygonBounds, calcPolygonArea, offsetPolygon, distanceToPolyline } from '../src/mapgen/polygon-util.js';
import { intersection, region, regionNear } from '../src/mapgen/booleans.js';
import Graph from '../src/mapgen/graph.js';
import { Surface, setColor } from '../src/world/surface.js';
import { CITY } from '../src/world/city.js';
import { wallHasOutlook } from '../src/world/city-buildings.js';
import { navGraph } from '../src/world/nav-graph.js';
import { boundInstances } from '../src/world/citydriver-world.js';
import { turnPath, turnPathSteps, bendSpeed, isLink } from '../src/world/lane-paths.js';

// The city is built through a few shortcuts: indexes, caches and early
// exits. Each must give exactly the answer of the plain computation it
// stands in for, which the same city for the same seed depends on.

// A jagged ring of n points, with runs of level edges and repeated heights
const jaggedRing = (n, random) => Array.from({ length: n }, (_, i) => {
  const angle = i / n * Math.PI * 2, radius = 200 + random() * 150 * (i % 7 === 0 ? 0 : 1);
  return new Vector(Math.round(Math.cos(angle) * radius), i % 5 === 0 ? Math.round(Math.sin(angle) * 20) * 10 : Math.sin(angle) * radius);
});

test('a banded ring answers insidePolygon\'s way for every point, on its edges and corners too', () => {
  const random = mulberry32(7);
  for (const n of [12, 48, 300, 1500]) {
    const ring = jaggedRing(n, random), b = polygonBounds(ring), points = [];
    for (let k = 0; k < 4000; k++) points.push({ x: b.minX - 20 + random() * (b.maxX - b.minX + 40), y: b.minY - 20 + random() * (b.maxY - b.minY + 40) });
    for (let i = 0; i < n; i++) {
      const p = ring[i], q = ring[(i + 1) % n];
      points.push(p, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, { x: p.x - 1, y: p.y }, { x: p.x + 1e-9, y: q.y });
    }
    points.push({ x: 0, y: b.minY }, { x: 0, y: b.maxY }, { x: 0, y: NaN }, { x: NaN, y: 0 });
    for (const p of points) assert.equal(insideIndexed(p, ring), insidePolygon(p, ring), `${n} points, (${p.x}, ${p.y})`);
  }
});

test('the road index visits every segment within reach once, however its queries nest', () => {
  const random = mulberry32(11), roads = [];
  for (let r = 0; r < 60; r++) {
    const points = [new Vector(random() * 800 - 400, random() * 800 - 400)];
    for (let i = 0; i < 12; i++) points.push(points.at(-1).clone().add(new Vector(random() * 60 - 30, random() * 60 - 30)));
    roads.push({ points });
  }
  const index = new RoadIndex(roads);
  // (every segment, by the index's own distance)
  const within = (x, y, radius) => index.segments.map(segment => {
    let t = ((x - segment.ax) * segment.dx + (y - segment.ay) * segment.dy) / (segment.length * segment.length);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return [segment, Math.hypot(x - segment.ax - segment.dx * t, y - segment.ay - segment.dy * t)];
  }).filter(([, distance]) => distance <= radius);
  const visits = (x, y, radius, inner = null) => {
    const seen = [];
    index.each(x, y, radius, (segment, distance) => { seen.push([segment, distance]); inner?.(); });
    return seen;
  };
  for (let k = 0; k < 300; k++) {
    const x = random() * 900 - 450, y = random() * 900 - 450, radius = 5 + random() * 60, expected = within(x, y, radius);
    const plain = visits(x, y, radius);
    assert.equal(new Set(plain.map(([segment]) => segment)).size, plain.length, 'no segment twice');
    assert.deepEqual(new Map(plain), new Map(expected));
    // (a query inside a visit leaves the outer one's answer as it was)
    const nested = visits(x, y, radius, () => assert.deepEqual(new Map(visits(y, x, radius)), new Map(within(y, x, radius))));
    assert.deepEqual(nested, plain);
  }
  // A segment exactly the radius away is within it
  const level = new RoadIndex([{ points: [new Vector(0, 0), new Vector(10, 0)] }]);
  let found = 0;
  level.each(5, 7, 7, () => found++);
  assert.equal(found, 1);
});

// Surface as it was, face by face into plain arrays
function plainSurface(faces) {
  const positions = [], normals = [], colors = [], color = new THREE.Color();
  for (const [ax, ay, az, bx, by, bz, cx, cy, cz, value] of faces) {
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1; nx /= length; ny /= length; nz /= length;
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    const { r, g, b } = color.set(value);
    for (let i = 0; i < 3; i++) { normals.push(nx, ny, nz); colors.push(r, g, b); }
  }
  return { positions, normals, colors };
}

test('a surface kept in blocks builds and tiles the same faces as one kept face by face', () => {
  const random = mulberry32(5), palette = ['#6f6c64', '#a4a69b', 0x839b9e, new THREE.Color(.2, .4, .6), 'rgb(120, 90, 60)'], faces = [];
  for (let k = 0; k < 70000; k++) {
    const x = random() * 3000 - 1500, z = random() * 3000 - 1500, size = random() < .02 ? 200 : 3;
    faces.push([x, random() * 20, z, x + random() * size, random() * 20, z + random() * size, x - random() * size, random() * 20, z + random() * size, palette[k % palette.length]]);
  }
  const surface = new Surface();
  for (const face of faces) surface.face(...face);
  const plain = plainSurface(faces), built = surface.build();
  assert.deepEqual(built.attributes.position.array, new Float32Array(plain.positions));
  assert.deepEqual(built.attributes.normal.array, new Float32Array(plain.normals));
  assert.deepEqual(built.attributes.color.array, new Float32Array(plain.colors));
  // The tiles: each face goes by where its middle falls, a wide one with the wide
  const size = 480, tiles = new Map(), wide = [];
  for (let face = 0; face < faces.length; face++) {
    const p = plain.positions, o = face * 9, xs = [p[o], p[o + 3], p[o + 6]], zs = [p[o + 2], p[o + 5], p[o + 8]];
    if (Math.max(...xs) - Math.min(...xs) > size / 4 || Math.max(...zs) - Math.min(...zs) > size / 4) { wide.push(face); continue; }
    const key = `${Math.floor((xs[0] + xs[1] + xs[2]) / 3 / size)},${Math.floor((zs[0] + zs[1] + zs[2]) / 3 / size)}`;
    if (!tiles.has(key)) tiles.set(key, []);
    tiles.get(key).push(face);
  }
  const expected = [...tiles.values(), wide].filter(list => list.length), made = surface.tiles(size);
  assert.equal(made.length, expected.length);
  made.forEach((geometry, t) => {
    for (const [name, values] of [['position', plain.positions], ['normal', plain.normals], ['color', plain.colors]]) {
      assert.deepEqual(geometry.attributes[name].array, new Float32Array(expected[t].flatMap(face => values.slice(face * 9, face * 9 + 9))), `${name} of tile ${t}`);
    }
  });
});

test('setColor sets what Color.set would, and leaves the color be for a string it can\'t read', () => {
  for (const value of ['#abc', '#a1b2c3', 'red', 'rgb(10, 20, 30)', 'hsl(120, 50%, 40%)', 0x336699, new THREE.Color(.1, .2, .3)]) {
    for (let twice = 0; twice < 2; twice++) assert.deepEqual(setColor(new THREE.Color(), value).toArray(), new THREE.Color().set(value).toArray(), String(value));
  }
  const warn = console.warn;
  console.warn = () => {};
  try {
    for (let twice = 0; twice < 2; twice++) assert.deepEqual(setColor(new THREE.Color(.5, .25, .125), 'no such colour').toArray(), [.5, .25, .125]);
  } finally { console.warn = warn; }
});

// deepestPoint as it was: every point inside measured against every edge
function deepestPlain(polygon) {
  const edgeDistance = p => {
    let best = Infinity;
    for (let i = 0, n = polygon.length; i < n; i++) {
      const a = polygon[i], b = polygon[(i + 1) % n], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
      best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t));
    }
    return best;
  };
  const b = polygonBounds(polygon);
  let best = null, bestDistance = -1, cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2, w = b.maxX - b.minX, h = b.maxY - b.minY;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i <= 18; i++) for (let j = 0; j <= 18; j++) {
      const p = new Vector(cx - w / 2 + w * i / 18, cy - h / 2 + h * j / 18);
      if (!insidePolygon(p, polygon)) continue;
      const d = edgeDistance(p);
      if (d > bestDistance) { bestDistance = d; best = p; }
    }
    if (!best) break;
    cx = best.x; cy = best.y; w /= 5; h /= 5;
  }
  return best ? { point: best, distance: bestDistance } : null;
}

test('the deepest point of a block is the one a search of every edge finds', () => {
  const random = mulberry32(3), shapes = [jaggedRing(40, random), jaggedRing(200, random), [new Vector(0, 0), new Vector(90, 0), new Vector(90, 20), new Vector(20, 20), new Vector(20, 70), new Vector(0, 70)]];
  shapes.push(...CITY.blocks.slice(0, 120).map(block => block.polygon));
  for (const shape of shapes) assert.deepEqual(deepestPoint(shape), deepestPlain(shape));
});

test('a wall looks out over its lot the same as by the booleans alone', () => {
  // wallHasOutlook as it was
  const plain = (ring, i, neighbours) => {
    const a = ring[i], b = ring[(i + 1) % ring.length], length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 3.2) return false;
    const tx = (b.x - a.x) / length, ty = (b.y - a.y) / length, at = (along, out) => ({ x: a.x + tx * along + ty * out, y: a.y + ty * along - tx * out });
    const strip = [at(.6, .05), at(length - .6, .05), at(length - .6, 3), at(.6, 3)], bounds = polygonBounds(strip);
    return [ring, ...neighbours].every(polygon => {
      const other = polygonBounds(polygon);
      if (other.maxX < bounds.minX || other.minX > bounds.maxX || other.maxY < bounds.minY || other.minY > bounds.maxY) return true;
      return !intersection([strip], [polygon]).some(piece => calcPolygonArea(piece.outer) > .01);
    });
  };
  const byBlock = new Map();
  CITY.lots.forEach((lot, index) => { const block = CITY.lotBlocks[index]; if (!byBlock.has(block)) byBlock.set(block, []); byBlock.get(block).push(lot); });
  let walls = 0, open = 0;
  for (const lots of [...byBlock.values()].slice(0, 40)) {
    for (const lot of lots) {
      const neighbours = lots.filter(other => other !== lot);
      // (the lot itself, its edges against its neighbors, and a footprint stepped in from it)
      for (const ring of [lot, offsetPolygon(lot, -1.5)].filter(ring => ring.length >= 3)) {
        for (let i = 0; i < ring.length; i++) { const has = wallHasOutlook(ring, i, neighbours); assert.equal(has, plain(ring, i, neighbours)); walls++; open += has; }
      }
    }
  }
  assert.ok(walls > 500 && open > 0 && open < walls, `${open} of ${walls} walls look out`);
});

test('a tensor\'s angle, worked out when first asked for, is the one it had when made', () => {
  const random = mulberry32(9);
  for (let k = 0; k < 200; k++) {
    const r = random() < .1 ? 0 : random() * 3, matrix = [random() * 2 - 1, random() * 2 - 1];
    assert.equal(new Tensor(r, matrix.slice()).theta, r === 0 ? 0 : Math.atan2(matrix[1] / r, matrix[0] / r) / 2);
    const grid = new Grid(new Vector(0, 0), 100, 1, random() * Math.PI);
    for (let twice = 0; twice < 2; twice++) assert.deepEqual(grid.getMatrix(), [Math.cos(2 * grid._theta), Math.sin(2 * grid._theta)]);
  }
});

test('a quad is cut into the triangles ear clipping makes of it', () => {
  const random = mulberry32(21);
  let bent = 0;
  for (let k = 0; k < 4000; k++) {
    const x = random() * 3000 - 1500, y = random() * 3000 - 1500, turn = random() * 7, wide = random() * 12 + .05, deep = random() * 2 + .05, bend = k % 3 ? 0 : random() * 8;
    let quad = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b], i) => { const u = a * wide + (i === 2 ? bend - 4 : 0), v = b * deep + (i === 2 ? bend - 4 : 0); return { x: x + u * Math.cos(turn) - v * Math.sin(turn), y: y + u * Math.sin(turn) + v * Math.cos(turn) }; });
    if (k % 2) quad.reverse();
    if (k % 50 === 0) quad[1] = { ...quad[0] };
    const quick = new Surface(), plain = new Surface();
    quick.polygon(quad, 24, '#a4a69b');
    // (a ring that repeats its first point is the same one, and no quad)
    plain.polygon([...quad, { ...quad[0] }], 24, '#a4a69b');
    assert.deepEqual(quick.positions, plain.positions);
    if (quad.some((p, i) => insidePolygon(p, quad.filter((_, j) => j !== i)))) bent++;
  }
  assert.ok(bent > 50 && bent < 2000, `${bent} with a corner turned in`);
});

test('the shore near a ring cuts it as the whole shore does', () => {
  const random = mulberry32(33), land = region(CITY.land), b = polygonBounds(CITY.land[0].outer), kinds = { whole: 0, box: 0, none: 0 };
  for (let k = 0; k < 240; k++) {
    const x = b.minX + random() * (b.maxX - b.minX), y = b.minY + random() * (b.maxY - b.minY), turn = k % 3 ? random() * 7 : 0, w = 2 + random() * 60, d = 1 + random() * 20;
    const ring = Array.from({ length: 9 }, (_, i) => { const a = i / 9 * Math.PI * 2, u = Math.cos(a) * w, v = Math.sin(a) * d; return { x: x + u * Math.cos(turn) - v * Math.sin(turn), y: y + u * Math.sin(turn) + v * Math.cos(turn) }; });
    const near = regionNear(land, ring);
    kinds[near === land ? 'whole' : near.length ? 'box' : 'none']++;
    assert.deepEqual(intersection([ring], near), intersection([ring], land));
    assert.deepEqual(intersection(near, [ring]), intersection(land, [ring]));
  }
  assert.ok(kinds.box > 50 && kinds.none > 10, JSON.stringify(kinds));
});

test('a street graph with its dead ends trimmed is the one built without them', () => {
  const lines = CITY.roads.map(road => road.points), step = 2, whole = new Graph(lines, step), plain = new Graph(lines, step, true), trimmed = whole.trimmed();
  const shape = graph => graph.nodes.map(n => [n.id, n.value.x, n.value.y, n.adj.map(next => next.id)]);
  assert.ok(whole.nodes.length > plain.nodes.length);
  assert.deepEqual(shape(trimmed), shape(plain));
  assert.deepEqual([...trimmed.edgeRoads], [...plain.edgeRoads]);
});

test('the least distances found without working out the rest are the least of them all', () => {
  const random = mulberry32(17);
  for (const n of [2, 5, 40, 400]) {
    const line = jaggedRing(n, random);
    for (let k = 0; k < 300; k++) {
      // (a point on the line now and then, or beyond one of its corners)
      const p = k % 10 ? { x: random() * 800 - 400, y: random() * 800 - 400 } : { x: line[k % n].x, y: line[k % n].y + (k % 20 ? 0 : 3) };
      let least = Infinity;
      for (let i = 1; i < n; i++) {
        const a = line[i - 1], b = line[i], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        least = Math.min(least, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
      }
      assert.equal(distanceToPolyline(p, line), least);
      const any = CITY.roadIndex.some(p.x, p.y, 20, (segment, distance) => distance < segment.road.profile.halfWidth);
      let found = false;
      CITY.roadIndex.each(p.x, p.y, 20, (segment, distance) => { found ||= distance < segment.road.profile.halfWidth; });
      assert.equal(any, found);
    }
  }
});

test('an instanced mesh is bounded round every corner of its instances, hardly wider than three bounds it', () => {
  const random = mulberry32(41), place = new THREE.Object3D(), material = new THREE.MeshBasicMaterial();
  for (const geometry of [new THREE.BoxGeometry(1, 1, 1), new THREE.PlaneGeometry(1, 1).translate(.3, 2, 0)]) for (const count of [1, 2, 30, 600]) {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    for (let i = 0; i < count; i++) {
      place.position.set(random() * 160, random() * 40, -random() * 160); place.rotation.set(0, random() * 7, random()); place.scale.set(random() * 9, random() * 20, i % 9 ? random() : 0);
      if (i % 11 === 1) place.position.set(80, 0, -80);
      place.updateMatrix(); mesh.setMatrixAt(i, place.matrix);
    }
    boundInstances(mesh);
    const { boundingSphere: sphere, boundingBox: box } = mesh, p = geometry.attributes.position, corner = new THREE.Vector3();
    for (let i = 0; i < count; i++) for (let k = 0; k < p.count; k++) {
      mesh.getMatrixAt(i, place.matrix); corner.fromBufferAttribute(p, k).applyMatrix4(place.matrix);
      assert.ok(corner.distanceTo(sphere.center) < sphere.radius + 1e-3 && box.distanceToPoint(corner) < 1e-3);
    }
    mesh.boundingSphere = null; mesh.computeBoundingSphere();
    assert.ok(sphere.radius < mesh.boundingSphere.radius * 1.05, `${sphere.radius} against ${mesh.boundingSphere.radius}`);
  }
});

// The traffic's own shortcuts (see city-traffic.js and lane-paths.js)
const same = (a, b, what) => assert.ok(Object.is(a, b), `${what}: ${a} against ${b}`);

test('a nav pose written in place is the one pose makes, and without its heading leaves the heading be', () => {
  const nav = navGraph();
  for (const edge of nav.edges.filter((_, i) => i % 5 === 0)) {
    const alongs = [0, 1e-9, .4, 1.5, edge.length / 3, edge.length - .2, edge.length, edge.length + 2, -1, ...edge.cumulative.flatMap(c => [c, c - 1.5, c + 1.5])];
    for (const along of alongs) for (const direction of [1, -1]) for (const lane of [0, 2.8, -1.3]) {
      const pose = nav.pose(edge, along, direction, lane), into = nav.poseInto({ heading: 9 }, edge, along, direction, lane), bare = nav.poseInto({ heading: 9 }, edge, along, direction, lane, false);
      for (const key of ['s', 'u', 'heading', 'tx', 'ty', 'segment']) same(into[key], pose[key], `edge ${edge.id} at ${along} ${key}`);
      for (const key of ['s', 'u', 'tx', 'ty', 'segment']) same(bare[key], pose[key], `edge ${edge.id} at ${along} ${key}, no heading`);
      assert.equal(bare.heading, 9);
    }
  }
});

test('a turn path worked out a piece at a time is the one worked out whole, across links too', () => {
  const nav = navGraph(), apart = Object.create(nav);
  apart.turnPaths = new Map();
  const compare = (whole, next, what) => {
    const steps = turnPathSteps(apart, whole.edge, whole.direction, next);
    let step = steps.next(), pieces = 0;
    while (!step.done) { step = steps.next(); pieces++; }
    const path = step.value, turn = whole.path;
    for (const key of ['start', 'end', 'length', 'angle', 'radius', 'speed', 'overKerb']) same(path[key], turn[key], `${what} ${key}`);
    for (let d = -1; d <= turn.length + 1; d += .7) for (const key of ['s', 'u', 'heading', 'tx', 'ty']) same(path.pose(d)[key], turn.pose(d)[key], `${what} at ${d} ${key}`);
    return pieces;
  };
  let turns = 0, pieces = 0;
  for (const edge of nav.edges.filter((_, i) => i % 7 === 0)) for (const direction of [1, -1]) for (const choice of nav.choices(edge, direction)) {
    pieces += compare({ edge, direction, path: turnPath(nav, edge, direction, choice) }, choice, `${edge.id}:${direction}>${choice.edge.id}`); turns++;
    if (choice.edge !== edge && isLink(nav, choice.edge)) for (const beyond of nav.choices(choice.edge, choice.direction)) {
      if (beyond.edge === edge || beyond.edge === choice.edge) continue;
      const through = { ...beyond, via: choice.edge }, key = `${edge.id}:${direction}>${beyond.edge.id}:${beyond.direction}`;
      apart.turnPaths.delete(key);
      pieces += compare({ edge, direction, path: turnPath(nav, edge, direction, through) }, through, `${key} across ${choice.edge.id}`); turns++;
    }
  }
  assert.ok(turns > 300 && pieces > turns * 10, `${turns} turns in ${pieces} pieces`);
});

test('bend speeds in any lane are the ones a profile for that lane gives', () => {
  const nav = navGraph(), LATERAL = 2.8;
  // (a lane's profile, worked out as it always was)
  const profile = (edge, lane) => {
    const count = Math.floor(edge.length) + 1, speeds = new Float32Array(count);
    for (let k = 0; k < count; k++) {
      const a = nav.pose(edge, Math.max(0, k - 1), 1), b = nav.pose(edge, Math.min(edge.length, k + 1), 1), span = Math.min(edge.length, k + 1) - Math.max(0, k - 1);
      const turn = Math.abs(Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading))), curvature = span > .5 ? turn / span : 0, inside = curvature / Math.max(.35, 1 - curvature * lane);
      speeds[k] = inside > 1e-4 ? Math.max(1.8, Math.sqrt(LATERAL / inside)) : Infinity;
    }
    return speeds;
  };
  const expected = (edge, speeds, direction, along) => {
    let limit = Infinity;
    for (let x = 0; x <= 60; x += 1) {
      const d = direction > 0 ? along + x : edge.length - along - x;
      if (d < 0 || d > edge.length) break;
      const v = speeds[Math.min(speeds.length - 1, Math.round(d))];
      if (v < Infinity) limit = Math.min(limit, Math.sqrt(v * v + 2 * 3.2 * x));
    }
    return limit;
  };
  let bent = 0;
  for (const edge of nav.edges.filter((_, i) => i % 3 === 0)) {
    const lanes = [edge.profile.lane, 0, 1.37, edge.profile.lane + .5, -edge.profile.lane];
    if (edge.profile.divider) lanes.push((edge.profile.median + edge.profile.divider) / 2);
    for (const lane of lanes) {
      const speeds = profile(edge, Math.abs(lane));
      for (const direction of [1, -1]) for (const along of [0, 7.5, edge.length / 2, edge.length - 20, edge.length]) {
        const limit = bendSpeed(nav, edge, direction, along, lane);
        same(limit, expected(edge, speeds, direction, along), `edge ${edge.id} lane ${lane} ${direction} at ${along}`);
        if (limit < Infinity) bent++;
      }
    }
  }
  assert.ok(bent > 100, `${bent} limits from bends`);
});
