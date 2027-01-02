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

/* ---------- The game ---------- */

// Kept under its own key, but carried along in the same copy:
//   mission, step: how far the story has come     posters: inks printed, by group number (1 or 2)
//   seen: by card id, [answers right in a row, time of the last one]     scenes: street scenes played
export const cityKey = (language) => `language:${language}:town`;
export const emptyCity = () => ({ mission: 0, step: 0, euros: 0, posters: {}, seen: {}, scenes: [] });

export function cleanCity(raw) {
  const city = emptyCity();
  if (!isObject(raw)) return city;
  for (const name of ['mission', 'step', 'euros']) if (Number.isInteger(raw[name]) && raw[name] >= 0) city[name] = raw[name];
  for (const [group, inks] of Object.entries(raw.posters ?? {})) if (isCount(+group) && (inks === 1 || inks === 2)) city.posters[group] = inks;
  for (const [id, memory] of Object.entries(raw.seen ?? {})) {
    if (/^\d+\.\d+$/.test(id) && Array.isArray(memory) && memory.length === 2 && memory.every(Number.isFinite)) city.seen[id] = memory;
  }
  if (Array.isArray(raw.scenes)) city.scenes = raw.scenes.filter((title) => typeof title === 'string');
  for (const name of ['x', 'z', 'hour']) if (Number.isFinite(raw[name])) city[name] = raw[name];
  for (const name of ['voice', 'english', 'sound', 'finished', 'chapterStarted']) if (typeof raw[name] === 'boolean') city[name] = raw[name];
  return city;
}

export function mergeCity(mine, theirs) {
  const further = theirs.mission - mine.mission || theirs.step - mine.step;
  const merged = { ...(further > 0 ? { ...theirs, voice: mine.voice, english: mine.english, sound: mine.sound } : mine) };
  merged.euros = Math.max(mine.euros, theirs.euros);
  merged.posters = { ...mine.posters };
  for (const [group, inks] of Object.entries(theirs.posters)) merged.posters[group] = Math.max(inks, merged.posters[group] ?? 0);
  merged.seen = { ...mine.seen };
  for (const [id, memory] of Object.entries(theirs.seen)) if (!merged.seen[id] || memory[1] > merged.seen[id][1]) merged.seen[id] = memory;
  merged.scenes = [...new Set([...mine.scenes, ...theirs.scenes])];
  return cleanCity(merged);
}

// One card per line, with the expression itself, so a person or Claude can read it as it is.
export function toText(language, progress, expressionOf, city) {
  const byPosition = ([a], [b]) => a.split('.')[0] - b.split('.')[0] || a.split('.')[1] - b.split('.')[1];
  const cards = Object.entries(progress.cards)
    .sort(byPosition)
    .map(([id, card]) => `    ${JSON.stringify(id)}: ${JSON.stringify({ expression: expressionOf(id), ...card })}`);
  const head = { app: APP, language, saved: new Date().toISOString(), last: progress.last, done: progress.done, at: progress.at, ...(city && { town: city }) };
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
  return { language: raw.language, saved: raw.saved, progress: clean(raw), city: raw.town ? cleanCity(raw.town) : null };
}

export const cardsMarked = (progress, test) => Object.keys(progress.cards).filter((id) => test(progress.cards[id]));
export const isKnown = (card) => card?.mark === 'known';
// Known cards are gone, even starred ones. The rest comes back if it was missed or starred.
export const isToRepeat = (card) => Boolean(card) && !isKnown(card) && (card.mark === 'unknown' || card.important === true);
