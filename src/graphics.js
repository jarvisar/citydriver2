import { refreshesFor } from './timing.js';

// Graphics quality: what each level renders, what each kind of machine starts
// with (see LADDERS), and the controller that gives some of it up when frames
// come too slowly.
//
// A level changes the drawing buffer's density, the sun shadow's detail, and
// how much of the city stays built around the car. AO (soft shading) is a
// separate setting that no preset switches. The player's own choice always
// stands; without one it is on only on hardware that affords it comfortably.
// It is drawn from the same drawing buffer, so it shrinks with it, and
// `aoQuality` bounds it on dense screens.
// Lighting and the city layout are identical at
// every level; distant models replace decoration outside the detail range. Nothing here
// changes the shader light counts, which would make the browser recompile every
// program mid-drive.

// `density` is a fraction of the device's own pixel ratio, not a ceiling on it:
// a ceiling leaves a 1x laptop panel, the display that needs help most, at
// exactly 1x on every level. A fraction removes pixels on every display.
//
// High keeps a wider square of detailed city blocks. Lower levels use fewer
// furnished blocks, with a cheap distant skyline covering the same camera views.
//
// The sun's shadow reaches `shadowDistance` meters from the camera, on a map
// `shadowMap` texels square. A lower level reaches less far rather than only
// blurring: its shadow pass draws fewer casters (about half of every frame's
// draws and triangles are that pass) and a texel stays 9-17 cm, where the old
// fixed reach blurred Basic's to 43. Without `shadowDetail` only buildings,
// trees, vehicles and tall posts cast: people, short street furniture and
// facade trim (window frames, sills, courses), whose shadows are a texel or
// two wide, do not (see SMALL_CASTERS in chunk-batches.js).
//
// The city is drawn in three tiers: furnished blocks round the car (`chunks`:
// two cells out on High and Balanced, one on Smooth and Basic), then a ring
// of skyline blocks `skyline` cells deep (windows and trim, no furniture),
// then the far city (see city-far.js), merged into a draw a tile, out to
// `view` meters. Past that nothing is drawn, and the haze has closed by then
// (see PlayerFog): a nearer limit is a hazier day, never a wall.
//
// Draw calls are what the tiers cost, and a furnished block is 15 to 35 of
// them against a skyline block's 6 and a far tile's 1. While fog hid
// everything past 205 m (310 on High) most of the furnished blocks were built
// and never seen. With the long view they all draw: High with three cells of
// them drew twice what it had, so it has two, which still reaches further
// than the fog let anyone see. Smooth and Basic have one: 160 to 320 m of
// furniture, where the fog ended at 205.
export const QUALITY_LEVELS = [
  { id: 'high', label: 'High', density: 1, shadowMap: 2048, shadowDistance: 100, shadowDetail: true, chunks: 2, skyline: 2, view: 6000, antialias: true, aoQuality: 'high', effects: 1 },
  { id: 'balanced', label: 'Balanced', density: .85, shadowMap: 1536, shadowDistance: 80, shadowDetail: true, chunks: 2, skyline: 1, view: 4000, antialias: true, aoQuality: 'high', effects: 1 },
  { id: 'smooth', label: 'Smooth', density: .7, shadowMap: 1024, shadowDistance: 60, shadowDetail: false, chunks: 1, skyline: 1, view: 2000, antialias: true, aoQuality: 'low', effects: 0 },
  { id: 'basic', label: 'Basic', density: .5, shadowMap: 512, shadowDistance: 45, shadowDetail: false, chunks: 1, skyline: 1, view: 1000, antialias: false, aoQuality: 'low', effects: 0 },
];
// Below High a phone, a tablet or a standalone headset furnishes one cell out
// at every level: draw calls are what they have least of, and a furnished
// block that far off is a few pixels of lamp posts on their screens.
export const MOBILE_CHUNKS = 1;
// The view distance's settings, as the pause menu's slider has them: null is
// Auto (the level's `view`, less on a phone or a standalone headset) and the
// last is the whole city, with the sea beyond it.
export const VIEW_DISTANCES = [null, 500, 1000, 2000, 4000, 6000];
// Without a choice, a phone or tablet draws no further than this, and a
// standalone headset (two eyes, a phone's chip) no further than that.
export const MOBILE_VIEW = 3000, HEADSET_VIEW = 1500;
// On a graphics card of its own (see dedicatedGpu) High's shadows reach further
// and stay sharper. A headset draws every frame twice and can look any
// way: its shadows reach round the head (see fitSunShadowAround), and a
// standalone one's, from a phone's chip, are nearer and from big casters only.
export const DEDICATED_HIGH_SHADOWS = { shadowMap: 4096, shadowDistance: 140 };
export const HEADSET_SHADOWS = {
  dedicated: { shadowMap: 2048, shadowDistance: 90, shadowDetail: true },
  standalone: { shadowMap: 1024, shadowDistance: 50, shadowDetail: false },
};
// In a headset the controller steps through its own ladder, best rung first.
// A rung is a level (in VR that sets how much of the city is built and the sun's
// shadows) and the share of each eye's framebuffer drawn (XRView.requestViewportScale).
// .7 of each side is half the pixels, about a Quest's own resolution under the
// 1.5 framebuffer scale. A standalone headset stops at Balanced, since High draws
// the whole city for both eyes, and it starts one rung down. Its ladder leaves
// Smooth out: with a headset's own blocks, view and shadows, Smooth draws the
// same city there as Balanced. On a graphics card Smooth is a rung, a cell
// of furnished blocks less and half the view, before Basic's kilometer. A
// pinned level only adapts the scale.
export const HEADSET_LADDERS = {
  standalone: [['balanced', 1], ['balanced', .85], ['basic', .85], ['basic', .7]],
  dedicated: [['high', 1], ['balanced', 1], ['balanced', .85], ['smooth', .85], ['basic', .85], ['basic', .7]],
};
const HEADSET_SCALES = [1, .85, .7];
// How much of the weather's and the light's extra effects is drawn. Each is a
// pass or a draw of its own, compiled behind the loading screen, so they come
// and go without a hitch. Auto draws all of them only on a graphics card of
// its own that also has soft shading, and none on a phone. A headset has none,
// whatever is chosen: they are worked out for one eye.
export const EFFECTS = ['Off', 'Light', 'Full'];
// What Auto draws on each kind of machine, best rung first: a level, the share
// of its resolution (of each side), and whether soft shading is on. Auto
// starts at the level the machine is rated for (see detectLevel) and, while
// driving, only goes down. A display's refresh rate hides how much room is
// left, so climbing was a guess: a phone went up to High a quarter of a minute
// into every visit, stuttered, and came back down. A rung given up is tried
// again where the change is not seen, behind a menu (see rest).
// Resolution goes first: it is the least seen, and changes nothing that has to
// be built. A phone has no High here. It is there to be chosen.
export const LADDERS = {
  card: [['high', 1, true], ['high', .75, true], ['high', .75, false], ['balanced', 1, false], ['smooth', 1, false], ['basic', 1, false]],
  computer: [['high', 1, false], ['balanced', 1, false], ['smooth', 1, false], ['basic', 1, false]],
  phone: [['balanced', 1, false], ['balanced', .8, false], ['smooth', 1, false], ['basic', 1, false]],
};
// How long after a rung was given up a menu may try it again (ms), doubling
// each time it fails. A visit starts where the last one ended only once a
// rung has failed this many times: one slow spell is not a slow machine.
const REST_RETRY = 120000, REST_RETRY_MOST = 5, FAILED = 2, SPELL = 60000, TRIM_ABOVE = 72;
// Auto's frame rate (see Graphics.pace). A display is drawn at its own rate
// or a whole share of it, never in between (see timing.js). Auto gives up a
// share when too many frames miss their refresh and the page already runs
// nearer the next share down than this one (under display / (every +
// PACE_NEAR) frames a second): 70 on a 120 Hz display becomes an even 60,
// and 100 stays 100. Halving 185 to 120 for evenness lost more than it
// bought. No further than PACE_FLOOR frames a second: under that the
// quality level goes instead.
// How many may miss depends on what a miss looks like. A late frame is one
// refresh longer than the rest: 4 ms on a 240 Hz display, which is hard to
// see, 8 ms at 120 Hz, which shows as judder in a steady pan, and 17 ms at
// 60, a stutter. The share allowed falls with the square of that step
// (LATE_JUDDER, ms squared): a quarter of the frames at 240 Hz, 9% at 144,
// 6% at 120, between LATE_LEAST and LATE_MOST.
const PACE_FLOOR = 55, PACE_NEAR = .6, LATE_JUDDER = 4.2, LATE_LEAST = .03, LATE_MOST = .25;
// A faster rate is tried again once the frames' own work would fit it
// (under WORK_FITS of its interval, in all but WORK_MISSES of them) for
// PACE_CLEAR windows, and no sooner than PACE_RETRY ms after it last failed,
// doubling up to PACE_RETRY_MOST each time it fails again. The try is over
// after PACE_TRIAL windows without too many late.
const WORK_FITS = .8, WORK_MISSES = .02, PACE_LATE = 2, PACE_CLEAR = 4, PACE_TRIAL = 3, PACE_RETRY = 15000, PACE_RETRY_MOST = 240000;
export const lateLimit = interval => Math.min(LATE_MOST, Math.max(LATE_LEAST, LATE_JUDDER / (interval * interval)));
const validFrameRate = fps => fps === 0 || (Number.isFinite(fps) && fps >= 10 && fps <= 1000);
// A headset's refresh rate when the player hasn't picked one, and the rate it
// drops to if even the lowest rung can't hold it (see giveUp)
export const HEADSET_RATE = 90, HEADSET_FALLBACK_RATE = 72;
const WORST = QUALITY_LEVELS.length - 1;
export const levelIndex = id => QUALITY_LEVELS.findIndex(level => level.id === id);

// A headset's own browser (Quest, Pico, Wolvic) runs on a phone chip, even
// though a Quest reports a desktop user agent and a fine pointer. Only the user
// agent tells it apart.
export function headsetBrowser(nav = globalThis.navigator ?? {}) {
  return /OculusBrowser|PicoBrowser|Wolvic|\bVR Safari\b|Mobile VR/.test(nav.userAgent ?? '');
}

const MIN_DENSITY = .5;
export function renderScale(density, devicePixelRatio = globalThis.devicePixelRatio || 1) {
  return devicePixelRatio * Math.max(MIN_DENSITY, Math.min(1, density));
}

// Multiplying native density alone still overloads 3x phones and 4K displays.
// Presets bound both pixel density and total framebuffer area. An explicit
// slider choice can still request native resolution, independently of Auto.
export const PIXEL_BUDGETS = {
  high: { ratio: 2, pixels: 3840000 }, balanced: { ratio: 1.5, pixels: 2073600 },
  smooth: { ratio: 1.25, pixels: 1280000 }, basic: { ratio: 1, pixels: 640000 },
};
// High on a graphics card of its own draws every pixel of a 4K display. (With
// the budget above it drew 46% of them.)
export const DEDICATED_PIXELS = 3840 * 2160;
export function drawingPixelRatio(settings, devicePixelRatio, width, height) {
  const native = renderScale(settings.density, devicePixelRatio);
  if (settings.customDensity) return native;
  const { ratio, pixels } = settings.budget ?? PIXEL_BUDGETS[settings.id] ?? PIXEL_BUDGETS.high;
  return (settings.scale ?? 1) * Math.min(native, ratio, Math.sqrt(pixels / Math.max(1, width * height)));
}

// Measure over windows long enough to average a stutter, and ignore the first
// moments after any change while buffers, shaders and streaming settle.
const WINDOW_MS = 1500, SETTLE_MS = 2000, FIRST_SETTLE_MS = 4000;
// 59.5 would read a 59.94 Hz display as slow; 0.92 leaves room for that and for
// the odd dropped frame without reacting to a single hitch.
const SLOW = .92, FAST = .97;
// Near 60 frames a second a missed refresh is seen (17 ms on a 60 Hz display),
// and 56 frames a second is four of them every second. So more than this share
// of late frames is slow too, however close the average comes.
const LATE_SLOW = .06, LATE_SEEN = 1000 / 80;
const SLOW_WINDOWS = 2, FAST_WINDOWS = 4;
// A step down that changes almost nothing means something other than the scene
// is setting the pace: a capped display, a busy CPU, or a throttled browser.
// It takes two such steps to say so: one ineffective level change is not
// enough to conclude that cheaper graphics cannot help this device.
const WORTHWHILE = 1.04, GIVE_UP_AFTER = 2;

const STORAGE_KEY = 'citydriver.graphics';

function readStored(storage) {
  try { return JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null') ?? {}; }
  catch { return {}; }
}
function writeStored(storage, value) {
  try { storage?.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* private mode, quota, or no storage */ }
}
function defaultStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

// Whatever the machine is, it is drawing this scene on the CPU and needs the
// cheapest picture there is.
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render/i;
// The integrated chips that ship in laptops and small desktops. Apple's are
// deliberately absent — they share memory with the CPU but are not slow — and
// so is Mesa, which drives plenty of discrete cards on Linux.
const INTEGRATED_RENDERER = /intel|\buhd\b|\biris\b|hd graphics|vega \d|radeon\(tm\) graphics/i;

// The graphics card's name, as the browser gives it: Chrome, Edge and the
// desktop app give the real one (through WEBGL_debug_renderer_info), Firefox a
// near one ("NVIDIA GeForce GTX 980, or similar"), Safari just "Apple GPU".
export function gpuName(gl) {
  const name = String(gl.getParameter(gl.RENDERER) ?? '');
  // Chrome only names it through the extension (Firefox has the real one in
  // RENDERER, and warns about the extension).
  if (name !== 'WebKit WebGL') return name;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? '') : name;
}

// Graphics cards of their own, known to draw well past 60 frames a second:
// NVIDIA's RTX cards and GTX 960 on, AMD's Radeon RX, Pro and VII cards,
// Intel's Arc A and B cards, and Apple's Pro, Max and Ultra chips.
const DEDICATED = [
  /\bRTX\b/, /\bGTX (9[6-8]0|10[5-8]0|16[5-6]0)/, /\bTITAN\b/i,
  /\bRadeon (RX|Pro|VII)\b/, /\bArc\b(\(TM\))? [AB]\d{3}/, /\bApple M\d+ (Pro|Max|Ultra)\b/,
];
// And what those match that isn't one: the graphics built into AMD's
// processors ("Radeon RX Vega 11 Graphics").
const BUILT_IN = [/\bVega \d+ Graphics\b/, /\bRX Vega (3|6|8|9|10|11)\b/];

// Whether a card is a dedicated one (see DEDICATED). Nothing else is taken to
// be: phones and tablets, the Steam Deck, graphics built into a processor,
// software drawing, and anything the browser won't name.
export function dedicatedGpu(name) {
  return DEDICATED.some(pattern => pattern.test(name)) && !BUILT_IN.some(pattern => pattern.test(name));
}

// Cards that draw a 4K display's every pixel, soft shading and all, at 60
// frames a second or more (4K counts against the rest: see detectLevel).
const STRONG = [/\bRTX\b/, /\bRX (6[6-9]|7\d|9\d)\d{2}\b/, /\bApple M\d+ (Max|Ultra)\b/];
export const strongGpu = name => dedicatedGpu(name) && STRONG.some(pattern => pattern.test(name));

// What the browser will actually draw with. Cores and memory cannot tell a
// laptop's integrated chip from the discrete card in a tower, and that is the
// difference this scene feels most, so ask the GPU for its own name.
export function probeRenderer(createCanvas = () => globalThis.document?.createElement('canvas')) {
  try {
    const canvas = createCanvas();
    const gl = canvas?.getContext('webgl2') ?? canvas?.getContext('webgl');
    if (!gl) return '';
    const name = gpuName(gl);
    // Release it at once: browsers allow only a handful of live contexts, and
    // the game still needs one of them.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch { return ''; }
}

// How many pixels the display would ask for at full density. A 4K panel is four
// 1080p frames, which is a bigger difference between two desktops than anything
// their processors report.
function displayPixels() {
  const screen = globalThis.screen;
  if (!screen?.width) return 0;
  const ratio = globalThis.devicePixelRatio || 1;
  return screen.width * screen.height * ratio * ratio;
}

// Phones, tablets and headsets. A coarse primary pointer also catches tablets
// that report themselves as desktops. A touchscreen laptop keeps a fine primary
// pointer and is tiered with the other laptops.
export function mobileDevice(hints = {}) {
  const nav = hints.navigator ?? globalThis.navigator ?? {};
  const coarsePointer = hints.coarsePointer ?? Boolean(globalThis.matchMedia?.('(pointer: coarse)').matches);
  return hints.mobile ?? (headsetBrowser(nav) || nav.userAgentData?.mobile === true || coarsePointer);
}
// The level a machine is rated for, from what the browser will tell us: where
// Auto starts, and as high as it goes. A little cautious, since starting too
// high stutters through the first corner, and High is there to be chosen.
// Desktops are tiered too, so a thin laptop with an integrated chip does not
// start where a tower with a discrete card does.
let probed;
const cardName = () => probed ??= probeRenderer();
export function detectLevel(hints = {}) {
  const nav = hints.navigator ?? globalThis.navigator ?? {};
  const mobile = mobileDevice(hints);
  const cores = hints.cores ?? nav.hardwareConcurrency ?? 0;
  // Safari reports no deviceMemory at all, so absent is treated as "unknown"
  // rather than "small"; getting it wrong costs a few seconds of adapting.
  const memory = hints.memory ?? nav.deviceMemory ?? 0;
  // Safari on an iPhone or an iPad says it has two cores and nothing of its
  // memory. Any that runs the game's WebGL 2 well enough to play is no Basic.
  if (mobile && /iPhone|iPad|iPod|Macintosh/.test(nav.userAgent ?? '')) return levelIndex('balanced');
  if (mobile) {
    if (cores >= 6 && (memory === 0 || memory >= 4)) return 1;
    if (cores >= 4 && memory !== 0 && memory < 2) return WORST;
    if (cores >= 4) return 2;
    return WORST;
  }
  const gpu = hints.gpu ?? cardName();
  if (SOFTWARE_RENDERER.test(gpu)) return WORST;
  // One step down per signal that this is not a machine built to draw.
  let steps = 0;
  if (INTEGRATED_RENDERER.test(gpu)) steps++;
  if (cores !== 0 && cores <= 4) steps++;
  if (memory !== 0 && memory <= 4) steps++;
  if ((hints.pixels ?? displayPixels()) >= 4e6 && !strongGpu(gpu)) steps++;
  return Math.min(steps, WORST);
}

export class Graphics {
  constructor({ storage = defaultStorage(), ambientOcclusion = null, detect = detectLevel, mobile = mobileDevice(), gpu = mobile ? '' : cardName() } = {}) {
    const stored = readStored(storage);
    this.storage = storage; this.mobile = mobile;
    this.listeners = new Set();
    this.detected = detect();
    this.mode = QUALITY_LEVELS.some(level => level.id === stored.mode) ? stored.mode : 'auto';
    // AO follows a saved true or false, the player's own choice, whatever the
    // hardware, and otherwise the rung's. Every save from when AO was opt-in
    // holds false, chosen or not: it is kept, since it might be a choice. (The
    // older preset defaults, null and softShading, are none.) `?ao=0` turns it
    // off for this visit, unsaved.
    this.aoChoice = typeof stored.ambientOcclusion === 'boolean' ? stored.ambientOcclusion : null;
    this.aoVisit = ambientOcclusion;
    // The player's effects (a place in EFFECTS), null for none (Auto)
    this.effectsChoice = EFFECTS[stored.effects] ? stored.effects : null;
    // (its own context names the card for good: see setGpu)
    this.dedicated = dedicatedGpu(gpu); this.headset = false;
    // The page's state while a headset is on (see setHeadset)
    this.page = null;
    this.densityOverride = Number.isFinite(stored.density) && stored.density >= MIN_DENSITY && stored.density <= 1 ? stored.density : null;
    // The player's view distance in meters, null for none (Auto). Saves from
    // when this was the fog's distance (a share of 310 m at most) hold none.
    this.viewChoice = stored.viewDistance !== null && VIEW_DISTANCES.includes(stored.viewDistance) ? stored.viewDistance : null;
    // The player's frame rate (frames a second, 0 for the display's own) and headset refresh rate, null for none (Auto)
    this.capChoice = validFrameRate(stored.frameCap) ? stored.frameCap : null;
    this.rateChoice = Number.isFinite(stored.headsetRate) && stored.headsetRate > 0 ? stored.headsetRate : null;
    // `every` is the display's refreshes a frame is shown for, `cap` the
    // frames a second that comes to (null at the display's own rate), and
    // `paceStep` the refreshes Auto has added to hold an even rate
    this.cap = null; this.display = null; this.every = 1;
    this.resetPace();
    // Rungs given up and not won back since, and the lowest one, from the last visit
    this.misses = Number.isInteger(stored.misses) && stored.misses > 0 ? Math.min(REST_RETRY_MOST, stored.misses) : 0;
    this.settled = Number.isInteger(stored.rung) ? stored.rung : 0;
    this.now = 0; this.missedAt = -Infinity; this.retryAt = this.misses ? REST_RETRY * 2 ** (this.misses - 1) : 0;
    Object.assign(this, this.begin());
    this.suspend(FIRST_SETTLE_MS);
  }

  get auto() { return this.mode === 'auto'; }
  get kind() { return this.mobile ? 'phone' : this.dedicated ? 'card' : 'computer'; }
  // Where the page starts: its rungs ([level, share of the resolution, soft
  // shading]), the one the machine is rated for, and nothing measured yet. A
  // pinned level has nothing to give up but the soft shading and the effects nobody chose.
  begin() {
    const ladder = this.auto ? LADDERS[this.kind].map(([id, scale, ao]) => [levelIndex(id), scale, ao])
      : [true, false].map(ao => [levelIndex(this.mode), 1, ao && this.dedicated && this.detected <= levelIndex('balanced')]);
    const rated = this.auto ? Math.max(0, ladder.findIndex(([level]) => level >= this.detected)) : 0;
    const rung = this.misses >= FAILED ? Math.min(ladder.length - 1, Math.max(rated, this.settled)) : rated;
    return { ladder, rated, rung, ceiling: 0, target: 60, allow: LATE_SLOW, cascade: null, trimmed: undefined, trial: null };
  }
  get level() { return this.ladder[this.rung][0]; }
  get levelId() { return QUALITY_LEVELS[this.level].id; }
  // The share of each eye's framebuffer drawn
  get xrScale() { return this.headset ? this.ladder[this.rung][1] : 1; }
  get ambientOcclusion() { return this.aoVisit ?? this.aoChoice ?? (this.page ?? this).ladder[(this.page ?? this).rung][2]; }
  get effects() {
    if (this.headset) return 0;
    const [level, , ao] = this.ladder[this.rung], { effects } = QUALITY_LEVELS[level];
    return this.effectsChoice ?? (this.dedicated ? ao && effects ? 2 : effects : level === 0 ? 1 : 0);
  }
  get settings() {
    const level = QUALITY_LEVELS[this.level];
    return { ...level, ...this.shadows, chunks: this.chunks, density: this.densityOverride ?? level.density, scale: this.headset ? 1 : this.ladder[this.rung][1],
      budget: { ...PIXEL_BUDGETS[level.id], ...(this.dedicated && level.id === 'high' ? { pixels: DEDICATED_PIXELS } : {}) },
      customDensity: this.densityOverride !== null, ambientOcclusion: this.ambientOcclusion, effects: this.effects, effectsChoice: this.effectsChoice, viewDistance: this.viewDistance, viewChoice: this.viewChoice };
  }
  // How many cells of furnished blocks (see MOBILE_CHUNKS)
  get chunks() {
    const level = QUALITY_LEVELS[this.level];
    // (a standalone headset whose browser does not say it is one counts once it is in VR, as for its view and shadows)
    return (this.mobile || (this.headset && !this.dedicated)) && level.id !== 'high' ? MOBILE_CHUNKS : level.chunks;
  }
  // How far the city is drawn (m): the player's choice, else the level's,
  // nearer on a phone and nearer still in a standalone headset.
  get viewDistance() {
    if (this.viewChoice !== null) return this.viewChoice;
    const view = QUALITY_LEVELS[this.level].view;
    if (this.headset && !this.dedicated) return Math.min(view, HEADSET_VIEW);
    return this.mobile ? Math.min(view, MOBILE_VIEW) : view;
  }
  // The level's shadow, sharpened on a dedicated card, lightened in a headset
  // (see HEADSET_SHADOWS): never more than the level's own. Below High a phone
  // keeps only the big casters. Shadows a texel or two wide don't show on a phone
  // screen, and at Balanced most of the shadow pass was window trim and people.
  get shadows() {
    const level = QUALITY_LEVELS[this.level];
    let { shadowMap, shadowDistance, shadowDetail } = this.dedicated && level.id === 'high' ? { ...level, ...DEDICATED_HIGH_SHADOWS } : level;
    if (this.mobile && level.id !== 'high') shadowDetail = false;
    if (this.headset) {
      const cap = HEADSET_SHADOWS[this.dedicated ? 'dedicated' : 'standalone'];
      shadowMap = Math.min(shadowMap, cap.shadowMap); shadowDistance = Math.min(shadowDistance, cap.shadowDistance);
      shadowDetail &&= cap.shadowDetail;
    }
    return { shadowMap, shadowDistance, shadowDetail };
  }
  // Whether this page draws puddles, patches of snow, cloud shadows and
  // mirrored housefronts (see surface/plain.js). They cost a weak graphics
  // chip half as much again as the plain ones, so it goes by the card, High,
  // or effects asked for, whose reflections are part of it. Never in a
  // headset's own browser, which draws it all twice.
  get surfaceDetail() { return (this.dedicated || this.level === 0 || this.effectsChoice > 0) && !headsetBrowser(); }
  // Antialiasing belongs to the WebGL context, which cannot be reconfigured
  // without rebuilding it, so it follows the level this page started on.
  get antialias() { return QUALITY_LEVELS[this.level].antialias; }

  onChange(listener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  // `reason` is 'auto' when the controller decided on its own, so the game can
  // say so rather than letting the picture change without explanation.
  announce(reason) { for (const listener of this.listeners) listener(this.settings, reason, this); }

  // AO is saved as the player's choice (null for none), never the default.
  save() {
    const page = this.page ?? this;
    writeStored(this.storage, { mode: this.mode, rung: page.rung, misses: this.misses, density: this.densityOverride, ambientOcclusion: this.aoChoice, effects: this.effectsChoice,
      frameCap: this.capChoice, headsetRate: this.rateChoice, viewDistance: this.viewChoice });
  }

  // The card drawing the game, as its own context names it (see gpuName): made
  // after the level is chosen, since the level decides its antialiasing. A card
  // of its own (see dedicatedGpu) has a ladder of its own, the only one with
  // soft shading. Call it before the first frame.
  setGpu(name) {
    if (dedicatedGpu(name) === this.dedicated) return;
    this.dedicated = !this.dedicated;
    Object.assign(this, this.begin());
  }

  // A headset session starts or ends. In a headset, shadows follow HEADSET_SHADOWS
  // and quality follows HEADSET_LADDERS, measured against the headset's refresh
  // rate. The page's rung and controller state come back when it ends, and
  // nothing the headset's ladder decides is saved.
  setHeadset(presenting, { frameRate, scalable = true } = {}) {
    if (presenting === this.headset) return;
    this.headset = presenting;
    if (presenting) {
      const { ladder, rated, rung, ceiling, target, allow, cascade, trimmed, trial } = this;
      this.page = { ladder, rated, rung, ceiling, target, allow, cascade, trimmed, trial };
      this.target = frameRate || 72; this.scalable = scalable;
      this.climbHeadset();
    } else { Object.assign(this, this.page); this.page = null; }
    this.suspend();
    this.announce('headset');
  }
  // The headset's refresh rate, once known or changed. The ladder may climb
  // again at a new rate.
  setHeadsetRate(frameRate) {
    if (!this.headset || !frameRate || frameRate === this.target) return;
    this.target = frameRate; this.ceiling = 0; this.cascade = null; this.suspend();
  }
  // The rate to ask a headset for: the player's, else HEADSET_RATE
  get headsetRate() { return this.rateChoice ?? HEADSET_RATE; }
  chooseHeadsetRate(rate) {
    this.rateChoice = rate;
    this.save();
    this.announce('headset-rate');
  }
  // How many of the display's refreshes the page shows a frame for (see
  // FramePacer). `display` is the measured refresh rate, if known yet. A
  // chosen rate is the nearest the display shows evenly at or under it: 144
  // on a 240 Hz display is 120. Without a choice, a card of its own draws
  // every refresh while it can keep that up (see judgePace), and a machine
  // without one (phones, tablets, built-in graphics) an even share of a fast
  // display near 60: 60 on 120 Hz, 72 on 144. A 90 Hz display is left alone,
  // since half of it is 45.
  pace(display) {
    const measured = display !== this.display;
    if (measured) this.readDisplay(display);
    let every = 1;
    if (display && this.capChoice !== null) every = refreshesFor(this.capChoice, display);
    else if (display) every = this.autoRefreshes(display) + this.paceStep;
    const changed = every !== this.every;
    // (a new share of the display is a new thing to measure: the display's rate read again is not)
    if (changed) { this.every = every; this.suspend(); }
    this.cap = every > 1 ? display / every : null;
    if (changed || measured) this.announce('frame-cap');
    return every;
  }
  // The display's rate read anew. Auto keeps the frames a second it had
  // settled on, as the nearest whole share of the new reading, and its wait
  // before it tries faster. A page too slow for its display reads as a
  // slower display until it skips refreshes, and then as the display it is:
  // starting again from every refresh at each new reading went round in
  // circles (100 changes in three minutes on a 240 Hz display with 10 ms
  // frames, the review's model).
  readDisplay(display) {
    const was = this.display, every = was ? this.autoRefreshes(was) + this.paceStep : 0;
    this.display = display;
    if (!was || !display || this.capChoice !== null) return this.resetPace();
    const base = this.autoRefreshes(display);
    let step = Math.max(0, Math.round(display * every / was) - base);
    while (step > 0 && display / (base + step) < PACE_FLOOR) step--;
    this.paceStep = step; this.paceTrial = 0; this.lateRun = 0; this.clearRun = 0;
  }
  autoRefreshes(display) {
    let every = 1;
    if (!this.dedicated) for (let n = 2; display / n >= PACE_FLOOR; n++) if (Math.abs(display / n - 60) < Math.abs(display / every - 60) || every === 1) every = n;
    return every;
  }
  // The frames a second being drawn, once the display's rate is known
  get frameRate() { return this.display ? this.display / this.every : null; }
  // null for Auto, 0 for the display's own rate, else frames a second
  chooseFrameRate(fps) {
    if (fps !== null && !validFrameRate(fps)) return false;
    this.capChoice = fps;
    this.resetPace();
    this.suspend();
    this.save();
    this.announce('frame-cap');
    return true;
  }
  // Auto's frame rate starts again from the display's own: a new display, a
  // new choice, or a change to what a frame costs
  resetPace() { this.paceStep = 0; this.paceRetry = PACE_RETRY; this.paceAfter = 0; this.paceTrial = 0; this.lateRun = 0; this.clearRun = 0; }
  // One window of frames in Auto: `late` of them missed their refresh and
  // `heavy` took longer on the page's own thread than the next faster rate
  // has room for. Too many late twice running (once, while a faster rate is
  // being tried) gives up a share of the display's rate, down to PACE_FLOOR.
  // The faster rate is tried again when the work would fit and it has been
  // long enough since it last failed. Only the work on this thread is known:
  // a graphics card that can't keep up shows only as late frames, which is
  // what the try finds out.
  judgePace(late, heavy, frames, timestamp, fps = Infinity) {
    if (this.capChoice !== null || !this.display || this.headset || !frames) return false;
    const every = this.autoRefreshes(this.display) + this.paceStep;
    if (late / frames > lateLimit(1000 / this.display) && fps <= this.display / (every + PACE_NEAR)) {
      this.clearRun = 0;
      if (++this.lateRun < (this.paceTrial ? 1 : PACE_LATE)) return false;
      if (!this.paceTrial && this.trim()) return true;
      if (this.display / (every + 1) < PACE_FLOOR) return false;
      if (this.paceTrial) this.paceRetry = Math.min(PACE_RETRY_MOST, this.paceRetry * 2);
      this.paceStep++; this.paceTrial = 0; this.lateRun = 0; this.paceAfter = timestamp + this.paceRetry;
      return true;
    }
    this.lateRun = 0;
    if (this.paceTrial && --this.paceTrial === 0) this.paceRetry = PACE_RETRY;
    if (!this.paceStep || this.paceTrial) return false;
    this.clearRun = heavy / frames <= WORK_MISSES ? this.clearRun + 1 : 0;
    if (this.clearRun < PACE_CLEAR || timestamp < this.paceAfter) return false;
    this.paceStep--; this.paceTrial = PACE_TRIAL; this.clearRun = 0;
    return true;
  }
  // Before Auto shows every frame for another refresh, it gives up resolution,
  // where that is all the next rung takes: a card short of pixels keeps its
  // frame rate. It comes back if that is not enough, and is tried once. (Nearer
  // 60 frames a second than this the level's own rules apply: see judge.)
  trim() {
    const tried = this.trimmed, next = this.beside(1);
    if (tried === undefined && this.auto && this.display / this.every > TRIM_ABOVE && next !== null && this.ladder[next][0] === this.level && this.ladder[next][2] === this.ladder[this.rung][2]) {
      this.trimmed = { rung: this.rung };
      this.miss();
      return this.move(next);
    }
    this.trimmed = null;
    if (tried && this.rung === tried.rung + 1) { this.misses = Math.max(0, this.misses - 1); this.move(tried.rung); }
    return false;
  }
  // Start on the headset's ladder at the page's level or below. A standalone
  // headset starts one rung below the top and climbs from there.
  climbHeadset() {
    const { ladder, rung } = this.page, level = ladder[rung][0];
    let rungs = !this.auto ? HEADSET_SCALES.map(scale => [level, scale])
      : HEADSET_LADDERS[this.dedicated ? 'dedicated' : 'standalone'].map(([id, scale]) => [levelIndex(id), scale]);
    // Without viewport scaling each level is one rung at full scale
    if (!this.scalable) rungs = rungs.filter(([level], i) => rungs.findIndex(([other]) => other === level) === i).map(([level]) => [level, 1]);
    const below = rungs.findIndex(([each]) => each >= level);
    this.ladder = rungs; this.ceiling = 0; this.cascade = null;
    // (a pinned level without viewport scaling is a ladder of one rung)
    this.rung = Math.min(rungs.length - 1, Math.max(this.dedicated ? 0 : 1, below === -1 ? rungs.length - 1 : below));
  }

  // What a rung draws, with the player's own choices over it
  drawn(rung) {
    const [level, scale, ao] = this.ladder[rung];
    return this.headset ? `${level} ${scale}` : `${level} ${this.densityOverride === null ? scale : 1} ${this.aoVisit ?? this.aoChoice ?? ao} ${this.effectsChoice ?? ao}`;
  }
  // The nearest rung down (1) or up (-1) that would change the picture, or null
  beside(step) {
    for (let rung = this.rung + step; this.ladder[rung]; rung += step) if (this.drawn(rung) !== this.drawn(this.rung)) return rung;
    return null;
  }
  // `reason` is 'auto' for a change that shows, and 'resolution' for one of nothing else
  move(rung, reason = null) {
    const [level, , ao] = this.ladder[this.rung], was = this.ambientOcclusion;
    this.rung = rung;
    this.relaxPace(); this.suspend();
    if (!this.headset) this.save();
    this.announce(this.headset ? 'headset' : reason ?? (level !== this.level || was !== this.ambientOcclusion ? 'auto' : 'resolution'));
    return true;
  }

  setMode(mode) {
    const index = levelIndex(mode);
    if (mode !== 'auto' && index === -1) return false;
    // A fresh choice clears what was learned and the density override. The AO
    // choice stays as the player left it. In a headset this is the page's
    // state, and the headset's ladder starts again from the choice.
    this.mode = mode; this.densityOverride = null; this.misses = 0; this.settled = 0; this.retryAt = 0;
    const state = this.begin();
    if (this.headset) { this.page = state; this.climbHeadset(); } else Object.assign(this, state);
    this.relaxPace(); this.suspend();
    this.save();
    this.announce('mode');
    return true;
  }

  setDensity(density) {
    if (!Number.isFinite(density)) return false;
    // Keep an explicit choice even if Auto later changes the underlying level.
    this.densityOverride = Math.max(MIN_DENSITY, Math.min(1, density));
    this.relaxPace(); this.suspend();
    this.save();
    this.announce('density');
    return true;
  }

  // (a new distance is another amount to draw: measure again from here)
  chooseViewDistance(distance) {
    if (!VIEW_DISTANCES.includes(distance)) return false;
    this.viewChoice = distance;
    this.relaxPace(); this.suspend();
    this.save();
    this.announce('view');
    return true;
  }

  // How much of the effects (a place in EFFECTS), null for Auto
  chooseEffects(effects) {
    if (effects !== null && !EFFECTS[effects]) return false;
    this.effectsChoice = effects;
    this.relaxPace(); this.suspend();
    this.save();
    this.announce('effects');
    return true;
  }

  // The player's own choice from here on, over the default and `?ao=0` alike.
  toggleAmbientOcclusion() {
    const enabled = !this.ambientOcclusion;
    this.aoChoice = enabled; this.aoVisit = null;
    this.relaxPace(); this.suspend();
    this.save();
    this.announce('ambient-occlusion');
    return enabled;
  }
  // AO could not load (see AmbientOcclusion.prepare), so it is off for this
  // visit and the settings say so. The saved choice stays: the next visit, or
  // switching it on again, tries again.
  failAmbientOcclusion() {
    if (!this.ambientOcclusion) return false;
    this.aoVisit = false;
    this.announce('ambient-occlusion-failed');
    return true;
  }

  // Pause measuring: after a change, and whenever the drive is not running.
  suspend(settle = SETTLE_MS) {
    this.settle = settle; this.startedAt = null; this.windowStart = null;
    this.frames = 0; this.slow = 0; this.fast = 0; this.lateFrames = 0; this.heavyFrames = 0;
  }
  // What a frame costs has changed (a level, the view, the resolution): a
  // faster rate Auto had given up may be tried without the wait
  relaxPace() { this.paceAfter = 0; this.paceRetry = PACE_RETRY; }

  // One sample per displayed frame. `active` is false while paused, hidden or
  // changing route, when frame times say nothing about how the scene performs.
  // A pinned level gives up nothing but AO that is only the default, and
  // Auto's frame rate follows what the display is shown (see judgePace): `late` is whether the frame before
  // this one missed its refresh, `work` the ms it took on the page's thread.
  sample(timestamp, active, late = false, work = 0) {
    this.now = timestamp;
    const quality = this.headset || this.beside(1) !== null || Boolean(this.cascade);
    const paced = !this.headset && this.capChoice === null && Boolean(this.display);
    if (!quality && !paced) return false;
    if (!active) { this.startedAt = null; this.windowStart = null; this.frames = 0; this.lateFrames = 0; this.heavyFrames = 0; return false; }
    this.startedAt ??= timestamp;
    if (timestamp - this.startedAt < this.settle) return false;
    if (this.windowStart === null) { this.windowStart = timestamp; this.frames = 0; this.lateFrames = 0; this.heavyFrames = 0; return false; }
    this.frames++;
    if (late) this.lateFrames++;
    if (paced && this.every > 1 && work > WORK_FITS * (this.every - 1) * 1000 / this.display) this.heavyFrames++;
    const elapsed = timestamp - this.windowStart;
    if (elapsed < WINDOW_MS) return false;
    const fps = this.frames * 1000 / elapsed, frames = this.frames, lateFrames = this.lateFrames, heavy = this.heavyFrames;
    this.windowStart = timestamp; this.frames = 0; this.lateFrames = 0; this.heavyFrames = 0;
    this.fps = fps;
    // (a new rate is a new measure: the level is judged from the next window)
    if (paced && this.judgePace(lateFrames, heavy, frames, timestamp, fps)) return true;
    return quality ? this.judge(fps, this.display && this.every * 1000 / this.display > LATE_SEEN ? lateFrames / frames : 0) : false;
  }

  // Two slow windows give up a rung. One that buys nothing twice over means
  // something other than the scene sets the pace (a capped display, a busy
  // processor, a throttled browser), so the last rung worth having comes back
  // and what it reaches is good enough from then on.
  judge(fps, late = 0) {
    // (a cap under the target is the target: 30 fps held is not slow)
    const target = Math.min(this.target, this.headset ? Infinity : this.cap ?? Infinity);
    if (fps < target * SLOW || late > this.allow) {
      this.fast = 0;
      if (++this.slow < SLOW_WINDOWS) return false;
      this.slow = 0;
      return this.giveUp(fps, late);
    }
    this.slow = 0;
    if (fps < target * FAST) { this.fast = 0; this.cascade = null; return false; }
    this.cascade = null;
    // (a rung won back behind a menu has held)
    if (this.trial !== null && this.now > this.trial + REST_RETRY) { this.trial = null; this.misses = Math.max(0, this.misses - 1); this.save(); }
    // Only a headset climbs as it goes: its rungs are mostly shares of the
    // framebuffer, and it never goes back above one that was too slow.
    if (!this.headset || ++this.fast < FAST_WINDOWS || this.rung <= this.ceiling) return false;
    this.fast = 0;
    return this.move(this.rung - 1);
  }
  giveUp(fps, late = 0) {
    let next = this.beside(1);
    if (this.cascade) {
      // A step that worked is what the next is judged against, not the rate
      // before it: a big early saving must not excuse later ones that save nothing.
      if (fps >= this.cascade.fps * WORTHWHILE || late < this.cascade.late / 2) this.cascade = { ...this.cascade, rung: this.rung, fps, late, failures: 0 };
      // (a level among them: resolution and effects are nothing to a busy processor)
      else if (++this.cascade.failures >= GIVE_UP_AFTER && this.level !== this.ladder[this.cascade.rung][0] || next === null) next = null;
    }
    if (next !== null) {
      if (!this.cascade) { this.cascade = { from: this.rung, rung: this.rung, fps, late, failures: 0 }; if (!this.headset) this.miss(); }
      this.ceiling = next;
      return this.move(next);
    }
    // Out of rungs, or they bought nothing. With no rate chosen a headset
    // drops to HEADSET_FALLBACK_RATE (see setHeadsetRate) and tries again there.
    if (this.headset && this.rateChoice === null && this.lowerHeadsetRate?.()) { this.cascade = null; this.suspend(); return true; }
    const { rung = this.rung, from = null } = this.cascade ?? {};
    this.cascade = null; this.target = Math.max(24, fps); this.allow = Math.max(this.allow, late * 1.5); this.ceiling = rung;
    if (rung === from && !this.headset) this.misses = Math.max(0, this.misses - 1);
    return rung !== this.rung && this.move(rung);
  }
  // A rung is given up: how long before a menu may try it again
  // (several given up in a row are one slow spell)
  miss() {
    if (this.now - this.missedAt > SPELL) this.misses = Math.min(REST_RETRY_MOST, this.misses + 1);
    this.missedAt = this.now; this.trial = null;
    this.retryAt = this.now + REST_RETRY * 2 ** Math.max(0, this.misses - 1);
  }
  // The drive has stopped at a menu, where a change of picture is not seen
  // happening: one rung given up a while ago is tried again.
  rest(timestamp) {
    const up = this.headset || timestamp < this.retryAt ? null : this.beside(-1);
    if (up === null || up < this.rated) return false;
    this.target = 60; this.allow = LATE_SLOW; this.cascade = null; this.trimmed = undefined; this.trial = timestamp;
    return this.move(up, 'rest');
  }
}
