// Cars, vans and bicycles. Bodies come from assets/cars.bin, one draw call for each kind and one for all wheels.
import {
  BufferAttribute, BufferGeometry, DataTexture, DynamicDrawUsage, Euler, InstancedBufferAttribute, InstancedMesh, LinearFilter, Matrix4, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, TextureLoader, Vector3,
} from './vendor/three.js';
import { groundY } from './map.mjs';
import { Mesher, ink } from './mesher.js';

const MAX = 56;
const SHAPES = ['car', 'sedan', 'car', 'compact', 'estate'];
const TYRE = '#1b1c1d';

export function bike() {
  const m = new Mesher();
  const steel = () => m.use(16, 0.25, 0.85);
  const paint = () => m.use(16, 0.3, 0.25);
  for (const z of [-0.53, 0.56]) {
    m.use(16, 0.85);
    m.ring(0, 0.345, z, 0.302, 0.345, TYRE, 26, 6);
    steel();
    m.ring(0, 0.345, z, 0.288, 0.306, '#c6cacc', 26, 4);
    m.bar([-0.045, 0.345, z], [0.045, 0.345, z], 0.02, '#b9bdbf', 6);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * 2 * Math.PI;
      m.bar([i % 2 ? 0.03 : -0.03, 0.345, z], [0, 0.345 + Math.sin(a) * 0.295, z + Math.cos(a) * 0.295], 0.0022, '#d3d6d7', 3);
    }
    paint();
    for (let i = 0; i < 9; i++) {
      // Mudguards.
      const at = (k) => 0.35 + (k / 9) * 2.3 + (z > 0 ? 0.15 : 0);
      const p = (k) => [0, 0.345 + Math.sin(at(k)) * 0.375, z + Math.cos(at(k)) * 0.375];
      m.bar(p(i), p(i + 1), 0.022, '#ffffff', 5);
    }
  }
  const tube = (a, b, r = 0.017, colour = '#ffffff') => m.bar(a, b, r, colour, 8);
  paint();
  tube([0, 0.3, -0.06], [0, 0.88, -0.2]);
  tube([0, 0.76, -0.17], [0, 0.82, 0.4]);
  tube([0, 0.3, -0.06], [0, 0.72, 0.43], 0.019);
  tube([0, 0.68, 0.44], [0, 0.95, 0.36], 0.021);
  for (const x of [-0.05, 0.05]) {
    tube([x, 0.345, -0.53], [x * 0.3, 0.3, -0.06], 0.01);
    tube([x, 0.345, -0.53], [x * 0.3, 0.76, -0.17], 0.01);
    tube([x, 0.345, 0.56], [x * 0.8, 0.7, 0.435], 0.013);
  }
  steel();
  tube([0, 0.88, -0.2], [0, 0.97, -0.222], 0.013, '#c6cacc');
  tube([0, 0.95, 0.36], [0, 1.06, 0.33], 0.013, '#c6cacc');
  const handle = [[-0.29, 1.07, 0.18], [-0.24, 1.09, 0.3], [0, 1.06, 0.34], [0.24, 1.09, 0.3], [0.29, 1.07, 0.18]];
  for (let i = 0; i < 4; i++) tube(handle[i], handle[i + 1], 0.011, '#c6cacc');
  m.ring(0.03, 0.3, -0.06, 0.075, 0.095, '#a9adaf', 18, 4);
  for (const s of [1, -1]) {
    tube([s * 0.06, 0.3, -0.06], [s * 0.075, 0.3 - s * 0.16, -0.06 + s * 0.04], 0.009, '#a9adaf');
    m.use(16, 0.7);
    m.box(s * 0.12 - 0.05, 0.285 - s * 0.16, -0.1 + s * 0.04, s * 0.12 + 0.05, 0.315 - s * 0.16, -0.02 + s * 0.04, TYRE, 'NESWTB');
    steel();
  }
  m.use(16, 0.6);
  for (const s of [-1, 1]) m.bar([s * 0.29, 1.07, 0.18], [s * 0.3, 1.06, 0.07], 0.018, '#3a2a20', 7);
  m.lathe(0, -0.24, [[0.002, 0.95], [0.075, 0.965], [0.085, 0.995], [0.06, 1.025], [0.002, 1.035]], '#2d2119', 10);
  m.bar([0, 1.0, -0.2], [0, 0.995, -0.05], 0.05, '#2d2119', 7, 0.018);
  // A basket in front, a lamp below it.
  m.use(11, 0.6);
  for (let i = 0; i < 5; i++) m.box(-0.16, 0.78 + i * 0.045, 0.6, 0.16, 0.81 + i * 0.045, 0.84, '#b98f5e', 'NESW');
  m.box(-0.155, 0.775, 0.605, 0.155, 0.79, 0.835, '#8a6a44', 'TB');
  m.use(16, 0.2, 0.5);
  m.lathe(0, 0.5, [[0.002, 0.68], [0.035, 0.7], [0.035, 0.74], [0.002, 0.76]], '#e6e6e2', 8);
  return m.geometry();
}

// Speed in metres per second. "turn" is how quickly it steers.
export const KINDS = {
  car: { top: 15, pull: 7, brake: 16, turn: 1.75, radius: 1.05, length: 1.15, seat: 1.9 },
  van: { top: 13, pull: 5.5, brake: 14, turn: 1.5, radius: 1.12, length: 1.4, seat: 2 },
  bike: { top: 8.4, pull: 6, brake: 11, turn: 2.4, radius: 0.45, length: 0.4, seat: 1 },
};

function under() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const edge = Math.min(Math.min(x, size - 1 - x) / 14, Math.min(y, size - 1 - y) / 8, 1);
      data[(y * size + x) * 4 + 3] = 235 * edge * edge * (3 - 2 * edge);
    }
  }
  const texture = new DataTexture(data, size, size);
  Object.assign(texture, { magFilter: LinearFilter, minFilter: LinearFilter, needsUpdate: true });
  return texture;
}

// Looking in through the windows: two rows of seats, whoever drives, and daylight from the other side.
const CABIN = /* glsl */ `
  vec3 cabin(vec3 p, vec3 d) {
    d += step(abs(d), vec3(0.0001)) * 0.0002;
    vec3 lo = vVan > 0.5 ? vec3(-0.78, 0.5, -0.5) : vec3(-0.68, 0.45, -1.8), hi = vVan > 0.5 ? vec3(0.78, 1.66, 1.6) : vec3(0.68, 1.34, 1.15);
    vec3 t3 = (mix(lo, hi, step(0.0, d)) - p) / d;
    float t = max(min(t3.x, min(t3.y, t3.z)), 0.0);
    vec3 end = p + d * t;
    float sill = vVan > 0.5 ? 1.08 : 0.9, top = hi.y - 0.1;
    bool out1 = t < t3.y - 0.0001 && end.y > sill && end.y < top && !(vVan > 0.5 && d.z < 0.0 && t == t3.z);
    vec3 c = out1 ? (d.y > 0.12 ? uLow * 0.17 : uLow * vec3(0.085, 0.08, 0.072)) : vec3(0.014) + uLow * 0.03 * smoothstep(lo.y, hi.y, end.y);
    float up = vVan > 0.5 ? 0.2 : -0.1;
    float nearest = t;
    for (int i = 0; i < 2; i++) {
      float z = (vVan > 0.5 ? 0.2 : -0.12) - float(i) * 0.92;
      if (vVan > 0.5 && i == 1) break;
      float s = (z - p.z) / d.z;
      if (s <= 0.0 || s >= nearest) continue;
      vec2 q = (p + d * s).xy - vec2(0.0, up);
      float side = abs(abs(q.x) - 0.35);
      float back = smoothstep(0.23, 0.215, side + max(q.y - 1.0, 0.0) * 0.6) * step(q.y, 1.08);
      float rest = smoothstep(0.125, 0.11, side) * step(1.06, q.y) * step(q.y, 1.24);
      if (max(back, rest) > 0.5) { nearest = s; c = vec3(0.012) + uLow * 0.02 * smoothstep(0.6, 1.25, q.y); }
    }
    if (vTint.a > -0.5) {
      float s = ((vVan > 0.5 ? 0.36 : 0.03) - p.z) / d.z;
      vec2 q = (p + d * s).xy - vec2(0.35, up);
      if (s > 0.0 && s < nearest) {
        if (length((q - vec2(0.0, 1.2)) * vec2(1.25, 1.0)) < 0.125) c = (q.y > 1.235 || abs(q.x) > 0.082 ? vec3(0.05, 0.035, 0.025) : vec3(0.3, 0.18, 0.13)) * (0.06 + uLow * 0.24) * (0.75 - q.x * 2.4);
        else if (abs(q.x) < 0.2 - max(q.y - 0.95, 0.0) * 1.2 && q.y < 1.08) c = vec3(0.07, 0.08, 0.1) * (0.04 + uLow * 0.16) * (0.6 + 0.9 * (q.y - 0.6));
      }
    }
    return c;
  }
`;

export class Fleet {
  constructor(scene, look, base) {
    Object.assign(this, { scene, look });
    this.meshes = { bike: this.instanced(bike(), look.surface, false) };
    this.meshes.bike.setColorAt(0, ink('#ffffff'));
    this.matrix = new Matrix4();
    this.part = new Matrix4();
    this.out = new Matrix4();
    this.turn = new Quaternion();
    this.euler = new Euler();
    this.at = new Vector3();
    this.size = new Vector3(1, 1, 1);
    // Under every car it is dark, whatever the sun does.
    this.shade = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: under(), transparent: true, depthWrite: false }), MAX);
    Object.assign(this.shade, { frustumCulled: false, count: 0 });
    scene.add(this.shade);
    this.ready = this.load(base);
  }
  instanced(geometry, material, tint = true, count = MAX) {
    const mesh = new InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    if (tint) {
      mesh.tint = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
      mesh.tint.setUsage(DynamicDrawUsage);
      geometry.setAttribute('tint', mesh.tint);
    }
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.count = 0;
    this.scene.add(mesh);
    return mesh;
  }
  async load(base) {
    const pictures = new TextureLoader();
    const [buffer, map, gloss] = await Promise.all([
      fetch(new URL('cars.bin', base)).then((answer) => answer.arrayBuffer()),
      pictures.loadAsync(new URL('cars.webp', base).href),
      pictures.loadAsync(new URL('cars-gloss.webp', base).href),
    ]);
    for (const texture of [map, gloss]) Object.assign(texture, { flipY: false, anisotropy: 4, needsUpdate: true });
    map.colorSpace = 'srgb';
    const length = new DataView(buffer).getUint32(0, true);
    this.head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
    const material = this.look.dress(new MeshStandardMaterial({ map }), {
      name: 'cars',
      uniforms: { uGloss: { value: gloss } },
      vertexPars: 'attribute vec4 tint;\nvarying vec4 vTint;\nvarying vec3 vOwn, vOwnEye;\nvarying float vVan;',
      world: 'vVan = step(5.0, tint.a);\nvTint = vec4(tint.rgb, tint.a - vVan * 10.0);\nvOwn = position;\nvOwnEye = transpose(mat3(instanceMatrix)) * (cameraPosition - instanceMatrix[3].xyz);',
      fragmentPars: 'uniform sampler2D uGloss;\nvarying vec4 vTint;\nvarying vec3 vOwn, vOwnEye;\nvarying float vVan;\nvec3 made;\nfloat groove;' + CABIN,
      // Opaque parts keep their own colour, everything else is painted.
      colour: `
        made = texture2D(uGloss, vMapUv).rgb;
        diffuseColor.rgb = diffuseColor.rgb + vTint.rgb * (1.0 - diffuseColor.a) * mix(0.7, 1.0, smoothstep(0.1, 0.75, vWorld.y));
        // Dust from the road on the lower half.
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.14, 0.115), smoothstep(0.75, 0.2, vWorld.y) * 0.3 * (0.4 + 0.9 * noise2(vec2(vWorld.x + vWorld.z, vWorld.y * 3.0) * 4.0)) * step(0.12, made.r));
        if (made.r < 0.1 && made.b < 0.05) diffuseColor.rgb *= 0.12;
        groove = diffuseColor.a * smoothstep(0.25, 0.66, made.r);
        diffuseColor.a = 1.0;
      `,
      // Gaps between the panels have edges that catch the light.
      normal: `{
        vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
        vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
        float det = dot(sx, r1);
        vec3 slope = sign(det) * (dFdx(groove) * r1 + dFdy(groove) * r2) * -0.0022 * smoothstep(16.0, 6.0, vViewPosition.z);
        normal = normalize(abs(det) * normal - slope);
      }`,
      rough: 'roughnessFactor = clamp(made.r, 0.03, 1.0);',
      metal: 'metalnessFactor = made.g;',
      emit: 'totalEmissiveRadiance += diffuseColor.rgb * made.b * (diffuseColor.r > diffuseColor.b * 2.0 ? 2.2 * uDark * step(-0.5, vTint.a) + max(vTint.a, 0.0) * 4.0 : 5.0 * uDark * step(-0.5, vTint.a));',
      // A clear coat over the paint mirrors the sky, most of all at flat angles.
      light: /* glsl */ `
        {
          float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
          float pane = step(made.r, 0.1);
          if (pane > 0.5 && made.b < 0.05) reflectedLight.indirectDiffuse += cabin(vOwn, normalize(vOwn - vOwnEye)) * (1.0 - 0.97 * uDark);
          vec3 seen = mirrored(normal, normalize(vViewPosition));
          reflectedLight.indirectSpecular += seen * (1.0 - made.g) * step(made.r, 0.45) * mix((0.06 + 0.72 * pow(1.0 - facing, 3.2)) * (1.0 - 0.6 * max(dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)), 0.0)), (0.045 + 0.8 * pow(1.0 - facing, 4.0)) * (1.0 - 0.3 * uDark), pane);
        }
      `,
    });
    for (const [name, part] of Object.entries(this.head)) {
      const geometry = new BufferGeometry();
      const block = (key, Type) => new Type(buffer, 4 + length + part[key][0], part[key][1]);
      geometry.setAttribute('position', new BufferAttribute(Float32Array.from(block('pos', Int16Array), (v) => v / 8192), 3));
      geometry.setAttribute('normal', new BufferAttribute(block('nor', Int8Array), 4, true));
      geometry.setAttribute('uv', new BufferAttribute(block('uv', Uint16Array), 2, true));
      geometry.setIndex(new BufferAttribute(block('index', Uint16Array), 1));
      this.meshes[name] = this.instanced(geometry, material, true, name.startsWith('wheel') ? MAX * 4 : MAX);
    }
  }
  draw(list, eye) {
    this.shade.count = 0;
    for (const mesh of Object.values(this.meshes)) mesh.count = 0;
    for (const v of list) {
      const kind = v.kind === 'car' ? (v.shape ??= v.estate ? 'estate' : SHAPES[Math.floor(Math.abs(Math.sin(v.x * 12.9 + v.z * 78.2)) * 997) % SHAPES.length]) : v.kind;
      const level = kind !== 'bike' && Math.hypot(v.x - eye.x, v.z - eye.z) > 32 ? '-far' : '';
      const mesh = this.meshes[kind + level];
      const wheel = this.meshes[`wheel${level}`];
      if (!mesh || mesh.count >= MAX) continue;
      const [dx, dz] = [v.x - (v.wasX ?? v.x), v.z - (v.wasZ ?? v.z)];
      const step = dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw);
      const ground = groundY(v.x, v.z);
      v.ground = Math.abs(step) > 3 || v.ground === undefined ? ground : v.ground + (ground - v.ground) * 0.25;
      const bend = Math.atan2(Math.sin(v.yaw - (v.wasYaw ?? v.yaw)), Math.cos(v.yaw - (v.wasYaw ?? v.yaw)));
      v.steer = (v.steer ?? 0) + (Math.max(-0.55, Math.min(0.55, Math.abs(step) > 0.005 ? (bend / step) * 2.6 : 0)) - (v.steer ?? 0)) * 0.2;
      // The body dips when braking and rolls in bends.
      const pull = Math.max(-1, Math.min(1, (v.speed ?? 0) - (v.wasSpeed ?? v.speed ?? 0)));
      v.dip = (v.dip ?? 0) + (-pull * 0.09 - (v.dip ?? 0)) * 0.12;
      const braking = pull < -0.06 || Math.abs(v.speed ?? 0) < 0.05;
      Object.assign(v, { wasX: v.x, wasZ: v.z, wasYaw: v.yaw, wasSpeed: v.speed ?? 0 });
      this.size.setScalar(1);
      this.turn.setFromEuler(this.euler.set(0, v.yaw, v.kind === 'bike' ? v.lean ?? 0 : v.tipped ? -0.08 : 0, 'YXZ'));
      this.matrix.compose(this.at.set(v.x, v.tipped ? -0.065 : v.ground, v.z), this.turn, this.size);
      if (kind === 'bike') {
        mesh.setMatrixAt(mesh.count, this.matrix);
        mesh.setColorAt(mesh.count, ink(v.colour));
        mesh.count += 1;
        continue;
      }
      if (!level && this.shade.count < MAX) this.shade.setMatrixAt(this.shade.count++, this.out.makeTranslation(0, 0.018, 0).premultiply(this.matrix).multiply(this.part.makeScale(kind === 'van' ? 2.5 : 2.3, 1, kind === 'van' ? 5.9 : 5.1)));
      const { wheels, radius, track } = this.head[kind];
      this.part.makeRotationFromEuler(this.euler.set(v.dip, 0, v.steer * (v.speed ?? 0) * 0.008, 'XYZ'));
      mesh.setMatrixAt(mesh.count, this.out.multiplyMatrices(this.matrix, this.part));
      const c = ink(v.colour);
      mesh.tint.setXYZW(mesh.count, c.r, c.g, c.b, (v.parked ? -1 : braking ? 1 : 0) + (kind === 'van' ? 10 : 0));
      mesh.count += 1;
      v.roll = ((v.roll ?? 0) + (Math.abs(step) < 3 ? step : 0) / radius) % (2 * Math.PI);
      this.size.setScalar(radius);
      for (const [i, z] of wheels.entries()) {
        for (const s of [1, -1]) {
          this.turn.setFromEuler(this.euler.set(v.roll * s, (i ? 0 : v.steer) + (s > 0 ? 0 : Math.PI), 0, 'YXZ'));
          this.part.compose(this.at.set(s * track, radius, z), this.turn, this.size);
          wheel.setMatrixAt(wheel.count, this.out.multiplyMatrices(this.matrix, this.part));
          wheel.tint.setXYZW(wheel.count, 1, 1, 1, 0);
          wheel.count += 1;
        }
      }
    }
    this.shade.instanceMatrix.needsUpdate = true;
    for (const mesh of Object.values(this.meshes)) {
      mesh.visible = mesh.count > 0;
      if (!mesh.count) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.tint) mesh.tint.needsUpdate = true;
      else mesh.instanceColor.needsUpdate = true;
    }
  }
}
