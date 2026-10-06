(function (global) {
  "use strict";
  const categories = typeof require === "function" ? require("./categories.js") : global.SnapCal.categories;
  const STORAGE_KEY = "personalDashboard";

  function sanitize(raw) {
    const value = raw && typeof raw === "object" ? raw : {};
    return {
      name: typeof value.name === "string" ? value.name.trim().slice(0, 40) : "",
      goal: Number.isInteger(value.goal) && value.goal >= 1 && value.goal <= 100 ? value.goal : 5,
      category: value.category === "all" || categories.isValidCategory(value.category) ? value.category : "all",
    };
  }

  function isoDay(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function weekDays(now, offset = 0) {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7) + offset * 7);
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return isoDay(date);
    });
  }

  const api = { STORAGE_KEY, sanitize, isoDay, weekDays };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).personalDashboard = api;
})(globalThis);
