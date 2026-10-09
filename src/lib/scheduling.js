(function (global) {
  "use strict";
  const zones = typeof require === "function" ? require("./time-zones.js") : global.SnapCal.timeZones;
  function alternatives(event, busy, window, zone) {
    const duration = window.end.getTime() - window.start.getTime();
    if (!(duration > 0 && duration <= 8 * 3600000) || event.repeat || event.recurrenceRules?.length) return [];
    const result = [];
    for (let offset = 30; offset <= 8 * 60 && result.length < 3; offset += 30) {
      const start = new Date(window.start.getTime() + offset * 60000);
      const end = new Date(start.getTime() + duration);
      const wall = zones.utcToZoned(start, zone);
      if (wall.date !== event.date) break;
      if (busy.some((item) => item.start < end.getTime() && item.end > start.getTime())) continue;
      const finish = zones.utcToZoned(end, zone);
      result.push({
        date: wall.date,
        startTime: wall.time,
        endDate: finish.date,
        endTime: finish.time,
        timeZone: zone,
      });
    }
    return result;
  }
  const api = { alternatives };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).scheduling = api;
})(globalThis);
