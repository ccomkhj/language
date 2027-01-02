import {
  BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, DoubleSide, IcosahedronGeometry, InstancedMesh, Matrix4,
  Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace,
} from './vendor/three.js';
import { CURB, COLS, DIRS, PLACES, ROWS, T, centre, isHouse, isRoad, placeAt, tile } from './map.mjs';
import { Mesher, ink, mixed, seeded } from './mesher.js';

export const INKS = [
  ['#4a1522', '#f6b73c'],
  ['#0f3f46', '#f9b69b'],
  ['#efb32b', '#3e1018'],
  ['#1f2e78', '#ffc07f'],
  ['#b12e18', '#ffe9d2'],
  ['#24452f', '#f2d06b'],
];
export const inksOf = (group) => INKS[(group - 1) % INKS.length];

// Unprinted paper. Everything a poster has not reached yet.
const BLANK = { wall: '#f4f6f5', wall2: '#e4e9ea', trim: '#ffffff', roof: '#c9d3d7', door: '#a3b0b6', beam: '#cfd8db' };
const GROUND = { road: '#65727a', walk: '#c6ced0', paving: '#d9d8cf', paving2: '#cbcac0', grass: '#86b56c', grass2: '#7aa962', line: '#e8eced', quay: '#9aa5a9', water: '#4d93a6' };

// Two steps, like a two-colour print: the first ink paints the walls, the second roofs and trim.
function paints(group, random) {
  const [a, b] = inksOf(group);
  const light = ink(a).getHSL({}).l > ink(b).getHSL({}).l ? a : b;
  const dark = light === a ? b : a;
  const wall = [light, mixed(light, '#ffffff', 0.35), mixed(dark, '#ffffff', 0.18), mixed(light, dark, 0.22)][Math.floor(random() * 4)];
  return { wall, wall2: mixed(wall, dark, 0.14), trim: mixed(light, '#ffffff', 0.7), roof: mixed(dark, '#8c3a22', 0.35), door: dark, beam: mixed(dark, '#1a0d08', 0.3) };
}

const SIDES = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };

export function buildTown({ scene, spots, signs }) {
  const chunks = new Map();
  const chunkAt = (x, z) => {
    const name = `${Math.floor(x / (T * 8))},${Math.floor(z / (T * 8))}`;
    if (!chunks.has(name)) chunks.set(name, new Mesher());
    return chunks.get(name);
  };
  const night = new Mesher(); // Windows with a light on after dark.
  const walls = []; // Solid boxes: [x0, z0, x1, z1, height].
  const posts = []; // Solid circles: [x, z, radius].
  const houses = []; // What a poster can paint.

  /* ---------- Ground ---------- */

  const H = CURB;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = tile(c, r);
      const [x, z] = centre(c, r);
      const m = chunkAt(x, z);
      const flat = (x0, z0, x1, z1, colour, y = 0) => m.face([[x + x0, y, z + z1], [x + x1, y, z + z1], [x + x1, y, z + z0], [x + x0, y, z + z0]], colour);
      if (isRoad(t)) {
        const road = DIRS.map(([dc, dr]) => isRoad(tile(c + dc, r + dr)));
        flat(-H, -H, H, H, GROUND.road);
        flat(-H, -6, H, -H, road[0] ? GROUND.road : GROUND.walk);
        flat(H, -H, 6, H, road[1] ? GROUND.road : GROUND.walk);
        flat(-H, H, H, 6, road[2] ? GROUND.road : GROUND.walk);
        flat(-6, -H, -H, H, road[3] ? GROUND.road : GROUND.walk);
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          flat(Math.min(a * H, a * 6), Math.min(b * H, b * 6), Math.max(a * H, a * 6), Math.max(b * H, b * 6), GROUND.walk);
        }
        const ways = road.filter(Boolean).length;
        if (ways === 2 && road[0] === road[2]) {
          for (const at of [-4, 0, 4]) {
            if (road[0]) flat(-0.08, at - 1, 0.08, at + 1, GROUND.line, 0.03);
            else flat(at - 1, -0.08, at + 1, 0.08, GROUND.line, 0.03);
          }
        } else if (ways > 2) {
          road.forEach((open, i) => {
            if (!open) return;
            for (let s = -3; s <= 3; s += 1.2) {
              const [dc, dr] = DIRS[i];
              if (dr) flat(s - 0.3, dr * 4.8 - 0.9, s + 0.3, dr * 4.8 + 0.9, GROUND.line, 0.03);
              else flat(dc * 4.8 - 0.9, s - 0.3, dc * 4.8 + 0.9, s + 0.3, GROUND.line, 0.03);
            }
          });
        }
        if (t === '=') {
          for (const s of [-1, 1]) {
            const x0 = x + s * 5.8;
            m.box(x0 - 0.2, -1.6, z - 6, x0 + 0.2, 1, z + 6, BLANK.trim);
            walls.push([x0 - 0.2, z - 6, x0 + 0.2, z + 6, 1]);
          }
        }
      } else if (t === '~') {
        flat(-6, -6, 6, 6, GROUND.water, -1.5);
        DIRS.forEach(([dc, dr]) => {
          const next = tile(c + dc, r + dr);
          if (next === '~') return;
          const e = 6;
          if (dr < 0) m.face([[x - e, -1.5, z - e], [x + e, -1.5, z - e], [x + e, 0, z - e], [x - e, 0, z - e]], GROUND.quay);
          if (dr > 0) m.face([[x + e, -1.5, z + e], [x - e, -1.5, z + e], [x - e, 0, z + e], [x + e, 0, z + e]], GROUND.quay);
          if (dc < 0) m.face([[x - e, -1.5, z + e], [x - e, -1.5, z - e], [x - e, 0, z - e], [x - e, 0, z + e]], GROUND.quay);
          if (dc > 0) m.face([[x + e, -1.5, z - e], [x + e, -1.5, z + e], [x + e, 0, z + e], [x + e, 0, z - e]], GROUND.quay);
        });
      } else {
        if (t === '.') {
          // Paving in a slow chequer, with a darker band around each slab field.
          for (let a = -6; a < 6; a += 3) {
            for (let b = -6; b < 6; b += 3) flat(a, b, a + 3, b + 3, (a + b + 12) % 2 ? GROUND.paving2 : GROUND.paving);
          }
        } else flat(-6, -6, 6, 6, t === 'g' || t === 't' ? ((c * 7 + r * 13) % 3 ? GROUND.grass : GROUND.grass2) : GROUND.walk);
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
      m.box(x - 6, 0.95, at - 0.05, x + 6, 1.05, at + 0.05, '#3c4a50');
      for (let p = -6; p < 6; p += 2) m.box(x + p - 0.04, 0, at - 0.04, x + p + 0.04, 0.95, at + 0.04, '#3c4a50', 'NESW');
    }
  }

  /* ---------- Houses ---------- */

  // Draws twice into the same vertices: first blank, then the colours of both printing steps.
  function house(c, r, draw) {
    const [x, z] = centre(c, r);
    const mesher = chunkAt(x, z);
    const group = 1 + spots.reduce((best, s, i) => (Math.hypot(s.x - x, s.z - z) < Math.hypot(spots[best].x - x, spots[best].z - z) ? i : best), 0);
    const colours = paints(group, seeded(c * 97 + r * 131));
    const start = mesher.count;
    const roles = [];
    const proxy = {
      face: (points, role) => {
        mesher.face(points, BLANK[role] ?? role);
        for (const _ of points) roles.push(role);
      },
      box: Mesher.prototype.box,
      cylinder: Mesher.prototype.cylinder,
    };
    draw(proxy, x, z);
    houses.push({ group, mesher, start, roles, colours, x, z, done: 0 });
  }

  // u runs along a wall from left to right seen from the street, v upwards.
  const onWall = (side, [x0, z0, x1, z1], u, v, out) =>
    side === 'S' ? [x0 + u, v, z1 + out] : side === 'N' ? [x1 - u, v, z0 - out] : side === 'E' ? [x1 + out, v, z1 - u] : [x0 - out, v, z0 + u];
  const panel = (m, side, rect, u0, v0, u1, v1, out, colour) =>
    m.face([onWall(side, rect, u0, v0, out), onWall(side, rect, u1, v0, out), onWall(side, rect, u1, v1, out), onWall(side, rect, u0, v1, out)], colour);

  const GLASS = '#54717f';
  const STYLE = {
    F: { floor: 2.9, floors: [2, 3], gap: 2.3, win: [1.05, 1.3] },
    A: { floor: 3.3, floors: [3, 4], gap: 2.6, win: [1.15, 1.9] },
    M: { floor: 3.4, floors: [4, 7], gap: 2.2, win: [1.8, 1.9] },
  };
  const signed = new Set(Object.values(PLACES).filter((p) => p.sign).map(({ sign }) => `${sign.c},${sign.r},${sign.side}`));

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = tile(c, r);
      if (!STYLE[t]) continue;
      const random = seeded(c * 7919 + r * 104729);
      const { floor, floors, gap, win } = STYLE[t];
      const open = Object.keys(SIDES).filter((side) => !isHouse(tile(c + SIDES[side][0], r + SIDES[side][1])));
      const levels = floors[0] + Math.floor(random() * (floors[1] - floors[0] + 1));
      const height = levels * floor + 0.6;
      house(c, r, (m, x, z) => {
        const inset = (side) => (open.includes(side) ? 0.5 + random() * 0.25 : 0);
        const rect = [x - 6 + inset('W'), z - 6 + inset('N'), x + 6 - inset('E'), z + 6 - inset('S')];
        walls.push([...rect, height]);
        m.box(rect[0], 0, rect[1], rect[2], height, rect[3], 'wall', t === 'M' ? 'NESWT' : 'NESW');
        for (const side of open) {
          const width = side === 'N' || side === 'S' ? rect[2] - rect[0] : rect[3] - rect[1];
          const columns = Math.floor((width - 1) / gap);
          const left = (width - (columns - 1) * gap) / 2;
          const shop = signed.has(`${c},${r},${side}`) || random() < 0.3;
          const door = Math.floor(random() * columns);
          panel(m, side, rect, 0, 0, width, 0.5, 0.04, 'wall2');
          for (let level = 0; level < levels; level++) {
            const base = level * floor + (level ? 1 : 0.95);
            if (level) panel(m, side, rect, 0, level * floor + 0.1, width, level * floor + (t === 'F' ? 0.32 : 0.24), 0.05, t === 'F' ? 'beam' : 'trim');
            for (let n = 0; n < columns; n++) {
              const u = left + n * gap;
              if (!level && n === door) {
                panel(m, side, rect, u - 0.72, 0, u + 0.72, 2.5, 0.05, 'trim');
                panel(m, side, rect, u - 0.56, 0, u + 0.56, 2.32, 0.08, 'door');
                continue;
              }
              const [w, h] = !level && shop ? [gap - 0.35, 1.75] : win;
              const v = !level && shop ? 0.65 : base;
              panel(m, side, rect, u - w / 2 - 0.12, v - 0.12, u + w / 2 + 0.12, v + h + 0.12, 0.05, 'trim');
              const lit = random() < (shop && !level ? 0.9 : 0.4);
              panel(m, side, rect, u - w / 2, v, u + w / 2, v + h, 0.08, GLASS);
              if (lit) panel(night, side, rect, u - w / 2, v, u + w / 2, v + h, 0.11, random() < 0.7 ? '#ffd58a' : '#ffe9bd');
              if (t === 'F' && level) {
                for (const s of [-1, 1]) panel(m, side, rect, u + s * (w / 2 + 0.34) - 0.2, v - 0.05, u + s * (w / 2 + 0.34) + 0.2, v + h + 0.05, 0.07, 'door');
              } else if (t !== 'M') panel(m, side, rect, u - w / 2 - 0.05, v + h / 2 - 0.04, u + w / 2 + 0.05, v + h / 2 + 0.04, 0.1, 'trim');
            }
            if (t === 'F') {
              for (const u of [0, width - 0.24]) panel(m, side, rect, u, level * floor, u + 0.24, (level + 1) * floor, 0.055, 'beam');
              if (level) {
                for (let n = 0; n <= columns; n++) {
                  const u = Math.min(Math.max(left + (n - 0.5) * gap, 0.12), width - 0.12);
                  panel(m, side, rect, u - 0.07, level * floor + 0.3, u + 0.07, (level + 1) * floor, 0.055, 'beam');
                }
              }
            }
          }
          if (shop) {
            const y = floor - 0.25;
            const [a, b] = [onWall(side, rect, 0.5, y, 0.06), onWall(side, rect, width - 0.5, y, 0.06)];
            const [d, e] = [onWall(side, rect, width - 0.5, y - 0.45, 1.15), onWall(side, rect, 0.5, y - 0.45, 1.15)];
            if (!signed.has(`${c},${r},${side}`)) m.face([e, d, b, a], 'door');
          }
        }
        // Roofs: the old town turns its gables to the street, tenements their eaves.
        const top = height;
        const o = 0.35;
        const [x0, z0, x1, z1] = rect;
        if (t === 'M') {
          for (const [a, b, d, e] of [[x0, z0, x1, z0 + 0.3], [x0, z1 - 0.3, x1, z1], [x0, z0 + 0.3, x0 + 0.3, z1 - 0.3], [x1 - 0.3, z0 + 0.3, x1, z1 - 0.3]]) m.box(a, top, b, d, top + 0.6, e, 'trim');
          m.box(x - 2, top, z - 1.5, x + 1, top + 1.6, z + 1.5, 'wall2');
          return;
        }
        const corner = open.length > 1 && open.some((s) => 'NS'.includes(s)) && open.some((s) => 'EW'.includes(s));
        const facesNS = open.some((s) => 'NS'.includes(s));
        const alongZ = t === 'F' ? facesNS : !facesNS;
        const peak = top + (t === 'F' ? 4.6 : 3);
        if (corner) {
          const p = [x, peak, z];
          const [a, b, d, e] = [[x0 - o, top, z1 + o], [x1 + o, top, z1 + o], [x1 + o, top, z0 - o], [x0 - o, top, z0 - o]];
          for (const [f, g] of [[a, b], [b, d], [d, e], [e, a]]) m.face([f, g, p], 'roof');
        } else if (alongZ) {
          m.face([[x1 + o, top - 0.2, z1 + o], [x1 + o, top - 0.2, z0 - o], [x, peak, z0 - o], [x, peak, z1 + o]], 'roof');
          m.face([[x0 - o, top - 0.2, z0 - o], [x0 - o, top - 0.2, z1 + o], [x, peak, z1 + o], [x, peak, z0 - o]], 'roof');
          m.face([[x0, top, z1], [x1, top, z1], [x, peak - 0.25, z1]], 'wall');
          m.face([[x1, top, z0], [x0, top, z0], [x, peak - 0.25, z0]], 'wall');
          for (const side of open) {
            if (!'NS'.includes(side)) continue;
            const mid = side === 'S' ? x - x0 : x1 - x;
            panel(m, side, rect, mid - 0.6, top + 0.9, mid + 0.6, top + 2.1, 0.05, 'trim');
            panel(m, side, rect, mid - 0.48, top + 1, mid + 0.48, top + 2, 0.08, GLASS);
            if (t === 'F') panel(m, side, rect, 0.5, top - 0.1, x1 - x0 - 0.5, top + 0.14, 0.06, 'beam');
          }
        } else {
          m.face([[x0 - o, top - 0.2, z1 + o], [x1 + o, top - 0.2, z1 + o], [x1 + o, peak, z], [x0 - o, peak, z]], 'roof');
          m.face([[x1 + o, top - 0.2, z0 - o], [x0 - o, top - 0.2, z0 - o], [x0 - o, peak, z], [x1 + o, peak, z]], 'roof');
          m.face([[x1, top, z1], [x1, top, z0], [x1, peak - 0.25, z]], 'wall');
          m.face([[x0, top, z0], [x0, top, z1], [x0, peak - 0.25, z]], 'wall');
          for (const u of [-3, 0.6]) m.box(x + u, top + 0.5, z + 2.2, x + u + 1.4, top + 1.9, z + 4.6, 'wall2');
        }
        m.box(x + 2, peak - 1.9, z - 2.6, x + 2.8, peak + 0.5, z - 1.8, 'wall2');
      });
    }
  }

  /* ---------- Landmarks ---------- */

  const windows = (m, side, rect, y, h, w, gap, lit = 0.6, random = Math.random) => {
    const width = side === 'N' || side === 'S' ? rect[2] - rect[0] : rect[3] - rect[1];
    const count = Math.floor((width - 1) / gap);
    for (let n = 0; n < count; n++) {
      const u = (width - (count - 1) * gap) / 2 + n * gap;
      panel(m, side, rect, u - w / 2 - 0.15, y - 0.15, u + w / 2 + 0.15, y + h + 0.15, 0.05, 'trim');
      panel(m, side, rect, u - w / 2, y, u + w / 2, y + h, 0.08, GLASS);
      if (random() < lit) panel(night, side, rect, u - w / 2, y, u + w / 2, y + h, 0.11, '#ffd58a');
    }
  };

  // Station: a long hall with a clock tower, and a train behind it.
  house(5, 3, (m) => {
    const rect = [3.3 * T, 3.35 * T, 8.7 * T, 3.9 * T];
    const random = seeded(5);
    walls.push([...rect, 8], [3 * T, 3 * T, 9 * T, 3.3 * T, 4]);
    m.box(rect[0], 0, rect[1], rect[2], 7, rect[3], 'wall', 'NESW');
    for (const side of 'NESW') windows(m, side, rect, 1, 3.6, 1.6, 2.7, 0.8, random);
    const z = (rect[1] + rect[3]) / 2;
    m.face([[rect[0] - 0.5, 6.9, rect[3] + 0.6], [rect[2] + 0.5, 6.9, rect[3] + 0.6], [rect[2] + 0.5, 10, z], [rect[0] - 0.5, 10, z]], 'roof');
    m.face([[rect[2] + 0.5, 6.9, rect[1] - 0.6], [rect[0] - 0.5, 6.9, rect[1] - 0.6], [rect[0] - 0.5, 10, z], [rect[2] + 0.5, 10, z]], 'roof');
    m.face([[rect[2], 7, rect[3]], [rect[2], 7, rect[1]], [rect[2], 9.9, z]], 'wall');
    m.face([[rect[0], 7, rect[1]], [rect[0], 7, rect[3]], [rect[0], 9.9, z]], 'wall');
    const tower = [5.6 * T, 3.45 * T, 6.15 * T, 4.0 * T];
    walls.push([...tower, 16]);
    m.box(tower[0], 0, tower[1], tower[2], 15, tower[3], 'wall2', 'NESW');
    const mid = [(tower[0] + tower[2]) / 2, (tower[1] + tower[3]) / 2];
    m.cylinder(mid[0], mid[1], 15, 19, 5, 0, 'roof', 4);
    panel(m, 'S', tower, 2.1, 0, 4.5, 3.2, 0.06, 'door');
    for (const side of 'SEW') {
      panel(m, side, tower, 1.9, 10.6, 4.7, 13.4, 0.06, 'trim');
      panel(m, side, tower, 3.2, 12, 3.4, 13.1, 0.1, '#182126');
      panel(m, side, tower, 3.2, 11.9, 4.1, 12.1, 0.1, '#182126');
    }
    for (let car = 0; car < 4; car++) {
      const a = 3.05 * T + car * 17.6;
      m.box(a, 0.7, 3.04 * T, a + 17, 3.6, 3.27 * T, car ? '#e9eeef' : '#b12e18');
      m.box(a, 1.9, 3.03 * T, a + 17, 2.8, 3.28 * T, '#2c3a41', 'NS');
    }
  });

  // Town hall: arcade, stepped gable and a tall tower.
  house(13, 9, (m, x) => {
    const rect = [11.1 * T, 9.1 * T, 15.9 * T, 9.95 * T];
    const random = seeded(9);
    walls.push([...rect, 12]);
    m.box(rect[0], 0, rect[1], rect[2], 11, rect[3], 'wall', 'NESWT');
    windows(m, 'S', rect, 0.2, 2.9, 2.1, 3.1, 1, random);
    for (const y of [4.6, 7.9]) for (const side of 'NESW') windows(m, side, rect, y, 2, 1.3, 2.6, 0.5, random);
    panel(m, 'S', rect, 0, 3.7, rect[2] - rect[0], 4, 0.1, 'trim');
    const z1 = rect[3];
    for (let step = 0; step < 6; step++) m.box(x - 8 + step * 1.3, 11 + step * 1.25, z1 - 1, x + 8 - step * 1.3, 12.25 + step * 1.25, z1, 'wall2');
    const o = 0.3;
    m.face([[rect[0] - o, 10.9, rect[3] - 1], [rect[2] + o, 10.9, rect[3] - 1], [rect[2] - 4, 16, 9.5 * T], [rect[0] + 4, 16, 9.5 * T]], 'roof');
    m.face([[rect[2] + o, 10.9, rect[1] - o], [rect[0] - o, 10.9, rect[1] - o], [rect[0] + 4, 16, 9.5 * T], [rect[2] - 4, 16, 9.5 * T]], 'roof');
    m.face([[rect[2] + o, 10.9, rect[3] - 1], [rect[2] + o, 10.9, rect[1] - o], [rect[2] - 4, 16, 9.5 * T]], 'roof');
    m.face([[rect[0] - o, 10.9, rect[1] - o], [rect[0] - o, 10.9, rect[3] - 1], [rect[0] + 4, 16, 9.5 * T]], 'roof');
    m.box(x - 2.2, 11, 9.3 * T, x + 2.2, 24, 9.3 * T + 4.4, 'wall');
    m.cylinder(x, 9.3 * T + 2.2, 24, 32, 3.4, 0, 'roof', 8);
    const tower = [x - 2.2, 9.3 * T, x + 2.2, 9.3 * T + 4.4];
    for (const side of 'NESW') {
      panel(m, side, tower, 0.9, 20, 3.5, 22.6, 0.06, 'trim');
      panel(m, side, tower, 2.1, 21.3, 2.3, 22.4, 0.1, '#182126');
      panel(m, side, tower, 2.1, 21.2, 3.0, 21.4, 0.1, '#182126');
    }
  });

  // Church: nave, apse and a green spire.
  house(20, 10, (m) => {
    const rect = [19.9 * T, 10.2 * T, 22.9 * T, 11.8 * T];
    const z = 11 * T;
    walls.push([...rect, 12], [19 * T, 10.45 * T, 19.9 * T, 11.55 * T, 30]);
    m.box(rect[0], 0, rect[1], rect[2], 9, rect[3], 'wall', 'NESW');
    for (const side of 'NS') windows(m, side, rect, 2, 5, 1.3, 4, 0.9, seeded(3));
    m.face([[rect[0] - 0.4, 8.8, rect[3] + 0.5], [rect[2] + 0.4, 8.8, rect[3] + 0.5], [rect[2] + 0.4, 17, z], [rect[0] - 0.4, 17, z]], 'roof');
    m.face([[rect[2] + 0.4, 8.8, rect[1] - 0.5], [rect[0] - 0.4, 8.8, rect[1] - 0.5], [rect[0] - 0.4, 17, z], [rect[2] + 0.4, 17, z]], 'roof');
    m.face([[rect[2], 9, rect[3]], [rect[2], 9, rect[1]], [rect[2], 16.8, z]], 'wall');
    const tower = [19.05 * T, 10.5 * T, 20 * T, 11.5 * T];
    m.box(tower[0], 0, tower[1], tower[2], 24, tower[3], 'wall2', 'NESWT');
    for (const side of 'NSW') windows(m, side, tower, 18, 3, 1.2, 3, 0, seeded(4));
    panel(m, 'W', tower, 4.4, 0, 7.6, 4, 0.06, 'door');
    m.cylinder(19.52 * T, z, 24, 42, 7.5, 0, 'roof', 8);
  });

  // The printing works: saw-tooth roof and a brick chimney.
  house(29, 22, (m) => {
    const rect = [27.05 * T, 22.05 * T, 31.95 * T, 23.9 * T];
    walls.push([...rect, 7]);
    m.box(rect[0], 0, rect[1], rect[2], 6, rect[3], 'wall', 'NESW');
    for (const side of 'NESW') windows(m, side, rect, 1.2, 3, 2.4, 3.6, 0.7, seeded(8));
    panel(m, 'N', rect, 27, 0, 31, 3.9, 0.12, 'door');
    for (let x = rect[0]; x < rect[2] - 1; x += 9.8) {
      const e = Math.min(x + 9.8, rect[2]);
      m.face([[x, 6, rect[3]], [x, 6, rect[1]], [x, 9.6, rect[1]], [x, 9.6, rect[3]]].reverse(), GLASS);
      m.face([[x, 9.6, rect[3]], [e, 6, rect[3]], [e, 6, rect[1]], [x, 9.6, rect[1]]], 'roof');
      m.face([[x, 6, rect[3]], [e, 6, rect[3]], [x, 9.6, rect[3]]], 'wall');
      m.face([[e, 6, rect[1]], [x, 6, rect[1]], [x, 9.6, rect[1]]], 'wall');
    }
    m.cylinder(31.4 * T, 23.4 * T, 0, 21, 1.5, 1, '#a4563d', 10);
  });

  // Brandner's tower is the one building that has always had its own colour: black glass.
  {
    const rect = [26.08 * T, 7.05 * T, 27 * T, 7.95 * T];
    const m = chunkAt(26.5 * T, 7.5 * T);
    walls.push([...rect, 38]);
    m.box(rect[0], 0, rect[1], rect[2], 38, rect[3], '#27343b');
    for (let y = 4; y < 37; y += 3) {
      for (const side of 'NESW') {
        const width = side === 'N' || side === 'S' ? rect[2] - rect[0] : rect[3] - rect[1];
        panel(m, side, rect, 0.5, y, width - 0.5, y + 2.1, 0.06, '#48616d');
        if (side !== 'N' && (y * 7 + side.charCodeAt(0)) % 3) panel(night, side, rect, 0.5, y, width - 0.5, y + 2.1, 0.1, '#cfe8ff');
      }
    }
  }

  // Kiosk, fountain, market stalls and café tables.
  const props = (x, z) => chunkAt(x, z);
  {
    const { x, z } = placeAt('kiosk');
    const m = props(x, z);
    const back = z - 2.4;
    m.box(x - 1.9, 0, back - 1.2, x + 1.9, 2.7, back + 1, '#b12e18');
    m.box(x - 1.6, 1.05, back + 1, x + 1.6, 2.2, back + 1.05, '#2c3a41', 'S');
    m.box(x - 1.9, 0.95, back + 1, x + 1.9, 1.05, back + 1.5, '#ffe9d2');
    m.box(x - 2.3, 2.7, back - 1.6, x + 2.3, 2.95, back + 2, '#efb32b');
    walls.push([x - 1.9, back - 1.2, x + 1.9, back + 1.4, 3]);

    const [fx, fz] = [13.5 * T, 11.4 * T];
    const f = props(fx, fz);
    f.cylinder(fx, fz, 0, 0.7, 3.2, 3.2, '#a8b4b9', 16, false);
    f.cylinder(fx, fz, 0, 0.55, 2.9, 2.9, '#6fb1c2', 16);
    f.cylinder(fx, fz, 0, 2.3, 0.45, 0.3, '#a8b4b9', 8);
    f.cylinder(fx, fz, 2.2, 2.5, 0.5, 1.2, '#a8b4b9', 12);
    posts.push([fx, fz, 3.4]);
    const stalls = [[11, 12.5], [11, 13.4], [12.2, 13.5], [14.8, 13.5], [16, 13.4], [16, 12.5]];
    stalls.forEach(([c, r], i) => {
      const [sx, sz] = [c * T, r * T];
      const s = props(sx, sz);
      const colour = INKS[i % 6];
      s.box(sx - 1.6, 0, sz - 0.8, sx + 1.6, 0.95, sz + 0.8, '#8a6a4a');
      for (let n = 0; n < 6; n++) s.box(sx - 1.4 + n * 0.48, 0.95, sz - 0.5, sx - 1 + n * 0.48, 1.18, sz + 0.5, ['#b12e18', '#efb32b', '#5f9150'][(n + i) % 3]);
      for (const [a, b] of [[-1.6, -1], [1.6, -1], [-1.6, 1], [1.6, 1]]) s.box(sx + a - 0.04, 0, sz + b - 0.04, sx + a + 0.04, 2.4, sz + b + 0.04, '#5d4630', 'NESW');
      for (let n = 0; n < 6; n++) {
        const a = sx - 1.9 + n * 0.64;
        const shade = n % 2 ? colour[1] : colour[0];
        s.face([[a, 2.3, sz + 1.3], [a + 0.64, 2.3, sz + 1.3], [a + 0.64, 2.9, sz], [a, 2.9, sz]], shade);
        s.face([[a + 0.64, 2.3, sz - 1.3], [a, 2.3, sz - 1.3], [a, 2.9, sz], [a + 0.64, 2.9, sz]], shade);
      }
      walls.push([sx - 1.7, sz - 1, sx + 1.7, sz + 1, 1]);
    });
    for (const [c, r] of [[10.35, 10.8], [10.35, 11.35], [10.75, 11.1], [10.75, 11.7]]) {
      const [tx, tz] = [c * T, r * T];
      const s = props(tx, tz);
      s.cylinder(tx, tz, 0, 0.72, 0.05, 0.05, '#3c4a50', 6, false);
      s.cylinder(tx, tz, 0.72, 0.78, 0.45, 0.45, '#f2f5f6', 10);
      s.cylinder(tx, tz, 0.78, 2.3, 0.03, 0.03, '#3c4a50', 5, false);
      s.cylinder(tx, tz, 2.1, 2.7, 1.5, 0, '#b12e18', 8);
      posts.push([tx, tz, 0.6]);
    }
  }

  /* ---------- Benches, flowers, bunting ---------- */

  {
    const random = seeded(77);
    const free = (x, z) => [...spots, ...Object.keys(PLACES).map(placeAt)].every((s) => Math.hypot(s.x - x, s.z - z) > 3.4) && posts.every(([a, b, r]) => Math.hypot(a - x, b - z) > r + 1.6) && walls.every(([a, b, d, e]) => x < a - 1.4 || x > d + 1.4 || z < b - 1.4 || z > e + 1.4);
    const bench = (x, z, along) => {
      const m = chunkAt(x, z);
      const [w, d] = along ? [0.95, 0.24] : [0.24, 0.95];
      m.box(x - w, 0.42, z - d, x + w, 0.5, z + d, '#a5713a');
      for (const s of [-0.75, 0.75]) m.box(x + (along ? s : 0) - 0.06, 0, z + (along ? 0 : s) - 0.06, x + (along ? s : 0) + 0.06, 0.42, z + (along ? 0 : s) + 0.06, '#3c4a50', 'NESW');
      posts.push([x, z, 0.55]);
    };
    const flowers = (x, z) => {
      const m = chunkAt(x, z);
      const blossom = ['#b12e18', '#f6b73c', '#f9b69b', '#ffffff', '#7a4bb0'][Math.floor(random() * 5)];
      m.cylinder(x, z, 0, 0.55, 0.62, 0.78, '#8f6a4f', 10, false);
      m.cylinder(x, z, 0.5, 0.75, 0.72, 0.5, '#4f8a4c', 10);
      for (let n = 0; n < 11; n++) {
        const [a, d] = [random() * 7, random() * 0.62];
        const [fx, fz] = [x + Math.sin(a) * d, z + Math.cos(a) * d];
        m.box(fx - 0.07, 0.7, fz - 0.07, fx + 0.07, 0.86 + random() * 0.14, fz + 0.07, blossom);
      }
      posts.push([x, z, 0.8]);
    };
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = tile(c, r);
        const [x, z] = centre(c, r);
        if (t === '.') {
          const [a, b] = [x + (random() - 0.5) * 7, z + (random() - 0.5) * 7];
          const kind = random();
          if (r === 15 || r === 19) {
            if (c % 3 === 0 && free(x, z)) bench(x, z + (r === 15 ? 4.2 : -4.2), true);
          } else if (kind < 0.42 && free(a, b)) flowers(a, b);
          else if (kind < 0.68 && free(a, b)) bench(a, b, random() < 0.5);
        }
        if (t === 'g') {
          const m = chunkAt(x, z);
          for (let n = 0; n < 7; n++) {
            const [a, b] = [x + (random() - 0.5) * 11, z + (random() - 0.5) * 11];
            m.box(a - 0.05, 0, b - 0.05, a + 0.05, 0.16 + random() * 0.14, b + 0.05, ['#ffffff', '#f6b73c', '#f9b69b'][n % 3], 'NESWT');
          }
        }
      }
    }
    // Strings of flags across the market square.
    for (const [x0, z0, x1, z1] of [[10.2, 10.3, 16.9, 13.9], [16.9, 10.3, 10.2, 13.9]].map((line) => line.map((v) => v * T))) {
      const count = 54;
      for (let n = 0; n < count; n++) {
        const at = (k) => [x0 + ((x1 - x0) * k) / count, 7.4 - Math.sin((k / count) * Math.PI) * 2.1, z0 + ((z1 - z0) * k) / count];
        const [a, b] = [at(n + 0.1), at(n + 0.9)];
        const tip = at(n + 0.5);
        tip[1] -= 0.75;
        const colour = INKS[n % 6][n % 2];
        const m = chunkAt(a[0], a[2]);
        m.face([a, tip, b], colour);
        m.face([b, tip, a], colour);
      }
      for (const [px, pz] of [[x0, z0], [x1, z1]]) {
        chunkAt(px, pz).cylinder(px, pz, 0, 7.6, 0.1, 0.07, '#3c4a50', 6);
        posts.push([px, pz, 0.15]);
      }
    }
  }

  /* ---------- Advertising columns ---------- */

  for (const { x, z } of spots) {
    const m = chunkAt(x, z);
    m.cylinder(x, z, 0, 0.35, 0.85, 0.8, '#7f8d93', 14, false);
    m.cylinder(x, z, 2.95, 3.2, 0.92, 0.92, '#4f5d63', 14, false);
    m.cylinder(x, z, 3.2, 3.8, 0.92, 0.1, '#4f5d63', 14);
    posts.push([x, z, 0.95]);
  }

  /* ---------- Trees, lamps, benches ---------- */

  const trees = [];
  const lamps = [];
  const clear = (x, z, d) =>
    spots.every((s) => Math.hypot(s.x - x, s.z - z) > d) && Object.keys(PLACES).every((k) => Math.hypot(placeAt(k).x - x, placeAt(k).z - z) > 4);
  const random = seeded(42);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = tile(c, r);
      const [x, z] = centre(c, r);
      const spot = (spread) => [x + (random() - 0.5) * spread, z + (random() - 0.5) * spread];
      const edge = c < 2 || c > COLS - 3 || r < 2 || r > ROWS - 4;
      if (t === 't' && edge) for (let n = 0; n < 2; n++) trees.push([...spot(10), 1 + random() * 0.7]);
      if (t === 'g') {
        const inPark = r > 20 && c > 9 && c < 17;
        if (random() < (inPark ? 0.9 : 0.55)) {
          const [a, b] = spot(7);
          if (clear(a, b, 3)) trees.push([a, b, 0.7 + random() * 0.5]);
        }
      }
      if (t === '.' && (r === 15 || r === 19) && c % 2 === 0) trees.push([x, z + (r === 15 ? 2.6 : -2.6), 0.75]);
      if (t === '+') {
        const road = DIRS.map(([dc, dr]) => isRoad(tile(c + dc, r + dr)));
        if (road.filter(Boolean).length === 2 && (c + r) % 2 === 0) {
          const s = (c + r) % 4 === 0 ? 1 : -1;
          const at = road[0] ? [x + s * 4, z] : [x, z + s * 4];
          if (clear(...at, 2)) lamps.push(at);
        }
      }
    }
  }
  for (const [x, z, s] of trees) posts.push([x, z, 0.35 * s]);
  for (const [x, z] of lamps) posts.push([x, z, 0.15]);

  const lit = new MeshLambertMaterial({ vertexColors: true });
  const place = new Matrix4();
  const stand = (geometry, material, list, matrix, shadow = true) => {
    const mesh = new InstancedMesh(geometry, material, list.length);
    list.forEach((item, i) => mesh.setMatrixAt(i, matrix(item, i)));
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    mesh.computeBoundingSphere();
    scene.add(mesh);
    return mesh;
  };
  const trunk = new CylinderGeometry(0.16, 0.26, 2.4, 6).translate(0, 1.2, 0);
  stand(trunk, new MeshLambertMaterial({ color: '#6b4d38' }), trees, ([x, z, s]) => place.makeScale(s, s, s).setPosition(x, 0, z));
  const greens = ['#4f8a4c', '#5d9a50', '#6ea657', '#3f7a4a'];
  const crown = new IcosahedronGeometry(1.75, 1).scale(1, 1.15, 1).translate(0, 3.7, 0);
  const crowns = stand(crown, new MeshLambertMaterial({ flatShading: true }), trees, ([x, z, s]) => place.makeScale(s, s, s).setPosition(x, 0, z));
  trees.forEach((_, i) => crowns.setColorAt(i, ink(greens[i % 4])));

  const lamp = new Mesher();
  lamp.cylinder(0, 0, 0, 3.6, 0.08, 0.05, '#2f3b40', 6, false);
  lamp.cylinder(0, 0, 4.05, 4.3, 0.3, 0.05, '#2f3b40', 6);
  stand(lamp.geometry(), lit, lamps, ([x, z]) => place.makeTranslation(x, 0, z));
  const bulbMaterial = new MeshBasicMaterial({ color: '#dfe6e9' });
  stand(new CylinderGeometry(0.22, 0.12, 0.45, 6).translate(0, 3.83, 0), bulbMaterial, lamps, ([x, z]) => place.makeTranslation(x, 0, z), false);
  const poolMaterial = new MeshBasicMaterial({ color: '#ffcf87', transparent: true, opacity: 0, depthWrite: false, map: glow() });
  const pools = stand(new PlaneGeometry(13, 13).rotateX(-Math.PI / 2), poolMaterial, lamps, ([x, z]) => place.makeTranslation(x, 0.06, z), false);
  pools.renderOrder = 1;

  /* ---------- Put it into the scene ---------- */

  for (const mesher of chunks.values()) {
    const mesh = new Mesh(mesher.geometry(), lit);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesher.mesh = mesh;
    scene.add(mesh);
  }
  const windowMaterial = new MeshBasicMaterial({ vertexColors: true });
  const windowMesh = new Mesh(night.geometry(), windowMaterial);
  windowMesh.visible = false;
  scene.add(windowMesh);

  addSigns(scene, signs, onWall);
  const posters = addPosters(scene, spots);

  /* ---------- Painting ---------- */

  const order = ['wall', 'wall2', 'door'];
  function paintHouse(house, stage) {
    const attribute = house.mesher.mesh.geometry.attributes.color;
    house.roles.forEach((role, i) => {
      if (!(role in BLANK)) return;
      const first = order.includes(role);
      const colour = ink(stage >= 2 || (stage === 1 && first) ? house.colours[role] : BLANK[role]);
      attribute.setXYZ(house.start + i, colour.r, colour.g, colour.b);
    });
    attribute.needsUpdate = true;
    house.done = stage;
  }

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
    },
    update(dt, darkness) {
      for (let i = waves.length - 1; i >= 0; i--) {
        waves[i].in -= dt;
        if (waves[i].in <= 0) paintHouse(...Object.values(waves.splice(i, 1)[0]).slice(0, 2));
      }
      windowMesh.visible = darkness > 0.35;
      poolMaterial.opacity = Math.max(0, darkness - 0.3) * 0.8;
      pools.visible = poolMaterial.opacity > 0.01;
      bulbMaterial.color.set(darkness > 0.35 ? '#fff0cf' : '#dfe6e9');
    },
  };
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

const quadMesh = (quads, texture, extra = {}) => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(quads.flatMap((q) => q.points.flat())), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(quads.flatMap((q) => q.points.flatMap((p, i) => q.normals?.[i] ?? q.normal))), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(quads.flatMap((q) => q.uv.flat())), 2));
  geometry.setIndex(quads.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((n) => n + i * 4)));
  return new Mesh(geometry, new MeshLambertMaterial({ map: texture, ...extra }));
};

const DISPLAY = '"Paytone One", "Rubik", system-ui, sans-serif';

function addSigns(scene, signs, onWall) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const g = canvas.getContext('2d');
  const rows = 12;
  const rowHeight = canvas.height / rows;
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
    const height = key === 'bahnhof' || key === 'rathaus' || key === 'druckerei' ? 1.6 : 1;
    const length = (width / rowHeight) * height;
    const { sign } = PLACES[key];
    let side = 'S';
    let rect;
    let base = 3;
    if (sign) {
      side = sign.side;
      rect = [sign.c * T + 0.5, sign.r * T + 0.5, (sign.c + 1) * T - 0.5, (sign.r + 1) * T - 0.5];
      if (key === 'druckerei') [rect, base] = [[27.05 * T, 22.05 * T, 31.95 * T, 23.9 * T], 4.25];
      if (key === 'rathaus') [rect, base] = [[11.1 * T, 9.1 * T, 15.9 * T, 9.95 * T], 3.35];
      if (key === 'brandner') [rect, base] = [[26.08 * T, 7.05 * T, 27 * T, 7.95 * T], 2.7];
    } else if (key === 'bahnhof') [rect, base] = [[3.3 * T, 3.35 * T, 8.7 * T, 3.9 * T], 5];
    else {
      const p = placeAt('kiosk');
      rect = [p.x - 2.3, p.z - 4, p.x + 2.3, p.z - 0.4];
      base = 2.55;
    }
    const wall = side === 'N' || side === 'S' ? rect[2] - rect[0] : rect[3] - rect[1];
    const mid = key === 'bahnhof' ? wall * 0.24 : wall / 2;
    const points = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]].map(([u, v]) => onWall(side, rect, mid + u * length, base + v * height, 0.16));
    const [v0, v1] = [1 - (y + rowHeight) / 1024, 1 - y / 1024];
    quads.push({ points, normal: [SIDES[side][0], 0, SIDES[side][1]], uv: [[0, v0], [width / 1024, v0], [width / 1024, v1], [0, v1]] });
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  scene.add(quadMesh(quads, texture, { emissive: '#ffffff', emissiveIntensity: 0.25, emissiveMap: texture }));
}

// Every column carries its poster three times around, from one texture shared by all.
function addPosters(scene, spots) {
  const across = 8;
  const size = 256;
  const down = Math.ceil(spots.length / across);
  const canvas = document.createElement('canvas');
  canvas.width = across * size;
  canvas.height = down * size;
  const g = canvas.getContext('2d');
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const quads = [];
  spots.forEach(({ x, z }, i) => {
    const [u0, v1] = [(i % across) / across, 1 - Math.floor(i / across) / down];
    const [du, dv] = [1 / across, 1 / down];
    const faces = 12;
    for (let n = 0; n < faces; n++) {
      const ring = (k, y) => [x + Math.sin((k / faces) * 2 * Math.PI) * 0.81, y, z + Math.cos((k / faces) * 2 * Math.PI) * 0.81];
      const out = (k) => [Math.sin((k / faces) * 2 * Math.PI), 0, Math.cos((k / faces) * 2 * Math.PI)];
      const part = (n % 4) / 4;
      quads.push({
        points: [ring(n, 0.35), ring(n + 1, 0.35), ring(n + 1, 2.95), ring(n, 2.95)],
        normals: [out(n), out(n + 1), out(n + 1), out(n)],
        uv: [[u0 + part * du, v1 - dv], [u0 + (part + 0.25) * du, v1 - dv], [u0 + (part + 0.25) * du, v1], [u0 + part * du, v1]],
      });
    }
  });
  const mesh = quadMesh(quads, texture);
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
      g.fillStyle = stage ? ground : '#f4f7f8';
      g.fillRect(x, y, size, size);
      const words = title.split(/[\s-]+/);
      const lines = words.reduce((list, word) => {
        if (list.length && (list.at(-1) + word).length < 9) list[list.length - 1] += ` ${word}`;
        else list.push(word);
        return list;
      }, []);
      const colour = stage >= 2 ? letter : stage ? mixed(ground, letter, 0.35) : '#cfd8dc';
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
