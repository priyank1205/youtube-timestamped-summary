// The live draft: what the panel is shown while the AI is still writing.
//
// The rule these hold: nothing reaches the panel that the finished summary
// could not contain. A half-typed line, a time that is not in the captions and
// a misheard name are all kept back or put right first.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const load = (rel) => import(path.join(__dirname, rel));

const TRANSCRIPT = Array.from({ length: 40 }, (_, i) => {
  const t = i * 30;
  return `[${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}] the kusro foundation speaks here ${i}`;
}).join('\n') + '\n';
const REPLY = [
  '>The foundation wants dialogue.',
  '>It invites scholars. [01:00]',
  '#Opening',
  '[00:30] - Welcome: The host greets everyone.',
  '[02:00] - The Invitation: Scholars are asked to come.',
  '#Closing',
  '[10:00] - Thanks: The host thanks the guests.'
].join('\n');

async function drafting(options = {}) {
  const { createDraft } = await load('../scripts/draft-reader.js');
  const { parseTranscriptCues } = await load('../scripts/summary-validator.js');
  return createDraft({ cues: parseTranscriptCues(TRANSCRIPT), ...options });
}
const titles = (draft) => draft.sections.flatMap((s) => s.points.map((p) => p.title));

test('only whole lines are shown, at every length the reply passes through', async () => {
  const draft = await drafting();
  const allowed = ['Welcome', 'The Invitation', 'Thanks'];
  let most = 0;
  for (let n = 0; n <= REPLY.length; n++) {
    draft.write(0, REPLY.slice(0, n));
    const seen = titles(draft.read());
    assert.deepEqual(seen, allowed.slice(0, seen.length));
    assert.ok(seen.length >= most, 'a point that was shown is never taken back');
    most = seen.length;
  }
  assert.equal(most, 2, 'the last line has no line break, so it is still being typed');
  draft.write(0, REPLY, true);
  assert.deepEqual(titles(draft.read()), allowed);
});

test('the supporting claims wait until the list begins', async () => {
  const draft = await drafting();
  draft.write(0, REPLY.slice(0, REPLY.indexOf('#Opening')));
  assert.equal(draft.read().lead, 'The foundation wants dialogue.');
  assert.equal(draft.read().claims, undefined);
  draft.write(0, REPLY.slice(0, REPLY.indexOf('[00:30]')));
  assert.deepEqual(draft.read().claims, [{ text: 'It invites scholars.', seconds: 60 }]);
});

test('a point whose time is not in the captions is never shown', async () => {
  const draft = await drafting();
  draft.write(0, '#Opening\n[00:30] - Welcome: Hello.\n[59:00] - Invented: No.\n[02:00] - Next: Yes.\n');
  assert.deepEqual(titles(draft.read()), ['Welcome', 'Next']);
});

test('misheard names are put right before anything is shown', async () => {
  const draft = await drafting({ video: { title: 'Khusro Foundation event', description: '' } });
  draft.write(0, '@name Khusro Foundation = kusro foundation\n>The Kusro Foundation wants dialogue.\n#Opening\n[00:30] - Kusro Foundation Welcome: Hello.\n');
  const seen = draft.read();
  assert.equal(seen.lead, 'The Khusro Foundation wants dialogue.');
  assert.deepEqual(titles(seen), ['Khusro Foundation Welcome']);
  assert.equal(seen.names, 1);
});

test('a long video lists only what has nothing missing before it, and marks the rest', async () => {
  const draft = await drafting({ parts: 3 });
  draft.write(2, '#Closing\n[15:00] - Last: End.\n');
  draft.write(0, '#Opening\n[00:30] - First: Start.\n');
  let seen = draft.read();
  assert.deepEqual(titles(seen), ['First']);
  assert.deepEqual(seen.hits.map((p) => p.title), ['First', 'Last']);
  assert.equal(seen.parts, 3);

  draft.write(1, '#Middle\n[08:00] - Second: Middle.', true);
  assert.deepEqual(titles(draft.read()), ['First'], 'the first part could still add a point');
  draft.write(0, '#Opening\n[00:30] - First: Start.', true);
  seen = draft.read();
  assert.deepEqual(titles(seen), ['First', 'Second', 'Last']);
});

test('the strip is drawn from the captions, with one bar per slot', async () => {
  const { transcriptShape, SHAPE_SLOTS } = await load('../scripts/draft-reader.js');
  const { parseTranscriptCues } = await load('../scripts/summary-validator.js');
  const { shape, words, duration } = transcriptShape(parseTranscriptCues(TRANSCRIPT));
  assert.equal(shape.length, SHAPE_SLOTS);
  assert.ok(shape.every((n) => n >= 0 && n <= 1));
  assert.equal(words, 240);
  assert.equal(duration, 39 * 30);

  const quiet = transcriptShape([{ seconds: 0, text: 'one two three four' }, { seconds: 10, text: '' }, { seconds: 500, text: 'five six' }]);
  assert.equal(quiet.shape[40], 0, 'a silent stretch stays at the floor');
  assert.deepEqual(transcriptShape([]).duration, 0);

  const live = fs.readFileSync(path.join(__dirname, '../scripts/live-view.js'), 'utf8');
  assert.equal(Number(live.match(/LIVE_SLOTS = (\d+)/)[1]), SHAPE_SLOTS, 'the panel draws the same number');
});

test('the panel loads the live view before the script that starts it', async () => {
  const { content_scripts: scripts } = JSON.parse(fs.readFileSync(path.join(__dirname, '../manifest.json'), 'utf8'));
  const js = scripts.map((s) => s.js).find((list) => list.includes('scripts/ui-builder.js'));
  assert.ok(js.includes('scripts/live-view.js'));
  assert.ok(js.indexOf('scripts/live-view.js') < js.indexOf('scripts/ui-builder.js'));
});

test('the live view never writes the AI\'s words as markup', async () => {
  const live = fs.readFileSync(path.join(__dirname, '../scripts/live-view.js'), 'utf8');
  assert.doesNotMatch(live, /insertAdjacentHTML|outerHTML/);
  for (const [, value] of live.matchAll(/innerHTML\s*=\s*([^;]+);/g)) assert.doesNotMatch(value, /\$\{|\+/);
});
