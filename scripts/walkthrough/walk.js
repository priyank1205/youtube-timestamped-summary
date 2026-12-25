// The walkthrough. It has no cards and no arrows: the page dims, the words appear on the
// video itself, and each thing you do moves it on. It only needs a player, a panel and a video:
// start.js hands it YouTube's own, and dev/walkthrough/ a stand-in.
const wkEl = tkEl, wkCalm = tkCalm, wkWait = (ms) => new Promise((r) => setTimeout(r, wkCalm ? Math.min(ms, 60) : ms));
const wkSoft = 'cubic-bezier(.2,.8,.2,1)';
const wkMove = (n, frames, o) =>
  n.animate(frames, {
    fill: 'backwards',
    easing: wkSoft,
    ...o,
    duration: wkCalm ? 1 : o.duration,
    delay: wkCalm ? 0 : o.delay || 0,
  });
const spoken = (s) => {
  s = Math.round(s);
  if (s < 55) return `${Math.max(5, Math.round(s / 5) * 5)} seconds`;
  const whole = Math.floor(s / 60), over = s / 60 - whole;
  if (over > 0.33 && over < 0.7) {
    return whole === 1
      ? 'a minute and a half'
      : `${['', '', 'two', 'three', 'four'][whole] || whole} and a half minutes`;
  }
  const m = Math.round(s / 60);
  return m === 1 ? 'a minute' : `${['', '', 'two', 'three', 'four', 'five'][m] || m} minutes`;
};
function createWalk(
  {
    player,
    video,
    panel,
    tour,
    // Already there on YouTube; the sketch page puts them up itself.
    showStart = () => {},
    showSummary,
    goHome,
    pickLook,
    look,
    connect,
    joinTitle,
    keepTicket = () => {},
    keepLook = () => {},
    onLand = () => {},
    sound = { cue() {}, warm() {}, end() {} },
    onLeave,
  },
) {
  const root = wkEl(
    `<div class="wk"><div class="wk-dark"></div><div class="wk-dark wk-near"></div><i class="wk-sun"></i><section class="wk-stage" aria-live="polite"><div class="wk-shade"></div><div class="wk-orb"></div><div class="wk-line" aria-hidden="true"><i class="wk-at"></i><b class="wk-when"></b></div><div class="wk-say"></div><div class="wk-tools"><svg class="wk-phase" viewBox="0 0 20 20" role="img"><circle cx="10" cy="10" r="8"/><path/></svg><button type="button" class="wk-snd" aria-label="Music and sounds"><i></i><i></i><i></i><i></i></button><button type="button" class="wk-skip">Skip</button></div></section></div>`,
  );
  document.body.append(root);
  const $ = (s) => root.querySelector(s),
    dark = $('.wk-dark'),
    near = $('.wk-near'),
    stage = $('.wk-stage'),
    say = $('.wk-say'),
    line = $('.wk-line');
  let holes = [player, panel], pad = 0, lit = null, gone = false, scene = '', landed = null, ticket = null;
  const light = createLight({ calm: wkCalm }),
    sky = createSky(stage, tour.stops, { calm: wkCalm }),
    glow = $('.wk-sun'),
    tools = $('.wk-tools'),
    sub = () => say.querySelector('.wk-face > p');
  let warm = 0, aimed = -1, autoAim = 0, idle = 0, skyOn = !!sky;
  root.classList.toggle('sky', skyOn);
  sky?.ready.then(() => root.classList.add('risen'));
  // How far along you are, as a Moon that fills.
  const phase = (k) => {
    const a = k * Math.PI, x = 8 * Math.cos(a), p = $('.wk-phase path') || tools.querySelector('path');
    p.setAttribute('d', `M10 2A8 8 0 0 1 10 18A${Math.abs(x).toFixed(2)} 8 0 0 ${x > 0 ? 0 : 1} 10 2Z`);
    tools.querySelector('.wk-phase').setAttribute('aria-label', `${Math.round(k * 100)}% done`);
  };
  phase(0.04);
  const PHASES = {
    open: 0.04,
    meet: 0.1,
    writing: 0.24,
    land: 0.36,
    landed: 0.5,
    look: 0.62,
    connect: 0.76,
    joined: 0.88,
    ticket: 0.94,
  };
  const view = (name, snap) =>
    sky?.to(
      {
        meet: { x: 0.95, y: 0.2, z: 0.62, sun: 34, lift: 0.12, stars: 1, shine: 0.03, lat: 6, lon: -14 },
        writing: { x: 0.95, y: 0.2, z: 0.62, sun: 86, lift: 0.18, stars: 1, shine: 0.03 },
        land: { x: 0.95, y: 0.2, z: 0.62, sun: 118, lift: 0.24, stars: 1, shine: 0.03 },
        joined: { x: 0, y: 0.17, z: 0.44, stars: 0.9, ecl: 0.34, dia: 0 },
      }[name],
      snap,
    );
  tour.stops.forEach((s) => {
    const d = document.createElement('i');
    d.className = 'wk-dot';
    d.style.left = s.sec / tour.seconds * 100 + '%';
    d.dataset.sec = s.sec;
    line.append(d);
  });
  // The lights: everything dims but what matters. Follows scrolling and the panel growing.
  const box = ([x, y, w, h], q = Math.min(14, h / 2)) =>
    `M${x + q} ${y}h${w - 2 * q}a${q} ${q} 0 0 1 ${q} ${q}v${h - 2 * q}a${q} ${q} 0 0 1 ${-q} ${q}h${
      2 * q - w
    }a${q} ${q} 0 0 1 ${-q} ${-q}v${2 * q - h}a${q} ${q} 0 0 1 ${q} ${-q}z`;
  const snd = $('.wk-snd'),
    heard = () => {
      snd.classList.toggle('on', !!sound.on);
      snd.setAttribute('aria-pressed', !!sound.on);
      snd.title = sound.on ? 'Turn sound off' : 'Turn sound on';
    };
  snd.onclick = () => {
    sound.toggle();
    heard();
  };
  heard();
  if (!sound.toggle) snd.remove();
  const placeOf = (sec) =>
    tour.stops.reduce((a, b, i) => Math.abs(b.sec - sec) < Math.abs(tour.stops[a].sec - sec) ? i : a, 0);
  let last = '', last2 = '';
  // Everything that can be pressed is lit from the same place, every frame.
  const shine = (t, live, spots) => {
    light.step(t, live.length ? live : [...root.querySelectorAll('.wk-btn:not(.quiet), .wk-ais button')].slice(0, 3));
    if (!wkCalm) glow.style.transform = `translate(${light.sun.x.toFixed(1)}px, ${light.sun.y.toFixed(1)}px)`;
    let most = 0;
    live.forEach((n, i) => {
      most = Math.max(most, light.fall(n, spots[i]));
      if (scene === 'meet') light.lean(n, spots[i]);
    });
    root.querySelectorAll('.wk-chip, .wk-btn:not(.quiet), .wk-ais button, .wk-look').forEach((n) => {
      const b = n.getBoundingClientRect();
      light.fall(n, b);
      if (n.classList.contains('wk-btn') && !n.disabled) light.lean(n, b, 4);
    });
    // Come near the button and the Sun comes up.
    if (scene === 'meet' && sky) {
      const k = light.real ? most : 0.18 + 0.12 * Math.sin(t / 1900);
      warm += (k - warm) * 0.08;
      sky.to({ sun: 32 + 62 * warm });
      sound.light?.(light.real ? warm : 0);
    }
    if (scene === 'land' && sky && light.real) sky.to({ lift: 0.24 - (light.sun.y / innerHeight - 0.4) * 0.5 });
    // Nobody pointing: show what a press would do, one place after another.
    if (scene === 'land' && !wkCalm && t - idle > 2600) {
      idle = t;
      autoAim = (autoAim + 1) % tour.stops.length;
      point(autoAim, true);
    }
  };
  const pillOf = (i) => times().find((n) => placeOf(timeOf(n) ?? -99) === i);
  const point = (i, auto) => {
    if (i === aimed) return;
    aimed = i;
    sky?.aim(i);
    line.querySelectorAll('.wk-dot').forEach((d, n) => d.classList.toggle('near', n === i));
    const when = $('.wk-when') || line.querySelector('.wk-when');
    times().forEach((n) => n.classList.toggle('wk-aimed', i >= 0 && placeOf(timeOf(n) ?? -99) === i));
    if (i < 0) {
      when.classList.remove('on');
      return;
    }
    const s = tour.stops[i];
    when.textContent = s.time;
    when.style.left = s.sec / tour.seconds * 100 + '%';
    when.classList.add('on');
    if (auto) sound.cue('hint', i);
    const p = sub();
    if (p && scene === 'land') {
      p.textContent = `${s.name}, about ${spoken(s.sec)} in.`;
      wkMove(p, [{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], { duration: 320 });
    }
  };
  (function follow() {
    if (gone) return;
    const r = player.getBoundingClientRect();
    const low = innerWidth < 1000 && /look|connect/.test(scene);
    const rects = holes.filter((h) => h?.isConnected).map((h) => h.getBoundingClientRect()).map((
      b,
    ) => [b.left - pad, b.top - pad, b.width + pad * 2, b.height + pad * 2]);
    const key = [r.left, r.top, r.width, r.height, innerWidth, innerHeight, low, ...rects.flat()].map(Math.round)
      .join();
    if (key !== last) {
      last = key;
      stage.classList.toggle('low', low);
      if (low) stage.style.cssText = '';
      else stage.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
      stage.style.setProperty('--u', Math.max(0.62, Math.min(1.25, r.width / 930)));
      dark.style.clipPath = `path(evenodd,"M0 0H${innerWidth}V${innerHeight}H0z${rects.map((b) => box(b)).join('')}")`;
    }
    // What is left to press, cut out of the dark. Scrolled-away times stay dark.
    const live = lit ? lit() : [],
      spots = live.map((n) => n.getBoundingClientRect()),
      row = scene === 'land' && aimed >= 0
        ? panel.querySelector('.wk-aimed')?.closest('.yt-timestamp-item')?.getBoundingClientRect()
        : null,
      body = panel.querySelector('.yt-timestamps-list')?.getBoundingClientRect(),
      pr = panel.getBoundingClientRect();
    near.classList.toggle('on', spots.length > 0);
    if (spots.length) {
      const pill = (b) => {
        const y0 = Math.max(b.top, body ? body.top : -99), y1 = Math.min(b.bottom, pr.bottom - 1), h = y1 - y0;
        return h > b.height * 0.7 ? [b.left, y0, b.width, h] : null;
      };
      const P = [pr.left, pr.top, pr.width, pr.height],
        cut = spots.filter((_, i) => !row || !live[i].classList.contains('wk-aimed')).map(pill).filter(Boolean);
      if (row) {
        const y0 = Math.max(row.top + 2, body ? body.top : -99), y1 = Math.min(row.bottom - 2, pr.bottom - 1);
        if (y1 - y0 > 20) cut.push([pr.left + 6, y0, pr.width - 12, y1 - y0, 12]);
      }
      const k2 = [...P, ...cut.flat()].map((n) => Math.round(n * 4)).join();
      if (k2 !== last2) {
        last2 = k2;
        near.style.clipPath = `path(evenodd,"${box(P)}${cut.map((c) => box(c, c[4] || c[3] / 2)).join('')}")`;
      }
    }
    shine(performance.now(), live, spots);
    if (/^(open|land|landed)$/.test(scene) && !scrub) {
      line.firstElementChild.style.width = Math.min(100, video.currentTime / tour.seconds * 100) + '%';
    }
    requestAnimationFrame(follow);
  })();
  const words = (node, text, wait = 0) => {
    node.textContent = '';
    node.setAttribute('aria-label', text.replace('_', ' '));
    text.split(' ').forEach((w, i) => {
      const s = document.createElement('span');
      s.className = 'wk-w';
      s.setAttribute('aria-hidden', 'true');
      s.textContent = w.replace('_', ' ');
      if (w.includes('_')) s.classList.add('wk-chip');
      node.append(s, ' ');
      wkMove(s, [{ opacity: 0, transform: 'translateY(.4em)', filter: 'blur(10px)' }, {
        opacity: 1,
        transform: 'none',
        filter: 'blur(0)',
      }], { duration: 760, delay: wait + i * 75 });
    });
  };
  const clear = async () => {
    const old = [...say.children];
    await Promise.all(
      old.map((o) =>
        wkMove(o, [{ opacity: 1 }, { opacity: 0, filter: 'blur(6px)' }], { duration: 260, fill: 'forwards' }).finished
          .catch(() => {})
      ),
    );
    old.forEach((o) => o.remove());
  };
  const face = async (name, { title, sub, body, go, act, also, alsoAct, note }) => {
    await clear();
    if (gone) return;
    scene = name;
    stage.dataset.scene = name;
    phase(PHASES[name] ?? 0.5);
    const f = wkEl('<div class="wk-face"><h2></h2></div>');
    say.append(f);
    words(f.firstElementChild, title, 60);
    const more = [];
    if (sub) {
      const p = document.createElement('p');
      p.textContent = sub;
      more.push(p);
    }
    if (body) more.push(body);
    if (go || also) {
      const row = wkEl('<div class="wk-row"></div>');
      if (go) {
        const b = wkEl('<button type="button" class="wk-btn"></button>');
        b.textContent = go;
        b.onclick = act;
        row.append(b);
      }
      if (also) {
        const b = wkEl('<button type="button" class="wk-btn quiet"></button>');
        b.textContent = also;
        b.onclick = alsoAct;
        row.append(b);
      }
      more.push(row);
    }
    more.forEach((n, i) => {
      f.append(n);
      wkMove(n, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], {
        duration: 560,
        delay: 260 + title.split(' ').length * 60 + i * 80,
      });
    });
    return f;
  };
  // A light leaves the time you pressed and lands on that moment of the video.
  let scrub = false;
  const comet = (from, sec, end) =>
    new Promise((done) => {
      const dot = [...line.querySelectorAll('.wk-dot')].reduce((a, b) =>
          Math.abs(b.dataset.sec - sec) < Math.abs(a.dataset.sec - sec) ? b : a
        ),
        a = from.getBoundingClientRect(),
        b = dot.getBoundingClientRect();
      const land = () => {
        line.querySelectorAll('.on').forEach((d) => d.classList.remove('on'));
        dot.classList.add('on');
        done();
      };
      if (wkCalm) return land();
      const c = document.createElement('canvas'), S = devicePixelRatio;
      c.className = 'wk-comet';
      c.width = innerWidth * S;
      c.height = innerHeight * S;
      root.append(c);
      const g = c.getContext('2d');
      g.scale(S, S);
      let p2 = end?.() || [b.left + b.width / 2, b.top + b.height / 2];
      const p0 = [a.left + a.width / 2, a.top + a.height / 2],
        p1 = [(p0[0] + p2[0]) / 2, Math.min(p0[1], p2[1]) - Math.min(220, Math.abs(p0[0] - p2[0]) * 0.32)],
        at = (t) => [0, 1].map((i) => (1 - t) ** 2 * p0[i] + 2 * t * (1 - t) * p1[i] + t * t * p2[i]);
      const sparks = [], t0 = performance.now(), D = 780;
      let hit = false;
      (function fly(t) {
        const k = Math.min(1, Math.max(0, (t - t0) / D)), e = k * k * (3 - 2 * k), age = t - t0;
        if (end && k < 1) p2 = end() || p2;
        g.clearRect(0, 0, innerWidth, innerHeight);
        g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 46; i++) {
          const q = e - i * 0.0085;
          if (q < 0 || k >= 1) break;
          const [x, y] = at(q), f = 1 - i / 46;
          g.fillStyle = `rgba(${255},${90 + 165 * f * f},${110 + 145 * f * f},${f * f * 0.55})`;
          g.beginPath();
          g.arc(x, y, 0.8 + 3.6 * f, 0, 7);
          g.fill();
        }
        if (k >= 1 && !hit) {
          hit = true;
          land();
          for (let i = 0; i < 26; i++) {
            const w = Math.random() * 6.28, v = 40 + Math.random() * 150;
            sparks.push([Math.cos(w) * v, Math.sin(w) * v * 0.8 - 40, 0.35 + Math.random() * 0.5]);
          }
        }
        if (hit) {
          const s = (age - D) / 1000;
          sparks.forEach(([x, y, life]) => {
            const f = 1 - s / life;
            if (f <= 0) return;
            g.fillStyle = `rgba(255,${150 + 100 * f},${160 + 90 * f},${f})`;
            g.beginPath();
            g.arc(p2[0] + x * s, p2[1] + y * s + 160 * s * s, 1.7 * f, 0, 7);
            g.fill();
          });
          const f = Math.max(0, 1 - s / 0.7);
          g.strokeStyle = `rgba(255,255,255,${f * 0.8})`;
          g.lineWidth = 2 * f + 0.1;
          g.beginPath();
          g.arc(p2[0], p2[1], 6 + (1 - f) * 54, 0, 7);
          g.stroke();
        }
        if (age < D + 950) requestAnimationFrame(fly);
        else c.remove();
      })(t0);
    });
  // Gold dust for the two moments worth it. It goes up with the last chord and drifts down.
  const dust = (x, y, n = 70, wide = 1) => {
    if (wkCalm) return;
    const c = document.createElement('canvas'), S = devicePixelRatio, g = c.getContext('2d');
    c.className = 'wk-comet';
    c.width = innerWidth * S;
    c.height = innerHeight * S;
    root.append(c);
    g.scale(S, S);
    g.globalCompositeOperation = 'lighter';
    const t0 = performance.now(),
      bits = Array.from({ length: n }, () => {
        const w = -Math.PI / 2 + (Math.random() - 0.5) * 2.7, v = (90 + Math.random() * 420) * wide;
        return {
          vx: Math.cos(w) * v,
          vy: Math.sin(w) * v,
          life: 1.4 + Math.random() * 1.9,
          r: 0.8 + Math.random() * 1.9,
          h: [42, 210, 320, 48][Math.floor(Math.random() * 4)],
          p: Math.random() * 6,
        };
      });
    (function fall(t) {
      const s = (t - t0) / 1000;
      g.clearRect(0, 0, innerWidth, innerHeight);
      if (s < 0.9) {
        const f = (1 - s / 0.9) ** 2, R = 60 + 420 * wide * s, q = g.createRadialGradient(x, y, 0, x, y, R);
        q.addColorStop(0, `rgba(255,240,214,${0.34 * f})`);
        q.addColorStop(1, 'rgba(255,240,214,0)');
        g.fillStyle = q;
        g.fillRect(x - R, y - R, R * 2, R * 2);
      }
      let any = false;
      for (const b of bits) {
        const k = 1 - s / b.life;
        if (k <= 0) continue;
        any = true;
        const d = (1 - Math.exp(-2.2 * s)) / 2.2;
        g.fillStyle = `hsla(${b.h},75%,82%,${k * (0.55 + 0.45 * Math.sin(s * 11 + b.p))})`;
        g.beginPath();
        g.arc(x + b.vx * d + Math.sin(s * 2 + b.p) * 8, y + b.vy * d + 46 * s * s, b.r * (0.5 + 0.5 * k), 0, 7);
        g.fill();
      }
      if (any) requestAnimationFrame(fall);
      else c.remove();
    })(t0);
  };
  // The lights come on from where you pressed.
  const burst = (n) => {
    if (wkCalm) return;
    const [x, y] = middle(n), b = n.getBoundingClientRect();
    for (const [cls, ms, delay] of [['wk-wave', 1150, 0], ['wk-wave thin', 1500, 90]]) {
      const w = document.createElement('i');
      w.className = cls;
      w.style.left = x + 'px';
      w.style.top = y + 'px';
      root.append(w);
      w.animate([{ transform: 'scale(.02)', opacity: 0 }, { opacity: 1, offset: 0.12 }, {
        transform: 'scale(1)',
        opacity: 0,
      }], { duration: ms, delay, easing: 'cubic-bezier(.16,.7,.3,1)', fill: 'both' }).finished.then(() => w.remove());
    }
    const f = document.createElement('i');
    f.className = 'wk-flash';
    f.style.cssText = `left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px`;
    root.append(f);
    f.animate([{ opacity: 0.95, transform: 'scale(1)' }, {
      opacity: 0,
      transform: `scale(${1 + 26 / b.width}, ${1 + 26 / b.height})`,
    }], { duration: 560, easing: 'cubic-bezier(.2,.7,.2,1)' }).finished.then(() => f.remove());
  };
  const middle = (n) => {
    const b = n.getBoundingClientRect();
    return [b.left + b.width / 2, b.top + b.height / 2];
  };
  const timeOf = (n) => {
    const m = n?.textContent.match(/(\d+):(\d\d)/);
    return m ? m[1] * 60 + +m[2] : null;
  };
  const onPanel = async (e) => {
    if (!/land/.test(scene)) return;
    const pill = e.target.closest('.yt-time, .yt-overview button, .yt-overview a, .yt-now-dock-seek, .yt-time-text') ||
      e.target.closest('.yt-timestamp-item')?.querySelector('.yt-time');
    const sec = timeOf(pill);
    if (sec == null) return;
    const from = video.currentTime;
    const stop = tour.stops.reduce((a, b) => Math.abs(b.sec - sec) < Math.abs(a.sec - sec) ? b : a);
    const firstTime = !landed;
    landed ??= stop;
    onLand(sec);
    root.classList.add('jumping');
    if (scene === 'land') {
      focus(null);
      clear();
      scene = 'landing';
    }
    const place = placeOf(sec), bar = line.firstElementChild;
    sound.cue('comet', { i: place, first: firstTime });
    if (firstTime && sky) {
      // The place turns to face you while the light is on its way, the video runs to that moment, and down we go.
      point(place);
      burst(pill);
      scrub = true;
      bar.style.transition = `width ${wkCalm ? 0 : 0.78}s cubic-bezier(.5,0,.2,1)`;
      requestAnimationFrame(() => {
        bar.style.width = sec / tour.seconds * 100 + '%';
      });
      await comet(pill, sec, () => sky.spot(place));
      if (gone) return;
      video.play?.();
      root.classList.add('landing');
      sky.aim(-1);
      sky.fall(place, 1250);
      await wkWait(620);
      root.classList.remove('sky');
      skyOn = false;
      await wkWait(700);
      sky.rest(true);
      root.classList.remove('landing', 'jumping');
      scrub = false;
      bar.style.transition = '';
      line.querySelector('.wk-when').classList.remove('on');
    } else {
      await comet(pill, sec);
      root.classList.remove('jumping');
      video.play?.();
    }
    const top = player.getBoundingClientRect().top;
    if (top < 0) scrollBy({ top: top - 64, behavior: wkCalm ? 'auto' : 'smooth' });
    if (!firstTime) return;
    await wkWait(sky ? 1100 : 1500);
    if (gone) return;
    const gap = sec - from;
    face('landed', {
      title: gap > 4 ? `You just skipped ${spoken(gap)}.` : `Straight to ${stop.time}.`,
      sub: 'Every video you open can have a list like this.',
      go: 'Make it mine',
      act: looks,
    });
  };
  panel.addEventListener('click', onPanel, true);
  // Every time in the list has its own note; sliding down them plays the scale.
  let over = null;
  const hover = (e) => {
    if (!/^(land|landed|look)$/.test(scene)) return;
    const n = e.target.closest?.('.yt-timestamp-item .yt-time');
    if (n !== over) {
      over = n;
      const sec = timeOf(n);
      if (sec != null) {
        sound.cue('over', placeOf(sec));
        if (scene === 'land') {
          idle = performance.now() + 2500;
          point(placeOf(sec));
        }
      }
    }
  };
  panel.addEventListener('focusin', (e) => {
    const n = e.target.closest?.('.yt-timestamp-item'), sec = n && timeOf(n.querySelector('.yt-time'));
    if (sec != null && scene === 'land') {
      idle = performance.now() + 6000;
      point(placeOf(sec));
    }
  });
  panel.addEventListener('pointerover', hover);
  // Behind the sheet on a narrow window there is nothing to see, so the look just changes.
  const turn = createTurn({ panel }),
    swap = (apply, from) => {
      const p = panel.getBoundingClientRect(), t = stage.getBoundingClientRect();
      wkCalm || !from || (t.left < p.right && t.right > p.left && t.top < p.bottom && t.bottom > p.top)
        ? apply()
        : turn(from, apply);
    };
  // In the dark, Tab only visits what is lit, then the tools.
  const keys = (e) => {
    if (e.key !== 'Tab' || !lit || gone) return;
    const all = [...lit().filter((n) => n.isConnected), snd, $('.wk-skip') || tools.querySelector('.wk-skip')].map(
        (n) => {
          if (n.tabIndex < 0) n.tabIndex = 0;
          return n;
        },
      ),
      at = all.indexOf(document.activeElement),
      to = all[at < 0 ? (e.shiftKey ? all.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + all.length) % all.length];
    e.preventDefault();
    to.focus({ preventScroll: true });
    if (panel.contains(to)) {
      const l = panel.querySelector('.yt-timestamps-list'),
        a = l?.getBoundingClientRect(),
        b = to.getBoundingClientRect();
      if (a && (b.top < a.top + 40 || b.bottom > a.bottom - 20)) l.scrollTop += b.top - (a.top + a.height / 2);
    }
  };
  document.addEventListener('keydown', keys, true);
  // The Moon comes back, a little lower and larger, and stays until the ticket.
  const place = (name) => {
    const shape = sky?.aspect || 1.77, wide = Math.min(1, shape / 1.77);
    if (name === 'look' && shape < 1.4) {
      return { x: shape - 0.44, y: 0.36, z: 0.33, stars: 0.8, shine: 0.012, lat: 6, lon: -14, ecl: 0, dia: 0 };
    }
    return {
      look: { x: 0.98 * wide, y: 0.02, z: 0.74, stars: 0.8, shine: 0.012, lat: 6, lon: -14, ecl: 0, dia: 0 },
      connect: {
        x: 1.42 * wide,
        y: 0.1,
        z: 0.74,
        sun: 40,
        lift: 0.2,
        stars: 0.8,
        shine: 0.01,
        kr: 1,
        kg: 0.985,
        kb: 0.96,
        fr: 0,
        fg: 0,
        fb: 0,
        ecl: 0,
        dia: 0,
      },
    }[name];
  };
  let picker = null;
  const looks = async () => {
    sound.cue('press');
    sound.warm();
    await clear();
    stage.dataset.scene = 'look';
    if (sky) {
      await sky.ready;
      sky.rest(false);
      sky.lampAll(0);
      sky.aim(-1);
      sky.rates = { x: 1.8, y: 1.8, z: 1.8, sun: 2.2, lift: 2.2 };
      sky.to({ ...place('look'), sun: 20, lift: 0.1 }, true);
      root.classList.add('sky', 'risen');
      skyOn = true;
    }
    const go = () => say.querySelector('.wk-btn');
    picker = pickLook({
      swap,
      sky,
      calm: wkCalm,
      onShow: (name, key, first) => {
        if (!first) sound.cue('look', key);
        const b = go();
        if (b) b.textContent = `Keep ${name}`;
      },
    });
    const f = await face('look', { title: '', body: picker, go: `Keep ${look()}`, act: join });
    f?.querySelector(':scope > h2')?.remove();
    if (!sky || !f) return;
    const fit = new ResizeObserver(() => {
      if (!f.isConnected || scene !== 'look') return fit.disconnect();
      sky.to(place('look'));
    });
    fit.observe(stage);
  };
  const join = () => {
    picker?.stop();
    if (picker) keepLook();
    sound.cue('press');
    sound.cue('part', 'rest');
    if (sky) {
      sky.rest(false);
      sky.to(place('connect'), !skyOn);
      root.classList.add('sky', 'risen');
      skyOn = true;
    }
    return face('connect', {
      title: joinTitle?.() || 'Who should write yours?',
      body: connect({ root, sound, onDone: joined }),
    });
  };
  // Connected: the Sun goes behind your AI, and comes out on the last chord.
  async function joined({ name, icon, sub = 'Connected. It writes every summary from now on.' }) {
    const later = (ms) => new Promise((r) => setTimeout(r, ms));
    clear();
    const orb = $('.wk-orb');
    if (!sky) {
      await face('joined', { title: `${name} it is.`, sub });
      await later(sound.on ? 3600 : 1000);
      if (!gone) reward();
      return;
    }
    sky.rest(false);
    sky.rates = { x: 3, y: 3, z: 3, sun: 3 };
    sky.to({ x: 0, y: 0.17, z: 0.4, ecl: 0, dia: 0, stars: 0.4, sun: 10, shine: 0 }, !skyOn);
    sky.lampAll(0);
    sky.aim(-1);
    root.classList.add('sky');
    skyOn = true;
    orb.innerHTML = icon;
    orb.classList.add('on');
    view('joined');
    face('joined', { title: `${name} it is.`, sub });
    await later(1200);
    if (gone) return;
    sky.rates = { ecl: 9 };
    sky.to({ ecl: 0.82 });
    await later(1200);
    if (gone) return;
    sky.to({ ecl: 1.08, dia: 1 });
    const b = sky.canvas.getBoundingClientRect();
    dust(
      b.left + b.width / 2 + 0.44 * 0.72 * b.height / 2,
      b.top + b.height / 2 - (0.17 + 0.44 * 0.694) * b.height / 2,
      110,
      1.3,
    );
    await later(700);
    sky.rates = { dia: 1.4 };
    sky.to({ dia: 0.22 });
    await later(1000);
    if (gone) return;
    sky.rates = { ecl: 5, z: 5 };
    sky.to({ ecl: 0, dia: 0, z: 0.2 });
    orb.classList.remove('on');
    await later(200);
    if (!gone) reward();
  }
  const stars = () => {
    const c = document.createElement('canvas'),
      S = Math.min(2, devicePixelRatio),
      w = innerWidth + 60,
      h = innerHeight + 60,
      g = c.getContext('2d');
    c.className = 'wk-stars';
    c.width = w * S;
    c.height = h * S;
    g.scale(S, S);
    for (let i = 0, n = w * h / 5200; i < n; i++) {
      const k = Math.random() ** 5;
      g.globalAlpha = 0.12 + Math.random() * 0.4 + k * 0.4;
      g.fillStyle = Math.random() < 0.3 ? '#cdd9ff' : '#fff8ea';
      g.beginPath();
      g.arc(Math.random() * w, Math.random() * h, 0.35 + k * 0.95, 0, 7);
      g.fill();
    }
    if (!wkCalm) {
      (function drift() {
        if (!c.isConnected && c.dataset.on) return;
        c.dataset.on = 1;
        c.style.transform = `translate(${((innerWidth / 2 - light.sun.x) * 0.016).toFixed(2)}px, ${
          ((innerHeight / 2 - light.sun.y) * 0.016).toFixed(2)
        }px)`;
        requestAnimationFrame(drift);
      })();
    }
    return c;
  };
  async function reward() {
    await clear();
    scene = 'ticket';
    stage.dataset.scene = 'ticket';
    video.pause?.();
    holes = [];
    last = '';
    root.classList.add('night');
    sound.cue('ticket');
    const hall = wkEl(
      '<div class="wk-hall"><div class="wk-gift"></div><div class="wk-words"><h2></h2><div class="wk-more"></div></div></div>',
    );
    root.append(hall);
    hall.append(snd);
    const deep = stars();
    hall.before(deep);
    const more = hall.querySelector('.wk-more');
    const part = (html) => {
      const n = wkEl(html);
      more.replaceChildren(n);
      [...n.children].forEach((c, i) =>
        wkMove(c, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], {
          duration: 520,
          delay: 160 + i * 80,
        })
      );
      return n;
    };
    ticket = createTicket({ stop: landed || tour.stops[4] });
    const gift = hall.querySelector('.wk-gift'), r = player.getBoundingClientRect();
    gift.append(ticket.el);
    const g = gift.getBoundingClientRect();
    wkMove(gift, [
      {
        transform: `translate(${r.left + r.width / 2 - g.left - g.width / 2}px, ${
          r.top + r.height / 2 - g.top - g.height / 2
        }px) scale(.12) rotate(-14deg)`,
        opacity: 0,
      },
      { opacity: 1, offset: 0.25 },
      { transform: 'none', opacity: 1 },
    ], { duration: 1500, delay: 350, easing: 'cubic-bezier(.2,.9,.2,1)' });
    ticket.sunrise(1);
    setTimeout(() => {
      ticket.sunrise(3400);
      sound.cue('sunrise');
    }, wkCalm ? 0 : 1000);
    gift.addEventListener('click', () => sound.cue('turn', !!gift.querySelector('.flipped')));
    await wkWait(2300);
    hall.classList.add('on');
    words(hall.querySelector('h2'), 'Put your name on the Moon.');
    // Its craters are named after people. The next one is yours.
    const form = part(
        '<form><p>Its craters are named after people. Type your name, and one lands for you.</p><input type="text" maxlength="18" placeholder="Your name" aria-label="Your name" autocomplete="off" spellcheck="false"><div class="wk-row"><button class="wk-btn" disabled>Make my crater</button><button type="button" class="wk-btn quiet">No name</button></div></form>',
      ),
      input = form.querySelector('input'),
      [make, none] = form.querySelectorAll('button');
    // YouTube has a shortcut on almost every letter.
    for (const t of ['keydown', 'keyup', 'keypress']) input.addEventListener(t, (e) => e.stopPropagation());
    let typed = '';
    input.oninput = () => {
      sound.cue(input.value.length > typed.length ? 'letter' : 'erase', input.value);
      typed = input.value;
      make.disabled = !input.value.trim();
      ticket.label(input.value);
    };
    setTimeout(() => input.focus({ preventScroll: true }), 500);
    const keepIt = (title) => {
      words(hall.querySelector('h2'), title);
      const f = part(
          '<div><p>Move over it and the Sun follows you. Press it to see tonight’s Moon.</p><div class="wk-row"><button type="button" class="wk-btn">Pick my first video</button><button type="button" class="wk-btn quiet">Save a picture</button></div></div>',
        ),
        [go, keep] = f.querySelectorAll('button');
      keepTicket(ticket);
      go.onclick = () => leave(hall, gift);
      keep.onclick = async () => {
        const url = URL.createObjectURL(await ticket.save()), a = document.createElement('a');
        a.href = url;
        a.download = `${ticket.owner || ticket.stop.name}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        keep.textContent = 'Saved';
        sound.cue('save');
      };
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const n = input.value.trim();
      if (!n) return;
      make.disabled = input.disabled = true;
      if (gift.querySelector('.flipped')) ticket.turn();
      words(hall.querySelector('h2'), 'Look up.');
      more.replaceChildren();
      sound.cue('hush');
      ticket.blank();
      await wkWait(700);
      await ticket.impact(n, (what, how) => sound.cue(what, how));
      sound.cue('rise', 1.1);
      await wkWait(1100);
      sound.cue('yours', n);
      const f = nameFinale(n);
      ticket.write(f);
      setTimeout(() => {
        if (ticket.el.isConnected && !gone) dust(...middle(ticket.el), 130, 1.5);
      }, f.end * 1000);
      keepIt(`That one’s yours, ${n}.`);
    };
    none.onclick = () => {
      sound.cue('yours', '');
      ticket.label('');
      keepIt('Yours to keep.');
    };
  }
  async function leave(hall, gift) {
    sound.cue('leave');
    setTimeout(() => sound.end(1.5), 300);
    hall.classList.remove('on');
    const t = (panel.querySelector('.yt-timestamps-panel-header') || panel).getBoundingClientRect(),
      g = gift.getBoundingClientRect();
    await wkMove(gift, [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.75 }, {
      transform: `translate(${t.left + 60 - g.left - g.width / 2}px, ${
        t.top + 20 - g.top - g.height / 2
      }px) scale(.05) rotate(10deg)`,
      opacity: 0,
    }], { duration: 850, easing: 'cubic-bezier(.6,0,.2,1)', fill: 'forwards' }).finished;
    hall.remove();
    await wkWait(700);
    goHome();
  }
  let ended = false;
  function end() {
    if (gone || ended) return;
    ended = true;
    focus(null);
    sound.end(0.9);
    panel.removeEventListener('pointerover', hover);
    root.classList.add('off');
    setTimeout(() => {
      gone = true;
      root.remove();
      ticket?.free();
      sky?.free();
      light.free();
      document.removeEventListener('keydown', keys, true);
    }, 600);
    removeEventListener('keydown', esc);
    onLeave?.();
  }
  const esc = (e) => {
    if (e.key === 'Escape') end();
  };
  addEventListener('keydown', esc);
  $('.wk-skip').onclick = end;
  // First they meet the panel as it always looks, and press Generate themselves.
  const times = () => [...panel.querySelectorAll('.yt-timestamp-item .yt-time')],
    button = () => [panel.querySelector('.yt-timestamps-generate-button')].filter(Boolean);
  const focus = (on, what) => {
    lit = on;
    holes = on ? [panel] : [player, panel];
    last = '';
    panel.classList.toggle('wk-times', what === 'times');
    panel.classList.toggle('wk-go', what === 'go');
    root.classList.toggle('only', !!on);
  };
  // Pressing anywhere else nudges what is left to press.
  const nudge = () => {
    if (!lit) return;
    sound.cue('miss');
    if (wkCalm) return;
    lit().forEach((n) =>
      n.animate([{ transform: 'none' }, { transform: 'scale(1.16)' }, { transform: 'none' }], {
        duration: 420,
        easing: 'cubic-bezier(.3,1.6,.5,1)',
      })
    );
  };
  dark.onclick = nudge;
  panel.addEventListener('click', (e) => {
    // Before there is anything to press, and while it writes, nothing on the panel is.
    if (lit ? !lit().some((n) => n.contains(e.target)) : /^(open|writing)$/.test(scene)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      nudge();
    }
  }, true);
  async function start() {
    scene = 'open';
    stage.dataset.scene = 'open';
    holes = sky ? [player] : holes;
    sound.cue('part', 'open');
    showStart();
    const up = sky ? Promise.race([sky.ready, wkWait(2500)]) : 0;
    requestAnimationFrame(() => root.classList.add('on'));
    await wkWait(500);
    await up;
    if (gone) return;
    dress();
    // First light over the edge.
    sky?.to({ x: 0, y: -2.7, z: 2.3, sun: 4, lift: 0.34, stars: 0 }, true);
    sky && (sky.rates = { sun: 0.9, lift: 0.9, y: 0.8 });
    sky?.to({ sun: 17, lift: 0.7, stars: 1, y: -2.6 });
    await wkWait(500);
    await face('open', { title: 'Five minutes on the Moon.' });
    await wkWait(3000);
    if (gone) return;
    if (sky) sky.rates = { sun: 2.6, lift: 2.6, y: 2, x: 2, z: 2 };
    meet();
  }
  // Every time in the list, and the button, is cut from its own piece of ground.
  const dress = async () => {
    if (!sky) return;
    await sky.ready;
    const root_ = panel.style;
    root_.setProperty('--ground', `url(${sky.patch({ lat: -24, lon: 8 }, 460, 52, 1.05)})`);
    for (const [i, s] of tour.stops.entries()) {
      await new Promise(requestAnimationFrame);
      root_.setProperty(`--ground${i}`, `url(${sky.patch(s, 96, 40)})`);
    }
  };
  const dressTimes = () =>
    times().forEach((n) => {
      const i = placeOf(timeOf(n) ?? -99);
      n.style.setProperty('--ground', `var(--ground${i})`);
      n.style.setProperty('--i', i);
    });
  async function meet() {
    view('meet');
    // Lit only once it is listened to.
    await face('meet', { title: 'Press Generate_summary', sub: 'It waits beside every video you open.' });
    if (gone || ended) return;
    focus(button, 'go');
    button()[0]?.addEventListener('pointerenter', () => scene === 'meet' && sound.cue('near'));
    // A spark now and then, from the words to the real thing.
    const spark = setInterval(() => {
      if (scene !== 'meet' || gone) return clearInterval(spark);
      if (!wkCalm && warm < 0.5) glint();
    }, 5200);
    panel.addEventListener('click', async function once(e) {
      const b = e.target.closest('.yt-timestamps-generate-button');
      if (!b) return;
      panel.removeEventListener('click', once, true);
      b.style.translate = '';
      burst(b);
      focus(null);
      sound.cue('begin');
      view('writing');
      listen();
      await face('writing', { title: 'It’s reading the whole video for you.', sub: 'This one’s on us.' });
    }, true);
  }
  const glint = () => {
    const a = say.querySelector('.wk-chip')?.getBoundingClientRect(), b = button()[0]?.getBoundingClientRect();
    if (!a || !b) return;
    const g = document.createElement('i');
    g.className = 'wk-glint';
    root.append(g);
    const p = [a.right - 8, a.top + a.height / 2],
      q = [b.left + 26, b.top + b.height / 2],
      up = Math.min(p[1], q[1]) - 70;
    g.animate(
      Array.from({ length: 25 }, (_, i) => {
        const t = i / 24,
          x = (1 - t) ** 2 * p[0] + 2 * t * (1 - t) * (p[0] + q[0]) / 2 + t * t * q[0],
          y = (1 - t) ** 2 * p[1] + 2 * t * (1 - t) * up + t * t * q[1];
        return {
          transform: `translate(${x}px, ${y}px) scale(${0.5 + Math.sin(t * Math.PI) * 0.8})`,
          opacity: Math.min(1, t * 6, (1 - t) * 9),
        };
      }),
      { duration: 1100, easing: 'cubic-bezier(.5,.1,.3,1)' },
    ).finished.then(() => {
      g.remove();
      const n = button()[0];
      if (scene === 'meet' && n) {
        n.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(1.22)' }, { filter: 'brightness(1)' }], {
          duration: 620,
        });
      }
      sound.cue('hint', 4);
    });
  };
  // Each point that appears while it writes is one note further up.
  let rows = null;
  const listen = () => {
    let n = 0;
    rows = setInterval(() => {
      const have = panel.querySelectorAll('.yt-live :not(.yt-live-ghost) > .yt-timestamp-item').length;
      if (have > n) {
        sound.cue('row', n = Math.min(have, n + 1));
        sky?.lamp(n - 1, 2.4);
        sky?.to({ sun: 86 + 30 * n / tour.stops.length });
      }
    }, 110);
  };
  async function written() {
    clearInterval(rows);
    if (gone || scene === 'land') return;
    sound.cue('written');
    await wkWait(1500);
    land();
  }
  async function land() {
    const list = panel.querySelector('.yt-timestamps-list'), first = panel.querySelector('.yt-section');
    if (list && first) {
      const y = list.scrollTop + first.getBoundingClientRect().top - list.getBoundingClientRect().top - 4;
      [list, list.parentElement].forEach((n) => n.scrollTo({ top: y, behavior: wkCalm ? 'auto' : 'smooth' }));
    }
    line.classList.add('on');
    line.querySelectorAll('.wk-dot').forEach((d, n) => {
      d.style.transitionDelay = wkCalm ? '0s' : `${0.3 + n * 0.09}s`;
    });
    view('land');
    sky?.lampAll(1);
    await dressTimes();
    focus(times, 'times');
    idle = performance.now() + 1500;
    autoAim = 3;
    await face('land', { title: 'Press any_time to land there.', sub: 'Each one is a place on the Moon.' });
  }
  const noSky = () => {
    root.classList.remove('sky');
    skyOn = false;
    sky?.rest(true);
  };
  return {
    start,
    end,
    written,
    jump: {
      land: async () => {
        sound.cue('part', 'wait');
        view('land', true);
        await sky?.ready;
        await dress();
        showSummary();
        root.classList.add('on');
        setTimeout(land, 300);
      },
      look: () => {
        sound.cue('part', 'theme');
        showSummary();
        root.classList.add('on');
        looks();
      },
      connect: async () => {
        await sky?.ready;
        showSummary();
        root.classList.add('on');
        join();
      },
      ticket: () => {
        noSky();
        showSummary();
        root.classList.add('on');
        reward();
      },
    },
  };
}

// The first summary of your own prints itself on the ticket's empty stub. The ticket comes up
// in the corner, on whatever page you are, and leaves by itself.
async function wkPrintTicket({ ticket, video, sound = { cue() {}, end() {} } }) {
  const root = wkEl('<div class="wk"><div class="wk-peek"></div></div>'), peek = root.firstElementChild;
  peek.append(ticket.el);
  document.body.append(root);
  ticket.sunrise(1);
  wkMove(peek, [{ transform: 'translateY(110%) rotate(9deg)' }, { transform: 'none' }], {
    duration: 900,
    easing: 'cubic-bezier(.2,1.2,.3,1)',
  });
  await wkWait(1000);
  sound.cue('print', ticket.owner);
  ticket.print(video);
  await wkWait(5200);
  while (peek.matches(':hover')) await wkWait(400);
  await wkMove(peek, [{ transform: 'none' }, { transform: 'translateY(115%) rotate(6deg)' }], {
    duration: 600,
    easing: 'cubic-bezier(.6,0,.8,.4)',
    fill: 'forwards',
  }).finished;
  sound.end(0.9);
  root.remove();
  ticket.free();
}
