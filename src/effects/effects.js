import * as THREE from 'three';
import { ROAD_LEVEL, WATER_LEVEL } from '../world/city-route.js';
import { mirrored, waterWatch } from '../surface/mirrored.js';
import { Air } from './air.js';
import { Mirror } from './mirror.js';
import { PASS, passMesh, passVertex } from './pass.js';

// What the weather and the light add for a machine with room for it, past the
// city's own materials: the city itself mirrored in wet streets and the water
// (mirror.js), and light in the rain, the snow and the mist (air.js).
//
// None of it draws the city again. Once a frame is drawn its color and depth
// are copied out of the canvas (see createFrameCopy, whose depth soft shading
// reads too): the light in the air is worked out from it and laid over it, and
// the next frame's mirrors are made of it. Each part is drawn only while the
// sky's state gives it something to do, and fades with that, so nothing comes
// or goes in a step. The overhead views and a headset have none.
//
// By the level (see EFFECTS in graphics.js): how many rows of pixels it is all
// worked out in at most, and how many steps the light in the air takes.
const ROWS = [0, 270, 540], STEPS = [0, 10, 16];
// How near the player a part of the last picture is theirs (m), and how far they may move in a frame
const OWN = 3.4, MOVED = 4;
const { smoothstep } = THREE.MathUtils;

const softShader = /* glsl */`
uniform sampler2D whole;
uniform vec2 aside;
varying vec2 vUv;
void main() { gl_FragColor = 0.25 * ( texture2D( whole, vUv + aside ) + texture2D( whole, vUv - aside ) + texture2D( whole, vUv + vec2( aside.x, - aside.y ) ) + texture2D( whole, vUv + vec2( - aside.x, aside.y ) ) ); }`;

export class Effects {
  // `frame`: the copy of the finished picture, `sun`: the one light
  constructor(renderer, frame, sun, { reducedMotion = false } = {}) {
    this.renderer = renderer; this.frame = frame; this.level = 0;
    // The last picture, as the shaders have it
    this.shared = { picture: { value: null }, depth: { value: null }, grid: { value: new THREE.Vector3(1, 1, 1) }, lensAt: { value: new THREE.Matrix4() }, lens: { value: new THREE.Vector4(1, 1, 1, 2) }, own: { value: new THREE.Vector4(0, 0, 0, 0) }, moved: { value: new THREE.Vector3() } };
    this.soft = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.soften = new THREE.ShaderMaterial({ name: 'SoftPicture', vertexShader: passVertex, fragmentShader: softShader, uniforms: { whole: { value: null }, aside: { value: new THREE.Vector2() } }, ...PASS, blending: THREE.NoBlending });
    // (a hair over the asphalt, under the pavements)
    this.street = new Mirror(this.shared, ROAD_LEVEL + .02); this.water = new Mirror(this.shared, WATER_LEVEL);
    this.air = new Air(this.shared, sun, { calm: reducedMotion });
    this.mesh = passMesh(); this.camera = new THREE.Camera(); this.size = new THREE.Vector2(); this.clear = new THREE.Color(); this.kept = {};
    // (`ready`: there is a last picture to mirror, `unmirrored`: this one had need of it and there was none)
    this.wet = 0; this.ready = this.unmirrored = this.bare = false; this.subject = null;
    this.pass = (material, target) => { this.mesh.material = material; this.renderer.setRenderTarget(target); this.renderer.render(this.mesh, this.camera); };
    this.restored = () => { this.ready = false; waterWatch.forget(); };
    renderer.domElement?.addEventListener?.('webglcontextrestored', this.restored);
  }
  // The level chosen (0 for none). What it no longer needs is freed.
  setLevel(level) {
    if (level === this.level) return;
    this.level = level; this.rest();
    if (!level) { this.soft.setSize(1, 1); for (const part of [this.street, this.water, this.air]) part.release(); }
  }
  // The sky's state, every frame (see cityState)
  // (`wet`: how much of the street's mirror shows, which comes in as the snow thins and the street gets wet.
  // The surfaces' shader must have it: see setSurfaceDetail)
  set(state) { this.wet = mirrored.drawn ? smoothstep(state.wetness, .02, .1) * (1 - smoothstep(state.snowCover, .8, .98)) : 0; this.air.set(state); }
  // Nothing to be mirrored: a view without them, or a new start
  rest() { this.ready = false; mirrored.at.value.z = mirrored.at.value.w = 0; }

  // Before the scene is drawn through a lens
  before(camera) {
    this.bare = !this.ready;
    const { shared, ready, subject } = this, water = ready && mirrored.waterSeen, street = ready && this.wet;
    mirrored.waterSeen = false;
    if (!camera.isPerspectiveCamera || !(street || water)) { mirrored.at.value.z = mirrored.at.value.w = 0; return; }
    const { x: width, y: height } = this.renderer.getDrawingBufferSize(this.size), own = shared.own.value, moved = shared.moved.value;
    mirrored.at.value.set(1 / width, 1 / height, street ? this.wet : 0, water ? 1 : 0);
    own.w = subject ? OWN : 0;
    if (subject) { moved.copy(subject.position).sub(own); if (moved.lengthSq() > MOVED * MOVED) moved.set(0, 0, 0); }
    this.begin();
    try {
      const { width: w, height: h } = this.soft;
      if (street) mirrored.street.value = this.street.draw(this.renderer, camera, w, h);
      if (water) mirrored.water.value = this.water.draw(this.renderer, camera, w, h);
    } finally { this.end(); }
  }
  // Once it is drawn, soft shading and all
  after(camera) {
    this.ready = this.unmirrored = false;
    const { frame, shared, soft, subject, air: { of: air } } = this, mirrors = this.wet || mirrored.waterSeen;
    if (!this.level || !camera.isPerspectiveCamera || !(mirrors || air.seen)) return;
    if (!frame.depth() || (mirrors && !frame.color())) return;
    const { width, height } = frame.target, step = Math.max(1, Math.ceil(height / ROWS[this.level])), w = Math.floor(width / step), h = Math.floor(height / step), p = camera.projectionMatrix.elements;
    if (soft.width !== w || soft.height !== h) soft.setSize(w, h);
    shared.picture.value = soft.texture; shared.depth.value = frame.target.depthTexture; shared.grid.value.set(w, h, step);
    shared.lensAt.value.copy(camera.matrixWorld); shared.lens.value.set(1 / p[0], 1 / p[5], camera.near, camera.far);
    if (subject) { const { x, y, z } = subject.position, own = shared.own.value; own.x = x; own.y = y; own.z = z; }
    this.begin();
    try {
      if (mirrors) {
        this.soften.uniforms.whole.value = frame.target.texture; this.soften.uniforms.aside.value.set(step / 4 / width, step / 4 / height);
        this.pass(this.soften, soft); this.ready = true; this.unmirrored = this.bare;
      }
      if (air.seen) this.air.draw(this.pass, w, h, STEPS[this.level]);
    } finally { this.end(); }
  }
  // Every program of theirs, made and drawn once behind the loading screen,
  // whatever the level: it can be chosen at any time. Asked for first, so the
  // browser can make them beside the city's.
  get passes() { return [this.soften, ...this.air.materials]; }
  compile() {
    const { renderer, mesh, camera } = this;
    this.begin();
    try {
      for (const material of this.passes) { mesh.material = material; renderer.setRenderTarget(material === this.air.materials.at(-1) ? null : this.soft); renderer.compile(mesh, camera); }
      renderer.setRenderTarget(this.soft); renderer.compile(this.street.points, camera);
    } finally { this.end(); }
  }
  warm() {
    this.air.bind(); this.begin();
    try {
      for (const material of this.passes) if (material !== this.air.materials.at(-1)) this.pass(material, this.soft);
      this.pass(this.air.materials.at(-1), null);
      for (const mirror of [this.street, this.water]) mirror.draw(this.renderer, this.camera, 1, 1);
    } finally { this.end(); }
  }
  begin() {
    const { renderer, kept } = this;
    kept.target = renderer.getRenderTarget(); kept.alpha = renderer.getClearAlpha(); renderer.getClearColor(this.clear);
    kept.xr = renderer.xr.enabled; kept.shadows = renderer.shadowMap.autoUpdate; kept.info = renderer.info.autoReset; kept.auto = renderer.autoClear;
    renderer.xr.enabled = renderer.shadowMap.autoUpdate = renderer.info.autoReset = renderer.autoClear = false; renderer.setClearColor(0, 0);
  }
  end() {
    const { renderer, kept } = this;
    renderer.setRenderTarget(kept.target); renderer.setClearColor(this.clear, kept.alpha);
    renderer.xr.enabled = kept.xr; renderer.shadowMap.autoUpdate = kept.shadows; renderer.info.autoReset = kept.info; renderer.autoClear = kept.auto;
  }
  dispose() {
    this.renderer.domElement?.removeEventListener?.('webglcontextrestored', this.restored);
    this.rest(); this.soft.dispose(); this.soften.dispose(); this.mesh.geometry.dispose();
    for (const part of [this.street, this.water, this.air]) part.dispose();
  }
}
