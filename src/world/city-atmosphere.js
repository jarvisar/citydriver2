import * as THREE from 'three';

// The city's light and the sky's colors at any height of the sun, under a
// clear sky or a closed one. Both are drawn by hand as keys on the sun's
// height (degrees), not on the hour, so whatever the clock does the light
// belongs to the sun's place in the sky. A sunrise is cooler and pinker than
// a sunset: the clear sky has keys of its own for each, the same from
// midmorning on and by night.
//
// horizon: the sky low down on the sun's side, and the haze that way.
// away: the same opposite the sun, where a dusk is violet. zenith: overhead.
// glow: added toward the sun. band: a pink belt over the horizon opposite
// the sun, before it rises and after it sets. All of these, and the clouds'
// sunlit and shaded sides, and the town's own glow low in a night sky, are the
// display's own colors (see hazeSky). skyColor, groundColor and sunColor are
// the lights', and the numbers their strengths.
const COLORS = ['horizon', 'away', 'zenith', 'glow', 'band', 'cloudLit', 'cloudShade', 'skyColor', 'groundColor', 'sunColor', 'townGlow'];
const NUMBERS = ['skyLight', 'sunLight', 'moonLight', 'exposure', 'stars'];

// (the ground's light by night is warm and strong for what the sky gives: it
// is the lit streets', and all that tells the walls over them from the dark)
const NIGHT = {
  horizon: '#1a2541', away: '#16203a', zenith: '#070c1c', glow: '#000000', band: '#000000', cloudLit: '#46536f', cloudShade: '#1a1e2e', townGlow: '#2a2026',
  skyColor: '#8facdf', groundColor: '#9a7a5c', sunColor: '#8a84b8', skyLight: 1.15, sunLight: 0, moonLight: .8, exposure: .7, stars: 1,
};
const DAY = [
  [20, { horizon: '#dcdcd2', away: '#c6d8e4', zenith: '#6fa3d8', glow: '#4c3a1e', band: '#000000', cloudLit: '#fff6e6', cloudShade: '#a5b1c6', townGlow: '#000000',
    skyColor: '#c9ddf0', groundColor: '#797873', sunColor: '#ffe2b4', skyLight: 1.62, sunLight: 3, moonLight: 0, exposure: .79, stars: 0 }],
  [34, { horizon: '#c9dee9', away: '#bfd9ea', zenith: '#66a3dc', glow: '#403720', band: '#000000', cloudLit: '#ffffff', cloudShade: '#a3b4c8', townGlow: '#000000',
    skyColor: '#c9e2f2', groundColor: '#747876', sunColor: '#ffeecb', skyLight: 1.6, sunLight: 2.9, moonLight: 0, exposure: .775, stars: 0 }],
  [63, { horizon: '#c0dbea', away: '#bcd9ec', zenith: '#5c9edd', glow: '#363224', band: '#000000', cloudLit: '#ffffff', cloudShade: '#a5b7cb', townGlow: '#000000',
    skyColor: '#c9e2f2', groundColor: '#717977', sunColor: '#fff3de', skyLight: 1.6, sunLight: 2.85, moonLight: 0, exposure: .765, stars: 0 }],
];
const EVENING = [
  [-18, NIGHT],
  [-13, { ...NIGHT, horizon: '#2f3353', away: '#1c2745', zenith: '#0b1228', glow: '#04020a', skyColor: '#86a0d8', groundColor: '#98795f', skyLight: 1.24, moonLight: .5, exposure: .71, stars: .8 }],
  [-9, { horizon: '#6b5270', away: '#323d66', zenith: '#16244a', glow: '#1a0c0c', band: '#120a1a', cloudLit: '#75688c', cloudShade: '#2b2e48', townGlow: '#241a1c',
    skyColor: '#7f92d0', groundColor: '#94786a', sunColor: '#8a80b4', skyLight: 1.42, sunLight: 0, moonLight: 0, exposure: .75, stars: .35 }],
  [-6, { horizon: '#b26d6a', away: '#4e5b8e', zenith: '#29406f', glow: '#38170c', band: '#3a1d34', cloudLit: '#c98b93', cloudShade: '#4d4d72', townGlow: '#1c1213',
    skyColor: '#8a97d6', groundColor: '#74626a', sunColor: '#b48aa0', skyLight: 1.32, sunLight: .28, moonLight: 0, exposure: .79, stars: .08 }],
  [-3, { horizon: '#e08a5e', away: '#777da9', zenith: '#405a8c', glow: '#5e270c', band: '#56293a', cloudLit: '#f2a184', cloudShade: '#75698f', townGlow: '#0c0707',
    skyColor: '#9fa6da', groundColor: '#6a5f6f', sunColor: '#f08a68', skyLight: 1.32, sunLight: .56, moonLight: 0, exposure: .82, stars: 0 }],
  [.5, { horizon: '#f4a566', away: '#a797b6', zenith: '#5876a8', glow: '#7a3a10', band: '#46252c', cloudLit: '#ffbd8f', cloudShade: '#96809c', townGlow: '#000000',
    skyColor: '#b4b8de', groundColor: '#786c74', sunColor: '#ff8d4e', skyLight: 1.44, sunLight: 1.5, moonLight: 0, exposure: .84, stars: 0 }],
  [5, { horizon: '#f6bd84', away: '#cdb4b8', zenith: '#6f8dba', glow: '#7a4516', band: '#1c1012', cloudLit: '#ffd0a4', cloudShade: '#a08ea4', townGlow: '#000000',
    skyColor: '#c0c8e2', groundColor: '#7d747a', sunColor: '#ffab66', skyLight: 1.56, sunLight: 2.7, moonLight: 0, exposure: .84, stars: 0 }],
  [11, { horizon: '#efcba4', away: '#dbc4b8', zenith: '#7c9ac4', glow: '#6c431a', band: '#000000', cloudLit: '#ffdfbc', cloudShade: '#a3979f', townGlow: '#000000',
    skyColor: '#cbd0e0', groundColor: '#857a74', sunColor: '#ffc588', skyLight: 1.64, sunLight: 3.15, moonLight: 0, exposure: .825, stars: 0 }],
  // (the gold comes all round the sky, not only before the sun: a drive begins here)
  [15, { horizon: '#ebceab', away: '#d9c9bc', zenith: '#7b9dc9', glow: '#60401b', band: '#000000', cloudLit: '#ffe5c8', cloudShade: '#a59fae', townGlow: '#000000',
    skyColor: '#cbd3e3', groundColor: '#827a75', sunColor: '#ffce98', skyLight: 1.64, sunLight: 3.12, moonLight: 0, exposure: .815, stars: 0 }],
  ...DAY,
];
const MORNING = [
  [-18, NIGHT],
  [-13, { ...NIGHT, horizon: '#2a3558', away: '#1b2746', zenith: '#0b142c', glow: '#030308', skyColor: '#86a2da', groundColor: '#98795f', skyLight: 1.24, moonLight: .46, exposure: .71, stars: .75 }],
  [-9, { horizon: '#5e5a80', away: '#323f69', zenith: '#182a52', glow: '#120a10', band: '#100c1a', cloudLit: '#6e6d98', cloudShade: '#2c334f', townGlow: '#1c1518',
    skyColor: '#8098d4', groundColor: '#90766c', sunColor: '#8c8ec0', skyLight: 1.42, sunLight: 0, moonLight: 0, exposure: .75, stars: .3 }],
  [-6, { horizon: '#a27a90', away: '#54618f', zenith: '#2d4a7c', glow: '#28141a', band: '#33203c', cloudLit: '#bf8fa8', cloudShade: '#50587f', townGlow: '#100b0d',
    skyColor: '#8fa2da', groundColor: '#70626e', sunColor: '#b898b4', skyLight: 1.32, sunLight: .28, moonLight: 0, exposure: .79, stars: .06 }],
  [-3, { horizon: '#dba094', away: '#8189b4', zenith: '#4a6a9e', glow: '#45221a', band: '#4a2a42', cloudLit: '#f2ab9f', cloudShade: '#7a7a9f', townGlow: '#000000',
    skyColor: '#a6b2de', groundColor: '#696476', sunColor: '#f4a08c', skyLight: 1.33, sunLight: .54, moonLight: 0, exposure: .815, stars: 0 }],
  [.5, { horizon: '#f3bd9c', away: '#a6a6c6', zenith: '#6589ba', glow: '#603418', band: '#392334', cloudLit: '#ffc8b0', cloudShade: '#9a93b2', townGlow: '#000000',
    skyColor: '#b8c4e2', groundColor: '#757080', sunColor: '#ffa572', skyLight: 1.46, sunLight: 1.4, moonLight: 0, exposure: .83, stars: 0 }],
  [5, { horizon: '#f3cda6', away: '#bdbdd0', zenith: '#769dca', glow: '#623c1a', band: '#0e0910', cloudLit: '#ffdcc2', cloudShade: '#a5a2ba', townGlow: '#000000',
    skyColor: '#c2d0e6', groundColor: '#7a7780', sunColor: '#ffbd86', skyLight: 1.57, sunLight: 2.6, moonLight: 0, exposure: .825, stars: 0 }],
  [11, { horizon: '#e8d6bf', away: '#c6cfdc', zenith: '#76a4d4', glow: '#573c1d', band: '#000000', cloudLit: '#ffeedb', cloudShade: '#a6aabf', townGlow: '#000000',
    skyColor: '#c7d9ec', groundColor: '#7a7878', sunColor: '#ffd5a4', skyLight: 1.63, sunLight: 3, moonLight: 0, exposure: .805, stars: 0 }],
  ...DAY,
];
// Under a closed deck the light comes evenly from all of it: gray by day,
// slate at dusk, and at night the town's own light on its underside
const CLOSED_NIGHT = {
  horizon: '#2b2a35', away: '#282935', zenith: '#171a26', glow: '#000000', band: '#000000', cloudLit: '#3d3a45', cloudShade: '#24232e', townGlow: '#2c2220',
  skyColor: '#8f9cc6', groundColor: '#8e7058', sunColor: '#8a84b8', skyLight: 1.42, sunLight: 0, moonLight: .3, exposure: .72, stars: 0,
};
const CLOSED = [
  [-18, CLOSED_NIGHT],
  [-9, { ...CLOSED_NIGHT, moonLight: 0, horizon: '#353849', away: '#2f3343', zenith: '#1f2536', cloudLit: '#444759', cloudShade: '#2b2e3d', skyColor: '#8a9ccc', skyLight: 1.32, exposure: .74 }],
  [-5, { horizon: '#5a6077', away: '#525a72', zenith: '#3d475e', glow: '#0a0405', band: '#000000', cloudLit: '#6d7389', cloudShade: '#474e64', townGlow: '#140e0e',
    skyColor: '#98a6d0', groundColor: '#575a68', sunColor: '#d8b8b0', skyLight: 1.2, sunLight: 0, moonLight: 0, exposure: .77, stars: 0 }],
  [1, { horizon: '#8f93a5', away: '#868da2', zenith: '#6d7890', glow: '#140a07', band: '#000000', cloudLit: '#a9abba', cloudShade: '#737b90', townGlow: '#000000',
    skyColor: '#b4bfd8', groundColor: '#696d78', sunColor: '#ecd3c4', skyLight: 1.56, sunLight: .45, moonLight: 0, exposure: .78, stars: 0 }],
  [9, { horizon: '#a6b0bd', away: '#a1adbd', zenith: '#8794a8', glow: '#080503', band: '#000000', cloudLit: '#ccd1d8', cloudShade: '#8792a3', townGlow: '#000000',
    skyColor: '#cbd6e4', groundColor: '#6b737c', sunColor: '#ece4de', skyLight: 1.78, sunLight: .9, moonLight: 0, exposure: .745, stars: 0 }],
  [30, { horizon: '#adbcc9', away: '#aabac8', zenith: '#92a3b4', glow: '#000000', band: '#000000', cloudLit: '#dbe1e6', cloudShade: '#8d9aa9', townGlow: '#000000',
    skyColor: '#d8e2ea', groundColor: '#69737b', sunColor: '#e1eaf0', skyLight: 1.88, sunLight: 1.15, moonLight: 0, exposure: .725, stars: 0 }],
  [63, { horizon: '#afbecb', away: '#adbdcb', zenith: '#95a6b7', glow: '#000000', band: '#000000', cloudLit: '#dde3e8', cloudShade: '#8f9caa', townGlow: '#000000',
    skyColor: '#d8e2ea', groundColor: '#69737b', sunColor: '#e1eaf0', skyLight: 1.9, sunLight: 1.2, moonLight: 0, exposure: .72, stars: 0 }],
];

// Each table as one row of numbers a key, sampled along a monotone cubic
// (Fritsch and Carlson's): no color overshoots its keys, and none changes
// pace in a step as the sun passes one. Colors are mixed as the display
// shows them, which keeps a dusk's mixtures clean.
const SIZE = COLORS.length * 3 + NUMBERS.length, tint = new THREE.Color(), shown = {};
function table(keys) {
  const heights = keys.map(([height]) => height);
  const rows = keys.map(([, key]) => [...COLORS.flatMap(name => { tint.set(key[name]).getRGB(shown, THREE.SRGBColorSpace); return [shown.r, shown.g, shown.b]; }), ...NUMBERS.map(name => key[name])]);
  const n = rows.length, slopes = rows.map(() => new Float64Array(SIZE));
  for (let c = 0; c < SIZE; c++) {
    const rise = i => (rows[i + 1][c] - rows[i][c]) / (heights[i + 1] - heights[i]);
    for (let i = 1; i < n - 1; i++) {
      const a = rise(i - 1), b = rise(i), wa = heights[i] - heights[i - 1], wb = heights[i + 1] - heights[i];
      slopes[i][c] = a * b <= 0 ? 0 : 3 * (wa + wb) / ((2 * wb + wa) / a + (wb + 2 * wa) / b);
    }
  }
  return { heights, rows, slopes };
}
function sample({ heights, rows, slopes }, height, out) {
  const n = heights.length;
  let i = 0;
  while (i < n - 2 && height >= heights[i + 1]) i++;
  const width = heights[i + 1] - heights[i], x = Math.max(0, Math.min(1, (height - heights[i]) / width)), x2 = x * x, x3 = x2 * x;
  const a = 2 * x3 - 3 * x2 + 1, b = (x3 - 2 * x2 + x) * width, c = 3 * x2 - 2 * x3, d = (x3 - x2) * width;
  for (let k = 0; k < SIZE; k++) out[k] = a * rows[i][k] + b * slopes[i][k] + c * rows[i + 1][k] + d * slopes[i + 1][k];
  return out;
}
const morning = table(MORNING), evening = table(EVENING), closed = table(CLOSED);
const open = new Float64Array(SIZE), other = new Float64Array(SIZE), shut = new Float64Array(SIZE);

// The look of the sky at a sun `height` (degrees), `closure` of it (0 to 1)
// behind a deck: colors and numbers by name, into `out`. `rising`: 1 before
// noon, 0 after (anything between is a mixture of the two).
export function skyLook(height, rising, closure, out = {}) {
  sample(rising >= .5 ? morning : evening, height, open);
  if (rising > 0 && rising < 1) { sample(rising >= .5 ? evening : morning, height, other); const k = Math.min(rising, 1 - rising); for (let i = 0; i < SIZE; i++) open[i] += (other[i] - open[i]) * k; }
  if (closure > 0) { sample(closed, height, shut); for (let i = 0; i < SIZE; i++) open[i] += (shut[i] - open[i]) * closure; }
  COLORS.forEach((name, i) => { (out[name] ??= new THREE.Color()).setRGB(open[i * 3], open[i * 3 + 1], open[i * 3 + 2], THREE.SRGBColorSpace); });
  NUMBERS.forEach((name, i) => { out[name] = open[COLORS.length * 3 + i]; });
  return out;
}
