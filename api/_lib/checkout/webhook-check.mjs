// Is Stripe's webhook set up to reach this site? Read from Stripe itself, for /api/checkout?health=1 (owner, 2026-12-26).
//
// Every email after a checkout (the buyer's onboarding email, the reminder after an unpaid checkout, the team's notices)
// and the GoHighLevel handoff run in the Stripe webhook (api/stripe-webhook.mjs). When Stripe's endpoint points at an
// address that redirects (rempo.io now redirects to www.rempo.io), or lacks an event, or is disabled, the page itself
// still works (it reads the checkout from Stripe), so nothing looks wrong: the emails simply never go. Stripe does not
// follow redirects: it counts a 3xx answer as a failed delivery. So the report lists the endpoints Stripe has for this
// key's mode (test or live: each has its own), finds the one for /api/stripe-webhook, and says exactly what to change.
import { stripe } from "./stripe.mjs";

export const WEBHOOK_PATH = "/api/stripe-webhook";
// The events the webhook acts on: paid, paid later (bank payments), and left unpaid until Stripe closed it
export const WEBHOOK_EVENTS = ["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.expired"];

const where = (cfg) => `In Stripe (${cfg.mode === "live" ? "live mode" : "test mode: the sandbox whose key is in Vercel"}), Developers > Webhooks`;
const pathOf = (url) => { try { return new URL(url).pathname.replace(/\/+$/, ""); } catch { return ""; } };
const hostOf = (url) => { try { return new URL(url).host; } catch { return ""; } };

// How an address answers a POST with no signature, without following redirects: the webhook itself says 400
async function answerOf(url, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method: "POST", redirect: "manual", headers: { "content-type": "application/json" }, body: "{}", signal: ctrl.signal });
    return { status: r.status, location: r.headers.get("location") || "" };
  } catch (e) {
    return { status: 0, error: String(e && e.message) };
  } finally {
    clearTimeout(timer);
  }
}
const isRedirect = (a) => a.status >= 300 && a.status < 400;
const redirectFix = (cfg, url, a, want) => {
  let to = "";
  try { to = new URL(a.location, url).origin; } catch { /* unnamed */ }
  return `${where(cfg)}: the endpoint sends to ${url}, which redirects to ${to || "another address"}. Stripe does not follow redirects, `
    + `so every event fails and no email goes out after a checkout. Edit the endpoint and change its URL to ${want} (its signing secret stays the same)`;
};

// -> { ok: true | false | null, sendsTo?, missingEvents?, fix?, check?, note? }. ok null: could not tell (not counted
// against "ready"). production: false on a Preview deployment, where Stripe is not expected to send.
export async function webhookCheck(cfg, origin, { production = true, timeoutMs = 5000 } = {}) {
  const want = `${origin}${WEBHOOK_PATH}`;
  const events = WEBHOOK_EVENTS.join(", ");
  let r;
  try { r = await stripe(cfg, "GET", "/v1/webhook_endpoints", { limit: 100 }, { timeoutMs: 8000 }); } catch (e) {
    return { ok: null, check: `Stripe did not list its webhook endpoints (${String(e && e.message).slice(0, 120)}). ${where(cfg)}: make sure one sends to ${want}` };
  }
  if (r.status === 401 || r.status === 403) return { ok: null, check: `This Stripe key may not read webhook endpoints. ${where(cfg)}: make sure one sends to ${want} with ${events}` };
  if (r.status !== 200 || !r.data || !Array.isArray(r.data.data)) return { ok: null, check: `Stripe did not list its webhook endpoints (HTTP ${r.status}). ${where(cfg)}: make sure one sends to ${want}` };

  const ours = r.data.data.filter((e) => e && typeof e.url === "string" && pathOf(e.url) === WEBHOOK_PATH);
  const out = { ok: false, sendsTo: ours.map((e) => e.url) };
  if (!ours.length) {
    if (!production) return { ok: null, sendsTo: [], note: "Stripe has no webhook endpoint for /api/stripe-webhook in this mode" };
    out.fix = `${where(cfg)}: no endpoint sends to this site, so no email goes out after a checkout. Add an endpoint for ${want} with the events ${events}, then put its signing secret in STRIPE_WEBHOOK_SECRET in Vercel and redeploy`;
    return out;
  }
  const here = ours.filter((e) => hostOf(e.url) === hostOf(origin));
  const best = here.find((e) => e.status === "enabled") || here[0];
  if (!best) {
    // Stripe sends somewhere else: say so plainly when that address redirects here (the apex and www)
    for (const e of ours) {
      const a = await answerOf(e.url, timeoutMs);
      if (isRedirect(a)) { out.redirects = true; out.fix = redirectFix(cfg, e.url, a, want); return out; }
    }
    if (!production) return { ok: null, sendsTo: out.sendsTo, note: `Stripe sends to ${out.sendsTo.join(", ")}, not to this deployment` };
    out.fix = `${where(cfg)}: the endpoint sends to ${out.sendsTo.join(", ")}, not to this site. Edit it and change its URL to ${want}`;
    return out;
  }
  const a = await answerOf(best.url, timeoutMs);
  if (isRedirect(a)) { out.redirects = true; out.fix = redirectFix(cfg, best.url, a, want); return out; }
  const on = Array.isArray(best.enabled_events) ? best.enabled_events : [];
  const missing = on.includes("*") ? [] : WEBHOOK_EVENTS.filter((x) => !on.includes(x));
  if (missing.length) out.missingEvents = missing;
  if (best.status !== "enabled") out.fix = `${where(cfg)}: the endpoint for ${best.url} is disabled, so no email goes out after a checkout. Enable it`;
  else if (missing.length) {
    out.fix = `${where(cfg)}: edit the endpoint for ${best.url} and add ${missing.join(", ")}`
      + (missing.includes("checkout.session.expired") ? " (without it, nobody hears about a checkout left unpaid: no reminder, no team notice)" : "");
  } else out.ok = true;
  return out;
}
