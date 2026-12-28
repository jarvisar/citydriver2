import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { stableShadowDepth } from './world/shadow-depth.js';
import { CAR_SCALE, modeled, scaleOf, sized } from './vehicle-scale.js';
import { PAINT_SURFACE } from './surface/shading.js';
import { fixedWheel, RIM_BLUR, RIM_MARK } from './wheels.js';

// The shapes as modeled, each built at CAR_SCALE of that (see vehicle-scale.js):
// a width, length and cabin here are the model's, and a shape's own `width`
// and `length` are what it takes up in the street.
export const TRAFFIC_MODELS = [
  { name: 'hatchback', width: 1.85, length: 3.45, cabin: [1.63, .75, 2.36], cabinZ: .455 },
  { name: 'sedan', width: 1.98, length: 4.25, cabin: [1.75, .7, 2.05], cabinZ: .05 },
  { name: 'wagon', width: 2, length: 4.55, cabin: [1.78, .85, 3.2], cabinZ: .495 },
  { name: 'pickup', width: 2.12, length: 5.2, cabin: [1.89, .95, 1.8], cabinZ: -.7 },
  { name: 'van', width: 2.08, length: 5.15, cabin: [1.93, 1.35, 4.2], cabinZ: .445 },
].map(shape => sized({ ...shape, scale: CAR_SCALE }));

// Chooser-only: a low coupe with a long bonnet and a fastback. It is never
// spawned into traffic, so the roads keep their ordinary-looking fleet.
export const SPORTS_MODEL = sized({ name: 'sports', width: 1.94, length: 4.2, cabin: [1.6, .56, 2], cabinZ: .38, drop: .2, scale: CAR_SCALE });

export const TRAFFIC_COLORS = ['#d8c7a0', '#e9e5d9', '#577f96', '#829789', '#b34e43', '#d2a345', '#58636a', '#b7c4c9', '#796c8c', '#397e7b'];

// Wheels sit in their arches, the tire's face just proud of the body side.
export const WHEEL = { radius: .43, width: .25, hubRadius: .235, y: .43, inset: .11 };

// Each shape's side profile in meters, before a lowered shape's `drop`: the
// nose and tail faces as [bottom, top], the bonnet's front edge, the scuttle
// under the windscreen, the boot or floor at the tail's top edge, the sills
// and the crowns of the wheel arches. `shoulder` chamfers the body's top edges
// [in, down], `corner` its plan corners [nose, tail], and `rake` leans the
// glass [windscreen, rear screen]. Door posts stand at fractions along the
// side glass, and `pillar` is the rear pillar's width. A pickup's cab drops to
// its `bed`, walled up to `rail`; a van's glass ends `cab` meters back, where
// its load box takes over. `bumper` is a color (none for null) and `lamps`
// resizes the lamps [width, height]. `doors` is where the doors' edges are
// along the side, front to back.
const BODIES = {
  hatchback: { nose: [.42, 1.1], bonnet: 1.17, scuttle: 1.3, deck: 1.28, tail: [.44, 1.25], sill: .34, arch: .93, shoulder: [.1, .12], corner: [.14, .12], rake: [.44, .46], posts: [.58], pillar: .2, doors: [-.4, .6] },
  sedan: { nose: [.42, 1.12], bonnet: 1.18, scuttle: 1.3, deck: 1.28, tail: [.44, 1.22], sill: .34, arch: .93, shoulder: [.1, .12], corner: [.13, .12], rake: [.46, .46], posts: [.5], pillar: .2, doors: [-.65, .05, .86] },
  wagon: { nose: [.42, 1.12], bonnet: 1.18, scuttle: 1.3, deck: 1.29, tail: [.44, 1.25], sill: .34, arch: .93, shoulder: [.1, .12], corner: [.13, .1], rake: [.44, .1], posts: [.37, .7], pillar: .14, doors: [-.74, .2, .95] },
  pickup: { nose: [.5, 1.24], bonnet: 1.32, scuttle: 1.44, deck: 1.08, tail: [.52, 1.08], sill: .46, arch: .98, shoulder: [.1, .1], corner: [.12, 0], rake: [.34, .06], posts: [.5], pillar: .14, bed: 1.08, rail: 1.5, doors: [-.93, .12] },
  van: { nose: [.44, 1.08], bonnet: 1.16, scuttle: 1.3, deck: 1.3, tail: [.46, 1.28], sill: .38, arch: .95, shoulder: [.06, .1], corner: [.15, .07], rake: [.5, 0], posts: [], cab: 1.25, bumper: '#4a5553', lamps: { tail: [.2, .36] }, doors: [-.92, -.38, .86] },
  sports: { nose: [.44, 1.12], bonnet: 1.2, scuttle: 1.32, deck: 1.33, tail: [.46, 1.3], sill: .44, arch: 1.1, shoulder: [.12, .09], corner: [.16, .14], rake: [.52, .84], posts: [], pillar: .24, bumper: null, lamps: { head: [.42, .11], tail: [.46, .12], panel: true, plate: .7 }, doors: [-.62, .6] },
};
// The coupe's exhausts either side of its middle, and the intake ahead of its back wheels as [z, y]
const COUPE_PIPES = [-.34, .34];
export const COUPE_INTAKE = [[.645, .58], [.645, .92], [.85, .92], [.73, .58]];
// An arch's half-width at the sill and at its crown.
const ARCH = [.58, .32];
const GLASS = '#344e55', UNDERSIDE = '#171d1d', TRIM = '#2b3434';
// The paint's own color, darkened, for the doors' edges and handles
const SEAM = '#9b9b9b', HANDLE = '#c4c4c4';

// Keep a polyline's points only while z increases.
const increasing = points => points.filter(([z], i) => points.slice(0, i).every(([other]) => other < z));
// A polyline's height at z, level beyond its ends.
export function heightAt(points, z) {
  if (z <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) if (z <= points[i][0]) {
    const [z0, y0] = points[i - 1], [z1, y1] = points[i];
    return y0 + (y1 - y0) * (z - z0) / (z1 - z0);
  }
  return points.at(-1)[1];
}

// A body's outline from the side, nose to tail, as the model and the chooser's
// portrait both draw it: its top line and its underside, notched over the wheels.
export function bodyProfile(shape) {
  const spec = modeled(shape), { width: w, length: l, cabin: [, , cl], cabinZ: cz } = spec, body = BODIES[spec.name] ?? BODIES.sedan;
  const [nose, tail] = body.corner, front = cz - cl / 2, rear = cz + cl / 2, wheelZ = l * .3;
  const top = increasing([[-l / 2, body.nose[1]], [-l / 2 + nose, body.bonnet], [front, body.scuttle], [rear, body.scuttle],
    ...(body.bed ? [[rear + .04, body.bed]] : []), [l / 2 - tail, body.deck], [l / 2, body.tail[1]]]);
  const arch = z => [[z - ARCH[0], body.sill], [z - ARCH[1], body.arch], [z + ARCH[1], body.arch], [z + ARCH[0], body.sill]];
  const bottom = [[-l / 2, body.nose[0]], ...arch(-wheelZ), ...arch(wheelZ), [l / 2, body.tail[0]]];
  // Where the side glass ends (a van's at its cab), the roof's run and the posts.
  const glassRear = body.cab ? front + body.cab : rear;
  const roof = [front + body.rake[0], body.cab ? rear : rear - body.rake[1]];
  const posts = body.posts.map(f => front + body.rake[0] / 2 + (rear - body.rake[1] / 2 - front - body.rake[0] / 2) * f);
  // Lamps [width, height, x, y] in the nose and tail faces, under the shoulders.
  const lamp = ([width, height], corner, face) => [width, height, w / 2 - corner - .08 - width / 2, face - body.shoulder[1] - .03 - height / 2];
  const { head = [.36, .18], tail: rearLamp = [.32, .18] } = body.lamps ?? {};
  const lamps = { head: lamp(head, nose, body.nose[1]), tail: lamp(rearLamp, tail, body.tail[1]) };
  return { body, top, bottom, front, rear, glassRear, roof, posts, wheelZ, lamps };
}

// Triangles from a list of corners, turned to face `out`, into a flat list.
// A section squeezed to nothing (a side with no height left over an arch)
// leaves slivers with no normal, which are dropped.
function face(list, points, out) {
  for (let i = 1; i + 1 < points.length; i++) {
    const a = points[0], b = points[i], c = points[i + 1];
    const n = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]));
    if (n.lengthSq() < 1e-10) continue;
    list.push(...(n.dot(out) >= 0 ? [a, b, c] : [a, c, b]));
  }
}
// A flat list of triangles as box-compatible geometry (indexed, with normals).
function triangles(list) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3));
  geometry.setIndex(list.map((_, i) => i));
  geometry.computeVertexNormals();
  return geometry;
}

// Loft the body through stations along its length. Each section is a hexagon:
// a flat floor, upright sides and chamfered shoulders. The plan corners narrow
// the end sections; the arches lift the floor over the wheels, and dark liners
// inboard of the tires close the arches from the side. (The bus brings its
// own axles, arches and wheels.)
function loftBody(spec, profile) {
  const { width: w, length: l } = spec, { body, top, bottom, wheelZ, axles = [-wheelZ, wheelZ], arch = ARCH, wheel = WHEEL } = profile;
  const [nose, tail] = body.corner, [inset, fall] = body.shoulder;
  // The ends and arches first, then the plan corners and the top's breaks,
  // each kept unless a station already stands within 3 cm.
  const zs = [];
  for (const z of [-l / 2, l / 2, ...bottom.map(p => p[0]), -l / 2 + nose, l / 2 - tail, ...top.map(p => p[0])])
    if (!zs.some(other => Math.abs(other - z) < .03)) zs.push(z);
  zs.sort((a, b) => a - b);
  const rings = zs.map(z => {
    const hw = w / 2 - Math.max(0, nose - (z + l / 2), tail - (l / 2 - z));
    const yb = heightAt(bottom, z), yt = heightAt(top, z);
    const shoulder = Math.max(yt - fall, yb), s = inset * (yt - shoulder) / fall;
    return [[hw, yb], [hw, shoulder], [hw - s, yt], [s - hw, yt], [-hw, shoulder], [-hw, yb]].map(([x, y]) => [x, y, z]);
  });
  const shell = [], under = [];
  rings.forEach((ring, i) => {
    const next = rings[i + 1];
    if (next) for (let k = 0; k < 6; k++) {
      const quad = [ring[k], ring[(k + 1) % 6], next[(k + 1) % 6], next[k]];
      const [cx, cy] = [0, 1].map(j => quad.reduce((sum, p) => sum + p[j], 0) / 4);
      const mid = (ring[0][1] + ring[2][1] + next[0][1] + next[2][1]) / 4;
      face(k === 5 ? under : shell, quad, new THREE.Vector3(cx, cy - mid, 0));
    }
  });
  face(shell, rings[0], new THREE.Vector3(0, 0, -1));
  face(shell, rings.at(-1), new THREE.Vector3(0, 0, 1));
  for (const side of [-1, 1]) for (const z of axles) {
    const x = side * (w / 2 - wheel.inset - wheel.width / 2 - .015);
    face(under, [[x, body.sill, z - arch[0]], [x, body.arch, z - arch[1]], [x, body.arch, z + arch[1]], [x, body.sill, z + arch[0]]], new THREE.Vector3(side, 0, 0));
  }
  return { shell: triangles(shell), under: triangles(under) };
}

// Lean a box's top: pull its sides in to `taper` and its ends back by the rakes.
function rake(geometry, front, rear, taper = .94) {
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) {
    p.setX(i, p.getX(i) * taper);
    p.setZ(i, p.getZ(i) + (p.getZ(i) < 0 ? front : -rear));
  }
  geometry.computeVertexNormals();
  return geometry;
}

// A flat plan outline, extruded from `bottom` up by `height`.
function slab(points, bottom, height) {
  const outline = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, z)));
  const geometry = new THREE.ExtrudeGeometry(outline, { depth: height, bevelEnabled: false, steps: 1 });
  geometry.rotateX(Math.PI / 2);
  // Extrusion is non-indexed; all pieces must share the box geometry format.
  geometry.setIndex(Array.from({ length: geometry.attributes.position.count }, (_, i) => i));
  geometry.translate(0, bottom + height, 0);
  return geometry;
}

// The doors' edges and handles on one side of a body, a hair proud of its
// flank and of the chamfer over it: [edges, handles], flat lists of triangles.
// A handle is a low ridge on the chamfer, over a cab's checkers.
export function doorLines(profile, w, side) {
  const { body, top, bottom } = profile, [inset, fall] = body.shoulder, edges = [], handles = [], out = new THREE.Vector3(side, .6, 0);
  body.doors.forEach((z, i) => {
    const y = heightAt(top, z), x = w / 2 + .006, foot = Math.max(heightAt(bottom, z), body.sill) + .03;
    const at = (x, y, dz) => [side * x, y, z + dz];
    face(edges, [at(x, foot, -.02), at(x, y - fall, -.02), at(x, y - fall, .02), at(x, foot, .02)], out);
    face(edges, [at(x, y - fall, -.02), at(x - inset, y + .006, -.02), at(x - inset, y + .006, .02), at(x, y - fall, .02)], out);
    if (!i) return;
    const low = y - fall + .012, slope = (dy, proud) => w / 2 - inset * dy / fall + proud, ridge = slope(.045, .035);
    const [a, b, c, d] = [[.012, -.27], [.078, -.27], [.078, -.07], [.012, -.07]].map(([dy, dz]) => at(slope(dy, 0), low + dy - .012, dz)), e = at(ridge, low + .033, -.24), f = at(ridge, low + .033, -.1);
    for (const quad of [[a, d, f, e], [b, c, f, e], [a, b, e], [d, c, f]]) face(handles, quad, out);
  });
  return [edges, handles];
}

// Build one body shape as merged geometries, one for each kind of part (see
// markedBody). Traffic bakes its wheels in; a driven car asks for them
// separately so they can turn.
export function vehicleGeometry(shape, { separateWheels = false } = {}) {
  const spec = modeled(shape), parts = { paint: [], shade: [], details: [], headlights: [], taillights: [], rims: [] };
  const wheels = [];
  function add(geometry, location, category, color) {
    geometry.deleteAttribute('uv');
    geometry.translate(...location);
    if (color) {
      const tint = new THREE.Color(color), colors = [];
      for (let i = 0; i < geometry.attributes.position.count; i++) colors.push(tint.r, tint.g, tint.b);
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    }
    parts[category].push(geometry);
  }
  const box = (size, location, category = 'paint', color) => add(new THREE.BoxGeometry(...size), location, category, color);
  const { width: w, length: l, cabin: [cw, ch], name, drop = 0 } = spec;
  const profile = bodyProfile(spec), { body, top, front, rear, glassRear, roof: [roofFront, roofRear], wheelZ } = profile;
  const [nose, tail] = body.corner, [rf, rr] = body.rake, roofY = 1.22 + ch;
  const { shell, under } = loftBody(spec, profile);
  add(shell, [0, 0, 0], 'paint');
  add(under, [0, 0, 0], 'details', UNDERSIDE);
  // Raked glass keeps the silhouettes in the player's faceted style. A van's
  // stops at the cab and runs just into its load box, which is a touch wider
  // so their sides never share a plane.
  const glassEnd = body.cab ? glassRear + .02 : rear;
  add(rake(new THREE.BoxGeometry(cw, ch, glassEnd - front), rf, body.cab ? 0 : rr), [0, 1.22 + ch / 2, (front + glassEnd) / 2], 'details', GLASS);
  if (body.cab) add(rake(new THREE.BoxGeometry(cw + .02, ch, rear - glassRear), 0, 0), [0, 1.22 + ch / 2, (glassRear + rear) / 2], 'paint');
  box([cw * .94 + .08, .1, roofRear - roofFront + (body.cab ? .07 : .12)], [0, roofY + .025, (roofFront + roofRear) / 2 - (body.cab ? .025 : 0)]);
  for (const side of [-1, 1]) {
    // Follow the sloped glass edges: vertical posts would leave the windshield
    // looking like a dark box perched on the doors.
    for (const [end, lean, depth] of [[-1, rf, .1], [1, -rr, body.pillar ?? .14]]) {
      if (end > 0 && body.cab) continue;
      const pillar = new THREE.BoxGeometry(.085, ch + .02, depth), p = pillar.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) {
        p.setX(i, p.getX(i) - side * cw * .03);
        p.setZ(i, p.getZ(i) + lean);
      }
      pillar.computeVertexNormals();
      add(pillar, [side * (cw / 2 - .015), 1.22 + ch / 2, end < 0 ? front + depth / 2 - .025 : rear - depth / 2 + .025], 'paint');
    }
    for (const z of profile.posts) {
      const post = new THREE.BoxGeometry(.085, ch, .12), pv = post.attributes.position;
      for (let i = 0; i < pv.count; i++) if (pv.getY(i) > 0) pv.setX(i, pv.getX(i) - side * cw * .03);
      post.computeVertexNormals();
      add(post, [side * (cw / 2 - .02), 1.22 + ch / 2, z], 'paint');
    }
    // Door mirrors stand off the foot of each windscreen pillar.
    const out = w / 2 + .07, inner = cw / 2 - .03;
    box([out - inner, .11, .09], [side * (out + inner) / 2, body.scuttle + .1, front + .14]);
    for (const z of [-wheelZ, wheelZ]) {
      const x = side * (w / 2 - WHEEL.inset);
      if (separateWheels) { wheels.push({ x, y: WHEEL.y, z, front: z < 0 }); continue; }
      const { tire, rim } = fixedWheel(WHEEL, x, z);
      parts.details.push(tire); parts.rims.push(rim);
    }
    const [edges, handles] = doorLines(profile, w, side);
    add(triangles(edges), [0, 0, 0], 'shade', SEAM); add(triangles(handles), [0, 0, 0], 'shade', HANDLE);
  }
  // Lamps sit just into the nose and tail faces.
  const lamps = body.lamps ?? {}, [hw, hh, headX, headY] = profile.lamps.head, [tw, th, tailX, tailY] = profile.lamps.tail;
  for (const side of [-1, 1]) {
    box([hw, hh, .04], [side * headX, headY, -l / 2 - .012], 'headlights');
    if (!body.bed) box([tw, th, .04], [side * tailX, tailY, l / 2 + .012], 'taillights');
  }
  box([2 * (headX - hw / 2) - .1, hh * .9, .04], [0, headY, -l / 2 - .01], 'details', TRIM);
  // A dark panel behind the tail lamps keeps them clear of a red paint.
  if (lamps.panel) box([2 * tailX + tw + .12, th + .1, .03], [0, tailY, l / 2 + .005], 'details', TRIM);
  box([.46, .15, .04], [0, lamps.plate ?? (body.bed ? .86 : tailY - .02), l / 2 + .01], 'details', '#e9e2cb');
  // Bumpers wrap round the plan corners onto the sides, short of the arches.
  const bumper = body.bumper === undefined ? '#bbc0b6' : body.bumper;
  if (bumper) for (const end of [-1, 1]) {
    const corner = end < 0 ? nose : tail, low = (end < 0 ? body.nose : body.tail)[0] + .03;
    const reach = Math.min(corner + .1, l / 2 - wheelZ - ARCH[0] + .04), half = w / 2, out = .05, flank = half + .02;
    const plan = [[corner - half - .02, -out], [half - corner + .02, -out], [flank, corner - .03], [flank, reach], [half - .06, reach], [.06 - half, reach], [-flank, reach], [-flank, corner - .03]];
    add(slab(plan.map(([x, z]) => [x, end * (l / 2 - z)]), low, .18), [0, 0, 0], 'details', bumper);
  }
  if (body.bed) {
    // An open bed behind the cab: floor, walls and a tailgate standing just
    // proud of them, with the tail lamps up on the walls' ends.
    const bedFront = rear + .06, bedLength = l / 2 - bedFront, bedZ = (bedFront + l / 2) / 2, low = body.bed - body.shoulder[1];
    box([w - .3, .04, bedLength - .1], [0, body.bed + .02, bedZ - .05], 'details', '#414c4b');
    for (const side of [-1, 1]) {
      box([.14, body.rail - low, bedLength], [side * (w / 2 - .07), (body.rail + low) / 2, bedZ]);
      box([.1, .26, .03], [side * (w / 2 - .07), body.rail - .19, l / 2 + .008], 'taillights');
    }
    box([w - .28, body.rail - low, .1], [0, (body.rail + low) / 2, l / 2 - .04]);
    box([.34, .06, .02], [0, body.rail - .1, l / 2 + .018], 'details', TRIM);
  }
  if (body.cab) {
    // Rubbing strips along the load box's flanks, and the rear doors' glass.
    for (const side of [-1, 1]) box([.03, .07, 2 * (wheelZ - ARCH[0]) - .2], [side * (w / 2 + .005), .8, 0], 'details', '#46514f');
    box([cw * .62, .46, .025], [0, roofY - .42, rear + .008], 'details', GLASS);
    // A painted header over the windscreen, flush with the glass at its foot:
    // the raked glass runs up inside it.
    const header = .3, low = roofY - header, zf = front + rf * (low - 1.22) / ch;
    const across = y => cw * (1 - .06 * (y - 1.22) / ch) + .02;
    add(rake(new THREE.BoxGeometry(across(low), header, glassEnd - zf), 0, 0, across(roofY) / across(low)), [0, low + header / 2, (zf + glassEnd) / 2], 'paint');
  }
  if (name === 'wagon') for (const side of [-1, 1]) {
    box([.06, .06, roofRear - roofFront - .2], [side * (cw * .47 - .06), roofY + .105, (roofFront + roofRear) / 2 + .04], 'details', '#46514f');
  }
  if (name === 'sports') {
    // A splitter under the nose and a wing on stalks over the tail read as quick
    // from the chase view.
    box([w * .84, .05, .16], [0, body.nose[0] + .02, -l / 2 - .03], 'details', '#2f3a3c');
    for (const side of [-1, 1]) box([.04, .12, 2 * (wheelZ - ARCH[0]) - .04], [side * (w / 2 + .01), body.sill + .07, 0], 'details', '#2f3a3c');
    const deck = heightAt(top, l / 2 - .3);
    for (const x of [-.52, .52]) box([.07, .17, .1], [x, deck + .08, l / 2 - .3]);
    box([w * .82, .05, .34], [0, deck + .18, l / 2 - .28]);
    // Under the plate a ledge for a bumper, over a dark valance with a pipe
    // either side, where the flames come from (see tailPipes)
    box([1.64, .07, .07], [0, .845, l / 2 + .01]);
    box([1.6, .2, .06], [0, .53, l / 2 + .005], 'details', '#2f3a3c');
    for (const x of COUPE_PIPES) {
      add(new THREE.CylinderGeometry(.075, .075, .16, 8, 1, true).rotateX(Math.PI / 2), [x, .54, l / 2 + .05], 'details', '#bfc4b9');
      add(new THREE.CircleGeometry(.075, 8), [x, .54, l / 2 + .1], 'details', UNDERSIDE);
    }
    // Three slots either side of the bonnet, and an intake behind each door
    const slots = [], up = new THREE.Vector3(0, 1, 0);
    for (const side of [-1, 1]) {
      for (const z of [-1.4, -1.25, -1.1]) face(slots, [[side * .2, z + .03], [side * .52, z], [side * .52, z + .07], [side * .2, z + .1]].map(([x, z]) => [x, heightAt(top, z) + .008, z]), up);
      face(slots, COUPE_INTAKE.map(([z, y]) => [side * (w / 2 + .008), y, z]), new THREE.Vector3(side, 0, 0));
    }
    add(triangles(slots), [0, 0, 0], 'details', '#2f3a3c');
  }
  const merged = Object.fromEntries(Object.entries(parts).filter(([, geometries]) => geometries.length).map(([key, geometries]) => {
    const geometry = mergeGeometries(geometries);
    // A lowered body sits closer to unchanged wheels, so drop only the shell.
    if (drop) geometry.translate(0, -drop, 0);
    for (const part of geometries) part.dispose();
    return [key, geometry];
  }));
  // Where the roof is, for what a taxi carries on it.
  return { ...merged, wheels, roof: { y: roofY + .075 - drop, z: (roofFront + roofRear) / 2, length: roofRear - roofFront, width: cw * .94 } };
}

// A city bus, which one of the traffic drives now and then (see CityTraffic's
// serve) and the garage has too (see SPECIAL_SHAPES). It is kept out of
// TRAFFIC_MODELS, which parked cars and their stand-ins draw from. Its doors
// are on the curb side (+x: the traffic keeps right), at BUS_DOORS meters
// forward of its middle: riders get on at the front and off at the middle.
export const BUS_MODEL = { name: 'bus', width: 2.55, length: 11.6, mass: 8, accel: 1.4 };
export const BUS_PAINT = '#4679a6';
export const BUS_DOORS = { on: 4.95, off: -.6 };
// The roads it runs on: those with bus shelters (see placeStreetFurniture)
export const BUS_ROADS = new Set(['main', 'major', 'ring']);
export const BUS_AXLES = [-3.05, 2.6], BUS_WHEEL = { radius: .5, width: .3, hubRadius: .26, y: .5, inset: .16 };
const BUS_ARCH = [.74, .42];
const BUS_CREAM = '#e6dfcb', DOOR_GLASS = '#263a40';

// The bus as the parts vehicleGeometry makes (every part of one kind
// tinted, or none, so they merge). The garage's turns its own wheels.
export function busGeometry(spec = BUS_MODEL, { wheels = true } = {}) {
  const parts = { paint: [], details: [], headlights: [], taillights: [], cabin: [], rims: [] };
  const add = (geometry, [x, y, z], category, color) => {
    geometry.deleteAttribute('uv');
    geometry.translate(x, y, z);
    if (color) {
      const tint = new THREE.Color(color), colors = new Float32Array(geometry.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    parts[category].push(geometry);
  };
  const box = (size, at, category = 'paint', color) => add(new THREE.BoxGeometry(...size), at, category, color);
  const { width: w, length: l } = spec, front = -l / 2, back = l / 2, side = w / 2 + .006;
  // A tall box lofted as the cars are, its plan corners cut, its roof edges
  // chamfered and its sills notched over its own two axles
  const arch = z => [[z - BUS_ARCH[0], .4], [z - BUS_ARCH[1], 1.08], [z + BUS_ARCH[1], 1.08], [z + BUS_ARCH[0], .4]];
  const { shell, under } = loftBody(spec, {
    body: { corner: [.3, .2], shoulder: [.16, .18], sill: .4, arch: 1.08 },
    top: [[front, 2.92], [front + .3, 3.06], [back - .2, 3.06], [back, 2.98]],
    bottom: [[front, .38], ...arch(BUS_AXLES[0]), ...arch(BUS_AXLES[1]), [back, .46]],
    axles: BUS_AXLES, arch: BUS_ARCH, wheel: BUS_WHEEL,
  });
  add(shell, [0, 0, 0], 'paint');
  add(under, [0, 0, 0], 'details', UNDERSIDE);
  // Side windows in panes, the paint showing between them, and a cream band
  // under them. The curb side has a door at the front and one in the middle.
  const panes = (x, from, to, count) => {
    const step = (to - from) / count;
    for (let i = 0; i < count; i++) box([.02, 1.34, step - .12], [x, 1.95, from + step * (i + .5)], 'cabin', GLASS);
    box([.02, .1, to - from + .1], [x, 1.16, (from + to) / 2], 'details', BUS_CREAM);
  };
  panes(-side, front + .4, back - .35, 8);
  const door = z => {
    for (const leaf of [-1, 1]) box([.02, 2.18, .53], [side, 1.53, z + leaf * .28], 'cabin', DOOR_GLASS);
  };
  door(-BUS_DOORS.on); door(-BUS_DOORS.off);
  panes(side, -BUS_DOORS.on + .68, -BUS_DOORS.off - .72, 3);
  panes(side, -BUS_DOORS.off + .72, back - .35, 3);
  // Nose: a big windscreen under a lit destination board, lamps low down
  // and a black bumper. Tail: a small rear window, the engine grille and
  // tall lamps at the corners.
  box([1.85, 1.6, .04], [0, 1.85, front - .012], 'details', GLASS);
  box([1.7, .3, .03], [0, 2.78, front - .006], 'details', TRIM);
  box([1.5, .2, .04], [0, 2.78, front - .014], 'headlights', '#f2b33d');
  for (const x of [-.72, .72]) box([.34, .16, .04], [x, .72, front - .012], 'headlights', TRAFFIC_LAMPS.head);
  box([1.9, .26, .07], [0, .44, front - .015], 'details', TRIM);
  box([.44, .12, .02], [0, .8, front - .012], 'details', '#e9e2cb');
  box([1.7, .55, .04], [0, 2.3, back + .012], 'cabin', GLASS);
  box([1.3, .5, .03], [0, .95, back + .01], 'details', '#3a4444');
  for (const x of [-.85, .85]) box([.2, .55, .04], [x, 1.05, back + .012], 'taillights');
  box([.46, .14, .02], [0, 1.38, back + .012], 'details', '#e9e2cb');
  box([2, .26, .07], [0, .46, back + .015], 'details', TRIM);
  // Mirrors on arms off the cut corners of the nose, no wider than the sides
  // (the footprint is the collision box), a pale roof and the air
  // conditioning's pod toward the back
  for (const x of [-1, 1]) {
    box([.28, .04, .04], [x * (w / 2 - .12), 2.5, front + .1], 'details', TRIM);
    box([.05, .34, .13], [x * (w / 2 + .02), 2.3, front + .1], 'details', TRIM);
  }
  box([w - .44, .03, l - .8], [0, 3.075, .1], 'details', BUS_CREAM);
  box([1.5, .22, 2.4], [0, 3.2, 2.6], 'details', '#c4c9c2');
  if (wheels) for (const x of [-1, 1]) for (const z of BUS_AXLES) {
    const { tire, rim } = fixedWheel(BUS_WHEEL, x * (w / 2 - BUS_WHEEL.inset), z);
    parts.details.push(tire); parts.rims.push(rim);
  }
  return Object.fromEntries(Object.entries(parts).filter(([, geometries]) => geometries.length).map(([key, geometries]) => {
    const geometry = mergeGeometries(geometries);
    for (const part of geometries) part.dispose();
    return [key, geometry];
  }));
}

// A car's body in one draw. Four draws a car were about a fifth of a headset's
// frame, and the four materials only differed in color and glow. Each vertex is
// marked [paint, lamp] for bodyMaterial (lamp 1 is a headlight, 2 a taillight,
// 3 and 4 two sets of beacons, which flash in turn, 5 a bus's lit windows and
// 6 a wheel's rim, which turns). Trim and beacons keep their vertex colors,
// `shade` tints the paint, and each lamp gets its own color.
export function markedBody({ paint, shade, details, headlights, taillights, beaconA, beaconB, cabin, rims }, { head, tail }) {
  // (a part may be missing, as on a wagon's roof load)
  const marked = [[paint, 1, 0], [shade, 1, 0], [details, 0, 0], [headlights, 0, 1, head], [taillights, 0, 2, tail], [beaconA, 0, 3], [beaconB, 0, 4], [cabin, 0, 5], [rims, 0, RIM_MARK]].filter(([geometry]) => geometry).map(([geometry, painted, lamp, color]) => {
    const count = geometry.attributes.position.count;
    if (!geometry.attributes.color) {
      const tint = new THREE.Color(color ?? '#ffffff'), colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) tint.toArray(colors, i * 3);
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    const marks = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) { marks[i * 2] = painted; marks[i * 2 + 1] = lamp; }
    geometry.setAttribute('part', new THREE.BufferAttribute(marks, 2));
    // (only a rim's corners know their axle: see fixedWheel)
    if (rims && geometry !== rims) geometry.setAttribute('axle', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    return geometry;
  });
  const body = mergeGeometries(marked);
  for (const geometry of marked) geometry.dispose();
  return body;
}
// Paints only the parts marked as paint, and lights the lamps from glow
// ({ head, tail } uniforms, shared across the traffic fleet). Beacons glow in
// their own color by `glow.beacons` ([first set, second set]), dark without
// it. `glow.brake` (0 to 1) brightens the tail lamps, `glow.cabin` lights the
// bus's windows, and `glow.rolling` turns the rims of a car whose wheels are
// part of its body: how far it has rolled, and how fast (m, as modeled).
// Spun quicker than SPIN (radians a second), the spokes run together into one
// tone: five of them at 60 frames a second seem to stand still or turn
// backward from about 13 m/s.
const SPIN = [9, 20];
const DARK = { value: new THREE.Color(0) }, DARK_BEACONS = { value: new THREE.Vector2() }, UNLIT = { value: 0 }, STILL = { value: new THREE.Vector2() };
const vector = (...values) => `vec3( ${values.map(value => value.toFixed(4)).join(', ')} )`;
const BRAKE_GLOW = new THREE.Color('#ff2c14').multiplyScalar(1.15);
// (snow lies on the traffic's roofs and bonnets)
const TRAFFIC_SURFACE = { ...PAINT_SURFACE, snow: [.25, .8, .55] };
// Paint with nothing else to it, as the Formula and the aircraft have
export const createPaintSample = () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ flatShading: true, userData: { surface: PAINT_SURFACE } }));
export function bodyMaterial(color, glow, roughness = .74, surface = PAINT_SURFACE) {
  const material = new THREE.MeshStandardMaterial({ color, vertexColors: true, roughness, flatShading: true });
  material.userData.surface = surface;
  material.customProgramCacheKey = () => 'citydriver-car-body';
  material.onBeforeCompile = shader => {
    shader.uniforms.headGlow = glow.head ?? DARK; shader.uniforms.tailGlow = glow.tail ?? DARK; shader.uniforms.beacons = glow.beacons ?? DARK_BEACONS;
    shader.uniforms.brakeGlow = glow.brake ?? UNLIT; shader.uniforms.cabinGlow = glow.cabin ?? DARK; shader.uniforms.rolling = glow.rolling ?? STILL;
    shader.vertexShader = `attribute vec2 part;\nattribute vec3 axle;\nuniform vec2 rolling;\nvarying vec2 vPart;\nvarying vec2 vRim;\n${shader.vertexShader}`
      .replace('#include <color_vertex>', '#include <color_vertex>\n\tvPart = part; vRim = vec2( 0.0 );')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
	if ( part.y > 5.5 ) {
		float turned = rolling.x / axle.x, c = cos( turned ), s = sin( turned );
		vec2 arm = transformed.yz - axle.xy;
		if ( rolling.x > 0.0 ) transformed.yz = axle.xy + vec2( c * arm.x + s * arm.y, c * arm.y - s * arm.x );
		vRim = vec2( axle.z, smoothstep( ${SPIN.map(v => v.toFixed(1)).join(', ')}, rolling.y / axle.x ) );
	}`);
    shader.fragmentShader = `uniform vec3 headGlow;\nuniform vec3 tailGlow;\nuniform vec2 beacons;\nuniform float brakeGlow;\nuniform vec3 cabinGlow;\nvarying vec2 vPart;\nvarying vec2 vRim;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `diffuseColor.rgb = mix( vec3( 1.0 ), diffuseColor.rgb, vPart.x ) * vColor.rgb;
	if ( vPart.y > 5.5 && vRim.x < 0.8 ) diffuseColor.rgb = mix( diffuseColor.rgb, ${vector(...RIM_BLUR.toArray())}, vRim.y );`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
	totalEmissiveRadiance += vPart.y > 5.5 ? vec3( 0.0 ) : vPart.y > 4.5 ? cabinGlow : vPart.y > 2.5 ? vColor.rgb * ( vPart.y > 3.5 ? beacons.y : beacons.x )
		: vPart.y > 1.5 ? tailGlow + brakeGlow * ${vector(...BRAKE_GLOW.toArray())} : vPart.y > .5 ? headGlow : vec3( 0.0 );`);
  };
  return material;
}
// A lamp's glow for bodyMaterial, set like a material's emissiveIntensity so
// DrivingController.setLights works unchanged
export function lampGlow(color, intensity) {
  const tint = new THREE.Color(color), uniform = { value: new THREE.Color() };
  const lamp = { uniform, material: { set emissiveIntensity(level) { uniform.value.copy(tint).multiplyScalar(level); } } };
  lamp.material.emissiveIntensity = intensity;
  return lamp;
}
// A driven car's wheels (see drivenWheel) by the body's own shader, for the
// spokes' blur. (`wet`, so that plainly drawn it is the body's program too:
// see surfaceKey)
export const wheelMaterial = rolling => bodyMaterial('#ffffff', { rolling }, .8, { wet: .35, lamps: .62, still: false });
// Brake lamps coming on at once and going out over a moment: `lamp` a bodyMaterial's brake uniform
export function easeBrake(lamp, on, dt) { lamp.value += ((on ? 1 : 0) - lamp.value) * Math.min(1, dt * (on ? 16 : 8)); }

// One mesh a car (see markedBody), with each model's geometry shared across the fleet
const TRAFFIC_LAMPS = { head: '#fff0c3', tail: '#a5382e' }, HEAD_GLOW = new THREE.Color('#ffe3a3'), TAIL_GLOW = new THREE.Color('#e12e18');
// (a bus lit inside, dimmer than a shop)
export const CABIN_GLOW = new THREE.Color('#ffd9a0').multiplyScalar(.36);
export function createTrafficModels() {
  const glow = { head: { value: new THREE.Color() }, tail: { value: new THREE.Color() }, cabin: { value: new THREE.Color() } };
  const templates = TRAFFIC_MODELS.map(spec => markedBody(vehicleGeometry(spec), TRAFFIC_LAMPS));
  // Shapes kept out of TRAFFIC_MODELS, by name, each made the first time one
  // is: the bus, and any added (see CityTraffic's cabs and truck)
  const named = { bus: { spec: BUS_MODEL, parts: () => busGeometry(BUS_MODEL), template: null } };
  const paints = [];
  const models = {
    add(spec, parts, more = {}) { named[spec.name] = { spec, parts, more, template: null }; },
    // (`index` a name for one of the named shapes)
    create(index, color) {
      const shape = named[index], spec = shape ? shape.spec : TRAFFIC_MODELS[index], car = new THREE.Group(), brakeLamp = { value: 0, slowing: 0 }, rolling = { value: new THREE.Vector2() };
      const paint = bodyMaterial(color, { ...glow, ...shape?.more, brake: brakeLamp, rolling }, .76, TRAFFIC_SURFACE);
      paints.push(paint); car.name = `traffic-${spec.name}`;
      const mesh = new THREE.Mesh(shape ? shape.template ??= markedBody(shape.parts(), TRAFFIC_LAMPS) : templates[index], paint);
      mesh.receiveShadow = mesh.castShadow = true; stableShadowDepth(mesh);
      // (it never moves in its car, where it stands at its shape's size)
      mesh.scale.setScalar(scaleOf(spec)); mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      car.add(mesh);
      return { car, paint, spec, brakeLamp, rolling };
    },
    // Lamps from daytime (0) to night (1); a storm runs them part way up.
    setLights(level) { glow.head.value.copy(HEAD_GLOW).multiplyScalar(.3 + 2 * level); glow.tail.value.copy(TAIL_GLOW).multiplyScalar(.25 + 1.55 * level); glow.cabin.value.copy(CABIN_GLOW).multiplyScalar(level); },
    glow,
    dispose() {
      for (const geometry of templates) geometry.dispose();
      for (const shape of Object.values(named)) shape.template?.dispose();
      for (const mat of paints) mat.dispose();
    },
  };
  models.setLights(0);
  return models;
}
