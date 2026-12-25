// options/lamps.js
//
// Your summaries, counted on the Moon: one light on its dark side for each. They settle the way people do,
// near each other, along the shores of the seas and round the rims of craters, so a few are a village and a
// few thousand draw the map of the Moon. A light never moves once it is there.

export const HERE = { lat: -6, lon: -24 };
export const LAMP_MS = 2200;
const LAMP_MOST = 12000;
export const landing = (n) => {
  let s = 20260725;
  const rnd = () => {
    s = s + 0x6d2b79f5 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    apart = (a, b) => Math.acos(Math.min(1, dot(a, b))) / rad;
  const seas = SEAS.map(([a, b, r]) => [dirOf(a, b), r * rad]),
    rims = CRATERS.filter((c) => c[2] > 0.9).map(([a, b, r]) => [dirOf(a, b), r]),
    mid = dirOf(HERE.lat, HERE.lon);
  // Which way the Sun is, so everyone settles where it is night.
  const l = Math.hypot(mid[2], mid[0]),
    E = [mid[2] / l, 0, -mid[0] / l],
    U = [mid[1] * E[2] - mid[2] * E[1], mid[2] * E[0] - mid[0] * E[2], mid[0] * E[1] - mid[1] * E[0]],
    L = [0.565, 0.483, -0.669],
    sun = [0, 1, 2].map((k) => E[k] * L[0] + U[k] * L[1] + mid[k] * L[2]);
  // The same ragged coast the ground is drawn with (SKY_MAP), so the lights stop where the seas start.
  const fr = (x) => x - Math.floor(x),
    hash = (x, y, z) => {
      x = fr(x * 0.1031);
      y = fr(y * 0.103);
      z = fr(z * 0.0973);
      const d = x * (y + 33.33) + y * (x + 33.33) + z * (z + 33.33);
      x += d;
      y += d;
      z += d;
      return fr((x + y) * z);
    };
  const noise = (x, y, z) => {
    const X = Math.floor(x),
      Y = Math.floor(y),
      Z = Math.floor(z),
      e = (t) => t * t * (3 - 2 * t),
      u = e(x - X),
      v = e(y - Y),
      w = e(z - Z);
    let r = 0;
    for (let k = 0; k < 8; k++) {
      const a = k & 1, b = k >> 1 & 1, c = k >> 2;
      r += (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w) * hash(X + a, Y + b, Z + c);
    }
    return r;
  };
  const fbm = (p, f, o, n) => {
    let a = 0.5, r = 0, x = p[0] * f + o, y = p[1] * f + o, z = p[2] * f + o;
    for (let i = 0; i < 5; i++) {
      r += a * (i < n ? noise(x, y, z) : 0.5);
      x = x * 2.03 + 7;
      y = y * 2.03 + 7;
      z = z * 2.03 + 7;
      a *= 0.5;
    }
    return r;
  };
  const ease = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const sea = (p) => {
    const w = (fbm(p, 2.6, 2, 4) - 0.5) * 0.62 + (fbm(p, 8, 3, 2) - 0.5) * 0.3;
    let s = 0;
    for (const [d, r] of seas) {
      const k = Math.acos(Math.min(1, dot(p, d)));
      if (k < r * 2 + 0.3) s = 1 - (1 - s) * (1 - ease(r * 1.16 + 0.02, r * 0.86 - 0.014, k + w * (0.4 + r * 3)));
    }
    return s;
  };
  // How good a place is to live: the coast, then the rim of a crater, then inland. Some country stays empty.
  const worth = (p) => {
    const s = sea(p);
    let rim = 0;
    for (const [d, r] of rims) {
      const k = apart(p, d) - r * 1.1;
      if (k < 3) rim = Math.max(rim, Math.exp(-((k / 0.7) ** 2)));
    }
    return (0.015 + (1 - s) ** 2 * 0.2 + 0.9 * Math.exp(-(((s - 0.3) / 0.24) ** 2)) + 0.45 * rim) *
      (0.2 + ease(0.36, 0.62, fbm(p, 4.6, 9, 3)));
  };
  const off = (p, deg) => {
    const t = rnd() * 6.2832,
      a = deg * rad,
      u = Math.abs(p[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0],
      l = Math.hypot(p[1] * u[2] - p[2] * u[1], p[2] * u[0] - p[0] * u[2], p[0] * u[1] - p[1] * u[0]),
      e = [(p[1] * u[2] - p[2] * u[1]) / l, (p[2] * u[0] - p[0] * u[2]) / l, (p[0] * u[1] - p[1] * u[0]) / l],
      f = [p[1] * e[2] - p[2] * e[1], p[2] * e[0] - p[0] * e[2], p[0] * e[1] - p[1] * e[0]];
    return [0, 1, 2].map((k) => p[k] * Math.cos(a) + (e[k] * Math.cos(t) + f[k] * Math.sin(t)) * Math.sin(a));
  };
  const at = [], out = new Float32Array(n * 4), cells = new Map(), cell = (p, k) => Math.floor(p[k] / 0.0175 + 500);
  const free = (p, gap) => {
    const c = Math.cos(gap * rad);
    if (gap > 1) return at.every((q) => dot(p, q) < c);
    const [x, y, z] = [cell(p, 0), cell(p, 1), cell(p, 2)];
    for (let i = -1; i < 2; i++) {
      for (let j = -1; j < 2; j++) {
        for (let k = -1; k < 2; k++) {
          for (const q of cells.get((x + i) * 1e6 + (y + j) * 1e3 + z + k) || []) if (dot(p, q) >= c) return false;
        }
      }
    }
    return true;
  };
  for (let i = 0; i < n; i++) {
    const wide = Math.max(0.42, 9.5 / Math.sqrt(1 + i * 0.36));
    let best = null, most = -1;
    // A few places are looked at and the best one is taken; most look near a light that is already there.
    for (let k = 0, seen = 0; k < 60 && seen < (i < 1500 ? 8 : 4); k++) {
      const gap = wide * (0.42 + 1.1 * rnd() ** 1.6),
        near = at.length > 2 && rnd() < 0.55 ? at[Math.floor(rnd() ** 1.6 * at.length)] : null,
        p = near
          ? off(near, gap * (1.02 + 1.8 * rnd() ** 2 / (0.2 + rnd())))
          : off(mid, Math.acos(1 - rnd() * (i ? 0.74 : 0.05)) / rad);
      if (dot(p, mid) < 0.24 || dot(p, sun) > -0.14 || !free(p, gap)) continue;
      seen++;
      const w = worth(p) * (0.55 + 0.9 * rnd());
      if (w > most) {
        most = w;
        best = p;
      }
    }
    const p = best || off(mid, Math.acos(1 - rnd() * 0.5) / rad);
    at.push(p);
    const key = cell(p, 0) * 1e6 + cell(p, 1) * 1e3 + cell(p, 2);
    cells.has(key) ? cells.get(key).push(p) : cells.set(key, [p]);
    // The first to arrive grow into the big towns. Everyone since is smaller, and most are very small.
    out.set([
      ...p,
      Math.min(3, 0.36 / Math.sqrt(0.03 + rnd() * 0.97)) * (1 + 1.1 * Math.exp(-i / 14) + 0.5 * Math.exp(-i / 90)) *
      Math.max(0.3, (1 + n / 200) ** -0.28),
    ], i * 4);
  }
  return out;
};
export function createLamps(sky, stage, count) {
  const n = Math.min(LAMP_MOST, count), thin = Math.max(1, n / 25), lean = { x: 0, y: 0, tx: 0, ty: 0 };
  let live = true, t0 = 0;
  sky.settle(landing(n), {
    ...HERE,
    high: Math.max(0.62, 2.7 / thin ** 0.36) * rad,
    reach: Math.max(5, 27 / thin ** 0.3) * rad,
    gain: Math.max(0.24, 1 / thin ** 0.34),
    core: Math.max(0.68, 1.5 / thin ** 0.19),
  });
  const point = (e) => {
    lean.tx = (e.clientX / innerWidth - 0.6) * 16;
    lean.ty = (e.clientY / innerHeight - 0.5) * 12;
  };
  if (!wkCalm) addEventListener('pointermove', point, { passive: true });
  const step = (t) => {
    if (!live) return;
    requestAnimationFrame(step);
    if (document.hidden || !stage.classList.contains('lit')) return;
    t0 ||= t + 350;
    lean.x += (lean.tx - lean.x) * 0.06;
    lean.y += (lean.ty - lean.y) * 0.06;
    if (!wkCalm) sky.to({ lat: HERE.lat + lean.y, lon: HERE.lon - lean.x });
    // One, then a few, then all at once, as places do.
    const soft = Math.max(1, n * 0.12), k = wkCalm ? 1 : Math.min(1, Math.max(0, (t - t0) / LAMP_MS));
    sky.grow((n + soft) * (n > 30 ? k ** 1.9 : k), soft, wkCalm ? 1.5 : 1.5 + 0.35 * Math.sin(t / 700));
  };
  requestAnimationFrame(step);
  return {
    free() {
      live = false;
      removeEventListener('pointermove', point);
      sky.leave();
    },
  };
}
