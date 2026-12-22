import * as THREE from 'three';

// The city's clock. A day passes in DAY_SECONDS of driving (or the length the
// player chooses), and stops when the game does. The hours don't all pass at one pace: sunrise and sunset get
// more of the time than the middle of the day or the night, being the hours
// worth seeing.
export const DAY_SECONDS = 1440;
// A drive begins in the gold, so that the first few minutes have the sun
// going down and the lamps coming on in them
export const START_HOUR = 17.9;
// Which hour it is after how much of the day's seconds, from midnight
const SPANS = [[4.75, 215], [6, 80], [7.75, 145], [16.5, 505], [19, 225], [20.25, 110], [24, 160]];
const HOURS = [0], SECONDS = [0];
for (const [hour, seconds] of SPANS) { HOURS.push(hour); SECONDS.push(SECONDS.at(-1) + seconds); }
const TOTAL = SECONDS.at(-1), COUNT = SPANS.length;
// The pace at each knot (hours a second), so that the clock never changes
// pace in a step: a monotone cubic through the knots (Fritsch and Carlson's),
// round the day
const PACES = (() => {
  const slope = i => { const k = (i + COUNT) % COUNT; return (HOURS[k + 1] - HOURS[k]) / (SECONDS[k + 1] - SECONDS[k]); };
  const width = i => { const k = (i + COUNT) % COUNT; return SECONDS[k + 1] - SECONDS[k]; };
  return HOURS.map((_, i) => {
    const a = slope(i - 1), b = slope(i), wa = width(i - 1), wb = width(i);
    return (3 * (wa + wb)) / ((2 * wb + wa) / a + (wb + 2 * wa) / b);
  });
})();

const wrap = (value, extent) => value - Math.floor(value / extent) * extent;
// The hour (0 to 24) `seconds` into the day
export function hourAt(seconds) {
  const t = wrap(seconds / DAY_SECONDS, 1) * TOTAL;
  let i = 0;
  while (i < COUNT - 1 && t >= SECONDS[i + 1]) i++;
  const width = SECONDS[i + 1] - SECONDS[i], x = (t - SECONDS[i]) / width, x2 = x * x, x3 = x2 * x;
  return wrap((2 * x3 - 3 * x2 + 1) * HOURS[i] + (x3 - 2 * x2 + x) * width * PACES[i] + (3 * x2 - 2 * x3) * HOURS[i + 1] + (x3 - x2) * width * PACES[i + 1], 24);
}
// and how many seconds into the day an hour is
export function secondsAt(hour) {
  const h = wrap(hour, 24);
  let low = 0, high = DAY_SECONDS;
  for (let i = 0; i < 40; i++) { const middle = (low + high) / 2; if (hourAt(middle) < h && middle < DAY_SECONDS - 1e-9) low = middle; else high = middle; }
  return (low + high) / 2;
}

// Where the sun is in the sky: it rises in the east, crosses the south at its
// highest at NOON (x is east, y up and z south) and sets in the west
const LATITUDE = THREE.MathUtils.degToRad(36), NOON = 12.6;
const SUN_TILT = THREE.MathUtils.degToRad(9), MOON_TILT = THREE.MathUtils.degToRad(13);
// The pole the stars turn round, low in the north
export const POLE = new THREE.Vector3(0, Math.sin(LATITUDE), -Math.cos(LATITUDE));
function bodyAt(angle, tilt, out) {
  const ct = Math.cos(tilt), st = Math.sin(tilt), cl = Math.cos(LATITUDE), sl = Math.sin(LATITUDE);
  return out.set(-ct * Math.sin(angle), cl * ct * Math.cos(angle) + sl * st, sl * ct * Math.cos(angle) - cl * st);
}
export const sunAngle = hour => (hour - NOON) / 12 * Math.PI;
// The moon keeps the night: up in the southeast by the time the sun has gone
// and still up in the west when it comes back, at any phase. (A real one
// would leave half the nights dark.)
const MOON_RISE = 16.4, MOON_SPAN = 15.2, MOON_ARC = 1.12 * Math.PI;
export const moonAngle = hour => {
  const since = wrap(hour - MOON_RISE, 24);
  // (under the ground the other way round, by day)
  return since <= MOON_SPAN ? (since / MOON_SPAN - .5) * MOON_ARC : MOON_ARC / 2 + (since - MOON_SPAN) / (24 - MOON_SPAN) * (2 * Math.PI - MOON_ARC);
};
export const elevation = direction => THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(direction.y, -1, 1)));

// The sky's bodies at an hour of a day: the sun's and the moon's directions
// and heights (degrees), whether it is before noon, how far round the stars
// have turned, and the moon's phase (0 new, .5 full), which moves on from
// night to night but never near a new moon
export function celestial(hour, day = 0, out = {}) {
  out.sun = bodyAt(sunAngle(hour), SUN_TILT, out.sun ?? new THREE.Vector3());
  out.moon = bodyAt(moonAngle(hour), MOON_TILT, out.moon ?? new THREE.Vector3());
  out.sunHeight = elevation(out.sun); out.moonHeight = elevation(out.moon);
  out.morning = hour < NOON ? 1 : 0;
  // (a whole night belongs to the day it began in)
  const night = day + (hour < 12 ? -1 : 0);
  out.phase = MOON_PHASES[wrap(night, MOON_PHASES.length)];
  out.turn = wrap(hour / 24 + day, 1) * Math.PI * 2;
  return out;
}
const MOON_PHASES = [.44, .5, .57, .64, .72, .27, .33, .39];

// What the clock reads: "4:55 PM"
export function clockText(hour) {
  const minutes = Math.floor(wrap(hour, 24) * 60 + 1e-6), h = Math.floor(minutes / 60);
  return `${h % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
// and the part of the day it is
const PARTS = [[4.75, 'Night'], [6, 'Dawn'], [7, 'Sunrise'], [11, 'Morning'], [14, 'Midday'], [17.2, 'Afternoon'], [18.4, 'Golden hour'], [19.2, 'Sunset'], [20.25, 'Dusk'], [24, 'Night']];
export const partOfDay = hour => PARTS.find(([until]) => wrap(hour, 24) < until)[1];

// The hours a headset's menu steps through, where there is no slider
export const NAMED_HOURS = [5.75, 7.5, 12.5, 15.5, 18, 18.75, 19.5, 22];
// How long a day can be set to last (minutes of driving; 0 stops the clock)
export const DAY_LENGTHS = [24, 48, 120, 0];
