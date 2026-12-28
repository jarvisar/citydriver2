// What the browser scripts share: the browser, a dev server, and the game loaded in a page.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

// The one limit for every wait (ms): a busy machine drawing in software takes minutes to load the city
export const LIMIT = 300_000;

// Playwright's own headless shell, unless CHROME_PATH names another browser. Never full Chrome
// by default: it takes the computer's real mouse when the page locks the pointer, even headless.
// `software` draws without the graphics card, for pixels that are the same everywhere; SOFTWARE=1 does for every script.
export function launchOptions({ software = false } = {}) {
  const card = process.platform === 'win32' && !software && !process.env.SOFTWARE;
  return {
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
    args: ['--ignore-gpu-blocklist', ...(card ? ['--use-angle=d3d11', '--enable-gpu'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])],
  };
}
export const launch = options => chromium.launch(launchOptions(options));

// A dev server on a port of its own, or the one at TEST_URL. Its Vite cache is its own as well:
// two servers sharing one reload each other's pages.
export async function serve() {
  if (process.env.TEST_URL) return { url: new URL('/', process.env.TEST_URL).href, close: async () => {} };
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'citydriver-vite-'));
  const server = await createServer({ cacheDir, server: { port: 0, host: '127.0.0.1', watch: null, hmr: false }, logLevel: 'error' });
  await server.listen();
  return {
    url: `http://127.0.0.1:${server.httpServer.address().port}/`,
    close: async () => { await server.close(); await rm(cacheDir, { recursive: true, force: true }); },
  };
}

// Stands in for the browser's pointer lock, so that no test ever holds the computer's own cursor
export function standInPointerLock() {
  let element = null;
  const changed = () => document.dispatchEvent(new Event('pointerlockchange'));
  Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => element });
  // (reading the option is how the page tells that raw input is supported)
  Element.prototype.requestPointerLock = function (options) { void options?.unadjustedMovement; element = this; queueMicrotask(changed); return Promise.resolve(); };
  Document.prototype.exitPointerLock = function () { element = null; queueMicrotask(changed); };
}

// An empty page. What goes wrong in it, or is logged as an error, is added to `errors`.
export async function openPage(browser, { width = 1280, height = 800, touch = false, errors = [] } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: touch, hasTouch: touch });
  page.setDefaultTimeout(LIMIT);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(standInPointerLock);
  return page;
}

// Waits for the game to load, or says why it did not
export async function loaded(page) {
  await page.waitForFunction(() => (window.__citydriver && document.querySelector('#loading.loaded')) || document.querySelector('#error')?.hidden === false);
  if (await page.locator('#error').isVisible()) throw new Error(`The game did not start: ${await page.locator('#error').innerText()}`);
}

// The game on its title screen. `level` is the graphics level (else what the machine is given), and
// `storage` is what localStorage holds each time the page loads. Soft shading is off but for `query: ''`.
export async function openGame(browser, url, { seed = 4817, query = '&ao=0', level = null, storage = {}, ...options } = {}) {
  const page = await openPage(browser, options);
  await page.addInitScript(entries => { for (const [key, value] of entries) localStorage.setItem(key, value); },
    Object.entries({ ...(level ? { 'citydriver.graphics': { mode: level } } : {}), ...storage }).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]));
  await page.goto(`${url}?seed=${seed}${query}`);
  await loaded(page);
  return page;
}
