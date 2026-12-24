// scripts/video-details.js
//
// The video's own title and description, sent along with the transcript. Speech
// recognition mishears names and jargon, and the uploader has usually spelled
// them out right under the player.
//
// Best effort throughout: a summary never waits on this for long and never
// fails because of it. Without details the request is the transcript alone.

// YouTube allows 5,000 characters. What matters is near the top; the rest is
// mostly credits and links, and every part of a long video carries a copy.
const MAX_TITLE = 300;
const MAX_DESCRIPTION = 3000;
const READ_TIMEOUT_MS = 1500;

// Passed to chrome.scripting.executeScript in MAIN world, so it must stay
// self-contained: injected functions do not retain their module scope.
export function readPlayerDetails(videoId) {
  const onPage = location.pathname === '/watch' &&
    new URLSearchParams(location.search).get('v') === videoId;
  if (!videoId || !onPage) return null;
  // YouTube keeps the previous video's data around while it navigates, so each
  // source only counts when it names the video that was asked for.
  const sources = [
    () => document.getElementById('movie_player')?.getPlayerResponse?.(),
    () => document.querySelector('ytd-watch-flexy')?.playerData,
    () => window.ytInitialPlayerResponse
  ];
  for (const source of sources) {
    try {
      const details = source()?.videoDetails;
      if (details?.videoId === videoId) {
        return { title: details.title, description: details.shortDescription };
      }
    } catch { /* Player still loading: try the next source. */ }
  }
  return null;
}

const text = (value) => (typeof value === 'string' ? value : '');

// Links say nothing about the video. Chapter times go too, keeping the chapter
// names: they need not match any transcript line, and a model that copies one
// loses that point to the timestamp check.
function cleanDescription(raw) {
  const clean = text(raw)
    .replace(/\b(?:https?:\/\/|www\.)\S+/gi, '')
    .replace(/[([]?\b\d{1,3}:\d{2}(?::\d{2})?\b[)\]]?/g, '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').replace(/^[\s\-–—:|•]+|[\s\-–—|•]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (clean.length <= MAX_DESCRIPTION) return clean;
  // End on a whole line or word rather than halfway through a name.
  const cut = clean.slice(0, MAX_DESCRIPTION);
  return cut.slice(0, Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf(' '), MAX_DESCRIPTION - 200)).trim();
}

export function cleanVideoDetails(raw) {
  const title = text(raw?.title).replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
  const description = cleanDescription(raw?.description);
  return title || description ? { title, description } : null;
}

export async function getVideoDetails(tabId, videoId, { timeout = READ_TIMEOUT_MS } = {}) {
  let timer;
  try {
    const results = await Promise.race([
      chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        world: 'MAIN',
        func: readPlayerDetails,
        args: [videoId]
      }),
      new Promise((resolve) => { timer = setTimeout(resolve, timeout, null); })
    ]);
    return cleanVideoDetails(results?.[0]?.result);
  } catch (err) {
    console.warn('Could not read the video title and description:', err?.message);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
