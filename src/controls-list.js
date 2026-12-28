// The pause menu's Controls page, for whatever the player is holding. Each
// row is the keys or buttons, then what they do. (README.md has the full table.)
const LISTS = {
  keys: [
    ['Driving', [['W A S D', 'Drive and steer'], ['Shift', 'Boost, siren in emergency vehicles'], ['Space', 'Hold and steer to drift, let go for a turbo'], ['E', 'Get out, get in'], ['R', 'Reset car']]],
    ['Jumping a car', [['Space', 'Tap when leaving a ramp for a trick'], ['Space', 'Hold in the air and steer to spin']]],
    ['Camera', [['Mouse', 'Look around'], ['Wheel', 'Zoom'], ['V', 'Change view'], ['C', 'Hold to look behind'], ['Q', 'Recenter']]],
    ['On foot', [['W A S D', 'Walk'], ['Shift', 'Sprint'], ['Space', 'Jump, again to flip'], ['Space', 'Hold in the air for the jetpack'], ['Space', 'Tap high up for the parachute']]],
    ['Flying', [['W A S D', 'Fly and turn'], ['Space', 'Climb'], ['Shift', 'Descend'], ['E', 'Land, again to jump out'], ['A D', 'Double-tap to roll (plane)'], ['Space', 'Double-tap to loop (plane)']]],
    ['Menus', [['Esc', 'Pause'], ['G', 'Garage'], ['M', 'City map'], ['N', 'Street map'], ['H', 'Autodrive'], ['F', 'Fullscreen'], ['O', 'Soft shading']]],
  ],
  pad: [
    ['Driving', [['RT LT', 'Gas, brake'], ['Left stick', 'Steer'], ['A', 'Boost, siren in emergency vehicles'], ['X', 'Hold and steer to drift, let go for a turbo'], ['Y', 'Get out, get in'], ['D-pad down', 'Reset car'], ['D-pad up', 'Autodrive']]],
    ['Jumping a car', [['X', 'Tap when leaving a ramp for a trick'], ['X', 'Hold in the air and steer to spin']]],
    ['Camera', [['Right stick', 'Look around'], ['D-pad left, right', 'Zoom'], ['B', 'Change view'], ['R3', 'Recenter, hold to look behind']]],
    ['On foot', [['Left stick', 'Walk'], ['RT', 'Sprint'], ['A', 'Jump, again to flip'], ['A', 'Hold in the air for the jetpack'], ['A', 'Tap high up for the parachute']]],
    ['Flying', [['RT LT', 'Faster, slower'], ['LB', 'Climb'], ['RB', 'Descend'], ['Y', 'Land, again to jump out'], ['Left stick', 'Flick twice sideways to roll (plane)'], ['LB', 'Double-tap to loop (plane)']]],
    ['Menus', [['Menu', 'Pause'], ['View', 'City map'], ['LB RB', 'Switch tabs'], ['A', 'Select'], ['B', 'Back']]],
  ],
  touch: [
    ['Driving', [['Left thumb', 'Drag to drive and steer, let go to stop'], ['Pull down', 'Brake, then reverse'], ['Boost', 'Hold, siren in emergency vehicles'], ['Drift', 'Hold and steer, let go for a turbo'], ['Get out', 'Walk around, or get in another car']]],
    ['Jumping a car', [['Drift', 'Tap when leaving a ramp for a trick'], ['Drift', 'Hold in the air and steer to spin']]],
    ['Camera', [['Right thumb', 'Drag to look around'], ['Pinch', 'Zoom'], ['Camera button', 'Change view'], ['Map', 'Tap for the city map']]],
    ['On foot', [['Left thumb', 'Drag to walk'], ['Sprint', 'Hold'], ['Jump', 'Tap, again to flip'], ['Jump', 'Hold in the air for the jetpack'], ['Jump', 'Tap high up for the parachute']]],
    ['Flying', [['Left thumb', 'Fly and turn'], ['Climb', 'Hold'], ['Descend', 'Hold'], ['Get out', 'Land, again to jump out'], ['Left thumb', 'Flick twice sideways to roll (plane)'], ['Climb', 'Double-tap to loop (plane)']]],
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
  takeOff: { keys: 'Hold W', pad: 'RT', vr: 'Right trigger', touch: 'Push the stick up' },
  roll: { keys: 'Double-tap A or D', pad: 'Flick the left stick twice', vr: 'Flick the left stick twice', touch: 'Flick the stick twice sideways' },
};
export const buttonName = (button, device) => BUTTONS[button][device];

// How to fly what flies, by its `kind` (the plane needs a run at it first)
export function flightHelp(kind, device) {
  const climb = { keys: 'Space / Shift: climb / descend', pad: `${kind === 'plane' ? 'Left stick' : 'LB / RB'}: climb / descend`,
    vr: 'Right stick: climb / descend', touch: 'Hold Climb or Descend' }[device];
  return kind === 'plane' ? `${buttonName('takeOff', device)} to take off · ${climb}` : climb;
}
export const jetpackHelp = device => `Get out and hold ${buttonName('jump', device)} in the air to fly`;
// A headset's controls, under its HUD at the start of a drive (`free`: in free drive)
export const headsetControls = (mode, free) => mode === 'walking' ? 'Left stick: walk · Right stick: look · Left grip: jump · Right grip: sprint · Y: get in · B: pause'
  : `${mode === 'flying' ? 'Triggers: forward, back · Left stick: turn · Right stick or grips: up, down' : 'Right trigger: gas · Left trigger: brake · Left stick: steer · Grips: drift, boost'}${free ? ' · Y: get out' : ''} · B: pause`;

const OTHER = { 'Left thumb': 'Right thumb', 'Right thumb': 'Left thumb' };

// (letters and named buttons are keycaps, and a thumb or a stick is words)
const cap = (key, device) => device === 'touch' ? `<b>${key}</b>` : /^(Mouse|Wheel|.*stick|D-pad.*)$/.test(key) ? `<b>${key}</b>` : key.split(' ').map(each => `<kbd>${each}</kbd>`).join('');
// `swapped`: the touch controls the other way about
export function renderControls(list, device, swapped = false) {
  if (list.dataset.device === device && list.dataset.swapped === String(swapped)) return;
  list.dataset.device = device; list.dataset.swapped = String(swapped);
  list.innerHTML = LISTS[device].map(([heading, rows]) => `<section><h4>${heading}</h4><dl>${rows.map(([keys, does]) => `<div><dt>${cap(swapped && OTHER[keys] || keys, device)}</dt><dd>${does}</dd></div>`).join('')}</dl></section>`).join('');
}
