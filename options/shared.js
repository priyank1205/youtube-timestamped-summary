// options/shared.js
//
// What the settings page and the toolbar popup both use. It touches nothing on the page it is loaded into,
// so either can have it.

import { densityFor } from '../scripts/constants.js';
import { LEVELS } from './choices.js';

export const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
// For markup written here. Anything typed, saved or sent by an AI goes in as text.
export const el = (html) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---- the light ---- */
// By day each look has a sky of its own, from the top of the window to the bottom.
export const SKIES = {
  quiet: ['#94a7c0', '#edd0cc'],
  glow: ['#68a3e0', '#cbcff8'],
  ink: ['#a3a8b0', '#e2e3e6'],
  studio: ['#879dba', '#f5bf90'],
  cards: ['#94a3b8', '#d8dfe8'],
  marker: ['#76a6dc', '#cfe3f6'],
};
// The same skies, deeper, for the small Moons you pick from.
export const DEEP = {
  quiet: ['#7f8fa9', '#e58f88'],
  glow: ['#2a8ae2', '#8d84f4'],
  ink: ['#26282e', '#7f838b'],
  studio: ['#5674a2', '#f3963f'],
  cards: ['#8391a6', '#bcc6d2'],
  marker: ['#4289da', '#8fc4f5'],
  plain: ['#8391a6', '#bcc6d2'],
};
export const isDay = () => !document.documentElement.hasAttribute('dark');

/* ---- the AIs ---- */
// The AIs, drawn from the registry's icons. A server of your own gets the same plain one.
export const SERVER =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="7" rx="2.200"/><rect x="4" y="13" width="16" height="7" rx="2.200"/><path d="M7.500 7.500h.01M7.500 16.500h.01"/></svg>';
export const iconOf = (a) => a?.icon || SERVER;
/** What is wrong with an AI, in a word or two. */
export const troubleOf = (a) =>
  ({
    used: a.until ? `Used up. Back ${clockOf(a.until)}` : 'Used up',
    out: 'Signed out',
    key: 'Needs a new key',
    helper: 'App not found',
    blocked: 'Not allowed yet',
    plan: 'Not part of this plan',
    silent: 'Not answering',
  })[a.bad] || '';
/** "6 PM", "tomorrow, 6 PM" or "3 March". */
export function clockOf(time, now = Date.now()) {
  const d = new Date(time),
    days = Math.round((new Date(time).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86400000),
    // "6 PM" reads fine on its own; "18" doesn't.
    { hour12 } = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions(),
    minute = d.getMinutes() || !hour12 ? { minute: '2-digit' } : {},
    clock = d.toLocaleTimeString(undefined, { hour: 'numeric', ...minute });
  return days <= 0
    ? clock
    : days === 1
    ? `tomorrow, ${clock}`
    : days < 7
    ? `${d.toLocaleDateString(undefined, { weekday: 'long' })}, ${clock}`
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
}

/* ---- controls ---- */
export const move = (f, pick = '[role=radio]') =>
  f.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d || e.altKey) return;
    e.preventDefault();
    const all = $$(pick, f), n = all[(all.indexOf(document.activeElement) + d + all.length) % all.length];
    n.focus();
    n.click();
  });
export const mark = (f, on) =>
  $$('[role=radio]', f).forEach((b) => {
    const v = b.dataset.v === on;
    b.setAttribute('aria-checked', v);
    b.tabIndex = v ? 0 : -1;
  });
export function sw(label, value, on) {
  const b = el(
    `<button type="button" class="sw" role="switch" aria-label="${label}" aria-checked="${value}"></button>`,
  );
  b.onclick = () => {
    const v = b.getAttribute('aria-checked') !== 'true';
    b.setAttribute('aria-checked', v);
    on(v);
  };
  return b;
}

// Detail has three answers, so it shows all three: how many points an hour of video gives you. A piece of
// glass in the look's own light sits over yours. Press one, drag the glass, or use the arrow keys.
export function amount(value, on) {
  const f = el('<div class="dial" role="radiogroup" aria-label="Detail"><i aria-hidden="true"></i></div>'),
    at = () => LEVELS.findIndex((l) => l[0] === value),
    s = { x: at(), v: 0, w: 0, wv: 0 };
  let to = at(), held = false, from = null, going = false, last = 0;
  const lay = () => {
    f.style.setProperty('--x', s.x.toFixed(4));
    f.style.setProperty('--wide', s.w.toFixed(4));
  };
  // The glass runs on a spring, and stretches a little the faster it goes.
  const step = (t) => {
    const dt = Math.min(0.02, (t - last) / 1000 || 0.016) / 2;
    last = t;
    if (calm) {
      s.x = to;
      s.v = s.w = 0;
    } else {for (let n = 0; n < 2; n++) {
        s.v += ((to - s.x) * (held ? 900 : 340) - s.v * (held ? 52 : 28)) * dt;
        s.x += s.v * dt;
        s.wv += ((Math.min(0.2, Math.abs(s.v) * 0.028) - s.w) * 500 - s.wv * 36) * dt;
        s.w += s.wv * dt;
      }}
    lay();
    if (held || Math.abs(to - s.x) + Math.abs(s.v) * 0.02 + Math.abs(s.w) > 0.002) requestAnimationFrame(step);
    else {
      s.x = to;
      s.w = 0;
      lay();
      going = false;
    }
  };
  const wake = () => {
    if (!going) {
      going = true;
      last = performance.now();
      requestAnimationFrame(step);
    }
  };
  const set = (i) => {
    if (!held) to = i;
    wake();
    if (LEVELS[i][0] === value) return;
    value = LEVELS[i][0];
    mark(f, value);
    on(value);
  };
  LEVELS.forEach(([k, n], i) => {
    const c = densityFor(k, 60).target,
      b = el(
        `<button type="button" role="radio" data-v="${k}" aria-label="${n}, about ${c} points an hour"><b>${c}</b><span>${n}</span></button>`,
      );
    b.onclick = () => set(i);
    f.append(b);
  });
  const spot = (e) => {
    const r = f.getBoundingClientRect();
    return (e.clientX - r.left - 4) / (r.width - 8) * 3 - 0.5;
  };
  f.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    from = { x: e.clientX, by: s.x - spot(e) };
    f.classList.add('press');
  });
  f.addEventListener('pointermove', (e) => {
    if (!from) return;
    if (!held && Math.abs(e.clientX - from.x) > 4 && Math.abs(from.by) < 0.6) {
      held = true;
      f.setPointerCapture(e.pointerId);
      f.classList.add('held');
    }
    if (!held) return;
    const p = spot(e) + from.by, over = p < 0 ? p : p > 2 ? p - 2 : 0;
    to = Math.max(0, Math.min(2, p)) + Math.sign(over) * (1 - Math.exp(-Math.abs(over) * 2)) * 0.05;
    wake();
    set(Math.round(Math.max(0, Math.min(2, p))));
  });
  const end = () => {
    f.classList.remove('press', 'held');
    from = null;
    if (held) {
      held = false;
      to = at();
      wake();
    }
  };
  f.addEventListener('pointerup', end);
  f.addEventListener('pointercancel', end);
  f.addEventListener('pointerleave', () => {
    if (!held) end();
  });
  move(f);
  mark(f, value);
  lay();
  return f;
}

/* A small menu that opens under what you pressed. Items: [label, action, ticked], or null for a line. */
let menuOf = null, typed = '', typedAt = 0;
export function closeMenu(back) {
  if (!menuOf) return;
  menuOf.btn.setAttribute('aria-expanded', false);
  menuOf.box.remove();
  const b = menuOf.btn;
  menuOf = null;
  if (back) b.focus();
}
export function openMenu(btn, items) {
  if (menuOf?.btn === btn) return closeMenu(true);
  closeMenu();
  const box = el('<div class="menu" role="menu"></div>');
  let list = el('<div></div>');
  box.append(list);
  for (const it of items) {
    if (!it) {
      list.after(el('<hr>'));
      list = el('<div></div>');
      box.append(list);
      continue;
    }
    const b = el(
      `<button type="button" role="${it[2] == null ? 'menuitem' : 'menuitemradio'}"${
        it[2] == null ? '' : ` aria-checked="${it[2]}"`
      }><i></i><span></span></button>`,
    );
    $('span', b).textContent = it[0];
    b.onclick = () => {
      closeMenu(true);
      it[1]();
    };
    list.append(b);
  }
  document.body.append(box);
  const r = btn.getBoundingClientRect(), h = box.offsetHeight, up = r.bottom + h + 12 > innerHeight;
  box.style.left = `${Math.max(12, Math.min(innerWidth - box.offsetWidth - 12, r.right - box.offsetWidth))}px`;
  box.style.top = `${up ? r.top - h - 6 : r.bottom + 6}px`;
  box.style.transformOrigin = up ? '100% 100%' : '100% 0';
  btn.setAttribute('aria-expanded', true);
  menuOf = { btn, box };
  const first = $('[aria-checked=true]', box) || $('button', box);
  first.scrollIntoView({ block: 'nearest' });
  first.focus({ preventScroll: true });
  box.onkeydown = (e) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      closeMenu(true);
    }
  };
  box.addEventListener('keydown', (e) => {
    const all = $$('button', box), at = all.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (d) {
      e.preventDefault();
      all[(at + d + all.length) % all.length].focus();
      return;
    }
    if (e.key.length > 1 || e.key === ' ' || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    const t = performance.now();
    typed = (t - typedAt < 700 ? typed : '') + e.key.toLowerCase();
    typedAt = t;
    [...all.slice(at + (typed.length === 1)), ...all].find((b) => b.textContent.toLowerCase().includes(typed))?.focus();
  }, true);
}
document.addEventListener('pointerdown', (e) => {
  if (menuOf && !menuOf.box.contains(e.target) && !menuOf.btn.contains(e.target)) closeMenu();
}, true);
addEventListener('scroll', (e) => {
  if (!menuOf?.box.contains(e.target)) closeMenu();
}, true);
