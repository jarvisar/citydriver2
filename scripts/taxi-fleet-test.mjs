import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { launch, loaded, openGame, serve } from './browser.mjs';

await mkdir('.artifacts/fleet', { recursive: true });
const server = await serve(), browser = await launch(), errors = [];
const open = options => openGame(browser, server.url, { errors, level: 'basic', ...options });
// A shift starts with its first fare: into a ring and stopped there
async function pickUp(page) {
  await page.evaluate(() => {
    const g = window.__citydriver, v = g.vehicle, fare = g.taxi.customers.find(customer => customer.id !== g.taxi.blockedPickup?.id);
    v.s = fare.s; v.u = fare.u; v.heading = fare.heading; v.speed = 0; v.update(0, {});
  });
  await page.waitForFunction(() => window.__citydriver.taxi.running);
}
async function startAndPause(page) {
  await page.click('#start'); await page.waitForFunction(() => window.__citydriver.taxi.waiting);
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#welcome')).visibility === 'hidden');
  await pickUp(page);
  await page.click('#pause');
}
try {
  const page = await open({ width: 1440, height: 960 });
  await startAndPause(page);
  // (the cabs are the garage's: in a shift it holds just them, for the next shift)
  assert.equal(await page.locator('#change-car').isVisible(), true);
  await page.click('#change-car');
  assert.equal(await page.locator('#car-dialog').getAttribute('data-shift'), 'true');
  assert.equal(await page.locator('[data-car=hatchback]').isVisible(), false, 'only cabs in a shift');
  assert.equal(await page.locator('#paint-shop').isVisible(), false);
  assert.ok(await page.locator('#garage-liveries [data-livery]').count() > 1, 'the liveries over the cabs');
  await page.click('[data-car=taxiGT]');
  assert.equal(await page.locator('#offer-buy').isDisabled(), true, 'not enough to buy it');
  assert.equal(await page.locator('#offer-test').isDisabled(), true, 'no test drives mid-shift');
  const time = await page.evaluate(() => window.__citydriver.taxi.timeLeft);
  await page.waitForTimeout(250); assert.equal(await page.evaluate(() => window.__citydriver.taxi.timeLeft), time);
  await page.screenshot({ path: '.artifacts/fleet/desktop-locked.png' });
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await page.locator('#pause-overlay').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#pause-overlay').isVisible(), true);
  assert.equal(await page.locator('#change-car').evaluate(button => button === document.activeElement), true);
  // Fund the shop fixture; actual fare banking is exercised in taxi-fleet.test.js.
  const before = await page.evaluate(() => { const { fleet } = window.__citydriver.taxi, was = fleet.balance; fleet.credit(10000); return was; });
  await page.click('#change-car'); await page.click('[data-car=taxiGT]'); await page.click('#offer-buy');
  assert.equal(await page.evaluate(() => window.__citydriver.taxi.fleet.balance), before);
  assert.equal(await page.evaluate(() => window.__citydriver.vehicle.carId), 'taxi', 'purchase never swaps a cab mid-run');
  // (back on the pause screen: a dialog's close event restores it a task later)
  await page.locator('#pause-overlay').waitFor({ state: 'visible', timeout: 5000 });
  await page.click('#change-car'); await page.click('[data-car=taxiGT]');
  assert.equal(await page.evaluate(() => window.__citydriver.taxi.fleet.balance), before, 'picking an owned cab only selects it');
  await page.click('#end-run');
  await page.waitForFunction(() => window.__citydriver.taxi.status === 'over');
  await page.click('#taxi-retry');
  assert.equal(await page.evaluate(() => window.__citydriver.vehicle.carId), 'taxiGT', 'the next shift is in the cab bought');
  await pickUp(page);
  await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft');
  await page.waitForFunction(() => window.__citydriver.taxi.boostActive && window.__citydriver.vehicle.speed > 15);
  await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW');
  await page.click('#pause');
  await page.evaluate(() => window.__citydriver.taxi.fleet.credit(40000));
  await page.click('#change-car'); await page.click('[data-car=taxiFormula]'); await page.click('#offer-buy');
  await page.click('#change-car'); await page.screenshot({ path: '.artifacts/fleet/desktop-owned.png' });
  await page.click('#close-cars'); await page.click('#end-run');
  await page.waitForFunction(() => window.__citydriver.taxi.status === 'over');
  await page.click('#taxi-retry');
  assert.equal(await page.evaluate(() => window.__citydriver.vehicle.carId), 'taxiFormula');
  assert.equal(await page.evaluate(() => window.__citydriver.vehicle.car.userData.seats), 2);
  await page.screenshot({ path: '.artifacts/fleet/formula-driving.png' });
  await pickUp(page);
  await page.evaluate(() => { window.__citydriver.taxi.timeLeft = .01; window.__citydriver.taxi.fareLeft = .01; });
  await page.waitForFunction(() => window.__citydriver.taxi.status === 'over');
  await page.click('#taxi-garage-results'); await page.click('[data-car=taxiGT]');
  assert.equal(await page.locator('#taxi-results').isVisible(), true);
  assert.equal(await page.locator('#pause-overlay').isVisible(), false);
  await page.click('#taxi-retry'); assert.equal(await page.evaluate(() => window.__citydriver.vehicle.carId), 'taxiGT');
  // A livery is worn by every cab, however it is got into, and the garage's paint by the rest
  const wears = () => page.evaluate(() => window.__citydriver.vehicle.paintColor);
  await page.evaluate(() => { const { fleet, career } = window.__citydriver.taxi; fleet.credit(100); fleet.setPaint('#8e44ad'); career.earn(10000); fleet.setLivery('signal', career); });
  await page.reload(); await loaded(page);
  await startAndPause(page);
  assert.equal(await page.evaluate(() => window.__citydriver.vehicle.carId), 'taxiGT');
  assert.equal(await wears(), '#b8232f', 'a shift from the title');
  await page.click('#change-car'); await page.click('[data-livery=cream]'); await page.click('#close-cars');
  assert.equal(await wears(), '#e7e3d5', 'a livery picked in a shift');
  await page.click('#end-run'); await page.waitForFunction(() => window.__citydriver.taxi.status === 'over'); await page.click('#taxi-retry');
  assert.equal(await wears(), '#e7e3d5', 'the next shift'); await pickUp(page); await page.click('#pause');
  assert.deepEqual(await page.evaluate(() => [...window.__citydriver.taxi.fleet.owned]), ['taxi', 'coast', 'taxiGT', 'taxiFormula']);
  await page.click('#end-run'); await page.waitForFunction(() => window.__citydriver.taxi.status === 'over');
  await page.click('#taxi-keep'); await page.click('#pause');
  assert.equal(await page.evaluate(() => window.__citydriver.gameMode), 'free');
  assert.equal(await page.locator('#end-run').isVisible(), false);
  assert.equal(await page.locator('#change-car').isVisible(), true);
  assert.equal(await wears(), '#8e44ad', 'their own car has the garage paint');
  await page.click('#change-car'); await page.click('[data-car=taxi]'); await page.waitForFunction(() => window.__citydriver.vehicle.carId === 'taxi');
  assert.equal(await wears(), '#e7e3d5', 'a cab picked in the garage');
  await page.click('#pause'); await page.click('#other-run'); await page.waitForFunction(() => window.__citydriver.vehicle.carId === 'demolition');
  assert.equal(await wears(), null, 'the demolition truck keeps its orange');
  await page.close();

  const mobile = await open({ width: 390, height: 844, touch: true });
  // Fresh save: a cab the fleet doesn't own opens its offer in the garage,
  // and its free test drive goes straight to the street without granting ownership.
  await mobile.tap('#free-drive'); await mobile.waitForFunction(() => window.__citydriver.gameMode === 'free');
  await mobile.waitForFunction(() => getComputedStyle(document.querySelector('#welcome')).visibility === 'hidden');
  for (const id of ['taxiGT', 'taxiFormula']) {
    await mobile.tap('#pause'); await mobile.tap('#change-car'); await mobile.tap(`[data-car=${id}]`);
    assert.equal(await mobile.locator('#garage-offer').isVisible(), true);
    assert.equal(await mobile.locator('#offer-buy').isDisabled(), true, 'not enough to buy it');
    assert.equal(await mobile.locator('#offer-test').textContent(), 'Test drive · Free');
    await mobile.tap('#offer-test');
    await mobile.waitForFunction(() => !window.__citydriver.paused);
    assert.equal(await mobile.evaluate(() => window.__citydriver.vehicle.carId), id);
    assert.equal(await mobile.evaluate(() => window.__citydriver.testDrive.id), id);
    assert.deepEqual(await mobile.evaluate(() => [...window.__citydriver.taxi.fleet.owned]), ['taxi', 'coast']);
    await mobile.waitForTimeout(200);
    assert.equal(await mobile.evaluate(() => window.__citydriver.taxi.status), 'idle', 'a test drive takes no fares');
  }
  await mobile.tap('#pause'); await mobile.tap('#switch-mode');
  assert.equal(await mobile.evaluate(() => window.__citydriver.vehicle.carId), 'taxi', 'free selection does not bypass ownership');
  await mobile.tap('#pause'); await mobile.tap('#change-car');
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.ok(await mobile.locator('#car-dialog').evaluate(el => el.scrollWidth <= el.clientWidth));
  await mobile.locator('#garage-liveries').scrollIntoViewIfNeeded();
  await mobile.screenshot({ path: '.artifacts/fleet/mobile.png' });
  await mobile.locator('[data-car=taxiFormula]').scrollIntoViewIfNeeded();
  await mobile.screenshot({ path: '.artifacts/fleet/mobile-formula.png' });
  await mobile.tap('#close-cars');
  await mobile.setViewportSize({ width: 844, height: 390 });
  await mobile.tap('#change-car');
  assert.ok(await mobile.locator('#car-dialog').evaluate(el => el.scrollWidth <= el.clientWidth));
  await mobile.locator('[data-car=taxiFormula]').scrollIntoViewIfNeeded();
  await mobile.screenshot({ path: '.artifacts/fleet/mobile-landscape.png' });
  await mobile.tap('#close-cars'); await mobile.tap('#resume');
  await pickUp(mobile);
  await mobile.evaluate(() => { window.__citydriver.taxi.timeLeft = .01; window.__citydriver.taxi.fareLeft = .01; });
  await mobile.waitForFunction(() => window.__citydriver.taxi.status === 'over');
  await mobile.locator('#taxi-garage-results').scrollIntoViewIfNeeded();
  await mobile.tap('#taxi-garage-results'); await mobile.tap('#close-cars');
  await mobile.locator('#taxi-keep').scrollIntoViewIfNeeded(); await mobile.tap('#taxi-keep');
  assert.equal(await mobile.evaluate(() => window.__citydriver.gameMode), 'free');
  assert.deepEqual(errors, []);
  await writeFile('.artifacts/fleet/browser-report.json', JSON.stringify({ passed: true, errors }, null, 2));
  console.log('Fleet checks passed (through the garage): purchases, persistence, next-shift selection, results, mode-specific menus, test drives, desktop and touch layouts.');
} finally { await browser.close(); await server.close(); }
