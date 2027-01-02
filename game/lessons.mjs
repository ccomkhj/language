// Turns published cards into tasks and decides which card comes next. No graphics, no storage.
const WORD = /([\p{L}\p{N}][\p{L}\p{N}’'-]*)/u;

// "Ich *traue mir* das *zu*." becomes text and gaps in order: ['Ich ', {gap:'traue'}, …]
export function pieces(de) {
  return de.split('*').flatMap((part, i) =>
    i % 2 === 0 ? (part ? [part] : []) : part.split(WORD).filter(Boolean).map((bit) => (WORD.test(bit) ? { gap: bit } : bit)),
  );
}
export const gapsOf = (parts) => parts.filter((part) => part.gap).map((part) => part.gap);
export const plain = (de) => de.replaceAll('*', '');

export function shuffle(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const isCapital = (word) => word[0] !== word[0].toLowerCase();

// Words that could be mistaken for the right one: a preposition for a preposition, otherwise
// words of a similar look taken from other expressions.
export function decoysFor(word, { families, pool, avoid = [] }, count, random = Math.random) {
  const usable = (other) => !same(other, word) && !avoid.some((known) => same(known, other));
  const family = families.find((words) => words.some((other) => same(other, word)));
  const fit = (other) => (isCapital(word) ? other[0].toUpperCase() + other.slice(1) : other);
  const source = family
    ? family.filter(usable).map((other) => (isCapital(word) ? fit(other) : other))
    : pool.filter((other) => usable(other) && isCapital(other) === isCapital(word) && Math.abs(other.length - word.length) < 4);
  return [...new Set(shuffle(source, random))].slice(0, count);
}

// Every marked word that belongs to no family, as material for decoys.
export const wordPool = (cards, families) => [
  ...new Set(
    cards
      .flatMap((card) => card.examples.flatMap((example) => gapsOf(pieces(example.de))))
      .filter((word) => word.length > 2 && !families.some((words) => words.some((other) => same(other, word)))),
  ),
];

export function gapTask({ id, de, en, extra }, words, random = Math.random) {
  const parts = pieces(de);
  const answer = gapsOf(parts);
  const decoys = extra ?? shuffle(answer, random).flatMap((word) => decoysFor(word, { ...words, avoid: answer }, 1, random)).slice(0, 2);
  return { kind: 'gap', id, parts, answer, tiles: shuffle([...answer, ...decoys], random), de, en };
}

export function meaningTask(card, others, random = Math.random) {
  const example = card.examples[0];
  const wrong = shuffle(others.filter((other) => other.id !== card.id && other.en !== card.en), random).slice(0, 2);
  const options = shuffle([card, ...wrong], random).map((option) => ({ en: option.en, right: option.id === card.id }));
  return { kind: 'meaning', id: card.id, de: example.de, en: example.en, options };
}

// One gap, two answers: what fits on a gate. Takes the word that says most about the expression.
export function gateTask(card, words, random = Math.random) {
  const example = card.examples[Math.floor(random() * 2)];
  const parts = pieces(example.de);
  const gaps = gapsOf(parts);
  const open = shuffle(gaps, random)
    .map((word) => [word, decoysFor(word, { ...words, avoid: gaps }, 1, random)[0]])
    .filter(([, decoy]) => decoy);
  const family = open.filter(([word]) => words.families.some((list) => list.some((other) => same(other, word))));
  const [word, decoy] = (random() < 0.5 && family[0]) || open[0] || [gaps[0], '???'];
  let used = false;
  return {
    kind: 'gate',
    id: card.id,
    parts: parts.map((part) => (part.gap === word && !used ? ((used = true), part) : (part.gap ?? part))),
    answer: word,
    options: shuffle([word, decoy], random),
    de: example.de,
    en: example.en,
  };
}

/* ---------- Memory ---------- */

// What the game remembers about a card: [answers right in a row, when last answered].
const HOUR = 3600e3;
const REST = [0, 8 * HOUR, 48 * HOUR, 120 * HOUR];
export const KNOWN_AFTER = 3;

export const isDue = (memory, now) => !memory || now - memory[1] >= REST[Math.min(memory[0], REST.length - 1)];

// A row only grows once the card has rested. Answering it five times in a minute is one success.
export function remember(memory, right, now) {
  if (!right) return [0, now];
  const [row = 0] = memory ?? [];
  return isDue(memory, now) ? [row + 1, now] : [Math.max(row, 1), memory[1]];
}

// Starred and missed cards first, then those that have waited longest, then the rest.
export function nextCards(ids, count, { memory, isKnown, isToRepeat, isImportant }, now, random = Math.random) {
  const rank = (id) => {
    if (isKnown(id)) return 9;
    if (isToRepeat(id)) return isImportant(id) ? 0 : 1;
    return isDue(memory[id], now) ? 2 : 5;
  };
  return shuffle(ids, random)
    .map((id) => [id, rank(id), memory[id]?.[1] ?? 0])
    .sort((a, b) => a[1] - b[1] || a[2] - b[2])
    .slice(0, count)
    .map(([id]) => id);
}
