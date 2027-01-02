// The running town: light, movement, camera and everything that moves.
import {
  BoxGeometry, CanvasTexture, ConeGeometry, CylinderGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, AdditiveBlending,
  PerspectiveCamera, PlaneGeometry, Quaternion, RingGeometry, SRGBColorSpace, Scene, Sprite, SpriteMaterial, Vector3, WebGLRenderer,
} from './vendor/three.js';
import { COLS, ROWS, T, PLACES, centre, groundY, isHouse, isOpen, isRoad, nearestTile, placeAt, tile, tileAt } from './map.mjs';
import { createInput } from './input.js';
import { Strollers, Traffic, Walkers } from './life.js';
import { createLook, darknessAt as darkness, loadSurfaces } from './look.js';
import { Crowd, Library, MEN, WOMEN } from './people.js';
import { Fleet, KINDS } from './vehicles.js';
import { buildTown, glow } from './town.js';
import { ink } from './mesher.js';
import { play } from './sound.js';

const HOUR = 50; // Seconds for one hour in town.
const ASSETS = new URL('assets/', import.meta.url);

// What the device has to draw. Starts with a guess and gives up detail when the picture stutters.
const TIERS = {
  high: { film: true, nooks: true, samples: 4, sharpness: 1.75, shadows: true, shadowSize: 2048, shadowReach: 42, leaves: 440, tufts: true, lawn: 8500, near: 7, sharp: 8, fine: 60, cars: 20, walkers: 64 },
  middle: { film: true, nooks: true, samples: 4, sharpness: 1.4, shadows: true, shadowSize: 1536, shadowReach: 34, leaves: 330, tufts: true, lawn: 6000, near: 4.5, sharp: 4, fine: 40, cars: 16, walkers: 50 },
  low: { film: false, samples: 0, sharpness: 1.25, shadows: true, shadowSize: 1024, shadowReach: 28, leaves: 170, tufts: false, near: 3, sharp: 2, fine: 26, cars: 12, walkers: 36 },
};
function guessTier() {
  const asked = new URLSearchParams(location.search).get('graphics');
  if (TIERS[asked]) return { ...TIERS[asked] };
  const cores = navigator.hardwareConcurrency ?? 4;
  const memory = navigator.deviceMemory ?? 8; // Safari does not tell.
  return { ...(cores >= 6 && memory >= 6 ? TIERS.high : cores >= 4 && memory >= 3 ? TIERS.middle : TIERS.low) };
}

// Everything the first picture needs.
export async function prepare() {
  const library = new Library(new URL('.', import.meta.url), null);
  const [surfaces] = await Promise.all([loadSurfaces(ASSETS), library.start()]);
  return { surfaces, library };
}

const PARKED = [
  ['bike', 7.3, 6.1, 1.4, '#1f2e78'], ['bike', 7.3, 6.2, 1.4, '#b12e18'], ['bike', 6.4, 20.9, 1.4, '#24452f'], ['bike', 6.4, 21, 1.4, '#efb32b'],
  ['bike', 12, 11, 0.4, '#b12e18'], ['bike', 15, 11, -0.4, '#1f2e78'], ['bike', 24.6, 15.5, 0, '#24452f'], ['bike', 13.2, 23.8, 1.2, '#efb32b'],
  ['bike', 25.12, 4.6, 0, '#b12e18'], ['bike', 20.3, 15.4, 1.2, '#1f2e78'], ['bike', 28.4, 21.3, 1.4, '#efb32b'],
  ['car', 3.8, 5.3, 0, '#d8cdb0'], ['car', 4.1, 5.3, 0, '#1f2e78'], ['car', 4.2, 19.45, 1.57, '#b12e18'], ['van', 10.5, 12.2, 0, '#b12e18'],
  ['car', 22, 19.45, 1.57, '#8fa3ab'], ['car', 27.5, 15.45, 1.57, '#24452f'], ['van', 27, 21.45, 1.57, '#0f3f46'], ['car', 28.5, 5, 0, '#182126'],
  ['car', 21, 23.5, 1.57, '#efb32b'], ['car', 14.6, 15.45, 1.57, '#d8cdb0'],
];

export function createWorld({ stage, spots, cast, reduced, saved, assets }) {
  const tier = guessTier();
  const renderer = new WebGLRenderer({ antialias: !tier.film, powerPreference: 'high-performance' });
  if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) tier.film = false;
  let sharpness = Math.min(devicePixelRatio, tier.sharpness);
  renderer.outputColorSpace = SRGBColorSpace;
  stage.append(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', 'The town of Letternau');

  const scene = new Scene();
  const camera = new PerspectiveCamera(60, 1, 0.2, 620);
  const look = createLook(renderer, scene, camera, assets.surfaces, tier);

  const town = buildTown({ scene, spots, signs: cast.signs, look, base: ASSETS, tier });
  const { library } = assets;
  library.look = look;
  library.plain = !tier.film;
  const crowd = new Crowd(scene, library, camera, tier);
  const fleet = new Fleet(scene, look, ASSETS);
  // The player first, then whoever walks about, then the people with a name.
  const bodies = (async () => {
    await library.load('m1');
    const others = [...WOMEN.flatMap((id, i) => [id, MEN[i]]), ...Object.values(cast.people).map((person) => person.look.avatar)];
    for (const id of new Set(others)) await library.load(id).catch(() => {});
  })();
  const traffic = new Traffic(tier.cars);
  const walkers = new Walkers(tier.walkers);
  const input = createInput(stage);

  /* ---------- Player ---------- */

  const home = placeAt('bahnhof');
  const player = { x: home.x - 4, y: 0, z: home.z - 5, yaw: 0, speed: 0, phase: 0, stride: 0, size: 1, vehicle: null, look: { avatar: 'm1' } };
  if (saved && Number.isFinite(saved.x) && isOpen(tileAt(saved.x, saved.z))) [player.x, player.z] = [saved.x, saved.z];
  let hour = saved?.hour ?? 9;
  let yaw = player.yaw; // Where the camera looks.
  let pitch = 0.22;
  let push = { factor: 1, left: 0 };

  /* ---------- Solid things ---------- */

  const cells = new Map();
  const cell = (c, r) => cells.get(r * COLS + c);
  const put = (box) => {
    for (let r = Math.floor(box[1] / T); r <= Math.floor(box[3] / T); r++) {
      for (let c = Math.floor(box[0] / T); c <= Math.floor(box[2] / T); c++) {
        const at = r * COLS + c;
        if (!cells.has(at)) cells.set(at, { boxes: [], posts: [] });
        cells.get(at).boxes.push(box);
      }
    }
  };
  town.walls.forEach(put);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (!isOpen(tile(c, r)) && 't~'.includes(tile(c, r))) put([c * T, r * T, (c + 1) * T, (r + 1) * T, 0]);
  for (const post of town.posts) {
    const at = Math.floor(post[1] / T) * COLS + Math.floor(post[0] / T);
    if (!cells.has(at)) cells.set(at, { boxes: [], posts: [] });
    cells.get(at).posts.push(post);
  }
  const around = (x, z) => {
    const [c, r] = [Math.floor(x / T), Math.floor(z / T)];
    const found = { boxes: [], posts: [] };
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const here = cell(c + dc, r + dr);
        if (!here) continue;
        found.boxes.push(...here.boxes);
        found.posts.push(...here.posts);
      }
    }
    return found;
  };
  // How far a circle has to move to get out of a car or bike, or nothing.
  function outOf(v, x, z, radius) {
    const [wide, long] = v.kind === 'bike' ? [0.22, 0.8] : v.kind === 'van' ? [0.95, 2.45] : [0.88, 2.15];
    const [s, c] = [Math.sin(v.yaw), Math.cos(v.yaw)];
    const [dx, dz] = [x - v.x, z - v.z];
    const [across, along] = [dx * c - dz * s, dx * s + dz * c];
    let [a, b] = [across - Math.max(-wide, Math.min(wide, across)), along - Math.max(-long, Math.min(long, along))];
    const d = Math.hypot(a, b);
    if (d >= radius) return null;
    if (d > 0.001) [a, b] = [(a / d) * (radius - d), (b / d) * (radius - d)];
    else if (wide - Math.abs(across) < long - Math.abs(along)) [a, b] = [Math.sign(across || 1) * (wide - Math.abs(across) + radius), 0];
    else [a, b] = [0, Math.sign(along) * (long - Math.abs(along) + radius)];
    return [a * c + b * s, b * c - a * s];
  }
  // Moves a circle out of everything it touches. Returns how hard it was pushed.
  function collide(body, radius, thin = true) {
    let pushed = 0;
    const { boxes, posts } = around(body.x, body.z);
    for (let round = 0; round < 2; round++) {
      for (const [x0, z0, x1, z1] of boxes) {
        const nx = Math.max(x0, Math.min(body.x, x1));
        const nz = Math.max(z0, Math.min(body.z, z1));
        let [dx, dz] = [body.x - nx, body.z - nz];
        let d = Math.hypot(dx, dz);
        if (d >= radius) continue;
        if (d < 1e-6) {
          const out = [[body.x - x0, -1, 0], [x1 - body.x, 1, 0], [body.z - z0, 0, -1], [z1 - body.z, 0, 1]].sort((a, b) => a[0] - b[0])[0];
          body.x += out[1] * (out[0] + radius);
          body.z += out[2] * (out[0] + radius);
          pushed = Math.max(pushed, radius);
          continue;
        }
        body.x += (dx / d) * (radius - d);
        body.z += (dz / d) * (radius - d);
        pushed = Math.max(pushed, radius - d);
      }
      for (const [x, z, r] of posts) {
        const [dx, dz] = [body.x - x, body.z - z];
        const d = Math.hypot(dx, dz);
        if (d >= radius + r || d < 1e-6 || (!thin && r < 0.2)) continue;
        body.x += (dx / d) * (radius + r - d);
        body.z += (dz / d) * (radius + r - d);
        pushed = Math.max(pushed, radius + r - d);
      }
    }
    return pushed;
  }
  const blocked = (x, z, radius) => collide({ x, z }, radius) > 0;
  const roofAt = (x, z) => {
    let top = 0;
    for (const [x0, z0, x1, z1, h] of cell(Math.floor(x / T), Math.floor(z / T))?.boxes ?? []) {
      if (h > 2.5 && x > x0 - 0.3 && x < x1 + 0.3 && z > z0 - 0.3 && z < z1 + 0.3) top = Math.max(top, h);
    }
    return top;
  };

  const strollers = new Strollers(
    [
      { x: 10.3 * T, z: 11.1 * T, w: 6.4 * T, d: 2.7 * T, pairs: 5, strolling: 8 },
      { x: home.x - 10, z: home.z - 2, w: 40, d: 20, pairs: 2, strolling: 4 },
    ],
    (x, z, radius) => blocked(x, z, radius) || !isOpen(tileAt(x, z)) || isRoad(tileAt(x, z)),
  );

  /* ---------- Vehicles ---------- */

  const parked = PARKED.map(([kind, x, z, angle, colour]) => ({ kind, x: x * T, z: z * T, yaw: angle, colour, speed: 0, parked: true, estate: (x * 10) % 2 > 1 }));
  const places = [...Object.keys(PLACES).map(placeAt), ...spots];
  // Cars half on the pavement, on one side of a street, where houses stand.
  const kerb = (c, r) => {
    const roads = [[0, -1], [1, 0], [0, 1], [-1, 0]].map(([a, b]) => isRoad(tile(c + a, r + b)));
    if (tile(c, r) !== '+' || roads.filter(Boolean).length !== 2 || roads[0] !== roads[2]) return;
    const pick = (c * 31 + r * 17) % 10;
    if (pick > 6) return;
    const first = (roads[0] ? c : r) % 4 < 2 ? 1 : -1;
    const side = [first, -first].find((s) => isHouse(roads[0] ? tile(c + s, r) : tile(c, r + s)));
    if (!side) return;
    const [x, z] = centre(c, r);
    const at = roads[0] ? [x + side * 3.85, z - 2.2 + (pick % 3) * 0.5] : [x - 2.2 + (pick % 3) * 0.5, z + side * 3.85];
    const clear = [-1.5, 0, 1.5].every((d) => !blocked(at[0] + (roads[0] ? 0 : d), at[1] + (roads[0] ? d : 0), 0.9));
    if (!clear || places.some((p) => Math.hypot(p.x - at[0], p.z - at[1]) < 6) || parked.some((v) => Math.hypot(v.x - at[0], v.z - at[1]) < 5)) return;
    const ahead = roads[0] ? (side > 0 ? Math.PI : 0) : side > 0 ? Math.PI / 2 : -Math.PI / 2;
    parked.push({ kind: pick === 6 ? 'van' : 'car', x: at[0], z: at[1], yaw: ahead + (pick - 3) * 0.01, colour: paints[(c * 5 + r * 3) % paints.length], speed: 0, parked: true, estate: pick % 2 === 1, tipped: true });
  };
  // Cars along both banks, one to a tile, clear of the ways through.
  const paints = ['#b9bdbe', '#16191b', '#5d1a16', '#22355e', '#dfe2e3', '#4f5a60', '#2f4a3c', '#8c9499', '#7a6a4a'];
  for (let r = 2; r < ROWS - 2; r++) for (let c = 2; c < COLS - 2; c++) kerb(c, r);
  for (let c = 2; c < COLS - 2; c++) {
    for (const [r, off] of [[15, -4.3], [19, 4.3]]) {
      const pick = (c * 7 + r * 3) % 11;
      if (tile(c, r) !== '.' || pick > 7) continue;
      const [x, z] = [(c + 0.5) * T + 3.5, (r + 0.5) * T + off];
      if (blocked(x - 1.3, z, 1.1) || blocked(x + 1.3, z, 1.1) || parked.some((v) => Math.hypot(v.x - x, v.z - z) < 5)) continue;
      parked.push({ kind: pick === 5 ? 'van' : 'car', x, z, yaw: (pick % 2 ? 1 : -1) * 1.571 + (pick - 3) * 0.008, colour: paints[(c + r) % paints.length], speed: 0, parked: true, estate: pick % 3 === 1 });
    }
  }
  const toggleDistance = (v) => Math.hypot(v.x - player.x, v.z - player.z) - KINDS[v.kind].length;
  function mount(vehicle) {
    player.vehicle = vehicle;
    vehicle.mine = true;
    vehicle.parked = vehicle.tipped = false;
    vehicle.speed = 0;
    Object.assign(player, { x: vehicle.x, z: vehicle.z, yaw: vehicle.yaw, speed: 0 });
    play.pick();
  }
  function dismount() {
    const vehicle = player.vehicle;
    if (!vehicle) return;
    vehicle.speed = 0;
    vehicle.mine = false;
    vehicle.parked = true;
    vehicle.lean = 0;
    player.vehicle = null;
    const side = KINDS[vehicle.kind].seat;
    for (const s of [1, -1]) {
      const at = { x: vehicle.x + Math.cos(vehicle.yaw) * side * s, z: vehicle.z - Math.sin(vehicle.yaw) * side * s };
      if (blocked(at.x, at.z, 0.35) && s > 0) continue;
      Object.assign(player, at);
      break;
    }
    collide(player, 0.4);
  }
  // Rides need wheels. Brings the right kind to the player if none is at hand.
  function ensureVehicle(kind) {
    if (player.vehicle && (player.vehicle.kind === kind || (kind === 'bike' && player.vehicle))) return;
    dismount();
    const mine = parked.filter((v) => v.kind === kind).sort((a, b) => toggleDistance(a) - toggleDistance(b))[0];
    const reach = KINDS[kind].radius;
    const spot = { x: player.x, z: player.z };
    collide(spot, reach + 0.1);
    Object.assign(mine, spot, { yaw: player.yaw });
    mount(mine);
  }

  /* ---------- Marks: the goal, the way there, things to say ---------- */

  const beacon = new Group();
  const arrow = new Mesh(new ConeGeometry(0.42, 0.9, 4).rotateX(Math.PI), new MeshBasicMaterial({ color: '#f6b73c' }));
  const ring = new Mesh(new RingGeometry(1.35, 1.65, 32).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#f6b73c', transparent: true, opacity: 0.9 }));
  const beam = new Mesh(new CylinderGeometry(0.9, 0.9, 60, 16, 1, true), new MeshBasicMaterial({ color: '#f6b73c', transparent: true, opacity: 0.16, side: DoubleSide, depthWrite: false }));
  beam.position.y = 30;
  ring.position.y = 0.08;
  beacon.add(arrow, ring, beam);
  beacon.visible = false;
  scene.add(beacon);
  let marked = null;

  const chevron = new ConeGeometry(0.55, 0.9, 3).rotateX(Math.PI / 2).scale(1, 0.05, 1);
  const way = new InstancedMesh(chevron, new MeshBasicMaterial({ color: '#f6b73c' }), 14);
  way.frustumCulled = false;
  way.count = 0;
  scene.add(way);
  const [matrix, turn, at, one, up] = [new Matrix4(), new Quaternion(), new Vector3(), new Vector3(1, 1, 1), new Vector3(0, 1, 0)];

  function showWay(path, goal) {
    way.count = 0;
    if (!path || path.length < 2) return;
    const points = path.map(([c, r]) => centre(c, r));
    let first = 0;
    let best = Infinity;
    points.forEach(([x, z], i) => {
      const d = Math.hypot(x - player.x, z - player.z);
      if (d < best) [first, best] = [i, d];
    });
    for (let i = first; i < Math.min(first + 5, points.length - 1); i++) {
      const [[x0, z0], [x1, z1]] = [points[i], points[i + 1]];
      for (const f of [0.2, 0.7]) {
        const [x, z] = [x0 + (x1 - x0) * f, z0 + (z1 - z0) * f];
        if (Math.hypot(x - player.x, z - player.z) < 4 || (goal && Math.hypot(x - goal.x, z - goal.z) < 3)) continue;
        turn.setFromAxisAngle(up, Math.atan2(x1 - x0, z1 - z0));
        way.setMatrixAt(way.count++, matrix.compose(at.set(x, groundY(x, z) + 0.05, z), turn, one));
      }
    }
    way.instanceMatrix.needsUpdate = true;
  }

  const bubbleTexture = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const g = canvas.getContext('2d');
    g.fillStyle = '#4a1522';
    g.beginPath();
    g.arc(64, 54, 50, 0, 7);
    g.fill();
    g.beginPath();
    g.moveTo(44, 92);
    g.lineTo(64, 126);
    g.lineTo(84, 92);
    g.fill();
    g.fillStyle = '#f6b73c';
    for (const x of [40, 64, 88]) {
      g.beginPath();
      g.arc(x, 54, 8.5, 0, 7);
      g.fill();
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  })();
  const wants = Array.from({ length: 4 }, () => {
    const sprite = new Sprite(new SpriteMaterial({ map: bubbleTexture }));
    sprite.visible = false;
    scene.add(sprite);
    return sprite;
  });

  const confetti = new InstancedMesh(new BoxGeometry(0.16, 0.02, 0.24), look.dress(new MeshStandardMaterial({ roughness: 0.6 }), { name: 'plain' }), 90);
  confetti.frustumCulled = false;
  confetti.visible = false;
  scene.add(confetti);
  let flakes = [];
  function celebrate({ x, z }) {
    if (reduced) return;
    flakes = Array.from({ length: 90 }, (_, i) => {
      confetti.setColorAt(i, ink(['#f6b73c', '#b12e18', '#1f2e78', '#f9b69b', '#24452f', '#ffe9d2'][i % 6]));
      const a = Math.random() * 7;
      return { x, y: 3.4, z, vx: Math.sin(a) * (1 + Math.random() * 3.5), vy: 4 + Math.random() * 5, vz: Math.cos(a) * (1 + Math.random() * 3.5), spin: Math.random() * 6 };
    });
    confetti.instanceColor.needsUpdate = true;
    confetti.visible = true;
  }

  /* ---------- People with a name ---------- */

  const named = [];
  const facing = { N: Math.PI, E: Math.PI / 2, S: 0, W: -Math.PI / 2 };
  function addPerson(person) {
    const body = { look: person.look, x: 0, y: 0, z: 0, yaw: 0, phase: 0, stride: 0, size: 1, cheer: 0, gone: Boolean(person.hidden) };
    named.push(body);
    return body;
  }
  function putPerson(body, place, [ox, oz] = [0, 0]) {
    const spot = placeAt(place);
    const side = PLACES[place].sign?.side;
    Object.assign(body, { x: spot.x + ox, z: spot.z + oz, rest: facing[side] ?? 0 });
    collide(body, 0.45);
  }

  /* ---------- Talking ---------- */

  let partner = null; // Who the player talks to.
  let onCamera = null; // Who is speaking.
  function startTalk(body) {
    partner = onCamera = body;
    const [dx, dz] = [body.x - player.x, body.z - player.z];
    const d = Math.hypot(dx, dz) || 1;
    if (!player.vehicle && d < 1.5) {
      player.x = body.x - (dx / d) * 1.7;
      player.z = body.z - (dz / d) * 1.7;
      collide(player, 0.4);
    }
    player.yaw = Math.atan2(body.x - player.x, body.z - player.z);
  }
  function beside(body) {
    body.gone = false;
    body.x = player.x + Math.sin(player.yaw) * 2;
    body.z = player.z + Math.cos(player.yaw) * 2;
    collide(body, 0.45);
  }

  /* ---------- Movement ---------- */

  const angle = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
  let steps = 0;
  let bumpRest = 0;

  function walk(dt, wish) {
    const force = Math.min(1, Math.hypot(wish.x, wish.y));
    const top = (wish.run ? 5.6 : 2.3) * push.factor;
    const target = force > 0.12 ? top * (wish.keyboard ? 1 : Math.max(0.5, force)) : 0;
    player.speed += (target - player.speed) * Math.min(1, dt * 9);
    if (force > 0.12) {
      // Up on the stick is away from the camera.
      const heading = yaw + Math.atan2(-wish.x, wish.y);
      player.yaw += angle(player.yaw, heading) * Math.min(1, dt * 11);
    }
    player.x += Math.sin(player.yaw) * player.speed * dt;
    player.z += Math.cos(player.yaw) * player.speed * dt;
    collide(player, 0.4);
    for (const v of [...traffic.cars, ...parked]) {
      if (Math.abs(v.x - player.x) > 4 || Math.abs(v.z - player.z) > 4) continue;
      const out = outOf(v, player.x, player.z, 0.34);
      if (out) Object.assign(player, { x: player.x + out[0], z: player.z + out[1] });
    }
    if (force > 0.12) for (const body of [...named, ...strollers.people]) {
      const d = Math.hypot(player.x - body.x, player.z - body.z);
      if (!body.gone && d < 0.8 && d > 0.01) {
        player.x += ((player.x - body.x) / d) * (0.8 - d);
        player.z += ((player.z - body.z) / d) * (0.8 - d);
      }
    }
    player.stride = player.speed / 3.4;
    player.phase += player.speed * dt * (player.speed > 3.5 ? 2.3 : 3.6);
    if (Math.floor(player.phase / Math.PI) !== steps && player.speed > 0.8) {
      steps = Math.floor(player.phase / Math.PI);
      play.step();
    }
  }

  // Stuck in a corner with the throttle open: rolls back a little, turning towards the nearest open road.
  const wedge = { x: 0, z: 0, time: 0, back: 0, free: 0 };
  function unwedge(dt, v, gas) {
    if (wedge.back > 0) {
      wedge.back -= dt;
      const [c, r] = nearestTile(v.x, v.z, isRoad);
      const [x, z] = centre(c, r);
      v.yaw += Math.max(-1.6 * dt, Math.min(1.6 * dt, angle(v.yaw, Math.atan2(x - v.x, z - v.z))));
      v.speed = -3.2;
      return true;
    }
    wedge.time += dt;
    if (wedge.time < 1) return false;
    const moved = Math.hypot(v.x - wedge.x, v.z - wedge.z);
    if (gas > 0.3 && moved < 0.6) {
      wedge.back = 0.9;
      // Wedged between parked cars or bollards: for a while they let the player through.
      wedge.free = time + 4;
      for (const other of parked) if (Math.hypot(other.x - v.x, other.z - v.z) < 6) other.soft = time + 4;
    }
    Object.assign(wedge, { x: v.x, z: v.z, time: 0 });
    return wedge.back > 0;
  }

  function drive(dt, wish) {
    const v = player.vehicle;
    const kind = KINDS[v.kind];
    const top = kind.top * push.factor;
    const gas = wish.y < -0.35 ? wish.y : wish.keyboard ? Math.max(0, wish.y) : Math.min(1, Math.hypot(wish.x, wish.y));
    if (unwedge(dt, v, gas)) wish = { x: 0, y: 0 };
    else if (gas > 0.1) v.speed += v.speed < top * gas ? kind.pull * dt * (push.factor > 1 ? 2 : 1) : -kind.pull * dt;
    else if (gas < -0.35) v.speed = v.speed > 0.4 ? Math.max(0, v.speed - kind.brake * dt) : Math.max(-3.5, v.speed - kind.pull * 0.6 * dt);
    else v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), 3.2 * dt);
    const bite = Math.max(-1, Math.min(1, v.speed / 4.5));
    const steer = -wish.x * kind.turn * bite * (1 - (0.45 * Math.abs(v.speed)) / kind.top);
    v.yaw += steer * dt;
    v.lean = v.kind === 'bike' ? (v.lean ?? 0) + ((wish.x * 0.28 * bite) - (v.lean ?? 0)) * Math.min(1, dt * 6) : 0;
    v.x += Math.sin(v.yaw) * v.speed * dt;
    v.z += Math.cos(v.yaw) * v.speed * dt;
    // Two circles, front and back, so a car does not turn through walls.
    let hit = 0;
    for (const s of v.kind === 'bike' ? [0] : [1, -1]) {
      const probe = { x: v.x + Math.sin(v.yaw) * kind.length * s, z: v.z + Math.cos(v.yaw) * kind.length * s };
      const before = { ...probe };
      hit = Math.max(hit, collide(probe, kind.radius, time > wedge.free));
      v.x += probe.x - before.x;
      v.z += probe.z - before.z;
    }
    for (const other of [...traffic.cars, ...parked]) {
      if (other === v || Math.abs(other.x - v.x) > 7 || Math.abs(other.z - v.z) > 7) continue;
      if ((other.soft ?? 0) > time) continue;
      let out = null;
      for (const s of v.kind === 'bike' ? [0] : [1, -1]) {
        const [fx, fz] = [Math.sin(v.yaw) * kind.length * s, Math.cos(v.yaw) * kind.length * s];
        out = outOf(other, v.x + fx, v.z + fz, kind.radius * 0.88);
        if (!out) continue;
        v.x += out[0];
        v.z += out[1];
        if (Math.abs(v.speed) > 3) hit = Math.max(hit, Math.min(0.2, Math.hypot(...out) * 1.6));
        // Whoever is pushed makes room.
        if (other.aside !== undefined) Object.assign(other, { shoved: 2.5, shovedTo: (v.x - other.x) * Math.cos(other.yaw) - (v.z - other.z) * Math.sin(other.yaw) > 0 ? 3 : -3 });
        else {
          other.tipped = false;
          other.x -= out[0] * 0.6;
          other.z -= out[1] * 0.6;
          collide(other, KINDS[other.kind].radius * 0.9);
        }
      }
    }
    bumpRest -= dt;
    if (hit > 0.05 && Math.abs(v.speed) > 2) {
      if (bumpRest <= 0) play.bump();
      bumpRest = 0.5;
      v.speed *= hit > 0.12 ? -0.25 : 0.7;
    }
    Object.assign(player, { x: v.x, z: v.z, yaw: v.yaw, speed: v.speed });
    player.phase += v.speed * dt * 1.5;
  }

  /* ---------- Camera ---------- */

  const eye = new Vector3(player.x, 4, player.z - 8);
  const focus = new Vector3(player.x, 1.5, player.z);
  const [wishEye, wishFocus] = [new Vector3(), new Vector3()];
  let shift = 0.2; // Moves the picture up while the sheet covers the lower half.
  let running = false;
  let tour = 0;
  let snap = true;
  let sheet = { high: 0.26, wide: 0.27 };

  function aim(dt) {
    const portrait = camera.aspect < 1;
    let pace = 9;
    if (!running) {
      tour += dt * (reduced ? 0 : 0.05);
      // The title: a slow swing across the market square, at the height of a raised arm.
      wishFocus.set(13.5 * T, 8.5, 9.9 * T);
      wishEye.set(13.5 * T + Math.sin(tour + 0.6) * 24, 3.6, 13.55 * T);
    } else if (partner) {
      const who = onCamera ?? partner;
      const [dx, dz] = [player.x - who.x, player.z - who.z];
      const d = Math.hypot(dx, dz) || 1;
      const [nx, nz] = [dx / d, dz / d];
      wishEye.set(who.x + nx * (portrait ? 1.75 : 1.9) + nz * 0.42, 1.66, who.z + nz * (portrait ? 1.75 : 1.9) - nx * 0.42);
      wishFocus.set(who.x, portrait ? 1.46 : 1.5, who.z);
      pace = 6;
    } else {
      const v = player.vehicle;
      const moving = Math.abs(player.speed) > 0.6;
      yaw -= input.lookX * 0.0052;
      pitch = Math.max(-0.12, Math.min(1.1, pitch + input.lookY * 0.0036));
      if (moving && performance.now() - input.looked > 1100) {
        const wish = input.read();
        // Turns in behind the player, but not when they walk towards the camera.
        const gentle = v ? 2.6 : wish.y < -0.3 ? 0 : 1.1 * Math.min(1, Math.abs(wish.x) + 0.35);
        yaw += angle(yaw, v && v.speed < -0.5 ? yaw : player.yaw) * Math.min(1, dt * gentle);
        pitch += (0.24 - pitch) * Math.min(1, dt * (v ? 1.5 : 0.5));
      }
      const far = (v ? (v.kind === 'bike' ? 5.6 : 8) : 4.9) * (portrait ? 1.12 : 1) + Math.abs(player.speed) * 0.06;
      const height = v && v.kind !== 'bike' ? 1.9 : 1.65;
      wishFocus.set(player.x + Math.sin(yaw) * 0.8, height + (portrait ? 0.95 : 0.1), player.z + Math.cos(yaw) * 0.8);
      // Comes closer when a house is in the way.
      let reach = far;
      for (let d = 0.8; d <= far; d += 0.4) {
        const x = player.x - Math.sin(yaw) * Math.cos(pitch) * d;
        const z = player.z - Math.cos(yaw) * Math.cos(pitch) * d;
        if (roofAt(x, z) > height + Math.sin(pitch) * d) {
          reach = Math.max(1.1, d - 0.5);
          break;
        }
      }
      wishEye.set(player.x - Math.sin(yaw) * Math.cos(pitch) * reach, Math.max(0.5, height + 0.25 + Math.sin(pitch) * reach), player.z - Math.cos(yaw) * Math.cos(pitch) * reach);
      pace = 14;
    }
    input.lookX = input.lookY = 0;
    const jump = snap || eye.distanceTo(wishEye) > 45;
    snap = false;
    eye.lerp(wishEye, jump ? 1 : 1 - Math.exp(-pace * dt));
    focus.lerp(wishFocus, jump ? 1 : 1 - Math.exp(-pace * 1.2 * dt));
    camera.position.copy(eye);
    camera.lookAt(focus);
    const side = !portrait && height3 < 496; // The sheet is on the right, not below.
    const covered = running ? (!talking ? 0 : side ? sheet.wide : sheet.high) : portrait ? 0.24 : side ? -0.2 : 0.2;
    shift += (covered - shift) * Math.min(1, dt * 7);
    if (Math.abs(shift) > 0.002) camera.setViewOffset(width, height3, side ? shift * width : 0, side ? 0 : shift * height3, width, height3);
    else if (camera.view) camera.clearViewOffset();
  }

  const beams = new InstancedMesh(new PlaneGeometry(7, 15).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#ffdf9a', map: glow(), transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending }), 16);
  beams.frustumCulled = false;
  scene.add(beams);

  let [width, height3] = [1, 1];
  function resize() {
    [width, height3] = [stage.clientWidth || 1, stage.clientHeight || 1];
    renderer.setPixelRatio(sharpness);
    renderer.setSize(width, height3);
    look.resize(Math.round(width * sharpness), Math.round(height3 * sharpness));
    camera.aspect = width / height3;
    camera.fov = camera.aspect < 1 ? 64 : 50;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(stage);
  resize();

  /* ---------- Loop ---------- */

  const ticks = new Set();
  const extras = new Set();
  let guided = null;
  let talking = false;
  let time = 0;
  let last = performance.now();
  let slow = 0;
  let frames = 0;

  const world = {
    player, input, look, tier, bodies, library, camera, scene, town, extras, walkers: walkers.people, parked, traffic, renderer,
    get hour() { return hour; },
    get yaw() { return yaw; },
    setPitch(value) { pitch = value; },
    get guided() { return guided; },
    guide(path) { guided = path; },
    onTick(fn) {
      ticks.add(fn);
      return () => ticks.delete(fn);
    },
    boost(factor, seconds) { push = { factor, left: seconds }; },
    setHour(value) {
      hour = value;
      look.refresh();
    },
    mark(goal) {
      marked = goal;
      beacon.visible = Boolean(goal);
    },
    // Points the player and the camera down the road, before a ride.
    turnTo(heading) {
      yaw = player.yaw = heading;
      if (player.vehicle) player.vehicle.yaw = heading;
    },
    addPerson, putPerson, startTalk, beside, showWay, celebrate, blocked, mount, dismount, ensureVehicle,
    nearestVehicle(reach) {
      return parked.filter((v) => toggleDistance(v) < reach).sort((a, b) => toggleDistance(a) - toggleDistance(b))[0];
    },
    lookAtSpeaker(body) {
      talking = true;
      // An announcement has a voice but nobody to look at: the camera stays with the player.
      if (!body || body.gone) return;
      onCamera = body;
      partner ??= body;
    },
    endTalk() {
      talking = false;
      partner = onCamera = null;
      yaw = player.yaw;
    },
    faceSpot({ x, z }) {
      talking = true;
      player.yaw = yaw = Math.atan2(x - player.x, z - player.z);
    },
    toScreen(x, y, z) {
      at.set(x, y, z).project(camera);
      if (at.z > 1 || Math.abs(at.x) > 1) return null;
      return [((at.x + 1) / 2) * width, ((1 - at.y) / 2) * height3];
    },
    // How much of the picture the sheet takes, so the face stays in the middle of the rest.
    cover(high, wide) { sheet = { high: Math.min(0.34, high / height3 / 2), wide: Math.min(0.3, wide / width / 2) }; },
    begin() {
      running = true;
      shift = 0;
      snap = true;
    },
    onBark: () => {},
    step,
  };

  function step(dt) {
    time += dt;
    if (running) hour = (hour + dt / HOUR) % 24;
    push.left -= dt;
    if (push.left <= 0) push.factor = 1;

    const wish = running && !talking ? input.read() : { x: 0, y: 0 };
    if (player.vehicle) drive(dt, wish);
    else walk(dt, wish);

    const view = { x: Math.sin(yaw), z: Math.cos(yaw) };
    traffic.update(dt, player, view);
    walkers.update(dt, player, view, player.vehicle ? [...traffic.cars, player.vehicle] : traffic.cars, (body) => world.onBark(body, 'danger'));

    for (const tick of [...ticks]) tick(dt);
    town.update(dt, darkness(hour), camera.position, running ? { x: player.x + Math.sin(yaw) * 1.5, z: player.z + Math.cos(yaw) * 1.5 } : camera.position);
    aim(dt);

    look.shared.uTalk.value += ((talking && partner ? 1 : 0) - look.shared.uTalk.value) * Math.min(1, dt * 6);
    look.shared.uFree.value = running && !partner ? camera.position.distanceTo(focus) : 0;
    look.update(dt, hour, at.set(running ? player.x + Math.sin(yaw) * tier.shadowReach * 0.55 : 13.5 * T, 0, running ? player.z + Math.cos(yaw) * tier.shadowReach * 0.55 : 11 * T));

    crowd.begin();
    if (!player.vehicle || player.vehicle.kind === 'bike') {
      player.pose = player.vehicle ? 'bike' : talking && onCamera === null ? 'idle' : 'walk';
      if (!talking || !partner || camera.position.distanceTo(at.set(player.x, 1.6, player.z)) > 1.2) crowd.add(player, time);
    }
    for (const body of named) {
      if (body.gone) continue;
      const [dx, dz] = [player.x - body.x, player.z - body.z];
      const d = Math.hypot(dx, dz);
      if (d > 110) continue;
      const wanted = d < 9 ? Math.atan2(dx, dz) : body.rest ?? 0;
      body.yaw += angle(body.yaw, wanted) * Math.min(1, dt * 5);
      body.cheer = Math.max(0, body.cheer - dt);
      body.pose = body.cheer > 0 ? 'cheer' : body === onCamera && talking ? 'talk' : 'idle';
      crowd.add(body, time);
    }
    strollers.update(dt, player);
    for (const body of strollers.people) if (Math.hypot(body.x - player.x, body.z - player.z) < 90 || !running) crowd.add(body, time);
    for (const body of extras) crowd.add(body, time);
    let shown = 0;
    for (const body of walkers.people) {
      if (body.held) body.yaw += angle(body.yaw, Math.atan2(player.x - body.x, player.z - body.z)) * Math.min(1, dt * 8);
      body.pose = body.held && talking ? 'talk' : 'walk';
      if (Math.hypot(body.x - player.x, body.z - player.z) < 95) crowd.add(body, time);
      if (body.wants && shown < wants.length && !talking) {
        const sprite = wants[shown++];
        sprite.visible = true;
        sprite.position.set(body.x, 2.35 + Math.sin(time * 3) * 0.06, body.z);
        sprite.scale.setScalar(0.62);
      }
    }
    for (; shown < wants.length; shown++) wants[shown].visible = false;
    crowd.end();
    camera.getWorldDirection(at);
    fleet.draw([...traffic.cars, ...parked].filter((v) => {
      const [dx, dz] = [v.x - camera.position.x, v.z - camera.position.z];
      const d = Math.hypot(dx, dz);
      return v === player.vehicle || (d < 150 && (d < 16 || dx * at.x + dz * at.z > d * 0.45));
    }), camera.position);
    // Headlights on the road, for everybody who is driving.
    beams.visible = darkness(hour) > 0.1;
    if (beams.visible) {
      beams.material.opacity = darkness(hour) * 0.24;
      beams.count = 0;
      for (const v of player.vehicle ? [player.vehicle, ...traffic.cars] : traffic.cars) {
        if (beams.count >= 16 || Math.hypot(v.x - player.x, v.z - player.z) > 75) continue;
        const reach = v.kind === 'bike' ? 5 : 8.5;
        beams.setMatrixAt(beams.count++, matrix.makeRotationY(v.yaw).setPosition(v.x + Math.sin(v.yaw) * reach, 0.04, v.z + Math.cos(v.yaw) * reach));
      }
      beams.instanceMatrix.needsUpdate = true;
    }

    if (marked) {
      beacon.position.set(marked.x, 0, marked.z);
      arrow.position.y = (marked.body ? 2.7 : 4.6) + Math.sin(time * 3.2) * 0.18;
      arrow.rotation.y = time * 1.5;
      const d = Math.hypot(marked.x - player.x, marked.z - player.z);
      beam.visible = d > 12;
      beacon.visible = !talking;
    }
    if (confetti.visible) {
      let alive = false;
      flakes.forEach((f, i) => {
        f.vy -= 9 * dt;
        f.vx *= 1 - dt;
        f.vz *= 1 - dt;
        f.vy = Math.max(f.vy, -2.2);
        f.y = Math.max(0.05, f.y + f.vy * dt);
        f.x += f.vx * dt;
        f.z += f.vz * dt;
        f.spin += dt * 5 * (f.y > 0.06);
        alive ||= f.y > 0.06;
        confetti.setMatrixAt(i, matrix.makeRotationX(f.spin).setPosition(f.x, f.y, f.z));
      });
      confetti.instanceMatrix.needsUpdate = true;
      if (!alive) {
        confetti.visible = false;
        flakes = [];
      }
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) {
      last = now;
      return;
    }
    const passed = (now - last) / 1000;
    last = now;
    step(Math.min(passed, 0.05));
    look.render();
    // Gives up detail step by step when the device cannot keep up.
    frames += 1;
    slow += passed;
    if (frames === 60) {
      const average = slow / frames;
      if (average > 0.03 && average < 0.5) {
        if (sharpness > 1.1) sharpness = Math.max(1, sharpness - 0.3);
        else if (tier.shadowSize > 1024) look.setTier({ shadowSize: 1024, shadowReach: 28, near: 3, fine: 30 });
        else if (sharpness > 0.85) sharpness = 0.8;
        else if (tier.film) look.setTier({ film: false });
        else look.setTier({ shadows: false });
        resize();
      }
      frames = slow = 0;
    }
  }
  requestAnimationFrame(frame);
  return world;
}
