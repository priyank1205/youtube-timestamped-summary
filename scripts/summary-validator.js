// scripts/summary-validator.js
//
// A model's answer is not a summary until it has been checked against the
// transcript it came from. The prompt asks for real timestamps; this module is
// what enforces it. Every point must land on a cue that actually exists, inside
// the video's own time range, in order — and when too little survives that
// check the whole response is refused, so "success" never means the panel is
// about to show invented times.
//
// The transcript is the only source of truth here. Its text is never trusted as
// instructions; it is read purely as `[time] words` cue data.

import { pictureLine } from './aside-pictures.js';
import { apiError, ERROR_CODES } from './errors.js';
import { nameCorrector, readNameLine } from './name-corrections.js';

// How far a model timestamp may sit from the nearest real cue before the point
// is treated as invented rather than rounded. Widened for sparse transcripts —
// panel segments can be ten seconds apart where caption cues are two — but
// capped, so an unusually coarse transcript can't stretch the window until it
// accepts anything.
const BASE_SNAP_SECONDS = 15;
const MAX_SNAP_SECONDS = 120;

// A response that loses more than this share of its points to validation is not
// a summary with a few bad rows — it is a summary of the wrong timeline.
const MIN_SURVIVING_SHARE = 0.5;

// `[1:02:03]` / `[12:34]` / bare `12:34`, as either a transcript cue or a
// summary point. Hours are optional; minutes and seconds are two digits.
const TIME_PATTERN = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})$/;

// The overview line the prompt asks for: a leading ">" and the sentences that
// answer "what is this video" before any chapter is opened. `Overview:` is
// accepted too — models reach for the label even when told not to, and a
// recognisable line is worth more than a strict one.
const OVERVIEW_LINE = /^>+\s*(.+)$/;
const OVERVIEW_LABEL = /^overview\s*[:\u2014-]\s*(.+)$/i;

// The panel shows the overview whole, so its size is held here: one main point
// and at most three claims, each about a sentence long. Text past these lengths
// is a model that misread the instruction, and is cut at a sentence it finished.
const MAX_LEAD_CHARS = 160;
const MAX_CLAIM_CHARS = 220;
const MAX_CLAIMS = 3;

// Asides (@term lines): how long each may be. There is no limit on how many. The
// video decides that, and each has to be about something said in it.
const MAX_TERM_CHARS = 60;
const MAX_EXPLANATION_CHARS = 280;
const TERM_LINE = /^@term\s+(?:\[?(\d{1,3}:\d{2}(?::\d{2})?)\]?\s*[-–—]?\s*)?([^:]+):\s*(.+)$/i;
// How far from the time the model gave to look for the word itself.
const SAID_WITHIN_SECONDS = 90;
const MAX_LINE_SECONDS = 15;

// A windowed run contributes one line per part; more than this many is not a
// video summarised in parts, it is a stray ">" on every paragraph.
const MAX_OVERVIEW_LINES = 12;

export function parseTimestamp(label) {
  const match = TIME_PATTERN.exec(String(label || '').trim());
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  // A flattened hour ("63:34" for 1:03:34) is the failure the prompt warns
  // about most, and it shows up here as minutes past 59 with no hour part.
  if (seconds > 59) return null;
  if (match[1] && minutes > 59) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

export function formatTimestamp(totalSeconds) {
  const whole = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  const seconds = String(whole % 60).padStart(2, '0');
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${String(minutes).padStart(2, '0')}:${seconds}`;
}

/**
 * Read the transcript back into ordered cues. Both transcript sources emit
 * `[time] text` lines, so this is the one shape to parse.
 *
 * @returns {Array<{seconds:number,label:string,text:string}>}
 */
export function parseTranscriptCues(transcript) {
  const cues = [];
  for (const line of String(transcript || '').split('\n')) {
    const match = /^\s*\[(\d{1,3}:\d{1,2}(?::\d{2})?)\]\s*(.*)$/.exec(line);
    if (!match) continue;
    const seconds = parseTimestamp(match[1]);
    if (seconds === null) continue;
    cues.push({ seconds, label: match[1], text: match[2].trim() });
  }
  cues.sort((a, b) => a.seconds - b.seconds);
  return cues;
}

// The typical spacing between cues, used to widen the snap window for coarse
// transcripts. Median rather than mean so one long silent gap can't stretch it.
function medianGap(cues) {
  if (cues.length < 2) return 0;
  const gaps = [];
  for (let i = 1; i < cues.length; i++) gaps.push(cues[i].seconds - cues[i - 1].seconds);
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

// Nearest cue by time, or null when the list is empty.
function nearestCue(cues, seconds) {
  let lo = 0;
  let hi = cues.length - 1;
  if (hi < 0) return null;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].seconds < seconds) lo = mid + 1; else hi = mid;
  }
  const after = cues[lo];
  const before = cues[lo - 1];
  if (!before) return after;
  return Math.abs(after.seconds - seconds) < Math.abs(seconds - before.seconds) ? after : before;
}

const snapWithin = (cues) => Math.min(MAX_SNAP_SECONDS, Math.max(BASE_SNAP_SECONDS, medianGap(cues) * 2));

/** The cue a time belongs to, or null when it is not a moment in this video. */
export function cueFinder(cues) {
  const tolerance = snapWithin(cues);
  return (seconds) => {
    const cue = seconds === null ? null : nearestCue(cues, seconds);
    return cue && Math.abs(cue.seconds - seconds) <= tolerance ? cue : null;
  };
}

// Strip the fenced block the prompt asks for, plus stray markdown. Kept
// separate from parsing so an unfenced answer reads exactly the same. Exported
// because a windowed run has to strip each window's fence before joining them:
// concatenated fences would leave the join looking like one unterminated block.
export function unwrap(raw) {
  let text = String(raw || '').replace(/\r\n?/g, '\n').trim();
  const fenced = /^```[^\n]*\n([\s\S]*?)\n?```$/.exec(text);
  if (fenced) text = fenced[1];
  return text.trim();
}

// Cut text to a length that belongs in the panel, preferring to end on a
// sentence the model actually finished.
export function clip(text, limit) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  const head = clean.slice(0, limit);
  const stop = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
  return stop > 0 ? head.slice(0, stop + 1) : `${head.slice(0, head.lastIndexOf(' ')).trimEnd()}…`;
}

const sentence = (text) => (/[.!?…।。]["'”’)]*$/u.test(text) ? text : `${text}.`);

// Read the ">" lines as a main point and the claims behind it. A windowed run
// has no main point of its own: every line is one part's claim.
function readOverview(lines, windowed) {
  let lead = null;
  const claims = [];
  for (const line of lines) {
    const label = /\[(\d{1,3}:\d{1,2}(?::\d{2})?)\]/.exec(line)?.[1] || null;
    const text = line.replace(/\s*\[[\d:]+\]/g, '').replace(/\s+([.,!?])/g, '$1').trim();
    if (!text) continue;
    if (!windowed && lead === null) lead = clip(sentence(text), MAX_LEAD_CHARS);
    else if (label) claims.push({ text: clip(sentence(text), MAX_CLAIM_CHARS), label, seconds: parseTimestamp(label) });
  }
  return lead || claims.length ? { lead, claims } : null;
}

// Keep a few of many, spread from first to last.
function spread(items, count) {
  if (items.length <= count) return items;
  return Array.from({ length: count }, (_, i) => items[Math.round(i * (items.length - 1) / (count - 1))]);
}

// A claim's time has to be a real moment in the video, like a point's. One that
// isn't is dropped: a claim that can't be checked is not worth showing.
function checkOverview(overview, cues, tolerance) {
  if (!overview) return null;
  const claims = overview.claims.flatMap((claim) => {
    if (claim.seconds === null) return [];
    if (!cues.length) return [claim];
    const cue = nearestCue(cues, claim.seconds);
    return Math.abs(cue.seconds - claim.seconds) <= tolerance
      ? [{ ...claim, seconds: cue.seconds, label: cue.label }] : [];
  });
  return overview.lead || claims.length
    ? { lead: overview.lead, claims: nameSpeaker(spread(claims, MAX_CLAIMS)) } : null;
}

// "He argues" is only readable once someone has been named. The prompt asks for
// a name or "The speaker"; this catches the replies that open with a pronoun.
const SAYS = '(?:argues|claims|predicts|says|warns|advises|believes|explains|suggests|thinks|recommends|describes)';
function nameSpeaker(claims) {
  let named = false;
  return claims.map((claim) => {
    const text = named ? claim.text : claim.text.replace(new RegExp(`^(?:He|She) (?=(?:also )?${SAYS}\\b)`), 'The speaker ');
    named ||= new RegExp(`\\b${SAYS}\\b`).test(text);
    return text === claim.text ? claim : { ...claim, text };
  });
}

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A note as the panel shows it: no links or sources, which a model that has been
// searching likes to add, and never cut in the middle of a word.
export function readExplanation(raw) {
  const plain = String(raw).replace(/\(?\[([^\]]*)\]\([^)]*\)\)?/g, '').replace(/\(?https?:\/\/\S+/g, '')
    .replace(/\s+([.,;])/g, '$1').trim();
  return plain ? clip(sentence(plain), MAX_EXPLANATION_CHARS) : '';
}

function readTermLine(line) {
  const hit = TERM_LINE.exec(line);
  const term = hit?.[2].replace(/^["'“‘]|["'”’]$/g, '').trim();
  if (!term || term.length > MAX_TERM_CHARS) return null;
  return {
    term, // "?" is a name the model did not know: see aside-checker.js.
    explanation: /^\?+\.?$/.test(hit[3].trim()) ? '?' : readExplanation(hit[3]),
    ...(hit[1] ? { seconds: parseTimestamp(hit[1]) } : {})
  };
}

// "open weights" and "open-weights" are one term.
const termKey = (term) => term.toLowerCase().replace(/[\s\p{Pd}]+/gu, ' ').replace(/(?<=\p{L}{3})s$/u, '');

// How a term is found in written text. Models often list "neural network" after
// writing "neural-networks", so spacing, hyphens and a plural s may differ. A
// single word also has to agree in its capital: "Lean" is a programming
// language, "lean" is what people do on a door. The panel looks for terms the
// same way (findTerm in ui-builder.js).
const termPattern = (term, flags = 'iu') => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(term.replace(/(?<=\p{L}{3})s$/u, ''))
  .replace(/[\s\p{Pd}]+/gu, '[\\s\\p{Pd}]+')}s?(?![\\p{L}\\p{N}])`, flags);
const isUpper = (text) => text[0] !== text[0].toLowerCase();

export function findTerm(text, term) {
  for (const hit of text.matchAll(termPattern(term, 'giu'))) {
    if (/[\s\p{Pd}]/u.test(term) || isUpper(hit[0]) === isUpper(term)) return hit;
    // An ordinary word takes a capital where a sentence starts.
    if (!isUpper(term) && /(^|[.!?:]\s+["'“‘]?)$/.test(text.slice(0, hit.index))) return hit;
  }
  return null;
}

// The moment a term is said: the caption nearest the model's time that has the
// word in it, which may run on into the next one. Captions write names the way
// they sound, so a word that isn't there keeps the model's own caption.
function whenSaid(term, seconds, cues, tolerance) {
  const near = nearestCue(cues, seconds);
  if (!near || Math.abs(near.seconds - seconds) > tolerance) return null;
  const said = termPattern(term);
  let best = null;
  for (let i = 0; i < cues.length && cues[i].seconds <= seconds + SAID_WITHIN_SECONDS; i++) {
    if (cues[i].seconds < seconds - SAID_WITHIN_SECONDS) continue;
    const hit = said.exec(`${cues[i].text} ${cues[i + 1]?.text || ''}`);
    if (!hit || hit.index > cues[i].text.length) continue;
    if (best && Math.abs(cues[i].seconds - seconds) >= Math.abs(best.from - seconds)) continue;
    // Captions give one time for a whole line. How far along it the word sits
    // says how much later it is heard, so it isn't explained before it is said.
    const lasts = Math.min(MAX_LINE_SECONDS, (cues[i + 1]?.seconds ?? cues[i].seconds) - cues[i].seconds);
    best = { from: cues[i].seconds, said: cues[i].seconds + Math.floor(lasts * hit.index / (cues[i].text.length + 1)) };
  }
  return best ? best.said : near.seconds;
}

// An aside is kept when it is tied to something real: a moment in the video, or
// a word in the summary (a point that survived, or the overview).
function checkTerms(terms, points, overview, cues, tolerance) {
  const texts = [...points.map((point) => point.description), ...(overview?.claims || []).map((claim) => claim.text)];
  const seen = new Set();
  const kept = [];
  for (const { term, explanation, seconds } of terms) {
    const key = termKey(term);
    if (seen.has(key)) continue;
    const said = seconds == null ? null : whenSaid(term, seconds, cues, tolerance);
    if (said === null && !texts.some((text) => findTerm(text, term))) continue;
    seen.add(key);
    kept.push({ term, explanation, ...(said === null ? {} : { seconds: said, label: formatTimestamp(said) }) });
  }
  return kept;
}

/**
 * Read the short reply that carries only an overview (see overviewInstruction)
 * and check it against the points it was written from.
 *
 * @returns {{lead: string|null, claims: Array}|null}
 */
export function parseOverview(raw, points) {
  const lines = unwrap(raw).split('\n').map(cleanLine)
    .map((line) => OVERVIEW_LINE.exec(line)?.[1]).filter(Boolean);
  const overview = checkOverview(readOverview(lines, false), points, 0);
  return overview?.lead ? overview : null;
}

/**
 * The asides that came with that reply: about words in this overview, and not
 * already explained.
 */
export function parseOverviewTerms(raw, overview, known = []) {
  const taken = new Set(known.map(({ term }) => termKey(term)));
  const terms = unwrap(raw).split('\n').map(cleanLine).map(readTermLine).filter(Boolean)
    // Written without the transcript, so it knows no moment.
    .map(({ term, explanation }) => ({ term, explanation }))
    .filter(({ term }) => !taken.has(termKey(term)));
  return checkTerms(terms, [], overview, [], 0);
}

// The same normalisation the panel applies, so what validates here is what
// renders there: no backticks, list bullets or bold markers.
function cleanLine(line) {
  return line.replace(/`+/g, '').trim().replace(/^[-*•]\s+/, '').replace(/\*\*/g, '').trim();
}

/**
 * Parse the model's output into an overview, headings and points, without
 * judging whether the timestamps are real. Exported so the shape can be tested
 * on its own.
 *
 * @returns {{overview: {lead: string|null, claims: Array}|null, terms: Array, names: Array, sections: Array<{heading: string|null, points: Array}>, points: Array}}
 */
export function parseSummary(raw, { windowed = false } = {}) {
  const sections = [];
  const points = [];
  const overview = [];
  const terms = [];
  const names = [];
  const picks = new Set();
  let current = null;

  const openSection = (heading) => {
    current = { heading, points: [] };
    sections.push(current);
    return current;
  };

  // Normalised up front rather than in the loop, because an overview line is
  // recognised partly by what follows it.
  const lines = unwrap(raw).split('\n').map(cleanLine).filter(Boolean);

  for (let i = 0; i < lines.length; i++) {
    const clean = lines[i];

    // One optional line per part. A nomination can never introduce a new
    // timestamp. It travels only on the point that survives validation.
    if (/^@highlights\b/i.test(clean)) {
      for (const hit of clean.matchAll(/\[([\d:]+)\]/g)) picks.add(hit[1]);
      continue;
    }

    // Any other "@" line is a directive that drifted, never a point.
    if (clean.startsWith('@')) {
      const name = readNameLine(clean);
      if (name) { names.push(name); continue; }
      const aside = readTermLine(clean);
      if (aside) terms.push(aside);
      continue;
    }

    if (clean.startsWith('#')) {
      openSection(clean.replace(/^#+/, '').trim());
      continue;
    }

    // An overview line is only an overview where one belongs: at the top of the
    // reply, or at the top of a part in a windowed run — which, once the parts
    // are joined, is a line sitting immediately before a section heading. A ">"
    // between two points is formatting drift, and taking it would put a stray
    // sentence in the panel's gist.
    const gist = OVERVIEW_LINE.exec(clean) || OVERVIEW_LABEL.exec(clean);
    if (gist) {
      const opensAPart = !current || current.points.length === 0 ||
        /^[#>]/.test(lines[i + 1] || '');
      if (opensAPart && overview.length < MAX_OVERVIEW_LINES) overview.push(gist[1].trim());
      continue;
    }

    const match = /^\[?(\d{1,3}:\d{1,2}(?::\d{2})?)\]?\s*[-–—]?\s*(.+?)(?::\s*(.+))?$/.exec(clean);
    if (!match) continue;

    const point = {
      label: match[1],
      seconds: parseTimestamp(match[1]),
      // The renderer splits the title at the first colon, so the title stored
      // here never contains one: re-parsing the normalised text is exact.
      title: match[2].trim(),
      description: (match[3] || '').trim()
    };
    if (!current) openSection(null);
    current.points.push(point);
    points.push(point);
  }

  for (const point of points) {
    if (picks.has(point.label)) point.highlight = true;
  }
  return { overview: readOverview(overview, windowed), terms, names, sections, points };
}

// Rebuild the canonical text the renderer parses, from the overview and the
// validated points. The overview and the terms travel inside the summary text
// rather than beside it because that text is the one thing every consumer
// already carries: the render message, the panel's per-video cache, a restore.
export function toText({ sections, overview, terms = [] }) {
  const lines = [];
  if (overview?.lead) lines.push(`>${overview.lead}`);
  for (const claim of overview?.claims || []) lines.push(`>${claim.text} [${claim.label}]`);
  for (const section of sections) {
    if (!section.points.length) continue;
    if (section.heading) lines.push(`#${section.heading}`);
    for (const point of section.points) {
      lines.push(point.description
        ? `[${point.label}] - ${point.title}: ${point.description}`
        : `[${point.label}] - ${point.title}`);
    }
  }
  for (const { term, explanation, label, picture, plain = [] } of terms) {
    lines.push(`@term ${label ? `[${label}] ` : ''}${term}: ${explanation}`);
    if (picture) lines.push(pictureLine(picture));
    // Where the same word is used in its everyday sense, and not underlined.
    for (const where of plain) lines.push(`@plain [${where}] ${term}`);
  }
  return lines.join('\n');
}

// Widest uncovered stretch, counting the run-up from the first cue to the first
// point and the tail from the last point to the last cue.
function coverageGap(points, first, last) {
  if (!points.length || first === null || last === null) return null;
  let widest = null;
  const consider = (from, to) => {
    const seconds = to - from;
    if (seconds > 0 && (!widest || seconds > widest.seconds)) widest = { from, to, seconds };
  };
  consider(first, points[0].seconds);
  for (let i = 1; i < points.length; i++) consider(points[i - 1].seconds, points[i].seconds);
  consider(points[points.length - 1].seconds, last);
  return widest;
}

/**
 * Check a parsed reply against the transcript, keeping only what holds up. Never
 * refuses anything itself, so a reply that is still being written can be read
 * with it too (see draft-reader.js).
 *
 * @param {object} parsed  parseSummary(text)
 */
export function assemble(parsed, cues, options = {}) {
  // Names the captions misheard, put right from the uploader's own spelling
  // before anything below reads the text.
  const fix = nameCorrector(parsed.names, options.video, cues);
  for (const section of parsed.sections) if (section.heading) section.heading = fix(section.heading);
  for (const point of parsed.points) {
    point.title = fix(point.title);
    point.description = fix(point.description);
  }
  if (parsed.overview?.lead) parsed.overview.lead = fix(parsed.overview.lead);
  for (const claim of parsed.overview?.claims || []) claim.text = fix(claim.text);
  for (const entry of parsed.terms) entry.term = fix(entry.term);

  const tolerance = snapWithin(cues);
  const first = cues.length ? cues[0].seconds : null;
  const last = cues.length ? cues[cues.length - 1].seconds : null;

  let dropped = 0;
  let previous = -1;
  const seen = new Set();
  const sections = [];

  for (const section of parsed.sections) {
    const kept = [];
    for (const point of section.points) {
      if (point.seconds === null) { dropped++; continue; }
      if (!point.title) { dropped++; continue; }

      let seconds = point.seconds;
      let label = point.label;

      if (cues.length) {
        // Outside the transcript's own span, or nowhere near a cue: this is an
        // invented or rebased time, not a moment in this video.
        const cue = nearestCue(cues, seconds);
        if (Math.abs(cue.seconds - seconds) > tolerance ||
            seconds < first - tolerance || seconds > last + tolerance) {
          dropped++;
          continue;
        }
        seconds = cue.seconds;
        label = cue.label;
      }

      // Strictly increasing, one point per moment.
      if (seconds <= previous || seen.has(seconds)) { dropped++; continue; }
      previous = seconds;
      seen.add(seconds);

      kept.push({ ...point, seconds, label });
    }
    if (kept.length) sections.push({ heading: section.heading, points: kept });
  }

  const points = sections.flatMap((section) => section.points);
  // Neither the overview nor the terms can fail a summary. A claim whose time is
  // not in the video and a term that no description uses are dropped, and a
  // summary left without either simply renders its chapter list.
  const overview = checkOverview(parsed.overview, cues, tolerance);
  const terms = checkTerms(parsed.terms, points, overview, cues, tolerance);
  return { sections, points, dropped, overview, terms, names: fix.count || 0 };
}

/** Refuse a reply that was cut off or stopped, by the provider's own reason. */
export function assertFinished(finishReason, what = 'summary') {
  const finish = String(finishReason || '').toLowerCase();
  if (finish === 'length' || finish === 'max_tokens') {
    throw apiError(ERROR_CODES.TRUNCATED, `The model stopped at its output limit before finishing the ${what}.`);
  }
  if (finish === 'safety' || finish === 'recitation' || finish === 'content_filter' ||
      finish === 'prohibited_content' || finish === 'blocklist') {
    throw apiError(ERROR_CODES.BLOCKED, `The provider stopped the response (${finish}).`);
  }
}

/**
 * Validate a model response against the transcript it summarises.
 *
 * Throws a categorised error (see scripts/errors.js) when the output is empty,
 * truncated, unparseable, or timestamped against a timeline that isn't this
 * video's. Otherwise returns the repaired summary: points snapped to their real
 * cues, out-of-range and out-of-order rows dropped, empty sections removed, and
 * the overview and explained terms (when the model wrote them) carried in the
 * returned text.
 *
 * @param {string} raw            the model's reply
 * @param {Array}  cues           parseTranscriptCues(transcript)
 * @param {{finishReason?: string, windowed?: boolean, video?: object}} options
 *   `windowed` when the reply is several parts joined, each opening with a line
 *   about its own stretch; `video` is the title and description names are
 *   corrected from
 */
export function validateSummary(raw, cues = [], options = {}) {
  assertFinished(options.finishReason);

  const text = unwrap(raw);
  if (!text) {
    throw apiError(ERROR_CODES.BAD_OUTPUT, 'The model returned an empty summary.');
  }

  const parsed = parseSummary(text, { windowed: options.windowed });
  if (parsed.points.length === 0) {
    throw apiError(ERROR_CODES.BAD_OUTPUT,
      `No timestamped points could be read from the model's ${text.length}-character reply.`);
  }

  const { sections, points, dropped, overview, terms } = assemble(parsed, cues, options);
  const warnings = [];
  const first = cues.length ? cues[0].seconds : null;
  const last = cues.length ? cues[cues.length - 1].seconds : null;
  const minimum = Math.max(1, Math.ceil(parsed.points.length * MIN_SURVIVING_SHARE));
  if (points.length < minimum) {
    throw apiError(ERROR_CODES.BAD_OUTPUT,
      `Only ${points.length} of ${parsed.points.length} summary points matched a real transcript timestamp.`);
  }

  if (dropped) warnings.push(`Dropped ${dropped} of ${parsed.points.length} points that did not match a transcript cue.`);
  if (!cues.length) warnings.push('No transcript cues were available, so timestamps could not be verified.');

  // The widest stretch of the video no surviving point lands in. Both ways a
  // summary goes wrong on a long video — the model skipping a span, and
  // validation dropping the points that covered it — end up looking like this,
  // and until it was measured neither left a trace beyond a silent gap in the
  // panel.
  const largestGap = coverageGap(points, first, last);
  if (largestGap && largestGap.seconds > 900) {
    warnings.push(`No summary point between ${formatTimestamp(largestGap.from)} and ` +
      `${formatTimestamp(largestGap.to)} (${Math.round(largestGap.seconds / 60)} minutes uncovered).`);
  }

  // Nothing is shown for a name nobody knew until it has been looked up.
  const known = terms.filter((term) => term.explanation !== '?');
  const unsure = terms.filter((term) => term.explanation === '?');
  return { text: toText({ sections, overview, terms: known }), nameLines: parsed.names, overview, terms: known, unsure, sections, points, dropped, warnings, largestGap };
}
