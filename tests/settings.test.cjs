// The settings page's own logic: the order the AIs are asked in, connecting and
// disconnecting them, a server's address, and what the counts say. How it looks is
// checked by eye, at dev/options.html.

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const state = {};
let sent = [];
globalThis.chrome = {
  runtime: {
    sendMessage: async (m) => { sent.push(m.action); },
    onMessage: { addListener() {}, removeListener() {} }
  },
  storage: {
    local: {
      get: async (keys) => (keys ? Object.fromEntries([keys].flat().filter((k) => k in state).map((k) => [k, structuredClone(state[k])])) : structuredClone(state)),
      set: async (values) => { Object.assign(state, structuredClone(values)); },
      remove: async (keys) => { for (const k of [keys].flat()) delete state[k]; }
    }
  },
  permissions: { contains: async () => true, remove: async () => true, request: async () => true }
};
const load = (file) => import(path.join(__dirname, '..', file));
const answer = (status, body) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
beforeEach(() => { for (const k of Object.keys(state)) delete state[k]; sent = []; });

test('the chosen AI comes first, then the order they were put in, then the rest', async () => {
  const { inOrder } = await load('scripts/providers.js');
  const ids = ['gemini', 'openai', 'anthropic'];
  assert.deepEqual(inOrder(ids, {}), ids);
  assert.deepEqual(inOrder(ids, { SELECTED_MODEL: 'auto' }), ids);
  assert.deepEqual(inOrder(ids, { SELECTED_MODEL: 'anthropic', AI_ORDER: ['openai', 'gone', 'gemini'] }), ['anthropic', 'openai', 'gemini']);
  assert.deepEqual(inOrder(ids, { SELECTED_MODEL: 'gone', AI_ORDER: ['openai'] }), ['openai', 'gemini', 'anthropic']);
});

test('trouble is kept only when it will still be there next time', async () => {
  const { troubleFrom, resetTime, stillTrue, isUsedUp } = await load('scripts/ai-trouble.js');
  const now = new Date(2026, 11, 25, 14, 0).getTime(), hour = 3600000;
  assert.equal(troubleFrom({ code: 'provider_down' }, {}, now), null);
  assert.equal(troubleFrom({ code: 'auth' }, { isLocal: true }, now).why, 'out');
  assert.equal(troubleFrom({ code: 'auth' }, {}, now).why, 'key');
  assert.equal(resetTime('at 6:00 PM', now), now + 4 * hour);
  assert.equal(resetTime('at 12:20am', now), now + 10 * hour + 1200000, 'the next one, not this morning’s');
  assert.equal(resetTime('in 2 hours 5 minutes', now), now + 2 * hour + 300000);
  assert.equal(new Date(resetTime('on Jan 3, 5 PM', now)).toDateString(), new Date(2027, 0, 3).toDateString());
  assert.equal(resetTime('soon', now), null);
  const used = { why: 'used', at: now, until: now + hour }, unknown = { why: 'used', at: now, until: null };
  assert.equal(stillTrue(used, now + 2 * hour), false);
  assert.equal(stillTrue(unknown, now + 2 * hour), true);
  assert.equal(isUsedUp(unknown, now), false, 'without a time it is still asked');
});

test('a key is kept only if it works, and a new AI steps in after the others', async (t) => {
  const { connectKey } = await load('options/ais.js');
  Object.assign(state, { OPENAI_API_KEY: 'one', SELECTED_MODEL: 'openai' });
  const fetch = t.mock.method(globalThis, 'fetch', answer(401, { error: { type: 'authentication_error', message: 'invalid x-api-key' } }));
  assert.deepEqual(await connectKey('anthropic', 'sk-ant-bad'), { ok: false, why: 'refused' });
  assert.equal(state.ANTHROPIC_API_KEY, undefined);
  fetch.mock.mockImplementation(answer(200, { data: [{ id: 'claude-haiku-9', display_name: 'Claude Haiku 9' }] }));
  assert.deepEqual(await connectKey('anthropic', 'sk-ant-good'), { ok: true });
  assert.equal(state.ANTHROPIC_API_KEY, 'sk-ant-good');
  assert.deepEqual(state.AI_ORDER, ['openai', 'anthropic']);
  assert.equal(state.SELECTED_MODEL, 'openai');
  assert.ok(sent.includes('KEYS_CHANGED'));
});

test('disconnecting can be taken back, exactly', async () => {
  const { disconnect, readAis } = await load('options/ais.js');
  Object.assign(state, {
    GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'o', openai_MODEL: 'gpt-x', SELECTED_MODEL: 'openai', AI_ORDER: ['openai', 'gemini'],
    CUSTOM_PROVIDERS: [{ id: 'custom_1', name: 'Mine', isCustom: true, storageKey: 'CUSTOM_1', endpoint: 'https://mine.example/v1/chat/completions', defaultModel: 'm', modelsList: 'm' }],
    CUSTOM_1: 'k'
  });
  for (const id of ['openai', 'custom_1']) {
    const before = structuredClone(state), ai = readAis(state).find((a) => a.id === id);
    const { undo } = await disconnect(ai);
    assert.ok(!readAis(state).some((a) => a.id === id));
    assert.ok(!JSON.stringify(state).includes(ai.provider.storageKey + '":'));
    if (id === 'openai') assert.equal(state.SELECTED_MODEL, 'gemini', 'the next one takes over');
    await undo();
    for (const [key, value] of Object.entries(before)) assert.deepEqual(state[key], value, key);
  }
});

test('any part of a server’s address is enough', async () => {
  const { readAddress } = await load('options/ais.js');
  const full = 'https://ai.example/v1/chat/completions';
  for (const typed of ['https://ai.example', 'https://ai.example/v1/', full]) assert.equal(readAddress(typed).url, full);
  assert.equal(readAddress('http://localhost:11434').url, 'http://localhost:11434/v1/chat/completions');
  assert.ok(readAddress('http://ai.example').error, 'a key never goes out unencrypted');
  assert.ok(readAddress('not an address').error);
});

test('saved values that make no sense fall back to the usual ones', async () => {
  const { readPrefs } = await load('options/choices.js');
  const usual = { skin: 'quiet', pen: 'video', theme: 'system', level: 'standard', asides: true, place: 'adaptive', style: 'word', pictures: true };
  assert.deepEqual(readPrefs({}), usual);
  assert.deepEqual(readPrefs({ PANEL_SKIN: 'classic', SUMMARY_LENGTH: 7, ASIDE_PLACE: null }), usual);
});

test('the counts say what is known and leave out what is not', async () => {
  const { nextRound, pace, readStats, span } = await load('options/stats.js');
  assert.deepEqual([0, 40, 300, 42000, 500000, 172800].map(span), ['0m', 'Under a minute', '5m', '11h 40m', '5d 18h', '2d']);
  const day = 86400000, now = 100 * day;
  assert.equal(pace(1, now - 100, now), 'Today');
  assert.equal(pace(20, now - 10 * day, now), 'About 2 a day');
  assert.equal(pace(5, now - 10 * day, now), 'About one every 2 days');
  const old = readStats({ SUMMARIES_COUNT: 140, SECONDS_SAVED: 500000, VIDEO_SECONDS_TOTAL: 0 }, now);
  assert.deepEqual([old.count, old.saved, old.video, old.points, old.since], [140, 500000, null, null, null]);
  assert.equal(nextRound(25), 50);
});
