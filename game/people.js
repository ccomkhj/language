// Everybody in town. Bodies come from people/*.bin with a picture each, movements from people/?.clips.bin.
// Movements are written into a texture once, and the graphics chip bends the bodies. So fifty people cost
// a handful of draw calls and almost no work for the phone's processor.
import {
  BufferAttribute, DataTexture, DataUtils, DynamicDrawUsage, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LinearFilter, Matrix4, Mesh,
  MeshBasicMaterial, MeshDepthMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, TextureLoader, Vector3,
} from './vendor/three.js';
import { groundY } from './map.mjs';
import { glow } from './town.js';

const ROOM = 20; // How many copies of one body and level of detail can be on screen.
export const WOMEN = ['f8', 'f9', 'f10', 'f2', 'f12', 'f1'];
export const MEN = ['m7', 'm8', 'm9', 'm10', 'm11', 'm12'];

function open(buffer) {
  const length = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
  const block = (name, Type) => new Type(buffer, 4 + length + head[name][0], head[name][1]);
  return { head, block };
}

const SKIN = /* glsl */ `
  attribute vec4 skinBone, skinWeight, aPlace, aFrame, aFace;
  attribute vec2 face;
  uniform sampler2D uBones;
  uniform vec2 uBonesSize;
  vec3 pAt, pNormal;
  void bend() {
    vec3 p = position / 8192.0;
    p.y -= face.x * aFace.x * 0.016 + face.y * aFace.y * 0.0115;
    p.z -= face.x * aFace.x * 0.004;
    vec4 r0 = vec4(0.0), r1 = vec4(0.0), r2 = vec4(0.0);
    for (int i = 0; i < 4; i++) {
      float w = skinWeight[i];
      if (w < 0.01) continue;
      float x = skinBone[i] * 3.0 + 0.5;
      for (int k = 0; k < 2; k++) {
        float part = k == 0 ? 1.0 - aFrame.z : aFrame.z;
        if (part < 0.01) continue;
        float y = (aFrame[k] + 0.5) / uBonesSize.y;
        r0 += texture2D(uBones, vec2(x / uBonesSize.x, y)) * w * part;
        r1 += texture2D(uBones, vec2((x + 1.0) / uBonesSize.x, y)) * w * part;
        r2 += texture2D(uBones, vec2((x + 2.0) / uBonesSize.x, y)) * w * part;
      }
    }
    vec4 q = vec4(p, 1.0);
    vec3 s = vec3(dot(r0, q), dot(r1, q), dot(r2, q)) * aFrame.w;
    vec3 n = vec3(dot(r0.xyz, normal), dot(r1.xyz, normal), dot(r2.xyz, normal));
    float c = cos(aPlace.w), d = sin(aPlace.w);
    // Leaning into a bend, on a bike.
    float a = cos(aFace.w), b = sin(aFace.w);
    s.xy = vec2(s.x * a - s.y * b, s.x * b + s.y * a);
    pAt = vec3(s.x * c + s.z * d, s.y, s.z * c - s.x * d) + aPlace.xyz;
    pNormal = normalize(vec3(n.x * c + n.z * d, n.y, n.z * c - n.x * d));
  }
`;

// The same clothes in other colours. Skin, and what looks like it, stays as it is.
const DYE = /* glsl */ `
  if (dye > 0.5 && vTone.y < 0.5) {
    vec3 c = diffuseColor.rgb;
    float warm = smoothstep(0.0, 0.05, c.r - c.g) * smoothstep(0.3, 0.42, c.g / max(c.r, 0.001)) * smoothstep(0.0, 0.03, c.g - c.b) * smoothstep(0.06, 0.16, c.r);
    float a = dye * 0.8976;
    vec3 k = vec3(0.57735);
    vec3 turned = c * cos(a) + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - cos(a));
    float l = dot(turned, vec3(0.2126, 0.7152, 0.0722));
    diffuseColor.rgb = mix(max(mix(vec3(l), turned, 0.8), 0.0), c, warm);
  }
`;
// In a conversation: a soft light from the camera's side, and a bright edge from behind.
const STUDIO = /* glsl */ `
  if (uTalk > 0.0) {
    vec3 eye = normalize(vViewPosition);
    float key = pow(max(dot(normal, normalize(vec3(-0.55, 0.5, 0.67))), 0.0), 1.4);
    float edge = pow(1.0 - max(dot(normal, eye), 0.0), 3.5) * smoothstep(-0.2, 0.6, normal.y + abs(normal.x));
    reflectedLight.directDiffuse += uTalk * (diffuseColor.rgb * vec3(1.0, 0.9, 0.78) * key * 0.42 + mix(diffuseColor.rgb, vec3(0.5), 0.3) * vec3(0.75, 0.88, 1.0) * edge * 0.5);
    if (vTone.y > 0.5) reflectedLight.directSpecular += uTalk * vec3(1.0, 0.95, 0.88) * pow(max(dot(normal, normalize(eye + normalize(vec3(-0.55, 0.6, 0.6)))), 0.0), 38.0) * 0.06 * skin;
  }
`;

export class Library {
  constructor(base, look) {
    this.base = new URL('people/', base);
    this.look = look;
    this.bodies = new Map();
    this.waiting = new Map();
    this.clips = {};
    this.pictures = new TextureLoader();
  }
  async start() {
    const read = async (sex) => {
      const { head, block } = open(await this.get(`${sex}.clips.bin`));
      this.clips[sex] = { ...head, turns: block('turns', Int16Array), hips: block('hips', Float32Array) };
    };
    await Promise.all([read('f'), read('m')]);
  }
  async get(file) {
    const answer = await fetch(new URL(file, this.base));
    if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
    return answer.arrayBuffer();
  }
  load(id) {
    if (!this.waiting.has(id)) {
      this.waiting.set(id, Promise.all([this.get(`${id}.bin`), this.pictures.loadAsync(new URL(`${id}.webp`, this.base).href), this.plain ? null : this.pictures.loadAsync(new URL(`${id}-folds.webp`, this.base).href).catch(() => null)]).then(([buffer, map, folds]) => this.bodies.set(id, this.make(open(buffer), map, folds))));
      this.waiting.get(id).catch(() => this.waiting.delete(id));
    }
    return this.waiting.get(id);
  }
  // Bends this body's own skeleton into every frame of every movement.
  bones({ head }) {
    const set = this.clips[head.sex];
    const count = set.bones.length;
    const names = Object.keys(set.clips);
    const height = set.frames + names.length;
    const data = new Uint16Array(count * 3 * 4 * height);
    const rest = head.rest.map(([x, y, z, a, b, c, d]) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion(a, b, c, d), new Vector3(1, 1, 1)));
    const back = rest.map((m) => m.clone().invert());
    const offset = set.parents.map((p, i) => (p < 0 ? null : new Vector3().setFromMatrixPosition(new Matrix4().multiplyMatrices(back[p], rest[i]))));
    const tall = head.rest[0][1] / set.hip;
    const world = rest.map(() => new Matrix4());
    const [local, out, turn, at, one] = [new Matrix4(), new Matrix4(), new Quaternion(), new Vector3(), new Vector3(1, 1, 1)];
    const clips = {};
    const half = DataUtils.toHalfFloat;
    // The recorded glances go far over the shoulder. Held back towards the quiet pose they look natural,
    // and two movements never turn the head in opposite directions while one runs into the other.
    const calm = { look: 0.45, stand: 0.4 };
    const upper = set.bones.map((name) => /spine|neck|head/i.test(name));
    const quiet = set.bones.map((_, b) => {
      const k = (set.clips.idle.start * count + b) * 4;
      return new Quaternion(set.turns[k], set.turns[k + 1], set.turns[k + 2], set.turns[k + 3]).normalize();
    });
    const arms = set.bones.map((name, b) => (/upperarm/i.test(name) ? -Math.sign(head.rest[b][0]) : 0));
    const hanging = new Set(['idle', 'stand', 'walk', 'look']);
    let row = 0;
    for (const name of names) {
      const clip = set.clips[name];
      clips[name] = { ...clip, row, metres: clip.metres * tall };
      for (let f = 0; f <= clip.count; f++, row++) {
        const from = clip.start + (f % clip.count);
        for (let b = 0; b < count; b++) {
          const k = (from * count + b) * 4;
          turn.set(set.turns[k], set.turns[k + 1], set.turns[k + 2], set.turns[k + 3]).normalize();
          if (calm[name] && upper[b]) turn.slerp(quiet[b], calm[name]);
          const p = set.parents[b];
          if (p < 0) {
            // On a bike the saddle decides the height, not the legs.
            at.set(set.hips[from * 3], set.hips[from * 3 + 1] * (name === 'bike' ? 1 : tall), set.hips[from * 3 + 2]);
            world[b].compose(at, turn, one);
          } else world[b].multiplyMatrices(world[p], local.compose(offset[b], turn, one));
          // The recorded arms hang a little too far out, as if everybody wore a thick coat.
          if (arms[b] && hanging.has(name)) {
            const e = world[b].elements;
            const keep = [e[12], e[13], e[14]];
            world[b].premultiply(local.makeRotationZ(arms[b] * 0.085)).setPosition(...keep);
          }
          const e = out.multiplyMatrices(world[b], back[b]).elements;
          const t = (row * count + b) * 12;
          for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) data[t + r * 4 + c] = half(e[c * 4 + r]);
        }
      }
    }
    const texture = new DataTexture(data, count * 3, height, undefined, HalfFloatType);
    Object.assign(texture, { magFilter: LinearFilter, minFilter: LinearFilter, needsUpdate: true });
    return { texture, clips, size: { x: count * 3, y: height } };
  }
  make(file, map, folds) {
    const { head, block } = file;
    const { texture, clips, size } = this.bones(file);
    Object.assign(map, { flipY: false, colorSpace: 'srgb', anisotropy: 4, needsUpdate: true });
    if (folds) Object.assign(folds, { flipY: false, anisotropy: 4, needsUpdate: true });
    const uniforms = { uBones: { value: texture }, uBonesSize: { value: size }, uFolds: { value: folds } };
    const material = this.look.dress(new MeshStandardMaterial({ map, alphaTest: 0.3, alphaToCoverage: this.look.smooth }), {
      name: folds ? 'people' : 'people-plain',
      uniforms,
      vertexPars: `${SKIN}\nvarying vec3 vTone;`,
      start: 'bend();',
      turn: 'objectNormal = pNormal;',
      vertex: 'transformed = pAt;\nvTone = vec3(aFace.z, uv);',
      fragmentPars: 'varying vec3 vTone;\nuniform float uTalk;\nuniform sampler2D uFolds;\nfloat sunk = 0.0;',
      // Nobody covers the whole picture: whoever is right at the camera dissolves.
      colour: 'if (smoothstep(1.0, 0.45, vViewPosition.z) > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 0.98 + 0.01) discard;\n\nfloat dye = floor(vTone.x / 10.0);\ndiffuseColor.rgb *= vTone.x - dye * 10.0;' + DYE,
      // Head: skin is brighter than hair, and hair shines far less.
      rough: 'float skin = vTone.y > 0.5 ? smoothstep(0.1, 0.3, diffuseColor.r) : 0.0;\nroughnessFactor = mix(0.84, 0.56, skin);',
      // Folds, seams and hair come from a picture of slopes that belongs to the character.
      normal: folds ? `{
        vec2 lean = (texture2D(uFolds, vMapUv).rg * 255.0 - 128.0) / 127.0 * (vTone.y > 0.5 ? 0.9 : 1.45) * smoothstep(40.0, 18.0, vViewPosition.z);
        vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
        vec2 s0 = dFdx(vMapUv), s1 = dFdy(vMapUv);
        vec3 r1 = cross(q1, normal), r0 = cross(normal, q0);
        vec3 T = r1 * s0.x + r0 * s1.x, B = r1 * s0.y + r0 * s1.y;
        // Deep folds get less light from all around.
        sunk = smoothstep(0.12, 0.85, length(lean)) * (vTone.y > 0.5 ? 0.15 : 0.42);
        float most = max(dot(T, T), dot(B, B));
        if (most > 0.0) normal = normalize((T * lean.x + B * lean.y) * inversesqrt(most) + normal * sqrt(max(0.05, 1.0 - dot(lean, lean))));
      }` : '',
      // Nobody stands in complete shade, or faces could not be read. Skin lets a little light through.
      light: 'reflectedLight.indirectDiffuse *= 1.3 * (1.0 - sunk);\nreflectedLight.directDiffuse *= 1.0 - sunk * 0.5;\nif (vTone.y > 0.5 && vTone.z < 0.75) reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.16, 0.05, 0.03) * (1.0 - uDark);' + STUDIO,
    });
    const depth = new MeshDepthMaterial();
    depth.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${SKIN}`).replace('#include <begin_vertex>', 'bend();\nvec3 transformed = pAt;');
    };
    depth.customProgramCacheKey = () => 'people-depth';
    const levels = head.levels.map((_, n) => {
      const geometry = new InstancedBufferGeometry();
      const put = (name, source, Type, size4, normalised) => geometry.setAttribute(name, new BufferAttribute(block(source + n, Type), size4, normalised));
      put('position', 'pos', Int16Array, 3, false);
      put('normal', 'nor', Int8Array, 4, true);
      put('uv', 'uv', Uint16Array, 2, true);
      put('skinBone', 'bone', Uint8Array, 4, false);
      put('skinWeight', 'weight', Uint8Array, 4, true);
      put('face', 'face', Uint8Array, 4, true);
      geometry.setIndex(new BufferAttribute(block(`index${n}`, Uint16Array), 1));
      const own = ['aPlace', 'aFrame', 'aFace'].map((name) => {
        const attribute = new InstancedBufferAttribute(new Float32Array(ROOM * 4), 4);
        attribute.setUsage(DynamicDrawUsage);
        geometry.setAttribute(name, attribute);
        return attribute;
      });
      geometry.instanceCount = 0;
      const mesh = new Mesh(geometry, material);
      mesh.customDepthMaterial = depth;
      mesh.frustumCulled = false;
      mesh.castShadow = n < 2;
      mesh.receiveShadow = true;
      mesh.visible = false;
      return { mesh, geometry, own, count: 0 };
    });
    return { levels, clips, texture };
  }
}

const TALKS = ['talk', 'talk2', 'talk3'];

export class Crowd {
  constructor(scene, library, camera, tier) {
    Object.assign(this, { scene, library, camera, tier, placed: new Set() });
    this.shade = new InstancedMesh(new PlaneGeometry(1.2, 1.2).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#0c0f12', transparent: true, opacity: 0.85, depthWrite: false, map: glow() }), 90);
    this.shade.frustumCulled = false;
    this.shade.renderOrder = 2;
    scene.add(this.shade);
    this.out = new Matrix4();
    this.view = new Vector3();
  }
  begin() {
    this.shade.count = 0;
    for (const body of this.library.bodies.values()) {
      for (const level of body.levels) {
        level.count = 0;
        if (!level.mesh.parent) this.scene.add(level.mesh);
      }
    }
    this.camera.getWorldDirection(this.view);
  }
  // p: { x, y, z, yaw, phase, pose, look: { avatar }, size }
  add(p, time) {
    const body = this.library.bodies.get(p.look.avatar);
    if (!body) return;
    const s = (p.motion ??= { x: p.x, z: p.z, time, clip: 'idle', t: Math.random() * 9, cycle: Math.random(), row: 0, old: 0, fade: 0, speed: 0, ground: groundY(p.x, p.z), talk: TALKS[Math.floor(Math.random() * 3)], wink: Math.random() * 4, mouth: 0, rest: p.look.avatar === 'm1' || Math.random() < 0.6 ? 'stand' : 'idle' });
    const dt = Math.max(0, Math.min(0.1, time - s.time));
    const moved = Math.hypot(p.x - s.x, p.z - s.z);
    Object.assign(s, { x: p.x, z: p.z, time });
    if (dt > 0) s.speed += ((moved < 2 ? moved / dt : 0) - s.speed) * Math.min(1, dt * 10);
    s.ground += (groundY(p.x, p.z) - s.ground) * Math.min(1, dt * 14);
    s.t += dt;

    const size = p.size ?? 1;
    let wish = p.pose === 'talk' ? s.talk : p.pose;
    if (!wish || wish === 'walk' || wish === 'idle') {
      wish = s.speed > 3.1 ? 'run' : s.speed > 0.25 ? 'walk' : p.pose === 'idle' && p.heard ? 'listen' : s.rest;
      // Now and then a glance around, from its beginning to its end.
      s.calm = wish === s.rest ? (s.calm ?? s.wink * 4) + dt : 0;
      const glance = body.clips.look.count / body.clips.look.fps - 0.3;
      if (s.calm > 14 + s.wink) wish = 'look';
      if (s.calm > 14 + s.wink + glance) [s.calm, wish] = [0, s.rest];
    } else s.calm = 0;
    if (wish !== s.clip) Object.assign(s, { clip: wish, old: s.row, fade: 1, t: wish === 'look' ? 0 : s.t });
    s.fade = Math.max(0, s.fade - dt / 0.24);
    const clip = body.clips[s.clip] ?? body.clips.idle;
    if (s.clip === 'walk' || s.clip === 'run') s.cycle = (s.cycle + (moved < 2 ? moved : 0) / (clip.metres * size)) % 1;
    const at = s.clip === 'walk' || s.clip === 'run' ? s.cycle * clip.count : s.clip === 'bike' ? ((((p.phase ?? 0) / (2 * Math.PI)) % 1) + 1) % 1 * clip.count : (s.t * clip.fps) % clip.count;
    s.row = clip.row + at;

    const [dx, dz] = [p.x - this.camera.position.x, p.z - this.camera.position.z];
    const far = Math.hypot(dx, dz);
    if (dx * this.view.x + dz * this.view.z < -4) return;
    const level = body.levels[far < this.tier.near ? 0 : far < 22 ? 1 : 2];
    if (level.count >= ROOM) return;
    const speaking = p.pose === 'talk';
    const wanted = speaking ? Math.max(0, Math.sin(time * 11.3 + s.wink) * 0.2 + Math.sin(time * 17.9) * 0.15 + 0.08) : 0;
    s.mouth += (wanted - s.mouth) * Math.min(1, dt * 22);
    const lid = (time + s.wink) % 4.1;
    const fade = s.fade * s.fade * (3 - 2 * s.fade);
    const i = level.count++;
    const y = s.ground + (p.y ?? 0);
    level.own[0].setXYZW(i, p.x, y, p.z, p.yaw);
    level.own[1].setXYZW(i, s.row, s.old, fade, size);
    level.own[2].setXYZW(i, s.mouth, lid < 0.16 ? Math.sin((lid / 0.16) * Math.PI) : 0, (p.look.tone ?? 1) + (p.look.dye ?? 0) * 10, -(p.lean ?? 0));
    if (far < 45 && this.shade.count < 90) this.shade.setMatrixAt(this.shade.count++, this.out.makeTranslation(p.x, s.ground + 0.02, p.z));
  }
  end() {
    for (const body of this.library.bodies.values()) {
      for (const level of body.levels) {
        level.mesh.visible = level.count > 0;
        level.geometry.instanceCount = level.count;
        if (!level.count) continue;
        for (const attribute of level.own) {
          attribute.clearUpdateRanges();
          attribute.addUpdateRange(0, level.count * 4);
          attribute.needsUpdate = true;
        }
      }
    }
    this.shade.instanceMatrix.needsUpdate = true;
  }
}

// Whoever was just dealt out does not come again at once, so no twins walk side by side.
const recent = { true: [], false: [] };
export function randomLook(random = Math.random) {
  const female = random() < 0.5;
  const list = (female ? WOMEN : MEN).filter((id) => !recent[female].includes(id));
  const avatar = list[Math.floor(random() * list.length)];
  recent[female].push(avatar);
  if (recent[female].length > (female ? WOMEN : MEN).length * 0.7) recent[female].shift();
  return { female, avatar, tone: 0.86 + random() * 0.24, dye: Math.floor(random() * 7) };
}
