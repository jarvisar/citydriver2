import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { navGraph } from '../src/world/nav-graph.js';
import { surfaceAt } from '../src/world/city-route.js';
import { cityPlaces, dropOffStretch } from '../src/city-exploration.js';
import { insideStop, nearestOnStop } from '../src/taxi-run.js';
import { planRoute, LanePath } from '../src/route-plan.js';
import { RouteGuide, GUIDE_COLOUR } from '../src/route-guide.js';

const nav = navGraph(), places = cityPlaces(), streets = nav.edges.filter(edge => edge.kind !== 'path' && edge.length > 60);
const stopAt = place => ({ s: place.entrance.s, u: place.entrance.u, heading: place.entrance.heading, stretch: dropOffStretch(place), name: place.name });
const cabOn = (edge, along = edge.length / 2, direction = 1, speed = 0) => { const p = nav.pose(edge, along, direction, edge.profile.lane); return { s: p.s, u: p.u, heading: p.heading, speed, spec: { length: 3.4 } }; };
// Cabs all over the city, each with a place to go
const drives = Array.from({ length: 160 }, (_, i) => ({ cab: cabOn(streets[(i * 37) % streets.length], undefined, i % 2 ? 1 : -1, i % 20), stop: stopAt(places[(i * 7) % places.length]) })).filter(({ cab, stop }) => !insideStop(stop, cab));
const whole = plan => { const path = new LanePath(plan); path.extend(Infinity); return path; };

test('the way runs down the streets from the cab to the edge of the ring, in one line', () => {
  let median = 0;
  for (const { cab, stop } of drives) {
    const path = whole(planRoute(cab, stop)), { points } = path;
    assert.ok(path.done && points.length > 1, stop.name);
    assert.ok(Math.hypot(points[0].s - cab.s, points[0].u - cab.u) < 2, `${stop.name}: starts away from the cab`);
    const near = nearestOnStop(stop, points.at(-1)).distance;
    assert.ok(near >= 8 && near < 9.5, `${stop.name}: ends ${near.toFixed(1)} m from the stop`);
    for (let i = 1; i < points.length; i++) {
      const surface = surfaceAt(points[i].s, points[i].u);
      if (surface === 'median') median++;
      else assert.equal(surface, 'road', `${stop.name}: off the road at ${points[i].s.toFixed(0)}, ${points[i].u.toFixed(0)}`);
      assert.ok(points[i].d - points[i - 1].d < 3.2, `${stop.name}: a gap in the line`);
    }
  }
  // (a U-turn round the end of a short median may clip it)
  assert.ok(median < 40, `${median} points on medians`);
});
test('it keeps out of the parks, and comes to a boulevard\'s stop on its own side', () => {
  for (const { cab, stop } of drives) {
    const plan = planRoute(cab, stop), last = plan.legs.at(-1);
    assert.ok(plan.legs.slice(1, -1).every(({ edge }) => edge.kind !== 'path'), `${stop.name}: through a park`);
    if (last.edge.profile.median) assert.equal(plan.opposite, false, `${stop.name}: across the median`);
    for (let i = 1; i < plan.legs.length; i++) {
      const a = plan.legs[i - 1], b = plan.legs[i];
      assert.equal(a.direction > 0 ? a.edge.b : a.edge.a, b.direction > 0 ? b.edge.a : b.edge.b, 'each street starts where the last ends');
    }
  }
});
test('a cab facing away is turned round, less readily each time that is ignored', () => {
  const edge = streets.find(each => !each.profile.median && each.length > 110);
  let round = 0;
  for (const place of places) {
    const stop = stopAt(place), plans = [1, -1].map(direction => planRoute(cabOn(edge, edge.length / 2, direction), stop));
    for (const plan of plans) {
      if (plan.turnAt === null) continue;
      round++;
      const { points } = whole(plan), facing = p => p.tx * points[0].tx + p.ty * points[0].ty;
      assert.ok(plan.turnAt - plan.at > 8, 'far enough ahead to see it');
      assert.ok(facing(points[4]) > .95 && points.slice(0, 60).some(p => facing(p) < -.95), 'goes on, round and back');
      assert.equal(plan.turnsBack, true);
    }
    // (never both ways round)
    assert.ok(plans.some(plan => plan.turnAt === null));
  }
  assert.ok(round > 0, 'some places are behind the cab');
  const turns = ignored => places.filter(place => [1, -1].some(direction => planRoute(cabOn(edge, edge.length / 2, direction), stopAt(place), { ignored }).turnAt !== null)).length;
  assert.ok(turns(8) < turns(0), `${turns(8)} against ${turns(0)}`);
});

// A shift with riders aboard, as RouteGuide reads one
const shift = stop => ({ status: 'driving', running: true, target: stop });
const far = drives.find(({ cab, stop }) => { const plan = planRoute(cab, stop); return plan.turnAt === null && whole(plan).length > 500; });
const follow = (guide, run, points, from, to, time, step = .3) => {
  for (let i = from; i < to; i++) guide.update(run, { s: points[i].s, u: points[i].u, heading: Math.atan2(points[i].tx, points[i].ty), speed: 15, spec: { length: 3.4 } }, 0, time += 1 / 15 * step / .3);
  return time;
};
test('the guide shows only with riders aboard, and its switch hides it but not the map\'s line', () => {
  const guide = new RouteGuide(new THREE.Scene()), { cab, stop } = far;
  guide.update({ status: 'pickup', running: true, target: null }, cab, 0, 0);
  assert.equal(guide.mesh.visible, false); assert.equal(guide.line(), null);
  let time = 0;
  for (let i = 0; i < 90; i++) guide.update(shift(stop), cab, 0, time += 1 / 60);
  assert.equal(guide.mesh.visible, true);
  assert.equal(`#${guide.material.color.getHexString()}`, GUIDE_COLOUR);
  assert.ok(guide.material.opacity < .5, 'the road shows through');
  const line = guide.line();
  assert.deepEqual(line.at(-1), { s: stop.s, u: stop.u }); assert.ok(Math.hypot(line[0].s - cab.s, line[0].u - cab.u) < 3);
  guide.enabled = false;
  for (let i = 0; i < 30; i++) guide.update(shift(stop), cab, 0, time += 1 / 60);
  assert.equal(guide.mesh.visible, false); assert.ok(guide.line().length > 2);
  guide.enabled = true;
  for (let i = 0; i < 30; i++) guide.update(shift(stop), cab, 0, time += 1 / 60);
  assert.equal(guide.mesh.visible, true);
  // Gone at once with the shift
  guide.update({ status: 'over', running: false, target: null }, cab, 0, time += 1 / 60);
  assert.equal(guide.mesh.visible, false); assert.equal(guide.line(), null);
  guide.dispose();
});
test('followed, the way is never worked out again; left, it is, from where the cab went', () => {
  const guide = new RouteGuide(new THREE.Scene()), { cab, stop } = far, run = shift(stop), { points } = whole(planRoute(cab, stop));
  let plans = 0;
  const plan = guide.plan.bind(guide); guide.plan = vehicle => { plans++; return plan(vehicle); };
  let time = follow(guide, run, points, 0, 260, 0);
  assert.equal(plans, 1); assert.ok(Math.abs(guide.along - points[259].d) < 3, 'kept up with');
  // Straight on past the next corner
  const corner = points.findIndex((p, i) => i > 262 && p.corner && Math.abs(p.corner) > 1.2);
  assert.ok(corner > 0, 'a corner ahead');
  time = follow(guide, run, points, 260, corner, time);
  assert.equal(plans, 1);
  // (a wide corner is beside the street it leaves for longer)
  const p = points[corner], heading = Math.atan2(p.tx, p.ty), curve = points.slice(corner).filter((each, i, rest) => rest.slice(0, i + 1).every(before => before.corner)).length, enough = 20 + curve;
  for (let d = 0; d < enough && plans < 2; d += .5) guide.update(run, { s: p.s + p.ty * d, u: p.u + p.tx * d, heading, speed: 15, spec: { length: 3.4 } }, 0, time += 1 / 30);
  assert.equal(plans, 2, `worked out again within ${enough} m`);
  guide.dispose();
});
test('its arrows lie flat on the road and keep one shape round every corner', () => {
  // (a drive with a street corner in its first 200 m)
  const { cab, stop } = drives.find(({ cab, stop }) => whole(planRoute(cab, stop)).points.some(p => p.d > 30 && p.d < 200 && Math.abs(p.corner) > 1.2));
  const guide = new RouteGuide(new THREE.Scene()), run = shift(stop);
  for (const overhead of [false, true]) {
    let time = guide.time ?? 0;
    for (let i = 0; i < 40; i++) guide.update(run, cab, 0, time += 1 / 60, overhead);
    const { spacing, half } = guide.shape, at = guide.positions.array, way = guide.way.array, corner = i => at.slice(i * 3, i * 3 + 3), away = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    let arrows = 0, turning = 0, last = null;
    for (let i = 0; way[i * 3 + 2] === 1; i += 4) {
      const [a, b, c, d] = [0, 1, 2, 3].map(k => corner(i + k));
      if (!away(a, d)) break;
      arrows++;
      for (const [length, sides] of [[half * 2, [[a, b], [c, d]]], [spacing, [[a, c], [b, d]]]]) for (const side of sides) assert.ok(Math.abs(away(...side) - length) < .01, 'a rectangle, whatever the corner');
      assert.ok(Math.max(a[1], b[1], c[1], d[1]) - Math.min(a[1], b[1], c[1], d[1]) < .01, 'flat');
      const heading = Math.atan2(c[0] - a[0], a[2] - c[2]);
      if (last !== null && Math.abs(Math.sin(heading - last)) > .1) turning++;
      last = heading;
    }
    assert.ok(arrows > 10 && turning > 0, `${arrows} arrows, ${turning} of them round a corner`);
  }
  guide.dispose();
});
test('its pattern goes into three\'s basic material', () => {
  const guide = new RouteGuide(new THREE.Scene()), { vertexShader, fragmentShader } = THREE.ShaderLib.basic, shader = { vertexShader, fragmentShader, uniforms: {} };
  guide.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /vWay = way/); assert.match(shader.fragmentShader, /float painted\(/); assert.match(shader.fragmentShader, /diffuseColor\.a \*= mix\(glow, chevron/);
  assert.equal(shader.uniforms.guideSpan, guide.uniforms.guideSpan);
  guide.dispose();
});
