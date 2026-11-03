/**
 * One-click add: talks to the Google Calendar API with the user's own Google
 * access token (granted on the settings page). Requests go straight from this
 * browser to Google; nothing passes through the extension's server.
 *
 * Used by the background worker. `fetch` is injectable so tests run offline.
 */
(function (global) {
  "use strict";

  const load = (name, file) => (typeof require === "function" ? require(file) : global.SnapCal[name]);
  /** @type {typeof import("./calendar-url.js")} */
  const calendarUrl = load("calendarUrl", "./calendar-url.js");
  /** @type {typeof import("./recurrence.js")} */
  const recurrence = load("recurrence", "./recurrence.js");
  /** @type {typeof import("./date-parser.js")} */
  const dateParser = load("dateParser", "./date-parser.js");
  /** @type {typeof import("./time-zones.js")} */
  const timeZones = load("timeZones", "./time-zones.js");
  /** @type {typeof import("./reminders.js")} */
  const reminders = load("reminders", "./reminders.js");
  const eventLinks = load("eventLinks", "./event-links.js");

  const API_BASE = "https://www.googleapis.com/calendar/v3";
  const USER_INFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";
  // Add events, and list calendars to pick one. "email" shows who's connected.
  const SCOPES = Object.freeze([
    "openid",
    "email",
    "profile",
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  ]);
  const MAX_DESCRIPTION_LENGTH = 8000;
  const MAX_CONFLICTS = 5;
  const REQUEST_TIMEOUT_MS = 15000;

  /** Google Calendar's event colors, with the names its own menu uses. */
  const EVENT_COLORS = Object.freeze([
    { id: "1", name: "Lavender", hex: "#7986cb" },
    { id: "2", name: "Sage", hex: "#33b679" },
    { id: "3", name: "Grape", hex: "#8e24aa" },
    { id: "4", name: "Flamingo", hex: "#e67c73" },
    { id: "5", name: "Banana", hex: "#f6bf26" },
    { id: "6", name: "Tangerine", hex: "#f4511e" },
    { id: "7", name: "Peacock", hex: "#039be5" },
    { id: "8", name: "Graphite", hex: "#616161" },
    { id: "9", name: "Blueberry", hex: "#3f51b5" },
    { id: "10", name: "Basil", hex: "#0b8043" },
    { id: "11", name: "Tomato", hex: "#d50000" },
  ]);

  /** A failure with a message a person can act on, and a code the caller can branch on. */
  class CalendarError extends Error {
    /**
     * @param {string} message
     * @param {"auth"|"scope"|"setup"|"not-found"|"busy"|"network"|"invalid"|"other"|"exists"|"changed"} code
     */
    constructor(message, code) {
      super(message);
      this.name = "CalendarError";
      this.code = code;
    }
  }

  /**
   * The Calendar API's event resource for a card's event.
   * @param {Partial<EventDraft>} event
   * @param {{ timeZone: string, colorId?: string, reminders?: number[] | null }} options
   *   timeZone: the user's zone, used when the event doesn't name one
   */
  function eventResource(event, { timeZone, colorId = "", reminders: reminderList = null }) {
    const ready = calendarUrl.prepareEvent(eventLinks.withMeetingLinks(event));
    if (ready.endTimeUnknown && !ready.allDay && !ready.endTime)
      throw new CalendarError("Choose an end time before saving.", "invalid");
    if (!ready.date) throw new CalendarError("Pick a date before adding.", "invalid");
    const zone = ready.timeZone || timeZone;

    /** @type {Record<string, any>} */
    const resource = {
      summary: ready.title,
      start: ready.allDay ? { date: ready.date } : { dateTime: `${ready.date}T${ready.startTime}:00`, timeZone: zone },
      // All-day end dates are exclusive in the API, as in the link.
      end: ready.allDay
        ? { date: dateParser.addDays(ready.endDate || ready.date, 1) }
        : { dateTime: `${ready.endDate}T${ready.endTime}:00`, timeZone: zone },
      reminders: reminders.toResource(reminderList),
    };
    if (ready.location) resource.location = ready.location;
    if (ready.details) resource.description = ready.details.slice(0, MAX_DESCRIPTION_LENGTH);
    if (Array.isArray(event.recurrenceRules) && event.recurrenceRules.length) {
      resource.recurrence = event.recurrenceRules
        .filter(
          (line) => typeof line === "string" && /^(RRULE:|EXDATE[;:]|RDATE[;:])/.test(line) && !/[\r\n]/.test(line)
        )
        .slice(0, 50);
    }
    if (ready.repeat && !resource.recurrence) {
      resource.recurrence = [
        recurrence.toRRule(ready.repeat, { date: ready.date, allDay: ready.allDay, timeZone: zone }),
      ];
    }
    if (EVENT_COLORS.some((color) => color.id === colorId)) resource.colorId = colorId;
    return resource;
  }

  /**
   * When an event starts and ends, as instants, for the conflict check.
   * @param {Partial<EventDraft>} event
   * @param {string} timeZone the user's zone
   * @returns {{ start: Date, end: Date } | null} null for all-day events (they don't conflict)
   */
  function eventWindow(event, timeZone) {
    const ready = calendarUrl.prepareEvent(event);
    if (!ready.date || ready.allDay) return null;
    const zone = ready.timeZone || timeZone;
    return {
      start: timeZones.zonedTimeToUtc(ready.date, ready.startTime, zone),
      end: timeZones.zonedTimeToUtc(ready.endDate, ready.endTime, zone),
    };
  }

  /**
   * Turns an API failure into a CalendarError.
   * @param {number} status
   * @param {any} body
   */
  function errorFor(status, body) {
    if (status === 409) return new CalendarError("This event ID already exists.", "exists");
    if (status === 412)
      return new CalendarError("This event changed in Google Calendar. Reload it before updating.", "changed");
    const reason = body?.error?.errors?.[0]?.reason ?? body?.error?.status ?? "";
    if (status === 401)
      return new CalendarError("Google Calendar access expired. Connect it again in Settings.", "auth");
    if (status === 403 && /accessNotConfigured|SERVICE_DISABLED/i.test(reason + JSON.stringify(body ?? {}))) {
      return new CalendarError(
        "One-click add isn't switched on for this extension yet (the Google Calendar API is off). Use “Open in Calendar” for now.",
        "setup"
      );
    }
    if (status === 403 && /insufficient|forbidden/i.test(reason)) {
      return new CalendarError(
        "Google Calendar didn't allow this. Connect it again in Settings and allow access.",
        "scope"
      );
    }
    if (status === 404 || status === 410)
      return new CalendarError("That calendar or event wasn't found. Pick another calendar in Settings.", "not-found");
    if (status === 429 || status >= 500 || /rateLimit/i.test(reason)) {
      return new CalendarError("Google Calendar is busy. Try again in a moment.", "busy");
    }
    if (status === 400)
      return new CalendarError(
        "Google Calendar couldn't use this event's details. Check the date and time.",
        "invalid"
      );
    return new CalendarError(`Google Calendar answered ${status}.`, "other");
  }

  /**
   * @param {typeof fetch} fetchImpl
   * @param {string} token
   * @param {string} url
   * @param {{ method?: string, body?: unknown, headers?: Record<string, string> }} [options]
   */
  async function call(fetchImpl, token, url, { method = "GET", body, headers = {} } = {}) {
    let response;
    try {
      response = await fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      global.SnapCal?.serviceHealth?.report("calendar", 0);
      throw new CalendarError("Couldn't reach Google Calendar. Check your connection and try again.", "network");
    }
    if (!response.ok) {
      global.SnapCal?.serviceHealth?.report("calendar", response.status);
      throw errorFor(response.status, await response.json().catch(() => null));
    }
    return response.status === 204 ? null : response.json();
  }

  /** @param {string} calendarId */
  const calendarPath = (calendarId) => `${API_BASE}/calendars/${encodeURIComponent(calendarId || "primary")}`;

  /**
   * @param {{ fetchImpl?: typeof fetch, base?: string, userInfoUrl?: string }} [options]
   *   base and userInfoUrl: tests point them at a local stand-in
   */
  function createClient({
    fetchImpl = (input, init) => fetch(input, init),
    base = API_BASE,
    userInfoUrl = USER_INFO_URL,
  } = {}) {
    const pathFor = (calendarId) => calendarPath(calendarId).replace(API_BASE, base);
    const eventPath = (calendarId, id) => `${pathFor(calendarId)}/events/${encodeURIComponent(id)}`;
    const getEvent = (token, calendarId, id) => call(fetchImpl, token, eventPath(calendarId, id));

    return {
      /**
       * @param {string} token
       * @param {string} calendarId
       * @param {Record<string, any>} resource
       * @returns {Promise<{ id: string, htmlLink: string, calendarId: string }>}
       */
      async insertEvent(token, calendarId, resource) {
        let created;
        try {
          created = await call(fetchImpl, token, `${pathFor(calendarId)}/events`, { method: "POST", body: resource });
        } catch (error) {
          if (
            error.code !== "exists" ||
            !resource.id ||
            resource.extendedProperties?.private?.gcalAddEvent !== resource.id
          )
            throw error;
          created = await getEvent(token, calendarId, resource.id);
          if (created.status === "cancelled" || created.extendedProperties?.private?.gcalAddEvent !== resource.id)
            throw error;
        }
        if (!created?.id) throw new CalendarError("Google Calendar sent something unexpected.", "other");
        return {
          id: String(created.id),
          htmlLink: String(created.htmlLink ?? ""),
          calendarId: calendarId || "primary",
        };
      },
      getEvent,
      async busyWindow(token, calendarIds, { start, end }, zone) {
        const busy = [];
        for (const calendarId of [...new Set(calendarIds)]) {
          let pageToken = "";
          for (let page = 0; page < 3; page++) {
            const query = new URLSearchParams({
              timeMin: start.toISOString(),
              timeMax: end.toISOString(),
              singleEvents: "true",
              maxResults: "1000",
              ...(pageToken ? { pageToken } : {}),
            });
            const response = await call(fetchImpl, token, `${pathFor(calendarId)}/events?${query}`);
            for (const item of response.items || []) {
              if (
                item.status === "cancelled" ||
                item.transparency === "transparent" ||
                item.attendees?.some((person) => person.self && person.responseStatus === "declined")
              )
                continue;
              const instant = (point) =>
                point?.dateTime
                  ? Date.parse(point.dateTime)
                  : point?.date
                    ? timeZones.zonedTimeToUtc(point.date, "00:00", zone).getTime()
                    : NaN;
              const a = instant(item.start);
              const b = instant(item.end);
              if (!Number.isFinite(a) || !Number.isFinite(b))
                throw new CalendarError(
                  "Calendar returned an unreadable busy time. No free-time suggestions are available.",
                  "other"
                );
              busy.push({ start: a, end: b });
            }
            pageToken = response.nextPageToken;
            if (!pageToken) break;
            if (page === 2)
              throw new CalendarError(
                "Too many busy events to check safely. Choose a time in Google Calendar.",
                "busy"
              );
          }
        }
        return busy;
      },
      async updateEvent(token, calendarId, id, resource, etag) {
        if (!etag) throw new CalendarError("Reload the event before updating.", "changed");
        return call(fetchImpl, token, eventPath(calendarId, id), {
          method: "PATCH",
          body: resource,
          headers: { "If-Match": etag },
        });
      },
      async findDuplicates(token, calendarId, event, zone) {
        const ready = calendarUrl.prepareEvent(event);
        const start = timeZones.zonedTimeToUtc(ready.date, "00:00", ready.timeZone || zone);
        const end = timeZones.zonedTimeToUtc(dateParser.addDays(ready.date, 1), "00:00", ready.timeZone || zone);
        const query = new URLSearchParams({
          q: ready.title,
          timeMin: start.toISOString(),
          timeMax: end.toISOString(),
          singleEvents: "true",
          maxResults: "100",
        });
        const body = await call(fetchImpl, token, `${pathFor(calendarId)}/events?${query}`);
        const name = (text) =>
          String(text || "")
            .normalize("NFKC")
            .trim()
            .toLowerCase()
            .replace(/\s+/g, " ");
        return (body.items || [])
          .filter((item) => item.status !== "cancelled" && name(item.summary) === name(ready.title))
          .map((item) => ({ id: item.id, htmlLink: item.htmlLink || "", title: item.summary }));
      },

      /**
       * @param {string} token
       * @param {string} calendarId
       * @param {string} eventId
       */
      async deleteEvent(token, calendarId, eventId) {
        try {
          await call(fetchImpl, token, `${pathFor(calendarId)}/events/${encodeURIComponent(eventId)}`, {
            method: "DELETE",
          });
        } catch (error) {
          // Already gone counts as undone.
          if (!(error instanceof CalendarError && error.code === "not-found")) throw error;
        }
      },

      /**
       * Calendars the user can add events to, their main one first.
       * @param {string} token
       * @returns {Promise<Array<{ id: string, name: string, color: string, primary: boolean }>>}
       */
      async listCalendars(token) {
        const body = await call(fetchImpl, token, `${base}/users/me/calendarList?minAccessRole=writer&maxResults=100`);
        const items = Array.isArray(body?.items) ? body.items : [];
        return items
          .filter((item) => typeof item?.id === "string")
          .map((item) => ({
            id: item.id,
            name: String(item.summaryOverride || item.summary || item.id).slice(0, 120),
            color: /^#[0-9a-f]{6}$/i.test(item.backgroundColor) ? item.backgroundColor : "#039be5",
            primary: item.primary === true,
          }))
          .sort((a, b) => Number(b.primary) - Number(a.primary) || a.name.localeCompare(b.name));
      },

      /**
       * Busy events overlapping a window: not cancelled, not free, not declined, not all-day.
       * @param {string} token
       * @param {string[]} calendarIds
       * @param {{ start: Date, end: Date }} window
       * @returns {Promise<Array<{ title: string, start: string, end: string }>>}
       */
      async findConflicts(token, calendarIds, { start, end }) {
        const lists = await Promise.all(
          [...new Set(calendarIds.filter(Boolean))].map(async (calendarId) => {
            const query = new URLSearchParams({
              timeMin: start.toISOString(),
              timeMax: end.toISOString(),
              singleEvents: "true",
              orderBy: "startTime",
              maxResults: "10",
            });
            const body = await call(fetchImpl, token, `${pathFor(calendarId)}/events?${query}`);
            return Array.isArray(body?.items) ? body.items : [];
          })
        );
        const seen = new Set();
        return lists
          .flat()
          .filter((item) => {
            const key = item?.id ?? `${item?.summary}|${item?.start?.dateTime}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          })
          .filter(
            (item) =>
              item?.status !== "cancelled" &&
              item?.transparency !== "transparent" &&
              item?.start?.dateTime &&
              !item?.attendees?.some((person) => person.self && person.responseStatus === "declined")
          )
          .map((item) => ({
            title: String(item.summary ?? "").slice(0, 120),
            start: item.start.dateTime,
            end: item.end?.dateTime ?? "",
          }))
          .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
          .slice(0, MAX_CONFLICTS);
      },

      /**
       * Who's connected, for the settings page.
       * @param {string} token
       * @returns {Promise<string>} the email address
       */
      async connectedEmail(token) {
        const body = await call(fetchImpl, token, userInfoUrl);
        return typeof body?.email === "string" ? body.email : "";
      },
    };
  }

  /**
   * "You have Chem lab then (3:00–4:15 PM)." for the card.
   * @param {Array<{ title: string, start: string, end: string }>} conflicts
   * @param {{ timeZone?: string, locale?: string }} [options]
   */
  function conflictMessage(conflicts, { timeZone, locale = "en-US" } = {}) {
    if (!conflicts.length) return "";
    const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone });
    const [first] = conflicts;
    const name = first.title ? `“${first.title}”` : "another event";
    const span = first.end
      ? `${time.format(new Date(first.start))}–${time.format(new Date(first.end))}`
      : time.format(new Date(first.start));
    const others = conflicts.length - 1;
    const extra = others > 0 ? ` and ${others} other ${others === 1 ? "event" : "events"}` : "";
    return `You have ${name}${extra} then (${span}).`;
  }

  const api = {
    API_BASE,
    SCOPES,
    EVENT_COLORS,
    CalendarError,
    eventResource,
    eventWindow,
    errorFor,
    createClient,
    conflictMessage,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).googleCalendar = api;
})(globalThis);
