// options/key.js
//
// The key field of the walkthrough. A paste is all it takes: the key says whose
// it is, it is tried at once, and the walkthrough only hears whether it worked.

import { detectKeyProvider, PROVIDERS } from '../scripts/providers.js';
import { connectKey } from '../background/connect.js';

const field = document.getElementById('key');
const tab = chrome.tabs.getCurrent();
const tell = async (state, extra = {}) => {
  const { id } = await tab;
  await chrome.tabs.sendMessage(id, { action: 'KEY_STATE', state, ...extra }, { frameId: 0 }).catch(() => {});
};

const fail = (message) => {
  field.disabled = false;
  field.classList.add('bad');
  field.select();
  tell('bad', { message });
};

async function tryKey() {
  const key = field.value.trim();
  if (!key || field.disabled) return;
  field.classList.remove('bad');
  const id = detectKeyProvider(key);
  if (!id) { fail("That doesn't look like a key. A Gemini key starts with AIza."); return; }
  field.disabled = true;
  await tell('checking');
  const result = await connectKey(id, key);
  if (result.ok) {
    field.value = '';
    await tell('connected', { id });
  } else {
    const name = PROVIDERS[id].name.replace(/ API$/, '');
    fail(result.reached ? `${name} didn't accept that key. Copy it once more?` : `${name} couldn't be reached. Try again in a moment.`);
  }
}

field.addEventListener('paste', () => setTimeout(tryKey));
field.addEventListener('keydown', (e) => { if (e.key === 'Enter') tryKey(); });
field.addEventListener('input', () => field.classList.remove('bad'));
