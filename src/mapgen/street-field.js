import Vector from './vector.js';
import { Grid, Radial } from './basis-field.js';
import { insidePolygon, segmentIntersection } from './polygon-util.js';

// The ways a city's streets run. Every city has habits of its own: how many
// grids it was laid out on, at what angles, and whether one gives way to the
// next in a sweep or at a corner.

// The city's grids, each most at home round a point of its own, the points
// spread over the land. shore: the island's outline. size: further than any
// two points of it are apart. decay: how sharply the grids give way to one
// another, from streets swinging round over a kilometer to a seam between two.
export function layGrids(field, shore, size, random, { grids = [2, 5], decay = [4, 34] } = {}) {
  const count = grids[0] + Math.floor(random() * (grids[1] - grids[0] + 1)), sharpness = decay[0] * (decay[1] / decay[0]) ** random();
  const xs = shore.map(p => p.x), ys = shore.map(p => p.y), x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
  const places = [];
  while (places.length < count) {
    let best = null, far = -1;
    for (let k = 0; k < 8; k++) {
      const p = new Vector(x0 + (x1 - x0) * random(), y0 + (y1 - y0) * random());
      if (!insidePolygon(p, shore)) continue;
      const d = places.reduce((least, q) => Math.min(least, q.distanceTo(p)), Infinity);
      if (d > far) { far = d; best = p; }
    }
    if (best) places.push(best);
  }
  for (const place of places) field.addGrid(place, size * (1.05 + .3 * random()), sharpness, random() * Math.PI / 2);
}

// What the middle of town makes of them: in some cities an older town on a
// grid turned from the rest, in a few a circus with streets running out from
// it, off to one side of the middle; in the rest nothing. reach: how far
// downtown runs from `centre`.
export function layCentre(field, centre, reach, random, { circus = .22, core = .4 } = {}) {
  const kind = random(), at = distance => { const away = random() * Math.PI * 2; return new Vector(centre.x + Math.cos(away) * distance, centre.y + Math.sin(away) * distance); };
  if (kind < circus) {
    const inner = reach * (.22 + .2 * random()), outer = inner + reach * (.45 + .3 * random()), round = inner + (outer - inner) * .4;
    for (let tries = 0; tries < 12; tries++) {
      const p = at(reach * (.3 + .9 * random()));
      // (clear of the water, or the avenue round it would run out over the river)
      if (!Array.from({ length: 16 }, (_, k) => new Vector(p.x + Math.cos(k * Math.PI / 8) * round, p.y + Math.sin(k * Math.PI / 8) * round)).every(q => field.onLand(q))) continue;
      field.addPatch(new Radial(p, 1, 0), inner, outer);
      return;
    }
  } else if (kind < circus + core) {
    const p = at(reach * .6 * random()), turn = (20 + 25 * random()) * Math.PI / 180 * (random() < .5 ? -1 : 1), inner = reach * (.7 + .8 * random());
    field.addPatch(new Grid(p, 1, 0, field.samplePoint(p).theta + turn), inner, inner + reach * (.15 + .5 * random()));
  }
}

// An avenue cut straight across the grids from the middle of town to the
// shore, as Broadway and the Diagonal are, or null where none would run well
// across them, meet the shore and the river squarely and be neither short nor
// endless. river: its center line, if it has one.
export function grandAvenue(field, from, shore, river, random, { least = 900, most = 2600 } = {}) {
  const ways = [], turn = random() * Math.PI * 2, closed = [...shore, shore[0]];
  if (!field.onLand(from)) return null;
  for (let k = 0; k < 24; k++) {
    const a = turn + k / 24 * Math.PI * 2, way = new Vector(Math.cos(a), Math.sin(a)), line = [from.clone(), new Vector(from.x + way.x * most, from.y + way.y * most)];
    const [end] = crossing(line, closed);
    if (!end || end.at < least || end.square < .8 || (river && crossing(line, river).some(hit => hit.at < end.at && hit.square < .85))) continue;
    // (how far off the streets it crosses: 1 at 45 degrees to them)
    const steps = Math.floor(end.at / 100);
    let across = 0;
    for (let i = 0; i < steps; i++) across += Math.abs(Math.sin(2 * (field.samplePoint(new Vector(from.x + way.x * i * 100, from.y + way.y * i * 100)).theta - a)));
    if (across > .7 * steps) ways.push([line[0], new Vector(end.x + way.x * 20, end.y + way.y * 20)]);
  }
  return ways.length ? ways[Math.floor(random() * ways.length)] : null;
}
// Where a straight line crosses a polyline, nearest first: how far along it, and how squarely
function crossing([a, b], line) {
  const out = [], length = a.distanceTo(b), ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
  for (let i = 1; i < line.length; i++) {
    const hit = segmentIntersection(a, b, line[i - 1], line[i]);
    if (hit) { const d = line[i].clone().sub(line[i - 1]).normalize(); out.push({ x: hit.x, y: hit.y, at: a.distanceTo(hit), square: Math.abs(ux * d.y - uy * d.x) }); }
  }
  return out.sort((p, q) => p.at - q.at);
}
