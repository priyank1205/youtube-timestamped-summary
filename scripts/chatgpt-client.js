// scripts/chatgpt-client.js
//
// Summaries through a ChatGPT plan. There are two ways to it, and the stored
// value says which one this browser uses:
//
//   'signed_in'   the person signed in with ChatGPT (chatgpt-sign-in.js), and
//                 OpenAI is asked directly. Nothing to install.
//   'connected'   the helper in native-host/ runs the Codex app that is signed
//                 in on this computer. Everything of it is in SubscriptionClient.

import { SubscriptionClient } from './subscription-client.js';
import { composeSummaryPrompt } from './constants.js';
import { apiError, codeForStatus, ERROR_CODES, replyError } from './errors.js';
import { accessToken, SIGNED_IN } from './chatgpt-sign-in.js';
import { readEvents } from './event-stream.js';

const RESPONSES_URL = 'https://api.openai.com/v1/responses';
const MODELS_URL = 'https://api.openai.com/v1/models';

// OpenAI's own codes for using a plan from another app, where the HTTP status
// alone would say something else.
const PLAN_CODES = {
  subscription_sharing_user_not_eligible: ERROR_CODES.PLAN_NOT_ALLOWED,
  subscription_sharing_usage_unavailable: ERROR_CODES.PROVIDER_DOWN,
  subscription_sharing_user_unavailable: ERROR_CODES.PROVIDER_DOWN,
  subscription_sharing_invalid_user: ERROR_CODES.AUTH,
  context_length_exceeded: ERROR_CODES.INPUT_TOO_LARGE,
  rate_limit_exceeded: ERROR_CODES.RATE_LIMIT,
  server_error: ERROR_CODES.PROVIDER_DOWN,
  model_not_found: ERROR_CODES.MODEL_UNAVAILABLE
};

function planError(status, error, detail) {
  const said = error?.message || (typeof detail === 'string' ? detail : '') || '';
  if (error?.code === 'subscription_sharing_usage_limit_exceeded') {
    return replyError('ChatGPT', status || 429, said, { limit: { name: 'ChatGPT', plan: true, allowance: null, resets: null } });
  }
  const code = PLAN_CODES[error?.code];
  if (code) return Object.assign(apiError(code, `ChatGPT: ${said || error.code}`, status), { said });
  // Without a code, a 403 is OpenAI's own policy (a country or a workspace) and
  // not a sign-in that went stale.
  if (status === 403) return Object.assign(apiError(ERROR_CODES.PLAN_NOT_ALLOWED, `ChatGPT: ${said || 'not allowed'}`, status), { said });
  return replyError('ChatGPT', status || 500, said);
}

class ChatGPTClient extends SubscriptionClient {
  async callAPI(credential, transcript, options = {}) {
    if (credential !== SIGNED_IN) return super.callAPI(credential, transcript, options);
    const prompt = `${composeSummaryPrompt(options)}\n\nHere is the transcript: ${transcript}`;
    const request = {
      model: await this.modelFor(options.modelId),
      input: [{ role: 'user', content: prompt }],
      store: false,
      stream: true
    };
    // Both are optional extras that a model or a workspace may not allow.
    const extras = { reasoning: { effort: 'low' }, ...(options.search ? { tools: [{ type: 'web_search' }] } : {}) };
    let response = await this.send({ ...request, ...extras }, options);
    if (response.status === 400) {
      const body = await response.json().catch(() => ({}));
      const about = `${body.error?.code} ${body.error?.param} ${body.error?.message}`;
      if (!/unsupported|reasoning|tools|web_search/i.test(about)) throw planError(400, body.error, body.detail);
      response = await this.send(request, options);
    }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw planError(response.status, body.error, body.detail);
    }

    let text = '';
    for await (const event of readEvents(response)) {
      options.onActivity?.();
      if (event.type === 'response.output_text.delta') {
        text += event.delta || '';
        options.onText?.(text);
      } else if (event.type === 'response.completed') {
        return { text, finishReason: 'stop' };
      } else if (event.type === 'response.incomplete') {
        const reason = event.response?.incomplete_details?.reason;
        if (reason === 'content_filter') throw apiError(ERROR_CODES.BLOCKED, 'ChatGPT stopped at its content filter.');
        return { text, finishReason: 'length' };
      } else if (event.type === 'response.failed' || event.type === 'error') {
        throw planError(0, event.response?.error || event.error || event);
      }
    }
    // Only response.completed means the whole answer arrived.
    throw apiError(ERROR_CODES.NETWORK, 'The connection to ChatGPT ended before the summary did.');
  }

  // One request, sent again with a new token if this one was just turned down.
  async send(body, { signal } = {}) {
    const post = (token) => fetch(RESPONSES_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      signal,
      body: JSON.stringify(body)
    });
    const token = await accessToken();
    const response = await post(token);
    return response.status === 401 ? post(await accessToken({ refused: token })) : response;
  }

  // 'default' is the first model OpenAI lists for this account. Looked up once
  // for all the parts of a long video.
  async modelFor(modelId) {
    if (modelId && modelId !== 'default') return modelId;
    this.listed ??= this.planModels();
    const [first] = await this.listed.catch((err) => { this.listed = null; throw err; });
    if (!first) throw apiError(ERROR_CODES.MODEL_UNAVAILABLE, 'ChatGPT listed no models for this account.');
    return first.id;
  }

  async planModels() {
    const read = async (token) => fetch(MODELS_URL, { headers: { Authorization: `Bearer ${token}` } });
    let response;
    try {
      const token = await accessToken();
      response = await read(token);
      if (response.status === 401) response = await read(await accessToken({ refused: token }));
    } catch (err) {
      throw err?.code ? err : apiError(ERROR_CODES.NETWORK, `Could not reach ChatGPT: ${err.message}`);
    }
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw body.error || response.status === 403 ? planError(response.status, body.error, body.detail)
        : apiError(codeForStatus(response.status), `ChatGPT's model list failed (${response.status}).`, response.status);
    }
    const { models } = await response.json().catch(() => ({}));
    return (Array.isArray(models) ? models : [])
      .filter((m) => m?.slug && m.visibility === 'list')
      .map((m) => ({ id: m.slug, name: m.display_name || m.slug }));
  }

  async validateKey(credential, modelId) {
    if (credential !== SIGNED_IN) return super.validateKey(credential, modelId);
    const model = modelId || this.providerConfig.defaultModel;
    try {
      const models = await this.fetchModels(credential);
      return { status: models.some((m) => m.id === model) ? 'valid' : 'model_unavailable', model, models };
    } catch (err) {
      return { status: err?.code === ERROR_CODES.AUTH ? 'invalid' : 'unreachable', model, message: err?.message };
    }
  }

  async fetchModels(credential) {
    if (credential !== SIGNED_IN) return super.fetchModels(credential);
    return [{ id: 'default', name: 'ChatGPT default' }, ...await this.planModels()];
  }
}

export { ChatGPTClient };
