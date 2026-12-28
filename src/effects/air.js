import * as THREE from 'three';
import { LAMPS_AT, lightMap } from '../surface/light-map.js';
import { groundPattern } from '../surface/ground-pattern.js';
import { ROAD_LEVEL } from '../world/city-route.js';
import { PASS, passVertex } from './pass.js';

// The light on what hangs in the air. In rain, snow and mist each street
// lamp stands over a cone of it and headlights throw beams, by day the sun
// comes through mist between the houses, and mist lies in low banks that
// drift down the streets. All of it is one walk along each line of sight,
// STEPS from the lens to what it sees, reading the lamps' map (one fetch for
// any number of them, see light-map.js) and the sun's shadow map. It is done
// small, each point of a 4 x 4 square starting a little further on, and the
// blur after takes the mean of the square: smooth, with no noise to crawl.
// In clear air there is nothing for the light to fall on, and none of it is
// drawn. (Tried: the sun in clear air. No street showed a beam, only a veil
// over the picture.)
const STEPS = 16, REACH = 130;
const f = value => value.toFixed(3);
const walk = /* glsl */`
uniform highp sampler2D depth;
uniform ivec3 grid;
uniform mat4 lensAt;
uniform vec4 lens;
uniform int steps;
uniform highp sampler2DShadow sunShadow;
uniform mat4 sunShadowAt;
uniform vec4 sunWay;   // the way to the sun, and how strong its light is
uniform vec3 sunLight;
uniform vec3 mistLight; // what the sky gives the mist
uniform vec4 thick;    // what is in the air: near the ground, in banks, how strong the lamps are in it, and beams
uniform vec2 drift;    // how far the banks have blown (m)
uniform sampler2D groundPattern;
${LAMPS_AT}
void main() {
	ivec2 cell = ivec2( gl_FragCoord.xy ), pixel = cell * grid.z + grid.z / 2;
	float d = texelFetch( depth, pixel, 0 ).r, away = d >= 1.0 ? lens.w : lens.z * lens.w / ( lens.w - d * ( lens.w - lens.z ) );
	vec3 ray = mat3( lensAt ) * vec3( ( ( vec2( pixel ) + 0.5 ) / vec2( textureSize( depth, 0 ) ) * 2.0 - 1.0 ) * lens.xy, - 1.0 ), eye = lensAt[ 3 ].xyz;
	float longer = length( ray ), far = min( away * longer, ${f(REACH)} );
	ray /= longer;
	// (which of the square's sixteen starts is this one's: neighbors far apart)
	ivec2 c = cell & 3;
	float start = ( float( ( ( c.x ^ c.y ) & 1 ) * 8 + ( c.y & 1 ) * 4 + ( ( c.x ^ c.y ) & 2 ) + ( c.y >> 1 ) ) + 0.5 ) / 16.0;
	vec3 lamps = vec3( 0.0 );
	float sun = 0.0, own = 0.0;
	for ( int i = 0; i < ${STEPS}; i ++ ) {
		if ( i >= steps ) break;
		// (closer together near the lens)
		float t = ( float( i ) + start ) / float( steps ), s = far * t * ( 0.35 + 0.65 * t ), wide = far * ( 0.35 + 1.3 * t ) / float( steps );
		vec3 at = eye + ray * s;
		float up = max( at.y - ${f(ROAD_LEVEL)}, 0.0 ), dense = thick.x * exp( up * - 0.07 ), bank = 0.0;
		if ( thick.y > 0.0 && up < 9.0 ) {
			// (a bank is a couple of meters deep, and its top is not level)
			float lie = textureLod( groundPattern, ( at.xz + drift ) / 150.0, 3.0 ).a * 0.7 + textureLod( groundPattern, ( at.zx + drift * 1.7 ) / 71.0, 2.0 ).r * 0.3;
			bank = thick.y * smoothstep( 0.42, 0.7, lie ) * exp( - up / ( 0.7 + 2.4 * lie ) );
			dense += bank;
		}
		// (none right before the lens, and what is far off is seen through all that is nearer)
		dense *= wide * smoothstep( 1.0, 9.0, s ) * exp( s * - 0.01 );
		own += bank * wide * smoothstep( 4.0, 22.0, s );
		if ( sunWay.w > 0.0 ) {
			vec3 in_ = ( sunShadowAt * vec4( at, 1.0 ) ).xyz;
			sun += dense * exp( s * - 0.004 ) * ( max( abs( in_.x - 0.5 ), abs( in_.y - 0.5 ) ) < 0.5 ? texture( sunShadow, in_ ) : 0.6 );
		}
		if ( thick.z > 0.0 && up < 8.0 ) {
			// (how far to the side the lamp is, told from its pool on the ground here: see AIR_LIGHT)
			vec4 on = lampsAt( at.xz );
			float most = max( on.r, max( on.g, on.b ) );
			if ( most > 0.004 ) {
				float aside2 = ( pow( min( most / 5.2, 1.0 ), - 0.667 ) - 1.0 ) * 19.7, under = 7.3 - up, away2 = aside2 + under * under;
				lamps += on.rgb / most * ( smoothstep( 0.25, 0.8, under / sqrt( away2 + 0.01 ) ) * 60.0 / ( away2 + 14.0 ) * dense * thick.z );
			}
			lamps += vec3( 1.0, 0.92, 0.78 ) * ( on.a * ( 1.0 - smoothstep( 0.4, 1.8, up ) ) * smoothstep( 0.0, 14.0, s ) * dense * thick.w );
		}
	}
	float toward = max( dot( ray, sunWay.xyz ), 0.0 );
	toward *= toward;
	gl_FragColor = vec4( sunLight * ( sun * sunWay.w * ( 0.1 + 0.4 * toward * toward + 0.5 * pow( toward, 12.0 ) ) ) + mistLight * own + lamps, away );
}`;
// (what stands at another depth has no part in it: no light is lost or gained at an edge)
const beside = (one, own) => `max( 0.002, 1.0 - 8.0 * abs( ${one} - ${own} ) / ${own} )`;
const blur = /* glsl */`
uniform sampler2D air;
void main() {
	ivec2 cell = ivec2( gl_FragCoord.xy ), last = textureSize( air, 0 ) - 1;
	float own = texelFetch( air, cell, 0 ).a;
	vec4 sum = vec4( 0.0 );
	for ( int y = - 2; y < 2; y ++ ) for ( int x = - 2; x < 2; x ++ ) {
		vec4 one = texelFetch( air, clamp( cell + ivec2( x, y ), ivec2( 0 ), last ), 0 );
		sum += vec4( one.rgb, 1.0 ) * ${beside('one.a', 'own')};
	}
	gl_FragColor = vec4( sum.rgb / sum.a, own );
}`;
// Over the picture as light is, never past white: what is bright already hardly changes
const over = /* glsl */`
uniform sampler2D air;
uniform highp sampler2D depth;
uniform vec4 lens;
varying vec2 vUv;
void main() {
	float d = texelFetch( depth, ivec2( gl_FragCoord.xy ), 0 ).r, own = d >= 1.0 ? lens.w : lens.z * lens.w / ( lens.w - d * ( lens.w - lens.z ) );
	ivec2 size = textureSize( air, 0 );
	vec2 at = vUv * vec2( size ) - 0.5, part = fract( at );
	ivec2 cell = ivec2( floor( at ) );
	vec4 sum = vec4( 0.0 );
	for ( int i = 0; i < 4; i ++ ) {
		ivec2 o = ivec2( i & 1, i >> 1 );
		vec4 one = texelFetch( air, clamp( cell + o, ivec2( 0 ), size - 1 ), 0 );
		vec2 share = mix( 1.0 - part, part, vec2( o ) );
		sum += vec4( one.rgb, 1.0 ) * ( ( share.x * share.y + 0.001 ) * ${beside('one.a', 'own')} );
	}
	gl_FragColor = vec4( pow( 1.0 - exp( - sum.rgb / sum.a ), vec3( 0.7 ) ), 1.0 );
}`;
const SCREEN = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneMinusDstColorFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };

const between = THREE.MathUtils.smoothstep;
// How thick the air is and how strong each light in it, for a sky's state (see
// cityState). All 0 in clear air. `seen` whether any of it is to be drawn.
export function airOf(state, out = {}) {
  const { rain, snow, mist } = state;
  out.dense = .009 * mist + .0045 * rain + .0035 * snow;
  out.bank = .05 * between(mist, .15, 1);
  const some = between(Math.max(mist, rain * .6, snow * .5), .02, .2);
  out.lamps = 1.5 * state.lamps * some; out.beams = .1 * state.beams * some;
  // (the light is the moon's after dark, which is too faint for this)
  out.sun = state.shadow > .004 ? 3.2 * mist * state.shadow * between(state.sunHeight, -1, 4) : 0;
  out.seen = out.lamps > .001 || out.beams > .0001 || out.sun > .001 || out.bank > .0001;
  return out;
}

export class Air {
  // `sun`: the one light. `shared`: the picture's uniforms (see Effects)
  constructor(shared, sun, { calm = false } = {}) {
    this.sun = sun; this.calm = calm; this.of = { seen: false };
    const target = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.walked = target(); this.smooth = target();
    this.uniforms = { ...shared, ...lightMap.uniforms, steps: { value: STEPS }, sunShadow: { value: null }, sunShadowAt: { value: sun.shadow.matrix }, sunWay: { value: new THREE.Vector4() }, sunLight: { value: new THREE.Vector3() }, mistLight: { value: new THREE.Vector3() }, thick: { value: new THREE.Vector4() }, drift: { value: new THREE.Vector2() }, groundPattern: { value: null } };
    const pass = (name, fragmentShader, uniforms, blending = { blending: THREE.NoBlending }) => new THREE.ShaderMaterial({ name, vertexShader: passVertex, fragmentShader, uniforms, ...PASS, ...blending });
    this.materials = [pass('AirWalk', walk, this.uniforms), pass('AirBlur', blur, { air: { value: this.walked.texture } }), pass('AirOver', over, { ...shared, air: { value: this.smooth.texture } }, SCREEN)];
  }
  // The sky's state, every frame
  set(state) {
    const { of, uniforms: u } = this;
    if (!airOf(state, of).seen) return;
    const { lightDirection: way, lightColor, skyColor, skyLight, exposure } = state, bright = .16 * skyLight * exposure;
    u.sunWay.value.set(way.x, way.y, way.z, of.sun); u.sunLight.value.set(lightColor.r, lightColor.g, lightColor.b);
    u.mistLight.value.set(skyColor.r * bright, skyColor.g * bright, skyColor.b * bright);
    u.thick.value.set(of.dense, of.bank, of.lamps, of.beams);
    // (with the clouds: see DRIFT in sky-clouds.js. The pattern comes round every 150 x 71 m and more)
    if (!this.calm) u.drift.value.set(-(state.blown * 2.6 % 10650), state.blown * 1.15 % 10650);
  }
  // (a map three has yet to draw can't be read as a shadow's: the sun has cast some by the time any of this is drawn)
  bind() { this.uniforms.sunShadow.value = this.sun.shadow.map?.depthTexture ?? null; this.uniforms.groundPattern.value = groundPattern(); }
  // `pass(material, target)` draws one over a target, or over the canvas
  draw(pass, width, height, steps) {
    const { uniforms: u, walked, smooth, materials } = this;
    for (const target of [walked, smooth]) if (target.width !== width || target.height !== height) target.setSize(width, height);
    this.bind(); u.steps.value = steps;
    pass(materials[0], walked); pass(materials[1], smooth); pass(materials[2], null);
  }
  release() { this.walked.setSize(1, 1); this.smooth.setSize(1, 1); }
  dispose() { this.walked.dispose(); this.smooth.dispose(); for (const material of this.materials) material.dispose(); }
}
