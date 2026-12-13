// /start/welcome: where Stripe sends the buyer after paying (success_url, with the session id). The page itself is
// static and works opened directly: "You're in.", Sam's welcome video, and the setup-call calendar right under it, the
// page's only action. It shows nothing about the buyer. This script does three things:
//   1. The payment: it asks /api/checkout whether this checkout's payment went through or is still clearing (that is
//      all the answer holds), changes the line under the heading while it clears, and takes the session id out of the
//      address, so nothing in the address can be bookmarked, shared or passed on.
//   2. The calendar: GoHighLevel's booking widget is an iframe in the page's HTML (it loads with the page and never
//      waits for this script). This sizes the frame to the calendar, as GoHighLevel's own form_embed.js would, without
//      running that script in the page: the widget speaks iframe-resizer, so it is sent the same opening message and
//      answers with its height each time it changes (picking a day, the form, the confirmation).
//   3. The video: once its playback ID is set below, it brings in the VSL's player script (/assets/vsl.js), which loads
//      Mux's player when the video is on screen, muted with "Tap for sound", Mux Data and its cookies off.

// Sam's welcome video on Mux ("Rempo - welcome video (thank-you page).mp4", 0:54): the playback ID from the VSL's Mux
// account, once the owner has uploaded it. Empty: the page shows the poster and no player.
export const VIDEO_PLAYBACK_ID = "";

const CLEARING = "Your payment is still clearing. We'll email you as soon as it goes through.";
const $ = (s) => document.querySelector(s);

/* ---------- 1. The payment ---------- */
async function payment() {
  const params = new URLSearchParams(location.search);
  const id = params.get("session_id");
  if (id === null) return;
  params.delete("session_id");
  const rest = params.toString();
  history.replaceState(history.state, "", location.pathname + (rest ? `?${rest}` : "") + location.hash);
  if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(id)) return;
  let data = null;
  for (let attempt = 0; attempt < 3 && !data; attempt++) {
    try {
      const r = await fetch(`/api/checkout?session_id=${encodeURIComponent(id)}`, { headers: { accept: "application/json" } });
      if (r.ok) data = await r.json();
      else if (r.status === 400 || r.status === 404) return;
    } catch { /* the network blinked: try again */ }
    if (!data) await new Promise((res) => setTimeout(res, 800 * (attempt + 1)));
  }
  if (!data) return;   // the page as it is: the line says what is true for almost every buyer who lands here
  const pill = $("[data-test]");
  if (pill) pill.hidden = !data.test;
  if (data.processing) $("#wl-line").textContent = CLEARING;
  // Paid: /start's saved answers are no longer needed
  if (data.paid) { try { sessionStorage.removeItem("st-form"); } catch { /* storage blocked */ } }
}

/* ---------- 2. The calendar ---------- */
const SIZER = "[iFrameSizer]";
function calendar() {
  const frame = document.getElementById("setup-calendar");
  if (!frame) return;
  let origin;
  try { origin = new URL(frame.src).origin; } catch { return; }
  // The opening message GoHighLevel's form_embed.js sends (iframe-resizer: the frame's id, body margin 8, height only,
  // no log, a 32 ms check, the page may resize it, auto-resize on, height by offset): the widget then reports its height
  const hello = `${SIZER}${frame.id}:8:false:false:32:true:true:null:offset:null:null:0`;
  let heard = false, tries = 0;
  const greet = () => { try { frame.contentWindow.postMessage(hello, origin); } catch { /* not there yet */ } };
  addEventListener("message", (e) => {
    if (e.origin !== origin || e.source !== frame.contentWindow || typeof e.data !== "string" || !e.data.startsWith(SIZER)) return;
    const [id, height] = e.data.slice(SIZER.length).split(":");
    const h = Number(height);
    if (id !== frame.id || !Number.isFinite(h) || h < 200 || h > 5000) return;
    heard = true;
    frame.style.height = `${Math.ceil(h)}px`;
  });
  frame.addEventListener("load", greet);
  // The frame may have loaded before this script ran: greet until the calendar answers (it ignores repeats)
  greet();
  const again = setInterval(() => { if (heard || ++tries > 40) clearInterval(again); else greet(); }, 500);
}

/* ---------- 3. The video ---------- */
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

calendar();
video();
payment();
