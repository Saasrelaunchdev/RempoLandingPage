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
// GoHighLevel's booking widget, as the page meets it: the iframe-resizer side. It waits for the page's opening message,
// answers with its height, and reports a new height when the visitor moves on (here, after 400 ms). It records what the
// page sent it.
const CAL_SRC = "https://api.leadconnectorhq.com/widget/booking/TestSetupCalendar01";
const WIDGET = `<!doctype html><meta charset="utf-8"><body style="margin:0;font:16px sans-serif">Pick a date<script>
  window.got = [];
  addEventListener("message", (e) => {
    got.push(String(e.data));
    if (typeof e.data !== "string" || !e.data.startsWith("[iFrameSizer]setup-calendar:")) return;
    if (got.length > 1) return;
    parent.postMessage("[iFrameSizer]setup-calendar:1234:600:init", "*");
    setTimeout(() => parent.postMessage("[iFrameSizer]setup-calendar:1310:600:resizeObserver", "*"), 400);
  });
</script>`;
const CAL_IFRAME = `<iframe class="wl-cal-frame" id="setup-calendar" src="${CAL_SRC}" title="Book your setup call"></iframe>`;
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
// video: true sets a test playback ID; consent: "denied" | "granted" | "gpc"; mux: "hang" never answers the player.
async function open(path = PAGE, { opts = PC, session, video = false, calendar = false, consent, mux, before: prep } = {}) {
  const ctx = await browser.newContext(opts);
  const seen = { mux: [], trackers: [], api: [], requests: [] };
  ctx.on("request", (r) => { const u = r.url(); seen.requests.push(u); if (TRACKERS.test(new URL(u).hostname)) seen.trackers.push(u); });
  await ctx.route(/^https:\/\/[a-z0-9.-]*\bmux\.com\//, (route) => {
    const u = new URL(route.request().url());
    seen.mux.push(u.hostname);
    if (u.hostname === "player.mux.com") return mux === "hang" ? undefined : route.fulfill({ status: 200, contentType: "text/html", body: PLAYER });
    return route.fulfill({ status: 404, body: "" });
  });
  await ctx.route(/\/api\/checkout(\?|$)/, (route) => {
    seen.api.push(route.request().url());
    if (session === "abort") return route.abort();
    if (typeof session === "number") return route.fulfill({ status: session, contentType: "application/json", body: "{}" });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(session || {}) });
  });
  // The calendar: the embed's iframe in place of the placeholder, as it will be once the owner sends it
  await ctx.route(/^https:\/\/api\.leadconnectorhq\.com\//, (route) => {
    seen.calendar = (seen.calendar || []).concat(route.request().url());
    return route.fulfill({ status: 200, contentType: "text/html", body: WIDGET });
  });
  if (calendar) {
    await ctx.route((u) => u.pathname === PAGE, async (route) => {
      const res = await route.fetch();
      const html = (await res.text()).replace(/<div class="wl-cal-wait" data-calendar-pending>[^]*?<\/div>/, CAL_IFRAME);
      assert.ok(html.includes(CAL_IFRAME), "start/welcome/index.html: the calendar's placeholder moved, so the test could not put the embed in");
      return route.fulfill({ response: res, body: html });
    });
  }
  if (video) {
    await ctx.route(/\/start\/welcome\.mjs$/, async (route) => {
      const res = await route.fetch();
      const js = (await res.text()).replace('export const VIDEO_PLAYBACK_ID = "";', `export const VIDEO_PLAYBACK_ID = "${TEST_ID}";`);
      assert.ok(js.includes(TEST_ID), "start/welcome.mjs: the playback ID constant moved, so the test could not set one");
      return route.fulfill({ response: res, body: js });
    });
  }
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
  assert.ok(links.length > 0 && links.every((h) => h === "mailto:support@rempo.io"), `links in the page: ${links.join(", ")}`);
  const foot = await page.locator("footer a").evaluateAll((as) => as.map((a) => [a.textContent.trim(), a.getAttribute("href")]));
  for (const [label, href] of [["Terms of Service", "/legal/terms"], ["Privacy Policy", "/legal/privacy"], ["Billing and cancellation", "/legal/billing"],
    ["Do Not Sell or Share My Personal Information", "/legal/privacy-choices"], ["Cookie settings", "/legal/privacy-choices#choices"]]) {
    assert.ok(foot.some(([l, h]) => l === label && h === href), `the footer lost "${label}"`);
  }
  await ctx.close();
});

test("after paying: the session id leaves the address, the page shows nothing about the buyer, and a payment still clearing says so", async () => {
  // A server that still sent the buyer's details (as before 2026-12-12) would not get them on the page
  const old = { paid: true, processing: false, expired: false, test: true, support: "support@rempo.io", firstName: "Tom", email: "tom@maplestreet.com",
    business: "Maple Street Plumbing", onboardingUrl: "https://link.example.com/onboarding?first_name=Tom", emailed: true };
  for (const [size, opts] of [["phone", PHONE], ["pc", PC]]) {
    const prep = (page) => page.addInitScript(() => sessionStorage.setItem("st-form", JSON.stringify({ firstName: "Tom" })));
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
    assert.deepEqual(seen.requests.filter((u) => !u.startsWith(base) && !u.startsWith("https://player.mux.com/")), [], `${state}: a request left the site`);
    assert.deepEqual(await ctx.cookies(), [], `${state}: a cookie was set`);
    assert.equal(await page.evaluate(() => typeof window.fbq + typeof window.clarity), "undefinedundefined", `${state}: a tracker's function is on the page`);
    assert.deepEqual(errors, [], `${state}: console errors`);
    await ctx.close();
  }
});

test("keyboard and screen readers: skip link first, a named calendar section, and the transcript opens with Enter", async () => {
  const { ctx, page } = await open(PAGE, { opts: PC });
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), "Skip to content", "the first stop is not the skip link");
  assert.equal((await page.textContent("#cal-h")).trim(), "Pick a time for your setup call");
  assert.equal(await page.locator("#setup-call").getAttribute("aria-labelledby"), "cal-h");
  const summary = page.locator(".wl-tx summary");
  assert.ok(await page.locator(".wl-tx-body").isHidden(), "the transcript starts open");
  await summary.focus();
  await page.keyboard.press("Enter");
  await until(() => page.locator(".wl-tx-body").isVisible(), "the transcript to open");
  const words = await page.textContent(".wl-tx-body");
  assert.match(words, /^\s*Hey, it's Sam\./, "the transcript's start");
  assert.match(words, /Pick a time in the calendar below this video\./);
  assert.match(words, /Talk soon\. Bye-bye\.\s*$/, "the transcript's end");
  await ctx.close();
});

test("the calendar: GoHighLevel's widget loads with the page, under the video, and the page sizes it to the calendar without GoHighLevel's script", async () => {
  for (const [size, opts] of [["phone", PHONE], ["pc", PC]]) {
    const { ctx, page, seen, errors } = await open(PAGE, { opts, calendar: true, video: true });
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
  const { ctx, page } = await open(PAGE, { opts: PC, calendar: true });
  const frame = page.locator("#setup-calendar");
  await until(async () => (await frame.evaluate((f) => f.getBoundingClientRect().height)) === 1310, "the calendar's own size");
  // The page itself (or any other window) claiming a size for the calendar is ignored
  await page.evaluate(() => window.postMessage("[iFrameSizer]setup-calendar:300:600:resize", "*"));
  await page.waitForTimeout(300);
  assert.equal(await frame.evaluate((f) => f.getBoundingClientRect().height), 1310);
  await ctx.close();
});

test("until the calendar is in, its place is held and names no other way to book", { todo: "waiting for the owner's GoHighLevel setup-call calendar" }, async () => {
  const { ctx, page } = await open();
  assert.equal(await page.locator("#setup-calendar").count(), 1, "the GoHighLevel calendar is not in the page yet");
  await ctx.close();
});
