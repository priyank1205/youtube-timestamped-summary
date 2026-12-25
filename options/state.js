// options/state.js
//
// What the page knows: the saved choices, the AIs, and what has been counted.
// Everything is read from storage and written straight back, so the panel, the
// popup and this page never disagree for longer than a moment.

import { PREF_KEYS, readPrefs } from './choices.js';
import { readAis, writerOf } from './ais.js';
import { readStats } from './stats.js';

export const state = {
  prefs: readPrefs({}),
  ais: [],
  // The apps on this computer: undefined until asked, null without the helper.
  apps: undefined,
  // The line that installs the helper, or null where there is none.
  installLine: null,
  // Servers that didn't answer when asked. They may be back at any moment.
  silent: [],
  stats: readStats({}),
  ticket: null,
};

export const writer = () => writerOf(state.ais);
export const offline = () => navigator.onLine === false;

/** Read it all again. Says which parts are different now. */
export async function refresh() {
  const stored = await chrome.storage.local.get(null);
  const next = {
    prefs: readPrefs(stored),
    ais: readAis(stored),
    stats: readStats(stored),
    ticket: stored.TICKET || null,
  };
  for (const a of next.ais) if (!a.bad && a.own && state.silent.includes(a.id)) a.bad = 'silent';
  const changed = {};
  for (const key of Object.keys(next)) {
    changed[key] = JSON.stringify(next[key]) !== JSON.stringify(state[key]);
    if (changed[key]) state[key] = next[key];
  }
  return changed;
}

/** Change one choice, here and in storage. */
export function setPref(name, value) {
  state.prefs = { ...state.prefs, [name]: value };
  const [key, toStored = (v) => v] = PREF_KEYS[name];
  return chrome.storage.local.set({ [key]: toStored(value) });
}
