import { pressOnRelease } from './touch-stick.js';

// How the touch controls are laid out, from the pause menu's Controls page:
// which thumb steers, and how big the buttons are. hud.css reads both from
// the page, and TouchStick asks which side of the scene drives.
const KEY = 'citydriver-touch', SIZES = { small: .85, medium: 1, large: 1.18 };

export function setupTouchLayout(storage, app = document.querySelector('#app')) {
  let layout = { swapped: false, size: 'medium' };
  try {
    const saved = JSON.parse(storage?.getItem(KEY) ?? 'null');
    if (saved && typeof saved === 'object') layout = { swapped: saved.swapped === true, size: Object.hasOwn(SIZES, saved.size) ? saved.size : 'medium' };
  } catch { /* Storage is optional. */ }
  const sizes = [...document.querySelectorAll('[data-button-size]')];
  function apply() {
    app.dataset.swapped = String(layout.swapped);
    app.style.setProperty('--button-size', String(SIZES[layout.size]));
    for (const button of sizes) button.setAttribute('aria-checked', String(button.dataset.buttonSize === layout.size));
  }
  function change(next) {
    layout = { ...layout, ...next }; apply();
    try { storage?.setItem(KEY, JSON.stringify(layout)); } catch { /* Kept for this visit. */ }
  }
  for (const button of sizes) pressOnRelease(button, () => change({ size: button.dataset.buttonSize }), { keepFocus: true });
  apply();
  return { get swapped() { return layout.swapped; }, swap: () => change({ swapped: !layout.swapped }) };
}
