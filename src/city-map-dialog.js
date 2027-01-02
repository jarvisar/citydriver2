import { DISTRICT_COLORS, WorldMap } from './city-world-map.js';
import { $ } from './hud-dom.js';
import { starText } from './jump-book.js';
import { distanceText, lengthText } from './units.js';
import { cityDistrict } from './world/city-route.js';
import { CITY } from './world/city.js';
import { CITY_PLACES, PLACE_TYPES } from './world/city-places.js';

const jumpName = (site, jumpBook) => {
  const best = jumpBook.best.get(site.id);
  return [`${site.name} near ${site.where}`, best === undefined ? '' : `Best ${lengthText(best)} ${starText(jumpBook.stars(site))}`].filter(Boolean).join(' · ');
};

// The city map: the dialog, its picture on the pause menu's tile, and a copy
// for the headset, which can't show the page
export function setupCityMap({ game, vehicle, onFoot, cityGuide, jumpBook }) {
  const dialog = $('world-map-dialog'), canvas = $('world-map'), status = $('world-map-status'), tile = $('map-tile');
  // (made by `prepare`, while the game loads)
  let map = null;
  const hereText = () => cityDistrict(vehicle.s, vehicle.u);
  // The city's named jumps, gold once landed (see JumpBook)
  // (a river jump is taken from either bank: a mark at each half)
  const jumps = () => jumpBook.sites.flatMap(site => (site.halves ?? [site]).map(from => ({ u: from.u, s: from.s, heading: from.heading, landed: jumpBook.best.has(site.id), site })));
  const paint = onto => map.draw(onto, vehicle, onFoot.parked, cityGuide.foundPlaces(), jumps());
  function prepare() {
    map = new WorldMap(CITY, cityGuide.mapCache); map.tile = map.tileImage();
    // The legend: each district this city has, and its share of the blocks
    const blocks = new Map();
    for (const label of map.labels) blocks.set(label.style, (blocks.get(label.style) ?? 0) + label.blocks);
    const total = [...blocks.values()].reduce((sum, n) => sum + n, 0);
    $('world-map-legend').innerHTML = Object.keys(DISTRICT_COLORS).filter(style => blocks.has(style)).map(style =>
      `<li><span class="world-map-swatch" style="--district-color:${DISTRICT_COLORS[style]}"></span>${style}<small>${Math.round(blocks.get(style) / total * 100)}%</small></li>`).join('')
        + '<li id="world-map-places"><span class="world-map-place"></span>Places found<small></small></li>'
        + '<li id="world-map-jumps"><span class="world-map-jump"></span>Jumps landed<small></small></li>'
        + '<li id="world-map-car" hidden><span class="world-map-marker"></span>Your car<small></small></li>';
    canvas.style.aspectRatio = String(map.aspect);
  }
  // Drawn again whenever it opens or the window changes size
  // (`within`: the dialog, or the copy of it the interface warm-up draws)
  function draw(within = dialog) {
    if (!within.open) return;
    // as wide as its column, or as tall as the dialog leaves room for once
    // its heading, and the key when that sits below the map, are counted
    const canvas = within.querySelector('#world-map'), body = canvas.closest('.world-map-body'), key = body.lastElementChild;
    const below = getComputedStyle(body).gridTemplateColumns.split(' ').length < 2;
    // After a rotation the old map can overflow the dialog. Count only the space outside the map.
    const chrome = within.scrollHeight - body.offsetHeight + (below ? key.offsetHeight + parseFloat(getComputedStyle(body).rowGap) : 0);
    // (the dialog's most is a calc() of the app's box, measured by filling it for a moment)
    within.style.height = '100%';
    const most = within.clientHeight;
    within.style.height = '';
    const room = Math.max(140, most - chrome - 2);
    canvas.style.width = `${Math.floor(Math.min(canvas.parentElement.clientWidth, room * map.aspect))}px`;
    paint(canvas);
  }
  function open() {
    // (and the player's own car, where they left it, and how far off)
    const { parked } = onFoot;
    $('world-map-car').hidden = !parked;
    $('world-map-places').querySelector('small').textContent = String(cityGuide.foundPlaces().length);
    $('world-map-jumps').hidden = !jumpBook.sites.length;
    $('world-map-jumps').querySelector('small').textContent = `${jumpBook.landed} / ${jumpBook.sites.length}`;
    if (parked) $('world-map-car').querySelector('small').textContent = distanceText(Math.hypot(parked.s - vehicle.s, parked.u - vehicle.u));
    status.textContent = hereText();
    dialog.showModal(); draw();
    $('close-world-map').focus();
  }
  // The headset's copy, and a number that changes with each
  const copy = { image: null, key: 0 };
  function drawCopy() {
    copy.image ??= document.createElement('canvas'); copy.image.width = 940;
    paint(copy.image); copy.key++;
  }
  function drawTile() {
    $('map-tile-found').textContent = `${cityGuide.exploration.found.size} of ${PLACE_TYPES.length} landmark types`;
    map?.drawTile(tile, vehicle, onFoot.parked);
  }
  if (globalThis.ResizeObserver) new ResizeObserver(() => {
    if (game.paused && tile.clientWidth && tile.dataset.drawn !== `${tile.clientWidth} ${tile.clientHeight}`) drawTile();
  }).observe(tile);
  window.addEventListener('resize', () => draw());
  // Under the mouse, or where a finger tapped, which says so until the next tap
  for (const type of ['pointerdown', 'pointermove']) canvas.addEventListener(type, event => {
    const box = canvas.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top, reach = event.pointerType === 'mouse' ? 11 : 16;
    const place = map?.placeAt(x, y, box.width, cityGuide.foundPlaces(), reach), jump = !place && map?.jumpAt(x, y, box.width, jumps(), reach);
    const name = place ? `${place.name} · ${CITY_PLACES[place.type].label}` : jump ? jumpName(jump.site, jumpBook) : map?.districtAt(x, y, box.width);
    status.textContent = name ?? hereText();
  });
  canvas.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') status.textContent = hereText(); });
  return { prepare, draw, open, drawTile, drawCopy, copy };
}
