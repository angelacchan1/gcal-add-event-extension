/**
 * The privacy page is shared by the website and the extension. Opened inside the extension, the
 * website's header (whose links point at a homepage that isn't packaged) gives way to the bar on
 * every extension page (src/ui/app-nav.js), so Home is one click away there too. On the website
 * this does nothing.
 *
 * Loaded in <head>, so the website header is hidden before the page first draws.
 */
(function () {
  "use strict";
  // Browser-created navigation transitions can be skipped during navigation or
  // when reduced motion changes. Handle their promises, not unrelated errors.
  for (const name of ["pageswap", "pagereveal"]) {
    globalThis.addEventListener(name, (event) => {
      const transition = /** @type {any} */ (event).viewTransition;
      if (!transition) return;
      transition.ready.catch(() => {});
      transition.finished.catch(() => {});
    });
  }

  if (location.protocol !== "chrome-extension:") return;
  const HOME = "../src/personal/personal.html#overview";

  document.documentElement.classList.add("in-extension");
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = "../src/ui/app-nav.css";
  document.head.append(style);

  document.addEventListener("DOMContentLoaded", () => {
    for (const link of document.querySelectorAll('a[href="index.html"], a[href^="index.html#"]')) {
      link.setAttribute("href", HOME);
    }
    const script = document.createElement("script");
    script.src = "../src/ui/app-nav.js";
    document.body.append(script);
  });
})();
