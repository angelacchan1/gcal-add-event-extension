/** RFC 5545 import through the bundled ICAL parser. Never follows URLs or sends invitations. */
(function (global) {
  "use strict";
  const ICAL = typeof require === "function" ? require("ical.js") : global.ICAL;
  const dates = typeof require === "function" ? require("./date-parser.js") : global.SnapCal.dateParser;
  const timeZones = typeof require === "function" ? require("./time-zones.js") : global.SnapCal.timeZones;
  function validZone(zone) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }
  function parse(text) {
    if (typeof text !== "string" || text.length > 2000000) throw new Error("Choose an .ics file smaller than 2 MB.");
    let calendar;
    try {
      calendar = new ICAL.Component(ICAL.parse(text));
    } catch {
      throw new Error("This file is not a readable .ics calendar.");
    }
    if (calendar.name !== "vcalendar") throw new Error("Choose a VCALENDAR .ics file.");
    const components = calendar.getAllSubcomponents("vevent");
    if (!components.length || components.length > 150) throw new Error("Import between 1 and 150 events at a time.");
    const zones = new Map(
      calendar
        .getAllSubcomponents("vtimezone")
        .map((component) => [component.getFirstPropertyValue("tzid"), new ICAL.Timezone({ component })])
    );
    const warnings = [];
    const events = components.map((component, index) => {
      if (component.hasProperty("recurrence-id"))
        throw new Error(
          `Event ${index + 1} is an edited recurrence instance. Import this file directly in Google Calendar to preserve exceptions.`
        );
      const startProperty = component.getFirstProperty("dtstart");
      const start = startProperty?.getFirstValue();
      if (!start) throw new Error(`Event ${index + 1} has no start date.`);
      const endProperty = component.getFirstProperty("dtend");
      let end = endProperty?.getFirstValue()?.clone();
      const endTimeUnknown = !start.isDate && !end && !component.hasProperty("duration");
      if (!end) {
        end = start.clone();
        const duration = component.getFirstPropertyValue("duration");
        if (duration) end.addDuration(duration);
        else end.adjust(start.isDate ? 1 : 0, start.isDate ? 0 : 1, 0, 0);
      }
      const zoneId = String(startProperty.getParameter("tzid") || (start.zone?.tzid === "UTC" ? "UTC" : ""));
      const endZoneId = endProperty
        ? String(endProperty.getParameter("tzid") || (end.zone?.tzid === "UTC" ? "UTC" : ""))
        : zoneId;
      if (start.isDate !== end.isDate) throw new Error(`Event ${index + 1} mixes all-day and timed dates.`);
      if (!start.isDate && (start.second || end.second))
        throw new Error(
          `Event ${index + 1} uses seconds. Import it directly in Google Calendar to preserve exact times.`
        );
      if (endZoneId !== zoneId) {
        if (!validZone(zoneId) || !validZone(endZoneId))
          throw new Error(
            `Event ${index + 1} mixes floating or custom time zones. Import it directly in Google Calendar.`
          );
        const instant = timeZones.zonedTimeToUtc(end.toString().slice(0, 10), end.toString().slice(11, 19), endZoneId);
        const local = timeZones.utcToZoned(instant, zoneId);
        end = ICAL.Time.fromString(`${local.date}T${local.time}:00`);
      }
      let zone = zoneId;
      let begin = start.clone();
      if (zoneId && !validZone(zoneId)) {
        const custom = zones.get(zoneId);
        if (!custom) throw new Error(`Event ${index + 1} uses an unsupported time zone: ${zoneId}.`);
        begin.zone = custom;
        end.zone = custom;
        // Custom VTIMEZONE recurrences cannot safely be reduced to UTC rules across DST.
        if (component.hasProperty("rrule"))
          throw new Error(`Event ${index + 1} repeats in a custom time zone. Import it directly in Google Calendar.`);
        begin = ICAL.Time.fromJSDate(begin.toJSDate(), true);
        end = ICAL.Time.fromJSDate(end.toJSDate(), true);
        zone = "UTC";
      }
      const date = begin.toString().slice(0, 10);
      const endDay = end.toString().slice(0, 10);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        new Date(date).toISOString().slice(0, 10) !== date ||
        end.compare(begin) <= 0
      )
        throw new Error(`Event ${index + 1} has invalid start/end dates.`);
      const recurrenceRules = ["rrule", "exdate", "rdate"].flatMap((name) =>
        component.getAllProperties(name).map((property) => property.toICALString())
      );
      if (recurrenceRules.length > 50 || recurrenceRules.some((rule) => rule.length > 2000))
        throw new Error(`Event ${index + 1} has too many recurrence exceptions.`);
      const title = String(component.getFirstPropertyValue("summary") || "").slice(0, 500);
      const allDay = begin.isDate;
      if (component.hasProperty("attendee"))
        warnings.push(`Event ${index + 1}: guest lists are not imported; no invitations will be sent.`);
      if (component.getAllSubcomponents("valarm").length)
        warnings.push(
          `Event ${index + 1}: imported alarms are not carried over. Your extension reminder settings apply.`
        );
      return {
        title,
        date,
        endDate: endTimeUnknown ? date : allDay ? dates.addDays(endDay, -1) : endDay,
        startTime: allDay ? "" : begin.toString().slice(11, 16),
        endTime: allDay || endTimeUnknown ? "" : end.toString().slice(11, 16),
        ...(endTimeUnknown ? { endTimeUnknown: true } : {}),
        allDay,
        timeZone: allDay ? "" : zone,
        location: String(component.getFirstPropertyValue("location") || "").slice(0, 500),
        details: String(component.getFirstPropertyValue("description") || "").slice(0, 8000),
        repeat: null,
        recurrenceRules,
        checks: title ? [] : [{ field: "title", message: "Add an event name." }],
      };
    });
    return { events, warnings };
  }
  const api = { parse };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).calendarImport = api;
})(globalThis);
