import { STOP_RADIUS, STOP_SECONDS, MOODS, taxiRoute, fareBand, arrivalRating, insideStop } from './taxi-run.js';
import { routeDistance } from './world/nav-graph.js';
import { money as damageMoney, contractProgress, CONTRACT_SECONDS } from './demolition-run.js';
import { distanceText, mileageText, speedNumber, speedUnit } from './units.js';

const compactCash = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });
const money = value => `$${Math.round(value ?? 0).toLocaleString('en-US')}`;
const counted = (value, unit) => `${value} ${unit}${value === 1 ? '' : 's'}`;
const compact = (value, format = money) => Math.abs(value) >= 1000 ? compactCash.format(value) : format(value);
// (a chain's pot, in full until it is too long for its strip)
const pot = (value, format = money) => value >= 1e6 ? compactCash.format(value) : format(value);
const countUp = (shown, total, step) => total < shown ? total : Math.min(total, shown + Math.max(step, (total - shown) * .35));
// What the Drift button says through a drift, as its sparks change (see Drift)
const DRIFT_STATES = ['Drifting', 'Blue', 'Orange', 'Pink'];

function baseHud(run, vehicle, free = false) {
  // (the Drift button shows the charge toward the next stage, then the turbo running down)
  const drift = vehicle.drift, charging = Boolean(drift && vehicle.drifting), turbo = !charging && drift?.boost > 0;
  return { running: run.running, buttons: run.running || free, boostVisible: run.running,
    boosting: run.running ? run.boostActive : vehicle.boosting, drifting: vehicle.drifting,
    driftStage: charging ? drift.stage : turbo ? drift.turboStage : 0, driftCharge: charging ? drift.progress : turbo ? drift.boost : 0,
    driftState: charging ? DRIFT_STATES[drift.stage] : turbo ? 'Turbo' : null, turbo,
    boost: run.boost, boostState: run.running ? run.boostActive ? 'Boosting' : run.boost < .1 ? 'Release' : 'Hold'
      : vehicle.boosting ? vehicle.walker ? 'Sprinting' : 'Boosting' : 'Hold',
    speed: speedNumber(vehicle.speed), speedUnit: speedUnit(), navigation: null, timer: null, stopProgress: null,
    combo: '', party: '', band: '', nextStop: '', mood: '', detail: '', info: '', fareStatus: '', arriving: false, taskUrgent: false, overtime: false,
    strip: null, multiplier: '', pot: '', note: null, tag: '', meter: '' };
}

// The page's card is two small panels, not one that is always there (a
// headset's HUD, under the car, shows all of it: see headsetHudModel).
// `strip` is what the numbers being counted belong to, up for as long as they
// count: 'fare' (the way and the rating's time), 'chain' (its multiplier and
// pot) or 'test' (a test drive's clock).
// `note` is the words: the title, one line under it, and `tag` beside it.
// They come up when `key` is new, go after a few seconds, and come back while
// the car stands still (see CardWords). `hold` keeps them up: an offer by the
// cab, what to do in the ring.
const say = (key, hold = false) => ({ key, hold });

// The waiting fare the cab is closest to, within sight of its ring. Not at
// speed (m/s): driving past a few rings, the card changed every second.
const NEARBY_FARE = 32, PASSING_SPEED = 15;
function nearbyFare(run, vehicle) {
  if (Math.abs(vehicle.speed) > PASSING_SPEED) return run.boarding ?? null;
  const near = customer => Math.hypot(customer.s - vehicle.s, customer.u - vehicle.u);
  return run.boarding ?? run.customers.reduce((best, customer) => near(customer) < NEARBY_FARE && (!best || near(customer) < near(best)) ? customer : best, null);
}
// What a fare waiting by the cab offers: where to, who, how far and for
// how much, the same in a shift and in free drive's standby
function pickupCard(model, run, vehicle, nearby) {
  const band = nearby && fareBand(nearby.length), mood = MOODS[nearby?.mood];
  model.arriving = Boolean(run.boarding);
  model.title = nearby ? `To ${nearby.destination.name}` : '';
  const group = nearby?.passengers > 1 ? `${nearby.passengers} riders` : '';
  model.party = band ? `${group || nearby.name} · ${band.label} · ${distanceText(nearby.length)}` : '';
  model.band = band?.id ?? '';
  model.nextStop = mood ? `${mood.label} · ${mood.rule}` : group ? `${nearby.stops.length} stops · Paid at the last stop` : '';
  model.mood = nearby?.mood ?? '';
  const inRing = nearby && nearby.id !== run.blockedPickup?.id && Math.hypot(nearby.s - vehicle.s, nearby.u - vehicle.u) < STOP_RADIUS;
  model.detail = run.boarding ? 'Boarding...' : inRing ? `Stop to pick up ${group || 'the rider'}` : '';
  // (a special rider's rule matters more than the band, and the fare is on the line above)
  model.info = mood ? 'next' : 'party';
  const fare = nearby && money(nearby.fare + nearby.groupBonus);
  model.fareStatus = nearby ? `Fare ${fare}` : ''; model.tag = fare ?? '';
  model.note = nearby ? say(nearby, true) : null;
}

// Build once per HUD tick. Counting cash and once-only hints must not advance
// separately for the page and the headset.
export function taxiHudModel(run, vehicle, { free = false, shownCash = 0, hint = () => '' } = {}) {
  const model = baseHud(run, vehicle, free);
  model.shownCash = shownCash;
  if (!run.running) return model;
  model.shownCash = countUp(shownCash, run.cash, 25);
  Object.assign(model, { clockLabel: run.overtime ? 'LAST RIDE' : 'TIME', clock: String(Math.ceil(run.timeLeft)), urgent: run.timeLeft <= 15,
    cash: compact(Math.round(model.shownCash)), cashLabel: `Total earned ${money(run.cash)}`,
    fares: counted(run.delivered, 'fare'), status: run.status });
  const stop = run.target, pickup = run.status === 'pickup';
  model.stage = pickup ? 'Pick up' : run.overtime ? 'Last ride' : run.fare.stops.length > 1 ? `Stop ${run.stopIndex + 1} of ${run.fare.stops.length}` : 'Drop off';
  model.taskUrgent = !pickup && run.fareLeft <= 10;
  model.combo = !pickup && run.combo > 1 ? `Combo ×${run.combo}` : '';
  model.stopProgress = { visible: run.hold > 0, label: pickup ? 'Passenger boarding' : 'Passenger drop-off', fraction: Math.min(1, run.hold / STOP_SECONDS) };
  if (!stop) {
    const nearby = nearbyFare(run, vehicle);
    pickupCard(model, run, vehicle, nearby);
    model.title ||= 'Find a passenger';
    model.detail ||= hint(!nearby && 'rings');
    model.note ??= say(`find ${run.delivered}`, Boolean(model.detail));
    return model;
  }
  const length = routeDistance(taxiRoute(vehicle, run.approach(vehicle))), nearStop = insideStop(stop, vehicle);
  model.navigation = { distance: nearStop ? 'Here' : distanceText(length),
    label: nearStop ? 'At the drop-off' : `Drop-off in ${distanceText(length)} by road. The green arrow points to the destination.` };
  model.title = stop.name;
  const remaining = run.legRemaining, rating = arrivalRating(remaining), seconds = Math.ceil(run.ratingSeconds);
  const time = counted(seconds, 'second');
  model.timer = { text: `${rating.label} ${seconds}s`, tone: rating.id, fraction: remaining,
    label: rating.remaining > 0 ? `Arrive within ${time} for a ${rating.label} rating` : `${time} left to reach the stop` };
  model.fareStatus = `Meter ${money(run.remainingFare + run.tips)}`;
  // (the page has it under what is earned, as in Crazy Taxi)
  model.meter = model.fareStatus;
  const mood = MOODS[run.fare.mood];
  model.party = run.fare.passengers > 1 ? `${counted(run.onboard, 'rider')} aboard` : mood ? run.shaken ? `${mood.label} · Bonus lost` : `${mood.label} · ${mood.rule}` : '';
  const next = run.fare.stops[run.stopIndex + 1];
  model.nextStop = next ? `Next · ${next.destination.name} · ${distanceText(next.length)}` : run.fare.passengers > 1 ? 'Last stop' : '';
  // (the way there first: a tip at the pickup used to put the stunts' hint in its place)
  model.detail = nearStop ? Math.abs(vehicle.speed) >= 2.5 ? 'Stop to let the rider out' : 'Dropping off...'
    : run.overtime ? '' : hint(run.fare.passengers > 1 ? 'group' : 'drive') || hint(run.tips > 0 && 'tips');
  model.info = model.nextStop ? 'next' : 'party';
  model.arriving = nearStop;
  model.strip = 'fare'; model.tag = run.fare.stops.length > 1 ? `${run.stopIndex + 1} / ${run.fare.stops.length}` : '';
  model.note = say(run.fare.stops[run.stopIndex], Boolean(model.detail));
  return model;
}

export function demolitionHudModel(run, vehicle, { shownCash = 0, hint = () => '' } = {}) {
  const model = baseHud(run, vehicle);
  model.shownCash = run.running ? countUp(shownCash, run.score, 900) : run.score;
  if (!run.running) return model;
  Object.assign(model, { clockLabel: run.overtime ? 'LAST CHAIN' : 'TIME', clock: run.overtime ? '' : String(Math.ceil(run.timeLeft)),
    overtime: run.overtime, urgent: run.timeLeft <= 10, cash: compact(model.shownCash, damageMoney), cashLabel: `Damage ${damageMoney(run.score)}`,
    fares: run.beatBest ? 'New best!' : run.previousBest > 0 ? `Best ${compact(run.previousBest, damageMoney)}` : `${run.smashed + run.carsHit} smashed`, status: 'demolition' });
  const contracts = run.contracts ?? [], open = contracts.filter(contract => !contract.done);
  if (run.chain > 0) {
    model.stage = `${run.overtime ? 'Last chain' : 'Chain'} ×${run.multiplier}`;
    const hits = counted(run.chain, 'hit');
    model.timer = { text: hits, tone: 'chain', fraction: run.chainLeft, label: `${hits} in the chain` };
    model.fareStatus = damageMoney(run.pending);
    model.title = run.last.label;
    model.party = `+${damageMoney(run.last.value)}`; model.band = 'damage';
    model.nextStop = run.nextStep ? `${run.nextStep} more for ×${run.multiplier + 1}` : 'Max multiplier';
    model.detail = hint(run.multiplier > 1 ? 'bank' : ''); model.info = 'next';
    model.strip = 'chain'; model.multiplier = `×${run.multiplier}`; model.pot = pot(run.pending, damageMoney);
    // (each blow's price is already over the truck)
    if (model.detail) model.note = say('hint', true);
  } else {
    const next = open[0];
    model.stage = next ? 'Contract' : 'Demolition';
    model.timer = { text: `${contracts.length - open.length} / ${contracts.length}`, tone: 'chain', fraction: null,
      label: `${contracts.length - open.length} of ${contracts.length} contracts complete` };
    model.fareStatus = ''; model.title = next ? next.text : 'Smash everything';
    model.party = next ? `${contractProgress(next)}${run.overtime ? '' : ` · +${CONTRACT_SECONDS}s`}` : ''; model.band = next ? 'damage' : '';
    model.nextStop = next ? open.slice(1).map(other => `${other.short} ${contractProgress(other)}`).join(' · ') : contracts.length ? 'All contracts complete' : '';
    model.detail = hint(run.bestChain ? 'time' : 'chain'); model.info = next ? 'party' : 'next';
    model.note = say(next?.id ?? 'done', Boolean(model.detail));
  }
  return model;
}

// A test drive's card (see TestDrive): the clock, and once it is up, the car
// stopping or landing before the player's own takes its place
function testCard(model, test) {
  const seconds = Math.ceil(test.left), stage = test.stage ?? (test.over ? 'Test drive ended' : 'Test drive');
  return Object.assign(model, { task: true, status: 'test', stage, fareStatus: test.price,
    timer: { text: test.clock, tone: seconds <= 15 ? 'slow' : 'chain', fraction: test.fraction, label: test.over ? stage : `${stage}, ${counted(seconds, 'second')} left` },
    title: test.over ? test.landing ? 'Landing...' : 'Stopping...' : test.label, taskUrgent: !test.over && seconds <= 15,
    party: test.over ? `Switching back to the ${test.own}` : test.note, info: 'party', strip: 'test', note: say(`test ${test.label}`, test.over) });
}

// Free drive's HUD, in the runs' panels. The task card only shows when it
// has something to say: a stunt chain going, a job on standby (a cab, with
// the fare it is by, see TaxiRun.standby, or the demolition truck), a test
// drive's clock. The rest of the time the view stays clear.
export function freeHudModel(stunts, vehicle, { taxi = null, demolition = null, test = null, hint = () => '' } = {}) {
  const model = Object.assign(baseHud({ running: false }, vehicle, true), { task: false, status: 'free' });
  if (test?.over) return testCard(model, test);
  if (stunts.shown) {
    // (a jump's name and stars are worth more than the tip, which waits for the next stunt)
    const tip = stunts.last?.named ? '' : hint('chain'), count = counted(stunts.chain, 'stunt');
    return Object.assign(model, { strip: 'chain', multiplier: `×${stunts.multiplier}`, pot: pot(stunts.pot),
      // (a jump or a flying stunt is worth a name. The rest are felt as they happen)
      note: tip ? say('hint', true) : stunts.last?.named ? say(stunts.last) : null, task: true, status: 'chain', stage: `Chain ×${stunts.multiplier}`, fareStatus: money(stunts.pot),
      timer: { text: count, tone: 'chain', fraction: stunts.chainLeft, label: `${count} in the chain` },
      title: stunts.last?.label ?? 'Stunt', party: `+${money(stunts.last?.value)}`, band: 'damage',
      nextStop: stunts.nextStep ? `${stunts.nextStep} more for ×${stunts.multiplier + 1}` : 'Max multiplier', info: tip ? 'next' : 'party', detail: tip });
  }
  const nearby = taxi?.waiting ? nearbyFare(taxi, vehicle) : null;
  if (nearby) {
    pickupCard(model, taxi, vehicle, nearby);
    return Object.assign(model, { task: true, status: 'pickup', stage: 'Pick up',
      stopProgress: { visible: taxi.hold > 0, label: 'Passenger boarding', fraction: Math.min(1, taxi.hold / STOP_SECONDS) } });
  }
  if (test) return testCard(model, test);
  // (the demolition truck on standby: what starts the run, and its contracts)
  if (demolition?.waiting) {
    const contracts = demolition.contracts ?? [];
    return Object.assign(model, { task: true, status: 'standby', stage: 'Demolition', fareStatus: `${Math.round(demolition.timeLeft)}s`,
      note: say('demolition'), title: 'Cause damage to start', party: contracts.length ? `Contracts · ${contracts.map(contract => contract.short).join(', ')}` : '', info: 'party' });
  }
  // (and a cab with no fare near: what starts the shift. Said once as a tip,
  // it left a shift picked on the menus with nothing on screen.)
  if (taxi?.waiting) {
    return Object.assign(model, { task: true, status: 'standby', stage: 'Taxi shift', fareStatus: `${Math.round(taxi.timeLeft)}s`,
      note: say('taxi'), title: 'Find a passenger', party: 'Stop in a ring to start', info: 'party' });
  }
  return model;
}

export function locationHudModel(vehicle, district, cash = '') {
  const degrees = ((vehicle.heading * 180 / Math.PI) % 360 + 360) % 360;
  return { distance: mileageText(vehicle.distance),
    heading: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(degrees / 45) % 8], place: district, cash };
}

export function headsetHudModel(run, location, hint = '') {
  // (free drive's card, when it has one, between the heading and the cash)
  if (!run?.running && run?.task) return { free: true, heading: location.heading, place: location.place, cash: location.cash,
    stage: [run.stage, run.fareStatus].filter(Boolean).join(' · '), title: run.title, distance: run.navigation?.distance ?? '',
    // (a fare's line is the one the page shows: both were too long for it)
    detail: run.detail || (run.status === 'pickup' ? run.info === 'next' ? run.nextStop : run.party : [run.party, run.nextStop].filter(Boolean).join(' · ')),
    timer: run.timer && { text: run.timer.text, tone: run.timer.tone, fraction: run.timer.fraction === null ? null : Math.round(run.timer.fraction * 100) / 100 }, hint };
  if (!run?.running) return { ...location, hint };
  const pickup = run.status === 'pickup', contract = run.status === 'demolition' && run.timer?.fraction === null;
  return { taxi: true, clockLabel: run.clockLabel, clock: run.clock, urgent: run.urgent, cash: run.cash, fares: run.fares,
    stage: [run.stage, run.fareStatus].filter(Boolean).join(' · '), title: run.title,
    distance: pickup ? '' : run.navigation?.distance ?? '',
    detail: pickup || contract ? [run.party, run.detail].filter(Boolean).join(' · ')
      : run.detail || run.nextStop || [run.party, run.combo].filter(Boolean).join(' · '),
    // Whole percents avoid uploading a new canvas texture for tiny bar changes.
    timer: run.timer && { text: run.timer.text, tone: run.timer.tone, fraction: run.timer.fraction === null ? null : Math.round(run.timer.fraction * 100) / 100 }, hint };
}
