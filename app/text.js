import { h } from './dom.js';

// Dictionary placeholders. They are set lighter than the words worth learning,
// explained on hover, and read out in full.
const PLACEHOLDERS = {
  'jdm.': 'jemandem',
  'jdn.': 'jemanden',
  'jds.': 'jemandes',
  'etw.': 'etwas',
};
const LIGHT = /((?:jdm|jdn|jds|etw)\.(?:\/(?:jdm|jdn|jds|etw)\.)*|\+ Gen\.(?:\/Dat\.)?|\+ Dat\.|\+ Akk\.|\(Pl\.\)|…)/;

export const expandPlaceholders = (text) =>
  text.replace(/(jdm|jdn|jds|etw)\./g, (match) => PLACEHOLDERS[match]).replaceAll('/', ' oder ');

export const headword = (text) =>
  text
    .split(LIGHT)
    .filter(Boolean)
    .map((part) => {
      if (!LIGHT.test(part)) return part;
      const full = expandPlaceholders(part);
      return full === part ? h('span.light', {}, part) : h('abbr.light', { title: full }, part);
    });

// "Ich *gehe* auf *Nummer sicher*": the marked words are the expression.
export const sentence = (text) =>
  text.split('*').map((part, i) => (i % 2 ? h('b', {}, part) : part));

export const spokenHeadword = (text) =>
  expandPlaceholders(text.replace(/\+ .*$|\(Pl\.\)/g, '')).replaceAll('…', ' ').trim();

export const spokenSentence = (text) => text.replaceAll('*', '');

// The longest word decides how large the expression can be set without breaking it.
export const longestWord = (text) => Math.max(...text.split(/[\s-]+/).map((word) => word.length));
