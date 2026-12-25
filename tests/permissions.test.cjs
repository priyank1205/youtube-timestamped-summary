// The credential boundary, and the permissions a custom endpoint needs.
//
// Two things are being pinned here. First, that the panel — which runs inside
// YouTube's own page — can learn only what it renders: four display
// preferences and one boolean. A regression that widens this payload hands
// every provider key to the page. Second, that a custom endpoint is validated
// and scoped before it is saved, because it is the one address the manifest
// cannot declare in advance.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const noop = () => {};
const state = {};                 // stands in for chrome.storage.local
const messageListeners = [];
const storageListeners = [];
const sentToTabs = [];
let openTabs = [];
let accessLevel = null;
let badgeText = null;

globalThis.chrome = {
  runtime: {
    onInstalled: { addListener: noop },
    onStartup: { addListener: noop },
    onMessage: { addListener: (fn) => messageListeners.push(fn) },
    getURL: (p) => p,
    lastError: null
  },
  action: {
    setBadgeText: async ({ text }) => { badgeText = text; },
    setBadgeBackgroundColor: async () => {}
  },
  storage: {
    local: {
      get: async (keys) => {
        if (!keys) return { ...state };
        const wanted = Array.isArray(keys) ? keys : [keys];
        return Object.fromEntries(wanted.filter((k) => k in state).map((k) => [k, state[k]]));
      },
      set: async (obj) => { Object.assign(state, obj); },
      setAccessLevel: async (options) => { accessLevel = options.accessLevel; }
    },
    onChanged: { addListener: (fn) => storageListeners.push(fn) }
  },
  tabs: {
    create: noop,
    query: async () => openTabs,
    get: async () => ({}),
    sendMessage: async (tabId, message) => { sentToTabs.push({ tabId, message }); },
    onUpdated: { addListener: noop },
    onRemoved: { addListener: noop }
  },
  permissions: { contains: async () => true }
};

const load = (rel) => import(path.join(__dirname, rel));
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const reset = () => {
  for (const key of Object.keys(state)) delete state[key];
  sentToTabs.length = 0;
  openTabs = [];
  badgeText = null;
};

// A message as Chrome delivers it from the panel: top frame of a YouTube tab.
const panelSender = { tab: { id: 7 }, frameId: 0, url: 'https://www.youtube.com/watch?v=abc' };

// Dispatch to the service worker's own onMessage listener and wait for whatever
// it answers. `undefined` means it declined to answer at all.
async function send(message, sender = panelSender) {
  await load('../background/service-worker.js');
  return new Promise((resolve) => {
    let answered = false;
    const respond = (value) => { answered = true; resolve(value); };
    const keepsPortOpen = messageListeners[0](message, sender, respond);
    if (keepsPortOpen !== true && !answered) resolve(undefined);
  });
}

test('the settings store is closed to page contexts', async () => {
  await load('../background/service-worker.js');
  await flush();
  assert.equal(accessLevel, 'TRUSTED_CONTEXTS');
});

test('the panel is told what it renders and nothing else', async () => {
  reset();
  Object.assign(state, {
    GEMINI_API_KEY: 'secret-gemini', ANTHROPIC_API_KEY: 'secret-anthropic',
    SUMMARY_LENGTH: 'brief', THEME_PREF: 'dark', PANEL_SKIN: 'glow', MARKER_PEN: 'pink',
    ASIDE_PLACE: 'video', ASIDE_STYLE: 'full', ASIDE_MET: true, ASIDE_PICTURES: false,
    SELECTED_MODEL: 'anthropic'
  });

  const prefs = await send({ action: 'GET_PANEL_PREFS' });

  assert.deepEqual(Object.keys(prefs).sort(),
    ['asideMet', 'asidePictures', 'asidePlace', 'asideStyle', 'pen', 'providerReady', 'skin', 'summaryLength', 'theme']);
  assert.deepEqual(prefs, {
    summaryLength: 'brief', theme: 'dark', skin: 'glow', pen: 'pink',
    asidePlace: 'video', asideStyle: 'full', asideMet: true, asidePictures: false,
    providerReady: true
  });
  // Which provider is configured is not the panel's business, and neither is
  // any key: no value anywhere in the payload is a stored secret.
  assert.ok(!JSON.stringify(prefs).includes('anthropic'));
  assert.ok(!JSON.stringify(prefs).includes('secret'));
});

test('with no AI the panel is told the ways to connect one, and nothing about anyone', async () => {
  reset();
  Object.assign(state, { CHATGPT_ACCOUNT: { email: 'secret@example.com' }, SELECTED_MODEL: 'gemini' });
  const { providerReady, connect } = await send({ action: 'GET_PANEL_PREFS' });
  assert.equal(providerReady, false);
  assert.deepEqual(connect.map((c) => c.id), ['chatgpt_subscription', 'claude_subscription', 'gemini_subscription']);
  assert.deepEqual([...new Set(connect.flatMap(Object.keys))].sort(), ['icon', 'id', 'name', 'note']);
  assert.ok(!JSON.stringify(connect).includes('secret'));
});

test('a look that is no longer offered reads as Refined', async () => {
  for (const stored of ['classic', 'toString', '', undefined]) {
    reset();
    if (stored !== undefined) state.PANEL_SKIN = stored;
    assert.equal((await send({ action: 'GET_PANEL_PREFS' })).skin, 'quiet');
  }
});

test('Marker matches the video unless a pen it has was chosen', async () => {
  for (const [stored, pen] of [[undefined, 'video'], ['lilac', 'lilac'], ['sky', 'video'], ['mauve', 'video']]) {
    reset();
    if (stored) state.MARKER_PEN = stored;
    assert.equal((await send({ action: 'GET_PANEL_PREFS' })).pen, pen);
  }
});

test('live asides are adaptive unless settings say otherwise, and off keeps the rest', async () => {
  const asides = async (stored) => {
    reset();
    Object.assign(state, stored);
    const { asidePlace, asideStyle, asideMet } = await send({ action: 'GET_PANEL_PREFS' });
    return [asidePlace, asideStyle, asideMet];
  };
  assert.deepEqual(await asides({}), ['adaptive', 'word', false]);
  assert.deepEqual(await asides({ ASIDE_PLACE: 'panel', ASIDE_STYLE: 'full' }), ['panel', 'full', false]);
  assert.deepEqual(await asides({ ASIDE_PLACE: 'nowhere', ASIDE_STYLE: 'loud' }), ['adaptive', 'word', false]);
  assert.deepEqual(await asides({ ASIDE_PLACE: 'video', ASIDE_OFF: true }), ['off', 'word', false]);
});

test('provider readiness covers a keyless local custom provider', async () => {
  reset();
  assert.equal((await send({ action: 'GET_PANEL_PREFS' })).providerReady, false);

  Object.assign(state, {
    CUSTOM_PROVIDERS: [{
      id: 'custom_1', name: 'Local', isCustom: true,
      storageKey: 'CUSTOM_CUSTOM_1_API_KEY',
      endpoint: 'http://localhost:1234/v1/chat/completions'
    }],
    CUSTOM_CUSTOM_1_API_KEY: ''
  });
  assert.equal((await send({ action: 'GET_PANEL_PREFS' })).providerReady, true);
});

test('a page that is not the panel gets no answer', async () => {
  reset();
  state.GEMINI_API_KEY = 'secret';
  const senders = [
    { tab: { id: 7 }, frameId: 0, url: 'https://example.com/' },
    { tab: { id: 7 }, frameId: 3, url: 'https://www.youtube.com/watch?v=abc' },
    { frameId: 0, url: 'https://www.youtube.com/watch?v=abc' }
  ];
  for (const sender of senders) {
    assert.equal(await send({ action: 'GET_PANEL_PREFS' }, sender), undefined);
  }
});

test('the panel may write its own few preferences, by name and by value', async () => {
  reset();

  await send({ action: 'SET_PANEL_PREF', name: 'summaryLength', value: 'detailed' });
  await flush();
  assert.equal(state.SUMMARY_LENGTH, 'detailed');

  // Offered on the aside itself. Where asides go is only for the settings page.
  await send({ action: 'SET_PANEL_PREF', name: 'asideStyle', value: 'full' });
  await send({ action: 'SET_PANEL_PREF', name: 'asideStyle', value: 'loud' });
  await send({ action: 'SET_PANEL_PREF', name: 'asideMet', value: 'yes' });
  await send({ action: 'SET_PANEL_PREF', name: 'asidePlace', value: 'video' });
  await flush();
  assert.equal(state.ASIDE_STYLE, 'full');
  assert.equal(state.ASIDE_MET, undefined);
  assert.equal(state.ASIDE_PLACE, undefined);

  // Not writable: another key entirely, a raw storage key, an unsupported value.
  await send({ action: 'SET_PANEL_PREF', name: 'GEMINI_API_KEY', value: 'injected' });
  await send({ action: 'SET_PANEL_PREF', name: 'SUMMARY_LENGTH', value: 'brief' });
  await send({ action: 'SET_PANEL_PREF', name: 'summaryLength', value: 'exhaustive' });
  await send({ action: 'SET_PANEL_PREF', name: 'summaryLength', value: { toString: () => 'brief' } });
  await send({ action: 'SET_PANEL_PREF', name: 'constructor', value: 'brief' });
  await send({ action: 'SET_PANEL_PREF', name: '__proto__', value: 'brief' });
  await flush();
  assert.equal(state.GEMINI_API_KEY, undefined);
  assert.equal(state.SUMMARY_LENGTH, 'detailed');

  // And not from the page next door.
  await send({ action: 'SET_PANEL_PREF', name: 'summaryLength', value: 'brief' },
    { tab: { id: 7 }, frameId: 0, url: 'https://example.com/' });
  await flush();
  assert.equal(state.SUMMARY_LENGTH, 'detailed');
});

test('saving a key elsewhere reaches open panels without carrying the key', async () => {
  reset();
  await load('../background/service-worker.js');
  openTabs = [{ id: 11 }, { id: 12 }];
  state.GEMINI_API_KEY = 'secret-gemini';

  storageListeners.forEach((fn) => fn({ GEMINI_API_KEY: { newValue: 'secret-gemini' } }, 'local'));
  await flush();
  await flush();

  assert.deepEqual(sentToTabs.map((entry) => entry.tabId), [11, 12]);
  assert.equal(sentToTabs[0].message.action, 'PREFS_CHANGED');
  assert.equal(sentToTabs[0].message.prefs.providerReady, true);
  assert.ok(!JSON.stringify(sentToTabs[0].message).includes('secret'));

  // An unrelated write is not worth waking every tab for.
  sentToTabs.length = 0;
  storageListeners.forEach((fn) => fn({ SECONDS_SAVED: { newValue: 42 } }, 'local'));
  await flush();
  assert.equal(sentToTabs.length, 0);
});

test('a custom endpoint is normalized to https and scoped to its own origin', async () => {
  const { normalizeEndpoint, endpointOrigin } = await load('../scripts/providers.js');

  assert.deepEqual(normalizeEndpoint('api.example.com/v1/chat/completions'), {
    url: 'https://api.example.com/v1/chat/completions',
    origin: 'https://api.example.com/*'
  });
  assert.equal(normalizeEndpoint('  https://api.example.com/v1  ').origin, 'https://api.example.com/*');
  // The port is part of the origin, so a local server gets a pattern of its own.
  assert.equal(normalizeEndpoint('http://localhost:1234/v1/chat/completions').origin,
    'http://localhost:1234/*');
  assert.equal(normalizeEndpoint('http://127.0.0.1:8080/v1').origin, 'http://127.0.0.1:8080/*');
  // "host:port/path" with no scheme is a host and a port, not a scheme.
  assert.equal(normalizeEndpoint('localhost:1234/v1').origin, 'https://localhost:1234/*');

  // A remote endpoint over plain http would carry the key and the transcript in
  // the clear; only loopback is exempt.
  assert.match(normalizeEndpoint('http://api.example.com/v1').error, /https/);
  assert.match(normalizeEndpoint('http://evil.localhost.example.com/v1').error, /https/);
  assert.ok(normalizeEndpoint('ftp://api.example.com/v1').error);
  assert.ok(normalizeEndpoint('   ').error);
  assert.ok(normalizeEndpoint('https://').error);

  // Built-in providers are declared in the manifest and need no runtime grant.
  const { PROVIDERS } = await load('../scripts/providers.js');
  assert.equal(endpointOrigin(PROVIDERS.gemini), null);
  assert.equal(endpointOrigin({ isCustom: true, endpoint: 'https://api.example.com/v1/x' }),
    'https://api.example.com/*');
  assert.equal(endpointOrigin({ isCustom: true, endpoint: 'not a url' }), null);
});

test('the toolbar badge marks an extension that cannot work yet', async () => {
  reset();
  await load('../background/service-worker.js');
  const change = () => storageListeners[0]({ GEMINI_API_KEY: {} }, 'local');

  // Nothing configured: the badge is the one honest signal that this extension
  // cannot do anything at all yet.
  change();
  await flush();
  assert.equal(badgeText, '!');

  state.GEMINI_API_KEY = 'secret-gemini';
  change();
  await flush();
  assert.equal(badgeText, '');

  // Removing the key puts it back: readiness is derived, never remembered.
  delete state.GEMINI_API_KEY;
  change();
  await flush();
  assert.equal(badgeText, '!');
});

test('a keyless local custom provider clears the badge too', async () => {
  reset();
  await load('../background/service-worker.js');
  Object.assign(state, {
    CUSTOM_PROVIDERS: [{
      id: 'custom_1', name: 'Local', isCustom: true,
      storageKey: 'CUSTOM_CUSTOM_1_API_KEY',
      endpoint: 'http://localhost:1234/v1/chat/completions'
    }],
    CUSTOM_CUSTOM_1_API_KEY: ''
  });
  storageListeners[0]({ CUSTOM_PROVIDERS: {} }, 'local');
  await flush();
  assert.equal(badgeText, '');
});

test('a long video gets one overview for all its parts, and only the finished text reaches the panel', async t => {
  reset();
  Object.assign(state, { OPENAI_API_KEY: 'secret-openai', SELECTED_MODEL: 'openai' });
  const at = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:00`;
  const data = Array.from({ length: 121 }, (_, m) => `[${at(m)}] Private line ${m}.`).join('\n');
  t.mock.method(chrome.tabs, 'get', async () => ({ url: panelSender.url }));
  t.mock.method(chrome.tabs, 'sendMessage', async (_, msg) => {
    sentToTabs.push(msg);
    if (msg.action === 'GET_TRANSCRIPT') return { success: true, duration: 7200, data };
  });
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (!init?.body) return new Response('{}');
    const prompt = JSON.parse(init.body).messages[0].content;
    requests.push(prompt);
    let content = '>Everything rests on patience.\n>The speaker argues that waiting pays. [00:00]';
    if (!prompt.startsWith('Write the overview')) {
      const cues = [...prompt.matchAll(/^\[([\d:]+)\] Private line (\d+)/gm)];
      content = ['>A claim of this part only. [' + cues[0][1] + ']', '#Part',
        ...cues.filter((_, i) => i % 6 === 0).map(([, time, n]) => `[${time}] - Topic ${n}: Detail ${n}.`)].join('\n');
    }
    return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }));
  });
  const result = await send({ action: 'START_ANALYSIS', videoId: 'abc', requestId: 'long-1' });
  assert.equal(result.success, true);
  const overview = requests.filter((p) => p.startsWith('Write the overview'));
  assert.equal(overview.length, 1);
  assert.ok(requests.length > 2, 'the video really was split');
  assert.match(overview[0], /Topic 1: Detail 1\./);
  assert.doesNotMatch(overview[0], /Private line/, 'written from the points, not the transcript');
  const sent = JSON.stringify([result, sentToTabs]);
  assert.match(sent, />Everything rests on patience\./);
  assert.doesNotMatch(sent, /A claim of this part only|secret-openai|Private line/);
});

test('a helper allowed after the worker started restarts the extension once, then says something else', async t => {
  reset();
  Object.assign(state, { CLAUDE_SUBSCRIPTION: 'connected', SELECTED_MODEL: 'claude_subscription' });
  t.mock.method(chrome.tabs, 'get', async () => ({ url: panelSender.url }));
  t.mock.method(chrome.tabs, 'sendMessage', async (_, msg) => {
    if (msg.action === 'GET_TRANSCRIPT') {
      return { success: true, duration: 68, data: '[0:00] Hello.\n[0:05] Again.\n[1:00] Goodbye.' };
    }
  });
  let reloads = 0;
  chrome.runtime.reload = () => { reloads++; };
  t.after(() => { delete chrome.runtime.reload; });

  // connectNative is missing from this worker, though the permission is held.
  const first = await send({ action: 'START_ANALYSIS', videoId: 'abc', requestId: 'sub-1' });
  assert.equal(first.error.code, 'helper_restart');
  assert.equal(reloads, 0, 'the panel hears why before the extension goes away');
  await new Promise((resolve) => setTimeout(resolve, 600));
  assert.equal(reloads, 1);
});

test('a restart that did not bring the helper back is not repeated', async t => {
  reset();
  const { classifyError } = await load('../scripts/errors.js');
  // A fresh worker, as after the restart, with the restart already on record.
  const before = messageListeners.length;
  await import(path.join(__dirname, '../background/service-worker.js') + '?restarted');
  Object.assign(state, {
    CLAUDE_SUBSCRIPTION: 'connected', SELECTED_MODEL: 'claude_subscription', HELPER_RESTARTED_AT: Date.now()
  });
  t.mock.method(chrome.tabs, 'get', async () => ({ url: panelSender.url }));
  t.mock.method(chrome.tabs, 'sendMessage', async (_, msg) => {
    if (msg.action === 'GET_TRANSCRIPT') {
      return { success: true, duration: 68, data: '[0:00] Hello.\n[0:05] Again.\n[1:00] Goodbye.' };
    }
  });
  const result = await new Promise((resolve) => messageListeners[before](
    { action: 'START_ANALYSIS', videoId: 'abc', requestId: 'sub-2' }, panelSender, resolve));
  assert.equal(result.error.code, 'helper_permission');
  assert.equal(result.error.action.do, 'key', 'leads to its card in settings');
  assert.doesNotMatch(classifyError({ code: 'helper_permission' }).detail, /custom endpoint/);
});

// A Claude plan with nothing left, and an OpenAI key that works.
function limitedClaude(t) {
  t.mock.method(chrome.tabs, 'get', async () => ({ url: panelSender.url }));
  t.mock.method(chrome.tabs, 'sendMessage', async (_, msg) => {
    if (msg.action === 'GET_TRANSCRIPT') {
      return { success: true, duration: 68, data: '[0:00] Hello.\n[0:05] Again.\n[1:00] Goodbye.' };
    }
  });
  let hear;
  chrome.runtime.connectNative = () => ({
    onMessage: { addListener: (fn) => { hear = fn; } }, onDisconnect: { addListener() {} }, disconnect() {},
    postMessage: () => hear({ type: 'error', code: 'cli_failed', message: "Claude: You've hit your 5-hour limit · resets 12:20am (Asia/Calcutta)" })
  });
  t.after(() => { delete chrome.runtime.connectNative; });
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    choices: [{ message: { content: '>A greeting.\n#Start\n[00:00] - Hello: Said once.\n[00:05] - Again: Said twice.\n[01:00] - Goodbye: The end.' }, finish_reason: 'stop' }]
  }), { status: 200, headers: { 'content-type': 'application/json' } }));
}

test('when a plan is used up, the next AI in line writes, and nothing leaks', async t => {
  reset();
  limitedClaude(t);
  Object.assign(state, {
    CLAUDE_SUBSCRIPTION: 'connected', GEMINI_API_KEY: 'secret-gemini', OPENAI_API_KEY: 'secret-openai',
    SELECTED_MODEL: 'claude_subscription', AI_ORDER: ['claude_subscription', 'openai', 'gemini']
  });
  const result = await send({ action: 'START_ANALYSIS', videoId: 'abc', requestId: 'limit-1' });
  assert.equal(result.success, true, JSON.stringify(result.error));
  assert.equal(result.meta.provider, 'openai', 'the order decides, not the registry');
  assert.doesNotMatch(JSON.stringify([result, sentToTabs]), /secret-/);
  assert.equal(state.SELECTED_MODEL, 'claude_subscription', 'stepping in does not take the place');
  assert.equal(state.AI_TROUBLE.claude_subscription.why, 'used');
  assert.ok(state.AI_TROUBLE.claude_subscription.until > Date.now());
  assert.equal(state.AI_TROUBLE.openai, undefined);
});

test('one that said when it is back is not asked before then, and is after', async t => {
  for (const [until, writes, asked] of [[Date.now() + 3600000, 'openai', 0], [Date.now() - 1000, 'openai', 1]]) {
    reset();
    limitedClaude(t);
    const { connectNative } = chrome.runtime;
    let calls = 0;
    chrome.runtime.connectNative = () => { calls++; return connectNative(); };
    Object.assign(state, {
      CLAUDE_SUBSCRIPTION: 'connected', OPENAI_API_KEY: 'secret-openai', SELECTED_MODEL: 'claude_subscription',
      AI_TROUBLE: { claude_subscription: { why: 'used', at: Date.now() - 7200000, until } }
    });
    const result = await send({ action: 'START_ANALYSIS', videoId: 'abc', requestId: `wait-${until}` });
    assert.equal(result.meta.provider, writes);
    assert.equal(Math.min(calls, 1), asked);
  }
});

test('an AI that writes again has no trouble left', async t => {
  reset();
  limitedClaude(t);
  Object.assign(state, {
    OPENAI_API_KEY: 'secret-openai', SELECTED_MODEL: 'openai', AI_TROUBLE: { openai: { why: 'key', at: 1, until: null } }
  });
  await send({ action: 'START_ANALYSIS', videoId: 'abc', requestId: 'again-1' });
  assert.deepEqual(state.AI_TROUBLE, {});
});

test('nothing is offered when there is no other AI to step in', async t => {
  limitedClaude(t);
  for (const selected of ['claude_subscription', 'auto']) {
    reset();
    Object.assign(state, { CLAUDE_SUBSCRIPTION: 'connected', SELECTED_MODEL: selected });
    const { error } = await send({ action: 'START_ANALYSIS', videoId: 'abc', requestId: `limit-${selected}` });
    assert.equal(error.code, 'usage_limit');
    assert.deepEqual(error.writers, []);
  }
});

test('an AI picked in the panel writes the summary and becomes the setting', async t => {
  reset();
  limitedClaude(t);
  Object.assign(state, { CLAUDE_SUBSCRIPTION: 'connected', OPENAI_API_KEY: 'secret-openai', SELECTED_MODEL: 'claude_subscription' });
  const result = await send({ action: 'START_ANALYSIS', videoId: 'abc', requestId: 'pick-1', writer: 'openai' });
  assert.equal(result.success, true, JSON.stringify(result.error));
  assert.equal(result.meta.provider, 'openai');
  assert.equal(state.SELECTED_MODEL, 'openai');
});

test('an AI that is not set up cannot be picked', async t => {
  limitedClaude(t);
  for (const writer of ['gemini', 'toString', { id: 'openai' }]) {
    reset();
    Object.assign(state, { CLAUDE_SUBSCRIPTION: 'connected', SELECTED_MODEL: 'claude_subscription' });
    await send({ action: 'START_ANALYSIS', videoId: 'abc', requestId: `bad-${String(writer)}`, writer });
    assert.equal(state.SELECTED_MODEL, 'claude_subscription');
  }
});

test('a used-up allowance is not asked again', async () => {
  const { callWithRetries } = await load('../background/service-worker.js');
  let calls = 0;
  await assert.rejects(callWithRetries(async () => {
    calls++;
    throw Object.assign(new Error('limit'), { code: 'usage_limit' });
  }, { wait: async () => {} }));
  assert.equal(calls, 1);
});

test('an AI that goes quiet is named when the panel gives up, with the others offered', async t => {
  reset();
  limitedClaude(t);
  // The CLI never answers.
  chrome.runtime.connectNative = () => ({
    onMessage: { addListener() {} }, onDisconnect: { addListener() {} }, disconnect() {}, postMessage() {}
  });
  Object.assign(state, { CLAUDE_SUBSCRIPTION: 'connected', OPENAI_API_KEY: 'secret-openai', SELECTED_MODEL: 'claude_subscription' });
  const run = send({ action: 'START_ANALYSIS', videoId: 'abc', requestId: 'quiet-1' });
  await new Promise((resolve) => setTimeout(resolve, 50));
  const { error } = await send({ action: 'CANCEL_ANALYSIS', videoId: 'abc', requestId: 'quiet-1', reason: 'timeout' });
  assert.equal(error.title, 'Claude took too long');
  assert.deepEqual(error.writers.map((w) => w.id), ['claude_subscription', 'openai']);
  assert.doesNotMatch(JSON.stringify(error), /secret-/);
  assert.equal((await run).cancelled, true);
  assert.equal(await send({ action: 'CANCEL_ANALYSIS', videoId: 'abc', reason: 'navigation' }), undefined);
});

test('when the chosen AI was disconnected, the next one writes', async t => {
  reset();
  limitedClaude(t);
  Object.assign(state, { OPENAI_API_KEY: 'secret-openai', SELECTED_MODEL: 'claude_subscription' });
  const result = await send({ action: 'START_ANALYSIS', videoId: 'abc', requestId: 'gone-1' });
  assert.equal(result.meta?.provider, 'openai', JSON.stringify(result.error));
});

test('the error card opens settings at the AI it is about', async t => {
  await load('../background/service-worker.js');
  const opened = [];
  t.mock.method(chrome.tabs, 'create', ({ url }) => { opened.push(url); });
  await send({ action: 'OPEN_OPTIONS', view: 'key', provider: 'gemini' });
  await send({ action: 'OPEN_OPTIONS', view: 'ai' });
  await send({ action: 'OPEN_OPTIONS', view: 'nonsense', provider: 'gemini' });
  await send({ action: 'OPEN_OPTIONS', view: 'key', provider: 'a&b#c' });
  await send({ action: 'OPEN_OPTIONS', view: 'connect', provider: 'claude_subscription' });
  assert.deepEqual(opened, ['#key=gemini', '#ai', '', '#key=a%26b%23c', '#connect=claude_subscription'].map((hash) => `options/options.html${hash}`));
});
