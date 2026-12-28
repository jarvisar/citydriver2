import test from 'node:test';
import assert from 'node:assert/strict';
import { CitySight } from '../src/city-sight.js';
import { CITY } from '../src/world/city.js';
import { navGraph } from '../src/world/nav-graph.js';

test('a spot down the street is in sight, one behind a block is not, and from high over the roofs both are', () => {
  const sight = new CitySight(), nav = navGraph(), hides = (a, b, up) => sight.hides(a.s, a.u, up, b.s, b.u);
  // (streets that run straight for 100 m)
  const straight = nav.edges.filter(edge => {
    const a = nav.pose(edge, 0, 1), b = nav.pose(edge, edge.length, 1);
    return edge.kind !== 'path' && edge.length > 110 && Math.hypot(a.s - b.s, a.u - b.u) > edge.length - .2;
  });
  assert.ok(straight.length > 20);
  for (const edge of straight) assert.ok(!hides(nav.pose(edge, 5, 1), nav.pose(edge, edge.length - 5, 1), 4), 'down the street');
  // (from the middle of one side of a block of buildings to the other, right through its lots)
  let behind = 0, through = 0, over = 0;
  for (const edge of straight) {
    const at = nav.pose(edge, edge.length / 2, 1), across = side => ({ s: at.s - Math.sin(at.heading) * side * 150, u: at.u + Math.cos(at.heading) * side * 150 });
    for (const side of [-1, 1]) {
      const spot = across(side);
      const inside = (s, u) => CITY.lots.some(lot => { let hit = false; for (let i = 0, j = lot.length - 1; i < lot.length; j = i++) if ((lot[i].y > s) !== (lot[j].y > s) && u < (lot[j].x - lot[i].x) * (s - lot[i].y) / (lot[j].y - lot[i].y) + lot[i].x) hit = !hit; return hit; });
      let built = 0;
      for (let k = 10; k < 140; k += 5) built += inside(at.s + (spot.s - at.s) * k / 150, at.u + (spot.u - at.u) * k / 150);
      if (built < 10) continue;
      through++; behind += hides(at, spot, 4); over += !hides(at, spot, 400);
    }
  }
  assert.ok(through > 10 && behind === through && over === through, `${behind} of ${through} hidden from the street, ${over} seen from the air`);
});
