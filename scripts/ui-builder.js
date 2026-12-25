// scripts/ui-builder.js

// Player height tracking
let _resizeHandler = null;
let _resizeTimer = null;
let _lastAppliedHeight = 0;
const ACCORDION_OFFSET = 50;

// Summary cache: stores generated summaries keyed by video ID
const _summaryCache = {};

// Track the currently expanded timestamp accordion
let _expandedAccordion = null;
let _expandedAccordionBtn = null;

// Cached DOM references for performance (invalidated when panel rebuilds)
let _cachedPanel = null;
let _cachedPanelBody = null;

function _getPanel() {
    if (_cachedPanel && document.contains(_cachedPanel)) {
        return _cachedPanel;
    }
    _cachedPanel = document.querySelector('.yt-timestamps-panel');
    return _cachedPanel;
}

function _getPanelBody() {
    if (_cachedPanelBody && document.contains(_cachedPanelBody)) {
        return _cachedPanelBody;
    }
    _cachedPanelBody = document.querySelector('.yt-accordion-body');
    return _cachedPanelBody;
}

function _invalidateCache() {
    _cachedPanel = null;
    _cachedPanelBody = null;
}

// --- Panel preferences -------------------------------------------------------
//
// This file runs in YouTube's page as a content script, so it holds no
// credentials and reads no settings: chrome.storage.local is closed to page
// contexts (see the service worker's setAccessLevel call) precisely because it
// holds every provider API key. What the panel needs is four display
// preferences and one boolean saying whether generation is possible at all, and
// it asks the background for exactly that.
//
// The last answer is kept here so the synchronous render paths have something
// to draw with before the round trip resolves.
const PANEL_PREF_DEFAULTS = {
    summaryLength: 'standard',
    theme: 'system',
    skin: 'quiet',
    pen: 'video',
    asidePlace: 'adaptive',
    asideStyle: 'word',
    asideMet: true,
    asidePictures: true,
    providerReady: false
};
let _panelPrefs = { ...PANEL_PREF_DEFAULTS };

// Ask the background for the current preferences. The callback runs with the
// last known values if the message fails (the extension reloading mid-session),
// so a render is never blocked on it.
function readPanelPrefs(callback) {
    try {
        chrome.runtime.sendMessage({ action: 'GET_PANEL_PREFS' }, (res) => {
            if (!chrome.runtime.lastError && res) {
                _panelPrefs = { ...PANEL_PREF_DEFAULTS, ...res };
            }
            if (callback) callback(_panelPrefs);
        });
    } catch {
        if (callback) callback(_panelPrefs);
    }
}

// Persist one of the preferences the panel owns (the Detail level it last
// generated with, how live asides open, and whether one has been seen). The
// background re-checks the name and the value; nothing else can be written from
// here.
function writePanelPref(name, value) {
    _panelPrefs = { ..._panelPrefs, [name]: value };
    try {
        chrome.runtime.sendMessage({ action: 'SET_PANEL_PREF', name, value }, () => {
            void chrome.runtime.lastError;   // fire and forget
        });
    } catch { /* The panel keeps the in-memory value either way. */ }
}

// A settings change elsewhere (the options page, another tab) arrives as a
// PREFS_CHANGED broadcast, which is what the panel's own storage.onChanged
// listener used to do before the store was closed to page contexts.
function applyPanelPrefs(prefs) {
    if (!prefs) return;
    const previous = _panelPrefs;
    _panelPrefs = { ...PANEL_PREF_DEFAULTS, ...prefs };
    if (_panelPrefs.theme !== previous.theme) setPanelThemePref(_panelPrefs.theme);
    if (_panelPrefs.skin !== previous.skin || _panelPrefs.pen !== previous.pen) setPanelSkinPref(_panelPrefs.skin);
    _liveAsides?.setPrefs(asidePrefs());
    // An AI connected in another tab flips this panel on its own.
    if (_panelPrefs.providerReady !== previous.providerReady) refreshGenerateButtonMode();
}

// --- Panel theme (light/dark) ---------------------------------------------
// The panel ships a dark skin by default and adds a `yt-theme-light` class to
// the container when the resolved theme is light. Resolution: an explicit
// 'light'/'dark' override wins; 'system' (default) follows YouTube's own theme,
// which YouTube signals via the `dark` attribute on <html>.
let _themePref = PANEL_PREF_DEFAULTS.theme;
let _ytThemeObserver = null;

function getYouTubeTheme() {
    return document.documentElement.hasAttribute('dark') ? 'dark' : 'light';
}

function applyPanelTheme(pref, containerEl) {
    const container = containerEl || document.querySelector('.yt-timestamps-container');
    if (!container) return;
    const mode = (pref === 'light' || pref === 'dark') ? pref : getYouTubeTheme();
    container.classList.toggle('yt-theme-light', mode === 'light');
}

// Update the stored preference and re-apply (called when the override changes).
function setPanelThemePref(pref) {
    _themePref = pref || 'system';
    applyPanelTheme(_themePref);
}

// --- Panel theme: which look -----------------------------------------------
// Every look is the same panel, drawn by styles/skin-quiet.css. 'quiet' is
// Refined, that stylesheet on its own; the others add a `data-look` that
// styles/themes.css gives its own colors and finish. Nothing but CSS differs
// between them, so a change of look never rebuilds the panel.
const PANEL_LOOKS = ['glow', 'ink', 'studio', 'cards', 'marker'];
let _skinPref = PANEL_PREF_DEFAULTS.skin;

function applyPanelSkin(pref, containerEl) {
    const container = containerEl || document.querySelector('.yt-timestamps-container');
    if (!container) return;
    container.classList.add('yt-skin-quiet');
    if (PANEL_LOOKS.includes(pref)) container.dataset.look = pref;
    else delete container.dataset.look;
    // Glow takes its color from the video's own picture.
    if (pref === 'glow') applyVideoColor(container, getCurrentVideoId());
    // Marker picks up the pen nearest to it, unless one was chosen in settings.
    if (pref === 'marker') applyMarkerPen(container, _panelPrefs.pen, getCurrentVideoId());
}

// Update the stored preference and re-apply (called when the override changes).
function setPanelSkinPref(pref) {
    _skinPref = pref || PANEL_PREF_DEFAULTS.skin;
    applyPanelSkin(_skinPref);
}

// Reading the preferences costs a round trip to the background, and nothing
// about that is fast enough for a first paint. The panel used to mount with the
// module defaults, then correct itself once the answer arrived — which is the
// visible swap of looks on every page load and reload. So the read is
// started the moment this script runs, long before YouTube's sidebar exists to
// mount into, and the first mount waits on it (see injectSidebar).
//
// The wait is bounded: a service worker that is slow to wake, or gone entirely,
// must cost the panel a late paint rather than no panel at all.
const PREFS_PRIME_TIMEOUT_MS = 1000;
let _prefsPrimed = false;
let _primePromise = null;

function primePanelPrefs() {
    if (!_primePromise) {
        _primePromise = new Promise((resolve) => {
            readPanelPrefs((prefs) => {
                _themePref = prefs.theme;
                _skinPref = prefs.skin;
                _prefsPrimed = true;
                resolve(prefs);
            });
        });
    }
    return _primePromise;
}

// Kick it off at load. Everything below reads the answer synchronously.
primePanelPrefs();

// Follow live YouTube theme toggles while the override is on 'system'.
function ensureYtThemeObserver() {
    if (_ytThemeObserver) return;
    _ytThemeObserver = new MutationObserver(() => {
        if (_themePref === 'system') applyPanelTheme('system');
    });
    _ytThemeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['dark']
    });
}

function getCurrentVideoId() {
    return new URLSearchParams(window.location.search).get('v');
}

// A watch page can also contain silent preview players.
function summaryVideo() {
    return document.querySelector('#movie_player video.html5-main-video') ||
        document.querySelector('#movie_player video') || document.querySelector('video');
}

// Entries keep the request metadata that produced them (video, detail level,
// model), so a restore renders the summary the way it was generated instead of
// re-reading whatever the global settings happen to say now.
function cacheSummary(videoId, summaryText, meta) {
    if (videoId && summaryText) {
        _summaryCache[videoId] = { text: summaryText, meta: meta || null };
    }
}

function getCachedSummary(videoId) {
    return videoId ? _summaryCache[videoId] || null : null;
}

function clearSummaryCache(videoId) {
    if (videoId) {
        delete _summaryCache[videoId];
        stopTakeaways(videoId);
    }
}

function findVideoPlayer() {
    // Try specific YouTube player selectors, fall back to the <video> element
    const selectors = [
        '#movie_player',
        '#player .html5-video-container',
        'ytd-player',
        '.html5-video-player',
        '#player'
    ];
    for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el && el.getBoundingClientRect().height > 0) return el;
    }
    // Last resort: the <video> element itself
    const video = document.querySelector('video');
    if (video && video.getBoundingClientRect().height > 0) return video;
    return null;
}

function applyPlayerHeight() {
    const player = findVideoPlayer();
    const panel = _getPanel();
    if (!panel) return;

    const header = panel.querySelector('.yt-timestamps-panel-header');
    const headerH = header ? header.offsetHeight : 45;
    // The tabs are inside the panel's height, not on top of it.
    const tabsH = panel.querySelector('.yt-tk-tabs')?.offsetHeight || 0;

    measureDockAnchor(panel);

    if (!player) {
        const fallback = 550;
        if (_lastAppliedHeight === fallback) return;
        _lastAppliedHeight = fallback;
        panel.style.maxHeight = `${fallback}px`;
        const body = _getPanelBody();
        if (body) body.style.maxHeight = `${500 - tabsH}px`;
        return;
    }

    const playerH = player.getBoundingClientRect().height;
    if (playerH <= 0) {
        const fallback = 550;
        if (_lastAppliedHeight === fallback) return;
        _lastAppliedHeight = fallback;
        panel.style.maxHeight = `${fallback}px`;
        const body = _getPanelBody();
        if (body) body.style.maxHeight = `${500 - tabsH}px`;
        return;
    }

    // Cap the accordion height based on the player height so it doesn't run off-screen
    const accordionMaxH = playerH + ACCORDION_OFFSET;

    if (_lastAppliedHeight === accordionMaxH) return;
    _lastAppliedHeight = accordionMaxH;

    panel.style.maxHeight = `${headerH + accordionMaxH}px`;
    const body = _getPanelBody();
    if (body) body.style.maxHeight = `${accordionMaxH - tabsH}px`;
}

// Where the docked playback marker hangs from when the point playing now is
// above the fold: under the header, never over it, and with no seam between the
// two.
//
// Measured off rectangles rather than `offsetHeight`, which is rounded to a
// whole pixel. A header that really stands 45.6px tall reports 46, the dock
// hangs a fraction of a pixel too low, and that fraction is a hairline of the
// list showing through the gap — the exact seam the scrim exists to close.
// `top` resolves against the panel's padding box, so its border comes off.
function measureDockAnchor(panel) {
    if (!panel) return;
    const body = panel.querySelector('.yt-accordion-body');
    if (!body) return;

    const panelRect = panel.getBoundingClientRect();
    if (panelRect.height <= 0) return;      // hidden panel: nothing to measure

    const borderTop = parseFloat(getComputedStyle(panel).borderTopWidth) || 0;
    const top = body.getBoundingClientRect().top - panelRect.top - borderTop;
    panel.style.setProperty('--yt-dock-top', `${Math.max(0, top)}px`);
}

// The header's height is not fixed: a web font landing late, a narrow sidebar
// wrapping the title, or a theme change all move it, and only some of those
// come with a window resize to re-measure on.
function observeHeaderHeight(panel) {
    disconnectHeaderObserver();
    if (typeof ResizeObserver !== 'function' || !panel) return;
    const header = panel.querySelector('.yt-timestamps-panel-header');
    if (!header) return;
    _headerObserver = new ResizeObserver(() => measureDockAnchor(panel));
    // The border box, not the default content box: what the dock hangs from is
    // the header's outer edge, and padding or a border can move that on its own.
    _headerObserver.observe(header, { box: 'border-box' });
}

function disconnectHeaderObserver() {
    if (_headerObserver) {
        _headerObserver.disconnect();
        _headerObserver = null;
    }
}

function observePlayerResize() {
    disconnectPlayerObserver();
    _resizeHandler = () => {
        clearTimeout(_resizeTimer);
        _resizeTimer = setTimeout(() => {
            const player = findVideoPlayer();
            applyPlayerHeight();
            // The panel just changed height, so a row that was on screen may not
            // be any more — and the dock hangs off the header we just remeasured.
            syncPlaybackDock();
        }, 100);
    };
    window.addEventListener('resize', _resizeHandler);
}

function disconnectPlayerObserver() {
    if (_resizeHandler) {
        window.removeEventListener('resize', _resizeHandler);
        _resizeHandler = null;
    }
    if (_resizeTimer) {
        clearTimeout(_resizeTimer);
        _resizeTimer = null;
    }
    _lastAppliedHeight = 0;
}

// --- Current playback indicator ----------------------------------------------
//
// Two halves of one feature, and they answer different questions. The row state
// answers "which point am I in" while that point is on screen. The docked marker
// answers "where did it go" when it isn't — and it *offers* the scroll rather
// than performing one. The list never moves unless the user asks it to.
//
// The player's own `timeupdate` drives everything. It fires roughly four times a
// second, which is ample for chapter granularity and for a hairline crossing a
// point that lasts minutes, so nothing here polls or runs a frame loop. The one
// rAF in the file coalesces scroll events for the dock.

// Points sorted by time rather than by DOM order: a model can return its
// timestamps out of sequence, and "the last point at or before the playhead"
// should still resolve correctly when it does.
let _pbPoints = null;
let _pbVideo = null;
let _pbScroll = null;        // the panel's scroll container (.yt-accordion-body)
let _pbDock = null;
let _pbDockTime = null;
let _pbDockTitle = null;
let _pbDockArrow = null;
let _pbActive = null;        // the row element currently marked "now"
let _pbDocked = false;       // is the dock showing? (one half of the hysteresis)
let _pbDir = 'up';           // which edge the active row went out by
let _pbScrollRaf = 0;
let _pbOnTime = null;
let _pbOnScroll = null;
let _pbAttachTimer = null;
let _pbLastTime = null;      // to tell playback drift from a seek
let _headerObserver = null;
let _shortVersion = null;
let _liveAsides = null;

// A row becomes current the moment the playhead reaches it. Seeking is not
// frame-exact — setting currentTime lands on the nearest keyframe, which can be
// a shade early — so a click on a row marks that row rather than the one before.
const PB_SEEK_TOLERANCE = 0.35;

// The dock appears once the active row is fully outside the scroll viewport and
// only goes away once the row is back inside by this much. The gap between the
// two tests is a dead zone; without it the dock flickers as a row grazes an edge.
const PB_DOCK_DEADZONE = 28;

const PB_VIDEO_EVENTS = ['timeupdate', 'seeked', 'play', 'pause'];

// `timeupdate` arrives about every 250ms, so the progress hairline would step
// four times a second if it were painted straight from it. Instead each update
// sets the new width and CSS carries it there linearly over slightly longer than
// one tick (see --yt-progress-ease), which arrives before the step ends and
// keeps the hairline continuously in motion. The lag that buys is a fraction of
// a second across a point that lasts minutes.
//
// That only holds while time moves at playback speed. A jump this size or larger
// is a seek, and a seek should land rather than glide.
const PB_SEEK_JUMP = 1.5;

// Write a progress width, suppressing the easing when the value is discontinuous
// — a seek, or a point that has only just become current.
function setProgressWidth(el, pct, instant) {
    if (!el) return;
    if (instant) {
        el.classList.add('yt-progress-jump');
        el.style.setProperty('--yt-now-progress', pct);
        void el.offsetWidth;                 // commit the width with no transition
        el.classList.remove('yt-progress-jump');
        return;
    }
    el.style.setProperty('--yt-now-progress', pct);
}

function prefersReducedMotion() {
    return typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Seek to the point playing now. Delegates to the row's own click handler so the
// seek and its confirmation pulse have exactly one implementation.
function seekToActivePoint() {
    if (_pbActive) _pbActive.click();
}

// Scroll the list to the point playing now — the only scroll this feature ever
// performs, and only because the dock was clicked.
function scrollToActivePoint() {
    if (!_pbActive || !_pbScroll) return;
    const rowRect = _pbActive.getBoundingClientRect();
    const boxRect = _pbScroll.getBoundingClientRect();
    const centred = Math.max(0, (_pbScroll.clientHeight - rowRect.height) / 2);
    const top = _pbScroll.scrollTop + (rowRect.top - boxRect.top) - centred;
    _pbScroll.scrollTo({
        top: Math.max(0, top),
        behavior: prefersReducedMotion() ? 'auto' : 'smooth'
    });
}

function buildPlaybackDock(panel) {
    // Two layers. The outer rail spans the panel's full width and carries the
    // blurred scrim that covers the gap between the card and the panel edge —
    // without it, list rows scroll visibly through that slit. The card inside is
    // the only part that takes clicks, because the rail's fade region sits over
    // rows the user can still see and reach.
    const dock = document.createElement('div');
    dock.className = 'yt-now-dock';

    const card = document.createElement('div');
    card.className = 'yt-now-dock-card';

    // Two verbs, so two real buttons side by side rather than one nested in the
    // other: seek the video, or scroll the list to where the video already is.
    const seek = document.createElement('button');
    seek.type = 'button';
    seek.className = 'yt-now-dock-seek';
    seek.title = 'Jump the video to this point';

    const glyph = document.createElement('span');
    glyph.className = 'yt-now-dock-glyph';
    glyph.setAttribute('aria-hidden', 'true');
    _pbDockTime = document.createElement('span');
    _pbDockTime.className = 'yt-now-dock-time';
    seek.appendChild(glyph);
    seek.appendChild(_pbDockTime);

    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'yt-now-dock-jump';
    jump.title = 'Scroll the list to the point playing now';

    _pbDockTitle = document.createElement('span');
    _pbDockTitle.className = 'yt-now-dock-title';
    // Polite, and on the title alone. A screen reader should hear the chapter
    // change once it happens, not have every change cut off the sentence before
    // it. While the dock is hidden it is `visibility: hidden`, so nothing is
    // announced for a point the user can already see.
    _pbDockTitle.setAttribute('aria-live', 'polite');

    _pbDockArrow = document.createElement('span');
    _pbDockArrow.className = 'yt-now-dock-arrow';
    _pbDockArrow.setAttribute('aria-hidden', 'true');
    _pbDockArrow.textContent = '↑';

    jump.appendChild(_pbDockTitle);
    jump.appendChild(_pbDockArrow);

    const fill = document.createElement('span');
    fill.className = 'yt-now-dock-fill';
    fill.setAttribute('aria-hidden', 'true');

    card.appendChild(seek);
    card.appendChild(jump);
    card.appendChild(fill);
    dock.appendChild(card);

    seek.addEventListener('click', seekToActivePoint);
    jump.addEventListener('click', scrollToActivePoint);

    panel.appendChild(dock);
    return dock;
}

// Show the dock only while the current point is off screen, and remember which
// edge it left by so the arrow points the right way.
function syncPlaybackDock() {
    if (!_pbDock || !_pbScroll) return;

    if (!_pbActive || _pbScroll.classList.contains('collapsed')) {
        setDockVisible(false);
        return;
    }

    const rowRect = _pbActive.getBoundingClientRect();
    const boxRect = _pbScroll.getBoundingClientRect();
    if (boxRect.height <= 0) {
        setDockVisible(false);
        return;
    }

    const above = rowRect.bottom <= boxRect.top + 2;
    const below = rowRect.top >= boxRect.bottom - 2;
    const wellInside = rowRect.bottom > boxRect.top + PB_DOCK_DEADZONE
        && rowRect.top < boxRect.bottom - PB_DOCK_DEADZONE;

    // Inside the dead zone neither test fires, so whichever state we are in
    // holds — and the arrow keeps pointing the way the row actually went.
    if (above) _pbDir = 'up';
    else if (below) _pbDir = 'down';

    const show = _pbDocked ? !wellInside : (above || below);
    if (show) {
        _pbDock.classList.toggle('yt-dock-below', _pbDir === 'down');
        _pbDockArrow.textContent = _pbDir === 'down' ? '↓' : '↑';
    }
    setDockVisible(show);
}

function setDockVisible(on) {
    if (_pbDocked === on) return;
    _pbDocked = on;
    _pbDock.classList.toggle('yt-dock-on', on);
}

function queueDockSync() {
    if (_pbScrollRaf) return;
    _pbScrollRaf = requestAnimationFrame(() => {
        _pbScrollRaf = 0;
        syncPlaybackDock();
    });
}

function updatePlaybackIndicator() {
    if (!_pbPoints || !_pbVideo) return;

    const now = _pbVideo.currentTime;

    // Playback drift, or a jump? Comparing against the last reading catches a
    // scrub as well as a seek, without either needing its own event.
    const jumped = _pbLastTime === null || Math.abs(now - _pbLastTime) > PB_SEEK_JUMP;
    _pbLastTime = now;

    // The last point at or before the playhead.
    let idx = -1;
    for (let i = 0; i < _pbPoints.length; i++) {
        if (_pbPoints[i].sec <= now + PB_SEEK_TOLERANCE) idx = i;
        else break;
    }

    const active = idx >= 0 ? _pbPoints[idx] : null;
    // Before the first point — a summary whose first timestamp is not 0:00 —
    // nothing is current, and nothing is marked.
    const activeSec = active ? active.sec : Number.NEGATIVE_INFINITY;
    const changed = (active ? active.el : null) !== _pbActive;

    if (changed) {
        for (const point of _pbPoints) {
            const isNow = point === active;
            point.el.classList.toggle('yt-now', isNow);
            point.el.classList.toggle('yt-past', !isNow && point.sec < activeSec);
            if (isNow) point.el.setAttribute('aria-current', 'true');
            else point.el.removeAttribute('aria-current');
        }
        _pbActive = active ? active.el : null;

        if (active && _pbDockTime && _pbDockTitle) {
            // Both come from model output, so both are set as text.
            const timeEl = active.el.querySelector('.yt-time-text');
            const titleEl = active.el.querySelector('.yt-title');
            _pbDockTime.textContent = timeEl ? timeEl.textContent : '';
            _pbDockTitle.textContent = titleEl ? titleEl.textContent : '';
        }
    }

    // How far through the current point the playhead is, so a nine-minute
    // chapter doesn't look identical at 0:10 and 8:50. A live stream has no
    // finite duration to measure the last point against; there the fill stays
    // empty rather than guessing.
    if (active) {
        const next = idx + 1 < _pbPoints.length ? _pbPoints[idx + 1].sec : _pbVideo.duration;
        let progress = 0;
        if (isFinite(next) && next > active.sec) {
            progress = Math.max(0, Math.min(1, (now - active.sec) / (next - active.sec)));
        }
        const pct = `${(progress * 100).toFixed(2)}%`;
        // A row that has only just become current starts from whatever width it
        // was left at, so that first write lands rather than sliding.
        const instant = jumped || changed;
        setProgressWidth(active.el, pct, instant);
        setProgressWidth(_pbDock, pct, instant);
    }

    syncPlaybackDock();
}

function attachPlaybackVideo(attempt) {
    // Same lookup the row's seek handler uses. If the two ever disagreed, the
    // indicator would follow one element while clicks moved another.
    const video = summaryVideo();
    if (!video) {
        // YouTube swaps the media element around navigation and the miniplayer.
        // Wait a few beats, then leave the panel as it is — an unmarked list is
        // the pre-feature panel, which is a fine thing to fall back to.
        if (attempt >= 8) return;
        _pbAttachTimer = setTimeout(() => attachPlaybackVideo(attempt + 1), 400);
        return;
    }

    _pbVideo = video;
    _pbOnTime = () => updatePlaybackIndicator();
    for (const evt of PB_VIDEO_EVENTS) video.addEventListener(evt, _pbOnTime);
    updatePlaybackIndicator();
    _liveAsides?.follow(video);
}

function startPlaybackTracking(points, panel, scrollContainer) {
    stopPlaybackTracking();
    if (!points || points.length === 0 || !panel || !scrollContainer) return;

    _pbPoints = points.slice().sort((a, b) => a.sec - b.sec);
    _pbScroll = scrollContainer;
    _pbDock = buildPlaybackDock(panel);

    _pbOnScroll = queueDockSync;
    _pbScroll.addEventListener('scroll', _pbOnScroll, { passive: true });
    observeHeaderHeight(panel);

    attachPlaybackVideo(0);
}

function stopPlaybackTracking() {
    // Every path that clears the panel comes through here first.
    endLiveView();
    _shortVersion?.destroy();
    _shortVersion = null;
    _liveAsides?.destroy();
    _liveAsides = null;
    _takeawaysView?.destroy();
    _takeawaysView = null;
    if (_pbAttachTimer) {
        clearTimeout(_pbAttachTimer);
        _pbAttachTimer = null;
    }
    if (_pbScrollRaf) {
        cancelAnimationFrame(_pbScrollRaf);
        _pbScrollRaf = 0;
    }
    if (_pbVideo && _pbOnTime) {
        for (const evt of PB_VIDEO_EVENTS) _pbVideo.removeEventListener(evt, _pbOnTime);
    }
    if (_pbScroll && _pbOnScroll) {
        _pbScroll.removeEventListener('scroll', _pbOnScroll);
    }
    if (_pbDock) _pbDock.remove();
    disconnectHeaderObserver();

    _pbPoints = null;
    _pbVideo = null;
    _pbScroll = null;
    _pbDock = null;
    _pbDockTime = null;
    _pbDockTitle = null;
    _pbDockArrow = null;
    _pbActive = null;
    _pbOnTime = null;
    _pbOnScroll = null;
    _pbDocked = false;
    _pbDir = 'up';
    _pbLastTime = null;
}

// The "Detail" presets, ordered from least to most detail. `value` is what we
// send to the backend and persist as the sticky default (SUMMARY_LENGTH); `label`
// is shown to the user; `help` is the longer explanation revealed by the "?" icon.
// Standard is the out-of-the-box default; after that, SUMMARY_LENGTH holds
// whatever level the user last *generated* with, and that becomes the default.
const DETAIL_OPTIONS = [
    { value: 'brief', label: 'Brief', short: 'Only the major sections, for a quick skim.', help: 'A high-level skim: only the major sections and clear topic shifts, one short line each. Best for a quick sense of what a video covers.' },
    { value: 'standard', label: 'Standard', short: 'Balanced coverage. The best default.', help: 'A balanced overview: roughly one point every few minutes, each captured in a sentence or two. The best default for most videos.' },
    { value: 'detailed', label: 'In-depth', short: 'Every topic, with concrete specifics.', help: 'A thorough breakdown: every distinct topic with concrete specifics like names, numbers, and examples, so you rarely need to watch the video.' }
];
const DETAIL_DEFAULT_INDEX = 1;

// The level the panel should open on: whatever the user last generated with,
// falling back to Standard. Reads the in-memory preferences, which the mount
// has already waited for (see primePanelPrefs) — asking the background here
// instead is what used to make the chip render "Standard" and then correct
// itself to the real level a moment later.
function storedDetailIndex() {
    const stored = DETAIL_OPTIONS.findIndex((o) => o.value === _panelPrefs.summaryLength);
    return stored === -1 ? DETAIL_DEFAULT_INDEX : stored;
}

// The level currently selected in the empty-state chip. Moving the slider updates
// this in memory only; it's not persisted as the default until the user actually
// generates (see runAnalysis), so abandoned fiddling doesn't change the default.
let _pendingDetail = DETAIL_OPTIONS[DETAIL_DEFAULT_INDEX].value;

// --- The density field ---------------------------------------
//
// Slot count in the field. Fixed on purpose: the field's job is to show the three
// levels to scale against each other, and the readout above it carries the
// absolute count. A field that drew one bar per point would be unreadable on a
// three-hour podcast, and would promise an exactness the estimate doesn't have.
const DETAIL_FIELD_SLOTS = 42;

// Bar heights, as a fraction of the field's height. A flat comb reads as a
// progress bar; uneven heights read as sampled material. Deterministic, so the
// field doesn't reshuffle itself every time it renders.
const DETAIL_BAR_HEIGHTS = Array.from(
    { length: DETAIL_FIELD_SLOTS },
    (_, i) => 0.5 + Math.abs(Math.sin(i * 12.9898 + 3.7)) * 0.5
);

// Relative densities for the case where the background can't be reached, as a
// fraction of the densest level. Shaped like the rate model in constants.js
// without copying its point counts here, where they would quietly drift.
const DETAIL_FALLBACK_SHAPE = [0.22, 0.5, 1];

// What each level would produce for this video, cached per duration. Requested
// when the chip is built — long before the popover can be opened — so the field
// never draws one set of numbers and then corrects itself.
let _detailEstimate = null;
let _detailEstimateKey = null;

// The video's runtime in minutes, or null until the player reports it.
function videoDurationMinutes() {
    const video = summaryVideo();
    return (video && Number.isFinite(video.duration) && video.duration > 0)
        ? video.duration / 60
        : null;
}

// Ask the background what each level would ask the model for on this video. The
// callback runs with null when the estimate can't be had at all, which the field
// draws as relative densities with no counts beside them.
function readDetailEstimate(callback) {
    const minutes = videoDurationMinutes();
    const key = minutes === null ? 'unknown' : String(Math.round(minutes));
    if (_detailEstimate && _detailEstimateKey === key) {
        callback(_detailEstimate);
        return;
    }
    try {
        chrome.runtime.sendMessage({ action: 'GET_DETAIL_ESTIMATE', durationMinutes: minutes }, (res) => {
            if (!chrome.runtime.lastError && res && res.targets) {
                _detailEstimate = res;
                _detailEstimateKey = key;
            }
            if (callback) callback(_detailEstimate);
        });
    } catch {
        if (callback) callback(_detailEstimate);
    }
}

// How many slots light up at `index`: the level's share of the densest level's
// count, so the three are drawn to scale. On a video too short to tell the levels
// apart the counts converge and so does the picture — which is the truth.
function detailLitSlots(index) {
    const targets = _detailEstimate?.targets;
    const counts = targets ? DETAIL_OPTIONS.map((o) => targets[o.value] || 0) : null;
    const densest = counts ? Math.max(...counts) : 0;
    if (!densest) return Math.max(1, Math.round(DETAIL_FALLBACK_SHAPE[index] * DETAIL_FIELD_SLOTS));
    return Math.max(1, Math.round((counts[index] / densest) * DETAIL_FIELD_SLOTS));
}

// Which slots are lit, spread evenly across the field, so the picture reads as a
// sampling rate over the runtime rather than a bar filling from the left.
function detailLitSet(count) {
    const lit = new Set();
    const last = DETAIL_FIELD_SLOTS - 1;
    if (count <= 1) { lit.add(0); return lit; }
    for (let k = 0; k < count; k++) lit.add(Math.round((k * last) / (count - 1)));
    return lit;
}

// The control itself: a field of slots standing in for the video's runtime,
// with the points this level would return lit across it. The picture answers "how
// much is In-depth?" before the sentence under it has been read; the readout
// carries the real count, because the field is drawn to scale, not to the point.
function buildCombDetailBody(select, helpBtn) {
    const lastIndex = DETAIL_OPTIONS.length - 1;
    const node = document.createElement('div');
    node.className = 'yt-comb';

    // Head: what the control measures on the left, the reading on the right —
    // the layout an instrument uses, not the one a form uses.
    const head = document.createElement('div');
    head.className = 'yt-comb-head';

    const lead = document.createElement('div');
    lead.className = 'yt-comb-lead';
    const label = document.createElement('span');
    label.className = 'yt-comb-label';
    label.textContent = 'How much detail';
    lead.appendChild(label);
    lead.appendChild(helpBtn);

    const readout = document.createElement('span');
    readout.className = 'yt-comb-readout';
    // The prompt asks for this many and then explicitly invites going past it,
    // and the windows it will be split into are measured from the transcript
    // rather than the player. The count is a good estimate, not a promise, and
    // the reading says so rather than implying a precision it hasn't got.
    const readApprox = document.createElement('span');
    readApprox.className = 'yt-comb-read-approx';
    readApprox.textContent = '\u2248';
    const readValue = document.createElement('span');
    readValue.className = 'yt-comb-read-n';
    const readUnit = document.createElement('span');
    readUnit.className = 'yt-comb-read-u';
    readUnit.textContent = 'points';
    readout.appendChild(readApprox);
    readout.appendChild(readValue);
    readout.appendChild(readUnit);

    head.appendChild(lead);
    head.appendChild(readout);

    const field = document.createElement('div');
    field.className = 'yt-comb-field';
    field.setAttribute('role', 'slider');
    field.setAttribute('tabindex', '0');
    field.setAttribute('aria-label', 'Summary detail');
    field.setAttribute('aria-valuemin', '0');
    field.setAttribute('aria-valuemax', String(lastIndex));

    const mid = (DETAIL_FIELD_SLOTS - 1) / 2;
    const bars = [];
    for (let i = 0; i < DETAIL_FIELD_SLOTS; i++) {
        const bar = document.createElement('span');
        bar.className = 'yt-comb-bar';
        bar.style.setProperty('--yt-comb-h', `${Math.round(DETAIL_BAR_HEIGHTS[i] * 100)}%`);
        // Light spreads outward from the middle instead of everything at once.
        // Carried as a custom property so the dragging and reduced-motion rules
        // can cancel it without fighting an inline style.
        bar.style.setProperty('--yt-comb-d', `${Math.round(Math.abs(i - mid) * 4)}ms`);
        field.appendChild(bar);
        bars.push(bar);
    }

    // The field is the runtime, so the axis names it. Hidden before the player
    // reports a duration — an axis with nothing on it is furniture.
    const axis = document.createElement('div');
    axis.className = 'yt-comb-axis';
    const axisStart = document.createElement('span');
    const axisMid = document.createElement('span');
    const axisEnd = document.createElement('span');
    axis.appendChild(axisStart);
    axis.appendChild(axisMid);
    axis.appendChild(axisEnd);

    function renderAxis() {
        const minutes = videoDurationMinutes();
        if (minutes === null) { axis.hidden = true; return; }
        axis.hidden = false;
        axisStart.textContent = clockLabel(0);
        axisMid.textContent = clockLabel((minutes * 60) / 2);
        axisEnd.textContent = clockLabel(minutes * 60);
    }

    // The field is the picture and the coarse control; this row is the precise
    // one, and the shortest path to a level for anyone not dragging.
    const stops = document.createElement('div');
    stops.className = 'yt-comb-stops';
    const stopEls = DETAIL_OPTIONS.map((opt, i) => {
        const stop = document.createElement('button');
        stop.type = 'button';
        stop.className = 'yt-comb-stop';
        stop.textContent = opt.label;
        stop.addEventListener('click', (e) => {
            e.stopPropagation();
            select(i);
        });
        stops.appendChild(stop);
        return stop;
    });

    const desc = document.createElement('div');
    desc.className = 'yt-comb-desc';

    node.appendChild(head);
    node.appendChild(field);
    node.appendChild(axis);
    node.appendChild(stops);
    node.appendChild(desc);

    // Map a pointer x-position across the field to the nearest level.
    function indexFromClientX(clientX, current) {
        const rect = field.getBoundingClientRect();
        if (rect.width <= 0) return current;
        let frac = (clientX - rect.left) / rect.width;
        frac = Math.min(1, Math.max(0, frac));
        return Math.round(frac * lastIndex);
    }

    let dragging = false;
    let currentIndex = 0;
    field.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dragging = true;
        field.classList.add('dragging');
        try { field.setPointerCapture(e.pointerId); } catch (_) {}
        select(indexFromClientX(e.clientX, currentIndex));
    });
    field.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        select(indexFromClientX(e.clientX, currentIndex));
    });
    const endDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        field.classList.remove('dragging');
        try { field.releasePointerCapture(e.pointerId); } catch (_) {}
    };
    field.addEventListener('pointerup', endDrag);
    field.addEventListener('pointercancel', endDrag);
    attachDetailKeys(field, select);

    renderAxis();

    return {
        node,
        focusTarget: field,
        render(index) {
            currentIndex = index;
            const opt = DETAIL_OPTIONS[index];
            const count = _detailEstimate?.targets?.[opt.value];
            const lit = detailLitSet(detailLitSlots(index));
            bars.forEach((bar, i) => bar.classList.toggle('on', lit.has(i)));
            // No count means the background couldn't be reached. The field still
            // shows the levels to scale, so read out the level instead of a
            // number the panel is in no position to promise.
            readValue.textContent = count ? String(count) : opt.label;
            readUnit.hidden = !count;
            readApprox.hidden = !count;
            stopEls.forEach((el, i) => el.classList.toggle('active', i === index));
            desc.textContent = opt.short;
            renderAxis();
            field.setAttribute('aria-valuenow', String(index));
            field.setAttribute('aria-valuetext', count
                ? `${opt.label}, about ${count} points`
                : opt.label);
        }
    };
}

// Arrow / Home / End on whichever element is acting as the slider.
function attachDetailKeys(node, select) {
    const lastIndex = DETAIL_OPTIONS.length - 1;
    node.addEventListener('keydown', (e) => {
        const now = Number(node.getAttribute('aria-valuenow')) || 0;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); select(now - 1); }
        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); select(now + 1); }
        else if (e.key === 'Home') { e.preventDefault(); select(0); }
        else if (e.key === 'End') { e.preventDefault(); select(lastIndex); }
    });
}

// Build the header's "Detail" control: a chip showing the current level (Brief /
// Standard / In-depth) that opens a popover on click. Selecting a level updates
// the in-memory `_pendingDetail`; it's committed to SUMMARY_LENGTH (the sticky
// default) only when the user generates. Returns the chip wrapper; the popover is
// mounted onto the panel container on open (so the panel's overflow:hidden can't
// clip it).
//
// The same chip heads the start panel and a finished summary, where `written`
// describes the summary on screen: its `level` index, the `writer` (the model)
// and `onRewrite(level)`. The popover then ends in a button that writes it again,
// at that level or another, and closing it without pressing that returns the
// chip to the level on screen. `level` comes from the request that made the
// summary, never from the stored default, which may have moved on since.
function buildDetailChip(written = null) {
    let index = written ? written.level : storedDetailIndex();
    _pendingDetail = DETAIL_OPTIONS[index].value;
    let open = false;
    let helpOpen = false;
    const lastIndex = DETAIL_OPTIONS.length - 1;

    // --- Chip (lives in the header) ---
    const wrap = document.createElement('div');
    wrap.className = 'yt-detail-chip-wrap';

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'yt-detail-chip';
    chip.title = 'Summary detail';
    chip.setAttribute('aria-haspopup', 'dialog');
    chip.setAttribute('aria-expanded', 'false');

    // A five-bar mark of the level's own density, so the chip is a small piece of
    // the field rather than a word with an arrow beside it.
    const glyphBars = [];
    const glyph = document.createElement('span');
    glyph.className = 'yt-detail-glyph';
    glyph.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 5; i++) {
        const bar = document.createElement('i');
        glyph.appendChild(bar);
        glyphBars.push(bar);
    }
    chip.appendChild(glyph);

    const chipLabel = document.createElement('span');
    chipLabel.className = 'yt-detail-chip-label';

    const chipCaret = document.createElement('span');
    chipCaret.className = 'yt-detail-chip-caret';
    chipCaret.innerHTML = '<svg width="9" height="9" viewBox="0 0 10 6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1 1l4 4 4-4"/></svg>';

    chip.appendChild(chipLabel);
    chip.appendChild(chipCaret);
    wrap.appendChild(chip);

    // --- Popover, mounted on open ---
    const pop = document.createElement('div');
    pop.className = 'yt-detail-pop yt-detail-pop-comb';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Summary detail');
    pop.hidden = true;
    // Clicks inside the popover must not bubble to the header (which toggles the
    // summary accordion) or to the document close-listener.
    pop.addEventListener('click', (e) => e.stopPropagation());

    const helpBtn = document.createElement('button');
    helpBtn.type = 'button';
    helpBtn.className = 'yt-detail-help-btn';
    helpBtn.title = 'What does this level mean?';
    helpBtn.setAttribute('aria-label', 'Explain this detail level');
    helpBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';

    // Longer per-level explanation, toggled by the "?" icon.
    const help = document.createElement('div');
    help.className = 'yt-detail-help';
    help.hidden = true;

    const body = buildCombDetailBody(select, helpBtn);

    pop.appendChild(body.node);
    pop.appendChild(help);

    let rewriteBtn = null;
    if (written) {
        const foot = document.createElement('div');
        foot.className = 'yt-detail-foot';
        const by = document.createElement('span');
        // A model or custom provider can be called anything: text only.
        if (written.writer) by.textContent = `Written by ${written.writer}`;
        rewriteBtn = document.createElement('button');
        rewriteBtn.type = 'button';
        rewriteBtn.className = 'yt-rewrite-btn';
        rewriteBtn.addEventListener('click', () => {
            const level = DETAIL_OPTIONS[index].value;
            closePop();
            written.onRewrite(level);
        });
        foot.appendChild(by);
        foot.appendChild(rewriteBtn);
        pop.appendChild(foot);
    }

    function render() {
        const opt = DETAIL_OPTIONS[index];
        chipLabel.textContent = opt.label;
        help.textContent = opt.help;
        const filled = Math.max(1, Math.round((detailLitSlots(index) / DETAIL_FIELD_SLOTS) * glyphBars.length));
        glyphBars.forEach((bar, i) => bar.classList.toggle('on', i < filled));
        body.render(index);
        if (rewriteBtn) {
            // Rarely needed at the same level, the obvious next step at another.
            const same = index === written.level;
            rewriteBtn.classList.toggle('yt-rewrite-go', !same);
            rewriteBtn.innerHTML = same ? REDO_SVG : '';
            const label = document.createElement('span');
            label.textContent = same ? 'Write again' : `Rewrite as ${opt.label}`;
            rewriteBtn.appendChild(label);
        }
    }

    function select(i) {
        const next = Math.min(lastIndex, Math.max(0, i));
        if (next === index) return;
        index = next;
        render();
        // In-memory only — committed to SUMMARY_LENGTH when the user generates.
        _pendingDetail = DETAIL_OPTIONS[index].value;
    }

    helpBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        helpOpen = !helpOpen;
        help.hidden = !helpOpen;
        helpBtn.classList.toggle('active', helpOpen);
    });

    // --- Open / close the popover ---
    const onDocClick = (e) => {
        if (pop.contains(e.target) || chip.contains(e.target)) return;
        closePop();
    };
    const onKeydown = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); closePop(); chip.focus(); }
    };

    // The dim-and-blur behind the module. It lives inside the panel so the panel's
    // own rounding and overflow clip it, and it is what answers the complaint the
    // old popover never did: the panel is still there, still legible in
    // silhouette, and unmistakably not the thing being read.
    let scrim = null;

    function addScrim(panel, headerBottom) {
        if (!panel || scrim) return;
        scrim = document.createElement('div');
        scrim.className = 'yt-detail-scrim';
        scrim.style.top = `${headerBottom - panel.getBoundingClientRect().top}px`;
        panel.appendChild(scrim);
    }

    function removeScrim() {
        if (scrim && scrim.parentElement) scrim.parentElement.removeChild(scrim);
        scrim = null;
    }

    function openPop() {
        const container = wrap.closest('.yt-timestamps-container');
        if (!container) return;
        container.appendChild(pop);
        pop.hidden = false;

        const chipRect = chip.getBoundingClientRect();
        const contRect = container.getBoundingClientRect();
        const panel = container.querySelector('.yt-timestamps-panel');
        const header = panel && panel.querySelector('.yt-timestamps-panel-header');
        const headerBottom = header ? header.getBoundingClientRect().bottom : chipRect.bottom;

        // Hung off the header's bottom edge and inset from the panel's sides, so
        // the module belongs to the panel instead of floating beside the chip
        // that opened it. The panel behind it dims and blurs.
        const panelRect = (panel || container).getBoundingClientRect();
        pop.style.left = `${panelRect.left - contRect.left + 12}px`;
        pop.style.width = `${Math.max(240, panelRect.width - 24)}px`;
        pop.style.top = `${headerBottom - contRect.top + 12}px`;
        addScrim(panel, headerBottom);

        open = true;
        container.classList.add('yt-detail-open');
        chip.setAttribute('aria-expanded', 'true');
        chip.classList.add('open');
        // Cheap when the counts are already cached; re-asks only when the player
        // has since reported a duration the build-time request didn't have.
        readDetailEstimate(() => render());
        body.focusTarget.focus();
        // Defer so the opening click doesn't immediately close it.
        setTimeout(() => document.addEventListener('click', onDocClick, true), 0);
        document.addEventListener('keydown', onKeydown, true);
    }

    function closePop() {
        open = false;
        pop.hidden = true;
        removeScrim();
        const container = pop.parentElement || wrap.closest('.yt-timestamps-container');
        if (container) container.classList.remove('yt-detail-open');
        if (pop.parentElement) pop.parentElement.removeChild(pop);
        chip.setAttribute('aria-expanded', 'false');
        chip.classList.remove('open');
        document.removeEventListener('click', onDocClick, true);
        document.removeEventListener('keydown', onKeydown, true);
        if (written) select(written.level);
    }

    chip.addEventListener('click', (e) => {
        // Don't let the click reach the header accordion toggle.
        e.stopPropagation();
        if (open) closePop(); else openPop();
    });

    render();

    // The field's point counts come from the background, where the density model
    // lives. Asked for at build time so the answer is in hand well before the chip
    // can be clicked open, and the field never renumbers itself under the cursor.
    readDetailEstimate(() => render());

    if (written) return wrap;

    // Confirm against the background. Normally this agrees with what was just
    // drawn; it only moves the chip in the degraded case where the mount's
    // bounded wait for the preferences timed out. In-memory selection only.
    readPanelPrefs((prefs) => {
        const stored = DETAIL_OPTIONS.findIndex((o) => o.value === prefs.summaryLength);
        if (stored !== -1 && stored !== index) select(stored);
    });

    return wrap;
}

// A position on the video clock, in the same shape the summary's own timestamps
// use. The Detail field's time axis is the only caller.
function clockLabel(seconds) {
    const whole = Math.max(0, Math.round(seconds));
    const hours = Math.floor(whole / 3600);
    const minutes = Math.floor(whole / 60) % 60;
    const secs = String(whole % 60).padStart(2, '0');
    return hours
        ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}`
        : `${minutes}:${secs}`;
}


// Header and overview icons, all drawn on the same grid.
const iconSvg = (paths) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const REDO_SVG = iconSvg('<path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4L19.5 9M19.5 4.5V9H15"/>');
const COPY_SVG = iconSvg('<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 5.5a2 2 0 0 0-2-1h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 1 2"/>');
const CHECK_SVG = iconSvg('<path d="m5.5 12.5 4.5 4.5 9-10"/>');

// Let something that isn't a <button> be used like one from the keyboard.
function pressable(el, label) {
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    if (label) el.setAttribute('aria-label', label);
    el.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        // YouTube plays and pauses on Space.
        e.preventDefault();
        e.stopPropagation();
        el.click();
    });
}

// Gear (settings) icon markup, shared by the empty-state header.
const GEAR_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 1 1 1.51 1.65 1.65 0 0 0 1.82.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';

// Build (or rebuild) the pre-generation empty state inside an existing container:
// header (title + gear) and body (prompt + Detail slider + Generate button). Used
// both for the first render and when the user hits Reset on a finished summary, so
// picking a different Detail level and regenerating is always one path.
function renderEmptyState(container) {
    if (!container) return;

    // Clear whatever was there (summary or prior empty state) and drop the DOM
    // cache. There are no points to follow once the summary is gone.
    stopPlaybackTracking();
    container.innerHTML = '';
    _invalidateCache();
    container.classList.remove('yt-has-summary');

    // Create panel element
    const panel = document.createElement('div');
    panel.className = 'yt-timestamps-panel';

    // Create panel header element
    const panelHeader = document.createElement('div');
    panelHeader.className = 'yt-timestamps-panel-header';

    // Create left group (title)
    const headerLeft = document.createElement('div');
    headerLeft.className = 'yt-timestamps-header-left';

    // Create header title element
    const headerTitle = document.createElement('h3');
    headerTitle.className = 'yt-timestamps-panel-header-title';
    headerTitle.textContent = 'Timestamped Summary';

    // Create gear icon element
    const gearIcon = document.createElement('span');
    gearIcon.className = 'gear-icon';
    gearIcon.innerHTML = GEAR_SVG;
    gearIcon.onclick = () => {
        chrome.runtime.sendMessage({ action: "OPEN_OPTIONS" });
    };
    gearIcon.title = 'Settings';
    pressable(gearIcon, 'Settings');

    // Append elements (title + Detail chip on the left, gear on the right)
    headerLeft.appendChild(headerTitle);
    headerLeft.appendChild(buildDetailChip());
    panelHeader.appendChild(headerLeft);
    panelHeader.appendChild(gearIcon);
    panel.appendChild(panelHeader);

    // Create panel body (empty state before generation)
    const panelBody = document.createElement('div');
    panelBody.className = 'yt-timestamps-panel-body';

    const emptyState = document.createElement('div');
    emptyState.className = 'yt-timestamps-empty-state';
    // A faint preview of the output itself: two rows of a summary to come.
    emptyState.innerHTML = `
        <div class="yt-ghost-preview" aria-hidden="true">
            <div class="yt-ghost-row"><span class="yt-ghost-chip"></span><span class="yt-ghost-bar" style="width: 76%"></span></div>
            <div class="yt-ghost-row"><span class="yt-ghost-chip"></span><span class="yt-ghost-bar" style="width: 58%"></span></div>
        </div>
        <div class="yt-empty-text">${EMPTY_TEXT}</div>
    `;
    panelBody.appendChild(emptyState);

    // Create action area element
    const actionArea = document.createElement('div');
    actionArea.id = 'action-area';
    actionArea.className = 'yt-timestamps-action-area';

    // Create generate button element
    const genBtn = document.createElement('button');
    genBtn.textContent = 'Generate summary';
    genBtn.className = 'yt-timestamps-generate-button';
    // With no AI connected yet, the ways to connect one take its place.
    setGenerateButtonMode(genBtn);

    // Append elements to action area
    actionArea.appendChild(genBtn);
    panelBody.appendChild(actionArea);
    panel.appendChild(panelBody);

    // Append panel to container
    container.appendChild(panel);

    // Apply initial height and observe player for resizes (must be after DOM insertion)
    _lastAppliedHeight = 0;
    applyPlayerHeight();
    observePlayerResize();
    // Re-apply after a short delay to catch late layout shifts
    setTimeout(applyPlayerHeight, 500);

    // Re-read the preferences and keep the panel in sync with live YouTube theme
    // toggles (when following the system). The mount already waited for the
    // first answer, so this normally confirms what was drawn; it only changes
    // anything when that bounded wait timed out.
    readPanelPrefs((prefs) => {
        _themePref = prefs.theme;
        applyPanelTheme(_themePref, container);
        _skinPref = prefs.skin;
        applyPanelSkin(_skinPref, container);
    });
}

let _mountPending = false;

// Function to inject sidebar into the DOM.
//
// The panel is built once, in the skin and theme the user actually chose. On
// the very first mount of a page those are still in flight (see
// primePanelPrefs), so the mount waits for them: drawing the default and correcting
// to Quiet a moment later is a flash the user sees on every load. Every later
// mount — SPA navigation, miniplayer toggle — has the answer already and is
// synchronous, as before.
function injectSidebar(secondary) {
    if (document.querySelector('.yt-timestamps-container')) return;

    if (!_prefsPrimed) {
        if (_mountPending) return;
        _mountPending = true;
        const bounded = new Promise((resolve) => setTimeout(resolve, PREFS_PRIME_TIMEOUT_MS));
        Promise.race([primePanelPrefs(), bounded]).then(() => {
            _mountPending = false;
            // The page can move on while we wait; YouTube tears the sidebar out
            // on navigation, and resetSidebar may have mounted one since.
            if (!secondary.isConnected) return;
            if (document.querySelector('.yt-timestamps-container')) return;
            mountSidebar(secondary);
        });
        return;
    }

    mountSidebar(secondary);
}

function mountSidebar(secondary) {
    // Create container element
    const container = document.createElement('div');
    container.className = 'yt-timestamps-container';
    // Apply the theme and skin up-front, before the container is in the
    // document, so the panel's first paint is already the right one.
    applyPanelTheme(_themePref, container);
    applyPanelSkin(_skinPref, container);

    // Inject into #secondary-inner so we don't push the sticky engagement panels container down
    // (which triggers YouTube's responsive layout to auto-close them).
    const secondaryInner = secondary.querySelector('#secondary-inner');
    const panels = secondary.querySelector('#panels');
    
    if (panels) {
        panels.parentElement.insertBefore(container, panels);
    } else if (secondaryInner) {
        secondaryInner.insertBefore(container, secondaryInner.firstChild);
    } else {
        secondary.insertBefore(container, secondary.firstChild);
    }
    renderEmptyState(container);
    ensureYtThemeObserver();

    // Restore cached summary if available (e.g. after miniplayer toggle)
    const cachedSummary = getCachedSummary(getCurrentVideoId());
    if (cachedSummary) {
        renderTimestampsUI(cachedSummary.text, cachedSummary.meta);
    }
}

// --- Request ownership -------------------------------------------------------
//
// A generation is bound to the video it was started on and to an id of its own.
// Everything the background sends back carries that binding, and the panel acts
// only on messages that match: a summary produced for the previous video, or by
// a run this panel has already given up on, is dropped rather than rendered
// over whatever is on screen now.
let _activeRequest = null;

function newRequestId() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    return `r${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// A message with no id predates the binding (the dev harness sends these), so it
// is allowed through; one that names a generation this panel isn't waiting for
// is not.
function isStaleRequest(requestId) {
    if (!requestId) return false;
    return !_activeRequest || _activeRequest.id !== requestId;
}

// Does this message belong to what the panel is showing and waiting for?
function isCurrentGeneration(message) {
    if (!message) return false;
    if (message.videoId && message.videoId !== getCurrentVideoId()) return false;
    return !isStaleRequest(message.requestId);
}

// Tell the background to stop the generation this panel started. Used by the UI
// timeout and by navigating away — without it, the panel's own timeout left the
// provider call running, free to overlap the next attempt.
function cancelActiveRequest(reason, onAnswer) {
    if (!_activeRequest) return;
    const { id, videoId } = _activeRequest;
    _activeRequest = null;
    try {
        chrome.runtime.sendMessage({ action: 'CANCEL_ANALYSIS', requestId: id, videoId, reason }, (res) => {
            void chrome.runtime.lastError;   // the worker may already be gone
            onAnswer?.(res);
        });
    } catch { /* extension context invalidated */ }
}

// Set while a generation is in flight: re-arms that run's idle timeout. The
// progress handler calls it, which is what lets a multi-part summary of a long
// video take as long as it honestly needs.
let _noteAnalysisProgress = null;

function noteAnalysisProgress() {
    if (typeof _noteAnalysisProgress === 'function') _noteAnalysisProgress();
}

// Run the transcript -> summary analysis flow (used when at least one API key is set).
// `writer` is an AI picked on the error card; otherwise settings decide.
// `level` is a shorter detail level tried once, which doesn't become the default.
function runAnalysis({ writer, level } = {}) {
    // One generation at a time: a second click, or a Try again racing a slow
    // response, must not start work whose result would arrive out of order.
    if (_activeRequest) return;

    const request = { id: newRequestId(), videoId: getCurrentVideoId() };
    _activeRequest = request;
    updateGenerateButton('extracting');

    // Send analysis request with timeout. Which provider runs is a settings-page
    // preference the background resolves for itself; length is the "Detail"
    // preset currently selected in the panel chip.
    //
    // The timeout measures silence, not total time. A long video is summarised
    // in parts, and the whole run legitimately outlasts any single-call budget —
    // but each finished part reports progress, so re-arming the timer on every
    // update still catches a genuinely stuck provider without cutting off a run
    // that is visibly working.
    const sendAnalysis = (length, idleTimeout = 120000) => {
        return new Promise((resolve) => {
            let resolved = false;
            let timer = null;

            const arm = () => {
                clearTimeout(timer);
                timer = setTimeout(() => {
                    if (resolved) return;
                    resolved = true;
                    _noteAnalysisProgress = null;
                    // Stop the provider call too, not just the waiting. The
                    // answer says which AI went quiet and who could take over;
                    // a background that is gone too gets a second to give it.
                    const fail = (error) => resolve({ success: false, error: error || LOCAL_ERRORS.timeout });
                    cancelActiveRequest('timeout', (res) => fail(res?.error));
                    setTimeout(fail, 1000);
                }, idleTimeout);
            };
            arm();
            _noteAnalysisProgress = arm;

            chrome.runtime.sendMessage({
                action: "START_ANALYSIS",
                length: length,
                videoId: request.videoId,
                requestId: request.id,
                ...(writer ? { writer } : {})
            }, (res) => {
                if (resolved) return;
                resolved = true;
                clearTimeout(timer);
                _noteAnalysisProgress = null;
                if (chrome.runtime.lastError) {
                    resolve({ success: false, error: LOCAL_ERRORS.disconnected });
                } else {
                    resolve(res || { success: false, error: LOCAL_ERRORS.disconnected });
                }
            });
        });
    };

    // Main execution
    (async () => {
        try {
            // Use the level selected in the chip; fall back to the last known
            // stored default.
            const length = level || _pendingDetail || _panelPrefs.summaryLength || 'standard';
            // Generating commits this level as the new sticky default, so the next
            // video opens on it. The summary's own badge reads the request, not this.
            if (!level) writePanelPref('summaryLength', length);

            const result = await sendAnalysis(length);

            // Another generation took ownership while this one was in flight:
            // its outcome is no longer this panel's to report.
            if (_activeRequest && _activeRequest.id !== request.id) return;
            if (_activeRequest === request) _activeRequest = null;

            // A cancelled run is an expected outcome, not a failure to show.
            if (result?.cancelled) { if (_live) leaveLiveView(); return; }

            if (result && result.success) {
                updateGenerateButton('done');
            } else {
                updateGenerateButton('error', result?.error);
            }
        } catch (e) {
            if (_activeRequest === request) _activeRequest = null;
            updateGenerateButton('error', LOCAL_ERRORS.disconnected);
        }
    })();
}

const EMPTY_TEXT = 'An overview, then chapters linked to the video';

// The panel before a summary: the Generate button, or, with no AI connected, the
// ways to connect one.
//
// Whether an AI is usable is decided in the background: it is the one place that
// may read keys, and it already knows that a custom provider on a local endpoint
// is saved with an empty key on purpose. The choices come from there too, as
// `connect` in the preferences: names, icons and a few words, never whose they are.
function setGenerateButtonMode(genBtn) {
    if (!genBtn) return;
    readPanelPrefs((prefs) => {
        // A rewrite starts as soon as this panel is drawn, before the answer.
        if (genBtn.disabled) return;
        const area = genBtn.closest('.yt-timestamps-action-area');
        const empty = document.querySelector('.yt-timestamps-empty-state');
        const first = document.querySelector('.yt-first');
        const choose = !prefs.providerReady && !!prefs.connect?.length;
        genBtn.textContent = prefs.providerReady ? 'Generate summary' : 'Choose an AI';
        genBtn.onclick = prefs.providerReady ? runAnalysis
            : () => chrome.runtime.sendMessage({ action: 'OPEN_OPTIONS', view: 'setup' });
        if (area) area.hidden = choose;
        if (empty) empty.hidden = choose;
        if (choose && !first && empty) {
            empty.before(buildFirstState(prefs.connect));
            empty.querySelector('.yt-empty-text').textContent = EMPTY_TEXT;
        }
        if (!choose && first) {
            const had = first.contains(document.activeElement);
            first.remove();
            if (had) genBtn.focus({ preventScroll: true });
        }
    });
}

// "Who should write your summaries?" ChatGPT signs in from here, in OpenAI's own
// window. The others go to their step in settings, because a key is never typed
// into YouTube's page.
const FIRST_GO_SVG = '<svg viewBox="0 0 10 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m2 2 6 6-6 6"/></svg>';

function buildFirstState(choices) {
    const box = document.createElement('div');
    box.className = 'yt-first';
    const title = document.createElement('h4');
    title.className = 'yt-first-title';
    title.id = 'yt-first-title';
    title.textContent = 'Who should write your summaries?';
    const lead = document.createElement('p');
    lead.className = 'yt-first-lead';
    lead.setAttribute('role', 'status');
    const ask = 'Use a plan you already have, or a free key from Google.';
    lead.textContent = ask;
    const list = document.createElement('div');
    list.className = 'yt-first-list';
    list.setAttribute('role', 'group');
    list.setAttribute('aria-labelledby', title.id);

    for (const choice of choices) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'yt-writer';
        const icon = document.createElement('span');
        icon.className = 'yt-writer-icon';
        icon.setAttribute('aria-hidden', 'true');
        // Only ever an icon hard-coded in providers.js.
        icon.innerHTML = choice.icon;
        const name = document.createElement('span');
        name.className = 'yt-writer-name';
        const note = document.createElement('small');
        note.textContent = choice.note;
        name.append(choice.name, note);
        const go = document.createElement('span');
        go.className = 'yt-writer-state';
        go.setAttribute('aria-hidden', 'true');
        go.innerHTML = FIRST_GO_SVG;
        row.append(icon, name, go);
        row.addEventListener('click', () => {
            if (choice.id !== 'chatgpt_subscription') {
                chrome.runtime.sendMessage({ action: 'OPEN_OPTIONS', view: 'connect', provider: choice.id });
                return;
            }
            // Pressing it again opens the window again.
            note.textContent = 'Finish in the window that opened';
            lead.textContent = ask;
            _afterSignIn = (ok, message) => {
                _afterSignIn = null;
                note.textContent = choice.note;
                // Connected: the preferences say so too, and may have come first.
                if (ok) return welcomeWriter('ChatGPT');
                lead.textContent = message || 'The window was closed. Ready when you are.';
            };
            chrome.runtime.sendMessage({ action: 'SIGN_IN_CHATGPT' });
        });
        list.appendChild(row);
    }

    const key = document.createElement('button');
    key.type = 'button';
    key.className = 'yt-first-key';
    key.textContent = 'I have an API key';
    key.addEventListener('click', () => chrome.runtime.sendMessage({ action: 'OPEN_OPTIONS', view: 'key' }));
    box.append(title, lead, list, key);
    return box;
}

function welcomeWriter(name) {
    const text = document.querySelector('.yt-empty-text');
    if (text) text.textContent = `${name} is ready. Press Generate, and it writes this one.`;
    refreshGenerateButtonMode();
}

// Re-evaluate the button mode when keys change, but only while the button is idle
function refreshGenerateButtonMode() {
    const genBtn = document.querySelector('.yt-timestamps-generate-button');
    if (!genBtn) return;
    if (genBtn.disabled || genBtn.hidden) return;
    setGenerateButtonMode(genBtn);
}

// --- Recoverable errors ------------------------------------------------------
//
// A failure used to be pushed into the Generate button's label and cleared
// after three seconds (or left the button permanently disabled). Instead the
// panel now shows a compact status block that stays until the user acts, and
// every category offers a way forward: Retry always, Open settings when the fix
// lives there, and Copy details for a report that carries no secrets.
//
// The categories themselves come from the service worker (scripts/errors.js).
// The two below are the ones it can never report, because they are failures of
// the message channel itself.
const LOCAL_ERRORS = {
    timeout: {
        code: 'timeout',
        title: 'This took too long',
        detail: 'Nothing arrived for two minutes. If trying again does not help, refresh the page.',
        action: { do: 'refresh', label: 'Refresh page' }
    },
    disconnected: {
        code: 'disconnected',
        title: 'The extension reloaded',
        detail: 'Refresh this YouTube page to pick it up, then try again.',
        action: { do: 'refresh', label: 'Refresh page', main: true }
    }
};

const ALERT_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';

const CUSTOM_WRITER_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/></svg>';

// Accept either a classified payload from the background or a bare string, so
// an older message (or the dev harness) still renders something sensible.
function normalizeError(input) {
    if (input && typeof input === 'object' && (input.title || input.code)) {
        return {
            code: input.code || 'unknown',
            title: input.title || 'Something went wrong',
            detail: input.detail || '',
            action: input.action || null,
            addAi: !!input.addAi,
            lateRetry: !!input.lateRetry,
            said: input.said || '',
            switchAi: input.switchAi || 'Failed',
            writers: Array.isArray(input.writers) ? input.writers : [],
            raw: input.raw || '',
            stage: input.stage || null,
            provider: input.provider || null,
            model: input.model || null,
            level: input.level || null,
            status: input.status || null
        };
    }
    return {
        code: 'unknown',
        title: 'Something went wrong',
        detail: typeof input === 'string' && input ? input : "The summary couldn't be generated.",
        action: null,
        writers: [],
        raw: typeof input === 'string' ? input : ''
    };
}

// The error currently on screen, so Copy details can build its report.
let _lastError = null;

function makeErrorAction(label, extraClass, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = extraClass ? `yt-error-btn ${extraClass}` : 'yt-error-btn';
    btn.textContent = label;
    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick(btn);
    });
    return btn;
}

// A copyable report for bug threads. Deliberately excludes API keys, caption
// URLs (they carry signatures and session tokens), transcript text, the video
// title and the video ID; `raw` was already sanitized by scripts/errors.js.
function buildDiagnostics(error) {
    const manifest = (typeof chrome !== 'undefined' && chrome.runtime?.getManifest)
        ? chrome.runtime.getManifest() : {};
    const lines = [
        `${manifest.name || 'YouTube Transcript Extractor'} ${manifest.version || ''}`.trim(),
        `When: ${new Date().toISOString()}`,
        `Category: ${error.code || 'unknown'}, ${error.title || ''}`,
        `Stage: ${error.stage || 'unknown'}`
    ];
    if (error.provider) lines.push(`Provider: ${error.provider}`);
    if (error.model) lines.push(`Model: ${error.model}`);
    if (error.level) lines.push(`Detail level: ${error.level}`);
    if (error.status) lines.push(`HTTP status: ${error.status}`);
    if (error.raw) lines.push(`Message: ${error.raw}`);
    lines.push('', 'Excludes API keys, caption URLs, transcript text and video details.');
    return lines.join('\n');
}

// Put text on the clipboard. clipboard.writeText needs a focused document and a
// secure context and neither is guaranteed inside YouTube's page, so the hidden
// textarea stays as the fallback.
function writeClipboardText(text) {
    const fallback = () => {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.cssText = 'position:fixed;top:-1000px;opacity:0';
        document.body.appendChild(area);
        area.select();
        let copied = false;
        try { copied = document.execCommand('copy'); } catch { copied = false; }
        area.remove();
        return copied ? Promise.resolve() : Promise.reject(new Error('Copy command refused'));
    };
    if (navigator.clipboard?.writeText) {
        return navigator.clipboard.writeText(text).catch(fallback);
    }
    return fallback();
}

// Swap a text button's label to say what happened, then put it back.
function reportCopy(btn, label, done) {
    btn.textContent = done ? 'Copied' : 'Copy failed';
    setTimeout(() => { btn.textContent = label; }, 1600);
}

function copyDiagnostics(btn) {
    const text = buildDiagnostics(_lastError || { code: 'unknown' });
    writeClipboardText(text)
        .then(() => reportCopy(btn, 'Copy details', true))
        .catch(() => reportCopy(btn, 'Copy details', false));
}

// Remove the status block and put the Generate button back in charge.
function clearErrorBlock() {
    _lastError = null;
    const block = document.querySelector('.yt-error-block');
    if (block) block.remove();
    const genBtn = document.querySelector('.yt-timestamps-generate-button');
    if (genBtn) genBtn.hidden = false;
}

// Start again after a failure, with another AI when one was picked.
function retryAnalysis(options) {
    clearErrorBlock();
    // The failed generation no longer owns the panel, so a retry is free to
    // claim it. Without this the one-at-a-time guard would swallow the click.
    _activeRequest = null;
    runAnalysis(options);
}

// What the button on the error card does, by the `do` of its action (see
// CATEGORIES in scripts/errors.js).
let _afterSignIn = null;
const ERROR_ACTIONS = {
    settings: (error) => chrome.runtime.sendMessage({ action: 'OPEN_OPTIONS', view: 'ai', provider: error.provider }),
    key: (error) => chrome.runtime.sendMessage({ action: 'OPEN_OPTIONS', view: 'key', provider: error.provider }),
    setup: () => chrome.runtime.sendMessage({ action: 'OPEN_OPTIONS', view: 'setup' }),
    refresh: () => window.location.reload(),
    shorter: (error, btn, retry) => retry({ level: error.action.level }),
    // OpenAI's own window. The answer comes as CHATGPT_SIGN_IN, not as a reply.
    signin: (error, btn, retry) => {
        btn.disabled = true;
        btn.textContent = 'Waiting for ChatGPT';
        _afterSignIn = (ok) => {
            _afterSignIn = null;
            if (_lastError !== error) return;
            if (ok) return retry();
            btn.disabled = false;
            btn.textContent = error.action.label;
        };
        chrome.runtime.sendMessage({ action: 'SIGN_IN_CHATGPT' });
    },
    usage: () => window.open('https://chatgpt.com/settings/usage', '_blank', 'noopener'),
    // The captions load as the video starts, so it gets a moment before the retry.
    play: (error, btn, retry) => {
        btn.disabled = true;
        summaryVideo()?.play()?.catch?.(() => {});
        setTimeout(() => { if (_lastError === error) retry(); }, 1500);
    }
};

// "Summaries written by", where one of them failed: the AI that did, and the
// others that are set up. Picking one saves the choice and starts writing.
function buildWriterChoices(writers, state, retry) {
    const group = document.createElement('div');
    group.className = 'yt-writers';
    group.setAttribute('role', 'group');
    const label = document.createElement('div');
    label.className = 'yt-writers-label';
    label.id = 'yt-writers-label';
    label.textContent = 'Summaries written by';
    group.setAttribute('aria-labelledby', label.id);
    group.appendChild(label);

    writers.forEach((writer) => {
        const row = document.createElement(writer.current ? 'div' : 'button');
        row.className = 'yt-writer';
        const icon = document.createElement('span');
        icon.className = 'yt-writer-icon';
        icon.setAttribute('aria-hidden', 'true');
        // Only ever an icon hard-coded in providers.js; a custom one has none.
        icon.innerHTML = writer.icon || CUSTOM_WRITER_SVG;
        const name = document.createElement('span');
        name.className = 'yt-writer-name';
        name.textContent = writer.name;
        const note = document.createElement('span');
        note.className = 'yt-writer-state';
        note.textContent = writer.current ? state : 'Switch';
        row.append(icon, name, note);
        if (!writer.current) {
            row.type = 'button';
            row.addEventListener('click', (e) => {
                e.stopPropagation();
                retry({ writer: writer.id });
            });
        }
        group.appendChild(row);
    });
    return group;
}

// `place` is where a failure other than the summary's goes, and what trying it
// again means there.
function renderErrorBlock(error, place = null) {
    const retry = place?.retry || retryAnalysis;
    // Normally the action area under the empty state. The fallbacks exist so a
    // failure is never swallowed if generation is somehow reported while the
    // panel is showing something else.
    const host = place?.host || document.getElementById('action-area')
        || document.querySelector('.yt-timestamps-panel-body')
        || document.querySelector('.yt-timestamps-panel');
    if (!host) return;

    _lastError = error;
    const existing = document.querySelector('.yt-error-block');
    if (existing) existing.remove();

    const block = document.createElement('div');
    block.className = 'yt-error-block';
    block.setAttribute('role', 'alert');

    const head = document.createElement('div');
    head.className = 'yt-error-head';
    const icon = document.createElement('span');
    icon.className = 'yt-error-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = ALERT_SVG;
    const title = document.createElement('span');
    title.className = 'yt-error-title';
    title.textContent = error.title;
    head.appendChild(icon);
    head.appendChild(title);

    const detail = document.createElement('p');
    detail.className = 'yt-error-detail';
    detail.textContent = error.detail;

    const actions = document.createElement('div');
    actions.className = 'yt-error-actions';
    // What fixes it comes first and stands out. Try again leads when trying again
    // is the fix, and is always there.
    const fix = error.action && ERROR_ACTIONS[error.action.do] ? error.action : null;
    const fixButton = (extraClass) => makeErrorAction(fix.label, extraClass, (btn) => ERROR_ACTIONS[fix.do](error, btn, retry));
    const addAi = error.addAi && !error.writers.length;
    if (addAi) {
        actions.appendChild(makeErrorAction('Add another AI', 'yt-error-primary', () => {
            chrome.runtime.sendMessage({ action: 'OPEN_OPTIONS', view: 'ai' });
        }));
    }
    if (fix?.main) actions.appendChild(fixButton('yt-error-primary'));
    actions.appendChild(makeErrorAction('Try again', fix?.main || addAi || error.lateRetry ? '' : 'yt-error-primary', () => retry()));
    if (fix && !fix.main) actions.appendChild(fixButton(''));
    // A rewrite that failed has not cost the summary it was going to replace.
    const kept = getCachedSummary(getCurrentVideoId());
    if (kept && !place) {
        actions.appendChild(makeErrorAction('Back to summary', '', () => renderTimestampsUI(kept.text, kept.meta)));
    }
    actions.appendChild(makeErrorAction('Copy details', '', copyDiagnostics));

    block.appendChild(head);
    if (error.detail) block.appendChild(detail);
    if (error.said) {
        const said = document.createElement('p');
        said.className = 'yt-error-detail yt-error-said';
        said.textContent = `It said: ${error.said}`;
        block.appendChild(said);
    }
    if (error.writers.length) block.appendChild(buildWriterChoices(error.writers, error.switchAi, retry));
    block.appendChild(actions);
    if (host.id === 'action-area') host.insertBefore(block, host.firstChild);
    else host.appendChild(block);

    if (place) return;

    // The block owns recovery while it is up, so there is only one way forward.
    const genBtn = document.querySelector('.yt-timestamps-generate-button');
    if (genBtn) {
        genBtn.hidden = true;
        genBtn.disabled = false;
        genBtn.style.pointerEvents = '';
        genBtn.textContent = 'Generate summary';
    }
}

// --- The wait ------------------------------------------------------------------
//
// From the press of the button to the finished summary the panel belongs to a
// live view (scripts/live-view.js). Null at every other time.
let _live = null;

function startLiveView() {
    const panel = _getPanel();
    if (!panel || _live) return;
    const body = _getPanelBody();
    _live = createLiveView({
        panel,
        maxHeight: parseFloat(body?.style.maxHeight) || 500,
        video: summaryVideo,
        clock: clockLabel,
        onStop: () => {
            cancelActiveRequest('stopped');
            leaveLiveView();
        }
    });
}

// Back to where the button was pressed: the summary being written again, or the
// start screen.
function leaveLiveView() {
    const container = document.querySelector('.yt-timestamps-container');
    const kept = getCachedSummary(getCurrentVideoId());
    const height = _getPanel()?.offsetHeight;
    const leaving = _live?.root;
    const focused = leaving?.contains(document.activeElement);
    endLiveView();
    if (kept) renderTimestampsUI(kept.text, kept.meta);
    else renderEmptyState(container);
    glidePanel(height, leaving);
    // Stop was pressed from the keyboard, and it is gone now.
    if (focused) _getPanel()?.querySelector('.yt-timestamps-generate-button, .yt-detail-pill')?.focus({ preventScroll: true });
}

// Close from the height the panel had to the one it has now, in one movement.
// What was there (`leaving`) fades over what replaces it, so the panel is never
// empty in between.
function glidePanel(from, leaving) {
    const panel = _getPanel();
    if (!panel || !from || prefersReducedMotion() || Math.abs(from - panel.offsetHeight) < 2) return;
    panel.animate([{ height: `${from}px` }, { height: `${panel.offsetHeight}px` }],
        { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' });
    const body = panel.lastElementChild;
    body.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
    if (!leaving) return;
    leaving.classList.add('yt-live-leaving');
    leaving.inert = true;
    leaving.style.top = `${body.offsetTop}px`;
    panel.append(leaving);
    const gone = () => leaving.remove();
    leaving.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: 'forwards' }).finished.then(gone, gone);
}

function endLiveView() {
    _live?.destroy();
    _live = null;
}

// Progress from the background, by phase: 'extracting', 'transcript' (what the
// strip is drawn from), 'calling_api' (which may carry a message), 'draft' (the
// checked points so far), 'done' and 'error'.
function updateGenerateButton(phase, payload) {
    switch (phase) {
        case 'extracting':
            // Any forward progress retires the previous failure.
            clearErrorBlock();
            startLiveView();
            break;
        case 'transcript':
            _live?.transcript(payload);
            break;
        case 'draft':
            _live?.draft(payload);
            break;
        case 'calling_api':
            if (typeof payload === 'string' && payload) _live?.say(payload);
            break;
        case 'error':
            if (_live) {
                const height = _getPanel()?.offsetHeight;
                const leaving = _live.root;
                renderEmptyState(document.querySelector('.yt-timestamps-container'));
                renderErrorBlock(normalizeError(payload));
                glidePanel(height, leaving);
            } else renderErrorBlock(normalizeError(payload));
            break;
    }
}

// Reveal a timestamp title that's too long to fit on one line. On hover — but
// only when the text is actually truncated — a tooltip with the full title is
// shown. It's mounted on the container (position:relative) rather than the row,
// because the row's overflow:hidden would otherwise clip it. One tooltip element
// is shared across all rows in a panel.
function attachTitleTooltip(titleEl) {
    const show = () => {
        // Nothing to reveal if the title fits without ellipsis.
        if (titleEl.scrollWidth <= titleEl.clientWidth) return;
        const container = titleEl.closest('.yt-timestamps-container');
        if (!container) return;

        let tip = container.querySelector('.yt-title-tooltip');
        if (!tip) {
            tip = document.createElement('div');
            tip.className = 'yt-title-tooltip';
            container.appendChild(tip);
        }
        tip.textContent = titleEl.textContent;
        tip.hidden = false;

        // Position relative to the container, clamped inside its edges. Prefer
        // sitting above the row; drop below if there's no room up top.
        const tRect = titleEl.getBoundingClientRect();
        const cRect = container.getBoundingClientRect();
        const gap = 8;
        let left = tRect.left - cRect.left;
        const maxLeft = cRect.width - tip.offsetWidth - 8;
        if (left > maxLeft) left = maxLeft;
        if (left < 8) left = 8;
        tip.style.left = `${left}px`;

        let top = tRect.top - cRect.top - tip.offsetHeight - gap;
        if (top < 4) top = tRect.bottom - cRect.top + gap;
        tip.style.top = `${top}px`;
    };
    const hide = () => {
        const tip = titleEl.closest('.yt-timestamps-container')?.querySelector('.yt-title-tooltip');
        if (tip) tip.hidden = true;
    };
    titleEl.addEventListener('mouseenter', show);
    titleEl.addEventListener('mouseleave', hide);
}

// Seconds in a "1:02:03" or "02:03" label.
function clockSeconds(label) {
    return label.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

// A timestamped point, tolerating format drift: optional brackets around the
// time, a hyphen / en-dash / em-dash (or nothing) before the title, and an
// optional ": description". This is what prevents the "sections but no items"
// render when the model swaps the plain hyphen.
const POINT_LINE = /^\[?(\d{1,3}:\d{2}(?::\d{2})?)\]?\s*[-–—]?\s*(.+?)(?::\s*(.+))?$/;

// Take a summary apart: the main point, the claims behind it, the words it
// explains, and the chapter lines.
//
// All of it travels as one text (see toText in summary-validator.js), so every
// path that already carries a summary, such as the render message, the per-video
// cache or a restore after a miniplayer toggle, carries everything with it. Any
// of the first three may be missing, and the list renders on its own.
// A picture's address comes from Wikipedia by way of the service worker. It is
// checked again here, where it is about to be loaded.
function readPicture(line) {
    const hit = /^@picture (\d+)x(\d+) (https:\/\/(?:upload|thumb)\.wikimedia\.org\/\S+) (\S+)$/.exec(line);
    return hit && {
        width: Number(hit[1]), height: Number(hit[2]), src: hit[3],
        page: `https://en.wikipedia.org/wiki/File:${encodeURIComponent(hit[4])}`
    };
}

function readSummary(summaryText) {
    const summary = { lead: null, claims: [], terms: [], lines: [] };
    for (const line of String(summaryText || '').split('\n')) {
        const clean = line.replace(/`+/g, '').trim().replace(/^[-*•]\s+/, '').replace(/\*\*/g, '').trim();
        if (!clean) continue;
        const gist = /^>+\s*(.+?)(?:\s*\[([\d:]+)\])?$/.exec(clean);
        if (gist) {
            if (gist[2]) summary.claims.push({ text: gist[1], time: gist[2] });
            else summary.lead = summary.lead ? `${summary.lead} ${gist[1]}` : gist[1];
            continue;
        }
        // The word before this line is meant in its everyday sense there.
        const plain = /^@plain\s+\[([^\]]+)\]/.exec(clean);
        if (plain) { summary.terms.at(-1)?.plain.push(plain[1]); continue; }
        // The picture of the word before this line, exactly as it was written.
        if (line.startsWith('@picture ')) {
            const picture = readPicture(line);
            if (picture && summary.terms.length) summary.terms.at(-1).picture = picture;
            continue;
        }
        const term = /^@term\s+(?:\[([\d:]+)\]\s*)?([^:]+):\s*(.+)$/.exec(clean);
        if (term) summary.terms.push({ term: term[2].trim(), explanation: term[3].trim(), plain: [],
            ...(term[1] ? { sec: clockSeconds(term[1]) } : {}) });
        else if (!clean.startsWith('@')) summary.lines.push(clean);
    }
    return summary;
}

// The same summary in the shape the live view draws.
function summaryToDraft({ lead, claims, lines }) {
    const sections = [];
    for (const line of lines) {
        if (line.startsWith('#')) { sections.push({ heading: line.replace(/^#+\s*/, ''), points: [] }); continue; }
        const point = POINT_LINE.exec(line);
        if (!point) continue;
        if (!sections.length) sections.push({ heading: null, points: [] });
        sections.at(-1).points.push({ label: point[1], seconds: clockSeconds(point[1]), title: point[2].trim() });
    }
    return { lead, claims: claims.map((c) => ({ text: c.text, seconds: clockSeconds(c.time) })), sections };
}

// The summary as something to paste elsewhere: no marks, and none of the
// explanations, which are not from the video.
function summaryToCopy({ lead, claims, lines }) {
    const overview = [lead, ...claims.map((c) => `${c.text} [${c.time}]`)].filter(Boolean);
    const list = lines.map((line) => line.startsWith('#') ? `\n${line.replace(/^#+\s*/, '')}` : line);
    return [...overview, '', ...list].join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// The overview answers "what is the point of this video?" and is always shown
// whole: a main point, then the claims behind it. Each claim ends in the moment
// it is said, so the answer can be checked by hearing it.
//
// It carries no runtime, reading time or point count. The runtime is on the
// player an inch away, and the rest would restate the list underneath.
function buildOverview({ lead, claims, terms = [] }) {
    const block = document.createElement('div');
    block.className = 'yt-overview';
    // Joins the Quiet skin's entrance cascade at position 0, ahead of the rows.
    block.style.setProperty('--yt-i', 0);

    // Model-generated prose throughout: text nodes, never innerHTML.
    if (lead) {
        const main = document.createElement('h4');
        main.textContent = lead;
        block.appendChild(main);
    }
    if (claims.length) {
        const body = document.createElement('p');
        for (const { text, time } of claims) {
            const seconds = clockSeconds(time);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'yt-claim-time';
            btn.textContent = clockLabel(seconds);
            btn.title = 'Hear it in the video';
            btn.setAttribute('aria-label', `Play from ${clockLabel(seconds)}`);
            btn.addEventListener('click', () => {
                const video = summaryVideo();
                if (!video) return;
                video.currentTime = seconds;
                if (video.paused) video.play()?.catch?.(() => {});
            });
            // The last word and its time never part company at a line end.
            // Nor do the words of a name that ends the sentence, or its aside
            // would have nothing whole to be found in.
            let cut = text.lastIndexOf(' ') + 1;
            for (const { term } of terms) {
                const hit = findTerm(text, term);
                if (hit && hit.index < cut && hit.index + hit[0].length > cut) cut = hit.index;
            }
            const tail = document.createElement('span');
            tail.append(text.slice(cut), btn);
            // A long name has to be able to wrap in a narrow panel.
            if (text.length - cut > 24) tail.style.whiteSpace = 'normal';
            body.append(text.slice(0, cut), tail, ' ');
        }
        block.appendChild(body);
        _asideBoxes.push({ box: body, where: 'overview', put: (note) => body.after(note) });
        block.addEventListener('keydown', closeTermOnEscape);
    }
    return block;
}

// --- Asides ------------------------------------------------------------------
//
// A name or word with background behind it is underlined, once in the overview
// and once in each point that uses it, since points are opened one at a time and
// in any order. Pressing it opens the aside under the text. An aside is the AI's
// own knowledge, the one thing here that isn't from the video, and says so.

let _openTerm = null;

function closeTerm(focusWord) {
    if (!_openTerm) return;
    const { word, note } = _openTerm;
    _openTerm = null;
    note.remove();
    word.setAttribute('aria-expanded', 'false');
    if (focusWord) word.focus({ preventScroll: true });
}

function openTerm(word, linked, put) {
    // As it is now: the check may have finished since the word was linked.
    const entry = _asides.get(linked.term) || linked;
    const { term, explanation } = entry;
    closeTerm();
    const note = document.createElement('div');
    note.className = 'yt-term-note';
    note.setAttribute('role', 'note');
    const name = document.createElement('b');
    name.textContent = term;
    const source = document.createElement('small');
    source.textContent = 'An aside from AI, not said in the video';
    const text = document.createElement('span');
    text.textContent = explanation;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'yt-term-close';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Close aside');
    close.addEventListener('click', () => closeTerm(true));
    note.append(name, text, source, close);
    drawAsidePicture({ box: note, before: text, label: source }, entry, { on: _panelPrefs.asidePictures, wait: true });
    put(note);
    word.setAttribute('aria-expanded', 'true');
    _openTerm = { word, note, entry };
    // Bring the note into the panel's own view, never scrolling the page.
    const body = note.closest('.yt-accordion-body');
    if (body) {
        body.scrollTop += Math.max(0,
            note.getBoundingClientRect().bottom + 16 - body.getBoundingClientRect().bottom);
    }
}

// The same reading as findTerm in summary-validator.js: spacing, hyphens and a
// plural s may differ, but "Lean" the language is never "lean" the verb.
const isUpper = (text) => text[0] !== text[0].toLowerCase();
function findTerm(text, term) {
    const whole = new RegExp(`(?<![\\p{L}\\p{N}])${
        term.replace(/(?<=\p{L}{3})s$/u, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s\p{Pd}]+/gu, '[\\s\\p{Pd}]+')
    }s?(?![\\p{L}\\p{N}])`, 'giu');
    for (const hit of text.matchAll(whole)) {
        if (/[\s\p{Pd}]/u.test(term) || isUpper(hit[0]) === isUpper(term)) return hit;
        if (!isUpper(term) && /(^|[.!?:]\s+["'“‘]?)$/.test(text.slice(0, hit.index))) return hit;
    }
    return null;
}

const longestFirst = (terms) => [...terms].sort((a, b) => b.term.length - a.term.length);

// Turn the first use of each term in `box` into a button. `terms` is longest
// first, so "soft power index" is not taken by "soft power". `put` places the
// opened aside. Returns the terms it found.
function linkTerms(box, terms, put) {
    const linked = new Set();
    for (const entry of terms) {
        const node = [...box.childNodes].flatMap((n) => (n.nodeName === 'SPAN' ? [...n.childNodes] : [n]))
            .find((n) => n.nodeType === Node.TEXT_NODE && findTerm(n.data, entry.term));
        if (!node) continue;
        const found = findTerm(node.data, entry.term);
        const rest = node.splitText(found.index);
        rest.data = rest.data.slice(found[0].length);
        rest.before(termButton(found[0], entry, put));
        linked.add(entry);
    }
    return linked;
}

function termButton(text, entry, put) {
    const word = document.createElement('button');
    word.type = 'button';
    word.className = 'yt-term';
    word.textContent = text;
    word.title = 'What is this?';
    word.setAttribute('aria-expanded', 'false');
    word.addEventListener('click', () => {
        if (_openTerm?.word === word) closeTerm();
        else openTerm(word, entry, put);
    });
    return word;
}

// Words said during a point that its text never uses. They come up by themselves
// as they are said, and this is where to find them afterwards.
function listTerms(box, entries, put) {
    if (!entries.length) return;
    const line = document.createElement('div');
    line.className = 'yt-more-on';
    line.append('More on ');
    entries.forEach((entry, i) => line.append(...(i ? [', '] : []), termButton(entry.term, entry, put)));
    box.append(line);
    // A point that was only a title now has something to open.
    const button = box.previousElementSibling?.querySelector('.yt-expand-btn');
    if (button) button.style.visibility = '';
}

// Every text on screen that asides are linked in, so that they can be linked
// again when the checked ones arrive (see aside-checker.js).
let _asideBoxes = [];
let _asides = new Map();   // term -> the aside as it is now
let _asideRequest = null;

function linkAsides(terms) {
    _asides = new Map(terms.map((t) => [t.term, t]));
    const ordered = longestFirst(terms);
    // Which point each word is said in: the last one that has begun by then.
    const rows = _asideBoxes.filter(({ where }) => where !== 'overview');
    const saidIn = new Map(rows.map(({ box }) => [box, []]));
    for (const term of [...terms].filter((t) => Number.isFinite(t.sec)).sort((a, b) => a.sec - b.sec)) {
        const row = rows.reduce((best, r) => (clockSeconds(r.where) <= term.sec + 0.35 ? r : best), rows[0]);
        if (row) saidIn.get(row.box).push(term);
    }
    for (const { box, where, put } of _asideBoxes) {
        // An aside being read stays put, unless it turned out to be wrong.
        const open = _openTerm && box.contains(_openTerm.word) ? _openTerm : null;
        if (open) {
            const same = terms.some((t) => t.term === open.entry.term && t.explanation === open.entry.explanation && !t.plain.includes(where));
            if (same) continue;
            closeTerm();
        }
        box.querySelector('.yt-more-on')?.remove();
        for (const word of box.querySelectorAll('.yt-term')) word.replaceWith(word.textContent);
        box.normalize();
        const linked = linkTerms(box, ordered.filter((t) => !t.plain.includes(where)), put);
        listTerms(box, (saidIn.get(box) || []).filter((t) => !linked.has(t)), put);
    }
}

// The check can also put right a name the captions misheard ("Quen" for Qwen).
// The points and their order are the same, so only the words that changed are
// drawn again, and an open point stays open.
const pointLines = ({ lines }) => lines.map((line) => line.match(POINT_LINE)).filter(Boolean);
const headingLines = ({ lines }) => lines.filter((line) => line.startsWith('#')).map((line) => line.substring(1).trim());

// The short version names its clips after the points. Returns whether any of the
// text around the asides changed.
function respellClips(plans, before, after) {
    const words = (text) => String(text).split('\n').filter((line) => !/^@(?:term|plain|picture)\b/.test(line)).join('\n');
    if (words(before) === words(after)) return false;
    const now = pointLines(readSummary(after));
    const names = new Map(pointLines(readSummary(before)).map((point, i) => [point[2].trim(), now[i]?.[2].trim()]));
    for (const { clips } of plans || []) {
        for (const clip of clips) clip.title = names.get(clip.title) || clip.title;
    }
    return true;
}

function respellPanel(before, after) {
    const list = document.querySelector('.yt-timestamps-list');
    const [was, now] = [pointLines(before), pointLines(after)];
    const rows = [...list?.querySelectorAll('.yt-timestamp-item') || []];
    if (!list || was.length !== now.length || rows.length !== now.length) return;
    const names = headingLines(after);
    list.querySelectorAll('.yt-section-header').forEach((node, i) => {
        if (names[i] && node.textContent !== names[i]) node.textContent = names[i];
    });
    rows.forEach((row, i) => {
        const title = now[i][2].trim();
        const text = (now[i][3] || '').trim();
        if (title !== was[i][2].trim()) {
            row.querySelector('.yt-title').textContent = title;
            row.querySelector('.yt-time').setAttribute('aria-label', `Play from ${now[i][1]}, ${title}`);
            row.querySelector('.yt-expand-btn').setAttribute('aria-label', `Details: ${title}`);
        }
        if (text === (was[i][3] || '').trim()) return;
        const { box } = _asideBoxes.filter(({ where }) => where !== 'overview')[i];
        if (_openTerm && box.contains(_openTerm.word)) closeTerm();
        box.textContent = text;
    });
    const said = ({ lead, claims }) => JSON.stringify([lead, claims]);
    const overview = list.querySelector('.yt-overview');
    if (!overview || said(before) === said(after)) return;
    if (_openTerm && overview.contains(_openTerm.word)) closeTerm();
    _asideBoxes = _asideBoxes.filter(({ where }) => where !== 'overview');
    const fresh = buildOverview(after);
    for (const part of ['h4', 'p']) {
        const next = fresh.querySelector(part);
        if (next) overview.querySelector(part)?.replaceWith(next);
    }
}

function updateAsides({ videoId, requestId, data }) {
    const kept = _summaryCache[videoId];
    if (!requestId || kept?.meta?.requestId !== requestId) return;
    const before = kept.text;
    kept.text = data;
    const renamed = respellClips(kept.meta.highlights, before, data);
    if (_asideRequest !== requestId) return;
    const { terms } = readSummary(data);
    if (renamed) respellPanel(readSummary(before), readSummary(data));
    linkAsides(terms);
    _liveAsides?.setAsides(terms);
}

// Live asides: the same asides, coming up as their words are said (live-asides.js).
const asidePrefs = () => ({ place: _panelPrefs.asidePlace, style: _panelPrefs.asideStyle, met: _panelPrefs.asideMet, pictures: _panelPrefs.asidePictures });

function startLiveAsides({ panel, body, points, terms, videoId }) {
    const keep = (name, value) => {
        writePanelPref(name, value);
        _liveAsides?.setPrefs(asidePrefs());
    };
    _liveAsides = mountLiveAsides({
        panel, body, points, prefs: asidePrefs(),
        isCurrent: () => videoId === getCurrentVideoId(),
        onStyle: (style) => keep('asideStyle', style),
        onMet: () => keep('asideMet', true),
        onSettings: () => {
            try { chrome.runtime.sendMessage({ action: 'OPEN_OPTIONS', view: 'asides' }); } catch { /* The extension was reloaded. */ }
        }
    });
    _liveAsides.setAsides(terms);
    if (_pbVideo) _liveAsides.follow(_pbVideo);
}

function closeTermOnEscape(e) {
    if (e.key !== 'Escape' || !_openTerm) return;
    e.stopPropagation();
    closeTerm(true);
}

// Copies what is being read, the summary or the takeaways, and says so on itself.
// `read` gives the text as it is when pressed: names in it may have been put
// right since it was drawn.
function buildCopyButton(read) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'yt-icon-btn yt-copy-btn';
    let timer = null;
    const show = (icon, label, state) => {
        btn.innerHTML = icon;
        btn.title = label;
        btn.setAttribute('aria-label', label);
        btn.classList.toggle('yt-copied', state === 'done');
    };
    const idle = () => show(COPY_SVG, 'Copy');
    idle();
    btn.addEventListener('click', (e) => {
        // The header behind it collapses the panel.
        e.stopPropagation();
        writeClipboardText(read())
            .then(() => show(CHECK_SVG, 'Copied', 'done'))
            .catch(() => show(ALERT_SVG, 'Copy failed'))
            .then(() => { clearTimeout(timer); timer = setTimeout(idle, 1600); });
    });
    return btn;
}

// Write the summary on screen again, at `level`. The one it replaces stays in
// the cache until the new one arrives, so a failure can offer the way back.
function rewriteSummary(container, level) {
    _activeRequest = null;
    // Saved first, so the panel drawn next reads it back.
    writePanelPref('summaryLength', level);
    renderEmptyState(container);
    _pendingDetail = level;
    runAnalysis();
}

// Function to render timestamps UI from processed data
// `meta` describes the request that produced this summary: which video, detail
// level and model. It is what the cache key and the header badge are taken from,
// instead of from the URL and the global settings at render time.
function renderTimestampsUI(summaryText, meta) {
    const request = meta || null;
    // Cache the summary for restoration across DOM rebuilds (e.g. miniplayer toggle)
    cacheSummary(request?.videoId || getCurrentVideoId(), summaryText, request);

    // The live view finishes what it is showing, then calls back here.
    if (_live) {
        _live.finish(summaryToDraft(readSummary(summaryText)), () => {
            _live = null;
            renderTimestampsUI(summaryText, meta);
        });
        return;
    }

    // This function will build the UI for timestamps
    const container = document.querySelector('.yt-timestamps-container');
    if (!container) return;
    
    // Clear existing content and invalidate cached DOM references. The playback
    // tracker holds listeners on the player and on the old scroll container, so
    // it has to be released before either goes away.
    stopPlaybackTracking();
    container.innerHTML = '';
    _invalidateCache();
    container.classList.add('yt-has-summary');
    
    // Reset expanded accordion tracking
    _expandedAccordion = null;
    _expandedAccordionBtn = null;
    _openTerm = null;
    _asideBoxes = [];
    _asideRequest = request?.requestId || null;
    
    // Create panel elements
    const panel = document.createElement('div');
    panel.className = 'yt-timestamps-panel';
    
    const panelHeader = document.createElement('div');
    panelHeader.className = 'yt-timestamps-panel-header';
    panelHeader.style.cursor = 'pointer';
    
    const headerLeft = document.createElement('div');
    headerLeft.className = 'yt-timestamps-header-left';

    const headerTitle = document.createElement('h3');
    headerTitle.className = 'yt-timestamps-panel-header-title';
    headerTitle.textContent = 'Timestamped Summary';

    const summary = readSummary(summaryText);
    const generated = DETAIL_OPTIONS.findIndex((o) => o.value === request?.length);
    headerLeft.appendChild(headerTitle);
    headerLeft.appendChild(buildDetailChip({
        level: generated === -1 ? storedDetailIndex() : generated,
        writer: request?.writer || request?.modelId,
        onRewrite: (level) => rewriteSummary(container, level)
    }));

    const toggleIcon = document.createElement('span');
    toggleIcon.className = 'yt-accordion-toggle-icon';
    toggleIcon.textContent = '›';

    toggleIcon.title = 'Collapse';
    toggleIcon.setAttribute('aria-expanded', 'true');
    pressable(toggleIcon, 'Summary');

    panelHeader.appendChild(headerLeft);
    panelHeader.appendChild(buildCopyButton(() => {
        const takeaways = _takeawaysView?.reading();
        return takeaways ? takeawaysToCopy(takeaways.data, takeaways.level)
            : summaryToCopy(readSummary(_summaryCache[request?.videoId || getCurrentVideoId()]?.text || summaryText));
    }));
    panelHeader.appendChild(toggleIcon);
    panel.appendChild(panelHeader);
    
    // Create panel content (accordion body)
    const panelContent = document.createElement('div');
    panelContent.className = 'yt-timestamps-panel-content yt-accordion-body';
    
    const timestampsList = document.createElement('div');
    timestampsList.className = 'yt-timestamps-list';

    let overview = null;
    if (summary.lead || summary.claims.length) {
        overview = buildOverview(summary);
        timestampsList.appendChild(overview);
    }
    let itemCount = 0;
    // {sec, el} for every rendered point, handed to the playback tracker once
    // the panel is in the document.
    const playbackPoints = [];
    // Render order index, set as a CSS custom property on each section header
    // and row. Classic ignores it; the Quiet skin uses it to stagger the
    // entrance cascade when a summary first renders. Index 0 is reserved for
    // the overview, which leads the cascade.
    let orderIndex = 1;

    // Each section is its own box: a name stays at the top while its points
    // scroll by and leaves with the last of them, however many lines it takes.
    let rows = null;
    const openSection = (name) => {
        const section = document.createElement('div');
        section.className = 'yt-section';
        rows = document.createElement('div');
        rows.className = 'yt-section-rows';
        if (name) section.appendChild(name);
        section.appendChild(rows);
        timestampsList.appendChild(section);
    };

    summary.lines.forEach(cleanLine => {
        // readSummary has already normalized the common LLM formatting drift
        // that would otherwise drop valid points: code fences/backticks, a
        // leading list bullet, and markdown bold markers.
        if (cleanLine.startsWith('#')) {
            const sectionHeader = document.createElement('div');
            sectionHeader.className = 'yt-section-header';
            sectionHeader.textContent = cleanLine.substring(1).trim();
            sectionHeader.style.setProperty('--yt-i', orderIndex++);
            openSection(sectionHeader);
            return;
        }

        const timeMatch = cleanLine.match(POINT_LINE);
        if (timeMatch) {
            const time = timeMatch[1];
            const title = timeMatch[2].trim();
            const description = (timeMatch[3] || '').trim();
            itemCount++;
            const sec = clockSeconds(time);
            
            const tsDiv = document.createElement('div');
            tsDiv.className = 'yt-timestamp-item';
            tsDiv.style.setProperty('--yt-i', orderIndex++);

            const glowBorder = document.createElement('div');
            glowBorder.className = 'yt-glow-border';
            tsDiv.appendChild(glowBorder);
            
            const timeLabel = document.createElement('span');
            timeLabel.className = 'yt-time-label';
            // The title comes from the model, so it is inserted as text: build the
            // spans here rather than interpolating into innerHTML, or a title
            // containing angle brackets would be parsed as markup.
            const timeWrap = document.createElement('span');
            timeWrap.className = 'yt-time';
            const timeTextEl = document.createElement('span');
            timeTextEl.className = 'yt-time-text';
            timeTextEl.textContent = time;
            timeWrap.appendChild(timeTextEl);

            const titleEl = document.createElement('span');
            titleEl.className = 'yt-title';
            titleEl.textContent = title;

            timeLabel.appendChild(timeWrap);
            timeLabel.appendChild(document.createTextNode(' '));
            timeLabel.appendChild(titleEl);
            attachTitleTooltip(titleEl);
            pressable(timeWrap, `Play from ${time}, ${title}`);
            
            const expandBtn = document.createElement('span');
            expandBtn.textContent = '+';
            expandBtn.className = 'yt-expand-btn';
            expandBtn.setAttribute('aria-expanded', 'false');
            pressable(expandBtn, `Details: ${title}`);
            // A point that is only a title has nothing to open.
            if (!description) expandBtn.style.visibility = 'hidden';
            
            tsDiv.appendChild(timeLabel);
            tsDiv.appendChild(expandBtn);
            
            const accordionContent = document.createElement('div');
            accordionContent.className = 'yt-accordion-content';
            accordionContent.textContent = description;
            _asideBoxes.push({ box: accordionContent, where: time, put: (note) => accordionContent.append(note) });
            accordionContent.addEventListener('keydown', closeTermOnEscape);
            
            expandBtn.onclick = e => {
                e.stopPropagation();
                closeTerm();

                const scrollContainer = panelContent;

                // Single source of truth: is THIS item the one currently open?
                // (No per-button flag — a stale one caused switches to take two clicks.)
                const wasExpanded = _expandedAccordion === accordionContent;

                // Case 1: clicking the already-open item → toggle it closed (animated).
                if (wasExpanded) {
                    accordionContent.classList.remove('expanded');
                    expandBtn.textContent = '+';
                    expandBtn.classList.remove('yt-open');
                    expandBtn.setAttribute('aria-expanded', 'false');
                    tsDiv.classList.remove('yt-row-open');
                    _expandedAccordion = null;
                    _expandedAccordionBtn = null;
                    return;
                }

                // Case 2: a different item is open → collapse it instantly (no
                // transition), anchoring scroll so the clicked row doesn't jump.
                if (_expandedAccordion) {
                    const oldAccordion = _expandedAccordion;

                    // Capture position before instant collapse
                    const yBefore = tsDiv.getBoundingClientRect().top;

                    // Disable transition, collapse, force reflow
                    oldAccordion.style.setProperty('transition', 'none', 'important');
                    oldAccordion.classList.remove('expanded');
                    oldAccordion.offsetHeight; // force reflow

                    // Re-enable transition
                    oldAccordion.style.removeProperty('transition');

                    // Correct scroll to keep tsDiv visually anchored
                    const yAfter = tsDiv.getBoundingClientRect().top;
                    scrollContainer.scrollTop += (yAfter - yBefore);

                    if (_expandedAccordionBtn) {
                        _expandedAccordionBtn.textContent = '+';
                        _expandedAccordionBtn.classList.remove('yt-open');
                        _expandedAccordionBtn.setAttribute('aria-expanded', 'false');
                        const oldRow = _expandedAccordionBtn.closest('.yt-timestamp-item');
                        if (oldRow) oldRow.classList.remove('yt-row-open');
                    }
                }

                // Case 3 (falls through from 2, or nothing was open): open this item.
                accordionContent.classList.add('expanded');
                expandBtn.textContent = '−';
                expandBtn.classList.add('yt-open');
                expandBtn.setAttribute('aria-expanded', 'true');
                tsDiv.classList.add('yt-row-open');
                _expandedAccordion = accordionContent;
                _expandedAccordionBtn = expandBtn;
            };
            
            // Hover background is handled by the CSS `:hover` rule so it stays
            // theme-aware; here we only toggle the red glow overlay.
            tsDiv.onmouseover = () => { glowBorder.style.opacity = '1'; };
            tsDiv.onmouseout = () => { glowBorder.style.opacity = '0'; };
            tsDiv.onclick = () => {
                const video = summaryVideo();
                if (video) video.currentTime = sec;
                // Quiet-skin seek confirmation: restart the row's pulse overlay
                // (remove + reflow re-triggers the ::before animation). No-op in
                // Classic, which has no styles for this class.
                tsDiv.classList.remove('yt-seek-pulse');
                void tsDiv.offsetWidth;
                tsDiv.classList.add('yt-seek-pulse');
            };
            
            playbackPoints.push({ sec, el: tsDiv });

            if (!rows) openSection();
            rows.append(tsDiv, accordionContent);
        }
    });

    // Safety net: if the model returned section headers but not a single
    // parseable point, note it — but only its shape. The summary is the content
    // of someone's video, sometimes a members-only one, and the page console is
    // shared with YouTube and every other extension on the tab.
    if (itemCount === 0) {
        console.warn(`[yt-timestamps] No timestamp items parsed from a ${summaryText.length}-character summary.`);
    }

    panelContent.appendChild(timestampsList);
    panel.appendChild(panelContent);
    container.appendChild(panel);

    // A summary nobody asked for, such as the walkthrough's, has no takeaways.
    const videoId = request?.videoId || getCurrentVideoId();
    const takeaways = request?.takeaways !== false && videoId
        ? mountTakeaways({ panel, body: panelContent, list: timestampsList, videoId }) : null;

    _lastAppliedHeight = 0;
    applyPlayerHeight();
    observePlayerResize();

    linkAsides(summary.terms);

    // Follow the playhead. Needs the panel measured and in the document: the
    // dock hangs off the header's height, and deciding whether the current row
    // is on screen means reading real rectangles.
    startPlaybackTracking(playbackPoints, panel, panelContent);
    // Only now: starting to follow the playhead ends whatever was there before.
    _takeawaysView = takeaways;
    startLiveAsides({ panel, body: panelContent, points: playbackPoints, terms: summary.terms, videoId });
    if (request?.highlights?.length) {
        _shortVersion = mountShortVersion({
            plans: request.highlights, points: playbackPoints,
            videoId, panel, body: panelContent
        });
        if (!overview) {
            overview = buildOverview({ lead: null, claims: [] });
            timestampsList.prepend(overview);
        }
        overview.appendChild(_shortVersion.link);
    }

    // Accordion toggle for the entire summary
    let isSummaryExpanded = true;
    panelHeader.addEventListener('click', () => {
        isSummaryExpanded = !isSummaryExpanded;
        if (isSummaryExpanded) {
            panelContent.classList.remove('collapsed');
            toggleIcon.classList.remove('collapsed');
        } else {
            panelContent.classList.add('collapsed');
            toggleIcon.classList.add('collapsed');
        }
        toggleIcon.setAttribute('aria-expanded', String(isSummaryExpanded));
        toggleIcon.title = isSummaryExpanded ? 'Collapse' : 'Expand';
        // A collapsed panel is only its header; the dock has nothing to point at.
        syncPlaybackDock();
    });
}

// Export functions for use in other modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    injectSidebar,
    renderTimestampsUI,
    updateGenerateButton,
    noteAnalysisProgress
  };
}
