import { h, icon } from './dom.js';
import { canSpeak, speak, stopSpeaking } from './speech.js';
import { openStore } from './store.js';
import { headword, longestWord, sentence, spokenHeadword, spokenSentence } from './text.js';

const INKS = 6;
const GROUP_SIZE = 10;
const app = document.getElementById('app');
const { code, speech } = app.dataset;
const slug = location.pathname.split('/').filter((part) => part && !part.endsWith('.html')).at(-1);
const store = openStore(slug);

// Screen readers hear each new expression and its meaning without the focus leaving the button.
const announcer = h('div.sr-only', { 'aria-live': 'polite' });
document.body.append(announcer);
const announce = (text, lang) => announcer.replaceChildren(h('p', { lang }, text));

let index; // groups.json
let session = null; // the run of cards on screen, or null on the group list
const groupCache = new Map();

const inkOf = (group) => (group - 1) % INKS;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

async function getJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

function loadGroup(number) {
  if (!groupCache.has(number)) {
    const loading = getJson(`groups/${index.groups[number - 1].file}`).then((group) =>
      group.expressions.map((entry, i) => ({ ...entry, id: `${number}.${i + 1}`, group: number })),
    );
    loading.catch(() => groupCache.delete(number));
    groupCache.set(number, loading);
  }
  return groupCache.get(number);
}

/* ---------- Shell ---------- */

const themeColors = [...document.querySelectorAll('meta[name="theme-color"]')];
const defaultColors = themeColors.map((meta) => meta.content);

function show(view, { ink = null, title }) {
  if (ink === null) delete document.body.dataset.ink;
  else document.body.dataset.ink = ink;
  const ground = getComputedStyle(document.body).backgroundColor;
  themeColors.forEach((meta, i) => (meta.content = ink === null ? defaultColors[i] : ground));
  document.title = title;
  app.replaceChildren(view);
}

function showMessage(text, retry) {
  session = null;
  show(
    h('main.message', {}, h('p', { role: 'alert' }, text), h('button.button', { type: 'button', onclick: retry }, 'Try again')),
    { title: `${index?.name ?? 'Language'} expressions` },
  );
}

/* ---------- Group list ---------- */

function groupRow(group, number) {
  const at = store.at(number);
  const done = store.isDone(number) && !at;
  const status = done ? 'finished' : at ? `${at} of ${GROUP_SIZE}` : '';
  const face = (name, hidden) =>
    h(
      `span.${name}`,
      { 'aria-hidden': hidden },
      h('span.row-number', {}, String(number)),
      h('span.row-text', {}, h('span.row-title', { lang: code }, group.title), h('span.row-sub', {}, group.titleEn)),
      h('span.row-status', {}, done ? icon('check') : status),
      done && h('span.sr-only', {}, status),
    );
  // The same row is printed twice, plain and inked. Progress moves the edge between them.
  return h(
    'li',
    {},
    h(
      'a.row',
      { href: `#/${number}`, 'data-ink': inkOf(number), '--done': done ? '100%' : `${(at / GROUP_SIZE) * 100}%` },
      face('row-face'),
      face('row-face.row-inked', 'true'),
    ),
  );
}

function resumeTarget() {
  const total = index.groups.length;
  const last = store.last();
  if (last && last <= total && (store.at(last) || !store.isDone(last))) return last;
  for (let step = 0; step < total; step++) {
    const number = (((last ?? 0) + step) % total) + 1;
    if (!store.isDone(number)) return number;
  }
  return null;
}

function showHome() {
  session = null;
  stopSpeaking();
  const target = resumeTarget();
  const pile = store.pile();
  const at = target && store.at(target);

  const levels = [];
  index.groups.forEach((group, i) => {
    if (levels.at(-1)?.level !== group.level) levels.push({ level: group.level, rows: [] });
    levels.at(-1).rows.push(groupRow(group, i + 1));
  });

  show(
    h(
      'main.home',
      {},
      h(
        'header.home-head',
        {},
        h('a.quiet', { href: '../' }, icon('back'), 'Languages'),
        h('h1.home-title', { lang: code }, index.native),
      ),
      h(
        'section.resume',
        { 'data-ink': target ? inkOf(target) : 0, 'aria-label': 'Continue learning' },
        target
          ? [
              h('h2.resume-title', { lang: code }, index.groups[target - 1].title),
              h(
                'p',
                {},
                at
                  ? `${index.groups[target - 1].titleEn}. ${GROUP_SIZE - at} to go.`
                  : `${index.groups[target - 1].titleEn}. Group ${target}, ${GROUP_SIZE} expressions.`,
              ),
              h('a.button', { href: `#/${target}` }, at ? 'Continue' : `Start group ${target}`),
            ]
          : [
              h('h2.resume-title', {}, 'All groups finished'),
              h('p', {}, 'Open any group below to go through it again.'),
            ],
        pile.length > 0 && h('a.button.button-second', { href: '#/repeat' }, icon('repeat'), `Repeat ${plural(pile.length, 'expression')}`),
      ),
      levels.map(({ level, rows }) =>
        h('section.level', {}, h('h2.level-title', {}, `Level ${level.replace('–', ' to ')}`), h('ol.rows', {}, rows)),
      ),
      h('p.colophon', {}, 'Written by Claude, so a mistake is possible. Progress stays on this device.'),
    ),
    { title: `${index.name} expressions` },
  );
}

/* ---------- Cards ---------- */

async function startGroup(number) {
  const cards = await loadGroup(number);
  store.open(number);
  const at = store.at(number);
  return { kind: 'group', number, cards, at, reached: at, title: index.groups[number - 1].title };
}

async function startRepeat() {
  const ids = store.pile();
  const numbers = [...new Set(ids.map((id) => Number(id.split('.')[0])))].filter((n) => n <= index.groups.length);
  const cards = (await Promise.all(numbers.map(loadGroup))).flat();
  const byId = new Map(cards.map((card) => [card.id, card]));
  return { kind: 'repeat', cards: ids.map((id) => byId.get(id)).filter(Boolean), at: 0, reached: 0, title: 'Repeat' };
}

const soundButton = (label, text) =>
  canSpeak(speech) &&
  h('button.icon-button', { type: 'button', 'aria-label': label, onclick: () => speak(text, speech) }, icon('sound'));

function cardHeader() {
  const { cards, at, kind, title } = session;
  const previous = h(
    'button.icon-button',
    { type: 'button', 'aria-label': 'Previous expression', disabled: at === 0, onclick: goBack },
    icon('back'),
  );
  return h(
    'header.card-head',
    {},
    h(
      'a.quiet.card-group',
      { href: '#/' },
      icon('groups'),
      h('span.sr-only', {}, 'All groups. Now in:'),
      h('span', { lang: kind === 'group' ? code : undefined }, title),
    ),
    h('div.card-count', {}, previous, h('span', {}, `${at + 1} / ${cards.length}`)),
    kind === 'group' &&
      h(
        'div.steps',
        { 'aria-hidden': 'true' },
        cards.map((card, i) =>
          h('span.step', {
            'data-state': i === at ? 'now' : i < session.reached ? 'past' : 'ahead',
            'data-repeat': i < session.reached && store.inPile(card.id),
          }),
        ),
      ),
  );
}

const example = ({ de, en }) =>
  h(
    'li.example',
    {},
    h('div', {}, h('p.example-de', { lang: code }, sentence(de)), h('p.example-en', {}, en)),
    soundButton('Listen to this example', spokenSentence(de)),
  );

function showCard({ revealed = session.at < session.reached, entering = false } = {}) {
  const card = session.cards[session.at];
  session.revealed = revealed;
  stopSpeaking();

  const expression = h(
    'h1.expression',
    { lang: code, '--longest': longestWord(card.de), 'data-size': card.de.length > 32 ? 's' : card.de.length > 18 ? 'm' : 'l' },
    headword(card.de),
  );
  const answer = h(
    'section.answer',
    { 'aria-label': 'Meaning', inert: !revealed },
    h(
      'div.answer-body',
      {},
      h('p.meaning', {}, card.en),
      card.forms && h('p.forms', { lang: code }, card.forms),
      h('ul.examples', {}, card.examples.map(example)),
      card.note && h('p.note', {}, card.note),
    ),
  );
  const primary = h('button.button.primary', { type: 'button', onclick: goOn }, revealed ? nextLabel() : 'Show meaning');
  const repeat = h('button.button.button-second.repeat', { type: 'button', onclick: toggleRepeat }, icon('repeat'), 'Repeat');

  const hadFocus = app.contains(document.activeElement) && document.activeElement !== document.body;
  show(
    h(
      'main.card',
      { 'data-revealed': String(revealed), 'data-entering': entering },
      cardHeader(),
      h(
        'div.stage',
        { onclick: (event) => !session.revealed && !event.target.closest('button') && reveal() },
        h('div.stage-inner', {}, expression, soundButton('Listen to the expression', spokenHeadword(card.de))),
      ),
      h('div.answer-frame', {}, answer),
      h('div.actions', {}, repeat, primary),
    ),
    { ink: inkOf(card.group), title: `${spokenHeadword(card.de)} · ${index.name}` },
  );
  scrollTo(0, 0);
  updateRepeat();
  announce(spokenHeadword(card.de), code);
  if (hadFocus) primary.focus({ preventScroll: true });
}

const nextLabel = () => (session.at === session.cards.length - 1 ? 'Finish' : 'Next');

function updateRepeat() {
  const button = app.querySelector('.repeat');
  const answered = session.at < session.reached;
  button.hidden = !session.revealed;
  // On a card already answered in this run the button is a switch; before that it answers and moves on.
  if (answered) button.setAttribute('aria-pressed', store.inPile(session.cards[session.at].id));
  else button.removeAttribute('aria-pressed');
}

function reveal() {
  session.revealed = true;
  session.revealedAt = performance.now();
  app.querySelector('.card').dataset.revealed = 'true';
  app.querySelector('.answer').inert = false;
  app.querySelector('.primary').textContent = nextLabel();
  announce(session.cards[session.at].en);
  updateRepeat();
}

function moveOn() {
  session.at += 1;
  session.reached = Math.max(session.reached, session.at);
  if (session.kind === 'group') store.advance(session.number, session.reached, session.cards.length);
  if (session.at === session.cards.length) showSummary();
  else showCard({ entering: true });
}

// The one action under the thumb: reveal, then next.
function goOn() {
  if (!session.revealed) return reveal();
  // A double tap on "Show meaning" must not skip the answer.
  if (performance.now() - (session.revealedAt ?? 0) < 350) return;
  if (session.at >= session.reached) store.mark(session.cards[session.at].id, false);
  moveOn();
}

function toggleRepeat() {
  const { id } = session.cards[session.at];
  if (session.at < session.reached) {
    store.mark(id, !store.inPile(id));
    app.querySelector('.card-head').replaceWith(cardHeader());
    updateRepeat();
  } else {
    store.mark(id, true);
    moveOn();
  }
}

function goBack() {
  if (session.at === 0) return;
  session.at -= 1;
  showCard();
}

/* ---------- End of a run ---------- */

function showSummary() {
  const { cards, kind, number } = session;
  const marked = cards.filter((card) => store.inPile(card.id));
  const next = kind === 'group' && number < index.groups.length ? number + 1 : null;
  const pile = store.pile().length;
  const ink = kind === 'group' ? inkOf(number) : inkOf(cards.at(-1).group);
  session.finished = true;
  stopSpeaking();

  const links = [];
  if (kind === 'group') {
    if (marked.length) links.push(['#/repeat', `Repeat ${pile}`]);
    if (next) links.push([`#/${next}`, `Start group ${next}`]);
    if (!next) links.push(['#/', 'All groups']);
  } else {
    if (pile) links.push(['#/repeat', `Repeat ${pile}`]);
    links.push(['#/', 'All groups']);
  }

  const heading = h(
    'h1.summary-title',
    { tabindex: '-1' },
    kind === 'group' ? `Group ${number} finished` : pile ? `${plural(pile, 'expression')} left to repeat` : 'Nothing left to repeat',
  );
  show(
    h(
      'main.summary',
      {},
      h('header.card-head', {}, h('a.quiet', { href: '#/' }, icon('groups'), 'Groups')),
      heading,
      h(
        'ul.summary-list',
        {},
        cards.map((card) =>
          h(
            'li',
            {},
            h('div', {}, h('p.summary-de', { lang: code }, headword(card.de)), h('p.summary-en', {}, card.en)),
            store.inPile(card.id) && h('span.summary-mark', {}, icon('repeat'), h('span.sr-only', {}, 'marked to repeat')),
          ),
        ),
      ),
      h(
        'div.actions',
        {},
        links.reverse().map(([href, label], i) =>
          h(i === links.length - 1 ? 'a.button.primary' : 'a.button.button-second', { href, onclick: () => rerun(href) }, label),
        ),
      ),
    ),
    { ink, title: `${heading.textContent} · ${index.name}` },
  );
  scrollTo(0, 0);
  heading.focus({ preventScroll: true });
}

// Following a link to the address already open fires no hashchange, so start the run by hand.
const rerun = (href) => location.hash === href && route();

/* ---------- Navigation ---------- */

let routing = 0;

async function route() {
  const ticket = ++routing;
  const target = location.hash.replace(/^#\/?/, '');
  try {
    index ??= await getJson('groups.json');
    if (ticket !== routing) return;
    const number = Number(target);
    let next = null;
    if (target === 'repeat' && store.pile().length) next = await startRepeat();
    else if (Number.isInteger(number) && number >= 1 && number <= index.groups.length) next = await startGroup(number);
    if (ticket !== routing) return;
    if (!next?.cards.length) {
      if (target) history.replaceState(null, '', '#/');
      showHome();
      scrollTo(0, 0);
      return;
    }
    session = next;
    showCard();
    if (session.kind === 'group' && session.number < index.groups.length) loadGroup(session.number + 1).catch(() => {});
  } catch (error) {
    if (ticket !== routing) return;
    console.error(error);
    showMessage('The expressions could not be loaded. Check your connection.', route);
  }
}

const onCard = () => session && !session.finished;

addEventListener('hashchange', route);

addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === 'Escape' && session) return void (location.hash = '#/');
  if (!onCard()) return;
  const onControl = event.target.closest?.('a, button');
  const actions = {
    ArrowRight: goOn,
    ArrowLeft: goBack,
    r: () => session.revealed && toggleRepeat(),
    l: () => app.querySelector('.stage .icon-button')?.click(),
    ...(!onControl && { ' ': goOn, Enter: goOn }),
  };
  const action = actions[event.key];
  if (!action || event.repeat) return;
  event.preventDefault();
  action();
});

// Swipe left to go on, right to go back. The screen edges belong to the browser's own gestures.
let touch = null;
app.addEventListener('touchstart', (event) => {
  const { clientX: x, clientY: y } = event.touches[0];
  touch = event.touches.length === 1 && x > 24 && x < innerWidth - 24 ? { x, y } : null;
}, { passive: true });
app.addEventListener('touchend', (event) => {
  if (!touch || !onCard()) return;
  const dx = event.changedTouches[0].clientX - touch.x;
  const dy = event.changedTouches[0].clientY - touch.y;
  touch = null;
  if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy) || getSelection()?.toString()) return;
  if (dx < 0) goOn();
  else goBack();
}, { passive: true });

await route();

if ('serviceWorker' in navigator && index) {
  navigator.serviceWorker.register('../sw.js').catch(() => {});
  // Fetch every group once the worker is in charge, so the whole set works offline.
  navigator.serviceWorker.ready.then(({ active }) =>
    active.postMessage(['./', 'groups.json', ...index.groups.map(({ file }) => `groups/${file}`)].map((path) => new URL(path, location.href.split('#')[0]).href)),
  );
}
