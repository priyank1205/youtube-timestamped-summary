// scripts/live-view.js
//
// The wait, while a summary is written. The Generate button becomes a strip of
// the whole video, and every point lights up its own moment there on its way
// into the list.
//
// Two rules hold it together:
//   Nothing here is invented. The strip's shape is how much is said in each
//   stretch of the video, a red bar is a point whose time was checked against
//   the captions, and no message claims to know how much is left.
//   Nothing already on screen moves. The panel opens once. A row takes the place
//   of the placeholder that was holding it, and the finished summary lands on
//   the same pixels the draft was on.
//
// Everything that repeats animates transform or opacity only, so it stays smooth
// while YouTube's own page is busy. Text is the model's: text nodes only.

const LIVE_SLOTS = 72;

// A spring as a CSS easing, sampled once. `bounce` 0 settles without overshoot.
function liveSpring(bounce) {
    const zeta = 1 - bounce, w = 9.5, steps = 40;
    const wd = w * Math.sqrt(Math.max(1e-4, 1 - zeta * zeta));
    const at = (t) => 1 - Math.exp(-zeta * w * t) * (Math.cos(wd * t) + (zeta * w / wd) * Math.sin(wd * t));
    const end = at(1);
    return `linear(${Array.from({ length: steps + 1 }, (_, i) => (at(i / steps) / end).toFixed(4)).join(',')})`;
}
const LIVE_SOFT = liveSpring(0.02);
const LIVE_POP = liveSpring(0.38);
const LIVE_OUT = 'cubic-bezier(.22,1,.36,1)';

function liveEl(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
}

/**
 * @param {object} o
 * @param {HTMLElement} o.panel    the panel, holding the start screen's body
 * @param {number} o.maxHeight     how tall the body may get
 * @param {() => HTMLVideoElement|null} o.video
 * @param {(seconds: number) => string} o.clock
 * @param {() => void} o.onStop
 */
function createLiveView({ panel, maxHeight, video, clock, onStop }) {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timers = new Set();
    const later = (ms, fn) => {
        const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
        timers.add(id);
        return id;
    };
    // Movement is dropped for people who asked for less; fades stay.
    const move = (node, frames, options) => {
        if (!node?.animate) return null;
        if (calm) {
            if (!frames.some((f) => 'opacity' in f)) return null;
            frames = frames.map((f) => ('opacity' in f ? { opacity: f.opacity } : {}));
            options = { duration: 160, fill: options.fill, delay: 0 };
        }
        return node.animate(frames, { easing: LIVE_OUT, fill: 'backwards', ...options });
    };

    let duration = 0;
    let ended = false;
    let opened = false;
    let count = 0;

    // --- What is on screen ---------------------------------------------------

    const root = liveEl('div', 'yt-live');
    const top = liveEl('div', 'yt-live-top');
    const strip = liveEl('div', 'yt-live-strip');
    const shade = liveEl('span', 'yt-live-shade');
    const now = liveEl('span', 'yt-live-now');
    const bars = Array.from({ length: LIVE_SLOTS }, (_, i) => {
        const bar = liveEl('i');
        bar.style.setProperty('--i', i);
        strip.append(bar);
        return bar;
    });
    strip.append(shade);
    const stage = liveEl('div', 'yt-live-stage');
    stage.append(strip, now);
    const axis = liveEl('div', 'yt-live-axis');
    const axisEnd = liveEl('span');
    axis.append(liveEl('span', '', '0:00'), axisEnd);
    const tip = liveEl('span', 'yt-live-tip');
    tip.hidden = true;
    stage.append(tip);

    const status = liveEl('div', 'yt-live-status');
    const say = liveEl('div', 'yt-live-say');
    const spoken = liveEl('span', 'yt-live-spoken');
    spoken.setAttribute('role', 'status');
    const stop = liveEl('button', 'yt-live-stop', 'Stop');
    stop.type = 'button';
    stop.addEventListener('click', () => { if (!ended) onStop(); });
    status.append(say, spoken, stop);
    top.append(stage, axis, status);

    const scroller = liveEl('div', 'yt-live-scroll');
    const list = liveEl('div', 'yt-timestamps-list');
    const ghosts = liveEl('div', 'yt-live-ghosts');
    ghosts.setAttribute('aria-hidden', 'true');
    scroller.append(list);
    const fx = liveEl('div', 'yt-live-fx');
    fx.setAttribute('aria-hidden', 'true');
    root.append(top, scroller, fx);

    // A placeholder is an ordinary row with nothing in it, so it is exactly as
    // tall as the row that will replace it, in either design.
    const WIDTHS = [76, 58, 68, 47, 72, 54, 63, 50, 70, 57];
    let ghostIndex = 0;
    const addGhost = () => {
        const ghost = liveEl('div', 'yt-live-ghost');
        const row = liveEl('div', 'yt-timestamp-item');
        const label = liveEl('span', 'yt-time-label');
        const title = liveEl('span', 'yt-title');
        title.style.setProperty('--w', `${WIDTHS[ghostIndex++ % WIDTHS.length]}%`);
        const time = liveEl('span', 'yt-time');
        time.append(liveEl('span', 'yt-time-text', '00:00'));
        title.append('\u00a0');
        label.append(time, ' ', title);
        row.append(label);
        ghost.append(row, liveEl('div', 'yt-accordion-content'));
        ghosts.append(ghost);
        return ghost;
    };

    // --- From the start screen -----------------------------------------------

    const startBody = panel.querySelector('.yt-timestamps-panel-body');
    const button = startBody?.querySelector('.yt-timestamps-generate-button');
    const before = {
        height: startBody?.offsetHeight || 0,
        button: button && !button.hidden ? button.getBoundingClientRect() : null,
        label: button?.textContent || '',
        fill: button ? getComputedStyle(button).backgroundColor : '',
        ghosts: [...(startBody?.querySelectorAll('.yt-ghost-row') || [])].map((g) => g.getBoundingClientRect().top)
    };
    for (let i = 0; i < 2; i++) addGhost();
    list.append(ghosts);
    startBody?.replaceWith(root);
    if (!startBody) panel.append(root);
    root.classList.add('yt-live-starting');
    later(700, () => root.classList.remove('yt-live-starting'));
    // The start screen's own height is kept, so pressing the button shifts
    // nothing on the page below it.
    const topHeight = top.offsetHeight;
    scroller.style.height = `${Math.max(ghosts.offsetHeight, before.height - topHeight)}px`;

    // The button gives up its label, thins to a line, and the line is the strip.
    if (before.button && !calm) {
        const home = strip.getBoundingClientRect();
        const frame = fx.getBoundingClientRect();
        const pill = liveEl('span', 'yt-live-pill');
        const words = liveEl('span', '', before.label);
        pill.append(words);
        Object.assign(pill.style, {
            left: `${before.button.left - frame.left}px`, top: `${before.button.top - frame.top}px`,
            width: `${before.button.width}px`, height: `${before.button.height}px`, background: before.fill
        });
        fx.append(pill);
        words.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, fill: 'forwards' });
        const drop = home.bottom - 1.5 - (before.button.top + before.button.height / 2);
        // Clipped rather than scaled, so its ends stay round all the way down.
        const slit = `inset(${before.button.height / 2 - 1.5}px 0 round 20px)`;
        pill.animate([
            { transform: 'none', clipPath: 'inset(0 round 20px)', opacity: 1 },
            { transform: `translateY(${drop}px)`, clipPath: slit, opacity: 1, offset: 0.8 },
            { transform: `translateY(${drop}px)`, clipPath: slit, opacity: 0 }
        ], { duration: 460, easing: 'cubic-bezier(.5,0,.1,1)', fill: 'forwards' }).finished
            .then(() => pill.remove(), () => {});
        bars.forEach((bar, i) => move(bar, [{ opacity: 0 }, { opacity: 1 }],
            { duration: 160, delay: 300 + Math.abs(i - LIVE_SLOTS / 2) * 4 }));
    } else {
        move(strip, [{ opacity: 0 }, { opacity: 1 }], { duration: 240 });
    }
    move(axis, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 340 });
    move(status, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: 260 });
    [...ghosts.children].forEach((row, i) => {
        const from = before.ghosts[i];
        if (from == null) move(row, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 260 + i * 60 });
        else move(row, [{ transform: `translateY(${from - row.getBoundingClientRect().top - 7}px)` }, { transform: 'none' }],
            { duration: 520, delay: i * 30, easing: LIVE_SOFT });
    });

    // --- The light that passes over the strip --------------------------------
    //
    // It means "working", never "this far along", so it always runs edge to edge
    // and starts again. One element moves: a veil with a gap in it.
    const light = calm ? null : shade.animate(
        [{ transform: 'translateX(-66.667%)' }, { transform: 'translateX(0)' }],
        { duration: 2300, iterations: Infinity, easing: 'cubic-bezier(.45,.1,.55,.9)', delay: 420 });
    const restLight = () => {
        if (!light) return;
        // The pass under way leaves by the edge instead of blinking out.
        const pass = light.effect.getComputedTiming().currentIteration;
        light.effect.updateTiming({ iterations: (pass ?? 0) + 1, fill: 'forwards' });
    };

    // --- The line that says what is happening --------------------------------

    let line = null;          // { key, node, num }
    let shownAt = 0;
    let waitingLine = null;
    let lineTimer = null;
    const MIN_LINE_MS = 650;  // no message is ever a flicker

    function roll(holder, text) {
        const old = holder.lastElementChild;
        if (old?.textContent === text) return;
        const next = liveEl('span', '', text);
        holder.append(next);
        if (!old) return;
        old.style.position = 'absolute';
        old.style.left = '0';
        move(next, [{ opacity: 0, transform: 'translateY(55%)' }, { opacity: 1, transform: 'none' }], { duration: 260 });
        const out = move(old, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-55%)' }],
            { duration: 180, fill: 'forwards' });
        if (out) out.finished.then(() => old.remove(), () => old.remove()); else old.remove();
    }

    // `text` may hold one "{n}", the number that ticks over while the rest of
    // the sentence stays put.
    function setLine({ text, n = '', done = false }) {
        if (line?.key === text) { if (line.num) roll(line.num, n); return; }
        const node = liveEl('span', done ? 'yt-live-done' : '');
        const [a, b] = text.split('{n}');
        let num = null;
        if (done) node.append(liveEl('b', 'yt-live-tick'));
        node.append(a);
        if (b !== undefined) {
            num = liveEl('span', 'yt-live-num');
            num.append(liveEl('span', '', n));
            node.append(num, b);
        }
        const old = line?.node;
        say.append(node);
        line = { key: text, node, num };
        shownAt = performance.now();
        spoken.textContent = text.replace('{n}', n);
        move(node, [{ opacity: 0, transform: 'translateY(7px)' }, { opacity: 1, transform: 'none' }], { duration: 340, delay: old ? 70 : 0 });
        if (!old) return;
        const out = move(old, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-7px)' }],
            { duration: 170, fill: 'forwards', easing: 'ease-in' });
        if (out) out.finished.then(() => old.remove(), () => old.remove()); else old.remove();
    }

    function tell(text, n, done) {
        const next = { text, n: n == null ? '' : String(n), done };
        if (line?.key === text) { waitingLine = null; setLine(next); return; }
        waitingLine = next;
        if (lineTimer) return;
        const wait = line ? Math.max(0, MIN_LINE_MS - (performance.now() - shownAt)) : 0;
        const flush = () => { lineTimer = null; const l = waitingLine; waitingLine = null; if (l) setLine(l); };
        if (wait) lineTimer = later(wait, flush); else flush();
    }

    // --- The quiet stretch before the first word -----------------------------

    let quietTimers = [];
    const endQuiet = () => { quietTimers.forEach((id) => { clearTimeout(id); timers.delete(id); }); quietTimers = []; };
    function beQuiet(writer, usual) {
        endQuiet();
        const at = (s, text, n) => quietTimers.push(later(s * 1000, () => tell(text, n)));
        at(1.7, `${writer} is thinking`);
        // A known wait is counted, so a long silence still visibly moves.
        if (usual >= 12) for (let s = 5; s <= usual + 1; s++) at(s, `{n} of about ${usual} seconds`, s);
        else at(7, 'Still thinking');
        at(usual ? Math.max(12, usual + 2) : 16, usual ? 'Taking longer than usual' : 'This one is taking longer');
        light?.updatePlaybackRate?.(1);
        // A long think is calmer than a quick one.
        quietTimers.push(later(7000, () => light?.updatePlaybackRate(0.72)));
    }

    // --- The strip -----------------------------------------------------------

    const barAt = (seconds) => bars[Math.max(0, Math.min(LIVE_SLOTS - 1, Math.floor(seconds / duration * LIVE_SLOTS)))];

    function setTranscript({ shape, words, duration: length, writer, usual }) {
        duration = length || 0;
        axisEnd.textContent = clock(duration);
        move(axisEnd, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
        // Read from left to right, the way the video runs.
        bars.forEach((bar, i) => {
            const height = 14 + 70 * Math.max(0, Math.min(1, shape?.[i] ?? 0.5));
            bar.style.setProperty('--v', height.toFixed(1));
            if (!calm) bar.animate([{ transform: 'translateY(calc(100% - 3px))' }, { transform: `translateY(${100 - height}%)` }],
                { duration: 760, delay: i * 8, easing: LIVE_POP, fill: 'backwards' });
        });
        strip.classList.add('yt-live-up');
        // The words are counted as the bars that hold them rise.
        const total = words || 0;
        const span = calm ? 1 : LIVE_SLOTS * 8 + 200;
        const text = 'Reading {n} words';
        tell(text, calm ? total.toLocaleString() : '0');
        const t0 = performance.now();
        const tick = () => {
            if (ended || line?.key !== text || !line.num) return;
            const p = Math.min(1, (performance.now() - t0) / span);
            line.num.lastElementChild.textContent = Math.round(total * (1 - (1 - p) ** 2)).toLocaleString();
            if (p < 1) requestAnimationFrame(tick);
            else spoken.textContent = text.replace('{n}', total.toLocaleString());
        };
        if (!calm && total) requestAnimationFrame(tick);
        beQuiet(writer || 'The AI', usual);
        followVideo();
    }

    const titles = new Map();
    function lightUp(seconds, title) {
        if (!duration) return null;
        const bar = barAt(seconds);
        if (title) titles.set(bar, { seconds, title });
        if (bar.classList.contains('yt-live-hit')) return bar;
        bar.classList.add('yt-live-hit');
        const rest = `translateY(calc(100% - var(--v) * 1%))`;
        const i = bars.indexOf(bar);
        move(bar, [{ transform: rest }, { transform: `translateY(calc(86% - var(--v) * 1%))`, offset: 0.22 }, { transform: rest }],
            { duration: 620, easing: LIVE_SOFT });
        // Its neighbours feel it.
        for (const [d, by] of [[-2, 3], [-1, 7], [1, 7], [2, 3]]) {
            const near = bars[i + d];
            if (near) move(near, [{ transform: rest }, { transform: `translateY(calc(${100 - by}% - var(--v) * 1%))`, offset: 0.3 }, { transform: rest }],
                { duration: 560, delay: Math.abs(d) * 26, easing: LIVE_SOFT });
        }
        return bar;
    }

    // Where the video is playing, so the strip reads as the video.
    let player = null;
    const placeNow = () => {
        if (!duration || !player) return;
        now.style.transform = `translateX(${Math.min(1, player.currentTime / duration) * stage.clientWidth}px)`;
        now.classList.add('yt-live-seen');
    };
    function followVideo() {
        player = video();
        player?.addEventListener('timeupdate', placeNow);
        player?.addEventListener('seeking', placeNow);
        placeNow();
    }
    const secondsAt = (e) => {
        const box = stage.getBoundingClientRect();
        return Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * duration;
    };
    stage.addEventListener('pointermove', (e) => {
        if (!duration || ended) return;
        const seconds = secondsAt(e);
        const hit = titles.get(barAt(seconds));
        tip.textContent = hit ? `${clock(hit.seconds)}  ${hit.title}` : clock(seconds);
        tip.hidden = false;
        const box = stage.getBoundingClientRect();
        const x = Math.max(0, Math.min(box.width - tip.offsetWidth, e.clientX - box.left - tip.offsetWidth / 2));
        tip.style.transform = `translateX(${x}px)`;
    });
    stage.addEventListener('pointerleave', () => { tip.hidden = true; });
    const seek = (seconds) => { const v = video(); if (v) v.currentTime = seconds; };
    stage.addEventListener('click', (e) => {
        if (!duration || ended) return;
        const seconds = secondsAt(e);
        seek(titles.get(barAt(seconds))?.seconds ?? seconds);
    });

    // --- The list ------------------------------------------------------------

    // Opens once, when the first words arrive, and stays that size.
    function open() {
        if (opened) return;
        opened = true;
        restLight();
        endQuiet();
        root.classList.add('yt-live-writing');
        const room = Math.max(180, maxHeight - top.offsetHeight);
        const from = scroller.offsetHeight;
        const need = Math.ceil(room / Math.max(40, ghosts.firstElementChild?.offsetHeight || 48));
        while (ghosts.children.length < need) {
            const row = addGhost();
            move(row, [{ opacity: 0 }, { opacity: 1 }], { duration: 280, delay: ghosts.children.length * 22 });
        }
        scroller.style.height = `${room}px`;
        if (!calm) scroller.animate([{ height: `${from}px` }, { height: `${room}px` }], { duration: 560, easing: LIVE_OUT });
    }

    // Words settle into place one after another: the one way text arrives here.
    function settle(node, text, start = 0, step = 26) {
        let i = start;
        for (const word of text.split(' ')) {
            const piece = liveEl('span', 'yt-live-w', word);
            node.append(piece, ' ');
            move(piece, [{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }],
                { duration: 380, delay: Math.min(900, i++ * step) });
        }
        return i;
    }

    // Put something real where a placeholder was. What it needs beyond the
    // placeholder's height is taken up by the ones below sliding, not jumping.
    function place(node, takes, into) {
        const from = ghosts.getBoundingClientRect().top;
        if (into) into.append(...[].concat(node));
        else ghosts.before(node);
        let kept = 0;
        for (let i = 0; i < takes && ghosts.firstElementChild; i++) {
            kept += ghosts.firstElementChild.offsetHeight;
            ghosts.firstElementChild.remove();
        }
        // A few always trail the list, so it never looks finished early.
        while (ghosts.children.length < 3) move(addGhost(), [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
        const shift = from + kept - ghosts.getBoundingClientRect().top;
        if (Math.abs(shift) > 1) move(ghosts, [{ transform: `translateY(${shift}px)` }, { transform: 'none' }], { duration: 420 });
    }

    // The time travels from its place in the video to its place in the list.
    function fly(bar, pill, label) {
        const frame = fx.getBoundingClientRect();
        const view = scroller.getBoundingClientRect();
        const to = pill.getBoundingClientRect();
        if (calm || !bar || document.hidden || to.top < view.top || to.bottom > view.bottom) return 0;
        // It slides out from under the block that holds the strip, so it never
        // crosses the line that says what is happening.
        const edge = top.getBoundingClientRect().bottom;
        const x0 = bar.getBoundingClientRect().left + 1.5 - (to.left + to.width / 2);
        const y0 = edge - to.height - to.top;
        const dist = Math.hypot(x0, y0);
        const ms = Math.min(560, 300 + dist * 0.62);
        // Across and down on separate springs: the path is a curve, not a line.
        const across = liveEl('span', 'yt-live-across');
        const chip = liveEl('span', 'yt-live-chip');
        chip.append(liveEl('span', '', label));
        Object.assign(across.style, { left: `${to.left - frame.left}px`, top: `${to.top - frame.top}px`, width: `${to.width}px`, height: `${to.height}px` });
        across.append(chip);
        fx.append(across);
        across.animate([{ transform: `translateX(${x0}px)` }, { transform: 'none' }], { duration: ms, easing: 'cubic-bezier(.3,.7,.2,1)' });
        // It leaves as the bar it came from, and opens into the time.
        chip.firstChild.animate([{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1 }], { duration: ms });
        chip.animate([
            { transform: `translateY(${y0}px)`, clipPath: `inset(0 ${to.width / 2 - 1.5}px round 2px)` },
            { clipPath: `inset(3px ${to.width / 2 - 8}px round 11px)`, offset: 0.4 },
            { transform: 'none', clipPath: 'inset(0 round 11px)' }
        ], { duration: ms, easing: 'cubic-bezier(.55,.05,.35,1)' }).finished.then(() => across.remove(), () => across.remove());
        return ms;
    }

    function addLead(text) {
        const block = liveEl('div', 'yt-overview');
        const lead = liveEl('h4');
        block.append(lead);
        settle(lead, text, 0, 34);
        place(block, 2);
    }

    function addClaims(claims) {
        let block = list.querySelector('.yt-overview');
        if (!block) { block = liveEl('div', 'yt-overview'); place(block, 1); }
        const from = ghosts.getBoundingClientRect().top;
        const body = liveEl('p');
        let i = 0;
        for (const { text, seconds } of claims) {
            const cut = text.lastIndexOf(' ') + 1;
            if (cut) i = settle(body, text.slice(0, cut).trim(), i, 20);
            // The last word and its time stay together, as in the summary.
            const tail = liveEl('span');
            const time = liveEl('button', 'yt-claim-time', clock(seconds));
            time.type = 'button';
            time.addEventListener('click', () => seek(seconds));
            tail.append(text.slice(cut), time);
            move(tail, [{ opacity: 0 }, { opacity: 1 }], { duration: 380, delay: Math.min(900, i++ * 20) });
            body.append(tail, ' ');
        }
        block.append(body);
        const shift = from - ghosts.getBoundingClientRect().top;
        move(ghosts, [{ transform: `translateY(${shift}px)` }, { transform: 'none' }], { duration: 460 });
    }

    function addHeading(text) {
        const head = liveEl('div', 'yt-section-header');
        settle(head, text);
        addSection(head);
    }

    // The same boxes as the summary: a section, its name, and its rows.
    let rows = null;
    function addSection(head) {
        const section = liveEl('div', 'yt-section');
        rows = liveEl('div', 'yt-section-rows');
        if (head) section.append(head);
        section.append(rows);
        place(section, 0);
    }

    function addPoint({ label, seconds, title }, quick) {
        const row = liveEl('div', 'yt-timestamp-item');
        row.dataset.label = label;
        const wrap = liveEl('span', 'yt-time-label');
        const time = liveEl('span', 'yt-time');
        time.append(liveEl('span', 'yt-time-text', label));
        const name = liveEl('span', 'yt-title');
        wrap.append(time, ' ', name);
        const arrow = liveEl('span', 'yt-expand-btn', '+');
        arrow.setAttribute('aria-hidden', 'true');
        row.append(wrap, arrow);
        // Usable the moment it lands: no need to wait for the rest.
        row.addEventListener('click', () => seek(seconds));
        // The summary keeps each point's closed details after its row, and its
        // spacing and dividers hang off that. Same markup, same pixels.
        if (!rows) addSection();
        place([row, liveEl('div', 'yt-accordion-content')], 1, rows);
        const bar = lightUp(seconds, title);
        const flight = quick ? 0 : fly(bar, time, label);
        settle(name, title, Math.round(flight * 0.5 / 26));
        // The empty pill holds the place its time is flying to.
        if (flight) move(time.firstChild, [{ opacity: 0 }, { opacity: 0, offset: 0.98 }, { opacity: 1 }], { duration: flight, easing: 'linear' });
        else move(time, [{ opacity: 0, transform: 'scale(.86)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: LIVE_POP });
        // Lands red, then cools to an ordinary time.
        const glow = liveEl('span', 'yt-live-glow');
        time.append(glow);
        // Several at once would read as an alarm, so a quick run is fainter.
        move(glow, [{ opacity: quick ? 0.4 : 1 }, { opacity: 0 }], { duration: 900, delay: flight, easing: 'ease-out', fill: flight ? 'forwards' : 'both' })
            ?.finished.then(() => glow.remove(), () => {});
        if (!calm) time.firstChild.animate([{ color: '#fff' }, {}], { duration: 700, delay: flight, fill: 'backwards' });
    }

    // --- Draft in, one thing at a time ---------------------------------------
    //
    // Some AIs send a line every half second, some send everything at once.
    // Either way it is let out at a pace that can be watched.

    let shown = [];
    let queue = [];
    let letting = false;
    let onEmpty = null;
    let burst = false;        // the whole reply came in one piece

    function letOut() {
        if (!queue.length) { letting = false; onEmpty?.(); return; }
        letting = true;
        const item = queue.shift();
        // Once the summary is in, only what can be seen is worth watching.
        if (onEmpty && ghosts.getBoundingClientRect().top > scroller.getBoundingClientRect().bottom) {
            for (const rest of [item, ...queue]) {
                if (rest.seconds == null || !rest.title) continue;
                count++;
                later(count * 14, () => lightUp(rest.seconds, rest.title));
            }
            queue = [];
            later(calm ? 0 : 160, letOut);
            return;
        }
        const quick = !!onEmpty || queue.length > 5;
        if (item.lead) addLead(item.lead);
        else if (item.claims) addClaims(item.claims);
        else if (item.heading) addHeading(item.heading);
        else { addPoint(item, quick); count++; if (!onEmpty && !burst) points(count); }
        const gap = item.lead ? 420 : item.claims ? 380 : quick ? 74 : queue.length > 2 ? 110 : 150;
        later(calm ? 20 : onEmpty ? Math.min(gap, 85) : gap, letOut);
    }

    let parts = 0;
    let told = false;         // the background said something newer than a count
    function points(n) {
        if (ended || told) return;
        tell(parts > 1 ? `${parts} parts at once, {n} points` : n === 1 ? 'Writing, {n} point' : 'Writing, {n} points', n);
    }

    function itemsOf({ lead, claims, sections = [] }) {
        const items = [];
        // The overview of a long video is written last, over a list already on
        // screen. It arrives with the finished summary.
        if (!shown.length || shown[0] === 'lead') {
            if (lead) items.push({ key: 'lead', lead });
            if (claims?.length) items.push({ key: 'claims', claims });
        }
        sections.forEach((s, i) => {
            if (s.heading) items.push({ key: `h${i}`, heading: s.heading });
            for (const p of s.points) items.push({ key: p.label, ...p });
        });
        return items;
    }

    function draft({ lead, claims, sections = [], hits = [], names = 0, parts: inParts = 0 }) {
        if (ended) return;
        told = false;
        parts = inParts;
        const items = itemsOf({ lead, claims, sections });
        if (names && !shown.length) { endQuiet(); tell(names === 1 ? 'Fixing {n} misheard name' : 'Fixing {n} misheard names', names); }
        // A long video is written in several places at once, ahead of the list.
        for (const p of hits) if (!items.some((i) => i.key === p.label)) lightUp(p.seconds, p.title);
        // Written again from the start (another try, or another AI): so is this.
        if (shown.some((key, i) => items[i]?.key !== key)) reset();
        const fresh = items.slice(shown.length);
        if (parts > 1 && hits.length && !fresh.some((i) => i.title)) points(Math.max(count, hits.length));
        if (!fresh.length) return;
        open();
        burst = !shown.length && fresh.length > 5;
        if (burst) tell('Here it is');
        else if (lead && !shown.length) tell('Writing the overview');
        shown.push(...fresh.map((i) => i.key));
        queue.push(...fresh);
        if (!letting) letOut();
    }

    function reset() {
        shown = []; queue = []; count = 0; rows = null;
        titles.clear();
        bars.forEach((b) => b.classList.remove('yt-live-hit'));
        for (const node of [...list.children]) if (node !== ghosts) node.remove();
        move(list, [{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
    }

    // --- The end ---------------------------------------------------------------

    const keyOf = (node) => (node.matches('.yt-timestamp-item')
        ? node.querySelector('.yt-time-text').textContent : `${node.tagName}${node.textContent.replace(/\s+/g, ' ').trim()}`);
    const PIECES = '.yt-overview h4, .yt-overview p, .yt-section-header, :not(.yt-live-ghost) > .yt-timestamp-item';
    const inView = (box, y) => y > box.top - 60 && y < box.bottom + 60;

    // `render` replaces the draft with the finished summary. Every row is found
    // again in it and starts from where the draft left it.
    function handOver(render) {
        const box = panel.getBoundingClientRect();
        const was = new Map();
        for (const node of root.querySelectorAll(PIECES)) was.set(keyOf(node), node.getBoundingClientRect().top - box.top);
        const scrolled = scroller.scrollTop;
        const roof = top.cloneNode(true);
        const roofAt = top.getBoundingClientRect().top - box.top;
        const roofHeight = top.offsetHeight;
        const height = panel.offsetHeight;
        destroy();
        render();
        const next = document.querySelector('.yt-timestamps-panel');
        const body = next?.querySelector('.yt-accordion-body');
        if (!body || next === panel) return;
        next.classList.add('yt-live-landed');
        body.scrollTop = scrolled;
        // Someone who has scrolled is reading. Their line stays exactly where it
        // is, and the strip uncovers what was behind it.
        if (scrolled > 0) {
            const at = next.getBoundingClientRect().top;
            const kept = [...body.querySelectorAll(PIECES)].find((node) => was.get(keyOf(node)) > roofAt + roofHeight);
            if (kept) body.scrollTop = Math.max(0, scrolled - (was.get(keyOf(kept)) - (kept.getBoundingClientRect().top - at)));
        }
        if (calm) { move(body, [{ opacity: 0 }, { opacity: 1 }], { duration: 160 }); return; }
        const nextBox = next.getBoundingClientRect();
        // Measure everything, then move: alternating would lay the list out
        // again for every row.
        const seen = (node) => inView({ top: 0, bottom: nextBox.height }, node.getBoundingClientRect().top - nextBox.top);
        const pieces = [...body.querySelectorAll(PIECES)].map((node) => (
            { node, y: node.getBoundingClientRect().top - nextBox.top, from: was.get(keyOf(node)) }
        )).filter(({ y, from }) => inView({ top: 0, bottom: nextBox.height }, y)
            || (from != null && inView({ top: 0, bottom: box.height }, from)));
        const extras = [...next.querySelectorAll('.yt-short-link, .yt-copy-btn, .yt-accordion-toggle-icon, .yt-accordion-body .yt-expand-btn')].filter(seen);
        const nextHeight = next.offsetHeight;
        let drift = 0;
        for (const { node, y, from } of pieces) {
            // It was behind the strip, so it shows once the strip is gone.
            if (scrolled > 0 && from != null && from < roofAt + roofHeight - 12) {
                node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 200, fill: 'backwards' });
                continue;
            }
            // New here: it travels with the row above it.
            if (from == null) node.animate([{ opacity: 0, transform: `translateY(${drift}px)` }, { opacity: 1, transform: 'none' }],
                { duration: 720, delay: 90, easing: 'cubic-bezier(.45,0,.1,1)', fill: 'backwards' });
            else if (Math.abs(from - y) > 0.5) {
                drift = from - y;
                node.animate([{ transform: `translateY(${from - y}px)` }, { transform: 'none' }],
                    { duration: 720, delay: 90, easing: 'cubic-bezier(.45,0,.1,1)', fill: 'backwards' });
            }
        }
        // The rule under the overview waits for the text to clear it.
        const over = body.querySelector('.yt-overview');
        over?.animate([{ borderBottomColor: 'transparent' }, {}], { duration: 260, delay: 600, fill: 'backwards' });
        for (const node of extras) {
            node.animate([{ opacity: 0 }, {}],
                { duration: 300, delay: node.matches('.yt-short-link') ? 560 : 260, fill: 'backwards' });
        }
        if (Math.abs(height - nextHeight) > 1) {
            next.animate([{ height: `${height}px` }, { height: `${nextHeight}px` }], { duration: 420, easing: LIVE_OUT });
        }
        // The strip sinks back into the line it grew from.
        roof.classList.add('yt-live-roof');
        roof.setAttribute('aria-hidden', 'true');
        roof.inert = true;
        roof.style.top = `${roofAt - next.clientTop}px`;
        next.append(roof);
        roof.querySelectorAll('.yt-live-strip i').forEach((bar, i) => bar.animate(
            [{ transform: 'translateY(calc(100% - var(--v) * 1%))' }, { transform: 'translateY(100%)' }],
            { duration: 170, delay: i * 0.9, easing: 'cubic-bezier(.4,0,.9,.6)', fill: 'forwards' }));
        roof.querySelectorAll('.yt-live-axis, .yt-live-status, .yt-live-now').forEach((node) => node.animate(
            [{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' }));
        roof.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 250, fill: 'forwards' })
            .finished.then(() => roof.remove(), () => roof.remove());
    }

    /**
     * The summary is finished and checked.
     * @param {object} summary  the whole of it, in the shape draft() takes
     * @param {() => void} render
     */
    function finish(summary, render) {
        if (ended) return;
        endQuiet();
        const total = summary.sections.reduce((n, s) => n + s.points.length, 0);
        // Nobody is watching, or nothing was drafted to hand over from.
        if (document.hidden) { ended = true; handOver(render); return; }
        const wrapUp = () => {
            onEmpty = null;
            ended = true;
            restLight();
            root.classList.add('yt-live-ending');
            waitingLine = null;
            setLine({ text: `${total} ${total === 1 ? 'point' : 'points'}, times checked`, done: true });
            // One wave through the whole video.
            if (!calm) bars.forEach((bar, i) => bar.animate([
                { transform: 'translateY(calc(100% - var(--v) * 1%))' },
                { transform: 'translateY(calc(88% - var(--v) * 1%))', offset: 0.35 },
                { transform: 'translateY(calc(100% - var(--v) * 1%))' }
            ], { duration: 420, delay: i * 5, easing: 'ease-in-out' }));
            later(calm ? 300 : 820, () => handOver(render));
        };
        onEmpty = wrapUp;
        // Whatever the draft hadn't reached. An AI that sends its reply in one
        // piece has all of it here.
        const items = itemsOf(summary);
        if (shown.every((key, i) => items[i]?.key === key)) {
            const fresh = items.slice(shown.length);
            if (fresh.length) open();
            if (fresh.length && !shown.length) tell('Here it is');
            shown.push(...fresh.map((i) => i.key));
            queue.push(...fresh);
        }
        if (!letting) letOut();
    }

    function destroy() {
        ended = true;
        timers.forEach(clearTimeout);
        timers.clear();
        light?.cancel();
        player?.removeEventListener('timeupdate', placeNow);
        player?.removeEventListener('seeking', placeNow);
    }

    tell('Opening the transcript');
    return { transcript: setTranscript, draft, finish, destroy, say: (text) => { endQuiet(); told = true; tell(text); }, root };
}
