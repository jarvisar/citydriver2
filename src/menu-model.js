import { UNSAVED } from './chooser-model.js';
import { PRESETS } from './audio/mixer.js';
import { UNIT_CHOICES } from './units.js';

export const WEATHER_CHOICES = [
  ['auto', 'Auto'], ['clear', 'Clear'], ['cloudy', 'Cloudy'], ['overcast', 'Overcast'], ['fog', 'Fog'], ['showers', 'Sun showers'], ['rain', 'Rain'], ['storm', 'Thunderstorm'], ['snow', 'Snow'],
];
export const DAY_LENGTH_CHOICES = [[24, '24 minutes'], [48, '48 minutes'], [120, '2 hours'], [0, 'Stopped']];
export const cycleChoice = (list, value) => list[(list.indexOf(value) + 1) % list.length];
const VR_CONTROLS = 'Right trigger: gas · Left trigger: brake · Left stick: steer\nLeft grip: drift · Right grip: boost · A: camera · B: pause';
const VR_POINTING = 'Point and pull the trigger · Or use a stick and A · B to go back';

// Controls have stable names. Desktop binds them to its own markup, while VR
// lays out these same labels, values and commands on a canvas.
export function menuControls(state, actions) {
  const control = (label, activate, extra = {}) => ({ label, activate, ...extra });
  const newCityNote = state.saved === false ? 'Unsaved progress will be lost, including places and jump stars.' : 'Places and jump stars reset. Saved cars and cash carry over.';
  const run = state.mode !== 'free', taxi = state.mode === 'taxi', locked = state.started && run;
  // (another mode out of a run, or the run again, is asked twice, since it drops the run unrecorded)
  const leave = (id, control, ask = `Leave ${taxi ? 'shift' : 'run'}?`) => !run || state.over ? control : { ...control, label: state.leaveArmed === id ? ask : control.label, activate: () => actions.leave(id, control.activate) };
  return {
    start: control('Taxi shift', actions.start), taxi: control('Taxi shift', actions.taxi), demolition: control('Demolition', actions.demolition), free: control('Free drive', actions.free, { job: 'free' }),
    // (from the title the pause menu is only the settings)
    resume: control(state.started ? 'Resume' : 'Back', actions.resume), settings: control('Settings', actions.settings), back: control('Back', actions.back), exit: control('Exit VR', actions.exit),
    retry: control(taxi ? 'Next shift' : 'Play again', state.mode === 'demolition' ? actions.demolition : actions.taxi),
    // Free drive after a run, from the same spot in the player's own car
    keep: control('Free drive', actions.keep, { job: 'free' }),
    // (free drive's is New city, asked twice: it drops the places found and the jump stars)
    restart: run ? leave('restart', control('Restart run', actions.demolition), 'Restart run?')
      : control(state.newCityArmed ? 'Start a new city?' : 'New city', actions.newCity, { note: state.newCityArmed ? newCityNote : '' }),
    end: control(taxi ? 'End shift' : 'End run', actions.end), endTest: control('End test drive', actions.endTest, { shown: Boolean(state.testing) }),
    // (in free drive on a job's standby, its button would start what is
    // already waiting: Free drive takes its place, back in their own car)
    // (`job`: which mode the button starts, for its color and icon on the
    // pause screen. In a run it is Free drive, beside the other run.)
    switchMode: leave('switchMode', run || state.standby === 'taxi' ? control('Free drive', actions.free, { job: 'free' }) : control('Taxi shift', actions.taxi, { job: 'taxi' })),
    otherRun: leave('otherRun', state.mode === 'demolition' ? control('Taxi shift', actions.taxi, { job: 'taxi' })
      : state.standby === 'demolition' ? control('Free drive', actions.free, { job: 'free' }) : control('Demolition', actions.demolition, { job: 'demolition' })),
    // (the cabs and their liveries are in it too: in a shift only those, for the next shift)
    garage: control('Garage', actions.garage, { value: state.carName, disabled: state.started && state.mode === 'demolition' && !state.over }),
    autodrive: control('Autodrive', actions.autodrive, { toggle: state.autodrive, disabled: locked }),
    traffic: control('Traffic', actions.traffic, { toggle: state.traffic, disabled: locked }),
    driftTap: control('Tap to drift', actions.driftTap, { toggle: state.driftTap }),
    popups: control('Popups', actions.popups, { toggle: state.popups }), routeGuide: control('Route guide', actions.routeGuide, { toggle: state.routeGuide }), swapSides: control('Swap sides', actions.swapSides, { toggle: state.swapSides }), streetMap: control('Street map', actions.streetMap, { toggle: state.streetMap }),
    reset: control('Reset car', actions.reset, { value: state.running ? '−5 seconds' : '' }),
    map: control('City map', actions.map, { value: state.location.place }),
    hour: control('Time of day', actions.hour, { value: state.hour }),
    weather: control('Weather', actions.weather, { value: WEATHER_CHOICES.find(([id]) => id === state.weather)?.[1] }),
    view: control('Camera', actions.view, { value: state.view.replace(/ view$/, '') }),
    recenter: control('Recenter camera', actions.recenter), comfort: control('Comfort vignette', actions.comfort, { toggle: state.comfort }),
    lookSensitivity: control('Look sensitivity', actions.lookSensitivity, { value: `${Math.round((state.lookSensitivity ?? 1) * 100)}%` }),
    graphics: control('Graphics', actions.graphics, { value: state.graphics }),
    rate: control('Refresh rate', actions.rate, { value: state.rateChoice === null ? state.frameRate ? `Auto · ${Math.round(state.frameRate)} Hz` : 'Auto' : `${state.rateChoice} Hz` }),
    sound: control('Sound', actions.sound, { toggle: state.sound }),
    vibration: control('Vibration', actions.vibration, { toggle: state.vibration }),
    mix: control('Audio settings', actions.mix, { value: PRESETS[state.mix] ?? 'Custom' }),
    units: control('Units', actions.units, { value: UNIT_CHOICES.find(([id]) => id === state.units)?.[1] }),
  };
}

export function menuModel(state, controls, { garage, result, mapImage, mapKey, mark } = {}) {
  const item = (key, extra) => ({ id: key, ...controls[key], ...extra });
  const back = item('back', { footer: true });
  if (state.loading) return { id: 'loading', title: 'Loading city...', items: [] };
  if (state.chooser === 'map') return { id: 'map', title: 'City map', subtitle: state.location.place, image: mapImage, imageKey: mapKey, items: [back], hint: 'Press B to go back' };
  // (an unowned car's offer is a menu of its own, and Back goes back to the garage)
  if (state.chooser === 'garage' && garage.offer) return { id: 'car-offer', title: garage.offer.label, subtitle: garage.offer.summary,
    items: garage.offer.items, hint: VR_POINTING };
  if (state.chooser === 'garage') return { id: 'car-dialog', title: 'Garage', flow: true, hint: VR_POINTING,
    subtitle: garage.shift ? `${garage.balance}${garage.unsaved ? ` · ${UNSAVED}` : ''} · Choose a cab for the next shift` : `${garage.summary} · Paint ${garage.paintPrice} per color`,
    items: [...garage.paints, ...garage.liveries, ...garage.cars, ...garage.gear, back] };
  if (state.over) return { id: `${state.mode}-results`, title: `${result.heading} · ${result.cash}`,
    subtitle: [result.name, state.mode === 'demolition' ? result.next : result.best].filter(Boolean).join(' · '),
    hint: [result.promotion, [result.paid, result.found].filter(Boolean).join(' · '), VR_POINTING].filter(Boolean).join('\n'),
    items: [item('retry', { primary: true }), item('keep'), item('garage', { value: undefined }), item('exit', { footer: true })] };
  if (!state.started) return { id: 'title', title: 'city driver', wordmark: true, mark, hint: VR_CONTROLS,
    items: [item('start', { primary: true }), item('demolition'), item('free'), item('exit')] };
  if (!state.paused) return null;
  const drive = key => item(key, { group: 'Driving' });
  const view = key => item(key, { column: 1, group: 'View' });
  // (the two columns are kept level: together with the header and the hint they have to fit the panel's canvas, see VRStatus.build)
  return { id: 'pause', title: 'Paused', subtitle: [state.location.place, state.career].filter(Boolean).join(' · '), columns: 2,
    hint: state.mode === 'free' ? VR_CONTROLS.replace(' · B:', ' · Y: get out · B:') : VR_CONTROLS, items: [
      item('resume', { primary: true, header: true }), item('exit', { header: true }),
      ...(state.mode === 'taxi' ? ['end', 'switchMode', 'otherRun', 'garage'] : state.mode === 'demolition' ? ['restart', 'end', 'switchMode', 'otherRun']
        : ['switchMode', 'otherRun', 'garage', 'autodrive', 'traffic']).map(drive),
      drive('driftTap'), ...(state.mode === 'demolition' ? [] : [drive('routeGuide')]), drive('reset'), item('map', { group: 'The city' }), item('hour', { group: 'The city' }), item('weather', { group: 'The city' }),
      ...['view', 'recenter', 'lookSensitivity', 'comfort', 'graphics'].map(view), ...(state.rates.length ? [view('rate')] : []), view('popups'), view('units'),
      item('sound', { column: 1, group: 'Sound' }), item('mix', { column: 1, group: 'Sound' }), item('vibration', { column: 1, group: 'Sound' }),
    ] };
}
