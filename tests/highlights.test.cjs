const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getEventListeners } = require('node:events');
const { createHighlightPlayback, createClipDissolve, createContextBridge } = require('../scripts/highlight-player.js');

async function fixture(duration = 3600, step = 2) {
  const { formatTimestamp, validateSummary } = await import('../scripts/summary-validator.js');
  const { planHighlights } = await import('../scripts/highlight-planner.js');
  const cues = [];
  for (let seconds = 0; seconds <= duration; seconds += step) {
    cues.push({ seconds, label: formatTimestamp(seconds), text: (seconds + step) % 6 ? 'more' : 'end.' });
  }
  const label = time => '[' + formatTimestamp(time) + ']';
  const row = time => label(time) + ' - Topic ' + time + ': Detail.';
  return { cues, label, row, validateSummary, planHighlights };
}

test('nominations survive only on validated points and never enter the rendered outline', async () => {
  const { cues, row, validateSummary } = await fixture(600);
  const raw = [
    '>First part.', '#Intro', row(0), row(101), '@highlights [01:41] [03:00]',
    '>Second part.', '#Conclusion', row(300), row(900), '@highlights [05:00] [15:00]'
  ].join('\n');
  const result = validateSummary(raw, cues);
  assert.deepEqual(result.points.map(p => p.seconds), [0, 100, 300]);
  assert.deepEqual(result.points.filter(p => p.highlight).map(p => p.seconds), [100, 300]);
  assert.equal(result.dropped, 1);
  assert.equal(result.overview, 'First part. Second part.');
  assert.doesNotMatch(result.text, /@highlights|03:00|15:00/);
  assert.throws(() => validateSummary('@highlights [00:00] [01:40]', cues));
});

test('all cuts start on validated points, fit the budget and play in order across hours', async () => {
  const { cues, label, row, validateSummary, planHighlights } = await fixture(5400);
  const rows = Array.from({ length: 18 }, (_, i) => row(10 + 300 * i));
  const picks = [310, 2410, 4810];
  const raw = [...rows, '@highlights ' + picks.map(label).join(' ')].join('\n');
  const summary = validateSummary(raw, cues);
  const plans = planHighlights(summary, cues);
  assert.deepEqual(plans.map(p => p.minutes), [2, 5, 8, 15]);
  assert.equal(plans.find(p => p.recommended).minutes, 5);
  assert.deepEqual(plans[0].clips.map(c => c.start), picks);
  for (const { minutes, clips, total } of plans) {
    assert.equal(total, clips.reduce((sum, c) => sum + c.end - c.start, 0));
    assert.ok(total <= minutes * 60 && total > minutes * 55);
    let previousEnd = 0;
    for (const clip of clips) {
      assert.ok(clip.start >= previousEnd);
      assert.ok(summary.points.some(p => p.seconds === clip.start && p.title === clip.title));
      assert.ok(cues.some(c => c.seconds === clip.end));
      assert.ok(clip.end - clip.start >= 15 && clip.end - clip.start <= 120);
      assert.equal(clip.end % 6, 0, 'prefer the beginning of the next sentence');
      previousEnd = clip.end;
    }
  }
});

test('without nominations or punctuation, clips still span the video and stop at real cues', async () => {
  const { cues, row, validateSummary, planHighlights } = await fixture(720, 3);
  for (const cue of cues) cue.text = 'words';
  const summary = validateSummary([0, 6, 60, 330, 600, 714].map(row).join('\n'), cues);
  const plans = planHighlights(summary, cues);
  assert.deepEqual(plans.map(p => p.minutes), [1, 2, 5]);
  const twoMinutes = plans.find(p => p.minutes === 2);
  const starts = twoMinutes.clips.map(c => c.start);
  assert.ok(starts[0] === 6 || starts[0] === 60);
  assert.deepEqual(starts.slice(1), [330, 600]);
  assert.ok(twoMinutes.clips.every(c => c.end % 3 === 0));
});

test('short videos get useful budgets on both sides of eight minutes', async () => {
  for (const [duration, expected, recommended] of [
    [60, [0.5], 0.5],
    [90, [0.5], 0.5],
    [120, [0.5, 1], 0.5],
    [239, [0.5, 1], 1],
    [240, [0.5, 1, 2], 1],
    [301, [0.5, 1, 2], 1],
    [479, [0.5, 1, 2], 2],
    [480, [0.5, 1, 2], 2],
    [481, [0.5, 1, 2], 2],
    [600, [1, 2, 5], 2]
  ]) {
    const { cues, row, validateSummary, planHighlights } = await fixture(duration, 1);
    const summary = validateSummary([0, Math.floor(duration / 3), Math.floor(duration * 2 / 3)].map(row).join('\n'), cues);
    const plans = planHighlights(summary, cues);
    assert.deepEqual(plans.map(p => p.minutes), expected, 'duration ' + duration);
    assert.deepEqual(plans.filter(p => p.recommended).map(p => p.minutes), [recommended]);
    for (const plan of plans) {
      assert.ok(plan.total <= plan.minutes * 60 && plan.minutes * 60 <= duration / 2);
      assert.ok(plan.clips.length >= 2 && plan.clips.at(-1).end <= duration);
    }
  }
});

test('a short video can fall back to one viable cut without padding or inventing a second point', async () => {
  const { cues, row, validateSummary, planHighlights } = await fixture(360, 1);
  const summary = validateSummary([320, 351].map(row).join('\n'), cues);
  const plans = planHighlights(summary, cues);
  assert.equal(plans.length, 1);
  assert.equal(plans[0].minutes, 0.5);
  assert.equal(plans[0].recommended, true);
  assert.deepEqual(plans[0].clips.map(c => c.start), [320, 351]);
  assert.deepEqual(planHighlights(validateSummary(row(320), cues), cues), []);
});

test('unverified, sparse and short timelines do not manufacture highlights', async () => {
  const { cues, row, validateSummary, planHighlights } = await fixture(120);
  const summary = validateSummary([0, 30, 60, 90].map(row).join('\n'), cues);
  assert.deepEqual(planHighlights(summary, []), []);
  assert.deepEqual(planHighlights(summary, cues).map(p => p.minutes), [0.5, 1]);
  assert.deepEqual(planHighlights(summary, cues.filter(c => c.seconds < 60)), []);
  const long = await fixture(900);
  assert.deepEqual(planHighlights(validateSummary(row(0), long.cues), long.cues), []);
  assert.deepEqual(planHighlights(summary, long.cues.filter(c => c.seconds % 30 === 0)), []);
});

test('long silences and short adjacent points cannot be padded into a passage', async () => {
  const { cues, row, validateSummary, planHighlights } = await fixture(900);
  const gapped = cues.filter(c => c.seconds < 24 || c.seconds >= 200);
  const summary = validateSummary([0, 200, 224, 400].map(row).join('\n'), gapped);
  const short = planHighlights(summary, gapped).find(p => p.minutes === 2);
  assert.ok(short.clips.every(c => c.start !== 0 || c.end < 24));
  assert.ok(short.clips.every(c => c.start !== 200 || c.end <= 224));
});

function harness(secondStart = 210, dissolve, bridges) {
  const plan = { clips: [{ start: 30, end: 70 }, { start: secondStart, end: secondStart + 46 }], total: 86 };
  if (bridges) plan.clips[1].bridge = { text: 'What changed?', minGap: 12 };
  const video = Object.assign(new EventTarget(), {
    currentTime: 12, duration: 360, paused: true, seeking: false,
    isCurrent: true, ad: false,
    closest() { return this.ad; },
    pause() { this.paused = true; this.emit('pause'); },
    async play() { this.paused = false; this.emit('play'); },
    emit(name) { this.dispatchEvent(new Event(name)); },
    tick(time) { this.currentTime = time; this.emit('timeupdate'); }
  });
  const changes = [], stops = [];
  const player = createHighlightPlayback(video, plan, {
    dissolve, bridges,
    isCurrent: () => video.isCurrent,
    onChange: state => changes.push(state),
    onStop: (reason, origin) => stops.push({ reason, origin })
  });
  return { video, player, changes, stops };
}

test('bridges start once on incoming footage and clear on pause, skips, completion and ads', () => {
  const seen = [];
  let visible = false;
  const bridges = { show(q, left) { seen.push([q.text, left]); visible = true; }, clear() { visible = false; } };
  const { player, video } = harness(210, null, bridges);
  player.start();
  video.tick(70);
  assert.deepEqual(seen, [['What changed?', 46]]);
  video.seeking = true;
  video.emit('seeking');
  video.emit('waiting');
  assert.equal(visible, true);
  video.seeking = false;
  video.emit('seeked');
  video.emit('playing');
  video.tick(211);
  assert.deepEqual(seen, [['What changed?', 46]]);
  assert.equal(visible, true);
  player.toggle();
  assert.equal(visible, false);
  player.toggle();
  player.previous();
  player.next();
  video.emit('seeked');
  player.scrub(40);
  video.tick(210);
  assert.equal(seen.length, 1);
  player.previous();
  video.tick(70);
  video.emit('seeked');
  assert.equal(visible, true);
  video.ad = true;
  video.tick(211);
  assert.equal(visible, false);
  for (const start of [70, 79, 210]) {
    const { video, player } = harness(start, null, bridges);
    player.start();
    video.tick(70);
    video.tick(start);
    assert.equal(visible, start === 210);
    video.tick(start + 46);
    assert.equal(visible, false);
  }
});

test('an automatic jump shows its card even if the seek pauses, stalls and resumes at 1.6x', () => {
  const shown = [];
  let settled = 0;
  const bridges = {
    show(card) { shown.push(card.text); this.visible = true; },
    settle() { settled++; },
    clear() { this.visible = false; }
  };
  const { video, player } = harness(210, null, bridges);
  video.playbackRate = 1.6;
  video.requestVideoFrameCallback = () => 1;
  player.start();
  video.tick(70);
  video.readyState = 1;
  video.seeking = true;
  video.emit('seeking');
  video.emit('waiting');
  video.pause();
  video.seeking = false;
  video.emit('seeked');
  assert.equal(bridges.visible, true);
  assert.equal(settled, 0);
  video.readyState = 4;
  video.play();
  video.emit('playing');
  assert.equal(bridges.visible, true);
  video.tick(210.1);
  video.emit('waiting');
  assert.equal(bridges.visible, true);
  video.tick(212.3);
  video.emit('playing');
  video.tick(212.4);
  assert.equal(bridges.visible, true);
  assert.deepEqual(shown, ['What changed?']);
  assert.equal(settled, 1);
  player.stop();
  assert.equal(bridges.visible, false);
});

test('the incoming bridge recovers if the player replaced its surface while seeking', () => {
  const shown = [];
  const bridges = {
    show(card) { shown.push(card.text); this.visible = true; },
    clear() { this.visible = false; }
  };
  const { video, player } = harness(210, null, bridges);
  player.start();
  video.tick(70);
  assert.equal(bridges.visible, true);
  bridges.visible = false;
  video.emit('seeked');
  video.tick(210.2);
  assert.equal(bridges.visible, true);
  assert.equal(shown.length, 2);
  bridges.visible = false;
  video.tick(211);
  assert.equal(shown.length, 2);
  player.previous();
  video.tick(70);
  player.cancelBridge();
  video.emit('seeked');
  assert.equal(bridges.visible, false);
  player.stop();
});

test('a question can lead a jump without restarting, but numbers wait for the incoming shot', () => {
  for (const style of ['setup', 'question', 'comparison', 'stat']) {
    let shows = 0;
    const bridges = {
      show() { shows++; this.visible = true; return true; },
      clear() { this.visible = false; }
    };
    const { player, video, changes } = harness(210, null, bridges);
    player.start();
    changes.at(-1).clips[1].bridge.style = style;
    video.playbackRate = 2;
    video.tick(69);
    assert.equal(shows, 0);
    video.tick(69.2);
    video.tick(69.8);
    assert.equal(shows, ['setup', 'question'].includes(style) ? 1 : 0);
    video.tick(70);
    assert.equal(video.currentTime, 210);
    assert.equal(bridges.visible, true);
    assert.equal(shows, 1);
    player.stop();
    assert.equal(bridges.visible, false);
  }
});

test('an unavailable surface can recover but a bridge never appears far into a clip', () => {
  let attempts = 0;
  const bridges = { show() { attempts++; return false; }, clear() {} };
  const { video, player } = harness(210, null, bridges);
  player.start();
  video.tick(70);
  video.emit('seeked');
  video.tick(211.5);
  video.tick(215);
  assert.equal(attempts, 3);
  player.stop();
});

test('a preview works while paused, has a clip number, and leaves timing and the automatic setting alone', () => {
  const shown = [];
  const bridges = { show(card, time, number) { shown.push([card.text, number]); return true; }, clear() {} };
  const { video, player } = harness(210, null, bridges);
  player.start();
  player.toggle();
  assert.equal(player.previewBridge(0), false);
  assert.equal(player.previewBridge(1), true);
  assert.deepEqual(shown, [['What changed?', 2]]);
  assert.equal(video.paused, true);
  assert.equal(video.currentTime, 30);
  video.ad = true;
  assert.equal(player.previewBridge(1), false);
  assert.equal(shown.length, 1);
});

test('automatic cards survive old frames and fast playback but respect visibility and settings', () => {
  const elements = [];
  const host = { clientWidth: 640, append(el) { elements.push(el); } };
  const doc = { createElement: () => ({ children: [], append(...els) { this.children.push(...els); },
    setAttribute() {}, style: { setProperty() {} }, remove() { elements.pop(); } }) };
  const video = { playbackRate: 2, ownerDocument: doc, closest: s => s === '#movie_player' ? host : null };
  const question = { from: '<b>Camera</b>', to: 'Audio', style: 'question', text: 'How light is the recorder?' };
  let enabled = false;
  const bridges = createContextBridge(video, () => enabled);
  assert.equal(bridges.show(question, 20), false);
  assert.equal(bridges.show(question, Infinity, 6), true);
  assert.equal(elements[0].children[0].children[0].textContent, 'Preview · Clip 6');
  bridges.clear();
  enabled = true;
  assert.equal(bridges.show(question, 3), true);
  doc.hidden = true;
  bridges.show(question, 20);
  assert.equal(elements.length, 0);
  doc.hidden = false;
  bridges.show(question, 20);
  assert.equal(elements[0].children[0].children[0].textContent, question.from);
  assert.equal(elements[0].children[1].textContent, question.text);
  bridges.clear();
  assert.equal(elements.length, 0);

  const scene = harness(210, null, bridges);
  let frame;
  scene.video.requestVideoFrameCallback = cb => { frame = cb; return 1; };
  scene.player.start();
  scene.video.tick(70);
  frame(0, { mediaTime: 70 });
  assert.equal(elements.length, 1);
  frame(0, { mediaTime: 210 });
  assert.equal(elements.length, 1);
  scene.player.stop();
  assert.equal(elements.length, 0);
});

test('playback follows media time, skips gaps and pauses exactly once at the end', () => {
  const { player, video, changes, stops } = harness();
  player.start();
  assert.equal(video.currentTime, 30);
  assert.equal(video.paused, false);
  video.emit('seeking');
  video.emit('seeked');
  video.tick(55);
  assert.equal(changes.at(-1).remaining, 61);
  video.tick(70.2);
  assert.equal(video.currentTime, 210);
  assert.equal(changes.at(-1).index, 1);
  assert.equal(changes.at(-1).remaining, 46);
  video.tick(256);
  assert.equal(video.paused, true);
  assert.deepEqual(stops, [{ reason: 'complete', origin: 12 }]);
  assert.equal(getEventListeners(video, 'timeupdate').length, 0);
  video.emit('ended');
  player.previous();
  assert.equal(stops.length, 1);
  assert.equal(video.currentTime, 256);
});

test('adjacent clips play continuously without seeking back on a late timeupdate', () => {
  const { player, video, changes } = harness(70);
  player.start();
  video.tick(70.3);
  assert.equal(video.currentTime, 70.3);
  assert.equal(changes.at(-1).index, 1);
  player.stop();
});

test('the queue can start part-way through, skip while paused, resume and exit in place', () => {
  const { player, video, changes, stops } = harness();
  player.start(1);
  assert.equal(video.currentTime, 210);
  player.toggle();
  player.previous();
  assert.equal(video.currentTime, 30);
  assert.equal(video.paused, true);
  player.next();
  assert.equal(video.currentTime, 210);
  assert.equal(changes.at(-1).paused, true);
  player.toggle();
  player.stop();
  video.tick(259);
  assert.equal(video.paused, false);
  assert.deepEqual(stops, [{ reason: 'exit', origin: 12 }]);
});

test('scrubbing inside a clip is allowed, scrubbing beyond it releases the player', () => {
  const { player, video, stops } = harness();
  player.start();
  video.currentTime = 40;
  video.emit('seeked');
  assert.equal(stops.length, 0);
  video.seeking = true;
  video.tick(250);
  video.emit('seeking');
  video.seeking = false;
  video.emit('seeked');
  assert.equal(video.currentTime, 250);
  assert.equal(video.paused, false);
  assert.equal(stops[0].reason, 'exit');
});

test('navigation, replacement media and ads never trigger another seek', () => {
  for (const reason of ['stale', 'emptied', 'ad']) {
    const { video, player, stops } = harness();
    player.start();
    if (reason === 'ad') video.ad = true;
    if (reason === 'stale') video.isCurrent = false;
    if (reason === 'emptied') video.emit('emptied');
    video.tick(71);
    assert.equal(video.currentTime, 71);
    assert.equal(stops[0].reason, reason === 'ad' ? 'ad' : 'stale');
    assert.equal(getEventListeners(video, 'seeking').length, 0);
  }
});

test('when playback is blocked, the controller detaches without retrying', async () => {
  const { video, player, stops } = harness();
  video.play = async () => { throw new Error('blocked'); };
  player.start();
  await Promise.resolve();
  assert.equal(stops[0].reason, 'unavailable');
  assert.equal(getEventListeners(video, 'play').length, 0);
});

test('condensed scrubbing skips source gaps, keeps pause state and accounts for playback rate', () => {
  const { video, player, changes } = harness();
  player.start();
  player.toggle();
  player.scrub(41.5);
  assert.equal(video.currentTime, 211.5);
  assert.equal(video.paused, true);
  video.playbackRate = 2;
  video.emit('ratechange');
  assert.equal(changes.at(-1).remaining, 23);
  player.scrub(40);
  assert.equal(video.currentTime, 210);
  player.scrub(8);
  assert.equal(video.currentTime, 38);
  player.stop();
});

test('Go deeper includes preceding context and returns to the cut without changing the saved plan', () => {
  const { video } = harness();
  const plan = { total: 20, clips: [
    { start: 40, end: 50, full: { start: 30, end: 70 } },
    { start: 85, end: 95, full: { start: 60, end: 110 } }
  ] };
  let state;
  const player = createHighlightPlayback(video, plan, {
    isCurrent: () => true, onStop() {}, onChange: s => { state = s; }
  });
  player.start();
  assert.equal(state.deeper, true);
  player.expand();
  assert.equal(video.currentTime, 30);
  assert.equal(state.total, 50);
  assert.equal(state.deeper, false);
  video.tick(50);
  assert.equal(state.index, 0);
  video.tick(70);
  assert.equal(video.currentTime, 85);
  assert.equal(state.deeper, false, 'cannot replay an overlapping passage');
  assert.equal(plan.clips[0].end, 50);
  player.stop();
});

test('frame checks advance before the next timeupdate, survive buffering and clean up after exit', () => {
  const { video, player, changes } = harness();
  let frame, cancelled;
  video.requestVideoFrameCallback = fn => { frame = fn; return 3; };
  video.cancelVideoFrameCallback = handle => { cancelled = handle; };
  player.start();
  video.emit('waiting');
  assert.equal(changes.at(-1).waiting, true);
  frame();
  assert.equal(video.currentTime, 30);
  video.emit('playing');
  assert.equal(changes.at(-1).waiting, false);
  video.currentTime = 70.01;
  frame();
  assert.equal(video.currentTime, 210);
  player.stop();
  assert.equal(cancelled, 3);
});

function dissolveHarness() {
  const frames = [];
  const scene = { reduced: false, enabled: true, ad: false, protected: false };
  const video = {
    readyState: 4, paused: false, playbackRate: 1, videoWidth: 3840, videoHeight: 2160,
    offsetLeft: 10, offsetTop: 15, offsetWidth: 800, offsetHeight: 450,
    closest(selector) { return selector === '#movie_player' || scene.ad; },
    after(canvas) { frames.push(canvas); },
    ownerDocument: {
      defaultView: {
        matchMedia: () => ({ matches: scene.reduced }),
        getComputedStyle: () => ({ objectFit: 'contain', objectPosition: '50% 50%' })
      },
      createElement: tag => ({
        tag, style: {},
        setAttribute(name, value) { this[name] = value; },
        getContext() {
          return { drawImage: src => {
            if (scene.protected) throw new Error('blocked');
            this.source = src;
          } };
        },
        animate(keyframes, options) {
          this.animation = { keyframes, options, cancel() { this.cancelled = true; } };
          return this.animation;
        },
        remove() { this.removed = true; }
      })
    }
  };
  const dissolve = createClipDissolve(video, () => scene.enabled);
  return { video, scene, frames, dissolve };
}

test('a dissolve holds only a scaled outgoing frame and releases it on finish, replacement or timeout', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { video, frames, dissolve } = dissolveHarness();
  dissolve.begin();
  const [first] = frames;
  assert.equal(first.tag, 'canvas');
  assert.equal(first.source, video);
  assert.equal(first['aria-hidden'], 'true');
  assert.deepEqual([first.width, first.height], [1600, 900]);
  assert.deepEqual([first.style.left, first.style.width], ['10px', '800px']);
  assert.equal(dissolve.pending, true);
  dissolve.reveal();
  assert.equal(dissolve.pending, false);
  assert.deepEqual(first.animation.keyframes, [{ opacity: 1 }, { opacity: 0 }]);
  assert.equal(first.animation.options.duration, 145);
  video.playbackRate = 2;
  dissolve.begin();
  assert.ok(first.removed && first.animation.cancelled);
  first.animation.onfinish();
  assert.equal(dissolve.pending, true, 'an earlier finish cannot clear the new frame');
  dissolve.reveal();
  assert.ok(frames[1].animation.options.duration < 145);
  frames[1].animation.onfinish();
  assert.ok(frames[1].removed);
  dissolve.begin();
  t.mock.timers.tick(650);
  assert.ok(frames[2].removed);
  assert.equal(dissolve.pending, false);
});

test('dissolves fail open for unavailable video, protected content, ads and reduced motion', () => {
  for (const state of [{ reduced: true }, { enabled: false }, { ad: true }, { protected: true }]) {
    const { scene, dissolve, frames } = dissolveHarness();
    Object.assign(scene, state);
    dissolve.begin();
    assert.equal(frames.length, 0);
  }
  for (const props of [{ paused: true }, { seeking: true }, { mediaKeys: {} }, { readyState: 1 }, { videoWidth: 0 }]) {
    const { video, dissolve, frames } = dissolveHarness();
    Object.assign(video, props);
    dissolve.begin();
    assert.equal(frames.length, 0);
  }
});

test('only incoming video frames reveal a jump and the effect never drives the media clock', () => {
  const { dissolve, frames } = dissolveHarness();
  const { video, player } = harness(210, dissolve);
  let frame;
  video.requestVideoFrameCallback = fn => { frame = fn; return 1; };
  player.start();
  assert.equal(frames.length, 0);
  video.tick(70.05);
  assert.equal(video.currentTime, 210);
  assert.equal(frames.length, 1);
  video.emit('seeked');
  frame(0, { mediaTime: 70.05 });
  assert.equal(dissolve.pending, true);
  frame(0, { mediaTime: 209.99 });
  assert.ok(frames[0].animation);
  assert.equal(video.currentTime, 210);
  assert.equal(video.paused, false);
  player.stop();
  assert.ok(frames[0].removed);
});

test('continuous cuts, paused skips and scrubs stay clean, and interruption clears a pending frame', () => {
  for (const second of [70, 70.3]) {
    const { dissolve, frames } = dissolveHarness();
    const { video, player } = harness(second, dissolve);
    player.start();
    video.tick(70);
    assert.equal(frames.length, 0);
    player.stop();
  }
  const { dissolve, frames } = dissolveHarness();
  const { video, player } = harness(210, dissolve);
  player.start();
  player.scrub(45);
  player.toggle();
  player.previous();
  assert.equal(frames.length, 0);
  player.toggle();
  player.next();
  video.emit('seeked');
  assert.ok(frames[0].animation, 'seeked is the fallback without frame callbacks');
  player.previous();
  player.toggle();
  assert.ok(frames[1].removed);
  player.toggle();
  player.next();
  video.ad = true;
  video.emit('playing');
  assert.ok(frames[2].removed);
});

test('timeline previews and scrubbing agree at fractional joins, across gaps and at the end', () => {
  const { cutPosition } = require('../scripts/highlight-player.js');
  const clips = [{ start: 10, end: 13.5 }, { start: 80, end: 88.75 }];
  assert.deepEqual(cutPosition(clips, -1), { index: 0, offset: 0 });
  assert.deepEqual(cutPosition(clips, 3.5), { index: 1, offset: 0 });
  assert.deepEqual(cutPosition(clips, 8.75), { index: 1, offset: 5.25 });
  assert.deepEqual(cutPosition(clips, 12.25), { index: 1, offset: 8.7 });
  assert.equal(cutPosition(clips, NaN), null);
  assert.equal(cutPosition([], 0), null);
});

test('the play queue changes clips without resuming a paused video or escaping the cut', () => {
  const { player, video, changes, stops } = harness();
  player.start();
  player.toggle();
  player.select(1);
  assert.equal(video.currentTime, 210);
  assert.ok(video.paused);
  assert.equal(changes.at(-1).elapsed, 40);
  for (const i of [2, -1, undefined, 0.5]) player.select(i);
  assert.equal(video.currentTime, 210);
  player.toggle();
  player.select(0);
  assert.equal(video.currentTime, 30);
  assert.ok(!video.paused);
  assert.equal(stops.length, 0);
  player.stop();
  player.select(1);
  assert.equal(video.currentTime, 30);
});
