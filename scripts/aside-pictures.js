// scripts/aside-pictures.js
//
// Pictures for asides, from Wikipedia: a face, a place, a machine.
//
// A model asked for a picture makes up an address, so it is never asked for one.
// The names are looked up here, and each page that has a freely licensed picture
// goes along to the aside check as a title, a description and a file name. The
// check says which of them show the thing that was meant (aside-checker.js).
//
// Only the names are sent, without the video or anything said in it, and nothing
// at all when pictures are switched off. Wikipedia's API is open to any page, so
// this needs no permission.

const API = 'https://en.wikipedia.org/w/api.php';
const PER_LOOKUP = 50;             // the most titles it takes at once
const LOOKUP_TIMEOUT_MS = 8000;
const WIDTH = 640;                 // twice the panel's width, for sharp screens
const PICTURE_HOST = /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/\S+$/;

// "Woz: Steve Wozniak, co-founder of Apple": the note opens with the full name,
// which finds the page where the short one finds a list of meanings.
export function pageTitle({ term, explanation = '' }) {
  const name = /^((?:[\p{Lu}\d][\p{L}\p{M}\d.'’&+-]*)(?:[\s-](?:of|the|and|de|la|van|von|der|[\p{Lu}\d][\p{L}\p{M}\d.'’&+-]*))*)(?=,|\s\()/u.exec(explanation)?.[1];
  const title = (name || term).replace(/[|#<>[\]{}_]+/g, ' ').trim();
  return title && title[0].toUpperCase() + title.slice(1);
}

// What never explains anything, whatever it belongs to.
const MARKS = /(?:^|[^a-z])(?:logo\d*|wordmark|icon|flag|seal|emblem|coat[ _]of[ _]arms|screenshot)(?:[^a-z]|$)/i;

function readPage(page) {
  // A list of things that share a name is not a page about any of them.
  if (!page || page.missing || page.pageprops?.disambiguation !== undefined) return null;
  const { source, width, height } = page.thumbnail || {};
  if (!page.pageimage || !PICTURE_HOST.test(source || '')) return null;
  if (MARKS.test(page.pageimage)) return null;
  // Too small to make out, or a strip that would be cropped to nothing.
  if (width < 180 || height < 150 || width / height > 2.4 || height / width > 2.4) return null;
  return {
    src: source, width, height, file: page.pageimage.replace(/\s+/g, '_'),
    title: page.title, about: page.description || ''
  };
}

/**
 * @param {Array<{term: string, explanation: string}>} asides
 * @returns {Promise<Map>} aside -> { src, width, height, file, title, about }
 */
export async function findPictures(asides, { signal, fetch = globalThis.fetch } = {}) {
  const titles = [...new Set(asides.map(pageTitle).filter(Boolean))];
  const pages = new Map();
  const lookups = [];
  for (let i = 0; i < titles.length; i += PER_LOOKUP) lookups.push(titles.slice(i, i + PER_LOOKUP));
  await Promise.all(lookups.map(async (names) => {
    const query = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', origin: '*', redirects: '1',
      prop: 'pageimages|description|pageprops', ppprop: 'disambiguation',
      piprop: 'thumbnail|name', pithumbsize: String(WIDTH), pilimit: String(PER_LOOKUP), pilicense: 'free',
      titles: names.join('|')
    });
    const timeout = AbortSignal.timeout(LOOKUP_TIMEOUT_MS);
    const response = await fetch(`${API}?${query}`, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      credentials: 'omit', referrerPolicy: 'no-referrer'
    });
    if (!response.ok) throw new Error(`Wikipedia answered ${response.status}`);
    const { query: found } = await response.json();
    // "Napoleon Bonaparte" leads to "Napoleon", sometimes in more than one step.
    const next = new Map([...found?.normalized || [], ...found?.redirects || []].map(({ from, to }) => [from, to]));
    const byTitle = new Map((found?.pages || []).map((page) => [page.title, page]));
    for (const name of names) {
      let title = name;
      for (let step = 0; step < 4 && next.has(title); step++) title = next.get(title);
      pages.set(name, readPage(byTitle.get(title)));
    }
  }));
  const pictures = new Map();
  for (const aside of asides) {
    const picture = pages.get(pageTitle(aside));
    if (picture) pictures.set(aside, picture);
  }
  return pictures;
}

// Written by anyone on Wikipedia, so it is quoted and kept short.
export function describePicture({ title, about, file }) {
  return [title, about, file.replace(/_/g, ' ')].map((text) => JSON.stringify(text.slice(0, 120))).join(', ');
}

// How it travels to the panel, on the line under its @term (readPicture in
// ui-builder.js).
export function pictureLine({ width, height, src, file }) {
  return `@picture ${width}x${height} ${src} ${file}`;
}
