// The short version: which moments of a summary are worth playing on their own,
// and playing them in YouTube's player without ever fighting the viewer, an ad
// or the next video for control of it.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getEventListeners } = require('node:events');
const { createShortPlayback } = require('../scripts/short-version.js');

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

function harness(secondStart = 210) {
  const plan = { clips: [{ start: 30, end: 70 }, { start: secondStart, end: secondStart + 46 }] };
  const video = Object.assign(new EventTarget(), {
    currentTime: 12, duration: 360, paused: true, seeking: false,
    isCurrent: true, ad: false,
    closest() { return this.ad; },
    pause() { this.paused = true; this.emit('pause'); },
    async play() { this.paused = false; this.emit('play'); },
    emit(name) { this.dispatchEvent(new Event(name)); },
    tick(time) { this.currentTime = time; this.emit('timeupdate'); },
    seek(time) { this.currentTime = time; this.emit('seeking'); this.emit('seeked'); }
  });
  const changes = [], stops = [];
  const player = createShortPlayback(video, plan, {
    isCurrent: () => video.isCurrent,
    onChange: state => changes.push(state),
    onStop: (reason, index) => stops.push([reason, index])
  });
  const listeners = () => ['timeupdate', 'seeking', 'seeked', 'play', 'playing', 'pause', 'ended', 'emptied']
    .reduce((sum, name) => sum + getEventListeners(video, name).length, 0);
  return { video, player, changes, stops, listeners };
}

test('playback follows media time, skips the gaps and pauses exactly once at the end', () => {
  const { player, video, changes, stops, listeners } = harness();
  player.start();
  assert.equal(video.currentTime, 30);
  assert.equal(video.paused, false);
  video.tick(50);
  assert.deepEqual(changes.at(-1), { index: 0, paused: false, progress: 0.5 });
  video.tick(70.2);
  assert.equal(video.currentTime, 210);
  assert.equal(changes.at(-1).index, 1);
  video.tick(256);
  assert.equal(video.paused, true);
  assert.deepEqual(stops, [['complete', 1]]);
  assert.equal(listeners(), 0);
  video.emit('ended');
  player.next();
  assert.equal(stops.length, 1);
  assert.equal(video.currentTime, 256);
});

test('two clips that touch play through without seeking back on a late timeupdate', () => {
  const { player, video, changes } = harness(70);
  player.start();
  video.tick(70.3);
  assert.equal(video.currentTime, 70.3);
  assert.equal(changes.at(-1).index, 1);
  player.stop();
});

test('it can start part-way through, skip while paused, resume, and exit leaving the video playing', () => {
  const { player, video, changes, stops } = harness();
  player.start(1);
  assert.equal(video.currentTime, 210);
  player.stop();
  assert.equal(video.paused, false);
  assert.deepEqual(stops, [['exit', 1]]);
  video.tick(300);
  assert.equal(video.currentTime, 300, 'a stopped short version never touches the player again');

  const second = harness();
  second.player.start();
  second.player.toggle();
  second.player.next();
  assert.equal(second.video.currentTime, 210);
  assert.equal(second.changes.at(-1).paused, true);
  second.player.toggle();
  assert.equal(second.video.paused, false);
  second.player.next();
  assert.deepEqual(second.stops, [['complete', 1]]);
  assert.ok(changes.length);
});

test('the viewer moving to another part is followed; moving anywhere else ends it in place', () => {
  const { player, video, changes, stops, listeners } = harness();
  player.start();
  video.seek(60);
  assert.equal(changes.at(-1).index, 0);
  video.seek(220);
  assert.equal(changes.at(-1).index, 1);
  assert.equal(video.currentTime, 220, 'their position is kept, not snapped to the start');
  assert.equal(stops.length, 0);
  video.seek(150);
  assert.deepEqual(stops, [['exit', 1]]);
  assert.equal(video.currentTime, 150);
  assert.equal(video.paused, false);
  assert.equal(listeners(), 0);
});

test('an ad, another video or a replaced player stops it without a seek', () => {
  for (const [change, reason] of [
    [video => { video.ad = true; video.tick(75); }, 'ad'],
    [video => { video.isCurrent = false; video.tick(75); }, 'stale'],
    [video => { video.currentTime = 75; video.emit('emptied'); }, 'stale'],
    [video => { video.duration = 60; video.tick(75); }, 'unavailable']
  ]) {
    const { player, video, stops, listeners } = harness();
    player.start();
    change(video);
    assert.equal(stops[0][0], reason);
    assert.equal(video.currentTime, 75);
    assert.equal(listeners(), 0);
    player.next();
    player.toggle();
    assert.equal(video.currentTime, 75);
    assert.equal(stops.length, 1);
  }
});

test('a browser that blocks playback ends it once, without retrying', async () => {
  const { player, video, stops } = harness();
  let calls = 0;
  video.play = async () => { calls++; throw new Error('NotAllowedError'); };
  player.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(stops, [['unavailable', 0]]);
  assert.equal(calls, 1);
});

test('a frame past the end moves on before the next timeupdate, and none is left waiting after exit', () => {
  const { player, video } = harness();
  const frames = new Map();
  let id = 0;
  video.requestVideoFrameCallback = cb => { frames.set(++id, cb); return id; };
  video.cancelVideoFrameCallback = n => frames.delete(n);
  const flush = () => { const all = [...frames]; frames.clear(); all.forEach(([, cb]) => cb()); };
  player.start();
  assert.equal(frames.size, 1);
  video.currentTime = 70.02;
  flush();
  assert.equal(video.currentTime, 210);
  video.seeking = true;
  video.currentTime = 300;
  flush();
  assert.equal(video.currentTime, 300, 'a frame during a seek decides nothing');
  player.stop();
  assert.equal(frames.size, 0);
});
