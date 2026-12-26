// The checkout's plans and settings (/start, api/checkout.mjs, api/stripe-webhook.mjs). Setup and placeholders:
// checkout/README.md.
//
// Each plan names the Stripe lookup keys of its prices; the checkout reads those prices from Stripe, shows them on /start
// and charges them. A plan whose main price is not in Stripe is not offered (its buyers are sent to the call).
//
// The prices are decided (owner, 2026-12-18): the ones Sam states in the VSL, in PRICING below. They are the prices that
// stay. Stripe holds them, and the checkout checks Stripe against PRICING: a price in Stripe that differs is left out
// and named in /api/checkout?health=1, so a buyer is never charged a price the VSL contradicts. A new price needs the
// owner's word first, then PRICING, its test (tests/unit/owner-decisions.test.mjs) and CLAUDE.md, then Stripe.
//
// The words and defaults here are settled on our side, from the landing page and the go-to-market build. What only the
// business can give (the guarantee, its legal facts, its GoHighLevel pieces) is listed in checkout/README.md,
// "Needed from the business"; the one setting of that kind in this file is SETTINGS.guarantee.

// The decided prices, in cents, by Stripe lookup key: the VSL's "What does it cost?" chapter (7:39 to 8:35).
// Done For You: $149 a month for each location on Google; or the year paid up front, $1,490 (10 months' price for 12);
// the one-time $297 setup fee, waived for everyone who signs up on the page (SETTINGS.setupWaivedOnline). The one-time
// option "Want to see our work first?": $197 once, two weeks on the Google Business Profile (the Jumpstart, sold on the
// call, not online: owner, 2026-12-12). No long contract: the monthly plan renews each month until it is cancelled.
// Engine software is no longer sold (owner, 2026-12-18): Done For You is the one monthly plan.
export const PRICING = {
  rempo_dfy_monthly: 14900,
  rempo_dfy_annual: 149000,
  rempo_dfy_setup: 29700,
  rempo_jumpstart: 19700
};

// Stamped on every Checkout Session this site opens (metadata.source). The webhook ignores sessions without it, so other
// Stripe sales on the same account (a Payment Link, an invoice) never reach GoHighLevel as a Rempo purchase.
export const SOURCE = "rempo.io/start";

// What a monthly plan's onboarding asks of the buyer, in the onboarding email (api/_lib/checkout/onboarding.mjs)
const SETUP_FOUR_THINGS = "Our team needs four things from you, once: your job software connected, Google profile access, one team photo, and your texting details.";

export const PLANS = {
  // label: the plan's name; blurb: one line under it; includes: what the plan does, shown as a short list. Process only,
  // never a result (no review counts, ratings or rankings), in the landing page's words.
  "done-for-you": {
    label: "Done For You",
    blurb: "Our team runs your Google reviews for you. You give us access once, then we run it.",
    includes: ["Every completed job asked, with your team's photo", "One reminder, then we stop", "A reply written for each review",
      "A monthly report, sent to you", "Setup done by our team"],
    // What the onboarding asks of the buyer, in the onboarding email (api/_lib/checkout/onboarding.mjs)
    setupAsk: SETUP_FOUR_THINGS,
    mode: "subscription",
    prices: { monthly: "rempo_dfy_monthly", annual: "rempo_dfy_annual", setup: "rempo_dfy_setup" },
    bump: "rempo_gbp_tuneup"        // offered inside Stripe's checkout as an optional item (the GBP Tune-Up)
  },
  // The one-time option of the VSL ("Want to see our work first?", 8:24), in the words of its card. Not sold online
  // (owner, 2026-12-12): no rempo_jumpstart price in Stripe, so its buyers go to the call
  jumpstart: {
    label: "Google Profile Jumpstart",
    blurb: "One payment, no monthly plan. Our team spends two weeks on your Google Business Profile.",
    includes: ["Two weeks on your Google Business Profile", "Replies to past reviews that never got one", "A review request to your past customers"],
    // No software connection: the Jumpstart works on the Google profile alone
    setupAsk: "Our team needs one thing from you to begin: access to your Google profile.",
    mode: "payment",
    prices: { once: "rempo_jumpstart" },
    bump: "rempo_reply_catchup"     // the Reply Catch-Up, optional at checkout
  }
};

export const SETTINGS = {
  // How long a checkout stays open before Stripe reports it abandoned (checkout.session.expired). Stripe's minimum is 30.
  // 60 matches the GTM's first follow-up, one hour after an abandoned checkout.
  sessionMinutes: 60,
  maxProfiles: 2,                   // 3 or more Google profiles are quoted on a call (Local Authority)
  setupPerProfile: false,           // the $297 setup fee once per order, not per Google profile
  bumpPerProfile: false,            // the tune-up once per order
  // The VSL: the $297 setup fee "will be waived if you sign up on this page". Every buyer at /start, monthly or yearly,
  // pays no setup fee; /start shows it crossed out as waived (owner, 2026-12-18)
  setupWaivedOnline: true,
  setupWaivedOnAnnual: true,        // annual plans waive it too (kept for any later setting that charges it online)
  allowPromotionCodes: false,       // true shows Stripe's promotion code field
  // Under Stripe's pay button (custom_text.after_submit): Stripe's page holds the buyer a few seconds after the button
  // turns green, before it sends them to the thank-you page. Stripe's page is Stripe's, so this line is the one place to
  // say what comes next (owner, 2026-12-19)
  afterPay: "After you pay, we'll bring you back to rempo.io to pick a time for your setup call. It can take a few seconds.",
  // Needed from the business: the guarantee, one sentence, shown above the pay button and inside Stripe's checkout.
  // Until the business and its attorney settle the terms, no guarantee is shown anywhere.
  guarantee: null,
  supportEmail: "support@remposystem.com", // the same mailbox as legal-src/settings.mjs (emails.support); support@rempo.io until 2026-12-25
  // The postal address the checkout reminder email ends with (CAN-SPAM asks a commercial email for one): the owner's, as
  // in Stripe (2026-12-19). The owner keeps it to the Stripe-related things: here, not on the legal pages
  // (legal-src/settings.mjs, address) or in the prospect emails (meta/content/site.mjs, postalAddress).
  postalAddress: "387 North Street, Pescadero, CA 94060",
  // The company's legal name, as in Stripe (owner, 2026-12-19), the same as legal-src/settings.mjs (legalName): the
  // checkout reminder's last line names it with the postal address
  legalName: "Rempo LLC",
  // The setup call, booked on the thank-you page (owner, 2026-12-17): since 2026-12-26 the founder's GoHighLevel calendar
  // "Setup Call - Outbound" (setup-call-rempo, 30 minutes) in the "Rempo" sub-account, for every buyer from every page.
  // The page shows its open times and books the chosen one for the buyer's contact (api/setup-call.mjs). widget: the
  // same calendar's booking page on the branded domain, which the page shows instead only when it cannot book itself
  // (opened without a purchase, or GoHighLevel not reachable with GHL_TOKEN). GHL_SETUP_CALENDAR_ID in Vercel overrides
  // the id. earlierCalendarIds: "Launch Call – Onboarding", the calendar until 2026-12-26 (it stays in GoHighLevel for
  // the founder's Meta local ad): a call a buyer booked on it still counts, so they are not asked to book again.
  setupCall: {
    calendarId: "510PPpp7zUPvdLO56A5w",
    widget: "https://link.remposystem.com/widget/booking/510PPpp7zUPvdLO56A5w",
    earlierCalendarIds: ["Yo2islxRaK5uA9ip2EiI"],
    minutes: 30,
    daysAhead: 30          // how far ahead the page asks for open times (GoHighLevel answers at most 31 days at a time)
  }
};

// Every lookup key the catalog reads from Stripe
export function lookupKeys() {
  const keys = [];
  for (const plan of Object.values(PLANS)) {
    keys.push(...Object.values(plan.prices));
    if (plan.bump) keys.push(plan.bump);
  }
  return [...new Set(keys)];
}

// Checkout with a live key stays closed until CHECKOUT_OPEN=true is set in Vercel. With a test key it works on previews
// and locally, so the whole path can be tried with Stripe's test cards; on the production site (rempo.io) it too waits
// for CHECKOUT_OPEN=true, so a test key left on Production never opens a test checkout to real visitors.
export const checkoutOpenFlag = () => /^(1|true|yes|on)$/i.test(String(process.env.CHECKOUT_OPEN || "").trim());
export const isProductionSite = () => String(process.env.VERCEL_ENV || "").trim() === "production";
// Whether checkout opens, for a Stripe config from stripeConfig()
export const checkoutIsOpen = (cfg) => Boolean(cfg && cfg.ok) && (checkoutOpenFlag() || (cfg.mode === "test" && !isProductionSite()));
