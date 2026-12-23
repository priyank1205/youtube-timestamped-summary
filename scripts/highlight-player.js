// One transient frame in the same coordinate system as YouTube's video.
// Never read its pixels back, persist it or keep it up over a long buffer.
function createClipDissolve(video, enabled) {
    let layer = null, deadline = null, fade = null;

    function clear() {
        clearTimeout(deadline);
        fade?.cancel();
        fade = null;
        layer?.remove();
        layer = null;
    }

    function begin() {
        clear();
        try {
            const doc = video.ownerDocument;
            if (!enabled() || doc.hidden || doc.pictureInPictureElement === video ||
                video.mediaKeys || video.readyState < 2 || video.seeking || video.paused ||
                !video.videoWidth || !video.videoHeight || !video.offsetWidth || !video.offsetHeight ||
                !video.closest('#movie_player') || video.closest('.ad-showing, .ad-interrupting') ||
                doc.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

            const canvas = doc.createElement('canvas');
            if (!canvas.animate) return;
            const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
            canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
            canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
            const ctx = canvas.getContext('2d', { alpha: false });
            if (!ctx) return;
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const style = doc.defaultView.getComputedStyle(video);
            canvas.className = 'yt-cut-dissolve';
            canvas.setAttribute('aria-hidden', 'true');
            Object.assign(canvas.style, {
                left: video.offsetLeft + 'px', top: video.offsetTop + 'px',
                width: video.offsetWidth + 'px', height: video.offsetHeight + 'px',
                objectFit: style.objectFit, objectPosition: style.objectPosition,
                transform: style.transform, transformOrigin: style.transformOrigin
            });
            video.after(canvas);
            layer = canvas;
            deadline = setTimeout(clear, 650);
        } catch {
            // Protected frames and unsupported video surfaces still cut normally.
            clear();
        }
    }

    function reveal() {
        if (!layer || fade) return;
        const outgoing = layer;
        try {
            fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], {
                duration: Math.max(85, 145 / Math.max(1, video.playbackRate || 1)),
                easing: 'ease-out', fill: 'forwards'
            });
            fade.onfinish = () => { if (layer === outgoing) clear(); };
        } catch {
            clear();
        }
    }
    return { begin, reveal, clear, get pending() { return !!layer && !fade; } };
}

function bridgeLabel({ style, at }) {
    const names = { topic: 'Topic', question: 'Question', context: 'Context', contrast: 'Contrast',
        setup: 'Skipped', callback: 'Earlier', explainer: 'Definition', stat: 'Key figure', comparison: 'Comparison' };
    return (names[style] || 'Context') + (Number.isFinite(at) ? ' · ' + clockLabel(at) : '');
}

// A brief title over the incoming footage. It never owns media time or audio.
function createContextBridge(video, enabled) {
    let layer, timer, shownAt, seconds;
    function clear() {
        clearTimeout(timer);
        layer?.remove();
        layer = null;
    }
    // Start with a bounded lifetime even if the player never resumes. Once
    // the seek lands, give the viewer the full reading time on the new shot.
    function settle() {
        if (!layer) return;
        clearTimeout(timer);
        const elapsed = (performance.now() - shownAt) / 1000;
        layer.style.setProperty('--bridge-duration', (elapsed + seconds) + 's');
        timer = setTimeout(clear, seconds * 1000);
    }
    function show(card, remaining, previewClip = 0) {
        const { from, to, style, text, values } = card;
        clear();
        const doc = video.ownerDocument;
        const player = video.closest('#movie_player') || video.closest('.html5-video-player');
        if ((!previewClip && !enabled()) || !player || doc.hidden || doc.pictureInPictureElement === video ||
            video.closest('.ad-showing, .ad-interrupting') || player.clientWidth < 240) return false;
        const reading = values ? 6 : style === 'topic' ? 4 : Math.min(7, Math.max(4, 1 + text.length / 15));
        seconds = previewClip ? 6 : Math.min(reading, remaining / (video.playbackRate || 1));
        layer = doc.createElement('div');
        layer.className = style === 'topic' ? 'yt-cut-bridge yt-cut-topic' : 'yt-cut-bridge';
        layer.setAttribute('aria-hidden', 'true');
        function label(tag, text) {
            const el = doc.createElement(tag);
            el.dir = 'auto';
            el.textContent = text;
            return el;
        }
        if (previewClip || to || style) {
            const path = doc.createElement('div');
            if (previewClip) path.append(label('b', 'Preview · Clip ' + previewClip));
            if (style === 'topic' || style === 'contrast' || !Number.isFinite(card.at)) {
                if (from) path.append(label('span', from), label('b', '→'));
                if (style !== 'topic') path.append(label('span', style === 'contrast' && !from ? 'Counterpoint' : to));
            } else {
                if (!previewClip) path.append(label('b', bridgeLabel(card)));
                if (previewClip || (to && !text.toLowerCase().includes(to.toLowerCase()))) {
                    path.append(label('span', previewClip ? bridgeLabel(card) : '· ' + to));
                }
            }
            layer.append(path);
        }
        const headline = label('strong', text);
        if (style === 'stat' && values) {
            const [before, after] = text.split(values[0].label);
            headline.textContent = before;
            headline.append(label('mark', values[0].label), after);
        }
        layer.append(headline);
        if (style === 'comparison' && values) {
            const chart = doc.createElement('section');
            chart.className = 'yt-cut-comparison';
            const max = Math.max(...values.map(v => v.value));
            for (const { label: amount, value } of values) {
                const row = doc.createElement('div');
                const bar = doc.createElement('i');
                bar.style.width = (100 * value / max) + '%';
                row.append(bar, label('span', amount));
                chart.append(row);
            }
            layer.append(chart);
        }
        player.append(layer);
        shownAt = performance.now();
        settle();
        return true;
    }
    return { show, clear, settle, get visible() { return !!layer?.isConnected; } };
}

// The scrubber, hover preview and click targets all use the cut's own clock.
function cutPosition(clips, elapsed) {
    if (!Number.isFinite(elapsed)) return null;
    let offset = Math.max(0, elapsed);
    for (const [index, clip] of clips.entries()) {
        const length = clip.end - clip.start;
        if (offset < length) return { index, offset };
        offset -= length;
    }
    const last = clips.at(-1);
    return last ? { index: clips.length - 1, offset: Math.max(0, last.end - last.start - 0.05) } : null;
}

// A highlights run owns only the seeks between clips. YouTube still owns
// pause, speed, captions and volume. Never drive the player from a wall clock.
function createHighlightPlayback(video, plan, { isCurrent, onChange, onStop, dissolve, bridges }) {
    const clips = plan.clips.slice();
    let total = plan.total;
    const events = ['timeupdate', 'seeking', 'seeked', 'play', 'playing', 'waiting', 'pause', 'ended', 'emptied', 'ratechange'];
    const origin = video.currentTime;
    let index = 0;
    let stopped = false;
    let playAttempt = 0;
    let frame = null;
    let waiting = false;
    let landing = null;
    let lead = null;

    function cancelBridge() {
        lead = null;
        landing = null;
        bridges?.clear();
    }

    // Let a question or missing premise start just before the jump. Facts
    // and comparisons wait for the shot they describe to avoid spoilers.
    function anticipate(now) {
        const next = clips[index + 1], card = next?.bridge;
        if (!bridges || !card || lead || video.paused || waiting || bridges.visible ||
            !['setup', 'question'].includes(card.style) ||
            next.start - clips[index].end < card.minGap ||
            (clips[index].end - now) / (video.playbackRate || 1) > 0.45 ||
            video.ownerDocument?.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        if (bridges.show(card, next.end - next.start) !== false) lead = card;
    }

    function settleBridge(time) {
        if (!landing) return;
        const clip = clips[index];
        if (time < clip.start || video.paused) return;
        if (time >= clip.end || (time - clip.start) / (video.playbackRate || 1) > 3) {
            landing = null;
            return;
        }
        // The player can rebuild its surface or outlast the card while buffering.
        if (!landing.mounted || bridges.visible === false) {
            landing.mounted = bridges.show(clip.bridge, clip.end - time) !== false;
        }
        if (landing.mounted && time > clip.start) {
            bridges.settle?.();
            landing = null;
        }
    }

    // A visible player can deliver several frames between timeupdates. Only
    // check the boundary there, leaving UI work to the ordinary media events.
    function follow() {
        if (stopped || frame !== null || video.paused || !video.requestVideoFrameCallback) return;
        frame = video.requestVideoFrameCallback((_, metadata) => {
            frame = null;
            if (stopped || video.paused) return;
            // A queued frame from before the seek can arrive after currentTime
            // has jumped. Wait for the destination picture (within one frame).
            if (dissolve?.pending && !video.seeking && metadata?.mediaTime >= clips[index].start - 0.06 &&
                metadata.mediaTime < clips[index].end && available()) dissolve.reveal();
            if (!video.seeking && video.currentTime >= clips[index].end) update({ type: 'frame' });
            follow();
        });
    }

    function stop(reason = 'exit') {
        if (stopped) return;
        stopped = true;
        cancelBridge();
        dissolve?.clear();
        if (frame !== null) video.cancelVideoFrameCallback?.(frame);
        for (const event of events) video.removeEventListener(event, update);
        onStop(reason, origin);
    }

    function available() {
        if (stopped) return false;
        if (!isCurrent()) stop('stale');
        else if (video.closest('.ad-showing, .ad-interrupting')) stop('ad');
        else if (!Number.isFinite(video.duration) || clips.at(-1).end > video.duration) stop('unavailable');
        return !stopped;
    }

    function canExpand() {
        const clip = clips[index], full = clip.full;
        return !!full && (full.start < clip.start || full.end > clip.end) &&
            full.start >= (clips[index - 1]?.end ?? 0) &&
            full.end <= (clips[index + 1]?.start ?? video.duration);
    }

    function report() {
        const clip = clips[index];
        const played = clips.slice(0, index).reduce((sum, c) => sum + c.end - c.start, 0);
        const elapsed = played + Math.max(0, Math.min(video.currentTime, clip.end) - clip.start);
        onChange({ index, clips, total, paused: video.paused, waiting: waiting || video.seeking,
            remaining: Math.max(0, Math.ceil((total - elapsed) / (video.playbackRate || 1))),
            elapsed, deeper: canExpand() });
        follow();
    }

    function play() {
        const attempt = ++playAttempt;
        video.play().catch(() => {
            if (playAttempt === attempt && !stopped) stop('unavailable');
        });
    }

    function go(next, { startPlaying = false, offset = 0, blend = false, automatic = false } = {}) {
        if (!available() || next < 0 || next >= clips.length) return;
        const target = clips[next].start + offset;
        const bridge = clips[next].bridge;
        const showBridge = bridges && automatic && bridge && target - clips[index].end >= bridge.minGap;
        const carry = showBridge && lead === bridge && bridges.visible;
        if (!carry) cancelBridge();
        lead = null;
        if (blend && !video.paused && Math.abs(target - video.currentTime) >= 0.5) dissolve?.begin();
        else dissolve?.clear();
        index = next;
        try {
            video.currentTime = target;
            // Draw at the handoff itself. A seek may pause or buffer, and
            // there may be no new "playing" event for an already playing video.
            if (showBridge) {
                landing = { mounted: carry || bridges.show(bridge, clips[index].end - target) !== false };
            }
            if (startPlaying && video.paused) play();
            report();
        } catch {
            stop('unavailable');
        }
    }

    function update(event) {
        if (event.type === 'emptied') return stop('stale');
        if (!available()) return;
        const clip = clips[index];
        const now = video.currentTime;
        if (event.type === 'pause') dissolve?.clear();
        if (lead && ['seeking', 'pause', 'waiting'].includes(event.type)) cancelBridge();
        if (event.type === 'waiting') waiting = true;
        if (['playing', 'seeked', 'pause'].includes(event.type)) waiting = false;
        // A seek into another part of the video is a deliberate exit. Our
        // own seeks already point inside the new clip before the event fires.
        if (event.type === 'seeking' || event.type === 'seeked') {
            if (now < clip.start - 0.5 || now >= clip.end) return stop();
        }
        if (video.seeking) return report();
        if (['playing', 'timeupdate', 'seeked'].includes(event.type)) settleBridge(now);
        if (!video.requestVideoFrameCallback && (event.type === 'seeked' || event.type === 'playing')) {
            dissolve?.reveal();
        }
        if (event.type === 'ended' || (!video.paused && now >= clip.end)) {
            // Two adjacent clips are already a continuous passage. Seeking
            // back to the boundary would replay the tail of the last word.
            if (clips[index + 1]?.start === clip.end && now >= clip.end) {
                cancelBridge();
                index++;
                report();
                return;
            }
            if (index + 1 < clips.length) return go(index + 1, { startPlaying: true, blend: true, automatic: true });
            stop('complete');
            video.pause();
            return;
        }
        if (event.type === 'timeupdate') anticipate(now);
        report();
    }

    return {
        start(first = 0) {
            for (const event of events) video.addEventListener(event, update);
            go(first, { startPlaying: true });
        },
        toggle() {
            if (!available()) return;
            if (video.paused) play();
            else {
                playAttempt++;
                cancelBridge();
                video.pause();
            }
        },
        previous: () => go(index - 1, { blend: true }),
        next: () => go(index + 1, { blend: true }),
        select: i => { if (Number.isInteger(i)) go(i, { blend: true }); },
        cancelBridge,
        previewBridge(i) {
            if (!available() || !clips[i]?.bridge || !bridges) return false;
            cancelBridge();
            return bridges.show(clips[i].bridge, Infinity, i + 1);
        },
        scrub(elapsed) {
            const position = cutPosition(clips, elapsed);
            if (position) go(position.index, { offset: position.offset });
        },
        expand() {
            if (!available() || !canExpand()) return;
            cancelBridge();
            const clip = clips[index], full = clip.full;
            clips[index] = { ...clip, ...full, expanded: true };
            // Changing a take invalidates the scripted transitions on both sides.
            for (const i of [index, index + 1]) {
                const b = clips[i]?.bridge;
                if (!i || !b) continue;
                const stillFits = b.from && b.to && clips[i].start - clips[i - 1].end >= b.minGap;
                const { from, to, minGap } = b;
                clips[i] = { ...clips[i], bridge: stillFits ? { from, to, minGap, style: 'topic', text: to } : undefined };
            }
            total += (full.end - full.start) - (clip.end - clip.start);
            if (full.start < clip.start) go(index);
            else report();
        },
        stop
    };
}

// Only these locally drawn icons enter SVG. Clip labels stay text nodes.
function cutIcon(name) {
    const paths = {
        cut: 'M8 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM8 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM7.5 7.6 21 20M7.5 16.4 21 4',
        edit: 'M4 7h5m5 0h6M4 17h8m5 0h3M14 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM17 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
        search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM15.5 15.5 21 21',
        bookmark: 'M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4Z',
        skip: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12h8',
        undo: 'M8 5 3 10l5 5M4 10h11a5 5 0 1 1 0 10h-4',
        check: 'm4 12 5 5L20 6',
        close: 'M5 5l14 14M19 5 5 19',
        down: 'm5 9 7 7 7-7',
        list: 'M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1'
    };
    const ns = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(ns, 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('class', 'yt-hl-icon');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', paths[name]);
    icon.append(path);
    return icon;
}

// One compact entry below the overview. While watching, the transport sits
// outside the scrolling outline, so Exit stays within reach even when folded.
function mountHighlights(meta, briefing, panel, body, onModeChange) {
    const { highlights: plans = [], videoId } = meta;
    let plan;
    let playback = null;
    const element = (tag, cls, text) => {
        const node = document.createElement(tag);
        node.className = 'yt-hl-' + cls;
        if (text) node.textContent = text;
        return node;
    };
    const button = (cls, label, action) => {
        const node = element('button', cls, label);
        node.type = 'button';
        node.addEventListener('click', action);
        return node;
    };
    const entry = element('div', 'entry');
    const quick = element('div', 'quick');
    const line = element('div', 'line');
    const watch = button('watch', '', () => start(0));
    const picker = element('div', 'picker');
    const label = element('span', 'caption', 'Limit');
    const choices = element('div', 'choices');
    choices.setAttribute('role', 'group');
    choices.setAttribute('aria-label', 'Time limit at normal speed');
    picker.append(label, choices);
    const seconds = meta.canCondense ? YTCutPlanner.presets(meta.captionSpan ?? meta.durationMinutes * 60)
        : plans.map(p => p.minutes * 60);
    const options = [null, ...seconds].map(cap => {
        const name = cap === null ? 'Auto' : cap < 60 ? cap + ' sec' : cap / 60 + ' min';
        const choice = button('choice', name, () => setBudget(cap));
        const count = element('span', 'score');
        choice.append(count);
        choices.append(choice);
        return { cap, choice, count, name };
    });
    function setBudget(cap) {
        meta.cutBudget = cap;
        renderPlan();
        editor?.refresh();
    }
    const queue = element('div', 'queue');
    queue.id = 'yt-hl-queue';
    queue.hidden = true;
    const expand = button('expand', '', () => {
        queue.hidden = !queue.hidden;
        expand.setAttribute('aria-expanded', String(!queue.hidden));
        if (!queue.hidden) body.scrollTop += entry.getBoundingClientRect().top - body.getBoundingClientRect().top;
    });
    expand.setAttribute('aria-controls', queue.id);
    expand.setAttribute('aria-expanded', 'false');
    expand.append(cutIcon('down'));
    const notice = element('div', 'notice');
    notice.setAttribute('role', 'status');
    line.append(watch, expand);
    quick.append(line, queue);
    entry.append(picker);
    const editor = meta.canCondense ? mountCutEditor({
        entry, meta, element, button, body, picker, options, setBudget, quick,
        setEditing(open) {
            body.classList.toggle('yt-hl-editing', open);
            onModeChange(false);
        },
        play: (cut, first) => start(first, undefined, cut)
    }) : null;
    if (!quick.parentElement) entry.append(quick);
    entry.append(notice);
    briefing.after(entry);

    const player = element('div', 'player');
    player.hidden = true;
    const info = element('div', 'info');
    info.setAttribute('aria-live', 'polite');
    const number = element('span', 'number');
    const title = element('span', 'title');
    const kind = element('span', 'kind');
    let dissolve = null, smooth = true;
    const blend = button('blend', 'Dissolve', () => {
        smooth = !smooth;
        blend.setAttribute('aria-pressed', String(smooth));
        if (!smooth) dissolve?.clear();
    });
    blend.title = 'Dissolve between clips';
    blend.setAttribute('aria-pressed', 'true');
    let bridges = null, showBridges = true;
    const bridgeToggle = button('bridges', 'Bridges', () => {
        showBridges = !showBridges;
        bridgeToggle.setAttribute('aria-pressed', String(showBridges));
        if (!showBridges) playback?.cancelBridge();
    });
    function updateBridgeCount(clips) {
        bridgeToggle.hidden = !clips.some(c => c.note);
        const count = clips.filter(c => c.bridge).length;
        bridgeToggle.disabled = !count;
        bridgeToggle.textContent = count ? 'Bridges ' + count : 'No bridges';
        bridgeToggle.title = count ? 'Show context at major jumps' : 'No bridges planned for these clips';
        bridgeToggle.setAttribute('aria-pressed', String(!!count && showBridges));
        return count;
    }
    const exit = button('exit', '', () => reset());
    exit.append(cutIcon('close'));
    info.append(kind, number, bridgeToggle, blend, exit);
    const progress = element('div', 'progress');
    const detail = element('div', 'detail');
    const bridgeFeedback = element('div', 'bridge-feedback');
    bridgeFeedback.setAttribute('role', 'status');
    let previewIndex = -1;
    const previewBridge = button('show-bridge', 'Preview bridge', () => {
        const shown = playback?.previewBridge(previewIndex);
        bridgeFeedback.textContent = shown ? '' : 'Open the full YouTube player to preview this bridge.';
    });
    previewBridge.hidden = true;
    const notes = element('details', 'notes');
    const why = element('summary', 'why');
    const role = element('span', 'role');
    why.append(role, 'Why this clip?', cutIcon('down'));
    const reason = element('div', 'reason');
    reason.dir = 'auto';
    const bridgeNote = element('div', 'bridge-preview');
    notes.append(why, reason, bridgeNote);
    const scrub = element('input', 'scrub');
    scrub.type = 'range';
    scrub.min = '0';
    scrub.step = '0.1';
    scrub.setAttribute('aria-label', 'Seek through selected clips');
    scrub.addEventListener('input', () => playback?.scrub(+scrub.value));
    const timeline = element('div', 'timeline');
    const preview = element('div', 'preview');
    preview.hidden = true;
    preview.setAttribute('aria-hidden', 'true');
    let currentClips = [], currentIndex = -1;
    timeline.append(progress, scrub, preview);
    timeline.addEventListener('pointermove', event => {
        const rect = timeline.getBoundingClientRect();
        const pct = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
        const elapsed = pct * Number(scrub.max);
        const point = cutPosition(currentClips, elapsed);
        if (!point) return;
        preview.textContent = clockLabel(elapsed) + ' · ' + currentClips[point.index].title;
        preview.hidden = false;
        timeline.style.setProperty('--hover', pct * 100 + '%');
    });
    for (const type of ['pointerleave', 'pointercancel', 'pointerup']) {
        timeline.addEventListener(type, () => { preview.hidden = true; });
    }
    scrub.addEventListener('keydown', event => event.stopPropagation());
    const transport = element('div', 'transport');
    const previous = button('previous', '', () => playback?.previous());
    const toggle = button('toggle', '', () => playback?.toggle());
    const next = button('next', '', () => playback?.next());
    const left = element('span', 'left');
    const clock = element('span', 'clock');
    const deeper = button('deeper', 'Go deeper', () => playback?.expand());
    deeper.title = 'Play the full passage, then continue the cut';
    previous.setAttribute('aria-label', 'Previous clip');
    next.setAttribute('aria-label', 'Next clip');
    const switcher = element('div', 'tabs');
    const list = button('tab', 'Clips', () => setList(true));
    const outline = button('tab', 'Summary', () => setList(false));
    switcher.append(list, outline, deeper);
    const playlist = element('div', 'playlist');
    playlist.hidden = true;
    playlist.setAttribute('role', 'group');
    playlist.setAttribute('aria-label', 'Selected clips');
    body.prepend(playlist);
    player.append(info, title, previewBridge, notes, bridgeFeedback, detail, timeline, transport, switcher);
    body.before(player);

    // The queue and the ordinary summary share the panel's one scroll area.
    // Switching back preserves the place where the viewer was reading.
    let entryScroll = 0, readingScroll = 0, launcher = null;
    function setList(visible) {
        if (visible && !playlist.hidden) return revealCurrent();
        if (!visible && playlist.hidden) return;
        if (visible && body.classList.contains('yt-hl-playing')) readingScroll = body.scrollTop;
        body.classList.add('yt-hl-playing');
        body.classList.toggle('yt-hl-show-list', visible);
        list.setAttribute('aria-pressed', String(visible));
        outline.setAttribute('aria-pressed', String(!visible));
        playlist.hidden = !visible;
        if (visible) revealCurrent();
        else body.scrollTop = readingScroll;
    }

    function revealCurrent() {
        const item = playlist.children[currentIndex];
        if (!item || playlist.hidden) return;
        const rect = item.getBoundingClientRect(), area = body.getBoundingClientRect();
        if (rect.top < area.top || rect.bottom > area.bottom) {
            body.scrollTop += rect.top - area.top - rect.height;
        }
    }

    function buildQueue(clips) {
        list.replaceChildren(cutIcon('list'), 'Clips', element('span', 'badge', String(clips.length)));
        playlist.replaceChildren(...clips.map((clip, i) => {
            const item = button('track', '', () => playback?.select(i));
            const index = element('span', 'track-index', String(i + 1).padStart(2, '0'));
            const wave = element('span', 'wave');
            wave.setAttribute('aria-hidden', 'true');
            for (let j = 0; j < 3; j++) wave.append(element('span', 'beat'));
            const name = element('span', 'name', clip.title);
            const metadata = [clockLabel(clip.start), clip.note?.label, clip.topic].filter(Boolean).join(' · ');
            const duration = clockLabel(clip.end - clip.start);
            item.append(index, wave, name, element('span', 'range', metadata), element('span', 'length', duration));
            item.setAttribute('aria-label', 'Clip ' + (i + 1) + ' · ' + clip.title + ' · ' + duration);
            item.title = clip.title + ' · ' + clockLabel(clip.start) + '–' + clockLabel(clip.end);
            return item;
        }));
    }

    function renderPlan() {
        notice.textContent = '';
        const cap = meta.cutBudget ?? null;
        label.textContent = options.some(o => o.cap === cap) ? 'Limit' : 'Max ' + clockLabel(cap);
        options.forEach(o => o.choice.setAttribute('aria-pressed', String(o.cap === cap)));
        const nextPlan = YTCutPlanner.instant(plans, cap);
        quick.hidden = !nextPlan;
        if (!nextPlan || nextPlan === plan) return;
        plan = nextPlan;
        const summary = plan.clips.length + ' clips · ' + clockLabel(plan.total);
        watch.replaceChildren('Instant highlights', element('span', 'quick-time', clockLabel(plan.total)));
        expand.replaceChildren(plan.clips.length + ' clips', cutIcon('down'));
        watch.title = 'Play ' + summary;
        expand.title = 'Preview ' + summary;
        expand.setAttribute('aria-label', expand.title);
        queue.replaceChildren(element('div', 'duration', summary + ' at 1×'));
        plan.clips.forEach((clip, i) => {
            const item = button('clip', '', () => start(i));
            const range = clockLabel(clip.start) + '–' + clockLabel(clip.end);
            item.append(element('span', 'range', range), element('span', 'name', clip.title));
            queue.append(item);
        });
    }

    let lastClip = null;
    function update({ index, clips, total, paused, remaining, elapsed, waiting, deeper: canExpand }) {
        const clip = clips[index];
        if (clip !== lastClip) {
            const prior = playlist.children[currentIndex];
            const rect = prior?.getBoundingClientRect();
            const area = body.getBoundingClientRect();
            const following = !prior || (rect.bottom >= area.top && rect.top <= area.bottom);
            if (currentClips !== clips || clip.expanded && currentIndex === index) {
                if (clip.expanded) updateBridgeCount(clips);
                buildQueue(clips);
            }
            prior?.removeAttribute('aria-current');
            currentClips = clips;
            currentIndex = index;
            playlist.children[index].setAttribute('aria-current', 'true');
            if (following) revealCurrent();
            lastClip = clip;
            number.textContent = (index + 1) + ' / ' + clips.length;
            title.textContent = clip.title;
            title.title = title.textContent;
            previewIndex = clips.findIndex((c, i) => i >= index && c.bridge);
            if (previewIndex < 0) previewIndex = clips.findLastIndex(c => c.bridge);
            previewBridge.hidden = previewIndex < 0;
            bridgeFeedback.textContent = '';
            if (previewIndex >= 0) {
                previewBridge.title = 'Show the bridge for clip ' + (previewIndex + 1) + ' on the video without seeking';
            }
            notes.hidden = !clip.note;
            if (clip.note) {
                role.textContent = clip.note.label;
                reason.textContent = clip.note.why;
                bridgeNote.hidden = !clip.bridge;
                bridgeNote.textContent = clip.bridge ? bridgePreview(clip.bridge) : '';
                if (clip.bridge) bridgeNote.setAttribute('data-kind', bridgeLabel(clip.bridge));
            }
            const after = clips[index + 1];
            detail.textContent = clip.quote ? '“' + clip.quote + '”' : after ? 'Next · ' + after.title : '';
            detail.hidden = !detail.textContent;
            if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
                title.animate?.([{ opacity: 0.4, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }], 170);
            }
            previous.disabled = index === 0;
            next.disabled = index === clips.length - 1;
            deeper.hidden = !canExpand;
            if (canExpand) {
                const extra = clip.full.end - clip.full.start - (clip.end - clip.start);
                deeper.textContent = 'Go deeper +' + clockLabel(extra);
            }
            if (Number(scrub.max) !== total || !progress.childElementCount) {
                scrub.max = total;
                let offset = 0;
                const marks = [];
                for (const range of clips.slice(0, -1)) {
                    offset += range.end - range.start;
                    const mark = element('span', 'boundary');
                    mark.style.left = offset / total * 100 + '%';
                    marks.push(mark);
                }
                progress.replaceChildren(...marks);
            }
        }
        toggle.setAttribute('aria-label', paused ? 'Resume clips' : 'Pause clips');
        toggle.classList.toggle('yt-hl-paused', paused);
        left.textContent = clockLabel(remaining) + ' left';
        clock.textContent = clockLabel(elapsed) + ' / ' + clockLabel(total);
        playlist.classList.toggle('yt-hl-still', paused || waiting);
        player.classList.toggle('yt-hl-waiting', !!waiting && !paused);
        scrub.value = elapsed;
        scrub.setAttribute('aria-valuetext', clockLabel(elapsed) + ' of ' + clockLabel(total) + ' · ' + clip.title);
        timeline.style.setProperty('--played', Math.min(100, elapsed / total * 100) + '%');
    }

    function showPlayer(visible) {
        if (visible && player.hidden) {
            entryScroll = body.scrollTop;
            readingScroll = body.classList.contains('yt-hl-editing') ? 0 : entryScroll;
            launcher = entry.contains(document.activeElement) ? document.activeElement : null;
        }
        entry.hidden = visible;
        player.hidden = !visible;
        if (visible) {
            setList(true);
            body.scrollTop = 0;
        } else {
            body.classList.remove('yt-hl-playing', 'yt-hl-show-list');
            playlist.hidden = true;
            body.scrollTop = entryScroll;
        }
        onModeChange(visible);
    }

    function start(first, returnTo, selected = plan) {
        const video = summaryVideo();
        if (!video) {
            notice.textContent = 'Player unavailable. Try again when the video is ready.';
            return;
        }
        const isCurrent = () => panel.isConnected && video.isConnected &&
            getCurrentVideoId() === videoId && summaryVideo() === video;
        notice.textContent = '';
        lastClip = null;
        currentIndex = -1;
        progress.replaceChildren();
        preview.hidden = true;
        kind.textContent = selected === plan ? 'Highlights' : selected.keyCount ? 'Missing points' :
            selected.count ? 'Matches' : 'Condensed cut';
        player.classList.remove('yt-hl-finished');
        blend.hidden = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
            !selected.clips.some((c, i) => i && c.start - selected.clips[i - 1].end >= 0.5);
        dissolve = blend.hidden ? null : createClipDissolve(video, () => smooth);
        notes.open = false;
        const count = updateBridgeCount(selected.clips);
        bridges = count ? createContextBridge(video, () => showBridges) : null;
        exit.title = 'Exit and keep watching here';
        exit.setAttribute('aria-label', 'Exit');
        transport.replaceChildren(clock, previous, toggle, next, left);
        timeline.hidden = switcher.hidden = false;
        playback = createHighlightPlayback(video, selected, {
            isCurrent, onChange: update, dissolve, bridges,
            onStop(reason, origin) {
                playback = null;
                dissolve = null;
                bridges = null;
                notes.hidden = true;
                previewBridge.hidden = true;
                bridgeFeedback.textContent = '';
                bridgeToggle.hidden = true;
                blend.hidden = true;
                if (reason === 'complete') {
                    number.textContent = '';
                    player.classList.add('yt-hl-finished');
                    player.classList.remove('yt-hl-waiting');
                    kind.replaceChildren(cutIcon('check'), clockLabel(Number(scrub.max)) + ' · ' + selected.clips.length +
                        (selected.clips.length === 1 ? ' clip' : ' clips'));
                    title.textContent = selected === plan ? 'Highlights complete' : selected.keyCount ?
                        'Missing points complete' : selected.count ? 'Matches complete' : 'Cut complete';
                    title.removeAttribute('title');
                    detail.hidden = timeline.hidden = switcher.hidden = true;
                    setList(false);
                    exit.title = 'Close';
                    exit.setAttribute('aria-label', 'Close');
                    const startingPosition = returnTo ?? origin;
                    const replay = button('watch', 'Replay', () => start(0, startingPosition, selected));
                    const back = button('back', 'Back to ' + clockLabel(startingPosition), () => {
                        if (isCurrent() && !video.closest('.ad-showing, .ad-interrupting')) video.currentTime = startingPosition;
                        reset();
                    });
                    const focus = player.contains(document.activeElement);
                    transport.replaceChildren(replay, back);
                    if (selected.catchUp) {
                        const extra = selected.catchUp;
                        const text = 'Watch ' + extra.keyCount + (extra.keyCount === 1 ? ' missing key point' : ' missing key points') +
                            ' · ' + clockLabel(extra.total);
                        transport.prepend(button('catch', text, () => start(0, startingPosition, extra)));
                    }
                    if (focus) exit.focus({ preventScroll: true });
                    return;
                }
                showPlayer(false);
                if (reason === 'ad') notice.textContent = 'Playback stopped. Try again after the ad.';
                if (reason === 'unavailable') notice.textContent = 'Play the video first, then try again.';
            }
        });
        showPlayer(true);
        playback.start(first);
        if (playback) toggle.focus({ preventScroll: true });
    }

    function reset(summaryRow) {
        if (player.hidden) return;
        const focus = player.contains(document.activeElement);
        const anchor = summaryRow?.getBoundingClientRect().top;
        if (playback) playback.stop();
        else showPlayer(false);
        if (summaryRow) {
            editor?.leaveEditor();
            body.scrollTop += summaryRow.getBoundingClientRect().top - anchor;
        }
        if (focus && !body.classList.contains('collapsed')) {
            const target = launcher?.isConnected && launcher.getClientRects().length ? launcher : editor?.primary() || watch;
            target.focus({ preventScroll: true });
        }
    }

    renderPlan();
    return {
        reset, isEditing: id => !!editor?.isEditing(id),
        progress: message => editor?.progress(message),
        setSource: cues => editor?.setSource(cues),
        destroy() {
            editor?.destroy();
            playback?.stop('stale');
        }
    };
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createHighlightPlayback, createClipDissolve, createContextBridge, cutPosition };
}
