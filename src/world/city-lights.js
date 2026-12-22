import * as THREE from 'three';
import { PAVEMENT_LEVEL } from './city-route.js';
import { LANTERN_HEIGHT } from './city-assets.js';
import { randomAt } from './route.js';
import { roomColour } from './city-glass.js';
import { HAZE_AMOUNT } from '../player-fog.js';

// The city's lights from far off, the way GTA draws its distant lights: every
// street lamp and every lit window as a point of light, out to the haze. Near
// the player the lamps' own halos and pools (see NightLighting) and the lit
// panes take over. One draw a tile of 960 m (six cells a side), so tiles
// off screen are culled, and none at all by day. (Tiles of three cells were
// up to 28 draws a night frame for under 18,000 points in all.)

// A street lamp's head on its model, where finishSteps finds it for the night lighting
export const LAMP_HEAD = new THREE.Vector3(-1.75, 7.36, 0);
const TILE_CELLS = 6;
// A lamp's point fades in over this span (m along the ground from the
// player), as its halo and pool fade out (95 to 145 m)
export const LAMP_FADE = [110, 170];
// and a window's past where its pane is a few pixels across
const WINDOW_FADE = [220, 420];
// Each point's glow, as wide as this (m): a window's by its pane
const LAMP_SIZE = 2.2, LANTERN_SIZE = 1.5, PANE_GLOW = 1;
// Drawn no smaller than LEAST drawing-buffer pixels (a whole number: a point
// covers LEAST x LEAST pixels wherever it falls, so its light shifts across
// them as it moves instead of blinking) and no bigger than MOST. Below LEAST
// its light is spread over that, dimmed by the area, but never under a
// floor: further than that only the haze dims it. A lamp is a light, a
// window only a lit room, so the windows fade out first.
const LEAST = 2, MOST = 16, LAMP_FLOOR = .9, WINDOW_FLOOR = .85;
// How bright each kind is at full strength, times its own color (a point at
// its smallest spreads over four pixels, a quarter each: a window a
// kilometer or two off needs this much to show against a dark wall)
const LAMP_GAIN = 1.25, WINDOW_GAIN = 2;
// windowGlow squared under this leaves the windows off (an overcast day's)
const WINDOW_LEAST = .04;
// A point is drawn this much nearer than it stands (NDC, a few steps of a
// 24-bit depth buffer): it sits on its pane or the lamp's head, which the
// depth buffer can't tell apart from it a kilometer off. A step of depth is
// more meters the further off and the nearer the lens's near plane (27 m of
// bias at 3 km through the eyes of someone on foot, where it is .1 m), so
// by BIAS_MOST meters at most: more, and lamps showed through the houses in
// front of them. (At 3 m the furthest lights began to flicker against their
// own walls; at 12 nothing changed.)
export const DEPTH_BIAS = 6e-7, BIAS_MOST = 8;
// Size codes: a byte, in steps of this (m)
const SIZE_STEP = .05;
// position (3 floats), color and size (4 bytes), facing and kind (4 bytes)
export const POINT_BYTES = 20;
// (a record in a cell's list: x, y, z, r, g, b, size, nx, nz, lamp)
const RECORD = 10;
// Colors as the display shows them, as the haze's are (see PlayerFog): the
// points add to what is drawn there already, and a point's pixels must add
// up to the same light wherever it falls, which they would not through the
// display's curve. The halos' warm white for the lamps, the lit panes' cream
// for the windows, with a warmer and a cooler room now and then.
const shown = hex => new THREE.Color(hex).getRGB({}, THREE.SRGBColorSpace);
const LAMP_COLOR = shown('#ffc679'), WINDOW_COLORS = ['#e3c38d', '#f0b673', '#e4dcc6'].map(shown);
// An ordinary lit pane's color as its instance holds it (see edgeWindows)
const LIT_PANE = new THREE.Color('#e3c38d'), tone = new THREE.Color();

const vertexShader = /* glsl */`
  uniform vec2 strength;
  uniform float viewHeight;
  uniform vec3 hazeOrigin;
  uniform vec4 hazeRange;
  uniform vec2 hazeHeight;
  attribute vec4 light;
  attribute vec4 facing;
  varying vec3 vLight;
  varying float vRound;
  ${HAZE_AMOUNT}
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float ahead = -mvPosition.z;
    if (projectionMatrix[3][3] < 0.5 && ahead > 0.001) {
      // (the bias in meters at its distance, toward the eye along its own
      // line of sight: only a point in front of the eye, or the pull turns
      // one behind it round into the view)
      float pull = min(${DEPTH_BIAS.toFixed(10)} * ahead * ahead / abs(projectionMatrix[3][2]), ${BIAS_MOST.toFixed(1)});
      gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - pull / ahead), 1.0);
    } else {
      gl_Position = projectionMatrix * mvPosition;
      gl_Position.z -= ${DEPTH_BIAS.toFixed(10)} * gl_Position.w;
    }
    bool lamp = facing.z > 0.5;
    vec3 offset = mvPosition.xyz - (viewMatrix * vec4(hazeOrigin, 1.0)).xyz, up = viewMatrix[1].xyz;
    float along = length(offset - dot(offset, up) * up);
    float shown = lamp ? strength.x * smoothstep(${LAMP_FADE[0].toFixed(1)}, ${LAMP_FADE[1].toFixed(1)}, along)
      : strength.y * smoothstep(${WINDOW_FADE[0].toFixed(1)}, ${WINDOW_FADE[1].toFixed(1)}, along);
    // (a window seen side on is a sliver, and from behind its wall nothing)
    if (!lamp) shown *= clamp(dot(mat3(viewMatrix) * vec3(facing.x, 0.0, facing.y), normalize(-mvPosition.xyz)) * 1.6 + 0.1, 0.0, 1.0);
    shown *= 1.0 - hazeAmount(offset, hazeRange, hazeHeight);
    float depth = projectionMatrix[3][3] > 0.5 ? 1.0 : max(-mvPosition.z, 0.001);
    float pixels = light.a * ${(255 * SIZE_STEP).toFixed(2)} * projectionMatrix[1][1] * viewHeight * 0.5 / depth;
    float drawn = clamp(pixels, ${LEAST.toFixed(1)}, ${MOST.toFixed(1)}), area = pixels / drawn;
    shown *= clamp(area * area, lamp ? ${LAMP_FLOOR.toFixed(2)} : ${WINDOW_FLOOR.toFixed(2)}, 1.0);
    vLight = light.rgb * shown;
    vRound = smoothstep(2.5, 6.0, drawn);
    gl_PointSize = drawn;
    // (nothing to add: outside the view, so no fragments)
    if (shown < 0.002) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  }`;
const fragmentShader = /* glsl */`
  varying vec3 vLight;
  varying float vRound;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    // A tent across the smallest, whose pixels' weights add up the same
    // however the point falls on them, and a soft disc across bigger ones
    // (both add up to about the same light)
    float tent = (1.0 - abs(c.x)) * (1.0 - abs(c.y)), disc = max(1.0 - dot(c, c), 0.0);
    gl_FragColor = vec4(vLight * mix(tent, disc * disc, vRound), 1.0);
  }`;

function lightsMaterial() {
  return new THREE.ShaderMaterial({
    name: 'CityLights',
    uniforms: {
      strength: { value: new THREE.Vector2() }, viewHeight: { value: 720 },
      // (the fog's own objects once it is drawn with one: see bind)
      hazeOrigin: { value: new THREE.Vector3() }, hazeRange: { value: new THREE.Vector4(1e9, 0, 1e9, 2e9) }, hazeHeight: { value: new THREE.Vector2(0, 1) },
    },
    vertexShader, fragmentShader,
    transparent: true, blending: THREE.AdditiveBlending, depthTest: true, depthWrite: false, toneMapped: false, fog: false,
  });
}

const hashAt = (x, z, salt) => randomAt(Math.round(x * 8), Math.round(z * 8) + salt);
// A cell's lights, by the cell key ("ix,iz"), and its tile's
const tileOf = (ix, iz) => `${Math.floor(ix / TILE_CELLS)},${Math.floor(iz / TILE_CELLS)}`;

export class CityLights {
  constructor(world, scene) {
    this.world = world; this.scene = scene;
    this.group = new THREE.Group(); this.group.name = 'city-lights'; this.group.matrixAutoUpdate = false; this.group.visible = false;
    this.material = lightsMaterial();
    this.strength = this.material.uniforms.strength.value;
    // (where the haze is measured from when the scene's fog is no PlayerFog)
    this.origin = new THREE.Vector3(); this.ownRange = new THREE.Vector4(); this.level = new THREE.Vector2(0, 1);
    this.viewport = new THREE.Vector4();
    // cell key -> { tile, lamps: [], windows: [] } (records, see RECORD), and the tiles to build
    this.cells = new Map(); this.tiles = new Map(); this.dirty = new Set();
    this.revision = world.lampRevision ?? 0; this.knocked = new Map();
    this.bind = this.bind.bind(this);
    for (const [key, pieces] of world.furnitureByChunk ?? []) {
      const lamps = [];
      for (const piece of pieces) {
        if (piece.kind === 'lamp') this.lamp(lamps, piece, piece.yaw);
        else if (piece.kind === 'median-lamp') { this.lamp(lamps, piece, piece.yaw); this.lamp(lamps, piece, piece.yaw + Math.PI); }
        else if (piece.kind === 'lantern') this.lamp(lamps, piece, null);
      }
      if (lamps.length) { this.cell(key).lamps = lamps; this.dirty.add(this.cells.get(key).tile); }
    }
    scene.add(this.group);
  }
  cell(key) {
    let cell = this.cells.get(key);
    if (!cell) {
      const [ix, iz] = key.split(',').map(Number);
      this.cells.set(key, cell = { tile: tileOf(ix, iz), lamps: [], windows: [] });
    }
    return cell;
  }
  // A street lamp's head (the arm's end, as the chunks build it: `yaw`) or a
  // park lantern's (no yaw), with a little difference between one and the next
  lamp(list, piece, yaw) {
    const lantern = yaw === null, cos = lantern ? 0 : Math.cos(yaw), sin = lantern ? 0 : Math.sin(yaw);
    const x = piece.u + LAMP_HEAD.x * cos, z = -piece.s - LAMP_HEAD.x * sin;
    const y = PAVEMENT_LEVEL + (lantern ? LANTERN_HEIGHT : LAMP_HEAD.y);
    const bright = (lantern ? .6 : .75) + hashAt(x, z, 5113) * .3, size = (lantern ? LANTERN_SIZE : LAMP_SIZE) * (.9 + hashAt(x, z, 5119) * .2);
    list.push(x, y, z, LAMP_COLOR.r * bright, LAMP_COLOR.g * bright, LAMP_COLOR.b * bright, size, 0, 0, 1);
  }
  // A skyline chunk has just been built: its lit panes (the distant-lit items
  // of city-building-parts.js, which draw with its glass: see joinRooms in
  // citydriver-world.js), read from its instances now, since the far city may
  // let the chunk go
  add(chunk) {
    if (!chunk.distant) return;
    const windows = [];
    for (const mesh of chunk.group.children) {
      const first = mesh.name.endsWith('distant-lit') ? 0 : mesh.name.endsWith('distant-glass') ? mesh.userData.rooms : undefined;
      if (!mesh.isInstancedMesh || first === undefined) continue;
      const m = mesh.instanceMatrix.array, ox = chunk.east + mesh.position.x, oy = mesh.position.y, oz = -chunk.start + mesh.position.z;
      for (let i = first; i < mesh.count; i++) {
        const k = i * 16, x = m[k + 12] + ox, y = m[k + 13] + oy, z = m[k + 14] + oz;
        const width = Math.hypot(m[k], m[k + 1], m[k + 2]), height = Math.hypot(m[k + 4], m[k + 5], m[k + 6]);
        const out = Math.hypot(m[k + 8], m[k + 10]) || 1;
        const tint = hashAt(x, z + y, 7211), bright = .62 + hashAt(x + y, z, 7213) * .38;
        // (a lamp of its own color, a mast's red one say, keeps it)
        const own = mesh.instanceColor && roomColour(tone.fromArray(mesh.instanceColor.array, i * 3)), lamp = own && Math.abs(own.r - LIT_PANE.r) + Math.abs(own.g - LIT_PANE.g) + Math.abs(own.b - LIT_PANE.b) > .05;
        const color = lamp ? own.getRGB({}, THREE.SRGBColorSpace) : WINDOW_COLORS[tint < .12 ? 1 : tint > .9 ? 2 : 0];
        windows.push(x, y, z, color.r * bright, color.g * bright, color.b * bright, Math.sqrt(width * height) * PANE_GLOW, m[k + 8] / out, m[k + 10] / out, 0);
      }
    }
    const cell = this.cell(chunk.index);
    if (!windows.length && !cell.windows.length) return;
    cell.windows = windows; this.dirty.add(cell.tile);
  }
  // Every frame: the player's car, the weather's lightLevel and windowGlow.
  // (The tiles are built at the first call, behind the loading screen, day
  // or night.)
  update(car, lightLevel, windowGlow) {
    if (this.dirty.size) this.build();
    const lamps = THREE.MathUtils.smoothstep(lightLevel, .55, 1), glow = windowGlow * windowGlow;
    const windows = glow > WINDOW_LEAST ? glow : 0;
    this.group.visible = lamps > .001 || windows > 0;
    if (!this.group.visible) return;
    this.strength.set(lamps * LAMP_GAIN, windows * WINDOW_GAIN);
    if (car) this.origin.copy(car.position);
    if (this.world.lampRevision !== this.revision) this.knock();
  }
  // The tiles whose cells changed
  build() {
    for (const key of this.dirty) {
      const cells = [...this.cells.values()].filter(cell => cell.tile === key);
      const total = cells.reduce((n, cell) => n + cell.lamps.length + cell.windows.length, 0) / RECORD;
      let tile = this.tiles.get(key);
      if (!total) { if (tile) this.dropTile(key); continue; }
      const position = new Float32Array(total * 3), light = new Uint8Array(total * 4), facing = new Int8Array(total * 4), spots = [];
      let n = 0;
      for (const cell of cells) for (const list of [cell.lamps, cell.windows]) for (let k = 0; k < list.length; k += RECORD, n++) {
        position[n * 3] = list[k]; position[n * 3 + 1] = list[k + 1]; position[n * 3 + 2] = list[k + 2];
        for (let c = 0; c < 3; c++) light[n * 4 + c] = Math.round(Math.min(1, list[k + 3 + c]) * 255);
        light[n * 4 + 3] = Math.min(255, Math.round(list[k + 6] / SIZE_STEP));
        facing[n * 4] = Math.round(list[k + 7] * 127); facing[n * 4 + 1] = Math.round(list[k + 8] * 127); facing[n * 4 + 2] = list[k + 9] ? 127 : 0;
        if (list[k + 9]) spots.push(n);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
      geometry.setAttribute('light', new THREE.BufferAttribute(light, 4, true));
      geometry.setAttribute('facing', new THREE.BufferAttribute(facing, 4, true));
      geometry.computeBoundingSphere();
      if (!tile) {
        tile = { key, points: new THREE.Points(geometry, this.material), spots };
        tile.points.name = `city-lights-${key}`; tile.points.matrixAutoUpdate = false;
        tile.points.userData.ambientOcclusion = false;
        tile.points.onBeforeRender = this.bind;
        this.tiles.set(key, tile); this.group.add(tile.points);
      } else { tile.points.geometry.dispose(); tile.points.geometry = geometry; tile.spots = spots; }
      // (a rebuilt tile has every lamp lit again: see knock)
      for (const [spot, knocked] of this.knocked) if (knocked.tile === tile) this.knocked.delete(spot);
      this.revision = -1;
    }
    this.dirty.clear();
  }
  dropTile(key) {
    const tile = this.tiles.get(key);
    tile.points.removeFromParent(); tile.points.geometry.dispose(); this.tiles.delete(key);
  }
  // A lamp knocked down has no light: its point goes dark until it is put
  // back (`knocked`: tile and point -> the color it had)
  knock() {
    this.revision = this.world.lampRevision;
    const out = new Map(), touched = new Set();
    for (const chunks of [this.world.chunks, this.world.spare]) for (const chunk of chunks?.values() ?? []) {
      const tile = this.tiles.get(tileOf(chunk.ix, chunk.iz));
      if (!tile) continue;
      const position = tile.points.geometry.attributes.position.array;
      for (const lamp of chunk.features.lamps ?? []) {
        if (!lamp.item?.render?.hidden) continue;
        const n = tile.spots.find(n => Math.abs(position[n * 3] - lamp.x) < .05 && Math.abs(position[n * 3 + 1] - lamp.y) < .05 && Math.abs(position[n * 3 + 2] - lamp.z) < .05);
        if (n !== undefined) out.set(`${tile.key}:${n}`, { tile, n });
      }
    }
    for (const [spot, { tile, n, color }] of this.knocked) {
      if (out.has(spot)) continue;
      tile.points.geometry.attributes.light.array.set(color, n * 4); this.knocked.delete(spot); touched.add(tile);
    }
    for (const [spot, { tile, n }] of out) {
      if (this.knocked.has(spot)) continue;
      const light = tile.points.geometry.attributes.light.array;
      this.knocked.set(spot, { tile, n, color: light.slice(n * 4, n * 4 + 3) }); light.fill(0, n * 4, n * 4 + 3); touched.add(tile);
    }
    for (const tile of touched) tile.points.geometry.attributes.light.needsUpdate = true;
  }
  // Before each tile is drawn: the viewport it is drawn into (in a headset,
  // each eye's) and the haze. The AO prepass draws the scene in a material
  // of its own, which would make occluders of the points: they sit it out
  // (a count under zero is no draw at all).
  bind(renderer, scene, camera, geometry, material) {
    if (material !== this.material) { geometry.drawRange.count = -1; return; }
    geometry.drawRange.count = Infinity;
    const uniforms = this.material.uniforms, height = renderer.getCurrentViewport(this.viewport).w;
    if (uniforms.viewHeight.value !== height) { uniforms.viewHeight.value = height; this.material.uniformsNeedUpdate = true; }
    const fog = scene.fog;
    if (fog?.isPlayerFog) {
      if (uniforms.hazeRange.value === fog.range) return;
      uniforms.hazeOrigin.value = fog.origin; uniforms.hazeRange.value = fog.range; uniforms.hazeHeight.value = fog.height;
    } else {
      // (a plain fog closes from near to far round the player; with none, nothing)
      uniforms.hazeOrigin.value = this.origin; uniforms.hazeHeight.value = this.level;
      uniforms.hazeRange.value = fog?.isFog ? this.ownRange.set(fog.near, 0, fog.near, fog.far) : this.ownRange.set(1e9, 0, 1e9, 2e9);
    }
    this.material.uniformsNeedUpdate = true;
  }
  // How many points there are, of each kind, and their buffers' size
  get counts() {
    let lamps = 0, windows = 0;
    for (const cell of this.cells.values()) { lamps += cell.lamps.length / RECORD; windows += cell.windows.length / RECORD; }
    return { lamps, windows, tiles: this.tiles.size, bytes: (lamps + windows) * POINT_BYTES };
  }
  // A stand-in for compiling the program behind the loading screen
  warmupObjects() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    geometry.setAttribute('light', new THREE.BufferAttribute(new Uint8Array(4), 4, true));
    geometry.setAttribute('facing', new THREE.BufferAttribute(new Int8Array(4), 4, true));
    const points = new THREE.Points(geometry, this.material);
    points.frustumCulled = false; points.userData.ambientOcclusion = false;
    return [points];
  }
  dispose() {
    this.group.removeFromParent();
    for (const key of [...this.tiles.keys()]) this.dropTile(key);
    this.material.dispose();
  }
}
