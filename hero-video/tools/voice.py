#!/usr/bin/env python3
"""The hero video's voiceover, performed: every scene of ../script.json is read in one go (the long ones in two passages,
split between lines) by an open-source voice, in the narrator's voice (audio/narrator.flac, made by tools/narrator.py),
with each scene's emotion and pace set from the tonality map. Then each passage is cut into its lines and the lines are
put back together with the pauses the map asks for, over a faint room tone. Silences inside a line are tightened to
0.3 s at most (tighten()), as a dialogue editor would.

The voice is Chatterbox 0.1.7 (Resemble AI, MIT), run on this machine's CPU: no account and no API key. Its model comes
from Hugging Face (ResembleAI/chatterbox) into the Hugging Face cache. Chatterbox marks every file it makes with
Resemble AI's inaudible Perth watermark, which says the voice is synthetic.

    python3 -m venv .venv && .venv/bin/pip install chatterbox-tts==0.1.7 sherpa-onnx praat-parselmouth
    .venv/bin/python tools/voice.py                # the takes chosen in script.json (voice.takes): audio/narration.flac,
                                                   # audio/timings.json (and audio/lines/*.wav, not committed)
    .venv/bin/python tools/voice.py --audition 4   # also reads every passage 4 more times (other seeds), keeps the take
                                                   # that follows the map best, and records its seed in script.json
    .venv/bin/python tools/voice.py --audition 4 --only quiet,cost.1   # the same for those scenes or passages only

How the map reaches the voice: each scene's dials in script.json (voice.dials: exaggeration, the emotion's intensity,
from the scene's energy; tempo, how fast the narrator's reference is played to the voice, which sets the read's pace,
never much below 0.75, as a reference slowed further makes the voice drawl;
pitch, how far in semitones the reference is moved, which sets the read's register; cfg, how closely it keeps to
them), the beats inside a line where line.read has "...", the pauses, and the choice of take: the one whose pitch
level, pace and loudness, against the opening's take, come closest to the scene's targets, and that does not drag: a
take that holds a word or a silence too long (see allowed()), or reads a whole line too slowly, loses to one that does not. Every take is read back with speech recognition (Parakeet TDT 0.6B v2 through sherpa-onnx, in
../.cache/asr/): a take whose words differ from the script is never used, and the recognizer says where each line and
each word starts. The tonality report in timings.json (each scene's pitch level, pace and loudness against the map) is
what tests/unit/hero-video.test.mjs checks, so a flat read cannot come back unnoticed.

timings.json is what tools/render.mjs times the film from (the picture follows it through src/warp.js), so render the
film again after this, and run tools/mix.py first for its sound.
"""
import json, os, re, sys, tarfile, time, urllib.request
import numpy as np
import soundfile as sf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, ".cache")
PARAKEET = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.tar.bz2"


def fetch(url, path):
    if os.path.exists(path):
        return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    print(f"downloading {url}")
    urllib.request.urlretrieve(url, path + ".part")
    os.replace(path + ".part", path)
    return path


NUMBERS = "zero one two three four five six seven eight nine ten".split()


def words(s):
    """The words of a text, as the recognizer may write them (it writes "3 out of 4" for "three out of four")."""
    s = s.lower().replace("’", "'")
    s = re.sub(r"\b(10|\d)\b", lambda m: NUMBERS[int(m.group(1))], s)
    return re.findall(r"[a-z']+", s.replace("-", " "))


# ---------------------------------------------------------------------------------------------- reading it back
_rec = None


def recognizer():
    global _rec
    if _rec is None:
        import sherpa_onnx
        d = os.path.join(CACHE, "asr", "sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8")
        if not os.path.isdir(d):
            tb = fetch(PARAKEET, os.path.join(CACHE, "asr", "parakeet.tar.bz2"))
            with tarfile.open(tb) as t:
                t.extractall(os.path.join(CACHE, "asr"))
            os.remove(tb)
        _rec = sherpa_onnx.OfflineRecognizer.from_transducer(
            encoder=f"{d}/encoder.int8.onnx", decoder=f"{d}/decoder.int8.onnx", joiner=f"{d}/joiner.int8.onnx",
            tokens=f"{d}/tokens.txt", model_type="nemo_transducer", num_threads=4)
    return _rec


def hear(audio, sr):
    """What the recognizer hears, and when each heard word starts (tokens that begin with a space start a word)."""
    import librosa
    y = librosa.resample(np.asarray(audio, dtype=np.float32), orig_sr=sr, target_sr=16000)
    s = recognizer().create_stream()
    s.accept_waveform(16000, y)
    recognizer().decode_stream(s)
    starts = [t for tok, t in zip(s.result.tokens, s.result.timestamps) if tok.startswith(" ")]
    return s.result.text.strip(), starts


# ---------------------------------------------------------------------------------------------- the pieces
def env_db(y, sr, hop=0.005):
    h = int(sr * hop)
    n = len(y) // h
    r = np.sqrt(np.mean(y[: n * h].reshape(n, h) ** 2, axis=1) + 1e-12)
    return 20 * np.log10(r), h


def split_lines(y, sr, texts):
    """Cut a passage read in one go into its lines, at the quietest moment before each line's first word. None if the
    recognizer does not hear exactly the script's words."""
    heard, starts = hear(y, sr)
    want = [words(t) for t in texts]
    if words(heard) != sum(want, []) or len(starts) != len(words(heard)):
        return None, heard
    db, h = env_db(y, sr)
    sm = np.convolve(db, np.ones(10) / 10, mode="same")  # 50 ms moving average
    cuts, k = [0], 0
    for w in want[:-1]:
        k += len(w)
        lo, hi = int((starts[k - 1] + 0.15) * sr / h), int(starts[k] * sr / h)
        cuts.append((lo + int(np.argmin(sm[lo:hi])) if hi > lo else hi) * h)
    cuts.append(len(y))
    return [y[a:b] for a, b in zip(cuts, cuts[1:])], heard


def trim(y, sr, rel_db=-42.0, pad_in=0.06, pad_out=0.10):
    """Trim the silence around a line, relative to its own peak, keeping the breath before it and the decay after."""
    db, h = env_db(y, sr)
    loud = np.where(db > db.max() + rel_db)[0]
    if not len(loud):
        return y
    a = max(0, loud[0] * h - int(pad_in * sr))
    b = min(len(y), (loud[-1] + 1) * h + int(pad_out * sr))
    out = y[a:b].copy()
    f = int(sr * 0.015)
    out[:f] *= np.linspace(0, 1, f)
    out[-f:] *= np.linspace(1, 0, f)
    return out


def tighten(y, sr, cap=0.3, floor_db=-35.0):
    """Shorten every silence inside a line to at most `cap` seconds, as a dialogue editor would: the voice leaves long
    gaps at commas and full stops, and a person speaking leaves short ones. The middle of each long gap is cut out, with
    a 10 ms crossfade, so the breath and the decay on either side stay."""
    db, h = env_db(y, sr)
    quiet = db < db.max() + floor_db
    keep, i, n = [], 0, len(quiet)
    cuts = []
    while i < n:
        if quiet[i]:
            j = i
            while j < n and quiet[j]:
                j += 1
            if i > 0 and j < n and (j - i) * h / sr > cap:   # inside the line, not at its edges
                excess = (j - i) * h - int(cap * sr)
                mid = (i * h + j * h) // 2
                cuts.append((mid - excess // 2, mid - excess // 2 + excess))
            i = j
        else:
            i += 1
    if not cuts:
        return y
    out, last, f = [], 0, int(sr * 0.01)
    for a, b in cuts:
        seg = y[last:a].copy()
        if out and len(seg) > f:
            seg[:f] = seg[:f] * np.linspace(0, 1, f) + out[-1][-f:] * np.linspace(1, 0, f)
            out[-1] = out[-1][:-f]
        out.append(seg)
        last = b
    tail = y[last:].copy()
    if len(tail) > f:
        tail[:f] = tail[:f] * np.linspace(0, 1, f) + out[-1][-f:] * np.linspace(1, 0, f)
        out[-1] = out[-1][:-f]
    out.append(tail)
    return np.concatenate(out)


def room_tone(n, sr, level_db, seed=3):
    """A faint, steady room tone, so the pauses are not digital silence."""
    w = np.random.default_rng(seed).standard_normal(n + 4096)
    p = np.convolve(w, np.ones(24) / 24, mode="same")[2048:2048 + n]
    return (p * 10 ** (level_db / 20) / (np.sqrt(np.mean(p ** 2)) + 1e-12)).astype(np.float32)


# ---------------------------------------------------------------------------------------------- tonality
def measure(y, sr):
    import parselmouth
    snd = parselmouth.Sound(np.asarray(y, dtype=np.float64), sampling_frequency=sr)
    f = snd.to_pitch_ac(time_step=0.01, pitch_floor=60, pitch_ceiling=400).selected_array["frequency"]
    f = f[f > 0]
    it = snd.to_intensity(time_step=0.01).values[0]
    return {"f0": float(np.median(f)) if len(f) else 0.0, "loud": float(np.mean(it[it > it.max() - 25]))}


def scene_report(scenes, clips, lines):
    """Each scene's pitch level (semitones against the opening scene), pace (words a minute while speaking) and loudness
    (dB against the opening), next to the map's targets, and how closely the read follows the map across scenes."""
    rep, first = {}, None
    for name in scenes:
        ids = [l["id"] for l in lines if l["scene"] == name]
        y = np.concatenate([clips[i][0] for i in ids])
        sr = clips[ids[0]][1]
        m = measure(y, sr)
        wpm = sum(len(words(l["text"])) for l in lines if l["scene"] == name) / (len(y) / sr) * 60
        first = first or m
        rep[name] = {"register": round(12 * np.log2(m["f0"] / first["f0"]), 2), "register_target": scenes[name]["register"],
                     "wpm": round(wpm), "wpm_target": scenes[name]["wpm"], "loudness": round(m["loud"] - first["loud"], 2),
                     "energy": scenes[name]["energy"], "f0": round(m["f0"], 1)}
    corr = lambda a, b: round(float(np.corrcoef(a, b)[0, 1]), 2) if np.std(a) > 0 and np.std(b) > 0 else 0.0
    col = lambda k: np.array([r[k] for r in rep.values()], float)
    reg = col("register")
    return {"scenes": rep, "register_spread": round(float(reg.max() - reg.min()), 2),
            "register_follow": corr(col("register_target"), reg), "pace_follow": corr(col("wpm_target"), col("wpm")),
            "energy_follow": corr(col("energy"), col("loudness"))}


def syllables(word):
    w = re.sub(r"[^a-z]", "", word.lower())
    n = len(re.findall(r"[aeiouy]+", w)) - (1 if w.endswith("e") and not w.endswith("le") and len(w) > 2 else 0)
    return max(1, n)


def pace(piece, sr, line):
    """How naturally a line moves: its speed (syllables a second over the whole line) and the longest stretch between one
    word's start and the next (a drawn-out word or a silence in the middle of a sentence). After a comma or a full stop a
    short pause belongs; nowhere does a person hold a word or a silence for a second."""
    heard, starts = hear(piece, sr)
    said = line["text"].split()
    pieces = [len([x for x in w.split("-") if x]) for w in said]
    out = {"rate": round(sum(syllables(w) for w in said) / (len(piece) / sr), 2), "longest": 0.0, "where": "", "holds": [],
           "heard": heard, "ok": words(heard) == words(line["text"]) and len(starts) == sum(pieces)}
    if not out["ok"]:
        return out
    firsts, i = [], 0
    for n in pieces:
        firsts.append(starts[i])
        i += n
    ends = firsts[1:] + [len(piece) / sr - 0.10]
    for k, (w, a, b) in enumerate(zip(said, firsts, ends)):
        out["holds"].append((w, round(b - a, 2), k == len(said) - 1))
        if b - a > out["longest"]:
            out["longest"], out["where"] = round(b - a, 2), w
    return out


def allowed(word, last):
    """How long a word may take, with the pause after it, before it drags: a sentence ending inside a line may be followed
    by a short beat, a comma by a shorter one; a word in mid-sentence, or a line's last word (its pause comes after the
    line), by none."""
    if not last and word[-1] in ".?!":
        return 1.05
    if not last and word[-1] in ",;:":
        return 0.95
    return 0.85


def unnatural(p, line):
    """What a listener would hear as unnaturally slow in a line: [] when nothing."""
    bad = []
    n = sum(syllables(w) for w in line["text"].split())
    if n >= 8 and p["rate"] < 3.6:
        bad.append(f"{line['id']} reads at {p['rate']} syllables a second")
    for w, hold, last in p["holds"]:
        if hold > allowed(w, last):
            bad.append(f"{line['id']} holds \"{w}\" for {hold}s")
    return bad


def take_fit(scene, m, wpm, ref):
    """How far one take is from its scene's targets (0 is a perfect fit): its pace and, against the opening's take, its
    pitch level and loudness."""
    err = abs(wpm - scene["wpm"]) / scene["wpm"] * 3
    if ref:
        err += abs(12 * np.log2(m["f0"] / ref["f0"]) - scene["register"]) / 2
        err += abs((m["loud"] - ref["loud"]) - (scene["energy"] - 3) * 1.5) / 3
    return err


# ---------------------------------------------------------------------------------------------- the voice
class Voice:
    def __init__(self, v):
        import torch
        from chatterbox.tts import ChatterboxTTS
        torch.set_num_threads(int(os.environ.get("THREADS", os.cpu_count() or 4)))
        self.torch, self.v = torch, v
        self.m = ChatterboxTTS.from_pretrained(device="cpu")

    def reference(self, tempo=1.0, pitch=0.0):
        """The narrator's reference read as the scene hears it: played at the scene's tempo, its pitch kept, and moved by
        the scene's pitch (semitones). Chatterbox takes its pace and its register from the reference: at the read's own
        tempo it reads the opening at about 180 words a minute, and a lower reference gives a lower, closer voice."""
        src = os.path.join(ROOT, self.v["reference"])
        if tempo == 1 and pitch == 0:
            return src
        out = os.path.join(CACHE, "narrator", f"tempo-{tempo:.2f}-pitch-{pitch:+.1f}.wav")
        if not os.path.exists(out):
            import subprocess
            os.makedirs(os.path.dirname(out), exist_ok=True)
            k = 2 ** (pitch / 12)
            af = f"asetrate={24000 * k:.3f},aresample=24000,atempo={tempo / k:.5f}"
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", src, "-af", af, "-ar", "24000", out], check=True)
        return out

    def read(self, text, dials, seed):
        self.torch.manual_seed(seed)
        ref = self.reference(dials.get("tempo", 1.0), dials.get("pitch", 0.0))
        wav = self.m.generate(text, audio_prompt_path=ref, exaggeration=dials["exaggeration"], cfg_weight=dials["cfg"],
                              temperature=dials.get("temperature", 0.8))
        return wav.squeeze(0).numpy().astype(np.float32), self.m.sr


def said(line, say):
    s = line["text"]
    for word, respelled in say.items():
        s = re.sub(rf"\b{re.escape(word)}\b", respelled, s)
    return s


def passages(script):
    """[(key, scene, [lines])]: each scene in one passage, or as voice.passages splits it (between lines)."""
    v, out = script["voice"], []
    for name in script["scenes"]:
        ls = {l["id"]: l for l in script["lines"] if l["scene"] == name}
        groups = v.get("passages", {}).get(name) or [list(ls)]
        for k, g in enumerate(groups):
            out.append((name if len(groups) == 1 else f"{name}.{k + 1}", name, [ls[i] for i in g]))
    assert [l["id"] for _, _, g in out for l in g] == [l["id"] for l in script["lines"]], "voice.passages must cover every line, in order"
    return out


def beat(piece, sr, line, secs=0.5):
    """Where line.read puts a pause inside the line ("You did the better work... They just had the proof."), cut the
    line at the quietest moment between those two words and leave a beat of the given length."""
    read = line.get("read", "")
    if "..." not in read:
        return piece
    k = len(words(read.split("...")[0]))
    heard, starts = hear(piece, sr)
    if words(heard) != words(line["text"]) or len(starts) <= k:
        return piece
    db, h = env_db(piece, sr)
    sm = np.convolve(db, np.ones(10) / 10, mode="same")
    lo, hi = int((starts[k - 1] + 0.15) * sr / h), int(starts[k] * sr / h)
    cut = (lo + int(np.argmin(sm[lo:hi])) if hi > lo else hi) * h
    return np.concatenate([piece[:cut], np.zeros(int(secs * sr), dtype=np.float32), piece[cut:]])


def take(voice, text, dials, seed):
    """One read of a passage. Each read is kept in ../.cache/takes/ under what made it (the text, the dials, the seed,
    the narrator's reference), so running again, or auditioning one scene again, reads nothing twice."""
    import hashlib
    ref = open(os.path.join(ROOT, voice.v["reference"]), "rb").read()
    key = hashlib.sha256(json.dumps([text, dials, seed, voice.v["model"], hashlib.sha256(ref).hexdigest()],
                                    sort_keys=True).encode()).hexdigest()[:20]
    path = os.path.join(CACHE, "takes", key + ".wav")
    if os.path.exists(path):
        y, sr = sf.read(path, dtype="float32")
        return y, sr
    y, sr = voice.read(text, dials, seed)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sf.write(path, y, sr, subtype="FLOAT")
    return y, sr


def perform(voice, script, scene, ls, seed):
    """One take of a passage: (pieces, sr, heard), one trimmed piece per line; pieces is None if a word differs."""
    v = script["voice"]
    y, sr = take(voice, " ".join(said(l, v.get("say", {})) for l in ls), v["dials"][scene], seed)
    pieces, heard = split_lines(y, sr, [l["text"] for l in ls])
    return ([beat(tighten(trim(p, sr), sr), sr, l) for p, l in zip(pieces, ls)] if pieces else None), sr, heard


def main():
    sp = os.path.join(ROOT, "script.json")
    script = json.load(open(sp))
    v, scenes, lines = script["voice"], script["scenes"], script["lines"]
    audition = int(sys.argv[sys.argv.index("--audition") + 1]) if "--audition" in sys.argv else 0
    only = sys.argv[sys.argv.index("--only") + 1].split(",") if "--only" in sys.argv else None
    voice = Voice(v)
    out = os.path.join(ROOT, "audio")
    os.makedirs(os.path.join(out, "lines"), exist_ok=True)

    takes = dict(v.get("takes", {}))
    clips, ref = {}, None
    for key, name, ls in passages(script):
        fresh = audition if (only is None or key in only or name in only) else 0
        seeds = ([takes[key]] if key in takes else []) + [1000 + 97 * k + 13 * len(key) for k in range(fresh)]
        best = None
        for seed in seeds or [7]:
            t0 = time.time()
            pieces, sr, heard = perform(voice, script, name, ls, seed)
            if pieces is None:
                print(f"{key} seed {seed}: words differ, not used: {heard}")
                continue
            y = np.concatenate(pieces)
            m = measure(y, sr)
            wpm = sum(len(words(l["text"])) for l in ls) / (len(y) / sr) * 60
            paces = [pace(p, sr, l) for p, l in zip(pieces, ls)]
            misheard = [f"{l['id']}: {p['heard']}" for p, l in zip(paces, ls) if not p["ok"]]
            if misheard:   # each line, read back on its own, must also be word for word: the final check reads them so
                print(f"{key} seed {seed}: a line differs when read back on its own, not used: {'; '.join(misheard)}")
                continue
            slow = sum((unnatural(p, l) for p, l in zip(paces, ls)), [])
            fit = take_fit(scenes[name], m, wpm, ref) + 3 * len(slow)
            print(f"{key} seed {seed}: fit {fit:.2f} ({wpm:.0f} wpm, {m['f0']:.0f} Hz, {m['loud']:.1f} dB) in {time.time() - t0:.0f}s"
                  + (f"; unnaturally slow: {'; '.join(slow)}" if slow else ""))
            if best is None or fit < best[0]:
                best = (fit, seed, pieces, sr, m)
        if best is None:
            sys.exit(f"{key}: no take read the script word for word; try --audition with more takes")
        _, takes[key], pieces, sr, m = best
        ref = ref or m
        for l, p in zip(ls, pieces):
            clips[l["id"]] = (p, sr)

    # the track: the lead-in, each line and the pause after it, the tail, over the room tone
    sr = clips[lines[0]["id"]][1]
    timings, t = [], script["leadIn"]
    for l in lines:
        p = clips[l["id"]][0]
        sf.write(os.path.join(out, "lines", l["id"] + ".wav"), p, sr, subtype="PCM_16")
        timings.append({"id": l["id"], "scene": l["scene"], "start": round(t, 3), "end": round(t + len(p) / sr, 3), "text": l["text"]})
        t += len(p) / sr + l["pause"]
    total = t + script["tail"]
    track = room_tone(int(total * sr) + 1, sr, v.get("roomToneDb", -62))
    for l, tm in zip(lines, timings):
        p = clips[l["id"]][0]
        a = int(tm["start"] * sr)
        track[a:a + len(p)] += p
    track *= 0.89 / max(1e-6, float(np.max(np.abs(track))))  # peak at -1 dBFS; loudness is set in the final mix
    sf.write(os.path.join(out, "narration.flac"), track, sr, subtype="PCM_16")

    # every line read back: the words as written, and when each starts (a hyphenated word starts where its first piece does)
    bad = 0
    for l, tm in zip(lines, timings):
        heard, starts = hear(clips[l["id"]][0], sr)
        ok = words(heard) == words(l["text"])
        bad += not ok
        print(f"{'ok ' if ok else 'DIFF'} {l['id']}: {heard}")
        said_words = l["text"].split()
        pieces = [len([x for x in w.split("-") if x]) for w in said_words]
        if ok and len(starts) == sum(pieces):
            firsts, i = [], 0
            for n in pieces:
                firsts.append(starts[i])
                i += n
            tm["words"] = [{"w": w, "t": round(tm["start"] + s, 3)} for w, s in zip(said_words, firsts)]

    report = scene_report(scenes, clips, lines)
    paces = {l["id"]: pace(clips[l["id"]][0], sr, l) for l in lines}
    slow = sum((unnatural(paces[l["id"]], l) for l in lines), [])
    report["pace"] = {"syllables_per_second": round(sum(sum(syllables(w) for w in l["text"].split()) for l in lines)
                                                    / sum(len(clips[l["id"]][0]) / sr for l in lines), 2),
                      "slowest_line": min((p["rate"], i) for i, p in paces.items() if sum(syllables(w) for w in next(
                          l for l in lines if l["id"] == i)["text"].split()) >= 8),
                      "longest_hold": max((p["longest"], i, p["where"]) for i, p in paces.items()),
                      "longest_pause_between_lines": max(l["pause"] for l in lines), "unnatural": slow}
    print("pace:", json.dumps(report["pace"]))
    for name, r in report["scenes"].items():
        print(f"{name:7} pitch {r['register']:+5.2f} st (map {r['register_target']:+d})  pace {r['wpm']:3d} wpm (map {r['wpm_target']})"
              f"  loudness {r['loudness']:+5.2f} dB (energy {r['energy']})")
    print(f"follows the map: pitch level {report['register_follow']}, pace {report['pace_follow']}, energy {report['energy_follow']};"
          f" pitch spread {report['register_spread']} semitones")
    json.dump({"voice": {**v, "takes": takes}, "sampleRate": sr, "duration": round(total, 3), "tonality": report, "lines": timings},
              open(os.path.join(out, "timings.json"), "w"), indent=1)
    if audition:
        script["voice"]["takes"] = takes
        json.dump(script, open(sp, "w"), indent=2, ensure_ascii=False)
        open(sp, "a").write("\n")
        print("script.json: voice.takes =", takes)
    print(f"narration: {total:.2f}s; speech check:", "every line reads back as written" if not bad else f"{bad} line(s) differ")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
