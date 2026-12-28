import test from 'node:test';
import assert from 'node:assert/strict';
import { DEDICATED_HIGH_SHADOWS, DEDICATED_PIXELS, Graphics, LADDERS, PIXEL_BUDGETS, drawingPixelRatio, strongGpu, lateLimit, HEADSET_LADDERS, HEADSET_RATE, HEADSET_SHADOWS, HEADSET_VIEW, MOBILE_CHUNKS, MOBILE_VIEW, QUALITY_LEVELS, VIEW_DISTANCES, dedicatedGpu, detectLevel, gpuName, headsetBrowser, levelIndex, renderScale } from '../src/graphics.js';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, String(value)), map };
}
const stored = storage => JSON.parse(storage.map.get('citydriver.graphics'));

// A stand-in device with a running clock, like requestAnimationFrame has.
// `rates` is either a fixed refresh rate or the frame rate this device reaches
// at each quality level, so dropping a level actually buys frames — the signal
// the controller is reading. A fixed rate models a display or browser cap, and
// `withAO` the rates while AO is on, where it costs something.
class Device {
  constructor(graphics, rates = 60, withAO = null) { this.graphics = graphics; this.rates = rates; this.withAO = withAO; this.time = 0; this.changes = 0; this.levels = []; this.steps = []; }
  get hz() {
    const rates = this.graphics.ambientOcclusion ? this.withAO ?? this.rates : this.rates;
    return typeof rates === 'number' ? rates : rates[levelIndex(this.graphics.levelId)];
  }
  run(seconds, { hz, active = true } = {}) {
    for (let remaining = seconds * 1000; remaining > 0;) {
      const step = 1000 / (hz ?? this.hz);
      this.time += step; remaining -= step;
      if (this.graphics.sample(this.time, active)) {
        this.changes++; this.levels.push(this.graphics.levelId);
        this.steps.push(`${this.graphics.levelId}${this.graphics.settings.ambientOcclusion ? '+ao' : '-ao'}`);
      }
    }
    return this;
  }
}
const graphicsAt = (level, options = {}) => new Graphics({ storage: memoryStorage(), detect: () => level, ...options });
// The card Chrome names on this machine: one of its own, so AO is on by default.
const RTX = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 (0x00002704) Direct3D11 vs_5_0 ps_5_0, D3D11)';
const capableAt = (level, options = {}) => { const graphics = graphicsAt(level, options); graphics.setGpu(RTX); return graphics; };

test('quality levels get cheaper in every dimension, from high down to basic', () => {
  const AO_COST = { low: 0, high: 1 };
  assert.deepEqual(QUALITY_LEVELS.map(level => level.id), ['high', 'balanced', 'smooth', 'basic']);
  for (let i = 1; i < QUALITY_LEVELS.length; i++) {
    const previous = QUALITY_LEVELS[i - 1], level = QUALITY_LEVELS[i];
    assert.ok(level.density < previous.density, `${level.id} density`);
    assert.ok(level.shadowMap <= previous.shadowMap, `${level.id} shadow map`);
    assert.ok(level.shadowDistance < previous.shadowDistance, `${level.id} shadow reach`);
    assert.ok(Number(level.shadowDetail) <= Number(previous.shadowDetail), `${level.id} shadow casters`);
    assert.ok(level.chunks <= previous.chunks, `${level.id} chunks`);
    assert.ok(level.skyline <= previous.skyline && level.skyline >= 1, `${level.id} skyline ring`);
    assert.ok(level.view < previous.view, `${level.id} view distance`);
    assert.ok(Number(level.antialias) <= Number(previous.antialias), `${level.id} antialiasing`);
    assert.ok(AO_COST[level.aoQuality] <= AO_COST[previous.aoQuality], `${level.id} AO budget`);
    assert.ok(level.effects <= previous.effects, `${level.id} effects`);
  }
  // The top level must draw everything, at the density the display asks for.
  assert.deepEqual({ ...QUALITY_LEVELS[0], id: undefined, label: undefined },
    { id: undefined, label: undefined, density: 1, shadowMap: 2048, shadowDistance: 100, shadowDetail: true, chunks: 2, skyline: 2, view: 6000, antialias: true, aoQuality: 'high', effects: 1 });
  // (the whole city: the island is 3.6 km from corner to corner)
  assert.ok(QUALITY_LEVELS[0].view === VIEW_DISTANCES.at(-1) && QUALITY_LEVELS[0].view > 3600);
});

test('a phone furnishes one cell of blocks below High, and a computer what its level says', () => {
  for (const level of QUALITY_LEVELS) {
    const desktop = graphicsAt(levelIndex(level.id), { mobile: false }), phone = graphicsAt(levelIndex(level.id), { mobile: true });
    phone.setMode(level.id);
    assert.deepEqual(desktop.settings.chunks, level.chunks);
    assert.deepEqual(phone.settings.chunks, level.id === 'high' ? level.chunks : MOBILE_CHUNKS);
    assert.ok(phone.settings.chunks <= desktop.settings.chunks);
    assert.equal(phone.settings.skyline, level.skyline);
  }
  // (a standalone headset's ladder stops at Balanced: one cell of furnished blocks for both eyes)
  const headset = graphicsAt(1, { mobile: true });
  headset.setHeadset(true, { frameRate: 72 });
  assert.deepEqual(headset.settings.chunks, MOBILE_CHUNKS);
  // (and one whose browser does not say what it is, once it is in VR: as its view and shadows go)
  const unnamed = graphicsAt(1, { mobile: false });
  assert.deepEqual(unnamed.settings.chunks, QUALITY_LEVELS[1].chunks);
  unnamed.setHeadset(true, { frameRate: 72 });
  assert.deepEqual(unnamed.settings.chunks, MOBILE_CHUNKS);
  assert.equal(unnamed.viewDistance, HEADSET_VIEW);
  unnamed.setHeadset(false);
  assert.deepEqual(unnamed.settings.chunks, QUALITY_LEVELS[1].chunks);
  // A headset on a PC's card keeps its level's blocks, and steps down through Smooth
  const card = capableAt(1, { mobile: false });
  card.setHeadset(true, { frameRate: 90 });
  assert.deepEqual(card.settings.chunks, QUALITY_LEVELS[levelIndex(card.levelId)].chunks);
  assert.deepEqual(HEADSET_LADDERS.dedicated.map(([id]) => id), ['high', 'balanced', 'balanced', 'smooth', 'basic', 'basic']);
  assert.ok(!HEADSET_LADDERS.standalone.some(([id]) => id === 'smooth' || id === 'high'));
});

test('the view distance follows the level and the device until the player chooses one', () => {
  for (const level of QUALITY_LEVELS) {
    const desktop = graphicsAt(levelIndex(level.id), { mobile: false }), phone = graphicsAt(levelIndex(level.id), { mobile: true });
    assert.equal(desktop.viewDistance, level.view);
    assert.equal(desktop.settings.viewDistance, level.view); assert.equal(desktop.settings.viewChoice, null);
    assert.equal(phone.viewDistance, Math.min(level.view, MOBILE_VIEW), 'a phone draws no further than its limit');
  }
  // A standalone headset draws less far, and one on a graphics card of its own as far as the page
  const standalone = graphicsAt(0, { mobile: true });
  standalone.setHeadset(true, { frameRate: 72 });
  assert.ok(standalone.viewDistance <= HEADSET_VIEW);
  standalone.setHeadset(false);
  assert.equal(standalone.viewDistance, MOBILE_VIEW);
  const tethered = capableAt(0, { mobile: false });
  tethered.setHeadset(true, { frameRate: 90 });
  assert.equal(tethered.viewDistance, QUALITY_LEVELS[levelIndex(tethered.levelId)].view);
  // A choice stands on every device and level, in a headset too, and is saved
  for (const choice of VIEW_DISTANCES.slice(1)) for (const mobile of [false, true]) {
    const storage = memoryStorage(), graphics = new Graphics({ storage, detect: () => 3, mobile });
    const heard = [];
    graphics.onChange((settings, reason) => heard.push([reason, settings.viewDistance]));
    assert.equal(graphics.chooseViewDistance(choice), true);
    assert.deepEqual(heard, [['view', choice]]);
    assert.equal(stored(storage).viewDistance, choice);
    graphics.setMode('high'); assert.equal(graphics.viewDistance, choice);
    graphics.setHeadset(true, { frameRate: 72 }); assert.equal(graphics.viewDistance, choice);
    const again = new Graphics({ storage, detect: () => 0, mobile });
    assert.equal(again.viewDistance, choice); assert.equal(again.settings.viewChoice, choice);
    // and Auto gives the choice up
    assert.equal(again.chooseViewDistance(null), true);
    assert.equal(stored(storage).viewDistance, null);
    assert.equal(new Graphics({ storage, detect: () => 3, mobile: false }).viewDistance, QUALITY_LEVELS[levelIndex(again.levelId)].view);
  }
  const graphics = graphicsAt(0, { mobile: false });
  for (const bad of [0, 750, -1, NaN, '2000', undefined]) assert.equal(graphics.chooseViewDistance(bad), false);
  assert.equal(graphics.viewDistance, QUALITY_LEVELS[0].view);
  // A save from when the setting was the fog's distance, or a malformed one, holds no choice
  for (const old of [{ fogDistance: 1 }, { fogDistance: .25, viewDistance: 300 }, { viewDistance: 'far' }, { viewDistance: null }]) {
    const restored = new Graphics({ storage: memoryStorage({ 'citydriver.graphics': JSON.stringify({ mode: 'balanced', ...old }) }), detect: () => 0, mobile: false });
    assert.equal(restored.settings.viewChoice, null);
    assert.equal(restored.viewDistance, QUALITY_LEVELS[levelIndex('balanced')].view);
  }
});

test('every level removes pixels, on a 1x panel as much as on a dense one', () => {
  // A ceiling on the pixel ratio alone does nothing here: clamping to 3, 2 and
  // 1.5 all leave a 1x laptop panel rendering at 1x, so three of the four
  // levels would be the same picture at the same price.
  for (const devicePixelRatio of [1, 1.25, 1.5, 2, 3]) {
    const scales = QUALITY_LEVELS.map(level => renderScale(level.density, devicePixelRatio));
    for (let i = 1; i < scales.length; i++) {
      assert.ok(scales[i] < scales[i - 1], `${devicePixelRatio}x: ${QUALITY_LEVELS[i].id} must draw fewer pixels than ${QUALITY_LEVELS[i - 1].id}`);
    }
    assert.equal(scales[0], devicePixelRatio, `${devicePixelRatio}x: full quality reaches native resolution`);
  }
  assert.equal(renderScale(1, 1), 1, 'full quality on a 1x panel is still 1x');
  assert.equal(renderScale(1, 3), 3, 'a 3x phone panel can render at native resolution');
  assert.equal(renderScale(2, 3), 3, 'density never exceeds native resolution');
  assert.equal(renderScale(.1, 2), 1, 'the minimum density is 50%');
});

test('detection tiers pointer devices on what they are, and touch devices cautiously', () => {
  // A tower with a discrete card and room to work starts at the top.
  assert.equal(detectLevel({ mobile: false, gpu: 'NVIDIA GeForce RTX 4070', cores: 16, memory: 8, pixels: 2e6 }), 0);
  assert.equal(detectLevel({ mobile: false, gpu: 'AMD Radeon RX 7800 XT', cores: 12, memory: 8, pixels: 2e6 }), 0);
  // A laptop's integrated chip does not, and neither does a thin machine.
  assert.equal(detectLevel({ mobile: false, gpu: 'Intel(R) UHD Graphics 620', cores: 8, memory: 8, pixels: 2e6 }), levelIndex('balanced'));
  // A 4K panel is four 1080p frames: nothing to a strong card, and a step down for the rest.
  assert.equal(detectLevel({ mobile: false, gpu: 'NVIDIA GeForce RTX 4080 SUPER', cores: 16, memory: 8, pixels: 8.3e6 }), 0);
  assert.equal(detectLevel({ mobile: false, gpu: 'NVIDIA GeForce GTX 1060 6GB', cores: 16, memory: 8, pixels: 8.3e6 }), levelIndex('balanced'));
  for (const name of ['NVIDIA GeForce RTX 3060', 'AMD Radeon RX 7800 XT', 'AMD Radeon RX 9070', 'Apple M4 Max']) assert.equal(strongGpu(name), true, name);
  for (const name of ['NVIDIA GeForce GTX 1660 SUPER', 'AMD Radeon RX 580', 'AMD Radeon RX 6400', 'Apple M4 Pro', 'Apple GPU', '']) assert.equal(strongGpu(name), false, name);
  assert.equal(detectLevel({ mobile: false, gpu: 'Intel(R) HD Graphics 4000', cores: 2, memory: 4, pixels: 1e6 }), levelIndex('basic'));
  // Drawing on the processor needs the cheapest picture there is.
  assert.equal(detectLevel({ mobile: false, gpu: 'ANGLE (Google, SwiftShader Device)', cores: 16, memory: 8, pixels: 1e6 }), levelIndex('basic'));
  assert.equal(detectLevel({ mobile: false, gpu: 'llvmpipe (LLVM 15.0.7, 256 bits)', cores: 16, memory: 8, pixels: 1e6 }), levelIndex('basic'));
  // Mesa drives plenty of discrete cards, and Apple's shared memory is not slow.
  assert.equal(detectLevel({ mobile: false, gpu: 'AMD Radeon RX 6700 XT (radeonsi, navi22, LLVM 15.0.7, DRM 3.49), Mesa 23.0.4', cores: 16, memory: 8, pixels: 2e6 }), 0);
  assert.equal(detectLevel({ mobile: false, gpu: 'Apple M3 Pro', cores: 12, memory: 0, pixels: 2e6 }), 0);
  // Nothing to go on is not a reason to assume the worst.
  assert.equal(detectLevel({ mobile: false, gpu: '', cores: 0, memory: 0, pixels: 0 }), 0);
  assert.equal(detectLevel({ mobile: false, gpu: '', cores: 2, memory: 1, pixels: 0 }), levelIndex('smooth'));
  assert.equal(detectLevel({ mobile: true, cores: 8, memory: 8 }), levelIndex('balanced'));
  assert.equal(detectLevel({ mobile: true, cores: 6, memory: 0 }), levelIndex('balanced'), 'Safari reports no deviceMemory');
  assert.equal(detectLevel({ mobile: true, cores: 4, memory: 4 }), levelIndex('smooth'));
  assert.equal(detectLevel({ mobile: true, cores: 4, memory: 1 }), levelIndex('basic'));
  assert.equal(detectLevel({ mobile: true, cores: 2, memory: 0 }), levelIndex('basic'));
  assert.equal(detectLevel({ mobile: true, cores: 0, memory: 0 }), levelIndex('basic'));
  // A tablet that calls itself a desktop is still a touch device.
  assert.equal(detectLevel({ navigator: { userAgentData: { mobile: false } }, coarsePointer: true, cores: 4, memory: 4 }), levelIndex('smooth'));
  // A touchscreen laptop keeps its fine primary pointer, and is tiered as the
  // laptop it is rather than as a phone.
  assert.equal(detectLevel({ navigator: { userAgentData: { mobile: false } }, coarsePointer: false, gpu: 'Intel(R) Iris(R) Xe Graphics', cores: 4, memory: 4, pixels: 2e6 }), levelIndex('basic'));
});

test('a device that holds the refresh rate keeps its level, and a single hitch changes nothing', () => {
  const graphics = graphicsAt(levelIndex('high'));
  const display = new Device(graphics, 60).run(40);
  assert.equal(display.changes, 0);
  assert.equal(graphics.levelId, 'high');
  display.run(.3, { hz: 12 }).run(40);
  assert.equal(display.changes, 0, 'one slow moment is not a slow device');
  assert.equal(graphics.levelId, 'high');
});

test('a slow device steps down one level at a time and never climbs back', () => {
  const graphics = graphicsAt(levelIndex('high'));
  // An older phone: each step down really does buy frames, and only the
  // cheapest level reaches the display's rate. AO remains off throughout.
  const phone = new Device(graphics, [22, 31, 43, 61]).run(60);
  assert.deepEqual(phone.steps, ['balanced-ao', 'smooth-ao', 'basic-ao']);
  assert.equal(graphics.levelId, 'basic');
  // Recovering later must not undo a decision the player has settled into.
  phone.rates = 60;
  phone.run(200);
  assert.equal(graphics.levelId, 'basic');
});

test('Auto starts at what the machine is rated for and never climbs while driving', () => {
  // Frames held at the display's rate say nothing about room to spare
  for (const mobile of [false, true]) for (const id of ['balanced', 'smooth', 'basic']) {
    const graphics = graphicsAt(levelIndex(id), { mobile });
    assert.equal(new Device(graphics, 60).run(300).changes, 0);
    assert.equal(graphics.levelId, id);
    assert.equal(graphics.rest(1e9), false, 'nor behind a menu, above what it is rated for');
  }
  // A phone is never given High. It can be chosen.
  const phone = graphicsAt(levelIndex('high'), { mobile: true });
  assert.equal(phone.levelId, 'balanced');
  phone.setMode('high');
  assert.equal(phone.levelId, 'high');
});

test('a phone gives up resolution first, then the level', () => {
  const graphics = graphicsAt(levelIndex('balanced'), { mobile: true }), seen = [];
  graphics.onChange((settings, reason) => seen.push(`${settings.id} ${settings.scale} ${reason}`));
  // Too many pixels: four fifths of them on each side is enough
  const time = () => graphics.settings.scale < 1 ? 60 : 48;
  const phone = new Device(graphics); Object.defineProperty(phone, 'hz', { get: time });
  phone.run(600);
  assert.deepEqual(seen, ['balanced 0.8 resolution']);
  // One short of draw calls instead goes on to the level
  const slow = graphicsAt(levelIndex('balanced'), { mobile: true });
  assert.deepEqual(new Device(slow, [30, 40, 60, 60]).run(120).levels, ['balanced', 'smooth']);
});

test('resolution given up for a fast display is not tried again at every pause', () => {
  const graphics = graphicsAt(levelIndex('balanced'), { mobile: true });
  let time = 0, late = 0;
  const drive = () => { let slow = 0; for (const end = time + 25000; time < end;) {
    graphics.pace(90);
    const fps = Math.min(90 / graphics.every, graphics.settings.scale < 1 ? 89 : 52);
    late = (late + 1) % 5; time += 1000 / fps; graphics.sample(time, true, fps < 60 && late < 2, 4);
    if (graphics.settings.scale === 1) slow++;
  } graphics.sample(time, false); return slow; };
  assert.ok(drive() > 100); assert.equal(graphics.settings.scale, .8); assert.equal(graphics.misses, 1);
  for (let i = 0; i < 3; i++) { assert.equal(graphics.rest(time), false); time += 3000; assert.equal(drive(), 0); }
  assert.equal(graphics.rest(time + 121e3), true, 'but it is in time');
});

test('a rung given up is tried again behind a menu, less often each time it fails', () => {
  const storage = memoryStorage(), graphics = graphicsAt(levelIndex('high'), { storage, mobile: false });
  const device = new Device(graphics, [40, 61, 61, 61]).run(30);
  assert.equal(graphics.levelId, 'balanced');
  assert.equal(graphics.rest(device.time), false, 'not straight away');
  device.run(300);
  assert.equal(graphics.levelId, 'balanced', 'nor while driving, however long');
  assert.equal(graphics.rest(device.time), true);
  assert.equal(graphics.levelId, 'high');
  // Still too much: back down, and the next try is twice as far off
  device.run(20);
  assert.equal(graphics.levelId, 'balanced');
  const failed = device.time;
  assert.equal(graphics.rest(failed + 200e3), false);
  assert.equal(graphics.rest(failed + 245e3), true);
  // This time what slowed it has gone. It holds, and is forgiven.
  device.time = failed + 245e3; device.rates = 61; device.run(400);
  assert.equal(graphics.levelId, 'high');
  assert.ok(graphics.misses < 2 && stored(storage).misses === graphics.misses);
});

test('one slow spell does not hold a machine down on the next visit, and a rung that keeps failing does', () => {
  const storage = memoryStorage(), visit = () => graphicsAt(levelIndex('high'), { storage, mobile: false });
  new Device(visit(), [40, 61, 61, 61]).run(60);
  assert.equal(stored(storage).misses, 1);
  const second = visit();
  assert.equal(second.levelId, 'high', 'another program was busy, perhaps');
  new Device(second, [40, 61, 61, 61]).run(60);
  const third = visit();
  assert.equal(third.levelId, 'balanced', 'twice running: start where it ended');
  assert.equal(new Device(third, [40, 61, 61, 61]).run(120).changes, 0, 'with no slow start to sit through');
  // and Auto chosen again starts afresh
  third.setMode('auto');
  assert.equal(third.levelId, 'high'); assert.equal(stored(storage).misses, 0);
});

test('a capped display gets its quality back instead of being stripped for nothing', () => {
  // 30 Hz throughout: nothing the controller gives up can improve a rate the
  // display sets. It probes two cheaper levels and restores the original.
  const graphics = graphicsAt(levelIndex('balanced'));
  const display = new Device(graphics, 30).run(90);
  assert.equal(graphics.levelId, 'balanced');
  assert.equal(graphics.settings.ambientOcclusion, false, 'quality recovery leaves AO off');
  assert.deepEqual(display.steps, ['smooth-ao', 'basic-ao', 'balanced-ao']);
  assert.ok(graphics.target <= 31 && graphics.target >= 29, `target follows the display: ${graphics.target}`);
  display.run(300);
  assert.equal(display.changes, 3, 'and it stops probing once it knows the rate');
});

test('a genuine improvement from stepping down is kept', () => {
  const graphics = graphicsAt(levelIndex('high'));
  // One level step buys enough frames to settle.
  const device = new Device(graphics, [30, 58, 60, 60]).run(200);
  assert.equal(graphics.levelId, 'balanced');
  assert.deepEqual(device.steps, ['balanced-ao']);
});

test('paused, hidden and route-change frames are excluded and restart the grace period', () => {
  const graphics = graphicsAt(levelIndex('high'));
  const display = new Device(graphics, 20).run(30, { active: false });
  assert.equal(display.changes, 0);
  assert.equal(graphics.levelId, 'high');
  display.run(3, { hz: 20 });
  assert.equal(display.changes, 0, 'measuring restarts from the grace period');
});

test('a chosen level is pinned, adapts to nothing, and is remembered', () => {
  const storage = memoryStorage();
  const graphics = new Graphics({ storage, detect: () => levelIndex('smooth') });
  assert.equal(graphics.auto, true);
  graphics.setMode('high');
  assert.equal(graphics.auto, false);
  assert.equal(graphics.levelId, 'high');
  new Device(graphics, 8).run(120);
  assert.equal(graphics.levelId, 'high', 'a pinned level stays pinned');
  assert.deepEqual(stored(storage), { mode: 'high', rung: 0, misses: 0, density: null, ambientOcclusion: null, effects: null, frameCap: null, headsetRate: null, viewDistance: null });

  const next = new Graphics({ storage, detect: () => levelIndex('basic') });
  assert.equal(next.mode, 'high');
  assert.equal(next.levelId, 'high');
  next.setMode('auto');
  assert.equal(next.auto, true);
  assert.equal(next.levelId, 'basic', 'and Auto is what the machine is rated for');
});

test('the card is named the way each browser allows', () => {
  const RENDERER = 0x1F01, UNMASKED = 0x9246;
  const context = (renderer, unmasked) => ({ RENDERER, asked: [],
    getParameter(name) { return name === RENDERER ? renderer : name === UNMASKED ? unmasked : null; },
    getExtension(name) { this.asked.push(name); return unmasked === undefined ? null : { UNMASKED_RENDERER_WEBGL: UNMASKED }; } });
  // Chrome, Edge and the desktop app only name it through the extension.
  assert.equal(gpuName(context('WebKit WebGL', RTX)), RTX);
  assert.equal(gpuName(context('WebKit WebGL', 'Apple GPU')), 'Apple GPU', 'Safari');
  assert.equal(gpuName(context('WebKit WebGL')), 'WebKit WebGL', 'extension refused');
  // Firefox names it directly, and warns about the extension, so it is not asked.
  const firefox = context('NVIDIA GeForce GTX 980, or similar', 'unused');
  assert.equal(gpuName(firefox), 'NVIDIA GeForce GTX 980, or similar');
  assert.deepEqual(firefox.asked, []);
  assert.equal(gpuName(context(null)), '');
});

test('only a graphics card of its own counts as dedicated', () => {
  for (const name of [RTX, 'NVIDIA GeForce RTX 3060 Laptop GPU/PCIe/SSE2', 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1060 6GB (0x00001C03) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'NVIDIA GeForce GTX 980, or similar', 'NVIDIA TITAN Xp', 'ANGLE (AMD, AMD Radeon RX 7800 XT (0x0000747E) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'AMD Radeon RX 6700 XT (radeonsi, navi22, LLVM 15.0.7, DRM 3.49), Mesa 23.0.4', 'AMD Radeon Pro 5500M OpenGL Engine',
    'ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics (0x000056A0) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)']) {
    assert.equal(dedicatedGpu(name), true, name);
  }
  for (const name of ['ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001681) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (AMD, AMD Radeon RX Vega 11 Graphics (0x000015D8) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Custom GPU 0405 (radeonsi, vangogh, LLVM 15.0.7, DRM 3.49)',
    'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', 'Apple GPU', 'Adreno (TM) 740', 'Mali-G78 MC24', 'NVIDIA GeForce GT 1030',
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'WebKit WebGL', '']) {
    assert.equal(dedicatedGpu(name), false, name);
  }
});

test('AO is on by default only on a dedicated card in a machine that starts at High', () => {
  assert.equal(graphicsAt(0).ambientOcclusion, false, 'off until the card drawing the game is known');
  assert.equal(capableAt(0).ambientOcclusion, true);
  assert.equal(capableAt(levelIndex('balanced')).settings.ambientOcclusion, false, 'a card in a machine with little else');
  assert.equal(capableAt(levelIndex('smooth')).ambientOcclusion, false);
  assert.equal(capableAt(levelIndex('basic')).ambientOcclusion, false);
  for (const name of ['Apple GPU', 'Adreno (TM) 740', 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'WebKit WebGL', '']) {
    const graphics = graphicsAt(0);
    graphics.setGpu(name);
    assert.equal(graphics.ambientOcclusion, false, name);
  }
  // No preset switches it, and the default is never saved as a choice.
  const storage = memoryStorage();
  const graphics = capableAt(0, { storage });
  for (const mode of ['basic', 'smooth', 'balanced', 'high', 'auto']) {
    graphics.setMode(mode);
    assert.equal(graphics.settings.ambientOcclusion, true, mode);
    assert.equal(stored(storage).ambientOcclusion, null);
  }
  assert.equal(graphicsAt(0, { storage }).ambientOcclusion, false, 'the next visit decides again, on its own card');
});

test('an explicit AO choice survives presets and reloads, whatever the card', () => {
  for (const at of [graphicsAt, capableAt]) {
    const storage = memoryStorage();
    const graphics = at(0, { storage });
    for (const enabled of [false, true, false]) {
      // (twice, where the default already matches)
      while (graphics.aoChoice !== enabled) graphics.toggleAmbientOcclusion();
      for (const mode of ['high', 'balanced', 'smooth', 'basic', 'auto']) {
        graphics.setMode(mode);
        assert.equal(graphics.settings.ambientOcclusion, enabled, mode);
        assert.equal(stored(storage).ambientOcclusion, enabled);
        assert.equal(graphicsAt(0, { storage }).ambientOcclusion, enabled, 'saved independent choice');
        assert.equal(capableAt(0, { storage }).ambientOcclusion, enabled, 'over the default');
      }
    }
  }
});

test('custom density is remembered, survives Auto adjustments, and resets with presets', () => {
  const storage = memoryStorage();
  const graphics = graphicsAt(0, { storage });
  graphics.setDensity(.83);
  assert.equal(graphics.settings.density, .83);
  assert.equal(graphics.mode, 'auto');
  new Device(graphics, [22, 31, 43, 61]).run(60);
  assert.equal(graphics.levelId, 'basic');
  assert.equal(graphics.settings.density, .83);
  const next = graphicsAt(0, { storage });
  assert.equal(next.settings.density, .83);
  next.toggleAmbientOcclusion();
  assert.equal(next.settings.density, .83, 'AO does not reset density');
  for (const level of QUALITY_LEVELS) {
    next.setDensity(.83);
    next.setMode(level.id);
    assert.equal(next.settings.density, level.density);
    assert.equal(stored(storage).density, null);
  }
  next.setDensity(1);
  next.setMode('auto');
  assert.equal(next.settings.density, 1, 'Auto starts afresh');
});

test('density validates saved values and clamps user choices to the slider limits', () => {
  for (const density of [null, '0.8', -1, .49, 1.01]) {
    const storage = memoryStorage({ 'citydriver.graphics': JSON.stringify({ density }) });
    assert.equal(graphicsAt(1, { storage }).settings.density, .85);
  }
  const graphics = graphicsAt(0);
  graphics.setDensity(5);
  assert.equal(graphics.settings.density, 1);
  graphics.setDensity(0);
  assert.equal(graphics.settings.density, .5);
  assert.equal(graphics.setDensity(NaN), false);
  assert.equal(graphics.setDensity(Infinity), false);
  assert.equal(graphics.settings.density, .5);
});

test('?ao=0 starts every level without soft shading, and can still be switched back', () => {
  const storage = memoryStorage({ 'citydriver.graphics': JSON.stringify({ mode: 'auto', level: 'high', ambientOcclusion: true }) });
  const graphics = new Graphics({ storage, detect: () => 0, ambientOcclusion: false });
  assert.equal(graphics.settings.ambientOcclusion, false, 'the URL beats a remembered choice');
  graphics.setMode('balanced');
  assert.equal(stored(storage).ambientOcclusion, true, 'for this visit only');
  assert.equal(graphics.toggleAmbientOcclusion(), true);
  assert.equal(graphics.settings.ambientOcclusion, true);
  // It beats the default too, which then stays for the next visit to decide.
  const fresh = memoryStorage();
  const capable = capableAt(0, { storage: fresh, ambientOcclusion: false });
  assert.equal(capable.ambientOcclusion, false);
  new Device(capable, 30).run(60);
  assert.equal(capable.ambientOcclusion, false);
  assert.equal(stored(fresh).ambientOcclusion, null);
  assert.equal(capableAt(0, { storage: fresh }).ambientOcclusion, true);
});

test('soft shading that fails to load is off for the visit, and the choice is kept', () => {
  const storage = memoryStorage(), graphics = graphicsAt(0, { storage }), heard = [];
  graphics.onChange((settings, reason) => heard.push([reason, settings.ambientOcclusion]));
  assert.equal(graphics.failAmbientOcclusion(), false, 'nothing to say while it is off');
  graphics.toggleAmbientOcclusion();
  assert.equal(graphics.failAmbientOcclusion(), true);
  assert.equal(graphics.settings.ambientOcclusion, false, 'the settings stop saying it is on');
  assert.deepEqual(heard.at(-1), ['ambient-occlusion-failed', false]);
  assert.equal(stored(storage).ambientOcclusion, true, 'the choice is still theirs');
  assert.equal(graphicsAt(0, { storage }).ambientOcclusion, true, 'so the next visit tries again');
  assert.equal(graphics.toggleAmbientOcclusion(), true, 'and so does switching it back on');
  // On by default, a failure is not the default proving too slow
  const fresh = memoryStorage(), capable = capableAt(0, { storage: fresh });
  assert.equal(capable.failAmbientOcclusion(), true);
  assert.equal(capable.ambientOcclusion, false);
  new Device(capable, 30).run(60);
  assert.equal(capableAt(0, { storage: fresh }).ambientOcclusion, true);
});

test('changes reach listeners, and unusable storage never breaks the game', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  const graphics = new Graphics({ storage: broken, detect: () => levelIndex('smooth') });
  const seen = [];
  const stop = graphics.onChange(settings => seen.push(settings.density));
  graphics.setMode('high');
  assert.deepEqual(seen, [1]);
  stop();
  graphics.setMode('basic');
  assert.deepEqual(seen, [1], 'listeners can be removed');
  assert.equal(graphics.levelId, 'basic');
});

test('a stored level that no longer exists falls back to detection', () => {
  const storage = memoryStorage({ 'citydriver.graphics': JSON.stringify({ mode: 'ludicrous', level: 'ludicrous' }) });
  const graphics = new Graphics({ storage, detect: () => levelIndex('smooth') });
  assert.equal(graphics.auto, true);
  assert.equal(graphics.levelId, 'smooth');
  assert.equal(graphics.setMode('ludicrous'), false);
  assert.equal(graphics.levelId, 'smooth');
});

test('Auto adjustments never change the AO choice', () => {
  for (const enabled of [false, true]) {
    const graphics = graphicsAt(0, { ambientOcclusion: enabled });
    const device = new Device(graphics, [22, 31, 43, 61]).run(60);
    assert.equal(graphics.levelId, 'basic');
    assert.equal(graphics.ambientOcclusion, enabled);
    device.rates = 61; device.run(300); graphics.rest(device.time);
    assert.equal(graphics.levelId, 'smooth');
    assert.equal(graphics.ambientOcclusion, enabled);
    graphics.setMode('high'); graphics.setMode('auto');
    new Device(graphics, 30).run(90);
    assert.equal(graphics.levelId, 'high', 'a capped display restores quality');
    assert.equal(graphics.ambientOcclusion, enabled);
  }
});

test('legacy preset and adaptive AO defaults are no choice, and an opt-in era false is kept', () => {
  for (const ambientOcclusion of [null, undefined, 'true']) {
    const storage = memoryStorage({ 'citydriver.graphics': JSON.stringify({
      mode: 'high', level: 'high', ambientOcclusion, softShading: true,
    }) });
    assert.equal(graphicsAt(0, { storage }).ambientOcclusion, false, 'no opt-in');
    assert.equal(capableAt(0, { storage }).ambientOcclusion, true, 'so the default applies');
  }
  // While AO was opt-in every save held false, chosen or not. It might be a
  // choice, and a saved choice always wins.
  const opted = memoryStorage({ 'citydriver.graphics': JSON.stringify({ mode: 'auto', level: 'high', density: null, ambientOcclusion: false }) });
  assert.equal(capableAt(0, { storage: opted }).ambientOcclusion, false);
  const storage = memoryStorage({ 'citydriver.graphics': JSON.stringify({ ambientOcclusion: true }) });
  assert.equal(graphicsAt(0, { storage }).ambientOcclusion, true, 'explicit opt-in is preserved');
});

test('a graphics card starts with the best picture there is, and gives up resolution, then AO, then the level', () => {
  const best = capableAt(0, { mobile: false }).settings;
  assert.deepEqual([best.id, best.scale, best.ambientOcclusion, best.shadowMap, best.viewDistance], ['high', 1, true, 4096, 6000]);
  // Every pixel of a 4K display at 150%, where other machines keep to High's budget
  assert.equal(drawingPixelRatio(best, 1.5, 2560, 1440), 1.5);
  assert.equal(DEDICATED_PIXELS, 3840 * 2160);
  const plain = drawingPixelRatio(graphicsAt(0, { mobile: false }).settings, 1.5, 2560, 1440);
  assert.ok(Math.abs(plain * plain * 2560 * 1440 - PIXEL_BUDGETS.high.pixels) < 1);
  const steps = [], graphics = capableAt(0, { mobile: false });
  graphics.onChange((settings, reason) => steps.push(`${settings.id} ${settings.scale}${settings.ambientOcclusion ? ' ao' : ''} ${reason}`));
  // Each step buys something, and none enough
  const device = new Device(graphics); Object.defineProperty(device, 'hz', { get: () => 20 + graphics.rung * 6 });
  device.run(120);
  assert.deepEqual(steps, ['high 0.75 ao resolution', 'high 0.75 auto', 'balanced 1 auto', 'smooth 1 auto', 'basic 1 auto']);
  // AO the player chose is kept however slow it is, and the effects go in its place
  const chosen = capableAt(0, { mobile: false }); chosen.toggleAmbientOcclusion(); chosen.toggleAmbientOcclusion();
  const kept = new Device(chosen, [30, 45, 61, 61]).run(120);
  assert.deepEqual(kept.steps, ['high+ao', 'high+ao', 'balanced+ao', 'smooth+ao'], 'resolution, effects, then levels');
  // and a density they chose is theirs too: resolution is not taken from it
  const dense = capableAt(0, { mobile: false }); dense.setDensity(1);
  assert.equal(new Device(dense, [40, 61, 61, 61], [30, 61, 61, 61]).run(60).steps[0], 'high-ao');
});

test('a card that misses its refreshes gives up resolution before half its frames', () => {
  const run = (late, seconds = 60) => { const graphics = capableAt(0, { mobile: false }); const screen = new Screen(graphics, 240, every => late(every, graphics), () => 1.5).run(seconds); return { graphics, screen }; };
  // Short of pixels: at three quarters of the resolution it makes 240
  const pixels = run((every, graphics) => every === 1 && graphics.settings.scale === 1 ? 1 : 0);
  assert.deepEqual(pixels.screen.rates, [240]);
  assert.equal(pixels.graphics.settings.scale, .75);
  // Short of processor: resolution buys nothing and comes back, and the rate is halved as before
  const busy = run(every => every === 1 ? 1 : 0, 14);
  assert.deepEqual(busy.screen.rates, [240, 120]);
  assert.equal(busy.graphics.settings.scale, 1);
});

test('a single hitch costs nothing', () => {
  const graphics = capableAt(0);
  const display = new Device(graphics, 60).run(40).run(.3, { hz: 12 }).run(40);
  assert.equal(display.changes, 0);
  assert.equal(graphics.settings.ambientOcclusion, true);
});

test('a card on a capped display gets everything back once its rungs bought nothing', () => {
  const graphics = capableAt(0);
  const display = new Device(graphics, 30).run(90);
  assert.deepEqual(display.steps, ['high+ao', 'high-ao', 'balanced-ao', 'high+ao']);
  assert.equal(graphics.settings.scale, 1);
  assert.ok(graphics.target <= 31 && graphics.target >= 29, `target follows the display: ${graphics.target}`);
  assert.equal(graphics.misses, 0, 'and none of it counts against the machine');
  display.run(300);
  assert.equal(display.changes, 4, 'and it stops probing once it knows the rate');
});

test('a pinned level keeps its level, but AO on by default still gives way', () => {
  const graphics = capableAt(0);
  graphics.setMode('high');
  const device = new Device(graphics, 61, 40).run(120);
  assert.deepEqual(device.steps, ['high-ao']);
  device.rates = 8; device.withAO = 8;
  device.run(120);
  assert.equal(graphics.levelId, 'high', 'nothing else adapts');
  assert.equal(device.changes, 1);
  // At a capped rate dropping AO buys nothing, and a pinned level has nothing
  // else to try, so it comes straight back.
  const capped = capableAt(0);
  capped.setMode('balanced');
  const display = new Device(capped, 30).run(200);
  assert.deepEqual(display.steps, ['balanced-ao', 'balanced+ao']);
  assert.equal(capped.levelId, 'balanced');
  // A pinned level with AO chosen, or not on at all, is not even measured.
  for (const pinned of [graphicsAt(0), capableAt(0, { ambientOcclusion: true })]) {
    pinned.setMode('high'); pinned.chooseEffects(1);
    new Device(pinned, 8).run(120);
    assert.equal(pinned.fps, undefined);
  }
});

test('a lower level reaches less far with its shadows instead of only blurring them, so a texel stays about the same size', () => {
  // The sphere a 16:9 chase lens fits is about .86 of the reach wide, and the
  // map covers it with a fade band beyond (see fitSunShadow).
  const texel = ({ shadowMap, shadowDistance }) => 2 * .86 * shadowDistance / .9 / shadowMap;
  for (const level of QUALITY_LEVELS) {
    const size = texel(level);
    assert.ok(size > .08 && size < .2, `${level.id}: ${(size * 100).toFixed(1)} cm texels`);
  }
  assert.ok(texel(QUALITY_LEVELS[levelIndex('basic')]) < .43 / 2, 'Basic less than half the old 43 cm');
});

test('High sharpens its shadows on a dedicated card, and a headset never draws more than its level', () => {
  const plain = graphicsAt(0), dedicated = capableAt(0);
  assert.deepEqual(plain.shadows, { shadowMap: 2048, shadowDistance: 100, shadowDetail: true });
  assert.deepEqual(dedicated.shadows, { ...DEDICATED_HIGH_SHADOWS, shadowDetail: true });
  assert.ok(dedicated.settings.shadowMap === 4096 && dedicated.settings.shadowDistance > 100);
  dedicated.setMode('balanced');
  assert.equal(dedicated.settings.shadowMap, 1536, 'only High changes');
  // A standalone headset (a phone's chip) and one on a PC's card
  const seen = [];
  plain.onChange((settings, reason) => seen.push(reason));
  plain.setHeadset(true);
  assert.deepEqual(plain.shadows, HEADSET_SHADOWS.standalone);
  assert.deepEqual(seen, ['headset']);
  plain.setHeadset(true);
  assert.deepEqual(seen, ['headset'], 'no change, no news');
  dedicated.setMode('high'); dedicated.setHeadset(true);
  assert.deepEqual(dedicated.shadows, HEADSET_SHADOWS.dedicated);
  for (const level of QUALITY_LEVELS) {
    for (const graphics of [graphicsAt(0), capableAt(0)]) {
      graphics.setMode(level.id); graphics.setHeadset(true);
      const { shadowMap, shadowDistance, shadowDetail } = graphics.settings;
      assert.ok(shadowMap <= level.shadowMap || (level.id === 'high' && shadowMap <= DEDICATED_HIGH_SHADOWS.shadowMap), level.id);
      assert.ok(shadowDistance <= level.shadowDistance && Number(shadowDetail) <= Number(level.shadowDetail), level.id);
      graphics.setHeadset(false);
    }
  }
  plain.setHeadset(false);
  assert.deepEqual(plain.shadows, { shadowMap: 2048, shadowDistance: 100, shadowDetail: true }, 'back on the page');
});

test('Auto draws a machine without a card of its own at an even share near 60, and a chosen rate wins', () => {
  const laptop = graphicsAt(levelIndex('balanced'));
  assert.equal(laptop.pace(null), 1, 'every refresh until the display is measured');
  assert.equal(laptop.pace(60), 1);
  assert.equal(laptop.pace(90), 1, 'a 90 Hz display is left alone');
  assert.equal(laptop.pace(120), 2); assert.equal(laptop.frameRate, 60);
  assert.equal(laptop.pace(144), 2); assert.equal(laptop.frameRate, 72);
  assert.equal(laptop.pace(240), 4); assert.equal(laptop.frameRate, 60);
  assert.equal(capableAt(0).pace(144), 1, 'a card of its own draws at the display rate');
  const storage = memoryStorage(), chosen = new Graphics({ storage, detect: () => 1 });
  assert.equal(chosen.chooseFrameRate(30), true);
  assert.equal(chosen.pace(60), 2);
  assert.equal(chosen.pace(120), 4);
  assert.equal(stored(storage).frameCap, 30);
  // A rate the display can't show evenly is the nearest it can, under it
  chosen.chooseFrameRate(144);
  assert.equal(chosen.pace(240), 2); assert.equal(chosen.frameRate, 120);
  assert.equal(chosen.pace(144), 1);
  assert.equal(chosen.pace(165), 2);
  chosen.chooseFrameRate(60);
  assert.equal(chosen.pace(144), 3, '48, never 72 and 48 by turns');
  assert.equal(chosen.pace(59.94), 1);
  chosen.chooseFrameRate(0);
  assert.equal(chosen.pace(120), 1, 'the display\'s own rate');
  assert.equal(chosen.frameRate, 120);
  for (const bad of [55.5 / 0, -30, 5, 'fast', undefined]) assert.equal(chosen.chooseFrameRate(bad), false, String(bad));
  assert.equal(new Graphics({ storage, detect: () => 1 }).capChoice, 0, 'remembered');
  chosen.setMode('high');
  assert.equal(chosen.capChoice, 0, 'a preset leaves it alone');
  // Saves from the old slider (30 to 144, and 0 for Uncapped) are still choices
  for (const saved of [30, 60, 72, 90, 120, 144, 0]) {
    const old = memoryStorage(); old.setItem('citydriver.graphics', JSON.stringify({ frameCap: saved }));
    assert.equal(new Graphics({ storage: old, detect: () => 1 }).capChoice, saved);
  }
  const junk = memoryStorage(); junk.setItem('citydriver.graphics', JSON.stringify({ frameCap: 'fast' }));
  assert.equal(new Graphics({ storage: junk, detect: () => 1 }).capChoice, null);
  // A change is news, for the settings to say
  const seen = [];
  const listening = capableAt(0); listening.onChange((settings, reason) => seen.push(reason));
  listening.pace(240); listening.pace(240); listening.chooseFrameRate(120); listening.pace(240);
  assert.deepEqual(seen, ['frame-cap', 'frame-cap', 'frame-cap'], 'the display measured, the choice, the new rate');
  // The display's rate read again leaves the level's measuring alone: only a new share of it starts that over
  const steady = graphicsAt(levelIndex('high'));
  const device = new Device(steady, 30);
  steady.pace(60);
  for (let i = 0; i < 40 && !device.changes; i++) { device.run(.5); steady.pace(i % 2 ? 60 : 59); }
  assert.ok(device.changes > 0, 'a slow device still steps down while the display is read as 60 and 59 by turns');
});

test('a cap under the target becomes it: 30 held is not slow', () => {
  const capped = graphicsAt(levelIndex('high'));
  capped.chooseFrameRate(30); capped.pace(60);
  assert.equal(new Device(capped, 30).run(60).changes, 0);
  const uncapped = graphicsAt(levelIndex('high'));
  assert.ok(new Device(uncapped, 30).run(60).changes > 0, 'without the cap 30 is slow');
});

// A display of `hz` showing the game's frames: `late(every)` is the share of frames that miss their refresh
// at that many refreshes a frame, and `work(every)` the ms a frame takes on the page's thread.
class Screen {
  constructor(graphics, hz, late = () => 0, work = () => 1) { this.graphics = graphics; this.hz = hz; this.late = late; this.work = work; this.time = 0; this.frame = 0; this.rates = []; }
  run(seconds) {
    for (let remaining = seconds * 1000; remaining > 0;) {
      const every = this.graphics.pace(this.hz), share = this.late(every);
      // (late frames spread evenly, each a refresh longer)
      const late = share > 0 && Math.floor(++this.frame * share) !== Math.floor((this.frame - 1) * share);
      const step = (every + (late ? 1 : 0)) * 1000 / this.hz;
      this.time += step; remaining -= step;
      this.graphics.sample(this.time, true, late, this.work(every));
      if (this.rates.at(-1) !== this.graphics.frameRate) this.rates.push(this.graphics.frameRate);
    }
    return this;
  }
}

test('Auto holds the display rate while frames make their refreshes, and an even share of it when they do not', () => {
  assert.ok(lateLimit(1000 / 240) > .2 && lateLimit(1000 / 240) <= .25, 'a late frame at 240 Hz is 4 ms longer');
  assert.ok(Math.abs(lateLimit(1000 / 120) - .06) < .002, '8 ms at 120');
  assert.ok(lateLimit(1000 / 144) > lateLimit(1000 / 120) && lateLimit(1000 / 144) < .1);
  assert.equal(lateLimit(1000 / 60), .03, 'and 17 ms at 60');
  // Late frames are not worth half the rate while the page runs nearer the
  // display's rate than half of it: 185 and 160 at 240 Hz, 104 at 120 stay
  assert.deepEqual(new Screen(capableAt(0), 240, () => .3).run(120).rates, [240]);
  assert.deepEqual(new Screen(capableAt(0), 240, () => .5).run(120).rates, [240]);
  assert.deepEqual(new Screen(capableAt(0), 120, () => .15).run(120).rates, [120]);
  // Nearer the half: 71 at 120 Hz becomes an even 60, 80 at 144 an even 72
  const busy = capableAt(0);
  assert.deepEqual(new Screen(busy, 120, every => every === 1 ? .7 : 0, () => 8).run(120).rates, [120, 60]);
  assert.equal(busy.levelId, 'high', 'the picture is left alone');
  assert.deepEqual(new Screen(capableAt(0), 144, every => every === 1 ? .8 : 0, () => 8).run(120).rates, [144, 72]);
  // and so on while it is behind, never under an even 55 or so: under that the level goes instead
  assert.deepEqual(new Screen(capableAt(0), 240, () => 1, () => 20).run(120).rates, [240, 120, 80, 60]);
  assert.deepEqual(new Screen(capableAt(0), 144, () => 1, () => 20).run(120).rates, [144, 72]);
  assert.deepEqual(new Screen(capableAt(0), 60, () => 1).run(120).rates, [60], 'half of 60 is not offered');
  assert.deepEqual(new Screen(capableAt(0), 90, () => 1).run(120).rates, [90]);
  // A rate the player chose is theirs
  const chosen = capableAt(0); chosen.chooseFrameRate(0);
  assert.deepEqual(new Screen(chosen, 240, () => 1).run(60).rates, [240]);
});

test('Auto tries the display rate again when the work would fit, and waits longer each time it fails', () => {
  // Frames that take 3.9 ms have no room at 240 Hz: nothing is tried
  const heavy = capableAt(0);
  assert.deepEqual(new Screen(heavy, 240, every => every === 1 ? 1 : 0, () => 3.9).run(600).rates, [240, 120]);
  // The work fits but the card can't keep up (only the late frames say so): tried after 15 s, 30 s, 60 s, ...
  const card = capableAt(0);
  const tries = new Screen(card, 240, every => every === 1 ? 1 : 0, () => 1.5).run(200).rates;
  assert.deepEqual(tries.slice(0, 5), [240, 120, 240, 120, 240]);
  assert.ok(tries.filter(rate => rate === 240).length <= 5, `${tries.length} changes in 200 s`);
  // What made frames late goes away: back at the display rate, and it stays
  const eased = capableAt(0);
  let load = 1;
  const back = new Screen(eased, 240, every => every === 1 ? load : 0, () => 1.5).run(20);
  assert.equal(eased.frameRate, 120);
  load = 0; back.run(60);
  assert.equal(eased.frameRate, 240);
  assert.equal(back.rates.at(-1), 240);
  // A cheaper level is a reason to try at once
  const relaxed = capableAt(0);
  const waiting = new Screen(relaxed, 240, every => every === 1 ? load : 0, () => 1.5);
  load = 1; waiting.run(12); assert.equal(relaxed.frameRate, 120);
  load = 0; relaxed.setMode('balanced'); waiting.run(12);
  assert.equal(relaxed.frameRate, 240);
});

test('a headset asks for 90 Hz unless the player picks a rate, and drops to 72 only when no rung holds 90', () => {
  const graphics = graphicsAt(levelIndex('balanced'));
  assert.equal(graphics.headsetRate, HEADSET_RATE);
  graphics.setHeadset(true, { frameRate: 90 });
  const headset = new Headset(graphics, () => 75, 90);
  let lowered = 0;
  graphics.lowerHeadsetRate = () => { if (headset.hz === 72) return false; lowered++; headset.hz = 72; graphics.setHeadsetRate(72); return true; };
  headset.run(90);
  assert.equal(lowered, 1);
  assert.equal(graphics.target, 72);
  assert.deepEqual([graphics.levelId, graphics.xrScale], HEADSET_LADDERS.standalone[0], 'and at 72 it climbs back to the top');
  // A rate the player picked is kept, whatever it costs
  const pinned = graphicsAt(levelIndex('balanced'));
  pinned.chooseHeadsetRate(90);
  assert.equal(pinned.headsetRate, 90);
  pinned.setHeadset(true, { frameRate: 90 });
  pinned.lowerHeadsetRate = () => { throw new Error('a chosen rate is not lowered'); };
  new Headset(pinned, () => 75, 90).run(90);
  assert.equal(pinned.rateChoice, 90);
});

test('a phone keeps only the big shadow casters below High, where a desktop keeps them all', () => {
  const phone = graphicsAt(levelIndex('balanced'), { mobile: true }), desktop = graphicsAt(levelIndex('balanced'), { mobile: false });
  assert.equal(phone.settings.shadowDetail, false);
  assert.equal(desktop.settings.shadowDetail, true);
  assert.deepEqual([phone.settings.shadowMap, phone.settings.shadowDistance], [desktop.settings.shadowMap, desktop.settings.shadowDistance], 'as sharp and as far');
  phone.setMode('high');
  assert.equal(phone.settings.shadowDetail, true, 'High is High');
});

// A headset: frames come at its refresh rate, or late. `rate(levelId, scale)`
// is what each rung could reach unbounded.
class Headset {
  constructor(graphics, rate, hz = 72) { this.graphics = graphics; this.rate = rate; this.hz = hz; this.time = 0; this.rungs = []; }
  run(seconds) {
    for (let remaining = seconds * 1000; remaining > 0;) {
      const step = 1000 / Math.min(this.hz, this.rate(this.graphics.levelId, this.graphics.xrScale));
      this.time += step; remaining -= step;
      if (this.graphics.sample(this.time, true)) this.rungs.push(`${this.graphics.levelId}@${this.graphics.xrScale}`);
    }
    return this;
  }
}
const QUEST_3 = 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/39.2.0.0.56.754450099 Chrome/136.0.7103.177 VR Safari/537.36';

test('a headset\'s own browser is tiered as the phone chip it is, whatever it calls itself', () => {
  assert.equal(headsetBrowser({ userAgent: QUEST_3 }), true);
  assert.equal(headsetBrowser({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/136.0 Safari/537.36' }), false);
  // A Quest 3 calls itself desktop Linux, with a fine pointer and an Adreno a
  // desktop would start at High
  const quest = { navigator: { userAgent: QUEST_3, userAgentData: { mobile: false } }, coarsePointer: false, gpu: 'Adreno (TM) 740', pixels: 1.9e6 };
  assert.equal(detectLevel({ ...quest, cores: 6, memory: 8 }), levelIndex('balanced'));
  assert.equal(detectLevel({ ...quest, cores: 8, memory: 4 }), levelIndex('balanced'), 'a Quest 2');
  assert.equal(detectLevel({ ...quest, navigator: { userAgent: '', userAgentData: { mobile: false } }, cores: 6, memory: 8 }), 0, 'a desktop with that chip would start at the top');
});

test('a standalone headset starts a rung down its own ladder and climbs while it keeps the refresh rate', () => {
  const graphics = graphicsAt(levelIndex('high'));
  graphics.setHeadset(true, { frameRate: 72 });
  assert.deepEqual([graphics.levelId, graphics.xrScale], HEADSET_LADDERS.standalone[1], 'Balanced at .85, High left for the page');
  assert.equal(graphics.target, 72);
  const headset = new Headset(graphics, () => 72).run(60);
  assert.deepEqual(headset.rungs, ['balanced@1'], 'up to the top, and no further');
  graphics.setHeadset(false);
  assert.equal(graphics.levelId, 'high'); assert.equal(graphics.xrScale, 1); assert.equal(graphics.target, 60);
});

test('a headset that cannot keep up steps down its ladder, and never climbs back above what proved too much', () => {
  const storage = memoryStorage(), graphics = new Graphics({ storage, detect: () => levelIndex('balanced') });
  graphics.setHeadset(true, { frameRate: 90 });
  // A Quest 2: Balanced is too many draws, and even Basic too many pixels
  const rate = (level, scale) => (level === 'basic' ? 80 : 60) * (scale < .8 ? 1.3 : 1);
  const headset = new Headset(graphics, rate, 90).run(30);
  assert.deepEqual(headset.rungs, ['basic@0.85', 'basic@0.7']);
  headset.rate = () => 200;
  headset.run(120);
  assert.equal(`${graphics.levelId}@${graphics.xrScale}`, 'basic@0.7', 'ratcheted: the rung that failed stays given up');
  assert.equal(headset.rungs.length, 2);
  // Nothing the headset decided is the page's
  assert.equal(storage.map.has('citydriver.graphics'), false);
  graphics.setHeadset(false);
  assert.equal(graphics.levelId, 'balanced');
  // Frames something else caps (an emulator on a 60 Hz desktop claiming 72):
  // two rungs given up for nothing come back, and 60 is the target
  const capped = graphicsAt(levelIndex('balanced'));
  capped.setHeadset(true, { frameRate: 72 });
  const emulator = new Headset(capped, () => 60).run(60);
  assert.deepEqual(emulator.rungs, ['basic@0.85', 'basic@0.7', 'balanced@0.85']);
  assert.ok(Math.abs(capped.target - 60) < .5, `target follows the frames: ${capped.target}`);
  emulator.run(120);
  assert.equal(emulator.rungs.length, 3, 'and it stops there');
});

test('in a headset a pinned level keeps its level and adapts only its scale, and a view that cannot scale keeps whole levels', () => {
  const pinned = graphicsAt(levelIndex('high'));
  pinned.setMode('high'); pinned.setHeadset(true, { frameRate: 72 });
  const headset = new Headset(pinned, (level, scale) => scale < 1 ? 72 : 60).run(60);
  assert.deepEqual(headset.rungs, ['high@1', 'high@0.85'], 'the player chose the level; the scale is the headset\'s');
  // A browser without XRView.requestViewportScale: its rungs are whole levels
  const whole = graphicsAt(levelIndex('balanced'));
  whole.setHeadset(true, { frameRate: 72, scalable: false });
  assert.deepEqual([whole.levelId, whole.xrScale], ['basic', 1]);
  assert.deepEqual(whole.ladder, [[levelIndex('balanced'), 1], [levelIndex('basic'), 1]]);
  // A PC's card starts at the top of its own ladder, where the page was
  const card = capableAt(levelIndex('high'));
  card.setHeadset(true, { frameRate: 90 });
  assert.deepEqual([card.levelId, card.xrScale], HEADSET_LADDERS.dedicated[0]);
});

test('effects follow the machine until the player chooses, and a headset has none', () => {
  const card = capableAt(0, { mobile: false });
  assert.equal(card.settings.effects, 2);
  card.setMode('basic'); assert.equal(card.settings.effects, 0, 'the lowest preset has none on any machine'); card.setMode('auto');
  const asked = graphicsAt(1, { mobile: true }); assert.equal(asked.surfaceDetail, false);
  asked.chooseEffects(1); assert.equal(asked.surfaceDetail, true, 'reflections asked for need the shader that has them');
  assert.equal(graphicsAt(0, { mobile: false }).settings.effects, 1);
  for (const [level, mobile] of [[1, false], [3, false], [1, true]]) assert.equal(graphicsAt(level, { mobile }).settings.effects, 0);
  // They are given up with soft shading, before the level
  const device = new Device(card, [40, 61, 61, 61], [30, 61, 61, 61]).run(60);
  assert.deepEqual([device.steps.at(-1), card.settings.effects], ['balanced-ao', 1]);
  // A choice stands on every level and is saved
  const storage = memoryStorage(), phone = graphicsAt(1, { storage, mobile: true });
  assert.equal(phone.chooseEffects(2), true);
  for (const mode of ['high', 'basic', 'auto']) { phone.setMode(mode); assert.equal(phone.settings.effects, 2); }
  assert.equal(graphicsAt(1, { storage, mobile: true }).settings.effectsChoice, 2);
  phone.setHeadset(true, { frameRate: 72 }); assert.equal(phone.settings.effects, 0); phone.setHeadset(false);
  for (const bad of [3, -1, 'Full', undefined]) assert.equal(phone.chooseEffects(bad), false);
  phone.chooseEffects(null); assert.equal(phone.settings.effects, 0);
});

test('an iPhone or an iPad starts at Balanced, whatever it says of its processor', () => {
  for (const userAgent of ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.5 Safari/605.1.15'])
    assert.equal(detectLevel({ navigator: { userAgent }, coarsePointer: true, cores: 2, memory: 0 }), levelIndex('balanced'));
});

test('a machine a few frames short of 60 is slow too, unless nothing helps', () => {
  // 57 frames a second on a 60 Hz display: three late in every second
  const run = helps => {
    const graphics = graphicsAt(levelIndex('balanced'), { mobile: true });
    const screen = new Screen(graphics, 60, () => helps && graphics.settings.scale < 1 ? 0 : .07).run(200);
    return { graphics, screen };
  };
  assert.equal(run(true).graphics.settings.scale, .8);
  const stuck = run(false), before = stuck.graphics.rung;
  assert.equal(before, 0, 'the picture comes back');
  let changes = 0; stuck.graphics.onChange(() => changes++);
  stuck.screen.run(300);
  assert.equal(changes, 0, 'and it is left alone from then on');
});
