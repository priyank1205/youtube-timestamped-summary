// Pictures for asides: what is looked up, what is left out, who decides, and
// what reaches the panel.
const test = require('node:test');
const assert = require('node:assert/strict');
const load = (path) => import(path);

const thumb = (name, width = 640, height = 480) => ({
  pageimage: name, thumbnail: { source: `https://upload.wikimedia.org/thumb/${name.replace(/ /g, "_")}`, width, height }
});
// Stands in for Wikipedia's API.
function wikipedia(pages, redirects = []) {
  const asked = [];
  const fetch = async (url, options) => {
    asked.push({ url: new URL(url), options });
    return { ok: true, json: async () => ({ query: { redirects, pages } }) };
  };
  return { fetch, asked };
}

test('a short form is looked up by the full name its note opens with', async () => {
  const { pageTitle } = await load('../scripts/aside-pictures.js');
  const title = (term, explanation) => pageTitle({ term, explanation });
  assert.equal(title('Woz', 'Steve Wozniak, co-founder of Apple.'), 'Steve Wozniak');
  assert.equal(title('MCP', 'Model Context Protocol, an open standard.'), 'Model Context Protocol');
  assert.equal(title('Bastille', 'A Paris fortress-prison, stormed in 1789.'), 'Bastille');
  assert.equal(title('Tag', 'Claude Tag, an Anthropic feature.'), 'Claude Tag');
  assert.equal(title('cellular automata', 'Mathematical models made of grids.'), 'Cellular automata');
  assert.equal(title('Marie|Curie', 'A physicist.'), 'Marie Curie', 'a bar would ask for two pages');
});

test('only a page about one thing, with a usable picture, is offered', async () => {
  const { findPictures } = await load('../scripts/aside-pictures.js');
  const asides = ['Napoleon Bonaparte', 'Lean', 'Plaud', 'Rust', 'Neuralink', 'Flagstaff', 'Elsewhere']
    .map((term) => ({ term, explanation: 'A thing.' }));
  const { fetch, asked } = wikipedia([
    { title: 'Napoleon', description: 'Emperor of the French', ...thumb('Napoleon at work.jpg', 640, 1067) },
    { title: 'Lean', pageprops: { disambiguation: '' }, ...thumb('Lean.jpg') },
    { title: 'Plaud', missing: true },
    { title: 'Rust', description: 'Type of iron oxide' },
    { title: 'Neuralink', ...thumb('Neuralink_logo.svg') },
    { title: 'Flagstaff', ...thumb('Strip.jpg', 640, 210) },
    { title: 'Elsewhere', pageimage: 'x.jpg', thumbnail: { source: 'https://example.com/x.jpg', width: 640, height: 480 } }
  ], [{ from: 'Napoleon Bonaparte', to: 'Napoleon' }]);
  const found = await findPictures(asides, { fetch });
  assert.deepEqual([...found.keys()].map((a) => a.term), ['Napoleon Bonaparte']);
  assert.equal(found.get(asides[0]).file, 'Napoleon_at_work.jpg');
  // The names and nothing more.
  assert.equal(asked.length, 1);
  assert.equal(asked[0].url.searchParams.get('titles'), asides.map((a) => a.term).join('|'));
  assert.doesNotMatch(decodeURIComponent(asked[0].url), /A thing/);
  assert.equal(asked[0].options.credentials, 'omit');
});

const CUES = '[00:00] Hello and welcome\n[00:10] They stormed the Bastille\n[00:20] then came Rust and Napoleon\n[00:40] The end';
const LINES = ['[00:10] - Storm: They took the Bastille.', '[00:20] - After: It changed again.',
  '@term [00:10] Bastille: A Paris fortress.', '@term [00:20] Rust: A programming language.', '@term [00:20] Napoleon: A French general.'];
async function setup() {
  const { validateSummary, parseTranscriptCues } = await load('../scripts/summary-validator.js');
  const { checkAsides } = await load('../scripts/aside-checker.js');
  const cues = parseTranscriptCues(CUES);
  return { cues, checkAsides, summary: validateSummary(LINES.join('\n'), cues) };
}
const picture = (title, about) => ({ src: `https://upload.wikimedia.org/${title}.jpg`, width: 640, height: 480, file: `${title}.jpg`, title, about });
const findPictures = async (asides) => new Map(asides.filter((a) => a.term !== 'Napoleon')
  .map((a) => [a, picture(a.term, a.term === 'Rust' ? 'Type of iron oxide' : 'Fortress in Paris')]));

test('the check decides which pictures are used, and never supplies one', async () => {
  const { summary, cues, checkAsides } = await setup();
  let asked;
  const changed = await checkAsides(summary, cues, async (instruction, entries) => {
    asked = { instruction, entries };
    // Entry 3 had no picture to offer, whatever the reply says.
    return { text: '1 show: the fortress\n2 hide: rusty iron\n3 show: https://evil.example/x.jpg' };
  }, { findPictures });
  assert.equal(changed, true);
  assert.match(asked.entries, /2\. Rust\n(?:.*\n)*picture: "Rust", "Type of iron oxide", "Rust\.jpg"/);
  assert.match(asked.instruction, /9 show: his face/);
  assert.match(summary.text, /Bastille: A Paris fortress\.\n@picture 640x480 https:\/\/upload\.wikimedia\.org\/Bastille\.jpg Bastille\.jpg\n/);
  assert.equal(summary.text.match(/@picture/g).length, 1);
});

test('no picture is ever shown unchecked, and a failed lookup changes nothing', async () => {
  const busy = await setup();
  const before = busy.summary.text;
  assert.equal(await busy.checkAsides(busy.summary, busy.cues, async () => { throw new Error('Busy'); }, { findPictures }), false);
  assert.equal(busy.summary.text, before);

  const down = await setup();
  let instruction = '';
  await down.checkAsides(down.summary, down.cues, async (text) => { instruction = text; return { text: '2 drop' }; },
    { findPictures: async () => { throw new Error('Wikipedia is down'); } });
  assert.deepEqual(down.summary.terms.map((t) => t.term).sort(), ['Bastille', 'Napoleon']);
  assert.doesNotMatch(instruction, /picture/i);
});

test('pictures the first reply skipped are asked about once more, on their own', async () => {
  const { summary, cues, checkAsides } = await setup();
  const asked = [];
  const replies = ['1 show: the fortress', '1. Rust: hide, rusty iron'];
  await checkAsides(summary, cues, async (instruction, entries) => {
    asked.push({ instruction, entries });
    return { text: replies[asked.length - 1] };
  }, { findPictures });
  assert.equal(asked.length, 2);
  assert.doesNotMatch(asked[0].instruction, /reply: ok/, 'pictures always need an answer');
  assert.match(asked[1].entries, /^1\. Rust\n/, 'only the one that was skipped');
  assert.doesNotMatch(asked[1].entries, /Bastille|spoken:/);
  assert.deepEqual(summary.terms.filter((t) => t.picture).map((t) => t.term), ['Bastille']);

  // A model that answers "ok" to everything, then does as asked.
  const lazy = await setup();
  let count = 0;
  await lazy.checkAsides(lazy.summary, lazy.cues, async () => ({ text: count++ ? '1 show: a fortress\n2 hide: iron' : 'ok' }), { findPictures });
  assert.equal(count, 2);
  assert.deepEqual(lazy.summary.terms.filter((t) => t.picture).map((t) => t.term), ['Bastille']);

  // Still nothing: no picture, no third request, and the notes stay.
  const mute = await setup();
  count = 0;
  await mute.checkAsides(mute.summary, mute.cues, async () => { count++; return { text: 'ok' }; }, { findPictures });
  assert.equal(count, 2);
  assert.equal(mute.summary.terms.length, 3);
  assert.doesNotMatch(mute.summary.text, /@picture/);
});

test('a verdict is read however it is written, and a note about a show is still a note', async () => {
  const { readVerdicts } = await load('../scripts/aside-checker.js');
  const entry = () => [{ term: 'Dalai Lama', explanation: 'A leader.', places: [], picture: picture('Dalai Lama', '') }];
  for (const line of ['1 show: his face', '1. show', '1: show', '1) Show - his face', '- 1 show', '1. Dalai Lama: show', 'Entry 1 - picture: show', '**1** show']) {
    assert.ok(readVerdicts(line, entry())[0].picture, line);
  }
  for (const line of ['1 hide: a logo', 'ok', '2 show: his face', '1 = A leader who can show compassion.', '1 maybe show']) {
    assert.equal(readVerdicts(line, entry())[0].picture, undefined, line);
  }
});

test('the panel loads pictures from Wikipedia and nowhere else', async () => {
  const { pictureLine } = await load('../scripts/aside-pictures.js');
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '../scripts/ui-builder.js'), 'utf8');
  const readPicture = new Function(`${source.match(/function readPicture[\s\S]*?\n}/)[0]}; return readPicture;`)();
  assert.deepEqual(readPicture(pictureLine(picture('Bastille', ''))), {
    width: 640, height: 480, src: 'https://upload.wikimedia.org/Bastille.jpg', page: 'https://en.wikipedia.org/wiki/File:Bastille.jpg'
  });
  for (const address of ['https://example.com/a.jpg', 'http://upload.wikimedia.org/a.jpg', 'https://upload.wikimedia.org.evil.com/a.jpg', 'javascript:alert(1)']) {
    assert.equal(readPicture(`@picture 640x480 ${address} a.jpg`), null);
  }
});
