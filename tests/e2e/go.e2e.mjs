// The cold email page (/go, owner 2026-12-19) in Chromium, against the local server: the founder's video and one button
// in the first screen, how it works, the case studies and German Aquino's video, the same checkout as /start on the page
// itself, the questions, and the phone's bar. /api/checkout is answered here (the catalog, the order, the reminder's
// resume), Mux by blank pages: no network.
//   npm run test:e2e        (needs Playwright with Chromium)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

process.env.PROOF_STORE_DIR ||= mkdtempSync(join(tmpdir(), "go-e2e-"));
const { start } = await import("../dev-server.mjs");
const { chromium, devices } = createRequire(import.meta.url)("playwright");

let server, browser, base;
before(async () => {
  server = await start(0);
  base = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

const PHONE = { ...devices["iPhone 13"] };
const PC = { viewport: { width: 1440, height: 900 } };
const VSL = "vdAiV6qsh2pkf7uWbQYrHgngTA9xowzTKpvCv00yLswY";
// What /api/checkout answers when Done For You is on sale, monthly only (owner, 2026-12-18)
const OPEN = { open: true, mode: "test", reason: null,
  settings: { maxProfiles: 2, guarantee: null, setupPerProfile: false, setupWaivedOnAnnual: true, setupWaivedOnline: true, supportEmail: "support@remposystem.com" },
  plans: { "done-for-you": { id: "done-for-you", label: "Done For You", blurb: "Our team runs your Google reviews for you.", includes: ["Setup done by our team"],
    mode: "subscription", currency: "usd", monthly: { amount: 14900, name: "Done For You" }, setup: { amount: 29700, name: "Setup" } } } };
const RESUMED = { resume: { answers: { profiles: "1", software: "yes", runs: "handle" }, billing: "monthly", firstName: "Tom", business: "Maple Street Plumbing",
  phone: "5125550134", email: "tom@maplestreet.com", consentEmail: true, consentPhone: false } };

async function open(path, { opts = PHONE, resume = RESUMED } = {}) {
  const ctx = await browser.newContext(opts);
  const orders = [], errors = [];
  await ctx.route(/^https:\/\/[a-z0-9.-]*\bmux\.com\//, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><body style='margin:0;background:#000'>" }));
  await ctx.route(/^https:\/\/link\.remposystem\.com\//, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>calendar</title>" }));
  await ctx.route(/\/api\/checkout(\?|$)/, async (route) => {
    const req = route.request(), url = new URL(req.url());
    const json = (body) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (req.method() === "POST") {
      orders.push(JSON.parse(req.postData()));
      return json({ ok: true, url: `${base}/start/welcome?session_id=cs_test_e2eSession000001`, plan: "done-for-you", billing: "monthly" });
    }
    if (url.searchParams.get("resume")) return json(resume);
    if (url.searchParams.get("session_id")) return json({ paid: true, processing: false, expired: false, test: true, support: "support@remposystem.com" });
    return json(OPEN);
  });
  const page = await ctx.newPage();
  // Chrome reports a cross-document view transition it skips (proof.css opts the case study cards in; the thank-you page
  // does not) as an error when the test's order goes straight to the thank-you page. In the real flow Stripe's checkout
  // is between them, so it never happens there; anything else is an error.
  page.on("pageerror", (e) => { if (!/ViewTransition opt-in disabled/.test(e.message)) errors.push(e.message); });
  await page.goto(`${base}${path}`);
  return { ctx, page, orders, errors };
}
const box = (page, sel) => page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; });

test("the first screen on a phone: the promise, the founder's video and one button, nothing that leads away", async () => {
  const { ctx, page, errors } = await open("/go");
  assert.equal(await page.title(), "Rempo: every job asked, every review answered");
  assert.equal(await page.getAttribute('meta[name="robots"]', "content"), "noindex, nofollow");
  assert.equal((await page.textContent("h1")).trim(), "Every job asked for a review. Every review answered.");
  assert.equal(await page.getAttribute(".go-vid .vsl-frame", "data-vsl"), VSL, "the VSL's playback ID");
  const cta = await box(page, "[data-go-cta]");
  assert.ok(cta.bottom <= PHONE.viewport.height, `the button is below the first screen (${cta.bottom}px)`);
  assert.equal(await page.locator("header.hdr a").count(), 0, "the header holds a link");
  // The only ways off the page: the legal links, the support address and the call for 3 or more locations
  const away = await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href")).filter((h) => !h.startsWith("#")));
  for (const h of away) assert.match(h, /^(\/legal(\/|$)|mailto:support@remposystem\.com|\/case-studies\/|\/#try)/, `a link leads away: ${h}`);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("Get started takes the buyer to the checkout on the same page, and the keyboard with it", async () => {
  const { ctx, page } = await open("/go");
  await page.locator("#st-form").waitFor();
  await page.click("[data-go-cta]");
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === "start");
  // The page scrolls there smoothly (unless the visitor asked for less motion): wait for it to arrive
  await page.waitForFunction(() => Math.abs(document.getElementById("start").getBoundingClientRect().top) < 120, null, { timeout: 8000 });
  assert.equal((await page.textContent("#start-h")).trim(), "Start in three steps");
  await ctx.close();
});

test("the phone's bar: shown once the first button has scrolled away, out of the way at the checkout", async () => {
  const { ctx, page } = await open("/go");
  await page.locator("#st-form").waitFor();
  const bar = page.locator(".go-sticky");
  const shown = () => bar.evaluate((el) => el.classList.contains("show") && !el.inert);
  assert.equal(await shown(), false, "the bar shows on the first screen, under the page's own button");
  await page.locator("#results").scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector(".go-sticky").classList.contains("show"));
  assert.equal(await shown(), true);
  await page.evaluate(() => document.getElementById("start").scrollIntoView());
  await page.waitForFunction(() => !document.querySelector(".go-sticky").classList.contains("show"));
  assert.equal(await bar.evaluate((el) => el.inert), true, "hidden, but still takes the focus");
  await ctx.close();
});

test("a purchase from /go: the same three steps as /start, and the order says it came from /go", async () => {
  const { ctx, page, orders, errors } = await open("/go?utm_source=cold-email&utm_campaign=hvac-1");
  await page.locator("#st-form").waitFor();
  await page.locator('label.opt:has(input[name="profiles"][value="1"])').click();
  await page.locator('label.opt:has(input[name="software"][value="yes"])').click();
  await page.locator('label.opt:has(input[name="runs"][value="handle"])').click();
  await page.locator("#st-plan").waitFor();
  assert.equal((await page.textContent("#st-plan-name")).trim(), "Done For You");
  assert.ok(await page.locator("#g-billing").isHidden(), "a Monthly/Yearly choice with no yearly price");
  await page.fill("#f-name", "Tom");
  await page.fill("#f-business", "Maple Street Plumbing");
  await page.fill("#f-email", "tom@maplestreet.com");
  await page.fill("#f-phone", "512 555 0134");
  await page.waitForTimeout(2100);   // /start's bot check: a person takes more than two seconds
  await Promise.all([page.waitForURL(/\/start\/welcome/), page.click("#st-pay")]);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].page, `${base}/go`, "the order does not say it came from /go");
  assert.deepEqual(orders[0].utm, { utm_source: "cold-email", utm_campaign: "hvac-1" });
  assert.deepEqual(orders[0].answers, { profiles: "1", software: "yes", runs: "handle" });
  assert.equal((await page.textContent("h1")).trim(), "You're in.", "the same thank-you page");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("Stripe's Back link comes back to /go's checkout, which says nothing was charged", async () => {
  const { ctx, page } = await open("/go?canceled=1#start");
  await page.locator("#st-canceled").waitFor();
  assert.match(await page.textContent("#st-canceled"), /nothing was charged/);
  await ctx.close();
});

test("the reminder email's link: the checkout opens filled in, and its id leaves the address", async () => {
  const { ctx, page, errors } = await open("/go?resume=cs_test_b2ExpiredSession01#start");
  await page.locator("#st-you").waitFor();
  assert.equal(new URL(page.url()).searchParams.get("resume"), null, "the checkout's id stayed in the address");
  assert.equal(new URL(page.url()).hash, "#start");
  assert.match(await page.textContent("#st-back"), /^Welcome back\. Your answers are filled in, and nothing was charged\.$/);
  assert.equal(await page.inputValue("#f-name"), "Tom");
  assert.equal(await page.inputValue("#f-business"), "Maple Street Plumbing");
  assert.equal(await page.inputValue("#f-email"), "tom@maplestreet.com");
  assert.equal(await page.inputValue("#f-phone"), "5125550134");
  assert.equal(await page.isChecked('input[name="profiles"][value="1"]'), true);
  assert.equal(await page.isChecked('input[name="runs"][value="handle"]'), true);
  assert.equal(await page.isChecked("#f-cemail"), true);
  assert.equal(await page.isChecked("#f-cphone"), false);
  assert.deepEqual(errors, []);
  await ctx.close();
  // A checkout paid since: the link says so, and fills nothing in
  const paid = await open("/start?resume=cs_test_b2ExpiredSession01", { resume: { paid: true } });
  await paid.page.locator("#st-back").waitFor();
  assert.match(await paid.page.textContent("#st-back"), /already paid/);
  assert.equal(await paid.page.inputValue("#f-name"), "");
  await paid.ctx.close();
});

test("the questions: one answer per question, the cost in the decided words, each opens with the keyboard", async () => {
  const { ctx, page } = await open("/go", { opts: PC });
  const qs = page.locator(".go-qa summary");
  assert.equal(await qs.count(), 9);
  assert.equal((await qs.first().textContent()).trim(), "What does it cost?");
  await qs.first().focus();
  await page.keyboard.press("Enter");
  assert.match(await page.locator(".go-qa details").first().locator(".ans").innerText(),
    /^\$149 a month for each location you have on Google\. The one-time \$297 setup fee is waived when you sign up on this page\./);
  await ctx.close();
});

test("on a wide screen: the words and the video side by side, the button in the first screen, no phone bar", async () => {
  const { ctx, page } = await open("/go", { opts: PC });
  const words = await box(page, ".go-copy"), video = await box(page, ".go-vid");
  assert.ok(video.left > words.right - 1, "the video is not beside the words");
  assert.ok((await box(page, "[data-go-cta]")).bottom <= PC.viewport.height, "the button is below the first screen");
  assert.equal(await page.locator(".go-sticky").evaluate((el) => getComputedStyle(el).display), "none");
  // The case studies and German Aquino's video, the same as the landing page
  assert.equal(await page.locator("#results .cs-card").count(), 2);
  assert.equal(await page.locator("#testimonials [data-vt]").count(), 1);
  await ctx.close();
});
