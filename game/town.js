import { BufferAttribute, BufferGeometry, CanvasTexture, DataTexture, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, SRGBColorSpace } from './vendor/three.js';
import { House, PANE, Wall, buildHouse, chimney, gutter, onWall, ridge, rows, widthOf } from './houses.js';
import { LAYER } from './look.js';
import { COLS, CURB, DIRS, PLACES, ROWS, STEP, T, centre, isHouse, isRoad, placeAt, tile, tileAt } from './map.mjs';
import { glass, paper, water } from './materials.js';
import { Mesher, Panes, ink, mixed, seeded } from './mesher.js';
import { plant } from './plants.js';
import { bike } from './vehicles.js';

export const INKS = [
  ['#4a1522', '#f6b73c'],
  ['#0f3f46', '#f9b69b'],
  ['#efb32b', '#3e1018'],
  ['#1f2e78', '#ffc07f'],
  ['#b12e18', '#ffe9d2'],
  ['#24452f', '#f2d06b'],
];
export const inksOf = (group) => INKS[(group - 1) % INKS.length];

// Two steps, like a two-colour print: the first ink paints the walls, the second roofs, doors and trim.
// On plaster an ink never looks as loud as on paper, so lime and earth are mixed in.
function paints(group, random, kind) {
  const [a, b] = inksOf(group);
  const light = ink(a).getHSL({}).l > ink(b).getHSL({}).l ? a : b;
  const dark = light === a ? b : a;
  const loud = [light, mixed(light, '#f7e6c4', 0.35), mixed(dark, '#f6dfb8', 0.55), mixed(light, '#fbf3e2', 0.6), mixed(dark, '#f8ecd6', 0.72)][Math.floor(random() * 5)];
  const wall = kind === 'F' ? mixed(loud, '#fbf1dc', 0.35) : kind === 'M' ? mixed(loud, '#ece7dc', 0.3) : loud;
  const warm = ['#ffffff', '#f2d9c8', '#e8c4b0'][Math.floor(random() * 3)];
  return {
    wall, wall2: mixed(wall, '#8d7a62', 0.22), base: mixed(wall, '#b6a78f', 0.55), trim: mixed(wall, '#fbf6ea', 0.72), roof: warm,
    door: mixed(dark, '#3a2a1e', 0.12), beam: mixed('#4a3022', dark, 0.25), sill: '#c9c0b0', iron: '#1d2021',
  };
}

const SIDES = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const IRON = '#2b2f30';
const QUAY = -1.9; // Height of the river.

export function buildTown({ scene, spots, signs, look, base, tier }) {
  const chunks = new Map();
  const size = T * 6;
  const chunkOf = (x, z) => {
    const name = `${Math.floor(x / size)},${Math.floor(z / size)}`;
    if (!chunks.has(name)) chunks.set(name, { mesher: new Mesher(), panes: new Panes() });
    return chunks.get(name);
  };
  const chunkAt = (x, z) => chunkOf(x, z).mesher;
  const walls = []; // Solid boxes: [x0, z0, x1, z1, height].
  const posts = []; // Solid circles: [x, z, radius].
  const houses = []; // What a poster can paint.
  const river = [];

  /* ---------- Ground ---------- */

  const H = CURB;
  // The old town has cobbles, everything else tarmac.
  const old = (c, r) => c <= 17 && r >= 2 && r <= 14;
  const ground = seeded(11);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = tile(c, r);
      const [x, z] = centre(c, r);
      const m = chunkAt(x, z);
      const flat = (x0, z0, x1, z1, colour, y = 0) => m.face([[x + x0, y, z + z1], [x + x1, y, z + z1], [x + x1, y, z + z0], [x + x0, y, z + z0]], colour);
      if (isRoad(t)) {
        const road = DIRS.map(([dc, dr]) => isRoad(tile(c + dc, r + dr)));
        const ways = road.filter(Boolean).length;
        const cobbled = old(c, r) || t === '=';
        m.use(cobbled ? LAYER.cobble : LAYER.asphalt, 0.5);
        flat(-6, -6, 6, 6, cobbled ? '#d9d4cb' : '#e4e4e6', -STEP);
        if (!cobbled && ground() < 0.5) {
          // Patches where somebody has dug.
          const [a, b, w, d] = [(ground() - 0.5) * 5, (ground() - 0.5) * 6, 0.5 + ground() * 0.9, 0.7 + ground() * 1.6];
          flat(a - w, b - d, a + w, b + d, ground() < 0.5 ? '#b4b4b8' : '#c8c8ca', -STEP + 0.006);
        }
        const paving = (x0, z0, x1, z1) => {
          m.use(LAYER.pavers, 0.5);
          flat(x0, z0, x1, z1, old(c, r) ? '#e3d9cb' : '#d9d8d4');
        };
        const kerb = (a, b) => {
          // A granite edge from a to b, with the road on its left.
          const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
          const l = Math.hypot(dx, dz);
          const [nx, nz] = [(-dz / l) * 0.16, (dx / l) * 0.16];
          const p = ([u, v], y, o) => [x + u + nx * o, y, z + v + nz * o];
          m.use(LAYER.granite, 0.45);
          m.face([p(a, -STEP, 0), p(b, -STEP, 0), p(b, 0.014, 0.12), p(a, 0.014, 0.12)], '#a9a69f', [0.5, 0.5, 1, 1]);
          m.face([p(a, 0.014, 0.12), p(b, 0.014, 0.12), p(b, 0.014, 1.7), p(a, 0.014, 1.7)], '#efece5');
          // Dirt and water collect in the gutter.
          m.use(LAYER.concrete, 0.4);
          m.face([p(a, -STEP + 0.009, -2), p(b, -STEP + 0.009, -2), p(b, -STEP + 0.009, 0), p(a, -STEP + 0.009, 0)], '#66635d', [0.9, 0.9, 0.42, 0.42]);
        };
        if (!road[0]) { paving(-6, -6, 6, -H); kerb([6, -H], [-6, -H]); }
        if (!road[2]) { paving(-6, H, 6, 6); kerb([-6, H], [6, H]); }
        if (!road[1]) { paving(H, road[0] ? -6 : -H, 6, road[2] ? 6 : H); kerb([H, road[2] ? 6 : H], [H, road[0] ? -6 : -H]); }
        if (!road[3]) { paving(-6, road[0] ? -6 : -H, -H, road[2] ? 6 : H); kerb([-H, road[0] ? -6 : -H], [-H, road[2] ? 6 : H]); }
        for (const [a, b, n, e] of [[-1, -1, 0, 3], [1, -1, 0, 1], [1, 1, 2, 1], [-1, 1, 2, 3]]) {
          if (!road[n] || !road[e]) continue;
          // Corners of a crossing are round.
          const R = 2.4;
          const arc = Array.from({ length: 7 }, (_, i) => {
            const w = (i / 6) * (Math.PI / 2);
            return [a * (H + R - Math.sin(w) * R), b * (H + R - Math.cos(w) * R)];
          });
          const shape = [...arc, [a * 6, b * 6]];
          const turned = a * b > 0 ? shape : [...shape].reverse();
          m.use(LAYER.pavers, 0.5);
          m.face([turned.at(-1), ...turned.slice(0, -1)].map(([u, v]) => [x + u, 0, z + v]), old(c, r) ? '#e3d9cb' : '#d9d8d4');
          for (let i = 0; i < 6; i++) a * b > 0 ? kerb(arc[i + 1], arc[i]) : kerb(arc[i], arc[i + 1]);
        }
        m.use(LAYER.asphalt, 0.45);
        const paint = '#fffdf4';
        m.use(LAYER.concrete, 0.45);
        if (ways === 2 && road[0] === road[2]) {
          if (!cobbled) for (const at of [-4, 0, 4]) road[0] ? flat(-0.07, at - 1, 0.07, at + 1, paint, -STEP + 0.012) : flat(at - 1, -0.07, at + 1, 0.07, paint, -STEP + 0.012);
          // Drains at the kerb and a cover in the lane.
          m.use(LAYER.plain, 0.5, 0.7);
          if ((c * 3 + r * 5) % 4 === 0) {
            const s = (c + r) % 2 ? 1 : -1;
            for (let i = 0; i < 6; i++) road[0] ? flat(s * (H - 0.42), -0.24 + i * 0.085, s * (H - 0.42) + 0.34, -0.2 + i * 0.085, '#17191a', -STEP + 0.013) : flat(-0.24 + i * 0.085, s * (H - 0.42), -0.2 + i * 0.085, s * (H - 0.42) + 0.34, '#17191a', -STEP + 0.013);
          }
          if ((c * 5 + r * 3) % 7 === 0) {
            // A cast-iron cover: a rim, and studs in rings.
            m.cylinder(x + 1.5, z + 1.1, -STEP - 0.1, -STEP + 0.01, 0.38, 0.37, '#6a6b69', 20);
            m.cylinder(x + 1.5, z + 1.1, -STEP, -STEP + 0.014, 0.31, 0.31, '#545656', 20);
            for (let n = 0; n < 19; n++) {
              const q = n ? (n < 7 ? 0.12 : 0.24) : 0;
              const a = n * (n < 7 ? 1.0472 : 0.5236);
              m.cylinder(x + 1.5 + Math.sin(a) * q, z + 1.1 + Math.cos(a) * q, -STEP, -STEP + 0.022, 0.035, 0.03, '#7d7f7c', 4);
            }
          }
        } else if (ways > 2 && !cobbled) {
          m.use(LAYER.concrete, 0.45);
          road.forEach((open, i) => {
            if (!open) return;
            const [dc, dr] = DIRS[i];
            for (let s = -3.1; s <= 3.2; s += 1.03) dr ? flat(s - 0.26, dr * 4.9 - 0.95, s + 0.26, dr * 4.9 + 0.95, paint, -STEP + 0.012) : flat(dc * 4.9 - 0.95, s - 0.26, dc * 4.9 + 0.95, s + 0.26, paint, -STEP + 0.012);
          });
        }
        if (t === '=') {
          m.use(LAYER.stone, 0.5);
          for (const s of [-1, 1]) {
            const x0 = x + s * 5.8;
            m.box(x0 - 0.22, -0.6, z - 6, x0 + 0.22, 0.95, z + 6, '#d8cfbf', 'NESW');
            m.use(LAYER.concrete, 0.5);
            m.box(x0 - 0.3, 0.95, z - 6, x0 + 0.3, 1.1, z + 6, '#cdc6b8', 'EWTB');
            m.use(LAYER.stone, 0.5);
            walls.push([x0 - 0.22, z - 6, x0 + 0.22, z + 6, 1]);
          }
          // Low arches carry the road.
          for (const s of [-1, 1]) {
            const out = x + s * 6.02;
            const n = 10;
            for (let i = 0; i < n; i++) {
              const [a, b] = [-6 + (12 * i) / n, -6 + (12 * (i + 1)) / n];
              const arch = (v) => QUAY - 0.3 + 1.55 * Math.sqrt(Math.max(0, 1 - (v / 5.4) ** 2));
              const q = [[out, arch(a), z + a], [out, arch(b), z + b], [out, 0, z + b], [out, 0, z + a]];
              m.face(s > 0 ? q.reverse() : q, '#cfc4b2');
              // The vault under the road, in its own shadow.
              if (s > 0) for (const [p, w, v] of [[x - 6.02, x, 0.5], [x, x + 6.02, 0.5]]) m.face([[p, arch(a), z + a], [w, arch(a), z + a], [w, arch(b), z + b], [p, arch(b), z + b]], '#7d7365', v);
            }
          }
          // A ring of cut stones around each arch.
          for (const s of [-1, 1]) {
            const out = x + s * 6.06;
            const ring = (i, more) => {
              const a = Math.PI * (i / 19);
              return [out, QUAY - 0.3 + Math.sin(a) * (1.55 + more), z - Math.cos(a) * (5.4 + more)];
            };
            m.use(LAYER.granite, 0.5);
            for (let i = 0; i < 19; i++) {
              const thick = i === 9 ? 0.5 : 0.36;
              const q = [ring(i + 0.04, 0), ring(i + 0.96, 0), ring(i + 0.96, thick), ring(i + 0.04, thick)];
              m.face(s > 0 ? q.reverse() : q, ['#e2d6c0', '#cdbfa6', '#d9ccb4', '#c4b69e'][(i * 7) % 4]);
            }
            m.use(LAYER.stone, 0.5);
          }
          river.push([x, z]);
        }
      } else if (t === '~') {
        river.push([x, z]);
        m.use(LAYER.stone, 0.5);
        DIRS.forEach(([dc, dr]) => {
          const next = tile(c + dc, r + dr);
          if (next === '~' || next === '=') return;
          const e = 6;
          const low = QUAY - 0.4;
          const wall = (a, b) => m.face([[...a.slice(0, 1), low, a[1]], [b[0], low, b[1]], [b[0], 0, b[1]], [a[0], 0, a[1]]], '#bdb3a3', [0.45, 0.45, 1, 1]);
          // Coping stones along the edge.
          const box = dr ? [x - e, z + dr * e - 0.2, x + e, z + dr * e + 0.2] : [x + dc * e - 0.2, z - e, x + dc * e + 0.2, z + e];
          m.use(LAYER.granite, 0.5);
          m.box(box[0], -0.16, box[1], box[2], 0.07, box[3], '#d9d4c8');
          m.use(LAYER.stone, 0.5);
          if (dr < 0) wall([x - e, z - e], [x + e, z - e]);
          if (dr > 0) wall([x + e, z + e], [x - e, z + e]);
          if (dc < 0) wall([x - e, z + e], [x - e, z - e]);
          if (dc > 0) wall([x + e, z - e], [x + e, z + e]);
        });
      } else if (t === '.') {
        m.use(LAYER.sett, 0.5);
        flat(-6, -6, 6, 6, r > 20 ? '#d8d2c8' : '#e9e0d2');
        if (r >= 8 && r <= 14 && c < 18) {
          // Bands of pale stone divide the market square.
          m.use(LAYER.granite, 0.45);
          flat(-6, -0.2, 6, 0.2, '#e6e2da', 0.006);
          flat(-0.2, -6, 0.2, 6, '#e6e2da', 0.007);
        }
      } else if (t === 'g' || t === 't') {
        m.use(LAYER.grass, 0.5);
        flat(-6, -6, 6, 6, '#e6ecd2');
      } else {
        m.use(LAYER.concrete, 0.5);
        flat(-6, -6, 6, 6, '#a9a59c');
      }
    }
  }
  // A railing along the river, where there is no bridge.
  for (const [row, edge] of [[15, 1], [19, -1]]) {
    for (let c = 2; c < COLS - 2; c++) {
      if (isRoad(tile(c, row))) continue;
      const [x, z] = centre(c, row);
      const at = z + edge * 5.7;
      const m = chunkAt(x, z);
      m.use(LAYER.granite, 0.5);
      m.box(x - 6, 0, at - 0.25, x + 6, 0.16, at + 0.25, '#cfcac0', 'NST');
      m.use(LAYER.plain, 0.45, 0.6);
      for (const [y, rad] of [[1.05, 0.035], [0.62, 0.018], [0.34, 0.018]]) m.bar([x - 6, y, at], [x + 6, y, at], rad, IRON, 6);
      for (let p = -6; p < 6; p += 2) {
        m.lathe(x + p, at, [[0.06, 0.16], [0.06, 0.26], [0.035, 0.32], [0.035, 0.98], [0.06, 1.04], [0.05, 1.12], [0.005, 1.15]], IRON, 7);
      }
    }
  }

  /* ---------- Houses ---------- */

  const nearestGroup = (x, z) => 1 + spots.reduce((best, s, i) => (Math.hypot(s.x - x, s.z - z) < Math.hypot(spots[best].x - x, spots[best].z - z) ? i : best), 0);
  const blooms = [];
  function house(c, r, draw, { kind = '', made = {}, colours = {} } = {}) {
    const [x, z] = centre(c, r);
    const { mesher, panes } = chunkOf(x, z);
    const group = nearestGroup(x, z);
    const random = seeded(c * 97 + r * 131);
    const roof = random() < 0.82 ? LAYER.tiles : LAYER.slate;
    const h = new House(mesher, panes, { ...paints(group, random, kind), ...colours }, { roof: [roof, 0.5, 0], ...made });
    h.blooms = blooms;
    draw(h, x, z);
    houses.push({ group, h, x, z, done: 0 });
  }
  const signed = new Map();
  for (const { sign } of Object.values(PLACES)) if (sign) signed.set(`${sign.c},${sign.r}`, [...(signed.get(`${sign.c},${sign.r}`) ?? []), sign.side]);

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = tile(c, r);
      if (!'FAM'.includes(t)) continue;
      const pick = (c * 13 + r * 29) % 10;
      const made = {};
      if (t === 'A' && pick < 3) Object.assign(made, { wall: [LAYER.brick, 0.5, 0] });
      if (t === 'A' && pick >= 3) Object.assign(made, { base: [LAYER.stone, 0.5, 0] });
      if (t === 'M') Object.assign(made, { wall: [pick < 5 ? LAYER.concrete : LAYER.stucco, 0.5, 0] });
      const colours = made.wall?.[0] === LAYER.brick ? { wall: ['#ffffff', '#ffe0cc', '#e9d6cc'][pick % 3], wall2: '#d8bfae' } : {};
      house(c, r, (h, x, z) => {
        const open = Object.keys(SIDES).filter((side) => !isHouse(tile(c + SIDES[side][0], r + SIDES[side][1])));
        const { rect, height } = buildHouse(h, t, [x, z], { open, signed: new Set(signed.get(`${c},${r}`) ?? []), seed: c * 7919 + r * 104729 });
        walls.push([...rect, height]);
      }, { kind: t, made, colours });
    }
  }

  /* ---------- Landmarks ---------- */

  const clock = (h, side, rect, u, v, r) => {
    const w = new Wall(h, side, rect, Math.random);
    w.slab(u - r - 0.15, v - r - 0.15, u + r + 0.15, v + r + 0.15, 0, 0.12, 'trim');
    const p = (a, b) => w.at(u + a * r, v + b * r, 0.14);
    h.pane([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], [2 * r, 2 * r], 5, 0.5, 'trim');
  };
  const cornice = (h, rect, y, out, tall, role = 'trim') => {
    for (const side of 'NESW') new Wall(h, side, rect, Math.random).slab(-out, y, widthOf(side, rect) + out, y + tall, 0, out, role);
  };
  const gable = (h, rect, y, peak, over, wall = 'wall') => {
    // A long roof with its ridge from west to east.
    const z = (rect[1] + rect[3]) / 2;
    const [x0, x1] = [rect[0] - over, rect[2] + over];
    h.face([[x0, y - 0.1, rect[3] + over], [x1, y - 0.1, rect[3] + over], [x1, peak, z], [x0, peak, z]], 'roof');
    h.face([[x1, y - 0.1, rect[1] - over], [x0, y - 0.1, rect[1] - over], [x0, peak, z], [x1, peak, z]], 'roof');
    for (const e of [rect[3] + over, rect[1] - over]) gutter(h, [x0, y - 0.12, e], [x1, y - 0.12, e]);
    ridge(h, [x0, peak, z], [x1, peak, z]);
    h.face([[rect[2], y, rect[3]], [rect[2], y, rect[1]], [rect[2], peak - 0.15, z]], wall);
    h.face([[rect[0], y, rect[1]], [rect[0], y, rect[3]], [rect[0], peak - 0.15, z]], wall);
  };
  const spire = (h, x, z, y, peak, r, n) => {
    h.cylinder(x, z, y, y + (peak - y) * 0.12, r, r * 0.72, 'roof', n, false);
    h.cylinder(x, z, y - 0.01, y, 0, r, 'trim', n, false); // Seen from below.
    h.cylinder(x, z, y + (peak - y) * 0.12, peak, r * 0.72, 0, 'roof', n);
    h.use(LAYER.plain, 0.25, 0.9);
    h.lathe(x, z, [[0.06, peak - 0.2], [0.05, peak + 0.5], [0.24, peak + 0.75], [0.05, peak + 1], [0.02, peak + 2.1]], '#c9a445', 8);
  };
  const brick = { wall: [LAYER.brick, 0.5, 0], wall2: [LAYER.brick, 0.5, 0], base: [LAYER.stone, 0.5, 0], trim: [LAYER.concrete, 0.45, 0] };
  const redBrick = { wall: '#ffeadb', wall2: '#e8cfc0', trim: '#ddd0b8' };
  const stone = { wall: [LAYER.stone, 0.5, 0], wall2: [LAYER.stone, 0.5, 0], base: [LAYER.stone, 0.5, 0], trim: [LAYER.concrete, 0.45, 0] };

  // Station: a long hall with a clock tower, and a train behind it.
  house(5, 3, (h) => {
    const rect = [3.3 * T, 3.35 * T, 8.7 * T, 3.9 * T];
    const random = seeded(5);
    walls.push([...rect, 8], [3 * T, 3 * T, 9 * T, 3.3 * T, 4]);
    for (const side of 'NESW') {
      const w = rows(h, side, rect, random, { to: 7, levels: [1], gap: 3.1, size: [1.9, 3.5], kind: PANE.arch });
      w.slab(0, 0, w.width, 0.8, 0, 0.1, 'base', 'FT');
      for (let u = 0; u <= w.width; u += 3.1) w.slab(u - 0.18, 0.8, u + 0.18, 6.6, 0, 0.12, 'wall2', 'FLR');
    }
    cornice(h, rect, 6.6, 0.3, 0.35);
    gable(h, rect, 7, 10.2, 0.6);
    const tower = [5.6 * T, 3.45 * T, 6.15 * T, 4.0 * T];
    walls.push([...tower, 16]);
    for (const side of 'NESW') {
      const doors = side === 'S' ? [[2, 4.6, 3.4]] : [];
      const w = new Wall(h, side, tower, random);
      if (doors.length) {
        w.storey(0, 5, [[2, 0, 4.6, 3.4, { kind: null, depth: 0.01, floor: false }]], 'wall2');
        w.door(2, 4.6, 3.4, { steps: 2 });
        w.surround(2, 0, 4.6, 3.4, 0.25, 0.14);
      } else w.storey(0, 5, [], 'wall2');
      w.storey(5, 9, [[2.6, 6, 4, 8.4, { kind: PANE.arch }]], 'wall2');
      w.storey(9, 15, [], 'wall2');
      clock(h, side, tower, w.width / 2, 12.2, 1.35);
      for (const u of [0, w.width - 0.5]) w.slab(u, 0, u + 0.5, 14.6, 0, 0.12, 'trim', 'FLR');
    }
    cornice(h, tower, 14.6, 0.35, 0.5);
    cornice(h, tower, 9, 0.14, 0.25);
    spire(h, (tower[0] + tower[2]) / 2, (tower[1] + tower[3]) / 2, 15.05, 20.5, 5.1, 4);
    for (let car = 0; car < 4; car++) {
      const a = 3.05 * T + car * 17.6;
      const [z0, z1] = [3.03 * T, 3.27 * T];
      h.use(LAYER.plain, 0.22, 0.35);
      h.box(a, 1.0, z0, a + 17.2, 3.4, z1, car ? '#dfe2e2' : '#a5261a', 'NESW');
      h.box(a, 1.0, z1, a + 17.2, 1.45, z1 + 0.01, '#a5261a', 'S');
      h.extrude([[z1, 3.4], [z1 - 0.35, 3.85], [z0 + 0.35, 3.85], [z0, 3.4]].map(([q, y]) => [q, y]), a, a + 17.2, '#8f9494');
      h.pane([[a + 0.6, 1.9, z1 + 0.02], [a + 16.6, 1.9, z1 + 0.02], [a + 16.6, 2.9, z1 + 0.02], [a + 0.6, 2.9, z1 + 0.02]], [16, 1], PANE.shop, 0.3, '#33393b');
      h.use(LAYER.plain, 0.6, 0.5);
      for (const q of [2.5, 4.5, 12.7, 14.7]) h.extrude(Array.from({ length: 12 }, (_, i) => [(z0 + z1) / 2 + Math.cos(i * 0.5236) * 0.45, 0.45 + Math.sin(i * 0.5236) * 0.45]), a + q - 0.1, a + q + 0.1, '#2c2e2f');
      h.box(a + 0.2, 0.55, z0 + 0.3, a + 17, 1, z1 - 0.3, '#2c2f30', 'NS');
    }
  }, { made: brick, colours: redBrick });

  // Town hall: arcade, stepped gable and a tall tower.
  house(13, 9, (h, x) => {
    const rect = [11.1 * T, 9.1 * T, 15.9 * T, 9.95 * T];
    const random = seeded(9);
    walls.push([...rect, 12]);
    for (const side of 'NESW') {
      const front = side === 'S';
      const mid = widthOf(side, rect) / 2;
      const w = rows(h, side, rect, random, { to: 4, levels: [0.35], gap: front ? 3.1 : 2.8, size: [front ? 2.2 : 1.5, 2.7], kind: PANE.arch, role: 'base', doors: front ? [[mid - 1.2, mid + 1.2, 3.1]] : [], trim: false });
      rows(h, side, rect, random, { from: 4, to: 11, levels: [4.9, 8.1], gap: 2.6, size: [1.3, 2], kind: PANE.home });
      for (const [a, out, tall] of [[3.7, 0.22, 0.3], [7.4, 0.12, 0.2], [10.5, 0.4, 0.5]]) w.slab(-0.1, a, w.width + 0.1, a + tall, 0, out, 'trim');
      // Pilasters at the corners and between every second pair of windows.
      const many = Math.floor((w.width - 1) / 2.6);
      const first = (w.width - (many - 1) * 2.6) / 2;
      const between = Array.from({ length: Math.ceil(many / 2) - 1 }, (_, n) => first + (n * 2 + 1.5) * 2.6).filter((u) => u < w.width - 1.5);
      for (const u of [0.2, ...between, w.width - 0.2]) w.slab(u - 0.2, 4, u + 0.2, 10.5, 0, 0.14, 'trim', 'FLR');
    }
    const z1 = rect[3];
    for (let step = 0; step < 6; step++) {
      const [a, b, y] = [x - 8 + step * 1.3, x + 8 - step * 1.3, 11 + step * 1.25];
      h.box(a, y, z1 - 0.9, b, y + 1.25, z1, 'wall2');
      for (const q of [a, b - 1.3]) h.box(q - 0.08, y + 1.25, z1 - 1, q + 1.38, y + 1.4, z1 + 0.08, 'trim', 'NESWTB');
      if (step < 4) {
        const w = new Wall(h, 'S', [x - 8, 0, x + 8, z1], random);
        for (let u = 8 - (3 - step) * 1.5; u <= 8 + (3 - step) * 1.5 + 0.01; u += 1.5) {
          w.slab(u - 0.5, y + 0.15, u + 0.5, y + 1.15, 0, 0.07, 'trim', 'FTBLR');
          h.pane([w.at(u - 0.4, y + 0.22, 0.08), w.at(u + 0.4, y + 0.22, 0.08), w.at(u + 0.4, y + 1.08, 0.08), w.at(u - 0.4, y + 1.08, 0.08)], [0.8, 0.86], PANE.arch, random());
        }
      }
    }
    const o = 0.3;
    const top = 9.5 * T;
    h.face([[rect[0] - o, 10.9, rect[3] - 1], [rect[2] + o, 10.9, rect[3] - 1], [rect[2] - 4, 16, top], [rect[0] + 4, 16, top]], 'roof');
    h.face([[rect[2] + o, 10.9, rect[1] - o], [rect[0] - o, 10.9, rect[1] - o], [rect[0] + 4, 16, top], [rect[2] - 4, 16, top]], 'roof');
    h.face([[rect[2] + o, 10.9, rect[3] - 1], [rect[2] + o, 10.9, rect[1] - o], [rect[2] - 4, 16, top]], 'roof');
    h.face([[rect[0] - o, 10.9, rect[1] - o], [rect[0] - o, 10.9, rect[3] - 1], [rect[0] + 4, 16, top]], 'roof');
    for (const q of [-18, -11, 11, 18]) chimney(h, x + q, top + 1.5, 13, 17);
    const tower = [x - 2.2, 9.3 * T, x + 2.2, 9.3 * T + 4.4];
    for (const side of 'NESW') {
      const w = new Wall(h, side, tower, random);
      w.storey(11, 19.4, [[1.6, 16.4, 2.8, 18.6, { kind: PANE.arch }]], 'wall');
      w.storey(19.4, 24, [], 'wall');
      for (const u of [0, w.width - 0.4]) w.slab(u, 11, u + 0.4, 23.6, 0, 0.1, 'trim', 'FLR');
      clock(h, side, tower, 2.2, 21.4, 1.35);
    }
    cornice(h, tower, 19.3, 0.16, 0.25);
    cornice(h, tower, 23.6, 0.35, 0.5);
    spire(h, x, 9.3 * T + 2.2, 24.05, 34, 3.5, 8);
  }, { made: { ...brick, base: [LAYER.stone, 0.5, 0] }, colours: { ...redBrick, base: '#e2d6c0' } });

  // Church: nave, buttresses and a green spire.
  house(20, 10, (h) => {
    const rect = [19.9 * T, 10.2 * T, 22.9 * T, 11.8 * T];
    const z = 11 * T;
    walls.push([...rect, 12], [19 * T, 10.45 * T, 19.9 * T, 11.55 * T, 30]);
    for (const side of 'NS') {
      const w = rows(h, side, rect, seeded(3), { to: 9, levels: [2], gap: 4, size: [1.7, 5.4], kind: PANE.arch });
      for (let u = 0.3; u < w.width; u += 4) {
        w.slab(u - 0.35, 0, u + 0.35, 4.2, 0, 1.1, 'wall2', 'FLR');
        w.slab(u - 0.35, 4.2, u + 0.35, 7.2, 0, 0.6, 'wall2', 'FTLR');
        w.slab(u - 0.42, 4.2, u + 0.42, 4.35, 0, 1.2, 'trim', 'FTLR');
      }
    }
    new Wall(h, 'E', rect, seeded(1)).storey(0, 9, [[8, 2, 11.2, 8, { kind: PANE.arch }]], 'wall');
    cornice(h, rect, 8.5, 0.3, 0.4);
    gable(h, rect, 9, 17.4, 0.45);
    const tower = [19.05 * T, 10.5 * T, 20 * T, 11.5 * T];
    for (const side of 'NESW') {
      const w = new Wall(h, side, tower, seeded(4));
      const m = w.width / 2;
      if (side === 'W') {
        w.storey(0, 8, [[m - 1.5, 0, m + 1.5, 4.2, { kind: null, depth: 0.01, floor: false }]], 'wall2');
        w.door(m - 1.5, m + 1.5, 4.2, { steps: 3 });
        w.surround(m - 1.5, 0, m + 1.5, 4.2, 0.4, 0.25);
      } else w.storey(0, 8, [], 'wall2');
      w.storey(8, 17, [[m - 0.8, 10, m + 0.8, 14, { kind: PANE.arch }]], 'wall2');
      w.storey(17, 24, [[m - 2.2, 18.6, m - 0.6, 22.4, { kind: PANE.arch, depth: 0.5 }], [m + 0.6, 18.6, m + 2.2, 22.4, { kind: PANE.arch, depth: 0.5 }]], 'wall2');
      for (const u of [0, w.width - 0.9]) {
        w.slab(u, 0, u + 0.9, 16.6, 0, 0.45, 'wall2', 'FTLR');
        w.slab(u, 16.6, u + 0.9, 23.4, 0, 0.2, 'wall2', 'FTLR');
      }
      if (side === 'W') clock(h, side, tower, m, 15.6, 1.1);
    }
    for (const y of [8, 17, 23.5]) cornice(h, tower, y, 0.5, 0.35);
    spire(h, 19.52 * T, z, 23.8, 44, 7.6, 8);
  }, { made: { ...stone, roof: [LAYER.slate, 0.5, 0] }, colours: { wall: '#f0e2c8', wall2: '#e6d6ba', trim: '#d8cbb0', roof: '#a9c9b4' } });

  // The printing works: saw-tooth roof and a brick chimney.
  house(29, 22, (h) => {
    const rect = [27.05 * T, 22.05 * T, 31.95 * T, 23.9 * T];
    walls.push([...rect, 7]);
    for (const side of 'NESW') {
      const w = rows(h, side, rect, seeded(8), { to: 6, levels: [1.2], gap: 3.6, size: [2.5, 3], kind: PANE.office, doors: side === 'N' ? [[27, 31, 3.9]] : [], trim: false });
      w.slab(0, 5.6, w.width, 6, 0, 0.16, 'trim', 'FTB');
      for (let u = 0.9; u < w.width; u += 3.6) if (side !== 'N' || u < 26.5 || u > 31.5) w.slab(u - 0.2, 0, u + 0.2, 5.6, 0, 0.14, 'wall2', 'FLR');
    }
    for (let x = rect[0]; x < rect[2] - 1; x += 9.8) {
      const e = Math.min(x + 9.8, rect[2]);
      for (let z = rect[1]; z < rect[3] - 1; z += 5.55) h.pane([[x, 6, z], [x, 6, z + 5.55], [x, 9.4, z + 5.55], [x, 9.4, z]], [5.55, 3.4], PANE.shop, (z * 0.13) % 1, '#3a3f40');
      h.face([[x, 9.6, rect[3]], [e, 6, rect[3]], [e, 6, rect[1]], [x, 9.6, rect[1]]], 'roof');
      h.face([[x, 6, rect[3]], [e, 6, rect[3]], [x, 9.6, rect[3]]], 'wall');
      h.face([[e, 6, rect[1]], [x, 6, rect[1]], [x, 9.6, rect[1]]], 'wall');
    }
    h.use(LAYER.brick, 0.5);
    h.cylinder(31.4 * T, 23.4 * T, 0, 21, 1.5, 1, '#e8cfc4', 14);
    h.use(LAYER.concrete, 0.5);
    h.cylinder(31.4 * T, 23.4 * T, 20.4, 21.1, 1.15, 1.2, '#b5aca0', 14);
  }, { made: brick, colours: redBrick });

  // Brandner's tower is the one building that has always had its own look: black glass.
  {
    const rect = [26.08 * T, 7.05 * T, 27 * T, 7.95 * T];
    const { mesher: m, panes } = chunkOf(26.5 * T, 7.5 * T);
    walls.push([...rect, 38]);
    const random = seeded(6);
    const h = new House(m, panes, {});
    m.use(LAYER.plain, 0.3, 0.6);
    m.box(rect[0] + 0.05, 0, rect[1] + 0.05, rect[2] - 0.05, 38.4, rect[3] - 0.05, '#1b1f21');
    for (const side of 'NESW') {
      const w = new Wall(h, side, rect, random);
      const n = 7;
      const step = w.width / n;
      for (let y = 0.3; y < 37; y += 3.15) {
        for (let i = 0; i < n; i++) {
          const [a, b] = [i * step, (i + 1) * step];
          h.pane([w.at(a, y, 0.02), w.at(b, y, 0.02), w.at(b, y + 2.95, 0.02), w.at(a, y + 2.95, 0.02)], [step, 2.95], PANE.office, random(), '#15181a');
        }
        h.use(LAYER.plain, 0.25, 0.8);
        w.slab(0, y + 2.9, w.width, y + 3.2, 0, 0.14, '#2a2f32', 'FTB');
      }
      h.use(LAYER.plain, 0.25, 0.8);
      for (let i = 0; i <= n; i++) w.slab(i * step - 0.05, 0, i * step + 0.05, 38.4, 0, 0.2, '#33393c', 'FLR');
    }
  }

  /* ---------- Kiosk, fountain, market, café ---------- */

  {
    const { x, z } = placeAt('kiosk');
    const { mesher: m, panes } = chunkOf(x, z);
    const back = z - 2.4;
    m.use(LAYER.planks, 0.35);
    m.box(x - 1.9, 0, back - 1.2, x + 1.9, 2.7, back + 1, '#9c2b1a', 'NEW');
    m.box(x - 1.9, 0, back - 1.2, x + 1.9, 1, back + 1, '#9c2b1a', 'S');
    m.box(x - 1.9, 2.25, back - 1.2, x + 1.9, 2.7, back + 1, '#9c2b1a', 'S');
    m.box(x - 1.9, 1, back + 0.9, x - 1.6, 2.25, back + 1, '#9c2b1a', 'ESW');
    m.box(x + 1.6, 1, back + 0.9, x + 1.9, 2.25, back + 1, '#9c2b1a', 'ESW');
    panes.face([[x - 1.6, 1, back + 0.85], [x + 1.6, 1, back + 0.85], [x + 1.6, 2.25, back + 0.85], [x - 1.6, 2.25, back + 0.85]], '#d8d0be', [3.2, 1.25], PANE.shop, 0.42);
    // Windows to both sides, a shutter and crates at the back.
    for (const s of [-1, 1]) {
      const e = x + s * 1.92;
      const q = [[e, 1.1, back + s * 0.7], [e, 1.1, back - s * 0.9], [e, 2.2, back - s * 0.9], [e, 2.2, back + s * 0.7]];
      panes.face(q, '#d8d0be', [1.6, 1.1], PANE.shop, 0.3 + s * 0.1);
    }
    m.use(LAYER.plain, 0.4, 0.5);
    for (let i = 0; i < 12; i++) m.box(x - 0.9, 0.2 + i * 0.16, back - 1.235, x + 0.9, 0.34 + i * 0.16, back - 1.2, '#8f9490', 'NTB');
    m.use(LAYER.planks, 0.5);
    for (const [q, w, y] of [[-1.5, 0.3, 0], [-1.45, 0.25, 0.36], [1.5, 0.3, 0]]) m.box(x + q - w, y, back - 1.75, x + q + w, y + 0.34, back - 1.3, '#b99a68', 'NESWT');
    m.use(LAYER.planks, 0.3);
    m.box(x - 1.95, 0.95, back + 1, x + 1.95, 1.05, back + 1.5, '#d9c3a0', 'NESWTB');
    m.use(LAYER.plain, 0.5);
    m.box(x - 2.3, 2.7, back - 1.6, x + 2.3, 2.95, back + 2, '#cf9420', 'NESWTB');
    // Papers and magazines.
    const r = seeded(31);
    for (let i = 0; i < 14; i++) {
      const u = x - 1.75 + i * 0.25;
      m.face([[u, 0.28, back + 1.16], [u + 0.21, 0.28, back + 1.16], [u + 0.21, 0.62, back + 1.03], [u, 0.62, back + 1.03]], ['#dcd6c8', '#b12e18', '#1f2e78', '#efb32b', '#e9e4da', '#24452f'][Math.floor(r() * 6)]);
    }
    // Sweets in jars, and papers in piles.
    for (let i = 0; i < 11; i++) {
      const u = x - 1.6 + i * 0.3;
      if (i % 4 === 3) {
        for (let n = 0; n < 4; n++) m.box(u - 0.13 + r() * 0.02, 1.05 + n * 0.025, back + 1.1 + r() * 0.03, u + 0.11 + r() * 0.02, 1.075 + n * 0.025, back + 1.4, n % 2 ? '#dcd8cc' : '#c9c5b8', 'NESWT');
        m.box(u - 0.1, 1.151, back + 1.14, u + 0.08, 1.153, back + 1.2, '#8a2a20', 'T');
      } else {
        m.lathe(u, back + 1.24, [[0.07, 1.05], [0.085, 1.07], [0.085, 1.2], [0.06, 1.23]], ['#a8422e', '#c79a3a', '#6f8f5a', '#a5536f', '#8a5a34'][i % 5], 12);
        m.lathe(u, back + 1.24, [[0.07, 1.23], [0.07, 1.26], [0.002, 1.265]], '#4a4e50', 12);
      }
    }
    walls.push([x - 1.9, back - 1.2, x + 1.9, back + 1.4, 3]);

    const [fx, fz] = [13.5 * T, 11.4 * T];
    const f = chunkAt(fx, fz);
    f.use(LAYER.plain, 0.72);
    const pale = '#b9b1a2';
    f.lathe(fx, fz, [[3.5, 0], [3.5, 0.16], [3.2, 0.2], [3.12, 0.62], [3.32, 0.72], [3.32, 0.84], [2.9, 0.84], [2.86, 0.3]], pale, 32);
    f.lathe(fx, fz, [[0.75, 0.3], [0.7, 0.7], [0.36, 0.95], [0.3, 1.6], [0.5, 1.9], [1.45, 2.25], [1.5, 2.36], [1.36, 2.36], [0.4, 2.2]], pale, 24);
    f.lathe(fx, fz, [[0.32, 2.2], [0.2, 2.6], [0.16, 3.1], [0.4, 3.35], [0.66, 3.5], [0.6, 3.56], [0.1, 3.5]], pale, 18);
    f.use(LAYER.plain, 0.1);
    f.cylinder(fx, fz, 0, 0.62, 2.9, 2.9, '#4d7076', 28);
    f.cylinder(fx, fz, 2.2, 2.31, 1.36, 1.36, '#3c5a5c', 24);
    posts.push([fx, fz, 3.5]);

    const stalls = [[11, 12.5], [11, 13.4], [12.2, 13.5], [14.8, 13.5], [16, 13.4], [16, 12.5]];
    stalls.forEach(([c, r0], i) => {
      const [sx, sz] = [c * T, r0 * T];
      const s = chunkAt(sx, sz);
      const colour = INKS[i % 6];
      const q = seeded(60 + i);
      s.use(LAYER.planks, 0.5);
      s.box(sx - 1.6, 0.8, sz - 0.8, sx + 1.6, 0.9, sz + 0.8, '#b58d62', 'NESWTB');
      for (const e of [-0.78, 0.78]) s.box(sx - 1.55, 0.12, sz + e - 0.02, sx + 1.55, 0.8, sz + e + 0.02, '#8a6a4a', 'NS');
      for (let n = 0; n < 6; n++) {
        const [a, b] = [sx - 1.5 + (n % 3) * 1.02, sz - 0.68 + Math.floor(n / 3) * 0.7];
        s.use(LAYER.planks, 0.5);
        s.box(a, 0.9, b, a + 0.94, 1.06, b + 0.62, '#9c7a52', 'NESW');
        const fruit = ['#b3261c', '#d98a1f', '#6f9a32', '#d9b62c', '#7a2c4a', '#c9562a'][(n + i * 2) % 6];
        s.use(LAYER.plain, 0.35);
        for (let k = 0; k < 15; k++) {
          const [u, v, rad] = [a + 0.12 + (k % 5) * 0.175 + q() * 0.03, b + 0.13 + Math.floor(k / 5) * 0.18 + q() * 0.03, 0.085 + q() * 0.02];
          s.lathe(u, v, [[rad * 0.7, 1], [rad, 1.05], [rad * 0.7, 1.11], [0.002, 1.135]], q() < 0.2 ? mixed(fruit, '#e0c060', 0.4) : fruit, 6);
        }
      }
      s.use(LAYER.plain, 0.5, 0.5);
      for (const [a, b] of [[-1.6, -1], [1.6, -1], [-1.6, 1], [1.6, 1]]) s.bar([sx + a, 0, sz + b], [sx + a, 2.4, sz + b], 0.03, '#8b8f8e', 6);
      s.use(LAYER.plain, 0.85);
      for (let n = 0; n < 8; n++) {
        const [a, b] = [sx - 1.9 + n * 0.475, sx - 1.425 + n * 0.475];
        const shade = mixed(n % 2 ? colour[1] : colour[0], '#8a7a66', 0.15);
        for (const e of [1, -1]) {
          const roof = [[a, 2.3, sz + e * 1.35], [b, 2.3, sz + e * 1.35], [b, 2.9, sz], [a, 2.9, sz]];
          s.face(e > 0 ? roof : [...roof].reverse(), shade);
          s.face(e > 0 ? [...roof].reverse() : roof, shade, 0.5);
          const edge = [[a, 2.06, sz + e * 1.36], [b, 2.06, sz + e * 1.36], [b, 2.3, sz + e * 1.35], [a, 2.3, sz + e * 1.35]];
          s.face(e > 0 ? edge : [...edge].reverse(), shade);
          s.face(e > 0 ? [...edge].reverse() : edge, shade, 0.5);
        }
      }
      walls.push([sx - 1.7, sz - 1, sx + 1.7, sz + 1, 1]);
    });

    for (const [c, r0] of [[10.35, 10.8], [10.35, 11.35], [10.75, 11.1], [10.75, 11.7]]) parasol(c * T, r0 * T, '#a3291a');
  }
  function parasol(tx, tz, main) {
    {
      const s = chunkAt(tx, tz);
      s.use(LAYER.plain, 0.4, 0.6);
      s.lathe(tx, tz, [[0.26, 0], [0.26, 0.03], [0.03, 0.08], [0.03, 0.72]], IRON, 10);
      s.use(LAYER.planks, 0.35);
      s.cylinder(tx, tz, 0.72, 0.76, 0.42, 0.42, '#caa777', 18);
      s.use(LAYER.plain, 0.3);
      for (const a of [0.6, 2.9]) s.lathe(tx + Math.sin(a) * 0.2, tz + Math.cos(a) * 0.2, [[0.07, 0.76], [0.07, 0.77], [0.03, 0.775], [0.045, 0.85], [0.04, 0.85], [0.002, 0.83]], '#efece4', 10);
      s.use(LAYER.planks, 0.45);
      s.bar([tx, 0.76, tz], [tx, 2.5, tz], 0.025, '#b08a5c', 6);
      s.use(LAYER.plain, 0.85);
      for (let n = 0; n < 8; n++) {
        const at = (k, rad, y) => [tx + Math.sin((k / 8) * 2 * Math.PI) * rad, y, tz + Math.cos((k / 8) * 2 * Math.PI) * rad];
        const q = [at(n, 1.55, 2.12), at(n + 1, 1.55, 2.12), at(n + 0.5, 0, 2.62)];
        const cloth = n % 2 ? main : '#e3dccb';
        s.face(q, cloth);
        s.face([...q].reverse(), cloth, 0.55);
        const skirt = [at(n, 1.56, 1.96), at(n + 1, 1.56, 1.96), at(n + 1, 1.55, 2.12), at(n, 1.55, 2.12)];
        s.face(skirt, cloth);
        s.face([...skirt].reverse(), cloth, 0.55);
      }
      for (const a of [0.5, 2.6, 4.7]) chair(s, tx + Math.sin(a) * 0.8, tz + Math.cos(a) * 0.8, a + Math.PI);
      posts.push([tx, tz, 0.9]);
    }
  }
  function chair(m, x, z, yaw) {
    const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
    const p = (a, y, b) => [x + a * c + b * s, y, z - a * s + b * c];
    m.use(LAYER.plain, 0.35, 0.5);
    for (const [a, b] of [[-0.2, 0.2], [0.2, 0.2]]) m.bar(p(a, 0, b * 1.15), p(a, 0.45, b), 0.014, IRON, 5);
    for (const a of [-0.2, 0.2]) {
      m.bar(p(a, 0, -0.26), p(a, 0.45, -0.18), 0.014, IRON, 5);
      m.bar(p(a, 0.45, -0.18), p(a, 0.9, -0.26), 0.014, IRON, 5);
    }
    m.use(LAYER.plain, 0.42);
    for (let i = 0; i < 4; i++) {
      const b = -0.18 + i * 0.105;
      m.face([p(-0.21, 0.46, b + 0.09), p(0.21, 0.46, b + 0.09), p(0.21, 0.46, b), p(-0.21, 0.46, b)], '#8a6238');
    }
    for (const y of [0.62, 0.74, 0.86]) for (const e of [1, -1]) {
      const q = [p(-0.21, y - 0.04, -0.21 - (y - 0.5) * 0.17), p(0.21, y - 0.04, -0.21 - (y - 0.5) * 0.17), p(0.21, y + 0.04, -0.22 - (y - 0.5) * 0.17), p(-0.21, y + 0.04, -0.22 - (y - 0.5) * 0.17)];
      m.face(e > 0 ? q : q.reverse(), '#8a6238');
    }
  }

  /* ---------- Small things along the way ---------- */

  const hedges = [];
  const tufts = [];
  const flowerSpots = [];
  const taken = [];
  const named = Object.keys(PLACES).map(placeAt);
  const free = (x, z, gap = 1.6) =>
    [...spots, ...named].every((s) => Math.hypot(s.x - x, s.z - z) > 3.4) && posts.every(([a, b, r]) => Math.hypot(a - x, b - z) > r + gap) && walls.every(([a, b, d, e]) => x < a - 1.2 || x > d + 1.2 || z < b - 1.2 || z > e + 1.2);
  // Ways run through the middle of every tile. Whatever stands on a square is moved clear of them.
  const aside = (x, z, gap = 2.6) =>
    [x, z].map((v) => {
      const middle = (Math.floor(v / T) + 0.5) * T;
      return Math.abs(v - middle) < gap ? middle + (v < middle ? -gap : gap) : v;
    });
  const random = seeded(77);
  const bench = (x, z, yaw) => {
    const m = chunkAt(x, z);
    const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
    const p = (a, y, b) => [x + a * c + b * s, y, z - a * s + b * c];
    const plank = (a0, y0, b0, y1, b1, thick) => {
      const q = [p(-a0, y0, b0), p(a0, y0, b0), p(a0, y1, b1), p(-a0, y1, b1)];
      m.face(q, '#875c33');
      const [dy, db] = [y1 - y0, b1 - b0];
      const l = Math.hypot(dy, db);
      const back = ([a, y, b]) => [a - s * (dy / l) * thick, y + (db / l) * thick, b - c * (dy / l) * thick];
      m.face([...q].reverse().map(back), '#875c33', 0.7);
      m.face([back(q[0]), back(q[1]), q[1], q[0]], '#875c33', 0.85);
      m.face([q[3], q[2], back(q[2]), back(q[3])], '#875c33');
    };
    m.use(LAYER.plain, 0.42);
    for (let i = 0; i < 4; i++) plank(0.9, 0.45, 0.22 - i * 0.115, 0.45, 0.12 - i * 0.115, 0.035);
    for (let i = 0; i < 3; i++) plank(0.9, 0.56 + i * 0.13, -0.25 - i * 0.035, 0.66 + i * 0.13, -0.28 - i * 0.035, 0.03);
    m.use(LAYER.plain, 0.45, 0.6);
    for (const a of [-0.7, 0.7]) {
      m.bar(p(a, 0, 0.24), p(a, 0.43, 0.18), 0.025, IRON, 6);
      m.bar(p(a, 0, -0.3), p(a, 0.43, -0.2), 0.025, IRON, 6);
      m.bar(p(a, 0.42, 0.2), p(a, 0.42, -0.24), 0.022, IRON, 6);
      m.bar(p(a, 0.42, -0.24), p(a, 0.93, -0.38), 0.022, IRON, 6);
    }
    posts.push([x, z, 0.6]);
  };
  const planter = (x, z) => {
    const m = chunkAt(x, z);
    m.use(LAYER.plain, 0.8);
    m.lathe(x, z, [[0.58, 0.46], [0.69, 0.5], [0.71, 0.53], [0.71, 0.6], [0.69, 0.63], [0.6, 0.63], [0.55, 0.5]], '#8f6a52', 16);
    m.lathe(x, z, [[0.56, 0.1], [0.575, 0.1], [0.59, 0.15], [0.575, 0.15]], '#4c4a47', 16);
    m.use(LAYER.bark, 0.5);
    m.cylinder(x, z, 0, 0.54, 0.5, 0.63, '#8a7560', 16);
    const a = random();
    for (let n = 0; n < 7; n++) flowerSpots.push({ x: x + Math.sin(n * 2.4) * 0.09 * n ** 0.9, z: z + Math.cos(n * 2.4) * 0.09 * n ** 0.9, y: 0.5, s: 0.85 + random() * 0.4, a: n + a });
    posts.push([x, z, 0.8]);
  };
  const bin = (x, z) => {
    const m = chunkAt(x, z);
    m.use(LAYER.plain, 0.45, 0.3);
    m.lathe(x, z, [[0.2, 0.12], [0.24, 0.16], [0.26, 0.82], [0.3, 0.86], [0.3, 0.92], [0.2, 0.92]], '#3d4a40', 12);
    m.cylinder(x, z, 0, 0.14, 0.16, 0.12, IRON, 10, false);
    m.lathe(x, z, [[0.3, 1.1], [0.28, 1.16], [0.02, 1.24]], '#3d4a40', 12);
    for (const a of [0, 2.1, 4.2]) m.bar([x + Math.sin(a) * 0.27, 0.9, z + Math.cos(a) * 0.27], [x + Math.sin(a) * 0.27, 1.12, z + Math.cos(a) * 0.27], 0.015, IRON, 4);
    posts.push([x, z, 0.32]);
  };
  const bollard = (x, z) => {
    const m = chunkAt(x, z);
    m.use(LAYER.plain, 0.42, 0.5);
    m.lathe(x, z, [[0.1, 0], [0.1, 0.12], [0.065, 0.18], [0.06, 0.74], [0.085, 0.78], [0.085, 0.84], [0.04, 0.93], [0.002, 0.95]], IRON, 9);
    posts.push([x, z, 0.1]);
  };
  const cabinet = (x, z, along) => {
    const m = chunkAt(x, z);
    m.use(LAYER.plain, 0.5);
    const [w, d] = along ? [0.55, 0.2] : [0.2, 0.55];
    m.box(x - w, 0.1, z - d, x + w, 1.25, z + d, '#8b9088');
    m.box(x - w - 0.03, 1.25, z - d - 0.03, x + w + 0.03, 1.31, z + d + 0.03, '#7b8079', 'NESWT');
    m.use(LAYER.concrete, 0.5);
    m.box(x - w, 0, z - d, x + w, 0.1, z + d, '#9a968c', 'NESW');
    m.use(LAYER.plain, 0.6);
    along ? m.box(x - 0.01, 0.16, z - d - 0.005, x + 0.01, 1.2, z + d + 0.005, '#3a3d3a', 'NS') : m.box(x - w - 0.005, 0.16, z - 0.01, x + w + 0.005, 1.2, z + 0.01, '#3a3d3a', 'EW');
    posts.push([x, z, 0.5]);
  };
  // A round or square road sign on its pole, seen from both directions.
  const roadSign = (x, z, alongX, kind) => {
    const m = chunkAt(x, z);
    m.use(LAYER.plain, 0.35, 0.8);
    m.bar([x, 0, z], [x, 2.75, z], 0.03, '#9aa09f', 7);
    const disk = (r, n, o, colour, turn = 0) => {
      for (const e of [1, -1]) {
        const ring = Array.from({ length: n }, (_, i) => {
          const a = (i / n) * 2 * Math.PI + turn;
          const [u, v] = [Math.sin(a) * r * e, 2.35 + Math.cos(a) * r];
          return alongX ? [x + e * o, v, z + u] : [x - u, v, z + e * o];
        });
        const fan = alongX ? ring : ring;
        m.face(fan, colour);
        m.face([...fan].reverse(), colour);
      }
    };
    m.use(LAYER.plain, 0.35, 0.1);
    if (kind === 0) {
      disk(0.3, 20, 0.04, '#b3201a');
      disk(0.23, 20, 0.046, '#f2f0ea');
    } else if (kind === 1) {
      disk(0.42, 4, 0.04, '#17408f', Math.PI / 4);
      disk(0.1, 12, 0.046, '#f2f0ea');
    } else {
      disk(0.4, 4, 0.04, '#f2f0ea');
      disk(0.32, 4, 0.046, '#e0a81c');
    }
    posts.push([x, z, 0.08]);
  };

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = tile(c, r);
      const [x, z] = centre(c, r);
      const inside = c > 1 && c < COLS - 2 && r > 1 && r < ROWS - 3;
      if (t === '.') {
        const [a, b] = aside(x + (random() - 0.5) * 9, z + (random() - 0.5) * 9, 3.1);
        const kind = random();
        if (r === 15 || r === 19) {
          const s = r === 15 ? 1 : -1;
          if (c % 3 === 0 && free(x, z)) bench(x, z + s * 3.9, s > 0 ? 0 : Math.PI);
          if (c % 6 === 1 && free(x + 2, z + s * 4.6, 0.6)) bin(x + 2, z + s * 4.6);
        } else if (kind < 0.4 && free(a, b)) planter(a, b);
        else if (kind < 0.68 && free(a, b)) {
          bench(a, b, Math.floor(random() * 4) * (Math.PI / 2));
          const beside = a + (a > x ? 1.7 : -1.7);
          if (free(beside, b, 0.5)) bin(beside, b);
        }
      }
      if (t === 'g' || (t === 't' && !inside && r > 0 && c > 0)) {
        const n = t === 'g' ? 60 : 10;
        for (let i = 0; i < n; i++) {
          const [a, b] = [x + (random() - 0.5) * 11.6, z + (random() - 0.5) * 11.6];
          (i % 6 || t === 't' ? tufts : flowerSpots).push({ x: a, z: b, s: 0.45 + random() * 0.5, a: random() * 7 });
        }
      }
      if (t === 'g') {
        // Hedges where the green meets a path or a road.
        for (const [dc, dr] of DIRS) {
          const next = tile(c + dc, r + dr);
          if (next !== '+') continue;
          for (let k = -4.9; k <= 5; k += 1.4) {
            if (Math.abs(k) < 2) continue; // A way in.
            const [a, b] = dc ? [x + dc * 5.5, z + k] : [x + k, z + dr * 5.5];
            hedges.push({ x: a, z: b, s: 1, a: dc ? Math.PI / 2 : 0 });
          }
          for (const k of [-3.8, 3.8]) walls.push(dc ? [x + dc * 5.5 - 0.35, z + k - 1.7, x + dc * 5.5 + 0.35, z + k + 1.7, 1] : [x + k - 1.7, z + dr * 5.5 - 0.35, x + k + 1.7, z + dr * 5.5 + 0.35, 1]);
        }
      }
      if (t === '+') {
        const road = DIRS.map(([dc, dr]) => isRoad(tile(c + dc, r + dr)));
        if (road.filter(Boolean).length !== 2 || road[0] !== road[2]) continue;
        const s = random() < 0.5 ? 1 : -1;
        const near = tile(c + (road[0] ? s : 0), r + (road[0] ? 0 : s));
        const along = (2 + random() * 2) * (random() < 0.5 ? -1 : 1);
        const at = (out, a) => (road[0] ? [x + s * out, z + a] : [x + a, z + s * out]);
        const k = random();
        const [a, b] = at(3.95, along);
        if (k < 0.16 && free(a, b, 0.5)) roadSign(a, b, !road[0], Math.floor(random() * 3));
        else if (k < 0.3 && isHouse(near) && free(...at(5.95, along), 0.3)) taken.push(at(5.95, along));
        else if (k < 0.44) { for (const n of [-4.8, -3.4, -2, 2, 3.4, 4.8]) if (free(...at(3.95, n), 0.4)) bollard(...at(3.95, n)); }
        else if (k < 0.56 && free(a, b, 0.5)) bin(a, b);
        else if (k < 0.62 && free(a, b, 0.5)) cabinet(a, b, !road[0]);
      }
    }
  }
  // Strings of flags across the market square.
  for (const [x0, z0, x1, z1] of [[10.2, 10.3, 16.9, 13.9], [16.9, 10.3, 10.2, 13.9]].map((line) => line.map((v) => v * T))) {
    const count = 54;
    for (let n = 0; n < count; n++) {
      const at = (k) => [x0 + ((x1 - x0) * k) / count, 8.6 - Math.sin((k / count) * Math.PI) * 1.5, z0 + ((z1 - z0) * k) / count];
      const [a, b] = [at(n + 0.15), at(n + 0.85)];
      const tip = at(n + 0.5);
      tip[1] -= 0.55;
      const colour = mixed(INKS[n % 6][n % 2], '#8a7a66', 0.1);
      const m = chunkAt(a[0], a[2]);
      m.use(LAYER.plain, 0.85);
      m.face([a, tip, b], colour);
      m.face([b, tip, a], colour);
      m.bar(at(n), at(n + 1), 0.012, '#26292a', 3);
    }
    for (const [px, pz] of [[x0, z0], [x1, z1]]) {
      const m = chunkAt(px, pz);
      m.use(LAYER.plain, 0.45, 0.6);
      m.lathe(px, pz, [[0.16, 0], [0.16, 0.5], [0.08, 0.6], [0.06, 8.7], [0.1, 8.75], [0.002, 8.95]], IRON, 8);
      posts.push([px, pz, 0.15]);
    }
  }

  // Squares are for staying: trees in the paving with a bench below, café tables, bicycles, boards, barrows.
  const standing = [];
  const pits = [];
  const flock = [];
  {
    const q = seeded(513);
    const rack = (x, z, turn) => {
      const m = chunkAt(x, z);
      m.use(LAYER.plain, 0.35, 0.8);
      const along = [Math.cos(turn), -Math.sin(turn)];
      for (let i = -2; i <= 2; i++) {
        const [a, b] = [x + along[0] * i * 0.75, z + along[1] * i * 0.75];
        const [u, v] = [Math.sin(turn) * 0.38, Math.cos(turn) * 0.38];
        m.bar([a - u, 0, b - v], [a - u, 0.78, b - v], 0.024, '#a4aaab', 6);
        m.bar([a + u, 0, b + v], [a + u, 0.78, b + v], 0.024, '#a4aaab', 6);
        m.bar([a - u, 0.78, b - v], [a + u, 0.78, b + v], 0.024, '#a4aaab', 6);
        if (q() < 0.72) standing.push({ x: a + along[0] * 0.17, z: b + along[1] * 0.17, yaw: turn + (q() < 0.5 ? Math.PI : 0) + (q() - 0.5) * 0.12, colour: ['#a5321f', '#274a7a', '#2c5a3c', '#c9c5b8', '#26282b', '#c08a24'][Math.floor(q() * 6)] });
      }
      posts.push([x + along[0] * 0.8, z + along[1] * 0.8, 1.05], [x - along[0] * 0.8, z - along[1] * 0.8, 1.05]);
    };
    const board = (x, z, turn) => {
      const m = chunkAt(x, z);
      const [s, c] = [Math.sin(turn), Math.cos(turn)];
      const p = (a, y, b) => [x + a * c + b * s, y, z - a * s + b * c];
      for (const e of [1, -1]) {
        const sheet = (w, y0, y1, o) => [p(-w * e, y0, e * (0.3 - y0 * 0.24 + o)), p(w * e, y0, e * (0.3 - y0 * 0.24 + o)), p(w * e, y1, e * (0.3 - y1 * 0.24 + o)), p(-w * e, y1, e * (0.3 - y1 * 0.24 + o))];
        m.use(LAYER.planks, 0.45);
        m.face(sheet(0.33, 0, 1.12, 0), '#8c6a45');
        m.face(sheet(0.33, 0, 1.12, -0.03).reverse(), '#6b5136', 0.7);
        m.use(LAYER.plain, 0.8);
        m.face(sheet(0.27, 0.16, 1.05, 0.008), '#232a29');
        for (let i = 0; i < 5; i++) m.face(sheet(0.1 + ((i * 7) % 4) * 0.035, 0.84 - i * 0.14, 0.87 - i * 0.14, 0.014), i ? '#d8d4c6' : '#e0ad45');
      }
      posts.push([x, z, 0.4]);
    };
    const cloths = ['#274a6b', '#3b5a3a', '#a3291a', '#b9852b'];
    for (let r = 2; r < ROWS - 3; r++) {
      for (let c = 2; c < COLS - 2; c++) {
        if (tile(c, r) !== '.' || r === 15 || r === 19) continue;
        const [x, z] = centre(c, r);
        const market = r >= 9 && r <= 13 && c >= 10 && c <= 16;
        const rim = c === 10 || c === 16;
        for (const [u, v] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) {
          const [a, b] = [x + u + (q() - 0.5) * 1.2, z + v + (q() - 0.5) * 1.2];
          const k = q();
          const away = [...spots, ...named].every((p) => Math.hypot(p.x - a, p.z - b) > 5);
          if (!away) continue;
          if (k < (market ? (rim ? 0.3 : 0) : 0.34)) {
            if (free(a, b, 1.9) && pits.every((p) => Math.hypot(p.x - a, p.z - b) > 6.5)) pits.push({ x: a, z: b, s: 0.78 + q() * 0.22, pit: true });
          } else if (k < 0.48 && free(a, b, 2.1)) parasol(a, b, cloths[(c + r) % 4]);
          else if (k < 0.58 && free(a, b, 2)) rack(a, b, Math.floor(q() * 2) * (Math.PI / 2));
          else if (k < 0.66 && free(a, b, 0.9)) board(a, b, q() * 6);
          else if (k < 0.78 && free(a, b, 1.1)) for (let n = 0; n < 5 + q() * 6; n++) flock.push({ x: a + (q() - 0.5) * 3.4, z: b + (q() - 0.5) * 3.4, a: q() * 7, t: q() * 9 });
        }
      }
    }
  }

  /* ---------- Advertising columns ---------- */

  for (const { x, z } of spots) {
    const m = chunkAt(x, z);
    m.use(LAYER.plain, 0.7);
    m.lathe(x, z, [[0.96, 0], [0.96, 0.1], [0.86, 0.16], [0.84, 0.3], [0.8, 0.35]], '#8f8a80', 20);
    m.use(LAYER.plain, 0.4, 0.35);
    m.lathe(x, z, [[0.8, 2.94], [0.88, 2.98], [0.96, 3.1], [0.96, 3.18], [0.88, 3.22], [0.84, 3.34], [0.6, 3.62], [0.25, 3.78], [0.12, 3.82], [0.1, 3.94], [0.14, 4.02], [0.002, 4.14]], '#2e4a42', 20);
    posts.push([x, z, 0.98]);
  }

  /* ---------- Trees and lamps ---------- */

  const trees = [...pits];
  const lamps = [];
  const clear = (x, z, d) => spots.every((s) => Math.hypot(s.x - x, s.z - z) > d) && named.every((p) => Math.hypot(p.x - x, p.z - z) > 4);
  const wood = seeded(42);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = tile(c, r);
      const [x, z] = centre(c, r);
      const spot = (spread) => [x + (wood() - 0.5) * spread, z + (wood() - 0.5) * spread];
      if (t === 't') for (let n = 0; n < 2; n++) {
        const [a, b] = spot(10);
        trees.push({ x: a, z: b, s: 1.05 + wood() * 0.6, far: true });
      }
      if (t === 'g') {
        const inPark = r > 20 && c > 9 && c < 17;
        if (wood() < (inPark ? 0.9 : 0.55)) {
          const [a, b] = aside(...spot(8));
          if (clear(a, b, 3)) trees.push({ x: a, z: b, s: 0.9 + wood() * 0.35 });
        }
      }
      if (t === '.' && (r === 15 || r === 19) && c % 2 === 0) trees.push({ x, z: z + (r === 15 ? 2.2 : -2.2), s: 0.92, pit: true });
      if (t === '+') {
        const road = DIRS.map(([dc, dr]) => isRoad(tile(c + dc, r + dr)));
        if (road.filter(Boolean).length === 2) {
          const s = (c + r) % 2 === 0 ? 1 : -1;
          const at = road[0] ? [x + s * 4.1, z + 3] : [x + 3, z + s * 4.1]; // Not where people cross.
          if (clear(...at, 2)) lamps.push(at);
        }
      }
    }
  }
  const squares = [
    [10.4, 10.3], [16.6, 10.3], [10.4, 13.7], [16.6, 13.7], [13.5, 12.9], [5.2, 6.2], [7.2, 4.6], [12.1, 10.2], [14.9, 10.2], [10.3, 12], [16.7, 12], [3.6, 4.4], [4.4, 7.6], [8.4, 5.4],
    [7.6, 7.6], [27.4, 21.5], [31.6, 21.5], [12.5, 23.5], [14.5, 23.5], [13.5, 21.4], [13.5, 25.4], ...[3.5, 6.5, 11.5, 15.5, 19.5, 22.5, 27.5, 30.5].flatMap((c) => [[c, 15.5], [c, 19.5]]),
  ];
  for (const at of squares.map(([c, r]) => aside(c * T, r * T))) if (clear(...at, 2)) lamps.push(at);
  for (const { x, z, s, pit } of trees) {
    posts.push([x, z, 0.35 * s]);
    if (!pit) continue;
    const m = chunkAt(x, z);
    m.use(LAYER.bark, 0.5);
    m.face([[x - 0.75, 0.012, z + 0.75], [x + 0.75, 0.012, z + 0.75], [x + 0.75, 0.012, z - 0.75], [x - 0.75, 0.012, z - 0.75]], '#9a8a74');
    m.use(LAYER.granite, 0.45);
    for (const [a, b, d, e] of [[-0.9, -0.9, 0.9, -0.75], [-0.9, 0.75, 0.9, 0.9], [-0.9, -0.75, -0.75, 0.75], [0.75, -0.75, 0.9, 0.75]]) m.box(x + a, 0, z + b, x + d, 0.07, z + e, '#cfcac0');
  }
  for (const [x, z] of lamps) posts.push([x, z, 0.15]);
  for (const [x, z] of taken) if (free(x, z, 0.3)) for (let n = 0; n < 3; n++) flowerSpots.push({ x, z, s: 1, a: n * 2, y: 0 });

  const place = new Matrix4();
  const stand = (geometry, material, list, matrix, shadow = true) => {
    const mesh = new InstancedMesh(geometry, material, list.length);
    list.forEach((item, i) => mesh.setMatrixAt(i, matrix(item, i)));
    mesh.castShadow = mesh.receiveShadow = shadow;
    mesh.computeBoundingSphere();
    scene.add(mesh);
    return mesh;
  };
  const meadow = (x, z) => tileAt(x, z) === 'g' && !hedges.some((h) => Math.abs(h.x - x) < 0.7 && Math.abs(h.z - z) < 0.7);
  const { lawn } = plant({ scene, look, base, trees, hedges, tufts, flowers: flowerSpots, blooms, tier, meadow });

  /* ---------- Parked bicycles and pigeons ---------- */

  const bikes = new InstancedMesh(bike(), look.surface, 24);
  Object.assign(bikes, { castShadow: true, receiveShadow: true, frustumCulled: false, count: 0 });
  bikes.setColorAt(0, ink('#ffffff'));
  scene.add(bikes);
  // A bicycle has many parts, so only those nearby are drawn.
  let parkedAt = null;
  const park = (middle) => {
    if (parkedAt && Math.hypot(parkedAt.x - middle.x, parkedAt.z - middle.z) < 5) return;
    parkedAt = { x: middle.x, z: middle.z };
    bikes.count = 0;
    const near = standing.map((v) => [Math.hypot(v.x - middle.x, v.z - middle.z), v]).filter(([d]) => d < 48).sort((a, b) => a[0] - b[0]);
    for (const [, v] of near.slice(0, tier.tufts ? 24 : 12)) {
      bikes.setMatrixAt(bikes.count, place.makeRotationY(v.yaw).setPosition(v.x, 0, v.z));
      bikes.setColorAt(bikes.count++, ink(v.colour));
    }
    bikes.visible = bikes.count > 0;
    bikes.instanceMatrix.needsUpdate = bikes.instanceColor.needsUpdate = true;
  };
  const pigeon = new Mesher().use(LAYER.plain, 0.6);
  {
    const body = [[0, 0.13, 0.1, 0.045], [0, 0.13, 0.02, 0.066], [0, 0.125, -0.08, 0.045], [0, 0.12, -0.2, 0.018]];
    for (let i = 0; i + 1 < body.length; i++) pigeon.bar(body[i].slice(0, 3), body[i + 1].slice(0, 3), body[i][3], ['#7d858f', '#6b727c', '#4a4f57'][i], 5, body[i + 1][3]);
    pigeon.bar([0, 0.14, 0.09], [0, 0.22, 0.13], 0.04, '#4d6a62', 5, 0.026);
    pigeon.bar([0, 0.215, 0.115], [0, 0.235, 0.165], 0.028, '#5a636d', 5, 0.018);
    pigeon.bar([0, 0.228, 0.165], [0, 0.22, 0.195], 0.009, '#3a3634', 3, 0.003);
    for (const e of [-1, 1]) pigeon.bar([e * 0.025, 0.08, 0.01], [e * 0.028, 0, 0.02], 0.006, '#a8503c', 3);
  }
  const birds = new InstancedMesh(pigeon.geometry(), look.surface, Math.max(1, flock.length));
  birds.castShadow = tier.tufts;
  birds.frustumCulled = false;
  scene.add(birds);
  const flap = new Matrix4();
  // They walk about and pick, and fly up when somebody comes near.
  const fly = (dt, middle) => {
    birds.count = 0;
    for (const b of flock) {
      const away = Math.hypot(b.x - middle.x, b.z - middle.z);
      if (away > 45) continue;
      b.t += dt;
      if (!b.up && away < 3.2) Object.assign(b, { up: 0.001, way: Math.atan2(b.x - middle.x, b.z - middle.z) + (b.a % 1) - 0.5 });
      let [x, y, z, a, dip, wide] = [b.x, 0, b.z, b.a, 0, 1];
      if (b.up) {
        b.up += dt;
        const l = b.up;
        [x, y, z, a, wide] = [x + Math.sin(b.way) * l * 5, l * 2.6 + Math.sin(l * 30) * 0.05, z + Math.cos(b.way) * l * 5, b.way, 1.6 + Math.sin(l * 42) * 1.3];
        if (l > 14 && away > 12) b.up = 0;
        if (l > 9) continue;
      } else {
        const beat = b.t % 5;
        if (beat < 1.4) {
          const step = Math.min(dt, 0.1) * 0.22;
          const [u, v] = [b.x + Math.sin(b.a) * step, b.z + Math.cos(b.a) * step];
          if (tileAt(u, v) === '.') [b.x, b.z] = [u, v];
          else b.a += 2;
          b.a += Math.sin(b.t * 0.7) * dt * 0.8;
        } else dip = Math.max(0, Math.sin(b.t * 7)) * 0.55;
      }
      birds.setMatrixAt(birds.count++, place.makeRotationY(a).setPosition(x, y, z).multiply(flap.makeRotationX(dip)).multiply(flap.makeScale(wide, 1, 1)));
    }
    birds.instanceMatrix.needsUpdate = true;
  };

  const lamp = new Mesher().use(LAYER.plain, 0.42, 0.55);
  lamp.lathe(0, 0, [[0.2, 0], [0.2, 0.12], [0.13, 0.2], [0.11, 0.7], [0.14, 0.76], [0.07, 0.86], [0.05, 3.1], [0.08, 3.16], [0.045, 3.22], [0.04, 3.5], [0.14, 3.62]], IRON, 10);
  lamp.bar([-0.32, 3.2, 0], [0.32, 3.2, 0], 0.02, IRON, 5);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 2 * Math.PI;
    lamp.bar([Math.sin(a) * 0.14, 3.62, Math.cos(a) * 0.14], [Math.sin(a) * 0.23, 4.08, Math.cos(a) * 0.23], 0.012, IRON, 4);
  }
  lamp.lathe(0, 0, [[0.29, 4.08], [0.27, 4.13], [0.12, 4.3], [0.06, 4.36], [0.07, 4.42], [0.002, 4.52]], IRON, 12);
  stand(lamp.geometry(), look.surface, lamps, ([x, z]) => place.makeTranslation(x, 0, z));
  const bulb = new Mesher();
  bulb.lathe(0, 0, [[0.13, 3.63], [0.22, 4.07]], '#ffffff', 12);
  bulb.lathe(0, 0, [[0.002, 3.63], [0.13, 3.63]].reverse(), '#ffffff', 12);
  const bulbMaterial = new MeshBasicMaterial({ color: '#dfe6e9' });
  stand(bulb.geometry(), bulbMaterial, lamps, ([x, z]) => place.makeTranslation(x, 0, z), false);

  /* ---------- Hills around the town ---------- */

  {
    const m = new Mesher().use(LAYER.grass, 0.5);
    const r = seeded(8);
    const waves = Array.from({ length: 12 }, (_, i) => [i * 2 + 2, r() * 7, 1 / (i * 0.8 + 1.4)]);
    const [cx, cz] = [(COLS * T) / 2, (ROWS * T) / 2];
    const n = 160;
    const noiseAt = (a, b) => 0.5 + 0.25 * Math.sin(a * 2.1 + b) + 0.25 * Math.sin(a * 5.3 + b * 2);
    const hill = (i, ring) => {
      const a = (i / n) * 2 * Math.PI;
      const rough = waves.reduce((sum, [f, p, w]) => sum + Math.sin(a * f + p + ring * 0.5) * w, 0);
      const d = [225, 262, 300, 340, 385, 430, 480][ring];
      const y = [-3, 5 + rough * 2, 12 + rough * 5, 20 + rough * 8, 29 + rough * 12, 37 + rough * 16, 43 + rough * 21][ring] + (ring ? Math.sin((i % n) * 1.9 + ring * 2.4) * (0.5 + ring * 0.35) : 0);
      return [cx + Math.sin(a) * d * 1.12, y, cz + Math.cos(a) * d];
    };
    for (let ring = 0; ring < 6; ring++) for (let i = 0; i < n; i++) m.face([hill(i, ring), hill(i, ring + 1), hill(i + 1, ring + 1), hill(i + 1, ring)], ['#56733f', '#4a6639', '#6d874a', '#7d9254', '#516d40'][Math.floor((noiseAt(i * 0.23, ring * 3) * 0.7 + r() * 0.3) * 5)]);
    const mesh = new Mesh(m.geometry(), look.surface);
    mesh.frustumCulled = false;
    scene.add(mesh);
  }

  /* ---------- Put it into the scene ---------- */

  addSigns(scene, signs, look, chunkAt);
  const glazing = glass(look);
  for (const chunk of chunks.values()) {
    const mesh = new Mesh(chunk.mesher.geometry([0.03, 0.12, 0.4]), look.surface);
    chunk.mesher.forget();
    chunk.box = mesh.geometry.boundingBox ?? (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox);
    const { steps } = mesh.geometry.userData;
    // Shadows do without the small parts.
    mesh.onBeforeShadow = () => mesh.geometry.setDrawRange(0, Math.min(steps[1], chunk.shown));
    mesh.onAfterShadow = () => mesh.geometry.setDrawRange(0, chunk.shown);
    chunk.shown = Infinity;
    chunk.mesh = mesh;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    chunk.mesher.mesh = mesh;
    scene.add(mesh);
    const panes = new Mesh(chunk.panes.geometry(), glazing);
    panes.receiveShadow = true;
    panes.matrixAutoUpdate = false;
    chunk.panes.mesh = panes;
    if (chunk.panes.count) scene.add(panes);
  }
  {
    const geometry = new BufferGeometry();
    const xs = river.map(([x]) => x);
    const zs = river.map(([, z]) => z);
    const [x0, x1, z0, z1] = [Math.min(...xs) - 120, Math.max(...xs) + 120, Math.min(...zs) - 6, Math.max(...zs) + 6];
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([x0, QUAY, z1, x1, QUAY, z1, x1, QUAY, z0, x0, QUAY, z0]), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const mesh = new Mesh(geometry, water(look));
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  look.shared.uGround.value = fromAbove(walls, lamps, trees, posts);
  look.shared.uGroundSize.value.set(COLS * T, ROWS * T);

  const posters = addPosters(scene, spots, look);

  /* ---------- Painting ---------- */

  const paintHouse = (house, stage) => {
    house.h.paint(stage);
    house.done = stage;
  };
  const waves = [];
  return {
    walls,
    posts,
    trees,
    posters,
    // With "from" the colour spreads outwards from the column, otherwise it is simply there.
    paint(group, stage, spread = true) {
      const from = spots[group - 1];
      const mine = houses.filter((house) => house.group === group && house.done !== stage);
      if (!spread) return mine.forEach((house) => paintHouse(house, stage));
      for (const house of mine) waves.push({ house, stage, in: 0.3 + Math.hypot(house.x - from.x, house.z - from.z) / 28 });
      return undefined;
    },
    update(dt, darkness, eye, middle) {
      look.shared.uMiddle.value.set(middle.x, middle.z);
      lawn?.(middle);
      fly(dt, middle);
      park(middle);
      for (const chunk of chunks.values()) {
        const { min, max } = chunk.box;
        const far = Math.hypot(Math.max(min.x - eye.x, 0, eye.x - max.x), Math.max(min.z - eye.z, 0, eye.z - max.z));
        const { steps } = chunk.mesh.geometry.userData;
        chunk.shown = far > tier.fine * 2.4 ? steps[2] : far > tier.fine ? steps[1] : far > tier.fine * 0.4 ? steps[0] : Infinity;
        chunk.mesh.geometry.setDrawRange(0, chunk.shown);
      }
      for (let i = waves.length - 1; i >= 0; i--) {
        waves[i].in -= dt;
        if (waves[i].in <= 0) {
          const [{ house, stage }] = waves.splice(i, 1);
          paintHouse(house, stage);
        }
      }
      const on = Math.max(0, Math.min(1, (darkness - 0.25) * 3));
      bulbMaterial.color.setRGB(0.55 + on * 5.5, 0.56 + on * 3.3, 0.54 + on * 1.2);
    },
  };
}

// The town seen from above as a small picture: shade next to walls, lamplight, puddles, distance from the bank.
function fromAbove(walls, lamps, trees, posts) {
  const k = 2; // Pixels per metre.
  const [w, h] = [COLS * T * k, ROWS * T * k];
  const shade = new Float32Array(w * h);
  const fill = (x0, z0, x1, z1, value, map) => {
    for (let z = Math.max(0, Math.floor(z0 * k)); z < Math.min(h, Math.ceil(z1 * k)); z++) map.fill(value, z * w + Math.max(0, Math.floor(x0 * k)), z * w + Math.min(w, Math.ceil(x1 * k)));
  };
  const blur = (map, r) => {
    const out = new Float32Array(map.length);
    const sweep = (from, to, count, step, lines, jump) => {
      for (let line = 0; line < lines; line++) {
        let sum = 0;
        const at = line * jump;
        for (let i = -r; i <= r; i++) sum += from[at + Math.max(0, Math.min(count - 1, i)) * step];
        for (let i = 0; i < count; i++) {
          to[at + i * step] = sum / (2 * r + 1);
          sum += from[at + Math.min(count - 1, i + r + 1) * step] - from[at + Math.max(0, i - r) * step];
        }
      }
    };
    sweep(map, out, w, 1, h, w);
    sweep(out, map, h, w, w, 1);
  };
  for (const [x0, z0, x1, z1, tall] of walls) if (tall > 2) fill(x0, z0, x1, z1, 1, shade);
  const wide = shade.slice();
  blur(shade, 2);
  blur(shade, 2);
  blur(wide, 9);
  blur(wide, 9);
  const round = (map, x, z, r, value, add) => {
    for (let b = Math.max(0, Math.floor((z - r) * k)); b < Math.min(h, (z + r) * k); b++) {
      for (let a = Math.max(0, Math.floor((x - r) * k)); a < Math.min(w, (x + r) * k); a++) {
        const d = Math.hypot(a / k - x, b / k - z) / r;
        if (d < 1) map[b * w + a] = add(map[b * w + a], value, d);
      }
    }
  };
  const small = new Float32Array(w * h);
  for (const { x, z, s } of trees) round(small, x, z, 2.6 * s, 0.38, (old, v, d) => Math.max(old, v * (1 - d * d)));
  for (const [x, z, r] of posts) round(small, x, z, r + 0.5, 0.45, (old, v, d) => Math.max(old, v * (1 - d)));
  const light = new Float32Array(w * h);
  for (const [x, z] of lamps) round(light, x, z, 11, 1, (old, v, d) => old + (v * (1 - d * d) ** 2) / (1 + (d * 3.2) ** 2));
  const bank = new Float32Array(w * h).fill(1);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (!'~='.includes(tile(c, r))) fill(c * T, r * T, (c + 1) * T, (r + 1) * T, 0, bank);
  blur(bank, 3);
  const noise = seeded(12);
  const wet = new Float32Array(w * h).map(() => noise());
  blur(wet, 2);
  blur(wet, 3);
  blur(wet, 3);
  let [low, high] = [1, 0];
  for (const v of wet) [low, high] = [Math.min(low, v), Math.max(high, v)];
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    // Outside a wall the blurred mask falls from a half to nothing.
    const near = Math.min(1, shade[i] * 1.5) * 0.42 + Math.min(1, wide[i] * 1.5) * 0.3;
    data[i * 4] = 255 * (1 - near) * (1 - small[i]);
    data[i * 4 + 1] = 255 * Math.min(1, light[i]);
    data[i * 4 + 2] = 255 * ((wet[i] - low) / (high - low));
    data[i * 4 + 3] = 255 * bank[i];
  }
  const texture = new DataTexture(data, w, h);
  Object.assign(texture, { magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, needsUpdate: true });
  return texture;
}

// A soft round light, for lamps and shadows under feet.
export function glow() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d');
  const fade = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  fade.addColorStop(0, '#ffffff');
  fade.addColorStop(1, '#ffffff00');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(canvas);
}

const quadMesh = (quads, material) => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(quads.flatMap((q) => q.points.flat())), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(quads.flatMap((q) => q.points.flatMap((p, i) => q.normals?.[i] ?? q.normal))), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(quads.flatMap((q) => q.uv.flat())), 2));
  geometry.setIndex(quads.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((n) => n + i * 4)));
  const mesh = new Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
};

const DISPLAY = '"Paytone One", "Rubik", system-ui, sans-serif';

function addSigns(scene, signs, look, chunkAt) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const g = canvas.getContext('2d');
  const lines = 12;
  const rowHeight = canvas.height / lines;
  const quads = [];
  Object.entries(signs).forEach(([key, text], i) => {
    const y = i * rowHeight;
    g.font = `${rowHeight * 0.58}px ${DISPLAY}`;
    const width = Math.min(g.measureText(text).width + 50, 1024);
    const [ground, letter] = INKS[i % 6];
    g.fillStyle = ground;
    g.fillRect(0, y, width, rowHeight);
    g.fillStyle = letter;
    g.textBaseline = 'middle';
    g.fillText(text, 25, y + rowHeight * 0.54, 974);
    const height = key === 'bahnhof' || key === 'rathaus' || key === 'druckerei' ? 1.5 : 0.95;
    const length = (width / rowHeight) * height;
    const { sign } = PLACES[key];
    let side = 'S';
    let rect;
    let low = 3;
    if (sign) {
      side = sign.side;
      rect = [sign.c * T + 0.5, sign.r * T + 0.5, (sign.c + 1) * T - 0.5, (sign.r + 1) * T - 0.5];
      if (tile(sign.c, sign.r) === 'A') low = 3.12;
      if (tile(sign.c, sign.r) === 'F') low = 2.66;
      if (key === 'druckerei') [rect, low] = [[27.05 * T, 22.05 * T, 31.95 * T, 23.9 * T], 4.15];
      if (key === 'rathaus') [rect, low] = [[11.1 * T, 9.1 * T, 15.9 * T, 9.95 * T], 3.3];
      if (key === 'brandner') [rect, low] = [[26.08 * T, 7.05 * T, 27 * T, 7.95 * T], 3.2];
    } else if (key === 'bahnhof') [rect, low] = [[3.3 * T, 3.35 * T, 8.7 * T, 3.9 * T], 4.95];
    else {
      const p = placeAt('kiosk');
      rect = [p.x - 2.3, p.z - 4, p.x + 2.3, p.z - 0.4];
      low = 2.72;
    }
    const wall = widthOf(side, rect);
    const mid = key === 'bahnhof' ? wall * 0.24 : key === 'druckerei' ? wall * 0.32 : wall / 2;
    const out = 0.42;
    const p = (u, v, o) => onWall(side, rect, mid + u * length, low + v * height, o);
    const points = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]].map(([u, v]) => p(u, v, out + 0.01));
    const [v0, v1] = [1 - (y + rowHeight) / 1024, 1 - y / 1024];
    quads.push({ points, normal: [SIDES[side][0], 0, SIDES[side][1]], uv: [[0, v0], [width / 1024, v0], [width / 1024, v1], [0, v1]] });
    // The board behind the letters.
    const m = chunkAt(points[0][0], points[0][2]).use(LAYER.plain, 0.4, 0.3);
    const [a, b, c, d] = [[-0.505, -0.03], [0.505, -0.03], [0.505, 1.03], [-0.505, 1.03]];
    const edge = mixed(ground, '#101010', 0.5);
    for (const [q, s] of [[a, b], [b, c], [c, d], [d, a]]) m.face([p(...q, 0), p(...s, 0), p(...s, out), p(...q, out)], edge, 0.9);
    m.face([a, b, c, d].map((q) => p(...q, out)), edge);
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  scene.add(quadMesh(quads, paper(look, texture, 1.1)));
}

// Every column carries its poster three times around, from one texture shared by all.
function addPosters(scene, spots, look) {
  const across = 8;
  const size = 256;
  const down = Math.ceil(spots.length / across);
  const canvas = document.createElement('canvas');
  canvas.width = across * size;
  canvas.height = down * size;
  const g = canvas.getContext('2d');
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  const quads = [];
  spots.forEach(({ x, z }, i) => {
    const [u0, v1] = [(i % across) / across, 1 - Math.floor(i / across) / down];
    const [du, dv] = [1 / across, 1 / down];
    const faces = 24;
    for (let n = 0; n < faces; n++) {
      const ring = (k, y) => [x + Math.sin((k / faces) * 2 * Math.PI) * 0.81, y, z + Math.cos((k / faces) * 2 * Math.PI) * 0.81];
      const out = (k) => [Math.sin((k / faces) * 2 * Math.PI), 0, Math.cos((k / faces) * 2 * Math.PI)];
      const part = (n % 8) / 8;
      quads.push({
        points: [ring(n, 0.35), ring(n + 1, 0.35), ring(n + 1, 2.95), ring(n, 2.95)],
        normals: [out(n), out(n + 1), out(n + 1), out(n)],
        uv: [[u0 + part * du, v1 - dv], [u0 + (part + 0.125) * du, v1 - dv], [u0 + (part + 0.125) * du, v1], [u0 + part * du, v1]],
      });
    }
  });
  const mesh = quadMesh(quads, paper(look, texture, 0.12));
  mesh.castShadow = true;
  scene.add(mesh);

  return {
    draw(group, title, stage) {
      const [ground, letter] = inksOf(group);
      const x = ((group - 1) % across) * size;
      const y = Math.floor((group - 1) / across) * size;
      g.save();
      g.beginPath();
      g.rect(x, y, size, size);
      g.clip();
      g.fillStyle = stage ? ground : '#e2e1da';
      g.fillRect(x, y, size, size);
      if (!stage) {
        // What is left of old posters: torn layers, washed-out print, glue.
        const r = seeded(group * 31);
        const greys = ['#cfcdc4', '#bdbcb4', '#d8d5ca', '#a9aaa5', '#c6c0b2'];
        for (let i = 0; i < 7; i++) {
          const [px, py, w, h] = [x + r() * size * 0.8 - 20, y + r() * size * 0.8 - 10, 50 + r() * 120, 50 + r() * 110];
          g.fillStyle = greys[Math.floor(r() * 5)];
          g.beginPath();
          for (let n = 0; n < 22; n++) {
            const a = (n / 22) * 2 * Math.PI;
            const k = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
            const torn = k * (n % 2 ? 0.94 : 1) * (0.9 + r() * 0.13);
            g.lineTo(px + w / 2 + (Math.cos(a) * torn * w) / 2, py + h / 2 + (Math.sin(a) * torn * h) / 2);
          }
          g.fill();
          g.fillStyle = 'rgba(70, 74, 74, 0.32)';
          const lines = 2 + Math.floor(r() * 4);
          for (let n = 0; n < lines; n++) g.fillRect(px + w * 0.16, py + h * (0.2 + n * 0.15), w * (0.3 + r() * 0.36), n ? 4 : 11);
        }
        g.fillStyle = 'rgba(110, 104, 92, 0.13)';
        for (let i = 0; i < 9; i++) g.fillRect(x + r() * size, y, 3 + r() * 14, size * (0.4 + r() * 0.6));
      }
      const words = title.split(/[\s-]+/);
      const lines = words.reduce((list, word) => {
        if (list.length && (list.at(-1) + word).length < 9) list[list.length - 1] += ` ${word}`;
        else list.push(word);
        return list;
      }, []);
      const colour = stage >= 2 ? letter : stage ? mixed(ground, letter, 0.35) : '#7f827e';
      g.fillStyle = colour;
      g.textBaseline = 'alphabetic';
      if (stage) {
        const longest = lines.reduce((a, b) => (a.length > b.length ? a : b));
        g.font = `100px ${DISPLAY}`;
        const fit = Math.min(64, (100 * (size - 36)) / g.measureText(longest).width, 190 / lines.length);
        g.font = `${fit}px ${DISPLAY}`;
        lines.forEach((line, i) => g.fillText(line, x + 18, y + 26 + fit * (i + 0.8)));
      }
      g.font = `44px ${DISPLAY}`;
      g.fillText(String(group), x + 18, y + size - 20);
      g.restore();
      texture.needsUpdate = true;
    },
  };
}
