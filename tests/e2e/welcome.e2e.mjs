// The thank-you page (/start/welcome) in Chromium, against the local server: "You're in.", Sam's welcome video, the
// setup-call calendar right under it (owner, 2026-12-12). With no network: /api/checkout's answer about the session is
// given here, and player.mux.com is the stand-in from tests/e2e/vsl.e2e.mjs, which speaks player.js and records every
// command the page sends. The video's playback ID is empty in the repository until the owner sends it, so the tests
// that need the player set a test ID in the page's script as it is served.
//   npm run test:e2e        (needs Playwright with Chromium)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

process.env.PROOF_STORE_DIR ||= mkdtempSync(join(tmpdir(), "welcome-e2e-"));
const { start } = await import("../dev-server.mjs");
const { chromium } = createRequire(import.meta.url)("playwright");

const PLAYER = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000"><script>
  const autoplay = new URLSearchParams(location.search).get("autoplay") === "true";
  const on = {};
  let paused = true;
  window.got = [];
  const send = (event, value, listener) => parent.postMessage(JSON.stringify({ context: "player.js", version: "0.0.11", event, value, listener }), "*");
  const emit = (event) => (on[event] || []).forEach((l) => send(event, undefined, l));
  addEventListener("message", (e) => {
    let d;
    try { d = JSON.parse(e.data); } catch (x) { return; }
    if (!d || d.context !== "player.js" || !d.method) return;
    got.push(d.method === "addEventListener" ? "on:" + d.value : d.method);
    if (d.method === "addEventListener") {
      (on[d.value] = on[d.value] || []).push(d.listener);
      if (d.value === "play" && autoplay && paused) { paused = false; setTimeout(() => emit("play"), 30); }
    } else if (d.method === "getPaused") send("getPaused", paused, d.listener);
    else if (d.method === "pause" && !paused) { paused = true; emit("pause"); }
    else if (d.method === "play" && paused) { paused = false; emit("play"); }
  });
  send("ready", { src: location.href });
</script>`;
const TEST_ID = "WelcomeTestPlayback0123456789";
// GoHighLevel's booking widget, as the page meets it (the live one, checked on 2026-12-17, behaves the same): it says
// "[iFrameResizerChild]Ready", waits for the page's opening message, answers with its height and reports a new one when
// the visitor moves on (here, after 400 ms); it asks the page for its details ("fetch-query-params") and keeps the answer.
const CAL_SRC = "https://link.remposystem.com/widget/booking/Yo2islxRaK5uA9ip2EiI";
const WIDGET = `<!doctype html><meta charset="utf-8"><body style="margin:0;font:16px sans-serif">Pick a date<script>
  window.got = []; window.prefill = null;
  addEventListener("message", (e) => {
    got.push(typeof e.data === "string" ? e.data : JSON.stringify(e.data));
    if (Array.isArray(e.data) && e.data[0] === "query-params") { window.prefill = e.data; return; }
    if (typeof e.data !== "string" || !e.data.startsWith("[iFrameSizer]setup-calendar:")) return;
    if (got.filter((m) => m.startsWith("[iFrameSizer]")).length > 1) return;
    parent.postMessage("[iFrameSizer]setup-calendar:1234:600:init", "*");
    setTimeout(() => parent.postMessage("[iFrameSizer]setup-calendar:1310:600:resizeObserver", "*"), 400);
  });
  parent.postMessage("[iFrameResizerChild]Ready", "*");
  setTimeout(() => parent.postMessage(["fetch-query-params", "", "loc123"], "*"), 150);
</script>`;
const PAGE = "/start/welcome";
const PAID = "Your payment went through, and your receipt is on its way to your inbox.";
const CLEARING = "Your payment is still clearing. We'll email you as soon as it goes through.";
// Hosts no visitor's browser may reach from this page, in any consent state: ad pixels, session analytics, Mux Data
const TRACKERS = /facebook\.(com|net)|clarity\.ms|litix\.io|google-analytics\.com|googletagmanager\.com|doubleclick\.net|hotjar|segment\.(io|com)/;

let server, browser, base;
before(async () => {
  server = await start(0);
  base = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const PC = { viewport: { width: 1440, height: 900 } };

// Opens the page. session: what /api/checkout answers about the session (an object, a status number, or "abort");
// video: true sets a test playback ID, otherwise none (the owner's real one is in the repository: each test chooses);
// consent: "denied" | "granted" | "gpc"; mux: "hang" never answers the player.
async function open(path = PAGE, { opts = PC, session, video = false, consent, mux, setup, before: prep } = {}) {
  const ctx = await browser.newContext(opts);
  const seen = { mux: [], trackers: [], api: [], requests: [] };
  ctx.on("request", (r) => { const u = r.url(); seen.requests.push(u); if (TRACKERS.test(new URL(u).hostname)) seen.trackers.push(u); });
  await ctx.route(/^https:\/\/[a-z0-9.-]*\bmux\.com\//, (route) => {
    const u = new URL(route.request().url());
    seen.mux.push(u.hostname);
    if (u.hostname === "player.mux.com") return mux === "hang" ? undefined : route.fulfill({ status: 200, contentType: "text/html", body: PLAYER });
    return route.fulfill({ status: 404, body: "" });
  });
  // /api/setup-call: answered by the test when it gives setup(route); otherwise the real function, which with no
  // GoHighLevel connection here says ready: false, so the page shows GoHighLevel's booking page
  if (setup) await ctx.route(/\/api\/setup-call(\?|$)/, setup);
  await ctx.route(/\/api\/checkout(\?|$)/, (route) => {
    seen.api.push(route.request().url());
    if (session === "abort") return route.abort();
    if (typeof session === "number") return route.fulfill({ status: session, contentType: "application/json", body: "{}" });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(session || {}) });
  });
  // The calendar: GoHighLevel's widget on the owner's branded domain, answered by the stand-in above
  await ctx.route(/^https:\/\/link\.remposystem\.com\//, (route) => {
    seen.calendar = (seen.calendar || []).concat(route.request().url());
    return route.fulfill({ status: 200, contentType: "text/html", body: WIDGET });
  });
  await ctx.route(/\/start\/welcome\.mjs$/, async (route) => {
    const res = await route.fetch();
    const id = video ? TEST_ID : "";
    const js = (await res.text()).replace(/export const VIDEO_PLAYBACK_ID = "[A-Za-z0-9]*";/, `export const VIDEO_PLAYBACK_ID = "${id}";`);
    assert.ok(js.includes(`export const VIDEO_PLAYBACK_ID = "${id}";`), "start/welcome.mjs: the playback ID constant moved, so the test could not set it");
    return route.fulfill({ response: res, body: js });
  });
  if (consent === "gpc") await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true }));
  else if (consent) await ctx.addInitScript((ads) => localStorage.setItem("rm-consent", JSON.stringify({ v: 1, ads, at: new Date().toISOString(), src: "notice" })), consent);
  // Layout shifts and the largest paint, from the first moment
  await ctx.addInitScript(() => {
    window.__cls = 0; window.__lcp = null;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((l) => { const e = l.getEntries().at(-1); window.__lcp = e && e.element ? (e.element.className || e.element.tagName) : null; }).observe({ type: "largest-contentful-paint", buffered: true });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  if (prep) await prep(page);
  await page.goto(base + path, { waitUntil: "load" });
  return { ctx, page, seen, errors };
}
const until = async (fn, what, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 50)); }
};
const playerFrame = (page) => page.frames().find((f) => f.url().startsWith("https://player.mux.com/"));
const got = async (page) => { const f = playerFrame(page); return f ? f.evaluate(() => window.got) : []; };
const rect = (page, sel) => page.locator(sel).evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, width: r.width, height: r.height }; });

test("opened directly, phone and PC: You're in, the video, the calendar right under it in the first screen, no shift, nothing from Mux or a tracker", async () => {
  for (const [size, opts] of [["phone", PHONE], ["pc", PC]]) {
    const { ctx, page, seen, errors } = await open(PAGE, { opts });
    await page.waitForTimeout(600);
    assert.equal((await page.textContent("h1")).trim(), "You're in.", `${size}: the heading`);
    assert.equal((await page.textContent("#wl-line")).trim(), PAID, `${size}: the line`);
    assert.equal(await page.title(), "You're in · Rempo", `${size}: the title`);
    assert.ok(await page.locator("[data-test]").isHidden(), `${size}: the test-mode pill shows with no session`);
    // The video's box: 16:9 from the start, the poster in it, the page's largest paint
    const v = await rect(page, "#welcome-video");
    assert.ok(Math.abs(v.width / v.height - 16 / 9) < 0.01, `${size}: the video box is ${v.width}x${v.height}, not 16:9`);
    assert.ok(await page.locator("#welcome-video .vsl-poster").evaluate((img) => img.complete && img.naturalWidth > 0), `${size}: the poster did not load`);
    assert.match(await page.locator("#welcome-video .vsl-poster").evaluate((img) => img.currentSrc), /\/media\/welcome\/rempo-welcome-poster-\d+\.webp$/, `${size}: the poster's source`);
    assert.equal(await page.evaluate(() => window.__lcp), "vsl-poster", `${size}: the largest paint should be the poster`);
    // The calendar: the very next thing after the video, close under it, and its top in the first screen
    assert.equal(await page.evaluate(() => document.getElementById("welcome-video").nextElementSibling.id), "setup-call", `${size}: something sits between the video and the calendar`);
    const c = await rect(page, "#setup-call");
    assert.ok(c.top - v.bottom >= 0 && c.top - v.bottom <= 24, `${size}: the calendar starts ${c.top - v.bottom}px under the video`);
    assert.ok(c.top < opts.viewport.height - 80, `${size}: the calendar starts at ${c.top}px, below the first screen`);
    assert.ok(await page.evaluate(() => window.__cls) < 0.01, `${size}: the layout shifted (${await page.evaluate(() => window.__cls)})`);
    assert.deepEqual(seen.mux, [], `${size}: something loaded from Mux with no playback ID`);
    assert.deepEqual(seen.trackers, [], `${size}: a tracker loaded`);
    assert.deepEqual(seen.api, [], `${size}: the page asked about a session it does not have`);
    assert.equal(await page.locator('script[src*="vsl.js"]').count(), 0, `${size}: the player script loaded with no playback ID`);
    assert.deepEqual(errors, [], `${size}: console errors`);
    await ctx.close();
  }
});

test("nothing leads away: the header is the logo alone, and the page's only links are the calendar's and the support address", async () => {
  const { ctx, page } = await open();
  assert.equal(await page.locator("header.hdr a").count(), 0, "a link in the header");
  const links = await page.locator("main a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  assert.ok(links.length > 0 && links.every((h) => h === "mailto:support@remposystem.com"), `links in the page: ${links.join(", ")}`);
  const foot = await page.locator("footer a").evaluateAll((as) => as.map((a) => [a.textContent.trim(), a.getAttribute("href")]));
  for (const [label, href] of [["Terms of Service", "/legal/terms"], ["Privacy Policy", "/legal/privacy"], ["Billing and cancellation", "/legal/billing"],
    ["Do Not Sell or Share My Personal Information", "/legal/privacy-choices"], ["Cookie settings", "/legal/privacy-choices#choices"]]) {
    assert.ok(foot.some(([l, h]) => l === label && h === href), `the footer lost "${label}"`);
  }
  await ctx.close();
});

test("after paying: the session id leaves the address, the page shows nothing about the buyer, and a payment still clearing says so", async () => {
  // A server that still sent the buyer's details (as before 2026-12-12) would not get them on the page
  const old = { paid: true, processing: false, expired: false, test: true, support: "support@remposystem.com", firstName: "Tom", email: "tom@maplestreet.com",
    business: "Maple Street Plumbing", onboardingUrl: "https://link.example.com/onboarding?first_name=Tom", emailed: true };
  for (const [size, opts] of [["phone", PHONE], ["pc", PC]]) {
    const prep = (page) => page.addInitScript(() => { if (window === window.top) sessionStorage.setItem("st-form", JSON.stringify({ firstName: "Tom" })); });
    const { ctx, page, seen, errors } = await open(`${PAGE}?session_id=cs_test_e2ePaid0000001&theme=light`, { opts, session: old, before: prep });
    await page.waitForSelector("[data-test]:not([hidden])");
    assert.equal(seen.api.length, 1);
    assert.equal(new URL(seen.api[0]).searchParams.get("session_id"), "cs_test_e2ePaid0000001");
    const url = new URL(page.url());
    assert.equal(url.pathname + url.search, `${PAGE}?theme=light`, `${size}: the session id stayed in the address (or the rest went with it)`);
    assert.equal((await page.textContent("#wl-line")).trim(), PAID, `${size}: the line`);
    assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /Tom|maplestreet|Maple Street/, `${size}: the page shows the buyer's details`);
    assert.equal(await page.locator('a[href*="link.example.com"]').count(), 0, `${size}: the onboarding link is on the page`);
    assert.equal(await page.evaluate(() => sessionStorage.getItem("st-form")), null, `${size}: /start's saved answers outlived the payment`);
    assert.ok(await page.evaluate(() => window.__cls) < 0.01, `${size}: the test-mode pill moved the page`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  // A bank debit: complete, not yet paid
  const clearing = await open(`${PAGE}?session_id=cs_live_e2eClearing00001`, { opts: PHONE, session: { paid: false, processing: true, expired: false, test: false } });
  await until(async () => (await clearing.page.textContent("#wl-line")).trim() === CLEARING, "the clearing line");
  assert.ok(await clearing.page.locator("[data-test]").isHidden(), "a live purchase shows the test-mode pill");
  assert.ok(await clearing.page.evaluate(() => window.__cls) < 0.01, "the clearing line moved the page");
  await clearing.ctx.close();
  // Not this site's session, a made-up id, or the answer never comes: the page stays as it is, with no error
  for (const [path, session] of [[`${PAGE}?session_id=cs_test_e2eUnknown00001`, 404], [`${PAGE}?session_id=not-a-session`, undefined], [`${PAGE}?session_id=cs_test_e2eOffline00001`, "abort"]]) {
    const { ctx, page, errors } = await open(path, { session });
    await page.waitForTimeout(400);
    assert.equal((await page.textContent("#wl-line")).trim(), PAID, `${path}: the line changed`);
    assert.equal(new URL(page.url()).search, "", `${path}: the session id stayed in the address`);
    assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), [], `${path}: script errors`);
    await ctx.close();
  }
});

test("the video: with its playback ID, the VSL's player comes in over the poster, muted, inline, private; Tap for sound turns the sound on", async () => {
  for (const [size, opts] of [["phone", PHONE], ["pc", PC]]) {
    const { ctx, page, seen, errors } = await open(PAGE, { opts, video: true });
    const iframe = page.locator("#welcome-video iframe.vsl-player");
    await iframe.waitFor({ state: "attached" });
    const src = new URL(await iframe.getAttribute("src"));
    assert.equal(src.origin + src.pathname, `https://player.mux.com/${TEST_ID}`, `${size}: the player plays VIDEO_PLAYBACK_ID`);
    for (const [k, val] of [["autoplay", "true"], ["muted", "true"], ["disable-mux-data", "true"], ["disable-cookies", "true"],
      ["poster", `${base}/media/welcome/rempo-welcome-poster-1280.webp`]]) {
      assert.equal(src.searchParams.get(k), val, `${size}: the player's ${k}`);
    }
    assert.deepEqual([...src.searchParams.keys()].sort(), ["autoplay", "disable-cookies", "disable-mux-data", "muted", "poster"], `${size}: the player got more than the VSL's settings`);
    assert.equal(await iframe.getAttribute("title"), "Welcome to Rempo: your next step", `${size}: the player's title`);
    assert.match(await iframe.getAttribute("allow"), /\bautoplay\b/, `${size}: the frame may autoplay`);
    assert.equal(await iframe.getAttribute("referrerpolicy"), "strict-origin-when-cross-origin", `${size}: player.js needs the page's origin`);
    assert.equal(await page.locator("#welcome-video .vsl-poster").count(), 1, `${size}: a second poster`);
    const hints = await page.locator('link[rel="preconnect"]').evaluateAll((ls) => ls.map((l) => l.href));
    assert.ok(hints.includes("https://player.mux.com/") && hints.includes("https://stream.mux.com/"), `${size}: preconnect to Mux: ${hints.join(", ")}`);
    await until(() => page.locator(".vsl-sound").isVisible(), `${size}: "Tap for sound" once it plays muted`);
    assert.equal(await page.getByRole("button", { name: "Tap for sound" }).count(), 1, `${size}: the sound button's name`);
    await page.locator(".vsl-sound").click();
    await until(async () => { const g = await got(page); return g.includes("unmute") && g.lastIndexOf("play") > g.indexOf("unmute"); }, `${size}: unmute and play after the tap`);
    assert.ok(await page.locator(".vsl-sound").isHidden(), `${size}: the button steps aside`);
    assert.deepEqual([...new Set(seen.mux)], ["player.mux.com"], `${size}: only the player loads from Mux (the poster is ours)`);
    assert.deepEqual(errors, [], `${size}: console errors`);
    await ctx.close();
  }
});

test("the calendar never waits for the video: with Mux not answering, the calendar is in place under the video", async () => {
  const { ctx, page } = await open(PAGE, { opts: PHONE, video: true, mux: "hang" });
  await page.locator("#welcome-video iframe.vsl-player").waitFor({ state: "attached" });
  assert.ok(await page.locator("#setup-call").isVisible(), "the calendar is not shown");
  assert.equal(await page.evaluate(() => document.getElementById("welcome-video").nextElementSibling.id), "setup-call");
  await ctx.close();
});

test("with reduced motion the video does not play by itself: the player waits for a tap, with sound", async () => {
  const { ctx, page } = await open(PAGE, { opts: { ...PC, reducedMotion: "reduce" }, video: true });
  const iframe = page.locator("#welcome-video iframe.vsl-player");
  await iframe.waitFor({ state: "attached" });
  const src = new URL(await iframe.getAttribute("src"));
  assert.equal(src.searchParams.get("autoplay"), null, "autoplay");
  assert.equal(src.searchParams.get("muted"), null, "muted");
  assert.equal(src.searchParams.get("disable-mux-data"), "true", "Mux Data");
  await until(async () => (await got(page)).includes("getPaused"), "the player is connected");
  await page.waitForTimeout(300);
  assert.ok(await page.locator(".vsl-sound").isHidden(), "\"Tap for sound\" with nothing playing muted");
  await ctx.close();
});

test("consent: no choice yet, declined, allowed, or Global Privacy Control, nothing tracks: no pixel, no Clarity, no Mux Data, no cookie", async () => {
  for (const consent of [undefined, "denied", "granted", "gpc"]) {
    const state = consent || "no choice yet";
    const { ctx, page, seen, errors } = await open(PAGE, { opts: PHONE, video: true, consent });
    if (consent === "gpc") assert.equal(await page.evaluate(() => navigator.globalPrivacyControl), true);
    const iframe = page.locator("#welcome-video iframe.vsl-player");
    await iframe.waitFor({ state: "attached" });
    await page.waitForTimeout(500);
    const src = new URL(await iframe.getAttribute("src"));
    assert.equal(src.searchParams.get("disable-mux-data"), "true", `${state}: Mux Data`);
    assert.equal(src.searchParams.get("disable-cookies"), "true", `${state}: Mux's cookies`);
    assert.deepEqual(seen.trackers, [], `${state}: a tracker loaded`);
    assert.deepEqual(seen.requests.filter((u) => !u.startsWith(base) && !u.startsWith("https://player.mux.com/") && u !== CAL_SRC), [], `${state}: a request left the site (other than the player and the calendar)`);
    assert.deepEqual(await ctx.cookies(), [], `${state}: a cookie was set`);
    assert.equal(await page.evaluate(() => typeof window.fbq + typeof window.clarity), "undefinedundefined", `${state}: a tracker's function is on the page`);
    assert.deepEqual(errors, [], `${state}: console errors`);
    await ctx.close();
  }
});

test("keyboard and screen readers: skip link first, a named calendar section, and no transcript (the owner had it removed)", async () => {
  const { ctx, page } = await open(PAGE, { opts: PC });
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "Skip to content", "the first stop is not the skip link");
  assert.equal((await page.textContent("#cal-h")).trim(), "Pick a time for your setup call");
  assert.equal(await page.locator("#setup-call").getAttribute("aria-labelledby"), "cal-h");
  assert.equal(await page.getByText("Read the transcript").count(), 0, "the transcript is back on the page");
  await ctx.close();
});

test("the calendar: GoHighLevel's widget loads with the page, under the video, and the page sizes it to the calendar without GoHighLevel's script", async () => {
  for (const [size, opts] of [["phone", PHONE], ["pc", PC]]) {
    const { ctx, page, seen, errors } = await open(PAGE, { opts, video: true });
    const frame = page.locator("#setup-calendar");
    assert.equal(await page.evaluate(() => document.getElementById("welcome-video").nextElementSibling.id), "setup-call", `${size}: the calendar is not right under the video`);
    assert.equal(await frame.getAttribute("src"), CAL_SRC, `${size}: the calendar's address`);
    assert.equal(await frame.getAttribute("title"), "Book your setup call", `${size}: the frame's name`);
    // Sized to what the calendar reports, then again when it grows
    await until(async () => (await frame.evaluate((f) => f.getBoundingClientRect().height)) === 1234, `${size}: the frame sized to the calendar (1234 px)`);
    await until(async () => (await frame.evaluate((f) => f.getBoundingClientRect().height)) === 1310, `${size}: the frame following the calendar (1310 px)`);
    const cal = page.frames().find((f) => f.url() === CAL_SRC);
    const hello = (await cal.evaluate(() => window.got)).find((m) => m.startsWith("[iFrameSizer]"));
    assert.equal(hello, "[iFrameSizer]setup-calendar:8:false:false:32:true:true:null:offset:null:null:0", `${size}: the opening message GoHighLevel's widget expects`);
    // None of GoHighLevel's page script: no form_embed.js, nothing of theirs in the page's storage, the address untouched
    assert.ok(seen.requests.every((u) => !/msgsndr\.com|form_embed/.test(u)), `${size}: GoHighLevel's form_embed.js loaded`);
    assert.deepEqual(await page.evaluate(() => [Object.keys(localStorage), Object.keys(sessionStorage)]), [[], []], `${size}: something was stored`);
    assert.equal(new URL(page.url()).search, "", `${size}: the address changed`);
    // The calendar does not wait for the video, nor the video for the calendar: both are there
    await page.locator("#welcome-video iframe.vsl-player").waitFor({ state: "attached" });
    assert.deepEqual(seen.calendar, [CAL_SRC], `${size}: the calendar loaded more than once, or with something added to its address`);
    assert.deepEqual(errors, [], `${size}: console errors`);
    await ctx.close();
  }
});

test("the calendar's size messages count only from the calendar itself", async () => {
  const { ctx, page } = await open(PAGE, { opts: PC });
  const frame = page.locator("#setup-calendar");
  await until(async () => (await frame.evaluate((f) => f.getBoundingClientRect().height)) === 1310, "the calendar's own size");
  // The page itself (or any other window) claiming a size for the calendar is ignored
  await page.evaluate(() => window.postMessage("[iFrameSizer]setup-calendar:300:600:resize", "*"));
  await page.waitForTimeout(300);
  assert.equal(await frame.evaluate((f) => f.getBoundingClientRect().height), 1310);
  await ctx.close();
});

test("the page holds the time picker; GoHighLevel's booking page is only the fallback, the same calendar, without GoHighLevel's script", async () => {
  const html = (await (await fetch(`${base}${PAGE}`)).text()).replace(/<!--[^]*?-->/g, "");
  assert.ok(html.includes('<section class="wl-cal" id="setup-call"') && html.includes('data-book>Book my setup call</button>'), "the picker");
  assert.ok(!/<iframe|form_embed\.js|<script[^>]+remposystem/.test(html), "a calendar frame or GoHighLevel's script is in the page's HTML");
  const js = await (await fetch(`${base}/start/welcome.mjs`)).text();
  assert.ok(js.includes(`export const SETUP_WIDGET = "${CAL_SRC}";`), "the fallback is the owner's calendar");
});
test("the calendar's form opens filled in with the buyer's checkout details, by message only: never in an address or on the page", async () => {
  const details = { firstName: "Tom", email: "tom@maplestreet.com", phone: "+15125550134", business: "Maple Street Plumbing" };
  const want = { first_name: "Tom", email: "tom@maplestreet.com", phone: "+15125550134", single_line_8nx9: "Maple Street Plumbing" };
  for (const [what, session, expected] of [
    ["after paying", { paid: true, processing: false, expired: false, test: false, prefill: details }, want],
    ["a payment still clearing", { paid: false, processing: true, expired: false, test: false, prefill: { ...details, business: "" } }, { ...want, single_line_8nx9: undefined }],
    ["opened directly", undefined, {}]
  ]) {
    const path = session ? `${PAGE}?session_id=cs_test_e2ePrefill000001` : PAGE;
    const { ctx, page, seen, errors } = await open(path, { opts: PHONE, session });
    const cal = await until(() => page.frames().find((f) => f.url() === CAL_SRC), `${what}: the calendar`);
    const answer = await until(() => cal.evaluate(() => window.prefill), `${what}: the page's answer to the calendar`);
    assert.equal(answer[0], "query-params");
    assert.deepEqual(answer[1], JSON.parse(JSON.stringify(expected)), `${what}: the details the calendar got`);
    assert.equal(answer[2], `${base}${PAGE}`, `${what}: the page's address it got (no query)`);
    assert.equal(answer[3], "", `${what}: no referrer passed on`);
    assert.equal(answer[4], "setup-calendar");
    const text = await page.evaluate(() => document.body.innerText);
    assert.doesNotMatch(text, /Tom|maplestreet|Maple Street|5125550134/, `${what}: the page shows the buyer's details`);
    assert.ok(seen.requests.every((u) => !/Tom|maplestreet|Maple|5125550134/.test(decodeURIComponent(u))), `${what}: a detail went into an address`);
    assert.equal(new URL(page.url()).search, "", `${what}: the address kept a query`);
    assert.deepEqual(errors, [], `${what}: console errors`);
    await ctx.close();
  }
});

test("the details wait for the calendar, and the calendar for the details: a late answer from /api/checkout still reaches it", async () => {
  const ctx = await browser.newContext(PHONE);
  await ctx.route(/^https:\/\/link\.remposystem\.com\//, (route) => route.fulfill({ status: 200, contentType: "text/html", body: WIDGET }));
  await ctx.route(/\/api\/checkout(\?|$)/, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));   // the calendar asks first
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ paid: true, processing: false, expired: false, test: true, prefill: { firstName: "Tom", email: "tom@maplestreet.com", phone: "", business: "" } }) });
  });
  const page = await ctx.newPage();
  await page.goto(`${base}${PAGE}?session_id=cs_test_e2eLate00000001`);
  const cal = await until(() => page.frames().find((f) => f.url() === CAL_SRC), "the calendar");
  const answer = await until(() => cal.evaluate(() => window.prefill), "the late answer", 10000);
  assert.deepEqual(answer[1], { first_name: "Tom", email: "tom@maplestreet.com" });
  await ctx.close();
});

/* ---------- The setup call: pick a time and confirm (owner, 2026-12-17) ---------- */
const day = (d, hours) => ({ date: d, slots: hours.map((h) => `${d}T${String(h).padStart(2, "0")}:00:00-06:00`) });
const TIMES = { ready: true, minutes: 30, timezone: "America/Chicago", days: [day("2099-12-18", [8, 9, 10, 14]), day("2099-12-19", [11, 15])] };
const CT = { ...PHONE, timezoneId: "America/Chicago" };
// Answers /api/setup-call: the open times, the bookings (recorded), and the call this checkout already booked (none,
// unless the test says); book(body) -> [status, answer]
function setupApi(posts, book = (b) => [200, { booked: true, startTime: b.startTime }], times = () => TIMES, booked = () => ({ booked: null })) {
  return (route) => {
    const r = route.request();
    if (r.method() === "POST") { const b = JSON.parse(r.postData()); posts.push(b); const [status, body] = book(b); return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }); }
    const q = new URL(r.url()).searchParams;
    if (q.has("session")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(booked(q.get("session"))) });
    assert.equal(q.get("timezone"), "America/Chicago", "the visitor's own time zone");
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(times()) });
  };
}
const BOUGHT = { paid: true, processing: false, expired: false, test: false, prefill: { firstName: "Tom", email: "tom@maplestreet.com", phone: "+15125550134", business: "Maple Street Plumbing" } };

test("after paying, the buyer picks a day and a time and books it: no form, no GoHighLevel frame, and a reload still shows the booking", async () => {
  const posts = [];
  const { ctx, page, seen, errors } = await open(`${PAGE}?session_id=cs_live_e2ePicker000001`, { opts: CT, session: BOUGHT, setup: setupApi(posts) });
  await page.locator(".wl-times .opt").first().waitFor();
  assert.match(await page.textContent("#cal-sub"), /^30 minutes\. Times are in Central Standard Time\.$/);
  assert.deepEqual(await page.locator(".wl-days .opt").allInnerTexts(), ["Fri\nDec 18", "Sat\nDec 19"].map((t) => t));
  assert.deepEqual(await page.locator(".wl-times .opt").allInnerTexts(), ["8:00 AM", "9:00 AM", "10:00 AM", "2:00 PM"]);
  assert.ok(await page.locator("[data-go]").isHidden(), "the button before a time is picked");
  // Another day, then a time: the button with the time in words
  await page.locator(".wl-days .opt").nth(1).click();
  assert.deepEqual(await page.locator(".wl-times .opt").allInnerTexts(), ["11:00 AM", "3:00 PM"]);
  await page.locator(".wl-times .opt").nth(1).click();
  assert.equal((await page.textContent("[data-chosen]")).trim(), "Saturday, December 19 at 3:00 PM (Central Standard Time)");
  await page.locator("[data-book]").click();
  await page.locator("[data-booked]").waitFor();
  assert.deepEqual(posts, [{ sessionId: "cs_live_e2ePicker000001", startTime: "2099-12-19T15:00:00-06:00" }]);
  assert.match((await page.locator("[data-booked]").innerText()).replace(/\s+/g, " "), /You're booked\. Saturday, December 19 at 3:00 PM \(Central Standard Time\) Your appointment is confirmed\. Talk soon\./);
  assert.ok(await page.evaluate(() => document.activeElement.matches("[data-booked]")), "focus moves to the booking, for screen readers");
  assert.equal(await page.locator("#setup-calendar, iframe[src*=remposystem]").count(), 0, "GoHighLevel's frame loaded");
  assert.ok(seen.requests.every((u) => !/remposystem|leadconnectorhq/.test(u)), "the page reached GoHighLevel itself");
  assert.equal(new URL(page.url()).search, "", "the session id stayed in the address");
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /Tom|maplestreet|Maple Street|5125550134/, "the buyer's details are on the page");
  // A reload in the same tab: the booking, not the picker, and nothing booked again
  await page.reload();
  await page.locator("[data-booked]").waitFor();
  assert.match(await page.textContent("[data-booked-when]"), /Saturday, December 19 at 3:00 PM/);
  assert.equal(posts.length, 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

// The onboarding email links back to this page (owner, 2026-12-19): opened from it in a new tab, nothing kept in the
// tab, the call the buyer already booked shows instead of the picker, and nothing is booked again
test("back from the onboarding email, in a new tab: the call already booked shows, not the picker", async () => {
  const posts = [], asked = [];
  const { ctx, page, errors } = await open(`${PAGE}?session_id=cs_live_e2eEmailBack0001`, { opts: CT, session: BOUGHT,
    setup: setupApi(posts, undefined, undefined, (s) => { asked.push(s); return { booked: { startTime: "2099-12-19T15:00:00-06:00" } }; }) });
  await page.locator("[data-booked]").waitFor();
  assert.match(await page.textContent("[data-booked-when]"), /Saturday, December 19 at 3:00 PM \(Central Standard Time\)/);
  assert.deepEqual(asked, ["cs_live_e2eEmailBack0001"], "the page asks once, with its checkout");
  assert.ok(await page.locator("[data-pick]").isHidden(), "the picker is still shown");
  assert.equal(posts.length, 0, "something was booked again");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("a time taken meanwhile: the buyer is told, the times refresh on the same day, and another time books", async () => {
  const posts = [];
  let first = true;
  const book = (b) => (first ? ((first = false), [409, { error: "taken" }]) : [200, { booked: true, startTime: b.startTime }]);
  const times = () => (posts.length ? { ...TIMES, days: [TIMES.days[0], day("2099-12-19", [15])] } : TIMES);
  const { ctx, page } = await open(`${PAGE}?session_id=cs_live_e2eTaken0000001`, { opts: CT, session: BOUGHT, setup: setupApi(posts, book, times) });
  await page.locator(".wl-days .opt").nth(1).click();
  await page.locator(".wl-times .opt").first().click();
  await page.locator("[data-book]").click();
  await until(async () => (await page.textContent("[data-book-err]")) === "That time was just taken. Please pick another.", "the message");
  assert.equal(await page.locator('input[name="wl-day"]:checked').getAttribute("value"), "2099-12-19", "still on the same day");
  assert.deepEqual(await page.locator(".wl-times .opt").allInnerTexts(), ["3:00 PM"], "the taken time is gone");
  await page.locator(".wl-times .opt").first().click();
  await page.locator("[data-book]").click();
  await page.locator("[data-booked]").waitFor();
  assert.equal(posts.length, 2);
  await ctx.close();
});

test("when the page cannot book (GoHighLevel not reachable), GoHighLevel's booking page takes the box, its form filled in from the purchase", async () => {
  const posts = [];
  const { ctx, page } = await open(`${PAGE}?session_id=cs_live_e2eFallback00001`, { opts: CT, session: BOUGHT,
    setup: setupApi(posts, () => [502, { error: "unavailable", fallback: true }]) });
  await page.locator(".wl-times .opt").first().click();
  await page.locator("[data-book]").click();
  const cal = await until(() => page.frames().find((f) => f.url() === CAL_SRC), "GoHighLevel's booking page");
  const answer = await until(() => cal.evaluate(() => window.prefill), "the details for its form");
  assert.deepEqual(answer[1], { first_name: "Tom", email: "tom@maplestreet.com", phone: "+15125550134", single_line_8nx9: "Maple Street Plumbing" });
  assert.equal(await page.locator("[data-pick]").count(), 0, "the picker stayed beside it");
  assert.equal(await page.locator("#cal-h").getAttribute("class"), "sr-only", "the section keeps its name for screen readers");
  await ctx.close();
  // And when the open times cannot be read at all
  const later = await open(`${PAGE}?session_id=cs_live_e2eFallback00002`, { opts: CT, session: BOUGHT,
    setup: (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ready: false, reason: "unavailable" }) }) });
  await until(() => later.page.frames().find((f) => f.url() === CAL_SRC), "GoHighLevel's booking page");
  await later.ctx.close();
});

test("the picker by keyboard: arrows move between days, a time is chosen with Space, Enter books", async () => {
  const posts = [];
  const { ctx, page } = await open(`${PAGE}?session_id=cs_live_e2eKeyboard00001`, { opts: { ...PC, timezoneId: "America/Chicago" }, session: BOUGHT, setup: setupApi(posts) });
  await page.locator(".wl-times .opt").first().waitFor();
  await page.locator('input[name="wl-day"]:checked').focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.locator('input[name="wl-day"]:checked').getAttribute("value"), "2099-12-19");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.name), "wl-time");
  await page.keyboard.press("Space");
  await page.locator("[data-go]").waitFor();
  await page.locator("[data-book]").focus();
  await page.keyboard.press("Enter");
  await page.locator("[data-booked]").waitFor();
  assert.deepEqual(posts, [{ sessionId: "cs_live_e2eKeyboard00001", startTime: "2099-12-19T11:00:00-06:00" }]);
  await ctx.close();
});
