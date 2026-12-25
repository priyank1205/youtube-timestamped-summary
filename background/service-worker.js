// background/service-worker.js

import { PROVIDERS, REMOVED_PROVIDERS, isRetiredModel, endpointOrigin, hasCredential, inOrder } from '../scripts/providers.js';
import { OpenAICompatibleClient } from '../scripts/openai-compatible-client.js';
import { getPlayerCaptions } from '../scripts/caption-reader.js';
import { getVideoDetails } from '../scripts/video-details.js';
import { apiError, classifyError, ERROR_CODES } from '../scripts/errors.js';
import { assertFinished, parseTranscriptCues, unwrap, validateSummary } from '../scripts/summary-validator.js';
import { planWindows } from '../scripts/transcript-windows.js';
import { createDraft, transcriptShape } from '../scripts/draft-reader.js';
import { planHighlights } from '../scripts/highlight-planner.js';
import { addOverview, OVERVIEW_TIMEOUT_MS } from '../scripts/overview-writer.js';
import { coverOpening, OPENING_TIMEOUT_MS } from '../scripts/opening.js';
import { checkAsides, ASIDE_CHECK_TIMEOUT_MS } from '../scripts/aside-checker.js';
import { writeTakeaways } from '../scripts/takeaways-writer.js';
import { findPictures } from '../scripts/aside-pictures.js';
import { isUsedUp, TROUBLE_KEY, troubleFrom } from '../scripts/ai-trouble.js';
import { detailEstimate } from '../scripts/constants.js';
import { SIGNED_IN } from '../scripts/chatgpt-sign-in.js';
import { connectChoices, onSignInTabRemoved, onSignInTabUpdated, openChatGPTSignIn } from './connect.js';
import {
  answerWalkthrough, endWalkthrough, isTouring, isTourVideo, onTourTabUpdated,
  openWalkthrough, playTour, printTicket, tourPrefs
} from './walkthrough.js';

// Content scripts can read chrome.storage.local by default, and this store
// holds every provider API key. The panel is a content script: it runs in
// YouTube's own page, so anything it may read is one page-level compromise away
// from being read by the page. Nothing it renders needs a key — it asks the
// background for a small set of non-secret preferences instead (see
// GET_PANEL_PREFS) — so the store is closed to page contexts entirely.
//
// Runs on every service-worker start, not just on install: the setting is cheap
// to reassert and this way a profile that predates it is repaired without
// waiting for an update.
try {
  chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })
    ?.catch?.((err) => console.warn('Could not restrict storage access:', err?.message));
} catch (err) {
  // Older Chrome without setAccessLevel: the panel still asks for prefs by
  // message and never reads a key itself, so nothing here depends on it.
  console.warn('Storage access level unavailable:', err?.message);
}

// First run: the walkthrough, on YouTube itself. Everything that asks "is this
// set up?" answers it by asking whether any provider is configured.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    openWalkthrough().catch((err) => {
      console.warn('Walkthrough not opened:', err?.message);
      chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html#setup') });
    });
  }
  migrateRetiredModels();
  dropRemovedProviders();
  dropRetiredPrefs();
  refreshActionBadge();
});

// One honest signal on the toolbar icon: this extension cannot do anything yet.
// It is not a count, because there is nothing to count down.
async function refreshActionBadge() {
  try {
    const { providerReady } = await panelPrefs();
    await chrome.action.setBadgeText({ text: providerReady ? '' : '!' });
    if (!providerReady) await chrome.action.setBadgeBackgroundColor({ color: '#cc0000' });
  } catch (err) {
    console.warn('Could not update the toolbar badge:', err?.message);
  }
}

chrome.runtime.onStartup.addListener(refreshActionBadge);
refreshActionBadge();

// Rewrite `<provider>_MODEL` values naming a model the provider has retired.
// Without this a key that still works sits beside a model that no longer does,
// and every generation fails with a 404 that reads like an authentication
// problem. Only built-in providers are touched; a custom endpoint's model list
// is the user's own to maintain.
async function migrateRetiredModels() {
  try {
    const ids = Object.keys(PROVIDERS);
    const keys = ids.flatMap((id) => [`${id}_MODEL`, `${id}_CACHED_MODELS`]);
    const stored = await chrome.storage.local.get(keys);
    const updates = {};
    const dropCaches = [];
    for (const id of ids) {
      const saved = stored[`${id}_MODEL`];
      const retired = saved && isRetiredModel(id, saved);
      if (retired) {
        updates[`${id}_MODEL`] = PROVIDERS[id].defaultModel;
        console.log(`Migrating retired ${id} model ${saved} -> ${PROVIDERS[id].defaultModel}`);
      }
      const cached = stored[`${id}_CACHED_MODELS`];
      const modelNames = PROVIDERS[id].modelNames;
      const staleCache = Array.isArray(cached) && cached.some((m) =>
        isRetiredModel(id, m?.id) || (modelNames?.[m?.id] && m?.name !== modelNames[m.id]));
      if ((retired && `${id}_CACHED_MODELS` in stored) || staleCache) {
        dropCaches.push(`${id}_CACHED_MODELS`);
      }
    }
    if (Object.keys(updates).length) await chrome.storage.local.set(updates);
    if (dropCaches.length) await chrome.storage.local.remove(dropCaches);
  } catch (err) {
    console.warn('Model migration failed:', err.message);
  }
}

// Clear what a provider left behind when it stopped being built in.
//
// Two separate problems, and the second is the one users feel. Its key and
// `<id>_MODEL` are unreachable once the registry entry is gone — no card
// renders them, so nothing can delete them — and a key has no business
// outliving the code that could use it. And a `SELECTED_MODEL` still naming the
// provider fails every generation with "Unknown provider", because the id no
// longer resolves; the settings page repairs that, but only if the user thinks
// to open it. Auto is the default and falls back across whatever is still
// configured, so that is where an orphaned selection lands.
//
// Removing the key fires the storage.onChanged listener above, which is what
// re-reads the toolbar badge if this cleared the last configured provider.
async function dropRemovedProviders() {
  try {
    const orphans = REMOVED_PROVIDERS.flatMap((p) => [p.storageKey, `${p.id}_MODEL`]);
    const stored = await chrome.storage.local.get([...orphans, 'SELECTED_MODEL']);

    const present = orphans.filter((key) => key in stored);
    if (present.length) {
      await chrome.storage.local.remove(present);
      console.log(`Cleared settings left by removed providers: ${present.join(', ')}`);
    }

    const selected = stored.SELECTED_MODEL;
    if (REMOVED_PROVIDERS.some((p) => p.id === selected)) {
      await chrome.storage.local.set({ SELECTED_MODEL: 'auto' });
      console.log(`Provider "${selected}" is no longer built in; selection reset to auto.`);
    }
  } catch (err) {
    console.warn('Removed-provider cleanup failed:', err.message);
  }
}

// Settings that no longer exist. SHOW_GIST hid the overview line above the
// timestamps; the line is short, it is written either way, and a switch for it
// was one decision more than the screen earned. The stored value would sit in
// the profile forever otherwise, answering a question nothing asks.
const RETIRED_PREFS = ['SHOW_GIST'];

async function dropRetiredPrefs() {
  try {
    const stored = await chrome.storage.local.get(RETIRED_PREFS);
    const present = RETIRED_PREFS.filter((key) => key in stored);
    if (present.length) {
      await chrome.storage.local.remove(present);
      console.log(`Cleared retired settings: ${present.join(', ')}`);
    }
  } catch (err) {
    console.warn('Retired-setting cleanup failed:', err.message);
  }
}

// Helper: send a message to a tab and await it to prevent the service worker from terminating prematurely
async function sendTabMessage(tabId, message) {
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch (err) {
    // Silently ignore errors (e.g., content script not ready or tab closed)
  }
}

// --- Request binding ---------------------------------------------------------
//
// A generation belongs to one tab, one video and one request id, and it holds
// that claim for its whole life. Everything the background sends back carries
// the binding, so a result can never be attached to the video the user happens
// to be watching by the time it arrives. The AbortController is the other half:
// navigating away, or the panel's own timeout, now stops the provider call
// instead of leaving it running to completion and racing the next one.
const activeRequests = new Map();   // tabId -> { requestId, videoId, controller }

function beginRequest({ tabId, videoId, requestId }) {
  const previous = activeRequests.get(tabId);
  if (previous) previous.controller.abort();
  const entry = { requestId, videoId, controller: new AbortController() };
  activeRequests.set(tabId, entry);
  asideChecks.get(tabId)?.abort();
  return entry;
}

// The check of a finished summary's asides, which runs on after its request has
// ended so that it never holds up another. A new summary in the tab stops it.
const asideChecks = new Map();   // tabId -> controller

async function sendCheckedAsides({ tabId, videoId, requestId }, summary, cues, client, apiKey, { modelId, video }) {
  const controller = new AbortController();
  asideChecks.get(tabId)?.abort();
  asideChecks.set(tabId, controller);
  try {
    const canSearch = client.canSearch === true;
    // Off means Wikipedia is never asked, not only that nothing is drawn.
    const { ASIDE_PICTURES } = await chrome.storage.local.get('ASIDE_PICTURES');
    const changed = await checkAsides(summary, cues, (instruction, entries) => callWithRetries(() => client.callAPI(apiKey, entries, {
      modelId, instruction, search: canSearch,
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(ASIDE_CHECK_TIMEOUT_MS)])
    }), { signal: controller.signal, label: 'Aside check' }), {
      video, canSearch,
      findPictures: ASIDE_PICTURES === false ? null : (asides) => findPictures(asides, { signal: controller.signal })
    });
    if (!changed || controller.signal.aborted) return;
    await keepSource(tabId, videoId, { fixes: summary.fixes, written: summary.text });
    await sendTabMessage(tabId, { action: 'UPDATE_ASIDES', data: summary.text, requestId, videoId });
  } catch (err) {
    console.warn('Asides not checked:', err?.message);
  } finally {
    if (asideChecks.get(tabId) === controller) asideChecks.delete(tabId);
  }
}

function endRequest(tabId, requestId) {
  const entry = activeRequests.get(tabId);
  if (entry && entry.requestId === requestId) activeRequests.delete(tabId);
}

// Stop the generation a tab is running. With no filter it stops whatever is
// there; with one it only stops a matching request, so a late cancel for an
// older generation cannot kill the current one.
function abortRequest(tabId, { requestId, videoId } = {}) {
  const entry = activeRequests.get(tabId);
  if (!entry) return false;
  if (requestId && entry.requestId !== requestId) return false;
  if (videoId && entry.videoId !== videoId) return false;
  entry.controller.abort();
  activeRequests.delete(tabId);
  return true;
}

// Is this generation still the one its tab is waiting for?
function isCurrent(tabId, requestId) {
  const entry = activeRequests.get(tabId);
  return !!entry && entry.requestId === requestId && !entry.controller.signal.aborted;
}

chrome.tabs.onRemoved.addListener((tabId) => {
  abortRequest(tabId);
  stopTakeaways(tabId);
  chrome.storage.session?.remove?.(sourceKey(tabId))?.catch?.(() => {});
  onSignInTabRemoved(tabId).catch(() => {});
  endWalkthrough(tabId).catch(() => {});
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  onTourTabUpdated(tabId, changeInfo, tab).catch((err) => console.warn('Walkthrough:', err?.message));
  if (!changeInfo.url) return;
  onSignInTabUpdated(tabId, changeInfo.url).catch((err) => console.warn('Sign-in answer not read:', err?.message));
  const entry = activeRequests.get(tabId);
  const run = takeawayRuns.get(tabId);
  if (!entry && !run) return;
  let videoId = null;
  try { videoId = new URL(changeInfo.url).searchParams.get('v'); } catch { /* not a readable URL */ }
  // The tab moved to a different video (or off /watch entirely): the work in
  // flight was started for a page that is no longer on screen.
  if (entry && videoId !== entry.videoId) abortRequest(tabId);
  if (run && videoId !== run.videoId) stopTakeaways(tabId);
});

// Every progress update names the generation it belongs to, so the panel can
// drop one that arrives for a superseded request or another video.
async function sendProgress(request, phase, extra = {}) {
  if (!request.tabId) return;
  await sendTabMessage(request.tabId, {
    action: "PROGRESS_UPDATE",
    phase,
    requestId: request.requestId,
    videoId: request.videoId,
    ...extra
  });
}

// Send the panel what has been written so far, a few times a second at most and
// only when there is something new in it.
const DRAFT_EVERY_MS = 120;
function draftSender(binding, stale, draft) {
  let timer = null;
  let last = '';
  const send = () => {
    timer = null;
    if (stale()) return;
    const data = draft.read();
    const text = JSON.stringify(data);
    if (text === last) return;
    last = text;
    sendProgress(binding, 'draft', { data }).catch(() => {});
  };
  return {
    onText(index, text, finished) {
      draft.write(index, text, finished);
      timer ??= setTimeout(send, DRAFT_EVERY_MS);
    },
    // The finished summary carries everything a last draft would.
    stop() { clearTimeout(timer); }
  };
}

// How long this AI usually takes on this computer, so a wait that is normal can
// say so. The last few times, for videos short enough to be written in one go.
const SECONDS_KEY = 'WRITING_SECONDS';
async function usualSeconds(provider, length) {
  const { [SECONDS_KEY]: all } = await chrome.storage.local.get([SECONDS_KEY]);
  const past = all?.[`${provider}:${length}`];
  if (!past?.length) return null;
  const middle = past.slice().sort((a, b) => a - b)[Math.floor(past.length / 2)];
  return Math.max(5, Math.round(middle / 5) * 5);
}
async function noteSeconds(provider, length, seconds) {
  const { [SECONDS_KEY]: all = {} } = await chrome.storage.local.get([SECONDS_KEY]);
  const key = `${provider}:${length}`;
  await chrome.storage.local.set({ [SECONDS_KEY]: { ...all, [key]: [...(all[key] || []), Math.round(seconds)].slice(-5) } });
}

// A worker that was running when the helper permission was allowed cannot reach
// the helper until it restarts (see helperUnavailable in subscription-client.js).
// Reloading the extension is the only restart it can ask for. It waits for other
// tabs to finish generating, and never runs twice in a row: if one restart did
// not help, another won't, and the panel should say something else.
const HELPER_RESTART_GAP_MS = 5 * 60 * 1000;
let helperRestartPending = false;
async function scheduleHelperRestart() {
  if (helperRestartPending) return true;
  const { HELPER_RESTARTED_AT } = await chrome.storage.local.get(['HELPER_RESTARTED_AT']);
  if (Date.now() - (HELPER_RESTARTED_AT || 0) < HELPER_RESTART_GAP_MS) return false;
  helperRestartPending = true;
  await chrome.storage.local.set({ HELPER_RESTARTED_AT: Date.now() });
  const restart = () => {
    if (activeRequests.size || takeawayRuns.size) setTimeout(restart, 1000);
    else chrome.runtime.reload();
  };
  // Late enough for the panel to receive the message that explains it.
  setTimeout(restart, 500);
  return true;
}

// Every analysis failure leaves through here. It categorises the error once and
// gives the panel what it needs to recover: a persistent explanation, the flag
// that decides whether "Open settings" is offered, and a sanitized message for
// the copyable diagnostics. The panel decides presentation; nothing downstream
// has to sniff error strings.
async function failAnalysis(request, sendResponse, input, context = {}) {
  // Release the tab's claim before answering: a run that has reported a failure
  // is over, and the panel's retry must not be turned away as a duplicate.
  endRequest(request.tabId, request.requestId);
  const error = await explainFailure(input, context);
  if (request.tabId) await sendProgress(request, "error", { error });
  sendResponse({ success: false, error });
  return error;
}

async function explainFailure(input, context) {
  if (input?.code === ERROR_CODES.HELPER_RESTART && !(await scheduleHelperRestart())) {
    input = apiError(ERROR_CODES.HELPER_PERMISSION,
      'The subscription helper is allowed but still unreachable after restarting the extension.');
  }
  const error = classifyError(input, context);
  error.writers = error.switchAi ? (context.writers || []) : [];
  console.warn(`Analysis failed [${error.code}] at ${error.stage || 'unknown'} stage:`, error.raw);
  return error;
}

// Summarize a long video one window at a time.
//
// Each window is its own request over its own slice of the transcript, so a
// stretch of the video cannot be passed over for want of the model's attention:
// it is the only thing in its request. The windows are ordered and disjoint, so
// their summaries concatenate into a single increasing timeline — which is then
// validated as a whole, against the full cue list, exactly like a one-shot
// reply.
// How many window requests are in flight at once. Nothing in a window depends
// on any other, so the only reason not to send them all together is the
// provider: a free tier metered per minute answers a burst with 429s. Four
// turns a seven-part video into two rounds instead of seven, which is most of
// the wall-clock saving without crowding the limit.
const WINDOW_CONCURRENCY = 4;

// Failures worth a second attempt. Everything else — a rejected key, a missing
// model, a reply that failed validation — fails the same way however many times
// it is asked, and retrying it only delays the fallback to the next provider.
const RETRYABLE_CODES = new Set([
  ERROR_CODES.RATE_LIMIT,
  ERROR_CODES.PROVIDER_DOWN,
  ERROR_CODES.NETWORK,
  ERROR_CODES.TIMEOUT
]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// How long to wait before each further attempt, by what went wrong. A 503 is
// almost always Google's "this model is experiencing high demand", which passes
// in tens of seconds, not the second or two a per-minute rate limit needs; three
// quick tries just spent the spike failing. Running out of waits means giving up.
export const RETRY_WAITS = {
  [ERROR_CODES.PROVIDER_DOWN]: [5000, 12000, 25000],
  default: [1500, 3000]
};

// One provider call, retried through the transient failures. `onWait` hears
// about each pause, so the panel can say why nothing is arriving (and so its
// idle timeout sees the run is still alive).
export async function callWithRetries(call, { shouldStop = () => false, signal, onWait, label = 'Request', wait = sleep } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (err) {
      const code = err?.code || classifyError(err).code;
      const waits = RETRY_WAITS[code] || RETRY_WAITS.default;
      if (attempt >= waits.length || !RETRYABLE_CODES.has(code) || shouldStop() || signal?.aborted) throw err;
      // Jitter: parts that failed in the same moment must not come back in
      // lockstep and hit the same wall together.
      const ms = waits[attempt] + Math.random() * 1000;
      console.warn(`${label} failed (${code}), retrying in ${Math.round(ms / 1000)}s...`);
      await onWait?.(code, ms);
      await wait(ms);
      if (shouldStop() || signal?.aborted) throw err;
    }
  }
}

// What the panel says while a retry waits.
export function retryMessage(code, ms) {
  const seconds = Math.max(1, Math.round(ms / 1000));
  return code === ERROR_CODES.PROVIDER_DOWN
    ? `The model is busy, trying again in ${seconds}s`
    : `Trying again in ${seconds}s`;
}

// Parts that finished in a run that then failed. Without them, Try again after
// one part hit a busy model pays for every part again, and on a free tier that
// allows 20 requests a day that is most of the day. Kept in session storage so
// they outlive the service worker going idle between attempts, and are gone
// when the browser closes. Only a few recent runs are kept.
const PART_CACHE_KEY = 'FINISHED_PARTS';
const PART_CACHE_RUNS = 4;

// A window is only the same window if its transcript is: FNV-1a over the text.
function fingerprint(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${text.length}.${(hash >>> 0).toString(16)}`;
}

// `run` names everything that shapes the prompt (video, provider, model,
// detail level, ...), so a part is only reused for the request it answered.
export function partCacheFor(run, store = globalThis.chrome?.storage?.session) {
  if (!store?.get || !store?.set) return null;
  const partKey = (window) => `${window.index}/${window.count}:${fingerprint(window.transcript || '')}`;
  // Parts finish in parallel; each write reads the latest list first.
  let queue = Promise.resolve();
  const update = (change) => {
    queue = queue.then(async () => {
      const runs = (await store.get(PART_CACHE_KEY))[PART_CACHE_KEY] || [];
      const rest = runs.filter((entry) => entry.run !== run);
      const mine = runs.find((entry) => entry.run === run) || { run, parts: {} };
      const next = change(mine);
      await store.set({ [PART_CACHE_KEY]: (next ? [...rest, next] : rest).slice(-PART_CACHE_RUNS) });
    }).catch((err) => console.warn('Part cache write failed:', err?.message));
    return queue;
  };
  return {
    async get(window) {
      try {
        const runs = (await store.get(PART_CACHE_KEY))[PART_CACHE_KEY] || [];
        const text = runs.find((entry) => entry.run === run)?.parts?.[partKey(window)];
        return typeof text === 'string' && text ? text : null;
      } catch {
        return null;
      }
    },
    set: (window, text) => update((mine) => ({ run, parts: { ...mine.parts, [partKey(window)]: text } })),
    clear: () => update(() => null)
  };
}

export async function generateWindowed(client, apiKey, windows, allOptions, onProgress, shouldStop) {
  const { partCache, concurrency = WINDOW_CONCURRENCY, onText, ...options } = allOptions;
  const parts = new Array(windows.length);
  let next = 0;
  let failure = null;

  // One window, with attempts held back for the transient case. Running four
  // calls at once is exactly what makes a per-minute limit likely, so the
  // retry is part of the parallelism rather than a separate nicety.
  const requestWindow = (window) => callWithRetries(
    () => client.callAPI(apiKey, window.transcript, {
      ...options,
      // The window's own runtime prices its share of the points, so the
      // video's total is the sum of its parts rather than one capped number.
      durationMinutes: window.durationMinutes,
      window,
      onText: (text) => onText?.(window.index - 1, text)
    }),
    {
      shouldStop,
      signal: options.signal,
      label: `Part ${window.index}/${window.count}`,
      wait: options.wait,
      onWait: (code, ms) => onProgress(retryMessage(code, ms))
    }
  );

  const worker = async () => {
    while (!failure && !shouldStop()) {
      const index = next++;
      if (index >= windows.length) return;
      const window = windows[index];
      try {
        // Finished in an earlier attempt at this same request: not asked again.
        const kept = await partCache?.get(window);
        if (kept) {
          parts[index] = kept;
          onText?.(index, kept, true);
          continue;
        }

        const reply = await requestWindow(window);

        // A window cut off at its output limit would leave a hole exactly where
        // the windowing exists to prevent one. Fail the run here instead of
        // joining in a half-written part and calling the result a summary.
        const finishReason = String(reply?.finishReason || '').toLowerCase();
        if (finishReason === 'length' || finishReason === 'max_tokens') {
          throw apiError(ERROR_CODES.TRUNCATED,
            `Part ${window.index} of ${window.count} stopped at its output limit before finishing.`);
        }

        // Each part arrives in its own code fence; they have to come off before
        // the parts are joined, or the seam reads as one unterminated block.
        const text = unwrap(reply?.text ?? reply);
        if (!text) {
          throw apiError(ERROR_CODES.BAD_OUTPUT,
            `Part ${window.index} of ${window.count} came back empty.`);
        }

        // Stored by index, not appended: parts finish out of order, and the
        // joined timeline has to be the video's order, not the network's.
        parts[index] = text;
        onText?.(index, text, true);
        await partCache?.set(window, text);
      } catch (err) {
        failure = failure || err;
        return;
      }
    }
  };

  await onProgress(`Writing ${windows.length} parts at once`);
  await Promise.all(
    Array.from({ length: Math.min(concurrency, windows.length) }, worker)
  );

  if (failure) throw failure;
  if (shouldStop()) return null;
  // A gap here would join as the string "undefined"; there is no path that
  // leaves one, so treat it as a bug rather than shipping it to the panel.
  if (parts.some((part) => typeof part !== 'string')) {
    throw apiError(ERROR_CODES.BAD_OUTPUT, 'A part of the summary was never generated.');
  }
  // Every part is in hand; the next request for this video starts fresh.
  await partCache?.clear();
  return { text: parts.join('\n'), finishReason: null };
}

// Delight stats: record one successful summary and the few figures the
// "Your usage" screen draws from. "Saved" = the video's length minus the time to
// read the summary at READING_WPM, clamped at zero (a summary can't cost more
// than the video).
//
// Every one of these is a running total or a maximum — a handful of integers
// and one date. Nothing here keeps a row per video, a title, a URL or a time of
// day, so the screen can still say it is counted on this computer and kept
// here. Fire-and-forget, so it never delays the response to the panel.
const READING_WPM = 200;
const STAT_KEYS = [
  'SUMMARIES_COUNT', 'SECONDS_SAVED', 'POINTS_TOTAL',
  'VIDEO_SECONDS_TOTAL', 'READ_SECONDS_TOTAL', 'LONGEST_VIDEO_SECONDS',
  'FIRST_SUMMARY_AT', 'COUNT_AT_FIRST'
];
function recordSummaryStat(summary, durationMinutes, points) {
  const words = (summary || '').trim().split(/\s+/).filter(Boolean).length;
  const readMinutes = words / READING_WPM;
  const videoSeconds = durationMinutes ? Math.round(durationMinutes * 60) : 0;
  const savedSeconds = durationMinutes
    ? Math.round(Math.max(0, durationMinutes - readMinutes) * 60) : 0;
  const pointCount = Number.isFinite(points) ? Math.max(0, Math.round(points)) : 0;

  chrome.storage.local.get(STAT_KEYS, (res) => {
    const update = {
      SUMMARIES_COUNT: (res.SUMMARIES_COUNT || 0) + 1,
      SECONDS_SAVED: (res.SECONDS_SAVED || 0) + savedSeconds,
      POINTS_TOTAL: (res.POINTS_TOTAL || 0) + pointCount
    };
    // Only a duration we actually parsed goes into these. A zero would count as
    // a video of no length and drag the in-versus-out ratio toward a saving
    // that never happened.
    //
    // Reading time is kept rather than derived from SECONDS_SAVED. The two
    // would only cancel on a profile where every counter started together, and
    // the profiles that matter are the ones that did not: SECONDS_SAVED
    // carries every summary made before these keys existed, so subtracting it
    // from a runtime total that starts at zero today goes negative and stays
    // there. These three rise together from the same first summary, whenever
    // that happens to be.
    if (videoSeconds > 0) {
      update.VIDEO_SECONDS_TOTAL = (res.VIDEO_SECONDS_TOTAL || 0) + videoSeconds;
      update.READ_SECONDS_TOTAL = (res.READ_SECONDS_TOTAL || 0) + Math.round(readMinutes * 60);
      update.LONGEST_VIDEO_SECONDS = Math.max(res.LONGEST_VIDEO_SECONDS || 0, videoSeconds);
    }
    // The first one only ever writes once, and it is the only date kept. The
    // count standing at that moment is written with it: on a profile that was
    // already running, "since" begins today while SUMMARIES_COUNT is already
    // in the hundreds, and a rate taken from the two would read sixty a day.
    if (!res.FIRST_SUMMARY_AT) {
      update.FIRST_SUMMARY_AT = Date.now();
      update.COUNT_AT_FIRST = res.SUMMARIES_COUNT || 0;
    }
    chrome.storage.local.set(update);
  });
}

function getClient(modelName, allProviders) {
  const provider = allProviders[modelName.toLowerCase()];
  if (!provider) throw new Error(`Unsupported model: ${modelName}`);
  return new provider.clientClass(provider);
}

// Is this provider set up well enough to be tried? A local custom endpoint is
// legitimately keyless: an empty string means "configured, no key needed",
// which is a different answer from never configured at all.
function configuredProviderIds(allProviders, storage) {
  return Object.keys(allProviders).filter((id) => hasCredential(allProviders[id], storage));
}

// Who is asked, first to last. An AI that said its plan is used up until a time
// that hasn't come waits at the end, so nobody sits through being told again.
function writersInOrder(allProviders, storage) {
  const ids = inOrder(configuredProviderIds(allProviders, storage), storage);
  const usedUp = ids.filter((id) => isUsedUp(storage[TROUBLE_KEY]?.[id]));
  return [...ids.filter((id) => !usedUp.includes(id)), ...usedUp];
}

// What stands in the way of an AI, for the settings page to show: a used-up
// plan, a sign-in or a key that stopped working. Null once it writes again.
async function noteTrouble(id, trouble) {
  const { [TROUBLE_KEY]: all = {} } = await chrome.storage.local.get([TROUBLE_KEY]);
  if (!trouble && !all[id]) return;
  const { [id]: _, ...rest } = all;
  await chrome.storage.local.set({ [TROUBLE_KEY]: trouble ? { ...rest, [id]: trouble } : rest });
}

// How a failure names the AI that was asked.
function describeAi(provider, credential) {
  return provider && {
    name: provider.name?.replace(/ subscription$/, ''),
    plan: !!provider.isLocal,
    direct: credential === SIGNED_IN,
    custom: !!provider.isCustom,
    signIn: provider.signIn
  };
}

// The AIs the panel offers when the one that was asked can't write the summary:
// that one, then every other that is set up and wasn't asked yet. Names, ids and
// the registry's own icons only. The others step in by themselves when one fails,
// so this is for one that goes quiet instead.
function writerChoices(allProviders, storage, tried, failed) {
  const others = configuredProviderIds(allProviders, storage).filter((id) => !tried.includes(id));
  if (!others.length) return [];
  return [failed, ...others].map((id) => ({
    id,
    name: allProviders[id].name || id,
    // From PROVIDERS and never from a saved endpoint: the panel draws it as HTML.
    icon: (Object.hasOwn(PROVIDERS, id) && PROVIDERS[id].svgIcon) || null,
    current: id === failed
  }));
}

// The built-in registry plus whatever custom endpoints the user has saved.
async function loadProviders() {
  const { CUSTOM_PROVIDERS } = await chrome.storage.local.get(['CUSTOM_PROVIDERS']);
  const allProviders = { ...PROVIDERS };
  for (const cp of CUSTOM_PROVIDERS || []) {
    allProviders[cp.id] = { ...cp, clientClass: OpenAICompatibleClient };
  }
  return allProviders;
}

// A custom endpoint is reachable only while its optional host permission is
// granted. Chrome answers a revoked one with an ordinary network failure, which
// the panel would report as "couldn't reach the provider" — a true statement
// that sends the user to check their connection instead of their settings.
async function hasEndpointPermission(provider) {
  const origin = endpointOrigin(provider);
  if (!origin) return true;   // built-in: declared in the manifest
  try {
    return await chrome.permissions.contains({ origins: [origin] });
  } catch {
    // No permissions API to ask (tests, older Chrome): let the request itself
    // decide rather than blocking a provider that may well work.
    return true;
  }
}

// --- Panel preferences -------------------------------------------------------
//
// The one thing the panel is allowed to know about settings. It gets the four
// display preferences it actually renders and a single boolean for whether any
// provider is set up — never a key, an endpoint, or even which providers exist.
// That boolean is all the old `storage.local.get(null)` in the panel was really
// asking for, and it cost every key in the profile to answer.

// Written from the page side, so each one is named and shape-checked here.
const WRITABLE_PANEL_PREFS = {
  summaryLength: {
    storageKey: 'SUMMARY_LENGTH',
    accepts: (value) => ['brief', 'standard', 'detailed'].includes(value)
  },
  // Offered on the aside itself, to someone who keeps opening it.
  asideStyle: { storageKey: 'ASIDE_STYLE', accepts: (value) => ASIDE_STYLES.includes(value) },
  asideMet: { storageKey: 'ASIDE_MET', accepts: (value) => value === true },
  // Picked in the walkthrough.
  skin: { storageKey: 'PANEL_SKIN', accepts: (value) => PANEL_THEMES.includes(value) }
};

// 'quiet' is Refined, the standard look. Anything else in the profile, such as
// the 'classic' look that is no longer offered, reads as Refined.
const PANEL_THEMES = ['quiet', 'glow', 'ink', 'studio', 'cards', 'marker'];
// Marker's pen: the one nearest the video's color, or always the same one.
const MARKER_PENS = ['video', 'yellow', 'green', 'pink', 'orange', 'aqua', 'lilac'];

// Where live asides come up, and how much of one shows on the video.
const ASIDE_PLACES = ['adaptive', 'video', 'panel'];
const ASIDE_STYLES = ['word', 'full'];

async function panelPrefs() {
  const allProviders = await loadProviders();
  const storage = await chrome.storage.local.get([
    'SUMMARY_LENGTH', 'THEME_PREF', 'PANEL_SKIN', 'MARKER_PEN', 'ASIDE_OFF', 'ASIDE_PLACE', 'ASIDE_STYLE', 'ASIDE_MET',
    'ASIDE_PICTURES',
    ...Object.values(allProviders).map((p) => p.storageKey)
  ]);
  const providerReady = configuredProviderIds(allProviders, storage).length > 0;
  return {
    summaryLength: storage.SUMMARY_LENGTH || 'standard',
    theme: storage.THEME_PREF || 'system',
    skin: PANEL_THEMES.includes(storage.PANEL_SKIN) ? storage.PANEL_SKIN : 'quiet',
    pen: MARKER_PENS.includes(storage.MARKER_PEN) ? storage.MARKER_PEN : 'video',
    asidePlace: storage.ASIDE_OFF === true ? 'off'
      : ASIDE_PLACES.includes(storage.ASIDE_PLACE) ? storage.ASIDE_PLACE : 'adaptive',
    asideStyle: ASIDE_STYLES.includes(storage.ASIDE_STYLE) ? storage.ASIDE_STYLE : 'word',
    // Whether a live aside has been seen. The first one ever opens itself.
    asideMet: storage.ASIDE_MET === true,
    asidePictures: storage.ASIDE_PICTURES !== false,
    // Whether generation is possible at all. When it isn't, the panel offers the
    // ways to connect an AI, which are the same for everyone.
    providerReady,
    ...(providerReady ? {} : { connect: await connectChoices() })
  };
}

// The tab the walkthrough is in is told a little differently.
const prefsFor = async (tabId, prefs) => ((await isTouring(tabId)) ? tourPrefs(prefs) : prefs);

// The AI that writes at the moment, or null when none is set up.
async function currentWriter() {
  const all = await loadProviders();
  const stored = await chrome.storage.local.get(['SELECTED_MODEL', 'AI_ORDER', ...Object.values(all).map((p) => p.storageKey)]);
  const provider = all[inOrder(configuredProviderIds(all, stored), stored)[0]];
  return provider ? { name: provider.name.replace(/ (API|subscription)$/, ''), svgIcon: provider.svgIcon } : null;
}

async function setPanelPref(name, value) {
  // Own properties only: a name like "constructor" would otherwise resolve to
  // something inherited and be treated as a writable preference.
  const pref = Object.hasOwn(WRITABLE_PANEL_PREFS, String(name))
    ? WRITABLE_PANEL_PREFS[name] : null;
  if (!pref || !pref.accepts(value)) {
    console.warn(`Refused panel preference write: ${name}`);
    return false;
  }
  await chrome.storage.local.set({ [pref.storageKey]: value });
  return true;
}

// Push the same payload to every open YouTube tab. This replaces the panel's
// own storage.onChanged listener, which no longer fires now that the store is
// restricted to trusted contexts.
async function broadcastPanelPrefs() {
  try {
    const prefs = await panelPrefs();
    const tabs = await chrome.tabs.query({ url: '*://*.youtube.com/*' });
    await Promise.all(tabs.map(async (tab) =>
      tab.id ? sendTabMessage(tab.id, { action: 'PREFS_CHANGED', prefs: await prefsFor(tab.id, prefs) }) : null));
  } catch (err) {
    console.warn('Could not broadcast panel preferences:', err?.message);
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  // Keys and the custom-provider list change what `providerReady` answers; the
  // rest are the preferences the panel renders directly.
  const relevant = Object.keys(changes).some((key) =>
    key.endsWith('_API_KEY') || key.endsWith('_SUBSCRIPTION') || key === 'CUSTOM_PROVIDERS' ||
    ['SUMMARY_LENGTH', 'THEME_PREF', 'PANEL_SKIN', 'MARKER_PEN', 'ASIDE_OFF', 'ASIDE_PLACE', 'ASIDE_STYLE', 'ASIDE_PICTURES'].includes(key));
  if (relevant) {
    broadcastPanelPrefs();
    refreshActionBadge();
  }
});

// Is this message from the YouTube page itself, in its top frame? Origin and
// frame are the parts of `sender` that identify who is talking, and neither can
// change without a real navigation, so they are safe to read from `sender.url`.
// The video id is not: see tabVideoId below.
function isYouTubeTopFrame(sender) {
  if (!sender?.tab?.id || sender.frameId !== 0) return false;
  try {
    const url = new URL(sender.url || '');
    if (!['https:', 'http:'].includes(url.protocol)) return false;
    return url.hostname === 'youtube.com' || url.hostname.endsWith('.youtube.com');
  } catch {
    return false;
  }
}

// A page of the extension itself, such as settings.
const isOwnPage = (sender) => typeof sender?.url === 'string' && sender.url.startsWith(chrome.runtime.getURL(''));

// The video the tab is actually showing, asked of the browser rather than of
// the message.
//
// `sender.url` is the URL the content script's context was created with, and
// YouTube moves between videos in the page without creating a new one. From the
// second video of a session onwards it therefore names the video the user
// *arrived* on, not the one on screen — so reading the id from it made every
// generation after an in-page navigation look like it had been started for
// somebody else's video. That is the "The video changed" the panel kept showing
// until the page was reloaded, and reloading "fixed" it only because a reload
// is the one thing that rebuilds the context. tabs.get() reports the tab's last
// committed URL, which does follow those navigations.
async function tabVideoId(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    const url = new URL(tab.url || tab.pendingUrl || '');
    if (!(url.hostname === 'youtube.com' || url.hostname.endsWith('.youtube.com'))) return null;
    if (url.pathname !== '/watch') return null;
    return url.searchParams.get('v');
  } catch {
    return null;
  }
}

// Handle messages from content script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'GET_PLAYER_CAPTIONS') {
    getPlayerCaptions(request, sender).then(sendResponse).catch(() => {
      sendResponse({ success: false, error: 'Could not read player captions. Please refresh and try again.' });
    });
    return true;
  }
  if (request.action === "OPEN_OPTIONS") {
    // The panel asks for the setup flow by name while its button reads "Set up",
    // so someone who has never configured anything lands on the three-screen
    // flow rather than the full settings page.
    // An aside on the video leads to the settings for live asides, and a used-up
    // allowance with nothing to switch to leads to the list of AIs.
    // A problem with one AI leads to that AI's card, open at its key for 'key'.
    // 'connect' goes straight to the first step of connecting the one named.
    let view = ['setup', 'asides', 'ai', 'key', 'connect'].includes(request.view) ? `#${request.view}` : '';
    if (/^#(ai|key|connect)$/.test(view) && typeof request.provider === 'string') view += `=${encodeURIComponent(request.provider)}`;
    chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html') + view });
    return;
  }
  if (request.action === 'SIGN_IN_CHATGPT') {
    // From the panel or from the settings page. It opens OpenAI's own window;
    // how it ended is sent as CHATGPT_SIGN_IN.
    if (isYouTubeTopFrame(sender) || isOwnPage(sender)) {
      openChatGPTSignIn(sender.tab, {
        keepOrder: request.keepOrder === true && isOwnPage(sender),
        fromPopup: !sender.tab && isOwnPage(sender)
      }).catch((err) => console.warn('Sign-in window not opened:', err?.message));
    }
    return;
  }
  if (request.action === 'WALKTHROUGH') {
    // Only the one tab the walkthrough was opened in is answered.
    const tabId = sender.tab?.id;
    if (!isYouTubeTopFrame(sender)) return;
    isTouring(tabId)
      .then((touring) => (touring ? answerWalkthrough(request, tabId, { current: currentWriter, savePref: setPanelPref }) : null))
      .then(sendResponse)
      .catch((err) => { console.warn('Walkthrough:', err?.message); sendResponse(null); });
    return true;
  }
  if (request.action === 'REPLAY_WALKTHROUGH') {
    if (isOwnPage(sender)) openWalkthrough().catch((err) => console.warn('Walkthrough not opened:', err?.message));
    return;
  }
  if (request.action === "KEYS_CHANGED") {
    // Sent by the settings page after a save or delete. The storage listener
    // above already covers it; this keeps the update immediate and reaches
    // every YouTube tab rather than only the active one.
    broadcastPanelPrefs();
    return;
  }
  if (request.action === "GET_PANEL_PREFS") {
    // Only the panel asks, and only the panel's own page may be answered.
    if (!isYouTubeTopFrame(sender)) return;
    panelPrefs().then((prefs) => prefsFor(sender.tab.id, prefs)).then(sendResponse).catch((err) => {
      console.warn('Could not read panel preferences:', err?.message);
      sendResponse(null);
    });
    return true;
  }
  if (request.action === "GET_DETAIL_ESTIMATE") {
    // The panel draws its density field from these counts. The arithmetic lives
    // in constants.js beside the prompt that consumes it, so the picture the
    // panel shows and the request it will send can't drift apart.
    if (!isYouTubeTopFrame(sender)) return;
    sendResponse(detailEstimate(request.durationMinutes));
    return;
  }
  if (request.action === "SET_PANEL_PREF") {
    if (isYouTubeTopFrame(sender)) {
      setPanelPref(request.name, request.value)
        .catch((err) => console.warn('Preference write failed:', err?.message));
    }
    return;
  }
  if (request.action === "CANCEL_ANALYSIS") {
    // The panel gave up (navigation, or its own timeout). Stop the provider
    // call rather than letting it finish into a page that has moved on.
    const tabId = sender.tab?.id;
    if (tabId) {
      const entry = activeRequests.get(tabId);
      const stopped = abortRequest(tabId, { requestId: request.requestId, videoId: request.videoId });
      if (stopped) console.log(`Cancelled analysis in tab ${tabId} (${request.reason || 'no reason given'})`);
      // The panel only knows that nothing arrived. Which AI went quiet, and
      // which others could take over, is known here.
      if (stopped && request.reason === 'timeout' && isYouTubeTopFrame(sender)) {
        timeoutFailure(entry).then(sendResponse, () => sendResponse(null));
        return true;
      }
    }
    return;
  }
  if (request.action === 'START_TAKEAWAYS') {
    startTakeaways(request, sender, sendResponse).catch((err) => {
      console.warn('Unhandled error in startTakeaways:', err);
      sendResponse({ success: false, error: classifyError(err, { stage: 'generation', what: 'takeaways' }) });
    });
    return true;
  }
  if (request.action === 'CANCEL_TAKEAWAYS') {
    if (sender.tab?.id) stopTakeaways(sender.tab.id, request.requestId);
    return;
  }
  if (request.action === "START_ANALYSIS") {
    // Resolving which video the tab is on is asynchronous, so the port has to
    // be held open for the response.
    startAnalysis(request, sender, sendResponse);
    return true;
  }
});

async function timeoutFailure({ asked }) {
  const error = classifyError({ code: ERROR_CODES.TIMEOUT, message: 'No response for two minutes.' }, asked || { stage: 'transcript' });
  error.writers = asked?.writers || [];
  return { error };
}

// Bind a generation to the tab that asked for it — not to whichever tab happens
// to be active, which stops being the same one as soon as the user switches
// tabs mid-run — and refuse it if the panel's claim doesn't match the video the
// browser says that tab is showing.
async function startAnalysis(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const videoId = isYouTubeTopFrame(sender) ? await tabVideoId(tabId) : null;
  if (!videoId || (request.videoId && request.videoId !== videoId)) {
    sendResponse({
      success: false,
      error: classifyError(
        { message: 'The page moved away from this video before generation started.', code: ERROR_CODES.VIDEO_CHANGED },
        { stage: 'setup' })
    });
    return;
  }

  const requestId = request.requestId || `bg-${Date.now()}`;
  const existing = activeRequests.get(tabId);
  if (existing && existing.videoId === videoId && existing.requestId !== requestId) {
    // One generation per video per tab: a duplicate click must not start a
    // second run whose result would race the first one back.
    sendResponse({
      success: false,
      error: classifyError(
        { message: 'A summary is already being generated for this video.', code: ERROR_CODES.BUSY },
        { stage: 'setup' })
    });
    return;
  }

  // handleAnalysis claims the tab synchronously (beginRequest runs before its
  // first await), so the duplicate check above cannot be raced from here.
  // The panel cannot read settings, so which AI writes is resolved from storage
  // inside handleAnalysis. It names one only when the user picked it there.
  const binding = { tabId, videoId, requestId };
  if (isTourVideo(videoId) && await isTouring(tabId)) {
    await writeTour(binding, sendResponse);
    return;
  }
  handleAnalysis(binding, sendResponse, request.length, request.writer).catch(err => {
    console.warn('Unhandled error in handleAnalysis:', err);
    endRequest(tabId, requestId);
    sendResponse({ success: false, error: classifyError(err, { stage: 'generation' }) });
  });
}

// The walkthrough's summary is written already. It reaches the panel through the
// same messages as any other, and like any other belongs to its request.
async function writeTour(binding, sendResponse) {
  const { tabId, videoId, requestId } = binding;
  beginRequest(binding);
  const stale = () => !isCurrent(tabId, requestId);
  try {
    const summary = await playTour({ send: (phase, data) => sendProgress(binding, phase, data ? { data } : {}), stale });
    if (!summary) { sendResponse({ success: false, cancelled: true }); return; }
    const meta = {
      videoId, requestId, provider: null, modelId: null, length: 'standard', language: 'en',
      points: summary.points, writer: 'AI', highlights: null, generatedAt: Date.now(),
      // Written in advance like the summary, except that nobody wrote any.
      takeaways: false
    };
    await sendTabMessage(tabId, { action: 'RENDER_TIMESTAMPS', data: summary.text, requestId, videoId, meta });
    sendResponse({ success: true, data: summary.text, meta });
  } finally {
    endRequest(tabId, requestId);
  }
}

// Every AI there is, and what is stored about them.
//
// Which one to use is a stored setting, read here rather than in the panel: the
// page side has no access to settings and no business knowing which providers are
// configured.
//
// `switchTo` is another AI picked in the panel. It is the same choice as "Let it
// write" in settings, so it is saved there, and only one that is set up is
// accepted. Asking for it by name also means trying it, used up or not.
async function readSetup(switchTo) {
  const allProviders = await loadProviders();
  const storage = await chrome.storage.local.get([
    'SUMMARY_LENGTH', 'SELECTED_MODEL', 'AI_ORDER', TROUBLE_KEY,
    ...Object.values(allProviders).flatMap((p) => [p.storageKey, `${p.id}_MODEL`])
  ]);
  const picked = typeof switchTo === 'string' && Object.hasOwn(allProviders, switchTo)
    && hasCredential(allProviders[switchTo], storage) ? switchTo : null;
  if (picked) {
    await chrome.storage.local.set({ SELECTED_MODEL: picked });
    await noteTrouble(picked, null);
    storage.SELECTED_MODEL = picked;
    if (storage[TROUBLE_KEY]) delete storage[TROUBLE_KEY][picked];
  }
  return { allProviders, storage };
}

async function handleAnalysis(binding, sendResponse, length, switchTo) {
  const { tabId, videoId, requestId } = binding;

  const entry = beginRequest(binding);
  const signal = entry.controller.signal;
  // True once this generation has been superseded, cancelled, or the tab has
  // navigated. Checked at every boundary so obsolete work stops quietly rather
  // than reporting into a panel that has moved on.
  const stale = () => !isCurrent(tabId, requestId);
  // Answering even a cancelled run matters: an unanswered sendResponse closes
  // the message port with an error, which the panel would otherwise read as the
  // extension having reloaded.
  const cancelled = () => {
    endRequest(tabId, requestId);
    sendResponse({ success: false, cancelled: true });
  };

  // Declared out here so the catch below can still report which provider and
  // model the request was using when it failed.
  let resolvedModel = null;
  let summaryOptions = null;

  try {
    const { allProviders, storage } = await readSetup(switchTo);
    if (stale()) return cancelled();

    // Resolve the summary "Detail" preset: explicit request wins, then the
    // persisted preference, then the standard default. Passed to every callAPI.
    summaryOptions = { length: length || storage.SUMMARY_LENGTH || 'standard' };

    // 2. Who may write this one, in order: the AI that was picked, then the
    // others as they were put in settings. When one can't, the next steps in.
    const candidates = writersInOrder(allProviders, storage);
    if (candidates.length === 0) {
      await failAnalysis(binding, sendResponse,
        { message: 'No API key found. Please set one in settings.', code: ERROR_CODES.NO_KEY },
        { stage: 'setup', detail: summaryOptions.length });
      return;
    }
    resolvedModel = candidates[0];
    console.log(`Provider order: ${candidates.join(' -> ')}`);

    // 3. Fetch transcript (once, reused for every candidate)
    console.log('Sending PROGRESS_UPDATE: extracting');
    await sendProgress(binding, "extracting");
    if (stale()) return cancelled();

    console.log('Fetching transcript...');
    const transcriptResponse = await getClient(resolvedModel, allProviders)
      .fetchTranscriptWithRetry(tabId, videoId, 3, { signal });
    console.log('Transcript fetched successfully:', transcriptResponse?.success);
    if (stale()) return cancelled();

    if (!transcriptResponse || !transcriptResponse.success) {
      await failAnalysis(binding, sendResponse,
        transcriptResponse || { message: "Could not connect to page.", code: ERROR_CODES.CAPTIONS_UNREADABLE },
        { stage: 'transcript', detail: summaryOptions.length });
      return;
    }

    // Keep the transcript's cues, not just its length: they are what every
    // summary timestamp is checked against before the panel is allowed to show
    // it, and the last one is the video's own end time.
    const cues = parseTranscriptCues(transcriptResponse.data);
    summaryOptions.durationMinutes = cues.length ? cues[cues.length - 1].seconds / 60 : null;
    console.log(`Transcript cues: ${cues.length}, duration (min): ${summaryOptions.durationMinutes}`);

    // What the panel draws the video from while it waits. Sent before anything
    // else is asked for, so the wait has something true in it from the start.
    const writer = allProviders[resolvedModel].name.replace(/ subscription$/, '');
    await sendProgress(binding, "transcript", {
      data: { ...transcriptShape(cues), writer, usual: await usualSeconds(resolvedModel, summaryOptions.length) }
    });

    // The uploader's title and description, as background for the summary.
    summaryOptions.video = await getVideoDetails(tabId, videoId);
    if (stale()) return cancelled();
    console.log(`Video details: ${summaryOptions.video ? 'sent with the transcript' : 'not available'}`);

    // Long videos are summarised in windows rather than in one request; an
    // empty plan means this one is short enough to go whole. The plan depends
    // on the provider (see `windowing` in providers.js), so it is made per
    // candidate below.
    const planFor = (provider) => {
      const plan = planWindows(transcriptResponse.data, cues, provider.windowing || {});
      if (plan.length) {
        console.log(`Windowing into ${plan.length} parts for ${provider.id}: ` +
          plan.map((w) => `${w.startLabel}-${w.endLabel}`).join(', '));
      }
      return plan;
    };

    // 4. Call each candidate in turn until one produces a summary that
    //    validates against the transcript.
    console.log('Sending PROGRESS_UPDATE: calling_api');
    await sendProgress(binding, "calling_api");
    if (stale()) return cancelled();

    let summary = null;
    let checker = null;
    const failures = [];
    let stopDraft = () => {};

    for (let i = 0; i < candidates.length; i++) {
      const providerId = candidates[i];
      const provider = allProviders[providerId];
      resolvedModel = providerId;
      summaryOptions.modelId = storage[`${providerId}_MODEL`] || provider.defaultModel;
      // What a failure from here on is about, kept for the panel's own timeout.
      entry.asked = {
        stage: 'generation', provider: providerId, model: summaryOptions.modelId, detail: summaryOptions.length,
        ai: describeAi(provider, storage[provider.storageKey]),
        writers: writerChoices(allProviders, storage, candidates.slice(0, i + 1), providerId)
      };

      if (i > 0) {
        console.log(`Falling back to ${providerId}...`);
        await sendProgress(binding, "calling_api", { message: `${provider.name.replace(/ (API|subscription)$/, '')} is stepping in` });
      }
      if (stale()) return cancelled();

      try {
        // A custom endpoint whose optional permission was declined or later
        // revoked cannot be fetched. Say so plainly instead of letting Chrome
        // report it as an unreachable network.
        if (!(await hasEndpointPermission(provider))) {
          throw apiError(ERROR_CODES.PERMISSION,
            `Chrome has not granted access to the endpoint saved for ${provider.name}.`);
        }
        if (stale()) return cancelled();
        console.log(`Calling ${providerId} API with model ${summaryOptions.modelId}...`);
        const client = getClient(providerId, allProviders);
        const apiKey = storage[provider.storageKey];
        // A streaming client reports each chunk it receives. Forwarded at most
        // every few seconds, that keeps the panel's idle timeout from cutting
        // off a model that is visibly still writing.
        let lastBeat = 0;
        const onActivity = () => {
          const now = Date.now();
          if (now - lastBeat < 5000 || stale()) return;
          lastBeat = now;
          sendProgress(binding, "alive").catch(() => {});
        };
        const windows = planFor(provider);
        const { onText, stop } = draftSender(binding, stale,
          createDraft({ cues, video: summaryOptions.video, parts: windows.length }));
        stopDraft = stop;
        const askedAt = Date.now();
        const reply = windows.length
          ? await generateWindowed(client, apiKey, windows, {
              ...summaryOptions, signal, onActivity, onText,
              concurrency: provider.windowing?.concurrency,
              partCache: partCacheFor(JSON.stringify({ videoId, providerId, ...summaryOptions }))
            },
              (message) => sendProgress(binding, "calling_api", { message }),
              stale)
          : await callWithRetries(
              () => client.callAPI(apiKey, transcriptResponse.data, { ...summaryOptions, signal, onActivity, onText: (text) => onText(0, text) }),
              {
                shouldStop: stale,
                signal,
                label: providerId,
                onWait: (code, ms) => sendProgress(binding, "calling_api", { message: retryMessage(code, ms) })
              });
        stopDraft();
        if (stale()) return cancelled();
        if (!windows.length) noteSeconds(providerId, summaryOptions.length, (Date.now() - askedAt) / 1000).catch(() => {});

        // A reply is not a summary until its timestamps have been checked
        // against the cues above. Anything empty, cut off, unparseable or
        // timestamped against another timeline is refused here, before the
        // panel is told the run succeeded.
        const validated = validateSummary(reply?.text ?? reply, cues, { finishReason: reply?.finishReason, windowed: windows.length > 0, video: summaryOptions.video });
        validated.warnings.forEach((warning) => console.warn(`[${providerId}] ${warning}`));
        await coverOpening(validated, cues, async (instruction, opening) => {
          await sendProgress(binding, "calling_api", { message: 'Adding the opening' });
          return client.callAPI(apiKey, opening, {
            modelId: summaryOptions.modelId, instruction, onActivity,
            signal: AbortSignal.any([signal, AbortSignal.timeout(OPENING_TIMEOUT_MS)])
          });
        }, { length: summaryOptions.length, video: summaryOptions.video });
        if (stale()) return cancelled();
        if (windows.length) {
          await sendProgress(binding, "calling_api", { message: 'Writing the overview' });
          await addOverview(validated, (instruction, points) => client.callAPI(apiKey, points, {
            modelId: summaryOptions.modelId, instruction, onActivity,
            signal: AbortSignal.any([signal, AbortSignal.timeout(OVERVIEW_TIMEOUT_MS)])
          }));
          if (stale()) return cancelled();
        }
        summary = validated;
        checker = [client, apiKey];
        noteTrouble(providerId, null).catch(() => {});
        break;
      } catch (apiErr) {
        stopDraft();
        if (stale()) return cancelled();
        console.warn(`${providerId} failed:`, apiErr.message);
        failures.push({ error: apiErr, asked: entry.asked });
        const trouble = troubleFrom(apiErr, provider);
        if (trouble) await noteTrouble(providerId, trouble);
      }
    }

    if (!summary) {
      // What went wrong with the AI that was picked is the actionable problem,
      // whoever was asked first. Everything that is set up has been tried.
      const [first] = inOrder(candidates, storage);
      const failure = failures.find(({ asked }) => asked.provider === first) || failures[0];
      await failAnalysis(binding, sendResponse, failure.error, { ...failure.asked, writers: [] });
      return;
    }

    console.log(`Summary validated: ${summary.points.length} points, ${summary.dropped} dropped` +
      (summary.largestGap ? `, widest uncovered stretch ${Math.round(summary.largestGap.seconds / 60)} min` : ''));
    if (stale()) return cancelled();

    // The takeaways start from what is in hand here, if they are asked for.
    keepSource(tabId, videoId, {
      transcript: transcriptResponse.data, video: summaryOptions.video, nameLines: summary.nameLines, fixes: null, written: summary.text
    });

    // Count this successful generation + accumulate estimated time saved.
    recordSummaryStat(summary.text, summaryOptions.durationMinutes, summary.points.length);

    // 5. Send the validated summary to the content script to render, tagged
    //    with the request that produced it and the settings it was made under.
    const meta = {
      videoId,
      requestId,
      provider: resolvedModel,
      modelId: summaryOptions.modelId,
      length: summaryOptions.length,
      language: summaryOptions.language || 'en',
      points: summary.points.length,
      // How the panel names the model: a subscription's own default has no name
      // of its own to show.
      writer: summaryOptions.modelId === 'default'
        ? allProviders[resolvedModel].name.replace(/ subscription$/, '') : summaryOptions.modelId,
      highlights: planHighlights(summary, cues),
      generatedAt: Date.now()
    };
    console.log('Sending RENDER_TIMESTAMPS');
    await sendTabMessage(tabId, {
      action: "RENDER_TIMESTAMPS",
      data: summary.text,
      requestId,
      videoId,
      meta
    });
    if (stale()) return cancelled();

    // 6. Send response
    console.log('Sending success response');
    endRequest(tabId, requestId);
    sendResponse({ success: true, data: summary.text, model: resolvedModel, meta });

    // The first summary of their own prints itself on the ticket they made.
    setTimeout(() => printTicket(tabId, {
      title: summaryOptions.video?.title, durationMinutes: summaryOptions.durationMinutes,
      writer: allProviders[resolvedModel].name.replace(/ (API|subscription)$/, '')
    }).catch((err) => console.warn('Ticket not printed:', err?.message)), 900);

    // 7. The asides get a second look, with the summary already on screen.
    sendCheckedAsides(binding, summary, cues, ...checker, summaryOptions);
  } catch (err) {
    if (stale()) {
      // Superseded or cancelled: the abort is the expected outcome, not a
      // failure the user needs to see.
      console.log('Analysis stopped before completion:', err.message);
      cancelled();
      return;
    }
    console.warn('Error in handleAnalysis:', err.message, err.stack);
    await failAnalysis(binding, sendResponse, err, {
      stage: 'generation', provider: resolvedModel,
      model: summaryOptions?.modelId, detail: summaryOptions?.length
    });
  } finally {
    // Safety net for any path that returned without releasing the claim.
    endRequest(tabId, requestId);
  }
}

// --- Takeaways ---------------------------------------------------------------
//
// Asked for only when the Takeaways tab is opened, so a plan is never spent on
// what nobody reads. A run belongs to its tab, video and request like a summary
// does, and goes on beside one: neither stops the other.
const takeawayRuns = new Map();   // tabId -> { requestId, videoId, controller }
const TAKEAWAYS_TIMEOUT_MS = 240000;

function stopTakeaways(tabId, requestId) {
  const run = takeawayRuns.get(tabId);
  if (!run || (requestId && run.requestId !== requestId)) return;
  run.controller.abort();
  takeawayRuns.delete(tabId);
}

// The transcript of the last summary in a tab and the names it put right. The tab
// is often opened minutes later, when this worker has been asleep and forgotten
// everything. Session storage is closed to pages and gone with the browser.
const sourceKey = (tabId) => `TAKEAWAYS_SOURCE_${tabId}`;
async function readSource(tabId, videoId) {
  const kept = (await chrome.storage.session?.get?.(sourceKey(tabId)))?.[sourceKey(tabId)];
  return kept?.videoId === videoId ? kept : null;
}
async function keepSource(tabId, videoId, change) {
  try {
    const kept = change.transcript ? {} : await readSource(tabId, videoId);
    if (kept) await chrome.storage.session?.set?.({ [sourceKey(tabId)]: { ...kept, ...change, videoId } });
  } catch (err) {
    // Only costs reading the captions again.
    console.warn('Transcript not kept for the takeaways:', err?.message);
  }
}

async function startTakeaways(request, sender, sendResponse) {
  const tabId = sender.tab?.id;
  const videoId = isYouTubeTopFrame(sender) ? await tabVideoId(tabId) : null;
  if (!videoId || request.videoId !== videoId || !request.requestId) {
    sendResponse({ success: false, error: classifyError(apiError(ERROR_CODES.VIDEO_CHANGED, 'The page moved away from this video.'), { stage: 'setup' }) });
    return;
  }
  stopTakeaways(tabId);
  const run = { requestId: request.requestId, videoId, controller: new AbortController() };
  takeawayRuns.set(tabId, run);
  const { signal } = run.controller;
  const stale = () => signal.aborted || takeawayRuns.get(tabId) !== run;
  const tell = (phase, data) => (stale() ? null
    : sendTabMessage(tabId, { action: 'TAKEAWAYS', phase, data, requestId: run.requestId, videoId }));
  let asked = { stage: 'setup', what: 'takeaways' };

  try {
    const { allProviders, storage } = await readSetup(request.writer);
    const candidates = writersInOrder(allProviders, storage);
    if (!candidates.length) throw apiError(ERROR_CODES.NO_KEY, 'No API key found. Please set one in settings.');

    let source = await readSource(tabId, videoId);
    if (!source) {
      asked = { stage: 'transcript', what: 'takeaways' };
      const reply = await getClient(candidates[0], allProviders).fetchTranscriptWithRetry(tabId, videoId, 3, { signal });
      if (!reply?.success) throw reply || apiError(ERROR_CODES.CAPTIONS_UNREADABLE, 'Could not connect to page.');
      source = { transcript: reply.data, video: await getVideoDetails(tabId, videoId) };
      await keepSource(tabId, videoId, source);
    }
    if (stale()) return sendResponse({ success: false, cancelled: true });
    const cues = parseTranscriptCues(source.transcript);

    // One request, to the first AI that can answer it. Requests run side by side,
    // so an AI that fails one of them is passed over by all that follow.
    let turn = 0;
    const failures = [];
    let lastBeat = 0;
    const onActivity = () => {
      if (Date.now() - lastBeat < 5000) return;
      lastBeat = Date.now();
      tell('alive');
    };
    const askWriter = async (id, { instruction, input, label, read, onText }) => {
      const provider = allProviders[id];
      if (!(await hasEndpointPermission(provider))) {
        throw apiError(ERROR_CODES.PERMISSION, `Chrome has not granted access to the endpoint saved for ${provider.name}.`);
      }
      const client = getClient(id, allProviders);
      const once = () => callWithRetries(async () => {
        const reply = await client.callAPI(storage[provider.storageKey], input, {
          modelId: storage[`${id}_MODEL`] || provider.defaultModel, instruction, onActivity,
          durationMinutes: cues.length ? cues[cues.length - 1].seconds / 60 : null,
          onText: (text) => { if (!stale()) onText?.(text); },
          signal: AbortSignal.any([signal, AbortSignal.timeout(TAKEAWAYS_TIMEOUT_MS)])
        });
        assertFinished(reply?.finishReason, 'takeaways');
        return read(unwrap(reply?.text ?? reply));
      }, { shouldStop: stale, signal, label, onWait: () => tell('alive') });
      // A reply in the wrong shape is usually right the second time.
      return once().catch((err) => {
        if (err?.code !== ERROR_CODES.BAD_OUTPUT || stale()) throw err;
        console.warn(`${label}: ${err.message} Asking once more.`);
        return once();
      });
    };
    const ask = async (question) => {
      for (;;) {
        const mine = turn;
        const id = candidates[mine];
        if (!id) throw failures[0].error;
        try {
          return await askWriter(id, question);
        } catch (thrown) {
          if (stale()) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
          // Stopped, and not by anyone here: the time for one request ran out.
          const err = ['AbortError', 'TimeoutError'].includes(thrown?.name)
            ? apiError(ERROR_CODES.TIMEOUT, `No whole answer in ${TAKEAWAYS_TIMEOUT_MS / 60000} minutes.`) : thrown;
          console.warn(`${question.label}: ${id} failed:`, err?.message);
          if (turn !== mine) continue;
          turn++;
          failures.push({ error: err, asked: {
            stage: 'generation', what: 'takeaways', provider: id,
            model: storage[`${id}_MODEL`] || allProviders[id].defaultModel,
            ai: describeAi(allProviders[id], storage[allProviders[id].storageKey])
          } });
          asked = failures[0].asked;
          const trouble = troubleFrom(err, allProviders[id]);
          if (trouble) await noteTrouble(id, trouble);
        }
      }
    };

    // Drafts come with every few words. The panel hears a few a second.
    let waiting = null;
    let timer = null;
    const flush = () => { clearTimeout(timer); timer = null; if (waiting) tell(...waiting); waiting = null; };
    const report = (phase, data) => {
      waiting = [phase, data];
      if (phase === 'written') flush();
      else timer ??= setTimeout(flush, DRAFT_EVERY_MS);
    };
    try {
      const provider = allProviders[candidates[0]];
      const data = await writeTakeaways({ ...source, cues }, ask, report, {
        concurrency: provider.windowing?.concurrency || WINDOW_CONCURRENCY,
        kept: partCacheFor(JSON.stringify({ takeaways: videoId }))
      });
      if (stale()) return sendResponse({ success: false, cancelled: true });
      waiting = null;
      sendResponse({ success: true, data });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    if (stale() || err?.name === 'AbortError') return sendResponse({ success: false, cancelled: true });
    sendResponse({ success: false, error: await explainFailure(err, asked) });
  } finally {
    if (takeawayRuns.get(tabId) === run) takeawayRuns.delete(tabId);
  }
}
