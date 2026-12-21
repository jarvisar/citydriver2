// Stands in for the browser's pointer lock in a test page (page.addInitScript).
// The real one takes the computer's own cursor in full Chrome, even headless.
export function standInPointerLock() {
  let element = null;
  const changed = () => document.dispatchEvent(new Event('pointerlockchange'));
  Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => element });
  // (reading the option is how the page tells that raw input is supported)
  Element.prototype.requestPointerLock = function (options) { void options?.unadjustedMovement; element = this; queueMicrotask(changed); return Promise.resolve(); };
  Document.prototype.exitPointerLock = function () { element = null; queueMicrotask(changed); };
}
