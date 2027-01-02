// Reads the story and the street scenes. The format is plain text, made for writing by hand:
//
//   # Der falsche Koffer | The wrong suitcase      a mission (or a street scene)
//   @chapter Ankommen | Arriving                   starts a chapter
//   @talk emine | Frag am Kiosk. | Ask at the kiosk.     go to a person, then the lines below
//   @phone mila | … | …                            the lines below start at once
//   @go markt | … | …                              go to a place
//   @gates cafe | … | … | 1.1, 2.3                 ride there through word gates
//   @chase park | … | … | 1.1, 2.3                 the same, behind somebody
//   @hunt markt | … | … | 1.1, 2.3                 collect the words of these expressions
//   @poster 1 | … | …                              print this many poster inks in all
//   @duel brandner | … | …                         like @talk, in front of an audience
//   @hour 21                                       moves the clock
//   @pay 30                                        money for the player
//   Emine: German | English                        somebody speaks ("Du" is the player)
//   ? You want to say that it was a mistake.       a choice; the situation is in English
//   + 34.7 | German *expression* | English         the right answer and the card it practises
//   - German | English > German | English          a wrong one and the reply it gets
//   ! 1.2 | German *expression* | English | extra, words      fill the marked words in
const halves = (text) => text.split('|').map((part) => part.trim());

const STEPS = {
  talk: ['who', 'de', 'en'],
  duel: ['who', 'de', 'en'],
  phone: ['who', 'de', 'en'],
  go: ['place', 'de', 'en'],
  gates: ['place', 'de', 'en', 'cards'],
  chase: ['place', 'de', 'en', 'cards'],
  hunt: ['place', 'de', 'en', 'cards'],
  poster: ['count', 'de', 'en'],
  hour: ['count'],
  pay: ['count'],
};

export function parseScript(source) {
  const missions = [];
  const errors = [];
  let chapter = null;
  let mission;
  let step;
  let choice;

  source.split('\n').forEach((raw, i) => {
    const line = raw.trim();
    const fail = (message) => errors.push(`line ${i + 1}: ${message}`);
    if (!line || line.startsWith('//')) return;
    if (!'+-'.includes(line[0])) choice = null;

    if (line[0] === '#') {
      const [title, titleEn] = halves(line.slice(1));
      if (!title || !titleEn) fail('a title needs German | English');
      mission = { title, titleEn, chapter, steps: [] };
      missions.push(mission);
      step = null;
      return;
    }
    if (line.startsWith('@chapter ')) {
      const [title, titleEn] = halves(line.slice(9));
      chapter = { title, titleEn };
      return;
    }
    if (!mission) return fail('text before the first title');

    if (line[0] === '@') {
      const [, kind, rest] = line.match(/^@(\w+)\s*(.*)$/) ?? [];
      const names = STEPS[kind];
      if (!names) return fail(`unknown step @${kind}`);
      const values = halves(rest);
      if (values.length !== names.length || values.some((value) => !value)) return fail(`@${kind} needs ${names.join(' | ')}`);
      step = { kind, lines: [] };
      names.forEach((name, n) => (step[name] = values[n]));
      if (step.cards) step.cards = step.cards.split(',').map((id) => id.trim());
      if (step.count) step.count = Number(step.count);
      mission.steps.push(step);
      return;
    }

    // Lines after @hour or @pay belong to nobody yet, so they play where the player stands.
    if (!step || step.kind === 'hour' || step.kind === 'pay') mission.steps.push((step = { kind: 'scene', lines: [] }));

    if (line[0] === '?') {
      choice = { kind: 'choice', hint: line.slice(1).trim(), options: [] };
      step.lines.push(choice);
    } else if (line[0] === '+') {
      const [id, de, en] = halves(line.slice(1));
      if (!choice) return fail('an answer without a question');
      if (!en) return fail('+ needs id | German | English');
      choice.options.push({ id, de, en, right: true });
    } else if (line[0] === '-') {
      if (!choice) return fail('an answer without a question');
      const [answer, reply] = line.slice(1).split('>');
      const [de, en] = halves(answer);
      const [replyDe, replyEn] = halves(reply ?? '');
      if (!en || !replyEn) return fail('- needs German | English > German | English');
      choice.options.push({ de, en, right: false, reply: { de: replyDe, en: replyEn } });
    } else if (line[0] === '!') {
      const [id, de, en, extra] = halves(line.slice(1));
      if (!extra) return fail('! needs id | German | English | extra, words');
      if ((de.split('*').length - 1) % 2 || !de.includes('*')) return fail('mark the expression with *asterisks*');
      step.lines.push({ kind: 'gap', id, de, en, extra: extra.split(',').map((word) => word.trim()) });
    } else {
      const [, name, text] = line.match(/^([^:|]+):\s*(.+)$/) ?? [];
      const [de, en] = halves(text ?? '');
      if (!name || !en) return fail('expected Name: German | English');
      step.lines.push({ kind: 'say', name, de, en });
    }
  });

  for (const { title, steps } of missions) {
    for (const { lines } of steps) {
      for (const line of lines) {
        if (line.kind !== 'choice') continue;
        const right = line.options.filter((option) => option.right).length;
        if (right !== 1 || line.options.length < 2) errors.push(`"${title}": "${line.hint}" needs one + and at least one -`);
      }
    }
  }
  return { missions, errors };
}

export const cardsOf = ({ steps }) => [
  ...new Set(
    steps.flatMap(({ cards = [], lines }) => [
      ...cards,
      ...lines.flatMap((line) => (line.kind === 'gap' ? [line.id] : line.kind === 'choice' ? line.options.filter((o) => o.right).map((o) => o.id) : [])),
    ]),
  ),
];
