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
