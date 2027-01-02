// How the town looks: sky, sun, haze, reflections, surfaces and the last pass over the picture.
import {
  ACESFilmicToneMapping, BackSide, Color, DataArrayTexture, DataTexture, DirectionalLight, HalfFloatType, HemisphereLight, IcosahedronGeometry, LinearFilter, LinearMipmapLinearFilter,
  LinearSRGBColorSpace, Mesh, MeshStandardMaterial, NoColorSpace, NoToneMapping, OrthographicCamera, PCFShadowMap, PlaneGeometry, PMREMGenerator, RepeatWrapping, RGBAFormat,
  Scene, ShaderMaterial, SRGBColorSpace, Vector2, Vector3, WebGLRenderTarget, DepthTexture, UnsignedIntType,
} from './vendor/three.js';
import { ink } from './mesher.js';

// The layers of assets/surface.webp, with the metres one repeat covers.
export const LAYER = { asphalt: 0, cobble: 1, pavers: 2, sett: 3, plaster: 4, stucco: 5, brick: 6, granite: 7, tiles: 8, slate: 9, grass: 10, planks: 11, bark: 12, concrete: 13, gravel: 14, stone: 15, plain: 16 };
const METRES = [5, 2.2, 2.6, 3, 2.6, 4, 1.3, 2, 2.2, 2, 3.4, 1.5, 1.2, 4, 2, 3.4, 1];
const GAIN = [1.1, 1.3, 1.3, 1.35, 1.45, 1.5, 1.35, 1.7, 1.6, 1.5, 1.25, 2, 1.3, 1.75, 1.25, 1.5, 1]; // So that a white tint gives the brightness of the real thing.
const SIZE = 512;
const EXPOSURE = 1.18;

// Hour, zenith, horizon, sun, sun strength, light from the sky, its strength, glow around the sun, clouds.
const DAY = [
  [0, '#0a1630', '#22335a', '#a9bdf0', 0.34, '#5b6ea3', 2.35, '#2b3a63', '#28334e'],
  [5, '#0d1a36', '#303c60', '#a9bdf0', 0.34, '#5f6f9d', 1.9, '#414f7c', '#303a56'],
  [6.3, '#35588a', '#d6a78c', '#ffa668', 2, '#9a9fbd', 1, '#ffbd8c', '#e2b09a'],
  [8, '#2f6cae', '#b4cbda', '#ffdcae', 3.5, '#b4cadd', 1, '#ffe3b8', '#f6efe6'],
  [12, '#2361a8', '#a3c4dc', '#fff1dc', 4.2, '#bcd4e6', 1.05, '#fff3da', '#ffffff'],
  [16, '#2765ab', '#adc8d8', '#ffe4bd', 3.8, '#b8cfe0', 1, '#ffe9c4', '#fff8ee'],
  [18.6, '#35639c', '#dcb795', '#ffb678', 3, '#b4b2ba', 0.95, '#ffc78a', '#f6cfae'],
  [20, '#274672', '#c08f6f', '#ff9a5c', 1.3, '#8690a8', 1.1, '#f5a567', '#a08a88'],
  [21.3, '#101c3c', '#36406a', '#a9bdf0', 0.34, '#6270a6', 2.3, '#4d5684', '#353f60'],
  [24, '#0a1630', '#22335a', '#a9bdf0', 0.34, '#5b6ea3', 2.35, '#2b3a63', '#28334e'],
];
export const darknessAt = (hour) => (hour < 5.3 || hour > 21 ? 1 : hour < 7 ? 1 - (hour - 5.3) / 1.7 : hour > 19.2 ? (hour - 19.2) / 1.8 : 0);

const NOISE = /* glsl */ `
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise2(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1; a *= 0.5; } return v; }
`;

// What paint and glass mirror: sky, clouds, a row of houses, the street. Sharper than the blurred light around.
const MIRROR = /* glsl */ `
  vec3 mirrored(vec3 normal, vec3 towardsEye) {
    vec3 way = inverseTransformDirection(reflect(-towardsEye, normal), viewMatrix);
    float high = max(way.y, 0.0);
    vec3 c = mix(uLow, uTop, 1.0 - exp(-high * 3.6));
    vec2 at = way.xz / (high + 0.14) * 1.6;
    c = mix(c, uCloud * 1.15, smoothstep(0.46, 0.68, noise2(at) * 0.62 + noise2(at * 2.7 + 3.0) * 0.38) * smoothstep(0.02, 0.2, high) * 0.85);
    float turn = atan(way.z, way.x) * 5.0;
    float h1 = hash21(vec2(floor(turn), 1.0));
    float line = 0.1 + 0.2 * h1 - 0.1 * abs(fract(turn) - 0.5) * step(0.5, h1);
    vec3 house = uLow * mix(vec3(0.3, 0.24, 0.19), vec3(0.5, 0.45, 0.38), h1);
    house *= 1.0 - 0.45 * step(0.45, fract(turn * 5.0)) * step(0.5, fract(way.y * 22.0));
    // After dark their windows and the lamps are what shines in paint and glass.
    float lit = step(0.45, fract(turn * 5.0)) * step(0.5, fract(way.y * 22.0)) * step(0.55, hash21(floor(vec2(turn * 5.0, way.y * 22.0))));
    lit = mix(0.15, lit, smoothstep(0.6, 0.15, fwidth(way.y) * 22.0) * smoothstep(0.6, 0.15, fwidth(turn) * 5.0));
    house += vec3(1.0, 0.62, 0.3) * uDark * (lit * 0.4 + 0.05);
    float soft = 0.006 + fwidth(way.y);
    c = mix(house, c, smoothstep(line - soft, line + soft, way.y));
    return mix(c, uLow * vec3(0.2, 0.19, 0.18), smoothstep(0.015 + soft, -0.02 - soft, way.y));
  }
`;

export async function loadSurfaces(base) {
  const read = async (file) => {
    const image = await createImageBitmap(await (await fetch(new URL(file, base))).blob(), { colorSpaceConversion: 'none' });
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = image.height;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(image, 0, 0);
    const data = new Uint8Array(g.getImageData(0, 0, SIZE, image.height).data.buffer);
    const texture = new DataArrayTexture(data, SIZE, SIZE, image.height / SIZE);
    Object.assign(texture, { format: RGBAFormat, wrapS: RepeatWrapping, wrapT: RepeatWrapping, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true });
    return texture;
  };
  const [colour, relief] = await Promise.all([read('surface.webp'), read('relief.webp')]);
  colour.colorSpace = SRGBColorSpace;
  relief.colorSpace = NoColorSpace;
  colour.needsUpdate = relief.needsUpdate = true;
  return { colour, relief };
}

export function createLook(renderer, scene, camera, surfaces, tier) {
  for (const map of Object.values(surfaces)) map.anisotropy = Math.min(tier.sharp, renderer.capabilities.getMaxAnisotropy());
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = EXPOSURE;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const nothing = new DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
  nothing.needsUpdate = true;
  const shared = {
    uTime: { value: 0 }, uFree: { value: 0 }, // How far from the camera the player stands: leaves in between dissolve.
    uView: { value: new Vector2(1, 1) },
    uDark: { value: 0 },
    uWet: { value: 0 },
    uSunView: { value: new Vector3() },
    uSunWay: { value: new Vector3(0, 1, 0) },
    uTop: { value: new Color() },
    uTalk: { value: 0 },
    uMiddle: { value: new Vector2() }, // Around here grass stands.
    uLow: { value: new Color() },
    uGlow: { value: new Color() },
    uCloud: { value: new Color() },
    uGround: { value: nothing }, // Seen from above: shade next to walls, lamplight, where puddles lie.
    uGroundSize: { value: new Vector2(1, 1) },
    uColour: { value: surfaces.colour },
    uRelief: { value: surfaces.relief },
    uMetres: { value: METRES },
    uGain: { value: GAIN },
    uHour: { value: 9 },
  };

  /* ---------- Parts every material shares ---------- */

  const FRAGMENT_PARS = /* glsl */ `
    varying vec3 vWorld;
    uniform sampler2D uGround;
    uniform vec2 uGroundSize;
    uniform vec3 uSunView, uLow, uGlow, uTop, uCloud;
    uniform float uDark, uWet, uTime;
  `;
  // Lamplight and the shade in corners come from one picture of the town seen from above.
  const LIGHT = /* glsl */ `
    #include <lights_fragment_end>
    {
      vec4 below = texture2D(uGround, vWorld.xz / uGroundSize);
      float low = 1.0 - smoothstep(0.0, 4.5, vWorld.y);
      float corner = mix(1.0, below.r, low);
      reflectedLight.indirectDiffuse *= corner;
      {
        // Shade is not one grey: cool where the open sky reaches it, warm where sunlit paving throws light back,
        // brighter on the side of the sun, and dimmer at the bottom of a street.
        vec3 way = inverseTransformDirection(normal, viewMatrix);
        float sky = clamp(way.y * 0.5 + 0.5 + vWorld.y * 0.022, 0.0, 1.0);
        vec3 tint = mix(vec3(1.17, 1.0, 0.8), vec3(0.93, 0.99, 1.1), sky);
        float side = 0.9 + 0.26 * dot(normal, uSunView);
        float street = mix(mix(0.74, 1.06, smoothstep(0.0, 9.0, vWorld.y)), 1.0, smoothstep(0.5, 0.9, abs(way.y)));
        reflectedLight.indirectDiffuse *= mix(vec3(1.0), tint * side * street, 1.0 - 0.75 * uDark);
      }
      reflectedLight.indirectSpecular *= mix(1.0, corner, 0.8);
      reflectedLight.directDiffuse *= mix(1.0, corner, 0.25);
      vec3 up = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
      float lamp = below.g * uDark * (1.0 - smoothstep(2.6, 6.5, vWorld.y)) * (0.62 + 0.38 * abs(dot(normal, up)));
      reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.0, 0.63, 0.29) * lamp * 4.0;
    }
  `;
  // Air between the eye and the thing, brighter towards the sun. Before tone mapping, like real light.
  const HAZE = /* glsl */ `
    {
      float away = length(vViewPosition);
      vec3 towards = -vViewPosition / max(away, 0.001);
      float sunny = pow(max(dot(towards, uSunView), 0.0), 6.0);
      float thick = 1.0 - exp(-pow(away * 0.0029, 1.7));
      outgoingLight = mix(outgoingLight, mix(mix(uLow, vec3(dot(uLow, vec3(0.33))) * vec3(1.03, 1.0, 0.95), 0.35), uGlow, sunny * 0.55), min(thick, 0.74));
    }
    #include <opaque_fragment>
  `;
  function dress(material, { vertexPars = '', vertex = '', world = '', fragmentPars = '', colour = '', normal = '', rough = '', metal = '', light = '', emit = '', start = '', turn = '', uniforms = {}, name = '' } = {}) {
    material.fog = false;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, shared, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vWorld;\nuniform float uTime;\n${vertexPars}`)
        .replace('#include <beginnormal_vertex>', `${start}\n#include <beginnormal_vertex>\n${turn}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertex}`)
        .replace('#include <project_vertex>', `
          #include <project_vertex>
          { vec4 at = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              at = instanceMatrix * at;
            #endif
            vWorld = (modelMatrix * at).xyz; }
          ${world}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}\n${NOISE}\n${MIRROR}\n${fragmentPars}`)
        .replace('#include <color_fragment>', `#include <color_fragment>\n${colour}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${metal}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${emit}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${normal}`)
        .replace('#include <lights_fragment_end>', `${LIGHT}\n${light}`)
        .replace('#include <opaque_fragment>', HAZE);
    };
    material.customProgramCacheKey = () => name || [start, vertex, colour, normal, rough, light, emit].join('|');
    return material;
  }

  /* ---------- The one material of houses and ground ---------- */

  // Position and normal alone decide how a scan lies on a face, so no texture coordinates are stored.
  const surface = dress(new MeshStandardMaterial({ vertexColors: true }), {
    name: 'surface',
    vertexPars: 'attribute vec4 surf;\nvarying vec2 vFlat;\nvarying vec3 vAlong, vUpwards, vFace;\nflat varying float vLayer;\nvarying vec3 vGloss;\nuniform float uMetres[17];',
    world: /* glsl */ `
      vFace = normal;
      #ifdef USE_INSTANCING
        vFace = normalize(mat3(instanceMatrix) * normal);
      #endif
      vAlong = abs(normal.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), normal));
      vUpwards = cross(normal, vAlong);
      vec2 flatAt = vec2(dot(position, vAlong), dot(position, vUpwards));
      #ifdef USE_INSTANCING
        vAlong = normalize(mat3(instanceMatrix) * vAlong);
        vUpwards = normalize(mat3(instanceMatrix) * vUpwards);
      #endif
      vLayer = mod(floor(surf.x + 0.5), 32.0);
      // Round things say which facet this is, so that the picture runs around them.
      flatAt.x += floor((surf.x + 0.5) / 32.0) * 0.17;
      vFlat = flatAt / uMetres[int(vLayer)];
      vGloss = surf.yzw / 255.0;
    `,
    fragmentPars: /* glsl */ `
      precision mediump sampler2DArray;
      uniform sampler2DArray uColour, uRelief;
      varying vec2 vFlat;
      varying vec3 vAlong, vUpwards, vFace, vGloss;
      flat varying float vLayer;
      vec3 relief;
      float puddle;
      uniform float uGain[17];
    `,
    colour: /* glsl */ `
      diffuseColor.rgb = pow(vColor.rgb, vec3(2.2));
      relief = vec3(0.5, 0.5, 0.5);
      puddle = 0.0;
      bool flatUp = vFace.y > 0.95;
      if (vLayer < 15.5) {
        vec3 at = vec3(vFlat, vLayer);
        diffuseColor.rgb *= texture(uColour, at).rgb * uGain[int(vLayer)];
        relief = texture(uRelief, at).rgb;
        // Rubble: fewer extremes between stone and joint.
        if (vLayer > 14.5) diffuseColor.rgb = mix(textureLod(uColour, at, 8.0).rgb * uGain[15] * pow(vColor.rgb, vec3(2.2)), diffuseColor.rgb, 0.55);
        // Large, slow differences hide that the scan repeats.
        float broad = texture(uColour, vec3(vFlat * 0.13 + 0.37, 5.0)).g;
        diffuseColor.rgb *= mix(flatUp ? 0.78 : 0.88, flatUp ? 1.16 : 1.08, smoothstep(0.35, 0.75, broad));
        if (flatUp && abs(vLayer - 10.0) < 0.5) {
          // A lawn is never one green: dry patches, clover, worn places.
          float patch1 = fbm(vWorld.xz * 0.16), patch2 = noise2(vWorld.xz * 0.9 + 4.0), fine = noise2(vWorld.xz * 7.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.35, 1.12, 0.8), smoothstep(0.45, 0.72, patch1) * 0.8);
          diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))) * vec3(0.96, 1.0, 0.72), diffuseColor.rgb, 0.78);
          diffuseColor.rgb *= mix(0.66, 1.1, smoothstep(0.2, 0.8, patch2)) * mix(0.78, 1.1, fine);
          float earth = smoothstep(0.6, 0.72, fbm(vWorld.xz * 0.31 + 11.0) * 0.8 + patch2 * 0.2 + fine * 0.08);
          float pale = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
          diffuseColor.rgb = mix(diffuseColor.rgb, pale * vec3(1.45, 1.05, 0.68), earth * 0.7);
          diffuseColor.rgb = mix(vec3(pale) * vec3(1.02, 1.0, 0.6), diffuseColor.rgb, 0.72) * vec3(0.86, 0.9, 0.84);
        }
        // Woods on the hills.
        if (vLayer == 10.0 && vWorld.y > 1.0) {
          float crowns = noise2(vWorld.xz * 0.16) * 0.6 + noise2(vWorld.xz * 0.41) * 0.4;
          float wood = smoothstep(0.38, 0.52, fbm(vWorld.xz * 0.011 + 3.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.06, 0.022) * (0.5 + 1.3 * crowns), wood * 0.88);
        }
        if (flatUp && vLayer < 3.5) {
          // What lies about in a street: dry leaves, trodden gum, dark stains.
          float near = smoothstep(26.0, 12.0, length(vViewPosition));
          vec2 at2 = vWorld.xz * 5.0;
          vec2 cell = floor(at2), inside = fract(at2) - 0.5;
          float h = hash21(cell), a2 = h * 400.0;
          inside = mat2(cos(a2), sin(a2), -sin(a2), cos(a2)) * (inside - (vec2(hash21(cell + 1.7), hash21(cell + 5.1)) - 0.5) * 0.4);
          float many = smoothstep(0.5, 0.75, noise2(vWorld.xz * 0.11 + 9.0));
          float leaf = step(0.9 - many * 0.12 + 0.07, h) * smoothstep(0.02, 0.0, abs(inside.y) - 0.13 * (1.0 - pow(min(abs(inside.x) / 0.27, 1.0), 2.0)));
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.3, 0.15, 0.035), vec3(0.16, 0.13, 0.03), hash21(cell + 8.0)) * (0.7 + 0.6 * hash21(cell + 2.0)), leaf * near);
          float stain = smoothstep(0.62, 0.74, noise2(vWorld.xz * 0.55 + 2.0)) * smoothstep(0.4, 0.65, noise2(vWorld.xz * 2.3));
          diffuseColor.rgb *= 1.0 - 0.28 * stain;
        }
        if (flatUp && vLayer > 1.5 && vLayer < 3.5) {
          // Paving settles and is relaid: whole fields differ, and the middle is trodden smooth and grey.
          float field = noise2(vWorld.xz * 0.07 + 5.0), worn = fbm(vWorld.xz * 0.23 + 2.0);
          float pale = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
          diffuseColor.rgb = mix(diffuseColor.rgb, pale * vec3(1.02, 1.0, 0.97), smoothstep(0.3, 0.7, field) * 0.55);
          diffuseColor.rgb *= mix(0.74, 1.08, smoothstep(0.3, 0.62, worn));
          float moss = smoothstep(0.6, 0.74, fbm(vWorld.xz * 0.5 + 21.0)) * (1.0 - relief.b) * 1.6;
          diffuseColor.rgb = mix(diffuseColor.rgb, pale * vec3(0.66, 0.78, 0.38), clamp(moss, 0.0, 0.5));
        }
        if (!flatUp && (vLayer < 6.5 || abs(vLayer - 13.0) < 0.5)) {
          // Rain has run down the walls, and dirt splashes up from the street.
          float streak = texture(uColour, vec3(vFlat.x * 0.9, vFlat.y * 0.06, 4.0)).g;
          float run = noise2(vec2(dot(vWorld.xz, vAlong.xz) * 2.6, vWorld.y * 0.13)) * 0.65 + noise2(vec2(dot(vWorld.xz, vAlong.xz) * 9.0, vWorld.y * 0.35)) * 0.35;
          diffuseColor.rgb *= mix(1.0, smoothstep(0.1, 0.75, streak), 0.22);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.66, 0.63, 0.57), smoothstep(0.5, 0.78, run) * 0.6);
          diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.0, 1.1, vWorld.y + streak * 0.5));
        }
      }
      diffuseColor.rgb *= vGloss.z;
      if (flatUp && uWet > 0.0) {
        float hollow = texture2D(uGround, vWorld.xz / uGroundSize).b + (relief.g - 0.5) * 0.25;
        puddle = vLayer < 3.5 ? smoothstep(0.62, 0.72, hollow) * uWet : 0.0;
        diffuseColor.rgb *= mix(1.0, 0.62, uWet * (vLayer < 9.5 ? 1.0 : 0.3));
      }
    `,
    rough: /* glsl */ `
      roughnessFactor = vLayer < 15.5 ? clamp(mix(relief.b, 1.0, 0.25) * vGloss.x * 2.0, 0.08, 1.0) : max(vGloss.x, 0.05);
      roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.55, flatUpWet());
      roughnessFactor = mix(roughnessFactor, 0.04, puddle);
    `.replaceAll('flatUpWet()', '(vFace.y > 0.95 ? uWet : 0.0)'),
    metal: 'metalnessFactor = vGloss.y;',
    normal: /* glsl */ `
      {
        vec2 bump = (relief.rg * 2.0 - 1.0) * (1.0 - puddle) * 1.15;
        vec3 w = normalize(vFace + (normalize(vAlong) * bump.x + normalize(vUpwards) * bump.y) * (vLayer < 15.5 ? 1.0 : 0.0));
        normal = normalize((viewMatrix * vec4(w, 0.0)).xyz);
      }
    `,
  });

  /* ---------- Sky ---------- */

  const skyMaterial = (simple) =>
    new ShaderMaterial({
      uniforms: shared,
      side: BackSide,
      depthWrite: false,
      toneMapped: !simple,
      vertexShader: 'varying vec3 vWay; void main() { vWay = position; gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }',
      fragmentShader: /* glsl */ `
        varying vec3 vWay;
        uniform vec3 uTop, uLow, uGlow, uCloud, uSunWay;
        uniform float uTime, uDark;
        ${NOISE}
        void main() {
          vec3 way = normalize(vWay);
          float height = max(way.y, 0.0);
          vec3 colour = mix(uLow, uTop, 1.0 - exp(-height * 3.6));
          float sun = max(dot(way, uSunWay), 0.0);
          colour = mix(colour, uGlow, pow(sun, 7.0) * 0.5 * (1.0 - height * 0.5));
          ${simple ? '' : 'float seen = 0.0;'}
          if (way.y > 0.015) {
            vec2 at = way.xz / (way.y + 0.12) * 1.15 + uTime * vec2(0.0035, 0.0012);
            float body = fbm(at);
            float thick = smoothstep(0.5, 0.82, body);
            float lit = clamp(0.62 + (body - fbm(at + uSunWay.xz * 0.16)) * 3.2, 0.25, 1.25);
            float edge = smoothstep(0.015, 0.16, way.y);
            vec3 cloud = mix(uCloud * 0.62, uCloud * 1.25, lit) + uGlow * pow(sun, 5.0) * 0.55;
            colour = mix(colour, cloud, thick * edge * 0.88);
            ${simple ? '' : `seen = thick * edge;
            vec2 grid = way.xz / (1.0 + way.y) * 430.0;
            float star = hash21(floor(grid));
            colour += step(0.9955, star) * smoothstep(0.34, 0.05, length(fract(grid) - 0.5)) * pow(uDark, 5.0) * (1.0 - seen) * smoothstep(0.05, 0.4, way.y) * (0.15 + 1.1 * pow(fract(star * 7919.0), 3.0));`}
          }
          ${simple ? '' : `float disc = mix(0.99985, 0.99955, uDark);
          colour += mix(vec3(26.0, 21.0, 15.0), vec3(1.5, 1.6, 1.7), uDark) * smoothstep(disc, disc + 0.00012, sun) * (1.0 - seen * 0.94);`}
          ${simple ? `// Houses and street as seen in reflections.
          float line = 0.05 + 0.1 * floor(hash21(floor(vec2(atan(way.z, way.x) * 9.0, 1.0))) * 3.0) / 3.0;
          float town = smoothstep(line + 0.012, line, way.y);
          colour = mix(colour, uLow * vec3(0.42, 0.37, 0.34), town * 0.85);
          colour = mix(colour, uLow * vec3(0.3, 0.29, 0.28), smoothstep(0.0, -0.06, way.y));
          // Light also comes back from walls and paving, so shade is less blue than the sky.
          float plain = dot(colour, vec3(0.3, 0.6, 0.1));
          colour = mix(colour, plain * vec3(1.06, 1.0, 0.92), mix(0.32, 0.15, uDark));` : ''}
          gl_FragColor = vec4(colour, 1.0);
          ${simple ? '' : '#include <tonemapping_fragment>\n#include <colorspace_fragment>'}
        }
      `,
    });
  const sky = new Mesh(new IcosahedronGeometry(1, 3), skyMaterial(false));
  sky.frustumCulled = false;
  sky.renderOrder = 5; // After everything solid, so hidden sky costs nothing.
  scene.add(sky);
  const mirrorScene = new Scene();
  const mirrorSky = new Mesh(new IcosahedronGeometry(10, 3), skyMaterial(true));
  mirrorSky.frustumCulled = false;
  mirrorScene.add(mirrorSky);
  const pmrem = new PMREMGenerator(renderer);
  let mirror = null;

  const sun = new DirectionalLight('#ffffff', 3);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { near: 5, far: 260 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.045;
  const fill = new HemisphereLight('#ffffff', '#6b6253', 0.3);
  scene.add(sun, sun.target, fill);

  const row = (hour) => {
    let i = DAY.findIndex((entry) => entry[0] > hour) - 1;
    if (i < 0) i = DAY.length - 2;
    const [a, b] = [DAY[i], DAY[i + 1]];
    return [a, b, (hour - a[0]) / (b[0] - a[0])];
  };
  const between = (target, [a, b, f], n) => target.copy(ink(a[n])).lerp(ink(b[n]), f);

  /* ---------- Last pass: glow, film curve, colour ---------- */

  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (uniforms, fragmentShader) => {
    const mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ uniforms, toneMapped: false, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader }));
    mesh.frustumCulled = false;
    const only = new Scene();
    only.add(mesh);
    return { scene: only, uniforms: mesh.material.uniforms, material: mesh.material };
  };
  const shrink = pass({ tIn: { value: null }, uStep: { value: new Vector2() }, uFirst: { value: 1 } }, /* glsl */ `
    varying vec2 vUv; uniform sampler2D tIn; uniform vec2 uStep; uniform float uFirst;
    void main() {
      vec3 c = vec3(0.0);
      for (int i = 0; i < 4; i++) { vec2 o = vec2(i < 2 ? -1.0 : 1.0, i == 0 || i == 2 ? -1.0 : 1.0); c += min(texture2D(tIn, vUv + o * uStep).rgb, vec3(12.0)); }
      c *= 0.25;
      if (uFirst > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.95, 2.2, l); }
      gl_FragColor = vec4(c, 1.0);
    }`);
  const grow = pass({ tIn: { value: null }, tAdd: { value: null }, uStep: { value: new Vector2() } }, /* glsl */ `
    varying vec2 vUv; uniform sampler2D tIn, tAdd; uniform vec2 uStep;
    void main() {
      vec3 c = texture2D(tIn, vUv).rgb * 4.0;
      for (int i = 0; i < 4; i++) { vec2 o = vec2(i < 2 ? -1.0 : 1.0, i == 0 || i == 2 ? -1.0 : 1.0); c += texture2D(tIn, vUv + o * uStep).rgb * 2.0; }
      gl_FragColor = vec4(c / 12.0 + texture2D(tAdd, vUv).rgb, 1.0);
    }`);
  const last = pass({ tNook: { value: null }, uDeep: { value: 0 }, tIn: { value: null }, tGlow: { value: null }, uDark: shared.uDark, uRatio: { value: 1 }, toneMappingExposure: { value: EXPOSURE } }, /* glsl */ `
    varying vec2 vUv; uniform sampler2D tIn, tGlow, tNook; uniform float uDark, uRatio, uDeep;
    #define saturate(a) clamp(a, 0.0, 1.0)
    uniform float toneMappingExposure;
    vec3 fit(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
    vec3 film(vec3 c) {
      const mat3 i = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 o = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      return saturate(o * fit(i * (c * toneMappingExposure / 0.6)));
    }
    void main() {
      vec3 c = texture2D(tIn, vUv).rgb;
      if (uDeep > 0.0) {
        float shade = texture2D(tNook, vUv).r;
        // Sunlight comes from one side only and is hardly weakened.
        float sunny = smoothstep(0.25, 1.1, dot(c, vec3(0.2126, 0.7152, 0.0722)));
        shade = mix(shade, 1.0, sunny * 0.55);
        c *= mix(vec3(1.0), vec3(shade, pow(shade, 1.04), pow(shade, 1.1)), uDeep);
      }
      c += texture2D(tGlow, vUv).rgb * mix(0.16, 0.34, uDark);
      c = film(c);
      // A little warmth in the light, a little blue in the shade.
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 1.1);
      c *= mix(vec3(0.975, 0.99, 1.025), vec3(1.035, 1.005, 0.95), smoothstep(0.05, 0.7, l));
      c = pow(c, vec3(1.0 / 2.2));
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
      vec2 d = (vUv - 0.5) * vec2(min(uRatio, 1.3), 1.0);
      c *= 1.0 - dot(d, d) * 0.42;
      c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 170.0;
      gl_FragColor = vec4(c, 1.0);
    }`);
  // Where things meet, less light arrives: under cars, in corners, below sills. Worked out from the distances alone.
  const nook = pass({ tDeep: { value: null }, uBack: { value: camera.projectionMatrixInverse }, uSize: { value: new Vector2() }, uScale: { value: 1 } }, /* glsl */ `
    varying vec2 vUv; uniform highp sampler2D tDeep; uniform mat4 uBack; uniform vec2 uSize; uniform float uScale;
    vec3 place(vec2 uv) { uv = (floor(uv * uSize * 2.0) + 0.5) / (uSize * 2.0); vec4 v = uBack * vec4(vec3(uv, texture2D(tDeep, uv).r) * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
    void main() {
      vec3 p = place(vUv + 0.25 / uSize);
      if (p.z < -75.0) { gl_FragColor = vec4(1.0); return; }
      vec2 e = 1.0 / uSize;
      vec2 m = vUv + 0.25 * e;
      vec3 r = place(m + vec2(e.x, 0.0)) - p, l = p - place(m - vec2(e.x, 0.0));
      vec3 u = place(m + vec2(0.0, e.y)) - p, d = p - place(m - vec2(0.0, e.y));
      vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
      float turn = 6.2832 * fract(52.9829189 * fract(dot(mod(floor(gl_FragCoord.xy), 4.0), vec2(0.06711056, 0.00583715)) * 17.0));
      float sum = 0.0;
      const float R = 0.85;
      float wide = clamp(R * uScale / -p.z, 0.006, 0.16);
      for (int i = 0; i < 9; i++) {
        float k = (float(i) + 0.5) / 9.0;
        float a = turn + float(i) * 2.39996;
        vec3 v = place(vUv + vec2(cos(a), sin(a)) * k * wide * vec2(uSize.y / uSize.x, 1.0)) - p;
        float vv = dot(v, v);
        sum += max(dot(v, n) - 0.012 + p.z * 0.0012, 0.0) / (vv + 0.02) * smoothstep(R * R, R * R * 0.25, vv);
      }
      float shade = clamp(1.0 - sum * 0.155, 0.0, 1.0);
      gl_FragColor = vec4(vec3(mix(shade, 1.0, smoothstep(40.0, 75.0, -p.z))), 1.0);
    }`);
  // Smooths the grain: exactly one tile of four by four, but not across edges.
  const calm = pass({ tIn: { value: null }, tDeep: { value: null }, uSize: { value: new Vector2() }, uNear: { value: new Vector2(camera.near, camera.far) } }, /* glsl */ `
    varying vec2 vUv; uniform sampler2D tIn; uniform highp sampler2D tDeep; uniform vec2 uSize, uNear;
    float away(vec2 uv) { float d = texture2D(tDeep, uv + 0.25 / uSize).r; return uNear.x * uNear.y / (uNear.y - d * (uNear.y - uNear.x)); }
    void main() {
      float here = away(vUv), sum = 0.0, all = 0.0001;
      for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
        vec2 q = vUv + (vec2(float(x), float(y)) + 0.0) / uSize;
        float w = 0.02 + step(abs(away(q) - here), 0.06 + here * 0.03);
        sum += texture2D(tIn, q).r * w; all += w;
      }
      gl_FragColor = vec4(vec3(sum / all), 1.0);
    }`);
  let [nooks, nooks2] = [null, null];
  let full = null;
  let glows = [];
  const target = (w, h, samples = 0) => new WebGLRenderTarget(w, h, { type: HalfFloatType, samples, depthBuffer: samples >= 0, colorSpace: LinearSRGBColorSpace });
  function resize(w, h) {
    shared.uView.value.set(w, h);
    full?.dispose();
    glows.forEach((t) => t.dispose());
    nooks?.dispose();
    nooks2?.dispose();
    nooks = nooks2 = null;
    full = null;
    glows = [];
    if (!tier.film) return;
    full = target(w, h, tier.samples);
    if (tier.nooks) {
      full.depthTexture = new DepthTexture(w, h, UnsignedIntType);
      nooks = new WebGLRenderTarget(w >> 1, h >> 1, { depthBuffer: false });
      nooks2 = nooks.clone();
      calm.uniforms.uSize.value.set(w >> 1, h >> 1);
      nook.uniforms.uSize.value.set(w >> 1, h >> 1);
    }
    for (let i = 1, [a, b] = [w >> 2, h >> 2]; i <= 4 && Math.min(a, b) > 8; i++, a >>= 1, b >>= 1) {
      const t = new WebGLRenderTarget(a, b, { type: HalfFloatType, depthBuffer: false });
      const u = new WebGLRenderTarget(a, b, { type: HalfFloatType, depthBuffer: false });
      glows.push(t, u);
    }
    last.uniforms.uRatio.value = w / h;
  }
  const draw = (p, to) => {
    renderer.setRenderTarget(to);
    renderer.render(p.scene, flat);
  };
  function render() {
    if (!tier.film || !full) return renderer.render(scene, camera);
    renderer.setRenderTarget(full);
    renderer.render(scene, camera);
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    let from = full;
    for (let i = 0; i < glows.length; i += 2) {
      shrink.uniforms.tIn.value = from.texture;
      shrink.uniforms.uStep.value.set(0.5 / from.width, 0.5 / from.height).multiplyScalar(i ? 1 : 2);
      shrink.uniforms.uFirst.value = i ? 0 : 1;
      draw(shrink, glows[i]);
      from = glows[i];
    }
    for (let i = glows.length - 4; i >= 0; i -= 2) {
      grow.uniforms.tIn.value = from.texture;
      grow.uniforms.tAdd.value = glows[i].texture;
      grow.uniforms.uStep.value.set(1 / from.width, 1 / from.height);
      draw(grow, glows[i + 1]);
      from = glows[i + 1];
    }
    last.uniforms.uDeep.value = nooks ? 1 : 0;
    if (nooks) {
      nook.uniforms.tDeep.value = full.depthTexture;
      nook.uniforms.uScale.value = camera.projectionMatrix.elements[5] * 0.5;
      draw(nook, nooks);
      calm.uniforms.tIn.value = nooks.texture;
      calm.uniforms.tDeep.value = full.depthTexture;
      draw(calm, nooks2);
      last.uniforms.tNook.value = nooks2.texture;
    }
    last.uniforms.tIn.value = full.texture;
    last.uniforms.tGlow.value = from.texture;
    draw(last, null);
    renderer.shadowMap.autoUpdate = shadows;
    return undefined;
  }

  /* ---------- Time passes ---------- */

  let age = 99;
  const way = new Vector3();
  function light(hour) {
    const now = row(hour);
    between(shared.uTop.value, now, 1);
    between(shared.uLow.value, now, 2);
    between(sun.color, now, 3);
    sun.intensity = (now[0][4] + (now[1][4] - now[0][4]) * now[2]) * 1.08;
    between(fill.color, now, 5);
    fill.intensity = (now[0][6] + (now[1][6] - now[0][6]) * now[2]) * 0.42;
    between(shared.uGlow.value, now, 7);
    between(shared.uCloud.value, now, 8);
    shared.uDark.value = darknessAt(hour);
    // The streets are wet early in the morning and again in the evening.
    shared.uWet.value = Math.max(0, Math.min(1, hour < 12 ? (8.4 - hour) / 1.2 : (hour - 19.4) / 0.8));
    const a = hour > 5.6 && hour < 20.6 ? ((hour - 5.6) / 15) * Math.PI : (((hour + 24 - 20.6) % 24) / 9) * Math.PI;
    way.set(Math.cos(a) * 0.95, 0.12 + Math.sin(a) * 0.86, 0.52).normalize();
    shared.uSunWay.value.copy(way);
    const before = mirror;
    const tone = renderer.toneMapping;
    renderer.toneMapping = NoToneMapping;
    mirror = pmrem.fromScene(mirrorScene, 0.02, 0.1, 50);
    renderer.toneMapping = tone;
    scene.environment = mirror.texture;
    scene.environmentIntensity = 0.88 + shared.uDark.value * 0.75; // Eyes get used to the dark.
    before?.dispose();
  }

  const axis = [new Vector3(), new Vector3()];
  return {
    shared, surface, dress, smooth: tier.film && tier.samples > 0, resize, render, sun, sky,
    refresh() {
      age = 99;
    },
    setTier(next) {
      Object.assign(tier, next);
    },
    update(dt, hour, focus) {
      shared.uTime.value += dt;
      shared.uHour.value = hour;
      age += dt;
      if (age > 12) {
        light(hour);
        age = 0;
      }
      const reach = tier.shadowReach;
      const map = tier.shadowSize;
      if (sun.shadow.mapSize.x !== map) {
        sun.shadow.mapSize.set(map, map);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
      const view = sun.shadow.camera;
      if (view.right !== reach) {
        Object.assign(view, { left: -reach, right: reach, top: reach, bottom: -reach });
        view.updateProjectionMatrix();
      }
      sun.castShadow = tier.shadows;
      // Moves in whole shadow pixels, otherwise the edges crawl.
      const step = (reach * 2) / map;
      axis[0].set(0, 1, 0).cross(way).normalize();
      axis[1].copy(way).cross(axis[0]);
      const [u, v, w] = [Math.round(focus.dot(axis[0]) / step) * step, Math.round(focus.dot(axis[1]) / step) * step, focus.dot(way)];
      sun.target.position.copy(axis[0]).multiplyScalar(u).addScaledVector(axis[1], v).addScaledVector(way, w);
      sun.position.copy(sun.target.position).addScaledVector(way, 130);
      shared.uSunView.value.copy(way).transformDirection(camera.matrixWorldInverse);
    },
  };
}
