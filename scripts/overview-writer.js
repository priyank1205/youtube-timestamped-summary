// scripts/overview-writer.js
//
// A video summarised in parts still needs one main point, and no part saw the
// whole of it. So the overview is asked for once more, over the finished points
// rather than the transcript: a small request that takes a few seconds.
//
// Never worth failing or holding up a finished summary for. Without it, the
// panel shows the claims the parts wrote about their own stretches.
import { overviewInstruction } from './constants.js';
import { parseOverview, parseOverviewTerms, toText } from './summary-validator.js';

export const OVERVIEW_TIMEOUT_MS = 45000;

/**
 * @param {object} summary  what validateSummary returned
 * @param {(instruction: string, points: string) => Promise<{text: string}>} ask
 */
export async function addOverview(summary, ask) {
  try {
    const reply = await ask(overviewInstruction(), toText({ sections: summary.sections }));
    const overview = parseOverview(reply?.text ?? reply, summary.points);
    if (!overview) throw new Error('The reply had no main point.');
    summary.overview = overview;
    summary.terms = [...summary.terms || [], ...parseOverviewTerms(reply?.text ?? reply, overview, [...summary.terms || [], ...summary.unsure || []])];
    summary.text = toText(summary);
  } catch (err) {
    console.warn('Overview not written:', err?.message);
  }
  return summary;
}
