// scripts/takeaways-writer.js
//
// The takeaways of a video: what it adds up to, gathered from wherever it is said.
// The summary follows the clock, these follow the ideas.
//
// A short list is only worth having if nothing important fell out of it, and asked
// for one in a single request, a model forgets most of a long video. So:
//
//   find     every idea, from about 20 minutes of transcript at a time
//   write    those ideas down to a few takeaways, shown as they are written
//   check    which ideas can't be learned from them, and what they add of their own
//   mend     put the missing ones in and take the additions out
//
// The panel has the takeaways after "write". The check runs on behind them, and a
// check that fails changes nothing.
//
// Times are never the model's: a takeaway points to numbered ideas, and each idea
// was matched to a caption when it was found.

import { apiError, ERROR_CODES } from './errors.js';
import { nameCorrector, respeller } from './name-corrections.js';
import { clip, cueFinder, parseTimestamp, unwrap } from './summary-validator.js';
import { planWindows } from './transcript-windows.js';
import { CHECK_PROMPT, FIND_PROMPT, FIX_PROMPT, WRITE_PROMPT } from './takeaways-prompts.js';

// Longer parts find fewer ideas: 22 in two and a half hours read at once, 121 when
// the same video was read in eight parts.
const PARTS = { targetMinutes: 20, thresholdMinutes: 25 };
const MAX_POINTS = 7;
const MAX_QUESTIONS = 3;
const LIMITS = { lead: 180, about: 400, idea: 160, why: 600, point: 320, use: 300, group: 40, detail: 400 };

// --- Reading the replies -----------------------------------------------------

// Text as the panel shows it. The prompt asks for no dashes, and models use them
// anyway: "3–5" is a range, any other one stands where a comma would do.
function plain(text, limit) {
  return clip(String(text || '').replace(/\*\*|`+/g, '')
    .replace(/(\d)\s?[–—]\s?(?=\d)/g, '$1 to ')
    .replace(/\s*[–—]+\s*|\s+-{1,2}\s+/g, ', ')
    .replace(/^[,\s]+|[,\s]+$/g, ''), limit);
}
const lines = (text) => unwrap(text).split('\n').map((line) => line.replace(/^\s*(?:[-*•]\s+)?/, '').replace(/\*\*/g, '').trim()).filter(Boolean);
const numbers = (text) => (String(text).match(/\d+/g) || []).map(Number);

const IDEA_LINE = /^\[?(\d{1,3}:\d{1,2}(?::\d{2})?)\]?\s*[|:,-]?\s*\(?([123])\)?\s*[|:]\s*(.+)$/;

/** The ideas in one part's reply, each on a caption of that part. */
export function readIdeas(text, findCue, { from = -Infinity, to = Infinity } = {}) {
  return lines(text).flatMap((line) => {
    const hit = IDEA_LINE.exec(line);
    const cue = hit && findCue(parseTimestamp(hit[1]));
    if (!cue || cue.seconds < from - 1 || cue.seconds > to + 1) return [];
    const [idea, ...detail] = hit[3].split(/\s*\|\s*/);
    return idea ? [{ seconds: cue.seconds, label: cue.label, weight: Number(hit[2]), idea: plain(idea, 300), detail: plain(detail.join(' '), LIMITS.detail) }] : [];
  });
}

// A line of the format handed back unfilled, brackets and all.
const UNFILLED = /^\W*(?:why:|do:|\[\d+\])?\s*<[^>]*>\s*$/i;
const POINT_LINE = /^\[\s*(\d[\d,\s]*)\]\s*(.+)$/;
const FIELD_LINE = /^(why|do|covers|from)\s*:\s*(.*)$/i;

function readPoint(line, ideas) {
  const hit = POINT_LINE.exec(line);
  const idea = hit && numbers(hit[1])[0];
  return ideas[idea - 1] ? { idea, text: plain(hit[2].replace(/^(?:\[\d+\]\s*)+/, ''), LIMITS.point) } : null;
}

/** A reply, or as much of one as is written, as takeaways. */
export function readTakeaways(text, ideas) {
  const made = { lead: '', about: '', items: [], questions: [] };
  const real = (list) => numbers(list).filter((n) => ideas[n - 1]);
  let group = '';
  let open = null;
  for (const line of lines(text)) {
    if (UNFILLED.test(line)) continue;
    const field = FIELD_LINE.exec(line);
    if (line.startsWith('>>')) made.about = plain(`${made.about} ${line.replace(/^>+\s*/, '')}`, LIMITS.about);
    else if (line.startsWith('>')) {
      const said = line.replace(/^>\s*/, '');
      if (made.lead) made.about = plain(`${made.about} ${said}`, LIMITS.about);
      else made.lead = plain(said, LIMITS.lead);
    } else if (line.startsWith('#')) { group = plain(line.replace(/^#+\s*/, ''), LIMITS.group); open = null; }
    else if (line.startsWith('=')) {
      open = { group, idea: plain(line.replace(/^=+\s*/, ''), LIMITS.idea), why: '', points: [], use: '', covers: [] };
      if (open.idea) made.items.push(open);
    } else if (/^\?/.test(line)) {
      open = { idea: plain(line.replace(/^\?+\s*/, ''), LIMITS.idea), why: '', from: [], asks: true };
      if (open.idea && made.questions.length < MAX_QUESTIONS) made.questions.push(open);
    } else if (field && open) {
      const [, name, value] = field;
      if (/why/i.test(name)) open.why = plain(value, LIMITS.why);
      else if (/from/i.test(name)) { if (open.asks) open.from = real(value).slice(0, 3); }
      else if (open.asks) continue;
      else if (/do/i.test(name)) open.use = /^(?:none|n\/a|-)?\.?$/i.test(value.trim()) ? '' : plain(value, LIMITS.use);
      else open.covers = real(value);
    } else if (open && !open.asks) {
      const point = readPoint(line, ideas);
      if (point && open.points.length < MAX_POINTS) open.points.push(point);
    }
  }
  return made;
}

/** What the check said: ideas that can't be learned, and lines that add something. */
export function readCheck(text, ideas) {
  const missing = new Set();
  const added = new Map();
  for (const line of lines(text)) {
    const extra = /^(L|T\d+)(?:\.(\d+)|\s+(why|do|about))?\s*[:,]?\s*added\b\W*(.*)$/i.exec(line);
    // "added: no addition", from a model that writes a line for everything.
    if (extra && /\b(?:no additions?|nothing (?:is |was )?(?:else|extra|new|added))\b/i.test(extra[4])) continue;
    if (extra) {
      added.set(`${extra[1].toUpperCase()}${extra[2] ? `.${extra[2]}` : extra[3] ? ` ${extra[3].toLowerCase()}` : ''}`, plain(extra[4], 200));
      continue;
    }
    const verdict = /^\[?(\d+)\]?\s*[.:)-]?\s*(in|part|out)\b/i.exec(line);
    if (verdict && !/in/i.test(verdict[2]) && ideas[verdict[1] - 1]) missing.add(Number(verdict[1]));
  }
  return { missing, added };
}

// --- The takeaways as text for the model -------------------------------------

const listIdeas = (ideas, only) => ideas.map((it, i) => ({ ...it, n: i + 1 })).filter(({ n }) => !only || only.has(n))
  .map(({ n, weight, label, idea, detail }) => `${n}. (${weight}) [${label}] ${idea} ${detail}`.trim()).join('\n');

const listTakeaways = ({ lead, about, items }) => [`L = ${lead}`, `L about: ${about}`, ...items.flatMap((item, i) => [
  `\nT${i + 1} = ${item.idea}   (in the group ${item.group})`,
  `T${i + 1} why: ${item.why}`,
  ...item.points.map((point, k) => `T${i + 1}.${k + 1} [${point.idea}] ${point.text}`),
  ...(item.use ? [`T${i + 1} do: ${item.use}`] : [])
])].join('\n');

// The uploader's words, for spelling names. JSON keeps them on their own line.
const aboutVideo = (video, minutes) => [
  `About the video: ${JSON.stringify({ title: video?.title || '', description: String(video?.description || '').slice(0, 1500) })}`,
  ...(minutes ? [`It runs ${Math.max(1, Math.round(minutes))} minutes.`] : [])
].join('\n');

// How many takeaways a video of this length holds. The check may add one or two.
function howMany(minutes) {
  const [lo, hi] = minutes <= 6 ? [2, 5] : minutes <= 18 ? [4, 7] : minutes <= 40 ? [6, 9] : minutes <= 90 ? [7, 10] : minutes <= 200 ? [9, 12] : [11, 15];
  return `Write ${lo} to ${hi} takeaways, and never more than ${hi}. When there would be more, two of them belong together.`;
}

// --- Mending -----------------------------------------------------------------

/**
 * Apply the changes a mending reply asks for. `added` are the lines the check found
 * something in that the video never said. One that wasn't rewritten is taken out,
 * and a takeaway goes with its headline.
 */
export function mend(made, text, ideas, added = new Map()) {
  const next = { ...made, items: made.items.map((item) => ({ ...item, points: item.points.map((p) => ({ ...p })) })) };
  const rewritten = new Set();
  const loose = [];
  for (const line of lines(text)) {
    const main = /^L\s*(?:=|(about)\s*:)\s*(.+)$/i.exec(line);
    const hit = /^T(\d+)(?:\.(\d+))?\s*(.*)$/i.exec(line);
    if (main) {
      next[main[1] ? 'about' : 'lead'] = plain(main[2], main[1] ? LIMITS.about : LIMITS.lead);
      continue;
    }
    const item = hit && next.items[hit[1] - 1];
    if (!item) { if (!hit) loose.push(line); continue; }
    const [, t, k, rest] = hit;
    const mark = `T${t}${k ? `.${k}` : ''}`;
    if (k) {
      const old = item.points[k - 1];
      if (/^remove\b/i.test(rest)) { if (old) old.gone = true; continue; }
      // "T3.6 [9]" under a takeaway with five specifics is how a model adds a sixth.
      if (!old) { const extra = readPoint(rest, ideas); if (extra) item.points.push(extra); continue; }
      const point = readPoint(rest, ideas) || { idea: old.idea, text: plain(rest.replace(/^\s*[=:]\s*/, ''), LIMITS.point) };
      if (point.text) { Object.assign(old, point); rewritten.add(mark); }
      continue;
    }
    const field = /^(=|why\s*:|do\s*:)\s*(.*)$/i.exec(rest);
    if (field) {
      const name = field[1][0] === '=' ? 'idea' : /^w/i.test(field[1]) ? 'why' : 'use';
      const said = plain(field[2], LIMITS[name]);
      if (said || name === 'use') item[name] = said;
      if (said) rewritten.add(name === 'idea' ? mark : `${mark} ${name === 'why' ? 'why' : 'do'}`);
      continue;
    }
    const point = readPoint(rest, ideas);
    if (point) item.points.push(point);
  }

  for (const mark of added.keys()) {
    if (rewritten.has(mark)) continue;
    const [, t, k, name] = /^T(\d+)(?:\.(\d+)|\s+(why|do))?$/.exec(mark) || [];
    const item = next.items[t - 1];
    if (!item) continue;
    if (k) { if (item.points[k - 1]) item.points[k - 1].gone = true; }
    else if (name) item[name === 'why' ? 'why' : 'use'] = '';
    else item.gone = true;
  }

  const fresh = readTakeaways(loose.join('\n'), ideas).items.filter((item) => item.points.length);
  const said = new Set();
  next.items = [...next.items, ...fresh].map((item) => ({
    ...item,
    points: item.points.filter((p) => !p.gone && !said.has(p.text.toLowerCase()) && said.add(p.text.toLowerCase())).slice(0, MAX_POINTS)
  }));
  // Marks count from the front, so what is gone leaves only now. Each keeps its id.
  return next;
}

// --- What the panel gets -----------------------------------------------------

function forPanel(made, ideas, fix, extra = {}) {
  const at = (n) => ({ seconds: ideas[n - 1].seconds });
  const groups = new Map();
  made.items.forEach((item, id) => {
    if (item.gone) return;
    const key = item.group.toLowerCase();
    if (!groups.has(key)) groups.set(key, { name: fix(item.group), items: [] });
    groups.get(key).items.push({
      id, idea: fix(item.idea), why: fix(item.why), use: fix(item.use),
      points: item.points.map((p) => ({ text: fix(p.text), ...at(p.idea) }))
    });
  });
  return {
    lead: fix(made.lead), about: fix(made.about), groups: [...groups.values()],
    questions: made.questions.map((q) => ({ idea: fix(q.idea), why: fix(q.why), times: q.from.map(at) })),
    found: ideas.length, ...extra
  };
}

// Names the captions misheard, put right the way they were in the summary.
function speller({ nameLines, fixes, video, cues, written }) {
  const first = nameCorrector(nameLines || [], video, cues);
  const second = fixes?.length ? respeller(fixes, { video, cues, written: written || '' }) : null;
  return (text) => (second ? second(first(text || '')) : first(text || ''));
}

async function inParallel(tasks, width) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, tasks.length) }, async () => {
    while (next < tasks.length) {
      // One that failed for good stops the rest from starting.
      try { await tasks[next++](); } catch (err) { next = tasks.length; throw err; }
    }
  }));
}

// --- The whole of it ---------------------------------------------------------

/**
 * @param {object} source  { transcript, cues, video, nameLines, fixes, written }
 * @param {(request: {instruction: string, input: string, label: string, read: (text: string) => any,
 *   onText?: (text: string) => void}) => Promise<any>} ask  one request to whichever AI can
 *   answer it. `read` throws on a reply that can't be used
 * @param {(phase: 'finding'|'writing'|'written', data: object) => void} report
 * @param {{concurrency?: number, kept?: {get: Function, set: Function, clear: Function}}} options
 *   `kept` holds what a failed run had already found
 * @returns {Promise<object>} the finished takeaways, as the panel draws them
 */
export async function writeTakeaways(source, ask, report, { concurrency = 4, kept } = {}) {
  const { transcript, cues, video } = source;
  const seconds = cues.length ? cues[cues.length - 1].seconds : 0;
  const minutes = seconds / 60;
  const findCue = cueFinder(cues);
  const fix = speller(source);
  const planned = planWindows(transcript, cues, PARTS);
  const parts = planned.length ? planned : [{ index: 1, count: 1, transcript }];

  const found = parts.map(() => []);
  const seen = () => found.flat().map(({ seconds, weight }) => ({ seconds, weight }));
  let done = 0;
  report('finding', { done, parts: parts.length, seconds, ideas: [] });
  await inParallel(parts.map((part, i) => async () => {
    const read = (text) => {
      const ideas = readIdeas(text, findCue, { from: part.startSeconds, to: part.endSeconds });
      if (!ideas.length) throw apiError(ERROR_CODES.BAD_OUTPUT, `No idea with a real time could be read from part ${part.index}.`);
      return ideas;
    };
    let text = await kept?.get(part);
    if (!text) {
      const reply = await ask({
        instruction: FIND_PROMPT, label: `Ideas, part ${part.index}/${part.count}`,
        input: [aboutVideo(video), ...(parts.length > 1 ? [`Part ${part.index} of ${part.count}`] : []), `\nTranscript:\n${part.transcript}`].join('\n'),
        read: (raw) => ({ raw, ideas: read(raw) }),
        // The map fills up while a part is still being read.
        onText: (soFar) => {
          const whole = soFar.slice(0, soFar.lastIndexOf('\n') + 1);
          const now = readIdeas(whole, findCue, { from: part.startSeconds, to: part.endSeconds });
          if (now.length <= found[i].length) return;
          found[i] = now;
          report('finding', { done, parts: parts.length, seconds, ideas: seen() });
        }
      });
      text = reply.raw;
      await kept?.set(part, text);
    }
    found[i] = read(text);
    done++;
    report('finding', { done, parts: parts.length, seconds, ideas: seen() });
  }), concurrency);

  // Respelled here, so the writer meets every name the right way round.
  const ideas = found.flat().sort((a, b) => a.seconds - b.seconds)
    .map((it) => ({ ...it, idea: fix(it.idea), detail: fix(it.detail) }));
  console.log(`Takeaways: ${ideas.length} ideas found in ${parts.length} part(s), ${ideas.filter((it) => it.weight === 3).length} of them big`);
  report('writing', { seconds, ideas: seen(), draft: null });

  const material = `${aboutVideo(video, minutes)}\n\nIdeas found:\n${listIdeas(ideas)}`;
  const made = await ask({
    instruction: WRITE_PROMPT, label: 'Takeaways', input: `${material}\n\n${howMany(minutes)}`,
    read: (text) => {
      const reply = readTakeaways(text, ideas);
      reply.items = reply.items.filter((item) => item.points.length || item.why);
      if (!reply.lead || !reply.items.length) throw apiError(ERROR_CODES.BAD_OUTPUT, 'No takeaways could be read from the reply.');
      return reply;
    },
    onText: (soFar) => {
      const draft = readTakeaways(soFar.slice(0, soFar.lastIndexOf('\n') + 1), ideas);
      if (draft.lead) report('writing', { seconds, ideas: seen(), draft: forPanel(draft, ideas, fix) });
    }
  });
  await kept?.clear();
  report('written', forPanel(made, ideas, fix, { checking: true }));

  try {
    // Details are left out of the check: only what matters has to be there.
    const heavy = new Set(ideas.flatMap((it, i) => (it.weight >= 2 ? [i + 1] : [])));
    const { missing, added } = await ask({
      instruction: CHECK_PROMPT, label: 'Takeaways check',
      input: `Ideas:\n${listIdeas(ideas, heavy)}\n\nIdeas of less weight, only to know what was said. Write no line for these:\n${listIdeas(ideas, new Set(ideas.flatMap((it, i) => (heavy.has(i + 1) ? [] : [i + 1]))))}\n\nTakeaways:\n${listTakeaways(made)}`,
      read: (text) => {
        if (!/\b(?:in|part|out)\b/i.test(text)) throw apiError(ERROR_CODES.BAD_OUTPUT, 'The check gave no verdicts.');
        return readCheck(text, ideas);
      }
    });
    console.log(`Takeaways check: ${missing.size} of ${heavy.size} ideas missing or thin, ${added.size} lines added something`);
    if (!missing.size && !added.size) return forPanel(made, ideas, fix, { checked: true });
    const wrong = [...added].map(([mark, what]) => `${mark}: ${what}`).join('\n');
    const mended = await ask({
      instruction: FIX_PROMPT, label: 'Takeaways mending',
      input: `${material}\n\nThe takeaways:\n${listTakeaways(made)}\n\nIdeas a reader could not learn from them:\n${listIdeas(ideas, missing) || 'none'}\n\nLines that add something nobody said:\n${wrong || 'none'}`,
      read: (text) => mend(made, text, ideas, added)
    });
    // A check that would leave nothing has misread the takeaways, not judged them.
    const left = mended.items.filter((item) => !item.gone).length;
    return left >= made.items.length / 2 ? forPanel(mended, ideas, fix, { checked: true }) : forPanel(made, ideas, fix);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    console.warn('Takeaways not checked:', err?.message);
    return forPanel(made, ideas, fix);
  }
}
