// Takes in a learner's progress and reports what it says about the published expressions.
//
//   node scripts/progress.mjs <file>     add a copy from the app, then report
//   node scripts/progress.mjs -          the same, reading the copy from standard input
//   node scripts/progress.mjs            report on the progress taken in before
//   … --language korean                  choose the language when nothing is taken in (default german)
//
// Copies are merged into progress/<language>.json. That folder is private: git ignores it.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyProgress, fromText, isKnown, merge, mergeCity, toText } from '../app/progress.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = args.indexOf('--language');
const [chosen = 'german'] = option < 0 ? [] : args.splice(option, 2).slice(1);
const [source] = args;

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const read = (path) => {
  try {
    return fromText(readFileSync(path === '-' ? 0 : path, 'utf8'));
  } catch (error) {
    return fail(`${path === '-' ? 'Standard input' : path}: ${error.message}`);
  }
};

const incoming = source ? read(source) : null;
const language = incoming?.language ?? chosen;
if (!/^[a-z-]+$/.test(language) || !existsSync(join(ROOT, language, 'language.json'))) {
  fail(`There is no language "${language}" in this repository.`);
}

const groups = readdirSync(join(ROOT, language, 'groups'))
  .filter((file) => file.endsWith('.json'))
  .sort()
  .map((file, i) => ({ number: i + 1, ...JSON.parse(readFileSync(join(ROOT, language, 'groups', file), 'utf8')) }));
const entries = new Map(groups.flatMap(({ number, expressions }) => expressions.map((entry, i) => [`${number}.${i + 1}`, entry])));

const saved = join(ROOT, 'progress', `${language}.json`);
const before = existsSync(saved) ? read(saved) : null;
let progress = before?.progress ?? emptyProgress();
const town = before?.city && incoming?.city ? mergeCity(before.city, incoming.city) : (incoming?.city ?? before?.city ?? null);
if (incoming) {
  progress = merge(progress, incoming.progress);
  mkdirSync(dirname(saved), { recursive: true });
  writeFileSync(saved, toText(language, progress, (id) => entries.get(id)?.de, town));
} else if (!existsSync(saved)) {
  fail(`No progress for ${language} yet. Copy it in the app under "Your progress".`);
}

const cards = Object.entries(progress.cards).filter(([id]) => entries.has(id));
const list = (title, test) => {
  const found = cards.filter(([, card]) => test(card));
  console.log(`\n${title}: ${found.length}`);
  for (const [id, card] of found) {
    const { de, en } = entries.get(id);
    console.log(`  ${id} | ${de} | ${en}${card.important && isKnown(card) ? ' | known by now' : ''}`);
  }
};
const count = (test) => cards.filter(([, card]) => test(card)).length;
const newest = cards.map(([, card]) => card.on).sort().at(-1);

console.log(`${language}: ${entries.size} expressions, last marked ${newest?.slice(0, 10) ?? 'never'}`);
console.log(`Known ${count(isKnown)}, not known ${count((card) => card.mark === 'unknown')}, important ${count((card) => card.important)}`);

console.log('\nGroups (known / not known / not marked):');
for (const { number, level, title } of groups) {
  const marks = Array.from({ length: 10 }, (_, i) => progress.cards[`${number}.${i + 1}`]?.mark);
  const known = marks.filter((mark) => mark === 'known').length;
  const unknown = marks.filter((mark) => mark === 'unknown').length;
  const state = progress.at[number] ? 'in progress' : progress.done[number] ? 'finished' : 'not started';
  console.log(`  ${number} | ${level} | ${title} | ${known} / ${unknown} / ${10 - known - unknown} | ${state}`);
}
list('Important', (card) => card.important);
list('Not known', (card) => card.mark === 'unknown');
list('Known', isKnown);
