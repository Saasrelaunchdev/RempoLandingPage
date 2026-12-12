// The buyer's next step once they have paid: the founder's onboarding link (ONBOARDING_URL, a GoHighLevel form or
// booking page), filled in with the buyer's details. The Stripe webhook emails it to the buyer through Resend, once per
// purchase. (The thank-you page, /start/welcome, showed it too until 2026-12-12; at the owner's request it now books the
// setup call, with Sam's welcome video.) It is the same for a buyer from the landing page and one from the Meta ads
// page: both buy on /start.
//
// Settings, Vercel environment variables:
//   ONBOARDING_URL         the founder's onboarding link (https://...)
//   RESEND_API_KEY         the Resend key the lead forms already use
//   LEAD_NOTIFY_FROM       the lead forms' sender, on the domain verified in Resend. The onboarding email goes out as
//                          "Rempo" from the support address (SETTINGS.supportEmail) when it is on that same domain,
//                          otherwise from this address. Replies go to the support address.
//   ONBOARDING_EMAIL_FROM  optional: another sender on the verified domain, like Rempo <hello@rempo.io>
//   ONBOARDING_EMAIL       optional: off, when the founder's GoHighLevel sends the onboarding email instead
import { PLANS, SETTINGS } from "./config.mjs";
import { EMAIL } from "../lead-fields.mjs";

const env = (n) => (process.env[n] ? String(process.env[n]).trim() : "");

// The onboarding link with the buyer's details added (SETTINGS.onboardingPrefill), so the form opens filled in.
// Parameters the founder put in the link are kept. -> the link, or null without a valid ONBOARDING_URL
export function onboardingLink(details) {
  const base = env("ONBOARDING_URL");
  if (!/^https:\/\/[^\s]+$/i.test(base)) return null;
  try {
    const u = new URL(base);
    for (const [param, key] of Object.entries(SETTINGS.onboardingPrefill)) {
      const v = details[key];
      if (v && !u.searchParams.has(param)) u.searchParams.set(param, v);
    }
    return u.toString();
  } catch {
    return null;
  }
}

/* ---------- The email's settings ---------- */
const addressOf = (from) => {
  const m = /<\s*([^<>\s]+)\s*>\s*$/.exec(String(from || ""));
  const a = (m ? m[1] : String(from || "")).trim();
  return EMAIL.test(a) ? a : "";
};
const domainOf = (address) => address.slice(address.lastIndexOf("@") + 1).toLowerCase();

// -> { on, ok, canSend, problem, key, from, replyTo, sender }. on: false only with ONBOARDING_EMAIL=off. ok: ready to
// email any buyer. canSend: worth trying (Resend's test sender reaches only the owner's own inbox, so a test purchase
// made with that address still gets it).
export function onboardingEmailConfig() {
  const key = env("RESEND_API_KEY");
  const on = !/^(0|off|false|no)$/i.test(env("ONBOARDING_EMAIL"));
  const custom = env("ONBOARDING_EMAIL_FROM"), lead = addressOf(env("LEAD_NOTIFY_FROM")), support = addressOf(SETTINGS.supportEmail);
  let from = "", sender = "";
  if (custom) { from = custom; sender = "ONBOARDING_EMAIL_FROM"; }
  else if (lead) {
    const same = Boolean(support) && domainOf(support) === domainOf(lead);
    from = `Rempo <${same ? support : lead}>`;
    sender = same ? "the support address" : "LEAD_NOTIFY_FROM";
  }
  const address = addressOf(from);
  const problem = !key ? "no-key" : !address ? (custom ? "bad-from" : "no-from") : /@resend\.dev$/i.test(address) ? "test-sender" : null;
  return { on, ok: on && !problem, canSend: on && Boolean(key && address), problem, key, from, replyTo: support || null, sender };
}

// Why the email is not ready to reach every buyer, in words the owner can act on (the team notice, the health report)
export function onboardingEmailNotReady(cfg) {
  if (!cfg.on) return "switched off with ONBOARDING_EMAIL=off: the founder's GoHighLevel sends it";
  switch (cfg.problem) {
    case "no-key": return "RESEND_API_KEY is not set in Vercel (the Resend key the lead forms use)";
    case "no-from": return "LEAD_NOTIFY_FROM is not set in Vercel: an address on your domain verified in Resend, like Rempo Leads <leads@rempo.io>";
    case "bad-from": return "ONBOARDING_EMAIL_FROM is not an email address like Rempo <hello@rempo.io>";
    case "test-sender": return "the sender is Resend's test address (resend.dev), which delivers only to your own inbox: verify your domain in Resend and send from it";
    default: return "";
  }
}

/* ---------- The email ---------- */
const html = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// "Done For You, monthly, 2 Google profiles"; "7-Day Google Profile Jumpstart"
export function planLine(p) {
  const recurring = p.billing === "monthly" || p.billing === "annual";
  return [p.planLabel, recurring && (p.billing === "annual" ? "yearly" : "monthly"),
    recurring && `${p.profiles} Google profile${p.profiles > 1 ? "s" : ""}`].filter(Boolean).join(", ");
}

// What the onboarding asks of the buyer; the plan's own line when it has one
export function setupAsk(p) {
  return (PLANS[p.plan] && PLANS[p.plan].setupAsk) || PLANS["done-for-you"].setupAsk;
}

// -> { subject, text, html }. origin: the site's address, for the billing policy link.
export function onboardingEmail(p, { link, origin = "https://rempo.io", support = SETTINGS.supportEmail } = {}) {
  const hello = p.firstName ? `Hi ${p.firstName},` : "Hi,";
  const subject = `${p.livemode ? "" : "[TEST] "}You're in${p.firstName ? `, ${p.firstName}` : ""}: start your Rempo setup`.slice(0, 160);
  const test = p.livemode ? "" : "Test mode: no real money was charged.";
  const thanks = `Thanks for choosing Rempo. Your plan: ${planLine(p)}. Your receipt comes from Stripe in a separate email.`;
  const next = `${setupAsk(p)} It starts here, with your details filled in:`;
  const billing = `${origin}/legal/billing`;
  const help = `Questions? Reply to this email, or write to ${support}.`;
  const manage = "To manage or cancel your plan, see our billing and cancellation policy:";
  const text = [test, hello, thanks, `Your next step: setup. ${next}`, `Start my setup: ${link}`, help, `${manage} ${billing}`, "Rempo"]
    .filter(Boolean).join("\n\n");
  const link_ = (href, label) => `<a href="${html(href)}" style="color:#0057b3">${html(label)}</a>`;
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${html(subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:#f3f6fa;font-family:Arial,Helvetica,sans-serif;color:#040f22">
<div style="display:none;max-height:0;overflow:hidden">Your next step: setup, with your details filled in.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #eaeff6">
<tr><td style="padding:28px 28px 8px;font-size:20px;font-weight:bold;color:#1a5cf0">Rempo</td></tr>
<tr><td style="padding:8px 28px 28px;font-size:16px;line-height:1.55">
${test ? `<p style="margin:0 0 16px;padding:10px 12px;background:#fff4e5;border-radius:6px;color:#8a4b00;font-size:14px;font-weight:bold">${html(test)}</p>` : ""}
<p style="margin:0 0 16px">${html(hello)}</p>
<p style="margin:0 0 16px">${html(thanks)}</p>
<h1 style="margin:24px 0 8px;font-size:20px;line-height:1.3">Your next step: setup</h1>
<p style="margin:0 0 20px">${html(next)}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:10px;background:#1a5cf0">
<a href="${html(link)}" style="display:inline-block;padding:14px 24px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:10px">Start my setup</a>
</td></tr></table>
<p style="margin:16px 0 0;font-size:13px;color:#4a5568">Or open this link: <a href="${html(link)}" style="color:#0057b3;word-break:break-all">${html(link)}</a></p>
<p style="margin:28px 0 0;font-size:14px;color:#4a5568">Questions? Reply to this email, or write to ${link_(`mailto:${support}`, support)}.</p>
<p style="margin:8px 0 0;font-size:14px;color:#4a5568">To manage or cancel your plan, see our ${link_(billing, "billing and cancellation policy")}.</p>
</td></tr></table></body></html>`;
  return { subject, text, html: page };
}

// Sends it. Resend keeps the idempotency key for 24 hours, so a webhook Stripe sends twice emails once; the purchases
// record (onboarding_email_at) covers the days after. -> Resend's id for the email, or throws with the reason
export async function sendOnboardingEmail(cfg, p, { link, origin, timeoutMs = 6000 } = {}) {
  if (!cfg.canSend) throw new Error(onboardingEmailNotReady(cfg) || "the onboarding email cannot be sent");
  if (!p.email || !EMAIL.test(p.email)) throw new Error("the buyer gave no usable email address");
  if (!link) throw new Error("ONBOARDING_URL is not set in Vercel, so there is no setup link to send");
  const msg = onboardingEmail(p, { link, origin });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json", "idempotency-key": `onboarding-${p.sessionId}` },
      body: JSON.stringify({ from: cfg.from, to: [p.email], subject: msg.subject, text: msg.text, html: msg.html,
        ...(cfg.replyTo ? { reply_to: cfg.replyTo } : {}), tags: [{ name: "type", value: "onboarding" }] }),
      signal: ctrl.signal
    });
    const t = await r.text();
    if (!r.ok) {
      let said = t;
      try { const d = JSON.parse(t); said = d.message || d.error || t; } catch { /* plain text */ }
      const hint = r.status === 401 || r.status === 403 ? " (check RESEND_API_KEY, and that the sender's domain is verified in Resend)" : "";
      throw new Error(`Resend answered HTTP ${r.status}${hint}: ${String(said).slice(0, 200)}`);
    }
    try { return JSON.parse(t).id || null; } catch { return null; }
  } catch (e) {
    if (e && e.name === "AbortError") throw new Error("Resend did not answer in time");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
