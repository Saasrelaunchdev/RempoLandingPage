// The setup call booked on the thank-you page (/api/setup-call, owner 2026-12-17: pick a time and confirm, no form),
// with Stripe and GoHighLevel answered by fetch stubs, so this runs anywhere with no keys. The shapes are GoHighLevel's
// API v2: free-slots answered as on the live setup-call calendar ("Launch Call – Onboarding" then, "Setup Call - Outbound" since 2026-12-26), the appointment endpoints as documented.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import setupCall from "../../api/setup-call.mjs";
import checkout from "../../api/checkout.mjs";
import { SETTINGS } from "../../api/_lib/checkout/config.mjs";
import { timeZone, slotTime } from "../../api/_lib/checkout/setup-call.mjs";

const realFetch = globalThis.fetch;
const savedEnv = { ...process.env };
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of Object.keys(process.env)) if (!(k in savedEnv)) delete process.env[k];
  Object.assign(process.env, savedEnv);
});
let keys = 0;
function env(extra = {}) {
  Object.assign(process.env, { STRIPE_SECRET_KEY: `sk_test_setup${++keys}`, GHL_TOKEN: "pit-unit-token", GHL_LOCATION_ID: "loc_unit" }, extra);
  for (const [k, v] of Object.entries(extra)) if (v === undefined) delete process.env[k];
}
function stub(routes) {
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    const c = { url, method: init.method || "GET", body: init.body ? JSON.parse(init.body.startsWith("{") ? init.body : "{}") : null, headers: init.headers || {} };
    calls.push(c);
    for (const [match, answer] of routes) if (match(url, c)) {
      const out = await answer(url, c);
      return new Response(JSON.stringify(out.body ?? {}), { status: out.status || 200, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ error: `not stubbed: ${url}` }), { status: 599 });
  };
  return calls;
}
const at = (host, path, method) => (u, c) => u.host === host && (typeof path === "string" ? u.pathname === path : path.test(u.pathname)) && (!method || c.method === method);
function req({ method = "GET", url = "/api/setup-call", headers = {}, body } = {}) {
  return { method, url, headers: { host: "rempo.io", "x-forwarded-proto": "https", ...headers }, body };
}
async function call(handler, r) {
  const out = { statusCode: 200, headers: {}, body: "", setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b || ""; } };
  await handler(r, out);
  return { status: out.statusCode, data: out.body ? JSON.parse(out.body) : null, headers: out.headers };
}

const CAL = SETTINGS.setupCall.calendarId;
const FREE = { "2099-12-19": { slots: ["2099-12-19T13:00:00-06:00", "2099-12-19T09:00:00-06:00"] }, "2099-12-18": { slots: ["2099-12-18T08:00:00-06:00"] },
  "2020-01-02": { slots: ["2020-01-02T08:00:00-06:00"] }, traceId: "t-1" };
const SESSION = (over = {}) => ({ id: "cs_test_a1PaidSession0001", object: "checkout.session", livemode: false, status: "complete", payment_status: "paid",
  customer_details: { email: "tom@maplestreet.com" }, metadata: { source: "rempo.io/start", plan: "done-for-you", first_name: "Tom", business: "Maple Street Plumbing", phone: "5125550134" }, ...over });
const freeSlots = [at("services.leadconnectorhq.com", `/calendars/${CAL}/free-slots`), () => ({ body: FREE })];
const stripeSession = (s = SESSION()) => [at("api.stripe.com", /^\/v1\/checkout\/sessions\//), () => ({ body: s })];
const upsert = [at("services.leadconnectorhq.com", "/contacts/upsert", "POST"), () => ({ body: { contact: { id: "c_1", tags: [] } } })];
const appointments = (events = []) => [at("services.leadconnectorhq.com", "/contacts/c_1/appointments"), () => ({ body: { events } })];
const created = [at("services.leadconnectorhq.com", "/calendars/events/appointments", "POST"), (u, c) => ({ body: { id: "appt_1", calendarId: CAL, contactId: "c_1", startTime: c.body.startTime } })];
const post = (body, headers = {}) => req({ method: "POST", headers: { origin: "https://rempo.io", ...headers }, body: JSON.stringify(body) });
const BOOK = { sessionId: "cs_test_a1PaidSession0001", startTime: "2099-12-18T08:00:00-06:00" };

test("GET: the calendar's open times in the visitor's time zone, days in order, nothing past, nothing about anyone", async () => {
  env();
  const calls = stub([freeSlots]);
  const r = await call(setupCall, req({ url: "/api/setup-call?timezone=America/Chicago" }));
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { ready: true, minutes: 30, timezone: "America/Chicago", days: [
    { date: "2099-12-18", slots: ["2099-12-18T08:00:00-06:00"] },
    { date: "2099-12-19", slots: ["2099-12-19T09:00:00-06:00", "2099-12-19T13:00:00-06:00"] }] });
  const q = calls[0].url.searchParams;
  assert.equal(q.get("timezone"), "America/Chicago");
  assert.ok(Number(q.get("endDate")) - Number(q.get("startDate")) <= 31 * 86400000, "GoHighLevel answers at most 31 days at a time");
  assert.equal(calls[0].headers.version, "2021-04-15", "the calendar endpoints' API version");
  assert.equal(calls[0].headers.authorization, "Bearer pit-unit-token");
  assert.match(r.headers["cache-control"], /^public, max-age=0, s-maxage=30/, "the same for every visitor: cached briefly at the edge");
});

test("GET: a made-up time zone is refused; with GoHighLevel not connected or refusing, the page is told to use the booking page", async () => {
  env();
  stub([freeSlots]);
  assert.equal((await call(setupCall, req({ url: "/api/setup-call?timezone=Mars/Olympus" }))).status, 400);
  assert.equal((await call(setupCall, req({ url: "/api/setup-call?timezone=<script>" }))).status, 400);
  env({ GHL_TOKEN: undefined });
  assert.deepEqual((await call(setupCall, req({ url: "/api/setup-call?timezone=UTC" }))).data, { ready: false, reason: "not-connected" });
  env();
  stub([[at("services.leadconnectorhq.com", /free-slots/), () => ({ status: 401, body: { message: "The token is not authorized for this scope." } })]]);
  const r = await call(setupCall, req({ url: "/api/setup-call?timezone=UTC" }));
  assert.deepEqual(r.data, { ready: false, reason: "unavailable" });
  assert.equal(r.headers["cache-control"], "no-store");
});

test("POST: books the chosen time for this checkout's buyer, with what they gave at checkout, and answers only the time", async () => {
  env();
  const calls = stub([stripeSession(), upsert, appointments(), created]);
  const r = await call(setupCall, post(BOOK));
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { booked: true, startTime: "2099-12-18T08:00:00-06:00" });
  const contact = calls.find((c) => c.url.pathname === "/contacts/upsert").body;
  assert.deepEqual(contact, { locationId: "loc_unit", source: "rempo.io checkout", firstName: "Tom", email: "tom@maplestreet.com", phone: "+15125550134", companyName: "Maple Street Plumbing" });
  const appt = calls.find((c) => c.url.pathname === "/calendars/events/appointments");
  assert.deepEqual(appt.body, { calendarId: CAL, locationId: "loc_unit", contactId: "c_1", startTime: "2099-12-18T08:00:00-06:00",
    title: "[TEST] Setup call: Maple Street Plumbing", appointmentStatus: "confirmed", toNotify: true, ignoreFreeSlotValidation: false });
  assert.equal(appt.headers.version, "2021-04-15");
  // Booked only after the checkout was read, and only after the contact's own appointments were checked
  const order = calls.map((c) => c.url.pathname);
  assert.ok(order.indexOf("/contacts/c_1/appointments") < order.indexOf("/calendars/events/appointments"), order.join(" > "));
});

test("POST: one call per buyer: a second tap, a reload or a second tab gets the call already booked, and books nothing", async () => {
  env();
  const calls = stub([stripeSession(), upsert, created, appointments([
    { id: "old", calendarId: CAL, startTime: "2020-01-01T08:00:00-06:00", endTime: "2020-01-01T08:30:00-06:00", appointmentStatus: "confirmed" },
    { id: "cancelled", calendarId: CAL, startTime: "2099-12-01T08:00:00-06:00", endTime: "2099-12-01T08:30:00-06:00", appoinmentStatus: "cancelled" },
    { id: "other-cal", calendarId: "another", startTime: "2099-12-02T08:00:00-06:00", endTime: "2099-12-02T08:30:00-06:00" },
    { id: "appt_9", calendarId: CAL, startTime: "2099-12-19T09:00:00-06:00", endTime: "2099-12-19T09:30:00-06:00", appoinmentStatus: "confirmed" }])]);
  const r = await call(setupCall, post(BOOK));
  assert.deepEqual(r.data, { booked: true, startTime: "2099-12-19T09:00:00-06:00", already: true });
  assert.ok(!calls.some((c) => c.url.pathname === "/calendars/events/appointments"), "a second appointment was made");
});

// The calendar changed on 2026-12-26 ("Launch Call – Onboarding" to "Setup Call - Outbound"): a call a buyer booked on
// the earlier one still counts, so nobody is asked to book a second call
test("a call booked on the earlier calendar still counts: shown as booked, nothing booked again", async () => {
  env();
  const [earlier] = SETTINGS.setupCall.earlierCalendarIds;
  assert.equal(earlier, "Yo2islxRaK5uA9ip2EiI");
  assert.notEqual(CAL, earlier);
  const calls = stub([stripeSession(), upsert, created, appointments([
    { id: "appt_old_cal", calendarId: earlier, startTime: "2099-12-20T09:00:00-06:00", endTime: "2099-12-20T09:30:00-06:00", appointmentStatus: "confirmed" }])]);
  assert.deepEqual((await call(setupCall, post(BOOK))).data, { booked: true, startTime: "2099-12-20T09:00:00-06:00", already: true });
  assert.ok(!calls.some((c) => c.url.pathname === "/calendars/events/appointments"), "a second appointment was made");
});

test("POST: a time taken meanwhile is a 409; GoHighLevel failing sends the page to the booking page", async () => {
  env();
  stub([stripeSession(), upsert, appointments(), [at("services.leadconnectorhq.com", "/calendars/events/appointments", "POST"),
    () => ({ status: 400, body: { message: "The slot you have selected is no longer available." } })]]);
  assert.deepEqual((await call(setupCall, post(BOOK))).data, { error: "taken" });
  stub([stripeSession(), upsert, appointments(), [at("services.leadconnectorhq.com", "/calendars/events/appointments", "POST"), () => ({ status: 500, body: { message: "Internal" } })]]);
  const r = await call(setupCall, post(BOOK));
  assert.equal(r.status, 502);
  assert.deepEqual(r.data, { error: "unavailable", fallback: true });
  env({ GHL_TOKEN: undefined });
  assert.deepEqual((await call(setupCall, post(BOOK))).data, { error: "unavailable", fallback: true });
});

test("POST: only this site's finished checkouts book, only from this site, only a real future time", async () => {
  env();
  const calls = stub([stripeSession(SESSION({ metadata: { source: "someone-else" } })), upsert, appointments(), created]);
  assert.equal((await call(setupCall, post(BOOK))).status, 404, "another sale on the same Stripe account");
  stub([stripeSession(SESSION({ status: "open", payment_status: "unpaid" })), upsert, appointments(), created]);
  assert.deepEqual((await call(setupCall, post(BOOK))).data, { error: "not-paid" });
  stub([stripeSession(SESSION({ status: "complete", payment_status: "unpaid" })), upsert, appointments(), created]);
  assert.equal((await call(setupCall, post(BOOK))).status, 200, "a bank payment still clearing may book its call");
  assert.equal((await call(setupCall, post(BOOK, { origin: "https://evil.example" }))).status, 403);
  assert.equal((await call(setupCall, post({ ...BOOK, sessionId: "../../x" }))).status, 400);
  assert.equal((await call(setupCall, post({ ...BOOK, startTime: "tomorrow at 9" }))).status, 400);
  assert.deepEqual((await call(setupCall, post({ ...BOOK, startTime: "2020-01-02T08:00:00-06:00" }))).data, { error: "taken" }, "a time already past");
  assert.equal(calls.filter((c) => c.url.pathname === "/calendars/events/appointments").length, 0);
});

test("the setup call's helpers: time zones and appointment times are checked", () => {
  assert.equal(timeZone("America/Argentina/Buenos_Aires"), "America/Argentina/Buenos_Aires");
  assert.equal(timeZone("UTC"), "UTC");
  for (const bad of ["", "Not/AZone", "../etc", "America/Chicago?x=1", 42]) assert.equal(timeZone(bad), null, String(bad));
  assert.equal(slotTime("2099-12-18T08:00:00-06:00"), "2099-12-18T08:00:00-06:00");
  assert.equal(slotTime("2099-12-18T14:00:00.000Z"), "2099-12-18T14:00:00.000Z");
  for (const bad of ["2099-12-18", "2099-12-18 08:00", "2099-13-45T99:00:00Z", null]) assert.equal(slotTime(bad), null, String(bad));
});

test("the health report says whether the token reaches the setup call's calendar, and what to fix", async () => {
  env();
  stub([[at("services.leadconnectorhq.com", /free-slots/), () => ({ status: 403, body: { message: "The token is not authorized for this scope." } })], [() => true, () => ({ status: 401, body: {} })]]);
  const r = await call(checkout, req({ url: "/api/checkout?health=1" }));
  assert.equal(r.data.setupCall.ok, false);
  assert.equal(r.data.setupCall.calendarId, CAL);
  assert.match(r.data.setupCall.fix, /calendar access \(View Calendars, View Calendar Events, Edit Calendar Events\)/);
  stub([freeSlots, [() => true, () => ({ status: 401, body: {} })]]);
  const ok = await call(checkout, req({ url: "/api/checkout?health=1" }));
  assert.deepEqual(ok.data.setupCall, { ok: true, calendarId: CAL, daysWithOpenTimes: 2 });
});

// A buyer back from the onboarding email (it links to their thank-you page: owner, 2026-12-19), or in a second tab, sees
// the call they booked instead of the picker. The answer holds the time only, and is never cached.
test("GET ?session: the call this checkout's buyer already booked, or none; only for this site's finished checkouts", async () => {
  env();
  const future = { id: "appt_9", calendarId: CAL, startTime: "2099-12-18T08:00:00-06:00", endTime: "2099-12-18T08:30:00-06:00", appointmentStatus: "confirmed" };
  const ask = () => call(setupCall, req({ url: "/api/setup-call?session=cs_test_a1PaidSession0001" }));
  stub([stripeSession(), upsert, appointments([future])]);
  let r = await ask();
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { booked: { startTime: "2099-12-18T08:00:00-06:00" } }, "the time and nothing about the buyer");
  assert.equal(r.headers["cache-control"], "no-store", "it belongs to one buyer: never cached");
  stub([stripeSession(), upsert, appointments([{ ...future, calendarId: "another-calendar" }])]);
  assert.deepEqual((await ask()).data, { booked: null }, "only a call on the setup calendar counts");
  // Nothing to show is { booked: null }, never an error the browser would report: an unfinished checkout, another site's
  stub([stripeSession(SESSION({ status: "open" })), upsert, appointments([future])]);
  assert.deepEqual((await ask()).data, { booked: null }, "an unfinished checkout shows nothing");
  stub([stripeSession(SESSION({ metadata: { source: "someone-else" } })), upsert, appointments([future])]);
  assert.deepEqual((await ask()).data, { booked: null }, "only this site's checkouts");
  env({ GHL_TOKEN: undefined });
  assert.deepEqual((await ask()).data, { booked: null, unknown: true }, "GoHighLevel not connected");
  env();
  assert.equal((await call(setupCall, req({ url: "/api/setup-call?session=../../x" }))).status, 400);
  // GoHighLevel down: the page shows the picker, as before
  stub([stripeSession(), [at("services.leadconnectorhq.com", "/contacts/upsert", "POST"), () => ({ status: 503, body: { message: "down" } })]]);
  assert.deepEqual((await ask()).data, { booked: null, unknown: true });
});
