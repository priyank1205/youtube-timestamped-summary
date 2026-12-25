// The music of the walkthrough. Nothing is recorded: every instrument is made here, so what
// you press is always in tune with what is playing. The score waits on an open chord until
// you land, each time in the list has its own note, each look its own instrument, and the
// letters of your name write a short tune that is only yours.
const SND_BEAT = 60 / 72, SND_STEP = SND_BEAT / 2;
const sndHz = (m) => 440 * 2 ** ((m - 69) / 12);
const sndWait = () =>
  new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 60 }) : setTimeout(r, 0)));
const sndRandom = (h) => () => {
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^= h >>> 16) >>> 0) / 4294967296;
};
// D major without its two restless notes, so any of these sits well on any chord below.
const SND_SCALE = [62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86];
// A name as a tune: every letter is a step up or down from the last, vowels are held.
function nameTune(name) {
  let at = 4;
  const out = [...name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')].filter((c) => c.trim()).map(
    (c, i) => {
      const n = c.codePointAt(0);
      at = i ? at + [1, 2, -1, 1, -2, 3, -1, 2, 1, -3][n % 10] : 3 + (n % 4);
      if (at > 9) at = 18 - at;
      if (at < 1) at = 2 - at;
      return { note: SND_SCALE[at], steps: 'aeiouy'.includes(c) ? 2 : 1 };
    },
  );
  return out;
}
// What plays where. bass and pad are notes; keys is the running figure over sixteen steps.
const D9 = { bass: 38, pad: [57, 61, 64, 66] },
  B11 = { bass: 35, pad: [57, 62, 64, 66] },
  G9 = { bass: 43, pad: [57, 59, 62, 66] },
  A13 = { bass: 45, pad: [55, 59, 62, 64] },
  FS = { bass: 42, pad: [57, 62, 64, 69] },
  E9 = { bass: 40, pad: [55, 59, 62, 66] };
const SND_PARTS = {
  open: { chords: [{ bass: 38, pad: [57, 62, 64] }], pad: 1.2, bright: 900, keys: 0 },
  write: { chords: [D9, G9], pad: 0.75, bright: 1500, keys: 0.8, build: true },
  wait: { chords: [A13], pad: 0.8, bright: 1200, keys: 0, pulse: true },
  theme: { chords: [D9, B11, G9, A13], pad: 1, bright: 3200, keys: 0.85, tune: true },
  rest: { chords: [D9, B11, G9, A13], pad: 0.85, bright: 1900, keys: 0.6 },
  night: { chords: [G9, FS, E9, G9], pad: 0.8, bright: 640, keys: 0, stars: true },
  dawn: { chords: [D9, G9, B11, G9], pad: 1.1, bright: 3800, keys: 0.75, mine: true },
};
const SND_FIGURE = [0, 2, 3, 1, 4, 3, 2, 1, 0, 2, 4, 3, 5, 4, 3, 2];
// The theme: [step, note, steps held] over each chord.
const SND_TUNE = [[[0, 78, 6], [6, 76, 2], [8, 69, 8]], [[0, 74, 3], [3, 76, 1], [4, 78, 6], [10, 81, 6]], [
  [0, 83, 4],
  [4, 81, 2],
  [6, 78, 6],
  [12, 74, 4],
], [[0, 76, 6], [6, 78, 2], [8, 71, 8]]];

// The same tune as a finale: quick enough for a long name, twice over for a very short one.
function nameFinale(name) {
  let notes = nameTune(name || 'moon');
  const count = () => notes.reduce((n, x) => n + x.steps, 0);
  if (count() < 5) notes = [...notes, ...notes.map((x) => ({ ...x, note: x.note + (x.note < 75 ? 12 : 0) }))];
  const steps = count(), pace = Math.min(0.32, 3.3 / steps);
  let s = 0;
  return {
    pace,
    end: steps * pace,
    steps,
    notes: notes.map((x) => {
      const at = s * pace;
      s += x.steps;
      return { note: x.note, at, long: x.steps * pace };
    }),
  };
}

function createSound({ ctx, live = true } = {}) {
  ctx ??= new AudioContext({ latencyHint: 'interactive' });
  const SR = ctx.sampleRate, rnd = sndRandom(20260214), now = () => ctx.currentTime;
  const gain = (v, to) => {
    const g = ctx.createGain();
    g.gain.value = v;
    if (to) g.connect(to);
    return g;
  };
  const filter = (type, f, q, to) => {
    const n = ctx.createBiquadFilter();
    n.type = type;
    n.frequency.value = f;
    n.Q.value = q;
    if (to) n.connect(to);
    return n;
  };
  const buffer = (secs, fill) => {
    const n = Math.ceil(secs * SR), b = ctx.createBuffer(2, n, SR);
    fill(b.getChannelData(0), b.getChannelData(1), n);
    return b;
  };

  // The desk: music and touches meet in one room, and a soft ceiling keeps the loudest moment gentle.
  const out = gain(live ? 0 : 1, ctx.destination), ceiling = ctx.createWaveShaper(), curve = new Float32Array(4097);
  for (let i = 0; i < 4097; i++) {
    const x = i / 2048 - 1, a = Math.abs(x) * 1.6;
    curve[i] = Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.3 * Math.tanh((a - 0.6) / 0.3));
  }
  ceiling.curve = curve;
  ceiling.oversample = '2x';
  ceiling.connect(out);
  const desk = filter('highpass', 30, 0.6, gain(0.56 / 1.6, ceiling)),
    room = ctx.createConvolver(),
    roomOut = gain(0.95, desk);
  room.connect(filter('highpass', 170, 0.5, roomOut));
  const music = gain(1, desk),
    musicRoom = gain(1, room),
    pads = filter('lowpass', 500, 0.4, null),
    padGain = gain(0, music);
  pads.connect(padGain);
  const padRoom = gain(0.5, musicRoom);
  padGain.connect(padRoom);
  const keys = gain(1, music), keysRoom = gain(0.42, musicRoom);
  keys.connect(keysRoom);
  const touch = gain(1, desk), touchRoom = gain(0.55, room);
  touch.connect(touchRoom);
  // Celebrations have their own level, so the biggest chord still has air above it.
  const stage = gain(0.52, desk);
  stage.connect(gain(0.6, room));
  // An echo three steps behind, crossing sides, a little darker each time.
  const echo = gain(0.2),
    left = ctx.createDelay(3),
    right = ctx.createDelay(3),
    sides = ctx.createChannelMerger(2),
    again = gain(0.34),
    dull = filter('lowpass', 1900, 0.3, null);
  left.delayTime.value = right.delayTime.value = SND_STEP * 1.5;
  keys.connect(echo);
  echo.connect(left);
  left.connect(right);
  right.connect(dull);
  dull.connect(again);
  again.connect(left);
  left.connect(sides, 0, 0);
  right.connect(sides, 0, 1);
  const echoOut = gain(0.8, music);
  sides.connect(echoOut);
  echoOut.connect(keysRoom);

  // Instruments.
  const struck = (m, { ratios, level, hold, soft = 0.004, knock = 0, tone = 260, spread = 0.7, secs = 4 }) =>
    buffer(secs, (L, R, n) => {
      const f0 = sndHz(m);
      ratios.forEach((ratio, k) => {
        const f = f0 * ratio;
        if (f > 15000) return;
        const amp = level[k], slow = hold[k];
        for (const [cents, pan] of [[-spread, 0.3], [0.13 * spread, 0.55], [spread * 1.07, 0.72]]) {
          const w = 2 * Math.PI * f * 2 ** (cents / 1200) / SR, c = Math.cos(w), s = Math.sin(w), a = rnd() * 0.5;
          let x = Math.cos(a), y = Math.sin(a);
          const quick = Math.exp(-1 / (SR * slow * 0.3)), long = Math.exp(-1 / (SR * slow));
          let e1 = 0.72 * amp / 3, e2 = 0.28 * amp / 3;
          const pl = Math.cos(pan * 1.571), pr = Math.sin(pan * 1.571);
          for (let i = 0; i < n; i++) {
            const v = y * (e1 + e2);
            L[i] += v * pl;
            R[i] += v * pr;
            const nx = x * c - y * s;
            y = x * s + y * c;
            x = nx;
            e1 *= quick;
            e2 *= long;
          }
        }
      });
      if (knock) {
        let a = 0, b = 0;
        const k = 1 - Math.exp(-2 * Math.PI * tone / SR);
        for (let i = 0; i < SR * 0.09; i++) {
          a += k * (rnd() * 2 - 1 - a);
          b += k * (a - b);
          const v = b * knock * Math.exp(-i / (SR * 0.016));
          L[i] += v;
          R[i] += v;
        }
      }
      const up = SR * soft, down = SR * 0.35;
      let top = 0;
      for (let i = 0; i < n; i++) {
        const g = Math.min(1, i / up), h = Math.min(1, (n - i) / down), v = g * g * (3 - 2 * g) * h;
        L[i] *= v;
        R[i] *= v;
        top = Math.max(top, Math.abs(L[i]), Math.abs(R[i]));
      }
      for (let i = 0; i < n; i++) {
        L[i] *= 0.8 / top;
        R[i] *= 0.8 / top;
      }
    });
  const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
  const KITS = {
    // A piano with felt on its hammers.
    quiet: (m) => {
      const f = sndHz(m), p = range(Math.min(16, Math.floor(7000 / f))), stiff = 0.00018 * 2 ** ((m - 48) / 10);
      return struck(m, {
        ratios: p.map((k) => k * Math.sqrt(1 + stiff * k * k)),
        level: p.map((k) => k ** -0.9 * Math.exp(-k * f / 1900) * (0.25 + Math.abs(Math.sin(Math.PI * k / 7.3)))),
        hold: p.map((k) => 3.4 * 2 ** ((55 - m) / 22) / (1 + (k * f / 1500) ** 1.2)),
        soft: 0.006,
        knock: 1.5,
        secs: m < 60 ? 5 : 4,
      });
    },
    // Glass bowls, slow to speak.
    glow: (m) =>
      struck(m, {
        ratios: [1, 2.002, 3.01, 4.17, 5.43],
        level: [1, 0.35, 0.16, 0.1, 0.05],
        hold: [2.6, 1.9, 1.2, 0.8, 0.5],
        soft: 0.035,
        spread: 3.2,
        secs: 5,
      }),
    // A plucked string, short and dry.
    ink: (m) => {
      const p = range(12);
      return struck(m, {
        ratios: p.map((k) => k * (1 + 0.0002 * k * k)),
        level: p.map((k) => Math.abs(Math.sin(k * 0.62)) / k ** 1.1),
        hold: p.map((k) => 1.1 / k ** 0.8),
        soft: 0.0015,
        knock: 0.7,
        tone: 900,
        spread: 0.3,
        secs: 2.2,
      });
    },
    // An electric piano with its tine.
    studio: (m) =>
      struck(m, {
        ratios: [1, 2, 3, 4, 7.02, 13.8],
        level: [1, 0.42, 0.13, 0.05, 0.045, 0.02],
        hold: [2.4, 1.5, 0.9, 0.6, 0.2, 0.09],
        soft: 0.003,
        spread: 1.8,
        knock: 0.4,
        secs: 4,
      }),
    // Wooden bars under soft mallets.
    cards: (m) =>
      struck(m, {
        ratios: [1, 3.98, 9.6],
        level: [1, 0.2, 0.05],
        hold: [0.75, 0.22, 0.07],
        soft: 0.003,
        knock: 1.3,
        tone: 420,
        spread: 0.5,
        secs: 2,
      }),
    // A thumb piano.
    marker: (m) =>
      struck(m, {
        ratios: [1, 2, 5.42, 8.9],
        level: [1, 0.1, 0.17, 0.05],
        hold: [1.3, 0.8, 0.16, 0.06],
        soft: 0.002,
        knock: 1.2,
        tone: 700,
        spread: 0.6,
        secs: 2.6,
      }),
    // A kettledrum.
    drum: (m) =>
      struck(m, {
        ratios: [1, 1.504, 1.98, 2.44, 2.91],
        level: [1, 0.55, 0.3, 0.2, 0.1],
        hold: [1.5, 1.0, 0.7, 0.45, 0.3],
        soft: 0.002,
        knock: 2.4,
        tone: 330,
        spread: 2,
        secs: 3,
      }),
    // The bell on every time in the list.
    bell: (m) =>
      struck(m, {
        ratios: [1, 2.0, 2.76, 5.4, 8.93],
        level: [1, 0.3, 0.16, 0.09, 0.03],
        hold: [1.7, 1.1, 0.6, 0.22, 0.09],
        soft: 0.002,
        spread: 1.4,
        secs: 3.6,
      }),
  };
  const made = new Map(),
    base = (m) => 38 + Math.round((m - 38) / 3) * 3,
    voice = (kit, m) => {
      const id = kit + base(m);
      if (!made.has(id)) made.set(id, KITS[kit](base(m)));
      return made.get(id);
    };
  // Strings and breath: a whole choir's worth of detune, in a loop without a seam.
  const choir = (m, colour, width) => {
    const N = 1 << 18, re = new Float64Array(N), im = new Float64Array(N), f0 = sndHz(m);
    for (let k = 1; k * f0 < 9000; k++) {
      const f = k * f0,
        a = colour(k, f),
        wide = (2 ** (width / 1200) - 1) * f,
        mid = f * N / SR,
        s = Math.max(1.2, wide * N / SR);
      for (let b = Math.max(1, Math.floor(mid - s * 3)); b < mid + s * 3; b++) {
        const g = a * Math.exp(-(((b - mid) / s) ** 2)) / Math.sqrt(s);
        for (const at of [b, N - b]) {
          const p = rnd() * 6.2832;
          re[at] += g * Math.cos(p);
          im[at] += g * Math.sin(p);
        }
      }
    }
    for (let i = 1, j = 0; i < N; i++) {
      let bit = N >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    for (let len = 2; len <= N; len <<= 1) {
      const w = 2 * Math.PI / len, half = len / 2, cs = new Float64Array(half), sn = new Float64Array(half);
      for (let i = 0; i < half; i++) {
        cs[i] = Math.cos(w * i);
        sn[i] = Math.sin(w * i);
      }
      for (let i = 0; i < N; i += len) {
        for (let k = 0; k < half; k++) {
          const a = i + k, b = a + half, x = re[b] * cs[k] - im[b] * sn[k], y = re[b] * sn[k] + im[b] * cs[k];
          re[b] = re[a] - x;
          im[b] = im[a] - y;
          re[a] += x;
          im[a] += y;
        }
      }
    }
    let sum = 0;
    for (let i = 0; i < N; i++) sum += re[i] * re[i] + im[i] * im[i];
    const v = 0.12 / Math.sqrt(sum / N / 2);
    return buffer(N / SR, (L, R) => {
      for (let i = 0; i < N; i++) {
        L[i] = re[i] * v;
        R[i] = im[i] * v;
      }
    });
  };
  const strings = (k) => k ** -0.95,
    bows = (k, f) => k ** -0.72 * (1 + 0.5 * Math.exp(-(((f - 1500) / 700) ** 2))),
    breath = (k, f) =>
      k ** -0.7 *
      (Math.exp(-(((f - 480) / 260) ** 2)) + 0.5 * Math.exp(-(((f - 1050) / 260) ** 2)) +
        0.34 * Math.exp(-(((f - 2700) / 420) ** 2)) + 0.02);
  const PADS = {},
    hiss = buffer(3, (L, R, n) => {
      for (let i = 0; i < n; i++) {
        L[i] = rnd() * 2 - 1;
        R[i] = rnd() * 2 - 1;
      }
    });
  // The room is large and its high notes die first.
  room.buffer = buffer(4.6, (L, R, n) => {
    for (const ch of [L, R]) {
      let a = 0, b = 0;
      const wait = Math.round(SR * 0.022);
      for (let i = wait; i < n; i++) {
        const t = (i - wait) / SR, k = Math.min(0.95, 0.62 * Math.exp(-t * 0.95) + 0.05);
        a += k * (rnd() * 2 - 1 - a);
        b += k * (a - b);
        ch[i] = b * Math.exp(-t * 1.75) * Math.min(1, t / 0.02 + 0.15) / Math.sqrt(k);
      }
    }
  });
  const ready = (async () => {
    for (const [name, m, c, w] of [['s0', 55, strings, 26], ['b0', 60, breath, 17], ['s1', 64, strings, 22]]) {
      PADS[name] = choir(m, c, w);
      if (live) await sndWait();
    }
    for (const m of [45, 57, 69, 81]) {
      PADS['v' + m] = choir(m, bows, 15);
      if (live) await sndWait();
    }
    for (const m of [38, 44]) {
      voice('drum', m);
      if (live) await sndWait();
    }
    for (const m of [38, 41, 44, 47, 50, 53, 56, 59, 62, 65, 68, 71, 74, 77, 80, 83, 86]) {
      voice('quiet', m);
      if (live) await sndWait();
    }
    for (const m of [62, 65, 68, 71, 74, 77, 80, 83, 86]) {
      voice('bell', m);
      if (live) await sndWait();
    }
  })();

  // The other looks' instruments, made while you are choosing.
  const warm = async () => {
    await ready;
    for (const k of ['glow', 'ink', 'studio', 'cards', 'marker']) {
      for (const m of [62, 65, 68, 71, 74, 77]) {
        voice(k, m);
        await sndWait();
      }
    }
  };

  // Playing.
  const play = (kit, m, t, vel, { to = keys, pan = 0, dark = 1 } = {}) => {
    const s = ctx.createBufferSource(), p = ctx.createStereoPanner(), g = gain(vel, p);
    s.buffer = voice(kit, m);
    s.playbackRate.value = 2 ** ((m - base(m)) / 12);
    p.pan.value = pan;
    p.connect(to);
    s.connect(filter('lowpass', (1500 + 9000 * vel) * dark, 0.2, g));
    s.start(Math.max(t, now()));
  };
  const noise = (
    t,
    secs,
    { type = 'bandpass', from, to, q = 0.8, peak, shape = 0.5, pan = [0, 0], out: dest = touch },
  ) => {
    const s = ctx.createBufferSource(), f = filter(type, from, q, null), g = gain(0), p = ctx.createStereoPanner();
    s.buffer = hiss;
    s.loop = true;
    s.connect(f);
    f.connect(g);
    g.connect(p);
    p.connect(dest);
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + secs);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + secs * shape + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
    p.pan.setValueAtTime(pan[0], t);
    p.pan.linearRampToValueAtTime(pan[1], t + secs);
    s.start(t, rnd() * 2);
    s.stop(t + secs + 0.05);
  };
  const tone = (t, secs, { from, to, fall = secs, peak, rise = 0.004, type = 'sine', out: dest = touch }) => {
    const o = ctx.createOscillator(), g = gain(0, dest);
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + fall);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + rise);
    g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
    o.connect(g);
    o.start(t);
    o.stop(t + secs + 0.05);
  };
  // An orchestra leaning into a chord: it opens as it grows. Used only when there is something to celebrate.
  const lean = (notes, t, { rise, hold: stay = 0, fall = 1.6, level = 1, from = 500, to = 4200, start = 0.08 }) => {
    const f = filter('lowpass', from, 0.3, null), g = gain(0);
    f.connect(g);
    level *= 0.27;
    g.connect(desk);
    g.connect(gain(0.6, room));
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + rise);
    f.frequency.setTargetAtTime(from * 1.6, t + rise + stay, fall / 2);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(level * start, t + Math.min(0.05, rise / 2));
    g.gain.exponentialRampToValueAtTime(level, t + rise);
    g.gain.setTargetAtTime(0, t + rise + stay, fall / 3);
    const each = 1 / Math.sqrt(notes.length);
    for (const m of notes) {
      const home = [45, 57, 69, 81].reduce((a, b) => Math.abs(b - m) < Math.abs(a - m) ? b : a),
        voices = [['v' + home, home, 1], ...(m > 54 && m < 76 ? [['b0', 60, 0.55]] : [])];
      for (const [name, at, v] of voices) {
        const n = ctx.createBufferSource();
        n.buffer = PADS[name];
        n.loop = true;
        n.playbackRate.value = 2 ** ((m - at) / 12);
        n.connect(gain(v * each, f));
        n.start(t, rnd() * 4);
        n.stop(t + rise + stay + fall * 2.2);
      }
    }
  };
  const crash = (t, v) => {
    v *= 0.55;
    noise(t, 3, { type: 'highpass', from: 5200, to: 7600, q: 0.2, peak: 0.05 * v, shape: 0.004 });
    noise(t, 1.4, { from: 3200, to: 5200, q: 0.4, peak: 0.05 * v, shape: 0.004 });
  };
  const drum = (t, m, v) => {
    v *= 0.55;
    play('drum', m, t, v, { to: stage });
    tone(t, 0.9, { from: sndHz(m) * 1.5, to: sndHz(m), fall: 0.06, peak: v * 0.4, out: stage });
  };
  const roll = (t, secs, m, v) => {
    v *= 0.6;
    const n = Math.round(secs / 0.075);
    for (let i = 0; i < n; i++) {
      play('drum', m, t + i * secs / n + rnd() * 0.008, v * (0.12 + 0.88 * (i / n) ** 2), {
        to: stage,
        pan: i % 2 ? 0.12 : -0.12,
        dark: 0.7,
      });
    }
  };
  const HARP = [50, 54, 57, 59, 62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86, 88, 90];
  const harp = (t, secs, v, a = 0, b = HARP.length) =>
    HARP.slice(a, b).forEach((m, i, all) => {
      const k = i / all.length;
      play('quiet', m, t + secs * k ** 0.85, v * (0.5 + 0.5 * k), { to: stage, pan: -0.5 + k });
      if (m > 73) play('bell', m, t + secs * k ** 0.85, v * 0.35, { to: stage, pan: -0.5 + k });
    });
  // Bells falling like confetti after the last chord.
  const glitter = (t, n, v) => {
    for (let i = 0; i < n; i++) {
      const k = rnd();
      play(
        'bell',
        [86, 90, 93, 95, 98][Math.floor(rnd() * 5)] - (rnd() < 0.4 ? 12 : 0),
        t + k * k * 2.6,
        v * (1 - k * 0.7),
        { to: stage, pan: rnd() * 1.6 - 0.8 },
      );
    }
  };
  const slide = (param, v, t, secs) => {
    param.cancelScheduledValues(t);
    param.setTargetAtTime(v, t, secs / 3);
  };

  // The score.
  let part = null, origin = 0, step = 0, held = new Map(), kit = 'quiet', tune = [], quietKeys = 1;
  const hold = (chord, t, first) => {
    const want = new Set(chord ? [chord.bass, ...chord.pad] : []);
    for (const [m, v] of held) {
      if (!want.has(m)) {
        v.g.gain.cancelScheduledValues(t);
        v.g.gain.setTargetAtTime(0, t, 0.75);
        v.s.forEach((s) => s.stop(t + 6));
        held.delete(m);
      }
    }
    for (const m of want) {
      if (held.has(m)) continue;
      const low = m === chord.bass, g = gain(0, pads), s = [];
      for (
        const [name, home, level] of low
          ? [['s0', 55, 0.22]]
          : [[m < 60 ? 's0' : 's1', m < 60 ? 55 : 64, 0.62], ['b0', 60, 0.6]]
      ) {
        const n = ctx.createBufferSource();
        n.buffer = PADS[name];
        n.loop = true;
        n.playbackRate.value = 2 ** ((m - home) / 12);
        n.connect(gain(level, g));
        n.start(t, rnd() * 4);
        s.push(n);
      }
      if (low) {
        const o = ctx.createOscillator();
        o.frequency.value = sndHz(m);
        o.connect(gain(0.1, g));
        o.start(t);
        const o2 = ctx.createOscillator();
        o2.frequency.value = sndHz(m + 12);
        o2.connect(gain(0.085, g));
        o2.start(t);
        s.push(o, o2);
      }
      g.gain.setValueAtTime(0, t);
      g.gain.setTargetAtTime(low ? 0.62 : 0.5, t, first ? 0.45 : 0.9);
      held.set(m, { g, s });
    }
  };
  const SOFT = { quiet: 1, glow: 0.8, ink: 0.75, studio: 0.72, cards: 0.95, marker: 0.85 };
  const beat = (n, t) => {
    const p = SND_PARTS[part],
      bar = Math.floor(n / 16),
      at = n % 16,
      chord = p.chords[bar % p.chords.length],
      late = () => t + rnd() * 0.014;
    if (at === 0) hold(chord, t, n === 0);
    if (p.keys) {
      const notes = [chord.bass + 12, ...chord.pad, chord.pad[1] + 12], grow = p.build ? Math.min(1, (n + 3) / 14) : 1;
      const rest = p.build ? (n % 2 && n < 6) : rnd() < (p.tune || p.mine ? 0.2 : 0.38);
      if (at === 0) play('quiet', chord.bass + 12, late(), 0.24 * p.keys, { dark: 0.8 });
      if (!rest) {
        const m = notes[SND_FIGURE[at] % notes.length] + (p.build && n > 8 ? 12 : 0);
        play(
          kit,
          m < 57 && kit !== 'quiet' ? m + 12 : m,
          late(),
          (at % 4 ? 0.1 : 0.15) * p.keys * grow * SOFT[kit] * quietKeys * (0.8 + rnd() * 0.4),
          { pan: (rnd() - 0.5) * 0.7 },
        );
      }
    }
    if (p.tune && bar % 8 < 4) {
      for (const [s, m] of SND_TUNE[bar % 4]) if (s === at) play(kit, m, late(), 0.3 * SOFT[kit], { pan: 0.08 });
    }
    if (p.pulse && at % 4 === 0) play('quiet', at % 8 ? 76 : 69, late(), 0.1, { pan: at % 8 ? 0.3 : -0.3 });
    if (p.stars && at % 4 === 2 && rnd() < 0.6) {
      play('bell', SND_SCALE[5 + Math.floor(rnd() * 5)] + (rnd() < 0.3 ? 12 : 0), late(), 0.045, {
        pan: rnd() * 1.4 - 0.7,
      });
    }
    // After the crater, the score keeps coming back to your tune.
    if (p.mine && tune.length && bar % 4 === 2 && at === 0) {
      let s = 0;
      for (const x of tune) {
        play('quiet', x.note, t + s * SND_STEP, 0.24);
        s += x.steps;
      }
    }
  };
  const pump = (until) => {
    while (part && origin + step * SND_STEP < until) {
      const t = origin + step * SND_STEP;
      if (t > now() - 0.2) beat(step, Math.max(t, now()));
      step++;
    }
  };
  const go = (name, t = now() + 0.03) => {
    if (part === name) return;
    part = name;
    origin = t;
    step = 0;
    const p = SND_PARTS[name];
    slide(padGain.gain, 0.42 * p.pad, t, 1.6);
    slide(pads.frequency, p.bright, t, 2.4);
    slide(music.gain, 1, t, 0.5);
    slide(musicRoom.gain, 1, t, 0.5);
  };
  const NOTES = [64, 69, 71, 74, 76, 78, 81, 83];

  // What you do, and what it sounds like. t is when.
  const cues = {
    part: (t, name) => go(name, t),
    begin: (t) => {
      [50, 57, 62, 66, 69, 76].forEach((m, i) =>
        play('quiet', m, t + i * 0.035, 0.3 - i * 0.02, { pan: (i - 2.5) * 0.12 })
      );
      tone(t, 0.5, { from: 120, to: 62, fall: 0.12, peak: 0.16 });
      go('write', t + SND_STEP * 2);
    },
    row: (t, n) => play('bell', SND_SCALE[2 + (n % 8)], t, 0.075, { to: touch, pan: 0.45 }),
    written: (t) => {
      [57, 62, 64, 71, 76].forEach((m, i) => play('quiet', m, t + i * 0.07, 0.2));
      go('wait', t + 0.02);
    },
    over: (t, i) => play('bell', NOTES[i % 8], t, 0.085, { to: touch, pan: 0.45 }),
    // A place showing itself, and the light coming close.
    hint: (t, i) => play('bell', NOTES[i % 8], t, 0.03, { to: touch, pan: 0.2 }),
    near: (t) => {
      play('bell', 81, t, 0.05, { to: touch, pan: 0.4 });
      play('bell', 86, t + 0.07, 0.04, { to: touch, pan: 0.45 });
    },
    miss: (t) => {
      tone(t, 0.16, { from: 150, to: 92, fall: 0.07, peak: 0.13 });
      play('cards', 57, t, 0.09, { to: touch, dark: 0.4 });
    },
    // Up the scale with the light, home exactly as it lands.
    comet: (t, { i, first, fly = 0.78 }) => {
      const top = NOTES[i % 8], run = SND_SCALE.filter((m) => m < top).slice(-6);
      run.forEach((m, k) =>
        play('bell', m, t + fly * ((k + 0.3) / run.length) ** 0.75 * 0.94, 0.05 + 0.012 * k, {
          to: touch,
          pan: 0.6 - 0.9 * k / run.length,
        })
      );
      noise(t, fly + 0.12, { from: 500, to: 3600, q: 0.9, peak: 0.03, shape: 0.85, pan: [0.6, -0.2] });
      const hit = t + fly;
      tone(hit, 0.7, { from: 128, to: 52, fall: 0.2, peak: first ? 0.34 : 0.2 });
      noise(hit, 0.5, { type: 'lowpass', from: 1500, to: 160, peak: first ? 0.09 : 0.05, shape: 0.01 });
      play('bell', top, hit, 0.3, { to: touch, pan: -0.1 });
      play('bell', top + 12, hit + 0.02, 0.09, { to: touch, pan: 0.2 });
      if (first) {
        [50, 57, 61, 66].forEach((m, k) => play('quiet', m, hit + k * 0.02, 0.22));
        go('theme', hit);
      }
    },
    press: (t) => {
      play('quiet', 69, t, 0.17, { to: touch });
      play('quiet', 74, t + 0.07, 0.15, { to: touch });
    },
    look: (t, k) => {
      kit = KITS[k] ? k : 'quiet';
      [62, 66, 69, 74].forEach((m, i) =>
        play(kit, m, t + i * 0.075, 0.24 * SOFT[kit], { to: touch, pan: (i - 1.5) * 0.2 })
      );
    },
    found: (t, i) => {
      play('bell', [69, 74, 78][i % 3], t, 0.17, { to: touch, pan: (i - 1) * 0.3 });
    },
    // Connected: up through two chords and home, with the melody arriving on top.
    connected: (t) => {
      const q = 0.3, V = 1;
      part = null;
      hold(null, t);
      slide(music.gain, 0.5, t, 0.5);
      [55, 62, 67, 71].forEach((m, i) => play('quiet', m, t + i * 0.012, 0.3, { to: stage }));
      play('bell', 79, t, 0.15, { to: stage });
      play('bell', 86, t + 0.1, 0.13, { to: stage });
      lean([43, 55, 59, 62, 67, 71], t, {
        rise: 2 * q,
        hold: 0.02,
        fall: 0.5,
        level: 0.9 * V,
        from: 700,
        to: 2200,
        start: 0.25,
      });
      lean([45, 57, 61, 64, 69, 73], t + 2 * q, {
        rise: 2 * q,
        hold: 0.02,
        fall: 0.45,
        level: 1.35 * V,
        from: 1200,
        to: 3400,
        start: 0.4,
      });
      harp(t + 2 * q, 2 * q, 0.2, 2, 13);
      roll(t + 2 * q, 2 * q, 45, 0.34);
      noise(t + q, 3 * q, { type: 'highpass', from: 3000, to: 6500, q: 0.2, peak: 0.045, shape: 0.97 });
      const peak = t + 4 * q;
      lean([38, 50, 57, 62, 66, 69, 74], peak, {
        rise: 0.05,
        hold: 4 * q,
        fall: 2.4,
        level: 1.7 * V,
        from: 2400,
        to: 4800,
        start: 0.7,
      });
      drum(peak, 38, 0.6);
      crash(peak, 0.9);
      [38, 50, 57, 62, 66, 69].forEach((m) => play('quiet', m, peak, 0.42, { to: stage }));
      for (const [s, m, n] of [[0, 71, 2], [2, 73, 1], [3, 76, 1], [4, 78, 2], [6, 81, 1], [7, 83, 1], [8, 86, 4]]) {
        play('quiet', m, t + s * q, 0.42, { to: stage });
        play('bell', m + (s < 8 ? 12 : 0), t + s * q, 0.1, { to: stage, pan: 0.15 });
        lean([m], t + s * q, {
          rise: 0.05,
          hold: n * q - 0.06,
          fall: s === 8 ? 2 : 0.25,
          level: (0.45 + s * 0.05) * V,
          from: 2000,
          to: 5200,
          start: 0.4,
        });
      }
      drum(t + 8 * q, 38, 0.5);
      drum(t + 8 * q, 45, 0.3);
      crash(t + 8 * q, 0.6);
      glitter(t + 8 * q + 0.08, 22, 0.1);
    },
    ticket: (t) => {
      go('night', t);
      noise(t + 0.3, 1.5, { from: 380, to: 1500, q: 0.6, peak: 0.022, shape: 0.6, pan: [-0.4, 0] });
      [74, 78, 81, 86, 83, 88, 93].forEach((m, i) =>
        play('bell', m, t + 0.8 + i * 0.09 + rnd() * 0.03, 0.05, { to: touch, pan: rnd() - 0.5 })
      );
    },
    // The strings open with the light.
    sunrise: (t) => {
      pads.frequency.cancelScheduledValues(t);
      pads.frequency.setTargetAtTime(2800, t, 1.3);
      [62, 69, 74, 78].forEach((m, i) => play('quiet', m, t + 0.5 + i * 0.62, 0.15, { pan: (i - 1.5) * 0.2 }));
    },
    letter: (t, name) => {
      const n = nameTune(name).at(-1);
      if (n) {
        play('quiet', n.note, t, 0.3, { to: touch });
        play('bell', n.note + 12, t, 0.04, { to: touch });
      }
    },
    erase: (t) => play('quiet', 57, t, 0.09, { to: touch, dark: 0.4 }),
    hush: (t) => {
      slide(music.gain, 0.0001, t, 0.55);
      slide(musicRoom.gain, 0.0001, t, 0.4);
      part = null;
      hold(null, t);
      play('bell', 93, t + 0.12, 0.03, { to: touch });
    },
    fall: (t, { secs = 0.62, x = 0 } = {}) => {
      tone(t, secs + 0.02, { from: 1650, to: 370, peak: 0.055, rise: secs * 0.8 });
      noise(t, secs + 0.03, { from: 2600, to: 320, q: 1.1, peak: 0.2, shape: 0.93, pan: [x > 0 ? -0.6 : 0.6, x] });
      noise(t, secs + 0.03, { type: 'lowpass', from: 90, to: 240, peak: 0.22, shape: 0.94 });
    },
    // Wider craters land lower.
    hit: (t, { size = 0.5, x = 0 } = {}) => {
      const low = 44 - 10 * size;
      tone(t, 2.6, { from: 170, to: low, fall: 0.34, peak: 0.62 });
      tone(t, 1.3, { from: 230, to: low * 2, fall: 0.3, peak: 0.24, type: 'triangle' });
      noise(t, 2.4, { type: 'lowpass', from: 3400, to: 90, q: 0.3, peak: 0.42, shape: 0.004 });
      noise(t, 0.12, { type: 'highpass', from: 1800, to: 900, peak: 0.13, shape: 0.02 });
      for (let i = 0; i < 26; i++) {
        const d = 0.16 + (rnd() ** 1.7) * 2;
        play('cards', 88 + Math.floor(rnd() * 14), t + d, 0.05 * (1 - d / 2.4), {
          to: touch,
          pan: Math.max(-1, Math.min(1, x + rnd() * 1.6 - 0.8)),
        });
      }
    },
    // Out of the dust, everyone breathes in.
    rise: (t, secs = 1.1) => {
      lean([45, 57, 61, 64, 69], t, { rise: secs, hold: 0, fall: 0.3, level: 1.5, from: 300, to: 3800, start: 0.03 });
      roll(t + secs * 0.25, secs * 0.75, 45, 0.42);
      harp(t + secs * 0.35, secs * 0.65, 0.22);
      noise(t, secs, { type: 'highpass', from: 2400, to: 7000, q: 0.2, peak: 0.07, shape: 0.97 });
    },
    // Your tune, by the whole orchestra, and home on the last letter.
    yours: (t, name) => {
      const { notes, end, steps, pace } = nameFinale(name);
      tune = nameTune(name || '');
      kit = 'quiet';
      slide(music.gain, 1, t, 0.3);
      slide(musicRoom.gain, 1, t, 0.3);
      const a = Math.max(1, Math.round(steps * 0.38)) * pace, b = Math.max(2, Math.round(steps * 0.72)) * pace;
      for (
        const [at, to, chord, low] of [[0, a, [38, 50, 57, 62, 66, 69], 38], [a, b, [43, 50, 55, 59, 62, 67], 43], [
          b,
          end,
          [45, 52, 57, 61, 64, 69],
          45,
        ]]
      ) {
        lean(chord, t + at, {
          rise: 0.08,
          hold: Math.max(0.05, to - at - 0.1),
          fall: 0.4,
          level: 1.45,
          from: 1800,
          to: 3600,
          start: 0.5,
        });
        drum(t + at, low, 0.5);
        chord.slice(0, 4).forEach((m) => play('quiet', m, t + at, 0.32, { to: stage }));
      }
      crash(t, 1);
      roll(t + b, end - b, 45, 0.3);
      noise(t + b, end - b, { type: 'highpass', from: 3000, to: 7000, q: 0.2, peak: 0.05, shape: 0.97 });
      for (const n of notes) {
        play('quiet', n.note, t + n.at, 0.5, { to: stage });
        play('quiet', n.note + 12, t + n.at, 0.24, { to: stage });
        play('bell', n.note + 12, t + n.at, 0.13, { to: stage, pan: 0.15 });
        lean([n.note, n.note + 12], t + n.at, {
          rise: 0.05,
          hold: Math.max(0.02, n.long - 0.05),
          fall: 0.25,
          level: 0.95,
          from: 2200,
          to: 5600,
          start: 0.45,
        });
      }
      const home = t + end;
      lean([38, 50, 57, 62, 66, 69, 74, 78, 86], home, {
        rise: 0.05,
        hold: 1.7,
        fall: 3.2,
        level: 2.1,
        from: 2600,
        to: 5800,
        start: 0.7,
      });
      drum(home, 38, 0.75);
      drum(home + pace, 45, 0.35);
      drum(home + pace * 2, 38, 0.55);
      crash(home, 1.3);
      [38, 45, 50, 57, 62, 66, 69, 74].forEach((m) => play('quiet', m, home, 0.46, { to: stage }));
      [74, 78, 81, 86].forEach((m, i) => play('bell', m, home + i * 0.07, 0.17, { to: stage }));
      glitter(home + 0.1, 40, 0.11);
      go('dawn', home);
    },
    turn: (t, back) => {
      noise(t, 0.34, { from: 900, to: 3200, q: 0.7, peak: 0.05, shape: 0.4, pan: back ? [-0.4, 0.4] : [0.4, -0.4] });
      (back ? [78, 74, 71] : [71, 74, 78]).forEach((m, i) => play('bell', m, t + 0.09 + i * 0.1, 0.09, { to: touch }));
    },
    save: (t) => [78, 81, 86, 90].forEach((m, i) => play('bell', m, t + i * 0.055, 0.1, { to: touch })),
    print: (t, name) => {
      for (let i = 0; i < 34; i++) {
        noise(t + i * 1.5 / 34, 0.022, {
          from: 2300 + (i % 3) * 260,
          to: 1500,
          q: 2,
          peak: 0.055,
          shape: 0.1,
          pan: [-0.7 + i * 0.012, -0.7 + i * 0.012],
        });
      }
      let s = 0;
      for (const x of nameTune(name || 'moon')) {
        play('quiet', x.note, t + 1.65 + s * SND_STEP * 0.8, 0.3, { to: touch, pan: -0.3 });
        s += x.steps;
      }
      play('quiet', 74, t + 1.65 + s * SND_STEP * 0.8, 0.26, { to: touch });
      play('quiet', 66, t + 1.65 + s * SND_STEP * 0.8, 0.2, { to: touch });
    },
    leave: (t) => {
      [50, 57, 62, 66, 69, 74, 78].forEach((m, i) => play('quiet', m, t + i * 0.05, 0.26));
      noise(t + 0.2, 0.7, { from: 700, to: 2800, q: 0.7, peak: 0.035, shape: 0.7, pan: [-0.3, 0.6] });
    },
  };
  if (!live) return { ready, cues, pump, now };

  // Browsers keep a page silent until you touch it, so the score starts then, or at once if it may.
  let on = true, gone = false, wish = null;
  try {
    on = localStorage.getItem('walk-sound') !== 'off';
  } catch {}
  const level = () => slide(out.gain, on && !document.hidden ? 0.9 : 0, now(), 0.35),
    timer = setInterval(() => pump(now() + 0.3), 60);
  const awake = () =>
    ctx.state === 'running'
      ? Promise.resolve(true)
      : Promise.race([ctx.resume().then(() => true), new Promise((r) => setTimeout(r, 400, false))]);
  const cue = async (name, arg) => {
    if (gone) return;
    if (name === 'part') wish = arg;
    const asked = performance.now();
    if (!await awake()) return;
    await ready;
    if (gone || performance.now() - asked > 700 && !/part|begin|written|yours|connected/.test(name)) return;
    if (name !== 'part') wish = null;
    else if (wish !== arg) return;
    cues[name](now() + 0.012, arg);
  };
  const wake = () => {
    if (ctx.state !== 'running') {
      ctx.resume().then(() => {
        if (wish) cue('part', wish);
      });
    }
  };
  addEventListener('pointerdown', wake, true);
  addEventListener('keydown', wake, true);
  document.addEventListener('visibilitychange', level);
  awake().then(level);
  ctx.onstatechange = level;
  // The strings open up as the light gets closer.
  let lightNow = 0;
  const lightUp = (k) => {
    if (gone || part !== 'open' || Math.abs(k - lightNow) < 0.03 || ctx.state !== 'running') return;
    lightNow = k;
    const p = SND_PARTS.open;
    pads.frequency.setTargetAtTime(p.bright * (1 + 3.4 * k), now(), 0.12);
    padGain.gain.setTargetAtTime(0.42 * p.pad * (1 + 0.7 * k), now(), 0.15);
  };
  return {
    cue,
    ctx,
    ready,
    light: lightUp,
    warm,
    get part() {
      return part;
    },
    get on() {
      return on;
    },
    toggle() {
      on = !on;
      try {
        localStorage.setItem('walk-sound', on ? 'on' : 'off');
      } catch {}
      wake();
      level();
      return on;
    },
    end(secs = 1.2) {
      if (gone) return;
      gone = true;
      clearInterval(timer);
      removeEventListener('pointerdown', wake, true);
      removeEventListener('keydown', wake, true);
      document.removeEventListener('visibilitychange', level);
      ctx.onstatechange = null;
      slide(out.gain, 0, now(), secs);
      setTimeout(() => ctx.close().catch(() => {}), secs * 1000 + 400);
    },
  };
}
