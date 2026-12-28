// Keeps the screen on during a drive. A phone or tablet played with a
// controller is never touched, so it would dim and lock.
export class WakeLock {
  constructor(source = globalThis.navigator?.wakeLock) { this.source = source; this.wanted = false; this.lock = null; this.asking = false; }
  // Asked every frame. The browser takes the lock back whenever the page is
  // hidden, which also pauses the drive, so the next drive asks again.
  // A refusal (low battery) stands until then.
  update(driving) {
    if (driving === this.wanted) return;
    this.wanted = driving;
    if (driving) this.request(); else this.release();
  }
  async request() {
    if (!this.source || this.lock || this.asking) return;
    this.asking = true;
    try {
      const lock = await this.source.request('screen');
      lock.addEventListener('release', () => { if (this.lock === lock) this.lock = null; });
      this.lock = lock;
    } catch { /* The screen may dim, as it would without this. */ }
    this.asking = false;
    if (!this.wanted) this.release();
  }
  release() { const { lock } = this; this.lock = null; lock?.release().catch(() => {}); }
}
