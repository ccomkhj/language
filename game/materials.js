// Glass, water, leaves and printed paper. Each is a standard material with its own few lines of shader.
import { BufferGeometry, DoubleSide, Float32BufferAttribute, MeshDepthMaterial, MeshStandardMaterial } from './vendor/three.js';

// Windows: a painted frame, a pane that mirrors the sky, and behind it a room that is only calculated.
export const glass = (look) =>
  look.dress(new MeshStandardMaterial({ vertexColors: true }), {
    name: 'glass',
    vertexPars: 'attribute vec4 win;\nvarying vec2 vPane;\nflat varying vec4 vWin;\nvarying vec3 vOut;',
    world: 'vPane = uv; vWin = win; vOut = normal;',
    fragmentPars: /* glsl */ `
      varying vec2 vPane;
      flat varying vec4 vWin;
      varying vec3 vOut;
      uniform float uHour;
      float frame;
      vec3 room;
      float shine;
      float band(float d, float w) { float a = max(fwidth(d), 0.0005); return 1.0 - smoothstep(w - a, w + a, d); }
      float stroke(vec2 p, float angle, float from, float to, float w) {
        vec2 d = vec2(sin(angle), cos(angle));
        float along = dot(p, d);
        return band(abs(p.x * d.y - p.y * d.x), w) * step(from, along) * step(along, to);
      }
    `,
    colour: /* glsl */ `
      vec2 size = vWin.xy;
      vec2 p = vPane * size;
      float seed = vWin.z;
      float kind = floor(vWin.w + 0.5);
      vec3 paint = pow(vColor.rgb, vec3(2.2));
      vec3 out3 = normalize(vOut);
      vec3 along3 = normalize(cross(vec3(0.0, 1.0, 0.0), out3));
      float edge = min(min(p.x, size.x - p.x), min(p.y, size.y - p.y));
      room = vec3(0.0);
      shine = 1.0;
      if (kind > 4.5) {
        // A clock that shows the time in town.
        vec2 c = (vPane - 0.5) * 2.0;
        float r = length(c);
        float a = atan(c.x, c.y);
        float mark = band(abs(r - 0.8), 0.09) * band(abs(sin(a * 6.0)) * r * 0.166, 0.022);
        float hands = max(stroke(c, uHour * 0.5235988, -0.12, 0.52, 0.055), stroke(c, uHour * 6.2831853, -0.16, 0.78, 0.035));
        float face = band(r, 0.94);
        frame = 1.0;
        shine = 0.0;
        diffuseColor.rgb = mix(paint * 0.5, vec3(0.78, 0.74, 0.65), face);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.015), max(mark, hands) * face);
        room = vec3(1.0, 0.8, 0.5) * face * (1.0 - max(mark, hands)) * uDark * 1.1;
      } else {
        float w = kind == 1.0 || kind == 2.0 ? 0.05 : 0.065;
        frame = band(edge, w);
        if (kind == 0.0) {
          frame = max(frame, band(abs(p.x - size.x * 0.5), 0.045));
          frame = max(frame, band(abs(p.y - size.y * 0.7), 0.035));
          if (seed < 0.5) frame = max(frame, band(abs(p.y - size.y * 0.35), 0.014));
        } else if (kind == 1.0) {
          float n = max(1.0, floor(size.x / 1.5 + 0.5));
          float cell = size.x / n;
          frame = max(frame, band(abs(mod(p.x + cell * 0.5, cell) - cell * 0.5), 0.025));
          frame = max(frame, band(abs(p.y - size.y + 0.5), 0.02));
        } else if (kind == 2.0) {
          frame = max(frame, band(abs(p.x - size.x * (seed < 0.5 ? 0.33 : 0.67)), 0.035));
        } else if (kind == 3.0) {
          // Round arch: what lies outside belongs to the wall.
          float r = size.x * 0.5;
          float over = length(vec2(p.x - r, max(p.y - (size.y - r), 0.0)));
          frame = max(band(edge, 0.05), 1.0 - band(over, r - 0.07));
          float n = max(2.0, floor(size.x / 0.55 + 0.5));
          float cell = size.x / n;
          frame = max(frame, band(abs(mod(p.x + cell * 0.5, cell) - cell * 0.5), 0.028));
          frame = max(frame, band(abs(mod(p.y + 0.3, 0.6) - 0.3), 0.016));
        }
        // The room: where does the line of sight meet its walls?
        vec3 view = normalize(vWorld - cameraPosition);
        vec3 d = vec3(dot(view, along3), view.y, -dot(view, out3));
        d.z = max(d.z, 0.02);
        d.xy += step(abs(d.xy), vec2(0.0001)) * 0.0002;
        bool shop = kind == 1.0;
        float deep = shop ? 4.6 : 3.4;
        vec3 lo = vec3(-0.8, shop ? -0.35 : -0.85, 0.0);
        vec3 hi = vec3(size.x + 0.8, size.y + (shop ? 0.25 : 0.55), deep);
        vec3 from = vec3(p, 0.0);
        vec3 t3 = (mix(lo, hi, step(0.0, d)) - from) / d;
        float t = min(t3.x, min(t3.y, t3.z));
        vec3 hit = from + d * t;
        float pick = fract(seed * 17.0);
        vec3 wallpaper = pick < 0.3 ? vec3(0.62, 0.55, 0.42) : pick < 0.55 ? vec3(0.35, 0.43, 0.4) : pick < 0.8 ? vec3(0.66, 0.64, 0.58) : vec3(0.5, 0.3, 0.24);
        vec3 c = wallpaper;
        if (t == t3.y) c = d.y < 0.0 ? vec3(0.3, 0.19, 0.11) * (0.8 + 0.2 * step(0.5, fract(hit.x * 4.0))) : vec3(0.75);
        else {
          vec2 q = t == t3.z ? hit.xy : hit.zy;
          vec2 g = vec2(fract(q.x * 0.62 + seed), (q.y - lo.y) / (hi.y - lo.y));
          if (shop) {
            // Shelves: boards, and on each of them goods of every size.
            float board = g.y * 5.0;
            float row = floor(board);
            float pace = 5.0 + 6.0 * hash21(vec2(row, seed));
            vec2 cell = vec2(floor(q.x * pace), row);
            float h = hash21(cell + seed * 31.0);
            float tall = 0.35 + h * 0.5;
            vec3 tone = 0.5 + 0.5 * cos(6.283 * (hash21(cell.yx + 3.0) * 0.55 + seed + vec3(0.0, 0.16, 0.38)));
            tone = mix(vec3(dot(tone, vec3(0.33))), tone, 0.55) * (0.35 + 0.5 * h);
            float gx = fract(q.x * pace), gy = fract(board);
            // Books and boxes, or bottles and jars with a neck. Each with a label and a rounded look.
            bool jars = hash21(vec2(row, seed * 9.0)) < 0.45;
            float wide = jars ? (gy > tall * 0.68 ? 0.16 : 0.34) : 0.44;
            tone *= 1.15 - pow(abs(gx - 0.5) * 2.0, 2.0) * (jars ? 0.75 : 0.25);
            float label = step(abs(gx - 0.5), wide * 0.8) * step(tall * 0.24, gy) * step(gy, tall * 0.55) * step(0.35, hash21(cell + 5.0));
            tone = mix(tone, vec3(0.78, 0.74, 0.64) * (0.6 + 0.4 * step(0.3, fract(gy * 23.0))), label * 0.75);
            float there = step(0.07, gy) * step(abs(gx - 0.5), wide) * step(gy, tall) * step(0.08, h);
            c = mix(vec3(0.2, 0.14, 0.09) * (0.45 + 0.55 * step(fract(board), 0.07)), tone, there);
          } else {
            if (g.x > 0.3 && g.x < 0.62 && g.y > 0.5 && g.y < 0.74) c = mix(vec3(0.16, 0.1, 0.06), vec3(hash21(vec2(seed, 1.0)), 0.3, hash21(vec2(seed, 2.0))) * 0.6, step(0.34, g.x) * step(g.x, 0.58) * step(0.53, g.y) * step(g.y, 0.71));
            if (g.x > 0.68 && g.y < 0.62) c = vec3(0.2, 0.12, 0.07) * (0.7 + 0.5 * step(0.5, fract(g.y * 9.0)));
          }
        }
        bool lamp = fract(seed * 7.3) < (shop ? 0.92 : kind == 2.0 ? 0.42 : kind == 3.0 ? 0.8 : 0.5);
        vec3 bulb = vec3(size.x * 0.5, hi.y - 0.5, deep * 0.5) - hit;
        float warm = (lamp ? 1.0 : 0.02) / (0.5 + dot(bulb, bulb) * 0.32);
        vec3 glowing = mix(vec3(1.0, 0.64, 0.3), vec3(0.95, 0.86, 0.72), kind == 2.0 || fract(seed * 3.7) < 0.2 ? 1.0 : 0.0);
        vec3 day = mix(uLow, vec3(1.0), 0.3) * 0.34 * exp(-hit.z * 0.55) * (1.0 - uDark * 0.97);
        room = c * (day + glowing * warm * (shop ? mix(0.55, 2.3, uDark) : uDark * 1.9));
        // Curtains or a blind, close behind the glass.
        if (kind == 0.0 || kind == 2.0) {
          vec2 q = (from + d * (0.1 / d.z)).xy;
          float wide = fract(seed * 5.1) * 0.34 * size.x;
          float side = min(q.x, size.x - q.x);
          float cloth = seed < 0.75 ? 1.0 - smoothstep(wide - 0.02, wide + 0.02, side + sin(q.y * 2.0) * 0.02) : step(size.y * (0.35 + fract(seed * 9.0) * 0.6), q.y);
          float fold = seed < 0.75 ? 0.75 + 0.25 * sin(q.x * 60.0) : 0.75 + 0.25 * step(0.25, fract(q.y * 16.0));
          vec3 textile = mix(vec3(0.72, 0.68, 0.6), wallpaper, 0.25) * fold;
          room = mix(room, textile * (day / exp(-hit.z * 0.55) * 1.1 + glowing * (lamp ? 0.55 : 0.0) * uDark), cloth * 0.92);
        }
        if (kind == 3.0) {
          float h = hash21(floor(p * vec2(4.0, 3.0)) + seed);
          room = mix(room, (0.4 + 0.4 * cos(6.283 * (h + vec3(0.0, 0.33, 0.66)))) * glowing * uDark * 1.1, size.y > 4.5 ? 0.7 : 0.0);
        }
        diffuseColor.rgb = mix(vec3(0.17, 0.19, 0.2), paint, frame);
        shine = 1.0 - frame;
        float facing = clamp(dot(-view, out3), 0.0, 1.0);
        room *= (1.0 - frame) * (1.0 - 0.75 * pow(1.0 - facing, 3.0)) * 0.9;
      }
    `,
    rough: 'roughnessFactor = mix(0.55, 0.035, shine);',
    metal: 'metalnessFactor = shine;',
    emit: 'totalEmissiveRadiance += room;',
    light: 'if (shine > 0.0) reflectedLight.indirectSpecular += (mirrored(normal, normalize(vViewPosition)) - radiance) * shine * (0.17 + 0.6 * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0));',
    normal: /* glsl */ `
      if (shine > 0.0) {
        // Old panes never hang quite straight, so each one mirrors something else.
        vec2 cell = floor(vPane * vec2(2.0, 1.4));
        vec2 tilt = (vec2(hash21(cell + seed * 9.0), hash21(cell + seed * 5.0 + 3.0)) - 0.5) * 0.045;
        vec3 w = normalize(out3 + along3 * tilt.x + vec3(0.0, tilt.y, 0.0));
        normal = normalize((viewMatrix * vec4(w, 0.0)).xyz);
      }
    `,
  });

// The river. Waves are only in the light, the surface itself stays flat.
export const water = (look) =>
  look.dress(new MeshStandardMaterial({ color: '#ffffff', roughness: 0.06, metalness: 0 }), {
    name: 'water',
    fragmentPars: /* glsl */ `
      // The channel is straight, so a ray can simply be followed to its walls and bridges.
      // The last number says how much of it is wall: waves blur the edge towards the sky.
      vec4 channel(vec3 p, vec3 way) {
        vec3 stone = (uLow * 0.34 + vec3(0.03)) * vec3(0.78, 0.7, 0.58);
        float best = 1e5;
        vec3 c = stone * 0.6;
        float much = 0.0;
        float tz = ((way.z > 0.0 ? 228.0 : 192.0) - p.z) / (abs(way.z) < 0.0001 ? 0.0001 : way.z);
        float y = p.y + tz * way.y;
        if (tz > 0.0) { float blur = 0.12 + tz * 0.05; much = smoothstep(0.15 + blur, 0.15 - blur, y); if (much > 0.0) best = tz; c = stone * 0.62 * (0.75 + 0.35 * noise2(vec2(p.x + tz * way.x, y * 3.0) * 1.6)); }
        for (int i = 0; i < 3; i++) {
          float x = 114.0 + float(i) * 96.0;
          float side = way.x > 0.0 ? x - 6.0 : x + 6.0;
          float t = (side - p.x) / (abs(way.x) < 0.0001 ? 0.0001 : way.x);
          bool below = abs(p.x - x) < 6.0;
          if (below) { if (way.y > 0.02) { float up = (1.2 / way.y); if (up < best && abs(p.x + up * way.x - x) < 6.0) { best = up; much = 1.0; c = stone * 0.1; } } continue; }
          if (t <= 0.0 || t >= best) continue;
          vec3 hit = p + way * t;
          float blur = 0.12 + t * 0.05, wall = smoothstep(1.1 + blur, 1.1 - blur, hit.y);
          if (wall <= 0.0) continue;
          float v = mod(hit.z, 12.0) - 6.0;
          float arch = -2.2 + 1.55 * sqrt(max(0.0, 1.0 - v * v / 29.16));
          best = t;
          c = mix(mix(c, stone, 1.0 - much), stone * mix(0.8 + 0.4 * noise2(hit.zy * vec2(1.2, 2.4)), 0.12, smoothstep(arch + blur, arch - blur, hit.y)), wall);
          much = max(much, wall);
        }
        return vec4(c, much);
      }
    `,
    colour: /* glsl */ `
      float bank = texture2D(uGround, vWorld.xz / uGroundSize).a;
      diffuseColor.rgb = mix(vec3(0.016, 0.05, 0.048), vec3(0.05, 0.085, 0.06), 1.0 - bank);
    `,
    normal: /* glsl */ `
      {
        float away = length(vViewPosition);
        vec2 q = vWorld.xz;
        float e = 0.08 + away * 0.004; // Far waves are averaged, or they would flicker.
        vec2 f1 = vec2(uTime * 0.55, uTime * 0.12), f2 = vec2(uTime * 0.2, -uTime * 0.35);
        float fine = smoothstep(26.0, 9.0, away);
        #define WAVE(o) (noise2((q + o) * 0.9 + f1) * 0.6 + noise2((q + o) * vec2(2.3, 2.9) + f2 * 2.0) * 0.3 + noise2((q + o) * 6.1 - f1 * 3.0) * 0.1 * fine)
        float h = WAVE(vec2(0.0));
        vec2 slope = vec2(WAVE(vec2(e, 0.0)) - h, WAVE(vec2(0.0, e)) - h) / e;
        slope *= 0.15 / (1.0 + away * 0.05);
        normal = normalize((viewMatrix * vec4(normalize(vec3(-slope.x, 1.0, -slope.y)), 0.0)).xyz);
      }
    `,
    light: /* glsl */ `
      {
        // Flat angles mirror, steep ones let you look in.
        float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        float much = 0.03 + 0.62 * pow(1.0 - facing, 3.6);
        vec3 eye = normalize(vViewPosition);
        vec3 seen = mirrored(normal, eye);
        if (vWorld.z > 190.0 && vWorld.z < 230.0) {
          vec4 wall = channel(vWorld, inverseTransformDirection(reflect(-eye, normal), viewMatrix));
          seen = mix(seen, wall.rgb, wall.a);
          // Hardly any light gets below a bridge.
          float over = abs(mod(vWorld.x - 114.0 + 48.0, 96.0) - 48.0);
          float deep = smoothstep(7.5, 4.5, over) * 0.85;
          reflectedLight.directDiffuse *= 1.0 - deep; reflectedLight.indirectDiffuse *= 1.0 - deep; reflectedLight.directSpecular *= 1.0 - deep;
          seen *= 1.0 - deep * 0.8;
        }
        reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular * 0.3, seen * 0.86, much);
      }
    `,
  });

// Leaves, grass and flowers from one picture with holes. They move in the wind.
// With "reach" it is a lawn: short at that distance from the player, so nobody sees where it ends.
export function foliage(look, map, reach = 0) {
  const material = look.dress(new MeshStandardMaterial({ map, alphaTest: 0.4, alphaToCoverage: look.smooth, side: DoubleSide, roughness: 0.75 }), {
    name: reach ? 'lawn' : 'foliage',
    uniforms: { uReach: { value: reach } },
    vertexPars: 'attribute float sway, lit;\nvarying float vLit;\nuniform float uReach;\nuniform vec2 uMiddle;',
    vertex: /* glsl */ `
      {
        vLit = lit;
        vec3 root = vec3(0.0);
        #ifdef USE_INSTANCING
          root = instanceMatrix[3].xyz;
          if (uReach > 0.0) transformed *= smoothstep(uReach, uReach * 0.55, distance(root.xz, uMiddle));
        #endif
        float gust = sin(uTime * 1.3 + root.x * 0.3 + root.z * 0.2 + position.x) + 0.5 * sin(uTime * 2.9 + position.y * 2.0 + root.z);
        transformed.x += gust * 0.045 * sway;
        transformed.z += gust * 0.03 * sway;
      }
    `,
    normal: '#ifdef DOUBLE_SIDED\n normal *= faceDirection;\n#endif',
    colour: /* glsl */ `
      // Small pictures of leaves lose their cover, so far trees would grow bald.
      if (vLit < 0.995) { diffuseColor = texture2D(map, vMapUv, -0.9) * vec4(diffuseColor.rgb / max(texture2D(map, vMapUv).rgb, vec3(0.002)), 1.0); vec2 px = fwidth(vMapUv) * vec2(1024.0); diffuseColor.a *= 1.0 + 0.27 * max(0.0, log2(max(px.x, px.y))); }
      // Cards of a crown that are seen from the side would look like stripes.
      if (vLit < 0.995) {
        float turned = abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition)));
        diffuseColor.a *= smoothstep(0.1, 0.42, turned);
      }
      diffuseColor.rgb *= vLit;
      // Leaves between the camera and the player dissolve.
      {
        float near = smoothstep(uFree * 0.9 + 1.0, uFree * 0.9 - 1.0, vViewPosition.z);
        vec2 off = gl_FragCoord.xy / uView - 0.5;
        near *= smoothstep(0.62, 0.3, length(off * vec2(1.0, 0.8)));
        near = max(near, smoothstep(4.6, 3.2, vViewPosition.z)) * smoothstep(0.9, 1.6, vWorld.y);
        // Leaf by leaf, not in a pattern of dots.
        if (near > (noise2(vMapUv * vec2(64.0) + vWorld.y * 0.01) * 0.7 + 0.15)) discard;
      }
    `,
    fragmentPars: 'varying float vLit;\nuniform float uFree; uniform vec2 uView;',
    light: /* glsl */ `
      // Sunlight shining through.
      reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.9, 1.0, 0.35) * pow(max(dot(-normalize(vViewPosition), uSunView), 0.0), 3.0) * (1.0 - uDark) * 0.26 * vLit * vLit;
      reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.5, 0.62, 0.2) * max(dot(-normal, uSunView), 0.0) * (1.0 - uDark) * 0.5 * vLit;
    `,
  });
  return material;
}
export const foliageShadow = (map) => new MeshDepthMaterial({ map, alphaTest: 0.42, side: DoubleSide });

// Posters and signs.
export const paper = (look, map, glow = 0) =>
  look.dress(new MeshStandardMaterial({ map, roughness: 0.55 }), { name: `paper${glow}`, emit: `totalEmissiveRadiance += diffuseColor.rgb * ${glow.toFixed(2)} * uDark;` });

// Many cards of leaves as one geometry. Each: middle, size, cell of the picture, normal.
export class Cards {
  constructor() {
    Object.assign(this, { pos: [], nor: [], uv: [], sway: [], lit: [] });
  }
  add(a, b, c, d, [u0, v0, u1, v1], normal, sway = [1, 1, 1, 1], lit = () => 1) {
    for (const p of [a, b, c, d]) {
      this.pos.push(...p);
      this.lit.push(lit(p));
      this.nor.push(...(typeof normal === 'function' ? normal(p) : normal));
    }
    this.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    this.sway.push(...sway);
  }
  geometry() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(this.nor, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute('lit', new Float32BufferAttribute(this.lit, 1));
    geometry.setAttribute('sway', new Float32BufferAttribute(this.sway, 1));
    const index = [];
    for (let i = 0; i < this.pos.length / 3; i += 4) index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    geometry.setIndex(index);
    return geometry;
  }
}

