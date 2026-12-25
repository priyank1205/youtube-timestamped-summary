// One look turning into the next. There is no line: light leaves the card you picked, reaches the
// panel as a soft curved front, and what it touches answers. The old look slips into shadow, the
// new one comes up bright right behind it and settles, and the rim catches the light as it goes by.
for (const [name, syntax, initialValue] of [['--turn-r', '<length>', '0px'], ['--turn-a', '<number>', '0']]) {
  try {
    CSS.registerProperty({ name, syntax, inherits: true, initialValue });
  } catch {}
}

function createTurn({ panel }) {
  const frame = () => new Promise(requestAnimationFrame);
  let now = null, turn = 0;
  // Still copies, so old and new can be lit together. Same size, same scroll, same moment of any animation.
  const copy = (box) => {
    const c = panel.cloneNode(true);
    c.removeAttribute('id');
    c.inert = true;
    c.classList.add('wk-copy');
    c.style.width = `${box.width}px`;
    c.style.height = `${box.height}px`;
    return c;
  };
  const settle = (c) => {
    const from = [panel, ...panel.querySelectorAll('*')], to = [c, ...c.querySelectorAll('*')];
    from.forEach((n, i) => {
      if (n.scrollTop && to[i]) to[i].scrollTop = n.scrollTop;
    });
    const key = (all, x) => `${all.indexOf(x.effect.target)} ${x.effect.pseudoElement || ''} ${x.animationName}`,
      css = (n) => n.getAnimations({ subtree: true }).filter((x) => x instanceof CSSAnimation),
      live = new Map(css(panel).map((x) => [key(from, x), x]));
    css(c).forEach((x) => {
      const y = live.get(key(to, x));
      if (y) x.currentTime = y.currentTime;
      else x.cancel();
    });
  };
  // The new look's surface, seen in the shadow between the two.
  const ground = (c) => {
    for (
      const n of [c, ...c.querySelectorAll('.yt-timestamps-panel, .yt-timestamps-panel-content, .yt-timestamps-list')]
    ) {
      const v = getComputedStyle(n).backgroundColor, m = v.match(/[\d.]+/g);
      if (m && (m.length < 4 || +m[3] > 0.95)) return v;
    }
    return document.documentElement.hasAttribute('dark') ? '#131316' : '#fff';
  };
  const done = () => {
    now?.run.forEach((a) => a.cancel());
    now?.el.remove();
    now = null;
  };
  addEventListener('scroll', done, { passive: true });
  addEventListener('resize', done);
  return async function (from, apply) {
    const mine = ++turn,
      b = panel.getBoundingClientRect(),
      a = from.getBoundingClientRect(),
      el = document.createElement('div'),
      dark = document.documentElement.hasAttribute('dark');
    el.className = `wk-turn${dark ? '' : ' day'}`;
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = `left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px`;
    // Picked again half way: what is on screen right now, light and all, is what the next one passes over.
    const old = document.createElement('div');
    old.className = 'wk-old';
    const before = now;
    let was = null;
    if (before) {
      before.el.style.cssText = 'inset:0';
      before.el.classList.add('in');
      old.append(before.el);
      const deep = old.querySelectorAll('.wk-turn');
      if (deep.length > 4) deep[deep.length - 1].remove();
    } else old.append(was = copy(b));
    el.append(old);
    panel.after(el);
    if (was) settle(was);
    now = { el, run: [] };
    apply();
    if (turn !== mine) return;
    // Let the new look find its color before anyone sees it.
    await frame();
    await frame();
    panel.getAnimations({ subtree: true }).forEach((x) => {
      if (x instanceof CSSTransition) x.finish();
    });
    if (turn !== mine || !el.isConnected) return;
    const fresh = copy(b), next = document.createElement('div');
    next.className = 'wk-new';
    next.append(fresh);
    old.before(next);
    settle(fresh);
    const pill = panel.querySelector('.yt-now .yt-time') || panel.querySelector('.yt-time'),
      ink = pill ? getComputedStyle(pill).backgroundColor : '#fff';
    el.style.setProperty('--turn-ink', ink);
    el.style.background = ground(fresh);
    for (const k of ['wk-flare', 'wk-rim']) {
      const n = document.createElement('i');
      n.className = k;
      el.append(n);
    }
    const x = a.left + a.width / 2 - b.left,
      y = a.top + a.height * 0.4 - b.top,
      gap = Math.hypot(Math.max(0, -x, x - b.width), Math.max(0, -y, y - b.height)),
      end = Math.max(
        ...[[0, 0], [b.width, 0], [0, b.height], [b.width, b.height]].map(([p, q]) => Math.hypot(p - x, q - y)),
      );
    el.style.setProperty('--turn-x', `${x}px`);
    el.style.setProperty('--turn-y', `${y}px`);
    const ms = 1150, r0 = gap - 110, r1 = end + 110, ease = 'cubic-bezier(.3,.2,.5,1)';
    now.run = [
      el.animate([{ '--turn-r': `${r0}px` }, { '--turn-r': `${r1}px` }], { duration: ms, easing: ease, fill: 'both' }),
      el.animate([{ '--turn-a': 0 }, { '--turn-a': 1, offset: 0.16 }, { '--turn-a': 1, offset: 0.66 }, {
        '--turn-a': 0,
      }], { duration: ms, fill: 'both' }),
    ];
    // Each time is set down as the light reaches it.
    fresh.querySelectorAll('.yt-time').forEach((n) => {
      const c = n.getBoundingClientRect();
      if (c.bottom < b.top || c.top > b.bottom) return;
      const k = (Math.hypot(c.left + c.width / 2 - b.left - x, c.top + c.height / 2 - b.top - y) - r0) / (r1 - r0);
      n.animate([{ transform: 'scale(.9)' }, { transform: 'scale(1.05)', offset: 0.45 }, { transform: 'none' }], {
        duration: 560,
        delay: ms * Math.max(0, k * 0.78 + 0.02),
        easing: 'cubic-bezier(.2,.7,.3,1)',
        fill: 'backwards',
      });
    });
    await now.run[0].finished.catch(() => {});
    if (turn === mine) done();
  };
}
