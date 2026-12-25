// The short version: play the summary's best moments and skip the rest. Built
// from the validated outline, with no extra request. Only clip ranges and titles
// cross into the panel. The transcript stays in the generation pipeline.

const MAX_CLIP = 120;
const CUTS = [
  { minutes: 0.5, count: 2 },
  { minutes: 1, count: 2 },
  { minutes: 2, count: 3 },
  { minutes: 5, count: 6 },
  { minutes: 8, count: 8 },
  { minutes: 15, count: 12 }
];

// Don't run through another point or a long break in speech. An end time is
// the START of the next caption, preferably just after a complete sentence.
function candidatesFor(sections, cues, minClip) {
  const candidates = [];
  const indices = new Map(cues.map((cue, i) => [cue.seconds, i]));
  const rows = sections.flatMap((section, index) =>
    section.points.map(point => ({ ...point, section: index })));
  rows.forEach(({ seconds, from, opening, title, section, highlight }, i) => {
    // An opening the model had skipped is in the list to be complete, not
    // because it is worth watching (see opening.js).
    if (opening) return;
    const start = from ?? seconds;
    const first = indices.get(start);
    if (first === undefined) return;
    const limit = Math.min(start + MAX_CLIP, rows[i + 1]?.seconds ?? Infinity);
    const ends = [];
    for (let j = first + 1; j < cues.length && cues[j].seconds <= limit; j++) {
      const end = cues[j].seconds;
      const previous = cues[j - 1];
      if (end - previous.seconds > 15) break;
      if (end - start < minClip) continue;
      const sentence = /[.!?。！？।…]["'”’)]*$/u.test(previous.text);
      ends.push({ end, sentence });
    }
    if (ends.length) {
      candidates.push({ start, ...(from === undefined ? {} : { row: seconds }), title, section, highlight, ends, capacity: ends.at(-1).end - start });
    }
  });
  return candidates;
}

// Pick strong clips first, rewarding new chapters and distance from earlier
// picks. This also spreads the selection if a provider omits its nominations.
function choose(candidates, count, budget, duration, minClip) {
  const selected = [];
  const sections = new Set();
  let capacity = 0;
  while (selected.length < candidates.length && selected.length < Math.floor(budget / minClip)) {
    let best = null, bestScore = -1;
    for (const point of candidates) {
      if (selected.includes(point)) continue;
      let distance = duration;
      for (const other of selected) distance = Math.min(distance, Math.abs(other.start - point.start));
      const score = (point.highlight ? 2 : 0) + (sections.has(point.section) ? 0 : 1) +
        Math.min(1, point.capacity / (budget / count)) + Math.min(1, distance * count / duration);
      if (score > bestScore) {
        best = point;
        bestScore = score;
      }
    }
    selected.push(best);
    sections.add(best.section);
    capacity += best.capacity;
    if (selected.length >= count && capacity >= budget) break;
  }
  return selected;
}

function fitClips(selected, budget) {
  // Allocate short passages first. Longer ones can take up the spare time.
  selected.sort((a, b) => a.capacity - b.capacity);
  let remaining = budget;
  let reserved = selected.reduce((sum, p) => sum + p.ends[0].end - p.start, 0);
  const clips = [];
  for (const [i, point] of selected.entries()) {
    const { start, row, title, ends } = point;
    const minimum = ends[0].end - start;
    reserved -= minimum;
    const share = Math.max(minimum, Math.floor(remaining / (selected.length - i)));
    const limit = start + Math.min(remaining - reserved, share);
    const last = ends.findLast(cue => cue.end <= limit);
    if (!last) continue;
    const boundary = ends.findLast(cue => cue.sentence && cue.end <= limit && cue.end >= last.end - 6);
    const end = (boundary || last).end;
    // `row` when the point is listed under an earlier time than it plays from.
    clips.push({ start, end, title, ...(row === undefined ? {} : { row }) });
    remaining -= end - start;
  }
  return clips.sort((a, b) => a.start - b.start);
}

export function planHighlights(summary, cues) {
  if (!cues.length) return [];
  const duration = cues.at(-1).seconds - cues[0].seconds;
  // Never longer than half the video, and never more than a few to choose from.
  const fits = CUTS.filter(cut => cut.minutes * 60 <= Math.floor(duration / 2));
  const cuts = fits.slice(fits.at(-1)?.minutes === 15 ? -4 : -3);
  if (!cuts.length) return [];
  const candidates = new Map();
  const plans = [];
  for (const { minutes, count } of cuts) {
    const budget = minutes * 60;
    // Two 15s minima would leave no room for a natural break in a 30s cut.
    const minClip = minutes <= 1 ? 7 : 15;
    if (!candidates.has(minClip)) candidates.set(minClip, candidatesFor(summary.sections, cues, minClip));
    const selected = choose(candidates.get(minClip), count, budget, duration, minClip);
    const clips = fitClips(selected, budget);
    const total = clips.reduce((sum, c) => sum + c.end - c.start, 0);
    // Don't offer a long cut on a sparse outline that can only fill a short one.
    if (clips.length >= 2 && total >= budget * 0.75) plans.push({ minutes, clips, total });
  }
  // Prefer about a quarter of a short video, keeping the usual five-minute
  // default for long videos. Only recommend a cut that survived fitting.
  if (plans.length) {
    const target = Math.min(300, duration / 4);
    const distance = plan => Math.abs(plan.minutes * 60 - target);
    const best = plans.reduce((a, b) => distance(b) < distance(a) ? b : a);
    best.recommended = true;
  }
  return plans;
}
