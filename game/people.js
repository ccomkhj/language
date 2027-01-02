import { DynamicDrawUsage, Euler, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, Vector3 } from './vendor/three.js';
import { Mesher, ink } from './mesher.js';
import { glow } from './town.js';

const MAX = 72;
const WHITE = '#ffffff';
const HIP = 0.86;
const SHOULDER = 1.34;

// Everybody in town is drawn from the same few parts, one draw call per part.
function parts() {
  const leg = new Mesher();
  leg.cylinder(0, 0, -0.78, 0.05, 0.075, 0.105, WHITE, 8);
  leg.box(-0.085, -0.86, -0.1, 0.085, -0.75, 0.2, '#3a3f42');
  const arm = new Mesher();
  arm.cylinder(0, 0, -0.5, -0.02, 0.052, 0.07, WHITE, 7, false);
  arm.cylinder(0, 0, -0.02, 0.06, 0.07, 0.025, WHITE, 7);
  const hand = new Mesher();
  hand.cylinder(0, 0, -0.62, -0.5, 0.035, 0.05, WHITE, 6);
  const torso = new Mesher();
  torso.cylinder(0, 0, HIP - 0.08, 1.02, 0.185, 0.185, WHITE, 12, false);
  torso.cylinder(0, 0, 1.02, 1.32, 0.185, 0.225, WHITE, 12, false);
  torso.cylinder(0, 0, 1.32, 1.46, 0.225, 0.08, WHITE, 12);
  const BIG = 1.16; // Heads a little larger than life, so faces read on a phone.
  const head = new Mesher();
  const ball = new IcosahedronGeometry(0.165 * BIG, 3).attributes.position;
  const middle = 1.645;
  for (let i = 0; i < ball.count; i += 3) {
    head.face([0, 1, 2].map((n) => [ball.getX(i + n) * 0.93, middle + ball.getY(i + n) * 1.1, ball.getZ(i + n)]), WHITE);
  }
  head.cylinder(0, 0, 1.4, 1.52, 0.065, 0.065, WHITE, 8, false);
  for (const s of [-1, 1]) {
    head.box(s * 0.068 - 0.019, 1.635, 0.155, s * 0.068 + 0.019, 1.69, 0.188, '#15100e');
    head.box(s * 0.18 - 0.02, 1.61, -0.03, s * 0.18 + 0.02, 1.68, 0.03, '#f2dcd0');
  }
  head.box(-0.02, 1.585, 0.17, 0.02, 1.632, 0.212, '#ecdcd4');
  head.box(-0.035, 1.53, 0.15, 0.035, 1.545, 0.174, '#a85f52');
  for (const s of [-1, 1]) {
    head.face([[s * 0.035, 1.53, 0.172], [s * 0.065, 1.55, 0.166], [s * 0.065, 1.564, 0.166], [s * 0.035, 1.545, 0.172]][s > 0 ? 'slice' : 'reverse'](), '#a85f52');
    head.box(s * 0.068 - 0.03, 1.712, 0.15, s * 0.068 + 0.03, 1.724, 0.178, '#4a3a30');
  }
  // Hair is a second skull. Where there is no hair it sinks below the skin.
  const hair = (low) => {
    const m = new Mesher();
    for (let i = 0; i < ball.count; i += 3) {
      const face = [0, 1, 2].map((n) => {
        const [x, y, z] = [ball.getX(i + n), ball.getY(i + n), ball.getZ(i + n)];
        const line = z > 0.02 ? 0.075 + Math.abs(x) * -0.25 : low;
        const f = y > line ? 1.1 : 0.82;
        return [x * f, middle + 0.012 + y * (f + 0.05), z * f - 0.012];
      });
      m.face(face, WHITE);
    }
    return m;
  };
  const short = hair(-0.07);
  const long = hair(-0.14);
  long.cylinder(0, -0.1, 1.3, 1.62, 0.1, 0.17, WHITE, 9);
  return { leg, arm, hand, torso, head, short, long };
}

const up = new Vector3(0, 1, 0);

export class Crowd {
  constructor(scene) {
    const material = new MeshLambertMaterial({ vertexColors: true });
    this.meshes = {};
    for (const [name, mesher] of Object.entries(parts())) {
      const mesh = new InstancedMesh(mesher.geometry(), material, name === 'leg' || name === 'arm' || name === 'hand' ? MAX * 2 : MAX);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, ink(WHITE));
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      this.meshes[name] = mesh;
      scene.add(mesh);
    }
    this.shade = new InstancedMesh(new PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#16222a', transparent: true, opacity: 0.35, depthWrite: false, map: glow() }), MAX);
    this.shade.frustumCulled = false;
    scene.add(this.shade);
    this.root = new Matrix4();
    this.joint = new Matrix4();
    this.out = new Matrix4();
    this.turn = new Quaternion();
    this.euler = new Euler();
    this.at = new Vector3();
    this.size = new Vector3();
  }
  begin() {
    for (const mesh of Object.values(this.meshes)) mesh.count = 0;
    this.shade.count = 0;
  }
  put(name, matrix, colour) {
    const mesh = this.meshes[name];
    mesh.setMatrixAt(mesh.count, matrix);
    mesh.setColorAt(mesh.count, ink(colour));
    mesh.count += 1;
  }
  // p: { x, y, z, yaw, phase, stride, pose, look, size }
  add(p, time) {
    if (this.meshes.torso.count >= MAX) return;
    const { look, pose = 'walk', stride = 0 } = p;
    const size = p.size ?? 1;
    const swing = Math.sin(p.phase ?? 0) * Math.min(stride, 1.25) * 0.62;
    const sitting = pose === 'bike';
    const bob = sitting ? 0.16 : Math.abs(Math.cos(p.phase ?? 0)) * 0.05 * Math.min(stride, 1) + Math.sin(time * 1.8 + p.x) * 0.006;
    this.turn.setFromAxisAngle(up, p.yaw);
    this.root.compose(this.at.set(p.x, (p.y ?? 0) + bob, p.z), this.turn, this.size.setScalar(size));
    if (pose === 'bike' || stride > 1.3) this.root.multiply(this.joint.makeRotationX(pose === 'bike' ? 0.16 : 0.1));

    const limb = (name, x, y, rx, rz, colour) => {
      this.joint.makeRotationFromEuler(this.euler.set(rx, 0, rz)).setPosition(x, y, 0);
      this.put(name, this.out.multiplyMatrices(this.root, this.joint), colour);
    };
    for (const s of [-1, 1]) {
      const pedal = sitting ? -0.95 + Math.sin((p.phase ?? 0) + (s > 0 ? Math.PI : 0)) * 0.32 : s * swing;
      limb('leg', s * 0.095, HIP, pedal, 0, look.legs);
      let rx = -s * swing * 0.9;
      let rz = s * 0.09;
      if (sitting) [rx, rz] = [-1.05, 0];
      else if (pose === 'talk') [rx, rz] = [-0.5 - Math.max(0, Math.sin(time * 3.1 + s)) * 0.55, s * 0.22];
      else if (pose === 'cheer') [rx, rz] = [-2.7 + Math.sin(time * 9 + s) * 0.25, s * 0.25];
      limb('arm', s * 0.255, SHOULDER, rx, rz, look.top);
      limb('hand', s * 0.255, SHOULDER, rx, rz, look.skin);
    }
    this.put('torso', this.root, look.top);
    const nod = pose === 'talk' ? Math.sin(time * 4.2) * 0.05 : 0;
    this.out.multiplyMatrices(this.root, this.joint.makeRotationX(nod));
    this.put('head', this.out, look.skin);
    this.put(look.long ? 'long' : 'short', this.out, look.hair);
    this.out.makeTranslation(p.x, (p.ground ?? 0) + 0.045, p.z);
    this.shade.setMatrixAt(this.shade.count++, this.out);
  }
  end() {
    for (const mesh of [...Object.values(this.meshes), this.shade]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}

const SKIN = ['#f2cdb0', '#e9bb96', '#d9a27a', '#b97f58', '#8d5b3d', '#6b432d'];
const HAIR = ['#1d1613', '#3b271b', '#6b4426', '#a5713a', '#d3ad67', '#b9b4ab', '#8c3a1a'];
const TOPS = ['#b12e18', '#1f2e78', '#24452f', '#efb32b', '#0f3f46', '#e9eeef', '#7d4a63', '#f9b69b', '#3c4a50', '#5f9150'];
const LEGS = ['#2b3a55', '#22292d', '#5a4a3a', '#7c8a8f', '#3a2b2b'];

export function randomLook(random = Math.random) {
  const pick = (list) => list[Math.floor(random() * list.length)];
  const female = random() < 0.5;
  return { female, skin: pick(SKIN), hair: pick(HAIR), long: female && random() < 0.75, top: pick(TOPS), legs: pick(LEGS) };
}
