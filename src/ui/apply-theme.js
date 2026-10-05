/**
 * Loaded in the <head> of every extension page: adds the shared colors
 * (src/ui/theme.js) right away, then applies the saved Auto/Light/Dark choice.
 */
(function () {
  "use strict";

  const { theme, settings } = globalThis.SnapCal;
  theme.applyToPage(document);
  settings
    .createSettingsStore(chrome.storage.local)
    .get()
    .then(({ theme: choice }) => theme.setTheme(document.documentElement, choice))
    .catch(() => {
      // The system theme still applies.
    });
})();
