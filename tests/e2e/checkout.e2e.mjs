// End to end, in Chromium, against the local server: both pages lead to the same checkout. The landing page's "Get
// started" and the Meta ads page's "Rather skip the call? Get started" go to /start once /api/checkout says the
// checkout is open, and keep the call form (or show no link) until then. /start remembers which page sent the buyer
// and fills in what the Gap Check already has. Both land on the same thank-you page: "You're in.", Sam's welcome video,
// the setup-call calendar right under it, and nothing about the buyer (tests/e2e/welcome.e2e.mjs has the rest of it).
// Stripe stays out of it: the browser's calls to /api/checkout are answered here, except where the real function's
// own answer is the point (no Stripe key: closed).
//   npm run test:e2e        (needs Playwright with Chromium)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

process.env.PROOF_STORE_DIR ||= mkdtempSync(join(tmpdir(), "checkout-e2e-"));
for (const k of ["STRIPE_SECRET_KEY", "CHECKOUT_OPEN"]) delete process.env[k];   // the real /api/checkout: closed
const { start } = await import("../dev-server.mjs");
const { chromium } = createRequire(import.meta.url)("playwright");

let server, browser, base;
before(async () => {
  server = await start(0);
  base = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

// What /api/checkout answers /start when Done For You is on sale (the shape of publicPlan() in api/_lib/checkout/stripe.mjs)
const OPEN = { open: true, mode: "test", reason: null,
  settings: { maxProfiles: 2, guarantee: null, setupPerProfile: false, setupWaivedOnAnnual: true, setupWaivedOnline: true, supportEmail: "support@remposystem.com" },
  plans: { "done-for-you": { id: "done-for-you", label: "Done For You", blurb: "Our team runs your Google reviews for you.", includes: ["Setup done by our team"],
    mode: "subscription", currency: "usd", monthly: { amount: 14900, name: "Done For You" }, annual: { amount: 149000, name: "Done For You" },
    setup: { amount: 29700, name: "Setup" } } } };

// Answers the page's calls to /api/checkout: the catalog, the order (recorded, then off to the thank-you page) and the
// thank-you page's summary
async function checkoutOpen(context, orders = []) {
  // The thank-you page's calendar (GoHighLevel, on the owner's domain): a blank page here, no network
  await context.route(/^https:\/\/link\.remposystem\.com\//, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>calendar</title>" }));
  await context.route(/\/api\/checkout(\?|$)/, async (route) => {
    const req = route.request(), url = new URL(req.url());
    const json = (body) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (req.method() === "POST") {
      orders.push(JSON.parse(req.postData()));
      return json({ ok: true, url: `${base}/start/welcome?session_id=cs_test_e2eSession000001`, plan: "done-for-you", billing: "monthly" });
    }
    if (url.searchParams.get("session_id")) {
      return json({ paid: true, processing: false, expired: false, test: true, support: "support@remposystem.com",
        prefill: { firstName: "Tom", email: "tom@maplestreet.com", phone: "+15125550134", business: "Maple Street Plumbing" } });
    }
    return json(OPEN);
  });
  return orders;
}
const getStarted = (page) => page.locator('[data-cta="buy"]');

// The thank-you page, whichever page the buyer came from: "You're in.", the payment line, Sam's video with the setup-call
// calendar right under it, the session id out of the address, and nothing about the buyer anywhere on the page
async function thankYouPage(page, from) {
  await page.waitForSelector("[data-test]:not([hidden])");        // the session was checked: a test-mode purchase
  assert.equal((await page.textContent("h1")).trim(), "You're in.", `${from}: the heading`);
  assert.match(await page.textContent("#wl-line"), /^Your payment went through, and your receipt is on its way to your inbox\.$/, `${from}: the line`);
  assert.equal(await page.evaluate(() => document.getElementById("welcome-video").nextElementSibling.id), "setup-call", `${from}: the calendar is not right under the video`);
  assert.equal(new URL(page.url()).searchParams.get("session_id"), null, `${from}: the session id stayed in the address`);
  const text = await page.evaluate(() => document.body.innerText);
  assert.doesNotMatch(text, /Tom|maplestreet|Maple Street|5125550134/, `${from}: the page shows the buyer's details`);
  assert.equal(await page.locator("text=Start my setup").count(), 0, `${from}: the onboarding button is back`);
}

test("landing page, checkout not open: Get started opens the call form", async () => {
  const page = await browser.newPage();
  const asked = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/checkout");
  await page.goto(`${base}/`);
  const answer = await (await asked).json();
  assert.equal(answer.open, false, "no Stripe key: the real function says closed");
  const hrefs = await getStarted(page).evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  assert.ok(hrefs.every((h) => h.startsWith("#")), `still the page's own anchors: ${hrefs.join(", ")}`);
  await getStarted(page).filter({ visible: true }).first().click();
  await page.waitForSelector("#try-dlg[open]");
  assert.equal(new URL(page.url()).pathname, "/");
  await page.close();
});

test("landing page, checkout open: every Get started goes to /start, and the buyer pays and lands on the thank-you page", async () => {
  const context = await browser.newContext();
  const orders = await checkoutOpen(context);
  const page = await context.newPage();
  await page.goto(`${base}/?utm_source=google&utm_campaign=spring`);
  await page.waitForFunction(() => [...document.querySelectorAll('[data-cta="buy"]')].every((a) => new URL(a.href).pathname === "/start"));
  const hrefs = await getStarted(page).evaluateAll((as) => as.map((a) => a.href));
  assert.ok(hrefs.length >= 3, `${hrefs.length} Get started links`);
  for (const h of hrefs) {
    const u = new URL(h);
    assert.match(u.searchParams.get("client_reference_id"), /^v_[0-9a-f]{20}$/);
    assert.equal(u.searchParams.get("utm_source"), "google");
    assert.equal(u.searchParams.get("utm_campaign"), "spring");
  }
  await getStarted(page).filter({ visible: true }).first().click();
  await page.waitForURL((u) => u.pathname === "/start");
  assert.equal(await page.locator("#try-dlg[open]").count(), 0, "no call form on the way");
  // /start: three answers, the buyer's details, then the order
  await page.waitForSelector("#st-form:not([hidden])");
  for (const [name, v] of [["profiles", "1"], ["software", "yes"], ["runs", "handle"]]) await page.check(`input[name=${name}][value="${v}"]`, { force: true });
  await page.waitForSelector("#st-plan:not([hidden])");
  // The VSL's prices (owner, 2026-12-18): $149 a month, the $297 setup fee crossed out as waived, $149 today
  const sum = (await page.textContent("#st-sum")).replace(/\s+/g, " ");
  assert.match(sum, /1 Google profile at \$149 a month\s*\$149/, sum);
  assert.equal((await page.textContent("#st-sum .st-waived s")).trim(), "$297", "the setup fee shows crossed out");
  assert.match(sum, /Waived when you sign up on this page/);
  assert.match(sum, /Today\s*\$149/, "nothing but the month is paid today");
  assert.match(await page.textContent("#opt-annual"), /^Yearly, \$1,490 a year$/);
  assert.match(await page.textContent("#st-terms"), /The \$297 setup fee is waived\./);
  await page.fill("#f-name", "Tom");
  await page.fill("#f-business", "Maple Street Plumbing");
  await page.fill("#f-email", "tom@maplestreet.com");
  await page.fill("#f-phone", "5125550134");
  await page.waitForTimeout(2100);                       // /start ignores an order sent faster than a person reads
  await page.click("#st-pay");
  await page.waitForURL((u) => u.pathname === "/start/welcome");
  assert.equal(orders.length, 1);
  const order = orders[0];
  assert.equal(new URL(order.page).pathname, "/", "the purchase says it came from the landing page");
  assert.equal(order.visit, new URL(hrefs[0]).searchParams.get("client_reference_id"));
  assert.equal(order.utm.utm_source, "google");
  await thankYouPage(page, "from the landing page");
  await context.close();
});

// A visitor who finished the Gap Check and booked the call (what app.js keeps in sessionStorage for the visit)
async function bookedOnMetaPage(page) {
  await page.goto(`${base}/customers`);
  await page.evaluate(() => {
    const day = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    sessionStorage.setItem("rm-visit", JSON.stringify("e2e-visit-1234"));
    sessionStorage.setItem("rm-attr", JSON.stringify({ utm_source: "facebook", utm_campaign: "gap", fbclid: "fb.1.e2e" }));
    sessionStorage.setItem("rm-gc", JSON.stringify({ step: 9, started: true, seen: [], emailOnly: false,
      answers: { trade: "plumbing", records: "fieldsoftware", profiles: "1", asks: "techs", newest: "1to3", replies: "some", compare: "even", jobs: "5to15" },
      sent: { firstName: "Tom", email: "tom@maplestreet.com", company: "Maple Street Plumbing", city: "Austin", at: Date.now(), confirmEmail: false },
      call: { phone: "5125550134", slotDay: day, slotWindow: "morning", confirmEmail: false } }));
  });
  await page.reload();
  await page.waitForSelector(".book-wrap .done");
}

test("Meta ads page, checkout not open: the booked step shows no checkout link", async () => {
  const page = await browser.newPage();
  await bookedOnMetaPage(page);
  await page.waitForResponse((r) => new URL(r.url()).pathname === "/api/checkout").catch(() => null);
  await page.waitForTimeout(300);
  assert.equal(await page.locator("[data-checkout]").count(), 0);
  await page.close();
});

test("Meta ads page, checkout open: 'Get started' goes to /start, which fills in the Gap Check's details", async () => {
  const context = await browser.newContext();
  const orders = await checkoutOpen(context);
  const page = await context.newPage();
  await bookedOnMetaPage(page);
  const link = page.locator("[data-checkout]");
  await link.waitFor();
  assert.match(await link.innerText(), /Get started/);
  const u = new URL(await link.evaluate((a) => a.href));
  assert.equal(u.origin + u.pathname, `${base}/start`);
  assert.equal(u.searchParams.get("client_reference_id"), "e2e-visit-1234");
  assert.equal(u.searchParams.get("utm_source"), "facebook");
  assert.equal(u.searchParams.get("fbclid"), "fb.1.e2e");
  assert.equal(u.searchParams.get("prefilled_email"), null, "no email in the address: /start reads it from the visit");
  await link.click();
  await page.waitForURL((x) => x.pathname === "/start");
  await page.waitForSelector("#st-form:not([hidden])");
  assert.deepEqual(await page.evaluate(() => ["firstName", "business", "email", "phone"].map((f) => document.querySelector("#st-form").elements[f].value)),
    ["Tom", "Maple Street Plumbing", "tom@maplestreet.com", "5125550134"]);
  for (const [name, v] of [["profiles", "1"], ["software", "yes"], ["runs", "handle"]]) await page.check(`input[name=${name}][value="${v}"]`, { force: true });
  await page.waitForSelector("#st-plan:not([hidden])");
  await page.waitForTimeout(2100);
  await page.click("#st-pay");
  await page.waitForURL((x) => x.pathname === "/start/welcome");
  const order = orders[0];
  assert.equal(new URL(order.page).pathname, "/customers", "the purchase says it came from the Meta ads page");
  assert.equal(order.visit, "e2e-visit-1234");
  assert.equal(order.utm.utm_source, "facebook");
  assert.equal(order.utm.fbclid, "fb.1.e2e");
  assert.equal(order.email, "tom@maplestreet.com");
  await thankYouPage(page, "from the Meta ads page");
  await context.close();
});
