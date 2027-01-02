// Checks every group file and regenerates the files derived from them.
//
//   node scripts/build.mjs                 check, then write
//   node scripts/build.mjs --check         check only; fails if generated files are stale
//   node scripts/build.mjs --list german   print every published expression
//
// A language with a "town" in language.json also gets the game: town/story.txt, scenes.txt, cast.json.
// A language is any folder holding a language.json. Its groups are groups/001.json, 002.json, …
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLACES } from '../game/map.mjs';
import { cardsOf, parseScript } from '../game/script.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GROUP_SIZE = 10;
const LEVELS = ['A1', 'A1–A2', 'A2', 'A2–B1', 'B1', 'B1–B2', 'B2', 'B2–C1', 'C1', 'C1–C2', 'C2'];
const ENTRY_KEYS = ['de', 'en', 'forms', 'examples', 'note'];

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const errors = [];

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
  } catch (error) {
    errors.push(`${path}: ${error.message}`);
    return null;
  }
};

// Two entries are the same if they differ only in case, punctuation or dictionary placeholders.
const normalise = (text) =>
  text
    .toLowerCase()
    .replace(/\b(jdm|jdn|jds|etw)\./g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

function checkText(where, value) {
  if (typeof value !== 'string' || !value.trim()) return errors.push(`${where}: missing text`);
  if (value !== value.trim() || /\s{2,}/.test(value)) errors.push(`${where}: stray whitespace`);
}

function checkEntry(where, entry) {
  for (const key of Object.keys(entry)) {
    if (!ENTRY_KEYS.includes(key)) errors.push(`${where}: unknown key "${key}"`);
  }
  checkText(`${where} de`, entry.de);
  checkText(`${where} en`, entry.en);
  if ('forms' in entry) checkText(`${where} forms`, entry.forms);
  if ('note' in entry) checkText(`${where} note`, entry.note);
  if (!Array.isArray(entry.examples) || entry.examples.length !== 2) {
    return errors.push(`${where}: needs exactly two examples`);
  }
  entry.examples.forEach((example, i) => {
    const at = `${where} example ${i + 1}`;
    checkText(`${at} de`, example.de);
    checkText(`${at} en`, example.en);
    const parts = String(example.de).split('*');
    if (parts.length < 3 || parts.length % 2 === 0) {
      errors.push(`${at}: mark the expression with *asterisks*`);
    }
    if (String(example.en).includes('*')) errors.push(`${at}: no asterisks in the translation`);
  });
}

function loadLanguage(slug) {
  const info = readJson(`${slug}/language.json`);
  if (!info) return null;
  for (const key of ['name', 'native', 'code', 'speech', 'summary']) {
    checkText(`${slug}/language.json ${key}`, info[key]);
  }

  const files = readdirSync(join(ROOT, slug, 'groups')).filter((f) => f.endsWith('.json')).sort();
  const seen = new Map();
  const groups = [];

  files.forEach((file, i) => {
    const path = `${slug}/groups/${file}`;
    const expected = `${String(i + 1).padStart(3, '0')}.json`;
    if (file !== expected) errors.push(`${path}: expected ${expected}; numbers must have no gaps`);
    const group = readJson(path);
    if (!group) return;
    checkText(`${path} title`, group.title);
    checkText(`${path} titleEn`, group.titleEn);
    if (!LEVELS.includes(group.level)) errors.push(`${path}: unknown level "${group.level}"`);
    if (group.expressions?.length !== GROUP_SIZE) {
      errors.push(`${path}: needs ${GROUP_SIZE} expressions, has ${group.expressions?.length ?? 0}`);
    }
    (group.expressions ?? []).forEach((entry, j) => {
      const where = `${path} #${j + 1}`;
      checkEntry(where, entry);
      const key = normalise(entry.de ?? '');
      if (seen.has(key)) errors.push(`${where}: "${entry.de}" already appears in ${seen.get(key)}`);
      else seen.set(key, where);
    });
    groups.push({ ...group, file });
  });

  if (info.town) checkTown(slug, groups);
  return { slug, info, groups };
}

// The game: every line must parse, every card, person and place must exist.
function checkTown(slug, groups) {
  const cast = readJson(`${slug}/town/cast.json`);
  if (!cast) return;
  const names = new Set(['Du', ...Object.values(cast.people).map(({ name }) => name)]);
  for (const { name, place } of Object.values(cast.people)) if (!PLACES[place]) errors.push(`${slug}/town/cast.json: ${name} stands at unknown place "${place}"`);
  for (const key of Object.keys(PLACES)) if (!cast.places[key]) errors.push(`${slug}/town/cast.json: place "${key}" has no name`);

  for (const file of ['story.txt', 'scenes.txt']) {
    const path = `${slug}/town/${file}`;
    const { missions, errors: found } = parseScript(readFileSync(join(ROOT, path), 'utf8'));
    found.forEach((message) => errors.push(`${path}: ${message}`));
    const story = file === 'story.txt';
    for (const mission of missions) {
      const where = `${path} "${mission.title}"`;
      for (const id of cardsOf(mission)) {
        const [group, card] = id.split('.');
        if (!groups[group - 1]?.expressions?.[card - 1]) errors.push(`${where}: there is no card ${id}`);
      }
      for (const step of mission.steps) {
        const [who, at] = (step.who ?? '').split('@');
        if (who && !cast.people[who]) errors.push(`${where}: unknown person "${who}"`);
        for (const place of [at, step.place]) if (place && !PLACES[place]) errors.push(`${where}: unknown place "${place}"`);
        for (const { kind, name } of step.lines) if (story && kind === 'say' && !names.has(name)) errors.push(`${where}: "${name}" is not in cast.json`);
      }
      if (story && !mission.chapter) errors.push(`${where}: needs a @chapter before it`);
      if (!story && !['woman', 'man', 'anybody'].includes(mission.titleEn)) errors.push(`${where}: say who can play it: woman, man or anybody`);
    }
  }
}

const escapeHtml = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

const head = ({ title, description, base }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#eef1f2" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#12171a" media="(prefers-color-scheme: dark)">
<link rel="icon" href="${base}app/icons/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${base}app/icons/icon-180.png">
<link rel="preload" href="${base}app/fonts/paytone-one.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${base}app/fonts/rubik.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${base}app/style.css">`;

const generatedNote = '<!-- Generated by scripts/build.mjs. Edit the template there. -->';

const languagePage = ({ info }) => `${head({
  title: `${info.name} expressions`,
  description: `${info.summary}. Ten at a time.`,
  base: '../',
})}
<link rel="manifest" href="manifest.webmanifest">
<script type="module" src="../app/app.js"></script>
</head>
<body>
${generatedNote}
<div id="app" data-code="${escapeHtml(info.code)}" data-speech="${escapeHtml(info.speech)}">
<noscript><p class="message">This page needs JavaScript to show the expressions.</p></noscript>
</div>
</body>
</html>
`;

const townPage = ({ info, slug }) => `${head({
  title: info.town,
  description: `A small town that teaches ${info.name} expressions. Walk, ride and talk.`,
  base: '../../',
})}
<link rel="stylesheet" href="../../game/style.css">
<link rel="manifest" href="../manifest.webmanifest">
<link rel="modulepreload" href="../../game/vendor/three.js">
<script type="module" src="../../game/main.js"></script>
</head>
<body>
${generatedNote}
<div id="town" data-code="${escapeHtml(info.code)}" data-speech="${escapeHtml(info.speech)}" data-slug="${escapeHtml(slug)}">
<noscript><p class="message">The game needs JavaScript.</p></noscript>
</div>
</body>
</html>
`;

const manifest = ({ info }) =>
  json({
    name: `${info.name} expressions`,
    short_name: info.name,
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: '#4a1522',
    theme_color: '#4a1522',
    icons: [
      { src: '../app/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '../app/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '../app/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  });

const groupIndex = ({ info, groups }) =>
  json({
    name: info.name,
    native: info.native,
    summary: info.summary,
    ...(info.town && { town: info.town }),
    groups: groups.map(({ file, title, titleEn, level }) => ({ file, title, titleEn, level })),
  });

const startPage = (languages) => `${head({
  title: 'Languages',
  description: 'Learn expressions ten at a time.',
  base: '',
})}
</head>
<body>
${generatedNote}
<main class="home">
<h1 class="home-title">Languages</h1>
<ul class="languages">
${languages
  .map(
    ({ slug, info, groups }, i) =>
      `<li><a class="language" data-ink="${i % 6}" href="${slug}/"><span class="language-name" lang="${escapeHtml(info.code)}">${escapeHtml(info.native)}</span><span>${escapeHtml(info.summary)}</span><span>${groups.length * GROUP_SIZE} expressions in ${groups.length} groups</span></a></li>`,
  )
  .join('\n')}
</ul>
</main>
</body>
</html>
`;

const slugs = readdirSync(ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(ROOT, d.name, 'language.json')))
  .map((d) => d.name)
  .sort();
const languages = slugs.map(loadLanguage).filter(Boolean);

if (args[0] === '--list') {
  const language = languages.find(({ slug }) => slug === args[1]);
  if (!language) {
    console.error(`Unknown language "${args[1] ?? ''}". Available: ${slugs.join(', ')}`);
    process.exit(1);
  }
  language.groups.forEach((group, i) => {
    console.log(`${i + 1} | ${group.level} | ${group.title} | ${group.titleEn}`);
    group.expressions.forEach((entry) => console.log(`  ${entry.de}`));
  });
  process.exit(0);
}

const outputs = new Map([['index.html', startPage(languages)]]);
for (const language of languages) {
  outputs.set(`${language.slug}/index.html`, languagePage(language));
  outputs.set(`${language.slug}/manifest.webmanifest`, manifest(language));
  outputs.set(`${language.slug}/groups.json`, groupIndex(language));
  if (language.info.town) outputs.set(`${language.slug}/town/index.html`, townPage(language));
}

if (checkOnly && !errors.length) {
  for (const [path, content] of outputs) {
    const current = existsSync(join(ROOT, path)) ? readFileSync(join(ROOT, path), 'utf8') : '';
    if (current !== content) errors.push(`${path}: out of date, run node scripts/build.mjs`);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`\n${errors.length} problem(s). Nothing was written.`);
  process.exit(1);
}

if (!checkOnly) for (const [path, content] of outputs) writeFileSync(join(ROOT, path), content);

for (const { info, groups } of languages) {
  console.log(`${info.name}: ${groups.length} groups, ${groups.length * GROUP_SIZE} expressions, all checks passed`);
}
