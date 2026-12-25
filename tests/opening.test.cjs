// A summary covers the video from its first spoken line, even when the model
// skipped the opening.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const clock = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
// A caption every ten seconds for twenty minutes.
const TRANSCRIPT = Array.from({ length: 121 }, (_, i) => `[${clock(i * 10)}] Line ${i} is said here.`).join('\n');

async function setup(lines, transcript = TRANSCRIPT) {
  const { parseTranscriptCues, validateSummary } = await import('../scripts/summary-validator.js');
  const { coverOpening } = await import('../scripts/opening.js');
  const cues = parseTranscriptCues(transcript);
  const summary = validateSummary(lines.join('\n'), cues);
  const asked = [];
  const run = (reply, options) => coverOpening(summary, cues, async (instruction, opening) => {
    asked.push({ instruction, opening });
    if (reply instanceof Error) throw reply;
    return typeof reply === 'string' ? { text: reply } : reply;
  }, options);
  return { cues, summary, asked, run };
}
const LATE = ['>It matters.', '#The journey', '[02:50] - Reunion: Old friends meet.', '[10:00] - Advice: He was guided.', '[19:00] - Goodbye: They leave.'];

test('a skipped opening is asked for on its own, and leads the list', async () => {
  const s = await setup(LATE);
  await s.run('[00:00] - Arrival: Fans greet him outside.', { length: 'detailed', video: { title: 'An interview' } });
  assert.equal(s.asked.length, 1);
  // Only the part that was missing is sent.
  assert.match(s.asked[0].opening, /^\[00:00\] Line 0/);
  assert.match(s.asked[0].opening, /\[02:40\] [^\n]+$/);
  assert.match(s.asked[0].instruction, /exactly one point/);
  assert.match(s.asked[0].instruction, /Reunion: Old friends meet/);
  assert.match(s.summary.text, /^>It matters\.\n#The journey\n\[00:00\] - Arrival: Fans greet him outside\.\n\[02:50\]/);
  assert.equal(s.summary.points.length, 4);
});

test('a point it wrote late still starts where the video does', async () => {
  const s = await setup(LATE);
  await s.run('```\n[01:10] - Arrival: Fans greet him.\n[01:50] - More: One too many.\n```');
  assert.deepEqual(s.summary.points.slice(0, 2).map((p) => p.label), ['00:00', '02:50']);
});

test('a long gap gets several points under a heading of their own', async () => {
  const s = await setup(['[12:00] - Late: The first point.', '[19:00] - End: The last.']);
  await s.run('#Before it begins\n[00:00] - One: a.\n[04:00] - Two: b.\n[08:00] - Three: c.\n[15:00] - Beyond: Not in the opening.', { length: 'detailed' });
  assert.match(s.asked[0].instruction, /#Heading/);
  assert.equal(s.summary.sections[0].heading, 'Before it begins');
  assert.deepEqual(s.summary.points.map((p) => p.label), ['00:00', '04:00', '08:00', '12:00', '19:00']);
});

test('a first point seconds in moves to the start, without a request', async () => {
  const s = await setup(['[00:20] - Hello: They introduce the model.', '[10:00] - End: Done.']);
  await s.run('never used');
  assert.equal(s.asked.length, 0);
  assert.match(s.summary.text, /^\[00:00\] - Hello/);

  const whole = await setup(['[00:00] - Hello: Hi.', '[10:00] - End: Done.']);
  const before = whole.summary.text;
  await whole.run('never used');
  assert.equal(whole.asked.length, 0);
  assert.equal(whole.summary.text, before);
});

test('when nobody speaks at first, the summary starts with the first words', async () => {
  const s = await setup(['[00:50] - Hello: Hi.', '[03:00] - End: Done.'], TRANSCRIPT.split('\n').slice(5, 30).join('\n'));
  await s.run('never used');
  assert.equal(s.asked.length, 0);
  assert.equal(s.summary.points[0].label, '00:50');
});

test('a finished summary never fails over its opening', async () => {
  for (const reply of [new Error('busy'), 'Sorry, no.', { text: '[00:00] - Arr', finishReason: 'MAX_TOKENS' }]) {
    const s = await setup(LATE);
    const before = s.summary.text;
    await s.run(reply);
    assert.equal(s.summary.text, before);
  }
});

test('the short version does not play an opening the model had skipped', async () => {
  const { planHighlights } = await import('../scripts/highlight-planner.js');
  const s = await setup(LATE);
  await s.run('[00:00] - Arrival: Fans greet him outside.');
  const starts = planHighlights(s.summary, s.cues).flatMap((plan) => plan.clips.map((clip) => clip.start));
  assert.ok(starts.length && !starts.includes(0), String(starts));
});

test('a moved first point still plays from its own moment, and lights up its row', async () => {
  const { planHighlights } = await import('../scripts/highlight-planner.js');
  const s = await setup(['[00:20] - Hello: They introduce the model.', '[10:00] - Middle: More.', '@highlights [00:20] [10:00]']);
  await s.run('never used');
  const clip = planHighlights(s.summary, s.cues)[0].clips[0];
  assert.deepEqual([clip.start, clip.row], [20, 0]);
});

test('the prompt asks for the opening, and only the first part of a long video starts exactly', async () => {
  const { composeSummaryPrompt } = await import('../scripts/constants.js');
  const window = (index) => ({ index, count: 3, startLabel: '45:00', endLabel: '1:30:00' });
  for (const prompt of [composeSummaryPrompt(), composeSummaryPrompt({ window: window(1) })]) {
    assert.match(prompt, /first summary point covers the opening of the video and carries T_start/);
    assert.doesNotMatch(prompt, /\{\{|or later, not 00:00/);
  }
  const later = composeSummaryPrompt({ window: window(2) });
  assert.match(later, /must fall near T_start/);
  assert.doesNotMatch(later, /covers the opening of the video/);
});

test('the list being written starts where the finished one will', async () => {
  const { createDraft } = await import('../scripts/draft-reader.js');
  const { parseTranscriptCues } = await import('../scripts/summary-validator.js');
  const draft = createDraft({ cues: parseTranscriptCues(TRANSCRIPT) });
  draft.write(0, '#Start\n[00:20] - Hello: Hi.\n');
  assert.equal(draft.read().sections[0].points[0].label, '00:00');
});
