import * as THREE from 'three';
import { seededRandom } from './route.js';
import { PAVEMENT_LEVEL as G } from './city-route.js';
import { edgeFacade, edgeWindows, shopAwning, cornice, exitDistance, through } from './city-building-parts.js';
import { footprintSolids } from './colliders.js';
import { landmarkSite, venueFootprint } from './landmark-site.js';
import { discoverySignFor, signCore } from './city-signs.js';
import { round, clock } from './city-detail-assets.js';
import { Parts } from './city-assets.js';
import { roofWedge, vaultGeometry, vaultRibs } from './city-roofs.js';
import { rooftopSolid } from './city-roof-forms.js';
import { circle, gabled } from './city-shapes.js';
import { basinRim, basinWater } from './city-public-space-geometry.js';
import { balancingBeam, standingBeam, STANDING_BEAM } from './city-sculptures.js';
import { grassArea } from './city-grass.js';
import { faceYaw, alongYaw, itemFrame } from './city-layout-render.js';
import { cityStyleDistrict } from './city.js';
import { buildMonument } from './city-monuments.js';
import { BED_COLOURS } from './city-parks.js';
import { HALL_WARM, nightLit } from './city-glass.js';
import { planGrounds, buildGrounds } from './landmark-grounds.js';
import { basketballHoop, tennisNet, flagpole, basketball, BASKETBALL } from './venue-props.js';
import { TALL_LANDMARKS } from './tall-landmarks.js';
import { parkedSpec } from '../special-models.js';
import { difference, intersection, region, solids, union } from '../mapgen/booleans.js';
import { offsetPolygon, calcPolygonArea, insidePolygon, distanceToPolyline } from '../mapgen/polygon-util.js';

// The places a passenger asks for stand out from the street they are on: a
// civic hall with a portico and a dome or a clock tower, a hotel tower, a
// vaulted station shed, a cinema's marquee, an observatory's dome, a club's
// courts. Each is fitted to its site the way any building is, a rectangle
// square to the site's main street (see landmark-site.js), built in map
// coordinates from that rectangle's own axes (along the street, and into the
// site), with the venue's name across its front or on a stone plinth in its
// forecourt. The rest of the site is its grounds: lawn, a paved forecourt
// from the street to the door and a path round the building, and trees along
// the edges and in the open lawn.

const dome = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
const spire = new THREE.ConeGeometry(1, 1, 4);
// The rooftop donut as two shells of one ring that meet at their seams: the
// icing round its outer rim and the dough across its faces and hole. (Two whole rings, one
// a little wider and one a little fatter, crossed at a shallow slant and
// flickered along where they met.)
function donutShell(rims) {
  const positions = [], tube = 10, around = 22;
  const at = (i, j) => {
    const u = i / around * Math.PI * 2, v = j / tube * Math.PI * 2, r = 1 + .42 * Math.cos(v);
    return [r * Math.cos(u), r * Math.sin(u), .42 * Math.sin(v)];
  };
  for (let j = 0; j < tube; j++) {
    if ((Math.cos((j + .5) / tube * Math.PI * 2) > .5) !== rims) continue;
    for (let i = 0; i < around; i++) {
      const a = at(i, j + 1), b = at(i, j), c = at(i + 1, j), d = at(i + 1, j + 1);
      positions.push(...a, ...b, ...d, ...b, ...c, ...d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}
const icing = donutShell(true), dough = donutShell(false);
// The half-disc that closes each end of a vaulted roof
const gable = new THREE.CircleGeometry(1, 14, 0, Math.PI);
const frontGlazing = new THREE.PlaneGeometry(1, 1);
const PALE_STONE = '#e3d7bd', PALE_TRIM = '#efe4c9', COPPER = '#62958b', GLASS = '#5e8a9a', LAWN = '#7f9a5e', PAVING = '#c9bfa9';
// What each kind of venue is built of, and its trim, where that is not the
// City Hall's pale stone: they were all of it, and none could be told from
// the next down the street
const LOOKS = {
  museum: ['#d2ba94', '#ebdfc6'], library: ['#a1685a', '#e6d8bd'], postoffice: ['#c6c1b5', '#ebe6da'], bathhouse: ['#e6d2ba', '#f4e9d3'],
  hospital: ['#eef0ec', '#dbe3e4'], station: ['#bd9a80', '#ece0c8'], depot: ['#a98c72', '#ddcfb2'], market: ['#d8c49c', '#f1e5c8'], farmersmarket: ['#c1c8a6', '#eee8d0'], observatory: ['#e6e6de', '#f4f1e6'],
};
// A venue's upright sign, in bars: each letter's strokes [across, up, long, lean] in a square of 1
const STROKES = {
  A: [[-.38, 0, 1, 0], [.38, 0, 1, 0], [0, .42, .6, Math.PI / 2], [0, -.05, .6, Math.PI / 2]], C: [[-.38, 0, 1, 0], [.06, .42, .7, Math.PI / 2], [.06, -.42, .7, Math.PI / 2]],
  E: [[-.38, 0, 1, 0], [.06, .42, .7, Math.PI / 2], [.02, 0, .6, Math.PI / 2], [.06, -.42, .7, Math.PI / 2]], I: [[0, 0, 1, 0]],
  J: [[.3, .08, .84, 0], [-.04, -.42, .7, Math.PI / 2], [-.32, -.28, .3, 0]], M: [[-.4, 0, 1, 0], [.4, 0, 1, 0], [-.18, .2, .62, .62], [.18, .2, .62, -.62]],
  N: [[-.38, 0, 1, 0], [.38, 0, 1, 0], [0, 0, 1.1, .66]], Z: [[0, .42, .92, Math.PI / 2], [0, -.42, .92, Math.PI / 2], [0, 0, 1.06, -.72]],
};
// This week's films in the cinema's poster cases
const CROSS = '#ff4a3c';
const POSTERS = ['#c9463d', '#e8b64a', '#3f6f9c', '#6b4c8a', '#2f8f83', '#e07b39'];
// The observatory's telescope out through its dome, in a unit dome, aimed
// along the street so that its tube shows side on
const telescope = (() => {
  const p = new Parts();
  p.beam([-.2, .42, -.05], [.72, 1.1, .2], .075, '#d8d2c2', 8);
  p.beam([.66, 1.06, .18], [.8, 1.16, .22], .095, '#3d4246', 8);
  return p.finish();
})();

const KIND = {
  cityhall: 'hall', museum: 'hall', library: 'hall', postoffice: 'hall', bathhouse: 'hall', hospital: 'hall',
  hotel: 'tower', station: 'shed', depot: 'shed', market: 'shed', farmersmarket: 'shed',
  cinema: 'marquee', music: 'marquee', observatory: 'observatory', sports: 'club', firehouse: 'firehouse',
  donut: 'diner', clock: 'plaza', art: 'plaza', garden: 'glasshouse',
};

export function buildLandmark(c, lot, place) { return through(buildLandmarkSteps(c, lot, place)); }
// (its grounds, body and windows a few steps each: a venue was a cell's
// slowest step, up to a millisecond here)
export function* buildLandmarkSteps(c, lot, place) {
  const site = place.footprint ?? venueFootprint(landmarkSite(lot), place.type);
  if (!site) return false;
  const random = seededRandom((lot.seed ^ 0x51ed) >>> 0), tall = TALL_LANDMARKS[place.type], kind = tall ? 'tall' : KIND[place.type] ?? 'hall';
  const { width: W, depth: D, tx, ty, nx, ny, setback } = site;
  const cx = site.centre.x - c.east, cs = site.centre.y - c.start;
  // A point in the site's own axes: along the street, into the lot
  const at = (along, into) => ({ x: cx + tx * along + nx * into, s: cs + ty * along + ny * into });
  const localRing = (w, d, into = 0, along = 0) => [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) => { const p = at(u + along, v + into); return { x: p.x, y: p.s }; });
  const along = alongYaw(tx, ty), facing = faceYaw(-nx, -ny);
  const box = (u, y, v, w, h, d, colour, kind = 'solid') => {
    // All glazed boxes here face the street. At skyline distance their
    // fronts join the ordinary windows' plane batch, without another draw.
    const p = at(u, v - (c.distant && kind === 'glass' ? d / 2 : 0));
    if (c.distant && kind === 'glass') c.item('distant-glass', frontGlazing, c.materials.glass, [p.x, y, -p.s], [w, h, 1], colour, facing);
    else c.box(p.x, y, p.s, w, h, d, colour, kind, along);
  };
  const [STONE, TRIM] = LOOKS[place.type] ?? [PALE_STONE, PALE_TRIM];
  const colour = place.color, wall = kind === 'firehouse' ? '#a4574a' : kind === 'diner' ? '#e8c9c9' : kind === 'tower' ? '#d8c7a8' : STONE;
  const bodies = c.bodies, front = -D / 2;
  const sign = discoverySignFor(place.type, place.variant);
  // The building's record, collision and the venue's name across its front
  const record = height => c.features.buildings.push({ x: c.east + cx, s: c.start + cs, area: W * D, height, type: `landmark-${place.type}`, floors: Math.round(height / 3.6), roofType: 'flat', wall });
  const solidBody = (ring, top, under) => footprintSolids(c, ring, top, under);
  // What a flat roof has up on it, at every distance: a lift house, a unit or
  // two of plant, and roof lights down the middle where they are wanted. `y`
  // the roof's top, w by d the roof, its middle `into` the site
  const onRoof = (y, w, d, into = 0, lights = 0, aside = 0) => {
    const deck = y + .18, thing = (u, v, wide, deep, high, colour, lid) => {
      const ring = localRing(wide, deep, into + v, u);
      bodies.prism(ring, deck - .02, deck + high, colour); bodies.polygon(ring, deck + high, lid);
      if (!c.distant) rooftopSolid(c, ring, deck + high, y);
    };
    const wide = Math.min(4.4, w * .22), deep = Math.min(3.4, d * .3);
    thing(-w * .32, d * .26, wide, deep, 2.9, wall, TRIM);
    // (its lid stands out over a door)
    if (!c.distant) {
      const lid = localRing(wide + .4, deep + .4, into + d * .26, -w * .32);
      bodies.prism(lid, deck + 2.84, deck + 3.06, TRIM); bodies.polygon(lid, deck + 3.06, TRIM); bodies.polygon(lid, deck + 2.84, TRIM, null, false);
      box(-w * .32, deck + 1.1, into + d * .26 - deep / 2 - .03, 1.2, 2.2, .08, '#c9c1b0'); box(-w * .32, deck + 1.05, into + d * .26 - deep / 2 - .06, .95, 2.05, .08, '#4a5456');
    }
    for (const u of w > 22 ? [w * .3, w * .3 - 4] : [w * .3]) {
      thing(u, d * .3, 2.8, 1.9, 1.5, '#919b9b', '#58656d');
      if (!c.distant) for (const s of [-.66, .66]) { const p = at(u + s, into + d * .3); round(c, p.x, deck + 1.56, p.s, 1.06, .12, 1.06, '#2f383c'); }
    }
    for (let k = 0; k < lights; k++) {
      const ring = localRing(3.4, 1.9, into - d * .12, aside + (k - (lights - 1) / 2) * 5.2);
      bodies.prism(ring, deck - .02, deck + .5, '#cfcaba'); gabled(bodies, ring, deck + .5, .75, '#8fb3b8', '#8fb3b8');
      if (!c.distant) rooftopSolid(c, ring, deck + .9, y);
    }
  };
  // A helipad, raised a step off the roof: its ring and its H are let into
  // the deck and not laid over it, so nothing flickers from high up
  const helipad = (y, u, v, r) => {
    const m = at(u, v), rim = k => circle(m.x, m.s, r * k, 20), pad = '#66757b', white = '#eeebdf', top = y + .75;
    const H = [[-.3, -.42], [-.14, -.42], [-.14, -.08], [.14, -.08], [.14, -.42], [.3, -.42], [.3, .42], [.14, .42], [.14, .08], [-.14, .08], [-.14, .42], [-.3, .42]].map(([a, b]) => { const p = at(u + a * r, v + b * r); return { x: p.x, y: p.s }; });
    bodies.prism(rim(1), y + .16, top, '#aeb4ac');
    bodies.polygon(rim(1), top, pad, null, true, [rim(.88)]); bodies.polygon(rim(.88), top, white, null, true, [rim(.76)]);
    bodies.polygon(rim(.76), top, pad, null, true, [H]); bodies.polygon(H, top, white);
    if (c.distant) return;
    footprintSolids(c, rim(1), top);
    for (let k = 0; k < 8; k++) { const a = (k + .5) * Math.PI / 4; box(u + Math.cos(a) * r * .95, top + .06, v + Math.sin(a) * r * .95, .24, .14, .24, '#ffe3a0', 'lit'); }
  };
  // A collider w by d at (u, v) in the site's axes; with a `top`, a step or
  // a ledge someone on foot can climb onto
  const block = (u, v, w, d, top) => {
    const p = at(u, v);
    c.rigid(p.x, p.s, () => { const solid = c.solid(p.x, p.s, w, d); if (solid && top !== undefined) solid.top = top; }, itemFrame(c.start + p.s, c.east + p.x, along));
  };
  // A piece a car can knock over (see venue-props.js and LooseProps), its
  // collider made by `collider` at the point; `key` is its batch, one to a model
  const loose = (key, kind, geometry, u, v, y, yaw, collider) => {
    // (never a structure, though the venue is: see addWalkerAlert)
    const p = at(u, v), item = c.item(key, geometry, c.materials.props, [p.x, y, -p.s], [1, 1, 1], '#ffffff', yaw, 0, false);
    collider(p);
    c.knockable?.([item], [{ kind, geometry }]);
  };
  // What the building's own collider covers, where that is not the site's
  // whole rectangle (a club's courts are open ground, a glasshouse stands
  // back from its site's front)
  let footprint = null;
  // The name board, as big as fits between `bottom` and `top` and no wider
  // than `widthMax` (or than `fits` allows, for one on a gable), its board
  // mounted a hand's width proud of the wall at `wall`. The patch of wall
  // round it is kept clear of windows and pilasters (see edgeFacade).
  const boards = [];
  const keepClear = (wall, halfWidth, bottom, top, u = 0) => boards.push({ wall, from: u - halfWidth, to: u + halfWidth, bottom, top });
  const nameBoard = (bottom, top, widthMax, wall = front, fits = () => true) => {
    if (!sign) return;
    let h = Math.min(top - bottom - .2, Math.min(widthMax, 8.5) / sign.aspect, 3.8);
    while (h > .8 && !fits(h * sign.aspect + .2, bottom + .1 + h)) h *= .92;
    const w = h * sign.aspect, y = Math.min((bottom + top) / 2, bottom + .1 + h / 2), p = at(0, wall - .15);
    keepClear(wall, w / 2 + .45, y - h / 2 - .45, y + h / 2 + .45);
    if (c.distant) return;
    c.signFace('sign-board', sign, p.x, y, p.s, facing, w, h, .06, .09);
    // (brackets behind the board hold it off the wall)
    const core = signCore(sign, w, h);
    for (const side of [-1, 1]) box(side * core.width * .3, y + core.y, wall - .05, .14, core.height * .8, .1, '#2f3538');
    return { half: w / 2, bottom: y - h / 2, top: y + h / 2 };
  };
  // Or free-standing on a low stone plinth, facing the street
  const plinthSign = (u, into, width = 4.6) => {
    if (c.distant || !sign) return;
    const p = at(u, into);
    box(u, G + .45, into, width * .8 + .8, .9, .7, STONE);
    box(u, G + .93, into, width * .8 + 1, .1, .8, TRIM);
    c.standingSign(sign, p.x, p.s, facing, width, 1.1, { height: .98 });
    c.rigid(p.x, p.s, () => c.solid(p.x, p.s, width * .8 + .8, .7), itemFrame(c.start + p.s, c.east + p.x, along));
  };
  // Windows round a body, drawn once the name boards are up so that none
  // stands behind one
  const windowRuns = [];
  const windows = (ring, bottom, floors, type = 'deco') => windowRuns.push([ring, bottom, floors, type]);
  const drawWindows = function* () {
    for (const [ring, bottom, floors, type] of windowRuns) for (let i = 0; i < ring.length; i++) {
      yield;
      const f = edgeFacade(c, ring[i], ring[(i + 1) % ring.length]);
      f.street = false;
      // (a board on this wall: square with it, and close to its face)
      for (const board of boards) {
        const q = f.local(at(0, board.wall).x, at(0, board.wall).s);
        if (Math.abs(q.outward) < .6 && Math.abs(f.normal.x * nx + f.normal.y * ny) > .95) f.clear.push({ ...board, from: q.offset + board.from, to: q.offset + board.to });
      }
      if (f.span >= 3) edgeWindows(c, { type, variation: 1, accent: colour }, f, bottom, floors, random);
    }
  };
  // Glazing that is lit after dark (see nightLit), and its light on the
  // paving in front (see NightLighting), one patch to a doorway or front
  const glow = (u, wall, width, light) => {
    if (c.distant || !c.features?.shopLights) return;
    const p = at(u, wall - 1.9), x = c.east + p.x, z = -(c.start + p.s);
    if (c.features.shopLights.some(patch => Math.hypot(patch.x - x, patch.z - z) < 4)) return;
    c.features.shopLights.push({ x, z, yaw: Math.atan2(ty, tx), width, light });
  };
  // A way in beneath the canopy or portico. Reserve it before the window
  // pass so that no sill or pilaster runs across the doorway. The same few
  // pieces serve a glazed pair of public doors or a single staff door. The
  // public doors are lit at night, a staff door dimly.
  const shops = kind === 'diner' || place.type === 'market' || place.type === 'farmersmarket';
  const entrance = (u = 0, wall = front, w = 2.8, h = 3.1, level = .1) => {
    keepClear(wall, w / 2 + .35, G + level, G + level + h + .3, u);
    box(u, G + level + h / 2, wall - .12, w + .3, h + .24, .16, TRIM);
    box(u, G + level + h / 2, wall - .23, w, h, .08, nightLit('#375563', w <= 1.6 ? 2 : shops ? 0 : HALL_WARM), 'glass');
    if (w > 1.6) glow(u, wall, w + 2, 0);
    if (w > 1.6) box(u, G + level + h / 2, wall - .3, .1, h, .08, TRIM);
    if (!c.distant) for (const side of w > 1.6 ? [-1, 1] : [1]) box(u + side * (w > 1.6 ? .18 : w * .32), G + level + 1.25, wall - .36, .06, .42, .08, '#cfb88a');
  };
  // A lamp on a mast or in a lantern, glowing its own color after dark from
  // every side and at every distance (a pair of panes is what CityLights reads)
  const beacon = (u, y, v, size = .5, tint = '#ff5a3c') => {
    if (!c.distant) { box(u, y, v, size, size, size, tint, 'lit'); return; }
    const p = at(u, v);
    for (const yaw of [facing, facing + Math.PI]) c.item('distant-lit', frontGlazing, c.materials.lit, [p.x, y, -p.s], [size, size, 1], tint, yaw);
  };
  // A sign standing out from the front at `u`, a word down both its sides to
  // be read along the street, in lit letters between two lit edges
  const uprightSign = (word, u, bottom, top, board, ink, edge) => {
    const deep = 1.5, v = front - .1 - deep / 2, step = (top - bottom - .5) / word.length, size = Math.min(step * .74, deep * .62);
    keepClear(front, .75, bottom, top, u);
    box(u, (bottom + top) / 2, v, .42, top - bottom, deep, board);
    for (const side of [-1, 1]) {
      const p = at(u + side * .23, v), yaw = along + side * Math.PI / 2;
      if (c.distant) { c.item('distant-lit', frontGlazing, c.materials.lit, [p.x, (bottom + top) / 2, -p.s], [size * .5, top - bottom - 1, 1], ink, yaw); continue; }
      [...word].forEach((letter, i) => { for (const [across, up, long, lean] of STROKES[letter]) { const q = at(u + side * .23, v + side * across * size); c.box(q.x, top - .25 - step * (i + .5) + up * size, q.s, size * .16, long * size, .05, ink, 'lit', yaw, lean); } });
    }
    if (!c.distant) for (const y of [bottom + .1, top - .1]) box(u, y, v, .5, .1, deep + .1, edge, 'lit');
    if (!c.distant) box(u, (bottom + top) / 2, v - deep / 2 - .03, .14, top - bottom, .08, edge, 'lit');
  };
  const civic = kind === 'hall' || place.type === 'station';
  // Loading bays need an apron across all their doors, not a narrow footpath
  // leaving the outer bays opening onto grass.
  const service = place.type === 'depot' || place.type === 'firehouse';
  const court = tall?.court ? Math.min(W + 2, tall.court(W, D)) : Math.min(W + 2, service ? W + 1 : civic ? Math.max(14, W * .7) : Math.max(8, W * .5));
  const lotLocal = lot.polygon.map(p => ({ x: p.x - c.east, y: p.y - c.start }));
  // A hall under a portico has its name on a stone plinth on the lawn to one
  // side of its forecourt, facing the street where the flower bed on that side
  // would be, clear of the way up to its door; with no lawn there to take it,
  // at the forecourt's edge
  const plinthAt = (() => {
    if (kind !== 'hall' || place.type === 'hospital' || place.type === 'bathhouse') return null;
    const into = front - Math.max(2, setback * .55);
    const onLot = (u, v) => { const p = at(u, v); return insidePolygon({ x: p.x, y: p.s }, lotLocal); };
    if (setback >= 4.5) for (const side of [-1, 1]) {
      const u = side * (court / 2 + 3.3);
      if ([-3.2, 3.2].every(du => [-.8, .8].every(dv => onLot(u + du, into + dv)))) return { u, into, side };
    }
    // (no lawn: against the front beside the portico's steps, or failing that
    // at the forecourt's edge)
    const porch = Math.min(W * .62, 22);
    for (const side of [-1, 1]) {
      const u = side * (porch / 2 + 3.9);
      if ([-2.6, 2.6].every(du => [-.5, .5].every(dv => onLot(u + du, front - 1.4 + dv)))) return { u, into: front - 1.4, side: 0 };
    }
    // (and failing both, the name goes across the portico instead: a plinth
    // at the forecourt's edge stood among the columns on a shallow site)
    return null;
  })();
  // What else the grounds hold, by the kind of place (see landmark-grounds.js).
  // The depot's tracks run out of its workshop doors (see the shed below).
  const doors = place.type === 'depot' ? (() => { const width = Math.min(6.5, (W * .55 - 3) / 2); return [-1.5 - width / 2, 1.5 + width / 2]; })() : [];
  const onLot = (u, v) => { const p = at(u, v); return insidePolygon({ x: p.x, y: p.s }, lotLocal); };
  // (a civic hall's beds either side of its forecourt, drawn below with its flags)
  const beds = civic && setback >= 5 ? [-1, 1].filter(side => onLot(side * (court / 2 + 2), front - setback / 2) && plinthAt?.side !== side) : [];
  const taken = beds.map(side => ({ u: side * (court / 2 + 2), v: front - setback / 2, w: 2.2, d: Math.min(setback - 1.5, 9) }));
  // (and what a tall landmark lays out on its grounds itself, trees and all kept off it)
  if (tall?.held) taken.push(...tall.held({ place, site, W, D, front, setback, court, variant: place.variant, onLot }));
  // What stands over or before the front, which the grounds' pieces keep off
  // (a poster column stood under a club's marquee, its finial in the canopy):
  // a marquee's canopy and the hospital's (`over` the clearance under them,
  // for what is lower), its ambulance, a portico and its steps (5.8 m out
  // from the front), and the flags
  const keep = [], stepsWide = kind === 'hall' && place.type !== 'hospital' && place.type !== 'bathhouse' ? Math.min(W * .62, 22) + 2 : 0;
  // (the hospital's canopy reaches over its ambulance, which stands 3 m out from the middle)
  const ambulance = parkedSpec('ambulance'), shelter = Math.min(W - 2, Math.max(Math.min(14, W * .6), 2 * (3.6 + ambulance.length)));
  if (kind === 'marquee') keep.push({ u: 0, v: front - 2, w: Math.min(W * .8, 18), d: 4, over: 3.7 });
  if (place.type === 'hospital') keep.push({ u: 0, v: front - 2.1, w: shelter, d: 4.2, over: 3.6 }, { u: 3 + ambulance.length / 2, v: front - .9 - ambulance.width / 2, w: ambulance.length, d: ambulance.width });
  if (stepsWide) keep.push({ u: 0, v: front - 2.9, w: stepsWide, d: 5.8, steps: true });
  if (tall?.keep) keep.push(...tall.keep({ W, D, front, setback, court, variant: place.variant }));
  // A civic hall's flags either side of the way in, near the street; where a
  // portico's steps reach that far, beside them or else before them (none
  // where neither leaves room by a bed or the name's plinth)
  const flags = !(civic && setback >= 5) ? [] : [-1, 1].filter(side => onLot(side * (court / 2 + 2), front - setback / 2)).map(side => {
    const v = front - setback + 1.2, by = [...taken, plinthAt && { u: plinthAt.u, v: plinthAt.into, w: 6.4, d: 1.6 }].filter(Boolean);
    const spots = !stepsWide || v < front - 6.2 || court / 2 - .8 > stepsWide / 2 + .45 ? [[court / 2 - .8, v]] : [[stepsWide / 2 + .45, v], [court / 2 - .8, front - 6.2]];
    const clear = ([u, fv]) => onLot(side * u, fv - .5) && !by.some(o => Math.abs(side * u - o.u) < (.7 + o.w) / 2 && Math.abs(fv - o.v) < (.7 + o.d) / 2);
    const spot = spots.length === 1 ? spots[0] : spots.find(clear);
    return spot && { side, u: side * spot[0], v: spot[1], w: .7, d: .7 };
  }).filter(Boolean);
  keep.push(...flags);
  const layout = { c, at, box, localRing, onLot, type: place.type, variant: place.variant, W, D, setback, front, court, plinth: plinthAt, doors, along, facing, taken, keep, paved: Boolean(site.paved), programme: tall?.grounds };
  const plan = planGrounds(layout);
  yield;
  // The grounds: the site laid to lawn (or paved, for a works, a station or a
  // market), the forecourt from the street to the door and a path round the
  // building, clipped to the lot; trees along the lot's edges and in its open
  // lawn, clear of both, the name's plinth and whatever the grounds hold; and
  // for a civic hall flower beds either side of the forecourt and its flags
  const grounds = function* () {
    // Rectangle fitting can put the site well behind an irregular street
    // edge. Reach the actual lot boundary, not just its nominal setback;
    // clipping below keeps the forecourt wholly within the grounds.
    const reach = Math.max(setback + 8, ...lotLocal.map(p => front - ((p.x - cx) * nx + (p.y - cs) * ny))) + .1;
    const apron = localRing(court, reach, front - reach / 2);
    // The path round the building, carried on to the lot's edge wherever it
    // stops so short of it that only a strip of lawn would be left between
    const halfW = W / 2 + 1.6, halfD = D / 2 + 1.6, spread = [-.9, -.45, 0, .45, .9];
    const gap = ([u, v], du, dv) => { const p = at(u, v), q = { x: p.x, y: p.s }; return insidePolygon(q, lotLocal) ? exitDistance(q, tx * du + nx * dv, ty * du + ny * dv, lotLocal) : 0; };
    const grow = (points, du, dv) => { const gaps = points.map(p => gap(p, du, dv)).filter(Number.isFinite); return gaps.length && Math.min(...gaps) < 3 ? Math.min(8, Math.max(...gaps)) + .5 : 0; };
    const out = { front: grow(spread.map(k => [k * halfW, -halfD]), 0, -1), back: grow(spread.map(k => [k * halfW, halfD]), 0, 1),
      left: grow(spread.map(k => [-halfW, k * halfD]), -1, 0), right: grow(spread.map(k => [halfW, k * halfD]), 1, 0) };
    const around = [at(-halfW - out.left, -halfD - out.front), at(halfW + out.right, -halfD - out.front), at(halfW + out.right, halfD + out.back), at(-halfW - out.left, halfD + out.back)];
    const paving = intersection(region(union(solids([apron, around.map(p => ({ x: p.x, y: p.s }))]))), solids([lotLocal]));
    // (its ten-centimeter edge at the pavement is closed as every thin slab's is, see addSurfacePolygon)
    for (const piece of paving) c.polygon(piece.outer.map(p => [p.x, p.y]), G + .07, .06, PAVING);
    // (the ground stops just under its edge: two centimeters below the whole
    // of it, it came through in specks seen from high up)
    const under = paving.map(piece => offsetPolygon(piece.outer, -.08)).filter(ring => ring.length >= 3), ground = under.length ? difference([lotLocal], solids(under)) : [];
    if (ground.some(piece => piece.holes.length)) ground.length = 0;
    for (const ring of ground.length ? ground.map(piece => piece.outer) : [lotLocal]) c.polygon(ring.map(p => [p.x, p.y]), G + .05, .06, plan.cover || LAWN);
    if (!plan.cover) grassArea(c, lotLocal.map(p => [p.x, p.y]), LAWN, G + .08);
    yield;
    // Where a tree may stand: on the lawn, clear of the lot's edge, the
    // building and the forecourt
    const edge = [...lotLocal, lotLocal[0]];
    const local = p => ({ along: (p.x - cx) * tx + (p.y - cs) * ty, into: (p.x - cx) * nx + (p.y - cs) * ny });
    const clear = (p, margin) => {
      const q = local(p);
      if (Math.abs(q.along) < W / 2 + margin && Math.abs(q.into) < D / 2 + margin) return false;
      if (q.along > -halfW - out.left - 1 && q.along < halfW + out.right + 1 && q.into > -halfD - out.front - 1 && q.into < halfD + out.back + 1) return false;
      if (Math.abs(q.along) < court / 2 + 2.5 && q.into < front + 1) return false;
      // (nor on the name's plinth, or between it and the street, nor on what the grounds hold)
      if (plinthAt && Math.abs(q.along - plinthAt.u) < 3.2 + margin && q.into < plinthAt.into + .8 + margin) return false;
      if (plan.held.some(r => Math.abs(q.along - r.u) < r.w / 2 + margin - 1.5 && Math.abs(q.into - r.v) < r.d / 2 + margin - 1.5)) return false;
      return insidePolygon(p, lotLocal) && distanceToPolyline(p, edge) > 2.6;
    };
    const trees = [];
    // (on paving, each in a pit of soil)
    const pit = (p, size = 1.5) => c.polygon([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [p.x + (tx * a + nx * b) * size / 2, p.y + (ty * a + ny * b) * size / 2]), G + .075, .05, '#5b4a3a');
    const plant = (p, scale) => {
      if (trees.some(q => Math.hypot(q.x - p.x, q.y - p.y) < 6.5)) return;
      trees.push(p);
      // (at every distance: without them a landmark's grounds were a bare lawn from the air, and its trees came up all at once)
      c.tree(p.x, p.y, scale);
      if (plan.cover && !c.distant) pit(p);
    };
    const inward = offsetPolygon(lotLocal, -3.4);
    if (inward.length >= 3) {
      const loop = [...inward, inward[0]];
      let travelled = random() * 9;
      for (let i = 0; i < loop.length - 1; i++) {
        const a = loop[i], b = loop[i + 1], length = Math.hypot(b.x - a.x, b.y - a.y);
        for (; travelled < length; travelled += 9.5) {
          const p = { x: a.x + (b.x - a.x) * travelled / length, y: a.y + (b.y - a.y) * travelled / length };
          if (clear(p, 4.5)) plant(p, 6.8 + random() * 2);
        }
        travelled -= length;
      }
    }
    // A few more in the open lawn, in loose groups (a yard, or formal
    // grounds, keep theirs to the edges)
    const area = calcPolygonArea(lotLocal), wanted = plan.edge ? 0 : Math.floor(area / 520);
    for (let k = 0, placed = 0; k < wanted * 6 && placed < wanted; k++) {
      const q = at((random() - .5) * (W + 40), (random() - .5) * (D + 40)), p = { x: q.x, y: q.s };
      if (!clear(p, 6)) continue;
      const before = trees.length;
      plant(p, 7 + random() * 2.5);
      if (trees.length > before) placed++;
    }
    yield;
    buildGrounds(layout, plan);
    // (the beds and hedges are only built close to, and draw nothing at random,
    // so what is drawn next, a tower's floors, is the same at both levels)
    if (c.distant) return;
    if (civic && setback >= 5) {
      for (const side of [-1, 1]) {
        const bed = at(side * (court / 2 + 2), front - setback / 2);
        if (!insidePolygon({ x: bed.x, y: bed.s }, lotLocal)) continue;
        if (plinthAt?.side !== side) buildMonument(c, { kind: 'bed', u: c.east + bed.x, s: c.start + bed.s, yaw: along + Math.PI / 2, w: Math.min(setback - 1.5, 9), d: 2.2, colour: BED_COLOURS[(place.variant + (side > 0 ? 1 : 0)) % BED_COLOURS.length] }, bed.x, bed.s);
        // and a flag either side of the way in, flying outward
        const flag = flags.find(f => f.side === side);
        if (flag) loose(`venue-flag-${colour}`, 'flag', flagpole(colour), flag.u, flag.v, G + .07, along + (side > 0 ? 0 : Math.PI), p => c.post(p.x, p.s, .3));
      }
    }
  };
  const forecourtSign = () => plinthSign(plinthAt.u, plinthAt.into);
  // (each step down to the ground: the top one, reaching back past the one
  // below it to the landing, hung ten centimeters over the forecourt there)
  // (each a step up on foot; to a car the second riser is a wall, met by its
  // nose before its wheels are up the first)
  const steps = (w, into) => {
    for (let k = 0; k < 3; k++) {
      box(0, G + (.2 + k * .3) / 2, into - 1.6 + k * .5, w + 2 - k * .6, .2 + k * .3, 1.2, TRIM);
      block(0, into - 1.6 + k * .5, w + 2 - k * .6, 1.2, G + .2 + k * .3);
    }
  };
  const portico = (w, height, depth = 3.6) => {
    // Paired columns leave a central opening; the steps meet a landing all
    // the way back to the door rather than ending in a drop behind them.
    const count = Math.max(4, Math.round(w / 6.4) * 2), spacing = w / count;
    box(0, G + .4, front - depth / 2, w + .8, .8, depth, TRIM);
    block(0, front - depth / 2, w + .8, depth, G + .8);
    for (let k = 0; k < count; k++) { const p = at(-w / 2 + (k + .5) * spacing, front - depth / 2); round(c, p.x, G + height / 2, p.s, .9, height, .9, TRIM); c.post(p.x, p.s, .45); }
    box(0, G + height + .6, front - depth / 2 + .2, w + 1, 1.2, depth + .6, TRIM);
    // A pediment of two wedges meeting at the middle
    for (const side of [-1, 1]) {
      const p = at(side * w / 4, front - depth / 2 + .2), rise = Math.min(3.2, w * .14);
      c.item('roof-fill', roofWedge, c.materials.solid, [p.x, G + height + 1.2, -p.s], [w / 2 + .5, rise, depth + .6], TRIM, along + (side > 0 ? Math.PI : 0));
    }
    steps(w, front - depth);
    for (const side of [-1, 1]) { const p = at(side * (w / 2 + .6), front - depth); c.post(p.x, p.s, .6); }
  };
  const domeOn = (y, radius, drum = 3, u = 0, v = 0) => {
    const p = at(u, v);
    round(c, p.x, y + drum / 2, p.s, radius * 2.1, drum, radius * 2.1, STONE);
    c.item('landmark-dome', dome, c.materials.solid, [p.x, y + drum, -p.s], [radius, radius * .9, radius], COPPER);
    round(c, p.x, y + drum + radius * .9 + .6, p.s, .5, 1.4, .5, TRIM);
  };
  // A barrel vault along the depth of the building, closed at both ends: a
  // glazed gable to the street (a station's, a market's), or `endColour` all round
  const vault = (width, rise, depth, base, roofColour, material = c.materials.solid, endColour = STONE, glazed = true) => {
    const p = at(0, 0);
    // (its eaves a little proud of the walls all round: the vault's edge dips
    // below its base, and flush it would share the top of each wall's face)
    // (a batch takes its first item's material, so glass and stone vaults batch apart)
    const glass = material === c.materials.glass ? '-glass' : '';
    c.item(`roof-vault${glass}`, vaultGeometry, material, [p.x, base, -p.s], [width / 2 + .15, rise, depth + .3], roofColour, faceYaw(nx, ny));
    if (glass) vaultRibs(c, p.x, p.s, width / 2 + .15, rise, depth + .3, base, faceYaw(nx, ny), G + 1);
    for (const end of [-1, 1]) {
      const q = at(0, end * (depth / 2 - .08)), street = end < 0 && glazed;
      c.item(street ? 'landmark-gable-front' : `landmark-gable${glass}`, gable, street && material === c.materials.solid ? c.materials.glass : material, [q.x, base, -q.s], [width / 2 - .1, rise - .1, 1], street ? '#8fb3b4' : endColour, end < 0 ? facing : facing + Math.PI);
    }
  };
  // The glazing bars of a vault's front gable (see vault): uprights cut to the
  // arch and a transom, stopping short of the clock or the board on it
  // (`clear`, its half width and its foot and head over the gable's own)
  const gableBars = (base, rise, clear) => {
    if (c.distant) return;
    const a = W / 2 - .1, b = rise - .1, out = front + .02, count = Math.max(6, 2 * Math.round(W / 6)), line = b * .36;
    const arch = u => b * Math.sqrt(Math.max(0, 1 - (u / a) ** 2)), pieces = (from, to, cut) => (cut ? [[from, cut[0]], [cut[1], to]] : [[from, to]]).filter(([p, q]) => q - p > .3);
    for (let k = 1; k < count; k++) {
      const u = (k / count - .5) * 2 * a;
      for (const [p, q] of pieces(0, Math.min(arch(u - .07), arch(u + .07)) - .02, clear && Math.abs(u) < clear.half + .2 && [clear.bottom - .1, clear.top + .1])) box(u, base + (p + q) / 2, out, .14, q - p, .12, TRIM);
    }
    const reach = a * Math.sqrt(1 - ((line + .08) / b) ** 2) - .02;
    for (const [p, q] of pieces(-reach, reach, clear && line > clear.bottom - .2 && line < clear.top + .2 && [-clear.half - .1, clear.half + .1])) box((p + q) / 2, base + line, out, q - p, .14, .1, TRIM);
  };
  // A works' north-light roof: a row of sawtooth bays across the front, each
  // a sheeted slope and a glazed upright face, the ends in the walls' stone.
  // Plain faces in the chunk's body mesh, near and far.
  const sawtooth = base => {
    const teeth = Math.max(3, Math.round(W / 7.5)), step = W / teeth, rise = Math.min(3.4, step * .48);
    const point = (u, v, y) => { const p = at(u, v); return [p.x, y, -p.s]; };
    const up = [0, 1, 0], side = [tx, 0, -ty], out = v => [nx * v, 0, -ny * v];
    const triangle = (a, b, d, colour, towards) => {
      const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      if (n[0] * towards[0] + n[1] * towards[1] + n[2] * towards[2] < 0) [b, d] = [d, b];
      bodies.face(...a, ...b, ...d, colour);
    };
    const quad = (a, b, d, e, colour, towards) => { triangle(a, b, d, colour, towards); triangle(a, d, e, colour, towards); };
    for (let k = 0; k < teeth; k++) {
      const u0 = -W / 2 + k * step, u1 = u0 + step, top = base + rise;
      quad(point(u0, -D / 2, base), point(u1, -D / 2, top), point(u1, D / 2, top), point(u0, D / 2, base), '#8b9494', up);
      quad(point(u1, -D / 2, base), point(u1, -D / 2, top), point(u1, D / 2, top), point(u1, D / 2, base), '#4f6d76', side);
      for (const v of [-1, 1]) triangle(point(u0, v * D / 2, base), point(u1, v * D / 2, base), point(u1, v * D / 2, top), STONE, out(v));
    }
  };
  const clockTower = (u, v, base, height, size = 5) => {
    const p = at(u, v);
    c.box(p.x, base + height / 2, p.s, size, height, size, STONE, 'solid', along);
    c.box(p.x, base + height + .3, p.s, size + .6, .6, size + .6, TRIM, 'solid', along);
    // (pilasters at its corners up to a band under the clocks)
    if (!c.distant) {
      const band = base + height - size * 1.05;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const q = at(u + a * (size / 2 - .2), v + b * (size / 2 - .2));
        c.box(q.x, (base + band) / 2, q.s, .55, band - base, .55, TRIM, 'solid', along);
      }
      c.box(p.x, band + .15, p.s, size + .2, .3, size + .2, TRIM, 'solid', along);
    }
    c.item('landmark-spire', spire, c.materials.solid, [p.x, base + height + .6 + 2.2, -p.s], [size * .78, 4.4, size * .78], COPPER, along + Math.PI / 4);
    if (!c.distant) for (let k = 0; k < 4; k++) {
      const yaw = facing + k * Math.PI / 2, q = { x: p.x + Math.sin(yaw) * (size / 2 + .06), s: p.s - Math.cos(yaw) * (size / 2 + .06) };
      clock(c, q.x, base + height - size * .55, q.s, size * .72, yaw);
    }
    c.post(p.x, p.s, size * .6);
  };
  yield* grounds();
  yield;
  // (a tall landmark is built by its own module, from the same pieces: see tall-landmarks.js)
  if (tall) {
    yield* tall.build({ c, place, site, variant: place.variant, W, D, front, setback, court, random, colour, tx, ty, nx, ny, along, facing, sign, bodies, at, localRing, box, block, loose, onLot,
      solidBody, record, keepClear, nameBoard, plinthSign, windows, entrance, glow, beacon, clockTower, domeOn });
    yield* drawWindows();
    return true;
  }
  let top = G;
  if (kind === 'hall') {
    const H = place.type === 'cityhall' ? 15 : place.type === 'hospital' ? 16 : 12.5, body = localRing(W, D);
    bodies.prism(body, G, G + H, wall);
    cornice(bodies, body, G + H, TRIM, '#8d9a92', wall, 1, []);
    windows(body, G + 1, Math.floor((H - 2) / 3.6));
    const porch = Math.min(W * .62, 22);
    if (place.type === 'hospital') {
      entrance(0, front, 3.8, 3.35);
      // A canopy over the ambulance bay, a fascia round its open sides with
      // a red band along it, on a post at each front corner, and a red cross
      // on the front
      box(0, G + 4.05, front - 2.1, shelter, .3, 4.2, '#d9d0bd');
      box(0, G + 4.02, front - 4.15, shelter + .1, .66, .2, TRIM);
      box(0, G + 4.02, front - 4.26, shelter + .02, .14, .02, '#c9463d');
      for (const side of [-1, 1]) {
        box(side * shelter / 2, G + 4.015, front - 2.05, .2, .63, 4.1, TRIM);
        box(side * (shelter / 2 + .11), G + 4.02, front - 2.05, .02, .14, 4.1, '#c9463d');
        const p = at(side * (shelter / 2 - .5), front - 3.8);
        round(c, p.x, G + 1.95, p.s, .4, 3.9, .4, TRIM);
        box(side * (shelter / 2 - .5), G + .15, front - 3.8, .6, .3, .6, '#cfc5ad');
        c.post(p.x, p.s, .3);
      }
      // (lit after dark, over a pale blue band round the walls)
      const band = localRing(W + .16, D + .16);
      bodies.prism(band, G + H - 3.75, G + H - 2.65, '#a3c6d2'); bodies.polygon(band, G + H - 2.65, '#a3c6d2', null, true, [localRing(W - .1, D - .1)]);
      // (a lit cross within a painted one: by day a lit pane is dark)
      const cross = (long, wide, bar) => { bar(0, long, wide); for (const side of [-1, 1]) bar(side * (long + wide) / 4, wide, (long - wide) / 2); };
      cross(4.4, 1.4, (y, w, h) => box(0, G + H - 3.2 + y, front - .15, w, h, .3, '#c9463d'));
      cross(3.7, .7, (y, w, h) => {
        const p = at(0, front - .34);
        if (c.distant) c.item('distant-lit', frontGlazing, c.materials.lit, [p.x, G + H - 3.2 + y, -p.s], [w, h, 1], CROSS, facing); else box(0, G + H - 3.2 + y, front - .31, w, h, .04, CROSS, 'lit');
      });
      // A glazed stair up either end of the front, lit all night
      if (W > 20) for (const side of [-1, 1]) {
        const u = side * (W / 2 - 2.9), low = G + 4.9, high = G + H - 4.3;
        keepClear(front, 1.75, low - .4, high + .3, u);
        box(u, (low + high) / 2, front - .14, 2.9, high - low + .3, .28, TRIM);
        box(u, (low + high) / 2, front - .3, 2.5, high - low, .08, nightLit('#5f8794', 1), 'glass');
        if (!c.distant) for (let k = 1; k < 3; k++) box(u, low + (high - low) * k / 3, front - .35, 2.5, .14, .06, TRIM);
        if (!c.distant) box(u, (low + high) / 2, front - .35, .1, high - low, .06, TRIM);
      }
      // The ambulance under the canopy, a meter clear of the doors and inside
      // its posts, its nose to the doors and its driver's side to the street
      // (see CityChunk.parkedCar: it can be knocked loose or taken)
      const stand = at(1.9 + 1.1 + ambulance.length / 2, front - .9 - ambulance.width / 2);
      c.parkedCar('ambulance', stand.x, stand.s, Math.atan2(ny, nx), ambulance.paint, G + .1);
      keepClear(front, 2.5, G + H - 5.7, G + H - .7);
      // (the name above the canopy, clear of it from across the street)
      nameBoard(G + 5.8, G + 9.4, W * .6);
      const pad = Math.min(9, D * .32, W * .22);
      helipad(G + H, W * .5 - pad - 3, -D * .5 + pad + 3, pad);
      onRoof(G + H, W, D, 0, W > 38 ? 3 : 2, -W * .24);
    } else if (place.type === 'bathhouse') {
      // A terracotta vault over the pools
      // (its gable terracotta to the street too: glazed, it read from the road as a dark hump)
      vault(W - 1.2, Math.min(5, W * .2), D - 1.2, G + H, '#c07a55', c.materials.solid, '#d8b48f', false);
      // A tiled arcade across the front, turquoise piers under a terracotta band
      const bays = Math.max(3, Math.round(porch / 3.4));
      entrance(bays % 2 ? 0 : porch / bays / 2, front, Math.min(2.5, porch / bays - 1.1));
      for (let k = 0; k <= bays; k++) { box(-porch / 2 + k * porch / bays, G + 2.1, front - 1.4, .8, 4.2, .8, '#4aa3a0'); block(-porch / 2 + k * porch / bays, front - 1.4, .8, .8); }
      box(0, G + 4.6, front - 1.4, porch + .8, .8, 1.2, '#c07a55');
      box(0, G + 5.05, front - 1.4, porch + 1.2, .12, 1.4, TRIM);
      for (let k = 0; k < bays; k++) box(-porch / 2 + (k + .5) * porch / bays, G + .06, front - 1.4, porch / bays - .8, .12, 1.8, '#7fc1bd');
      nameBoard(G + 5.9, G + H - 1, porch);
    } else {
      portico(porch, H - 3.2);
      entrance(0, front, Math.min(2.8, porch / Math.max(4, Math.round(porch / 6.4) * 2) - 1.2), 3.6, .8);
      if (plinthAt) forecourtSign();
      else nameBoard(G + H - 3.15, G + H - 2.05, porch, front - 3.72);
    }
    // What stands on the roof tells the halls apart: City Hall's dome and
    // clock tower; a museum's dome, a raised top-lit court or a glazed
    // gallery vault; a library's glass reading drum or lantern (the two of a
    // kind in a city have neighboring variants, so they differ)
    const side = Math.min(W, D);
    if (place.type === 'cityhall' || (place.type === 'museum' && place.variant === 0)) domeOn(G + H + .5, side * .2);
    if (place.type === 'museum' && place.variant === 1) {
      const court = localRing(W * .5, D * .5, D * .05);
      bodies.prism(court, G + H, G + H + 2.4, GLASS); bodies.polygon(court, G + H + 2.4, TRIM);
      cornice(bodies, court, G + H + 2.4, TRIM, '#8d9a92', STONE, .5, []);
    }
    if (place.type === 'museum' && place.variant === 2) vault(W * .42, Math.min(W * .21, 4.2), D - 5, G + H, '#8fb9b5', c.materials.glass, '#8fb9b5');
    if (place.type === 'library' && place.variant !== 1) {
      // (lit warm after dark, as a reading room would be)
      const p = at(0, 0), drum = side * (place.variant === 2 ? .3 : .38), tall = place.variant === 2 ? 7 : 5;
      round(c, p.x, G + H + .4, p.s, drum + 1, .8, drum + 1, STONE);
      round(c, p.x, G + H + .8 + tall / 2, p.s, drum, tall, drum, nightLit(GLASS, 0), 'y', 'glass');
      round(c, p.x, G + H + .95 + tall, p.s, drum + .8, .3, drum + .8, TRIM);
      if (place.variant === 2) c.item('landmark-dome', dome, c.materials.solid, [p.x, G + H + 1.1 + tall, -p.s], [drum / 2 + .2, drum * .35, drum / 2 + .2], COPPER);
    }
    if (place.type === 'library' && place.variant === 1) { const p = localRing(side * .4, side * .4); bodies.prism(p, G + H, G + H + 4.5, GLASS); bodies.polygon(p, G + H + 4.5, TRIM); }
    if (place.type === 'cityhall') clockTower(0, D / 2 - 4, G + H, 11);
    if (place.type === 'postoffice') {
      // The post's clock over its door, on a stone attic above the portico
      // (City Hall keeps the clock tower)
      box(0, G + H + 2.3, front + .8, 6.4, 4.6, 1.6, STONE);
      box(0, G + H + 4.75, front + .8, 7, .3, 2.2, TRIM);
      if (!c.distant) { const q = at(0, front - .06); clock(c, q.x, G + H + 2.9, q.s, 2.5, facing); }
      // Roof lights over the sorting hall
      for (const v of [-D / 2 + 5.5, -D / 2 + 9.5]) if (v + 1.2 < D / 2 - 1.5) {
        const light = localRing(W * .55, 2.4, v);
        bodies.prism(light, G + H, G + H + 1.5, GLASS); bodies.polygon(light, G + H + 1.5, TRIM);
      }
      // and the post's envelope in the pediment, on a red crest
      if (!c.distant) {
        const rise = Math.min(3.2, porch * .14), y = G + H - 3.2 + 1.2 + rise * .4, v = front - 3.72;
        box(0, y, v, 2.1, 1.45, .08, '#b8453a');
        box(0, y, v - .06, 1.7, 1.08, .06, '#f2ead6');
        for (const side of [-1, 1]) { const p = at(side * .42, v - .1); c.box(p.x, y + .2, p.s, .98, .07, .04, '#9c3a31', 'solid', along, side * .6); }
      }
    }
    // (the hospital's roof is flat, with a helipad to come down on)
    top = G + H + (place.type === 'hospital' ? 0 : 12);
  } else if (kind === 'tower') {
    // (a tower in the middle of town; anywhere else, a few floors over its
    // podium, not 50 or 60 meters over houses of two or three)
    const tall = ['Downtown', 'Midtown'].includes(cityStyleDistrict(place.s, place.u)), draw = random();
    const podium = localRing(W, D), H1 = 9, floors = tall ? 11 + Math.floor(draw * 6) : 3 + Math.floor(draw * 3), tower = localRing(W - 6, D - 6, 1.5), H2 = H1 + floors * 3.6;
    bodies.prism(podium, G, G + H1, wall);
    cornice(bodies, podium, G + H1, TRIM, '#8a9189', wall, .8, []);
    bodies.prism(tower, G + H1, G + H2, '#cdb892');
    windows(podium, G + 1.2, 2); windows(tower, G + H1 + .4, floors, 'office');
    // A stepped copper crown and a canopy over the door
    const crown = localRing(W - 10, D - 10, 1.5);
    if (calcPolygonArea(crown) > 20) { bodies.prism(crown, G + H2, G + H2 + 4, COPPER); bodies.polygon(crown, G + H2 + 4, '#4d7a72'); }
    bodies.polygon(tower, G + H2, '#8a9189');
    box(0, G + 4.2, front - 1.7, Math.min(12, W * .5), .45, 3.4, COPPER);
    entrance(0, front, 3.4, 3.5);
    nameBoard(G + 5.5, G + H1 - .6, W * .7);
    top = G + H2 + 4;
  } else if (kind === 'shed') {
    const H = 8, body = localRing(W, D), rise = Math.min(W * .24, 8);
    bodies.prism(body, G, G + H, wall);
    bodies.polygon(body, G + H, '#8d8c80');
    if (place.type === 'depot') sawtooth(G + H);
    else vault(W, rise, D, G + H, place.type === 'station' ? '#7e9aa0' : '#a47460');
    windows(body, G + 1, 1, 'loft');
    const market = place.type === 'market' || place.type === 'farmersmarket';
    const glazed = W * .55;
    keepClear(front, glazed / 2 + .35, G + .1, G + 5.9);
    if (place.type === 'depot') {
      // Two broad workshop doors with a staff entrance between them. Solid
      // panels, a glazed strip and a few seams read as doors from the road.
      const width = Math.min(6.5, (glazed - 3) / 2), offset = 1.5 + width / 2;
      for (const side of [-1, 1]) {
        const u = side * offset;
        box(u, G + 2.55, front - .08, width + .3, 4.9, .12, TRIM);
        box(u, G + 2.5, front - .2, width, 4.8, .1, '#6d807c');
        box(u, G + 3.65, front - .28, width - .5, .7, .06, nightLit('#375563', 2), 'glass');
        if (!c.distant) for (const height of [1.1, 2.2, 4.25]) box(u, G + height, front - .28, width - .15, .055, .06, '#acb5a9');
      }
      entrance(0, front, 1.4, 3.1);
    } else {
      // Station and market front glazing, framed with mullions and a transom.
      box(0, G + 3.2, front - .08, glazed + .3, 5.3, .12, TRIM);
      // (a station's concourse lit cool white after dark, a market's warm)
      box(0, G + 3.2, front - .2, glazed, 5, .1, nightLit(GLASS, place.type === 'station' ? 1 : 0), 'glass');
      glow(0, front, glazed, place.type === 'station' ? 1 : 0);
      const doorHeight = market ? 2.65 : 3.5, transom = doorHeight + .35;
      box(0, G + transom, front - .3, glazed, .16, .14, TRIM);
      const bays = Math.max(1, Math.round((glazed / 2 - 1.85) / 3));
      for (const side of [-1, 1]) for (let k = 0; k <= bays; k++) {
        const u = side * (1.85 + k * (glazed / 2 - 1.85) / bays);
        box(u, G + 3.2, front - .3, .14, 5.1, .14, TRIM);
      }
      entrance(0, front - .2, 3.4, doorHeight);
    }
    if (place.type === 'station') {
      const dial = Math.min(3.4, rise * .7);
      clock(c, at(0, front - .2).x, G + H + rise * .45, at(0, front - .2).s, dial, facing);
      gableBars(G + H, rise, { half: dial / 2, bottom: rise * .45 - dial / 2, top: rise * .45 + dial / 2 });
      nameBoard(G + 5.9, G + H - .3, W * .5);
    } else if (place.type === 'depot') nameBoard(G + 5.3, G + H - .2, W * .5);
    else {
      // (on the gable's glass, the whole board inside its curve)
      const a = W / 2 - .1, b = rise - .1;
      const board = nameBoard(G + H + .3, G + H + rise * .7, W * .45, front + .08, (w, top) => w / 2 + .4 <= a * Math.sqrt(Math.max(0, 1 - ((top - G - H) / b) ** 2)));
      gableBars(G + H, rise, board && { half: board.half, bottom: board.bottom - G - H, top: board.top - G - H });
    }
    if (market) {
      // The shops' sloping fabric awnings, with a gap at the central doorway.
      const f = edgeFacade(c, body[0], body[1]);
      for (const side of [-1, 1]) shopAwning(c, f, side * (glazed + 4.2) / 4, (glazed - 4.2) / 2, colour, 0);
    } else if (place.type === 'station') {
      box(0, G + 4.2, front - 1.45, Math.min(glazed, 11), .22, 2.9, COPPER);
    }
    top = G + H + (place.type === 'depot' ? 3.4 : rise);
  } else if (kind === 'marquee') {
    const H = 13, body = localRing(W, D), music = place.type === 'music', paint = music ? '#4b4f72' : '#b6604f';
    bodies.prism(body, G, G + H, paint);
    cornice(bodies, body, G + H, TRIM, '#6f6d77', paint, .8, []);
    windows(body, G + 4.8, 2);
    // The marquee: a lit canopy and a sign above it
    box(0, G + 4.3, front - 2, Math.min(W * .8, 18), 1, 4, '#2c2c34');
    if (!c.distant) box(0, G + 4.3, front - 4.05, Math.min(W * .8, 18), .5, .1, '#ffd98a', 'lit');
    if (music) {
      // The club's keyboard across its front over the canopy, and neon up its
      // corners and under its cornice (dark tubes by day)
      const span = W - 1.6, keys = Math.max(7, Math.round(span / .42)), key = span / keys;
      keepClear(front, W / 2, G + 4.85, G + 6.35);
      box(0, G + 5.6, front - .08, span + .16, 1.2, .12, '#f4efe2');
      if (!c.distant) {
        for (let k = 1; k < keys; k++) box(-span / 2 + k * key, G + 5.45, front - .15, .03, .9, .04, '#8f8a80');
        for (let k = 0; k < keys - 1; k++) if ([0, 1, 3, 4, 5].includes(k % 7)) box(-span / 2 + (k + 1) * key, G + 5.85, front - .17, key * .56, .7, .08, '#1c1d24');
        for (const side of [-1, 1]) box(side * (W / 2 - .35), G + (6.5 + H - .9) / 2, front - .1, .12, H - .9 - 6.5, .12, '#ff5fa8', 'lit');
        box(0, G + H - .75, front - .1, W - .7, .12, .12, '#5fd8ff', 'lit');
      }
      nameBoard(G + 6.7, G + H - 1.4, W * .75);
    } else {
      nameBoard(G + 6.2, G + H - 1.4, W * .75);
      // Poster cases either side of the doors
      if (!c.distant) for (const side of [-1, 1]) for (let k = 0; k < 2; k++) {
        const u = side * (4.1 + k * 1.75);
        if (Math.abs(u) + .8 > W / 2 - .5) continue;
        box(u, G + 1.75, front - .08, 1.4, 2.1, .12, '#2c2c34');
        box(u, G + 1.75, front - .16, 1.1, 1.75, .04, POSTERS[(k * 2 + (side > 0 ? 1 : 0) + place.variant) % POSTERS.length]);
      }
    }
    const corner = (place.variant % 2 ? -1 : 1) * (W / 2 - (music ? 1.5 : 1));
    if (music) uprightSign('JAZZ', corner, G + 6.6, G + H + 1.4, '#2c2a44', '#ff8fc4', '#5fd8ff'); else uprightSign('CINEMA', corner, G + 5.5, G + H + 2.2, '#7d2f2b', '#ffe7ae', '#ffd98a');
    for (const side of [-1, 1]) entrance(side * 1.65, front, 2.6, 3.2);
    onRoof(G + H, W, D, 0, music ? Math.min(3, Math.floor(W / 7)) : 0);
    top = G + H;
  } else if (kind === 'observatory') {
    const H = 6, body = localRing(W, D, D * .1), radius = Math.min(W, D) * .3;
    footprint = body;
    bodies.prism(body, G, G + H, STONE);
    cornice(bodies, body, G + H, TRIM, '#8d9a92', STONE, .6, []);
    windows(body, G + .8, 1);
    domeOn(G + H, radius, 6, 0, D * .1);
    const scope = at(0, D * .1);
    c.item('observatory-telescope', telescope, c.materials.props, [scope.x, G + H + 6, -scope.s], [radius, radius, radius], '#ffffff', facing);
    nameBoard(G + 3.8, G + H - .4, W * .6, front + D * .1);
    entrance(0, front + D * .1, 2.6);
    top = G + H + 6 + radius;
  } else if (kind === 'club') {
    // A clubhouse at the back, and courts side by side in front of it:
    // tennis on green with a net across, or basketball on blue with a hoop at
    // each end, each lined in white
    const depth = Math.max(7, D * .32), house = localRing(W, depth, D / 2 - depth / 2), H = 5;
    footprint = house;
    bodies.prism(house, G, G + H, '#e7dcc4');
    cornice(bodies, house, G + H, TRIM, '#8d9a92', '#e7dcc4', .6, []);
    windows(house, G + .6, 1);
    onRoof(G + H, W, depth, D / 2 - depth / 2, Math.min(5, Math.floor(W / 7)));
    const length = D - depth - 2, middle = -depth / 2 - .5, count = Math.max(1, Math.floor((W - 2) / 15)), unit = (W - 2) / count;
    const flat = (w, d, into, u, y, height, tint) => c.polygon(localRing(w, d, into, u).map(p => [p.x, p.y]), y, height, tint);
    flat(W - 2, length, middle, 0, G + .09, .06, '#b76a4f');
    // (the courts are ground over the street's height: what lands on them,
    // or drives onto them, stands at their top, not 11 cm into them)
    block(0, middle, W - 2, length, G + .11);
    for (let k = 0; k < count; k++) {
      const u = -(W - 2) / 2 + (k + .5) * unit, tennis = (k + place.variant) % 2 === 0, w = unit - 3, d = length - 4;
      flat(w, d, middle, u, G + .11, .04, tennis ? '#5d9a73' : '#4f7fa6');
      if (c.distant) continue;
      for (const end of [-1, 1]) {
        flat(w, .14, middle + end * (d / 2 - .07), u, G + .14, .02, '#f1eee4');
        flat(.14, d, middle, u + end * (w / 2 - .07), G + .14, .02, '#f1eee4');
      }
      flat(w, .14, middle, u, G + .14, .02, '#f1eee4');
      // (a net and its posts come away together; a hoop's board faces the court)
      if (tennis) loose(`venue-net-${w.toFixed(1)}`, 'net', tennisNet(w), u, middle, G + .11, along, p => c.rigid(p.x, p.s, () => c.solid(p.x, p.s, w + 1, .16), itemFrame(c.start + p.s, c.east + p.x, along)));
      else {
        for (const end of [-1, 1]) loose('venue-hoop', 'hoop', basketballHoop(), u, middle + end * (d / 2 + .4), G + .09, along + (end > 0 ? 0 : Math.PI), p => c.post(p.x, p.s, .22));
        // (and the ball, left by the center circle)
        loose('venue-basketball', 'ball', basketball(), u + 1.2, middle - .8, G + .11, along, p => c.post(p.x, p.s, BASKETBALL));
      }
    }
    nameBoard(G + 1.9, G + H - .5, W * .5, D / 2 - depth);
    entrance(W * .3, D / 2 - depth, 2.6);
    top = G + H;
  } else if (kind === 'firehouse') {
    const H = 9, body = localRing(W, D);
    bodies.prism(body, G, G + H, wall);
    cornice(bodies, body, G + H, TRIM, '#7e7a74', wall, .8, []);
    windows(body, G + 5, 1, 'brick');
    // Where the forecourt is shallow, a bay stands open, its engine out on
    // the apron (below)
    const doors = Math.max(2, Math.min(3, Math.floor(W / 7))), open = setback >= 4 ? -1 : Math.floor(doors / 2);
    for (let k = 0; k < doors; k++) {
      const u = (k - (doors - 1) / 2) * W / (doors + .5);
      box(u, G + 2.35, front - .08, 4.7, 4.7, .12, TRIM);
      if (k === open) { box(u, G + 2.3, front - .2, 4.4, 4.6, .1, '#1f2427'); continue; }
      box(u, G + 2.3, front - .2, 4.4, 4.6, .1, '#b8453a');
      box(u, G + 3.25, front - .28, 3.7, .65, .06, nightLit('#375563', 2), 'glass');
      if (!c.distant) for (const height of [1.2, 2.2]) box(u, G + height, front - .28, 4.2, .06, .06, '#a26b59');
    }
    // The engine stands along the front on the apron, before the open bay
    // if there is one, clear of the staff door, its driver's side to the
    // street. It can be knocked loose or taken (see CityChunk.parkedCar), so
    // none of it may stand in the building: it would be shoved out when
    // woken. Nose out of its bay at full size, it reached across the pavement.
    const engine = parkedSpec('fireengine'), bay = open < 0 ? 0 : (open - (doors - 1) / 2) * W / (doors + .5);
    const stand = at(Math.min(bay, W / 2 - 1.1 - 1.1 - engine.length / 2), front - 1.3 - engine.width / 2);
    c.parkedCar('fireengine', stand.x, stand.s, Math.atan2(ny, nx), engine.paint, G + .1);
    entrance(W / 2 - 1.1, front, 1.2, 2.6);
    // The hose tower
    const p = at(W / 2 - 2.5, D / 2 - 2.5);
    c.box(p.x, G + 8.5, p.s, 4, 17, 4, wall, 'solid', along);
    c.box(p.x, G + 17.3, p.s, 4.6, .6, 4.6, TRIM, 'solid', along);
    nameBoard(G + 5.1, G + H - .6, W * .6);
    top = G + 17.6;
  } else if (kind === 'diner') {
    const H = 5, body = localRing(W * .9, Math.min(D, 18), -D / 2 + Math.min(D, 18) / 2);
    footprint = body;
    bodies.prism(body, G, G + H, wall);
    cornice(bodies, body, G + H, '#f5eee0', '#e2a3b5', wall, .6, []);
    box(0, G + 2.1, -D / 2 - .15, W * .7, 2.4, .2, nightLit(GLASS, 0), 'glass');
    glow(0, -D / 2, W * .7, 0);
    entrance(0, front - .2, 2.4);
    // The roof sign: the name on a board standing on legs just behind the
    // parapet, clear over it, and the giant donut on its posts behind and
    // above the board, facing the street, so that neither hides the other
    const deck = G + H + .18, bottom = G + H + .95, radius = Math.min(3.2, W * .16);
    const h = sign ? Math.min(2.6, W * .55 / sign.aspect) : 2.6, boardTop = bottom + h, into = -D / 2 + .9;
    if (sign && !c.distant) {
      const w = h * sign.aspect, p = at(0, into), core = signCore(sign, w, h);
      c.signFace('sign-board', sign, p.x, bottom + h / 2, p.s, facing, w, h, .06, .09);
      for (const side of [-1, 1]) box(side * core.width * .32, (deck + bottom + h / 2 + core.y) / 2, into + .1, .14, bottom + h / 2 + core.y - deck, .12, '#2f3538');
    }
    const middle = boardTop + .35 + radius * 1.42, p = at(0, into + 1.6);
    c.item('landmark-icing', icing, c.materials.solid, [p.x, middle, -p.s], [radius, radius, radius * 1.08], '#d98ea7', facing);
    c.item('landmark-dough', dough, c.materials.solid, [p.x, middle, -p.s], [radius, radius, radius * 1.08], '#c98d5c', facing);
    for (const side of [-1, 1]) { const q = at(side * radius * .55, into + 1.6); round(c, q.x, (deck + middle - radius * 1.1) / 2, q.s, .22, middle - radius * 1.1 - deck, .22, '#3d4246'); }
    top = middle + radius * 1.42;
  } else if (kind === 'glasshouse') {
    const H = 7, body = localRing(W * .8, D * .7);
    footprint = body;
    bodies.prism(body, G, G + 1, STONE);
    bodies.prism(offsetPolygon(body, -.3), G + 1, G + H, GLASS);
    vault(W * .8, Math.min(W * .25, 6), D * .7, G + H, '#8fb9b5', c.materials.glass, '#8fb9b5');
    for (let k = -2; k <= 2; k++) { const q = at(k * W * .16, front + D * .15 + .1); round(c, q.x, G + H / 2 + .5, q.s, .22, H - 1, .22, '#e9e5d8'); }
    plinthSign(-(W * .25), front + D * .15 - 2.2);
    entrance(0, front + D * .15, 2.6, 3.4);
    top = G + H + 6;
  } else {
    // An open square: paving, with a clock tower or a sculpture and a pool
    c.polygon(localRing(W + 3, D + 3).map(q => [q.x, q.y]), G + .09, .06, '#cdbf9f');
    const p = at(0, 0);
    if (place.type === 'clock') clockTower(0, 0, G, 16, 4.6);
    else {
      c.item('landmark-sculpture', balancingBeam, c.materials.solid, [p.x, G + .2, -p.s], [.32, .32, .32], colour, along);
      c.item('landmark-sculpture-base', standingBeam, c.materials.solid, [p.x, G + .2, -p.s], [.32, .32, .32], STANDING_BEAM, along);
      c.post(p.x, p.s, 3.5);
    }
    const pool = at(0, D * .3);
    if (!c.distant && D > 22) {
      c.item('basin-rim', basinRim, c.materials.solid, [pool.x, G + .35, -pool.s], [3.2, .7, 3.2], '#d7ccb3');
      c.item('basin-water', basinWater, c.materials.glass, [pool.x, G + .5, -pool.s], [3, 1, 3], '#4f93a0');
      c.post(pool.x, pool.s, 3.3);
    }
    plinthSign(-(W * .3), front + 1.8);
    yield* drawWindows();
    record(16);
    return true;
  }
  yield* drawWindows();
  record(top - G);
  solidBody(footprint ?? localRing(W, D), top);
  return true;
}
