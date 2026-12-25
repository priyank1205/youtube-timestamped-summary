// scripts/chatgpt-sign-in.js
//
// Sign in with ChatGPT, so summaries can use the person's own ChatGPT plan with
// nothing installed. This is OpenAI's documented flow for open-source apps
// (developers.openai.com/siwc/token-sharing-open-source): an ordinary OAuth
// sign-in with PKCE in a window of its own, on OpenAI's own page.
//
// OpenAI sends the answer to an address on this computer. Nothing listens there:
// the service worker reads the address from the window and closes it.
//
// Only the service worker and the settings page may import this. The tokens are
// kept beside the API keys, in the store that is closed to page scripts.

import { apiError, ERROR_CODES } from './errors.js';

const ISSUER = 'https://auth.openai.com';
const AUTHORIZE_URL = `${ISSUER}/api/accounts/authorize`;
const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`;
const REVOKE_URL = `${ISSUER}/api/accounts/oauth/revoke`;
const KEYS_URL = `${ISSUER}/.well-known/jwks.json`;
const RESOURCE = 'https://api.openai.com/v1';
const PLAN_SCOPE = 'chatgpt.tokens.use.direct';
const SCOPES = `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`;
const FIRST_CLIENT = 'dynamic_agent_client';
const APP_NAME = 'Timestamped Summary for YouTube';

// The provider's stored value when it was connected by signing in. Connected
// through the helper in native-host/ it is 'connected'.
export const SIGNED_IN = 'signed_in';
export const CALLBACK_ORIGIN = 'http://127.0.0.1/*';

const ACCOUNT_KEY = 'CHATGPT_ACCOUNT';
const REFRESH_EARLY_MS = 5 * 60 * 1000;
const CLOCK_SKEW_S = 60;

const base64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64url = (text) => Uint8Array.from(
  atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const randomText = (size = 32) => base64url(crypto.getRandomValues(new Uint8Array(size)));
const fromJson = (part) => JSON.parse(new TextDecoder().decode(fromBase64url(part)));

async function readAccount() {
  return (await chrome.storage.local.get([ACCOUNT_KEY]))[ACCOUNT_KEY] || {};
}
async function saveAccount(changes) {
  const account = { ...await readAccount(), ...changes };
  await chrome.storage.local.set({ [ACCOUNT_KEY]: account });
  return account;
}

/**
 * Start a sign-in. `url` is the page to open; `attempt` is what finishSignIn
 * needs to accept the answer, and belongs in session storage until then.
 */
export async function beginSignIn() {
  let account = await readAccount();
  // One id for this browser, made once. It says nothing about the person.
  if (!account.hostId) account = await saveAccount({ hostId: `urn:uuid:${crypto.randomUUID()}` });

  const verifier = randomText(48);
  const attempt = {
    state: randomText(),
    nonce: randomText(),
    verifier,
    clientId: account.clientId || null,
    // Out of the range programs usually listen in, and different every time.
    redirectUri: `http://127.0.0.1:${49152 + crypto.getRandomValues(new Uint16Array(1))[0] % 16000}/auth/callback`
  };
  const challenge = base64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const query = new URLSearchParams({
    client_id: attempt.clientId || FIRST_CLIENT,
    ...(attempt.clientId ? {} : { agent_name_hint: APP_NAME }),
    ext_agent_host_id: account.hostId,
    response_type: 'code',
    redirect_uri: attempt.redirectUri,
    scope: SCOPES,
    resource: RESOURCE,
    state: attempt.state,
    nonce: attempt.nonce,
    code_challenge_method: 'S256',
    code_challenge: challenge
  });
  return { url: `${AUTHORIZE_URL}?${query}`, attempt };
}

export function isCallback(url, attempt) {
  return typeof url === 'string' && !!attempt && url.startsWith(`${attempt.redirectUri}?`);
}

// A sign-in that ended without an account. `declined` is the person's own choice.
function signInError(message, { declined = false } = {}) {
  return Object.assign(apiError(ERROR_CODES.AUTH, message), { declined });
}

/** Turn the address OpenAI answered with into a saved, checked account. */
export async function finishSignIn(attempt, callbackUrl) {
  const answer = new URL(callbackUrl).searchParams;
  if (answer.get('state') !== attempt.state) throw signInError('The sign-in answer did not match this request.');
  if (answer.has('iss') && answer.get('iss') !== ISSUER) throw signInError('The sign-in answer came from somewhere else.');
  const refused = answer.get('error');
  if (refused) {
    const declined = refused === 'access_denied';
    // A registration OpenAI no longer accepts would fail the same way for ever.
    if (!declined && attempt.clientId) await saveAccount({ clientId: null, subject: null });
    throw signInError(`Sign-in ended with ${refused}.`, { declined });
  }

  const clientId = answer.get('client_id') || attempt.clientId;
  if (!clientId || clientId === FIRST_CLIENT || (attempt.clientId && clientId !== attempt.clientId)) {
    throw signInError('OpenAI did not finish registering this browser.');
  }

  const tokens = await askForTokens({
    grant_type: 'authorization_code',
    client_id: clientId,
    code: answer.get('code') || '',
    code_verifier: attempt.verifier,
    redirect_uri: attempt.redirectUri,
    resource: RESOURCE
  });
  const identity = await checkIdentity(tokens.id_token, { clientId, nonce: attempt.nonce });

  const known = await readAccount();
  if (attempt.clientId && known.subject && known.subject !== identity.sub) {
    await saveAccount({ clientId: null, subject: null });
    throw signInError('That is a different ChatGPT account. Sign in once more to use it.');
  }
  // Signed in, but without permission to use the plan: nothing here works then.
  if (!String(tokens.scope || '').split(' ').includes(PLAN_SCOPE)) {
    await saveAccount({ clientId, subject: identity.sub });
    throw signInError('ChatGPT was not allowed to share its plan.', { declined: true });
  }
  await saveAccount({ clientId, subject: identity.sub, email: identity.email || null, ...stored(tokens) });
}

const stored = (tokens) => ({
  accessToken: tokens.access_token,
  refreshToken: tokens.refresh_token,
  expiresAt: Date.now() + (Number(tokens.expires_in) || 3600) * 1000
});

async function askForTokens(fields) {
  let response;
  try {
    response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString()
    });
  } catch (err) {
    throw apiError(ERROR_CODES.NETWORK, `Could not reach OpenAI: ${err.message}`);
  }
  const body = await response.json().catch(() => ({}));
  if (response.ok && body.access_token) return body;
  // The reason only, never the reply: it can hold what was sent.
  const reason = typeof body.error === 'string' ? body.error : body.error?.code || '';
  throw Object.assign(
    apiError(response.status >= 500 ? ERROR_CODES.PROVIDER_DOWN : ERROR_CODES.AUTH,
      `OpenAI answered ${response.status}${reason ? ` (${reason})` : ''}.`, response.status),
    { reason });
}

// Who signed in, proven by OpenAI's signature and bound to this very request.
async function checkIdentity(token, { clientId, nonce }) {
  const wrong = (why) => signInError(`OpenAI's identity token could not be trusted: ${why}.`);
  const [head, body, signature] = String(token || '').split('.');
  if (!signature) throw wrong('it is missing');
  let header;
  let claims;
  try {
    header = fromJson(head);
    claims = fromJson(body);
  } catch {
    throw wrong('it is unreadable');
  }
  if (header.alg !== 'RS256') throw wrong('unexpected signature type');

  const { keys = [] } = await fetch(KEYS_URL).then((r) => r.json()).catch(() => ({}));
  const jwk = keys.find((key) => key.kid === header.kid && key.kty === 'RSA');
  if (!jwk) throw wrong('its key is unknown');
  const method = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, method, false, ['verify']);
  const genuine = await crypto.subtle.verify(method, key, fromBase64url(signature), new TextEncoder().encode(`${head}.${body}`));
  if (!genuine) throw wrong('the signature is wrong');

  if (claims.iss !== ISSUER) throw wrong('wrong issuer');
  if (![].concat(claims.aud).includes(clientId)) throw wrong('meant for another app');
  if (claims.nonce !== nonce) throw wrong('it answers another request');
  if (!(claims.exp > Date.now() / 1000 - CLOCK_SKEW_S)) throw wrong('it has expired');
  if (!claims.sub) throw wrong('it names nobody');
  return claims;
}

// Refresh tokens work once. Two refreshes at the same time would sign the person
// out, so the worker and the settings page take turns.
let turn = Promise.resolve();
function oneAtATime(work) {
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request('chatgpt-token', work);
  // Without locks, at least everyone in this context waits.
  const mine = turn.then(work);
  turn = mine.catch(() => {});
  return mine;
}

// Answers after which the refresh token can never work again.
const SIGNED_OUT = /^(invalid_grant|invalid_refresh_token|token_expired|refresh_token_(expired|invalidated|reused))$/;

/** A token that works now. `refused` is one OpenAI just turned down. */
export function accessToken({ refused = null } = {}) {
  return oneAtATime(async () => {
    const account = await readAccount();
    if (!account.refreshToken) throw apiError(ERROR_CODES.AUTH, 'ChatGPT is not signed in.');
    const fresh = account.expiresAt - REFRESH_EARLY_MS > Date.now();
    if (account.accessToken && fresh && account.accessToken !== refused) return account.accessToken;
    try {
      const tokens = await askForTokens({
        grant_type: 'refresh_token',
        client_id: account.clientId,
        refresh_token: account.refreshToken,
        resource: RESOURCE
      });
      const next = stored(tokens);
      await saveAccount({ ...next, refreshToken: next.refreshToken || account.refreshToken });
      return next.accessToken;
    } catch (err) {
      if (SIGNED_OUT.test(err.reason || '')) await forgetTokens();
      throw err;
    }
  });
}

const forgetTokens = () => saveAccount({ accessToken: null, refreshToken: null, expiresAt: 0 });

export async function isSignedIn() {
  return !!(await readAccount()).refreshToken;
}

/**
 * End the session with OpenAI and forget the tokens. Resolves to false when
 * OpenAI could not be told, so the caller can say where to finish it.
 */
export async function signOut() {
  const { refreshToken, clientId } = await readAccount();
  let told = true;
  if (refreshToken) {
    told = await fetch(REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refreshToken, token_type_hint: 'refresh_token', client_id: clientId }).toString()
    }).then((r) => r.ok, () => false);
  }
  await forgetTokens();
  return told;
}
