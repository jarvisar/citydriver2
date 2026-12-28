import * as THREE from 'three';
import { randomAt } from './route.js';
import { AIR_LIGHT, AIR_DRAW, airUniforms, whiteUnder } from '../surface/air-light.js';
import { RoadSpray } from './road-spray.js';

// Rain, snow and blown leaves, moved wholly by the shaders: each drop has a
// place in a box that repeats through the world, and is drawn where the box
// round the lens has it. So drops stay where they are in the world while the lens turns and
// drives through them, and nothing is worked out for each on the CPU.
//
// The boxes are nested, a small dense one round the lens to a wide thin one
// (NEAR, MIDDLE, FAR), and after dark most of the middle one's drops fall only
// under the lamps nearest the player: a lamp's cone is too small a part of a
// street for rain spread evenly over it to be seen there, and the rest is dark.
// Every box's sides divide SPAN and TALL, so what the wind and the fall have
// carried the drops can wrap at those.
const SPAN = 216, TALL = 72;
const BOXES = [[24, 12, 24], [54, 24, 54], [108, 36, 108], [9, 9, 9]];
const NEAR = 0, MIDDLE = 1, FAR = 2, LAMP = 3;
// Which box each instance is in, over and over: any number of them from the
// first has the same mix, so how hard it rains is how many are drawn
const RAIN_MIX = [NEAR, MIDDLE, NEAR, MIDDLE, FAR, NEAR, MIDDLE, NEAR, MIDDLE, FAR, NEAR, MIDDLE, FAR, MIDDLE];
const SNOW_MIX = [MIDDLE, NEAR, FAR, MIDDLE, NEAR, MIDDLE, FAR, MIDDLE, NEAR, MIDDLE];
const CLASSES = 4, LAMPS = 10;
// The lamps rain is drawn under, from full to none this far from a place
// ahead of the lens (m), and the share of the middle box's drops they get
const LAMP_REACH = [26, 38], LAMP_AHEAD = 14, LAMP_SHARE = .8;
const GROUND = 24;

// How many by the graphics level's id, at the hardest
const RAIN = { high: 4800, balanced: 3300, smooth: 2100, basic: 1400 };
const SNOW = { high: 6600, balanced: 4500, smooth: 2900, basic: 1900 };
const SPLASHES = { high: 800, balanced: 480, smooth: 260, basic: 130 };
// How fast each class falls (m/s)
const RAIN_FALL = [10, 11.2, 12.6, 14], SNOW_FALL = [1.1, 1.4, 1.75, 2.1];
// A dry gust carries a few leaves off down the street, drawn as snow is
const LEAVES = 44, LEAF_FALL = [.35, .5, .7, .95], LEAF_WIND = 8;
// How fast the hardest wind blows them along (m/s), and which way: the clouds' (see DRIFT in sky-clouds.js)
const RAIN_WIND = 7.5, SNOW_WIND = 4, SNOW_WIND_MOST = 3.4, WIND_X = .914, WIND_Z = -.405;
// How long the eye gathers a streak (s), and how much of the car's own speed
// is in it: all of it, and rain at full speed is a tunnel of lines
const EXPOSURE = 1 / 40, SNOW_EXPOSURE = 1 / 65, CARRIED = .6;
// Round the lens nothing falls: none nearer than the first of these, all of it
// from the second (m). Under a bridge's deck there is shelter for this much further.
const CLEAR = [1.3, 3.2], SHELTER = 11;
// What an overhead view shows at its usual height on a wide screen (m2): all of the rain and snow is for that
const OVERHEAD_AREA = 48000;
// Splashes: how far round they are, the ground's height known to CELL m
const PATCH = 40, CELL = 2, CELLS = PATCH / CELL, PATCH_AHEAD = 13, SPLASH_LIFE = .28, LOOKUPS = 40;

const mod = (value, span) => value - Math.floor(value / span) * span;
const smooth = (from, to, value) => { const t = Math.max(0, Math.min(1, (value - from) / (to - from))); return t * t * (3 - 2 * t); };
const v3 = values => `vec3( ${values.map(value => value.toFixed(4)).join(', ')} )`;

// Where a drop is, from the lens, along the world's axes (or in an overhead
// view along the lens's own), how much of it shows there, and its box
const PLACE = /* glsl */`
attribute vec4 seed; // its place in its box (0 to 1 each way), and one more to vary it by
attribute vec3 kind; // its box, its class of fall, and which of the lamps it falls under
uniform vec3 carried[${CLASSES}]; // how far each class has fallen and blown, less where the lens is
uniform vec3 motion[${CLASSES}];  // the way each is seen to move in an exposure
uniform vec4 lamps[${LAMPS}];     // the lamps it falls under, and how much of it
uniform vec2 facing;  // the way the lens looks, over the ground
uniform vec3 screen;  // half the picture's width and height (px), and how many are drawn
uniform float leafy;  // 1 for leaves
uniform vec4 clear;   // the clear space round the lens (from, to), how many of the lamps' own are under them, an overhead view's depth
const vec3 BOXES[4] = vec3[4]( ${BOXES.map(v3).join(', ')} );
vec3 placed( out float seen, out int box ) {
	box = leafy > 0.5 ? ${NEAR} : int( kind.x );
	int fall = int( kind.y );
	vec3 at, edge;
	seen = clamp( ( screen.z - float( gl_InstanceID ) ) / ( 0.06 * screen.z + 1.0 ), 0.0, 1.0 );
	if ( isOrthographic ) {
		// (the whole picture filled at any zoom, its edges out of sight)
		vec3 reach = vec3( 1.25 / projectionMatrix[0][0], 1.25 / projectionMatrix[1][1], 80.0 );
		at = mod( seed.xyz * reach * 2.0 + carried[fall], reach * 2.0 ) - reach; edge = abs( at ) / reach;
		seen *= ( 1.0 - smoothstep( 0.82, 1.0, max( edge.x, edge.y ) ) ) * ( 1.0 - smoothstep( 0.7, 1.0, edge.z ) ) * ( 1.0 - leafy );
		box = ${MIDDLE};
		at.z -= clear.w;
	} else {
		vec4 lamp = lamps[ int( kind.z ) ];
		if ( box == ${MIDDLE} && lamp.w > 0.0 && fract( seed.w * 53.7 ) < clear.z ) box = ${LAMP};
		vec3 size = BOXES[ box ], reach = size * 0.5, middle;
		if ( box == ${LAMP} ) { middle = vec3( lamp.x, max( lamp.y - 3.8, ${(GROUND + 3.6).toFixed(1)} ), lamp.z ) - cameraPosition; seen *= lamp.w; }
		// (more of each box ahead of the lens than behind it, and none of it wasted under the street)
		else middle = vec3( facing.x * reach.x * 0.6, max( 0.0, ${GROUND.toFixed(1)} + reach.y * 0.8 - cameraPosition.y ), facing.y * reach.z * 0.6 );
		at = mod( seed.xyz * size + carried[fall] - middle + reach, size ) - reach; edge = abs( at ) / reach;
		seen *= ( 1.0 - smoothstep( 0.72, 1.0, box == ${LAMP} ? max( edge.x, edge.z ) : length( edge.xz ) ) ) * ( 1.0 - smoothstep( 0.8, 1.0, edge.y ) );
		at += middle;
	}
	return at;
}
const vec4 NOWHERE = vec4( 0.0, 0.0, 2.0, 1.0 );`;

// A drop of rain is a line drawn from where it is back the way it has come in
// the time of an exposure. One too thin for the screen is drawn over a pixel wide and as much fainter.
const rainVertex = /* glsl */`
${AIR_LIGHT}
${PLACE}
varying vec2 vAt;
varying vec4 vColor;
void main() {
	float seen;
	int box;
	vec3 at = placed( seen, box );
	mat3 turn = mat3( viewMatrix );
	float longer = isOrthographic ? 8.0 : box == ${FAR} ? 2.0 : box == ${NEAR} ? 1.0 : 1.3, vary = 0.7 + 0.6 * fract( seed.w * 7.3 );
	vec3 trail = turn * motion[ int( kind.y ) ] * longer * vary, a = isOrthographic ? at : turn * at, b = a - trail;
	vec4 from = projectionMatrix * vec4( a, 1.0 ), to = projectionMatrix * vec4( b, 1.0 );
	float nearest = min( - a.z, - b.z );
	seen *= isOrthographic ? 1.0 : smoothstep( clear.x, clear.y, min( length( a ), length( b ) ) );
	if ( seen <= 0.0 || nearest < 0.3 ) { gl_Position = NOWHERE; return; }
	vec2 p = from.xy / from.w * screen.xy, q = to.xy / to.w * screen.xy, along = q - p;
	float length_ = length( along ), most = screen.y * 0.17;
	along = length_ > 0.01 ? along / length_ : vec2( 0.0, 1.0 );
	length_ = min( length_, most );
	// (how wide it is: a line of the far box stands for many)
	float wide = isOrthographic ? 0.2 : box == ${FAR} ? 0.032 : box == ${NEAR} ? 0.009 : box == ${LAMP} ? 0.02 : 0.016;
	float px = wide * projectionMatrix[1][1] * screen.y / ( isOrthographic ? 1.0 : nearest ) * 0.5, drawn = max( px, 0.58 );
	seen *= pow( min( px / drawn, 1.0 ), 0.7 );
	if ( seen < 0.05 ) { gl_Position = NOWHERE; return; }
	vec2 place = p + along * ( position.y * ( length_ + 1.0 ) - 0.5 ) + vec2( - along.y, along.x ) * position.x * ( drawn + 0.25 );
	vec4 end = position.y < 0.5 ? from : to;
	gl_Position = vec4( place / screen.xy * end.w, end.z, end.w );
	if ( ! isOrthographic ) seen *= 1.0 - hazeOver( cameraPosition + at );
	// (in the dark a drop with no light on it is hardly there)
	vec3 sky = skyOn( isOrthographic ? vec3( 0.0, 0.5, 0.0 ) : at );
	float day = mix( isOrthographic ? 0.8 : 0.6, 1.0, smoothstep( 0.1, 0.5, sky.g ) );
	vColor = airLit( sky, isOrthographic ? vec3( 0.0 ) : lampsOn( cameraPosition + at ) * 0.9, 0.52 * day, 0.95 ) * seen;
	vAt = position.xy;
}`;
const rainFragment = /* glsl */`
varying vec2 vAt;
varying vec4 vColor;
void main() {
	// (thickest a little behind its head, thinning out to nothing behind it)
	float body = ( 1.0 - vAt.x * vAt.x ) * smoothstep( 0.0, 0.12, vAt.y ) * ( 1.0 - vAt.y );
	gl_FragColor = vColor * ( body * 1.7 );
}`;

// A flake is a small six-sided face, turning over as it comes down and
// swaying two ways at once. Driven through, it is a line as rain is.
const snowVertex = /* glsl */`
uniform float turning; // the clock, once round in TURN_TIME seconds
${AIR_LIGHT}
${PLACE}
varying vec2 vAt;
varying vec3 vShape; // half the flake's width and half its line's length (px), and how much of a line it is
varying vec4 vColor;
void main() {
	float seen;
	int box;
	vec3 at = placed( seen, box );
	mat3 turn = mat3( viewMatrix );
	float r1 = fract( seed.w * 7.3 ), r2 = fract( seed.w * 31.7 ), r3 = fract( seed.w * 113.1 );
	vec3 sway = vec3( sin( turning * floor( 8.0 + r1 * 9.0 ) + r2 * 6.283 ), 0.0, cos( turning * floor( 7.0 + r2 * 8.0 ) + r3 * 6.283 ) ) * ( 0.22 + 0.3 * r3 );
	at += isOrthographic ? turn * sway * 4.0 : sway;
	vec3 trail = turn * motion[ int( kind.y ) ], a = isOrthographic ? at : turn * at, b = a - trail;
	vec4 from = projectionMatrix * vec4( a, 1.0 ), to = projectionMatrix * vec4( b, 1.0 );
	float nearest = min( - a.z, - b.z );
	// (further off than rain's: a flake is a big thing close up)
	seen *= isOrthographic ? 1.0 : smoothstep( clear.x * 1.6, clear.y * 1.7, min( length( a ), length( b ) ) );
	if ( seen <= 0.0 || nearest < 0.3 ) { gl_Position = NOWHERE; return; }
	vec2 p = from.xy / from.w * screen.xy, q = to.xy / to.w * screen.xy, along = ( q - p ) * 0.5;
	float wide = leafy > 0.5 ? 0.05 + 0.03 * r2 : ( isOrthographic ? 0.4 : box == ${FAR} ? 0.1 : box == ${NEAR} ? 0.024 : 0.048 ) * ( 0.6 + 0.9 * r1 * r1 );
	float px = min( wide * projectionMatrix[1][1] * screen.y / ( isOrthographic ? 1.0 : nearest ), screen.y * ( isOrthographic ? 0.008 : 0.02 ) ), drawn = max( px, 0.8 );
	seen *= min( px / drawn, 1.0 );
	if ( seen < 0.05 ) { gl_Position = NOWHERE; return; }
	float length_ = min( length( along ), screen.y * 0.12 ), line = smoothstep( 0.4, 1.6, length_ / drawn );
	// (drawn out it is thinner. Still, it lies the way it has turned to; moving, along its line)
	drawn = max( drawn * mix( 1.0, 0.5, line ), 0.8 );
	float spin = turning * floor( 10.0 + r3 * 22.0 ) * ( r1 < 0.5 ? 1.0 : -1.0 ) + r2 * 6.283, face = cos( turning * floor( 14.0 + r2 * 26.0 ) + r1 * 6.283 );
	vec2 own = vec2( cos( spin ), sin( spin ) ), dir = length( along ) > 0.01 ? normalize( along ) : vec2( 0.0, 1.0 );
	if ( dot( own, dir ) < 0.0 ) own = - own;
	dir = normalize( mix( own, dir, line ) + 1e-4 );
	float thin = mix( 0.42 + 0.58 * abs( face ), 1.0, max( line, 1.0 - smoothstep( 1.2, 2.4, drawn ) ) );
	if ( leafy > 0.5 ) thin *= 0.55;
	vec2 corner = vec2( position.x * ( drawn + 0.5 ), ( position.y * 2.0 - 1.0 ) * ( drawn + length_ * line + 0.5 ) );
	vec2 place = ( p + q ) * 0.5 + vec2( - dir.y, dir.x ) * corner.x * thin + dir * corner.y;
	vec4 end = position.y < 0.5 ? from : to;
	gl_Position = vec4( place / screen.xy * from.w, from.z, from.w );
	if ( ! isOrthographic ) seen *= 1.0 - hazeOver( cameraPosition + at );
	// (each side of it takes the light a little differently)
	float side = mix( 0.94 + 0.1 * face, 0.98, line );
	// (in the dark one with no light on it is faint, rather than a black speck in front of a lit window)
	vec3 sky = isOrthographic ? airWhite * 1.12 : max( airWhite * 1.08, skyOn( at ) * 0.96 );
	// (a leaf is dull green, ochre or brown, in the same light)
	if ( leafy > 0.5 ) sky = pow( airWhite, vec3( 2.2 ) ) * ( r3 < 0.4 ? vec3( 0.42, 0.5, 0.1 ) : r3 < 0.75 ? vec3( 0.9, 0.52, 0.09 ) : vec3( 0.55, 0.26, 0.1 ) ) * ( 0.8 + 0.5 * face * face ), sky = pow( sky, vec3( 0.4545 ) );
	seen *= mix( 0.95, 0.75, line );
	vColor = airLit( min( sky * side, 1.0 ), isOrthographic ? vec3( 0.0 ) : lampsOn( cameraPosition + at ) * ( leafy > 0.5 ? 0.16 : 0.65 * side ), isOrthographic || leafy > 0.5 ? 1.0 : mix( 0.4, 1.0, smoothstep( 0.35, 0.65, sky.g ) ), 1.0 ) * seen;
	vShape = vec3( drawn, length_ * line, line ); vAt = corner;
}`;
const snowFragment = /* glsl */`
varying vec2 vAt;
varying vec3 vShape;
varying vec4 vColor;
void main() {
	vec2 q = abs( vAt );
	q.y = max( q.y - vShape.y, 0.0 );
	float hex = max( q.x * 0.866 + q.y * 0.5, q.y ), away = mix( hex, length( q ), max( vShape.z, step( vShape.x, 1.6 ) ) );
	float along = abs( vAt.y ) / ( vShape.x + vShape.y );
	gl_FragColor = vColor * ( clamp( vShape.x + 0.5 - away, 0.0, 1.0 ) * ( 1.0 - 0.85 * vShape.z * along * along ) );
}`;

// Where a drop lands: a few beads thrown up out of a small crown. Each has a
// new place every SPLASH_LIFE seconds, on the ground as `heights` has it.
const splashVertex = /* glsl */`
attribute vec2 seed; // its number, and when its time comes round
attribute float bead;
uniform vec4 patchAt; // the middle of the ground they fall on (x, and z from the world's own zero), that zero's z, and the clock in lives
uniform sampler2D heights;
uniform vec3 screen;
uniform float hard;
${AIR_LIGHT}
varying vec2 vAt;
varying vec4 vColor;
vec2 chance( vec2 p ) {
	vec3 q = fract( p.xyx * vec3( 0.1031, 0.1030, 0.0973 ) );
	q += dot( q, q.yzx + 33.33 );
	return fract( ( q.xx + q.yz ) * q.zy );
}
void main() {
	gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );
	if ( isOrthographic ) return;
	float turn = patchAt.w + seed.y, age = fract( turn ), life = mod( floor( turn ), 1024.0 );
	vec2 spot = mod( chance( vec2( seed.x, life ) ) * ${PATCH.toFixed(1)} - patchAt.xy + ${(PATCH / 2).toFixed(1)}, ${PATCH.toFixed(1)} ) - ${(PATCH / 2).toFixed(1)}, on = patchAt.xy + spot;
	float ground = texture2D( heights, ( floor( on / ${CELL.toFixed(1)} ) + 0.5 ) / ${CELLS.toFixed(1)} ).r;
	if ( ground <= 0.0 ) return;
	vec2 more = chance( vec2( life, seed.x + 71.0 ) );
	float size = ( 0.75 + 0.6 * more.x ) * ( 0.8 + 0.4 * hard ), tall, wide;
	vec3 place = vec3( on.x, ground + 0.015, on.y + patchAt.z );
	if ( bead < 0.5 ) {
		// The crown, up at once and down again
		wide = 0.045 * size * ( 0.4 + age ); tall = 0.055 * size * ( 1.0 - age ) * smoothstep( 0.0, 0.15, age );
		place.y += tall * 0.5; tall *= 0.5;
	} else {
		float way = ( bead + more.y ) * 2.0944, out_ = 0.13 * size * age * ( 0.7 + 0.5 * fract( more.x * 9.0 + bead * 0.37 ) );
		place += vec3( cos( way ) * out_, 0.42 * size * age * ( 1.0 - age ) * ( 0.6 + 0.6 * fract( more.y * 7.0 + bead * 0.61 ) ), sin( way ) * out_ );
		wide = tall = 0.008 * size;
	}
	vec4 mv = viewMatrix * vec4( place, 1.0 );
	float focal = projectionMatrix[1][1] * screen.y / max( - mv.z, 0.1 ), least = 0.65 / focal, seen = min( wide / least, 1.0 );
	if ( - mv.z < 0.4 ) return;
	seen *= smoothstep( 2.0, 4.0, length( mv.xyz ) );
	mv.x += position.x * max( wide, least ); mv.y += position.y * max( tall, least );
	seen *= ( 1.0 - smoothstep( 0.8, 1.0, length( spot ) / ${(PATCH / 2).toFixed(1)} ) ) * ( 1.0 - age * age );
	if ( seen <= 0.0 ) return;
	gl_Position = projectionMatrix * mv;
	vColor = airLit( skyOn( place - cameraPosition ), lampsOn( place ) * 0.25, 0.65, 0.9 ) * seen;
	vAt = vec2( position.x, bead < 0.5 ? position.y : 2.0 );
}`;
const splashFragment = /* glsl */`
varying vec2 vAt;
varying vec4 vColor;
void main() {
	// (a crown is open at the top: thin in the middle and wide at its rim)
	float body = vAt.y > 1.5 ? 1.0 : ( 0.35 + 0.65 * abs( vAt.x ) ) * ( 1.0 - smoothstep( 0.7, 1.0, abs( vAt.x ) + 0.3 * ( 0.5 - 0.5 * vAt.y ) ) );
	gl_FragColor = vColor * body;
}`;

const TURN_TIME = 64;

export class Precipitation {
  constructor(scene, { reducedMotion = false } = {}) {
    this.calm = reducedMotion; this.group = new THREE.Group(); this.group.name = 'precipitation'; this.group.matrixAutoUpdate = false; scene.add(this.group);
    const vectors = (count, Type = THREE.Vector3) => Array.from({ length: count }, () => new Type());
    this.shared = airUniforms();
    const falling = () => ({ ...this.shared, screen: { value: new THREE.Vector3(640, 360, 0) }, carried: { value: vectors(CLASSES) }, motion: { value: vectors(CLASSES) }, lamps: { value: this.spots }, leafy: { value: 0 }, facing: { value: this.facing }, clear: { value: this.clear } });
    this.spots = vectors(LAMPS, THREE.Vector4); this.facing = new THREE.Vector2(); this.clear = new THREE.Vector4(...CLEAR, 0, 90);
    this.rain = this.draw('falling-rain', this.drops(RAIN.high, RAIN_MIX, 64), new THREE.ShaderMaterial({ name: 'Rain', uniforms: falling(), vertexShader: rainVertex, fragmentShader: rainFragment, ...AIR_DRAW }), 5);
    this.snow = this.draw('falling-snow', this.drops(SNOW.high, SNOW_MIX, 81), new THREE.ShaderMaterial({ name: 'Snow', uniforms: { ...falling(), turning: { value: 0 } }, vertexShader: snowVertex, fragmentShader: snowFragment, ...AIR_DRAW }), 5);
    this.rain.userData.falls = 'rain'; this.snow.userData.falls = 'snow';
    this.spray = new RoadSpray(this);
    this.heights = new THREE.DataTexture(new Float32Array(CELLS * CELLS), CELLS, CELLS, THREE.RedFormat, THREE.FloatType);
    this.heights.wrapS = this.heights.wrapT = THREE.RepeatWrapping; this.heights.needsUpdate = true; this.known = new Int32Array(CELLS * CELLS).fill(-1);
    this.patch = new THREE.Vector4();
    this.splashes = this.draw('rain-splashes', this.beads(SPLASHES.high), new THREE.ShaderMaterial({ name: 'Splashes', uniforms: { ...this.shared, patchAt: { value: this.patch }, heights: { value: this.heights }, hard: { value: 0 } }, vertexShader: splashVertex, fragmentShader: splashFragment, ...AIR_DRAW }), 4);
    // How far each class of rain and snow has fallen, and how far each is blown (m, never wrapped: a double holds years of it)
    this.fallen = { rain: new Float64Array(CLASSES), snow: new Float64Array(CLASSES) };
    this.blown = { rain: new Float64Array(2), snow: new Float64Array(2) }; this.wind = { rain: new Float64Array(2), snow: new Float64Array(2) };
    this.speed = new THREE.Vector3(); this.last = new THREE.Vector3(NaN, 0, 0); this.player = new THREE.Vector3(); this.lens = new THREE.Vector3(NaN, 0, 0);
    this.slots = new Array(LAMPS).fill(null); this.slotAt = new THREE.Vector2(Infinity, 0); this.origin = 0; this.clock = 0; this.gust = 0; this.shelter = 0;
    this.setDetail('high');
  }
  drops(count, mix, salt) {
    const geometry = new THREE.InstancedBufferGeometry(), seed = new Float32Array(count * 4), kind = new Uint8Array(count * 4), slots = [0, 0, 0, 0];
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); geometry.setIndex([0, 1, 2, 0, 2, 3]);
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 4; k++) seed[i * 4 + k] = randomAt(i, salt + k);
      const box = mix[i % mix.length];
      kind[i * 4] = box; kind[i * 4 + 1] = Math.floor(randomAt(i, salt + 4) * CLASSES); kind[i * 4 + 2] = slots[box]++ % LAMPS;
    }
    geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4)); geometry.setAttribute('kind', new THREE.InstancedBufferAttribute(kind, 4));
    return geometry;
  }
  beads(count) {
    const geometry = new THREE.InstancedBufferGeometry(), position = [], bead = [], index = [], seed = new Float32Array(count * 2);
    for (let k = 0; k < 4; k++) { index.push(...[0, 1, 2, 0, 2, 3].map(i => i + k * 4)); position.push(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0); bead.push(k, k, k, k); }
    for (let i = 0; i < count; i++) seed.set([i, randomAt(i, 91)], i * 2);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); geometry.setAttribute('bead', new THREE.Float32BufferAttribute(bead, 1)); geometry.setIndex(index);
    geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 2));
    return geometry;
  }
  // Each is shown until it has been drawn once, whatever the weather: behind
  // the loading screen, so that the first rain compiles nothing
  draw(name, geometry, material, order) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name; mesh.renderOrder = order; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.userData.ambientOcclusion = false;
    geometry.instanceCount = 1;
    mesh.onBeforeRender = (renderer, scene, camera) => this.follow(mesh, renderer, scene, camera);
    mesh.onAfterRender = () => { mesh.userData.drawn = true; };
    this.group.add(mesh);
    return mesh;
  }
  show(mesh, count) { mesh.visible = count >= 1 || !mesh.userData.drawn; mesh.geometry.instanceCount = Math.max(1, Math.ceil(count)); mesh.userData.count = count; }
  // The graphics level's id
  setDetail(id) { this.spray.setDetail(id); const less = this.calm ? .5 : 1, of = counts => (counts[id] ?? counts.high) * less; this.most = { rain: of(RAIN), snow: of(SNOW), splashes: of(SPLASHES) }; }

  // Every frame, from the sky's state (see cityState)
  update(state, dt, vehicle, origin = 0) {
    const { rain, snow } = state, { shared } = this;
    this.show(this.rain, rain > .01 ? this.most.rain * Math.min(1, .25 + .75 * rain) * smooth(0, .12, rain) : 0);
    const car = vehicle?.car?.position ?? vehicle?.position ?? null;
    if (car) this.player.copy(car); else this.player.set(vehicle?.u ?? 0, GROUND, origin - (vehicle?.s ?? 0));
    this.track(dt, origin);
    this.origin = origin; this.clock = state.clock ?? 0;
    const wet = rain > .01, white = snow > .01, lit = Math.max(state.lamps ?? 0, state.headlights ?? 0, state.windowGlow > .3 ? .5 : 0);
    shared.air.value.set(1, wet ? .09 : .06, (state.flash ?? 0) * .5, lit > .001 ? 1 : 0);
    if (state.skyColor) whiteUnder(state, shared.airWhite.value);
    this.spray.update(state, dt, vehicle, origin);
    this.show(this.splashes, wet && this.lens.y - GROUND < 45 ? this.most.splashes * smooth(0, .8, rain) : 0);
    const under = vehicle?.car?.userData?.lid != null ? 1 : 0;
    this.shelter += (under - this.shelter) * (1 - Math.exp(-dt * 6)); this.clear.x = CLEAR[0] + SHELTER * this.shelter; this.clear.y = CLEAR[1] + SHELTER * this.shelter;
    // A wind that swells and dies over some seconds
    const t = this.clock, gust = this.gust = this.calm ? .5 : .5 + .32 * Math.sin(t * .83 + 1.9 * Math.sin(t * .21)) + .18 * Math.sin(t * 1.71 + 1.1);
    const leaves = wet || white || this.calm || this.player.y - GROUND > 30 ? 0 : LEAVES * smooth(.66, .92, gust) * smooth(.35, .5, state.wind ?? 0);
    this.show(this.snow, white ? this.most.snow * snow : leaves);
    if (!wet && !white && !leaves) return;
    if (wet) this.carry('rain', RAIN_FALL, state.wind * RAIN_WIND * (.55 + .75 * gust), dt, this.rain, EXPOSURE);
    if (white) this.carry('snow', SNOW_FALL, Math.min(SNOW_WIND_MOST, state.wind * SNOW_WIND * (.35 + 1.5 * gust)), dt, this.snow, SNOW_EXPOSURE);
    if (leaves) this.carry('snow', LEAF_FALL, LEAF_WIND * state.wind * gust, dt, this.snow, SNOW_EXPOSURE);
    this.snow.material.uniforms.leafy.value = white ? 0 : 1;
    this.snow.material.uniforms.turning.value = mod(t, TURN_TIME) / TURN_TIME * Math.PI * 2;
    this.underLamps(vehicle?.scenery, state.lamps ?? 0);
    if (this.splashes.visible) this.wet(vehicle?.route, rain);
  }
  // The player's own speed, up and down too, from where they are drawn
  track(dt, origin) {
    const { player, last, speed } = this, z = player.z - origin;
    if (dt > 0 && Number.isFinite(last.x)) {
      const dx = player.x - last.x, dy = player.y - last.y, dz = z - last.z, most = 120 * dt + .5, share = 1 - Math.exp(-dt * 14);
      // (put somewhere else, they have not moved)
      if (dx * dx + dy * dy + dz * dz < most * most) { speed.x += (dx / dt - speed.x) * share; speed.y += (dy / dt - speed.y) * share; speed.z += (dz / dt - speed.z) * share; }
    }
    if (dt > 0 || !Number.isFinite(last.x)) last.set(player.x, player.y, z);
  }
  // How far they have come since the last frame, and the line each class draws.
  // (Added up, not worked out from the clock: a change of wind must not move what has already fallen.)
  carry(name, fall, wind, dt, mesh, exposure) {
    const fallen = this.fallen[name], blown = this.blown[name], along = this.wind[name], motion = mesh.material.uniforms.motion.value, { speed } = this;
    along[0] = WIND_X * wind; along[1] = WIND_Z * wind;
    blown[0] += along[0] * dt; blown[1] += along[1] * dt;
    // (a parked car's snow is flakes, not lines: only the car's speed draws those out)
    const own = name === 'snow' ? .3 : 1;
    for (let i = 0; i < CLASSES; i++) {
      fallen[i] += fall[i] * dt;
      motion[i].set(along[0] * own - speed.x * CARRIED, -fall[i] * own - speed.y * CARRIED, along[1] * own - speed.z * CARRIED).multiplyScalar(exposure);
    }
  }
  // The lamps nearest ahead of the lens, each kept in its slot while it is in
  // reach, so that no rain jumps from one to another
  underLamps(chunks, level) {
    const { slots, spots, facing, origin } = this, on = Boolean(chunks) && level > .001;
    this.clear.z = on ? Math.min(1, level * 1.2) * LAMP_SHARE : 0;
    if (!on) { for (const spot of spots) spot.w = 0; return; }
    const from = Number.isFinite(this.lens.x) ? this.lens : this.player, x = from.x + facing.x * LAMP_AHEAD, z = from.z + facing.y * LAMP_AHEAD - origin, reach = LAMP_REACH[1];
    if (Math.hypot(x - this.slotAt.x, z - this.slotAt.y) > 2.5) {
      this.slotAt.set(x, z);
      for (let i = 0; i < LAMPS; i++) { const lamp = slots[i]; if (lamp && Math.hypot(lamp.x - x, lamp.z - z) > reach) slots[i] = null; }
      for (let i = 0; i < LAMPS; i++) {
        if (slots[i]) continue;
        let best = null, least = reach;
        for (const chunk of chunks.values()) for (const lamp of chunk.features?.lamps ?? []) {
          const away = Math.hypot(lamp.x - x, lamp.z - z);
          if (away < least && !slots.includes(lamp)) { best = lamp; least = away; }
        }
        if (!best) break;
        slots[i] = best;
      }
    }
    for (let i = 0; i < LAMPS; i++) {
      const lamp = slots[i], spot = spots[i];
      if (!lamp) { spot.w = 0; continue; }
      spot.set(lamp.x, lamp.y, lamp.z + origin, 1 - smooth(LAMP_REACH[0], reach, Math.hypot(lamp.x - x, lamp.z - z)));
    }
  }
  // The ground the splashes are on, a few cells of it looked up a frame as the patch moves on
  wet(route, rain) {
    const { patch, facing, heights, known, origin } = this, from = Number.isFinite(this.lens.x) ? this.lens : this.player, data = heights.image.data;
    const x = from.x + facing.x * PATCH_AHEAD, z = from.z + facing.y * PATCH_AHEAD - origin;
    patch.set(x, z, origin, mod(this.clock / SPLASH_LIFE * (this.calm ? .6 : 1), 1024)); this.splashes.material.uniforms.hard.value = rain;
    const ix = Math.floor((x - PATCH / 2) / CELL), iz = Math.floor((z - PATCH / 2) / CELL);
    let left = LOOKUPS, changed = false;
    for (let j = iz; j < iz + CELLS; j++) for (let i = ix; i < ix + CELLS; i++) {
      const at = mod(j, CELLS) * CELLS + mod(i, CELLS), key = (j + 4096) * 8192 + i + 4096;
      if (known[at] === key) continue;
      if (left > 0) { left--; known[at] = key; data[at] = route?.height?.(-(j + .5) * CELL, (i + .5) * CELL) ?? GROUND; changed = true; }
      else if (data[at] > 0) { data[at] = 0; changed = true; }
    }
    if (changed) heights.needsUpdate = true;
  }
  // For the lens about to draw (each eye's, in a headset)
  follow(mesh, renderer, scene, camera) {
    const { uniforms } = mesh.material, { lens, facing } = this, e = camera.matrixWorld.elements;
    if (scene.fog?.isPlayerFog) scene.fog.bind(uniforms);
    lens.set(e[12], e[13], e[14]); facing.set(-e[8], -e[10]);
    renderer.getCurrentViewport(view);
    uniforms.screen.value.set(view.z / 2, view.w / 2, mesh.userData.count ?? 0);
    if (uniforms.carried) {
      const name = mesh.userData.falls, fallen = this.fallen[name], blown = this.blown[name], carried = uniforms.carried.value, ortho = camera.isOrthographicCamera;
      if (ortho) {
        // (in the lens's own axes, repeating at the picture's edges: see PLACE)
        const p = camera.projectionMatrix.elements, wide = 2.5 / p[0], tall = 2.5 / p[5];
        // (fewer of them in a smaller piece of the city, or zoomed in they cover it)
        uniforms.screen.value.z *= Math.min(1, Math.sqrt(4 / (p[0] * p[5]) / OVERHEAD_AREA));
        for (let i = 0; i < CLASSES; i++) {
          const x = blown[0] - lens.x, y = -fallen[i] - lens.y, z = blown[1] - lens.z + this.origin;
          carried[i].set(mod(e[0] * x + e[1] * y + e[2] * z, wide), mod(e[4] * x + e[5] * y + e[6] * z, tall), mod(e[8] * x + e[9] * y + e[10] * z, 160));
        }
        // (a layer of air in front of the city, even at the foot of a wide view; what stands in front of it still hides it)
        const away = (lens.x - this.player.x) * e[8] + (lens.y - this.player.y) * e[9] + (lens.z - this.player.z) * e[10];
        this.clear.w = Math.max(90, away - 100 - 1 / p[5]);
      } else for (let i = 0; i < CLASSES; i++) carried[i].set(mod(blown[0] - lens.x, SPAN), mod(-fallen[i] - lens.y, TALL), mod(blown[1] - lens.z + this.origin, SPAN));
    }
    mesh.material.uniformsNeedUpdate = true;
  }
  dispose() {
    for (const mesh of this.group.children) { mesh.geometry.dispose(); mesh.material.dispose(); }
    this.heights.dispose(); this.group.removeFromParent();
  }
}
const view = new THREE.Vector4();
