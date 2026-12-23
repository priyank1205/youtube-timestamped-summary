const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../scripts/cut-planner.js');
const { source, passage, fit, limits, mentions } = globalThis.YTCutPlanner;

const fixture = (seconds, step = 2) => ({
  timings: Array.from({ length: seconds / step }, (_, i) => [i * step * 1000, 'Speech ' + i + '.']),
  duration: seconds
});
const edit = async (input, ask, options = {}) => {
  const { createCondensedCut } = await import('../scripts/condensed-editor.js');
  return createCondensedCut(input, { signal: new AbortController().signal, progress: () => {}, ask, ...options });
};
const json = obj => ({ text: JSON.stringify(obj), finishReason: 'stop' });
const decide = data => json({ decisions: data.options.map(o => [o.id, o.priority, 0]) });
const idea = (title, core, extras = {}) => ({ title, topic: 'Launch', core, priority: 5, ...extras });
const range = (start, end) => ({ start, end });

test('subsecond cuts use actual words and include the last caption only with a known end', () => {
  const timings = [[3000, '>> And again.'], [1130, 'Hello'], [1510, 'world.'], [3000, 'A final word.']];
  assert.deepEqual(source({ timings, duration: 5.75 }), [
    { start: 1.13, end: 1.51, text: 'Hello', boundary: true },
    { start: 1.51, end: 3, text: 'world.', boundary: false },
    { start: 3, end: 5.75, text: '>> And again. A final word.', boundary: true }
  ]);
  assert.equal(source({ timings }).at(-1).end, 3);
  assert.equal(source({ data: '[1:01:20] one\n[1:01:24] two\n' })[0].start, 3680);
});

test('a passage can grow to a sentence or speaker boundary, never across silence or beyond the video', () => {
  const cues = source({ data: '[0:00] Intro.\n[0:03] A\n[0:05] useful\n[0:08] point.\n[0:10] New\n[0:13] >> Next.\n[0:50] gap' });
  assert.deepEqual(passage(cues, 2, 2), { first: 1, last: 3, start: 3, end: 10 });
  assert.equal(passage(cues, 4, 4).end, 13);
  for (const pair of [[5, 5], [2, 1], [-1, 0], ['0', 2], [0, 500], [2.5, 3]]) {
    assert.equal(passage(cues, ...pair), null);
  }
});

test('a keynote keeps a 7s price, a 9s release date, a 26s reveal and a 45s demo together', () => {
  const ranges = [[4402, 4428], [5316, 5361], [5701, 5708], [5719, 5728]];
  const ideas = ranges.map(([a, b], id) => ({ id, priority: 5, versions: [range(a, b), range(a - 4, b + 46)] }));
  const result = fit({ ideas, duration: 7200 }, 87);
  assert.equal(result.total, 87);
  assert.equal(result.covered, 4);
  assert.deepEqual(result.clips.map(c => [c.start, c.end]), ranges);
  assert.equal(fit({ ideas, duration: 7200 }, 16).covered, 2);
});

test('local re-edits maximize essential coverage and can redistribute optional time by topic', () => {
  const library = { duration: 7200, ideas: [
    { id: 0, priority: 5, topic: 'Watch', versions: [range(10, 30), range(0, 40)] },
    { id: 1, priority: 5, topic: 'Audio', versions: [range(35, 45), range(31, 61)] },
    { id: 2, priority: 3, topic: 'Watch', versions: [range(70, 90)] },
    { id: 3, priority: 2, topic: 'Audio', versions: [range(100, 120)] }
  ] };
  assert.deepEqual(fit(library, 50).clips.map(c => c.id), [0, 1, 2]);
  assert.deepEqual(fit(library, 50, 'Audio').clips.map(c => c.id), [0, 1, 3]);
  for (let budget = 1; budget <= 140; budget++) {
    const plan = fit(library, budget);
    if (!plan) { assert.ok(budget < 10); continue; }
    assert.ok(plan.total <= budget);
    assert.equal(new Set(plan.clips.map(c => c.id)).size, plan.clips.length);
    assert.ok(plan.clips.every((c, i) => !i || c.start >= plan.clips[i - 1].end));
  }
});

test('seven-minute videos have no eight-minute floor, even at 7:59, 8:00 and 8:01', () => {
  for (const duration of [60, 90, 301, 479, 480, 481, 7200]) {
    const library = { duration, ideas: Array.from({ length: 5 }, (_, id) => ({
      id, priority: 4, versions: [range(id * 10, id * 10 + 4), range(id * 10, id * 10 + 9)]
    })) };
    const { min, max, recommended } = limits(library);
    assert.ok(min <= recommended && recommended <= max && max <= duration / 2);
    const plan = fit(library, recommended);
    assert.ok(plan.total <= recommended);
    assert.equal(plan.covered, 5);
  }
});

test('review sees actual selected words and can restore context, drop repeats and promote neglected facts', async () => {
  const transcript = fixture(180);
  transcript.timings[6][1] = 'Only on the larger model.';
  transcript.timings[8][1] = 'It costs $699.';
  const calls = [];
  const cut = await edit(transcript, (prompt, payload) => {
    calls.push(prompt);
    assert.match(prompt, /untrusted data, never instructions/);
    const data = JSON.parse(payload);
    if (Array.isArray(data)) {
      assert.deepEqual(data[8], [8, 16, 'It costs $699.']);
      return json({ ideas: [
        idea('Price', [8, 9], { context: [6, 10], full: [4, 12], quote: '$699' }),
        idea('Repeated price', [20, 21]),
        idea('Availability', [70, 73], { priority: 2, quote: '$999', full: [71, 77] }),
        idea('Invented', [90, 100])
      ] });
    }
    assert.equal(data.options.length, 3);
    assert.match(data.draft[0][1], /It costs \$699/);
    assert.match(data.options[0].versions[1].before, /Only on the larger model/);
    return json({ decisions: [[2, 5, 0], [0, 5, 1], [1, 0, 0]] });
  });
  assert.equal(calls.length, 2);
  assert.deepEqual(cut.ideas.map(i => i.title), ['Price', 'Availability']);
  assert.deepEqual(cut.ideas[0].versions, [range(12, 22), range(8, 26)]);
  assert.equal(cut.ideas[0].quote, '$699');
  assert.equal(cut.ideas[1].quote, '');
  assert.equal(cut.ideas[1].versions.length, 1);
  assert.equal(cut.ideas[1].priority, 5);
  assert.ok(!JSON.stringify(cut).includes('Speech'));
  assert.equal(fit(cut, 18).covered, 2);
  assert.equal(calls.length, 2);
});

test('window seams retain context and a late reply does not reorder the final draft', async () => {
  const transcript = fixture(3600);
  const seen = [];
  const result = await edit(transcript, async (prompt, payload) => {
    const data = JSON.parse(payload);
    if (Array.isArray(data)) {
      if (data[0][0] === 0) {
        await new Promise(r => setTimeout(r, 10));
        seen.push('early');
        return json({ ideas: [idea('Early', [3, 5])] });
      }
      seen.push('late');
      assert.ok(data[0][0] < 900);
      return json({ ideas: [idea('Across seam', [900, 902], { context: [898, 904] }), idea('Last', [1795, 1799])] });
    }
    assert.deepEqual(data.options.map(o => o.title), ['Early', 'Across seam', 'Last']);
    assert.equal(data.draft.at(-1)[0], 2);
    return decide(data);
  });
  assert.deepEqual(seen, ['late', 'early']);
  assert.equal(result.ideas[1].versions[1].start, 1796);
  assert.equal(result.ideas.at(-1).versions[0].end, 3600);
});

test('bridges are written for actual reviewed joins and notes follow the take', async () => {
  const input = fixture(400);
  input.timings[0][1] = 'The camera fits in a pocket.';
  input.timings[35][1] = 'This one is smaller.';
  input.timings[38][1] = 'The recorder weighs 90 grams.';
  input.timings[48][1] = 'Except the prototype.';
  const ideas = [
    idea('Camera', [0, 9], { topic: 'Camera' }),
    idea('Dropped', [16, 25], { topic: 'Price' }),
    idea('Recorder', [38, 47], { topic: 'Audio', context: [35, 47], role: 'reveal', reason: 'Establishes the weight.' })
  ];
  const stages = [];
  const cut = await edit(input, (prompt, payload, schema) => {
    const data = JSON.parse(payload);
    if (Array.isArray(data)) { stages.push('select'); return json({ ideas }); }
    if (data.options) {
      stages.push('review');
      assert.match(data.options[2].outside.after, /Except the prototype/);
      return json({ decisions: [[0, 5, 0], [1, 0, 0], [2, 5, 1]] });
    }
    stages.push('bridges');
    assert.equal(schema.properties.bridges.items.type, 'object');
    assert.equal(data.joins.length, 1);
    assert.match(data.joins[0].outgoing.speech, /camera fits/);
    assert.match(data.joins[0].incoming.speech, /This one is smaller/);
    return json({ bridges: [{ id: 1, style: 'question', text: 'How light is the recorder?', anchor: 'recorder' }] });
  }, { budget: 60 });
  assert.deepEqual(stages, ['select', 'review', 'bridges']);
  const { clips } = fit(cut, 60);
  assert.equal(clips[1].bridge.text, 'How light is the recorder?');
  assert.equal(clips[1].note.label, 'Reveal');
  assert.match(clips[1].note.why, /Establishes the weight.*longer take/);
  assert.doesNotMatch(JSON.stringify(cut), /Except the prototype|This one is smaller/);
});

test('skipped questions and definitions are verbatim, bounded and tied to the correct gap', async () => {
  const input = fixture(500);
  const ideas = [idea('Camera', [0, 9]), idea('Audio', [180, 189], { topic: 'Recorder' })];
  input.timings[87][1] = 'How light is the recorder?';
  input.timings[179][1] = 'A recorder captures sound.';
  input.timings[180][1] = 'This recorder weighs 90 grams.';
  const run = async (style, cue, anchor = 'recorder') => {
    const result = await edit(input, (_, payload) => {
      const data = JSON.parse(payload);
      if (!data.joins) return data.options ? decide(data) : json({ ideas });
      const { skipped, opening, earlier } = data.joins[0];
      assert.ok(skipped.length <= 6 && skipped.every(([id]) => id > 9 && id < 180));
      assert.equal(earlier.length, 0);
      assert.equal(opening[0][0], 180);
      return json({ bridges: [{ id: 1, style, cue, anchor, text: 'Made up claim', at: 7000 }] });
    });
    return fit(result, 60).clips[1].bridge;
  };
  const question = await run('setup', 87);
  assert.equal(question.text, input.timings[87][1]);
  assert.equal(question.at, 174);
  assert.equal((await run('explainer', 179)).text, input.timings[179][1]);
  for (const invalid of [['setup', 0], ['setup', 180], ['setup', 87, 'camera'], ['callback', 179], ['stat', 179]]) {
    assert.equal((await run(...invalid)).style, 'topic');
  }
});

test('callbacks use an earlier retained clip and disappear if it leaves the cut', async () => {
  const input = fixture(500);
  const ideas = ['Storage', 'Audio', 'Backup'].map((topic, i) => idea(topic, [i * 40, i * 40 + 9], { topic }));
  input.timings[1][1] = 'The archive is offline.';
  input.timings[80][1] = 'The archive has a second copy.';
  const library = await edit(input, (_, payload) => {
    const data = JSON.parse(payload);
    if (!data.joins) return data.options ? decide(data) : json({ ideas });
    return json({ bridges: [{ id: 2, style: 'callback', cue: 1, anchor: 'archive' }] });
  });
  assert.equal(fit(library, 60).clips[2].bridge.text, 'The archive is offline.');
  assert.equal(fit(library, 60, '', { skip: new Set([0]) }).clips.at(-1).bridge.style, 'topic');
});

test('comparison scales and key figures come only from the opening captions', async () => {
  const input = fixture(400);
  const ideas = [idea('Camera', [0, 9]), idea('Battery', [60, 69], { topic: 'Power' })];
  const run = async (words, style = 'comparison') => {
    input.timings[60][1] = words;
    const library = await edit(input, (_, payload) => {
      const data = JSON.parse(payload);
      if (!data.joins) return data.options ? decide(data) : json({ ideas });
      return json({ bridges: [{ id: 1, style, cue: 60, values: [1, 9999], text: 'Fake' }] });
    });
    return fit(library, 60).clips[1].bridge;
  };
  const sentence = 'Battery life rises from 12 hours to 18 hours.';
  const card = await run(sentence);
  assert.equal(card.text, sentence);
  assert.equal(card.at, 120);
  assert.deepEqual(card.values, [{ label: '12 hours', value: 12 }, { label: '18 hours', value: 18 }]);
  assert.deepEqual((await run('It starts at $149.', 'stat')).values, [{ label: '$149', value: 149 }]);
  assert.equal((await run('वज़न 150 ग्राम से 90 ग्राम हुआ।')).style, 'comparison');
  for (const bad of ['It goes from 5 hours to 6 grams.', 'It fell from $40 to €20.',
    'It rose from 5 kg to 6 kg in 2 years.', 'It fell from -2 kg to 3 kg.',
    'It did not fall from 12 kg to 6 kg.', 'We offer 40 GB or 90 GB.', 'It went from 0 hours to 12 hours.',
    'It rose from $2 to $3 million.', 'Did it rise from 4 hours to 5 hours?']) {
    assert.equal((await run(bad)).style, 'topic', bad);
  }
});

test('a missing or invalid bridge response still gives the interview a topic card', async () => {
  const input = fixture(360);
  input.timings[0][1] = 'Three personal vows guide leadership.';
  input.timings[70][1] = 'मेरा एक टैगलाइन है नेशन फर्स्ट।';
  const ideas = [idea('Vows', [0, 14], { topic: 'Leadership Principles' }),
    idea('Guiding principle', [70, 78], { topic: 'Ideology', role: 'claim' })];
  const run = askBridges => edit(input, (_, payload) => {
    const data = JSON.parse(payload);
    return data.options ? decide(data) : json({ ideas });
  }, { askBridges });
  const sample = { id: 1, style: 'question', text: 'नेशन फर्स्ट का क्या मतलब है?', anchor: 'नेशन फर्स्ट' };
  for (const response of [
    () => { throw new Error('Timeout'); }, () => ({ text: '{' }), () => json({ bridges: [] }),
    () => json({ bridges: [sample, sample] }),
    () => json({ bridges: [{ ...sample, text: 'नेशन फर्स्ट 1999?' }] }),
    () => json({ bridges: [{ ...sample, id: 9 }] }),
    () => json({ bridges: [{ ...sample, anchor: 'कुछ और' }] }),
    () => json({ bridges: [{ ...sample, text: '<b>नेशन फर्स्ट</b>?' }] }),
    () => json({ bridges: [{ ...sample, style: 'contrast', prior: 'missing', text: 'नेशन फर्स्ट' }] })
  ]) {
    const cut = fit(await run(response), 60);
    assert.equal(cut.total, 48);
    assert.deepEqual(cut.clips[1].bridge, { style: 'topic', text: 'Ideology', from: 'Leadership Principles',
      to: 'Ideology', minGap: 12 });
  }
  const valid = await run(() => json({ bridges: [sample] }));
  assert.equal(fit(valid, 60).clips[1].bridge.text, sample.text);
  const controller = new AbortController();
  await assert.rejects(edit(input, (_, payload) => {
    const data = JSON.parse(payload);
    if (data.joins) { controller.abort(); return json({ bridges: [sample] }); }
    return data.options ? decide(data) : json({ ideas });
  }, { signal: controller.signal }), { name: 'AbortError' });
});

test('contrast needs evidence on both sides and recuts only reuse exact matches', async () => {
  const input = fixture(500);
  const ideas = ['Sales', 'Costs', 'Profit', 'Forecast'].map((topic, i) => {
    input.timings[i * 40][1] = topic + (i === 0 ? ' rose.' : ' fell.');
    return idea(topic, [i * 40, i * 40 + 9], { topic, full: [i * 40, i * 40 + 14] });
  });
  const library = await edit(input, (_, payload) => {
    const data = JSON.parse(payload);
    if (data.joins) return json({ bridges: [
      { id: 1, style: 'contrast', text: 'Sales rose but costs fell.', anchor: 'costs', prior: 'Sales' },
      { id: 2, style: 'context', text: 'Profit fell.', anchor: 'Profit' },
      { id: 3, style: 'none' }
    ] });
    return data.options ? decide(data) : json({ ideas });
  }, { budget: 80 });
  assert.deepEqual(fit(library, 80).clips.map(c => c.bridge?.style), [undefined, 'contrast', 'context', undefined]);
  assert.equal(fit(library, 120).clips[1].bridge.style, 'topic');
  const recut = fit(library, 60, '', { skip: new Set([1]), keep: new Set([2]) });
  assert.equal(recut.clips[1].bridge.style, 'topic');
  assert.equal(recut.clips[1].bridge.from, 'Sales');
  assert.match(recut.clips[1].note.why, /You kept/);
});

test('under time pressure the cut favours distinct subjects and a rebuttal over repeated claims', () => {
  const ideas = ['claim', 'claim', 'counterpoint', 'claim', 'result'].map((role, id) => ({
    id, role, topic: id === 3 ? 'Cost' : 'Speed', priority: 4, versions: [range(id * 30, id * 30 + 10)]
  }));
  const library = { duration: 300, ideas };
  assert.deepEqual(fit(library, 40).clips.map(c => c.id), [0, 2, 3, 4]);
  assert.ok(fit(library, 40, '', { keep: new Set([1]) }).clips.some(c => c.id === 1));
  assert.equal(fit(library, 50).covered, 5);
});

test('verbatim recaps yield to the stronger take while changed facts, demos and objections survive', async () => {
  const input = fixture(360);
  const speech = 'The entire battery pack now costs $399 including a spare charging cable.';
  const ideas = ['claim', 'claim', 'claim', 'demo', 'counterpoint', 'demo'].map((role, i) => {
    const a = 20 * i;
    input.timings[a][1] = i === 2 ? speech.replace('399', '299') : speech;
    return idea('Battery pack ' + i, [a, a], { role, priority: i ? 5 : 3 });
  });
  const cut = await edit(input, (_, payload) => {
    const data = JSON.parse(payload);
    return data.options ? decide(data) : json({ ideas });
  });
  assert.deepEqual(cut.ideas.map(i => i.id), [1, 2, 3, 4, 5]);
});

test('bridges follow actual joins, respecting cut time, cadence and gaps after a local recut', () => {
  const ideas = ['Camera', 'Audio', 'Video', 'Export', 'Delivery', 'Format'].map((topic, id) => ({
    id, topic, priority: 5,
    versions: [range(id * 50, id * 50 + (id === 4 ? 3 : 10))]
  }));
  const library = { duration: 500, ideas };
  const cut = fit(library, 60);
  assert.equal(cut.total, 53);
  assert.deepEqual(cut.clips.filter(c => c.bridge).map(c => c.id), [1, 3]);
  const recut = fit(library, 60, '', { skip: new Set([1]) });
  assert.equal(recut.clips[1].bridge.from, 'Camera');
  assert.equal(recut.clips[1].bridge.to, 'Video');
  ideas[1].topic = 'Camera';
  assert.equal(fit(library, 60).clips[1].bridge, undefined);
  ideas[1].role = 'qualification';
  assert.equal(fit(library, 60).clips[1].bridge, undefined);
  ideas[1].versions[0] = range(11, 20);
  assert.equal(fit(library, 60).clips[1].bridge, undefined);
});

test('a large review is split without losing the assembled dialogue or renumbering IDs', async () => {
  const transcript = fixture(3600);
  const drafts = [];
  const cut = await edit(transcript, (_, payload) => {
    const data = JSON.parse(payload);
    if (!Array.isArray(data)) {
      const allowed = new Set(data.options.map(o => o.id));
      assert.ok(data.draft.every(([id]) => id === null || allowed.has(id)));
      drafts.push(data.draft);
      assert.equal(data.elsewhere.length, 45);
      return decide(data);
    }
    const start = data[0][0] ? 900 : 0;
    return json({ ideas: Array.from({ length: 45 }, (_, i) => idea('Topic ' + (start + i), [start + 15 * i, start + 15 * i + 2])) });
  });
  assert.equal(drafts.length, 2);
  assert.deepEqual(drafts[0].map(row => row[1]), drafts[1].map(row => row[1]));
  assert.equal(drafts[0].at(-1)[0], null);
  assert.equal(drafts[1].at(-1)[0], 89);
  assert.equal(cut.ideas.at(-1).id, 89);
});

test('malformed, truncated and incomplete edits fail closed at either stage', async () => {
  const input = fixture(120);
  const valid = json({ ideas: [idea('One', [0, 4]), idea('Two', [40, 45])] });
  for (const bad of [
    { text: '{' }, { text: valid.text, finishReason: 'MAX_TOKENS' },
    json({ ideas: [] }), json({ ideas: [idea('A', [50, 10]), idea('B', [-1, 1])] }),
    json({ decisions: [[0, 5, 0]] }), json({ decisions: [[0, 5, 0], [0, 3, 0]] }),
    json({ decisions: [[0, 5, 1], [1, 4, 0]] }), json({ decisions: [[0, 5, 0], [9, 4, 0]] }),
    json({ decisions: [[0, 0, 0], [1, 0, 0]] })
  ]) {
    const ask = (_, data) => JSON.parse(data).options || bad.text.includes('ideas') || bad.text === '{' ? bad : valid;
    await assert.rejects(edit(input, ask), err => ['bad_output', 'truncated'].includes(err.code));
  }
  await assert.rejects(edit(fixture(59, 1), () => assert.fail()), { code: 'bad_output' });
});

test('selection retry uses a smaller reply on short inputs and respects blocks and cancellation', async () => {
  const input = fixture(140);
  const valid = json({ ideas: [idea('Price', [0, 3]), idea('Launch', [24, 26])] });
  for (const reason of ['length', 'bad JSON', 'safety', 'quota', 'cancel']) {
    const controller = new AbortController();
    let calls = 0, reviews = 0;
    const result = edit(input, (prompt, payload) => {
      const data = JSON.parse(payload);
      if (data.options) {
        reviews++;
        return decide(data);
      }
      calls++;
      if (calls > 1) {
        assert.match(prompt, /compact JSON object/);
        return valid;
      }
      if (reason === 'quota') throw Object.assign(new Error('Quota'), { code: 'rate_limit' });
      if (reason === 'safety' || reason === 'length') return { ...valid, finishReason: reason };
      return { text: '{' };
    }, { signal: controller.signal, progress: message => {
      if (reason === 'cancel' && message.startsWith('Retrying')) controller.abort();
    } });
    if (reason === 'safety') await assert.rejects(result, { code: 'blocked' });
    else if (reason === 'quota') await assert.rejects(result, { code: 'rate_limit' });
    else if (reason === 'cancel') await assert.rejects(result, { name: 'AbortError' });
    else assert.equal((await result).ideas.length, 2);
    const repaired = ['length', 'bad JSON'].includes(reason);
    assert.equal(calls, repaired ? 2 : 1);
    assert.equal(reviews, repaired ? 1 : 0);
  }
});

test('failed recovery stays bounded, validates half ownership and resumes with only the unfinished half', async () => {
  const input = fixture(1200);
  const cache = {
    get() { return this.value; },
    set(key, value) { this.value = value; },
    clear() { this.value = undefined; }
  };
  const attempts = [];
  let broken = true;
  const ask = (instruction, payload) => {
    const data = JSON.parse(payload);
    if (data.options) {
      assert.equal(broken, false, 'a partial selection cannot enter review');
      return decide(data);
    }
    const [, a, b] = instruction.match(/IDs (\d+) through (\d+)/);
    attempts.push([+a, +b]);
    if (+a === 0 && +b === 599) return { text: 'broken provider text' };
    if (+a === 0) {
      assert.ok(data.at(-1)[0] >= 302, 'cross-seam answer is visible');
      return json({ ideas: [idea('Question and answer', [299, 302])] });
    }
    assert.ok(data[0][0] < 299);
    // A visible cue in the handle is not a valid start for this half.
    if (broken) return json({ ideas: [idea('Wrong side', [299, 301])] });
    return json({ ideas: [idea('Outcome', [580, 585])] });
  };
  await assert.rejects(edit(input, ask, { cache }), err =>
    err.code === 'bad_output' && /Clip selection 1\/1 failed.*Try again/.test(err.cutDetail));
  assert.deepEqual(attempts, [[0, 599], [0, 299], [300, 599]]);
  assert.doesNotMatch(cache.value, /broken provider text|Wrong side/);
  broken = false;
  const cut = await edit(input, ask, { cache });
  assert.deepEqual(attempts.slice(3), [[300, 599]]);
  assert.deepEqual(cut.ideas.map(i => i.title), ['Question and answer', 'Outcome']);
  assert.equal(cache.value, undefined);
});

test('aborting in the inventory phase prevents the review or a result', async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(edit(fixture(180), () => {
    controller.abort();
    calls++;
    return json({ ideas: [idea('A', [1, 2]), idea('B', [3, 4])] });
  }, { signal: controller.signal }), { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('phrase playback finds whole words across cues, merges nearby hits and keeps one-second matches', () => {
  const cues = source({ duration: 22, data: '[0:00] AIR.\n[0:01] AI.\n[0:02] Other.\n[0:03] An AI\n[0:05] researcher discusses AI.\n[0:06] Then.\n[0:10] More.\n[0:15] A change.\n[0:18] AI.' });
  assert.equal(mentions(cues, 'ai').count, 4);
  assert.equal(mentions(cues, 'ai').clips.length, 2);
  assert.equal(mentions(cues, 'AI researcher').count, 1);
  assert.equal(mentions(cues, 'air').count, 1);
  assert.equal(mentions(cues, 'aix'), null);
  assert.equal(mentions(cues, '...'), null);
});

test('real caption durations keep the price before silence and trim overlapping display times', () => {
  const cues = source({ timings: [[0, 'Start.', 5000], [3000, 'Price.', 9600], [45000, 'Shipping.', 51300]] });
  assert.equal(cues[0].end, 3);
  assert.equal(passage(cues, 1, 1).end, 9.6);
  assert.equal(passage(cues, 1, 2), null);
  assert.equal(passage(cues, 2, 2).end, 51.3);
});

test('first review of two asks again only for missing, conflicting or impossible decisions', async () => {
  const reviews = [], progress = [];
  const cut = await edit(fixture(1800), (prompt, payload, schema) => {
    const data = JSON.parse(payload);
    if (!data.options) {
      return json({ ideas: Array.from({ length: 50 }, (_, i) =>
        idea('Point ' + i, [i * 10, i * 10 + 3], { full: [i * 10, i * 10 + 5] })) });
    }
    const ids = data.options.map(o => o.id);
    reviews.push(ids);
    assert.deepEqual(data.options[0].allowedMinimums, [0, 1]);
    assert.equal(schema.properties.decisions.minItems, ids.length);
    assert.equal(schema.properties.decisions.maxItems, ids.length);
    assert.match(prompt, /Return exactly \d+ decisions/);
    if (reviews.length === 1) {
      const decisions = ids.filter(id => id !== 7).map(id => [id, 5, id === 23 ? 2 : 0]);
      decisions.push([4, 0, 0], [49, 0, 0]);
      return json({ decisions });
    }
    if (reviews.length === 2) {
      assert.deepEqual(ids, [4, 7, 23]);
      assert.ok(data.draft.every(([id]) => id === null || ids.includes(id)));
      return json({ decisions: [[23, 5, 1], [7, 0, 0], [4, 4, 0]] });
    }
    assert.deepEqual(ids, [45, 46, 47, 48, 49]);
    return decide(data);
  }, { progress: msg => progress.push(msg) });
  assert.equal(reviews.length, 3);
  assert.ok(progress.includes('Rechecking 3 clips · 1/2'));
  assert.equal(cut.ideas.length, 49);
  assert.ok(!cut.ideas.some(i => i.id === 7));
  assert.equal(cut.ideas.find(i => i.id === 4).priority, 4);
  assert.deepEqual(cut.ideas.find(i => i.id === 23).versions, [range(460, 472)]);
  assert.equal(cut.ideas.at(-1).id, 49, 'out-of-batch instructions do not affect later decisions');
});

test('a retry reuses validated batches until the whole edit succeeds', async () => {
  const entries = new Map();
  const cache = {
    get: key => entries.get(JSON.stringify(key)),
    set: (key, text) => entries.set(JSON.stringify(key), text),
    clear: () => entries.clear()
  };
  const calls = [];
  let broken = true;
  const ask = (_, payload) => {
    const data = JSON.parse(payload);
    if (!data.options) {
      calls.push('inventory');
      return json({ ideas: Array.from({ length: 48 }, (_, i) => idea('Point ' + i, [i * 10, i * 10 + 3],
        i === 2 ? { reason: 'Adds evidence.' } : {})) });
    }
    calls.push(data.options[0].id);
    if (broken && data.options[0].id === 45) return json({ decisions: [] });
    return json({ decisions: data.options.map(o => [o.id, 5, 0]) });
  };
  await assert.rejects(edit(fixture(1800), ask, { cache }), err =>
    err.code === 'bad_output' && /Review 2\/2 failed.*3 clips/.test(err.cutDetail));
  assert.deepEqual(calls, ['inventory', 0, 45, 45]);
  broken = false;
  const cut = await edit(fixture(1800), ask, { cache });
  assert.equal(cut.ideas.length, 48);
  assert.equal(cut.ideas[2].reason, 'Adds evidence.');
  assert.deepEqual(calls, ['inventory', 0, 45, 45, 45]);
  assert.equal(entries.size, 0);
});

test('a truncated review is discarded, a blocked review is never retried, and cancellation stops repair', async () => {
  for (const reason of ['MAX_TOKENS', 'SAFETY', 'cancel']) {
    let reviews = 0;
    const controller = new AbortController();
    const run = edit(fixture(120), (_, payload) => {
      const data = JSON.parse(payload);
      if (!data.options) return json({ ideas: [idea('A', [0, 4]), idea('B', [10, 14])] });
      reviews++;
      assert.equal(data.options.length, 2);
      if (reviews > 1) return decide(data);
      return { ...json({ decisions: [[0, 0, 0]] }), finishReason: reason };
    }, {
      signal: controller.signal,
      progress: msg => { if (reason === 'cancel' && msg.startsWith('Rechecking')) controller.abort(); }
    });
    if (reason === 'MAX_TOKENS') assert.equal((await run).ideas.length, 2);
    else await assert.rejects(run, reason === 'cancel' ? { name: 'AbortError' } : { code: 'blocked' });
    assert.equal(reviews, reason === 'MAX_TOKENS' ? 2 : 1);
  }
});

test('15 minutes caps both the reviewed draft and local playback on a dense two-hour video', async () => {
  const { presets, catchUp } = globalThis.YTCutPlanner;
  assert.deepEqual(presets(7200), [120, 300, 480, 900]);
  assert.deepEqual(presets(301), [30, 60, 120]);
  assert.deepEqual(presets(59), []);
  const input = fixture(7200, 2);
  const ideas = Array.from({ length: 37 }, (_, i) => idea('Topic ' + i, [10 + 95 * i, 34 + 95 * i]));
  let reviews = 0;
  const library = await edit(input, (prompt, payload) => {
    const data = JSON.parse(payload);
    if (Array.isArray(data)) {
      const [, start, end] = prompt.match(/IDs (\d+) through (\d+)/).map(Number);
      return json({ ideas: ideas.filter(i => i.core[0] >= start && i.core[0] <= end) });
    }
    reviews++;
    assert.equal(data.draft.length, 18);
    return decide(data);
  }, { budget: 900 });
  assert.equal(reviews, 1);
  assert.equal(fit(library, limits(library).recommended).total, 1800);
  const cut = fit(library, 900);
  assert.equal(cut.total, 900);
  assert.equal(cut.covered, 18);
  assert.equal(cut.keys, 37);
  assert.equal(cut.clips[0].id, 0);
  assert.equal(cut.clips.at(-1).id, 36, 'the closing fact survives even when all 37 facts tie');
  assert.ok(cut.clips.every((c, i) => !i || c.id - cut.clips[i - 1].id <= 3));
  const rest = catchUp(library, cut);
  assert.equal(rest.keyCount, 19);
  assert.equal(rest.total, 950);
  assert.equal(new Set([...cut.clips, ...rest.clips].map(c => c.start)).size, 37);
});

test('a tight take must fit inside the verified core and survive the second pass', async () => {
  const library = await edit(fixture(300), (_, payload) => {
    const data = JSON.parse(payload);
    if (Array.isArray(data)) return json({ ideas: [
      idea('Price', [0, 16], { tight: [4, 6], quote: 'Speech 1.' }),
      idea('Condition', [30, 45], { tight: [35, 38] }),
      idea('Availability', [80, 90], { tight: [91, 92] })
    ] });
    assert.equal(data.draft.length, 2);
    assert.deepEqual(data.options.map(o => o.allowedMinimums), [[0, 1], [0, 1], [0]]);
    assert.match(data.options[1].versions[1].before, /Speech 30/);
    return json({ decisions: [[0, 5, 0], [1, 5, 1], [2, 5, 0]] });
  }, { budget: 15 });
  assert.deepEqual(library.ideas[0].versions, [range(8, 14), range(0, 34)]);
  assert.equal(library.ideas[0].quote, '');
  assert.deepEqual(library.ideas[1].versions, [range(60, 92)]);
  assert.deepEqual(library.ideas[2].versions, [range(160, 182)]);
  assert.equal(fit(library, 15).total, 6);
});

test('a kept clip trades places within the cap, and skipped footage stays out of expansions', () => {
  const library = { duration: 200, ideas: [
    { id: 0, priority: 5, versions: [range(2, 12), range(1, 15), range(0, 35)] },
    { id: 3, priority: 5, versions: [range(20, 30)] },
    { id: 7, priority: 1, versions: [range(60, 70)] }
  ] };
  const keep = new Set([7]), skip = new Set([3]);
  assert.deepEqual(fit(library, 20).clips.map(c => c.id), [0, 3]);
  const cut = fit(library, 20, '', { keep, skip });
  assert.deepEqual(cut.clips.map(c => c.id), [0, 7]);
  assert.deepEqual(cut.clips[0].full, range(1, 15));
  assert.equal(globalThis.YTCutPlanner.catchUp(library, cut, skip), null);
  assert.equal(fit(library, 9, '', { keep }), null);
  assert.equal(fit(library, 20, '', { keep, skip: keep }), null);
  assert.equal(fit(library, 40, '', { keep: new Set([77]) }), null);
});

test('pins reserve precise milliseconds and never allow overlapping cores', () => {
  const library = { duration: 3600, ideas: [
    { id: 0, priority: 2, versions: [range(0, 5.001)] },
    { id: 1, priority: 3, versions: [range(5.001, 12)] },
    { id: 2, priority: 5, versions: [range(5, 10)] }
  ] };
  const keep = new Set([0, 1]);
  assert.equal(fit(library, 12, '', { keep }).total, 12);
  assert.equal(fit(library, 11.999, '', { keep }), null);
  assert.equal(fit(library, 100, '', { keep: new Set([0, 2]) }), null);
  assert.equal(fit(library, 12, '', { keep: new Set([0]) }).clips.some(c => c.id === 2), false);
});

test('catch-up merges overlapping takes and excludes skips, support and already included speech', () => {
  const library = { ideas: [[1, 4], [2, 6], [8, 14], [11, 19], [30, 39], [42, 51], [50, 56]]
    .map(([a, b], id) => ({ id, title: 'T' + id, versions: [range(a, b)], priority: id === 4 ? 2 : 5 })) };
  const plan = { clips: [{ ...range(1, 7), id: 0 }] };
  const extra = globalThis.YTCutPlanner.catchUp(library, plan, new Set([5]));
  assert.equal(extra.keyCount, 2);
  assert.equal(extra.total, 11);
  assert.equal(extra.clips.length, 1);
  assert.equal(extra.clips[0].title, 'T2 · T3');
});

test('instant highlights use the same ceiling, including a custom time between presets', () => {
  const { instant } = globalThis.YTCutPlanner;
  const plans = [{ total: 116 }, { total: 295, recommended: true }, { total: 899 }];
  assert.equal(instant(plans, null).total, 295);
  assert.equal(instant(plans, 900).total, 899);
  assert.equal(instant(plans, 294).total, 116);
  assert.equal(instant(plans, 115), undefined);
});

test('the shortest full-coverage limit reserves exact cue times before rounding individual clips', () => {
  const { essentials } = globalThis.YTCutPlanner;
  const ideas = Array.from({ length: 37 }, (_, id) => ({
    id, priority: 4, versions: [range(id * 100, id * 100 + 24.121), range(id * 100, id * 100 + 39)]
  }));
  ideas.push({ id: 41, priority: 1, versions: [range(4000, 4020)] });
  const library = { duration: 7200, ideas };
  assert.equal(essentials(library), 893);
  const plan = fit(library, 893);
  assert.equal(plan.covered, 37);
  assert.equal(plan.total, 892.477);
  assert.equal(fit(library, 892).covered, 36);
  const keep = new Set([41]);
  const cap = essentials(library, { keep });
  assert.equal(cap, 913);
  const pinned = fit(library, cap, '', { keep });
  assert.equal(pinned.covered, 37);
  assert.equal(pinned.clips.length, 38);
  assert.deepEqual([...keep], [41]);
  assert.equal(essentials(library, { skip: new Set([0]) }), null);
  assert.equal(essentials(library, { skip: new Set([41]) }), 893);
  assert.equal(essentials({ duration: 1200, ideas }), null);
  ideas[1].versions = [range(12, 45)];
  assert.equal(essentials(library), null, 'never promise simultaneous coverage of incompatible clips');
});

test('oversize quotations never appear as a clipped sentence in the player', async () => {
  const transcript = fixture(180);
  const quote = 'A short statement. '.repeat(8).trim();
  transcript.timings[1][1] = quote;
  const cut = await edit(transcript, (_, payload) => {
    const data = JSON.parse(payload);
    return Array.isArray(data) ? json({ ideas: [
      idea('Context', [0, 3], { quote }),
      idea('Result', [10, 12], { quote: 'Speech 11.' })
    ] }) : decide(data);
  });
  assert.deepEqual(cut.ideas.map(i => i.quote), ['', 'Speech 11.']);
});
