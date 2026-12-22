import Vector from './vector.js';
import { createNoise2D } from './simplex-noise.js';
import { difference, growRound, region, solids, union } from './booleans.js';
import { calcPolygonArea, polygonBounds, signedArea } from './polygon-util.js';
import { simplify } from './simplify.js';

// The island's outline, which its ring road follows: a shape of its own in
// every city. A few irregular masses of land run together, bays are bitten
// out of the shore, some islands have one side squared off for docks, and
// what that leaves is bent a little and rounded: no point so thin that a few
// blocks don't fit across it, and no bend too tight for the ring road.
//
// Lengths in here are for an island of USUAL square meters, and scaled for
// any other.
const USUAL = 6.8e6, TAU = Math.PI * 2;
const turned = (p, a) => new Vector(p.x * Math.cos(a) - p.y * Math.sin(a), p.x * Math.sin(a) + p.y * Math.cos(a));
const biggest = pieces => pieces.map(piece => piece.outer).reduce((best, ring) => calcPolygonArea(ring) > calcPolygonArea(best) ? ring : best, []);
const sized = (ring, area) => { const k = Math.sqrt(area / calcPolygonArea(ring)); return ring.map(p => new Vector(p.x * k, p.y * k)); };
const sizeOf = ring => { const b = polygonBounds(ring); return [b.maxX - b.minX, b.maxY - b.minY]; };
const lengthsOf = ring => ring.map((p, i) => p.distanceTo(ring[(i + 1) % ring.length]));
const sum = values => values.reduce((total, value) => total + value, 0);

// A ring (its first point not repeated) as points about `step` apart
function resample(ring, step) {
  const lengths = lengthsOf(ring), total = sum(lengths), count = Math.round(total / step), out = [];
  for (let k = 0, i = 0, travelled = 0; k < count; k++) {
    const at = total * k / count;
    while (travelled + lengths[i] < at) travelled += lengths[i++];
    const t = (at - travelled) / (lengths[i] || 1), a = ring[i], b = ring[(i + 1) % ring.length];
    out.push(new Vector(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t));
  }
  return out;
}
// Each point of a ring the mean of those up to `reach` places either side of
// it, three times over: arcs and straights run into one another as curves
function smooth(ring, reach) {
  const n = ring.length, pass = values => {
    const out = new Array(n);
    let total = 0;
    for (let k = -reach; k <= reach; k++) total += values[(k + n) % n];
    for (let i = 0; i < n; i++) { out[i] = total / (2 * reach + 1); total += values[(i + reach + 1) % n] - values[(i - reach + n) % n]; }
    return out;
  };
  const xs = pass(pass(pass(ring.map(p => p.x)))), ys = pass(pass(pass(ring.map(p => p.y))));
  return xs.map((x, i) => new Vector(x, ys[i]));
}

// How many bays a ring has: stretches bending inward by a fifth of a right angle or more
function baysIn(ring) {
  const n = ring.length, way = signedArea(ring) < 0 ? -1 : 1, turns = ring.map((p, i) => {
    const a = ring[(i - 1 + n) % n], b = ring[(i + 1) % n], x = p.x - a.x, y = p.y - a.y, u = b.x - p.x, v = b.y - p.y;
    return way * Math.atan2(x * v - y * u, x * u + y * v);
  });
  let bays = 0, bend = 0;
  const start = turns.findIndex(turn => turn > 0);
  for (let k = 0; k <= n; k++) { const turn = turns[(start + k) % n]; if (turn < 0) bend -= turn; else { if (bend > .3) bays++; bend = 0; } }
  return bays;
}

// How far a shape is from one an island might have, 0 for near enough: too
// long or too tall, near a circle or a box, all arms, or frayed all round
// into one little bay after another
function oddity(ring, { width, height }) {
  const [w, h] = sizeOf(ring), round = 2 * TAU * USUAL / sum(lengthsOf(ring)) ** 2, points = ring.filter((p, i) => i % 4 === 0);
  let box = Infinity;
  for (let a = 0; a < 15; a++) { const [bw, bh] = sizeOf(points.map(p => turned(p, a / 60 * TAU))); box = Math.min(box, bw * bh); }
  const over = (value, most) => Math.max(0, value - most);
  return over(w / width, 1) + over(h / height, 1) + over(round, .79) + over(.56, round) + over(USUAL / box, .78) + .1 * over(baysIn(ring), 3);
}

// The ring road round an island of `area`: a closed line (its first point
// again at its end), anticlockwise, about `step` between points, its box
// centered on the origin. width, height: the most it may measure, for an
// island of the usual size.
export function islandRing({ area = USUAL, step = 12, width = 4100, height = 3100 }, random) {
  const noise = createNoise2D(random), draw = (a, b) => a + (b - a) * random(), unit = Math.sqrt(USUAL / Math.PI);
  // A mass of land, longer one way: a few corners at uneven angles
  const mass = (at, size, long, turn) => {
    const n = 4 + Math.floor(random() * 3), start = random() * TAU, out = [];
    for (let k = 0; k < n; k++) {
      const a = start + (k + draw(-.28, .28)) / n * TAU, r = size * draw(.86, 1.14);
      out.push(turned(new Vector(Math.cos(a) * r * Math.sqrt(long), Math.sin(a) * r / Math.sqrt(long)), turn).add(at).multiplyScalar(unit));
    }
    return out;
  };
  let best = null, least = Infinity;
  for (let tries = 0; tries < 200 && least > 0; tries++) {
    const tilt = draw(-.6, .6) * draw(.4, 1), long = draw(1.05, 1.95), masses = [mass(new Vector(0, 0), 1, long, tilt)];
    // More land off it, mostly toward its ends
    for (let k = 1 + Math.floor(random() * 2.4); k > 0; k--) {
      const a = (random() < .5 ? 0 : Math.PI) + draw(-1, 1), r = draw(.6, 1.05);
      masses.push(mass(turned(new Vector(Math.cos(a) * r * Math.sqrt(long), Math.sin(a) * r / Math.sqrt(long)), tilt), draw(.42, .78), draw(1, 2.1), tilt + a + draw(-.7, .7)));
    }
    let shape = sized(biggest(union(solids(masses))), USUAL * 1.02);
    const [w, h] = sizeOf(shape);
    if (w > width || h > height) continue;
    for (let bays = random() < .2 ? 0 : random() < .72 ? 1 : 2; bays > 0; bays--) {
      const shore = resample(shape, 40), i = Math.floor(random() * shore.length), p = shore[i], t = shore[(i + 1) % shore.length].clone().sub(p).normalize();
      const half = draw(230, 480), deep = draw(180, 430), lean = draw(-.7, .7), bay = [];
      for (let k = 0; k < 24; k++) { const u = Math.cos(k / 24 * TAU) * half, v = Math.sin(k / 24 * TAU) * deep; bay.push(new Vector(p.x + t.x * (u + v * lean) - t.y * v, p.y + t.y * (u + v * lean) + t.x * v)); }
      shape = biggest(difference([shape], [bay]));
    }
    const at = draw(0, 100), swell = draw(60, 150), bend = (x, y) => noise(x / 1300 + at, y / 1300 - at) * swell;
    shape = resample(shape, 40).map(p => new Vector(p.x + bend(p.x, p.y), p.y + bend(p.y, p.x)));
    // Docks: one long straight quay, a little way in from the furthest point
    // of the shore that way
    if (random() < .6) {
      const a = random() * TAU, out = shape.map(p => turned(p, -a).x).sort((p, q) => q - p), quay = out[Math.floor(out.length * draw(.05, .13))], far = 1e4;
      shape = biggest(difference([shape], [[[quay, -far], [far, -far], [far, far], [quay, far]].map(([x, y]) => turned(new Vector(x, y), a))]));
    }
    // Bays and corners closed and opened to a radius at least, by growing the
    // land and shrinking it past where it was: a neck too thin goes with them
    // (to a few meters: the smoothing is to come)
    const bay = draw(260, 430), corner = draw(180, 270), grown = (rings, by) => region(growRound(rings.map(ring => simplify(ring, 4)), by, 10));
    shape = biggest(solids(grown(grown(grown([shape], bay), -bay - corner), corner)).map(outer => ({ outer })));
    if (!shape.length) continue;
    const fine = step * Math.sqrt(USUAL / area);
    shape = sized(smooth(resample(sized(shape, USUAL), fine), Math.round(108 / fine)), USUAL);
    const odd = oddity(shape, { width, height });
    if (odd < least) { best = shape; least = odd; }
  }
  const { minX, minY, maxX, maxY } = polygonBounds(best), k = Math.sqrt(area / USUAL);
  const ring = best.map(p => new Vector((p.x - (minX + maxX) / 2) * k, (p.y - (minY + maxY) / 2) * k));
  if (signedArea(ring) < 0) ring.reverse();
  return [...ring, ring[0].clone()];
}
