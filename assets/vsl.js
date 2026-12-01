/* The sales video (the VSL): Mux's hosted player, player.mux.com, in an iframe. The site's primary video. Shared by the
   landing page (index.html: the hero opens it, and it plays under Get started in #starting) and the Meta ads pages
   (/customers, after the Gap Report section; built by meta/tools/build.mjs from site.vsl in meta/content/site.mjs).

   In the page, where it is (.vsl-frame):
     <div class="vsl-frame" data-vsl="PLAYBACK_ID" data-vsl-poster="POSTER_URL" data-vsl-title="TITLE">
       <button type="button" class="vsl-sound" hidden>...Tap for sound...</button>
       <noscript><iframe src="https://player.mux.com/PLAYBACK_ID?..." ...></iframe></noscript>
     </div>
   - Lazy: the poster comes in when the frame is a screen away, and nothing else loads from Mux until 40% of the frame
     is on screen (a visitor who never gets there loads none of it). Then the player comes in over the poster, shows the
     same poster, and starts with the sound off (browsers only autoplay muted), inline on phones.
   - Quiet: with reduced motion, Save-Data or the page's tier C (?tier=c), nothing plays by itself: the poster and the
     player's own play button wait for a tap, with sound.
   - Tap for sound: while it plays muted, a button over the video turns the sound on through player.js, the player's
     own message API (https://player.mux.com/reference.md, "player.js control"), and steps aside.
   - Off screen while still muted, it pauses, and plays again when it is back. Once the sound is on, it keeps playing.

   In the video dialog, on a click (the landing page's hero, which keeps its animated picture):
     <figure id="X" data-vsl-dialog="PLAYBACK_ID" data-vsl-poster="POSTER_URL" data-vsl-title="TITLE">
       ...<button type="button" data-vsl-open>...</button>
     </figure>
     <button type="button" data-vsl-for="X">...</button>   anywhere (the phone's link)
   - A click opens the page's video dialog (proof.css: .vt-dlg, .vt-stage, .vt-x; the stage grows out of the button)
     with the player, playing with sound: the visitor asked for it. The player loads only then and goes on close.
     Any player in the page pauses first: one video at a time.

   Both: Mux Data is off and the player sets no cookies (disable-mux-data, disable-cookies). The cookie notice promises
   that analytics run only after "Allow" (legal-src/docs/cookies.md), so Mux Data stays off until that notice covers
   it. Chapters come from the Mux asset itself (its chapters track, media/vsl/rempo-vsl-chapters.json): the player
   reads them from the stream, so nothing here passes them. */
(() => {
  const PLAYER = "https://player.mux.com";
  const html = document.documentElement;
  const saveData = !!(navigator.connection && navigator.connection.saveData);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const quiet = reduce || saveData || new URLSearchParams(location.search).get("tier") === "c" || html.classList.contains("tier-c");
  let dlg = null, stage = null, opener = null;   // the video dialog, made on the first click

  function playerFrame(src, { autoplay, muted }) {
    const q = new URLSearchParams();
    if (autoplay) q.set("autoplay", "true");
    if (muted) q.set("muted", "true");
    const poster = src.dataset.vslPoster;
    if (poster) q.set("poster", new URL(poster, location.href).href);   // the player needs a full URL
    q.set("disable-mux-data", "true");
    q.set("disable-cookies", "true");
    const iframe = document.createElement("iframe");
    iframe.className = "vsl-player";
    iframe.src = `${PLAYER}/${encodeURIComponent(src.dataset.vsl || src.dataset.vslDialog)}?${q}`;
    iframe.title = src.dataset.vslTitle || "";
    iframe.allow = "accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture";
    iframe.allowFullscreen = true;
    // player.js answers only the page its referrer names: keep the origin in the referrer, whatever the page's policy
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    return iframe;
  }

  /* ---------- In the page ---------- */
  const frames = document.querySelectorAll(".vsl-frame[data-vsl]");
  const inline = [];

  function poster(el) {
    if (el.querySelector(".vsl-poster") || !el.dataset.vslPoster) return;
    const img = new Image();
    img.className = "vsl-poster";
    img.alt = "";   // the player's title names the video; the line above says what it is
    img.decoding = "async";
    img.src = el.dataset.vslPoster;
    el.prepend(img);
  }

  function mount(el) {
    poster(el);
    const iframe = playerFrame(el, { autoplay: !quiet, muted: !quiet });   // hidden until it has drawn its poster (the pages' CSS)
    iframe.addEventListener("load", () => el.classList.add("vsl-on"), { once: true });
    const sound = el.querySelector(".vsl-sound");
    const v = { el, iframe, ready: false, queue: [], playing: false, sound: quiet, autoPaused: false };

    // player.js: commands wait for the player's "ready"; events and answers come back as JSON from player.mux.com
    v.send = (method, value, listener) => {
      const msg = { context: "player.js", method };
      if (value !== undefined) msg.value = value;
      if (listener) msg.listener = listener;
      if (v.ready && iframe.contentWindow) iframe.contentWindow.postMessage(JSON.stringify(msg), PLAYER);
      else v.queue.push([method, value, listener]);
    };
    const onPlay = () => { v.playing = true; if (sound && !v.sound) sound.hidden = false; };
    addEventListener("message", (e) => {
      if (e.origin !== PLAYER || e.source !== iframe.contentWindow) return;
      let d;
      try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch (err) { return; }
      if (!d || d.context !== "player.js") return;
      if (d.event === "ready" && !v.ready) {
        v.ready = true;
        ["play", "pause", "ended"].forEach((name) => v.send("addEventListener", name, `vsl-${name}`));
        v.send("getPaused", undefined, "vsl-paused");   // autoplay may have started before the listeners
        v.queue.splice(0).forEach((args) => v.send(...args));
      } else if (d.event === "play" || (d.event === "getPaused" && d.value === false)) onPlay();
      else if (d.event === "pause" || d.event === "ended") v.playing = false;
    });
    if (sound) {
      sound.addEventListener("click", () => {
        v.sound = true;
        v.autoPaused = false;
        sound.hidden = true;
        v.send("unmute");
        v.send("play");
        iframe.focus();   // the button is gone: keyboard users carry on in the player
      });
    }
    el.append(iframe);
    el.vsl = v;
    inline.push(v);
  }

  if (frames.length && !("IntersectionObserver" in window)) frames.forEach(mount);
  else if (frames.length) {
    const near = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) { poster(en.target); near.unobserve(en.target); }
    }, { rootMargin: "100% 0px" });
    frames.forEach((el) => near.observe(el));
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        const v = en.target.vsl;
        if (!v) { if (en.intersectionRatio >= 0.4 && !(dlg && dlg.open)) mount(en.target); continue; }
        if (!en.isIntersecting && v.playing && !v.sound) { v.autoPaused = true; v.send("pause"); }
        else if (en.intersectionRatio >= 0.4 && v.autoPaused) { v.autoPaused = false; v.send("play"); }
      }
    }, { threshold: [0, 0.4] });
    frames.forEach((el) => io.observe(el));
  }

  /* ---------- In the video dialog ---------- */
  const flip =(r0, r1) => `translate(${(r0.left - r1.left).toFixed(1)}px,${(r0.top - r1.top).toFixed(1)}px) scale(${(r0.width / r1.width).toFixed(4)},${(r0.height / r1.height).toFixed(4)})`;
  const still = () => quiet || !stage.animate;

  function dialog() {
    if (dlg) return;
    dlg = document.createElement("dialog");
    dlg.className = "vt-dlg vsl-dlg";
    dlg.innerHTML = '<div class="vt-stage vt-wide vsl-stage"></div><button type="button" class="vt-x" aria-label="Close video"><svg class="ic" aria-hidden="true"><use href="#i-x"/></svg></button>';
    document.body.append(dlg);
    stage = dlg.querySelector(".vsl-stage");
    dlg.querySelector(".vt-x").addEventListener("click", close);
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
  }

  function open(src, from) {
    // no <dialog> (old browsers): Mux's own watch page, in a new tab
    if (typeof HTMLDialogElement !== "function" || !HTMLDialogElement.prototype.showModal) {
      window.open(`${PLAYER}/watch/${encodeURIComponent(src.dataset.vslDialog)}?autoplay=true&disable-mux-data=true&disable-cookies=true`, "_blank", "noopener");
      return;
    }
    dialog();
    inline.forEach((v) => { if (v.playing) { v.autoPaused = false; v.send("pause"); } });   // one video at a time
    stage.replaceChildren(playerFrame(src, { autoplay: true, muted: false }));   // the visitor asked for it: with sound
    dlg.setAttribute("aria-label", src.dataset.vslTitle || "Video");
    opener = from;
    const r0 = from.getBoundingClientRect();   // before the page's scrollbar goes
    dlg.showModal();
    html.classList.add("vt-open");
    if (!still()) {
      stage.animate([{ transform: flip(r0, stage.getBoundingClientRect()) }, { transform: "none" }], { duration: 540, easing: "cubic-bezier(.22,1,.36,1)" });
      dlg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out", pseudoElement: "::backdrop" });
    }
    dlg.querySelector(".vt-x").focus({ preventScroll: true });   // Escape closes; Tab goes on into the player
  }

  function close() {
    if (!dlg || !dlg.open) return;
    const done = () => {
      dlg.close();
      stage.replaceChildren();   // the player goes, and its sound with it
      html.classList.remove("vt-open");
      if (opener) opener.focus({ preventScroll: true });
    };
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      return done();
    }
    const r0 = opener && opener.getBoundingClientRect();
    if (!still() && r0 && r0.width && r0.bottom > 0 && r0.top < innerHeight) {
      const a = stage.animate([{ transform: "none" }, { transform: flip(r0, stage.getBoundingClientRect()) }], { duration: 380, easing: "cubic-bezier(.22,1,.36,1)" });
      dlg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, easing: "ease-out", pseudoElement: "::backdrop" });
      a.finished.then(done, done);
    } else done();
  }

  document.querySelectorAll("[data-vsl-dialog]").forEach((src) => {
    const go = (e) => open(src, e.currentTarget);
    src.querySelectorAll("[data-vsl-open]").forEach((b) => b.addEventListener("click", go));
    if (src.id) document.querySelectorAll(`[data-vsl-for="${src.id}"]`).forEach((b) => b.addEventListener("click", go));
  });
})();
