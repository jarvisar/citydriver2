import { $ } from './hud-dom.js';
import { DAY_LENGTH_CHOICES, WEATHER_CHOICES, cycleChoice } from './menu-model.js';
import { storage } from './settings.js';
import { saveSky } from './sky-settings.js';
import { NAMED_HOURS, clockText, partOfDay } from './world/city-time.js';

const options = choices => choices.map(([value, label]) => `<option value="${value}">${label}</option>`).join('');

// Time and weather on the pause menu's Drive page, and in the headset's.
// `show` puts the sky as it now is on the scene and the HUD.
export function setupSkyControls(weather, { game, overlay, inHeadset, show }) {
  const weatherSelect = $('city-weather'), dayLength = $('day-length'), hour = $('city-hour'), hourText = $('city-hour-value'), outlookNote = $('sky-outlook');
  weatherSelect.innerHTML = options(WEATHER_CHOICES); dayLength.innerHTML = options(DAY_LENGTH_CHOICES);
  weatherSelect.addEventListener('change', () => chooseWeather(weatherSelect.value));
  dayLength.addEventListener('change', () => choose(() => weather.setDayLength(Number(dayLength.value))));
  hour.addEventListener('input', () => chooseHour(Number(hour.value)));
  // A paused drive shows what was chosen at once, and the menu makes way for
  // a moment (or as long as the slider is held) to show it
  let peekTimer = 0, sliding = false;
  function peek() {
    if (!game.paused || inHeadset()) return;
    overlay.dataset.peek = 'true'; clearTimeout(peekTimer);
    if (!sliding) peekTimer = setTimeout(() => { delete overlay.dataset.peek; }, 1600);
  }
  hour.addEventListener('pointerdown', () => { sliding = true; });
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { if (sliding) { sliding = false; peek(); } });
  function choose(change) {
    change(); show(); saveSky(storage, weather); peek();
    refresh(); game.needsRender = true;
  }
  const chooseWeather = mode => choose(() => weather.setMode(mode, { immediate: game.paused }));
  const chooseHour = hour => choose(() => weather.setHour(hour, { immediate: game.paused }));
  function refresh() {
    weatherSelect.value = weather.mode; dayLength.value = String(weather.dayLength);
    const { outlook } = weather; outlookNote.hidden = !outlook;
    if (outlookNote.textContent !== outlook) outlookNote.textContent = outlook;
    const text = `${clockText(weather.hour)} · ${partOfDay(weather.hour)}`;
    if (hourText.textContent === text) return;
    hourText.textContent = text; hour.setAttribute('aria-valuetext', text);
    if (document.activeElement !== hour || !game.paused) hour.value = String(weather.hour);
  }
  refresh();
  return { refresh,
    nextWeather: () => chooseWeather(cycleChoice(WEATHER_CHOICES.map(([id]) => id), weather.mode)),
    // (on to the next named hour)
    nextHour: () => chooseHour(NAMED_HOURS.find(hour => hour > weather.hour + .05) ?? NAMED_HOURS[0]) };
}
