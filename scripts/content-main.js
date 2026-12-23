// scripts/content-main.js

// Global state
let currentVideoId = null;
// Reuse the current page's captions for an optional edit. Cleared on
// navigation, never written to extension storage.
let pageTranscript = null;

// Initialize
function initApp() {
    window.addEventListener('yt-navigate-start', resetSidebar);
    window.addEventListener('yt-navigate-finish', handleNavigation);

    // Settings live in chrome.storage.local alongside every API key, and that
    // store is closed to content scripts. So the panel is told about changes
    // rather than watching for them: the background sends PREFS_CHANGED (handled
    // below) with the display preferences and a single "is anything configured"
    // boolean, and nothing secret crosses into the page.

    // Initial check
    handleNavigation();
}

function resetSidebar() {
    pageTranscript = null;
    // Fires on yt-navigate-start, before the new page settles: whatever is being
    // generated was started for the video being left, so stop it here rather
    // than letting it finish into a panel that no longer belongs to it.
    if (typeof cancelActiveRequest === 'function') {
        cancelActiveRequest('navigation');
    }
    if (typeof disconnectPlayerObserver === 'function') {
        disconnectPlayerObserver();
    }
    // The tracker holds listeners on the outgoing video element; release them
    // before YouTube swaps it for the next one.
    if (typeof stopPlaybackTracking === 'function') {
        stopPlaybackTracking();
    }
    const container = document.querySelector('.yt-timestamps-container');
    if (container) container.remove();
    if (typeof _invalidateCache === 'function') {
        _invalidateCache();
    }
}

function handleNavigation() {
    const videoId = new URLSearchParams(window.location.search).get('v');
    if (!videoId) {
        currentVideoId = null;
        return;
    }
    if (videoId !== currentVideoId) {
        pageTranscript = null;
        // Covers the SPA navigations that don't fire yt-navigate-start.
        if (typeof cancelActiveRequest === 'function') {
            cancelActiveRequest('navigation');
        }
        currentVideoId = videoId;
        if (typeof clearSummaryCache === 'function') {
            clearSummaryCache(currentVideoId);
        }
    }
    // Always re-inject if sidebar is missing (handles miniplayer toggle, SPA nav, etc.)
    observeDOM();
}

initApp();

async function transcriptFor(request) {
    const { videoId, editId } = request;
    if (!editId) {
        const result = await extractTranscript(videoId);
        if (result.success && videoId === getCurrentVideoId()) pageTranscript = { videoId, result };
        return result;
    }
    const current = () => _highlights?.isEditing(editId) && getCurrentVideoId() === videoId;
    const stale = { success: false, code: 'video_changed' };
    if (!current()) return stale;
    let result = pageTranscript?.videoId === videoId ? pageTranscript.result : null;
    if (!result?.timings) {
        // Prefer already-loaded subsecond captions. Never let a partial track
        // replace a full transcript just because it has finer timing.
        const captured = await chrome.runtime.sendMessage({
            action: 'GET_PLAYER_CAPTIONS', videoId, capturedOnly: true
        }).catch(() => null);
        if (!current()) return stale;
        const precise = captured?.success && YTCutPlanner.source(captured);
        const original = result && YTCutPlanner.source(result);
        if (precise?.length && (!original?.length ||
            (precise[0].start <= original[0].start + 10 && precise.at(-1).end >= original.at(-1).end - 10))) {
            result = captured;
        }
    }
    if (!result) result = await extractTranscript(videoId);
    if (!current()) return stale;
    if (!result.success) return result;
    const video = summaryVideo();
    const duration = video && !video.closest('.ad-showing, .ad-interrupting') && Number.isFinite(video.duration)
        ? video.duration : undefined;
    const source = { ...result, duration };
    const editSource = YTCutPlanner.source(source);
    pageTranscript = { videoId, result, editSource };
    _highlights.setSource(editSource);
    return source;
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'CONDENSED_PROGRESS') {
        if (request.videoId === getCurrentVideoId() && _highlights?.isEditing(request.requestId)) {
            _highlights.progress(request.message);
        }
        sendResponse({ success: true });
        return;
    }
    if (request.action === "GET_TRANSCRIPT") {
        // The request names the video it was started for; extraction refuses to
        // answer for a different one rather than returning the wrong transcript.
        transcriptFor(request)
            .then(result => sendResponse(result))
            .catch(err => sendResponse({ success: false, error: err.message }));
        return true;
    } else if (request.action === "RENDER_TIMESTAMPS") {
        // A result belongs to the video and the generation it was made for.
        // Rendering unconditionally is how a summary of video A used to end up
        // attached to video B when the user navigated while it was running.
        if (typeof isCurrentGeneration === 'function' && !isCurrentGeneration(request)) {
            sendResponse({ success: false, stale: true });
            return true;
        }
        try {
            renderTimestampsUI(request.data, request.meta);
            sendResponse({ success: true });
        } catch (err) {
            sendResponse({ success: false, error: err.message });
        }
        return true;
    } else if (request.action === "PROGRESS_UPDATE") {
        if (typeof isCurrentGeneration === 'function' && !isCurrentGeneration(request)) {
            sendResponse({ success: false, stale: true });
            return true;
        }
        // Forward progress is proof the run is alive: it re-arms the panel's
        // idle timeout, so a long video summarised in several parts is not cut
        // off partway through for taking longer than one call's worth of time.
        if (typeof noteAnalysisProgress === 'function') noteAnalysisProgress();
        // A heartbeat from a streaming reply: proof of life, nothing to show.
        if (request.phase === 'alive') {
            sendResponse({ success: true });
            return true;
        }
        if (typeof updateGenerateButton === 'function') {
            // 'error' carries the classified payload from scripts/errors.js;
            // 'calling_api' may carry a message naming the part in progress.
            updateGenerateButton(request.phase, request.error ?? request.message);
        }
        sendResponse({ success: true });
        return true;
    } else if (request.action === "PREFS_CHANGED") {
        // A key saved on the settings page, an appearance override, or the
        // Detail default changing in another tab. Re-theme, re-skin, and flip
        // the primary button between "Generate summary" and "Add API key".
        if (typeof applyPanelPrefs === 'function') {
            applyPanelPrefs(request.prefs);
        }
        sendResponse({ success: true });
        return true;
    }
});
