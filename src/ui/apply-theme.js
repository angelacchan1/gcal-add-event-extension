/**
 * Loaded in the <head> of every extension page: adds the shared colors
 * (src/ui/theme.js) right away, then applies the saved Auto/Light/Dark choice.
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

  const { theme, settings } = globalThis.SnapCal;
  theme.applyToPage(document);
  // The top bar stays out of the page's entrance, so until the font is in, it would draw in a fallback
  // font and then jump (narrower text, links shifted) when the font arrives. Hold it back until then:
  // the font is the extension's own file, so that's a few milliseconds (and never more than 400).
  const root = document.documentElement;
  root.classList.add("fonts-pending");
  const fontsIn = () => root.classList.remove("fonts-pending");
  document.fonts.load(`1em "${theme.FONT_FAMILY}"`).then(fontsIn, fontsIn);
  setTimeout(fontsIn, 400);
  // The page can be revealed before scripts in <body> run, so remember it here, in <head>, for the
  // entrance in src/ui/app-nav.js.
  globalThis.addEventListener(
    "pagereveal",
    (event) => {
      globalThis.SnapCal.revealed = { viewTransition: Boolean(/** @type {any} */ (event).viewTransition) };
    },
    { once: true }
  );
  settings
    .createSettingsStore(chrome.storage.local)
    .get()
    .then(({ theme: choice }) => theme.setTheme(document.documentElement, choice))
    .catch(() => {
      // The system theme still applies.
    });
})();
