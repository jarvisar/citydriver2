import test from 'node:test';
import assert from 'node:assert/strict';
import { CITY, DISTRICT_STYLES, CENTRE_STYLES, buildCity } from '../src/world/city.js';
import { worldMapLabels, DISTRICT_COLORS } from '../src/city-world-map.js';
import { CityMapCache } from '../src/city-map.js';

const cities = [CITY, buildCity(1065425237), buildCity(3)];

test('every city has one district of each kind, none of them tiny or most of the city', () => {
  for (const city of cities) {
    for (const style of [...DISTRICT_STYLES, ...CENTRE_STYLES]) assert.equal(city.districts.filter(d => d.style === style).length, 1, `seed ${city.seed}: ${style}`);
    const counts = {};
    for (const block of city.blocks) if (block.style) counts[block.style] = (counts[block.style] ?? 0) + 1;
    const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
    for (const style of DISTRICT_STYLES) {
      const share = (counts[style] ?? 0) / total;
      assert.ok(share > .05 && share < .32, `seed ${city.seed}: ${style} is ${Math.round(share * 100)}% of the city`);
    }
  }
});

// Land on a 20 m raster, by the district it is in
function landByDistrict(city) {
  const cells = new Map();
  for (let y = city.minY + 10; y < city.maxY; y += 20) for (let x = city.minX + 10; x < city.maxX; x += 20) {
    if (city.mask.at(x, y)) continue;
    const style = city.districtAt(x, y);
    if (!cells.has(style)) cells.set(style, []);
    cells.get(style).push({ x, y });
  }
  return cells;
}

test('downtown is a solid piece well inside the land, with Midtown along part of it, each a good part of the city', () => {
  for (const city of cities) {
    const land = landByDistrict(city), all = [...land.values()].flat(), [downtown, midtown] = CENTRE_STYLES.map(style => land.get(style) ?? []);
    // each what the city drew for it, as near as whole superblocks come
    assert.ok(downtown.length > all.length * .06 && downtown.length < all.length * .15, `seed ${city.seed}: downtown is ${(downtown.length / all.length * 100).toFixed(1)}% of the land`);
    assert.ok(midtown.length > all.length * .08 && midtown.length < all.length * .24, `seed ${city.seed}: Midtown is ${(midtown.length / all.length * 100).toFixed(1)}% of the land`);
    // the middle of town: not out at the edge of the land, not on the shore, and well inside downtown
    const middle = { x: all.reduce((sum, p) => sum + p.x, 0) / all.length, y: all.reduce((sum, p) => sum + p.y, 0) / all.length }, radius = Math.sqrt(all.length * 400 / Math.PI);
    const { u, s } = city.downtown;
    assert.ok(Math.hypot(u - middle.x, s - middle.y) < radius * .6, `seed ${city.seed}: downtown is ${Math.hypot(u - middle.x, s - middle.y).toFixed(0)} m from the middle of an island ${radius.toFixed(0)} m across`);
    for (let a = 0; a < 16; a++) {
      const across = Math.cos(a * Math.PI / 8), up = Math.sin(a * Math.PI / 8);
      assert.ok(!city.mask.at(u + across * 120, s + up * 120), `seed ${city.seed}: water within 120 m of the middle of town`);
      assert.equal(city.districtAt(u + across * 60, s + up * 60), 'Downtown');
    }
    // downtown is one piece, and Midtown lies along some of it
    const key = p => `${p.x},${p.y}`, own = new Set(downtown.map(key)), seen = new Set([key(downtown[0])]), queue = [downtown[0]];
    let around = 0, mid = 0;
    const midtownCells = new Set(midtown.map(key)), landCells = new Set(all.map(key));
    for (let k = 0; k < queue.length; k++) for (const [dx, dy] of [[20, 0], [-20, 0], [0, 20], [0, -20]]) {
      const next = { x: queue[k].x + dx, y: queue[k].y + dy }, id = key(next);
      if (own.has(id)) { if (!seen.has(id)) { seen.add(id); queue.push(next); } } else if (landCells.has(id)) { around++; if (midtownCells.has(id)) mid++; }
    }
    assert.ok(seen.size > downtown.length * .97, `seed ${city.seed}: downtown in pieces (${seen.size} of ${downtown.length})`);
    assert.ok(mid > around * .12, `seed ${city.seed}: Midtown is ${Math.round(mid / around * 100)}% of what borders downtown`);
    // and the skyline is there: its blocks are downtown's style
    const blocks = city.blocks.filter(block => block.style === 'Downtown');
    assert.ok(blocks.length > 20, `seed ${city.seed}: ${blocks.length} downtown blocks`);
  }
});

test('districts end at streets, most of them avenues or the river, and never inside a block', () => {
  for (const city of cities) {
    const { blocks, roads } = city, edges = new Map(), end = p => `${p.x},${p.y}`;
    for (const block of blocks) block.polygon.forEach((a, i) => { const b = block.polygon[(i + 1) % block.polygon.length]; edges.set(`${end(a)} ${end(b)}`, { block, road: roads[block.roads[i]], length: a.distanceTo(b) }); });
    let border = 0, along = 0;
    for (const [id, { block, road, length }] of edges) {
      const across = edges.get(id.split(' ').reverse().join(' '));
      if (!across || across.block.district === block.district) continue;
      border += length;
      if (road && road.kind !== 'minor') along += length;
    }
    assert.ok(along > border * .6, `seed ${city.seed}: ${Math.round(along / border * 100)}% of the borders are avenues`);
    // (every lot takes its architecture from the district its own middle is in)
    city.lots.forEach((lot, i) => {
      const c = lot.reduce((sum, p) => ({ x: sum.x + p.x / lot.length, y: sum.y + p.y / lot.length }), { x: 0, y: 0 });
      assert.equal(city.districtAt(c.x, c.y), blocks[city.lotBlocks[i]].district, `seed ${city.seed}: lot ${i} at ${c.x.toFixed(0)},${c.y.toFixed(0)}`);
    });
  }
});

test('the city map names every district the city has, on land, and has a color for each', () => {
  for (const city of cities) {
    const labels = worldMapLabels(city), named = new Set(labels.map(label => label.style));
    for (const block of city.blocks) if (block.style) assert.ok(named.has(block.style), `seed ${city.seed}: ${block.style} unnamed`);
    assert.ok(labels.filter(label => label.downtown).length <= 1);
    for (const label of labels) {
      assert.ok(DISTRICT_COLORS[label.style], `no color for ${label.style}`);
      assert.ok(!city.mask.at(label.x, label.y), `seed ${city.seed}: ${label.name} label in the water at ${label.x.toFixed(0)},${label.y.toFixed(0)}`);
    }
    // one name per district, and none twice
    assert.equal(labels.filter(label => !label.downtown).length, new Set(labels.filter(label => !label.downtown).map(label => label.style)).size);
    assert.ok(labels.length >= 6, `seed ${city.seed}: only ${labels.length} names`);
  }
});

test('the street map draws every shape that reaches its view, in the city order, and the whole city for the city map', () => {
  // Paths that remember their shapes, by first points and length
  const makePath = () => ({ shapes: [], moveTo(x, y) { this.shapes.push([x, y]); }, lineTo(x, y) { const s = this.shapes.at(-1); if (s.length < 4) s.push(x, y); s.count = (s.count ?? 1) + 1; },
    closePath() {}, addPath(other) { this.shapes.push(...other.shapes); } });
  const key = shape => shape.join(',') + `:${shape.count ?? 1}`;
  const keyOf = points => [points[0].x, points[0].y, ...(points[1] ? [points[1].x, points[1].y] : [])].join(',') + `:${points.length}`;
  const cache = new CityMapCache(CITY, makePath), drawn = [];
  const ctx = { save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, fill(path) { drawn.push(path); }, stroke(path) { drawn.push(path); } };
  // (in the order they are drawn)
  const layers = [...['blocks', 'lots', 'grounds', 'parks', 'water'].map(name => [cache.shapes[name], 0]), ...[...cache.lines].map(([width, lines]) => [lines, (width === 'path' ? 6 : width) / 2])];
  const reach = Math.hypot(208, 144) / 2 / .36;
  for (const [s, u] of [[0, 0], [400, -700], [-600, 900], [CITY.height / 2, 0], [0, -CITY.width / 2]]) for (const heading of [0, 1.1, -2.6]) {
    drawn.length = 0;
    cache.draw(ctx, { s, u, heading }, .36, 208, 144);
    assert.equal(drawn.length, layers.length, 'one fill or stroke a layer, as before');
    layers.forEach(([list, width], i) => {
      const order = new Map(list.map((points, k) => [keyOf(points), k])), seen = drawn[i].shapes.map(shape => order.get(key(shape)));
      assert.ok(seen.every((k, j) => k !== undefined && (!j || k > seen[j - 1])), 'shapes of this layer, in their order');
      const shown = new Set(seen);
      list.forEach((points, k) => {
        const xs = points.map(p => p.x), ys = points.map(p => p.y);
        const near = Math.min(...xs) - width <= u + reach && Math.max(...xs) + width >= u - reach && Math.min(...ys) - width <= s + reach && Math.max(...ys) + width >= s - reach;
        if (near) assert.ok(shown.has(k), `a shape reaching the view at ${s},${u} is left out`);
      });
    });
  }
  // The city map's whole paths hold every shape, in order
  for (const [name, list] of Object.entries(cache.shapes)) assert.deepEqual(cache[name].shapes.map(key), list.map(keyOf));
});
