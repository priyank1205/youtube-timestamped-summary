// scripts/walkthrough/start.js
//
// Puts the walkthrough on the real page: YouTube's own player and video, and the panel that
// is always there. background/walkthrough.js loads these files into one tab only, and says
// what for: START_WALKTHROUGH the first time, PRINT_TICKET after the first own summary.
//
// This runs inside YouTube's page, so it never sees a key, a token or an account.

(() => {
  globalThis.walkthroughLoaded = true;
  const LOOKS = [
    ['quiet', 'Refined'],
    ['glow', 'Glow'],
    ['ink', 'Ink'],
    ['studio', 'Studio'],
    ['cards', 'Cards'],
    ['marker', 'Marker'],
  ];
  // The tour picks its own light for Glow and Marker; its thumbnail is a rust-colored map.
  const TOUR_COLOR = { hue: 232, second: 268, strength: 0.85 };
  // How long to wait for the page, and for a panel that has no room in a narrow window.
  const GIVE_UP_MS = 30000, NO_ROOM_MS = 10000;

  const ask = (message) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (answer) => {
          void chrome.runtime.lastError;
          resolve(answer ?? null);
        });
      } catch {
        resolve(null); // The extension was reloaded under the page.
      }
    });
  const tell = (what, extra = {}) => ask({ action: 'WALKTHROUGH', do: what, ...extra });
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const seen = (n) => !!n && n.getClientRects().length > 0;

  let running = false, onKey = () => {}, onSignIn = null;

  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === 'START_WALKTHROUGH') begin();
    else if (message.action === 'PRINT_TICKET') print(message);
    else if (message.action === 'KEY_STATE') onKey(message);
    else if (message.action === 'CHATGPT_SIGN_IN') {
      onSignIn?.(message);
      onSignIn = null;
    }
  });

  // YouTube builds its page in its own time, and in some countries asks about cookies first.
  async function parts() {
    let waited = 0, alone = 0;
    while (waited < GIVE_UP_MS && alone < NO_ROOM_MS) {
      const player = document.querySelector('ytd-watch-flexy #movie_player'), video = player?.querySelector('video');
      const panel = document.querySelector('ytd-watch-flexy .yt-timestamps-container');
      const asking = seen(document.querySelector('ytd-consent-bump-v2-lightbox tp-yt-paper-dialog'));
      if (seen(player) && video && seen(panel) && !asking && !document.hidden) return { player, video, panel };
      await pause(200);
      if (asking || document.hidden) continue;
      waited += 200;
      if (seen(player) && !seen(panel)) alone += 200;
    }
    return null;
  }

  // The video plays on, silent, and never runs out. All of it is put back afterwards.
  function borrow(player, video) {
    const before = { muted: video.muted, loop: video.loop };
    video.muted = true;
    video.loop = true;
    video.play().catch(() => {});
    document.documentElement.classList.add('wk-running');
    let ad = false, landed = null;
    const watch = setInterval(() => {
      const now = player.classList.contains('ad-showing');
      video.muted = true;
      // An advert plays in the same video, so a jump made during it was lost.
      if (ad && !now && landed != null) video.currentTime = landed;
      ad = now;
    }, 400);
    return {
      landed: (sec) => {
        landed = sec;
      },
      back() {
        clearInterval(watch);
        video.loop = before.loop;
        video.muted = before.muted;
        document.documentElement.classList.remove('wk-running');
      },
    };
  }

  async function begin() {
    if (running) return;
    running = true;
    const [told, page] = await Promise.all([tell('describe'), parts()]);
    if (!told) return;
    if (!page) {
      // No player or no room for the panel: settings can do the connecting.
      await tell('end');
      ask({ action: 'OPEN_OPTIONS', view: 'setup' });
      return;
    }
    const { player, video, panel } = page, { tour } = told;
    const loan = borrow(player, video);
    const readColor = globalThis.readVideoColor;
    globalThis.readVideoColor = (id) => (id === tour.id ? Promise.resolve(TOUR_COLOR) : readColor(id));

    const link = {
      icons: told.icons,
      installLine: told.installLine,
      current: told.current,
      apps: () => tell('apps'),
      useApp: async (id) => (await tell('connect', { id })) || { ok: false },
      signIn: () =>
        new Promise((resolve) => {
          onSignIn = resolve;
          ask({ action: 'SIGN_IN_CHATGPT' });
        }),
      keyField(on) {
        onKey = on;
        const frame = document.createElement('iframe');
        frame.src = chrome.runtime.getURL('options/key.html');
        frame.title = 'Your key';
        return frame;
      },
    };
    let joining = null, skin = _panelPrefs.skin;
    const nameOf = (key) => LOOKS.find(([k]) => k === key)?.[1] || 'Refined';

    const walk = createWalk({
      player,
      video,
      panel,
      tour,
      sound: createSound(),
      onLand: (sec) => loan.landed(sec),
      // Someone quick may have pressed Generate while the page was still coming up.
      showStart() {
        if (panel.querySelector('.yt-timestamps-generate-button:not(:disabled)') && !_activeRequest) return;
        cancelActiveRequest('walkthrough');
        clearSummaryCache(tour.id);
        renderEmptyState(panel);
      },
      look: () => nameOf(skin),
      pickLook({ onShow, swap, sky, calm }) {
        // The helper takes a second to answer, so it is asked while a look is picked.
        joining ??= wkConnect(link);
        globalThis.readVideoColor(tour.id);
        return createLooks({
          looks: LOOKS,
          picked: skin,
          sky,
          calm,
          onShow,
          wear(next, from) {
            skin = next;
            swap(() => applyPanelPrefs({ ..._panelPrefs, skin }), from);
          },
        });
      },
      keepLook: () => tell('look', { skin }),
      joinTitle: () => joining.title(),
      connect: (scene) => joining.body(scene),
      keepTicket: (t) => tell('ticket', { ticket: { name: t.owner, stop: t.stop.name, when: t.when.getTime() } }),
      async goHome() {
        loan.back();
        await tell('end');
        location.href = 'https://www.youtube.com/';
      },
      async onLeave() {
        loan.back();
        globalThis.readVideoColor = readColor;
        window.removeEventListener('yt-navigate-start', left);
        written.disconnect();
        await tell('end');
        // Back to what is really set up: the tour's panel pretends that an AI is.
        applyPanelPrefs(await ask({ action: 'GET_PANEL_PREFS' }));
      },
    });
    // The summary is on the panel: YouTube's own arrival of it, not a guess at the time.
    const written = new MutationObserver(() => {
      if (!panel.classList.contains('yt-has-summary')) return;
      written.disconnect();
      walk.written();
    });
    written.observe(panel, { attributes: true, attributeFilter: ['class'] });
    // The browser's Back button, or a link: the page under the walkthrough is gone.
    const left = () => walk.end();
    window.addEventListener('yt-navigate-start', left);
    walk.start();
  }

  function print({ ticket, video }) {
    const watching = document.querySelector('#movie_player video');
    wkPrintTicket({
      ticket: createTicket({ stop: ticket.stop, name: ticket.name, when: new Date(ticket.when) }),
      video,
      // Not over something they are listening to.
      sound: watching && !watching.paused && !watching.muted ? undefined : createSound(),
    });
  }
})();
