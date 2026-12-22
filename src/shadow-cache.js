import * as THREE from 'three';
import { shadowFrame, applyShadowFrame } from './shadows.js';
import { createDepthCopy, createShadowMap, shadowFade, shadowFadeFar } from './rendering-compat.js';
import { StaticShadows } from './world/shadow-depth.js';

// The sun's map keeps what never moves (see StaticShadows) for as long as it
// can. It is drawn `margin` bigger each way than the map the view needs (a
// share of its half width), at the view's own texels on the same grid, and
// the sun keeps the place and the turn it was fitted with while the view's
// shadows lie inside it. Each frame the static casters' depth is blitted
// back into the map and three's own pass draws only what moves. They are
// drawn again when the view's shadows leave the region, the sun turns, or a
// static caster in the region changes. The view's shadows end where they
// always did (see shadowFade), not at the region's edge, so they look as
// they did, for a map the margin's square bigger in memory (and a copy;
// its color is one byte a texel, see createShadowMap). Capping the map at
// 4,096 instead, High on a graphics card of its own had shadows a fifth
// coarser, which a play-test saw as softer edges.
export const SHADOW_MARGIN = .2;
// The sun is always moving, at the pace of the city's clock. The light holds
// its direction until the shadow of something SHADOW_OF m tall has moved part
// of a texel, then steps. Standing still, a tower's evening shadow could be
// seen to tick along the street, so the steps are small there (SUN_STEP's
// first, up to 25 redraws a second with the sun low). At DRIVING m/s and
// more nobody sees them, and they are half a texel (its second): five a
// second at most. (`still` is another first step: a phone's screen is too
// small to show the difference.) When the clock is being set and the sun runs over the sky (more than
// SUN_RUNS radians a frame) the map is fitted and drawn again every frame, as
// it was before the cache, and kept from the frame it stops.
const SHADOW_OF = 10, SUN_STEP = [.1, .5], DRIVING = 8, SUN_RUNS = 2e-3;
// The texels are laid from a place near the view, not the world's own middle:
// a turn of the light slides them under the city by their distance from it. A
// step more than this far (m) from the last such place takes a new one.
const ANCHOR_REACH = 60;
// The view's shadows needing texels this much finer or coarser than the
// map's is a new map: less is the rounding of their size, which wavered with
// every move of an overhead view and drew the map again every frame.
const TEXEL_SLACK = .01;
// A region drawn again gets what the view's own shadows need at once (what
// three's pass drew every frame before), and the rest of it this many casters
// a frame after, besides any the view has come to meanwhile. So no frame
// draws more than it did. (Nothing ahead of need while the light steps on
// again within BRISK frames: it would only be thrown away.)
const BATCH = 32, BRISK = 12;

// Whether a shadow frame (see shadowFrame) lies inside another
export function frameCovers(region, frame) {
  return frame.left >= region.left && frame.right <= region.right && frame.bottom >= region.bottom && frame.top <= region.top
    && frame.near >= region.near && frame.far <= region.far;
}
// The region round a view's frame (see shadowFrame, on a map of `viewSize`
// texels) on a map of `size` (an even number): the same texels on the same
// grid, reaching as far past the view as the extra texels go, in depth too
export function regionFrame(frame, viewSize, size, out = {}) {
  const width = frame.width / viewSize * size, height = frame.height / viewSize * size, x = (frame.left + frame.right) / 2, y = (frame.bottom + frame.top) / 2;
  const reach = Math.max(width - frame.width, height - frame.height) / 2;
  return Object.assign(out, { left: x - width / 2, right: x + width / 2, bottom: y - height / 2, top: y + height / 2,
    near: frame.near - reach, far: frame.far + reach, width, height, texel: frame.texel, view: [frame.width, frame.height] });
}
// Where `frame` lies in the map of `region`: its middle and half size, in the map's coordinates
export function fadeBox(region, frame, out = new THREE.Vector4()) {
  const width = region.right - region.left, height = region.top - region.bottom;
  return out.set(.5 + (frame.left + frame.right - region.left - region.right) / 2 / width, .5 + (frame.bottom + frame.top - region.bottom - region.top) / 2 / height,
    (frame.right - frame.left) / 2 / width, (frame.top - frame.bottom) / 2 / height);
}

const lit = new THREE.Vector3(), viewProjection = new THREE.Matrix4(), viewFrustum = new THREE.Frustum(), gateGeometry = new THREE.BufferGeometry(), NONE = [];
gateGeometry.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
gateGeometry.setDrawRange(1, Infinity);

// `place()` puts the sun where it follows the view, `toSun` is its direction.
// Without `enabled` or a depth copy (or once the copy fails) it fits as
// fitSunShadow does and three draws every caster each frame. The gate, the
// redraws through three's own pass from inside it and the narrowed frustum
// lean on r186's shadow pass: the copy is made only for that version (see
// createDepthCopy).
export class ShadowCache {
  constructor(renderer, scene, sun, { place, toSun, enabled = true, margin = SHADOW_MARGIN, still = SUN_STEP[0], copy = enabled ? createDepthCopy(renderer) : null }) {
    Object.assign(this, { renderer, scene, sun, place, toSun, margin, still, copy, enabled: Boolean(copy) });
    this.statics = StaticShadows.of(scene); this.statics.frustum = this.regionFrustum = new THREE.Frustum();
    // (the map the view needs, the level's: see setMapSize)
    this.viewSize = sun.shadow.mapSize.clone();
    this.needed = new THREE.Box3(); this.view = {}; this.region = {};
    this.heading = toSun.clone().normalize(); this.anchor = new THREE.Vector3();
    // (how fast the player is going, m/s: set by whoever fits; the frames since the light last stepped, and between the two steps before)
    this.speed = 0; this.since = 0; this.between = Infinity;
    this.failed = false; this.roomy = true; this.fitted = false; this.drawn = false; this.turning = false; this.origin = 0; this.size = 0;
    // (counted for the kits)
    this.fits = 0; this.redraws = 0; this.fills = 0;
    this.casters = []; this.pending = []; this.root = new THREE.Object3D(); this.lights = [sun];
    this.collect = object => { if (this.statics.held(object)) this.casters.push(object); };
    // The first thing the sun's pass comes to, once it has cleared the map
    // and before it draws a caster: the static depth goes in there. It has no
    // corners to draw (and draws from past its end), and no other view sees it.
    const gate = this.gate = new THREE.Mesh(gateGeometry, new THREE.MeshBasicMaterial({ fog: false, colorWrite: false }));
    gate.name = 'shadow-cache'; gate.castShadow = true; gate.matrixAutoUpdate = false;
    gate.customDepthMaterial = new THREE.MeshDepthMaterial({ colorWrite: false });
    gate.intersectsFrustum = frustum => frustum === sun.shadow.getFrustum();
    gate.onBeforeShadow = (renderer, object, camera) => { this.statics.showUnseen(); this.beforeCasters(camera); };
    this.statics.gated = true;
    this.keepFirst();
  }
  get live() { return this.enabled && !this.failed && this.roomy; }
  keepFirst() {
    const { scene, gate } = this;
    if (scene.children[0] === gate) return;
    gate.removeFromParent(); scene.add(gate); scene.children.unshift(scene.children.pop());
  }
  // The quality level's map size; the sun's map is this, or the region's
  setMapSize(size) { this.viewSize.set(size, size); this.sizeMap(); }
  sizeMap() {
    const shadow = this.sun.shadow, wide = Math.ceil(this.viewSize.x * (1 + this.margin) / 2) * 2;
    // (a map past the largest texture has no room for the margin: as without the cache)
    this.roomy = wide <= (this.renderer.capabilities?.maxTextureSize ?? Infinity);
    const size = this.live ? wide : this.viewSize.x;
    if (shadow.mapSize.x === size) return;
    // (a new size only takes effect once the old map is released; its color is one byte: see createShadowMap)
    shadow.mapSize.set(size, size); shadow.map?.dispose(); shadow.map = createShadowMap(this.renderer, size);
    // (drawn once even in the afterglow, when no shadows are: bound before it has been, nothing lit is drawn at all)
    if (this.renderer.shadowMap) this.renderer.shadowMap.needsUpdate = true;
  }
  // The sun's shadow fitted to what a view needs: `measure(box)` fills that
  // in the light's frame (see shadowBounds). Returns a texel's size in meters.
  fit(measure, origin = 0) {
    const { sun, statics } = this;
    this.keepFirst(); this.sizeMap();
    if (!this.live) {
      statics.cached = false; shadowFade.set(0, 0, 0, 0);
      this.place();
      return applyShadowFrame(sun, shadowFrame(sun, measure(this.needed), origin, this.view));
    }
    statics.cached = true;
    let refit = !this.fitted || origin !== this.origin || sun.shadow.mapSize.x !== this.size;
    // (how far the shadows' tips have moved since the light was last placed, and how fast the sun is going)
    this.turning = !refit && this.heading.angleTo(this.toSun) > SUN_RUNS;
    this.heading.copy(this.toSun).normalize();
    const least = this.still + (SUN_STEP[1] - this.still) * Math.min(1, this.speed / DRIVING);
    const step = !refit && this.tipShift(lit.subVectors(sun.position, sun.target.position)) > least * this.region.texel;
    this.since++;
    if (step) { this.between = this.since; this.since = 0; }
    if (this.turning || step) {
      refit = true;
      if (Math.hypot(this.anchor.x - sun.target.position.x, this.anchor.z - sun.target.position.z) > ANCHOR_REACH) this.anchor.copy(sun.target.position).setZ(sun.target.position.z - origin);
    }
    if (!refit) {
      shadowFrame(sun, measure(this.needed), origin, this.view, this.viewSize, this.anchor);
      // (and at the view's texels, which change with its reach)
      const [width, height] = this.region.view;
      refit = !frameCovers(this.region, this.view) || Math.abs(this.view.width / width - 1) > TEXEL_SLACK || Math.abs(this.view.height / height - 1) > TEXEL_SLACK;
    }
    if (refit) {
      this.place();
      shadowFrame(sun, measure(this.needed), origin, this.view, this.viewSize, this.anchor);
      applyShadowFrame(sun, regionFrame(this.view, this.viewSize.x, sun.shadow.mapSize.x, this.region));
      sun.shadow.updateMatrices(sun); this.regionFrustum.copy(sun.shadow.getFrustum());
      this.fitted = true; this.drawn = false; this.origin = origin; this.size = sun.shadow.mapSize.x; this.fits++;
    }
    fadeBox(this.region, this.view, shadowFade);
    shadowFadeFar.value = (this.view.far - this.region.near) / (this.region.far - this.region.near);
    return this.region.texel;
  }
  // How far the shadow's tip of something SHADOW_OF m tall is between a light from `held` and from the sun's place now (m)
  tipShift(held) {
    const to = this.toSun;
    return SHADOW_OF * Math.hypot(held.x / held.y - to.x / to.y, held.z / held.y - to.z / to.y);
  }
  // (the gate's turn in the sun's pass)
  beforeCasters(camera) {
    const { statics, casters, pending, copy } = this, map = this.sun.shadow.map;
    // (nothing is drawn into a lost context, and that is no failure of the copy: the restored one starts afresh)
    if (!statics.cached || !map || this.renderer.getContext?.()?.isContextLost?.()) return;
    const ready = copy.prepare(map), view = this.viewFrustum();
    if (ready === 'kept' && this.drawn && !statics.dirty) {
      // (all of it while the region is being filled in, else only where the
      // view's shadows are, a couple of texels over for the filter: the rest
      // of the map fades out, see shadowFade)
      const { x, y, z, w } = shadowFade;
      if (pending.length ? copy.restore() : copy.restore(Math.max(0, Math.floor((x - z) * map.width) - 2), Math.max(0, Math.floor((y - w) * map.height) - 2),
        Math.min(map.width, Math.ceil((x + z) * map.width) + 2), Math.min(map.height, Math.ceil((y + w) * map.height) + 2))) {
        if (!pending.length) return this.narrow(view);
        // (the rest of the region a batch at a time, and at once what of it the view has come to: see BATCH)
        let kept = 0, budget = Math.max(this.between, this.since) < BRISK ? 0 : BATCH;
        for (const mesh of pending) if (mesh.intersectsFrustum(view) || budget-- > 0) casters.push(mesh); else pending[kept++] = mesh;
        pending.length = kept;
        // (nothing to add this frame: saving what was just restored is a whole map copied for nothing)
        if (!casters.length) return this.narrow(view);
        copy.drawOver(() => this.draw(camera));
        this.fills++;
        if (copy.save()) return this.narrow(view);
      }
    } else if (ready && this.turning) {
      // (what the view needs, as every frame before the cache, and nothing kept while the sun is still turning)
      this.gather(view); pending.length = 0;
      this.draw(camera);
      return this.narrow(view);
    } else if (ready) {
      this.gather(view);
      this.draw(camera);
      if (copy.save()) { this.drawn = true; statics.dirty = false; this.redraws++; return this.narrow(view); }
    }
    // (all of them are in the map this time, and three draws them from the next)
    this.failed = true; pending.length = casters.length = 0;
    this.gather(null); this.draw(camera);
    statics.cached = false;
  }
  // Every static caster the sun can see into `casters`, or those the
  // view's shadows need, the rest of the region going into `pending`
  gather(view) {
    const { casters, pending } = this, region = this.sun.shadow.getFrustum();
    pending.length = 0;
    this.scene.traverseVisible(this.collect);
    if (!view) return;
    let kept = 0;
    for (const mesh of casters) {
      if (!mesh.frustumCulled || mesh.intersectsFrustum(view)) casters[kept++] = mesh;
      else if (mesh.intersectsFrustum(region)) pending.push(mesh);
    }
    casters.length = kept;
  }
  // Where the view's shadows are in the map: the frustum three's pass would
  // have had, fitted to the view alone
  viewFrustum() {
    const { view } = this;
    viewProjection.makeOrthographic(view.left, view.right, view.top, view.bottom, view.near, view.far);
    return viewFrustum.setFromProjectionMatrix(viewProjection.multiply(this.sun.shadow.camera.matrixWorldInverse));
  }
  // What moves is drawn only there, the rest of the map being faded out (see
  // shadowFade). Three's pass tests casters against this very frustum, which
  // the next pass, the culler and the fit set to the region's again.
  narrow(view) { this.sun.shadow.getFrustum().copy(view); }
  // `casters` through three's own pass, into the map
  draw(camera) {
    const { statics, root, casters } = this;
    root.children = casters; statics.drawing = true;
    try { this.renderer.shadowMap.render(this.lights, root, camera); }
    finally { statics.drawing = false; root.children = NONE; casters.length = 0; }
  }
}
