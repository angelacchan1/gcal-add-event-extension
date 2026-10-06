(function (global) {
  "use strict";
  const SERVER = "https://gcal-add-event-usage.gcal-add-event-extension.workers.dev";
  (global.SnapCal ??= {}).authConfig = { SERVER };
})(globalThis);
