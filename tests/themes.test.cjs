// The panel's themes: the list of them is written down in four places that load
// separately (the worker, the panel, the settings page and the stylesheet), and
// Glow reads its color out of a picture.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const names = (text) => [...text.matchAll(/'([a-z]+)'/g)].map((m) => m[1]).sort();
const unique = (list) => [...new Set(list)].sort();

test('every theme is known to the worker, the panel, settings and the stylesheet', () => {
  const worker = names(read('background/service-worker.js').match(/const PANEL_THEMES = \[([^\]]+)\]/)[1]);
  const panel = names(read('scripts/ui-builder.js').match(/const PANEL_LOOKS = \[([^\]]+)\]/)[1]);
  const settings = unique([...read('options/options.html').matchAll(/data-skin="([a-z]+)"/g)].map((m) => m[1]));
  const css = read('styles/themes.css');
  const styled = unique([...css.matchAll(/\[data-look=([a-z]+)\]/g)].map((m) => m[1]));

  assert.deepEqual(worker, unique([...panel, 'quiet']));
  assert.deepEqual(settings, worker);
  assert.deepEqual(styled, panel);
  for (const look of panel) {
    assert.ok(css.includes(`[data-look=${look}].yt-theme-light {`), `${look} needs a light version`);
  }
});

const sandbox = vm.createContext({});
vm.runInContext(read('scripts/video-color.js'), sandbox);
const pick = (...runs) => {
  const pixels = runs.flatMap(([count, ...rgb]) => Array.from({ length: count }, () => [...rgb, 255]).flat());
  return { ...sandbox.pickVideoColor(pixels) };
};
const GREY = [128, 128, 128];
const SKIN = [198, 150, 122];

test('Glow takes the strongest color in the picture', () => {
  const green = pick([300, 40, 150, 60], [700, ...GREY]);
  assert.ok(green.hue > 130 && green.hue < 160, `green came out at ${green.hue}`);
  assert.equal(green.strength, 1);
});

test('a face does not decide the color', () => {
  const { hue } = pick([500, ...SKIN], [200, 40, 80, 200], [300, ...GREY]);
  assert.ok(hue > 250 && hue < 280, `expected the blue behind the face, got ${hue}`);
});

test('a second color is used when there is one, going the short way round', () => {
  const two = pick([500, 230, 40, 120], [300, 40, 80, 200]);
  assert.notEqual(Math.abs(two.second - two.hue), 28);
  assert.ok(Math.abs(two.second - two.hue) <= 180);
});

test('a black and white picture gives a nearly grey panel, not an error', () => {
  for (const picture of [pick([1000, ...GREY]), pick([500, 0, 0, 0], [500, 255, 255, 255])]) {
    assert.ok(picture.strength < 0.2);
    assert.ok(Number.isFinite(picture.hue) && Number.isFinite(picture.second));
  }
});

test('every pen is known to the worker, settings, the picker and the stylesheet', () => {
  const worker = names(read('background/service-worker.js').match(/const MARKER_PENS = \[([^\]]+)\]/)[1]);
  const settings = unique([...read('options/options.html').matchAll(/data-pen="([a-z]+)"/g)].map((m) => m[1]));
  const styled = unique(['yellow', ...[...read('styles/themes.css').matchAll(/\[data-pen=([a-z]+)\]/g)].map((m) => m[1])]);
  const matched = unique(Object.keys(vm.runInContext('MARKER_PEN_HUES', sandbox)));
  assert.deepEqual(settings, worker);
  assert.deepEqual(styled, matched);
  // Sky is only for matching; the rest can be chosen, and "video" is not a pen.
  assert.deepEqual(worker, unique([...matched.filter((pen) => pen !== 'sky'), 'video']));
});

test('the choices for live asides are known to the worker and settings', () => {
  const worker = read('background/service-worker.js');
  const html = read('options/options.html');
  const offered = (attribute) => unique([...html.matchAll(new RegExp(`data-${attribute}="([a-z]+)"`, 'g'))].map((m) => m[1]));
  assert.deepEqual(offered('place'), names(worker.match(/const ASIDE_PLACES = \[([^\]]+)\]/)[1]));
  assert.deepEqual(offered('style'), names(worker.match(/const ASIDE_STYLES = \[([^\]]+)\]/)[1]));
});

test('Marker picks up the pen nearest the video, and yellow for a grey one', () => {
  const pen = (...runs) => sandbox.penForColor(pick(...runs));
  assert.equal(pen([600, 40, 150, 60], [400, ...GREY]), 'green');
  assert.equal(pen([600, 120, 60, 200], [400, ...GREY]), 'lilac');
  assert.equal(pen([600, 230, 40, 120], [400, ...GREY]), 'pink');
  assert.equal(pen([1000, ...GREY]), 'yellow');
  assert.equal(sandbox.penForColor({ hue: 358, strength: 1 }), 'pink');   // across 0 degrees
});
