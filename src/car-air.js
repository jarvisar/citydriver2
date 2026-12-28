import * as THREE from 'three';
import { clamp } from './world/route.js';
import { passesUnder, roofSurface, shapeSlope, surfacesUnder } from './collision.js';
import { propTop, solidTop } from './loose-props.js';

// A car on its wheels, up and down (see ActorMotion): it keeps to the ground
// while it can, leaves it where the ground falls away faster than it can fall
// (a ramp's lip, a crest taken fast) and comes back down with its weight.
// What it meets in the air is met as on the ground, height and all (see passes).
//
//   RISE, FALL gravity on the way up and on the way down: thrown up, a car
//              hangs a moment at the top and comes down with its weight
//              (at one gravity of 13 it floated level for a second and more)
//   TRAVEL     how far a wheel reaches down and still grips: a curb stepped
//              down never lifts the car off its tires
//   STEP       the highest a wheel climbs, a curb or a ramp's foot. Higher is a wall
//   BELLY      how far the floor pan clears the ground under the middle
//   AIRBORNE   up this far over the street it clears traffic, people, walls
//              and railings, as the helicopter does
export const RISE = 17, FALL = 26;
// The drift's hop is over in a sixth of a second. A real jump off a ramp
// uses RISE and FALL.
const HOP_GRAVITY = 52;
const TRAVEL = .3;
export const STEP = .45;
const BELLY = .2, AIRBORNE = 2.5;
// In the air the nose follows the arc (FOLLOW of the way it flies, never more
// than PITCH_MOST): up as it climbs, over at the top and down as it falls,
// like a dart. Over the last LEVEL meters it comes LEVELS of the way round
// to the ground under it, so the front wheels touch first and the back slaps
// down after them. (Following half the arc and landing dead level, it hung
// in the air like a toy on a string.) Slower than TIPS m/s over an edge it tips.
const FOLLOW = .9, PITCH_MOST = .6, ROLL_MOST = .45, LEVEL = 1.6, LEVELS = .6, TIPS = 6;
// It swings there on a soft spring (stiffness AIR_SWING, LAND_SWING by the
// ground, damped to AIR_DAMPING of critical) that starts from the turn the
// ramp gave it, so the car carries its rotation off the lip and eases round
// rather than nodding as it leaves and snapping level just before it lands
const AIR_SWING = 18, LAND_SWING = 45, AIR_DAMPING = .8;
// Steering in the air turns the nose up to LEAN off the way it flies, and it
// comes straight again at STRAIGHTEN. With drift held it spins at SPIN rad/s
const LEAN = .42, STRAIGHTEN = 5, SPIN = 8.2;
// Landing more than SLIDE_MOST off the way it is going spins it out. A nose
// landed just off it slides for SETTLE seconds while the tires bite again
const SLIDE_MOST = .55, SETTLE = .35;
// Faster down than this (m/s) is a hard landing, and onto a car faster than
// STOMP it takes the blow, one in STOMP_GAP seconds: it settles onto the
// roof it has stove in without dealing another. A street ramp's jump lands
// at 12 to 15 m/s: hard is a drop of 5 m and more onto the flat.
export const HARD_LANDING = 17;
const STOMP = 2, STOMP_GAP = .5;
// What counts as a jump: this long in the air, having left the ground at
// CRAWL m/s or more or come down DROP meters. (Tipped off a ramp's lip at
// walking pace a car is a while coming down, and was a jump: the ramp
// counted as landed, with a fare aboard it tipped.)
export const JUMP_AIR = .45;
const CRAWL = 8, DROP = 2.5;
// A ramp throws a car up no faster than SOAR, and SOAR_SHARE of what its
// speed would give past that: a jump still goes further the faster it is
// taken, but a boosted car is not thrown twice as high and clean over
// whatever it was meant to come down on (the river jump's other half)
const SOAR = 12, SOAR_SHARE = .3;
// The body on its springs: it rides up EXTEND over its wheels in the air and
// squats into a landing, the nose dipping NOD rad/s for each m/s it came down.
// Lightly damped, so it comes back up past level and settles: a bounce.
const EXTEND = .09, SPRING = 170, DAMP = 11, SQUAT = .3, NOD = .045;
// A landing kicks up dust from this hard (m/s), more the harder
const DUST = 5;
// Come down across a hedge or a garden wall it slides off it, this far a step
const SLIDE = .1;
// In the water it sinks, and after SINK seconds it is fished out (see main.js)
const SINK = 1.6;
// A trick (see Drift): the nose wags one way and the other and back, FLAIR
// radians each way over FLAIR_TIME seconds
const FLAIR = .35, FLAIR_TIME = .45;

const WHOLE = Math.PI * 2;

export class CarAir {
  constructor(motion) {
    this.motion = motion;
    // The four wheels and the middle (along, across the car), and where they
    // are now, as the colliders lie
    this.layout = [[1.3, -.8], [1.3, .8], [-1.3, -.8], [-1.3, .8], [0, 0]];
    this.wheelbase = 2.6; this.track = 1.6;
    this.points = this.layout.map(() => ({ x: 0, z: 0 }));
    this.limits = new Float64Array(5); this.heights = new Float64Array(5); this.solids = new Array(5).fill(null);
    this.floors = new Float64Array(5); this.ground = new Float64Array(5); this.last = new Float64Array(5);
    this.slope = { x: 0, z: 0 }; this.bearer = 4;
    // The hedges and walls it was over, or sliding off, a step ago, and those it is now (see passes)
    this.above = new Set(); this.onto = new Set();
    this.reset();
  }
  // Where the wheels are on this model (see createCar): its outermost axles
  // and track, or near enough from its footprint. The model's own meters
  // are `scale` of the street's.
  fit(wheels, width, length, scale = 1) {
    let front = -Infinity, rear = Infinity, track = 0;
    for (const w of wheels ?? []) {
      const p = w.pivot?.position;
      if (!p) continue;
      front = Math.max(front, -p.z * scale); rear = Math.min(rear, -p.z * scale); track = Math.max(track, Math.abs(p.x) * scale);
    }
    if (!(front > rear) || !track) { front = length * .33; rear = -length * .33; track = width * .42; }
    this.layout = [[front, -track], [front, track], [rear, -track], [rear, track], [0, 0]];
    this.wheelbase = front - rear; this.track = track * 2;
    this.last.fill(NaN);
  }
  reset() {
    const m = this.motion;
    m.y = NaN; m.vy = 0; m.aloft = false; m.air = 0; m.lift = 0; m.liftRate = 0; m.sinking = null;
    this.above.clear(); this.onto.clear();
    this.turn = 0; this.spinRate = 0; this.spinning = 0; this.flair = -1; this.free = 0; this.flight = null; this.settle = SETTLE; this.hopping = false;
    this.pitchRate = 0; this.rollRate = 0; this.stomped = STOMP_GAP;
    this.water = false; this.splashed = false; this.under = null; this.over = null; this.floor = NaN; this.held = NaN; this.rate = 0; this.street = true; this.last.fill(NaN);
  }
  // Steering in the air: the nose leans off the way the car flies, and with
  // drift held it spins right round. Let go, it comes straight again, on
  // round to the next whole turn if it was spinning. Returns the heading.
  steer(dt, steering, spinning, travel) {
    if (spinning && Math.abs(steering) > .25) {
      this.spinRate = THREE.MathUtils.damp(this.spinRate, Math.sign(steering) * SPIN, 10, dt);
      this.spinning = Math.sign(this.spinRate);
    } else {
      // (let go part way round a spin, it carries on round rather than back)
      let whole = Math.round(this.turn / WHOLE) * WHOLE;
      if (this.spinning && Math.sign(whole - this.turn) === -this.spinning) whole += this.spinning * WHOLE;
      if (Math.abs(whole - this.turn) < .2) this.spinning = 0;
      this.spinRate = clamp((whole + steering * LEAN - this.turn) * STRAIGHTEN, -SPIN, SPIN);
    }
    this.turn += this.spinRate * dt;
    // (and a trick's wag on top)
    let flair = 0;
    if (this.flair >= 0) {
      this.flair += dt;
      if (this.flair >= FLAIR_TIME) this.flair = -1;
      else flair = Math.sin(this.flair / FLAIR_TIME * WHOLE) * FLAIR;
    }
    return travel + this.turn + flair;
  }
  // A trick in the air (see Drift): landed, it fires a turbo
  trick() {
    if (!this.flight || this.flight.trick) return;
    this.flight.trick = true; this.flair = 0;
  }
  // The drift button's hop (see Drift): off the ground on its springs, on
  // top of whatever the ground was lifting it at (a hop at a ramp's lip goes
  // higher). False if it is already off the ground.
  hop(v) {
    const m = this.motion;
    if (m.aloft || this.free > 0 || !Number.isFinite(m.y)) return false;
    m.vy = Math.max(0, m.vy) + v;
    this.hopping = true;
    return true;
  }
  // The ramp or mound under the car's middle, when that is what it stands on
  get shape() { return this.heights[4] >= this.ground[4] ? this.solids[4]?.shape ?? null : null; }
  // Whether the car's middle is up on something over the street: a ramp, a roof
  get raised() { return this.heights[4] >= this.ground[4]; }
  // How fast the ground under the car's middle rises as it drives over it
  // (m/s), going `vs` north and `vu` east. With its middle out past a
  // ramp's lip and the wheels behind still climbing, the ramp under them:
  // a truck's back axle is meters behind its middle, and it left a ramp
  // with no throw at all, the street under its middle being level.
  groundRate(vs, vu) {
    let i = 4, shape = this.shape;
    if (!shape) {
      const m = this.motion, back = this.bearer, trailing = back < 4 && this.layout[back][0] * (m.speed < 0 ? -1 : 1) < 0;
      shape = trailing && this.heights[back] >= this.ground[back] ? this.solids[back]?.shape ?? null : null;
      i = back;
    }
    if (!shape) return 0;
    // (the slope is per meter east and south: s runs north)
    shapeSlope(shape, this.points[i], this.slope);
    const rate = this.slope.x * vu - this.slope.z * vs;
    return rate > SOAR ? SOAR + (rate - SOAR) * SOAR_SHARE : rate;
  }
  // How much the ground climbs per meter the car goes along `heading`, under its middle
  grade(heading) {
    const shape = this.shape;
    if (!shape) return 0;
    shapeSlope(shape, this.points[4], this.slope);
    return this.slope.x * Math.sin(heading) - this.slope.z * Math.cos(heading);
  }
  // What each wheel stands on: the street, or a roof, a ramp, a mound or a
  // car it could climb onto from where it is, which for a car means coming
  // down on it. `put` down somewhere, it stands no more than a step over the
  // street or the height it was at: a truck picked with its nose in a
  // building's wall was held up by the roof.
  sample(put = false) {
    const m = this.motion, route = m.route, cos = Math.cos(m.heading), sin = Math.sin(m.heading);
    const sp = Math.sin(m.pitch), sr = Math.sin(m.roll), placed = Number.isFinite(m.y) && !put;
    for (let i = 0; i < 5; i++) {
      const [along, across] = this.layout[i], s = m.s + along * cos - across * sin, u = m.u + along * sin + across * cos;
      const p = route.position(s, u, 0);
      this.points[i].x = p.x; this.points[i].z = p.z;
      this.ground[i] = route.height(s, u);
      this.limits[i] = (placed ? m.y + along * sp + across * sr : put && m.y > this.ground[i] ? m.y : this.ground[i]) + STEP;
    }
    // (a car put down is never put on another)
    if (m.scenery) surfacesUnder(m.scenery.values(), this.points, this.limits, this.heights, this.solids, put);
    else { this.heights.fill(-Infinity); this.solids.fill(null); }
    if (!put) m.traffic?.roofsUnder(this.points, this.limits, this.heights, this.solids);
    for (let i = 0; i < 5; i++) this.floors[i] = Math.max(this.ground[i], this.heights[i]);
    this.water = Boolean(route.water?.(m.s, m.u)) && this.heights[4] === -Infinity;
  }
  // Whether no wheel has the quay under it
  afloat() { return this.floors.every((floor, i) => i === 4 || floor <= this.ground[4] + .05); }
  // The height the car's wheels hold it at, pitched and rolled as it is
  // (`bearer`: the wheel that holds it there, or 4 for its belly)
  support() {
    const m = this.motion, sp = Math.sin(m.pitch), sr = Math.sin(m.roll);
    let held = this.floors[4] - BELLY;
    this.bearer = 4;
    for (let i = 0; i < 4; i++) {
      const [along, across] = this.layout[i], at = this.floors[i] - along * sp - across * sr;
      if (at > held) { held = at; this.bearer = i; }
    }
    return held;
  }
  // Which way the ground under the wheels tilts the car, counting a wheel
  // over a drop for as much as the car is slow: at speed it goes off an edge
  // level, slowly it tips over it
  groundTilt(speed) {
    const m = this.motion, f = this.floors, sp = Math.sin(m.pitch), sr = Math.sin(m.roll), hang = clamp(1 - Math.abs(speed) / TIPS, 0, 1);
    const reach = i => {
      const [along, across] = this.layout[i], wheel = m.y + along * sp + across * sr, below = wheel - f[i];
      return below > TRAVEL + STEP ? wheel - below * hang : f[i];
    };
    const fl = reach(0), fr = reach(1), rl = reach(2), rr = reach(3);
    const pitch = Math.atan2((fl + fr - rl - rr) / 2, this.wheelbase), roll = Math.atan2((fr + rr - fl - rl) / 2, this.track);
    return { pitch: clamp(pitch, -PITCH_MOST, PITCH_MOST), roll: clamp(roll, -ROLL_MOST, ROLL_MOST) };
  }
  // One step up and down, after the car has moved along the ground: it keeps
  // to what its wheels stand on, falls where that falls away faster than it
  // can, and lands. `vs`, `vu` is how fast it is going north and east.
  update(dt, vs, vu) {
    const m = this.motion, telemetry = m.audioTelemetry;
    // (a step of no time is a car put down somewhere: on the ground there)
    if (!dt) { m.sinking = null; m.aloft = false; this.flight = null; this.turn = this.spinRate = 0; this.hopping = false; }
    const placed = Number.isFinite(m.y) && dt > 0;
    const above = this.onto; this.onto = this.above; this.above = above; this.onto.clear();
    this.sample(!placed);
    // (put down on the water, it goes on sinking: a run that ended over the
    // river, or a car changed there, left one that drove about on it)
    if (!placed && this.water && this.afloat()) { m.sinking = { time: 0, from: null }; if (!(m.y < this.ground[4])) m.y = this.ground[4]; }
    if (m.sinking) { this.sink(dt); return; }
    // (put down, it sits as the ground under it tilts it)
    if (!placed) { const tilt = this.groundTilt(0); m.pitch = tilt.pitch; m.roll = tilt.roll; }
    // The car's middle going out over a ramp's lip: it leaves with the
    // lip's own throw, whatever its wheelbase. (A truck's front wheels are
    // off the lip while its middle is half way up, and it flew from there:
    // further at 26 m/s, when its back axle caught it up, than at 32.)
    const over = this.shape;
    if (placed && this.over && over !== this.over && this.rate > 0 && m.y - this.held < TRAVEL + STEP) m.vy = Math.max(m.vy, this.rate);
    this.over = over;
    const held = this.support(), rate = this.groundRate(vs, vu);
    let vy = m.vy - (this.hopping ? HOP_GRAVITY : m.vy > 0 ? RISE : FALL) * dt, y = placed ? m.y + vy * dt : held, landing = -1;
    // A curb stepped down (no deeper than the suspension reaches) the wheels
    // follow at once and the body settles after them. Only the street has
    // curbs: a ramp or a mound falls away smoothly, and that is left to
    // gravity, as is anything deeper.
    const street = this.heights.every(h => h === -Infinity), kerbs = street && this.street && placed && !this.free;
    this.street = street;
    const drop = kerbs ? this.held + this.rate * dt - held : 0;
    if (drop > .01 && drop <= TRAVEL && y > held && vy <= this.rate + .5) { m.lift += drop * .8; y = held; }
    // (and stepping up one, the body squats into it)
    else if (drop < -.01 && drop >= -STEP && y <= held) m.lift += drop * .6;
    const contact = y <= held;
    if (!placed) vy = rate;
    else if (contact) {
      // (and if it was coming down, how hard onto the ground under it)
      if (this.free > 0) landing = Math.max(0, rate - vy);
      y = held; vy = rate;
    }
    this.held = held; this.rate = rate;
    // A curb under a wheel thumps (see DriveAudio.bump), front and back
    if (placed && landing < 0 && Math.hypot(vs, vu) > 1) for (let i = 0; i < 4; i++) {
      const step = Math.abs(this.floors[i] - this.last[i]);
      if (step > .05 && step < .5) { telemetry.bump = step; telemetry.bumpSerial++; break; }
    }
    this.last.set(this.floors);
    m.y = y; m.vy = vy;
    // Off the ground once no wheel reaches it, or neither front one does:
    // leaving a ramp's lip on its back wheels it can't steer, and flies on.
    // Down on its belly (on a car's roof, its wheels either side of it) it
    // scrabbles along on it rather than being stuck there.
    const sp = Math.sin(m.pitch), sr = Math.sin(m.roll), reach = i => y + this.layout[i][0] * sp + this.layout[i][1] * sr - this.floors[i];
    const belly = contact && this.floors[4] - BELLY >= held - 1e-6;
    m.aloft = y - held > TRAVEL || (!belly && Math.min(reach(0), reach(1)) > TRAVEL + .1);
    if (contact || m.aloft) this.hopping = false;
    m.airborne = y - this.ground[4] > AIRBORNE && !this.water;
    this.free = contact ? 0 : this.free + dt; this.stomped += dt;
    // On the ground: what it stands on, for where a jump leaves from
    if (contact) { this.floor = held; this.under = this.solids[4]; }
    if (m.aloft && !this.flight) this.takeOff();
    // (its time in the air is the time nothing holds it up: crawled off a
    // lip, its back wheels still on it, a car is falling for a third of a second)
    if (this.flight) { if (!contact) this.flight.time += dt; this.flight.peak = Math.max(this.flight.peak, y); }
    // (down in the water only if no wheel has the quay under it)
    this.splashed = contact && this.water && this.afloat();
    if (landing >= 0) { this.touch(landing); if (this.flight) this.flight.blow = Math.max(this.flight.blow, landing); }
    // A jump is over once the car is down on its wheels. (A truck with its
    // front wheels out past a ramp's lip and its back axle still on it has
    // only begun one: ended there, it was never counted.)
    if (this.flight && contact && (!m.aloft || this.splashed)) this.land(this.flight.blow);
    m.air = m.aloft ? m.air + dt : 0;
    this.settle = Math.min(SETTLE, this.settle + dt);
    this.spring(dt);
  }
  // Where a jump begins: the ground it left and the way it was going, and a
  // named jump it left from (see city-jumps.js)
  takeOff() {
    const m = this.motion, p = m.groundedPosition;
    this.flight = { x: p.x, z: p.z, s: m.s, u: m.u, heading: m.slideHeading ?? m.heading, y: this.floor, time: 0, peak: m.y, speed: Math.abs(m.speed), jump: this.under?.jump ?? null, trick: false, blow: 0 };
    this.turn = 0; this.spinRate = 0; this.spinning = 0; this.flair = -1;
  }
  // Down onto something at `impact` m/s: the body squats as hard as it came
  // down, dust comes up from under it, and a car it came down on takes the blow
  touch(impact) {
    const m = this.motion, telemetry = m.audioTelemetry;
    if (impact > .6) {
      m.liftRate -= impact * SQUAT;
      if (m.jolt) m.jolt.pitchRate -= Math.min(impact, 14) * NOD;
      telemetry.bump = Math.min(.5, .06 + impact * .045); telemetry.bumpSerial++;
      if (impact > HARD_LANDING) m.trauma = Math.min(1, m.trauma + (impact - HARD_LANDING) / 40);
    }
    if (this.splashed) this.splash();
    // (dust from under the wheels, or spray off a wet street: see LooseProps.underfoot)
    else if (impact > DUST && m.props?.bits) {
      const p = m.groundedPosition, v = m.velocity, count = Math.round(clamp(impact * .7, 5, 12));
      const wet = m.props.underfoot === 'spray';
      m.props.bits.burst(wet ? 'spray' : 'landing', p.x, p.y + .2, p.z, v.x * .3, v.z * .3, wet ? count * 2 : count, wet ? 2.4 : 1.5, this.track * .7);
    }
    // Come down on a car: it takes the blow (see CityTraffic.stomp)
    if (impact > STOMP && this.stomped >= STOMP_GAP) {
      const roof = this.solids.find((solid, i) => (solid?.car || solid?.parked) && this.floors[i] === this.heights[i]);
      // (a jump that came down on a roof says so: it did not clear what it was jumping)
      if (roof) { const p = m.groundedPosition; this.stomped = 0; if (this.flight) this.flight.roof = true; m.events.push({ kind: 'stomp', on: roof, impact, x: p.x, z: p.z }); }
    }
  }
  // A jump's end, down on its wheels having come down at `impact` m/s: the
  // nose comes round to the way it is going (well off it, it spins out), and
  // the jump is tallied. It keeps its speed: scrubbing some off made every
  // jump end in a sag.
  land(impact) {
    const m = this.motion, flight = this.flight;
    const turns = Math.round(this.turn / WHOLE), off = this.turn - turns * WHOLE;
    let landing = impact > HARD_LANDING ? 'hard' : 'clean';
    if (this.splashed) landing = 'splash';
    else if (Math.abs(off) > SLIDE_MOST) {
      // Well off the way it is going: the tires take the slide and the spin
      // (see carryKnock), as after a blow
      const travel = m.slideHeading, heading = travel + off, speed = m.speed, along = speed * Math.cos(off);
      m.knock.x += Math.sin(travel) * speed - Math.sin(heading) * along; m.knock.z += -Math.cos(travel) * speed + Math.cos(heading) * along;
      m.knock.spin = clamp(m.knock.spin + this.spinRate * .6, -5, 5);
      m.speed = along; m.slideHeading = heading; landing = 'spun';
    } else if (Math.abs(off) > .12) { this.settle = 0; if (landing === 'clean') landing = 'slid'; }
    m.heading = m.slideHeading + (landing === 'spun' ? 0 : off);
    this.turn = 0; this.spinRate = 0; this.spinning = 0; this.flair = -1;
    // A trick or a spin landed fires a turbo (see Drift): a trick the first
    // stage's, a spin the second's, two or more the third's
    if (landing !== 'spun' && landing !== 'splash') m.drift?.landed(Math.abs(turns) >= 2 ? 3 : turns ? 2 : flight.trick ? 1 : 0);
    if (flight.time >= JUMP_AIR && (flight.speed >= CRAWL || flight.peak - m.y >= DROP)) {
      const p = m.groundedPosition, distance = Math.hypot(p.x - flight.x, p.z - flight.z);
      m.events.push({ kind: 'jump', air: flight.time, distance, height: Math.max(0, flight.peak - flight.y), turns, trick: flight.trick, landing, impact, speed: flight.speed, jump: flight.jump, roof: Boolean(flight.roof), from: flight, x: p.x, z: p.z });
    }
    this.flight = null;
    if (landing === 'splash') m.sinking.from = flight;
  }
  // Into the water: a splash, and down it goes
  splash() {
    const m = this.motion, p = m.groundedPosition;
    m.sinking = { time: 0, from: null };
    m.props?.bits?.burst('spray', p.x, p.y + .1, p.z, 0, 0, 16, 3.2, 3.4);
    m.props?.sounds?.push({ kind: 'splash', strength: 12, x: p.x, z: p.z });
    m.events.push({ kind: 'splash', x: p.x, z: p.z });
  }
  sink(dt) {
    const m = this.motion, sinking = m.sinking;
    sinking.time += dt;
    m.speed *= Math.exp(-dt * 2.2); m.knock.x *= Math.exp(-dt * 3); m.knock.z *= Math.exp(-dt * 3); m.knock.spin *= Math.exp(-dt * 3);
    m.vy = -1.2; m.y = Math.max(this.ground[4] - 2.2, m.y + m.vy * dt); m.aloft = false; m.airborne = false;
    m.pitch = THREE.MathUtils.damp(m.pitch, .3, 1.5, dt);
    if (sinking.time >= SINK && !sinking.done) { sinking.done = true; m.events.push({ kind: 'sunk', from: sinking.from }); }
    this.spring(dt);
  }
  // The body on its springs over the wheels
  spring(dt) {
    const m = this.motion;
    if (!dt) { m.lift = m.aloft ? EXTEND : 0; m.liftRate = 0; return; }
    m.liftRate += (SPRING * ((m.aloft ? EXTEND : 0) - m.lift) - DAMP * m.liftRate) * dt;
    m.lift = clamp(m.lift + m.liftRate * dt, -.2, .14);
  }
  // The nose's pitch and the roll: along the ground on it, along the arc in
  // the air, and round to the ground coming down to it
  tilt(dt, speed) {
    const m = this.motion, ground = this.groundTilt(speed);
    if (m.sinking) return;
    if (!m.aloft) {
      const pitch = THREE.MathUtils.damp(m.pitch, ground.pitch, 10, dt || 1), roll = THREE.MathUtils.damp(m.roll, ground.roll, 9, dt || 1);
      this.pitchRate = dt ? (pitch - m.pitch) / dt : 0; this.rollRate = dt ? (roll - m.roll) / dt : 0;
      m.pitch = pitch; m.roll = roll;
      return;
    }
    // (backing off an edge, the tail leads)
    const arc = clamp(Math.atan2(m.vy, Math.max(1, Math.abs(speed))) * (speed < 0 ? -FOLLOW : FOLLOW), -PITCH_MOST, PITCH_MOST);
    // The arc's tilt as the car lies to it: with its nose turned off the way
    // it flies (see steer) it banks with the arc as much as it pitches, so a
    // spin turns flat rather than wobbling like a top
    const flying = arc * Math.cos(this.turn), banking = -arc * Math.sin(this.turn);
    const near = clamp(1 - (m.y - this.support()) / LEVEL, 0, 1) ** 2;
    const stiff = AIR_SWING + (LAND_SWING - AIR_SWING) * near, damp = 2 * AIR_DAMPING * Math.sqrt(stiff);
    // (held up by its back wheels with the front ones over an edge, it comes
    // all the way round: part of the way, they never came down, and it sat
    // there counted as flying, deaf to the pedals)
    const level = this.free > 0 ? LEVELS : 1;
    this.pitchRate += (stiff * (flying + (ground.pitch - flying) * near * level - m.pitch) - damp * this.pitchRate) * dt;
    this.rollRate += (stiff * (banking + (ground.roll - banking) * near - m.roll) - damp * this.rollRate) * dt;
    m.pitch += this.pitchRate * dt; m.roll += this.rollRate * dt;
    // (held at the most it may lean, it stops turning that way)
    if (Math.abs(m.pitch) > PITCH_MOST) { m.pitch = Math.sign(m.pitch) * PITCH_MOST; this.pitchRate = 0; }
    if (Math.abs(m.roll) > ROLL_MOST) { m.roll = Math.sign(m.roll) * ROLL_MOST; this.rollRate = 0; }
  }
  // Whether the car clears a standing thing (see collideScenery): up on a
  // ramp or over a roof, over furniture, a railing or a parked car, or for
  // anything else high over the street. `contact` is where they would meet.
  passes(solid, contact) {
    const m = this.motion, at = contact?.point ?? m.groundedPosition;
    if (!Number.isFinite(m.y)) return false;
    // (its underside where they would meet: nose up off a ramp, its front
    // clears what the middle of it would not)
    const p = m.groundedPosition, along = (at.x - p.x) * Math.sin(m.heading) - (at.z - p.z) * Math.cos(m.heading);
    const bottom = m.y + clamp(along, -this.wheelbase, this.wheelbase) * Math.sin(m.pitch);
    if (solid.top !== undefined) {
      if (bottom >= roofSurface(solid, at) - STEP || passesUnder(solid, m.y + (m.spec.height ?? 2))) return true;
      // (on it already: up a ramp, over a mound)
      return Boolean(solid.shape) && this.on(solid);
    }
    const street = this.ground[4];
    if (solid.base !== undefined) return bottom >= solid.base + (solid.height ?? 1.2);
    if (solid.prop) return bottom >= propTop(solid);
    if (solid.parked) return bottom >= street + (solid.parked.height ?? 2) || this.on(solid);
    if (solid.tall === undefined) return bottom - street > AIRBORNE;
    if (bottom >= solidTop(solid)) { this.onto.add(solid); return true; }
    // (come down across a hedge, it was put out the whole way in a step. Only
    // one it was over: hopping off a curb at speed, it drove into it.)
    if (!this.above.has(solid) || !(contact?.depth > SLIDE * 2)) return false;
    this.onto.add(solid);
    m.shift(contact.x * SLIDE, contact.z * SLIDE); m.placeAfterCollision();
    return true;
  }
  // Whether a wheel stands on `solid` (a ramp, a mound, a car's roof). A
  // parked car woken under it (see CityTraffic.stomp) is the one it stood on.
  on(solid) {
    const m = this.motion, sp = Math.sin(m.pitch), sr = Math.sin(m.roll), bay = solid?.car?.parked;
    for (let i = 0; i < 5; i++) {
      if (this.solids[i] !== solid && !(bay && this.solids[i] === bay)) continue;
      const [along, across] = this.layout[i];
      if (m.y + along * sp + across * sr >= this.heights[i] - STEP) return true;
    }
    return false;
  }
  // The share of grip the tires have, a moment after landing just off the
  // way the car is going: it slides, then bites
  get grip() { return this.settle >= SETTLE ? 1 : .18 + .82 * this.settle / SETTLE; }
}
