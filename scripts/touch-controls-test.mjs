// The touch controls through real browser touches, on a phone both ways up:
// what the stick makes the car do, lifting and changing thumbs, taps on the
// HUD and the menus with a thumb still down, and swapped sides.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = process.argv[2] ?? '.artifacts/touch-controls';
await mkdir(out, { recursive: true });
const server = await createServer({ server: { port: 0, host: '127.0.0.1', watch: null, hmr: false }, logLevel: 'error' });
await server.listen();
let browser;
try {
  browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: [...(process.platform === 'win32' ? ['--use-angle=d3d11', '--enable-gpu'] : []), '--ignore-gpu-blocklist'] });
  const errors = [];
  for (const [name, width, height] of [['portrait', 390, 844], ['landscape', 844, 390]]) {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
    page.setDefaultTimeout(120000);
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('citydriver.graphics', JSON.stringify({ mode: 'basic' })));
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?seed=4817&ao=0`);
    await page.waitForFunction(() => window.__citydriver && document.querySelector('#loading.loaded'));
    const cdp = await page.context().newCDPSession(page), down = new Map();
    const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, { x, y }]) => ({ id, x, y, radiusX: 8, radiusY: 8, force: 1 })) });
    const press = async (id, x, y) => { down.set(id, { x, y }); await send('touchStart', [...down]); };
    const move = async (id, x, y) => { down.set(id, { x, y }); await send('touchMove', [...down]); };
    const lift = async id => { const at = down.get(id); down.delete(id); await send('touchEnd', down.size ? [[id, at]] : []); };
    const middle = async selector => { const box = await page.locator(selector).boundingBox(); return [box.x + box.width / 2, box.y + box.height / 2]; };
    const tap = async selector => { await page.locator(selector).scrollIntoViewIfNeeded(); await press(9, ...await middle(selector)); await page.waitForTimeout(60); await lift(9); await page.waitForTimeout(150); };
    const game = (run, arg) => page.evaluate(run, arg);
    const drive = () => game(() => { const { input, vehicle } = window.__citydriver; return { ...input.touchStick.vector, speed: vehicle.speed, throttle: vehicle.audioTelemetry.throttle, brake: vehicle.audioTelemetry.brake }; });
    // The car on an open stretch of its street at a speed (m/s)
    const roll = speed => game(speed => { const g = window.__citydriver; g.action('reset'); g.vehicle.speed = speed; }, speed);

    await tap('#free-drive');
    await page.waitForFunction(() => window.__citydriver.started && !window.__citydriver.paused && !window.__citydriver.changingJourney);
    await game(() => { const g = window.__citydriver; g.traffic.setEnabled(false); });
    const x = Math.round(width * .22), y = Math.round(height * .72);

    // On a first visit the stick waits in its corner under its caption, and comes to the thumb
    const seen = () => game(() => Number(getComputedStyle(document.querySelector('#touch-stick')).opacity));
    const rest = await middle('#touch-stick');
    assert.ok(rest[0] < width * .3 && rest[1] > height * .6 && await seen() > .3, 'the stick waits where the left thumb rests');
    await press(1, x + 20, y - 40); const at = await middle('#touch-stick');
    assert.ok(Math.hypot(at[0] - x - 20, at[1] - y + 40) < 2, 'and comes up under the thumb');
    await lift(1);
    // Once that has gone it is only there while a thumb is
    await game(() => { document.body.dataset.drivingHelpExpired = 'true'; }); await page.waitForTimeout(300); assert.equal(await seen(), 0, 'out of sight with no thumb down');

    // Straight sideways, and a little below it, the car still has gas and never brakes
    for (const degrees of [90, 105]) {
      await roll(14); await press(1, x, y);
      const angle = degrees * Math.PI / 180;
      await move(1, x + Math.sin(angle) * 55, y - Math.cos(angle) * 55); await page.waitForTimeout(250);
      const now = await drive();
      assert.ok(now.throttle > .1 && now.brake === 0 && now.speed > -.1, `${degrees} degrees off up: ${JSON.stringify(now)}`);
      await lift(1); await page.waitForTimeout(100);
    }
    // Pulled down it brakes
    await roll(20); await press(1, x, y); await move(1, x, y + 55); await page.waitForTimeout(250);
    assert.ok((await drive()).speed < 17, 'pulled down, it brakes'); await lift(1);

    // A thumb set down again within a moment costs almost nothing, and let go for good the car stops
    // (timed in the page, and tried again if a slow machine made the lift longer than the car waits)
    await game(() => { const grip = window.__grip = {}, { vehicle } = window.__citydriver;
      window.addEventListener('pointerup', event => { grip.up = event.timeStamp; grip.before = vehicle.speed; }, true);
      window.addEventListener('pointerdown', event => { grip.gap = event.timeStamp - grip.up; grip.after = vehicle.speed; }, true); });
    let grip;
    for (let go = 0; go < 8 && !(grip?.gap < 110); go++) {
      await roll(20); await press(1, x, y); await move(1, x, y - 50); await page.waitForTimeout(200);
      await lift(1); await page.waitForTimeout(20); await press(1, x, y); grip = await game(() => ({ ...window.__grip })); await lift(1);
    }
    if (grip.gap < 110) assert.ok(grip.after > grip.before - 2.5, `changing grip: ${JSON.stringify(grip)}`);
    else console.log(`${name}: too slow a machine to time a change of grip (${Math.round(grip.gap)} ms)`);
    await press(1, x, y); await move(1, x, y - 50); await page.waitForTimeout(200); await lift(1); await page.waitForTimeout(1100); assert.ok(Math.abs((await drive()).speed) < .3, 'let go, it stops');

    // However far the thumb goes, across to the other side too, the stick stays where it came down
    await press(1, x, y); await page.waitForTimeout(80); const base = await middle('#touch-stick'); assert.ok(await seen() > .7);
    for (const [dx, dy] of [[60, 0], [width * .5, -30], [0, -height * .4], [-40, 30]]) { await move(1, x + dx, y + dy); assert.deepEqual(await middle('#touch-stick'), base, `dragged ${Math.round(dx)}, ${Math.round(dy)}`); }
    // and from up there a thumb steers as hard as it does from the rim, while the other looks round
    const wheel = () => game(() => window.__citydriver.input.touchStick.wheel.x);
    await move(1, x + 30, y - 52); const near = await wheel(); await move(1, x + 30, y - 150); assert.ok(Math.abs(await wheel() - near) < .02, `${near} at the rim, ${await wheel()} past it`);
    // Set down again at once it is all there: the last lift's fade does not run on over it
    await lift(1); await press(1, x, y); assert.ok(await seen() > .7, 'no blink on a change of grip'); await move(1, x + 30, y - 150);
    await press(2, width * .8, height * .4); await move(2, width * .8 - 40, height * .4);
    assert.notEqual(await game(() => window.__citydriver.input.touchStick.lookPointer), null, 'the other thumb looks round'); assert.deepEqual(await middle('#touch-stick'), base); assert.ok(Math.abs(await wheel() - near) < .02);
    await lift(2); await lift(1);

    // The other thumb down before the first lifts takes the stick over
    await press(1, x, y); await move(1, x, y - 40); await press(2, x + 10, y - 60); await lift(1); await move(2, x + 10, y - 110);
    assert.ok((await drive()).y > .7, 'a change of thumbs'); await lift(2);

    // A thumb set down between Boost and Drift has both, and one on either has only that
    const [boost, drift] = [await middle('[data-drive-button=boost]'), await middle('[data-drive-button=handbrake]')], apart = Math.hypot(boost[0] - drift[0], boost[1] - drift[1]);
    const held = () => game(() => { const { touchButtons } = window.__citydriver.input; return [Boolean(touchButtons.boost), Boolean(touchButtons.handbrake)]; });
    for (const off of [-20, 0, 20]) {
      await press(5, (boost[0] + drift[0]) / 2 - (boost[1] - drift[1]) / apart * off, (boost[1] + drift[1]) / 2 + (boost[0] - drift[0]) / apart * off);
      assert.deepEqual(await held(), [true, true], `${off} px off the line between the two`); await lift(5);
    }
    await press(5, ...boost); assert.deepEqual(await held(), [true, false]); await lift(5);
    await press(5, ...drift); assert.deepEqual(await held(), [false, true]); await lift(5);

    // With a thumb on the stick, taps on the HUD still count
    await press(1, x, y); await move(1, x, y - 40);
    await tap('#city-map'); assert.equal(await page.locator('#world-map-dialog').isVisible(), true, 'the map, with a thumb on the stick');
    await lift(1); await tap('#close-world-map'); await page.waitForFunction(() => !window.__citydriver.paused);
    // (it only shows once the car has been still for a while: kept up here)
    await page.addStyleTag({ content: '#app .drive-actions #reset { display: flex !important; }' });
    await press(1, x, y); await move(1, x, y - 40);
    await game(() => { window.__reset = 0; const { rendering } = window.__citydriver, snap = rendering.snap; rendering.snap = (...args) => { window.__reset++; return snap.apply(rendering, args); }; });
    await tap('#reset');
    assert.ok(await game(() => window.__reset) > 0, 'Reset, with a thumb on the stick'); await lift(1);

    // and in the menus: Resume, and the tabs
    await press(1, x, y); await tap('#pause'); assert.equal(await game(() => window.__citydriver.paused), true);
    await tap('#pause-tab-places'); assert.equal(await page.locator('#pause-places').isVisible(), true, 'a tab, with a finger still down');
    await tap('#resume'); assert.equal(await game(() => window.__citydriver.paused), false, 'Resume, with a finger still down'); await lift(1);
    // A finger on the map as the pause menu comes up opens nothing there
    await press(6, ...await middle('#city-map')); await tap('#pause'); await lift(6); await page.waitForTimeout(150);
    assert.equal(await page.locator('#world-map-dialog').isVisible(), false, 'lifted off the map under the pause menu'); await tap('#resume');
    await tap('#pause');
    for (const page_ of ['places', 'controls', 'settings', 'drive']) { await tap(`#pause-tab-${page_}`); assert.equal(await page.locator(`#pause-${page_}`).isVisible(), true, page_); }
    await page.screenshot({ path: `${out}/${name}-pause.png` });

    // Swapped, the right side steers and the left looks round
    await tap('#pause-tab-controls'); await tap('#swap-sides'); await tap('#resume');
    await press(1, width - x, y); await move(1, width - x, y - 45); assert.ok((await drive()).y > .7, 'the right thumb drives'); await lift(1);
    await press(1, width * .2, height * .45); await move(1, width * .2 + 30, height * .45); assert.notEqual(await game(() => window.__citydriver.input.touchStick.lookPointer), null, 'and the left looks round'); await lift(1);
    assert.ok((await middle('[data-drive-button=boost]'))[0] < width / 2);
    await page.screenshot({ path: `${out}/${name}-swapped.png` });
    await tap('#pause'); await tap('#pause-tab-controls'); await tap('#swap-sides'); await tap('#resume');

    // Get out lands the helicopter, though the stick has been used
    await game(() => { const g = window.__citydriver; g.chooseCar('helicopter'); g.traffic.setEnabled(false); });
    await press(1, x, y); await move(1, x, y - 30); await press(3, ...await middle('[data-drive-button=handbrake]')); await page.waitForTimeout(1500); await lift(3); await lift(1);
    const up = await game(() => window.__citydriver.vehicle.pilot.height); assert.ok(up > 4, `up in the air: ${up}`);
    await tap('#use-car'); assert.equal(await game(() => window.__citydriver.onFoot.leaving), true, 'Get out sets it down');
    await page.waitForFunction(() => window.__citydriver.vehicle.walker, null, { timeout: 60000 });

    // A run left for another mode is asked twice
    await game(() => { const g = window.__citydriver; g.beginTaxi(); g.traffic.setEnabled(false); const fare = g.taxi.customers.find(each => each.id !== g.taxi.blockedPickup?.id); Object.assign(g.vehicle, { s: fare.s, u: fare.u, speed: 0 }); });
    await page.waitForFunction(() => window.__citydriver.taxi.running);
    await tap('#pause'); await tap('#other-run');
    assert.match(await page.locator('#other-run').textContent(), /Leave shift\?/); assert.equal(await game(() => window.__citydriver.gameMode), 'taxi');
    // Its results take a tap with another finger down, and their garage is the whole garage
    await tap('#end-run'); await page.locator('#taxi-results').waitFor({ state: 'visible' });
    await press(1, 6, height / 2); await tap('#taxi-garage-results'); await lift(1);
    assert.equal(await page.locator('[data-car=coast]').isVisible(), true, 'every car, not only the cabs');
    await page.screenshot({ path: `${out}/${name}-garage.png` });
    await tap('[data-car=coast]');
    await page.waitForFunction(() => window.__citydriver.gameMode === 'free' && !window.__citydriver.paused && window.__citydriver.vehicle.carId === 'coast');
    assert.equal(await page.locator('#taxi-results').isVisible(), false);
    await page.close();
    console.log(`${name}: a stick that stays put, grip changes, taps with a thumb down, swapped sides, landing, leaving a run and the results' garage passed`);
  }
  assert.deepEqual(errors, []);
} finally { await browser?.close(); await server.close(); }
