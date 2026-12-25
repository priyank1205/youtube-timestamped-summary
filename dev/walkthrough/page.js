// Stands in for YouTube and the extension's worker, around the real panel and the real video.
const query = new URLSearchParams(location.search), $id = (i) => document.getElementById(i);
const LOOKS = [['quiet', 'Refined'], ['glow', 'Glow'], ['ink', 'Ink'], ['studio', 'Studio'], ['cards', 'Cards'], ['marker', 'Marker']];
let TOUR = null;
const NEXT = [
  { key: 'french', id: 'PBn7iWzrKoI', title: 'What caused the French Revolution? - Tom Mullaney', by: 'TED-Ed', long: '5:39', note: '5 min 39 s' },
  { key: 'lex', id: ASIDE_DEMOS.lex.id, title: ASIDE_DEMOS.lex.title, by: 'Lex Fridman', long: '2:33:49', note: '2 h 34 min' }
];
const setQuery = (k, v) => { v == null ? query.delete(k) : query.set(k, v); history.replaceState(null, '', `?${query}`); };
if (query.get('theme') === 'light') document.documentElement.removeAttribute('dark');
const prefs = { skin: 'quiet', theme: query.get('theme') || 'dark', summaryLength: 'standard', providerReady: true, asidePlace: 'off', asideStyle: 'word', asideMet: true };
let onGenerate = null, player = null, now = null;
window.chrome = { runtime: { lastError: null, onMessage: { addListener() {} }, sendMessage: (msg, cb) => setTimeout(() => {
  if (msg.action === 'SET_PANEL_PREF') prefs[msg.name] = msg.value; if (msg.action === 'START_ANALYSIS') return onGenerate?.(msg, cb);
  if (msg.action === 'GET_DETAIL_ESTIMATE') return import('../../scripts/constants.js').then((m) => cb?.(m.detailEstimate(msg.durationMinutes)));
  cb?.(msg.action === 'GET_PANEL_PREFS' ? { ...prefs } : { success: true });
}) } };
const video = document.createElement('video'), ask = (n, f) => { try { return player?.[n]?.() ?? f; } catch { return f; } }; let sought = null;
Object.defineProperties(video, { currentTime: { get: () => sought ?? ask('getCurrentTime', 0), set: (t) => { sought = t; player?.seekTo?.(t, true); video.dispatchEvent(new Event('seeking')); setTimeout(() => { sought = null; video.dispatchEvent(new Event('seeked')); }, 700); } }, duration: { get: () => now.seconds }, readyState: { get: () => 4 }, paused: { get: () => ![1, 3].includes(ask('getPlayerState', -1)) }, playbackRate: { get: () => 1 } });
video.play = async () => player?.playVideo?.(); video.pause = () => player?.pauseVideo?.(); video.hidden = true; $id('movie_player').append(video); let was = true;
setInterval(() => { if (video.paused !== was) { was = video.paused; video.dispatchEvent(new Event(was ? 'pause' : 'play')); } if (!was) video.dispatchEvent(new Event('timeupdate')); }, 200);
window.onYouTubeIframeAPIReady = () => { const p = new YT.Player('yt', { videoId: TOUR.id, playerVars: { rel: 0, playsinline: 1, autoplay: 1, mute: 1, start: 4, controls: 0, iv_load_policy: 3 }, events: { onReady: () => { player = p; p.mute(); p.playVideo(); }, onStateChange: () => [0, 400, 1200].forEach((ms) => setTimeout(() => { try { p.unloadModule('captions'); p.setOption('captions', 'track', {}); } catch {} }, ms)) } }); };
const label = (v, by, seen) => { $id('title').textContent = v; $id('who').textContent = by; $id('seen').textContent = seen; };
async function boot() {
  TOUR = now = (await import('../../scripts/tour.js')).TOUR; setQuery('v', TOUR.id); const join = wkConnect(await fakeLink(query));
  // The tour picks its own light for Glow and Marker; its thumbnail is a rust-colored map.
  const readColor = window.readVideoColor; window.readVideoColor = async (...a) => now === TOUR ? { hue: 232, second: 268, strength: 0.85 } : readColor?.(...a);
  label(TOUR.title, 'NASA Goddard', '3.9M views'); setPanelSkinPref(prefs.skin); setPanelThemePref(prefs.theme); injectSidebar($id('secondary')); for (let i = 0; i < 60 && !document.querySelector('.yt-timestamps-container'); i++) await wkWait(25);
  const panel = document.querySelector('.yt-timestamps-container'); if (query.has('at')) await wkWait(1200);
  for (const n of NEXT) { const b = wkEl('<button type="button"><span><em></em></span><span><b></b><small></small></span></button>'); b.firstElementChild.style.backgroundImage = `url(https://i.ytimg.com/vi/${n.id}/mqdefault.jpg)`; b.querySelector('em').textContent = n.long; b.querySelector('b').textContent = n.title; b.querySelector('small').textContent = n.by; b.onclick = () => open(n); $id('recs').append(b); }
  const walk = createWalk({ sound: window.wkSound = createSound(), player: $id('movie_player'), video, panel, tour: TOUR, look: () => LOOKS.find((l) => l[0] === prefs.skin)[1],
    showSummary: () => renderTimestampsUI(TOUR.text, { videoId: TOUR.id, requestId: 'tour', length: 'standard', durationMinutes: TOUR.seconds / 60, writer: 'demo', takeaways: false }),
    pickLook: ({ onShow, swap, sky, calm }) => { readVideoColor(TOUR.id); return createLooks({ looks: LOOKS, picked: prefs.skin, sky, calm, wear: (skin, from) => { prefs.skin = skin; swap(() => applyPanelPrefs({ ...prefs }), from); }, onShow }); },
    keepTicket: (t) => { try { localStorage.setItem('proto-ticket', JSON.stringify({ name: t.owner, stop: t.stop, when: t.when.getTime() })); } catch {} },
    joinTitle: join.title, connect: join.body, goHome: () => { location.href = 'https://www.youtube.com/'; }, showStart: () => { clearSummaryCache(TOUR.id); renderEmptyState(panel); tourGenerate(); } });
  // The first press of Generate: the real writing view, over a summary that is already done.
  function tourGenerate() { Object.assign(PACE.quick, { ready: 0.5, first: 1.3, last: 5.6, name: 'AI' }); onGenerate = (msg, cb) => playWait({ videoId: TOUR.id, requestId: msg.requestId, writer: 'demo', length: 'standard', durationMinutes: TOUR.seconds / 60 }, (r) => { cb(r); walk.written(); }, { sample: Promise.resolve({ summary: { text: TOUR.text, points: TOUR.stops }, highlights: null }), duration: TOUR.seconds, writer: 'demo', takeaways: false }); }
  const print = (video) => { let t = null; try { t = JSON.parse(localStorage.getItem('proto-ticket')); } catch {} wkPrintTicket({ ticket: createTicket({ stop: t?.stop || TOUR.stops[4], name: t?.name || '', when: new Date(t?.when || Date.now()) }), video, sound: createSound() }); };
  function open(n) {
    const demo = ASIDE_DEMOS[n.key]; now = demo; setQuery('v', n.id); label(n.title, n.by, ''); player?.loadVideoById?.(n.id); clearSummaryCache(n.id); renderEmptyState(panel); scrollTo({ top: 0, behavior: 'smooth' });
    Object.assign(PACE.quick, { ready: 0.5, first: 1.4, last: 7, name: 'Gemini' });
    onGenerate = (msg, cb) => { video.pause(); playWait({ videoId: n.id, requestId: msg.requestId, writer: 'demo', length: demo.length, durationMinutes: demo.seconds / 60 }, (r) => { cb(r); setTimeout(() => print({ title: n.title, note: `${n.note}, summarized by Gemini` }), 900); }, { sample: Promise.resolve({ summary: { text: demo.text, points: demo.text.match(/^\[/gm) }, highlights: null }), duration: demo.seconds }); };
  }
  const at = query.get('at'); if (at === 'first') { open(NEXT[0]); setTimeout(() => document.querySelector('.yt-timestamps-generate-button').click(), 900); } else at ? walk.jump[at]() : walk.start();
}
document.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { b.dataset.go ? query.set('at', b.dataset.go) : query.delete('at'); location.search = `?${query}`; }; });
$id('helper').setAttribute('aria-pressed', query.has('helper')); $id('helper').onclick = () => { query.has('helper') ? query.delete('helper') : query.set('helper', '1'); query.set('at', 'connect'); location.search = `?${query}`; };
$id('mode').setAttribute('aria-pressed', query.get('theme') === 'light'); $id('mode').onclick = () => { query.get('theme') === 'light' ? query.delete('theme') : query.set('theme', 'light'); location.search = `?${query}`; };
