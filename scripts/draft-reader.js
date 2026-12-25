// scripts/draft-reader.js
//
// Reads a summary while it is still being written, so the panel can show each
// point as it lands. A draft goes through the same check as the finished reply
// (see assemble in summary-validator.js): a point whose time is not in the
// captions is never shown, and misheard names are already put right.
//
// Only whole lines are read. The last one is still being typed.
import { startAtTheStart } from './opening.js';
import { assemble, parseSummary } from './summary-validator.js';

/** How many bars the panel's picture of the video has (LIVE_SLOTS there). */
export const SHAPE_SLOTS = 72;

/**
 * How much is said in each stretch of the video, 0 to 1, for the strip.
 * @param {Array} cues  parseTranscriptCues(transcript)
 */
export function transcriptShape(cues) {
  const shape = new Array(SHAPE_SLOTS).fill(0);
  const end = cues.at(-1)?.seconds || 0;
  let words = 0;
  if (!end) return { shape, words, duration: 0 };
  cues.forEach((cue, i) => {
    const said = cue.text.split(/\s+/).filter(Boolean).length;
    words += said;
    // A caption's words belong to all the time until the next one. Laid only on
    // its first second, a short video would be drawn as mostly silence.
    const from = cue.seconds / end * SHAPE_SLOTS;
    const to = Math.max(from + 0.01, (cues[i + 1]?.seconds ?? end) / end * SHAPE_SLOTS);
    for (let slot = Math.floor(from); slot < Math.min(SHAPE_SLOTS, Math.ceil(to)); slot++) {
      shape[slot] += said * (Math.min(to, slot + 1) - Math.max(from, slot)) / (to - from);
    }
  });
  // People talk at a fairly even pace, so the differences are drawn between the
  // quiet and the busy ends of this video. A silent stretch stays at the floor.
  const spoken = shape.filter((n) => n > 0).sort((a, b) => a - b);
  const low = spoken[Math.floor(spoken.length * 0.05)] * 0.8;
  const high = spoken[Math.floor(spoken.length * 0.97)] ?? spoken.at(-1);
  return {
    shape: shape.map((n) => Math.round(100 * Math.max(0, Math.min(1, (n - low) / (high - low || 1)))) / 100),
    words, duration: end
  };
}

/**
 * @param {{cues: Array, video?: object, parts?: number}} options  `parts` is how
 *   many requests a long video is written in, 0 or 1 for a single one
 */
export function createDraft({ cues, video, parts = 0 }) {
  const texts = new Array(Math.max(1, parts)).fill('');
  const whole = new Array(texts.length).fill(false);

  return {
    /** The reply so far. `finished` when no more of this part is coming. */
    write(index, text, finished = false) {
      texts[index] = finished ? text : text.slice(0, text.lastIndexOf('\n') + 1);
      whole[index] = finished;
    },

    /** What can be shown now, whole each time so that a lost message is no loss. */
    read() {
      const options = { video, windowed: parts > 1 };
      const check = (text) => assemble(parseSummary(text, options), cues, options);
      const brief = ({ label, seconds, title }) => ({ label, seconds, title });
      // The list runs in video order, so it can only show what has nothing
      // missing before it: the finished parts from the start, and the next.
      const reach = whole.indexOf(false);
      const ready = check(texts.slice(0, reach === -1 ? texts.length : reach + 1).join('\n'));
      startAtTheStart(ready, cues);
      const draft = {
        sections: ready.sections.map((s) => ({ heading: s.heading, points: s.points.map(brief) })),
        names: ready.names
      };
      if (parts > 1) {
        draft.parts = parts;
        draft.hits = check(texts.join('\n')).points.map(brief);
      } else if (ready.overview?.lead) {
        draft.lead = ready.overview.lead;
        // A claim could still be followed by another until the list begins.
        if (/^\s*(#|\[\d)/m.test(texts[0])) {
          draft.claims = ready.overview.claims.map(({ text, seconds }) => ({ text, seconds }));
        }
      }
      return draft;
    }
  };
}
