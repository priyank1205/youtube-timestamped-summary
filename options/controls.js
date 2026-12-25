// options/controls.js
//
// The controls. Each is chosen for what it sets: an amount slides, a place is pointed at on a map, a
// ranking is put in order, something you see is picked by sight, and on or off is a switch.

import { state } from './state.js';
import { $, $$, DEEP, el, mark, move } from './shared.js';
import { scene } from './stage.js';

// A setting: its name, what it is set to, and the control. `now` rolls to a new value, `say` changes the line under it.
export function row(name, now, ...parts) {
  const r = el('<div class="row"><header><b></b></header></div>'), h = $('header', r);
  $('b', h).textContent = name;
  let v, s;
  if (now != null) {
    v = el('<span class="now"></span>');
    roll(v, now, true);
    h.append(v);
  }
  for (const p of parts) p.matches('.sw, .icons, .seg') ? h.append(p) : r.append(p);
  r.now = (t) => roll(v, t);
  r.say = (t) => {
    if (!s) {
      s = el('<small></small>');
      h.isConnected || h.parentNode
        ? (parts.some((p) => !p.matches('.sw, .icons, .seg')) ? r.append(s) : h.after(s))
        : r.append(s);
    }
    s.textContent = t;
  };
  return r;
}
export function seg(label, opts, value, on) {
  const f = el(`<div class="seg" role="radiogroup" aria-label="${label}"><i></i></div>`),
    put = (v) => {
      mark(f, v);
      const b = $(`[data-v=${v}]`, f);
      if (!b.offsetWidth) return;
      f.style.setProperty('--x', `${b.offsetLeft}px`);
      f.style.setProperty('--w', `${b.offsetWidth}px`);
    };
  for (const [v, n] of opts) {
    const b = el(`<button type="button" role="radio" data-v="${v}">${n}</button>`);
    b.onclick = () => {
      put(v);
      on(v);
    };
    f.append(b);
  }
  move(f);
  mark(f, value);
  new ResizeObserver(() => put($('[aria-checked=true]', f).dataset.v)).observe(f);
  return f;
}

// Light or dark: three things everyone knows by their picture.
export const SUNS = {
  system: [
    'Follow YouTube',
    '<circle cx="12" cy="12" r="7.5"/><path d="M12 4.5a7.5 7.5 0 0 1 0 15z" fill="currentColor"/>',
  ],
  light: [
    'Always light',
    '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  ],
  dark: ['Always dark', '<path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z"/>'],
};
export function icons(label, set, value, on) {
  const f = el(`<div class="icons" role="radiogroup" aria-label="${label}" style="--n:3"><i></i></div>`),
    put = (v) => {
      f.style.setProperty('--at', Object.keys(set).indexOf(v));
      mark(f, v);
    };
  for (const [v, [n, d]] of Object.entries(set)) {
    const b = el(
      `<button type="button" role="radio" data-v="${v}" aria-label="${n}" title="${n}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg></button>`,
    );
    b.onclick = () => {
      put(v);
      on(v);
    };
    f.append(b);
  }
  move(f);
  put(value);
  return f;
}

// Where asides come up is a place, so you point at it: a small video and a small panel. One is always on.
export function places(on) {
  const f = el(
    '<div class="scene" role="group" aria-label="Where asides may come up"><button type="button" data-w="video"><span class="v"><i class="orb"></i><u><b>LOLA</b><em>The laser on NASA’s Moon orbiter. It measures height.</em></u></span><strong>On the video</strong></button><button type="button" data-w="panel"><span class="p"><s></s><s></s><u></u><s></s><s></s></span><strong>In the panel</strong></button></div>',
  );
  const { skin, style, place } = state.prefs;
  whenMoon(skin, () => {
    $('.orb', f).style.backgroundImage = `url(${smallMoon(skin)})`;
  });
  f.dataset.style = style;
  const has = { video: place !== 'panel', panel: place !== 'video' },
    draw = () => $$('button', f).forEach((b) => b.setAttribute('aria-pressed', has[b.dataset.w]));
  $$('button', f).forEach((b) => {
    b.onclick = () => {
      const w = b.dataset.w, o = w === 'video' ? 'panel' : 'video';
      has[w] = !has[w];
      if (!has[w] && !has[o]) has[o] = true;
      draw();
      on(has.video && has.panel ? 'adaptive' : has.video ? 'video' : 'panel');
    };
  });
  draw();
  return f;
}

/* A ranking is put in order by hand: by the grip, or Alt and an arrow key. */
export function sortable(list, done) {
  const rows = () => $$('.ai', list),
    slide = (fn) => {
      const was = new Map(rows().map((r) => [r, r.offsetTop]));
      fn();
      rows().forEach((r) => {
        const d = was.get(r) - r.offsetTop;
        if (d && !r.classList.contains('held') && !wkCalm) {
          r.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], {
            duration: 320,
            easing: 'cubic-bezier(.2,.8,.2,1)',
          });
        }
      });
    };
  list.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.grip');
    if (!grip) return;
    e.preventDefault();
    const r = grip.closest('.ai');
    let y0 = e.clientY;
    r.classList.add('held');
    grip.setPointerCapture(e.pointerId);
    const go = (m) => {
      let d = m.clientY - y0;
      const all = rows(), i = all.indexOf(r), o = d > 0 ? all[i + 1] : all[i - 1];
      if (o && Math.abs(d) > o.offsetHeight / 2) {
        const top = r.offsetTop;
        slide(() => (d > 0 ? o.after(r) : o.before(r)));
        const by = r.offsetTop - top;
        y0 += by;
        d -= by;
      }
      r.style.transform = `translateY(${d}px)`;
    };
    const end = () => {
      grip.removeEventListener('pointermove', go);
      r.classList.remove('held');
      r.animate([{ transform: r.style.transform || 'none' }, { transform: 'none' }], {
        duration: 260,
        easing: 'cubic-bezier(.2,.8,.2,1)',
      });
      r.style.transform = '';
      done(rows().map((x) => x.dataset.id));
    };
    grip.addEventListener('pointermove', go);
    grip.addEventListener('pointerup', end, { once: true });
    grip.addEventListener('pointercancel', end, { once: true });
  });
  list.addEventListener('keydown', (e) => {
    const d = { ArrowUp: -1, ArrowDown: 1 }[e.key], r = e.target.closest('.ai');
    if (!d || !e.altKey || !r) return;
    e.preventDefault();
    const all = rows(), o = all[all.indexOf(r) + d];
    if (!o) return;
    const f = document.activeElement;
    slide(() => (d > 0 ? o.after(r) : o.before(r)));
    f.focus();
    done(rows().map((x) => x.dataset.id));
  });
}

/* The small Moons you pick from. They are drawn by the big one, and kept from last time so they are there at once. */
const KEPT = 'moons3';
let made = {};
try {
  made = JSON.parse(localStorage[KEPT] || '{}');
} catch { /* Drawn again, then. */ }
export const whenMoon = (k, fn) => (made[`${k}day`] ? fn() : scene.sky?.ready.then(fn));
export function smallMoon(k, day = '') {
  const id = k + day;
  if (!made[id]) {
    made[id] = scene.sky.small(
      k === 'plain' ? { key: [1, 0.985, 0.96], fill: [0, 0, 0], sun: 118, lift: 0.4 } : LOOK_LIGHTS[k],
      day ? 1 : 0,
    );
    try {
      localStorage[KEPT] = JSON.stringify(made);
    } catch { /* No room: they are drawn each time. */ }
  }
  return made[id];
}
/** A small Moon by night and by day. The page's own light picks which one shows. */
export const hang = (n, k) =>
  whenMoon(k, () => {
    n.style.setProperty('--night', `url(${smallMoon(k)})`);
    n.style.setProperty('--noon', `url(${smallMoon(k, 'day')})`);
    const [a, b] = DEEP[k];
    n.style.setProperty('--s1', a);
    n.style.setProperty('--s2', b);
  });

/** A value that changes rolls over. Says whether it did. */
export function roll(s, text, first) {
  if (s.dataset.t === text) return false;
  const old = s.firstElementChild;
  s.dataset.t = text;
  const n = el('<span></span>');
  n.textContent = text;
  s.append(n);
  if (first || wkCalm || !old) old?.remove();
  else {
    old.className = 'old';
    old.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-70%)' }], {
      duration: 260,
      easing: 'ease-in',
      fill: 'forwards',
    }).onfinish = () => old.remove();
    n.animate([{ opacity: 0, transform: 'translateY(70%)' }, { opacity: 1, transform: 'none' }], {
      duration: 420,
      delay: 90,
      fill: 'backwards',
      easing: 'cubic-bezier(.2,.8,.2,1)',
    });
  }
  return true;
}
