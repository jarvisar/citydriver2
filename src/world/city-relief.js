import { CITY, cityStyleDistrict, CENTRE_STYLES } from './city.js';
import { seededRandom, randomAt } from './route.js';
import { integer } from './city-building-parts.js';
import { centreFloors } from './city-towers.js';
import { TALL_PLACES } from './city-places.js';
import { cityPlaces } from '../city-exploration.js';
import { polygonBounds } from '../mapgen/polygon-util.js';

// How high the city's ordinary buildings stand and what colors their roofs
// are. Both go by reasons someone could name before they go by chance: a
// wider street, a corner, the water, a green, a busy local center, the climb
// up to the middle of town, over a slow swell that makes one part of a
// district unlike the next. Neighbors are built in runs, many of them at one
// height under one tile, and now and then an odd building stands well clear of
// its street. (Every lot used to draw its height and its color for itself,
// which from the air or the sea is the same noise everywhere.)
// It is worked out once a city, from the lots' positions and hashes of them,
// never a shared random stream. Downtown's and Midtown's floors are
// city-towers.js's; their colors are dealt here too.

// By district, in floors over the ground floor: the usual height, how far the
// swell takes it either way, what a local center adds, the street in front by
// its rank (0 a lane to 4 a boulevard), a corner, the waterfront and a front
// on a green; then the share of runs built as one estate, how many lots a run
// has, the share of lots built low, the least and the most an ordinary building
// has, and the odd ones: how far apart, on how big a lot, how high and what
// they are.
const RELIEF = {
  'Old town': { base: 3.15, swell: 1.3, centre: 2.4, street: [-.7, 0, .4, 1, 1.4], corner: .9, water: .6, green: .6, estate: .4, run: 4, low: .06, least: 1, most: 7, odd: { apart: 84, area: 230, floors: [6, 10], types: ['brick', 'apartment'] } },
  'Market district': { base: 1.75, swell: 1.1, centre: 3, street: [0, 0, .5, 1, 1.4], corner: .8, water: .8, green: .6, estate: .4, run: 4, low: .13, least: 0, most: 7, odd: { apart: 104, area: 250, floors: [6, 10], types: ['apartment', 'brick'], gather: true } },
  'Garden quarter': { base: 1.32, swell: .8, centre: 2.2, street: [0, 0, .4, .9, 1.4], corner: .3, water: .3, green: .8, estate: .35, run: 5, low: .08, least: 0, most: 5, odd: { apart: 118, area: 400, floors: [7, 12], types: ['apartment'], most: 12 } },
  'Warehouse district': { base: 1.9, swell: 1.6, centre: 2, street: [0, 0, .4, .6, .9], corner: .5, water: .8, green: .3, estate: .3, run: 3, low: .2, least: 0, most: 6, odd: { apart: 125, area: 400, floors: [6, 11], types: ['loft', 'brick'] } },
  'Civic quarter': { base: 4.2, swell: .8, centre: 1.8, street: [-.5, 0, .4, .9, 1.3], corner: .5, water: .6, green: .8, estate: .62, run: 5, low: .04, least: 1, most: 8, odd: { apart: 124, area: 360, floors: [8, 12], types: ['deco', 'brick'] } },
};
// Each district's roofs, with how much of each: tiles for its pitched roofs,
// finishes for its flat ones, and the stone of its cornices and eaves. Next to
// one another in the lists are ones that shade into each other over the map.
const ROOFS = {
  'Old town': { tiles: [['#ad7259', 3], ['#a35f4a', 5], ['#935443', 4], ['#84503f', 2], ['#6a747b', 1.4]], decks: [['#a99a82', 2], ['#93806c', 3], ['#8a6353', 4]], trims: ['#d9c3a0', '#cbb594'] },
  'Market district': { tiles: [['#6b7883', 5], ['#7e8a90', 3], ['#9a5f4b', 1.2], ['#94805f', 2], ['#a89472', 3.2]], decks: [['#7f898e', 4], ['#979486', 3], ['#b3a788', 2.5]], trims: ['#e0cfa8', '#d0c6ac'] },
  'Garden quarter': { tiles: [['#667077', 2], ['#6c7a68', 4], ['#80695a', 4], ['#8a6555', 3], ['#9b6852', 2]], decks: [['#86917a', 2], ['#a0a08c', 3]], trims: ['#e6dcc4', '#dcd6c2'] },
  'Warehouse district': { tiles: [['#c6c4b8', 2], ['#b3b8b3', 4], ['#929c9f', 4], ['#8f5f4d', 2]], decks: [['#565c60', 3], ['#6b7072', 3], ['#8c8f8c', 3], ['#bdbcb2', 2]], trims: ['#b9ae98', '#a9a698'] },
  'Civic quarter': { tiles: [['#56626b', 5], ['#667179', 4], ['#7a7f7a', 2], ['#6f9a8b', 1.6]], decks: [['#858f8f', 3], ['#a19e92', 3], ['#b5ad99', 3], ['#8b857a', 2]], trims: ['#ece2ca', '#e0d8c4'] },
  Midtown: { tiles: [['#4d5963', 3], ['#6f9a8b', 1]], decks: [['#6a7275', 3], ['#8f9593', 4], ['#b9b8ac', 2.5]], trims: ['#c9d2cf', '#d3cfc0'], planted: '#8aa06a' },
  Downtown: { tiles: [['#4d5963', 3], ['#6f9a8b', 2]], decks: [['#8f9593', 3], ['#b9b8ac', 2.5], ['#6a7275', 4]], trims: ['#c9d2cf', '#bfcbcc'], planted: '#8aa06a' },
};
const PLANTED = .18;
// About how high each tall landmark stands. The lots within HELD of one keep
// to HOLD of that, and none within CLEAR of one is an odd building out, so it
// has the sky over its quarter to itself.
const STANDS = { church: 67, campanile: 73, gate: 46, courts: 60, college: 55, opera: 47, powerhouse: 61, gasholder: 39, docktower: 60, watertower: 51, windmill: 46, pagoda: 47, lookout: 73, radio: 74, emporium: 52 };
const HELD = 60, HOLD = .55, CLEAR = 90, QUIET = 150;
// The most floors a kind of building has, and the least
const MOST = { shop: 3, pavilion: 3, warehouse: 3, townhouse: 5, loft: 7, brick: 8, apartment: 9, deco: 12, office: 12, atrium: 12 }, LEAST = { shop: 0, pavilion: 0, townhouse: 0, deco: 2, atrium: 2, office: 2 };
// How far neighbors under party walls may differ before one is too bare a wall
const STEP = 2;
// Nothing more than this from Downtown and Midtown climbs toward them, and a
// local center is no nearer than ALONE to them or to another
const CLIMB = 130, OUT_OF_TOWN = 170, ALONE = 380;

const clamp01 = t => t < 0 ? 0 : t > 1 ? 1 : t, smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };
const hash = (a, b, salt) => randomAt(a, b, CITY.seed + salt);
const weighted = (list, u) => {
  let sum = 0;
  for (const entry of list) sum += entry[1];
  let at = u * sum;
  for (const [value, weight] of list) if ((at -= weight) <= 0) return value;
  return list[list.length - 1][0];
};
// The lots by square of a grid, for asking what is near a point
const SQUARE = 80;
class Squares {
  constructor(lots) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const { x, y } of lots) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    this.x0 = x0; this.y0 = y0; this.columns = Math.floor((x1 - x0) / SQUARE) + 1; this.rows = Math.floor((y1 - y0) / SQUARE) + 1;
    this.cells = Array.from({ length: this.columns * this.rows }, () => []);
    for (const lot of lots) this.cells[Math.floor((lot.y - y0) / SQUARE) * this.columns + Math.floor((lot.x - x0) / SQUARE)].push(lot);
  }
  // Calls visit(lot, distance) for the lots within r meters, until it answers true
  some(x, y, r, visit) {
    const c0 = Math.max(0, Math.floor((x - r - this.x0) / SQUARE)), c1 = Math.min(this.columns - 1, Math.floor((x + r - this.x0) / SQUARE));
    const r0 = Math.max(0, Math.floor((y - r - this.y0) / SQUARE)), r1 = Math.min(this.rows - 1, Math.floor((y + r - this.y0) / SQUARE));
    for (let row = r0; row <= r1; row++) for (let column = c0; column <= c1; column++) for (const lot of this.cells[row * this.columns + column]) {
      const dx = lot.x - x, dy = lot.y - y, square = dx * dx + dy * dy;
      if (square < r * r && visit(lot, Math.sqrt(square))) return true;
    }
    return false;
  }
  // How far each lot is from Downtown and Midtown (its `town`): swept across
  // the grid down and back up, square to square, near enough for a slope
  measureTown(lots) {
    const cell = SQUARE / 2, { x0, y0 } = this, columns = this.columns * 2 + 4, rows = this.rows * 2 + 4, far = new Float32Array(columns * rows).fill(1e6), across = cell * Math.SQRT2;
    for (const lot of lots) if (!RELIEF[lot.district]) far[(Math.floor((lot.y - y0) / cell) + 2) * columns + Math.floor((lot.x - x0) / cell) + 2] = 0;
    for (const way of [1, -1]) for (let r = way > 0 ? 1 : rows - 2; r > 0 && r < rows - 1; r += way) for (let c = way > 0 ? 1 : columns - 2; c > 0 && c < columns - 1; c += way) {
      const i = r * columns + c, up = i - way * columns, d = Math.min(far[i - way] + cell, far[up] + cell, far[up - 1] + across, far[up + 1] + across);
      if (d < far[i]) far[i] = d;
    }
    // (between the middles of the squares round it)
    for (const lot of lots) {
      const u = (lot.x - x0) / cell + 1.5, v = (lot.y - y0) / cell + 1.5, c = Math.floor(u), r = Math.floor(v), s = u - c, t = v - r, i = r * columns + c;
      lot.town = (far[i] * (1 - s) + far[i + 1] * s) * (1 - t) + (far[i + columns] * (1 - s) + far[i + columns + 1] * s) * t;
    }
  }
}

// The street a front faces, by the segment nearest its middle. (Asked for
// every front in the city as the page loads, so it makes no garbage.)
let nearest = null, reach = 0;
const nearer = (segment, distance) => { if (distance < reach && segment.road.kind !== 'path') { nearest = segment; reach = distance; } };
function streetBefore(x, y) {
  for (const radius of [18, 32]) {
    nearest = null; reach = Infinity;
    CITY.roadIndex.each(x, y, radius, nearer);
    if (nearest) return nearest.road.profile;
  }
  return null;
}
// What a lot's front from corner a to corner b looks out on: the rank of its
// street, and for the longest whether water or a green lies over it
function lookOut(lot, a, b, longest, wayRound, greens) {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, profile = streetBefore(mx, my), rank = Math.max(0, profile?.rank ?? 1);
  if (rank > lot.rank) { lot.second = lot.rank; lot.rank = rank; } else if (rank > lot.second) lot.second = rank;
  if (!longest) return;
  const dx = b.x - a.x, dy = b.y - a.y, chord = Math.sqrt(dx * dx + dy * dy) || 1, nx = dy / chord * wayRound, ny = -dx / chord * wayRound, across = (profile?.halfWidth ?? 6) * 2 + 9.4;
  lot.water = CITY.mask.at(mx + nx * (across + 12), my + ny * (across + 12)) || CITY.mask.at(mx + nx * (across + 22), my + ny * (across + 22));
  lot.green = false;
  if (lot.water) return;
  const x = mx + nx * (across + 3), y = my + ny * (across + 3);
  for (const green of greens) if (x > green.minX && x < green.maxX && y > green.minY && y < green.maxY) {
    const over = CITY.pavement.find(x, y);
    lot.green = over?.kind === 'park' || (over?.kind === 'block' && Boolean(CITY.blocks[over.block]?.park));
    return;
  }
}
// The lot's fronts, a bend at a time: one look a front, however many 2 m
// chords its curve is drawn in, and a corner where they turn enough in all
function readFronts(lot, ring, kinds, wayRound, greens) {
  const n = ring.length;
  let first = 0, turned = 0, longest = 0, from = -1, length = 0, ux = 0, uy = 0;
  while (first < n && (!kinds || kinds[(first + n - 1) % n] === 'street')) first++;
  for (let m = 0; m <= n; m++) {
    const k = (first + m) % n, a = ring[k], b = ring[(k + 1) % n], dx = b.x - a.x, dy = b.y - a.y, l = Math.sqrt(dx * dx + dy * dy), street = m < n && (!kinds || kinds[k] === 'street');
    if (street && l < .01) continue;
    const vx = dx / l, vy = dy / l, turn = street && from >= 0 ? Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)) : 0;
    turned += turn;
    if (from >= 0 && (!street || turn > .4)) {
      if (length >= 4 || !longest) lookOut(lot, ring[from], a, length > longest, wayRound, greens);
      longest = Math.max(longest, length); from = -1; length = 0;
    }
    if (!street) continue;
    if (from < 0) from = k;
    length += l; ux = vx; uy = vy;
  }
  lot.corner = turned > .7;
}
function readLot(index, greens) {
  const ring = CITY.lots[index], n = ring.length;
  let x = 0, y = 0, area = 0;
  for (let k = 0, j = n - 1; k < n; j = k++) { const a = ring[j], b = ring[k]; x += b.x; y += b.y; area += a.x * b.y - b.x * a.y; }
  x /= n; y /= n;
  const rx = Math.round(x), ry = Math.round(y), district = cityStyleDistrict(y, x);
  // (every field from the start, and null where a number will be worked out: V8
  // makes an object over when a field first given as whole turns out not to be)
  const lot = { index, block: CITY.lotBlocks[index], slot: 0, x, y, area: Math.abs(area / 2), district, rank: 0, second: 0, corner: false, water: false, green: false, u: hash(rx, ry, 911), v: hash(rx, ry, 1733),
    town: null, centre: null, landmark: null, held: null, place: false, run: null, floors: null, usual: null, base: null, odd: false, low: false, tile: null, deck: null, trim: null, planted: null };
  if (RELIEF[district]) readFronts(lot, ring, CITY.lotEdges?.[index], area < 0 ? -1 : 1, greens);
  return lot;
}

// What makes this city's roofscape its own: how long and strong its swells
// are, which way it leans, and each district a little taller or lower, more or
// less of a piece, and with its own favorites among its tiles
function cityTraits() {
  const { field } = CITY, draw = seededRandom((CITY.seed ^ 0x5e1f3a) >>> 0), wave = 280 + draw() * 200, ox = draw() * 1000, oy = draw() * 1000, strength = .8 + draw() * .5, lean = draw() * Math.PI * 2, tiltX = Math.cos(lean) * .4 / 1600, tiltY = Math.sin(lean) * .4 / 1600;
  const favoring = list => list.map(([value, weight]) => [value, weight * (.55 + draw() * .9)]), own = {};
  for (const [district, roofs] of Object.entries(ROOFS)) {
    const s = RELIEF[district];
    own[district] = { tiles: favoring(roofs.tiles), decks: favoring(roofs.decks), trims: roofs.trims, planted: roofs.planted,
      lift: (draw() - .5) * .7, estate: s ? s.estate + (draw() - .5) * .2 : .5, run: s ? s.run : 4, low: s ? s.low : 0, apart: .88 + draw() * .3 };
  }
  return { own, wave, centres: 5 + Math.floor(draw() * 4),
    swell: (x, y) => strength * (field.noise2D(x / wave + ox, y / wave + oy) + .5 * field.noise2D(x / wave * 2.1 - oy, y / wave * 2.1 + ox)) / 1.25 + x * tiltX + y * tiltY,
    // (even between 0 and 1, near enough, and alike over a few blocks)
    patch: (x, y, at) => clamp01(.5 + .53 * field.noise2D(x / 290 + ox + at, y / 290 - oy - at)),
    gather: (x, y) => .62 + 1.5 * smooth(.5 + .62 * field.noise2D(x / 520 - oy, y / 520 + ox)) };
}

// Whether two lots next in order round a block are next door, by their middles
// and how big they are, and not across a gap in it
const beside = (a, b) => { const dx = a.x - b.x, dy = a.y - b.y, reach = 24 + .65 * (Math.sqrt(a.area) + Math.sqrt(b.area)); return dx * dx + dy * dy < reach * reach; };
// A block's runs of neighbors, from corner to corner, some of them built as one
function dealRuns(list, { own }) {
  const runs = [];
  let run = null, before = null;
  for (const lot of list) {
    const { block, slot, district } = lot, s = own[district];
    // (an estate may turn the corner)
    const onward = run && before.district === district && beside(before, lot) && !before.place && !lot.place
      && (lot.corner || before.corner ? run.estate && hash(block, slot, 29) < .5 : hash(block, slot, 31) > 1 / s.run);
    if (!onward) {
      const step = hash(block * 7 + 5, slot, 53);
      run = { estate: hash(block * 7 + 3, slot, 47) < s.estate, step: step < .28 ? -1 : step > .74 ? 1 : 0, low: hash(block * 7 + 6, slot, 59) < s.low * .5, form: hash(block, slot, 67), tone: hash(block, slot, 61), lots: [] };
      runs.push(run);
    }
    lot.run = run; run.lots.push(lot); before = lot;
  }
  return runs;
}
// The floors the field gives a lot before anything about the lot itself
function level(lot, city) {
  const s = RELIEF[lot.district];
  let floors = s.base + city.own[lot.district].lift + s.swell * city.swell(lot.x, lot.y) + s.centre * lot.centre + s.street[lot.rank];
  if (lot.water) floors += s.water;
  if (lot.green) floors += s.green;
  return lot.town < CLIMB ? floors + 2.2 * smooth(1 - lot.town / CLIMB) * (.5 + lot.v) : floors;
}
function raiseRun(run, city) {
  const { lots } = run, s = RELIEF[lots[0].district];
  run.low = run.low && !run.estate && lots.length > 1;
  if (!s) return;
  if (run.estate) {
    let floors = Math.min(s.most, Math.round(level(lots[lots.length >> 1], city) + run.step * .7));
    for (const lot of lots) floors = Math.min(floors, lot.held);
    for (const lot of lots) lot.floors = Math.max(1, floors);
    return;
  }
  for (const lot of lots) {
    if (run.low) { lot.floors = run.tone < .7 ? s.least : 1; continue; }
    const jitter = lot.v < .28 ? -1 : lot.v > .93 ? 2 : lot.v > .64 ? 1 : 0;
    lot.floors = Math.max(1, Math.min(s.most, lot.held, Math.round(level(lot, city) + run.step * .5 + jitter + (lot.corner && lot.u > .35 ? s.corner : 0))));
  }
}
function lower(lot, floors) {
  if (lot.run.estate) for (const other of lot.run.lots) other.floors = floors;
  else lot.floors = floors;
}
// No neighbor stands more than STEP over the next, an estate as one: more
// would be a tall blank wall over a roof
function easeSteps(list) {
  for (let pass = 0, moved = true; moved && pass < 8; pass++) {
    moved = false;
    for (let slot = 0; slot < list.length; slot++) {
      const a = list[slot], b = list[slot + 1 < list.length ? slot + 1 : 0];
      if (a.floors === null || b.floors === null || Math.abs(a.floors - b.floors) <= STEP || a.place || b.place || !beside(a, b)) continue;
      if (a.floors > b.floors) lower(a, b.floors + STEP); else lower(b, a.floors + STEP);
      moved = true;
    }
  }
}
// The odd low one, a gap in the row
function openGaps(list) {
  for (const lot of list) {
    const s = RELIEF[lot.district], n = list.length;
    if (!s || lot.run.estate || lot.run.low || lot.corner || lot.place || hash(lot.index, 9, 83) > s.low * 1.3) continue;
    const down = Math.max(s.least, list[(lot.slot + 1) % n].floors - STEP, list[(lot.slot + n - 1) % n].floors - STEP);
    if (lot.floors > down) { lot.floors = down; lot.low = true; }
  }
}
// The odd buildings out: the first by its hash among all that could be one
// for some way round. How far follows a slow swell of its own, so they
// gather in some quarters and are missing from others: evenly apart they
// stood along the horizon like the posts of a fence.
function pickOdd(lots, city) {
  const could = [], taken = {};
  for (const lot of lots) if (lot.floors !== null && !lot.place && lot.area > RELIEF[lot.district].odd.area && lot.landmark > CLEAR && (lot.corner || lot.rank >= 2 || lot.green || lot.water)) could.push(lot);
  // (highest first, so whatever outdoes a lot is soon found)
  could.sort((a, b) => b.u - a.u);
  const squares = new Squares(could);
  let self = null;
  const first = other => other.u > self.u && other.district === self.district;
  for (const lot of could) {
    const { odd } = RELIEF[lot.district], count = taken[lot.district] ?? 0;
    let apart = odd.apart * city.own[lot.district].apart * city.gather(lot.x, lot.y);
    if (odd.gather) apart *= lot.centre > .15 ? .5 : 1.25;
    self = lot;
    if (count >= (odd.most ?? Infinity) || squares.some(lot.x, lot.y, apart, first)) continue;
    taken[lot.district] = count + 1;
    lot.odd = true;
  }
}
// It keeps its neighbors' height at the foot and stands clear over them
function raiseOdd(lot, list) {
  const n = list.length, { floors } = RELIEF[lot.district].odd, sides = [];
  for (const other of [list[(lot.slot + 1) % n], list[(lot.slot + n - 1) % n]]) if (other !== lot && other.usual !== null && beside(other, lot)) sides.push(other.usual);
  lot.base = Math.max(2, sides.length ? Math.min(Math.max(...sides), Math.min(...sides) + STEP) : lot.usual);
  lot.floors = Math.max(lot.base + 3, Math.round(floors[0] + (floors[1] - floors[0]) * hash(lot.index, 11, 97) ** 1.5));
}
// A block's main tile and roof finish shade from one part of the district to
// the next. Most of its runs keep to them, and an estate to one of its own.
function paint(list, { own, patch }) {
  const { block } = list[0];
  let x = 0, y = 0;
  for (const lot of list) { x += lot.x; y += lot.y; }
  x /= list.length; y /= list.length;
  const drift = (hash(block, 3, 101) - .5) * .36, tile = clamp01(patch(x, y, 40) + drift), deck = clamp01(patch(x, y, 90) - drift), trim = hash(block, 4, 103) < .7 ? 0 : 1;
  for (const lot of list) {
    const o = own[lot.district], { run } = lot, main = run.tone < .65, { slot } = run.lots[0], alone = !run.estate && lot.v > .6;
    lot.tile = weighted(o.tiles, alone ? lot.u : main ? tile : hash(block, slot, 107));
    lot.deck = weighted(o.decks, alone ? hash(lot.index, 13, 113) : main ? deck : hash(block, slot, 109));
    lot.trim = o.trims[trim];
    if (o.planted && hash(lot.index, 15, 127) < PLANTED) lot.planted = o.planted;
  }
}

export function buildRelief() {
  const lots = [], blocks = new Map(), city = cityTraits(), greens = [];
  for (const { kerb } of CITY.parkPlans) if (kerb?.length >= 3) greens.push(polygonBounds(kerb));
  for (const { park, kerb } of CITY.blocks) if (park && kerb?.length >= 3) greens.push(polygonBounds(kerb));
  for (let i = 0; i < CITY.lots.length; i++) {
    const lot = readLot(i, greens);
    let list = blocks.get(lot.block);
    if (!list) blocks.set(lot.block, list = []);
    lot.slot = list.length; list.push(lot); lots.push(lot);
  }
  // How far each is from the middle of town, and from the tall landmarks
  const squares = new Squares(lots), tall = [];
  squares.measureTown(lots);
  for (const lot of lots) { lot.centre = 0; lot.landmark = Infinity; lot.held = Infinity; }
  for (const place of cityPlaces()) {
    if (place.lot !== undefined) lots[place.lot].place = true;
    if (place.block !== undefined) for (const lot of blocks.get(place.block) ?? []) lot.place = true;
    if (TALL_PLACES[place.type]) tall.push({ x: place.u, y: place.s, floors: Math.max(2, Math.floor((HOLD * (STANDS[place.type] ?? 50) - 5.4) / 3.6)) });
  }
  for (const p of tall) squares.some(p.x, p.y, QUIET, (lot, d) => {
    if (d < lot.landmark) lot.landmark = d;
    if (d < HELD && p.floors < lot.held) lot.held = p.floors;
  });
  // Local centers: busy corners far apart, out of the shadow of the middle of town
  const centres = [], pull = lot => lot.u + (lot.second >= 3 ? .5 : 0) + (lot.green ? .3 : 0);
  for (const lot of lots.filter(lot => lot.corner && lot.rank >= 3 && lot.town > OUT_OF_TOWN).sort((a, b) => pull(b) - pull(a))) {
    if (centres.length >= city.centres) break;
    if (!centres.some(other => Math.hypot(other.x - lot.x, other.y - lot.y) < ALONE)) centres.push({ x: lot.x, y: lot.y, radius: 110 + lot.v * 90, gain: .7 + hash(lot.index, 5, 77) * .6, lot: lot.index });
  }
  for (const c of centres) squares.some(c.x, c.y, c.radius, (lot, d) => { lot.centre = Math.max(lot.centre, c.gain * smooth(1 - d / c.radius)); });

  for (const list of blocks.values()) {
    for (const run of dealRuns(list, city)) raiseRun(run, city);
    easeSteps(list);
    openGaps(list);
    paint(list, city);
  }
  pickOdd(lots, city);
  for (const lot of lots) lot.usual = lot.floors;
  for (const lot of lots) if (lot.odd) raiseOdd(lot, blocks.get(lot.block));
  return { city: CITY.lots, lots, centres, tall, wave: city.wave };
}
let relief = null;
export const cityRelief = () => relief?.city === CITY.lots ? relief : relief = buildRelief();

// Everything the relief knows of a lot, by its index in CITY.lots:
//   floors, usual   how many it has over its ground floor, and would have if it
//                   were no odd one out (null in Downtown and Midtown)
//   odd, base       an odd building out, and the floor it steps in over
//   low             a gap in its row, and run.low a whole row one floor up
//   run             the neighbors it was built with: `estate` as one, `lots` in
//                   order round the block, `form` a hash to pick what they share
//   rank, second    the busiest streets it fronts, and whether it is on a
//                   corner, the water or a green (none known in the middle)
//   centre, town    the pull of a local center (0 to 1.3), and how far it is
//                   from Downtown and Midtown in meters
//   landmark, held  how far the nearest tall landmark is (Infinity past 150 m)
//                   and the most floors it leaves the lot (Infinity for any)
//   tile, deck, trim, planted   its roof's colors, `planted` null for most
//   u, v            hashes of its own, 0 to 1
export const lotRelief = index => cityRelief().lots[index];

// The stories each kind of building was drawn with before the relief had a say
const HEIGHTS = { brick: [2, 6], apartment: [3, 8], shop: [1, 2], warehouse: [1, 3], office: [6, 18], deco: [4, 12], townhouse: [2, 4], loft: [3, 5], pavilion: [1, 2], atrium: [5, 12] };
// Stories a block's street walls rise to, shared by its buildings
function blockFloors(block, storeys) {
  const random = seededRandom((block * 7919 + CITY.seed * 31) >>> 0);
  return integer(random, storeys[0], storeys[1]);
}
// How many stories are drawn for a lot's building: its block's, within what
// its kind allows, and no slender tower on a small footprint. In Downtown and
// Midtown they stand. Elsewhere the relief decides (see settle), but the draws
// are made as they always were, and what they came to still steers the ones
// after it: the shopfronts, walls and doors along every street follow them.
export function lotFloors({ lot, district, type, storeys, downtown, breadth, random }) {
  const [low, high] = HEIGHTS[type];
  let floors = Math.max(low, Math.min(high, blockFloors(lot.block, storeys) + integer(random, -1, 1)));
  if (CENTRE_STYLES.includes(district)) floors = centreFloors({ floors, district, downtown, random });
  else if (downtown < 1.6) floors += Math.round((1.6 - downtown) * 3 * random());
  return Math.max(Math.min(low, 2), Math.min(floors, Math.round(breadth * .9)));
}
// The kind of building and the floors a lot ends with, from those drawn for it:
// { type, floors, base }, with a `base` (the floors under the part that stands
// over it, all of them if it goes straight up) for an odd one out whose lot has
// room for it: `over` is that part's outline (see oddOutline). `hall` is a floor
// or two of shed on a huge lot, and a block round a court has 3 to 8.
export function settle(relief, { type, floors, breadth, court, hall, over }) {
  if (!relief || relief.floors === null || hall) return { type, floors, base: null };
  if (court) return { type, floors: Math.max(3, Math.min(relief.usual, 8)), base: null };
  if (over) {
    // (no taller than it is broad enough to be)
    const { types } = RELIEF[relief.district].odd, base = over.free ? 0 : relief.base, tall = Math.min(relief.floors, base + Math.round(over.breadth * .78));
    if (tall >= relief.usual + 2) return { type: types.includes(type) ? type : types[relief.v < .7 ? 0 : types.length - 1], floors: tall, base: base || tall };
  }
  const slender = Math.max(2, Math.round(breadth * .9));
  // A shop or a terraced house in a taller row is a block of flats over the
  // same front; a shed stays a shed, a floor or two under its neighbors
  let kind = type;
  if (relief.usual > MOST[type] && (type === 'shop' || type === 'townhouse' || (type === 'pavilion' && relief.district === 'Market district'))) kind = 'brick';
  return { type: kind, floors: Math.max(LEAST[kind] ?? 1, Math.min(relief.usual, MOST[kind] ?? 12, slender)), base: null };
}
