// Takes the game's pictures: the two in public/screenshots/ (link previews and the install dialog)
// and the README's in docs/images/. npm run pwa:screenshots [-- outDir]
// The poses are places in seed 4817's city, so a change to the generator means choosing them again.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { launch, openGame, serve } from './browser.mjs';

const root = path.resolve(import.meta.dirname, '..'), out = process.argv[2];
const file = async (folder, name) => { const directory = out ?? path.join(root, folder); await mkdir(directory, { recursive: true }); return path.join(directory, name); };
const server = await serve(), browser = await launch(), errors = [];
// (no first-visit hints over the view)
const storage = { 'citydriver.graphics': { mode: 'high', ambientOcclusion: true }, 'citydriver-mouse-look': 'known', 'citydriver-control-help-dismissed': 'true', 'citydriver-stick-help': 'known' };
const open = options => openGame(browser, server.url, { query: '', errors, storage, ...options });
try {
  // A fare just aboard, and the route guide turning off at the next corner (the arrow key on desktop, the touch stick on a phone)
  for (const [name, width, height, touch] of [['desktop', 1280, 800, false], ['mobile', 540, 960, true]]) {
    const page = await open({ width, height, touch });
    await page.click('#start');
    await page.waitForFunction(() => window.__citydriver.taxi.waiting);
    await page.evaluate(() => {
      const g = window.__citydriver, v = g.vehicle, fare = g.taxi.customers.find(customer => customer.id === 'edge:916:0') ?? g.taxi.customers[0];
      g.setSky('clear', 17.8);
      Object.assign(v, { s: fare.s, u: fare.u, heading: fare.heading, speed: 0 }); v.update(0, {}); g.rendering.snap();
    });
    await page.waitForFunction(() => window.__citydriver.taxi.status === 'driving');
    // (until the time won has floated off)
    await page.waitForTimeout(1900);
    // (by its speed: how long a picture takes to come differs from one machine to the next)
    const moving = () => page.waitForFunction(() => window.__citydriver.vehicle.speed > 9);
    const shot = async () => page.screenshot({ path: await file('public/screenshots', `${name}.jpg`), type: 'jpeg', quality: 85 });
    if (touch) {
      const cdp = await page.context().newCDPSession(page), x = Math.round(width * .28), y = height - 170;
      const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
      await send('touchStart', [{ x, y }]);
      for (let i = 1; i <= 6; i++) { await send('touchMove', [{ x, y: y - i * 8 }]); await page.waitForTimeout(16); }
      await moving();
      await shot();
      await send('touchEnd', []);
    } else {
      await page.keyboard.down('ArrowUp');
      await moving();
      await page.keyboard.up('ArrowUp');
      await shot();
    }
    await page.close();
  }
  // The README's, without the HUD. `height` is a helicopter's, over the street, and `up` how far it looks up.
  const page = await open({ width: 1024, height: 640 });
  await page.click('#free-drive');
  await page.addStyleTag({ content: '#app > :not(#scene) { opacity: 0 !important; }' });
  for (const { name, ...view } of [
    { name: 'downtown', hour: 17.6, height: 80, up: .16, s: 170, u: 333, heading: -2.36 },
    { name: 'street', hour: 17.8, s: -375, u: -1344, heading: .931 },
    { name: 'night', weather: 'rain', hour: 21.5, s: -46, u: 178, heading: -.587 },
    { name: 'park', hour: 14, height: 40, up: .08, s: 445, u: 995, heading: -1.878 },
  ]) {
    await page.evaluate(({ s, u, heading, hour, weather = 'clear', height = 0, up = 0 }) => {
      const g = window.__citydriver, v = g.vehicle, { world, rendering } = g;
      g.chooseCar(height ? 'helicopter' : 'coast'); g.setSky(weather, hour);
      if (!height) ({ s, u, heading } = g.nearestLanePose(s, u, heading, 40));
      Object.assign(v, { s, u, heading, speed: 0 }); if (height) { v.pilot.y = height; v.pilot.landed = false; }
      v.update(0, {});
      world.update(v.s, v.u); while (world.pending.length || world.distantPending.length) world.update(v.s, v.u);
      world.far.buildAll(); g.traffic.reset(v.route, v.s, 'city', v.u);
      rendering.setView('third'); rendering.snap(); rendering.look(0, -up);
    }, view);
    // (for the traffic to come up, and the camera to settle)
    await page.waitForTimeout(4000);
    await page.screenshot({ path: await file('docs/images', `${name}.png`) });
  }
  if (errors.length) throw new Error(errors.join('\n'));
} finally { await browser.close(); await server.close(); }
