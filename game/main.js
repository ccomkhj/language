import { h, icon } from '../app/dom.js';
import { speak } from '../app/speech.js';
import { openStore } from '../app/store.js';
import { cityKey, cleanCity, emptyCity } from '../app/progress.mjs';
import { meaningTask, gapTask, nextCards, remember, KNOWN_AFTER, shuffle, wordPool, plain } from './lessons.mjs';
import { T, PLACES, columnSpots, isHouse, isOpen, nearestTile, placeAt, route, tile, tileAt } from './map.mjs';
import { parseScript } from './script.mjs';
import { createWorld, prepare } from './world.js';
import { createTalk, sentenceBar } from './talk.js';
import { ride, hunt } from './games.js';
import { createMap } from './plan.js';
import { inksOf } from './town.js';
import { engineSound, mute, play, wakeSound } from './sound.js';

const root = document.querySelector('#town');
const { code, speech, slug } = root.dataset;
const INKS = 6;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const json = async (path) => {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
};
const text = async (path) => {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.text();
};

function message(title, body, ...actions) {
  root.replaceChildren(h('main.cover', { 'data-ink': 0 }, h('h1.cover-title.small', {}, title), h('p', { role: 'alert' }, body), h('div.cover-actions', {}, actions)));
}

async function load() {
  root.replaceChildren(h('main.cover', { 'data-ink': 0 }, h('h1.cover-title', { lang: code }, 'Letternau'), h('p', { role: 'status' }, 'Setting the type …')));
  const index = await json('../groups.json');
  const [assets, cast, story, scenes, ...groups] = await Promise.all([
    prepare(),
    json('cast.json'),
    text('story.txt'),
    text('scenes.txt'),
    ...index.groups.map(({ file }) => json(`../groups/${file}`)),
    document.fonts.load('40px "Paytone One"', 'Plakat').catch(() => {}),
  ]);
  const cards = new Map();
  groups.slice(0, index.groups.length).forEach((group, g) =>
    group.expressions.forEach((entry, i) => cards.set(`${g + 1}.${i + 1}`, { ...entry, id: `${g + 1}.${i + 1}`, group: g + 1 })),
  );
  return { index, cast, story: parseScript(story).missions, scenes: parseScript(scenes).missions, cards, assets };
}

function start({ index, cast, story, scenes, cards, assets }) {
  const store = openStore(slug);
  const total = index.groups.length;
  const KEY = cityKey(slug);

  /* ---------- Saving ---------- */

  let city = emptyCity();
  try {
    city = cleanCity(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    // Unreadable or blocked: start fresh, in memory if need be.
  }
  const save = () => {
    if (world) Object.assign(city, { x: Math.round(world.player.x), z: Math.round(world.player.z), hour: Math.round(world.hour * 10) / 10 });
    try {
      localStorage.setItem(KEY, JSON.stringify(city));
    } catch {
      // Private mode or full storage. The game goes on until the tab closes.
    }
  };
  const settings = { voice: city.voice !== false, english: city.english === true, sound: city.sound !== false };
  const setSetting = (name, value) => {
    settings[name] = city[name] = value;
    if (name === 'sound') mute(!value);
    save();
  };
  mute(!settings.sound);

  // One memory for cards and game: a miss goes on the pile to repeat, three rested successes
  // mean known. What the player marked as known by hand stays known until it is missed.
  function onAnswer(id, right) {
    city.seen[id] = remember(city.seen[id], right, Date.now());
    if (!right) store.mark(id, 'unknown');
    else if (city.seen[id][0] >= KNOWN_AFTER && !store.isKnown(id)) store.mark(id, 'known');
    save();
  }
  const all = [...cards.values()];
  const words = { families: cast.families, pool: wordPool(all, cast.families) };
  const choice = { get memory() { return city.seen; }, isKnown: store.isKnown, isToRepeat: store.isToRepeat, isImportant: store.isImportant };
  // For rides and street talk: groups already on a poster or in the card app come first.
  const pickCards = (count) => {
    const open = new Set(Object.keys(city.posters).map(Number));
    for (let g = 1; g <= total; g++) if (store.isDone(g) || store.at(g)) open.add(g);
    for (let g = 1; open.size < 3 && g <= total; g++) open.add(g);
    const ids = all.filter((card) => open.has(card.group) && !store.isKnown(card.id)).map((card) => card.id);
    const more = all.filter((card) => !ids.includes(card.id)).map((card) => card.id);
    return [...nextCards(ids, count, choice, Date.now()), ...nextCards(more, count, choice, Date.now())].slice(0, count).map((id) => cards.get(id));
  };

  /* ---------- Screen ---------- */

  const stage = h('div.stage3d');
  const hud = h('div.hud');
  const layer = h('div.layer');
  root.replaceChildren(stage, hud, layer);

  const spots = columnSpots(total);
  let world;
  try {
    world = createWorld({ stage, spots, cast, reduced, assets, saved: city.chapterStarted ? city : null });
  } catch (error) {
    console.error(error);
    return message('No 3D here', 'This browser could not start 3D graphics. The expressions work without it.', h('a.button', { href: '../' }, 'Open the cards'));
  }
  const { player, input } = world;
  const bar = sentenceBar(layer, code);

  const talk = createTalk(layer, {
    code,
    locale: speech,
    cardOf: (id) => cards.get(id),
    store,
    settings,
    onAnswer,
    onOpen: () => {
      input.enabled = false;
      input.stop();
      player.speed = 0;
      if (player.vehicle) player.vehicle.speed = 0;
      hud.classList.add('talking');
    },
    onClose: () => {
      input.enabled = true;
      hud.classList.remove('talking');
      world.endTalk();
      bubbles.replaceChildren();
    },
    onLayout: (sheet) => world.cover(sheet.offsetHeight, sheet.offsetWidth),
    onSpeaker: (person) => world.lookAtSpeaker(person.body),
  });

  const goalTitle = h('p.goal-title', {});
  const goalDe = h('p.goal-de', { lang: code });
  const goalEn = h('p.goal-en', {});
  const goalBox = h('section.goal', { 'aria-live': 'polite' }, goalTitle, goalDe, goalEn);
  const mapCanvas = h('canvas.minimap-canvas', { width: 264, height: 264 });
  const mapButton = h('button.minimap', { type: 'button', 'aria-label': 'Map and notebook', onclick: () => openBook() }, mapCanvas);
  const money = h('span.purse', {});
  const actionButton = h('button.action', { type: 'button', hidden: true });
  const mountButton = h('button.action.action-second', { type: 'button', hidden: true });
  const banner = h('div.banner', { role: 'status' });
  const bubbles = h('div.bubbles', { lang: code, 'aria-hidden': 'true' });
  hud.append(goalBox, h('div.corner', {}, mapButton, money), h('div.actions3d', {}, mountButton, actionButton), banner, bubbles);

  const plan = createMap({ spots, posters: () => city.posters, places: cast.places });

  function announceBanner(title, sub, ink = 0) {
    const card = h('div.banner-card', { 'data-ink': ink }, h('p.banner-title', { lang: code }, title), h('p', {}, sub));
    banner.replaceChildren(card);
    setTimeout(() => card.remove(), 3600);
  }
  function showMoney(change) {
    const printed = Object.values(city.posters).reduce((a, b) => a + b, 0);
    money.replaceChildren(h('span', { title: 'Inks printed' }, `${printed}/${total * 2}`), h('span', {}, `${city.euros} €`));
    if (change && !reduced) money.animate([{ scale: 1.2 }, { scale: 1 }], { duration: 350, easing: 'ease-out' });
  }
  function pay(amount) {
    city.euros += amount;
    play.coin();
    showMoney(true);
    save();
  }

  /* ---------- People ---------- */

  const people = {};
  for (const [id, person] of Object.entries(cast.people)) {
    const ink = Object.keys(people).length % INKS;
    people[id] = { id, name: person.name, role: person.role, pitch: person.pitch, ink, home: person.place, offset: person.offset ?? [0, 0], hidden: person.hidden, body: world.addPerson(person) };
  }
  const byName = new Map(Object.values(people).map((person) => [person.name, person]));
  const settle = (id, place = people[id].home, offset = people[id].offset) => world.putPerson(people[id].body, place, offset);
  const speaker = (name) => byName.get(name) ?? { name, pitch: 1, ink: 1 };
  const you = { name: 'Du', role: '', pitch: 1, ink: 3 };

  // Everybody stands around for the meeting and for the party.
  function gather(place, front) {
    const others = Object.keys(people).filter((id) => id !== front && !people[id].hidden);
    others.forEach((id, i) => {
      const a = Math.PI * (0.12 + (0.76 * i) / (others.length - 1));
      const into = place === 'druckerei' ? 1 : 1;
      settle(id, place, [Math.cos(a) * 5.4, into * Math.sin(a) * 4.6]);
    });
  }

  /* ---------- Conversations ---------- */

  async function converse(lines, lead, { canLeave = false, onMiss, onHit } = {}) {
    let last = null;
    let who = lead ?? you;
    for (const [i, line] of lines.entries()) {
      if (line.kind === 'say') {
        const person = line.name === 'Du' ? you : speaker(line.name);
        if (person !== you) who = { ...person, body: person.body ?? lead?.body };
        last = line;
        const next = lines[i + 1];
        // A question follows at once, together with the line it answers.
        if (next?.kind === 'choice') {
          world.lookAtSpeaker(who.body);
          continue;
        }
        if (!(await talk.speakLine(person === you ? you : who, line))) return null;
      } else if (line.kind === 'choice') {
        if (last && settings.voice) speak(plain(last.de), speech, { pitch: who.pitch });
        const result = await talk.choose(who, last, line, shuffle(line.options), { canLeave, onMiss });
        if (!result) return null;
        if (!result.misses) onHit?.();
        last = null;
      } else if (line.kind === 'gap') {
        const result = await talk.fill({ ...you, ink: who.ink }, gapTask(line, words), { canLeave, onMiss });
        if (!result) return null;
        if (!result.misses) onHit?.();
        last = null;
      }
    }
    return true;
  }

  /* ---------- What the player can do right now ---------- */

  let goal = null; // { kind, x, z, body, done }
  let busy = false; // A conversation, ride or hunt is going on.

  function setGoal(next, de = '', en = '') {
    goal = next;
    goalDe.textContent = de;
    goalEn.textContent = en;
    goalBox.hidden = !de;
    world.mark(next && (next.x !== undefined || next.body) ? next : null);
    path = null;
  }

  const near = (spot, reach) => Math.hypot(player.x - spot.x, player.z - spot.z) < reach;

  function nearestAction() {
    if (busy || talk.isOpen() || !started) return null;
    if (player.vehicle && Math.abs(player.vehicle.speed) > 2.5) return null;
    if (goal?.body && near(goal.body, 3.6)) return { label: 'Talk', act: () => goal.done() };
    // The column the story asks for comes before passers-by.
    const options = [];
    spots.forEach((spot, i) => near(spot, 3.3) && options.push({ d: Math.hypot(player.x - spot.x, player.z - spot.z) - (goal && near(goal, 4) ? 9 : 0), label: (city.posters[i + 1] ?? 0) < 2 ? 'Print' : 'Reprint', act: () => printPoster(i + 1) }));
    for (const person of Object.values(people)) {
      if (!person.body.gone && near(person.body, 3)) options.push({ d: Math.hypot(player.x - person.body.x, player.z - person.body.z), label: 'Talk', act: () => visit(person) });
    }
    for (const walker of world.walkers) {
      if (near(walker, 3)) options.push({ d: Math.hypot(player.x - walker.x, player.z - walker.z) + (walker.wants ? -2 : 1), label: 'Talk', act: () => meet(walker) });
    }
    return options.sort((a, b) => a.d - b.d)[0] ?? null;
  }
  const mountAction = () => {
    if (talk.isOpen() || locked || !started) return null;
    if (player.vehicle) return Math.abs(player.vehicle.speed) < 4 ? { label: player.vehicle.kind === 'bike' ? 'Get off' : 'Get out', act: () => world.dismount() } : null;
    const ride = world.nearestVehicle(3.2);
    return ride && { label: ride.kind === 'bike' ? 'Ride' : 'Drive', act: () => world.mount(ride) };
  };
  let locked = false;
  let action = null;
  let mounting = null;
  const perform = (what) => {
    wakeSound();
    what?.act();
  };
  actionButton.addEventListener('click', () => perform(action));
  mountButton.addEventListener('click', () => perform(mounting));

  /* ---------- Posters ---------- */

  async function printPoster(group) {
    busy = true;
    world.faceSpot(spots[group - 1]);
    const { title, titleEn, level } = index.groups[group - 1];
    const ink = (group - 1) % INKS;
    const done = city.posters[group] ?? 0;
    const mine = all.filter((card) => card.group === group);
    const part = done === 0 ? mine.slice(0, 5) : done === 1 ? mine.slice(5) : nextCards(mine.map((card) => card.id), 5, choice, Date.now()).map((id) => cards.get(id));
    const press = { name: title, role: `${titleEn} · ${level}`, ink, pitch: 1 };
    const intro = ['Find the right words for five expressions and the first ink goes on.', 'Five more expressions for the second ink.', 'Both inks are on. Print it again to stay in practice.'][done];
    const leave = () => {
      talk.close();
      busy = false;
    };
    if (!(await talk.notice(title, intro, { ink, label: 'Start printing' }))) return leave();

    const tasks = [
      ...part.map((card) => (city.seen[card.id]?.[0] ? { card, kind: 'fill' } : { card, kind: 'understand' })),
      ...shuffle(part).slice(0, 3).map((card) => ({ card, kind: 'fill' })),
    ];
    let misses = 0;
    for (const [i, { card, kind }] of tasks.entries()) {
      const person = { ...press, role: `${i + 1} of ${tasks.length}` };
      const again = tasks.slice(0, i).some((task) => task.card === card);
      const result =
        kind === 'understand'
          ? await talk.understand(person, meaningTask(card, mine), { canLeave: true })
          : await talk.fill(person, gapTask({ id: card.id, ...card.examples[again ? 1 : i % 2] }, words), { canLeave: true, hint: 'Complete the sentence:', done: title });
      if (!result) return leave();
      misses += result.misses ? 1 : 0;
    }
    if (misses > 3) {
      await talk.notice('The ink ran', `${misses} of ${tasks.length} went wrong. The expressions are on your pile to repeat. Try again whenever you like.`, { ink, label: 'Back to town' });
      return leave();
    }
    talk.close();
    const next = Math.min(2, done + 1);
    city.posters[group] = next;
    play.press();
    world.town.posters.draw(group, title, next);
    world.town.paint(group, next, !reduced);
    world.celebrate(spots[group - 1]);
    plan.redraw();
    announceBanner(title, next === 2 && done === 2 ? 'Reprinted' : next === 2 ? 'Second ink printed. The poster is complete.' : 'First ink printed', ink);
    pay(done === 2 ? 5 : 10);
    if (goal?.kind === 'poster') checkPosterGoal();
    setTimeout(() => (busy = false), 700);
  }
  const printed = () => Object.values(city.posters).reduce((a, b) => a + b, 0);
  function checkPosterGoal() {
    if (printed() >= goal.count) setTimeout(goal.done, 2600);
    else aimAtPoster();
  }
  function aimAtPoster() {
    const open = spots.map((spot, i) => ({ ...spot, group: i + 1 })).filter(({ group }) => (city.posters[group] ?? 0) < 2);
    const fresh = open.filter(({ group }) => !city.posters[group]);
    const next = (fresh.length ? fresh : open).sort((a, b) => a.group - b.group)[0];
    if (next) Object.assign(goal, { x: next.x, z: next.z });
    goalTitle.textContent = `${Math.min(printed(), goal.count)} of ${goal.count} inks`;
    world.mark(next ? goal : null);
    path = null;
  }

  /* ---------- People in the street ---------- */

  async function meet(walker) {
    busy = true;
    walker.held = true;
    walker.wants = false;
    world.startTalk(walker);
    const ink = Math.floor(Math.random() * INKS);
    const fits = (scene) => scene.titleEn === 'anybody' || (scene.titleEn === 'woman') === Boolean(walker.look.female);
    const open = scenes.filter((scene) => fits(scene) && !city.scenes.includes(scene.title));
    let ok;
    if (open.length && Math.random() < 0.75) {
      const scene = shuffle(open)[0];
      const person = { name: scene.title, role: '', pitch: walker.look.female ? 1.15 : 0.85, ink, body: walker };
      byName.set(scene.title, person);
      ok = await converse(scene.steps[0].lines, person, { canLeave: true });
      if (ok) city.scenes.push(scene.title);
    } else {
      const [card] = pickCards(1);
      const person = { name: cast.passer, role: '', pitch: walker.look.female ? 1.15 : 0.85, ink, body: walker };
      const siblings = all.filter((other) => other.group === card.group);
      ok = city.seen[card.id]?.[0]
        ? await talk.fill(person, gapTask({ id: card.id, ...card.examples[0] }, words), { canLeave: true })
        : await talk.understand(person, meaningTask(card, siblings), { canLeave: true });
    }
    talk.close();
    walker.held = false;
    busy = false;
    if (ok) pay(3);
  }

  const JOBS = { hilde: 'gates', emine: 'gates', samira: 'gates', anselm: 'hunt', krause: 'hunt' };
  async function visit(person) {
    const kind = JOBS[person.id];
    busy = true;
    world.startTalk(person.body);
    const line = shuffle(cast.visits)[0];
    if (!kind || !city.worked) {
      await talk.speakLine(person, line, 'Goodbye');
      talk.close();
      busy = false;
      return;
    }
    const wish = cast.jobs[kind];
    const accepted = await talk.offer(person, wish, [[kind === 'gates' ? 'Deliver it (6 gates)' : 'Collect them (3 sentences)', true], ['Not now', false]]);
    talk.close();
    busy = false;
    if (!accepted) return;
    const before = [goal, goalTitle.textContent, goalDe.textContent, goalEn.textContent];
    const targets = Object.keys(PLACES).filter((key) => !near(placeAt(key), 110));
    const place = kind === 'gates' ? shuffle(targets)[0] : 'markt';
    const result = await playGame(kind, place, pickCards(kind === 'gates' ? 6 : 3), kind === 'gates' ? `Lieferung: ${cast.places[place]}` : 'Buchstaben sammeln', kind === 'gates' ? 'Delivery' : 'Collect the words');
    announceBanner(`${result.right} / ${result.total}`, 'right at the first go', person.ink);
    pay(5 + result.right * 3);
    setGoal(before[0], before[2], before[3]);
    goalTitle.textContent = before[1];
    if (goal?.kind === 'poster' || goal?.kind === 'free') aimAtPoster();
  }

  /* ---------- Rides and hunts ---------- */

  async function playGame(kind, place, list, de, en, title = '') {
    busy = true;
    locked = true;
    const spot = placeAt(place);
    goalTitle.textContent = title;
    if (kind === 'hunt') {
      setGoal({ kind: 'go', ...spot }, de, en);
      locked = false;
      await until(() => near(spot, 15));
      world.dismount();
      locked = true;
      world.mark(null);
    } else {
      setGoal({ kind: 'go', ...spot }, de, en);
      world.ensureVehicle({ praxis: 'van', bibliothek: 'car' }[place] ?? 'bike');
    }
    const options = { world, bar, cards: list, words, place, onAnswer };
    if (kind === 'chase') {
      const thief = people.assistent;
      options.chase = { look: cast.people.assistent.look, x: player.x, z: player.z, y: 0, yaw: 0, size: 1 };
      thief.body.gone = true;
    }
    const result = await (kind === 'hunt' ? hunt(options) : ride(options));
    locked = false;
    busy = false;
    setGoal(null);
    return result;
  }
  const until = (test) =>
    new Promise((resolve) => {
      const stop = world.onTick(() => test() && (stop(), resolve()));
    });

  /* ---------- The story ---------- */

  const STEP = {
    async hour({ count }) {
      world.setHour(count);
    },
    async pay({ count }) {
      pay(count);
    },
    async scene({ lines }) {
      await converse(lines, null);
      talk.close();
    },
    async phone({ who, lines, de, en }) {
      setGoal(null);
      goalBox.hidden = true;
      await until(() => !busy);
      busy = true;
      play.ring();
      announceBanner(de, en, people[who].ink);
      await new Promise((resolve) => setTimeout(resolve, 1700));
      await converse(lines, { ...people[who], body: null });
      talk.close();
      busy = false;
    },
    async go({ place, de, en }) {
      const spot = placeAt(place);
      setGoal({ kind: 'go', ...spot }, de, en);
      await until(() => near(spot, 6));
    },
    async talk({ who, de, en, lines }, { last }) {
      const [id, place] = who.split('@');
      settle(id, place);
      if (last) gather(place ?? people[id].home, id);
      const { body } = people[id];
      await new Promise((done) => setGoal({ kind: 'talk', body, done }, de, en));
      busy = true;
      world.dismount();
      world.startTalk(body);
      await converse(lines, people[id]);
      talk.close();
      busy = false;
    },
    async duel({ who, de, en, lines }) {
      const [id, place] = who.split('@');
      settle(id, place, [0, 0]);
      gather(place, id);
      const { body } = people[id];
      await new Promise((done) => setGoal({ kind: 'talk', body, done }, de, en));
      busy = true;
      world.dismount();
      world.startTalk(body);
      let level = 40;
      const fill = h('span.meter-fill');
      const meter = h('div.meter', { role: 'meter', 'aria-label': 'Approval', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('span.meter-label', {}, 'Approval in the room'), h('span.meter-track', {}, fill));
      const show = () => {
        level = Math.max(8, Math.min(100, level));
        fill.style.width = `${level}%`;
        meter.setAttribute('aria-valuenow', level);
      };
      show();
      layer.append(meter);
      const crowd = Object.values(people).filter((person) => !['brandner', 'krause'].includes(person.id));
      await converse(lines, people[id], {
        onMiss: () => ((level -= 9), show()),
        onHit: () => {
          level += 14;
          show();
          for (const { body: fan } of crowd) fan.cheer = 1.6;
        },
      });
      meter.remove();
      talk.close();
      busy = false;
    },
    async poster({ count, de, en }) {
      if (printed() >= count) return;
      await new Promise((done) => {
        setGoal({ kind: 'poster', count, done }, de, en);
        aimAtPoster();
      });
    },
    async gates(step, context) {
      await rideStep('gates', step, context);
    },
    async chase(step, context) {
      await rideStep('chase', step, context);
    },
    async hunt(step, context) {
      await rideStep('hunt', step, context);
    },
  };
  async function rideStep(kind, { place, de, en, cards: ids, lines }, { title }) {
    const result = await playGame(kind, place, ids.map((id) => cards.get(id)), de, en, title);
    city.worked = true;
    announceBanner(`${result.right} / ${result.total}`, 'right at the first go', 2);
    pay(result.right * 2);
    if (!lines.length) return;
    await new Promise((resolve) => setTimeout(resolve, 1400));
    busy = true;
    world.dismount();
    const other = lines.find((line) => line.kind === 'say' && line.name !== 'Du');
    const person = other && byName.get(other.name);
    if (person?.body) {
      world.beside(person.body);
      world.startTalk(person.body);
    }
    await converse(lines, person);
    talk.close();
    if (person?.hidden) setTimeout(() => (person.body.gone = true), 4000);
    busy = false;
  }

  async function runStory() {
    while (city.mission < story.length) {
      const mission = story[city.mission];
      if (city.step === 0) {
        announceBanner(mission.title, `${mission.chapter.titleEn} · ${mission.titleEn}`, city.mission % INKS);
        if (city.mission) play.bell();
        await new Promise((resolve) => setTimeout(resolve, city.mission ? 2400 : 2800));
      }
      while (city.step < mission.steps.length) {
        const step = mission.steps[city.step];
        goalTitle.textContent = mission.title;
        for (const id of Object.keys(people)) if (!step.who?.startsWith(id)) settle(id);
        const last = city.mission === story.length - 1 && step.kind === 'talk' && city.step >= mission.steps.length - 2;
        await STEP[step.kind](step, { title: mission.title, last });
        setGoal(null);
        city.step += 1;
        save();
      }
      city.mission += 1;
      city.step = 0;
      save();
      if (city.mission < story.length) await new Promise((resolve) => setTimeout(resolve, 1800));
    }
    if (!city.finished) {
      city.finished = true;
      play.finale();
      announceBanner('Die Druckerei bleibt!', 'The story is done. The town still has blank columns.', 1);
      for (const person of Object.values(people)) person.body.cheer = 6;
      save();
      await new Promise((resolve) => setTimeout(resolve, 7000));
    }
    for (const id of Object.keys(people)) settle(id);
    if (printed() < total * 2) {
      await new Promise((done) => {
        setGoal({ kind: 'free', count: total * 2, done }, cast.free.de, cast.free.en);
        aimAtPoster();
      });
    }
    goalBox.hidden = true;
    announceBanner('Letternau leuchtet!', 'Every poster in town is printed.', 2);
  }

  /* ---------- Notebook ---------- */

  const credit = (href, name) => h('a', { href, target: '_blank', rel: 'noopener' }, name);
  const book = h('dialog.book', { 'aria-label': 'Notebook' });
  layer.append(book);
  book.addEventListener('close', () => (input.enabled = !talk.isOpen()));
  function openBook() {
    if (talk.isOpen() || !started) return;
    input.stop();
    input.enabled = false;
    const big = h('canvas.book-map', { width: 1080, height: 900, role: 'img', 'aria-label': 'Map of Letternau' });
    plan.drawLarge(big, player, goal);
    const seen = Object.values(city.seen);
    const toggle = (name, label) => {
      const button = h('button.switch', { type: 'button', role: 'switch', 'aria-checked': String(settings[name]) }, h('span', {}, label), h('span.switch-mark', { 'aria-hidden': 'true' }));
      button.addEventListener('click', () => {
        setSetting(name, !settings[name]);
        button.setAttribute('aria-checked', String(settings[name]));
      });
      return button;
    };
    const mission = story[city.mission];
    const fact = (label, value) => h('div', {}, h('dt', {}, label), h('dd', {}, String(value)));
    book.replaceChildren(
      h('header.book-head', {}, h('h2', {}, 'Notebook'), h('button.icon-button', { type: 'button', 'aria-label': 'Close', onclick: () => book.close() }, icon('close'))),
      big,
      mission ? h('p.book-mission', {}, h('b', { lang: code }, mission.title), ` ${mission.titleEn}, mission ${city.mission + 1} of ${story.length}`) : h('p.book-mission', {}, 'The story is done.'),
      h('dl.counts', {}, fact('Inks printed', `${printed()} of ${total * 2}`), fact('Expressions met', `${seen.length} of ${all.length}`), fact('Known', store.counts().known), fact('To repeat', store.pile().length)),
      h('div.switches', {}, toggle('sound', 'Sound'), toggle('voice', 'Spoken German'), toggle('english', 'Always show English')),
      h('div.book-links', {}, h('a.button.button-second', { href: '../' }, 'Open the cards'), h('a.button.button-second', { href: '../#/progress' }, 'Save your progress')),
      h('p.book-note', {}, 'On foot and on wheels: left thumb moves, right thumb looks around. On a keyboard: W A S D or arrows, E to act, F to get on or off, M for this page.'),
      h('p.book-note', {}, 'Made with ', credit('https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5', 'Generic passenger car pack'), ' by comrade1280 (', credit('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0'), ', changed), people from ', credit('https://github.com/microsoft/Microsoft-Rocketbox', 'Microsoft Rocketbox'), ', scans from ', credit('https://polyhaven.com', 'Poly Haven'), ' and ', credit('https://threejs.org', 'three.js'), '.'),
    );
    book.showModal();
  }

  input.onPress = (key, event) => {
    if (!started) return;
    if (book.open) return key === 'm' && book.close();
    if (talk.isOpen()) {
      if (event.target.closest?.('button')) return;
      if (key === 'enter' || key === ' ' || key === 'e') {
        event.preventDefault();
        talk.next();
      } else if (key === 'escape') talk.leave();
      else if (/^[1-9]$/.test(key)) talk.pickNumber(Number(key) - 1);
      return;
    }
    if (key === 'e') perform(action);
    if (key === 'f') perform(mounting);
    if (key === 'm') openBook();
  };

  /* ---------- Every frame ---------- */

  let path = null;
  let pathFrom = '';
  let sinceLabels = 0;
  let sinceWants = 0;
  let sinceSave = 0;
  world.onTick((dt) => {
    sinceLabels += dt;
    sinceWants += dt;
    sinceSave += dt;
    engineSound(player.vehicle?.kind, player.vehicle?.speed ?? 0);
    if (sinceSave > 10 && started) {
      sinceSave = 0;
      save();
    }
    // A few people in the street have something to say.
    if (sinceWants > 2) {
      sinceWants = 0;
      const close = world.walkers.filter((w) => near(w, 55) && !near(w, 9));
      if (started && world.walkers.filter((w) => w.wants && near(w, 60)).length < 3 && close.length) shuffle(close)[0].wants = true;
      for (const w of world.walkers) if (w.wants && !near(w, 75)) w.wants = false;
    }
    if (sinceLabels < 0.12) return;
    sinceLabels = 0;
    action = nearestAction();
    mounting = mountAction();
    for (const [button, what] of [[actionButton, action], [mountButton, mounting]]) {
      button.hidden = !what;
      if (what && button.textContent !== what.label) button.textContent = what.label;
    }
    if (goal?.body) Object.assign(goal, { x: goal.body.x, z: goal.body.z });
    if (goal?.x !== undefined && !world.guided) {
      const from = nearestTile(player.x, player.z);
      const key = `${from}|${Math.round(goal.x)}|${Math.round(goal.z)}`;
      if (!path || key !== pathFrom) {
        pathFrom = key;
        path = route(from, nearestTile(goal.x, goal.z));
      }
    } else path = null;
    const way = world.guided ?? path;
    world.showWay(way, goal);
    plan.drawSmall(mapCanvas, player, goal, way, world.walkers, world.yaw);
  });
  world.onBark = (body, kind) => {
    if (bubbles.childElementCount > 2) return;
    const el = h('p.bubble', {}, shuffle(cast.barks[kind])[0]);
    bubbles.append(el);
    const place = world.onTick(() => {
      const at = world.toScreen(body.x, 2.15, body.z);
      el.hidden = !at;
      if (at) el.style.translate = `${at[0]}px ${at[1]}px`;
    });
    setTimeout(() => (place(), el.remove()), 1900);
  };

  /* ---------- Begin ---------- */

  index.groups.forEach(({ title }, i) => {
    // A new player sees the town as it used to be. It fades when they step off the train.
    const stageNow = city.chapterStarted ? (city.posters[i + 1] ?? 0) : 2;
    world.town.posters.draw(i + 1, title, stageNow);
    if (stageNow) world.town.paint(i + 1, stageNow, false);
  });
  plan.redraw();
  showMoney();
  goalBox.hidden = true;
  hud.classList.add('waiting');

  let started = false;
  const soundNote = h('button.switch', { type: 'button', role: 'switch', 'aria-checked': String(settings.sound) }, h('span', {}, 'Sound'), h('span.switch-mark', { 'aria-hidden': 'true' }));
  soundNote.addEventListener('click', () => {
    setSetting('sound', !settings.sound);
    setSetting('voice', settings.sound);
    soundNote.setAttribute('aria-checked', String(settings.sound));
  });
  const begin = () => {
    wakeSound();
    cover.remove();
    started = true;
    if (!city.chapterStarted) {
      index.groups.forEach(({ title }, i) => {
        world.town.posters.draw(i + 1, title, 0);
        world.town.paint(i + 1, 0, !reduced);
      });
    }
    city.chapterStarted = true;
    hud.classList.remove('waiting');
    world.begin();
    runStory().catch((error) => {
      console.error(error);
      save();
      message('Something went wrong', 'Your progress is saved.', h('a.button', { href: './' }, 'Start again'));
    });
  };
  const mission = story[city.mission];
  const cover = h(
    'main.cover.over',
    { 'data-ink': 0 },
    h('h1.cover-title', { lang: code }, 'Letternau'),
    h('p.cover-text', {}, city.chapterStarted ? (mission ? ['Next: ', h('b', { lang: code }, mission.title)] : 'The story is done. The town is still yours.') : 'A town that has lost its words. Find them again.'),
    h('div.cover-actions', {}, h('button.button', { type: 'button', onclick: begin }, city.chapterStarted ? 'Continue' : 'Get off the train'), h('a.button.button-second', { href: '../' }, 'Back to the cards')),
    soundNote,
  );
  layer.append(cover);
  addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => document.hidden && started && save());
  // For the automatic tests.
  window.letternau = { world, city, get way() { return world.guided ?? path; }, get goal() { return goal; }, get busy() { return busy; }, get action() { return action; }, talk, spots, isHouse, isOpen, tile, tileAt, T, inksOf };
}

load().then(start, (error) => {
  console.error(error);
  message('Letternau could not load', 'Check your connection and try again.', h('button.button', { type: 'button', onclick: () => location.reload() }, 'Try again'), h('a.button.button-second', { href: '../' }, 'Back to the cards'));
});

if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('../../sw.js').catch(() => {});
  // Everything the game has loaded by now, kept for playing offline.
  navigator.serviceWorker.ready.then(({ active }) =>
    setTimeout(() => active.postMessage([...new Set(['./', ...performance.getEntriesByType('resource').map(({ name }) => name)].map((path) => new URL(path, location.href).href.split('#')[0]))].filter((url) => url.startsWith(location.origin))), 6000),
  );
}
