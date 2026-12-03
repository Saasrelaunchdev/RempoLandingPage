// The film's clock and the picture's clock. The scenes in story.js were drawn to the narration of audio/picture.json:
// every shot, camera move and card starts at a second of that timeline. The film plays the voiceover of
// audio/timings.json, read at its own pace. makeWarp maps a moment of the film to the moment of the picture to draw:
// the start and end of every line and every word a scene is keyed to (story.js's w('C5', 'calls')) land exactly where
// the voiceover says them, and between those moments the picture runs at a smoothly changing speed (a monotone cubic,
// so it never stops or runs backwards). Each frame still depends on its time alone. With the same narration on both
// sides the map is the identity.

const norm = (x) => x.toLowerCase().replace(/[^a-z0-9']/g, '');

// when a word starts in a narration (its nth time in the line), as story.js's w() reads it
export function wordAt(timings, id, word, n = 0) {
  const l = timings.lines.find((x) => x.id === id);
  if (!l) return null;
  if (l.words) { let c = 0; for (const x of l.words) if (norm(x.w) === norm(word) && c++ === n) return x.t; }
  const i = l.text.toLowerCase().indexOf(word.toLowerCase());
  return l.start + (l.end - l.start) * (i < 0 ? 0 : i / l.text.length);
}

// the words the scenes are keyed to, read from story.js's source: [['A2', 'Customers', 0], ['D3', 'never', 1], ...]
export function keyedWords(storySource) {
  return [...storySource.matchAll(/\bw\('([A-Z]\d+)', '([^']+)'(?:, (\d+))?\)/g)].map((m) => [m[1], m[2], +(m[3] || 0)]);
}

// Fritsch-Carlson monotone cubic through (xs, ys), both strictly increasing
function monotone(xs, ys) {
  const n = xs.length;
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); m[i] = k * a * d[i]; m[i + 1] = k * b * d[i]; }
  }
  const at = (x) => {
    if (x <= xs[0]) return ys[0] + (x - xs[0]) * m[0];
    if (x >= xs[n - 1]) return ys[n - 1] + (x - xs[n - 1]) * m[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= x) lo = mid; else hi = mid; }
    const h = xs[hi] - xs[lo], t = (x - xs[lo]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[lo] + (t3 - 2 * t2 + t) * h * m[lo] + (-2 * t3 + 3 * t2) * ys[hi] + (t3 - t2) * h * m[hi];
  };
  return at;
}

// picture: the narration the scenes were drawn to; film: the voiceover the film plays; keyed: keyedWords(story source)
// The anchors, in order of trust: the words the scenes are keyed to, then each line's start and end (a line's start
// includes the breath before its first word, which the two narrations do not share). An anchor joins only where it
// keeps the picture between a fifth and five times its own pace on both sides.
export function makeWarp(picture, film, keyed = []) {
  const P = Object.fromEntries(picture.lines.map((l) => [l.id, l]));
  const cands = [[0, 0], [film.duration, picture.duration]];
  for (const [id, word, n] of keyed) {
    const a = wordAt(film, id, word, n), b = wordAt(picture, id, word, n);
    if (a != null && b != null) cands.push([a, b]);
  }
  for (const l of film.lines) if (P[l.id]) cands.push([l.start, P[l.id].start], [l.end, P[l.id].end]);
  const fits = (a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    return dx > 0.01 && dy > 0.01 && dy / dx > 0.2 && dy / dx < 5;
  };
  const pts = [];
  for (const c of cands) {
    let i = 0;
    while (i < pts.length && pts[i][0] < c[0]) i++;
    if ((i === 0 || fits(pts[i - 1], c)) && (i === pts.length || fits(c, pts[i]))) pts.splice(i, 0, c);
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { toPicture: monotone(xs, ys), toFilm: monotone(ys, xs), anchors: pts };
}
