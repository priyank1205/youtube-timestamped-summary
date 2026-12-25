// popup/moon.js
//
// The Moon behind the popup: yours, in your look's light, with a town for every summary. A popup has to be
// there at once, so it opens with a picture taken last time. Only when something is different is the real one
// drawn, over that picture: the lights that are new come on, another picture is taken, and it is let go.

import { HERE, landing } from '../options/lamps.js';
import { isDay } from '../options/shared.js';

const WIDE = 348, HIGH = 480, MOST = 3000;

/** Kept from last time: { style, moons: { night, day } }. */
export function kept() {
  try {
    return JSON.parse(localStorage.popup || '{}');
  } catch {
    return {};
  }
}
export function keep(more) {
  try {
    localStorage.popup = JSON.stringify({ ...kept(), ...more });
  } catch { /* No room: it is drawn each time. */ }
}

const load = (file) =>
  new Promise((done, failed) => {
    const s = document.createElement('script');
    s.src = `../scripts/walkthrough/${file}`;
    s.onload = done;
    s.onerror = failed;
    document.head.append(s);
  });

let sky = null, drawn = '';
/** Show the Moon for this look and this many summaries. */
export async function showMoon(host, look, count) {
  const day = isDay(),
    when = day ? 'day' : 'night',
    last = kept().moons?.[when],
    dots = Math.min(2, devicePixelRatio || 1),
    is = [look, count, dots].join();
  if (is === last?.is || is === drawn) return;
  drawn = is;
  sky?.free();
  sky = null;
  if (typeof createSky === 'undefined') {
    await load('moon.js');
    await load('sky.js');
  }
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Without WebGL there is no Moon, and everything else still works.
  const mine = sky = createSky(host, [], { calm });
  if (!mine) return;
  const n = Math.min(MOST, count), l = LOOK_LIGHTS[look], u = HIGH / 2;
  // With a number beside it the Moon is large. Beside a sentence it makes room.
  const [x, y, r] = n ? [258, 82, 88] : [296, 68, 78];
  mine.to({
    x: (x - WIDE / 2) / u,
    y: (u - y) / u,
    z: r / u,
    kr: l.key[0],
    kg: l.key[1],
    kb: l.key[2],
    fr: 0,
    fg: 0,
    fb: 0,
    ecl: 0,
    dia: 0,
    stars: 0.9,
    shine: n ? 0.12 : 0.03,
    lift: 0.5,
    day: day ? 1 : 0,
    ...(n ? { ...HERE, sun: day ? 36 : 52 } : { lat: -14, lon: -30, sun: 78 }),
  }, true);
  const thin = Math.max(1, n / 25), soft = Math.max(1, n * 0.12);
  // The ones that were on last time are on already.
  const was = Math.min(n, last?.is.split(',')[0] === look ? last.count : 0);
  if (n) {
    mine.settle(landing(n), {
      ...HERE,
      high: Math.max(0.62, 2.7 / thin ** 0.36) * rad,
      reach: Math.max(5, 27 / thin ** 0.3) * rad,
      gain: Math.max(0.24, 1 / thin ** 0.34),
      core: Math.max(0.5, 1 / thin ** 0.19),
    });
    mine.grow(was ? was + soft : 0, soft, 1.5);
  }
  await mine.ready;
  if (mine !== sky) return;
  host.classList.add('lit');
  const from = was ? was + soft : 0, to = n + soft, ms = calm || !n || was === n ? 0 : was ? 1100 : 1900;
  const t0 = performance.now() + (ms && 450);
  await new Promise((done) => {
    const step = (t) => {
      const k = ms ? Math.min(1, Math.max(0, (t - t0) / ms)) : 1;
      if (n) mine.grow(from + (to - from) * (was ? k * (2 - k) : k ** 1.6), soft, 1.5);
      if (k < 1 && mine === sky) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
  });
  // Lights fade up by themselves for a moment after the last one is on.
  await new Promise((done) => setTimeout(done, 1300));
  if (mine !== sky) return;
  const picture = mine.picture();
  keep({ moons: { ...kept().moons, [when]: { is, count: n, picture } } });
  // The picture is put under it before it goes, so nothing is seen to change.
  const shown = new Image();
  shown.src = picture;
  await shown.decode().catch(() => {});
  if (mine !== sky) return;
  document.documentElement.style.setProperty('--moon', `url(${picture})`);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (mine !== sky) return;
      mine.free();
      sky = null;
      host.classList.remove('lit');
    })
  );
}
