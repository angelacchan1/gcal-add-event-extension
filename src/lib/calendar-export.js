/**
 * .ics files, for Outlook, Apple Calendar, or importing many events into
 * Google Calendar at once (syllabus mode). Each event uses the same fallbacks
 * as the Calendar link, and carries its reminders (`reminders`: minutes before)
 * as alarms.
 */
(function (global) {
  "use strict";
  const ICAL = typeof require === "function" ? require("ical.js") : global.ICAL;
  const calendarUrl = typeof require === "function" ? require("./calendar-url.js") : global.SnapCal.calendarUrl;

  /**
   * Adds one event (and its alarms) to a calendar component.
   * @param {any} calendar
   * @param {Partial<EventDraft> & { reminders?: number[] | null }} event
   */
  function addEvent(calendar, event) {
    if (!calendarUrl.canOpenDirectly(event)) throw new Error("Add an event name and valid date before exporting.");
    const params = new URL(calendarUrl.buildCalendarUrl(event)).searchParams;
    const ready = calendarUrl.prepareEvent(event);
    if (ready.endTimeUnknown && !ready.allDay && !ready.endTime)
      throw new Error("Choose an end time before exporting.");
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
    item.updatePropertyWithValue("summary", ready.title);
    item.updatePropertyWithValue("description", ready.details || "");
    item.updatePropertyWithValue("location", ready.location || "");
    const rule = params.get("recur");
    if (event.recurrenceRules?.length) {
      for (const line of event.recurrenceRules) {
        if (/^(RRULE:|EXDATE[;:]|RDATE[;:])/.test(line) && !/[\r\n]/.test(line))
          item.addProperty(ICAL.Property.fromString(line));
      }
    } else if (rule?.startsWith("RRULE:")) item.updatePropertyWithValue("rrule", ICAL.Recur.fromString(rule.slice(6)));
    for (const minutes of Array.isArray(event.reminders) ? event.reminders : []) {
      const alarm = new ICAL.Component("valarm");
      alarm.updatePropertyWithValue("action", "DISPLAY");
      alarm.updatePropertyWithValue("description", params.get("text") || "Reminder");
      alarm.updatePropertyWithValue("trigger", ICAL.Duration.fromSeconds(-minutes * 60));
      item.addSubcomponent(alarm);
    }
  }

  /**
   * One .ics file holding every event.
   * @param {Array<Partial<EventDraft> & { reminders?: number[] | null }>} events
   */
  function serializeMany(events) {
    if (!Array.isArray(events) || events.length === 0) throw new Error("Nothing to export.");
    const calendar = new ICAL.Component(["vcalendar", [], []]);
    calendar.updatePropertyWithValue("version", "2.0");
    calendar.updatePropertyWithValue("prodid", "-//GCal Add Event//EN");
    for (const event of events) addEvent(calendar, event);
    return calendar.toString() + "\r\n";
  }

  /** @param {Partial<EventDraft> & { reminders?: number[] | null }} event */
  const serialize = (event) => serializeMany([event]);

  /**
   * Saves an .ics file through the browser's downloads.
   * @param {object | object[]} eventOrEvents
   * @param {string} [fileName]
   */
  function download(eventOrEvents, fileName = "event.ics") {
    const events = Array.isArray(eventOrEvents) ? eventOrEvents : [eventOrEvents];
    const url = URL.createObjectURL(new Blob([serializeMany(events)], { type: "text/calendar;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.documentElement.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const api = { serialize, serializeMany, download };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).calendarExport = api;
})(globalThis);
