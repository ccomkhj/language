import { BufferAttribute, BufferGeometry, Color } from './vendor/three.js';

const colours = new Map();
export const ink = (hex) => {
  if (!colours.has(hex)) colours.set(hex, new Color(hex));
  return colours.get(hex);
};
export const mixed = (a, b, t) => `#${ink(a).clone().lerp(ink(b), t).getHexString()}`;

// Collects coloured faces and turns them into one geometry, so a whole street is one draw call.
export class Mesher {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.idx = [];
  }
  get count() {
    return this.pos.length / 3;
  }
  face(points, colour) {
    const c = typeof colour === 'string' ? ink(colour) : colour;
    const [a, b, d] = [points[0], points[1], points.at(-1)];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(...n) || 1;
    const start = this.count;
    for (const p of points) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0] / length, n[1] / length, n[2] / length);
      this.col.push(c.r, c.g, c.b);
    }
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
  // With four sides it stands square to the streets.
  cylinder(x, z, y0, y1, r0, r1, colour, n = 10, cap = true) {
    const turn = n === 4 ? Math.PI / 4 : 0;
    const ring = (r, y) => Array.from({ length: n }, (_, i) => [x + Math.sin((i / n) * 2 * Math.PI + turn) * r, y, z + Math.cos((i / n) * 2 * Math.PI + turn) * r]);
    const [low, high] = [ring(r0, y0), ring(r1, y1)];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.face(r1 < 0.001 ? [low[i], low[j], high[i]] : [low[i], low[j], high[j], high[i]], colour);
    }
    if (cap && r1 > 0.001) this.face(high, colour);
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
  // A flat ring standing in the (z, y) plane: bicycle tyres.
  ring(x, z, y, r0, r1, colour, n = 14) {
    const at = (r, i) => [x, y + Math.cos((i / n) * 2 * Math.PI) * r, z + Math.sin((i / n) * 2 * Math.PI) * r];
    for (let i = 0; i < n; i++) {
      const quad = [at(r0, i), at(r1, i), at(r1, i + 1), at(r0, i + 1)];
      this.face(quad, colour);
      this.face(quad.reverse(), colour);
    }
  }
  geometry() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    geometry.setIndex(new BufferAttribute(new Uint32Array(this.idx), 1));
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
