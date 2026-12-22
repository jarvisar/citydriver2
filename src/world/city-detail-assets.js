import * as THREE from 'three';
import { Parts } from './city-assets.js';
import { compactGeometry } from './compact-geometry.js';

// Clipped foliage still has a broad top, but its shoulders taper instead of
// meeting in the sharp right angles of a concrete wall. Twenty shared faces.
const hedgeProfile = new THREE.Shape();
hedgeProfile.moveTo(-.5, 0); hedgeProfile.lineTo(.5, 0);
hedgeProfile.lineTo(.5, .73); hedgeProfile.lineTo(.32, 1);
hedgeProfile.lineTo(-.32, 1); hedgeProfile.lineTo(-.5, .73); hedgeProfile.closePath();
export const clippedHedge = new THREE.ExtrudeGeometry(hedgeProfile, { depth: 1, steps: 1, bevelEnabled: false });
clippedHedge.translate(0, 0, -.5); clippedHedge.rotateY(Math.PI / 2);
compactGeometry(clippedHedge);

export function buildHedge(bodies, x, y, s, width, height, depth, colour, yaw) {
  // Bake into the existing body surface. A separate hedge instance batch on
  // every garden chunk costs more draws than these twenty faces are worth.
  const p = clippedHedge.attributes.position, indices = clippedHedge.index;
  const cos = Math.cos(yaw), sin = Math.sin(yaw), triangle = new Array(9);
  for (let i = 0; i < indices.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const j = indices.getX(i + k), u = p.getX(j) * width, v = p.getZ(j) * depth;
      triangle[k * 3] = x + cos * u + sin * v;
      triangle[k * 3 + 1] = y + p.getY(j) * height;
      triangle[k * 3 + 2] = -s - sin * u + cos * v;
    }
    bodies.face(...triangle, colour);
  }
}

// Shared, static templates: modest facets for recognizable silhouettes, with
// trim baked into the same instance instead of separate meshes per detail.
const dark = '#354e58';
const cylinder = new THREE.CylinderGeometry(1, 1, 1, 12);
export const signalLens = new THREE.CircleGeometry(1, 12);

export function round(c, x, y, s, w, h, d, color, axis = 'y', kind = 'solid', yaw = 0) {
  const scale = axis === 'x' ? [h / 2, w, d / 2] : axis === 'z' ? [h / 2, d, w / 2] : [w / 2, h, d / 2];
  c.item(`detail-round-${kind}`, cylinder, c.materials[kind], [x, y, -s], scale, color,
    yaw + (axis === 'z' ? Math.PI / 2 : 0), axis === 'y' ? 0 : Math.PI / 2);
}

function clockGeometry() {
  const p = new Parts();
  // Inlaid markings share one surface with the dial. Stacked planes only a few
  // millimeters apart flicker as depth precision falls off down the street.
  p.add(new THREE.RingGeometry(.89, 1, 24), [0, 0, .05], '#577e77');
  const dial = new THREE.Shape(Array.from({ length: 24 }, (_, i) => {
    const a = i / 24 * Math.PI * 2; return new THREE.Vector2(Math.cos(a) * .89, Math.sin(a) * .89);
  }));
  const inlay = points => {
    const vertices = points.map(([x, y]) => new THREE.Vector2(x, y));
    dial.holes.push(new THREE.Path(vertices));
    p.add(new THREE.ShapeGeometry(new THREE.Shape(vertices)), [0, 0, .05], dark);
  };
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2, h = (i % 3 ? .09 : .15) / 2;
    inlay([[-.0225, .75 - h], [.0225, .75 - h], [.0225, .75 + h], [-.0225, .75 + h]]
      .map(([x, y]) => [x * Math.cos(a) + y * Math.sin(a), -x * Math.sin(a) + y * Math.cos(a)]));
  }
  p.add(new THREE.ShapeGeometry(dial), [0, 0, .05], '#f5e9bf');
  return p.finish();
}
export const clockFace = clockGeometry();
// The hands are drawn on the dial by its material, not laid over it, and
// every clock in the city tells the same time (see cityState's hour)
const hands = { value: new THREE.Vector4(0, 1, 0, 1) };
export function setClocks(hour) {
  const minute = hour % 1 * Math.PI * 2, slow = hour / 12 * Math.PI * 2;
  hands.value.set(Math.sin(slow), Math.cos(slow), Math.sin(minute), Math.cos(minute));
}
export function createClockMaterial() {
  const material = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, toneMapped: false }), ink = new THREE.Color(dark);
  material.onBeforeCompile = shader => {
    shader.uniforms.clockHands = hands;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vDial;').replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvDial = position.xy;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
uniform vec4 clockHands;
varying vec2 vDial;
float clockHand( vec2 way, float reach, float width ) {
	float along = dot( vDial, way ), across = abs( dot( vDial, vec2( way.y, - way.x ) ) ), soft = max( fwidth( vDial.x ) + fwidth( vDial.y ), 1e-4 ) * .5;
	return ( 1. - smoothstep( width - soft, width + soft, across ) ) * ( 1. - smoothstep( reach - soft, reach + soft, along ) ) * smoothstep( - .1 - soft, - .1 + soft, along );
}`).replace('#include <color_fragment>', `#include <color_fragment>
	diffuseColor.rgb = mix( diffuseColor.rgb, vec3( ${ink.r.toFixed(4)}, ${ink.g.toFixed(4)}, ${ink.b.toFixed(4)} ), max( clockHand( clockHands.xy, .42, .055 ), clockHand( clockHands.zw, .64, .036 ) ) );`);
  };
  material.customProgramCacheKey = () => 'city-clock';
  return material;
}
export function clock(c, x, y, s, diameter, yaw = 0) {
  c.item('detail-clock', clockFace, c.materials.clock, [x, y, -s], [diameter / 2, diameter / 2, 1], '#ffffff', yaw);
}
