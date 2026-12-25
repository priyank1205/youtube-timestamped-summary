// scripts/ai-trouble.js
//
// What stands between an AI and its next summary, kept so that the settings page
// can say it in place and the worker doesn't wait to be told the same thing twice:
//
//   used      the plan or credit is used up, until a time if one was given
//   out       the app or the sign-in behind a plan is signed out
//   key       the key was refused
//   helper    the helper on this computer can't be reached
//   blocked   the browser may not reach this server
//   plan      this plan may not be used from here
//
// Anything that passes by itself, such as a busy model, is not kept.

import { classifyError, ERROR_CODES } from './errors.js';

export const TROUBLE_KEY = 'AI_TROUBLE';

const WHY = {
  [ERROR_CODES.USAGE_LIMIT]: 'used',
  [ERROR_CODES.LOCAL_HELPER]: 'helper',
  [ERROR_CODES.HELPER_PERMISSION]: 'helper',
  [ERROR_CODES.PERMISSION]: 'blocked',
  [ERROR_CODES.PLAN_NOT_ALLOWED]: 'plan'
};

/** { why, at, until } for a failure worth remembering, or null. */
export function troubleFrom(err, provider, now = Date.now()) {
  const code = err?.code || classifyError(err).code;
  const why = code === ERROR_CODES.AUTH ? (provider?.isLocal ? 'out' : 'key') : WHY[code];
  if (!why) return null;
  return { why, at: now, until: why === 'used' ? resetTime(err?.limit?.resets, now) : null };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const UNITS = { day: 86400000, hour: 3600000, minute: 60000 };

/** "at 6:00 PM", "in 2 hours 5 minutes" or "on Mar 3, 5 PM" as a time, or null. */
export function resetTime(text, now = Date.now()) {
  const said = String(text || '').toLowerCase();
  if (said.startsWith('in ')) {
    const parts = [...said.matchAll(/(\d+)\s*(day|hour|minute)/g)];
    return parts.length ? parts.reduce((t, [, n, unit]) => t + n * UNITS[unit], now) : null;
  }
  const clock = /(\d{1,2})(?::(\d\d))?\s*([ap])m/.exec(said);
  const date = /\b([a-z]{3})[a-z]*\s+(\d{1,2})\b|\b(\d{1,2})\s+([a-z]{3})/.exec(said.replace(clock?.[0] ?? '', ''));
  if (!clock && !date) return null;
  const when = new Date(now);
  when.setHours(clock ? (clock[1] % 12) + (clock[3] === 'p' ? 12 : 0) : 0, clock?.[2] || 0, 0, 0);
  if (date) {
    const month = MONTHS.indexOf(date[1] || date[4]);
    if (month < 0) return null;
    when.setMonth(month, Number(date[2] || date[3]));
    if (when.getTime() < now - 180 * UNITS.day) when.setFullYear(when.getFullYear() + 1);
  } else if (when.getTime() <= now) {
    when.setDate(when.getDate() + 1);
  }
  return when.getTime();
}

// A limit that came without a time is believed for this long.
const UNKNOWN_MS = 5 * UNITS.hour;

/** Is this still true, or has its time passed? */
export const stillTrue = (trouble, now = Date.now()) =>
  !!trouble && (trouble.why !== 'used' || now < (trouble.until ?? trouble.at + UNKNOWN_MS));

/** Used up, and it said until when. */
export const isUsedUp = (trouble, now = Date.now()) => trouble?.why === 'used' && now < (trouble.until ?? 0);
