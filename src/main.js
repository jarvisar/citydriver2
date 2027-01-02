import './style.css';
import './journey.css';
import './ui.css';
import './layout.css';
import './car.css';
import './menu.css';
import './audio/mixer.css';
import './pause.css';
import './city-ui.css';
import './taxi.css';
import './city-theme.css';
import './hud.css';
import './demolition.css';
import './update-notice.css';
import { fleetMoney, UNSAVED } from './chooser-model.js';
import { menuControls, menuModel, cycleChoice } from './menu-model.js';
import { bindMenuControls, renderMenuControls } from './menu-dom.js';
import { locationHudModel, headsetHudModel, freeHudModel } from './run-hud-model.js';
import { renderLocationHud, renderRunHud } from './run-hud-dom.js';
import { taxiResultModel, demolitionResultModel } from './result-model.js';
import { createRendering } from './rendering.js';
import { setupCameraControls } from './camera-controls.js';
import { Graphics, headsetBrowser } from './graphics.js';
import { setupGraphicsSettings } from './graphics-settings.js';
import { JOURNEYS } from './journeys.js';
import { CARS, GARAGE_IDS, GEAR, STARTING_CAR, carEntry } from './cars.js';
import { setupGarage } from './garage.js';
import { setupTrials } from './trials.js';
import { SEED } from './world/route.js';
import { resolveWorldSeed } from './world/generation.js';
import { CityWeather } from './world/city-weather.js';
import { clockText } from './world/city-time.js';
import { loadSky } from './sky-settings.js';
import { setupSkyControls } from './sky-controls.js';
import { storage, readSetting, saveSetting, readSwitch, saveSwitch } from './settings.js';
import { NightLighting } from './night-lighting.js';
import { LooseProps, solidTop } from './loose-props.js';
import { cityDistrict, citySoundscape, cityHeight, nearestLanePose, journeyStart, lanePose, roadAt, surfaceAt, waterAt, ROAD_LEVEL } from './world/city-route.js';
import { CITY } from './world/city.js';
import { signSheet } from './world/city-signs.js';
import { loadingStage, startupErrorMessage } from './loading-status.js';
import { warmInterface } from './interface-warmup.js';
import { navGraph } from './world/nav-graph.js';
import { CityGuide } from './city-guide.js';
import { placePay } from './city-exploration.js';
import { Pigeons } from './world/city-pigeons.js';
import { setupCityMap } from './city-map-dialog.js';
import { DistrictCard } from './district-card.js';
import { TaxiRun } from './taxi-run.js';
import { FLEET_KEY } from './taxi-fleet.js';
import { CAREER_KEY } from './taxi-career.js';
import { goalProgress } from './taxi-goals.js';
import { TaxiView } from './taxi-view.js';
import { DemolitionRun, DEMOLITION_CAR } from './demolition-run.js';
import { DemolitionView } from './demolition-view.js';
import { DriftEffects } from './drift-effects.js';
import { EmergencyGear } from './emergency.js';
import { StuntChain } from './stunt-chain.js';
import { JumpBook, starText, STAR_PAY } from './jump-book.js';
import { inTheAir, setResidentWindow, skylineRing } from './world/resident.js';
import { PlayerController, prepareCar } from './vehicle.js';
import { OnFoot, EnterMarker } from './on-foot.js';
import { walkingInput, createWalkerModel } from './walker.js';
import { cityWalker } from './world/city-walkers.js';
import { CityTraffic } from './city-traffic.js';
import { CitySight } from './city-sight.js';
import { collideScenery, CameraSight, cameraClearance } from './collision.js';
import { PedestrianContacts } from './world/pedestrian-reactions.js';
import { CityAutodrive as Autodrive } from './city-autodrive.js';
import { Input } from './input.js';
import { touchDrivingInput, thirdPersonDrivingInput, flyingStickInput, pressOnRelease } from './touch-stick.js';
import { setupTouchLayout } from './touch-layout.js';
import { MouseLook } from './mouse-look.js';
import { StickLook, flyingStick } from './stick-look.js';
import { createFullscreen } from './fullscreen.js';
import { DriveAudio } from './audio.js';
import { setupAudioMixer } from './audio/mixer.js';
import { createPaintSample } from './traffic-models.js';
import { FrameClock, FramePacer, MENU_BUDGET, PHYSICS_STEP, STREAM_BUDGET, streamBudget } from './timing.js';
import { setupControlHelp, controlHelpDismissed, updateControlHelp } from './control-help.js';
import { BrowserVR } from './vr.js';
import { VRStatus } from './vr-status.js';
import { moveMenuFocus, confirmMenuFocus, scrollMenu, handleMenuKey } from './menu-focus.js';
import { setupMenuIdle } from './menu-idle.js';
import { setupPauseTabs } from './pause-tabs.js';
import { renderControls, buttonName, flightHelp, headsetControls, jetpackHelp } from './controls-list.js';
import { setupHints } from './hints.js';
import { OnceHints, toastTime } from './hud-dom.js';
import { onUnitsChange, setUnits, unitSystem } from './units.js';
import { WakeLock } from './wake-lock.js';

setupControlHelp();

const $ = selector => document.querySelector(selector);
const MENU_MOVES = ['menuNext', 'menuPrevious', 'menuUp', 'menuDown'];
const MENU_CRUISE_SPEED = 16 * 1.4;
// Steps of the simulation run behind the loading screen (see boot)
const WARM_STEPS = 16;
// What putting the car back on the road costs a run (s)
const RESET_SECONDS = 5;
// How fast a headset's right stick, and the keys on foot in first person, turn the view (rad/s: a controller's is StickLook's)
const TURN_LOOK = 2.4;
// The drive as it stands, read live by the modules set up below. `carId` is the
// garage's pick, and `needsRender` has a paused picture drawn again.
const game = { started: false, paused: false, mode: 'taxi', carId: STARTING_CAR, needsRender: true };
let time = 0, hudTime = 0;
document.body.dataset.mode = game.mode;
const frameClock = new FrameClock(), pacer = new FramePacer(), wakeLock = new WakeLock();
// The last frame's time on the page's thread (ms), and what a frame takes apart from streaming, smoothed
let frameWork = 0, otherWork = 0;
let toastTimer, toastUntil = -Infinity; let sceneReady = false;
// The chosen car outlives the visit, positions and mileage do not. It is
// free drive's car, so a cab is never kept as it (cabs are the shift's: see
// chooseCar), and a save holding one, from when new players had only the
// Taxi, starts in the Surf Wagon.
const carStorageKey = 'citydriver-car', savedCar = readSetting(carStorageKey);
if (savedCar && GARAGE_IDS.includes(savedCar) && !carEntry(savedCar).taxi) game.carId = savedCar;
// (free drive's car, which the garage's pick is too unless that is a cab)
let freeCarId = game.carId;
// The garage's pick: a cab is driven now and becomes the shift's cab,
// anything else is free drive's car from now on
function pickCar(id, fleet) {
  game.carId = id;
  if (carEntry(id).taxi) { fleet.select(id); return; }
  freeCarId = id; saveSetting(carStorageKey, id);
}
// A headset shows toasts in its own HUD (set up in boot).
let echoToast = null;
// A toast goes under the task card's strip while the card is up, and otherwise
// where the card would be. One showing moves with the card as it comes and goes.
// Over the pause menu it is at the bottom, clear of the headings (see hud.css).
function placeToast() {
  const element = $('#toast'), parent = game.started && !game.paused && !$('#taxi-task').hidden ? $('#taxi-task') : $('#app');
  if (element.parentElement !== parent) parent.append(element);
}
const toast = (message, tone = '') => {
  const element = $('#toast'), time = toastTime(message);
  echoToast?.(message, tone, time);
  placeToast();
  // Taxi arrivals take their rating's color: Speedy green, Normal yellow, Slow red.
  element.textContent = message; element.dataset.tone = tone; element.classList.add('show'); clearTimeout(toastTimer); toastUntil = performance.now() + time;
  toastTimer = setTimeout(() => element.classList.remove('show'), time);
};

async function boot() {
  try {
    // Without the fixed app layout, menus and controls are not usable.
    if (getComputedStyle($('#app')).position !== 'fixed') throw new Error('Game styles could not load');
    // `?ao=0` turns soft shading off for this visit, whatever was saved or detected.
    const graphics = new Graphics({ ambientOcclusion: new URLSearchParams(window.location.search).get('ao') === '0' ? false : null });
    // How much of the route stays built is a quality setting too, so it has to
    // be in place before the first world is streamed.
    let inAir = false;
    const keepBuilt = (settings = graphics.settings) => setResidentWindow({ cells: settings.chunks, skyline: skylineRing(settings, inAir) });
    keepBuilt();
    // The stylesheet leaves costly HUD effects out of the lighter levels.
    document.documentElement.dataset.graphics = graphics.levelId;
    graphics.onChange(settings => { keepBuilt(settings); document.documentElement.dataset.graphics = settings.id; });
    const rendering = createRendering($('#scene'), graphics, { showCarSilhouette: () => game.started,
      // (the page's fare arrow has its own WebGL context, which a headset can't see)
      beforeDraw: camera => { if (!vr?.active) taxiView.navigation.update(taxi, vehicle, camera); } });
    const { renderer, scene } = rendering;
    let vr, vrHintTime = 0;
    const vrStatus = new VRStatus(rendering.vrCamera.camera, rendering.vrCamera.anchor);
    rendering.vrCamera.nearLimit = () => vrStatus.visible ? .1 : .2;
    echoToast = (message, tone, time) => { if (vr?.active) vrStatus.toast(message, tone, time); };
    const inHeadset = () => Boolean(vr?.active);
    // What the player is holding, for anything that names a button
    const inputDevice = () => inHeadset() ? 'vr' : document.body.dataset.controller === 'true' ? 'pad' : matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
    const comfortKey = 'citydriver-vr-comfort', comfort = rendering.vrCamera.comfort;
    comfort.enabled = readSwitch(comfortKey);
    function toggleComfort() {
      comfort.enabled = !comfort.enabled; toast(`Comfort vignette ${comfort.enabled ? 'on' : 'off'}`);
      saveSwitch(comfortKey, comfort.enabled);
    }
    const hidden = () => vr?.active ? !vr.visible : document.hidden;
    const fpsCounter = $('#fps-counter');
    let fpsStart = null, fpsFrames = 0;
    function updateFPS(timestamp, rendered) {
      if (fpsCounter.hidden) return;
      if (game.paused || document.hidden || changingJourney) {
        fpsCounter.textContent = 'FPS: paused'; fpsStart = null; fpsFrames = 0; return;
      }
      if (fpsStart === null) { fpsStart = timestamp; fpsFrames = 0; return; }
      if (rendered) fpsFrames++;
      const elapsed = timestamp - fpsStart;
      if (elapsed >= 500) {
        fpsCounter.textContent = `${Math.round(fpsFrames * 1000 / elapsed)} FPS`;
        fpsStart = timestamp; fpsFrames = 0;
      }
    }
    // Between the scene's context being lost and restored nothing can be drawn (see setPaused)
    let graphicsLost = false;
    const GRAPHICS_LOST = 'Graphics stopped working. Reload the game to restart.';
    window.addEventListener('resize', () => { game.needsRender = true; });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) game.needsRender = true; });
    const journey = 'city';
    await loadingStage('furniture');
    const world = new JOURNEYS[journey].World(scene);
    // (at lower levels, and in a standalone headset, small things cast no shadow)
    world.setShadowDetail(graphics.settings.shadowDetail); graphics.onChange(settings => world.setShadowDetail(settings.shadowDetail));
    rendering.addCuller((camera, shadow, fog) => world.cull(camera, shadow, fog));
    // The chase camera stays out of the buildings and above the ground, and
    // following someone on foot, out of the cars
    const sight = new CameraSight(), seen = (from, to, hard) => sight.open(from, to, hard);
    seen.near = (point, reach) => sight.gather(world.chunks.values(), point.x - reach, point.x + reach, point.z - reach, point.z + reach, world.origin, vehicle.walker ? onFoot.sightCars() : null);
    seen.holds = (point, cars) => sight.holds(point, cars);
    rendering.setSightLine(seen);
    rendering.setGround((x, z) => cityHeight(world.origin - z, x), (x, z) => Boolean(vehicle.route.under?.(world.origin - z, x)));
    rendering.setCameraClearance((point, reach) => Math.max(.1, Math.min(
      (point.y - cityHeight(world.origin - point.z, point.x)) * .5,
      cameraClearance(world.chunks.values(), point, world.origin, reach, solidTop))));
    const weather = new CityWeather(scene, loadSky(storage));
    let changingJourney = true, journeyWasPaused = false;
    // What the menus have asked once (see askTwice)
    let asked = null, askedUntil = -Infinity;
    // The menu cruises in a cab; starting either mode applies its own saved car.
    const vehicle = new PlayerController(JOURNEYS[journey].route, journeyStart(), 'taxi'); const audio = new DriveAudio();
    // (the roofs the helicopter can set down on)
    vehicle.scenery = world.chunks;
    const refreshAudioMixer = setupAudioMixer(audio);
    const showSound = enabled => {
      $('#sound').setAttribute('aria-pressed', String(enabled));
      $('#sound').setAttribute('aria-label', enabled ? 'Turn sound off' : 'Turn sound on'); $('#sound').title = enabled ? 'Turn sound off' : 'Turn sound on';
    };
    // Silent until a drive starts. Sound left on last visit is built now and
    // comes back with the first click or key after that.
    // (with the engine of the car it opens on)
    audio.setCar(vehicle.carId, true, vehicle.stats.cruise); audio.setPaused(true); showSound(audio.restore());
    // Free driving starts on; the hidden code only changes the paint.
    vehicle.toggleFreeDriving();
    // One set of driving rules everywhere: the brake holds the car still a
    // moment before reversing, for fares and drop-offs (see vehicle.js)
    vehicle.arcade = true;
    vehicle.setAppearance(journey);
    vehicle.setLights(weather.state.headlights);
    const carDialog = $('#car-dialog'), pauseOverlay = $('#pause-overlay');
    // Focus moved by Tab or a controller scrolls a control into view, but one
    // under the pinned pause header counts as in view already. The menu's
    // scroll padding keeps the header's height clear. It is measured: the
    // header grows with a wrapped line, the update notice and the big-screen zoom.
    const pauseHeader = $('.pause-header');
    const clearPauseHeader = () => { pauseOverlay.style.scrollPaddingTop = `${Math.ceil(pauseHeader.getBoundingClientRect().height) + 8}px`; };
    if (globalThis.ResizeObserver) new ResizeObserver(clearPauseHeader).observe(pauseHeader);
    window.addEventListener('resize', clearPauseHeader);
    const pauseTabs = setupPauseTabs(pauseOverlay);
    const worldMapDialog = $('#world-map-dialog');
    const choosers = [carDialog, worldMapDialog];
    const chooserDialogs = { garage: carDialog, map: worldMapDialog };
    let chooserName = null;
    const openChooser = () => chooserDialogs[chooserName] ?? null;
    // A chooser pauses the drive over the pause screen; closing it restores
    // whatever pause state it found (see the dialogs' close handlers).
    function holdForChooser() {
      if (changingJourney || openChooser()) return false;
      journeyWasPaused = game.paused; setPaused(true); pauseOverlay.hidden = true;
      return true;
    }
    // The pause screen is a menu too: it is up whenever the drive is paused
    // with no chooser over it, and the controller walks it the same way.
    const resultsCard = () => taxi.status === 'over' ? $('#taxi-results') : demolition.status === 'over' ? $('#demolition-results') : null;
    const openPauseMenu = () => resultsCard() ?? (game.paused && !openChooser() ? pauseOverlay : null);
    // The title screen is a menu of its own until a drive begins.
    const openWelcomeMenu = () => !game.started && !game.paused ? $('#welcome') : null;
    const menuIdle = setupMenuIdle({ app: $('#app'), welcome: $('#welcome'), fade: $('#menu-view-fade'), rendering,
      enabled: () => sceneReady && !game.started && !game.paused && !changingJourney && !openChooser() && !vr?.active && !vr?.pending && !document.hidden });
    scene.add(vehicle.car);
    const traffic = new CityTraffic(scene, vehicle.route, vehicle.s, journey, vehicle.u);
    // (and the bus calls at the world's stops)
    traffic.stops = world.busStops;
    // Street furniture knocked loose (see loose-props.js), which loose traffic can knock over too
    const props = new LooseProps(scene, world.materials.props);
    traffic.props = props;
    // (and takes the player on foot, when a car knocks them over. The
    // traffic's roofs are there for a car to come down on)
    vehicle.props = props; vehicle.traffic = traffic;
    // Getting out of the car and into another, in free drive (see on-foot.js),
    // and on foot, a marker over the car they would get into
    // Whether a car turning up in the streets would be seen: in the picture, or
    // just out of it (all round in a headset), with no building before it
    const citySight = new CitySight(), carSpot = rendering.camera.position.clone();
    traffic.sees = (s, u) => {
      const headset = Boolean(vr?.active), lens = headset ? rendering.vrCamera.camera : rendering.camera, at = lens.matrixWorld.elements;
      if (!headset) { carSpot.set(u, ROAD_LEVEL + 1, world.origin - s).project(lens); if (carSpot.z > 1 || Math.abs(carSpot.x) > 1.2 || Math.abs(carSpot.y) > 1.2) return false; }
      return !lens.isPerspectiveCamera || !citySight.hides(world.origin - at[14], at[12], at[13] - ROAD_LEVEL, s, u);
    };
    const onFoot = new OnFoot(vehicle, traffic), enterMarker = new EnterMarker(scene);
    const pedestrianContacts = new PedestrianContacts();
    onFoot.world = world;
    // Pigeons round the benches, which the player puts up on foot or driving
    // by (see city-pigeons.js), with a flutter of wings (see DriveAudio)
    const pigeons = new Pigeons(scene, world.materials.props);
    pigeons.onFlight = (x, z, count) => props.sounds.push({ kind: 'flutter', strength: 6 + count, x, z });
    // (on the pavement, a park or a square: not the road or the water)
    const pigeonGround = (x, z) => surfaceAt(-z, x) === 'pavement' ? cityHeight(-z, x) + .02 : NaN;
    const nightLighting = new NightLighting(scene, renderer);
    const setSkyDetail = ({ id }) => { nightLighting.setDetail(id); weather.precipitation.setDetail(id); };
    setSkyDetail(graphics.settings); graphics.onChange(setSkyDetail);
    // The hour's and the weather's light, sky and streets, on the scene and
    // every car (`now`: shown at once, whatever is paused)
    function applyWeather(now = true) {
      const state = weather.update(time, vehicle, world.origin);
      rendering.setWeather(state, now);
      world.setSky(state); vehicle.setLights(state.headlights); traffic.models.setLights(state.headlights);
      // (and what a footstep kicks up: see Walker.puff)
      props.underfoot = state.snowCover > .3 || state.wetness > .35 ? 'spray' : 'dust';
    }
    // (for a car stopped or changed out over the river: see CarAir.update)
    const outOfRiver = () => { if (vehicle.sinking) recoverCar(); };
    const haltCar = () => { vehicle.speed = 0; vehicle.knock.x = vehicle.knock.z = vehicle.knock.spin = 0; vehicle.pilot?.stop(); vehicle.walker?.stop(); vehicle.update(0, {}); };
    const lightCity = () => { nightLighting.update(world, vehicle, traffic, weather.state); world.lights.update(vehicle.car, weather.state); };
    const drawScene = rendering.render;
    rendering.render = (...args) => {
      lightCity();
      return drawScene(...args);
    };
    // A new place pays, a new kind of place more. No toasts during a run:
    // they cover the task card's instruction (the results say how many, and what they paid).
    const cityGuide = new CityGuide((text, found) => {
      const pay = placePay(found);
      earn(pay);
      if (game.started && game.mode !== 'free') return;
      toast(`${text} · +$${pay}`); audio.cue('discovery');
    }, () => vehicle);
    const taxi = new TaxiRun(storage), taxiView = new TaxiView(scene, storage); cityGuide.taxi = taxi; cityGuide.routeGuide = taxiView.guide;
    // Only a car the player owns comes out of the garage (anything else is a test drive)
    if (!taxi.fleet.owned.has(game.carId)) game.carId = freeCarId = STARTING_CAR;
    // Free drive's stunt chain (see stunt-chain.js)
    const stunts = new StuntChain();
    // Everything the player earns, wherever: the fleet balance that buys cabs,
    // and the career's earnings that set the driver's rank
    function earn(amount) {
      if (!(amount > 0)) return;
      taxi.fleet.credit(amount);
      const promotion = taxi.career.earn(amount);
      if (promotion) promoted(promotion.text);
    }
    // A new rank is said once there is a moment for it: after whatever else has
    // just been said, and not behind a menu (a run's results say it themselves)
    let promotionNews = null;
    const promoted = text => { promotionNews = { text, from: performance.now() + 1400 }; };
    function tellPromotion(now) {
      if (!promotionNews || !game.started || game.paused || now < promotionNews.from || now < toastUntil + 400) return;
      toast(promotionNews.text, 'goal'); audio.cue('goal'); promotionNews = null;
    }
    // (the street map marks the car the player left parked)
    cityGuide.onFoot = onFoot;
    // Demolition: the truck's timed run, scored by the damage it does (see
    // demolition-run.js). While it runs, everything knocked loose is the
    // truck's doing, directly or through what it sent flying; ordinary
    // traffic knocking someone over is not.
    const demolition = new DemolitionRun(storage), demolitionView = new DemolitionView(scene, storage);
    // A drift's smoke, sparks and tire marks, and the flames of a turbo or the boost (see drift.js)
    const driftEffects = new DriftEffects(scene);
    // An emergency vehicle's beacons and siren, while the player drives one
    const emergency = new EmergencyGear();
    // Whether free drive's stunts count: not under autodrive, which would
    // earn for nobody
    const freeStunts = () => game.started && game.mode === 'free' && !autodrive.enabled;
    // (in the demolition truck on standby, the first hit starts the run: see DemolitionRun.begin)
    const wrecking = () => demolition.running || demolition.waiting;
    props.onSmash = (kinds, at) => wrecking() ? demolition.smash(kinds, at) : freeStunts() ? stunts.smashed(kinds, at) : 0;
    // Free drive's jumps: what a landing is worth saying, and how far the
    // city's named jumps have been taken (see jump-book.js)
    const jumpBook = new JumpBook(storage); cityGuide.jumps = jumpBook; cityGuide.refreshJumps();
    traffic.onDamage = (car, closing) => wrecking() ? demolition.damageCar(car, closing) : freeStunts() ? stunts.damaged(car, closing) : 0;
    pedestrianContacts.onKnock = (by, at, kind) => {
      if (by === 'traffic') return;
      if (demolition.running) demolition.pedestrian(at, by, kind);
      else if (freeStunts() && by === 'player') stunts.pedestrian();
    };
    // The street map marks what the open contracts ask for where the city
    // has few of them (trees and lamps are on every street): bus shelters,
    // traffic lights, parked cars and traffic. A fresh list twice a second.
    cityGuide.demolition = demolition;
    let targets = [], targetsAt = -Infinity;
    cityGuide.targets = () => {
      if (performance.now() - targetsAt < 500) return targets;
      targetsAt = performance.now(); targets = [];
      const open = new Set(demolition.contracts.filter(contract => !contract.done).map(contract => contract.id));
      const kinds = [...open.has('shelters') ? ['shelter'] : [], ...open.has('signals') ? ['signal', 'mast'] : []];
      if (kinds.length || open.has('parked')) {
        for (const chunk of world.chunks.values()) for (const collider of chunk.features?.colliders ?? []) {
          if (collider.woken) continue;
          if (collider.prop?.ready ? kinds.includes(collider.prop.pieces[0].kind) : open.has('parked') && collider.parked?.ready) targets.push({ u: collider.x, s: -collider.z });
        }
      }
      if (open.has('takedowns') && traffic.enabled) for (const car of traffic.vehicles) if (car.car.visible && !car.loose) targets.push({ u: car.position.x, s: -car.position.z });
      return targets;
    };
    // In free drive, out of work, the street map shows where it is: the cabs
    // and the demolition truck in the traffic
    cityGuide.jobs = () => game.started && game.mode === 'free' && traffic.enabled && !taxi.waiting && !demolition.waiting
      ? traffic.vehicles.filter(car => car.job && car.car.visible) : [];
    const runOver = () => taxi.status === 'over' || demolition.status === 'over';
    // The garage's paint or livery (see worn in garage.js), on the car under the player or where they parked it
    function dressCar() {
      const { parked } = onFoot;
      if (parked) onFoot.paint(garage.worn(parked.actor.carId));
      else if (!vehicle.walker && vehicle.actor.source === 'garage') vehicle.setPaint(garage.worn(vehicle.carId));
      vehicle.render(0, world.origin); rendering.update(vehicle.car, 0, world.origin); game.needsRender = true;
    }
    // The pause screen lists the shift's goals with live progress (in a
    // demolition run, its contracts and the high score table).
    function renderGoals() {
      if (game.mode === 'demolition') { demolitionView.contracts(demolition); demolitionView.scores(demolition); return; }
      const goals = game.mode === 'taxi' && taxi.status !== 'idle' ? taxi.goals : [], stats = taxi.stats;
      $('#shift-goals').innerHTML = goals.map(goal => {
        const progress = goal.done ? goal.target : goalProgress(goal, stats);
        return `<li data-done="${goal.done}"><span class="goal-check" aria-hidden="true">${goal.done ? '✓' : '○'}</span><span class="goal-copy"><strong>${goal.text}</strong><small>${goal.done ? `+$${goal.bonus} banked` : `${progress} / ${goal.target} · $${goal.bonus}`}</small></span></li>`;
      }).join('');
      $('#goals-summary').textContent = goals.length ? `${goals.filter(goal => goal.done).length} of ${goals.length} complete. Bonuses go directly to your balance.` : '';
    }
    // The pause screen's header names the driver's rank (from everything
    // earned, anywhere) and the fleet balance
    const careerText = () => `${taxi.career.rank.name} · ${fleetMoney(taxi.fleet.balance)}${taxi.fleet.saved && taxi.career.saved ? '' : ` · ${UNSAVED}`}`;
    function renderPauseTiles() {
      $('#pause-career').textContent = careerText();
      garage.renderTile(); cityMap.drawTile();
    }
    // For reporting city generation bugs: ?seed=n loads the same city
    $('#city-seed').textContent = `City seed ${SEED}`;
    const cityMap = setupCityMap({ game, vehicle, onFoot, cityGuide, jumpBook });
    function openCityMap() {
      if (!holdForChooser()) return;
      cityMap.open(); chooserName = 'map';
      if (vr?.active) cityMap.drawCopy();
    }
    const soundScene = { player: vehicle, traffic, props, interior: false, heading: 0 };
    let placeTime = -Infinity, shiftTick = Infinity;
    const autodrive = new Autodrive();
    const touchControls = $('.touch-controls');
    let touchControlsTimer;
    function revealTouchControls() {
      clearTimeout(touchControlsTimer);
      touchControls.classList.remove('autodrive-hidden');
      touchControls.inert = false;
      if (autodrive.enabled) touchControlsTimer = setTimeout(() => {
        touchControls.classList.add('autodrive-hidden');
        touchControls.inert = true;
      }, 3000);
    }
    // Capture taps even when a menu or the joystick handles the event itself.
    window.addEventListener('pointerdown', () => {
      if (autodrive.enabled) revealTouchControls();
    }, { capture: true, passive: true });
    const trafficStorageKey = 'citydriver-traffic';
    traffic.setEnabled(readSetting(trafficStorageKey) !== 'false', vehicle);
    primeMenuDrive();
    $('#traffic').setAttribute('aria-pressed', String(traffic.enabled));
    function toggleTraffic() {
      if (game.started && game.mode !== 'free') return;
      traffic.setEnabled(!traffic.enabled, vehicle);
      traffic.render(1, world.origin);
      $('#traffic').setAttribute('aria-pressed', String(traffic.enabled));
      saveSetting(trafficStorageKey, String(traffic.enabled));
      game.needsRender = true;
    }
    // Drifting held or tapped (see Drift): tapped, one press starts a drift
    // and the next lets it go, for anyone who can't hold it while steering
    const driftModeKey = 'citydriver-drift-mode';
    function setDriftMode(mode) {
      vehicle.driftMode = mode === 'tap' ? 'tap' : 'hold';
      saveSetting(driftModeKey, vehicle.driftMode);
      renderMenuControls(controls()); updateDriveUi(); showControls();
    }
    vehicle.driftMode = readSetting(driftModeKey) === 'tap' ? 'tap' : 'hold';
    // Rumble in a controller, a headset's controllers or a phone (see
    // GamepadInput.rumble): a tick at each drift stage, a push with a turbo, a
    // jolt for a crash or a hard landing. The switch is under Sound.
    const vibrationKey = 'citydriver-vibration';
    let vibration = readSwitch(vibrationKey), crashesFelt = 0;
    function setVibration(on) {
      vibration = on; saveSwitch(vibrationKey, on);
      renderMenuControls(controls());
    }
    // Pay, time and stunt labels over the car. Off, what they show is toasted where a toast can say it.
    const popupsKey = 'citydriver-popups';
    let popups = readSwitch(popupsKey);
    taxiView.labels.enabled = demolitionView.labels.enabled = popups;
    function setPopups(on) {
      popups = on; taxiView.labels.enabled = demolitionView.labels.enabled = on;
      saveSwitch(popupsKey, on);
      renderMenuControls(controls());
    }
    // The chevrons on the road to a fare's drop-off
    const routeGuideKey = 'citydriver-route-guide';
    taxiView.guide.enabled = readSwitch(routeGuideKey);
    function setRouteGuide(on) {
      taxiView.guide.enabled = on; saveSwitch(routeGuideKey, on);
      renderMenuControls(controls());
    }
    function rumble(strong, weak, seconds) {
      if (!vibration || !game.started || game.paused) return;
      if (vr?.active) input.xr.rumble(Math.max(strong, weak), seconds);
      else if (input.gamepad.connected) input.gamepad.rumble(strong, weak, seconds);
      // (a phone buzzes, a little longer the harder)
      else if (matchMedia('(pointer: coarse)').matches) navigator.vibrate?.(Math.round(seconds * 1000 * Math.max(strong, weak)));
    }
    function primeMenuDrive() {
      if (game.started) return;
      // Reveal the menu already cruising, at a speed that respects traffic.
      vehicle.speed = MENU_CRUISE_SPEED;
      const state = autodrive.update(vehicle, traffic, MENU_CRUISE_SPEED, 0);
      vehicle.speed = state.touchDrive.amount * vehicle.stats.topSpeed;
      vehicle.update(0, state);
    }
    let freeTraffic;
    // Each mode dresses the interface in its own accent (see city-theme.css):
    // taxi yellow, demolition orange and free-drive teal
    function modeUi() {
      document.body.dataset.mode = game.mode;
      const run = game.mode !== 'free';
      // (in a shift the garage is the cabs, for the next one. Demolition brings its own truck)
      $('#change-car').hidden = game.mode === 'demolition';
      // A run ends with End shift or End run, and its results; a shift has no
      // restart (the next starts with a fare)
      $('#end-run').hidden = !run; $('#restart-run').hidden = game.mode === 'taxi';
      // (free drive's makes a new city, asked twice: a controller's Y gets in and out of cars there,
      // and it comes last, well away from Resume)
      renderMenuControls(controls());
      if (run) $('#drive-heading').after($('#restart-run'), $('#end-run')); else $('#reset-car').after($('#restart-run'));
      $('#drive-heading').textContent = { free: 'Free drive', taxi: 'Shift', demolition: 'Run' }[game.mode];
      $('#goals-panel').hidden = !run; $('#goals-heading').textContent = game.mode === 'demolition' ? 'Contracts' : 'Shift goals';
      $('#shift-goals').setAttribute('aria-label', $('#goals-heading').textContent);
      $('#scores-panel').hidden = game.mode !== 'demolition';
      $('#taxi-clock-label').textContent = 'TIME';
      $('#taxi-clock').setAttribute('aria-label', game.mode === 'demolition' ? 'Seconds remaining' : 'Seconds left in the shift');
      vrStatus.setAccent(standbyJob() ?? game.mode);
      // Residents cost a fine in a demolition run: they glow red, through props too
      world.setPeopleAlert(game.mode === 'demolition', rendering.stencil);
      // (and dive out of the truck's way)
      pedestrianContacts.dodge = game.mode === 'demolition';
      renderGoals(); updateCarUi();
    }
    // (`at`, where to put it back instead: the run at a jump that ended in the river)
    function recoverCar(penalty = false, at = null) {
      const pose = at ? nearestLanePose(at.s, at.u, at.heading) : nearestLanePose(vehicle.s, vehicle.u, vehicle.heading);
      vehicle.s = pose.s; vehicle.u = pose.u; vehicle.heading = pose.heading;
      // (on foot, stood on the lane: from a roof they were left up at its height, and fell)
      vehicle.pilot?.land(); vehicle.walker?.takeOver(); haltCar();
      onFoot.approach = onFoot.boarding = null;
      const run = demolition.running ? demolition : taxi;
      if (penalty) toast(run.penalize(RESET_SECONDS) ? `Reset −${RESET_SECONDS}s` : 'Back on the road');
      taxi.hold = 0;
      // (the streets round the new spot at once, as ever; its skyline in the frames' budget, the far city standing in)
      world.update(vehicle.s, vehicle.u, { skyline: false }); vehicle.render(0, world.origin); rendering.snap(); game.needsRender = true;
    }
    // Into car `id` where the player is (on the road nearby if they were on
    // foot or flying), unless they're already in it. The swap is a cut
    // through dark: under the camera it popped from one car to the other.
    function takeCar(id) {
      if (vehicle.carId === id && !vehicle.walker && !onFoot.borrowed && !onFoot.bay) { vehicle.setPaint(garage.worn(id)); return; }
      // (the title's cars were built behind the loading screen: see prepared)
      const model = prepared.get(id); prepared.clear();
      dipToDark(); onFoot.setCar(id, { paint: garage.worn(id), model }); recoverCar();
    }
    // Free drive in a cab the fleet owns is a taxi on standby: the fares wait
    // round it, and stopping in a ring starts a shift there and then (see
    // TaxiRun.standby). So is a cab taken from the traffic. Getting out, or
    // into anything else, puts it away. A cab the fleet doesn't own is only a
    // test drive. The demolition truck is the same: the run's clock waits for
    // the first thing it hits (see DemolitionRun.standby).
    const prepared = new Map();
    const ownCab = id => carEntry(id).taxi && taxi.fleet.owned.has(id);
    const streetCar = () => vehicle.actor.source !== 'garage';
    const workingCab = () => carEntry(vehicle.carId).taxi && (streetCar() || ownCab(vehicle.carId));
    const standbyJob = () => taxi.waiting ? 'taxi' : demolition.waiting ? 'demolition' : null;
    const onStandby = () => game.started && game.mode === 'free' && !autodrive.enabled && !vehicle.walker;
    const cabbing = () => onStandby() && workingCab();
    const trucking = () => onStandby() && vehicle.carId === DEMOLITION_CAR;
    function syncStandby() {
      if (cabbing() && taxi.status === 'idle') taxi.standby(vehicle);
      else if (!cabbing() && taxi.waiting) taxi.stop();
      if (trucking() && demolition.status === 'idle') demolition.standby();
      else if (!trucking() && demolition.waiting) demolition.stop();
      const standby = String(standbyJob() ?? false);
      if (document.body.dataset.standby === standby) return;
      document.body.dataset.standby = standby;
      // (the headset's menus and HUD take its accent too)
      vrStatus.setAccent(standbyJob() ?? game.mode);
    }
    // A taxi shift from a menu: into the player's cab where they are, on
    // standby, so the clock starts with the first fare as it does in free
    // drive. A cab they took off the street stays theirs.
    function beginTaxi() {
      if (changingJourney) return;
      leaveRun(); menuIdle.stop(); game.started = true; stopAutodrive(); trials.car.stop();
      if (vehicle.walker || !workingCab() || !streetCar()) takeCar(taxi.fleet.selected);
      taxi.stop(); taxiView.reset();
      showFree();
    }
    // Demolition from a menu: the truck where they are, on standby, its clock
    // waiting for the first thing it hits. The furniture and parked cars a
    // previous go knocked about are put back.
    function beginDemolition() {
      if (changingJourney) return;
      leaveRun(); menuIdle.stop(); game.started = true; stopAutodrive(); trials.car.stop();
      props.reset(); stunts.bank(); stuntEvents(stunts.drainEvents());
      if (vehicle.walker || vehicle.carId !== DEMOLITION_CAR) takeCar(DEMOLITION_CAR);
      demolition.stop(); demolitionView.reset(); driftEffects.reset();
      showFree();
    }
    // What a job on standby asks, said on getting into its car
    const standbyText = job => job === 'taxi' ? 'Stop in a ring to start' : 'Cause damage to start';
    // Into a cab or the demolition truck off the street: its job
    function tellJob() {
      const job = carEntry(vehicle.carId).taxi ? 'taxi' : vehicle.carId === DEMOLITION_CAR ? 'demolition' : null;
      if (job && streetCar() && game.mode === 'free') toast(`${carEntry(vehicle.carId).name} · ${standbyText(job)}`);
    }
    // Either run, once its first fare is aboard or its first hit lands: on,
    // wherever the car is, in traffic. (Traffic already on is left as it is:
    // turning it on again puts every car somewhere new, the one just hit too.)
    function startRun(mode) {
      if (freeTraffic === undefined || game.mode === 'free') freeTraffic = traffic.enabled;
      stunts.bank(); stuntEvents(stunts.drainEvents());
      game.mode = mode; outAfter = false;
      if (!traffic.enabled) traffic.setEnabled(true, vehicle);
      if (mode === 'taxi' && ownCab(vehicle.carId) && !streetCar()) taxi.fleet.select(vehicle.carId);
      cityGuide.lately = []; document.body.dataset.standby = 'false';
      // (what a demolition run's promotion is judged from: see TaxiCareer.promotion)
      demolition.earnedBefore = taxi.career.earnings;
      $('#traffic').setAttribute('aria-pressed', 'true'); $('#autodrive').setAttribute('aria-pressed', 'false');
      modeUi(); updateHud();
    }
    // (autodrive is free drive's alone)
    function stopAutodrive() {
      if (autodrive.enabled) { autodrive.toggle(); revealTouchControls(); }
      autodrive.reset();
    }
    // Free drive from the title, in the garage's car
    function beginFree({ preserveInput = false } = {}) {
      if (changingJourney) return;
      menuIdle.stop(); leaveRun(); game.started = true;
      // (in their own car: a cab picked in the garage was for the shift)
      if (carEntry(game.carId).taxi) game.carId = freeCarId;
      autodrive.reset(); takeCar(game.carId);
      showFree({ preserveInput });
    }
    // Free drive after a run, in whatever the run left the player in, where
    // they are: nothing is swapped or moved. A run ended by getting out
    // (`outAfter`) gets them out now.
    let leaveUntil = -Infinity, outAfter = false;
    function keepDriving() {
      if (changingJourney) return;
      leaveRun(); game.started = true; showFree();
      if (outAfter) { outAfter = false; const said = onFoot.use(); if (said) toast(said); changedCar(); }
    }
    // Ends any run (unrecorded, as a run left half way always was) and puts
    // free drive's traffic setting back
    function leaveRun() {
      const wasRun = taxi.running || taxi.status === 'over' || demolition.running || demolition.status === 'over';
      if (!taxi.waiting) taxi.stop();
      if (!demolition.waiting) demolition.stop();
      game.mode = 'free';
      if (wasRun && freeTraffic !== undefined && freeTraffic !== traffic.enabled) traffic.setEnabled(freeTraffic, vehicle);
    }
    function showFree({ preserveInput = false } = {}) {
      $('#traffic').setAttribute('aria-pressed', String(traffic.enabled)); $('#autodrive').setAttribute('aria-pressed', String(autodrive.enabled));
      $('#taxi-results').hidden = true; $('#demolition-results').hidden = true; $('#welcome').classList.add('hidden');
      rendering.useCameraProfile(vehicle.walker ? 'walking' : 'driving', true); updateViewUi();
      syncStandby(); taxiView.render(taxi, vehicle, world.origin, time); setPaused(false, { preserveInput }); modeUi(); updateHud();
    }
    // A run ended early from the pause menu: its results, as when time runs out
    function endRun() {
      if (taxi.running) { taxi.finish(); for (const event of taxi.drainEvents()) taxiEvent(event); }
      else if (demolition.running) { demolition.finish(); demolitionEvents(demolition.drainEvents()); }
    }
    // The title's main button
    function start() {
      if (game.paused || changingJourney || game.started) return;
      beginTaxi();
    }
    function setPaused(value, { preserveInput = false } = {}) {
      // The drive stays paused while the graphics are lost: Resume used to
      // start it again with nothing drawn.
      const refused = !value && graphicsLost;
      if (refused) value = true;
      menuIdle.stop();
      const was = game.paused;
      asked = null; game.paused = value; if (!preserveInput) input.clear(); frameClock.suspend();
      if (!game.paused && autodrive.enabled && !game.started) beginFree();
      if (!game.paused) fullscreen.resume();
      if (game.paused) { clearTimeout(toastTimer); $('#toast').classList.remove('show'); }
      // (the picture may get better here, unseen: see Graphics.rest)
      if (game.paused && !was) graphics.rest(performance.now());
      // (the title screen is silent: sound begins with the drive)
      audio.setPaused(game.paused || !game.started);
      pauseOverlay.hidden = !game.paused; delete pauseOverlay.dataset.peek; $('#pause').setAttribute('aria-pressed', String(game.paused)); $('#pause').setAttribute('aria-label', game.paused ? 'Resume' : 'Pause');
      $('#pause .control-label').textContent = game.paused ? 'resume' : 'pause';
      // (the menu opens on its first page, at the top, and is as it was left once the garage or the map closes over it.
      // From the title it is only the settings: see pause.css)
      if (game.paused) {
        $('#pause-heading').textContent = game.started ? 'Paused' : 'Settings'; pauseOverlay.dataset.title = String(!game.started);
        renderMenuControls(controls()); showControls(); skyControls.refresh();
        if (!was) pauseTabs.select(game.started ? 'drive' : 'settings');
        renderGoals(); renderPauseTiles(); $('#resume').focus({ preventScroll: was });
      } else if (was && !game.started) $('#menu-settings').focus();
      else $('#pause').blur();
      if (refused) toast(GRAPHICS_LOST);
    }
    function showControls() {
      const device = inputDevice();
      renderControls($('#controls-list'), device === 'vr' ? 'keys' : device, {
        swapped: touchLayout.swapped, tap: vehicle.driftMode === 'tap', overhead: !rendering.camera.isPerspectiveCamera,
      });
    }
    function updateJourneyUi() {
      const data = JOURNEYS[journey];
      document.body.dataset.journey = journey;
      $('.location-title').textContent = data.label;
      $('.location svg text').textContent = data.routeNumber;
      $('#scene').setAttribute('aria-label', data.canvas);
      document.querySelector('meta[name="theme-color"]').content = '#263b47';
    }
    const garage = setupGarage({ game, fleet: taxi.fleet, career: taxi.career, vehicle, shopping, dress: dressCar, toast, cue: name => audio.cue(name),
      actions: { chooseCar, chooseCab, buyCar, testDrive: startTestDrive, useGear } });
    // Free drive's two buttons climb and descend in the helicopter, and jump
    // and sprint on foot (Space and Shift do, see Input), and are named for it
    const driveButtons = { driving: [['Drift'], ['Boost']], flying: [['Climb', 'Hold'], ['Descend']], walking: [['Jump', 'Hold to fly'], ['Sprint']] };
    let driveMode = null, driveMachine = null, driveTap = null, driveJet = null;
    function updateDriveUi() {
      const free = game.started && game.mode === 'free', mode = free && vehicle.pilot ? 'flying' : free && vehicle.walker ? 'walking' : 'driving';
      // (the helicopter and the plane fly on the same buttons, but the stick's help differs)
      if (mode === driveMode && vehicle.carId === driveMachine && vehicle.driftMode === driveTap && trials.hasJetpack() === driveJet) return;
      driveMode = mode; driveMachine = vehicle.carId; driveTap = vehicle.driftMode; driveJet = trials.hasJetpack(); document.body.dataset.flying = String(mode === 'flying'); document.body.dataset.walking = String(mode === 'walking');
      if (game.started) rendering.useCameraProfile(mode === 'walking' ? 'walking' : 'driving');
      updateViewUi();
      ['handbrake', 'boost'].forEach((key, i) => {
        const button = $(`[data-drive-button="${key}"]`), [label, given] = driveButtons[mode][i];
        const hint = mode === 'walking' && key === 'handbrake' && !trials.hasJetpack() ? 'Tap' : given;
        button.querySelector('span').textContent = label;
        // (and what the Drift button says when it has no drift to show: see renderRunHud)
        if (hint) { const small = button.querySelector('small'); small.textContent = hint; small.dataset.idle = hint; }
      });
      $('.controls .control-label').textContent = mode === 'walking' ? 'walk' : mode === 'flying' ? 'fly' : 'drive';
    }
    // Getting out, and into the car within reach: the button beside Jump and
    // Sprint, which is E's and Y's prompt too, says which (see OnFoot.offer)
    const useButton = $('#use-car');
    function updateUseUi() {
      const offer = game.started && !game.paused && game.mode === 'free' && !trials.ending() ? onFoot.offer() : null;
      if (useButton.hidden !== !offer) useButton.hidden = !offer;
      if (!offer) return;
      // (stopping fast, or landing high up, a second press jumps out: see OnFoot.bail and jump)
      const stopping = offer.flying ? 'Landing' : 'Stopping';
      const own = offer.own && (carEntry(offer.car.actor.carId).flies ? `Your ${offer.name.toLowerCase()}` : 'Your car');
      const label = offer.out ? offer.bail ? 'Jump out' : offer.stopping ? stopping : 'Get out' : 'Get in', detail = offer.out ? offer.bail ? stopping : '' : own || offer.name;
      // (lit and named on foot, by a car to get into: see hud.css)
      const enter = String(!offer.out);
      if (useButton.dataset.enter !== enter) useButton.dataset.enter = enter;
      // (and wide for any more words than a round button holds)
      const wide = String(label !== 'Get out');
      if (useButton.dataset.wide !== wide) useButton.dataset.wide = wide;
      if (useButton.querySelector('span').textContent !== label) useButton.querySelector('span').textContent = label;
      if (useButton.querySelector('small').textContent !== detail) useButton.querySelector('small').textContent = detail;
    }
    pressOnRelease(useButton, () => action('use'));
    // After getting in or out: the buttons, the camera and the HUD follow
    function changedCar() {
      updateCarUi(); updateUseUi(); game.needsRender = true;
    }
    function updateCarUi() { updateDriveUi(); garage.showPick(); }
    // One garage car at a time: the new one takes the player where they are,
    // in the nearest lane if they were on foot, and the parked one goes
    function swapCar(id) {
      const walked = onFoot.walking;
      onFoot.setCar(id, { paint: garage.worn(id) }); vehicle.render(0, world.origin);
      if (walked) recoverCar(); else outOfRiver();
      autodrive.reset();
      rendering.update(vehicle.car, 0, world.origin);
      updateCarUi(); updateHud(); game.needsRender = true;
    }
    // A car picked, bought or test driven goes straight to the drive, wherever the garage was opened from
    function leaveGarage() {
      journeyWasPaused = false; garage.close();
    }
    // A car the fleet owns, from the garage (`bought`: just now)
    function chooseCar(id, bought = false) {
      if (!shopping() || !CARS[id] || !taxi.fleet.owned.has(id)) return;
      // (from a run's results, a cab is for the next shift, and anything else is free drive)
      if (runOver() && carEntry(id).taxi) { chooseCab(id, bought); return; }
      settleRun(); leaveGarage();
      // (bought while test driving it, it is theirs where it is)
      if (trials.car.id === id) trials.car.stop();
      const here = (!vehicle.walker && vehicle.actor.source === 'garage' && vehicle.carId === id) || onFoot.garage?.carId === id;
      if (id === game.carId && here) return;
      pickCar(id, taxi.fleet);
      if (game.started && !here) swapCar(id);
      else {
        // (bought on the title: straight into it, as a test drive goes, a cab on standby)
        if (!game.started && bought) { if (carEntry(id).taxi) beginTaxi(); else beginFree(); }
        updateCarUi(); updateHud();
      }
      const next = carEntry(id).taxi ? game.started ? ` · ${standbyText('taxi')}` : ' for taxi shifts' : CARS[id].flies ? ` · ${flightHelp(CARS[id].kind, inputDevice())}` : '';
      toast(`${carEntry(id).name} ${bought ? 'purchased' : 'selected'}${next}`, bought ? 'goal' : '');
    }
    // The whole garage is open but for a run under way
    function shopping() { return !game.started || game.mode === 'free' || runOver(); }
    // A run's results put away, for a car out of the garage they opened
    function settleRun() { if (runOver()) { leaveRun(); showFree(); } }
    // In a taxi shift the garage holds only the cabs (see garageModel): one
    // picked or bought there drives the next shift, and this one carries on in
    // the cab it started with, back on the pause screen.
    function chooseCab(id, bought = false) {
      if (!bought && !taxi.fleet.select(id)) return;
      garage.close(); updateCarUi();
      const message = `${carEntry(id).name} ${bought ? 'purchased' : 'selected'}`;
      if (runOver()) { garage.renderBank(`${message} · `); return; }
      toast(`${message} for the next shift`, bought ? 'goal' : '');
    }
    function buyCar(id) {
      if ((!shopping() && !(game.mode === 'taxi' && carEntry(id).taxi)) || !taxi.fleet.buy(id)) return;
      audio.cue('goal');
      // (a cab bought is the next shift's: see TaxiFleet.buy)
      if (!shopping()) chooseCab(id, true);
      else if (GEAR[id]) { trials.jetpack.stop(); settleRun(); leaveGarage(); if (!game.started) beginFree(); toast(`Jetpack purchased · ${jetpackHelp(inputDevice())}`, 'goal'); updateCarUi(); }
      else chooseCar(id, true);
    }
    // Owned gear, picked in the garage: how to use it
    function useGear() { settleRun(); leaveGarage(); if (!game.started) beginFree(); toast(jetpackHelp(inputDevice())); }
    const trials = setupTrials({ game, fleet: taxi.fleet, vehicle, onFoot, toast, changed: changedCar,
      bought(id) { pickCar(id, taxi.fleet); updateCarUi(); },
      // (through a moment of dark. Something that flew may be on a roof or in a park, so theirs goes in the nearest lane.)
      handBack(flew) {
        dipToDark();
        onFoot.setCar(game.carId, { paint: garage.worn(game.carId) }); haltCar();
        if (flew || vehicle.sinking) recoverCar(); else { vehicle.render(0, world.origin); rendering.snap(); }
        changedCar(); updateHud();
      } });
    function startTestDrive(id) {
      if (!shopping() || !(CARS[id] || GEAR[id])) return;
      const cost = taxi.fleet.testDriveCost(id);
      if (!taxi.fleet.testDrive(id)) return;
      settleRun(); leaveGarage();
      if (!game.started) beginFree();
      if (GEAR[id]) {
        trials.jetpack.start(id);
        toast(`Jetpack trial · ${trials.jetpack.clock}${cost ? ` · −${fleetMoney(cost)}` : ''} · ${jetpackHelp(inputDevice())}`);
        updateCarUi(); return;
      }
      trials.car.start(id);
      swapCar(id);
      // (the task card has the car and the time left)
      const news = [cost && `−${fleetMoney(cost)}`, CARS[id].flies && flightHelp(CARS[id].kind, inputDevice())].filter(Boolean).join(' · ');
      if (news) toast(news);
    }
    // A cut through dark, for swapping the car under the player
    function dipToDark() {
      const fade = $('#menu-view-fade');
      fade.style.transition = 'none'; fade.style.opacity = '1';
      requestAnimationFrame(() => requestAnimationFrame(() => {
        fade.style.transition = 'opacity .5s'; fade.style.opacity = '0';
        fade.addEventListener('transitionend', () => { fade.style.transition = ''; }, { once: true });
      }));
    }
    // (closing it goes back to whatever opened it: the pause screen's row, or the results' button)
    let garageReturnFocus = null;
    function openCars() {
      if (game.started && game.mode === 'demolition' && !runOver()) { toast('Garage unavailable during demolition runs'); return; }
      // (pausing focuses Resume, so note the focus first)
      const focus = document.activeElement;
      if (!holdForChooser()) return;
      garageReturnFocus = focus;
      garage.open(); chooserName = 'garage';
    }
    // Back, from a chooser (Escape, B): out of a car's offer to the garage,
    // else out of the chooser. Its close button always closes it.
    function backOut(chooser) {
      if (chooser !== carDialog || !garage.back()) chooser.close();
    }
    async function action(name) {
      if (name === 'exitVR') { if (vr?.active) await vr.toggle(); return; }
      if (name === 'recenterVR') { rendering.vrCamera.recenter(); return; }
      if (vr?.active && name.startsWith('vrMenu')) {
        if (name === 'vrMenuConfirm') vrStatus.activate();
        else vrStatus.move(name);
        return;
      }
      if (name === 'fps') {
        fpsCounter.hidden = !fpsCounter.hidden;
        fpsCounter.textContent = 'FPS: ...'; fpsStart = null; fpsFrames = 0;
        return;
      }
      if (name === 'fullscreen') { await fullscreen.toggle(); return; }
      if (changingJourney) return;
      const chooser = openChooser();
      if (chooser) {
        if (name === 'menuClose' || (vr?.active && name === 'pause')) backOut(chooser);
        else if ((name === 'car' && chooser === carDialog) || (name === 'map' && chooser === worldMapDialog)) chooser.close();
        if (MENU_MOVES.includes(name)) moveMenuFocus(chooser, name);
        if (name === 'menuConfirm') confirmMenuFocus(chooser);
        return;
      }
      // The pause screen is not modal, so it takes the menu actions and leaves
      // the drive's own shortcuts, such as the garage and the map, to the
      // handling below. B closes it the way it closes a chooser.
      const pauseMenu = openPauseMenu();
      if (pauseMenu && name.startsWith('menu')) {
        if (name === 'menuClose') { if (!runOver()) setPaused(false); }
        else if (name === 'menuTabNext' || name === 'menuTabPrevious') { if (pauseMenu === pauseOverlay && game.started) pauseTabs.step(name === 'menuTabNext' ? 1 : -1); }
        else if (name !== 'menuConfirm') moveMenuFocus(pauseMenu, name);
        else confirmMenuFocus(pauseMenu, pauseMenu === pauseOverlay ? $('#resume') : pauseMenu.querySelector('button'));
        return;
      }
      const welcomeMenu = openWelcomeMenu();
      if (welcomeMenu && name.startsWith('menu')) {
        if (name === 'menuConfirm') confirmMenuFocus(welcomeMenu, $('#start'));
        else if (name !== 'menuClose') moveMenuFocus(welcomeMenu, name);
        return;
      }
      // The headset's title is a menu with nothing to pause.
      if (vr?.active && !game.started && name === 'pause') return;
      // M or View / Share: the city map, from the drive or the pause screen
      if (name === 'map') { if ((game.started || game.paused) && !runOver()) openCityMap(); return; }
      // N: the street map shown or folded away, while it is on screen (not in a headset, which has none)
      if (name === 'streetMap') { if (game.started && !game.paused && !vr.active && !runOver()) cityGuide.toggle(); return; }
      if (name === 'recenter') {
        if (!game.started) return;
        if (vr.active) rendering.vrCamera.recenter();
        else { rendering.recenter(game.paused); if (game.paused) rendering.update(vehicle.car, 0, world.origin); }
        game.needsRender = true; return;
      }
      if (name === 'zoomIn' || name === 'zoomOut') {
        if (!game.started || game.paused || changingJourney || vr.active) return;
        zoomCamera(name === 'zoomIn' ? 1 / 1.15 : 1.15); return;
      }
      if (taxi.status === 'over') { if (name === 'reset') beginTaxi(); return; }
      if (demolition.status === 'over') { if (name === 'reset') beginDemolition(); return; }
      if (name === 'car') { openCars(); return; }
      // E, Y or the button: out of the car, or into the one within reach (free drive only)
      if (name === 'use') {
        if (!game.started || game.paused) return;
        // In a run, getting out ends it, as leaving the cab ends GTA's taxi
        // work. The first press asks: a second within a few seconds ends it,
        // and they get out once its results are put away (see keepDriving).
        if (game.mode !== 'free') {
          const shift = game.mode === 'taxi' ? 'shift' : 'run';
          if (performance.now() > leaveUntil) { leaveUntil = performance.now() + 4000; toast(`Press ${buttonName('use', inputDevice())} again to end the ${shift} and get out`); return; }
          leaveUntil = -Infinity; outAfter = true; endRun();
          return;
        }
        // (a test drive that is over is handed back first)
        if (trials.ending()) return;
        if (autodrive.enabled) action('autodrive');
        const said = onFoot.use();
        if (said) toast(said);
        changedCar();
        return;
      }
      if (name === 'autodrive') {
        if (game.started && game.mode !== 'free') { toast('Autodrive is only available in Free drive'); return; }
        if (!autodrive.enabled && (vehicle.pilot || vehicle.walker)) { toast('Get in a car to use Autodrive'); return; }
        if (!autodrive.enabled && !autodrive.canStart(vehicle)) { toast('Move to a street to use Autodrive'); return; }
        const enabled = autodrive.toggle();
        revealTouchControls();
        // D-pad Up also begins the hidden code, so this shortcut must keep its progress.
        if (enabled) input.clear({ preserveKonami: true });
        $('#autodrive').setAttribute('aria-pressed', String(enabled));
        // (from the title the cruising car drives on into free drive, where autodrive belongs)
        if (enabled && !game.started) beginFree({ preserveInput: true });
        toast(`Autodrive ${enabled ? 'on' : 'off'}`);
        return;
      }
      if (name === 'drive') {
        if (!game.started && !game.paused) beginFree({ preserveInput: true });
        return;
      }
      // (not the Escape that freed the pointer, when it reaches the page after the pause the freeing made)
      if (name === 'pause' && !(game.paused && fullscreen.recentlyReleased)) setPaused(!game.paused);
      // R puts the car back on the road in every mode (a run's clock pays for
      // it). A new city is only ever the pause menu's, asked twice.
      if (name === 'reset') {
        // (not behind the pause menu, whose own Reset car resumes first)
        if (!game.started || game.paused) return;
        if (taxi.running || demolition.running) { recoverCar(true); return; }
        recoverCar(); toast(vehicle.walker ? 'Back on the street' : 'Back on the road');
        return;
      }
      if (name === 'newCity') {
        // The seed also initializes shared layouts and scenery at module load.
        // Reload with a fresh seed to regenerate the whole city consistently.
        const url = new URL(window.location.href);
        let seed = resolveWorldSeed();
        if (seed === SEED) seed = (seed + 1) >>> 0;
        url.searchParams.set('seed', String(seed));
        changingJourney = true; input.clear();
        window.location.replace(url.href);
        return;
      }
      if (name === 'view') {
        toast(rendering.toggleView()); updateViewUi();
        rendering.update(vehicle.car, 0, world.origin);
        game.needsRender = true;
      }
      if (name === 'ambientOcclusion') {
        const enabled = rendering.toggleAO();
        game.needsRender = true; toast(`Soft shading ${enabled ? 'on' : 'off'}`);
        return;
      }
      if (name === 'sound') {
        try {
          const enabled = await audio.toggle(); showSound(enabled);
          toast(enabled ? JOURNEYS[journey].sound : 'Sound off');
        } catch { toast('Sound unavailable'); }
      }
    }
    const input = new Input(action, connected => {
      toast(connected ? controlHelpDismissed() ? 'Controller connected' : 'Controller connected · RT / R2 to drive' : 'Controller disconnected');
      if (game.paused) showControls();
      if (connected && openWelcomeMenu() && !$('#welcome').contains(document.activeElement)) $('#start').focus();
      if (!connected && game.started && !game.paused) setPaused(true);
    }, () => {
      if (changingJourney) return;
      const paid = taxi.fleet.enterKonami();
      toast(paid ? `+${fleetMoney(paid)}` : 'Balance limit reached', 'goal');
      if (!paid) return;
      audio.cue('goal'); garage.buildPaints(); garage.render(); game.needsRender = true;
      // (entered on the pause screen, its header shows the new balance)
      if (game.paused) renderPauseTiles();
    });
    vr = new BrowserVR({
      renderer, buttons: [$('#enter-vr'), $('#enter-vr-pause')], canEnter: () => !changingJourney && !openChooser(),
      onStart() {
        menuIdle.stop();
        $('#vr-error').hidden = true;
        input.xrActive = true; input.clear(); input.xr.clear({ consumeEdges: true });
        vrStatus.attach(vr.session); vrHintTime = 0;
        rendering.enterVR(); rendering.update(vehicle.car, 0, world.origin); updateViewUi();
        rendering.vrCamera.recenter(); graphics.suspend(); vrStatus.update(currentMenuModel());
        // Holding the headset's own button recenters its space: the game's seat and panels follow.
        renderer.xr.getReferenceSpace()?.addEventListener?.('reset', () => rendering.vrCamera.recenter());
        // The headset opens on a menu with the car standing still: the title,
        // or the pause menu Enter VR was chosen from. Nothing moves, and no
        // shift clock runs, until the player has their bearings and says go.
        if (game.started) setPaused(true); else haltCar();
        audio.setHidden(!vr.visible); game.needsRender = true;
        document.body.dataset.vr = 'true';
      },
      onEnd() {
        input.xrActive = false; input.clear();
        vrStatus.update(null); vrStatus.hud(null); graphics.suspend();
        rendering.exitVR(); rendering.update(vehicle.car, 0, world.origin); updateViewUi();
        // Back on the page, a drive waits paused and the title cruises on.
        audio.setHidden(document.hidden); if (game.started) setPaused(true); else primeMenuDrive();
        game.needsRender = true;
        document.body.dataset.vr = 'false';
      },
      onVisibility(visible) {
        input.clear(); frameClock.suspend(); audio.setHidden(!visible);
        input.xr.clear({ consumeEdges: true }); vrStatus.clearPointers();
        // (the title holds the car still, and has no pause screen to leave behind on exit)
        if (!visible) { if (changingJourney) journeyWasPaused = true; if (game.started) setPaused(true); }
        game.needsRender = true;
      },
      onError(error) {
        const message = error.name === 'NotAllowedError' ? 'VR access denied. Select Enter VR to try again.' : "Couldn't start VR. Try again in the headset's browser.";
        $('#vr-error').textContent = message; $('#vr-error').hidden = false;
      },
      onSupport: supported => headsetLayout(supported && headsetBrowser()),
    });
    // In a headset's own browser (see headsetBrowser) the page is a flat window
    // and the controllers only point, so Enter VR goes first on the title and
    // pause screens and targets are touch-sized.
    function headsetLayout(on) {
      if ((document.documentElement.dataset.headset === 'true') === on) return;
      document.documentElement.dataset.headset = String(on);
      $('#enter-vr').classList.toggle('menu-secondary', !on); for (const id of ['#start', '#demolition', '#free-drive']) $(id).classList.toggle('menu-secondary', on);
      if (on) { $('.menu-actions').prepend($('#enter-vr')); $('.pause-tiles').prepend($('#enter-vr-pause')); }
      else { $('.menu-actions').append($('#enter-vr')); $('.pause-tiles').append($('#enter-vr-pause')); }
    }
    // WebXR needs a secure page, which a headset opening the dev server over
    // the local network is not; say so rather than hide Enter VR unexplained.
    if (headsetBrowser() && !window.isSecureContext) { $('#vr-error').textContent = 'VR requires a secure connection. Open City Driver 2 over HTTPS.'; $('#vr-error').hidden = false; }
    const fullscreen = createFullscreen({ button: $('#fullscreen'), state: () => ({ started: game.started, paused: game.paused, vr: vr.active }), pause: () => setPaused(true), toast });
    $('#fullscreen').addEventListener('click', () => action('fullscreen'));
    const desktop = window.citydriverDesktop;
    if (desktop) {
      desktop.onEscape(() => {
        const chooser = openChooser();
        if (chooser) backOut(chooser); else action('pause');
      });
      // Desktop builds that cannot update themselves get the web build's toast
      // on the title and a download button in the pause menu.
      let updateShown = false;
      const showUpdate = update => {
        if (!update || updateShown) return;
        updateShown = true;
        const download = () => window.open(update.url); // the wrapper hands it to the system browser
        const notice = document.createElement('div');
        notice.className = 'update-notice';
        notice.innerHTML = '<span role="status"></span><button type="button" title="Opens the download page">Download</button>';
        notice.firstChild.textContent = `Version ${update.version} available`;
        notice.lastChild.addEventListener('click', download);
        $('#welcome').insertBefore(notice, $('#welcome > .controller-hint'));
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'panel-button update-entry';
        button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3v10m-4-4 4 4 4-4M5 16v4h14v-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg><span></span>';
        button.lastChild.textContent = `Get version ${update.version}`;
        button.title = 'Opens the download page';
        button.addEventListener('click', download);
        $('#enter-vr-pause').after(button);
      };
      desktop.onUpdate(showUpdate);
      desktop.getUpdate().then(showUpdate);
    }
    // The wheel brings the camera in or out, and in either perspective view
    // the mouse looks round the car, or through the player's eyes, from the
    // start of the drive (or from a click on the scene, with Mouse look off
    // or a controller in use)
    const driven = () => game.started && !game.paused && !changingJourney && !vr.active, looking = () => driven() && (rendering.chaseView || rendering.firstPersonView);
    function zoomCamera(factor) {
      const view = rendering.viewIndex;
      rendering.zoom(factor);
      if (rendering.viewIndex !== view) updateViewUi();
    }
    const cameraPreferences = rendering.cameraPreferences;
    const mouseLook = new MouseLook($('#scene'), { lookable: looking, automatic: () => fullscreen.active, zoomable: driven,
      // (never unasked in an automated browser: full Chrome locks the computer's real cursor, even headless)
      engaged: () => cameraPreferences.mouseLook && !input.gamepad.connected && !navigator.webdriver, look: (yaw, pitch) => cameraPreferences.look('mouse', yaw, pitch, rendering.look), zoom: zoomCamera,
      released: () => fullscreen.released(),
      captured: () => { fullscreen.captured(); hints.looked(); } });
    const touchLayout = setupTouchLayout(storage);
    input.touchStick.swapped = () => touchLayout.swapped;
    input.touchStick.lookable = looking;
    input.touchStick.onLook = (yaw, pitch) => cameraPreferences.look('touch', yaw, pitch, rendering.look);
    input.touchStick.onZoom = factor => { if (driven()) zoomCamera(factor); };
    const stickLook = new StickLook();
    const cameraControls = setupCameraControls(rendering, { action,
      chooseView: index => { rendering.setView(index, true); updateViewUi(); rendering.update(vehicle.car, 0, world.origin); game.needsRender = true; },
      changed: () => { rendering.update(vehicle.car, 0, world.origin); game.needsRender = true; },
      inputSource: () => input.gamepad.connected ? 'controller' : matchMedia('(any-pointer: coarse)').matches ? 'touch' : 'mouse',
    });
    const hints = setupHints({ game, vehicle, traffic, taxi, demolition, autodrive, emergency, input, rendering, mouseLook, looking, hasJetpack: trials.hasJetpack, device: inputDevice, toast });
    // On foot through their own eyes, movement strafes when the mouse, right
    // stick or second thumb owns the view; keyboard alone turns it.
    const strafing = () => vr.active || input.gamepad.connected || mouseLook.locked || input.touchStick.engaged;
    // A touch acts on pointerup: a secondary finger may not synthesize a
    // click while the stick is held (and see pressOnRelease).
    for (const name of ['pause', 'view']) pressOnRelease($(`#${name}`), () => action(name));
    for (const dialog of choosers) {
      dialog.addEventListener('close', () => {
        if (openChooser() === dialog) chooserName = null;
        if (!changingJourney) setPaused(journeyWasPaused || document.hidden);
        if (runOver()) pauseOverlay.hidden = true;
        if (dialog === carDialog && garageReturnFocus?.checkVisibility()) garageReturnFocus.focus();
        if (dialog === worldMapDialog && game.paused && !pauseOverlay.hidden) $('#open-world-map').focus();
      });
      dialog.addEventListener('click', event => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
      });
    }
    window.addEventListener('keydown', event => {
      const menu = openChooser() ?? openPauseMenu();
      if (menu) handleMenuKey(menu, event);
    }, { capture: true });
    window.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      if (game.started || game.paused || changingJourney || document.querySelector('dialog[open]')) return;
      if (event.target.closest?.('button, a, input, select, textarea, [contenteditable]') && event.target !== $('#start')) return;
      event.preventDefault();
      if (!event.repeat) start();
    });
    document.addEventListener('visibilitychange', () => { if (vr.active || vr.pending) return; audio.setHidden(document.hidden); if (document.hidden) { if (game.started && openChooser()) journeyWasPaused = true; if (game.started && !game.paused) setPaused(true); input.clear(); } frameClock.suspend(); });
    window.addEventListener('blur', () => { if (vr.active || vr.pending) return; audio.setHidden(true); if (game.started && openChooser()) journeyWasPaused = true; if (game.started && !game.paused) setPaused(true); });
    window.addEventListener('focus', () => audio.setHidden(hidden()));
    window.addEventListener('pointerdown', () => audio.unlock(), { capture: true, passive: true });
    window.addEventListener('keydown', () => audio.unlock(), { capture: true });
    window.addEventListener('pagehide', event => { audio.setHidden(true); if (!event.persisted) { onFoot.clear(); vehicle.disposeModel(); enterMarker.dispose(); nightLighting.dispose(); props.dispose(); world.dispose(); weather.dispose(); traffic.dispose(); taxiView.dispose(); demolitionView.dispose(); driftEffects.dispose(); void audio.dispose().catch(() => {}); } });
    window.addEventListener('pageshow', () => { audio.setHidden(document.hidden); game.needsRender = true; });
    // Progress saved in another tab shows here too (every change also picks it
    // up first: see TaxiFleet.sync)
    window.addEventListener('storage', event => {
      if (event.key !== FLEET_KEY && event.key !== CAREER_KEY) return;
      taxi.fleet.sync(); taxi.career.sync();
      if (game.paused) renderPauseTiles();
      if (carDialog.open) garage.render();
    });
    // (only a drive is paused: over results or a chooser, which hold it paused
    // already, pausing again opened the pause screen underneath and focused its Resume)
    $('#scene').addEventListener('webglcontextlost', event => { event.preventDefault(); graphicsLost = true; if (!game.paused) setPaused(true); toast(GRAPHICS_LOST); });
    $('#scene').addEventListener('webglcontextrestored', () => { graphicsLost = false; game.needsRender = true; toast('Graphics restored'); });
    const graphicsSettings = setupGraphicsSettings(graphics, renderer, { game, toast, toggleSoftShading: () => action('ambientOcclusion') });
    const skyControls = setupSkyControls(weather, { game, overlay: pauseOverlay, inHeadset, show() { applyWeather(); updateHud(); } });
    // (the review scripts': a weather and an hour, as if they had been so a while)
    const setSky = (mode, hour = 12.6) => { weather.setMode(mode, { immediate: true }); weather.setHour(hour, { immediate: true }); weather.update(time); weather.settle(); applyWeather(); lightCity(); };
    // Miles and feet, or kilometers and meters (see units.js): on the page at once
    const unitButtons = [...document.querySelectorAll('[data-units]')];
    const showUnits = () => { for (const button of unitButtons) button.setAttribute('aria-checked', String(button.dataset.units === unitSystem())); };
    for (const button of unitButtons) button.addEventListener('click', () => setUnits(button.dataset.units));
    onUnitsChange(() => { showUnits(); graphicsSettings.refresh(); updateHud(); if (carDialog.open) garage.render(); });
    const locationModel = () => locationHudModel(vehicle, cityDistrict(vehicle.s, vehicle.u), fleetMoney(taxi.fleet.balance));
    const districtCard = new DistrictCard();
    // (a phone only offers reset in a run once the car has sat still for a
    // few seconds, see hud.css)
    let movedAt = 0;
    function updateStuck() {
      if (!game.started || game.paused || vehicle.walker || vehicle.pilot || Math.abs(vehicle.speed) > 1.5) movedAt = time;
      const stuck = String(time - movedAt > 3);
      if (document.body.dataset.stuck !== stuck) document.body.dataset.stuck = stuck;
    }
    // Free drive's tips, each shown once in the task card (see freeHudModel)
    const freeTips = new OnceHints({
      chain: 'Link stunts without crashing',
    }, 'citydriver-free-hints', storage);
    // (a headset's controls, for the first seconds of moving)
    const vrHint = () => vrHintTime >= 10 ? '' : headsetControls(vehicle.pilot ? 'flying' : vehicle.walker ? 'walking' : 'driving', game.mode === 'free');
    function updateHud() {
      const location = locationModel(), moving = !game.paused && !changingJourney;
      renderLocationHud(location);
      districtCard.update(location.place, taxi.fleet.balance, time, { free: game.started && game.mode === 'free', moving });
      updateStuck(); garage.mark();
      renderMenuControls(controls());
      cityGuide.update(game.started && moving, { draw: !vr?.active });
      const run = game.mode === 'demolition' ? demolitionView.buildHud(demolition, vehicle)
        : game.started && game.mode === 'free' ? freeHudModel(stunts, vehicle, { taxi, demolition, test: trials.card(), hint: id => freeTips.get(id) })
        : taxiView.buildHud(taxi, vehicle);
      renderRunHud(run, game.paused); placeToast(); garage.tellGoal(); tellPromotion(performance.now());
      updateUseUi();
      if (vr?.active) vrStatus.hud(game.started && moving ? headsetHudModel(run, location, vrHint()) : null);
    }
    function updateViewUi() {
      if (game.paused) showControls();
      // (a pinch out of the player's eyes goes on in the chase view: see TouchStick.move)
      if (!(rendering.chaseView || rendering.firstPersonView)) input.touchStick.releaseLook();
      cameraControls?.refresh();
      $('#view').title = `${rendering.viewLabel} · Change camera (V)`;
      $('#view').setAttribute('aria-label', `${rendering.viewLabel}. Change camera`);
      const thirdPerson = rendering.camera.isPerspectiveCamera, flying = document.body.dataset.flying === 'true', walking = document.body.dataset.walking === 'true';
      const verb = walking ? 'walk' : flying ? 'fly' : 'drive';
      if (!walking && !flying) {
        const drift = $('#drift-state');
        drift.dataset.idle = !thirdPerson && inputDevice() === 'touch' ? 'Hold to brake' : vehicle.driftMode === 'tap' ? 'Tap + steer' : 'Hold + steer';
      }
      $('.stick-help-copy').firstChild.textContent = thirdPerson && verb === 'drive' ? 'Drag up to drive, down to brake' : `${thirdPerson ? 'Drag here' : 'Drag anywhere'} to ${verb}`;
      // (the plane never stops in the air: let go, it cruises)
      const cruising = flying && carEntry(vehicle.carId).kind === 'plane';
      $('.stick-help-line').textContent = thirdPerson ? 'Drag on the other side to look' : walking ? 'Hold Sprint to run'
        : cruising ? 'Release to cruise' : flying ? 'Release to hover' : 'Release to stop';
      $('#touch-stick').setAttribute('aria-label', walking ? 'Drag to walk. Hold Sprint to run.' : flying ? 'Drag to fly and turn.' : thirdPerson ? 'Drag up to accelerate, left or right to steer, and down to brake or reverse. Release to stop.' : 'Drag in the direction of travel. Release to stop.');
    }
    const menuActions = {
      start: () => vr.active ? beginTaxi() : start(), taxi: beginTaxi, demolition: beginDemolition, free: beginFree, resume: () => setPaused(false),
      back: () => openChooser()?.close(), exit: () => action('exitVR'), garage: openCars,
      // (got out of the run's car to end it, they are on foot beside it)
      keep: () => { if (outAfter) keepDriving(); else beginFree(); }, end: endRun, newCity: () => askTwice('newCity', () => action('newCity')), leave: askTwice, endTest: () => { trials.car.end(); setPaused(false); },
      autodrive: () => action('autodrive'), traffic: toggleTraffic, driftTap: () => setDriftMode(vehicle.driftMode === 'tap' ? 'hold' : 'tap'),
      vibration: () => setVibration(!vibration), popups: () => setPopups(!popups), routeGuide: () => setRouteGuide(!taxiView.guide.enabled), swapSides: () => { touchLayout.swap(); renderMenuControls(controls()); showControls(); }, streetMap: () => cityGuide.toggle(), settings: () => setPaused(true), map: openCityMap,
      // (from the pause menu, back to the drive with it)
      reset: () => { if (game.paused) setPaused(false); action('reset'); },
      weather: skyControls.nextWeather, hour: skyControls.nextHour,
      view: () => action('view'), recenter: () => action('recenter'), comfort: toggleComfort,
      lookSensitivity: () => cameraPreferences.setInput('controller', { sensitivity: cycleChoice([.25, .5, .75, 1, 1.25, 1.5, 2], cameraPreferences.inputs.controller.sensitivity) }),
      graphics: () => graphics.setMode(cycleChoice(['auto', 'high', 'balanced', 'smooth', 'basic'], graphics.mode)),
      rate: () => graphics.chooseHeadsetRate(cycleChoice([null, ...headsetRates()], graphics.rateChoice)),
      units: () => setUnits(unitSystem() === 'metric' ? 'imperial' : 'metric'), sound: () => action('sound'), mix: () => { audio.setPreset(cycleChoice(['balanced', 'scenic', 'night'], audio.preset)); refreshAudioMixer(); },
    };
    const headsetRates = () => [...(vr.session?.supportedFrameRates ?? [])].sort((a, b) => a - b);
    function menuState() {
      return { loading: changingJourney, started: game.started, paused: game.paused, mode: game.mode, chooser: chooserName, over: runOver(),
        // (what a reset costs: nothing once a demolition run's clock has run out)
        running: taxi.running || (demolition.running && !demolition.overtime), location: locationModel(), carName: garage.pickName(),
        autodrive: autodrive.enabled, traffic: traffic.enabled, driftTap: vehicle.driftMode === 'tap', vibration, popups, routeGuide: taxiView.guide.enabled, streetMap: cityGuide.expanded, swapSides: touchLayout.swapped,
        weather: weather.mode, hour: clockText(weather.hour), units: unitSystem(), view: rendering.viewLabel, lookSensitivity: cameraPreferences.inputs.controller.sensitivity, comfort: comfort.enabled, graphics: graphics.auto ? 'Auto' : graphics.settings.label,
        rates: headsetRates(), rateChoice: graphics.rateChoice, frameRate: vr.session?.frameRate, sound: audio.enabled, mix: audio.preset,
        career: careerText(), saved: taxi.fleet.saved && taxi.career.saved, newCityArmed: armed('newCity'), leaveArmed: ['switchMode', 'otherRun', 'restart'].find(armed), testing: trials.car.active && !trials.car.over, standby: standbyJob() };
    }
    // What throws something away is asked twice, the second press within a few
    // seconds: a new city (the places found and the jump stars), and another
    // mode, or a restart, in the middle of a run (the run)
    function armed(id) { return asked === id && performance.now() < askedUntil; }
    function askTwice(id, act) {
      if (armed(id)) { asked = null; act(); return; }
      asked = id; askedUntil = performance.now() + 4000; renderMenuControls(controls());
      setTimeout(() => renderMenuControls(controls()), 4100);
    }
    const controls = () => menuControls(menuState(), menuActions);
    const brandMark = new Image(); brandMark.src = `${import.meta.env.BASE_URL}brand-mark.svg`;
    function currentMenuModel() {
      // (driving, a headset has no menu up, and this is asked every frame)
      if (game.started && !game.paused && !changingJourney && !openChooser() && !runOver()) return null;
      const state = menuState();
      return menuModel(state, menuControls(state, menuActions), {
        garage: state.chooser === 'garage' ? garage.choices() : null,
        result: state.over ? game.mode === 'demolition' ? demolitionResultModel(demolition, cityGuide.lately) : taxiResultModel(taxi, cityGuide.lately) : null,
        mapImage: cityMap.copy.image, mapKey: cityMap.copy.key, mark: brandMark,
      });
    }
    bindMenuControls(controls);
    // (what the controls ask of the player on foot, refilled each step)
    const walking = { walk: { x: 0, z: 0 } };
    // (how long the touch stick has been let go, starting again with each thumb set down: see thirdPersonDrivingInput)
    let stickIdle = 0, stickThumb = null;
    const simulate = dt => {
      // (the autodrive drives cars: the helicopter is not one, nor are feet)
      if (autodrive.enabled && (vehicle.pilot || vehicle.walker)) action('autodrive');
      let state = game.started ? input.state : {};
      if (autodrive.enabled && (state.forward || state.brake || state.left || state.right || state.handbrake || state.touchStick)) action('autodrive');
      // Cruise behind the welcome menu without toggling the player's setting
      // or showing a notification. Starting hands control straight to input.
      // In a headset the title holds the car still: a drive nobody is
      // steering makes for an uneasy start.
      if (!game.started && vr.active) state = {};
      else if (!game.started || autodrive.enabled) state = autodrive.update(vehicle, traffic, game.started ? vehicle.stats.topSpeed : MENU_CRUISE_SPEED, dt);
      // On foot the stick and keys point the way to walk, from the camera's point of view
      if (vehicle.walker) state = walkingInput(state, rendering.camera, { firstPerson: rendering.firstPersonView, strafe: strafing(), behind: rendering.gaze.behind }, walking);
      else if (state.touchStick) {
        if (rendering.camera.isPerspectiveCamera) {
          stickIdle = state.touchStick.x || state.touchStick.y || stickThumb !== input.touchStick.pointer ? 0 : stickIdle + dt;
          stickThumb = input.touchStick.pointer;
          state = { ...state, ...vehicle.pilot ? flyingStickInput(input.touchStick.wheel) : thirdPersonDrivingInput(input.touchStick.wheel, stickIdle) };
        }
        else state.touchDrive = touchDrivingInput(state.touchStick, rendering.camera, vehicle.route, vehicle.s, vehicle.u, world.origin);
      }
      if (vehicle.pilot && !vr.active) state = flyingStick(state, input.gamepad.state.moveY, carEntry(vehicle.carId).kind === 'plane');
      if (game.paused || changingJourney) return;
      if (taxi.running) state = taxi.controls(dt, state);
      else if (demolition.running) state = demolition.controls(dt, state);
      // (stopping, to get out)
      state = onFoot.control(state);
      // (the jetpack is bought, or tried)
      vehicle.jetpack = trials.hasJetpack();
      // (a test drive's time is up: the car stops, or lands itself)
      state = trials.controls() ?? state;
      vehicle.update(dt, state);
      // (the siren is on Boost, and the traffic gives way to it)
      emergency.update(dt, vehicle, Boolean(state.boost));
      traffic.siren = Boolean(emergency.siren);
      if (game.started) updateControlHelp(vehicle.speed);
      // (a flying machine's stunts and landings)
      if (vehicle.pilot) for (const event of vehicle.pilot.drain()) pilotEvent(event);
      // (a car's jumps, and the river it came down in: see CarAir)
      for (const event of vehicle.drain()) carEvent(event);
      hints.step(dt);
      if (vehicle.audioTelemetry.crashSerial !== crashesFelt) { crashesFelt = vehicle.audioTelemetry.crashSerial; rumble(.8, .6, .2); }
      // Furniture the player hits may be knocked flying, and a parked car
      // knocked loose while there is traffic to take it; on foot, nothing is
      // but a ball, which rolls off ahead of them
      collideScenery(vehicle, world.chunks, dt, vehicle.walker ? (collider, contact) => props.kick(collider, contact, vehicle)
        : (collider, contact) => collider.prop ? props.hit(collider, contact, vehicle) : traffic.enabled && traffic.wake(collider));
      // (working as a cab, on standby or in a shift, the other cabs keep off the road, and the same for the truck)
      traffic.offDuty = taxi.waiting || taxi.running ? 'taxi' : demolition.waiting || demolition.running ? 'demolition' : null;
      traffic.update(dt, vehicle, world.chunks);
      // Out of the car once it has stopped, and the car left parked
      const walked = onFoot.walking, said = onFoot.update(dt, world.chunks);
      if (said) toast(said);
      if (onFoot.walking !== walked) { changedCar(); if (walked) tellJob(); }
      if (game.started && game.mode === 'free') trials.step(dt);
      props.update(dt, vehicle, traffic, world.chunks);
      // Free drive: the stunt chain, and in the player's cab the fares waiting
      if (game.started && game.mode === 'free') {
        stunts.update(dt, vehicle, traffic.enabled ? traffic.vehicles : [], { active: freeStunts(), aloft: Boolean(vehicle.aloft) });
        stuntEvents(stunts.drainEvents());
        syncStandby();
        // (not while stopping to get out: that stop is no pickup)
        if (taxi.waiting && !onFoot.leaving) { taxi.update(dt, vehicle); for (const event of taxi.drainEvents()) taxiEvent(event); }
      }
      if (game.started && taxi.running) {
        taxi.update(dt, vehicle, traffic.enabled ? traffic.vehicles : []);
        for (const event of taxi.drainEvents()) taxiEvent(event);
        tickClock(taxi.timeLeft);
      }
      if (game.started && demolition.running) {
        demolition.update(dt, Boolean(vehicle.aloft));
        demolitionEvents(demolition.drainEvents());
        tickClock(demolition.timeLeft);
      }
    };
    // What a shift has to say, and its end
    function taxiEvent(event) {
      if (event.kind === 'promotion') { promoted(event.text); return; }
      if (event.kind === 'over') {
        haltCar(); outOfRiver();
        promotionNews = null;
        setPaused(true); pauseOverlay.hidden = true; taxiView.hud(taxi, vehicle); taxiView.results(taxi, cityGuide.lately); garage.renderBank(); $('#taxi-retry').focus();
        return;
      }
      // (the first fare from standby: the shift begins with it)
      if (event.first) startRun('taxi');
      if (event.kind === 'goal') {
        // A goal usually completes on a payout, whose toast lands first.
        renderGoals(); setTimeout(() => { if (taxi.running && !game.paused) { toast(event.text, 'goal'); audio.cue('goal'); } }, 1500);
      } else {
        // (what the labels over the cab show isn't said again in a toast)
        const words = taxiView.pop(event) ? event.brief : event.text;
        if (words) toast(words, event.rating ?? event.tone ?? '');
        audio.cue(event.kind, event);
      }
      // (a fare's drop-off finds its place, quietly during the shift)
      if (event.destination) cityGuide.arrive(event.destination.id);
    }
    // Free drive's stunts: a chime for each, and the chain's pot paid
    // when it banks (or lost). Only the bank pops a label: one for every stunt
    // was too busy, and the task card counts them up.
    function stuntEvents(events) {
      for (const event of events) {
        if (event.kind === 'stunt' || event.kind === 'smash') {
          if (event.kind === 'smash') audio.cue('smash', event); else audio.cue('tip', { combo: event.chain });
        } else if (event.kind === 'multiplier') audio.cue('multiplier', event);
        else if (event.kind === 'banked') {
          earn(event.amount); audio.cue('banked');
          taxiView.labels.pop({ amount: `+$${event.amount.toLocaleString('en-US')}`, caption: 'BANKED', colour: '#ffe07a' });
        } else if (event.kind === 'lost') {
          // (the end of one that never came up is no news)
          if (event.shown) toast(event.text, 'slow');
          audio.cue('penalty');
        }
      }
    }
    // A flying machine's stunts and landings join free drive's chain as a
    // car's jumps do, with a chime for a stunt and a jolt through the pad for
    // a hard landing
    function pilotEvent(event) {
      const p = vehicle.groundedPosition, stunt = event.kind === 'stunt';
      if (freeStunts()) stunts.flew(event, p);
      if (event.kind === 'bounce') { toast(event.text); rumble(.6, .4, .15); return; }
      if (stunt) { audio.cue('bonus'); rumble(0, .35, .1); hints.flew(event.text); }
    }
    // A jump landed counts for whichever run is on, or goes in free drive's
    // book of jumps. A car come down on takes the blow. Down in the river,
    // the car is fished out at the run it took at the jump, to have another go.
    function carEvent(event) {
      if (event.kind === 'jump') {
        if (event.landing === 'hard' || event.landing === 'spun') rumble(.6, .4, .15);
        if (taxi.running) taxi.jumped(event, vehicle);
        else if (demolition.running) demolition.jumped(event);
        else if (game.started && game.mode === 'free') {
          const news = jumpBook.land(event), p = vehicle.groundedPosition, pay = (news?.gained ?? 0) * STAR_PAY;
          // (a named jump goes in the chain by its name and stars)
          if (freeStunts()) stunts.jumped(event, p, news?.name ? { name: `${news.name} ${starText(news.stars)}`, stars: news.stars } : null);
          // (each star newly taken off a named jump pays)
          earn(pay);
          hints.jumped(event);
          if (!news) return;
          if (news.gold) audio.cue('bonus');
          cityGuide.refreshJumps();
        }
      } else if (event.kind === 'drift') {
        if (taxi.running) taxi.drifted(event, vehicle); else if (freeStunts()) stunts.drifted(event, vehicle.groundedPosition);
        rumble(0, .2 + event.stage * .12, .06);
      }
      else if (event.kind === 'turbo') { hints.turbo(event.stage); rumble(.3 + event.stage * .15, .5, .12 + event.stage * .08); }
      else if (event.kind === 'stomp') { traffic.stomp(event.on, event.impact, event); rumble(.7, .5, .18); }
      // (on foot, down on their feet from high up: see Walker's HARD_LANDING)
      else if (event.kind === 'thud') rumble(Math.min(.7, event.impact / 40), .4, .15);
      else if (event.kind === 'sunk') {
        const run = taxi.running || demolition.running, from = event.from, h = from?.heading ?? vehicle.heading;
        // (back at the run it took: a river jump has one from each bank, and
        // the one it was on is the one going its way. The nearer was the far bank's.)
        const runups = from?.jump?.runups ?? (from?.jump?.runup ? [from.jump.runup] : []);
        const runup = runups.reduce((best, each) => !best || Math.cos(each.heading - h) > Math.cos(best.heading - h) ? each : best, null);
        const at = runup ?? (from ? { s: from.s - Math.cos(h) * 30, u: from.u - Math.sin(h) * 30, heading: h } : null);
        recoverCar(run, at);
        if (!run) toast('Car recovered from the river');
        if (!run && from?.jump?.kind === 'river') hints.fellShort();
      }
    }
    // A run's last ten seconds tick away
    function tickClock(timeLeft) {
      const left = Math.ceil(timeLeft);
      if (left < shiftTick && left <= 10 && left > 0) audio.cue('tick', { urgent: left <= 5 });
      shiftTick = left;
    }
    // What a demolition run has to say: prices float up over the truck, and
    // the step's biggest news that no label shows takes the panel's last line
    function demolitionEvents(events) {
      let news = null, later = null;
      const say = (text, tone, weight) => { if (!news || weight >= news.weight) news = { text, tone, weight }; };
      for (const event of events) {
        // (the first hit from standby: the run begins with it)
        if (event.kind === 'begin') { startRun('demolition'); say('Smash cars and objects. Avoid pedestrians.', 'goal', 6); audio.cue('goal'); }
        else if (event.kind === 'smash' || event.kind === 'dent') { demolitionView.pop(event); audio.cue('smash', event); }
        else if (event.kind === 'wreck') {
          demolitionView.pop(event); audio.cue('wreck');
          if (event.seconds) { demolitionView.pop({ ...event, kind: 'bonus' }); audio.cue('bonus'); }
        } else if (event.kind === 'progress') say(event.text, '', 1);
        else if (event.kind === 'multiplier') audio.cue('multiplier', event);
        else if (event.kind === 'contract') { if (!demolitionView.pop(event)) say(event.text, 'goal', 4); audio.cue('goal'); }
        else if (event.kind === 'banked') {
          // (one blow's worth has just been over the truck)
          if (event.chain > 1 && !demolitionView.pop(event)) say(event.text, 'banked', 3);
          audio.cue('banked');
          // (the contractor's cut of the damage goes into the fleet balance)
          earn(event.pay);
          // (a new rating is its own news, a moment later, as a taxi goal is)
          if (event.rank) later = `Rating · ${event.rank.name}`;
        } else if (event.kind === 'record') later = later ? `${event.text} ${later}` : event.text;
        else if (event.kind === 'penalty') {
          if (!demolitionView.pop(event)) say(event.text, 'slow', 4);
          audio.cue('penalty');
          if (event.fine && event.lost) demolitionView.pop({ ...event, fine: 0 });
        }
        else if (event.kind === 'overtime') { say(event.text, 'slow', 5); audio.cue('overtime'); }
        else if (event.kind === 'over') {
          haltCar(); outOfRiver();
          promotionNews = null; demolition.promotion = taxi.career.promotion(demolition.earnedBefore);
          setPaused(true); pauseOverlay.hidden = true; demolitionView.hud(demolition, vehicle); demolitionView.results(demolition, cityGuide.lately); garage.renderBank(); $('#demolition-retry').focus();
          return;
        }
      }
      if (news) toast(news.text, news.tone);
      if (later) setTimeout(() => { if (demolition.running && !game.paused) { toast(later, 'goal'); audio.cue('goal'); } }, 1300);
    }
    // One frame that fails is passed over. If every one does, the picture stands
    // still for good, and the player is told rather than left with it.
    const MOST_FAILED = 60;
    let failedFrames = 0;
    function guardedFrame(timestamp, xrFrame) {
      try { if (frame(timestamp, xrFrame)) failedFrames = 0; } catch (error) {
        if (!failedFrames++) (globalThis.reportError ?? console.error)(error);
        if (failedFrames !== MOST_FAILED) return;
        renderer.setAnimationLoop(null);
        try { openChooser()?.close(); setPaused(true); if (vr.active) void vr.toggle(); } catch { /* Whatever failed may fail these too. */ }
        $('#error h2').textContent = 'The game stopped unexpectedly';
        $('#error p').textContent = taxi.fleet.saved
          ? 'Cars and cash are saved. Select Try again to reload the game.'
          : 'Recent changes may be lost. Select Try again to reload the game.';
        $('#error').hidden = false; $('#error button').focus();
      }
    }
    // (true if it was the display's turn for one)
    function frame(timestamp, xrFrame) {
      // The page draws every so many of the display's refreshes (see Graphics.pace). A headset sets its own rate.
      const every = vr.active ? 1 : graphics.pace(pacer.displayRate);
      if (!vr.active && pacer.skip(timestamp, every, game.paused && !game.needsRender)) return false;
      const began = performance.now();
      wakeLock.update(driven());
      let streamed = 0;
      // (in free drive, a headset's Y gets in and out of cars)
      const freeDrive = game.started && game.mode === 'free';
      const wokeMenu = menuIdle.update(performance.now());
      if (vr.active) input.xr.update(vr.session.inputSources, { blocked: !vr.visible || changingJourney, paused: game.paused || vrStatus.visible, freeDrive });
      else {
        input.gamepad.update({ blocked: wokeMenu || document.hidden || !document.hasFocus() || changingJourney, paused: game.paused, menu: openChooser() ? 'chooser' : openPauseMenu() ? 'pause' : openWelcomeMenu() ? 'welcome' : false });
        const menu = input.gamepad.scroll && (openChooser() ?? openPauseMenu() ?? openWelcomeMenu());
        if (menu) scrollMenu(menu, input.gamepad.scroll * 18);
      }
      mouseLook.update();
      const running = !game.paused && !hidden();
      frameClock.tick(timestamp, running, simulate);
      const dt = frameClock.dt;
      // The city streams in what the frame has left (see streamBudget): more
      // of it behind the title, and behind a menu until the horizon is there.
      const stream = () => {
        const streaming = performance.now();
        world.update(vehicle.s, vehicle.u, { budgetMs: vr.active || !pacer.interval ? STREAM_BUDGET : streamBudget(pacer.interval * every, otherWork, game.started && running ? STREAM_BUDGET : MENU_BUDGET) });
        streamed = performance.now() - streaming;
      };
      if (!running && !vr.active && !hidden() && world.unfinished) {
        stream();
        // (what is new in the scene goes to the graphics card in the next draw: a piece at a time, not all of it at Resume)
        if (world.reveals <= 0) game.needsRender = true;
      }
      // (and what has come up in the distance, with its lights, comes all the way up)
      if (!running && !vr.active && !hidden() && (world.far.rising.length || world.lights.easing.length)) { world.lights.update(vehicle.car, weather.state); game.needsRender = true; }
      if (running) {
        time += dt;
        if (vr.active && game.started && (Math.abs(vehicle.speed) > 2 || vehicle.airborne)) vrHintTime += dt;
        // The right stick looks round in the chase view and through the
        // player's eyes, as the mouse does. A headset's only turns, and in the
        // helicopter only when pushed more across than up or down, which
        // climb there. On foot through their own eyes, with no mouse or stick
        // to turn the view, the sides turn it.
        if (game.started && (rendering.chaseView || rendering.firstPersonView)) {
          const held = input.state;
          rendering.lookBehind(held.lookBehind);
          if (vr.active) {
            const { lookX = 0, lookY = 0 } = input.xr.state;
            if (lookX && !(vehicle.pilot && Math.abs(lookX) <= Math.abs(lookY))) cameraPreferences.look('controller', lookX * TURN_LOOK * dt, 0, rendering.look);
          } else {
            stickLook.update(input.gamepad.state.lookX, input.gamepad.state.lookY, dt, (yaw, pitch) => cameraPreferences.look('controller', yaw, pitch, rendering.look));
            if (input.touchStick.lookPointer !== null) rendering.look(0, 0, 'touch');
          }
          if (vehicle.walker && rendering.firstPersonView && !strafing() && held.moveX) rendering.look(held.moveX * TURN_LOOK * dt, 0, 'controller');
        }
        hints.frame(dt, performance.now(), toastUntil);
        const above = vehicle.groundedPosition.y - cityHeight(vehicle.s, vehicle.u);
        if (inTheAir(above, inAir) !== inAir) { inAir = !inAir; keepBuilt(); }
        stream();
        // (what can come loose in the chunks just built, made ready before a car reaches it: see LooseProps.warm)
        props.warm(world.chunks);
        vehicle.render(frameClock.alpha, world.origin); onFoot.render(frameClock.alpha, world.origin);
        // (on foot, what catches their eye, the camera included, as the colliders lie, and the car they would get into)
        const lens = rendering.camera.position;
        onFoot.lookAround(world, time, { x: lens.x, z: lens.z - world.origin });
        enterMarker.update(onFoot, time, world.origin);
        traffic.render(frameClock.alpha, world.origin); props.render(frameClock.alpha, world.origin);
        pedestrianContacts.update(vehicle, traffic, time, props);
        // In VR, residents are culled with the last frame's head frustum. The head
        // turns little in a frame and each chunk's bound is about a cell across.
        rendering.update(vehicle.car, dt, world.origin); world.animate(time, traffic.time, vr.active ? rendering.vrCamera.camera : rendering.camera, pedestrianContacts);
        // (a parachute the chase camera has been pulled up into is not drawn)
        vehicle.walker?.clearView(rendering.camera.position);
        taxiView.render(taxi, vehicle, world.origin, time, pedestrianContacts, vr.active ? null : rendering.camera);
        demolitionView.render(vehicle, time, vr.active ? null : rendering.camera);
        driftEffects.update(vehicle, dt, game.started);
        const at = vehicle.groundedPosition;
        pigeons.gather(world.chunks.values(), at.x, at.z, time, pigeonGround);
        pigeons.scare({ x: at.x, y: at.y, z: at.z, speed: Math.abs(vehicle.speed), car: !vehicle.walker, airborne: Boolean(vehicle.walker && !vehicle.walker.grounded) }, time, world.chunks.values());
        pigeons.render(world.origin, time);
        if (!game.started && !vr.active) taxi.warmOffers(vehicle);
        applyWeather(false);
      }
      // (a flying machine's climbs and dives count as surges too, and so does a
      // fall on foot, past the 7 m/s a jump lands at: counting a hop's take-off,
      // the vignette pulsed with every jump)
      // (and a car's jumps, from a ramp's lip to the landing)
      const walker = vehicle.walker, vy = vehicle.pilot ? vehicle.pilot.vy : walker ? Math.max(0, Math.abs(walker.vy) - 8) : vehicle.carAir && Math.abs(vehicle.vy) > 2 ? Math.abs(vehicle.vy) - 2 : null;
      comfort.update(rendering.camera, vy === null ? vehicle.speed : Math.hypot(vehicle.speed, vy), running ? dt : 0, vr.active && running && game.started);
      soundScene.interior = rendering.viewLabel === 'First-person view' && !vehicle.walker;
      soundScene.lightning = weather.flash; soundScene.strike = weather.state.strike; soundScene.rain = weather.state.rain; soundScene.wetness = weather.state.wetness;
      soundScene.snow = weather.state.snow; soundScene.night = weather.state.night; soundScene.wind = weather.state.wind; soundScene.mist = weather.state.mist; soundScene.dawn = weather.state.dawn; soundScene.siren = game.paused ? null : emergency.siren;
      // Where the car is, for the soundscape (twice a second, and only with sound on)
      if (audio.enabled) {
        soundScene.deck = waterAt(vehicle.s, vehicle.u) && surfaceAt(vehicle.s, vehicle.u) === 'road';
        if (!(timestamp - placeTime < 500)) { soundScene.place = citySoundscape(vehicle.s, vehicle.u); placeTime = timestamp; }
      }
      const cameraMatrix = (vr.active ? rendering.vrCamera.camera : rendering.camera).matrixWorld.elements;
      soundScene.heading = Math.atan2(cameraMatrix[2], cameraMatrix[0]);
      audio.update(vehicle.audioTelemetry, dt, false, soundScene);
      hudTime += dt; if (hudTime > .1) { updateHud(); hudTime = 0; }
      // Only frames while driving say anything about performance. In a headset
      // they're measured against its refresh rate (see Graphics.setHeadset).
      rendering.recordFrame(timestamp, !game.paused && !changingJourney && (vr.active ? vr.visible && game.started : !document.hidden && document.hasFocus()), !vr.active && pacer.late, frameWork);
      // A paused desktop canvas only redraws when invalidated. In VR, keep
      // drawing every headset frame so head tracking continues while stopped.
      const rendered = vr.active ? Boolean(xrFrame) : !document.hidden && (!game.paused || game.needsRender);
      if (rendered) {
        if (!vr.active && game.started && !game.paused) cityGuide.render(vehicle.car, world.origin);
        taxiView.navigation.float(taxi, vehicle, vehicle.car, rendering.camera, { visible: vr.active, ahead: soundScene.interior });
        vrStatus.update(vr.active ? currentMenuModel() : null);
        rendering.render(xrFrame, () => {
          // (built again only if a pointer pressed something, which shows in the same frame)
          if (vrStatus.point(xrFrame, renderer.xr.getReferenceSpace(), rendering.vrCamera.rig, vr.visible && !changingJourney)) vrStatus.update(vr.active ? currentMenuModel() : null);
        });
        // (a mirror is made of the picture before: a paused one that had none is drawn again)
        game.needsRender = game.paused && rendering.effects.unmirrored;
        if (!sceneReady) { sceneReady = true; $('#loading').classList.add('loaded'); $('#error').hidden = true; }
      }
      updateFPS(timestamp, rendered);
      frameWork = performance.now() - began; otherWork += (frameWork - streamed - otherWork) * .1;
      return true;
    }
    // The streets round the car, then the skyline, each named on the loading screen
    await loadingStage('buildings');
    world.update(vehicle.s, vehicle.u, { skyline: false });
    while (world.pending.length) world.update(vehicle.s, vehicle.u, { skyline: false });
    // (the skyline round the car: the rest of it, which the far city is made
    // from, is built by the frames, as the far city is)
    await loadingStage('skyline');
    world.update(vehicle.s, vehicle.u, { skyline: 'near' });
    applyWeather();
    vehicle.setPaint(garage.worn(vehicle.carId)); showUnits();
    garage.build(); updateCarUi();
    vehicle.render(0, world.origin); traffic.render(1, world.origin); rendering.update(vehicle.car, 1, world.origin); updateHud(); updateJourneyUi(); updateViewUi(); graphicsSettings.refresh();
    lightCity();
    cityMap.prepare();
    // The menus and the HUD's states, drawn once out of sight so the first
    // pause, garage, boost or drift doesn't wait on the browser's own shaders.
    // It runs alongside the graphics stage (only a missed head start if it fails).
    const buttonStates = [{}, { boosting: 'true' }, { drifting: 'true', stage: '1' }, { turbo: 'true', stage: '3' }];
    const interfaceWarmed = warmInterface($('#app'), [
      async ({ copy, show }) => {
        for (const part of ['.topbar', '#city-guide', '#taxi-hud', '#taxi-dash']) copy($(part));
        copy($('#toast')).classList.add('show');
        const task = copy($('#taxi-task')), buttons = copy($('#taxi-buttons'));
        // (the bars part full, as they are while they fill and run down)
        for (const bar of task.querySelectorAll('[id$=-fill], #taxi-stop-progress')) bar.style.width = '37.3%';
        for (const ring of buttons.querySelectorAll('#taxi-boost, #drift-charge')) ring.style.setProperty('--level', '.373');
        for (const state of buttonStates) { for (const key of ['boosting', 'drifting', 'turbo', 'stage']) delete buttons.dataset[key]; Object.assign(buttons.dataset, state); await show(); }
        task.dataset.arriving = 'true'; await show();
      },
      async ({ copy, show }) => { copy(pauseOverlay); await show(); },
      async ({ copy, show }) => { copy(carDialog, { dialog: true }); await show(); },
      async ({ copy, show }) => { cityMap.draw(copy(worldMapDialog, { dialog: true })); copy($('#taxi-results')); copy($('#demolition-results')); await show(); },
    ]).catch(error => console.warn('Interface warm-up failed', error));
    await loadingStage('graphics');
    // The cars the title's buttons put the player in, built here instead of at
    // the tap (see prepareCar)
    for (const id of [freeCarId, DEMOLITION_CAR, taxi.fleet.selected]) if (id !== vehicle.carId && !prepared.has(id)) prepared.set(id, prepareCar(id));
    // and whatever round them can come loose, and a resident knocked flying,
    // with a first knock of each kind tried out of sight (see LooseProps.warmupSteps)
    for (const step of props.warmupSteps(world.chunks, [cityWalker])) void step;
    // (the shop signs are blank until their sheet has loaded)
    await signSheet;
    // (someone on foot, and their parachute)
    const onFootWarmup = createWalkerModel(); onFootWarmup.canopy.visible = true;
    // (the Formula's and the aircraft's paint, which nothing else here wears)
    const paintWarmup = createPaintSample();
    await rendering.precompile([...world.warmupObjects(), ...props.warmupObjects(), ...taxiView.warmupObjects(), ...demolitionView.warmupObjects(), ...driftEffects.warmupObjects(), ...enterMarker.warmupObjects(), ...pigeons.warmupObjects(), onFootWarmup.figure, onFootWarmup.canopy, paintWarmup]);
    try { taxiView.navigation.prepare(); } catch { /* The first fare tries again. */ }
    // Soft shading too, where it is on: loaded and drawn once behind the
    // loading screen, since its first frame compiles for ~200 ms.
    await rendering.ambientOcclusion.prepare();
    await interfaceWarmed;
    changingJourney = false;
    // The traffic's first steps plan every car's way on, and all the driving
    // code runs cold: here, not in the title's first frames.
    for (let step = 0; step < WARM_STEPS; step++) simulate(PHYSICS_STEP);
    vehicle.render(0, world.origin); traffic.render(1, world.origin);
    rendering.warmView(vehicle.car, world.origin);
    renderer.setAnimationLoop(guardedFrame);
    // `?xr` in development emulates a Quest 3 (see xr-emulator.js).
    const emulate = new URLSearchParams(window.location.search).get('xr');
    if (import.meta.env.DEV && emulate !== null) (await import('./xr-emulator.js')).installXREmulator(emulate);
    void vr.detect();
    // Development-only inspection surface for automated driving and streaming checks.
    if (import.meta.env.DEV) window.__citydriver = { seed: SEED, city: CITY, nav: navGraph(), lanePose, roadAt, nearestLanePose, vehicle, onFoot, pigeons, traffic, props, nightLighting, weather, setSky, autodrive, audio, graphics, vr, vrStatus, currentMenuModel, stunts, emergency, keepDriving, endRun, cityGuide, taxi, taxiView, beginTaxi, beginFree, demolition, demolitionView, beginDemolition, testDrive: trials.car, jetTrial: trials.jetpack, startTestDrive, buyCar, get gameMode() { return game.mode; }, world, rendering, input, action,
      // (review kits stage any car through this, so it hands the car over first, as the garage once did)
      chooseCar: id => { if (CARS[id]) taxi.fleet.owned.add(id); chooseCar(id); }, applyPaint: garage.applyPaint, get carId() { return game.carId; }, get paint() { return garage.paint; }, get journey() { return journey; }, get changingJourney() { return changingJourney; }, get paused() { return game.paused; }, get started() { return game.started; } };
  } catch (error) { console.error('Could not start City Driver:', error); $('#loading').classList.add('loaded'); $('#error p').textContent = startupErrorMessage(error); $('#error').hidden = false; $('#error button').focus(); }
}
boot();
