import * as THREE from 'three';
import { LEAN, PATTERN_SIZE, PATTERN_TEXELS, groundPattern } from './ground-pattern.js';
import { STREET_MAP, streetMap } from './street-map.js';

// Snow lying on whatever faces up, and wet ground with puddles in its low
// spots. `amount` is the city's wetness and lying snow (0 to 1 each, see
// CityWeather), how hard it is raining and how brightly the lit rooms show.
const amount = { value: new THREE.Vector4() }, sky = { value: new THREE.Vector2(0, .25) }, pattern = { get value() { return groundPattern(); } };
export const groundWeather = {
  uniforms: { groundAmount: amount, groundSky: sky, groundPattern: pattern, ...streetMap.uniforms },
  // (`clock`: the weather's, by which drops fall in the puddles)
  set(wetness, snow, rain = 0, clock = 0, rooms = 0, wind = .25) { amount.value.set(wetness, snow, rain, rooms); sky.value.set(clock % 4096, wind); },
};
// Puddles take this much of a road at most (and less of the pavements, by how much rain wets them)
export const PUDDLES = .13;
// and are as shallow as this along their shore, of the pattern's height (about 4 m of it from low to high)
export const SHORE = .09;
// Seen along the street that is squashed into a line, so it widens with the
// distance over the height of the eye, up to SHORE_MOST. (By the eye alone: by
// each facet's own slope too, it left a crease where two of them meet.)
const SHORE_SEEN = .0045, SHORE_MOST = .3;
const f = value => value.toFixed(4);
export const GROUND_WEATHER = /* glsl */`
uniform vec4 groundAmount; // wetness, lying snow, rain, lit rooms
uniform vec2 groundSky;    // the weather's clock, wind
uniform sampler2D groundPattern; // see ground-pattern.js
${STREET_MAP}
vec4 surfaceStreet;        // the street it is on, once asked for (see streetAt)
vec2 surfaceAside;         // which way is to the right of it (x east, z south)
float surfacePool, surfaceRing, surfaceGloss = 1.0, surfaceWater = 0.0;
// How much of a pixel lies past an edge \`inside\` it by so much of the
// pattern, \`blur\` the pattern's change over the pixel
float groundEdge( float inside, float blur ) { return clamp( inside / max( blur, 0.004 ) + 0.5, 0.0, 1.0 ); }
// Rings spreading where drops fall: a drop to a cell at a time, each time in another spot
float dropRings( vec2 at, float time ) {
	vec2 cell = floor( at ), seed = fract( cell * vec2( 0.1031, 0.1137 ) + 0.371 );
	seed += dot( seed, seed.yx + 33.33 );
	float age = time + fract( ( seed.x + seed.y ) * seed.x ), turn = floor( age ); age -= turn;
	vec2 spot = 0.5 + 0.34 * sin( seed * 91.7 + turn * vec2( 2.399, 1.713 ) );
	float away = length( at - cell - spot );
	return ( 1.0 - smoothstep( 0.0, 0.075, abs( away - 0.5 * age ) ) ) * ( 1.0 - age ) * step( away, 0.5 );
}
void groundWeather( inout vec3 color, inout float rough, inout float metal, vec3 place ) {
	surfaceSnowed = surfaceWet = surfacePool = surfaceRing = 0.0; surfaceStreet = vec4( 60.0, 60.0, -1.0, 0.0 );
	bool wets = groundAmount.x * surfaceSnow.w > 0.0, snows = groundAmount.y > surfaceSnow.x;
	vec2 dx = dFdx( place.xz ), dy = dFdy( place.xz );
	float up = surfaceNormal.y;
	if ( ( wets || snows ) && up > 0.1 ) {
		// (the paint on the asphalt is as wet as it is, though the ground's material draws it)
		bool road = surfaceRoad > 0.5 || surfaceSnow.w >= 1.0 || ( surfaceSnow.w > 0.5 && abs( place.y - streetFrame.z ) < 0.03 ), patches = surfaceMirror.w > 0.0;
		vec4 takes = road ? ROAD_TAKES : surfaceSnow;
		// (the pattern read as sharply as a pixel's middling width allows, and its
		// edges softened by the widest; far off a patch is its share of the ground)
		float wide = sqrt( max( dot( dx, dx ), dot( dy, dy ) ) ), narrow = sqrt( min( dot( dx, dx ), dot( dy, dy ) ) ), merged = smoothstep( 0.3, 1.6, wide );
		vec4 lie = patches ? textureLod( groundPattern, place.xz * ${f(1 / PATTERN_SIZE)}, log2( max( sqrt( wide * narrow ) * ${f(PATTERN_TEXELS / PATTERN_SIZE)}, 1.0 ) ) ) : vec4( 0.5 );
		vec2 lean = ( lie.gb - 0.5 ) * ${f(2 * LEAN)};
		float blur = 1.4 * ( abs( dot( lean, dx ) ) + abs( dot( lean, dy ) ) );
		// Where the wheels go: two tracks to a lane, wandering a little, that end at the junctions
		float track = 0.0, gutter = 0.0, open = 0.0;
		if ( road || ( wets && takes.w > 0.5 ) ) {
			surfaceStreet = streetAt( place.xz ); surfaceAside = vec2( sin( surfaceStreet.w ), cos( surfaceStreet.w ) );
			if ( road && surfaceStreet.z >= 0.0 ) {
				vec4 kind = streetKinds[ int( surfaceStreet.z + 0.5 ) ];
				float across = abs( surfaceStreet.x ), pixel = abs( dot( surfaceAside, dx ) ) + abs( dot( surfaceAside, dy ) );
				float lane = min( abs( across - kind.x ) + step( kind.x, 0.1 ) * 60.0, abs( across - kind.y ) );
				open = smoothstep( 0.0, 7.0, surfaceStreet.y );
				track = open * mix( clamp( ( 0.3 + ( lie.r - 0.5 ) * 0.26 - abs( lane - 0.74 ) ) / max( 0.07, pixel ) + 0.5, 0.0, 1.0 ), 0.22, smoothstep( 0.3, 1.2, pixel ) );
				gutter = open * smoothstep( kind.z - 2.0, kind.z - 0.2, across );
			}
		}
		if ( wets ) {
			// Low spots fill first and dry last, the gutters among them
			float low = mix( lie.r, lie.a, 0.22 ) + 0.16 * gutter * smoothstep( 0.03, 0.4, groundAmount.x ), share = ${f(PUDDLES)} * smoothstep( 0.03, 0.55, groundAmount.x ) * takes.w * takes.w * ( 1.0 - smoothstep( 0.1, 0.5, groundAmount.y ) );
			// (shallow along its shore: with an edge as sharp as a facet's, what it
			// mirrors was cut off along a line from what the film round it does)
			vec3 seen = place - cameraPosition;
			float shore = clamp( ${f(SHORE_SEEN)} * dot( seen, seen ) / max( - seen.y, 0.5 ), ${f(SHORE)}, ${f(SHORE_MOST)} );
			float deep = groundEdge( low - 1.0 + share * 1.35, max( blur, shore ) );
			surfacePool = smoothstep( 0.985, 0.999, up ) * mix( deep * deep * ( 3.0 - 2.0 * deep ), share, merged );
			surfaceWet = max( surfacePool, smoothstep( 0.6, 0.95, up ) * takes.w * smoothstep( 0.0, 0.85, groundAmount.x * 2.0 - 1.0 + low ) );
			color *= 1.0 - 0.32 * surfaceWet - 0.12 * surfacePool;
			rough = mix( mix( rough, 0.3, surfaceWet ), 0.1, surfacePool );
			surfaceGloss = ( 0.72 + 0.4 * lie.a ) * ( 1.0 - 0.2 * track );
			if ( groundAmount.z * surfacePool > 0.0 && wide < 0.09 )
				surfaceRing = surfacePool * groundAmount.z * ( 1.0 - smoothstep( 0.02, 0.09, wide ) ) * ( dropRings( place.xz * 1.7, groundSky.x * 1.3 ) + dropRings( place.zx * 1.7 + 0.5, groundSky.x * 1.3 + 0.5 ) );
		}
		if ( snows ) {
			// Lawns whiten first, then roofs, then paving, and the roads last and least
			float green = smoothstep( 0.015, 0.09, color.g - max( color.r, color.b ) ), late = road || ! patches ? 0.0 : 1.0 - green;
			float share = clamp( ( groundAmount.y - takes.x + 0.1 * green - 0.14 * late ) / ( takes.y - takes.x + 0.1 * late ), 0.0, 1.0 ) * smoothstep( 0.1, 0.62, up );
			if ( road ) share *= mix( 0.74, 0.86, open );
			float into = share * 1.3 - 0.15 - mix( lie.r, lie.a, 0.4 );
			// (what is still bare has a little on it too, or after dark it is a black hole in the white)
			surfaceSnowed = patches ? max( mix( groundEdge( into, blur ), share, merged ), 0.45 * share ) : share;
			// (its facets are painted a shade apart: under a snow sky the light hardly tells them)
			vec3 white = vec3( 0.68, 0.73, 0.8 ) * ( 1.0 + 0.7 * dot( lean, vec2( 0.55, 0.83 ) ) );
			if ( road ) {
				// Slush, which the wheels open down to wet asphalt
				white *= 0.6;
				surfaceSnowed *= 1.0 - 0.9 * track; surfaceWet = max( surfaceWet, track * groundAmount.y * 0.7 );
			}
			surfaceSnowed *= takes.z;
			color = mix( color, white, surfaceSnowed );
			rough = mix( rough, 0.85, surfaceSnowed ); metal *= 1.0 - surfaceSnowed;
			surfaceWet *= 1.0 - surfaceSnowed; surfacePool *= 1.0 - surfaceSnowed;
			// It lies in the pattern's own facets, rounded down at a patch's edge
			float rim = ( 1.0 - merged ) * clamp( 1.0 - into / ( 0.16 * length( lean ) + 0.004 ), 0.0, 1.0 );
			surfaceNormal = normalize( surfaceNormal + surfaceSnowed * vec3( lean.x, 0.0, lean.y ) * ( 0.22 + 1.1 * rim ) );
		}
	}
}`;
