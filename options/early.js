// options/early.js
//
// Runs before anything is drawn. The page starts in the light it was last in, and
// the panel in it, which is the real one from YouTube, is answered by this page
// (see stage.js) instead of by the worker, which only talks to YouTube.

(() => {
  let kept = null;
  try {
    kept = localStorage.theme;
  } catch { /* No storage: the computer's own setting decides. */ }
  const dark = kept === 'dark' || (kept !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.toggleAttribute('dark', dark);

  const PANEL_ASKS = [
    'GET_PANEL_PREFS',
    'SET_PANEL_PREF',
    'GET_DETAIL_ESTIMATE',
    'OPEN_OPTIONS',
    'START_ANALYSIS',
    'CANCEL_ANALYSIS',
  ];
  globalThis.answerPanel = async () => null;
  const send = chrome.runtime.sendMessage.bind(chrome.runtime);
  chrome.runtime.sendMessage = (message, ...rest) => {
    if (!PANEL_ASKS.includes(message?.action)) return send(message, ...rest);
    const reply = rest.find((x) => typeof x === 'function');
    globalThis.answerPanel(message).then((answer) => reply?.(answer));
  };
})();
