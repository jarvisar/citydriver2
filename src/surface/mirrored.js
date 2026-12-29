import * as THREE from 'three';

// What wet streets and the water mirror of the city itself, drawn for them
// before the scene (see effects/mirror.js). Each is a picture as the lens sees
// it, so a fragment reads it at its own place on the screen: the city upside
// down in the street, and in the water. Where it holds nothing (the sky, and
// what is off the screen) the mirror worked out from the sky and the street
// map shows (see sky-mirror.js).
// (`drawn`: whether this page's surfaces can show them at all, `waterSeen`: any water was in view in the last picture)
export const mirrored = { drawn: true, waterSeen: false, street: { value: null }, water: { value: null }, at: { value: new THREE.Vector4(1, 1, 0, 0) } };
export const mirroredUniforms = { mirroredStreet: mirrored.street, mirroredWater: mirrored.water, mirroredAt: mirrored.at };
export const MIRRORED = /* glsl */`
uniform sampler2D mirroredStreet;
uniform sampler2D mirroredWater;
uniform vec4 mirroredAt; // one over the screen's width and height (px), and how much of each picture shows
vec3 withMirrored( vec3 color, vec4 seen, float amount ) { return mix( color, seen.rgb / max( seen.a, 0.01 ), amount * smoothstep( 0.08, 0.6, seen.a ) ); }
// How much of what a wet street mirrors here is the city, before the sun
float mirroredOver() { return mirroredAt.z * smoothstep( 0.2, 0.8, textureLod( mirroredStreet, gl_FragCoord.xy * mirroredAt.xy, 1.0 ).a ); }
// A film of water draws it out up and down, and a puddle a little less. (No
// sharper: the picture is small, and in a clear puddle its own pixels showed.)
vec3 mirroredInStreet( vec3 color, float film ) {
	vec2 at = gl_FragCoord.xy * mirroredAt.xy;
	float level = 2.4 * film, reach = 0.03 * film;
	vec4 seen = textureLod( mirroredStreet, at, level ) * 0.4;
	seen += ( textureLod( mirroredStreet, at + vec2( 0.0, reach ), level ) + textureLod( mirroredStreet, at - vec2( 0.0, reach ), level ) ) * 0.2;
	seen += ( textureLod( mirroredStreet, at + vec2( 0.0, 2.2 * reach ), level + 0.6 ) + textureLod( mirroredStreet, at - vec2( 0.0, 2.2 * reach ), level + 0.6 ) ) * 0.1;
	return withMirrored( color, seen, mirroredAt.z );
}
// Each facet of the water leans its own way and shows another part of it, less
// so far off, where they are too small to tell apart and it would shimmer
vec3 mirroredInWater( vec3 color, vec3 toward, vec3 normal, float away ) {
	vec2 way = normalize( toward.xz + 1e-5 ), lean = vec2( dot( normal.xz, vec2( - way.y, way.x ) ) * ( 0.25 + abs( toward.y ) ), dot( normal.xz, way ) );
	float calm = smoothstep( 40.0, 260.0, away );
	lean *= 0.35 - 0.27 * calm;
	vec2 own = gl_FragCoord.xy * mirroredAt.xy, at = own + lean, aside = vec2( 0.0, 0.012 );
	vec4 seen = 0.5 * textureLod( mirroredWater, at, 1.0 + calm ) + 0.25 * ( textureLod( mirroredWater, at + aside, 2.0 + calm ) + textureLod( mirroredWater, at - aside, 2.0 + calm ) );
	// (one that leans up past the foot of a quay finds nothing there, and would show the sky in front of it)
	if ( lean.y > 0.0 ) seen += textureLod( mirroredWater, own, 2.0 ) * ( 1.0 - seen.a );
	return withMirrored( color, seen, mirroredAt.w );
}`;
