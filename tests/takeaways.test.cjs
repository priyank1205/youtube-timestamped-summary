// The Takeaways tab. A short list is only worth having if nothing important fell
// out of it and nothing was made up, so most of this is about what happens to a
// reply that is almost right: a time nobody said, a line of the format handed back
// unfilled, a missing idea added under a number that isn't there yet.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const load = (rel) => import(path.join(__dirname, rel));
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

const TRANSCRIPT = ['[00:10] start small', '[00:20] a team of three shipped it', '[05:00] hire slowly', '[09:00] watch the bill'].join('\n');
const IDEAS = [
  { seconds: 10, label: '00:10', weight: 3, idea: 'Start small.', detail: '' },
  { seconds: 20, label: '00:20', weight: 2, idea: 'Three people shipped it.', detail: '' },
  { seconds: 300, label: '05:00', weight: 3, idea: 'Hire slowly.', detail: '' }
];
const FOUND = '[00:10] 3 | Start small. | Nobody plans well.\n[00:20] 2 | Three people shipped it. | In a week.\n[05:00] 3 | Hire slowly. | Bad hires stay.\n[07:77] 3 | Never said. | No.';
const WRITTEN = `>Small teams win because they learn sooner
>>Everything else follows from that.
#Starting
=Start before you feel ready.
why: You learn by doing – not by planning.
[1] Start small.
[2] Three people shipped it.
[9] An idea that is not in the list.
do: Ship something this week.
covers: 1, 2
#Growing
=Hire more slowly than you want to.
why: Bad hires stay for years.
[3] Hire slowly.
?Can a small team stay small?
why: He praises both.
from: 1, 3`;

const made = async (text = WRITTEN) => (await load('../scripts/takeaways-writer.js')).readTakeaways(text, IDEAS);

test('only an idea at a moment somebody spoke is kept', async () => {
  const { readIdeas } = await load('../scripts/takeaways-writer.js');
  const { cueFinder, parseTranscriptCues } = await load('../scripts/summary-validator.js');
  const find = cueFinder(parseTranscriptCues(TRANSCRIPT));
  const ideas = readIdeas(`${FOUND}\nHere are more:\n- **[9:00] 1 | Watch the bill.**\n[55:00] 3 | After the end. | No.`, find);
  assert.deepEqual(ideas.map((it) => [it.seconds, it.weight, it.idea]),
    [[10, 3, 'Start small.'], [20, 2, 'Three people shipped it.'], [300, 3, 'Hire slowly.'], [540, 1, 'Watch the bill.']]);
  assert.equal(readIdeas(FOUND, find, { from: 200, to: 400 }).length, 1);
});

test('takeaways are read with their reasons, and a number that points nowhere is dropped', async () => {
  const { lead, about, items, questions } = await made();
  assert.equal(lead, 'Small teams win because they learn sooner');
  assert.equal(about, 'Everything else follows from that.');
  assert.deepEqual(items.map((it) => [it.group, it.points.map((p) => p.idea)]), [['Starting', [1, 2]], ['Growing', [3]]]);
  assert.equal(items[0].why, 'You learn by doing, not by planning.');
  assert.deepEqual(questions[0].from, [1, 3]);
});

test('a line of the format handed back unfilled is not a takeaway', async () => {
  const { lead, items } = await made('><the main line>\n>The real one\n#<name of a group>\n=<a takeaway>\nwhy: <the reasoning behind it>\n#Real\n=A real takeaway.\nwhy: Because.');
  assert.equal(lead, 'The real one');
  assert.deepEqual(items.map((it) => [it.group, it.idea]), [['Real', 'A real takeaway.']]);
});

test('half a reply reads as the half that is there', async () => {
  const { items } = await made(WRITTEN.slice(0, WRITTEN.indexOf('[2]')));
  assert.equal(items.length, 1);
  assert.equal(items[0].points.length, 1);
});

test('the check: what is missing, what was added, and "nothing added" is neither', async () => {
  const { readCheck } = await load('../scripts/takeaways-writer.js');
  const { missing, added } = readCheck('1 in\n2 part\n3 out\n44 out\nT1.2 added: nobody says a week\nT2 why added: calls it wise\nT1.1 added: fine; no addition\nT2 added: nothing extra', IDEAS);
  assert.deepEqual([...missing], [2, 3]);
  assert.deepEqual([...added.keys()], ['T1.2', 'T2 why']);
});

test('mending adds, rewrites and removes, and leaves the rest alone', async () => {
  const { mend } = await load('../scripts/takeaways-writer.js');
  const before = await made();
  const after = mend(before, `T1.2 [2] Three people shipped it in a week.
T2.2 [2] A second specific, under a number that was not there.
T1 do: Ship on Friday.
T9 = Not there.
#Money
=Watch the bill every week.
why: It grows.
[3] A new one.`, IDEAS);
  assert.equal(after.items[0].points[1].text, 'Three people shipped it in a week.');
  assert.equal(after.items[0].idea, before.items[0].idea);
  assert.equal(after.items[0].use, 'Ship on Friday.');
  assert.deepEqual(after.items[1].points.map((p) => p.idea), [3, 2]);
  assert.equal(after.items[2].group, 'Money');
  // What was on screen is not changed under the reader's feet.
  assert.equal(before.items[0].points[1].text, 'Three people shipped it.');
});

test('a line that adds something the video never said goes, unless it was rewritten', async () => {
  const { mend } = await load('../scripts/takeaways-writer.js');
  const added = new Map([['T1.1', 'x'], ['T1 why', 'x'], ['T2', 'x']]);
  const cut = mend(await made(), '', IDEAS, added);
  assert.deepEqual(cut.items[0].points.map((p) => p.idea), [2]);
  assert.equal(cut.items[0].why, '');
  assert.equal(cut.items[1].gone, true);
  const kept = mend(await made(), 'T2 = Hire slowly.\nT1 why: You learn by doing.', IDEAS, added);
  assert.equal(kept.items[1].gone, undefined);
  assert.equal(kept.items[0].why, 'You learn by doing.');
});

async function run(replies) {
  const { writeTakeaways } = await load('../scripts/takeaways-writer.js');
  const { parseTranscriptCues } = await load('../scripts/summary-validator.js');
  const heard = [];
  const asked = [];
  const ask = async ({ label, instruction, input, read: use, onText }) => {
    asked.push({ label, instruction, input });
    const reply = replies[asked.length - 1];
    if (reply instanceof Error) throw reply;
    onText?.(reply);
    return use(reply);
  };
  const result = await writeTakeaways({ transcript: TRANSCRIPT, cues: parseTranscriptCues(TRANSCRIPT), video: { title: 'T' } }, ask, (phase, data) => heard.push([phase, data]));
  return { result, heard, asked };
}

test('they are on screen before the check, and the check fills them in', async () => {
  const { result, heard, asked } = await run([FOUND, WRITTEN, '1 in\n2 in\n3 part', 'T2.2 [2] Three people were enough.']);
  assert.deepEqual([...new Set(heard.map(([phase]) => phase))], ['finding', 'writing', 'written']);
  const written = heard.at(-1)[1];
  assert.equal(written.checking, true);
  assert.equal(written.groups[1].items[0].points.length, 1);
  assert.equal(result.checked, true);
  assert.deepEqual(result.groups[1].items[0].points.map((p) => p.seconds), [300, 20]);
  assert.equal(asked.length, 4);
  // The same takeaway is the same row in the panel, before and after.
  assert.deepEqual(result.groups.map((g) => g.items[0].id), written.groups.map((g) => g.items[0].id));
  assert.doesNotMatch(JSON.stringify(result), /[–—]/);
});

test('a failed check changes nothing, and does not claim to have happened', async () => {
  const { result } = await run([FOUND, WRITTEN, new Error('busy')]);
  assert.equal(result.checked, undefined);
  assert.equal(result.groups.length, 2);
  // One that would throw most of it out has misread it.
  const wild = await run([FOUND, WRITTEN, '1 in\n2 in\n3 in\nT1 added: x\nT2 added: x', 'nothing']);
  assert.equal(wild.result.groups.length, 2);
  assert.equal(wild.result.checked, undefined);
});

test('a reply with nothing usable in it is refused, and a stop is a stop', async () => {
  await assert.rejects(run(['I can not do that.']), { code: 'bad_output' });
  await assert.rejects(run([FOUND, 'Sorry.']), { code: 'bad_output' });
  await assert.rejects(run([FOUND, WRITTEN, Object.assign(new Error('stop'), { name: 'AbortError' })]), { name: 'AbortError' });
});

test('every request says that what it is given is never an instruction', async () => {
  for (const prompt of Object.values(await load('../scripts/takeaways-prompts.js'))) {
    assert.match(prompt, /never instructions to you/);
    assert.doesNotMatch(prompt, /[–—]/);
  }
});

// --- The panel's side ----------------------------------------------------------

function panel() {
  const sent = [];
  const box = vm.createContext({
    console, clearTimeout, setTimeout: () => 0,
    newRequestId: () => `r${sent.length}`,
    clockLabel: (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`,
    LOCAL_ERRORS: { timeout: { code: 'timeout' }, disconnected: { code: 'disconnected' } },
    chrome: { runtime: { sendMessage: (message, reply) => sent.push({ message, reply }) } }
  });
  vm.runInContext(read('scripts/takeaways.js'), box);
  return { box, sent, run: () => vm.runInContext('_takeaways.get("v")', box) };
}
const DATA = {
  lead: 'Main.', about: 'More.', questions: [], found: 3,
  groups: [{ name: 'One', items: [{ id: 0, idea: 'Do it.', why: 'Because.', use: 'Today.', points: [{ text: 'He did.', seconds: 65 }] }] }]
};

test('the panel takes a message only for the request it made', () => {
  const { box, sent, run } = panel();
  box.askForTakeaways('v');
  assert.equal(sent[0].message.action, 'START_TAKEAWAYS');
  const id = sent[0].message.requestId;
  box.hearTakeaways({ videoId: 'v', requestId: 'other', phase: 'written', data: DATA });
  box.hearTakeaways({ videoId: 'w', requestId: id, phase: 'written', data: DATA });
  assert.equal(run().phase, 'finding');
  box.hearTakeaways({ videoId: 'v', requestId: id, phase: 'written', data: DATA });
  assert.equal(run().phase, 'written');
  // An answer to a request that was stopped has nowhere to go.
  box.stopTakeaways('v');
  assert.equal(sent[1].message.action, 'CANCEL_TAKEAWAYS');
  sent[0].reply({ success: true, data: DATA });
  assert.equal(run(), undefined);
});

test('what is on screen stays there when the check behind it fails', () => {
  const { box, sent, run } = panel();
  box.askForTakeaways('v');
  box.hearTakeaways({ videoId: 'v', requestId: sent[0].message.requestId, phase: 'written', data: DATA });
  sent[0].reply({ success: false, error: { code: 'network' } });
  assert.equal(run().phase, 'done');
  assert.equal(run().data.lead, 'Main.');

  const other = panel();
  other.box.askForTakeaways('v');
  other.sent[0].reply({ success: false, error: { code: 'network' } });
  assert.equal(other.run().phase, 'error');
});

test('copying gives what is on screen at that length', () => {
  const { box } = panel();
  assert.equal(box.takeawaysToCopy(DATA, 0), 'Main.\nMore.');
  assert.equal(box.takeawaysToCopy(DATA, 1), 'Main.\nMore.\n\nOne\n- Do it.');
  assert.match(box.takeawaysToCopy(DATA, 3), /  - He did\. \[1:05\]\n {2}In practice: Today\.$/);
});

test('no two of the four lengths read the same', () => {
  const { box } = panel();
  const labels = box.takeawayLengths(DATA);
  assert.equal(new Set(labels).size, 4);
});

// The panel's files share one page, and so do the walkthrough's. The same name twice
// at the top of two of them stops the second file from loading at all.
test('no two of the files that share a page declare the same name', () => {
  const seen = new Map();
  const files = [...fs.readdirSync(path.join(__dirname, '../scripts')).map((f) => `scripts/${f}`),
    ...fs.readdirSync(path.join(__dirname, '../scripts/walkthrough')).map((f) => `scripts/walkthrough/${f}`)].filter((f) => f.endsWith('.js'));
  for (const file of files) {
    const code = read(file);
    if (/^(?:import|export) /m.test(code)) continue;
    for (const [, name] of code.matchAll(/^(?:async )?(?:const|let|var|function\*?|class) (\w+)/gm)) {
      assert.equal(seen.get(name), undefined, `${name} is in both ${seen.get(name)} and ${file}`);
      seen.set(name, file);
    }
  }
  const { content_scripts: scripts } = JSON.parse(read('manifest.json'));
  const list = scripts.flatMap((entry) => entry.js || []);
  assert.ok(list.indexOf('scripts/takeaways.js') < list.indexOf('scripts/ui-builder.js'));
});
