// scripts/name-corrections.js
//
// Captions garble names, often several ways in one video, and the title or
// description usually has them right. Asking the model to swap them as it writes
// works most of the time, which is not enough: it slips back to the captions'
// version in a later point. So the reply opens with a list of what it matched,
//
//   @name Rivertown Trust = Riverton Trust; Reverton Trust
//
// and the swap is made here, over the whole summary. The list is the model's
// judgement and is checked like the rest of its reply: the right spelling has to
// be in the uploader's own words, and each wrong one in the captions.

const NAME_LINE = /^@name\s+(.+?)\s*=\s*(.+)$/i;
const MAX_NAMES = 20;
const MAX_NAME_CHARS = 80;

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const flat = (text) => String(text || '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
const digits = (text) => text.replace(/\D+/g, ' ').trim();
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
// A hyphen joins a name together: "Issa" is not a word of its own in "Al-Issa".
const whole = (name, flags) => new RegExp(`(?<![\\p{L}\\p{N}-])${escaped(name)}(?![\\p{L}\\p{N}]|-\\p{L})`, flags);
const unquoted = (text) => flat(text).replace(/^["'“]+|["'”]+$/g, '').trim();

/** Read one "@name" line, or null when the line is something else. */
export function readNameLine(line) {
  const hit = NAME_LINE.exec(line);
  if (!hit) return null;
  return { name: unquoted(hit[1]), heard: hit[2].split(';').map(unquoted).filter(Boolean) };
}

// One misheard version matched to two names. The full and short form of the same
// name: take the one of its own length. Two different names: no way to tell.
function settle(a, b) {
  if (!a || same(a.name, b.name)) return a;
  const [short, full] = a.name.length < b.name.length ? [a, b] : [b, a];
  if (!whole(short.name, 'iu').test(full.name)) return null;
  const words = (text) => text.split(' ').length;
  return words(a.wrong) >= words(full.name) ? full : short;
}

// What survives the check, as {wrong, name} pairs.
function checked(names, video, cues) {
  const source = flat(`${video?.title || ''} \n ${video?.description || ''}`);
  const captions = flat(cues.map((cue) => cue.text).join(' '));
  const pairs = new Map();
  for (const { name, heard } of names.slice(0, MAX_NAMES)) {
    if (name.length < 2 || name.length > MAX_NAME_CHARS || !whole(name, 'iu').test(source)) continue;
    for (const wrong of heard) {
      if (wrong.length < 3 || wrong.length > MAX_NAME_CHARS || same(wrong, name)) continue;
      // Spelled this way by the uploader too, so it is somebody else.
      if (whole(wrong, 'iu').test(source) || !whole(wrong, 'iu').test(captions)) continue;
      // "Llama 270b" is Llama 2 with a size after it. A number is never touched.
      if (digits(wrong) !== digits(name)) continue;
      // One word is only safe to replace if the captions always treat it as a
      // name. "Cloud" may be a misheard "Claude" and still be a cloud elsewhere.
      if (!wrong.includes(' ') &&
          (wrong === wrong.toLowerCase() || whole(wrong.toLowerCase(), 'u').test(captions))) continue;
      const key = wrong.toLowerCase();
      pairs.set(key, pairs.has(key) ? settle(pairs.get(key), { wrong, name }) : { wrong, name });
    }
  }
  return [...pairs.values()].filter(Boolean);
}

const HONORIFIC = /(?:^|[\s("'])(?:dr|mr|mrs|ms|prof|professor|doctor|sir|sheikh|shri|president|minister)\.?$/i;

/**
 * @param {Array<{name: string, heard: string[]}>} names  from readNameLine
 * @returns {(text: string) => string} rewrites the misheard names in a text
 */
export function nameCorrector(names, video, cues) {
  const pairs = names.length ? checked(names, video, cues) : [];
  if (!pairs.length) return (text) => text;
  const byHeard = new Map(pairs.map(({ wrong, name }) => [wrong.toLowerCase(), name]));
  // The right names are matched too, so a correct "Al-Issa" is stepped over
  // whole. Longest first, so a full name wins over its last word.
  const all = [...new Set([...pairs.map((p) => p.name), ...pairs.map((p) => p.wrong)])]
    .sort((a, b) => b.length - a.length);
  const pattern = new RegExp(all.map((n) => whole(n, 'u').source).join('|'), 'giu');
  const correct = (text) => String(text).replace(pattern, (match, offset, input) => {
    const name = byHeard.get(match.toLowerCase());
    if (!name) return match;
    const before = input.slice(0, offset).trimEnd();
    if (!match.includes(' ')) {
      // Part of a longer name the list didn't mention ("Google Cloud"), or the
      // ordinary word: leave it.
      if (match === match.toLowerCase()) return match;
      const previous = /(\S+)$/.exec(before)?.[1] || '';
      if (/^[\p{Lu}]/u.test(previous) && !/[.!?:]$/.test(previous) && !HONORIFIC.test(before)) return match;
    }
    // "Kusto" matched to a whole "Khusro Foundation" must not double the word
    // that is already there on either side.
    const words = name.split(' ');
    const next = /^\s+([\p{L}\p{N}-]+)/u.exec(input.slice(offset + match.length))?.[1];
    if (words.length > 1 && next && same(words.at(-1), next)) words.pop();
    const last = /([\p{L}\p{N}-]+)\.?$/u.exec(before)?.[1];
    if (words.length > 1 && last && same(words[0].replace(/\.$/, ''), last)) words.shift();
    return words.join(' ');
  });
  // How many names it puts right, for the panel to say so.
  correct.count = new Set(pairs.map((p) => p.name)).size;
  return correct;
}

// --- Names the check of the asides spelled out -------------------------------
//
// The uploader doesn't always write a name down. The second look at the asides
// (aside-checker.js) knows many of them anyway, from the web or from memory. Its
// word is only taken for a spelling: the name has to be close to what was heard,
// with the same numbers, and never one the uploader spells that way.

const words = (text) => text.split(/[\s\p{Pd}]+/u).filter(Boolean);
const plainest = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// How many letters differ (Levenshtein).
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

// Said outright: a name that sounds alike.
const near = (heard, name) => distance(plainest(heard), plainest(name)) <= Math.max(heard.length, name.length) * 0.4;

// Only read out of a note: the same name with a letter wrong, and not merely its
// plural.
function letterApart(heard, name) {
  const [a, b] = [words(heard), words(name)];
  return a.length === b.length && a.every((word, i) => {
    const [x, y] = [plainest(word), plainest(b[i])];
    return x === y || (Math.min(x.length, y.length) >= 4 && x.replace(/s$/, '') !== y.replace(/s$/, '') && distance(x, y) === 1);
  });
}

/**
 * @param {Array<{heard: string, name?: string, opening?: string, plain: string[]}>} fixes
 *   `name` is the spelling the check gave, `opening` the name its note opens with,
 *   and `plain` the places where the same word means something else
 * @returns {null | ((text: string, where?: string) => string)}  with `term` for a
 *   term on its own, or null when every name is right
 */
export function respeller(fixes, { video, cues, written }) {
  const source = flat(`${video?.title || ''} \n ${video?.description || ''}`);
  const captions = flat(cues.map((cue) => cue.text).join(' '));
  const pairs = new Map();
  const add = (heard, name, plain = []) => { if (!pairs.has(heard)) pairs.set(heard, { heard, name, plain }); };
  const usable = (heard, name) => name && name.length <= MAX_NAME_CHARS && !/[[\]:<>@#]/.test(name) &&
    !same(heard, name) && digits(heard) === digits(name) && !whole(heard, 'iu').test(source);

  const parts = [];
  for (const { heard, name, opening, plain } of fixes) {
    const right = usable(heard, name) && near(heard, name) ? name
      : usable(heard, opening) && letterApart(heard, opening) ? opening : null;
    if (!right) continue;
    add(heard, right, plain);
    // "Quen 3.8 Flash" is also why "Quen" on its own is wrong.
    const [a, b] = [words(heard), words(right)];
    if (a.length > 1 && a.length === b.length) a.forEach((word, i) => { if (!same(word, b[i])) parts.push([word, b[i], heard]); });
  }
  for (const [word, right, heard] of parts) {
    // Unless it is an ordinary word as well: "Cloud" for Claude.
    const elsewhere = captions.replace(new RegExp(escaped(heard), 'giu'), ' ');
    const lower = new RegExp(`(?<![\\p{L}\\p{N}])${escaped(word.toLowerCase())}(?![\\p{L}\\p{N}])`, 'u');
    if (word.length < 4 || word === word.toLowerCase() || !usable(word, right) || lower.test(elsewhere) || lower.test(written)) continue;
    add(word, right);
  }
  if (!pairs.size) return null;

  const byHeard = new Map([...pairs.values()].map((pair) => [pair.heard.toLowerCase(), pair]));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...pairs.keys()].sort((a, b) => b.length - a.length)
    .map(escaped).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  const fix = (text, where) => String(text).replace(pattern, (match) => {
    const { heard, name, plain } = byHeard.get(match.toLowerCase());
    // "cloud" is not the name "Cloud", nor is the word where it means another thing.
    return (heard !== heard.toLowerCase() && match === match.toLowerCase()) || plain.includes(where) ? match : name;
  });
  fix.term = (term) => pairs.get(term)?.name || fix(term);
  return fix;
}
