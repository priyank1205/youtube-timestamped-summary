// popup/popup.js
//
// The toolbar popup: what has been made, who writes, and the two things people change while they watch.
// Everything else is a press away in settings, which this shares its data and controls with.
//
// It is a page of the extension, so it may read the store that holds the keys. It never shows one.

import { connectChoices, PROBLEM_KEY } from '../background/connect.js';
import { letWrite } from '../options/ais.js';
import { $, amount, clockOf, el, iconOf, openMenu, SKIES, sw } from '../options/shared.js';
import { refresh, setPref, state, writer } from '../options/state.js';
import { span } from '../options/stats.js';
import { keep, showMoon } from './moon.js';

const GO =
  '<svg class="to" viewBox="0 0 10 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 2 6 6-6 6"/></svg>';
const DOWN =
  '<svg viewBox="0 0 16 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m2 2 6 6 6-6"/></svg>';
const KEY =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="8" cy="14.500" r="4"/><path d="M11 11.600 19 4M16 7l2.600 2.600"/></svg>';

const pop = $('#pop');
let choices = [], problem = '';

function openTab(url) {
  chrome.tabs.create({ url });
  window.close();
}
const settings = (hash = '') => openTab(chrome.runtime.getURL('options/options.html') + hash);

/* ---- the top ---- */
function made() {
  const { count, saved } = state.stats,
    w = writer(),
    b = el('<button type="button" class="made"><b></b><span></span></button>'),
    words = (title, text = '') => {
      b.classList.add('words');
      $('b', b).textContent = title;
      const s = $('span', b);
      s.textContent = text;
      s.hidden = !text;
    };
  if (!state.ais.length) {
    words('Who should write your summaries?');
    // The first time it is opened, it says what it is.
    b.prepend(el('<i>Timestamped Summary</i>'));
    return still(b);
  }
  if (!count) {
    if (!w) {
      words('Almost ready', 'One thing to put right first.');
      return still(b);
    }
    words(`${w.name} is ready`, 'Open any video on YouTube.\nThe panel is beside it.');
    b.onclick = () => openTab('https://www.youtube.com/');
    return b;
  }
  $('b', b).textContent = count.toLocaleString();
  b.classList.toggle('many', count > 9999);
  $('span', b).textContent = `${count === 1 ? 'summary' : 'summaries'}${saved ? `\n${span(saved)} saved` : ''}`;
  b.setAttribute('aria-label', `${$('b', b).textContent} ${$('span', b).textContent.replace('\n', ', ')}. Your stats`);
  b.onclick = () => settings('#time');
  return b;
}
// The same thing, when there is nothing to press.
function still(b) {
  const d = el('<div></div>');
  d.className = b.className;
  d.append(...b.childNodes);
  return d;
}

/* ---- who writes ---- */
// Within a day the hour says enough, and fits on the line.
const soon = (time) => clockOf(time).replace(/^tomorrow, /, time - Date.now() < 864e5 ? '' : 'tomorrow, ');
const troubleWith = ({ name, bad, until }) =>
  ({
    used: until ? `${name} is back ${soon(until)}` : `${name} is used up for now`,
    out: `${name} is signed out`,
    key: `${name} needs a new key`,
    helper: `${name}’s app wasn’t found`,
    blocked: `${name} isn’t allowed yet`,
    plan: `${name} can’t use this plan`,
    silent: `${name} isn’t answering`,
  })[bad];

function writes() {
  const { ais } = state,
    first = ais[0],
    w = writer(),
    next = ais.find((a) => a !== w && !a.bad),
    line = el('<div class="ln"><span class="mark"></span><span class="who"><b></b><small></small></span></div>'),
    say = $('small', line);
  $('.mark', line).innerHTML = iconOf(w || first);
  $('b', line).textContent = w ? `${w.name} writes` : 'Nobody can write';
  say.textContent = w !== first ? troubleWith(first) : next ? `If it can’t, ${next.name} does` : w.kind;
  if (w !== first && first.bad !== 'used') {
    say.className = 'bad';
    line.append(press('Fix', () => settings(`#ai=${encodeURIComponent(first.id)}`)));
  } else if (!w) {
    line.append(press('Add an AI', () => settings('#ai')));
  } else if (next) {
    const b = el(`<button type="button" class="val" aria-haspopup="menu"><span>Switch</span>${DOWN}</button>`);
    b.setAttribute('aria-label', `Switch from ${w.name} to another AI`);
    b.onclick = () => openMenu(b, ais.filter((a) => !a.bad).map((a) => [a.name, () => makeWriter(a), a === w]));
    line.append(b);
  }
  return line;
}
async function makeWriter(a) {
  await letWrite(a.id, state.ais);
  await refresh();
  draw();
  $('.ln .val')?.focus({ preventScroll: true });
}
function press(text, fn) {
  const b = el('<button type="button" class="btn go"></button>');
  b.textContent = text;
  b.onclick = fn;
  return b;
}

/* ---- connecting the first one ---- */
function connect() {
  const box = el('<div class="add"></div>');
  for (const { id, name, note, icon } of [...choices, { name: 'I have an API key', note: 'From any AI', icon: KEY }]) {
    const b = el(
      `<button type="button"><span class="mark">${icon}</span><span class="who"><b>${name}</b><small>${note}</small></span>${GO}</button>`,
    );
    // A sign-in that failed says why, on the row that tries again.
    if (problem && id === 'chatgpt_subscription') {
      $('small', b).textContent = problem;
      $('small', b).className = 'bad';
    }
    b.onclick = () => {
      if (id !== 'chatgpt_subscription') return settings(id ? `#connect=${id}` : '#key');
      // The popup usually closes as OpenAI's window opens, and comes back when it is done.
      problem = '';
      $('small', b).className = '';
      $('small', b).textContent = 'Finish in the window that opened';
      chrome.runtime.sendMessage({ action: 'SIGN_IN_CHATGPT' })?.catch?.(() => {});
    };
    box.append(b);
  }
  return box;
}

/* ---- all of it ---- */
function draw() {
  const card = el('<div class="card"></div>'),
    foot = el(`<button type="button" class="foot"><span>Settings</span>${GO}</button>`);
  foot.onclick = () => settings();
  if (state.ais.length) {
    const asides = el(
      '<div class="ln"><span class="who"><b>Live asides</b><small>Explains words as they are said</small></span></div>',
    );
    asides.append(sw('Live asides', state.prefs.asides, (on) => setPref('asides', on)));
    card.append(
      writes(),
      el('<div class="cap">Detail<span>Points per hour of video</span></div>'),
      amount(state.prefs.level, (level) => setPref('level', level)),
      asides,
    );
  } else card.append(connect());
  pop.replaceChildren(made(), card, foot);
  dress();
}

// The look's own light, and what early.js needs to open like this next time.
function dress() {
  const { skin, theme } = state.prefs, root = document.documentElement;
  root.toggleAttribute(
    'dark',
    theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches),
  );
  const style = {
    '--key': `rgb(${LOOK_LIGHTS[skin].key.map((v) => Math.round(Math.min(1, v) * 255)).join(' ')})`,
    '--d1': SKIES[skin][0],
    '--d2': SKIES[skin][1],
    '--tall': `${pop.offsetHeight}px`,
  };
  for (const [name, value] of Object.entries(style)) root.style.setProperty(name, value);
  keep({ style });
  try {
    localStorage.theme = theme;
  } catch { /* It only saves a flash the next time. */ }
  showMoon($('#sky'), skin, state.ais.length ? state.stats.count : 0).catch((err) =>
    console.warn('No Moon here:', err?.message)
  );
}

async function start() {
  [choices, problem] = await Promise.all([
    connectChoices(),
    chrome.storage.session.get(PROBLEM_KEY).then((s) => s[PROBLEM_KEY] || ''),
    refresh(),
  ]);
  if (problem) chrome.storage.session.remove(PROBLEM_KEY);
  draw();
  // An AI connected, or a summary made, while this is open.
  chrome.storage.onChanged.addListener(async (_, area) => {
    if (area !== 'local') return;
    const changed = await refresh();
    if (changed.ais || changed.stats || changed.prefs) draw();
  });
}
start();
