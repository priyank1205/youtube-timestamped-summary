// The walkthrough: it stays in the one tab it was opened in, its summary is a
// real one, and nothing it is told would matter if YouTube's page heard it.

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const load = (rel) => import(path.join(__dirname, rel));
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const noop = () => {};
const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

const local = {};
const session = {};
const area = (state) => ({
  get: async (keys) => (keys == null ? { ...state }
    : Object.fromEntries([].concat(keys).filter((k) => k in state).map((k) => [k, state[k]]))),
  set: async (values) => { Object.assign(state, values); },
  remove: async (keys) => { for (const k of [].concat(keys)) delete state[k]; },
  setAccessLevel: async () => {}
});
const on = { message: [], installed: [], updated: [], removed: [] };
let loaded = new Set();       // tabs that have the walkthrough's files
let injected = [];
let toTabs = [];
let helper = null;            // what the pretend helper answers, by CLI
const listen = (list) => ({ addListener: (fn) => list.push(fn) });
globalThis.chrome = {
  runtime: {
    id: 'abcdefghijklmnopabcdefghijklmnop',
    onInstalled: listen(on.installed), onStartup: { addListener: noop }, onMessage: listen(on.message),
    getURL: (p) => `chrome-extension://abc/${p}`,
    getPlatformInfo: async () => ({ os: 'mac' }),
    connectNative: () => {
      const heard = [];
      return {
        onMessage: listen(heard),
        onDisconnect: { addListener: (fn) => { if (!helper) setTimeout(fn); } },
        postMessage: (m) => { if (helper) setTimeout(() => heard.forEach((fn) => fn({ type: 'status', models: [], ...helper[m.cli] }))); },
        disconnect: noop
      };
    }
  },
  action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
  storage: { local: area(local), session: area(session), onChanged: { addListener: noop } },
  tabs: {
    create: async ({ url }) => { chrome.opened = url; return { id: 7 }; },
    query: async () => [], get: async () => ({ url: chrome.showing }),
    sendMessage: async (id, message) => { toTabs.push([id, message]); },
    onUpdated: listen(on.updated), onRemoved: listen(on.removed)
  },
  scripting: {
    insertCSS: async ({ files }) => { injected.push(...files); },
    executeScript: async ({ target, func, files }) => {
      if (func) return [{ result: loaded.has(target.tabId) }];
      await flush();
      injected.push(...files);
      loaded.add(target.tabId);
      return [{}];
    }
  },
  permissions: { contains: async () => true }
};

const TOUR_TAB = { tab: { id: 7 }, frameId: 0, url: 'https://www.youtube.com/watch?v=nr5Pj6GQL2o' };
const OTHER_TAB = { ...TOUR_TAB, tab: { id: 8 } };
async function send(message, sender = TOUR_TAB) {
  await load('../background/service-worker.js');
  return new Promise((resolve) => {
    if (on.message[0](message, sender, resolve) !== true) resolve(undefined);
  });
}

beforeEach(async () => {
  await load('../background/service-worker.js');
  await flush();
  for (const state of [local, session]) for (const key of Object.keys(state)) delete state[key];
  loaded = new Set();
  injected = [];
  toTabs = [];
  helper = null;
  chrome.showing = TOUR_TAB.url;
});

test('installing opens the walkthrough on its video, and updating does not', async () => {
  chrome.opened = null;
  on.installed[0]({ reason: 'update' });
  await flush();
  assert.equal(chrome.opened, null);
  on.installed[0]({ reason: 'install' });
  await flush();
  const { TOUR } = await load('../scripts/tour.js');
  assert.equal(chrome.opened, `https://www.youtube.com/watch?v=${TOUR.id}`);
  assert.equal(session.WALKTHROUGH_TAB, 7);
});

test('its files go into that tab once, however often the page reports', async () => {
  session.WALKTHROUGH_TAB = 7;
  const page = { url: TOUR_TAB.url };
  on.updated[0](7, { status: 'loading', url: TOUR_TAB.url }, page);
  on.updated[0](7, { status: 'loading' }, page);
  on.updated[0](7, { status: 'complete' }, page);
  on.updated[0](8, { status: 'complete' }, page);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(new Set(injected).size, injected.length);
  assert.equal(injected.at(-1), 'scripts/walkthrough/start.js');
  assert.ok(toTabs.every(([id, m]) => id === 7 && m.action === 'START_WALKTHROUGH'));
  assert.ok(injected.every((file) => fs.existsSync(path.join(__dirname, '..', file))));
  // No other page of YouTube loads any of it.
  assert.ok(!read('manifest.json').includes('walkthrough'));
});

test('going to another video ends it; a cookie question does not', async () => {
  session.WALKTHROUGH_TAB = 7;
  on.updated[0](7, { url: 'https://consent.youtube.com/m?continue=x' }, {});
  await flush();
  assert.equal(session.WALKTHROUGH_TAB, 7);
  on.updated[0](7, { url: 'https://www.youtube.com/watch?v=another' }, {});
  await flush();
  assert.equal('WALKTHROUGH_TAB' in session, false);
});

test('only its own tab is answered, and only there does the panel look set up', async () => {
  session.WALKTHROUGH_TAB = 7;
  for (const what of ['describe', 'apps', 'connect', 'look', 'ticket', 'end']) {
    assert.equal(await send({ action: 'WALKTHROUGH', do: what, id: 'claude', skin: 'ink' }, OTHER_TAB), null, what);
  }
  assert.equal(await send({ action: 'WALKTHROUGH', do: 'describe' }, { ...TOUR_TAB, frameId: 3 }), undefined);
  assert.equal(await send({ action: 'WALKTHROUGH', do: 'describe' }, { ...TOUR_TAB, url: 'https://evil.example/' }), undefined);
  assert.deepEqual(local, {});
  assert.equal(session.WALKTHROUGH_TAB, 7);
  assert.equal((await send({ action: 'GET_PANEL_PREFS' })).providerReady, true);
  assert.equal((await send({ action: 'GET_PANEL_PREFS' }, OTHER_TAB)).providerReady, false);
});

test('what the page is told holds no key, token or account', async () => {
  session.WALKTHROUGH_TAB = 7;
  Object.assign(local, {
    GEMINI_API_KEY: 'secret-key', SELECTED_MODEL: 'gemini',
    CHATGPT_ACCOUNT: { accessToken: 'secret-token', email: 'secret@example.com' }
  });
  helper = { claude: { ok: true, message: 'secret-path' }, codex: { ok: false, message: 'Codex is signed out. secret-path' }, agy: { ok: false, message: 'was not found' } };
  const told = [await send({ action: 'WALKTHROUGH', do: 'describe' }), await send({ action: 'WALKTHROUGH', do: 'apps' }),
    await send({ action: 'WALKTHROUGH', do: 'connect', id: 'claude' })];
  assert.ok(!JSON.stringify(told).includes('secret'));
  assert.equal(told[0].current.name, 'Gemini');
  assert.match(told[0].installLine, /install\.sh \| bash -s abcdefghijklmnopabcdefghijklmnop$/);
  assert.deepEqual(told[1], {
    chatgpt: { ok: false, why: 'signed_out' }, claude: { ok: true, why: null }, gemini: { ok: false, why: 'missing' }
  });
  assert.deepEqual(told[2], { ok: true });
  assert.equal(local.SELECTED_MODEL, 'claude_subscription');
  assert.equal('CHATGPT_SUBSCRIPTION' in local, false);
});

test('without a helper there are no apps, and an unknown one connects nothing', async () => {
  session.WALKTHROUGH_TAB = 7;
  assert.equal(await send({ action: 'WALKTHROUGH', do: 'apps' }), null);
  for (const id of ['claude', 'constructor', undefined]) {
    assert.deepEqual(await send({ action: 'WALKTHROUGH', do: 'connect', id }), { ok: false });
  }
  assert.deepEqual(local, {});
});

test('a look is saved only if there is such a look, a ticket only for a real place', async () => {
  session.WALKTHROUGH_TAB = 7;
  assert.deepEqual(await send({ action: 'WALKTHROUGH', do: 'look', skin: 'neon' }), { ok: false });
  assert.deepEqual(await send({ action: 'WALKTHROUGH', do: 'look', skin: 'glow' }), { ok: true });
  assert.equal(local.PANEL_SKIN, 'glow');
  await send({ action: 'WALKTHROUGH', do: 'ticket', ticket: { name: 'A', stop: 'Atlantis' } });
  assert.equal('TICKET' in local, false);
  await send({ action: 'WALKTHROUGH', do: 'ticket', ticket: { name: 'A very long name indeed', stop: 'Tycho Crater', when: 5, more: 1 } });
  assert.deepEqual(local.TICKET, { name: 'A very long name i', stop: 'Tycho Crater', when: 5, printed: false });
});

test('the ticket prints once, on the first own summary', async () => {
  const { printTicket } = await load('../background/walkthrough.js');
  await printTicket(9, { title: 'My video', durationMinutes: 75, writer: 'Claude' });
  assert.deepEqual(toTabs, []);
  local.TICKET = { name: 'A', stop: 'Tycho Crater', when: 5, printed: false };
  await printTicket(9, { title: 'My video', durationMinutes: 75, writer: 'Claude' });
  await printTicket(9, { title: 'Another', durationMinutes: 5, writer: 'Claude' });
  assert.equal(toTabs.length, 1);
  assert.deepEqual(toTabs[0][1].video, { title: 'My video', note: '1 h 15 min, summarized by Claude' });
  assert.equal(toTabs[0][1].ticket.stop.lat, -43.3);
});

test('its summary would pass the same check as any other, and arrives like one', async () => {
  const { TOUR } = await load('../scripts/tour.js');
  const { validateSummary } = await load('../scripts/summary-validator.js');
  const { SHAPE_SLOTS } = await load('../scripts/draft-reader.js');
  const cues = Array.from({ length: TOUR.seconds }, (_, seconds) => ({ seconds, label: '', text: TOUR.text }));
  const summary = validateSummary(TOUR.text, cues, {});
  assert.equal(summary.dropped, 0);
  assert.deepEqual(summary.points.map((p) => p.seconds), TOUR.stops.map((s) => s.sec));
  assert.equal(TOUR.shape.length, SHAPE_SLOTS);
  assert.ok(!/[–—]/.test(JSON.stringify(TOUR)));

  const { playTour } = await load('../background/walkthrough.js');
  const phases = [];
  const pace = { read: 0, first: 0, last: 0.05 };
  const made = await playTour({ send: async (phase, data) => { phases.push([phase, data]); }, stale: () => false, pace });
  assert.equal(made.text, TOUR.text);
  assert.deepEqual(phases.slice(0, 2).map(([p]) => p), ['extracting', 'transcript']);
  assert.equal(phases.at(-1)[1].sections.flatMap((s) => s.points).length, TOUR.stops.length);
  let left = 5;
  assert.equal(await playTour({ send: noop, stale: () => --left < 0, pace }), null);
});

test('the looks it offers are the looks there are', () => {
  const offered = [...read('scripts/walkthrough/start.js').match(/const LOOKS = \[([\s\S]*?)\n  \];/)[1].matchAll(/\['(\w+)', '(\w+)'\]/g)].map((m) => m[1]);
  const themes = [...read('background/service-worker.js').match(/const PANEL_THEMES = \[(.*?)\]/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual(offered, themes);
});

test('the key goes into a page of the extension, and never into YouTube', () => {
  assert.ok(!/api_?key/i.test(read('scripts/walkthrough/start.js').replace(/\/\/.*/g, '')));
  const { resources, matches } = JSON.parse(read('manifest.json')).web_accessible_resources[0];
  assert.deepEqual(resources, ['options/key.html']);
  assert.deepEqual(matches, ['*://*.youtube.com/*']);
});

test('the one-line installer does nothing without a real extension id', () => {
  const run = (...ids) => spawnSync('bash', ['-s', ...ids], {
    input: read('native-host/install.sh'), env: { PATH: process.env.PATH, HOME: '/nonexistent' }, encoding: 'utf8'
  });
  for (const ids of [[], ['not-an-id'], ['"; rm -rf /']]) {
    const { status, stderr } = run(...ids);
    assert.equal(status, 1, ids.join());
    assert.match(stderr, /extension/);
  }
});
