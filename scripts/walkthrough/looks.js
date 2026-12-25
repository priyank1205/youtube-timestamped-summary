// Choosing a look. One Moon, one name, six small moons. Each look is a light: it falls on the big
// Moon first and crosses from there to the real panel, which is the only preview there needs to be.
// key is the Sun's color, fill what reaches the dark side, sun how far round it stands.
const LOOK_LIGHTS = {
  quiet: { note: 'Calm, with a touch of red.', key: [1, 0.96, 0.93], fill: [0.3, 0.016, 0.03], sun: 98, lift: 0.3 },
  glow: { note: 'Takes its colors from the video.', key: [0.3, 0.78, 1], fill: [0.34, 0.26, 1], sun: 104, lift: 0.5 },
  ink: { note: 'Black, white and big type.', key: [1.25, 1.25, 1.25], fill: [0, 0, 0], sun: 88, lift: 0.05 },
  studio: { note: 'Warm dials on dark metal.', key: [1.25, 0.5, 0.16], fill: [0.2, 0.25, 0.34], sun: 62, lift: 0.12 },
  cards: {
    note: 'Every chapter on its own card.',
    key: [0.92, 0.94, 0.98],
    fill: [0.2, 0.21, 0.24],
    sun: 138,
    lift: 0.4,
  },
  marker: {
    note: 'Highlighted with a pen to suit the video.',
    key: [0.62, 0.84, 1.12],
    fill: [0.05, 0.09, 0.15],
    sun: 122,
    lift: 0.7,
  },
};

function createLooks({ looks, picked, sky, calm, wear, onShow }) {
  const f = wkEl(
      '<div class="wk-pick"><span class="wk-lead">Pick a look</span><div class="wk-called"><h2></h2><p></p></div><div class="wk-moons" role="radiogroup" aria-label="Look"></div></div>',
    ),
    row = f.querySelector('.wk-moons'),
    called = f.querySelector('.wk-called');
  let shown = '', timer = 0, chosen = false, moved = performance.now();
  const say = (name, note, first) => {
    const next = wkEl('<div class="wk-called"><h2></h2><p></p></div>'), old = f.querySelector('.wk-called:not(.gone)');
    next.firstElementChild.textContent = name;
    next.lastElementChild.textContent = note;
    if (first) {
      old.replaceWith(next);
      return;
    }
    old.classList.add('gone');
    old.after(next);
    wkMove(old, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-8px)' }], { duration: 160 });
    setTimeout(() => old.remove(), 160);
    wkMove(next, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], {
      duration: 480,
      delay: 110,
    });
  };
  const light = (key, snap) => {
    const l = LOOK_LIGHTS[key];
    sky?.to({
      kr: l.key[0],
      kg: l.key[1],
      kb: l.key[2],
      fr: l.fill[0],
      fg: l.fill[1],
      fb: l.fill[2],
      sun: l.sun,
      lift: l.lift,
    }, snap);
  };
  const show = (key, first) => {
    if (key === shown || (!first && !f.isConnected)) return;
    shown = key;
    const [, name] = looks.find((l) => l[0] === key);
    say(name, LOOK_LIGHTS[key].note, first);
    row.querySelectorAll('button').forEach((b) => {
      const on = b.dataset.k === key;
      b.setAttribute('aria-checked', on);
      b.tabIndex = on ? 0 : -1;
    });
    light(key);
    if (!first) {
      wear(
        key,
        sky
          ? {
            getBoundingClientRect: () => {
              const [x, y, r] = sky.disc();
              return { left: x - r, top: y - r * 0.8, width: r * 2, height: r * 2 };
            },
          }
          : row,
      );
    }
    onShow(name, key, first);
  };
  const soon = (key, ms) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      chosen = true;
      show(key);
    }, ms);
  };
  looks.forEach(([key, name]) => {
    const b = wkEl(`<button type="button" role="radio" data-k="${key}"><i></i></button>`), l = LOOK_LIGHTS[key];
    b.setAttribute('aria-label', `${name}. ${l.note}`);
    if (sky) b.firstElementChild.style.backgroundImage = `url(${sky.small(l)})`;
    b.onpointerenter = (e) => {
      if (e.pointerType !== 'touch') soon(key, 90);
    };
    b.onpointerleave = () => clearTimeout(timer);
    b.onclick = () => soon(key, 0);
    row.append(b);
  });
  row.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    const all = [...row.children], n = all[(all.findIndex((b) => b.dataset.k === shown) + d + all.length) % all.length];
    chosen = true;
    show(n.dataset.k);
    n.focus();
  });
  show(picked, true);
  // Nobody pointing: the looks show themselves, one after another, until someone does.
  const still = () => {
    moved = performance.now();
  };
  addEventListener('pointermove', still, { passive: true });
  addEventListener('keydown', still, true);
  let last = performance.now() + 1200;
  const tour = setInterval(() => {
      if (last && !f.isConnected && performance.now() - last > 6000) return stop();
      if (chosen || calm || !f.isConnected || document.hidden || document.querySelector('.wk-btn:hover')) return;
      const t = performance.now();
      if (t - moved < 1600 || t - last < 3200) return;
      last = t;
      const i = looks.findIndex((l) => l[0] === shown);
      show(looks[(i + 1) % looks.length][0]);
    }, 200),
    stop = () => {
      clearInterval(tour);
      clearTimeout(timer);
      removeEventListener('pointermove', still);
      removeEventListener('keydown', still, true);
    };
  return Object.assign(f, { stop });
}
