import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CityWeather, DARK, Forecast, PATTERNS, WEATHERS, WEATHER_TRANSITION, cityState, mixSky, roomsLit, stillState, strikeAt, weatherLightning } from '../src/world/city-weather.js';
import { DAY_LENGTHS, DAY_SECONDS, NAMED_HOURS, START_HOUR, celestial, clockText, hourAt, partOfDay, secondsAt } from '../src/world/city-time.js';
import { skyLook } from '../src/world/city-atmosphere.js';
import { loadSky, saveSky } from '../src/sky-settings.js';
import { cityAmbience } from '../src/audio/model.js';
import { SoundDirector } from '../src/audio/director.js';

const colors = state => Object.entries(state).filter(([, value]) => value?.isColor);
const store = saved => { const items = new Map(Object.entries(saved)); return { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, String(value)), items }; };

test('the clock goes round the day at an even turn, slower where the sun rises and sets', () => {
  let last = hourAt(0), pace = null;
  assert.equal(last, 0);
  for (let s = .5; s < DAY_SECONDS; s += .5) {
    const hour = hourAt(s), step = hour - last;
    assert.ok(step > 0, `${s} s`);
    // (its pace never changes in a step)
    if (pace !== null) assert.ok(Math.abs(step - pace) < pace * .02, `pace at ${clockText(hour)}`);
    pace = step; last = hour;
  }
  assert.ok(Math.abs(hourAt(DAY_SECONDS - 1e-6) - 24) < 1e-3 || hourAt(DAY_SECONDS - 1e-6) < 1e-3);
  assert.ok(Math.abs(hourAt(DAY_SECONDS + 100) - hourAt(100)) < 1e-9);
  for (let hour = 0; hour < 24; hour += .25) assert.ok(Math.abs(hourAt(secondsAt(hour)) - hour) < 1e-6, String(hour));
  const seconds = (from, to) => secondsAt(to) - secondsAt(from);
  assert.ok(seconds(17, 19) / 2 > seconds(11, 13) / 2 * 1.4, 'the golden hour lasts longer than noon');
  assert.equal(clockText(0), '12:00 AM'); assert.equal(clockText(12.5), '12:30 PM'); assert.equal(clockText(17), '5:00 PM'); assert.equal(clockText(23.999), '11:59 PM');
  assert.equal(partOfDay(START_HOUR), 'Golden hour'); assert.equal(partOfDay(18), 'Golden hour'); assert.equal(partOfDay(2), 'Night'); assert.equal(partOfDay(23), 'Night');
  assert.deepEqual(NAMED_HOURS, [...NAMED_HOURS].sort((a, b) => a - b));
});

test('the sun rises in the east, stands in the south and sets in the west, and the moon keeps the night', () => {
  const at = (hour, day = 0) => celestial(hour, day, {});
  assert.ok(at(6.3).sun.x > .9 && at(18.9).sun.x < -.9, 'east is x, and it sets opposite');
  assert.ok(at(12.6).sun.z > .3 && at(12.6).sunHeight > 55 && at(0.6).sunHeight < -30);
  let last = at(0);
  for (let hour = 0; hour < 24; hour += .05) {
    const now = at(hour);
    for (const body of ['sun', 'moon']) {
      assert.ok(Math.abs(now[body].length() - 1) < 1e-9);
      assert.ok(now[body].angleTo(last[body]) < .03, `${body} at ${clockText(hour)}`);
    }
    // (the moon is well up whenever the light is its own)
    if (now.sunHeight < DARK) assert.ok(now.moonHeight > 18, `moon ${now.moonHeight.toFixed(1)} at ${clockText(hour)}`);
    // (never near straight up, where its face has no way round)
    assert.ok(now.moon.y < .95);
    last = now;
  }
  // A night has one phase, from dusk to dawn, never a new moon, and the next night another
  assert.equal(at(22, 3).phase, at(4, 4).phase); assert.notEqual(at(22, 3).phase, at(22, 4).phase);
  for (let day = 0; day < 20; day++) assert.ok(at(22, day).phase > .2 && at(22, day).phase < .8);
});

test('the light never jumps, whatever the hour: colors, strengths and the change from sun to moon', () => {
  for (const kind of Object.keys(WEATHERS)) {
    let last = null;
    // (a game second is about a sixtieth of an hour)
    for (let s = 0; s <= DAY_SECONDS; s++) {
      const hour = hourAt(s), state = cityState(WEATHERS[kind], hour, 0, {});
      for (const [key, value] of Object.entries(state)) if (typeof value === 'number') assert.ok(Number.isFinite(value), `${kind} ${key}`);
      if (last) {
        for (const [key, color] of colors(state)) if (key !== 'lightColor') assert.ok(Math.max(Math.abs(color.r - last[key].r), Math.abs(color.g - last[key].g), Math.abs(color.b - last[key].b)) < .03, `${kind} ${key} at ${clockText(hour)}`);
        for (const key of ['skyLight', 'exposure', 'stars', 'lamps', 'headlights', 'windowGlow', 'rooms', 'shadow', 'sunDisc', 'moonDisc', 'lightIntensity']) assert.ok(Math.abs(state[key] - last[key]) < (key === 'shadow' || key === 'sunDisc' ? .1 : .06), `${kind} ${key} at ${clockText(hour)}: ${last[key]} to ${state[key]}`);
        // The one light only jumps to the other body with no strength, and casts no shadow then
        if (state.lightDirection.angleTo(last.lightDirection) > .05) { assert.ok(state.lightIntensity < .01 && last.lightIntensity < .01, `${kind} changes hands at ${clockText(hour)}`); assert.ok(state.shadow < .01 && last.shadow < .01); }
      }
      assert.ok(Math.abs(state.lightDirection.length() - 1) < 1e-9 && state.lightDirection.y > .17, 'no endless shadows');
      last = { ...state, lightDirection: state.lightDirection.clone() }; for (const [key, color] of colors(state)) last[key] = color.clone();
    }
  }
});

test('days, dusks and nights are each their own light', () => {
  const noon = stillState('clear', 12.6), gold = stillState('clear', 18), dusk = stillState('clear', 19.5), night = stillState('clear', 23), dawn = stillState('clear', 6.4);
  const warm = color => color.r - color.b;
  assert.ok(warm(gold.lightColor) > warm(noon.lightColor) + .2 && warm(gold.horizon) > .2 && warm(noon.horizon) < 0);
  assert.ok(warm(dusk.horizon) > 0 && warm(dusk.zenith) < 0, 'a warm horizon under a blue sky');
  assert.ok(warm(dawn.horizon) < warm(stillState('clear', 18.7).horizon), 'a sunrise is cooler than a sunset');
  assert.ok(warm(night.lightColor) < 0 && night.lightIntensity > .3, 'moonlight');
  assert.ok(noon.lamps === 0 && noon.headlights === 0 && noon.windowGlow === 0 && noon.stars === 0);
  assert.ok(night.lamps === 1 && night.headlights === 1 && night.windowGlow === 1 && night.stars === 1 && night.night === 1);
  // Lamps come on early under a storm, and cars' lamps in rain and fog
  assert.ok(stillState('storm', 13).lamps > .8 && stillState('rain', 13).lamps === 0 && stillState('rain', 13).headlights > .5 && stillState('fog', 10).headlights > .5);
  assert.ok(stillState('overcast', 19).lamps > stillState('clear', 19).lamps);
  // Only an open sky shows the sun, the moon and the stars
  for (const [kind, sky] of Object.entries(WEATHERS)) {
    const day = stillState(kind, 13), dark = stillState(kind, 23);
    assert.equal(day.sunDisc > .9, sky.closure < .5, kind); assert.equal(day.moonDisc, 0); assert.equal(dark.sunDisc, 0);
    if (sky.closure === 1) assert.ok(day.sunDisc === 0 && dark.moonDisc === 0 && dark.stars === 0, kind);
    assert.ok(day.shadow <= 1 && (sky.closure < 1 || day.shadow < .5), 'soft shadows under a deck');
  }
});

test('rooms light up through the evening and go dark through the night', () => {
  for (let hour = 16; hour < 20; hour += .1) assert.ok(roomsLit(hour + .1) >= roomsLit(hour));
  assert.equal(roomsLit(21), 1); assert.ok(roomsLit(3.5) < .25 && roomsLit(6.5) > .5);
  for (let hour = 0; hour < 24; hour += .02) assert.ok(Math.abs(roomsLit((hour + .02) % 24) - roomsLit(hour)) < .02, String(hour));
});

test('the sky\'s keys are met and never overshot', () => {
  for (const rising of [0, 1]) for (const closure of [0, .5, 1]) for (let height = -45; height <= 63; height += .25) {
    const look = skyLook(height, rising, closure);
    for (const [key, color] of colors(look)) for (const channel of ['r', 'g', 'b']) assert.ok(color[channel] >= 0 && color[channel] <= 1, `${key} at ${height}`);
    assert.ok(look.exposure > .6 && look.exposure < .9 && look.sunLight >= 0 && look.moonLight >= 0);
  }
  assert.equal(skyLook(63, 0, 0).horizon.getHexString(), skyLook(63, 1, 0).horizon.getHexString(), 'noon is noon from either side');
});

test('weather comes in spells that make sense, whatever the seed', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 120; seed++) {
    const forecast = new Forecast(seed * 7919), again = new Forecast(seed * 7919);
    forecast.at(DAY_SECONDS * 2.5);
    assert.equal(forecast.phases[0].kind, 'clear', 'a drive opens fair');
    forecast.phases.forEach((phase, i) => {
      seen.add(phase.kind);
      const before = forecast.phases[i - 1], hour = hourAt(secondsAt(START_HOUR) + phase.start);
      assert.ok(phase.end - phase.start > WEATHER_TRANSITION + 10, 'each holds a while');
      if (!before) return;
      assert.equal(phase.start, before.end); assert.notEqual(phase.kind, before.kind);
      // Rain and snow come out of cloud, thunder out of a closed sky, and fog before the sun is well up
      if (phase.kind === 'rain' || phase.kind === 'storm' || phase.kind === 'snow') assert.ok(['overcast', 'rain', 'storm'].includes(before.kind), `${before.kind} to ${phase.kind}`);
      if (phase.kind === 'showers') assert.ok(['cloudy', 'rain', 'storm'].includes(before.kind));
      if (phase.kind === 'fog') assert.ok(hour < 6.7, `fog at ${clockText(hour)}`);
    });
    // (asked in any order, it is the same)
    for (const time of [900, 100, 2000, 400]) assert.deepEqual(again.at(time), forecast.at(time));
  }
  assert.deepEqual([...seen].sort(), Object.keys(WEATHERS).sort());
  // The menu's outlook names the next two, before they begin
  const forecast = new Forecast(5);
  for (let time = 0; time < 5000; time += 13) {
    const [next, after] = forecast.ahead(time), on = forecast.at(time);
    assert.ok(next.time > time && after.time > next.time && next.kind !== after.kind);
    assert.equal(next.kind, on.blend < .4 ? on.next : next.kind);
  }
  const weather = new CityWeather(new THREE.Scene(), { seed: 5 });
  assert.match(weather.outlook, /^[A-Z][a-z ]+ around \d+:\d\d [AP]M, then [a-z ]+$/); weather.setDayLength(0); assert.match(weather.outlook, / next, then /); weather.setMode('rain'); assert.equal(weather.outlook, '');
  weather.dispose();
  for (const { steps } of Object.values(PATTERNS)) for (const [kind, least, most] of steps) assert.ok(WEATHERS[kind] && least <= most);
});

test('a change of weather happens in order: cloud, then the light, then rain, and rain stops before the sky opens', () => {
  const { overcast, cloudy, rain, clear } = WEATHERS, at = (from, to, t) => mixSky(from, to, t, {});
  assert.equal(at(cloudy, rain, .5).rain, 0); assert.ok(at(cloudy, rain, .5).deck > .6);
  assert.equal(at(rain, clear, .5).rain, 0); assert.ok(at(rain, clear, .5).deck > .6);
  for (const [from, to] of [[clear, rain], [rain, clear], [overcast, WEATHERS.snow], [WEATHERS.fog, clear]]) {
    assert.deepEqual(at(from, to, 0), at(from, from, 0)); for (const [key, value] of Object.entries(at(from, to, 1))) assert.ok(Math.abs(value - to[key]) < 1e-9 * Math.max(1, Math.abs(to[key])), key);
    let last = at(from, to, 0);
    for (let t = 0; t <= 1.0001; t += .01) { const now = at(from, to, t); for (const key of Object.keys(now)) assert.ok(Math.abs(now[key] - last[key]) <= Math.abs(to[key] - from[key]) * .05 + 1e-9, key); last = now; }
  }
});

test('streets stay wet after the rain and snow lies after it stops, at any frame rate', () => {
  const run = hz => {
    const weather = new CityWeather(new THREE.Scene(), { mode: 'clear', seed: 3 }), marks = [];
    let time = 0;
    const drive = seconds => { for (let i = 0; i < seconds * hz; i++) { time += 1 / hz; weather.update(time); } marks.push(weather.state.wetness, weather.state.snowCover); };
    drive(5); weather.setMode('rain'); drive(12); drive(40); weather.setMode('clear'); drive(12); drive(60); drive(400); weather.setMode('snow'); drive(150); weather.setMode('clear'); drive(30); drive(700);
    return marks;
  };
  const [dry, , starting, , soaked, , stopped, , drying, , dried, , , lying, , left, , gone] = run(60);
  assert.equal(dry, 0); assert.ok(starting < .5, 'the first drops do not soak a street'); assert.ok(soaked > .9);
  assert.ok(stopped > .8, 'still wet as the sun comes out'); assert.ok(drying < stopped - .15 && drying > .15); assert.ok(dried < .03);
  assert.ok(lying > .9 && left > .7 && gone < .05);
  const slow = run(20), fast = run(144);
  run(60).forEach((mark, i) => assert.ok(Math.abs(slow[i] - mark) < .02 && Math.abs(fast[i] - mark) < .02, `mark ${i}`));
});

test('the clock can be set, slowed and stopped, and runs on from the hour it is', () => {
  const weather = new CityWeather(new THREE.Scene(), { mode: 'clear', hour: 17 });
  weather.update(10); assert.ok(weather.hour > 17 && weather.hour < 17.3);
  weather.setHour(8, { immediate: true }); weather.update(10); assert.ok(Math.abs(weather.hour - 8) < 1e-3);
  // (driving, the sun goes over the sky to it in a few seconds, forward)
  weather.setHour(6); let last = weather.hour, turned = 0;
  for (let t = 10; t <= 16; t += .1) { weather.update(t); const step = (weather.hour - last + 24) % 24; assert.ok(step < 3); turned += step; last = weather.hour; }
  assert.ok(turned > 21 && turned < 23 && weather.hour > 6 && weather.hour < 6.3);
  weather.setDayLength(0); const stopped = weather.hour;
  weather.update(5000); assert.ok(Math.abs(weather.hour - stopped) < 1e-6);
  weather.setDayLength(48); weather.update(5060);
  const slow = weather.hour - stopped; weather.setDayLength(24); weather.setHour(stopped, { immediate: true }); weather.update(5120);
  assert.ok(slow > 0 && Math.abs((weather.hour - stopped) / slow - 2) < .1, 'twice as long a day');
  assert.equal(weather.setDayLength(7), false); assert.equal(weather.setHour(NaN), false);
  // A game clock that goes back leaves the hour as it was
  const hour = weather.hour; weather.update(3); assert.ok(Math.abs(weather.hour - hour) < 1e-6);
  weather.dispose();
});

test('a weather picked while driving comes on over some seconds, and at once while paused', () => {
  const weather = new CityWeather(new THREE.Scene(), { mode: 'clear' });
  weather.update(20); assert.equal(weather.setMode('storm'), true);
  weather.update(24); assert.ok(weather.state.deck > .1 && weather.state.deck < 1 && weather.state.rain === 0);
  const deck = weather.state.deck; weather.setMode('clear'); weather.update(24); assert.ok(Math.abs(weather.state.deck - deck) < 1e-9, 'interrupted, it goes back from where it is');
  weather.update(40); assert.equal(weather.state.deck, 0);
  weather.setMode('rain', { immediate: true }); weather.update(40); assert.equal(weather.state.rain, WEATHERS.rain.rain); assert.equal(weather.state.wetness, 1);
  assert.equal(weather.setMode('invalid'), false); assert.equal(weather.mode, 'rain'); assert.equal(weather.state.label, 'Rain');
  weather.setMode('auto', { immediate: true }); weather.update(3000);
  assert.equal(weather.state.id, weather.on.blend >= .5 ? weather.on.next : weather.on.kind);
  weather.dispose();
});

test('the same clock gives the same sky, and a paused one stands still', () => {
  const first = new CityWeather(new THREE.Scene(), { seed: 11 }), second = new CityWeather(new THREE.Scene(), { seed: 11 });
  const rain = (first.forecast.at(6000), first.forecast.phases.find(phase => phase.kind === 'rain')), car = { u: 500, s: -320, car: { position: { y: 24 } } }, time = rain.end - WEATHER_TRANSITION - 1;
  for (let t = 0; t < time; t += .5) first.update(t, car, -1024);
  first.update(time, car, -1024); second.update(time, car, -1024);
  // (wetness follows the weather in its own time, see above)
  for (const [key, value] of Object.entries(first.state)) if (typeof value === 'number' && !['wetness', 'snowCover', 'blown'].includes(key)) assert.ok(Math.abs(value - second.state[key]) < 1e-9, key);
  assert.ok(first.state.rain > .6);
  const held = JSON.stringify(first.state);
  first.update(time, car, -1024); assert.equal(JSON.stringify(first.state), held);
  first.dispose(); second.dispose();
});

test('the player\'s weather and clock are kept, and saves from before there was a clock carry over', () => {
  assert.deepEqual(loadSky(store({})), { mode: 'auto', dayLength: 24 });
  for (const junk of [{ 'citydriver-weather': 'constructor' }, { 'citydriver-weather': 'toString' }, { 'citydriver-sky': '{"weather":{"toString":null}}' }]) assert.deepEqual(loadSky(store(junk)), { mode: 'auto', dayLength: 24 });
  assert.deepEqual(loadSky(store({ 'citydriver-weather': 'night' })), { mode: 'clear', dayLength: 0, hour: 22.5 });
  assert.deepEqual(loadSky(store({ 'citydriver-weather': 'sunset' })), { mode: 'clear', dayLength: 0, hour: 18 });
  assert.deepEqual(loadSky(store({ 'citydriver-weather': 'storm' })), { mode: 'storm', dayLength: 24 });
  for (const junk of ['nonsense', '{"weather":"constructor","dayLength":"x"}', 'null', '3', '{"weather":7,"hour":90,"dayLength":0}']) assert.equal(loadSky(store({ 'citydriver-sky': junk })).mode, 'auto');
  assert.deepEqual(loadSky(undefined), { mode: 'auto', dayLength: 24 });
  const storage = store({ 'citydriver-weather': 'night' }), weather = new CityWeather(new THREE.Scene(), loadSky(storage));
  assert.ok(Math.abs(weather.hour - 22.5) < 1e-3);
  weather.setMode('snow', { immediate: true }); weather.setHour(9, { immediate: true }); weather.update(1); saveSky(storage, weather);
  assert.deepEqual(loadSky(storage), { mode: 'snow', dayLength: 0, hour: 9 });
  weather.setDayLength(48); saveSky(storage, weather); assert.deepEqual(loadSky(storage), { mode: 'snow', dayLength: 48 });
  assert.ok(DAY_LENGTHS.includes(0));
  weather.dispose();
});

test('lightning appears only in heavy storms and honors reduced motion', () => {
  const near = Array.from({ length: 40 }, (_, i) => strikeAt(i * 10)).sort((a, b) => b.strength - a.strength)[0], peak = near.at + .06;
  assert.ok(weatherLightning(peak, 1) > .4);
  assert.equal(weatherLightning(peak, .4), 0);
  assert.equal(weatherLightning(peak, 1, true), 0);
  const weather = new CityWeather(new THREE.Scene(), { mode: 'storm', reducedMotion: true });
  weather.update(peak);
  assert.equal(weather.flash, 0);
  assert.equal(weather.state.rain, 1);
  weather.dispose();
});

test('lightning comes unevenly, and never more than two flashes in a second', () => {
  const rises = [];
  let last = 0, rising = false;
  for (let t = 0; t < 1200; t += .01) {
    const flash = weatherLightning(t, 1);
    assert.ok(flash >= 0 && flash <= .6 && Math.abs(flash - last) < .2);
    if (flash > last + .002 && !rising) { rising = true; rises.push(t); } else if (flash < last) rising = false;
    last = flash;
  }
  assert.ok(rises.length > 60 && rises.length < 300, `${rises.length} pulses in twenty minutes`);
  rises.forEach((t, i) => { if (i > 1) assert.ok(t - rises[i - 2] > 1, `three flashes in ${(t - rises[i - 2]).toFixed(2)} s`); if (i) assert.ok(t - rises[i - 1] > .3); });
});

test('city rain audio follows rain intensity and dry skies have no drips or thunder', () => {
  assert.equal(cityAmbience({}, { rain: 0 }, 20).rain, 0);
  assert.equal(cityAmbience({}, { rain: 1 }, 20).rain, cityAmbience({}, { rain: .5 }, 20).rain * 2);
  const events = [], director = new SoundDirector();
  const ambience = { place: { urban: .3 }, mix: { ambience: 1 }, graph: { event: (...args) => events.push(args) } };
  director.update(ambience, { motion: 0 }, 100, { rain: 0, lightning: 0 });
  assert.deepEqual(events, []);
  director.update(ambience, { motion: 0 }, 101, { rain: 1, lightning: .5 });
  director.update(ambience, { motion: 0 }, 105, { rain: 1, lightning: 0 });
  assert.ok(events.some(([kind]) => kind === 'weather'));
});

test('every clock in the city tells the hour, its hands drawn on the dial by one material', async () => {
  const { clockFace, createClockMaterial, setClocks } = await import('../src/world/city-detail-assets.js');
  const material = createClockMaterial(), shader = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>' };
  material.onBeforeCompile(shader);
  const at = hour => { setClocks(hour); return shader.uniforms.clockHands.value.toArray().map(value => Math.round(value * 1000) / 1000 + 0); };
  // (hour hand x and y, minute hand x and y, twelve straight up)
  assert.deepEqual(at(0), [0, 1, 0, 1]); assert.deepEqual(at(15), [1, 0, 0, 1]); assert.deepEqual(at(18.25), [-.131, -.991, 1, 0]);
  assert.match(shader.vertexShader, /vDial = position\.xy/); assert.match(shader.fragmentShader, /clockHand\( clockHands\.xy/);
  assert.ok(clockFace.attributes.position.count > 0);
});

test('a street dries for good', () => {
  const weather = new CityWeather(new THREE.Scene(), { mode: 'rain', hour: 12 }); let time = 0;
  const pass = seconds => { for (let i = 0; i < seconds * 4; i++) weather.update(time += .25); };
  pass(60); assert.ok(weather.state.wetness > .9);
  weather.setMode('clear'); pass(900); assert.equal(weather.state.wetness, 0);
});
