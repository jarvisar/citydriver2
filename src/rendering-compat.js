import * as THREE from 'three';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { HAZE_AMOUNT, HAZE_SKY, hazeUniforms } from './player-fog.js';
import { surfacePars, surfaceKey, isSurface, patchSurfaceShader, sharedSurfaceUniforms, surfaceUniforms } from './surface/shading.js';

// Keep dependency internals here. Upgrades need the contract tests and the
// WebGL fixture in scripts/rendering-compat-test.mjs before changing these.
export const RENDERING_COMPAT = Object.freeze({ three: '186', n8ao: '2.0.1' });
export const SHADOW_FADE = .9;

export class RenderingCompatibilityError extends Error {
  constructor(detail) {
    super(`[rendering-compat] ${detail}. Review src/rendering-compat.js before upgrading the renderer dependencies.`);
    this.name = 'RenderingCompatibilityError';
  }
}

function requireCompatible(condition, detail) {
  if (!condition) throw new RenderingCompatibilityError(detail);
}

function checkThree(revision) {
  requireCompatible(revision === RENDERING_COMPAT.three, `Expected Three.js r${RENDERING_COMPAT.three}, found r${revision}`);
}

const warned = new Set();
function warnOnce(feature, error, warn) {
  if (warned.has(feature)) return;
  warned.add(feature);
  warn(`${error.message} ${feature} disabled.`);
}

const rotation = 'interleavedGradientNoise( gl_FragCoord.xy ) * PI2';
const pcf = `shadow = (
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 0, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 1, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 2, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 3, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 4, 5, phi ) * radius, shadowCoord.z ) )
				) * 0.2;`;
// The old 3x3 tent, folded into four hardware-blended taps with the same
// weights. Screen-pixel rotation crawls when the camera moves, so keep it fixed.
const tent = `vec2 place = shadowCoord.xy * shadowMapSize - 0.5, cell = floor(place), f = place - cell;
    vec2 lo = (3.0 - 2.0 * f) * 0.25, hi = (1.0 + 2.0 * f) * 0.25;
    vec2 a = (cell - 0.5 + (2.0 - f) / (3.0 - 2.0 * f)) * texelSize, b = (cell + 1.5 + f / (1.0 + 2.0 * f)) * texelSize;
    shadow = lo.x * lo.y * texture(shadowMap, vec3(a, shadowCoord.z)) + hi.x * lo.y * texture(shadowMap, vec3(b.x, a.y, shadowCoord.z))
      + lo.x * hi.y * texture(shadowMap, vec3(a.x, b.y, shadowCoord.z)) + hi.x * hi.y * texture(shadowMap, vec3(b, shadowCoord.z));
    vec2 edge = abs(shadowCoord.xy * 2.0 - 1.0);
    float beyond = 0.0;
    if (shadowFade.z > 0.0) { edge = abs(shadowCoord.xy - shadowFade.xy) / shadowFade.zw; beyond = float(shadowCoord.z > shadowFadeFar); }
    shadow = mix(shadow, 1.0, max(beyond, smoothstep(${SHADOW_FADE.toFixed(3)}, 1.0, max(edge.x, edge.y))));`;
// When the map holds more than the view needs (see ShadowCache), the view's
// own shadows end where its own map would have: `shadowFade` is where they
// lie in the map (middle and half size), `shadowFadeFar` the depth of their
// far side. They fade at the map's edges otherwise (z 0).
const pcfShadow = 'float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {';

export function patchShadowShader(source, revision = THREE.REVISION) {
  checkThree(revision);
  requireCompatible(typeof source === 'string', 'Missing shadowmap_pars_fragment');
  source = source.replaceAll('\r\n', '\n');
  requireCompatible(source.split(rotation).length === 3 && source.split(pcf).length === 2 && source.split(pcfShadow).length === 2,
    'Shadow shader changed (expected two rotations and one five-tap PCF block)');
  return source.replaceAll(rotation, '0.0').replace(pcf, tent).replace(pcfShadow, `uniform vec4 shadowFade;\nuniform float shadowFadeFar;\n${pcfShadow}`);
}

const shadowOwners = new WeakMap();
export function stabilizeShadowFiltering({ chunks = THREE.ShaderChunk, revision = THREE.REVISION, warn = console.warn } = {}) {
  try {
    checkThree(revision);
    const current = chunks.shadowmap_pars_fragment;
    if (shadowOwners.has(chunks) && shadowOwners.get(chunks) === current) return true;
    const patched = patchShadowShader(current, revision);
    // Commit only after every replacement has been checked. This is global for
    // the page and must run before any renderer compiles a scene material.
    chunks.shadowmap_pars_fragment = patched;
    shadowOwners.set(chunks, patched);
    return true;
  } catch (error) {
    if (!(error instanceof RenderingCompatibilityError)) throw error;
    warnOnce('Stable shadow filtering', error, warn);
    return false;
  }
}

const programOwners = new WeakMap();
export function rendererPrograms(renderer, { revision = THREE.REVISION, warn = console.warn } = {}) {
  if (programOwners.has(renderer)) return programOwners.get(renderer);
  // One extra reference per program for the context's lifetime. There is no
  // safe public release hook in r186's program cache. Do not unpin a live
  // renderer. Weak keys let a lost/replaced context's old programs go away.
  const kept = new WeakSet();
  let disabled = false, seen = -1, list = null;
  function visit(warm) {
    if (disabled) return;
    try {
      const programs = renderer.info?.programs;
      // (kept programs are never deleted, so a context's list only grows: every frame asks, and almost none has a new one)
      if (!warm && programs === list && programs.length === seen) return;
      checkThree(revision);
      requireCompatible(Array.isArray(programs), 'Missing renderer.info.programs');
      // Validate the whole batch before taking any references.
      for (const program of programs) requireCompatible(Number.isSafeInteger(program?.usedTimes) && program.usedTimes > 0
        && program.usedTimes < Number.MAX_SAFE_INTEGER && typeof program.getUniforms === 'function', 'WebGLProgram reference count or uniform access changed');
      for (const program of programs) {
        if (warm) program.getUniforms();
        if (!kept.has(program)) { program.usedTimes++; kept.add(program); }
      }
      list = programs; seen = programs.length;
    } catch (error) {
      if (!(error instanceof RenderingCompatibilityError)) throw error;
      disabled = true;
      warnOnce('Program retention and uniform warm-up', error, warn);
    }
  }
  const owner = { retain: () => visit(false), warm: () => visit(true) };
  programOwners.set(renderer, owner);
  return owner;
}

// renderer.compile omits shadows. Match WebGLShadowMap's side/map settings
// for each custom depth variant, without drawing the stand-ins.
const shadowSide = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
export function precompileShadowPrograms(renderer, scene, roots, lens) {
  if (THREE.REVISION !== RENDERING_COMPAT.three) return;
  const casters = new THREE.Group(), kinds = new Set();
  for (const root of roots) root.traverse(object => {
    const depth = object.customDepthMaterial, material = object.material, geometry = object.geometry;
    // (what casts none at this level may at another: see applyShadowDetail)
    if (!(object.castShadow || object.userData.shadowFrom === 0) || !depth || !material || Array.isArray(material)) return;
    const side = material.shadowSide ?? shadowSide[material.side], morphs = geometry.morphAttributes;
    const kind = [depth.uuid, side, Boolean(material.map), material.alphaTest > 0, object.isInstancedMesh, Boolean(object.instanceColor), Boolean(object.morphTexture),
      object.isSkinnedMesh, Boolean(geometry.attributes.normal), morphs.position?.length, morphs.normal?.length, morphs.color?.length].join();
    if (kinds.has(kind)) return;
    kinds.add(kind);
    depth.side = side; depth.map = material.map; depth.alphaMap = material.alphaMap; depth.alphaTest = material.alphaTest;
    const standIn = object.clone(false); standIn.material = depth; casters.add(standIn);
  });
  if (!casters.children.length) return;
  // (the shadow pass draws with no scene, so no fog: three keys every program on whether there is one)
  const target = new THREE.WebGLRenderTarget(1, 1), previous = renderer.getRenderTarget(), fog = scene.fog;
  try { renderer.setRenderTarget(target); scene.fog = null; renderer.compile(casters, lens, scene); }
  finally {
    scene.fog = fog; renderer.setRenderTarget(previous); target.dispose();
    for (const standIn of casters.children) standIn.morphTexture?.dispose();
  }
}

// What never moves in the sun's map is kept between its redraws (see
// ShadowCache) in a depth buffer of its own, of the map's size and format,
// and blitted back into the map before what moves is drawn. Null where that
// can't be done, and prepare, save and restore false if it fails, each with
// one warning: the caller then lets three draw every caster again.
const DEPTH_FORMATS = { [THREE.UnsignedIntType]: 'DEPTH_COMPONENT24', [THREE.UnsignedShortType]: 'DEPTH_COMPONENT16', [THREE.FloatType]: 'DEPTH_COMPONENT32F' };

// The sun's shadow map as three r186 makes its own, but for its color: PCF
// shadows sample the map's depth and nothing reads the color three attaches,
// four bytes a texel (64 MB of a 4,096 map). One byte here. Three uses a map
// it is given. Null for any other version or kind of shadow, which then
// makes its own.
export function createShadowMap(renderer, size, revision = THREE.REVISION) {
  if (revision !== RENDERING_COMPAT.three || renderer?.shadowMap?.type !== THREE.PCFShadowMap) return null;
  const map = new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, type: THREE.UnsignedByteType });
  // (16 bits: a step is about a centimeter of the sun's range, under the bias, for half the memory and half the copying of 24)
  const depth = map.depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedShortType);
  depth.format = THREE.DepthFormat;
  depth.compareFunction = renderer.state?.buffers?.depth?.getReversed?.() ? THREE.GreaterEqualCompare : THREE.LessEqualCompare;
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  return map;
}
export function createDepthCopy(renderer, { revision = THREE.REVISION, warn = console.warn } = {}) {
  const fail = error => {
    if (!(error instanceof RenderingCompatibilityError)) throw error;
    warnOnce('Cached static shadows', error, warn);
    return false;
  };
  let gl;
  try {
    checkThree(revision);
    gl = renderer.getContext();
    requireCompatible(typeof gl?.blitFramebuffer === 'function' && typeof gl.renderbufferStorage === 'function', 'No WebGL2 depth blits');
    requireCompatible(typeof renderer.state?.bindFramebuffer === 'function' && typeof renderer.properties?.get === 'function'
      && typeof renderer.clear === 'function', 'Renderer state, properties or clear changed');
  } catch (error) { fail(error); return null; }
  let owner = null, framebuffer = null, renderbuffer = null, map = null, width = 0, height = 0, format = 0;
  const checked = { save: false, restore: false };
  function release() {
    // (a restored context comes with new renderer properties: the old buffers went with the lost one)
    if (owner === renderer.properties && !gl.isContextLost()) { gl.deleteFramebuffer(framebuffer); gl.deleteRenderbuffer(renderbuffer); }
    framebuffer = renderbuffer = null; width = height = format = 0;
  }
  function blit(read, draw, check, x0 = 0, y0 = 0, x1 = width, y1 = height) {
    const { state } = renderer;
    // (the first blit each way is checked, after any error left from before)
    for (let i = 0; !checked[check] && i < 8 && gl.getError() !== gl.NO_ERROR; i++);
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, read); state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
    gl.blitFramebuffer(x0, y0, x1, y1, x0, y0, x1, y1, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    // (the shadow pass goes on drawing into the map)
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, map);
    if (checked[check]) return true;
    checked[check] = true;
    return gl.getError() === gl.NO_ERROR || fail(new RenderingCompatibilityError('Shadow depth blit failed'));
  }
  return {
    // Ready for the shadow map being drawn: 'fresh' if its buffer is new and holds nothing yet
    prepare(target) {
      if (gl.isContextLost()) return false;
      try {
        const depth = target?.depthTexture, name = depth?.isDepthTexture && depth.format === THREE.DepthFormat ? DEPTH_FORMATS[depth.type] : null;
        requireCompatible(name, 'Shadow map depth format changed');
        map = renderer.properties.get(target).__webglFramebuffer;
        requireCompatible(typeof WebGLFramebuffer === 'undefined' || map instanceof WebGLFramebuffer, 'Shadow map framebuffer changed');
        if (owner !== renderer.properties) { framebuffer = renderbuffer = null; width = height = format = 0; }
        if (framebuffer && width === target.width && height === target.height && format === gl[name]) return 'kept';
        release();
        owner = renderer.properties; width = target.width; height = target.height; format = gl[name];
        renderbuffer = gl.createRenderbuffer(); framebuffer = gl.createFramebuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, renderbuffer); gl.renderbufferStorage(gl.RENDERBUFFER, format, width, height); gl.bindRenderbuffer(gl.RENDERBUFFER, null);
        renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
        gl.framebufferRenderbuffer(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, renderbuffer);
        const complete = gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, map);
        requireCompatible(complete, 'Shadow depth copy is incomplete');
        return 'fresh';
      } catch (error) { return fail(error); }
    },
    // The map's depth into the copy, and back (all of it, or texels x0 to x1, y0 to y1 from the bottom left)
    save() { return blit(map, framebuffer, 'save'); },
    restore(x0, y0, x1, y1) { return blit(framebuffer, map, 'restore', x0, y0, x1, y1); },
    // Draws three's shadow pass over what the map holds: it clears it first otherwise
    drawOver(draw) {
      const clear = renderer.clear;
      renderer.clear = () => {};
      try { draw(); } finally { renderer.clear = clear; }
    },
  };
}

// The finished picture's own color and depth, copied out of the canvas for
// whatever is worked out from them (soft shading, the effects), so none of
// that draws the city again. The copy has the canvas's formats and size, or
// the blit is refused. Without it (another version, another kind of canvas,
// or the first blit fails) `depth` and `color` are false and stay so, with
// one warning.
export function createFrameCopy(renderer, { revision = THREE.REVISION, warn = console.warn } = {}) {
  const size = new THREE.Vector2(), checked = { color: false, depth: false }, taken = { color: false, depth: false };
  let gl = null, target = null, failed = false;
  const fail = error => {
    if (!(error instanceof RenderingCompatibilityError)) throw error;
    failed = true; warnOnce('Effects and shared depth', error, warn);
    return false;
  };
  function copy(name) {
    if (failed || gl?.isContextLost()) return false;
    if (taken[name]) return true;
    try {
      if (!target) {
        checkThree(revision); gl = renderer.getContext();
        const attributes = gl.getContextAttributes?.();
        requireCompatible(typeof gl.blitFramebuffer === 'function' && attributes?.alpha && attributes.depth && attributes.stencil, 'The canvas has no WebGL2 color, depth and stencil');
        requireCompatible(typeof renderer.state?.bindFramebuffer === 'function' && typeof renderer.properties?.get === 'function' && typeof renderer.initRenderTarget === 'function', 'Renderer state or properties changed');
        const depthTexture = new THREE.DepthTexture(2, 2, THREE.UnsignedInt248Type); depthTexture.format = THREE.DepthStencilFormat;
        target = new THREE.WebGLRenderTarget(2, 2, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, stencilBuffer: true, depthTexture });
        target.texture.name = 'finished-picture';
      }
      const { x: width, y: height } = renderer.getDrawingBufferSize(size), { state } = renderer;
      if (target.width !== width || target.height !== height) target.setSize(width, height);
      renderer.initRenderTarget(target);
      // (the first blit of each is checked, after any error left from before)
      for (let i = 0; !checked[name] && i < 8 && gl.getError() !== gl.NO_ERROR; i++);
      // (read from the canvas: not through three, which does not see that binding a target to draw into changes this one too)
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, renderer.properties.get(target).__webglFramebuffer);
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, name === 'color' ? gl.COLOR_BUFFER_BIT : gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      if (!checked[name]) { checked[name] = true; requireCompatible(gl.getError() === gl.NO_ERROR, `The canvas's ${name} could not be copied`); }
      return taken[name] = true;
    } catch (error) { return fail(error); }
  }
  // (each is copied once a picture, as it is first asked for: `renew` as another is begun. The canvas is bound when they are done.)
  return { renew() { taken.color = taken.depth = false; },
    // Asked for once ahead of need, for whether it can be done is a question that waits for the graphics card
    prove() { if (failed || (checked.color && checked.depth)) return; copy('depth'); copy('color'); taken.color = taken.depth = false; },
    depth: () => copy('depth'), color: () => copy('color'), get target() { return target; }, get failed() { return failed; },
    // Kept only while something reads it: at 3840 x 2160 it is 66 MB
    release() { target?.setSize(2, 2); }, dispose() { target?.dispose(); target?.depthTexture.dispose(); target = null; } };
}

const FOG_MIX = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';
// How much haze lies between the player and a fragment (see hazeAmount), and
// its color: the sky's, the way the fragment is seen. Exponential with
// distance past hazeRange.x, thinner with height (the mean density along the
// way, between the player's height and the fragment's), and closed over
// hazeRange.zw.
const HAZE_PARS = /* glsl */`
uniform bool playerFog;
uniform vec3 hazeOrigin;
uniform vec4 hazeRange;
uniform vec2 hazeHeight;
uniform vec3 hazeMist;
uniform vec3 hazeHorizon;
uniform vec3 hazeAway;
uniform vec3 hazeZenith;
uniform vec3 hazeGlow;
uniform vec3 hazeSun;
varying vec3 vPlayerFogOffset;
${HAZE_SKY}
${HAZE_AMOUNT}
float playerHaze(out vec3 color) {
  color = hazeSky(normalize(vPlayerFogOffset + hazeOrigin - cameraPosition), hazeHorizon, hazeAway, hazeZenith, hazeGlow, hazeSun);
  return hazeAmount(vPlayerFogOffset, hazeRange, hazeHeight, hazeMist);
}`;

export function patchPlayerFogShader(shader, chunks = THREE.ShaderChunk, revision = THREE.REVISION, material = null) {
  checkThree(revision);
  for (const [stage, name] of [['vertexShader', 'fog_pars_vertex'], ['vertexShader', 'fog_vertex'],
    ['fragmentShader', 'fog_pars_fragment'], ['fragmentShader', 'fog_fragment']]) {
    requireCompatible(shader[stage]?.split(`#include <${name}>`).length === 2 && typeof chunks[name] === 'string', `Missing ${name} shader hook`);
  }
  requireCompatible(chunks.fog_vertex.includes('vFogDepth = - mvPosition.z;')
    && chunks.fog_fragment.includes('smoothstep( fogNear, fogFar, vFogDepth )')
    && chunks.fog_fragment.includes(FOG_MIX), 'Three fog calculation changed');
  // (what the weather does to a lit surface goes in beside it: see surface/shading.js)
  const surface = isSurface(shader);
  if (surface) patchSurfaceShader(shader, chunks, material);
  shader.vertexShader = shader.vertexShader
    .replace('#include <fog_pars_vertex>', `${chunks.fog_pars_vertex}\n#ifdef USE_FOG\nuniform vec3 hazeOrigin;\nvarying vec3 vPlayerFogOffset;\n#endif`)
    .replace('#include <fog_vertex>', `${chunks.fog_vertex}\n#ifdef USE_FOG\nvPlayerFogOffset = mvPosition.xyz * mat3(viewMatrix) + (cameraPosition - hazeOrigin);\n#endif`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <fog_pars_fragment>', `${chunks.fog_pars_fragment}\n#ifdef USE_FOG\n${HAZE_PARS}${surface ? surfacePars() : ''}\n#endif`)
    .replace('#include <fog_fragment>', chunks.fog_fragment
      .replace('smoothstep( fogNear, fogFar, vFogDepth )', 'playerFog ? playerHaze(hazeColor) : smoothstep( fogNear, fogFar, vFogDepth )')
      .replace('#ifdef FOG_EXP2', 'vec3 hazeColor = fogColor;\n\t#ifdef FOG_EXP2')
      .replace(FOG_MIX, 'gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeColor, fogFactor );'));
}

// The haze of a PlayerFog, to every material with fog: one set of uniforms,
// whose values are the fog's own objects (see PlayerFog.bind). The sun's
// shadow fade rides with them (see shadowFade), every lit material having fog.
const FOG_UNIFORMS = { playerFog: { value: false }, ...hazeUniforms(true), shadowFade: { value: new THREE.Vector4() }, shadowFadeFar: { value: 1 }, ...sharedSurfaceUniforms };
const fogMaterials = new WeakMap(), fogRenderers = new WeakMap();
export const shadowFade = FOG_UNIFORMS.shadowFade.value, shadowFadeFar = FOG_UNIFORMS.shadowFadeFar;
function bindPlayerFog(material, uniforms) {
  if (!material.fog) return false;
  if (fogMaterials.has(material)) return true;
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    patchPlayerFogShader(shader, undefined, undefined, material);
    Object.assign(shader.uniforms, uniforms, surfaceUniforms(material));
  };
  material.customProgramCacheKey = function () {
    return `${key === THREE.Material.prototype.customProgramCacheKey ? compile.toString() : key.call(this)}:player-haze-v2${surfaceKey(material)}`;
  };
  material.needsUpdate = true;
  fogMaterials.set(material, uniforms);
  return true;
}

export function installPlayerFog(renderer, { revision = THREE.REVISION, warn = console.warn } = {}) {
  if (fogRenderers.has(renderer)) return fogRenderers.get(renderer);
  try {
    patchPlayerFogShader({ vertexShader: '#include <fog_pars_vertex>\n#include <fog_vertex>',
      fragmentShader: '#include <fog_pars_fragment>\n#include <fog_fragment>' }, THREE.ShaderChunk, revision);
    requireCompatible(typeof renderer.renderBufferDirect === 'function', 'Missing renderer.renderBufferDirect');
    // (one set for every renderer: a material keeps the set it was first bound to)
    const draw = renderer.renderBufferDirect, uniforms = FOG_UNIFORMS;
    // Catch newly streamed/cloned materials before their first program is made.
    // Existing materials are bound during warm-up, without a per-frame scene walk.
    renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
      if (bindPlayerFog(material, uniforms)) {
        const fog = scene?.fog;
        uniforms.playerFog.value = Boolean(fog?.isPlayerFog);
        if (fog?.isPlayerFog) fog.bind(uniforms);
      }
      return draw.call(this, camera, scene, geometry, material, object, group);
    };
    const bind = material => bindPlayerFog(material, uniforms);
    const owner = { uniforms, prepare(root) {
      root.traverse(object => {
        if (Array.isArray(object.material)) object.material.forEach(bind);
        else if (object.material) bind(object.material);
      });
    } };
    fogRenderers.set(renderer, owner);
    return owner;
  } catch (error) {
    if (!(error instanceof RenderingCompatibilityError)) throw error;
    warnOnce('Player-centered fog', error, warn);
    return null;
  }
}

// Soft shading fades out over the fog's near and far, and in the haze as the
// haze thickens (without its height: shading that far off is all but gone)
function updateAOFog(material, fog, camera) {
  if (!material.uniforms.playerFog) {
    const source = material.fragmentShader, depth = 'float fogDepth = -getWorldPos(depth, vUv).z;', fade = 'fogFactor = smoothstep( fogNear, fogFar, fogDepth );';
    requireCompatible(source.split(depth).length === 2 && source.split(fade).length === 2, 'N8AO fog calculation changed');
    material.fragmentShader = `uniform bool playerFog;\nuniform vec3 playerFogOriginView;\nuniform vec2 playerHaze;\n${source}`
      .replace(depth, 'float fogDepth = playerFog ? distance(getWorldPos(depth, vUv), playerFogOriginView) : -getWorldPos(depth, vUv).z;')
      .replace(fade, `${fade}\nif (playerFog) fogFactor = max(fogFactor, 1.0 - exp(-max(fogDepth - playerHaze.x, 0.0) * playerHaze.y));`);
    material.uniforms.playerFog = { value: false };
    material.uniforms.playerFogOriginView = { value: new THREE.Vector3() };
    material.uniforms.playerHaze = { value: new THREE.Vector2() };
    material.needsUpdate = true;
  }
  material.uniforms.playerFog.value = Boolean(fog?.isPlayerFog);
  if (fog?.isPlayerFog) {
    material.uniforms.playerFogOriginView.value.copy(fog.origin).applyMatrix4(camera.matrixWorldInverse);
    material.uniforms.playerHaze.value.set(fog.range.x, fog.range.y + fog.mist.x * .6);
  }
}

const aoTargets = ['beautyRenderTarget', 'writeTargetInternal', 'readTargetInternal', 'accumulationRenderTarget',
  'depthDownsampleTarget', 'transparencyRenderTargetDWFalse', 'transparencyRenderTargetDWTrue'];
const aoQuads = ['effectShaderQuad', 'poissonBlurQuad', 'effectCompositerQuad', 'accumulationQuad', 'depthDownsampleQuad', 'depthCopyPass'];
const aoMaterials = ['standardDenoiseMaterial', 'neuralDenoiseMaterial'];

function checkN8AO(pass, halfRes) {
  for (const method of ['setSize', 'setDisplayMode', 'render', 'configureSampleDependentPasses', 'configureEffectCompositer']) {
    requireCompatible(typeof pass[method] === 'function', `N8AO missing ${method}()`);
  }
  requireCompatible(pass.dispose === Pass.prototype.dispose, 'N8AO now owns dispose(), review manual cleanup');
  requireCompatible(pass.camera?.isCamera && Number.isFinite(pass.width) && Number.isFinite(pass.height)
    && Number.isFinite(pass.configuration?.depthBufferType), 'N8AO camera, dimensions or depth configuration changed');
  for (const key of aoTargets.slice(0, 4)) {
    requireCompatible(pass[key]?.isWebGLRenderTarget && pass[key].texture?.isTexture, `N8AO missing target ${key}`);
  }
  if (halfRes) requireCompatible(pass.depthDownsampleTarget?.isWebGLRenderTarget
    && pass.depthDownsampleTarget.textures?.length === 2 && pass.depthDownsampleTarget.textures.every(texture => texture.isTexture),
    'N8AO half-resolution depth/normal target changed');
  requireCompatible(pass.beautyRenderTarget.depthTexture?.isDepthTexture, 'N8AO beauty target has no depth texture');
  for (const key of aoQuads.slice(0, halfRes ? 5 : 4)) {
    requireCompatible(pass[key]?.material?.isMaterial && pass[key]?._mesh?.geometry?.isBufferGeometry, `N8AO fullscreen resource ${key} changed`);
  }
  requireCompatible(pass.bluenoise?.isTexture && pass.standardDenoiseMaterial?.isMaterial, 'N8AO noise or denoise material changed');
}

function disposeN8AO(pass) {
  // 2.0.1 inherits Pass's empty dispose(). Only these resources belong to the
  // pass, never the caller's scene/camera. Read the current materials because
  // a projection switch replaces them. Some are shared by multiple fields.
  const resources = new Set();
  for (const key of [...aoTargets, ...aoMaterials, 'bluenoise']) if (typeof pass[key]?.dispose === 'function') resources.add(pass[key]);
  for (const key of aoQuads) {
    if (typeof pass[key]?.material?.dispose === 'function') resources.add(pass[key].material);
    if (typeof pass[key]?._mesh?.geometry?.dispose === 'function') resources.add(pass[key]._mesh.geometry);
  }
  for (const resource of resources) resource.dispose();
}

// The constructor comes from the lazy AO module, so importing this adapter
// never fetches N8AO or its shaders for players who have soft shading off.
export function createN8AOIntegration(N8AOPass, version, scene, camera, configuration, revision = THREE.REVISION) {
  checkThree(revision);
  requireCompatible(version === RENDERING_COMPAT.n8ao, `Expected N8AO ${RENDERING_COMPAT.n8ao}, found ${version}`);
  requireCompatible(N8AOPass.prototype.dispose === Pass.prototype.dispose, 'N8AO now owns dispose(), review manual cleanup');
  const pass = new N8AOPass(scene, camera, 2, 2);
  try {
    checkN8AO(pass, false);
    for (const key of Object.keys(configuration)) requireCompatible(key in pass.configuration, `N8AO missing configuration.${key}`);
    Object.assign(pass.configuration, configuration);
    pass.setDisplayMode('AO');
    checkN8AO(pass, true);
    updateAOFog(pass.effectCompositerQuad.material, scene.fog, camera);
    // AO and depth must sample the same silhouette before denoising it.
    for (const key of aoTargets.slice(1, 4)) pass[key].texture.minFilter = pass[key].texture.magFilter = THREE.NearestFilter;
    pass.beautyRenderTarget.texture.type = THREE.UnsignedByteType;
  } catch (error) { disposeN8AO(pass); throw error; }
  // N8AO rebuilds its AO, denoise and compositor materials for an orthographic
  // or a perspective lens, and disposes the old ones. A rebuilt shader gets a
  // new id in three's shader cache, so the retained programs never matched and
  // every switch between an overhead view and the chase view compiled all
  // three again. So one set is kept for each kind of lens.
  const sets = new Map(), spare = new THREE.ShaderMaterial(), ownDepth = pass.beautyRenderTarget.depthTexture;
  const current = () => ({ effect: pass.effectShaderQuad.material, denoise: pass.standardDenoiseMaterial,
    neural: pass.neuralDenoiseMaterial, compositer: pass.effectCompositerQuad.material });
  let disposed = false;
  return {
    get depthTarget() { return pass.beautyRenderTarget; },
    // `depth`: the scene's own (see createFrameCopy), of this very size, or null to have it drawn into depthTarget
    update(camera, width, height, depth = null) {
      // (resized or freed, a target frees the depth it holds: never the scene's)
      const beauty = pass.beautyRenderTarget; beauty.depthTexture = ownDepth;
      const ortho = Boolean(camera.isOrthographicCamera), was = Boolean(pass.camera.isOrthographicCamera);
      pass.camera = camera;
      if (pass.width !== width || pass.height !== height) pass.setSize(width, height);
      if (ortho !== was) {
        sets.set(was, current());
        const kept = sets.get(ortho);
        if (kept) {
          pass.effectShaderQuad.material = kept.effect; pass.effectCompositerQuad.material = kept.compositer;
          pass.standardDenoiseMaterial = pass.poissonBlurQuad.material = kept.denoise; pass.neuralDenoiseMaterial = kept.neural;
          pass.firstFrame();
        } else {
          // (N8AO disposes whatever it replaces, so it gets a stand-in, not the set just kept)
          pass.effectShaderQuad.material = pass.effectCompositerQuad.material = pass.standardDenoiseMaterial = spare;
          pass.neuralDenoiseMaterial = null;
          pass.configureSampleDependentPasses();
          pass.configureEffectCompositer(pass.configuration.depthBufferType, ortho);
        }
      }
      if (depth) beauty.depthTexture = depth;
      updateAOFog(pass.effectCompositerQuad.material, scene.fog, camera);
    },
    render(renderer, target) { pass.render(renderer, target); },
    dispose() {
      if (disposed) return;
      disposed = true;
      // (disposeN8AO takes the set in use)
      pass.beautyRenderTarget.depthTexture = ownDepth;
      const inUse = new Set(Object.values(current()));
      for (const set of sets.values()) for (const material of Object.values(set)) if (material && !inUse.has(material)) material.dispose();
      spare.dispose(); disposeN8AO(pass);
    },
  };
}
