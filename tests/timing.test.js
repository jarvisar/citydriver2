import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameClock, FramePacer, MENU_BUDGET, PHYSICS_STEP, RefreshMeter, STREAM_BUDGET, frameRates, nominalRate, refreshesFor, streamBudget } from '../src/timing.js';
import { DrivingController } from '../src/vehicle.js';

const straightRoute = {
  frame: () => ({ angle: 0, scale: 1 }),
  position: (s, u) => ({ x: u, y: 0, z: -s }),
  height: () => 0,
  bounds: () => [-100, 100],
};

for (const hz of [30, 60, 75, 120, 144, 165, 240]) {
  test(`car advances on every display frame at ${hz} Hz with identical physics`, () => {
    const car = new DrivingController(straightRoute), clock = new FrameClock();
    car.speed = 33;
    let steps = 0, previousZ;
    for (let i = 0; i <= hz * 3; i++) {
      clock.tick(i * 1000 / hz, true, dt => { car.update(dt, { forward: true }); steps++; });
      car.render(clock.alpha);
      if (i > hz / 2) assert.ok(Math.abs(previousZ - car.car.position.z - 33 / hz) < 1e-9, `uneven movement at frame ${i}`);
      previousZ = car.car.position.z;
    }
    assert.equal(steps, 360);
    assert.ok(Math.abs(car.s - 123) < 1e-9);
    // Projected forward, not interpolated back: the display shows the car
    // where the simulation has it now, with no step of latency added.
    assert.ok(Math.abs(car.car.position.z + 123) < 1e-9);
  });
}

test('irregular display intervals and refresh-rate changes preserve smooth travel', () => {
  const car = new DrivingController(straightRoute), clock = new FrameClock();
  car.speed = 33;
  let timestamp = 0;
  clock.tick(0, true, dt => car.update(dt, { forward: true }));
  for (const interval of [7, 6, 9, 16, 8, 24, 4, 5, 12, 33, 7, 4, 6, 16]) {
    timestamp += interval;
    clock.tick(timestamp, true, dt => car.update(dt, { forward: true }));
    car.render(clock.alpha);
    if (timestamp > 17) assert.ok(Math.abs(car.car.position.z + 24 + 33 * (timestamp / 1000)) < 1e-9);
  }
});

test('rendering never feeds projected body, steering or wheels back into physics', () => {
  const a = new DrivingController(), b = new DrivingController();
  for (let i = 0; i < 500; i++) {
    const input = { forward: i < 250, brake: i >= 250, right: i % 80 < 20 };
    a.update(PHYSICS_STEP, input); b.update(PHYSICS_STEP, input);
    for (const alpha of [0, .2, .6, .9]) a.render(alpha, 1024);
  }
  assert.deepEqual(a.currentPose, b.currentPose);
  assert.equal(a.s, b.s); assert.equal(a.speed, b.speed);
});

test('reverse travel is projected between ticks and rebasing only changes local coordinates', () => {
  const car = new DrivingController(straightRoute);
  car.s = 1024; car.reset(); car.speed = -7;
  car.update(PHYSICS_STEP, { brake: true });
  car.render(.25, 1024); const z = car.car.position.z;
  car.render(.75, 1024); assert.ok(car.car.position.z > z);
  const globalZ = car.car.position.z - 1024;
  car.render(.75, 0); assert.ok(Math.abs(car.car.position.z - globalZ) < 1e-10);
  car.s = -1025; car.reset();
  for (const alpha of [0, .3, 1]) { car.render(alpha, -2048); assert.equal(car.car.position.z, -1023); }
  car.setRoute(straightRoute, { s: 9000 });
  car.render(0, 8192); assert.equal(car.car.position.z, -808);
});

test('pause and resume retain the displayed pose without catching up hidden time', () => {
  const clock = new FrameClock(); let steps = 0;
  const step = () => steps++;
  clock.tick(0, true, step); clock.tick(25, true, step);
  const alpha = clock.alpha;
  clock.suspend(); clock.tick(50000, false, step);
  assert.equal(clock.alpha, alpha); assert.equal(steps, 3);
  clock.suspend(); clock.tick(60000, true, step);
  assert.equal(clock.alpha, alpha); assert.equal(steps, 3);
  clock.tick(60005, true, step); assert.ok(clock.alpha > alpha);
  clock.tick(90000, true, step); assert.equal(steps, 15); // Catch-up is bounded after a stall.
  clock.reset(); clock.tick(100000, true, step);
  assert.equal(clock.alpha, 0); assert.equal(clock.dt, 0);
});

// A browser's frame times: each refresh of a display, rounded to .1 ms as a page is given them
const stamp = t => Math.round(t * 10) / 10;
// The gaps between the frames a pacer lets through, after its first second, in refreshes of the display
function paced(hz, seconds, every, dropped = () => false) {
  const pacer = new FramePacer(), gaps = [];
  let last = null;
  for (let i = 0; i <= hz * seconds; i++) {
    if (dropped(i)) continue;
    const t = stamp(i * 1000 / hz);
    if (pacer.skip(t, every)) continue;
    if (last !== null && t > 1100) gaps.push(Math.round((t - last) * hz / 1000));
    last = t;
  }
  return gaps;
}
const all = (gaps, refreshes) => gaps.length > 50 && gaps.every(gap => gap === refreshes);

test('the display rate is measured from rounded frame times, through late frames and pauses', () => {
  for (const hz of [30, 50, 59.94, 60, 72, 75, 90, 119.88, 120, 144, 165, 240, 360]) {
    const meter = new RefreshMeter();
    for (let i = 0; i <= hz * 1.2; i++) meter.sample(stamp(i * 1000 / hz));
    assert.equal(meter.rate, nominalRate(hz), `${hz} Hz`);
    assert.ok(Math.abs(meter.interval - 1000 / hz) < 1000 / hz * .004, `${hz} Hz interval ${meter.interval}`);
  }
  assert.deepEqual([59.94, 119.88, 143.86, 164.9, 239.76].map(nominalRate), [60, 120, 144, 165, 240]);
  assert.equal(nominalRate(110), 110, 'a rate no display is sold at is its own');
  // (the shortest gap in a second, the old measure, called a 240 Hz display 250)
  const fast = new FramePacer();
  for (let i = 0; i <= 480; i++) fast.skip(stamp(i * 1000 / 240));
  assert.equal(fast.displayRate, 240);
  // Two frames in five late for a refresh or two: the display is what it was
  const busy = new RefreshMeter();
  let t = 0;
  for (let i = 0; i < 600; i++) { t += (i % 5 === 0 ? 3 : i % 5 === 2 ? 2 : 1) * 1000 / 144; busy.sample(stamp(t)); }
  assert.equal(busy.rate, 144);
  // A page drawing slower than its display is no slower display, however long it lasts.
  // Paused (drawing nothing), a second of it is: a battery saver, or another monitor.
  const meter = new RefreshMeter();
  t = 0;
  const run = (hz, seconds, idle = false) => { for (let i = 0; i < hz * seconds; i++) { t += 1000 / hz; meter.sample(stamp(t), idle); } };
  run(120, 2); assert.equal(meter.rate, 120);
  run(60, 20); assert.equal(meter.rate, 120, 'twenty slow seconds of drawing');
  run(40, 5); assert.equal(meter.rate, 120);
  run(60, .6, true); assert.equal(meter.rate, 120, 'half a second paused');
  run(60, 1.1, true); assert.equal(meter.rate, 60, 'a second paused');
  run(120, .6); assert.equal(meter.rate, 120, 'a faster display is believed at once');
  // A page whose frames take two refreshes and now and then one, or three: the display is what it is
  const mixed = new RefreshMeter();
  t = 0;
  for (let i = 0; i < 2400; i++) { t += [2, 2, 3, 2, 1, 2, 4, 2, 2, 1][i % 10] * 1000 / 240; mixed.sample(stamp(t)); }
  assert.equal(mixed.rate, 240);
  // and one too slow to make any is never taken for a slower display while it draws
  const slow = new RefreshMeter();
  t = 0;
  for (let i = 0; i < 300; i++) { t += 1000 / 240; slow.sample(stamp(t), true); }
  for (let i = 0; i < 2000; i++) { t += (i % 3 ? 2 : 3) * 1000 / 240; slow.sample(stamp(t)); }
  assert.equal(slow.rate, 240);
  // A pause is no gap
  t += 60000; meter.sample(stamp(t)); run(120, 1);
  assert.equal(meter.rate, 120);
  // Refreshes that come unevenly (a busy graphics card, a variable refresh rate) read as one steady rate
  const uneven = new RefreshMeter(), seen = new Set();
  t = 0;
  for (let i = 0; i < 3000; i++) { t += 5 + (i * 7919 % 23) / 20; uneven.sample(stamp(t)); if (uneven.rate) seen.add(uneven.rate); }
  assert.equal(seen.size, 1, [...seen].join(', '));
  assert.ok(Math.abs([...seen][0] - 180) < 10);
});

test('a frame rate is a whole number of refreshes, held evenly', () => {
  assert.ok(all(paced(120, 4, 2), 2), '60 on 120 Hz, every other refresh');
  assert.ok(all(paced(144, 4, 2), 2), '72 on 144 Hz');
  assert.ok(all(paced(240, 4, 3), 3), '80 on 240 Hz');
  assert.ok(all(paced(60, 4, 2), 2), '30 on 60 Hz');
  for (const hz of [60, 90, 120, 240]) assert.ok(all(paced(hz, 4, 1), 1), `${hz} Hz, every refresh`);
  // A display a little off its nominal rate keeps every other refresh, with none slipped in
  assert.ok(all(paced(119.88, 30, 2), 2), '60 on 119.88 Hz');
  assert.ok(all(paced(59.94, 30, 2), 2), '30 on 59.94 Hz');
  // A refresh the browser dropped is one long frame, with no short one after it
  // (dropped on a refresh it would have skipped, nothing shows)
  const gaps = [301, 302].flatMap(frame => paced(120, 4, 2, i => i === frame));
  assert.ok(gaps.every(gap => gap >= 2), 'no frame comes early');
  assert.equal(gaps.filter(gap => gap === 3).length, 1, 'the one late frame');
  // The rates a display is asked for are the ones it shows evenly
  assert.equal(refreshesFor(144, 240), 2, '144 on 240 Hz is 120');
  assert.equal(refreshesFor(90, 240), 3);
  assert.equal(refreshesFor(60, 144), 3, '60 on 144 Hz is 48, never a mix of 72 and 48');
  assert.equal(refreshesFor(72, 144), 2);
  assert.equal(refreshesFor(72, 75), 1, 'within 5% of the display');
  assert.equal(refreshesFor(60, 59.94), 1);
  assert.equal(refreshesFor(30, 60), 2);
  assert.equal(refreshesFor(120, 60), 1, 'a rate over the display changes nothing');
  assert.equal(refreshesFor(0, 240), 1); assert.equal(refreshesFor(60, null), 1);
  const offered = hz => frameRates(hz).map(rate => Math.round(rate.fps));
  assert.deepEqual(offered(60), [30, 60]);
  assert.deepEqual(offered(90), [30, 45, 90]);
  assert.deepEqual(offered(120), [30, 40, 60, 120]);
  assert.deepEqual(offered(144), [36, 48, 72, 144]);
  assert.deepEqual(offered(240), [30, 60, 80, 120, 240]);
  assert.deepEqual(offered(360), [30, 60, 90, 120, 180, 360]);
  for (const hz of [60, 75, 144, 165, 240]) for (const { every, fps } of frameRates(hz)) assert.equal(refreshesFor(Math.round(fps), hz), every, `${Math.round(fps)} on ${hz} Hz`);
});

test('a frame that missed its refresh is known to be late', () => {
  const pacer = new FramePacer();
  let t = 0, late = 0, drew = false;
  const frame = (refreshes, every = 1) => { t += refreshes * 1000 / 240; drew = !pacer.skip(stamp(t), every); if (drew && pacer.late) late++; };
  for (let i = 0; i < 480; i++) frame(1);
  assert.equal(late, 0);
  frame(2); assert.equal(late, 1);
  frame(1); assert.equal(late, 1);
  // Every other refresh: two is on time, three is late
  late = 0;
  for (let i = 0; i < 100; i++) frame(1, 2);
  assert.equal(late, 0);
  if (drew) frame(1, 2);
  frame(2, 2); assert.equal(late, 1, 'the refresh it was due on was dropped');
  frame(2, 2); assert.equal(late, 1);
  // A pause is not a late frame
  late = 0; t += 30000; pacer.skip(stamp(t), 1);
  assert.equal(late, 0);
});

test('streaming gets what a frame has left, and as much a second on a fast display as at 60', () => {
  assert.equal(streamBudget(null), STREAM_BUDGET, 'until the display is measured');
  for (const other of [0, 3, 9, 14, 30]) assert.equal(streamBudget(1000 / 60, other), STREAM_BUDGET, 'at 60 a second it is what it was');
  assert.equal(streamBudget(1000 / 30, 20), STREAM_BUDGET);
  // Behind a menu the city gets what the frame can spare, and no less than it had
  assert.equal(streamBudget(1000 / 60, 3, MENU_BUDGET), MENU_BUDGET);
  assert.ok(Math.abs(streamBudget(1000 / 60, 10, MENU_BUDGET) - 5.67) < .01);
  assert.equal(streamBudget(1000 / 60, 16, MENU_BUDGET), STREAM_BUDGET);
  // A 240 Hz frame that is mostly spent draws the same share of its time
  const tight = streamBudget(1000 / 240, 3);
  assert.ok(tight < 1 && tight >= .18 * 1000 / 240, `${tight} ms`);
  // and one with room keeps the whole budget
  assert.equal(streamBudget(1000 / 120, 2.5), STREAM_BUDGET);
  assert.ok(streamBudget(1000 / 240, 1) > 2);
  for (const hz of [60, 72, 90, 120, 144, 165, 240, 360]) assert.ok(streamBudget(1000 / hz, 1000) * hz >= STREAM_BUDGET * 60 - 1e-9, `${hz} Hz builds as much a second`);
});

test('new steering is visible on the next 60 Hz frame without waiting an extra frame', () => {
  const car = new DrivingController({ ...straightRoute, laneAssist: false }), clock = new FrameClock();
  try {
    car.speed = 15;
    clock.tick(0, true, () => {});
    const before = car.car.quaternion.clone();
    clock.tick(1000 / 60, true, dt => car.update(dt, { right: 1 }));
    car.render(clock.alpha);
    assert.ok(before.angleTo(car.car.quaternion) > .001, 'steering should already be visible');
    assert.ok(PHYSICS_STEP <= 1 / 120, 'interpolation delay must not exceed 8.33 ms');
  } finally { car.disposeModel(); }
});
