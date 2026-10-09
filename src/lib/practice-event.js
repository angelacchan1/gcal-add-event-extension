(function (global) {
  "use strict";
  function practiceText(now = new Date()) {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const date = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
    return `Practice event\nDate: ${date}\nTime: 2:00 PM - 3:00 PM\nLocation: Online`;
  }
  if (typeof module === "object" && module.exports) module.exports = { practiceText };
  else (global.SnapCal ??= {}).practiceEvent = { practiceText };
})(globalThis);
