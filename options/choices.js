// options/choices.js
//
// What can be picked on the settings page. The worker accepts the same values
// and no others; tests/themes.test.cjs checks that the two agree.

export const LOOKS = [
  ['quiet', 'Refined'],
  ['glow', 'Glow'],
  ['ink', 'Ink'],
  ['studio', 'Studio'],
  ['cards', 'Cards'],
  ['marker', 'Marker'],
];

export const PENS = [
  ['video', 'Match the video'],
  ['yellow', '#ffe23d'],
  ['green', '#a4f05a'],
  ['pink', '#ff9ccf'],
  ['orange', '#ffb951'],
  ['aqua', '#5fe8e4'],
  ['lilac', '#cdadff'],
];

export const LEVELS = [
  ['brief', 'Brief'],
  ['standard', 'Standard'],
  ['detailed', 'In-depth'],
];

// Where asides come up: in both places as it suits, or always in one.
export const PLACES = [
  ['adaptive', 'Panel and video', 'Both. In the panel while you can see it, on the video when you can’t.'],
  ['video', 'On the video', 'Always in the corner of the video.'],
  ['panel', 'In the panel', 'Inside the point that is playing.'],
];

export const STYLES = [
  ['word', 'Just the word'],
  ['full', 'The whole note'],
];

export const THEMES = [
  ['system', 'Follows YouTube'],
  ['light', 'Always light'],
  ['dark', 'Always dark'],
];

const oneOf = (list, value, otherwise) => (list.some(([key]) => key === value) ? value : otherwise);

/** The saved preferences, each one of the choices above. */
export const readPrefs = (stored) => ({
  skin: oneOf(LOOKS, stored.PANEL_SKIN, 'quiet'),
  pen: oneOf(PENS, stored.MARKER_PEN, 'video'),
  theme: oneOf(THEMES, stored.THEME_PREF, 'system'),
  level: oneOf(LEVELS, stored.SUMMARY_LENGTH, 'standard'),
  asides: stored.ASIDE_OFF !== true,
  place: oneOf(PLACES, stored.ASIDE_PLACE, 'adaptive'),
  style: oneOf(STYLES, stored.ASIDE_STYLE, 'word'),
  pictures: stored.ASIDE_PICTURES !== false,
});

// Where each one is kept. Asides are saved as switched off, which is the exception.
export const PREF_KEYS = {
  skin: ['PANEL_SKIN'],
  pen: ['MARKER_PEN'],
  theme: ['THEME_PREF'],
  level: ['SUMMARY_LENGTH'],
  asides: ['ASIDE_OFF', (on) => !on],
  place: ['ASIDE_PLACE'],
  style: ['ASIDE_STYLE'],
  pictures: ['ASIDE_PICTURES'],
};
