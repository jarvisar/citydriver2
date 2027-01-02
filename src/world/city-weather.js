import * as THREE from 'three';
import { Precipitation } from './precipitation.js';
import { skyLook } from './city-atmosphere.js';
import { DAY_LENGTHS, DAY_SECONDS, START_HOUR, celestial, clockText, hourAt, partOfDay, secondsAt } from './city-time.js';

// The weather and the hour are two things: any weather comes at any hour, and
// the light is worked out from both (see skyLook). This clock belongs to the
// game, so pausing or hiding the tab also pauses the sky and precipitation.

// What the sky is doing in each weather:
//   cover, cirrus, banks: the share out of the cumulus (under a deck, the low
//     scud), the high streaks and the banks low on the horizon
//   deck: how much of the overcast deck is closed, deckHeight how high its
//     base is and deckRelief how far its underside hangs (m)
//   closure: how much of the light comes from the deck and not a clear sky
//   dim: how much darker than an ordinary gray day it is
//   pale: how far the sky is bleached (a snow sky)
//   visibility: how far off the haze reaches 95% (m, see PlayerFog), and mist
//     a second, low layer of it that towers stand out of
//   wind (0 to 1), thunder: whether lightning strikes
const DRY = { cover: 0, cirrus: 0, banks: 0, deck: 0, deckHeight: 1250, deckRelief: 170, closure: 0, dim: 0, pale: 0, rain: 0, snow: 0, mist: 0, visibility: 9500, wind: .25, thunder: 0 };
export const WEATHERS = {
  clear: { label: 'Clear', ...DRY, cover: .34, cirrus: .55, banks: .6 },
  cloudy: { label: 'Cloudy', ...DRY, cover: .82, cirrus: .3, banks: .95, deck: .16, closure: .16, visibility: 8500, wind: .5 },
  overcast: { label: 'Overcast', ...DRY, cover: .3, deck: .9, closure: 1, visibility: 6500, wind: .4 },
  fog: { label: 'Fog', ...DRY, cover: .1, cirrus: .4, banks: .2, closure: .42, pale: .3, mist: 1, visibility: 2400, wind: .06 },
  showers: { label: 'Sun showers', ...DRY, cover: .72, cirrus: .1, banks: .9, deck: .42, deckHeight: 1000, deckRelief: 230, closure: .3, rain: .5, visibility: 5200, wind: .6 },
  rain: { label: 'Rain', ...DRY, cover: .45, deck: 1, deckHeight: 950, deckRelief: 240, closure: 1, dim: .15, rain: .7, visibility: 2200, wind: .55 },
  storm: { label: 'Thunderstorm', ...DRY, cover: .6, deck: 1, deckHeight: 800, deckRelief: 330, closure: 1, dim: .46, rain: 1, visibility: 1400, wind: 1, thunder: 1 },
  snow: { label: 'Snow', ...DRY, cover: .12, deck: .97, deckHeight: 1100, deckRelief: 150, closure: 1, pale: .5, snow: 1, visibility: 1500, wind: .3 },
};
const KEYS = Object.keys(DRY);

// Weather comes in spells, each a pattern that makes sense: a front brings
// cloud, then rain, perhaps thunder, and clears behind it; mist gathers
// before dawn and burns off. A step is a weather, the least and most seconds
// it lasts (the change to the next included), and the chance it is part of the spell.
export const PATTERNS = {
  fair: { steps: [['clear', 150, 240]], weight: () => 2.4 },
  drift: { steps: [['cloudy', 110, 170], ['clear', 120, 190]], weight: () => 3 },
  gray: { steps: [['cloudy', 60, 80], ['overcast', 90, 140], ['cloudy', 60, 100]], weight: () => 1.1 },
  // (by day, when the sun is out to shine through it)
  shower: { wet: true, steps: [['cloudy', 60, 90], ['showers', 80, 115], ['clear', 110, 170]], weight: hour => hour > 6.5 && hour < 17.5 ? 2.6 : .3 },
  front: { wet: true, steps: [['cloudy', 60, 85], ['overcast', 60, 85], ['rain', 110, 160], ['storm', 90, 120, .55], ['showers', 60, 85, .6], ['cloudy', 70, 100]], weight: () => 1.6 },
  // (heat builds through the day)
  thunder: { wet: true, steps: [['cloudy', 55, 75], ['overcast', 55, 70], ['storm', 110, 150], ['rain', 60, 80, .6], ['clear', 120, 180]], weight: hour => hour > 14 && hour < 22 ? 2 : .5 },
  mist: { steps: [['fog', 135, 185], ['clear', 130, 200]], weight: hour => hour > 3 && hour < 6.6 ? 7 : hour < 3 ? .5 : 0 },
  snowfall: { wet: true, steps: [['overcast', 65, 90], ['snow', 170, 240], ['overcast', 60, 80, .4], ['clear', 150, 210]], weight: () => 1 },
};
export const WEATHER_TRANSITION = 38;
// How long the sky takes to change when a player picks another weather or hour while driving (s)
const PICKED_TRANSITION = 9, PICKED_SWEEP = 4;

const clamp = value => Math.max(0, Math.min(1, value));
const ease = value => { const t = clamp(value); return t * t * (3 - 2 * t); };
const between = (from, to, value) => ease((value - from) / (to - from));
const lerp = (a, b, t) => a + (b - a) * t;

// The weathers to come, from a seed: what is on at a time, what comes next
// and how far along the change is. The same whenever it is asked, and in
// whatever order. `hourOf` is the hour it will be at a time, by which each
// spell is chosen.
const usualHour = time => hourAt(secondsAt(START_HOUR) + time);
export class Forecast {
  constructor(seed = Math.random() * 2 ** 32, hourOf = usualHour) {
    this.state = (seed >>> 0) || 1; this.last = 'fair'; this.wet = false; this.hourOf = hourOf;
    // A drive opens on a fair evening
    this.phases = [{ kind: 'clear', start: 0, end: 165 + this.random() * 40 }];
  }
  random() {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  // The next spell, by the hour it begins at
  extend() {
    const start = this.phases.at(-1).end, hour = this.hourOf(start);
    // (two wet spells seldom follow each other, no spell follows itself, and a dry stretch makes the next wet one likelier)
    const weights = Object.entries(PATTERNS).map(([name, pattern]) => [name, name === this.last ? 0 : pattern.weight(hour) * (pattern.wet ? this.wet ? .3 : 1.5 : 1)]);
    let pick = this.random() * weights.reduce((sum, [, weight]) => sum + weight, 0);
    const [name] = weights.find(([, weight]) => (pick -= weight) < 0) ?? weights[0], pattern = PATTERNS[name];
    this.last = name; this.wet = Boolean(pattern.wet);
    for (const [kind, least, most, chance = 1] of pattern.steps) {
      if (this.random() >= chance) continue;
      const before = this.phases.at(-1), length = least + this.random() * (most - least);
      if (before.kind === kind) before.end += length; else this.phases.push({ kind, start: before.end, end: before.end + length });
    }
  }
  at(time, out = {}) {
    // (one phase past the one that is on is always known)
    while (this.phases.at(-2)?.end === undefined || this.phases.at(-2).end <= time) this.extend();
    let i = this.phases.length - 1;
    while (i > 0 && this.phases[i].start > time) i--;
    out.kind = this.phases[i].kind; out.next = this.phases[i + 1].kind;
    out.blend = clamp((time - (this.phases[i].end - WEATHER_TRANSITION)) / WEATHER_TRANSITION);
    return out;
  }
  // The next weathers after the one that is on (or coming on): { kind, time }
  // each, the time being when it has begun to show
  ahead(time, count = 2) {
    while (this.phases.length < count + 2 || this.phases.at(-1 - count).start <= time) this.extend();
    const from = this.phases.findIndex(phase => phase.start - WEATHER_TRANSITION * .6 > time);
    return this.phases.slice(from, from + count).map(({ kind, start }) => ({ kind, time: start - WEATHER_TRANSITION * .6 }));
  }
}

// Part way from one sky to another. Things change in the order they do
// outdoors: the clouds first, the deck closing after them, then the light, and
// rain or snow only once the deck is over. Going, the rain stops first.
export function mixSky(from, to, blend, out) {
  for (const key of KEYS) {
    const a = from[key], b = to[key], more = b > a;
    let t;
    if (key === 'rain' || key === 'snow' || key === 'thunder') t = more ? between(.5, 1, blend) : between(0, .5, blend);
    else if (key === 'deck' || key === 'closure' || key === 'dim' || key === 'pale') t = more ? between(.08, .8, blend) : between(.25, 1, blend);
    else if (key === 'cover' || key === 'cirrus' || key === 'banks' || key === 'wind') t = between(0, .75, blend);
    else t = between(.1, 1, blend);
    // (by its logarithm: haze thickens evenly to the eye)
    out[key] = key === 'visibility' ? a * (b / a) ** t : a + (b - a) * t;
  }
  return out;
}

// Snow on the ground throws the light back up, most of all at night, when the
// town's own lamps are under a white floor: a snowy night is the brightest
const SNOW_BOUNCE = new THREE.Color('#aebbd6');
function snowlight(state, cover) {
  if (cover <= 0) return state;
  const share = cover * (.3 + .25 * state.night);
  state.groundColor.lerp(gray.copy(SNOW_BOUNCE).multiplyScalar(.45 + .55 * (1 - state.night)), share);
  state.skyLight *= 1 + cover * (.04 + .12 * state.night);
  return state;
}

// The share of the city's rooms with a light on, by the hour: the evening's
// come on one by one and go out through the night
const ROOMS = [[0, .62], [1.5, .34], [3.5, .2], [5, .26], [6.5, .62], [8, .5], [16, .5], [18, .72], [20, 1], [22.6, 1], [24, .62]];
export function roomsLit(hour) {
  const i = Math.max(1, ROOMS.findIndex(([h]) => h >= hour)), [h0, a] = ROOMS[i - 1], [h1, b] = ROOMS[i];
  return a + (b - a) * ease((hour - h0) / (h1 - h0));
}

// Lightning comes at uneven times: one strike, or none, somewhere in each
// STRIKE_SLOT seconds, near or far, some of them only a glow within the
// clouds. It is all worked out from the slot's number, so the same time
// always has the same strike. Two pulses at most, over .35 s apart, and
// strikes at least 1.6 s apart: never more than two in any second.
const STRIKE_SLOT = 10;
const strikeHash = (index, salt) => {
  let t = Math.imul(index + 1, 0x5bd1e995) ^ Math.imul(salt + 1, 0x2c1b3c6d);
  t = Math.imul(t ^ (t >>> 15), 0x27d4eb2d); t = Math.imul(t ^ (t >>> 13), 0x165667b1);
  return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
};
export function strikeAt(time, out = {}) {
  const index = out.index = Math.floor(time / STRIKE_SLOT);
  out.near = strikeHash(index, 0) ** 1.5; out.hidden = strikeHash(index, 1) < .4;
  out.at = (index + .04 + strikeHash(index, 2) * .8) * STRIKE_SLOT;
  out.second = strikeHash(index, 3) < .6 ? .38 + strikeHash(index, 4) * .24 : 0;
  out.strength = strikeHash(index, 5) < .22 ? 0 : (out.hidden ? .34 : .3 + .28 * out.near);
  return out;
}
// (up in 60 ms, and down in 250)
const pulse = t => t <= 0 || t > .5 ? 0 : t < .06 ? ease(t / .06) : Math.exp(-(t - .06) / .08) * ease((.5 - t) / .2);
const strike = {};
export function weatherLightning(time, thunder, reducedMotion = false) {
  if (reducedMotion || thunder < .5 || !Number.isFinite(time)) return 0;
  const { at, second, strength } = strikeAt(time, strike), t = time - at;
  return strength * (pulse(t) + (second ? .6 * pulse(t - second) : 0)) * between(.5, 1, thunder);
}

// The light that casts the shadows never comes from much under LOWEST_LIGHT
// (degrees), easing off from the body's own height as it nears: under that a
// shadow is longer than a street, whatever the sun does
const LOWEST_LIGHT = 11, lightHeight = height => LOWEST_LIGHT + 3 * Math.log(1 + Math.exp((height - LOWEST_LIGHT) / 3));
// The last of the afterglow has gone at DARK (degrees) and the moon gives no
// light yet: the one light changes hands there
export const DARK = -9;
const gray = new THREE.Color(), bodies = {};

// Everything the scene is drawn from, for a sky (see WEATHERS), an hour and a
// day: colors and lights (see skyLook), directions, and how lit the city is
export function cityState(sky, hour, day = 0, out = {}) {
  const { sun, moon, sunHeight, moonHeight, phase, turn } = celestial(hour, day, bodies);
  const rising = ease((13.6 - hour) / 2) * (hour > 3 ? 1 : 0) + (hour <= 3 ? 1 : 0);
  skyLook(sunHeight, rising, sky.closure, out);
  for (const key of KEYS) out[key] = sky[key];
  out.hour = hour; out.sunHeight = sunHeight; out.moonHeight = moonHeight; out.moonPhase = phase; out.starTurn = turn;
  (out.sunDirection ??= new THREE.Vector3()).copy(sun); (out.moonDirection ??= new THREE.Vector3()).copy(moon);
  const night = out.night = between(-1, -10, sunHeight), { closure, dim, pale } = sky;
  // (first light to a little after sunrise: when the birds are loudest)
  out.dawn = hour < 12 ? between(-9, -4, sunHeight) * between(16, 6, sunHeight) : 0;
  // A darker sky than gray, and one bleached by snow or fog
  if (dim > 0 || pale > 0) {
    for (const name of ['horizon', 'away', 'zenith', 'cloudLit', 'cloudShade']) {
      const color = out[name], light = (color.r + color.g + color.b) / 3;
      if (pale > 0) color.lerp(gray.setRGB(light * 1.3, light * 1.42, light * 1.6), pale * .7);
      color.multiplyScalar(1 - (dim * 1.35 - dim * dim * .5) * (1 - night * .55));
    }
    // (a night is dark enough: a storm takes little more from it)
    const less = dim * (1 - night * .75);
    out.skyLight *= (1 - less * .5) * (1 + pale * .06); out.sunLight *= 1 - dim * 1.1; out.moonLight *= 1 - dim;
    out.exposure *= 1 - less * .4 + pale * .06;
  }
  // The one light is the sun until it has gone and the moon after, never
  // lower than LOWEST_LIGHT. A thin moon gives less.
  const bySun = sunHeight > DARK, body = bySun ? sun : moon, light = out.lightDirection ??= new THREE.Vector3();
  const height = lightHeight(bySun ? sunHeight : moonHeight) * Math.PI / 180, flat = Math.hypot(body.x, body.z) || 1;
  light.set(body.x / flat * Math.cos(height), Math.sin(height), body.z / flat * Math.cos(height));
  (out.lightColor ??= new THREE.Color()).copy(out.sunColor);
  out.moonlight = out.moonLight * between(4, 16, moonHeight) * (.62 + .38 * (1 - Math.abs(phase - .5) * 2.2));
  if (!bySun) out.lightColor.set('#b9cdf2');
  out.lightIntensity = bySun ? out.sunLight : out.moonlight;
  // Shadows are soft under a deck and in mist, there being light from all
  // sides, and gone in the afterglow, whose light only gives the walls a side
  out.shadow = (1 - .62 * closure - .3 * sky.mist * (1 - closure)) * (bySun ? between(-2.5, 2.5, sunHeight) : .78 * between(DARK, -13, sunHeight));
  // How much of the sun's and the moon's faces show, and the stars
  const veil = 1 - between(.35, .95, closure);
  out.sunDisc = veil * between(-1.8, .6, sunHeight); out.moonDisc = veil * between(-2, 3, moonHeight) * between(5, -7, sunHeight); out.stars *= veil;
  // The light has a face to be mirrored in water and wet streets, and gives a
  // cloud a bright side, only while its body is up: the afterglow has neither
  out.glint = bySun ? between(-1.2, 3, sunHeight) : between(DARK, -14, sunHeight);
  out.oneSided = bySun ? between(DARK, -4, sunHeight) : out.glint;
  // (and none behind a deck)
  out.glint *= 1 - between(.35, .95, closure);
  // Street lamps come on as the light goes, earlier under a heavy sky, and
  // cars' lamps in rain, snow and fog too
  out.lamps = Math.max(between(1.5, -4.5, sunHeight - closure * 2.5 - dim * 9), between(.3, .46, dim) * .85);
  out.headlights = Math.max(out.lamps, between(.25, .5, Math.max(sky.rain, sky.snow * .8, sky.mist)) * .8);
  // (what they throw on the road and the cars about is lost in daylight)
  out.beams = out.headlights * Math.max(between(6, -5, sunHeight), .14 + dim * .9);
  // How brightly the lit rooms show against the light outside, and how many there are
  out.windowGlow = Math.max(between(12, -7, sunHeight), Math.min(1, closure * .16 + dim * .95 + sky.mist * .12));
  out.rooms = roomsLit(hour);
  return out;
}

export class CityWeather {
  // `mode`: 'auto' for the forecast, or one of WEATHERS held. `hour` is
  // where the clock starts, and `dayLength` how long a day lasts (minutes, 0
  // for a clock that stands still).
  constructor(scene, { reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, mode = 'auto', hour = START_HOUR, dayLength = DAY_LENGTHS[0], seed = undefined } = {}) {
    this.mode = Object.hasOwn(WEATHERS, mode) ? mode : 'auto';
    this.reducedMotion = reducedMotion;
    this.time = 0;
    // The day's clock: its seconds (of DAY_SECONDS) at a time, and how fast they pass
    this.dayLength = DAY_LENGTHS.includes(dayLength) ? dayLength : DAY_LENGTHS[0];
    this.set = { time: 0, seconds: secondsAt(hour) };
    this.forecast = new Forecast(seed, time => hourAt(this.daySeconds(time)));
    this.sky = {}; this.target = {}; this.from = {}; this.changing = null; this.sweep = null; this.on = {};
    // Wet streets and lying snow follow the weather in their own time
    this.wetness = 0; this.snowCover = 0; this.blown = 0;
    this.precipitation = new Precipitation(scene, { reducedMotion });
    this.state = {};
    this.settle(); this.work(0);
  }
  get flash() { return this.state.flash; }
  get hour() { return this.state.hour; }
  get clock() { return clockText(this.state.hour); }

  get pace() { return this.dayLength ? DAY_SECONDS / 60 / this.dayLength : 0; }
  // Seconds since the midnight the first day began with, by the running clock
  daySeconds(time = this.time) { return this.set.seconds + (time - this.set.time) * this.pace; }
  setMode(mode, { immediate = false } = {}) {
    if (mode !== 'auto' && !Object.hasOwn(WEATHERS, mode)) return false;
    this.changing = immediate ? null : { since: this.time, from: { ...this.sky } };
    this.mode = mode;
    if (immediate) this.settle();
    return true;
  }
  // The clock set to an hour, running on from there: the sun goes on over the
  // sky to it in a few seconds, or it is that hour of the same day at once
  setHour(hour, { immediate = false } = {}) {
    if (!Number.isFinite(hour)) return false;
    const from = this.daySeconds(), into = from % DAY_SECONDS, at = Math.min(secondsAt(hour), DAY_SECONDS - .001);
    this.sweep = immediate ? null : { since: this.time, from };
    this.set = { time: this.time, seconds: immediate ? from - into + at : from + (at - into + DAY_SECONDS) % DAY_SECONDS };
    return true;
  }
  // How long a day lasts (see DAY_LENGTHS), from the hour it is
  setDayLength(minutes) {
    if (!DAY_LENGTHS.includes(minutes)) return false;
    this.set = { time: this.time, seconds: this.daySeconds() }; this.dayLength = minutes;
    return true;
  }
  // The sky as it would be had this weather been on a while: streets wet, snow lying
  settle() {
    this.target = this.aim(this.target); Object.assign(this.sky, this.target); this.changing = null;
    this.wetness = this.wetting; this.snowCover = this.sky.snow;
  }
  // The weather the clock or the player asks for
  aim(out) {
    if (this.mode !== 'auto') { Object.assign(this.on, { kind: this.mode, next: this.mode, blend: 0 }); return mixSky(WEATHERS[this.mode], WEATHERS[this.mode], 0, out); }
    const { kind, next, blend } = this.forecast.at(this.time, this.on);
    return mixSky(WEATHERS[kind], WEATHERS[next], blend, out);
  }
  // What the forecast says is next, for the menu: "Rain about 7:15 PM, then
  // Cloudy". Nothing while a weather is held.
  get outlook() {
    if (this.mode !== 'auto') return '';
    const [next, after] = this.forecast.ahead(this.time), quarter = hour => clockText(Math.round(hour * 4) / 4 % 24);
    return `${WEATHERS[next.kind].label}${this.pace ? ` around ${quarter(hourAt(this.daySeconds(next.time)))}` : ' next'}, then ${WEATHERS[after.kind].label.toLowerCase()}`;
  }
  get wetting() { return Math.max(clamp(this.sky.rain * 1.7), this.sky.mist * .22, this.sky.snow * .3, this.snowCover > this.sky.snow ? this.snowCover * .7 : 0); }
  update(time, vehicle, origin = 0) {
    const next = Number.isFinite(time) ? Math.max(0, time) : this.time, dt = Math.max(0, next - this.time);
    // If the game clock rewinds, a change under way must not wait for its old
    // timestamp to recur.
    if (next < this.time) { this.changing = this.sweep = null; this.set = { time: next, seconds: this.daySeconds() }; }
    this.time = next;
    this.aim(this.target);
    const along = this.changing ? (next - this.changing.since) / PICKED_TRANSITION : 1;
    if (along >= 1) { this.changing = null; Object.assign(this.sky, this.target); } else mixSky(this.changing.from, this.target, along, this.sky);
    this.work(dt);
    this.precipitation.update(this.state, dt, vehicle, origin);
    return this.state;
  }
  // The hour, the streets and the state from where the clock and the sky stand
  work(dt) {
    let seconds = this.daySeconds();
    if (this.sweep) {
      const along = (this.time - this.sweep.since) / PICKED_SWEEP;
      if (along >= 1) this.sweep = null; else seconds = lerp(this.sweep.from, seconds, ease(along));
    }
    const hour = hourAt(seconds);
    const { sky, state } = this, warm = between(-2, 25, state.sunHeight ?? 20) * (1 - sky.closure);
    if (dt > 0) {
      // Rain wets a street in a quarter of a minute. It dries over a couple
      // of minutes, sooner in the sun and the wind; snow lies in a minute or
      // so and takes longer to go.
      const target = this.wetting, rate = target > this.wetness ? 1 / 14 : 1 / (95 - 45 * warm - 20 * sky.wind);
      this.wetness += (target - this.wetness) * (1 - Math.exp(-dt * rate));
      if (this.wetness < .004 && target === 0) this.wetness = 0;
      const lying = sky.snow, build = lying > this.snowCover ? 1 / 42 : (1 + sky.rain * 3) / (170 - 70 * warm);
      this.snowCover += (lying - this.snowCover) * (1 - Math.exp(-dt * build));
      if (this.snowCover < .004 && lying === 0) this.snowCover = 0;
      // (how far the wind has carried the clouds and the rain: a change of wind must not move what it has already blown)
      this.blown += dt * (.35 + sky.wind * 1.3);
    }
    cityState(sky, hour, Math.floor(seconds / DAY_SECONDS), state);
    // (a fair dawn has a little mist of its own lying in the streets)
    state.mist = Math.max(state.mist, .34 * between(4.2, 5.6, hour) * between(8.6, 6.8, hour) * (1 - sky.closure) * (1 - sky.wind));
    state.wetness = this.wetness; state.snowCover = this.snowCover; state.blown = this.blown;
    snowlight(state, this.snowCover);
    state.id = this.on.blend >= .5 ? this.on.next : this.on.kind; state.label = WEATHERS[state.id].label; state.mode = this.mode; state.part = partOfDay(hour);
    state.flash = weatherLightning(this.time, sky.thunder, this.reducedMotion); state.strike = strikeAt(this.time, state.strike);
    // (the sky's drift and twinkle follow it, so they stop when the game does)
    state.clock = this.time;
    return state;
  }
  dispose() { this.precipitation.dispose(); }
}

// A sky and an hour as they stand, for a still picture of them (the tests and the first frame)
export const stillState = (kind = 'clear', hour = 12.6, day = 0) => {
  const sky = WEATHERS[kind], state = snowlight(cityState(sky, hour, day), sky.snow);
  return Object.assign(state, { id: kind, label: sky.label, mode: kind, part: partOfDay(hour), wetness: clamp(sky.rain * 1.7), snowCover: sky.snow, blown: 0, flash: 0, clock: 0 });
};
