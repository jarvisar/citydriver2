// The pause menu's Controls page, for whatever the player is holding. Each
// row is the keys or buttons, then what they do. (README.md has the full table.)
const drift = tap => tap ? 'Tap while steering to drift. Tap again for a turbo.' : 'Hold and steer to drift. Release for a turbo.';
const jumps = (key, overhead = false) => {
  const rows = [[key, 'Tap at takeoff to do a trick']];
  if (!overhead) rows.push([key, 'After takeoff, hold and steer to spin']);
  return rows;
};
const jump = key => [[key, 'Jump. Tap again to flip.'], [key, 'Hold to fly with the jetpack'], [key, 'Tap high above the ground to open the parachute']];
const land = 'Land. Press again in flight to jump out.';
const boost = 'Hold to boost. Emergency vehicles also sound a siren.';
const LISTS = {
  keys: [
    ['Driving', [['W S', 'Accelerate and brake'], ['A D', 'Steer'], ['Shift', boost], ['Space', drift], ['E', 'Get in or out'], ['R', 'Reset car'], ['H', 'Autodrive']]],
    ['Jumps', jumps('Space')],
    ['Camera', [['Mouse', 'Look around'], ['Mouse wheel', 'Zoom'], ['V', 'Change view'], ['C', 'Hold to look behind'], ['Q', 'Recenter camera']]],
    ['On foot', [['W A S D', 'Walk'], ['Shift', 'Sprint'], ...jump('Space')]],
    ['Flying', [['W A S D', 'Fly and turn'], ['Space', 'Climb'], ['Shift', 'Descend'], ['E', land], ['A D', 'Double-tap either key to roll the plane'], ['Space', 'Double-tap to loop the plane']]],
    ['Menus and display', [['P Esc', 'Pause'], ['G', 'Garage'], ['M', 'City map'], ['N', 'Street map'], ['F', 'Fullscreen'], ['O', 'Soft shading']]],
  ],
  pad: [
    ['Driving', [['RT LT', 'Accelerate and brake'], ['Left stick', 'Steer'], ['A', boost], ['X', drift], ['Y', 'Get in or out'], ['D-pad down', 'Reset car'], ['D-pad up', 'Autodrive']]],
    ['Jumps', jumps('X')],
    ['Camera', [['Right stick', 'Look around'], ['D-pad left/right', 'Zoom'], ['B', 'Change view'], ['R3', 'Press to recenter. Hold to look behind.']]],
    ['On foot', [['Left stick', 'Walk'], ['RT', 'Sprint'], ...jump('A')]],
    ['Flying', [['RT LT', 'Speed up and slow down'], ['Left stick', 'Steer'], ['LB', 'Climb'], ['RB', 'Descend'], ['Y', land], ['Left stick', 'Flick left or right twice to roll the plane'], ['LB', 'Double-tap to loop the plane']]],
    ['Menus', [['Menu', 'Pause'], ['View', 'City map'], ['LB RB', 'Switch tabs'], ['A', 'Select'], ['B', 'Back']]],
  ],
  touch: overhead => [
    ['Driving', [
      ...(overhead ? [['Overhead view', 'Drag anywhere to drive. Release to stop.'], ['Drift', 'Hold to brake']]
        : [['Left thumb', 'Drag to steer and accelerate. Release to stop.'], ['Drag down', 'Brake, then reverse'], ['Drift', drift]]),
      ['Boost', boost], ['Get out', 'Leave the vehicle'], ['Get in', 'Enter a nearby vehicle'],
    ]],
    ['Jumps', jumps('Drift', overhead)],
    ['Camera and map', [...(overhead ? [] : [['Right thumb', 'Drag to look around']]), ['Pinch', 'Zoom'], ['Camera button', 'Change view'], ['Street map', 'Tap to open the city map']]],
    ['On foot', [[overhead ? 'Anywhere' : 'Left thumb', 'Drag to walk'], ['Sprint', 'Hold to run'], ...jump('Jump')]],
    ['Flying', [[overhead ? 'Anywhere' : 'Left thumb', 'Fly and turn'], ['Climb', 'Hold to climb'], ['Descend', 'Hold to descend'], ['Get out', 'Land. Tap again to jump out in flight.'], [overhead ? 'Anywhere' : 'Left thumb', 'Flick left or right twice to roll the plane'], ['Climb', 'Double-tap to loop the plane']]],
  ],
};

// What a button is called in a sentence ("Hold Space to..."), and the gestures
// that go by a name of their own
const BUTTONS = {
  use: { keys: 'E', pad: 'Y', vr: 'Y', touch: 'Get out' },
  jump: { keys: 'Space', pad: 'A', vr: 'the left grip', touch: 'Jump' },
  drift: { keys: 'Space', pad: 'X', vr: 'the left grip', touch: 'Drift' },
  boost: { keys: 'Shift', pad: 'A', vr: 'the right grip', touch: 'Boost' },
  climb: { keys: 'Space', pad: 'LB', vr: 'the left grip', touch: 'Climb' },
  lookBehind: { keys: 'C', pad: 'R3' },
  takeOff: { keys: 'Hold W', pad: 'Hold RT', vr: 'Hold the right trigger', touch: 'Push the stick up' },
  roll: { keys: 'Double-tap A or D', pad: 'Flick the left stick twice to one side', vr: 'Flick the left stick twice to one side', touch: 'Flick left or right twice' },
};
export const buttonName = (button, device) => BUTTONS[button][device];

// How to fly what flies, by its `kind` (the plane needs a run at it first)
export function flightHelp(kind, device) {
  const climb = { keys: 'Space to climb, Shift to descend', pad: 'LB to climb, RB to descend',
    vr: 'Use the right stick to climb or descend', touch: 'Hold Climb or Descend' }[device];
  return kind === 'plane' ? `${buttonName('takeOff', device)} to take off · ${climb}` : climb;
}
export const jetpackHelp = device => `On foot, hold ${buttonName('jump', device)} to fly`;
// A headset's controls, under its HUD at the start of a drive (`free`: in free drive)
export const headsetControls = (mode, free) => mode === 'walking' ? 'Left stick: walk · Right stick: look · Left grip: jump · Right grip: sprint · Y: get in · B: pause'
  : `${mode === 'flying' ? 'Triggers: forward, back · Left stick: turn · Right stick or grips: up, down' : 'Right trigger: gas · Left trigger: brake · Left stick: steer · Grips: drift, boost'}${free ? ' · Y: get out' : ''} · B: pause`;

const OTHER = { 'Left thumb': 'Right thumb', 'Right thumb': 'Left thumb' };

// (letters and named buttons are keycaps, and a thumb or a stick is words)
const cap = (key, device) => device === 'touch' || /^(Mouse.*|.*stick|D-pad.*)$/.test(key) ? `<b>${key}</b>` : key.split(' ').map(each => `<kbd>${each}</kbd>`).join('');
// `swapped`: the touch controls the other way about
export function renderControls(list, device, { swapped, tap, overhead }) {
  const layout = `${device}-${swapped}-${tap}-${overhead}`;
  if (list.dataset.layout === layout) return;
  list.dataset.layout = layout; list.dataset.device = device;
  const sections = device === 'touch' ? LISTS.touch(overhead) : LISTS[device];
  list.innerHTML = sections.map(([heading, rows]) => `<section><h4>${heading}</h4><dl>${rows.map(([keys, does]) => `<div><dt>${cap(swapped && OTHER[keys] || keys, device)}</dt><dd>${typeof does === 'function' ? does(tap) : does}</dd></div>`).join('')}</dl></section>`).join('');
}
