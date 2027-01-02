import { BufferAttribute, BufferGeometry, Color } from './vendor/three.js';

const colours = new Map();
export const ink = (hex) => {
  if (!colours.has(hex)) colours.set(hex, new Color(hex));
  return colours.get(hex);
};
export const mixed = (a, b, t) => `#${ink(a).clone().lerp(ink(b), t).getHexString()}`;

// Collects faces and turns them into one geometry, so a whole block of houses is one draw call.
// Every vertex knows its surface: layer of the scans, roughness, metal and how dark the corner is.
export class Mesher {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.srf = [];
    this.idx = [];
    this.keep = new Set();
    this.matters = false; // Small, but missed at a distance, like railings.
    this.use(16);
  }
  get count() {
    return this.pos.length / 3;
  }
  // Everything after this is made of this: layer, roughness (0.5 is as scanned), metal.
  use(layer, rough = 0.5, metal = 0) {
    this.layer = layer;
    this.rough = Math.round(rough * 255);
    this.metal = Math.round(metal * 255);
    return this;
  }
  // "shade" darkens corners: one number, or one for each point. "normals" makes round things round.
  face(points, colour, shade = 1, normals = null, around = null) {
    const c = typeof colour === 'string' ? ink(colour) : colour;
    const [a, b, d] = [points[0], points[1], points[points.length - 1]];
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(nx, ny, nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;
    const start = this.count;
    const hex = c.getHex();
    const [r, g, e] = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      this.pos.push(p[0], p[1], p[2]);
      if (normals) this.nor.push(normals[i][0] * 127, normals[i][1] * 127, normals[i][2] * 127, 0);
      else this.nor.push(nx * 127, ny * 127, nz * 127, 0);
      this.col.push(r, g, e, 255);
      this.srf.push(this.layer + (around ? around[i] * 32 : 0), this.rough, this.metal, (typeof shade === 'number' ? shade : shade[i]) * 255);
    }
    if (this.matters) for (let i = 2; i < points.length; i++) this.keep.add(this.idx.length / 3 + i - 2);
    for (let i = 2; i < points.length; i++) this.idx.push(start, start + i - 1, start + i);
  }
  // Counter-clockwise seen from outside. "sides" leaves out faces nobody can see.
  box(x0, y0, z0, x1, y1, z1, colour, sides = 'NESWT') {
    if (sides.includes('S')) this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], colour);
    if (sides.includes('N')) this.face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], colour);
    if (sides.includes('E')) this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], colour);
    if (sides.includes('W')) this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], colour);
    if (sides.includes('T')) this.face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], colour);
    if (sides.includes('B')) this.face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], colour);
  }
  // With four sides it stands square to the streets. Faces stay flat, so scans lie on it properly.
  cylinder(x, z, y0, y1, r0, r1, colour, n = 10, cap = true) {
    const turn = n === 4 ? Math.PI / 4 : 0;
    const ring = (r, y) => Array.from({ length: n }, (_, i) => [x + Math.sin((i / n) * 2 * Math.PI + turn) * r, y, z + Math.cos((i / n) * 2 * Math.PI + turn) * r]);
    const [low, high] = [ring(r0, y0), ring(r1, y1)];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.face(r1 < 0.001 ? [low[i], low[j], high[i]] : r0 < 0.001 ? [low[i], high[j], high[i]] : [low[i], low[j], high[j], high[i]], colour);
    }
    if (cap && r1 > 0.001) this.face(high, colour);
  }
  // A round body from a list of [radius, height], lit smoothly. For plain surfaces only.
  lathe(x, z, profile, colour, n = 10, from = 0, to = 2 * Math.PI) {
    const slope = profile.map((_, i) => {
      const [a, b] = [profile[Math.max(0, i - 1)], profile[Math.min(profile.length - 1, i + 1)]];
      const [dr, dy] = [b[0] - a[0], b[1] - a[1]];
      const l = Math.hypot(dr, dy) || 1;
      return [dy / l, -dr / l];
    });
    for (let i = 0; i + 1 < profile.length; i++) {
      for (let k = 0; k < n; k++) {
        const [a, b] = [from + ((to - from) * k) / n, from + ((to - from) * (k + 1)) / n];
        const at = (w, [r, y]) => [x + Math.sin(w) * r, y, z + Math.cos(w) * r];
        const out = (w, [o, u]) => [Math.sin(w) * o, u, Math.cos(w) * o];
        const [p, q] = [profile[i], profile[i + 1]];
        this.face([at(a, p), at(b, p), at(b, q), at(a, q)], colour, 1, [out(a, slope[i]), out(b, slope[i]), out(b, slope[i + 1]), out(a, slope[i + 1])]);
      }
    }
  }
  // A round bar between two points.
  bar(a, b, r, colour, n = 6, r2 = r) {
    const way = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...way) || 1;
    const w = way.map((v) => v / l);
    const side = Math.abs(w[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u = [w[1] * side[2] - w[2] * side[1], w[2] * side[0] - w[0] * side[2], w[0] * side[1] - w[1] * side[0]];
    const m = Math.hypot(...u);
    u = u.map((v) => v / m);
    const v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
    for (let k = 0; k < n; k++) {
      const out = (i) => {
        const t = (i / n) * 2 * Math.PI;
        return [0, 1, 2].map((d) => u[d] * Math.cos(t) + v[d] * Math.sin(t));
      };
      const [o, p] = [out(k), out(k + 1)];
      const at = (c, d, q) => [c[0] + d[0] * q, c[1] + d[1] * q, c[2] + d[2] * q];
      this.face([at(a, o, r), at(a, p, r), at(b, p, r2), at(b, o, r2)], colour, 1, [o, p, p, o], k < 7 ? [k, k + 1, k + 1, k] : null);
    }
  }
  // A tyre or a rim: a round tube bent into a circle that stands like a wheel.
  ring(x, y, z, inner, outer, colour, n = 20, k = 6) {
    const [r, t] = [(inner + outer) / 2, (outer - inner) / 2];
    const out = (a, b) => [Math.sin(b), Math.cos(b) * Math.sin(a), Math.cos(b) * Math.cos(a)];
    const at = (a, b) => [x + Math.sin(b) * t, y + Math.sin(a) * (r + Math.cos(b) * t), z + Math.cos(a) * (r + Math.cos(b) * t)];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < k; j++) {
        const [a, a2, b, b2] = [(i / n) * 2 * Math.PI, ((i + 1) / n) * 2 * Math.PI, (j / k) * 2 * Math.PI, ((j + 1) / k) * 2 * Math.PI];
        this.face([at(a, b), at(a, b2), at(a2, b2), at(a2, b)], colour, 1, [out(a, b), out(a, b2), out(a2, b2), out(a2, b)]);
      }
    }
  }
  // A side view (z, y) drawn counter-clockwise, pulled out across x.
  extrude(profile, x0, x1, colour) {
    const at = (x) => profile.map(([z, y]) => [x, y, z]);
    this.face(at(x0), colour);
    this.face(at(x1).reverse(), colour);
    profile.forEach(([z, y], i) => {
      const [z2, y2] = profile[(i + 1) % profile.length];
      this.face([[x0, y, z], [x1, y, z], [x1, y2, z2], [x0, y2, z2]], colour);
    });
  }
  // The largest triangles first. So whatever is far away can leave out its small parts by drawing only the beginning.
  sorted() {
    const { pos, idx } = this;
    const count = idx.length / 3;
    const area = new Float32Array(count);
    for (let t = 0; t < count; t++) {
      const [a, b, c] = [idx[t * 3] * 3, idx[t * 3 + 1] * 3, idx[t * 3 + 2] * 3];
      const [ux, uy, uz, vx, vy, vz] = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2], pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
      area[t] = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
      if (this.keep.has(t)) area[t] = Math.max(area[t], 0.2);
    }
    const order = Uint32Array.from({ length: count }, (_, i) => i).sort((a, b) => area[b] - area[a]);
    const index = new Uint32Array(idx.length);
    order.forEach((t, i) => index.set([idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]], i * 3));
    const until = (limit) => {
      let [low, high] = [0, count];
      while (low < high) {
        const mid = (low + high) >> 1;
        if (area[order[mid]] >= limit) low = mid + 1;
        else high = mid;
      }
      return low * 3;
    };
    return { index, until };
  }
  geometry(steps = null) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Int8Array(this.nor), 4, true));
    geometry.setAttribute('color', new BufferAttribute(new Uint8Array(this.col), 4, true));
    geometry.setAttribute('surf', new BufferAttribute(new Uint8Array(this.srf), 4));
    if (steps) {
      const { index, until } = this.sorted();
      geometry.setIndex(new BufferAttribute(index, 1));
      geometry.userData.steps = steps.map(until);
    } else geometry.setIndex(new BufferAttribute(new Uint32Array(this.idx), 1));
    geometry.computeBoundingSphere();
    return geometry;
  }
  // The lists are only needed while building.
  forget() {
    this.pos = this.nor = this.col = this.srf = this.idx = [];
    this.keep = new Set();
  }
}

// Window panes. They only carry size, kind and a number of their own; frame, room and light are drawn by the graphics chip.
export class Panes {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.uv = [];
    this.win = [];
  }
  get count() {
    return this.pos.length / 3;
  }
  face(points, colour, [w, h], kind, seed) {
    const [a, b, , d] = points;
    const [u, v] = [b.map((n, i) => n - a[i]), d.map((n, i) => n - a[i])];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    const c = ink(colour).getHex();
    points.forEach((p, i) => {
      this.pos.push(...p);
      this.nor.push((n[0] / l) * 127, (n[1] / l) * 127, (n[2] / l) * 127, 0);
      this.col.push((c >> 16) & 255, (c >> 8) & 255, c & 255, 255);
      this.uv.push(i === 1 || i === 2 ? 1 : 0, i > 1 ? 1 : 0);
      this.win.push(w, h, seed, kind);
    });
  }
  geometry() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Int8Array(this.nor), 4, true));
    geometry.setAttribute('color', new BufferAttribute(new Uint8Array(this.col), 4, true));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    geometry.setAttribute('win', new BufferAttribute(new Float32Array(this.win), 4));
    const index = [];
    for (let i = 0; i < this.count; i += 4) index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    geometry.setIndex(index);
    geometry.computeBoundingSphere();
    return geometry;
  }
}

// The same numbers on every visit, so the town always looks the same.
export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
