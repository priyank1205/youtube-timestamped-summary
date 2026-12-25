// scripts/walkthrough/connect.js
//
// Connecting, with the fewest steps each AI allows.
//
//   ChatGPT  one sign-in window, OpenAI's own. Nothing to install.
//   Claude   Claude Code on this Mac, through a small helper: one line in Terminal, once.
//   Gemini   a Google AI plan, through the same helper, or Google's free key.
//   Any key  pasted into a field that belongs to the extension, not to this page.
//
// If the helper is there already, every app it finds is ready without a step. What really
// happens is behind `link` (see start.js), so the sketch page can play it without connecting.

const WK_AIS = { chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini' };

/**
 * @param {object} link
 *   icons        { chatgpt, claude, gemini }, the registry's own markup
 *   installLine  the Terminal line, or null where there is no helper (not a Mac)
 *   current      { name, icon } of the AI already in use, or null
 *   apps()       what the helper finds: { claude: { ok, why }, ... }, or null without one
 *   useApp(id)   { ok }
 *   signIn()     { ok, closed, message }
 *   keyField(on) an element to paste a key into; `on` hears { state, message, id }
 */
function wkConnect(link) {
  let apps = null, changed = () => {};
  const look = () =>
    link.apps().then((found) => {
      apps = found;
      changed();
      return found;
    }, () => null);
  look();
  const has = (id) => !!apps?.[id]?.ok;
  const count = () => Object.keys(WK_AIS).filter(has).length;
  const title = () => (count() > 1 ? 'They were here already.' : count() ? 'One was here already.' : 'Who should write yours?');

  const body = ({ sound, onDone }) => {
    const box = wkEl('<div class="wk-join"></div>');
    const show = (n) => {
      const from = box.offsetHeight, focused = box.contains(document.activeElement);
      box.replaceChildren(n);
      const to = box.offsetHeight;
      if (from && from !== to) wkMove(box, [{ height: from + 'px' }, { height: to + 'px' }], { duration: 420 });
      if (from) {
        [...n.children].forEach((c, i) =>
          wkMove(c, [{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'none' }], {
            duration: 420,
            delay: i * 60,
          })
        );
      }
      // What had the focus is gone with the old step.
      if (focused) n.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
    };
    const head = (text) => {
      const h = box.closest('.wk-face')?.querySelector('h2');
      if (!h || h.getAttribute('aria-label') === text) return;
      h.textContent = text;
      h.setAttribute('aria-label', text);
      wkMove(h, [{ opacity: 0, filter: 'blur(8px)' }, { opacity: 1, filter: 'none' }], { duration: 420 });
    };
    let over = false;
    const done = (ai) => {
      if (over) return;
      over = true;
      sound.cue('connected');
      onDone(ai);
    };
    const joined = (id, sub) => done({ name: WK_AIS[id], icon: link.icons[id], sub });
    const back = (to) => {
      const b = wkEl('<button type="button" class="wk-txt">Back</button>');
      b.onclick = to;
      return b;
    };
    const open = (url) => window.open(url, '_blank', 'noopener');

    // --- ChatGPT: OpenAI's own window -----------------------------------------
    const signIn = () => {
      const n = wkEl(
        '<div class="wk-face2"><p>Sign in on OpenAI’s own page and allow it to use your plan. This moves on by itself.</p><div class="wk-row"><button type="button" class="wk-btn">Continue with ChatGPT</button></div><div class="wk-found" role="status"><span></span></div></div>',
      );
      const again = n.querySelector('.wk-btn'), found = n.querySelector('.wk-found'), said = found.firstElementChild;
      n.append(back(pick));
      head('Over to OpenAI.');
      show(n);
      const go = async () => {
        again.classList.add('quiet');
        again.textContent = 'Open it again';
        found.classList.add('on');
        said.textContent = 'Waiting for ChatGPT';
        const mine = go.turn = {};
        const answer = await link.signIn();
        if (!n.isConnected || go.turn !== mine) return;
        if (answer.ok) {
          joined('chatgpt', 'Connected. It uses your ChatGPT plan, and you can manage that in ChatGPT’s settings.');
          return;
        }
        found.classList.remove('on');
        again.classList.remove('quiet');
        again.textContent = 'Continue with ChatGPT';
        said.textContent = answer.message || 'The window was closed. Ready when you are.';
      };
      again.onclick = go;
      go();
    };

    // --- An app on this Mac ---------------------------------------------------
    // Once it answers there is nothing left to do, so this keeps asking.
    const app = (id, from) => {
      const name = WK_AIS[id], claude = id === 'claude';
      const n = wkEl(
        '<div class="wk-face2"><p></p><div class="wk-code"><code></code><button type="button" class="wk-btn sm">Copy</button></div><div class="wk-found" role="status"><span></span></div><div class="wk-row"></div></div>',
      );
      const text = n.querySelector('p'), code = n.querySelector('.wk-code'), copy = n.querySelector('.wk-btn');
      const found = n.querySelector('.wk-found'), row = n.querySelector('.wk-row');
      code.firstElementChild.textContent = link.installLine;
      const why = () => {
        const reason = apps && !has(id) ? apps[id]?.why : 'helper';
        n.dataset.why = reason;
        code.hidden = reason === 'signed_out';
        text.textContent = reason === 'signed_out'
          ? (claude
            ? 'Claude Code is on this Mac, but signed out. In Terminal, type claude, then /login.'
            : 'The Gemini app is on this Mac, but signed out. Open it and sign in.')
          : reason === 'helper'
          ? `${name} has no sign-in for other apps, so your browser meets the one on this Mac. Copy this line, open Terminal, paste it and press Return. Once is enough.`
          : claude
          ? 'Claude Code isn’t on this Mac yet. Install it and sign in, then run this line once more.'
          : 'The Gemini app isn’t on this Mac yet. Install it and sign in, then run this line once more.';
        found.classList.add('on');
        found.firstElementChild.textContent = 'Listening. This moves on by itself.';
      };
      why();
      copy.onclick = async () => {
        await navigator.clipboard.writeText(link.installLine).catch(() => {
          // No clipboard: at least it is selected, ready to copy by hand.
          getSelection().selectAllChildren(code.firstElementChild);
        });
        copy.textContent = 'Copied';
      };
      const key = wkEl('<button type="button" class="wk-txt">Use a key instead</button>');
      key.onclick = () => (claude ? keys(pick) : freeKey(from));
      row.append(back(from), key);
      head(`Meet ${name}.`);
      show(n);
      (async () => {
        while (n.isConnected && !has(id)) {
          await new Promise((r) => setTimeout(r, 1500));
          if (!n.isConnected || document.hidden) continue;
          await look();
          if (!n.isConnected) return;
          if (!has(id) && apps && n.dataset.why !== apps[id]?.why) why();
        }
        if (!n.isConnected) return;
        // They step forward one by one.
        found.classList.remove('on');
        found.replaceChildren();
        text.textContent = 'There you are.';
        code.hidden = true;
        const here = Object.keys(WK_AIS).filter(has);
        for (const [i, k] of here.entries()) {
          sound.cue('found', i);
          const hit = wkEl(`<span class="wk-hit">${link.icons[k]}${WK_AIS[k]}</span>`);
          found.append(hit);
          wkMove(hit, [{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'none' }], {
            duration: 420,
            easing: 'cubic-bezier(.2,1.5,.4,1)',
          });
          await wkWait(380);
        }
        await wkWait(500);
        if (n.isConnected) use(id);
      })();
    };
    const use = async (id, tile) => {
      const line = tile?.querySelector('span');
      if (line) line.textContent = 'Connecting';
      const { ok } = await link.useApp(id);
      if (ok) joined(id);
      else if (box.isConnected) app(id, pick);
    };

    // --- A key ----------------------------------------------------------------
    const field = (n, says, from) => {
      const found = n.querySelector('.wk-found'), said = found.firstElementChild;
      n.querySelector('.wk-key').append(link.keyField(({ state, message, id }) => {
        if (!n.isConnected) return;
        found.classList.toggle('on', state === 'checking');
        said.textContent = state === 'checking' ? 'Trying it' : state === 'bad' ? message : says;
        if (state === 'connected') {
          const whose = { gemini: 'gemini', openai: 'chatgpt', anthropic: 'claude' }[id];
          done({ name: id === 'openai' ? 'OpenAI' : WK_AIS[whose], icon: link.icons[whose] });
        }
      }));
      said.textContent = says;
      n.append(back(from));
      show(n);
    };
    const freeKey = (from) => {
      const n = wkEl(
        '<div class="wk-face2"><p>Google gives everyone a free key. No card needed.</p><ol><li><span>Create a key and copy it</span><button type="button" class="wk-btn sm">Open Google</button></li><li><div class="wk-key"></div></li></ol><div class="wk-found" role="status"><span></span></div></div>',
      );
      n.querySelector('.wk-btn').onclick = () => open('https://aistudio.google.com/apikey');
      head('Gemini, for free.');
      field(n, 'It stays in this browser.', from);
    };
    const keys = (from) => {
      const n = wkEl(
        '<div class="wk-face2"><p>From Gemini, OpenAI or Anthropic. The key says whose it is.</p><div class="wk-key"></div><div class="wk-found" role="status"><span></span></div></div>',
      );
      head('Bring your own key.');
      field(n, 'It stays in this browser, and is only sent to the company it belongs to.', from);
    };

    // --- The choice -----------------------------------------------------------
    const gemini = () => {
      if (!link.installLine) return freeKey(pick);
      const n = wkEl(
        '<div class="wk-face2"><div class="wk-ais two"><button type="button"><b>My Google AI plan</b><span>Plus, Pro or Ultra. Uses the Gemini app on this Mac.</span></button><button type="button"><b>Free</b><span>No plan needed. Uses a free key from Google.</span></button></div></div>',
      );
      const [plan, free] = n.querySelectorAll('button');
      plan.onclick = () => app('gemini', gemini);
      free.onclick = () => freeKey(gemini);
      n.append(back(pick));
      head('Which Gemini?');
      show(n);
    };
    const start = {
      chatgpt: signIn,
      claude: () => (link.installLine ? app('claude', pick) : keys(pick)),
      gemini,
    };
    const how = {
      chatgpt: 'Your plan. Sign in once',
      claude: link.installLine ? 'Your plan, with Claude Code' : 'With an API key',
      gemini: link.installLine ? 'Your plan, or free' : 'Free, with a key',
    };
    function pick() {
      const n = wkEl('<div class="wk-face2"><div class="wk-ais"></div><p class="wk-fine"></p></div>');
      for (const [id, name] of Object.entries(WK_AIS)) {
        const b = wkEl(`<button type="button" data-ai="${id}">${link.icons[id]}<b>${name}</b><span></span></button>`);
        b.onclick = () => (has(id) ? use(id, b) : start[id]());
        n.firstElementChild.append(b);
      }
      const fill = () => {
        n.querySelectorAll('[data-ai]').forEach((b) => {
          b.classList.toggle('have', has(b.dataset.ai));
          b.querySelector('span').textContent = has(b.dataset.ai) ? 'Ready' : how[b.dataset.ai];
        });
        n.lastElementChild.firstChild.textContent = count()
          ? 'Pick who writes. You can switch any time. '
          : 'There is no account with us, and nothing to pay us. ';
        head(title());
      };
      const other = wkEl('<button type="button" class="wk-txt in"></button>');
      n.lastElementChild.append('', other);
      if (link.current) {
        other.textContent = `Stay with ${link.current.name}`;
        other.onclick = () => done({ ...link.current, sub: 'Still connected. It writes every summary.' });
      } else {
        other.textContent = 'I have an API key';
        other.onclick = () => keys(pick);
      }
      fill();
      // The helper may answer while this is up.
      changed = () => n.isConnected && fill();
      show(n);
    }
    pick();
    return box;
  };
  return { title, body };
}
