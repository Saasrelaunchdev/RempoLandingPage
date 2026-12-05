# The hero's story film

A 1:43 animated film: **"Your reputation, as good as your work."** Until 2026-12-01 a click on the landing page's hero
picture (or, on a phone, the "Watch the story" link) opened it with sound and captions in the page's video dialog
(`assets/proof.js`, the same player as the video testimonials). At the owner's request the hero now opens the VSL, the
founder's video (`assets/vsl.js`), and the film is no longer on the page. It stays here and in `media/hero-video/`;
to show it again, give a `[data-vt="film"]` figure its sources, as the hero had (see the commit that added it, c838fe2).

The story, for an HVAC or plumbing owner:

1. **The work.** Your crew does great work: furnaces fixed the same day, leaks found on the first visit, customers who
   would recommend you to anyone.
2. **The quiet.** A happy customer is a quiet one. They mean to leave a review, then life happens, and the shop is on
   to the next call. The reviews that never get written hang over the houses as empty outlines.
3. **The night search.** Across town, water on a basement floor at 9 pm. She searches for a plumber. Your shop has the
   better rating, but its newest review is five months old with no reply. The shop down the road got one two days ago
   and answered every review. She calls them.
4. **The cost.** Three in four people look for reviews from the last three months; four in five lean toward a business
   that replies to all its reviews (BrightLocal, Local Consumer Review Survey 2026, on screen). Every great job that
   never becomes a review is proof you earned and never got to use. You did the better work; they just had the proof.
5. **Rempo.** Connected to the job software you already use: a job marked complete, a thank-you with your crew's photo
   and the customer's first name, one reminder, a reply written for every review. The same honest ask to every
   customer, and nothing for you to run.
6. **The after.** Every customer asked, every review answered. The next search at nine at night shows your recent
   reviews and replies, and the call comes to you. It closes on the hero's own picture and its headline.

The words keep to the go-to-market brain's claim rules (`Saasrelaunchdev/rempogtmbuild`, `GTM-BRIEF.md` section 5 and
dashboards 03 and 06): no promised reviews, ratings, rankings, calls or jobs; a source on screen for every statistic;
the same honest ask to every customer (no filtering, no incentives, no staff names, no suggested wording); nothing
blames staff; no em dashes. `tests/unit/hero-video.test.mjs` checks the narration, the words on screen and the
captions. The names are the page's own sample (Maple Street Plumbing, Dana); the competitor is "Down the Road
Plumbing". The job software is never named.

## What is where

| Path | What it is |
|---|---|
| `script.json` | The narration, one line per entry, and how it is performed: the tonality map (each scene's feeling, energy, pace, pitch level and direction; each line's words to land on, its direction and the pause after it), the voice settings and each statistic's source. The one place the words live |
| `audio/narration.flac`, `audio/timings.json` | The voiceover as one track, when each line and word is spoken (the film's clock: the picture, the captions and the sound follow it), and its tonality report (each scene's pitch level, pace and loudness against the map) |
| `audio/picture.json` | The narration the scenes were drawn to (the first voiceover's timing): every second written in `story.js` is a moment of it |
| `src/warp.js`, `tools/clock.py` | The map from the film's clock to the picture's: every line and every word a scene is keyed to lands where the voiceover says it, and the picture runs smoothly in between, so it follows any read. `clock.py` is the same map for the sounds tied to a moment of the picture |
| `audio/mix.wav` (not committed: `tools/mix.py` makes it) | The finished sound: the narration, a quiet music bed and a few effects, at -16.5 LUFS like the testimonial |
| `src/` | The film itself: a page that draws any moment of it. `kit.js` (the 3D pieces in the style of the page's art), `town.js` (the town, the basement, the crew photo), `stage.js` (renderer, light, day and night), `story.js` (the shots), `ui.css` (the cards, the phone, the statistics, in the page's fonts and colours) |
| `audio/narrator.flac`, `tools/narrator.py` | The narrator's voice: one reference read, designed from the casting brief with Qwen3-TTS VoiceDesign |
| `tools/voice.py` | Performs the voiceover with Chatterbox in the narrator's voice, scene by scene from the tonality map, and checks every take with speech recognition |
| `tools/mix.py` | Makes the music bed and the effects (synthesised, so nothing to license) and mixes them under the voice |
| `tools/render.mjs` | Renders every frame in headless Chromium, checks that a fresh browser draws a sample of them the same, then encodes `../media/hero-video/` |
| `rendered-from.json`, `tools/sources.mjs` | What the film in `../media/hero-video/` was rendered from (a hash of `src/`, `audio/timings.json`, `audio/picture.json` and `package-lock.json`). `npm test` fails while they differ, because the site would still be playing the film made before the change |
| `tools/preview.mjs` | Single frames at chosen moments, for checking a change without rendering it all |
| `tools/captions.mjs` | The WebVTT captions, from the voiceover's timing |

## The voice

The narration is performed, not read. The first voiceover (Kokoro-82M, 2026-11-13) read every line on its own at one
speed: every scene sat within half a semitone of the same pitch, the gentle scene was the fastest, and 29 of 30
sentences fell the same way. On 2026-12-02 the owner asked for a natural storyteller, still a man, from open-source
voices, with the tonality as the main thing. So:

- **The tonality map** (`script.json`): each scene's feeling, energy, pace (words a minute while speaking), pitch level
  (semitones against the opening) and a direction in plain English; each line's words to land on, its own direction,
  the pause after it and, where a pause belongs inside it, the text as read. The words themselves (`text`) are the
  captions, word for word, under the claim rules.
- **The narrator** (`audio/narrator.flac`, `tools/narrator.py`): a voice designed, not cloned, from the casting brief
  (a man in his forties, a low, warm voice with a little grit, plainspoken American, a peer across the counter) with
  Qwen3-TTS 12Hz 1.7B VoiceDesign (Apache 2.0). It belongs to no real person.
- **The performance** (`tools/voice.py`): Chatterbox 0.1.7 (Resemble AI, MIT) reads each scene in one go in the
  narrator's voice (the long scenes in two passages), with the scene's emotion and pace set from the map
  (`voice.dials`: exaggeration, the emotion's intensity; tempo, how fast the narrator's reference read is played to
  the voice, which sets the read's pace, as Chatterbox takes its pace from it, never much below 0.75 of its own pace,
  as a reference slowed further makes the voice drawl; pitch, how far in semitones that
  reference is moved, which sets the register: lower and closer for the night search, lifted for the turn to Rempo).
  Where a line's `read` has "...", the beat is cut into the line. Each passage is read several times; a take whose words differ from the script
  (speech recognition, Parakeet TDT 0.6B v2 through `sherpa-onnx`) is never used, and of the rest the one whose pitch
  level, pace and loudness come closest to the map is kept (its seed in `voice.takes`), unless it drags: a take
  that holds a word or a silence over 0.85 s, or reads a whole line under 3.6 syllables a second, loses to one that
  does not (the owner heard "But a happy customer is a quiet one" drag, 2026-12-05). The lines go back together
  with the map's pauses over a faint room tone, breaths kept.
- **The check** (`audio/timings.json`, `tonality`): each scene's pitch level, pace and loudness against the map, and how
  closely the read follows it across the story. `tests/unit/hero-video.test.mjs` fails if the read goes flat again.

Everything runs on this machine's CPU, with no account and no API key; the models come from Hugging Face. Chatterbox
marks the files it makes with Resemble AI's inaudible Perth watermark, which says the voice is synthetic.

The picture follows the read's pace: the scenes were drawn to the first narration (`audio/picture.json`), and
`src/warp.js` maps each moment of the film to the moment of the picture to draw, so every line and every word a scene
is keyed to lands where the voice says it. The sounds tied to a moment of the picture follow the same map
(`tools/clock.py`). To use another voice later (for example a voice actor), record the same lines, put them on one
track as `audio/narration.flac` with each line's start and end and each word's start in `audio/timings.json` (the
format `tools/voice.py` writes), then rerun the mix and the render: the picture, the captions and the sound follow.

## Rebuild it

```bash
cd hero-video
npm install                                   # three
python3 -m venv .venv && .venv/bin/pip install chatterbox-tts==0.1.7 sherpa-onnx praat-parselmouth scipy
.venv/bin/python tools/voice.py               # only when the words, the map or the voice change (about 10 minutes
                                              # on 4 CPU cores; --audition 3 to try 3 more takes of every passage)
.venv/bin/python tools/mix.py                 # the sound
node tools/render.mjs                         # every frame (about an hour on 4 CPU cores), then ../media/hero-video/
```

The narrator's voice is made once (`tools/narrator.py`, in its own environment: `pip install qwen-tts`), and only when
the casting brief changes.

For a change to the picture only (the scenes, not the words or the voice), `node tools/render.mjs --keep-sound` keeps
each film's sound and length: the sound is copied, packet for packet, from the films already in `../media/hero-video/`,
and the picture ends on the frame theirs did. No Python and no `audio/mix.wav` needed.

Every frame depends on its time only, whichever of the browsers draws it and whatever that browser drew before:

- **The scene and the cards.** A frame starts from the 3D world and the 2D layer as they were built (`asBuilt` in
  `src/story.js`), then the shot sets what that moment shows, so nothing one frame changes lasts into the next. A shot
  sets everything it shows: what it leaves alone is as built. (A parked van once kept the wheel angle of the last drive
  its browser had drawn, and the drops behind the search hung wherever that browser's last basement frame left them.)
- **The drawing.** Before each screenshot the renderer takes the 2D layer out for one frame, so the browser draws the
  cards anew. Chromium otherwise keeps a card as it drew it in an earlier frame, up to half a pixel off, and frames from
  different browsers made still text shimmer.
- **The check.** Before it encodes, the render has one fresh browser draw a sample of frames again in a shuffled order
  (one in the middle of every shot and 16 more), and each must match the frame on disk byte for byte, or nothing is
  encoded. `--no-check` skips it, for frames rendered on another machine.

`node tools/preview.mjs 12 34.5 80` saves the frames at those seconds to `out/` (a few seconds each), and
`node tools/serve.mjs` serves `http://127.0.0.1:8790/src/?t=34.5` (any moment) or `?play` to watch it run.
The render skips frames already in `out/frames/`: after a change, delete the frames of the seconds it touches
(frame number = seconds x 30) and run it again. The frames drawn again match the ones kept, since no frame depends on
the frames drawn before it, and the check also catches a kept frame from before the change if it lands on one.
