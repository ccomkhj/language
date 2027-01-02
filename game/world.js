// The running town: light, movement, camera and everything that moves.
import {
  BoxGeometry, BufferAttribute, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, Fog, Group, HemisphereLight, IcosahedronGeometry,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Quaternion, RingGeometry, SRGBColorSpace,
  Scene, Sprite, SpriteMaterial, CanvasTexture, Vector3, WebGLRenderer,
} from './vendor/three.js';
import { COLS, ROWS, T, PLACES, centre, isOpen, isRoad, nearestTile, placeAt, tile, tileAt } from './map.mjs';
import { createInput } from './input.js';
import { Strollers, Traffic, Walkers } from './life.js';
import { Crowd } from './people.js';
import { Fleet, KINDS } from './vehicles.js';
import { buildTown, glow } from './town.js';
import { ink } from './mesher.js';
import { play } from './sound.js';

const HOUR = 50; // Seconds for one hour in town.

// Sky, sun and shade through the day. Everything between two rows is mixed.
const DAY = [
  [0, '#0c1730', '#22325a', '#9fb4ea', 0.5, '#3b4c80', 1.5],
  [5, '#0f1c38', '#33406b', '#9fb4ea', 0.5, '#42517f', 1.5],
  [6.5, '#3f6f9c', '#f7b690', '#ffb886', 1.9, '#b6b6cf', 2.1],
  [9, '#3f9ad0', '#d6ecee', '#fff0d6', 2.7, '#e3eff2', 2.5],
  [15, '#3a93cf', '#cfe9f0', '#fff4e2', 2.8, '#e3eff2', 2.5],
  [18.5, '#4a84bb', '#f9cf9f', '#ffcf94', 2.6, '#d2cfdc', 2.2],
  [20, '#31468a', '#f4936a', '#ff9c6b', 1.5, '#8f8fc0', 1.9],
  [21.5, '#101d3e', '#3d4170', '#9fb4ea', 0.55, '#43548a', 1.55],
  [24, '#0c1730', '#22325a', '#9fb4ea', 0.5, '#3b4c80', 1.5],
];
const darkness = (hour) => (hour < 5.5 || hour > 21.5 ? 1 : hour < 7 ? 1 - (hour - 5.5) / 1.5 : hour > 19.5 ? (hour - 19.5) / 2 : 0);

const PARKED = [
  ['bike', 7.3, 6.1, 1.4, '#1f2e78'], ['bike', 7.3, 6.2, 1.4, '#b12e18'], ['bike', 6.4, 20.9, 1.4, '#24452f'], ['bike', 6.4, 21, 1.4, '#efb32b'],
  ['bike', 12, 11, 0.4, '#b12e18'], ['bike', 15, 11, -0.4, '#1f2e78'], ['bike', 24.6, 15.5, 0, '#24452f'], ['bike', 13.2, 23.8, 1.2, '#efb32b'],
  ['bike', 25.12, 4.6, 0, '#b12e18'], ['bike', 20.3, 15.4, 1.2, '#1f2e78'], ['bike', 28.4, 21.3, 1.4, '#efb32b'],
  ['car', 3.8, 5.3, 0, '#f1e3bd'], ['car', 4.1, 5.3, 0, '#1f2e78'], ['car', 4.2, 19.45, 1.57, '#b12e18'], ['van', 10.5, 12.2, 0, '#b12e18'],
  ['car', 22, 19.45, 1.57, '#8fa3ab'], ['car', 27.5, 15.45, 1.57, '#24452f'], ['van', 27, 21.45, 1.57, '#0f3f46'], ['car', 28.5, 5, 0, '#182126'],
  ['car', 21, 23.5, 1.57, '#efb32b'], ['car', 14.6, 15.45, 1.57, '#f1e3bd'],
];

export function createWorld({ stage, spots, cast, reduced, saved }) {
  const renderer = new WebGLRenderer({ antialias: devicePixelRatio < 2, powerPreference: 'high-performance' });
  let sharpness = Math.min(devicePixelRatio, 1.75);
  renderer.setPixelRatio(sharpness);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.outputColorSpace = SRGBColorSpace;
  stage.append(renderer.domElement);
  renderer.domElement.setAttribute('aria-label', 'The town of Letternau');

  const scene = new Scene();
  scene.fog = new Fog('#cfe6ea', 70, 230);
  const camera = new PerspectiveCamera(60, 1, 0.25, 520);

  const sun = new DirectionalLight('#ffffff', 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 10, far: 190 });
  const fill = new HemisphereLight('#bcd3de', '#8c8a78', 1.7);
  scene.add(sun, sun.target, fill);

  const sky = new Mesh(new IcosahedronGeometry(430, 4), new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, fog: false, depthWrite: false }));
  const skyPoints = sky.geometry.attributes.position;
  sky.geometry.setAttribute('color', new BufferAttribute(new Float32Array(skyPoints.count * 3), 3));
  sky.renderOrder = -1;
  scene.add(sky);

  const town = buildTown({ scene, spots, signs: cast.signs });
  const crowd = new Crowd(scene);
  const fleet = new Fleet(scene);
  const traffic = new Traffic(13);
  const walkers = new Walkers(38);
  const input = createInput(stage);

  /* ---------- Player ---------- */

  const home = placeAt('bahnhof');
  const player = { x: home.x - 4, y: 0, z: home.z - 5, yaw: 0, speed: 0, phase: 0, stride: 0, size: 1, vehicle: null, look: { skin: '#e9bb96', hair: '#3b271b', long: false, top: '#efb32b', legs: '#1f2e78' } };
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
  // Moves a circle out of everything it touches. Returns how hard it was pushed.
  function collide(body, radius) {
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
        if (d >= radius + r || d < 1e-6) continue;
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

  const parked = PARKED.map(([kind, x, z, angle, colour]) => ({ kind, x: x * T, z: z * T, yaw: angle, colour, speed: 0 }));
  const toggleDistance = (v) => Math.hypot(v.x - player.x, v.z - player.z) - KINDS[v.kind].length;
  function mount(vehicle) {
    player.vehicle = vehicle;
    vehicle.mine = true;
    vehicle.speed = 0;
    Object.assign(player, { x: vehicle.x, z: vehicle.z, yaw: vehicle.yaw, speed: 0 });
    play.pick();
  }
  function dismount() {
    const vehicle = player.vehicle;
    if (!vehicle) return;
    vehicle.speed = 0;
    vehicle.mine = false;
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
  const arrow = new Mesh(new ConeGeometry(0.42, 0.9, 4).rotateX(Math.PI), new MeshBasicMaterial({ color: '#f6b73c', fog: false }));
  const ring = new Mesh(new RingGeometry(1.35, 1.65, 32).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#f6b73c', transparent: true, opacity: 0.9 }));
  const beam = new Mesh(new CylinderGeometry(0.9, 0.9, 60, 16, 1, true), new MeshBasicMaterial({ color: '#f6b73c', transparent: true, opacity: 0.16, side: DoubleSide, depthWrite: false, fog: false }));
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
        way.setMatrixAt(way.count++, matrix.compose(at.set(x, 0.1, z), turn, one));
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
    const sprite = new Sprite(new SpriteMaterial({ map: bubbleTexture, fog: false }));
    sprite.visible = false;
    scene.add(sprite);
    return sprite;
  });

  const confetti = new InstancedMesh(new BoxGeometry(0.16, 0.02, 0.24), new MeshLambertMaterial({}), 90);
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
    const body = { look: { skin: '#e9bb96', hair: '#3b271b', top: '#3c4a50', legs: '#22292d', ...person.look }, x: 0, y: 0, z: 0, yaw: 0, phase: 0, stride: 0, size: 1, cheer: 0, gone: Boolean(person.hidden) };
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
      const reach = v.kind === 'bike' ? 0.7 : 1.45;
      const [dx, dz] = [player.x - v.x, player.z - v.z];
      const d = Math.hypot(dx, dz);
      if (d < reach && d > 0.01) {
        player.x += (dx / d) * (reach - d);
        player.z += (dz / d) * (reach - d);
      }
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
  const wedge = { x: 0, z: 0, time: 0, back: 0 };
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
    if (gas > 0.3 && moved < 0.6) wedge.back = 0.9;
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
      hit = Math.max(hit, collide(probe, kind.radius));
      v.x += probe.x - before.x;
      v.z += probe.z - before.z;
    }
    for (const other of [...traffic.cars, ...parked]) {
      if (other === v || Math.abs(other.x - v.x) > 5) continue;
      const reach = (other.kind === 'bike' ? 0.5 : 1.3) + kind.radius;
      const [dx, dz] = [v.x - other.x, v.z - other.z];
      const d = Math.hypot(dx, dz);
      if (d >= reach || d < 0.01) continue;
      v.x += (dx / d) * (reach - d);
      v.z += (dz / d) * (reach - d);
      if (Math.abs(v.speed) > 3) hit = Math.max(hit, 0.2);
      // Whoever is pushed makes room.
      if (other.aside !== undefined) Object.assign(other, { shoved: 2.5, shovedTo: dx * Math.cos(other.yaw) - dz * Math.sin(other.yaw) > 0 ? 3 : -3 });
      if (other.kind === 'bike' || parked.includes(other)) {
        other.x -= (dx / d) * 0.15;
        other.z -= (dz / d) * 0.15;
        collide(other, KINDS[other.kind].radius);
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
      // The title: a slow turn over the market square.
      const [x, z] = [13.5 * T, 10.8 * T];
      wishFocus.set(x, 5, z);
      wishEye.set(x + Math.sin(tour + 0.5) * 62, 27, z + Math.cos(tour + 0.5) * 62);
    } else if (partner) {
      const who = onCamera ?? partner;
      const [dx, dz] = [player.x - who.x, player.z - who.z];
      const d = Math.hypot(dx, dz) || 1;
      const [nx, nz] = [dx / d, dz / d];
      wishEye.set(who.x + nx * (portrait ? 3.1 : 2.7) + nz * 0.85, 1.72, who.z + nz * (portrait ? 3.1 : 2.7) - nx * 0.85);
      wishFocus.set(who.x, 1.5, who.z);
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
    const covered = running ? (!talking ? 0 : side ? sheet.wide : sheet.high) : portrait ? 0.24 : side ? -0.2 : 0.12;
    shift += (covered - shift) * Math.min(1, dt * 7);
    if (Math.abs(shift) > 0.002) camera.setViewOffset(width, height3, side ? shift * width : 0, side ? 0 : shift * height3, width, height3);
    else if (camera.view) camera.clearViewOffset();
  }

  const beams = new Mesh(new PlaneGeometry(7, 15).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#ffe3a3', map: glow(), transparent: true, opacity: 0, depthWrite: false }));
  scene.add(beams);

  let [width, height3] = [1, 1];
  function resize() {
    [width, height3] = [stage.clientWidth || 1, stage.clientHeight || 1];
    renderer.setSize(width, height3);
    camera.aspect = width / height3;
    camera.fov = camera.aspect < 1 ? 64 : 50;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(stage);
  resize();

  /* ---------- Light ---------- */

  const [top, low, ray, shade, mix] = [new Color(), new Color(), new Color(), new Color(), new Color()];
  let lightAge = 99;
  function light() {
    let i = DAY.findIndex((row) => row[0] > hour) - 1;
    if (i < 0) i = DAY.length - 2;
    const [a, b] = [DAY[i], DAY[i + 1]];
    const f = (hour - a[0]) / (b[0] - a[0]);
    const between = (target, n) => target.copy(ink(a[n])).lerp(ink(b[n]), f);
    between(top, 1);
    between(low, 2);
    sun.color.copy(between(ray, 3));
    sun.intensity = a[4] + (b[4] - a[4]) * f;
    fill.color.copy(between(shade, 5));
    fill.intensity = a[6] + (b[6] - a[6]) * f;
    scene.fog.color.copy(low);
    const colours = sky.geometry.attributes.color;
    for (let n = 0; n < skyPoints.count; n++) {
      const t = Math.max(0, Math.min(1, skyPoints.getY(n) / 240));
      mix.copy(low).lerp(top, t ** 0.7);
      colours.setXYZ(n, mix.r, mix.g, mix.b);
    }
    colours.needsUpdate = true;
  }

  /* ---------- Loop ---------- */

  const ticks = new Set();
  const extras = new Set();
  let guided = null;
  let talking = false;
  let time = 0;
  let last = performance.now();
  let slow = 0;
  let frames = 0;
  const sunWay = new Vector3();

  const world = {
    player, input, camera, scene, town, extras, walkers: walkers.people, parked, traffic, renderer,
    get hour() { return hour; },
    get yaw() { return yaw; },
    get guided() { return guided; },
    guide(path) { guided = path; },
    onTick(fn) {
      ticks.add(fn);
      return () => ticks.delete(fn);
    },
    boost(factor, seconds) { push = { factor, left: seconds }; },
    setHour(value) {
      hour = value;
      lightAge = 99;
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
      if (body && !body.gone) onCamera = body;
      if (body && !partner) partner = body;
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
    town.update(dt, darkness(hour));
    aim(dt);

    lightAge += dt;
    if (lightAge > 1) {
      light();
      lightAge = 0;
    }
    const a = ((Math.max(6, Math.min(20.5, hour)) - 6) / 14.5) * Math.PI;
    sunWay.set(Math.cos(a) * 0.9, 0.35 + Math.sin(a) * 0.9, 0.45).normalize();
    const centreOn = running ? player : { x: 13.5 * T, z: 11 * T };
    sun.target.position.set(Math.round(centreOn.x), 0, Math.round(centreOn.z));
    sun.position.copy(sun.target.position).addScaledVector(sunWay, 95);
    sky.position.set(camera.position.x, 0, camera.position.z);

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
    fleet.draw([...traffic.cars, ...parked]);
    beams.visible = Boolean(player.vehicle) && darkness(hour) > 0.1;
    if (beams.visible) {
      const reach = player.vehicle.kind === 'bike' ? 5 : 8.5;
      beams.material.opacity = darkness(hour) * 0.4;
      beams.position.set(player.x + Math.sin(player.yaw) * reach, 0.12, player.z + Math.cos(player.yaw) * reach);
      beams.rotation.y = player.yaw;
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
    renderer.render(scene, camera);
    // Gives up detail step by step when the device cannot keep up.
    frames += 1;
    slow += passed;
    if (frames === 60) {
      const average = slow / frames;
      if (average > 0.03 && average < 0.5) {
        if (sharpness > 1) renderer.setPixelRatio((sharpness = Math.max(1, sharpness - 0.4)));
        else if (sun.castShadow) sun.castShadow = false;
        else if (sharpness > 0.75) renderer.setPixelRatio((sharpness = 0.75));
        resize();
      }
      frames = slow = 0;
    }
  }
  light();
  requestAnimationFrame(frame);
  return world;
}
