import Vector from './vector.js';
import { insidePolygon, polygonBounds } from './polygon-util.js';

// The city's districts, decided in two passes. Before there are any streets
// the land is planned: the middle of town, how much land each district wants
// and roughly where its heart is, which the avenues need to know (an old
// town's wind). Once the avenues are traced the land is settled by superblocks,
// the pieces that the avenues, the river, the parks, and the shore cut it into.
// Each district is a few whole superblocks, so its borders run along streets
// and its shape comes from the city it is in.

// A raster cell's eight neighbors: the step to each across and up, and its length
const STEPS = [[-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1], [-1, -1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [1, 1, Math.SQRT2]];
const ACROSS = STEPS.map(step => step[0]), UP = STEPS.map(step => step[1]), LENGTH = STEPS.map(step => step[2]);
// Choosing the middle of town: what a meter nearer the middle of the land is
// worth against a meter further from the water, what fronting the water is
// worth to a city that would like to, in meters, and how far out it may be, in
// radii of the land, before it costs much more
const CENTRAL = .5, WATERFRONT = 110, OUTLYING = .4;
// Shares of the land: a bank the river cuts off has a district of its own
// from POCKET, a superblock under SCRAP joins the one beside it, and one over
// WIDE is cut in two
const POCKET = .045, SCRAP = .007, WIDE = .055;
// Superblocks sharing under this many cells of border only meet at a corner
const CORNER = 5;
// What may lie between two cells: a side street a superblock was cut along,
// or an avenue; and what a border there costs a meter (less round a big park)
const STREET = 1, AVENUE = 2, BORDER_COST = [2, 2, 1], PARK_COST = .4;
// Settling the superblocks: what the size of a district and the length of its
// borders count for against how well its superblocks suit it, how much worse a
// swap may leave things at first, and how many times round the city it goes;
// and how much better those within CORE meters of the middle of town suit downtown
const SIZE = .78, BORDER = .1, LOOSE = .02, ROUNDS = 40, CORE = 150, CORE_PULL = 5;

// How far each cell of a raster is from the nearest one `from` picks out, in
// cells (a chamfer distance)
function distances({ cols, rows, count }, from) {
  const far = new Float32Array(count).fill(Infinity);
  for (let i = 0; i < count; i++) if (from(i)) far[i] = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < count; k++) {
      const i = pass ? count - 1 - k : k, c = i % cols, r = (i - c) / cols;
      let least = far[i];
      for (let s = 0; s < 8; s++) {
        const dc = ACROSS[s], dr = UP[s];
        if ((pass ? dr < 0 || (dr === 0 && dc < 0) : dr > 0 || (dr === 0 && dc > 0))) continue;
        const nc = c + dc, nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const through = far[nr * cols + nc] + LENGTH[s];
        if (through < least) least = through;
      }
      far[i] = least;
    }
  }
  return far;
}
// The land cells of a list in pieces, stepping square from cell to cell
// wherever `open(from, to)` allows it
function flood({ cols, rows, count, land }, cells, open) {
  const seen = new Uint8Array(count), pieces = [];
  for (const start of cells) {
    if (seen[start]) continue;
    const piece = [start];
    seen[start] = 1;
    for (let k = 0; k < piece.length; k++) {
      const i = piece[k], c = i % cols, r = (i - c) / cols;
      for (let s = 0; s < 4; s++) {
        const nc = c + ACROSS[s], nr = r + UP[s], n = nr * cols + nc;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || seen[n] || !land[n] || !open(i, n)) continue;
        seen[n] = 1; piece.push(n);
      }
    }
    pieces.push(piece);
  }
  return pieces;
}

// The land on a raster over the domain, how far each cell is from the water,
// and its banks: the pieces the water leaves it in, the biggest first
export function landRaster(origin, dimensions, cell, onLand) {
  const cols = Math.ceil(dimensions.x / cell), rows = Math.ceil(dimensions.y / cell), count = cols * rows;
  const xOf = i => origin.x + (i % cols + .5) * cell, yOf = i => origin.y + (Math.floor(i / cols) + .5) * cell;
  const cellAt = (x, y) => Math.max(0, Math.min(rows - 1, Math.floor((y - origin.y) / cell))) * cols + Math.max(0, Math.min(cols - 1, Math.floor((x - origin.x) / cell)));
  const land = new Uint8Array(count), landCells = [], p = new Vector(0, 0);
  for (let i = 0; i < count; i++) { p.x = xOf(i); p.y = yOf(i); if (onLand(p)) { land[i] = 1; landCells.push(i); } }
  if (!landCells.length) { landCells.push(Math.floor(count / 2)); land[landCells[0]] = 1; }
  const raster = { origin, cell, cols, rows, count, xOf, yOf, cellAt, land, landCells };
  raster.shore = distances(raster, i => !land[i]);
  raster.banks = flood(raster, landCells, () => true).sort((a, b) => b.length - a.length);
  raster.bankOf = new Int16Array(count).fill(-1);
  raster.banks.forEach((cells, b) => { for (const i of cells) raster.bankOf[i] = b; });
  return raster;
}
function middleOf({ xOf, yOf }, cells) {
  let x = 0, y = 0;
  for (const i of cells) { x += xOf(i); y += yOf(i); }
  return new Vector(x / cells.length, y / cells.length);
}
function nearestCell({ xOf, yOf }, cells, p) {
  let nearest = cells[0], least = Infinity;
  for (const i of cells) { const d = (xOf(i) - p.x) ** 2 + (yOf(i) - p.y) ** 2; if (d < least) { least = d; nearest = i; } }
  return nearest;
}

// The middle of town, found from the land: somewhere about the middle of it
// and clear of the water. Each city has its own idea of both: how far its
// downtown stands back from the water (from under half of `reach`, downtown's
// own reach, to all of it), whether it would rather front the water than
// not, and how far from the middle of the land it may settle. Never on the
// shore itself, nor out at the island's edge.
function chooseCentre(raster, radius, reach, random) {
  const { landCells, xOf, yOf, shore, cell } = raster, n = landCells.length, scores = new Float64Array(n), land = middleOf(raster, landCells);
  const clear = reach * (.45 + .55 * random()), front = random() < .45 ? WATERFRONT : 0, wander = 50 + 150 * random();
  let best = -Infinity, deepest = 0;
  for (let k = 0; k < n; k++) {
    const i = landCells[k], inland = shore[i] * cell, away = Math.hypot(xOf(i) - land.x, yOf(i) - land.y);
    scores[k] = Math.min(inland, clear) + (inland >= clear ? front * Math.max(0, 1 - (inland - clear) / 300) : 0) - CENTRAL * away - 2 * Math.max(0, away - OUTLYING * radius);
    if (scores[k] > best) best = scores[k];
    deepest = Math.max(deepest, Math.min(inland, clear));
  }
  // (among the places within `wander` of the best, and only those as clear
  // of the water as it asks, or as any place is: wandering alone could give
  // up all of `clear` and settle on the shore, on one seed in 150)
  const choices = [];
  for (let k = 0; k < n; k++) if (scores[k] >= best - wander && shore[landCells[k]] * cell >= deepest - cell) choices.push(landCells[k]);
  const at = choices[Math.floor(random() * choices.length)];
  return new Vector(xOf(at), yOf(at));
}

// The plan, made before any street: `centre`, the middle of town, and
// `districts`, downtown first and Midtown second, each with its style, the
// share of the land it wants, its heart and its bank. options are the
// generator's `districts`.
export function planDistricts({ styles = [], downtown = null, midtown = null, shares = {}, prefer = {} }, raster, random) {
  const { cell, landCells, xOf, yOf, cellAt, shore, bankOf, banks } = raster, total = landCells.length, radius = Math.sqrt(total / Math.PI) * cell;
  const shareFor = style => { const [least, most] = shares[style] ?? [.1, .2]; return least + (most - least) * random(); };
  // (stretch: how much longer than wide it would like to be; turned: along
  // the streets round its heart, or across them)
  const district = (style, share) => ({ style, share, radius: radius * Math.sqrt(share), stretch: 1 + random() * 1.2, turned: random() < .5 });
  const downtownShare = downtown ? shareFor(downtown) : .1, centre = chooseCentre(raster, radius, radius * Math.sqrt(downtownShare) * .9, random);
  const home = Math.max(0, bankOf[cellAt(centre.x, centre.y)]), districts = [];
  if (downtown) {
    // (its heart is to one side of the middle of town, so it is not a disc
    // round it: the way, of three, that is nearest the middle of the land)
    const core = district(downtown, downtownShare), lean = (.2 + .3 * random()) * core.radius, land = middleOf(raster, landCells);
    const hearts = Array.from({ length: 3 }, () => { const way = random() * 2 * Math.PI; return new Vector(centre.x + Math.cos(way) * lean, centre.y + Math.sin(way) * lean); });
    // (contact: the border it wants with Midtown, in radii of the land)
    districts.push({ ...core, role: 'downtown', bank: home, heart: hearts.reduce((best, p) => p.distanceTo(land) < best.distanceTo(land) ? p : best), contact: .45 + .5 * random() });
    if (midtown) districts.push({ ...district(midtown, shareFor(midtown)), role: 'midtown', bank: home });
  }
  // The others take the rest of the land between them, in proportion
  const middle = districts.reduce((sum, d) => sum + d.share, 0), wants = styles.map(shareFor), scale = (1 - middle) / wants.reduce((sum, n) => sum + n, 0);
  const others = styles.map((style, k) => ({ ...district(style, wants[k] * scale),
    likes: { downtown: (prefer[style]?.downtown ?? 0) * (.5 + random()), water: (prefer[style]?.water ?? 0) * (.5 + random()) } }));
  // Each is on one bank, since a district hardly crosses the river: of all
  // the ways to share out the banks, the one that fits their sizes and the
  // styles' likings best
  const sites = banks.slice(0, 3).filter((cells, b) => b === home || cells.length > total * POCKET).map(cells => {
    let far = 0, inland = 0;
    for (const i of cells) { far += Math.hypot(xOf(i) - centre.x, yOf(i) - centre.y); inland += Math.min(1, shore[i] * cell / 300); }
    const bank = bankOf[cells[0]];
    return { bank, room: cells.length / total - (bank === home ? middle : 0), far: far / cells.length / radius, inland: inland / cells.length };
  });
  const likings = others.map(d => sites.map(site => 1.5 * (d.likes.downtown * site.far + d.likes.water * site.inland) + random() * .4));
  let best = -Infinity, chosen = [];
  for (let way = 0; way < sites.length ** others.length; way++) {
    const on = others.map((d, k) => Math.floor(way / sites.length ** k) % sites.length), taken = sites.map(() => 0);
    let score = 0;
    others.forEach((d, k) => { taken[on[k]] += d.share; score += likings[k][on[k]]; });
    sites.forEach((site, s) => {
      // (the center can fill a little room left over on its own bank)
      const room = Math.max(.01, site.room);
      score -= 1.2 * (taken[s] ? Math.max(room / taken[s], taken[s] / room) - 1 : site.bank === home ? room / .06 : 20);
    });
    if (score > best) { best = score; chosen = on; }
  }
  others.forEach((d, k) => { d.bank = sites[chosen[k]].bank; });
  for (const site of sites) {
    const here = others.filter(d => d.bank === site.bank), taken = here.reduce((sum, d) => sum + d.share, 0);
    for (const d of here) { d.share *= Math.max(.02, site.room) / taken; d.radius = radius * Math.sqrt(d.share); }
  }
  districts.push(...others);
  // Hearts: each takes the best of a few places on its bank for its likings,
  // clear of the others and the shore, and they go round three times
  const placed = districts.filter(d => d.heart), loose = districts.filter(d => !d.heart);
  for (let round = 0; round < 3; round++) for (const d of loose) {
    const cells = banks[d.bank];
    let most = -Infinity, heart = null;
    for (let tries = 0; tries < 40; tries++) {
      const i = cells[Math.floor(random() * cells.length)], p = new Vector(xOf(i), yOf(i)), away = p.distanceTo(centre) / radius, inland = shore[i] * cell;
      let score = d.role ? -4 * away : 1.2 * (d.likes.downtown * away + d.likes.water * Math.min(1, inland / 300));
      score -= 2 * Math.max(0, 1 - inland / (d.radius * .6));
      for (const other of placed) if (other !== d) score -= 3 * Math.max(0, 1 - p.distanceTo(other.heart) / (d.radius + other.radius));
      if (score > most) { most = score; heart = p; }
    }
    if (!d.heart) placed.push(d);
    d.heart = heart;
  }
  // How much a point is in a style's land, from 0 to 1, as far as is known
  const shareOf = style => {
    const d = districts.find(district => district.style === style);
    return point => Math.max(0, Math.min(1, 2.2 - 2.2 * Math.hypot(point.x - d.heart.x, point.y - d.heart.y) / d.radius));
  };
  return { centre, districts, radius, shareOf };
}

// The land cut into superblocks by the avenues, and each cell's superblock.
// `wanted[bank]` is how many districts a bank is to hold.
function cutSuperblocks(raster, avenues, parks, field, { centre, radius }, wanted) {
  const { origin, cell, cols, rows, count, xOf, yOf, cellAt, landCells, shore, banks, bankOf } = raster, total = landCells.length;
  // What lies between each cell and the next to its right, and the one above
  const right = new Uint8Array(count), above = new Uint8Array(count);
  const draw = (a, b, kind) => {
    const ax = (a.x - origin.x) / cell - .5, ay = (a.y - origin.y) / cell - .5, bx = (b.x - origin.x) / cell - .5, by = (b.y - origin.y) / cell - .5;
    for (let r = Math.max(0, Math.ceil(Math.min(ay, by))), end = Math.min(rows, Math.max(ay, by)); r < end; r++) {
      const c = Math.floor(ax + (bx - ax) * (r - ay) / (by - ay));
      if (c >= 0 && c < cols - 1) right[r * cols + c] = Math.max(right[r * cols + c], kind);
    }
    for (let c = Math.max(0, Math.ceil(Math.min(ax, bx))), end = Math.min(cols, Math.max(ax, bx)); c < end; c++) {
      const r = Math.floor(ay + (by - ay) * (c - ax) / (bx - ax));
      if (r >= 0 && r < rows - 1) above[r * cols + c] = Math.max(above[r * cols + c], kind);
    }
  };
  const open = (i, n) => !(n === i + 1 ? right[i] : n === i - 1 ? right[n] : n === i + cols ? above[i] : above[n]);
  for (const line of avenues) for (let i = 1; i < line.length; i++) draw(line[i - 1], line[i], AVENUE);
  const pieces = flood(raster, landCells, open);
  // One cut in two across the middle of its length, the way the side streets
  // there will run (or straight, where the field turns back). Whether it could be.
  const cut = index => {
    const cells = pieces[index], inside = new Set(cells), middle = middleOf(raster, cells), at = nearestCell(raster, cells, middle);
    // (not from the very middle of a cell: a line through it is on neither side of it, and leaks)
    const from = new Vector(xOf(at) + cell * .23, yOf(at) + cell * .31);
    let xx = 0, xy = 0, yy = 0;
    for (const i of cells) { const dx = xOf(i) - middle.x, dy = yOf(i) - middle.y; xx += dx * dx; xy += dx * dy; yy += dy * dy; }
    const spread = v => xx * v.x * v.x + 2 * xy * v.x * v.y + yy * v.y * v.y;
    const ways = p => { const tensor = field.samplePoint(p); return [tensor.getMajor(), tensor.getMinor()]; };
    const start = ways(from), family = spread(start[0]) < spread(start[1]) ? 0 : 1;
    for (const straight of [false, true]) {
      for (const sign of [1, -1]) {
        let p = from, way = start[family].clone().multiplyScalar(sign * cell);
        for (let k = 0; k < 200 && way.lengthSq() && inside.has(cellAt(p.x, p.y)); k++) {
          const next = p.clone().add(way), turned = straight ? way : ways(next)[family].multiplyScalar(cell);
          draw(p, next, STREET);
          way = turned.dot(way) < 0 ? turned.negate() : turned; p = next;
        }
      }
      const parts = flood(raster, cells, (i, n) => inside.has(n) && open(i, n));
      if (parts.every(part => part.length < cells.length * .85)) { pieces[index] = parts[0]; pieces.push(...parts.slice(1)); return true; }
    }
    return false;
  };
  for (let k = 0; k < pieces.length; k++) while (pieces[k].length > total * WIDE && cut(k));
  // (and at least two to a district, on a bank with few avenues)
  wanted.forEach((n, bank) => {
    for (let tries = 0; n && tries < 12; tries++) {
      const here = pieces.map((cells, k) => k).filter(k => bankOf[pieces[k][0]] === bank && pieces[k].length > total * SCRAP);
      if (here.length >= n * 2 || !here.length || !cut(here.reduce((most, k) => pieces[k].length > pieces[most].length ? k : most))) break;
    }
  });
  // The scraps, the smallest first, go with whichever neighbor they border most
  const of = new Int32Array(count).fill(-1);
  pieces.forEach((cells, k) => { for (const i of cells) of[i] = k; });
  for (const k of pieces.map((cells, k) => k).sort((a, b) => pieces[a].length - pieces[b].length)) {
    if (pieces[k].length >= total * SCRAP) break;
    const shared = new Map();
    for (const i of pieces[k]) for (const n of [i - 1, i + 1, i - cols, i + cols]) if (of[n] >= 0 && of[n] !== k && bankOf[n] === bankOf[i]) shared.set(of[n], (shared.get(of[n]) ?? 0) + 1);
    if (!shared.size) continue;
    const [into] = [...shared].reduce((most, entry) => entry[1] > most[1] ? entry : most);
    for (const i of pieces[k]) { of[i] = into; pieces[into].push(i); }
    pieces[k] = [];
  }
  const planted = new Uint8Array(count);
  for (const park of parks) {
    const b = polygonBounds(park);
    for (const i of landCells) { const p = { x: xOf(i), y: yOf(i) }; if (p.x > b.minX && p.x < b.maxX && p.y > b.minY && p.y < b.maxY && insidePolygon(p, park)) planted[i] = 1; }
  }
  // Each with its share of the land (less any big park), its middle, how far it
  // is from the water, its share of the ground round the middle of town, and
  // what the border with each neighbor costs
  const superblocks = pieces.filter(cells => cells.length).map(cells => ({ cells, bank: bankOf[cells[0]], at: middleOf(raster, cells), links: new Map(), owner: -1,
    share: cells.reduce((sum, i) => sum + 1 - planted[i], 0) / total, inland: cells.reduce((sum, i) => sum + shore[i], 0) / cells.length * cell / radius,
    core: cells.filter(i => (xOf(i) - centre.x) ** 2 + (yOf(i) - centre.y) ** 2 < CORE ** 2).length * cell * cell / (Math.PI * CORE ** 2) }));
  superblocks.forEach(({ cells }, k) => { for (const i of cells) of[i] = k; });
  for (const i of landCells) for (const [n, line] of [[i + 1, right[i]], [i + cols, above[i]]]) {
    if (n >= count || of[n] < 0 || of[n] === of[i] || bankOf[n] !== bankOf[i]) continue;
    const cost = (planted[i] !== planted[n] ? PARK_COST : BORDER_COST[line]) * cell / radius;
    for (const [a, b] of [[of[i], of[n]], [of[n], of[i]]]) {
      const link = superblocks[a].links.get(b) ?? { cost: 0, cells: 0 };
      link.cost += cost; link.cells++; superblocks[a].links.set(b, link);
    }
  }
  // (two that only meet at a corner, across a junction, are not neighbors)
  superblocks.forEach(({ links }, a) => {
    if (![...links.values()].some(link => link.cells >= CORNER)) return;
    for (const [b, link] of links) if (link.cells < CORNER && superblocks[b].links.size > 1) { links.delete(b); superblocks[b].links.delete(a); }
  });
  for (const { links } of superblocks) for (const [b, link] of links) links.set(b, link.cost);
  return { superblocks, superblockOf: of };
}

// The superblocks shared out. Each district grows from the one its heart is
// in, downtown first and then whichever is shortest of land; then those on the
// borders change hands wherever that suits better, going by how near a
// superblock is to a district's heart, how much land the district has against
// what it wants, and how long its borders are. No district is cut in two, and
// superblock `middle` stays downtown. Returns the share each district has.
function arrange(superblocks, { districts, centre }, middle, random) {
  const town = districts.findIndex(d => d.role === 'downtown'), held = districts.map(() => 0);
  const suits = superblocks.map(({ at, inland, core }) => districts.map(d => {
    const dx = (at.x - d.heart.x) / d.radius, dy = (at.y - d.heart.y) / d.radius, along = dx * d.axis.x + dy * d.axis.y, across = dx * d.axis.y - dy * d.axis.x;
    const near = Math.min(9, along * along / d.stretch + across * across * d.stretch);
    // (the center goes by how near it is to the middle of town too)
    if (!d.role) return near - 4 * Math.min(0, d.likes.water) * inland;
    const out = (at.x - centre.x) ** 2 + (at.y - centre.y) ** 2;
    return d.role === 'downtown' ? 3 * near + out / d.radius ** 2 - CORE_PULL * core : near + 3.5 * out / (d.radius + districts[town].radius) ** 2;
  }));
  // Borders cost more round downtown, which is compact; and it wants one with
  // Midtown of a certain length, and misses what there is less
  const joined = (a, b) => Boolean(a !== b && districts[a].role && districts[b].role);
  const price = (a, b) => a === b ? 0 : joined(a, b) ? 1.5 : a === town || b === town ? 2 : 1;
  const missed = length => town < 0 ? 0 : 6 * Math.max(0, districts[town].contact - length);
  // How much of its border a superblock has with each district
  const bordersOf = u => {
    const borders = new Map();
    for (const [v, length] of superblocks[u].links) { const d = superblocks[v].owner; if (d >= 0) borders.set(d, (borders.get(d) ?? 0) + length); }
    return borders;
  };
  let contact = 0;
  const give = (u, d) => {
    const block = superblocks[u], from = block.owner;
    for (const [other, length] of bordersOf(u)) contact += length * (joined(d, other) - (from >= 0 && joined(from, other)));
    if (from >= 0) held[from] -= block.share;
    block.owner = d; held[d] += block.share;
  };
  // The free superblock beside a district's land that suits it best
  const next = d => {
    let best = Infinity, choice = -1;
    superblocks.forEach((block, u) => {
      const shared = block.owner < 0 ? bordersOf(u).get(d) : 0;
      if (shared && suits[u][d] - shared < best) { best = suits[u][d] - shared; choice = u; }
    });
    return choice;
  };
  districts.forEach((d, k) => {
    let first = k === town ? middle : -1, nearest = Infinity;
    if (first < 0) superblocks.forEach((block, u) => {
      const away = block.at.distanceTo(d.heart);
      if (block.owner >= 0 || block.bank !== d.bank || !block.share || away >= nearest || (d.role && !bordersOf(u).has(town))) return;
      nearest = away; first = u;
    });
    if (first >= 0) give(first, k);
    if (k === town) for (let u = next(k); u >= 0 && held[k] + superblocks[u].share / 2 < d.share; u = next(k)) give(u, k);
  });
  for (;;) {
    let least = Infinity, taker = -1, block = -1;
    districts.forEach((d, k) => {
      const u = held[k] / d.share < least ? next(k) : -1;
      if (u >= 0) { least = held[k] / d.share; taker = k; block = u; }
    });
    if (block < 0) break;
    give(block, taker);
  }
  // (whether a district is still in one piece without a superblock)
  const whole = (u, d) => {
    const rest = superblocks.map((block, v) => v).filter(v => v !== u && superblocks[v].owner === d), seen = new Set(rest.slice(0, 1));
    for (const v of seen) for (const n of superblocks[v].links.keys()) if (n !== u && superblocks[n].owner === d) seen.add(n);
    return rest.length > 0 && seen.size === rest.length;
  };
  const off = (d, more) => (d === town ? 5 : districts[d].role ? 3 : 1) * ((held[d] + more) / districts[d].share - 1) ** 2;
  for (let round = 0; round < ROUNDS; round++) for (let k = 0; k < superblocks.length; k++) {
    const u = Math.floor(random() * superblocks.length), { share, owner: from } = superblocks[u], slack = Math.max(0, LOOSE * (1 - round / (ROUNDS * .8))) * random();
    if (from < 0 || (u === middle && from === town)) continue;
    const borders = bordersOf(u);
    let best = slack, to = -1;
    for (const d of borders.keys()) {
      if (d === from) continue;
      let border = 0, meets = 0;
      for (const [other, length] of borders) { border += length * (price(d, other) - price(from, other)); meets += length * (joined(d, other) - joined(from, other)); }
      const change = share * (suits[u][d] - suits[u][from]) + SIZE * (off(d, share) + off(from, -share) - off(d, 0) - off(from, 0)) + BORDER * (border + missed(contact + meets) - missed(contact));
      if (change < best) { best = change; to = d; }
    }
    if (to >= 0 && whole(u, from)) give(u, to);
  }
  return held;
}

// The plan settled on the land, once the avenues (polylines) are traced and
// the big parks (polygons) chosen. Returns the districts, which one is where,
// and `downtown`: its middle and the radius of a circle as big as it is.
export function settleDistricts(plan, raster, { avenues, parks = [], field, random }) {
  const { origin, cell, cols, rows, count, xOf, yOf, cellAt, land, landCells, shore, banks } = raster, { districts, radius } = plan;
  const { superblocks, superblockOf } = cutSuperblocks(raster, avenues, parks, field, plan, banks.map((cells, b) => districts.filter(d => d.bank === b).length));
  for (const d of districts) { const tensor = field.samplePoint(d.heart), way = d.turned ? tensor.getMinor() : tensor.getMajor(); d.axis = way.lengthSq() ? way : new Vector(1, 0); }
  const held = arrange(superblocks, plan, superblockOf[cellAt(plan.centre.x, plan.centre.y)], random);
  const owner = new Int16Array(count).fill(-1);
  for (const block of superblocks) for (const i of block.cells) owner[i] = block.owner;
  // A pocket the river cuts off goes whole with one of the districts across
  // the water, the biggest that fronts a good part of it (not downtown)
  if (districts.length) for (const pocket of banks) {
    if (owner[pocket[0]] >= 0) continue;
    const fronts = districts.map(() => 0);
    for (let j = 0; j < pocket.length; j += 7) {
      const c = pocket[j] % cols, r = Math.floor(pocket[j] / cols);
      let nearest = Infinity, across = -1;
      for (const block of superblocks) if (block.owner >= 0 && districts[block.owner].role !== 'downtown') for (let k = 0; k < block.cells.length; k += 5) {
        const n = block.cells[k], d = (n % cols - c) ** 2 + (Math.floor(n / cols) - r) ** 2;
        if (d < nearest) { nearest = d; across = block.owner; }
      }
      if (across >= 0) fronts[across]++;
    }
    const most = Math.max(...fronts), into = fronts.reduce((best, n, k) => n > most * .4 && (best < 0 || held[k] > held[best]) ? k : best, -1);
    for (const i of pocket) owner[i] = Math.max(0, into);
  }
  const cellsOf = k => landCells.filter(i => owner[i] === k);
  const neighbourhoods = districts.map(({ style, heart }, k) => {
    const cells = cellsOf(k), at = cells.length ? nearestCell(raster, cells, middleOf(raster, cells)) : cellAt(heart.x, heart.y);
    return { style, centre: new Vector(xOf(at), yOf(at)), share: cells.length / landCells.length };
  });
  // The middle of town is where it was planned if downtown came out well
  // round it, else where avenues meet nearest the middle of downtown
  let downtown = null;
  const core = districts.findIndex(d => d.role === 'downtown');
  if (core >= 0) {
    const reach = districts[core].radius, deep = distances(raster, i => land[i] === 1 && owner[i] !== core);
    let hub = plan.centre;
    if (deep[cellAt(hub.x, hub.y)] * cell < reach * .25) {
      const cells = cellsOf(core).filter(i => i % cols < cols - 1 && i + cols < count), middle = middleOf(raster, cells);
      let most = -Infinity;
      for (const i of cells) {
        const p = new Vector(xOf(i) + cell / 2, yOf(i) + cell / 2), meeting = new Set([i, i + 1, i + cols, i + cols + 1].map(n => superblockOf[n])).size;
        const score = (meeting > 2 ? 1 : 0) + 2 * Math.min(1, deep[i] * cell / (reach * .4)) - (p.distanceTo(middle) + p.distanceTo(plan.centre)) / reach + Math.min(1, shore[i] * cell / 200);
        if (score > most) { most = score; hub = p; }
      }
    }
    downtown = { x: hub.x, y: hub.y, radius: radius * Math.sqrt(neighbourhoods[core].share) };
  }
  // The water, and the ground past the ring road, go with the nearest land
  const queue = [];
  for (let i = 0; i < count; i++) if (owner[i] >= 0) queue.push(i);
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k], c = i % cols, r = (i - c) / cols;
    for (let s = 0; s < 8; s++) {
      const nc = c + ACROSS[s], nr = r + UP[s], n = nr * cols + nc;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || owner[n] >= 0) continue;
      owner[n] = owner[i]; queue.push(n);
    }
  }
  const neighbourhoodAt = (x, y) => Math.max(0, owner[cellAt(x, y)]);
  const districtAt = (x, y) => districts[neighbourhoodAt(x, y)]?.style ?? null;
  // A whole block is in the district `point` is in (or `style`'s), the borders
  // that cross it moved to its streets. Returns that district's style.
  const claim = (polygon, point, style = null) => {
    const k = style ? districts.findIndex(d => d.style === style) : neighbourhoodAt(point.x, point.y), b = polygonBounds(polygon);
    for (let r = Math.max(0, Math.ceil((b.minY - origin.y) / cell - .5)), end = Math.min(rows - 1, Math.floor((b.maxY - origin.y) / cell - .5)); r <= end; r++) {
      const y = origin.y + (r + .5) * cell, crossings = [];
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const p = polygon[i], q = polygon[j];
        if ((p.y > y) !== (q.y > y)) crossings.push(p.x + (y - p.y) * (q.x - p.x) / (q.y - p.y));
      }
      crossings.sort((p, q) => p - q);
      for (let n = 0; n + 1 < crossings.length; n += 2) {
        for (let c = Math.max(0, Math.ceil((crossings[n] - origin.x) / cell - .5)), last = Math.min(cols - 1, Math.floor((crossings[n + 1] - origin.x) / cell - .5)); c <= last; c++) owner[r * cols + c] = k;
      }
    }
    return districts[k]?.style ?? null;
  };
  // How much a point is in a style's district, from 0 to 1: its cells,
  // blurred over a street and looked up bilinearly (the streets ask at every
  // step they trace)
  const shareOf = style => {
    let grid = Float32Array.from(owner, k => districts[k]?.style === style ? 1 : 0);
    const reach = 2;
    for (const step of [1, cols, 1, cols]) {
      const out = new Float32Array(count), wide = step === 1 ? cols : rows;
      for (let i = 0; i < count; i++) {
        const at = step === 1 ? i % cols : Math.floor(i / cols);
        let sum = 0, n = 0;
        for (let k = Math.max(-reach, -at), end = Math.min(reach, wide - 1 - at); k <= end; k++) { sum += grid[i + k * step]; n++; }
        out[i] = sum / n;
      }
      grid = out;
    }
    return point => {
      const fx = Math.max(0, Math.min(cols - 1.001, (point.x - origin.x) / cell - .5)), fy = Math.max(0, Math.min(rows - 1.001, (point.y - origin.y) / cell - .5));
      const c = Math.floor(fx), r = Math.floor(fy), tx = fx - c, ty = fy - r, at = (cc, rr) => grid[rr * cols + cc];
      return (at(c, r) * (1 - tx) + at(c + 1, r) * tx) * (1 - ty) + (at(c, r + 1) * (1 - tx) + at(c + 1, r + 1) * tx) * ty;
    };
  };
  return { neighbourhoods, neighbourhoodAt, districtAt, shareOf, claim, downtown };
}
