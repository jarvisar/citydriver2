import * as THREE from 'three';

// The light of the street on whatever stands in it: road, walls, trees, cars
// and people. Lamps, lit shop windows and cars' lamps are painted from above
// into a small map round the player each frame (see NightLighting), and every
// lit surface reads it once. So a hundred lamps cost what one does, and none
// is a real light: those would be worked out one by one in every pixel, and
// compile every program again.
//
// The map holds the light at the ground: in red, green and blue the lamps'
// own color, and in alpha the headlights', which light only what is low. A
// face reads it REACH m in front of itself, so the side of a tree or a
// building toward a lamp is bright, the side away from it dark, and nothing
// leaks through to the yard behind.
//
// Past it lies the town's map: every lamp and shop of the island, painted
// coarsely, and only again when some of them come on or go out. The near map
// fades into it at its own edge, so a surface reads one or the other and
// never sees where they meet, and from the air the streets are lit to the
// horizon.
export const SPAN = 168;
// (texels a side, by the graphics level: at High half a meter each, which a headlight's beam needs to look smooth)
const SIZES = { high: 384, balanced: 320, smooth: 256, basic: 144 }, TOWN_TEXEL = 6, TOWN_MOST = 1024;
// The near map gives way to the town's between these (m from the player)
const EDGE = [58, 80];
const REACH = 2.4, GROUND = 24;
// How high a street lamp's head is over the ground, and over which height nothing is lit (m)
const HEAD = 7.4, TOP = 36;
const place = new THREE.Vector4(0, 0, 1 / SPAN, 0), townPlace = new THREE.Vector4(0, 0, 0, 0), HEADLIGHTS = new THREE.Color('#ffeccb');
export const lightMap = {
  span: SPAN, edge: EDGE,
  uniforms: { lampMap: { value: null }, lampMapPlace: { value: place }, townMap: { value: null }, townMapPlace: { value: townPlace } },
};

// When a light is on. A street lamp has a moment of its own (0 to 1, by where
// it stands), and comes on as the city's `level` passes it, with a flicker
// first; the same for the lamp up close, its point far off and its pool. A
// shop has a number: 0 stays open all night, and so does every sixth of the
// rest, the others closing one by one round midnight and opening again toward
// morning. `hour` counts from noon.
const FLICKER = .06, CLOSES = 11.2, OPENS = 17.1, LASTS = .035;
const clamp = value => Math.max(0, Math.min(1, value)), ease = (from, to, value) => { const t = clamp((value - from) / (to - from)); return t * t * (3 - 2 * t); };
export function lampOn(level, moment, calm = false) {
  const t = clamp((level - moment * (1 - FLICKER * 1.5)) / FLICKER);
  return calm ? ease(0, 1, t) : ease(0, .2, t) * (1 - .8 * ease(.24, .36, t) * (1 - ease(.46, .6, t))) * (.7 + .3 * ease(.5, 1, t));
}
export const shopHour = hour => (hour + 12) % 24;
export function shopOpen(since, group) {
  if (group % 6 === 0) return 1;
  const share = group / 32;
  return Math.max(1 - ease(0, LASTS, since - CLOSES - share * 2.1), ease(0, LASTS, since - OPENS - (share * 7 % 1) * 2));
}
// Moves on only while shops are closing or opening
export const shopTurn = since => Math.max(CLOSES, Math.min(CLOSES + 2.1 + LASTS, since)) + Math.max(OPENS, Math.min(OPENS + 2 + LASTS, since));
export const LIGHT_ON = /* glsl */`
uniform vec4 lightLevels; // the street lamps' (0 to 1), the shops', hours since noon, and 1 for no flicker
float lampTurn( float moment ) { return clamp( ( lightLevels.x - moment * ${(1 - FLICKER * 1.5).toFixed(3)} ) / ${FLICKER.toFixed(3)}, 0.0, 1.0 ); }
float lampSteady( float moment ) { return smoothstep( 0.0, 1.0, lampTurn( moment ) ); }
float lampOn( float moment ) {
	float t = lampTurn( moment );
	if ( lightLevels.w > 0.5 ) return smoothstep( 0.0, 1.0, t );
	return smoothstep( 0.0, 0.2, t ) * ( 1.0 - 0.8 * smoothstep( 0.24, 0.36, t ) * ( 1.0 - smoothstep( 0.46, 0.6, t ) ) ) * ( 0.7 + 0.3 * smoothstep( 0.5, 1.0, t ) );
}
float shopOpen( float group ) {
	if ( mod( group + 0.5, 6.0 ) < 1.0 ) return 1.0;
	float share = group / 32.0;
	return max( 1.0 - smoothstep( 0.0, ${LASTS.toFixed(3)}, lightLevels.z - ${CLOSES.toFixed(1)} - share * 2.1 ), smoothstep( 0.0, ${LASTS.toFixed(3)}, lightLevels.z - ${OPENS.toFixed(1)} - fract( share * 7.0 ) * 2.0 ) );
}
// (a lamp's moment is 0 to 1, a shop's number is kept as -1 less than it, and 2 is a light worked out elsewhere)
float lightOn( float moment ) { return moment > 1.5 ? 1.0 : moment >= 0.0 ? lampOn( moment ) : shopOpen( - 1.0 - moment ) * lightLevels.y; }`;
export const ALWAYS = 2;
// How far each cell of the city has its lights on, a texel each: none until
// something is drawn there for them to stand on (see CityLights.show, whose
// map it is). A place is in the cell it lies in, or the one `off` cells from it.
const EVERY = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat); EVERY.needsUpdate = true;
export const cellLit = {
  map: { value: EVERY }, place: { value: new THREE.Vector4(0, 0, 1, 1) },
  reset() { this.map.value = EVERY; this.place.value.set(0, 0, 1, 1); },
};
export const CELL_LIT = /* glsl */`
uniform sampler2D cellLit;
uniform vec4 cellLitPlace; // its corner (along x and against z), and one over its width and depth (m)
float cellOn( vec2 at, vec2 off ) { return texture2D( cellLit, ( vec2( at.x, - at.y ) - cellLitPlace.xy ) * cellLitPlace.zw + off / vec2( textureSize( cellLit, 0 ) ) ).r; }`;
// One set, shared by whatever goes by it
export const lightLevels = { value: new THREE.Vector4(0, 0, 0, 0) };

// For any shader, vertex or fragment (rain and snow are lit by it too): the
// lamps' light at a place on the ground (x, z), nothing outside the near map
export const LAMPS_AT = /* glsl */`
uniform highp sampler2D lampMap;
uniform vec4 lampMapPlace;   // its middle (x, z), one over its span (m), its strength
vec4 lampsAt( vec2 at ) {
	vec2 way = ( at - lampMapPlace.xy ) * lampMapPlace.z;
	float edge = max( abs( way.x ), abs( way.y ) );
	if ( edge > 0.5 || lampMapPlace.w <= 0.0 ) return vec4( 0.0 );
	return texture2D( lampMap, vec2( way.x, - way.y ) + 0.5 ) * ( lampMapPlace.w * ( 1.0 - smoothstep( 0.4, 0.5, edge ) ) );
}`;
const vec = color => `vec3( ${color.r.toFixed(4)}, ${color.g.toFixed(4)}, ${color.b.toFixed(4)} )`;
// The plain surfaces' (see plain.js): the same two maps, and little else
export const PLAIN_LIGHT = /* glsl */`
${LAMPS_AT}
uniform sampler2D townMap;
uniform vec4 townMapPlace;
vec3 lampLight( vec3 place, vec3 normal ) {
	if ( lampMapPlace.w <= 0.0 ) return vec3( 0.0 );
	float up = place.y - ${GROUND.toFixed(1)}, over = max( up - 3.5, 0.0 ) * 0.25;
	vec2 at = place.xz + normal.xz * ${REACH.toFixed(1)}, way = ( at - lampMapPlace.xy ) * lampMapPlace.z;
	vec4 lamps;
	if ( max( abs( way.x ), abs( way.y ) ) < 0.496 ) lamps = texture2D( lampMap, vec2( way.x, - way.y ) + 0.5 );
	else lamps = vec4( texture2D( townMap, ( at - townMapPlace.xy ) * townMapPlace.zw ).rgb * ( 1.0 + 2.4 * smoothstep( 0.5, 2.0, length( way ) ) ), 0.0 );
	return ( lamps.rgb * ( 0.8 - 0.1 * max( up, 0.0 ) * abs( normal.y ) ) + ${vec(HEADLIGHTS)} * ( lamps.a * step( up, 2.4 ) * step( - 1.5, up ) ) ) / ( 1.0 + over * over );
}`;
export const LIGHT_MAP = /* glsl */`
${LAMPS_AT}
uniform sampler2D townMap;
uniform vec4 townMapPlace;   // its corner (x, z), and one over its width and depth (m)
vec3 lampLight( vec3 place, vec3 normal ) {
	float up = place.y - ${GROUND.toFixed(1)};
	if ( lampMapPlace.w <= 0.0 || up > ${TOP.toFixed(1)} ) return vec3( 0.0 );
	vec2 at = place.xz + normal.xz * ${REACH.toFixed(1)}, way = ( at - lampMapPlace.xy ) * lampMapPlace.z;
	bool near = max( abs( way.x ), abs( way.y ) ) < 0.496;
	vec4 lamps;
	if ( near ) lamps = texture2D( lampMap, vec2( way.x, - way.y ) + 0.5 );
	// (stronger far off and from the air, where a street is a few pixels of asphalt between roofs)
	else lamps = vec4( texture2D( townMap, ( at - townMapPlace.xy ) * townMapPlace.zw ).rgb * ( 1.0 + 2.4 * smoothstep( 0.5, 2.0, length( way ) ) ), 0.0 );
	lamps.rgb *= 1.0 + 1.3 * smoothstep( 25.0, 90.0, cameraPosition.y - place.y );
	// Up a wall it falls away over the lamps' heads. A level face is lit from
	// above under them and from beneath over them, so crowns glow from below
	// and roofs stay dark.
	float over = max( up - 3.5, 0.0 ) * 0.2, flat_ = length( normal.xz );
	float lean = clamp( ( ${HEAD.toFixed(1)} - up ) * 0.16, - 0.45, 1.0 );
	float facing = 0.8 * flat_ + max( normal.y * lean, 0.0 ) + 0.08;
	float below = 1.0 - 0.75 * smoothstep( 0.5, 4.0, - up );
	vec3 light = lamps.rgb * ( facing * below * ( 1.0 - up * ${(1 / TOP).toFixed(4)} * step( 0.0, up ) ) / ( 1.0 + over * over ) );
	// (headlights are set low: they light the road, and stand on a wall to a little over a car's height, and pass over the water)
	lamps.a *= smoothstep( - 2.0, - 0.8, up );
	return light + ${vec(HEADLIGHTS)} * ( lamps.a * mix( 1.0 - smoothstep( 0.9, 2.7, up ), 1.0 - smoothstep( 0.2, 0.6, up ), max( normal.y, 0.0 ) ) );
}`;

// Splashes of light on the ground, all in one draw: a street lamp's pool,
// a shop window's patch, and a car's two beams with the red behind it
//   at: its middle (x, z), and half its width and depth (m)
//   turn: which way its depth runs (z, x), its kind (0, 1, or 2 and a car's length), and how tight it is or how strong the beams
//   light: its color, and its moment (see LIGHT_ON) or for a car how far its beams reach
const splashVertex = /* glsl */`
attribute vec4 at;
attribute vec4 turn;
attribute vec4 light;
uniform vec4 frame; // the map's middle, and two over its width and depth
varying vec2 vAt;
varying vec2 vPlace;
varying vec4 vLight;
varying vec4 vKind;
${LIGHT_ON}
${CELL_LIT}
void main() {
	vec2 q = position.xy * at.zw;
	vPlace = at.xy + vec2( turn.x * q.x + turn.y * q.y, turn.x * q.y - turn.y * q.x );
	bool car = turn.z >= 2.0;
	vAt = car ? vec2( q.x, q.y + at.w - 7.0 - ( turn.z - 2.0 ) ) : position.xy;
	vLight = vec4( light.rgb * ( car ? 1.0 : lightOn( light.w ) * cellOn( at.xy, vec2( 0.0 ) ) ), light.w );
	vKind = vec4( turn.zw, at.z, 0.0 );
	vec2 way = ( vPlace - frame.xy ) * frame.zw;
	gl_Position = vec4( way.x, - way.y, 0.0, 1.0 );
}`;
const splashFragment = /* glsl */`
uniform vec3 middle; // the player's place, and 1 for the near map
uniform float soften;
varying vec2 vAt;
varying vec2 vPlace;
varying vec4 vLight;
varying vec4 vKind;
void main() {
	float edge = middle.z > 0.0 ? 1.0 - smoothstep( ${EDGE[0].toFixed(1)}, ${EDGE[1].toFixed(1)}, distance( vPlace, middle.xy ) ) : 1.0;
	if ( vKind.x >= 2.0 ) {
		// Ahead of the bumper two beams, each spreading as it goes, brightest a
		// car's length off, and cut short at whatever is in the way. Behind it the
		// tail lamps' red.
		float ahead = vAt.y, wide = 0.8 + 0.08 * max( ahead, 0.0 ), apart = 0.6 + 0.07 * max( ahead, 0.0 );
		vec2 beams = ( vec2( vAt.x ) + vec2( apart, - apart ) ) / wide;
		float beam = dot( exp( - beams * beams ), vec2( 1.0 ) ) * smoothstep( 0.2, 4.0, ahead ) * ( 1.0 - smoothstep( vLight.w - 5.0, vLight.w, ahead ) );
		beam /= 1.0 + ahead * ahead * 0.0038;
		vec2 back = vec2( vAt.x * 0.42, ( ahead + vKind.x - 2.0 + 0.9 ) * 0.34 );
		float red = exp( - dot( back, back ) ) * ( 1.0 - smoothstep( -0.4, 0.6, ahead + vKind.x - 2.0 ) );
		gl_FragColor = vec4( vLight.rgb * red, beam * vKind.y ) * edge;
		return;
	}
	float strength;
	if ( vKind.x > 0.5 ) {
		// (from the glass out, spreading, brightest at the sill)
		float out_ = vAt.y * 0.5 + 0.5, side = 1.0 - smoothstep( 1.0 - 0.75 * out_ - 1.0 / vKind.z, 1.0, abs( vAt.x ) );
		strength = side * ( 1.0 - out_ ) * exp( - 1.6 * out_ ) * smoothstep( 0.0, 0.12, out_ );
	} else {
		// A lamp's falls off as light does, with nothing left at the rim
		float r2 = dot( vAt, vAt ), rim = max( 1.0 - r2, 0.0 ), tight = vKind.y / ( 1.0 + soften );
		strength = rim * rim * pow( 1.0 + r2 * tight, - 1.5 ) / ( 1.0 + soften * 0.8 );
	}
	gl_FragColor = vec4( vLight.rgb * ( strength * edge ), 0.0 );
}`;
const groundVertex = /* glsl */`
uniform vec4 frame;
varying vec2 vPlace;
void main() { vPlace = frame.xy + vec2( position.x, - position.y ) / frame.zw; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;
// (what the town's map has, under the near map's own lights from its edge out)
const groundFragment = /* glsl */`
uniform vec3 middle;
uniform sampler2D town;
uniform vec4 townPlace;
varying vec2 vPlace;
void main() {
	float edge = smoothstep( ${EDGE[0].toFixed(1)}, ${EDGE[1].toFixed(1)}, distance( vPlace, middle.xy ) );
	gl_FragColor = vec4( edge > 0.0 ? texture2D( town, ( vPlace - townPlace.xy ) * townPlace.zw ).rgb * edge : vec3( 0.0 ), 0.0 );
}`;
const ADDED = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor };
const FLAT = { depthTest: false, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide };
export const SPLASH = ['at', 'turn', 'light'];

// Rows `from` to `to` of an interleaved buffer are to go to the card. (One
// range, grown until it is sent: a frame may work them out more than once.)
export function sendRows(rows, from, to) {
  if (to <= from) return;
  const [range] = rows.updateRanges, start = from * rows.stride, end = to * rows.stride;
  if (range) { const last = Math.max(range.start + range.count, end); range.start = Math.min(range.start, start); range.count = last - range.start; } else rows.addUpdateRange(start, end - start);
  rows.needsUpdate = true;
}

// Any number of splashes, written as rows of twelve numbers (see SPLASH)
export class Splashes {
  constructor(count, material) {
    const quad = new THREE.PlaneGeometry(2, 2);
    this.geometry = new THREE.InstancedBufferGeometry(); this.geometry.index = quad.index; this.geometry.setAttribute('position', quad.attributes.position);
    this.mesh = new THREE.Mesh(this.geometry, material); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false;
    this.room(count); this.count = 0;
  }
  room(count) {
    if (count <= (this.most ?? -1)) return;
    // (another buffer has another geometry's vertex state: three makes it anew on a change of attributes)
    this.geometry.dispose(); this.most = count;
    this.rows = new THREE.InstancedInterleavedBuffer(new Float32Array(count * 12), 12).setUsage(THREE.DynamicDrawUsage);
    SPLASH.forEach((name, i) => this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.rows, 4, i * 4)));
  }
  get count() { return this.geometry.instanceCount; }
  set count(count) { this.geometry.instanceCount = count; this.mesh.visible = count > 0; }
  // Row `i`: middle, half extents, the way its depth runs, kind, tightness, color and moment
  set(i, x, z, wide, deep, alongX, alongZ, kind, tight, r, g, b, moment) {
    const a = this.rows.array, o = i * 12;
    a[o] = x; a[o + 1] = z; a[o + 2] = wide; a[o + 3] = deep; a[o + 4] = alongZ; a[o + 5] = alongX; a[o + 6] = kind; a[o + 7] = tight; a[o + 8] = r; a[o + 9] = g; a[o + 10] = b; a[o + 11] = moment;
  }
  // The rows from `first` on have changed
  changed(first = 0) { sendRows(this.rows, first, this.count); }
  dispose() { this.geometry.dispose(); }
}

export class LightMapPainter {
  constructor(count) {
    // (half floats, so overlapping lamps add up without steps or a ceiling)
    this.near = this.target(SIZES.high, SIZES.high, 'lamp-light'); this.town = null;
    lightMap.uniforms.lampMap.value = this.near.texture;
    // (the town's lamps come on steadily: painted every few frames, it caught each at moments of its flicker)
    this.townLevels = { value: new THREE.Vector4(0, 0, 0, 1) };
    const splash = (levels = lightLevels) => new THREE.ShaderMaterial({ name: 'LampSplashes', uniforms: { lightLevels: levels, cellLit: cellLit.map, cellLitPlace: cellLit.place, frame: { value: new THREE.Vector4() }, middle: { value: new THREE.Vector3() }, soften: { value: 0 } }, vertexShader: splashVertex, fragmentShader: splashFragment, transparent: true, ...ADDED, ...FLAT });
    this.camera = new THREE.Camera(); this.scene = new THREE.Scene(); this.townScene = new THREE.Scene();
    this.scene.matrixAutoUpdate = this.townScene.matrixAutoUpdate = false;
    this.splashes = new Splashes(count, splash()); this.townSplashes = new Splashes(1, splash(this.townLevels));
    this.splashes.mesh.name = 'lamp-splashes'; this.townSplashes.mesh.name = 'town-splashes';
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ name: 'TownGround', uniforms: { frame: this.splashes.mesh.material.uniforms.frame, middle: this.splashes.mesh.material.uniforms.middle, town: lightMap.uniforms.townMap, townPlace: { value: townPlace } }, vertexShader: groundVertex, fragmentShader: groundFragment, ...FLAT, blending: THREE.NoBlending }));
    this.ground.name = 'town-ground'; this.ground.frustumCulled = false; this.ground.renderOrder = -1; this.ground.matrixAutoUpdate = false;
    this.scene.add(this.ground, this.splashes.mesh); this.townScene.add(this.townSplashes.mesh);
    this.clear = new THREE.Color(); this.bounds = null;
  }
  target(width, height, name) {
    const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false });
    target.texture.name = name;
    return target;
  }
  // The near map's size, by the graphics level's id
  setDetail(id) { const size = SIZES[id] ?? SIZES.high; if (this.near.width !== size) this.near.setSize(size, size); }
  // The town's map drawn anew: `count` splashes in it, within `bounds` (min and max x and z)
  paintTown(renderer, bounds, origin = 0) {
    const { minX, maxX, minZ, maxZ } = bounds, width = maxX - minX, depth = maxZ - minZ;
    townPlace.set(minX, minZ + origin, 1 / width, 1 / depth);
    const uniforms = this.townSplashes.mesh.material.uniforms, texel = Math.max(TOWN_TEXEL, width / TOWN_MOST, depth / TOWN_MOST);
    // (upside down in the picture, so that it is read the plain way up)
    uniforms.frame.value.set((minX + maxX) / 2, (minZ + maxZ) / 2, 2 / width, -2 / depth); uniforms.soften.value = 1;
    const { x, y, z } = lightLevels.value; this.townLevels.value.set(x, y, z, 1);
    if (!renderer) return;
    this.town ??= this.target(Math.ceil(width / texel), Math.ceil(depth / texel), 'town-light');
    lightMap.uniforms.townMap.value = this.town.texture;
    this.draw(renderer, this.town, this.townScene);
  }
  // The near map drawn round a place (scene x and z). Its texels keep to a
  // grid of the world's, or the light would swim as the player moves.
  // (`warm`: drawn though nothing is on, to have its programs made)
  paint(renderer, x, z, on, warm = false) {
    const texel = SPAN / this.near.width, cx = Math.round(x / texel) * texel, cz = Math.round(z / texel) * texel;
    place.set(cx, cz, 1 / SPAN, on ? 1 : 0);
    if (!(on || warm) || !renderer) return;
    if (warm) this.splashes.count = Math.max(1, this.splashes.count);
    const uniforms = this.splashes.mesh.material.uniforms;
    uniforms.frame.value.set(cx, cz, 2 / SPAN, 2 / SPAN); uniforms.middle.value.set(x, z, 1);
    this.draw(renderer, this.near, this.scene);
  }
  draw(renderer, into, scene) {
    const target = renderer.getRenderTarget(), xr = renderer.xr.enabled, shadows = renderer.shadowMap.autoUpdate, alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    renderer.xr.enabled = false; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(into); renderer.setClearColor(0, 0); renderer.clear();
    renderer.render(scene, this.camera);
    renderer.setRenderTarget(target); renderer.setClearColor(this.clear, alpha);
    renderer.xr.enabled = xr; renderer.shadowMap.autoUpdate = shadows;
  }
  dispose() {
    const { lampMap, townMap } = lightMap.uniforms;
    if (lampMap.value === this.near.texture) { lampMap.value = townMap.value = null; place.w = 0; }
    this.near.dispose(); this.town?.dispose();
    for (const mesh of [this.splashes.mesh, this.townSplashes.mesh, this.ground]) { mesh.geometry.dispose(); mesh.material.dispose(); }
  }
}
