// Houses, built wall by wall: recessed windows, timber frames, cornices, balconies, shops, roofs.
import { LAYER } from './look.js';
import { ink, seeded } from './mesher.js';

export const PANE = { home: 0, shop: 1, office: 2, arch: 3, door: 4 };

// u runs along a wall from left to right seen from the street, v upwards, o towards the viewer.
export const onWall = (side, [x0, z0, x1, z1], u, v, o) =>
  side === 'S' ? [x0 + u, v, z1 + o] : side === 'N' ? [x1 - u, v, z0 - o] : side === 'E' ? [x1 + o, v, z1 - u] : [x0 - o, v, z0 + u];
export const widthOf = (side, rect) => (side === 'N' || side === 'S' ? rect[2] - rect[0] : rect[3] - rect[1]);

// What the parts of a house are made of: [layer, roughness, metal].
const MADE = {
  wall: [LAYER.plaster, 0.5, 0],
  wall2: [LAYER.stucco, 0.5, 0],
  base: [LAYER.concrete, 0.5, 0],
  trim: [LAYER.plaster, 0.42, 0],
  roof: [LAYER.slate, 0.5, 0],
  door: [LAYER.planks, 0.3, 0],
  beam: [LAYER.planks, 0.5, 0],
  sill: [LAYER.concrete, 0.45, 0],
  iron: [LAYER.plain, 0.45, 0.6],
};
// Unprinted: everything a poster has not reached yet is pale and grey.
export const BLANK = { wall: '#b9bab6', wall2: '#a9aba9', base: '#a3a5a3', trim: '#cbccc8', roof: '#c6cbd0', door: '#7f8587', beam: '#82817c', sill: '#b4b4b0', iron: '#3d4143' };

// One house. Remembers which corner belongs to which part, so it can be repainted later.
export class House {
  constructor(mesher, panes, colours, made = {}) {
    Object.assign(this, { mesher, panes, colours, made: { ...MADE, ...made }, start: mesher.count, paneStart: panes.count, roles: [], paneRoles: [] });
  }
  face(points, role, shade = 1, normals = null) {
    const made = this.made[role];
    if (made) this.mesher.use(...(role === 'roof' ? [LAYER.slate, 0.5, 0] : made));
    this.mesher.face(points, BLANK[role] ?? role, shade, normals);
    for (let i = 0; i < points.length; i++) this.roles.push(role);
  }
  use(...made) {
    this.mesher.use(...made);
    return this;
  }
  pane(points, size, kind, seed, role = 'trim') {
    this.panes.face(points, BLANK[role] ?? role, size, kind, seed);
    for (let i = 0; i < 4; i++) this.paneRoles.push(role);
  }
  // Stage 1 brings the walls, stage 2 roofs, doors and trim.
  paint(stage) {
    const first = ['wall', 'wall2', 'base'];
    const write = (attribute, start, roles, surf) => {
      const bytes = (hex) => ink(hex).getHex();
      const ready = {};
      roles.forEach((role, i) => {
        if (!(role in BLANK)) return;
        const done = stage >= 2 || (stage === 1 && first.includes(role));
        const hex = (ready[role] ??= bytes(done ? this.colours[role] : BLANK[role]));
        attribute.setXYZ(start + i, ((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
        if (surf && role === 'roof') surf.setX(start + i, done ? this.made.roof[0] : LAYER.slate);
      });
      attribute.needsUpdate = true;
    };
    const { color, surf } = this.mesher.mesh.geometry.attributes;
    write(color, this.start, this.roles, surf);
    surf.needsUpdate = true;
    write(this.panes.mesh.geometry.attributes.color, this.paneStart, this.paneRoles);
  }
}
for (const name of ['box', 'cylinder', 'lathe', 'bar', 'extrude']) {
  House.prototype[name] = function shape(...args) {
    return this.mesher.constructor.prototype[name].apply(this, args);
  };
}

/* ---------- Pieces of a wall ---------- */

export class Wall {
  constructor(house, side, rect, random) {
    Object.assign(this, { house, side, rect, random, width: widthOf(side, rect) });
  }
  at(u, v, o) {
    return onWall(this.side, this.rect, u, v, o);
  }
  quad(u0, v0, u1, v1, o, role, shade) {
    if (u1 - u0 < 0.005 || v1 - v0 < 0.005) return;
    this.house.face([this.at(u0, v0, o), this.at(u1, v0, o), this.at(u1, v1, o), this.at(u0, v1, o)], role, shade);
  }
  // Something that stands out from the wall.
  slab(u0, v0, u1, v1, o0, o1, role, sides = 'FTBLR') {
    const p = (u, v, o) => this.at(u, v, o);
    const h = this.house;
    if (sides.includes('F')) h.face([p(u0, v0, o1), p(u1, v0, o1), p(u1, v1, o1), p(u0, v1, o1)], role);
    if (sides.includes('T')) h.face([p(u0, v1, o1), p(u1, v1, o1), p(u1, v1, o0), p(u0, v1, o0)], role);
    if (sides.includes('B')) h.face([p(u0, v0, o0), p(u1, v0, o0), p(u1, v0, o1), p(u0, v0, o1)], role, 0.6);
    if (sides.includes('L')) h.face([p(u0, v0, o0), p(u0, v0, o1), p(u0, v1, o1), p(u0, v1, o0)], role, 0.9);
    if (sides.includes('R')) h.face([p(u1, v0, o1), p(u1, v0, o0), p(u1, v1, o0), p(u1, v1, o1)], role, 0.9);
  }
  // The inside of an opening and the pane at its back.
  hole(u0, v0, u1, v1, { depth = 0.17, kind = PANE.home, role = 'wall', frame = 'trim', floor = true } = {}) {
    const p = (u, v, o) => this.at(u, v, o);
    const h = this.house;
    h.face([p(u0, v0, 0), p(u0, v0, -depth), p(u0, v1, -depth), p(u0, v1, 0)], role, [0.85, 0.6, 0.5, 0.8]);
    h.face([p(u1, v0, -depth), p(u1, v0, 0), p(u1, v1, 0), p(u1, v1, -depth)], role, [0.6, 0.85, 0.8, 0.5]);
    h.face([p(u0, v1, -depth), p(u1, v1, -depth), p(u1, v1, 0), p(u0, v1, 0)], role, 0.5);
    if (floor) h.face([p(u0, v0, 0), p(u1, v0, 0), p(u1, v0, -depth), p(u0, v0, -depth)], role, 0.8);
    if (kind !== null) h.pane([p(u0, v0, -depth), p(u1, v0, -depth), p(u1, v1, -depth), p(u0, v1, -depth)], [u1 - u0, v1 - v0], kind, this.random(), frame);
  }
  // One storey: wall from v0 to v1 with openings [u0, v0, u1, v1, options], sorted from left to right.
  storey(v0, v1, openings, role = 'wall', shade = 1, from = 0, to = this.width) {
    let left = from;
    openings.forEach((o, i) => {
      const right = i + 1 < openings.length ? (o[2] + openings[i + 1][0]) / 2 : to;
      this.quad(left, v0, o[0], v1, 0, role, shade);
      this.quad(o[2], v0, right, v1, 0, role, shade);
      this.quad(o[0], v0, o[2], o[1], 0, role, shade);
      this.quad(o[0], o[3], o[2], v1, 0, role, shade);
      this.hole(o[0], o[1], o[2], o[3], { role, ...o[4] });
      left = right;
    });
    if (!openings.length) this.quad(from, v0, to, v1, 0, role, shade);
  }
  sill(u0, u1, v, out = 0.1) {
    this.slab(u0 - 0.07, v - 0.09, u1 + 0.07, v, 0, out, 'sill', 'FTB');
  }
  surround(u0, v0, u1, v1, w = 0.13, out = 0.05) {
    this.slab(u0 - w, v0, u0, v1, 0, out, 'trim', 'FL');
    this.slab(u1, v0, u1 + w, v1, 0, out, 'trim', 'FR');
    this.slab(u0 - w, v1, u1 + w, v1 + w * 1.3, 0, out + 0.02, 'trim', 'FTB');
  }
  door(u0, u1, h, { glass = true, steps = 0 } = {}) {
    const d = 0.3;
    const top = glass ? h - 0.55 : h;
    this.hole(u0, 0, u1, h, { depth: d, kind: null, role: 'base', floor: false });
    this.quad(u0, 0, u1, top, -d, 'door');
    const mid = (u0 + u1) / 2;
    const leaves = u1 - u0 > 1.25 ? [[u0, mid], [mid, u1]] : [[u0, u1]];
    for (const [a, b] of leaves) {
      for (const [y0, y1] of [[0.14, top * 0.42], [top * 0.46, top - 0.12]]) this.slab(a + 0.12, y0, b - 0.12, y1, -d, -d + 0.035, 'door', 'FTLR');
    }
    if (leaves.length > 1) this.slab(mid - 0.03, 0, mid + 0.03, top, -d, -d + 0.05, 'door', 'FLR');
    this.house.use(LAYER.plain, 0.25, 0.9);
    this.slab(mid + (leaves.length > 1 ? 0.08 : (u1 - u0) / 2 - 0.16), 0.98, mid + (leaves.length > 1 ? 0.12 : (u1 - u0) / 2 - 0.12), 1.2, -d, -d + 0.09, '#b8a77c', 'FTBLR');
    if (glass) {
      this.slab(u0, top - 0.05, u1, top + 0.05, -d, -d + 0.06, 'trim', 'FTB');
      this.house.pane([this.at(u0, top + 0.05, -d), this.at(u1, top + 0.05, -d), this.at(u1, h, -d), this.at(u0, h, -d)], [u1 - u0, h - top], PANE.door, this.random());
    }
    for (let i = 0; i < steps; i++) this.slab(u0 - 0.2, 0, u1 + 0.2, 0.13 * (steps - i), 0, 0.35 + i * 0.3, 'sill', 'FTLR');
  }
  railing(u0, u1, v0, v1, o, colour = 'iron', gap = 0.16) {
    const bar = (a, b, c, d) => this.slab(a, b, c, d, o - 0.02, o + 0.02, colour, 'FTLR');
    bar(u0, v1 - 0.05, u1, v1);
    bar(u0, v0 + 0.06, u1, v0 + 0.1);
    for (let u = u0; u <= u1 + 0.01; u += gap) this.slab(u - 0.012, v0 + 0.1, u + 0.012, v1 - 0.05, o - 0.012, o + 0.012, colour, 'FL');
  }
  balcony(u0, u1, v, out = 1.15, solid = false) {
    this.house.mesher.matters = true;
    this.slab(u0, v - 0.18, u1, v, 0, out, 'sill');
    if (solid) this.slab(u0, v, u1, v + 0.95, out - 0.08, out, 'wall2', 'FTB');
    else this.railing(u0 + 0.03, u1 - 0.03, v, v + 1, out - 0.05);
    for (const u of [u0 + 0.03, u1 - 0.03]) {
      if (solid) this.slab(u - 0.03, v, u + 0.03, v + 0.95, 0, out, 'wall2', 'TLR');
      else {
        this.slab(u - 0.02, v + 0.95, u + 0.02, v + 1, 0, out, 'iron', 'TLR');
        for (let o = 0.15; o < out - 0.1; o += 0.16) this.slab(u - 0.012, v, u + 0.012, v + 0.95, o - 0.012, o + 0.012, 'iron', 'FLR');
      }
    }
    this.house.mesher.matters = false;
  }
  flowerbox(u0, u1, v) {
    this.slab(u0, v, u1, v + 0.2, 0.06, 0.28, 'door', 'FBLR');
    const n = Math.max(1, Math.round((u1 - u0) / 0.75));
    const w = (u1 - u0) / n;
    for (let i = 0; i < n; i++) {
      for (const [low, tall, root, lean] of [[0.14, 0.5, 0.14, 0], [0.06, 0.42, 0.28, 0.09]]) {
        const [a, b] = [u0 + i * w - 0.06, u0 + (i + 1) * w + 0.06];
        this.house.blooms.push([this.at(a, v + low, root), this.at(b, v + low, root), this.at(b, v + low + tall, root + lean), this.at(a, v + low + tall, root + lean), this.random() < 0.5]);
      }
    }
  }
  // Cloth over a shop window, in two colours.
  awning(u0, u1, v, out = 1.5) {
    const n = Math.max(2, Math.round((u1 - u0) / 0.32));
    const w = (u1 - u0) / n;
    this.house.use(LAYER.plain, 0.85);
    for (let i = 0; i < n; i++) {
      const [a, b] = [u0 + i * w, u0 + (i + 1) * w];
      const role = i % 2 ? '#dcd6c8' : 'wall2';
      const [p, q, r, s] = [this.at(a, v - 0.55, out), this.at(b, v - 0.55, out), this.at(b, v, 0.03), this.at(a, v, 0.03)];
      this.house.face([p, q, r, s], role);
      this.house.face([s, r, q, p], role, 0.55);
      this.slab(a, v - 0.75, b, v - 0.55, out - 0.01, out, role, 'F');
      this.house.face([this.at(b, v - 0.75, out - 0.01), this.at(a, v - 0.75, out - 0.01), this.at(a, v - 0.55, out - 0.01), this.at(b, v - 0.55, out - 0.01)], role, 0.55);
    }
  }
  downpipe(u, v) {
    const a = this.at(u, 0.15, 0.09);
    const b = this.at(u, v, 0.09);
    this.house.use(LAYER.plain, 0.4, 0.7);
    this.house.bar(a, b, 0.05, '#7d8383', 6);
  }
}

/* ---------- Roofs ---------- */

// A sloping plane with thickness: a and b along the eaves, c and d along the ridge.
function slope(h, a, b, c, d, thick = 0.16) {
  const low = (p) => [p[0], p[1] - thick, p[2]];
  h.face([a, b, c, d], 'roof');
  h.face([low(d), low(c), low(b), low(a)], 'beam', 0.5);
  h.face([low(a), low(b), b, a], 'trim', 0.9);
  h.face([low(b), low(c), c, b], 'trim', 0.9);
  h.face([low(d), low(a), a, d], 'trim', 0.9);
}
function gutter(h, a, b) {
  h.use(LAYER.plain, 0.4, 0.7);
  h.bar(a, b, 0.07, '#8a8f8e', 6);
}
function ridge(h, a, b) {
  h.use(LAYER.plain, 0.8);
  h.bar(a, b, 0.11, 'roof', 6);
}
function chimney(h, x, z, y0, y1) {
  h.use(LAYER.brick, 0.5);
  h.box(x - 0.42, y0, z - 0.32, x + 0.42, y1, z + 0.32, '#c9beb8', 'NESW');
  h.use(LAYER.concrete, 0.5);
  h.box(x - 0.5, y1, z - 0.4, x + 0.5, y1 + 0.12, z + 0.4, '#b9b5ae', 'NESWTB');
  h.use(LAYER.plain, 0.7);
  for (const s of [-0.2, 0.2]) h.cylinder(x + s, z, y1 + 0.12, y1 + 0.5, 0.11, 0.1, '#9a5a42', 8);
}

const STYLE = {
  F: { floor: 2.9, floors: [2, 3], gap: 2.05, win: [1, 1.3] },
  A: { floor: 3.5, floors: [3, 4], gap: 2.5, win: [1.1, 2] },
  M: { floor: 3.3, floors: [4, 7], gap: 2.75, win: [2.1, 1.9] },
};

// One house on its tile. "open" are the sides towards a street or a court, "signed" sides carry a name.
export function buildHouse(h, kind, [x, z], { open, signed, seed, neighbours }) {
  const random = seeded(seed);
  const { floor, floors, gap, win } = STYLE[kind];
  const levels = floors[0] + Math.floor(random() * (floors[1] - floors[0] + 1));
  const height = levels * floor + (kind === 'A' ? 0.9 : 0.5);
  const inset = (side) => (open.includes(side) ? (signed.has(side) ? 0.5 : 0.5 + random() * 0.25) : 0);
  const base = [x - 6 + inset('W'), z - 6 + inset('N'), x + 6 - inset('E'), z + 6 - inset('S')];
  const grown = (by) => [base[0] - (open.includes('W') ? by : 0), base[1] - (open.includes('N') ? by : 0), base[2] + (open.includes('E') ? by : 0), base[3] + (open.includes('S') ? by : 0)];
  const jetty = kind === 'F' ? 0.24 : 0;
  const rects = Array.from({ length: levels }, (_, level) => grown(level ? jetty : 0));
  const top = rects.at(-1);

  for (const side of 'NESW') {
    if (!open.includes(side)) {
      // Party walls show only where the neighbour is lower or stands back.
      const w = new Wall(h, side, top, random);
      w.quad(0, 0, w.width, height, 0, 'wall2', [0.7, 0.7, 1, 1]);
      continue;
    }
    const style = Math.floor(random() * 3);
    const shop = signed.has(side) || random() < (kind === 'A' ? 0.62 : 0.5);
    const ground = new Wall(h, side, rects[0], random);
    const columns = Math.floor((ground.width - 0.8) / gap);
    const start = (ground.width - (columns - 1) * gap) / 2;
    const entrance = Math.floor(random() * columns);
    const bay = kind === 'A' && levels > 2 && !signed.has(side) && random() < 0.4 ? 1 + Math.floor(random() * (columns - 2)) : -1;

    for (let level = 0; level < levels; level++) {
      const w = new Wall(h, side, rects[level], random);
      const shift = (w.width - ground.width) / 2;
      const [v0, v1] = [level * floor, level === levels - 1 ? height : (level + 1) * floor];
      const openings = [];
      const doors = [];
      for (let n = 0; n < columns; n++) {
        const u = start + shift + n * gap;
        if (!level && n === entrance) {
          const [a, b, t] = [u - 0.62, u + 0.62, kind === 'A' ? 2.85 : 2.35];
          openings.push([a, 0, b, t, { kind: null, depth: 0.01, floor: false }]);
          doors.push([a, b, t]);
        } else if (!level && shop) openings.push([u - gap / 2 + 0.14, 0.45, u + gap / 2 - 0.14, kind === 'F' ? 2.3 : 2.7, { kind: PANE.shop, depth: 0.12, frame: 'door' }]);
        else {
          const v = v0 + (level ? 0.85 : 1);
          openings.push([u - win[0] / 2, v, u + win[0] / 2, v + win[1], { kind: kind === 'M' ? PANE.office : PANE.home }]);
        }
      }
      const role = level ? (kind === 'F' ? 'wall' : 'wall') : kind === 'F' ? 'wall2' : 'base';
      w.storey(v0, v1, openings, role, level === levels - 1 ? [1, 1, 0.72, 0.72] : 1);
      for (const [a, b, t] of doors) w.door(a, b, t, { steps: 1 });

      for (const [a, b, c, d, o] of openings) {
        if (o.kind === null || o.kind === PANE.shop) continue;
        if (kind !== 'M') w.sill(a, c, b);
        const column = Math.round(((a + c) / 2 - start - shift) / gap);
        if (kind === 'A') {
          w.surround(a, b, c, d);
          if (level === 1) w.slab(a - 0.28, d + 0.3, c + 0.28, d + 0.42, 0, 0.2, 'trim', 'FTBLR');
          if (level && column === bay) w.balcony(a - 0.45, c + 0.45, v0 + 0.12);
          else if (level && style === 1) w.railing(a, c, b, b + 0.5, 0.06, 'iron', 0.13);
        }
        if (kind === 'F') {
          if (level && style < 2) for (const s of [a - 0.52, c + 0.06]) {
            w.slab(s, b - 0.02, s + 0.46, d + 0.02, 0.02, 0.07, 'door', 'FTLR');
            w.slab(s + 0.06, b + 0.08, s + 0.4, (b + d) / 2 - 0.05, 0.07, 0.085, 'door', 'FT');
            w.slab(s + 0.06, (b + d) / 2 + 0.05, s + 0.4, d - 0.08, 0.07, 0.085, 'door', 'FT');
          }
          if (level && random() < 0.55) w.flowerbox(a, c, b - 0.16);
        }
      }

      if (kind === 'F') {
        // The timber frame: sill beam, posts, braces.
        if (level) {
          w.slab(-0.03, v0 - 0.2, w.width + 0.03, v0 + 0.12, -jetty - 0.02, 0.07, 'beam');
          for (let u = 0.15; u < w.width; u += 0.9) w.slab(u, v0 - 0.34, u + 0.16, v0 - 0.2, -jetty, 0.1, 'beam', 'FBLR');
          const posts = [0.09];
          for (let n = 0; n < columns; n++) posts.push(start + shift + n * gap - win[0] / 2 - (style < 2 ? 0.6 : 0.1), start + shift + n * gap + win[0] / 2 + (style < 2 ? 0.6 : 0.1));
          posts.push(w.width - 0.09);
          for (const u of posts) w.slab(u - 0.09, v0 + 0.12, u + 0.09, v1, 0, 0.045, 'beam', 'FLR');
          w.slab(0, v1 - 0.18, w.width, v1, 0, 0.055, 'beam', 'FTB');
          w.slab(0, v0 + 0.72, w.width, v0 + 0.84, 0, 0.03, 'beam', 'FT');
          for (let n = 0; n < columns; n++) {
            const u = start + shift + n * gap;
            const [a, b] = [u - win[0] / 2 + 0.02, u + win[0] / 2 - 0.02];
            const cross = (u0, y0, u1, y1) => {
              const [du, dv] = [u1 - u0, y1 - y0];
              const l = Math.hypot(du, dv);
              const [nu, nv] = [(-dv / l) * 0.06, (du / l) * 0.06];
              h.face([w.at(u0 - nu, y0 - nv, 0.035), w.at(u1 - nu, y1 - nv, 0.035), w.at(u1 + nu, y1 + nv, 0.035), w.at(u0 + nu, y0 + nv, 0.035)], 'beam');
            };
            cross(a, v0 + 0.12, b, v0 + 0.72);
            if (style !== 1) cross(a, v0 + 0.72, b, v0 + 0.12);
          }
        }
      } else if (kind === 'A') {
        if (level === 1) w.slab(-0.05, v0 - 0.18, w.width + 0.05, v0 + 0.1, 0, 0.2, 'trim', 'FTBLR');
        else if (level) w.slab(0, v0 - 0.02, w.width, v0 + 0.1, 0, 0.07, 'trim', 'FTB');
        // Blocks at the corners and, below, lines like courses of stone.
        if (level) for (let y = v0 + 0.15, i = 0; y < v1 - 0.4; y += 0.42, i++) for (const u of [0, 1]) {
          const l = i % 2 ? 0.5 : 0.34;
          w.slab(u ? w.width - l : 0, y, u ? w.width : l, y + 0.36, 0, 0.04, 'trim', 'FTLR');
        }
      } else if (!level) {
        // The base course is darker, tiled, and carries the doors' canopies.
        if (!shop) w.slab(0, v0, w.width, v0 + 0.95, 0, 0.06, 'base', 'FT');
        for (const [a, b] of doors) w.slab(a - 0.5, 2.62, b + 0.5, 2.78, 0, 1.1, 'trim', 'FTBLR');
      } else if (level && style < 2) {
        for (const [a, b, c] of openings) w.slab(a - 0.06, b - 0.07, c + 0.06, b, 0, 0.09, 'trim', 'FTB');
        w.slab(0, v0 - 0.05, w.width, v0 + 0.05, 0, 0.035, 'trim', 'FTB');
        const loggia = openings.filter((_, i) => i % 2 === (style ? 1 : 0));
        for (const [a, b, c] of loggia) w.balcony(a - 0.15, c + 0.15, b - 0.5, 1.2, style === 1);
      } else if (kind === 'M' && level) {
        w.slab(0, v0 - 0.12, w.width, v0 + 0.12, 0, 0.1, 'trim', 'FTB');
        for (const [a, b, c] of openings) {
          w.slab(a - 0.06, b - 0.07, c + 0.06, b, 0, 0.12, 'trim', 'FTB');
          const extra = random();
          if (extra < 0.12) {
            // An air conditioner under the window.
            w.slab(a + 0.1, b - 0.72, a + 0.85, b - 0.2, 0.05, 0.38, 'sill', 'FTBLR');
            w.slab(a + 0.2, b - 0.64, a + 0.62, b - 0.28, 0.38, 0.39, 'base', 'F');
          }
        }
        for (let u = start + shift + gap / 2; u < w.width - 1; u += gap) w.slab(u - 0.09, v0 + 0.12, u + 0.09, v1 - 0.12, 0, 0.09, 'sill', 'FLR');
        // Coloured panels between the windows, or under them.
        openings.forEach(([a, b, c, d], i) => {
          const next = openings[i + 1]?.[0];
          if (style === 0 && next) w.slab(c, b, next, d, 0, 0.03, 'door', 'F');
          if (style === 1) w.slab(a, v0 + 0.16, c, b - 0.04, 0, 0.04, 'door', 'FTLR');
        });
      }
    }

    const wall = new Wall(h, side, rects[0], random);
    if (shop) {
      const y = kind === 'F' ? 2.62 : 3.1;
      wall.slab(0.25, y - 0.24, wall.width - 0.25, y + 0.12, 0, 0.12, 'door', 'FTBLR');
      if (!signed.has(side)) {
        const [a, b] = entrance > columns / 2 ? [0.4, start + entrance * gap - gap / 2] : [start + entrance * gap + gap / 2, wall.width - 0.4];
        if (b - a > 1.5) wall.awning(a, b, y - 0.1, 1.35);
      }
    } else wall.slab(0, 0, wall.width, 0.42, 0, 0.05, 'sill', 'FT');
    const last = new Wall(h, side, top, random);
    if (kind === 'A') {
      // The main cornice with its brackets.
      last.slab(-0.1, height - 0.5, last.width + 0.1, height - 0.3, 0, 0.18, 'trim');
      last.slab(-0.25, height - 0.3, last.width + 0.25, height, 0, 0.42, 'trim');
      for (let u = 0.3; u < last.width; u += 0.62) last.slab(u, height - 0.52, u + 0.14, height - 0.3, 0.1, 0.36, 'trim', 'FBLR');
    }
    if (!signed.has(side)) ground.downpipe(ground.width - 0.16, kind === 'F' ? floor - 0.35 : height - 0.55);
  }

  /* Roofs: the old town turns its gables to the street, tenements their eaves. */
  const [x0, z0, x1, z1] = top;
  const y = height;
  if (kind === 'M') {
    h.use(LAYER.gravel, 0.5);
    h.face([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], '#b6b4ae');
    for (const [a, b, d, e] of [[x0, z0, x1, z0 + 0.3], [x0, z1 - 0.3, x1, z1], [x0, z0 + 0.3, x0 + 0.3, z1 - 0.3], [x1 - 0.3, z0 + 0.3, x1, z1 - 0.3]]) h.box(a, y, b, d, y + 0.6, e, 'trim');
    h.box(x - 2, y, z - 1.5, x + 1, y + 2.4, z + 1.5, 'wall2');
    h.use(LAYER.plain, 0.5, 0.5);
    for (let i = 0; i < 3; i++) h.box(x + 2 + (i % 2) * 1.2, y + 0.2, z - 3 + i * 1.9, x + 2.9 + (i % 2) * 1.2, y + 1.1, z - 1.9 + i * 1.9, '#a3a8a8');
    h.cylinder(x - 1.2, z + 1, y + 2.4, y + 5.2, 0.04, 0.02, '#4c5050', 5);
    return { rect: base, height };
  }
  const o = kind === 'F' ? 0.45 : 0.3;
  const ns = open.filter((s) => 'NS'.includes(s));
  const ew = open.filter((s) => 'EW'.includes(s));
  const corner = ns.length && ew.length;
  const alongZ = kind === 'F' ? ns.length > 0 : !ns.length;
  const peak = y + (kind === 'F' ? 5.2 : 3.4);
  const eave = y - 0.22;
  // Windows and timbers of a gable towards the street. They sit in front of the wall.
  function gable(side) {
    const w = new Wall(h, side, top, random);
    const mid = w.width / 2;
    const half = w.width / 2;
    for (const [u, v, a, b] of [[mid, y + 0.95, 0.9, 1.2], [mid, y + 3, 0.6, 0.7]]) {
      if (v + b > peak - 0.5) continue;
      w.slab(u - a / 2 - 0.1, v - 0.1, u + a / 2 + 0.1, v + b + 0.1, 0, 0.09, kind === 'F' ? 'beam' : 'trim', 'FTBLR');
      h.pane([w.at(u - a / 2, v, 0.1), w.at(u + a / 2, v, 0.1), w.at(u + a / 2, v + b, 0.1), w.at(u - a / 2, v + b, 0.1)], [a, b], PANE.home, random());
    }
    if (kind !== 'F') return;
    for (const v of [0.02, 2.45]) {
      const reach = half * (1 - (v + 0.2) / (peak - 0.3 - y)) - 0.05;
      w.slab(mid - reach, y + v, mid + reach, y + v + 0.2, 0, 0.06, 'beam', 'FTB');
    }
    for (const s of [-1, 1]) for (const d of [1.2, 2.5, 3.8]) {
      const rise = (peak - 0.3 - y) * (1 - (d + 0.1) / half);
      if (rise > 0.4) w.slab(mid + s * d - 0.09, y + 0.2, mid + s * d + 0.09, y + rise, 0, 0.045, 'beam', 'FLR');
    }
  }
  if (corner) {
    const p = [x, peak, z];
    const q = [[x0 - o, y, z1 + o], [x1 + o, y, z1 + o], [x1 + o, y, z0 - o], [x0 - o, y, z0 - o]];
    q.forEach((a, i) => {
      const b = q[(i + 1) % 4];
      h.face([a, b, p], 'roof');
      ridge(h, a, p);
      gutter(h, a, b);
    });
    h.face([q[3], q[2], q[1], q[0]], 'beam', 0.5);
    h.use(LAYER.plain, 0.35, 0.8);
    h.lathe(x, z, [[0.16, peak - 0.1], [0.05, peak + 0.3], [0.13, peak + 0.5], [0.02, peak + 0.7], [0.005, peak + 1.3]], '#6d7270', 8);
  } else if (alongZ) {
    // Towards a neighbour the roof stops at the party wall, where both meet in a valley.
    const [r0, r1] = [open.includes('W') ? o : 0, open.includes('E') ? o : 0];
    const low = (over) => (over ? eave : y + 0.14);
    slope(h, [x1 + r1, low(r1), z1 + o], [x1 + r1, low(r1), z0 - o], [x, peak, z0 - o], [x, peak, z1 + o]);
    slope(h, [x0 - r0, low(r0), z0 - o], [x0 - r0, low(r0), z1 + o], [x, peak, z1 + o], [x, peak, z0 - o]);
    ridge(h, [x, peak + 0.02, z0 - o], [x, peak + 0.02, z1 + o]);
    if (r1) gutter(h, [x1 + o, eave - 0.05, z0 - o], [x1 + o, eave - 0.05, z1 + o]);
    if (r0) gutter(h, [x0 - o, eave - 0.05, z0 - o], [x0 - o, eave - 0.05, z1 + o]);
    h.face([[x0, y, z1], [x1, y, z1], [x, peak - 0.3, z1]], 'wall', [1, 1, 0.75]);
    h.face([[x1, y, z0], [x0, y, z0], [x, peak - 0.3, z0]], 'wall', [1, 1, 0.75]);
    for (const side of ns) gable(side);
  } else {
    const [r0, r1] = [open.includes('N') ? o : 0, open.includes('S') ? o : 0];
    const [g0, g1] = [open.includes('W') ? o : 0, open.includes('E') ? o : 0];
    const low = (over) => (over ? eave : y + 0.14);
    slope(h, [x0 - g0, low(r1), z1 + r1], [x1 + g1, low(r1), z1 + r1], [x1 + g1, peak, z], [x0 - g0, peak, z]);
    slope(h, [x1 + g1, low(r0), z0 - r0], [x0 - g0, low(r0), z0 - r0], [x0 - g0, peak, z], [x1 + g1, peak, z]);
    ridge(h, [x0 - g0, peak + 0.02, z], [x1 + g1, peak + 0.02, z]);
    if (r1) gutter(h, [x0 - g0, eave - 0.05, z1 + o], [x1 + g1, eave - 0.05, z1 + o]);
    if (r0) gutter(h, [x0 - g0, eave - 0.05, z0 - o], [x1 + g1, eave - 0.05, z0 - o]);
    h.face([[x1, y, z1], [x1, y, z0], [x1, peak - 0.3, z]], g1 ? 'wall' : 'wall2', [1, 1, 0.75]);
    h.face([[x0, y, z0], [x0, y, z1], [x0, peak - 0.3, z]], g0 ? 'wall' : 'wall2', [1, 1, 0.75]);
    for (const side of ew) gable(side);
  }
  if (kind === 'A') dormers(h, { x, z, top, y, peak, sides: corner ? open : alongZ ? ['E', 'W'] : ['N', 'S'], random, corner });
  chimney(h, x + (random() < 0.5 ? 2.2 : -2.2), z + (random() < 0.5 ? 1.4 : -1.4), y + 0.8, peak + 0.5);
  return { rect: base, height };
}

function dormers(h, { top, y, peak, sides, random, corner }) {
  for (const side of sides) {
    const w = new Wall(h, side, top, random);
    const depth = widthOf(side === 'N' || side === 'S' ? 'E' : 'N', top) / 2;
    const rise = (peak - y) / depth; // How fast the roof climbs away from the street.
    for (const u of corner ? [w.width / 2] : [w.width * 0.25, w.width * 0.5, w.width * 0.75]) {
      const [o, b, t, half] = [-1, y + rise * 1, y + rise + 1.5, 0.62];
      const back = -(t - y) / rise;
      const p = (du, v, out) => w.at(u + du, v, out);
      h.face([p(-half, b - 0.3, o), p(half, b - 0.3, o), p(half, t, o), p(-half, t, o)], 'trim');
      h.pane([p(-0.42, b + 0.12, o + 0.03), p(0.42, b + 0.12, o + 0.03), p(0.42, t - 0.1, o + 0.03), p(-0.42, t - 0.1, o + 0.03)], [0.84, t - b - 0.22], PANE.home, random());
      h.face([p(half, b - 0.3, o), p(half, t, back), p(half, t, o)], 'wall2', 0.9);
      h.face([p(-half, t, back), p(-half, b - 0.3, o), p(-half, t, o)], 'wall2', 0.9);
      const e = half + 0.16;
      const q = -(t + 0.5 - y) / rise;
      h.face([p(-half, t, o), p(half, t, o), p(0, t + 0.5, o)], 'trim');
      h.face([p(e, t - 0.1, o + 0.2), p(e, t - 0.1, back), p(0, t + 0.55, q), p(0, t + 0.55, o + 0.2)], 'roof');
      h.face([p(-e, t - 0.1, back), p(-e, t - 0.1, o + 0.2), p(0, t + 0.55, o + 0.2), p(0, t + 0.55, q)], 'roof');
    }
  }
}

// Rows of windows on a big building.
export function rows(h, side, rect, random, { from = 0, to, levels, gap, size, kind = PANE.home, role = 'wall', doors = [], sill = true, trim = true }) {
  const w = new Wall(h, side, rect, random);
  const count = Math.floor((w.width - 1) / gap);
  const start = (w.width - (count - 1) * gap) / 2;
  let low = from;
  levels.forEach((v, i) => {
    const high = i + 1 < levels.length ? (v + size[1] + levels[i + 1]) / 2 : to;
    const openings = [];
    for (let n = 0; n < count; n++) {
      const u = start + n * gap;
      if (!i && doors.some(([a, b]) => u + size[0] / 2 > a - 0.2 && u - size[0] / 2 < b + 0.2)) continue;
      openings.push([u - size[0] / 2, v, u + size[0] / 2, v + size[1], { kind, depth: 0.25 }]);
    }
    if (!i) for (const [a, b, t] of doors) openings.push([a, 0, b, t, { kind: null, depth: 0.01, floor: false }]);
    openings.sort((a, b) => a[0] - b[0]);
    w.storey(low, high, openings, role);
    for (const [a, b, c, d, o] of openings) {
      if (o.kind === null) w.door(a, c, d, { steps: 2 });
      else {
        if (sill) w.sill(a, c, b, 0.14);
        if (trim) w.surround(a, b, c, d, 0.18, 0.08);
      }
    }
    low = high;
  });
  return w;
}
export { ridge, gutter, chimney };
