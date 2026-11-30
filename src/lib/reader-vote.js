/**
 * Combines what several readers found in the same text into one list of events.
 *
 * The built-in reader (src/lib/event-parser.js) is exact about the dates and times it finds; the on-device
 * AI models are better at names, places, and which events the text describes. So the AI's list decides
 * which events there are, and each detail goes to the value most readers agree on. A tie goes to the
 * built-in reader for dates and times, and to the AI for everything else. A date or time the readers
 * disagree on is flagged on the card, so the person checks it before adding.
 *
 * Pure functions, no Chrome APIs: tested in tests/reader-vote.test.js.
 */
(function (global) {
  "use strict";

  /**
   * Details where the built-in reader wins a tie, flagged when the readers disagree. Only readers that
   * found a time vote on the times; the event is all day when none did.
   */
  const WHEN_FIELDS = ["date", "startTime", "endDate", "endTime"];
  /** Details where the AI wins a tie. A reader that found none doesn't vote. */
  const WHAT_FIELDS = ["title", "location", "timeZone"];

  const FIELD_NAMES = { date: "date", startTime: "start time", endDate: "end date", endTime: "end time" };
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /** @param {unknown} text */
  const comparable = (text) =>
    String(text ?? "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  /** "17:00" → "5:00 PM", "2026-11-01" → "Nov 1, 2026", as the card's flags say them. */
  function spoken(field, value) {
    if ((field === "date" || field === "endDate") && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [year, month, day] = value.split("-").map(Number);
      return `${MONTHS[month - 1]} ${day}, ${year}`;
    }
    if (/^\d{2}:\d{2}$/.test(value)) {
      const [hours, minutes] = value.split(":").map(Number);
      return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
    }
    return String(value);
  }

  /**
   * One event's details in comparable form; undefined where this reader has no say. An AI that calls an
   * event all day votes for no time (""). The built-in reader calls anything all day when it finds no
   * time, so then it doesn't vote on times; nor on an end it only assumed (it found just a start).
   * @param {any} event
   * @param {boolean} builtin
   */
  function answers(event, builtin) {
    const timed = event.allDay !== true && Boolean(event.startTime);
    const assumedEnd = builtin && event.durationAssumed === true;
    const silent = builtin && !timed;
    return {
      title: String(event.title ?? "").trim(),
      location: String(event.location ?? "").trim(),
      timeZone: String(event.timeZone ?? "").trim(),
      date: String(event.date ?? ""),
      startTime: silent ? undefined : timed ? String(event.startTime) : "",
      endDate: assumedEnd ? undefined : String(event.endDate || event.date || ""),
      endTime: silent || assumedEnd ? undefined : timed ? String(event.endTime ?? "") : "",
    };
  }

  /** How alike two titles are: the share of words they have in common, 0–1. */
  function titleOverlap(a, b) {
    const words = (text) =>
      new Set(
        comparable(text)
          .split(" ")
          .filter((word) => word.length > 2)
      );
    const left = words(a);
    const right = words(b);
    if (!left.size || !right.size) return 0;
    let shared = 0;
    for (const word of left) if (right.has(word)) shared++;
    return shared / Math.min(left.size, right.size);
  }

  /**
   * Finds, for each event in `anchor`, the same event in `others` (or null). One event each is the same
   * event (unless `strict`); otherwise events pair by date, start time, and title, each used at most once.
   * @param {any[]} anchor
   * @param {any[]} others
   * @param {{ strict?: boolean }} [options]
   * @returns {Array<any|null>}
   */
  function pairEvents(anchor, others, { strict = false } = {}) {
    if (!strict && anchor.length === 1 && others.length === 1) return [others[0]];
    const used = new Set();
    return anchor.map((event) => {
      let best = null;
      let bestScore = 0;
      others.forEach((other, index) => {
        if (used.has(index)) return;
        const score =
          (other.date && other.date === event.date ? 2 : 0) +
          (other.date === event.date && other.startTime && other.startTime === event.startTime ? 1 : 0) +
          2 * titleOverlap(other.title, event.title);
        if (score >= 2 && score > bestScore) {
          best = index;
          bestScore = score;
        }
      });
      if (best === null) return null;
      used.add(best);
      return others[best];
    });
  }

  /**
   * The value most voters agree on, and the other values given.
   * @param {string} field
   * @param {Array<{ value: any, builtin: boolean, rank: number }>} voters rank: higher is more trusted
   */
  function vote(field, voters) {
    const isWhat = WHAT_FIELDS.includes(field);
    const counted = voters.filter((voter) => voter.value !== undefined && !(isWhat && voter.value === ""));
    if (!counted.length) return null;
    const key = (value) => (isWhat ? comparable(value) : JSON.stringify(value));
    /** @type {Map<string, typeof counted>} */
    const groups = new Map();
    for (const voter of counted) groups.set(key(voter.value), [...(groups.get(key(voter.value)) ?? []), voter]);
    const size = Math.max(...[...groups.values()].map((group) => group.length));
    const leaders = [...groups.values()].filter((group) => group.length === size);
    const preferred = (group) =>
      WHEN_FIELDS.includes(field) ? group.some((voter) => voter.builtin) : !group.some((voter) => voter.builtin);
    const trust = (group) => Math.max(...group.map((voter) => voter.rank));
    const winner =
      leaders.length === 1
        ? leaders[0]
        : leaders.sort((a, b) => Number(preferred(b)) - Number(preferred(a)) || trust(b) - trust(a))[0];
    // The most trusted voter's spelling of the winning value.
    const value = [...winner].sort((a, b) => b.rank - a.rank)[0].value;
    const others = [...groups.entries()].filter(([, group]) => group !== winner).map(([, group]) => group[0].value);
    return { value, others };
  }

  /** Whether a timed event ends after it starts. */
  function endsAfterStart(event) {
    if (event.allDay || !event.startTime || !event.endTime) return true;
    const end = `${event.endDate || event.date}T${event.endTime}`;
    return end > `${event.date}T${event.startTime}`;
  }

  /**
   * One event from several readings of it. `readings` are the AI readings (least trusted first) and the
   * built-in reader's, any of which may be null.
   * @param {any} base the anchor AI event, whose notes and wording are kept
   * @param {Array<{ event: any|null, builtin: boolean, rank: number }>} readings
   */
  function combineEvent(base, readings) {
    const present = readings.filter((reading) => reading.event);
    const read = present.map((reading) => ({ ...reading, answers: answers(reading.event, reading.builtin) }));
    const result = { ...base };
    const checks = [...(base.checks ?? [])];
    const flags = [];
    result.startTime = "";
    result.endTime = "";
    for (const field of [...WHAT_FIELDS, ...WHEN_FIELDS]) {
      const outcome = vote(
        field,
        read.map((reading) => ({ value: reading.answers[field], builtin: reading.builtin, rank: reading.rank }))
      );
      if (!outcome) continue;
      result[field] = outcome.value;
      if (WHEN_FIELDS.includes(field) && outcome.others.length) flags.push({ field, ...outcome });
    }
    result.allDay = !result.startTime;
    if (result.allDay) result.endTime = "";
    const builtin = read.find((reading) => reading.builtin);
    // Voting each detail separately can mix two readings into an end before the start. Then the dates
    // and times come together from one reader: the built-in reader's when it read this event.
    if (!endsAfterStart(result) && builtin?.answers.startTime) {
      for (const field of WHEN_FIELDS) result[field] = builtin.answers[field] ?? "";
      result.endDate ||= result.date;
    }
    // Still no sensible end: leave it out, so the card's labeled default fills it.
    if (!endsAfterStart(result)) {
      result.endTime = "";
      result.endDate = result.date;
    }
    // The AI has no way to say an event repeats; the built-in reader does.
    if (!result.repeat && builtin?.event.repeat) result.repeat = builtin.event.repeat;
    if (builtin) {
      // The built-in reader's own warnings about details it decided (say, "Check AM or PM").
      for (const check of builtin.event.checks ?? [])
        if (WHEN_FIELDS.includes(check.field) && answers(builtin.event, true)[check.field] === result[check.field])
          checks.push(check);
    }
    const dateFlagged = flags.some((flag) => flag.field === "date");
    for (const flag of flags) {
      if (result.allDay && (flag.field === "startTime" || flag.field === "endTime")) continue;
      // A one-day event's end date follows its date; one flag says it.
      if (flag.field === "endDate" && dateFlagged && result.endDate === result.date) continue;
      // A reader that gave no end didn't read a different one.
      const others = flag.others.filter((value) => value !== "");
      if (!others.length || result[flag.field] === "") continue;
      const choices = [result[flag.field], ...others].map((value) => spoken(flag.field, value));
      checks.push({
        field: flag.field,
        message: `Readers disagreed on the ${FIELD_NAMES[flag.field]}: ${choices.join(" or ")}. Check it.`,
      });
    }
    return { ...result, checks };
  }

  /**
   * Combines the readings of one capture.
   * @param {any[]} builtin the built-in reader's events
   * @param {any[][]} models each on-device model's events, least trusted first
   * @returns {{ events: any[], usedAi: boolean }} `usedAi` is false when no model found an event, and the
   *   built-in reader's events are returned as they were
   */
  function combine(builtin, models) {
    const lists = models.map((events) => (Array.isArray(events) ? events : []));
    const anchorIndex = lists.map((events) => events.length > 0).lastIndexOf(true);
    if (anchorIndex < 0) return { events: builtin, usedAi: false };
    const anchor = lists[anchorIndex];
    const others = lists.map((events, index) => ({ events, rank: index + 1 })).filter((_, i) => i !== anchorIndex);
    const anchorRank = anchorIndex + 1;
    const pairedBuiltin = pairEvents(anchor, builtin);
    const pairedOthers = others.map(({ events }) => pairEvents(anchor, events));
    const events = anchor.map((event, index) =>
      combineEvent(event, [
        ...others.map(({ rank }, model) => ({ event: pairedOthers[model][index], builtin: false, rank })),
        { event, builtin: false, rank: anchorRank },
        { event: pairedBuiltin[index], builtin: true, rank: 0 },
      ])
    );
    // An event the anchor model missed still counts when another model and the built-in reader both found it.
    const unusedBuiltin = builtin.filter((event) => !pairedBuiltin.includes(event));
    others.forEach(({ events: modelEvents, rank }, model) => {
      const missed = modelEvents.filter((event) => !pairedOthers[model].includes(event));
      const agreed = pairEvents(missed, unusedBuiltin, { strict: true });
      missed.forEach((event, index) => {
        if (!agreed[index]) return;
        unusedBuiltin.splice(unusedBuiltin.indexOf(agreed[index]), 1);
        events.push(
          combineEvent(event, [
            { event, builtin: false, rank },
            { event: agreed[index], builtin: true, rank: 0 },
          ])
        );
      });
    });
    return { events, usedAi: true };
  }

  /** Words that only say when: weekdays, months, "tomorrow", "at", "9am", "4th"… */
  const WHEN_WORD =
    /^(?:mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday|jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december|today|tonight|tomorrow|tmrw|tmr|noon|midnight|morning|afternoon|evening|this|next|at|on|from|to|until|till|the|of|am|pm|a|p|\d{1,4}(?:st|nd|rd|th|am|pm|a|p)?)$/;
  /** Words that say nothing about the event: "Reminder: office hours are Friday 3-4pm". */
  const FILLER_WORD =
    /^(?:reminder|note|dont|don|t|forget|is|are|will|be|join|us|we|re|our|in|for|an|please|come|there|it|s|hey|hi|yo)$/;
  /**
   * Title words that mean the built-in reader took more than the name: a place ("at", "in"), a choice
   * ("or"), or a whole chatty sentence ("yo we're doing maya's bday dinner").
   */
  const NOT_A_NAME_WORD = /^(?:at|in|or|i|im|we|you|us|our|my|your|they|yo|hey|hi|lets|let|doing|going|gonna)$/;
  /** Place words that are really a date: "Lucali on Oct 24 2027". */
  const DATE_WORD =
    /^(?:mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday|jan|january|feb|february|mar|march|apr|april|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december|today|tonight|tomorrow|am|pm|\d{1,2}(?:st|nd|rd|th|am|pm)|\d{4})$/;
  /** A clock time in the text: "9am", "8:16", "noon". */
  const CLOCK = /\d\s*(?:a\.?m|p\.?m)\b|\d:\d\d|\bnoon\b|\bmidnight\b/i;

  /** Whether an ISO date is a real calendar date (not Feb 30). */
  function realDate(iso) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ""));
    if (!match) return false;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return date.toISOString().slice(0, 10) === iso;
  }

  /**
   * The first step of a rules-first cascade: the built-in reader reads the text, then these checks
   * decide whether to keep its reading or escalate to an AI (Gemini, or the on-device AI). Each check
   * that fails gives a reason to escalate; with none, the reading is kept and no AI runs.
   *  - size: short text (300 characters, 6 lines) with one event. Images always escalate.
   *  - date: a real calendar date, no warnings, not a repeating event.
   *  - time: found, unless the text gives no clock time at all.
   *  - conflict: the text mentions no other date or start time ("Monday or Tuesday"; src/lib/alternatives.js).
   *  - title: a short name, not a place, a choice, or a chatty sentence ("yo we're doing…").
   *  - place: none found, or one with no date in it ("Lucali on Oct 24 2027").
   *  - leftover: every other word says when, names the place found, or is filler, so nothing is left that
   *    could be a place, a host, or other details ("in room 201" when it found no place).
   * "Study group / Thursday 7pm / Olin Library" passes every check; tests/accuracy.test.js checks that
   * every labeled sample that does is read right.
   * @param {string} text
   * @param {any[]} builtin the built-in reader's events
   * @param {{ alternatives?: any, now?: Date }} [options] `alternatives`: src/lib/alternatives.js (without
   *   it, a competing date can't be ruled out, so it always escalates); `now`: the date the built-in reader read relative to
   * @returns {{ sure: boolean, reasons: string[] }}
   */
  function builtinConfidence(text, builtin, { alternatives, now = new Date() } = {}) {
    const source = String(text ?? "").trim();
    if (!source || source.length > 300 || source.split("\n").length > 6 || builtin.length !== 1)
      return { sure: false, reasons: ["size"] };
    const [event] = builtin;
    const reasons = [];
    if (!realDate(event.date) || event.repeat || event.checks?.length) reasons.push("date");
    if ((!event.startTime || event.allDay) && CLOCK.test(source)) reasons.push("time");
    const others = alternatives?.alternativesFor({ ...event, details: source }, now);
    if (!others || others.date.length || others.startTime.length) reasons.push("conflict");
    const titleWords = comparable(event.title).split(" ").filter(Boolean);
    if (!titleWords.length || titleWords.length > 8 || titleWords.some((word) => NOT_A_NAME_WORD.test(word)))
      reasons.push("title");
    const placeWords = comparable(event.location).split(" ").filter(Boolean);
    if (placeWords.some((word) => DATE_WORD.test(word))) reasons.push("place");
    const explained = new Set([...titleWords, ...placeWords]);
    const leftover = comparable(source)
      .split(" ")
      .some((word) => word && !explained.has(word) && !WHEN_WORD.test(word) && !FILLER_WORD.test(word));
    if (leftover) reasons.push("leftover");
    return { sure: !reasons.length, reasons };
  }

  const api = { combine, pairEvents, vote, builtinConfidence };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).readerVote = api;
})(globalThis);
