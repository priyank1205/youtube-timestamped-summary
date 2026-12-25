// Sign in with ChatGPT, and summaries through the plan it gives access to.
// OpenAI is a stand-in here, but its identity tokens are really signed.

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const load = (rel) => import(path.join(__dirname, rel));
const local = {};
const session = {};
const area = (state) => ({
  get: async (keys) => Object.fromEntries([].concat(keys).filter((k) => k in state).map((k) => [k, structuredClone(state[k])])),
  set: async (values) => { Object.assign(state, structuredClone(values)); },
  remove: async (keys) => { for (const k of [].concat(keys)) delete state[k]; }
});
const sent = [];
const closed = [];
globalThis.chrome = {
  runtime: { sendMessage: async (message) => { sent.push(['settings', message]); } },
  storage: { local: area(local), session: area(session) },
  windows: { get: async () => ({ left: 100, top: 50, width: 1400, height: 900 }), create: async (o) => { chrome.opened = o; return { id: 5, tabs: [{ id: 50 }] }; } },
  tabs: { remove: async (id) => { closed.push(id); }, update: async () => {}, sendMessage: async (id, message) => { sent.push([id, message]); }, query: async () => [] }
};

const b64 = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
const pair = crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
async function identity(claims, key) {
  const body = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64(claims)}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key || (await pair).privateKey, new TextEncoder().encode(body));
  return `${body}.${Buffer.from(signature).toString('base64url')}`;
}

// Answers of the stand-in, by address. Each is a function of the request.
let openai;
const asked = [];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
globalThis.fetch = async (url, init = {}) => {
  asked.push({ url: String(url), init });
  if (String(url).endsWith('jwks.json')) return json({ keys: [{ ...(await crypto.subtle.exportKey('jwk', (await pair).publicKey)), kid: 'k1' }] });
  const name = String(url).split('/').pop();
  return openai[name](init);
};

const SCOPES = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
beforeEach(() => {
  for (const state of [local, session]) for (const key of Object.keys(state)) delete state[key];
  asked.length = sent.length = closed.length = 0;
  openai = {};
});

// A sign-in up to OpenAI's answer. `change` bends the identity or the reply.
async function signIn({ claims = {}, reply = {}, callback = {}, key } = {}) {
  const { beginSignIn, finishSignIn } = await load('../scripts/chatgpt-sign-in.js');
  const { url, attempt } = await beginSignIn();
  openai.token = async () => json({
    access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600, scope: SCOPES,
    id_token: await identity({ iss: 'https://auth.openai.com', aud: callback.client_id || attempt.clientId || 'oaiapp_1', nonce: attempt.nonce, exp: Date.now() / 1000 + 600, sub: 'person-1', email: 'a@example.com', ...claims }, key),
    ...reply
  });
  const answer = new URLSearchParams({ code: 'the-code', state: attempt.state, client_id: 'oaiapp_1', ...callback });
  return { url: new URL(url), attempt, finish: () => finishSignIn(attempt, `${attempt.redirectUri}?${answer}`) };
}

test('a first sign-in asks OpenAI the way its guide says', async () => {
  const { url, attempt, finish } = await signIn();
  const query = Object.fromEntries(url.searchParams);
  assert.equal(url.origin + url.pathname, 'https://auth.openai.com/api/accounts/authorize');
  assert.equal(query.client_id, 'dynamic_agent_client');
  assert.equal(query.scope, SCOPES);
  assert.equal(query.resource, 'https://api.openai.com/v1');
  assert.match(query.redirect_uri, /^http:\/\/127\.0\.0\.1:\d{5}\/auth\/callback$/);
  assert.match(query.ext_agent_host_id, /^urn:uuid:[0-9a-f-]{36}$/);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(attempt.verifier));
  assert.equal(query.code_challenge, Buffer.from(digest).toString('base64url'));

  await finish();
  const exchange = new URLSearchParams(asked.find((a) => a.url.endsWith('/token')).init.body);
  assert.equal(exchange.get('client_id'), 'oaiapp_1');
  assert.equal(exchange.get('code_verifier'), attempt.verifier);
  assert.equal(exchange.get('redirect_uri'), attempt.redirectUri);
  assert.equal(local.CHATGPT_ACCOUNT.refreshToken, 'refresh-1');
});

test('the next sign-in uses the same registration and the same browser id', async () => {
  const first = await signIn();
  await first.finish();
  const second = await signIn();
  assert.equal(second.url.searchParams.get('client_id'), 'oaiapp_1');
  assert.equal(second.url.searchParams.has('agent_name_hint'), false);
  assert.equal(second.url.searchParams.get('ext_agent_host_id'), first.url.searchParams.get('ext_agent_host_id'));
  assert.notEqual(second.attempt.state, first.attempt.state);
});

test('an answer that cannot be trusted is refused and leaves nothing behind', async () => {
  const other = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const bad = {
    'another state': { callback: { state: 'someone-else' } },
    'another issuer in the address': { callback: { iss: 'https://evil.example' } },
    'another nonce': { claims: { nonce: 'old' } },
    'another audience': { claims: { aud: 'oaiapp_2' } },
    'another issuer': { claims: { iss: 'https://evil.example' } },
    'an expired token': { claims: { exp: Date.now() / 1000 - 3600 } },
    'a forged signature': { key: other.privateKey },
    'no registration': { callback: { client_id: 'dynamic_agent_client' } }
  };
  for (const [what, change] of Object.entries(bad)) {
    const { finish } = await signIn(change);
    await assert.rejects(finish, what);
    assert.equal(local.CHATGPT_ACCOUNT.refreshToken, undefined, what);
  }
});

test('without permission to use the plan it does not count as signed in', async () => {
  const { finish } = await signIn({ reply: { scope: 'openid profile email' } });
  await assert.rejects(finish, (err) => err.declined === true);
  assert.equal(local.CHATGPT_ACCOUNT.refreshToken, undefined);
  const refused = await signIn({ callback: { error: 'access_denied' } });
  await assert.rejects(refused.finish, (err) => err.declined === true);
});

test('tokens refresh once for everyone who asks, and the new one is kept', async () => {
  const { accessToken } = await load('../scripts/chatgpt-sign-in.js');
  local.CHATGPT_ACCOUNT = { clientId: 'oaiapp_1', accessToken: 'old', refreshToken: 'r1', expiresAt: Date.now() + 1000 };
  let refreshes = 0;
  openai.token = async (init) => {
    const body = new URLSearchParams(init.body);
    assert.equal(body.get('refresh_token'), `r${++refreshes}`);
    return json({ access_token: 'new', refresh_token: `r${refreshes + 1}`, expires_in: 3600 });
  };
  const all = await Promise.all([accessToken(), accessToken(), accessToken()]);
  assert.deepEqual(all, ['new', 'new', 'new']);
  assert.equal(refreshes, 1);
  assert.equal(local.CHATGPT_ACCOUNT.refreshToken, 'r2');
});

test('only an answer that ends the session clears it', async () => {
  const { accessToken, isSignedIn } = await load('../scripts/chatgpt-sign-in.js');
  const account = { clientId: 'oaiapp_1', accessToken: 'old', refreshToken: 'r1', expiresAt: 0 };
  local.CHATGPT_ACCOUNT = { ...account };
  openai.token = async () => json({}, 503);
  await assert.rejects(accessToken(), (err) => err.code === 'provider_down');
  assert.equal(await isSignedIn(), true);
  openai.token = async () => json({ error: 'invalid_grant' }, 400);
  await assert.rejects(accessToken(), (err) => err.code === 'auth');
  assert.equal(await isSignedIn(), false);
  assert.equal(local.CHATGPT_ACCOUNT.clientId, 'oaiapp_1');
});

const stream = (events) => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
async function client() {
  const { PROVIDERS } = await load('../scripts/providers.js');
  const provider = PROVIDERS.chatgpt_subscription;
  local.CHATGPT_ACCOUNT = { clientId: 'oaiapp_1', accessToken: 'good', refreshToken: 'r1', expiresAt: Date.now() + 3600e3 };
  openai.models = async () => json({ models: [{ slug: 'hidden', visibility: 'hide' }, { slug: 'gpt-a', display_name: 'GPT A', visibility: 'list' }] });
  return new provider.clientClass(provider);
}

test('a summary streams, and carries nothing the plan route rejects', async () => {
  const chatgpt = await client();
  openai.responses = async () => stream([
    { type: 'response.output_text.delta', delta: '>One' }, { type: 'response.output_text.delta', delta: ' [0:10]' }, { type: 'response.completed', response: {} }]);
  const seen = [];
  const reply = await chatgpt.callAPI('signed_in', '[0:10] words', { modelId: 'default', onText: (t) => seen.push(t) });
  assert.deepEqual(reply, { text: '>One [0:10]', finishReason: 'stop' });
  assert.deepEqual(seen, ['>One', '>One [0:10]']);
  const body = JSON.parse(asked.find((a) => a.url.endsWith('/responses')).init.body);
  assert.equal(body.model, 'gpt-a');
  assert.equal(body.store, false);
  assert.equal(body.stream, true);
  for (const field of ['max_output_tokens', 'temperature', 'metadata', 'previous_response_id']) assert.equal(field in body, false);
});

test('a reply that stops early is never passed off as whole', async () => {
  const chatgpt = await client();
  openai.responses = async () => stream([{ type: 'response.output_text.delta', delta: 'half' }]);
  await assert.rejects(chatgpt.callAPI('signed_in', '', { modelId: 'gpt-a' }), (err) => err.code === 'network');
  openai.responses = async () => stream([{ type: 'response.output_text.delta', delta: 'half' }, { type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } }]);
  assert.equal((await chatgpt.callAPI('signed_in', '', { modelId: 'gpt-a' })).finishReason, 'length');
});

test('an extra the account may not use is left out, a turned-down token is renewed', async () => {
  const chatgpt = await client();
  const bodies = [];
  openai.responses = async (init) => {
    bodies.push(JSON.parse(init.body));
    return bodies.length === 1
      ? json({ error: { code: 'subscription_sharing_unsupported_capability', param: 'tools' } }, 400)
      : stream([{ type: 'response.completed', response: {} }]);
  };
  await chatgpt.callAPI('signed_in', '', { modelId: 'gpt-a', search: true });
  assert.equal(bodies[0].tools[0].type, 'web_search');
  assert.equal('tools' in bodies[1], false);

  openai.token = async () => json({ access_token: 'renewed', refresh_token: 'r2', expires_in: 3600 });
  openai.responses = async (init) => (init.headers.Authorization === 'Bearer good' ? json({}, 401) : stream([{ type: 'response.completed', response: {} }]));
  await chatgpt.callAPI('signed_in', '', { modelId: 'gpt-a' });
  assert.equal(local.CHATGPT_ACCOUNT.accessToken, 'renewed');
});

test('what OpenAI refuses is explained, with the button that helps', async () => {
  const { classifyError } = await load('../scripts/errors.js');
  const chatgpt = await client();
  const ai = { name: 'ChatGPT', plan: true, direct: true };
  const fail = async (status, body) => {
    openai.responses = async () => json(body, status);
    const err = await chatgpt.callAPI('signed_in', '', { modelId: 'gpt-a' }).then(() => null, (e) => e);
    return classifyError(err, { ai });
  };
  const limit = await fail(429, { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'Limit' } });
  assert.equal(limit.code, 'usage_limit');
  assert.equal(limit.action.do, 'usage');
  const policy = await fail(403, { detail: 'Not available in your region' });
  assert.equal(policy.code, 'plan_not_allowed');
  assert.match(policy.said, /region/);
  assert.equal((await fail(403, { error: { code: 'subscription_sharing_user_not_eligible' } })).code, 'plan_not_allowed');
  assert.equal(classifyError({ code: 'auth', message: '' }, { ai }).action.do, 'signin');
  // Late in a stream it means the same.
  openai.responses = async () => stream([{ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } }]);
  await assert.rejects(chatgpt.callAPI('signed_in', '', { modelId: 'gpt-a' }), (err) => err.code === 'usage_limit');
});

test('the window closes itself, connects ChatGPT and tells the tab that asked', async () => {
  const { openChatGPTSignIn, onSignInTabUpdated } = await load('../background/connect.js');
  await client();
  delete local.CHATGPT_ACCOUNT;
  await openChatGPTSignIn({ id: 7, windowId: 1 });
  assert.equal(chrome.opened.type, 'popup');
  const { attempt } = session.CHATGPT_SIGN_IN_PENDING;
  openai.token = async () => json({
    access_token: 'a', refresh_token: 'r', expires_in: 3600, scope: SCOPES,
    id_token: await identity({ iss: 'https://auth.openai.com', aud: 'oaiapp_1', nonce: attempt.nonce, exp: Date.now() / 1000 + 600, sub: 'p' })
  });
  await onSignInTabUpdated(50, 'http://127.0.0.1:1/other?code=x');
  assert.equal(closed.length, 0);
  await onSignInTabUpdated(50, `${attempt.redirectUri}?code=c&client_id=oaiapp_1&state=${attempt.state}`);
  assert.deepEqual(closed, [50]);
  assert.equal(local.CHATGPT_SUBSCRIPTION, 'signed_in');
  assert.equal(local.SELECTED_MODEL, 'chatgpt_subscription');
  assert.deepEqual(sent.find(([to]) => to === 7)[1], { action: 'CHATGPT_SIGN_IN', ok: true });
  assert.ok(!JSON.stringify(sent).includes('person'));
});

test('closing the window is not an error', async () => {
  const { openChatGPTSignIn, onSignInTabRemoved } = await load('../background/connect.js');
  await openChatGPTSignIn({ id: 7, windowId: 1 });
  await onSignInTabRemoved(50);
  assert.deepEqual(sent.find(([to]) => to === 7)[1], { action: 'CHATGPT_SIGN_IN', ok: false, closed: true });
  assert.equal('CHATGPT_SIGN_IN_PENDING' in session, false);
});

test('a sign-in the popup started brings the popup back, and says what went wrong', async (t) => {
  const { openChatGPTSignIn, onSignInTabUpdated, onSignInTabRemoved, PROBLEM_KEY } = await load('../background/connect.js');
  const shown = [], opened = [];
  chrome.windows.getLastFocused = async () => ({ id: 3, left: 0, top: 0, width: 1200, height: 800 });
  chrome.windows.update = async () => {};
  chrome.action = { openPopup: async (o) => { shown.push(o.windowId); } };
  chrome.runtime.getURL = (p) => p;
  chrome.tabs.create = async ({ url }) => { opened.push(url); };
  t.after(() => { delete chrome.action; delete chrome.tabs.create; });
  t.mock.method(console, 'warn', () => {});

  const fail = async () => {
    await openChatGPTSignIn(undefined, { fromPopup: true });
    const { attempt } = session.CHATGPT_SIGN_IN_PENDING;
    openai.token = async () => { throw new TypeError('Failed to fetch'); };
    await onSignInTabUpdated(50, `${attempt.redirectUri}?code=c&client_id=oaiapp_1&state=${attempt.state}`);
  };
  await fail();
  assert.deepEqual(shown, [3]);
  assert.match(session[PROBLEM_KEY], /reached|finish/);
  assert.equal(local.CHATGPT_SUBSCRIPTION, undefined);

  // A browser that won't open it shows settings instead.
  chrome.action.openPopup = async () => { throw new Error('No popup'); };
  await fail();
  assert.deepEqual(opened, ['options/options.html#ai']);

  // Closing the window is giving up, which needs no answer.
  await openChatGPTSignIn(undefined, { fromPopup: true });
  await onSignInTabRemoved(50);
  assert.equal(opened.length, 1);
});

test('without the helper, Claude and Gemini are offered with a key', async (t) => {
  const { connectChoices } = await load('../background/connect.js');
  t.after(() => { delete chrome.runtime.getPlatformInfo; });
  chrome.runtime.id = 'x';
  for (const [os, words] of [['mac', /plan/], ['win', /key/]]) {
    chrome.runtime.getPlatformInfo = async () => ({ os });
    const [chatgpt, claude, gemini] = await connectChoices();
    assert.equal(chatgpt.name, 'Continue with ChatGPT');
    assert.match(claude.note, words);
    assert.match(gemini.note, words);
  }
});
