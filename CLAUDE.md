# Rules for working on this repository

These rules come from the owner. They apply to every session and every task, and they override any habit or
default that conflicts with them.

## Why these rules exist

On Nov 7 and 8, 2026, three sessions worked at the same time on three branches (`claude/busy-faraday-urxwws`,
`claude/compassionate-newton-8h79kb`, `claude/keen-mendel-uu2qxa`). None of them was merged into `main`, so each one
started from an old `main` and had no idea about the others. Each branch's Vercel preview was then promoted to
production on its own, so each promotion replaced the live site with that one branch's copy:

- Promoting /admin brought the "Illustration · ..." caption notes back and dropped the phone layout and /customers.
- Promoting the legal pages then dropped /admin, the case studies and the video testimonial.

Nothing was lost in git. The work was spread across branches, and production showed whichever branch was promoted
last. The rules below make sure that cannot happen again.

## Rule 1. One branch: `main`

- `main` is the only source of truth, and the only branch that deploys to production (Vercel's production branch).
- A session's own branch (`claude/...`) only carries work to `main`. It starts from the latest `main` and is merged
  back into `main` at the end of the same task. Work that is not on `main` is not done.
- Never promote or redeploy a branch's preview to production in Vercel, and never advise the owner to. Production
  is whatever `main` holds. If something has to go live, merge it into `main`.

### Start of every session

1. `.claude/hooks/session-start.sh` runs automatically. It brings your branch up to date with `origin/main` and lists
   any branch on GitHub that holds work `main` does not have. If its "Branch sync" report is not in your context (for
   example, in a session with several repositories), run it yourself first: `.claude/hooks/session-start.sh`.
2. If it says **STOP** about branches holding work that is not on `main`, tell the owner which branches and what they
   contain. Then merge them into `main` (Rule 2 applies) before any new work, unless the owner says to drop one. If
   the owner says to drop one, delete that branch on GitHub so it stops being flagged.
3. If it says **STOP** because merging `main` into your branch conflicts, resolve that merge first (Rule 2).

### End of every task

1. Bring in anything merged meanwhile: `git fetch origin main && git merge origin/main`.
2. Rebuild whatever is generated (see "Generated files" below) and run every check (see "Checks"). All must pass.
3. Push your branch, open a pull request into `main`, and merge it with **"Create a merge commit"**. Never squash or
   rebase: those copy the commits, so the branch would still show as not merged and the next session would be told
   to merge it again. The owner has asked for every task to end merged into `main`. You do not need to ask again
   before opening and merging the pull request.
4. Check that `git rev-list --count origin/main..HEAD` prints `0` after the merge, and tell the owner the work is on
   `main` and deploying to production.

The only exception: if the owner says this task is a preview only, or not to ship it yet, leave the pull request
open and say so plainly. The start-of-session hook will keep flagging it until it is merged or dropped.

## Rule 2. No update undoes an earlier update unless the owner explicitly asks

- Each change the owner asked for stays in place until the owner explicitly asks to undo that specific change. A new
  task, a redesign, a merge or a "cleanup" is not permission to remove, revert or reword earlier work.
- Before you change a file, look at its recent history (`git log --oneline -10 -- <file>`) and at "Owner decisions"
  below. If your change would undo or contradict one of them, do not make it. Ask the owner.
- When you merge, keep both sides. Never resolve a conflict by taking one whole side (`-X ours`, `-X theirs`,
  `git checkout --ours/--theirs`) on a source file. Combine the two intents. If they truly contradict each other,
  ask the owner.
- Never rebuild a generated file by hand during a merge. Merge its sources, then run its build (see below).
- Never force-push `main`, rewrite its history, or reset it.
- `tests/unit/owner-decisions.test.mjs` pins the owner's decisions and runs with `npm test`. If it fails, an earlier
  update has been undone: restore it. Only when the owner explicitly asks to undo a decision, change its test in the
  same commit, update the list below, and name the decision in the commit message.
- Add each new owner-requested change to the list below, and give it a test in that file when it can be checked
  mechanically.

## Owner decisions (do not undo unless the owner explicitly asks)

| Date | Decision | Where |
|---|---|---|
| 2026-11-06 | Lead capture: the Get started form, the scorecard and the call form store leads in Supabase and announce them | `api/lead.mjs`, `index.html` |
| 2026-11-07 | The Meta ads landing page lives at `/customers`, served by this project | `meta/` builds into `customers/` |
| 2026-11-07 | Both landing pages are optimized for phones; the PC version stays as it was | `index.html`, `meta/` |
| 2026-11-07 | No caption notes under pictures ("Illustration · ...", "sample ... demo data") on any page, phone or PC | `index.html`, `meta/` |
| 2026-11-07 | Case studies (Junkaway & Movers, Ranchero Plumbing) and German Aquino's video testimonial | `index.html#results`, `/case-studies/*` |
| 2026-11-08 | `/admin` publishes proof (videos, case studies) behind `ADMIN_PASSWORD` | `admin/`, `api/admin*.mjs`, `PROOF.md` |
| 2026-11-08 | Legal pages at `/legal`, linked from every footer; consent and a notice at collection on every form | `legal-src/` builds into `legal/` |
| 2026-11-10 | Self-serve checkout at `/start` (Stripe); every paid buyer is handed to the founder's GoHighLevel automatically, and the thank-you page showed the onboarding link at once until 2026-12-12, when the owner had it book the setup call instead (below). Delivery after that is the founder's, in GoHighLevel | `start/`, `api/checkout.mjs`, `api/stripe-webhook.mjs`, `checkout/` |
| 2026-11-12 | The Meta ads page (`/customers`) shows the real case studies and German Aquino's video testimonial, the same set as the landing page (what `/admin` publishes shows on both) | `meta/tools/build.mjs`, `customers/` |
| 2026-11-13 | The story film: a male voiceover (great work and no reviews, losing the night call to a shop with fresher reviews, then Rempo's process and the after), with captions. It was the hero picture's film until 2026-12-01, when the owner asked for the VSL there instead: the film stays in the repository, no longer on the page | `hero-video/` builds into `media/hero-video/` |
| 2026-11-13 | The story film does not flicker: each flat ground layer has a height of its own above the grass (the sidewalks), and every frame is drawn anew, whichever browser draws it (the cards' text). The site plays the film rendered from the scenes as they are (`hero-video/rendered-from.json`; `npm test` fails while they differ) | `hero-video/src/town.js`, `hero-video/tools/render.mjs`, `media/hero-video/` |
| 2026-11-14 | Every frame of the story film depends on its time alone: it starts from the 3D world and the 2D layer as built, so a frame drawn in any browser, after any other frames, matches its neighbours (the parked van's wheels, the drops behind the search). Before encoding, the render has a fresh browser draw a shuffled sample of frames again, and each must match the frame on disk byte for byte | `hero-video/src/story.js`, `hero-video/tools/render.mjs` |
| 2026-11-14 | The Review Race lives in its own repository, `Saasrelaunchdev/RempoRaceTool`, and its own Vercel project (`remporacetool`). This repository holds none of it, so the landing page and `/customers` (the Gap Check and its Gap Report) stay as they are until the owner confirms the merge; the race's README says how to merge it then. The decision of the same day to run a changed copy of the race on `/customers` in place of the Gap Check was undone at the owner's request | `customers/`, `meta/`, `api/meta-lead.mjs` |
| 2026-11-18 | In the story film, the headlights of your van come on as the phone rings at your shop (106.1 to 106.4 s on the picture's own timeline, `hero-video/audio/picture.json`), not before. A shot sets the lights `night()` reads (the vans' and shops' `userData`) before it calls `night()`, or they never show | `hero-video/src/story.js`, `media/hero-video/` |
| 2026-12-01 | Checkout, plan 3: every paid buyer is emailed their setup link by the site through Resend, once, beside the GoHighLevel handoff (the founder's GoHighLevel onboarding link, filled in, until 2026-12-19, when the owner had it link to the buyer's own thank-you page instead: below); the thank-you page said it was on its way until 2026-12-12, when the owner had it book the setup call instead (below). A GoHighLevel workflow is optional (`ONBOARDING_EMAIL=off` hands the email to it). Both pages lead to the same checkout: the landing page's Get started and the Meta ads page's "Rather skip the call? Get started" go to `/start` by themselves once `/api/checkout` says it is open (prices in Stripe, `CHECKOUT_OPEN=true`), the call form or no link until then. Each purchase says which page it came from | `api/_lib/checkout/onboarding.mjs`, `api/stripe-webhook.mjs`, `index.html`, `meta/` builds into `customers/`, `start/` |
| 2026-12-01 | The Rempo VSL (Mux; since 2026-12-20 the owner's new cut, 10:18, playback ID `vdAiV6qsh2pkf7uWbQYrHgngTA9xowzTKpvCv00yLswY`, in place of the first, 10:27) on `/customers` and its three angle pages, right after the Gap Report section, with the line "Want it handled? Here's how it works, price included." It loads only when the visitor reaches it, autoplays muted with "Tap for sound", plays inline on phones, and runs with Mux Data and its cookies off (the cookie notice promises analytics only after "Allow"). Chapters live on the Mux asset (`media/vsl/rempo-vsl-chapters.json`). It also played on the landing page under the Get started button of "Starting is four things, once." until 2026-12-02, when the owner had it removed there (the hero opens it). The landing page's hero and `site.vsl` keep the same playback ID and poster | `meta/content/site.mjs` (`site.vsl`), `assets/vsl.js`, `media/vsl/` |
| 2026-12-01 | The VSL is the site's primary video. The hero keeps its animated picture (the street, not a thumbnail); a click on it, or the phone's "Hear it from the founder" link, opens the VSL with sound in the page's video dialog. The badge shows the founder's face (`media/vsl/rempo-vsl-founder.webp`, from the video) with a play mark: "Hear it from the founder, 10:18, price included" (10:27 until the new cut of 2026-12-20). One VSL everywhere: the landing page's hero, `/customers` and its angle pages, and `/go` play the same playback ID | `index.html#hero`, `assets/vsl.js`, `media/vsl/` |
| 2026-12-02 | The story film's voiceover is performed, not read: a male narrator from open-source voices, with the tonality as the main thing. A designed voice (Qwen3-TTS VoiceDesign, Apache 2.0; it belongs to no real person, `hero-video/audio/narrator.flac`) performed by Chatterbox (MIT), run on the machine with no account and no key, scene by scene from the tonality map in `hero-video/script.json` (each scene's feeling, energy, pace, pitch level and direction; each line's words to land on and its pause), keeping the take that follows the map best. The words and captions are unchanged. The picture and the sounds tied to it follow the read's pace (`audio/picture.json`, `src/warp.js`, `tools/clock.py`). The film stays off the page | `hero-video/script.json`, `hero-video/tools/voice.py`, `hero-video/audio/`, `hero-video/src/warp.js`, `media/hero-video/` |
| 2026-12-05 | The story film's narrator speaks at a natural, quicker pace: no word or silence held over 0.9 s, no pause between lines over 0.9 s, no full line under 3.5 syllables a second, at least 3.9 on average. The voice is never slowed far below its own pace to reach a target (that drawled "But a happy customer is a quiet one" at 0:14); `tools/voice.py` drops any take that drags | `hero-video/script.json`, `hero-video/tools/voice.py`, `hero-video/audio/`, `media/hero-video/` |
| 2026-12-05 | The ICP is home services (the GTM's ICP 1), forked from HVAC and plumbing: the landing page, the Meta ads pages (`/customers` and its three angle pages), the legal pages and the scorecard (its own repository) speak to home-service businesses. The landing page's two forms offer nine trades; the Gap Check offers HVAC, plumbing, roofing, landscaping and "Another home service" (three rows, so every answer shows in the phone's first screen). "HVAC and plumbing", stored before the fork, stays a valid answer but is no longer offered. For Meta, a roofer at fewer than 5 jobs a week still counts as qualified (ICP 1b's floor is 2 projects a month). The real case studies (Ranchero Plumbing, Junkaway & Movers) stay as they are. The VSL is changed by the founder's pickups, not here | `index.html`, `meta/content/`, `meta/lib/gapcheck.mjs`, `legal-src/docs/`, `customers/`, `legal/` |
| 2026-12-12 | The thank-you page (`/start/welcome`) has one job: booking the setup call, for every buyer from either page. Top to bottom: the logo alone (nothing leads away); "You're in." and one line (the payment went through and the receipt is on its way, or, while a payment clears, that it is clearing); Sam's welcome video (Mux, 0:54, captions burned in, his poster from `media/welcome/`; its public playback ID, from the owner on 2026-12-20, is `VIDEO_PLAYBACK_ID` in `start/welcome.mjs`), playing as the VSL does on the Meta ads page (muted with "Tap for sound", inline on phones, Mux Data and its cookies off); then the GoHighLevel setup-call calendar directly under it with nothing between them (the video's last frame points down at it), the page's only action, which never waits for the video. Under it, short: what to have ready, three facts on what happens after the call (you approve the wording first; emails once the software is connected; texts once carrier registration clears, usually about a week; not the monthly report, which only Done For You lists) and the questions address. "Read the transcript" was there too until 2026-12-19, when the owner had it removed (the captions are burned into the video). Nothing about the buyer on the page or in its address (`/api/checkout`'s answer to it held nothing about the buyer either until 2026-12-17, below). The "Start my setup" button and the emailed-link line left the page at the owner's request; the onboarding email still sends a link (since 2026-12-19, to this page: below). The 7-Day Jumpstart is not sold online (no `rempo_jumpstart` price in Stripe), so every buyer here bought a monthly plan | `start/welcome/`, `start/welcome.mjs`, `start/start.css`, `media/welcome/`, `api/checkout.mjs` |
| 2026-12-17 | Buyers book the setup call right on the thank-you page, never by email: the calendar is the owner's GoHighLevel "Launch Call – Onboarding" (30 minutes, the "Rempo" sub-account), the booking widget on the branded domain `link.remposystem.com` (calendar `Yo2islxRaK5uA9ip2EiI`), an iframe in the page's HTML until the owner's later choice that day (below): it is now the fallback, put in by the script when the page cannot book itself. GoHighLevel's `form_embed.js` is left out (in the page it would store a contact fingerprint and the visit's details in rempo.io's storage and could rewrite the address, before any cookie choice); the page sizes the frame itself with the widget's own iframe-resizer messages. Its form opens filled in with the four details the buyer gave at checkout (first name, email, phone, business name): `/api/checkout` gives them for a finished checkout only, and the page hands them to the calendar by message, to its origin only, never in an address or on the page. Last name stays empty (the checkout asks for a first name) and the text-message consent boxes are never ticked for the buyer | `start/welcome/index.html`, `start/welcome.mjs`, `api/checkout.mjs` |
| 2026-12-17 | The setup call is booked on the thank-you page by picking a time and confirming, with no form: everything GoHighLevel's form asked was given at checkout. The page shows the open times of "Launch Call – Onboarding" in the visitor's time zone (`GET /api/setup-call`), a day, a time, then "Book my setup call", which books it (`POST /api/setup-call`) for the buyer's GoHighLevel contact (the one the webhook hands off, matched by email or phone), with GoHighLevel's own notifications: one call per buyer, only for this site's finished checkouts, the answers holding the time and nothing about the buyer. The checkout is kept for the tab (sessionStorage `st-session`), so a reload still books or shows the booking. GoHighLevel's booking page, its form filled in by message, is only the fallback: no purchase in the tab, GoHighLevel not reachable, or no open times. `GHL_TOKEN` needs calendar access; `/api/checkout?health=1` says whether it has it | `start/welcome/`, `start/welcome.mjs`, `start/start.css`, `api/setup-call.mjs`, `api/_lib/checkout/setup-call.mjs`, `api/_lib/checkout/config.mjs`, `vercel.json` |
| 2026-12-18 | Pricing is decided, and the VSL's prices are the ones that stay ("What does it cost?", 7:39 to 8:35): Done For You $149 a month for each location on Google, or $1,490 for the year paid up front (10 months' price for 12); the one-time $297 setup fee, waived for everyone who signs up on the page (online it is never charged; `/start` shows it crossed out, "Waived when you sign up on this page"); no long contract. The one-time option "Want to see our work first?" is the Jumpstart, $197 once, two weeks on the Google Business Profile (replies to past reviews that never got one, a review request to past customers), still not sold online. Engine software is dropped everywhere: Done For You is the one monthly plan, and "Someone in my office" at `/start` leads to it. The checkout charges only these prices (`PRICING`: a Stripe price that differs is left out and named in `/api/checkout?health=1`), and both pages' "What does it cost?" answer with them. The go-to-market repositories (`rempogtmbuild`, `RempoGTMwalkthrough`, `RempoGTMBrain`) were brought to the same prices at the owner's request. Any other price, in any file or repository, gives way to these; a new price needs the owner's word first | `api/_lib/checkout/config.mjs` (`PRICING`, `SETTINGS.setupWaivedOnline`), `assets/checkout-shared.mjs`, `start/`, `meta/content/site.mjs` (`offer`), `index.html#faq`, `checkout/README.md` |
| 2026-12-18 | The checkout goes live with the monthly plan only, to keep it simple: in Stripe (live mode), Done For You at $149 a month (`rempo_dfy_monthly`) and the $297 setup fee (`rempo_dfy_setup`), there only so `/start` can show it crossed out as waived; it is never charged. No yearly price (`rempo_dfy_annual`) is created, so `/start` shows no Monthly/Yearly choice and sells $149 a month alone, and no add-on (`rempo_gbp_tuneup`) is created. $1,490 for the year stays the decided price, and both pages' "What does it cost?" keep their line as it is (owner, the same day). A yearly price is created only when the owner asks | Stripe, `checkout/README.md`, `start/start.mjs` |
| 2026-12-19 | Every buyer is emailed "the same onboarding link": the onboarding email's one button, "Pick a time for my setup call", opens the buyer's own thank-you page (`/start/welcome?session_id=...`, where Stripe sends them after paying), so a buyer who was never sent there, or left, books from the email. `ONBOARDING_URL` is no longer used. Opened again, the page shows the call already booked instead of the picker (`GET /api/setup-call?session=`, the time only). Under Stripe's pay button a line says what comes next, since Stripe's page holds the buyer a few seconds before the redirect ("After you pay, we'll bring you back to rempo.io to pick a time for your setup call."). `/api/checkout?health=1` says whether the sender's domain is verified in Resend | `api/_lib/checkout/onboarding.mjs`, `api/stripe-webhook.mjs`, `api/setup-call.mjs`, `start/welcome.mjs`, `api/_lib/checkout/config.mjs` (`afterPay`), `api/checkout.mjs` |
| 2026-12-19 | A checkout started and left unpaid (Stripe expires it after an hour): the team is told every time, by email (and Slack once it is set), with the buyer's details and the link that reopens their checkout; a buyer who ticked "Rempo may email me about my order" gets one reminder with that link and the abandoned tag in GoHighLevel. Nobody who has paid since hears anything. The link is the site's own (`/start?resume=` or `/go?resume=`): the page opens with the buyer's answers and details filled in, one tap from Stripe | `api/_lib/checkout/reminder.mjs`, `api/_lib/checkout/notify.mjs` (`notifyAbandoned`), `api/stripe-webhook.mjs`, `api/checkout.mjs` (`?resume=`), `start/start.mjs` |
| 2026-12-19 | The cold email page lives at `/go`: the link the cold outbound emails send, in place of the landing page. The founder's VSL and one "Get started" button in the first screen (phone first), how it works, the real case studies and German Aquino's video (rendered with the landing page's by `tools/render-landing.mjs`), the same checkout as `/start` on the page itself, the landing page's answers to the questions owners ask (the cost in the decided words), the button again, and on phones a bar that keeps it within reach. No menu; not indexed. `rempo.io/go#start` goes straight to the checkout. Purchases from it say they came from the cold email page (`rempo-from-outbound-page` in GoHighLevel); Stripe's Back link and the reminder come back to it; it leads to the same thank-you page | `go/`, `start/start.mjs`, `api/_lib/checkout/purchase.mjs`, `api/checkout.mjs`, `tools/render-landing.mjs`, `vercel.json` |
| 2026-12-19 | The owner's postal address, 387 North Street, Pescadero, CA 94060 (as in Stripe), stays with the Stripe-related things: it is in Stripe, and the checkout reminder email ends with it. The legal pages and the prospect emails do not give it (they did for part of the day, until the owner asked to keep it to the Stripe-related things), and the legal pages still say Rempo is based in San Diego, California | `api/_lib/checkout/config.mjs` (`postalAddress`); `legal-src/settings.mjs` (`address`) and `meta/content/site.mjs` (`postalAddress`) stay empty |
| 2026-12-19 | The company's legal name is Rempo LLC, as in Stripe: the legal pages name it (they named "Rempo" until then), the Meta ads pages' footer and the prospect emails show it, and the checkout reminder ends with it and the postal address. Set in three places that are changed together | `legal-src/settings.mjs` (`legalName`) builds into `legal/`, `meta/content/site.mjs` (`company`) builds into `customers/`, `api/_lib/checkout/config.mjs` (`legalName`) |
| 2026-12-25 | The support address buyers see is support@remposystem.com, the founder's mailbox (support@rempo.io until then): the thank-you page, `/go`, the buyer emails (which now go out from it, on the domain verified in Resend, and take its replies) and the legal pages. privacy@rempo.io and legal@rempo.io stay as they are | `api/_lib/checkout/config.mjs` (`supportEmail`), `legal-src/settings.mjs` (`emails.support`) builds into `legal/`, `start/welcome/index.html`, `go/index.html` |
| 2026-12-25 | The logo is the founder's own mark, drawn as a vector from the image he sent, in place of the mark drawn for the site: his rounded square, cyan at the top to blue at the bottom, and a white R whose open bowl runs into a check mark. Every page's logo, footer and browser-tab icon use it; the wordmark "Rempo" beside it is unchanged. The story film (off the page) keeps the old mark in its frames | `index.html`, `start/`, `go/`, `admin/`, `assets/proof-shell.mjs`, `meta/src/partials/symbols.svg` and `meta/src/assets/favicon.svg` build into `customers/`, `legal-src/partials/logo.svg` and `legal-src/assets/favicon.svg` build into `legal/` |
| 2026-12-26 | People who fill in a form and tick the email box reach the founder's GoHighLevel too, so his workflows can email the ones who do not buy: the landing page's call form and scorecard, and the Meta ads page's Gap Check and its call step. The contact (matched by email or phone), the tags `rempo-lead`, `rempo-lead-<form>` (`book-call`, `scorecard`, `meta-gap-report`, `meta-call`), `rempo-from-landing-page` or `rempo-from-meta-page`, `rempo-email-ok` (and `rempo-call-ok` when they agreed to be called), and a note with their answers. Never without the email box, and never in the way of the visitor's answer. A lead who buys gets `rempo-paid` on the same contact. Checkout drop-offs stay as decided on 2026-12-19 | `api/_lib/checkout/ghl.mjs` (`handOffLead`), `api/lead.mjs`, `meta/api/lead.mjs`, `checkout/README.md` |
| 2026-12-26 | Stripe's webhook endpoint is `https://www.rempo.io/api/stripe-webhook`, in test and in live mode. `rempo.io` redirects to `www.rempo.io` and Stripe does not follow redirects, so an endpoint on `rempo.io` delivers nothing: no buyer email, no reminder, no team notice, no GoHighLevel handoff, while the pages still work (the setup guide gave the `rempo.io` address until then). `/api/checkout?health=1` reads the endpoint from Stripe (`stripe.webhook`): the address and whether it redirects, the three events, enabled; a problem makes the report not ready and says what to change | `api/_lib/checkout/webhook-check.mjs`, `api/checkout.mjs`, `checkout/README.md` |

## Generated files: rebuild them, never merge them by hand

| Output | Source | Build |
|---|---|---|
| `customers/` | `meta/` | `node meta/tools/build.mjs` |
| `legal/` | `legal-src/` | `node legal-src/tools/build.mjs` |
| The case studies section of `index.html` | the published proof seed | `node tools/render-landing.mjs` |
| `media/hero-video/` (the story film, its captions and poster) | `hero-video/` (the script, the voiceover, the 3D scenes) | `node hero-video/tools/render.mjs` (about an hour; see `hero-video/README.md` for the voice and the sound; `--keep-sound` for a change to the picture only) |

The built files are committed: Vercel serves them as they are and runs no build for them.

## Checks (all must pass before merging into `main`)

```bash
npm install
npm test                                   # unit tests + the owner decisions
npm run test:e2e                           # /admin end to end, in Chromium
node meta/tests/run.mjs                    # the /customers pages
node legal-src/tests/check-legal.mjs       # the legal pages and consent
node lead-capture/tests/check-forms.mjs    # the landing page's forms
node lead-capture/tests/check-api.mjs      # the lead endpoint
node checkout/tests/check-sql.mjs          # the purchases SQL in a local Postgres (the checkout's own tests run in npm test)
```

## Pointing the owner to a file

When the owner needs to open, copy or run a file (a SQL script, a guide), give its GitHub link on `main`
(`https://github.com/Saasrelaunchdev/RempoLandingPage/blob/main/<path>`, or `raw.githubusercontent.com` for plain text
to copy), or paste its content. Never a path inside the chat: the app cannot open it (owner, 2026-12-19).

## Other repositories

`Saasrelaunchdev/rempogtmbuild` (the go-to-market build) is read-only reference and the source of truth for
positioning, ICPs and copy rules. Read it for context. Never commit to it from work on this repository, unless the owner
asks for that change there too (as on 2026-12-18, for the prices). On prices, the decision of 2026-12-18 above wins over
anything the go-to-market repositories say.
