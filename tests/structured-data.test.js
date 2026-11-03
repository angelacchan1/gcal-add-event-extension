const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const {
  eventsFromStructuredData,
  applyPageEvents,
  nameAppearsIn,
  parseSchemaDate,
} = require("../src/lib/structured-data.js");

const ZONE = "America/New_York";
const fromJson = (...objects) =>
  eventsFromStructuredData({ jsonLd: objects.map((object) => JSON.stringify(object)) }, { userZone: ZONE });

const JAZZ = {
  "@context": "https://schema.org",
  "@type": "MusicEvent",
  name: "Jazz &amp; Wine Night",
  startDate: "2026-10-16T19:00:00-04:00",
  endDate: "2026-10-16T22:00:00-04:00",
  location: {
    "@type": "Place",
    name: "Statler Hall",
    address: {
      "@type": "PostalAddress",
      streetAddress: "106 Statler Dr",
      addressLocality: "Ithaca",
      addressRegion: "NY",
    },
  },
  url: "https://example.com/jazz",
  description: "<p>Live jazz</p>",
};

describe("eventsFromStructuredData", () => {
  test("reads a JSON-LD event with its venue and link", () => {
    const [event] = fromJson(JAZZ);
    assert.equal(event.title, "Jazz & Wine Night");
    assert.deepEqual(
      [event.date, event.startTime, event.endDate, event.endTime],
      ["2026-10-16", "19:00", "2026-10-16", "22:00"]
    );
    assert.equal(event.location, "Statler Hall, 106 Statler Dr, Ithaca, NY");
    assert.equal(event.details, "Live jazz\n\nhttps://example.com/jazz");
    assert.equal(event.fromPage, true);
  });

  test("finds events inside @graph and item lists, and skips other types", () => {
    const graph = {
      "@graph": [
        { "@type": "WebPage", name: "Home" },
        { "@type": "Event", name: "Open House", startDate: "2026-11-02" },
      ],
    };
    const list = {
      "@type": "ItemList",
      itemListElement: [
        { "@type": "ListItem", item: { "@type": "SocialEvent", name: "Mixer", startDate: "2026-11-03T18:00" } },
      ],
    };
    assert.deepEqual(
      fromJson(graph, list).map((event) => event.title),
      ["Open House", "Mixer"]
    );
  });

  test("converts times with a UTC offset to the user's clock", () => {
    const [event] = eventsFromStructuredData(
      { jsonLd: [JSON.stringify({ ...JAZZ, endDate: undefined })] },
      { userZone: "America/Los_Angeles" }
    );
    assert.deepEqual([event.startTime, event.endTime], ["16:00", "17:00"]);
  });

  test("makes all-day events from dates without times", () => {
    const [event] = fromJson({
      "@type": "Festival",
      name: "Apple Fest",
      startDate: "2026-10-02",
      endDate: "2026-10-04",
    });
    assert.deepEqual([event.allDay, event.date, event.endDate], [true, "2026-10-02", "2026-10-04"]);
  });

  test("reads a weekly schedule as a repeat", () => {
    const [event] = fromJson({
      "@type": "EducationEvent",
      name: "Yoga",
      eventSchedule: {
        "@type": "Schedule",
        repeatFrequency: "P1W",
        byDay: ["https://schema.org/Tuesday", "Thursday"],
        startDate: "2026-10-06",
        endDate: "2026-12-10",
        startTime: "07:00:00",
        endTime: "08:00:00",
        scheduleTimezone: "America/Chicago",
      },
      location: { "@type": "VirtualLocation", url: "https://zoom.us/j/1" },
    });
    assert.deepEqual(event.repeat, { freq: "WEEKLY", interval: 1, byDay: ["TU", "TH"], until: "2026-12-10" });
    assert.deepEqual([event.startTime, event.endTime, event.timeZone], ["07:00", "08:00", "America/Chicago"]);
    assert.equal(event.location, "https://zoom.us/j/1");
  });

  test("survives broken JSON and skips events without a usable date", () => {
    const events = eventsFromStructuredData(
      {
        jsonLd: [
          "{ not json",
          '{"@type":"Event","name":"No date"}',
          '{"@type":"Event","name":"Line\nbreak","startDate":"2026-10-16"}',
        ],
      },
      { userZone: ZONE }
    );
    assert.deepEqual(
      events.map((event) => event.title),
      ["Line break"]
    );
  });

  test("reads microdata objects and drops duplicates", () => {
    const item = { "@type": "https://schema.org/Event", name: "Hack Night", startDate: "2026-10-23T18:00" };
    const events = eventsFromStructuredData({ microdata: [item, item] }, { userZone: ZONE });
    assert.equal(events.length, 1);
    assert.equal(events[0].floatingTime, true);
  });
});

describe("parseSchemaDate", () => {
  test("rejects anything that isn't an ISO date", () => {
    assert.equal(parseSchemaDate("next Friday", ZONE), null);
    assert.equal(parseSchemaDate("2026-13-45", ZONE), null);
  });
});

describe("nameAppearsIn", () => {
  test("matches whole names and close OCR readings", () => {
    assert.equal(nameAppearsIn("Jazz & Wine Night", "Tonight: JAZZ & WINE NIGHT at 7"), true);
    assert.equal(nameAppearsIn("Fall Career Fair 2026", "career fair 2026 Barton Hall"), true);
    assert.equal(nameAppearsIn("Fall Career Fair", "Spring concert"), false);
    assert.equal(nameAppearsIn("Gala", "Galaxy talk"), false);
  });
});

describe("applyPageEvents", () => {
  const [jazz] = fromJson(JAZZ);
  const textDraft = (overrides) => ({
    title: "",
    date: "",
    startTime: "",
    endDate: "",
    endTime: "",
    allDay: true,
    timeZone: "",
    location: "",
    details: "text",
    repeat: null,
    ...overrides,
  });

  test("uses the page's exact details for the captured event", () => {
    const { drafts, usedPageData } = applyPageEvents(
      [textDraft({ title: "Jazz & Wine Night", date: "2026-10-16" })],
      [jazz],
      {
        capturedText: "Jazz & Wine Night\nFri 7pm",
      }
    );
    assert.equal(usedPageData, true);
    assert.equal(drafts.length, 1);
    assert.equal(drafts[0].startTime, "19:00");
    assert.equal(drafts[0].location, "Statler Hall, 106 Statler Dr, Ithaca, NY");
    assert.equal(drafts[0].details, "text\n\nhttps://example.com/jazz");
  });

  test("leaves the text alone when the page describes other events", () => {
    const original = [textDraft({ title: "Book club", date: "2026-10-07" })];
    const { drafts, usedPageData } = applyPageEvents(original, [jazz], { capturedText: "Book club Wed" });
    assert.equal(usedPageData, false);
    assert.equal(drafts, original);
  });

  test("uses a single page event when the capture had no date (a hero image)", () => {
    const { drafts } = applyPageEvents([textDraft({})], [jazz], { capturedText: "" });
    assert.equal(drafts[0].title, "Jazz & Wine Night");
  });

  test("trusts events found inside the captured area even without a name match", () => {
    const { drafts } = applyPageEvents([textDraft({ title: "JAZZ" })], [jazz], { capturedText: "JAZZ", inBox: [jazz] });
    assert.equal(drafts[0].title, "Jazz & Wine Night");
  });

  test("lists every named page event when the text alone found one blob", () => {
    const [mixer] = fromJson({ "@type": "Event", name: "Fall Mixer", startDate: "2026-10-17T19:00" });
    const { drafts } = applyPageEvents([textDraft({ title: "Upcoming" })], [jazz, mixer], {
      capturedText: "Upcoming\nJazz & Wine Night\nFall Mixer",
    });
    assert.deepEqual(
      drafts.map((draft) => draft.title),
      ["Jazz & Wine Night", "Fall Mixer"]
    );
  });

  test("keeps the text's time zone when the page's time has none", () => {
    const [mixer] = fromJson({ "@type": "Event", name: "Fall Mixer", startDate: "2026-10-17T19:00" });
    const { drafts } = applyPageEvents([textDraft({ title: "Fall Mixer", timeZone: "America/Chicago" })], [mixer], {
      capturedText: "Fall Mixer 7pm CT",
    });
    assert.equal(drafts[0].timeZone, "America/Chicago");
  });
});

test("malformed numeric HTML entities cannot break event extraction", () => {
  const { plainText } = require("../src/lib/structured-data.js");
  assert.equal(plainText("Meeting &#999999999; and &#x110000;"), "Meeting &#999999999; and &#x110000;");
  assert.equal(plainText("Music &#x1f3b5;"), "Music 🎵");
  assert.equal(fromJson({ ...JAZZ, name: "Jazz &#999999999;" }).length, 1);
});

test("schema dates reject impossible days, wall-clock times and offsets", () => {
  for (const value of [
    "2026-02-30",
    "2026-02-30T14:00:00Z",
    "2026-10-22T25:00",
    "2026-10-22T14:99",
    "2026-10-22T14:00:99Z",
    "2026-10-22T14:00:00+25:00",
    "2026-10-22T14:00:00+05:99",
  ])
    assert.equal(parseSchemaDate(value, ZONE), null, value);
  assert.deepEqual(parseSchemaDate("2028-02-29", ZONE), { date: "2028-02-29", time: "" });
});

test("capture enrichment never expands one selected performance into all page dates", () => {
  const dates = Array.from({ length: 18 }, (_, i) => ({
    title: "Harry Styles Together Together",
    date: `2027-04-${String(i + 1).padStart(2, "0")}`,
    startTime: "19:45",
    endTime: "20:45",
  }));
  const captured = { title: dates[0].title, date: "2027-04-02", startTime: "19:45" };
  const result = applyPageEvents([captured], dates, {
    capturedText: captured.title,
    inBox: dates,
    restrictToCaptured: true,
  });
  assert.equal(result.drafts.length, 1);
  assert.equal(result.drafts[0].date, "2027-04-02");
  const ambiguous = applyPageEvents([{ title: captured.title, date: "" }], dates, {
    capturedText: captured.title,
    inBox: dates,
    restrictToCaptured: true,
  });
  assert.equal(ambiguous.drafts.length, 1);
  assert.equal(ambiguous.usedPageData, false);
  assert.equal(ambiguous.drafts[0].date, "");
});
