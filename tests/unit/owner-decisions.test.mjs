// The owner's decisions, pinned. Each test is one change the owner asked for and approved (see "Owner decisions" in
// CLAUDE.md). A later update must not undo any of them unless the owner explicitly asks to undo that one; in that case,
// change or remove its test in the same commit and say so in the commit message.
//
// Why this file exists: on Nov 7-8, 2026 three sessions worked on three branches started from an out-of-date main, and
// each one's preview was promoted to production on its own. The caption notes came back on the live site, and /admin
// and the case studies disappeared from it. These tests fail if a merge or an edit does that again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const read = (p) => readFileSync(ROOT + p, "utf8");
// Plain messages: on failure, say what broke without printing the whole page.
const has = (src, re, msg) => assert.ok(re.test(src), msg);
const hasNot = (src, re, msg) => assert.ok(!re.test(src), msg);

const LANDING = ["index.html", "customers/index.html", "customers/recent/index.html", "customers/replies/index.html", "customers/request/index.html"];
const CASE_STUDY_TEMPLATE = "assets/proof-render.mjs";

test("2026-11-07: no caption notes under the pictures (no \"Illustration · ...\", no \"sample ... demo data\" chips)", () => {
  for (const p of LANDING) {
    const html = read(p);
    hasNot(html, /class="proof-chip/, `${p}: a caption chip is back`);
    hasNot(html, /Illustration · /, `${p}: an "Illustration · ..." caption is back`);
    hasNot(html, /demo data/, `${p}: a "demo data" caption is back`);
  }
});

test("2026-11-07: the phone pass is in place on both landing pages (phone-only and PC-only words)", () => {
  for (const p of LANDING) {
    const html = read(p);
    has(html, /max-width:\s*599px/, `${p}: the phone layout rules are gone`);
    has(html, /class="[^"]*\bm-(only|hide)\b/, `${p}: the phone-only / PC-only words are gone`);
  }
});

test("2026-11-08: the legal pages exist and every footer links them", () => {
  for (const p of ["legal/index.html", "legal/terms/index.html", "legal/privacy/index.html", "legal/privacy-choices/index.html", "legal/sms/index.html"]) {
    assert.ok(existsSync(ROOT + p), `${p} is missing`);
  }
  for (const p of [...LANDING, CASE_STUDY_TEMPLATE]) {
    const src = read(p);
    has(src, /href="\/legal\/terms"/, `${p}: the footer lost its Terms link`);
    has(src, /href="\/legal\/privacy"/, `${p}: the footer lost its Privacy Policy link`);
    has(src, /href="\/legal\/privacy-choices"/, `${p}: the footer lost "Do Not Sell or Share My Personal Information"`);
  }
});

test("2026-11-08: the call form carries the notice at collection", () => {
  has(read("index.html"), /class="legal-note"/, "index.html: the notice above the form's button is gone");
});

test("2026-11-07/08: case studies, the video testimonial and /admin are on the landing page and deployed", () => {
  const html = read("index.html");
  has(html, /<section id="results"/, "index.html: the case studies section is gone");
  for (const p of ["admin/index.html", "api/admin.mjs", "api/admin-ingest.mjs", "api/proof.mjs", "api/case-study.mjs", "media/testimonials/german-aquino.mp4"]) {
    assert.ok(existsSync(ROOT + p), `${p} is missing`);
  }
});

test("every page area keeps its route and function in vercel.json (merging must keep both sides)", () => {
  const v = JSON.parse(read("vercel.json"));
  const fns = Object.keys(v.functions || {});
  for (const f of ["api/lead.mjs", "api/meta-lead.mjs", "api/admin.mjs", "api/admin-ingest.mjs", "api/proof.mjs", "api/case-study.mjs"]) {
    assert.ok(fns.includes(f), `vercel.json: the function ${f} is gone`);
  }
  const rewrites = (v.rewrites || []).map((r) => r.source);
  for (const s of ["/customers", "/customers/:page", "/legal", "/legal/:page", "/case-studies/:slug", "/admin"]) {
    assert.ok(rewrites.includes(s), `vercel.json: the rewrite for ${s} is gone`);
  }
  assert.ok(existsSync(ROOT + "customers/index.html"), "customers/ (the Meta ads page) is missing");
});

test("2026-11-10: the self-serve checkout at /start hands every buyer to GoHighLevel (since 2026-12-12, at the owner's request, the thank-you page books the setup call instead of showing the onboarding link)", () => {
  for (const p of ["start/index.html", "start/welcome/index.html", "start/start.css", "start/start.mjs", "start/welcome.mjs", "api/checkout.mjs",
    "api/stripe-webhook.mjs", "checkout/checkout.sql", "checkout/README.md"]) {
    assert.ok(existsSync(ROOT + p), `${p} is missing`);
  }
  for (const p of ["start/index.html", "start/welcome/index.html"]) {
    const src = read(p);
    has(src, /href="\/legal\/terms"/, `${p}: the footer lost its Terms link`);
    has(src, /href="\/legal\/privacy"/, `${p}: the footer lost its Privacy Policy link`);
    has(src, /href="\/legal\/privacy-choices"/, `${p}: the footer lost "Do Not Sell or Share My Personal Information"`);
  }
  const page = read("start/index.html");
  has(page, /class="legal-note"/, "start/index.html: the notice at collection above the pay button is gone");
  has(page, /name="consentEmail"/, "start/index.html: the email consent box is gone");
  has(page, /name="consentPhone"/, "start/index.html: the text consent box is gone");
  has(read("start/start.css"), /max-width:\s*599px/, "start/start.css: the phone layout rules are gone");
  // The thank-you page showed the onboarding link here until 2026-12-12; the owner had it book the setup call instead
  // (its own test below). The onboarding email still sends the link (2026-12-01).
  const hook = read("api/stripe-webhook.mjs");
  has(hook, /verifySignature\(/, "api/stripe-webhook.mjs no longer checks Stripe's signature");
  has(hook, /handOffPurchase\(/, "api/stripe-webhook.mjs no longer hands the buyer to GoHighLevel");
  const v = JSON.parse(read("vercel.json"));
  for (const f of ["api/checkout.mjs", "api/stripe-webhook.mjs"]) assert.ok(Object.keys(v.functions || {}).includes(f), `vercel.json: the function ${f} is gone`);
  const rewrites = (v.rewrites || []).map((r) => r.source);
  for (const s of ["/start", "/start/welcome"]) assert.ok(rewrites.includes(s), `vercel.json: the rewrite for ${s} is gone`);
});

test("2026-12-01: every paid buyer is emailed their setup link by the site, and both pages lead to the same checkout", () => {
  // The onboarding email: from the site through Resend, once per purchase, beside the GoHighLevel handoff
  assert.ok(existsSync(ROOT + "api/_lib/checkout/onboarding.mjs"), "api/_lib/checkout/onboarding.mjs (the onboarding email) is missing");
  const hook = read("api/stripe-webhook.mjs");
  has(hook, /\bonboard\(p, \{ link, origin, before: Boolean\(prior && prior\.onboarding_email_at\) \}\)/,
    "api/stripe-webhook.mjs no longer emails the paid buyer their setup link (once per purchase)");
  has(hook, /handOffPurchase\(/, "api/stripe-webhook.mjs no longer hands the buyer to GoHighLevel");
  const mail = read("api/_lib/checkout/onboarding.mjs");
  has(mail, /"idempotency-key": `onboarding-\$\{p\.sessionId\}`/, "the onboarding email lost its once-per-purchase key");
  has(mail, /Start my setup/, "the onboarding email lost its Start my setup button");
  has(read("checkout/checkout.sql"), /onboarding_email_at/, "checkout/checkout.sql no longer remembers that the buyer was emailed");
  // The thank-you page said the link was emailed too until 2026-12-12, when the owner had it book the setup call instead
  // Both pages: Get started goes to /start by itself once the checkout is open, the call form (or no link) until then
  const landing = read("index.html");
  has(landing, /"checkoutUrl":"\/start","checkoutCheck":"\/api\/checkout"/, "index.html: Get started no longer goes to /start once the checkout is open");
  has(landing, /a\.dataset\.cta === "buy" \? checkoutOpen :/, "index.html: Get started no longer keeps the call form until the checkout is open");
  const site = read("meta/content/site.mjs");
  has(site, /\bcheckoutUrl: "\/start",/, "meta/content/site.mjs: the Meta ads page's Get started no longer goes to /start");
  has(site, /\bcheckoutCheck: "\/api\/checkout",/, "meta/content/site.mjs: the Meta ads page no longer asks whether the checkout is open");
  for (const p of LANDING.filter((x) => x.startsWith("customers/"))) {
    has(read(p), /"checkoutUrl":"\/start","checkoutCheck":"\/api\/checkout"/, `${p}: built without the checkout link (node meta/tools/build.mjs)`);
  }
  has(read("customers/assets/app.js"), /function askCheckout\(\)/, "customers/assets/app.js: the Meta ads page no longer offers the checkout once it is open");
  has(read("start/start.mjs"), /prefillFromGapCheck\(\);/, "/start no longer fills in what the Meta ads page's Gap Check already has");
  has(read("api/_lib/checkout/ghl.mjs"), /`rempo-from-\$\{p\.landing\}`/, "GoHighLevel no longer hears which page the buyer came from");
});

test("2026-11-12: the Meta ads page (/customers) shows the real case studies and German Aquino's video testimonial", () => {
  for (const p of LANDING.filter((x) => x.startsWith("customers/"))) {
    const html = read(p);
    has(html, /<section id="results"/, `${p}: the case studies section is gone`);
    has(html, /href="\/case-studies\/junkaway-movers\/"/, `${p}: the Junkaway & Movers case study is gone`);
    has(html, /href="\/case-studies\/ranchero-plumbing\/"/, `${p}: the Ranchero Plumbing case study is gone`);
    has(html, /<section id="testimonials"[\s\S]*german-aquino\.mp4/, `${p}: German Aquino's video testimonial is gone`);
  }
});

test("2026-11-13: the story film (male voiceover, captions) stays in the repository; since 2026-12-01, at the owner's request, the hero opens the VSL instead", () => {
  for (const f of ["rempo-story.mp4", "rempo-story.webm", "rempo-story.en.vtt", "rempo-story-poster.webp"]) {
    assert.ok(existsSync(ROOT + "media/hero-video/" + f), `media/hero-video/${f} is missing`);
  }
  has(read("assets/proof.js"), /const initFilm = /, "assets/proof.js can no longer open a film");
  assert.ok(existsSync(ROOT + "hero-video/script.json"), "hero-video/ (the film's sources) is missing");
});

test("2026-11-13: the story film does not flicker (sidewalks, cards), and the site plays the film rendered from the scenes as they are", async () => {
  const town = read("hero-video/src/town.js");
  has(town, /export const GRASS = \{ y: -?[\d.]+, h: [\d.]+ \}/, "hero-video/src/town.js: the grass's height (GRASS) is gone");
  const walk = town.match(/\bwalk: GROUND \+ ([\d.]+)/);
  assert.ok(walk && +walk[1] >= 0.004, "hero-video/src/town.js: the sidewalks sit on the grass top again, so the film flickers white and green");
  has(read("hero-video/tools/render.mjs"), /window\.seek\(t\), i \/ FPS\);\s*await page\.evaluate\(redraw\);\s*await page\.screenshot\(/,
    "hero-video/tools/render.mjs: the frames are taken without redrawing the 2D layer, so the cards' text can shimmer");
  const { sourcesHash } = await import("../../hero-video/tools/sources.mjs");
  assert.ok(existsSync(ROOT + "hero-video/rendered-from.json"), "hero-video/rendered-from.json is missing: render the film (node hero-video/tools/render.mjs)");
  assert.equal(JSON.parse(read("hero-video/rendered-from.json")).sources, sourcesHash(),
    "media/hero-video/ was rendered from older scenes than hero-video/ holds: render the film again (node hero-video/tools/render.mjs)");
});

test("2026-11-14: every frame of the story film depends on its time alone, and the render checks it before encoding", () => {
  const story = read("hero-video/src/story.js");
  has(story, /function update\(t\) \{[^}]*?asBuilt\(\);[^}]*?rest\(\);[^}]*?cur\.fn\(t\);/,
    "hero-video/src/story.js: a frame no longer starts from the world and the 2D layer as built, so what earlier frames left behind can show");
  const render = read("hero-video/tools/render.mjs");
  has(render, /async function check\(\)[\s\S]*?window\.seek\(t\), i \/ FPS\);\s*await page\.evaluate\(redraw\);[\s\S]*?shot\.equals\(await readFile\(FRAMES \+ name\(i\)\)\)/,
    "hero-video/tools/render.mjs: the check that a fresh browser draws the frames byte for byte as on disk is gone");
  has(render, /if \(!flag\('no-check'\)\) await check\(\);\s*if \(!flag\('frames-only'\)\) await encode\(\);/,
    "hero-video/tools/render.mjs: the film is encoded without the check that a fresh browser draws its frames the same");
});

test("2026-11-14: the Review Race lives in its own repository (Saasrelaunchdev/RempoRaceTool), none of it is here, and /customers keeps the Gap Check until the owner confirms the merge", () => {
  for (const p of ["review-race", "api/race.mjs", "api/race-cron.mjs", "customers/assets/race"]) {
    assert.ok(!existsSync(ROOT + p), `${p} is in this repository, but the Review Race lives in Saasrelaunchdev/RempoRaceTool until the owner confirms the merge`);
  }
  const fns = Object.keys(JSON.parse(read("vercel.json")).functions || {});
  assert.ok(!fns.some((f) => /race/.test(f)), "vercel.json runs a Review Race function, but the race lives in Saasrelaunchdev/RempoRaceTool until the owner confirms the merge");
  assert.ok(existsSync(ROOT + "api/meta-lead.mjs") && existsSync(ROOT + "meta/api/lead.mjs"), "the Gap Check's function (api/meta-lead.mjs, meta/api/lead.mjs) is gone");
  for (const p of LANDING.filter((x) => x.startsWith("customers/"))) {
    const html = read(p);
    has(html, /id="gap-check"/, `${p}: the Gap Check is gone`);
    has(html, /"endpoint":"\/api\/meta-lead"/, `${p}: the Gap Check no longer sends to /api/meta-lead`);
    hasNot(html, /data-review-race|\/assets\/race\//, `${p}: the Review Race is on the page, but it lives in Saasrelaunchdev/RempoRaceTool until the owner confirms the merge`);
  }
});

test("2026-12-02: the story film's voiceover is performed by an open-source male voice, directed by the tonality map, and the picture follows its pace", () => {
  const script = JSON.parse(read("hero-video/script.json"));
  const t = JSON.parse(read("hero-video/audio/timings.json"));
  assert.ok(Object.keys(script.scenes || {}).length >= 7 && script.casting, "hero-video/script.json: the tonality map (casting, scenes) is gone");
  assert.equal(t.voice.narrator, "male", "hero-video/audio/timings.json: the narrator is no longer a male voice");
  has(String(t.voice.license), /^(Apache-2\.0|MIT)$/, "hero-video/audio/timings.json: the voice is no longer an open-source model under a permissive license");
  assert.ok(t.tonality && t.tonality.register_follow >= 0.5 && t.tonality.register_spread >= 1.5,
    "hero-video/audio/timings.json: the voiceover no longer follows the tonality map (it reads flat again)");
  has(read("hero-video/src/index.html"), /window\.seek = \(t\) => story\.update\(clock\.toPicture\(t\)\)/,
    "hero-video/src/index.html: the picture no longer follows the voiceover's pace (src/warp.js)");
  has(read("hero-video/tools/mix.py"), /from clock import film_time as F/, "hero-video/tools/mix.py: the sounds tied to the picture no longer follow the voiceover's pace");
});

test("2026-12-05: the story film's narrator speaks at a natural, quicker pace: no drawn-out words, no long silences, no slow lines", () => {
  // The owner heard "But a happy customer is a quiet one" (0:14) drag in a way no person speaks: the voice was slowed to
  // 58% to reach a slow target, and pauses of up to 1.5 s sat between lines (1.8 s inside one). Measured from the
  // voiceover's word timings (hero-video/audio/timings.json).
  const t = JSON.parse(read("hero-video/audio/timings.json"));
  const syl = (w) => { w = w.toLowerCase().replace(/[^a-z]/g, ""); let n = (w.match(/[aeiouy]+/g) || []).length; if (w.length > 2 && w.endsWith("e") && !w.endsWith("le")) n--; return Math.max(1, n); };
  const r2 = (x) => Math.round(x * 100) / 100;   // timings are stored to the millisecond: compare to the hundredth
  let all = 0, time = 0;
  t.lines.forEach((l, i) => {
    const n = l.text.split(/\s+/).reduce((a, w) => a + syl(w), 0), d = l.end - l.start;
    all += n; time += d;
    if (n >= 8) assert.ok(n / d >= 3.5, `line ${l.id} ("${l.text}") reads at ${(n / d).toFixed(2)} syllables a second: unnaturally slow`);
    assert.ok(l.words, `line ${l.id} has no word timings: run hero-video/tools/voice.py`);
    // a word with the pause after it: a short beat may follow a sentence's end inside a line, a shorter one a comma
    const starts = l.words.map((w) => w.t).concat(l.end - 0.1);
    l.words.forEach((w, k) => {
      const last = k === l.words.length - 1, allow = !last && /[.?!]$/.test(w.w) ? 1.1 : !last && /[,;:]$/.test(w.w) ? 1.0 : 0.9;
      assert.ok(r2(starts[k + 1] - starts[k]) <= allow,
        `line ${l.id} holds "${w.w}" (or a silence after it) for ${(starts[k + 1] - starts[k]).toFixed(2)} s: no one speaks like that`);
    });
    if (t.lines[i + 1]) assert.ok(r2(t.lines[i + 1].start - l.end) <= 0.9, `${(t.lines[i + 1].start - l.end).toFixed(2)} s of silence after line ${l.id}: the read drags`);
  });
  assert.ok(all / time >= 3.9, `the narration averages ${(all / time).toFixed(2)} syllables a second: the owner asked for a quicker pace`);
});

test("2026-11-18: in the story film, the headlights of your van come on as the phone rings at your shop, not before", () => {
  const ring = read("hero-video/src/story.js").match(/\n  shot\([\d.]+, 'ringYours', \(t\) => \{([\s\S]*?)\n  \}\);/);
  assert.ok(ring, "hero-video/src/story.js: the shot where the phone rings at your shop (ringYours) is gone");
  const on = ring[1].search(/T\.vans\.yours\.userData\.lightsOn = [^;\n]*\bprog\(t, /), night = ring[1].search(/\bnight\(1\b/);
  assert.ok(on >= 0 && night > on,
    "hero-video/src/story.js: the ringing shot no longer turns your van's headlights on as the phone rings, before its night() call, so they are on from the start of the shot");
});

test("2026-12-01: the sales video (Mux) plays after /customers' Gap Report section, muted with a tap for sound, Mux Data off; since 2026-12-02, at the owner's request, not under the landing page's Get started", async () => {
  const V = (await import("../../meta/content/site.mjs")).default.vsl;
  assert.ok(V && V.type === "mux" && V.placement === "report" && V.playbackId, "meta/content/site.mjs: site.vsl no longer puts the Mux video after the Gap Report section");
  const html = read("index.html");
  const starting = (html.match(/<section id="starting"[\s\S]*?<\/section>/) || [""])[0];
  has(starting, /data-cta="buy" href="#final">Get started<\/a>/, "index.html: Get started is gone from \"Starting is four things, once.\"");
  hasNot(starting, /class="vsl-frame"|data-vsl=/, "index.html: the video is back under Get started, but the owner had it removed there (2026-12-02); the hero opens it");
  has(html, /<script src="\/assets\/vsl\.js" defer><\/script>/, "index.html no longer loads assets/vsl.js (the hero's video needs it)");
  for (const p of LANDING.filter((x) => x.startsWith("customers/"))) {
    const page = read(p);
    has(page, /<section class="proof sec" id="report"[\s\S]*?<\/section>\s*<section class="proof sec vsl-sec" id="vsl"/, `${p}: the video is no longer right after the Gap Report section`);
    has(page, /<h2 class="vsl-line" id="vsl-h">Want it handled\? Here&#39;s how it works, price included\.<\/h2>/, `${p}: the owner's line above the video is gone`);
    has(page, /<script src="\/assets\/vsl\.js\?v=[a-f0-9]{10}" defer><\/script>/, `${p} no longer loads assets/vsl.js`);
  }
  const js = read("assets/vsl.js");
  for (const [re, what] of [[/playerFrame\(el, \{ autoplay: !quiet, muted: !quiet \}\)/, "autoplay muted"], [/q\.set\("disable-mux-data", "true"\)/, "Mux Data off"],
    [/q\.set\("disable-cookies", "true"\)/, "no cookies"], [/v\.send\("unmute"\)/, "tap for sound"], [/intersectionRatio >= 0\.4 && [^)]*\)\) mount\(/, "loading only when the visitor reaches it"]]) {
    has(js, re, `assets/vsl.js: ${what} is gone`);
  }
  const chapters = JSON.parse(read("media/vsl/rempo-vsl-chapters.json"));
  assert.equal(chapters.length, 12, "media/vsl/rempo-vsl-chapters.json no longer holds the owner's 12 chapters");
});

test("2026-12-01: the VSL is the site's primary video: the hero keeps its animated picture, and a click on it, or the phone's link, opens the VSL with the founder's face on the badge", async () => {
  const V = (await import("../../meta/content/site.mjs")).default.vsl;
  const html = read("index.html");
  const hero = (html.match(/<section id="hero"[\s\S]*?<\/section>/) || [""])[0];
  assert.ok(hero.includes(`<figure class="hero-vis" id="hero-vsl" data-anim data-vsl-dialog="${V.playbackId}" data-vsl-poster="${V.poster.replace(/&/g, "&amp;")}"`),
    "index.html: the hero picture no longer opens the VSL from site.vsl (meta/content/site.mjs), with the same poster");
  has(hero, /<div class="scene sc-street tilt">/, "index.html: the hero's animated street is gone, but the owner keeps it as the hero picture");
  has(hero, /<button class="hero-film" type="button" data-vsl-open [^>]*>\s*<span class="hero-play"[^>]*><span class="hero-face"><img src="\/media\/vsl\/rempo-vsl-founder\.webp"/,
    "index.html: the hero's button no longer opens the VSL with the founder's face on its badge");
  has(hero, /<button type="button" data-vsl-for="hero-vsl"[^>]*><span class="hero-face"><img src="\/media\/vsl\/rempo-vsl-founder\.webp"/, "index.html: the phone's link to the VSL is gone");
  hasNot(hero, /data-vt="film"|data-vt-for=|\/media\/hero-video\//, "index.html: the hero opens the story film again, but the owner made the VSL its video");
  assert.ok(existsSync(ROOT + "media/vsl/rempo-vsl-founder.webp"), "media/vsl/rempo-vsl-founder.webp (the founder's face) is missing");
  const js = read("assets/vsl.js");
  has(js, /querySelectorAll\("\[data-vsl-dialog\]"\)/, "assets/vsl.js no longer opens the VSL in the video dialog");
  has(js, /playerFrame\(src, \{ autoplay: true, muted: false \}\)/, "assets/vsl.js: the VSL no longer plays with sound when the visitor opens it");
});

test("2026-12-05: the ICP is home services, forked from HVAC and plumbing, on the landing page, the Meta ads pages and the legal pages", async () => {
  const LP = read("index.html");
  has(LP, /<meta name="description" content="[^"]*home-service businesses/, "index.html: the description no longer speaks to home-service businesses");
  const hero = (LP.match(/<section id="hero"[\s\S]*?<\/section>/) || [""])[0];
  has(hero, /For home-service businesses/, "index.html: the hero's eyebrow no longer names home-service businesses");
  const trades = ["HVAC", "Plumbing", "Electrical", "Roofing", "Landscaping", "Pest control", "Remodeling", "Moving or junk removal", "Other home service"];
  const offered = [...LP.matchAll(/<input type="radio" name="trade" value="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(offered.length, trades.length * 2, "index.html: both forms (Get started and the call form) should offer the nine home-service trades");
  assert.deepEqual(offered.slice(0, trades.length), trades, "index.html: the Get started form's trades changed");
  assert.deepEqual(offered.slice(trades.length), trades, "index.html: the call form's trades changed");
  const S = (await import("../../meta/content/survey.mjs")).default;
  const trade = S.steps.find((s) => s.key === "trade").options;
  assert.deepEqual(trade.filter((o) => !o.retired).map((o) => o.label), ["HVAC", "Plumbing", "Roofing", "Landscaping", "Another home service"],
    "meta/content/survey.mjs: the Gap Check's trades changed (three rows, so every answer shows in the phone's first screen)");
  assert.ok(trade.some((o) => o.v === "both" && o.retired), "meta/content/survey.mjs: \"HVAC and plumbing\" must stay a valid, retired answer (leads stored before the fork use it)");
  for (const p of LANDING) {
    const html = read(p);
    hasNot(html, /HVAC and plumbing (shop|business|compan)|HVAC or plumbing (shop|business|owner)|For HVAC/i, `${p}: the page speaks to HVAC and plumbing only again`);
    if (p.startsWith("customers/")) {
      has(html, /For home-service business owners/, `${p}: the eyebrow no longer names home-service business owners`);
      hasNot(html, /value="both"/, `${p}: the retired "HVAC and plumbing" answer is offered again`);
    }
  }
  has(read("legal/privacy/index.html"), /home-service companies/, "legal/privacy: the privacy policy no longer describes Rempo's customers as home-service companies");
});

test("2026-12-12: the thank-you page books the setup call: \"You're in.\", Sam's welcome video, the calendar right under it, nothing about the buyer", () => {
  const page = read("start/welcome/index.html");
  has(page, /<title>You're in · Rempo<\/title>/, "start/welcome/index.html: the title is no longer \"You're in · Rempo\"");
  has(page, /<meta name="robots" content="noindex, nofollow">/, "start/welcome/index.html: the page can be indexed");
  const header = (page.match(/<header class="hdr"[\s\S]*?<\/header>/) || [""])[0];
  hasNot(header, /<a /, "start/welcome/index.html: the header has a link again, but nothing on the page may lead away from the calendar");
  const main = (page.match(/<main[\s\S]*?<\/main>/) || [""])[0];
  has(main, /<h1 class="st-h1">You're in\.<\/h1>/, "start/welcome/index.html: the heading is no longer \"You're in.\"");
  // The video, then the calendar, with nothing between them: the video's last frame says "Pick a time below" and points down
  has(main, /<div class="vsl-frame wl-video" id="welcome-video" [^>]*data-vsl-title="Welcome to Rempo: your next step">[^]*?<\/div>\s*(?:<!--[^]*?-->\s*)*<section class="wl-cal" id="setup-call"/,
    "start/welcome/index.html: the setup-call calendar is no longer directly under Sam's welcome video");
  has(main, /<img class="vsl-poster" src="\/media\/welcome\/rempo-welcome-poster-1280\.webp"[^>]*fetchpriority="high"/, "start/welcome/index.html: the poster (Sam smiling, no text) is gone");
  for (const w of [640, 800, 960, 1280, 1920]) assert.ok(existsSync(`${ROOT}media/welcome/rempo-welcome-poster-${w}.webp`), `media/welcome/rempo-welcome-poster-${w}.webp is missing`);
  has(main, /<section class="wl-cal" id="setup-call"[^]*?data-book>Book my setup call<\/button>/, "start/welcome/index.html: the setup call's booking (since 2026-12-17, pick a time and confirm) is gone");
  // Under the calendar: the three facts the owner approved, not the monthly report
  for (const line of ["You approve the wording before any customer hears from us.", "Emails start once your software is connected.",
    "Texts follow once carrier registration clears, usually about a week."]) {
    assert.ok(main.includes(line), `start/welcome/index.html: "${line}" is gone`);
  }
  hasNot(main.replace(/<!--[^]*?-->/g, ""), /monthly report/i, "start/welcome/index.html: the monthly report is on the page, but the owner left it out (only Done For You lists it)");
  has(main, /<details class="wl-tx">\s*<summary><span>Read the transcript<\/span>/, "start/welcome/index.html: the transcript is gone");
  has(page, /<a href="\/legal\/privacy-choices#choices">Cookie settings<\/a>/, "start/welcome/index.html: the footer lost Cookie settings");
  // Nothing about the buyer, and no second action
  hasNot(page, /data-onboarding|data-emailed|data-email|data-first|data-plan|Start my setup/,
    "start/welcome/index.html: the onboarding link or the buyer's details are back, but the owner had the page book the setup call (2026-12-12)");
  const js = read("start/welcome.mjs");
  has(js, /export const VIDEO_PLAYBACK_ID = "[A-Za-z0-9]*";/, "start/welcome.mjs: the video's playback ID is no longer one constant");
  has(js, /src: "\/assets\/vsl\.js"/, "start/welcome.mjs no longer plays the video through the VSL's player (assets/vsl.js)");
  has(js, /history\.replaceState\(/, "start/welcome.mjs no longer takes the session id out of the address");
  // Since 2026-12-17 (the owner's request) the calendar's form opens filled in with the four checkout details: see that
  // test. The page itself still shows nothing about the buyer, and no onboarding link reaches it.
  hasNot(js, /onboardingUrl|textContent = [^;]*details|innerHTML/, "start/welcome.mjs shows the buyer's details, or the onboarding link, on the page");
  hasNot(read("api/checkout.mjs"), /onboardingUrl/, "api/checkout.mjs gives the thank-you page the onboarding link again");
});

test("2026-12-17: the setup-call calendar is the owner's GoHighLevel calendar; its booking page (the fallback) without form_embed.js, its form filled in by message", () => {
  const page = read("start/welcome/index.html");
  const markup = page.replace(/<!--[^]*?-->/g, "");
  // Since the owner's later choice of the same day (pick a time and confirm, its own test below) GoHighLevel's booking
  // page is the fallback, put in by the script, no longer in the page's HTML
  has(read("start/welcome.mjs"), /export const SETUP_WIDGET = "https:\/\/link\.remposystem\.com\/widget\/booking\/Yo2islxRaK5uA9ip2EiI";/,
    "start/welcome.mjs: the owner's setup-call calendar (Launch Call – Onboarding) is gone or changed");
  has(read("api/_lib/checkout/config.mjs"), /calendarId: "Yo2islxRaK5uA9ip2EiI",/, "api/_lib/checkout/config.mjs: the setup call's calendar changed");
  hasNot(markup, /form_embed\.js|<script[^>]+(remposystem|msgsndr|leadconnectorhq)/, "start/welcome/index.html loads GoHighLevel's script into the page");
  hasNot(markup, /data-calendar-pending|support@rempo\.io<\/a>\.<\/p>\s*<\/div>\s*<\/section>/, "start/welcome/index.html: a stand-in or an email takes the calendar's place again");
  const js = read("start/welcome.mjs");
  has(js, /:8:false:false:32:true:true:null:offset:null:null:0`/, "start/welcome.mjs no longer sizes the calendar with its own resize messages");
  // The buyer's details: only to the calendar's own origin, by message, never in an address
  has(js, /postMessage\(\["query-params", \{ \.\.\.details \}, location\.origin \+ location\.pathname, "", frame\.id,[^)]*\], origin\)/,
    "start/welcome.mjs no longer hands the buyer's details to the calendar, by message to its origin only");
  has(js, /const FORM_KEYS = \{ firstName: "first_name", email: "email", phone: "phone", business: "single_line_8nx9" \};/,
    "start/welcome.mjs: the calendar form's four fields changed");
  hasNot(js, /\.src = |searchParams\.set\(/, "start/welcome.mjs changes an address (the calendar's or the page's) with the buyer's details");
  const api = read("api/checkout.mjs");
  has(api, /const prefill = s\.status === "complete" \? \{/, "api/checkout.mjs gives the details for checkouts the buyer did not finish");
});

test("2026-12-17: the setup call is booked on the page by picking a time and confirming, with no form to fill in again", () => {
  const markup = read("start/welcome/index.html").replace(/<!--[^]*?-->/g, "");
  has(markup, /<section class="wl-cal" id="setup-call"[^]*?<h2 id="cal-h">Pick a time for your setup call<\/h2>[^]*?data-days[^]*?data-times[^]*?<button class="btn btn-primary wl-book" type="button" data-book>Book my setup call<\/button>/,
    "start/welcome/index.html: the time picker (a day, a time, Book my setup call) is gone");
  hasNot(markup, /<iframe|<form|<input/, "start/welcome/index.html: a form or a frame is back in the setup call's place");
  const js = read("start/welcome.mjs");
  has(js, /fetch\("\/api\/setup-call", \{ method: "POST"/, "start/welcome.mjs no longer books the chosen time itself");
  has(js, /body: JSON\.stringify\(\{ sessionId: SESSION, startTime: picked\.value \}\)/, "start/welcome.mjs sends more than the checkout and the time");
  const fns = Object.keys(JSON.parse(read("vercel.json")).functions || {});
  assert.ok(fns.includes("api/setup-call.mjs"), "vercel.json: the function api/setup-call.mjs is gone");
  const api = read("api/setup-call.mjs");
  has(api, /const already = await bookedCall\(ghl, contact\.id\);\s*if \(already\)/, "api/setup-call.mjs books a second call for the same buyer");
  has(api, /if \(s\.status !== "complete"\) return send\(res, 403/, "api/setup-call.mjs books for a checkout that was not finished");
  has(api, /if \(m\.source !== SOURCE\)/, "api/setup-call.mjs books for other sales on the Stripe account");
  hasNot(api, /send\(res, 200, \{[^}]*(email|phone|firstName|business|contact)/, "api/setup-call.mjs answers with the buyer's details");
});

test("2026-12-18: the VSL's prices are the ones that stay: $149 a month per location, $1,490 a year, the $297 setup waived online, the $197 Jumpstart; no Engine software", async () => {
  const { PRICING, PLANS, SETTINGS } = await import("../../api/_lib/checkout/config.mjs");
  assert.deepEqual(PRICING, { rempo_dfy_monthly: 14900, rempo_dfy_annual: 149000, rempo_dfy_setup: 29700, rempo_jumpstart: 19700 },
    "api/_lib/checkout/config.mjs: PRICING is no longer the VSL's prices (change it only when the owner decides a new price)");
  assert.equal(SETTINGS.setupWaivedOnline, true, "the setup fee is charged online again (the VSL: waived if you sign up on this page)");
  assert.deepEqual(Object.keys(PLANS).sort(), ["done-for-you", "jumpstart"], "a plan other than Done For You and the Jumpstart is back (Engine software was dropped)");
  hasNot(JSON.stringify(PLANS.jumpstart), /7-Day|day 7/, "the Jumpstart is two weeks in the VSL, not 7 days");
  const { buildCatalog } = await import("../../api/_lib/checkout/stripe.mjs");
  const p = (key, amount, interval) => ({ id: `price_${key}`, lookup_key: key, unit_amount: amount, currency: "usd", type: interval ? "recurring" : "one_time",
    ...(interval ? { recurring: { interval, interval_count: 1 } } : {}), product: { name: "Rempo", active: true } });
  const c = buildCatalog({ rempo_dfy_monthly: p("rempo_dfy_monthly", 29700, "month"), rempo_dfy_annual: p("rempo_dfy_annual", 149000, "year") });
  assert.equal(c.plans["done-for-you"].monthly, undefined, "the checkout charges a price that differs from the decided one");
  const { routeFor } = await import("../../assets/checkout-shared.mjs");
  assert.equal(routeFor({ profiles: "1", software: "yes", runs: "office" }).plan, "done-for-you", "'Someone in my office' leads somewhere other than Done For You");
  const line = "$149 a month for each location you have on Google. The one-time $297 setup fee is waived when you sign up on this page. Or pay $1,490 for the year, 10 months' price for 12.";
  const { default: site } = await import("../../meta/content/site.mjs");
  assert.deepEqual(site.offer, { decided: true, line }, "meta/content/site.mjs: the decided offer line changed");
  for (const page of LANDING) {
    const html = read(page).replace(/&#39;/g, "'");
    has(html, /What does it cost\?/, `${page}: the cost question is gone`);
    assert.ok(html.includes(line), `${page}: the cost answer is not the VSL's prices`);
    hasNot(html, /\$297 a month|\$497|\$2,970|Engine software/, `${page}: an old price or Engine software is back`);
  }
});
