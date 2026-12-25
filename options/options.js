// options/options.js
//
// The settings page: a scene on the right that is the real thing, quiet controls on a card at the left,
// and a dock of five pages. Each part is a file of its own beside this one.
//
//   #summary #asides #ai #time #about   a page
//   #ai=<id>, #key=<id>                 one AI, or its key. #key alone is the field for any key
//   #connect=<id>                       the first step of connecting that one
//   #setup, #settings                   links from before this page looked like this

import { installLine } from '../background/connect.js';
import { TOUR } from '../scripts/tour.js';
import { offline, refresh, state } from './state.js';
import { $, closeMenu } from './shared.js';
import { camera, dawn, drawOver, drawPanel, dressPanel, recount, scene, setDay, setStage, wear } from './stage.js';
import { buildDock, go, isPage, liveDock, redraw, resize } from './dock.js';
import { aiChanged, look, makeWriter, openAt } from './your-ai.js';

function open() {
  const [, name, id] = /^#(\w+)(?:=(.+))?$/.exec(location.hash) || [];
  const page = isPage(name) ? name : ['setup', 'key', 'connect'].includes(name) || !state.ais.length ? 'ai' : 'summary';
  // The panel and its asides belong to a video, and find it in the address.
  history.replaceState(null, '', `?v=${TOUR.id}#${page}`);
  go(page);
  if (page === 'ai' && (id || name === 'key')) openAt(decodeURIComponent(id || ''), name);
}

// Another page changed something: the panel on YouTube, the popup, or a summary that was just made.
async function heard(_, area) {
  if (area !== 'local') return;
  const { prefs: before } = state, changed = await refresh();
  if (changed.prefs) {
    if (state.prefs.theme !== before.theme) setDay();
    if (state.prefs.skin !== before.skin) wear(state.prefs.skin);
    dressPanel();
    if (state.prefs.level !== before.level || state.prefs.pictures !== before.pictures) drawPanel();
    if (['summary', 'asides'].includes(scene.page)) resize(() => redraw(scene.page));
  }
  if (changed.ais && scene.page === 'ai' && !document.querySelector('.key input')?.value && $('.ais')) aiChanged();
  if (changed.stats && scene.page === 'time' && !scene.holding) {
    resize(() => redraw('time'));
    recount();
  }
  if (changed.prefs || changed.ais || changed.stats) liveDock();
}

async function start() {
  state.installLine = await installLine().catch(() => null);
  await refresh();
  await setStage({
    letWrite: makeWriter,
    // A choice made on the panel itself.
    changed: () => {
      resize(() => redraw(scene.page));
      liveDock();
    },
    resized: closeMenu,
  });
  buildDock();
  open();
  camera(scene.shot, true);
  dawn();
  chrome.storage.onChanged.addListener(heard);
  addEventListener('hashchange', open);
  for (const event of ['online', 'offline']) {
    addEventListener(event, () => {
      if (scene.page === 'ai') {
        resize(() => redraw('ai'));
        drawOver();
      }
      if (!offline()) look();
    });
  }
  look();
}
start();
