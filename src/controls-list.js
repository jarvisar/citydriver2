// The pause menu's Controls page, for whatever the player is holding. Each
// row is the keys or buttons, then what they do. (README.md has the full table.)
const LISTS = {
  keys: [
    ['Driving', [['W A S D', 'Drive and steer'], ['Shift', 'Boost'], ['Space', 'Hold and steer to drift'], ['E', 'Get out, get in'], ['R', 'Reset car']]],
    ['Camera', [['Mouse', 'Look around'], ['Wheel', 'Zoom'], ['V', 'Change view'], ['C', 'Hold to look behind'], ['Q', 'Recenter']]],
    ['On foot', [['W A S D', 'Walk'], ['Shift', 'Sprint'], ['Space', 'Jump']]],
    ['Flying', [['W A S D', 'Fly and turn'], ['Space', 'Climb'], ['Shift', 'Descend'], ['E', 'Land']]],
    ['Menus', [['Esc', 'Pause'], ['G', 'Garage'], ['M', 'City map'], ['N', 'Street map'], ['H', 'Autodrive'], ['F', 'Fullscreen']]],
  ],
  pad: [
    ['Driving', [['RT LT', 'Gas, brake'], ['Left stick', 'Steer'], ['A', 'Boost'], ['X', 'Hold and steer to drift'], ['Y', 'Get out, get in'], ['D-pad down', 'Reset car'], ['D-pad up', 'Autodrive']]],
    ['Camera', [['Right stick', 'Look around'], ['D-pad left, right', 'Zoom'], ['B', 'Change view'], ['R3', 'Recenter, hold to look behind']]],
    ['On foot', [['Left stick', 'Walk'], ['RT', 'Sprint'], ['A', 'Jump']]],
    ['Flying', [['RT LT', 'Faster, slower'], ['LB', 'Climb'], ['RB', 'Descend'], ['Y', 'Land']]],
    ['Menus', [['Menu', 'Pause'], ['View', 'City map'], ['LB RB', 'Switch tabs'], ['A', 'Select'], ['B', 'Back']]],
  ],
  touch: [
    ['Driving', [['Left thumb', 'Drag to drive and steer, let go to stop'], ['Pull down', 'Brake, then reverse'], ['Boost', 'Hold'], ['Drift', 'Hold and steer, let go to boost'], ['Get out', 'Walk around, or get in another car']]],
    ['Camera', [['Right thumb', 'Drag to look around'], ['Pinch', 'Zoom'], ['Camera button', 'Change view'], ['Map', 'Tap for the city map']]],
    ['On foot', [['Left thumb', 'Drag to walk'], ['Jump', 'Tap, and again to flip'], ['Sprint', 'Hold']]],
    ['Flying', [['Left thumb', 'Fly and turn'], ['Climb', 'Hold'], ['Descend', 'Hold'], ['Get out', 'Land']]],
  ],
};

const OTHER = { 'Left thumb': 'Right thumb', 'Right thumb': 'Left thumb' };

// (letters and named buttons are keycaps, and a thumb or a stick is words)
const cap = (key, device) => device === 'touch' ? `<b>${key}</b>` : /^(Mouse|Wheel|.*stick|D-pad.*)$/.test(key) ? `<b>${key}</b>` : key.split(' ').map(each => `<kbd>${each}</kbd>`).join('');
// `swapped`: the touch controls the other way about
export function renderControls(list, device, swapped = false) {
  if (list.dataset.device === device && list.dataset.swapped === String(swapped)) return;
  list.dataset.device = device; list.dataset.swapped = String(swapped);
  list.innerHTML = LISTS[device].map(([heading, rows]) => `<section><h4>${heading}</h4><dl>${rows.map(([keys, does]) => `<div><dt>${cap(swapped && OTHER[keys] || keys, device)}</dt><dd>${does}</dd></div>`).join('')}</dl></section>`).join('');
}
