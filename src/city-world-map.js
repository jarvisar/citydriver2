import { CITY, cityDistrict } from './world/city.js';
import { CityMapCache, drawParkedCar } from './city-map.js';
import { CITY_PLACES } from './world/city-places.js';

// The whole city on one page for the pause screen: every block tinted by its
// district, each neighborhood named where its blocks are, downtown, the
// places found so far in their notebook colors, the jumps, and the car. The
// streets, water, parks and venues' grounds come from the street map's cached
// paths.
export const DISTRICT_COLORS = {
  'Old town': '#c9785b', 'Market district': '#d9a441', 'Garden quarter': '#86b35e',
  'Warehouse district': '#9a93ad', 'Civic quarter': '#d9cfae', Midtown: '#6fa2d8',
};
const MARGIN = 60;
// How wide the pause menu's small map is drawn, in CSS pixels
const TILE_WIDTH = 420;

// Where the HUD says Downtown (see cityDistrict)
const DOWNTOWN = .558;
// Where to name each district: on the block nearest the middle of its
// blocks (the middle itself can be in the river), for any big enough to
// read, and downtown the same way. `blocks` counts each one's blocks.
export function worldMapLabels(city = CITY, minBlocks = 3) {
  const groups = new Map(), core = { style: 'Midtown', centres: [] };
  for (const block of city.blocks) {
    if (!block.style || block.sidewalk.length < 3) continue;
    const c = centre(block.sidewalk), index = city.neighbourhoodAt(c.x, c.y);
    const group = city.downtownDistance(c) < DOWNTOWN ? core : groups.get(index) ?? { style: city.districts[index]?.style ?? block.style, centres: [] };
    group.centres.push(c);
    if (group !== core) groups.set(index, group);
  }
  const place = ({ style, centres }, extra = {}) => {
    const middle = centre(centres), at = centres.reduce((best, c) => Math.hypot(c.x - middle.x, c.y - middle.y) < Math.hypot(best.x - middle.x, best.y - middle.y) ? c : best);
    return { name: style, style, x: at.x, y: at.y, blocks: centres.length, ...extra };
  };
  const labels = [...groups.values()].filter(group => group.centres.length >= minBlocks).map(group => place(group));
  if (core.centres.length) labels.push(place(core, { name: 'Downtown', downtown: true }));
  return labels;
}
function centre(points) {
  let x = 0, y = 0;
  for (const p of points) { x += p.x; y += p.y; }
  return { x: x / points.length, y: y / points.length };
}

export class WorldMap {
  constructor(city = CITY, cache = null) {
    this.city = city; this.cache = cache ?? new CityMapCache(city);
    // One path per district for the blocks' tint
    this.tints = new Map();
    for (const block of city.blocks) {
      if (!block.style || block.sidewalk.length < 3) continue;
      if (!this.tints.has(block.style)) this.tints.set(block.style, new Path2D());
      const path = this.tints.get(block.style);
      block.sidewalk.forEach((p, i) => path[i ? 'lineTo' : 'moveTo'](p.x, p.y)); path.closePath();
    }
    this.labels = worldMapLabels(city);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const piece of city.land) for (const p of piece.outer) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
    this.bounds = { minX: minX - MARGIN, minY: minY - MARGIN, maxX: maxX + MARGIN, maxY: maxY + MARGIN };
  }
  get aspect() { const b = this.bounds; return (b.maxX - b.minX) / (b.maxY - b.minY); }
  // World (u, s) to canvas pixels, for a canvas `width` CSS pixels wide
  frame(width) {
    const b = this.bounds, scale = width / (b.maxX - b.minX);
    return { scale, height: (b.maxY - b.minY) * scale, toCanvas: (u, s) => [(u - b.minX) * scale, (b.maxY - s) * scale], toWorld: (x, y) => ({ u: b.minX + x / scale, s: b.maxY - y / scale }) };
  }
  // The found place under a canvas point, if one's marker is there
  placeAt(x, y, width, found) {
    const { toCanvas } = this.frame(width);
    let best = null, nearest = 11;
    for (const place of found) {
      const [px, py] = toCanvas(place.u, place.s), distance = Math.hypot(px - x, py - y);
      if (distance < nearest) { best = place; nearest = distance; }
    }
    return best;
  }
  // The jump under a canvas point, if its marker is there (see draw)
  jumpAt(x, y, width, jumps) {
    const { toCanvas } = this.frame(width);
    let best = null, nearest = 10;
    for (const jump of jumps) {
      const [px, py] = toCanvas(jump.u, jump.s), distance = Math.hypot(px - x, py - y);
      if (distance < nearest) { best = jump; nearest = distance; }
    }
    return best;
  }
  // The district under a canvas point, as the HUD would name it there
  districtAt(x, y, width) {
    const { u, s } = this.frame(width).toWorld(x, y), b = this.bounds;
    if (u < b.minX || u > b.maxX || s < b.minY || s > b.maxY || this.city.mask.at(u, s)) return null;
    return cityDistrict(s, u);
  }
  // (drawn while the game loads, so the first pause has it ready)
  tileImage(ratio = Math.min(window.devicePixelRatio || 1, 2)) {
    const image = document.createElement('canvas'), { height } = this.frame(TILE_WIDTH);
    image.width = Math.round(TILE_WIDTH * ratio); image.height = Math.round(height * ratio);
    this.paint(image.getContext('2d'), TILE_WIDTH, ratio);
    return image;
  }
  // The pause menu's tile: the city filling the canvas, without names or
  // markers, and the player on it. The city is drawn once and kept.
  drawTile(canvas, vehicle, parked = null) {
    const ratio = Math.min(window.devicePixelRatio || 1, 2), width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    // (its size as drawn: a phone turned over stretches it until it is drawn again)
    canvas.dataset.drawn = `${width} ${height}`;
    const cover = Math.max(width, height * this.aspect);
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d'), { height: tall, toCanvas } = this.frame(cover), [x, y] = toCanvas(vehicle.u, vehicle.s);
    // (as near the player as its edges allow)
    const left = Math.min(Math.max(0, x - width / 2), cover - width), top = Math.min(Math.max(0, y - height / 2), tall - height);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.translate(-left, -top);
    ctx.drawImage(this.tile ??= this.tileImage(ratio), 0, 0, cover, tall);
    if (parked) drawParkedCar(ctx, ...toCanvas(parked.u, parked.s), 7);
    this.arrow(ctx, x, y, vehicle.heading ?? 0);
  }
  // (`parked`: the car the player left, { s, u }, if there is one: see OnFoot.
  // `found`: the places found. `jumps`: the city's named jumps, each
  // { u, s, heading, landed })
  draw(canvas, vehicle, parked = null, found = [], jumps = []) {
    const width = canvas.clientWidth || canvas.width, { height, toCanvas } = this.frame(width);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) { canvas.width = pixelWidth; canvas.height = pixelHeight; }
    const ctx = canvas.getContext('2d');
    this.paint(ctx, width, ratio);
    // The places found, in their notebook colors, under the names
    const small = width < 560;
    for (const place of found) {
      const [x, y] = toCanvas(place.u, place.s);
      ctx.beginPath(); ctx.arc(x, y, small ? 4.5 : 6, 0, Math.PI * 2);
      ctx.fillStyle = CITY_PLACES[place.type]?.color ?? '#f5f4e9'; ctx.strokeStyle = '#17262f'; ctx.lineWidth = small ? 1.5 : 2; ctx.stroke(); ctx.fill();
    }
    // The jumps: a wedge pointing the way to take each, gold once landed
    for (const jump of jumps) {
      const [x, y] = toCanvas(jump.u, jump.s), size = small ? 5 : 7;
      ctx.save(); ctx.translate(x, y); ctx.rotate(jump.heading);
      ctx.beginPath(); ctx.moveTo(0, -size); ctx.lineTo(size * .8, size * .7); ctx.lineTo(-size * .8, size * .7); ctx.closePath();
      ctx.fillStyle = jump.landed ? '#e3b02c' : '#5fd0c0'; ctx.strokeStyle = '#17262f'; ctx.lineWidth = small ? 1.5 : 2; ctx.stroke(); ctx.fill();
      ctx.restore();
    }
    // Names, downtown's first; one that would overlap a name already drawn is
    // left out, as a small map runs out of room
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    const drawn = [];
    for (const label of [...this.labels].sort((a, b) => Number(Boolean(b.downtown)) - Number(Boolean(a.downtown)))) {
      const [x, y] = toCanvas(label.x, label.y), lines = label.downtown ? ['DOWNTOWN'] : label.name.toUpperCase().split(' ');
      ctx.font = `${label.downtown ? 700 : 500} ${label.downtown ? (small ? 12 : 16) : small ? 11 : 14}px Oswald, 'Arial Narrow', Arial, sans-serif`;
      const lineHeight = label.downtown ? 15 : small ? 11 : 14, top = y - (lines.length - 1) * lineHeight / 2;
      const half = Math.max(...lines.map(line => ctx.measureText(line).width)) / 2 + 2;
      const box = { left: x - half, right: x + half, top: top - lineHeight / 2, bottom: top + (lines.length - .5) * lineHeight };
      if (drawn.some(other => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top)) continue;
      drawn.push(box);
      lines.forEach((line, i) => {
        ctx.lineWidth = small ? 3 : 4; ctx.strokeStyle = '#17262fd9'; ctx.strokeText(line, x, top + i * lineHeight);
        ctx.fillStyle = label.downtown ? '#ffd238' : '#f5f4e9'; ctx.fillText(line, x, top + i * lineHeight);
      });
    }
    if (parked) drawParkedCar(ctx, ...toCanvas(parked.u, parked.s), small ? 7 : 9);
    // The car: a white arrow pointing the way it faces (heading 0 is north)
    if (vehicle) this.arrow(ctx, ...toCanvas(vehicle.u, vehicle.s), vehicle.heading ?? 0);
  }
  arrow(ctx, x, y, heading) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(heading);
    ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fillStyle = '#ffd23840'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6.5, 7); ctx.lineTo(0, 3.5); ctx.lineTo(-6.5, 7); ctx.closePath();
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#17262f'; ctx.lineWidth = 2; ctx.stroke(); ctx.fill();
    ctx.restore();
  }
  // The city itself, `width` CSS pixels across: districts, lots, water and streets
  paint(ctx, width, ratio) {
    const { scale, height } = this.frame(width), b = this.bounds, cache = this.cache;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#20383e'; ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.translate(-b.minX * scale, b.maxY * scale); ctx.scale(scale, -scale);
    for (const [style, path] of this.tints) { ctx.fillStyle = DISTRICT_COLORS[style] ?? '#48626a'; ctx.fill(path); }
    // the lots a shade darker, so the blocks keep their grain
    ctx.fillStyle = '#10202614'; ctx.fill(cache.lots);
    ctx.fillStyle = '#e4d9ba'; ctx.fill(cache.grounds);
    ctx.fillStyle = '#4e705d'; ctx.fill(cache.parks);
    ctx.fillStyle = '#477e8b'; ctx.fill(cache.water, 'evenodd');
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const [key, path] of cache.roads) {
      if (key === 'path') continue;
      ctx.strokeStyle = '#2b3f47'; ctx.lineWidth = Math.max(key, 1.4 / scale); ctx.stroke(path);
    }
    ctx.restore();
  }
}
