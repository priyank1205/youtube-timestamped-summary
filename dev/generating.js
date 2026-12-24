// Plays the wait in the preview: the real panel, the real draft reader, and
// replies that arrive at the pace each AI was measured at on a real video.
// preview.html?who=claude|gemini|chatgpt|long|fail|quick. &gen=today draws the
// wait as it was before the live view, for generating.html to compare with.
const WAIT_SHAPE = [0,0,0,0.11,0.07,0.31,0.49,0.3,0.45,0.57,0.88,0.9,0.55,0.8,0.63,0.63,0.52,0.38,0.27,0.64,0.55,0.54,0.46,0.65,0.14,0.15,0.67,0.43,0.22,0.73,0.36,0.72,0.74,0.6,0.62,0.54,0.84,0.91,0.34,0.34,0.77,0.47,0.92,0.86,0.77,0.63,0.31,0.79,0.92,0.78,0.86,0.85,0.8,0.08,0.46,0.31,0.66,0.5,0.87,0.95,0.64,0.77,0.42,0.94,0.81,1,0.46,1,1,0.7,0.42,0.9];
// Seconds: when the captions are in, the first words, the last ones.
const PACE = {
    quick: { ready: 0.1, first: 0.3, last: 0.9 },
    claude: { name: 'Claude', ready: 0.9, first: 2.9, last: 11, usual: 10 },
    gemini: { name: 'Gemini', ready: 0.9, first: 16.7, last: 18.5, usual: 20 },
    chatgpt: { name: 'ChatGPT', ready: 0.9, whole: 29.9, usual: 30 },
    long: { name: 'Claude', ready: 1.2, first: 3.2, last: 14, parts: 4 },
    fail: { name: 'Claude', ready: 0.9, first: 2.9, last: 11, failAt: 6 }
};
// ?error=<code>: the error card for any code in scripts/errors.js, as the
// background would send it. ?as=<provider id> says which AI failed, ?level= the
// detail asked for, and ?alone=1 leaves no other AI to switch to.
// error=limit is a plan that ran out, limit-only the same with ?alone=1.
async function previewFailure(query) {
    const [{ classifyError, readUsageLimit }, { PROVIDERS }] = await Promise.all([
        import('../scripts/errors.js'), import('../scripts/providers.js')]);
    const asked = query.get('error');
    const limit = asked.startsWith('limit');
    const code = limit ? 'usage_limit' : asked === '1' ? 'provider_down' : asked;
    const provider = PROVIDERS[query.get('as') || 'claude_subscription'];
    const said = limit ? "You've hit your 5-hour limit · resets 12:20am (Asia/Calcutta)" : 'Something this panel has never seen';
    const early = ['no_captions', 'captions_unreadable', 'captions_unplayed', 'video_changed', 'busy'].includes(code);
    const error = classifyError({ code, message: said, said, limit: limit ? readUsageLimit(said) : null }, early ? {} : {
        provider: provider.id, model: provider.defaultModel, detail: query.get('level') || 'standard',
        ai: { name: provider.name.replace(/ subscription$/, ''), plan: !!provider.isLocal, signIn: provider.signIn }
    });
    const others = ['gemini', 'chatgpt_subscription'].filter((id) => id !== provider.id);
    const alone = early || query.has('alone') || asked === 'limit-only' || !error.switchAi;
    error.writers = alone ? [] : [provider.id, ...others].map((id, i) => ({
        id, name: PROVIDERS[id].name, icon: PROVIDERS[id].svgIcon, current: !i }));
    return error;
}

let waitRun = 0;
async function playWait(meta, cb, { sample, duration, writer }) {
    const query = new URLSearchParams(location.search);
    const failure = !writer && query.get('error') && await previewFailure(query);
    const pace = failure && query.get('error') !== '1' ? { ...PACE.quick, failAt: 0.6 } : PACE[failure ? 'fail' : query.get('who')] || PACE.quick;
    const run = ++waitRun;
    const { summary, highlights } = await sample;
    const [{ createDraft }, { formatTimestamp }] = await Promise.all([
        import('../scripts/draft-reader.js'), import('../scripts/summary-validator.js')]);
    const live = () => run === waitRun && isCurrentGeneration(meta);
    const at = (s, fn) => setTimeout(() => { if (live()) fn(); }, s * 1000);
    const cues = Array.from({ length: duration + 1 }, (_, s) => ({ seconds: s, label: formatTimestamp(s), text: 'word' }));

    updateGenerateButton('extracting');
    at(pace.ready, () => updateGenerateButton('transcript', {
        shape: WAIT_SHAPE, words: 11284, duration, writer: pace.name || 'Claude', usual: pace.usual || null
    }));
    if (pace.failAt) at(pace.failAt, async () => cb({ success: false, error: failure || await previewFailure(new URLSearchParams('error=1')) }));

    const draft = createDraft({ cues, parts: pace.parts || 0 });
    const show = () => updateGenerateButton('draft', draft.read());
    const text = summary.text.replace(/^@term.*\n?/gm, '');
    const type = (index, body, from, to) => {
        const steps = Math.max(2, Math.round((to - from) / 0.12));
        for (let i = 1; i <= steps; i++) {
            at(from + (to - from) * i / steps, () => {
                draft.write(index, body.slice(0, Math.ceil(body.length * i / steps)), i === steps);
                show();
            });
        }
    };
    let end = pace.whole || pace.last;
    if (pace.parts) {
        at(pace.ready + 0.3, () => updateGenerateButton('calling_api', `Writing ${pace.parts} parts at once`));
        const lines = text.split('\n').filter((l) => !l.startsWith('>'));
        const size = Math.ceil(lines.length / pace.parts);
        const ends = [0.86, 1, 0.7, 0.93];
        for (let i = 0; i < pace.parts; i++) {
            type(i, lines.slice(i * size, (i + 1) * size).join('\n') + '\n', pace.first + i * 0.35, pace.first + (pace.last - pace.first) * ends[i]);
        }
        at(end, () => updateGenerateButton('calling_api', 'Writing the overview'));
        end += 3;
    } else if (pace.first) type(0, text, pace.first, pace.last);
    if (!pace.failAt || pace.failAt > end) {
        at(end + 0.05, () => { renderTimestampsUI(summary.text, { ...meta, highlights, points: summary.points.length }); cb({ success: true }); });
    }
}

window.startGenerating = () => {
    waitRun++;
    cancelActiveRequest('restart');
    clearSummaryCache(getCurrentVideoId());
    renderEmptyState(document.querySelector('.yt-timestamps-container'));
    setTimeout(() => document.querySelector('.yt-timestamps-generate-button').click(), 500);
};

if (new URLSearchParams(location.search).get('gen') === 'today') {
    document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="generating.css">');
    const label = (text) => {
        const button = document.querySelector('.yt-timestamps-generate-button');
        if (!button) return;
        button.disabled = true;
        button.textContent = '';
        const spinner = document.createElement('span');
        spinner.className = 'yt-spinner';
        button.append(spinner, text);
        document.querySelector('.yt-timestamps-panel').classList.add('yt-generating');
    };
    window.updateGenerateButton = (phase, payload) => {
        if (phase === 'extracting') label('Extracting transcript...');
        else if (phase === 'transcript') label('Generating summary...');
        else if (phase === 'draft' && payload.parts) label(`Generating summary... ${payload.parts - 1}/${payload.parts} parts`);
        else if (phase === 'error') {
            document.querySelector('.yt-timestamps-panel').classList.remove('yt-generating');
            renderErrorBlock(normalizeError(payload));
        }
    };
}
