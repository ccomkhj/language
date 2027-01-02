// Two ways to use words with your whole body: riding through the right gate, and catching the
// words of a sentence in the right order.
import { BoxGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, SRGBColorSpace } from './vendor/three.js';
import { DIRS, T, centre, isOpen, isRoad, nearestTile, placeAt, route, tile, tileAt } from './map.mjs';
import { gapTask, gateTask, gapsOf, pieces, shuffle } from './lessons.mjs';
import { INKS } from './town.js';
import { play } from './sound.js';

const DISPLAY = '"Paytone One", "Rubik", system-ui, sans-serif';

export function label(text, [ground, letter], width = 512, height = 160) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  g.fillStyle = ground;
  g.fillRect(0, 0, width, height);
  g.font = `100px ${DISPLAY}`;
  const size = Math.min(height * 0.66, (100 * (width - 50)) / g.measureText(text).width);
  g.font = `${size}px ${DISPLAY}`;
  g.fillStyle = letter;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, width / 2, height * 0.54);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
const discard = (object) => {
  object.removeFromParent();
  object.traverse((part) => {
    part.geometry?.dispose();
    for (const material of [part.material].flat().filter(Boolean)) {
      material.map?.dispose();
      material.dispose();
    }
  });
};

const roadTile = (c, r) => tile(c, r) === '+' || tile(c, r) === '=';
const direction = ([a, b], [c, d]) => [Math.sign(c - a), Math.sign(d - b)];
const straight = (path, i) => {
  const [a, b] = [direction(path[i - 1], path[i]), direction(path[i], path[i + 1])];
  return a[0] === b[0] && a[1] === b[1] && DIRS.filter(([dc, dr]) => roadTile(path[i][0] + dc, path[i][1] + dr)).length === 2;
};
function gatesOn(path, spacing) {
  const gates = [];
  for (let i = 3; i < path.length - 2; i++) if (straight(path, i) && i - (gates.at(-1) ?? -9) >= spacing) gates.push(i);
  return gates;
}

// A way with enough straight stretches for all gates. Takes a detour if the direct way is too short.
export function rideRoute(from, to, count, spacing) {
  const start = nearestTile(from.x, from.z, isRoad);
  const end = nearestTile(to.x, to.z, isRoad);
  let best = route(start, end, isRoad);
  let most = gatesOn(best, spacing).length;
  if (most >= count) return best;
  for (let r = 0; r < 30; r++) {
    for (let c = 0; c < 36; c++) {
      if (!roadTile(c, r) || DIRS.filter(([dc, dr]) => roadTile(c + dc, r + dr)).length < 3) continue;
      const path = [...route(start, [c, r], isRoad), ...route([c, r], end, isRoad).slice(1)];
      if (new Set(path.map(String)).size !== path.length) continue;
      const gates = Math.min(gatesOn(path, spacing).length, count);
      if (gates > most || (gates === most && path.length < best.length)) [best, most] = [path, gates];
    }
  }
  return best;
}

export function ride({ world, bar, cards, words, place, chase, onAnswer }) {
  const { player, scene } = world;
  const target = placeAt(place);
  const spacing = player.vehicle && player.vehicle.kind !== 'bike' ? 5 : 4;
  const path = rideRoute(player, target, cards.length, spacing);
  const stops = gatesOn(path, spacing).slice(0, cards.length);
  let index = -1;
  let gate = null;
  let right = 0;

  const rival = chase && { ...chase, progress: 0, phase: 0, stride: 1.6, pose: 'walk' };
  if (rival) world.extras.add(rival);

  const points = path.map(([c, r]) => centre(c, r));
  // Looks only a little ahead, because the way may pass the same corner twice.
  let reached = 0;
  const progressOf = (p) => {
    let best = reached;
    let distance = Infinity;
    points.forEach(([x, z], i) => {
      if (i < reached - 1 || i > reached + 5) return;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < distance) [best, distance] = [i, d];
    });
    reached = best;
    const next = points[Math.min(best + 1, points.length - 1)];
    const before = points[Math.max(best - 1, 0)];
    const [dx, dz] = [next[0] - before[0], next[1] - before[1]];
    const l = Math.hypot(dx, dz) || 1;
    return best * T + ((p.x - points[best][0]) * dx + (p.z - points[best][1]) * dz) / l;
  };
  const along = (metres) => {
    const i = Math.max(0, Math.min(points.length - 2, Math.floor(metres / T)));
    const f = Math.max(0, Math.min(1, metres / T - i));
    return [points[i][0] + (points[i + 1][0] - points[i][0]) * f, points[i][1] + (points[i + 1][1] - points[i][1]) * f, Math.atan2(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1])];
  };

  function nextGate() {
    index += 1;
    if (index >= stops.length) {
      world.guide(null);
      return bar.clear();
    }
    const task = gateTask(cards[index], words);
    const i = stops[index];
    const [x, z] = centre(...path[i]);
    const [dx, dz] = direction(path[i - 1], path[i]);
    const group = new Group();
    const inks = INKS[(cards[index].group - 1) % 6];
    task.options.forEach((option, side) => {
      const s = side ? 1 : -1; // Right of the way ahead is (-dz, dx).
      const board = new Mesh(new PlaneGeometry(4.5, 1.5), new MeshBasicMaterial({ map: label(option, inks), fog: false }));
      board.position.set(-dz * s * 2.45, 3.3, dx * s * 2.45);
      board.rotation.y = Math.atan2(-dx, -dz);
      const carpet = new Mesh(new PlaneGeometry(4.5, 1.2).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: inks[1], transparent: true, opacity: 0.85 }));
      carpet.position.set(-dz * s * 2.45, 0.07, dx * s * 2.45);
      carpet.rotation.y = Math.atan2(-dx, -dz);
      group.add(board, carpet);
    });
    for (const s of [-4.85, 0, 4.85]) {
      const post = new Mesh(new BoxGeometry(0.16, 4.1, 0.16), new MeshLambertMaterial({ color: '#22292d' }));
      post.position.set(-dz * s, 2.05, dx * s);
      group.add(post);
    }
    group.position.set(x, 0, z);
    scene.add(group);
    gate = { task, group, x, z, dx, dz, at: i, armed: false };
    world.guide(path.slice(index ? stops[index - 1] : 0, i + 2));
    bar.gate(task, `${index + 1}/${stops.length}`);
  }

  // After a wrong turn the arrows lead back. A gate seen from behind turns round, so nobody has to.
  let sinceLook = 0;
  function findWayBack() {
    const away = Math.min(...world.guided.map(([c, r]) => Math.hypot(centre(c, r)[0] - player.x, centre(c, r)[1] - player.z)));
    const behind = !gate.armed && (player.x - gate.x) * gate.dx + (player.z - gate.z) * gate.dz > 9;
    if (away < 15 && !behind) return;
    const back = route(nearestTile(player.x, player.z, isRoad), path[gate.at], isRoad);
    const [from, to] = back.slice(-2);
    if (!to) return;
    const [dx, dz] = direction(from, to);
    if (dx * gate.dx + dz * gate.dz < -0.5) {
      Object.assign(gate, { dx: -gate.dx, dz: -gate.dz });
      gate.group.rotation.y += Math.PI;
    }
    const on = (way) => [to[0] + gate.dx * way, to[1] + gate.dz * way];
    const arrived = dx * gate.dx + dz * gate.dz > 0.5;
    // From a side street: first to the tile in front of the gate.
    world.guide(arrived ? [...back, on(1)] : [...route(back[0], on(-1), isRoad), to, on(1)]);
  }

  world.turnTo(Math.atan2(points[1][0] - points[0][0], points[1][1] - points[0][1]));

  return new Promise((resolve) => {
    nextGate();
    const stop = world.onTick((dt) => {
      sinceLook += dt;
      if (gate && sinceLook > 1) {
        sinceLook = 0;
        findWayBack();
      }
      if (gate) {
        const [px, pz] = [player.x - gate.x, player.z - gate.z];
        const depth = px * gate.dx + pz * gate.dz;
        const side = -px * gate.dz + pz * gate.dx;
        if (depth < 0 && depth > -30 && Math.abs(side) < 8) gate.armed = true;
        else if (depth < 0 || Math.abs(side) > 12) gate.armed = false;
        if (gate.armed && depth >= 0 && depth < 12 && Math.abs(side) < 8) {
          const { task, group } = gate;
          const good = task.options[side > 0 ? 1 : 0] === task.answer;
          gate = null;
          onAnswer(task.id, good);
          play[good ? 'right' : 'wrong']();
          bar.solved(task, good);
          world.boost(good ? 1.45 : 0.45, good ? 2.2 : 1.4);
          if (good) right += 1;
          const [keep, drop] = group.children[0].material.map && task.options[0] === task.answer ? [0, 2] : [2, 0];
          group.children[drop].visible = false;
          group.children[keep].scale.setScalar(1.15);
          setTimeout(() => discard(group), 900);
          setTimeout(nextGate, 950);
        }
      }
      if (rival) {
        const mine = progressOf(player);
        const lead = Math.max(5, 30 - right * 3.5);
        const end = (points.length - 1) * T;
        const wish = Math.min(mine + lead, end);
        const speed = Math.min(Math.max(0, (wish - rival.progress) * 1.5), 11);
        rival.progress += speed * dt;
        const [x, z, yaw] = along(rival.progress);
        Object.assign(rival, { x: x - Math.cos(yaw) * 2.6, z: z + Math.sin(yaw) * 2.6, yaw, stride: Math.min(1.7, speed / 3), phase: rival.phase + speed * dt * 2.4 });
      }
      const there = Math.hypot(player.x - target.x, player.z - target.z) < (rival ? 13 : 9);
      if (!gate && index >= stops.length && there) {
        stop();
        bar.clear();
        world.guide(null);
        if (rival) world.extras.delete(rival);
        resolve({ right, total: stops.length });
      }
    });
  });
}

const open = (world, x, z) => isOpen(tileAt(x, z)) && !world.blocked(x, z, 1.2);

export async function hunt({ world, bar, cards, words, place, onAnswer }) {
  const { player, scene } = world;
  const middle = placeAt(place);
  let clean = 0;

  for (const [round, card] of cards.entries()) {
    const example = [...card.examples].sort((a, b) => gapsOf(pieces(a.de)).length - gapsOf(pieces(b.de)).length)[0];
    const task = gapTask({ id: card.id, ...example }, words);
    const inks = INKS[(card.group - 1) % 6];
    const taken = [];
    const blocks = shuffle(task.tiles).map((word, i) => {
      let at = [middle.x, middle.z];
      for (let tries = 0; tries < 80; tries++) {
        const [a, d] = [Math.random() * 2 * Math.PI, 5 + Math.random() * 13];
        // The first two lie in view, so it is clear what to do. The others have to be found.
        const ahead = i < 2 && tries < 40;
        const [b, e] = [world.yaw + (Math.random() - 0.5) * 0.9, 6 + Math.random() * 6];
        const spot = ahead ? [player.x + Math.sin(b) * e, player.z + Math.cos(b) * e] : [middle.x + Math.sin(a) * d, middle.z + Math.cos(a) * d];
        if (!open(world, ...spot) || Math.hypot(spot[0] - player.x, spot[1] - player.z) < 4) continue;
        if (taken.some(([x, z]) => Math.hypot(x - spot[0], z - spot[1]) < 4.5 - tries * 0.04)) continue;
        at = spot;
        break;
      }
      taken.push(at);
      const width = Math.max(1.5, 0.55 + word.length * 0.27);
      const face = new MeshBasicMaterial({ map: label(word, inks, Math.round(160 * width), 160) });
      const side = new MeshLambertMaterial({ color: '#7f8d93' });
      const mesh = new Mesh(new BoxGeometry(width, 1, 0.5), [side, side, side, side, face, side]);
      mesh.castShadow = true;
      mesh.name = word;
      mesh.position.set(at[0], 1.2, at[1]);
      scene.add(mesh);
      return { word, mesh, x: at[0], z: at[1], wait: 0 };
    });
    let found = 0;
    let misses = 0;
    let time = 0;
    bar.hunt(task, 0, `${round + 1}/${cards.length}`);

    await new Promise((resolve) => {
      const stop = world.onTick((dt) => {
        time += dt;
        for (const block of [...blocks]) {
          const { mesh } = block;
          mesh.position.x += (block.x - mesh.position.x) * Math.min(1, dt * 6);
          mesh.position.z += (block.z - mesh.position.z) * Math.min(1, dt * 6);
          mesh.position.y = 1.15 + Math.sin(time * 2.4 + block.x) * 0.14 + Math.max(0, block.wait) * 1.6;
          mesh.rotation.y = Math.atan2(world.camera.position.x - mesh.position.x, world.camera.position.z - mesh.position.z);
          block.wait -= dt;
          if (block.wait > 0 || Math.hypot(block.x - player.x, block.z - player.z) > 1.5) continue;
          if (block.word.toLowerCase() === task.answer[found].toLowerCase()) {
            found += 1;
            play.pick();
            discard(mesh);
            blocks.splice(blocks.indexOf(block), 1);
            bar.hunt(task, found, `${round + 1}/${cards.length}`);
            if (found === task.answer.length) {
              stop();
              resolve();
              return;
            }
          } else {
            // The wrong block jumps away.
            misses += 1;
            play.wrong();
            block.wait = 0.9;
            for (let tries = 0; tries < 20; tries++) {
              const a = Math.random() * 2 * Math.PI;
              const spot = [block.x + Math.sin(a) * 6, block.z + Math.cos(a) * 6];
              if (!open(world, ...spot) || Math.hypot(spot[0] - middle.x, spot[1] - middle.z) > 20) continue;
              [block.x, block.z] = spot;
              break;
            }
          }
        }
      });
    });
    blocks.forEach(({ mesh }) => discard(mesh));
    onAnswer(card.id, misses === 0);
    if (!misses) clean += 1;
    play.right();
    bar.solved(task, true);
    await new Promise((resolve) => setTimeout(resolve, 1900));
  }
  bar.clear();
  return { right: clean, total: cards.length };
}
