import * as THREE from 'three';
import { LIGHT_ON, lightLevels } from '../surface/light-map.js';
import { PAVEMENT_LEVEL } from './levels.js';

// Shop windows and office lobbies show what is behind them: by the daylight
// that comes in, and lit up after dark. Their panes are drawn with every other
// window's glass, and a pane whose instance color has its red raised by one
// (see nightLit) is one of them: the shader takes the one off for the glass's
// own color and shows the room behind it (see shopInside). Green raised too
// makes it a cool white shop light, blue a dimmer one, and both one of the
// other rooms (see ROOMS). That needs no material or draw of its own, which
// works because the glass batches are never merged, so their colors stay
// floats (see mergeable in chunk-batches.js). So no glass may be pure white in any
// channel: 1 and over is the mark. Which shop it is, by which it closes at
// night, is in the last bits of the red (see shopOpen).
//
// A building's lit rooms are in the same draw: green raised alone marks a pane
// as one (see roomLit). It is glass like the rest until its light comes on,
// each by a number from where it is, the same one its point far off has (see
// CityLights). With the blue raised as well it is a lamp, a lantern's or a
// mast's, always on and all one color.
const WARM = new THREE.Color('#ffbe70'), COOL = new THREE.Color('#bfd2ea'), DIM = new THREE.Color('#e8984a');
const SHOP_COLOURS = [WARM, COOL, DIM.clone().multiplyScalar(.62)];
const vec = c => `vec3( ${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)} )`;
// About how many shops are open at an hour (0 to 1): the signs go by it
export const shopsOpen = hour => { const since = (hour + 12) % 24; return Math.max(1 - THREE.MathUtils.smoothstep(since, 11.2, 13.4), THREE.MathUtils.smoothstep(since, 17.1, 19.2)); };
// A shop's light: its kind (0 warm, 1 cool white, 2 dim) and its number (0 to
// 31), as one. Past those, what else can be behind marked glass: a lobby's or a
// public building's hall lit cool or warm all night, and seen only by day a
// shop shut for good, an empty one with no shelves and a dark hall.
const ROOMS = 96, NO_LIGHT = new THREE.Color(0, 0, 0);
export const HALL_COOL = ROOMS, HALL_WARM = ROOMS + 1, SHUT = ROOMS + 2, EMPTY = ROOMS + 3, HALL_DARK = ROOMS + 4;
export const shopKind = light => light % 3, shopGroup = light => light < ROOMS ? Math.floor(light / 3) : 0;
export const shopColour = light => light < ROOMS ? SHOP_COLOURS[light % 3] : light === HALL_COOL ? COOL : light === HALL_WARM ? WARM : NO_LIGHT;
const STEPS = 1023, GROUPS = 32;
// How bright a shop looks from the street by day, against its .8 at night: a
// good step under a pavement in the shade, or it glows. It hands over to the
// lamps as they come on (see setWindowGlow)
const SHOP_DAY = .19, DAYLIGHT = new THREE.Color('#ece4d6');
export const shopDaylight = glow => SHOP_DAY * (1 - glow * glow);

// Every room's number (0 to 1), from where its window is. It hardly changes
// from one centimeter to the next, so a pane near and its point far off, or
// one block's two models, agree. (1024 m along z, a rebased world, is a whole number of turns.)
const ROOM = [1.3719, 2.2371, 437 / 256];
export const roomNumber = (x, y, z) => { const n = x * ROOM[0] + y * ROOM[1] + z * ROOM[2]; return n - Math.floor(n); };
const ROOM_EASE = .006;
export const roomOn = (share, number) => { const t = Math.max(0, Math.min(1, (share * (1 + ROOM_EASE) - number) / ROOM_EASE)); return t * t * (3 - 2 * t); };
// Rooms light up as the light fails and not all by one hour: the share of
// them lit, of those that are lit at all that evening (see cityState)
export const roomShare = ({ windowGlow = 1, rooms = 1 }) => rooms * THREE.MathUtils.smoothstep(windowGlow, .22, .94);
// (and what a mast's red lamp does: on for a third of every three seconds, all of them together)
export const mastLamp = (seconds, calm) => calm ? .8 : .12 + .88 * THREE.MathUtils.smoothstep(seconds % 3, 0, .5) * (1 - THREE.MathUtils.smoothstep(seconds % 3, 1.1, 1.8));
export const ROOM_LIGHT = /* glsl */`
float roomNumber( vec3 place ) { return fract( dot( place, vec3( ${ROOM[0].toFixed(4)}, ${ROOM[1].toFixed(4)}, ${ROOM[2].toFixed(8)} ) ) ); }
float roomOn( float share, float number ) { return smoothstep( 0.0, 1.0, ( share * ${(1 + ROOM_EASE).toFixed(4)} - number ) * ${(1 / ROOM_EASE).toFixed(3)} ); }`;
// Seen by day a lit room is only a warmer pane among the dark ones: this much
// of its own color, which shows as the light fails
export const DAY_WINDOW = new THREE.Color().setRGB(.023, .032, .057);
// What a room's own color is by its number, as the display shows it: most
// cream, some amber, a few white
export const ROOM_COLOURS = ['#ffc987', '#ffa653', '#f3ecd8'].map(hex => new THREE.Color(hex));
export const roomTint = number => { const t = number * 13.7 % 1; return t < .22 ? 1 : t > .86 ? 2 : 0; };

// The ring of blocks drawn with their panes: the player's place (x, z), and how
// far out it and the furnished blocks in it surely reach (m, along x or z: it
// is square). Over the last of it each lit window dims in its pane as its
// point brightens (see CityLights), so that none changes as its block gives
// way to the far city, whose walls are dark, and at the very last of the
// furnished blocks each lit sign (its point has no lettering).
export const cityRing = { value: new THREE.Vector4(0, 0, 1e6, 1e6) }, ROOM_FADE = .7, SIGN_FADE = .88;
export const PAST_RING = /* glsl */`
float pastRing( vec2 way, float ring, float from ) { return smoothstep( from, 0.96, max( abs( way.x ), abs( way.y ) ) / ring ); }`;
export function createGlassMaterial(rooms = new THREE.Color()) {
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .2, metalness: .25, flatShading: true });
  material.userData.surface = { mirror: [.14, .6] };
  const glow = material.userData.shopGlow = { value: 0 }, day = material.userData.shopDay = { value: SHOP_DAY }, share = material.userData.roomShare = { value: 0 }, mast = material.userData.mast = { value: 1 };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { shopGlow: glow, shopDay: day, roomGlow: { value: rooms }, roomShare: share, mastLamp: mast, lightLevels, cityRing });
    // (where on its pane a point is, in meters from its middle, and the way
    // to the eye in the pane's own frame. And the shop's or hall's own room, the
    // same for every pane of its front: how far along the wall this pane's middle
    // is, the room's floor and ceiling from there, and which kind it is: 0 a
    // shop, 1 a hall on the ground, 2 a room up on a wall or a roof)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vPane;\nvarying vec3 vPaneEye;\nvarying float vRoom;\nvarying vec4 vShop;\nvarying float vRing;\nuniform vec4 cityRing;${ROOM_LIGHT}${PAST_RING}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
	mat4 paneFrame = modelMatrix;
#ifdef USE_INSTANCING
	paneFrame = modelMatrix * instanceMatrix;
#endif
	vec3 paneWide = vec3( length( paneFrame[ 0 ].xyz ), length( paneFrame[ 1 ].xyz ), max( length( paneFrame[ 2 ].xyz ), 0.0001 ) );
	vPane = vec4( position.xy * paneWide.xy, paneWide.xy );
	vPaneEye = ( cameraPosition - ( paneFrame * vec4( position, 1.0 ) ).xyz ) * mat3( paneFrame[ 0 ].xyz / paneWide.x, paneFrame[ 1 ].xyz / paneWide.y, paneFrame[ 2 ].xyz / paneWide.z );
	vRoom = roomNumber( paneFrame[ 3 ].xyz );
	// (squared: it is mixed in as light, and the points add as the display's numbers do)
	vRing = 1.0 - pastRing( paneFrame[ 3 ].xz - cityRing.xy, cityRing.z, ${ROOM_FADE.toFixed(2)} ); vRing *= vRing;
	float paneUp = paneFrame[ 3 ].y - ${PAVEMENT_LEVEL.toFixed(3)}, paneFoot = paneUp - 0.5 * paneWide.y, paneHead = paneUp + 0.5 * paneWide.y;
	float shopKind = paneHead < 3.5 ? 0.0 : paneFoot < 1.2 ? 1.0 : 2.0;
#ifdef USE_INSTANCING_COLOR
	// (one of the other rooms but the shut and the empty shop, the third and fourth)
	if ( shopKind < 0.5 && min( instanceColor.r, min( instanceColor.g, instanceColor.b ) ) >= 1.0 && abs( fract( ( instanceColor.r - 1.0 ) * ${STEPS.toFixed(1)} ) * ${GROUPS.toFixed(1)} - 3.0 ) > 1.0 ) shopKind = 1.0;
#endif
	vShop = vec4( dot( paneFrame[ 3 ].xyz, paneFrame[ 0 ].xyz ) / paneWide.x, ( shopKind > 1.5 ? paneFoot - 0.05 : 0.0 ) - paneUp, max( paneHead + 0.12, shopKind < 0.5 ? 3.45 : shopKind < 1.5 ? 5.3 : 0.0 ) - paneUp, shopKind );`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float shopGlow;
uniform float shopDay;
uniform vec3 roomGlow;
uniform float roomShare;
uniform float mastLamp;
varying vec4 vPane;
varying vec3 vPaneEye;
varying float vRoom;
varying vec4 vShop;
varying float vRing;
${LIGHT_ON}
${ROOM_LIGHT}
${INSIDE}`)
      .replace('#include <color_fragment>', `vec3 shopLight = vec3( 0.0 ), roomLamp = vec3( 0.0 );
float room = 0.0;
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
	vec3 shopMark = step( vec3( 1.0 ), vColor.rgb );
	diffuseColor *= vec4( vColor.rgb - shopMark, vColor.a );
	float isRoom = shopMark.y * ( 1.0 - shopMark.x );
	if ( isRoom > 0.5 ) {
		if ( shopMark.z > 0.5 ) { room = vRing; roomLamp = diffuseColor.rgb * ( diffuseColor.r > 3.0 * diffuseColor.g ? mastLamp : 1.0 ); }
		else {
			// (dark, it is glass like its neighbors')
			diffuseColor.rgb = vec3( 0.082, 0.140, 0.165 );
			room = roomOn( roomShare, vRoom ) * vRing;
			if ( room > 0.0 ) roomLamp = roomInside();
		}
	} else if ( shopMark.x > 0.5 ) {
		float number = floor( fract( ( vColor.r - 1.0 ) * ${STEPS.toFixed(1)} ) * ${GROUPS.toFixed(1)} );
		bool special = shopMark.y * shopMark.z > 0.5;
		float lamps = shopGlow <= 0.0 ? 0.0 : ( special ? step( number, 1.5 ) : shopOpen( number ) ) * shopGlow * vRing;
		// (seen at a slant the glass keeps more of the day out of sight, and past
		// 200 m, before the far city's plain panes, there is none to see)
		float away = length( vPaneEye ), slant = 1.0 - abs( vPaneEye.z ) / away;
		float day = vShop.w < 1.5 ? shopDay * ( 1.0 - slant * slant * slant ) * ( 1.0 - smoothstep( 90.0, 200.0, away ) ) : 0.0;
		if ( lamps + day > 0.0 ) {
			vec3 tint = special ? ( number > 0.5 ? ${vec(WARM)} : ${vec(COOL)} ) : mix( mix( ${vec(WARM)}, ${vec(COOL)}, shopMark.y ), ${vec(SHOP_COLOURS[2])}, shopMark.z );
			vec4 inside = shopInside( away, number, special && number > 2.5 );
			shopLight = inside.rgb * ( tint * lamps + ${vec(DAYLIGHT)} * ( inside.w * day ) );
		}
	}
#endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
	totalEmissiveRadiance += shopLight;`)
      .replace('#include <tonemapping_fragment>', `#include <tonemapping_fragment>
	gl_FragColor.rgb = mix( gl_FragColor.rgb, roomGlow * roomLamp, room );`);
  };
  material.customProgramCacheKey = () => 'city-glass-v3';
  return material;
}
// The room behind a lit pane, worked out from the way it is seen through it:
// where the line of sight meets the box behind the glass. No geometry and no
// texture, and it moves as a real one does as the player goes by.
const INSIDE = /* glsl */`
// The box is \`deep\` m back, from \`low\` to \`high\` up, and \`wide\` across from the pane's middle (0: endless).
// Returns where the line of sight ends in it, and which side it ends on: 0 back, 1 ceiling, 2 floor, 3 a side
vec4 insideAt( float deep, float low, float high, float wide ) {
	vec3 way = - normalize( vPaneEye ), at = vec3( vPane.xy, 0.0 );
	float back = deep / max( - way.z, 0.001 ), up = ( ( way.y > 0.0 ? high : low ) - at.y ) / ( abs( way.y ) < 0.0001 ? ( way.y > 0.0 ? 0.0001 : - 0.0001 ) : way.y );
	float across = wide > 0.0 ? ( ( way.x > 0.0 ? wide : - wide ) - at.x ) / ( abs( way.x ) < 0.0001 ? ( way.x > 0.0 ? 0.0001 : - 0.0001 ) : way.x ) : 1e6;
	float t = min( back, min( up, across ) );
	return vec4( at + way * t, t == back ? 0.0 : t == up ? ( way.y > 0.0 ? 1.0 : 2.0 ) : 3.0 );
}
float insideHash( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
vec3 roomInside() {
	float other = fract( vRoom * 13.7 ), third = fract( vRoom * 31.3 );
	vec3 tint = other < 0.22 ? ${vec(ROOM_COLOURS[1])} : other > 0.86 ? ${vec(ROOM_COLOURS[2])} : ${vec(ROOM_COLOURS[0])};
	vec4 seen = insideAt( 3.1, - 0.5 * vPane.w - 0.8, 0.5 * vPane.w + 0.3, 0.5 * vPane.z + 0.5 + third );
	float shade = seen.w < 0.5 ? 0.8 : seen.w < 1.5 ? 1.12 : seen.w < 2.5 ? 0.42 : 0.62;
	// (a curtain at one side of some, a blind part way down others)
	float edge = vPane.x * ( third < 0.5 ? 1.0 : - 1.0 );
	if ( other < 0.45 && edge > vPane.z * 0.5 - 0.28 * vPane.z ) shade = 0.7;
	else if ( other > 0.62 && vPane.y > vPane.w * ( 0.5 - 0.5 * third ) ) shade = 0.92;
	return tint * shade * ( 0.72 + 0.34 * third );
}
// What is behind a shop's or a hall's pane, this far from the eye: its color
// under the lamps, and how much more or less of the day reaches it, which
// falls in through the glass onto the floor and leaves the ceiling dark
vec4 shopInside( float away, float number, bool empty ) {
	float deep = vShop.w < 0.5 ? 3.4 : 6.0;
	vec4 seen = insideAt( deep, vShop.y, vShop.z, 0.0 );
	float back = - seen.z / deep, up = seen.y - vShop.y, along = seen.x + vShop.x;
	if ( seen.w > 1.5 ) return vec4( vec3( 0.34 - 0.23 * back ), 2.3 - 0.9 * back );
	if ( seen.w > 0.5 ) return vec4( vec3( 1.05 + 0.5 * step( 0.72, fract( along * 0.4 ) ) ), 0.34 );
	// Far off, whatever is on the back wall is its own mean, or it would shimmer
	float near = 1.0 - smoothstep( 24.0, 60.0, away );
	if ( vShop.w > 0.5 ) {
		// A hall's is stone, with a pair of lifts and a desk on the ground floor
		vec3 stone = vec3( 0.6, 0.58, 0.54 ) * ( 0.84 + 0.06 * up );
		float at = fract( along / 7.2 ) * 7.2, lift = abs( abs( at - 2.4 ) - 0.85 );
		vec3 wall = stone * ( fract( along / 1.8 ) < 0.03 ? 0.72 : 1.0 );
		if ( vShop.w < 1.5 && up < 2.25 && lift < 0.62 ) wall = lift > 0.52 || up > 2.15 ? vec3( 0.2, 0.21, 0.22 ) : vec3( 0.4, 0.43, 0.45 ) * ( lift < 0.02 ? 0.5 : 1.0 );
		if ( vShop.w < 1.5 && up < 1.1 && abs( at - 5.6 ) < 1.15 ) wall = up > 1.02 ? vec3( 0.5, 0.47, 0.42 ) : vec3( 0.34, 0.22, 0.14 );
		return vec4( mix( stone * 0.9, wall, near ), 0.9 );
	}
	float bay = floor( along / 2.7 ), at = along - bay * 2.7;
	vec3 wall = mix( vec3( 0.68, 0.5, 0.31 ), vec3( 0.36, 0.52, 0.47 ), fract( number * 0.37 ) ) * ( empty ? 0.55 : 0.92 + 0.12 * up );
	// Along a shop's, shelves in most of the bays, with goods of all colors,
	// and in the rest a counter with a picture over it
	float kind = empty ? - 1.0 : insideHash( bay );
	if ( kind >= 0.0 && kind <= 0.38 ) {
		vec3 fitting = up < 1.0 && at > 0.35 ? ( up > 0.92 ? vec3( 0.55, 0.48, 0.38 ) : vec3( 0.3, 0.19, 0.12 ) ) :
			abs( up - 1.75 ) < 0.36 && abs( at - 1.5 ) < 0.56 ? ( abs( up - 1.75 ) < 0.3 && abs( at - 1.5 ) < 0.5 ? 0.5 + 0.3 * cos( 6.2832 * ( kind * 9.0 + vec3( 0.0, 0.36, 0.62 ) ) ) : vec3( 0.22, 0.17, 0.13 ) ) : wall;
		wall = mix( wall * 0.85, fitting, near );
	}
	if ( kind > 0.38 && at > 0.3 && up < 2.15 ) {
		float row = floor( up / 0.54 ), item = floor( ( at - 0.3 ) / 0.34 ), one = insideHash( item + row * 7.0 + bay * 31.0 );
		bool goods = up - row * 0.54 < 0.12 + 0.32 * one && one > 0.14;
		vec3 hue = 0.64 + 0.32 * cos( 6.2832 * ( 0.4 + 0.62 * fract( one * 7.0 ) + vec3( 0.0, 0.36, 0.62 ) ) );
		wall = mix( vec3( 0.42, 0.4, 0.36 ), goods ? hue * ( 0.45 + 0.4 * one ) : vec3( 0.23, 0.19, 0.15 ), near );
	}
	return vec4( wall, 1.0 );
}`;

// A pane's color by day, as a hex string, whether or not it is marked
export function daylight(colour) {
  if (typeof colour === 'string') return colour;
  const plain = plainColours.get(colour);
  if (plain) return plain;
  const c = new THREE.Color(colour);
  if (c.r >= 1) { c.r -= 1; if (c.g >= 1) c.g -= 1; if (c.b >= 1) c.b -= 1; }
  return `#${c.getHexString()}`;
}

// A lit room's color, marked to be drawn with the glass (see above), and
// back. An ordinary room's is LIT_PANE; any other color is a lamp's own.
const LIT_PANE = new THREE.Color('#e3c38d'), rooms = new Map();
export function roomLit(colour) {
  let lit = rooms.get(colour);
  // (red and blue under one: at one, a mast's red lamp was taken for a shop's)
  if (!lit) {
    lit = new THREE.Color(colour);
    const lamp = differs(lit);
    lit.setRGB(Math.min(lit.r, .999), Math.min(lit.g, .999) + 1, Math.min(lit.b, .999) + (lamp ? 1 : 0), THREE.LinearSRGBColorSpace);
    if (typeof colour === 'string') rooms.set(colour, lit);
  }
  return lit;
}
export const roomColour = colour => { if (colour.g >= 1 && colour.r < 1) { colour.g -= 1; if (colour.b >= 1) colour.b -= 1; } return colour; };
// Whether a pane's color is a lamp's own and not a room's (in a block with no
// other glass its rooms keep a draw of their own, unmarked), and whether that
// is a mast's red one, which blinks
const differs = c => Math.abs(c.r - LIT_PANE.r) + Math.abs(c.g - LIT_PANE.g) + Math.abs(c.b - LIT_PANE.b) > .05;
export const isLamp = colour => colour.g >= 1 ? colour.b >= 1 : differs(colour);
export const isMast = colour => colour.r > 3 * (colour.g % 1);

// A pane's color, marked to glow at night: `light` 0 warm, 1 cool white, 2
// dim warm, and three times the shop's number more (see shopOpen), or one of ROOMS
const marked = new Map(), plainColours = new WeakMap();
export function nightLit(colour, light = 0) {
  const key = `${colour} ${light}`;
  let lit = marked.get(key);
  if (!lit) {
    lit = new THREE.Color(colour);
    const kind = shopKind(light), other = light >= ROOMS, group = other ? light - ROOMS : shopGroup(light); plainColours.set(lit, `#${lit.getHexString()}`);
    lit.r = 1 + (Math.min(STEPS - 1, Math.floor(lit.r * STEPS)) + (group + .5) / GROUPS) / STEPS;
    if (other || kind === 1) lit.g += 1; if (other || kind === 2) lit.b += 1;
    marked.set(key, lit);
  }
  return lit;
}
// and the light a marked pane's color stands for, or -1 for no shop's
export function lightOf(r, g, b) {
  if (r < 1) return -1;
  const steps = (r - 1) * STEPS, group = Math.floor((steps - Math.floor(steps)) * GROUPS);
  return g >= 1 && b >= 1 ? ROOMS + group : (g >= 1 ? 1 : b >= 1 ? 2 : 0) + 3 * group;
}
