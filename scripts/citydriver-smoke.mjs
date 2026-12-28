// Headless drive through the generated city: loads the page, starts a free
// drive, holds the throttle and reports console errors and screenshots.
// npm run test:smoke [-- outDir]
import { mkdir } from 'node:fs/promises';
import { launch, openGame, serve } from './browser.mjs';

const out = process.argv[2] ?? '.artifacts/smoke';
await mkdir(out, { recursive: true });
const server = await serve(), browser = await launch(), errors = [];
try {
  const started = Date.now(), page = await openGame(browser, server.url, { errors, query: '' });
  console.log('loaded in', Date.now() - started, 'ms');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/01-menu.png` });
  const status = await page.evaluate(() => {
    const game = window.__citydriver;
    return { started: game.started, s: game.vehicle.s, u: game.vehicle.u, heading: game.vehicle.heading, chunks: game.world.chunks.size, distant: game.world.distant?.size, pending: game.world.pending.length, distantPending: game.world.distantPending?.length, colliders: [...game.world.chunks.values()].reduce((n, c) => n + c.features.colliders.length, 0), lamps: [...game.world.chunks.values()].reduce((n, c) => n + c.features.lamps.length, 0) };
  });
  console.log('status', JSON.stringify(status));
  await page.click('#free-drive');
  await page.waitForTimeout(600);
  await page.keyboard.down('KeyW');
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(1500);
    const state = await page.evaluate(() => { const v = window.__citydriver.vehicle; return { s: Math.round(v.s), u: Math.round(v.u), speed: Math.round(v.speed * 10) / 10, height: Math.round(v.car.position.y * 100) / 100, distance: Math.round(v.distance), chunks: window.__citydriver.world.chunks.size }; });
    console.log('drive', JSON.stringify(state));
    await page.screenshot({ path: `${out}/0${2 + i}-drive.png` });
  }
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyV'); await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/06-view.png` });
  const fps = await page.evaluate(() => new Promise(resolve => { let frames = 0; const start = performance.now(); const tick = () => { frames++; if (performance.now() - start < 2000) requestAnimationFrame(tick); else resolve(Math.round(frames / 2)); }; requestAnimationFrame(tick); }));
  console.log('frames a second:', fps);
} catch (error) { errors.push(error.stack); }
finally { await browser.close(); await server.close(); }
console.log('console errors:', errors.length);
for (const error of errors.slice(0, 10)) console.log(' -', error.slice(0, 600));
if (errors.length) process.exitCode = 1;
