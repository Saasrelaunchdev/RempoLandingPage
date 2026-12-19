// /api/setup-call: the setup call, booked on the thank-you page (/start/welcome) with no form (owner, 2026-12-17).
//
//   GET ?timezone=America/Chicago   the open times of the founder's "Launch Call – Onboarding" calendar in GoHighLevel,
//                                   in the visitor's time zone: { ready: true, minutes, timezone, days: [{ date, slots }] }.
//                                   { ready: false } when GoHighLevel cannot be asked (the page then shows GoHighLevel's
//                                   own booking page instead). Nothing about anyone: the same for every visitor.
//   GET ?session=cs_...             the call already booked for this checkout's buyer, if any: { booked: { startTime } }
//                                   or { booked: null }. The thank-you page asks when it opens, so a buyer who comes
//                                   back from the onboarding email (or a second tab) sees their call instead of the
//                                   picker (owner, 2026-12-19). Only the time, never anything else about the buyer.
//   POST { sessionId, startTime }   books that time for the buyer of this checkout: the Stripe session must be this
//                                   site's and finished (paid, or a bank payment clearing). The buyer is the GoHighLevel
//                                   contact the webhook hands off (matched by email or phone; made now if the webhook has
//                                   not run yet). One call per buyer: one already booked on this calendar is answered,
//                                   not booked again. -> { booked: true, startTime } | 409 { error: "taken" } |
//                                   5xx { fallback: true } (the page then shows GoHighLevel's booking page)
//
// The answers hold no detail of the buyer, only the time booked. Settings: GHL_TOKEN (with calendar access, see
// api/_lib/checkout/setup-call.mjs) and GHL_LOCATION_ID, as for the handoff; STRIPE_SECRET_KEY, as for the checkout.
import { send, readJson } from "./_lib/lead-store.mjs";
import { SETTINGS, SOURCE } from "./_lib/checkout/config.mjs";
import { stripeConfig, stripe, stripeError } from "./_lib/checkout/stripe.mjs";
import { ghlConfig, upsertContact } from "./_lib/checkout/ghl.mjs";
import { openTimes, bookedCall, bookCall, timeZone, slotTime } from "./_lib/checkout/setup-call.mjs";

const TIMES_CACHE = "public, max-age=0, s-maxage=30, stale-while-revalidate=60";
const host = (req) => String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
// Only the site's own pages may book (a browser always sends Origin with a POST)
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin || !host(req)) return true;
  try { return new URL(origin).host === host(req); } catch { return false; }
}
const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export default async function handler(req, res) {
  if (req.method === "GET" || req.method === "HEAD") return times(req, res);
  if (req.method === "POST") return book(req, res);
  res.setHeader("allow", "GET, POST");
  return send(res, 405, { error: "method not allowed" });
}

/* ---------- GET: the open times ---------- */
async function times(req, res) {
  const q = new URL(req.url || "/", "http://local").searchParams;
  if (q.has("session")) return booking(res, str(q.get("session"), 220));
  const timezone = timeZone(q.get("timezone") || "");
  if (!timezone) return send(res, 400, { error: "timezone: an IANA time zone, like America/Chicago" });
  const ghl = ghlConfig();
  if (!ghl.ok) return send(res, 200, { ready: false, reason: "not-connected" });
  try {
    const days = await openTimes(ghl, { timezone });
    return send(res, 200, { ready: true, minutes: SETTINGS.setupCall.minutes, timezone, days }, TIMES_CACHE);
  } catch (e) {
    console.error("setup call: the open times could not be read:", e && e.message);
    return send(res, 200, { ready: false, reason: "unavailable" });
  }
}

/* ---------- The buyer of a finished checkout this site opened ---------- */
// -> { ghl, s, buyer } or { status, error, fallback }
async function paidBuyer(sessionId) {
  const ghl = ghlConfig(), cfg = stripeConfig();
  if (!ghl.ok || !cfg.ok) return { status: 503, error: "unavailable", fallback: true };
  let r;
  try { r = await stripe(cfg, "GET", `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`); } catch (e) {
    console.error("setup call: Stripe did not answer:", e && e.message);
    return { status: 502, error: "unavailable", fallback: true };
  }
  if (r.status === 404) return { status: 404, error: "not found" };
  if (r.status !== 200 || !r.data) {
    console.error("setup call: the checkout could not be read:", r.status, stripeError(r));
    return { status: 502, error: "unavailable", fallback: true };
  }
  const s = r.data, m = s.metadata || {};
  if (m.source !== SOURCE) return { status: 404, error: "not found" };
  if (s.status !== "complete") return { status: 403, error: "not-paid" };
  const buyer = { firstName: str(m.first_name, 100), email: str((s.customer_details && s.customer_details.email) || s.customer_email, 254),
    phone: str(m.phone, 40), business: str(m.business, 200) };
  return { ghl, s, buyer };
}

/* ---------- GET ?session=: the call this buyer already booked ---------- */
// Anything but a booked call is { booked: null }: a checkout not finished, another site's, or GoHighLevel not reachable
// all leave the page showing the picker (or its fallback) as before, with nothing for the browser to report as an error
async function booking(res, sessionId) {
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(sessionId)) return send(res, 400, { error: "invalid request" });
  const found = await paidBuyer(sessionId);
  if (found.error) return send(res, 200, { booked: null, ...(found.fallback ? { unknown: true } : {}) });
  try {
    // The contact the webhook hands off (made now if the webhook has not run yet, as booking would)
    const contact = await upsertContact(found.ghl, found.buyer);
    const call = await bookedCall(found.ghl, contact.id);
    return send(res, 200, { booked: call ? { startTime: call.startTime } : null });
  } catch (e) {
    console.error("setup call: the booking could not be looked up:", e && e.message);
    return send(res, 200, { booked: null, unknown: true });
  }
}

/* ---------- POST: book a time for this checkout's buyer ---------- */
async function book(req, res) {
  if (!sameOrigin(req)) return send(res, 403, { error: "forbidden" });
  let body;
  try { body = await readJson(req); } catch (e) { return send(res, e.status || 400, { error: "invalid request" }); }
  const sessionId = str(body && body.sessionId, 220), startTime = slotTime(body && body.startTime);
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(sessionId) || !startTime) return send(res, 400, { error: "invalid request" });
  if (Date.parse(startTime) <= Date.now()) return send(res, 409, { error: "taken" });

  const found = await paidBuyer(sessionId);
  if (found.error) return send(res, found.status, { error: found.error, ...(found.fallback ? { fallback: true } : {}) });
  const { ghl, s, buyer } = found;
  try {
    const contact = await upsertContact(ghl, buyer);
    const already = await bookedCall(ghl, contact.id);
    if (already) return send(res, 200, { booked: true, startTime: already.startTime, already: true });
    const title = `${s.livemode ? "" : "[TEST] "}Launch call: ${buyer.business || buyer.firstName || buyer.email}`.slice(0, 200);
    const done = await bookCall(ghl, { contactId: contact.id, startTime, title });
    return send(res, 200, { booked: true, startTime: done.startTime });
  } catch (e) {
    if (e && e.taken) return send(res, 409, { error: "taken" });
    console.error("setup call: not booked:", e && e.message);
    return send(res, 502, { error: "unavailable", fallback: true });
  }
}
