import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bodyMaterial, bodyProfile, heightAt, lampGlow, markedBody, vehicleGeometry, wheelMaterial, WHEEL } from './traffic-models.js';
import { drivenWheel } from './wheels.js';
import { stableShadowDepth } from './world/shadow-depth.js';
import { exoticGeometry } from './exotic-model.js';
import { modeled } from './vehicle-scale.js';

// A taxi's checkers run along its doors in two rows of squares, clear of the
// wheel arches and under the shoulder (heights before the shape's drop).
export function taxiChequers(shape) {
  const { body, bottom, top } = bodyProfile(shape);
  const size = .13, high = heightAt(top, 0) - body.shoulder[1] - .03, low = high - 2 * size;
  let reach = 0;
  while (heightAt(bottom, reach + .01) < low - .03 && heightAt(bottom, -reach - .01) < low - .03) reach += .01;
  const count = Math.floor((2 * reach - .1) / size);
  return { size, low, count, start: -count * size / 2 };
}

// A cab's roof sign on a slim black foot, centered on the roof, and the
// checkers, thin plates so the paint shows between them. The garage's cabs
// and the traffic's share them.
const SIGN = [.9, .3, .34];
function cabTrim(built, roof) {
  const shape = modeled(built), boxAt = (size, [x, y, z]) => new THREE.BoxGeometry(...size).translate(x, y, z);
  const signY = roof.y + .04 + SIGN[1] / 2;
  const { size, low, count, start } = taxiChequers(shape), drop = shape.drop ?? 0;
  const plates = [boxAt([SIGN[0] + .04, .04, SIGN[2] + .04], [0, roof.y + .02, roof.z])];
  for (const side of [-1, 1]) for (let i = 0; i < count; i++) {
    plates.push(boxAt([.012, size, size], [side * (shape.width / 2 + .006), low + size * (i % 2 + .5) - drop, start + size * (i + .5)]));
  }
  const chequers = mergeGeometries(plates);
  plates.forEach(g => g.dispose());
  return { sign: boxAt(SIGN, [0, signY, roof.z]), signY, chequers };
}

// TAXI in bars across both faces of a sign at `signY`: the traffic's cabs
// can't have the garage's lettering, a texture. Each letter is the same
// either way round, so the far face only needs them in the other order.
function signLetters(roof, signY) {
  const h = .15, w = .032, wide = .1, gap = .045, bars = [];
  const bar = (x, y, across, high, tilt, z) => bars.push(new THREE.BoxGeometry(across, high, .012).rotateZ(tilt).translate(x, y, z));
  for (const side of [-1, 1]) {
    const z = roof.z + side * (SIGN[2] / 2 + .004);
    [...'TAXI'].forEach((letter, i) => {
      const x = side * (i - 1.5) * (wide + gap), y = signY, half = (wide - w) / 2, lean = Math.atan2(half, h), leg = Math.hypot(half, h);
      if (letter === 'T') { bar(x, y + (h - w) / 2, wide, w, 0, z); bar(x, y - w / 2, w, h - w, 0, z); }
      else if (letter === 'I') bar(x, y, w, h, 0, z);
      else if (letter === 'A') { bar(x - half / 2, y, w, leg, -lean, z); bar(x + half / 2, y, w, leg, lean, z); bar(x, y - h * .18, wide * .5, w * .8, 0, z); }
      else { const cross = Math.atan2(2 * half, h), long = Math.hypot(2 * half, h); bar(x, y, w, long, -cross, z); bar(x, y, w, long, cross, z); }
    });
  }
  const letters = mergeGeometries(bars);
  bars.forEach(g => g.dispose());
  return letters;
}

// A road car's parts with the checkers and the sign on them, the sign lit as
// a headlamp so it glows after dark (`letters`: TAXI on it in bars)
function cabParts(shape, parts, letters = false) {
  const { sign, signY, chequers } = cabTrim(shape, parts.roof);
  const tint = (geometry, color) => {
    geometry.deleteAttribute('uv');
    const c = new THREE.Color(color), colors = new Float32Array(geometry.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
  };
  sign.deleteAttribute('uv');
  const join = (geometry, ...more) => { const joined = mergeGeometries([geometry, ...more]); for (const each of [geometry, ...more]) each.dispose(); return joined; };
  return { ...parts, signY, details: join(parts.details, tint(chequers, '#242925'), ...(letters ? [tint(signLetters(parts.roof, signY), '#222820')] : [])), headlights: join(parts.headlights, sign) };
}
// A cab in the traffic, in one draw (see createTrafficModels)
export const cabGeometry = shape => cabParts(shape, vehicleGeometry(shape), true);

// A cab's lettering on both faces of its sign, which brightens with the lit
// box it is on after dark: `light` as one of a model's nightLights
export function signFaces(canvas, geometry) {
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map }), mesh = new THREE.Mesh(geometry, material); mesh.name = 'taxi-sign-faces';
  return {
    mesh, light: { material: { set emissiveIntensity(level) { material.color.setScalar(level); } }, day: 1, night: 1.8 },
    dispose() { map.dispose(); material.dispose(); geometry.dispose(); },
  };
}

// Road cars share traffic's bodywork. The Exotic brings its own shell, with
// the same paint, lamps and loose wheels so they can steer and spin.
export function createShapeCar(entry) {
  const built = entry.shape.name === 'exotic' ? exoticGeometry(WHEEL) : vehicleGeometry(entry.shape, { separateWheels: true });
  const parts = entry.taxi ? cabParts(entry.shape, built) : built, { wheels: placements, roof, signY } = parts;
  // One draw for the body and one per wheel (see markedBody, drivenWheel)
  const head = lampGlow('#e9cc84', .24), tail = lampGlow('#b8220d', .1), brakeLamp = { value: 0 }, rolling = { value: new THREE.Vector2() };
  const paint = bodyMaterial(entry.paint, { head: head.uniform, tail: tail.uniform, brake: brakeLamp }), wheelPaint = wheelMaterial(rolling);
  const nightLights = [{ material: head.material, day: .24, night: 2.2 }, { material: tail.material, day: .1, night: 2.5 }];
  const car = new THREE.Group(); car.name = `car-${entry.shape.name}`;
  const body = new THREE.Group(); car.add(body);
  let taxiFaces = null;
  if (entry.taxi && globalThis.document) {
    const canvas = document.createElement('canvas'); canvas.width = 160; canvas.height = 52;
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff0b6'; ctx.fillRect(0, 0, 160, 52);
    ctx.fillStyle = '#222820'; ctx.font = 'bold 40px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('TAXI', 80, 41);
    const faces = [-1, 1].map(side => {
      const face = new THREE.PlaneGeometry(SIGN[0] - .06, SIGN[1] - .04);
      if (side < 0) face.rotateY(Math.PI);
      return face.translate(0, signY, roof.z + side * (SIGN[2] / 2 + .006));
    });
    taxiFaces = signFaces(canvas, mergeGeometries(faces)); faces.forEach(g => g.dispose());
    body.add(taxiFaces.mesh); nightLights.push(taxiFaces.light);
  }
  const shellGeometry = markedBody(parts, { head: '#fff5cf', tail: '#8e3328' });
  const shell = new THREE.Mesh(shellGeometry, paint);
  shell.castShadow = true; shell.receiveShadow = true; body.add(shell);
  const wheelShape = drivenWheel(WHEEL);
  const wheels = placements.map(({ x, y, z, front: steered }) => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, z); car.add(pivot);
    const wheel = new THREE.Mesh(wheelShape, wheelPaint); wheel.rotation.z = Math.PI / 2; wheel.castShadow = true; pivot.add(wheel);
    // (the controller spins wheels for the wagon's tire; these turn at their own size)
    return { pivot, wheel, front: steered, spinRatio: .48 / WHEEL.radius };
  });
  car.traverse(stableShadowDepth);
  return {
    car, body, wheels, nightLights, brakeLamp, rolling,
    // A chosen car keeps its own paint and kit.
    applyTrim() {},
    paintCar(color) { paint.color.set(color || entry.paint); },
    disposeModel() {
      taxiFaces?.dispose(); shellGeometry.dispose(); wheelShape.dispose();
      for (const material of [paint, wheelPaint]) material.dispose();
    },
  };
}
