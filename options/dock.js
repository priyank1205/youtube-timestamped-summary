// options/dock.js
//
// The dock: five small objects, lit by the look you picked. Each says what its page is set to, so most
// questions are answered without opening anything. The card the pages come up on is here too.

import { LEVELS, LOOKS, PLACES } from './choices.js';
import { state, writer } from './state.js';
import { $, closeMenu, el, iconOf, troubleOf } from './shared.js';
import { enter, scene } from './stage.js';
import { hang, roll } from './controls.js';
import { PAGE } from './pages.js';
import { aiPage, leaveStep } from './your-ai.js';

const PAGES = [['summary', 'Summary'], ['asides', 'Asides'], ['ai', 'Your AI'], ['time', 'Your stats'], [
  'about',
  'About',
]];
export const isPage = (p) => PAGES.some((x) => x[0] === p);
const box = $('#nav'), side = $('#side'), at = (p) => PAGES.findIndex((x) => x[0] === p);
const PLUS =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
const OBJECT = {
  summary: '<i></i>',
  asides: '<i><u></u></i>',
  ai: '<i></i><b></b>',
  time:
    '<i><svg viewBox="0 0 24 24"><circle cx="8.2" cy="7.4" r="1.02"/><circle cx="10.6" cy="9" r="0.65"/><circle cx="7.2" cy="10.2" r="0.54"/><circle cx="11.6" cy="6.2" r="0.50"/><circle cx="13" cy="13.6" r="1.19"/><circle cx="15.4" cy="12.2" r="0.68"/><circle cx="11.2" cy="15.6" r="0.65"/><circle cx="14.9" cy="16.2" r="0.54"/><circle cx="16.9" cy="14.6" r="0.50"/><circle cx="9.6" cy="17.9" r="0.51"/><circle cx="6.1" cy="14.4" r="0.50"/></svg></i>',
  about: '<i><s></s><s></s><s></s></i>',
};
// One that only needs waiting for is no reason for a dot.
const stuck = () => state.ais.find((a) => a.bad && a.bad !== 'used');
const nameIn = (list, value) => list.find(([key]) => key === value)[1];
const VALUE = {
  summary: () => `${nameIn(LOOKS, state.prefs.skin)}, ${nameIn(LEVELS, state.prefs.level)}`,
  asides: () => (state.prefs.asides ? nameIn(PLACES, state.prefs.place) : 'Off'),
  ai:
    () => (stuck()
      ? `${stuck().name}: ${troubleOf(stuck()).toLowerCase()}`
      : writer()
      ? `${writer().name} writes`
      : 'Nobody yet'),
  time: () => {
    const { count } = state.stats;
    return count ? `${count.toLocaleString()} ${count === 1 ? 'summary' : 'summaries'}` : 'No summaries yet';
  },
  about: () => 'What leaves here',
};
const items = {};
export function buildDock() {
  box.append(el('<i class="pill" aria-hidden="true"></i>'));
  PAGES.forEach(([p, n], i) => {
    const b = el(
      `<button type="button" data-p="${p}"><span class="ob ob-${p === 'time' ? 'stats' : p}" aria-hidden="true">${
        OBJECT[p]
      }</span><span class="nm"><b>${n}</b></span><span class="tip"></span></button>`,
    );
    b.style.setProperty('--i', i);
    b.onclick = () => go(p);
    items[p] = b;
    box.append(b);
  });
  // 1 to 5 go straight there, and the arrow keys walk along.
  box.addEventListener('keydown', (e) => {
    const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const p = PAGES[(at(scene.page) + d + 5) % 5][0];
    items[p].focus();
    go(p);
  });
  addEventListener('keydown', (e) => {
    if (
      e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA)$/.test(e.target.tagName) || e.target.closest?.('.menu')
    ) return;
    const p = PAGES[+e.key - 1]?.[0];
    if (p) go(p);
  });
  liveDock(true);
  magnify();
  setTimeout(() => box.classList.add('in'), 60);
}
// What each page is set to shows on the way there. A value that changes rolls over, and its object answers.
export function liveDock(first = false) {
  for (const [p, n] of PAGES) {
    const b = items[p], v = VALUE[p](), ob = $('.ob', b), changed = roll($('.tip', b), v, first);
    b.setAttribute('aria-label', `${n}: ${v}`);
    if (changed && !first && !wkCalm) {
      ob.animate([{ scale: 1 }, { scale: 1.16, offset: 0.35 }, { scale: 1 }], {
        duration: 520,
        easing: 'cubic-bezier(.3,.7,.3,1)',
      });
    }
    if (p === 'summary') {
      $('i', ob).className = 'moon';
      hang($('i', ob), state.prefs.skin);
    }
    if (p === 'asides') ob.classList.toggle('off', !state.prefs.asides);
    if (p === 'ai') {
      const w = writer(), h = w ? iconOf(w) : PLUS, m = $('b', ob);
      ob.classList.toggle('off', !w);
      if (m.dataset.h !== h) {
        m.dataset.h = h;
        m.innerHTML = h;
      }
      b.classList.toggle('needs', !w || !!stuck());
    }
  }
  markDock();
}
function markDock() {
  for (const p in items) {
    if (p === scene.page) items[p].setAttribute('aria-current', 'page');
    else items[p].removeAttribute('aria-current');
  }
}
/* The dock: things near the pointer grow and push their neighbours aside, on springs. */
function magnify() {
  const list = Object.values(items),
    pill = $('.pill', box),
    s = list.map(() => ({ v: 1, d: 0 })),
    bar = { x: 0, dx: 0, w: 0, dw: 0 };
  let px = null, going = false, last = 0;
  const REST = 80,
    GROW = 0.42,
    REACH = 150,
    spring = (o, k, d, to, stiff, damp, dt) => {
      o[d] += ((to - o[k]) * stiff - o[d] * damp) * dt;
      o[k] += o[d] * dt;
      return Math.abs(to - o[k]) + Math.abs(o[d]) * 0.02;
    };
  const lay = () => {
    let x = 0;
    list.forEach((b, i) => {
      const w = REST + (s[i].v - 1) * 52;
      b.style.width = `${w}px`;
      b.style.setProperty('--m', s[i].v.toFixed(4));
      if (b.hasAttribute('aria-current')) [bar.tx, bar.tw] = [x, w];
      x += w;
    });
  };
  const step = (t) => {
    const dt = Math.min(0.02, (t - last) / 1000 || 0.016) / 2;
    last = t;
    let rest = 0;
    const r = box.getBoundingClientRect(), mid = r.left + r.width / 2;
    for (let n = 0; n < 2; n++) {
      list.forEach((_, i) => {
        const c = mid + (i - 2) * REST,
          d = px == null ? REACH : Math.min(REACH, Math.abs(px - c)),
          to = wkCalm ? 1 : 1 + GROW * (0.5 + 0.5 * Math.cos(Math.PI * d / REACH));
        rest += spring(s[i], 'v', 'd', to, 420, 34, dt);
      });
      lay();
      if (bar.tw) {
        if (!bar.w || wkCalm) {
          bar.x = bar.tx;
          bar.w = bar.tw;
        }
        rest += (spring(bar, 'x', 'dx', bar.tx, 300, 27, dt) + spring(bar, 'w', 'dw', bar.tw, 420, 34, dt)) / 60;
      }
    }
    pill.style.transform = `translateX(${bar.x}px)`;
    pill.style.width = `${bar.w}px`;
    if (rest > 0.004 || px != null) requestAnimationFrame(step);
    else going = false;
  };
  const wake = () => {
    if (!going) {
      going = true;
      last = performance.now();
      requestAnimationFrame(step);
    }
  };
  box.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      px = e.clientX;
      wake();
    }
  });
  box.addEventListener('pointerleave', () => {
    px = null;
    wake();
  });
  new MutationObserver(wake).observe(box, { subtree: true, attributeFilter: ['aria-current'] });
  wake();
}

/* ---- the card ---- */
const partsOf = (p) => (p === 'ai' ? aiPage() : PAGE[p]());
function section(p, still) {
  const s = el(`<section class="pg${still ? ' still' : ''}" data-pg="${p}"></section>`), parts = partsOf(p);
  parts.forEach((n, i) => n.style.setProperty('--i', i));
  s.append(...parts);
  return s;
}
/** Draw a page again after something on it changed. What had the focus keeps it. */
export function redraw(p, moved = false) {
  const old = $(`.pg[data-pg=${p}]`, side);
  if (!old) return;
  const had = old.contains(document.activeElement) ? document.activeElement : null,
    id = had?.closest('.ai')?.dataset.id,
    cls = had?.classList[0],
    add = had?.dataset.add,
    fresh = section(p, !moved);
  old.replaceWith(fresh);
  const row = id && [...fresh.querySelectorAll('.ai')].find((x) => x.dataset.id === id);
  if (row) (row.querySelector(`.${cls}`) || row.querySelector('.val'))?.focus({ preventScroll: true });
  else if (add) fresh.querySelector(`[data-add=${add}]`)?.focus({ preventScroll: true });
  // A new step on the card: the keyboard starts at its top.
  else if (moved && had) {
    fresh.querySelector('input:not([disabled]), button:not([disabled])')?.focus({ preventScroll: true });
  }
}
/** Go to a page. It comes in from the side you are heading for. */
export function go(p) {
  closeMenu();
  leaveStep();
  const { page } = scene;
  if (p !== page) scene.holding = false;
  const s = section(p), d = Math.sign(at(p) - at(page || p)), h = side.offsetHeight;
  s.style.setProperty('--dx', `${(d || 1) * 18}px`);
  side.replaceChildren(s);
  side.scrollTop = 0;
  fit(h);
  enter(p);
  markDock();
  if (location.hash !== `#${p}`) history.replaceState(null, '', `#${p}`);
}
// The card is as tall as what is on it, and changes size smoothly.
function fit(from) {
  side.style.height = 'auto';
  const to = side.offsetHeight;
  if (from && !wkCalm && from !== to) {
    side.animate([{ height: `${from}px` }, { height: `${to}px` }], {
      duration: 480,
      easing: 'cubic-bezier(.3,.8,.2,1)',
    });
  }
}
/** Something on the card comes or goes, and the card changes size around it. */
export const resize = (fn) => {
  const h = side.offsetHeight;
  fn();
  fit(h);
};
