// background/connect.js
//
// Connecting an AI from inside YouTube, in as few steps as each one allows.
//
//   ChatGPT        one sign-in window, OpenAI's own.
//   Claude, Gemini and Codex apps on this computer answer by themselves once
//                  the helper in native-host/ is there.
//   API keys       pasted into options/key.html, a page of the extension shown
//                  inside YouTube's. YouTube's own scripts can't see into it.
//
// Nothing here answers with a key, a token or an account: only with what worked.

import { PROVIDERS, pickModel } from '../scripts/providers.js';
import { beginSignIn, finishSignIn, isCallback, SIGNED_IN } from '../scripts/chatgpt-sign-in.js';
import { classifyError } from '../scripts/errors.js';

const PENDING_KEY = 'CHATGPT_SIGN_IN_PENDING';
const CHATGPT = PROVIDERS.chatgpt_subscription;
const PLANS = Object.values(PROVIDERS).filter((p) => p.isLocal);

// --- Signing in with ChatGPT -------------------------------------------------
//
// The person may take minutes, and the worker can stop and start meanwhile. So
// the attempt waits in session storage, and what ends it is a browser event.

const readPending = async () => (await chrome.storage.session.get(PENDING_KEY))[PENDING_KEY] || null;

// `keepOrder` is for the settings page, where a new AI steps in after the others.
// `fromPopup` is for the toolbar popup, which closes as the window opens and has
// no tab to be told in: it is opened again when the sign-in is over.
export async function openChatGPTSignIn(tab, { keepOrder = false, fromPopup = false } = {}) {
  const before = await readPending();
  const { url, attempt } = await beginSignIn();
  const size = { width: 520, height: 780 };
  let opened = null, around = null;
  try {
    around = tab?.windowId ? await chrome.windows.get(tab.windowId)
      : fromPopup ? await chrome.windows.getLastFocused() : null;
    const popup = await chrome.windows.create({
      url, type: 'popup', ...size,
      ...(around?.width ? {
        left: Math.round(around.left + (around.width - size.width) / 2),
        top: Math.round(around.top + Math.max(0, (around.height - size.height) / 2))
      } : {})
    });
    opened = popup?.tabs?.[0]?.id ?? (await chrome.tabs.query({ windowId: popup.id }))[0]?.id;
  } catch { /* A browser without pop-up windows: an ordinary tab does as well. */ }
  opened ??= (await chrome.tabs.create({ url })).id;
  await chrome.storage.session.set({ [PENDING_KEY]: { attempt, tabId: opened, askedBy: tab?.id ?? null, keepOrder, fromPopup: fromPopup ? around?.id ?? null : null } });
  // Asked twice: only the newest window counts.
  if (before && before.tabId !== opened) chrome.tabs.remove(before.tabId).catch(() => {});
}

async function endSignIn({ askedBy, fromPopup }, result) {
  const message = { action: 'CHATGPT_SIGN_IN', ...result };
  // The settings page and the YouTube tab hear it in different ways.
  chrome.runtime.sendMessage(message)?.catch?.(() => {});
  if (askedBy != null) {
    chrome.tabs.update(askedBy, { active: true })?.catch?.(() => {});
    await chrome.tabs.sendMessage(askedBy, message).catch(() => {});
  }
  if (fromPopup != null && !result.closed) await showPopupAgain(fromPopup, result);
}

// Where the popup finds what went wrong with a sign-in it started.
export const PROBLEM_KEY = 'CHATGPT_SIGN_IN_PROBLEM';

async function showPopupAgain(windowId, { ok, message }) {
  if (!ok) await chrome.storage.session.set({ [PROBLEM_KEY]: message });
  try {
    await chrome.windows.update(windowId, { focused: true });
    await chrome.action.openPopup({ windowId });
  } catch {
    // Not every browser lets an extension open its own popup. Settings says the same.
    await chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html#ai') }).catch(() => {});
  }
}

export async function onSignInTabUpdated(tabId, url) {
  if (!url?.startsWith('http://127.0.0.1:')) return;
  const pending = await readPending();
  if (!isCallback(url, pending?.attempt)) return;
  // Taken before anything else, so that closing the window isn't read as giving up.
  await chrome.storage.session.remove(PENDING_KEY);
  chrome.tabs.remove(tabId).catch(() => {});
  try {
    await finishSignIn(pending.attempt, url);
    await (pending.keepOrder ? saveCredential : chooseAi)(CHATGPT, SIGNED_IN);
    await endSignIn(pending, { ok: true });
  } catch (err) {
    console.warn('ChatGPT sign-in failed:', err?.message);
    await endSignIn(pending, { ok: false, declined: !!err?.declined, message: signInProblem(err) });
  }
}

export async function onSignInTabRemoved(tabId) {
  const pending = await readPending();
  if (pending?.tabId !== tabId) return;
  await chrome.storage.session.remove(PENDING_KEY);
  await endSignIn(pending, { ok: false, closed: true });
}

function signInProblem(err) {
  if (err?.declined) return 'ChatGPT was not given permission to use your plan. Sign in again and allow it.';
  const { code } = classifyError(err);
  if (code === 'network') return "OpenAI couldn't be reached. Check your connection and try again.";
  if (code === 'provider_down') return "OpenAI's sign-in is having trouble. Try again in a minute.";
  if (/different ChatGPT account/.test(err?.message)) return err.message;
  return "The sign-in didn't finish. Try once more.";
}

// --- Apps on this computer ---------------------------------------------------

const INSTALLER = 'https://raw.githubusercontent.com/priyank1205/youtube-timestamped-summary/main/native-host/install.sh';

/** The line that installs the helper, run once in Terminal. Null where there is none: it is Mac only. */
export async function installLine() {
  const { os } = await chrome.runtime.getPlatformInfo();
  return os === 'mac' ? `curl -fsSL ${INSTALLER} | bash -s ${chrome.runtime.id}` : null;
}

/**
 * The ways to connect a first AI, for the panel and the popup to offer: names,
 * icons and a few words, all of them written here. The helper is Mac only, so
 * elsewhere Claude and Gemini go by key.
 */
export async function connectChoices() {
  const mac = !!(await installLine().catch(() => null));
  const choice = (id, name, note) => ({ id, name, note, icon: PROVIDERS[id].svgIcon });
  return [
    // OpenAI asks for these words on whatever opens its sign-in.
    choice('chatgpt_subscription', 'Continue with ChatGPT', 'Your ChatGPT plan. Sign in once'),
    choice('claude_subscription', 'Claude', mac ? 'Your Claude plan. A short setup' : 'With a key from Anthropic'),
    choice('gemini_subscription', 'Gemini', mac ? 'Your Google AI plan, or a free key' : 'Free, with a key from Google')
  ];
}

/**
 * What the helper finds: { claude_subscription: { ok, message }, ... }, or null
 * when there is no helper to ask.
 */
export async function findApps() {
  lastFound = null;
  if (typeof chrome.runtime.connectNative !== 'function') return null;
  const answers = await Promise.all(PLANS.map(async (provider) => {
    const result = await new provider.clientClass(provider).validateKey('connected', provider.defaultModel);
    return [provider.id, { ok: ['valid', 'model_unavailable'].includes(result.status), status: result.status, message: result.message || '', models: result.models }];
  }));
  if (answers.every(([, found]) => found.status === 'unreachable')) return null;
  lastFound = { apps: Object.fromEntries(answers), at: Date.now() };
  return lastFound.apps;
}

// Asking every app takes a second or two, and the click usually comes right
// after a look that already did.
const FRESH_MS = 60_000;
let lastFound = null;

// The part of that a page may hear.
export const describeApps = (found) => found && Object.fromEntries(
  Object.entries(found).map(([id, { ok, message }]) =>
    [id, { ok, why: ok ? null : /signed out/i.test(message) ? 'signed_out' : 'missing' }]));

/** Connect every app that answered, and let `id` write the summaries. */
export async function connectApps(id) {
  const recent = lastFound && Date.now() - lastFound.at < FRESH_MS && lastFound.apps[id]?.ok;
  const found = recent ? lastFound.apps : await findApps();
  if (!found?.[id]?.ok) return { ok: false };
  const stored = await chrome.storage.local.get(PLANS.map((p) => p.storageKey));
  for (const provider of PLANS) {
    if (provider.id !== id && found[provider.id].ok && !stored[provider.storageKey]) await saveCredential(provider, 'connected', found[provider.id].models);
  }
  await chooseAi(PROVIDERS[id], 'connected', found[id].models);
  return { ok: true };
}

/** Try a pasted key and, if it works, let it write the summaries. */
export async function connectKey(id, key) {
  const provider = PROVIDERS[id];
  const result = await new provider.clientClass(provider).validateKey(key, provider.defaultModel);
  if (!['valid', 'model_unavailable'].includes(result.status)) return { ok: false, reached: result.status === 'invalid' };
  await chooseAi(provider, key, result.models);
  return { ok: true };
}

export async function saveCredential(provider, credential, models) {
  const modelKey = `${provider.id}_MODEL`;
  const saved = (await chrome.storage.local.get([modelKey]))[modelKey];
  const known = (models || []).map((m) => m.id);
  const model = saved && (!known.length || known.includes(saved)) ? saved
    : known.length ? pickModel(known, provider) : provider.defaultModel;
  await chrome.storage.local.set({ [provider.storageKey]: credential, [modelKey]: model });
}

async function chooseAi(provider, credential, models) {
  await saveCredential(provider, credential, models);
  await chrome.storage.local.set({ SELECTED_MODEL: provider.id });
}
