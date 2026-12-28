import * as THREE from 'three';
import { PAVEMENT_LEVEL, WATER_LEVEL } from './city-route.js';
import { LANTERN_HEIGHT, boatModels } from './city-assets.js';
import { randomAt } from './route.js';
import { CITY, CITY_CELL, cityStyleDistrict } from './city.js';
import { HALL_WARM, PAST_RING, ROOM_COLOURS, ROOM_FADE, SIGN_FADE, cityRing, isLamp, isMast, lightOf, mastLamp, roomColour, roomNumber, roomShare, roomTint, ROOM_LIGHT, shopColour, shopGroup } from './city-glass.js';
import { CELL_LIT, LIGHT_ON, cellLit, lightLevels } from '../surface/light-map.js';
import { HAZE_AMOUNT, hazeUniforms } from '../player-fog.js';
import { averagePoint } from '../mapgen/polygon-util.js';
import { blockBatches } from './chunk-batches.js';

// The city's lights from far off, the way GTA draws its distant lights: every
// street lamp and every lit window as a point of light, out to the haze. Near
// the player the lamps' own halos and pools (see NightLighting) and the lit
// panes take over. One draw a tile of 960 m (six cells a side), so tiles
// off screen are culled, and none at all by day. (Tiles of three cells were
// up to 28 draws a night frame for under 18,000 points in all.)
//
// A cell's lights wait until some tier draws the cell, and come on over a
// moment (see show): the horizon fills in for seconds after loading, and lit
// before its buildings it was a carpet of street lamps that went out tile by
// tile as the houses came to hide them.

// A street lamp's head on its model, where finishSteps finds it for the night lighting
export const LAMP_HEAD = new THREE.Vector3(-1.75, 7.36, 0);
const TILE_CELLS = 6;
// The street lamps' light by district, all of one family: amber lanterns and
// old lamps in the old quarters and the works, whiter ones in the middle of town
const LAMP_TINTS = Object.fromEntries(Object.entries({ Downtown: '#ffcb8a', Midtown: '#ffc47c', 'Civic quarter': '#ffbf72', 'Market district': '#ffb360', 'Garden quarter': '#ffa952', 'Old town': '#ffa049', 'Warehouse district': '#ff953a' }).map(([style, hex]) => [style, new THREE.Color(hex)]));
const LANTERN_TINT = new THREE.Color('#ffa850');
export const lampTint = (s, u, kind) => kind === 'lantern' ? LANTERN_TINT : LAMP_TINTS[cityStyleDistrict(s, u)] ?? LAMP_TINTS['Civic quarter'];
// When it comes on, of the half minute they all take (0 to 1, see lampOn)
export const lampMoment = (x, z) => Math.floor(randomAt(Math.round(x), Math.round(z) + 5147) * 127) / 127;
// A lamp's point takes over from its halo across this span (m along the
// ground from the player): what one gains the other loses (see NightLighting)
export const LAMP_FADE = [105, 145];
// How wide the glow round each is (m), its halo's and its point's alike
export const LAMP_SIZE = 4.4, LANTERN_SIZE = 3, ANCHOR_SIZE = 1.6;
// The glow in the air: how strong it is, how much wider and how much of it is
// skirt (see NightLighting.update)
export const airGlow = { value: new THREE.Vector3(.85, 1, .2) };
// (a lamp flickers as it comes on up to the first of these from the player,
// and past the second comes on steadily: at dusk the whole horizon stuttered)
const STEADY = [160, 260];
// A point covers at least LEAST drawing-buffer pixels each way (a whole
// number: its light then shifts from pixel to pixel as it moves instead of
// blinking) and at most this share of the view's height. Its light falls
// with its size, but never to less than this much, a pixel's worth at full
// strength being one: further than that only the haze dims it.
const LEAST = 2, MOST = .08, LAMP_LEAST = 1.2, ROOM_LEAST = 2.3;
// How bright each kind is at full strength, times its own color (and each
// lamp's light on the ground: see LightMapPainter)
export const LAMP_LIGHT = 5.2, LANTERN_LIGHT = 3;
// (a room's more than its pane's own, or the city went dim past the ring)
const ROOM_GAIN = 1.4;
// The windows are off while windowGlow squared is under the first of these
// (an overcast day's), and follow it from the second
const WINDOW_LEAST = [.03, .09];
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
// position (3 floats), color and size (4 bytes), facing, kind and moment (4 bytes)
export const POINT_BYTES = 20;
// (a record in a cell's list: x, y, z, r, g, b, size, nx, nz, its kind, and a
// lamp's moment, or a pane's or a sign's width by its height. An OWN pane is a
// lamp of its own color, a MAST's one that blinks, and an ANCHOR a boat's own
// light, which nothing else draws near by)
const RECORD = 11, ROOM = 0, OWN = 1, LAMP = 2, ANCHOR = 3, SIGN = 4, MAST = 5;
// A pane's width is kept in steps of this, of its height, and a sign's of twice it
const SHAPE_STEP = 1 / 32;
// A point's kind and which cell it is of, by its own place (a lot reaches
// into the cells round its own), in one byte: see CELL_LIT
const codeOf = (kind, x, z, ix, iz) => {
  const off = (own, at) => Math.max(-1, Math.min(1, own - Math.floor(Math.fround(at) / CITY_CELL))) + 1;
  return kind * 9 + off(ix, x) * 3 + off(iz, -z);
};
export const pointKind = code => ['room', 'own', 'lamp', 'anchor', 'sign', 'mast'][Math.floor(code / 9)];
// How long a cell's lights take to come on once it is drawn (ms)
const EASE = 900;
// A moored boat's light: how far along it its mast stands (m; a launch has none), and its color
const ANCHORS = { yacht: -.9, work: 1.35 }, ANCHOR_TINT = new THREE.Color('#ffe2b0');
const mastOf = model => { const { detail } = boatModels[model]; if (!detail.boundingBox) detail.computeBoundingBox(); return detail.boundingBox.max.y; };
// A shop's lit panes are gathered into one patch of light on the pavement for each PATCH m
const PATCH = 9, SHOP_TOP = PAVEMENT_LEVEL + 5.5;
// Colors as the display shows them, as the haze's are (see PlayerFog): the
// points add to what is drawn there already, and a point's pixels must add
// up to the same light wherever it falls, which they would not through the
// display's curve. The halos' warm white for the lamps, the lit panes' cream
// for the windows, with a warmer and a cooler room now and then.
const shown = colour => colour.getRGB({}, THREE.SRGBColorSpace);
const WINDOW_COLORS = ROOM_COLOURS.map(shown), tone = new THREE.Color(), spot = new THREE.Vector3();

const f = value => value.toFixed(4);
const vertexShader = /* glsl */`
  uniform vec4 strength; // the lamps', the windows', the share of rooms lit, and the masts'
  uniform float viewHeight;
  uniform float signs;   // and the big signs'
  uniform vec4 cityRing; // see city-glass.js
  uniform vec3 air;
  uniform vec3 hazeOrigin;
  uniform vec4 hazeRange;
  uniform vec2 hazeHeight;
  uniform vec3 hazeMist;
  attribute vec4 light;
  attribute vec4 facing;
  varying vec3 vLight;
  varying vec4 vShape; // a room's: half its width and height (pixels). A lamp's: how strong its tent, its core and its skirt are, and half the tent's width
  varying vec2 vGlow;  // half the point's size (pixels), and how tight a lamp's core is, or 0 for a room
  ${HAZE_AMOUNT}
  ${LIGHT_ON}
  ${ROOM_LIGHT}
  ${CELL_LIT}
  ${PAST_RING}
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float ahead = -mvPosition.z;
    float code = floor(facing.z * 127.0 + 0.5), kind = floor(code / 9.0), of = code - kind * 9.0;
    bool board = kind == 4.0, mast = kind == 5.0, anchor = kind == 3.0, lamp = kind == 2.0 || anchor, own = kind == 1.0 || mast;
    // (how squarely a pane or a board is seen, and its width by its height)
    float side = lamp ? 1.0 : dot(mat3(viewMatrix) * vec3(facing.x, 0.0, facing.y), normalize(-mvPosition.xyz));
    float shape = lamp ? 1.0 : facing.w * (board ? ${(254 * SHAPE_STEP).toFixed(4)} : ${(127 * SHAPE_STEP).toFixed(4)});
    if (projectionMatrix[3][3] < 0.5 && ahead > 0.001) {
      // (the bias in meters at its distance, toward the eye along its own
      // line of sight: only a point in front of the eye, or the pull turns
      // one behind it round into the view)
      float pull = min(${DEPTH_BIAS.toFixed(10)} * ahead * ahead / abs(projectionMatrix[3][2]), ${BIAS_MOST.toFixed(1)});
      // (a lamp's clear of its own head, as its halo is, or the head cuts a
      // black bar through it, and a pane's at its nearer end, or its own wall
      // hides that half)
      pull = max(pull, lamp ? 0.6 : light.a * ${(255 * SIZE_STEP / 2).toFixed(3)} * shape * sqrt(max(1.0 - side * side, 0.0)));
      gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - pull / ahead), 1.0);
    } else {
      gl_Position = projectionMatrix * mvPosition;
      gl_Position.z -= ${DEPTH_BIAS.toFixed(10)} * gl_Position.w;
    }
    vec3 offset = mvPosition.xyz * mat3(viewMatrix) + (cameraPosition - hazeOrigin);
    float along = length(offset.xz);
    float shown = (lamp ? strength.x * mix(lampOn(facing.w), lampSteady(facing.w), smoothstep(${STEADY[0].toFixed(1)}, ${STEADY[1].toFixed(1)}, along)) * (anchor ? 1.0 : smoothstep(${LAMP_FADE[0].toFixed(1)}, ${LAMP_FADE[1].toFixed(1)}, along))
      : board ? signs * pastRing(position.xz - cityRing.xy, cityRing.w, ${SIGN_FADE.toFixed(2)}) : strength.y * (own ? (mast ? strength.w : 1.0) : roomOn(strength.z, roomNumber(position))) * pastRing(position.xz - cityRing.xy, cityRing.z, ${ROOM_FADE.toFixed(2)}))
      * cellOn(position.xz, vec2(floor(of / 3.0), mod(of, 3.0)) - 1.0);
    shown *= 1.0 - hazeAmount(offset, hazeRange, hazeHeight, hazeMist);
    float pixel = projectionMatrix[1][1] * viewHeight * 0.5 / (projectionMatrix[3][3] > 0.5 ? 1.0 : max(ahead, 0.001));
    float size = light.a * ${(255 * SIZE_STEP).toFixed(2)} * pixel, drawn, most = max(16.0, viewHeight * ${MOST.toFixed(2)});
    if (lamp) {
      // The halo's own core and skirt, and as they shrink to a pixel or two a
      // tent across them, with the same light in all
      float wider = mix(air.y, 1.0, smoothstep(140.0, 320.0, along)), tight = 26.0 * wider * wider;
      float whole = size * wider * 0.5, core = 0.85 * ${f(Math.PI)} / tight, skirt = air.z * 0.5765;
      whole *= whole;
      float total = air.x * whole * (core + skirt) + ${LAMP_LEAST.toFixed(2)}, crisp = smoothstep(5.0, 10.0, size), wide = mix(1.0, 1.25, smoothstep(2.5, 4.5, size)), skirted = smoothstep(3.0, 8.0, size) * skirt / (core + skirt);
      drawn = clamp(size * wider, ${LEAST.toFixed(1)}, most);
      vShape = vec4(total * (1.0 - skirted) * (1.0 - crisp) / (wide * wide), total * (1.0 - skirted) * crisp * 0.85 / (whole * core), total * skirted * air.z / (whole * skirt), wide);
      vGlow = vec2(drawn * 0.5, tight);
    } else {
      // A lit pane of the same size and shape, edges shared between pixels.
      // Seen side on it is a sliver, and from behind its wall nothing.
      vec2 pane = vec2(shape * max(side, 0.0), 1.0) * size, seen = clamp(pane, vec2(1.0), vec2(most));
      vShape = vec4(seen * 0.5, 0.0, 0.0); vGlow = vec2(max(seen.x, seen.y) * 0.5 + 0.5, 0.0);
      drawn = vGlow.x * 2.0;
      shown *= max(pane.x * pane.y, ${ROOM_LEAST.toFixed(2)} * clamp(side * 1.6 + 0.1, 0.0, 1.0)) / (seen.x * seen.y);
    }
    vLight = light.rgb * shown;
    gl_PointSize = drawn;
    // (nothing to add: outside the view, so no fragments)
    if (shown < 0.002) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  }`;
const fragmentShader = /* glsl */`
  varying vec3 vLight;
  varying vec4 vShape;
  varying vec2 vGlow;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0, at = abs(c) * vGlow.x;
    // (either way the pixels' shares add up the same however the point falls on them)
    if (vGlow.y == 0.0) { vec2 cover = clamp(vShape.xy + 0.5 - at, 0.0, 1.0); gl_FragColor = vec4(vLight * (cover.x * cover.y), 1.0); return; }
    vec2 tent = max(1.0 - at / vShape.w, 0.0);
    float r2 = dot(c, c), rim = max(1.0 - r2, 0.0), core = vShape.x * tent.x * tent.y + vShape.y * exp(-vGlow.y * r2);
    gl_FragColor = vec4(mix(vLight, vec3(max(vLight.r, max(vLight.g, vLight.b))), min(core, 1.0) * 0.45) * core + vLight * (vShape.z * rim * rim * exp(-3.0 * r2)), 1.0);
  }`;

function lightsMaterial() {
  return new THREE.ShaderMaterial({
    name: 'CityLights',
    uniforms: {
      lightLevels, cellLit: cellLit.map, cellLitPlace: cellLit.place, cityRing, air: airGlow, strength: { value: new THREE.Vector4() }, signs: { value: 0 }, viewHeight: { value: 720 },
      ...hazeUniforms(),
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
    this.origin = new THREE.Vector3(); this.ownRange = new THREE.Vector4(); this.level = new THREE.Vector2(0, 1); this.clear = new THREE.Vector3(0, 1, 0);
    this.viewport = new THREE.Vector4();
    // cell key -> { tile, lamps: [], windows: [], ... } (records, see RECORD), and the tiles to build
    this.cells = new Map(); this.tiles = new Map(); this.dirty = new Set();
    // The cells nothing draws yet, those whose lights are coming on, and how
    // far each has (see CELL_LIT, whose map this is while the world is up)
    this.waiting = new Set(); this.easing = []; this.settled = true; this.litRevision = 0;
    const wide = CITY.ix1 - CITY.ix0 + 1, deep = CITY.iz1 - CITY.iz0 + 1;
    this.lit = new THREE.DataTexture(new Uint8Array(wide * deep), wide, deep, THREE.RedFormat); this.lit.name = 'cells-lit'; this.lit.needsUpdate = true;
    cellLit.map.value = this.lit; cellLit.place.value.set(CITY.ix0 * CITY_CELL, CITY.iz0 * CITY_CELL, 1 / (wide * CITY_CELL), 1 / (deep * CITY_CELL));
    for (let iz = CITY.iz0; iz <= CITY.iz1; iz++) for (let ix = CITY.ix0; ix <= CITY.ix1; ix++) this.waiting.add(this.cell(`${ix},${iz}`));
    this.revision = world.lampRevision ?? 0; this.knocked = new Map();
    // (counts up as shops are found, for the town's map: see splashes)
    this.townRevision = 0; this.calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.bind = this.bind.bind(this);
    for (const [key, pieces] of world.furnitureByChunk ?? []) {
      const lamps = [];
      for (const piece of pieces) {
        if (piece.kind === 'boat') this.anchor(lamps, piece);
        if (piece.kind === 'lamp') this.lamp(lamps, piece, piece.yaw);
        else if (piece.kind === 'median-lamp') { this.lamp(lamps, piece, piece.yaw); this.lamp(lamps, piece, piece.yaw + Math.PI); }
        else if (piece.kind === 'lantern') this.lamp(lamps, piece, null);
      }
      if (lamps.length) { this.cell(key).lamps = lamps; this.dirty.add(this.cells.get(key).tile); }
    }
    // The boats going about the harbor carry theirs with them, each at the end
    // of the tile its loop is mostly in: no draw of their own
    this.boats = new Map();
    for (const boat of world.harbour?.boats ?? []) {
      const { x, y } = averagePoint(boat.route.points), key = tileOf(Math.floor(x / CITY_CELL), Math.floor(y / CITY_CELL));
      if (!this.boats.has(key)) this.boats.set(key, []);
      this.boats.get(key).push(boat); this.dirty.add(key);
    }
    scene.add(this.group);
  }
  cell(key) {
    let cell = this.cells.get(key);
    if (!cell) {
      const [ix, iz] = key.split(',').map(Number), inside = ix >= CITY.ix0 && ix <= CITY.ix1 && iz >= CITY.iz0 && iz <= CITY.iz1;
      this.cells.set(key, cell = { key, ix, iz, tile: tileOf(ix, iz), at: inside ? (iz - CITY.iz0) * (CITY.ix1 - CITY.ix0 + 1) + ix - CITY.ix0 : -1, since: 0, lamps: [], windows: [], patches: null });
    }
    return cell;
  }
  // A street lamp's head (the arm's end, as the chunks build it: `yaw`) or a
  // park lantern's (no yaw), with a little difference between one and the next
  lamp(list, piece, yaw) {
    const lantern = yaw === null, cos = lantern ? 0 : Math.cos(yaw), sin = lantern ? 0 : Math.sin(yaw);
    const x = piece.u + LAMP_HEAD.x * cos, z = -piece.s - LAMP_HEAD.x * sin;
    const y = PAVEMENT_LEVEL + (lantern ? LANTERN_HEIGHT : LAMP_HEAD.y);
    const tint = lampTint(-z, x, lantern ? 'lantern' : 'lamp'), color = tint.shown ??= shown(tint), bright = (lantern ? .6 : .75) + hashAt(x, z, 5113) * .3, size = (lantern ? LANTERN_SIZE : LAMP_SIZE) * (.9 + hashAt(x, z, 5119) * .2);
    list.push(x, y, z, color.r * bright, color.g * bright, color.b * bright, size, 0, 0, LAMP, lampMoment(x, z));
    (list.pools ??= []).push({ x, z, yaw: yaw ?? 0, lantern, tint });
  }
  // A moored boat's one steady light, at its masthead
  anchor(list, { model, u, s, yaw }) {
    const along = ANCHORS[model];
    if (along === undefined) return;
    const x = u + Math.sin(yaw) * along, z = -s + Math.cos(yaw) * along, color = ANCHOR_TINT.shown ??= shown(ANCHOR_TINT);
    list.push(x, WATER_LEVEL + mastOf(model), z, color.r, color.g, color.b, ANCHOR_SIZE, 0, 0, ANCHOR, lampMoment(x, z));
  }
  // A skyline chunk has just been built: its lit panes (the distant-lit items
  // of city-building-parts.js, which draw with its glass: see joinRooms in
  // chunk-batches.js), read from its instances now, since the far city may
  // let the chunk go
  add(chunk) {
    if (!chunk.distant) return;
    const windows = [], patches = new Map();
    for (const { kind, mesh } of blockBatches(chunk.group)) {
      if (!kind.window) continue;
      const glass = kind.window === 'glass', first = glass ? mesh.userData.rooms ?? mesh.count : 0;
      const m = mesh.instanceMatrix.array, ox = chunk.east + mesh.position.x, oy = mesh.position.y, oz = -chunk.start + mesh.position.z;
      if (glass && mesh.instanceColor) this.shops(patches, mesh, first, ox, oy, oz);
      for (let i = first; i < mesh.count; i++) {
        const k = i * 16, x = m[k + 12] + ox, y = m[k + 13] + oy, z = m[k + 14] + oz;
        const width = Math.hypot(m[k], m[k + 1], m[k + 2]), height = Math.hypot(m[k + 4], m[k + 5], m[k + 6]);
        const out = Math.hypot(m[k + 8], m[k + 10]) || 1;
        // (as bright as the room behind its pane is on the whole: see roomInside)
        const number = roomNumber(x, y, z), bright = .57 + .27 * (number * 31.3 % 1);
        // (a lamp of its own color, a mast's red one say, keeps it)
        const own = mesh.instanceColor && isLamp(tone.fromArray(mesh.instanceColor.array, i * 3)), mast = own && isMast(tone);
        const color = own ? shown(roomColour(tone)) : WINDOW_COLORS[roomTint(number)], light = own ? 1 : bright;
        windows.push(x, y, z, color.r * light, color.g * light, color.b * light, height, m[k + 8] / out, m[k + 10] / out, mast ? MAST : own ? OWN : ROOM, Math.min(1, width / height / SHAPE_STEP / 127));
      }
    }
    for (const { x, y, z, nx, nz, width, height, colour } of chunk.features.signs ?? []) {
      const { r, g, b } = shown(tone.set(colour));
      windows.push(x, y, z, r, g, b, height, nx, nz, SIGN, Math.min(1, width / height / SHAPE_STEP / 254));
    }
    const cell = this.cell(chunk.index), none = !windows.length && !cell.windows.length, dark = !patches.size && !cell.patches;
    cell.windows = windows; cell.patches = patches.size ? [...patches.values()] : null;
    // (one nothing draws yet is no part of its tile, or of the town's map: see show)
    if (this.waiting.has(cell)) return;
    if (!none) this.dirty.add(cell.tile);
    if (!dark) this.townRevision++;
  }
  // A tier draws a cell: the first time, its lights start to come on
  show(key) {
    const cell = this.cells.get(key);
    if (!this.waiting.delete(cell)) return;
    cell.since = performance.now(); this.easing.push(cell);
    if (cell.windows.length) this.dirty.add(cell.tile);
    if (cell.patches) this.townRevision++;
  }
  // Everything the city shows now was shown at once (loading, a jump, the
  // kits), and so are its lights
  settle() { this.settled = true; }
  // The lights of the cells just shown, a little further on
  ease() {
    const now = performance.now(), { settled, easing } = this, { data } = this.lit.image;
    let left = 0;
    for (const cell of easing) {
      const t = settled ? 1 : Math.min(1, (now - cell.since) / EASE);
      data[cell.at] = Math.round(255 * t * t * (3 - 2 * t));
      if (t < 1) easing[left++] = cell;
    }
    easing.length = left; this.lit.needsUpdate = true; this.litRevision++;
  }
  // The light its lit shop windows throw on the pavement, those near each
  // other in the same shop together
  shops(patches, mesh, count, ox, oy, oz) {
    const m = mesh.instanceMatrix.array, c = mesh.instanceColor.array;
    for (let i = 0; i < count; i++) {
      if (c[i * 3] < 1 || m[i * 16 + 13] + oy > SHOP_TOP) continue;
      const k = i * 16, light = lightOf(c[i * 3], c[i * 3 + 1], c[i * 3 + 2]);
      // (a shut shop's or a dark hall's gives none)
      if (light > HALL_WARM) continue;
      const out = Math.hypot(m[k + 8], m[k + 10]) || 1;
      const x = m[k + 12] + ox + m[k + 8] / out * 2.4, z = m[k + 14] + oz + m[k + 10] / out * 2.4, area = Math.hypot(m[k], m[k + 1], m[k + 2]) * Math.hypot(m[k + 4], m[k + 5], m[k + 6]);
      const key = `${Math.floor(x / PATCH)},${Math.floor(z / PATCH)},${light}`, patch = patches.get(key);
      if (!patch) patches.set(key, { x: x * area, z: z * area, area, light }); else { patch.x += x * area; patch.z += z * area; patch.area += area; }
    }
  }
  // Every lamp and shop of the island as splashes on the town's map (see
  // LightMapPainter), and the ground they cover
  splashes(rows) {
    let count = 0, n = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const lit = cell => this.waiting.has(cell) ? null : cell.patches;
    for (const cell of this.cells.values()) count += (cell.lamps.pools?.length ?? 0) + (lit(cell)?.length ?? 0);
    if (!count) return null;
    // (with room for the shops still to be found)
    if (count > rows.most) rows.room(Math.ceil(count * 1.3));
    for (const cell of this.cells.values()) {
      for (const { x, z, yaw, lantern, tint } of cell.lamps.pools ?? []) {
        const strength = lantern ? LANTERN_LIGHT : LAMP_LIGHT;
        rows.set(n++, x, z, lantern ? 9 : 14, lantern ? 9 : 18, Math.sin(yaw), Math.cos(yaw), 0, lantern ? 8 : 13, tint.r * strength, tint.g * strength, tint.b * strength, lampMoment(x, z));
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      for (const { x, z, area, light } of lit(cell) ?? []) {
        const c = shopColour(light), strength = Math.min(2.2, area * .07);
        rows.set(n++, x / area, z / area, 9, 9, 0, 1, 0, 3, c.r * strength, c.g * strength, c.b * strength, -1 - shopGroup(light));
      }
    }
    rows.count = n; rows.changed();
    return { minX: minX - 24, maxX: maxX + 24, minZ: minZ - 24, maxZ: maxZ + 24 };
  }
  // Every frame: the player's car, how far the street lamps are on and how
  // brightly rooms show (see cityState).
  // (The tiles are built at the first call, behind the loading screen, day
  // or night.)
  update(car, state) {
    if (this.easing.length) this.ease();
    this.settled = false;
    if (this.dirty.size) this.build();
    const { lamps, windowGlow, clock = 0 } = state, glow = windowGlow * windowGlow;
    const windows = glow * THREE.MathUtils.smoothstep(glow, ...WINDOW_LEAST);
    this.group.visible = lamps > .001 || windows > 0;
    if (!this.group.visible) return;
    this.strength.set(lamps > 0 ? 1 : 0, windows * ROOM_GAIN, roomShare(state), mastLamp(clock, this.calm));
    // (a sign's own light as the display shows it: see setWindowGlow)
    this.material.uniforms.signs.value = Math.pow(this.world.materials?.signs.userData.glow.value ?? 0, 1 / 2.2);
    if (car) this.origin.copy(car.position);
    for (const [key, boats] of this.boats) {
      const { position } = this.tiles.get(key).points.geometry.attributes, first = position.count - boats.length;
      boats.forEach(({ x, z }, i) => position.setX(first + i, x).setZ(first + i, z));
      // (the one range, however many frames go by before the tile is drawn)
      if (!position.updateRanges.length) position.addUpdateRange(first * 3, boats.length * 3);
      position.needsUpdate = true;
    }
    if (this.world.lampRevision !== this.revision) this.knock();
  }
  // The tiles whose cells changed
  build() {
    for (const key of this.dirty) {
      // (every lamp from the start, which its cell keeps dark: a cell's
      // windows are read with its block, and go in as it is shown)
      const cells = [...this.cells.values()].filter(cell => cell.tile === key), none = [], windows = cell => this.waiting.has(cell) ? none : cell.windows;
      const afloat = this.boats.get(key) ?? none, total = cells.reduce((n, cell) => n + cell.lamps.length + windows(cell).length, 0) / RECORD + afloat.length;
      let tile = this.tiles.get(key);
      if (!total) { if (tile) this.dropTile(key); continue; }
      const position = new Float32Array(total * 3), light = new Uint8Array(total * 4), facing = new Int8Array(total * 4), spots = [];
      let n = 0;
      for (const cell of cells) for (const list of [cell.lamps, windows(cell)]) for (let k = 0; k < list.length; k += RECORD, n++) {
        position[n * 3] = list[k]; position[n * 3 + 1] = list[k + 1]; position[n * 3 + 2] = list[k + 2];
        for (let c = 0; c < 3; c++) light[n * 4 + c] = Math.round(Math.min(1, list[k + 3 + c]) * 255);
        light[n * 4 + 3] = Math.min(255, Math.round(list[k + 6] / SIZE_STEP));
        facing[n * 4] = Math.round(list[k + 7] * 127); facing[n * 4 + 1] = Math.round(list[k + 8] * 127); facing[n * 4 + 2] = codeOf(list[k + 9], list[k], list[k + 2], cell.ix, cell.iz); facing[n * 4 + 3] = Math.round(list[k + 10] * 127);
        if (list[k + 9] === LAMP) spots.push(n);
      }
      for (const { x, z, model, bob } of afloat) {
        const { r, g, b } = ANCHOR_TINT.shown ??= shown(ANCHOR_TINT);
        position.set([x, WATER_LEVEL + mastOf(model), z], n * 3); light.set([r * 255, g * 255, b * 255, ANCHOR_SIZE / SIZE_STEP], n * 4);
        facing.set([0, 0, codeOf(ANCHOR, x, z, Math.floor(x / CITY_CELL), Math.floor(-z / CITY_CELL)), bob * 20], n++ * 4);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(afloat.length ? THREE.DynamicDrawUsage : THREE.StaticDrawUsage));
      geometry.setAttribute('light', new THREE.BufferAttribute(light, 4, true));
      geometry.setAttribute('facing', new THREE.BufferAttribute(facing, 4, true));
      geometry.computeBoundingSphere();
      if (!tile) {
        tile = { key, points: new THREE.Points(geometry, this.material), spots };
        tile.points.name = `city-lights-${key}`; tile.points.matrixAutoUpdate = false;
        tile.points.userData.ambientOcclusion = false;
        tile.points.onBeforeRender = this.bind; tile.points.frustumCulled = !afloat.length;
        this.tiles.set(key, tile); this.group.add(tile.points);
      } else { tile.points.geometry.dispose(); tile.points.geometry = geometry; tile.spots = spots; }
      // (a rebuilt tile has every lamp lit again: see knock)
      for (const [spot, knocked] of this.knocked) if (knocked.tile === tile) this.knocked.delete(spot);
      this.revision = -1;
    }
    this.dirty.clear();
  }
  // Before each render: a tile with boats is drawn if its lamps are in view,
  // or one of the boats, which may be well out of it
  cull(view) {
    for (const [key, boats] of this.boats) {
      const { points } = this.tiles.get(key) ?? {};
      if (points) points.visible = view.intersectsSphere(points.geometry.boundingSphere) || boats.some(({ x, z }) => view.containsPoint(spot.set(x, WATER_LEVEL + 3, z)));
    }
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
      if (!fog.bind(uniforms)) return;
    } else {
      // (a plain fog closes from near to far round the player; with none, nothing)
      uniforms.hazeOrigin.value = this.origin; uniforms.hazeHeight.value = this.level; uniforms.hazeMist.value = this.clear;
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
    this.group.removeFromParent(); this.lit.dispose();
    if (cellLit.map.value === this.lit) cellLit.reset();
    for (const key of [...this.tiles.keys()]) this.dropTile(key);
    this.material.dispose();
  }
}
