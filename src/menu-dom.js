import { attribute, text } from './hud-dom.js';
import { pressOnRelease } from './touch-stick.js';

const LABELS = {
  '#start span': 'start', '#free-drive span': 'free', '#demolition span': 'demolition', '#resume span': 'resume',
  '#taxi-retry': 'retry', '#taxi-keep': 'keep', '#demolition-retry': 'retry', '#demolition-garage-results': 'garage', '#demolition-keep': 'keep', '#end-run span': 'end', '#end-test span': 'endTest',
  '#taxi-garage-results': 'garage', '#menu-garage span': 'garage', '#menu-settings span': 'settings',
  '#restart-run .panel-button-label': 'restart', '#reset-car .panel-button-label': 'reset', '#switch-mode span': 'switchMode', '#other-run span': 'otherRun',
  '#change-car .panel-button-label': 'garage', '#autodrive .panel-button-label': 'autodrive', '#traffic .panel-button-label': 'traffic',
  '#drift-tap .panel-button-label': 'driftTap', '#popups .panel-button-label': 'popups', '#route-guide .panel-button-label': 'routeGuide', '#vibration .panel-button-label': 'vibration',
  '#sound .panel-button-label': 'sound', '#open-world-map .panel-button-label': 'map', '#city-map-open span': 'map', '#street-map .panel-button-label': 'streetMap', '#swap-sides .panel-button-label': 'swapSides',
};

// On the driving HUD: these let go of the keyboard's focus once pressed
const HUD = ['reset', 'city-map-open', 'city-map'];

export function bindMenuControls(getControls) {
  const bindings = { start: 'start', 'free-drive': 'free', demolition: 'demolition', resume: 'resume',
    'taxi-retry': 'retry', 'taxi-keep': 'keep', 'demolition-retry': 'retry', 'demolition-garage-results': 'garage', 'demolition-keep': 'keep', 'end-test': 'endTest',
    'restart-run': 'restart', 'end-run': 'end', 'switch-mode': 'switchMode', 'other-run': 'otherRun', 'change-car': 'garage',
    'close-cars': 'back', 'taxi-garage-results': 'garage', 'close-world-map': 'back', 'open-world-map': 'map', 'city-map-open': 'map', 'city-map': 'map',
    autodrive: 'autodrive', traffic: 'traffic', 'drift-tap': 'driftTap', popups: 'popups', 'route-guide': 'routeGuide', vibration: 'vibration', sound: 'sound', reset: 'reset',
    'reset-car': 'reset', 'street-map': 'streetMap', 'swap-sides': 'swapSides', 'menu-garage': 'garage', 'menu-settings': 'settings' };
  for (const [id, key] of Object.entries(bindings)) {
    const button = document.getElementById(id), press = () => {
      const control = getControls()[key];
      if (!control.disabled) control.activate();
    };
    // (a tap makes no click while another finger is on the screen: a thumb on
    // the stick, or one still there as a run's results come up)
    pressOnRelease(button, press, { keepFocus: !HUD.includes(id) });
  }
}

export function renderMenuControls(controls) {
  for (const [selector, key] of Object.entries(LABELS)) {
    const label = document.querySelector(selector);
    if (label.textContent !== controls[key].label) label.textContent = controls[key].label;
  }
  const reset = document.getElementById('reset'), label = `Reset car (R)${controls.reset.value ? ' · ' + controls.reset.value : ''}`;
  attribute(reset, 'title', label); attribute(reset, 'aria-label', label);
  text('new-city-note', controls.restart.note ?? '');
  const endTest = document.getElementById('end-test');
  if (endTest.hidden !== !controls.endTest.shown) endTest.hidden = !controls.endTest.shown;
  for (const [id, key] of [['change-car', 'garage'], ['autodrive', 'autodrive'], ['traffic', 'traffic']]) {
    const button = document.getElementById(id);
    if (button.disabled !== controls[key].disabled) button.disabled = controls[key].disabled;
  }
  for (const [id, key] of [['autodrive', 'autodrive'], ['traffic', 'traffic'], ['drift-tap', 'driftTap'], ['popups', 'popups'], ['route-guide', 'routeGuide'], ['vibration', 'vibration'], ['sound', 'sound'], ['street-map', 'streetMap'], ['swap-sides', 'swapSides']]) attribute(document.getElementById(id), 'aria-pressed', controls[key].toggle);
  for (const [id, key] of [['switch-mode', 'switchMode'], ['other-run', 'otherRun'], ['taxi-keep', 'keep'], ['demolition-keep', 'keep']]) attribute(document.getElementById(id), 'data-job', controls[key].job);
  text('current-car', controls.garage.value); text('reset-car-cost', controls.reset.value);
}
