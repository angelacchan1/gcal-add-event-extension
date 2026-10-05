// Landing page: the demo carousel and gentle reveal-on-scroll. Everything works without it.
(function () {
  "use strict";

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const DEMO_STEP_MS = 6000;

  // ---------- Reveal on scroll (finished page when motion is reduced or this script doesn't run) ----------
  if (!reduceMotion && "IntersectionObserver" in window) {
    document.documentElement.classList.add("motion");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("visible");
          observer.unobserve(entry.target); // reveals happen once
        }
      },
      { threshold: 0.12 }
    );
    document.querySelectorAll(".reveal").forEach((element) => observer.observe(element));
  }

  // ---------- Demo carousel ----------
  const demo = document.getElementById("demo");
  if (!demo) return;
  const tabs = Array.from(demo.querySelectorAll(".demo-tab"));
  const image = document.getElementById("demo-image");
  let current = 0;
  let timer = 0;

  /** @param {number} index */
  function show(index) {
    current = (index + tabs.length) % tabs.length;
    tabs.forEach((tab, tabIndex) => {
      const selected = tabIndex === current;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      // Restart the progress bar.
      const bar = tab.querySelector(".progress i");
      if (bar) bar.replaceWith(bar.cloneNode());
    });
    image.src = tabs[current].dataset.image;
    image.alt = tabs[current].dataset.alt;
    // Replay the fade.
    image.replaceWith(image);
  }

  function schedule() {
    clearInterval(timer);
    if (reduceMotion) return;
    timer = setInterval(() => {
      if (!demo.classList.contains("paused")) show(current + 1);
    }, DEMO_STEP_MS);
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => {
      show(index);
      schedule();
    });
    tab.addEventListener("keydown", (event) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      show(current + step);
      tabs[current].focus();
      schedule();
    });
  });
  demo.addEventListener("mouseenter", () => demo.classList.add("paused"));
  demo.addEventListener("mouseleave", () => demo.classList.remove("paused"));
  demo.addEventListener("focusin", () => demo.classList.add("paused"));
  demo.addEventListener("focusout", () => demo.classList.remove("paused"));

  show(0);
  schedule();
})();
