import * as THREE from 'three';
import { ROAD_LEVEL, PAVEMENT_LEVEL } from './world/city-route.js';
import { LAMP_LIGHT, LANTERN_LIGHT, lampMoment, lampTint } from './world/city-lights.js';
import { shopColour, shopGroup } from './world/city-glass.js';
import { ALWAYS, LIGHT_ON, LightMapPainter, lampOn, lightLevels, sendRows, shopHour, shopTurn } from './surface/light-map.js';
import { streetMap } from './surface/street-map.js';
import { HAZE_AMOUNT } from './player-fog.js';

// The lights near the player: what they light (painted into a map every
// surface reads, see surface/light-map.js), the glow round each, and by wet
// weather their reflections in the street. Three draws at most in the scene,
// none by day.
const STREET_LIMIT = 112, SHOP_LIMIT = 72, SIGNAL_LIMIT = 24, CAR_LIMIT = 30;
// How far off each kind is drawn (m). Past it the city's points take over (see CityLights).
const RANGE = 145, SHOP_RANGE = 100, SIGNAL_RANGE = 110, CAR_RANGE = 130;
// A knocked lamp or a new block aside, what stands still is gathered again after this much driving (m)
const MOVED = 6;
// How strong each light is on what it falls on
const SHOP_LIGHT = 3, BEAM_LIGHT = 7, TRAFFIC_BEAM = 4.4, TAIL_LIGHT = .3, SIGNAL_LIGHT = .5;
// The street the reflections lie on: over the pavement, and under medians and lawns
const WET_LEVEL = PAVEMENT_LEVEL + .015;
// (rad: five turns of one of the ripples' waves and six of the other)
const RIPPLES = Math.PI * 10;
const WALKER_LIGHT = new THREE.Color('#aebbe0').multiplyScalar(.3);
const HEAD_COLOUR = new THREE.Color('#fff0d2'), TAIL_COLOUR = new THREE.Color('#ff2a16');
const SIGNAL_COLOURS = ['#ff3520', '#ffab2e', '#36ffa0'].map(hex => new THREE.Color(hex));
const shown = colour => { const c = colour.getRGB({}, THREE.SRGBColorSpace); return [c.r, c.g, c.b]; };
const HEAD_SHOWN = shown(HEAD_COLOUR), TAIL_SHOWN = shown(TAIL_COLOUR), SIGNAL_SHOWN = SIGNAL_COLOURS.map(shown);
const UNLIT = new THREE.Color('#3a3f42'), forward = new THREE.Vector3(), corner = new THREE.Vector3(), matrix = new THREE.Matrix4();

// The haze's own uniforms and the lights', for both of the materials below
const SHARED = /* glsl */`
uniform vec3 hazeOrigin;
uniform vec4 hazeRange;
uniform vec2 hazeHeight;
uniform vec3 hazeMist;
attribute vec4 spot; // where the light is, and how wide its glow (m)
attribute vec4 glow; // its color as the display shows it, and its moment (see LIGHT_ON)
attribute vec4 aim;  // the way it faces (x, z: none all round), half its width (m), and how much of it the street sees
${HAZE_AMOUNT}
${LIGHT_ON}
// (gone at the end of its kind's range, where the city's points have taken over)
float shining( vec3 toEye ) {
	vec3 offset = spot.xyz - hazeOrigin;
	float faces = dot( aim.xy, aim.xy ) > 0.0 ? smoothstep( 0.0, 0.85, dot( aim.xy, normalize( toEye.xz ) ) ) : 1.0;
	return lightOn( glow.w ) * faces * ( 1.0 - smoothstep( 95.0, ${RANGE.toFixed(1)}, length( offset.xz ) ) ) * ( 1.0 - hazeAmount( offset, hazeRange, hazeHeight, hazeMist ) );
}`;
// A glow round each lamp: a tight core and a wide skirt, which rain, mist and
// snow in the air spread. It faces each eye, a little nearer than the lamp so
// that its post does not cut it in half.
const glowVertex = /* glsl */`
uniform vec3 air; // how strong, how much wider, and how much of it is skirt
varying vec2 vAt;
varying vec3 vGlow;
${SHARED}
void main() {
	vec3 toEye = cameraPosition - spot.xyz;
	float shine = spot.w > 0.0 ? shining( toEye ) * air.x : 0.0;
	vec4 mvPosition = viewMatrix * vec4( spot.xyz + normalize( toEye ) * min( spot.w * 0.2, 0.6 ), 1.0 );
	mvPosition.xy += position.xy * spot.w * 0.5 * air.y;
	vAt = position.xy; vGlow = glow.rgb * shine;
	gl_Position = shine > 0.002 ? projectionMatrix * mvPosition : vec4( 0.0, 0.0, 2.0, 1.0 );
}`;
const glowFragment = /* glsl */`
uniform vec3 air;
varying vec2 vAt;
varying vec3 vGlow;
void main() {
	float r2 = dot( vAt, vAt ), rim = max( 1.0 - r2, 0.0 );
	float core = exp( - 26.0 * air.y * air.y * r2 ), skirt = rim * rim * exp( - 3.0 * r2 );
	// (white hot in the middle)
	gl_FragColor = vec4( mix( vGlow, vec3( max( vGlow.r, max( vGlow.g, vGlow.b ) ) ), core * 0.45 ) * core * 0.85 + vGlow * ( skirt * air.z ), 1.0 );
}`;
// The light mirrored in the wet street: a quad lying on it for each, long
// toward the eye as a rough mirror draws a lamp out. Its place and size are
// worked out for each eye from the mirror's own law: half way in slope between
// the ways to the eye and to the light, spread by the street's roughness.
const SHOP = '#define SHOP_SILL 0.6\n#define SHOP_TOP 3.1';
const wetVertex = /* glsl */`
uniform vec4 wet; // how wet, how rough (a slope), seconds, and how much rain is falling
varying vec2 vPlace;
varying vec4 vSource; // the light from the street under it, and half its width
varying vec4 vShine;
varying vec2 vSide;
${SHOP}
${SHARED}
void main() {
	vec3 toEye = cameraPosition - spot.xyz;
	float c = cameraPosition.y - ${WET_LEVEL.toFixed(3)}, h = spot.y - ${WET_LEVEL.toFixed(3)}, d = length( toEye.xz );
	float shine = aim.w > 0.0 && c > 0.4 && h > 0.05 && ! isOrthographic ? shining( toEye ) * aim.w * wet.x : 0.0;
	vec2 way = - toEye.xz / max( d, 0.01 );
	float share = c / ( c + h ), reach = 4.4 * wet.y * d * d * c * h / pow( c + h, 3.0 );
	// (a shop's window is a tall light, from its sill to its top)
	bool shop = aim.z > 0.5;
	float from = max( d * c / ( c + ( shop ? SHOP_TOP : h ) ) - reach, 0.6 ), to = min( d * c / ( c + ( shop ? SHOP_SILL : h ) ) + reach, d + 0.3 ), wide = 4.4 * wet.y * c * h / ( c + h ) + aim.z * share + 0.12;
	// (nearer the eye than this the mirror would have to lean twice its roughness: nothing is seen there)
	from = max( from, c / tan( min( atan( shop ? SHOP_TOP : h, d ) + 2.0 * atan( 2.4 * wet.y ), 1.5 ) ) );
	vec2 side = vec2( - way.y, way.x );
	vPlace = cameraPosition.xz + way * mix( from, to, position.y * 0.5 + 0.5 ) + side * position.x * wide;
	vSource = vec4( spot.x, h, spot.z, aim.z ); vShine = vec4( glow.rgb, shine ); vSide = vec2( - aim.y, aim.x );
	gl_Position = shine > 0.004 ? projectionMatrix * viewMatrix * vec4( vPlace.x, ${WET_LEVEL.toFixed(3)}, vPlace.y, 1.0 ) : vec4( 0.0, 0.0, 2.0, 1.0 );
}`;
const wetFragment = /* glsl */`
uniform vec4 wet;
varying vec2 vPlace;
varying vec4 vSource;
varying vec4 vShine;
varying vec2 vSide;
${SHOP}
void main() {
	vec3 toEye = vec3( cameraPosition.x - vPlace.x, cameraPosition.y - ${WET_LEVEL.toFixed(3)}, cameraPosition.z - vPlace.y );
	vec3 toLight = vec3( vSource.x - vPlace.x, vSource.y, vSource.z - vPlace.y );
	// (a shop's window is as wide and tall as its front: the nearest of it to this point's own mirror line)
	if ( vSource.w > 0.5 ) {
		vec2 seen = - toEye.xz * vSource.y / toEye.y;
		toLight.xz += vSide * clamp( dot( seen - toLight.xz, vSide ), - vSource.w, vSource.w );
		toLight.y = clamp( toEye.y * length( toLight.xz ) / length( toEye.xz ), SHOP_SILL, SHOP_TOP );
	}
	vec3 V = normalize( toEye ), H = V + normalize( toLight );
	vec2 m = H.xz / H.y;
	// (the street is not flat: slow waves in it break the streak into pieces, and rain keeps them moving)
	vec2 p = vPlace;
	float beat = wet.z, steady = 1.0 / ( 1.0 + 0.022 * length( toEye.xz ) );
	float a = sin( p.x * 4.1 + p.y * 1.3 + 1.7 * sin( p.y * 1.9 ) + beat ), b = sin( p.y * 5.7 - p.x * 2.2 + 1.3 * sin( p.x * 1.3 + 2.0 ) - beat * 1.2 ), c = sin( p.x * 7.9 - p.y * 3.1 );
	m += vec2( a + 0.5 * c, b - 0.5 * c ) * ( wet.y * 0.2 * steady );
	// (and it is wetter in some places than others)
	float pool = 0.72 + 0.28 * sin( p.x * 0.43 + 1.9 * sin( p.y * 0.31 ) ) * sin( p.y * 0.37 + 1.4 * sin( p.x * 0.27 ) );
	float grazing = 1.0 - max( dot( V, normalize( H ) ), 0.0 ), glance = grazing * grazing;
	float mirrored = exp( - dot( m, m ) / ( wet.y * wet.y ) ) * ( 0.05 + 0.95 * glance * glance * grazing ) * pool;
	gl_FragColor = vec4( vShine.rgb * ( vShine.a * mirrored ), 1.0 );
}`;
const ADDED = { transparent: true, blending: THREE.AdditiveBlending, depthTest: true, depthWrite: false, toneMapped: false, fog: false };

// Where a car's lamps are on its model, two heads and two tails, from the
// marks on its body (see markedBody): the middle of each side's. A special
// model has none, and gets them by its size.
const lampPlaces = new Map();
function carLamps(car, spec, key, heads) {
  let lamps = lampPlaces.get(key);
  if (lamps) return lamps;
  const sums = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
  car.updateMatrixWorld(true); matrix.copy(car.matrixWorld).invert();
  car.traverse(mesh => {
    const part = mesh.geometry?.attributes.part, position = mesh.geometry?.attributes.position;
    if (!part || !position || mesh.isInstancedMesh) return;
    for (let i = 0; i < part.count; i++) {
      const kind = part.getY(i);
      if (kind < .5 || kind > 2.5) continue;
      corner.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).applyMatrix4(matrix);
      // (a cab's roof sign is lit as a headlamp is)
      if (kind < 1.5 ? corner.z > -spec.length * .3 : corner.z < spec.length * .3) continue;
      const sum = sums[(kind < 1.5 ? 0 : 2) + (corner.x > 0 ? 1 : 0)];
      sum[0] += corner.x; sum[1] += corner.y; sum[2] += corner.z; sum[3]++;
    }
  });
  lamps = sums.map(([x, y, z, n], i) => n ? [x / n, y / n, z / n + (i < 2 ? -.05 : .05)] : [(i % 2 ? .36 : -.36) * spec.width, .72, (i < 2 ? -.5 : .5) * spec.length]);
  lamps.heads = heads;
  lampPlaces.set(key, lamps);
  return lamps;
}
// Whether anything as tall as a building stands between two places on the
// plan: `walls` the convex pieces near them
function between(walls, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, long = dx * dx + dz * dz || 1;
  for (const wall of walls) {
    const t = Math.max(0, Math.min(1, ((wall.x - ax) * dx + (wall.z - az) * dz) / long)), ex = ax + dx * t - wall.x, ez = az + dz * t - wall.z;
    if (ex * ex + ez * ez > wall.reach * wall.reach) continue;
    const { corners } = wall;
    for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
      const p = corners[j], q = corners[i], sideP = dx * (p.z - az) - dz * (p.x - ax), sideQ = dx * (q.z - az) - dz * (q.x - ax);
      if (sideP > 0 === sideQ > 0) continue;
      const ux = q.x - p.x, uz = q.z - p.z, sideA = ux * (az - p.z) - uz * (ax - p.x), sideB = ux * (bz - p.z) - uz * (bx - p.x);
      if (sideA > 0 !== sideB > 0) return true;
    }
  }
  return false;
}

export class NightLighting {
  // (without a renderer nothing is painted: the tests)
  constructor(scene, renderer = null, { reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false } = {}) {
    this.renderer = renderer; this.calm = reducedMotion;
    this.painter = new LightMapPainter(STREET_LIMIT + SHOP_LIMIT + SIGNAL_LIMIT + CAR_LIMIT + 1);
    this.group = new THREE.Group(); this.group.name = 'night-lighting'; this.group.visible = false; this.group.matrixAutoUpdate = false; scene.add(this.group);
    this.transform = new THREE.Object3D(); this.color = new THREE.Color();
    this.lamps = []; this.shops = []; this.signals = []; this.walls = [];
    this.lastX = this.lastZ = Infinity; this.turn = 0; this.clock = 0; this.beat = 0; this.lampLevel = -1;
    this.brakes = new Float32Array(CAR_LIMIT * 2); this.speeds = new Float32Array(CAR_LIMIT * 2);
    this.townKey = new Float64Array(3).fill(-9); this.townWait = 0; this.townRevision = -1;
    // The lit underside of each street lamp's head
    this.lenses = new THREE.InstancedMesh(new THREE.BoxGeometry(.72, .065, .30), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), STREET_LIMIT);
    this.lenses.setColorAt(0, this.color.setScalar(1)); this.lenses.count = 0;
    // The glows and the reflections read the same rows: spot, glow and aim
    this.most = STREET_LIMIT + SHOP_LIMIT + SIGNAL_LIMIT + CAR_LIMIT * 4;
    this.rows = new THREE.InstancedInterleavedBuffer(new Float32Array(this.most * 12), 12).setUsage(THREE.DynamicDrawUsage);
    const quad = new THREE.PlaneGeometry(2, 2), haze = { hazeOrigin: { value: new THREE.Vector3() }, hazeRange: { value: new THREE.Vector4(1e9, 0, 1e9, 2e9) }, hazeHeight: { value: new THREE.Vector2(0, 1) }, hazeMist: { value: new THREE.Vector3(0, 1, 0) } };
    const lights = (name, vertexShader, fragmentShader, uniforms) => {
      const geometry = new THREE.InstancedBufferGeometry(); geometry.index = quad.index; geometry.setAttribute('position', quad.attributes.position);
      ['spot', 'glow', 'aim'].forEach((attribute, i) => geometry.setAttribute(attribute, new THREE.InterleavedBufferAttribute(this.rows, 4, i * 4)));
      geometry.instanceCount = 0;
      return new THREE.Mesh(geometry, new THREE.ShaderMaterial({ name, vertexShader, fragmentShader, uniforms: { ...haze, lightLevels, ...uniforms }, ...ADDED }));
    };
    this.halos = lights('LampGlows', glowVertex, glowFragment, { air: { value: new THREE.Vector3(1, 1, .3) } });
    this.streaks = lights('WetReflections', wetVertex, wetFragment, { wet: { value: new THREE.Vector4(0, .12, 0, 0) } });
    // (the street's reflections before anything that hangs over it)
    this.halos.renderOrder = 3; this.streaks.renderOrder = 2; this.streaks.material.side = THREE.DoubleSide;
    this.halos.name = 'street-light-halos'; this.lenses.name = 'street-light-lenses'; this.streaks.name = 'wet-reflections';
    for (const mesh of [this.lenses, this.halos, this.streaks]) {
      mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.userData.ambientOcclusion = false; mesh.visible = false; this.group.add(mesh);
    }
    this.haze = haze; this.halos.onBeforeRender = this.streaks.onBeforeRender = (renderer, scene) => this.bind(scene.fog);
    this.detail = 'high';
    // (a lost context takes the town's map with it)
    this.restored = () => this.townKey.fill(-9);
    renderer?.domElement?.addEventListener?.('webglcontextrestored', this.restored);
  }
  // The haze the scene is drawn with, whose own objects these then are
  bind(fog) {
    if (!fog?.isPlayerFog || this.haze.hazeRange.value === fog.range) return;
    this.haze.hazeOrigin.value = fog.origin; this.haze.hazeRange.value = fog.range; this.haze.hazeHeight.value = fog.height; this.haze.hazeMist.value = fog.mist;
    this.halos.material.uniformsNeedUpdate = this.streaks.material.uniformsNeedUpdate = true;
  }
  // The graphics level's id: the lowest paints a smaller map and mirrors only the lamps and signals
  setDetail(id) { this.detail = id; this.painter.setDetail(id); this.lastX = Infinity; }

  // Every frame, from the sky's state (see cityState)
  update(world, player, traffic, state) {
    const { lamps, beams: headlights = lamps, windowGlow = lamps, hour = 21, wetness = 0, snowCover = 0, mist = 0, rain = 0, snow = 0, clock = 0 } = state;
    const shopLight = windowGlow * windowGlow, lit = Math.max(lamps, headlights), any = lit > .001 || shopLight > .04;
    lightLevels.value.set(lamps, shopLight, shopHour(hour), this.calm ? 1 : 0);
    // (all of it drawn once by day too, behind the loading screen, so that dusk compiles nothing)
    const warm = Boolean(!this.warmed && this.renderer); this.warmed ||= warm;
    this.group.visible = lit > .001 || warm;
    if (!any && !warm) { this.painter.paint(null, 0, 0, false); return; }
    const origin = world.origin, x = player.car.position.x, z = player.car.position.z - origin, dt = Math.max(0, Math.min(.1, clock - this.clock));
    this.clock = clock;
    const wet = wetness > .04 ? THREE.MathUtils.smoothstep(wetness, .04, .8) * (1 - snowCover) : 0;
    const refresh = this.world !== world || this.center !== world.center || this.chunkCount !== world.chunks.size || this.lampRevision !== world.lampRevision
      || this.lastOrigin !== origin || Math.hypot(x - this.lastX, z - this.lastZ) > MOVED || (wet > 0 && !this.walled);
    if (refresh) this.gather(world, x, z, origin, wet > 0);
    this.look(x, z, dt, wet > 0);
    if (refresh || this.lampLevel !== lamps) this.lightLenses(lamps);
    // What moves or changes, after what stands still
    const splashes = this.painter.splashes, still = this.lamps.length + this.shops.length;
    let row = still, splash = still;
    for (const signal of this.signals) {
      const at = this.signalNow(signal);
      if (at < 0 || lit <= .001) continue;
      const [r, g, b] = SIGNAL_SHOWN[at], lens = signal.lenses[at], c = SIGNAL_COLOURS[at];
      this.row(row++, lens.x, lens.y, lens.z + origin, 2.2, r * lit, g * lit, b * lit, ALWAYS, signal.dx, signal.dz, .1, signal.seen ?? 1);
      splashes.set(splash++, lens.x + signal.dx * 2, lens.z + signal.dz * 2 + origin, 6, 6, 0, 1, 0, 5, c.r * SIGNAL_LIGHT * lit, c.g * SIGNAL_LIGHT * lit, c.b * SIGNAL_LIGHT * lit, ALWAYS);
    }
    if (headlights > .001) {
      this.cars = 0;
      // Formula cars have only a rear rain light, a helicopter only its
      // beacon, and up in the air a plane's landing lights reach no street
      if (player.nightLights.length > (player.pilot ? 1 : 0) && !player.airborne) { if (this.addCar(player.car, player.spec, `own:${player.carId}`, player.nightLights.length > 1, 0, player.speed ?? 0, dt, headlights, x, z, origin, traffic, row, splash)) { row += 4; splash++; } }
      if (traffic.enabled) for (let i = 0; i < traffic.vehicles.length && this.cars < CAR_LIMIT; i++) {
        const car = traffic.vehicles[i];
        if (this.addCar(car.car, car.spec, car.spec.name, true, i + 1, car.speed ?? 0, dt, headlights, x, z, origin, traffic, row, splash)) { row += 4; splash++; }
      }
    }
    // (on foot, a little light of their own: in the middle of a wide junction no lamp reaches them)
    if (player.walker && lamps > .001) splashes.set(splash++, x, z + origin, 8, 8, 0, 1, 0, 3, WALKER_LIGHT.r * lamps, WALKER_LIGHT.g * lamps, WALKER_LIGHT.b * lamps, ALWAYS);
    splashes.count = splash; splashes.changed(refresh ? 0 : still);
    this.halos.geometry.instanceCount = this.streaks.geometry.instanceCount = row;
    sendRows(this.rows, refresh || this.looked ? 0 : still, row);
    this.halos.visible = row > 0; this.lenses.visible = this.lamps.length > 0 && lamps > .001;
    this.streaks.visible = row > 0 && wet > .01;
    if (warm) { this.lenses.count ||= 1; this.halos.geometry.instanceCount = this.streaks.geometry.instanceCount = Math.max(1, row); for (const mesh of this.group.children) mesh.visible = true; }
    // (drops and mist in the air spread a glow, and take some of its core)
    const spread = Math.min(1, mist + rain * .55 + snow * .4);
    this.halos.material.uniforms.air.value.set(.85 + .25 * spread, 1 + 1.5 * spread, .2 + .16 * spread);
    // (added up, not the time multiplied by the rain, which would race as the rain changed. Both waves come round in RIPPLES)
    if (!this.calm) this.beat = (this.beat + dt * 4 * rain) % RIPPLES;
    this.streaks.material.uniforms.wet.value.set(wet * .9, .085 + .03 * rain, this.beat, 0);
    this.paintTown(world, origin, warm);
    this.painter.paint(this.renderer, x, player.car.position.z, any, warm);
  }
  // The lamps, shops and signals round the player, nearest first, and while
  // the street mirrors them (`walls`) the buildings that may stand in the way
  gather(world, x, z, origin, walls) {
    this.world = world; this.center = world.center; this.chunkCount = world.chunks.size; this.lampRevision = world.lampRevision;
    this.lastX = x; this.lastZ = z; this.lastOrigin = origin;
    const lamps = [], shops = [], signals = [], near = (list, light, range) => { const distance = Math.hypot(light.x - x, light.z - z); if (distance < range) list.push({ light, distance }); };
    this.walls.length = 0; this.walled = walls;
    for (const chunk of world.chunks.values()) {
      for (const lamp of chunk.features.lamps ?? []) if (!lamp.item?.render?.hidden) near(lamps, lamp, RANGE);
      for (const shop of chunk.features.shopLights ?? []) near(shops, shop, SHOP_RANGE);
      for (const signal of this.signalsOf(chunk)) near(signals, signal, SIGNAL_RANGE);
      const bounds = walls && chunk.collisionBounds;
      if (bounds && x + RANGE > bounds.minX && x - RANGE < bounds.maxX && z + RANGE > bounds.minZ && z - RANGE < bounds.maxZ) {
        for (const wall of chunk.features.colliders) if (wall.corners && !wall.parked && !wall.shape && wall.top > ROAD_LEVEL + 4 && (wall.x - x) ** 2 + (wall.z - z) ** 2 < (RANGE + wall.reach) ** 2) this.walls.push(wall);
      }
    }
    const nearest = (list, most) => list.sort((a, b) => a.distance - b.distance).slice(0, most).map(entry => entry.light);
    this.lamps = nearest(lamps, STREET_LIMIT); this.shops = nearest(shops, SHOP_LIMIT); this.signals = nearest(signals, SIGNAL_LIMIT);
    const splashes = this.painter.splashes;
    this.lamps.forEach((lamp, i) => {
      const lantern = lamp.kind === 'lantern', strength = lantern ? LANTERN_LIGHT : LAMP_LIGHT, size = lantern ? 9 : 0;
      lamp.tint ??= lampTint(-lamp.z, lamp.x, lamp.kind); lamp.shown ??= shown(lamp.tint); lamp.moment ??= lampMoment(lamp.x, lamp.z);
      const { tint } = lamp;
      splashes.set(i, lamp.x, lamp.z + origin, size || 14, size || 18, Math.sin(lamp.yaw), Math.cos(lamp.yaw), 0, lantern ? 8 : 13, tint.r * strength, tint.g * strength, tint.b * strength, lamp.moment);
      this.row(i, lamp.x, lamp.y - .04, lamp.z + origin, lantern ? 3 : 4.4, ...lamp.shown, lamp.moment, 0, 0, .25, lamp.seen ?? 0);
      const t = this.transform; t.position.set(lamp.x, lamp.y, lamp.z + origin); t.rotation.set(0, lamp.yaw, 0); t.updateMatrix(); this.lenses.setMatrixAt(i, t.matrix);
    });
    this.lenses.count = this.lamps.length; this.lenses.instanceMatrix.needsUpdate = true;
    // (a shop's after the lamps', in the same draws: no glow of its own, but a reflection)
    const mirrored = this.detail === 'basic' ? 0 : 1;
    this.shops.forEach((shop, k) => {
      const i = this.lamps.length + k, nx = Math.sin(shop.yaw), nz = Math.cos(shop.yaw), c = shopColour(shop.light), moment = -1 - shopGroup(shop.light);
      splashes.set(i, shop.x + nx * 1.7, shop.z + nz * 1.7 + origin, shop.width / 2 + 1, 3.6, nx, nz, 1, 0, c.r * SHOP_LIGHT, c.g * SHOP_LIGHT, c.b * SHOP_LIGHT, moment);
      shop.shown ??= shown(c);
      this.row(i, shop.x - nx * 1.7, (shop.ground ?? PAVEMENT_LEVEL) + 2, shop.z - nz * 1.7 + origin, 0, shop.shown[0] * .4, shop.shown[1] * .4, shop.shown[2] * .4, moment, nx, nz, shop.width / 2, mirrored);
    });
  }
  row(i, x, y, z, size, r, g, b, moment, dx, dz, wide, seen) {
    const a = this.rows.array, o = i * 12;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = size; a[o + 4] = r; a[o + 5] = g; a[o + 6] = b; a[o + 7] = moment; a[o + 8] = dx; a[o + 9] = dz; a[o + 10] = wide; a[o + 11] = seen;
  }
  // A lamp round the corner is not mirrored in the street here. A few are
  // looked at each frame, and each comes and goes over a moment.
  look(x, z, dt, wet) {
    this.looked = false;
    if (!wet) return;
    const { lamps, signals } = this, count = lamps.length + signals.length;
    for (let k = 0; k < Math.min(5, count); k++) { this.turn = (this.turn + 1) % count; const light = this.turn < lamps.length ? lamps[this.turn] : signals[this.turn - lamps.length]; light.open = !between(this.walls, x, z, light.x, light.z); }
    for (let i = 0; i < count; i++) {
      const light = i < lamps.length ? lamps[i] : signals[i - lamps.length];
      light.open ??= !between(this.walls, x, z, light.x, light.z);
      const to = light.open ? 1 : 0, was = light.seen;
      light.seen = was === undefined ? to : was + (to - was) * Math.min(1, dt * 3.5);
      if (Math.abs(light.seen - to) < .01) light.seen = to;
      if (light.seen !== was) { this.looked = true; if (i < lamps.length) this.rows.array[i * 12 + 11] = light.seen; }
    }
  }
  lightLenses(level) {
    this.lampLevel = level;
    this.lamps.forEach((lamp, i) => this.lenses.setColorAt(i, this.color.copy(UNLIT).lerp(lamp.tint, lampOn(level, lamp.moment, this.calm))));
    if (this.lenses.instanceColor) this.lenses.instanceColor.needsUpdate = true;
  }
  // A block's signal heads: where each lens is and the way it faces
  signalsOf(chunk) {
    const { signalMesh: mesh } = chunk;
    if (!mesh) return [];
    if (chunk.signalLamps) return chunk.signalLamps;
    return chunk.signalLamps = chunk.features.signals.map(signal => {
      const lenses = signal.indices.map(index => { mesh.getMatrixAt(index, matrix); const e = matrix.elements; return { x: e[12] + mesh.position.x + chunk.east, y: e[13] + mesh.position.y, z: e[14] + mesh.position.z - chunk.start, index }; });
      const e = matrix.elements, long = Math.hypot(e[8], e[10]) || 1;
      return { mesh, lenses, x: lenses[1].x, z: lenses[1].z, dx: e[8] / long, dz: e[10] / long };
    });
  }
  // Which of its three lamps is lit (see animateSignals), or -1 of one knocked down
  signalNow({ mesh, lenses }) {
    const c = mesh.instanceColor?.array, m = mesh.instanceMatrix.array;
    if (!c) return -1;
    for (let i = 0; i < 3; i++) { const o = lenses[i].index; if (c[o * 3] + c[o * 3 + 1] + c[o * 3 + 2] > .6 && m[o * 16] * m[o * 16] + m[o * 16 + 2] * m[o * 16 + 2] > 0) return i; }
    return -1;
  }
  // One car's lamps: their glows (four rows) and its splash on the street
  addCar(car, spec, key, heads, id, speed, dt, level, x, z, origin, traffic, row, splash) {
    const { position } = car, px = position.x, pz = position.z, distance = Math.hypot(px - x, pz - origin - z);
    if (distance >= CAR_RANGE || !car.visible && id) return false;
    this.cars++;
    const lamps = carLamps(car, spec, key, heads), { quaternion } = car;
    // (its brake lamps: while it slows, and while it stands)
    if (dt > 0) { const slowing = (this.speeds[id] - speed) / dt > 1.6 || Math.abs(speed) < .4 ? 1 : 0; this.brakes[id] += (slowing - this.brakes[id]) * Math.min(1, dt * 9); this.speeds[id] = speed; }
    const brake = this.brakes[id], near = 1 - THREE.MathUtils.smoothstep(distance, 95, CAR_RANGE);
    forward.set(0, 0, -1).applyQuaternion(quaternion); forward.y = 0; forward.normalize();
    const fx = forward.x, fz = forward.z, head = heads ? level * near : 0, tail = car.userData.flies ? 0 : level * near * (.4 + .5 * brake), mirrored = this.detail === 'basic' ? 0 : 1;
    for (let i = 0; i < 4; i++) {
      const lamp = lamps[i], front = i < 2, [r, g, b] = front ? HEAD_SHOWN : TAIL_SHOWN, k = front ? head : tail, way = front ? 1 : -1;
      corner.set(lamp[0], lamp[1], lamp[2]).applyQuaternion(quaternion);
      this.row(row + i, px + corner.x, position.y + corner.y, pz + corner.z, front ? 2 : .8 + .4 * brake, r * k, g * k, b * k, ALWAYS, fx * way, fz * way, .16, k > 0 ? mirrored : 0);
    }
    const reach = this.clear(px, pz, fx, fz, spec, id, traffic, origin), deep = (spec.length + 53) / 2;
    this.painter.splashes.set(splash, px + fx * 19.5, pz + fz * 19.5, 8, deep, fx, fz, 2 + spec.length, head * (id ? TRAFFIC_BEAM : BEAM_LIGHT), TAIL_COLOUR.r * TAIL_LIGHT * tail * 2, TAIL_COLOUR.g * TAIL_LIGHT * tail * 2, TAIL_COLOUR.b * TAIL_LIGHT * tail * 2, reach);
    return true;
  }
  // How far a car's beams go before the next car or a housefront takes them (m from its bumper)
  clear(px, pz, fx, fz, spec, id, traffic, origin) {
    let reach = 46;
    if (traffic.enabled) for (let i = 0; i < traffic.vehicles.length; i++) {
      if (i + 1 === id) continue;
      const { car, spec: { length } } = traffic.vehicles[i], dx = car.position.x - px, dz = car.position.z - pz, along = dx * fx + dz * fz - spec.length / 2 - length / 2;
      if (along > 0 && along + 4 < reach && Math.abs(dx * fz - dz * fx) < 1.5) reach = along + 4;
    }
    for (let way = 2; way < reach; way += 3) { const from = way + spec.length / 2; if (streetMap.builtAt(px + fx * from, origin - pz - fz * from)) return Math.min(reach, way + 4); }
    return reach;
  }
  // The town's map again, once enough lamps have come on or gone out since the last
  paintTown(world, origin, warm) {
    const town = world.lights;
    if (!town?.splashes) return;
    const levels = lightLevels.value, last = this.townKey, turn = shopTurn(levels.z), change = Math.abs(levels.x - last[0]) + Math.abs(levels.y - last[1]) + Math.min(2, Math.abs(turn - last[2]) * 2);
    this.townWait++;
    const grown = this.townRevision !== town.townRevision;
    if (!warm && change < .25 && !(this.townWait > 14 && change > .02) && !(this.townWait > 40 && change > .002) && !(this.townWait > 90 && grown)) return;
    if (grown) { this.townRevision = town.townRevision; this.townBounds = town.splashes(this.painter.townSplashes); }
    this.townWait = 0; last[0] = levels.x; last[1] = levels.y; last[2] = turn;
    if (this.townBounds) this.painter.paintTown(this.renderer, this.townBounds, origin);
  }
  dispose() {
    this.renderer?.domElement?.removeEventListener?.('webglcontextrestored', this.restored);
    this.group.removeFromParent(); this.painter.dispose();
    for (const mesh of this.group.children) { mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose?.(); }
  }
}
