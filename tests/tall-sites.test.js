import test from 'node:test';
import assert from 'node:assert/strict';
import { CITY, cityStyleDistrict } from '../src/world/city.js';
import { cityPlaces } from '../src/city-exploration.js';
import { TALL_PLACES } from '../src/world/city-places.js';
import { venueFits, landmarkSite } from '../src/world/landmark-site.js';
import { buildLandmark } from '../src/world/city-landmarks.js';
import { Surface } from '../src/world/surface.js';
import { PAVEMENT_LEVEL as G } from '../src/world/city-route.js';
import { rectangle } from '../src/world/city-shapes.js';
import { roofSpots } from './roof-spots.js';

const places = cityPlaces(), tall = places.filter(place => TALL_PLACES[place.type]), others = places.filter(place => !TALL_PLACES[place.type]);
const apart = (a, b) => Math.hypot(a.u - b.u, a.s - b.s);

test('every kind of tall landmark has a site that fits it, on its own lot or block', () => {
  for (const [type, { whole = false }] of Object.entries(TALL_PLACES)) {
    const found = tall.filter(place => place.type === type);
    assert.ok(found.length === 1 || found.length === 2, `${found.length} ${type}`);
    for (const place of found) {
      assert.equal(place.block !== undefined, whole, `${place.name} is on the wrong kind of site`);
      const polygon = whole ? CITY.blocks[place.block].inner : CITY.lots[place.lot];
      assert.ok(venueFits(landmarkSite({ polygon, edges: whole ? undefined : CITY.lotEdges[place.lot] }), type), `${place.name} does not fit`);
    }
  }
});

test('the tall landmarks keep a stretch of the skyline to themselves, and off the other venues', () => {
  tall.forEach((a, i) => tall.slice(i + 1).forEach(b => assert.ok(apart(a, b) >= 200, `${a.name} and ${b.name} are ${apart(a, b).toFixed(0)} m apart`)));
  const blocks = new Set(others.filter(place => place.footprint).map(place => place.block ?? CITY.lotBlocks[place.lot]));
  for (const place of tall) assert.ok(!blocks.has(place.block ?? CITY.lotBlocks[place.lot]), `${place.name} shares a block with another venue`);
});

test('most tall landmarks stand in a district they are at home in, spread over the city', () => {
  const home = tall.filter(place => TALL_PLACES[place.type].home.includes(cityStyleDistrict(place.s, place.u)));
  assert.ok(home.length >= tall.length - 2, `${tall.length - home.length} away from home`);
  assert.ok(new Set(tall.map(place => cityStyleDistrict(place.s, place.u))).size >= 4, 'all in a few districts');
});

// A stand-in for a cell, at the origin, that keeps a building's faces and its solids
function cell() {
  const solids = [], keep = solid => { solids.push(solid); return solid; };
  return {
    solids, distant: false, east: 0, start: 0, bodies: new Surface(), materials: { solid: {}, glass: {}, props: {}, lit: {}, clock: {} }, features: { buildings: [], shopLights: [] }, grassAreas: null,
    polygonSolid: (points, top) => keep({ top, corners: points.map(([x, y]) => ({ x, z: -y })) }), solid: (x, s, w, d) => keep({ w, d }), rigid: (x, s, build) => build(),
    box: () => ({}), item: () => ({}), prop: () => ({}), parkedCar: () => ({}), polygon() {}, tree() {}, post() {}, signFace() {}, standingSign() {}, fountain() {}, knockable() {},
  };
}
test('someone on foot stands on the roofs of a tall landmark where they are drawn, whichever it is', () => {
  for (const type of Object.keys(TALL_PLACES)) for (const variant of [0, 1, 2]) {
    const place = tall.find(place => place.type === type), { centre, width, depth, tx, ty } = place.footprint, c = cell();
    buildLandmark(c, { polygon: place.polygon, seed: 123 }, { ...place, variant });
    const { seen, off, worst } = roofSpots(c.bodies, c.solids, rectangle(centre.x, centre.y, width, depth, tx, ty), G + 2.5);
    // (a turret's cap or a cornice is let off, and the shrubs of the garden on a gasholder)
    assert.ok(seen > 10 && off < (type === 'gasholder' && variant === 1 ? 40 : 24), `${type} ${variant}: ${off.toFixed(0)} of ${seen.toFixed(0)} m2 of its roofs are stood on elsewhere, as by ${worst}`);
  }
});
