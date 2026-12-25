// scripts/errors.js
//
// One place that turns any failure — transcript extraction, a provider's HTTP
// status, an unreadable model response — into a category the panel can act on.
// Producers attach a `code`; `classifyError` resolves it into the payload the
// panel renders (a persistent title + explanation) plus the flags that decide
// which recovery actions it offers.
//
// Module land only (service worker, provider clients, caption reader). The
// panel is a classic content script and never imports this: it receives the
// finished payload over the PROGRESS_UPDATE / START_ANALYSIS response.

export const ERROR_CODES = {
  NO_CAPTIONS: 'no_captions',
  CAPTIONS_UNREADABLE: 'captions_unreadable',
  CAPTIONS_UNPLAYED: 'captions_unplayed',
  VIDEO_CHANGED: 'video_changed',
  NO_KEY: 'no_key',
  AUTH: 'auth',
  MODEL_UNAVAILABLE: 'model_unavailable',
  ENDPOINT: 'endpoint',
  PERMISSION: 'permission',
  RATE_LIMIT: 'rate_limit',
  USAGE_LIMIT: 'usage_limit',
  PLAN_NOT_ALLOWED: 'plan_not_allowed',
  INPUT_TOO_LARGE: 'input_too_large',
  NETWORK: 'network',
  TIMEOUT: 'timeout',
  BAD_OUTPUT: 'bad_output',
  TRUNCATED: 'truncated',
  BLOCKED: 'blocked',
  PROVIDER_DOWN: 'provider_down',
  BUSY: 'busy',
  LOCAL_HELPER: 'local_helper',
  HELPER_PERMISSION: 'helper_permission',
  HELPER_RESTART: 'helper_restart',
  UNKNOWN: 'unknown'
};

// What the panel says and offers for each failure. Text may depend on `ai`: the
// AI that was asked, as { name, plan, direct, custom, signIn, model, level }.
// `what` is what was being written. `name` is null when no AI was involved yet, `plan` is true for a subscription,
// `direct` for one that was signed in to from here rather than through its app.
//
//   action     the button that fixes it. `do` is what the panel does (settings,
//              key, setup, refresh, play, shorter, signin, usage); `main` puts it
//              before Try again
//   switchAi   lists the other AIs that are set up, to carry on with one. The
//              text is what stands beside the one that failed
//   addAi      offers to add another AI when there is none to switch to
//   lateRetry  asking again now gives the same answer, so Try again steps back
//   quote      shows what the AI or helper itself said
//
// Try again is always offered: no category may leave the panel with no way
// forward.
const who = (ai) => ai.name || 'The AI';
const REFRESH = { do: 'refresh', label: 'Refresh page', main: true };
const PICK_MODEL = { do: 'settings', label: 'Pick a model', main: true };
const SHORTER = {
  detailed: { do: 'shorter', level: 'standard', label: 'Try Standard', main: true },
  standard: { do: 'shorter', level: 'brief', label: 'Try Brief', main: true }
};

const CATEGORIES = {
  [ERROR_CODES.NO_CAPTIONS]: {
    title: 'No captions for this video',
    detail: 'There is nothing to summarize without them. If the video is new, YouTube may still be adding its captions, so try again later.',
    lateRetry: true
  },
  [ERROR_CODES.CAPTIONS_UNREADABLE]: {
    title: "Couldn't read the captions",
    detail: "YouTube's transcript didn't load. Refreshing the page usually fixes it.",
    action: REFRESH
  },
  [ERROR_CODES.CAPTIONS_UNPLAYED]: {
    title: 'The video has to play first',
    detail: 'YouTube only loads the captions for this video once it starts.',
    action: { do: 'play', label: 'Play and try again', main: true }
  },
  [ERROR_CODES.VIDEO_CHANGED]: {
    title: 'The video changed',
    detail: 'The summary stopped because the page moved to another video. Try again to summarize this one.'
  },
  [ERROR_CODES.NO_KEY]: {
    title: (ai) => ai.name ? `${ai.name} isn't set up` : 'No AI is set up yet',
    detail: (ai) => !ai.name ? 'Summaries are written by an AI you choose. Set one up to start.'
      : ai.plan ? 'It is chosen to write your summaries, but it is no longer connected.'
        : 'It is chosen to write your summaries, but it has no API key.',
    action: (ai) => !ai.name ? { do: 'setup', label: 'Set up an AI', main: true }
      : { do: 'key', label: ai.plan ? 'Connect it' : 'Add its key', main: true },
    switchAi: 'Not set up'
  },
  [ERROR_CODES.AUTH]: {
    title: (ai) => ai.plan ? `${who(ai)} is signed out` : `${who(ai)} rejected the API key`,
    detail: (ai) => ai.direct ? 'Its sign-in has ended, which happens after a month without use. Sign in again and your summary starts by itself.'
      : ai.plan ? `${ai.signIn || 'Sign in to its app on this computer.'} Then try again.`
      : 'The key may be wrong, expired or not allowed to use this model.',
    action: (ai) => ai.direct ? { do: 'signin', label: 'Sign in again', main: true }
      : ai.plan ? null : { do: 'key', label: 'Check the key', main: true },
    switchAi: (ai) => ai.plan ? 'Signed out' : 'Key rejected'
  },
  [ERROR_CODES.MODEL_UNAVAILABLE]: {
    title: (ai) => `${who(ai)} can't use this model`,
    detail: (ai) => `${ai.model && ai.model !== 'default' ? `"${ai.model}"` : 'The chosen model'} may have been retired, or your account can't use it.`,
    action: PICK_MODEL,
    switchAi: 'Model unavailable'
  },
  [ERROR_CODES.ENDPOINT]: {
    title: (ai) => `The address for ${ai.name || 'this AI'} doesn't work`,
    detail: 'It usually ends in /v1/chat/completions. A saved address can\'t be edited, so delete this AI in settings and add it again with the right one.',
    action: { do: 'key', label: 'Open its settings', main: true },
    switchAi: 'Wrong address'
  },
  [ERROR_CODES.PERMISSION]: {
    title: (ai) => `The browser is blocking ${ai.name || 'this AI'}`,
    detail: 'It has no permission to reach that address. Save this AI again in settings, and allow the site when the browser asks.',
    action: { do: 'key', label: 'Open its settings', main: true },
    switchAi: 'Blocked'
  },
  [ERROR_CODES.RATE_LIMIT]: {
    title: (ai) => `${who(ai)} rate limit reached`,
    detail: 'Too many requests in a short time. Wait a minute, then try again.',
    switchAi: 'Limit reached'
  },
  // An allowance that comes back in hours or days, or credit that has to be
  // topped up. `limit` on the error says which one and when, as far as is known.
  [ERROR_CODES.USAGE_LIMIT]: {
    title: (ai, limit) => limit.credit ? `${who(ai)} is out of credit` : `${who(ai)} usage limit reached`,
    detail: (ai, limit) => {
      if (limit.credit) return 'The account behind your API key has no credit left. Add some on its billing page, then try again.';
      if (ai.direct) return "Your plan's allowance is used up, or the share of it this extension may use. ChatGPT's settings show which, and when it comes back.";
      const whose = ai.plan ? "Your plan's" : "Your API key's";
      return `${whose} ${limit.allowance ? `${limit.allowance} ` : ''}allowance is used up.`
        + (limit.resets ? ` It resets ${limit.resets}.` : '');
    },
    action: (ai) => ai.direct ? { do: 'usage', label: 'Manage usage', main: true } : null,
    switchAi: (ai, limit) => limit.credit ? 'No credit' : 'Limit reached',
    addAi: true,
    lateRetry: true
  },
  // OpenAI's own rules on using a plan from another app.
  [ERROR_CODES.PLAN_NOT_ALLOWED]: {
    title: (ai) => `${who(ai)} doesn't allow this`,
    detail: 'This account may not use its plan in other apps. It can be the plan itself, a workspace rule or the country you are in.',
    switchAi: 'Not allowed',
    addAi: true,
    lateRetry: true,
    quote: true
  },
  [ERROR_CODES.INPUT_TOO_LARGE]: {
    title: (ai) => `This video is too long for ${ai.name || 'this model'}`,
    detail: "Its transcript is more than the model can read at once. Pick a model that can read more.",
    action: PICK_MODEL,
    switchAi: 'Too long for it'
  },
  [ERROR_CODES.NETWORK]: {
    title: (ai) => `Couldn't reach ${ai.name || 'the AI'}`,
    detail: (ai) => ai.custom ? 'Check that it is running and that you are online, then try again.'
      : 'Check your internet connection, then try again.',
    switchAi: 'No answer'
  },
  [ERROR_CODES.TIMEOUT]: {
    title: (ai) => ai.name ? `${ai.name} took too long` : 'This took too long',
    detail: (ai) => ai.name ? 'It stopped answering. Try again, or pick a faster model.'
      : 'Nothing arrived for two minutes. If trying again does not help, refresh the page.',
    action: (ai) => ({ ...(ai.name ? PICK_MODEL : REFRESH), main: false }),
    switchAi: 'No answer'
  },
  [ERROR_CODES.BAD_OUTPUT]: {
    title: (ai) => `The ${ai.what} from ${ai.name || 'the AI'} couldn't be used`,
    detail: "It came back empty, or its times didn't match the video. Trying again often works.",
    switchAi: 'Unusable reply'
  },
  [ERROR_CODES.TRUNCATED]: {
    title: (ai) => `The ${ai.what} from ${ai.name || 'the AI'} ${ai.what === 'summary' ? 'was' : 'were'} cut off`,
    detail: (ai) => SHORTER[ai.level] ? 'It ran out of room before the end. A shorter summary should fit.'
      : 'It ran out of room before the end. Pick a model that can write more.',
    action: (ai) => SHORTER[ai.level] || PICK_MODEL,
    switchAi: 'Cut off'
  },
  [ERROR_CODES.BLOCKED]: {
    title: (ai) => `${who(ai)} declined this video`,
    detail: 'Its own rules stopped it from summarizing this one. Another AI may accept it.',
    switchAi: 'Declined',
    addAi: true,
    lateRetry: true
  },
  [ERROR_CODES.PROVIDER_DOWN]: {
    title: (ai) => `${who(ai)} is busy or down`,
    detail: 'The problem is on its side, and a few tries did not get through. Wait a minute, then try again.',
    switchAi: 'Busy or down'
  },
  [ERROR_CODES.BUSY]: {
    title: 'A summary is already being written',
    detail: 'Wait for it to finish. If nothing is happening, refresh the page.',
    action: REFRESH
  },
  [ERROR_CODES.LOCAL_HELPER]: {
    title: "The subscription helper isn't working",
    detail: (ai) => `${ai.name || 'Your subscription'} is reached through a small helper on this computer. Settings has the steps to set it up.`,
    action: { do: 'key', label: 'See the steps', main: true },
    switchAi: 'Not connected',
    quote: true
  },
  [ERROR_CODES.HELPER_PERMISSION]: {
    title: "The browser hasn't connected your subscription",
    detail: 'Click Connect in settings and allow access. If you already did, quit and reopen the browser.',
    action: { do: 'key', label: 'Connect it', main: true },
    switchAi: 'Not connected'
  },
  [ERROR_CODES.HELPER_RESTART]: {
    title: 'One refresh to finish connecting',
    detail: 'The extension is restarting to pick up your subscription. Refresh the page, then generate again.',
    action: REFRESH
  },
  [ERROR_CODES.UNKNOWN]: {
    title: (ai) => ai.name ? `${ai.name} couldn't write the ${ai.what}` : 'Something went wrong',
    detail: 'Try again. If it keeps happening, copy the details and report it.',
    switchAi: 'Failed',
    quote: true
  }
};

const KNOWN_CODES = new Set(Object.values(ERROR_CODES));

// Build an Error carrying a category, so the boundary never has to sniff the
// message text. `status` is kept for the diagnostics report.
export function apiError(code, message, status) {
  const err = new Error(message);
  err.code = code;
  if (status !== undefined) err.status = status;
  return err;
}

// Map an HTTP status to a category. Gemini answers a bad key with 400, so 400
// is treated as auth unless the reply's own words say otherwise (codeForReply).
export function codeForStatus(status) {
  if (status === 400 || status === 401 || status === 403) return ERROR_CODES.AUTH;
  if (status === 402) return ERROR_CODES.USAGE_LIMIT;
  if (status === 404) return ERROR_CODES.MODEL_UNAVAILABLE;
  if (status === 413) return ERROR_CODES.INPUT_TOO_LARGE;
  if (status === 429) return ERROR_CODES.RATE_LIMIT;
  if (status >= 500) return ERROR_CODES.PROVIDER_DOWN;
  return ERROR_CODES.UNKNOWN;
}

// A 400 covers everything from a bad key to a video that is too long, and a 429
// both a busy minute and an empty account. What the API said tells them apart.
// A 400 that says something else is left unknown, so the panel quotes it rather
// than blaming the key.
function codeForReply(status, said) {
  if ([400, 404, 429].includes(status)) {
    if (/credit balance is too low|insufficient_quota|billing_hard_limit/i.test(said)) return ERROR_CODES.USAGE_LIMIT;
    if (/invalid model|unknown model|model\b.{0,80}(?:not found|not exist|no longer|not available|deprecated|retired)/i.test(said)) {
      return ERROR_CODES.MODEL_UNAVAILABLE;
    }
  }
  if (status !== 400 || !said) return codeForStatus(status);
  if (/context.?length|(?:prompt|input|context|transcript)\b.{0,80}(?:too long|too large|exceed)/i.test(said)) return ERROR_CODES.INPUT_TOO_LARGE;
  if (/api.?key|credential|unauthori[sz]ed|authenticat/i.test(said)) return ERROR_CODES.AUTH;
  return ERROR_CODES.UNKNOWN;
}

// An API's failed reply as an error. `said` is the API's own explanation, kept
// for the panel to quote and for Copy details. `limit` is a used-up allowance
// the caller recognised (see readUsageLimit for its shape).
export function replyError(name, status, said = '', { limit = null, custom = false } = {}) {
  let code = limit ? ERROR_CODES.USAGE_LIMIT : codeForReply(status, said);
  // On an address the user typed, a 404 that doesn't name the model is far more
  // often a wrong address than a retired model.
  if (status === 404 && custom && !/model/i.test(said)) code = ERROR_CODES.ENDPOINT;
  // A rejected key can be echoed back, so what a 401 says is left out.
  const words = status === 401 ? '' : said;
  const err = apiError(code, `${name} answered ${status}${words ? `: ${words}` : ''}`, status);
  err.said = words;
  if (code === ERROR_CODES.USAGE_LIMIT) err.limit = limit || { credit: true };
  return err;
}

// Is this a CLI saying the plan's allowance is used up? Returns which allowance
// and when it comes back, each null when it didn't say, or null when this is
// something else. Read here and not in the helper, so an older installed helper
// is understood too. Only for subscriptions: an API's "quota" is often a
// per-minute limit. The CLIs word it as:
//   You've hit your 5-hour limit · resets 12:20am (Asia/Calcutta)
//   You've hit your usage limit. [...] or try again in 2 hours 5 minutes.
export function readUsageLimit(message) {
  const said = String(message || '');
  if (/not your usage limit/i.test(said)) return null;
  if (!/usage limit|(?<!rate )limit reached|hit your\b.{0,40}\blimit|out of (?:extra )?usage|quota/i.test(said)) return null;

  const allowance = /\b(\d+-hour|daily|weekly|monthly)\b/i.exec(said)?.[1].toLowerCase() || null;
  const when = /\b(?:resets?|try again)\s+(?:(at|on|in)\s+)?([a-z0-9][a-z0-9:, ]{0,30}?)\s*(?=[(.|·\n]|$)/i.exec(said);
  let resets = null;
  if (when && /\d/.test(when[2])) {
    const time = when[2].replace(/(\d)\s*([ap]m)\b/gi, (_, digit, half) => `${digit} ${half.toUpperCase()}`);
    const before = when[1]?.toLowerCase()
      || (/^\d{1,2}(:\d\d)? [AP]M/.test(time) ? 'at' : /^\d/.test(time) ? 'in' : 'on');
    resets = `${before} ${time}`;
  }
  return { allowance, resets };
}

// Last-resort categorisation for throw sites that predate the codes (and for
// whatever fetch itself reports). Only reached when no code was attached.
function codeFromMessage(message) {
  const text = String(message || '').toLowerCase();
  if (!text) return ERROR_CODES.UNKNOWN;
  if (text.includes('no captions') || text.includes('no transcript found')) return ERROR_CODES.NO_CAPTIONS;
  if (text.includes('caption') || text.includes('transcript')) return ERROR_CODES.CAPTIONS_UNREADABLE;
  if (text.includes('video changed')) return ERROR_CODES.VIDEO_CHANGED;
  if (text.includes('api key') || text.includes('unauthorized')) return ERROR_CODES.AUTH;
  if (text.includes('rate limit') || text.includes('quota')) return ERROR_CODES.RATE_LIMIT;
  if (text.includes('timed out') || text.includes('timeout')) return ERROR_CODES.TIMEOUT;
  if (text.includes('failed to fetch') || text.includes('network')) return ERROR_CODES.NETWORK;
  if (text.includes('too long') || text.includes('too large') || text.includes('context length')) return ERROR_CODES.INPUT_TOO_LARGE;
  if (text.includes('cut off') || text.includes('truncated')) return ERROR_CODES.TRUNCATED;
  if (text.includes('unavailable')) return ERROR_CODES.PROVIDER_DOWN;
  return ERROR_CODES.UNKNOWN;
}

// Diagnostics are copied by the user and pasted into issues, so nothing that
// identifies them or grants access may survive: query strings carry caption
// signatures and session tokens, and provider errors sometimes echo the key.
export function sanitizeDiagnosticText(text, limit = 300) {
  return String(text ?? '')
    // Query strings and fragments: caption URLs carry signatures and tokens.
    .replace(/(https?:\/\/[^\s?#]+)[?#]\S*/gi, '$1?<redacted>')
    // Provider key formats, and anything presented as a labelled credential.
    .replace(/\bAIza[0-9A-Za-z\-_]{10,}/g, '<redacted>')
    .replace(/\b(?:sk|rk|pk)[-_](?:[A-Za-z0-9]+[-_])*[A-Za-z0-9\-_]{12,}/gi, '<redacted>')
    .replace(/\b(api[-_ ]?key|key|token|secret|authorization)\s*[:=]\s*\S+/gi, '$1=<redacted>')
    .replace(/\bbearer\s+\S+/gi, 'bearer <redacted>')
    // Any remaining long opaque run.
    .replace(/[A-Za-z0-9\-_]{32,}/g, '<redacted>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit);
}

/**
 * Resolve any failure into the payload the panel renders.
 *
 * @param {Error|string|{code?:string,error?:string,message?:string,status?:number}} input
 * @param {{stage?:string, provider?:string, model?:string, detail?:string, status?:number, ai?:{name:string, plan?:boolean, direct?:boolean, custom?:boolean, signIn?:string}}} context
 */
export function classifyError(input, context = {}) {
  const message = typeof input === 'string'
    ? input
    : (input?.message || input?.error || '');
  const status = context.status ?? input?.status;

  let code = input?.code;
  if (!KNOWN_CODES.has(code)) code = undefined;
  if (!code && typeof status === 'number') {
    const fromStatus = codeForStatus(status);
    if (fromStatus !== ERROR_CODES.UNKNOWN) code = fromStatus;
  }
  if (!code) code = codeFromMessage(message);

  const category = CATEGORIES[code] || CATEGORIES[ERROR_CODES.UNKNOWN];
  const limit = input?.limit || {};
  const ai = {
    ...context.ai,
    name: context.ai?.name || limit.name || null,
    plan: context.ai?.plan || !!limit.plan,
    model: context.model,
    level: context.detail,
    // What was being written: the summary, or the takeaways.
    what: context.what || 'summary'
  };
  const read = (value) => (typeof value === 'function' ? value(ai, limit) : value) || null;
  const action = read(category.action);
  return {
    code,
    title: read(category.title),
    detail: read(category.detail),
    action,
    switchAi: read(category.switchAi),
    addAi: !!category.addAi,
    lateRetry: !!category.lateRetry,
    said: category.quote ? sanitizeDiagnosticText(input?.said || message, 200) : '',
    // For the copied report. The panel shows `said`, and only where it helps.
    raw: sanitizeDiagnosticText(message),
    stage: context.stage || null,
    provider: context.provider || null,
    model: context.model || null,
    level: context.detail || null,
    status: typeof status === 'number' ? status : null
  };
}
