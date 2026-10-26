/**
 * Loaded in the <head> of every extension page: adds the shared colors
 * (src/ui/theme.js) right away, then applies the saved Auto/Light/Dark choice.
 */
(function () {
  "use strict";

  const { theme, settings } = globalThis.SnapCal;
  theme.applyToPage(document);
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
