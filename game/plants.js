// Trees, hedges, grass and flowers.
import { InstancedMesh, Matrix4, Mesh, Quaternion, TextureLoader, Vector3 } from './vendor/three.js';
import { LAYER } from './look.js';
import { Cards, foliage, foliageShadow } from './materials.js';
import { Mesher, ink, seeded } from './mesher.js';

const TWIG = [0.004, 0.008, 0.496, 0.992];
const TWIG2 = [0.502, 0.008, 0.746, 0.492];
const GRASS = [0.504, 0.504, 0.746, 0.992];
const BOX = [0.754, 0.008, 0.996, 0.496];
const FLOWERS = [0.754, 0.504, 0.996, 0.992];

// A crown: cards on a cloud of a few balls, lit as if the crown were round.
function crown(random, { count, size, balls, middle }) {
  const cards = new Cards();
  for (let i = 0; i < count; i++) {
    const [bx, by, bz, br] = balls[i % balls.length];
    const [a, b] = [random() * 2 * Math.PI, Math.acos(1 - 2 * ((i + 0.5) / count))];
    const out = [Math.sin(b) * Math.sin(a), Math.cos(b), Math.sin(b) * Math.cos(a)];
    const r = br * (0.72 + random() * 0.28);
    const p = [bx + out[0] * r, by + out[1] * r, bz + out[2] * r];
    const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(out[0] + (random() - 0.5) * 1.1, out[1] * 0.6 + (random() - 0.5) * 0.9 + 0.25, out[2] + (random() - 0.5) * 1.1).normalize());
    turn.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), random() * 7));
    const s = size * (0.75 + random() * 0.5) * 0.5;
    const corner = (x, y) => new Vector3(x * s, y * s, 0).applyQuaternion(turn).add(new Vector3(...p)).toArray();
    const normal = (q) => {
      const n = [(q[0] - middle[0]) * 0.8, (q[1] - middle[1]) + 0.35, (q[2] - middle[2]) * 0.8];
      const l = Math.hypot(...n) || 1;
      return n.map((v) => v / l);
    };
    cards.add(corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), TWIG, normal);
  }
  return cards.geometry();
}

export function plant({ scene, look, base, trees, hedges, tufts, flowers, blooms, tier }) {
  const map = new TextureLoader().load(new URL('leaves.webp', base).href);
  map.colorSpace = 'srgb';
  map.anisotropy = 4;
  const leaves = foliage(look, map);
  const leavesShadow = foliageShadow(map);
  const place = new Matrix4();
  const [turn, at, size, up] = [new Quaternion(), new Vector3(), new Vector3(), new Vector3(0, 1, 0)];
  const random = seeded(99);
  const set = (geometry, material, list, { shadow = true, tint = null, flat = false, wide = 1 } = {}) => {
    if (!list.length) return null;
    const mesh = new InstancedMesh(geometry, material, list.length);
    list.forEach(({ x, z, s, a, y = 0 }, i) => {
      turn.setFromAxisAngle(up, a);
      mesh.setMatrixAt(i, place.compose(at.set(x, y, z), turn, size.set(s * wide, flat ? s * 0.9 : s, s * wide)));
      if (tint) mesh.setColorAt(i, ink(tint[Math.floor(((x * 7 + z * 3) % 1 + 1) * 97) % tint.length]));
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    if (material === leaves) mesh.customDepthMaterial = leavesShadow;
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    return mesh;
  };
  const byRegion = (list, step) => {
    const regions = new Map();
    for (const item of list) {
      const key = `${Math.floor(item.x / step)},${Math.floor(item.z / step)}`;
      regions.set(key, [...(regions.get(key) ?? []), item]);
    }
    return [...regions.values()];
  };

  /* Two kinds of tree, each about seven metres high. */
  const kinds = [5, 23].map((seed, k) => {
    const r = seeded(seed);
    const balls = k ? [[0, 5.6, 0, 1.5], [0.9, 4.5, 0.3, 1.35], [-0.8, 4.4, -0.5, 1.35], [0.1, 4.2, -1, 1.2], [-0.2, 4.1, 1, 1.25]] : [[0, 5.1, 0, 1.75], [1.15, 4.3, 0.5, 1.3], [-1.1, 4.4, 0.4, 1.35], [0.2, 4.2, -1.2, 1.3], [0, 3.9, 1.1, 1.15]];
    const trunk = new Mesher().use(LAYER.bark, 0.5);
    const rise = [[0, 0, 0, 0.3], [0.02, 0.35, 0, 0.2], [0.06, 1.6, 0.03, 0.165], [0, 2.9, 0, 0.14], [0.05, 4.6, 0.02, 0.06]];
    for (let i = 0; i + 1 < rise.length; i++) trunk.bar(rise[i].slice(0, 3), rise[i + 1].slice(0, 3), rise[i][3], '#b8a488', 8, rise[i + 1][3]);
    for (const [x, y, z] of balls) trunk.bar([0.02, 2.3 + r() * 0.8, 0], [x * 0.85, y, z * 0.85], 0.075, '#b8a488', 5, 0.02);
    return { trunk: trunk.geometry(), crown: crown(r, { count: tier.leaves, size: 1.75, balls, middle: [0, 4, 0] }), far: crown(r, { count: 16, size: 3.3, balls, middle: [0, 4, 0] }) };
  });
  const green = ['#ffffff', '#e8f2d0', '#d6e6c2', '#f4ecc4', '#cfdcc8'];
  kinds.forEach((kind, k) => {
    const mine = trees.filter((_, i) => i % 2 === k).map((t) => ({ ...t, a: random() * 7 }));
    for (const list of byRegion(mine.filter((t) => !t.far), 110)) {
      set(kind.trunk, look.surface, list);
      set(kind.crown, leaves, list, { tint: green });
    }
    for (const list of byRegion(mine.filter((t) => t.far), 150)) {
      set(kind.trunk, look.surface, list, { shadow: false });
      set(kind.far, leaves, list, { tint: green, shadow: false });
    }
  });

  /* Hedges: short pieces of clipped green. */
  const r = seeded(3);
  const hedge = new Cards();
  for (let i = 0; i < 26; i++) {
    const side = i % 3;
    const s = 0.34;
    const c = side === 0 ? [(r() - 0.5) * 1.5, 0.92, (r() - 0.5) * 0.4] : [(r() - 0.5) * 1.5, 0.15 + r() * 0.75, side === 1 ? 0.3 : -0.3];
    const n = side === 0 ? [0, 1, 0] : [0, 0.45, side === 1 ? 0.9 : -0.9];
    const q = (x, y) => (side === 0 ? [c[0] + x * s, c[1] + (r() - 0.5) * 0.1, c[2] - y * s] : [c[0] + x * s * (side === 1 ? 1 : -1), c[1] + y * s, c[2] + (r() - 0.5) * 0.12]);
    hedge.add(q(-1, -1), q(1, -1), q(1, 1), q(-1, 1), TWIG2, n, [0.3, 0.3, 0.3, 0.3]);
  }
  const hedgeShape = hedge.geometry();
  for (const list of byRegion(hedges, 110)) set(hedgeShape, leaves, list, { tint: ['#b9cf9f', '#a9c48e', '#c4d4a4'] });

  /* Tufts of grass and meadow flowers. */
  const tuft = (cell, w, h) => {
    const cards = new Cards();
    for (let i = 0; i < 2; i++) {
      const [x, z] = [Math.cos(i * 1.7) * w, Math.sin(i * 1.7) * w];
      cards.add([-x, -0.03, -z], [x, -0.03, z], [x, h, z], [-x, h, -z], cell, [0, 1, 0], [0, 0, 1.6, 1.6]);
    }
    return cards.geometry();
  };
  const blades = tuft(GRASS, 0.42, 0.42);
  const blossoms = tuft(FLOWERS, 0.34, 0.5);
  if (tier.tufts) {
    for (const list of byRegion(tufts, 60)) set(blades, leaves, list, { shadow: false, tint: ['#d5dd9a', '#c2d48c', '#dfdda8'] });
  }
  const petals = ['#ffffff', '#ffd9a0', '#f4b8c8', '#ffe066', '#e2b6ff', '#ff9a86'];
  for (const list of byRegion(flowers, 80)) set(blossoms, leaves, list, { shadow: false, tint: petals });

  /* Window boxes. They belong to the houses, so they are one piece per part of the town. */
  for (const list of byRegion(blooms.map((corners) => ({ x: corners[0][0], z: corners[0][2], corners })), 72)) {
    const cards = new Cards();
    for (const { corners: [a, b, c, d, flip] } of list) {
      const [nx, nz] = [-(b[2] - a[2]), b[0] - a[0]];
      const l = Math.hypot(nx, nz);
      cards.add(a, b, c, d, flip ? [BOX[2], BOX[1], BOX[0], BOX[3]] : BOX, [(nx / l) * 0.7, 0.7, (nz / l) * 0.7], [0, 0, 0.4, 0.4]);
    }
    const mesh = new Mesh(cards.geometry(), leaves);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }
  return { map };
}
