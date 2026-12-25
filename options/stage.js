// options/stage.js
//
// The right-hand side: one place, seen by a moving camera. The panel, the live
// asides, the Moon and the ticket are the real ones, from scripts/, so what a
// setting does is seen on the thing it changes.

import { LEVELS } from './choices.js';
import { setPref, state, writer } from './state.js';
import { nextRound } from './stats.js';
import { createLamps, HERE } from './lamps.js';
import { $, $$, el, iconOf, isDay, SKIES, troubleOf } from './shared.js';
import { TOUR } from '../scripts/tour.js';

const stage = $('#stage'), over = $('#over');
// Where things stand: the page, the camera's shot, the look being shown (pointing at one shows it before
// it is picked), and where the panel believes asides go.
export const scene = { page: '', shot: 'open', look: 'quiet', holding: false, sky: null };
let turn, ticket = null, lamps = null, tokens = null, asidePlace = 'off', hooks = {};

const panelPrefs = () => ({
  skin: scene.look,
  theme: state.prefs.theme,
  pen: state.prefs.pen,
  summaryLength: state.prefs.level,
  asidePlace,
  asideStyle: state.prefs.style,
  asideMet: true,
  asidePictures: state.prefs.pictures,
  providerReady: true,
});
export const dressPanel = () => applyPanelPrefs(panelPrefs());

// What the panel asks, answered from here. Two of its own choices are settings, so they are kept.
globalThis.answerPanel = async ({ action, name, value, length, durationMinutes }) => {
  if (action === 'GET_PANEL_PREFS') return panelPrefs();
  if (action === 'GET_DETAIL_ESTIMATE') {
    return (await import('../scripts/constants.js')).detailEstimate(durationMinutes);
  }
  if (action === 'SET_PANEL_PREF') {
    const pref = { summaryLength: 'level', asideStyle: 'style' }[name];
    if (pref && state.prefs[pref] !== value) {
      await setPref(pref, value);
      hooks.changed?.(pref);
    }
  }
  if (action === 'START_ANALYSIS') {
    if (LEVELS.some(([key]) => key === length)) setTimeout(() => drawPanel());
    return { success: false, cancelled: true };
  }
  return null;
};

/* ---- a video that plays by itself, so the real live asides have something to follow ---- */
const video = $('#movie_player video'), clip = { at: 40, playing: false, last: 0 };
Object.defineProperties(video, {
  currentTime: {
    get: () => clip.at,
    set: (t) => {
      clip.at = t;
      video.dispatchEvent(new Event('seeked'));
    },
  },
  duration: { get: () => 296 },
  readyState: { get: () => 4 },
  paused: { get: () => !clip.playing },
  playbackRate: { get: () => 1 },
});
video.play = async () => {
  clip.playing = true;
  video.dispatchEvent(new Event('play'));
};
video.pause = () => {
  clip.playing = false;
  video.dispatchEvent(new Event('pause'));
};
const BEATS = [{ sec: 43, from: 41, to: 54, said: ['measured from orbit by the twins of ', 'GRAIL', ''] }, {
  sec: 66,
  from: 64,
  to: 77,
  said: ['drawn by ', 'LOLA', ', one pulse of light at a time'],
}];
let beat = 0;
setInterval(() => {
  const t = performance.now(), d = Math.min(0.4, (t - clip.last) / 1000);
  clip.last = t;
  if (!clip.playing || document.hidden) return;
  clip.at += d;
  const b = BEATS[beat];
  video.dispatchEvent(new Event('timeupdate'));
  $('.said').classList.toggle('show', clip.at > b.sec - 1.2 && clip.at < b.sec + 3.4);
  $('.line s').style.transform = `scaleX(${clip.at / 296})`;
  if (clip.at > b.to) playBeat(beat + 1);
}, 120);
export function playBeat(n = 0) {
  if (scene.page !== 'asides') return;
  beat = n % BEATS.length;
  const b = BEATS[beat], full = state.prefs.place === 'video' || (state.prefs.place === 'adaptive' && beat === 1);
  $('.said').replaceChildren(
    b.said[0],
    Object.assign(document.createElement('b'), { textContent: b.said[1] }),
    b.said[2],
  );
  camera(full ? 'full' : 'beside');
  asidePlace = state.prefs.asides ? (full ? 'video' : 'panel') : 'off';
  dressPanel();
  say(
    !state.prefs.asides
      ? 'Off. The words stay underlined in the list.'
      : full
      ? 'In full screen, on the video'
      : 'Beside the video, in the panel',
  );
  clip.at = b.from;
  video.dispatchEvent(new Event('seeked'));
  if (!clip.playing) video.play();
}
function quiet() {
  video.pause();
  $('.said').classList.remove('show');
  say('');
  asidePlace = 'off';
  dressPanel();
}
const say = (t) => {
  if (t) $('#cap').textContent = t;
  $('#cap').classList.toggle('show', !!t);
};

/* ---- the camera ---- */
const lookLight = (k) => {
    const l = LOOK_LIGHTS[k];
    return {
      kr: l.key[0],
      kg: l.key[1],
      kb: l.key[2],
      fr: l.fill[0],
      fg: l.fill[1],
      fb: l.fill[2],
      sun: l.sun,
      lift: l.lift,
    };
  },
  PLAIN = { kr: 1, kg: 0.985, kb: 0.96, fr: 0, fg: 0, fb: 0 };
// In the dock version the scene fills the window and a card floats over its left, so P is what the card
// covers and C is where the scene is centred: over the dock when there is room, else in what is left.
// How much the card and the panel take of the width. A small window gives both less (dock.css does the same).
let PANEL = 432;
function frame() {
  const W = stage.clientWidth, H = stage.clientHeight, small = W < 1000, P = small ? 382 : 440;
  PANEL = small ? Math.min(384, W - P - 14) + 28 : 432;
  // The dock sits in the middle, unless the card would be in its way. In a small window the card ends above it.
  return { W, H, P, C: P + (W - P) / 2, D: small || W >= 1280 ? W / 2 : P + (W - P) / 2 };
}
export function camera(name = scene.shot, snap = false) {
  scene.shot = name;
  const { page, sky, holding, look } = scene;
  const { W, H, P, C, D } = frame(), u = H / 2;
  let gap = (P + W - PANEL) / 2, [x, y, w, h, rad] = [0, 0, W, H, 0];
  // Beside the panel the whole video is there, as on YouTube, with its left end behind the card.
  if (name === 'beside') {
    const end = W - PANEL;
    w = Math.min(860, Math.max(end - P + 190, 460), (H - 190) * 16 / 9);
    h = w * 9 / 16;
    x = end - w;
    y = (H - 118 - h) / 2;
    rad = 16;
    gap = (Math.max(x, P) + end) / 2;
  }
  // By day the full screen is a screen in the room, since a video is dark whatever the hour.
  const day = isDay(), shown = day && name === 'full';
  if (shown) {
    const room = W - P - 32;
    w = Math.min(room, (H - 190) * 16 / 9);
    h = w * 9 / 16;
    x = P + 8 + (room - w) / 2;
    y = (H - 118 - h) / 2;
    rad = 18;
    gap = x + w / 2;
  }
  const framed = name === 'beside' || shown;
  for (
    const [k, v] of Object.entries({
      '--w': w,
      '--h': h,
      '--l': x,
      '--t': y,
      '--r': W - x - w,
      '--b': H - y - h,
      '--rad': rad,
      '--seen': (name === 'beside' ? gap : C) - x,
      '--cap': framed ? gap : P + 120,
      '--capy': framed ? y + h + 14 : 26,
      '--c': C,
    })
  ) stage.style.setProperty(k, `${v}px`);
  document.documentElement.style.setProperty('--cx', `${D}px`);
  const room = page === 'about' ? [P, W] : [2 * C - W, W];
  over.style.left = `${room[0]}px`;
  over.style.right = `${W - room[1]}px`;
  stage.toggleAttribute('data-tight', W - PANEL - P < 340);
  stage.dataset.shot = document.body.dataset.shot = name;
  stage.dataset.panel = name === 'beside' || name === 'open' ? 'here' : 'away';
  const a = (room[1] - room[0]) / H,
    mid = ((room[0] + room[1]) / 2 - W / 2) / u,
    light = name === 'space' ? PLAIN : lookLight(look),
    L = light.sun,
    still = { ecl: 0, dia: 0, stars: 0.9, shine: 0.025 };
  const moonY = 0.15, moonZ = Math.min(0.68, a * 0.53);
  if (page === 'time' && name === 'space') {
    stage.style.setProperty('--cap', `${C}px`);
    stage.style.setProperty('--capy', `${u - (moonY - moonZ) * u + 14}px`);
  }
  const at = name === 'open'
    ? {
      ...still,
      x: (gap - W / 2) / u,
      y: 0.1,
      z: Math.max(0.82, Math.min(1, (W - PANEL - P) / H * 1.36)),
      lat: -14,
      lon: -30,
      sun: L,
      lift: light.lift,
    }
    : name === 'beside'
    ? {
      ...still,
      x: (gap - W / 2) / u,
      y: (H / 2 - (y + h / 2)) / u,
      z: h * 0.41 / u,
      lat: -14,
      lon: -30,
      sun: L,
      lift: light.lift,
    }
    : shown
    ? {
      ...still,
      x: (gap - W / 2) / u,
      y: (H / 2 - (y + h / 2)) / u - 0.86 * h / H,
      z: 1.3 * h / H,
      sun: 62,
      lift: 0.4,
      lat: beat ? -60 : -19,
      lon: beat ? 0 : -70,
    }
    : name === 'full'
    ? { ...still, x: mid, y: -0.86, z: 1.3, sun: 62, lift: 0.4, lat: beat ? -60 : -19, lon: beat ? 0 : -70 }
    : {
      ai: {
        ...still,
        x: mid,
        y: 0.21,
        z: 0.3,
        ...(writer()
          ? { ecl: 1.08, dia: 0.2, sun: 12, lift: 0.1, stars: 0.6, shine: 0 }
          : { sun: 58, lift: 0.5, stars: 1, lat: 4, lon: 10 }),
      },
      time: holding
        ? { ...still, x: mid, y: -2.6, z: 2.3, sun: 17, lift: 0.7, stars: 1 }
        : { ...still, x: mid, y: moonY, z: moonZ, sun: 40, lift: 0.55, stars: 1, shine: 0.15, ...HERE },
      about: { ...still, x: mid - a * 0.5, y: 0.2, z: 0.24, sun: 82, lift: 0.4, lat: 6, lon: -14 },
    }[page];
  relight();
  if (!sky) return;
  sky.to({
    ...light,
    ...at,
    day: day && !framed ? 1 : 0,
    ...(day && !framed && page !== 'time' && at.sun > 30
      ? { sun: Math.max(at.sun, 74) + 14 }
      : day && page === 'time'
      ? (holding ? { sun: 46, lift: 1 } : { sun: 36, lift: 0.5 })
      : {}),
  }, snap);
}
// The Moon takes a moment to be drawn the first time. Until then its lit edge waits where it will be.
export function dawn() {
  const { sky, page } = scene;
  if (!sky || page === 'ai' && writer()) return;
  const [x, y, r] = sky.disc(), b = stage.getBoundingClientRect(), d = el('<i class="dawn"></i>');
  Object.assign(d.style, { left: `${x - b.left}px`, top: `${y - b.top}px`, width: `${r * 2}px`, height: `${r * 2}px` });
  sky.canvas.before(d);
  sky.ready.then(() => setTimeout(() => d.remove(), 1500));
}
// The look's own light also falls on the navigation and the room around it.
function relight() {
  const l = LOOK_LIGHTS[scene.look],
    c = (v) => `rgb(${v.map((n) => Math.round(Math.min(1, n) * 255)).join(' ')})`,
    r = document.documentElement.style;
  r.setProperty('--key', c(l.key));
  r.setProperty('--fil', c(l.fill));
  r.setProperty('--d1', SKIES[scene.look][0]);
  r.setProperty('--d2', SKIES[scene.look][1]);
}

/* ---- the panel ---- */
const MORE = {
  38: [
    '0:38',
    'Mapped by Gravity',
    'GRAIL weighed the ground from orbit, which shows what lies under the rings of Orientale.',
  ],
  66: ['1:06', 'Seeing in the Dark', 'LOLA times pulses of light, so even a floor the Sun never reaches can be drawn.'],
  173: [
    '2:53',
    'Pale Highlands',
    'Mostly plagioclase, a mineral that makes them bright. The dark plains are lava that cooled.',
  ],
  255: [
    '4:15',
    'Peaks of Sunlight',
    'A few high points near the pole are lit almost all year, which would keep a base powered.',
  ],
};
function textAt(level) {
  const pic =
    '@picture 330x186 https://thumb.wikimedia.org/wikipedia/commons/thumb/c/cd/GRAIL.jpg/330px-GRAIL.jpg GRAIL.jpg';
  const { pictures } = state.prefs;
  let out = TOUR.text.split('\n').flatMap((l) => pictures && l.startsWith('@term [0:43]') ? [l, pic] : [l]);
  if (level === 'brief') {
    out = out.filter((l) => !/^\[(0:50|1:27|2:45|4:01)\]/.test(l)).map((
      l,
    ) => (l.startsWith('[') ? l.replace(/^(.*?: .*?[.]) .*$/, '$1') : l));
  }
  if (level === 'detailed') {
    for (const [sec, [t, a, b]] of Object.entries(MORE)) {
      const s = (l) => {
        const m = /^\[(\d+):(\d+)\]/.exec(l);
        return m && +m[1] * 60 + +m[2];
      };
      let i = -1;
      out.forEach((l, n) => {
        if (s(l) && s(l) < sec) i = n;
      });
      out.splice(i + 1, 0, `[${t}] - ${a}: ${b}`);
    }
  }
  return out.join('\n');
}
let drawn = 0;
// A change of detail shows what it did: the points that weren't there before light up as they arrive.
export function drawPanel(show) {
  const key = (r) => $('.yt-timestamp-time, [aria-label^="Play from"]', r)?.textContent.trim(),
    had = new Set($$('.yt-timestamp-item').map(key));
  clearSummaryCache(TOUR.id);
  renderTimestampsUI(textAt(state.prefs.level), {
    videoId: TOUR.id,
    requestId: `r${++drawn}`,
    length: state.prefs.level,
    durationMinutes: TOUR.seconds / 60,
    writer: 'AI',
    // Prewritten, and so without takeaways.
    takeaways: false,
  });
  if (wkCalm) return;
  const rows = $$('.yt-timestamp-item'), fresh = show ? rows.filter((r) => !had.has(key(r))) : [];
  if (!show) {
    return rows.slice(0, 12).forEach((r, i) =>
      r.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], {
        duration: 380,
        delay: i * 28,
        fill: 'backwards',
        easing: 'cubic-bezier(.2,.8,.2,1)',
      })
    );
  }
  const lit = getComputedStyle(document.documentElement).getPropertyValue('--key');
  fresh.forEach((r, i) => {
    const h = r.offsetHeight;
    r.animate([{ height: 0, opacity: 0, overflow: 'hidden' }, { height: `${h}px`, opacity: 1, overflow: 'hidden' }], {
      duration: 420,
      delay: i * 70,
      fill: 'backwards',
      easing: 'cubic-bezier(.2,.8,.2,1)',
    });
    r.animate(
      [{ backgroundColor: `color-mix(in srgb, ${lit} 34%, transparent)` }, { backgroundColor: 'transparent' }],
      { duration: 1500, delay: 260 + i * 70, fill: 'backwards', easing: 'ease-out' },
    );
  });
}
const night = matchMedia('(prefers-color-scheme: dark)');
/** Light or dark, for the page and everything in it. */
export function setDay() {
  const { theme } = state.prefs, dark = theme === 'system' ? night.matches : theme === 'dark';
  try {
    localStorage.theme = theme;
  } catch { /* It only saves a flash the next time. */ }
  document.documentElement.toggleAttribute('dark', dark);
  setPanelThemePref(theme);
  dressPanel();
  if (scene.page) camera();
}
night.addEventListener('change', () => {
  if (state.prefs.theme === 'system') setDay();
});
/** Put a look on the real panel, with the light that comes with it. */
export function wear(k) {
  if (k === scene.look) return;
  scene.look = k;
  const d = scene.sky?.disc();
  turn(
    d
      ? {
        getBoundingClientRect: () => ({ left: d[0] - d[2], top: d[1] - d[2] * 0.8, width: d[2] * 2, height: d[2] * 2 }),
      }
      : $('.moons'),
    dressPanel,
  );
  camera();
}

/* ---- what floats in space ---- */
/** The ticket they made, or null. */
export function makeTicket() {
  const kept = state.ticket, stop = TOUR.stops.find((x) => x.name === kept?.stop);
  if (!stop) return null;
  return createTicket({ stop, name: kept.name || '', when: new Date(kept.when) });
}

const OVER = {
  ai() {
    const { ais } = state, w = writer(), H = stage.clientHeight;
    if (!tokens) {
      over.replaceChildren();
      tokens = new Map();
    }
    for (const [id, t] of tokens) {
      if (!ais.some((a) => a.id === id)) {
        t.classList.add('gone');
        t.tabIndex = -1;
        setTimeout(() => {
          if (t.classList.contains('gone')) {
            t.remove();
            if (tokens?.get(id) === t) tokens.delete(id);
          }
        }, 600);
      }
    }
    const rest = ais.filter((a) => a !== w), wide = Math.min(150, (over.clientWidth - 60) / Math.max(1, rest.length));
    for (const a of ais) {
      let t = tokens.get(a.id);
      if (!t) {
        t = el(`<button type="button" class="tok"><span>${iconOf(a)}</span><p><b></b><small></small></p></button>`);
        tokens.set(a.id, t);
        over.append(t);
        t.onclick = () => t.letWrite?.();
      }
      const first = a === w,
        i = rest.indexOf(a),
        can = !first && (!a.bad || a.bad === 'used'),
        at = first ? ['50%', '39.5%', 0.3 * H] : [`calc(50% + ${(i - (rest.length - 1) / 2) * wide}px)`, '70%', 60];
      t.className = `tok${first ? ' first' : ''}${a.bad ? ' out' : ''}`;
      t.tabIndex = can ? 0 : -1;
      t.letWrite = can ? () => hooks.letWrite?.(a) : null;
      $('b', t).textContent = a.name;
      $('small', t).textContent = first ? '' : troubleOf(a) || 'Let it write';
      t.setAttribute('aria-label', first ? `${a.name} writes` : `Let ${a.name} write`);
      t.style.setProperty('--x', at[0]);
      t.style.setProperty('--y', at[1]);
      t.style.setProperty('--s', `${at[2]}px`);
    }
  },
  time() {
    const { count } = state.stats;
    tokens = null;
    ticket?.free();
    ticket = null;
    over.replaceChildren();
    if (!scene.holding) {
      if (scene.sky) lamps ||= createLamps(scene.sky, stage, count);
      const to = nextRound(count), left = to - count;
      say(
        !count ? `The first ${to} are waiting` : left ? `${left.toLocaleString()} more to ${to.toLocaleString()}` : '',
      );
      return;
    }
    say('');
    lamps?.free();
    lamps = null;
    ticket = makeTicket();
    if (!ticket) return;
    const box = el('<div class="tkbox"></div>');
    box.style.setProperty('--k', Math.min(1.15, (stage.clientHeight - 190) / 560));
    over.append(box);
    box.append(ticket.el);
    const t = ticket;
    requestAnimationFrame(() => {
      t.sunrise(1800);
      const { video, printed } = state.ticket;
      if (video?.title) t.print(video);
      // Made before the video was kept with it: the stub can still say that it was used.
      else if (printed) t.print({ title: 'Your first summary', note: 'Made with this ticket' });
    });
  },
  about() {
    tokens = null;
    const W = over.clientWidth,
      H = stage.clientHeight,
      up = H * 0.05,
      a = [W * 0.25, H * 0.45 - up],
      ends = { ai: [W * 0.76, H * 0.36 - up, -90, 'Words of the video'], wiki: [W * 0.7, H * 0.7 - up, 60, 'Names'] },
      w = writer();
    const path = (e) =>
        `M${a[0] + H * 0.13} ${a[1]} Q${(a[0] + e[0]) / 2} ${(a[1] + e[1]) / 2 + e[2]} ${e[0] - 46} ${e[1]}`,
      tok = (x, y, s, inner, name, k, note) => {
        const t = el(`<div class="tok" data-k="${k}"><span>${inner}</span><p><b></b></p></div>`);
        $('b', t).textContent = name;
        if (note) $('p', t).append(Object.assign(document.createElement('small'), { textContent: note }));
        for (const [p, v] of [['--x', x], ['--y', y], ['--s', s]]) t.style.setProperty(p, `${v}px`);
        return t;
      };
    const rest = state.ais.length - 1, nexts = w && rest > 0 ? `or the ${rest === 1 ? 'one' : rest} next in line` : '';
    delete over.dataset.pick;
    over.replaceChildren(
      el(
        `<svg class="arc" aria-hidden="true">${
          Object.entries(ends).map(([k, e], i) =>
            `<g data-k="${k}"><path id="p-${k}" d="${path(e)}"/>${
              [0, 1, 2].slice(i).map((n) =>
                `<circle r="${i ? 2 : 3}"><animateMotion dur="${i ? 5 : 3.6}s" begin="${
                  -n * 1.2
                }s" repeatCount="indefinite" path="${
                  path(e)
                }" calcMode="spline" keyPoints="0;1" keyTimes="0;1" keySplines=".4 0 .3 1"/></circle>`
              ).join('')
            }<text dy="-12"><textPath href="#p-${k}" startOffset="50%" text-anchor="middle">${
              e[3]
            }</textPath></text></g>`
          ).join('')
        }</svg>`,
      ),
      tok(a[0], a[1], H * 0.24, '', 'This browser', 'none'),
      tok(ends.ai[0], ends.ai[1], 76, w ? iconOf(w) : '', w ? w.name : 'Your AI', 'ai', nexts),
      tok(ends.wiki[0], ends.wiki[1], 52, '<i class="wiki">W</i>', 'Wikipedia', 'wiki'),
    );
  },
};
const SHOTS = { summary: 'open', asides: 'beside', ai: 'space', time: 'space', about: 'space' };
/** Turn to a page: the camera goes there. */
export function enter(to) {
  if (to === scene.page) return;
  if (scene.page === 'asides') quiet();
  if (scene.page === 'time') {
    lamps?.free();
    lamps = null;
    ticket?.free();
    ticket = null;
    say('');
  }
  scene.page = to;
  beat = 0;
  camera(SHOTS[to]);
  drawOver();
  if (to === 'asides') setTimeout(playBeat, 700);
}
/** What floats over the scene on this page, drawn again after something changed. */
export const drawOver = () => OVER[scene.page]?.();
export const theTicket = () => ticket;
/** The lights belong to a count, so a new count needs new ones. */
export function recount() {
  lamps?.free();
  lamps = null;
  drawOver();
}
/** A small flare on the Moon's rim when another AI takes over. */
export function pulse() {
  if (scene.page !== 'ai') return;
  scene.sky?.to({ dia: 1 });
  setTimeout(() => scene.page === 'ai' && scene.sky?.to({ dia: 0.2 }), 450);
}

let toastTimer, toastOver = null;
/** Say something for a moment. With `undo`, long enough to take it back; `then` runs if nobody does. */
export function toast(text, undo, then) {
  const t = $('#toast');
  toastOver?.();
  toastOver = then
    ? () => {
      toastOver = null;
      then();
    }
    : null;
  t.textContent = text;
  const close = () => {
    t.classList.remove('show');
    toastOver?.();
  };
  if (undo) {
    const b = el('<button type="button">Undo</button>');
    b.onclick = () => {
      toastOver = null;
      undo();
      close();
    };
    t.append(b);
  }
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(close, undo ? 7000 : 3200);
}
addEventListener('pagehide', () => toastOver?.());

/** Set the scene. `on.letWrite(ai)` and `on.changed(pref)` are what can be done from inside it. */
export async function setStage(on) {
  hooks = on;
  scene.look = state.prefs.skin;
  // Glow and Marker take their color from the video. This one's is known, and nothing is fetched for it.
  globalThis.readVideoColor = async () => ({ hue: 232, second: 268, strength: 0.85 });
  setPanelSkinPref(scene.look);
  setPanelThemePref(state.prefs.theme);
  injectSidebar($('#secondary'));
  for (let i = 0; i < 80 && !$('.yt-timestamps-container'); i++) await wkWait(25);
  turn = createTurn({ panel: $('.yt-timestamps-container') });
  // Without WebGL there is no Moon, and everything else still works.
  try {
    scene.sky = createSky(stage, TOUR.stops, { calm: wkCalm });
  } catch (err) {
    console.warn('No Moon here:', err?.message);
  }
  const { sky } = scene;
  if (sky) {
    sky.rates = { x: 3.4, y: 3.4, z: 3.4 };
    sky.ready.then(() => {
      document.body.classList.add('lit');
      stage.classList.add('lit');
    });
  }
  setDay();
  drawPanel();
  relight();
  let wide = stage.clientWidth, tall = stage.clientHeight;
  new ResizeObserver(() => {
    if (stage.clientWidth === wide && stage.clientHeight === tall) return;
    wide = stage.clientWidth;
    tall = stage.clientHeight;
    hooks.resized?.();
    camera(scene.shot, true);
    drawOver();
  }).observe(stage);
}
