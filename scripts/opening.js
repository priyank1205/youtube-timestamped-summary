// scripts/opening.js
//
// A summary covers the video from its first spoken line. Models like to skip an
// opening they find thin, and a list that starts at 2:47 looks broken: nobody can
// tell whether nothing happened or something was lost.
//
// A first point a few seconds in is about the opening already, so it simply
// starts where the video does. When more than that is missing, the missing part
// is asked for on its own: a small request, only made when it is needed.
//
// Never worth failing a finished summary for.
import { densityFor, openingInstruction } from './constants.js';
import { assemble, parseSummary, toText } from './summary-validator.js';

export const OPENING_TIMEOUT_MS = 45000;
const NEAR_SECONDS = 30;

/**
 * Let the first point start with the first caption when it is only seconds away.
 * `from` keeps the moment itself, for the short version to play.
 */
export function startAtTheStart({ sections }, cues) {
  const point = sections[0]?.points[0];
  if (!point || !cues.length) return false;
  const gap = point.seconds - cues[0].seconds;
  if (gap <= 0 || gap > NEAR_SECONDS) return false;
  Object.assign(point, { from: point.seconds, seconds: cues[0].seconds, label: cues[0].label });
  return true;
}

/**
 * @param {object} summary  what validateSummary returned
 * @param {Array} cues      parseTranscriptCues(transcript)
 * @param {(instruction: string, transcript: string) => Promise<{text: string, finishReason?: string}>} ask
 */
export async function coverOpening(summary, cues, ask, { length, video } = {}) {
  const first = summary.points[0];
  if (!first || !cues.length) return summary;
  if (startAtTheStart(summary, cues)) {
    summary.text = toText(summary);
    return summary;
  }
  const missing = cues.filter((cue) => cue.seconds < first.seconds);
  if (!missing.length) return summary;

  try {
    const minutes = (first.seconds - cues[0].seconds) / 60;
    const count = minutes < 5 ? 1 : densityFor(length, minutes).target;
    const reply = await ask(openingInstruction({ count, length, next: first, video }),
      missing.map((cue) => `[${cue.label}] ${cue.text}`).join('\n'));
    if (/^(length|max_tokens)$/i.test(reply?.finishReason || '')) throw new Error('The reply was cut off.');
    const { sections } = assemble(parseSummary(reply?.text ?? reply), missing, { video });
    const points = sections.flatMap((section) => section.points).slice(0, count === 1 ? 1 : undefined);
    if (!points.length) throw new Error('The reply had no point.');
    // It was asked about nothing but the opening, so that is where it starts.
    Object.assign(points[0], { seconds: cues[0].seconds, label: cues[0].label });

    for (const point of points) point.opening = true;

    const heading = points.length > 2 && sections.find((section) => section.heading)?.heading;
    if (heading) summary.sections.unshift({ heading, points });
    else summary.sections[0].points.unshift(...points);
    summary.points = summary.sections.flatMap((section) => section.points);
    if (summary.largestGap?.from === cues[0].seconds) summary.largestGap = null;
    summary.text = toText(summary);
  } catch (err) {
    console.warn('Opening not summarized:', err?.message);
  }
  return summary;
}
