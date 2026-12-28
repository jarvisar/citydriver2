// Rendering follows requestAnimationFrame; only the driving simulation is fixed-rate.
// 120 Hz halves both the wait for a simulation tick and interpolation delay
// (8.3 ms instead of 16.7 ms), while retaining smooth, reproducible movement.
export const PHYSICS_STEP = 1 / 120;

// A browser shows a frame for a whole number of the display's refreshes, so
// the only rates a display shows evenly are its own divided by a whole
// number: 240, 120, 80 and 60 on a 240 Hz display. Any other is a mix of
// shorter and longer frames, which reads as stutter (144 on 240 Hz was one
// and two refreshes by turns). So a frame rate here is `every`, the
// refreshes a frame is shown for, as a display link's and a swap interval's
// are.

// The rates displays are sold at. One measured within SNAP of these is taken
// to be it (59.94 is 60), for what the settings say and offer.
const DISPLAY_RATES = [24, 30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 200, 240, 300, 360, 480];
const SNAP = .03;
export function nominalRate(fps) {
  const near = DISPLAY_RATES.reduce((best, rate) => Math.abs(rate - fps) < Math.abs(best - fps) ? rate : best);
  return Math.abs(near - fps) <= near * SNAP ? near : Math.round(fps);
}
// The refreshes a frame is shown for to draw no faster than `fps` on a
// display of `display` Hz. A rate within EVEN of the display's own, or of a
// share of it, is that one: 60 on 59.94 Hz is every refresh.
const EVEN = .05;
export function refreshesFor(fps, display) {
  return fps > 0 && display > 0 ? Math.max(1, Math.ceil(display / (fps * (1 + EVEN)) - 1e-9)) : 1;
}
// The frame rates to offer on a display, slowest first: each refresh, every
// second, third and fourth, and 60 and 30 where the display divides into them.
const SLOWEST = 29;
export function frameRates(display) {
  const rates = [];
  for (let every = 1; every === 1 || display / every >= SLOWEST; every++) {
    const fps = display / every;
    if (every <= 4 || [60, 30].some(nice => Math.abs(fps - nice) < nice * .02)) rates.unshift({ every, fps });
  }
  return rates;
}

// The display's refresh interval, from the times of the browser's frame
// callbacks (there is nothing to ask). Those times are rounded to .1 ms, so
// one gap says little: on a 240 Hz display gaps read 4.1 and 4.2 ms, and the
// shortest in a second, the old measure, read 4.0: 250 Hz. The interval is
// the mean of a window's gaps round its shorter ones. A gap the page was late
// for is two or three refreshes and is left out.
const METER_WINDOW = 500, METER_LEAST = 12, METER_SPREAD = .2, PAUSE = 250;
// A page too slow for its display makes few of its refreshes: most gaps are
// two or three of them. The shortest gaps (within FASTEST of the very
// shortest, two at least) are then the display's, if the usual gap is a
// whole number of them, to WHOLE. Without this a 120 Hz phone with 9 ms
// frames read as 60 Hz and was drawn at every refresh it could make, one
// frame in nine short. Frame times that merely wander have no such whole
// number and keep the mean round their lower quartile.
const FASTEST = .15, WHOLE = .1;
function refreshInterval(gaps) {
  const typical = gaps[gaps.length >> 2], usual = gaps[gaps.length >> 1];
  let sum = 0, count = 0;
  for (const each of gaps) { if (each > gaps[0] * (1 + FASTEST)) break; sum += each; count++; }
  const fastest = sum / count, whole = Math.round(usual / fastest);
  if (count >= 2 && whole >= 2 && Math.abs(usual / fastest - whole) < WHOLE * whole) return fastest;
  sum = count = 0;
  for (const each of gaps) if (Math.abs(each - typical) <= typical * METER_SPREAD) { sum += each; count++; }
  return count < METER_LEAST / 2 ? null : sum / count;
}
// A longer interval is believed only from callbacks that drew nothing (a
// pause menu, a chooser) for SLOWER_AFTER windows running. While the game
// draws, a page too slow for its display makes its refreshes only now and
// then, and its gaps read as a slower display: believed, the rate went
// round in circles (240, 80, 120, 240 with the processor slowed). A slower
// display (another monitor, a battery saver) shows at the next pause.
const SLOWER_AFTER = 2;
// The rate it gives changes only once the measure has moved RATE_HOLD away
// from it, or come to a rate displays are sold at from one they are not: a
// display whose refreshes come unevenly (a busy graphics card, a variable
// refresh rate) would otherwise read 180, 187 and 183 by turns.
const RATE_HOLD = .04;
export class RefreshMeter {
  constructor() { this.interval = null; this.rate = null; this.last = null; this.gaps = []; this.start = null; this.slower = 0; this.idle = true; }
  // `idle`: this callback draws nothing, so the next comes at the display's next refresh
  sample(timestamp, idle = false) {
    const gap = this.last === null ? 0 : timestamp - this.last;
    this.last = timestamp;
    // (a pause or a hidden tab says nothing, and neither does the window it broke)
    if (gap > PAUSE || this.start === null) { this.gaps.length = 0; this.start = timestamp; this.idle = idle; return; }
    if (gap > 0) this.gaps.push(gap);
    if (timestamp - this.start < METER_WINDOW) { this.idle &&= idle; return; }
    const gaps = this.gaps.sort((a, b) => a - b), quiet = this.idle;
    this.gaps = []; this.start = timestamp; this.idle = idle;
    const measured = gaps.length < METER_LEAST ? null : refreshInterval(gaps);
    if (measured === null) return;
    if (this.interval === null || measured < this.interval * (1 - METER_SPREAD)) { this.interval = measured; this.slower = 0; }
    else if (measured > this.interval * (1 + METER_SPREAD)) { this.slower = quiet ? this.slower + 1 : 0; if (this.slower >= SLOWER_AFTER) { this.interval = measured; this.slower = 0; } }
    else if (quiet || measured < this.interval) { this.interval += (measured - this.interval) * .25; this.slower = 0; }
    const rate = 1000 / this.interval, nominal = nominalRate(rate);
    if (this.rate === null || Math.abs(rate - this.rate) > this.rate * RATE_HOLD || (DISPLAY_RATES.includes(nominal) && !DISPLAY_RATES.includes(this.rate))) this.rate = nominal;
  }
}

// Draws a frame every `every` refreshes of the display. A frame is due once
// half a refresh short of that many have passed since the last one drawn, so
// a callback the browser dropped is one long frame with no short one after
// it, and a display a little off its nominal rate never slips a frame in.
export class FramePacer {
  constructor() { this.meter = new RefreshMeter(); this.last = null; this.late = false; }
  // The display's refresh rate (60 for 59.94) and interval in ms, once half a second of it has been measured
  get displayRate() { return this.meter.rate; }
  get interval() { return this.meter.interval; }
  // True if this callback should draw nothing. After a frame that is drawn,
  // `late` says whether the one before it stayed up longer than asked.
  // `idle`: the game will draw nothing this time anyway (see RefreshMeter).
  skip(timestamp, every = 1, idle = false) {
    this.meter.sample(timestamp, idle);
    // (a clock that has gone back starts over: waiting for it to catch up drew nothing)
    const interval = this.meter.interval, since = this.last === null || timestamp < this.last ? null : timestamp - this.last;
    if (interval && since !== null && every > 1 && since < (every - .5) * interval) return true;
    this.late = Boolean(interval) && since !== null && since < PAUSE && since >= (every + .5) * interval;
    this.last = timestamp;
    return false;
  }
}

// Streaming builds the city in what is left of a frame. At 60 frames a second
// that is STREAM_BUDGET ms, as it always was. A shorter frame gets what the
// rest of its work leaves (`other`, ms), and never less than the same share
// of its time, so a 240 Hz display builds as much a second as a 60 Hz one
// instead of spending most of every frame's 4 ms on it.
// Behind the title and the menus nobody is steering, so the rest of the city
// may have more of the frame (`most`), if the frame has it to give.
export const STREAM_BUDGET = 3, MENU_BUDGET = 9;
const STREAM_SHARE = .18, STREAM_MARGIN = 1;
export function streamBudget(period, other = 0, most = STREAM_BUDGET) {
  if (!(period > 0)) return STREAM_BUDGET;
  return Math.min(most, Math.max(Math.min(STREAM_BUDGET, STREAM_SHARE * period), period - other - STREAM_MARGIN));
}

export class FrameClock {
  constructor() { this.reset(); }
  reset() { this.lastTime = null; this.accumulator = 0; this.dt = 0; this.alpha = 0; }
  suspend() { this.lastTime = null; }
  tick(timestamp, running, step) {
    this.dt = this.lastTime === null ? 0 : Math.max(0, Math.min((timestamp - this.lastTime) / 1000, .1));
    this.lastTime = timestamp;
    if (running) {
      this.accumulator += this.dt;
      while (this.accumulator + 1e-12 >= PHYSICS_STEP) {
        step(PHYSICS_STEP);
        this.accumulator = Math.max(0, this.accumulator - PHYSICS_STEP);
      }
      this.alpha = this.accumulator / PHYSICS_STEP;
    }
  }
}
