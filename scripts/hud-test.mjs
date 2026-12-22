import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const directory = '.artifacts/hud';
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true,
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [], report = [];
// On touch the lower left is all steering thumb, View and Pause stay put as
// Reset comes and goes, and Get out is well clear of the buttons that are held
async function inspectTouch(page, name) {
  const found = await page.evaluate(() => {
    const box = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); };
    const upright = innerHeight > innerWidth, blocked = new Set();
    for (let x = 12; x < innerWidth * .4; x += 12) for (let y = innerHeight * (upright ? .5 : .42); y < innerHeight - 6; y += 12) { const id = document.elementFromPoint(x, y)?.id; if (id !== 'scene') blocked.add(id); }
    const corner = () => ['#view', '#pause'].map(box), was = document.body.dataset.stuck;
    document.body.dataset.stuck = 'false'; const still = corner(); document.body.dataset.stuck = 'true'; const stuck = corner(); document.body.dataset.stuck = was;
    const use = document.querySelector('#use-car'), [ux, uy, uw, uh] = box('#use-car');
    const gaps = use.hidden ? [] : ['boost', 'handbrake'].map(key => { const [x, y, w] = box(`[data-drive-button=${key}]`); return Math.round(Math.hypot(ux + uw / 2 - x - w / 2, uy + uh / 2 - y - w / 2) - uh / 2 - w / 2); });
    return { blocked: [...blocked], still, stuck, gaps };
  });
  assert.deepEqual(found.blocked, [], `${name}: nothing under the steering thumb`);
  assert.deepEqual(found.still, found.stuck, `${name}: View and Pause stay put`);
  for (const gap of found.gaps) assert.ok(gap >= 15, `${name}: Get out is ${gap}px from a held button`);
}
const url = process.env.TEST_URL ?? 'http://127.0.0.1:5173';
const intersects = (a, b) => a.round && b.round ? Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2) < (a.width + b.width) / 2 - 1
  : a.x < b.x + b.width - 1 && a.x + a.width > b.x + 1 && a.y < b.y + b.height - 1 && a.y + a.height > b.y + 1;
async function inspect(page, name) {
  const layout = await page.evaluate(() => {
    const selectors = ['#taxi-hud', '#taxi-task', '.city-hud', '.drive-actions', '#city-guide', '[data-drive-button=boost]', '[data-drive-button=handbrake]', '#use-car', '#taxi-dash', '#touch-stick', '#stick-help'];
    const boxes = selectors.flatMap(selector => {
      const el = document.querySelector(selector), style = getComputedStyle(el), r = el.getBoundingClientRect();
      return style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0' || !r.width || !r.height ? [] : [{ selector, x: r.x, y: r.y, width: r.width, height: r.height, round: style.borderRadius === '50%' }];
    });
    return { width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth, boxes };
  });
  await page.screenshot({ path: `${directory}/${name}.png` });
  assert.ok(layout.scrollWidth <= layout.width, `${name}: no horizontal overflow`);
  for (const a of layout.boxes) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.width <= layout.width + 1 && a.y + a.height <= layout.height + 1, `${name}: ${a.selector} inside viewport ${JSON.stringify(a)}`);
    for (const b of layout.boxes) if (a.selector < b.selector) assert.ok(!intersects(a, b), `${name}: ${a.selector} overlaps ${b.selector}`);
  }
  for (const selector of ['#city-map', '#city-map-toggle', '#view', '#reset', '#pause', '#use-car', '[data-drive-button=boost]', '[data-drive-button=handbrake]']) {
    const el = page.locator(selector);
    if (await el.isVisible()) { const r = await el.boundingBox(); assert.ok(r.width >= 44 && r.height >= 44, `${name}: ${selector} touch target`); }
  }
  report.push({ name, ...layout });
}
try {
  for (const [name, width, height, touch] of [['phone', 390, 844, true], ['small-phone', 320, 568, true], ['landscape', 844, 390, true], ['small-landscape', 667, 375, true], ['short-landscape', 568, 320, true], ['tablet', 768, 1024, true], ['desktop', 1440, 960, false]]) {
    if (process.env.HUD_VIEWPORT && !process.env.HUD_VIEWPORT.split(',').includes(name)) continue;
    const page = await browser.newPage({ viewport: { width, height }, isMobile: touch, hasTouch: touch });
    page.setDefaultTimeout(60000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => localStorage.setItem('citydriver.graphics', JSON.stringify({ mode: 'basic' })));
    await page.goto(`${url}/?seed=4817&ao=0`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__citydriver && document.querySelector('#loading.loaded'));
    // Taxi shift puts the cab on standby: fares wait round it, and the clock
    // starts with the first one aboard
    await page.click('#start');
    await page.waitForFunction(() => window.__citydriver.taxi.waiting && getComputedStyle(document.querySelector('#welcome')).visibility === 'hidden');
    await page.evaluate(() => {
      const a = window.__citydriver, v = a.vehicle;
      a.traffic.setEnabled(false, v);
      // Start away from incidental pickups so screenshots do not board a passerby.
      v.s += 40; v.speed = 0; v.knock.x = v.knock.z = v.knock.spin = 0;
      v.update(0, {}); a.world.update(v.s, v.u); a.taxi.standby(v);
      v.render(1, a.world.origin); a.rendering.snap(); a.rendering.update(v.car, 1, a.world.origin);
    });
    await page.waitForTimeout(2400);
    await inspect(page, `${name}-standby`);
    assert.equal(await page.evaluate(() => window.__citydriver.taxi.target), null);
    // The street map is always up. Its fold button is the desktop's, and the Street map setting does the same everywhere.
    assert.equal(await page.locator('#city-map').isVisible(), true); assert.equal(await page.locator('#city-map-toggle').isVisible(), !touch);
    if (touch) {
      await inspectTouch(page, name);
      for (const [size, swapped] of [['large', false], ['large', true], ['small', true], ['medium', false]]) {
        await page.evaluate(([size, swapped]) => { document.querySelector(`[data-button-size=${size}]`).click(); if ((document.querySelector('#app').dataset.swapped === 'true') !== swapped) document.querySelector('#swap-sides').click(); }, [size, swapped]);
        await inspect(page, `${name}-${size}${swapped ? '-swapped' : ''}`);
      }
    }
    const fold = () => page.evaluate(() => document.querySelector('#street-map').click());
    await fold(); assert.equal(await page.locator('#city-map').isVisible(), false); await inspect(page, `${name}-no-map`); await fold();
    assert.equal(await page.locator('#city-map').isVisible(), true);
    await page.evaluate(() => {
      // A solo rider: the checks below read the single drop-off copy, and the nearest ring may hold a group.
      const a = window.__citydriver, t = a.taxi.customers.find(p => p.passengers === 1 && p.id !== a.taxi.blockedPickup?.id) ?? a.taxi.customers[0];
      Object.assign(a.vehicle, { s: t.s, u: t.u, speed: 0 });
      a.vehicle.knock.x = a.vehicle.knock.z = a.vehicle.knock.spin = 0;
    });
    await page.waitForFunction(() => window.__citydriver.taxi.status === 'driving');
    assert.equal(await page.evaluate(() => window.__citydriver.gameMode), 'taxi', 'the first fare starts the shift');
    await page.evaluate(() => window.__citydriver.traffic.setEnabled(false, window.__citydriver.vehicle));
    await page.waitForFunction(() => document.querySelector('#taxi-task').dataset.strip === 'fare');
    assert.match(await page.locator('#taxi-timer').textContent(), /^Speedy \d+s$/);
    assert.equal(await page.locator('#taxi-timer').getAttribute('data-rating'), 'speedy');
    assert.match(await page.locator('#taxi-fares').textContent(), /^Meter \$\d/);
    assert.equal(await page.locator('#next-city-stop').count(), 0);
    await inspect(page, `${name}-fare`);
    // The card is no bar across the view: its strip is no wider than the map and clock over it, or a quarter of a wide window
    const strip = await page.locator('#task-strip').boundingBox(), clock = await page.locator('#taxi-hud').boundingBox();
    assert.ok(strip.width <= Math.max(200, width * .25, clock.x + clock.width - strip.x + 1) && strip.height <= 48, `${name}: strip ${strip.width} x ${strip.height}`);
    // Its words go after a few seconds on the move, and the numbers stay
    await page.evaluate(() => { const { vehicle } = window.__citydriver; window.__still = setInterval(() => { vehicle.speed = 9; }, 30); });
    await page.waitForFunction(() => document.querySelector('#task-note').hidden, null, { timeout: 30000 });
    assert.equal(await page.locator('#task-strip').isVisible(), true); await inspect(page, `${name}-fare-steady`);
    await page.evaluate(() => { clearInterval(window.__still); window.__citydriver.vehicle.speed = 0; });
    await page.evaluate(() => { const run = window.__citydriver.taxi; run.fareLeft = 8; run.legElapsed = run.currentStop.limit * .9; });
    await page.waitForFunction(() => document.querySelector('#taxi-task').dataset.urgent === 'true'
      && document.querySelector('#taxi-timer').dataset.rating === 'slow');
    await page.evaluate(() => {
      const a = window.__citydriver, t = a.taxi.target ?? a.taxi.customers[0];
      Object.assign(a.vehicle, { s: t.s, u: t.u, speed: 0 });
      a.vehicle.knock.x = a.vehicle.knock.z = a.vehicle.knock.spin = 0;
    });
    await page.waitForFunction(() => window.__citydriver.taxi.delivered === 1);
    await page.waitForFunction(() => document.querySelector('#taxi-task-title').textContent === 'Find a passenger');
    await inspect(page, `${name}-pickup`);
    await page.evaluate(() => {
      const a = window.__citydriver;
      a.taxi.cash = 9999; a.taxi.boost = 0; a.input.touchButtons.boost = true;
      a.taxiView.hud(a.taxi, a.vehicle);
    });
    await inspect(page, `${name}-recharging`);
    await page.evaluate(() => { window.__citydriver.input.touchButtons.boost = false; });
    if (name === 'landscape') {
      await page.evaluate(() => {
        for (const edge of ['left', 'right']) document.documentElement.style.setProperty(`--safe-${edge}`, '44px');
        document.documentElement.style.setProperty('--safe-bottom', '21px');
        window.dispatchEvent(new Event('resize'));
      });
      await inspect(page, `${name}-safe-area`);
    }
    await page.evaluate(() => { document.body.dataset.controller = 'true'; });
    assert.equal(await page.locator('#taxi-buttons').isVisible(), false);
    assert.equal(await page.locator('#taxi-controller-boost').isVisible(), true);
    await inspect(page, `${name}-controller`);
    await page.evaluate(() => { document.body.dataset.controller = 'false'; });
    await page.click('#pause');
    for (const selector of ['#taxi-task', '#taxi-dash', '#taxi-buttons']) assert.equal(await page.locator(selector).isVisible(), false);
    await page.click('#resume');
    await page.evaluate(() => window.__citydriver.beginFree());
    await page.waitForTimeout(400);
    await inspect(page, `${name}-free`); if (touch) await inspectTouch(page, `${name}-free`);
    await page.close();
    console.log(`${name}: passed`);
  }
  assert.deepEqual(errors, []);
  await writeFile(`${directory}/report${process.env.HUD_VIEWPORT ? '-focused' : ''}.json`, JSON.stringify({ passed: true, errors, layouts: report }, null, 2));
  console.log('HUD checks passed: touch targets, no overlap, the steering side clear, button sizes and swapped sides, the street map, free fare choice, pickup/drop-off, deadlines, depleted boost, large earnings, safe areas, controller HUD, pause and free drive.');
} finally { await browser.close(); }
