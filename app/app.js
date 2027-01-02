import { h, icon } from './dom.js';
import { canSpeak, speak, stopSpeaking } from './speech.js';
import { cityKey, cleanCity, fromText, mergeCity, toText } from './progress.mjs';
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
const idsOf = (group) => Array.from({ length: GROUP_SIZE }, (_, i) => `${group}.${i + 1}`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

async function getJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

function loadGroup(number) {
  if (!groupCache.has(number)) {
    const loading = getJson(`groups/${index.groups[number - 1].file}`).then((group) =>
      group.expressions.map((entry, i) => ({ ...entry, id: `${number}.${i + 1}`, group: number, place: i + 1 })),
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
  const missing = idsOf(number).filter(store.isToRepeat).length;
  const status = at ? `${at} of ${GROUP_SIZE}` : missing ? `${missing} to repeat` : done ? 'finished' : '';
  const checked = done && !missing;
  const face = (name, hidden) =>
    h(
      `span.${name}`,
      { 'aria-hidden': hidden },
      h('span.row-number', {}, String(number)),
      h('span.row-text', {}, h('span.row-title', { lang: code }, group.title), h('span.row-sub', {}, group.titleEn)),
      h('span.row-status', {}, checked ? icon('check') : status),
      checked && h('span.sr-only', {}, status),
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
  const toGo = target && idsOf(target).slice(at).filter((id) => !store.isKnown(id)).length;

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
        h('nav.home-nav', {}, h('a.quiet', { href: '../' }, icon('back'), 'Languages'), h('a.quiet', { href: '#/progress' }, 'Your progress')),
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
                  ? `${index.groups[target - 1].titleEn}. ${toGo} to go.`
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
      index.town &&
        h(
          'a.town-link',
          { href: 'town/', 'data-ink': 3 },
          h('img', { src: 'town/cover.webp', alt: '', width: 1000, height: 443 }),
          h('span.town-name', { lang: code }, index.town),
          h('span.town-text', {}, 'Play: a town to walk, ride and talk your way through, with the same expressions.'),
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

// Known cards are left out. The ones already passed in this run stay, so going back works.
async function startGroup(number) {
  const all = await loadGroup(number);
  store.open(number);
  const passed = all.slice(0, store.at(number));
  const cards = [...passed, ...all.slice(passed.length).filter((card) => !store.isKnown(card.id))];
  return { kind: 'group', number, all, cards, at: passed.length, reached: passed.length, title: index.groups[number - 1].title };
}

async function loadCards(ids) {
  const numbers = [...new Set(ids.map((id) => Number(id.split('.')[0])))].filter((n) => n <= index.groups.length);
  const cards = (await Promise.all(numbers.map(loadGroup))).flat();
  const byId = new Map(cards.map((card) => [card.id, card]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

async function startRepeat() {
  const cards = await loadCards(store.pile());
  return { kind: 'repeat', all: cards, cards, at: 0, reached: 0, title: 'Repeat' };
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
            'data-repeat': i < session.reached && store.markOf(card.id) === 'unknown',
          }),
        ),
      ),
  );
}

// The star is a switch wherever it appears.
function starButton(id) {
  const button = h('button.icon-button.star', { type: 'button', 'aria-label': 'Important', 'aria-pressed': String(store.isImportant(id)) }, icon('star'));
  button.addEventListener('click', () => {
    store.star(id, !store.isImportant(id));
    button.setAttribute('aria-pressed', String(store.isImportant(id)));
  });
  return button;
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
  const mark = store.markOf(card.id);
  const answerButton = (selector, value, label) =>
    h(selector, { type: 'button', 'aria-pressed': mark && String(mark === value), onclick: () => answerWith(value) }, label);
  const actions = h(
    'div.actions',
    {},
    h('button.button.show', { type: 'button', onclick: reveal }, 'Show meaning'),
    answerButton('button.button.button-second.answer-button', 'unknown', 'Don’t know'),
    answerButton('button.button.answer-button', 'known', 'I know it'),
  );

  const hadFocus = app.contains(document.activeElement) && document.activeElement !== document.body;
  show(
    h(
      'main.card',
      { 'data-revealed': String(revealed), 'data-entering': entering },
      cardHeader(),
      h(
        'div.stage',
        { onclick: (event) => !session.revealed && !event.target.closest('button') && reveal() },
        h(
          'div.stage-inner',
          {},
          expression,
          h('div.stage-tools', {}, soundButton('Listen to the expression', spokenHeadword(card.de)), starButton(card.id)),
        ),
      ),
      h('div.answer-frame', {}, answer),
      actions,
    ),
    { ink: inkOf(card.group), title: `${spokenHeadword(card.de)} · ${index.name}` },
  );
  scrollTo(0, 0);
  updateActions();
  announce(spokenHeadword(card.de), code);
  if (hadFocus) focusAction();
}

function updateActions() {
  app.querySelector('.show').hidden = session.revealed;
  for (const button of app.querySelectorAll('.answer-button')) button.hidden = !session.revealed;
}

const focusAction = () => app.querySelector('.actions button:not([hidden])').focus({ preventScroll: true });

function reveal() {
  const hadFocus = document.activeElement?.matches('.show');
  session.revealed = true;
  session.revealedAt = performance.now();
  app.querySelector('.card').dataset.revealed = 'true';
  app.querySelector('.answer').inert = false;
  updateActions();
  if (hadFocus) focusAction();
  announce(session.cards[session.at].en);
}

// A double tap on "Show meaning" must not answer the card.
const tooSoon = () => performance.now() - (session.revealedAt ?? -1000) < 350;

function moveOn() {
  session.at += 1;
  session.reached = Math.max(session.reached, session.at);
  const finished = session.reached === session.cards.length;
  if (session.kind === 'group') {
    store.advance(session.number, finished ? GROUP_SIZE : session.cards[session.reached].place - 1, GROUP_SIZE);
  }
  if (session.at === session.cards.length) showSummary();
  else showCard({ entering: true });
}

function answerWith(mark) {
  if (!session.revealed || tooSoon()) return;
  store.mark(session.cards[session.at].id, mark);
  moveOn();
}

// Swiping or pressing the arrow goes on without marking anything.
function goOn() {
  if (!session.revealed) reveal();
  else if (!tooSoon()) moveOn();
}

function goBack() {
  if (session.at === 0) return;
  session.at -= 1;
  showCard();
}

/* ---------- End of a run ---------- */

function summaryRow(card) {
  const known = store.isKnown(card.id);
  const toggle = h(
    'button.icon-button.know',
    { type: 'button', 'aria-label': 'I know it', 'aria-pressed': String(known) },
    icon('check'),
  );
  toggle.addEventListener('click', () => {
    store.mark(card.id, store.isKnown(card.id) ? 'unknown' : 'known');
    toggle.setAttribute('aria-pressed', String(store.isKnown(card.id)));
    updateSummary();
  });
  const star = starButton(card.id);
  star.addEventListener('click', updateSummary);
  return h(
    'li',
    { role: 'group', 'aria-label': spokenHeadword(card.de) },
    h('div', {}, h('p.summary-de', { lang: code }, headword(card.de)), h('p.summary-en', {}, card.en)),
    h('div.summary-tools', {}, star, toggle),
  );
}

function summaryLinks() {
  const { kind, number } = session;
  const pile = store.pile().length;
  const links = [];
  if (pile) links.push(['#/repeat', `Repeat ${pile}`]);
  if (kind === 'group' && number < index.groups.length) links.push([`#/${number + 1}`, `Start group ${number + 1}`]);
  else links.push(['#/', 'All groups']);
  // The more useful action goes to the right, where "Show meaning" was.
  return links
    .map(([href, label], i) => h(i ? 'a.button.button-second' : 'a.button.primary', { href, onclick: () => rerun(href) }, label))
    .reverse();
}

function updateSummary() {
  const known = session.all.filter((card) => store.isKnown(card.id)).length;
  const missing = session.all.filter((card) => store.isToRepeat(card.id)).length;
  app.querySelector('.summary-count').textContent = `${known} of ${session.all.length} known, ${missing} to repeat.`;
  app.querySelector('.actions').replaceChildren(...summaryLinks());
}

function showSummary() {
  const { all, cards, kind, number } = session;
  session.finished = true;
  stopSpeaking();
  const heading = h(
    'h1.summary-title',
    { tabindex: '-1' },
    kind === 'repeat' ? 'Repeated' : cards.length ? `Group ${number} finished` : `You know all of group ${number}`,
  );
  show(
    h(
      'main.summary',
      {},
      h('header.card-head', {}, h('a.quiet', { href: '#/' }, icon('groups'), 'Groups')),
      heading,
      h('p.summary-count', { role: 'status' }),
      h('ul.summary-list', {}, all.map(summaryRow)),
      h('div.actions', {}),
    ),
    { ink: kind === 'group' ? inkOf(number) : inkOf(all.at(-1).group), title: `${heading.textContent} · ${index.name}` },
  );
  updateSummary();
  scrollTo(0, 0);
  heading.focus({ preventScroll: true });
}

// Following a link to the address already open fires no hashchange, so start the run by hand.
const rerun = (href) => location.hash === href && route();

/* ---------- Progress ---------- */

// What the game has saved, if it was ever played.
function readTown() {
  try {
    const saved = JSON.parse(localStorage.getItem(cityKey(slug)));
    return saved && cleanCity(saved);
  } catch {
    return null;
  }
}

// Loads what the page needs and returns the function that draws it.
async function prepareProgress() {
  // Prepared up front: phones only allow copying straight from the tap.
  const { cards } = store.progress();
  const byId = new Map((await loadCards(Object.keys(cards))).map((card) => [card.id, card.de]));
  const text = () => toText(slug, store.progress(), (id) => byId.get(id), readTown());
  const counts = store.counts();

  const copyStatus = h('p.status', { role: 'status' });
  const copyField = h('textarea', { readonly: true, rows: 6, hidden: true, 'aria-label': 'Your progress as text' });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text());
      copyStatus.textContent = 'Copied. Now paste it to Claude.';
    } catch {
      copyField.hidden = false;
      copyField.value = text();
      copyField.select();
      copyStatus.textContent = 'Copying was blocked. Copy the text below by hand.';
    }
  };
  const saveFile = () => {
    const url = URL.createObjectURL(new Blob([text()], { type: 'application/json' }));
    h('a', { href: url, download: `${slug}-progress.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const loadStatus = h('p.status', { role: 'status' });
  const field = h('textarea', { id: 'load-text', rows: 4, spellcheck: 'false', autocomplete: 'off' });
  const load = (source) => {
    try {
      const { language, progress, city } = fromText(source);
      if (language !== slug) throw new Error(`This is progress for ${language}, not for ${slug}.`);
      store.take(progress);
      if (city) localStorage.setItem(cityKey(slug), JSON.stringify(mergeCity(readTown() ?? cleanCity(null), city)));
      prepareProgress().then((draw) => {
        draw();
        app.querySelector('.load .status').textContent = 'Loaded.';
      });
    } catch (error) {
      loadStatus.textContent = error.message;
    }
  };
  const file = h('input', { type: 'file', accept: '.json,.txt,application/json,text/plain', id: 'load-file' });
  file.addEventListener('change', async () => file.files[0] && load(await file.files[0].text()));

  const row = (label, value) => h('div', {}, h('dt', {}, label), h('dd', {}, String(value)));
  return () => {
    session = null;
    stopSpeaking();
    show(
      h(
        'main.home.progress',
        {},
        h('nav.home-nav', {}, h('a.quiet', { href: '#/' }, icon('back'), 'Groups')),
        h('h1.home-title', {}, 'Your progress'),
        h('dl.counts', {}, row('I know it', counts.known), row('Don’t know', counts.unknown), row('Important', counts.important)),
        h(
          'section',
          {},
          h('h2.level-title', {}, 'Give it to Claude'),
          h('p', {}, 'Run /add-expressions in Claude and paste this after it. The next groups leave out what you know and bring back what you don’t.'),
          h('div.button-row', {}, h('button.button', { type: 'button', onclick: copy }, 'Copy progress'), h('button.button.button-second', { type: 'button', onclick: saveFile }, 'Save as file')),
          copyStatus,
          copyField,
        ),
        h(
          'section.load',
          {},
          h('h2.level-title', {}, 'Load progress'),
          h('p', {}, 'From another device or a saved copy. It is added to what is here, and the newer mark wins.'),
          h('label', { for: 'load-text' }, 'Paste a copy'),
          field,
          h('div.button-row', {}, h('button.button.button-second', { type: 'button', onclick: () => load(field.value) }, 'Load pasted copy')),
          h('label', { for: 'load-file' }, 'Or choose a file'),
          file,
          loadStatus,
        ),
        h('p.colophon', {}, 'Your progress is stored in this browser only. On an iPhone, Safari can delete it after a week without a visit. The home screen app is safer, but it can start empty, so load a copy there once. Saving a copy now and then is the surest way.'),
      ),
      { title: `Your progress · ${index.name}` },
    );
  };
}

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
    if (target === 'progress') {
      const draw = await prepareProgress();
      if (ticket !== routing) return;
      draw();
      return scrollTo(0, 0);
    }
    if (target === 'repeat' && store.pile().length) next = await startRepeat();
    else if (Number.isInteger(number) && number >= 1 && number <= index.groups.length) next = await startGroup(number);
    if (ticket !== routing) return;
    if (!next?.all.length) {
      if (target) history.replaceState(null, '', '#/');
      showHome();
      scrollTo(0, 0);
      return;
    }
    session = next;
    if (next.cards.length) showCard();
    else showSummary();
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
    d: () => answerWith('unknown'),
    k: () => answerWith('known'),
    s: () => app.querySelector('.star').click(),
    l: () => app.querySelector('.stage .icon-button:not(.star)')?.click(),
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
