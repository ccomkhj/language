// Traffic and passers-by. Both follow the road tiles and are moved near the player when they
// have been left behind, so a small number is enough to fill the streets.
import { COLS, DIRS, ROWS, T, WALK, centre, isRoad, tile } from './map.mjs';
import { randomLook } from './people.js';

const LANE = 1.8;
const right = ([dx, dz]) => [-dz, dx];
const roads = [];
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (isRoad(tile(c, r))) roads.push([c, r]);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const exits = (c, r, from) =>
  [0, 1, 2, 3].filter((d) => d !== (from + 2) % 4 && isRoad(tile(c + DIRS[d][0], r + DIRS[d][1])));

// A road tile between "near" and "far" metres from the player, out of view if possible.
// People who spend time on a square: pairs in conversation, others strolling about.
export class Strollers {
  constructor(areas, blocked) {
    this.blocked = blocked;
    this.people = areas.flatMap(({ x, z, w, d, pairs, strolling }) => {
      const spot = () => {
        for (let tries = 0; tries < 30; tries++) {
          const at = [x + Math.random() * w, z + Math.random() * d];
          if (!blocked(...at, 1)) return at;
        }
        return [x + w / 2, z + d / 2];
      };
      const person = ([px, pz]) => ({ look: randomLook(), x: px, y: 0, z: pz, yaw: 0, phase: Math.random() * 6, stride: 0, size: 0.93 + Math.random() * 0.12, pace: 0.9 + Math.random() * 0.5, spot });
      const talking = Array.from({ length: pairs }, () => {
        const at = spot();
        const a = Math.random() * 7;
        const both = [person(at), person([at[0] + Math.sin(a) * 1.15, at[1] + Math.cos(a) * 1.15])];
        both.forEach((p, i) => Object.assign(p, { yaw: a + i * Math.PI, turn: i * 4 + Math.random() * 2, chats: true }));
        return both;
      }).flat();
      return [...talking, ...Array.from({ length: strolling }, () => Object.assign(person(spot()), { wait: Math.random() * 4 }))];
    });
  }
  update(dt, player) {
    for (const p of this.people) {
      if (p.chats) {
        p.turn = (p.turn + dt) % 8;
        p.pose = p.turn < 4 ? 'talk' : 'idle';
        continue;
      }
      p.pose = 'walk';
      p.stride = 0;
      if ((p.wait -= dt) > 0) continue;
      p.to ??= p.spot();
      const [dx, dz] = [p.to[0] - p.x, p.to[1] - p.z];
      const d = Math.hypot(dx, dz);
      const [nx, nz] = [p.x + (dx / d) * p.pace * dt, p.z + (dz / d) * p.pace * dt];
      const inTheWay = Math.hypot(nx - player.x, nz - player.z) < 1.1;
      if (d < 0.4 || inTheWay || this.blocked(nx, nz, 0.35)) {
        Object.assign(p, { to: null, wait: d < 0.4 ? 1 + Math.random() * 5 : 0.3 });
        continue;
      }
      const yaw = Math.atan2(dx, dz);
      p.yaw += Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw)) * Math.min(1, dt * 5);
      Object.assign(p, { x: nx, z: nz, stride: p.pace / 1.9 });
      p.phase += p.pace * dt * 4.3;
    }
  }
}

function spawnTile(player, view, near, far) {
  let fallback = null;
  // Most of them belong in the street the player is in, where they can be seen.
  const [pc, pr] = [Math.floor(player.x / T), Math.floor(player.z / T)];
  const here = Math.random() < 0.6;
  for (let tries = 0; tries < 60; tries++) {
    const [c, r] = pick(roads);
    if (here && tries < 45 && Math.abs(c - pc) > 1 && Math.abs(r - pr) > 1) continue;
    const [x, z] = centre(c, r);
    const [dx, dz] = [x - player.x, z - player.z];
    const d = Math.hypot(dx, dz);
    if (d < near || d > far) continue;
    fallback = [c, r];
    if (!view || (dx * view.x + dz * view.z) / d < 0.3) break;
  }
  return fallback;
}

const COLOURS = ['#dfe2e3', '#16191b', '#8e1a12', '#16264f', '#8c9499', '#2a2e31', '#c98a1a', '#4f5a60', '#1f3d33', '#b9bdbe'];

export class Traffic {
  constructor(count) {
    this.cars = Array.from({ length: count }, (_, i) => ({ kind: i % 6 === 5 ? 'van' : 'car', estate: i % 2 === 1, colour: COLOURS[i % COLOURS.length], x: -999, z: -999, yaw: 0, speed: 0, wait: 0, aside: 0 }));
  }
  place(car, player, view, near) {
    const at = spawnTile(player, view, near, 115);
    if (!at) return;
    const [c, r] = at;
    const d = pick([0, 1, 2, 3].filter((n) => isRoad(tile(c + DIRS[n][0], r + DIRS[n][1]))));
    Object.assign(car, { c, r, in: d, out: d, s: Math.random() * 0.5, speed: 5, wait: 0, aside: 0 });
    car.out = pick(exits(c, r, d).concat(exits(c, r, d).includes(d) ? [d, d] : [])) ?? (d + 2) % 4;
    this.follow(car);
  }
  follow(car) {
    const [x, z] = centre(car.c, car.r);
    const [a, b] = [DIRS[car.in], DIRS[car.out]];
    const [ra, rb] = [right(a), right(b)];
    const p0 = [x - a[0] * 6 + ra[0] * LANE, z - a[1] * 6 + ra[1] * LANE];
    const p2 = [x + b[0] * 6 + rb[0] * LANE, z + b[1] * 6 + rb[1] * LANE];
    const p1 = car.in === car.out ? [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2] : [x + (ra[0] + rb[0]) * LANE, z + (ra[1] + rb[1]) * LANE];
    const s = car.s;
    const q = 1 - s;
    car.x = q * q * p0[0] + 2 * q * s * p1[0] + s * s * p2[0];
    car.z = q * q * p0[1] + 2 * q * s * p1[1] + s * s * p2[1];
    const dx = 2 * q * (p1[0] - p0[0]) + 2 * s * (p2[0] - p1[0]);
    const dz = 2 * q * (p1[1] - p0[1]) + 2 * s * (p2[1] - p1[1]);
    car.yaw = Math.atan2(dx, dz);
    // Pulled over towards the kerb.
    car.x -= Math.cos(car.yaw) * car.aside;
    car.z += Math.sin(car.yaw) * car.aside;
    car.pace = Math.hypot(dx, dz);
  }
  update(dt, player, view) {
    for (const car of this.cars) {
      const far = Math.hypot(car.x - player.x, car.z - player.z);
      if (far > 125) this.place(car, player, car.x < -900 ? null : view, car.x < -900 ? 20 : 60);
      if (car.c === undefined) continue;
      const [fx, fz] = [Math.sin(car.yaw), Math.cos(car.yaw)];
      const ahead = (o, reach, side) => {
        const [dx, dz] = [o.x - car.x, o.z - car.z];
        const along = dx * fx + dz * fz;
        return along > 0.5 && along < reach && Math.abs(dx * fz - dz * fx) < side;
      };
      // Cars that block each other at a crossing stop minding after a while. A queue behind the player stays a queue.
      const inFront = this.cars.find((other) => other !== car && ahead(other, 7.5, 1.7));
      const byPlayer = ahead(player, 8.5, 1.9);
      car.queue = byPlayer || Boolean(inFront?.queue);
      const blocked = car.queue || (car.wait < 3 && Boolean(inFront));
      if (car.wait > 10 && far > 25 && (car.x - player.x) * view.x + (car.z - player.z) * view.z < 0) this.place(car, player, view, 60);
      car.wait = blocked ? car.wait + dt : Math.max(0, car.wait - dt * 0.5);
      // Gives way to a player on the wrong side, because half of the word gates are there.
      const oncoming = ahead(player, 30, 3.2) && Math.sin(player.yaw) * fx + Math.cos(player.yaw) * fz < 0.3;
      car.shoved = Math.max(0, (car.shoved ?? 0) - dt);
      car.aside += Math.max(-3 * dt, Math.min(3 * dt, (car.shoved ? car.shovedTo : oncoming ? 1.7 : 0) - car.aside));
      const wish = blocked ? 0 : oncoming ? 3.5 : car.in === car.out ? 8 : 4.5;
      car.speed += Math.max(-18 * dt, Math.min(5 * dt, wish - car.speed));
      car.s += (car.speed * dt) / Math.max(car.pace, 1);
      if (car.s >= 1) {
        car.s -= 1;
        car.c += DIRS[car.out][0];
        car.r += DIRS[car.out][1];
        car.in = car.out;
        const ways = exits(car.c, car.r, car.in);
        car.out = ways.length ? (ways.includes(car.in) && Math.random() < 0.55 ? car.in : pick(ways)) : (car.in + 2) % 4;
      }
      this.follow(car);
    }
  }
}

export class Walkers {
  constructor(count) {
    this.people = Array.from({ length: count }, () => ({ look: randomLook(), x: -999, z: -999, y: 0, yaw: 0, phase: Math.random() * 6, stride: 0, size: 0.93 + Math.random() * 0.12, pace: 1.1 + Math.random() * 0.7, hop: 0, walker: true }));
  }
  place(p, player, view, near) {
    const at = spawnTile(player, view, near, 68);
    if (!at) return;
    const [c, r] = at;
    const d = pick([0, 1, 2, 3].filter((n) => isRoad(tile(c + DIRS[n][0], r + DIRS[n][1]))));
    Object.assign(p, { c, r, d, side: Math.random() < 0.5 ? 1 : -1, scene: null, looked: 0 });
    const [x, z] = centre(c, r);
    const [rx, rz] = right(DIRS[d]);
    p.x = x + rx * WALK * p.side;
    p.z = z + rz * WALK * p.side;
    this.aim(p);
    const f = Math.random();
    p.x += (p.tx - p.x) * f;
    p.z += (p.tz - p.z) * f;
  }
  // The next point: along the pavement, or the corner when turning.
  aim(p) {
    const [c, r] = [p.c + DIRS[p.d][0], p.r + DIRS[p.d][1]];
    const ways = exits(c, r, p.d);
    const next = ways.length ? pick(ways.includes(p.d) ? [...ways, p.d, p.d] : ways) : (p.d + 2) % 4;
    const [x, z] = centre(c, r);
    const [a, b] = [right(DIRS[p.d]), right(DIRS[next])];
    const turn = next !== p.d ? 1 : 0;
    p.tx = x + (a[0] + turn * b[0]) * WALK * p.side;
    p.tz = z + (a[1] + turn * b[1]) * WALK * p.side;
    Object.assign(p, { c, r, d: next });
  }
  update(dt, player, view, cars, onDanger) {
    for (const p of this.people) {
      if (p.held) {
        p.stride = 0;
        continue;
      }
      const far = Math.hypot(p.x - player.x, p.z - player.z);
      if (far > 76) this.place(p, player, p.x < -900 ? null : view, p.x < -900 ? 8 : 40);
      if (p.c === undefined) continue;
      let [dx, dz] = [p.tx - p.x, p.tz - p.z];
      const d = Math.hypot(dx, dz);
      if (d < 0.5) {
        this.aim(p);
        continue;
      }
      let pace = p.pace;
      // Out of the way of anything fast.
      for (const v of cars) {
        if (Math.abs(v.speed) < 3) continue;
        const [vx, vz] = [p.x - v.x, p.z - v.z];
        const along = vx * Math.sin(v.yaw) + vz * Math.cos(v.yaw);
        const across = vx * Math.cos(v.yaw) - vz * Math.sin(v.yaw);
        if (along < -1 || along > 7 || Math.abs(across) > 2) continue;
        const s = Math.sign(across) || 1;
        p.x += Math.cos(v.yaw) * s * 7 * dt;
        p.z -= Math.sin(v.yaw) * s * 7 * dt;
        if (p.hop <= 0) {
          p.hop = 0.5;
          if (v.mine) onDanger(p);
        }
      }
      if (far < 1.1 && !player.vehicle) {
        p.x += ((p.x - player.x) / (far || 1)) * (1.1 - far);
        p.z += ((p.z - player.z) / (far || 1)) * (1.1 - far);
        pace = 0;
      }
      p.hop = Math.max(0, p.hop - dt);
      p.y = Math.sin((p.hop / 0.5) * Math.PI) * 0.09;
      p.x += (dx / d) * pace * dt;
      p.z += (dz / d) * pace * dt;
      const yaw = Math.atan2(dx, dz);
      p.yaw += Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw)) * Math.min(1, dt * 7);
      p.stride = pace / 1.9;
      p.phase += pace * dt * 4.3;
    }
  }
}
