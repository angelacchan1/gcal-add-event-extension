/**
 * Event details that pages publish for search engines (schema.org "Event" in
 * JSON-LD or microdata). Eventbrite, Meetup, Luma, ticket sites, and many
 * university calendars include them, with exact dates, time zones, and places.
 *
 * Pure logic: takes already-extracted objects or JSON text (see
 * content/page-events.js for reading them from the page), returns event drafts.
 */
(function (global) {
  "use strict";

  const load = (name, file) => (typeof require === "function" ? require(file) : global.SnapCal[name]);
  /** @type {typeof import("./date-parser.js")} */
  const dateParser = load("dateParser", "./date-parser.js");
  /** @type {typeof import("./time-zones.js")} */
  const timeZones = load("timeZones", "./time-zones.js");

  const MAX_EVENTS = 20;
  const MAX_DEPTH = 8;
  const MAX_DETAILS_LENGTH = 1200;
  const DEFAULT_DURATION_MINUTES = 60;
  // Event and its subtypes (MusicEvent, SocialEvent, …) plus the few subtypes not ending in "Event".
  const EVENT_TYPE = /(?:Event|^Festival|^Hackathon|^CourseInstance)$/;
  const SCHEMA_PREFIX = /^(?:https?:\/\/)?schema\.org\//i;
  const ISO_DATE_TIME =
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/i;
  const DAY_CODES = {
    sunday: "SU",
    monday: "MO",
    tuesday: "TU",
    wednesday: "WE",
    thursday: "TH",
    friday: "FR",
    saturday: "SA",
  };
  const FREQ_BY_UNIT = { D: "DAILY", W: "WEEKLY", M: "MONTHLY", Y: "YEARLY" };
  const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

  /** @param {unknown} value */
  const asArray = (value) => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);

  /** @param {unknown} node */
  const typesOf = (node) =>
    asArray(/** @type {any} */ (node)?.["@type"]).map((type) => String(type).replace(SCHEMA_PREFIX, ""));

  /** @param {unknown} node */
  const isEvent = (node) => typesOf(node).some((type) => EVENT_TYPE.test(type));

  /**
   * Plain text from a value that may hold HTML, entities, or a list.
   * @param {unknown} value
   * @returns {string}
   */
  function plainText(value) {
    const first = asArray(value).find((item) => typeof item === "string" || typeof item === "number");
    if (first === undefined) return "";
    return String(first)
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|h\d)>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name) => {
        if (name[0] === "#") {
          const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
          return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
        }
        return ENTITIES[name.toLowerCase()] ?? entity;
      })
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  /**
   * Parses JSON-LD text leniently: some sites leave raw line breaks inside strings.
   * @param {string} text
   * @returns {unknown|null}
   */
  function parseJson(text) {
    try {
      return JSON.parse(text);
    } catch {
      try {
        // Control characters (raw line breaks, tabs) are invalid in JSON strings; spaces are a safe stand-in.
        // eslint-disable-next-line no-control-regex -- matching control characters is the point here
        return JSON.parse(text.replace(/[\u0000-\u001f]+/g, " "));
      } catch {
        return null;
      }
    }
  }

  /**
   * Finds Event objects anywhere in a JSON-LD value (arrays, @graph, item lists).
   * @param {unknown} value
   * @param {object[]} found
   * @param {number} depth
   */
  function collectEvents(value, found, depth = 0) {
    if (depth > MAX_DEPTH || value === null || typeof value !== "object") return found;
    if (Array.isArray(value)) {
      value.forEach((item) => collectEvents(item, found, depth + 1));
      return found;
    }
    if (isEvent(value)) {
      found.push(value);
      return found; // sub-events are part of this event, not separate ones
    }
    for (const key of ["@graph", "itemListElement", "item", "mainEntity", "about", "event", "events"]) {
      if (key in value) collectEvents(value[key], found, depth + 1);
    }
    return found;
  }

  /**
   * Reads a schema.org date. Times with a UTC offset are converted to the
   * user's own clock; times without one are kept as written.
   *
   * @param {unknown} value
   * @param {string} userZone
   * @returns {{ date: string, time: string, floating?: boolean } | null}
   *   time is "" for date-only values; `floating` marks a time written without a zone
   */
  function parseSchemaDate(value, userZone) {
    const text = plainText(value);
    const match = ISO_DATE_TIME.exec(text);
    if (!match) return null;
    const [, year, month, day, hour, minute, second = "0", offset] = match;
    const date = `${year}-${month}-${day}`;
    const dayInstant = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(dayInstant.getTime()) || dayInstant.toISOString().slice(0, 10) !== date) return null;
    if (hour === undefined) return { date, time: "" };
    if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) return null;
    if (!offset) return { date, time: `${hour}:${minute}`, floating: true };
    if (offset.toUpperCase() !== "Z" && (Number(offset.slice(1, 3)) > 23 || Number(offset.slice(-2)) > 59)) return null;

    const offsetMinutes =
      offset.toUpperCase() === "Z"
        ? 0
        : (offset[0] === "-" ? -1 : 1) * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(-2)));
    const instant = Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second)
    );
    return timeZones.utcToZoned(instant - offsetMinutes * 60_000, userZone);
  }

  /** @param {unknown} address */
  function formatAddress(address) {
    if (typeof address === "string") return plainText(address);
    const parts = asArray(address)[0];
    if (!parts || typeof parts !== "object") return "";
    const region = [plainText(parts.addressRegion), plainText(parts.postalCode)].filter(Boolean).join(" ");
    return [plainText(parts.streetAddress), plainText(parts.addressLocality), region].filter(Boolean).join(", ");
  }

  /**
   * "Place name, street, city" for a venue, or the link for an online event.
   * @param {unknown} location
   * @returns {string}
   */
  function formatLocation(location) {
    const places = asArray(location);
    const physical = places.find((place) => typeof place === "string" || !typesOf(place).includes("VirtualLocation"));
    if (typeof physical === "string") return plainText(physical);
    if (physical) {
      const name = plainText(physical.name);
      const address = formatAddress(physical.address);
      if (name || address)
        return address && !address.startsWith(name) ? [name, address].filter(Boolean).join(", ") : address || name;
    }
    const online = places.find((place) => typesOf(place).includes("VirtualLocation"));
    return online ? plainText(online.url) : "";
  }

  /**
   * Turns a schema.org Schedule into a repeat rule.
   * @param {Record<string, any>} schedule
   * @returns {RepeatRule|null}
   */
  function scheduleToRule(schedule) {
    const frequency = /^P(\d+)([DWMY])$/i.exec(plainText(schedule.repeatFrequency));
    if (!frequency) return null;
    const byDay = asArray(schedule.byDay)
      .map((day) => DAY_CODES[String(day).replace(SCHEMA_PREFIX, "").toLowerCase()])
      .filter(Boolean);
    return {
      freq: FREQ_BY_UNIT[frequency[2].toUpperCase()],
      interval: Math.min(99, Math.max(1, Number(frequency[1]))),
      byDay: frequency[2].toUpperCase() === "W" ? byDay : [],
      until: "",
    };
  }

  /**
   * @param {Record<string, any>} node a schema.org Event
   * @param {string} userZone
   * @returns {EventDraft & { url: string, fromPage: true } | null}
   */
  function eventToDraft(node, userZone) {
    const schedule = asArray(node.eventSchedule).find((item) => item && typeof item === "object");
    const scheduleZone =
      schedule && timeZones.isValidTimeZone(plainText(schedule.scheduleTimezone))
        ? plainText(schedule.scheduleTimezone)
        : "";

    let start =
      parseSchemaDate(node.startDate, userZone) ?? (schedule ? parseSchemaDate(schedule.startDate, userZone) : null);
    if (!start) return null;
    let end = parseSchemaDate(node.endDate, userZone);
    let repeat = null;

    if (schedule) {
      repeat = scheduleToRule(schedule);
      const startTime = /^(\d{2}):(\d{2})/.exec(plainText(schedule.startTime));
      const endTime = /^(\d{2}):(\d{2})/.exec(plainText(schedule.endTime));
      if (startTime && !start.time)
        start = { date: start.date, time: `${startTime[1]}:${startTime[2]}`, floating: true };
      const lastDay = parseSchemaDate(schedule.endDate, userZone) ?? (end && end.date > start.date ? end : null);
      if (repeat && lastDay) repeat.until = lastDay.date;
      // For a series, endDate is when the series ends; one meeting ends on its start day.
      if (endTime) end = { date: start.date, time: `${endTime[1]}:${endTime[2]}` };
      else if (repeat && end) end = end.time ? { date: start.date, time: end.time } : null;
    }

    const allDay = !start.time;
    if (!allDay && end && !end.time) end = null; // a date-only end says nothing about a timed event's length
    let endDate = end?.date ?? start.date;
    const endTime = allDay ? "" : end?.time || dateParser.addMinutes(start.time, DEFAULT_DURATION_MINUTES);
    if (endDate < start.date) endDate = start.date;
    // An end at or before the start on the same day runs past midnight.
    if (!allDay && endDate === start.date && endTime <= start.time) endDate = dateParser.addDays(start.date, 1);

    const url = plainText(node.url);
    const description = plainText(node.description).slice(0, MAX_DETAILS_LENGTH);
    return {
      title: plainText(node.name).slice(0, 120),
      date: start.date,
      startTime: start.time,
      endDate,
      endTime,
      allDay,
      timeZone: scheduleZone,
      // Without a zone, the page's times are the venue's local time; the visible text may name that zone.
      floatingTime: Boolean(start.floating) && !scheduleZone,
      location: formatLocation(node.location),
      details: [description, url].filter(Boolean).join("\n\n"),
      repeat,
      url,
      fromPage: true,
    };
  }

  /**
   * All events described by the page's structured data.
   * @param {{ jsonLd?: string[], microdata?: object[] }} sources
   * @param {{ userZone?: string }} [options]
   * @returns {Array<ReturnType<typeof eventToDraft>>}
   */
  function eventsFromStructuredData({ jsonLd = [], microdata = [] }, { userZone = timeZones.browserTimeZone() } = {}) {
    const nodes = [];
    for (const text of jsonLd) collectEvents(parseJson(text), nodes);
    for (const item of microdata) collectEvents(item, nodes);

    const seen = new Set();
    const drafts = [];
    for (const node of nodes) {
      const draft = eventToDraft(node, userZone);
      if (!draft || !draft.title) continue;
      const key = `${draft.title.toLowerCase()}|${draft.date}|${draft.startTime}`;
      if (seen.has(key)) continue;
      seen.add(key);
      drafts.push(draft);
      if (drafts.length === MAX_EVENTS) break;
    }
    return drafts;
  }

  /** @param {string} text */
  const normalize = (text) =>
    String(text ?? "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  /**
   * Whether `name` appears in `text`, allowing for small differences such as
   * OCR mistakes or a shortened title (70% of its words).
   * @param {string} name
   * @param {string} text
   */
  function nameAppearsIn(name, text) {
    const wanted = normalize(name);
    const haystack = ` ${normalize(text)} `;
    if (!wanted) return false;
    if (haystack.includes(` ${wanted} `)) return true;
    const words = wanted.split(" ").filter((word) => word.length >= 3);
    if (words.length < 2) return false;
    const hits = words.filter((word) => haystack.includes(` ${word} `)).length;
    return hits / words.length >= 0.7;
  }

  /** @param {string} a @param {string} b */
  const sameEvent = (a, b) => nameAppearsIn(a, b) || nameAppearsIn(b, a);

  /**
   * The page's data wins for when and where (it's exact); the captured text
   * keeps its own notes.
   */
  function mergeDraft(textDraft, pageDraft) {
    return {
      ...textDraft,
      ...pageDraft,
      title: pageDraft.title || textDraft.title,
      location: pageDraft.location || textDraft.location,
      timeZone: pageDraft.floatingTime ? textDraft.timeZone || pageDraft.timeZone : pageDraft.timeZone,
      details: [textDraft.details, pageDraft.url].filter(Boolean).join("\n\n") || pageDraft.details,
      repeat: pageDraft.repeat ?? textDraft.repeat,
    };
  }

  /**
   * Combines events read from captured text with the page's structured data.
   *
   * @param {EventDraft[]} textDrafts drafts from the captured text (at least one)
   * @param {EventDraft[]} pageDrafts drafts from structured data
   * @param {Object} context
   * @param {string} context.capturedText
   * @param {EventDraft[]} [context.inBox] page drafts known to be inside the captured area (microdata)
   * @param {boolean} [context.restrictToCaptured] enrich captured drafts only; never add page-wide events
   * @returns {{ drafts: EventDraft[], usedPageData: boolean }}
   */
  function applyPageEvents(textDrafts, pageDrafts, { capturedText, inBox = [], restrictToCaptured = false }) {
    const relevant = [
      ...inBox,
      ...pageDrafts.filter((draft) => !inBox.includes(draft) && nameAppearsIn(draft.title, capturedText)),
    ];
    if (restrictToCaptured) {
      let usedPageData = false;
      const drafts = textDrafts.map((draft) => {
        let matches = relevant.filter((item) => sameEvent(item.title, draft.title));
        if (draft.date) matches = matches.filter((item) => item.date === draft.date);
        if (matches.length > 1 && draft.startTime)
          matches = matches.filter((item) => item.startTime === draft.startTime);
        // Repeated titles (e.g. 18 performances) are not evidence that all dates
        // were selected. Ambiguity keeps the captured draft for manual review.
        if (matches.length !== 1) return draft;
        usedPageData = true;
        return mergeDraft(draft, matches[0]);
      });
      return { drafts, usedPageData };
    }
    // An event page with one event: use it when the capture itself had no usable date (e.g. a hero image).
    if (relevant.length === 0 && pageDrafts.length === 1 && textDrafts.every((draft) => !draft.date)) {
      return { drafts: [mergeDraft(textDrafts[0], pageDrafts[0])], usedPageData: true };
    }
    if (relevant.length === 0) return { drafts: textDrafts, usedPageData: false };

    if (textDrafts.length === 1) {
      const [only] = textDrafts;
      if (relevant.length === 1) return { drafts: [mergeDraft(only, relevant[0])], usedPageData: true };
      // The capture listed several events whose dates the text alone couldn't separate.
      return { drafts: relevant.map((draft) => ({ ...draft })), usedPageData: true };
    }

    const used = new Set();
    const drafts = [];
    for (const textDraft of textDrafts) {
      const match = relevant.find((draft) => !used.has(draft) && sameEvent(draft.title, textDraft.title));
      if (match) {
        used.add(match);
        drafts.push(mergeDraft(textDraft, match));
      } else if (textDraft.date) {
        drafts.push(textDraft);
      }
    }
    drafts.push(...relevant.filter((draft) => !used.has(draft)).map((draft) => ({ ...draft })));
    return { drafts, usedPageData: true };
  }

  const api = { eventsFromStructuredData, applyPageEvents, nameAppearsIn, parseSchemaDate, plainText };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).structuredData = api;
})(globalThis);
