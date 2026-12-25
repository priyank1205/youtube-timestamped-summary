// options/ais.js
//
// The AIs that are set up, in the order they are asked: the first that works
// writes, and the rest step in when it can't. Nothing here draws anything.
//
// A saved server's name, address and models were typed by a person, so they are
// only ever shown as text. Icons come from the registry alone.

import {
  configuredProviders,
  endpointOrigin,
  inOrder,
  isRetiredModel,
  normalizeEndpoint,
  pickModel,
  PROVIDERS,
} from '../scripts/providers.js';
import { OpenAICompatibleClient } from '../scripts/openai-compatible-client.js';
import { stillTrue, TROUBLE_KEY } from '../scripts/ai-trouble.js';
import { SIGNED_IN, signOut } from '../scripts/chatgpt-sign-in.js';
import { describeApps, findApps, saveCredential } from '../background/connect.js';

const read = (keys) => chrome.storage.local.get(keys);
const write = (values) => chrome.storage.local.set(values);
const tellPanels = () => chrome.runtime.sendMessage({ action: 'KEYS_CHANGED' })?.catch?.(() => {});

// A plan goes by the AI's own name. A Gemini key does too, unless the plan is there.
const shortName = (p, all) => {
  if (p.isLocal) return p.name.replace(/ subscription$/, '');
  if (p.id === 'gemini') return all.some((x) => x.id === 'gemini_subscription') ? 'Gemini API' : 'Gemini';
  return p.name || 'My server';
};
const kindOf = (
  p,
) => (p.isLocal
  ? 'Your plan'
  : p.isCustom
  ? 'Your own server'
  : p.id === 'anthropic'
  ? 'Claude, with a key'
  : 'With a key');

/** A model's name, without the AI's own in front of it. */
export function modelName(p, id, name) {
  if (id === 'default') return 'Automatic';
  const known = p.modelNames?.[id] || name || (id === p.defaultModel && p.defaultModelName) || id || '';
  const [first, ...rest] = String(known).split(' ');
  return rest.length && String(p.name || '').toLowerCase().includes(first.toLowerCase())
    ? rest.join(' ')
    : String(known);
}

const typedModels = (p) => String(p.modelsList || '').split(',').map((id) => id.trim()).filter(Boolean);

function modelsOf(p, stored, current) {
  const cached = Array.isArray(stored[`${p.id}_CACHED_MODELS`]) ? stored[`${p.id}_CACHED_MODELS`] : [];
  const list = [...typedModels(p).map((id) => ({ id })), ...cached.map((m) => (typeof m === 'string' ? { id: m } : m))]
    .filter((m) => m?.id && !isRetiredModel(p.id, m.id));
  if (current && !list.some((m) => m.id === current)) list.unshift({ id: current });
  return [...new Map(list.map((m) => [m.id, { id: m.id, name: modelName(p, m.id, m.name) }])).values()];
}

/** Everything that is set up, in order, with what stands in its way. */
export function readAis(stored) {
  const ready = configuredProviders(stored);
  return inOrder(ready.map((p) => p.id), stored).map((id) => {
    const p = ready.find((x) => x.id === id), trouble = stored[TROUBLE_KEY]?.[id];
    const model = stored[`${id}_MODEL`] || p.defaultModel || '';
    return {
      id,
      provider: p,
      name: shortName(p, ready),
      kind: kindOf(p),
      icon: Object.hasOwn(PROVIDERS, id) ? PROVIDERS[id].svgIcon : null,
      plan: !!p.isLocal,
      own: !!p.isCustom,
      signedIn: stored[p.storageKey] === SIGNED_IN,
      model,
      models: modelsOf(p, stored, model),
      bad: stillTrue(trouble) ? trouble.why : null,
      until: trouble?.until ?? null,
    };
  });
}

export const writerOf = (ais) => ais.find((a) => !a.bad) || null;

const clientFor = (p) => new (p.isCustom ? OpenAICompatibleClient : PROVIDERS[p.id].clientClass)(p);

// --- Changing them -----------------------------------------------------------

/** Put them in this order. The first is the one that writes. */
export async function setOrder(ids) {
  await write({ AI_ORDER: ids, SELECTED_MODEL: ids[0] || 'auto' });
}

/** Let this one write. Asking for it also means trying it again. */
export async function letWrite(id, ais) {
  await setTrouble({ [id]: null });
  await setOrder([id, ...ais.map((a) => a.id).filter((x) => x !== id)]);
}

export const setModel = (id, model) => write({ [`${id}_MODEL`]: model });

async function setTrouble(changes) {
  const { [TROUBLE_KEY]: now = {} } = await read([TROUBLE_KEY]);
  const next = { ...now };
  for (const [id, trouble] of Object.entries(changes)) {
    if (trouble) next[id] = trouble;
    else delete next[id];
  }
  if (JSON.stringify(next) !== JSON.stringify(now)) await write({ [TROUBLE_KEY]: next });
}

const orderNow = async () => {
  const stored = await read(null);
  return inOrder(configuredProviders(stored).map((p) => p.id), stored);
};

// One that was there keeps its place, and a new one steps in after the others.
async function joined(id, before) {
  await setTrouble({ [id]: null });
  await setOrder(before.includes(id) ? before : [...before, id]);
  tellPanels();
}

const worked = (status) => ['valid', 'model_unavailable'].includes(status);

/** Try a key and keep it if it works. { ok } or { why: 'refused' | 'unreached' }. */
export async function connectKey(id, key) {
  const p = PROVIDERS[id], before = await orderNow();
  const { [`${id}_MODEL`]: model } = await read([`${id}_MODEL`]);
  const result = await clientFor(p).validateKey(key, model || p.defaultModel);
  if (!worked(result.status)) return { ok: false, why: result.status === 'invalid' ? 'refused' : 'unreached' };
  await saveCredential(p, key, result.models);
  if (result.models?.length) await write({ [`${id}_CACHED_MODELS`]: result.models });
  await joined(id, before);
  return { ok: true };
}

/** An app on this computer that answered. */
export async function connectApp(id, found) {
  const before = await orderNow();
  await saveCredential(PROVIDERS[id], 'connected', found?.models);
  if (found?.models?.length) await write({ [`${id}_CACHED_MODELS`]: found.models });
  await joined(id, before);
}

/** OpenAI's own window. { ok }, { closed } or { message }. */
export async function signInWithChatGPT() {
  const before = await orderNow();
  const answer = await new Promise((resolve) => {
    const heard = (message) => {
      if (message?.action !== 'CHATGPT_SIGN_IN') return;
      chrome.runtime.onMessage.removeListener(heard);
      resolve(message);
    };
    chrome.runtime.onMessage.addListener(heard);
    chrome.runtime.sendMessage({ action: 'SIGN_IN_CHATGPT', keepOrder: true })?.catch?.(() => {});
  });
  if (answer.ok) await joined('chatgpt_subscription', before);
  return answer;
}

/**
 * Forget an AI. Resolves with a way to bring it back, or with `told: false` when
 * it was a ChatGPT sign-in, which is over at OpenAI's end too and has to be made
 * again.
 */
export async function disconnect({ id, provider: p, signedIn, own }) {
  const keys = [p.storageKey, `${id}_MODEL`, `${id}_CACHED_MODELS`], stored = await read(null);
  const was = Object.fromEntries(
    [...keys, 'AI_ORDER', 'SELECTED_MODEL', TROUBLE_KEY].filter((k) => k in stored).map((k) => [k, stored[k]]),
  );
  const rest = inOrder(configuredProviders(stored).map((x) => x.id), stored).filter((x) => x !== id);
  const servers = Array.isArray(stored.CUSTOM_PROVIDERS) ? stored.CUSTOM_PROVIDERS : [];
  if (own) await write({ CUSTOM_PROVIDERS: servers.filter((s) => s.id !== id) });
  await chrome.storage.local.remove(keys);
  await setTrouble({ [id]: null });
  await setOrder(rest);
  tellPanels();
  if (signedIn) return { undo: null, told: await signOut().catch(() => false) };
  return {
    told: true,
    async undo() {
      if (own) await write({ CUSTOM_PROVIDERS: servers });
      await write(was);
      tellPanels();
    },
    // Nobody wanted it back: the browser's permission for that server goes too.
    forget: () => (own ? releaseHost(p) : null),
  };
}

// --- A server of your own ----------------------------------------------------

/** The address requests go to, for whatever part of it was typed. */
export function readAddress(raw) {
  const parsed = normalizeEndpoint(raw);
  if (parsed.error) return parsed;
  const url = new URL(parsed.url), path = url.pathname.replace(/\/+$/, '');
  if (!/completions$/.test(path)) url.pathname = `${path || '/v1'}/chat/completions`;
  return { url: url.href, origin: parsed.origin };
}

/** Must be called straight from a click, or the browser won't ask. */
export function askForHost(origin) {
  if (!origin || !chrome.permissions?.request) return Promise.resolve(true);
  return chrome.permissions.request({ origins: [origin] }).catch(() => false);
}

async function releaseHost(p) {
  const origin = endpointOrigin(p), { CUSTOM_PROVIDERS = [] } = await read(['CUSTOM_PROVIDERS']);
  if (!origin || CUSTOM_PROVIDERS.some((s) => endpointOrigin(s) === origin)) return;
  await chrome.permissions?.remove?.({ origins: [origin] })?.catch?.(() => {});
}

/** What a server says about itself: { models }, or { why: 'key' | 'silent' | 'mute' }. */
export async function askServer({ endpoint, key, headers }) {
  try {
    const models = await clientFor({ id: 'own', isCustom: true, name: 'The server', endpoint, headers }).fetchModels(
      key || '',
    );
    return models.length ? { models: models.map((m) => m.id) } : { why: 'mute' };
  } catch (err) {
    if (err?.status === 401 || err?.status === 403) return { why: 'key' };
    return { why: err?.status ? 'mute' : 'silent' };
  }
}

/** Keep a server, new or changed. */
export async function saveServer({ id = `custom_${Date.now()}`, name, endpoint, key, models, headers }) {
  const order = await orderNow();
  const { CUSTOM_PROVIDERS = [], [`${id}_MODEL`]: model } = await read(['CUSTOM_PROVIDERS', `${id}_MODEL`]);
  const before = CUSTOM_PROVIDERS.find((s) => s.id === id);
  const record = {
    id,
    name,
    description: 'Custom Provider',
    isCustom: true,
    storageKey: before?.storageKey || `CUSTOM_${id.toUpperCase()}_API_KEY`,
    endpoint,
    defaultModel: models[0],
    modelsList: models.join(', '),
    ...(headers ? { headers } : {}),
  };
  await write({
    CUSTOM_PROVIDERS: before ? CUSTOM_PROVIDERS.map((s) => (s.id === id ? record : s)) : [...CUSTOM_PROVIDERS, record],
    // An empty key is an answer too: this server doesn't need one.
    [record.storageKey]: key || '',
    [`${id}_MODEL`]: models.includes(model) ? model : models[0],
  });
  await chrome.storage.local.remove(`${id}_CACHED_MODELS`);
  await joined(id, order);
  if (before && endpointOrigin(before) !== endpointOrigin(record)) await releaseHost(before);
  return id;
}

export const keyOf = async ({ provider }) => (await read([provider.storageKey]))[provider.storageKey] || '';

// --- How they are doing ------------------------------------------------------

/** The apps on this computer: { claude_subscription: { ok, why, models }, ... }, or null without the helper. */
export async function lookForApps() {
  const found = await findApps().catch(() => null), told = describeApps(found);
  return found && Object.fromEntries(Object.keys(found).map((id) => [id, { ...told[id], models: found[id].models }]));
}

async function checkOne(a, apps, stored) {
  const p = a.provider, credential = stored[p.storageKey] ?? '';
  if (a.plan && !a.signedIn) {
    const app = apps?.[a.id];
    return app?.ok ? { models: app.models } : { bad: app?.why === 'signed_out' ? 'out' : 'helper' };
  }
  if (a.own) {
    const origin = endpointOrigin(p);
    if (origin && !(await chrome.permissions?.contains?.({ origins: [origin] })?.catch?.(() => true) ?? true)) {
      return { bad: 'blocked' };
    }
    const said = await askServer({ endpoint: p.endpoint, key: credential, headers: p.headers });
    return said.models
      ? { models: said.models.map((id) => ({ id })) }
      : said.why === 'key'
      ? { bad: 'key' }
      : said.why === 'silent'
      ? { silent: true }
      : {};
  }
  const result = await clientFor(p).validateKey(credential, a.model);
  if (result.status === 'invalid') return { bad: a.plan ? 'out' : 'key' };
  return worked(result.status) ? { models: result.models } : {};
}

/**
 * Ask every connected AI how it is, once: which models it has, and whether its
 * sign-in or key still works. A used-up plan isn't seen from here, so that stays
 * as the last summary left it. Returns the servers that don't answer.
 */
export async function checkAis(apps) {
  const stored = await read(null), ais = readAis(stored), changes = {}, troubles = {}, silent = [];
  await Promise.all(ais.map(async (a) => {
    const { bad, models, silent: quiet } = await checkOne(a, apps, stored).catch(() => ({}));
    if (quiet) silent.push(a.id);
    const why = stored[TROUBLE_KEY]?.[a.id]?.why;
    if (bad) troubles[a.id] = { why: bad, at: Date.now(), until: null };
    else if (models && why && why !== 'used' && why !== 'plan') troubles[a.id] = null;
    if (!models?.length) return;
    changes[`${a.id}_CACHED_MODELS`] = models;
    // A model that is gone would fail every summary until someone noticed.
    const ids = models.map((m) => m.id);
    if (!a.own && !ids.includes(a.model)) changes[`${a.id}_MODEL`] = pickModel(ids, a.provider);
  }));
  // Something may have been disconnected meanwhile.
  const still = readAis(await read(null)).map((a) => a.id);
  for (const key of Object.keys(changes)) if (!still.some((id) => key.startsWith(`${id}_`))) delete changes[key];
  if (Object.keys(changes).length) await write(changes);
  await setTrouble(Object.fromEntries(Object.entries(troubles).filter(([id]) => still.includes(id))));
  return silent;
}
