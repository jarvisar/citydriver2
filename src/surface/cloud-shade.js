import * as THREE from 'three';

// The shade of the cumulus drifting over the city, on the sun's light alone.
// The clouds' plan is baked once into a small map that wraps as their patch of
// sky does (see SkyClouds): how thick the cloud is over each place, and the
// cover its cloud comes out at. A fragment looks up the sun's light to the
// clouds' height, so the shade on a street is the cloud's overhead.
// One fetch, and none while `amount.y` (the strength) is 0.
export const CLOUD_SPAN = 12000, CLOUD_BASE = 780;
const SIZE = 256;
const map = { value: null }, place = { value: new THREE.Vector4() }, amount = { value: new THREE.Vector2() };
const wrap = value => value - Math.floor(value);

// `lobes`: { u, s, along, across, cos, sin, threshold }: the middle of each in
// the patch (m), its two radii, the way it is turned, and the cover it is out from
export function bakeCloudShade(lobes) {
  const data = new Uint8Array(SIZE * SIZE * 2), best = new Float32Array(SIZE * SIZE).fill(-9), step = CLOUD_SPAN / SIZE;
  for (const { u, s, along, across, cos, sin, threshold } of lobes) {
    // (no edge sharper than a texel or two can hold)
    const a = along + 25, b = across + 25, reach = Math.ceil(Math.max(a, b) * 1.3 / step), i0 = Math.round(u / step), j0 = Math.round(s / step);
    for (let j = j0 - reach; j <= j0 + reach; j++) for (let i = i0 - reach; i <= i0 + reach; i++) {
      const du = (i + .5) * step - u, ds = (j + .5) * step - s, r = Math.hypot((cos * du - sin * ds) / a, (sin * du + cos * ds) / b);
      const thick = 1 - THREE.MathUtils.smoothstep(r, .76, 1.24), at = ((j % SIZE + SIZE) % SIZE) * SIZE + (i % SIZE + SIZE) % SIZE;
      // (of two clouds over one place, the thicker, or the first to come out)
      const score = thick - .3 * threshold;
      if (score <= best[at]) continue;
      best[at] = score; data[at * 2] = Math.round(threshold * 255); data[at * 2 + 1] = Math.round(thick * 255);
    }
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGFormat, THREE.UnsignedByteType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.unpackAlignment = 1; texture.needsUpdate = true;
  return texture;
}

export const cloudShade = {
  uniforms: { cloudShadeMap: map, cloudShadePlace: place, cloudShadeAmount: amount },
  // `cover` as the clouds' own shader has it, how much of the sun they take,
  // how far the wind has carried them (m along u and s), the way to the light,
  // and the map's s at the world's z of 0
  set(cover, strength, u, s, light, origin = 0) {
    amount.value.set(cover, strength);
    if (strength <= 0) return;
    const leanU = light.x / light.y, leanS = -light.z / light.y;
    place.value.set(wrap((leanU * CLOUD_BASE - u) / CLOUD_SPAN), wrap((leanS * CLOUD_BASE + origin - s) / CLOUD_SPAN), leanU, leanS);
  },
  // The share of the sun's light left at a place, as the shader has it (but
  // for the map's filtering)
  at({ x, y, z }) {
    if (amount.value.y <= 0) return 1;
    const texel = (value, turns) => Math.floor(wrap(value / CLOUD_SPAN + turns) * SIZE), { data } = map.value.image;
    const i = (texel(-z - place.value.w * y, place.value.y) * SIZE + texel(x - place.value.z * y, place.value.x)) * 2, from = data[i] / 255;
    return 1 - amount.value.y * data[i + 1] / 255 * THREE.MathUtils.smoothstep(amount.value.x, from, from + .1);
  },
};
export const CLOUD_SHADE = /* glsl */`
uniform sampler2D cloudShadeMap;
uniform vec4 cloudShadePlace;  // where in the map (turns of it), and the light's lean (m a meter up)
uniform vec2 cloudShadeAmount; // the clouds' cover, and the most of the sun's light they take
float cloudShade( vec3 place ) {
	if ( cloudShadeAmount.y <= 0.0 ) return 1.0;
	vec2 cloud = texture2D( cloudShadeMap, ( vec2( place.x, - place.z ) - cloudShadePlace.zw * place.y ) / ${CLOUD_SPAN.toFixed(1)} + cloudShadePlace.xy ).rg;
	return 1.0 - cloudShadeAmount.y * cloud.g * smoothstep( cloud.r, cloud.r + 0.1, cloudShadeAmount.x );
}`;
