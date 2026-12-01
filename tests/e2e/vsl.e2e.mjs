// The sales video (assets/vsl.js) on the landing page and on /customers and its variants, in Chromium, against the local
// server, with no network: player.mux.com is answered by a stand-in that speaks player.js the way Mux's player does
// (it says "ready", fires "play" when autoplay starts, and answers getPaused), and records every command the page sends,
// and image.mux.com by a blank picture. So the test sees what each page asks of the player, and when.
//   npm run test:e2e        (needs Playwright with Chromium)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

process.env.PROOF_STORE_DIR ||= mkdtempSync(join(tmpdir(), "vsl-e2e-"));
const { start } = await import("../dev-server.mjs");
const { chromium, devices } = createRequire(import.meta.url)("playwright");
const VSL = (await import("../../meta/content/site.mjs")).default.vsl;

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

let server, browser, base;
before(async () => {
  server = await start(0);
  base = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

const PHONE = devices["iPhone 13"], PC = { viewport: { width: 1440, height: 900 } };
async function open(path, opts) {
  const ctx = await browser.newContext(opts);
  const mux = [];
  await ctx.route(/^https:\/\/[a-z0-9.-]*\bmux\.com\//, (route) => {
    const u = new URL(route.request().url());
    mux.push(u.hostname);
    if (u.hostname === "player.mux.com") return route.fulfill({ status: 200, contentType: "text/html", body: PLAYER });
    if (u.hostname === "image.mux.com") return route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"/>' });
    return route.fulfill({ status: 404, body: "" });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + path, { waitUntil: "load" });
  return { ctx, page, mux, errors };
}
const until = async (fn, what, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 50)); }
};
const playerFrame = (page) => page.frames().find((f) => f.url().startsWith("https://player.mux.com/"));
const got = async (page) => { const f = playerFrame(page); return f ? f.evaluate(() => window.got) : []; };
const toVideo = (page) => page.evaluate(() => document.querySelector(".vsl-frame").scrollIntoView({ block: "center" }));
const toTop = (page) => page.evaluate(() => window.scrollTo(0, 0));

const PAGES = [
  ["/", "The questions owners ask before they sign up, answered. Price included."],
  ["/customers", "Want it handled? Here's how it works, price included."],
  ["/customers/recent", "Want it handled? Here's how it works, price included."],
  ["/customers/replies", "Want it handled? Here's how it works, price included."],
  ["/customers/request", "Want it handled? Here's how it works, price included."]
];

test("every page: the owner's line, nothing from Mux until the visitor reaches the video, then the player, muted, inline, private", async () => {
  for (const [path, line] of PAGES) {
    for (const [size, opts] of path === "/" || path === "/customers" ? [["phone", PHONE], ["pc", PC]] : [["phone", PHONE]]) {
      const at = `${path} (${size})`;
      const { ctx, page, mux, errors } = await open(path, opts);
      assert.ok((await page.textContent(".vsl-line")).replace(/\s+/g, " ").trim().startsWith(line), `${at}: the line above the video`);
      await page.waitForTimeout(300);
      assert.deepEqual(mux, [], `${at}: something loaded from Mux before the visitor got near the video`);
      assert.equal(await page.locator(".vsl-frame iframe").count(), 0, `${at}: the player is in the page before the visitor got to it`);
      await toVideo(page);
      const iframe = page.locator(".vsl-frame iframe.vsl-player");
      await iframe.waitFor({ state: "attached" });
      const src = new URL(await iframe.getAttribute("src"));
      assert.equal(src.origin + src.pathname, `https://player.mux.com/${VSL.playbackId}`, `${at}: the player plays site.vsl's video`);
      for (const [k, v] of [["autoplay", "true"], ["muted", "true"], ["disable-mux-data", "true"], ["disable-cookies", "true"], ["poster", new URL(VSL.poster, base).href]]) {
        assert.equal(src.searchParams.get(k), v, `${at}: the player's ${k}`);
      }
      assert.match(await iframe.getAttribute("allow"), /\bautoplay\b/, `${at}: the frame may autoplay`);
      assert.equal(await iframe.getAttribute("referrerpolicy"), "strict-origin-when-cross-origin", `${at}: player.js needs the page's origin in the referrer`);
      assert.ok((await iframe.getAttribute("title")).includes("10:27"), `${at}: the player has a title with its length`);
      assert.equal(await page.locator(".vsl-frame .vsl-poster").getAttribute("src"), VSL.poster, `${at}: the poster`);
      await until(() => page.locator(".vsl-sound").isVisible(), `${at}: "Tap for sound" once it plays muted`);
      assert.deepEqual([...new Set(mux)].sort(), ["image.mux.com", "player.mux.com"], `${at}: only the poster and the player load from Mux`);
      assert.deepEqual(errors, [], `${at}: script errors`);
      await ctx.close();
    }
  }
});

test("tap for sound turns the sound on; still muted, it pauses off screen and plays again when it is back", async () => {
  for (const [path, opts] of [["/", PC], ["/customers", PHONE]]) {
    const { ctx, page, errors } = await open(path, opts);
    await toVideo(page);
    await until(() => page.locator(".vsl-sound").isVisible(), `${path}: "Tap for sound"`);
    await toTop(page);
    await until(async () => (await got(page)).includes("pause"), `${path}: a pause once the muted video is off screen`);
    await toVideo(page);
    await until(async () => (await got(page)).lastIndexOf("play") > (await got(page)).indexOf("pause"), `${path}: playing again once it is back`);
    await page.locator(".vsl-sound").click();
    await until(async () => (await got(page)).includes("unmute"), `${path}: unmute after the tap`);
    assert.equal(await page.locator(".vsl-sound").isVisible(), false, `${path}: the button steps aside`);
    const before = (await got(page)).filter((m) => m === "pause").length;
    await toTop(page);
    await page.waitForTimeout(600);
    assert.equal((await got(page)).filter((m) => m === "pause").length, before, `${path}: with the sound on, it keeps playing off screen`);
    assert.deepEqual(errors, [], `${path}: script errors`);
    await ctx.close();
  }
});

test("with reduced motion it does not autoplay: the player waits for a tap, with sound", async () => {
  for (const path of ["/", "/customers"]) {
    const { ctx, page } = await open(path, { ...PC, reducedMotion: "reduce" });
    await toVideo(page);
    const iframe = page.locator(".vsl-frame iframe.vsl-player");
    await iframe.waitFor({ state: "attached" });
    const src = new URL(await iframe.getAttribute("src"));
    assert.equal(src.searchParams.get("autoplay"), null, `${path}: no autoplay`);
    assert.equal(src.searchParams.get("muted"), null, `${path}: not muted`);
    assert.equal(src.searchParams.get("disable-mux-data"), "true", `${path}: Mux Data off`);
    await until(async () => (await got(page)).includes("getPaused"), `${path}: the player is connected`);
    await page.waitForTimeout(300);
    assert.equal(await page.locator(".vsl-sound").isVisible(), false, `${path}: no "Tap for sound" when nothing plays muted`);
    await ctx.close();
  }
});

test("on a phone the video moves nothing in the first screen: the landing page's buttons, the Gap Check's first question", async () => {
  const home = await open("/", PHONE);
  const buy = await home.page.locator("#hero .cta-btns .btn-primary").boundingBox();
  assert.ok(buy && buy.y + buy.height <= PHONE.viewport.height, "the landing page: Get started is no longer in the first screen");
  const vsl = await home.page.locator("#vsl").boundingBox();
  const startFoot = await home.page.locator("#starting .start-foot").boundingBox();
  assert.ok(vsl.y > startFoot.y + startFoot.height, "the landing page: the video sits under Get started, not above it");
  await home.ctx.close();
  const meta = await open("/customers", PHONE);
  const opt = await meta.page.locator(".gc-step:not([hidden]) .gc-opt").last().boundingBox();
  assert.ok(opt && opt.y + opt.height <= PHONE.viewport.height, "/customers: the first question's last answer is no longer in the first screen");
  await meta.ctx.close();
});
