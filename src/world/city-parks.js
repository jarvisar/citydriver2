import { CITY, cityStyleDistrict } from './city.js';
import { randomAt, clamp } from './route.js';
import { deepestPoint } from '../mapgen/park-paths.js';
import { insidePolygon, distanceToPolyline, offsetPolygon, signedArea, calcPolygonArea, bufferPolyline } from '../mapgen/polygon-util.js';
import { difference, solids } from '../mapgen/booleans.js';

// What stands in each park and square beyond its lawn. A big park's walks
// are streets of the network (see mapgen/park-paths.js); here is its plaza,
// paved round a fountain or a bandstand, or its pond. A square is laid out
// on its own, as one of the city's open-air places (see city-places.js): walks
// in from its corners and the middles of its long sides to a paved circle,
// and in the circle and round it what the square is for. A fountain square
// has its fountain and a cafe's tables, a clocktower square its tower in the
// middle of a great dial, flower beds at its foot and a kiosk's tables, a
// sculpture garden its sculptures, a botanical garden a glasshouse among
// flower beds, and a market square rows of stalls. Trees line every square's
// edge. A paved square has a promenade under two rows of them all round,
// lawns between its walks, and planters and flower beds beside those; a lawn
// has its trees in groves. Trees, lamps
// and benches ask `parkClear` where they may stand.
export const SQUARE_WALK = 1.8;
// The square designs that are paved
const PAVED = new Set(['plaza', 'clock', 'farmersmarket']);
// Stall awnings and flower beds
export const STALL_COLOURS = ['#c9574a', '#d99a3e', '#4f8a78', '#5b76a8', '#b5577e'];
export const BED_COLOURS = ['#d8586b', '#e7b33f', '#b46fc4', '#f08a4b', '#e9e2d0'];

export const circle = (x, y, r, count = 24) => Array.from({ length: count }, (_, k) => ({ x: x + Math.cos(k / count * Math.PI * 2) * r, y: y + Math.sin(k / count * Math.PI * 2) * r }));
const distanceToRing = (p, ring) => distanceToPolyline(p, [...ring, ring[0]]);

// The direction of a polygon's longest edge, which a square's rows follow
function longestAxis(ring) {
  let best = 0, angle = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length > best) { best = length; angle = Math.atan2(b.y - a.y, b.x - a.x); }
  }
  return angle;
}

// Walks in from the corners (where the edge turns by more than 50 degrees)
// and, in a big square, the middle of every long side, to a circle `radius`
// round the center; and the circle itself.
function squareWalks(ring, centre, radius, long) {
  const n = ring.length, starts = [];
  for (let i = 0; i < n; i++) {
    const a = ring[(i - 1 + n) % n], p = ring[i], b = ring[(i + 1) % n];
    const turn = Math.atan2((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x), (p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y));
    if (turn > .87) starts.push(p);
  }
  if (long) for (let i = 0; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    if (Math.hypot(b.x - a.x, b.y - a.y) > 70) starts.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  }
  const walks = [], angles = [];
  for (const start of starts) {
    const dx = centre.x - start.x, dy = centre.y - start.y, length = Math.hypot(dx, dy);
    if (length < radius + 6) continue;
    // (the first of two walks that would fan out side by side from one
    // corner, under 22 degrees apart)
    const angle = Math.atan2(dy, dx);
    if (angles.some(other => Math.abs(Math.atan2(Math.sin(other - angle), Math.cos(other - angle))) < .38)) continue;
    angles.push(angle);
    // From just inside the square's edge to the circle
    walks.push([{ x: start.x + dx / length * .5, y: start.y + dy / length * .5 }, { x: centre.x - dx / length * radius, y: centre.y - dy / length * radius }]);
  }
  walks.push([...circle(centre.x, centre.y, radius, 32), circle(centre.x, centre.y, radius, 32)[0]]);
  return walks;
}

// A circus's garden is an island in the traffic: a walk in to its paved
// circle from each street that meets the circus, where the crossings are
function circusWalks(ring, centre, radius) {
  const walks = [], angles = [];
  for (const road of CITY.roads) {
    if (road.circus || road.kind === 'path') continue;
    for (const end of [road.points[0], road.points.at(-1)]) {
      const dx = end.x - centre.x, dy = end.y - centre.y, length = Math.hypot(dx, dy), angle = Math.atan2(dy, dx);
      if (length > 70 || length < 1 || angles.some(other => Math.abs(Math.atan2(Math.sin(other - angle), Math.cos(other - angle))) < .38)) continue;
      const ux = dx / length, uy = dy / length;
      let reach = radius;
      while (reach < 80 && insidePolygon({ x: centre.x + ux * (reach + .5), y: centre.y + uy * (reach + .5) }, ring)) reach += .5;
      if (reach < radius + 6) continue;
      angles.push(angle);
      walks.push([{ x: centre.x + ux * (reach - .5), y: centre.y + uy * (reach - .5) }, { x: centre.x + ux * radius, y: centre.y + uy * radius }]);
    }
  }
  walks.push([...circle(centre.x, centre.y, radius, 32), circle(centre.x, centre.y, radius, 32)[0]]);
  return walks;
}

// A square too narrow for a circle (a strip between two streets) is a
// linear garden: one walk down the middle of its length, following the strip
// wherever it has room for a walk with lawn either side, from end to end.
function stripWalk(ring, centre, axis) {
  const ux = Math.cos(axis), uy = Math.sin(axis), vx = -uy, vy = ux;
  // The inside of the strip across the axis at `t` along it: the widest span
  const across = t => {
    const bx = centre.x + ux * t, by = centre.y + uy * t, cuts = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const da = (a.x - bx) * ux + (a.y - by) * uy, db = (b.x - bx) * ux + (b.y - by) * uy;
      if ((da < 0) === (db < 0)) continue;
      const k = da / (da - db);
      cuts.push((a.x + (b.x - a.x) * k - bx) * vx + (a.y + (b.y - a.y) * k - by) * vy);
    }
    cuts.sort((a, b) => a - b);
    let best = null;
    for (let i = 0; i + 1 < cuts.length; i += 2) if (!best || cuts[i + 1] - cuts[i] > best.width) best = { width: cuts[i + 1] - cuts[i], x: bx + vx * (cuts[i] + cuts[i + 1]) / 2, y: by + vy * (cuts[i] + cuts[i + 1]) / 2 };
    return best;
  };
  let reach = 0;
  for (const p of ring) reach = Math.max(reach, Math.abs((p.x - centre.x) * ux + (p.y - centre.y) * uy));
  let run = [], best = [];
  for (let t = -reach + .5; t <= reach - .5; t += 2) {
    const span = across(t);
    if (span && span.width >= 2 * SQUARE_WALK + 3) run.push(span);
    else run = [];
    if (run.length > best.length) best = run.slice();
  }
  if (best.length < 8) return [];
  // (straightened between every third sample, where a strip's edges wobble)
  const walk = best.filter((p, i) => i % 3 === 0 || i === best.length - 1).map(({ x, y }) => ({ x, y }));
  if (!insidePolygon(walk[0], ring) || !insidePolygon(walk.at(-1), ring)) return [];
  // and carried on to just inside the edge at each end, to meet the pavement
  for (const end of [0, 1]) {
    const tip = end ? walk.at(-1) : walk[0], back = end ? walk.at(-2) : walk[1];
    const length = Math.hypot(tip.x - back.x, tip.y - back.y) || 1, dx = (tip.x - back.x) / length, dy = (tip.y - back.y) / length;
    let reach = 0;
    while (reach < 12 && insidePolygon({ x: tip.x + dx * (reach + .5), y: tip.y + dy * (reach + .5) }, ring)) reach += .25;
    if (reach >= 12 || reach < .5) continue;
    const out = { x: tip.x + dx * (reach - .25), y: tip.y + dy * (reach - .25) };
    if (end) walk.push(out); else walk.unshift(out);
  }
  return [walk];
}

// Which square is which: a botanical garden and a market in the two roomiest,
// a clocktower in a circus (or the square nearest downtown), a sculpture
// garden, a fountain square, and any more in turn. The garden, the market and
// the sculptures look first in the districts they belong in (the market
// landed in the Market district in 4 cities of 63, the garden in the Garden
// quarter in 9), among the squares with room for them.
function assignDesigns(entries) {
  const designs = new Map(), free = entries.filter(e => e.deep && e.deep.distance >= 9);
  const downtown = e => Math.hypot(e.centre.x - CITY.downtown.u, e.centre.y - CITY.downtown.s);
  const home = (list, styles) => { const style = e => cityStyleDistrict(e.centre.y, e.centre.x); return [...list.filter(e => styles.includes(style(e))), ...list.filter(e => !styles.includes(style(e)))]; };
  const roomy = list => list.filter(e => !e.circus).sort((a, b) => b.deep.distance - a.deep.distance);
  const take = (design, choose) => {
    const e = choose(free);
    if (!e) return;
    designs.set(e.index, design);
    free.splice(free.indexOf(e), 1);
  };
  take('garden', list => home(roomy(list), ['Garden quarter']).find(e => e.deep.distance >= 24));
  take('farmersmarket', list => home(roomy(list), ['Market district', 'Old town']).find(e => e.deep.distance >= 20));
  take('clock', list => list.find(e => e.circus) ?? list.slice().sort((a, b) => downtown(a) - downtown(b))[0]);
  take('art', list => {
    const civic = list.filter(e => ['Civic quarter', 'Garden quarter'].includes(cityStyleDistrict(e.centre.y, e.centre.x))), pool = civic.length ? civic : list;
    return list.find(e => e.circus) ?? pool[Math.floor(randomAt(list.length, 7411, CITY.seed) * pool.length)];
  });
  take('plaza', list => list.slice().sort((a, b) => downtown(a) - downtown(b))[0]);
  const rest = ['plaza', 'art', 'clock'], turn = Math.floor(randomAt(entries.length, 7412, CITY.seed) * 3);
  free.slice().sort((a, b) => a.index - b.index).forEach((e, i) => designs.set(e.index, e.circus ? 'plaza' : rest[(i + turn) % 3]));
  return designs;
}

// How wide a paved square's promenade is, between its edge and its lawns, by
// how far its middle is from its edge: 0 where there is no room for lawns
const promenadeWidth = d => d > 40 ? 17 : d > 24 ? 13 : d > 14 ? 8.5 : 0;
// The gaps between the walks round a square's circle, widest first
function walkGaps(walks, centre) {
  const angles = walks.filter(walk => walk.length === 2).map(([p]) => Math.atan2(p.y - centre.y, p.x - centre.x)).sort((a, b) => a - b);
  return angles.map((a, i) => { const wide = (angles[i + 1] ?? angles[0] + Math.PI * 2) - a; return { at: a + wide / 2, wide }; }).sort((a, b) => b.wide - a.wide);
}

// On one side of a walk, a planter where it comes to the lawns (`panels`) and a
// flower bed past that, clear of its lanterns and benches: those stand 9 m
// along it and every 26 m from there, and 22 and every 40 (see placeStreetFurniture)
function walkPlanting([a, b], side, panels, index) {
  const length = Math.hypot(b.x - a.x, b.y - a.y), tx = (b.x - a.x) / length, ty = (b.y - a.y) / length, planting = [];
  const beside = (t, across) => ({ x: a.x + tx * t - ty * side * across, y: a.y + ty * t + tx * side * across });
  const lawn = t => { const p = beside(t, SQUARE_WALK + 3.4); return panels.some(panel => insidePolygon(p, panel.outer)); };
  const free = (t, half) => ![[9, 26], [22, 40]].some(([from, every]) => Math.abs((t - from) - every * Math.max(0, Math.round((t - from) / every))) < half + 1.4);
  let start = 4;
  while (start < length && !lawn(start)) start += .5;
  if (start + 4 > length) return planting;
  const flank = [start - 1, start + .5, start - 2.5].find(t => t > 6 && free(t, 1.2));
  if (flank) planting.push({ kind: 'planter', ...beside(flank, SQUARE_WALK + 2), r: 1.4 });
  for (let t = Math.max(start, flank ?? 0) + 4; t < length - 4; t += 1) if (free(t, 2.3) && lawn(t - 2) && lawn(t + 2)) {
    planting.push({ kind: 'bed', ...beside(t, SQUARE_WALK + 1.6), yaw: Math.atan2(ty, tx), w: 4.6, d: 2.2, colour: BED_COLOURS[(index + Math.round(t) + (side > 0 ? 1 : 0)) % BED_COLOURS.length], r: 2.6 });
    break;
  }
  return planting;
}

// A point `along` the square's axis and `across` it from (x, y)
const onAxis = (x, y, angle, along, across) => ({ x: x + Math.cos(angle) * along - Math.sin(angle) * across, y: y + Math.sin(angle) * along + Math.cos(angle) * across });

export function squareLayout(park, design, index) {
  const lawn = park.lawn;
  if (lawn.length < 3) return null;
  const deep = deepestPoint(lawn);
  const ring = signedArea(lawn) > 0 ? lawn : lawn.slice().reverse();
  if (!deep || deep.distance < 9) {
    const walks = deep && !park.circus ? stripWalk(ring, deep.point, longestAxis(ring)) : [];
    return { design, walks, plaza: null, features: [], panels: [], paved: false };
  }
  const centre = deep.point, d = deep.distance, axis = longestAxis(ring), features = [];
  const random = (salt) => randomAt(index, 7420 + salt, CITY.seed);
  const circus = Boolean(park.circus);
  // The paved circle at the heart of the square, and what stands in it
  let radius;
  if (design === 'farmersmarket') radius = clamp(d * .5, 15, 26);
  else if (design === 'garden') radius = clamp(d * .5, 11, 19);
  else if (design === 'art') radius = clamp(d * .26, 8, 12);
  else if (design === 'clock' && !circus) radius = clamp(d * .36, 10.5, 15);
  else radius = clamp(d * .3, 9, circus ? 11 : 15);
  radius = Math.min(radius, d - 4);
  const walks = circus ? circusWalks(ring, centre, radius) : squareWalks(ring, centre, radius, d > 22);
  const inner = radius - SQUARE_WALK, gaps = walkGaps(walks, centre), promenade = PAVED.has(design) && !circus ? promenadeWidth(d) : 0;
  let terrace = null;
  if (design === 'plaza') {
    // A cafe's tables on the paving, on the side away from the busiest walk,
    // their parasols 3.9 m apart and a meter clear of the fountain's rim
    const cafes = !circus && inner >= 6.3, basin = Math.min(inner * .55, 7, cafes ? inner - 4.9 : Infinity);
    features.push({ kind: 'fountain', x: centre.x, y: centre.y, size: basin / 3.4, r: basin + .6 });
    if (cafes) {
      const turn = axis + Math.PI / 2 + (random(1) < .5 ? 0 : Math.PI), step = Math.max(.42, 3.9 / (inner - 1.5));
      for (let k = -1; k <= 1; k++) {
        const p = onAxis(centre.x, centre.y, turn + k * step, inner - 1.5, 0);
        features.push({ kind: 'cafe', x: p.x, y: p.y, yaw: turn + k * step, r: 1.8, colour: STALL_COLOURS[(index + k + 3) % STALL_COLOURS.length] });
      }
    }
  } else if (design === 'clock') {
    features.push({ kind: 'clocktower', x: centre.x, y: centre.y, yaw: axis, height: circus ? 14 : 17, r: 4.6 });
    // Four flower beds round its steps, inside the dial (see squareInlay),
    // and across the circle from it a kiosk with a cafe's tables either side,
    // on a terrace of its own between two walks
    if (!circus) for (let k = 0; k < 4; k++) {
      const angle = axis + Math.PI / 4 + k * Math.PI / 2, p = onAxis(centre.x, centre.y, angle, 7.6, 0);
      features.push({ kind: 'bed', x: p.x, y: p.y, yaw: angle + Math.PI / 2, w: 5.5, d: 2.2, colour: BED_COLOURS[(index + k % 2) % BED_COLOURS.length], r: 3 });
    }
    const spots = circus ? [] : gaps.filter(gap => gap.wide > 1.1).map(gap => ({ ...gap, ...onAxis(centre.x, centre.y, gap.at, radius + 5.9, 0) }));
    const spot = spots.map(p => ({ ...p, room: insidePolygon(p, ring) ? Math.min(distanceToRing(p, ring), 16) + p.wide : 0 })).sort((a, b) => b.room - a.room)[0];
    if (spot?.room > 9.5) {
      terrace = spot;
      features.push({ kind: 'kiosk', x: spot.x, y: spot.y, yaw: spot.at, r: 3.2 });
      [-8.8, -5.2, 5.2, 8.8].forEach((across, k) => {
        const p = onAxis(spot.x, spot.y, spot.at, -.6, across);
        features.push({ kind: 'cafe', x: p.x, y: p.y, yaw: spot.at, r: 1.8, colour: k % 3 ? '#f1e6cc' : STALL_COLOURS[index % STALL_COLOURS.length] });
      });
    }
  } else if (design === 'art') {
    // The centerpiece stands in a round pool; smaller works line the walks
    features.push({ kind: 'sculpture', x: centre.x, y: centre.y, yaw: axis, form: Math.floor(random(2) * 4), size: 1, pool: Math.min(inner - .4, 5.4), r: Math.min(inner, 6) });
    let form = Math.floor(random(3) * 4);
    for (const walk of walks.filter(walk => walk.length === 2)) {
      const [a, b] = walk, length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 22) continue;
      const t = .45, tx = (b.x - a.x) / length, ty = (b.y - a.y) / length, side = form % 2 ? 1 : -1;
      const x = a.x + (b.x - a.x) * t - ty * side * 5, y = a.y + (b.y - a.y) * t + tx * side * 5;
      if (!insidePolygon({ x, y }, ring) || distanceToRing({ x, y }, ring) < 5) continue;
      // facing the walk
      features.push({ kind: 'sculpture', x, y, yaw: Math.atan2(ty * side, tx * side), form: form++ % 4, size: .62, r: 2.4 });
    }
  } else if (design === 'garden') {
    // The glasshouse down the square's axis, in its paved circle
    const length = Math.min(inner * 1.62, 30), width = Math.min(inner * .78, 14);
    features.push({ kind: 'glasshouse', x: centre.x, y: centre.y, yaw: axis, w: length, d: width, r: Math.hypot(length, width) / 2 + 1 });
    // Beds of flowers beside the walks
    for (const walk of walks.filter(walk => walk.length === 2)) {
      const [a, b] = walk, length = Math.hypot(b.x - a.x, b.y - a.y), tx = (b.x - a.x) / length, ty = (b.y - a.y) / length;
      for (let t = 6; t + 6 < length - 3; t += 10) for (const side of [-1, 1]) {
        const x = a.x + tx * (t + 3) - ty * side * (SQUARE_WALK + 2.2), y = a.y + ty * (t + 3) + tx * side * (SQUARE_WALK + 2.2);
        if (!insidePolygon({ x, y }, ring) || distanceToRing({ x, y }, ring) < 4) continue;
        features.push({ kind: 'bed', x, y, yaw: Math.atan2(ty, tx), w: 6.5, d: 2.2, colour: BED_COLOURS[(features.length + index) % BED_COLOURS.length], r: 3.4 });
      }
    }
  } else if (design === 'farmersmarket') {
    // Rows of stalls across the circle, a bakery's kiosk at one end
    const kiosk = onAxis(centre.x, centre.y, axis, -(inner - 3.4), 0);
    // (its hatch, on its local -x, toward the stalls)
    features.push({ kind: 'kiosk', x: kiosk.x, y: kiosk.y, yaw: axis + Math.PI, r: 3.2 });
    for (let across = -inner + 5; across <= inner - 5; across += 9) for (let along = -inner + 5; along <= inner - 6; along += 6.5) {
      const p = onAxis(centre.x, centre.y, axis, along, across);
      if (Math.hypot(p.x - centre.x, p.y - centre.y) > inner - 3.2 || Math.hypot(p.x - kiosk.x, p.y - kiosk.y) < 7) continue;
      const k = features.length;
      features.push({ kind: 'stall', x: p.x, y: p.y, yaw: axis + (Math.round((across + inner) / 9) % 2 ? Math.PI : 0), colour: STALL_COLOURS[(k + index) % STALL_COLOURS.length], r: 2.4 });
    }
    for (const k of [-1, 1]) {
      const p = onAxis(kiosk.x, kiosk.y, axis, 4.5, k * 4.2);
      features.push({ kind: 'cafe', x: p.x, y: p.y, yaw: axis, r: 1.8, colour: '#f1e6cc' });
    }
  }
  // A paved square's lawns: inside its promenade, between its walks and
  // clear of the circle
  const straight = walks.filter(walk => walk.length === 2);
  let panels = [];
  if (promenade) {
    const inset = offsetPolygon(ring, -promenade), onTerrace = terrace && [-8.5, 8.5].map(across => onAxis(terrace.x, terrace.y, terrace.at, .4, across));
    if (inset.length >= 3) panels = difference([inset], solids([...straight.map(walk => bufferPolyline(walk, SQUARE_WALK + 2.6)), ...(terrace ? [bufferPolyline(onTerrace, 4.4)] : []),
      circle(centre.x, centre.y, radius + SQUARE_WALK + 4, 32)])).filter(piece => calcPolygonArea(piece.outer) > 90 && (deepestPoint(piece.outer)?.distance ?? 0) > 2.2);
    // Clipped trees in planters round the circle, between the walks, and the
    // planting beside those
    for (const { at, wide } of gaps) if (at !== terrace?.at) for (const k of wide > 1.7 ? [-1, 1] : wide > .75 ? [0] : []) {
      const p = onAxis(centre.x, centre.y, at + k * wide / 6, radius + 4.1, 0);
      features.push({ kind: 'planter', x: p.x, y: p.y, r: 1.4 });
    }
    for (const walk of straight) for (const side of [-1, 1]) features.push(...walkPlanting(walk, side, panels, index));
  }
  // Nothing out on the lawn stands in the way of another walk, nor two pieces in one spot
  for (let i = features.length - 1; i >= 0; i--) {
    const f = features[i];
    if (Math.hypot(f.x - centre.x, f.y - centre.y) < inner) continue;
    const half = f.kind === 'bed' ? f.d / 2 : f.kind === 'sculpture' ? 1.2 : 1.5;
    if (straight.some(walk => distanceToPolyline(f, walk) < SQUARE_WALK + half + .4)) features.splice(i, 1);
    else if (PAVED.has(design) && (distanceToRing(f, ring) < f.r + 2 || features.some((other, k) => k < i && Math.hypot(f.x - other.x, f.y - other.y) < f.r + other.r))) features.splice(i, 1);
  }
  return { design, walks, plaza: { x: centre.x, y: centre.y, radius: inner, kind: design }, features, panels, paved: PAVED.has(design), promenade, axis, circus };
}

// What is set in the paving of a square's circle, whose edge is `reach` from
// its middle: a band round its edge, and round a clocktower a dial's twelve
// hours between that and a second. Rings of points, apart from each other; a band has its inside as a hole.
export function squareInlay({ plaza, axis, circus }, reach) {
  const band = (r, wide) => ({ outer: circle(plaza.x, plaza.y, r, 48), holes: [circle(plaza.x, plaza.y, r - wide, 48).reverse()] }), inlay = [band(reach, .5)];
  if (plaza.kind !== 'clock' || circus) return inlay;
  inlay.push(band(reach - 3.7, .3));
  for (let hour = 0; hour < 12; hour++) {
    const quarter = hour % 3 === 0, angle = axis + hour * Math.PI / 6, half = quarter ? .55 : .28, from = reach - (quarter ? 3.4 : 2.5);
    inlay.push({ outer: [[from, -half], [reach - 1, -half], [reach - 1, half], [from, half]].map(([along, across]) => onAxis(plaza.x, plaza.y, angle, along, across)), holes: [] });
  }
  return inlay;
}

let parks = null;
export function cityParks() {
  if (parks) return parks;
  const squares = CITY.parkPlans.filter(park => park.square && park.lawn.length >= 3).map(park => {
    const deep = deepestPoint(park.lawn);
    return { index: park.index, deep, centre: deep?.point ?? park.lawn[0], circus: Boolean(park.circus), area: calcPolygonArea(park.lawn) };
  });
  const designs = assignDesigns(squares);
  parks = CITY.parkPlans.map((park, index) => {
    if (park.square) {
      const design = designs.get(index) ?? 'plaza';
      const layout = squareLayout(park, design, index) ?? { design, walks: [], plaza: null, features: [], panels: [], paved: false };
      return { park, index, ...layout, pond: null };
    }
    const layout = park.layout ?? {}, plaza = layout.plaza ?? null;
    return { park, index, design: 'park', walks: [], features: [], panels: [], plaza: plaza && plaza.kind !== 'pond' ? plaza : null, pond: layout.pond ?? null, loop: layout.loop ?? null };
  });
  return parks;
}

// Whether a point in a park is clear of its walks, plaza, pond and whatever
// stands in the square by `margin`
export function parkClear(entry, x, y, margin = 3) {
  const p = { x, y };
  if (entry.pond && (insidePolygon(p, entry.pond) || distanceToRing(p, entry.pond) < margin + 4)) return false;
  if (entry.plaza && Math.hypot(x - entry.plaza.x, y - entry.plaza.y) < entry.plaza.radius + SQUARE_WALK + margin) return false;
  for (const walk of entry.walks) if (distanceToPolyline(p, walk) < SQUARE_WALK + margin) return false;
  for (const feature of entry.features) if (Math.hypot(x - feature.x, y - feature.y) < feature.r + margin) return false;
  return true;
}

// The pond's edge, its water a little way down inside it
export const pondShore = pond => offsetPolygon(pond, -.6);
