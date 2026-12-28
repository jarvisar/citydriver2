// Soft shading is off on most devices (see Graphics). Keep its code, shaders and
// render targets out of their startup path, and release its GPU resources when
// it is switched off.
export class AmbientOcclusion {
  constructor(renderer, scene, camera, { frame = null, onReady = () => {}, onFail = () => {}, load = () => import('./ambient-occlusion-pass.js') } = {}) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    this.frame = frame; this.onReady = onReady; this.onFail = onFail; this.load = load; this.quality = 'high';
    this._enabled = false; this.effect = null; this.ready = null; this.disposed = false; this.failed = false;
  }
  get enabled() { return this._enabled; }
  set enabled(value) {
    if (value === this._enabled) return;
    this._enabled = value; this.failed = false;
    if (!value) { this.effect?.dispose(); this.effect = null; }
  }
  setQuality(quality) { this.quality = quality; this.effect?.setQuality(quality); }
  // Load it, if it is on. The promise settles once it is ready (and drawn: see onReady).
  prepare() {
    if (!this.enabled || this.effect || this.failed || this.disposed) return null;
    this.ready ??= this.load().then(({ AmbientOcclusion: Effect }) => {
      if (this.disposed || !this.enabled) return;
      this.effect = new Effect(this.renderer, this.scene, this.camera, this.frame);
      this.effect.setQuality(this.quality);
      this.onReady();
    }).catch(error => {
      this.effect?.dispose(); this.effect = null;
      this.failed = true;
      console.warn('Soft shading could not load; continuing with standard lighting.', error);
      // (so the switch stops saying it is on: see Graphics.failAmbientOcclusion)
      this.onFail();
    }).finally(() => { this.ready = null; });
    return this.ready;
  }
  render(camera) {
    if (this.disposed) return;
    this.camera = camera; this.frame?.renew();
    if (this.enabled && this.effect) this.effect.render(camera);
    else {
      this.renderer.render(this.scene, camera);
      if (this.enabled) this.prepare();
    }
  }
  dispose() { this.disposed = true; this.effect?.dispose(); this.effect = null; }
}
