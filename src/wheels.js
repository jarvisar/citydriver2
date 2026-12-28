import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Every car's wheels, driven, in the traffic or parked: a tire and on its
// face a pale rim, five dark windows let into it between the spokes. A blank
// disc looked unfinished, and never seemed to turn.
export const TIRE = '#2b3434';
export const RIM = '#c6cabf', WINDOW = '#59635f';
const SIDES = 10, SPOKES = 5, FIFTH = Math.PI * 2 / SPOKES;
// One window's corners on a rim of radius 1, [how far out, how far round]
const CORNERS = [[.2, 0], [.77, -.44], [.77, .44]];
export const RIM_WINDOWS = Array.from({ length: SPOKES }, (_, k) => CORNERS.map(([out, turn]) => [Math.cos(k * FIFTH + turn) * out, Math.sin(k * FIFTH + turn) * out]));
// What the spokes and windows run together into as they spin (see SPIN in traffic-models.js)
export const RIM_BLUR = new THREE.Color(RIM).lerp(new THREE.Color(WINDOW), .46);

// A rim's outer face, looking along +x from the wheel's middle, its windows a
// hair proud of it. `axle` is for the body's shader: the wheel's radius, how
// far along the car it is, and how far out on the rim each corner lies.
function rimFace(radius, wheelRadius, pale) {
  const positions = [], colors = [], axles = [], light = new THREE.Color(pale), dark = new THREE.Color(WINDOW);
  const corner = (x, [y, z], color, out) => { positions.push(x, y * radius, -z * radius); colors.push(color.r, color.g, color.b); axles.push(wheelRadius, 0, out); };
  const at = i => [Math.cos(i / SIDES * Math.PI * 2), Math.sin(i / SIDES * Math.PI * 2)];
  for (let i = 0; i < SIDES; i++) { corner(0, [0, 0], light, 0); corner(0, at(i + 1), light, 1); corner(0, at(i), light, 1); }
  for (const [a, b, c] of RIM_WINDOWS) for (const p of [a, c, b]) corner(.006, p, dark, .5);
  const geometry = new THREE.BufferGeometry();
  for (const [name, values] of [['position', positions], ['color', colors], ['axle', axles]]) geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, 3));
  geometry.setIndex(Array.from({ length: positions.length / 3 }, (_, i) => i));
  geometry.computeVertexNormals();
  return geometry;
}
function painted(geometry, color) {
  geometry.deleteAttribute('uv');
  const tint = new THREE.Color(color), colors = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

// A wheel baked onto a car that never steers (the traffic's, a parked one),
// its middle at [x, z] and its tire on the ground: the tire, and the rim on
// its outer side, which the traffic's shader turns.
export function fixedWheel({ radius, width, hubRadius = radius * .52 }, x, z) {
  const side = Math.sign(x), tire = new THREE.CylinderGeometry(radius, radius, width, 10);
  // (a corner at the bottom keeps the faceted tire on the road)
  tire.rotateY(Math.PI / 2); tire.rotateZ(Math.PI / 2); tire.translate(x, radius, z);
  const rim = rimFace(hubRadius, radius, RIM);
  if (side < 0) rim.rotateY(Math.PI);
  rim.translate(x + side * (width / 2 + .006), radius, z);
  for (let i = 0; i < rim.attributes.axle.count; i++) rim.attributes.axle.setY(i, z);
  return { tire: painted(tire, TIRE), rim };
}

// The windows alone on a rim that looks along +z, for a spare on a tail
export function rimWindows(radius) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(RIM_WINDOWS.flatMap(corners => corners.flatMap(([x, y]) => [x * radius, y * radius, 0])), 3));
  geometry.computeVertexNormals();
  return geometry;
}

// A wheel that turns, in one draw: its axle along local y, a rim on either
// side, marked for the body's shader (see markedBody and wheelMaterial)
export function drivenWheel({ radius, width, hubRadius = radius * .52 }, { segments = 12, tire = TIRE, rim = RIM } = {}) {
  const tread = painted(new THREE.CylinderGeometry(radius, radius, width, segments), tire), faces = [1, -1].map(side => {
    const face = rimFace(hubRadius, radius, rim);
    return face.rotateZ(side * Math.PI / 2).translate(0, side * (width / 2 + .006), 0);
  });
  tread.setAttribute('axle', new THREE.BufferAttribute(new Float32Array(tread.attributes.position.count * 3), 3));
  const wheel = mergeGeometries([tread, ...faces]), own = tread.attributes.position.count, marks = new Float32Array(wheel.attributes.position.count * 2);
  for (let i = own; i < marks.length / 2; i++) marks[i * 2 + 1] = RIM_MARK;
  wheel.setAttribute('part', new THREE.BufferAttribute(marks, 2));
  for (const part of [tread, ...faces]) part.dispose();
  return wheel;
}
// How the body's shader knows a rim (see markedBody)
export const RIM_MARK = 6;
