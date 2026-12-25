// A stand-in for the browser's extension APIs, for looking at settings and the popup without the
// extension. ?state=used, empty, broken, new or stuck, &mac=0, &skin=, &count=, &theme=. Nothing is saved.

const q = new URLSearchParams(location.search), kind = q.get('state') || 'used', now = Date.now();
const used = {
  CLAUDE_SUBSCRIPTION: 'connected', GEMINI_API_KEY: 'stand-in', CHATGPT_SUBSCRIPTION: 'connected', SELECTED_MODEL: 'claude_subscription',
  PANEL_SKIN: q.get('skin') || 'glow', SUMMARIES_COUNT: +q.get('count') || 23, SECONDS_SAVED: 42000, POINTS_TOTAL: 214, VIDEO_SECONDS_TOTAL: 50700,
  READ_SECONDS_TOTAL: 8700, LONGEST_VIDEO_SECONDS: 9180, FIRST_SUMMARY_AT: now - 53 * 864e5, COUNT_AT_FIRST: 0,
  TICKET: { stop: 'Tycho Crater', name: 'Ada', when: now - 53 * 864e5, printed: true, video: { title: 'How bridges stay up', note: '5 min, summarized by Claude' } }
};
const store = kind === 'empty' ? {} : kind === 'new' ? { CHATGPT_SUBSCRIPTION: 'connected', SELECTED_MODEL: 'chatgpt_subscription' } : kind === 'broken' ? {
  ...used, OPENAI_API_KEY: 'refused', CUSTOM_PROVIDERS: [{ id: 'custom_1', name: 'My server', isCustom: true, storageKey: 'CUSTOM_1', endpoint: 'https://ai.example/v1/chat/completions', defaultModel: 'mine', modelsList: 'mine' }], CUSTOM_1: '',
  AI_TROUBLE: { claude_subscription: { why: 'used', at: now, until: now + 4 * 36e5 } }
} : kind === 'stuck' ? { GEMINI_API_KEY: 'stand-in', PANEL_SKIN: used.PANEL_SKIN, AI_TROUBLE: { gemini: { why: 'key', at: now } } } : used;
if (kind === 'empty' || kind === 'new') store.PANEL_SKIN = used.PANEL_SKIN;
if (q.get('theme')) store.THEME_PREF = q.get('theme');
const heard = [], tell = (changes) => heard.forEach((fn) => fn(changes, 'local')), copy = (v) => v === undefined ? v : JSON.parse(JSON.stringify(v));
const APPS = { claude: ['claude-sonnet', 'Claude Sonnet'], codex: ['default', 'ChatGPT default'], agy: ['gemini-low', 'Gemini Low'] };
const listeners = { addListener() {}, removeListener() {} };
window.chrome = {
  storage: {
    local: {
      get: async (keys) => copy(keys ? Object.fromEntries([keys].flat().filter((k) => k in store).map((k) => [k, store[k]])) : store),
      set: async (values) => { Object.assign(store, copy(values)); tell(values); },
      remove: async (keys) => { for (const k of [keys].flat()) delete store[k]; tell({}); }
    },
    session: { get: async () => (q.get('problem') ? { CHATGPT_SIGN_IN_PROBLEM: "OpenAI couldn't be reached. Check your connection and try again." } : {}), set: async () => {}, remove: async () => {} },
    onChanged: { addListener: (fn) => heard.push(fn) }
  },
  permissions: { contains: async () => kind !== 'broken', request: async () => true, remove: async () => true },
  tabs: { create: ({ url }) => open(url), query: async () => [] },
  runtime: {
    id: 'stand-in', getURL: (p) => `/${p}`, getManifest: () => ({ version: '0.0.0', host_permissions: [] }), getPlatformInfo: async () => ({ os: q.get('mac') === '0' ? 'win' : 'mac' }),
    sendMessage: async (m) => { console.log('to the worker', m); }, onMessage: listeners,
    connectNative() {
      let hear;
      return {
        onMessage: { addListener: (fn) => { hear = fn; } }, onDisconnect: listeners, disconnect() {},
        postMessage({ cli }) {
          const ok = kind !== 'empty' && !(kind === 'broken' && cli === 'codex'), [id, name] = APPS[cli] || [];
          setTimeout(() => hear(ok ? { type: 'status', ok, models: [{ id, name }], defaultModel: id } : { type: 'status', ok, reason: kind === 'empty' ? 'not_installed' : 'signed_out', message: kind === 'empty' ? 'It was not found.' : 'It is signed out.' }), 60);
        }
      };
    }
  }
};
// Every key works except the ones that say otherwise.
const { fetch: real } = window;
window.fetch = async (url, init) => {
  if (new URL(url, location).origin === location.origin) return real(url, init);
  if (/refused|bad/i.test(url + JSON.stringify(init?.headers || {}))) return new Response('{"error":{"message":"Incorrect API key provided"}}', { status: 401 });
  return new Response(JSON.stringify({ data: [{ id: 'stand-in' }], models: [{ name: 'models/gemini-flash-lite-latest', displayName: 'Flash Lite', supportedGenerationMethods: ['generateContent'] }] }), { status: 200 });
};
