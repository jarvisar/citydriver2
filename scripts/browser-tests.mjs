// Runs the browser checks in turn, on one dev server: npm run test:browser [-- hud vr-qa]
import { spawn } from 'node:child_process';
import path from 'node:path';
import { serve } from './browser.mjs';

const CHECKS = ['citydriver-smoke', 'startup-test', 'ui-model-test', 'taxi-fleet-test', 'hud-test', 'menu-idle-test',
  'camera-controls-test', 'camera-centering-test', 'touch-camera-test', 'touch-controls-test',
  'rendering-compat-test', 'fog-test', 'snowfall-test', 'night-lighting-test', 'vr-review', 'vr-qa', 'pwa-banner-test', 'pwa-test'];
const asked = process.argv.slice(2), checks = CHECKS.filter(name => !asked.length || asked.some(part => name.includes(part)));
if (!checks.length) throw new Error(`Nothing matches ${asked.join(' ')}. The checks are ${CHECKS.join(', ')}.`);
const server = await serve(), failed = [];
for (const name of checks) {
  console.log(`\n${name}`);
  const started = Date.now(), script = path.join(import.meta.dirname, `${name}.mjs`);
  const code = await new Promise(done => spawn(process.execPath, [script], { stdio: 'inherit', env: { ...process.env, TEST_URL: server.url } }).on('exit', done));
  if (code !== 0) failed.push(name);
  console.log(`${name}: ${code === 0 ? 'passed' : 'FAILED'} in ${Math.round((Date.now() - started) / 1000)} s`);
}
await server.close();
console.log(failed.length ? `\nFailed: ${failed.join(', ')}` : `\nAll ${checks.length} browser checks passed`);
process.exitCode = failed.length ? 1 : 0;
