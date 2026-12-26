# Checkout: Rempo's self-serve purchase

A buyer comes from one of three pages: the landing page's "Get started", the Meta ads page's "Rather skip the call? Get
started" (after the Gap Check and the call booking; `/start` then fills in the name, business, email and phone the Gap
Check has), or the cold email page, `/go`, which holds the same checkout itself (owner, 2026-12-19). They answer three
questions, see their plan and its price, pay in Stripe's checkout, and land on `/start/welcome`: "You're in.", Sam's
welcome video, and the setup-call picker right under it (see "The thank-you page" below). Within seconds the onboarding
email, sent by the site through Resend, is in their inbox with the link to that same page (owner, 2026-12-19), and they
are a tagged contact in the founder's GoHighLevel. What happens in GoHighLevel after that is the founder's; no workflow
is needed for any email.

```
landing page "Get started" ─┐
Meta ads page "Get started" ─┴─▶ /start (once /api/checkout says open; until then the call form, or no link)
cold email link ────────────────▶ /go (the VSL, the answers, and the same checkout on the page)
/start or /go ──POST──▶ /api/checkout ──▶ Supabase: the lead "checkout-start" (best effort)
                       └──▶ Stripe: a Checkout Session (prices read from Stripe by lookup key) ──▶ the buyer pays
Stripe ──redirect──▶ /start/welcome: "You're in", Sam's video, the setup-call calendar (GoHighLevel's widget)
                       └──▶ /api/checkout?session_id=... : paid, or still clearing (nothing about the buyer)
Stripe ──webhook──▶ /api/stripe-webhook ──▶ Supabase: public.purchases (once per session)
                       ├──▶ the buyer: the onboarding email, its link the same thank-you page (Resend, once per purchase)
                       ├──▶ GoHighLevel: contact upserted, tag rempo-paid (+ plan tags, rempo-from-<page>), a note
                       └──▶ the team: email (Resend) and Slack, saying whether the onboarding email went out
An unpaid checkout expires after an hour (not paid since in another): the team gets an email (and Slack) with the
buyer's details and the link that reopens it filled in (/start?resume= or /go?resume=); if the buyer agreed to email,
they get one reminder with that link (Resend), and GoHighLevel gets the contact with the tag rempo-checkout-abandoned.
Health report: https://<the-site>/api/checkout?health=1
```

**Closed until it is opened.** With a live Stripe key, no checkout opens until `CHECKOUT_OPEN=true`. With a test key it
works on previews, so the whole path can be tried with Stripe's test cards; on the production site (rempo.io) a test key
also stays closed until `CHECKOUT_OPEN=true`, so a test key left on Production never opens a test checkout to visitors. Both pages ask `/api/checkout` whether the
checkout is open and switch by themselves: until it is, the landing page's "Get started" opens the call form and the
Meta ads page shows no checkout link; within a minute of it opening (the answer is cached for 60 seconds), both send
buyers to `/start`. A preview deployment with a test key is open, so its pages show the checkout for testing.

## What is settled, and what the business gives

### Settled on our side

| What | Where | Now |
|---|---|---|
| The line under each plan's name, and what each plan includes | `PLANS` in `api/_lib/checkout/config.mjs` | Written, in the landing page's words, within the claim rules |
| The page words: headline, questions, hints, plan screen, call messages, thank-you page | `start/index.html`, `start/welcome/index.html`, `start/start.mjs` | Written |
| The onboarding email: subject, words, the Start my setup button, what each plan's setup asks for | `api/_lib/checkout/onboarding.mjs`, `PLANS[...].setupAsk` | Written, in the thank-you page's words |
| Which page a buyer came from | GoHighLevel tags `rempo-from-landing-page`, `rempo-from-meta-page`; the order note; the team's notice; `purchases.metadata` | Recorded for every purchase |
| The renewal terms by the pay button and in Stripe's checkout | `assets/checkout-shared.mjs` | Built from the prices in Stripe |
| The prices: decided (owner, 2026-12-18), the ones Sam states in the VSL: Done For You $149 a month per Google profile, or $1,490 a year (10 months' price for 12); the one-time $297 setup fee, waived for every signup on the page (shown crossed out at `/start`); the tune-up once per order | `PRICING` and `SETTINGS` in `api/_lib/checkout/config.mjs` | Decided. The checkout leaves out any Stripe price that differs from `PRICING` and names it in `/api/checkout?health=1`; a new price needs the owner's word first |
| GoHighLevel tag names | `GHL_PAID_TAG`, `GHL_ABANDONED_TAG` (optional) | `rempo-paid`, `rempo-checkout-abandoned` |
| Stripe lookup keys | `PLANS[...].prices` | Fixed (table under "Stripe") |
| Stripe settings, the webhook, the Supabase SQL, the Vercel variables | The sections below | Done by whoever holds the access, once the answers are in |

### Needed from the business

These are the items in the spreadsheet shared with the business. Each answer goes here:

| Item | Where the answer goes |
|---|---|
| Plans to sell online | Stripe: prices are created only for those plans (a plan with no prices is not on sale) |
| Done For You: $149 monthly per Google profile, $1,490 yearly, the $297 setup fee (decided, above); the tune-up add-on's price | Stripe prices with the lookup keys `rempo_dfy_monthly`, `rempo_dfy_annual`, `rempo_dfy_setup`, `rempo_gbp_tuneup` |
| The Jumpstart | Engine software is no longer sold (owner, 2026-12-18): Done For You is the one monthly plan. The Jumpstart ($197 once, two weeks on the Google profile) is not sold online (owner, 2026-12-12): create no `rempo_jumpstart` price, so its buyers go to the call. The thank-you page is made for the monthly plan's setup call |
| Sam's welcome video: the Mux playback ID | Set (owner, 2026-12-20): `VIDEO_PLAYBACK_ID` in `start/welcome.mjs`. A new cut of the video gets a new public playback ID there |
| The setup-call calendar | Done (2026-12-17; since 2026-12-26 "Setup Call - Outbound", `510PPpp7zUPvdLO56A5w`, for every buyer from every page, in place of "Launch Call – Onboarding"): 30 minutes, booked on the page by picking a time (`api/setup-call.mjs`). Needs calendar access on `GHL_TOKEN` (below). Still on the owner's side in GoHighLevel, for the fallback booking page: the consent texts' template blanks and the form's Privacy Policy and Terms links, which point to example.com |
| Guarantee | `SETTINGS.guarantee` in `api/_lib/checkout/config.mjs` (none is shown until it is set) |
| Sales tax | If yes: Stripe Tax set up in Stripe, then `STRIPE_AUTOMATIC_TAX=true` in Vercel |
| Legal business name, mailing address | `legal-src/settings.mjs` (`legalName`, `address`) and `meta/content/site.mjs` (`company`, `postalAddress`), then both builds |
| Support email addresses | `legal-src/settings.mjs` (`emails`) and `SETTINGS.supportEmail` |
| Attorney review, Stripe account ready | Go-live gates: checkout opens only after both |
| The postal address the reminder email ends with (CAN-SPAM) | `SETTINGS.postalAddress` in `api/_lib/checkout/config.mjs`, and `address` in `legal-src/settings.mjs` |
| Sub-account ID | `GHL_LOCATION_ID` in Vercel |
| Private integration token | `GHL_TOKEN` in Vercel (Sensitive), with access to view and edit contacts and, for the setup call, View Calendars, View Calendar Events and Edit Calendar Events. Never in the spreadsheet or the repository |
| Resend: the sending domain verified | Go-live gate: the onboarding email reaches buyers only from a verified domain (the one `LEAD_NOTIFY_FROM` uses) |
| Follow-ups in GoHighLevel on `rempo-paid` (optional) | A workflow of the founder's (a reminder if setup is not started, the call). Not needed for the onboarding email, which the site sends. If the workflow sends its own welcome email, set `ONBOARDING_EMAIL=off` so buyers get one |
| The reminder's link on the contact, for a GoHighLevel workflow (optional) | `GHL_CUSTOM_FIELDS` in Vercel: `{"recovery_url":"<field id>"}` |

The billing portal link (`billingPortalUrl` in `legal-src/settings.mjs`) comes from Stripe once the customer portal is on.
Opening checkout: `CHECKOUT_OPEN=true` in Vercel and a redeploy. Both pages then send "Get started" to `/start` by
themselves (see "Go live").

## Stripe

**1. The prices, with these lookup keys.** Create each product and price in Stripe (test mode first, then the same in live
mode), and give each price its lookup key (in the price's details). A plan whose main price is missing is simply not on
sale, and its buyers go to the call. The amounts are decided (owner, 2026-12-18, the VSL's prices) and checked against
`PRICING` in `api/_lib/checkout/config.mjs`: a price with another amount is left out, and `/api/checkout?health=1` names
it. A new price needs the owner's word first, then `PRICING`, its test and `CLAUDE.md`, then the new Stripe price with the
lookup key moved to it.

| Plan (the answers that lead to it) | Price | Type | Lookup key |
|---|---|---|---|
| Done For You ("Handle it for me" or "Someone in my office") | per Google profile, monthly, $149 | recurring, every month | `rempo_dfy_monthly` |
| | per Google profile, yearly, $1,490: **not created** (owner, 2026-12-18: the checkout goes live monthly only; `/start` then shows no Monthly/Yearly choice). Create it only when the owner asks | recurring, every year | `rempo_dfy_annual` |
| | setup fee, $297 (shown crossed out at `/start`: waived for every signup on the page) | one-time | `rempo_dfy_setup` |
| | GBP Tune-Up, an optional add-on at checkout: **not created** (owner, 2026-12-18: monthly only, no add-on) | one-time | `rempo_gbp_tuneup` |
| Jumpstart, $197 (no software, or "Not sure yet"): **not sold online** (owner, 2026-12-12), so create neither price; these buyers go to the call | one payment | one-time | `rempo_jumpstart` |
| | Reply Catch-Up, optional add-on | one-time | `rempo_reply_catchup` |

3 or more Google profiles, or "not sure" about the software, always go to the 15-minute call.

**2. Settings** (Stripe Dashboard):
- **Public details:** Terms of service URL `https://rempo.io/legal/terms`. Required: checkout asks buyers to accept the
  terms, and Stripe refuses to open a checkout without this address.
- **Customer emails:** receipts for successful payments on (they are the order acknowledgment); failed payment emails on.
- **Revenue recovery:** Smart Retries on. For yearly plans, upcoming renewal emails 30 days before (the billing policy
  promises 15 to 45 days).
- **Customer portal:** on, with cancel at the end of the period, update payment method, invoice history. Send me its link
  (placeholder 10).

**3. The webhook.** Developers > Webhooks > Add endpoint: `https://www.rempo.io/api/stripe-webhook`, events
`checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`. Its signing
secret (`whsec_...`) is `STRIPE_WEBHOOK_SECRET`. Make one endpoint in test mode and one in live mode: each has its own
secret.

Use the `www` address. `rempo.io` redirects to `www.rempo.io`, and Stripe does not follow redirects: an endpoint on
`https://rempo.io/...` fails every event, so no email goes out after a checkout while the pages themselves look fine
(this guide gave the `rempo.io` address until 2026-12-26). Editing an endpoint's URL keeps its signing secret, so
Vercel needs no change. `/api/checkout?health=1` reads the endpoint from Stripe (`stripe.webhook`) and says what to fix:
a redirect, a missing event, a disabled endpoint, or none pointing at the site. Events that failed can be sent again
from the endpoint's page in Stripe (Event deliveries > Resend).

## GoHighLevel (the founder's side)

1. **The sub-account that receives buyers** (Rempo's own). Its id is `GHL_LOCATION_ID`.
2. **A Private Integration** in that sub-account (Settings > Private Integrations), with access to view and edit
   contacts, and View Calendars, View Calendar Events and Edit Calendar Events (the setup call booked on the thank-you
   page). Its token (`pit-...`) is `GHL_TOKEN`.
3. **The onboarding email** needs nothing here: the site sends it, with the link to the buyer's own thank-you page,
   where they book the setup call (owner, 2026-12-19). `ONBOARDING_URL` is no longer used. The calendar's own
   confirmation to the buyer comes from GoHighLevel (the calendar's notifications).
4. **Follow-ups (optional):** a workflow on "Contact Tag added: `rempo-paid`" for what comes after the email: a
   reminder if setup has not started, a text, the call. Every purchase also gets `rempo-plan-<plan>`,
   `rempo-billing-<monthly|annual|once>`, `rempo-profiles-<n>`, the page the buyer came from (`rempo-from-landing-page`
   or `rempo-from-meta-page`), and `rempo-email-ok` / `rempo-texts-ok` when the buyer ticked those boxes. Test-mode
   purchases also get `rempo-test-mode`. A note on the contact holds the whole order. If this workflow sends its own
   welcome email with the link, set `ONBOARDING_EMAIL=off` in Vercel, so the buyer gets one, not two.
5. **Abandoned checkouts:** the site sends the buyer one reminder itself (owner, 2026-12-19). A workflow on
   `rempo-checkout-abandoned` is optional, for anything after it; its link (the checkout filled in) is in the contact's
   note, and in a custom field once `GHL_CUSTOM_FIELDS` has `{"recovery_url":"<its field id>"}`. End that workflow
   when `rempo-paid` is added.
6. **Form leads** (owner, 2026-12-26): people who fill in a form and agree to email reach GoHighLevel too, so a
   workflow can email the ones who do not buy. The landing page's call form and scorecard, and the Meta ads page's Gap
   Check and its call step, upsert the contact (matched by email or phone) with `rempo-lead`, `rempo-lead-<form>`
   (`book-call`, `scorecard`, `meta-gap-report`, `meta-call`), `rempo-from-landing-page` or `rempo-from-meta-page`,
   `rempo-email-ok`, and `rempo-call-ok` when they agreed to be called, and a note with what they answered. Only with
   the email box ticked: the scorecard and the Gap Check require it; the call form leaves it optional (and does not show
   it on phones); the Meta call step has no email box, so someone who asks for a call there without doing the Gap Check
   is announced to the team but not sent to GoHighLevel. Start a workflow on `rempo-lead` (or one form's tag) and end it
   when `rempo-paid` is added: a lead who buys gets it on the same contact. Its emails need their own unsubscribe link
   (GoHighLevel adds one) and the postal address.

## Supabase

Run `checkout/checkout.sql` once in the same project as the leads (SQL Editor > New query > paste > Run; safe to run
again). It is version 2: it also remembers that each buyer's onboarding email went out, so a webhook Stripe sends again
days later never emails them twice. A project that ran version 1 runs the file again (the health report says so).
Copy a **secret** key (Project Settings > API Keys > Secret keys, `sb_secret_...`): that is `SUPABASE_SECRET_KEY`.
Only the two checkout functions use it; the lead forms keep the publishable key.

## Resend (the buyer's emails: the onboarding email and the checkout reminder)

The site sends the buyer's onboarding email and the checkout reminder with the Resend key the lead forms already use
(`RESEND_API_KEY`). It goes
out as "Rempo" from the support address (`SETTINGS.supportEmail`, support@remposystem.com) when that address is on the same
domain as `LEAD_NOTIFY_FROM`, otherwise from the `LEAD_NOTIFY_FROM` address; replies go to the support address.
`ONBOARDING_EMAIL_FROM` picks another sender. Resend delivers to buyers only from a **verified domain** (Resend >
Domains). Its test sender, `onboarding@resend.dev`, reaches only the Resend account's own inbox.
`/api/checkout?health=1` says whether the sender's domain is verified (`onboardingEmail.domainStatus`), when the key may
list domains; a "sending access" key cannot, and the report then says to look in Resend. The team's notices go to
`LEAD_NOTIFY_TO` (several addresses, comma separated).

## Vercel: the environment variables

Project > Settings > Environment Variables. Use **test** keys for **Preview** and **live** keys for **Production**, never a
live key on Preview. Mark the secrets **Sensitive**, then redeploy.

| Name | Example | Production | Preview | Secret |
|---|---|---|---|---|
| `STRIPE_SECRET_KEY` | `sk_live_...` / `sk_test_...` (a restricted `rk_` key works) | live | test | yes |
| `STRIPE_WEBHOOK_SECRET` | `whsec_...` of the endpoint in the same mode | live endpoint's | test endpoint's | yes |
| `CHECKOUT_OPEN` | `true` | at launch | not needed | no |
| `SUPABASE_SECRET_KEY` | `sb_secret_...` | yes | yes (or a separate test project) | yes |
| `GHL_TOKEN` | `pit-...` | yes | yes | yes |
| `GHL_LOCATION_ID` | the sub-account id | yes | yes | no |
| `ONBOARDING_EMAIL` | `off` hands the onboarding email to a GoHighLevel workflow | optional | optional | no |
| `ONBOARDING_EMAIL_FROM` | `Rempo <hello@rempo.io>`, on the verified domain | optional | optional | no |
| `GHL_CUSTOM_FIELDS` | `{"recovery_url":"<field id>"}` | optional | optional | no |
| `GHL_PAID_TAG`, `GHL_ABANDONED_TAG` | other tag names | optional | optional | no |
| `STRIPE_API_VERSION` | pins Stripe's API version | optional | optional | no |
| `STRIPE_AUTOMATIC_TAX` | `true` adds sales tax at checkout (Stripe Tax set up first) | if the business charges tax | same as Production | no |

Already set for the lead forms and reused here: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `RESEND_API_KEY` and
`LEAD_NOTIFY_FROM` (they also send the onboarding email), `LEAD_NOTIFY_TO`, `SLACK_WEBHOOK_URL`.

## Try it (test mode)

1. Set the test variables for **Preview only** (the test Stripe key never goes on Production), redeploy a preview, open
   `/api/checkout?health=1` on it: fix what it lists until `"ready": true`.
2. On the preview, click "Get started" on the landing page (it goes to `/start`), answer, pay with card
   `4242 4242 4242 4242`, any future date, any CVC. Use your own email as the buyer's.
3. Expect: the thank-you page with the test-mode pill, "You're in.", Sam's video and the setup-call calendar; within a
   minute, the `[TEST]` onboarding email in your inbox with the link back to that page; a contact in GoHighLevel tagged `rempo-paid`,
   `rempo-from-landing-page` and `rempo-test-mode` with the order in a note; a `[TEST]` email and Slack message for
   the team saying the onboarding email was sent; a row in Supabase > `purchases`.
4. The Meta ads page: on the preview's `/customers`, finish the Gap Check and book the call; "Rather skip the call? Get
   started" takes you to `/start` with your details filled in. Pay the same way: the contact gets `rempo-from-meta-page`.
5. Abandoned: open a checkout with the email box ticked and close it. About an hour later: the reminder in your inbox,
   its link reopening the page filled in; the team's "Checkout not finished" email; the contact gets
   `rempo-checkout-abandoned`.
6. The cold email page: open `/go`, "Get started" scrolls to the same three steps; pay the same way: the contact gets
   `rempo-from-outbound-page`.

## Go live

1. The same prices in live mode, with the same lookup keys; the live webhook endpoint and its secret in Production.
2. Production gets the live `STRIPE_SECRET_KEY`; the health report says `"ready": true`.
3. The legal items (placeholders 10 and 11).
4. `CHECKOUT_OPEN=true` in Production, redeploy. Within a minute both pages send "Get started" to `/start`: the
   landing page (`SITE.checkoutUrl` and `SITE.checkoutCheck` in `index.html`) and the Meta ads page (`checkoutUrl` and
   `checkoutCheck` in `meta/content/site.mjs`). Nothing else to change. To close it again, remove `CHECKOUT_OPEN` and
   redeploy: both pages go back to the call form.

## The thank-you page (`/start/welcome`)

One job: booking the setup call (owner, 2026-12-12; the onboarding video script of Dec 2 and the edit's README). Every
buyer lands here, from either page. Top to bottom: the logo alone, "You're in." and one line, Sam's welcome video, the
GoHighLevel setup-call calendar directly under it with nothing between them (the video's last frame says "Pick a time
below" and points down at it), then what to have ready, three facts on what happens after the call, the questions
address, and the footer with the legal links and Cookie settings. "Read the transcript" left the page at the owner's
request (2026-12-19); the captions are burned into the video.

- **The buyer's details.** The page shows no name or email, and takes the session id out of the address (it keeps it
  for the tab only, so a reload still books). For a finished checkout, `/api/checkout?session_id=` also gives the four
  details GoHighLevel's form asks for (first name, email, phone, business name), used only by the fallback below.
- **The video** is the VSL's player (`/assets/vsl.js`, the Meta ads page's configuration): the poster from
  `media/welcome/` (made by `node tools/welcome-poster.mjs "<the poster .jpg>"`) is the page's largest paint; the
  player comes in over it once `VIDEO_PLAYBACK_ID` in `start/welcome.mjs` is set, muted with "Tap for sound", inline
  on phones, Mux Data and its cookies off, no chapters, no caption track (the captions are in the picture). Name the
  asset "Welcome to Rempo: your next step" in Mux: the player shows the asset's name whenever its controls are visible.
- **The setup call: pick a time, confirm** (owner, 2026-12-17). The page shows the open times of the owner's GoHighLevel
  calendar "Setup Call - Outbound" (since 2026-12-26, for every buyer from every page; "Launch Call – Onboarding" until
  then, which stays in GoHighLevel for the founder's Meta local ad, and a call booked on it still counts; 30 minutes,
  the "Rempo" sub-account, `SETTINGS.setupCall` in
  `api/_lib/checkout/config.mjs`) in the visitor's time zone, from `GET /api/setup-call`. The buyer picks a day and a
  time and taps "Book my setup call": `POST /api/setup-call` books it for their GoHighLevel contact (the one the webhook
  hands off, matched by email or phone, made at once if the webhook has not run yet), confirmed, with the calendar's own
  notifications. Nothing to fill in again: checkout already has the details and the text consent. One call per buyer
  (a second tap or a reload gets the call already booked), only for this site's finished checkouts (paid, or a bank
  payment clearing), and the answers hold the time, nothing about the buyer. A test-mode purchase books a real
  appointment, titled "[TEST] Setup call: ..." ("Launch call" until 2026-12-26). `GHL_TOKEN` needs calendar access (View Calendars, View Calendar
  Events, Edit Calendar Events); `/api/checkout?health=1` says whether it has it, under `setupCall`.
- **The fallback: GoHighLevel's booking page.** When the page cannot book (no purchase in the tab, GoHighLevel not
  reachable or refusing, or no open times in the next 30 days), the same calendar's booking page takes the box:
  `https://link.remposystem.com/widget/booking/510PPpp7zUPvdLO56A5w` (`SETUP_WIDGET` in `start/welcome.mjs`), without
  GoHighLevel's `form_embed.js` (in our page it would store a contact fingerprint and the visit's details in rempo.io's
  storage and could rewrite the address, before any cookie choice). `start/welcome.mjs` does its jobs with the widget's
  own messages: it sizes the frame through iframe-resizer, and answers the widget's request for the page's details
  (`fetch-query-params`) with the buyer's, so its form opens filled in. The form's fields are filled by their query keys
  (`FORM_KEYS`); Business Name is a custom field (`single_line_8nx9`). The calendar has no pixel and no custom code (the
  owner checked). Inside its frame GoHighLevel keeps its own security cookie (Cloudflare's `__cf_bm`), an id of its own
  (`ghl_analytics_user_id`) and Cloudflare's bot check on the form.
- **No tracking here.** The page loads no pixel and no analytics in any consent state. The checkout reports no
  purchase to Meta (see "On purpose, not built here"), so nothing is counted twice; a booking event needs its own
  decision first.

## If something is off

| What you see | What it means | Fix |
|---|---|---|
| `/start` says online checkout opens soon | No key, a live key without `CHECKOUT_OPEN`, or no price with the lookup keys | Open `/api/checkout?health=1` and do what it lists |
| "Checkout could not open" | Stripe refused the session; the function log says why | Most often: the Terms of service URL is not set in Stripe's public details |
| Slack and email say NOT IN GOHIGHLEVEL YET | Paid, but GoHighLevel refused or was not reachable; Stripe retries for up to 3 days | Do what the message says (token, location id); the next retry hands the buyer off and sends the all-clear |
| Slack and email say ONBOARDING EMAIL NOT SENT | Paid and handed off, but the buyer's onboarding email failed; the notice says why (most often: the sender's domain is not verified in Resend, or `RESEND_API_KEY` is missing) | Send the buyer the setup link the notice gives. Then fix the reason, so the next buyer gets it |
| Supabase NOT SAVED in the purchase email | `SUPABASE_SECRET_KEY` missing, or `checkout.sql` not run (or only version 1: `record_onboarding_email` is missing) | Set the key or run the SQL; the buyer still reached GoHighLevel |
| "Get started" still opens the call form | The checkout is not open: `/api/checkout` answers `"open": false` | Open `/api/checkout?health=1` and do what it lists; with a live key, `CHECKOUT_OPEN=true` |
| The webhook shows 400 in Stripe | The signing secret does not match the endpoint (test and live have different secrets) | Copy the right `whsec_` into `STRIPE_WEBHOOK_SECRET`, redeploy |
| The webhook shows 503 in Stripe | `STRIPE_WEBHOOK_SECRET` is not set | Set it, redeploy; Stripe sends the waiting events again |

## Checks

`npm test` runs `tests/unit/checkout.test.mjs` (every service stubbed, the onboarding email included) and the owner
decisions for the checkout. `npm run test:e2e` runs `tests/e2e/checkout.e2e.mjs`: both pages in Chromium, closed and
open, through `/start` to the thank-you page. `node checkout/tests/check-sql.mjs` runs `checkout.sql` in a local Postgres.

## On purpose, not built here

- The onboarding itself: the founder's GoHighLevel forms, follow-ups and calls (the site sends the first email).
- Stripe's embedded checkout on rempo.io: version 1 uses Stripe's own checkout page, the simplest and best tested path.
  Embedding it is a later, small change.
- A Meta Purchase event: it needs the tracking-consent decision for the landing page first.
