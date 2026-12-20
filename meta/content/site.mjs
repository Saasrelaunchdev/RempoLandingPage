// Site settings, read by the build (the page) and by the server (/api/meta-lead and its emails).
// null means "not decided yet": the page leaves the thing out, and the preview view (add ?view=preview to any page)
// shows a {TBD} chip where it will go. Fill a value, run `node tools/build.mjs`, commit. PLAN.md section 11 lists them.
export default {
  name: "Rempo",

  // Where these pages live on the master page's domain: /customers, /customers/recent, /customers/replies and
  // /customers/request. The build writes them to the repository's customers/ folder, which the master page's Vercel
  // project serves as it is. To move them: change this, update the "/customers" headers in the root vercel.json,
  // build, delete the old folder, commit.
  path: "/customers",

  // Where the page sends its leads: the function api/meta-lead.mjs at the repository root (it runs api/lead.mjs here).
  // Its own address, so it never meets the master page's /api/lead.
  endpoint: "/api/meta-lead",

  // The master page's address once its domain points at Vercel, with no path (for example "https://rempo.io").
  // Sets the canonical link (this address followed by the page's path) and the share image's full URL. Until then
  // both are left out or relative.
  url: null,

  // The master page, for the footer link. The GTM names rempo.io as the company site.
  masterUrl: "https://rempo.io",

  // Legal name and city for the footer and the emails, for example "Rempo LLC, Austin, Texas". The owner's legal name,
  // as in Stripe (2026-12-19), the same as ../../legal-src/settings.mjs (legalName).
  company: "Rempo LLC",

  // The postal address that commercial email must carry (CAN-SPAM). The prospect emails add it when set. The owner keeps
  // their address to the Stripe-related things (2026-12-19): the checkout reminder email, not these emails.
  postalAddress: null,

  // The privacy notice. Needed before ads run: Meta's terms ask that a site using the pixel says so. The legal pages
  // are built from ../legal-src/ into the repository's legal/ folder and served at /legal on the same domain.
  privacyUrl: "/legal/privacy",

  // Every legal page the footer, the forms and the cookie notice link to (../legal-src/docs/).
  legal: {
    hub: "/legal",
    terms: "/legal/terms",
    privacy: "/legal/privacy",
    cookies: "/legal/cookies",
    sms: "/legal/sms",
    choices: "/legal/privacy-choices",
    accessibility: "/legal/accessibility"
  },

  // The version of the consent and policy wording, stored with every lead so it can be matched to the words agreed
  // to. Keep it equal to noticeVersion in ../legal-src/settings.mjs (tests/check-legal.mjs fails if they differ).
  noticeVersion: "2026-11-08",

  // When advertising and analytics tools (the pixel, Clarity) may load. "opt-in": only after the visitor taps Allow
  // in the cookie notice, the safest reading of California's wiretap law (CIPA section 631) for pixels and session
  // recordings. "notice": they load unless the visitor declines. Either way, never with Global Privacy Control.
  // Change it only on counsel's advice. The notice shows only when a pixel or Clarity id is set.
  trackingConsent: "opt-in",

  // Where "Rather skip the call? Get started" goes: the checkout on /start, the same one the landing page's Get started
  // opens, so a buyer from this page gets the same Stripe checkout, thank-you page and onboarding email. It carries the
  // campaign and the visit id; /start fills in the name, business, email and phone the Gap Check already has. The link
  // shows only once checkoutCheck (/api/checkout) says the checkout is open (the prices in Stripe, CHECKOUT_OPEN=true
  // in Vercel); until then the page shows no checkout link anywhere. A Stripe Payment Link works too, with
  // checkoutCheck: null (it then gets the email in the link, as prefilled_email).
  checkoutUrl: "/start",
  checkoutCheck: "/api/checkout",

  // The offer, decided (owner, 2026-12-18): the prices Sam states in the VSL ("What does it cost?", 7:39), the prices
  // that stay. The FAQ's cost answer shows line, the same words as the landing page's. The checkout charges the same
  // prices (PRICING in ../../api/_lib/checkout/config.mjs). A new price needs the owner's word first.
  offer: {
    decided: true,
    line: "$149 a month for each location you have on Google. The one-time $297 setup fee is waived when you sign up on this page. Or pay $1,490 for the year, 10 months' price for 12."
  },

  // The Meta dataset (pixel) id. Public by nature (it is in every page's source). Set the same id as META_PIXEL_ID in
  // Vercel, with META_CAPI_TOKEN, for the Conversions API. Until set, the page loads no pixel.
  metaPixelId: null,

  // Microsoft Clarity project id: session recordings, free (optional).
  clarityId: null,

  // When the Gap Report arrives. From the GTM's lead magnet spec: "by email within one business day".
  reportTurnaround: "within one business day",

  // The founder, for "Who reads your report". Hidden until filled:
  // { name: "First Last", role: "Founder", photo: "/assets/founder.webp", line: "One sentence, in their voice." }
  // Put the photo in src/assets/ (square, 640 px or more) and point photo at /assets/<file>.
  founder: null,

  // The video (PLAN.md section 13). Hidden while null. Two kinds:
  // - Mux, in its own section after the Gap Report section (placement "report"), the owner's line above it (copy.json,
  //   vsl): { type: "mux", playbackId, poster, length, placement: "report" }. Mux's hosted player (player.mux.com) comes
  //   in only when the visitor scrolls to it, plays muted with a "Tap for sound" button, inline on phones, with Mux Data
  //   and its cookies off (../assets/vsl.js, shared with the master page, whose hero opens the same video). poster: a
  //   full https URL, or a path on this site. Chapters live on the Mux asset itself (../media/vsl/rempo-vsl-chapters.json).
  // - After booking (not built for Mux): { type: "mp4", src: "https://.../walkthrough.mp4", poster: "/assets/vsl-poster.webp",
  //   captions: "/assets/vsl.vtt", length: "2 minutes", placement: "booked" }
  //   or { type: "youtube", id: "VIDEO_ID", length: "2 minutes", placement: "booked" }
  vsl: {
    type: "mux",
    playbackId: "vdAiV6qsh2pkf7uWbQYrHgngTA9xowzTKpvCv00yLswY",
    // Mux's own frame at 10:13.6 (4.4 s before the end, as on the first cut), until the branded thumbnail is at ../media/vsl/rempo-vsl-poster.jpg; then
    // "/media/vsl/rempo-vsl-poster.jpg" here and in the master page's hero (index.html, data-vsl-poster)
    poster: "https://image.mux.com/vdAiV6qsh2pkf7uWbQYrHgngTA9xowzTKpvCv00yLswY/thumbnail.jpg?time=613.6",
    length: "10:18",
    placement: "report"
  },

  // Who sends the prospect's emails is a server setting (PROSPECT_EMAIL_FROM in Vercel), not a page setting.
};
