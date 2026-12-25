// Live asides: which aside is up, when, and for how long. The clock runs here
// against a made-up video and a view that only takes notes.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAsideClock, asideReadSeconds, ASIDE_OBSTACLES } = require('../scripts/live-asides.js');

const LIST = [
  { term: 'Jacobins', explanation: 'A radical political club.', sec: 100 },
  { term: 'Robespierre', explanation: 'A leading Jacobin.', sec: 102 },
  { term: 'Napoleon', explanation: 'A French general.', sec: 200 }
];

function setup({ stay = 8, full = false, room = () => true } = {}) {
  const listeners = {};
  const video = {
    currentTime: 0, paused: false, playbackRate: 1, seeking: false, ended: false, ad: false,
    closest() { return this.ad ? {} : null; },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    removeEventListener: (type) => { delete listeners[type]; }
  };
  const log = [];
  const prepared = [];
  const state = { time: 0, held: false, up: null };
  const view = {
    show: (aside) => { if (!room(aside)) return 0; state.up = aside.term; log.push(aside.term); return stay; },
    rest: () => { state.up = null; return 0; },
    hide: () => { state.up = null; },
    held: () => state.held, reading: () => full && !!state.up,
    played() {}, settle() {}, prepare: (aside) => prepared.push(aside.term)
  };
  const clock = createAsideClock({ video, view, now: () => state.time });
  clock.setAsides(LIST);
  const send = (type) => listeners[type]?.({ type });
  // Plays on, a quarter of a second at a time, as the browser reports it.
  const play = (seconds) => {
    for (let i = 0; i < seconds * 4; i++) { video.currentTime += 0.25; state.time += 0.25; send('timeupdate'); }
  };
  const jump = (to) => { video.currentTime = to; send('seeked'); };
  return { video, state, log, prepared, clock, send, play, jump, listeners };
}

test('an aside comes up as its word is said, and leaves by itself', () => {
  const s = setup();
  s.jump(195);
  s.play(4);
  assert.equal(s.state.up, null);
  s.play(1.5);
  assert.equal(s.state.up, 'Napoleon');
  s.play(6);
  assert.equal(s.state.up, 'Napoleon');
  s.play(3);
  assert.equal(s.state.up, null);
});

test('jumping around never sets off the ones that were skipped', () => {
  const s = setup();
  s.play(5);
  s.jump(150);
  s.play(5);
  s.jump(20);
  s.play(5);
  assert.deepEqual(s.log, []);
});

test('it does not leave while it is being read or the video is paused', () => {
  const s = setup();
  s.jump(198);
  s.play(3);
  s.state.held = true;
  s.play(60);
  assert.equal(s.state.up, 'Napoleon');
  s.state.held = false;
  s.video.paused = true;
  s.state.time += 600;
  s.video.paused = false;
  s.send('play');
  s.play(1);
  assert.equal(s.state.up, 'Napoleon', 'the pause was not reading time');
});

test('a word makes way for the next, an open aside is read out first', () => {
  const words = setup();
  words.jump(98);
  words.play(6);
  assert.equal(words.state.up, 'Jacobins');
  words.play(2);
  assert.equal(words.state.up, 'Robespierre');

  const open = setup({ stay: 9, full: true });
  open.jump(98);
  open.play(9);
  assert.equal(open.state.up, 'Jacobins');
  open.play(3);
  assert.equal(open.state.up, 'Robespierre');
});

test('pausing brings back the last one, unless it was sent away', async () => {
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const s = setup();
  const pause = async () => { s.video.paused = true; s.send('pause'); await wait(400); };
  s.jump(198);
  s.play(15);
  assert.equal(s.state.up, null);
  await pause();
  assert.equal(s.state.up, 'Napoleon');
  s.clock.dismiss();
  await pause();
  assert.equal(s.state.up, null);
  s.clock.stop();
});

test('one brought back by a pause leaves soon after the video plays on', async () => {
  const s = setup();
  s.jump(198);
  s.play(15);
  s.video.paused = true;
  s.send('pause');
  await new Promise((done) => setTimeout(done, 400));
  assert.equal(s.state.up, 'Napoleon');
  s.video.paused = false;
  s.send('play');
  s.play(1);
  assert.equal(s.state.up, 'Napoleon');
  s.play(1);
  assert.equal(s.state.up, null);
  s.clock.stop();
});

test('what an aside needs is fetched ahead of its word, never all at once', () => {
  const s = setup();
  s.jump(60);
  assert.deepEqual([...new Set(s.prepared)], ['Jacobins', 'Robespierre']);
  s.jump(150);
  assert.deepEqual([...new Set(s.prepared)], ['Jacobins', 'Robespierre', 'Napoleon']);
});

test('nothing shows over an ad, and one without room is let go', () => {
  const s = setup();
  s.jump(198);
  s.play(3);
  s.video.ad = true;
  s.play(1);
  assert.equal(s.state.up, null);

  const narrow = setup({ room: (aside) => aside.term !== 'Jacobins' });
  narrow.jump(98);
  narrow.play(6);
  assert.deepEqual(narrow.log, ['Robespierre']);
});

test('an aside the check dropped goes, and never comes up', () => {
  const s = setup();
  s.jump(98);
  s.play(3);
  assert.equal(s.state.up, 'Jacobins');
  s.clock.setAsides(LIST.slice(2));
  assert.equal(s.state.up, null);
  s.play(5);
  assert.deepEqual(s.log, ['Jacobins']);
});

test('it lets go of the player when the summary goes', () => {
  const s = setup();
  s.clock.stop();
  assert.deepEqual(Object.keys(s.listeners), []);
});

test('longer asides stay longer, within reason', () => {
  const words = (n) => ({ term: 'x', explanation: Array(n).fill('word').join(' ') });
  assert.equal(asideReadSeconds(words(3)), 6);
  assert.ok(asideReadSeconds(words(25)) > 9);
  assert.equal(asideReadSeconds(words(200)), 14);
});

test('the end screen only counts as in the way once it shows', () => {
  // Its thumbnails lie over the player unseen from the first second, and pushed
  // an opened aside to the middle of the screen.
  const parts = ASIDE_OBSTACLES.split(', ');
  assert.ok(parts.includes('.ytp-ce-element-show'));
  assert.ok(!parts.includes('.ytp-ce-element'));
});
