import { navGraph } from './world/nav-graph.js';
import { turnPath, isLink, HAIRPIN } from './world/lane-paths.js';
import { ROAD_LEVEL, cityHeight, surfaceAt } from './world/city-route.js';
import { insideStop } from './taxi-run.js';

// The way to a drop-off as a driver would take it, for the guide on the road
// and the street map. The shortest route (NavGraph.route, which fares are
// priced by) takes no notice of which way the cab faces, cuts through the
// parks' walks and may arrive across a median from the stop. Here a turn, a
// U-turn and the wrong side of the street each cost what they take, in meters.
const TURN = 14, BEND = 5, SHARP = 40, U_TURN = 55;
const ACROSS = 10;  // Stopping on the far side of a street with no median
const WALK = 5;     // A park's walks, by the meter
// A U-turn part way down a street comes this far ahead (m, and s at the cab's
// speed), swinging out toward the curb first over FLARE meters
const TURN_AHEAD = 13, TURN_TIME = .9, FLARE = 9;
const STEP = 1;     // Between the points of a lane path
const CROSS_OVER = 30;  // Over which the path crosses to a stop on the other side

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const facing = (pose, heading) => Math.cos(pose.heading - heading);
// How far the way turns to the right from one pose to another
const turned = (a, b) => Math.atan2(a.ty * b.tx - a.tx * b.ty, a.tx * b.tx + a.ty * b.ty);

// The ways on from the end of each street, with what each turn costs
const waysOn = new WeakMap();
function ways(nav, edge, direction) {
  if (!waysOn.has(nav)) waysOn.set(nav, new Map());
  const cache = waysOn.get(nav), key = edge.id * 2 + (direction > 0 ? 0 : 1);
  let list = cache.get(key);
  if (!list) {
    list = nav.choices(edge, direction).filter(next => next.edge !== edge).map(next => {
      const angle = Math.abs(next.turn);
      return { edge: next.edge, direction: next.direction, cost: angle < .35 ? 0 : angle < 1 ? BEND : angle < HAIRPIN ? TURN : SHARP };
    });
    list.push({ edge, direction: -direction, cost: U_TURN });
    cache.set(key, list);
  }
  return list;
}

// The street the cab is on: near, and running the way it faces, so crossing a
// junction it keeps to its own street rather than the one it is passing over
export function streetUnder(nav, vehicle) {
  let best = null;
  nav.index.each(vehicle.u, vehicle.s, 45, (segment, distance, t) => {
    const edge = segment.road.edge, along = edge.cumulative[segment.index] + t * segment.length;
    const pose = nav.pose(edge, along, 1), way = facing(pose, vehicle.heading ?? 0);
    const score = distance * .4 + Math.max(0, distance - edge.profile.halfWidth) * 2 + 12 * (1 - Math.abs(way)) + (edge.kind === 'path' ? 25 : 0);
    if (!best || score < best.score) best = { score, edge, along, way };
  });
  if (best) return best;
  const hit = nav.nearest(vehicle.s, vehicle.u, 200);
  return hit && { edge: hit.edge, along: hit.along, way: facing(nav.pose(hit.edge, hit.along, 1), vehicle.heading ?? 0) };
}

// Streets to a stop, each with the way it is driven, and where on the first
// the drive begins and on the last it ends: { legs: [{ edge, direction }], at,
// end, ... }. `turnAt` is how far along the first street (as the cab faces) a
// U-turn is made, or null; `turnsBack` says it turns back there or at the next
// junction. `ignored` U-turns already driven past make another cost more.
export function planRoute(vehicle, stop, { nav = navGraph(), ignored = 0 } = {}) {
  const from = streetUnder(nav, vehicle), to = nav.nearest(stop.s, stop.u, 120);
  if (!from || !to) return null;
  const goal = to.edge, onward = facing(nav.pose(goal, to.along, 1), stop.heading ?? 0) >= 0 ? 1 : -1;
  const arrive = (direction, at) => {
    const end = direction > 0 ? to.along : goal.length - to.along;
    if (end < at) return Infinity;
    return (end - at) * weight(goal) + (direction === onward ? 0 : goal.profile.median ? Infinity : ACROSS);
  };
  const weight = edge => edge.kind === 'path' ? WALK : 1;
  // Straight-line distance left never overstates the drive, so the first
  // finish the queue cannot better is the best
  const left = (edge, direction) => { const node = nav.nodes[direction > 0 ? edge.a : edge.b]; return Math.hypot(node.x - stop.u, node.y - stop.s); };
  const costs = new Map(), queue = [];
  let best = null;
  const push = (state, cost) => {
    const key = state.edge.id * 2 + (state.direction > 0 ? 0 : 1);
    if (cost >= (costs.get(key) ?? Infinity)) return;
    costs.set(key, cost); state.cost = cost; state.key = key; state.least = cost + left(state.edge, state.direction);
    let i = queue.push(state) - 1;
    while (i > 0) { const up = (i - 1) >> 1; if (queue[up].least <= state.least) break; queue[i] = queue[up]; i = up; }
    queue[i] = state;
  };
  const pop = () => {
    const top = queue[0], last = queue.pop();
    if (queue.length) {
      let i = 0;
      for (;;) {
        let next = i * 2 + 1;
        if (next >= queue.length) break;
        if (next + 1 < queue.length && queue[next + 1].least < queue[next].least) next++;
        if (queue[next].least >= last.least) break;
        queue[i] = queue[next]; i = next;
      }
      queue[i] = last;
    }
    return top;
  };
  const leave = (state, at) => {
    const { edge, direction, cost } = state;
    if (edge === goal) { const total = cost + arrive(direction, at); if (total < (best?.total ?? Infinity)) best = { total, state }; }
    const gone = cost + (edge.length - at) * weight(edge);
    for (const way of ways(nav, edge, direction)) push({ edge: way.edge, direction: way.direction, back: state }, gone + way.cost * (way.edge === edge && !state.back ? 1 + ignored : 1));
  };
  // The cab carries on the way it faces, or turns round where there is room
  // and no median (square across a street, either way will do)
  const direction = from.way >= 0 ? 1 : -1, edge = from.edge, at = direction > 0 ? from.along : edge.length - from.along;
  leave({ edge, direction, cost: 0, back: null, at, turnAt: null }, at);
  const across = Math.abs(from.way) < .35, turnAt = at + (across ? 0 : TURN_AHEAD + Math.abs(vehicle.speed ?? 0) * TURN_TIME);
  if (across) leave({ edge, direction: -direction, cost: 6, back: null, at: edge.length - at, turnAt: null }, edge.length - at);
  else if (!edge.profile.median && turnAt + edge.profile.lane * 2 + 6 < edge.length) {
    const back = edge.length - turnAt;
    leave({ edge, direction: -direction, cost: turnAt - at + U_TURN * (1 + ignored), back: null, at, turnAt }, back);
  }
  while (queue.length) {
    const state = pop();
    if (state.cost > costs.get(state.key)) continue;
    if (best && state.least >= best.total) break;
    leave(state, 0);
  }
  if (!best) return null;
  const legs = [];
  let first = best.state;
  for (let state = best.state; state; state = state.back) { legs.push({ edge: state.edge, direction: state.direction }); first = state; }
  legs.reverse();
  return { legs, at: first.at, turnAt: first.turnAt, turnsBack: first.turnAt !== null || legs[1]?.edge === legs[0].edge, end: legs.at(-1).direction > 0 ? to.along : goal.length - to.along, opposite: legs.at(-1).direction !== onward, stop, nav };
}

// Points along the curve from one pose to another, `reach` how far each way it
// holds its first heading and its last
function sweep(a, b, reach) {
  const x1 = a.u + a.tx * reach, y1 = a.s + a.ty * reach, x2 = b.u - b.tx * reach, y2 = b.s - b.ty * reach, out = [];
  const count = Math.ceil((Math.hypot(x1 - a.u, y1 - a.s) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(b.u - x2, b.s - y2)) / STEP);
  for (let i = 0; i <= count; i++) {
    const t = i / count, q = 1 - t, k0 = q * q * q, k1 = 3 * q * q * t, k2 = 3 * q * t * t, k3 = t * t * t;
    const dx = q * q * (x1 - a.u) + 2 * q * t * (x2 - x1) + t * t * (b.u - x2), dy = q * q * (y1 - a.s) + 2 * q * t * (y2 - y1) + t * t * (b.s - y2), norm = Math.hypot(dx, dy) || 1;
    out.push({ u: k0 * a.u + k1 * x1 + k2 * x2 + k3 * b.u, s: k0 * a.s + k1 * y1 + k2 * y2 + k3 * b.s, tx: dx / norm, ty: dy / norm });
  }
  return out;
}

// The plan as a line down the lanes, round the same curves through the
// junctions as the traffic takes. Points
// { u, s, tx, ty, d, y, room, leg, on, corner }:
// the place, the way on, meters from the start, the height of the ground, how
// far off a cab may be and still be following, which leg it is on, how far along
// that street (Infinity on the curve past the end of it), and how far the
// corner it is on turns in all (rad, to the right; 0 along a street).
// Built a little at a time (extend), since only the next few hundred meters
// are ever drawn.
export class LanePath {
  constructor(plan) {
    this.plan = plan; this.points = []; this.done = false;
    this.steps = this.build();
  }
  get length() { return this.points.at(-1)?.d ?? 0; }
  // Builds until the path is `length` meters long or reaches the stop
  extend(length) {
    let grown = false;
    while (!this.done && this.length < length) { if (this.steps.next().done) this.done = true; grown = true; }
    return grown;
  }
  // False once the point is inside the stop's own ring, where the path ends
  add(pose, leg, room, on = Infinity, corner = 0) {
    const { points, plan: { stop, legs } } = this, last = points.at(-1), gap = last ? Math.hypot(pose.u - last.u, pose.s - last.s) : 0;
    if (last && gap < .05) return true;
    if (leg >= legs.length - 3 && Math.hypot(pose.u - stop.u, pose.s - stop.s) < 70 && insideStop(stop, pose)) return false;
    // (as high as what it crosses: a U-turn or a crossing to the stop may clip a curb)
    const side = .9, level = Math.max(cityHeight(pose.s, pose.u), cityHeight(pose.s - pose.tx * side, pose.u + pose.ty * side), cityHeight(pose.s + pose.tx * side, pose.u - pose.ty * side), ROAD_LEVEL);
    points.push({ u: pose.u, s: pose.s, tx: pose.tx, ty: pose.ty, d: last ? last.d + gap : 0, y: level, room, leg, on, corner });
    return true;
  }
  *street(leg, from, to) {
    const { nav, legs } = this.plan, { edge, direction } = legs[leg], { halfWidth, lane: kept } = edge.profile, count = Math.max(1, Math.ceil((to - from) / STEP));
    if (to <= from) return true;
    for (let i = 0; i <= count; i++) {
      const on = from + (to - from) * i / count;
      if (!this.add(nav.pose(edge, on, direction, kept), leg, halfWidth + kept + 4, on)) return false;
      if (i % 24 === 23) yield;
    }
    return true;
  }
  *curve(turn, leg, from = 0) {
    const { edge } = this.plan.legs[leg], room = edge.profile.halfWidth + edge.profile.lane + 6, count = Math.max(4, Math.ceil((turn.length - from) / STEP));
    const corner = turned(turn.pose(0), turn.pose(turn.length));
    for (let i = 0; i <= count; i++) if (!this.add(turn.pose(from + (turn.length - from) * i / count), leg, room, Infinity, corner)) return false;
    yield;
    return true;
  }
  *build() {
    const { nav, legs, at, turnAt, end, opposite, stop } = this.plan;
    let along = at;
    if (turnAt !== null) {
      // Round in the street, from this lane into the one coming back
      const { edge, direction } = legs[0], { lane, halfWidth, parking = halfWidth } = edge.profile, wide = lane + clamp(parking - lane - 1.3, 0, 1.5), room = halfWidth + lane + 5;
      const swing = away => { const t = clamp(1 - away / FLARE, 0, 1); return lane + (wide - lane) * t * t * (3 - 2 * t); };
      for (let d = at; d < turnAt; d += STEP) this.add(nav.pose(edge, d, -direction, swing(turnAt - d)), 0, room);
      for (const pose of sweep(nav.pose(edge, turnAt, -direction, wide), nav.pose(edge, edge.length - turnAt, direction, wide), wide * 4 / 3)) this.add(pose, 0, room, Infinity, -Math.PI);
      along = edge.length - turnAt;
      // (no further than the next corner's own curve lets it)
      for (const from = along; along - from < FLARE && along < edge.length * .55; along += STEP) if (!this.add(nav.pose(edge, along, direction, swing(along - from)), 0, room, along)) return;
      yield;
    }
    for (let i = 0; i < legs.length; i++) {
      const { edge, direction } = legs[i], lane = edge.profile.lane;
      if (i === legs.length - 1) {
        // To the stop. One on the other side of the street is crossed to on
        // the way, or with no room for that, drawn up beside.
        if (!opposite) { yield* this.street(i, along, end); return; }
        let ring = along;
        while (ring < end && !insideStop(stop, nav.pose(edge, ring, direction, -lane))) ring += 1;
        const start = Math.max(along, ring - CROSS_OVER), over = clamp(start + CROSS_OVER, ring, end), run = over - start;
        if (run < lane * 3) { yield* this.street(i, along, end); return; }
        if (!(yield* this.street(i, along, start))) return;
        for (let d = start; d < over + STEP; d += STEP) {
          const t = clamp((d - start) / run, 0, 1), pose = nav.pose(edge, d, direction, lane * (1 - 2 * t * t * (3 - 2 * t)));
          // (pointing the way it crosses, not the way the street runs)
          const aside = lane * 12 * t * (1 - t) / run, norm = Math.hypot(1, aside), { tx, ty } = pose;
          pose.tx = (tx - ty * aside) / norm; pose.ty = (ty + tx * aside) / norm;
          if (!this.add(pose, i, edge.profile.halfWidth + lane + 4, d)) return;
        }
        return;
      }
      // Across a short link between two junctions in one sweep, as traffic
      // goes, unless that would run over a curb. (Curves are kept by the
      // streets they join, so never for two that also meet directly.)
      let next = legs[i + 1], skip = 0, turn = null;
      const beyond = legs[i + 2];
      if (beyond && next.edge !== edge && beyond.edge !== next.edge && beyond.edge !== edge && isLink(nav, next.edge) && !nav.endNode(edge, direction).edges.includes(beyond.edge)) {
        const through = turnPath(nav, edge, direction, { ...beyond, via: next.edge });
        if (!through.overKerb) { turn = through; next = beyond; skip = 1; }
      }
      turn ??= turnPath(nav, edge, direction, next);
      yield;
      // A stop on the far side just past the corner is turned straight to
      const beside = next.edge.profile.lane;
      if (opposite && i + skip + 2 === legs.length && end - turn.end < beside * 3 && end > 2) {
        const from = nav.pose(edge, turn.start, direction, lane), to = nav.pose(next.edge, end, next.direction, -beside), straight = Math.hypot(to.u - from.u, to.s - from.s), points = sweep(from, to, straight * .4);
        if (points.every(p => surfaceAt(p.s, p.u) === 'road')) {
          if (yield* this.street(i, along, turn.start)) for (const pose of points) if (!this.add(pose, i, next.edge.profile.halfWidth + beside + 6, Infinity, turned(from, to))) return;
          return;
        }
      }
      if (!(yield* this.street(i, along, turn.start))) return;
      if (!(yield* this.curve(turn, i, clamp(along - turn.start, 0, turn.length * .9)))) return;
      along = turn.end; i += skip;
    }
  }
  // The rest of the way from a point on the path, for a map: down the lanes as
  // far as they are built, then along the streets
  line(from = 0) {
    const { points, plan: { nav, legs, end, stop } } = this, out = [];
    for (let i = from; i < points.length; i += 3) out.push({ s: points[i].s, u: points[i].u });
    const last = points.at(-1);
    if (last && !this.done) for (let i = last.leg; i < legs.length; i++) {
      const { edge, direction } = legs[i], start = i === last.leg ? last.on : 0, finish = i === legs.length - 1 ? end : edge.length, count = edge.points.length;
      for (let k = 0; k < count; k++) {
        const at = direction > 0 ? k : count - 1 - k, on = direction > 0 ? edge.cumulative[at] : edge.length - edge.cumulative[at];
        if (on > start && on < finish) out.push({ s: edge.points[at].y, u: edge.points[at].x });
      }
    }
    out.push({ s: stop.s, u: stop.u });
    return out;
  }
}
