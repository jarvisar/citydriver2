import * as THREE from 'three';
import { PAVEMENT_LEVEL as G } from './city-route.js';
import { cityAssets, PARKED_PAINTS } from './city-assets.js';
import { buildHedge, round } from './city-detail-assets.js';
import { buildMonument } from './city-monuments.js';
import { basinRim, basinWater } from './city-public-space-geometry.js';
import { STALL_COLOURS, BED_COLOURS } from './city-parks.js';
import { itemFrame } from './city-layout-render.js';
import { tram, carriage, GAUGE, TRAM_LENGTH, CARRIAGE_LENGTH } from './city-rail.js';
import { posterColumn, ticketBooth, BOOTH_WINDOW, sunLounger, beachBall, BEACH_BALL } from './venue-props.js';

// What a venue's grounds hold besides its forecourt and trees, so that each
// reads as what it is rather than a building in a park: a works' paved yard
// and its trams, a station's platforms, a market's stalls, fountains before
// the city hall, a museum's sculptures, a reading or healing garden, pools, a
// star garden, stands by the courts, a terrace or a ticket booth out front, a
// club's poster column, the post's pillar box. `cover` lays the lot to that
// paving instead of lawn (its trees in pits); `edge` plants trees only round
// the lot's edge, not in its open ground. Nothing here draws from the
// building's random stream: the skyline lays out the same grounds, and must
// draw what the detailed building draws.
export const GROUNDS = {
  station: { cover: '#c9bfa9', edge: true, features: ['platforms', 'bikes'] },
  depot: { cover: '#b9b4a8', edge: true, features: ['tracks', 'siding', 'loading'] },
  market: { cover: '#cbbd9e', edge: true, features: ['stalls', 'loading'] },
  farmersmarket: { cover: '#cbbd9e', edge: true, features: ['stalls'] },
  cityhall: { edge: true, features: ['fountains'] },
  museum: { features: ['sculptures'] },
  library: { features: ['reading'] },
  hospital: { features: ['healing'] },
  bathhouse: { features: ['pools'] },
  observatory: { features: ['stars'] },
  sports: { edge: true, features: ['stands'] },
  cinema: { features: ['booth'] },
  hotel: { features: ['terrace'] },
  donut: { features: ['terrace'] },
  music: { features: ['posters', 'stage'] },
  postoffice: { features: ['postbox', 'yard'] },
};
// Paint for the rolling stock, by the place's variant
const TRAMS = ['#c9463d', '#2f6b8a', '#d49a2e'], TRAINS = ['#6d2c34', '#2f5d4a', '#34507a'];
const RAIL = '#5d6061', PATH = '#d2c7ae', BALLAST = '#8b857a', TRACKBED = '#938d80', BUFFER = '#8a3b32', POST_RED = '#b8453a';
const STAND_SEATS = '#3b6e96', RAILING = '#3d4246', COPING = '#e4dfd2';
// The heights things stand at: the lawn, the forecourt's paving, a slab laid on either
const LAWN_TOP = G + .05, PAVED_TOP = G + .07, SLAB_TOP = G + .1;

// Where each feature goes. `g` is the site as buildLandmark lays it out, in
// its own axes: u along the street and v into the site, the building W by D
// centered on (0, 0), its front at v `front` and the forecourt `court` wide
// from there out to the street. `taken` is what the builder puts on the
// grounds itself (a civic hall's beds). `keep` is what stands over or before
// its front that the features keep off but the trees need not (a marquee's
// canopy, a portico's steps, the flags, a parked ambulance). Returns the
// cover, whether trees keep to the edge, the features and the rectangles
// they hold ({ u, v, w, d }), which the trees keep clear of.
export function planGrounds(g) {
  const programme = g.programme ?? GROUNDS[g.type] ?? {};
  const held = [...g.taken ?? []], keep = g.keep ?? [], features = [];
  const building = { u: 0, v: 0, w: g.W + 3, d: g.D + 3 };
  const forecourt = { u: 0, v: g.front - 40, w: g.court + 1, d: 80 - 1.5 };
  if (g.plinth) held.push({ u: g.plinth.u, v: g.plinth.into, w: 8, d: 3.4 });
  // (what the front keeps clear is kept clear by a little less: a piece may
  // stand just beyond a canopy's edge, or under it if lower than its `over`)
  const clash = (r, o, margin) => Math.abs(r.u - o.u) < (r.w + o.w) / 2 + margin && Math.abs(r.v - o.v) < (r.d + o.d) / 2 + margin;
  const overlaps = (r, others = [building, forecourt, ...held], margin = 1) => others.some(o => clash(r, o, margin)) || keep.some(o => (r.tall ?? Infinity) > (o.over ?? 0) && clash(r, o, .3));
  // On the lot with a little to spare, tried every few meters along a long side
  const fits = r => {
    const w = r.w + 1.2, d = r.d + 1.2, nu = Math.max(2, Math.ceil(w / 6)), nv = Math.max(2, Math.ceil(d / 6));
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) if (!g.onLot(r.u + (i / nu - .5) * w, r.v + (j / nv - .5) * d)) return false;
    return true;
  };
  const free = r => !overlaps(r) && fits(r);
  // Where a rectangle w by d may go in each zone, nearest first: `front`
  // either side of the forecourt, `left` and `right` beside the building
  // (level with its front first, `gap` from its walls), `back` behind it
  const candidates = (w, d, zone, gap = 2.5) => {
    const list = [];
    if (zone === 'front') for (let k = 0; k < 8; k++) for (let j = 0; j < 6; j++) for (const side of [-1, 1]) {
      list.push({ u: side * (g.court / 2 + w / 2 + 1.5 + j * 2.5), v: g.front - d / 2 - 1 - k * 1.5 });
    }
    if (zone === 'left' || zone === 'right') for (let k = 0; k < 10; k++) for (let j = 0; j < 8; j++) {
      list.push({ u: (zone === 'left' ? -1 : 1) * (g.W / 2 + w / 2 + gap + j * 2), v: g.front + d / 2 + k * 3 });
    }
    if (zone === 'back') for (let k = 0; k < 8; k++) for (const u of [0, -6, 6, -12, 12]) {
      list.push({ u, v: g.D / 2 + d / 2 + gap + k * 2 });
    }
    return list;
  };
  const spot = (w, d, zones, gap, tall) => {
    for (const zone of zones) for (const c of candidates(w, d, zone, gap)) {
      const r = { ...c, w, d, tall };
      // (a feature pressed up against the building may cover the path round it)
      if (gap < 2.5 ? !overlaps(r, [{ ...building, w: g.W, d: g.D }], gap / 2) && !overlaps(r, [forecourt, ...held]) && fits(r) : free(r)) { held.push(r); return r; }
    }
    return null;
  };
  // A matching pair either side of the way in, or failing that one
  const pair = (w, d) => {
    for (const c of candidates(w, d, 'front')) {
      if (c.u < 0) continue;
      const a = { ...c, w, d }, b = { ...a, u: -a.u };
      if (free(a) && free(b)) { held.push(a, b); return [a, b]; }
    }
    const one = spot(w, d, ['front']);
    return one ? [one] : [];
  };
  const add = (kind, r, extra = {}) => { if (r) features.push({ kind, ...r, ...extra }); };
  const round = ['left', 'right', 'back', 'front'];
  for (const kind of programme.features ?? []) {
    // (a tall landmark's own piece of its grounds: a function of the site that
    // returns the rectangle it takes and its `build(g, feature)`, or null)
    if (typeof kind === 'function') { for (const r of [kind(g, { spot, free })].flat()) if (r) { if (!held.includes(r)) held.push(r); features.push(r); } continue; }
    if (kind === 'platforms') {
      // An island platform beside the shed with a track either side, as long
      // as the site allows; or behind it along the street, as at a through
      // station; or failing both a single track and platform tight beside it
      const paint = TRAINS[g.variant % TRAINS.length];
      let r = spot(11, Math.min(g.D + 10, 64), ['left', 'right']) ?? spot(11, Math.min(g.D, 40), ['left', 'right']);
      if (r) { add('platforms', r, { paint, across: false, tracks: 2 }); continue; }
      for (const length of [64, 52, 42, 34]) if ((r = spot(length, 11, ['back']))) break;
      if (r) { add('platforms', r, { paint, across: true, tracks: 2 }); continue; }
      add('platforms', spot(6.6, Math.min(g.D, 36), ['left', 'right'], 1), { paint, across: false, tracks: 1 });
    } else if (kind === 'tracks') {
      // A track out of each workshop door across the yard to a buffer short of the lot's edge
      for (const u of g.doors) {
        let d = 0;
        while (d < 30 && [-1.4, 1.4].every(side => g.onLot(u + side, g.front - d - 1.5))) d += .5;
        if (d > 3) { const r = { u, v: g.front - d / 2, w: 3, d }; features.push({ kind: 'track', ...r }); held.push(r); }
      }
    } else if (kind === 'siding') {
      // and a tram standing on a siding beside or behind the sheds
      add('siding', spot(4, TRAM_LENGTH + 3, ['left', 'right', 'back']), { paint: TRAMS[g.variant % TRAMS.length] });
    } else if (kind === 'stalls') {
      for (let k = 0; k < 8; k++) add('stall', spot(3.6, 2.8, ['front']), { colour: STALL_COLOURS[(k + g.variant) % STALL_COLOURS.length] });
    } else if (kind === 'fountains') {
      // A matching pair out on the lawns either side of the forecourt: the
      // portico's steps leave no room for one on the way in
      for (const radius of [3, 2.3]) {
        const found = pair(radius * 2 + 1, radius * 2 + 1);
        if (found.length) { for (const r of found) add('fountain', r, { radius }); break; }
      }
    } else if (kind === 'sculptures') {
      for (let k = 0; k < 4; k++) add('sculpture', spot(3, 3, k < 2 ? ['front', 'left', 'right'] : ['left', 'right', 'front']), { form: 1 + (k + g.variant) % 3 });
    } else if (kind === 'reading' || kind === 'healing') {
      add(kind, spot(15, 11, round) ?? spot(11, 9, round));
    } else if (kind === 'pools') {
      add('pools', spot(18, 12, round) ?? spot(12, 9, round));
    } else if (kind === 'stars') {
      add('stars', spot(14, 14, ['front', 'left', 'right', 'back']) ?? spot(10, 10, ['front', 'left', 'right', 'back']));
    } else if (kind === 'stands') {
      // Stands along the courts, one each side
      for (const zone of ['left', 'right']) add('stand', spot(3.6, Math.min(g.D * .5, 16), [zone]), { side: zone === 'left' ? -1 : 1 });
    } else if (kind === 'bikes') {
      add('bikes', spot(6, 2, ['front']));
    } else if (kind === 'booth') {
      // (it stands under a marquee's canopy, if need be)
      add('booth', spot(3.2, 3.2, ['front'], undefined, 3.5) ?? spot(2.6, 2.6, ['front'], undefined, 3.5));
    } else if (kind === 'terrace') {
      for (let k = 0; k < 3; k++) add('cafe', spot(3.2, 3.2, ['front']) ?? spot(3.2, 3.2, ['left', 'right'], 1), { colour: STALL_COLOURS[(k + g.variant * 2) % STALL_COLOURS.length] });
    } else if (kind === 'posters') {
      // A poster column out front with the week's bills on it
      add('posters', spot(1.6, 1.6, ['front']) ?? spot(1.6, 1.6, ['left', 'right'], 1));
    } else if (kind === 'stage') {
      add('stage', spot(9, 6, ['back', 'left', 'right']));
    } else if (kind === 'postbox') {
      // A pillar box at the forecourt's street corner, on the side away from
      // the name's plinth, or failing that by the door, before a portico's
      // steps or beside them (never on them, nor by the flags). Up against a
      // shallow forecourt the steps leave room only beside them, by the front.
      const side = g.plinth?.u > 0 ? -1 : 1, edge = g.court / 2 - 1.1, steps = keep.find(o => o.steps), beside = steps ? steps.w / 2 + .9 - edge : 0;
      const spots = [[0, g.front - g.setback - 2.6], [0, g.front - 2.2], [0, g.front - 6.6], [1, g.front - 5.2], [2, g.front - 5.2], [3, g.front - 5.2]];
      if (steps) for (const out of [0, 1, 2]) spots.push([beside + out, g.front - 1.6], [beside + out, g.front - 3.2]);
      // (and past a civic hall's bed where wide steps reach it: seed 90210's
      // Parcel House had no room on the forecourt's street side either)
      const past = Math.max(beside, ...held.filter(o => side * o.u > edge).map(o => Math.abs(o.u) + o.w / 2 + .75 - edge));
      if (steps && past > beside) for (const out of [0, 1]) spots.push([past + out, g.front - 1.6], [past + out, g.front - 3.2]);
      for (const [out, v] of spots) {
        const r = { u: side * (edge + out), v, w: 1, d: 1 };
        if (g.onLot(r.u, v - 1.2) && g.onLot(r.u, v + 1.2) && !overlaps(r, held, .2)) { features.push({ kind: 'postbox', ...r }); break; }
      }
    } else if (kind === 'loading') {
      // Its own vans and pickups parked out in the yard, noses to the street
      add('loading', spot(8.5, 6, ['back', 'left', 'right']) ?? spot(4.5, 6, ['back', 'left', 'right']));
    } else if (kind === 'yard') {
      add('yard', spot(12, 10, ['back', 'left', 'right']) ?? spot(8, 9, ['back', 'left', 'right']));
    }
  }
  // Then what any public place has: lanterns down both sides of a long way
  // in, benches facing it between them with a bin by each, and a bench out
  // on the grounds either side of the building looking over them, each where
  // it is free (after the features, which come first), so the grounds read
  // as somewhere people go. The trees keep clear of them.
  const near = { ...building, w: g.W + 1, d: g.D + 1 };
  const room = r => !overlaps(r, [near, ...held], .4) && fits(r);
  const furnish = (kind, r, extra = {}) => { if (!room(r)) return false; held.push(r); features.push({ kind, ...r, ...extra }); return true; };
  if (g.setback >= 5) {
    const end = g.front - g.setback - 2.5, pairs = Math.max(1, Math.floor((g.setback + 2) / 8));
    for (let k = 0; k < pairs; k++) for (const side of [-1, 1]) {
      const v = g.front - 2.5 - k * 8;
      if (v < end) continue;
      furnish('lantern', { u: side * (g.court / 2 + .7), v, w: .8, d: .8 });
      // (the bin a step past the bench's end: nearer, the two overlapped and it was never placed)
      if (v - 4 > end && furnish('seat', { u: side * (g.court / 2 + 1.3), v: v - 4, w: .9, d: 2.2, tall: 1 }, { side: -side })) furnish('bin', { u: side * (g.court / 2 + 1.1), v: v - 5.95, w: .7, d: .7, tall: 1 });
    }
  }
  for (const side of [-1, 1]) for (const v of [0, -g.D / 4, g.D / 4]) {
    if (furnish('seat', { u: side * (g.W / 2 + 3.2), v, w: .9, d: 2.2, tall: 1 }, { side })) { furnish('bin', { u: side * (g.W / 2 + 3.1), v: v + 1.9, w: .7, d: .7, tall: 1 }); break; }
  }
  // (a venue on a lot where the district has no lawns is paved to its edges, trees in pits)
  return { cover: programme.cover ?? (g.paved ? '#c9bfa9' : null), edge: Boolean(programme.edge || g.paved), features, held };
}

// An armillary sphere's rings: two upright, turned, and one lying flat
const upright = new THREE.TorusGeometry(1, .06, 4, 18), flat = new THREE.TorusGeometry(1, .06, 4, 18).rotateX(Math.PI / 2);

// Build what planGrounds laid out, near detail only (bar the platforms'
// canopy and train, which are big enough to see across the city)
export function buildGrounds(g, plan) {
  const { c, at, box } = g;
  const slab = (w, d, v, u, y, colour) => c.polygon(g.localRing(w, d, v, u).map(p => [p.x, p.y]), y, .05, colour);
  const monument = (piece, u, v) => { const p = at(u, v); buildMonument(c, { u: c.east + p.x, s: c.start + p.s, ...piece }, p.x, p.s); };
  // (with a `top`, something someone on foot can climb onto: see Walker.floorAt)
  const hold = (u, v, w, d, top) => {
    const p = at(u, v);
    c.rigid(p.x, p.s, () => { const solid = c.solid(p.x, p.s, w, d); if (solid && top !== undefined) solid.top = top; }, itemFrame(c.start + p.s, c.east + p.x, g.along));
  };
  const stock = (key, geometry, u, v, yaw = g.facing) => { const p = at(u, v); c.item(key, geometry, c.materials.props, [p.x, G + .23, -p.s], [1, 1, 1], '#ffffff', yaw); };
  // Rails along v, or along u
  const rails = (u, v, length, across = false) => {
    for (const side of [-1, 1]) {
      if (across) box(u, G + .15, v + side * GAUGE / 2, length, .1, .08, RAIL);
      else box(u + side * GAUGE / 2, G + .15, v, .08, .1, length, RAIL);
    }
  };
  // Where a track ends, at v
  const buffer = (u, v) => {
    box(u, G + .55, v, 2.1, .9, .5, BUFFER); box(u, G + .72, v - .27, 1.7, .22, .06, COPING);
    hold(u, v, 2.1, .5, G + 1);
  };
  // Street furniture that a car can knock over, standing on the ground at `y`
  const fitting = (kind, u, v, yaw, y, collider) => {
    const p = at(u, v), item = c.prop?.(kind, p.x, p.s, yaw, y);
    if (!item) return;
    collider(p);
    c.knockable?.([item], [{ kind, geometry: cityAssets[kind] }]);
  };
  // (a bench's length is along its own z: a quarter turn lays it along the
  // street, its back, local +x, to +v for `back` 1 and to -v for -1)
  const bench = (u, v, y, back) => fitting('bench', u, v, g.along + back * Math.PI / 2, y, () => hold(u, v, 2, .7));
  // One of the grounds' own pieces (see venue-props.js), knocked loose the
  // same way: `collider` makes its collider at the point, and `items` go
  // with it (a lit pane). `key` is its batch, one to a model.
  const loose = (key, kind, geometry, u, v, yaw, y, collider, items = []) => {
    // (never a structure: see addWalkerAlert)
    const p = at(u, v), item = c.item(key, geometry, c.materials.props, [p.x, y, -p.s], [1, 1, 1], '#ffffff', yaw, 0, false);
    collider(p);
    c.knockable?.([item, ...items], [{ kind, geometry }]);
  };
  for (const f of plan.features) {
    const { u, v, w, d } = f;
    if (f.build) { f.build(g, f); continue; }
    if (f.kind === 'platforms') { platforms(g, f, { slab, hold, stock, rails, fitting }); continue; }
    if (c.distant) continue;
    if (f.kind === 'track') { slab(2.3, d, v, u, SLAB_TOP, TRACKBED); rails(u, v + .3, d - .6); buffer(u, v - d / 2 + .5); }
    else if (f.kind === 'siding') {
      slab(3.6, d, v, u, SLAB_TOP, BALLAST);
      rails(u, v, d - .4);
      buffer(u, v + d / 2 - .45);
      stock(`rail-tram-${f.paint}`, tram(f.paint), u, v - .6);
      hold(u, v - .6, 2.6, TRAM_LENGTH);
    } else if (f.kind === 'stall') monument({ kind: 'stall', colour: f.colour, yaw: g.facing }, u, v);
    else if (f.kind === 'cafe') monument({ kind: 'cafe', colour: f.colour, yaw: g.along }, u, v);
    else if (f.kind === 'fountain') {
      // A round basin on a stone step, a jet's pedestal in the middle
      const p = at(u, v), r = f.radius;
      c.item('basin-rim', basinRim, c.materials.solid, [p.x, G + .4, -p.s], [r, .8, r], '#d7ccb3');
      c.item('basin-water', basinWater, c.materials.glass, [p.x, G + .62, -p.s], [r * .94, 1, r * .94], '#4f93a0');
      round(c, p.x, G + .95, p.s, .9, 1.1, .9, '#d9d1bf');
      round(c, p.x, G + 1.75, p.s, 1.5, .18, 1.5, '#cfc5ad');
      round(c, p.x, G + 2.1, p.s, .36, .6, .36, '#d9d1bf');
      c.post(p.x, p.s, r);
      c.fountain?.(p.x, p.s, { spout: G + 2.4, plume: 1.1, bowls: [[.75, G + 1.84]], pool: [r * .94 - .05, G + .62], ring: 6 });
    } else if (f.kind === 'sculpture') {
      box(u, G + .45, v, 2.2, .9, 2.2, '#d9d1bf');
      const p = at(u, v);
      buildMonument(c, { kind: 'sculpture', u: c.east + p.x, s: c.start + p.s, yaw: g.facing, form: f.form, size: .7 }, p.x, p.s);
    } else if (f.kind === 'reading' || f.kind === 'healing') {
      // A garden room: clipped hedges round it, open in the middle of each
      // side, paths crossing it out through the openings, beds in its
      // quarters and benches
      slab(w + .8, 1.8, v, u, SLAB_TOP, PATH); slab(1.8, d + .8, v, u, SLAB_TOP, PATH);
      const hedge = (hu, hv, length, alongU) => { const p = at(hu, hv); buildHedge(c.bodies, p.x, LAWN_TOP, p.s, alongU ? length : .8, 1.1, alongU ? .8 : length, '#4f7a45', g.along); };
      // (the hedges are walls, as a front garden's are; those along u run on
      // over the corners and those along v stop against them, so the corners close)
      for (const side of [-1, 1]) for (const half of [-1, 1]) {
        hedge(u + half * (w / 4 + 1.1), v + side * d / 2, w / 2 - 1.4, true);
        hold(u + half * (w / 4 + 1.1), v + side * d / 2, w / 2 - 1.4, .8);
        hedge(u + side * w / 2, v + half * (d / 4 + .7), d / 2 - 2.2, false);
        hold(u + side * w / 2, v + half * (d / 4 + .7), .8, d / 2 - 2.2);
      }
      // (each bed far enough from the path along u for a bench between them)
      const bedD = Math.min(2, d / 2 - 2.8), bedV = Math.max(d / 4, 2 + bedD / 2);
      for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        monument({ kind: 'bed', yaw: g.along, w: Math.max(2.4, w / 2 - 4.2), d: bedD, colour: BED_COLOURS[(du + 2 * dv + 3 + g.variant) % BED_COLOURS.length] }, u + du * w / 4, v + dv * bedV);
      }
      // (facing the path, their backs to the beds)
      for (const side of [-1, 1]) bench(u + side * (w / 4), v + side * 1.35, LAWN_TOP, side);
      if (f.kind === 'healing') {
        const p = at(u, v);
        c.item('basin-rim', basinRim, c.materials.solid, [p.x, G + .3, -p.s], [1.4, .6, 1.4], '#d7ccb3');
        c.item('basin-water', basinWater, c.materials.glass, [p.x, G + .46, -p.s], [1.3, 1, 1.3], '#4f93a0');
        c.post(p.x, p.s, 1.4);
        // (a bubbler in the middle of the pool)
        c.fountain?.(p.x, p.s, { spout: G + .46, plume: .5, bowls: [], pool: [1.25, G + .46] });
      }
    } else if (f.kind === 'pools') {
      // A tiled terrace, a long pool with a coping round it and loungers
      const long = w >= d, pw = long ? w - 5 : w - 3.4, pd = long ? d * .42 : d - 5.2, pv = long ? v - d * .14 : v;
      slab(w, d, v, u, SLAB_TOP, '#e2d6bf');
      box(u, G + .22, pv, pw + .7, .24, pd + .7, '#f0e9d8');
      box(u, G + .3, pv, pw, .1, pd, '#4fb6b2', 'glass');
      hold(u, pv, pw + .7, pd + .7);
      // (loungers along the far side, backs to the lot's edge)
      if (long) for (let k = 0; k < 4; k++) {
        const lu = u - pw / 2 + (k + .5) * pw / 4, lv = v + d / 2 - 1.8;
        loose('venue-lounger', 'lounger', sunLounger(), lu, lv, g.along, SLAB_TOP, () => hold(lu, lv, .7, 1.9));
      }
      // (and a beach ball left by the pool's end)
      const bu = u + pw / 2 + .9, bv = pv - pd / 2 - .9;
      if (bu < u + w / 2 - .5 && bv > v - d / 2 + .5) loose('venue-beach-ball', 'ball', beachBall(), bu, bv, 0, SLAB_TOP, p => c.post(p.x, p.s, BEACH_BALL));
    } else if (f.kind === 'stars') {
      // A round garden: beds laid like a compass's points round an
      // armillary sphere on a stone column
      const p = at(u, v), r = w / 2 - 1;
      c.polygon(Array.from({ length: 16 }, (_, k) => { const q = at(u + Math.cos(k / 16 * Math.PI * 2) * r, v + Math.sin(k / 16 * Math.PI * 2) * r); return [q.x, q.s]; }), SLAB_TOP, .05, PATH);
      for (let k = 0; k < 8; k++) {
        const a = (k + .5) / 8 * Math.PI * 2;
        monument({ kind: 'bed', yaw: g.along + a, w: Math.max(2, r * .5), d: 1.3, colour: BED_COLOURS[(k + g.variant) % BED_COLOURS.length] }, u + Math.cos(a) * r * .66, v + Math.sin(a) * r * .66);
      }
      round(c, p.x, G + .95, p.s, .55, 1.7, .55, '#d9d1bf');
      for (const turn of [0, Math.PI / 2]) c.item('armillary-upright', upright, c.materials.solid, [p.x, G + 2.7, -p.s], [.85, .85, .85], '#b58a3a', g.along + turn);
      c.item('armillary-flat', flat, c.materials.solid, [p.x, G + 2.7, -p.s], [.85, .85, .85], '#b58a3a', g.along);
      c.post(p.x, p.s, .6);
    } else if (f.kind === 'stand') {
      // Three rows of seats stepping up away from the courts: a bench of
      // seats at the back of each tread, against the riser behind it, and a
      // rail along the top row's back
      // (each row and its seats one someone on foot can climb to)
      for (let k = 0; k < 3; k++) {
        box(u + f.side * (k * 1.1 - 1.1), G + .25 + k * .35, v, 1.1, .5 + k * .7, d, k % 2 ? '#c9c2b0' : '#b3aa98');
        hold(u + f.side * (k * 1.1 - 1.1), v, 1.1, d, G + .5 + k * .7);
        const seat = u + f.side * (k * 1.1 - .775), top = G + .5 + k * .7;
        box(seat, top + .2, v, .45, .4, d - .4, STAND_SEATS);
        box(seat - f.side * .2, top + .41, v, .07, .02, d - .4, '#e8e3d2');
        hold(seat, v, .45, d - .4, top + .4);
      }
      const back = u + f.side * 1.62, posts = Math.max(2, Math.round(d / 2.5));
      for (let k = 0; k <= posts; k++) box(back, G + 2.4, v - d / 2 + .1 + k * (d - .2) / posts, .06, 1, .06, RAILING);
      box(back, G + 2.9, v, .07, .07, d - .1, RAILING);
      box(back, G + 2.4, v, .04, .04, d - .1, RAILING);
      { const p = at(back, v); c.rigid(p.x, p.s, () => { const rail = c.solid(p.x, p.s, .12, d); if (rail) { rail.base = G + 1.9; rail.height = 1; } }, itemFrame(c.start + p.s, c.east + p.x, g.along)); }
    } else if (f.kind === 'bikes') {
      for (const k of [-1, 1]) fitting('bike-rack', u + k * 1.5, v, g.along, PAVED_TOP, () => hold(u + k * 1.5, v, .8, 1.3));
    } else if (f.kind === 'booth') {
      // A little ticket booth with a round roof and a window to the street,
      // lit after dark by a pane that goes dark if the booth is knocked over
      const q = at(u, v - BOOTH_WINDOW.z), pane = c.box(q.x, G + .05 + BOOTH_WINDOW.y, q.s, BOOTH_WINDOW.w, BOOTH_WINDOW.h, .04, '#f2d27a', 'lit', g.along);
      loose('venue-booth', 'booth', ticketBooth(), u, v, g.along, G + .05, () => hold(u, v, 1.95, 1.95), [pane]);
    } else if (f.kind === 'posters') {
      loose('venue-posters', 'column', posterColumn(), u, v, g.facing, LAWN_TOP, p => c.post(p.x, p.s, .66));
    } else if (f.kind === 'stage') {
      // A courtyard stage: a low platform, a back wall, a roof, tables before it
      slab(w, d, v, u, SLAB_TOP, '#b9ad97');
      box(u, G + .4, v + d / 2 - 1.8, w - 3, .6, 3.2, '#3b3548');
      box(u, G + 2.4, v + d / 2 - .3, w - 3, 4, .3, '#4b4f72');
      box(u, G + 4.5, v + d / 2 - 1.8, w - 2.4, .2, 3.8, '#2c2c34');
      hold(u, v + d / 2 - 1.8, w - 3, 3.2, G + .7);
      hold(u, v + d / 2 - .3, w - 3, .3);
      for (const k of [-1, 1]) monument({ kind: 'cafe', colour: STALL_COLOURS[(k + 2 + g.variant) % STALL_COLOURS.length], yaw: g.along }, u + k * 2.2, v - d / 2 + 1.8);
    } else if (f.kind === 'lantern') fitting('lantern', u, v, 0, LAWN_TOP, p => c.post(p.x, p.s, .2));
    // (a bench looks the way `side` points along the street: its back is to local +x)
    else if (f.kind === 'seat') fitting('bench', u, v, g.along + (f.side > 0 ? Math.PI : 0), LAWN_TOP, () => hold(u, v, .7, 2));
    else if (f.kind === 'bin') fitting('bin', u, v, 0, LAWN_TOP, p => c.post(p.x, p.s, .29));
    else if (f.kind === 'postbox') {
      fitting('post-box', u, v, g.facing, PAVED_TOP, p => c.post(p.x, p.s, .28));
    } else if (f.kind === 'loading') {
      // (parked as any car is: knocked loose by a car, or driven off on foot)
      const models = g.type === 'depot' ? ['pickup', 'van'] : ['van', 'pickup'], pairs = w >= 8 ? [-1, 1] : [0];
      pairs.forEach((k, i) => {
        const p = at(u + k * w / 4, v), paint = g.type === 'depot' ? TRAMS[g.variant % TRAMS.length] : PARKED_PAINTS[(g.variant * 3 + i * 5) % PARKED_PAINTS.length];
        c.parkedCar?.(models[i], p.x, p.s, g.facing + Math.PI, paint, LAWN_TOP);
      });
    } else if (f.kind === 'yard') {
      // A parcel yard, paved, with the post's red vans in it
      slab(w, d, v, u, SLAB_TOP, '#bdb7aa');
      // (parked as any van is: a car can knock one loose, and someone on foot drive it off)
      for (const k of w >= 10 ? [-1, 1] : [0]) {
        const p = at(u + k * w / 4, v);
        c.parkedCar?.('van', p.x, p.s, g.facing, POST_RED, SLAB_TOP);
      }
    }
  }
}

// A platform with its yellow edges and a track beside it or either side, on
// ballast, under a canopy on posts, buffers at the tracks' ends and a train
// standing at the face nearer the building. Laid along v beside the shed, or
// along u (`across`) behind it. In its own terms `a` runs along the tracks
// and `b` across them.
function platforms(g, f, { slab, hold, stock, rails, fitting }) {
  const { c, at, box } = g, across = f.across;
  const long = across ? f.w : f.d, wide = across ? f.d : f.w, length = long - 2;
  const P = (a, b) => across ? [f.u + a, f.v + b] : [f.u + b, f.v + a];
  const piece = (a, b, y, la, h, lb, colour) => { const [u, v] = P(a, b); box(u, y, v, across ? la : lb, h, across ? lb : la, colour); };
  // (b toward the building: it stands at smaller v behind, or toward u = 0 beside)
  const toward = across ? -1 : f.u > 0 ? -1 : 1;
  const single = f.tracks === 1, deck = single ? toward * 1.5 : 0, faces = single ? [-toward * 1.8] : [-3.5, 3.5];
  slab(across ? long : wide - .4, across ? wide - .4 : long, f.v, f.u, SLAB_TOP, BALLAST);
  piece(0, deck, G + .5, length, .9, 3.6, '#bdb6a6');
  // Along each face a pale coping just proud of the deck and over its edge,
  // and the yellow line a step in from it
  for (const edge of single ? [-toward] : [-1, 1]) {
    if (!c.distant) piece(0, deck + edge * 1.71, G + .965, length + .1, .03, .28, COPING);
    piece(0, deck + edge * 1.3, G + .955, length, .02, .1, '#e3c65a');
  }
  for (const b of faces) {
    const [u, v] = P(0, b);
    rails(u, v, long - .6, across);
    // (buffers where the tracks end: at the far end beside the shed, both ends behind it)
    for (const end of across ? [-1, 1] : [1]) {
      piece(end * (long / 2 - .45), b, G + .55, .5, .9, 2.1, BUFFER);
      const [hu, hv] = P(end * (long / 2 - .45), b);
      hold(hu, hv, across ? .5 : 2.1, across ? 2.1 : .5, G + 1);
    }
  }
  const posts = Math.max(2, Math.round(length / 9));
  for (let k = 0; k <= posts; k++) {
    const [u, v] = P(-length / 2 + 1 + k * (length - 2) / posts, deck), p = at(u, v);
    round(c, p.x, G + 2.9, p.s, .16, 4, .16, '#3d4246');
    c.post(p.x, p.s, .1);
    // Benches in every other bay, facing the tracks: back to back on an
    // island, backs to the far edge beside a single track
    if (k % 2 === 0) continue;
    const middle = -length / 2 + 1 + (k - .5) * (length - 2) / posts;
    for (const side of single ? [toward] : [-1, 1]) {
      // (a bench's back, its local +x, to +b at a quarter turn less across)
      const [bu, bv] = P(middle, deck + side * (single ? .9 : .45)), back = single ? side : -side;
      fitting('bench', bu, bv, g.along + (across ? Math.PI / 2 : 0) + (back > 0 ? 0 : Math.PI), G + .95, () => hold(bu, bv, across ? 2 : .7, across ? .7 : 2));
    }
  }
  const canopy = single ? 4.6 : 6.2, shift = single ? -toward * .5 : 0;
  piece(0, deck + shift, G + 5.05, length, .22, canopy, '#62958b');
  piece(0, deck + shift, G + 4.88, length - .4, .12, canopy - .6, '#dcd6c6');
  // (a platform someone on foot can climb onto, and walk along)
  { const [u, v] = P(0, deck); hold(u, v, across ? length : 3.6, across ? 3.6 : length, G + .95); }
  // The train at the face nearer the building, from the platform's street end
  const track = single ? faces[0] : toward * 3.5, step = CARRIAGE_LENGTH + .6;
  const count = Math.min(3, Math.floor((length - 1) / step)), start = across ? -count * step / 2 : -length / 2 + .8;
  for (let k = 0; k < count; k++) {
    const [u, v] = P(start + (k + .5) * step, track);
    stock(`rail-carriage-${f.paint}`, carriage(f.paint), u, v, g.facing + (across ? Math.PI / 2 : 0));
  }
  if (count) { const [u, v] = P(start + count * step / 2, track); hold(u, v, across ? count * step : 3, across ? 3 : count * step); }
}
