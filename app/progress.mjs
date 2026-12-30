// The shape of a learner's progress, and how it travels as text. Used by the app and by
// scripts/progress.mjs, so both read and merge it the same way.
//
//   at:    how far the current run of a group has come, by group number
//   done:  groups gone through at least once
//   last:  the group opened most recently
//   cards: by id ("4.7" = group 4, card 7): { mark: 'known' | 'unknown', important, on }
//          "on" is when the card was last changed. The newer change wins when two copies meet.
const APP = 'language';
const MARKS = ['known', 'unknown'];

export const emptyProgress = () => ({ at: {}, done: {}, last: null, cards: {} });

const isCount = (value) => Number.isInteger(value) && value > 0;
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

// Keeps what is well formed and drops the rest, whatever the source.
export function clean(raw) {
  const progress = emptyProgress();
  if (!isObject(raw)) return progress;
  for (const [group, count] of Object.entries(raw.at ?? {})) if (isCount(+group) && isCount(count)) progress.at[group] = count;
  for (const [group, done] of Object.entries(raw.done ?? {})) if (isCount(+group) && done === true) progress.done[group] = true;
  if (isCount(raw.last)) progress.last = raw.last;
  for (const [id, card] of Object.entries(raw.cards ?? {})) {
    if (!/^\d+\.\d+$/.test(id) || !isObject(card)) continue;
    const mark = MARKS.includes(card.mark) ? card.mark : undefined;
    const important = card.important === true;
    const on = Number.isNaN(Date.parse(card.on)) ? new Date(0).toISOString() : card.on;
    // A card with neither is kept too: it records that a mark was taken back.
    progress.cards[id] = { ...(mark && { mark }), ...(important && { important }), on };
  }
  // Until December 2026 the app only kept a list of cards to repeat.
  for (const id of Array.isArray(raw.pile) ? raw.pile : []) {
    if (/^\d+\.\d+$/.test(id)) progress.cards[id] ??= { mark: 'unknown', on: new Date(0).toISOString() };
  }
  return progress;
}

export function merge(mine, theirs) {
  const merged = { ...emptyProgress(), done: { ...mine.done, ...theirs.done }, last: mine.last ?? theirs.last };
  for (const group of new Set([...Object.keys(mine.at), ...Object.keys(theirs.at)])) {
    merged.at[group] = Math.max(mine.at[group] ?? 0, theirs.at[group] ?? 0);
  }
  merged.cards = { ...mine.cards };
  for (const [id, card] of Object.entries(theirs.cards)) {
    const own = merged.cards[id];
    if (!own || Date.parse(card.on) > Date.parse(own.on)) merged.cards[id] = card;
  }
  return merged;
}

// One card per line, with the expression itself, so a person or Claude can read it as it is.
export function toText(language, progress, expressionOf) {
  const byPosition = ([a], [b]) => a.split('.')[0] - b.split('.')[0] || a.split('.')[1] - b.split('.')[1];
  const cards = Object.entries(progress.cards)
    .sort(byPosition)
    .map(([id, card]) => `    ${JSON.stringify(id)}: ${JSON.stringify({ expression: expressionOf(id), ...card })}`);
  const head = { app: APP, language, saved: new Date().toISOString(), last: progress.last, done: progress.done, at: progress.at };
  const lines = Object.entries(head).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`);
  return `{\n${lines.join('\n')}\n  "cards": {${cards.length ? `\n${cards.join(',\n')}\n  ` : ''}}\n}\n`;
}

// Accepts the text with anything around it, such as a chat message or a code fence.
export function fromText(text) {
  let raw;
  try {
    raw = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  } catch {
    throw new Error('This is not a complete progress copy. Copy it again and paste all of it.');
  }
  if (raw?.app !== APP || typeof raw.language !== 'string') throw new Error('This text is not progress from this app.');
  return { language: raw.language, saved: raw.saved, progress: clean(raw) };
}

export const cardsMarked = (progress, test) => Object.keys(progress.cards).filter((id) => test(progress.cards[id]));
export const isKnown = (card) => card?.mark === 'known';
// Known cards are gone, even starred ones. The rest comes back if it was missed or starred.
export const isToRepeat = (card) => Boolean(card) && !isKnown(card) && (card.mark === 'unknown' || card.important === true);
