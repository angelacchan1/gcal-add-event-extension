/**
 * Shared data shapes for the whole extension: the "event contract" every
 * part agrees on.
 *
 * The extension itself is plain JavaScript with no build step. TypeScript
 * reads these declarations (plus the JSDoc comments in each file) to check
 * all the code: `npm run typecheck`. Nothing in this file ships at runtime.
 */

/** How an event was captured. */
type InputType = "text" | "screenshot" | "image";

/** A repeating schedule, in the shape Google Calendar's RRULE needs. */
interface RepeatRule {
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  /** 1 = every period, 2 = every other, … */
  interval: number;
  /** e.g. ["TU", "TH"], or ["1FR"] for "first Friday" (monthly) */
  byDay: string[];
  /** YYYY-MM-DD last day it can repeat, or "" for no end */
  until: string;
}

/** Something the parser guessed that the user should confirm ("6-8" → 6–8 PM). */
interface EventCheck {
  field: string;
  message: string;
}

/** An event as the card edits it and the Calendar link builder reads it. */
interface EventDraft {
  title: string;
  /** start date, YYYY-MM-DD, or "" if none was found */
  date: string;
  /** HH:MM, or "" for all-day */
  startTime: string;
  /** YYYY-MM-DD (same as `date` unless it spans days) */
  endDate: string;
  /** HH:MM, or "" for all-day */
  endTime: string;
  /** Source does not specify an end; never insert a default duration. */
  endTimeUnknown?: boolean;
  /** Event details came from Gemini rather than the local duration heuristic. */
  aiExtracted?: boolean;
  allDay: boolean;
  /** The parser supplied an end time because the text gave only a start. */
  durationAssumed?: boolean;
  /** IANA zone the times are written in, or "" for the user's own */
  timeZone: string;
  location: string;
  /** the captured text, shown as the event's notes */
  details: string;
  repeat: RepeatRule | null;
  checks?: EventCheck[];
  category?: string;
  /** the category first suggested, to learn from corrections */
  suggestedCategory?: string;
  categoryLearned?: boolean;
  /** details came from the page's own schema.org event data */
  fromPage?: boolean;
  url?: string;
  floatingTime?: boolean;
  /** Imported RFC 5545 rules and holiday exclusions, preserved without reducing to the simple repeat picker. */
  recurrenceRules?: string[];
}

/**
 * One analytics row. Deliberately minimal: never the title, the text, the
 * site, the time, or a screenshot.
 */
interface EventRecord {
  id: string;
  /** YYYY-MM-DD the event was added */
  addedOn: string;
  /** YYYY-MM-DD the event happens */
  eventDate: string;
  category: string;
  inputType: InputType;
  sample?: true;
}

/** A rectangle in viewport (CSS pixel) coordinates. */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Every module registers itself here in the browser (and uses module.exports under Node). */
declare var SnapCal: Record<string, any>;

/** Loads library files into the background service worker. */
declare function importScripts(...urls: string[]): void;

/** The bundled OCR engine, loaded by a <script> tag in the offscreen page. */
declare var Tesseract: any;
