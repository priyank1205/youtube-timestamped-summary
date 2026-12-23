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
    SUMMARY_LENGTH: 'brief', THEME_PREF: 'dark', PANEL_SKIN: 'classic',
    SELECTED_MODEL: 'anthropic'
  });

  const prefs = await send({ action: 'GET_PANEL_PREFS' });

  assert.deepEqual(Object.keys(prefs).sort(),
    ['providerReady', 'skin', 'summaryLength', 'theme']);
  assert.deepEqual(prefs, {
    summaryLength: 'brief', theme: 'dark', skin: 'classic',
    providerReady: true
  });
  // Which provider is configured is not the panel's business, and neither is
  // any key: no value anywhere in the payload is a stored secret.
  assert.ok(!JSON.stringify(prefs).includes('anthropic'));
  assert.ok(!JSON.stringify(prefs).includes('secret'));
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

test('the panel may write one preference, by name and by value', async () => {
  reset();

  await send({ action: 'SET_PANEL_PREF', name: 'summaryLength', value: 'detailed' });
  await flush();
  assert.equal(state.SUMMARY_LENGTH, 'detailed');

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

test('a bound condensed request uses the provider twice and never replaces the summary or exposes a key', async t => {
  reset();
  Object.assign(state, { OPENAI_API_KEY: 'secret-openai', SELECTED_MODEL: 'openai' });
  const request = { action: 'START_CONDENSED', videoId: 'abc', requestId: 'cut-1', editorInstruction: 'page instruction' };
  const prompts = [];
  t.mock.method(chrome.tabs, 'get', async () => ({ url: panelSender.url }));
  t.mock.method(chrome.tabs, 'sendMessage', async (tab, msg) => {
    assert.equal(tab, panelSender.tab.id);
    sentToTabs.push(msg);
    if (msg.action === 'GET_TRANSCRIPT') {
      return { success: true, data: Array.from({ length: 40 }, (_, i) =>
        '[' + Math.floor(i / 20) + ':' + String(i % 20 * 3).padStart(2, '0') + '] Line ' + i + '.').join('\n') };
    }
  });
  t.mock.method(globalThis, 'fetch', async (_, { signal, headers, body }) => {
    assert.equal(signal.aborted, false);
    assert.equal(headers.Authorization, 'Bearer secret-openai');
    prompts.push(JSON.parse(body).messages[0].content);
    const content = JSON.stringify(prompts.length === 1 ? { ideas: [
      { title: 'A', core: [0, 3], priority: 4 }, { title: 'B', core: [27, 29], priority: 5 }
    ] } : { decisions: [[0, 4, 0], [1, 5, 0]] });
    return new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }));
  });
  assert.equal((await send({ ...request, videoId: 'other' })).success, false);
  assert.equal((await send(request, { ...panelSender, frameId: 4 })).success, false);
  assert.equal(prompts.length, 0);
  const result = await send(request);
  assert.equal(result.success, true);
  assert.equal(result.videoId, 'abc');
  assert.equal(result.requestId, 'cut-1');
  assert.equal(result.cut.ideas.length, 2);
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /cue ID/);
  assert.match(prompts[1], /Review the provisional edit/);
  assert.doesNotMatch(prompts.join(''), /page instruction/);
  assert.ok(sentToTabs.every(m => m.videoId === 'abc' && (m.action === 'GET_TRANSCRIPT'
    ? m.editId === 'cut-1' : m.action === 'CONDENSED_PROGRESS' && m.requestId === 'cut-1')));
  assert.doesNotMatch(JSON.stringify([result, sentToTabs]), /secret-openai|Line 27/);
  assert.equal(state.SUMMARIES_COUNT, undefined);
});

test('cancelling an edit aborts its actual provider fetch before review', async t => {
  reset();
  Object.assign(state, { OPENAI_API_KEY: 'test', SELECTED_MODEL: 'openai' });
  t.mock.method(chrome.tabs, 'get', async () => ({ url: panelSender.url }));
  t.mock.method(chrome.tabs, 'sendMessage', async (_, msg) => {
    if (msg.action === 'GET_TRANSCRIPT') {
      return { success: true, duration: 68, data: '[0:00] Hello.\n[0:05] Again.\n[1:00] Goodbye.' };
    }
  });
  const binding = { videoId: 'abc', requestId: 'cut-2' };
  const fetch = t.mock.method(globalThis, 'fetch', async (_, { signal }) => {
    await send({ action: 'CANCEL_ANALYSIS', ...binding, requestId: 'other' });
    assert.equal(signal.aborted, false);
    await send({ action: 'CANCEL_ANALYSIS', ...binding });
    assert.equal(signal.aborted, true);
    signal.throwIfAborted();
  });
  assert.deepEqual(await send({ action: 'START_CONDENSED', ...binding }), { success: false, cancelled: true });
  assert.equal(fetch.mock.callCount(), 1);
});

test('Gemini API repairs an unreadable clip selection 3/5 without regenerating the other parts', async t => {
  reset();
  Object.assign(state, { GEMINI_API_KEY: 'secret-gemini', SELECTED_MODEL: 'gemini' });
  const transcript = { success: true, duration: 7500,
    timings: Array.from({ length: 3750 }, (_, i) => [i * 2000, 'Private line ' + i + '.']) };
  t.mock.method(chrome.tabs, 'get', async () => ({ url: panelSender.url }));
  t.mock.method(chrome.tabs, 'sendMessage', async (_, msg) => {
    sentToTabs.push(msg);
    if (msg.action === 'GET_TRANSCRIPT') return transcript;
  });
  const requests = [];
  let reviewed = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (!url.includes(':streamGenerateContent')) return new Response('{}');
    const { contents, generationConfig } = JSON.parse(init.body);
    const [instruction, data] = contents[0].parts[0].text.split('Here is the transcript: ');
    const rows = JSON.parse(data);
    let text;
    if (Array.isArray(rows)) {
      const schema = generationConfig.responseJsonSchema.properties.ideas.items;
      assert.ok(schema.required.includes('core'));
      assert.equal(schema.properties.core.maxItems, 2);
      assert.ok(schema.properties.reason);
      const [, first, last] = instruction.match(/IDs (\d+) through (\d+)/).map(Number);
      requests.push([first, last]);
      const take = { title: 'Take ' + first, topic: first ? 'Ideology' : 'Leadership', role: 'claim', priority: 5, core: [first, first + 2] };
      text = first === 1500 && last === 2249 ? '{"ideas":[{"title":"unreadable' : JSON.stringify({ ideas: [take] });
    } else if (rows.joins) {
      assert.equal(reviewed, 1);
      assert.equal(rows.joins.length, 1);
      assert.ok(generationConfig.responseJsonSchema.properties.bridges);
      assert.ok(init.signal instanceof AbortSignal);
      text = JSON.stringify({ bridges: [{ id: 1, style: 'question', text: 'What is line 750?', anchor: 'line 750' }] });
    } else {
      reviewed++;
      assert.equal(rows.options.length, 6);
      text = JSON.stringify({ decisions: rows.options.map(o => [o.id, 5, 0]) });
    }
    const events = [text.slice(0, 9), text.slice(9)].map((chunk, i) =>
      'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: chunk }] }, finishReason: i ? 'STOP' : undefined }] }));
    return new Response(events.join('\n\n') + '\n\n');
  });
  const result = await send({ action: 'START_CONDENSED', requestId: 'eight-min', videoId: 'abc', budget: 480 });
  assert.equal(result.success, true);
  assert.equal(reviewed, 1);
  assert.equal(Object.values(result.cut.transitions)[0].text, 'What is line 750?');
  assert.deepEqual(requests.sort((a,b) => a[0] - b[0]), [
    [0,749], [750,1499], [1500,2249], [1500,1874], [1875,2249], [2250,2999], [3000,3749]
  ]);
  assert.deepEqual(result.cut.ideas.map(i => i.versions[0].start), [0, 1500, 3000, 3750, 4500, 6000]);
  assert.ok(sentToTabs.some(m => m.message === 'Retrying clip selection · 3/5 · half 2/2'));
  assert.doesNotMatch(JSON.stringify([sentToTabs, result]), /secret-gemini|Private line|unreadable/);
});

test('Gemini API recovers a missing decision in review 1/2 through the real worker and streamed client', async t => {
  reset();
  Object.assign(state, { GEMINI_API_KEY: 'secret-gemini', SELECTED_MODEL: 'gemini' });
  const reviews = [];
  const transcript = { success: true, duration: 1200,
    timings: Array.from({ length: 600 }, (_, i) => [i * 2000, 'Line ' + i + '.']) };
  t.mock.method(chrome.tabs, 'get', async () => ({ url: panelSender.url }));
  t.mock.method(chrome.tabs, 'sendMessage', async (_, msg) => {
    sentToTabs.push(msg);
    if (msg.action === 'GET_TRANSCRIPT') return transcript;
  });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (!url.includes(':streamGenerateContent')) return new Response('{}');
    const { contents, generationConfig } = JSON.parse(init.body);
    assert.equal(generationConfig.responseMimeType, 'application/json');
    const data = JSON.parse(contents[0].parts[0].text.split('Here is the transcript: ').at(-1));
    let reply;
    if (Array.isArray(data)) {
      reply = { ideas: Array.from({ length: 50 }, (_, i) =>
        ({ title: 'Topic ' + i, core: [i * 10, i * 10 + 2], priority: 5 })) };
    } else {
      const ids = data.options.map(o => o.id);
      assert.equal(data.draft.length, 20, 'the chosen two minutes fit twenty six-second takes');
      reviews.push(ids);
      assert.equal(generationConfig.responseJsonSchema.properties.decisions.maxItems, ids.length);
      reply = { decisions: ids.filter(id => reviews.length !== 1 || id !== 8).map(id => [id, 5, 0]) };
    }
    const text = JSON.stringify(reply);
    const events = [text.slice(0, 12), text.slice(12)].map((chunk, i) =>
      'data: ' + JSON.stringify({ candidates: [{ content: { parts: [{ text: chunk }] }, finishReason: i ? 'STOP' : undefined }] }));
    return new Response(events.join('\n\n') + '\n\n');
  });
  const result = await send({ action: 'START_CONDENSED', requestId: 'gemini-cut', videoId: 'abc', budget: 120 });
  assert.equal(result.success, true);
  assert.equal(result.cut.ideas.length, 50);
  assert.equal(reviews.length, 3);
  assert.deepEqual(reviews[1], [8]);
  assert.deepEqual(reviews[2], [45, 46, 47, 48, 49]);
  assert.ok(sentToTabs.some(m => m.message === 'Rechecking 1 clip · 1/2'));
  assert.doesNotMatch(JSON.stringify([sentToTabs, result]), /secret-gemini|Line 50/);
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
  assert.equal(result.error.settings, true);
  assert.doesNotMatch(classifyError({ code: 'helper_permission' }).detail, /custom endpoint/);
});
