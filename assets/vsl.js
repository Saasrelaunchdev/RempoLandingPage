/* The sales video (the VSL): Mux's hosted player, player.mux.com, in an iframe that comes in only when the visitor
   scrolls to it. Shared by the landing page (index.html, #starting) and the Meta ads pages (/customers, after the Gap
   Report section; built by meta/tools/build.mjs from site.vsl in meta/content/site.mjs).

   The markup, on both pages:
     <div class="vsl-frame" data-vsl="PLAYBACK_ID" data-vsl-poster="POSTER_URL" data-vsl-title="TITLE">
       <button type="button" class="vsl-sound" hidden>...Tap for sound...</button>
       <noscript><iframe src="https://player.mux.com/PLAYBACK_ID?..." ...></iframe></noscript>
     </div>

   - Lazy: the poster comes in when the frame is a screen away, and nothing else loads from Mux until 40% of the frame
     is on screen (a visitor who never gets there loads none of it). Then the player comes in over the poster, shows the
     same poster, and starts with the sound off (browsers only autoplay muted), inline on phones. With reduced motion it
     does not autoplay: the poster and the player's own play button wait for a tap, with sound.
   - Private: Mux Data is off and the player sets no cookies (disable-mux-data, disable-cookies). The cookie notice
     promises that analytics run only after "Allow" (legal-src/docs/cookies.md), so Mux Data stays off until that
     notice covers it.
   - Tap for sound: while it plays muted, a button over the video turns the sound on through player.js, the player's
     own message API (https://player.mux.com/reference.md, "player.js control"), and steps aside.
   - Off screen while still muted, it pauses, and plays again when it is back. Once the sound is on, it keeps playing.
   - Chapters come from the Mux asset itself (its chapters track, media/vsl/rempo-vsl-chapters.json): the player reads
     them from the stream, so nothing here passes them. */
(() => {
  const PLAYER = "https://player.mux.com";
  const frames = document.querySelectorAll(".vsl-frame[data-vsl]");
  if (!frames.length) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  function playerUrl(el) {
    const q = new URLSearchParams();
    if (!reduce) { q.set("autoplay", "true"); q.set("muted", "true"); }
    const poster = el.dataset.vslPoster;
    if (poster) q.set("poster", new URL(poster, location.href).href);   // the player needs a full URL
    q.set("disable-mux-data", "true");
    q.set("disable-cookies", "true");
    return `${PLAYER}/${encodeURIComponent(el.dataset.vsl)}?${q}`;
  }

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
    const iframe = document.createElement("iframe");
    iframe.className = "vsl-player";   // hidden until it has drawn its poster (the pages' CSS), so no black flash
    iframe.src = playerUrl(el);
    iframe.title = el.dataset.vslTitle || "";
    iframe.allow = "accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture";
    iframe.allowFullscreen = true;
    // player.js answers only the page its referrer names: keep the origin in the referrer, whatever the page's policy
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    iframe.addEventListener("load", () => el.classList.add("vsl-on"), { once: true });
    const sound = el.querySelector(".vsl-sound");
    const v = { el, iframe, ready: false, queue: [], playing: false, sound: reduce, autoPaused: false };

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
  }

  if (!("IntersectionObserver" in window)) { frames.forEach(mount); return; }
  const near = new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { poster(en.target); near.unobserve(en.target); }
  }, { rootMargin: "100% 0px" });
  frames.forEach((el) => near.observe(el));
  const io = new IntersectionObserver((entries) => {
    for (const en of entries) {
      const v = en.target.vsl;
      if (!v) { if (en.intersectionRatio >= 0.4) mount(en.target); continue; }
      if (!en.isIntersecting && v.playing && !v.sound) { v.autoPaused = true; v.send("pause"); }
      else if (en.intersectionRatio >= 0.4 && v.autoPaused) { v.autoPaused = false; v.send("play"); }
    }
  }, { threshold: [0, 0.4] });
  frames.forEach((el) => io.observe(el));
})();
