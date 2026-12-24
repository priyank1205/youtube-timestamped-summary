// scripts/openai-compatible-client.js

import { LLMClient } from './llm-client.js';

// Import constants + the prompt composer
import CONSTANTS, { composeSummaryPrompt, outputBudgetFor } from './constants.js';
import { apiError, codeForStatus, ERROR_CODES, replyError } from './errors.js';

class OpenAICompatibleClient extends LLMClient {
  constructor(providerConfig) {
    super();
    this.providerConfig = providerConfig;
    this.endpoint = providerConfig?.endpoint || 'https://api.openai.com/v1/chat/completions';
    // Use a default model if the provider defines one, else generic
    this.modelId = providerConfig?.defaultModel || 'gpt-4o-mini';
  }

  // Model ids that no longer take the classic Chat Completions body. OpenAI's
  // o-series and everything from GPT-5 on replaced `max_tokens` with
  // `max_completion_tokens` and reject a `temperature` other than the default;
  // sending the old shape to one of them fails the entire generation with a
  // 400. Picking one of these from the model dropdown used to break every
  // summary, and the fallback chain can land on one too.
  static NEW_PARAM_MODEL = /^(o\d|gpt-[56789]|gpt-\d\d)/i;

  // The request body this model will accept.
  //
  // Only applied to the built-in OpenAI provider. A custom endpoint is some
  // other server speaking OpenAI's dialect, and `max_tokens` is the shape all
  // of them understand — guessing the new one at a local model server would
  // trade a bug we know about for one we don't.
  buildBody(model, prompt, maxTokens) {
    const body = {
      model,
      messages: [
        {
          role: "user",
          content: prompt
        }
      ]
    };
    if (!this.providerConfig?.isCustom && OpenAICompatibleClient.NEW_PARAM_MODEL.test(model)) {
      body.max_completion_tokens = maxTokens;
      return body;
    }
    // An output budget sized from the density this run asked for, so long
    // In-depth summaries aren't truncated mid-list; low temperature steadies
    // the point count run-to-run.
    body.max_tokens = maxTokens;
    body.temperature = 0.3;
    return body;
  }

  async callAPI(apiKey, transcript, options = {}) {
    const prompt = `${composeSummaryPrompt(options)}

Here is the transcript: ${transcript}`;

    // Note: options might contain a specific model in the future, 
    // but for now we use the provider's default model.
    const selectedModel = options.modelId || this.modelId;

    const headers = {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${apiKey}`
    };

    // If the custom provider specified additional headers, add them here
    if (this.providerConfig?.headers) {
      Object.assign(headers, this.providerConfig.headers);
    }

    const response = await fetch(this.endpoint, {
      method: "POST",
      headers: headers,
      // Carries the caller's cancellation: navigating away or superseding the
      // request stops the call instead of leaving it running to completion.
      signal: options.signal,
      body: JSON.stringify(this.buildBody(selectedModel, prompt, outputBudgetFor(options)))
    });

    const custom = !!this.providerConfig?.isCustom;
    const text = await response.text();
    let result;
    try {
      result = JSON.parse(text);
    } catch (e) {
      // Not JSON: an HTML error page, or plain text like "404 Not Found". The
      // status says what happened. A web page that loaded fine means the
      // address the user typed leads to a site and not to its API.
      if (!response.ok) throw replyError(this.getModelName(), response.status, '', { custom });
      throw apiError(custom ? ERROR_CODES.ENDPOINT : ERROR_CODES.BAD_OUTPUT,
        `API returned invalid JSON (Status ${response.status}): ${text.substring(0, 60)}`, response.status);
    }

    if (!response.ok || result.error) {
      const said = [result.error?.code, result.error?.message || (typeof result.error === 'string' ? result.error : '')]
        .filter((part) => typeof part === 'string' && part).join(': ');
      throw replyError(this.getModelName(), response.status, said, { custom });
    }

    const choice = result.choices?.[0];
    if (choice?.message?.content) {
      // `finish_reason` is how a summary that ran out of output budget
      // announces itself; passing it on is what stops a half-written list
      // being rendered as a complete one.
      return { text: choice.message.content, finishReason: choice.finish_reason || null };
    }
    if (choice?.finish_reason) return { text: '', finishReason: choice.finish_reason };
    throw apiError(ERROR_CODES.BAD_OUTPUT, `Failed to get response from ${this.getModelName()}.`, response.status);
  }

  // Separates "this key is rejected" from "this key can't use that model" and
  // from "that URL isn't a chat endpoint", so a retired model or a mistyped
  // base URL never reads as a bad key.
  async validateKey(apiKey, modelId) {
    const model = modelId || this.modelId;
    // A listing answers this faster, for free, and without mistaking a model
    // the key's tier cannot reach for a key that does not work. Falls through
    // to the probe below only when no list could be read.
    const listed = await this.validateByListing(apiKey, model);
    if (listed) return listed;

    try {
      const headers = {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`
      };

      if (this.providerConfig?.headers) {
        Object.assign(headers, this.providerConfig.headers);
      }

      const res = await fetch(this.endpoint, {
        method: "POST",
        headers: headers,
        // Just a quick check — but in whichever body shape this model takes,
        // or a perfectly good key comes back looking rejected.
        body: JSON.stringify(this.buildBody(model, ".", 1))
      });
      if (res.ok) return { status: 'valid', model };
      if (res.status === 401 || res.status === 403) return { status: 'invalid', model };
      if (res.status === 404) {
        // A 404 that names the model is a retired id; a bare 404 is far more
        // often a base URL missing /v1/chat/completions.
        const body = await res.text().catch(() => '');
        return { status: /model/i.test(body) ? 'model_unavailable' : 'endpoint', model };
      }
      if (res.status === 400) {
        const body = await res.text().catch(() => '');
        return { status: /model/i.test(body) ? 'model_unavailable' : 'invalid', model };
      }
      return { status: 'unreachable', model };
    } catch {
      return { status: 'unreachable', model };
    }
  }

  // Model ids that a chat-completions request cannot use. /models lists
  // everything the key can see, including embedding, audio and image models,
  // and offering those in the picker only produces a confusing 400 later.
  static NON_CHAT_MODEL = /(embedding|^text-embedding|^tts|-tts|whisper|transcribe|audio-preview|dall-e|gpt-image|moderation|rerank|-guard|stable-diffusion|^clip-)/i;

  // Throws when the list could not be read, so an empty array always means
  // "this key really has no usable models" and callers can tell them apart.
  async fetchModels(apiKey) {
    const headers = {
      "Authorization": `Bearer ${apiKey}`
    };

    if (this.providerConfig?.headers) {
      Object.assign(headers, this.providerConfig.headers);
    }

    // Convert chat completion endpoint to models endpoint (e.g. /v1/chat/completions -> /v1/models)
    const modelsEndpoint = this.endpoint.replace('/chat/completions', '/models');
    if (modelsEndpoint === this.endpoint) {
      // Not an endpoint shape we can derive a list from; the user types the
      // model ids themselves for this provider.
      return [];
    }

    let res;
    try {
      res = await fetch(modelsEndpoint, { headers });
    } catch (err) {
      throw apiError(ERROR_CODES.NETWORK, `Could not reach ${this.getModelName()} to list models: ${err.message}`);
    }
    if (!res.ok) throw apiError(codeForStatus(res.status), `${this.getModelName()} model list failed (${res.status}).`, res.status);
    const data = await res.json().catch(() => ({}));
    if (!Array.isArray(data.data)) return [];

    const models = data.data.map(m => ({ id: m.id, name: m.id }));
    const chatModels = models.filter(m => !OpenAICompatibleClient.NON_CHAT_MODEL.test(m.id));
    // A provider whose ids all look non-chat is more likely naming things
    // unusually than offering nothing usable, so keep the unfiltered list.
    return chatModels.length ? chatModels : models;
  }

  getModelName() {
    return this.providerConfig?.name || 'OpenAI Compatible';
  }
}

export { OpenAICompatibleClient };
