// background/walkthrough.js
//
// The first run, on YouTube itself. It opens one real video in a tab of its own
// and puts the walkthrough (scripts/walkthrough/) into that tab only, so no other
// page ever loads it. In that tab the first summary is one already written
// (scripts/tour.js), played through the same messages as a real one.

import { PROVIDERS } from '../scripts/providers.js';
import { TOUR } from '../scripts/tour.js';
import { createDraft } from '../scripts/draft-reader.js';
import { formatTimestamp } from '../scripts/summary-validator.js';
import { connectApps, describeApps, findApps } from './connect.js';

const TOUR_KEY = 'WALKTHROUGH_TAB';
const TICKET_KEY = 'TICKET';
const TOUR_URL = `https://www.youtube.com/watch?v=${TOUR.id}`;

const TICKET_FILES = ['scripts/walkthrough/moon.js', 'scripts/walkthrough/ticket.js'];
const SCRIPTS = [
  ...TICKET_FILES,
  'scripts/walkthrough/sound.js',
  'scripts/walkthrough/sky.js',
  'scripts/walkthrough/light.js',
  'scripts/walkthrough/turn.js',
  'scripts/walkthrough/looks.js',
  'scripts/walkthrough/walk.js',
  'scripts/walkthrough/connect.js',
  'scripts/walkthrough/start.js'
];
const STYLES = ['styles/ticket.css', 'styles/walkthrough.css'];

// Run once, by a person who has a helper to install, in their own Terminal.
const INSTALLER = 'https://raw.githubusercontent.com/priyank1205/youtube-timestamped-summary/main/native-host/install.sh';

// --- Which tab ---------------------------------------------------------------

const tourTab = async () => (await chrome.storage.session?.get?.(TOUR_KEY))?.[TOUR_KEY] ?? null;
export const isTouring = async (tabId) => tabId != null && (await tourTab()) === tabId;

export async function openWalkthrough() {
  const tab = await chrome.tabs.create({ url: TOUR_URL });
  await chrome.storage.session.set({ [TOUR_KEY]: tab.id });
  // The page may have come up before the line above was done.
  await inject(tab.id);
}

export async function endWalkthrough(tabId) {
  if (await isTouring(tabId)) await chrome.storage.session.remove(TOUR_KEY);
}

const videoOf = (address) => {
  try {
    const url = new URL(address);
    return url.hostname === 'www.youtube.com' && url.pathname === '/watch' ? url.searchParams.get('v') : null;
  } catch {
    return null;
  }
};

export async function onTourTabUpdated(tabId, changeInfo, tab) {
  if (!changeInfo.url && !changeInfo.status) return;
  if (!(await isTouring(tabId))) return;
  const address = changeInfo.url || tab?.url || '';
  if (videoOf(address) === TOUR.id) { await inject(tabId); return; }
  // YouTube may ask about cookies first, and comes back by itself.
  if (changeInfo.url && !/^https:\/\/consent\./.test(address)) await endWalkthrough(tabId);
}

// One at a time in each tab: a page coming up reports several times in a row,
// and the files may only be loaded once.
const queues = new Map();
function inject(tabId, job = { action: 'START_WALKTHROUGH' }) {
  const mine = (queues.get(tabId) || Promise.resolve()).then(() => load(tabId, job));
  queues.set(tabId, mine);
  return mine.finally(() => { if (queues.get(tabId) === mine) queues.delete(tabId); });
}

async function load(tabId, job) {
  const target = { tabId };
  try {
    const [{ result: here }] = await chrome.scripting.executeScript({
      target,
      injectImmediately: true,
      func: () => globalThis.walkthroughLoaded === true
    });
    if (!here) {
      await chrome.scripting.insertCSS({ target, files: STYLES });
      await chrome.scripting.executeScript({ target, files: SCRIPTS, injectImmediately: true });
    }
    await chrome.tabs.sendMessage(tabId, job, { frameId: 0 });
  } catch (err) {
    // Not on YouTube yet, or no longer: the next update tries again.
    console.log('Walkthrough not started here:', err?.message);
  }
}

// --- What the walkthrough is told --------------------------------------------

// The walkthrough calls the plans by their short names.
const PLAN_IDS = { chatgpt: 'chatgpt_subscription', claude: 'claude_subscription', gemini: 'gemini_subscription' };

/**
 * A question from the walkthrough's own tab. `current` is the AI already in use,
 * for someone who came back to see it again, and `savePref` writes a panel
 * preference the way the panel itself may.
 */
export async function answerWalkthrough(request, tabId, { current, savePref }) {
  switch (request.do) {
    case 'describe': return describeWalkthrough(await current());
    case 'look': return { ok: await savePref('skin', request.skin) };
    case 'apps': {
      const found = describeApps(await findApps());
      return found && Object.fromEntries(Object.entries(PLAN_IDS).map(([name, id]) => [name, found[id]]));
    }
    case 'connect':
      if (!Object.hasOwn(PLAN_IDS, String(request.id))) return { ok: false };
      return connectApps(PLAN_IDS[request.id]);
    case 'ticket': await keepTicket(request.ticket); return { ok: true };
    case 'end': await endWalkthrough(tabId); return { ok: true };
    default: return null;
  }
}

async function describeWalkthrough(current) {
  const { os } = await chrome.runtime.getPlatformInfo();
  const icon = (id) => PROVIDERS[id].svgIcon;
  return {
    tour: TOUR,
    // The registry's own icons: the walkthrough draws them as HTML.
    icons: Object.fromEntries(Object.entries(PLAN_IDS).map(([name, id]) => [name, icon(id)])),
    current: current ? { name: current.name, icon: current.svgIcon || '' } : null,
    // The helper is Mac only.
    installLine: os === 'mac' ? `curl -fsSL ${INSTALLER} | bash -s ${chrome.runtime.id}` : null
  };
}

// --- The summary that is already written -------------------------------------

// Seconds until the captions are in, the first words and the last ones.
const PACE = { read: 0.5, first: 1.3, last: 5.6 };
const wait = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/**
 * Play it the way a real one arrives. `send(phase, data)` reports progress and
 * `stale()` says when to stop. Resolves with the summary, or null when stopped.
 */
export async function playTour({ send, stale, pace = PACE }) {
  await send('extracting');
  await wait(pace.read);
  if (stale()) return null;
  await send('transcript', { shape: TOUR.shape, words: TOUR.words, duration: TOUR.seconds, writer: 'AI', usual: null });
  const cues = Array.from({ length: TOUR.seconds + 1 }, (_, s) => ({ seconds: s, label: formatTimestamp(s), text: 'word' }));
  const draft = createDraft({ cues });
  const written = TOUR.text.replace(/^@term.*\n?/gm, '');
  await wait(pace.first - pace.read);
  const steps = 36;
  for (let i = 1; i <= steps; i++) {
    if (stale()) return null;
    draft.write(0, written.slice(0, Math.ceil(written.length * i / steps)), i === steps);
    await send('draft', draft.read());
    await wait((pace.last - pace.first) / steps);
  }
  return stale() ? null : { text: TOUR.text, points: TOUR.stops.length, durationMinutes: TOUR.seconds / 60 };
}

export const isTourVideo = (videoId) => videoId === TOUR.id;

/** What the panel is told in that tab: it works already, and nothing distracts. */
export const tourPrefs = (prefs) => ({ ...prefs, providerReady: true, asidePlace: 'off' });

// --- The ticket --------------------------------------------------------------

/** Keep the ticket made at the end, until the first own summary prints on it. */
async function keepTicket(ticket) {
  const stop = TOUR.stops.find((s) => s.name === ticket?.stop);
  if (!stop) return;
  await chrome.storage.local.set({
    [TICKET_KEY]: { stop: stop.name, name: String(ticket.name || '').slice(0, 18), when: Number(ticket.when) || Date.now(), printed: false }
  });
}

/** The first summary of their own: the ticket comes up once and prints it. */
export async function printTicket(tabId, { title, durationMinutes, writer }) {
  const ticket = (await chrome.storage.local.get([TICKET_KEY]))[TICKET_KEY];
  if (!ticket || ticket.printed || !title) return;
  await chrome.storage.local.set({ [TICKET_KEY]: { ...ticket, printed: true } });
  const minutes = Math.max(1, Math.round(durationMinutes || 0));
  const long = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  const stop = TOUR.stops.find((s) => s.name === ticket.stop);
  if (!stop) return;
  await inject(tabId, { action: 'PRINT_TICKET', ticket: { ...ticket, stop }, video: { title, note: `${long}, summarized by ${writer}` } });
}
