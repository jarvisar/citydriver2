import * as THREE from 'three';
import { shadowBounds, shadowBoundsAround, shadowLift } from './shadows.js';
import { ShadowCache } from './shadow-cache.js';
import { stabilizeShadowFiltering, rendererPrograms, precompileShadowPrograms, installPlayerFog, createFrameCopy } from './rendering-compat.js';
import { PlayerFog, fitFogDistance } from './player-fog.js';
import { CAMERA_VIEWS, CAMERA_ZOOM_MIN, OVERHEAD_ZOOM_MIN, OVERHEAD_ZOOM_MAX, CameraPreferences } from './camera-preferences.js';
import { Gaze } from './camera-gaze.js';
import { Handoff, ThirdPersonCamera } from './third-person-camera.js';
import { FirstPersonCamera } from './first-person-camera.js';
import { CameraTransition } from './camera-transition.js';
import { AmbientOcclusion } from './ambient-occlusion.js';
import { CarSilhouette } from './car-silhouette.js';
import { Effects } from './effects/effects.js';
import { SkyClouds } from './sky-clouds.js';
import { Graphics, drawingPixelRatio, gpuName, HEADSET_FALLBACK_RATE } from './graphics.js';
import { XRCameraRig } from './xr-camera.js';
import { stillState } from './world/city-weather.js';
import { POLE } from './world/city-time.js';
import { groundWeather } from './surface/ground-weather.js';
import { setSurfaceDetail, sunGlint } from './surface/shading.js';
export { fitFogDistance } from './player-fog.js';

// A slight turn of the lens, jittering a few times a second, that grows with
// the square of how shaken the car is (0 to 1): under a degree even for the
// hardest crash, and a knock barely stirs it. Keep it subtle. Two sines to
// each axis never quite repeat.
export function shakeCamera(camera, trauma, time, scale = 1) {
  const shake = trauma * trauma * scale;
  if (shake < 1e-4) return;
  const wobble = (a, b) => Math.sin(time * a) * .6 + Math.sin(time * b + a) * .4;
  camera.rotateY(.009 * shake * wobble(31, 47)); camera.rotateX(.007 * shake * wobble(37, 23)); camera.rotateZ(.0125 * shake * wobble(29, 41));
  camera.updateMatrixWorld();
}

export function createRendering(canvas, graphics = new Graphics(), { showCarSilhouette = () => true, beforeDraw = () => {} } = {}) {
  stabilizeShadowFiltering();
  // Multisampling belongs to the context and cannot be changed later, so the
  // level this page starts on decides it. The stencil lets demolition's red
  // residents show through props but not buildings (see createWalkerAlert).
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: graphics.antialias, stencil: true, powerPreference: 'high-performance' });
  // (reading every program's log back held loading up by a tenth of a second)
  renderer.debug.checkShaderErrors = Boolean(import.meta.env?.DEV);
  const programs = rendererPrograms(renderer);
  const fogMaterials = installPlayerFog(renderer);
  // Whether soft shading is on by default depends on the card drawing the game.
  graphics.setGpu(gpuName(renderer.getContext()));
  // (and so does the surfaces' shader, chosen once: see setSurfaceDetail)
  setSurfaceDetail(graphics.surfaceDetail);
  let canvasWidth, canvasHeight, pixelRatio;
  // The canvas fills the page's own box (#app, fixed to the window), the same
  // box the HUD is laid out in, so the scene and the panels always agree. The
  // window's size can disagree with it: in Android Chrome's fullscreen,
  // viewport units came out a toolbar taller than the screen.
  // (measured once a resize: asked every frame while a view's height eases,
  // it made the browser lay the page out again in each of them)
  // (to a fraction of a pixel, which clientWidth rounds off: see resizeCanvas)
  let box = null;
  const viewSize = () => { if (!box) { const { width, height } = canvas.getBoundingClientRect(); box = { width: width || window.innerWidth, height: height || window.innerHeight }; } return box; };
  function resizeCanvas() {
    if (renderer.xr.isPresenting) return;
    const { width, height } = viewSize(), ratio = drawingPixelRatio(graphics.settings, window.devicePixelRatio, width, height);
    if (width === canvasWidth && height === canvasHeight && ratio === pixelRatio) return;
    // Update size and density together: setPixelRatio followed by setSize allocates twice.
    // Three rounds down. At a display scale like 125% that left the buffer a
    // pixel short of the box, and the browser stretched the whole picture to fit.
    const whole = length => (Math.round(length * ratio) + .01) / ratio;
    renderer.setDrawingBufferSize(whole(width), whole(height), ratio);
    canvasWidth = width; canvasHeight = height; pixelRatio = ratio;
  }
  resizeCanvas();
  // Frame times only describe the scene while it is actually drawing it.
  const recordFrame = (timestamp, active, late, work) => graphics.sample(timestamp, active, late, work);
  document.addEventListener('visibilitychange', () => graphics.suspend());
  window.addEventListener('blur', () => graphics.suspend());
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .94;
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#b8dfe0');
  // The scene root never moves. Let static city transforms stay cached while
  // vehicles, cameras and streamed blocks update their own dirty matrices.
  scene.matrixAutoUpdate = false;
  const carSilhouette = new CarSilhouette(scene);
  const drivingFog = fogMaterials ? new PlayerFog('#c2e2db') : new THREE.Fog('#c2e2db', 100, 205);
  const clouds = new SkyClouds(scene, drivingFog.isPlayerFog ? drivingFog : null);
  // The overhead views have no fog to see, but draw with the same one pushed
  // out of reach (to OUT_OF_REACH m). Three keys every program on whether the
  // scene has fog: without one the title compiled a second copy of every
  // program, and changing which fog it has makes every material look its
  // program up again.
  const OUT_OF_REACH = 3e4;
  const sky = new THREE.HemisphereLight('#e4f2f5', '#617149', 1.45); scene.add(sky);
  const sun = new THREE.DirectionalLight('#fff1db', 2.5); sun.castShadow = true;
  // (each fit sets the shadow camera's extent and depth, and the biases that
  // go with its texels: see shadows.js)
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 650;
  // (the map's rows along the sky's pole, round which the sun turns: its texels keep nearly still as it does)
  sun.shadow.camera.up.copy(POLE);
  scene.add(sun); scene.add(sun.target);
  // Whatever can leave out whole groups of meshes (the city's chunks) does so
  // here, inside every render of the scene: after its matrices are updated and
  // before the camera's and the sun's passes walk it, with both their frustums.
  const cullers = new Set();
  scene.onBeforeRender = (renderer, scene, camera) => {
    // (not in a pass that draws the scene again in one material, the soft
    // shading's depth: it follows a render through the same lens, and a
    // culler showing a mesh again would undo what that pass hides: only what
    // was shown for the sun alone goes again)
    if (scene.overrideMaterial) { shadowCache.statics.showUnseen(false); return; }
    if (!cullers.size) return;
    sun.shadow.updateMatrices(sun);
    const shadow = renderer.shadowMap.enabled && renderer.shadowMap.autoUpdate && sun.castShadow ? sun.shadow.getFrustum() : null;
    for (const cull of cullers) cull(camera, shadow, scene.fog);
  };
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1200);
  const touchScreen = window.matchMedia('(any-pointer: coarse)');
  const cameraPreferences = new CameraPreferences(undefined, { height: touchScreen.matches ? .6 : 1 });
  // The chase camera and the player's eyes look where the player has turned them (see Gaze)
  const gaze = new Gaze(), thirdPerson = new ThirdPersonCamera(gaze), firstPerson = new FirstPersonCamera(gaze);
  gaze.auto = cameraPreferences.autoCenter; cameraPreferences.onChange(() => { gaze.auto = cameraPreferences.autoCenter; });
  const cameraTransition = new CameraTransition(), subjectBounds = new THREE.Box3();
  let cameraMode = null, headsetCamera = false;
  let followedCar;
  // A crash shakes the chase and driver's views: never a headset's, nor for
  // anyone who prefers reduced motion.
  const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  thirdPerson.calm = reducedMotion;
  let shakeTime = 0;
  const vrCamera = new XRCameraRig();
  scene.add(vrCamera.rig);
  renderer.xr.cameraAutoUpdate = false;
  renderer.xr.addEventListener('sessionend', () => { graphics.suspend(); resizeCanvas(); });
  // The finished picture's color and depth, for soft shading and the effects
  const frame = createFrameCopy(renderer), effects = new Effects(renderer, frame, sun, { reducedMotion });
  const ambientOcclusion = new AmbientOcclusion(renderer, scene, camera, { frame,
    onReady: () => { if (!document.hidden && !renderer.xr.isPresenting) { warmAmbientOcclusion(); render(); } },
    onFail: () => graphics.failAmbientOcclusion(),
  });
  // The overhead views draw through an orthographic lens, the chase and
  // first-person views through a perspective one. N8AO builds its shaders for
  // one kind of lens at a time. So AO is drawn the other way once as it loads,
  // and the render after it covers this frame. Otherwise the first frame after
  // the title compiled them (150 ms on an RTX 4080, more without the browser's
  // shader cache).
  const warmLens = new THREE.PerspectiveCamera(), warmOffset = new THREE.Vector3(-8, 4, -8);
  function warmAmbientOcclusion() {
    if (!followedCar) return;
    const fog = scene.fog;
    let lens = camera;
    if (activeCamera().isOrthographicCamera) {
      // (a chase view from beside the car, so the culling keeps the streets round it)
      lens = warmLens.copy(thirdPerson.camera);
      lens.position.copy(followedCar.position).add(warmOffset); lens.lookAt(followedCar.position); lens.updateMatrixWorld();
      if (drivingFog.isPlayerFog) drivingFog.origin.copy(followedCar.position);
    }
    try {
      scene.fog = drivingFog;
      ambientOcclusion.render(lens);
      programs.warm();
    } finally { scene.fog = fog; }
  }
  const target = new THREE.Vector3(), head = new THREE.Vector3();
  const SUN_FAR = 280, sunOffset = new THREE.Vector3(-110, 240, 100);
  // The sun follows the view, and its shadow keeps what never moves between
  // fits (see ShadowCache: it needs the haze's uniforms for its fade). The
  // fit sets the shadow's biases too (see shadows.js). In a headset the fit
  // is round the head, in render.
  const shadowCache = new ShadowCache(renderer, scene, sun, { toSun: sunOffset, enabled: Boolean(fogMaterials), still: graphics.mobile ? .3 : undefined,
    place() { sun.position.copy(target).add(sunOffset); sun.target.position.copy(target); } });
  // Resolution, the sun shadow's size and reach, and the AO budget follow the
  // quality level; whether AO is on at all is the player's choice, else the
  // device's default.
  let shadowDistance;
  function applyQuality(settings) {
    ambientOcclusion.enabled = settings.ambientOcclusion;
    ambientOcclusion.setQuality(settings.aoQuality);
    effects.setLevel(settings.effects);
    shadowCache.setMapSize(settings.shadowMap);
    shadowDistance = settings.shadowDistance;
    resizeCanvas();
    if (settings.ambientOcclusion || settings.effects) frame.prove(); else frame.release();
  }
  applyQuality(graphics.settings);
  graphics.onChange(applyQuality);
  // (the overhead views glide from one body to the next too, getting in or out)
  const overhead = new Handoff();
  const cameraOffset = new THREE.Vector3(-220, 245, 260);
  let fitLens = camera, lift = 0;
  const measureLens = bounds => shadowBounds(fitLens, sun, 0, shadowDistance + lift, bounds), measureHead = bounds => shadowBoundsAround(head, sun, shadowDistance, bounds);
  function fitShadow(lens, origin) {
    if (renderer.xr.isPresenting) return;
    const { x, y, z } = lens.position;
    lift = lens.isPerspectiveCamera && thirdPerson.ground ? shadowLift(y - thirdPerson.ground(x, z), lift) : 0;
    fitLens = lens; shadowCache.fit(measureLens, origin);
  }
  const views = CAMERA_VIEWS;
  const seat = () => views[view].firstPerson ? firstPerson : views[view].thirdPerson ? thirdPerson : null;
  const perspectiveCamera = () => (seat() ?? thirdPerson).camera;
  const activeCamera = () => cameraTransition.active ? cameraTransition.camera : seat()?.camera ?? camera;
  // (the title looks down from nearer on a phone)
  const OVERHEAD = views[0].height;
  let initialized = false; let view = 0; let overheadZoom = touchScreen.matches ? .45 : 1; let viewHeight = OVERHEAD * overheadZoom; let previousOrigin = 0; const seenAt = new THREE.Vector3();
  // What the weather has of the haze (see CityWeather's state)
  const air = { visibility: 9500, mist: 0 };
  function updateFog() {
    // Overhead cameras turn distance fog into a wash across the top of the city.
    // Only perspective views need fog to conceal the distant streaming boundary.
    scene.fog = drivingFog;
    // Matching the sky exactly lets fully faded terrain disappear without a seam.
    scene.fog.color.copy(scene.background);
    if (drivingFog.isPlayerFog) {
      if (followedCar) drivingFog.origin.copy(followedCar.position);
      // (the weather's haze, drawn no further than the view distance: see PlayerFog)
      if (activeCamera().isPerspectiveCamera) drivingFog.setHaze(air.visibility, graphics.settings.viewDistance, air.mist);
      else drivingFog.clear(OUT_OF_REACH);
      drivingFog.update(renderer.outputColorSpace);
    } else if (!activeCamera().isPerspectiveCamera) { drivingFog.near = OUT_OF_REACH; drivingFog.far = 2 * OUT_OF_REACH; return; }
    else {
      drivingFog.far = 205; drivingFog.near = 100;
    }
    if (activeCamera().isPerspectiveCamera) fitFogDistance(activeCamera(), scene.fog);
  }
  function resize() {
    const { width, height } = viewSize();
    const aspect = width / height;
    // Portrait leaves a little more room ahead for the surrounding streets.
    const size = viewHeight * (aspect < 1 ? 1.12 : 1);
    camera.left = -size * aspect / 2; camera.right = size * aspect / 2; camera.top = size / 2; camera.bottom = -size / 2; camera.updateProjectionMatrix();
    thirdPerson.resize(aspect);
    firstPerson.resize(aspect);
    updateFog();
    if (initialized) fitShadow(activeCamera(), previousOrigin);
  }
  function update(car, dt, origin) {
    if (dt > 0) { shadowCache.speed = initialized ? Math.hypot(car.position.x - seenAt.x, car.position.z - origin - seenAt.z) / dt : 0; seenAt.copy(car.position).setZ(car.position.z - origin); }
    if (!initialized) overhead.reset();
    followedCar = car;
    previousOrigin = origin; initialized = true;
    // (someone on foot is seen from nearer: see Walker)
    const nextHeight = THREE.MathUtils.damp(viewHeight, OVERHEAD * overheadZoom * (car.userData.overheadScale ?? 1), 6, dt);
    if (Math.abs(nextHeight - viewHeight) > .01) { viewHeight = nextHeight; resize(); }
    // The car is already interpolated for this frame. Following that position
    // directly keeps it centered while driving, zooming and rebasing the world.
    target.copy(overhead.follow(car, car.position, dt));
    // A fixed azimuth and elevation keep the miniature city easy to read.
    camera.position.copy(target).add(cameraOffset); camera.lookAt(target);
    camera.userData.focusDistance = cameraOffset.length();
    if (views[view].thirdPerson || (cameraTransition.active && seat())) { thirdPerson.update(car, dt); target.copy(car.position); }
    if (views[view].firstPerson || (cameraTransition.active && seat())) { firstPerson.update(car, dt, renderer.xr.isPresenting || reducedMotion); target.copy(car.position); }
    if (cameraTransition.active) {
      cameraTransition.update(perspectiveCamera(), car, dt);
      if (cameraTransition.active) {
        const lens = cameraTransition.camera, eye = firstPerson.camera.position;
        thirdPerson.clampHeight(lens.position, thirdPerson.lid);
        // (only out of a building: getting out, their own car stands between, and it was a cut)
        if (thirdPerson.sight?.holds?.(lens.position, false)) lens.position.sub(eye).multiplyScalar(thirdPerson.sight(eye, lens.position)).add(eye);
        thirdPerson.clampHeight(lens.position, thirdPerson.lid);
        cameraTransition.fit();
        lens.updateMatrixWorld();
      }
    }
    shakeTime += dt;
    if ((views[view].thirdPerson || views[view].firstPerson) && !renderer.xr.isPresenting && !reducedMotion) shakeCamera(activeCamera(), car.userData.trauma ?? 0, shakeTime, views[view].firstPerson ? .6 : 1);
    updateFog();
    fitShadow(activeCamera(), origin);
  }
  // The box changes without a window resize too (entering fullscreen, the
  // toolbars settling after a turn), so it is watched itself.
  const onResize = () => { box = null; graphics.suspend(); resizeCanvas(); resize(); };
  // (a new reach shows at once, paused or not)
  graphics.onChange(() => { updateFog(); if (initialized) fitShadow(activeCamera(), previousOrigin); });
  window.addEventListener('resize', onResize); globalThis.ResizeObserver && new ResizeObserver(onResize).observe(canvas); resize();
  // A fair afternoon until the game applies the city's weather
  setWeather(stillState('clear', 17));
  // The hour's and the weather's light, sky and air (see cityState), as they
  // stand: whatever changes, changes gradually in the state itself.
  // `now`: shown at once, the sun's shadow too (a paused redraw)
  function setWeather(state, now = true) {
    if (!state) return;
    scene.background.copy(state.horizon);
    air.visibility = state.visibility; air.mist = state.mist;
    if (drivingFog.isPlayerFog) { drivingFog.away.copy(state.away); drivingFog.zenith.copy(state.zenith); drivingFog.glow.copy(state.glow); drivingFog.sun.copy(state.sunDirection); }
    clouds.setWeather(state);
    // (a strike lights the sky and the street, not the whole picture)
    sky.color.copy(state.skyColor); sky.groundColor.copy(state.groundColor); sky.intensity = state.skyLight + state.flash * 2.4;
    // One light is the sun by day and the moon by night (see cityState). It
    // stays on through the change, at no strength: a light more or fewer
    // would compile every lit program again.
    sun.color.copy(state.lightColor); sun.intensity = state.lightIntensity; sun.shadow.intensity = state.shadow;
    sunOffset.copy(state.lightDirection).multiplyScalar(SUN_FAR);
    // (no shadows to draw in the afterglow)
    renderer.shadowMap.autoUpdate = state.shadow > .004;
    if (now && initialized) fitShadow(activeCamera(), previousOrigin);
    renderer.toneMappingExposure = state.exposure;
    groundWeather.set(state.wetness, state.snowCover, state.rain, state.clock, state.windowGlow, state.wind); sunGlint.value = state.glint;
    effects.set(state);
    updateFog();
  }
  function draw(viewCamera, stereo = false) {
    beforeDraw(viewCamera);
    clouds.follow(viewCamera, previousOrigin, stereo);
    carSilhouette.update(followedCar, showCarSilhouette() && !stereo && viewCamera.isOrthographicCamera);
    // Hide the player's exterior for the whole first-person draw, including
    // shadows and AO. Restore it for other views and after render failures.
    // Leave the exterior visible until the gliding lens reaches the body, and
    // leave it out where a wall has pushed the chase camera right up to it.
    const lens = activeCamera(), within = margin => subjectBounds.setFromObject(followedCar).expandByScalar(margin).containsPoint(lens.position);
    const inside = followedCar && (cameraTransition.active ? within(.2) : views[view].firstPerson || (views[view].thirdPerson && lens.userData.inside && (followedCar.userData.leash || within(.1))));
    const car = inside ? followedCar : null;
    const visible = car?.visible;
    if (car) car.visible = false;
    try {
      // (the effects and soft shading are worked out for one eye)
      if (stereo) { effects.rest(); renderer.render(scene, viewCamera); }
      else { effects.subject = followedCar; effects.before(viewCamera); ambientOcclusion.render(viewCamera); effects.after(viewCamera); }
    } finally { if (car) car.visible = visible; }
    programs.retain();
  }
  function render(frame, beforeXRRender) {
    if (renderer.xr.isPresenting) {
      const pose = frame?.getViewerPose(renderer.xr.getReferenceSpace());
      // Ask each eye for its rung's share of the framebuffer (Graphics.xrScale).
      // It applies from the next frame.
      if (pose) for (const eye of pose.views) eye.requestViewportScale?.(graphics.xrScale);
      vrCamera.update(activeCamera(), pose);
      fitFogDistance(vrCamera.camera, scene.fog, vrCamera.head);
      renderer.xr.updateCamera(vrCamera.camera);
      beforeXRRender?.();
      if (!renderer.xr.isPresenting) { draw(activeCamera()); return; }
      // The head can turn anywhere between frames: its shadows reach all round it.
      head.setFromMatrixPosition(vrCamera.camera.matrixWorld); shadowCache.fit(measureHead, previousOrigin);
      // The AO compositor is a monoscopic screen pass. Render the scene
      // directly so Three.js draws both headset eyes with their own lenses.
      draw(vrCamera.camera, true);
    } else draw(activeCamera());
  }
  // Every view draws with fog in its programs (see OUT_OF_REACH), so the
  // scene is compiled once. Warm-up objects stand in for materials that are not on
  // screen yet. Otherwise the first river or fare stalls the drive while the
  // browser compiles shaders, which phones feel the most.
  function precompile(warmupObjects = []) {
    const warmup = new THREE.Group(), fog = scene.fog, lens = activeCamera(), pending = [];
    for (const object of [...warmupObjects, carSilhouette.warmup]) warmup.add(object);
    const parallel = renderer.extensions.has('KHR_parallel_shader_compile'), showSky = clouds.reveal();
    try {
      scene.fog = drivingFog;
      for (const target of [scene, warmup]) {
        fogMaterials?.prepare(target);
        if (parallel) pending.push(renderer.compileAsync(target, lens, scene));
        else renderer.compile(target, lens, scene);
      }
    } finally { scene.fog = fog; showSky(); }
    effects.compile();
    // (the static casters too, which three's own pass leaves to the shadow cache)
    shadowCache.statics.drawing = true;
    try { precompileShadowPrograms(renderer, scene, [scene, warmup], lens); } finally { shadowCache.statics.drawing = false; }
    // Upload textures now too. Otherwise the 4096 px sign atlas and its mipmaps
    // upload in the first frame that shows a sign.
    const textures = new Set();
    for (const target of [scene, warmup]) target.traverse(object => { for (const material of [object.material].flat()) if (material?.map) textures.add(material.map); });
    for (const texture of textures) renderer.initTexture(texture);
    // A program's first draw also reads back its uniforms and info log. Do
    // that now, behind the loading screen.
    return Promise.all(pending).then(() => {
      programs.warm();
      // Linking does not finish a driver's first-draw setup. Exercise the real
      // vertex layouts behind loading, on the same framebuffer as gameplay.
      // A render target would select different tone-mapping/output programs.
      const drawScene = new THREE.Scene(); drawScene.add(warmup);
      drawScene.environment = scene.environment;
      warmup.traverse(object => { object.visible = true; object.frustumCulled = false; });
      const viewport = renderer.getViewport(new THREE.Vector4()), scissor = renderer.getScissor(new THREE.Vector4());
      const scissorTest = renderer.getScissorTest(), target = renderer.getRenderTarget();
      const cubeFace = renderer.getActiveCubeFace(), mipLevel = renderer.getActiveMipmapLevel();
      const shadowAutoUpdate = renderer.shadowMap.autoUpdate, shadowNeedsUpdate = renderer.shadowMap.needsUpdate;
      const xrEnabled = renderer.xr.enabled, autoClear = renderer.autoClear;
      try {
        renderer.xr.enabled = false; renderer.autoClear = true;
        renderer.setRenderTarget(null);
        renderer.setViewport(0, 0, 1, 1); renderer.setScissor(0, 0, 1, 1); renderer.setScissorTest(true);
        // Allocate real shadow maps before the stand-ins sample them. A null
        // map binds a color fallback, which is invalid for a shadow sampler.
        // (the whole sky too, whatever the weather now: its first draws as well)
        const showSky = clouds.reveal();
        try { renderer.shadowMap.needsUpdate = true; renderer.render(scene, lens); } finally { showSky(); }
        renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = false;
        scene.traverseVisible(object => {
          if (!object.isLight) return;
          const light = object.clone();
          if (light.shadow) { light.shadow.map = object.shadow.map; light.shadow.matrix.copy(object.shadow.matrix); }
          drawScene.add(light);
        });
        drawScene.fog = drivingFog; renderer.render(drawScene, lens);
        effects.warm();
        // Finish the queued draws before loading clears, rather than merely
        // moving the stall to the next frame.
        const gl = renderer.getContext();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        programs.warm();
      } finally {
        renderer.setRenderTarget(target, cubeFace, mipLevel);
        renderer.setViewport(viewport); renderer.setScissor(scissor); renderer.setScissorTest(scissorTest);
        renderer.shadowMap.autoUpdate = shadowAutoUpdate; renderer.shadowMap.needsUpdate = shadowNeedsUpdate;
        renderer.xr.enabled = xrEnabled; renderer.autoClear = autoClear;
      }
    });
  }
  // Draws the chase view once, behind the loading screen, and goes back. The
  // title's overhead view runs none of its camera's code and never draws much
  // of what it sees, and the first frame after a title button did all of that
  // (40 ms on a phone).
  function snap() { initialized = false; cameraTransition.cancel(); gaze.reset(); thirdPerson.snap(); firstPerson.snap(); }
  function warmView(car, origin) {
    const index = view, chase = 1;
    if (index === chase || renderer.xr.isPresenting) return;
    setView(chase);
    try { update(car, 0, origin); draw(activeCamera()); }
    finally { setView(index); snap(); }
  }
  // `next` is a view's place in CAMERA_VIEWS or its id. Between the chase seat
  // and the player's eyes the view keeps looking the same way, and glides there.
  function setView(next, remember = false, glide = false) {
    const index = typeof next === 'string' ? views.findIndex(each => each.id === next) : next;
    if (!Number.isInteger(index) || !views[index]) return views[view].label;
    // (not from a seat taken this same frame, which has yet to look anywhere)
    const from = seat(), carry = Boolean(glide && from?.initialized && followedCar && !headsetCamera && (views[index].thirdPerson || views[index].firstPerson));
    // (its own heading: how far the player has turned the view from it stays in the gaze)
    const facing = carry ? from.heading : null;
    if (carry && index !== view) cameraTransition.start(activeCamera(), followedCar);
    else if (!carry) { cameraTransition.cancel(); gaze.reset(); }
    view = index; gaze.owner = seat(); thirdPerson.snap(facing); firstPerson.snap(facing);
    if (reducedMotion) cameraTransition.cancel();
    updateFog();
    if (remember && !headsetCamera) cameraPreferences.setProfile(cameraMode, { view });
    return views[view].label;
  }
  // The chase camera's distance, or the overhead view's height, each against its usual
  function setZoom(value, immediate = false) {
    if (!Number.isFinite(value)) return;
    if (!seat()) {
      overheadZoom = THREE.MathUtils.clamp(value, OVERHEAD_ZOOM_MIN, OVERHEAD_ZOOM_MAX);
      if (immediate) { viewHeight = OVERHEAD * overheadZoom * (followedCar?.userData.overheadScale ?? 1); resize(); }
    } else {
      thirdPerson.setZoom(value);
      if (immediate) { cameraTransition.cancel(); thirdPerson.zoom = thirdPerson.zoomTarget; thirdPerson.cut(); }
    }
    if (!headsetCamera) cameraPreferences.setProfile(cameraMode, seat() ? { zoom: thirdPerson.zoomTarget } : { height: overheadZoom });
  }
  function useCameraProfile(mode, restore = false) {
    if (!cameraPreferences.profiles[mode] || (cameraMode === mode && !restore)) return;
    cameraMode = mode;
    if (headsetCamera) return;
    const profile = cameraPreferences.profiles[mode];
    thirdPerson.setZoom(profile.zoom); overheadZoom = profile.height;
    if (view !== profile.view) setView(profile.view, false, !restore);
  }
  function recenter(immediate = false) {
    if (!followedCar || !seat()) return;
    if (immediate || reducedMotion) cameraTransition.cancel();
    seat().recenter(followedCar, immediate || reducedMotion);
  }
  // Looking behind while a button is held, called every frame: a cut there and back
  function lookBehind(on) {
    if (!gaze.lookBehind(Boolean(on && seat() && !headsetCamera), !followedCar?.userData.leash)) return;
    cameraTransition.cancel(); thirdPerson.cut();
  }
  let desktopView;
  function enterVR() {
    headsetCamera = thirdPerson.headset = true;
    desktopView = view; setView('third');
    const session = renderer.xr.getSession(), scalable = typeof XRView !== 'undefined' && 'requestViewportScale' in XRView.prototype;
    graphics.setHeadset(true, { frameRate: session?.frameRate, scalable });
    session?.addEventListener?.('frameratechange', () => graphics.setHeadsetRate(session.frameRate));
    askHeadsetRate(graphics.headsetRate);
  }
  // Asks the headset for the supported refresh rate nearest `rate`. False if
  // it can't change or is there already.
  function askHeadsetRate(rate) {
    const session = renderer.xr.getSession(), rates = session?.supportedFrameRates;
    if (!session?.updateTargetFrameRate || !rates?.length) return false;
    const nearest = [...rates].sort((a, b) => Math.abs(a - rate) - Math.abs(b - rate) || a - b)[0];
    if (nearest === session.frameRate) return false;
    session.updateTargetFrameRate(nearest).then(() => graphics.setHeadsetRate(session.frameRate), () => {});
    return true;
  }
  // (Auto's last resort, see Graphics.judgeHeadset, and a new choice from the headset's menu)
  graphics.lowerHeadsetRate = () => renderer.xr.getSession()?.frameRate > HEADSET_FALLBACK_RATE && askHeadsetRate(HEADSET_FALLBACK_RATE);
  graphics.onChange((settings, reason) => { if (reason === 'headset-rate' && renderer.xr.isPresenting) askHeadsetRate(graphics.headsetRate); });
  function exitVR() {
    headsetCamera = thirdPerson.headset = false;
    if (cameraMode) useCameraProfile(cameraMode, true);
    else if (desktopView !== undefined) setView(desktopView);
    desktopView = undefined; graphics.setHeadset(false);
  }
  function addCuller(cull) { cullers.add(cull); return () => cullers.delete(cull); }
  // What the chase camera cannot see through (see ThirdPersonCamera.sight),
  // the ground it keeps above, and whether a bridge's deck is over a point
  function setSightLine(sight) { thirdPerson.sight = sight; }
  function setGround(ground, decked = null) { thirdPerson.ground = ground; thirdPerson.decked = decked; }
  function setCameraClearance(clearance) { thirdPerson.clearance = clearance; firstPerson.clearance = clearance; vrCamera.clearance = clearance; }
  // Turns the view round the car, or through the player's eyes. Zoom crosses
  // between those seats at the closest distance, and overhead is the height.
  const look = (yaw, pitch, source) => (seat() ?? thirdPerson).look(yaw, pitch, source);
  // (out of the player's eyes takes a tenth at least, however small the
  // steps: a pinch held at the crossing went back and forth)
  let leaving = 1;
  const zoom = factor => {
    if (!Number.isFinite(factor) || factor <= 0 || factor === 1 || headsetCamera) return;
    if (views[view].firstPerson) {
      leaving = Math.max(1, leaving * factor);
      if (leaving < 1.1) return;
      thirdPerson.setZoom(CAMERA_ZOOM_MIN * leaving); leaving = 1;
      setZoom(thirdPerson.zoomTarget);
      setView('third', true, true);
    } else if (views[view].thirdPerson) {
      const distance = thirdPerson.zoomTarget * factor;
      setZoom(distance);
      if (factor < 1 && distance <= CAMERA_ZOOM_MIN + 1e-6) { leaving = 1; setView('first', true, true); }
    } else setZoom(overheadZoom * factor);
  };
  const stencil = renderer.getContext().getContextAttributes()?.stencil === true;
  return { renderer, scene, graphics, ambientOcclusion, vrCamera, stencil, shadowCache, effects, render, precompile, warmView, addCuller, setSightLine, setGround, setCameraClearance, look, lookBehind, zoom, setZoom, recenter, gaze, cameraPreferences, useCameraProfile,
    get cameraMode() { return cameraMode; }, get viewIndex() { return view; }, get zoomLevel() { return seat() ? thirdPerson.zoomTarget : overheadZoom; },
    enterVR, exitVR, setView, toggleAO() { return graphics.toggleAmbientOcclusion(); }, get camera() { return activeCamera(); }, update, resize, recordFrame, setWeather, get viewLabel() { return views[view].label; }, get chaseView() { return Boolean(views[view].thirdPerson); }, get firstPersonView() { return Boolean(views[view].firstPerson); }, toggleView() { return setView((view + 1) % views.length, true, true); }, snap };
}
