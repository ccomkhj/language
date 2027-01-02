import { DynamicDrawUsage, Euler, InstancedMesh, Matrix4, MeshLambertMaterial, Quaternion, Vector3 } from './vendor/three.js';
import { Mesher, ink } from './mesher.js';

const MAX = 40;
const GLASS = '#26343b';
const TYRE = '#171b1d';
const round = (z, y, r, n = 12) => Array.from({ length: n }, (_, i) => [z + Math.cos((i / n) * 2 * Math.PI) * r, y + Math.sin((i / n) * 2 * Math.PI) * r]);

function wheels(m, front, back, half, r = 0.34) {
  for (const z of [front, back]) {
    for (const s of [-1, 1]) {
      const [a, b] = [s * half - 0.12, s * half + 0.12];
      m.extrude(round(z, r, r), a, b, TYRE);
      m.extrude(round(z, r, r * 0.55), a - 0.01, b + 0.01, '#9aa5a9');
    }
  }
}
function lights(m, half, front, back, y) {
  for (const s of [-1, 1]) {
    m.box(s * half - 0.18, y, front - 0.05, s * half + 0.18, y + 0.16, front + 0.03, '#fff6dd');
    m.box(s * half - 0.14, y + 0.03, back - 0.03, s * half + 0.14, y + 0.22, back + 0.05, '#c22a1a');
  }
}

const MODELS = {
  car() {
    const m = new Mesher();
    m.extrude([[-2.05, 0.3], [2.05, 0.3], [2.12, 0.66], [1.95, 0.84], [0.95, 0.96], [-2.02, 1], [-2.12, 0.7]], -0.88, 0.88, '#ffffff');
    m.extrude([[-1.98, 0.96], [1, 0.94], [0.28, 1.46], [-1.55, 1.48]], -0.78, 0.78, GLASS);
    m.extrude([[-1.58, 1.47], [0.3, 1.45], [0.2, 1.53], [-1.5, 1.55]], -0.79, 0.79, '#ffffff');
    for (const s of [-1, 1]) m.extrude([[-0.62, 0.96], [-0.5, 0.96], [-0.5, 1.47], [-0.62, 1.47]], s * 0.79 - 0.012, s * 0.79 + 0.012, '#ffffff');
    wheels(m, 1.3, -1.28, 0.8);
    lights(m, 0.6, 2.06, -2.08, 0.62);
    m.box(-0.28, 0.42, 2.06, 0.28, 0.54, 2.13, '#eef1f2');
    return m;
  },
  van() {
    const m = new Mesher();
    m.extrude([[-2.5, 0.32], [2.4, 0.32], [2.46, 0.85], [2.2, 1.12], [1.65, 2.1], [-2.5, 2.16]], -0.96, 0.96, '#ffffff');
    m.extrude([[1.3, 1.2], [2.2, 1.18], [1.72, 1.98], [1.3, 2]], -0.975, 0.975, GLASS);
    m.face([[-0.84, 1.2, 2.17], [0.84, 1.2, 2.17], [0.8, 1.98, 1.74], [-0.8, 1.98, 1.74]], GLASS);
    for (const s of [-1, 1]) m.box(s * 0.97 - 0.01, 0.95, -2.2, s * 0.97 + 0.01, 1.75, 0.9, '#ffe9d2');
    wheels(m, 1.55, -1.5, 0.86, 0.37);
    lights(m, 0.68, 2.42, -2.48, 0.66);
    return m;
  },
  bike() {
    const m = new Mesher();
    const bar = (z0, y0, z1, y1, w = 0.035, colour = '#ffffff') => {
      const [dz, dy] = [z1 - z0, y1 - y0];
      const l = Math.hypot(dz, dy);
      const [nz, ny] = [(-dy / l) * w, (dz / l) * w];
      m.extrude([[z0 - nz, y0 - ny], [z1 - nz, y1 - ny], [z1 + nz, y1 + ny], [z0 + nz, y0 + ny]], -0.025, 0.025, colour);
    };
    for (const z of [-0.52, 0.55]) {
      m.ring(0, z, 0.35, 0.3, 0.36, TYRE);
      bar(z, 0.05, z, 0.65, 0.008, '#9aa5a9');
      bar(z - 0.3, 0.35, z + 0.3, 0.35, 0.008, '#9aa5a9');
    }
    bar(-0.52, 0.35, -0.05, 0.32);
    bar(-0.05, 0.32, -0.2, 0.9);
    bar(-0.16, 0.78, 0.4, 0.8);
    bar(-0.05, 0.32, 0.42, 0.72);
    bar(0.55, 0.35, 0.38, 1.02);
    bar(-0.52, 0.35, -0.16, 0.76, 0.02);
    m.box(-0.09, 0.9, -0.34, 0.09, 0.97, -0.06, TYRE);
    m.box(-0.27, 1, 0.3, 0.27, 1.04, 0.35, TYRE);
    m.box(-0.15, 0.78, 0.6, 0.15, 0.98, 0.86, '#8a6a4a');
    return m;
  },
};

// Speed in metres per second. "grip" is how quickly the steering bites.
export const KINDS = {
  car: { top: 15, pull: 7, brake: 16, turn: 1.75, radius: 1.05, length: 1.15, seat: 1.9 },
  van: { top: 13, pull: 5.5, brake: 14, turn: 1.5, radius: 1.12, length: 1.4, seat: 2 },
  bike: { top: 8.4, pull: 6, brake: 11, turn: 2.4, radius: 0.45, length: 0.4, seat: 1 },
};

export class Fleet {
  constructor(scene) {
    const material = new MeshLambertMaterial({ vertexColors: true });
    this.meshes = {};
    for (const [kind, model] of Object.entries(MODELS)) {
      const mesh = new InstancedMesh(model().geometry(), material, MAX);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, ink('#ffffff'));
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      this.meshes[kind] = mesh;
      scene.add(mesh);
    }
    this.matrix = new Matrix4();
    this.turn = new Quaternion();
    this.euler = new Euler();
    this.at = new Vector3();
    this.one = new Vector3(1, 1, 1);
  }
  draw(list) {
    for (const mesh of Object.values(this.meshes)) mesh.count = 0;
    for (const v of list) {
      const mesh = this.meshes[v.kind];
      if (mesh.count >= MAX) continue;
      this.turn.setFromEuler(this.euler.set(v.pitch ?? 0, v.yaw, v.lean ?? 0, 'YXZ'));
      mesh.setMatrixAt(mesh.count, this.matrix.compose(this.at.set(v.x, 0, v.z), this.turn, this.one));
      mesh.setColorAt(mesh.count, ink(v.colour));
      mesh.count += 1;
    }
    for (const mesh of Object.values(this.meshes)) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  }
}
