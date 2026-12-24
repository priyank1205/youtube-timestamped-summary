// scripts/video-color.js
//
// The colors two themes take from the video: Glow's light and Marker's pen. It reads the video's own thumbnail, the picture the
// page already shows, and picks two hues out of it. Only hues and an overall
// strength come from the picture: how light or dark anything is stays fixed in
// styles/themes.css, so text is equally easy to read whatever the video.
// Marker goes a step further and only ever uses a real highlighter color: the
// picture chooses which of a few fixed pens it picks up.
//
// YouTube serves thumbnails to any page (access-control-allow-origin: *), so a
// content script can read the pixels without another permission.

const VIDEO_COLOR_W = 64;
const VIDEO_COLOR_H = 36;
// Used when the picture can't be had, and near enough what a grey one gives.
const VIDEO_COLOR_PLAIN = { hue: 25, second: 53, strength: 0.16 };

// sRGB bytes to [lightness, chroma, hue in degrees], in OKLCH.
function toLch(r, g, b) {
    const [R, G, B] = [r, g, b].map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const b2 = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        Math.hypot(a, b2),
        (Math.atan2(b2, a) * 180 / Math.PI + 360) % 360
    ];
}

// The strongest hue in RGBA pixels, a second one clearly apart from it, and how
// colorful the picture is altogether (0 to 1).
function pickVideoColor(pixels) {
    const BINS = 36;
    const bins = new Array(BINS).fill(0);
    let total = 0;
    for (let i = 0; i < pixels.length; i += 4) {
        const [L, C, H] = toLch(pixels[i], pixels[i + 1], pixels[i + 2]);
        if (L < 0.16 || L > 0.95 || C < 0.03) continue;
        // Most thumbnails have a face in them; it should not decide the color.
        const skin = H > 30 && H < 72 && C < 0.13 ? 0.35 : 1;
        const weight = C * Math.min(1, L * 1.6) * skin;
        bins[Math.floor(H / 10) % BINS] += weight;
        total += weight;
    }
    if (!total) return { ...VIDEO_COLOR_PLAIN };

    const smooth = bins.map((w, i) =>
        bins[(i + BINS - 1) % BINS] * 0.6 + w + bins[(i + 1) % BINS] * 0.6);
    const first = smooth.indexOf(Math.max(...smooth));
    const apart = smooth.map((w, i) => {
        const gap = Math.min((i - first + BINS) % BINS, (first - i + BINS) % BINS);
        return gap >= 4 && gap <= 12 ? w : 0;
    });
    const other = apart.indexOf(Math.max(...apart));

    // Browns go muddy at a fixed lightness, so warm pictures read as amber.
    const warm = (h) => (h > 28 && h < 70 ? 70 : h);
    const hue = warm(first * 10 + 5);
    let second = apart[other] > smooth[first] * 0.22
        ? warm(other * 10 + 5)
        : (hue + 28) % 360;
    // The short way round the wheel, so a change of video never sweeps past
    // every color in between.
    if (second - hue > 180) second -= 360;
    if (hue - second > 180) second += 360;

    const share = total / (pixels.length / 4);
    const strength = share < 0.0025 ? VIDEO_COLOR_PLAIN.strength : Math.min(1, 0.5 + share * 20);
    return { hue, second, strength: Math.round(strength * 100) / 100 };
}

const _videoColors = new Map();

function readVideoColor(videoId) {
    if (!videoId) return Promise.resolve(VIDEO_COLOR_PLAIN);
    if (!_videoColors.has(videoId)) {
        _videoColors.set(videoId, new Promise((resolve) => {
            const image = new Image();
            image.crossOrigin = 'anonymous';
            image.onerror = () => {
                _videoColors.delete(videoId);   // worth another try next time
                resolve(VIDEO_COLOR_PLAIN);
            };
            image.onload = () => {
                try {
                    const canvas = document.createElement('canvas');
                    canvas.width = VIDEO_COLOR_W;
                    canvas.height = VIDEO_COLOR_H;
                    const context = canvas.getContext('2d', { willReadFrequently: true });
                    context.drawImage(image, 0, 0, VIDEO_COLOR_W, VIDEO_COLOR_H);
                    resolve(pickVideoColor(context.getImageData(0, 0, VIDEO_COLOR_W, VIDEO_COLOR_H).data));
                } catch {
                    resolve(VIDEO_COLOR_PLAIN);
                }
            };
            image.src = `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`;
        }));
    }
    return _videoColors.get(videoId);
}

// Hands the panel its video's color. styles/themes.css does the rest.
function applyVideoColor(container, videoId) {
    if (container.dataset.colorOf === String(videoId)) return;
    container.dataset.colorOf = String(videoId);
    readVideoColor(videoId).then(({ hue, second, strength }) => {
        // The panel may have moved on to another video while this one loaded.
        if (container.dataset.colorOf !== String(videoId)) return;
        container.style.setProperty('--glow-h', hue);
        container.style.setProperty('--glow-h2', second);
        container.style.setProperty('--glow-c', strength);
    });
}

// The hue each of Marker's pens sits at (colors in styles/themes.css). Sky is
// for matching blue videos; the others can also be chosen in settings.
const MARKER_PEN_HUES = { yellow: 100, green: 135, aqua: 195, sky: 245, lilac: 303, pink: 352, orange: 68 };

// The pen nearest a video's color. A picture with next to no color gets the
// pen everybody owns.
function penForColor({ hue, strength }) {
    if (strength <= VIDEO_COLOR_PLAIN.strength) return 'yellow';
    const gap = (pen) => {
        const d = Math.abs(MARKER_PEN_HUES[pen] - hue) % 360;
        return Math.min(d, 360 - d);
    };
    return Object.keys(MARKER_PEN_HUES).reduce((best, pen) => (gap(pen) < gap(best) ? pen : best));
}

// `pen` is 'video' or one of the pens above. Until a video's color is known the
// panel keeps the pen it has, and then changes over.
function applyMarkerPen(container, pen, videoId) {
    if (pen !== 'video') {
        delete container.dataset.penOf;
        container.dataset.pen = pen;
        return;
    }
    if (container.dataset.penOf === String(videoId)) return;
    container.dataset.penOf = String(videoId);
    readVideoColor(videoId).then((color) => {
        if (container.dataset.penOf !== String(videoId)) return;
        container.dataset.pen = penForColor(color);
    });
}
