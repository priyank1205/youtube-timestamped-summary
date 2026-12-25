// options/your-ai.js
//
// Your AI: who writes, who steps in, and connecting another in as few steps as it allows.
//
//   ChatGPT  OpenAI's own sign-in window, or the app on this computer.
//   Claude   Claude Code on this computer, met through the helper: one line in Terminal, once.
//   Gemini   a Google AI plan through the same helper, or Google's free key.
//   Any key  pasted into one field, which says whose it is.
//   A server of your own, by its address.

import { detectKeyProvider, PROVIDERS } from '../scripts/providers.js';
import { offline, refresh, state, writer } from './state.js';
import {
  askForHost,
  askServer,
  checkAis,
  connectApp,
  connectKey,
  disconnect,
  keyOf,
  letWrite,
  lookForApps,
  readAddress,
  saveServer,
  setModel,
  setOrder,
  signInWithChatGPT,
} from './ais.js';
import { $, $$, clockOf, el, iconOf, openMenu, SERVER, troubleOf } from './shared.js';
import { camera, drawOver, pulse, scene, toast } from './stage.js';
import { sortable } from './controls.js';
import { back, GO, head } from './pages.js';
import { liveDock, redraw, resize } from './dock.js';

const KEY =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="8" cy="14.500" r="4"/><path d="M11 11.600 19 4M16 7l2.600 2.600"/></svg>';
const PLANS = { chatgpt_subscription: 'ChatGPT', claude_subscription: 'Claude', gemini_subscription: 'Gemini' };
const KEY_OF = { claude_subscription: 'anthropic', gemini_subscription: 'gemini' };
// Whose key it is, and where to get one.
const MAKERS = { gemini: 'Google', anthropic: 'Anthropic', openai: 'OpenAI' };
const openPage = (url) => window.open(url, '_blank', 'noopener');
const has = (id) => state.ais.find((a) => a.id === id);
const ready = (id) => !!state.apps?.[id]?.ok;

let step = null;
export const leaveStep = () => {
  step = null;
};
const goStep = (name, more = {}) => {
  step = name ? { name, ...more } : null;
  resize(() => redraw('ai', true));
};

/** Something about the AIs is different: read them again and show it. */
export async function aiChanged({ flare = false } = {}) {
  const before = writer()?.id;
  await refresh();
  show();
  if (flare || writer()?.id !== before) pulse();
}
function show() {
  if (scene.page === 'ai') {
    resize(() => redraw('ai'));
    drawOver();
    camera();
  }
  liveDock();
}

async function connected(id) {
  step = null;
  await aiChanged({ flare: true });
  const a = has(id);
  if (!a) return;
  toast(
    writer()?.id === id
      ? `${a.name} is connected, and writes from now on`
      : `${a.name} is connected, and steps in when needed`,
  );
  // A key from today says which models it has. The rest are asked when the page is.
  if (!a.models.length || a.models.length === 1) look();
}
export async function makeWriter(a) {
  await letWrite(a.id, state.ais);
  await aiChanged({ flare: true });
}

// Ask how everyone is, at most once at a time. The page shows what was known until then.
let looking = null;
export const look = () =>
  looking ??= (async () => {
    if (offline()) return;
    state.apps = await lookForApps();
    state.silent = await checkAis(state.apps);
    await refresh();
    if (!step && !$('.key input')?.value) show();
  })().catch((err) => console.warn('Could not look at the AIs:', err?.message)).finally(() => {
    looking = null;
  });

/* ---- the page ---- */
const list = (
  names,
) => (names.length
  ? `If it can’t, ${names[0]} steps in${names.slice(1).map((n) => `, then ${n}`).join('')}.`
  : 'Connect another, and it steps in when this one can’t.');
function lead(w) {
  if (offline()) return 'You’re offline. Everything here is kept, and works again once you’re back.';
  if (!state.ais.length) return 'If you pay for one of these, use that plan. If not, Gemini has a free key.';
  const first = state.ais[0];
  if (!w) {
    return first.bad === 'used'
      ? 'Every plan here is used up for now. Connect another, or wait.'
      : 'Put one right below, or connect another.';
  }
  if (w === first) return list(state.ais.filter((a) => a !== w && !a.bad).map((a) => a.name));
  const until = first.bad === 'used' && first.until;
  return {
    used: `${first.name} is used up${until ? ` until ${clockOf(until)}` : ' for now'}, so ${w.name} is writing${
      until ? ' until then' : ''
    }.`,
    out: `${first.name} is signed out, so ${w.name} is writing for now.`,
    key: `${first.name}’s key stopped working, so ${w.name} is writing for now.`,
    helper: `${first.name}’s app wasn’t found on this computer, so ${w.name} is writing for now.`,
    blocked: `The browser may not reach ${first.name} yet, so ${w.name} is writing for now.`,
    plan: `${first.name} can’t be used with this plan, so ${w.name} is writing.`,
    silent: `${first.name} isn’t answering, so ${w.name} is writing for now.`,
  }[first.bad];
}

// What puts an AI right, in one press.
function fix(a, b) {
  const restart = (fn) => {
    b.textContent = 'Waiting';
    b.disabled = true;
    fn();
  };
  // ChatGPT needs no app: OpenAI's own window works whatever happened to it.
  if (a.id === 'chatgpt_subscription' && ['out', 'helper'].includes(a.bad)) {
    return ['Sign in', () => restart(() => signIn(a))];
  }
  switch (a.bad) {
    case 'key':
      return ['New key', () => (a.own ? editServer(a) : goStep('newKey', { a }))];
    case 'out':
      return ['Sign in', () => goStep('app', { id: a.id })];
    case 'helper':
      return ['Find it', () => goStep('app', { id: a.id })];
    case 'blocked':
      return ['Allow', () => askForHost(`${new URL(a.provider.endpoint).origin}/*`).then((yes) => yes && look())];
    case 'silent':
      return ['Try again', () => restart(look)];
    default:
      return null;
  }
}

function aiRow(a, w) {
  const r = el(
    `<div class="ai${a.bad ? ` bad ${a.bad}` : ''}${a === w ? ' writes' : ''}" role="listitem"><span class="mark">${
      iconOf(a)
    }</span><span class="who"><b></b><small></small></span></div>`,
  );
  r.dataset.id = a.id;
  $('b', r).textContent = a.name;
  $('small', r).textContent = troubleOf(a) || a.kind;
  if (a.bad && a.bad !== 'used' && a.bad !== 'plan') {
    const b = el('<button type="button" class="btn go"></button>'), [label, act] = fix(a, b);
    b.textContent = label;
    b.disabled = offline();
    b.onclick = act;
    r.append(b);
  }
  const now = a.models.find((m) => m.id === a.model)?.name || a.model, quiet = a.bad && a.bad !== 'used';
  const m = el(
    '<button type="button" class="val" aria-haspopup="menu" aria-expanded="false"><span></span><svg viewBox="0 0 10 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m1 1 4 4 4-4"/></svg></button>',
  );
  $('span', m).textContent = quiet ? '' : now;
  m.title = quiet ? '' : now;
  m.setAttribute('aria-label', `${a.name}: ${now}. More`);
  m.onclick = () =>
    openMenu(m, [
      ...a.models.map((x) => [x.name, async () => {
        await setModel(a.id, x.id);
        aiChanged();
      }, x.id === a.model]),
      null,
      ...(a === w || quiet ? [] : [['Let it write', () => makeWriter(a)]]),
      ...(a.own
        ? [['Change it', () => editServer(a)]]
        : a.plan
        ? []
        : [['Use another key', () => goStep('newKey', { a })]]),
      [a.own ? 'Delete' : 'Disconnect', () => leave(a)],
    ]);
  r.append(m);
  if (state.ais.length > 1) {
    const g = el(
      '<button type="button" class="grip" title="Drag to change the order"><svg viewBox="0 0 12 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M1 1.500h10M1 6.500h10"/></svg></button>',
    );
    g.setAttribute('aria-label', `Move ${a.name}. Alt and an arrow key also works`);
    r.append(g);
  }
  return r;
}

async function leave(a) {
  const { undo, told, forget } = await disconnect(a);
  await aiChanged();
  if (!told) {
    return toast(
      'ChatGPT is disconnected here, but OpenAI didn’t answer. You can also remove it in ChatGPT’s settings',
    );
  }
  toast(
    `${a.name} is ${a.own ? 'deleted' : 'disconnected'}`,
    undo && (async () => {
      await undo();
      aiChanged();
    }),
    forget,
  );
}

export function aiPage() {
  if (step) return STEP[step.name](step);
  const w = writer(),
    { ais } = state,
    off = offline(),
    parts = head(
      w
        ? `${w.name} writes your summaries`
        : ais.length
        ? 'Nobody can write right now'
        : 'Who should write your summaries?',
      lead(w),
    );
  if (ais.length) {
    const box = el('<div class="ais" role="list"></div>');
    box.append(...ais.map((a) => aiRow(a, w)));
    parts.push(box);
    sortable(box, async (order) => {
      if (order.join() === ais.map((a) => a.id).join()) return;
      await setOrder(order);
      aiChanged();
    });
  }
  const add = el(`<div class="add${ais.length ? '' : ' first'}"></div>`);
  if (ais.length) add.append(el('<b>Add another</b>'));
  for (const [id, name] of Object.entries(PLANS)) {
    if (has(id)) continue;
    const b = el(
      `<button type="button"><span class="mark">${
        PROVIDERS[id].svgIcon
      }</span><span class="who"><b></b><small></small></span><em>Connect</em></button>`,
    );
    // OpenAI asks for these words on whatever opens its sign-in.
    const window = id === 'chatgpt_subscription' && !ready(id);
    $('b', b).textContent = window ? 'Continue with ChatGPT' : name;
    $('small', b).textContent = sub(id);
    if (window) $('em', b).innerHTML = GO;
    b.disabled = off;
    b.dataset.add = id;
    b.onclick = () => begin(id, b);
    add.append(b);
  }
  add.append(keyField({ off }));
  parts.push(add);
  return parts;
}
const sub = (
  id,
) => (ready(id)
  ? 'Ready, on this Mac'
  : id === 'chatgpt_subscription'
  ? 'Your ChatGPT plan. Sign in once'
  : id === 'claude_subscription'
  ? (state.installLine ? 'Your Claude plan. A short setup' : 'With a key from Anthropic')
  : has('gemini')
  ? 'Your plan, with the app on this Mac'
  : state.installLine
  ? 'Your Google AI plan, or a free key'
  : 'Free, with a key from Google');

/* ---- connecting, one small step at a time, on the same card ---- */
export function begin(id, b) {
  if (ready(id)) return use(id);
  if (id === 'chatgpt_subscription') return signIn(null, b);
  // The helper is Mac only, so elsewhere these two go by key.
  if (!state.installLine) return goStep('getKey', { id: KEY_OF[id] });
  goStep(id === 'gemini_subscription' && !has('gemini') ? 'gemini' : 'app', { id });
}
async function use(id) {
  await connectApp(id, state.apps[id]);
  connected(id);
}

let waiting = 0;
async function signIn(a, b) {
  const mine = ++waiting;
  if (b) {
    $('small', b).textContent = 'Finish in the window that opened';
    $('em', b).textContent = 'Open it again';
    b.classList.add('waits');
  }
  const answer = await signInWithChatGPT();
  if (mine !== waiting) return;
  if (answer.ok) return connected('chatgpt_subscription');
  await aiChanged();
  toast(answer.message || 'The window was closed. Ready when you are.');
}

const other = (text, fn) => {
  const b = el('<button type="button" class="link"></button>');
  b.textContent = text;
  b.onclick = fn;
  return b;
};
const waitLine = (text) => {
  const w = el('<p class="wait" role="status"><i></i><span></span></p>');
  w.say = (t, hit = false) => {
    $('span', w).textContent = t;
    w.classList.toggle('hit', hit);
  };
  w.say(text);
  return w;
};

const STEP = {
  // An app on this Mac, met through the helper. Once it answers there is nothing left to press.
  app({ id, from }) {
    const name = PLANS[id],
      claude = id === 'claude_subscription',
      codex = id === 'chatgpt_subscription',
      app = claude ? 'Claude Code' : codex ? 'The ChatGPT or Codex app' : 'The Gemini app';
    const code = el('<div class="code"><code></code><button type="button" class="btn go">Copy</button></div>'),
      wait = waitLine('Listening. This moves on by itself.'),
      [h, p] = head(`Meet ${name}`, ' ');
    $('code', code).textContent = state.installLine || '';
    let why;
    const tell = () => {
      const now = state.apps ? state.apps[id]?.why || 'missing' : 'helper';
      if (now === why) return;
      why = now;
      code.hidden = why === 'signed_out' || !state.installLine;
      p.textContent = why === 'signed_out'
        ? (claude
          ? 'Claude Code is on this Mac, but signed out. In Terminal, type claude, then /login.'
          : `${app} is on this Mac, but signed out. Open it and sign in.`)
        : why === 'helper'
        ? `${name} has no sign-in for other apps, so your browser meets the one on this Mac. Copy this line, open Terminal, paste it and press Return. Once is enough.`
        : `${app} isn’t on this Mac yet. Install it and sign in, then run this line once more.`;
    };
    tell();
    $('button', code).onclick = async (e) => {
      const b = e.currentTarget;
      try {
        await navigator.clipboard.writeText(state.installLine);
        b.textContent = 'Copied';
      } catch {
        getSelection().selectAllChildren($('code', code));
      }
    };
    (async () => {
      do {
        await new Promise((done) => setTimeout(done, 1500));
        if (step?.id !== id || step.name !== 'app') return;
        if (!document.hidden) {
          state.apps = await lookForApps();
          if (code.isConnected) resize(tell);
        }
      } while (!ready(id));
      if (step?.id !== id || step.name !== 'app') return;
      code.hidden = true;
      wait.say(`There’s ${name}.`, true);
      await wkWait(700);
      if (step?.id === id) use(id);
    })();
    return [
      back(from || (() => goStep())),
      h,
      p,
      code,
      wait,
      ...(codex
        ? [other('Sign in with ChatGPT instead', () => {
          goStep();
          signIn();
        })]
        : [
          other(
            'Use a key instead',
            () => goStep('getKey', { id: KEY_OF[id], from: () => goStep('app', { id, from }) }),
          ),
        ]),
    ];
  },
  gemini({ id }) {
    const two = el(
        `<div class="add"><button type="button"><span class="mark">${PROVIDERS.gemini.svgIcon}</span><span class="who"><b>My Google AI plan</b><small>Plus, Pro or Ultra, with the app on this Mac</small></span>${GO}</button><button type="button"><span class="mark">${KEY}</span><span class="who"><b>A free key</b><small>No plan and no card needed</small></span>${GO}</button></div>`,
      ),
      again = () => goStep('gemini', { id });
    two.children[0].onclick = () => goStep('app', { id, from: again });
    two.children[1].onclick = () => goStep('getKey', { id: 'gemini', from: again });
    return [back(() => goStep()), ...head('Which Gemini?', 'Use whichever you have.'), two];
  },
  // Where to get a key, and the place for it.
  getKey({ id, from }) {
    const maker = MAKERS[id],
      open = el('<button type="button" class="btn go wide"></button>'),
      box = el('<div class="add"></div>');
    open.textContent = `Open ${maker}`;
    open.onclick = () => openPage(PROVIDERS[id].helpLink);
    box.append(keyField({ only: id }));
    return [
      back(from || (() => goStep())),
      ...head(
        id === 'gemini' ? 'Gemini, for free' : `A key from ${maker}`,
        `A key is a long password that lets this extension use the AI. Make one on ${maker}’s page, copy it and paste it here.${
          id === 'gemini' ? '' : ' It is billed by use, apart from any plan.'
        }`,
      ),
      open,
      box,
    ];
  },
  // One that was refused, or that is to be changed.
  newKey({ a }) {
    const box = el('<div class="add"></div>'), maker = MAKERS[a.id];
    box.append(keyField({ only: a.id }));
    return [
      back(() => goStep()),
      ...head(
        `A new key for ${a.name}`,
        a.bad === 'key'
          ? `${maker} doesn’t accept the one that is here any more. Paste another and it takes its place.`
          : 'Paste it here and it takes the place of the one you have.',
      ),
      box,
      other(`Get one from ${maker}`, () => openPage(PROVIDERS[a.id].helpLink)),
    ];
  },
  server: serverStep,
};

/* ---- a server of your own: any that speaks the same language as OpenAI's ---- */
async function editServer(a) {
  goStep('server', { a, url: a.provider.endpoint, key: await keyOf(a) });
}
function serverStep({ a, url, key = '' }) {
  const f = el(
    `<form class="form"><label><b>Address</b><input name="address" spellcheck="false" autocomplete="off" required></label><label><b>Name</b><input name="called" placeholder="What you call it" autocomplete="off" maxlength="40"></label><label><b>Key</b><input name="secret" type="password" placeholder="Only if it needs one" autocomplete="off"></label><label><b>Models</b><input name="models" placeholder="One, or several with commas" spellcheck="false" autocomplete="off"></label><label class="headers" hidden><b>Headers</b><input name="headers" placeholder='{"X-Header": "value"}' spellcheck="false" autocomplete="off"></label></form>`,
  );
  const { address, called, secret, models, headers } = f.elements,
    wait = waitLine('Asking it for its models'),
    go = el('<button class="btn go wide"></button>'),
    extra = other('It needs special headers', () =>
      resize(() => {
        headers.parentElement.hidden = false;
        extra.hidden = true;
        headers.focus();
      }));
  go.textContent = a ? 'Save it' : 'Add it';
  f.append(wait, go);
  address.value = url || '';
  secret.value = key;
  called.value = a?.name || nameOf(url);
  models.value = a?.provider.modelsList || '';
  if (a?.provider.headers) {
    headers.parentElement.hidden = false;
    headers.value = JSON.stringify(a.provider.headers);
    extra.hidden = true;
  }
  let typed = !!models.value, asked = '', turn = 0;
  models.oninput = () => {
    typed = !!models.value.trim();
    ready();
  };
  const list = () => models.value.split(',').map((m) => m.trim()).filter(Boolean);
  const readHeaders = () => {
    if (!headers.value.trim()) return undefined;
    const h = JSON.parse(headers.value);
    if (!h || typeof h !== 'object' || Array.isArray(h)) throw Error();
    return Object.keys(h).length ? h : undefined;
  };
  function ready() {
    go.disabled = !address.value.trim() || !list().length;
  }
  // It is asked again whenever the address, the key or the headers are different.
  const ask = async () => {
    const at = readAddress(address.value);
    if (at.error) {
      wait.say(at.error, true);
      return ready();
    }
    let h;
    try {
      h = readHeaders();
    } catch {
      return wait.say('Those headers aren’t written as JSON', true);
    }
    const what = JSON.stringify([at.url, secret.value, h]);
    if (what === asked) return;
    asked = what;
    const mine = ++turn;
    wait.say('Asking it for its models');
    const said = await askServer({ endpoint: at.url, key: secret.value.trim(), headers: h });
    if (mine !== turn || !f.isConnected) return;
    if (said.models) {
      if (!typed) models.value = said.models.slice(0, 40).join(', ');
      wait.say(`It answered, with ${said.models.length} ${said.models.length === 1 ? 'model' : 'models'}`, true);
    } else {wait.say(
        {
          key: 'It answered, and wants a key',
          mute: 'It answered, but didn’t list its models. Type one',
          silent: 'No answer from there. Is it running?',
        }[said.why],
        said.why !== 'silent',
      );}
    ready();
  };
  for (const x of [address, secret, headers]) x.onchange = ask;
  ready();
  setTimeout(ask);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const at = readAddress(address.value);
    if (at.error) return wait.say(at.error, true);
    let h;
    try {
      h = readHeaders();
    } catch {
      return wait.say('Those headers aren’t written as JSON', true);
    }
    // Straight from the press, or the browser won't ask.
    if (!(await askForHost(at.origin))) {
      return wait.say('The browser needs your OK to reach it. Press again and allow it', true);
    }
    connected(
      await saveServer({
        id: a?.id,
        name: called.value.trim() || 'My server',
        endpoint: at.url,
        key: secret.value.trim(),
        models: list(),
        headers: h,
      }),
    );
  };
  return [
    back(() => goStep()),
    ...head(a ? a.name : 'Your own server', 'Any that works like OpenAI’s, even one on this computer.'),
    f,
    extra,
  ];
}
function nameOf(url) {
  try {
    const { hostname } = new URL(url);
    return /^(localhost|127\.|\[)/.test(hostname)
      ? 'Local AI'
      : hostname.split('.').slice(-2)[0].replace(/^./, (c) => c.toUpperCase());
  } catch {
    return '';
  }
}

/* ---- one field for every key. It says whose the key is, tries it, and says plainly when it doesn't work ---- */
function keyField({ off = false, only = null } = {}) {
  const box = el(
      `<label class="key"><span class="mark">${KEY}</span><span class="who"><input type="text" placeholder="Paste a key" aria-label="Paste a key" autocomplete="off" spellcheck="false"><small role="status"></small></span><button type="button" class="btn" hidden></button></label>`,
    ),
    input = $('input', box),
    tell = $('small', box),
    m = $('.mark', box),
    act = $('.btn', box),
    rest = only ? 'It stays in this browser' : 'From any AI, or your own server’s address';
  tell.textContent = rest;
  input.disabled = off;
  let turn = 0;
  const say = (text, cls = '', button = '', fn = null) => {
    tell.textContent = text;
    box.className = `key ${cls}`;
    act.hidden = !button;
    act.textContent = button;
    act.onclick = (e) => {
      e.preventDefault();
      fn();
    };
  };
  // Straight from the press, or the browser won't ask.
  const setUp = async (origin, url) => {
    if (await askForHost(origin)) goStep('server', { url });
    else say('The browser needs your OK to reach it', 'odd', 'Ask again', () => setUp(origin, url));
  };
  input.oninput = async () => {
    const v = input.value.trim(),
      id = detectKeyProvider(v),
      address = !only && !id && /^https?:\/\/\S+/i.test(v),
      mine = ++turn,
      is = id || (address ? 'address' : '');
    // A key is a secret; an address isn't.
    input.type = id ? 'password' : 'text';
    if ((m.dataset.is || '') !== is) {
      m.dataset.is = is;
      m.innerHTML = id ? PROVIDERS[id].svgIcon : address ? SERVER : KEY;
      wkMove(m, [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300 });
    }
    if (!v) return say(rest);
    if (address) {
      const at = readAddress(v);
      return at.error ? say(at.error, 'odd') : say('Your own server', '', 'Set it up', () => setUp(at.origin, v));
    }
    if (!id) {
      return say(
        only ? `That doesn’t look like a key from ${MAKERS[only]}` : 'That isn’t a key I know. Copy it once more',
        'odd',
      );
    }
    if (only && id !== only) return say(`That is a key from ${MAKERS[id]}, not ${MAKERS[only]}`, 'odd');
    if (offline()) return say('You’re offline. Try again once you’re back', 'odd');
    say(`${MAKERS[id]}’s key. Trying it`, 'busy');
    const result = await connectKey(id, v);
    if (mine !== turn && !result.ok) return;
    if (result.ok) return connected(id);
    if (!box.isConnected) return;
    if (result.why === 'refused') {
      say(`${MAKERS[id]} didn’t accept this key`, 'odd', 'Get a new one', () => openPage(PROVIDERS[id].helpLink));
    } else say(`${MAKERS[id]} couldn’t be reached`, 'odd', 'Try again', () => input.oninput());
  };
  return box;
}

/** Where a link from the panel leads: an AI's own row, its key, or the place to connect it. */
export function openAt(id, link) {
  const a = has(id), atKey = link === 'key';
  if (!a) {
    // OpenAI's window opens on a press, never by itself.
    if (link === 'connect' && Object.hasOwn(KEY_OF, id)) return begin(id);
    if (!id) return setTimeout(() => $('.key input')?.focus(), 60);
    if (Object.hasOwn(MAKERS, id)) {
      goStep('getKey', { id });
      setTimeout(() => $('.key input')?.focus(), 60);
    } else if (Object.hasOwn(PLANS, id)) {
      const b = $(`[data-add=${id}]`);
      if (!b) return;
      b.focus();
      wkMove(b, [{ transform: 'none' }, { transform: 'translateX(6px)' }, { transform: 'none' }], { duration: 500 });
    }
    return;
  }
  if (atKey && !a.plan) {
    if (a.own) editServer(a);
    else goStep('newKey', { a });
    setTimeout(() => $('.key input')?.focus(), 60);
    return;
  }
  const r = $$('.ai').find((x) => x.dataset.id === id);
  (r && ($('.btn', r) || $('.val', r)))?.focus();
}
