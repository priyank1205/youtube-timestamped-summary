// Live asides: an aside comes up as its word is said.
//
// Three places, chosen in settings: on the video, in the panel (inside the point
// that is playing), or adaptive, which is the panel while the point can be read
// there and the video when it can't. On the video it is either just the word,
// which opens when pointed at, or the whole aside.
//
// One clock decides what is up and for how long (createAsideClock). It knows
// nothing about the page, so it can be tested without one. The two views only
// draw, and tell the clock when they are being used.

const ASIDE_WORD_SECONDS = 8;
const ASIDE_LINGER = 1.4;        // after the pointer leaves, or the video plays on

// Long enough to read it at an easy pace with one eye on the video.
function asideReadSeconds(aside) {
    const words = `${aside.term} ${aside.explanation}`.split(/\s+/).length;
    return Math.min(14, Math.max(6, 2.5 + words / 3.2) + (aside.picture ? 1.5 : 0));
}

function createAsideClock({ video, view, isCurrent = () => true, now = () => performance.now() / 1000 }) {
    const JUMP = 2;        // seconds between two readings that make it a seek
    const LATE = 20;       // a word said longer ago than this is let go
    const TURN = 5;        // a word gives way to the next after this; an open aside is read out first
    const SOON = 60;       // a picture is fetched this long before its word
    const RECALL = 60;     // pausing brings back a word from the last minute
    const events = ['timeupdate', 'seeked', 'play', 'pause', 'ended', 'emptied'];
    let list = [];
    let waiting = [];
    let showing = null;
    let latest = null;     // the last one shown and not sent away
    let left = 0;
    let shownAt = 0;
    let last = null;
    let beat = now();
    let recallTimer = null;
    let recalled = false;

    const usable = () => isCurrent() && !video.closest?.('.ad-showing, .ad-interrupting');

    function clear() {
        if (showing) view.hide();
        showing = null;
        waiting = [];
    }

    function show(aside) {
        const seconds = view.show(aside);
        // A view with no room for it says so, and the aside is let go.
        if (!seconds) return false;
        showing = latest = aside;
        recalled = false;
        left = seconds;
        shownAt = now();
        return true;
    }

    function recall() {
        recallTimer = null;
        if (showing || !latest || !video.paused || video.seeking || video.ended || !usable()) return;
        const ago = video.currentTime - latest.sec;
        if (ago > -1 && ago < RECALL) recalled = show(latest);
    }

    function tick(event) {
        const at = video.currentTime;
        // Nothing ticks while the video is paused, and that time is not reading time.
        const spent = event?.type === 'play' ? 0 : Math.min(1, now() - beat);
        beat = now();
        if (event?.type === 'emptied' || !usable()) {
            clear();
            last = null;
            return;
        }
        if (event?.type === 'pause') {
            clearTimeout(recallTimer);
            // Scrubbing pauses for a moment too.
            recallTimer = setTimeout(recall, 350);
        }
        if (event?.type === 'play') {
            clearTimeout(recallTimer);
            view.played();
            // Brought back by a pause, so it was read in the pause.
            if (recalled) left = Math.min(left, ASIDE_LINGER);
            recalled = false;
        }

        // Jumping around never sets off the ones skipped.
        if (last === null || at < last - 0.5 || at - last > JUMP * Math.max(1, video.playbackRate || 1)) {
            waiting = [];
            if (showing && (at < showing.sec - 1 || at > showing.sec + 10) && !view.held()) clear();
            last = at - 0.6;
        }
        for (const aside of list) {
            if (aside.sec > at && aside.sec < at + SOON) view.prepare(aside);
            if (aside.sec > last && aside.sec <= at && aside !== showing) waiting.push(aside);
        }
        last = at;
        view.settle();

        const held = video.paused || view.held();
        if (showing && !held) left -= spent;
        waiting = waiting.filter((aside) => at - aside.sec < LATE);
        const done = left <= 0 || (!view.reading() && now() - shownAt >= TURN);
        if (waiting.length && !video.paused && (!showing || (done && !view.held()))) {
            // One that had no room makes way for the next.
            while (waiting.length && !show(waiting.shift()));
        } else if (showing && left <= 0) {
            // The whole aside can fold to its word before it goes.
            const more = view.rest();
            if (more) left = more;
            else showing = null;
        }
    }

    for (const event of events) video.addEventListener(event, tick);

    return {
        setAsides(asides) {
            list = asides.filter((a) => Number.isFinite(a.sec)).sort((a, b) => a.sec - b.sec);
            const same = (one) => one && list.find((a) => a.term === one.term);
            // One being read stays put. One that turned out to be wrong goes.
            if (showing && !same(showing) && !view.held()) clear();
            waiting = waiting.map(same).filter(Boolean);
            latest = same(latest) || null;
        },
        linger(seconds) { left = Math.min(left, seconds); },
        extend(seconds) { left = Math.max(left, seconds); },
        dismiss() {
            showing = null;
            latest = null;
            view.hide();
        },
        clear,
        stop() {
            clearTimeout(recallTimer);
            for (const event of events) video.removeEventListener(event, tick);
            clear();
        }
    };
}

const ASIDE_EASE = 'cubic-bezier(.2,.8,.2,1)';
const asideCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Asides are model output, so they only ever go in as text.
function asideNode(tag, className, parent, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    if (tag === 'button') node.type = 'button';
    parent?.append(node);
    return node;
}

function asideRise(nodes, y = 5) {
    if (asideCalm()) return;
    nodes.forEach((node, i) => node.animate(
        [{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: 'none' }],
        { duration: 320, delay: 60 + i * 50, fill: 'backwards', easing: ASIDE_EASE }));
}

// --- Pictures ----------------------------------------------------------------
//
// Found and checked in the service worker (aside-pictures.js). One that comes up
// by itself is only drawn if it is already here: nothing changes size while it is
// being read. One that was asked for keeps its place until the picture is in.

const asideImages = new Map();     // address -> { ready, failed, loaded }

function loadAsidePicture(picture) {
    let entry = asideImages.get(picture.src);
    if (entry) return entry;
    const image = new Image();
    entry = { ready: false, failed: false };
    // Wikipedia is not told which page it is shown on.
    image.referrerPolicy = 'no-referrer';
    image.src = picture.src;
    entry.loaded = image.decode().then(() => { entry.ready = true; }, () => { entry.failed = true; });
    asideImages.set(picture.src, entry);
    return entry;
}

const usablePicture = (picture) => !!picture && !(asideCalm() && /\.gif$/i.test(picture.src));

// Draws the picture in `box`, before the text, and its source in `label`.
function drawAsidePicture({ box, before, label }, aside, { on, wait = false }) {
    box.querySelector('.yt-aside-picture')?.remove();
    label.querySelector('a')?.remove();
    box.classList.remove('yt-picture-wide', 'yt-picture-tall');
    const { picture } = aside;
    if (!on || !usablePicture(picture)) return;
    const entry = loadAsidePicture(picture);
    if (entry.failed || (!entry.ready && !wait)) return;

    const frame = asideNode('span', 'yt-aside-picture');
    const image = asideNode('img', '', frame);
    image.referrerPolicy = 'no-referrer';
    image.src = picture.src;
    image.alt = `Picture: ${aside.term}`;
    before.before(frame);
    const shape = picture.width > picture.height * 1.15 ? 'yt-picture-wide' : 'yt-picture-tall';
    box.classList.add(shape);
    const source = asideNode('a', '', label, 'Picture: Wikipedia');
    source.href = picture.page;
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    if (entry.ready) return;
    frame.classList.add('yt-loading');
    entry.loaded.then(() => {
        frame.classList.remove('yt-loading');
        if (!entry.failed || !frame.isConnected) return;
        frame.remove();
        source.remove();
        box.classList.remove(shape);
    });
}

// How often each was used on this page, to offer the other style once it looks
// like the wrong one. Not kept: a new page starts with a clean offer.
const asideHabits = { opened: 0, sentAway: 0, offers: 0 };

// --- On the video ------------------------------------------------------------

// What YouTube itself can put in the top right corner. Its own controls count
// even while they are faded out: they come back the moment the pointer moves,
// and the word must not slide away from under it. The videos and links of the
// end screen are the exception: they lie over the player from the first second,
// unseen, and only count once they show.
const ASIDE_OBSTACLES = '.ytp-cards-button, .ytp-cards-teaser, .ytp-chrome-top-buttons > .ytp-button, ' +
    '.caption-window, .ytp-ce-element-show, .ytp-paid-content-overlay';

function createVideoAsides({ player, video, prefs, clock, onStyle, onMet, onSettings }) {
    const stage = asideNode('div', 'yt-la-stage', player);
    const card = asideNode('div', 'yt-la-card', stage);
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', 'Aside');
    const word = asideNode('button', 'yt-la-word', card);
    const more = asideNode('div', 'yt-la-more', card);
    const say = asideNode('p', '', more);
    const foot = asideNode('div', 'yt-la-foot', more);
    const label = asideNode('small', '', foot, 'An aside from AI, not said in the video');
    const gear = asideNode('button', 'yt-la-set', foot, 'Settings');
    const offer = asideNode('button', 'yt-la-offer', more);
    const close = asideNode('button', 'yt-la-x', card, '×');
    close.setAttribute('aria-label', 'Close aside');

    let aside = null;
    let pinned = false;      // opened with a click: waits for the reader
    let resume = false;      // the click paused the video, so closing plays it
    let inside = false;      // the pointer came here on purpose
    let used = false;        // it has been, so the card stays where it was found
    let movedAt = 0;
    let hoverTimer = null;
    let morphing = null;
    let intro = false;

    const isOpen = () => card.classList.contains('open');
    const isUp = () => card.classList.contains('on');

    // From whatever size it is drawn at now to the size `change` gives it, so one
    // that is interrupted carries on from where it is.
    function morph(change, duration = 420) {
        const from = card.getBoundingClientRect();
        const radius = getComputedStyle(card).borderRadius;
        morphing?.cancel();
        morphing = null;
        change();
        if (asideCalm() || !isUp()) return card.classList.remove('folding');
        const to = card.getBoundingClientRect();
        const anim = morphing = card.animate([
            { width: `${from.width}px`, height: `${from.height}px`, borderRadius: radius },
            { width: `${to.width}px`, height: `${to.height}px`, borderRadius: getComputedStyle(card).borderRadius }
        ], { duration, easing: ASIDE_EASE });
        anim.onfinish = () => {
            if (morphing !== anim) return;
            morphing = null;
            card.classList.remove('folding');
        };
    }

    function drawOffer() {
        const flip = prefs().style === 'full' ? 'word' : 'full';
        const due = flip === 'full' ? asideHabits.opened >= 2 : asideHabits.sentAway >= 2;
        offer.hidden = !due || asideHabits.offers >= 4;
        offer.dataset.to = flip;
        offer.textContent = flip === 'full' ? 'Always show in full' : 'Show just the word';
    }

    function open() {
        clearTimeout(hoverTimer);
        hoverTimer = null;
        if (isOpen() || !isUp()) return;
        used = true;
        if (!intro) asideHabits.opened++;
        drawOffer();
        if (!offer.hidden) asideHabits.offers++;
        morph(() => {
            card.classList.remove('folding');
            card.classList.add('open');
            word.setAttribute('aria-expanded', 'true');
        });
        asideRise([say, foot, offer]);
        if (!asideCalm()) close.animate([{ opacity: 0 }, { opacity: 0, offset: .5 }, { opacity: 1 }], 420);
        clock().extend(asideReadSeconds(aside));
    }

    function pin() {
        if (!isUp()) return;
        open();
        if (pinned) return;
        pinned = true;
        if (!video.paused) {
            resume = true;
            video.pause();
        }
    }

    function sendAway() {
        asideHabits.sentAway++;
        const play = resume && video.paused;
        clock().dismiss();
        if (play) Promise.resolve(video.play()).catch(() => {});
    }

    // Under anything of YouTube's in this corner. False when that leaves no room.
    function findRoom() {
        const box = player.getBoundingClientRect();
        const gap = parseFloat(getComputedStyle(card).right) || 16;
        const width = Math.min(box.width - 2 * gap, isOpen() || prefs().style === 'full' ? more.offsetWidth || 340 : card.offsetWidth);
        const leftEdge = box.right - gap - width;
        let top = box.top + gap;
        const inTheWay = [...player.querySelectorAll(ASIDE_OBSTACLES)]
            .map((node) => node.getBoundingClientRect())
            .filter((r) => r.width && r.height && r.right > leftEdge)
            .sort((a, b) => a.top - b.top);
        for (const r of inTheWay) {
            if (r.top < top + card.offsetHeight + 8 && r.bottom + 8 > top) top = r.bottom + 8;
        }
        if (top - box.top > box.height * 0.45) return false;
        stage.style.setProperty('--la-top', `${Math.round(top - box.top)}px`);
        return true;
    }

    const held = () => pinned || (inside && performance.now() - movedAt < 20000) ||
        !!card.querySelector(':focus-visible');

    // Nothing pressed here may reach the player, which would pause or go full
    // screen. Moving over it doesn't call up the player's controls either.
    const mine = (e) => e.stopPropagation();
    for (const type of ['click', 'dblclick', 'mousedown', 'mouseup', 'mousemove', 'pointerdown', 'pointerup',
        'touchstart', 'touchend', 'contextmenu']) card.addEventListener(type, mine);
    // A press with the mouse leaves the keyboard with YouTube, so the space bar
    // still plays and pauses.
    card.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });

    card.addEventListener('pointermove', (e) => {
        // The word can come up under a pointer that is only resting there.
        if (e.pointerType === 'touch' || (!e.movementX && !e.movementY)) return;
        inside = used = true;
        movedAt = performance.now();
        // On its way somewhere else, the pointer is gone before this.
        if (!isOpen() && !hoverTimer) hoverTimer = setTimeout(open, 110);
    });
    card.addEventListener('pointerleave', () => {
        clearTimeout(hoverTimer);
        hoverTimer = null;
        const was = inside;
        inside = false;
        if (was && isOpen() && !pinned) clock().linger(ASIDE_LINGER);
    });
    card.addEventListener('focusin', () => { if (card.querySelector(':focus-visible')) open(); });
    card.addEventListener('focusout', (e) => {
        if (!card.contains(e.relatedTarget) && isOpen() && !pinned) clock().linger(ASIDE_LINGER);
    });
    card.addEventListener('click', (e) => {
        if (e.target.closest('button') && !e.target.closest('.yt-la-word')) return;
        // The second half of a double press is not a wish to close it.
        if (pinned && e.detail < 2 && e.target.closest('.yt-la-word')) return sendAway();
        // Selecting its text is not a press.
        if (!isOpen() || getSelection()?.isCollapsed !== false) pin();
    });
    card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
    });
    const onEscape = (e) => {
        if (e.key !== 'Escape' || !isUp() || !(pinned || card.contains(document.activeElement))) return;
        e.stopPropagation();
        sendAway();
    };
    document.addEventListener('keydown', onEscape, true);

    close.addEventListener('click', sendAway);
    gear.addEventListener('click', () => {
        video.pause();
        onSettings();
    });
    offer.addEventListener('click', () => {
        const to = offer.dataset.to;
        onStyle(to);
        asideHabits.opened = asideHabits.sentAway = asideHabits.offers = 0;
        offer.textContent = to === 'full' ? 'Asides now open in full. Undo' : 'Back to just the word. Undo';
        offer.dataset.to = to === 'full' ? 'word' : 'full';
    });

    function draw(next) {
        aside = next;
        word.textContent = next.term;
        say.textContent = next.explanation;
        drawAsidePicture({ box: more, before: say, label }, next, { on: prefs().pictures });
    }

    return {
        node: card,
        show(next) {
            const full = prefs().style === 'full';
            const wasUp = isUp();
            used = false;
            clearTimeout(hoverTimer);
            hoverTimer = null;
            // The first one ever opens itself, so that the word alone means
            // something from then on.
            intro = !full && !prefs().met;
            const opened = full || intro;
            const change = () => {
                draw(next);
                card.classList.remove('folding');
                card.classList.toggle('open', opened);
                word.setAttribute('aria-expanded', String(opened));
                drawOffer();
            };
            if (wasUp) {
                morph(change);
                asideRise([word, ...(opened ? [say, foot] : [])], 0);
            } else {
                change();
            }
            if (!findRoom()) {
                this.hide();
                return 0;
            }
            if (!wasUp && opened) asideRise([say, foot], 4);
            card.classList.add('on');
            if (intro) onMet();
            return opened ? asideReadSeconds(next) : ASIDE_WORD_SECONDS;
        },
        rest() {
            if (intro && isOpen()) {
                intro = false;
                morph(() => {
                    card.classList.remove('open');
                    card.classList.add('folding');
                    word.setAttribute('aria-expanded', 'false');
                });
                return 4;
            }
            this.hide();
            return 0;
        },
        hide() {
            clearTimeout(hoverTimer);
            hoverTimer = null;
            pinned = inside = false;
            resume = false;
            card.classList.remove('on');
            // A button that fades away must not keep the keyboard.
            if (card.contains(document.activeElement)) document.activeElement.blur();
        },
        played() {
            // Played on from the player itself: that is "done reading".
            pinned = resume = false;
            if (isUp()) clock().linger(isOpen() ? ASIDE_LINGER : 3);
        },
        settle() { if (isUp() && !used && !held()) findRoom(); },
        held,
        reading: isOpen,
        remove() {
            clearTimeout(hoverTimer);
            document.removeEventListener('keydown', onEscape, true);
            stage.remove();
        }
    };
}

// --- In the panel ------------------------------------------------------------

// Opens under the point that is playing, then leaves the list as it was. The word
// can be found again in its point: underlined, or in the line below its text
// (linkAsides in ui-builder.js).
function createPanelAsides({ panel, body, points, prefs, clock }) {
    let open = null;               // { aside, trail, note, say }
    let usedAt = -Infinity;
    const used = () => { usedAt = performance.now(); };
    const signs = ['wheel', 'touchmove', 'keydown', 'pointerdown'];
    for (const type of signs) body.addEventListener(type, used, { passive: true });

    const FLAT = { height: 0, paddingTop: 0, paddingBottom: 0, overflow: 'hidden' };

    function fold() {
        if (!open) return;
        const { trail } = open;
        open = null;
        if (asideCalm()) return trail.remove();
        trail.inert = true;
        trail.animate([
            { height: `${trail.offsetHeight}px`, overflow: 'hidden', opacity: 1 },
            { opacity: 0, offset: .55 },
            { ...FLAT, opacity: 0 }
        ], { duration: 420, easing: ASIDE_EASE, fill: 'forwards' }).onfinish = () => trail.remove();
    }

    function unfold(aside, row) {
        const text = row.nextElementSibling;
        const trail = asideNode('div', 'yt-la-trail');
        const note = asideNode('div', 'yt-term-note', trail);
        note.setAttribute('role', 'note');
        asideNode('b', '', note, aside.term);
        const say = asideNode('span', '', note, aside.explanation);
        const label = asideNode('small', '', note, 'An aside from AI, not said in the video');
        const close = asideNode('button', 'yt-term-close', note, '×');
        close.setAttribute('aria-label', 'Close aside');
        close.addEventListener('click', () => clock().dismiss());
        note.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            clock().dismiss();
        });
        drawAsidePicture({ box: note, before: say, label }, aside, { on: prefs().pictures });
        (text?.classList.contains('yt-accordion-content') ? text : row).after(trail);
        open = { aside, trail, note, say };
        if (asideCalm()) return;
        trail.animate([FLAT, { height: `${trail.offsetHeight}px`, overflow: 'hidden' }], { duration: 420, easing: ASIDE_EASE });
        asideRise([...note.children]);
    }

    const rowFor = (sec) => points.reduce((row, p) => (p.sec <= sec + 0.35 ? p.el : row), points[0]?.el);

    const inView = (node) => {
        const a = node.getBoundingClientRect();
        const b = body.getBoundingClientRect();
        // The section name stays at the top, and the marker for the point playing
        // can sit at the foot.
        return a.top >= b.top + 36 && a.bottom <= b.bottom - 12;
    };
    // Reading another part of the list. It is not scrolled away from under them.
    const busy = (row) => !inView(row) && (body.matches(':hover') || performance.now() - usedAt < 8000 ||
        !!body.querySelector('.yt-row-open:not(.yt-now)'));

    return {
        // Can the point this belongs to be read right now?
        canShow(aside) {
            if (document.fullscreenElement || body.classList.contains('collapsed')) return false;
            const box = panel.getBoundingClientRect();
            const seen = Math.min(box.bottom, innerHeight) - Math.max(box.top, 0);
            if (!box.width || box.right <= 0 || seen < Math.min(220, box.height * 0.6)) return false;
            const row = rowFor(aside.sec);
            // The list is away while the takeaways are being read.
            return !!row && row.getClientRects().length > 0 && !busy(row);
        },
        show(aside) {
            fold();
            const row = rowFor(aside.sec);
            if (!row || !row.getClientRects().length || busy(row) || body.classList.contains('collapsed')) return 0;
            // Already open where the word is underlined.
            if (row.nextElementSibling?.querySelector('.yt-term-note b')?.textContent === aside.term) return 0;
            unfold(aside, row);
            if (!inView(row) || !inView(open.note)) {
                const top = row.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop;
                body.scrollTo({ top: Math.max(0, top - 64), behavior: asideCalm() ? 'auto' : 'smooth' });
            }
            return asideReadSeconds(aside);
        },
        rest() { fold(); return 0; },
        hide: fold,
        played() {},
        settle() {},
        held: () => !!open && open.note.matches(':hover, :focus-within'),
        reading: () => !!open,
        // The checked asides have arrived: correct the one being read. The clock
        // takes down one that was dropped.
        sync(asides) {
            const now = open && asides.find((a) => a.term === open.aside.term);
            if (now && open.say.textContent !== now.explanation) open.say.textContent = now.explanation;
        },
        remove() {
            for (const type of signs) body.removeEventListener(type, used);
            open?.trail.remove();
            open = null;
        }
    };
}

// --- Both, and which one -----------------------------------------------------

// `prefs` is { place, style, met, pictures }: 'adaptive' | 'video' | 'panel' |
// 'off', and 'word' | 'full'. `points` is the rendered list, as {sec, el}.
function mountLiveAsides({ panel, body, points, prefs, isCurrent, onStyle, onMet, onSettings }) {
    let settings = prefs;
    let asides = [];
    let video = null;
    let clock = null;
    let onVideo = null;
    let inPanel = null;
    let at = null;
    let current = null;
    let moveTimer = null;

    const placeFor = (aside) => {
        if (settings.place === 'video') return onVideo;
        if (settings.place === 'panel') return inPanel;
        return inPanel.canShow(aside) ? inPanel : onVideo;
    };

    const view = {
        show(aside) {
            const next = placeFor(aside);
            if (at && at !== next) at.hide();
            at = next;
            current = aside;
            return at.show(aside);
        },
        rest() {
            const more = at.rest();
            if (!more) current = null;
            return more;
        },
        hide() { at?.hide(); current = null; },
        played() { at?.played(); },
        settle() {
            at?.settle();
            // Theater view comes and goes without an event of its own.
            if (!moveTimer && outOfPlace()) queueMove();
        },
        held: () => !!at?.held(),
        reading: () => !!at?.reading(),
        prepare(aside) { if (settings.pictures && usablePicture(aside.picture)) loadAsidePicture(aside.picture); }
    };

    const outOfPlace = () => !!current && settings.place === 'adaptive' && !at.held() && placeFor(current) !== at;

    // An aside is only ever in one place. If the panel comes or goes while it is
    // up it moves along, unless it is being read where it is.
    function move() {
        moveTimer = null;
        if (!outOfPlace()) return;
        const seconds = view.show(current);
        if (seconds) clock.extend(seconds);
    }
    const queueMove = () => {
        clearTimeout(moveTimer);
        moveTimer = setTimeout(move, 200);
    };
    const places = [[document, 'fullscreenchange'], [window, 'scroll'], [window, 'resize'], [panel, 'click']];

    function start() {
        if (clock || !video || settings.place === 'off') return;
        const player = video.closest('#movie_player') || video.parentElement;
        const shared = { video, prefs: () => settings, clock: () => clock, onStyle, onMet, onSettings };
        onVideo = createVideoAsides({ player, ...shared });
        inPanel = createPanelAsides({ panel, body, points, ...shared });
        clock = createAsideClock({ video, view, isCurrent });
        clock.setAsides(asides);
        for (const [target, type] of places) target.addEventListener(type, queueMove, { passive: true });
    }

    function stop() {
        if (!clock) return;
        clearTimeout(moveTimer);
        for (const [target, type] of places) target.removeEventListener(type, queueMove);
        clock.stop();
        onVideo.remove();
        inPanel.remove();
        clock = onVideo = inPanel = at = current = null;
    }

    return {
        follow(element) {
            if (video === element) return;
            stop();
            video = element;
            start();
        },
        setAsides(next) {
            asides = next;
            clock?.setAsides(next);
            inPanel?.sync(next);
        },
        setPrefs(next) {
            const placed = next.place !== settings.place;
            settings = next;
            if (!placed) return;
            stop();
            start();
        },
        destroy: stop
    };
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { createAsideClock, asideReadSeconds, ASIDE_OBSTACLES };
}
