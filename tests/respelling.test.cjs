// Names the captions misheard and the uploader never wrote down, put right by
// the check of the asides ("Quen" for Qwen).
const { test } = require('node:test');
const assert = require('node:assert/strict');

const CUES = '[00:00] Hello and welcome\n[00:10] Quen 3.8 Flash is fast\n[00:20] I run Quen at home\n[00:30] in the Cloud\n[00:40] the end';
const LINES = ['>Quen beats bigger models.', '>The speaker claims Quen 3.8 Flash is fast. [00:10]', '#Quen at home',
  '[00:10] - Quen 3.8 Flash: Quen 3.8 Flash answers fast.', '[00:20] - Local use: Quen-based tools run at home.'];

async function check(terms, reply, { video, lines = LINES, cues: text = CUES } = {}) {
  const { validateSummary, parseTranscriptCues } = await import('../scripts/summary-validator.js');
  const { checkAsides } = await import('../scripts/aside-checker.js');
  const cues = parseTranscriptCues(text);
  const summary = validateSummary([...lines, ...terms].join('\n'), cues);
  await checkAsides(summary, cues, async () => ({ text: reply }), { video });
  return summary;
}

test('a name the check spells out is put right everywhere', async () => {
  const { text, terms } = await check(['@term [00:10] Quen 3.8 Flash: An AI model from Alibaba.'], '1 spelled Qwen 3.8 Flash');
  assert.doesNotMatch(text, /Quen/);
  assert.equal(terms[0].term, 'Qwen 3.8 Flash');
  assert.match(text, /^>Qwen beats bigger models\.$/m);
  assert.match(text, /^#Qwen at home$/m);
  assert.match(text, /^\[00:20\] - Local use: Qwen-based tools run at home\.$/m);
});

test('a note that opens with the right spelling is enough', async () => {
  // Both ways it can come: written with the summary, or by the check.
  for (const [note, reply] of [
    ['Qwen 3.8 Flash, an AI model from Alibaba.', 'ok'],
    ['A tool he uses.', '1 = Qwen 3.8 Flash, a multimodal AI model by Alibaba.']
  ]) {
    const { text } = await check([`@term [00:10] Quen 3.8 Flash: ${note}`], reply);
    assert.doesNotMatch(text, /Quen/, reply);
  }
});

test('only a spelling is taken, never another name', async () => {
  const kept = async (term, reply, options) => (await check([`@term [00:10] ${term}`], reply, options)).terms[0].term;
  assert.equal(await kept('Quen 3.8 Flash: A model.', '1 spelled Qwen 3.9 Flash'), 'Quen 3.8 Flash', 'another number');
  assert.equal(await kept('Quen 3.8 Flash: A model.', '1 spelled Llama 3.8 Scout'), 'Quen 3.8 Flash', 'another name');
  assert.equal(await kept('Duet: A tool.', '1 = Claude Duet, an AI agent from Anthropic.'), 'Duet', 'the full name of a short form');
  assert.equal(await kept('Jacobins: A club.', '1 = Jacobin, a member of a radical club.'), 'Jacobins', 'its plural');
  assert.equal(await kept('Quen 3.8 Flash: A model.', '1 spelled Qwen 3.8 Flash', { video: { title: 'Quen 3.8 Flash is here' } }),
    'Quen 3.8 Flash', 'the uploader spells it this way');
});

test('an ordinary word is left alone', async () => {
  const cues = '[00:00] I like Cloud Opus\n[00:10] the cloud is cheap\n[00:20] bye';
  const lines = ['[00:00] - Pick: Cloud Opus is the favorite.', '[00:10] - Cost: Cloud servers are cheap.'];
  const { text } = await check(['@term [00:00] Cloud Opus: An AI model.'], '1 spelled Claude Opus', { cues, lines });
  assert.match(text, /Claude Opus is the favorite/);
  assert.match(text, /Cloud servers are cheap/);

  // One word, and the check says where it means something else.
  const one = await check(['@term [00:00] Cloud: An AI model.'], '1 spelled Claude\n1a no', { cues,
    lines: ['[00:00] - Pick: A favorite is named.', '[00:10] - Cost: Cloud servers are cheap.'] });
  assert.equal(one.terms[0].term, 'Claude');
  assert.match(one.text, /Cloud servers are cheap/);
});

test('two spellings of one name become one aside', async () => {
  const { terms } = await check(['@term [00:10] Quen 3.8 Flash: A model.', '@term [00:20] Qwen 3.8 Flash: A model.'], '1 spelled Qwen 3.8 Flash');
  assert.deepEqual(terms.map((t) => t.term), ['Qwen 3.8 Flash']);
});

test('the summary prompt asks for real spellings, whatever the uploader wrote', async () => {
  const { composeSummaryPrompt } = await import('../scripts/constants.js');
  assert.match(composeSummaryPrompt(), /captions that say "Quen" mean Qwen/);
});
