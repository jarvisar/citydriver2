import * as THREE from 'three';
import { GROUND_WEATHER, groundWeather } from './ground-weather.js';
import { SKY_MIRROR } from './sky-mirror.js';
import { MIRRORED, mirrored, mirroredUniforms } from './mirrored.js';
import { LIGHT_MAP, PLAIN_LIGHT, lightMap } from './light-map.js';
import { CLOUD_SHADE, cloudShade } from './cloud-shade.js';
import { PLAIN_GROUND, PLAIN_MIRROR, PLAIN_SHADE } from './plain.js';

// What the weather and the hour do to every lit surface of the city, added to
// each standard material's shader beside the haze (see patchPlayerFogShader):
//   lying snow and wet ground, by which way a face looks (ground-weather.js)
//   the shade of the clouds drifting over (cloud-shade.js)
//   the light of street lamps, shop windows and headlights (light-map.js)
//   the sky mirrored in glass, water and wet streets (sky-mirror.js)
// It is one shader for all of them, switched by uniforms: no material needs a
// program of its own for a kind of weather, and each part is stepped over
// while it has nothing to do.
//
// A material says what it takes in `userData.surface`:
//   snow: [from, to, most]  the lying snow (0 to 1) it starts to whiten at,
//     where it is as white as it gets, and how white that is. None without it.
//   wet: how much rain darkens and polishes it (0 to 1)
//   mirror: [straight on, at a glance]  how much of the sky it shows
//   lamps: how much of the lamps' light it takes (1 without it)
//   still: false for what moves, or is too small for it: the snow whitens it
//     by which way its faces look alone, and not in the ground's own patches
const DEFAULTS = { snow: [2, 3, 0], wet: 0, mirror: [0, 0], lamps: 1, still: true };
// The asphalt's own: the far city's is drawn by a material it shares with all
// else, and marks it (`surfaceRoad` 1)
export const ROAD_SURFACE = { snow: [.45, .95, .72], wet: 1 };
// A car's paint takes a little of the sky along its flanks, and more on a wet
// roof. The player's shakes off nearly all the snow.
export const PAINT_SURFACE = { mirror: [.02, .34], wet: .4, snow: [.5, 1, .1], lamps: .62, still: false };
const road = [...ROAD_SURFACE.snow, ROAD_SURFACE.wet].map(value => value.toFixed(3));

// Whether the page draws its surfaces in full or plainly (see plain.js). Set
// before the first program is made, and never after: like the page's
// antialiasing it goes by the level it starts on, since another shader would
// mean every program again in the middle of a drive.
let full = true;
export const setSurfaceDetail = detail => { full = mirrored.drawn = Boolean(detail); };
// (plainly, a wall that mirrors nothing is spared the sum: one program more, made with the rest)
const mirrors = material => { const { mirror, wet } = { ...DEFAULTS, ...material?.userData.surface }; return mirror[1] > 0 || wet > .3; };
export const surfaceKey = material => full ? '' : mirrors(material) ? ':plain' : ':plainest';
// (world space: vPlayerFogOffset is the way from the player, see PlayerFog)
export const surfacePars = () => /* glsl */`
uniform vec4 surfaceSnow;   // from, to, most, and how much rain wets it
uniform vec4 surfaceMirror; // the sky it shows straight on and at a glance, the lamps' light it takes, and whether snow lies on it in patches
uniform float sunGlint;     // whether the one light has a face to be mirrored
vec3 surfaceNormal;
float surfaceSnowed, surfaceWet, surfaceSunShade, surfaceRoad = 0.0, surfacePanes = 1.0;
const vec4 ROAD_TAKES = vec4( ${road.join(', ')} );
${full ? GROUND_WEATHER : PLAIN_GROUND}
${full ? CLOUD_SHADE : PLAIN_SHADE}
${full ? LIGHT_MAP : PLAIN_LIGHT}
${full ? MIRRORED + SKY_MIRROR : PLAIN_MIRROR}
`;
const albedo = () => /* glsl */`
	surfaceNormal = normal * mat3( viewMatrix );
	vec3 surfacePlace = vPlayerFogOffset + hazeOrigin;
	groundWeather( diffuseColor.rgb, roughnessFactor, metalnessFactor, surfacePlace );
${full ? '	if ( surfaceSnowed > 0.0 ) normal = normalize( mat3( viewMatrix ) * surfaceNormal );' : ''}
	surfaceSunShade = cloudShade( surfacePlace );
`;
const light = () => /* glsl */`
	reflectedLight.directSpecular *= sunGlint;
${full ? '	if ( surfaceWet > 0.0 && mirroredAt.z > 0.0 && abs( surfacePlace.y - streetFrame.z ) < 0.4 ) reflectedLight.directSpecular *= 1.0 - mirroredOver();' : ''}
	reflectedLight.directDiffuse += lampLight( surfacePlace, surfaceNormal ) * surfaceMirror.z * BRDF_Lambert( material.diffuseColor );
`;
const FINISH = /* glsl */`
	gl_FragColor.rgb = skyMirror( gl_FragColor.rgb, surfacePlace );
`;
const SUN = 'getDirectionalLightInfo( directionalLight, directLight );';

// Whether a shader is one of the lit ones this can go into
export const isSurface = shader => shader.fragmentShader.includes('#include <lights_physical_fragment>') && shader.fragmentShader.includes('#include <aomap_fragment>');
export function patchSurfaceShader(shader, chunks = THREE.ShaderChunk, material = null) {
  if (!chunks.lights_fragment_begin.includes(SUN)) throw new Error('Three directional light loop changed');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <lights_physical_fragment>', `#ifdef USE_FOG\n${albedo()}\n#endif\n#include <lights_physical_fragment>`)
    .replace('#include <lights_fragment_begin>', chunks.lights_fragment_begin.replace(SUN, `${SUN}\n#ifdef USE_FOG\n\t\tdirectLight.color *= surfaceSunShade;\n#endif`))
    .replace('#include <aomap_fragment>', `#ifdef USE_FOG\n${light()}\n#endif\n#include <aomap_fragment>`)
    .replace('#include <fog_fragment>', full || mirrors(material) ? `#ifdef USE_FOG\n${FINISH}\n#endif\n#include <fog_fragment>` : '#include <fog_fragment>');
}

// The uniforms every surface shares (each part's own objects), and those of one material
export const sunGlint = { value: 1 };
export const sharedSurfaceUniforms = { sunGlint, ...groundWeather.uniforms, ...cloudShade.uniforms, ...lightMap.uniforms, ...mirroredUniforms };
export function surfaceUniforms(material) {
  const { snow, wet, mirror, lamps, still } = { ...DEFAULTS, ...material.userData.surface };
  return { surfaceSnow: { value: new THREE.Vector4(...snow, wet) }, surfaceMirror: { value: new THREE.Vector4(...mirror, lamps, still ? 1 : 0) } };
}
