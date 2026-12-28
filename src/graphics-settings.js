import { EFFECTS, VIEW_DISTANCES } from './graphics.js';
import { $ } from './hud-dom.js';
import { mirrored } from './surface/mirrored.js';
import { frameRates } from './timing.js';
import { pressOnRelease } from './touch-stick.js';
import { rangeText } from './units.js';

const viewText = meters => meters >= VIEW_DISTANCES.at(-1) ? 'Whole city' : rangeText(meters);

// The pause menu's Graphics panel. `refresh` shows what is in use.
export function setupGraphicsSettings(graphics, renderer, { game, toast, toggleSoftShading }) {
  const levels = [...document.querySelectorAll('[data-quality]')];
  const toggle = $('graphics-toggle'), panel = $('graphics-settings');
  const softShading = $('soft-shading'), status = $('graphics-status');
  const pixelDensity = $('pixel-density'), pixelDensityValue = $('pixel-density-value');
  const frameCap = $('frame-cap'), frameCapValue = $('frame-cap-value');
  const viewDistance = $('view-distance'), viewDistanceValue = $('view-distance-value');
  const effects = $('effects'), effectsValue = $('effects-value');
  // The frame rate slider's stops: Auto, then the rates this display shows
  // evenly, slowest first (see frameRates), with the one in use if it is
  // none of those. Until the display's rate is measured, a chosen rate is
  // its own stop.
  function frameStops() {
    const display = graphics.display, choice = graphics.capChoice;
    if (!display) return choice === null ? [null] : [null, { every: null, fps: choice }];
    const stops = frameRates(display);
    if (choice !== null && !stops.some(stop => stop.every === graphics.every)) stops.push({ every: graphics.every, fps: display / graphics.every });
    return [null, ...stops.sort((a, b) => a.fps - b.fps)];
  }
  // What the slider says: the frames a second drawn, with Auto before it when Auto chose them (see Graphics.pace)
  function frameRateText() {
    const choice = graphics.capChoice, rate = graphics.frameRate;
    if (choice === null) return rate ? `Auto · ${Math.round(rate)} fps` : 'Auto';
    return rate ? `${Math.round(rate)} fps` : choice ? `${choice} fps` : 'Display rate';
  }
  function refresh(settings = graphics.settings) {
    for (const button of levels) button.setAttribute('aria-checked', String(button.dataset.quality === graphics.mode));
    softShading.setAttribute('aria-pressed', String(settings.ambientOcclusion));
    // (what is drawn, of the display's own pixels, on each side)
    const densityPercent = Math.round(Math.min(1, renderer.getPixelRatio() / (window.devicePixelRatio || 1)) * 100);
    $('graphics-summary').textContent = `${graphics.auto ? 'Auto' : settings.label} · ${densityPercent}%`;
    pixelDensity.value = String(densityPercent);
    pixelDensity.style.setProperty('--control-level', `${Math.max(0, densityPercent - 50) * 2}%`);
    pixelDensityValue.textContent = `${settings.customDensity ? '' : 'Auto · '}${densityPercent}%${densityPercent === 100 ? ' · Native' : ''}`;
    pixelDensity.setAttribute('aria-valuetext', `${settings.customDensity ? '' : 'Auto, '}${densityPercent}% of native resolution`);
    const stops = frameStops(), capAt = graphics.capChoice === null ? 0 : Math.max(1, stops.findIndex(stop => stop && stop.every === (graphics.display ? graphics.every : null)));
    frameCap.max = String(Math.max(1, stops.length - 1)); frameCap.disabled = stops.length < 2;
    frameCap.value = String(capAt);
    frameCap.style.setProperty('--control-level', `${capAt / Math.max(1, stops.length - 1) * 100}%`);
    frameCapValue.textContent = frameRateText(); frameCap.setAttribute('aria-valuetext', frameRateText());
    const viewAt = Math.max(0, VIEW_DISTANCES.indexOf(settings.viewChoice));
    const viewLabel = settings.viewChoice === null ? `Auto · ${viewText(settings.viewDistance)}` : viewText(settings.viewChoice);
    viewDistance.value = String(viewAt);
    viewDistance.style.setProperty('--control-level', `${viewAt / (VIEW_DISTANCES.length - 1) * 100}%`);
    viewDistanceValue.textContent = viewLabel; viewDistance.setAttribute('aria-valuetext', viewLabel);
    const effectsAt = settings.effectsChoice === null ? 0 : settings.effectsChoice + 1, effectsLabel = `${settings.effectsChoice === null ? 'Auto · ' : ''}${EFFECTS[settings.effects]}`;
    effects.value = String(effectsAt); effects.style.setProperty('--control-level', `${effectsAt / EFFECTS.length * 100}%`);
    effectsValue.textContent = effectsLabel; effects.setAttribute('aria-valuetext', effectsLabel);
    // (the shader that has them is chosen as the page loads: see Graphics.surfaceDetail)
    $('effects-reload').hidden = !settings.effects || mirrored.drawn || !graphics.surfaceDetail;
    // Show the drawing buffer, which is what the quality level changes: it
    // explains a softer picture.
    status.textContent = `${graphics.auto ? 'Auto · ' : ''}${settings.label} · ${renderer.domElement.width} × ${renderer.domElement.height} · soft shading ${settings.ambientOcclusion ? 'on' : 'off'}`;
  }
  graphics.onChange((settings, reason) => {
    // A frozen canvas keeps its old buffer until something asks for a frame.
    game.needsRender = true;
    refresh(settings);
    if (reason === 'auto') toast(`Graphics · ${settings.label}${settings.ambientOcclusion ? '' : ' · soft shading off'}`);
    // (its download failed. A browser can remember that until the page reloads.)
    if (reason === 'ambient-occlusion-failed') toast('Soft shading unavailable. Reload to try again.');
  });
  pressOnRelease(toggle, () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
    // (the display's rate is known by now, for the frame-rate label)
    if (!panel.hidden) refresh();
  }, { keepFocus: true });
  for (const button of levels) button.addEventListener('click', () => graphics.setMode(button.dataset.quality));
  softShading.addEventListener('click', toggleSoftShading);
  pixelDensity.addEventListener('input', () => graphics.setDensity(Number(pixelDensity.value) / 100));
  // (every refresh is saved as 0, the display's own rate whatever display that is, and any other as its frames a second)
  frameCap.addEventListener('input', () => {
    const stop = frameStops()[Number(frameCap.value)];
    graphics.chooseFrameRate(!stop ? null : stop.every === 1 ? 0 : Math.round(stop.fps));
  });
  viewDistance.addEventListener('input', () => graphics.chooseViewDistance(VIEW_DISTANCES[Number(viewDistance.value)]));
  effects.addEventListener('input', () => graphics.chooseEffects(Number(effects.value) ? Number(effects.value) - 1 : null));
  return { refresh };
}
