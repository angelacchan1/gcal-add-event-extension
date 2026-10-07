/**
 * Where the anonymous usage count goes: the usage server in server/ (see "Counting users" in the README).
 * Empty means the count is off and nothing is ever sent.
 *
 * Set it from the project folder with:
 *   npm run usage-server -- https://gcal-add-event-usage.<your-subdomain>.workers.dev
 */
(function (global) {
  "use strict";

  const USAGE_SERVER = "https://gcal-add-event-usage.gcal-add-event-extension.workers.dev";

  const api = { USAGE_SERVER };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).usageConfig = api;
})(globalThis);
