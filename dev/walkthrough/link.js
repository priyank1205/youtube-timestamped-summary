// A pretend extension for the connect scene: same questions, invented answers. ?helper finds
// all three apps at once, ?helper=claude only that one, ?mac=0 has no helper line.
async function fakeLink(query) {
  const { PROVIDERS } = await import('../../scripts/providers.js');
  const icons = Object.fromEntries(['chatgpt', 'claude', 'gemini'].map((id) => [id, PROVIDERS[`${id}_subscription`].svgIcon]));
  const all = { chatgpt: { ok: true }, claude: { ok: true }, gemini: { ok: true } };
  const some = (id) => Object.fromEntries(Object.keys(all).map((k) => [k, k === id ? { ok: true } : { ok: false, why: k === 'claude' ? 'signed_out' : 'missing' }]));
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  let asks = 0;
  return {
    icons, current: query.has('again') ? { name: 'Gemini', icon: icons.gemini } : null,
    installLine: query.get('mac') === '0' ? null : 'curl -fsSL https://raw.githubusercontent.com/priyank1205/youtube-timestamped-summary/main/native-host/install.sh | bash -s abcdefghijklmnopabcdefghijklmnop',
    apps: async () => { await pause(300); if (query.has('helper')) return query.get('helper') === '1' ? all : some(query.get('helper')); return document.querySelector('.wk-code') && ++asks > 3 ? all : null; },
    useApp: async () => { await pause(500); return { ok: true }; },
    signIn: async () => { await pause(2200); return query.has('closed') ? { ok: false, closed: true } : { ok: true }; },
    keyField(on) { const i = document.createElement('input'); i.placeholder = 'Paste your key (a stand-in: anything works, "bad" fails)'; i.style.cssText = 'width:100%;height:48px;padding:0 14px;border-radius:12px;border:1px solid rgba(255,255,255,.24);background:rgba(255,255,255,.08);color:#fff'; i.onchange = async () => { on({ state: 'checking' }); await pause(900); i.value === 'bad' ? on({ state: 'bad', message: 'Gemini didn’t accept that key. Copy it once more?' }) : on({ state: 'connected', id: 'gemini' }); }; return i; },
  };
}
