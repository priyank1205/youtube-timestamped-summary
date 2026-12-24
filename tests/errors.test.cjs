// What the panel says and offers when something fails. The advice is only as good
// as the reason behind it, so half of this is about telling failures apart.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const load = (rel) => import(path.join(__dirname, rel));
const API = { name: 'Gemini API', plan: false };
const PLAN = { name: 'Claude', plan: true, signIn: 'Open Terminal, run claude, then type /login.' };

// Answer the next API request with this reply, and return the error it becomes.
async function failWith(t, file, client, config, status, body) {
  const module = await load(`../scripts/${file}`);
  t.mock.method(globalThis, 'fetch', async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
  return new module[client](config).callAPI('k', 'transcript', { modelId: 'some-model' }).then(() => null, (err) => err);
}
const gemini = (t, status, error) => failWith(t, 'gemini-client.js', 'GeminiClient', { defaultModel: 'some-model' }, status, { error });
const openai = (t, status, body, custom = false) => failWith(t, 'openai-compatible-client.js', 'OpenAICompatibleClient',
  { name: 'OpenAI', endpoint: 'https://api.openai.com/v1/chat/completions', isCustom: custom }, status, body);
const anthropic = (t, status, body) => failWith(t, 'anthropic-client.js', 'AnthropicClient',
  { name: 'Anthropic', endpoint: 'https://api.anthropic.com/v1/messages' }, status, body);

test('every failure says what happened and gives a way forward the panel knows', async () => {
  const { classifyError, ERROR_CODES } = await load('../scripts/errors.js');
  const panel = fs.readFileSync(path.join(__dirname, '../scripts/ui-builder.js'), 'utf8');
  const handled = panel.slice(panel.indexOf('const ERROR_ACTIONS'), panel.indexOf('function buildWriterChoices'));
  for (const code of Object.values(ERROR_CODES)) {
    for (const ai of [undefined, API, PLAN, { name: 'Mine', custom: true }]) {
      for (const detail of [undefined, 'brief', 'detailed']) {
        const shown = classifyError({ code, message: 'why' }, { ai, detail, model: detail && 'some-model' });
        const about = `${code} ${ai?.name} ${detail}`;
        assert.ok(shown.title && shown.detail, about);
        assert.doesNotMatch(shown.title + shown.detail, /undefined|null|\[object|[–—]/, about);
        if (shown.action) {
          assert.ok(shown.action.label.length <= 22, about);
          assert.match(handled, new RegExp(`\\n    ${shown.action.do}: `), `${about}: ${shown.action.do}`);
        }
        // Once an AI has been asked, its failure names it or offers another.
        if (ai && !['no_captions', 'captions_unreadable', 'captions_unplayed', 'video_changed', 'busy', 'helper_restart'].includes(code)) {
          assert.ok(shown.switchAi, about);
        }
      }
    }
  }
});

test('a signed-out subscription is told how to sign in, not to check a key it does not have', async () => {
  const { classifyError } = await load('../scripts/errors.js');
  const plan = classifyError({ code: 'auth' }, { ai: PLAN });
  assert.equal(plan.title, 'Claude is signed out');
  assert.match(plan.detail, /run claude, then type \/login/);
  assert.doesNotMatch(plan.title + plan.detail, /key/i);
  const key = classifyError({ code: 'auth' }, { ai: API });
  assert.equal(key.title, 'Gemini API rejected the API key');
  assert.deepEqual([key.action.do, key.action.main], ['key', true]);
});

test('a summary that was cut off offers the next shorter one, until there is none', async () => {
  const { classifyError } = await load('../scripts/errors.js');
  const action = (detail) => classifyError({ code: 'truncated' }, { ai: API, detail }).action;
  assert.deepEqual([action('detailed').level, action('detailed').label], ['standard', 'Try Standard']);
  assert.deepEqual([action('standard').level, action('standard').label], ['brief', 'Try Brief']);
  assert.equal(action('brief').do, 'settings');
});

test('something unrecognized is quoted, without anything secret', async () => {
  const { classifyError } = await load('../scripts/errors.js');
  const shown = classifyError({ code: 'unknown', message: 'x', said: 'Odd thing happened, key=abcdef123456' }, { ai: API });
  assert.equal(shown.title, "Gemini API couldn't write the summary");
  assert.match(shown.said, /^Odd thing happened/);
  assert.doesNotMatch(shown.said, /abcdef123456/);
  assert.equal(classifyError({ code: 'auth', said: 'whatever' }, { ai: API }).said, '', 'only where the reason is unknown');
});

test('Gemini: a spent day is told apart from a busy minute, and a bad request from a bad key', async (t) => {
  const { classifyError } = await load('../scripts/errors.js');
  const quota = (id) => ({ status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota, please check your plan and billing details.', details: [{ violations: [{ quotaId: id }] }] });
  const daily = await gemini(t, 429, quota('GenerateRequestsPerDayPerProjectPerModel-FreeTier'));
  assert.equal(daily.code, 'usage_limit');
  assert.equal(classifyError(daily, { ai: API }).detail, "Your API key's daily allowance is used up. It resets at midnight Pacific time.");
  assert.equal((await gemini(t, 429, quota('GenerateRequestsPerMinutePerProjectPerModel-FreeTier'))).code, 'rate_limit');
  assert.equal((await gemini(t, 400, { status: 'INVALID_ARGUMENT', message: 'API key not valid. Please pass a valid API key.' })).code, 'auth');
  assert.equal((await gemini(t, 400, { status: 'INVALID_ARGUMENT', message: 'The input token count (2000000) exceeds the maximum number of tokens allowed (1048576).' })).code, 'input_too_large');
  const where = await gemini(t, 400, { status: 'FAILED_PRECONDITION', message: 'User location is not supported for the API use.' });
  assert.equal(where.code, 'unknown');
  assert.match(classifyError(where, { ai: API }).said, /User location is not supported/);
});

test('OpenAI: no credit, a retired model, a wrong address and a gateway page', async (t) => {
  const { classifyError } = await load('../scripts/errors.js');
  const broke = await openai(t, 429, { error: { code: 'insufficient_quota', message: 'You exceeded your current quota.' } });
  assert.equal(classifyError(broke, { ai: { name: 'OpenAI' } }).title, 'OpenAI is out of credit');
  assert.equal((await openai(t, 429, { error: { code: 'rate_limit_exceeded', message: 'Slow down.' } })).code, 'rate_limit');
  assert.equal((await openai(t, 404, { error: { code: 'model_not_found', message: 'The model `x` does not exist or you do not have access to it.' } })).code, 'model_unavailable');
  assert.equal((await openai(t, 404, 'Not Found', true)).code, 'endpoint');
  assert.equal((await openai(t, 200, '<html>A site</html>', true)).code, 'endpoint');
  assert.equal((await openai(t, 502, '<html>Bad gateway</html>')).code, 'provider_down');
  assert.equal((await openai(t, 400, { error: { code: 'context_length_exceeded', message: "This model's maximum context length is 128000 tokens." } })).code, 'input_too_large');
  // Not a retired model and not a bad key: a setting this model doesn't take.
  assert.equal((await openai(t, 400, { error: { message: "Unsupported parameter: 'max_tokens' is not supported with this model." } })).code, 'unknown');
  const rejected = await openai(t, 401, { error: { message: 'Incorrect API key provided: sk-secret' } });
  assert.equal(rejected.code, 'auth');
  assert.doesNotMatch(rejected.message, /sk-secret/);
});

test('Anthropic: no credit is not a bad key, and an HTML error page is an outage', async (t) => {
  assert.equal((await anthropic(t, 400, { error: { message: 'Your credit balance is too low to access the Anthropic API.' } })).code, 'usage_limit');
  assert.equal((await anthropic(t, 400, { error: { message: 'prompt is too long: 210000 tokens > 200000 maximum' } })).code, 'input_too_large');
  assert.equal((await anthropic(t, 503, '<html>Unavailable</html>')).code, 'provider_down');
  assert.equal((await anthropic(t, 529, { error: { message: 'Overloaded' } })).code, 'provider_down');
});

test('the API and the subscription for Gemini cannot be mistaken for each other', async () => {
  const { PROVIDERS, modelLabel } = await load('../scripts/providers.js');
  assert.equal(PROVIDERS.gemini.name, 'Gemini API');
  assert.equal(PROVIDERS.gemini_subscription.name, 'Gemini subscription');
  assert.equal(modelLabel(PROVIDERS.gemini), 'Flash-Lite Latest');
});
