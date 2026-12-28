import * as THREE from 'three';
import { crownSign, COMMERCIAL } from './city-building-signs.js';
import { integer, edgeLength, cornerAngle, insidePoint, edgeFacade, edgeWindows, windowBays, cornice, wallTop } from './city-building-parts.js';
import { PAVEMENT_LEVEL as G } from './city-route.js';
import { footprintSolids } from './colliders.js';
import { centreTopSteps, upperFloorsSteps } from './city-towers.js';
import { CITY, CENTRE_STYLES } from './city.js';
import { randomAt, seededRandom } from './route.js';
import { circle, gabled, rectangle, spire, turned } from './city-shapes.js';
import { RoofFaces, GLAZING, fourCorners, eavesSide, ridgeRows, ridgedRoof, skirtRun, skirtRoof, dormer, chimney, ridgeLantern, standingWall, gableProfile, sawtoothRoof, vaultRoof, turret, smokestack, waterTank, rooftopSolid, tieredSolids } from './city-roof-forms.js';
import { averagePoint, insidePolygon, offsetPolygon, offsetPolygonMapped, calcPolygonArea, distanceToPolyline, isSimple } from '../mapgen/polygon-util.js';

// What stands over a building's walls: its roof, pitched or flat, and what is
// up there. (A building stepped back over a podium is city-towers.js's, the
// shapes the roofs are made of city-roof-forms.js's.)

// Which buildings could have a pitched roof, and along which wall, before any
// of them went by the relief. Kept for the draws only (see drawTop).
const PITCHED_TYPES = new Set(['townhouse', 'brick', 'shop', 'apartment', 'loft', 'warehouse', 'pavilion']);
function pitchedEaves(footprint, street, shed) {
  if (footprint.length !== 4) return -1;
  if (footprint.some((p, i) => Math.abs(cornerAngle(footprint, i) - Math.PI / 2) > .6)) return -1;
  const length = i => edgeLength(footprint, i % 4);
  let eave;
  if (shed) eave = length(0) + length(2) >= length(1) + length(3) ? 0 : 1;
  else {
    eave = -1;
    for (let i = 0; i < 4; i++) if (street[i] && (eave < 0 || length(i) > length(eave))) eave = i;
    if (eave < 0) return -1;
  }
  const direction = i => { const a = footprint[i % 4], b = footprint[(i + 1) % 4], l = length(i) || 1; return { x: (b.x - a.x) / l, y: (b.y - a.y) / l }; };
  const d0 = direction(eave), d2 = direction(eave + 2);
  if (d0.x * -d2.x + d0.y * -d2.y < Math.cos(.35)) return -1;
  const span = Math.min(length(eave + 1), length(eave + 3));
  if (span < 4.5 || Math.max(length(eave + 1), length(eave + 3)) > (shed ? 42 : 18) || Math.min(length(eave), length(eave + 2)) < 3.5) return -1;
  return eave;
}
// A roof used to be drawn from the lot's own stream, ahead of its shopfront
// and its walls. The draws are still made, on what was drawn before them, so
// those stay as they are along every street; planTop decides the roof.
export function drawTop({ footprint, street, court, house, type, floors, area, random }) {
  if (house || court.length) return;
  if (floors >= 6 && area > 260 && (type === 'deco' || type === 'office' || type === 'atrium' || (type === 'apartment' && random() < .38))) return;
  if (floors <= 6 && PITCHED_TYPES.has(type) && pitchedEaves(footprint, street, type === 'warehouse' || type === 'pavilion') >= 0) random();
}

// Each district's roofs. `forms` are the shares of its buildings under a kind
// of roof, each a range the city takes its own share from; the rest are flat.
// `ridge` is whatever ridged or hipped roof suits the shape (see ridgeRoof),
// `works` a shed's. Then how steep they are (the rise over half the span), the
// share of ridged roofs with dormers and with a chimney, of narrow
// four-sided houses with their gable to the street, and of street corners
// with a turret.
const ROOFSCAPE = {
  'Old town': { forms: { ridge: [.68, .78], mansard: [.07, .14] }, pitch: [.6, .76], dormers: .34, chimney: .62, front: [.15, .55], turret: .09 },
  'Market district': { forms: { ridge: [.5, .6], mansard: [.02, .06] }, pitch: [.48, .64], dormers: .22, chimney: .52, front: [.08, .4], turret: .07 },
  'Garden quarter': { forms: { ridge: [.88, .95] }, pitch: [.42, .6], dormers: .3, chimney: .62, front: [0, 0], turret: 0 },
  'Warehouse district': { forms: { ridge: [.34, .5], works: [.72, .86] }, pitch: [.3, .4], dormers: 0, chimney: 0, front: [0, 0], turret: 0 },
  'Civic quarter': { forms: { mansard: [.42, .5], ridge: [.2, .3] }, pitch: [.5, .62], dormers: .3, chimney: .45, front: [0, 0], turret: .14 },
};
// Never pitched: glass offices, and a deco block has a mansard or a parapet
const GLASS = new Set(['office', 'atrium']);
// The most floors under a ridged roof and under a mansard
const RIDGED = 7, MANSARD = 9;
const EAVES = .42, COPPER = '#6f9a8b';
const MANSARD_RUN = 1.45, MANSARD_RISE = 3.1;
// A shed's roof is low, with no chimney or dormers (a pavilion in the gardens is a house)
const isShed = (type, district) => type === 'warehouse' || (type === 'pavilion' && district !== 'Garden quarter');
// A leaning of the city's own between two shares
const leaning = ([least, most], salt) => least + (most - least) * randomAt(salt, 5, CITY.seed);
// Another number from a hash already between 0 and 1
const again = (u, by) => u * by % 1;

// A roof with a ridge for a footprint, whatever its shape: over four walls a
// gable, following the front round a bend, or hips; over a corner building's
// wings or anything odder one that slopes in from every open wall
function ridgeRoof({ footprint, street, closed, area, district, shed, u, own, scape, frontage, hips = true }) {
  const corners = fourCorners(footprint), pitch = scape.pitch[0] + (scape.pitch[1] - scape.pitch[0]) * again(u, 53);
  if (corners) {
    const straight = footprint.length === 4;
    // (a detached house most often has hips: see hipRoof)
    if (hips && straight && !shed && (district === 'Garden quarter' ? again(u, 31) < .5 : district === 'Civic quarter') && area < 620) return { roofType: 'hip', rise: 4.2, pitch: pitch * .5 };
    const across = !shed && frontage < 12 && again(u, 89) < leaning(scape.front, district.length) ? eavesSide(footprint, street, corners, { across: true, deep: 13 }) : -1;
    const eaves = across >= 0 ? across : eavesSide(footprint, street, corners, { long: shed, deep: shed ? 34 : 19 });
    if (eaves >= 0) {
      const rows = ridgeRows(footprint, corners, eaves), half = rows.reduce((sum, { p, q }) => sum + Math.hypot(p.x - q.x, p.y - q.y), 0) / rows.length / 2;
      return { roofType: across >= 0 ? 'front' : straight ? 'gable' : 'bent', corners, eaves, rise: Math.max(1.5, Math.min(shed ? 4.2 : 5.3, half * pitch)), lantern: shed && own < .75 };
    }
  }
  let around = 0;
  for (let i = 0; i < footprint.length; i++) around += edgeLength(footprint, i);
  const run = area < 760 ? skirtRun(footprint, closed, Math.min(6.2, 1.84 * area / around)) : 0;
  return run >= 2 ? { roofType: 'skirt', run, rise: Math.max(1.5, run * pitch) } : null;
}
// The roof of a shed: teeth to the north, a round back, or a low ridge with a
// lantern along it
function worksRoof(given) {
  const { footprint, street, floors, u } = given, corners = fourCorners(footprint), which = again(u, 71);
  if (footprint.length === 4 && corners && floors <= 3 && which < .56) {
    const eaves = eavesSide(footprint, street, corners, { long: true, deep: 34 });
    if (eaves >= 0) {
      const long = edgeLength(footprint, eaves), deep = edgeLength(footprint, (eaves + 1) % 4);
      if (which < .42 && long > 13) return { roofType: 'sawtooth', corners, eaves, rise: 2.5 };
      if (which >= .42 && deep > 8 && deep < 24) return { roofType: 'vault', corners, eaves, rise: Math.min(5, deep * .27) };
    }
  }
  return corners || which < .5 ? ridgeRoof({ ...given, shed: true }) : null;
}
// The top a building is planned with: its kind of roof (`roofType`: flat,
// terrace, odd, hip, gable, bent, front, skirt, mansard, sawtooth or vault),
// what that needs to be laid (`corners` and `eaves` its four corners and the
// side its eaves run along, `run` how far a sloping one comes in, `rise` how
// far it stands over the walls), the floors under any setback, and its
// colors: `roof` over all of it, `deck` over a lower part, and `trim` for its
// cornices and eaves. An estate's are alike (see city-relief.js): it goes by
// its run's hash. `closed` are the walls that stand against the next lot's.
export function planTop({ footprint, street, closed, court, house, type, floors, base, area, district, relief, seed }) {
  const own = randomAt(seed >>> 8, 7480), estate = Boolean(relief?.run.estate), u = estate ? relief.run.form : own, scape = ROOFSCAPE[district];
  const colours = { deck: relief?.planted ?? relief?.deck ?? '#8f9593', trim: relief?.trim ?? '#d6c9b1' }, tile = relief?.tile ?? '#6b7883', flat = relief?.deck ?? '#8f9593';
  const whole = { eaves: -1, setbackFloors: floors, closed, ...colours };
  // (what breaks its line, alike down an estate)
  const roll = salt => randomAt(seed >>> 8, salt), alike = by => estate ? again(relief.run.form, by) : roll(7480 + by);
  const quiet = (relief?.landmark ?? Infinity) > 120;
  const extras = scape ? { dormers: alike(37) < scape.dormers, chimney: roll(7487) < scape.chimney, turret: quiet && !GLASS.has(type) && relief?.corner && roll(7488) < scape.turret + (district === 'Civic quarter' && relief.second >= 3 ? .4 : 0) } : {};
  if (base) return { ...whole, roofType: 'odd', setbackFloors: Math.min(base, floors), roof: tile, rise: 7 };
  const shed = isShed(type, district), frontage = footprint.reduce((sum, p, i) => sum + (street[i] ? edgeLength(footprint, i) : 0), 0), given = { footprint, street, closed, area, type, floors, district, shed, u, own, scape, frontage };
  // (a detached house has hips, or now and then a gable at each end)
  if (house) {
    const gabled = scape && again(u, 41) < .2 ? ridgeRoof({ ...given, hips: false }) : null;
    if (gabled?.roofType === 'gable') return { ...whole, ...extras, roof: tile, ...gabled };
    return { ...whole, ...extras, roofType: 'hip', roof: tile, rise: 4.2, pitch: scape ? scape.pitch[0] * .8 + (scape.pitch[1] - scape.pitch[0] * .8) * alike(53) : .42 };
  }
  // Downtown's and Midtown's step back over a podium (see city-towers.js)
  if (CENTRE_STYLES.includes(district)) {
    if (!court.length && floors >= 6 && area > 260 && (COMMERCIAL.has(type) || (type === 'apartment' && own < .38))) return { ...whole, roofType: 'terrace', setbackFloors: Math.max(2, Math.floor(floors * .57)), roof: flat, rise: 1 };
    return { ...whole, roofType: 'flat', roof: relief?.planted ?? flat, rise: 1 };
  }
  let at = u, form = null;
  if (scape && !court.length && !GLASS.has(type)) for (const [kind, range] of Object.entries(scape.forms)) {
    if (kind === 'works' ? !shed : district === 'Warehouse district' && shed) continue;
    if ((at -= leaning(range, kind.length + district.length)) < 0) { form = kind; break; }
  }
  let made = null;
  if (form === 'mansard' && floors >= 2 && floors <= MANSARD && skirtRun(footprint, closed, MANSARD_RUN) === MANSARD_RUN) made = { roofType: 'mansard', run: MANSARD_RUN, rise: MANSARD_RISE };
  else if (form === 'ridge' && floors <= RIDGED && type !== 'deco') made = ridgeRoof(given);
  else if (form === 'works' && floors <= 4) made = worksRoof(given);
  // (one mill or so in thirty still has its chimney, at a corner on the yard)
  const n = footprint.length, back = district === 'Warehouse district' && (shed || type === 'loft') && (relief?.landmark ?? Infinity) > 100 && made?.roofType !== 'sawtooth' && made?.roofType !== 'vault' && area > 260 && roll(7497) < .055
    ? footprint.findIndex((p, i) => !street[i] && !street[(i + n - 1) % n] && Math.abs(cornerAngle(footprint, i) - Math.PI / 2) < .5) : -1;
  if (back >= 0) extras.stack = { corner: back, high: Math.max(floors * 3.6 + 15, 21 + roll(7498) * 8) };
  if (made) return { ...whole, ...extras, roof: tile, ...made };
  // A tall block may have its top floor or two back from the street
  if (!court.length && floors >= 6 && area > 260 && own < (COMMERCIAL.has(type) ? .45 : .25)) return { ...whole, roofType: 'terrace', setbackFloors: floors - (floors > 6 && own < .15 ? 2 : 1), roof: flat, rise: 1 };
  return { ...whole, turret: extras.turret, stack: extras.stack, roofType: 'flat', roof: relief?.planted ?? flat, rise: 1 };
}

const blend = (a, b, t) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
const DORMER_GLASS = '#44606a', ATTIC = '#3f5963';
// Dormers over the street walls, over every other window or so. `over(i, f)`
// says how the roof climbs over wall i: { out, y, slope, room }, the eave, how
// steep it is and how far in it goes, and `foot` and `high` (how much of it is
// over the dormer's foot) where they are not told by those.
function streetDormers(c, b, ring, runs, over, { every = 2, most = 5, w = 1.5, h = 1.45, peak = .55, set = 1.1, end = .4, face = b.trim, flat = false }) {
  let left = most;
  for (let i = 0; i < ring.length && left > 0; i++) {
    if (!b.street[i]) continue;
    const f = edgeFacade(c, ring[i], ring[(i + 1) % ring.length]);
    f.street = true; f.run = runs?.[i];
    const room = f.span / 2 - w / 2 - end;
    if (room < 0) continue;
    const plane = over(i, f);
    if (!plane || plane.slope < .45 || (plane.high ?? plane.slope * (plane.room - set)) < h + peak + .15) continue;
    const { windows } = windowBays(b, f), fits = windows.filter(({ offset }) => Math.abs(offset) <= room);
    let shown = fits.filter(({ bay }) => bay % every === b.variation % every);
    if (!shown.length && !f.run) shown = fits.length ? [fits[fits.length >> 1]] : [{ offset: 0, bay: 0 }];
    for (const { offset, bay } of shown) {
      if (left-- <= 0) break;
      dormer(c, f, offset, { ...plane, set, w, h, peak: flat ? 0 : peak, face, tile: b.roof, glass: DORMER_GLASS, lit: (b.seed + bay * 7 + i) % 8 === 0 });
    }
  }
}

// A hipped roof over a four-sided house: an overhanging eave, two hips at the
// short ends, a ridge along the long axis, a chimney and, over the street, a
// dormer or a broad cross gable. (Over a tower, `pitch` steeper than a
// house's, most often to a point, and `dressed` with those only if it is broad enough.)
function hipRoof(c, b, ring, top, solids, { pitch = b.pitch ?? .42, most = 4.2, dressed = true } = {}) {
  const { bodies } = c, { trim, roof: colour } = b, roof = new RoofFaces(c);
  const eave = offsetPolygon(ring, .5), quad = eave.length === 4 ? eave : ring;
  bodies.prism(quad, top - .3, top + .06, trim);
  if (eave.length === 4 && !c.distant) bodies.polygon(quad, top - .3, trim, null, false);
  const length = i => edgeLength(quad, i);
  const longFirst = length(0) + length(2) >= length(1) + length(3), s0 = longFirst ? 1 : 0, s1 = longFirst ? 3 : 2;
  const short = (length(s0) + length(s1)) / 2, long = (length((s0 + 1) % 4) + length((s1 + 1) % 4)) / 2;
  const rise = Math.min(most, Math.max(1.6, short * pitch)), centre = averagePoint(quad), k = Math.min(.92, short / Math.max(short, long));
  const mid = i => ({ x: (quad[i].x + quad[(i + 1) % 4].x) / 2, y: (quad[i].y + quad[(i + 1) % 4].y) / 2 });
  const ridge = [s0, s1].map(i => { const m = mid(i); return { x: m.x + (centre.x - m.x) * k, y: m.y + (centre.y - m.y) * k }; });
  const y0 = top + .06, y1 = top + .06 + rise, l0 = (s0 + 1) % 4, l1 = (s1 + 1) % 4;
  roof.tri(quad[s0], y0, quad[(s0 + 1) % 4], y0, ridge[0], y1, colour);
  roof.tri(quad[s1], y0, quad[(s1 + 1) % 4], y0, ridge[1], y1, colour);
  roof.quad(quad[l0], y0, quad[(l0 + 1) % 4], y0, ridge[1], y1, ridge[0], y1, colour);
  roof.quad(quad[l1], y0, quad[(l1 + 1) % 4], y0, ridge[0], y1, ridge[1], y1, colour);
  roof.stand(solids, y0);
  if (!dressed) return;
  // The chimney stands a little down from the ridge, square to it (left square
  // to the world it was askew on most houses)
  const x = ridge[0].x + (ridge[1].x - ridge[0].x) * .3, s = ridge[0].y + (ridge[1].y - ridge[0].y) * .3, yaw = Math.atan2(ridge[1].y - ridge[0].y, ridge[1].x - ridge[0].x);
  if (b.chimney) chimney(c, x, s, yaw, .95, .95, y1 - 1, y1 + 1.35);
  let front = -1;
  for (let i = 0; i < 4; i++) if (b.street[i] && (front < 0 || edgeLength(ring, i) > edgeLength(ring, front))) front = i;
  if (front < 0) return;
  const f = edgeFacade(c, ring[front], ring[(front + 1) % 4]), slope = rise / (short / 2), plane = { out: .5, y: y0, slope }, cross = randomAt(b.seed >>> 8, 7489);
  if (cross < .34 && f.span > 7) {
    const w = Math.min(4, f.span * .42), peak = Math.min(w * .42, rise * .72);
    dormer(c, f, 0, { ...plane, set: .18, w, h: .55, peak, face: b.wall, tile: colour });
    f.add(0, y0 + .25 + peak * .42, .37, .8, Math.min(.9, peak * .62), .08, DORMER_GLASS, 'glass');
  } else if (b.dormers && slope > .45 && slope * (short / 2 - 1) > 1.7) dormer(c, f, 0, { ...plane, set: 1, w: 1.6, h: Math.min(1.3, rise * .4), peak: .55, face: b.trim, tile: colour, glass: DORMER_GLASS });
}

// The roofs with a ridge over four walls (gable, bent, front): a gable at each
// end, or one that stands up past the roof as a front of its own
function ridgeTop(c, b, ring, top, solids, runs) {
  const shed = isShed(b.type, b.district), rows = ridgeRows(ring, b.corners, b.eaves), roof = new RoofFaces(c), n = ring.length;
  // (a terrace's roofs meet on the lot line: a hair short of it, a dotted line of sky and wall showed between them)
  const gutter = b.side, verge = Math.min(b.side > 1.5 ? .45 : .3, gutter);
  const over = [b.eaves, b.eaves + 2].map(k => { for (let i = b.corners[k % 4]; i !== b.corners[(k + 1) % 4]; i = (i + 1) % n) if (b.party[i]) return Math.min(EAVES, gutter); return EAVES; });
  // (which end of a gable front looks on the street, or the one with more of it)
  const ends = [b.corners[(b.eaves + 3) % 4], b.corners[(b.eaves + 1) % 4]], front = b.roofType === 'front' ? ends.reduce((best, i, k) => b.street[i] && (best < 0 || edgeLength(ring, i) > edgeLength(ring, ends[best])) ? k : best, -1) : -1;
  const laid = ridgedRoof(c, roof, rows, { top, rise: b.rise, over, verge: ends.map((i, k) => k === front ? .14 : verge), cut: [front === 0, front === 1], tile: b.roof, trim: b.trim, wall: b.wall });
  roof.stand(solids, laid.y0);
  const last = rows.length - 1, half = k => { const { p, q } = rows[k ? last : 0]; return Math.hypot(p.x - q.x, p.y - q.y) / 2; };
  if (front >= 0) {
    const f = edgeFacade(c, ring[ends[front]], ring[(ends[front] + 1) % n]), kind = randomAt(b.relief?.run.estate ? Math.floor(b.relief.run.form * 1e6) : b.seed >>> 8, 7492);
    const peak = standingWall(c, f, gableProfile(kind < .45 ? 'steps' : kind < .72 ? 'neck' : 'plain', f.span / 2, laid.y0, laid.y1, laid.rise / (half(front) + over[0])), { wall: b.wall, coping: b.trim });
    // An attic window, and a beam over it to hoist by
    const y = laid.y0 + (peak - laid.y0) * .36;
    f.add(0, y, .075, 1.25, 1.75, .11, b.trim); f.add(0, y, .17, .95, 1.45, .08, ATTIC, 'glass');
    if (!c.distant && b.variation % 2) { f.add(0, y + 1.4, .55, .2, .22, 1.5, '#5b4636'); f.add(0, y + 1.16, 1.1, .1, .3, .1, '#3d3a37'); }
  }
  // (a light in the attic where a gable has a garden to look over)
  for (const [k, i] of ends.entries()) if (k !== front && b.windows?.[i] && half(k) > 2.4) {
    const f = edgeFacade(c, ring[i], ring[(i + 1) % n]), w = shed ? Math.min(3.4, half(k) * .7) : 1.1, h = Math.min(1.5, b.rise * .4), y = laid.y0 + b.rise * .32;
    f.add(0, y, .075, w + .28, h + .28, .11, b.trim); f.add(0, y, .17, w, h, .08, ATTIC, 'glass');
  }
  if (shed) { if (b.lantern) ridgeLantern(c, laid, { tile: b.roof, trim: b.trim }); return; }
  // A stack just inside a gable, straddling the ridge, and close to one at the other end
  const roll = randomAt(b.seed >>> 8, 7493);
  for (const [k, there] of [[roll < .5 ? 0 : 1, b.chimney], [roll < .5 ? 1 : 0, b.chimney && !c.distant && roll * 9 % 1 < .4]]) {
    if (!there || k === front) continue;
    const { r } = rows[k ? last : 0], next = rows[k ? last - 1 : 1].r, l = Math.hypot(next.x - r.x, next.y - r.y) || 1, ux = (next.x - r.x) / l, uy = (next.y - r.y) / l, way = laid.ways[k], yaw = Math.atan2(way.y, way.x), into = .78 / Math.max(.5, -(ux * way.x + uy * way.y));
    chimney(c, r.x + ux * into, r.y + uy * into, yaw, .95, 1.55, laid.y1 - 1.1, laid.y1 + 1.25 + (roll * 7 % 1) * .7);
  }
  if (!b.dormers || front >= 0) return;
  // (each over the piece of roof that comes up from its wall)
  streetDormers(c, b, ring, runs, (i, f) => {
    const near = laid.eave.map((row, k) => ({ row, off: Math.abs(f.local(row.p.x, row.p.y).offset) + Math.abs(f.local(row.p.x, row.p.y).outward), k })).sort((p, q) => p.off - q.off)[0].row;
    const out = f.local(near.p.x, near.p.y).outward, back = f.local(near.r.x, near.r.y).outward;
    return out > 0 && out < 1 ? { out, y: laid.y0, slope: laid.rise / (out - back), room: out - back } : null;
  }, { every: b.variation === 1 ? 3 : 2, most: 3, w: 1.5, h: 1.3, set: 1.35 });
}

// A roof that slopes in from every open wall of an odd shape, valleys and
// all, to a flat along the top; next door's end in a gable on the lot line
function skirtTop(c, b, ring, top, solids, runs) {
  const { bodies } = c, reach = k => b.closed[k] ? Math.min(.1, b.side) : b.party[k] ? Math.min(EAVES, b.side) : EAVES;
  const base = eavesRing(b, ring, reach), out = base === ring ? 0 : EAVES, y0 = top + .06, run = b.run + out * .5, roof = new RoofFaces(c);
  bodies.prism(base, top - .3, y0, b.trim);
  if (base !== ring && !c.distant) bodies.polygon(base, top - .3, b.trim, null, false);
  const made = skirtRoof(c, roof, base, { y0, run, rise: b.rise, closed: b.closed, tile: b.roof, wall: b.wall });
  if (!made) { bodies.polygon(base, y0, b.roof); return; }
  roof.deck(made.points, y0 + b.rise, b.roof);
  roof.stand(solids, y0);
  stacks(c, b, base, made, y0 + b.rise, b.chimney ? 1 : 0, 1.4);
  if (b.dormers) streetDormers(c, b, ring, runs, () => ({ out, y: y0, slope: b.rise / run, room: run }), { most: 4, w: 1.5, h: 1.2, set: 1.3, end: 2.4 });
}
// Chimneys on a sloped roof's end walls, where it stands against the next lot, each
// inside the edge of the flat on top; or one on the flat where there is no such wall
function stacks(c, b, base, made, top, most, high) {
  const roll = randomAt(b.seed >>> 8, 7494), ends = b.closed.map((closed, i) => closed ? i : -1).filter(i => i >= 0);
  let left = most;
  for (const i of ends) {
    const p = made.points[made.source[i]], q = made.points[made.source[(i + 1) % base.length]], l = Math.hypot(q.x - p.x, q.y - p.y);
    if (left <= 0 || l < .5 || (ends.length > 1 && left === 1 && roll < .5 && i === ends[0])) continue;
    left--;
    const tx = (q.x - p.x) / l, ty = (q.y - p.y) / l, t = l > 4 ? .3 + roll * .4 : .5;
    chimney(c, p.x + tx * l * t - ty * .62, p.y + ty * l * t + tx * .62, Math.atan2(ty, tx), 1.55, .95, top - .9, top + high + (roll * 5 % 1) * .6);
  }
  if (left > 0 && !ends.length) {
    const p = made.points[Math.floor(roll * made.points.length)], m = averagePoint(made.points), t = Math.min(.5, 1.2 / (Math.hypot(m.x - p.x, m.y - p.y) || 1)), at = { x: p.x + (m.x - p.x) * t, y: p.y + (m.y - p.y) * t };
    if (insidePolygon(at, made.points)) chimney(c, at.x, at.y, Math.atan2(base[1].y - base[0].y, base[1].x - base[0].x), 1.4, .95, top - .8, top + high);
  }
}

// A mansard: a steep slope of slate behind the cornice of every open wall,
// dormers in it over the street, and a deck behind them with what stands there
function mansardTop(c, b, ring, top, solids, reach, runs) {
  const { bodies } = c, band = eavesRing(b, ring, reach), roof = new RoofFaces(c), y0 = top + .12, y1 = y0 + b.rise;
  bodies.prism(band, top - .3, y0, b.trim);
  // (it stands on the wall's own line behind the cornice's ledge, and far off on its edge)
  const base = c.distant ? band : ring, out = c.distant ? .32 : 0, run = b.run + out;
  if (!c.distant) bodies.polygon(band, y0, b.trim);
  const made = skirtRoof(c, roof, base, { y0, run, rise: b.rise, closed: b.closed, tile: b.roof, wall: b.wall });
  if (!made) { bodies.polygon(base, y0 + .01, b.deck); return; }
  // (leaded, a shade of its slates: pale decks hid them from the air)
  const deck = made.points, slope = b.rise / run;
  roof.deck(deck, y1 + .02, blend(b.deck, b.roof, .5));
  roof.stand(solids, y0);
  if (!c.distant) {
    // A curb round the deck
    const lip = offsetPolygonMapped(deck, .07)?.points, inner = offsetPolygon(deck, -.24);
    if (lip?.length === deck.length && inner.length === deck.length) { bodies.prism(lip, y1 - .12, y1 + .24, b.trim); bodies.wall(inner, y1 + .24, y1 + .02, b.trim, true); ringCap(bodies, lip, inner, y1 + .24, b.trim); }
  }
  stacks(c, b, base, made, y1, c.distant ? 1 : 2, 1.5);
  const flat = b.relief?.run.form * 13 % 1 < .4;
  // (which get one is settled by the roof as it is close to: the far one's
  // eave is a hand further out and its slope less steep, and had room for none)
  streetDormers(c, b, ring, runs, () => ({ out, y: y0, slope, room: run, foot: y0 + .46, high: b.rise / b.run * (b.run - .22) }), { most: 6, w: 1.5, h: flat ? 1.9 : 1.7, peak: .55, set: out + .22, end: 1.1, flat });
  // (from the same outline at every distance: the wider one's put the stair head elsewhere)
  const floor = c.distant ? offsetPolygonMapped(ring, (p, q, k) => b.closed[k] ? 0 : -b.run)?.points : deck;
  if (floor) roofDetails(c, b, floor, y1 - .16);
}
// A footprint grown to its eaves, `reach(k)` out from wall k, a corner for
// each of its own, any that a sharp turn takes over the lot line drawn back to it
function eavesRing(b, ring, reach) {
  const eaves = offsetPolygonMapped(ring, (p, q, k) => reach(k))?.points;
  if (eaves?.length !== ring.length) return ring;
  const line = [...b.lotLocal, b.lotLocal[0]], on = p => insidePolygon(p, b.lotLocal) || distanceToPolyline(p, line) < .02;
  return eaves.map((p, i) => { for (const share of [1, .75, .5, .25]) { const q = { x: ring[i].x + (p.x - ring[i].x) * share, y: ring[i].y + (p.y - ring[i].y) * share }; if (on(q)) return q; } return ring[i]; });
}
function ringCap(bodies, a, b, y, colour) {
  for (let i = 0; i < a.length; i++) { const j = (i + 1) % a.length; bodies.flat(a[i], a[j], b[j], y, colour); bodies.flat(a[i], b[j], b[i], y, colour); }
}

// The roofs of the sheds
function sawtoothTop(c, b, ring, top) {
  const { bodies } = c, rows = ridgeRows(ring, b.corners, b.eaves), roof = new RoofFaces(c), band = eavesRing(b, ring, () => Math.min(.3, b.side - .02));
  bodies.prism(band, top - .3, top + .06, b.trim); bodies.polygon(band, top + .06, b.trim);
  sawtoothRoof(c, roof, [rows[0], rows.at(-1)], { top, rise: b.rise, tile: b.roof, trim: b.trim, wall: b.wall });
}
function vaultTop(c, b, ring, top, solids) {
  const { bodies } = c, rows = ridgeRows(ring, b.corners, b.eaves), roof = new RoofFaces(c), band = eavesRing(b, ring, () => Math.min(.3, b.side - .02));
  bodies.prism(band, top - .3, top + .06, b.trim); bodies.polygon(band, top + .06, b.trim);
  vaultRoof(c, roof, [rows[0], rows.at(-1)], { top, rise: b.rise, tile: b.roof, trim: b.trim, wall: b.wall });
  roof.stand(solids, top + .06);
}

// The point `d` in from both walls that meet at a corner of a ring
function inFrom(ring, i, d) {
  const n = ring.length, p = ring[i], way = to => { const l = Math.hypot(to.x - p.x, to.y - p.y) || 1; return { x: (to.x - p.x) / l, y: (to.y - p.y) / l }; };
  const a = way(ring[(i + n - 1) % n]), b = way(ring[(i + 1) % n]), l = Math.hypot(a.x + b.x, a.y + b.y) || 1, into = d / Math.sin(cornerAngle(ring, i) / 2) / l;
  return { x: p.x + (a.x + b.x) * into, y: p.y + (a.y + b.y) * into };
}
// A turret over a building's sharpest street corner, or none where its corners
// are blunt: copper-capped and half as big again where two avenues meet
function cornerTurret(c, b, ring, top) {
  if (!b.turret || b.signs?.crown) return null;
  const n = ring.length;
  let at = -1, best = .6;
  for (let i = 0; i < n; i++) {
    const j = (i + n - 1) % n;
    if (!b.street[i] || !b.street[j] || edgeLength(ring, i) < 4 || edgeLength(ring, j) < 4) continue;
    const off = Math.abs(cornerAngle(ring, i) - Math.PI / 2);
    if (off < best) { best = off; at = i; }
  }
  if (at < 0) return null;
  const grand = b.district === 'Civic quarter', radius = grand ? 2.9 : 2.3;
  // (it stands out over both walls a little, but never past its lot)
  let x, y;
  for (let out = .35; out > -.5; out -= .2) {
    ({ x, y } = inFrom(ring, at, radius - out));
    if (circle(x, y, radius + .36, 8, Math.PI / 8).every(corner => insidePolygon(corner, b.lotLocal))) break;
  }
  const over = b.roofType === 'mansard' ? b.rise : b.roofType === 'flat' ? 0 : 1.2;
  turret(c, x, y, { radius, top, high: (grand ? 4 : 3.4) + over, cap: grand ? 4.8 : 4, wall: b.wall, trim: b.trim, tile: grand ? COPPER : b.roof, glass: DORMER_GLASS, seed: b.seed >>> 4 });
  return circle(x, y, radius + .6, 8);
}

// What stands on a flat roof follows what the building is: a lift house and
// plant on the offices, lights down a shed, a stair head or a planted terrace
// on the flats and houses, a water tank on old brick. A roof has one big piece,
// in the body's own faces so it shows at every distance; the plant, chimneys
// and doors round it are for close to. All of it from a stream of its own.
const TANK_DISTRICTS = { 'Warehouse district': .34, 'Old town': .22, 'Market district': .14 };
const TERRACES = { 'Market district': .42, 'Garden quarter': .5, 'Civic quarter': .3, 'Old town': .25, Midtown: .15 };
function roofDetails(c, b, deck, top, holes = [], keep = []) {
  const { bodies } = c, random = seededRandom((b.seed ^ 0x51ab3c97) >>> 0), blocked = holes.map(hole => offsetPolygon(hole, 1.8)), trim = b.type === 'office' ? '#b8cccd' : b.trim, area = calcPolygonArea(deck);
  if (deck.length < 3) return;
  // A deco tower steps up to a crown; a low deco block keeps its tall parapet
  if (b.type === 'deco' && !holes.length && b.floors >= 7) {
    const crown = offsetPolygon(deck, -b.breadth * .28);
    if (crown.length >= 3) {
      blocked.push(offsetPolygon(crown, 3));
      bodies.prism(crown, top, top + 3, b.wall); bodies.polygon(crown, top + 3, '#d1c5ac');
      footprintSolids(c, crown, top + 3);
      if (b.variation === 0) { const p = averagePoint(crown); c.box(p.x, top + 7, p.y, .2, 8, .2, '#b0b7ae'); }
    }
  }
  // Everything on the roof lines up with the building's longest wall
  let longest = 0;
  for (let i = 1; i < deck.length; i++) if (edgeLength(deck, i) > edgeLength(deck, longest)) longest = i;
  const a = deck[longest], q = deck[(longest + 1) % deck.length], yaw = Math.atan2(q.y - a.y, q.x - a.x), ux = Math.cos(yaw), uy = Math.sin(yaw), floor = top + .18;
  const clear = blocked.filter(hole => hole.length >= 3), placed = [];
  // A spot for something `w` along the wall by `d` across, clear of the
  // parapet, any courtyard and whatever already stands on the roof
  const spot = (w, d, margin = 1.2) => {
    const r = Math.hypot(w, d) / 2, room = offsetPolygon(deck, -(margin + r));
    if (room.length < 3) return null;
    for (let i = 0; i < 12; i++) {
      const p = insidePoint(room, random, 6, clear);
      if (p && placed.every(o => Math.hypot(o.x - p.x, o.y - p.y) > o.r + r + .6)) { placed.push({ ...p, r }); return p; }
    }
    return null;
  };
  const at = (p, along, across) => ({ x: p.x + ux * along - uy * across, y: p.y + uy * along + ux * across });
  const box = (p, y, w, h, d, colour, kind = 'solid', along = 0, across = 0) => { const o = at(p, along, across); c.box(o.x, top + y, o.y, w, h, d, colour, kind, yaw); };
  const footing = (p, w, d) => rectangle(p.x, p.y, w, d, ux, uy);
  // A room on the roof, `h` high under a lid of trim, with a door in its long side
  const house = (w, d, h, colour, margin) => {
    const p = spot(w, d, margin);
    if (!p) return false;
    bodies.prism(footing(p, w, d), floor - .02, floor + h, colour);
    if (c.distant) { bodies.polygon(footing(p, w, d), floor + h, trim); return true; }
    const lid = footing(p, w + .36, d + .36);
    bodies.prism(lid, floor + h - .06, floor + h + .16, trim); bodies.polygon(lid, floor + h + .16, trim); bodies.polygon(lid, floor + h - .06, trim, null, false);
    box(p, 1.21, 1.1, 2.06, .05, '#c9c1b0', 'solid', w * .3, d / 2 + .015); box(p, 1.16, .9, 1.96, .05, '#4a5456', 'solid', w * .3, d / 2 + .035);
    rooftopSolid(c, lid, floor + h + .16, top);
    return true;
  };
  const stairs = () => b.area > 120 && house(3.4, 2.6, 2.6, b.wall);
  const lights = () => {
    // One long light down the middle of a shed, or a row of short ones
    const centre = averagePoint(deck), room = offsetPolygon(deck, -1.8), length = edgeLength(deck, longest), long = random() < .5, count = long ? 1 : Math.max(1, Math.min(5, Math.floor(length / 8))), w = long ? Math.min(16, length * .5) : 3.8, d = long ? 2.8 : 2.4;
    let some = false;
    for (let k = 0; k < count; k++) {
      const p = at(centre, (k - (count - 1) / 2) * 7.4, 0), ring = footing(p, w, d);
      if (room.length < 3 || clear.some(hole => insidePolygon(p, hole)) || !ring.every(corner => insidePolygon(corner, room))) continue;
      some = true; placed.push({ ...p, r: Math.min(w, 5) / 2 + .6 });
      bodies.prism(ring, floor - .02, floor + .5, '#cfcaba');
      gabled(bodies, ring, floor + .5, .75, GLAZING, GLAZING);
      if (c.distant) continue;
      const bars = Math.max(1, Math.round(w / 1.9));
      for (let i = 0; i <= bars; i++) for (const side of [-1, 1]) { const o = at(p, (i / bars - .5) * (w - .1), side * d / 4); c.box(o.x, floor + .9, o.y, d * .58, .07, .09, '#cfcaba', 'solid', yaw + Math.PI / 2, -side * Math.atan2(.75, d / 2)); }
      rooftopSolid(c, ring, floor + .9, top);
    }
    return some;
  };
  const tank = () => {
    const p = spot(3.8, 3.8, .7);
    if (p) waterTank(c, p.x, p.y, yaw, floor);
    return Boolean(p);
  };
  const terrace = () => {
    // A planted terrace: beds of shrubs round a deck, half of it under a pergola
    const wide = area > 260 ? 7.4 : 5.8, deep = area > 260 ? 5 : 4.2, p = spot(wide, deep, .8);
    if (!p) return false;
    bodies.prism(footing(p, wide, deep), floor - .02, floor + .42, '#b39a78'); bodies.polygon(footing(p, wide, deep), floor + .42, '#7f9a5e');
    const boards = footing(at(p, wide * .16, 0), wide * .54, deep - 1.7);
    bodies.polygon(boards, floor + .46, '#c2a67e');
    // (far off three of them, each one lump)
    for (const [s, t, size] of [[-.36, .28, 1.25], [.44, .4, 1], [-.4, -.3, 1], [.02, -.42, .8], [.16, .42, .75]].slice(0, c.distant ? 3 : 5)) {
      const o = at(p, s * wide, t * deep), r = .78 * size, low = floor + .4;
      turned(bodies, o.x, o.y, c.distant ? [[r * 1.05, low], [0, low + r * 1.8]] : [[r * .7, low], [r, low + r * .7], [0, low + .02 + r * 1.75]], c.distant ? 4 : 5, '#668549', yaw + s * 9);
    }
    if (!c.distant) {
      for (const s of [-.06, .38]) for (const t of [-1, 1]) box(p, 1.8, .18, 3, .18, '#d8c5a2', 'solid', s * wide, t * (deep / 2 - .95));
      for (let i = 0; i < 5; i++) box(p, 3.34, .16, .2, deep - 1.2, '#d8c5a2', 'solid', (-.06 + .44 * i / 4) * wide);
      rooftopSolid(c, footing(p, wide, deep), floor + .42, top);
    }
    return true;
  };
  const shed = isShed(b.type, b.district), attic = b.roofType === 'mansard', commercial = !attic && (COMMERCIAL.has(b.type) || b.floors >= 8), roll = random();
  if (area > 110) {
    const tanks = !attic && (b.type === 'brick' || b.type === 'loft') && (b.relief?.landmark ?? Infinity) > 90 ? TANK_DISTRICTS[b.district] ?? 0 : 0;
    if (shed) { lights() || stairs(); if (area > 900) house(4.6, 3.6, 3.1, b.wall); }
    else if (roll < tanks && area > 130) tank() || stairs();
    else if (!commercial && 1 - roll < (TERRACES[b.district] ?? 0)) terrace() || stairs();
    else if (commercial && area > 220) house(4.6, 3.6, 3.1, b.type === 'office' ? '#9fb1b3' : b.wall) || stairs();
    else if (roll < .85) stairs();
    // (a broad roof has room for lights as well)
    if (area > 420 && b.type === 'loft') lights() || stairs(); else if (area > 400 && !commercial) (b.seed % 5 < 3 && lights()) || stairs();
  }
  if (c.distant) return;

  // (and what someone on the roof walks into or climbs onto, `h` tall)
  const solid = (p, w, d, h, turn = yaw) => rooftopSolid(c, rectangle(p.x, p.y, w, d, Math.cos(turn), Math.sin(turn)), top + h, top);
  // A plant unit with its fan deck on top, two fans in their shrouds
  const plant = size => {
    const p = spot(size * 1.15, size);
    if (!p) return;
    box(p, .3 + size * .33, size * 1.15, size * .66, size, '#919b9b'); box(p, .365 + size * .66, size * 1.15 + .1, .13, size + .1, '#58656d');
    const deck = top + .43 + size * .66;
    for (const side of [-1, 1]) {
      const o = at(p, side * size * .29, 0), ring = circle(o.x, o.y, size * .25, 8);
      bodies.prism(ring, deck - .02, deck + .12, '#7d898b'); bodies.polygon(ring, deck + .12, '#2b3336');
    }
    solid(p, size * 1.15 + .1, size + .1, .43 + size * .66);
  };
  if (commercial) { for (let i = integer(random, 1, b.area > 600 ? 4 : b.area > 300 ? 3 : 2); i > 0; i--) plant(1.4 + random() * 1.2); return; }
  if (shed) { for (let i = integer(random, 0, 2); i > 0; i--) plant(1.1 + random() * .6); return; }
  // Chimney stacks along the walls in the older districts
  if (!attic && !CENTRE_STYLES.includes(b.district) && b.type !== 'loft') {
    for (let i = integer(random, 0, 2); i > 0; i--) {
      const k = Math.floor(random() * deck.length), p0 = deck[k], p1 = deck[(k + 1) % deck.length], length = edgeLength(deck, k);
      if (length < 4) continue;
      const t = .2 + random() * .6, nx = -(p1.y - p0.y) / length, ny = (p1.x - p0.x) / length;
      const p = { x: p0.x + (p1.x - p0.x) * t + nx * .75, y: p0.y + (p1.y - p0.y) * t + ny * .75 };
      if (clear.some(hole => insidePolygon(p, hole)) || keep.some(strip => insidePolygon(p, strip)) || placed.some(o => Math.hypot(o.x - p.x, o.y - p.y) < o.r + 1)) continue;
      placed.push({ ...p, r: 1 });
      chimney(c, p.x, p.y, Math.atan2(p1.y - p0.y, p1.x - p0.x), 1.5, .8, top, top + 1.3 + random() * .8);
    }
  }
  if (b.type === 'shop' && random() < .5) plant(1.1 + random() * .5);
}

// The part of an odd building out (see city-relief.js) that stands over its
// base: in from the party walls and the yard so it has windows all round, and
// close behind its street fronts. On a corner of a big building it is a tower
// over the corner alone. It has four sides, whatever its lot's shape, and is
// no slab. Returns { shape, breadth }, or null where there is no room; `free`
// for a house in its garden, which goes straight up.
const SLAB = 1.85, WIDE = 21, ACROSS = [21, 18, 15.5, 13.5, 11.5, 10, 8.5];
const SIZES = ACROSS.flatMap(w => ACROSS.map(d => [w, d])).filter(([w, d]) => Math.max(w, d) <= SLAB * Math.min(w, d) && w * d < 330).sort((a, b) => b[0] * b[1] - a[0] * a[1]);
export function oddOutline({ footprint: ring, street, area, free, seed }) {
  // (as broad as its narrower way across: a thin slab on end looks like a chimney)
  const across = (shape, k) => (edgeLength(shape, k % 4) + edgeLength(shape, (k + 2) % 4)) / 2;
  const made = shape => { const breadth = Math.min(across(shape, 0), across(shape, 1)); return breadth < (free ? 9 : 8) ? null : { shape, breadth, free: shape === ring }; };
  if (free && ring.length === 4 && Math.max(across(ring, 0), across(ring, 1)) < 2.1 * Math.min(across(ring, 0), across(ring, 1))) return made(ring);
  // (a detached house has no party walls to stand in from)
  const n = ring.length, roll = randomAt(seed >>> 8, 7482), front = roll < .55 || free ? .75 : 1.6, side = free ? .75 : 1.6 + roll * .5;
  const mapped = offsetPolygonMapped(ring, (p, q, k) => -(street[k] ? front : side)), inner = mapped?.points ?? [];
  if (inner.length < 3 || !isSimple(inner)) return null;
  const fits = shape => shape.every(p => insidePolygon(p, inner) || distanceToPolyline(p, [...inner, inner[0]]) < .02) && !shape.some((p, i) => { const q = shape[(i + 1) % shape.length]; return inner.some(r => insidePolygon(r, shape) && distanceToPolyline(r, [p, q]) > .05); });
  // The street corner nearest square
  let corner = -1, best = .75;
  for (let k = 0; k < n; k++) {
    if (!street[k] || !street[(k + n - 1) % n]) continue;
    const off = Math.abs(cornerAngle(ring, k) - Math.PI / 2);
    if (off < best) { best = off; corner = mapped.source[k]; }
  }
  if (corner >= 0) {
    const m = inner.length, p = inner[corner], way = to => { const q = inner[(corner + to + m) % m], l = Math.hypot(q.x - p.x, q.y - p.y) || 1; return { x: (q.x - p.x) / l, y: (q.y - p.y) / l, l }; }, on = way(1), back = way(-1);
    for (let size = Math.min(14, 9.5 + Math.sqrt(area) * .2); size >= 8; size -= .75) {
      const w = Math.min(size, on.l), d = Math.min(size, back.l);
      if (w < 7.5 || d < 7.5) continue;
      const shape = [p, { x: p.x + on.x * w, y: p.y + on.y * w }, { x: p.x + on.x * w + back.x * d, y: p.y + on.y * w + back.y * d }, { x: p.x + back.x * d, y: p.y + back.y * d }];
      if (fits(shape)) return made(shape);
    }
  }
  const end = roll * 7 % 1 < .5 ? 0 : 1;
  if (inner.length === 4) {
    // (a long one is cut short from one end)
    const k = across(inner, 0) >= across(inner, 1) ? 0 : 1, long = across(inner, k), short = across(inner, k + 1), keep = Math.min(1, Math.min(WIDE, SLAB * short) / long);
    const [a, b, d, e] = [0, 1, 2, 3].map(i => inner[(k + i) % 4]), along = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    return made(end ? [along(b, a, keep), b, d, along(d, e, keep)] : [a, along(a, b, keep), along(e, d, keep), e]);
  }
  // The biggest rectangle that fits, square to the longest wall
  let longest = 0;
  for (let k = 1; k < inner.length; k++) if (edgeLength(inner, k) > edgeLength(inner, longest)) longest = k;
  const o = inner[longest], q = inner[(longest + 1) % inner.length], length = edgeLength(inner, longest) || 1, tx = (q.x - o.x) / length, ty = (q.y - o.y) / length;
  let u0 = Infinity, u1 = -Infinity, v1 = 0;
  for (const p of inner) { const u = (p.x - o.x) * tx + (p.y - o.y) * ty; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v1 = Math.max(v1, (p.y - o.y) * tx - (p.x - o.x) * ty); }
  for (const [w, d] of SIZES) {
    if (w > u1 - u0 || d > v1) continue;
    for (const v of [0, .5, 1]) for (const u of [end, .5, 1 - end]) {
      const u2 = u0 + (u1 - u0 - w) * u, v2 = (v1 - d) * v;
      const shape = [[u2, v2], [u2 + w, v2], [u2 + w, v2 + d], [u2, v2 + d]].map(([s, t]) => ({ x: o.x + tx * s - ty * t, y: o.y + ty * s + tx * t }));
      if (fits(shape)) return made(shape);
    }
  }
  return null;
}
// What an odd building has over its walls, by district, with how much of
// each: a pyramid under a lantern (`spire`), hips, a steep pavilion roof with a
// deck on top, a copper dome on a drum, a stepped crown, a water tank, or a
// penthouse on a flat roof. Then how steep its pitched ones are and how high at most.
const CROWNS = {
  'Old town': { kinds: [['spire', .42], ['hip', .22], ['pavilion', .26], ['house', .1]], pitch: .8, most: 6.6 },
  'Civic quarter': { kinds: [['dome', .34], ['pavilion', .3], ['steps', .2], ['spire', .16]], pitch: .8, most: 7 },
  'Market district': { kinds: [['spire', .24], ['hip', .26], ['pavilion', .24], ['house', .26]], pitch: .56, most: 5 },
  'Warehouse district': { kinds: [['tank', .5], ['hip', .2], ['house', .3]], pitch: .3, most: 2.8 },
  'Garden quarter': { kinds: [['hip', .5], ['house', .5]], pitch: .42, most: 4 },
};
// The storey under it stands out: a string course at its foot, its walls
// lighter, and pilasters up the corners
function crownStorey(c, b, shape, foot, top) {
  const { bodies } = c, n = shape.length, band = offsetPolygon(shape, .16), pale = blend(b.wall, b.trim, .55);
  if (band.length === n) { bodies.prism(band, foot - .3, foot + .06, b.trim); bodies.polygon(band, foot + .06, b.trim); if (!c.distant) bodies.polygon(band, foot - .3, b.trim, null, false); }
  for (let i = 0; i < n; i++) {
    const f = edgeFacade(c, shape[i], shape[(i + 1) % n]);
    f.add(0, (foot + top) / 2, .03, f.span, top - foot, 0, pale, 'inlay');
    if (!c.distant) for (const side of [-1, 1]) f.add(side * (f.span / 2 - .36), (foot + top) / 2, .1, .72, top - foot, 0, b.trim, 'inlay');
  }
}
// A small louvred lantern on top of a roof, square to the building, under a cap
function cupola(c, x, y, yaw, foot, { w = 1.9, high = 1.9, cap = 1.7, wall, tile }) {
  const { bodies } = c, tx = Math.cos(yaw), ty = Math.sin(yaw), body = rectangle(x, y, w, w, tx, ty), eave = rectangle(x, y, w + .6, w + .6, tx, ty);
  bodies.prism(body, foot, foot + high, wall);
  for (let i = 0; i < 4; i++) { const f = edgeFacade(c, body[i], body[(i + 1) % 4]); f.add(0, foot + high * .56, .03, w * .5, high * .52, 0, '#3b474c', 'inlay'); }
  bodies.prism(eave, foot + high - .1, foot + high + .12, wall);
  if (!c.distant) bodies.polygon(eave, foot + high - .1, wall, null, false);
  spire(bodies, eave, foot + high + .12, { x, y }, foot + high + cap, tile);
  if (!c.distant) { turned(bodies, x, y, [[.08, foot + high + cap - .3], [.06, foot + high + cap + .6], [.17, foot + high + cap + .74], [0, foot + high + cap + 1.1]], 6, '#c9a24f'); rooftopSolid(c, body, foot + high + cap * .5, foot - 1); }
}
function oddCrown(c, b, shape, top, over, { flatReach, within }) {
  const { bodies } = c, { kinds, pitch, most } = CROWNS[b.district] ?? CROWNS['Market district'], centre = averagePoint(shape), breadth = Math.min(edgeLength(shape, 0) + edgeLength(shape, 2), edgeLength(shape, 1) + edgeLength(shape, 3)) / 2;
  let roll = randomAt(b.seed >>> 8, 7484), kind = 'house';
  for (const [name, share] of kinds) if ((roll -= share) < 0) { kind = name; break; }
  let longest = 0;
  for (let i = 1; i < 4; i++) if (edgeLength(shape, i) > edgeLength(shape, longest)) longest = i;
  const yaw = Math.atan2(shape[(longest + 1) % 4].y - shape[longest].y, shape[(longest + 1) % 4].x - shape[longest].x), glass = DORMER_GLASS;
  if (kind === 'hip') { hipRoof(c, { ...b, chimney: true }, shape, top, over, { pitch, most, dressed: breadth > 9 }); return; }
  if (kind === 'spire' || kind === 'pavilion') {
    // Four slopes from the eaves up to a lantern's foot or round a deck
    const eave = offsetPolygon(shape, .5), quad = eave.length === 4 ? eave : shape, out = quad === shape ? 0 : .5, y0 = top + .06, roof = new RoofFaces(c), deck = kind === 'pavilion';
    const share = deck ? Math.max(.42, 1 - 3.6 / breadth) : Math.min(.5, 1.5 / breadth), rise = deck ? 4.3 : Math.min(most, (breadth / 2 + out) * (1 - share) * pitch * 1.45), upper = quad.map(p => ({ x: centre.x + (p.x - centre.x) * share, y: centre.y + (p.y - centre.y) * share }));
    bodies.prism(quad, top - .3, y0, b.trim);
    if (!c.distant && out) bodies.polygon(quad, top - .3, b.trim, null, false);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; roof.quad(quad[i], y0, quad[j], y0, upper[j], y0 + rise, upper[i], y0 + rise, b.roof); }
    roof.deck(upper, y0 + rise, deck ? b.deck : b.trim);
    roof.stand(over, y0);
    for (let i = 0; i < 4; i++) {
      const f = edgeFacade(c, shape[i], shape[(i + 1) % 4]), run = out - f.local((upper[i].x + upper[(i + 1) % 4].x) / 2, (upper[i].y + upper[(i + 1) % 4].y) / 2).outward, slope = rise / run;
      if (f.span < 5) continue;
      if (deck) for (const o of f.span > 11 ? [-.22, .22] : [0]) dormer(c, f, o * f.span, { out, y: y0, slope, set: out + .25, foot: y0 + .5, w: 1.7, h: 2, peak: .6, face: b.trim, tile: b.roof, glass });
      else if (slope * (run - .8) > 2) dormer(c, f, 0, { out, y: y0, slope, set: .8, w: 1.6, h: 1.35, peak: .55, face: b.trim, tile: b.roof, glass });
    }
    if (!deck) { cupola(c, centre.x, centre.y, yaw, y0 + rise - .5, { w: Math.min(2.3, breadth * share + .5), wall: b.trim, tile: b.district === 'Civic quarter' ? COPPER : b.roof }); return; }
    const lip = offsetPolygon(upper, .12);
    if (lip.length === 4) { bodies.prism(lip, y0 + rise - .14, y0 + rise + .3, b.trim); bodies.polygon(lip, y0 + rise + .3, b.deck); }
    const at = middleOf(upper[longest], upper[(longest + 1) % 4], centre, .45);
    chimney(c, at.x, at.y, yaw, 1.7, .95, y0 + rise - .3, y0 + rise + 2);
    return;
  }
  const { deck } = cornice(bodies, shape, top, b.type === 'office' ? '#b8cccd' : b.trim, b.deck, b.wall, .85, [], flatReach, within, c.distant), floor = top + .18;
  if (kind === 'dome') {
    // An eight-sided drum with a window in each side, and a dome on it
    const r = Math.min(4.4, breadth * .37), turn = yaw + Math.PI / 8, y1 = floor + 3.3, dome = r * 1.02, curve = [[r + .12, y1 + .33], [r * .93, y1 + .35 + dome * .46], [r * .62, y1 + .35 + dome * .84], [r * .24, y1 + .35 + dome]];
    turned(bodies, centre.x, centre.y, [[r + .4, floor - .02, b.trim], [r + .4, floor + .5, b.trim], [r, floor + .5, b.wall], [r, y1, b.trim], [r + .4, y1, b.trim], [r + .4, y1 + .35]], 8, b.wall, turn);
    turned(bodies, centre.x, centre.y, curve, 8, COPPER, turn);
    circle(centre.x, centre.y, r, 8, turn).forEach((p, i, ring) => edgeFacade(c, p, ring[(i + 1) % 8]).add(0, floor + 1.95, .02, r * .42, 1.8, .06, glass, 'glass'));
    cupola(c, centre.x, centre.y, yaw, y1 + .3 + dome, { w: Math.max(1.3, r * .42), high: 1.5, cap: 1.3, wall: b.trim, tile: COPPER });
    if (!c.distant) rooftopSolid(c, circle(centre.x, centre.y, r + .4, 8, turn), y1 + .35, top);
    tieredSolids(c, curve.map(([q, y]) => [circle(centre.x, centre.y, q, 8, turn), y]), y1, true);
    return;
  }
  if (kind === 'steps') {
    let ring = shape, y = floor;
    for (let k = 0; k < 2; k++) {
      ring = ring.map(p => ({ x: centre.x + (p.x - centre.x) * .7, y: centre.y + (p.y - centre.y) * .7 }));
      const lid = offsetPolygon(ring, .2);
      bodies.prism(ring, y - .02, y + 2.6, b.wall); bodies.prism(lid, y + 2.45, y + 2.8, b.trim); bodies.polygon(lid, y + 2.8, k ? b.trim : b.deck);
      ring.forEach((p, i) => { const f = edgeFacade(c, p, ring[(i + 1) % 4]); if (f.span > 2.4) f.add(0, y + 1.3, .03, f.span * .5, 1.5, .06, glass, 'glass'); });
      for (const solid of footprintSolids(c, lid, y + 2.8)) { solid.clutter = true; solid.under = top; }
      y += 2.8;
    }
    spire(bodies, ring, y, centre, y + 2.9, COPPER); tieredSolids(c, [[ring, y], [ring.map(() => centre), y + 2.9]], y - .1, true);
    return;
  }
  if (kind === 'tank') {
    waterTank(c, centre.x, centre.y, yaw, floor, Math.min(1.45, breadth / 8.5));
    return;
  }
  // A penthouse in the middle, set back all round
  const house = offsetPolygon(deck, -2.1), holes = [];
  if (house.length >= 3 && calcPolygonArea(house) > 14) {
    const lid = offsetPolygon(house, .4);
    bodies.prism(house, floor - .02, top + 3.1, b.wall); bodies.prism(lid, top + 2.95, top + 3.3, b.trim); bodies.polygon(lid, top + 3.3, b.deck);
    if (!c.distant) bodies.polygon(lid, top + 2.95, b.trim, null, false);
    house.forEach((p, i) => { const f = edgeFacade(c, p, house[(i + 1) % house.length]); if (f.span > 3) f.add(0, floor + 1.45, .03, f.span * .62, 1.9, .06, glass, 'glass'); });
    for (const solid of footprintSolids(c, lid, top + 3.3)) { solid.clutter = true; solid.under = top; }
    holes.push(house);
  }
  roofDetails(c, b, deck, top, holes);
}
const middleOf = (a, b, to, t) => { const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2; return { x: x + (to.x - x) * t, y: y + (to.y - y) * t }; };
function* oddTopSteps(c, b, { ring, lowerTop, height, trim, solids, reach, random }) {
  const { bodies } = c, free = b.setbackFloors >= b.floors;
  let shape = ring, top = lowerTop, over = solids;
  if (!free) {
    const { deck } = cornice(bodies, ring, lowerTop, trim, b.deck, b.wall, .3, [], reach, b.lotLocal, c.distant);
    shape = b.over; top = G + height;
    if (b.area - calcPolygonArea(shape) > 150) roofDetails(c, { ...b, floors: b.setbackFloors, area: b.area - calcPolygonArea(shape) }, deck, lowerTop, [shape]);
    bodies.prism(shape, lowerTop + .12, wallTop(c, top), b.wall);
  }
  crownStorey(c, b, shape, top - 3.6, top);
  if (!free) {
    const facing = shape.map((p, i) => { const q = shape[(i + 1) % shape.length], m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; return ring.some((r, k) => b.street[k] && distanceToPolyline(m, [r, ring[(k + 1) % ring.length]]) < 3); });
    for (let i = 0; i < shape.length; i++) {
      const f = edgeFacade(c, shape[i], shape[(i + 1) % shape.length]);
      f.street = facing[i];
      // (laid out as a run is, in the nearest number of bays, not the most
      // that fit: one window alone up a face 9 m wide left it bare)
      f.run = { from: 0, length: f.span, groups: [[0, f.span]] };
      if (f.span >= 2.5) { edgeWindows(c, b, f, lowerTop + .12, b.floors - b.setbackFloors, random); yield; }
    }
    for (const solid of solids) solid.top = lowerTop;
    over = footprintSolids(c, shape, top);
  }
  oddCrown(c, b, shape, top, over, { flatReach: free ? reach : null, within: free ? b.lotLocal : null });
}

// A raised piece of parapet over the middle of a plain flat front, as shops
// and warehouses put up to look a story taller: square, stepped or a pediment
function falseFront(c, b, ring, top, parapet, primary) {
  if (primary < 0 || b.type === 'deco' || GLASS.has(b.type) || b.signs?.crown || CENTRE_STYLES.includes(b.district)) return;
  const f = edgeFacade(c, ring[primary], ring[(primary + 1) % ring.length]), roll = randomAt(b.seed >>> 8, 7496);
  if (f.span < 6.5 || roll > .55) return;
  const half = Math.min(5.5, f.span * (.2 + roll * .2)), foot = top + .12, high = parapet + .95, points = [[half, foot]], kind = b.variation % 3;
  if (kind === 0) points.push([half, foot + high], [0, foot + high]);
  else if (kind === 1) points.push([half, foot + parapet + .5], [half * .6, foot + parapet + .5], [half * .6, foot + high + .5], [0, foot + high + .5]);
  else points.push([half, foot + parapet + .35], [0, foot + high + .75]);
  standingWall(c, f, points, { out: .07, thick: .46, wall: b.wall, coping: b.trim, backless: c.distant });
  if (!c.distant) f.add(0, foot + high * .55, .1, Math.min(1.7, half * .7), .75, .08, b.trim);
}

// Everything over a building's main walls, whose top is at `lowerTop`.
// (`runs`: how its curved fronts are laid out, see facadeRuns)
export function* buildTopSteps(c, b, { ring, lowerTop, height, primary, solids, courts, random, runs = null }) {
  if (b.tower) { yield* centreTopSteps(c, b, { ring, lowerTop, primary, solids, random }); return; }
  const { bodies } = c, trim = b.type === 'office' ? '#b8cccd' : b.trim, reach = k => b.party?.[k] && b.side < .32 ? b.side : .32;
  const turreted = cornerTurret(c, b, ring, lowerTop);
  let stack = null;
  if (b.stack) {
    const p = inFrom(ring, b.stack.corner, 2.3);
    smokestack(c, p.x, p.y, { foot: lowerTop - .6, top: G + b.stack.high, radius: 1.35, colour: '#a0634e' });
    stack = circle(p.x, p.y, 2, 8);
  }
  switch (b.roofType) {
    case 'hip': hipRoof(c, b, ring, lowerTop, solids); return;
    case 'gable': case 'bent': case 'front': ridgeTop(c, b, ring, lowerTop, solids, runs); return;
    case 'skirt': skirtTop(c, b, ring, lowerTop, solids, runs); return;
    case 'mansard': mansardTop(c, b, ring, lowerTop, solids, reach, runs); return;
    case 'sawtooth': sawtoothTop(c, b, ring, lowerTop); return;
    case 'vault': vaultTop(c, b, ring, lowerTop, solids); return;
    case 'odd': yield* oddTopSteps(c, b, { ring, lowerTop, height, trim, solids, reach, random }); return;
  }
  const parapet = b.type === 'deco' ? 1.2 : .65;
  let { deck, holes } = cornice(bodies, ring, lowerTop, trim, b.setbackFloors < b.floors ? b.deck : b.roof, b.wall, parapet, courts, reach, b.lotLocal, c.distant), top = lowerTop;
  // (a name on the roof over the main front, see crownSign)
  const crown = primary >= 0 && b.signs?.crown ? crownSign(c, edgeFacade(c, ring[primary], ring[(primary + 1) % ring.length]), b.signs.crown, lowerTop + .18, lowerTop + .12 + parapet) : null;
  if (b.setbackFloors < b.floors) { const upper = yield* upperFloorsSteps(c, b, { ring, lowerTop, height, trim, solids, random }); if (upper) ({ deck, holes, top } = upper); }
  else falseFront(c, b, ring, lowerTop, parapet, primary);
  roofDetails(c, b, deck, top, [...holes, ...(turreted ? [turreted] : []), ...(stack ? [stack] : [])], crown ? [crown] : []);
}
