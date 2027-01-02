// Trees, hedges, grass and flowers.
import { InstancedMesh, Matrix4, Mesh, Quaternion, TextureLoader, Vector3 } from './vendor/three.js';
import { LAYER } from './look.js';
import { Cards, foliage, foliageShadow } from './materials.js';
import { Mesher, ink, seeded } from './mesher.js';

// Where things are in leaves.webp: three branches, a small one for hedges, and the rest.
const TWIGS = [[0.004, 0.504, 0.496, 0.996], [0.004, 0.004, 0.496, 0.496], [0.504, 0.004, 0.996, 0.496]];
const TWIG2 = [0.502, 0.504, 0.746, 0.746];
const GRASS = [0.504, 0.754, 0.746, 0.996];
const BOX = [0.754, 0.504, 0.996, 0.746];
const FLOWERS = [0.754, 0.754, 0.996, 0.996];

// A crown: clumps of leaves on a few large boughs. Every clump is light on top and dark below,
// and so is the crown as a whole. That is what makes a tree look like one.
function crown(random, { count, size, balls, middle, clumps = 3 }) {
  const cards = new Cards();
  const lumps = [];
  for (const [x, y, z, r] of balls) {
    lumps.push([x, y, z, r * 0.8]);
    for (let n = 0; n < clumps; n++) {
      const [a, up] = [random() * 2 * Math.PI, random() * 1.5 - 0.6];
      const flat = Math.sqrt(Math.max(0, 1 - up * up));
      const k = r * (0.72 + random() * 0.22);
      lumps.push([x + Math.sin(a) * flat * k, y + up * k, z + Math.cos(a) * flat * k, r * (0.42 + random() * 0.2)]);
    }
  }
  const total = lumps.reduce((sum, [, , , r]) => sum + r * r, 0);
  for (const [bx, by, bz, br] of lumps) {
    const many = Math.max(3, Math.round((count * br * br) / total));
    const tone = 0.86 + random() * 0.24;
    for (let i = 0; i < many; i++) {
      const [a, b] = [i * 2.39996 + random() * 0.6, Math.acos(1 - 2 * ((i + 0.5) / many))];
      const out = [Math.sin(b) * Math.sin(a), Math.cos(b), Math.sin(b) * Math.cos(a)];
      const r = br * (0.62 + random() * 0.3);
      const p = [bx + out[0] * r, by + out[1] * r, bz + out[2] * r];
      const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(out[0] + (random() - 0.5) * 1.5, out[1] * 0.8 + (random() - 0.5) * 1.3 + 0.25, out[2] + (random() - 0.5) * 1.5).normalize());
      turn.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), random() * 7));
      const s = size * (0.62 + random() * 0.6) * 0.5;
      const own = tone * (0.84 + random() * 0.3);
      const lean = [random() - 0.5, random() - 0.5, random() - 0.5];
      const corner = (x, y) => new Vector3(x * s, y * s, 0).applyQuaternion(turn).add(new Vector3(...p)).toArray();
      const normal = (q) => {
        const near = [q[0] - bx, q[1] - by, q[2] - bz];
        const whole = [q[0] - middle[0], q[1] - middle[1], q[2] - middle[2]];
        const n = [0, 1, 2].map((k) => (near[k] / br) * 0.62 + (whole[k] / 2.4) * 0.5 + lean[k] * 0.55 + (k === 1 ? 0.18 : 0));
        const l = Math.hypot(...n) || 1;
        return n.map((v) => v / l);
      };
      const dark = (q) => {
        const rise = Math.max(-1, Math.min(1, (q[1] - by) / br));
        const deep = Math.min(1, Math.hypot((q[0] - middle[0]) / 2.2, (q[1] - middle[1]) / 2.5, (q[2] - middle[2]) / 2.2));
        const crownwise = 0.3 + 0.7 * deep ** 1.5 + Math.max(-0.14, Math.min(0.1, (q[1] - middle[1]) * 0.08));
        return Math.max(0.1, Math.min(0.98, crownwise * (0.66 + 0.34 * rise) * own));
      };
      cards.add(corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), TWIGS[i % 3], normal, undefined, dark);
    }
  }
  return cards.geometry();
}

export function plant({ scene, look, base, trees, hedges, tufts, flowers, blooms, tier, meadow }) {
  const map = new TextureLoader().load(new URL('leaves.webp', base).href);
  map.colorSpace = 'srgb';
  map.anisotropy = 4;
  const leaves = foliage(look, map);
  const leavesShadow = foliageShadow(map);
  const place = new Matrix4();
  const [turn, at, size, up] = [new Quaternion(), new Vector3(), new Vector3(), new Vector3(0, 1, 0)];
  const random = seeded(99);
  const set = (geometry, material, list, { shadow = true, tint = null, flat = false, wide = 1, bright = 1 } = {}) => {
    if (!list.length) return null;
    const mesh = new InstancedMesh(geometry, material, list.length);
    list.forEach(({ x, z, s, a, y = 0 }, i) => {
      turn.setFromAxisAngle(up, a);
      mesh.setMatrixAt(i, place.compose(at.set(x, y, z), turn, size.set(s * wide, flat ? s * 0.9 : s, s * wide)));
      if (tint) mesh.setColorAt(i, ink(tint[Math.floor(((x * 7 + z * 3) % 1 + 1) * 97) % tint.length]).clone().multiplyScalar(bright));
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

  /* Three kinds of tree, each about seven metres high. */
  const shapes = [
    [[0, 5.1, 0, 1.75], [1.15, 4.3, 0.5, 1.3], [-1.1, 4.4, 0.4, 1.35], [0.2, 4.2, -1.2, 1.3], [0.1, 3.9, 1.1, 1.15]],
    [[0, 5.6, 0, 1.5], [0.9, 4.5, 0.3, 1.35], [-0.8, 4.4, -0.5, 1.35], [0.1, 4.2, -1, 1.2], [-0.2, 4.1, 1, 1.25]],
    [[0, 6.6, 0, 1.05], [0.35, 5.5, 0.2, 1.3], [-0.4, 4.7, -0.2, 1.4], [0.3, 3.8, 0.4, 1.3], [-0.1, 3.5, -0.5, 1.15]],
  ];
  const kinds = [5, 23, 61].map((seed, k) => {
    const r = seeded(seed);
    const balls = shapes[k];
    const trunk = new Mesher().use(LAYER.bark, 0.5);
    const rise = [[0, -0.05, 0, 0.27], [0.02, 0.35, 0, 0.2], [0.06, 1.6, 0.03, 0.165], [0, 2.9, 0, 0.14], [0.05, 4.6, 0.02, 0.06]];
    for (let i = 0; i + 1 < rise.length; i++) trunk.bar(rise[i].slice(0, 3), rise[i + 1].slice(0, 3), rise[i][3], '#b8a488', 7, rise[i + 1][3]);
    // Roots run out into the lawn.
    for (let i = 0; i < 5; i++) {
      const a = i * 1.257 + r() * 0.5;
      const l = 0.42 + r() * 0.25;
      trunk.bar([Math.sin(a) * 0.1, 0.26, Math.cos(a) * 0.1], [Math.sin(a) * l, -0.05, Math.cos(a) * l], 0.11, '#b8a488', 6, 0.04);
    }
    for (const [x, y, z, b] of balls) {
      const knee = [x * 0.5 + (r() - 0.5) * 0.3, 2.9 + r() * 0.5, z * 0.5 + (r() - 0.5) * 0.3];
      trunk.bar([0.02, 2 + r() * 0.5, 0], knee, 0.1, '#b8a488', 6, 0.07);
      trunk.bar(knee, [x * 0.9, y, z * 0.9], 0.07, '#b8a488', 5, 0.025);
      for (let n = 0; n < 3; n++) trunk.bar([(knee[0] + x * 0.9) / 2, (knee[1] + y) / 2, (knee[2] + z * 0.9) / 2], [x + (r() - 0.5) * b, y + (r() - 0.2) * b * 0.7, z + (r() - 0.5) * b], 0.035, '#b8a488', 4, 0.01);
    }
    return { trunk: trunk.geometry(), crown: crown(r, { count: tier.leaves, size: 0.92, balls, middle: [0, 4, 0] }), far: crown(r, { count: 60, size: 1.9, balls, middle: [0, 4, 0], clumps: 2 }) };
  });
  const green = ['#ffffff', '#e8f2d0', '#d6e6c2', '#f4ecc4', '#cfdcc8', '#f7dc9a', '#dfe8c8'];
  kinds.forEach((kind, k) => {
    const mine = trees.filter((_, i) => (i * 7 + (i >> 2)) % 3 === k).map((t) => ({ ...t, a: random() * 7 }));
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
  for (let i = 0; i < 6; i++) {
    const e = i % 2 ? 0.72 : -0.72;
    const [y, z, s] = [0.2 + Math.floor(i / 2) * 0.28, (r() - 0.5) * 0.15, 0.32];
    hedge.add([e, y - s, z - s], [e, y - s, z + s], [e, y + s, z + s], [e, y + s, z - s], TWIG2, [Math.sign(e), 0.4, 0], [0.3, 0.3, 0.3, 0.3]);
  }
  for (let i = 0; i < 42; i++) {
    const side = i % 3;
    const s = 0.34;
    const c = side === 0 ? [(r() - 0.5) * 1.5, 0.92, (r() - 0.5) * 0.4] : [(r() - 0.5) * 1.5, 0.15 + r() * 0.75, side === 1 ? 0.3 : -0.3];
    const n = side === 0 ? [0, 1, 0] : [0, 0.45, side === 1 ? 0.9 : -0.9];
    const q = (x, y) => (side === 0 ? [c[0] + x * s, c[1] + (r() - 0.5) * 0.1, c[2] - y * s] : [c[0] + x * s * (side === 1 ? 1 : -1), c[1] + y * s, c[2] + (r() - 0.5) * 0.12]);
    hedge.add(q(-1, -1), q(1, -1), q(1, 1), q(-1, 1), TWIG2, n, [0.3, 0.3, 0.3, 0.3]);
  }
  // Dark inside, so nobody looks through.
  const core = new Mesher().use(LAYER.grass, 0.7);
  core.box(-0.7, 0, -0.24, 0.7, 0.82, 0.24, '#3f5a30', 'NESWT');
  const coreShape = core.geometry();
  for (const list of byRegion(hedges, 110)) set(coreShape, look.surface, list);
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
  const blades = tuft(GRASS, 0.34, 0.3);
  const blossoms = tuft(FLOWERS, 0.34, 0.5);
  if (tier.tufts) {
    for (const list of byRegion(tufts, 60)) set(blades, leaves, list, { shadow: false, tint: ['#e8e2b0', '#dfe6ae', '#f0e8c4', '#cfd8a0'], bright: 2 });
  }
  // Short grass right around the player. The tufts move along with them, a whole field further each time.
  let lawn = null;
  if (tier.tufts) {
    const field = 13;
    const short = foliage(look, map, field / 2);
    const spots = Array.from({ length: tier.lawn }, () => ({ u: random() * field, v: random() * field, a: random() * 7, s: 0.5 + random() * 0.55, x: Infinity, z: Infinity, y: 0 }));
    const mesh = new InstancedMesh(tuft(GRASS, 0.2, 0.19), short, spots.length);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    const tones = ['#e6ebb4', '#d6e2a4', '#efe4b8', '#c8d698', '#dcdcae'];
    spots.forEach((_, i) => mesh.setColorAt(i, ink(tones[i % 5]).clone().multiplyScalar(1.5 + (i % 7) * 0.07)));
    scene.add(mesh);
    lawn = (focus) => {
      let moved = false;
      spots.forEach((p, i) => {
        const x = p.u + field * Math.round((focus.x - p.u) / field);
        const z = p.v + field * Math.round((focus.z - p.v) / field);
        if (x === p.x && z === p.z) return;
        Object.assign(p, { x, z });
        const on = meadow(x, z);
        turn.setFromAxisAngle(up, p.a);
        mesh.setMatrixAt(i, place.compose(at.set(x, on ? 0 : -9, z), turn, size.set(p.s, p.s * 0.8, p.s)));
        moved = true;
      });
      if (moved) mesh.instanceMatrix.needsUpdate = true;
    };
  }

  const petals = ['#ffffff', '#fffbe0', '#ffffff', '#f6ffe0'];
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
  return { map, lawn };
}
