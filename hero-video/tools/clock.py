"""The film's clock and the picture's clock, for the sound: the same map as src/warp.js (which the render page uses), so
a whoosh written at a second of the picture's timeline (audio/picture.json, the narration the scenes were drawn to)
plays on the frame the picture shows it, whatever pace the voiceover (audio/timings.json) is read at.

    from clock import film_time      # film_time(12.9): when the picture's 12.9 s plays in the film
"""
import bisect, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
norm = lambda x: re.sub(r"[^a-z0-9']", "", x.lower())


def word_at(timings, lid, word, n=0):
    l = next((x for x in timings["lines"] if x["id"] == lid), None)
    if l is None:
        return None
    c = 0
    for x in l.get("words", []):
        if norm(x["w"]) == norm(word):
            if c == n:
                return x["t"]
            c += 1
    i = l["text"].lower().find(word.lower())
    return l["start"] + (l["end"] - l["start"]) * ((i if i >= 0 else 0) / len(l["text"]))


def keyed_words(story_source):
    return [(m[1], m[2], int(m[3] or 0)) for m in re.finditer(r"\bw\('([A-Z]\d+)', '([^']+)'(?:, (\d+))?\)", story_source)]


def monotone(xs, ys):
    """Fritsch-Carlson monotone cubic through (xs, ys), as src/warp.js computes it."""
    n = len(xs)
    d = [(ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) for i in range(n - 1)]
    m = [d[0]] + [(d[i - 1] + d[i]) / 2 for i in range(1, n - 1)] + [d[-1]]
    for i in range(n - 1):
        a, b = m[i] / d[i], m[i + 1] / d[i]
        s = a * a + b * b
        if s > 9:
            k = 3 / s ** 0.5
            m[i], m[i + 1] = k * a * d[i], k * b * d[i]

    def at(x):
        if x <= xs[0]:
            return ys[0] + (x - xs[0]) * m[0]
        if x >= xs[-1]:
            return ys[-1] + (x - xs[-1]) * m[-1]
        hi = bisect.bisect_right(xs, x)
        lo = hi - 1
        h = xs[hi] - xs[lo]
        t = (x - xs[lo]) / h
        t2, t3 = t * t, t * t * t
        return ((2 * t3 - 3 * t2 + 1) * ys[lo] + (t3 - 2 * t2 + t) * h * m[lo] + (-2 * t3 + 3 * t2) * ys[hi]
                + (t3 - t2) * h * m[hi])
    return at


def make_clock(picture, film, keyed):
    """As src/warp.js's makeWarp: the keyed words first, then each line's start and end, each joining only where it keeps
    the picture between a fifth and five times its own pace on both sides."""
    P = {l["id"]: l for l in picture["lines"]}
    cands = [(0.0, 0.0), (film["duration"], picture["duration"])]
    for lid, word, n in keyed:
        a, b = word_at(film, lid, word, n), word_at(picture, lid, word, n)
        if a is not None and b is not None:
            cands.append((a, b))
    for l in film["lines"]:
        if l["id"] in P:
            cands += [(l["start"], P[l["id"]]["start"]), (l["end"], P[l["id"]]["end"])]

    def fits(a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        return dx > 0.01 and dy > 0.01 and 0.2 < dy / dx < 5

    pts = []
    for c in cands:
        i = 0
        while i < len(pts) and pts[i][0] < c[0]:
            i += 1
        if (i == 0 or fits(pts[i - 1], c)) and (i == len(pts) or fits(c, pts[i])):
            pts.insert(i, c)
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return monotone(xs, ys), monotone(ys, xs)


_picture = json.load(open(os.path.join(ROOT, "audio", "picture.json")))
_film = json.load(open(os.path.join(ROOT, "audio", "timings.json")))
picture_time, film_time = make_clock(_picture, _film, keyed_words(open(os.path.join(ROOT, "src", "story.js")).read()))
