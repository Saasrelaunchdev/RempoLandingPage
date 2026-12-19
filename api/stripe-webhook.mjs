// /api/stripe-webhook: Stripe tells the site that a checkout was paid or abandoned; the buyer gets their onboarding email
// and is handed to the founder's GoHighLevel (setup: checkout/README.md). Buyers from the landing page and from the Meta
// ads page (/customers) all buy on /start, so they all come through here.
//
//   checkout.session.completed               paid (or, for a delayed payment method, waiting: then nothing yet)
//   checkout.session.async_payment_succeeded the delayed payment came in
//       -> the purchase is recorded in Supabase; side by side, the buyer is emailed the link to their thank-you page,
//          where they book the setup call (api/_lib/checkout/onboarding.mjs), and becomes a tagged contact in
//          GoHighLevel; the team gets an email and a Slack message
//   checkout.session.expired                 unpaid after an hour, and not paid in another checkout since -> the
//                                            team is told, with the link that reopens the checkout filled in; buyers
//                                            who agreed to email get one reminder with that link (reminder.mjs) and
//                                            become a contact with the abandoned tag, for the founder's follow-up
//
// Safe to receive twice: a purchase already handed off is not handed off again, and a buyer already emailed is not
// emailed again. When GoHighLevel cannot be reached, the answer is an error, so Stripe sends the event again (for up to
// three days) and the team is told once; an onboarding email that failed is tried again with it. An onboarding email
// that fails on its own never fails the webhook: the thank-you page's setup-call calendar is the buyer's next step
// either way, and the team's notice says why the email failed and gives the link to send them.
// Written as a Web handler (POST(request)) because Stripe's signature covers the exact bytes it sent, and only the raw
// body has them. Only sessions this site opened (metadata.source) are handled; anything else is acknowledged and ignored.
import { SOURCE } from "./_lib/checkout/config.mjs";
import { stripeConfig, stripe, stripeError, verifySignature } from "./_lib/checkout/stripe.mjs";
import { ghlConfig, ghlNotConnected, handOffPurchase, handOffAbandoned } from "./_lib/checkout/ghl.mjs";
import { storeConfig, storeNotConnected, recordCheckout, recordHandoff, recordOnboardingEmail } from "./_lib/checkout/store.mjs";
import { notifyPurchase, notifyAbandoned } from "./_lib/checkout/notify.mjs";
import { resumeLink, sendReminder } from "./_lib/checkout/reminder.mjs";
import { purchaseFrom, rowFrom } from "./_lib/checkout/purchase.mjs";
import { setupPageLink, onboardingEmailConfig, onboardingEmailNotReady, sendOnboardingEmail } from "./_lib/checkout/onboarding.mjs";

const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export async function POST(request) {
  const raw = Buffer.from(await request.arrayBuffer());
  const cfg = stripeConfig();
  if (!cfg.webhookSecrets.length) {
    console.error("stripe-webhook: STRIPE_WEBHOOK_SECRET is not set, so the event is refused; Stripe will send it again");
    return json(503, { error: "not configured" });
  }
  const check = verifySignature(raw, request.headers.get("stripe-signature"), cfg.webhookSecrets);
  if (!check.ok) return json(400, { error: `signature check failed: ${check.reason}` });
  let event;
  try { event = JSON.parse(raw.toString("utf8")); } catch { return json(400, { error: "invalid JSON" }); }
  try {
    const out = await handle(event, cfg, { origin: siteOrigin(request) });
    return json(out.status || 200, out.body);
  } catch (e) {
    console.error("stripe-webhook:", event && event.type, e && e.message);
    return json(500, { error: "not handled yet; Stripe will send it again" });
  }
}

// The site's address, for the links in the onboarding email: the one Stripe called (rempo.io in production)
function siteOrigin(request) {
  try { const u = new URL(request.url); if (u.protocol === "https:") return u.origin; } catch { /* below */ }
  return "https://rempo.io";
}

// A quick look at whether the endpoint is set up (the full report: /api/checkout?health=1)
export async function GET() {
  const cfg = stripeConfig();
  return json(200, { endpoint: "stripe-webhook", signingSecret: cfg.webhookSecrets.length > 0, stripeKey: cfg.ok, mode: cfg.mode, report: "/api/checkout?health=1" });
}

export async function handle(event, cfg, { origin = "https://rempo.io" } = {}) {
  const s = event && event.data && event.data.object;
  if (!s || s.object !== "checkout.session") return { body: { received: true, ignored: event && event.type } };
  if (!s.metadata || s.metadata.source !== SOURCE) return { body: { received: true, ignored: "not a checkout from rempo.io/start" } };
  // A live event on a test key (or the reverse): the key cannot read the session. Refused, so it is not lost while the
  // keys are fixed (Stripe sends it again).
  if (cfg.mode && Boolean(event.livemode) !== (cfg.mode === "live")) {
    throw new Error(`a ${event.livemode ? "live" : "test"} event reached a deployment with a ${cfg.mode} key: check STRIPE_SECRET_KEY and the webhook endpoint`);
  }
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      return fulfil(s.id, cfg, origin);
    case "checkout.session.expired":
      return abandoned(s, cfg, origin);
    default:
      return { body: { received: true, ignored: event.type } };
  }
}

// Paid: record it; side by side, email the buyer their setup link and hand them to GoHighLevel; tell the team
async function fulfil(sessionId, cfg, origin) {
  // The session as it is now, with its line items (Stripe's advice: never trust the event alone)
  const r = await stripe(cfg, "GET", `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, { expand: ["line_items"] });
  if (r.status !== 200 || !r.data) throw new Error(`Stripe answered HTTP ${r.status} for the session: ${stripeError(r)}`);
  const p = purchaseFrom(r.data);
  if (!p.paid) return { body: { received: true, waiting: "the payment has not gone through yet" } };

  const store = storeConfig();
  let prior = null, storeProblem = null;
  if (store.ok) {
    try { prior = await recordCheckout(store, rowFrom(p)); } catch (e) { storeProblem = e.message; }
  } else storeProblem = storeNotConnected(store);
  if (prior && prior.handed_off_at) return { body: { received: true, duplicate: true } };

  const ghl = ghlConfig();
  // The buyer's own thank-you page, where the setup call is booked: the same address Stripe sent them to (owner, 2026-12-19)
  const link = setupPageLink(origin, p.sessionId);
  const [handoff, emailed] = await Promise.all([
    (async () => {
      if (!ghl.ok) return { contactId: null, error: ghlNotConnected(ghl) };
      try { return { ...(await handOffPurchase(ghl, p)), error: null }; } catch (e) { return { contactId: null, error: e.message }; }
    })(),
    onboard(p, { link, origin, before: Boolean(prior && prior.onboarding_email_at) })
  ]);
  const { contactId, error } = handoff;
  if (store.ok && !storeProblem) {
    try { await recordHandoff(store, p.sessionId, { contactId, error }); } catch (e) { storeProblem = e.message; }
    if (emailed.status === "sent" || emailed.status === "failed") {
      try { await recordOnboardingEmail(store, p.sessionId, { error: emailed.status === "failed" ? emailed.error : null }); } catch (e) { storeProblem = e.message; }
    }
  }
  // The team hears once per outcome: the handoff, or its first failure (and again when it finally works). Each notice
  // says whether the buyer's onboarding email went out, and gives the setup link to send them when it did not.
  const firstFailure = Boolean(error) && !(prior && prior.handoff_error);
  if (!error || firstFailure || storeProblem) await notifyPurchase(p, { handedOff: !error, error, storeProblem, onboardingEmail: emailed, link });
  if (error) return { status: 500, body: { error: "not in GoHighLevel yet; Stripe will send it again", onboardingEmail: emailed.status } };
  return { body: { received: true, handedOff: true, onboardingEmail: emailed.status } };
}

// The buyer's onboarding email: their setup link, once. -> { status: "sent" | "sent-before" | "off" | "failed", error? }
async function onboard(p, { link, origin, before }) {
  if (before) return { status: "sent-before" };
  const mail = onboardingEmailConfig();
  if (!mail.on) return { status: "off" };
  if (!mail.canSend) return { status: "failed", error: onboardingEmailNotReady(mail) };
  try {
    const id = await sendOnboardingEmail(mail, p, { link, origin });
    return { status: "sent", id };
  } catch (e) {
    console.error("stripe-webhook: the onboarding email was not sent:", e && e.message);
    return { status: "failed", error: String((e && e.message) || e) };
  }
}

// Paid since, in another checkout this site opened, with the same email (Stripe knows even when the purchases table does
// not): such a buyer is not reminded. Best effort: Stripe not answering counts as not paid.
async function paidSince(cfg, p) {
  if (!p.email) return false;
  try {
    const r = await stripe(cfg, "GET", "/v1/checkout/sessions", { customer_details: { email: p.email }, status: "complete", limit: 20 });
    if (r.status !== 200 || !r.data) return false;
    return (r.data.data || []).some((x) => x && x.id !== p.sessionId && x.metadata && x.metadata.source === SOURCE);
  } catch (e) {
    console.error("stripe-webhook: could not check for a later purchase:", e && e.message);
    return false;
  }
}

// Abandoned (owner, 2026-12-19): the team hears about every unfinished checkout; buyers who agreed to email get one
// reminder with the link back to their checkout and are handed to GoHighLevel with the abandoned tag. Never for someone
// who has paid since.
async function abandoned(s, cfg, origin) {
  const p = purchaseFrom(s);
  const store = storeConfig();
  let prior = null;
  if (store.ok) {
    try { prior = await recordCheckout(store, rowFrom(p)); } catch (e) { console.error("stripe-webhook: abandoned checkout not recorded:", e.message); }
  }
  if (prior && prior.handed_off_at) return { body: { received: true, duplicate: true } };
  if ((prior && prior.email_paid_elsewhere) || await paidSince(cfg, p)) return { body: { received: true, followUp: false, why: "paid in another checkout" } };
  const link = resumeLink(origin, p);
  const reminder = await sendReminder(p, { link });
  await notifyAbandoned(p, { reminder, link });
  if (!p.consentEmail || !p.email) return { body: { received: true, followUp: false, why: "did not agree to email", reminder: reminder.status } };
  const ghl = ghlConfig();
  if (!ghl.ok) return { body: { received: true, followUp: false, why: "GoHighLevel is not connected", reminder: reminder.status } };
  let out;
  try { out = await handOffAbandoned(ghl, p, link); } catch (e) {
    if (store.ok) { try { await recordHandoff(store, p.sessionId, { error: e.message }); } catch { /* reported below */ } }
    throw e;
  }
  if (store.ok) { try { await recordHandoff(store, p.sessionId, { contactId: out.contactId }); } catch (e) { console.error("stripe-webhook:", e.message); } }
  return { body: { received: true, followUp: !out.skipped, reminder: reminder.status, ...(out.skipped ? { why: out.skipped } : {}) } };
}
