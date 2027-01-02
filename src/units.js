// Lengths and speeds as the player reads them, in miles and feet or in
// kilometers and meters. The game itself, its saves and its thresholds are all
// in meters and seconds: only what is shown comes through here.
const KEY = 'citydriver-units';
export const UNIT_CHOICES = [['imperial', 'Imperial'], ['metric', 'Metric']];
const SYSTEMS = {
  // `small` and `large` in meters. Distances ahead go up in `steps` of the
  // small unit, [from, step], so the number is not changing all the time, and
  // from `most` of it on are in tenths of the large one.
  imperial: { small: .3048, large: 1609.344, speed: 'mph', units: ['ft', 'mi'], most: 1000, steps: [[200, 50], [0, 10]], scale: 300 },
  metric: { small: 1, large: 1000, speed: 'km/h', units: ['m', 'km'], most: 1000, steps: [[0, 10]], scale: 100 },
};
const storage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const listeners = [];
let id = 'imperial';
export function loadUnits(from = storage()) {
  id = 'imperial';
  try { if (from?.getItem(KEY) === 'metric') id = 'metric'; } catch { /* Optional storage. */ }
}
loadUnits();
export const unitSystem = () => id;
export function setUnits(system, to = storage()) {
  if (!Object.hasOwn(SYSTEMS, system) || system === id) return;
  id = system;
  try { to?.setItem(KEY, system); } catch { /* Kept for this visit. */ }
  for (const listener of listeners) listener();
}
// For what is on screen and is not written again by itself
export const onUnitsChange = listener => { listeners.push(listener); };

const whole = value => Math.round(value).toLocaleString('en-US');
export const speedNumber = metersPerSecond => Math.round(Math.abs(metersPerSecond) * 3600 / SYSTEMS[id].large);
export const speedUnit = () => SYSTEMS[id].speed;
// A bonus can be fractional when it brings the clock up to its limit.
export const timeBonusText = seconds => seconds < .1 ? '<0.1s' : `+${Math.round(seconds * 10) / 10}s`;
// A distance to go: "850 ft", "0.4 mi"
export function distanceText(meters) {
  const { small, large, units, most, steps } = SYSTEMS[id], value = meters / small;
  if (value >= most) return `${(meters / large).toFixed(1)} ${units[1]}`;
  const [, step] = steps.find(([from]) => value >= from) ?? steps.at(-1), shown = Math.round(value / step) * step;
  return shown >= most ? `${(meters / large).toFixed(1)} ${units[1]}` : `${shown} ${units[0]}`;
}
// The same as a setting's label, without a needless .0: "2 km"
export const rangeText = meters => distanceText(meters).replace('.0 ', ' ');
// A jump or a height, to the foot or the meter (or to `step` of them)
export const lengthText = (meters, step = 1) => `${whole(Math.round(meters / SYSTEMS[id].small / step) * step)} ${SYSTEMS[id].units[0]}`;
// How far the player has come: "3.2 mi"
export const mileageText = meters => `${(meters / SYSTEMS[id].large).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${SYSTEMS[id].units[1]}`;
// A map's scale bar: a round length, and its text
export const scaleBar = () => { const { scale, small, units } = SYSTEMS[id]; return { meters: scale * small, text: `${scale} ${units[0]}` }; };
