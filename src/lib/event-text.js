/**
 * Finds an event's title and place in free text: emails, flyers, captions,
 * syllabus lines, and schedules. Pure logic, measured against the accuracy
 * test set (npm run accuracy).
 */
(function (global) {
  "use strict";

  /** @type {typeof import("./date-parser.js")} */
  const dateParser = typeof require === "function" ? require("./date-parser.js") : global.SnapCal.dateParser;

  const MAX_TITLE_LENGTH = 120;

  // ---------- Recognizing date and time words ----------

  const MONTH_TOKEN = new RegExp(`^${dateParser.MONTH_PATTERN}$`, "i");
  const WEEKDAY_TOKEN = new RegExp(
    `^(?:${dateParser.WEEKDAY_PATTERN}|(?:sun|mon|tues|wednes|thurs|fri|satur)days)$|^(?:sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:\\/(?:sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat))+$`,
    "i"
  );
  const NUMBER_TOKEN = /^\d{1,4}$/;
  // Course-schedule day codes ("Lecture MWF 10:10am", "Lab TTh"), as in recurrence.js.
  const DAY_CODE_TOKEN = /^(?:MWF|TTh|TuTh)$/;
  // A real date or time on its own.
  const STRONG_DATE_TOKEN = new RegExp(
    [
      "^\\d{1,2}(?::\\d{2})?(?:am|pm|a\\.m\\.?|p\\.m\\.?)$",
      "^\\d{1,2}(?::\\d{2})?(?:am|pm)?[-–—]\\d{1,2}(?::\\d{2})?(?:am|pm)?$",
      "^\\d{1,2}:\\d{2}(?:[-–—]\\d{1,2}:\\d{2})?$",
      "^\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?$",
      "^\\d{1,2}\\.\\d{1,2}\\.\\d{2,4}$",
      "^\\d{4}-\\d{2}-\\d{2}$",
      "^\\d{1,2}(?:st|nd|rd|th)$",
      "^(?:am|pm|a\\.m\\.?|p\\.m\\.?|noon|midnight|today|tonight|tomorrow|tmrw|tmr|tomorow|2morrow)$",
    ].join("|"),
    "i"
  );
  // Words that sit between dates and times ("from 4 to 5:30 PM", "Oct 18 by 11:59").
  const CONNECTOR_TOKEN =
    /^(?:[-–—·|@&/~]+|at|on|from|to|until|till|through|thru|every|each|this|next|first|second|third|fourth|last|and|the|of|for|by|between|starting|beginning|daily|weekly|monthly|biweekly|other|days|weeks|month|months|et|est|edt|ct|cst|cdt|mt|mst|mdt|pt|pst|pdt|utc|gmt|eastern|central|pacific|mountain|time)$/i;

  /**
   * @param {string} token
   * @returns {"strong"|"month"|"number"|"weekday"|"connector"|"word"}
   */
  function classifyToken(token) {
    let bare = token.replace(/^[([{"'“‘]+|[)\]}"'”’,;:!?]+$/g, "");
    if (!/^[ap]\.m\.$/i.test(bare)) bare = bare.replace(/\.$/, "");
    if (!bare) return "connector";
    if (STRONG_DATE_TOKEN.test(bare) || DAY_CODE_TOKEN.test(bare)) return "strong";
    if (MONTH_TOKEN.test(bare)) return "month";
    if (NUMBER_TOKEN.test(bare)) return "number";
    if (WEEKDAY_TOKEN.test(bare)) return "weekday";
    return CONNECTOR_TOKEN.test(bare) ? "connector" : "word";
  }

  // The longest date-and-time run there is ("Friday, October 16, 2026 from 7:30 to 9:00 PM ET" is 11 tokens).
  // Looking no further keeps long runs of numbers (a timetable, a spreadsheet) fast.
  const MAX_DATE_RUN = 16;

  /**
   * How many tokens at the start are a date or time ("Fri, Oct 16 · 7pm"),
   * or 0 when they aren't. A run only counts when it names a real date or
   * time, so "Taco Tuesday" and "Top 10" keep their words.
   * @param {string[]} tokens
   * @param {number} [start] where in `tokens` to look
   * @returns {number}
   */
  function dateRunLength(tokens, start = 0) {
    const kinds = [];
    for (let index = start; index < tokens.length && kinds.length < MAX_DATE_RUN; index += 1) {
      const kind = classifyToken(tokens[index]);
      if (kind === "word") break;
      kinds.push(kind);
    }
    const words = tokens
      .slice(start, start + kinds.length)
      .map((token) => token.toLowerCase().replace(/[^a-z0-9]/g, ""));
    // A clock hour without am/pm ("Friday at 7"), not a year or a count ("Super Saturday 2026").
    const isHour = (word) => /^\d{1,2}$/.test(word) && Number(word) >= 1 && Number(word) <= 12;
    const isDate =
      kinds.includes("strong") ||
      (kinds.includes("month") && kinds.includes("number")) ||
      kinds.some(
        (kind, index) =>
          kind === "weekday" &&
          // "this Friday", "next Tue", "last Thursday (of every month)", "on Friday"
          (["this", "next", "first", "second", "third", "fourth", "last", "on"].includes(words[index - 1]) ||
            // "Friday at 7", "Fri 7"
            words.slice(index + 1).some((word, offset) => kinds[index + 1 + offset] === "number" && isHour(word)))
      );
    // Trailing connectors ("Oct 16 at") belong to whatever follows, not to the date.
    let length = isDate ? kinds.length : 0;
    while (length > 0 && kinds[length - 1] === "connector") length -= 1;
    return length;
  }

  // ---------- Cleaning up a title ----------

  const EMOJI = /\p{Extended_Pictographic}|\u{FE0F}|\u{200D}|\u{20E3}/gu;
  const TRAILING_FILLER =
    /(?:\s+(?:is|are|will|be|on|at|from|by|this|next|starting|beginning|in|to|@|the|meets))+\s*$/i;
  // A month left over from a date column beside the title ("OCT" above "16" reads as "Oct Jazz on the Quad").
  // Only abbreviations: full names start real titles ("May Day Parade", "March Madness").
  const LEADING_MONTH_ABBREVIATION = /^(?:jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.?\s+(?=\p{Lu})/iu;

  /** "PUMPKIN CARVING NIGHT" → "Pumpkin Carving Night" (short words stay as they are). */
  function titleCase(text) {
    return text.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase());
  }

  /**
   * @param {string} text
   * @returns {string}
   */
  function tidyTitle(text) {
    let title = text
      .replace(EMOJI, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^[\s,;:·|•~@\-–—!?]+|[\s,;:·|•~@\-–—(]+$/g, "")
      .replace(/[!?.]+$/g, "")
      .replace(TRAILING_FILLER, "")
      .replace(LEADING_MONTH_ABBREVIATION, "")
      .trim();
    const letters = title.replace(/[^\p{L}]/gu, "");
    if (letters.length > 3 && letters === letters.toUpperCase() && /\s/.test(title)) title = titleCase(title);
    if (/^\p{Ll}/u.test(title)) title = title[0].toUpperCase() + title.slice(1);
    return title;
  }

  /**
   * True when text has nothing but date/time words ("Fri, Oct 16 · 7-9pm").
   * @param {string} text
   */
  function isOnlyDateOrTime(text) {
    const tokens = text
      .replace(EMOJI, " ")
      .split(/[\s,·|•]+/)
      .filter(Boolean);
    return tokens.length === 0 || tokens.every((token) => classifyToken(token) !== "word");
  }

  // ---------- Splitting a line into parts ----------

  // Separators inside a title ("Study group – CS 2110 review", "Webinar: Intro to ML")…
  const TITLE_SEPARATOR = /^(?:\s+[—–-]\s+|:\s+)$/;
  // …and between the title and other details ("Fall Mixer · Oct 16 · Barton Hall").
  const PART_SPLITTER = /(\s+[—–-]\s+|:\s+|\s+[·•~|]\s+|\s*\|\s*|,\s+|\s+\/\s+)/;
  const PART_LABEL =
    /^(?:doors|show|starts?|begins?|ends?|time|when|date|where|location|venue|due|deadline|rsvp)\b\s*:?/i;

  /**
   * @param {string} line
   * @returns {Array<{ text: string, separator: string }>}
   */
  function splitParts(line) {
    const pieces = line.split(PART_SPLITTER);
    const parts = [{ text: pieces[0], separator: "" }];
    for (let index = 1; index < pieces.length; index += 2) {
      parts.push({ text: pieces[index + 1] ?? "", separator: pieces[index] });
    }
    return parts.filter((part) => part.text.trim());
  }

  /**
   * The words of a part before any date or time in it, without a leading date.
   * @param {string} text
   * @returns {{ words: string, startsWithDate: boolean, cut: boolean }}
   */
  function wordsBeforeDate(text) {
    const tokens = text.replace(EMOJI, " ").split(/\s+/).filter(Boolean);
    const lead = dateRunLength(tokens);
    const rest = tokens.slice(lead);
    for (let index = 1; index < rest.length; index += 1) {
      if (dateRunLength(rest, index) > 0) {
        return { words: rest.slice(0, index).join(" "), startsWithDate: lead > 0, cut: true };
      }
    }
    return { words: rest.join(" "), startsWithDate: lead > 0, cut: false };
  }

  /** @param {string} text */
  const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  /**
   * The event's name from one line, without the dates, times, and place
   * around it: "Midterm Exam 1 — Tuesday, Oct 13, 7:30 PM, Statler Auditorium" → "Midterm Exam 1".
   *
   * @param {string} line
   * @param {string} [location] a place found elsewhere, removed from the line first
   * @returns {string}
   */
  function titleFromLine(line, location = "") {
    let text = line.replace(/^\s*(?:event|title|what)\s*:\s*/i, "");
    if (location) {
      // Only where the line says where ("… at Barton Hall", "(Zoom: …)", ", Upson 106"), not
      // where the place is the subject ("The Writing Center will be closed…").
      text = text.replace(
        new RegExp(
          `(?:\\s*(?:\\bat|\\bin|@)\\s+(?:the\\s+)?|\\s*\\(\\s*(?:zoom\\s*:\\s*)?|\\s*[,·|•—–]\\s*)${escapeRegExp(location)}\\)?`,
          "i"
        ),
        " "
      );
    }
    const isLocation = (candidate) => Boolean(location) && tidyTitle(candidate) === tidyTitle(location);

    const collected = [];
    for (const part of splitParts(text)) {
      const isTitleSeparator = TITLE_SEPARATOR.test(part.separator);
      if (collected.length > 0 && !isTitleSeparator) break;
      if (PART_LABEL.test(part.text.trim()) && isOnlyDateOrTime(part.text.trim().replace(PART_LABEL, ""))) {
        if (collected.length > 0) break;
        continue;
      }
      const { words, startsWithDate, cut } = wordsBeforeDate(part.text);
      const candidate = tidyTitle(words);
      if (collected.length > 0 && startsWithDate) break;
      if (candidate.length < 2 || isOnlyDateOrTime(candidate) || isLocation(candidate)) {
        if (collected.length > 0) break;
        continue;
      }
      collected.push({ separator: part.separator, text: candidate });
      if (cut) break;
    }
    return tidyTitle(collected.map((part, index) => (index ? part.separator : "") + part.text).join(""));
  }

  // Lines that are never the event's name.
  const BOILERPLATE_LINE = new RegExp(
    [
      "^(?:hi|hello|hey|dear|greetings|good\\s+(?:morning|afternoon|evening))\\b.{0,40}$",
      "^(?:save\\s+the\\s+date|reminder|announcement|upcoming(?:\\s+events?)?|don'?t\\s+miss(?:\\s+(?:it|this|out))?|new|update|fyi|psa|this\\s+(?:month|week)|events?)[\\s!:.]*$",
      "^(?:best|thanks|thank\\s+you|cheers|regards|sincerely|warmly|see\\s+you(?:\\s+there)?|xoxo|-+)[\\s,!.]*.{0,30}$",
      // Small print on flyers: "Co-Sponsored by", "Presented by the Cornell SA".
      "^(?:co-?\\s*)?(?:sponsored|presented|hosted|organized|organised|brought\\s+to\\s+you)\\s+by\\b.{0,60}$",
      "^in\\s+(?:partnership|collaboration|association)\\s+with\\b.{0,60}$",
    ].join("|"),
    "i"
  );
  const FIELD_LABEL = /^\s*(?:when|date|time|location|where|venue|address|room)\s*:/i;

  // Sentences that name the event: "Join us for the Fall Career Fair on …".
  const STOP =
    "(?=\\s+(?:on|at|this|next|tomorrow|tmrw|tonight|today|from|in|starting|beginning|is|are)\\b|[.!?,;\\n]|$)";
  const SENTENCE_PATTERNS = [
    new RegExp(
      `\\bjoin\\s+(?:us|me|[^.!?\\n]{1,40}?)\\s+for\\s+(?:a|an|the|our|this|some)?\\s*([^.!?\\n]{3,80}?)${STOP}`,
      "i"
    ),
    new RegExp(`\\binvites?\\s+you\\s+to\\s+(?:a|an|the|our|its|their)?\\s*([^.!?\\n]{3,80}?)${STOP}`, "i"),
    new RegExp(
      `\\b(?:you(?:'re|\\s+are)\\s+invited\\s+to|come\\s+(?:out\\s+)?to|don'?t\\s+miss)\\s+(?:a|an|the|our)?\\s*([^.!?\\n]{3,80}?)${STOP}`,
      "i"
    ),
    new RegExp(
      `^\\s*reminder\\s*[:\\-–]\\s*(?:your|the|a|an|our)?\\s*([^.!?\\n]{3,80}?)${STOP.replace("|is|are", "|is|are|starts?|begins?")}`,
      "im"
    ),
  ];

  /**
   * Picks the event's name.
   * @param {string[]} lines
   * @param {string} location
   * @param {(line: string) => boolean} isSideLine lines about deadlines or postings, used only if nothing else fits
   * @returns {string}
   */
  function findTitle(lines, location, isSideLine) {
    const text = lines.join("\n");
    for (const pattern of SENTENCE_PATTERNS) {
      const match = text.match(pattern);
      const title = match ? tidyTitle(match[1]) : "";
      if (title.length >= 3 && !isOnlyDateOrTime(title)) return clipTitle(title);
    }

    const usable = lines.filter(
      (line) => !BOILERPLATE_LINE.test(line) && !FIELD_LABEL.test(line) && !isColumnHeading(line)
    );
    const preferred = usable.filter((line) => !isSideLine(line));
    for (const line of preferred.length > 0 ? preferred : usable) {
      if (location && tidyTitle(line) === tidyTitle(location)) continue;
      const title = titleFromLine(line, location);
      if (title.length >= 2) return clipTitle(title);
    }
    return "";
  }

  // A table's column headings ("Event   Date/Time   Location"). OCR often adds stray marks or clips words
  // ("% Location", "y oa ime % Location"), so short leftovers don't count against it.
  const HEADING_WORD =
    /^(?:event|events|name|title|what|date|dates|time|times|day|when|where|location|venue|room|place|details|description)$/i;

  /**
   * True for a line of column headings, with no digits ("Room 101" is a place, not a heading).
   * @param {string} line
   */
  function isColumnHeading(line) {
    if (/\d/.test(line)) return false;
    const words = line
      .split(/[\s/|]+/)
      .map((word) => word.replace(/[^\p{L}]/gu, ""))
      .filter(Boolean);
    return (
      words.some((word) => HEADING_WORD.test(word)) &&
      words.every((word) => HEADING_WORD.test(word) || word.length <= 3)
    );
  }

  /** @param {string} title */
  const clipTitle = (title) => (title.length > MAX_TITLE_LENGTH ? `${title.slice(0, MAX_TITLE_LENGTH - 1)}…` : title);

  // ---------- Finding the place ----------

  const PLACE_WORD =
    "hall|auditorium|ballroom|theater|theatre|arena|field|fields|library|center|centre|room|lounge|quad|barn|cafe|café|lanes|gym|gymnasium|stadium|court|courts|park|plaza|building|chapel|atrium|commons|studio|pavilion|museum|gallery|gardens?|hotel|church|union|terrace|rink|pool|lawn|square|tower|annex";
  const PLACE_WORD_PATTERN = new RegExp(`\\b(?:${PLACE_WORD})\\b`, "i");
  const LOCATION_LABEL = /^\s*(?:location|where|venue|place|address)\s*[:\-–]\s*(.+)$/i;
  const ROOM_LINE = /^\s*room\s+[\w-]+/i;
  const STREET_ADDRESS = new RegExp(
    `\\b\\d{1,5}\\s+(?:[A-Za-z0-9.'-]+\\s+){0,4}(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|way|place|pl|court|ct|library|hall|center|centre)\\b\\.?`,
    "i"
  );
  // Matches start only where a word starts, so a long run of characters without spaces is read once, not once per
  // character (which froze the tab on long pasted text).
  const MEETING_LINK = /(?<!\S)\S*(?:zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com)\S*/i;
  const NOT_A_PLACE_NAME = new RegExp(
    `^(?:${dateParser.MONTH_PATTERN}|${dateParser.WEEKDAY_PATTERN}|noon|midnight|exam|lab|report|lecture|chapter|section|week|day|version|pset|homework|quiz|unit|module|part|page|class|course|spring|summer|fall|winter|cs|math|tickets?|seats?|over|under|about|around|nearly|almost|top|than|up)$`,
    "i"
  );
  // "Gates 122", "Barnes Hall 110", "Schwartz SB10" (but not "Over 100 employers").
  const BUILDING_AND_ROOM =
    /\b((?:[A-Z][a-z]+\s+){0,2}[A-Z][a-z]+\s+(?:Hall\s+)?[A-Z]{0,2}(\d{2,4})[A-Z]?)\b(?![/:.\d])(?!\s+[a-z])/g;
  // "at Moosewood", "in the Statler Ballroom". The last group records whether the name ends a sentence or clause.
  const VENUE_PHRASE =
    /(?:^|\s)(at|in|@)\s+(?:the\s+)?((?:[A-Z][\w'’&.-]*)(?:\s+(?:[A-Z0-9][\w'’&.-]*|of|and|&|on|the)){0,5})(?=\s*([.!?,;)]|$|\s+(?:on|at|from|this|next|tomorrow|tonight|for|with|to)\b)|)/gm;
  const ABBREVIATION = /^(?:st|ave|dr|mt|ft|rd|blvd|jr|sr)\.$/i;

  /** @param {string} text */
  const tidyPlace = (text) =>
    text
      .replace(EMOJI, " ")
      .replace(/\s*\([^)]*\)\s*$/, "")
      .replace(/\s*\([^)]*$/, "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^[\s,;:·|•~@\-–—(]+|[\s,;:·|•~@\-–—!?.(]+$/g, "")
      .replace(/\)$/, "");

  /**
   * A short name ending in a kind of place ("Statler Auditorium", "Olin Library 2nd floor"),
   * not a sentence that happens to mention one ("The Writing Center will be closed").
   * @param {string} text
   */
  function isPlaceName(text) {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length === 0 || words.length > 7 || isOnlyDateOrTime(text)) return false;
    const lastPlaceWord = words.map((word) => PLACE_WORD_PATTERN.test(word)).lastIndexOf(true);
    return lastPlaceWord !== -1 && lastPlaceWord >= words.length - 3 && !/^[a-z]/.test(words[0]);
  }

  /** The place part of an "@ Statler Café, 8pm" mention, without dates after it. */
  function placeAfterAt(text) {
    const match = text.match(/(?:^|\s)@\s*([A-Za-z][^,·|•\n()!?]*)/);
    if (!match) return "";
    const { words } = wordsBeforeDate(match[1]);
    return tidyPlace(words);
  }

  /**
   * Picks the most likely place, in order: a "Location:" label, a "Room …"
   * line, a 📍 or @ mention, a video-call link, a street address, a building
   * and room number ("Gates 122"), "at/in" + a venue name, or a part of a
   * line naming a kind of place ("Statler Auditorium").
   *
   * @param {string[]} allLines
   * @returns {string}
   */
  function findLocation(allLines) {
    // Greetings and sign-offs ("Sincerely, The Writing Center") never hold the place.
    const lines = allLines.filter((line) => !BOILERPLATE_LINE.test(line));
    for (const line of lines) {
      const labelled = line.match(LOCATION_LABEL);
      if (labelled) return tidyPlace(labelled[1]);
    }
    for (const line of lines) if (ROOM_LINE.test(line)) return tidyPlace(line);
    for (const line of lines) {
      if (/^(?:@|📍)\s*\S/u.test(line)) return tidyPlace(line.replace(/^(?:@|📍)\s*/u, ""));
      const pin = line.match(/📍\s*([^·|•\n]+)/u);
      if (pin) return tidyPlace(pin[1]);
    }
    for (const line of lines) {
      const place = placeAfterAt(line);
      if (place.length >= 2) return place;
    }
    for (const line of lines) {
      const link = line.match(MEETING_LINK);
      if (link) return link[0].replace(/[)\].,;]+$/, "");
    }
    for (const line of lines) {
      const address = line.match(STREET_ADDRESS);
      // In an address, only names sit between the number and "Ave"/"Hall" ("702 Willow Ave"), not "22 in Barton Hall".
      if (!address || /\s(?:in|at|on|the|from|to|for|and|or|by)\s/i.test(address[0])) continue;
      const hasDates = line.split(/\s+/).some((token) => classifyToken(token) === "strong");
      if (!hasDates) return tidyPlace(line);
      // The comma- or dot-separated piece holding the address; on a line with no separators, just the address.
      const pieces = line.split(/,\s+|\s+[·|•—–]\s+/);
      const part = pieces.length > 1 ? pieces.find((piece) => piece.includes(address[0].trim())) : null;
      return tidyPlace(part ?? address[0]);
    }
    for (const line of lines) {
      for (const match of line.matchAll(BUILDING_AND_ROOM)) {
        // Every word must be able to name a place: "Midterm Oct 30" is a date, not room 30 of "Midterm Oct".
        const words = match[1].split(/\s+/);
        const year = Number(match[2]);
        if (
          words.some((word) => NOT_A_PLACE_NAME.test(word)) ||
          (match[2].length === 4 && year >= 1900 && year <= 2099)
        )
          continue;
        return tidyPlace(match[1]);
      }
    }
    for (const line of lines) {
      for (const match of line.matchAll(VENUE_PHRASE)) {
        const [, preposition, name] = match;
        let ending = match[3];
        const words = [];
        // A name ends at the end of its sentence ("…Statler Ballroom. Please RSVP").
        for (const word of name.split(/\s+/)) {
          if (/\.$/.test(word) && !ABBREVIATION.test(word)) {
            words.push(word.replace(/\.$/, ""));
            ending = ".";
            break;
          }
          words.push(word);
        }
        while (words.length > 1 && /^(?:of|and|&|on|the)$/i.test(words[words.length - 1])) words.pop();
        if (NOT_A_PLACE_NAME.test(words[0])) continue;
        const named = words.join(" ");
        const endsWithPlaceWord = PLACE_WORD_PATTERN.test(words[words.length - 1]);
        // "in CIS 142!", "in Gates G01.": a building and room number that ends the clause.
        const endsWithRoom =
          words.length > 1 && ending !== undefined && /^[A-Z]{0,2}\d{1,4}[A-Z]?$/.test(words[words.length - 1]);
        // "in Barton Hall" names a place; "in Tech Panel" doesn't, but "at Moosewood?" does.
        if (endsWithPlaceWord || endsWithRoom || (preposition.toLowerCase() !== "in" && ending !== undefined))
          return tidyPlace(named);
      }
    }
    // Asides like "(rain location: Mann Library)" aren't the place. (Each line is cleaned once, not once per part.)
    const withoutAsides = (line) => line.replace(/(?<!\s)\s*\([^)]*\)/g, " ");
    const firstContentLine = withoutAsides(lines[0] ?? "");
    for (const line of lines) {
      const cleaned = withoutAsides(line);
      const parts = splitParts(cleaned);
      for (const [index, part] of parts.entries()) {
        if (index === 0 && cleaned === firstContentLine) continue; // usually the event's name
        const { words, startsWithDate } = wordsBeforeDate(part.text);
        const place = tidyPlace(startsWithDate ? words : part.text.replace(/\([^)]*\)/g, " "));
        if (isPlaceName(place)) return place;
      }
    }
    return "";
  }

  const api = {
    findTitle,
    findLocation,
    titleFromLine,
    tidyTitle,
    isOnlyDateOrTime,
    classifyToken,
    dateRunLength,
    BOILERPLATE_LINE,
    MEETING_LINK,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).eventText = api;
})(globalThis);
