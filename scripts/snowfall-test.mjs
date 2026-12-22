// Rain and snow in the overhead view, over black: node scripts/snowfall-test.mjs (a dev server at TEST_URL)
// They fill the whole picture at every zoom and shape, stand still while the
// clock does, and stay where they are when the world's origin is moved.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 800 }, deviceScaleFactor: 1 });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(`${process.env.TEST_URL ?? 'http://127.0.0.1:5173'}/?seed=4817&ao=0`);
  await page.waitForFunction(() => window.__citydriver && document.querySelector('#loading').classList.contains('loaded'), null, { timeout: 120000 });
  const results = await page.evaluate(async () => {
    const THREE = await import('/node_modules/three/build/three.module.js');
    const a = window.__citydriver, { precipitation } = a.weather, { renderer } = a.rendering, scene = new THREE.Scene();
    scene.background = new THREE.Color(0);
    const target = new THREE.WebGLRenderTarget(400, 240), pixels = new Uint8Array(400 * 240 * 4), results = [];
    function capture(camera) {
      renderer.setRenderTarget(target); renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, 400, 240, pixels); renderer.setRenderTarget(null);
      return pixels.slice();
    }
    for (const kind of ['snow', 'rain']) {
      a.setSky(kind, 13); a.weather.update(20, a.vehicle, a.world.origin); a.rendering.setWeather(a.weather.state);
      const { player } = precipitation, own = precipitation[kind], mesh = own.clone(); mesh.onBeforeRender = own.onBeforeRender;
      scene.add(mesh);
      for (const aspect of [0.46, 1.5, 2, 3.5]) {
        for (const height of [75, 115, 165, 235]) {
          const camera = new THREE.OrthographicCamera(-height * aspect / 2, height * aspect / 2, height / 2, -height / 2, 1, 1200);
          camera.position.copy(player).add(new THREE.Vector3(-220, 245, 260)); camera.lookAt(player);
          const first = capture(camera), cells = Array(16).fill(0);
          for (let y = 0; y < 240; y++) for (let x = 0; x < 400; x++) if (first[(y * 400 + x) * 4 + 1] > 20) cells[Math.floor(y / 60) * 4 + Math.floor(x / 100)]++;
          const paused = capture(camera).every((value, i) => value === first[i]);
          // (a new origin is a move of the whole scene: the same drops on screen, but for the last digits of a place)
          precipitation.origin += 128; player.z += 128; camera.position.z += 128;
          const moved = capture(camera).filter((value, i) => Math.abs(value - first[i]) > 12).length;
          precipitation.origin -= 128; player.z -= 128;
          results.push({ kind, aspect, height, cells, paused, moved });
        }
      }
      scene.remove(mesh);
    }
    target.dispose();
    for (const view of ['third', 'first']) { a.rendering.setView(view); a.rendering.update(a.vehicle.car, 1, a.world.origin); a.rendering.render(); }
    a.rendering.setView('overhead'); a.rendering.update(a.vehicle.car, 10, a.world.origin); a.rendering.render();
    return results;
  });
  for (const result of results) {
    assert.ok(result.cells.every(count => count > 20), `An empty part of the picture: ${JSON.stringify(result)}`);
    assert.ok(result.paused, `Moved while paused: ${JSON.stringify(result)}`);
    assert.ok(result.moved < 400, `Moved by a new origin: ${JSON.stringify(result)}`);
  }
  await mkdir('.artifacts/snowfall', { recursive: true });
  await page.screenshot({ path: '.artifacts/snowfall/far.png' });
  assert.deepEqual(errors, []);
  console.log(`Rain and snow cover all 16 screen regions at ${results.length / 2} zoom/aspect combinations each; pause and origin rebases leave them where they are.`);
} finally {
  await browser.close();
}
