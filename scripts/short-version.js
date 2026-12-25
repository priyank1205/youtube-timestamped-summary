// The short version: play a few moments of the summary and skip the rest, in
// YouTube's own player. Not a section of the panel but a way of playing it: one
// line starts it, the list is the playlist, and its controls exist only while it
// runs. The moments come from scripts/highlight-planner.js.

// Follows the video from clip to clip. Every event is checked against the page
// and the player first, so it never seeks another video, or an ad.
function createShortPlayback(video, plan, { isCurrent, onChange, onStop }) {
    const clips = plan.clips;
    const events = ['timeupdate', 'seeking', 'seeked', 'play', 'playing', 'pause', 'ended', 'emptied'];
    let index = 0;
    let stopped = false;
    let attempt = 0;
    let frame = null;

    function stop(reason = 'exit') {
        if (stopped) return;
        stopped = true;
        if (frame !== null) video.cancelVideoFrameCallback?.(frame);
        for (const event of events) video.removeEventListener(event, update);
        onStop(reason, index);
    }

    function available() {
        if (stopped) return false;
        if (!isCurrent()) stop('stale');
        else if (video.closest('.ad-showing, .ad-interrupting')) stop('ad');
        else if (!Number.isFinite(video.duration) || clips.at(-1).end > video.duration) stop('unavailable');
        return !stopped;
    }

    // timeupdate comes a few times a second, late enough to hear the start of
    // the next sentence. A visible player also reports every frame.
    function follow() {
        if (stopped || frame !== null || video.paused || !video.requestVideoFrameCallback) return;
        frame = video.requestVideoFrameCallback(() => {
            frame = null;
            if (stopped || video.paused) return;
            if (!video.seeking && video.currentTime >= clips[index].end) update({ type: 'frame' });
            follow();
        });
    }

    function report() {
        const { start, end } = clips[index];
        onChange({
            index, paused: video.paused,
            progress: Math.min(1, Math.max(0, (video.currentTime - start) / (end - start)))
        });
        follow();
    }

    function play() {
        const mine = ++attempt;
        video.play().catch(() => {
            if (mine === attempt && !stopped) stop('unavailable');
        });
    }

    function go(next, startPlaying) {
        if (!available() || !clips[next]) return;
        index = next;
        try {
            video.currentTime = clips[next].start;
        } catch {
            stop('unavailable');
            return;
        }
        if (startPlaying && video.paused) play();
        report();
    }

    function finish() {
        stop('complete');
        video.pause();
    }

    function update(event) {
        if (event.type === 'emptied') return stop('stale');
        if (!available()) return;
        const clip = clips[index];
        const now = video.currentTime;
        // A jump that lands elsewhere is the viewer's own: ours are already
        // inside the clip when the event fires. Follow them to another part of
        // the short version, or bow out and let the video play on.
        if ((event.type === 'seeking' || event.type === 'seeked') && (now < clip.start - 0.5 || now >= clip.end)) {
            const other = clips.findIndex(c => now >= c.start - 0.5 && now < c.end);
            if (other < 0) return stop();
            index = other;
            return report();
        }
        if (!video.seeking && (event.type === 'ended' || (!video.paused && now >= clip.end))) {
            if (index + 1 >= clips.length) return finish();
            // Two clips that touch are one passage. Seeking back to the join
            // would replay the end of a word.
            if (clips[index + 1].start === clip.end && event.type !== 'ended') {
                index++;
                return report();
            }
            return go(index + 1, true);
        }
        report();
    }

    return {
        start(first = 0) {
            for (const event of events) video.addEventListener(event, update);
            go(first, true);
        },
        toggle() {
            if (!available()) return;
            if (video.paused) play();
            else {
                attempt++;
                video.pause();
            }
        },
        next() {
            if (!available()) return;
            if (index + 1 < clips.length) go(index + 1);
            else finish();
        },
        stop
    };
}

const SHORT_ICONS = {
    play: '<path fill="currentColor" stroke="none" d="M8 5.6v12.800a.8.8 0 0 0 1.200.7l10.300-6.400a.8.8 0 0 0 0-1.400L9.200 4.900A.8.8 0 0 0 8 5.600z"/>',
    pause: '<g fill="currentColor" stroke="none"><rect x="6.500" y="5" width="3.800" height="14" rx="1.200"/><rect x="13.700" y="5" width="3.800" height="14" rx="1.200"/></g>',
    next: '<path d="M6 6.500v11l8.500-5.500zM17 6.500v11"/>',
    close: '<path d="m7 7 10 10M17 7 7 17"/>'
};

function shortIcon(name) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SHORT_ICONS[name]}</svg>`;
}

function shortLength(plan) {
    return plan.minutes < 1 ? `${plan.minutes * 60} sec` : `${plan.minutes} min`;
}

// `points` is the rendered list, as {sec, el}. Returns the line that starts it,
// for the caller to place, and `destroy` for when the summary goes away.
function mountShortVersion({ plans, points, videoId, panel, body }) {
    let plan = plans.find(p => p.recommended) || plans[0];
    let playback = null;
    let resume = 0;
    let noteTimer = null;

    function button(className, icon, label) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = className;
        if (icon) btn.innerHTML = shortIcon(icon);
        if (label) {
            btn.title = label;
            btn.setAttribute('aria-label', label);
        }
        return btn;
    }
    const text = (parent, tag) => parent.appendChild(document.createElement(tag));

    const link = button('yt-short-link', 'play');
    const linkText = text(link, 'span');

    const bar = document.createElement('section');
    bar.className = 'yt-short-player';
    bar.setAttribute('aria-label', 'Short version');
    bar.hidden = true;

    const lengths = text(bar, 'div');
    lengths.className = 'yt-short-lengths';
    lengths.setAttribute('role', 'group');
    lengths.setAttribute('aria-label', 'Length');
    lengths.hidden = true;

    const row = text(bar, 'div');
    row.className = 'yt-short-row';
    const playBtn = button('yt-icon-btn yt-short-play');
    const now = button('yt-short-now');
    now.title = 'Show in the summary';
    // Titles come from the model, so they are only ever set as text.
    const title = text(now, 'b');
    const part = text(now, 'span');
    const length = button('yt-short-length');
    length.title = 'Change length';
    const nextBtn = button('yt-icon-btn', 'next', 'Next part');
    const closeBtn = button('yt-icon-btn', 'close', 'Close the short version');
    row.append(playBtn, now, length, nextBtn, closeBtn);

    const progress = text(bar, 'div');
    progress.className = 'yt-short-progress';
    progress.setAttribute('aria-hidden', 'true');

    const choices = plans.map(option => {
        const btn = button('');
        btn.textContent = shortLength(option);
        btn.addEventListener('click', () => {
            plan = option;
            showLengths(false);
            start(0);
            length.focus({ preventScroll: true });
        });
        lengths.append(btn);
        return btn;
    });

    function showLengths(open) {
        lengths.hidden = !open;
        length.setAttribute('aria-expanded', String(open));
    }

    function note(message) {
        clearTimeout(noteTimer);
        linkText.textContent = message;
        noteTimer = setTimeout(label, 5000);
    }

    function label() {
        clearTimeout(noteTimer);
        const verb = playback ? 'Playing' : resume ? 'Continue' : 'Watch';
        linkText.textContent = `${verb} the ${shortLength(plan)} version`;
    }

    // What changes when it starts, stops or takes another length.
    function draw() {
        const on = !!playback;
        bar.hidden = !on;
        panel.classList.toggle('yt-short-on', on);
        link.classList.toggle('on', on);
        for (const point of points) {
            point.el.classList.toggle('yt-short-skip', on && !plan.clips.some(c => (c.row ?? c.start) === point.sec));
        }
        if (!on) showLengths(false);
        length.textContent = shortLength(plan);
        choices.forEach((btn, i) => btn.setAttribute('aria-pressed', String(plans[i] === plan)));
        progress.replaceChildren(...plan.clips.map(clip => {
            const piece = document.createElement('i');
            piece.style.flexGrow = String(clip.end - clip.start);
            piece.append(document.createElement('u'));
            return piece;
        }));
        label();
    }

    function tick(state) {
        resume = state.index;
        const verb = state.paused ? 'Play' : 'Pause';
        if (playBtn.title !== verb) {
            playBtn.title = verb;
            playBtn.setAttribute('aria-label', verb);
            playBtn.innerHTML = shortIcon(state.paused ? 'play' : 'pause');
        }
        const name = plan.clips[state.index].title;
        if (title.textContent !== name) title.textContent = name;
        const place = `Part ${state.index + 1} of ${plan.clips.length}`;
        if (part.textContent !== place) part.textContent = place;
        [...progress.children].forEach((piece, i) => {
            const share = i < state.index ? 1 : i > state.index ? 0 : state.progress;
            piece.firstChild.style.width = `${(share * 100).toFixed(1)}%`;
        });
    }

    function start(first) {
        playback?.stop('replaced');
        resume = 0;
        const video = summaryVideo();
        if (!video) return;
        const mine = createShortPlayback(video, plan, {
            isCurrent: () => videoId === getCurrentVideoId() && summaryVideo() === video,
            onChange: tick,
            onStop(reason, index) {
                if (playback === mine) playback = null;
                if (reason === 'replaced') return;
                // An ad interrupts; it doesn't change what was being watched.
                resume = reason === 'ad' ? index : 0;
                draw();
                if (reason === 'ad') note('Continue after the ad');
                if (reason === 'unavailable') note("Couldn't play it. Press play on the video first.");
            }
        });
        playback = mine;
        draw();
        mine.start(first);
    }

    function showRow() {
        const clip = plan.clips[resume];
        const point = clip && points.find(p => p.sec === (clip.row ?? clip.start));
        if (!point) return;
        const box = body.getBoundingClientRect();
        body.scrollTo({
            top: body.scrollTop + point.el.getBoundingClientRect().top - box.top - box.height * 0.3,
            behavior: prefersReducedMotion() ? 'auto' : 'smooth'
        });
    }

    link.addEventListener('click', () => {
        if (playback) return showRow();
        start(resume);
        if (playback) playBtn.focus({ preventScroll: true });
    });
    playBtn.addEventListener('click', () => playback?.toggle());
    now.addEventListener('click', showRow);
    length.addEventListener('click', () => showLengths(lengths.hidden));
    nextBtn.addEventListener('click', () => playback?.next());
    closeBtn.addEventListener('click', () => {
        playback?.stop();
        link.focus({ preventScroll: true });
    });
    bar.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || lengths.hidden) return;
        e.stopPropagation();
        showLengths(false);
        length.focus({ preventScroll: true });
    });

    panel.append(bar);
    draw();
    return {
        link,
        destroy() {
            clearTimeout(noteTimer);
            playback?.stop('replaced');
            bar.remove();
        }
    };
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createShortPlayback };
}
