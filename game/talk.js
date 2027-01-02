// Everything that is said or asked appears on one sheet at the bottom of the screen.
// Each call returns a promise. It resolves with null when the player walks away.
import { h, icon } from '../app/dom.js';
import { canSpeak, speak, stopSpeaking } from '../app/speech.js';
import { headword, sentence } from '../app/text.js';
import { gapsOf, plain } from './lessons.mjs';
import { play } from './sound.js';

export function createTalk(layer, { code, locale, cardOf, store, settings, onAnswer, onOpen, onClose, onLayout, onSpeaker }) {
  let sheet = null;
  let leave = null;
  let shownAt = 0;

  // A tap meant for the last sheet must not answer the next one.
  const early = () => performance.now() - shownAt < 280;
  const say = (text, pitch) => settings.voice && canSpeak(locale) && speak(plain(text), locale, { pitch });

  function open({ name = '', role = '', ink = 0, canLeave = false }, ...body) {
    const first = !sheet;
    const next = h(
      'section.sheet',
      { 'data-ink': ink, role: 'dialog', 'aria-label': name || 'Conversation', tabindex: '-1' },
      h(
        'header.sheet-head',
        {},
        h('p.sheet-name', { lang: code }, name, role && h('span', {}, role)),
        canLeave && h('button.icon-button', { type: 'button', 'aria-label': 'Leave', onclick: () => leave?.() }, icon('close')),
      ),
      ...body,
    );
    if (sheet) sheet.replaceWith(next);
    else layer.append(next);
    sheet = next;
    sheet.classList.toggle('arriving', first);
    shownAt = performance.now();
    if (first) onOpen?.();
    onLayout?.(sheet);
    sheet.focus({ preventScroll: true });
    return sheet;
  }
  function close() {
    if (!sheet) return;
    sheet.remove();
    sheet = null;
    leave = null;
    stopSpeaking();
    onClose?.();
  }
  // Runs a sheet until "done" is called or the player leaves.
  const ask = (setup) =>
    new Promise((resolve) => {
      leave = () => resolve(null);
      setup(resolve);
    });

  const soundButton = (text, pitch) =>
    canSpeak(locale) && h('button.icon-button', { type: 'button', 'aria-label': 'Listen', onclick: () => speak(plain(text), locale, { pitch }) }, icon('sound'));

  // A German line with its translation one tap away.
  function line({ de, en }, pitch) {
    const english = h('p.line-en', { hidden: !settings.english }, en);
    const button = h('button.line-translate', { type: 'button', hidden: settings.english }, 'Translate');
    button.addEventListener('click', () => {
      english.hidden = false;
      button.hidden = true;
    });
    return h('div.line', {}, h('p.line-de', { lang: code }, sentence(de)), soundButton(de, pitch), english, button);
  }

  const advance = (label, act) => h('button.button.sheet-next', { type: 'button', onclick: () => !early() && act() }, label);

  // What the answer was about, so every success ends with the expression itself.
  function learned(id) {
    const card = cardOf(id);
    const star = h('button.icon-button.star', { type: 'button', 'aria-label': 'Important', 'aria-pressed': String(store.isImportant(id)) }, icon('star'));
    star.addEventListener('click', () => {
      store.star(id, !store.isImportant(id));
      star.setAttribute('aria-pressed', String(store.isImportant(id)));
    });
    return h(
      'div.learned',
      {},
      h('div', {}, h('p.learned-de', { lang: code }, headword(card.de)), h('p', {}, card.en), card.note && h('p.learned-note', {}, card.note)),
      star,
    );
  }

  /* ---------- Saying ---------- */

  const speakLine = (person, text, label = 'Continue') =>
    ask((done) => {
      onSpeaker?.(person);
      open({ ...person }, line(text, person.pitch), advance(label, () => done(true)));
      say(text.de, person.pitch);
    });

  const offer = (person, text, options) =>
    ask((done) => {
      onSpeaker?.(person);
      open(
        { ...person, canLeave: true },
        line(text, person.pitch),
        h('div.options', {}, options.map(([label, value]) => h('button.option', { type: 'button', onclick: () => !early() && done(value) }, label))),
      );
      say(text.de, person.pitch);
    });

  /* ---------- Choosing what to say ---------- */

  const choose = (person, before, task, order, extra) =>
    ask((done) => {
      const gone = new Set();
      let misses = 0;
      const draw = (reply) => {
        const buttons = order.map((option) =>
          h(
            'button.option',
            { type: 'button', lang: code, disabled: gone.has(option), 'data-state': gone.has(option) ? 'wrong' : undefined, onclick: () => !early() && pick(option) },
            plain(option.de),
          ),
        );
        open({ ...person, canLeave: extra?.canLeave }, (reply ?? before) && line(reply ?? before, person.pitch), h('p.hint', {}, reply ? `That did not land. ${task.hint}` : task.hint), h('div.options', {}, buttons));
      };
      const pick = (option) => {
        if (option.right) {
          play.right();
          onAnswer(option.id, misses === 0);
          open({ name: 'Du', ink: person.ink }, line(option), learned(option.id), advance('Continue', () => done({ misses })));
          say(option.de, 1);
          return;
        }
        misses += 1;
        play.wrong();
        gone.add(option);
        extra?.onMiss?.();
        draw(option.reply);
        say(option.reply.de, person.pitch);
      };
      draw();
    });

  /* ---------- Filling the gaps ---------- */

  const fill = (person, task, extra = {}) =>
    ask((done) => {
      const filled = task.answer.map(() => null);
      const fixed = task.answer.map(() => false);
      let misses = 0;
      let note = '';
      const draw = () => {
        let n = -1;
        const text = task.parts.map((part) => {
          if (!part.gap) return part;
          n += 1;
          const i = n;
          const tile = filled[i];
          return h(
            'button.gap',
            { type: 'button', disabled: tile === null || fixed[i], 'data-state': fixed[i] ? 'right' : tile === null ? undefined : 'filled', 'aria-label': tile === null ? `Gap ${i + 1}` : task.tiles[tile], onclick: () => ((filled[i] = null), draw()) },
            tile === null ? ' ' : task.tiles[tile],
          );
        });
        const keep = sheet?.classList.contains('filling') && document.activeElement?.dataset?.tile;
        open(
          { ...person, canLeave: extra.canLeave },
          h('p.hint', {}, extra.hint ?? 'Say it in German:', ' ', h('q', {}, task.en)),
          h('p.fill', { lang: code }, text),
          h('p.fill-note', { role: 'status' }, note),
          h(
            'div.tiles',
            { lang: code },
            task.tiles.map((word, i) => h('button.tile', { type: 'button', 'data-tile': i, disabled: filled.includes(i), onclick: () => put(i) }, word)),
          ),
        );
        sheet.classList.add('filling');
        if (keep) sheet.querySelector('.tile:not(:disabled)')?.focus({ preventScroll: true });
      };
      const put = (i) => {
        const at = filled.indexOf(null);
        if (at < 0) return;
        filled[at] = i;
        play.pick();
        note = '';
        if (filled.includes(null)) return draw();
        const wrong = task.answer.map((word, k) => task.tiles[filled[k]].toLowerCase() !== word.toLowerCase());
        if (!wrong.includes(true)) return finish();
        misses += 1;
        play.wrong();
        extra.onMiss?.();
        wrong.forEach((bad, k) => (bad ? (filled[k] = null) : (fixed[k] = true)));
        note = `${wrong.filter(Boolean).length} not right yet. The others stay.`;
        draw();
      };
      const finish = () => {
        play.right();
        onAnswer(task.id, misses === 0);
        open({ name: extra.done ?? 'Du', ink: person.ink }, line(task), learned(task.id), advance('Continue', () => done({ misses })));
        say(task.de, 1);
      };
      draw();
    });

  /* ---------- Understanding ---------- */

  const understand = (person, task, extra = {}) =>
    ask((done) => {
      open(
        { ...person, canLeave: extra.canLeave },
        h('div.line', {}, h('p.line-de', { lang: code }, sentence(task.de)), soundButton(task.de, person.pitch)),
        h('p.hint', {}, 'What do the bold words mean?'),
        h('div.options', {}, task.options.map((option) => h('button.option', { type: 'button', onclick: () => !early() && pick(option) }, option.en))),
      );
      say(task.de, person.pitch);
      const pick = ({ right }) => {
        play[right ? 'right' : 'wrong']();
        onAnswer(task.id, right);
        open(
          { ...person, name: right ? 'Right' : 'Not quite', role: '' },
          h('div.line', {}, h('p.line-de', { lang: code }, sentence(task.de)), h('p.line-en', {}, task.en)),
          learned(task.id),
          advance('Continue', () => done({ misses: right ? 0 : 1 })),
        );
      };
    });

  const notice = (title, text, { ink = 0, label = 'Continue' } = {}) =>
    ask((done) => open({ name: title, ink }, h('p.line-plain', {}, text), advance(label, () => done(true))));

  return { speakLine, offer, choose, fill, understand, notice, close, isOpen: () => Boolean(sheet), next: () => sheet?.querySelector('.sheet-next')?.click(), leave: () => sheet?.querySelector('[aria-label="Leave"]')?.click(), pickNumber: (n) => sheet?.querySelectorAll('.option, .tile')[n]?.click() };
}

// The sentence of a ride or hunt, at the top of the screen while the game goes on.
export function sentenceBar(layer, code) {
  const bar = h('section.bar', { 'aria-live': 'polite', hidden: true });
  layer.append(bar);
  return {
    gate({ parts, options, en }, count) {
      bar.hidden = false;
      bar.replaceChildren(
        h('p.bar-en', {}, h('span', {}, count), en),
        h('p.bar-de', { lang: code }, parts.map((part) => (part.gap ? h('span.blank', {}) : part))),
        h('p.bar-options', { lang: code }, h('b', {}, h('span', { 'aria-hidden': 'true' }, '← '), options[0]), h('b', {}, options[1], h('span', { 'aria-hidden': 'true' }, ' →'))),
      );
    },
    hunt({ parts, en }, found, count) {
      bar.hidden = false;
      let n = -1;
      bar.replaceChildren(
        h('p.bar-en', {}, h('span', {}, count), en),
        h('p.bar-de', { lang: code }, parts.map((part) => (!part.gap ? part : ((n += 1), n < found ? h('b', {}, part.gap) : h(n === found ? 'span.blank.next' : 'span.blank', {}))))),
      );
    },
    solved({ de }, right) {
      bar.dataset.state = right ? 'right' : 'wrong';
      bar.querySelector('.bar-de')?.replaceChildren(...sentence(de));
      bar.querySelector('.bar-options')?.remove();
      setTimeout(() => delete bar.dataset.state, 900);
    },
    clear() {
      bar.hidden = true;
      bar.replaceChildren();
    },
  };
}
export const gapCount = (de) => gapsOf(de).length;
