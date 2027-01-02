import { CARS, carEntry, carPrice } from './cars.js';
import { fleetMoney } from './chooser-model.js';
import { TestDrive, TEST_DRIVE_WARN } from './test-drive.js';

const STOP = { stop: 1 }, LAND = { land: true };

// What the garage lets the player try before buying: a test drive, a couple of
// minutes in a car the fleet doesn't own (see TestDrive), and the jetpack,
// counted only on foot. The car they own stays `game.carId` throughout.
// `bought`: the test car is theirs now. `handBack`: their own car takes its
// place where it stopped. `changed`: what they are in or have on has changed.
export function setupTrials({ game, fleet, vehicle, onFoot, toast, bought, handBack, changed }) {
  const car = new TestDrive(), jetpack = new TestDrive();
  const inCar = () => car.active && !vehicle.walker && vehicle.actor.source === 'garage' && vehicle.carId === car.id;
  const jetpackOn = () => jetpack.active && !jetpack.over;
  const short = id => Math.max(0, carPrice(id) - fleet.balance);
  // Time is up and they are still in it: it stops, or lands itself, and nothing else is heard
  const ending = () => car.over && inCar();
  function stepCar(dt) {
    const { id } = car, { name } = carEntry(id);
    // (another car took its place: the garage's, or a run's)
    if (!inCar() && onFoot.garage?.carId !== id) { car.stop(); return; }
    // (bought meanwhile: theirs to keep driving)
    if (fleet.owned.has(id)) { car.stop(); bought(id); return; }
    const still = Math.abs(vehicle.speed) < .8 && (!vehicle.pilot || vehicle.pilot.landed) && !vehicle.aloft;
    const news = car.update(dt, { inCar: inCar(), still });
    if (news === 'warn') toast(`Test drive · ${TEST_DRIVE_WARN} seconds left`);
    else if (news === 'over') { onFoot.leaving = false; toast(`Test drive ended · ${vehicle.pilot ? 'Landing' : 'Stopping'}`, 'slow'); }
    else if (news === 'gone') { onFoot.dropParked(); toast(`Test drive ended · ${name} returned to the Garage`); changed(); }
    else if (news === 'done') {
      handBack(CARS[id].flies);
      const status = short(id) ? `${fleetMoney(short(id))} more for the ${name}` : `${name} ready to buy`;
      toast(`Back in the ${carEntry(game.carId).name} · ${status}`);
    }
  }
  // (it cuts out when they're up: the parachute is still theirs)
  function stepJetpack(dt) {
    if (fleet.owned.has('jetpack')) { jetpack.stop(); return; }
    const news = jetpack.update(dt, { inCar: true, still: true });
    if (news === 'warn') toast(`Jetpack trial · ${TEST_DRIVE_WARN} seconds left`);
    else if (news === 'over') { toast(`Jetpack trial ended · Buy for ${fleetMoney(carPrice('jetpack'))} in the Garage`, 'slow'); changed(); }
  }
  // The card in the HUD (see freeHudModel): on foot the jetpack's, else the car's
  function card() {
    const flying = jetpackOn() && vehicle.walker, trial = flying ? jetpack : car, { id } = trial;
    if (!trial.active) return null;
    const note = short(id) ? `${fleetMoney(short(id))} to go` : 'Ready to buy in the Garage';
    const shared = { clock: trial.clock, left: trial.left, fraction: trial.fraction, over: trial.over, price: fleetMoney(carPrice(id)) };
    return flying ? { ...shared, stage: 'Jetpack trial', label: 'Jetpack', note }
      : { ...shared, label: carEntry(id).name, landing: Boolean(vehicle.pilot), own: carEntry(game.carId).name, note: carEntry(id).taxi ? 'No fares during a test drive' : note };
  }
  return { car, jetpack, ending, card,
    hasJetpack: () => fleet.owned.has('jetpack') || jetpackOn(),
    // What the car is told once time is up, whatever is pressed
    controls: () => ending() ? vehicle.pilot ? LAND : STOP : null,
    step(dt) { if (car.active) stepCar(dt); if (jetpack.active && vehicle.walker) stepJetpack(dt); } };
}
