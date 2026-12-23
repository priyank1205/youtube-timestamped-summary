function bridgePreview(bridge) {
    return bridge.style === 'topic' ? bridge.from + ' → ' + bridge.to : bridge.text;
}

// Mounted alongside the instant highlights. Editing has its own lifetime so a
// timeout or a rejected review never clears an already validated summary.
function mountCutEditor({ entry, meta, element, button, body, picker, options, setBudget, setEditing, quick, play }) {
    const { videoId } = meta;
    const root = element('div', 'editor');
    const row = element('div', 'line');
    const heading = element('div', 'heading');
    const title = element('strong', 'cut-title', 'Condensed cut');
    const status = element('div', 'status');
    status.setAttribute('role', 'status');
    heading.append(title, status);
    const action = button('create', 'Create cut', () => requestId ? cancel('cancel') : generate());
    const error = element('div', 'notice');
    error.setAttribute('role', 'alert');
    const emblem = element('span', 'emblem');
    emblem.append(cutIcon('cut'));
    row.append(emblem, heading, action);
    root.append(row, picker, error);
    entry.append(root);
    let requestId = null, timeout = null, source = null, primary = action, refresh = null;
    let leaveEditor = null;
    const isEditing = id => !!id && id === requestId && root.isConnected && getCurrentVideoId() === videoId;

    function idle(message = '') {
        clearTimeout(timeout);
        requestId = null;
        root.classList.remove('yt-hl-busy');
        action.textContent = message ? 'Try again' : 'Create cut';
        error.textContent = message;
        status.textContent = 'Uses extra AI requests';
    }

    function cancel(reason, message) {
        if (!requestId) return;
        const id = requestId;
        idle(message);
        source = null;
        try {
            chrome.runtime.sendMessage({ action: 'CANCEL_ANALYSIS', videoId, requestId: id, reason },
                () => void chrome.runtime.lastError);
        } catch { /* Extension was reloaded. */ }
    }

    function progress(message) {
        if (!requestId) return;
        if (message) status.textContent = message;
        clearTimeout(timeout);
        timeout = setTimeout(() => cancel('timeout', 'The editor stopped responding.'), 120000);
    }

    function generate() {
        const id = newRequestId();
        requestId = id;
        error.textContent = '';
        action.textContent = 'Cancel';
        root.classList.add('yt-hl-busy');
        progress('Reading captions…');
        try {
            chrome.runtime.sendMessage({ action: 'START_CONDENSED', videoId, requestId: id, budget: meta.cutBudget }, response => {
                const disconnected = chrome.runtime.lastError;
                if (!isEditing(id)) return;
                if (disconnected || !response) return idle('Connection lost. Refresh YouTube to try again.');
                if (response.cancelled) return idle();
                if (!response.success) {
                    const code = response.error?.code;
                    if (response.error?.cutDetail) return idle(response.error.cutDetail);
                    if (code === 'bad_output' || code === 'truncated') {
                        return idle(code === 'truncated' ? 'The model stopped before finishing the cut.' :
                            'The provider returned an unreadable response. Try again or switch models.');
                    }
                    return idle(response.error?.title || 'Couldn’t create a cut.');
                }
                if (response.videoId !== videoId || response.requestId !== id) return idle();
                const focused = document.activeElement === action;
                idle();
                meta.cut = response.cut;
                ready(meta.cut);
                if (focused) primary.focus({ preventScroll: true });
            });
        } catch {
            idle('Reload this page to reconnect to the extension.');
        }
    }

    function ready(library) {
        const { fit, limits, mentions, catchUp, capFor, essentials } = YTCutPlanner;
        const { recommended } = limits(library);
        const keys = library.ideas.filter(i => i.priority >= 4).length;
        let keep = new Set(), skip = new Set();
        const history = [];
        let plan, omitted, matches, shortest, view = 'in';
        const coverage = button('coverage', '', () => open('out'));
        const ring = element('span', 'ring');
        ring.setAttribute('aria-hidden', 'true');
        const tally = element('span', 'tally');
        coverage.append(ring, tally);
        coverage.title = 'See what was left out';
        const watch = button('watch', '', () => play(plan, 0));
        primary = watch;
        let summaryScroll = 0;
        const drawer = element('div', 'drawer');
        drawer.hidden = true;
        drawer.id = 'yt-cut-details';
        const expand = button('edit', '', () => drawer.hidden ? open(view) : close());
        expand.append(cutIcon('edit'), 'Edit cut');
        expand.setAttribute('aria-controls', drawer.id);
        expand.setAttribute('aria-expanded', 'false');
        row.replaceChildren(emblem, heading, watch);

        const map = element('div', 'map');
        map.setAttribute('role', 'img');
        const all = button('all', '', () => setBudget(shortest));
        all.title = 'Use the shortest reviewed version of each key point and kept clip';
        const tools = element('div', 'tools');
        tools.append(coverage, all, expand);
        const custom = element('div', 'custom');
        custom.hidden = true;
        custom.id = 'yt-cut-custom';
        const adjust = button('adjust', 'Adjust', () => {
            custom.hidden = !custom.hidden;
            adjust.setAttribute('aria-expanded', String(!custom.hidden));
        });
        adjust.prepend(cutIcon('edit'));
        adjust.setAttribute('aria-expanded', 'false');
        adjust.setAttribute('aria-controls', custom.id);
        adjust.title = 'Custom time limit and topic';
        const budget = element('input', 'budget');
        budget.type = 'range';
        budget.setAttribute('aria-label', 'Maximum cut length');
        budget.min = Math.min(30, capFor(library.duration), Math.ceil(Math.min(...library.ideas.map(i =>
            i.versions[0].end - i.versions[0].start))));
        budget.max = capFor(library.duration);
        budget.step = 1;
        budget.addEventListener('input', () => setBudget(Number(budget.value)));
        budget.addEventListener('keydown', event => event.stopPropagation());
        const limit = element('span', 'limit');
        const reset = button('reset', 'Reset edits', () => {
            remember();
            keep.clear();
            skip.clear();
            topic.value = '';
            rebuild();
        });
        const undo = button('undo', 'Undo', () => {
            const last = history.pop();
            keep = last.keep;
            skip = last.skip;
            topic.value = last.topic;
            rebuild();
            if (undo.hidden) inside.focus({ preventScroll: true });
        });
        undo.prepend(cutIcon('undo'));
        const edits = element('div', 'edits');
        const editCount = element('span', 'edit-count');
        edits.append(editCount, undo, reset);
        const budgetRow = element('div', 'line');
        budgetRow.append('Time limit', limit);
        const topic = element('select', 'topic');
        topic.setAttribute('aria-label', 'Give more time to a topic');
        topic.add(new Option('Balanced', ''));
        for (const name of new Set(library.ideas.map(i => i.topic))) topic.add(new Option(name, name));
        const topicLabel = element('label', 'topic-label', 'Focus');
        topicLabel.append(topic);
        topicLabel.hidden = topic.options.length < 3;
        let previousTopic = '';
        topic.addEventListener('change', () => { remember(); rebuild(); });
        const sourceMap = element('div', 'source-map');
        sourceMap.append('Source', map, clockLabel(library.duration));
        custom.append(budgetRow, budget, topicLabel, sourceMap);

        function remember() {
            history.push({ keep: new Set(keep), skip: new Set(skip), topic: previousTopic });
            if (history.length > 30) history.shift();
        }

        // Keep the search playlist separate. Its duration never replaces
        // the selected cut, and a match may come from anywhere in the video.
        const query = element('input', 'search');
        query.type = 'search';
        query.placeholder = 'Play every mention of…';
        query.setAttribute('aria-label', 'Play every mention of a word or phrase');
        query.maxLength = 100;
        query.addEventListener('keydown', event => {
            if (event.key === 'Escape' && !query.value) return;
            event.stopPropagation();
            if (event.key === 'Enter' && !event.isComposing && matches) {
                event.preventDefault();
                play(matches, 0);
            }
        });
        query.addEventListener('input', renderList);
        const tabs = element('div', 'tabs');
        const inside = button('tab', '', () => show('in'));
        const outside = button('tab', '', () => show('out'));
        const find = button('tab', 'Find', () => show('find'));
        find.hidden = !source?.length;
        find.prepend(cutIcon('search'));
        tabs.append(inside, outside, find, adjust);
        const queue = element('div', 'queue');
        const conflict = element('div', 'notice');
        conflict.setAttribute('role', 'alert');
        const description = element('div', 'duration');
        description.setAttribute('aria-live', 'polite');
        const extra = button('catch', '', () => play(view === 'find' ? matches : plan.catchUp, 0));
        drawer.append(tabs, custom, edits, query, description, extra, queue, quick);
        root.replaceChildren(row, picker, tools, error, drawer);
        root.classList.add('yt-hl-ready');

        root.addEventListener('keydown', event => {
            if (event.key !== 'Escape' || drawer.hidden) return;
            if (event.target === topic || (event.target === query && query.value)) return;
            event.stopPropagation();
            close();
        });

        function open(tab) {
            if (drawer.hidden) summaryScroll = body.scrollTop;
            drawer.hidden = false;
            expand.setAttribute('aria-expanded', 'true');
            expand.replaceChildren(cutIcon('check'), 'Done');
            setEditing(true);
            show(tab);
            body.scrollTop = 0;
        }

        leaveEditor = () => { if (!drawer.hidden) close(false); };
        function close(focus = true) {
            drawer.hidden = true;
            expand.setAttribute('aria-expanded', 'false');
            expand.replaceChildren(cutIcon('edit'), 'Edit cut');
            setEditing(false);
            body.scrollTop = summaryScroll;
            if (focus) expand.focus({ preventScroll: true });
        }

        function show(tab) {
            view = tab;
            inside.setAttribute('aria-pressed', String(tab === 'in'));
            outside.setAttribute('aria-pressed', String(tab === 'out'));
            find.setAttribute('aria-pressed', String(tab === 'find'));
            query.hidden = tab !== 'find';
            if (!query.hidden) {
                custom.hidden = true;
                adjust.setAttribute('aria-expanded', 'false');
            }
            adjust.hidden = !query.hidden;
            renderList();
            if (!query.hidden) query.focus({ preventScroll: true });
        }

        const makePlan = cap => fit(library, cap ?? recommended, topic.value, { keep, skip });
        function keptTime() {
            const ms = library.ideas.reduce((sum, i) => sum + (keep.has(i.id) ?
                Math.round((i.versions[0].end - i.versions[0].start) * 1000) : 0), 0);
            return Math.ceil(ms / 1000);
        }
        const presets = new Map();
        // Compute the comparison once per editorial change. Sliding through
        // custom times never recomputes the other presets.
        function rebuild() {
            presets.clear();
            previousTopic = topic.value;
            undo.hidden = !history.length;
            reset.hidden = !keep.size && !skip.size && !topic.value;
            edits.hidden = undo.hidden && reset.hidden;
            editCount.textContent = [keep.size && keep.size + ' kept', skip.size && skip.size + ' skipped',
                topic.value && 'Focus on ' + topic.value].filter(Boolean).join(' · ') || 'Edits cleared';
            editCount.title = editCount.textContent;
            shortest = essentials(library, { keep, skip });
            all.hidden = !shortest || keys < 2;
            for (const { cap, choice, name, count } of options) {
                const cut = makePlan(cap);
                presets.set(cap, cut);
                const value = keys ? (cut?.covered || 0) + '/' + keys : (cut?.clips.length || 0) + ' clips';
                count.textContent = value;
                choice.title = cut ? clockLabel(cut.total) + ' · ' + value + (keys ? ' key points' : '') : 'No clips fit';
                choice.setAttribute('aria-label', name + ' · ' + choice.title);
            }
            refresh();
        }

        refresh = () => {
            const cap = meta.cutBudget ?? null;
            const seconds = Math.min(cap ?? recommended, Number(budget.max));
            budget.value = seconds;
            budget.setAttribute('aria-valuetext', clockLabel(seconds));
            limit.textContent = 'Up to ' + clockLabel(seconds) + ' at 1×';
            plan = presets.has(cap) ? presets.get(cap) : makePlan(cap);
            if (!all.hidden) {
                all.disabled = seconds === shortest;
                all.textContent = all.disabled ? 'Shortest cut' : 'Fit all in ' + clockLabel(shortest);
            }
            const clips = plan?.clips ?? [];
            const bridges = clips.filter(c => c.bridge).length;
            const included = new Set(clips.map(c => c.id));
            omitted = library.ideas.filter(i => !included.has(i.id))
                .sort((a, b) => Number(skip.has(a.id)) - Number(skip.has(b.id)) || b.priority - a.priority);
            if (plan) plan.catchUp = catchUp(library, plan, skip);
            watch.disabled = !plan;
            watch.textContent = plan ? 'Watch ' + clockLabel(plan.total) : 'Watch';
            const saved = Math.max(0, Math.floor(library.duration - (plan?.total || 0)));
            const minutes = Math.floor(saved / 60);
            const timeSaved = minutes >= 60 ? Math.floor(minutes / 60) + 'h' + (minutes % 60 ? ' ' + minutes % 60 + 'm' : '') :
                minutes >= 10 ? minutes + ' min' : minutes ? minutes + 'm ' + saved % 60 + 's' : saved + ' sec';
            status.textContent = plan ? clips.length + (clips.length === 1 ? ' clip' : ' clips') +
                (bridges ? ' · ' + bridges + (bridges === 1 ? ' bridge' : ' bridges') : '') +
                ' · ' + timeSaved + ' saved' : 'No clips fit';
            tally.textContent = keys ? (plan?.covered || 0) + '/' + keys + (keys === 1 ? ' key point' : ' key points') :
                omitted.length + ' left out';
            ring.style.setProperty('--coverage', ((plan?.covered || 0) / (keys || 1)) * 100 + '%');
            ring.hidden = !keys;
            coverage.setAttribute('aria-label', tally.textContent + '. See what was left out');
            error.textContent = plan ? '' : keep.size ? 'Kept clips need ' + clockLabel(keptTime()) +
                '. Raise the limit or reset edits.' :
                skip.size ? 'No clips fit. Raise the limit or reset edits.' : 'Raise the limit to fit a complete passage.';
            inside.replaceChildren('In cut', element('span', 'badge', String(clips.length)));
            outside.replaceChildren('Left out', element('span', 'badge', String(omitted.length)));
            sourceMap.hidden = !plan;
            map.setAttribute('aria-label', clips.length + ' clips across ' + clockLabel(library.duration) + ' of captions');
            map.replaceChildren(...clips.map(clip => {
                const mark = element('span', 'mark');
                mark.style.left = (clip.start - library.start) / library.duration * 100 + '%';
                mark.style.width = (clip.end - clip.start) / library.duration * 100 + '%';
                mark.title = clockLabel(clip.start) + ' · ' + clip.title;
                return mark;
            }));
            if (!drawer.hidden) renderList();
        };

        function change(id, target) {
            remember();
            const other = target === keep ? skip : keep;
            const removed = other.delete(id);
            if (!target.delete(id)) {
                target.add(id);
                if (keep.size && !makePlan(meta.cutBudget)) {
                    history.pop();
                    const needed = keptTime();
                    target.delete(id);
                    if (removed) other.add(id);
                    // The header can be far above a long list of omitted clips.
                    queue.querySelector('[data-idea="' + id + '"]').append(conflict);
                    conflict.textContent = needed > Number(budget.max) ? 'These clips exceed the maximum cut length.' :
                        needed > Number(budget.value) ? 'Keeping this selection needs at least ' + clockLabel(needed) +
                            '. Raise the time limit first.' : 'This overlaps a kept or skipped clip. Change that edit first.';
                    return;
                }
            }
            rebuild();
            // Keep keyboard focus in the editor when the row moves lists.
            const item = queue.querySelector('[data-idea="' + id + '"]');
            (item?.querySelector(target === keep ? '.yt-hl-keep' : '.yt-hl-skip') ||
                (view === 'in' ? inside : outside)).focus({ preventScroll: true });
        }

        function appendClip(clip, onClick) {
            const item = element('div', 'item');
            const jump = button('jump', '', onClick);
            const time = clockLabel(clip.start) + ' · ' + clockLabel(clip.end - clip.start);
            const flag = (skip.has(clip.id) ? ' · Skipped' : clip.key ? ' · Key' : '') +
                (clip.note ? ' · ' + clip.note.label : '');
            jump.append(element('span', 'name', clip.title), element('span', 'range', time + flag));
            jump.prepend(element('span', 'cue'));
            jump.title = 'Play from ' + clockLabel(clip.start);
            item.append(jump);
            if (view !== 'find') {
                item.dataset.idea = clip.id;
                const kept = keep.has(clip.id);
                const pin = button('keep', '', () => change(clip.id, keep));
                pin.append(cutIcon('bookmark'));
                pin.setAttribute('aria-pressed', String(kept));
                pin.title = kept ? 'Release this clip' : 'Keep in cut';
                pin.setAttribute('aria-label', (kept ? 'Release' : 'Keep') + ' · ' + clip.title);
                const skipped = skip.has(clip.id);
                const remove = button('skip', '', () => change(clip.id, skip));
                remove.append(cutIcon(skipped ? 'undo' : 'skip'));
                remove.title = skipped ? 'Restore' : 'Skip this clip';
                remove.setAttribute('aria-label', (skipped ? 'Restore' : 'Skip') + ' · ' + clip.title);
                item.append(pin, remove);
                if (view === 'in' && clip.note) {
                    const explanation = element('div', 'quote', clip.note.why);
                    explanation.dir = 'auto';
                    item.append(explanation);
                }
                if (view === 'in' && clip.bridge) {
                    const transition = element('div', 'join');
                    const copy = element('span', 'bridge-preview', bridgePreview(clip.bridge));
                    copy.dir = 'auto';
                    transition.append(element('span', 'role', bridgeLabel(clip.bridge)), copy);
                    item.prepend(transition);
                }
                if (view === 'out' && clip.quote) item.append(element('div', 'quote', '“' + clip.quote + '”'));
            }
            queue.append(item);
        }

        function renderList() {
            queue.replaceChildren();
            extra.hidden = true;
            const clips = plan?.clips || [];
            if (view === 'in') {
                description.textContent = clips.length ? 'Bookmark to keep a clip. Use minus to skip it.' : '';
                clips.forEach((clip, i) => appendClip(clip, () => play(plan, i)));
            } else if (view === 'out') {
                const rest = plan?.catchUp;
                if (!omitted.length) description.textContent = 'All reviewed points are in the cut.';
                else if (keys && plan?.covered === keys) {
                    description.textContent = 'All key points fit. These clips add extra detail.';
                } else description.textContent = 'Keep a point to fit it into your cut, or play it separately.';
                if (rest) {
                    extra.textContent = 'Watch ' + rest.keyCount + (rest.keyCount === 1 ? ' missing key point' : ' missing key points') +
                        ' · ' + clockLabel(rest.total);
                    extra.hidden = false;
                }
                for (const idea of omitted) {
                    const clip = { ...idea.versions[0], id: idea.id, key: idea.priority >= 4,
                        title: idea.title, quote: idea.quote };
                    appendClip(clip, () => play({ clips: [clip], total: clip.end - clip.start }, 0));
                }
            } else {
                matches = mentions(source, query.value);
                description.textContent = matches ? matches.count + (matches.count === 1 ? ' match' : ' matches') + ' in the full video' :
                    query.value.trim() ? 'No matching passages.' : 'Search all captions, including points outside the cut.';
                if (!matches) return;
                extra.textContent = 'Watch all matches · ' + clockLabel(matches.total);
                extra.hidden = false;
                matches.clips.forEach((clip, i) => appendClip(clip, () => play(matches, i)));
            }
        }
        rebuild();
    }

    if (meta.cut) {
        if (typeof pageTranscript !== 'undefined' && pageTranscript?.videoId === videoId) {
            source = pageTranscript.editSource;
        }
        ready(meta.cut);
    } else idle();
    return {
        isEditing, progress, primary: () => primary, refresh: () => refresh?.(),
        leaveEditor: () => leaveEditor?.(),
        setSource(cues) { source = cues; },
        destroy() { cancel('detach'); }
    };
}
