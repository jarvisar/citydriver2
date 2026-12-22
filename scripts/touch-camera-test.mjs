// Real browser multi-touch: the drive thumb, camera thumb and HUD own separate
// pointers. CDP dispatches physical touches, including compatibility clicks.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = process.argv[2] ?? '.scratch/touch-camera';
await mkdir(out, { recursive: true });
const server = await createServer({ server: { port: 0, host: '127.0.0.1', watch: null, hmr: false }, logLevel: 'error' });
await server.listen();
let browser;
try {
  // The headless shell, not full Chrome, which takes the computer's real cursor when the page locks the pointer
  browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: [...(process.platform === 'win32' ? ['--use-angle=d3d11', '--enable-gpu'] : []), '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.setDefaultTimeout(120000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?seed=4817&ao=0`);
  await page.waitForFunction(() => window.__citydriver && document.querySelector('#loading.loaded'));
  await page.tap('#free-drive');
  await page.waitForFunction(() => window.__citydriver.started && !window.__citydriver.paused && !window.__citydriver.changingJourney);
  await page.evaluate(() => { const g = window.__citydriver; g.traffic.setEnabled(false); g.graphics.setMode('basic'); });
  const cdp = await page.context().newCDPSession(page);
  let active = [];
  const touch = async (type, points) => {
    // Callers pass the fingers left on the screen; CDP touchEnd instead
    // names the fingers to lift (an empty list lifts every finger).
    const changed = type === 'touchEnd' && points.length ? active.filter(([id]) => !points.some(p => p[0] === id)) : points;
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: changed.map(([id, x, y]) => ({ id, x, y, radiusX: 8, radiusY: 8, force: 1 })) });
    active = points.map(point => [...point]);
  };
  const state = () => page.evaluate(() => {
    const g = window.__citydriver, t = g.input.touchStick, camera = g.rendering.camera, m = camera.matrixWorld.elements;
    // How big the car is drawn, in any view: 4 m beside it, across the screen
    const at = g.vehicle.car.position.clone(), beside = at.clone(); beside.x += m[0] * 4; beside.y += m[1] * 4; beside.z += m[2] * 4;
    return { drive: t.pointer, look: t.lookPointer, vector: t.vector, camera: camera.quaternion.toArray(), size: beside.project(camera).x - at.project(camera).x,
      paused: g.paused, boost: g.input.state.boost, speed: g.vehicle.speed, walking: Boolean(g.vehicle.walker), hint: document.querySelector('.stick-help-line').textContent };
  });
  const view = name => page.evaluate(name => {
    const g = window.__citydriver, is = () => g.rendering.chaseView ? 'chase' : g.rendering.firstPersonView ? 'first' : 'overhead';
    for (let i = 0; i < 4 && is() !== name; i++) g.action('view');
    return is();
  }, name).then(now => assert.equal(now, name));
  const changed = (a, b) => a.some((v, i) => Math.abs(v - b[i]) > .01);
  const still = () => page.evaluate(() => { const v = window.__citydriver.vehicle; v.speed = 0; v.update(0, {}); });
  // Two fingers from `from` to `to` px apart, one above the other, and how much bigger the car is drawn once they settle
  const pinch = async (x, y, from, to, held = []) => {
    const fingers = gap => [...held, [21, x, y - gap / 2], [22, x, y + gap / 2]];
    const before = (await state()).size;
    await touch('touchStart', fingers(from));
    for (let i = 1; i <= 5; i++) await touch('touchMove', fingers(from + (to - from) * i / 5));
    await page.waitForTimeout(700);
    return { grown: (await state()).size / before, fingers: fingers(to) };
  };
  for (const [name, width, height] of [['portrait', 390, 844], ['landscape', 844, 390]]) {
    await page.setViewportSize({ width, height });
    await view('chase');
    await page.waitForTimeout(350);
    const drive = [1, Math.round(width * .2), Math.round(height * .65)], look = [2, Math.round(width * .72), Math.round(height * .45)];
    assert.deepEqual(await page.evaluate(points => points.map(([, x, y]) => document.elementFromPoint(x, y)?.id), [drive, look]), ['scene', 'scene']);

    // The right thumb alone looks round, and drives nothing
    await still(); await page.waitForTimeout(200);
    let before = await state();
    await touch('touchStart', [look]); look[1] += 45; look[2] -= 20; await touch('touchMove', [look]);
    await page.waitForTimeout(200);
    let after = await state();
    assert.equal(after.drive, null); assert.notEqual(after.look, null);
    assert.ok(changed(before.camera, after.camera), 'the right thumb alone must move the camera');
    assert.ok(Math.abs(after.speed) < .1, 'and not the car');
    assert.match(after.hint, /other side to look/);
    await touch('touchEnd', []);
    assert.equal((await state()).look, null);

    // The left one alone drives, and turns nothing
    await touch('touchStart', [drive]);
    drive[2] -= 30; await touch('touchMove', [drive]);
    const steering = (await state()).vector;
    assert.ok(steering.y > .3); assert.equal((await state()).look, null);
    await page.waitForTimeout(400);
    assert.ok((await state()).speed > 1, 'the left thumb alone must drive');
    // and another on its side does nothing while the first is down
    await touch('touchStart', [drive, [7, drive[1] + 60, drive[2] + 40]]);
    after = await state(); assert.equal(after.look, null); assert.deepEqual(after.vector, steering);
    await touch('touchEnd', [drive]);

    // Both together
    await touch('touchStart', [drive, look]);
    before = await state();
    assert.ok(before.drive !== null && before.look !== null && before.drive !== before.look);
    look[1] -= 45; look[2] += 20; await touch('touchMove', [drive, look]);
    await page.waitForTimeout(200);
    after = await state();
    assert.deepEqual(after.vector, steering, 'looking must not steer');
    assert.ok(changed(before.camera, after.camera), 'the right thumb must move the camera while the left drives');
    // Camera buttons have their own touches, with no extra drive/look role
    // (where there are any: a phone leaves them out, and Boost below checks
    // a HUD button's own touch there).
    if (await page.locator('[data-camera-action="zoomOut"]').isVisible()) {
      const zoomBox = await page.locator('[data-camera-action="zoomOut"]').boundingBox();
      const zoom = [6, zoomBox.x + zoomBox.width / 2, zoomBox.y + zoomBox.height / 2];
      const zoomBefore = await page.evaluate(() => window.__citydriver.rendering.zoomLevel);
      await touch('touchStart', [drive, look, zoom]); await touch('touchEnd', [drive, look]);
      assert.ok(await page.evaluate(value => window.__citydriver.rendering.zoomLevel > value, zoomBefore));
      assert.equal((await state()).look, before.look); assert.equal((await state()).drive, before.drive);
    }
    await page.screenshot({ path: `${out}/${name}-two-thumbs.png` });

    // A third finger on Boost belongs to its button, never the camera.
    const box = await page.locator('[data-drive-button="boost"]').boundingBox();
    const boost = [3, box.x + box.width / 2, box.y + box.height / 2];
    await touch('touchStart', [drive, look, boost]);
    assert.ok((await state()).boost);
    await touch('touchEnd', [drive, look]);
    assert.equal((await state()).look, before.look);
    assert.equal((await state()).boost, false);

    // Lifting the driver cannot turn the camera thumb into an accelerator.
    await touch('touchEnd', [look]);
    after = await state();
    assert.equal(after.drive, null); assert.equal(after.look, before.look);
    assert.deepEqual(after.vector, { x: 0, y: 0 });
    const released = after.camera;
    look[1] -= 60; await touch('touchMove', [look]);
    await page.waitForTimeout(200);
    assert.ok(changed(released, (await state()).camera));
    drive[0] = 4; await touch('touchStart', [drive, look]);
    assert.deepEqual((await state()).vector, { x: 0, y: 0 }, 'replacement thumb starts at rest');
    assert.equal((await state()).look, before.look);

    // Resize cancels both roles even while the glass is still being touched.
    await page.setViewportSize({ width: height, height: width });
    await page.waitForTimeout(200);
    assert.equal((await state()).drive, null); assert.equal((await state()).look, null);
    await touch('touchEnd', []);
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(200);

    // Two fingers on the right pinch: nothing turns, and the thumb on the
    // left drives on. The one left down looks round again without a jump.
    // (from behind the car, down its street: nothing there stops the lens)
    await still(); await page.evaluate(() => window.__citydriver.action('recenter')); await page.waitForTimeout(900);
    const x = Math.round(width * .72), y = Math.round(height * .42), gap = Math.round(height * .12);
    before = await state();
    let pinched = await pinch(x, y, gap * 2, gap, [drive]);
    after = await state();
    assert.ok(pinched.grown < .85, `closing the fingers must back the camera off: ${pinched.grown}`);
    assert.ok(!changed(before.camera, after.camera), 'a pinch must not turn the view');
    assert.notEqual(after.drive, null); assert.notEqual(after.look, null);
    await touch('touchEnd', []);
    pinched = await pinch(x, y, gap, gap * 2);
    assert.ok(pinched.grown > 1.15, `opening them must bring it in: ${pinched.grown}`);
    after = await state();
    await touch('touchEnd', pinched.fingers.slice(0, 1));
    await page.waitForTimeout(100);
    assert.ok(!changed(after.camera, (await state()).camera), 'the finger left must not jump');
    pinched.fingers[0][1] -= 50; await touch('touchMove', pinched.fingers.slice(0, 1));
    await page.waitForTimeout(200);
    assert.ok(changed(after.camera, (await state()).camera), 'and it looks round again');
    await touch('touchEnd', []);

    // A thumb dragged off Boost looks round and boosts on
    await touch('touchStart', [boost]);
    await touch('touchMove', [[3, boost[1] - 25, boost[2] - 10]]);
    before = await state(); assert.equal(before.look, null, 'a thumb rolling about on it is no look'); assert.ok(before.boost);
    await touch('touchMove', [[3, boost[1] - 50, boost[2] - 60]]); await touch('touchMove', [[3, boost[1] - 90, boost[2] - 90]]);
    await page.waitForTimeout(200);
    after = await state();
    assert.ok(after.boost, 'Boost stays held'); assert.notEqual(after.look, null);
    assert.ok(changed(before.camera, after.camera), 'a drag off Boost must move the camera');
    await touch('touchEnd', []);
    after = await state(); assert.equal(after.boost, false); assert.equal(after.look, null);

    // One thumb has Boost and Drift from between them, and slides from one to
    // the other without turning the view
    const driftBox = await page.locator('[data-drive-button="handbrake"]').boundingBox(), drift = [3, driftBox.x + driftBox.width / 2, driftBox.y + driftBox.height / 2];
    const held = () => page.waitForTimeout(60).then(() => page.evaluate(() => { const { boost, handbrake } = window.__citydriver.input.state; return [boost, handbrake].map(Boolean); }));
    before = await state();
    await touch('touchStart', [[3, (boost[1] + drift[1]) / 2, (boost[2] + drift[2]) / 2]]); assert.deepEqual(await held(), [true, true], 'between them');
    await touch('touchMove', [drift]); assert.deepEqual(await held(), [false, true]);
    await touch('touchMove', [boost]); assert.deepEqual(await held(), [true, false]);
    assert.equal((await state()).look, null);
    await touch('touchEnd', []); assert.deepEqual(await held(), [false, false]);

    // First-person gets the same gesture. Pausing with a third finger must
    // release both captures and must not click the new Resume button.
    await view('first');
    await touch('touchStart', [drive]); await touch('touchStart', [drive, look]);
    const first = await state();
    look[1] += 40; await touch('touchMove', [drive, look]);
    await page.waitForTimeout(200);
    assert.ok(changed(first.camera, (await state()).camera));
    const pauseBox = await page.locator('#pause').boundingBox();
    const pause = [5, pauseBox.x + pauseBox.width / 2, pauseBox.y + pauseBox.height / 2];
    await touch('touchStart', [drive, look, pause]); await touch('touchEnd', [drive, look]);
    await page.waitForTimeout(200);
    after = await state();
    assert.equal(after.paused, true); assert.equal(after.drive, null); assert.equal(after.look, null);
    await touch('touchEnd', []);
    await page.evaluate(() => window.__citydriver.action('pause'));

    // Overhead the whole scene is the stick, the right side too, and a late
    // second finger does nothing. Two landing together pinch, and neither drives.
    await view('overhead');
    look[1] = Math.round(width * .72); look[2] = Math.round(height * .45);
    await touch('touchStart', [look]); look[2] -= 30; await touch('touchMove', [look]);
    after = await state(); assert.ok(after.vector.y > .3); assert.equal(after.look, null);
    await page.waitForTimeout(300);
    await touch('touchStart', [look, drive]); drive[2] += 30; await touch('touchMove', [look, drive]);
    assert.deepEqual((await state()).vector, after.vector); assert.equal((await state()).drive, after.drive);
    await touch('touchCancel', []);
    assert.equal((await state()).drive, null);
    await still(); await page.waitForTimeout(900);
    pinched = await pinch(x, y, gap * 2, gap);
    assert.ok(pinched.grown < .85, `closing the fingers overhead must back the camera off: ${pinched.grown}`);
    assert.equal((await state()).drive, null);
    await touch('touchEnd', pinched.fingers.slice(0, 1));
    pinched.fingers[0][1] -= 50; await touch('touchMove', pinched.fingers.slice(0, 1));
    after = await state(); assert.equal(after.drive, null, 'the finger left from a pinch must not drive'); assert.deepEqual(after.vector, { x: 0, y: 0 });
    await touch('touchEnd', []);
    pinched = await pinch(x, y, gap, gap * 2); await touch('touchEnd', []);
    assert.ok(pinched.grown > 1.15, `opening them must bring it in: ${pinched.grown}`);
    console.log(`${name}: look alone, drive alone, both, pinch, look from Boost, finger replacement, resize, first person, pause and overhead passed`);
  }
  await page.evaluate(() => {
    const g = window.__citydriver;
    g.vehicle.speed = 0; g.action('use');
  });
  await page.waitForFunction(() => Boolean(window.__citydriver.vehicle.walker));
  await view('first');
  await page.waitForTimeout(250);
  const foot = await page.evaluate(() => {
    const g = window.__citydriver, camera = g.rendering.camera;
    return { heading: Math.atan2(camera.matrixWorld.elements[8], camera.matrixWorld.elements[10]), s: g.vehicle.s, u: g.vehicle.u };
  });
  const drive = [11, 165, 230], look = [12, 590, 155];
  await touch('touchStart', [drive]); drive[1] += 30; await touch('touchMove', [drive]);
  await page.waitForTimeout(600);
  const walked = await page.evaluate(() => {
    const g = window.__citydriver, m = g.rendering.camera.matrixWorld.elements;
    return { heading: Math.atan2(m[8], m[10]), s: g.vehicle.s, u: g.vehicle.u, right: [m[0], m[2]] };
  });
  assert.ok(Math.abs(walked.heading - foot.heading) < .01, 'first-person movement thumb strafes instead of turning');
  assert.ok((walked.u - foot.u) * walked.right[0] - (walked.s - foot.s) * walked.right[1] > .1, 'sideways touch moves the walker across the view');
  await touch('touchStart', [drive, look]);
  let beforeLook = (await state()).camera;
  look[1] += 45; await touch('touchMove', [drive, look]);
  await page.waitForTimeout(200);
  assert.ok(changed(beforeLook, (await state()).camera), 'the right thumb turns first-person walking');
  await touch('touchCancel', []);
  beforeLook = (await state()).camera;
  await touch('touchStart', [look]); look[1] -= 45; await touch('touchMove', [look]);
  await page.waitForTimeout(200);
  assert.ok(changed(beforeLook, (await state()).camera), 'and does with nobody walking');
  await touch('touchCancel', []);
  console.log('on foot: first-person strafe and independent camera drag passed');
  assert.deepEqual(errors, []);
} finally { await browser?.close(); await server.close(); }
