import * as THREE from 'three';

// The sea and the river, with the current following the water's own
// direction (the surface's flowDirection). Small waves displace the surface;
// analytic normals follow them, and two drifting layers of the ground's
// pattern (see ground-pattern.js) cut them into facets, by which the sun and
// the moon glitter. The sky it mirrors is the real one, as in every wet
// surface (see sky-mirror.js). Wind roughens and darkens it and breaks white
// from the steepest facets, and rain pocks it near the player.
export function createWaterMaterial() {
  const material = new THREE.MeshStandardMaterial({ color: '#3c7075', roughness: .2, metalness: .04, flatShading: true });
  material.userData.surface = { mirror: [.03, .8] };
  const time = { value: 0 }, origin = { value: 0 };
  material.userData.time = time;
  material.userData.origin = origin;
  material.customProgramCacheKey = () => 'citydriver-water-v3';
  material.onBeforeCompile = shader => {
    shader.uniforms.riverTime = time;
    shader.uniforms.riverOrigin = origin;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `
      #include <common>
      uniform float riverTime;
      uniform float riverOrigin;
      varying vec2 vRiverPosition;
      attribute vec2 flowDirection;
      varying vec2 vFlowDirection;
    `).replace('#include <project_vertex>', `
      vec4 riverPoint = vec4(transformed, 1.0);
      vRiverPosition = (modelMatrix * riverPoint).xz - vec2(0.0, riverOrigin);
      vFlowDirection = flowDirection;
      float riverWave = 0.075 * sin(dot(vRiverPosition, vec2(0.18, 0.24)) - riverTime * 0.72)
        + 0.045 * sin(dot(vRiverPosition, vec2(-0.32, 0.16)) - riverTime * 0.53);
      transformed.y += riverWave;
      #include <project_vertex>
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      uniform float riverTime;
      varying vec2 vRiverPosition;
      varying vec2 vFlowDirection;
      float riverHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      vec2 riverCurrent(vec2 p) {
        float lane = floor(p.x / 4.0);
        float laneSeed = riverHash(vec2(lane, 37.0));
        float along = p.y - riverTime * (1.35 + laneSeed * 0.35) + laneSeed * 43.0;
        float segment = floor(along / 28.0);
        float seed = riverHash(vec2(lane, segment));
        float y = mod(along, 28.0) - 14.0;
        float halfLength = 4.5 + seed * 6.5;
        float taper = max(0.0, 1.0 - abs(y) / halfLength);
        float x = mod(p.x, 4.0) - 2.0 - (laneSeed - 0.5) * 1.4 - (seed - 0.5) * 0.5;
        x += (abs(y + halfLength * 0.25) - abs(y - halfLength * 0.4)) * (seed - 0.5) * 0.06;
        float aa = max(fwidth(x), 0.035);
        float width = (0.25 + seed * 0.4) * taper;
        float ribbon = (1.0 - smoothstep(width - aa, width + aa, abs(x))) * taper;
        float glint = (1.0 - smoothstep(0.09 - aa, 0.09 + aa, abs(x - width * 0.55))) * taper;
        float distanceFade = 1.0 - smoothstep(0.4, 1.4, length(fwidth(p)));
        return vec2(ribbon, glint) * (0.55 + seed * 0.45) * distanceFade;
      }
    `).replace('#include <color_fragment>', `
      #include <color_fragment>
      // Facets run along the flow: across the current for x, with it for y.
      vec2 flow = normalize(vFlowDirection + vec2(0.0001, 0.0));
      vec2 address = vec2(dot(vRiverPosition, vec2(flow.y, -flow.x)), dot(vRiverPosition, flow));
      vec2 current = riverCurrent(address);
      diffuseColor.rgb *= 1.0 + current.x * 0.12;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.57, 0.58), current.y * 0.12);
    `).replace('#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      // (the waves calm where a pixel takes in a good part of one: far off
      // they would shimmer in rings)
      float riverCalm = 1.0 - smoothstep(2.0, 7.0, length(fwidth(vRiverPosition)));
      vec2 slope = (vec2(0.18, 0.24) * 0.075
        * cos(dot(vRiverPosition, vec2(0.18, 0.24)) - riverTime * 0.72)
        + vec2(-0.32, 0.16) * 0.045
        * cos(dot(vRiverPosition, vec2(-0.32, 0.16)) - riverTime * 0.53)) * riverCalm;
      #ifdef USE_FOG
        // (each layer read as sharply as its middling width on screen allows)
        vec2 riverX = dFdx(vRiverPosition), riverY = dFdy(vRiverPosition);
        float riverPixel = sqrt(sqrt(max(dot(riverX, riverX) * dot(riverY, riverY), 1e-12))), riverWind = groundSky.y;
        float riverNear = 1.0 - smoothstep(0.6, 1.4, riverPixel);
        vec4 chop = vec4(0.5);
        if (riverNear > 0.0) chop = mix(chop, textureLod(groundPattern, vRiverPosition / 41.0 + riverTime * vec2(0.012, 0.017), log2(max(riverPixel * 6.24, 1.0))), riverNear);
        vec4 swell = textureLod(groundPattern, vRiverPosition.yx / 173.0 - riverTime * vec2(0.0052, 0.0031), log2(max(riverPixel * 1.48, 1.0)));
        slope += (chop.gb - 0.5) * (0.16 + 0.3 * riverWind) + (swell.gb - 0.5) * (0.1 + 0.3 * riverWind);
        // (the facets a pixel takes in together still scatter the light)
        roughnessFactor = mix(roughnessFactor, 0.34, smoothstep(0.4, 6.0, riverPixel)) + 0.1 * riverWind + 0.12 * groundAmount.z;
        // (its own color leans the way the sky overhead does: teal under a blue one, gray under a gray)
        diffuseColor.rgb *= mix(vec3(0.95, 0.85, 0.85), min(hazeZenith / max(dot(hazeZenith, vec3(0.3, 0.5, 0.2)), 0.02), 1.5), 0.7) * (1.0 - 0.3 * riverWind * riverWind);
        float riverFoam = smoothstep(0.62, 1.0, riverWind) * smoothstep(0.86, 0.9, chop.r * 0.55 + swell.r * 0.45) * (1.0 - smoothstep(0.5, 3.0, riverPixel));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.68, 0.7), riverFoam * 0.8);
      #endif
      normal = normalize(mat3(viewMatrix) * vec3(-slope.x, 1.0, -slope.y));
      nonPerturbedNormal = normal;
    `).replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      #ifdef USE_FOG
        surfaceWater = 1.0 - riverFoam;
        if (groundAmount.z > 0.0 && riverPixel < 0.12)
          surfaceRing = groundAmount.z * (1.0 - smoothstep(0.03, 0.12, riverPixel)) * dropRings(vRiverPosition * 1.3, groundSky.x * 1.3);
      #endif
    `);
  };
  return material;
}
