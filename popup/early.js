// popup/early.js
//
// Runs before the first paint. What the popup looked like last time is kept (see
// moon.js), so it opens in the right light, at the right size, with its Moon there.

(() => {
  const root = document.documentElement;
  let theme = null, last = {};
  try {
    theme = localStorage.theme;
    last = JSON.parse(localStorage.popup || '{}');
  } catch { /* Nothing kept: it is drawn from the start. */ }
  root.toggleAttribute(
    'dark',
    theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches),
  );
  for (const [name, value] of Object.entries(last.style || {})) root.style.setProperty(name, value);
  const moon = last.moons?.[root.hasAttribute('dark') ? 'night' : 'day'];
  if (moon) root.style.setProperty('--moon', `url(${moon.picture})`);
})();
