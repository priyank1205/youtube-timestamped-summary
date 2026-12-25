// The ticket: where you first landed, in relief, with the light in your hand. The back is
// the Moon as it was that night. The stub stays empty until your first own summary prints on it.
const tkEl = (html) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};
const tkCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coord = (n, a, b) => `${Math.abs(n).toFixed(1)}° ${n >= 0 ? a : b}`;
// The same person at the same moment always gets the same crater and the same foil; nobody else does.
const seedOf = (text) => {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
};
const foilOf = (hue) =>
  [[0.97, 0.012, 0], [0.88, 0.055, 0], [0.83, 0.1, 40], [0.87, 0.075, 100], [0.93, 0.065, 165], [0.97, 0.012, 200]].map(
    ([l, c, d]) => `oklch(${l} ${c} ${Math.round((hue + d) % 360)})`,
  );
function createTicket({ stop, when = new Date(), bars, name = '' }) {
  let FOIL = foilOf(265), owner = '', crater = null;
  const day = when.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }),
    hour = when.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
    phase = moonPhase(when);
  const el = tkEl(
    `<div class="tk" role="group"><div class="tk-turn"><div class="tk-face tk-front"><canvas class="tk-moon" width="680" height="660"></canvas><i class="tk-spot"></i>
      <div class="tk-text"><b class="tk-name"></b><span class="tk-where"></span><dl><div><dt>Landed at</dt><dd class="tk-at"></dd></div><div><dt>On</dt><dd class="tk-day"></dd></div></dl></div>
      <div class="tk-stub"><div class="tk-empty"><b>Your first video</b><span>Prints here when you summarize one</span></div></div><i class="tk-sheen"></i><i class="tk-edge"></i></div>
    <div class="tk-face tk-back"><canvas class="tk-moon" width="680" height="680"></canvas><div class="tk-text"><b class="tk-name">The Moon that night</b><span class="tk-where"></span></div><div class="tk-stub"><div class="tk-empty"><b class="tk-made"></b><span>Kept in this browser and nowhere else</span></div></div><i class="tk-sheen"></i><i class="tk-edge"></i></div></div></div>`,
  );
  const $ = (s) => el.querySelector(s), front = $('.tk-front'), back = $('.tk-back');
  $('.tk-front .tk-name').textContent = stop.name;
  $('.tk-front .tk-name').classList.toggle('small', stop.name.length > 20);
  $('.tk-front .tk-where').textContent = `${coord(stop.lat, 'N', 'S')}, ${coord(stop.lon, 'E', 'W')}`;
  $('.tk-at').textContent = stop.time;
  $('.tk-day').textContent = day;
  $('.tk-back .tk-where').textContent = `${phase.name}, ${Math.round(phase.lit * 100)}% lit`;
  $('.tk-made').textContent = `${day}, ${hour}`;
  el.setAttribute('aria-label', `Your ticket. First landing: ${stop.name}, ${day}`);
  const near = createMoon(front.querySelector('canvas'), {
      site: [stop.lat, stop.lon],
      globe: [0, -1.3, 2.05],
      at: [0, 0.1],
      fine: true,
    }),
    far = createMoon(back.querySelector('canvas'), { globe: [0, 0, 0.8], shine: 0.05 });
  let want = [-0.66, 0.35],
    now = [-0.66, 0.35],
    rise = 0,
    flip = 0,
    raf = 0,
    over = false,
    dead = false,
    t0 = performance.now();
  const paint = (t) => {
    raf = 0;
    if (dead) return;
    const k = tkCalm ? 1 : 0.09;
    // Left alone, the light drifts by itself.
    if (!over && !tkCalm) want = [-0.66 + Math.sin((t - t0) / 3100) * 0.2, 0.35 + Math.sin((t - t0) / 4300) * 0.18];
    now = now.map((n, i) => n + (want[i] - n) * k);
    const [x, y] = now, z = -0.5 + rise * 0.86;
    near?.light([x * 1.25, y, z + Math.abs(x) * 0.14 * rise]);
    const s = phase.sun;
    far?.light([s[0] + x * 0.35, s[1] + y * 0.3, s[2] * rise]);
    el.style.setProperty('--rx', `${(over ? -y : -y * 0.4) * 11}deg`);
    el.style.setProperty('--ry', `${(over ? x : x * 0.4) * 13}deg`);
    el.style.setProperty('--fx', `${50 + x * 50}%`);
    el.style.setProperty('--fy', `${50 - y * 50}%`);
    el.style.setProperty('--fa', `${x * 90 + y * 60}deg`);
    if (el.isConnected || t - t0 < 500) raf = requestAnimationFrame(paint);
  };
  const move = (e) => {
    const r = el.getBoundingClientRect(),
      x = (e.clientX - r.left - r.width / 2) / r.width,
      y = -(e.clientY - r.top - r.height / 2) / r.height;
    over = Math.abs(x) < 0.72 && Math.abs(y) < 0.62;
    if (over) want = [Math.max(-1, Math.min(1, x * 1.6)), Math.max(-1, Math.min(1, y * 1.6))];
  };
  addEventListener('pointermove', move);
  const turn = () => {
    flip++;
    el.classList.toggle('flipped', flip % 2);
    $('.tk-turn').style.setProperty('--flip', flip * 180 + 'deg');
    front.inert = !!(flip % 2);
    back.inert = !(flip % 2);
  };
  el.onclick = turn;
  back.inert = true;
  // The Sun comes up over the place you landed.
  // Your crater: the name and the moment decide where it falls, how wide it is and how its rays fly.
  const plan = (n) => {
    const rnd = seedOf(`${n.trim().toLowerCase()}|${when.getTime()}`);
    rnd();
    const x = (rnd() < 0.5 ? -1 : 1) * (0.14 + rnd() * 0.32),
      y = 0.02 + rnd() * 0.34,
      r = 2.5 + rnd() * 1.5,
      look = [rnd() * 90, 1.5 + rnd() * 2.6, 0.45 + rnd() * 0.25],
      hue = rnd() * 360;
    if (!near) return { x, y, r, look, hue, km: 0, wide: 0 };
    const dir = near.spotAt(x, y), site = near.spotAt(0, 0.1);
    return {
      x,
      y,
      r,
      look,
      hue,
      dir,
      wide: Math.round(r * 2 * 30.32),
      km: Math.round(Math.acos(Math.min(1, dir[0] * site[0] + dir[1] * site[1] + dir[2] * site[2])) * 1737.4 / 10) * 10,
    };
  };
  const label = (n) => {
    owner = n.trim();
    const t = owner ? `${owner} Crater` : stop.name, b = $('.tk-front .tk-name');
    b.textContent = t;
    b.classList.toggle('small', t.length > 19);
    el.setAttribute('aria-label', `Your ticket. ${t}, ${day}`);
  };
  const settle = (n) => {
    label(n);
    crater = plan(n);
    FOIL = foilOf(crater.hue);
    FOIL.forEach((f, i) => el.style.setProperty(`--f${i}`, f));
    $('.tk-front .tk-where').textContent = `${crater.wide} km wide, near ${stop.name}`;
    el.classList.add('named');
  };
  async function impact(n, cue = () => {}) {
    over = false;
    t0 = performance.now();
    const c = plan(n), px = 170 + c.x * 165, py = 165 - c.y * 165;
    const how = { x: Math.max(-1, Math.min(1, c.x * 1.6)), size: (c.r - 2.5) / 1.5 };
    if (tkCalm) {
      cue('hit', how);
      near?.strike(c.dir, c.r, c.look);
      return settle(n);
    }
    const rock = tkEl('<i class="tk-rock"></i>'), flash = tkEl('<i class="tk-flash"></i>'), side = c.x > 0 ? -1 : 1;
    for (const i of [rock, flash]) {
      i.style.left = px + 'px';
      i.style.top = py + 'px';
      front.append(i);
    }
    rock.style.rotate = `${side * 38}deg`;
    cue('fall', how);
    await rock.animate([{ transform: 'translateY(-330px) scale(.6)', opacity: 0 }, { opacity: 1, offset: 0.3 }, {
      transform: 'none',
      opacity: 1,
    }], { duration: 620, easing: 'cubic-bezier(.6,0,.9,.6)' }).finished;
    rock.remove();
    cue('hit', how);
    flash.animate([{ transform: 'scale(.1)', opacity: 1 }, { transform: 'scale(1)', opacity: 0.95, offset: 0.12 }, {
      transform: 'scale(1.7)',
      opacity: 0,
    }], { duration: 1100, easing: 'cubic-bezier(.1,.8,.3,1)' }).finished.then(() => flash.remove());
    el.animate(
      Array.from(
        { length: 9 },
        (_, i) => ({
          transform: `translate(${(i % 2 ? 1 : -1) * (8 - i) * side}px, ${(i % 3 - 1) * (8 - i) * 0.7}px)`,
        }),
      ),
      { duration: 520 },
    );
    settle(n);
    for (let i = 1; i <= 14; i++) {
      const k = 1 - (1 - i / 14) ** 3;
      near?.strike(c.dir, c.r * (0.25 + 0.75 * k), c.look);
      await new Promise(requestAnimationFrame);
    }
  }
  // The name goes on in foil, a letter for every note, and the word Crater with the last chord.
  const write = ({ notes, end }) => {
    const b = $('.tk-front .tk-name'), n = [...owner].filter((c) => c.trim()).length;
    if (!owner || tkCalm) {
      b.style.opacity = '';
      return;
    }
    const full = b.textContent, probe = document.createElement('span');
    const upto = (t) => {
        probe.textContent = t;
        b.replaceChildren(probe, full.slice(t.length));
        const wide = probe.offsetLeft - b.offsetLeft + probe.offsetWidth;
        b.textContent = full;
        return 100 - Math.min(100, (wide + 0.3) / b.offsetWidth * 100);
      },
      shut = (x) => `inset(-20% ${x}% -25% -4%)`;
    const total = end + 0.45, frames = [{ clipPath: shut(100), offset: 0 }];
    let seen = 0;
    [...owner].forEach((c, i, chars) => {
      if (!c.trim()) return;
      const at = notes[seen++].at, x = upto(chars.slice(0, i + 1).join('')), before = frames.at(-1).clipPath;
      if (at) frames.push({ clipPath: before, offset: at / total });
      frames.push({ clipPath: shut(x), offset: Math.min(0.99, (at + 0.09) / total) });
    });
    frames.push({ clipPath: frames.at(-1).clipPath, offset: end / total }, { clipPath: shut(-4), offset: 1 });
    frames.forEach((f, i) => {
      if (i) f.offset = Math.max(f.offset, frames[i - 1].offset);
    });
    b.style.opacity = '';
    b.animate(frames, { duration: total * 1000 });
    b.animate([{ filter: 'brightness(1)' }, {
      filter: 'brightness(1.9) drop-shadow(0 0 18px rgba(255,255,255,.7))',
      offset: 0.12,
    }, { filter: 'brightness(1)' }], { duration: 1900, delay: end * 1000 });
    el.animate([{ scale: 1 }, { scale: 1.035, offset: 0.14 }, { scale: 1 }], {
      duration: 1500,
      delay: end * 1000 - 60,
      easing: 'cubic-bezier(.2,.8,.2,1)',
    });
  };
  const blank = () => {
    const b = $('.tk-front .tk-name');
    if (tkCalm) return;
    b.animate([{ opacity: 1 }, { opacity: 0 }], 400);
    b.style.opacity = 0;
  };
  if (name) {
    const c = plan(name);
    near?.strike(c.dir, c.r, c.look);
    settle(name);
  }
  const sunrise = (ms = 2600) => {
    const s = performance.now();
    if (tkCalm) rise = 1;
    else {(function up(t) {
        const p = Math.min(1, Math.max(0, (t - s) / ms));
        rise = 1 - (1 - p) ** 3;
        if (p < 1) requestAnimationFrame(up);
      })(s);}
    if (!raf) {
      t0 = performance.now();
      raf = requestAnimationFrame(paint);
    }
  };
  const speech = (n = 56) =>
    bars ||
    Array.from({ length: n }, (_, i) =>
      0.25 + 0.75 * Math.abs(Math.sin(i * 0.61) * Math.sin(i * 0.17 + 1.1) + 0.3 * Math.sin(i * 2.3)));
  let first = null;
  const print = (video) => {
    first = video;
    const stub = $('.tk-front .tk-stub');
    const n = tkEl('<div class="tk-printed"><b></b><span></span><i class="tk-bars"></i></div>');
    n.querySelector('b').textContent = video.title;
    n.querySelector('span').textContent = video.note;
    speech().forEach((h, i) => {
      const b = document.createElement('i');
      b.style.cssText = `height:${Math.min(1, h) * 100}%;--i:${i}`;
      n.querySelector('.tk-bars').append(b);
    });
    stub.replaceChildren(n);
    if (!tkCalm) {
      n.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], {
        duration: 1500,
        easing: 'steps(34)',
      });
    }
    el.classList.add('done');
  };
  const save = () => {
    const c = document.createElement('canvas'), S = 3, W = 340, H = 560;
    c.width = (W + 80) * S;
    c.height = (H + 80) * S;
    const g = c.getContext('2d');
    g.scale(S, S);
    g.fillStyle = '#050506';
    g.fillRect(0, 0, W + 80, H + 80);
    g.translate(40, 40);
    const shape = new Path2D();
    shape.roundRect(0, 0, W, H, 26);
    const holes = new Path2D();
    holes.addPath(shape);
    for (const x of [0, W]) {
      holes.moveTo(x + 10, 440);
      holes.arc(x, 440, 10, 0, 7);
    }
    g.save();
    g.clip(holes, 'evenodd');
    g.fillStyle = '#0d0d10';
    g.fillRect(0, 0, W, H);
    g.drawImage(front.querySelector('canvas'), 0, 0, W, 330);
    const veil = g.createLinearGradient(0, 220, 0, 330);
    veil.addColorStop(0, 'rgba(13,13,16,0)');
    veil.addColorStop(1, '#0d0d10');
    g.fillStyle = veil;
    g.fillRect(0, 220, W, 111);
    const foil = g.createLinearGradient(24, 300, 316, 380);
    FOIL.forEach((f, i) => foil.addColorStop(i / (FOIL.length - 1), f));
    const put = (t, x, y, f, fill) => {
      g.font = `${f} system-ui, sans-serif`;
      g.fillStyle = fill;
      g.fillText(t, x, y);
    };
    const shown = $('.tk-front .tk-name').textContent;
    let size = 32;
    do {
      g.font = `650 ${size}px system-ui, sans-serif`;
    } while (g.measureText(shown).width > 292 && size-- > 18);
    put(shown, 24, 338, `650 ${size}px`, foil);
    const dim = 'rgba(255,255,255,.62)';
    put($('.tk-front .tk-where').textContent, 24, 361, '400 14px', dim);
    put('Landed at', 24, 392, '400 13px', dim);
    put(stop.time, 24, 413, '600 16px', '#fff');
    put('On', 130, 392, '400 13px', dim);
    put(day, 130, 413, '600 16px', '#fff');
    const cut = (t, w) => {
      while (g.measureText(t).width > w && t.length > 4) t = t.slice(0, -2).trimEnd() + '…';
      return t;
    };
    g.font = '600 15px system-ui, sans-serif';
    if (first) {
      put(cut(first.title, 292), 24, 474, '600 15px', '#fff');
      put(first.note, 24, 494, '400 13px', dim);
      g.fillStyle = foil;
      speech().forEach((h, i) => {
        const b = Math.min(1, h) * 30;
        g.fillRect(24 + i * 5.24, 540 - b, 2.6, b);
      });
    } else {
      put('Your first video', 24, 490, '600 15px', '#fff');
      put('Prints here when you summarize one', 24, 511, '400 13px', dim);
    }
    g.setLineDash([2, 6]);
    g.strokeStyle = 'rgba(255,255,255,.28)';
    g.beginPath();
    g.moveTo(18, 440);
    g.lineTo(W - 18, 440);
    g.stroke();
    g.restore();
    g.setLineDash([]);
    g.strokeStyle = foil;
    g.lineWidth = 1.2;
    g.globalAlpha = 0.6;
    g.stroke(shape);
    g.globalAlpha = 1;
    g.fillStyle = '#050506';
    for (const x of [0, W]) {
      g.beginPath();
      g.arc(x, 440, 10, 0, 7);
      g.fill();
    }
    return new Promise((r) => c.toBlob(r, 'image/png'));
  };
  return {
    el,
    sunrise,
    turn,
    print,
    save,
    stop,
    when,
    label,
    impact,
    write,
    blank,
    get owner() {
      return owner;
    },
    free() {
      dead = true;
      removeEventListener('pointermove', move);
      near?.free();
      far?.free();
    },
  };
}
