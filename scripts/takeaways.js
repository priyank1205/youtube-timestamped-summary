// scripts/takeaways.js
//
// The Takeaways tab. The summary follows the clock; the takeaways follow the ideas,
// each gathered from wherever in the video it comes up.
//
// One page at four lengths. You say how long you have, and it unfolds where you are:
// the main line, then every takeaway, then why, then the specifics. Above it is the
// video as one line, with an arc joining the moments behind each takeaway.
//
// Nothing is asked of an AI until the tab is opened (START_TAKEAWAYS). The work is
// done in scripts/takeaways-writer.js and arrives here as TAKEAWAYS messages. Every
// word of it comes from a model, so it is only ever set as text.

// What is known about each video's takeaways. It outlives the panel, which is drawn
// again when a summary is rewritten or the miniplayer closes.
const _takeaways = new Map();   // videoId -> { id, phase, ideas, seconds, data, error, timer, fresh }
let _takeawaysView = null;
let _takeawaysLevel = 1;

const TAKEAWAYS_SILENCE_MS = 120000;
// A shorter video fits in the head, and a map of it says nothing.
const TAKEAWAYS_MAP_FROM = 10 * 60;
const TAKEAWAYS_WPM = 230;
const TAKEAWAYS_WORK = ['finding', 'writing', 'written'];

const takeawayEl = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    if (tag === 'button') node.type = 'button';
    return node;
};
const takeawaySvg = (tag, attrs) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    return node;
};
const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

// --- The work ----------------------------------------------------------------

function changeTakeaways(run, change) {
    Object.assign(run, change);
    if (_takeaways.get(run.videoId) === run) _takeawaysView?.draw(run);
}

function askForTakeaways(videoId, { writer } = {}) {
    stopTakeaways(videoId);
    const run = { id: newRequestId(), videoId, phase: 'finding', ideas: [], seconds: 0, data: null, error: null, fresh: false };
    _takeaways.set(videoId, run);
    const fail = (error) => { clearTimeout(run.timer); changeTakeaways(run, { phase: 'error', error }); };
    // Measures silence, as for a summary. Every message puts it off.
    run.heard = () => {
        clearTimeout(run.timer);
        // Being checked: what is on screen is whole, so a long check fails nobody.
        if (run.phase === 'written') return;
        run.timer = setTimeout(() => {
            stopTakeaways(videoId);
            _takeaways.set(videoId, run);
            fail(LOCAL_ERRORS.timeout);
        }, TAKEAWAYS_SILENCE_MS);
    };
    run.heard();
    changeTakeaways(run, {});
    try {
        chrome.runtime.sendMessage({ action: 'START_TAKEAWAYS', videoId, requestId: run.id, ...(writer ? { writer } : {}) }, (reply) => {
            const lost = chrome.runtime.lastError;
            if (_takeaways.get(videoId) !== run || run.phase === 'error' || reply?.cancelled) return;
            // Something went wrong during the check: what is on screen is whole.
            if (!reply?.success && run.data && run.phase === 'written') reply = { success: true, data: { ...run.data, checking: false } };
            if (!reply?.success) { fail(lost || !reply ? LOCAL_ERRORS.disconnected : reply.error); return; }
            clearTimeout(run.timer);
            changeTakeaways(run, { phase: 'done', data: reply.data, fresh: true });
        });
    } catch {
        fail(LOCAL_ERRORS.disconnected);
    }
}

// Forget a video's takeaways, and stop the AI if it is still writing them.
function stopTakeaways(videoId) {
    const run = _takeaways.get(videoId);
    if (!run) return;
    _takeaways.delete(videoId);
    clearTimeout(run.timer);
    if (!TAKEAWAYS_WORK.includes(run.phase)) return;
    try {
        chrome.runtime.sendMessage({ action: 'CANCEL_TAKEAWAYS', requestId: run.id }, () => void chrome.runtime.lastError);
    } catch { /* The extension was reloaded. */ }
}

// A TAKEAWAYS message from the worker.
function hearTakeaways({ videoId, requestId, phase, data }) {
    const run = _takeaways.get(videoId);
    if (!run || run.id !== requestId || !TAKEAWAYS_WORK.includes(run.phase)) return;
    run.heard();
    if (phase === 'finding' || phase === 'writing') {
        changeTakeaways(run, { phase, ideas: data.ideas, seconds: data.seconds, ...(data.draft ? { data: data.draft } : {}) });
    } else if (phase === 'written') {
        changeTakeaways(run, { phase, data });
        run.heard();
    }
}

// --- The words ---------------------------------------------------------------

const takeawayGroups = (data) => [
    ...data.groups.map((group) => ({ key: `g ${group.name.toLowerCase()}`, name: group.name, items: group.items.map((it) => ({ ...it, key: `t ${it.id}` })) })),
    ...(data.questions.length ? [{ key: 'questions', name: 'Worth questioning', items: data.questions.map((it, i) => ({ ...it, key: `q ${i}`, asks: true, points: [], use: '' })) }] : [])
];

// How long each length takes to read, in words people use for time.
function takeawayLengths(data) {
    const words = (...texts) => texts.join(' ').split(/\s+/).filter(Boolean).length;
    const items = takeawayGroups(data).flatMap((group) => group.items);
    const steps = [
        words(data.lead, data.about),
        words(...items.map((it) => it.idea)),
        words(...items.map((it) => it.why)),
        words(...items.flatMap((it) => [...it.points.map((p) => p.text), it.use || '']))
    ];
    let sum = 0;
    let last = 0;
    return steps.map((step) => {
        sum += step;
        const seconds = sum / TAKEAWAYS_WPM * 60;
        let shown = seconds < 55 ? Math.max(10, Math.round(seconds / 10) * 10) : Math.max(1, Math.round(seconds / 60)) * 60;
        // Two lengths that read the same would look like a mistake.
        if (shown <= last) shown = last + (last < 60 ? 10 : 60);
        last = shown;
        return shown < 60 ? `${shown} sec` : `${shown / 60} min`;
    });
}

// What is on screen, as something to paste elsewhere.
function takeawaysToCopy(data, level) {
    const out = [data.lead, data.about];
    for (const group of level ? takeawayGroups(data) : []) {
        out.push('', group.name);
        for (const it of group.items) {
            out.push(`- ${it.idea}`);
            if (level > 1 && it.why) out.push(`  ${it.why}`);
            if (level < 3) continue;
            for (const p of it.points) out.push(`  - ${p.text} [${clockLabel(p.seconds)}]`);
            if (it.use) out.push(`  In practice: ${it.use}`);
        }
    }
    return out.join('\n').trim();
}

// --- The tab -----------------------------------------------------------------

/**
 * Put the two tabs above a finished summary.
 * @returns {{draw: Function, destroy: Function, reading: () => ({data: object, level: number}|null)}}
 */
function mountTakeaways({ panel, body, list, videoId }) {
    const tabs = takeawayEl('div', 'yt-tk-tabs');
    tabs.setAttribute('role', 'tablist');
    const view = takeawayEl('div', 'yt-tk');
    view.hidden = true;
    const pages = [list, view];
    const kept = [0, 0];
    const calm = prefersReducedMotion;
    const now = () => _takeaways.get(videoId) || null;
    let at = 0;

    const buttons = ['Summary', 'Takeaways'].map((name, i) => {
        const button = takeawayEl('button', '', name);
        button.id = `yt-tk-tab-${i}`;
        button.setAttribute('role', 'tab');
        pages[i].setAttribute('role', 'tabpanel');
        pages[i].setAttribute('aria-labelledby', button.id);
        button.addEventListener('click', () => show(i));
        return button;
    });
    tabs.append(...buttons);
    tabs.addEventListener('keydown', (e) => {
        if (!/^Arrow(Left|Right)$/.test(e.key)) return;
        // YouTube would move the video by five seconds.
        e.preventDefault();
        e.stopPropagation();
        show(1 - at);
        buttons[at].focus();
    });
    body.before(tabs);
    body.append(view);

    function show(i) {
        if (i !== at) {
            kept[at] = body.scrollTop;
            at = i;
        }
        panel.dataset.reading = i ? 'takeaways' : 'summary';
        pages.forEach((page, n) => {
            page.hidden = n !== i;
            buttons[n].setAttribute('aria-selected', String(n === i));
            buttons[n].tabIndex = n === i ? 0 : -1;
        });
        body.scrollTop = kept[i];
        if (!i) return;
        if (!now()) askForTakeaways(videoId);
        else draw(now());
    }

    // --- What stands on the page -------------------------------------------------

    const lead = takeawayEl('header', 'yt-tk-lead');
    const title = takeawayEl('h4');
    // A box of its own, so a theme can mark the words and not the whole width.
    const titleText = takeawayEl('span');
    title.append(titleText);
    const about = takeawayEl('p');
    lead.append(title, about);
    const map = createTakeawaysMap({ view, body, calm });
    const ideas = takeawayEl('div', 'yt-tk-ideas');
    const note = takeawayEl('p', 'yt-tk-note');
    note.setAttribute('role', 'status');
    const trouble = takeawayEl('div', 'yt-tk-trouble');
    const foot = takeawayEl('div', 'yt-tk-foot');
    const act = takeawayEl('button', 'yt-tk-act');
    act.addEventListener('click', () => {
        if (now()) { stopTakeaways(videoId); draw(null); act.focus({ preventScroll: true }); }
        else askForTakeaways(videoId);
    });
    const dial = takeawayEl('div', 'yt-tk-dial');
    const stops = takeawayEl('div', 'yt-tk-stops');
    const thumb = takeawayEl('i');
    dial.setAttribute('role', 'radiogroup');
    dial.setAttribute('aria-label', 'How long you have to read');
    stops.append(thumb);
    const lengths = [0, 1, 2, 3].map((n) => {
        const stop = takeawayEl('button');
        stop.setAttribute('role', 'radio');
        stop.addEventListener('click', () => setLevel(n));
        stops.append(stop);
        return stop;
    });
    dial.append(takeawayEl('span', '', 'I have'), stops);
    dial.hidden = true;
    dial.addEventListener('keydown', (e) => {
        const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
        if (!step) return;
        e.preventDefault();
        e.stopPropagation();
        setLevel(Math.min(3, Math.max(0, _takeawaysLevel + step)));
        lengths[_takeawaysLevel].focus({ preventScroll: true });
    });
    foot.append(act, dial);
    view.append(lead, map.root, ideas, note, trouble, foot);

    // --- Folding -----------------------------------------------------------------

    const own = new Map();     // the takeaways opened or closed on their own
    const rows = new Map();    // key -> row
    const sections = new Map();
    const fold = (level) => {
        const outer = takeawayEl('div', 'yt-tk-fold');
        outer.dataset.level = level;
        outer.append(takeawayEl('div'));
        return outer;
    };

    function unfold() {
        view.dataset.level = _takeawaysLevel;
        for (const outer of ideas.querySelectorAll('.yt-tk-fold')) {
            const key = outer.closest('.yt-tk-item')?.dataset.key;
            const on = Number(outer.dataset.level) <= (own.get(key) ?? _takeawaysLevel);
            outer.classList.toggle('yt-tk-on', on);
            outer.inert = !on;
        }
        for (const [key, row] of rows) row.firstChild.setAttribute('aria-expanded', String((own.get(key) ?? _takeawaysLevel) >= 3));
        lengths.forEach((stop, n) => {
            stop.setAttribute('aria-checked', String(n === _takeawaysLevel));
            stop.tabIndex = n === _takeawaysLevel ? 0 : -1;
        });
        thumb.style.width = `${lengths[_takeawaysLevel].offsetWidth}px`;
        thumb.style.transform = `translateX(${lengths[_takeawaysLevel].offsetLeft}px)`;
        map.follow();
    }

    // What is being read stays where it is while the text around it grows or folds.
    let holding = 0;
    function hold(change, ms) {
        const top = body.getBoundingClientRect().top + map.root.offsetHeight;
        const row = body.scrollTop > 40 && [...rows.values()].find((r) => r.getBoundingClientRect().top >= top - 8);
        const from = row && row.getBoundingClientRect().top;
        change();
        cancelAnimationFrame(holding);
        if (!row) return;
        const end = performance.now() + (calm() ? 0 : ms);
        const step = () => {
            if (!row.isConnected) return;
            body.scrollTop += row.getBoundingClientRect().top - from;
            if (performance.now() < end) holding = requestAnimationFrame(step);
        };
        step();
    }

    function setLevel(next) {
        const change = () => { _takeawaysLevel = next; own.clear(); unfold(); };
        if (next) hold(change, 460);
        else { change(); body.scrollTo({ top: 0 }); }
    }

    // --- Drawing -----------------------------------------------------------------

    const timeButton = ({ seconds }) => {
        const label = clockLabel(seconds);
        const button = takeawayEl('button', 'yt-claim-time', label);
        button.title = 'Play this moment';
        button.setAttribute('aria-label', `Play from ${label}`);
        button.addEventListener('click', () => playTakeawayAt(seconds));
        return button;
    };

    function makeRow(it) {
        const row = takeawayEl('article', 'yt-tk-item');
        row.dataset.key = it.key;
        const head = takeawayEl('button', 'yt-tk-idea');
        head.append(takeawayEl('span'));
        head.addEventListener('click', () => {
            own.set(it.key, (own.get(it.key) ?? _takeawaysLevel) >= 3 ? 1 : 3);
            unfold();
        });
        const why = fold(2);
        why.firstChild.append(takeawayEl('p', 'yt-tk-why'));
        row.append(head, why, fold(3));
        rows.set(it.key, row);
        return row;
    }

    // Only what changed is touched, so the page can fill in under someone reading.
    function fillRow(row, it) {
        setText(row.querySelector('.yt-tk-idea span'), it.idea);
        setText(row.querySelector('.yt-tk-why'), it.why);
        const rest = row.lastChild.firstChild;
        const same = JSON.stringify([it.points, it.use, it.times]);
        if (rest.dataset.same === same) return;
        rest.dataset.same = same;
        rest.replaceChildren();
        if (it.points.length) {
            const points = takeawayEl('ul', 'yt-tk-points');
            for (const point of it.points) {
                const line = takeawayEl('li');
                line.append(takeawayEl('span', '', point.text), ' ', timeButton(point));
                points.append(line);
            }
            rest.append(points);
        }
        if (it.use) {
            const use = takeawayEl('p', 'yt-tk-use');
            use.append(takeawayEl('b', '', 'In practice '), it.use);
            rest.append(use);
        }
        if (it.asks) {
            const from = takeawayEl('p', 'yt-tk-from', "The AI's view, not from the video. ");
            from.append(...it.times.flatMap((time) => [timeButton(time), ' ']));
            rest.append(from);
        }
    }

    // Puts `nodes` into `parent` in this order, moving as few as possible.
    const inOrderIn = (parent, nodes) => {
        nodes.forEach((node, i) => { if (parent.children[i] !== node) parent.insertBefore(node, parent.children[i] || null); });
        while (parent.children.length > nodes.length) parent.lastChild.remove();
    };

    function fill(data) {
        const groups = takeawayGroups(data);
        const wanted = new Set();
        inOrderIn(ideas, groups.map((group) => {
            let section = sections.get(group.key);
            if (!section) {
                section = fold(1);
                const box = takeawayEl('section', 'yt-tk-group');
                box.append(takeawayEl('h5'), takeawayEl('div'));
                section.firstChild.append(box);
                sections.set(group.key, section);
            }
            const [name, box] = section.firstChild.firstChild.children;
            setText(name, group.name);
            inOrderIn(box, group.items.map((it) => {
                wanted.add(it.key);
                const row = rows.get(it.key) || makeRow(it);
                fillRow(row, it);
                return row;
            }));
            return section;
        }));
        for (const key of rows.keys()) if (!wanted.has(key)) rows.delete(key);
        for (const [key, section] of sections) if (!section.isConnected) sections.delete(key);
        takeawayLengths(data).forEach((label, n) => setText(lengths[n], label));
    }

    function empty() {
        rows.clear();
        sections.clear();
        own.clear();
        ideas.replaceChildren();
    }

    const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

    function draw(run) {
        const phase = run?.phase || 'idle';
        const working = TAKEAWAYS_WORK.includes(phase);
        // The dot on the tab: at work, or ready and not read yet.
        if (run && at) run.fresh = false;
        buttons[1].dataset.state = working ? 'working' : run?.fresh ? 'ready' : '';
        buttons[1].setAttribute('aria-label', working ? 'Takeaways, being written' : run?.fresh ? 'Takeaways, ready' : 'Takeaways');
        if (view.hidden) return;

        const data = phase === 'error' || phase === 'idle' ? null : run.data;
        const whole = !!data && (phase === 'written' || phase === 'done');
        view.dataset.state = data ? (whole ? 'ready' : 'draft') : working ? 'working' : phase;
        const found = run?.ideas?.length || 0;

        setText(titleText, data ? data.lead
            : phase === 'idle' ? 'What this video adds up to'
                : phase === 'error' ? '' : phase === 'finding' ? 'Reading the whole video' : 'Putting it all together');
        setText(about, data ? data.about
            : phase === 'idle' ? 'Every idea in it, brought down to the few worth keeping.'
                : phase === 'error' ? '' : !found ? 'First every idea in it, then the few worth keeping.'
                    : phase === 'finding' ? `${many(found, 'idea')} so far` : `${many(found, 'idea')}, down to the few worth keeping`);
        lead.hidden = phase === 'error';

        const change = () => {
            if (data) fill(data);
            else empty();
            const count = data ? data.groups.reduce((n, group) => n + group.items.length, 0) : 0;
            setText(note, !whole ? '' : data.checking ? `${many(count, 'takeaway')} from ${many(data.found, 'idea')}. Checking that nothing was missed.`
                : data.checked ? `${many(count, 'takeaway')}, checked against all ${data.found} ideas in the video.`
                    : `${many(count, 'takeaway')} from ${many(data.found, 'idea')} in the video.`);
            act.hidden = whole || phase === 'error';
            setText(act, phase === 'idle' ? 'Find the takeaways' : 'Stop');
            // It arrives in place, and only slides when a length is picked.
            if (dial.hidden && whole) { thumb.style.transition = 'none'; requestAnimationFrame(() => requestAnimationFrame(() => { thumb.style.transition = ''; })); }
            dial.hidden = !whole;
            map.draw({ phase, seconds: takeawaysLength(run), ideas: run?.ideas || [], data, whole });
            unfold();
        };
        if (whole) hold(change, 460); else change();

        if (phase !== 'error') trouble.replaceChildren();
        else if (trouble.dataset.of !== run.id || !trouble.firstChild) {
            trouble.dataset.of = run.id;
            renderErrorBlock(normalizeError(run.error), { host: trouble, retry: (options) => askForTakeaways(videoId, options) });
        }
    }

    // The player's own length, unless an advert is on it.
    function takeawaysLength(run) {
        const last = run?.seconds || 0;
        const whole = summaryVideo()?.duration;
        return Number.isFinite(whole) && whole >= last && (!last || whole < last * 1.5 + 60) ? whole : last;
    }

    // The page is at least as tall as the panel, so the foot stands at its bottom.
    const size = () => {
        view.style.setProperty('--yt-tk-room', body.style.maxHeight || '500px');
        if (!view.hidden && !dial.hidden) unfold();
    };
    const sizes = new ResizeObserver(size);
    sizes.observe(panel);
    size();
    show(0);
    if (now()) draw(now());

    return {
        draw,
        reading: () => (at && now()?.data && now().phase !== 'error' ? { data: now().data, level: _takeawaysLevel } : null),
        destroy() {
            cancelAnimationFrame(holding);
            sizes.disconnect();
            map.destroy();
        }
    };
}

function playTakeawayAt(seconds) {
    const video = summaryVideo();
    if (!video) return;
    video.currentTime = seconds;
    video.play?.()?.catch?.(() => {});
}

// --- The map -----------------------------------------------------------------
//
// The video as a line from left to right. While it is being read, every idea found
// stands on it as a mark, taller the more it matters. Then each takeaway is an arc
// over the moments it was drawn from, and the one being read is the one lit.
function createTakeawaysMap({ view, body, calm }) {
    const W = 1000;
    const H = 100;
    const root = takeawayEl('div', 'yt-tk-map');
    const line = takeawayEl('div', 'yt-tk-line');
    const svg = takeawaySvg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Where in the video the takeaways come from' });
    const marks = takeawaySvg('g', { class: 'yt-tk-marks' });
    const threads = takeawaySvg('g', { class: 'yt-tk-threads' });
    const head = takeawayEl('i');
    const tip = takeawayEl('div', 'yt-tk-tip');
    const end = takeawayEl('span');
    svg.append(marks, threads);
    line.append(svg, head);
    root.append(takeawayEl('span', '', '0:00'), line, end, tip);

    let seconds = 0;
    let dots = [];
    let items = [];
    let drawn = '';
    let hover = null;
    let lit = null;
    const standing = new Map();
    const x = (at) => Math.min(W, at / seconds * W);

    function draw({ phase, seconds: length, ideas, data, whole }) {
        seconds = length;
        items = data ? data.groups.flatMap((group) => group.items) : [];
        root.hidden = !seconds || phase === 'error' || phase === 'idle' || (whole && seconds < TAKEAWAYS_MAP_FROM);
        root.classList.toggle('yt-tk-woven', items.length > 0);
        if (root.hidden) return;
        setText(end, clockLabel(seconds));

        for (const idea of whole ? [] : ideas) {
            const key = `${idea.seconds} ${idea.weight}`;
            if (standing.has(key)) continue;
            const mark = takeawaySvg('path', { d: `M${x(idea.seconds)} ${H} V${H - [0, 14, 34, 66][idea.weight]}`, class: `yt-tk-mark yt-tk-w${idea.weight}` });
            standing.set(key, mark);
            marks.append(mark);
        }
        if (whole && standing.size) { standing.clear(); marks.replaceChildren(); }

        const same = JSON.stringify(items.map((it) => [it.id, it.points.map((p) => p.seconds)]));
        if (same !== drawn) {
            drawn = same;
            dots = items.flatMap((it) => it.points.map((p) => ({ it, seconds: p.seconds, x: x(p.seconds) })));
            const before = new Map([...threads.children].map((g) => [g.dataset.id, g]));
            threads.replaceChildren(...items.map((it) => {
                const id = String(it.id);
                const shape = it.points.map((p) => p.seconds).sort((a, b) => a - b).join();
                const old = before.get(id);
                if (old?.dataset.shape === shape) return old;
                const thread = takeawaySvg('g', { 'data-id': id, 'data-shape': shape });
                const xs = shape ? shape.split(',').map((at) => x(Number(at))) : [];
                xs.slice(1).forEach((to, i) => {
                    const r = (to - xs[i]) / 2;
                    if (r > 2) thread.append(takeawaySvg('path', { d: `M${xs[i]} ${H} A${r} ${Math.min(H - 6, 14 + r * 0.24)} 0 0 1 ${to} ${H}` }));
                });
                for (const at of xs) thread.append(takeawaySvg('path', { d: `M${at} ${H} V${H - 7}`, class: 'yt-tk-tick' }));
                return thread;
            }));
            lit = null;
        }
        follow();
        playhead();
    }

    // The takeaway being read: the last one whose headline has come up to the map.
    function beingRead(rows) {
        const level = Number(view.dataset.level);
        if (!level || view.dataset.state !== 'ready') return null;
        if (level < 2) return rows.findLast((row) => row.firstChild.getAttribute('aria-expanded') === 'true')?.dataset.key || null;
        const edge = root.getBoundingClientRect().bottom + 110;
        return rows.findLast((row) => row.getBoundingClientRect().top <= edge)?.dataset.key || null;
    }

    function follow() {
        if (root.hidden || view.hidden) return;
        const rows = [...view.querySelectorAll('.yt-tk-item[data-key^="t "]')];
        const next = hover || beingRead(rows);
        for (const row of rows) row.classList.toggle('yt-tk-read', row.dataset.key === next);
        if (next === lit) return;
        lit = next;
        root.classList.toggle('yt-tk-some', !!next);
        for (const thread of threads.children) thread.classList.toggle('yt-tk-lit', `t ${thread.dataset.id}` === next);
    }

    let waiting = 0;
    const soon = () => { waiting ||= requestAnimationFrame(() => { waiting = 0; follow(); }); };
    body.addEventListener('scroll', soon, { passive: true });
    // The text is still moving for a moment after it was asked to fold.
    const settled = () => soon();
    view.addEventListener('transitionend', settled);
    const point = (key) => { if (key === hover) return; hover = key; follow(); };
    const over = (e) => {
        if (line.contains(e.target)) return;
        point(e.target.closest('.yt-tk-item[data-key^="t "]')?.dataset.key || null);
    };
    view.addEventListener('mouseover', over);
    view.addEventListener('mouseleave', () => point(null));

    // Anywhere on the line finds the nearest moment, so nobody aims at a thin mark.
    const nearest = (e) => {
        const box = line.getBoundingClientRect();
        const at = (e.clientX - box.left) / box.width * W;
        return dots.reduce((a, b) => (Math.abs(b.x - at) < Math.abs(a.x - at) ? b : a));
    };
    line.addEventListener('mousemove', (e) => {
        if (!dots.length) return;
        const dot = nearest(e);
        point(`t ${dot.it.id}`);
        tip.replaceChildren(takeawayEl('b', '', clockLabel(dot.seconds)), ` ${dot.it.idea}`);
        tip.classList.add('yt-tk-on');
        const middle = line.offsetLeft + dot.x / W * line.offsetWidth - tip.offsetWidth / 2;
        tip.style.left = `${Math.max(12, Math.min(root.clientWidth - tip.offsetWidth - 12, middle))}px`;
    });
    line.addEventListener('mouseleave', () => { point(null); tip.classList.remove('yt-tk-on'); });
    line.addEventListener('click', (e) => { if (dots.length) playTakeawayAt(nearest(e).seconds); });

    function playhead() {
        const video = summaryVideo();
        if (root.hidden || view.hidden || !video || !seconds) return;
        head.style.left = `${Math.min(100, video.currentTime / seconds * 100)}%`;
    }
    const clock = setInterval(playhead, calm() ? 1000 : 400);

    return {
        root, draw, follow,
        destroy() {
            clearInterval(clock);
            cancelAnimationFrame(waiting);
            body.removeEventListener('scroll', soon);
        }
    };
}
