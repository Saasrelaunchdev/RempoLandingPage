// /go, the cold email page: the phone's bar at the bottom. "Get started" stays within reach once the first screen's
// button has scrolled away, and steps aside while the checkout is on screen (it would point at itself) and in the last
// section, which has its own button. The checkout itself is /start/start.mjs, the same as /start.
const bar = document.querySelector(".go-sticky");
const first = document.querySelector("[data-go-cta]");
const start = document.getElementById("start");
const last = document.querySelector(".go-final");

if (bar && first && start && "IntersectionObserver" in window) {
  const seen = new Map();
  const update = () => {
    const firstGone = seen.get(first) === false && first.getBoundingClientRect().top < 0;
    const show = firstGone && !seen.get(start) && !seen.get(last);
    bar.classList.toggle("show", show);
    // Hidden below the screen, it must not take a tap or the keyboard's focus either
    bar.inert = !show;
  };
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) seen.set(e.target, e.isIntersecting);
    update();
  });
  for (const el of [first, start, last]) if (el) io.observe(el);
}

// Any "Get started": the checkout's section takes the focus, so the keyboard and screen readers start at its first step
for (const a of document.querySelectorAll('a[href="#start"]')) {
  a.addEventListener("click", () => setTimeout(() => start && start.focus({ preventScroll: true }), 0));
}
