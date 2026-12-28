import * as THREE from 'three';

// What is drawn over a whole picture: one triangle past its edges
export const PASS = { depthTest: false, depthWrite: false, toneMapped: false, fog: false };
export const passVertex = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;
export function passMesh() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
  const mesh = new THREE.Mesh(geometry); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
  return mesh;
}
