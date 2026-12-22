import * as THREE from 'three';

// Three.js renders every shadow caster with one shared MeshDepthMaterial, so a
// scene that mixes plain meshes, instanced meshes and per-instance colors
// re-derives that material's program on nearly every shadow draw call. Handing
// each signature its own material lets the renderer keep a cached program.
// The renderer still overwrites side, alphaTest and the maps from the caster's
// own material before drawing, so each variant only has to agree on those.
// Instanced walkers also carry a per-instance morph texture, which is part of
// the program too.
//
// PCF shadows sample the map's depth attachment and never read its color, so
// the depth pass skips color writes entirely.
const shadowSide = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
const depthMaterials = new Map();

function depthMaterial(object, material) {
  const side = material.shadowSide ?? shadowSide[material.side] ?? THREE.BackSide;
  const kind = object.isInstancedMesh ? (object.instanceColor ? 'instanced-colored' : 'instanced') + (object.morphTexture ? '-morphed' : '') : 'mesh';
  const morphs = object.geometry.morphAttributes.position?.length ?? 0;
  const key = `${kind}/${side}/${morphs}`;
  let depth = depthMaterials.get(key);
  if (!depth) {
    depth = new THREE.MeshDepthMaterial({ side, colorWrite: false });
    depth.name = `shadow-depth-${key}`;
    depthMaterials.set(key, depth);
  }
  return depth;
}

// Materials that make the renderer clone a depth variant of its own (cutouts,
// displacement, clipped shadows) keep the stock path.
const needsOwnVariant = material => Boolean(material.displacementMap && material.displacementScale !== 0)
  || Boolean(material.alphaMap && material.alphaTest > 0) || Boolean(material.map && material.alphaTest > 0)
  || material.alphaToCoverage === true || (material.clipShadows && material.clippingPlanes?.length);

export function stableShadowDepth(object) {
  if (!object.isMesh || !object.castShadow || object.customDepthMaterial) return;
  const material = object.material;
  if (Array.isArray(material) || needsOwnVariant(material)) return;
  object.customDepthMaterial = depthMaterial(object, material);
}

// The casters that never move: the city's buildings, furniture and walls.
// While a cache keeps their depth (see ShadowCache) three's own shadow pass
// leaves them out, castShadow reading false, and only the cache's redraws
// draw them. What castShadow is set to is kept, and read back otherwise.
// `changed` says one has changed (a sphere round it, or null for anywhere):
// the cache draws them again if it lies in the region it holds.
const holders = new WeakMap();
export class StaticShadows {
  static of(scene) { return scene.userData.staticShadows ??= new StaticShadows(); }
  constructor() { this.cached = false; this.drawing = false; this.dirty = true; this.frustum = null; this.gated = false; this.unseen = []; }
  hold(mesh) {
    if (holders.has(mesh)) return;
    holders.set(mesh, this);
    const shadows = this;
    let casts = mesh.castShadow;
    Object.defineProperty(mesh, 'castShadow', { configurable: true, enumerable: true,
      get() { return casts && (shadows.drawing || !shadows.cached); },
      set(value) { if (value !== casts) { casts = value; shadows.changed(); } } });
  }
  held(object) { return holders.get(object) === this; }
  // Groups the lens can't see but the sun can are hidden (`unseen`) while the
  // renderer gathers what the view draws, and shown again as the sun's pass
  // begins. Only a ShadowCache's gate does that (`gated`).
  showUnseen(shown = true) { for (const object of this.unseen) object.visible = shown; }
  changed(sphere = null) {
    if (!sphere || !this.frustum || this.frustum.intersectsSphere(sphere)) this.dirty = true;
  }
}
// (a static mesh's instances or corners moved: a knocked lamp loses its
// shadow at once, and one put back 150 m off is nothing the map holds. An
// instanced mesh's bounds are its instances' as last culled, which take in
// the one just moved; not culled yet, anywhere counts.)
const moved = new THREE.Sphere();
export function shadowChanged(mesh) {
  const bounds = mesh.isInstancedMesh ? mesh.boundingSphere : mesh.geometry?.boundingSphere;
  holders.get(mesh)?.changed(bounds ? moved.copy(bounds).applyMatrix4(mesh.matrixWorld) : null);
}
