import './camera-controls.css';
import { CAMERA_VIEWS, CAMERA_ZOOM_MIN, CAMERA_ZOOM_MAX, OVERHEAD_ZOOM_MIN, OVERHEAD_ZOOM_MAX } from './camera-preferences.js';
import { pressOnRelease } from './touch-stick.js';

const RECENTER = { mouse: 'Q', controller: 'R3', touch: '' };

// Desktop and touch use native settings controls. Headset menus read the same
// preference model through menuControls, never these labels or DOM values.
export function setupCameraControls(rendering, { action, chooseView, changed, inputSource }) {
  const preferences = rendering.cameraPreferences, $ = id => document.getElementById(id);
  const panel = $('camera-settings'), toggle = $('camera-toggle'), source = $('camera-source');
  const view = $('camera-view'), distance = $('camera-distance'), sensitivity = $('look-sensitivity');
  view.replaceChildren(...CAMERA_VIEWS.map((view, index) => new Option(view.label, index)));
  source.value = inputSource();
  const press = (id, on) => $(id).setAttribute('aria-pressed', String(on));
  function refresh() {
    const chase = rendering.chaseView, firstPerson = rendering.firstPersonView, perspective = chase || firstPerson, zoom = rendering.zoomLevel;
    const [least, most] = perspective ? [CAMERA_ZOOM_MIN, CAMERA_ZOOM_MAX] : [OVERHEAD_ZOOM_MIN, OVERHEAD_ZOOM_MAX];
    view.value = String(rendering.viewIndex);
    $('camera-summary').textContent = rendering.viewLabel;
    $('camera-profile-note').textContent = `View and distance are saved separately for driving and walking. Now: ${rendering.cameraMode === 'walking' ? 'walking' : 'driving'}.`;
    distance.min = String(least * 100); distance.max = String(most * 100);
    distance.value = String(Math.round(zoom * 100)); distance.disabled = firstPerson;
    $('camera-distance-value').textContent = `${zoom.toFixed(2).replace(/0$/, '')}×`;
    distance.setAttribute('aria-valuetext', `${zoom.toFixed(2)} times the standard distance`);
    distance.style.setProperty('--control-level', `${(zoom - least) / (most - least) * 100}%`);
    $('camera-recenter').disabled = !perspective;
    $('camera-recenter').querySelector('.panel-button-value').textContent = RECENTER[inputSource()];
    press('auto-center', preferences.autoCenter);
    $('camera-tools').hidden = false;
    for (const button of document.querySelectorAll('[data-camera-action]')) {
      const name = button.dataset.cameraAction;
      button.hidden = name === 'zoomIn' ? firstPerson : name === 'recenter' && !perspective;
      button.disabled = name === 'zoomOut' ? !firstPerson && zoom >= most - 1e-6 : name === 'zoomIn' && !perspective && zoom <= least + 1e-6;
      if (name === 'zoomIn' || name === 'zoomOut') {
        const label = name === 'zoomOut' ? firstPerson ? 'Switch to third-person view' : 'Move camera farther away'
          : chase && zoom <= CAMERA_ZOOM_MIN + 1e-6 ? 'Switch to first-person view' : 'Move camera closer';
        button.title = label; button.setAttribute('aria-label', label);
      }
    }
    const settings = preferences.inputs[source.value], percent = Math.round(settings.sensitivity * 100);
    sensitivity.value = String(percent);
    sensitivity.style.setProperty('--control-level', `${(percent - 25) / 175 * 100}%`);
    sensitivity.setAttribute('aria-valuetext', `${percent}%${percent === 100 ? ', default' : ''}`);
    $('look-sensitivity-value').textContent = `${percent}%${percent === 100 ? ' · Default' : ''}`;
    press('invert-look-x', settings.invertX); press('invert-look', settings.invertY);
    press('mouse-look', preferences.mouseLook); $('mouse-look').hidden = source.value !== 'mouse';
    $('reset-look').disabled = settings.sensitivity === 1 && !settings.invertX && !settings.invertY;
  }
  pressOnRelease(toggle, () => {
    panel.hidden = !panel.hidden; toggle.setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) { source.value = inputSource(); refresh(); }
  }, { keepFocus: true });
  view.addEventListener('change', () => chooseView(Number(view.value)));
  distance.addEventListener('input', () => { if (rendering.firstPersonView) return; rendering.setZoom(Number(distance.value) / 100, true); changed(); });
  $('camera-recenter').addEventListener('click', () => action('recenter'));
  source.addEventListener('change', refresh);
  sensitivity.addEventListener('input', () => preferences.setInput(source.value, { sensitivity: Number(sensitivity.value) / 100 }));
  for (const [id, key] of [['invert-look-x', 'invertX'], ['invert-look', 'invertY']]) $(id).addEventListener('click', () => preferences.setInput(source.value, { [key]: !preferences.inputs[source.value][key] }));
  $('auto-center').addEventListener('click', () => preferences.toggle('autoCenter'));
  $('mouse-look').addEventListener('click', () => preferences.toggle('mouseLook'));
  $('reset-look').addEventListener('click', () => preferences.resetInput(source.value));
  for (const button of document.querySelectorAll('[data-camera-action]')) pressOnRelease(button, () => action(button.dataset.cameraAction));
  preferences.onChange(refresh); refresh();
  return { refresh };
}
