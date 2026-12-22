import { WEATHERS } from './world/city-weather.js';
import { DAY_LENGTHS } from './world/city-time.js';

// The player's own weather and clock, as saved: { weather, dayLength, hour }.
// `hour` only counts while the clock is stopped: a clock that runs begins
// each visit in the early evening.
const KEY = 'citydriver-sky';
// Until there was a clock, the hour was one of the weathers
const OLD_KEY = 'citydriver-weather', OLD = { clear: ['clear', 12.6], sunset: ['clear', 18], night: ['clear', 22.5] };

export function loadSky(storage) {
  let saved = null, old = null;
  try { saved = JSON.parse(storage.getItem(KEY)); old = storage.getItem(OLD_KEY); } catch { /* Storage is optional. */ }
  if (!saved || typeof saved !== 'object') {
    const [weather, hour] = Object.hasOwn(OLD, old) ? OLD[old] : [old];
    saved = { weather, dayLength: hour === undefined ? undefined : 0, hour };
  }
  const settings = { mode: typeof saved.weather === 'string' && Object.hasOwn(WEATHERS, saved.weather) ? saved.weather : 'auto', dayLength: DAY_LENGTHS.includes(saved.dayLength) ? saved.dayLength : DAY_LENGTHS[0] };
  if (settings.dayLength === 0 && Number.isFinite(saved.hour) && saved.hour >= 0 && saved.hour < 24) settings.hour = saved.hour;
  return settings;
}
export function saveSky(storage, weather) {
  const sky = { weather: weather.mode, dayLength: weather.dayLength };
  if (!weather.dayLength) sky.hour = Math.round(weather.hour * 100) / 100 % 24;
  try { storage.setItem(KEY, JSON.stringify(sky)); } catch { /* Kept for this visit. */ }
}
