// The surface hook for the machines that can least afford it: a software
// renderer, which works out both sides of every branch, a headset, and any
// that starts at the lower graphics levels. Snow still lies and streets still
// shine and stand in the lamps' light, without the puddles, patches, wheel
// tracks, cloud shadows and mirrored housefronts. Which of the two a page
// uses is settled once, before anything is compiled (see setSurfaceDetail).
export const PLAIN_GROUND = /* glsl */`
uniform vec4 groundAmount; // wetness, lying snow, rain, lit rooms
uniform vec2 groundSky;    // the weather's clock, wind
uniform sampler2D groundPattern; // (the water's facets are drawn from it: see city-water.js)
float surfacePool = 0.0, surfaceRing = 0.0, surfaceGloss = 1.0, surfaceWater = 0.0;
float dropRings( vec2 at, float time ) { return 0.0; }
void groundWeather( inout vec3 color, inout float rough, inout float metal, vec3 place ) {
	surfaceSnowed = surfaceWet = 0.0;
	if ( groundAmount.x + groundAmount.y > 0.0 ) {
		bool road = surfaceRoad > 0.5 || surfaceSnow.w >= 1.0;
		vec4 takes = road ? ROAD_TAKES : surfaceSnow;
		float up = surfaceNormal.y;
		surfaceSnowed = clamp( ( groundAmount.y - takes.x ) / ( takes.y - takes.x ), 0.0, 1.0 ) * smoothstep( 0.1, 0.62, up ) * takes.z;
		surfaceWet = groundAmount.x * takes.w * smoothstep( 0.6, 0.95, up ) * ( 1.0 - surfaceSnowed );
		color = mix( color * ( 1.0 - 0.3 * surfaceWet ), vec3( 0.68, 0.73, 0.8 ) * ( road ? 0.6 : 1.0 ), surfaceSnowed );
		rough = mix( mix( rough, 0.32, surfaceWet ), 0.85, surfaceSnowed ); metal *= 1.0 - surfaceSnowed;
	}
}`;
export const PLAIN_SHADE = /* glsl */`
float cloudShade( vec3 place ) { return 1.0; }`;
export const PLAIN_MIRROR = /* glsl */`
vec3 skyMirror( vec3 color, vec3 place ) {
	if ( surfaceMirror.y * surfacePanes + surfaceWet > 0.0 ) {
		vec3 toward = isOrthographic ? vec3( - viewMatrix[ 0 ].z, - viewMatrix[ 1 ].z, - viewMatrix[ 2 ].z ) : normalize( place - cameraPosition ), ray = reflect( toward, surfaceNormal );
		ray.y = surfaceWater > 0.0 ? abs( ray.y ) : max( ray.y, 0.0 );
		float facing = 1.0 - max( dot( - toward, surfaceNormal ), 0.0 ), glancing = facing * facing;
		float amount = ( surfaceMirror.x + surfaceMirror.y * glancing * facing * mix( glancing, sqrt( facing ), surfaceWater ) ) * surfacePanes;
		amount = max( amount, surfaceWet * ( 0.05 + 0.42 * glancing * glancing ) );
		color = mix( color, hazeSky( ray, hazeHorizon, hazeAway, hazeZenith, hazeGlow, hazeSun ), amount * ( 1.0 - surfaceSnowed ) );
	}
	return color;
}`;
