// The self-serve checkout (/start, api/checkout.mjs, api/stripe-webhook.mjs), with every outside service stubbed:
// Stripe, Supabase, GoHighLevel, Resend and Slack answer from fetch stubs, so this runs anywhere with no keys.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { formEncode, verifySignature, buildCatalog, sessionParams, publicPlan } from "../../api/_lib/checkout/stripe.mjs";
import { routeFor, renewalText, priceSummary } from "../../assets/checkout-shared.mjs";
import { purchaseTags, e164 } from "../../api/_lib/checkout/ghl.mjs";
import { onboardingEmailConfig, onboardingEmail, planLine } from "../../api/_lib/checkout/onboarding.mjs";
import { landingOf, purchaseFrom } from "../../api/_lib/checkout/purchase.mjs";
import checkout from "../../api/checkout.mjs";
import { POST as webhook } from "../../api/stripe-webhook.mjs";
import { SETTINGS } from "../../api/_lib/checkout/config.mjs";

/* ---------- Stubs ---------- */
const realFetch = globalThis.fetch;
const savedEnv = { ...process.env };
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of Object.keys(process.env)) if (!(k in savedEnv)) delete process.env[k];
  Object.assign(process.env, savedEnv);
});

let keyCount = 0;
// A fresh test key each time, so the catalog cache (per key) never carries over between tests
const freshKey = (mode = "test") => `sk_${mode}_unit${++keyCount}`;
const WHSEC = "whsec_unit_secret";
function env(extra = {}) {
  Object.assign(process.env, {
    STRIPE_SECRET_KEY: freshKey(), STRIPE_WEBHOOK_SECRET: WHSEC,
    SUPABASE_URL: "https://proj.supabase.co", SUPABASE_ANON_KEY: "sb_publishable_unit", SUPABASE_SECRET_KEY: "sb_secret_unit",
    GHL_TOKEN: "pit-unit-token", GHL_LOCATION_ID: "loc_unit",
    RESEND_API_KEY: "re_unit", LEAD_NOTIFY_FROM: "Rempo <leads@remposystem.com>", LEAD_NOTIFY_TO: "team@rempo.io",
    SLACK_WEBHOOK_URL: "https://hooks.slack.com/services/T/B/x"
  }, extra);
  for (const [k, v] of Object.entries(extra)) if (v === undefined) delete process.env[k];
}

const price = (id, lookup_key, unit_amount, recurring, name = "Rempo") => ({ id, object: "price", lookup_key, unit_amount, currency: "usd",
  billing_scheme: "per_unit", type: recurring ? "recurring" : "one_time", recurring: recurring ? { interval: recurring, interval_count: 1 } : null,
  product: { id: `prod_${id}`, name, active: true } });
const PRICES = [
  price("price_dfy_m", "rempo_dfy_monthly", 14900, "month", "Done For You"),
  price("price_dfy_y", "rempo_dfy_annual", 149000, "year", "Done For You"),
  price("price_dfy_s", "rempo_dfy_setup", 29700, null, "Setup"),
  price("price_tune", "rempo_gbp_tuneup", 19700, null, "GBP Tune-Up")
];

// fetch, answered by routes: [test(url, init) -> bool, answer(url, init) -> { status, body }]. Every call is recorded.
function stub(routes) {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    const call = { url, method: init.method || "GET", body: init.body, headers: init.headers || {} };
    calls.push(call);
    for (const [match, answer] of routes) {
      if (match(url, call)) {
        const out = await answer(url, call);
        const status = out.status || 200;
        // 204 and 304 carry no body
        const body = status === 204 || status === 304 || out.body === undefined ? null : typeof out.body === "string" ? out.body : JSON.stringify(out.body);
        return new Response(body, { status, headers: { "content-type": "application/json", ...(out.headers || {}) } });
      }
    }
    return new Response(JSON.stringify({ error: `not stubbed: ${url}` }), { status: 599 });
  };
  return calls;
}
const at = (host, path) => (u, c) => u.host === host && (typeof path === "string" ? u.pathname === path : path.test(u.pathname));
const stripePrices = [at("api.stripe.com", "/v1/prices"), () => ({ body: { object: "list", data: PRICES } })];
const decode = (body) => Object.fromEntries(new URLSearchParams(body));

// The legacy (req, res) handler
function req({ method = "GET", url = "/api/checkout", headers = {}, body } = {}) {
  return { method, url, headers: { host: "rempo.io", "x-forwarded-proto": "https", ...headers }, body };
}
function res() {
  return { statusCode: 200, headers: {}, body: "", setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b || ""; } };
}
async function call(r) { const out = res(); await checkout(r, out); return { status: out.statusCode, data: out.body ? JSON.parse(out.body) : null, headers: out.headers }; }

const BUYER = { answers: { profiles: "2", software: "yes", runs: "handle" }, billing: "monthly", firstName: "Tom", business: "Maple Street Plumbing",
  email: "Tom@MapleStreet.com", phone: "(512) 555-0134", consentEmail: true, consentPhone: false, visit: "v_abc12345", noticeVersion: "2026-11-08",
  utm: { utm_source: "facebook", utm_campaign: "gap" } };
const post = (body, headers = { origin: "https://rempo.io" }) => req({ method: "POST", headers: { "content-type": "application/json", ...headers }, body });

/* ---------- The pieces ---------- */
test("formEncode writes Stripe's bracket form and leaves out undefined", () => {
  const out = formEncode({ a: { b: [1, { c: "x y" }] }, d: undefined, e: true }).join("&");
  assert.equal(decodeURIComponent(out), "a[b][0]=1&a[b][1][c]=x y&e=true");
});

test("verifySignature accepts Stripe's signature and refuses everything else", () => {
  const raw = JSON.stringify({ id: "evt_1" });
  const t = Math.floor(Date.now() / 1000);
  const sig = (secret, ts = t, body = raw) => createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
  assert.equal(verifySignature(raw, `t=${t},v1=${sig(WHSEC)}`, [WHSEC]).ok, true);
  assert.equal(verifySignature(Buffer.from(raw), `t=${t},v1=${"0".repeat(64)},v1=${sig(WHSEC)}`, [WHSEC]).ok, true, "any v1 may match");
  assert.equal(verifySignature(raw, `t=${t},v1=${sig("whsec_old")}`, ["whsec_new", "whsec_old"]).ok, true, "a second secret while rolling it");
  assert.equal(verifySignature(raw + " ", `t=${t},v1=${sig(WHSEC)}`, [WHSEC]).ok, false, "a changed body");
  assert.equal(verifySignature(raw, `t=${t},v1=${sig("whsec_other")}`, [WHSEC]).ok, false, "another secret");
  assert.equal(verifySignature(raw, `t=${t - 600},v1=${sig(WHSEC, t - 600)}`, [WHSEC]).ok, false, "too old");
  assert.equal(verifySignature(raw, "garbage", [WHSEC]).ok, false);
  assert.equal(verifySignature(raw, null, [WHSEC]).ok, false);
});

test("routeFor sends each buyer where the GTM's qualifier says", () => {
  const r = (profiles, software, runs, avail) => routeFor({ profiles, software, runs }, avail);
  assert.deepEqual(r("1", "yes", "handle"), { to: "plan", plan: "done-for-you" });
  assert.deepEqual(r("2", "yes", "office"), { to: "plan", plan: "done-for-you" }, "Engine software is dropped (owner, 2026-12-18): the office gets Done For You");
  assert.deepEqual(r("1", "yes", "not-sure"), { to: "plan", plan: "jumpstart" });
  assert.deepEqual(r("1", "no", "handle"), { to: "plan", plan: "jumpstart" });
  assert.deepEqual(r("3+", "yes", "handle"), { to: "call", why: "profiles" });
  assert.deepEqual(r("1", "not-sure", "handle"), { to: "call", why: "software-check" });
  assert.deepEqual(r("1", "yes", "handle", () => false), { to: "call", why: "plan-not-offered" });
  assert.deepEqual(r("1", "", "handle"), { to: "incomplete" });
});

test("the renewal terms state the price, the term, the setup fee and how to cancel", () => {
  const plan = { mode: "subscription", currency: "usd", monthly: { amount: 14900 }, annual: { amount: 149000 }, setup: { amount: 29700 } };
  const monthly = renewalText(plan, "monthly", 2);
  assert.match(monthly, /Renews every month at \$149 per Google profile, \$298 for 2 profiles, until you cancel\./);
  assert.match(monthly, /The \$297 setup fee is charged once, today\./);
  assert.match(monthly, /Cancel any time online or by email/);
  const annual = renewalText(plan, "annual", 1);
  assert.match(annual, /Renews every year at \$1,490 until you cancel\./);
  assert.doesNotMatch(annual, /setup fee is charged/, "annual waives the setup fee");
  assert.deepEqual(priceSummary(plan, "monthly", 2), { today: 59500, renews: 29800, per: "month", recurring: 14900, setup: 29700, setupWaived: null, profiles: 2 });
  // Online the setup fee is always waived (the VSL: "waived if you sign up on this page"; owner, 2026-12-18)
  const online = { setupWaivedOnline: true };
  assert.deepEqual(priceSummary(plan, "monthly", 1, online), { today: 14900, renews: 14900, per: "month", recurring: 14900, setup: null, setupWaived: 29700, profiles: 1 });
  assert.match(renewalText(plan, "monthly", 1, online), /The \$297 setup fee is waived\./);
  assert.doesNotMatch(renewalText(plan, "monthly", 1, online), /charged once, today/);
  assert.match(renewalText({ mode: "payment", currency: "usd", once: { amount: 19700 } }, "once", 1), /One payment of \$197\. Nothing renews\./);
  assert.match(renewalText(plan, "monthly", 1, { guarantee: "First requests within 7 days, or your setup fee back." }), /setup fee back\.$/);
  assert.ok(renewalText(plan, "monthly", 1, { guarantee: "x".repeat(2000) }).length <= 1200, "Stripe's 1,200-character limit");
});

test("the catalog offers a plan only when its prices are in Stripe, and flags wrong ones", () => {
  const byKey = Object.fromEntries(PRICES.map((p) => [p.lookup_key, p]));
  const c = buildCatalog(byKey);
  assert.deepEqual(Object.keys(c.plans), ["done-for-you"]);
  assert.equal(c.plans["done-for-you"].bump.amount, 19700);
  assert.equal(Object.keys(c.found).some((k) => /engine/.test(k)), false, "Engine software is no longer sold (owner, 2026-12-18)");
  // The decided prices stay (owner, 2026-12-18): a price in Stripe that differs from PRICING is never charged
  const old = buildCatalog({ ...byKey, rempo_dfy_monthly: price("price_old", "rempo_dfy_monthly", 29700, "month") });
  assert.ok(old.problems.some((p) => /rempo_dfy_monthly: is 297 USD in Stripe, the decided price is 149 USD/.test(p)), old.problems.join("; "));
  assert.equal(old.plans["done-for-you"].monthly, undefined, "the old price is left out");
  assert.equal(old.plans["done-for-you"].annual.amount, 149000, "the right prices still sell");
  const wrong = buildCatalog({ ...byKey, rempo_dfy_annual: price("price_bad", "rempo_dfy_annual", 297000, "month") });
  assert.ok(wrong.problems.some((p) => /rempo_dfy_annual: should be a yearly recurring price/.test(p)), wrong.problems.join("; "));
  assert.equal(wrong.plans["done-for-you"].annual, undefined, "a wrong price is not used");
});

test("the Checkout Session: profiles as quantity, the setup fee waived online, the add-on optional, the terms required", () => {
  const plan = buildCatalog(Object.fromEntries(PRICES.map((p) => [p.lookup_key, p]))).plans["done-for-you"];
  const buyer = { ...BUYER, email: "tom@maplestreet.com" };
  const p = sessionParams({ plan, billing: "monthly", profiles: 2, buyer, visit: "v_abc12345", leadId: "lead-1", origin: "https://rempo.io", now: 1_700_000_000_000 });
  assert.deepEqual(p.line_items, [{ price: "price_dfy_m", quantity: 2 }], "no setup fee: it is waived for every signup on the page");
  const charged = sessionParams({ plan, billing: "monthly", profiles: 2, buyer, origin: "https://rempo.io", settings: { ...SETTINGS, setupWaivedOnline: false } });
  assert.deepEqual(charged.line_items, [{ price: "price_dfy_m", quantity: 2 }, { price: "price_dfy_s", quantity: 1 }], "without the online waiver, monthly pays it");
  assert.deepEqual(p.optional_items, [{ price: "price_tune", quantity: 1 }]);
  assert.equal(p.mode, "subscription");
  assert.equal(p.success_url, "https://rempo.io/start/welcome?session_id={CHECKOUT_SESSION_ID}");
  assert.equal(p.consent_collection.terms_of_service, "required");
  assert.equal(p.expires_at, 1_700_000_000 + 3600);
  assert.equal(p.after_expiration.recovery.enabled, true);
  assert.equal(p.client_reference_id, "v_abc12345");
  assert.equal(p.metadata.source, "rempo.io/start");
  assert.equal(p.metadata.profiles, "2");
  assert.equal(p.metadata.consent_email, "true");
  assert.equal(p.metadata.utm_campaign, "gap");
  assert.deepEqual(p.subscription_data.metadata, p.metadata);
  for (const v of Object.values(p.metadata)) assert.ok(typeof v === "string" && v.length <= 500);
  assert.match(p.custom_text.submit.message, /until you cancel/);
  // Under Stripe's pay button: what comes next, while Stripe's page holds the buyer before the thank-you page (owner, 2026-12-19)
  assert.match(p.custom_text.after_submit.message, /bring you back to rempo\.io to pick a time for your setup call/);
  const annual = sessionParams({ plan, billing: "annual", profiles: 1, buyer, origin: "https://rempo.io" });
  assert.deepEqual(annual.line_items, [{ price: "price_dfy_y", quantity: 1 }], "no setup fee on annual");
  const once = sessionParams({ plan: { id: "jumpstart", mode: "payment", currency: "usd", once: { id: "price_js", amount: 19700 } }, billing: "once", profiles: 2, buyer, origin: "https://rempo.io" });
  assert.deepEqual(once.line_items, [{ price: "price_js", quantity: 1 }]);
  assert.equal(once.customer_creation, "always");
  assert.equal(once.subscription_data, undefined);
  assert.equal(p.automatic_tax, undefined, "no sales tax unless the business turns it on");
  const taxed = sessionParams({ plan, billing: "monthly", profiles: 1, buyer, origin: "https://rempo.io", tax: true });
  assert.deepEqual(taxed.automatic_tax, { enabled: true });
  assert.equal(taxed.billing_address_collection, "required");
});

test("each plan has its line and what it includes, and the catalog passes them to the page", () => {
  const plan = buildCatalog(Object.fromEntries(PRICES.map((p) => [p.lookup_key, p]))).plans["done-for-you"];
  assert.ok(plan.blurb.length > 20);
  assert.ok(plan.includes.length >= 3);
  assert.deepEqual(publicPlan(plan).includes, plan.includes);
});

test("GoHighLevel gets the paid tag first, then the plan, and US phones as +1", () => {
  const cfg = { paidTag: "rempo-paid" };
  assert.deepEqual(purchaseTags(cfg, { plan: "done-for-you", billing: "monthly", profiles: 2, bump: true, consentEmail: true, consentPhone: false, livemode: true }),
    ["rempo-paid", "rempo-plan-done-for-you", "rempo-billing-monthly", "rempo-profiles-2", "rempo-addon-bought", "rempo-email-ok"]);
  assert.ok(purchaseTags(cfg, { plan: "jumpstart", billing: "once", livemode: false }).includes("rempo-test-mode"), "a test purchase is marked");
  assert.equal(e164("(512) 555-0134"), "+15125550134");
  assert.equal(e164("1 512 555 0134"), "+15125550134");
});

/* ---------- /api/checkout ---------- */
test("GET /api/checkout: closed with no key, the plans with a test key (amounts, never Stripe ids)", async () => {
  env({ STRIPE_SECRET_KEY: undefined });
  let r = await call(req());
  assert.equal(r.data.open, false);
  assert.equal(r.data.reason, "not-configured");
  env();
  stub([stripePrices]);
  r = await call(req());
  assert.equal(r.data.open, true);
  assert.equal(r.data.plans["done-for-you"].monthly.amount, 14900);
  assert.equal(r.data.settings.setupWaivedOnline, true, "the page is told the setup fee is waived");
  assert.doesNotMatch(JSON.stringify(r.data), /price_/);
});

test("a live key keeps checkout closed until CHECKOUT_OPEN=true", async () => {
  env({ STRIPE_SECRET_KEY: freshKey("live") });
  const calls = stub([stripePrices, [at("api.stripe.com", "/v1/checkout/sessions"), () => ({ body: { id: "cs_live_x1", url: "https://checkout.stripe.com/c/pay/cs_live_x1" } })]]);
  let r = await call(post(BUYER));
  assert.equal(r.status, 503);
  assert.equal(r.data.route, "call");
  assert.equal(calls.length, 0, "nothing is opened");
  assert.equal((await call(req())).data.reason, "closed");
  process.env.CHECKOUT_OPEN = "true";
  r = await call(post(BUYER));
  assert.equal(r.status, 200);
  assert.equal(r.data.url, "https://checkout.stripe.com/c/pay/cs_live_x1");
});

test("POST /api/checkout stores the lead and opens the session the answers point to", async () => {
  env();
  const calls = stub([stripePrices,
    [at("proj.supabase.co", "/rest/v1/rpc/submit_lead"), () => ({ body: "00000000-0000-4000-8000-000000000001" })],
    [at("api.stripe.com", "/v1/checkout/sessions"), () => ({ body: { id: "cs_test_x1", url: "https://checkout.stripe.com/c/pay/cs_test_x1" } })]]);
  const r = await call(post(BUYER));
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.url, "https://checkout.stripe.com/c/pay/cs_test_x1");
  assert.equal(r.data.plan, "done-for-you");
  const lead = JSON.parse(calls.find((c) => c.url.pathname === "/rest/v1/rpc/submit_lead").body).payload;
  assert.equal(lead.form, "checkout-start");
  assert.equal(lead.email, "tom@maplestreet.com");
  assert.equal(lead.company, "Maple Street Plumbing");
  assert.equal(lead.consent.consentEmail, true);
  assert.equal(lead.fields.visit, "v_abc12345");
  assert.equal(lead.meta.utm_campaign, "gap");
  const s = decode(calls.find((c) => c.url.pathname === "/v1/checkout/sessions").body);
  assert.equal(s["line_items[0][price]"], "price_dfy_m");
  assert.equal(s["line_items[0][quantity]"], "2");
  assert.equal(s["line_items[1][price]"], undefined, "the setup fee is waived online (owner, 2026-12-18)");
  assert.equal(s["optional_items[0][price]"], "price_tune");
  assert.equal(s["metadata[lead_id]"], "00000000-0000-4000-8000-000000000001");
  assert.equal(s["metadata[source]"], "rempo.io/start");
  assert.equal(s.customer_email, "tom@maplestreet.com");
  assert.equal(s.success_url, "https://rempo.io/start/welcome?session_id={CHECKOUT_SESSION_ID}");
});

test("a database problem never stops a sale", async () => {
  env();
  stub([stripePrices, [at("proj.supabase.co", /rpc/), () => ({ status: 500, body: { message: "down" } })],
    [at("api.stripe.com", "/v1/checkout/sessions"), () => ({ body: { id: "cs_test_x2", url: "https://checkout.stripe.com/c/pay/cs_test_x2" } })]]);
  const r = await call(post(BUYER));
  assert.equal(r.status, 200);
});

test("POST /api/checkout refuses what it should", async () => {
  env();
  stub([stripePrices]);
  let r = await call(post({ ...BUYER, answers: { profiles: "3+", software: "yes", runs: "handle" } }));
  assert.equal(r.status, 409);
  assert.equal(r.data.route, "call");
  r = await call(post({ ...BUYER, email: "not-an-email", phone: "123" }));
  assert.equal(r.status, 400);
  assert.ok(r.data.fields.email && r.data.fields.phone);
  r = await call(post(BUYER, { origin: "https://evil.example" }));
  assert.equal(r.status, 403);
  r = await call(post({ ...BUYER, website: "http://spam.example" }));
  assert.deepEqual(r.data, { ok: true }, "a bot gets a success and no session");
  stub([stripePrices, [at("proj.supabase.co", "/rest/v1/rpc/submit_lead"), () => ({ body: "00000000-0000-4000-8000-000000000002" })],
    [at("api.stripe.com", "/v1/checkout/sessions"), () => ({ body: { id: "cs_test_x3", url: "https://checkout.stripe.com/c/pay/cs_test_x3" } })]]);
  r = await call(post({ ...BUYER, answers: { profiles: "1", software: "yes", runs: "office" } }));
  assert.equal(r.status, 200, "Engine software is dropped (owner, 2026-12-18): 'Someone in my office' buys Done For You");
  assert.equal(r.data.plan, "done-for-you");
});

const SESSION = (over = {}) => ({ id: "cs_test_a1PaidSession0001", object: "checkout.session", livemode: false, status: "complete", payment_status: "paid", mode: "subscription",
  customer: "cus_1", subscription: "sub_1", amount_total: 49500, currency: "usd", customer_details: { email: "tom@maplestreet.com", name: "Tom Maple" },
  consent: { terms_of_service: "accepted" }, client_reference_id: "v_abc12345",
  metadata: { source: "rempo.io/start", plan: "done-for-you", billing: "monthly", profiles: "2", first_name: "Tom", business: "Maple Street Plumbing",
    phone: "5125550134", runs: "handle", software: "yes", consent_email: "true", consent_phone: "false", notice_version: "2026-11-08", utm_source: "facebook" },
  line_items: { data: [{ price: { lookup_key: "rempo_dfy_monthly" } }, { price: { lookup_key: "rempo_dfy_setup" } }, { price: { lookup_key: "rempo_gbp_tuneup" } }] },
  ...over });

// The thank-you page books the setup call (owner, 2026-12-12). Its calendar's form opens filled in with what the buyer
// gave at checkout (owner, 2026-12-17), so the answer carries those four details for a finished checkout, and nothing
// else about the buyer: anyone holding the page's address could read it. The onboarding link goes by email only (the
// email's test below checks it, filled in).
test("GET /api/checkout?session_id: the thank-you page learns whether the payment went through, and the calendar form's four details", async () => {
  env();
  stub([[at("api.stripe.com", "/v1/checkout/sessions/cs_test_a1PaidSession0001"), () => ({ body: SESSION() })]]);
  const r = await call(req({ url: "/api/checkout?session_id=cs_test_a1PaidSession0001" }));
  assert.deepEqual(r.data, { paid: true, processing: false, expired: false, test: true, support: "support@remposystem.com",
    prefill: { firstName: "Tom", email: "tom@maplestreet.com", phone: "+15125550134", business: "Maple Street Plumbing" } });
  assert.doesNotMatch(JSON.stringify(r.data), /onboarding|facebook|handle|Tom Maple|v_abc/i, "no link, no answers, no campaign, no other detail");
  // A checkout the buyer did not finish: no details
  stub([[at("api.stripe.com", "/v1/checkout/sessions/cs_test_a1PaidSession0001"), () => ({ body: SESSION({ status: "expired", payment_status: "unpaid" }) })]]);
  const expired = await call(req({ url: "/api/checkout?session_id=cs_test_a1PaidSession0001" }));
  assert.equal(expired.data.expired, true);
  assert.equal(expired.data.prefill, undefined, "an unfinished checkout gives no details");
  stub([[at("api.stripe.com", "/v1/checkout/sessions/cs_test_a1PaidSession0001"), () => ({ body: SESSION() })]]);
  const again = await call(req({ url: "/api/checkout?session_id=cs_test_a1PaidSession0001" }));
  assert.equal(again.headers["cache-control"], "no-store");
  stub([[at("api.stripe.com", /\/v1\/checkout\/sessions\//), () => ({ body: SESSION({ metadata: { source: "someone-else" } }) })]]);
  assert.equal((await call(req({ url: "/api/checkout?session_id=cs_test_a1PaidSession0001" }))).status, 404, "only this site's sessions");
  assert.equal((await call(req({ url: "/api/checkout?session_id=../../x" }))).status, 400);
});

test("GET /api/checkout?health=1 reports names and true or false, never a value", async () => {
  env({ STRIPE_SECRET_KEY: "sk_test_health_SECRETVALUE" });
  let schema = "checkout v2";
  stub([stripePrices, [at("proj.supabase.co", "/rest/v1/rpc/checkout_health"), () => ({ body: schema })],
    [at("services.leadconnectorhq.com", "/contacts/"), () => ({ body: { contacts: [] } })]]);
  let r = await call(req({ url: "/api/checkout?health=1" }));
  assert.equal(r.data.ready, true, JSON.stringify(r.data));
  assert.equal(r.data.open, true);
  assert.deepEqual(r.data.stripe.plansOnSale, ["done-for-you"]);
  assert.deepEqual({ on: r.data.onboardingEmail.on, ok: r.data.onboardingEmail.ok, sender: r.data.onboardingEmail.sender },
    { on: true, ok: true, sender: "the support address" });
  const text = JSON.stringify(r.data);
  for (const secret of ["SECRETVALUE", "pit-unit-token", "sb_secret_unit", WHSEC, "re_unit", "hooks.slack.com/services"]) assert.ok(!text.includes(secret), `the report shows ${secret}`);
  // A project that ran checkout v1: run the SQL again
  schema = "checkout v1";
  r = await call(req({ url: "/api/checkout?health=1" }));
  assert.equal(r.data.ready, false);
  assert.match(r.data.purchases.fix, /Run checkout\/checkout\.sql again/);
  // No Resend key: not ready, and the fix says which variable
  schema = "checkout v2";
  env({ RESEND_API_KEY: undefined });
  r = await call(req({ url: "/api/checkout?health=1" }));
  assert.equal(r.data.ready, false);
  assert.match(r.data.onboardingEmail.fix, /RESEND_API_KEY/);
  // Switched off (the founder's GoHighLevel sends it): ready without it
  env({ RESEND_API_KEY: undefined, ONBOARDING_EMAIL: "off" });
  r = await call(req({ url: "/api/checkout?health=1" }));
  assert.equal(r.data.ready, true, JSON.stringify(r.data.onboardingEmail));
  assert.equal(r.data.onboardingEmail.on, false);
});

// Every email after a checkout runs in Stripe's webhook, and when Stripe cannot reach it nothing looks wrong on the page:
// the report reads the endpoint from Stripe and says what to change (owner, 2026-12-26: rempo.io began redirecting to
// www.rempo.io, and Stripe does not follow redirects)
test("the health report reads Stripe's webhook endpoint: fine, a redirect, a missing event, disabled, none, unreadable", async () => {
  env({ VERCEL_ENV: undefined });
  const ALL = ["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.expired"];
  const base = [stripePrices, [at("proj.supabase.co", "/rest/v1/rpc/checkout_health"), () => ({ body: "checkout v2" })],
    [at("services.leadconnectorhq.com", "/contacts/"), () => ({ body: { contacts: [] } })]];
  let endpoints = [], listing = () => ({ body: { object: "list", data: endpoints } });
  const site = (u) => u.pathname === "/api/stripe-webhook";
  const answers = (u) => (u.host === "rempo.io" ? { status: 308, headers: { location: "https://www.rempo.io/api/stripe-webhook" }, body: "Redirecting..." }
    : { status: 400, body: { error: "signature check failed: no Stripe-Signature header" } });
  const health = async () => {
    stub([...base, [at("api.stripe.com", "/v1/webhook_endpoints"), (u) => listing(u)], [site, answers]]);
    return (await call(req({ url: "/api/checkout?health=1", headers: { host: "www.rempo.io" } }))).data;
  };
  // www, every event, enabled, and it answers (400 without a signature): fine
  endpoints = [{ url: "https://www.rempo.io/api/stripe-webhook", status: "enabled", enabled_events: ALL }];
  let d = await health();
  assert.equal(d.stripe.webhook.ok, true, JSON.stringify(d.stripe.webhook));
  assert.equal(d.ready, true);
  // The apex, which redirects to www: every event fails, and the fix names the address to use
  endpoints = [{ url: "https://rempo.io/api/stripe-webhook", status: "enabled", enabled_events: ALL }];
  d = await health();
  assert.equal(d.stripe.webhook.ok, false);
  assert.equal(d.stripe.webhook.redirects, true);
  assert.match(d.stripe.webhook.fix, /sends to https:\/\/rempo\.io\/api\/stripe-webhook, which redirects to https:\/\/www\.rempo\.io\. Stripe does not follow redirects/);
  assert.match(d.stripe.webhook.fix, /change its URL to https:\/\/www\.rempo\.io\/api\/stripe-webhook \(its signing secret stays the same\)/);
  assert.match(d.stripe.webhook.fix, /test mode/);
  assert.equal(d.ready, false, "no email can go out: not ready");
  // No checkout.session.expired: no reminder and no team notice for unpaid checkouts
  endpoints = [{ url: "https://www.rempo.io/api/stripe-webhook", status: "enabled", enabled_events: ALL.slice(0, 2) }];
  d = await health();
  assert.deepEqual(d.stripe.webhook.missingEvents, ["checkout.session.expired"]);
  assert.match(d.stripe.webhook.fix, /add checkout\.session\.expired \(without it, nobody hears about a checkout left unpaid/);
  assert.equal(d.ready, false);
  // Every event ("*") is fine; disabled is not
  endpoints = [{ url: "https://www.rempo.io/api/stripe-webhook", status: "enabled", enabled_events: ["*"] }];
  assert.equal((await health()).stripe.webhook.ok, true);
  endpoints = [{ url: "https://www.rempo.io/api/stripe-webhook", status: "disabled", enabled_events: ALL }];
  assert.match((await health()).stripe.webhook.fix, /is disabled/);
  // Only another site's endpoint: on Production that is a fix, on a Preview only a note
  endpoints = [{ url: "https://example.com/hooks/stripe", status: "enabled", enabled_events: ALL }];
  d = await health();
  assert.equal(d.stripe.webhook.ok, null);
  assert.match(d.stripe.webhook.note, /no webhook endpoint/);
  env({ VERCEL_ENV: "production" });
  d = await health();
  assert.equal(d.stripe.webhook.ok, false);
  assert.match(d.stripe.webhook.fix, /no endpoint sends to this site.*Add an endpoint for https:\/\/www\.rempo\.io\/api\/stripe-webhook with the events checkout\.session\.completed, checkout\.session\.async_payment_succeeded, checkout\.session\.expired/);
  env({ VERCEL_ENV: undefined });
  // A key that may not list endpoints: said, not counted against ready
  listing = () => ({ status: 403, body: { error: { message: "permission" } } });
  d = await health();
  assert.equal(d.stripe.webhook.ok, null);
  assert.match(d.stripe.webhook.check, /may not read webhook endpoints/);
  assert.equal(d.ready, true);
});

// Buyers' inboxes take mail only from a domain verified in Resend: the report says whether the sender's is, so the owner
// knows before a buyer does that no email will reach them (owner, 2026-12-19)
test("the health report says whether the onboarding email's domain is verified in Resend", async () => {
  env();
  const base = [stripePrices, [at("proj.supabase.co", "/rest/v1/rpc/checkout_health"), () => ({ body: "checkout v2" })],
    [at("services.leadconnectorhq.com", "/contacts/"), () => ({ body: { contacts: [] } })]];
  const domains = (answer) => [at("api.resend.com", "/domains"), answer];
  stub([...base, domains(() => ({ body: { data: [{ id: "d_1", name: "remposystem.com", status: "verified" }] } }))]);
  let r = await call(req({ url: "/api/checkout?health=1" }));
  assert.deepEqual({ ok: r.data.onboardingEmail.ok, domain: r.data.onboardingEmail.domain, status: r.data.onboardingEmail.domainStatus },
    { ok: true, domain: "remposystem.com", status: "verified" });
  assert.equal(r.data.ready, true);
  stub([...base, domains(() => ({ body: { data: [{ id: "d_2", name: "rempo.io", status: "verified" }] } }))]);
  r = await call(req({ url: "/api/checkout?health=1" }));
  assert.equal(r.data.onboardingEmail.ok, false, "remposystem.com is not in Resend: no buyer gets the email");
  assert.equal(r.data.onboardingEmail.domainStatus, "not-added");
  assert.match(r.data.onboardingEmail.fix, /Add remposystem\.com in Resend \(Domains\)/);
  assert.equal(r.data.ready, false);
  stub([...base, domains(() => ({ body: { data: [{ id: "d_1", name: "remposystem.com", status: "pending" }] } }))]);
  r = await call(req({ url: "/api/checkout?health=1" }));
  assert.match(r.data.onboardingEmail.fix, /remposystem\.com is "pending" in Resend, not verified/);
  // A key that may only send cannot list the domains: the report says to look in Resend, without failing
  stub([...base, domains(() => ({ status: 401, body: { name: "restricted_api_key", message: "This API key is restricted to only send emails" } }))]);
  r = await call(req({ url: "/api/checkout?health=1" }));
  assert.equal(r.data.onboardingEmail.ok, true);
  assert.match(r.data.onboardingEmail.check, /Make sure remposystem\.com shows "Verified" in Resend/);
});

/* ---------- /api/stripe-webhook ---------- */
function signedRequest(event, secret = WHSEC) {
  const raw = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return new Request("https://rempo.io/api/stripe-webhook", { method: "POST", headers: { "stripe-signature": `t=${t},v1=${sig}`, "content-type": "application/json" }, body: raw });
}
const completed = (over) => ({ id: "evt_1", type: "checkout.session.completed", livemode: false, data: { object: SESSION(over) } });
function services({ prior = { first_seen: true, handed_off_at: null, handoff_error: null, onboarding_email_at: null }, ghlFails = false, onboardingFails = false,
  session = SESSION(), paidLater = false } = {}) {
  return stub([
    [at("api.stripe.com", /\/v1\/checkout\/sessions\//), () => ({ body: session })],
    // The buyer's finished checkouts on this site (an abandoned checkout's buyer may have paid since, in another one)
    [at("api.stripe.com", "/v1/checkout/sessions"), () => ({ body: { object: "list", data: paidLater
      ? [{ id: "cs_test_c3PaidLater000001", object: "checkout.session", status: "complete", metadata: { source: "rempo.io/start" } }] : [] } })],
    [at("proj.supabase.co", "/rest/v1/rpc/record_checkout"), () => ({ body: prior })],
    [at("proj.supabase.co", "/rest/v1/rpc/record_handoff"), () => ({ status: 204 })],
    [at("proj.supabase.co", "/rest/v1/rpc/record_onboarding_email"), () => ({ status: 204 })],
    [at("services.leadconnectorhq.com", "/contacts/upsert"), () => (ghlFails ? { status: 503, body: { message: "unavailable" } } : { body: { new: true, contact: { id: "c_1", tags: [] } } })],
    [at("services.leadconnectorhq.com", /^\/contacts\/c_1\/(tags|notes)$/), () => ({ body: {} })],
    [at("api.resend.com", "/emails"), (u, c) => (onboardingFails && kindOf(c) === "onboarding"
      ? { status: 403, body: { statusCode: 403, message: "The rempo.io domain is not verified" } } : { body: { id: `em_${kindOf(c)}` } })],
    [at("hooks.slack.com", /.*/), () => ({ body: "ok" })]
  ]);
}
// The Resend calls of one kind: "purchase" (the team's notice) or "onboarding" (the buyer's email)
const kindOf = (c) => ((JSON.parse(c.body).tags || []).find((t) => t.name === "type") || {}).value;
const mails = (calls, kind) => calls.filter((c) => c.url.host === "api.resend.com" && kindOf(c) === kind);
const rpc = (calls, name) => calls.filter((c) => c.url.pathname === `/rest/v1/rpc/${name}`).map((c) => JSON.parse(c.body));

test("the webhook refuses an unsigned or wrongly signed event, and waits while it has no secret", async () => {
  env();
  const calls = services();
  assert.equal((await webhook(signedRequest(completed(), "whsec_wrong"))).status, 400);
  const bare = new Request("https://rempo.io/api/stripe-webhook", { method: "POST", body: "{}" });
  assert.equal((await webhook(bare)).status, 400);
  env({ STRIPE_WEBHOOK_SECRET: undefined });
  assert.equal((await webhook(signedRequest(completed()))).status, 503, "refused, so Stripe sends it again once the secret is set");
  assert.equal(calls.length, 0);
});

test("a paid checkout is recorded, handed to GoHighLevel with its tags and note, and announced", async () => {
  env();
  const calls = services();
  const r = await webhook(signedRequest(completed()));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).handedOff, true);
  const upsert = JSON.parse(calls.find((c) => c.url.pathname === "/contacts/upsert").body);
  assert.deepEqual({ ...upsert, source: undefined }, { locationId: "loc_unit", firstName: "Tom", email: "tom@maplestreet.com", phone: "+15125550134", companyName: "Maple Street Plumbing", source: undefined });
  const tags = calls.find((c) => c.url.pathname === "/contacts/c_1/tags" && c.method === "POST");
  assert.equal(JSON.parse(tags.body).tags[0], "rempo-paid");
  assert.ok(calls.some((c) => c.url.pathname === "/contacts/c_1/tags" && c.method === "DELETE"), "the abandoned tag is taken off");
  const note = JSON.parse(calls.find((c) => c.url.pathname === "/contacts/c_1/notes").body).body;
  assert.match(note, /Done For You, monthly, 2 Google profiles/);
  assert.match(note, /\$495/);
  const handoff = JSON.parse(calls.find((c) => c.url.pathname === "/rest/v1/rpc/record_handoff").body);
  assert.deepEqual(handoff, { p_session_id: "cs_test_a1PaidSession0001", p_contact_id: "c_1", p_error: null });
  const notices = mails(calls, "purchase");
  assert.equal(notices.length, 1, "one notice for the team");
  const email = notices[0];
  assert.match(JSON.parse(email.body).subject, /^\[TEST\] New purchase for Rempo: Maple Street Plumbing/);
  assert.equal(email.headers["idempotency-key"], "purchase-cs_test_a1PaidSession0001-ok");
  assert.match(JSON.parse(email.body).text, /Onboarding email: sent to tom@maplestreet\.com, with their setup link/);
  assert.ok(calls.some((c) => c.url.host === "hooks.slack.com"));
  assert.ok(calls.find((c) => c.url.host === "api.stripe.com").url.search.includes("expand"), "the session is read fresh, with its line items");
});

test("a paid buyer is emailed the link to their thank-you page once, from Rempo, with replies to support", async () => {
  env();
  const calls = services();
  const r = await webhook(signedRequest(completed()));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).onboardingEmail, "sent");
  const sent = mails(calls, "onboarding");
  assert.equal(sent.length, 1);
  const m = JSON.parse(sent[0].body);
  assert.deepEqual(m.to, ["tom@maplestreet.com"]);
  assert.equal(m.from, "Rempo <support@remposystem.com>", "the support address, on the domain LEAD_NOTIFY_FROM proves is verified");
  assert.equal(m.reply_to, "support@remposystem.com");
  assert.equal(sent[0].headers["idempotency-key"], "onboarding-cs_test_a1PaidSession0001");
  assert.equal(m.subject, "[TEST] You're in, Tom: book your Rempo setup call");
  // The same link Stripe sends the buyer to after paying: their own thank-you page, where the setup call is booked
  // (owner, 2026-12-19), so a buyer who never got there, or left, books from the email
  const link = /Pick a time for my setup call: (\S+)/.exec(m.text)[1];
  assert.equal(link, "https://rempo.io/start/welcome?session_id=cs_test_a1PaidSession0001");
  assert.ok(m.html.includes(`href="${link}"`), "the button opens the same link");
  assert.match(m.text, /What to have ready for the call:\n- Access to your Google Business Profile/);
  assert.match(m.text, /Your plan: Done For You, monthly, 2 Google profiles\./);
  assert.match(m.text, /four things from you, once: your job software connected, Google profile access, one team photo, and your texting details/);
  assert.match(m.text, /Test mode: no real money was charged\./);
  assert.match(m.html, /href="https:\/\/rempo\.io\/legal\/billing"/);
  assert.deepEqual(rpc(calls, "record_onboarding_email"), [{ p_session_id: "cs_test_a1PaidSession0001", p_error: null }], "remembered, so it never goes twice");
  // It is sent beside the GoHighLevel handoff, not after it: both start before either answers
  const order = calls.map((c) => (c.url.host === "api.resend.com" ? kindOf(c) : c.url.pathname));
  assert.ok(order.indexOf("onboarding") < order.indexOf("/contacts/c_1/tags"), order.join(" > "));
});

test("the onboarding email failing never fails the webhook: the team gets the reason and the link to send", async () => {
  env();
  const calls = services({ onboardingFails: true });
  const r = await webhook(signedRequest(completed()));
  assert.equal(r.status, 200, "the buyer still reached GoHighLevel, so Stripe need not retry");
  const body = await r.json();
  assert.equal(body.handedOff, true);
  assert.equal(body.onboardingEmail, "failed");
  const [rec] = rpc(calls, "record_onboarding_email");
  assert.match(rec.p_error, /HTTP 403.*domain is not verified/);
  const notice = JSON.parse(mails(calls, "purchase")[0].body);
  assert.match(notice.subject, /^\[ONBOARDING EMAIL NOT SENT\] \[TEST\] New purchase/);
  assert.match(notice.text, /Onboarding email: NOT SENT: Resend answered HTTP 403/);
  assert.match(notice.text, /Setup link: https:\/\/rempo\.io\/start\/welcome\?session_id=cs_test_a1PaidSession0001/);
  assert.equal(mails(calls, "purchase")[0].headers["idempotency-key"], "purchase-cs_test_a1PaidSession0001-ok-unsent");
  const slack = JSON.parse(calls.find((c) => c.url.host === "hooks.slack.com").body);
  assert.match(slack.text, /ONBOARDING EMAIL NOT SENT/);
});

test("no Resend key: the buyer is not emailed, and Slack says why with the link to send", async () => {
  env({ RESEND_API_KEY: undefined });
  const calls = services();
  const r = await webhook(signedRequest(completed()));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).onboardingEmail, "failed");
  assert.equal(calls.filter((c) => c.url.host === "api.resend.com").length, 0);
  assert.match(rpc(calls, "record_onboarding_email")[0].p_error, /RESEND_API_KEY/);
  const slack = JSON.stringify(JSON.parse(calls.find((c) => c.url.host === "hooks.slack.com").body).blocks);
  assert.match(slack, /NOT SENT: RESEND_API_KEY is not set/);
  assert.match(slack, /Setup link:\*? https:\/\/rempo\.io\/start\/welcome\?session_id=/);
});

test("ONBOARDING_EMAIL=off leaves the onboarding email to GoHighLevel", async () => {
  env({ ONBOARDING_EMAIL: "off" });
  const calls = services();
  const r = await webhook(signedRequest(completed()));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).onboardingEmail, "off");
  assert.equal(mails(calls, "onboarding").length, 0);
  assert.equal(rpc(calls, "record_onboarding_email").length, 0);
  assert.match(JSON.parse(mails(calls, "purchase")[0].body).text, /Onboarding email: off \(ONBOARDING_EMAIL=off\): your GoHighLevel sends it/);
});

test("a buyer from either page: the purchase says which page, in GoHighLevel and to the team", async () => {
  env();
  for (const [page, landing, label] of [["https://rempo.io/customers?utm_source=facebook", "meta-page", "the Meta ads page (/customers)"],
    ["https://rempo.io/?utm_source=google", "landing-page", "the landing page"]]) {
    const session = SESSION({ metadata: { ...SESSION().metadata, page } });
    const calls = services({ session });
    const r = await webhook(signedRequest(completed({ metadata: session.metadata })));
    assert.equal(r.status, 200);
    const tags = JSON.parse(calls.find((c) => c.url.pathname === "/contacts/c_1/tags" && c.method === "POST").body).tags;
    assert.ok(tags.includes(`rempo-from-${landing}`), tags.join(", "));
    assert.ok(JSON.parse(calls.find((c) => c.url.pathname === "/contacts/c_1/notes").body).body.includes(`Came from: ${label}`));
    assert.ok(JSON.parse(mails(calls, "purchase")[0].body).text.includes(`Came from: ${label}`));
    assert.equal(mails(calls, "onboarding").length, 1, "the same onboarding email for both pages");
    assert.equal(rpc(calls, "record_checkout")[0].payload.metadata.landing, landing, "Supabase keeps it too");
  }
  assert.equal(landingOf("https://rempo.io/customers/recent?x=1"), "meta-page");
  assert.equal(landingOf("https://rempo.io/index.html"), "landing-page");
  assert.equal(landingOf("https://rempo.io/start?canceled=1"), "");
  assert.equal(landingOf(""), "");
  assert.equal(landingOf("not a url"), "");
});

test("the same paid event twice reaches GoHighLevel once", async () => {
  env();
  const calls = services({ prior: { first_seen: false, handed_off_at: "2026-11-10T10:00:00Z", handoff_error: null } });
  const r = await webhook(signedRequest(completed()));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).duplicate, true);
  assert.ok(!calls.some((c) => c.url.host === "services.leadconnectorhq.com"));
  assert.ok(!calls.some((c) => c.url.host === "api.resend.com"));
});

test("GoHighLevel down: the webhook fails so Stripe retries, and the team hears once", async () => {
  env();
  let calls = services({ ghlFails: true });
  let r = await webhook(signedRequest(completed()));
  assert.equal(r.status, 500);
  const handoff = JSON.parse(calls.find((c) => c.url.pathname === "/rest/v1/rpc/record_handoff").body);
  assert.match(handoff.p_error, /HTTP 503/);
  const email = mails(calls, "purchase")[0];
  assert.match(JSON.parse(email.body).subject, /^\[NOT IN GOHIGHLEVEL YET\]/);
  assert.match(JSON.parse(email.body).text, /Onboarding email: sent to tom@maplestreet\.com/);
  assert.equal(mails(calls, "onboarding").length, 1, "the buyer is emailed their setup link even while GoHighLevel is down");
  // Stripe's retry, still failing: no second alert, and the buyer, already emailed, is not emailed again
  calls = services({ ghlFails: true, prior: { first_seen: false, handed_off_at: null, handoff_error: "GoHighLevel contact upsert answered HTTP 503",
    onboarding_email_at: "2026-12-01T10:00:00Z" } });
  r = await webhook(signedRequest(completed()));
  assert.equal(r.status, 500);
  assert.ok(!calls.some((c) => c.url.host === "api.resend.com"));
  assert.equal(rpc(calls, "record_onboarding_email").length, 0);
  // GoHighLevel back: the all-clear, saying the email went out earlier
  calls = services({ prior: { first_seen: false, handed_off_at: null, handoff_error: "GoHighLevel contact upsert answered HTTP 503", onboarding_email_at: "2026-12-01T10:00:00Z" } });
  r = await webhook(signedRequest(completed()));
  assert.equal(r.status, 200);
  assert.match(JSON.parse(mails(calls, "purchase")[0].body).text, /Onboarding email: sent earlier/);
  assert.equal(mails(calls, "onboarding").length, 0);
  // GoHighLevel not connected at all: the same, with the reason
  env({ GHL_TOKEN: undefined });
  calls = services();
  r = await webhook(signedRequest(completed()));
  assert.equal(r.status, 500);
  assert.match(JSON.parse(mails(calls, "purchase")[0].body).text, /GHL_TOKEN/);
});

test("an onboarding email that failed is tried again with Stripe's retry", async () => {
  env();
  // The first try: GoHighLevel down and Resend refused; the retry: Resend works, GoHighLevel still down
  const calls = services({ ghlFails: true, prior: { first_seen: false, handed_off_at: null, handoff_error: "GoHighLevel contact upsert answered HTTP 503",
    onboarding_email_at: null, onboarding_email_error: "Resend answered HTTP 500" } });
  const r = await webhook(signedRequest(completed()));
  assert.equal(r.status, 500);
  assert.equal(mails(calls, "onboarding").length, 1);
  assert.deepEqual(rpc(calls, "record_onboarding_email"), [{ p_session_id: "cs_test_a1PaidSession0001", p_error: null }]);
});

test("the onboarding email's sender: the support address on the verified domain, else LEAD_NOTIFY_FROM; ONBOARDING_EMAIL_FROM wins", () => {
  env();
  assert.deepEqual((({ ok, from, replyTo, sender }) => ({ ok, from, replyTo, sender }))(onboardingEmailConfig()),
    { ok: true, from: "Rempo <support@remposystem.com>", replyTo: "support@remposystem.com", sender: "the support address" });
  env({ LEAD_NOTIFY_FROM: "Rempo Leads <leads@mail.rempo-notices.com>" });
  assert.equal(onboardingEmailConfig().from, "Rempo <leads@mail.rempo-notices.com>", "another domain: the lead sender, which Resend is known to accept");
  env({ ONBOARDING_EMAIL_FROM: "Ali at Rempo <ali@rempo.io>" });
  assert.equal(onboardingEmailConfig().from, "Ali at Rempo <ali@rempo.io>");
  env({ ONBOARDING_EMAIL_FROM: "not an address" });
  assert.equal(onboardingEmailConfig().problem, "bad-from");
  env({ ONBOARDING_EMAIL_FROM: undefined, LEAD_NOTIFY_FROM: "onboarding@resend.dev" });
  const t = onboardingEmailConfig();
  assert.equal(t.problem, "test-sender");
  assert.equal(t.ok, false);
  assert.equal(t.canSend, true, "still tried: Resend's test sender reaches the owner's own inbox, as in a test purchase");
  env({ LEAD_NOTIFY_FROM: undefined });
  assert.equal(onboardingEmailConfig().problem, "no-from");
  env({ ONBOARDING_EMAIL: "OFF" });
  assert.deepEqual((({ on, ok, canSend }) => ({ on, ok, canSend }))(onboardingEmailConfig()), { on: false, ok: false, canSend: false });
});

test("the onboarding email: each plan's setup ask, live mode without the test banner, safe HTML, the copy rules", () => {
  const base = purchaseFrom(SESSION({ livemode: true }));
  const link = "https://rempo.io/start/welcome?session_id=cs_live_a1PaidSession0001";
  const dfy = onboardingEmail(base, { link, origin: "https://rempo.io" });
  assert.equal(dfy.subject, "You're in, Tom: book your Rempo setup call");
  assert.doesNotMatch(dfy.text, /Test mode/);
  const jump = onboardingEmail({ ...base, plan: "jumpstart", planLabel: "Google Profile Jumpstart", billing: "once", profiles: 1 }, { link });
  assert.match(jump.text, /Your plan: Google Profile Jumpstart\./);
  assert.match(jump.text, /one thing from you to begin: access to your Google profile/);
  assert.doesNotMatch(jump.text, /job software/, "the Jumpstart needs no software connection");
  assert.equal(planLine({ planLabel: "Done For You", billing: "annual", profiles: 1 }), "Done For You, yearly, 1 Google profile");
  const odd = onboardingEmail({ ...base, firstName: "<b>Tom</b>" }, { link });
  assert.ok(!odd.html.includes("<b>Tom</b>") && odd.html.includes("&lt;b&gt;Tom&lt;/b&gt;"), "what the buyer typed is escaped");
  const nameless = onboardingEmail({ ...base, firstName: "" }, { link });
  assert.equal(nameless.subject, "You're in: book your Rempo setup call");
  assert.match(nameless.text, /^Hi,/);
  for (const m of [dfy, jump]) {
    const words = `${m.subject}\n${m.text}\n${m.html.replace(/<[^>]+>/g, " ")}`;
    assert.doesNotMatch(words, /—/, "no em dashes");
    assert.doesNotMatch(words, /\binstant(ly)?\b|\bautomatic(ally)?\b|\bguarantee|more reviews|\brank(s|ing)? (higher|first)/i, "the GTM's claim rules");
  }
});

test("GET /api/checkout?session_id tells the thank-you page a payment that is still clearing (a bank debit), and live from test", async () => {
  env();
  stub([[at("api.stripe.com", "/v1/checkout/sessions/cs_test_a1PaidSession0001"), () => ({ body: SESSION({ payment_status: "unpaid" }) })]]);
  let r = await call(req({ url: "/api/checkout?session_id=cs_test_a1PaidSession0001" }));
  assert.equal(r.data.paid, false);
  assert.equal(r.data.processing, true);
  assert.equal(r.data.prefill.email, "tom@maplestreet.com", "the buyer finished checkout: the calendar's form is filled in while the payment clears");
  stub([[at("api.stripe.com", "/v1/checkout/sessions/cs_live_a1PaidSession0001"), () => ({ body: SESSION({ id: "cs_live_a1PaidSession0001", livemode: true }) })]]);
  r = await call(req({ url: "/api/checkout?session_id=cs_live_a1PaidSession0001" }));
  assert.equal(r.data.paid, true);
  assert.equal(r.data.test, false);
});

test("only this site's checkouts count; a live event on a test key is refused", async () => {
  env();
  const calls = services();
  let r = await webhook(signedRequest(completed({ metadata: { plan: "x" } })));
  assert.equal(r.status, 200);
  assert.match((await r.json()).ignored, /not a checkout from rempo\.io\/start/);
  r = await webhook(signedRequest({ id: "evt_2", type: "invoice.paid", livemode: false, data: { object: { object: "invoice" } } }));
  assert.equal(r.status, 200);
  r = await webhook(signedRequest({ ...completed(), livemode: true }));
  assert.equal(r.status, 500);
  assert.equal(calls.length, 0);
});

// The reminder's link (owner, 2026-12-19): /start?resume=cs_... opens with the buyer's own answers and details filled in
test("GET /api/checkout?resume gives an unfinished checkout's answers back, and nothing for a finished, old or foreign one", async () => {
  env();
  const now = Math.floor(Date.now() / 1000);
  const ask = () => call(req({ url: "/api/checkout?resume=cs_test_b2ExpiredSession01" }));
  const answer = (s) => stub([[at("api.stripe.com", "/v1/checkout/sessions/cs_test_b2ExpiredSession01"), () => ({ body: s })]]);
  const expired = (over = {}) => SESSION({ id: "cs_test_b2ExpiredSession01", status: "expired", payment_status: "unpaid", created: now - 3600,
    customer_details: null, customer_email: "tom@maplestreet.com", ...over });
  answer(expired());
  let r = await ask();
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { resume: { answers: { profiles: "2", software: "yes", runs: "handle" }, billing: "monthly", firstName: "Tom",
    business: "Maple Street Plumbing", phone: "5125550134", email: "tom@maplestreet.com", consentEmail: true, consentPhone: false } });
  assert.equal(r.headers["cache-control"], "no-store", "one buyer's details: never cached");
  answer(SESSION({ id: "cs_test_b2ExpiredSession01", created: now - 60 }));
  assert.deepEqual((await ask()).data, { paid: true }, "a finished checkout gives nothing back");
  answer(expired({ created: now - 31 * 86400 }));
  assert.equal((await ask()).status, 410, "older than 30 days");
  answer(expired({ metadata: { source: "someone-else" } }));
  assert.equal((await ask()).status, 404, "only this site's checkouts");
  assert.equal((await call(req({ url: "/api/checkout?resume=../../x" }))).status, 400);
});

// An unfinished checkout (owner, 2026-12-19): the team hears about every one; a buyer who ticked the email box gets one
// reminder with the link back to the page they bought on, filled in, and the abandoned tag in GoHighLevel; nobody who
// has paid since hears anything
test("an abandoned checkout: the team is told, and a buyer who agreed to email gets one reminder with the link back", async () => {
  env();
  const expired = (consent, meta = {}) => ({ id: "evt_3", type: "checkout.session.expired", livemode: false, data: { object: SESSION({ id: "cs_test_b2ExpiredSession01", status: "expired",
    payment_status: "unpaid", customer_details: null, customer_email: "tom@maplestreet.com", after_expiration: { recovery: { url: "https://buy.stripe.com/r/live_abc" } },
    metadata: { ...SESSION().metadata, consent_email: String(consent), ...meta } }) } });
  let calls = services();
  let r = await webhook(signedRequest(expired(true)));
  assert.equal(r.status, 200);
  let out = await r.json();
  assert.deepEqual({ followUp: out.followUp, reminder: out.reminder }, { followUp: true, reminder: "sent" });
  // The buyer's reminder: once, from Rempo, with the link back to /start filled in
  const [sent] = mails(calls, "reminder");
  const m = JSON.parse(sent.body);
  assert.deepEqual(m.to, ["tom@maplestreet.com"]);
  assert.equal(m.from, "Rempo <support@remposystem.com>");
  assert.equal(m.reply_to, "support@remposystem.com");
  assert.equal(sent.headers["idempotency-key"], "reminder-cs_test_b2ExpiredSession01");
  assert.equal(m.subject, "[TEST] Pick up where you left off, Tom: your Rempo signup");
  assert.match(m.text, /Finish my signup: https:\/\/rempo\.io\/start\?resume=cs_test_b2ExpiredSession01\n/);
  assert.match(m.text, /didn't finish, so nothing was charged/);
  assert.match(m.text, /Reply "stop" and we won't email you about it again/, "a way to opt out, as CAN-SPAM asks");
  assert.doesNotMatch(`${m.subject} ${m.text}`, /\binstant(ly)?\b|\bautomatic(ally)?\b|\bguarantee|—/i, "the claim rules");
  // The team's notice: the details, the reminder's fate, and the link to send by hand
  const notice = JSON.parse(mails(calls, "abandoned")[0].body);
  assert.match(notice.subject, /^\[TEST\] Checkout not finished: Maple Street Plumbing \(Done For You\)/);
  assert.match(notice.text, /Phone: 5125550134/);
  assert.match(notice.text, /Reminder email: sent to tom@maplestreet\.com, with a link to finish/);
  assert.match(notice.text, /Their checkout, filled in: https:\/\/rempo\.io\/start\?resume=cs_test_b2ExpiredSession01/);
  // GoHighLevel: the abandoned tag, and the same link in the note
  assert.deepEqual(JSON.parse(calls.find((c) => c.url.pathname === "/contacts/c_1/tags").body).tags, ["rempo-checkout-abandoned"]);
  assert.match(JSON.parse(calls.find((c) => c.url.pathname === "/contacts/c_1/notes").body).body, /https:\/\/rempo\.io\/start\?resume=cs_test_b2ExpiredSession01/);
  const list = calls.find((c) => c.url.pathname === "/v1/checkout/sessions");
  assert.equal(list.url.searchParams.get("customer_details[email]"), "tom@maplestreet.com");
  assert.equal(list.url.searchParams.get("status"), "complete");

  // No email box ticked: the team still hears, the buyer gets nothing, GoHighLevel is not told
  calls = services();
  r = await webhook(signedRequest(expired(false)));
  out = await r.json();
  assert.deepEqual({ followUp: out.followUp, reminder: out.reminder }, { followUp: false, reminder: "not-asked" });
  assert.equal(mails(calls, "reminder").length, 0);
  assert.match(JSON.parse(mails(calls, "abandoned")[0].body).text, /Reminder email: not sent: they did not tick/);
  assert.ok(!calls.some((c) => c.url.host === "services.leadconnectorhq.com"), "no consent, no follow-up");

  // Paid since, in another checkout: nobody hears anything (the purchases table knows, or Stripe does)
  for (const opts of [{ prior: { first_seen: true, handed_off_at: null, email_paid_elsewhere: true } }, { paidLater: true }]) {
    calls = services(opts);
    r = await webhook(signedRequest(expired(true)));
    assert.equal((await r.json()).why, "paid in another checkout");
    assert.equal(calls.filter((c) => c.url.host === "api.resend.com").length, 0);
    assert.ok(!calls.some((c) => c.url.host === "services.leadconnectorhq.com"));
  }

  // From the cold email page: the link goes back to its checkout
  calls = services();
  await webhook(signedRequest(expired(true, { page: "https://rempo.io/go" })));
  assert.match(JSON.parse(mails(calls, "reminder")[0].body).text, /Finish my signup: https:\/\/rempo\.io\/go\?resume=cs_test_b2ExpiredSession01#start\n/);
});


// The thank-you page's words, every one a visitor can read, against the GTM's claim rules: no
// review counts, ratings or rankings, no guarantee, no "automatic" or "instant", no job software named, no price or
// terms, no em dashes (meta/rules/copy-rules.json, through the Meta pages' linter)
test("the thank-you page's words follow the claim rules", async () => {
  const { readFileSync } = await import("node:fs");
  const { lint } = await import("../../meta/tools/copy-lint.mjs");
  const rules = JSON.parse(readFileSync(new URL("../../meta/rules/copy-rules.json", import.meta.url), "utf8"));
  const html = readFileSync(new URL("../../start/welcome/index.html", import.meta.url), "utf8");
  const text = (s) => s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, " ").trim();
  const body = html.replace(/<!--[^]*?-->/g, "").replace(/<(script|style|svg)\b[^]*?<\/\1>/g, "");
  const strings = [{ key: "welcome.h1", text: text((/<h1[^>]*>([^]*?)<\/h1>/.exec(body) || [])[1] || "") }];
  for (const m of body.matchAll(/<(p|li|h2|summary|span|a|dd|dt)\b[^>]*>([^]*?)<\/\1>/g)) {
    const t = text(m[2]);
    if (t) strings.push({ key: `welcome.${m[1]}`, text: t });
  }
  const { errors } = lint(strings, rules);
  assert.deepEqual(errors, []);
  assert.equal(strings[0].text, "You're in.");
});

// A test key opens the checkout on previews, never by itself on the production site: a test key left on Production would
// otherwise send real visitors into a test checkout, where real cards fail
test("a test key opens the checkout on a preview, but not on the production site until CHECKOUT_OPEN=true", async () => {
  env({ VERCEL_ENV: "preview" });
  stub([stripePrices]);
  assert.equal((await call(req())).data.open, true, "a preview with a test key is open, for testing");
  env({ VERCEL_ENV: "production" });
  stub([stripePrices]);
  let r = await call(req());
  assert.equal(r.data.open, false);
  assert.equal(r.data.reason, "closed");
  r = await call(post(BUYER));
  assert.equal(r.status, 503, "no session opens either");
  stub([stripePrices, [() => true, () => ({ status: 401, body: {} })]]);
  const health = await call(req({ url: "/api/checkout?health=1" }));
  assert.match(health.data.stripe.closed, /Test key on the production site: checkout stays closed/);
  env({ VERCEL_ENV: "production", CHECKOUT_OPEN: "true" });
  stub([stripePrices]);
  assert.equal((await call(req())).data.open, true, "the owner can still open it on purpose");
});
