const test = require('node:test');
const assert = require('node:assert/strict');
const load = (path) => import(path);

const CUES = '[00:00] Hello and welcome\n[00:10] I use Duet all the time on my phone\n[00:20] and it does stuff for me\n[05:00] They wrote it in Lean\n[06:00] The end';
async function setup(lines) {
  const { validateSummary, parseTranscriptCues } = await load('../scripts/summary-validator.js');
  const { checkAsides } = await load('../scripts/aside-checker.js');
  const cues = parseTranscriptCues(CUES);
  return { cues, checkAsides, summary: validateSummary(lines.join('\n'), cues) };
}
const POINTS = ['[00:10] - Voice: Boris uses Duet on his phone.', '[00:20] - Work: Lean teams do more, he says.', '[05:00] - Proofs: The proof is written in Lean.'];

test('a name the model did not know is held back, looked up, then shown', async () => {
  const { summary, cues, checkAsides } = await setup([...POINTS, '@term [00:10] Duet: ?', '@term [05:00] Lean: A programming language.']);
  assert.deepEqual(summary.terms.map((t) => t.term), ['Lean']);
  assert.doesNotMatch(summary.text, /Duet: \?/);
  let asked = null;
  const changed = await checkAsides(summary, cues, async (instruction, entries) => {
    asked = { instruction, entries };
    return { text: '1 = Claude Duet, an AI agent from Anthropic ([Anthropic](https://example.com/duet)).\n2a no' };
  }, { canSearch: true, video: { title: 'A talk', description: '' } });
  assert.equal(changed, true);
  assert.match(asked.instruction, /Look it up on the web/);
  // The words around the moment go along, and the sentences it would be underlined in.
  assert.match(asked.entries, /1\. Duet\nnote: \?\nspoken: "Hello and welcome I use Duet all the time on my phone and it does stuff for me"\na\) "Boris uses Duet/);
  assert.match(summary.text, /@term \[\d\d:\d\d\] Duet: Claude Duet, an AI agent from Anthropic\./);
  // Lean stays an aside, but not in the sentence about lean teams.
  assert.match(summary.text, /Lean: A programming language\.\n@plain \[00:20\] Lean$/);
});

test('without a lookup, an unknown name is left out rather than guessed at', async () => {
  const { summary, cues, checkAsides } = await setup([...POINTS, '@term [00:10] Duet: ?']);
  assert.equal(await checkAsides(summary, cues, async () => ({ text: 'ok' })), false);
  assert.deepEqual(summary.terms, []);
});

test('a check that fails keeps the asides as they were', async () => {
  const { summary, cues, checkAsides } = await setup([...POINTS, '@term [05:00] Lean: A programming language.']);
  const before = summary.text;
  assert.equal(await checkAsides(summary, cues, async () => { throw new Error('Busy'); }), false);
  assert.equal(summary.text, before);
  assert.equal(summary.terms.length, 1);
});

test('a reply can only touch the entries it was asked about', async () => {
  const { readVerdicts } = await load('../scripts/aside-checker.js');
  const entries = [{ term: 'A', explanation: 'One.', places: [] }, { term: 'B', explanation: 'Two.', places: [{ where: '00:10' }] }];
  assert.deepEqual(readVerdicts('Here is what changes:\n1 drop\n2b no\n9 = Something else\n<b>2 = x</b>', entries),
    [{ term: 'B', explanation: 'Two.' }]);
});

test('only a request that asked for it may search, and with nothing but search', async () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '../native-host/bridge.mjs'), 'utf8');
  assert.match(source, /'--tools', search \? 'WebSearch' : ''/);
  const { SubscriptionClient } = await load('../scripts/subscription-client.js');
  const { GeminiClient } = await load('../scripts/gemini-client.js');
  assert.equal(new SubscriptionClient({ cli: 'claude' }).canSearch, true);
  assert.notEqual(new GeminiClient({}).canSearch, true);
});
