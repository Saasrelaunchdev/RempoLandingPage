// /start/welcome: where Stripe sends the buyer after paying (success_url, with the session id). The page is static and
// works opened directly: "You're in.", Sam's welcome video, and the setup call right under it, the page's only action.
// It shows nothing about the buyer. This script does four things:
//   1. The checkout this tab paid for: its session id is taken out of the address (nothing in the address can be
//      bookmarked, shared or passed on) and kept for the tab only (sessionStorage "st-session"), so a reload still books.
//   2. The setup call (owner, 2026-12-17: pick a time and confirm, no form to fill in again): the open times of the
//      founder's GoHighLevel calendar, in the visitor's time zone, from /api/setup-call; the buyer picks a day and a time
//      and books it, for the contact the checkout made. A call already booked for this checkout shows instead (a buyer
//      back from the onboarding email, which links here: owner, 2026-12-19). It starts at once and never waits for the video. When the page
//      cannot book (no purchase in this tab, GoHighLevel not reachable, no open times in the weeks ahead), GoHighLevel's
//      own booking page takes the box instead: sized to the calendar with the widget's own iframe-resizer messages,
//      without GoHighLevel's form_embed.js, its form filled in from the purchase by message to its origin only.
//   3. The payment: /api/checkout says whether it went through or is still clearing (the line under the heading changes
//      while it clears), and gives the four details the buyer typed at checkout, only for that fallback form.
//   4. The video: once its playback ID is set below, the VSL's player script (/assets/vsl.js) loads Mux's player when the
//      video is on screen, muted with "Tap for sound", Mux Data and its cookies off.

// Sam's welcome video on Mux ("Rempo - welcome video (thank-you page).mp4", 0:54): its public playback ID, from the
// owner (2026-12-20). Empty: the page shows the poster and no player.
export const VIDEO_PLAYBACK_ID = "W1DADBYf5cgCnO7qrNm86A02zd2dvZl7spdcnWDnn003Y";
// GoHighLevel's booking page for the same calendar, on the branded domain (SETTINGS.setupCall.widget in
// api/_lib/checkout/config.mjs): shown only when the page cannot book itself
export const SETUP_WIDGET = "https://link.remposystem.com/widget/booking/Yo2islxRaK5uA9ip2EiI";

const CLEARING = "Your payment is still clearing. We'll email you as soon as it goes through.";
const $ = (s, r = document) => r.querySelector(s);
const store = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* storage blocked: this page view only */ } },
  remove(k) { try { sessionStorage.removeItem(k); } catch { /* storage blocked */ } }
};

/* ---------- 1. The checkout this tab paid for ---------- */
const isSession = (v) => typeof v === "string" && /^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(v);
const SESSION = (() => {
  const params = new URLSearchParams(location.search);
  let id = params.get("session_id");
  if (id !== null) {
    params.delete("session_id");
    const rest = params.toString();
    history.replaceState(history.state, "", location.pathname + (rest ? `?${rest}` : "") + location.hash);
    if (isSession(id)) store.set("st-session", id);
  } else id = store.get("st-session");
  return isSession(id) ? id : null;
})();

/* ---------- 2. The setup call: pick a time, book it ---------- */
const TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } })();
const fmt = (opts) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, ...opts });
const timeOf = (iso) => fmt({ hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const whenOf = (iso) => `${fmt({ weekday: "long", month: "long", day: "numeric" }).format(new Date(iso))} at ${timeOf(iso)}`;
const zoneOf = (iso) => (fmt({ timeZoneName: "long" }).formatToParts(new Date(iso)).find((p) => p.type === "timeZoneName") || {}).value || TZ;
const dayOf = (date, opts) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...opts }).format(new Date(`${date}T12:00:00Z`));

const box = $(".wl-cal-box");
let days = [];

async function openTimes() {
  try {
    const r = await fetch(`/api/setup-call?timezone=${encodeURIComponent(TZ)}`, { headers: { accept: "application/json" } });
    const data = r.ok ? await r.json() : null;
    return data && data.ready && Array.isArray(data.days) ? data : null;
  } catch { return null; }
}

function chip(name, value, lines) {
  const label = document.createElement("label");
  label.className = "opt";
  const input = Object.assign(document.createElement("input"), { type: "radio", name, value });
  const span = document.createElement("span");
  lines.forEach((t, i) => { const b = document.createElement(i ? "small" : "b"); b.textContent = t; span.append(b); });
  label.append(input, span);
  return label;
}

function showDay(date) {
  const day = days.find((d) => d.date === date) || days[0];
  $(".wl-times", box).replaceChildren(...day.slots.map((t) => chip("wl-time", t, [timeOf(t)])));
  $("[data-go]", box).hidden = true;
  $("[data-book-err]", box).textContent = "";
}

function render(data, keepDay) {
  days = data.days;
  $("#cal-sub").textContent = `${data.minutes || 30} minutes. Times are in ${zoneOf(days[0].slots[0])}.`;
  $(".wl-days", box).replaceChildren(...days.map((d) => chip("wl-day", d.date, [dayOf(d.date, { weekday: "short" }), dayOf(d.date, { month: "short", day: "numeric" })])));
  const day = days.some((d) => d.date === keepDay) ? keepDay : days[0].date;
  $(`input[name="wl-day"][value="${day}"]`, box).checked = true;
  showDay(day);
  $("[data-pick-wait]", box).hidden = true;
  $("[data-days]", box).hidden = false;
  $("[data-times]", box).hidden = false;
}

function showBooked(iso, focus) {
  $("[data-pick]", box).hidden = true;
  const done = $("[data-booked]", box);
  $("[data-booked-when]", done).textContent = `${whenOf(iso)} (${zoneOf(iso)})`;
  done.hidden = false;
  if (focus) done.focus({ preventScroll: true });
}

async function book() {
  const picked = $('input[name="wl-time"]:checked', box);
  if (!picked) return;
  const btn = $("[data-book]", box), err = $("[data-book-err]", box);
  btn.disabled = true;
  btn.setAttribute("aria-busy", "true");
  err.textContent = "";
  let r = null, data = {};
  try {
    r = await fetch("/api/setup-call", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sessionId: SESSION, startTime: picked.value }) });
    data = await r.json().catch(() => ({}));
  } catch { r = null; }
  btn.disabled = false;
  btn.removeAttribute("aria-busy");
  if (!r) { err.textContent = "We couldn't reach the calendar. Check your connection and try again."; return; }
  if (r.ok && data.booked && data.startTime) {
    store.set("st-booked", JSON.stringify({ session: SESSION, startTime: data.startTime }));
    return showBooked(data.startTime, true);
  }
  if (r.status === 409) {
    const day = $('input[name="wl-day"]:checked', box);
    const fresh = await openTimes();
    if (fresh && fresh.days.length) render(fresh, day && day.value);
    $("[data-book-err]", box).textContent = "That time was just taken. Please pick another.";
    return;
  }
  widget();   // anything else: GoHighLevel's own booking page, filled in from the purchase
}

// The call this checkout's buyer already booked, if any: a buyer back from the onboarding email, or in a second tab,
// sees it instead of the picker (owner, 2026-12-19). -> the start time, or null
async function bookedBefore() {
  try {
    const r = await fetch(`/api/setup-call?session=${encodeURIComponent(SESSION)}`, { headers: { accept: "application/json" } });
    const data = r.ok ? await r.json() : null;
    const t = data && data.booked && data.booked.startTime;
    return typeof t === "string" && Date.parse(t) > Date.now() ? t : null;
  } catch { return null; }
}

async function setupCall() {
  if (!SESSION) return widget();
  try {
    const b = JSON.parse(store.get("st-booked") || "null");
    if (b && b.session === SESSION && Date.parse(b.startTime) > Date.now()) return showBooked(b.startTime, false);
  } catch { /* nothing kept */ }
  box.addEventListener("change", (e) => {
    if (e.target.name === "wl-day") showDay(e.target.value);
    if (e.target.name === "wl-time") {
      $("[data-chosen]", box).textContent = `${whenOf(e.target.value)} (${zoneOf(e.target.value)})`;
      const go = $("[data-go]", box);
      go.hidden = false;
      $("[data-book-err]", box).textContent = "";
      // On a phone the button can be a screen below the time just tapped: bring it up
      const r = go.getBoundingClientRect();
      if (r.bottom > innerHeight) go.scrollIntoView({ block: "end", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  });
  $("[data-book]", box).addEventListener("click", book);
  const [data, mine] = await Promise.all([openTimes(), bookedBefore()]);
  if (mine) {
    store.set("st-booked", JSON.stringify({ session: SESSION, startTime: mine }));
    return showBooked(mine, false);
  }
  if (!data || !data.days.length) return widget();
  render(data);
}

/* ---------- The fallback: GoHighLevel's booking page, its form filled in from the purchase ---------- */
// The calendar form's fields (GoHighLevel's "Calendar Form"), by the query key GoHighLevel fills each one from. Business
// Name is a custom field: its key changes if the field is ever replaced in GoHighLevel (the form's data, or the field's
// "Query key", has the new one). Last Name stays empty: the checkout asks for a first name only. The consent boxes are
// never filled in: only the buyer ticks them.
const FORM_KEYS = { firstName: "first_name", email: "email", phone: "phone", business: "single_line_8nx9" };
let details = null;            // the buyer's details once /api/checkout has answered ({} when there are none)
let tellCalendar = null;       // sends them to the calendar, once the calendar has spoken
function known(d) {
  details = {};
  for (const [k, key] of Object.entries(FORM_KEYS)) if (typeof d[k] === "string" && d[k].trim()) details[key] = d[k].trim();
  if (tellCalendar) tellCalendar();
}

function widget() {
  if ($("#setup-calendar")) return;
  const heading = $("#cal-h");
  heading.classList.add("sr-only");   // the calendar shows its own title
  const frame = Object.assign(document.createElement("iframe"), { className: "wl-cal-frame", id: "setup-calendar", src: SETUP_WIDGET, title: "Book your setup call" });
  box.classList.add("wl-widget");
  box.replaceChildren(heading, frame);
  calendar(frame);
}

const SIZER = "[iFrameSizer]";
function calendar(frame) {
  let origin;
  try { origin = new URL(frame.src).origin; } catch { return; }
  // The opening message GoHighLevel's form_embed.js sends (iframe-resizer: the frame's id, body margin 8, height only,
  // no log, a 32 ms check, the page may resize it, auto-resize on, height by offset): the widget then reports its height.
  // It holds nothing but the frame's id, so it goes out as form_embed.js sends it ("*"): while the frame is still blank
  // it is simply dropped. It is sent from the start until the calendar answers, so a calendar that loaded before this
  // script was listening (its "Ready" missed) is sized all the same.
  const hello = `${SIZER}${frame.id}:8:false:false:32:true:true:null:offset:null:null:0`;
  let heard = false, spoke = false;
  const greet = () => { if (!heard && frame.contentWindow) frame.contentWindow.postMessage(hello, "*"); };
  // The buyer's details go to the calendar's own origin only: when it asks for the page's details (GoHighLevel's
  // "fetch-query-params", which form_embed.js answers with the page's query string), and once as soon as it first
  // speaks, in case it asked before this script was listening. With them: the page's address without a query, no
  // referrer. A repeat is harmless: the calendar keeps the last.
  const answer = () => frame.contentWindow.postMessage(["query-params", { ...details }, location.origin + location.pathname, "", frame.id,
    { consent: null, isConsentExpected: false }], origin);
  tellCalendar = () => { if (spoke) answer(); };
  addEventListener("message", (e) => {
    if (e.origin !== origin || e.source !== frame.contentWindow) return;
    const m = e.data;
    if (!spoke) { spoke = true; if (details) answer(); }
    if (m === "[iFrameResizerChild]Ready") return greet();   // the calendar's resizer is listening
    if (typeof m === "string" && m.startsWith(SIZER)) {
      const [id, height] = m.slice(SIZER.length).split(":");
      const h = Number(height);
      if (id !== frame.id || !Number.isFinite(h) || h < 200 || h > 5000) return;
      heard = true;
      frame.style.height = `${Math.ceil(h)}px`;
      return;
    }
    if (Array.isArray(m) && m[0] === "fetch-query-params" && details) answer();
  });
  frame.addEventListener("load", greet);
  greet();
  let tries = 0;
  const again = setInterval(() => { if (heard || ++tries > 30) clearInterval(again); else greet(); }, 500);
}

/* ---------- 3. The payment ---------- */
async function payment() {
  if (!SESSION) return known({});
  let data = null;
  for (let attempt = 0; attempt < 3 && !data; attempt++) {
    try {
      const r = await fetch(`/api/checkout?session_id=${encodeURIComponent(SESSION)}`, { headers: { accept: "application/json" } });
      if (r.ok) data = await r.json();
      else if (r.status === 400 || r.status === 404) return known({});
    } catch { /* the network blinked: try again */ }
    if (!data) await new Promise((res) => setTimeout(res, 800 * (attempt + 1)));
  }
  if (!data) return known({});   // the page as it is: the line says what is true for almost every buyer who lands here
  known(data.prefill || {});
  const pill = $("[data-test]");
  if (pill) pill.hidden = !data.test;
  if (data.processing) $("#wl-line").textContent = CLEARING;
  // Paid: /start's saved answers are no longer needed
  if (data.paid) store.remove("st-form");
}

/* ---------- 4. The video ---------- */
function video() {
  const frame = document.getElementById("welcome-video");
  if (!frame || !/^[A-Za-z0-9]{10,}$/.test(VIDEO_PLAYBACK_ID)) return;
  frame.dataset.vsl = VIDEO_PLAYBACK_ID;
  for (const href of ["https://player.mux.com", "https://stream.mux.com"]) {
    const link = Object.assign(document.createElement("link"), { rel: "preconnect", href });
    if (href.includes("stream")) link.crossOrigin = "anonymous";   // the stream is fetched with CORS
    document.head.append(link);
  }
  document.body.append(Object.assign(document.createElement("script"), { src: "/assets/vsl.js", async: true }));
}

setupCall();
video();
payment();
