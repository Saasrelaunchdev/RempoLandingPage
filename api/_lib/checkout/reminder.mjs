// The checkout reminder (owner, 2026-12-19): a buyer who starts a checkout and leaves it unpaid gets one email when Stripe
// expires the session (SETTINGS.sessionMinutes, an hour), with a link back to the page they bought on, their answers and
// details filled in, one tap from Stripe's checkout. The link is the site's own (/start or /go with ?resume=), not
// Stripe's recovery link, so a purchase finished from it is opened by /api/checkout like any other and carries the
// order's details to the webhook and GoHighLevel.
//
// Only for buyers who ticked "Rempo may email me about my order and Rempo's service", and never for one who has paid
// since. Sent through Resend from the onboarding email's sender (onboarding.mjs), replies to the support address. The
// team hears about every unfinished checkout either way (notify.mjs, notifyAbandoned).
import { SETTINGS } from "./config.mjs";
import { onboardingEmailConfig, onboardingEmailNotReady, planLine } from "./onboarding.mjs";
import { EMAIL } from "../lead-fields.mjs";
import { buyPath } from "./purchase.mjs";

const html = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// The page the buyer bought on, with this checkout to pick up again: /start?resume=cs_... or /go?resume=cs_...#start
export function resumeLink(origin, p) {
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(String(p.sessionId || ""))) return null;
  const base = /^https:\/\/[^/\s]+$/.test(String(origin || "")) ? origin : "https://rempo.io";
  const path = buyPath(p.landing);
  return `${base}${path}?resume=${encodeURIComponent(p.sessionId)}${path === "/start" ? "" : "#start"}`;
}

// -> { subject, text, html }
export function reminderEmail(p, { link, support = SETTINGS.supportEmail, address = SETTINGS.postalAddress, company = SETTINGS.legalName || "Rempo" } = {}) {
  const hello = p.firstName ? `Hi ${p.firstName},` : "Hi,";
  const subject = `${p.livemode ? "" : "[TEST] "}Pick up where you left off${p.firstName ? `, ${p.firstName}` : ""}: your Rempo signup`.slice(0, 160);
  const test = p.livemode ? "" : "Test mode: this checkout used Stripe's test keys.";
  const left = "You started signing up for Rempo and didn't finish, so nothing was charged.";
  const saved = `Your answers are saved. Your plan: ${planLine(p)}. One tap takes you back to secure payment with Stripe.`;
  const talk = "Rather talk it through first? Reply to this email and we'll set up a quick call.";
  const why = "You're getting this one email because you asked Rempo to email you about your order. Reply \"stop\" and we won't email you about it again.";
  const sign = address ? `${company}, ${address}` : `${company}, rempo.io`;
  const text = `${[test, hello, left, saved, `Finish my signup: ${link}`, talk, `Questions? Reply to this email, or write to ${support}.`, "Rempo"]
    .filter(Boolean).join("\n\n")}\n\n--\n${why}\n${sign}`;
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${html(subject)}</title></head>
<body style="margin:0;padding:24px 12px;background:#f3f6fa;font-family:Arial,Helvetica,sans-serif;color:#040f22">
<div style="display:none;max-height:0;overflow:hidden">Your answers are saved. Nothing was charged.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #eaeff6">
<tr><td style="padding:28px 28px 8px;font-size:20px;font-weight:bold;color:#1a5cf0">Rempo</td></tr>
<tr><td style="padding:8px 28px 28px;font-size:16px;line-height:1.55">
${test ? `<p style="margin:0 0 16px;padding:10px 12px;background:#fff4e5;border-radius:6px;color:#8a4b00;font-size:14px;font-weight:bold">${html(test)}</p>` : ""}
<p style="margin:0 0 16px">${html(hello)}</p>
<p style="margin:0 0 16px">${html(left)}</p>
<p style="margin:0 0 20px">${html(saved)}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:10px;background:#1a5cf0">
<a href="${html(link)}" style="display:inline-block;padding:14px 24px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:10px">Finish my signup</a>
</td></tr></table>
<p style="margin:16px 0 0;font-size:13px;color:#4a5568">Or open this link: <a href="${html(link)}" style="color:#0057b3;word-break:break-all">${html(link)}</a></p>
<p style="margin:24px 0 0">${html(talk)}</p>
<p style="margin:16px 0 0;font-size:14px;color:#4a5568">Questions? Reply to this email, or write to <a href="mailto:${html(support)}" style="color:#0057b3">${html(support)}</a>.</p>
<p style="margin:28px 0 0;font-size:12px;line-height:1.5;color:#6b7686">${html(why)}<br>${html(sign)}</p>
</td></tr></table></body></html>`;
  return { subject, text, html: page };
}

// Sends it, once per checkout (Resend keeps the idempotency key for 24 hours). -> { status: "sent" | "not-asked" | "off" |
// "failed", id?, error? }. not-asked: the buyer did not tick the email box; off: ONBOARDING_EMAIL=off, the founder's
// GoHighLevel sends the buyer's emails (its abandoned tag starts them)
export async function sendReminder(p, { link, timeoutMs = 6000 } = {}) {
  if (!p.consentEmail || !p.email || !EMAIL.test(p.email)) return { status: "not-asked" };
  const cfg = onboardingEmailConfig();
  if (!cfg.on) return { status: "off" };
  if (!cfg.canSend) return { status: "failed", error: onboardingEmailNotReady(cfg) };
  if (!link) return { status: "failed", error: "the checkout has no id to link back to" };
  const msg = reminderEmail(p, { link });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json", "idempotency-key": `reminder-${p.sessionId}` },
      body: JSON.stringify({ from: cfg.from, to: [p.email], subject: msg.subject, text: msg.text, html: msg.html,
        ...(cfg.replyTo ? { reply_to: cfg.replyTo } : {}), tags: [{ name: "type", value: "reminder" }] }),
      signal: ctrl.signal
    });
    const t = await r.text();
    if (!r.ok) throw new Error(`Resend answered HTTP ${r.status}: ${t.slice(0, 200)}`);
    let id = null;
    try { id = JSON.parse(t).id || null; } catch { /* no id */ }
    return { status: "sent", id };
  } catch (e) {
    console.error("stripe-webhook: the checkout reminder was not sent:", e && e.message);
    return { status: "failed", error: String((e && e.message) || e) };
  } finally {
    clearTimeout(timer);
  }
}
