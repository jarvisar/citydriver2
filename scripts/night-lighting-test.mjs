import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

await mkdir('.artifacts/night-lighting', { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => localStorage.setItem('citydriver.graphics', JSON.stringify({ mode: 'basic' })));
  await page.goto(`${process.env.TEST_URL ?? 'http://127.0.0.1:5173'}/?seed=4817`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__citydriver && document.querySelector('#loading.loaded'), null, { timeout: 90000 });
  await page.evaluate(() => window.__citydriver.beginFree());
  await page.waitForFunction(() => !window.__citydriver.changingJourney);
  await page.evaluate(() => {
    const a = window.__citydriver; if (!a.paused) a.action('pause'); a.rendering.renderer.setAnimationLoop(null);
    a.world.update(a.vehicle.s, a.vehicle.u); a.vehicle.render(1, a.world.origin); a.traffic.render(1, a.world.origin);
    // (the far city, which gets no frames to build in while paused)
    while (a.world.pending.length || a.world.distantPending.length) a.world.update(a.vehicle.s, a.vehicle.u);
    a.world.far.buildAll(); a.world.update(a.vehicle.s, a.vehicle.u);
    document.querySelector('#pause-overlay').hidden = true;
    document.querySelector('#welcome').style.display = 'none';
  });
  await page.evaluate(() => window.__citydriver.setSky('clear', 22.5));
  const report = await page.evaluate(() => {
    const a = window.__citydriver, r = a.rendering.renderer, scene = a.world.scene;
    const lights = scene.getObjectByName('night-lighting'), records = [];
    for (let view = 0; view < 3; view++) {
      a.rendering.setView(view); a.rendering.update(a.vehicle.car, 1, a.world.origin);
      // (twice: whatever is in the scene for the first time is drawn unculled once, see CitydriverWorld.cull)
      a.rendering.render(); a.rendering.render();
      if (!lights.children.some(mesh => mesh.visible && mesh.geometry.instanceCount !== 0 && mesh.count !== 0)) throw new Error('Street lamps missing');
      const enabled = { calls: r.info.render.calls, triangles: r.info.render.triangles, textures: r.info.memory.textures };
      lights.visible = false;
      if (view === 2) a.vehicle.car.visible = false;
      r.render(scene, a.rendering.camera);
      a.vehicle.car.visible = true;
      const disabled = { calls: r.info.render.calls, triangles: r.info.render.triangles, textures: r.info.memory.textures };
      records.push({ view, calls: enabled.calls - disabled.calls, triangles: enabled.triangles - disabled.triangles });
    }
    return records;
  });
  // (the lamps' heads and every glow, on a dry night; what they light is painted into a map before the scene is drawn)
  assert.ok(report.every(row => row.calls <= 2 && row.calls > 0), JSON.stringify(report));
  assert.ok(report.every(row => row.triangles <= 6000), JSON.stringify(report));
  for (const view of [0, 1, 2]) {
    await page.evaluate(view => { const a = window.__citydriver; a.rendering.setView(view); a.rendering.snap(); a.rendering.update(a.vehicle.car, 2, a.world.origin); a.rendering.render(); }, view);
    await page.screenshot({ path: `.artifacts/night-lighting/view-${view}.png` });
  }
  await page.evaluate(() => window.__citydriver.setSky('clear', 12.5));
  assert.equal(await page.evaluate(() => { const a = window.__citydriver; a.rendering.render(); return a.world.scene.getObjectByName('night-lighting').visible; }), false);
  assert.deepEqual(errors, []);
  await writeFile('.artifacts/night-lighting/report.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
} finally { await browser.close(); }
