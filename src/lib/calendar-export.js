(function (global) {
  "use strict";
  const ICAL = typeof require === "function" ? require("ical.js") : global.ICAL;
  const calendarUrl = typeof require === "function" ? require("./calendar-url.js") : global.SnapCal.calendarUrl;
  function serialize(event) {
    if (!calendarUrl.canOpenDirectly(event)) throw new Error("Add an event name and valid date before exporting.");
    const params = new URL(calendarUrl.buildCalendarUrl(event)).searchParams;
    const calendar = new ICAL.Component(["vcalendar", [], []]);
    calendar.updatePropertyWithValue("version", "2.0");
    calendar.updatePropertyWithValue("prodid", "-//GCal Add Event//EN");
    const item = new ICAL.Component("vevent");
    calendar.addSubcomponent(item);
    item.updatePropertyWithValue("uid", `${crypto.randomUUID()}@gcal-add-event`);
    item.updatePropertyWithValue("dtstamp", ICAL.Time.fromJSDate(new Date(), true));
    const values = params.get("dates").split("/");
    ["dtstart", "dtend"].forEach((name, index) => {
      const value = values[index];
      const formatted =
        `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` +
        (value.length > 8
          ? `T${value.slice(9, 11)}:${value.slice(11, 13)}:${value.slice(13, 15)}${value.endsWith("Z") ? "Z" : ""}`
          : "");
      item.updatePropertyWithValue(name, ICAL.Time.fromString(formatted));
      if (params.get("ctz") && value.length > 8 && !value.endsWith("Z"))
        item.getFirstProperty(name).setParameter("tzid", params.get("ctz"));
    });
    item.updatePropertyWithValue("summary", params.get("text"));
    item.updatePropertyWithValue("description", params.get("details") || "");
    item.updatePropertyWithValue("location", params.get("location") || "");
    const rule = params.get("recur");
    if (rule?.startsWith("RRULE:")) item.updatePropertyWithValue("rrule", ICAL.Recur.fromString(rule.slice(6)));
    return calendar.toString() + "\r\n";
  }
  function download(event) {
    const url = URL.createObjectURL(new Blob([serialize(event)], { type: "text/calendar;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "event.ics";
    document.documentElement.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const api = { serialize, download };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).calendarExport = api;
})(globalThis);
