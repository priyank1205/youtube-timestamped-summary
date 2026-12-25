// options/pages.js
//
// Four of the five pages: Summary, Asides, Your stats and About. Your AI is in your-ai.js. Each returns
// what goes on the card, and stage.js shows the rest of the window.

import { LOOKS, PENS, PLACES, STYLES, THEMES } from './choices.js';
import { setPref, state, writer } from './state.js';
import { span } from './stats.js';
import { LAMP_MS } from './lamps.js';
import { camera, drawOver, drawPanel, dressPanel, playBeat, scene, setDay, theTicket, toast, wear } from './stage.js';
import { $, $$, amount, el, iconOf, mark, move, sw } from './shared.js';
import { hang, icons, places, row, seg, smallMoon, SUNS, whenMoon } from './controls.js';
import { liveDock, redraw, resize } from './dock.js';

export const GO =
  '<svg class="to" viewBox="0 0 10 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m2 2 6 6-6 6"/></svg>';
/** A page's title, and the line under it. */
export const head = (title, lead) => {
  const parts = [el('<h1></h1>')];
  parts[0].textContent = title;
  if (lead) {
    parts.push(el('<p class="lead"></p>'));
    parts[1].textContent = lead;
  }
  return parts;
};
export const back = (to) => {
  const b = el(
    '<button type="button" class="back"><svg viewBox="0 0 10 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2 2 8l6 6"/></svg>Back</button>',
  );
  b.onclick = to;
  return b;
};
const nameIn = (list, value) => list.find(([key]) => key === value)[1];
const replay = () => {
  chrome.runtime.sendMessage({ action: 'REPLAY_WALKTHROUGH' })?.catch?.(() => {});
};

function looks() {
  const title = el('<div class="called"></div>'),
    f = el(
      '<div class="looks"><div class="moons" role="radiogroup" aria-label="Look"></div><div class="pens" role="radiogroup" aria-label="Pen"></div></div>',
    ),
    moons = $('.moons', f),
    pens = $('.pens', f);
  for (const [k, c] of PENS) {
    const b = el(
      k === 'video'
        ? '<button type="button" role="radio" class="match"></button>'
        : '<button type="button" role="radio"><i></i></button>',
    );
    b.dataset.v = k;
    if (k === 'video') b.textContent = c;
    else {
      b.setAttribute('aria-label', k);
      $('i', b).style.setProperty('--pen', c);
    }
    b.onclick = () => {
      setPref('pen', k);
      mark(pens, k);
      dressPanel();
    };
    pens.append(b);
  }
  mark(pens, state.prefs.pen);
  move(pens);
  let named = '';
  const name = (k) => {
    if (k === named) return;
    const n = el('<div><h1></h1><p class="lead"></p></div>'), old = title.lastElementChild;
    $('h1', n).textContent = nameIn(LOOKS, k);
    $('p', n).textContent = LOOK_LIGHTS[k].note;
    title.append(n);
    if (old) {
      wkMove(old, [{ opacity: 1 }, { opacity: 0, filter: 'blur(6px)' }], { duration: 160 });
      setTimeout(() => old.remove(), 160);
      wkMove(n, [{ opacity: 0, filter: 'blur(8px)', transform: 'translateY(8px)' }, {
        opacity: 1,
        filter: 'none',
        transform: 'none',
      }], { duration: 480, delay: 70 });
    }
    const pen = k === 'marker',
      set = () => {
        pens.classList.toggle('show', pen);
        pens.inert = !pen;
      };
    if (named && pen !== pens.classList.contains('show')) resize(set);
    else set();
    named = k;
  };
  // Pointing shows a look on the real panel, pressing keeps it, leaving puts yours back.
  let timer;
  const soon = (k, ms) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (scene.page !== 'summary') return;
      name(k);
      wear(k);
    }, ms);
  };
  for (const [k, n] of LOOKS) {
    const b = el('<button type="button" role="radio"><i class="moon"></i></button>');
    b.dataset.v = k;
    b.setAttribute('aria-label', `${n}. ${LOOK_LIGHTS[k].note}`);
    hang($('i', b), k);
    b.onpointerenter = (e) => e.pointerType === 'mouse' && soon(k, 110);
    b.onclick = () => {
      setPref('skin', k);
      mark(moons, k);
      soon(k, 0);
      liveDock();
    };
    moons.append(b);
  }
  f.onpointerleave = () => soon(state.prefs.skin, 260);
  move(moons);
  mark(moons, state.prefs.skin);
  name(state.prefs.skin);
  const box = row('Look', 'Point at one to try it', f);
  box.classList.add('first');
  return [title, box];
}

/** The picture in the ticket's own name: a file, made here. */
async function saveTicket(ticket) {
  const url = URL.createObjectURL(await ticket.save()), a = document.createElement('a');
  a.href = url;
  a.download = `${ticket.owner || ticket.stop.name}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('Saved as a picture');
}

const hold = (v) => {
  scene.holding = v;
  resize(() => redraw('time', true));
  camera('space');
  drawOver();
};

export const PAGE = {
  summary() {
    const detail = row(
      'Detail',
      'Points an hour',
      amount(state.prefs.level, (v) => {
        setPref('level', v);
        dressPanel();
        drawPanel(true);
        liveDock();
      }),
    );
    const day = row(
      'Light or dark',
      null,
      icons('Light or dark', SUNS, state.prefs.theme, (v) => {
        setPref('theme', v);
        setDay();
        day.say(nameIn(THEMES, v));
      }),
    );
    day.say(nameIn(THEMES, state.prefs.theme));
    return [...looks(), detail, day];
  },
  asides() {
    const { prefs } = state, about = (v) => PLACES.find(([key]) => key === v)[2];
    const [h, p] = head('Live asides', 'A short note on a name or word the video doesn’t explain, right as it’s said.'),
      top = el('<div class="top"></div>'),
      rest = el('<div class="rest"></div>');
    const pic = places((v) => {
        setPref('place', v);
        resize(() => {
          where.say(about(v));
          show();
        });
        playBeat();
        liveDock();
      }),
      where = row('', null, pic);
    $('header', where).remove();
    where.say(about(prefs.place));
    const how = row(
      'How much',
      null,
      seg('How much to show on the video', STYLES, prefs.style, (v) => {
        setPref('style', v);
        pic.dataset.style = v;
        playBeat(state.prefs.place === 'adaptive' ? 1 : 0);
      }),
    );
    const pics = row(
      'Pictures',
      null,
      sw('Pictures', prefs.pictures, (v) => {
        setPref('pictures', v);
        dressPanel();
        drawPanel();
        playBeat();
      }),
    );
    pics.say('From Wikipedia');
    const show = () => {
      rest.hidden = !state.prefs.asides;
      how.hidden = state.prefs.place === 'panel';
    };
    show();
    rest.append(where, how, pics);
    top.append(
      h,
      sw('Live asides', prefs.asides, (v) => {
        setPref('asides', v);
        resize(show);
        playBeat();
        liveDock();
      }),
    );
    return [top, p, rest];
  },
  time() {
    const S = state.stats;
    if (scene.holding) {
      const own = el(
          '<div class="own"><button type="button" class="btn">Turn it over</button><button type="button" class="btn">Save it</button></div>',
        ),
        [flip, save] = own.children;
      flip.onclick = () => theTicket()?.turn();
      save.onclick = () => theTicket() && saveTicket(theTicket());
      return [
        back(() => hold(false)),
        ...head(
          'Your ticket',
          state.ticket?.name
            ? 'There is one, and the crater on it carries your name.'
            : 'There is one, from where you first landed.',
        ),
        own,
      ];
    }
    if (!S.count) {
      const b = el('<button type="button" class="btn go wide">Play the walkthrough</button>');
      b.onclick = replay;
      return [
        ...head('No summaries yet', 'Each one you make turns on a light on the Moon. The walkthrough shows you how.'),
        b,
      ];
    }
    const n = S.count.toLocaleString(),
      one = S.count === 1,
      big = el('<p class="big tally"><span aria-hidden="true"><i></i><small></small></span></p>'),
      num = $('i', big);
    num.textContent = n;
    $('small', big).textContent = one ? 'summary' : 'summaries';
    big.setAttribute('aria-label', `${n} ${one ? 'summary' : 'summaries'}`);
    big.setAttribute('role', 'img');
    // The number counts along with the lights as they come on.
    if (!wkCalm && S.count > 1) {
      requestAnimationFrame(() => {
        num.style.width = `${num.getBoundingClientRect().width}px`;
        const t0 = performance.now() + 350,
          tick = (t) => {
            const k = Math.max(0, Math.min(1, (t - t0) / LAMP_MS));
            num.textContent = Math.round(S.count * (S.count > 30 ? k ** 1.9 : k)).toLocaleString();
            if (k < 1) requestAnimationFrame(tick);
          };
        tick(t0);
      });
    }
    // Longer totals are newer than the first ones, so an older profile has the time saved but not what it is made of.
    const kept = S.video &&
        el(
          `<div class="kept"><i style="--k:${(S.read / S.video * 100).toFixed(1)}%"></i><p><span><b>${
            span(S.read)
          }</b> of reading</span><span><b>${span(S.video)}</b> of video</span></p></div>`,
        ),
      saved = row('Time saved', span(S.saved), ...(kept ? [kept] : []));
    saved.classList.add('hero');
    const films = Math.round(S.saved / 7200),
      facts = el('<dl class="facts"></dl>'),
      list = [
        [films > 0, 'Films you could watch instead', `About ${films.toLocaleString()}`],
        [S.points, 'Points you can jump to', S.points?.toLocaleString()],
        [S.longest, 'Longest video', span(S.longest)],
        [
          S.since,
          S.since &&
          `Since ${
            new Date(S.since.at).toLocaleDateString(undefined, {
              day: 'numeric',
              month: 'long',
              ...(new Date(S.since.at).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
            })
          }`,
          S.since?.pace,
        ],
      ];
    for (const [there, a, b] of list) {
      if (there) {
        const d = el('<div><dt></dt><dd></dd></div>');
        $('dt', d).textContent = a;
        $('dd', d).textContent = b;
        facts.append(d);
      }
    }
    const has = !!state.ticket,
      t = el(
        '<div class="add"><button type="button"><span class="stub ob ob-time" aria-hidden="true"><i><u></u><s></s><s></s></i></span><span class="who"><b>Your ticket</b><small></small></span></button></div>',
      ),
      tb = $('button', t);
    $('small', t).textContent = has ? 'From your first landing' : 'The walkthrough ends with one';
    tb.append(el(GO));
    tb.onclick = has ? () => hold(true) : replay;
    whenMoon('plain', () => {
      $('.stub i', t).style.setProperty('--pic', `url(${smallMoon('plain')})`);
    });
    return [
      big,
      el(
        `<p class="lead">${
          one ? 'Your first light on the Moon.' : 'Each one is a light on the dark side of the Moon.'
        }</p>`,
      ),
      ...(S.saved ? [saved] : []),
      facts,
      t,
      el(
        `<p class="hint">${
          S.saved ? 'Time saved is an estimate, from reading 200 words a minute. ' : ''
        }Only totals are kept, never what you watched${
          state.ticket?.video ? ', except the first video, which is on your ticket' : ''
        }.</p>`,
      ),
    ];
  },
  about() {
    const w = writer(),
      yours = () => {
        if (!w) return el('<em>Your AI</em>');
        const m = el(`<span class="mark">${iconOf(w)}</span>`);
        m.title = w.name;
        return m;
      },
      f = el('<div class="flow"></div>');
    // The ones that step in get the same words, so they are named here too.
    const others = state.ais.filter((a) => a !== w).map((a) => a.name), or = others.pop();
    const next = or
      ? `. If ${w?.name || 'it'} can’t write, to ${[others.join(', '), or].filter(Boolean).join(' or ')}`
      : '';
    const FLOWS = [
      ['The video’s words', `With its title and description, when you press Generate${next}`, yours(), 'ai'],
      [
        'Names in the asides',
        state.prefs.pictures ? 'To find a picture on Wikipedia' : 'Pictures are off, so Wikipedia isn’t asked',
        el('<span class="mark wiki">W</span>'),
        'wiki',
      ],
      ['Your key or sign-in', 'Only to the AI it belongs to', yours(), 'ai'],
      ['Everything else', 'Your settings, stats and ticket', el('<em>Stays here</em>'), 'none'],
    ];
    for (const [a, b, mark, k] of FLOWS) {
      const d = el('<div><span class="who"><b></b><small></small></span></div>'), over = $('#over');
      $('b', d).textContent = a;
      $('small', d).textContent = b;
      d.append(mark);
      d.onpointerenter = () => {
        $('.arc')?.classList.add('pick');
        $$('.arc g').forEach((g) => g.classList.toggle('on', g.dataset.k === k));
        over.dataset.pick = k;
      };
      d.onpointerleave = () => {
        $('.arc')?.classList.remove('pick');
        delete over.dataset.pick;
      };
      f.append(d);
    }
    const more = (title, lines) => {
      const d = el('<details><summary></summary><dl></dl></details>');
      $('summary', d).textContent = title;
      for (const [a, b] of lines) {
        const l = el('<div><dt></dt><dd></dd></div>');
        $('dt', l).textContent = a;
        $('dd', l).textContent = b;
        $('dl', d).append(l);
      }
      $('summary', d).onclick = (e) => {
        e.preventDefault();
        resize(() => {
          $$('details', d.parentNode).forEach((x) => {
            if (x !== d) x.open = false;
          });
          d.open = !d.open;
        });
      };
      return d;
    };
    const servers = state.ais.filter((a) => a.own).map((a) => {
      try {
        return [new URL(a.provider.endpoint).host, a.name];
      } catch {
        return null;
      }
    }).filter(Boolean);
    const sites = more('Every site it can reach', [
      ['youtube.com', 'The video and its captions'],
      ['generativelanguage.googleapis.com', 'Gemini, with a key'],
      ['api.openai.com', 'ChatGPT and OpenAI'],
      ['auth.openai.com', 'Signing in to ChatGPT'],
      ['api.anthropic.com', 'Claude, with a key'],
      ['wikipedia.org', 'Pictures in asides'],
      ['127.0.0.1', 'This computer, for that sign-in'],
      ...servers,
    ]);
    const known = more('Good to know', [
      ['Your AI works on its maker’s computers', 'A key or sign-in kept here doesn’t change that.'],
      ['When one AI can’t, the next one gets the words', 'In the order on Your AI, for members-only videos too.'],
      ['Captions come from the page you’re on', 'They stay in its memory and are gone when you leave it.'],
      ['Your own server', 'The browser asks you first, for that one address.'],
    ]);
    known.classList.add('notes');
    const links = el(
      '<div class="links"><button type="button"><b>Replay the walkthrough</b><svg viewBox="0 0 24 24"><path d="M8 5.500v13l10.500-6.500z" fill="currentColor"/></svg></button><a href="mailto:hello@priyank.design"><b>Write to me</b><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M9 7h8v8"/></svg></a></div>',
    );
    $('button', links).onclick = replay;
    links.prepend(sites, known);
    const version = el('<p class="hint"></p>');
    version.textContent = `Version ${chrome.runtime.getManifest().version}. Free, and made with ♥ by Priyank.`;
    return [
      ...head('What leaves this browser', 'Only what your AI needs, straight from here to it. I never see any of it.'),
      f,
      links,
      version,
    ];
  },
};
