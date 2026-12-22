import * as THREE from 'three';
import { HAZE_AMOUNT, HAZE_SKY } from '../player-fog.js';
import { LAMPS_AT, lightMap } from './light-map.js';

// The light on what is in the air (rain, snow, spray, mist), as the display
// shows it, for the vertex shaders that place it.
//
// The sky's own light comes from behind and above it: it is bright against a
// dark wall and hardly there against the sky. A lamp's is found from its pool
// on the ground under the drop (see light-map.js). How strong that is tells
// how far to the side the lamp is, and so how far off it is in the air: near
// under its head, and nothing over it or out of its cone.
//
// (a street lamp's light on the ground right under it: LAMP_LIGHT in
// city-lights.js. Its pool falls to half 4 m out: POOL is that slope, m2.)
const LAMP_PEAK = 5.2, POOL = 19.7, GROUND = 24, HEAD = 7.3;
export const AIR_LIGHT = /* glsl */`
uniform vec3 hazeOrigin;
uniform vec4 hazeRange;
uniform vec2 hazeHeight;
uniform vec3 hazeMist;
uniform vec3 hazeHorizon;
uniform vec3 hazeAway;
uniform vec3 hazeZenith;
uniform vec3 hazeGlow;
uniform vec3 hazeSun;
uniform vec3 airWhite; // lying snow's color in the open, which a flake has too
uniform vec4 air; // how much of the sky's light is on it and how much more, a strike's flash, and 1 if any lamp is on
${HAZE_SKY}
${HAZE_AMOUNT}
${LAMPS_AT}
vec3 skyOn( vec3 way ) {
	return hazeSky( normalize( vec3( way.x, abs( way.y ) * 0.5 + 0.1, way.z ) ), hazeHorizon, hazeAway, hazeZenith, hazeGlow, hazeSun ) * air.x + air.y + air.z;
}
float hazeOver( vec3 place ) { return hazeAmount( place - hazeOrigin, hazeRange, hazeHeight, hazeMist ); }
vec3 lampsOn( vec3 place ) {
	float up = place.y - ${GROUND.toFixed(1)};
	if ( air.w <= 0.0 || up > 9.0 ) return vec3( 0.0 );
	vec4 lamps = lampsAt( place.xz );
	float most = max( lamps.r, max( lamps.g, lamps.b ) );
	vec3 light = vec3( 0.0 );
	if ( most > 0.004 ) {
		float strong = min( most / ${LAMP_PEAK.toFixed(2)}, 1.0 ), aside2 = ( pow( strong, -0.667 ) - 1.0 ) * ${POOL.toFixed(1)}, under = ${HEAD.toFixed(1)} - max( up, 0.0 );
		float away2 = aside2 + under * under, cone = smoothstep( 0.12, 0.5, under / sqrt( away2 + 0.01 ) );
		light = lamps.rgb / most * ( cone * 42.0 / ( away2 + 5.0 ) );
	}
	return light + vec3( 1.0, 0.92, 0.78 ) * lamps.a * ( 1.0 - smoothstep( 0.9, 2.4, up ) );
}
// The two together: added as light is and not as the display's numbers are, or
// a tail lamp would turn a bright day's spray pink. What a lamp lights is
// thicker (most) than what only the sky does (least).
vec4 airLit( vec3 sky, vec3 lamps, float least, float most ) {
	vec3 own = pow( sky, vec3( 2.2 ) ), light = 1.0 - exp( - lamps );
	float bright = max( light.r, max( light.g, light.b ) );
	return vec4( pow( min( own + light, 1.0 ), vec3( 0.4545 ) ), 1.0 ) * mix( least, most, bright / ( bright + own.g + 0.03 ) );
}`;

// (the haze's uniforms hold PlayerFog's own objects once a fog is seen)
export const airUniforms = () => ({
  hazeOrigin: { value: new THREE.Vector3() }, hazeRange: { value: new THREE.Vector4(1e9, 0, 1e9, 2e9) }, hazeHeight: { value: new THREE.Vector2(0, 1) }, hazeMist: { value: new THREE.Vector3(0, 1, 0) },
  hazeHorizon: { value: new THREE.Vector3(.7, .75, .8) }, hazeAway: { value: new THREE.Vector3(.7, .75, .8) }, hazeZenith: { value: new THREE.Vector3(.7, .75, .8) }, hazeGlow: { value: new THREE.Vector3() }, hazeSun: { value: new THREE.Vector3(0, 1, 0) },
  ...lightMap.uniforms, screen: { value: new THREE.Vector3(640, 360, 0) }, air: { value: new THREE.Vector4(1, 0, 0, 0) }, airWhite: { value: new THREE.Vector3(.7, .75, .8) },
});
// Lying snow's color under a sky and a light (see cityState), near enough as
// the renderer tone maps it: it is what a flake is seen against
export function whiteUnder({ skyColor, skyLight, lightColor, lightIntensity, lightDirection, exposure }, out) {
  const own = key => (1 - Math.exp(-.24 * ((skyColor[key] * skyLight + lightColor[key] * lightIntensity * Math.max(0, lightDirection.y)) * exposure) ** 1.5)) ** .4545;
  return out.set(own('r'), own('g'), own('b'));
}
export function bindAir(uniforms, fog) {
  if (!fog?.isPlayerFog || uniforms.hazeRange.value === fog.range) return;
  uniforms.hazeOrigin.value = fog.origin; uniforms.hazeRange.value = fog.range; uniforms.hazeHeight.value = fog.height; uniforms.hazeMist.value = fog.mist;
  uniforms.hazeHorizon.value = fog.shown.horizon; uniforms.hazeAway.value = fog.shown.away; uniforms.hazeZenith.value = fog.shown.zenith; uniforms.hazeGlow.value = fog.shown.glow; uniforms.hazeSun.value = fog.sun;
}
// Its color is already the display's, with what it hides of what is behind it in alpha
export const AIR_DRAW = { transparent: true, premultipliedAlpha: true, depthTest: true, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide };
