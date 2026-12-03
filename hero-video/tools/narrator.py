#!/usr/bin/env python3
"""The narrator's voice: one reference read, designed from the casting brief in ../script.json (a man in his forties, a
low, warm voice with a little grit, plainspoken American) with Qwen3-TTS 12Hz 1.7B VoiceDesign (Apache 2.0), reading the
opening lines as the map directs them. tools/voice.py performs the whole narration in this voice.

The voice is designed, not cloned: it belongs to no real person. audio/narrator.flac is committed and is the voice; this
tool records how it was made, and makes it again (the same on the same kind of machine; elsewhere a close relative).

    python3 -m venv .venv-design && .venv-design/bin/pip install qwen-tts soundfile
    .venv-design/bin/python tools/narrator.py      # writes audio/narrator.flac (about a minute on 4 CPU cores)
"""
import json, os
import numpy as np
import soundfile as sf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL, SEED = "Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign", 7


def main():
    import torch
    from huggingface_hub import snapshot_download
    from qwen_tts import Qwen3TTSModel
    torch.set_num_threads(os.cpu_count() or 4)
    s = json.load(open(os.path.join(ROOT, "script.json")))
    opening = [l for l in s["lines"] if l["scene"] == "work"]
    text = " ".join(l.get("read", l["text"]) for l in opening)
    instruct = " ".join([s["casting"], s["scenes"]["work"]["direct"]] + [l["direct"] for l in opening])
    path = snapshot_download(MODEL, local_dir=os.path.join(ROOT, ".cache", MODEL.split("/")[-1]))
    m = Qwen3TTSModel.from_pretrained(path, device_map="cpu", dtype=torch.bfloat16, attn_implementation="sdpa")
    torch.manual_seed(SEED)
    wavs, sr = m.generate_voice_design(text=text, language="English", instruct=instruct)
    sf.write(os.path.join(ROOT, "audio", "narrator.flac"), np.asarray(wavs[0], dtype=np.float32), sr, subtype="PCM_16")
    print(f"audio/narrator.flac: {len(wavs[0]) / sr:.2f}s, {MODEL}, seed {SEED}")


if __name__ == "__main__":
    main()
