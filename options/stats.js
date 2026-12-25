// options/stats.js
//
// What has been counted, in words. The worker adds these up after each summary
// (recordSummaryStat in background/service-worker.js): totals only, and never
// which videos they were.

const ROUND = [25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];
export const nextRound = (n) => ROUND.find((m) => m > n) || n;

// How many summaries are waited for before a pace is worth saying.
const PACE_FROM = 3;
const DAY = 86400000;

/** Hours and minutes, and days once there are many. */
export function span(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return s ? 'Under a minute' : '0m';
  const minutes = Math.round(s / 60), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  if (!hours) return `${minutes}m`;
  if (!days) return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
  return hours % 24 ? `${days}d ${hours % 24}h` : `${days}d`;
}

/** "About 2 a day", from the summaries made since the first one counted. */
export function pace(made, since, now = Date.now()) {
  const days = Math.max(1, (now - since) / DAY), each = made / days;
  if (now - since < DAY) return 'Today';
  if (made < PACE_FROM) return 'Just started';
  if (each >= 1.6) return `About ${Math.round(each)} a day`;
  if (each >= 0.8) return 'About one a day';
  return `About one every ${Math.round(1 / each)} days`;
}

/**
 * Some of these are newer than others, so someone who has used this for long can
 * have saved hours and no points yet. What isn't known is null, and left out.
 */
export function readStats(stored, now = Date.now()) {
  const n = (key) => Math.max(0, Number(stored[key]) || 0);
  const count = n('SUMMARIES_COUNT'), first = n('FIRST_SUMMARY_AT');
  const video = n('VIDEO_SECONDS_TOTAL'), read = n('READ_SECONDS_TOTAL');
  const known = video > 0 && read > 0 && video > read;
  return {
    count,
    saved: n('SECONDS_SAVED'),
    video: known ? video : null,
    read: known ? read : null,
    points: n('POINTS_TOTAL') || null,
    longest: n('LONGEST_VIDEO_SECONDS') || null,
    since: count && first ? { at: first, pace: pace(count - n('COUNT_AT_FIRST'), first, now) } : null,
  };
}
