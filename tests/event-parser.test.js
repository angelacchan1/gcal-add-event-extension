const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const {
  parseEvent,
  parseEvents,
  looksLikeEvent,
  stripDateFromTitle,
  titleFromHeadline,
} = require("../src/lib/event-parser.js");

const NOW = new Date(2026, 9, 4, 12, 0);

describe("parseEvent", () => {
  test("parses a typical club flyer", () => {
    const draft = parseEvent("Fall Mixer\nFri, Oct 16 · 7-9pm\nLocation: Willard Straight Hall", NOW);
    assert.deepEqual(
      { ...draft, details: undefined },
      {
        title: "Fall Mixer",
        date: "2026-10-16",
        startTime: "19:00",
        endDate: "2026-10-16",
        endTime: "21:00",
        allDay: false,
        timeZone: "",
        location: "Willard Straight Hall",
        details: undefined,
        repeat: null,
        checks: [],
      }
    );
  });

  test("defaults to a one-hour event when no end time is given", () => {
    const draft = parseEvent("Thesis talk\ntomorrow at 3:30 PM", NOW);
    assert.equal(draft.startTime, "15:30");
    assert.equal(draft.endTime, "16:30");
  });

  test("makes an all-day event when there is no time", () => {
    const draft = parseEvent("Midterm\nOct 20", NOW);
    assert.equal(draft.allDay, true);
    assert.equal(draft.startTime, "");
  });

  test("skips date-only lines and labels when choosing the title", () => {
    const draft = parseEvent("Friday, October 9\nWhen: 6pm\nEvent: Hack Night", NOW);
    assert.equal(draft.title, "Hack Night");
  });

  test("finds addresses, @ locations, and meeting links", () => {
    assert.equal(parseEvent("Party\n@ Barton Hall\n8pm", NOW).location, "Barton Hall");
    assert.equal(parseEvent("Dinner\n120 Main St Ithaca\n7pm", NOW).location, "120 Main St Ithaca");
    assert.equal(
      parseEvent("Standup 9am\nJoin: https://meet.google.com/abc-defg-hij", NOW).location,
      "https://meet.google.com/abc-defg-hij"
    );
  });

  test("returns blanks instead of guessing when text is empty", () => {
    const draft = parseEvent("", NOW);
    assert.equal(draft.title, "");
    assert.equal(draft.date, "");
    assert.equal(draft.allDay, true);
  });

  test("truncates very long titles", () => {
    const draft = parseEvent("x".repeat(300), NOW);
    assert.equal(draft.title.length, 120);
  });
});

describe("parseEvent: dates and times", () => {
  test("makes multi-day all-day events", () => {
    const draft = parseEvent("Fall Break\nOct 16–18", NOW);
    assert.deepEqual([draft.date, draft.endDate, draft.allDay], ["2026-10-16", "2026-10-18", true]);
  });

  test("ends overnight events the next day", () => {
    const draft = parseEvent("Late show Oct 20, 10pm-2am", NOW);
    assert.deepEqual(
      [draft.date, draft.startTime, draft.endDate, draft.endTime],
      ["2026-10-20", "22:00", "2026-10-21", "02:00"]
    );
  });

  test("keeps the time zone the event is written in", () => {
    assert.equal(parseEvent("Webinar Oct 9, 1pm PT", NOW).timeZone, "America/Los_Angeles");
    assert.equal(parseEvent("Webinar Oct 9, 1pm", NOW).timeZone, "");
  });

  test("ignores RSVP and posting dates when finding the event's date", () => {
    const draft = parseEvent("Posted Oct 1\nFall Mixer\nRSVP by Oct 14\nFri Oct 16 7pm", NOW);
    assert.deepEqual([draft.title, draft.date], ["Fall Mixer", "2026-10-16"]);
  });

  test("reads a 📍 location in the middle of a line", () => {
    assert.equal(parseEvent("Yoga 7am · 📍 Helen Newman Hall", NOW).location, "Helen Newman Hall");
  });
});

describe("parseEvent: repeating events", () => {
  test("starts on the first matching day and keeps the end date out of the start", () => {
    const draft = parseEvent("Yoga every Tuesday 7pm until Dec 1", NOW);
    assert.equal(draft.title, "Yoga");
    assert.equal(draft.date, "2026-10-06");
    assert.deepEqual(draft.repeat, { freq: "WEEKLY", interval: 1, byDay: ["TU"], until: "2026-12-01" });
  });

  test("starts on a day code's first day, not on the repeat's end date", () => {
    const draft = parseEvent("Club meets MWF 4pm until Dec 10", NOW);
    assert.deepEqual([draft.title, draft.date, draft.startTime], ["Club", "2026-10-05", "16:00"]);
    assert.deepEqual(draft.repeat, { freq: "WEEKLY", interval: 1, byDay: ["MO", "WE", "FR"], until: "2026-12-10" });
  });

  test("starts on whichever named weekday comes first", () => {
    const wednesday = new Date(2026, 9, 7, 12, 0);
    const draft = parseEvent("Yoga club meets every Tuesday and Thursday at 7am until Dec 10", wednesday);
    assert.equal(draft.date, "2026-10-08", "Thursday comes before next Tuesday");
    assert.deepEqual(draft.repeat.byDay, ["TU", "TH"]);
    const starting = parseEvent("Yoga every Tuesday and Thursday 7am starting Oct 20", wednesday);
    assert.equal(starting.date, "2026-10-20", "a written start date still wins");
  });

  test("uses a date span as the repeat window", () => {
    const draft = parseEvent("Office hours every Wednesday 2pm, Oct 7 – Dec 9", NOW);
    assert.deepEqual([draft.date, draft.endDate, draft.repeat.until], ["2026-10-07", "2026-10-07", "2026-12-09"]);
  });

  test("turns 'for N weeks' into an end date", () => {
    const draft = parseEvent("Tuesdays & Thursdays 7am for 6 weeks starting Oct 6", NOW);
    assert.deepEqual(draft.repeat, { freq: "WEEKLY", interval: 1, byDay: ["TU", "TH"], until: "2026-11-16" });
  });
});

describe("stripDateFromTitle", () => {
  test("removes dates and times around the name", () => {
    assert.equal(stripDateFromTitle("Fall Mixer — Fri, Oct 16 · 7pm"), "Fall Mixer");
    assert.equal(stripDateFromTitle("Oct 16: Hack Night"), "Hack Night");
    assert.equal(stripDateFromTitle("Club Meeting 10/16 at 7pm"), "Club Meeting");
    assert.equal(stripDateFromTitle("Standup 9am"), "Standup");
  });

  test("keeps names that only look like dates", () => {
    assert.equal(stripDateFromTitle("Taco Tuesday"), "Taco Tuesday");
    assert.equal(stripDateFromTitle("Top 10"), "Top 10");
    assert.equal(stripDateFromTitle("March for Science 10am"), "March for Science");
    assert.equal(stripDateFromTitle("CS 4780 lecture"), "CS 4780 lecture");
  });
});

describe("parseEvents", () => {
  const summary = (text) => parseEvents(text, NOW).map((draft) => [draft.title, draft.date, draft.startTime]);

  test("splits a list into one event each, skipping the list heading", () => {
    const text =
      "Upcoming events\nFall Mixer\nOct 16, 7-9pm\nStudent Center\nCareer Fair\nOct 20, 1-4pm\nHack Night\nOct 23 6pm";
    assert.deepEqual(summary(text), [
      ["Fall Mixer", "2026-10-16", "19:00"],
      ["Career Fair", "2026-10-20", "13:00"],
      ["Hack Night", "2026-10-23", "18:00"],
    ]);
  });

  test("splits a one-line-per-event schedule", () => {
    assert.deepEqual(summary("Mon Oct 12 · Yoga · 7am\nTue Oct 13 · Spin · 6:30am"), [
      ["Yoga", "2026-10-12", "07:00"],
      ["Spin", "2026-10-13", "06:30"],
    ]);
  });

  test("keeps one event when its date is repeated or it has side dates", () => {
    assert.deepEqual(summary("Fall Mixer\nFri Oct 16 7pm\nDoors open Oct 16 at 7pm\nRSVP by Oct 14"), [
      ["Fall Mixer", "2026-10-16", "19:00"],
    ]);
  });

  test("always returns at least one draft", () => {
    assert.equal(parseEvents("", NOW).length, 1);
    assert.equal(parseEvents("Just a sentence.", NOW).length, 1);
  });

  test("caps very long lists", () => {
    const lines = Array.from({ length: 15 }, (_, index) => `Event ${index + 1}\nOct ${index + 5}, 7pm`).join("\n");
    assert.equal(parseEvents(lines, NOW).length, 10);
  });
});

describe("looksLikeEvent", () => {
  const looks = (text) => looksLikeEvent(parseEvent(text, NOW));

  test("rejects text that doesn't resemble an event at all", () => {
    assert.equal(looks("Hello the grass is green"), false);
    assert.equal(looks("The quick brown fox jumps over the lazy dog"), false);
    assert.equal(looks("Thanks for reading!"), false);
    assert.equal(looks("Hello, how was your break?"), false);
    assert.equal(looks(""), false);
  });

  test("a kept source link doesn't make text look like an event", () => {
    const draft = parseEvent("Hello the grass is green", NOW);
    const details = `${draft.details}\n\nSource: https://notes.example.com/events/call`;
    assert.equal(looksLikeEvent({ ...draft, details }), false);
  });

  test("accepts a one-time event with a date or a time, no repeat needed", () => {
    assert.equal(looks("Fall Mixer\nFri, Oct 16 · 7-9pm"), true);
    assert.equal(looks("Dentist Oct 20"), true);
    assert.equal(looks("Coffee at 3pm"), true);
  });

  test("accepts events and to-dos without a date or time", () => {
    assert.equal(looks("Buy milk"), true);
    assert.equal(looks("Call mom"), true);
    assert.equal(looks("Pick up dry cleaning"), true);
    assert.equal(looks("Laundry"), true);
    assert.equal(looks("Dentist appointment"), true);
    assert.equal(looks("Team meeting"), true);
    assert.equal(looks("Yoga every Tuesday"), true);
  });
});

describe("social posts", () => {
  // An Instagram caption that gives the date in a sentence and again, with its year, in a list.
  const CAPTION = `Join CSA for our 16th Annual Mid-Autumn Festival on October 2, from 8PM-12AM in Ho Plaza!! 🌕🐇🥮

Get excited to cheer on some of Cornell’s dance and music groups and visit booths with activities by various cultural organizations!! 🥳🪩

And of course we’ll have a spread of delicious FREE food — all you have to do is grab a stamp card and visit the cultural booths! 🥡🥢

🥮 October 2, 2026
⏰ 8PM - 12AM
📍Ho Plaza`;

  test("a date said twice, once without its year, is one event in the stated year", () => {
    const events = parseEvents(CAPTION, new Date(2026, 10, 1));
    assert.equal(events.length, 1);
    assert.equal(events[0].title, "16th Annual Mid-Autumn Festival");
    assert.equal(events[0].date, "2026-10-02");
    assert.equal(events[0].startTime, "20:00");
  });

  test("a yearless date that has passed still means next year when no year is given", () => {
    assert.equal(parseEvent("Mid-Autumn Festival October 2 at 8pm", new Date(2026, 10, 1)).date, "2027-10-02");
  });

  test("a flyer whose only date is a deadline keeps the deadline's time", () => {
    const draft = parseEvent("FREP & TREP\nApplications due 09.17.26 @ 11:59PM", new Date(2026, 10, 1));
    assert.equal(draft.date, "2026-09-17");
    assert.equal(draft.startTime, "23:59");
  });

  test("an event's own time wins over a deadline's", () => {
    const draft = parseEvent("Spring Gala\nApril 4, 2027 at 7pm\nRSVP by March 30 at 5pm", new Date(2026, 10, 1));
    assert.equal(draft.date, "2027-04-04");
    assert.equal(draft.startTime, "19:00");
  });

  test("sponsor small print isn't the title", () => {
    const draft = parseEvent("Co-Sponsored by\nSpring Gala\nApril 4, 2027 at 7pm", new Date(2026, 10, 1));
    assert.equal(draft.title, "Spring Gala");
  });

  test("a flyer's headline becomes a title unless it's a date or too short", () => {
    assert.equal(titleFromHeadline("MID-AUTUMN FESTIVAL"), "Mid-Autumn Festival");
    assert.equal(titleFromHeadline("OCT 2, 2026"), "");
    assert.equal(titleFromHeadline("MID"), "");
    assert.equal(titleFromHeadline("Presented by Cornell SA"), "");
  });
});

describe("a photographed schedule table", () => {
  // OCR of a tilted photo of a printed table: a mangled header row, then a title that wraps around the date column.
  const TEXT =
    "y oa ime % Location\n--------------------------------\nS2 PT: ENHYPEN\n“Brought the Heat Sun. 11/1 3-5 PM Schwartz SB10\nBack” Workshop";
  const SUNDAY_AFTER = new Date(2026, 10, 29, 22); // Sunday, November 29, 2026

  test("skips the column headings for the title, and finds a two-letter room", () => {
    const [event] = parseEvents(TEXT, SUNDAY_AFTER);
    assert.equal(event.title, "S2 Pt: Enhypen");
    assert.equal(event.location, "Schwartz SB10");
  });

  test("a weekday beside a passed date keeps its year instead of moving to next year's other weekday", () => {
    const [event] = parseEvents(TEXT, SUNDAY_AFTER);
    assert.deepEqual([event.date, event.startTime, event.endTime], ["2026-11-01", "15:00", "17:00"]);
    // Without a weekday, a passed date still means next year; with one that fits, it stays this year.
    assert.equal(parseEvent("Party Jan 5 8pm", SUNDAY_AFTER).date, "2027-01-05");
    assert.equal(parseEvent("Party Mon. 11/30 8pm", SUNDAY_AFTER).date, "2026-11-30");
  });

  test("a line that only names columns isn't a title, but one with a number is", () => {
    assert.equal(parseEvent("Event Date Location\nFall Mixer Oct 16 7pm", NOW).title, "Fall Mixer");
    assert.equal(parseEvent("Event 2\nOct 16 7pm", NOW).title, "Event 2");
  });
});

describe("a building and room after “in”", () => {
  test("ends a sentence: it's the place, and the reader is sure of the whole event", () => {
    const text = "Webdev’s website showcase on Tuesday, December 1st at 5:00 - 7:00 PM in CIS 142!";
    const [event] = parseEvents(text, NOW);
    assert.deepEqual([event.title, event.location], ["Webdev’s website showcase", "CIS 142"]);
    assert.equal(parseEvent("Review session Friday 3pm in Gates G01.", NOW).location, "Gates G01");
  });

  test("a week, a course, or a name without a room isn't a place", () => {
    assert.equal(parseEvent("Info session in Week 3, Oct 3 7pm", NOW).location, "");
    assert.equal(parseEvent("Prelim in Physics 1112 lecture Oct 3 7pm", NOW).location, "");
    assert.equal(parseEvent("Talk Oct 3 7pm in Tech Panel", NOW).location, "");
  });
});
