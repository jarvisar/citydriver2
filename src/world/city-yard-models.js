import { PAVEMENT_LEVEL } from './city-route.js';
import { alongYaw, itemFrame } from './city-layout-render.js';
import { buildHedge } from './city-detail-assets.js';
import { bar, circle, gabled, loft, rectangle, spire, turned } from './city-shapes.js';
import { footprintSolids } from './colliders.js';
import { randomAt } from './route.js';
import { offsetPolygon, signedArea } from '../mapgen/polygon-util.js';

// What stands in the yards (see city-yard-plans.js), as faces in a cell's
// body mesh, so none of it is a draw. Each piece has its whole shape at every
// distance; doors, rows of crops, goals and the like are for close to.
const G = PAVEMENT_LEVEL, WATER = '#4f8f99';
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const spot = (p, u, v) => ({ x: p.x + p.ux * u - p.uy * v, y: p.y + p.uy * u + p.ux * v });
const ccw = ring => signedArea(ring) < 0 ? ring.slice().reverse() : ring;

// Low walls round a ring from afar (a hedge's or a fence's two long ones).
// They stand in bands, each too low for the far city to keep (THIN in
// city-far.js): out there they are a pixel or two, and a garden's line shows
// by the colors either side of it, a shed by its roof.
function screen(c, ring, h, colour, sides = [0, 2]) {
  const n = Math.ceil(h / .69);
  for (const j of sides) for (let k = 0; k < n; k++) c.bodies.wall([ring[(j + 1) % 4], ring[j]], G + h * (k + 1) / n, G + h * k / n, colour);
}
// A solid box `length` along the yaw and `width` across, low enough to see over
const barrier = (c, x, y, length, width, yaw) => { if (!c.distant) c.rigid(x, y, () => c.solid(x, y, length, width), itemFrame(c.start + y, c.east + x, yaw)); };
// A gabled roof over a ring, its ridge along the ring's first side, eaves
// `over` past the walls, and what stands under it to collide with
function roofed(c, x, y, w, d, ux, uy, eaves, rise, over, colour, wall) {
  const walls = rectangle(x, y, w, d, ux, uy), roof = rectangle(x, y, w + over * 2, d + over * 2, ux, uy);
  gabled(c.bodies, roof, eaves, rise, colour, wall);
  if (c.distant) return;
  // (closed under the eaves, which are at eye level)
  c.bodies.polygon(roof, eaves, wall, null, false);
  const at = p => ({ x: c.east + p.x, z: -(c.start + p.y) }), end = s => at({ x: x + ux * s * w / 2, y: y + uy * s * w / 2 });
  const pitch = { from: end(-1), to: end(1), run: d / 2 + over, eaves, gable: true };
  for (const solid of footprintSolids(c, walls, eaves)) { solid.ridge = eaves + rise; solid.pitch = pitch; }
}
// A row of low mounds across a ring, each `apart` from the next
function* rows(outline, f, apart) {
  const vs = outline.map(p => (p.y - f.y) * f.ux - (p.x - f.x) * f.uy), lo = Math.min(...vs), hi = Math.max(...vs), count = Math.max(1, Math.floor((hi - lo - .5) / apart));
  for (let k = 0; k < count; k++) {
    const v = (lo + hi) / 2 + (k - (count - 1) / 2) * apart, us = [];
    outline.forEach((p, i) => {
      const q = outline[(i + 1) % outline.length], a = vs[i] - v, b = vs[(i + 1) % outline.length] - v;
      if (a > 0 === b > 0) return;
      const x = lerp(p, q, a / (a - b)); us.push((x.x - f.x) * f.ux + (x.y - f.y) * f.uy);
    });
    if (us.length >= 2) { const u0 = Math.min(...us) + .35, u1 = Math.max(...us) - .35; if (u1 - u0 > .8) yield [u0, u1, v]; }
  }
}

const BUILD = {
  hedge(c, p) {
    const length = Math.hypot(p.to.x - p.from.x, p.to.y - p.from.y), yaw = alongYaw(p.to.x - p.from.x, p.to.y - p.from.y), ux = Math.cos(yaw), uy = Math.sin(yaw);
    if (c.distant) { const ring = rectangle(p.x, p.y, length, p.w, ux, uy); screen(c, ring, p.h, p.colour); c.bodies.polygon(ring, G + p.h, p.colour); }
    else buildHedge(c.bodies, p.x, G, p.y, length, p.h, p.w, p.colour, yaw);
    barrier(c, p.x, p.y, length, p.w, yaw);
  },
  wall(c, p) {
    const length = Math.hypot(p.to.x - p.from.x, p.to.y - p.from.y), yaw = alongYaw(p.to.x - p.from.x, p.to.y - p.from.y), ux = Math.cos(yaw), uy = Math.sin(yaw);
    const ring = rectangle(p.x, p.y, length, p.w, ux, uy), cap = rectangle(p.x, p.y, length + .1, p.w + .14, ux, uy);
    if (c.distant) { screen(c, ring, p.h, p.colour); c.bodies.polygon(ring, G + p.h, '#cdbfa5'); return; }
    c.bodies.prism(ring, G, G + p.h, p.colour);
    c.bodies.prism(cap, G + p.h, G + p.h + .12, '#cdbfa5'); c.bodies.polygon(cap, G + p.h, '#cdbfa5', null, false);
    c.bodies.polygon(cap, G + p.h + .12, '#cdbfa5');
    barrier(c, p.x, p.y, length, p.w, yaw);
  },
  // Boards between posts, two faces from afar
  fence(c, p) {
    const length = Math.hypot(p.to.x - p.from.x, p.to.y - p.from.y), yaw = alongYaw(p.to.x - p.from.x, p.to.y - p.from.y), ux = Math.cos(yaw), uy = Math.sin(yaw), ring = rectangle(p.x, p.y, length, .08, ux, uy);
    if (c.distant) { screen(c, ring, p.h, p.colour); return; }
    c.bodies.prism(ring, G, G + p.h, p.colour); c.bodies.polygon(ring, G + p.h, p.colour);
    const count = Math.max(1, Math.round(length / 2.2));
    for (let k = 0; k <= count; k++) { const q = lerp(p.from, p.to, k / count); c.box(q.x, G + (p.h + .12) / 2, q.y, .16, p.h + .12, .16, '#75644e', 'solid', yaw); }
    barrier(c, p.x, p.y, length, .16, yaw);
  },
  shed(c, p) {
    const { x, y, ux, uy, w, d, h } = p;
    if (c.distant) screen(c, rectangle(x, y, w, d, ux, uy), h, p.wall, [0, 1, 2, 3]);
    else c.bodies.prism(rectangle(x, y, w, d, ux, uy), G, G + h, p.wall);
    roofed(c, x, y, w, d, ux, uy, G + h, d * .34, .22, p.roof, p.wall);
    if (c.distant) return;
    // A door and a window in the side toward the houses
    const yaw = alongYaw(ux, uy), door = spot(p, -w * .2, -d / 2), pane = spot(p, w * .24, -d / 2);
    c.box(door.x, G + .92, door.y, .85, 1.84, .1, '#5a4a3a', 'solid', yaw);
    c.box(pane.x, G + 1.35, pane.y, .7, .6, .1, '#8fb0b2', 'solid', yaw);
  },
  workshop(c, p) {
    const { x, y, ux, uy, w, d, h, rise } = p, top = G + h, corners = rectangle(x, y, w, d, ux, uy), yaw = alongYaw(ux, uy);
    // (front and back, and the sides where nothing stands against them)
    for (const [i, shown] of [[0, true], [1, p.ends[1]], [2, true], [3, p.ends[0]]]) if (shown) {
      c.bodies.wall([corners[(i + 1) % 4], corners[i]], top, G, p.wall);
    }
    // (its ridge runs back from the front, so a row of them is a row of gables)
    roofed(c, x, y, d, w, -uy, ux, top, rise, 0, p.roof, p.wall);
    if (c.distant) return;
    const front = (u, height, wide, tall, colour, out = .06) => { const q = spot(p, u, -d / 2); c.box(q.x, G + height, q.y, wide, tall, out * 2, colour, 'solid', yaw); };
    front(-.7, 1.25, 2.7, 2.5, '#d8cbb0', .04); front(-.7, 1.2, 2.4, 2.4, p.door); front(-.7, 1.17, .07, 2.3, '#3f4644', .08);
    front(1.6, 1.55, 1.1, 1.1, '#d8cbb0', .04); front(1.6, 1.55, .85, .85, '#5f7f86');
    front(0, h + rise * .32, .8, .7, '#5f7f86', .05);
    // A roof light in one slope
    const at = (s, t) => { const q = spot(p, s * w / 2, t); return [q.x, top + rise * (1 - Math.abs(s)) + .05, -q.y]; };
    const a = at(.3, -.9), b = at(.7, -.9), e = at(.7, .9), g = at(.3, .9);
    c.bodies.face(...a, ...b, ...e, '#8fb3b8'); c.bodies.face(...a, ...e, ...g, '#8fb3b8');
  },
  glasshouse(c, p) {
    const { x, y, ux, uy, w, d } = p, top = G + 1.7, glass = '#a8cbc8', frame = '#eef0e6';
    c.bodies.prism(rectangle(x, y, w, d, ux, uy), G, top, glass);
    roofed(c, x, y, w, d, ux, uy, top, 1.05, .04, glass, glass);
    if (c.distant) return;
    c.bodies.prism(rectangle(x, y, w + .12, d + .12, ux, uy), G, G + .45, '#b9ad98');
    c.bodies.polygon(rectangle(x, y, w + .12, d + .12, ux, uy), G + .45, '#b9ad98');
    const n = Math.round(w / 1.2);
    for (let k = 0; k <= n; k++) {
      const u = -w / 2 + w * k / n, a = spot(p, u, -d / 2 - .04), m = spot(p, u, 0), b = spot(p, u, d / 2 + .04);
      for (const q of [a, b]) { bar(c.bodies, [q.x, q.y, G + .45], [q.x, q.y, top], .07, frame); bar(c.bodies, [q.x, q.y, top], [m.x, m.y, top + 1.07], .07, frame); }
    }
    const a = spot(p, -w / 2, 0), b = spot(p, w / 2, 0);
    bar(c.bodies, [a.x, a.y, top + 1.07], [b.x, b.y, top + 1.07], .1, frame);
  },
  crops(c, p) {
    if (c.distant) return;
    // (dug earth lies in low ridges, the darker with seedlings on them)
    const earth = { '#8a6f52': '#7a6047', '#8d7648': '#7d9450' }[p.colour], tall = earth ? .16 : .42, leaf = earth ?? p.colour;
    for (const [u0, u1, v] of rows(p.outline, p, 1.05)) {
      const a = spot(p, u0, v - .32), b = spot(p, u1, v - .32), d = spot(p, u0, v + .32), e = spot(p, u1, v + .32), f = spot(p, u0 + .2, v), g = spot(p, u1 - .2, v), y0 = G + .03, y1 = G + tall;
      c.bodies.slope(a, y0, b, y0, g, y1, leaf); c.bodies.slope(a, y0, g, y1, f, y1, leaf);
      c.bodies.slope(d, y0, e, y0, g, y1, leaf); c.bodies.slope(d, y0, g, y1, f, y1, leaf);
      c.bodies.slope(a, y0, d, y0, f, y1, leaf); c.bodies.slope(b, y0, e, y0, g, y1, leaf);
    }
  },
  washing(c, p) {
    const length = Math.hypot(p.to.x - p.from.x, p.to.y - p.from.y), ux = (p.to.x - p.from.x) / length, uy = (p.to.y - p.from.y) / length, line = G + 2.05;
    if (!c.distant) {
      for (const q of [p.from, p.to]) { bar(c.bodies, [q.x, q.y, G], [q.x, q.y, line + .12], .11, '#6b5b48'); const a = { x: q.x - uy * .5, y: q.y + ux * .5 }, b = { x: q.x + uy * .5, y: q.y - ux * .5 }; bar(c.bodies, [a.x, a.y, line], [b.x, b.y, line], .08, '#6b5b48'); c.post(q.x, q.y, .1); }
      bar(c.bodies, [p.from.x, p.from.y, line], [p.to.x, p.to.y, line], .03, '#d9d4c6');
    }
    // (sheets and shirts big enough to be told from the air)
    const cloths = ['#f4f1e7', '#ece8da', '#c3d6e2', '#d98c73', '#e8c877', '#8fb3a4'];
    for (let u = .9, k = 0; u < length - 1.4; k++) {
      const wide = 1 + randomAt(p.seed + k, 71) * .9, tall = 1 + randomAt(p.seed + k, 72) * .4, out = (randomAt(p.seed + k, 73) - .35) * .6, colour = cloths[Math.floor(randomAt(p.seed + k, 74) ** 1.6 * cloths.length)];
      if (u + wide > length - .5) break;
      const a = { x: p.from.x + ux * u, y: p.from.y + uy * u }, b = { x: a.x + ux * wide, y: a.y + uy * wide }, d = { x: b.x - uy * out, y: b.y + ux * out }, e = { x: a.x - uy * out, y: a.y + ux * out };
      for (const back of [false, true]) {
        const quad = [[a, line], [b, line], [d, line - tall], [e, line - tall]].map(([q, h]) => [q.x, h, -q.y]), [q0, q1, q2, q3] = back ? quad.reverse() : quad;
        c.bodies.face(...q0, ...q1, ...q2, colour); c.bodies.face(...q0, ...q2, ...q3, colour);
      }
      u += wide + .12 + randomAt(p.seed + k, 75) * .3;
    }
  },
  // A planted bed raised inside a stone curb (from afar the ground's own color is all of it)
  kerb(c, p) {
    if (c.distant) return;
    const outline = ccw(p.outline), inner = offsetPolygon(outline, -.32);
    if (inner.length < 3) return;
    c.bodies.prism(outline, G, G + .4, p.colour);
    c.bodies.polygon(outline, G + .4, p.colour, null, true, [inner]);
    c.bodies.polygon(inner, G + .36, p.soil);
    footprintSolids(c, outline, G + .4);
  },
  shore(c, p) {
    if (c.distant) return;
    const outline = ccw(p.outline), outer = offsetPolygon(outline, .45);
    if (outer.length < 3) return;
    c.bodies.prism(outer, G, G + .3, p.colour);
    c.bodies.polygon(outer, G + .3, p.colour, null, true, [outline]);
    c.bodies.wall(outline, G + .3, G, p.colour, true);
    // (nobody drives or walks over the water)
    c.polygonSolid(outer.map(q => [q.x, q.y]));
  },
  basin(c, p) {
    const { x, y, r } = p, stone = '#d7ccb3', turn = Math.PI / 12, rim = circle(x, y, r + .35, 12, turn), inner = circle(x, y, r, 12, turn);
    if (c.distant) { const far = circle(x, y, r + .3, 8); c.bodies.prism(far, G, G + .6, stone); c.bodies.polygon(far, G + .6, WATER); spire(c.bodies, circle(x, y, .75, 4), G + .6, p, G + 2.6, stone); return; }
    c.bodies.prism(rim, G, G + .6, stone);
    c.bodies.polygon(rim, G + .6, stone, null, true, [inner]); c.bodies.wall(ccw(inner), G + .6, G + .4, stone, true);
    c.bodies.polygon(inner, G + .42, WATER);
    turned(c.bodies, x, y, [[.55, G + .4], [.32, G + 1], [.32, G + 1.5], [1.1, G + 1.85], [1.1, G + 2], [.3, G + 2.02], [.2, G + 2.6]], 8, stone);
    c.post(x, y, r + .35);
    c.fountain(x, y, { spout: G + 2.6, plume: 1.1, bowls: [[1.05, G + 2]], pool: [r - .05, G + .42], ring: 6 });
  },
  roundbed(c, p) {
    const { x, y, r } = p, flower = p.flower ?? '#c98a6b';
    if (c.distant) { spire(c.bodies, circle(x, y, r + .3, 8), G, p, G + 1.2, flower); spire(c.bodies, circle(x, y, r * .5, 5), G, p, G + 3.2, '#557a48'); return; }
    turned(c.bodies, x, y, [[r + .3, G, '#d3c8b0'], [r + .3, G + .5, '#d3c8b0'], [r, G + .5, flower], [r * .55, G + .95, '#64864d'], [r * .3, G + 1.1, '#557a48'], [0, G + 3.2]], 12, '#64864d', Math.PI / 12);
    c.post(x, y, r + .3);
  },
  pitch(c, p) {
    if (c.distant) return;
    const { w, d, game, ux, uy } = p, yaw = alongYaw(ux, uy), white = '#eceade', steel = '#5b6a66', rod = (a, b, thick, colour) => bar(c.bodies, a, b, thick, colour), at = (u, v, h) => { const q = spot(p, u, v); return [q.x, q.y, h]; };
    for (const s of [-1, 1]) {
      if (game === 'football') {
        const e = s * w / 2;
        for (const v of [-1.6, 1.6]) { rod(at(e, v, G), at(e, v, G + 2.05), .11, white); rod(at(e, v, G + 2), at(e + s * .9, v, G), .06, white); const q = spot(p, e, v); c.post(q.x, q.y, .08); }
        rod(at(e, -1.6, G + 2), at(e, 1.6, G + 2), .11, white); rod(at(e + s * .9, -1.6, G + .04), at(e + s * .9, 1.6, G + .04), .06, white);
      } else if (game === 'basketball') {
        const e = s * (w / 2 + .7), q = spot(p, e, 0), b = spot(p, e - s * 1.1, 0);
        rod(at(e, 0, G), at(e, 0, G + 3.1), .18, steel); rod(at(e, 0, G + 3), at(e - s * 1.1, 0, G + 3.2), .12, steel); c.post(q.x, q.y, .14);
        c.box(b.x, G + 3.35, b.y, .08, 1.1, 1.8, white, 'solid', yaw);
        for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2, n = (k + 1) / 8 * Math.PI * 2, m = e - s * 1.42; rod(at(m + Math.cos(a) * .24, Math.sin(a) * .24, G + 3.02), at(m + Math.cos(n) * .24, Math.sin(n) * .24, G + 3.02), .04, '#c9683f'); }
      } else { const q = spot(p, 0, s * (d / 2 + .3)); rod(at(0, s * (d / 2 + .3), G), at(0, s * (d / 2 + .3), G + 1.1), .1, steel); c.post(q.x, q.y, .08); }
    }
    if (game === 'tennis') { c.box(p.x, G + .49, p.y, .05, .92, d + .6, '#4a5552', 'solid', yaw); c.box(p.x, G + .98, p.y, .07, .09, d + .6, white, 'solid', yaw); barrier(c, p.x, p.y, .12, d + .6, yaw); }
    // A wire fence round it, posts and rails, open at two corners
    const u = w / 2 + 1.75, v = d / 2 + 1.75, high = 2.8, gate = 2.6;
    for (const [a0, b0, a1, b1] of [[-u, -v, u - gate, -v], [u, -v, u, v], [u, v, -u + gate, v], [-u, v, -u, -v]]) {
      const length = Math.hypot(a1 - a0, b1 - b0), count = Math.max(1, Math.round(length / 3.6));
      for (let k = 0; k <= count; k++) { const t = k / count; rod(at(a0 + (a1 - a0) * t, b0 + (b1 - b0) * t, G), at(a0 + (a1 - a0) * t, b0 + (b1 - b0) * t, G + high), .08, steel); }
      for (const h of [.3, high * .55, high]) rod(at(a0, b0, G + h), at(a1, b1, G + h), .055, steel);
      const m = spot(p, (a0 + a1) / 2, (b0 + b1) / 2);
      barrier(c, m.x, m.y, a0 === a1 ? .1 : length, a0 === a1 ? length : .1, yaw);
    }
  },
  container(c, p) {
    const { x, y, ux, uy, w, d } = p, tall = 2.55;
    for (let k = 0; k < p.high; k++) {
      const colour = k ? p.top : p.colour, y0 = G + .06 + k * tall, shift = k ? .35 : 0, q = { ...p, x: x + ux * shift, y: y + uy * shift }, ring = rectangle(q.x, q.y, w, d, ux, uy);
      c.bodies.prism(ring, k ? y0 : G, y0 + tall - .06, colour);
      c.bodies.polygon(ring, y0 + tall - .06, colour);
      if (c.distant) continue;
      // (its ribbed sides, its doors' bars, and the frame round each end)
      const yaw = alongYaw(ux, uy);
      const ribs = Math.round(w / .85), pitch = w / ribs;
      for (let i = 1; i < ribs; i++) c.box(q.x + ux * (i * pitch - w / 2), y0 + tall / 2 - .03, q.y + uy * (i * pitch - w / 2), .3, tall - .5, d + .1, colour, 'solid', yaw);
      for (const s of [-1, 1]) { const e = spot(q, s * (w / 2 - .06), 0); const foot = k ? y0 - .02 : G; c.box(e.x, (foot + y0 + tall - .04) / 2, e.y, .16, y0 + tall - .04 - foot, d + .08, colour, 'solid', yaw); }
      for (const v of [-.5, .5]) { const r = spot(q, w / 2 + .05, v); c.box(r.x, y0 + tall / 2, r.y, .06, tall - .4, .07, '#d8d3c4', 'solid', yaw); }
    }
    const top = G + p.high * tall;
    footprintSolids(c, rectangle(x, y, w, d, ux, uy), p.high > 1 ? top : G + tall);
  },
  timber(c, p) {
    const { x, y, ux, uy, w, d } = p, tones = ['#b98f5e', '#a87f52', '#c49d6c'], high = p.high > 1 ? 3 : 2, yaw = alongYaw(ux, uy), step = .95, first = Math.floor(randomAt(Math.round(x * 4), Math.round(y * 4) + 77) * 3);
    if (c.distant) { const ring = rectangle(x, y, w, d, ux, uy), top = G + .02 + high * step; c.bodies.prism(ring, G, top, tones[first]); c.bodies.polygon(ring, top, tones[(first + 1) % 3]); return; }
    for (let k = 0; k < high; k++) {
      const y0 = G + .18 + k * step, ring = rectangle(x, y, w - k * .5, d, ux, uy), colour = tones[(k + first) % 3];
      c.bodies.prism(ring, y0, y0 + step - .16, colour);
      c.bodies.polygon(ring, y0 + step - .16, colour); c.bodies.polygon(ring, y0, colour, null, false);
      for (const u of [-w * .32, w * .32]) c.box(x + ux * u, y0 - .09, y + uy * u, .16, .18, d - .1, '#6f5a43', 'solid', yaw);
      for (const v of [-d / 6, d / 6]) { const q = spot(p, 0, v); c.box(q.x, y0 + step / 2 - .08, q.y, w - k * .5 + .02, step - .14, .05, '#7d6243', 'solid', yaw); }
    }
    footprintSolids(c, rectangle(x, y, w, d, ux, uy), G + .02 + high * step);
  },
  heap(c, p) {
    const { x, y, ux, uy, w, d } = p, block = '#b5b0a2', r = Math.min(w, d) / 2 - .35, turn = randomAt(Math.round(x), Math.round(y) + 76) * 2;
    // (in a bay of concrete blocks, open at the front)
    for (const [u, v, a, b] of [[0, d / 2 - .25, w, .5], [-w / 2 + .25, -.25, .5, d - .5], [w / 2 - .25, -.25, .5, d - .5]]) {
      const q = spot(p, u, v), ring = rectangle(q.x, q.y, a, b, ux, uy);
      c.bodies.prism(ring, G, G + 1.5, block); c.bodies.polygon(ring, G + 1.5, block);
      footprintSolids(c, ring, G + 1.5);
    }
    if (c.distant) { spire(c.bodies, circle(x, y, r, 7, turn), G, { x: x + ux * .3, y: y + uy * .3 }, G + 2.05, p.colour); return; }
    const base = circle(x, y, r, 9, turn), shoulder = circle(x + ux * .2, y + uy * .2, r * .5, 9, turn);
    loft(c.bodies, base, G, shoulder, G + 1.25, p.colour);
    spire(c.bodies, shoulder, G + 1.25, { x: x + ux * .3, y: y + uy * .3 }, G + 2.05, p.colour);
    c.post(x, y, r * .8);
  },
};

// Nothing in a yard stands over YARD_TALL m, for a camera flying over it (see solidTop in loose-props.js)
const YARD_TALL = 4;
// One piece of a yard, stood up in the cell it is in
export function buildYardPiece(c, piece) {
  const move = q => ({ x: q.x - c.east, y: q.y - c.start }), local = { ...piece, ...move(piece) };
  for (const key of ['from', 'to']) if (piece[key]) local[key] = move(piece[key]);
  if (piece.outline) local.outline = piece.outline.map(move);
  const { colliders } = c.features, from = colliders.length;
  c.structure(local.x, local.y, () => BUILD[piece.model](c, local));
  for (let i = from; i < colliders.length; i++) if (colliders[i].top === undefined) colliders[i].tall = YARD_TALL;
}
