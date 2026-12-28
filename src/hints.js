import { carEntry, carPrice } from './cars.js';
import { fleetMoney } from './chooser-model.js';
import { controlHelpDismissed } from './control-help.js';
import { buttonName } from './controls-list.js';
import { ToldHints } from './hud-dom.js';
import { storage } from './settings.js';

const HINT_AFTER = 800, HINT_GAP = 7000;

// Free drive's hints, told once each (how to drift, spin, roll, fly the
// jetpack). They wait their turn: never over another toast and a few seconds
// apart, so what just happened is said first and one hint never wipes out
// another. One that no longer applies when its turn comes (`still`) is
// dropped, to be asked again, and `told` keeps it from being said again once
// it shows. `device` is what the player is holding, and `looking` whether the
// view can be turned.
export function setupHints({ game, vehicle, traffic, taxi, demolition, autodrive, emergency, input, rendering, mouseLook, looking, hasJetpack, device, toast }) {
  const queue = [], button = name => buttonName(name, device());
  let shownAt = -Infinity;
  function hint(text, still, told = null) {
    if (!queue.some(queued => queued.text === text)) queue.push({ text, still, told });
  }
  // (`quiet`: when the toast showing now goes)
  function show(now, quiet) {
    if (!game.started || game.paused || !queue.length || now < quiet + HINT_AFTER || now - shownAt < HINT_GAP) return;
    while (queue.length) {
      const next = queue.shift();
      if (!next.still()) continue;
      toast(next.text); next.told?.(); shownAt = now;
      return;
    }
  }
  const free = () => game.started && game.mode === 'free';
  const driving = () => free() && !vehicle.pilot && !vehicle.walker;

  // The plane's stunts (see Plane): the roll after a while up in the air, and
  // the loop after the first roll
  const flight = new ToldHints('citydriver-flight-hints', storage);
  const flying = () => free() && vehicle.carId === 'plane' && Boolean(vehicle.pilot) && !vehicle.pilot.landed;
  function flew(stunt = null) {
    const { pilot } = vehicle;
    if (!pilot || !flying()) return;
    if (!flight.has('roll') && pilot.aloft > 6 && !pilot.stunt) hint(`${button('roll')} to barrel roll`, flying, () => flight.tell('roll'));
    else if (!flight.has('loop') && stunt === 'Barrel roll') hint(`Double-tap ${button('climb')} to loop the loop`, flying, () => flight.tell('loop'));
  }

  // Jumps, after a landing: how to spin, once a jump has had the air for it,
  // then how to do a trick, and where the city's jumps are kept
  const air = new ToldHints('citydriver-air-hints', storage);
  function jumped(event) {
    if (!free() || event.landing === 'splash') return;
    // (a player who spins or tricks already needs no telling)
    if (event.turns && !air.has('spin')) air.tell('spin');
    if (event.trick && !air.has('trick')) air.tell('trick');
    const which = !air.has('spin') && event.air >= 1 ? 'spin' : air.has('spin') && !air.has('trick') && event.air >= .8 ? 'trick'
      : !air.has('book') && event.jump?.stars ? 'book' : null;
    if (!which) return;
    // (held from the ground it does not spin: see Drift.spinning)
    const text = which === 'spin' ? `In the air, press and hold ${button('drift')} and steer to spin`
      : which === 'trick' ? `Tap ${button('drift')} as you leave a ramp for a trick and a turbo`
      : 'Jumps and their stars are in the pause menu, under Places';
    hint(text, () => driving() && !air.has(which), () => air.tell(which));
  }
  // What a river jump wants, after falling short: most cars clear it flat out, the slow ones with their boost
  function fellShort() {
    if (air.has('river')) return;
    hint(vehicle.stats.topSpeed < 31 ? `The river jump requires a long run-up. Hold ${button('boost')} all the way` : 'The river jump requires a long run-up at full speed',
      () => driving() && !air.has('river'), () => air.tell('river'));
  }

  // Drifting: how to, once the car has been going fast for a while and hasn't
  // drifted, and after the first blue turbo, that there is more to a drift
  // than blue sparks
  const drifts = new ToldHints('citydriver-drift-hints', storage);
  let fastTime = 0;
  function drift(dt) {
    if (!driving() || !vehicle.drift || drifts.has('drift')) return;
    if (vehicle.drifting) { drifts.tell('drift'); return; }
    fastTime += Math.abs(vehicle.speed) > 12 ? dt : 0;
    if (fastTime < 8) return;
    hint(vehicle.driftMode === 'tap' ? `Tap ${button('drift')} while steering to drift · Tap again for a turbo` : `Hold ${button('drift')} and steer to drift · Let go for a turbo`,
      () => driving() && !drifts.has('drift'), () => drifts.tell('drift'));
  }
  function turbo(stage) {
    if (!driving() || !vehicle.drift) return;
    // (a first turbo past blue, and there is nothing to tell)
    if (stage > 1) drifts.tell('stages');
    if (!drifts.has('stages')) hint('Drift for longer: orange, then pink sparks, bigger turbos', () => driving() && !drifts.has('stages'), () => drifts.tell('stages'));
  }

  // On foot, after a moment: the jetpack and the parachute are both on jump
  const pack = new ToldHints('citydriver-jetpack-hint', storage, 'shown');
  const walkingFree = () => free() && Boolean(vehicle.walker) && !pack.has() && hasJetpack();
  let footTime = 0, packAsked = false;
  function jetpack(dt) {
    const { walker } = vehicle;
    // (without it, a jump held in the air says where it is sold, once a visit)
    if (free() && walker && !hasJetpack() && !packAsked && walker.held && !walker.grounded && walker.time - walker.heldAt > .5) {
      packAsked = true;
      hint(`The jetpack is in the Garage · ${fleetMoney(carPrice('jetpack'))}`, () => free() && !hasJetpack());
    }
    if (!walkingFree()) { footTime = 0; return; }
    if ((footTime += dt) < 1.5) return;
    hint(`Hold ${button('jump')} to fly the jetpack · Tap it high up for the parachute`, walkingFree, () => pack.tell());
  }

  // A cab or the demolition truck going by: it can be taken, and what for
  // (from another car, getting out first)
  const jobs = new ToldHints('citydriver-job-hints', storage);
  const working = () => taxi.waiting || demolition.waiting;
  function jobNearby() {
    if (!free() || vehicle.pilot || working() || !traffic.enabled || autodrive.enabled) return;
    for (const { job, car, s, u } of traffic.vehicles) {
      if (!job || jobs.has(job) || !car.visible || Math.hypot(s - vehicle.s, u - vehicle.u) > 25) continue;
      hint(job === 'taxi' ? 'Cab nearby · Get in to start a taxi shift' : 'Demolition truck nearby · Get in to start a run',
        () => free() && !vehicle.pilot && !working() && !jobs.has(job), () => jobs.tell(job));
    }
  }

  // In a fire engine or an ambulance: the siren is on Boost (see
  // EmergencyGear). Sounding it first is as good as being told.
  const siren = new ToldHints('citydriver-siren-hint', storage, 'shown');
  const inEmergency = () => free() && !vehicle.walker && Boolean(carEntry(vehicle.carId).emergency) && !siren.has();
  function sirenOnBoost() {
    if (!inEmergency()) return;
    if (emergency.siren) siren.tell();
    else hint(`Hold ${button('boost')} for the siren · Traffic pulls over`, inEmergency, () => siren.tell());
  }

  // On a first drive with a mouse, how to look round with it (`mouse`: they have)
  const mouse = new ToldHints('citydriver-mouse-look', storage, 'known');
  let lookTime = 0, lookAsked = false;
  function lookAround(dt) {
    if (lookAsked || mouse.has() || !looking() || !mouseLook.mouse.matches || mouseLook.locked || input.gamepad.connected || controlHelpDismissed() || Math.abs(vehicle.speed) < 2) return;
    lookTime += dt;
    if (lookTime < 5) return;
    lookAsked = true;
    hint('Click to look around with the mouse', () => looking() && !mouseLook.locked && !mouse.has());
  }
  // and, backing up for a while for the first time, how to see behind
  const behind = new ToldHints('citydriver-look-behind', storage, 'shown');
  let backing = 0;
  function lookBehind(dt) {
    if (rendering.gaze.behind && !behind.has()) behind.tell();
    if (behind.has() || device() === 'touch' || !looking() || vehicle.walker || vehicle.pilot || vehicle.speed > -2) { backing = 0; return; }
    backing += dt;
    if (backing < 1.5) return;
    backing = -30;
    hint(`Hold ${button('lookBehind')} to look behind`, () => looking() && !behind.has(), () => behind.tell());
  }

  return { flew, jumped, fellShort, turbo,
    // (the mouse was taken: they know)
    looked() { if (!mouse.has()) mouse.tell(); },
    // A step of the simulation, and a frame
    step(dt) { sirenOnBoost(); flew(); drift(dt); jetpack(dt); jobNearby(); },
    frame(dt, now, quiet) { lookAround(dt); lookBehind(dt); show(now, quiet); } };
}
