const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { findTitle, findLocation, titleFromLine, tidyTitle } = require("../src/lib/event-text.js");

const titleOf = (text) => {
  const lines = text.split("\n");
  return findTitle(lines, findLocation(lines), () => false);
};

describe("findTitle", () => {
  test("skips greetings and boilerplate lines", () => {
    assert.equal(titleOf("Hi all,\nGame Night\nFri 7pm"), "Game Night");
    assert.equal(titleOf("SAVE THE DATE\nSpring Formal\nApril 3"), "Spring Formal");
  });

  test("reads the event's name from a sentence", () => {
    assert.equal(titleOf("Join us for the Fall Career Fair on Thursday"), "Fall Career Fair");
    assert.equal(titleOf("The club invites you to our Winter Banquet on Dec 5."), "Winter Banquet");
    assert.equal(titleOf("Reminder: your dentist appointment is on 10/15"), "Dentist appointment");
  });

  test("drops dates, times, labels, and places around the name", () => {
    assert.equal(titleOf("Doors 7pm / Show 8pm — Slope Day Concert"), "Slope Day Concert");
    assert.equal(titleOf("Intramural soccer game this Sunday 2pm at Helen Newman Field"), "Intramural soccer game");
    assert.equal(titleOf("Due: Sunday, Oct 18 by 11:59 PM — Lab Report 3"), "Lab Report 3");
    assert.equal(titleOf("Office Hours: Mondays 3–4:30pm, Gates 122"), "Office Hours");
  });

  test("keeps names joined by a dash or colon", () => {
    assert.equal(titleOf("Study group – CS 2110 prelim review"), "Study group – CS 2110 prelim review");
    assert.equal(titleOf("Webinar: Intro to ML, Oct 28 at 1 PM CT"), "Webinar: Intro to ML");
  });

  test("keeps the place when it's the subject", () => {
    assert.match(titleOf("The Writing Center will be closed on Monday, October 12"), /^The Writing Center/);
  });
});

describe("tidyTitle", () => {
  test("cleans emoji, shouting, and lowercase starts", () => {
    assert.equal(tidyTitle("🎃 PUMPKIN CARVING NIGHT 🎃"), "Pumpkin Carving Night");
    assert.equal(tidyTitle("blood drive!"), "Blood drive");
    assert.equal(tidyTitle("Bake sale is"), "Bake sale");
  });

  test("drops a month abbreviation left over from a date column", () => {
    assert.equal(tidyTitle("Oct Jazz on the Quad"), "Jazz on the Quad");
    assert.equal(tidyTitle("OCT Night Market"), "Night Market");
    assert.equal(tidyTitle("Dec. Holiday Party"), "Holiday Party");
  });

  test("keeps titles that start with a full month name or a lowercase word", () => {
    assert.equal(tidyTitle("May Day Parade"), "May Day Parade");
    assert.equal(tidyTitle("March Madness Watch Party"), "March Madness Watch Party");
    assert.equal(tidyTitle("Octopus Cafe Opening"), "Octopus Cafe Opening");
    assert.equal(tidyTitle("Oct"), "Oct");
  });
});

describe("titleFromLine", () => {
  test("cuts at the first date or time", () => {
    assert.equal(titleFromLine("Coffee chat w/ recruiters 10/20 9:30-10:30am"), "Coffee chat w/ recruiters");
    assert.equal(titleFromLine("Taco Tuesday"), "Taco Tuesday");
  });

  test("cuts at a weekday with a time or 'on' before it", () => {
    assert.equal(titleFromLine("Study group Friday at 7"), "Study group");
    assert.equal(titleFromLine("Study group on Friday"), "Study group");
  });

  test("cuts at course day codes", () => {
    assert.equal(titleFromLine("Club meets MWF 4pm"), "Club");
    assert.equal(titleFromLine("CS 2110 lecture MWF 10:10am"), "CS 2110 lecture");
    assert.equal(titleFromLine("Yoga TTh 7am"), "Yoga");
  });

  test("keeps names that contain a weekday", () => {
    for (const name of ["Black Friday 5K", "Super Saturday 2026", "Freaky Friday screening", "Friday Night Lights"]) {
      assert.equal(titleFromLine(name), name);
    }
  });
});

describe("findLocation", () => {
  const placeOf = (text) => findLocation(text.split("\n"));

  test("reads labels, pins, @ mentions, and links", () => {
    assert.equal(placeOf("Fall Mixer\nLocation: Willard Straight Hall"), "Willard Straight Hall");
    assert.equal(placeOf("Yoga 7am · 📍 Helen Newman Hall"), "Helen Newman Hall");
    assert.equal(placeOf("Coffee chat 10/20 9:30am @ Statler Café, 8pm"), "Statler Café");
    assert.equal(placeOf("Standup (Zoom: https://x.zoom.us/j/1)"), "https://x.zoom.us/j/1");
  });

  test("reads addresses, rooms, and venue names", () => {
    assert.equal(placeOf("Party\nThe Haunt, 702 Willow Ave, Ithaca, NY"), "The Haunt, 702 Willow Ave, Ithaca, NY");
    assert.equal(placeOf("Resume Workshop, 10/21, 12:20 PM, 102 Mann Library"), "102 Mann Library");
    assert.equal(placeOf("Office Hours: Mondays 3–4:30pm, Gates 122"), "Gates 122");
    assert.equal(placeOf("Career fair on Oct 22 in Barton Hall."), "Barton Hall");
    assert.equal(placeOf("dinner tmrw at 7 at Moosewood?"), "Moosewood");
    assert.equal(placeOf("Midterm — Oct 13, 7:30 PM, Statler Auditorium"), "Statler Auditorium");
  });

  test("doesn't read a date as a building and room", () => {
    assert.equal(findLocation(["Midterm Oct 30 7:30pm PT"]), "");
    assert.equal(findLocation(["Final Oct 30 7pm"]), "");
    assert.equal(findLocation(["Office hours in Barnes Hall 110"]), "Barnes Hall 110");
  });

  test("takes just the address from a one-line event", () => {
    assert.equal(findLocation(["Dinner with Sam Oct 22 6:30pm at 130 College Ave"]), "130 College Ave");
    assert.equal(titleOf("Dinner with Sam Oct 22 6:30pm at 130 College Ave"), "Dinner with Sam");
  });

  test("ignores things that only look like places", () => {
    assert.equal(placeOf("Over 100 employers will be there"), "");
    assert.equal(placeOf("Women in Tech Panel"), "");
    assert.equal(placeOf("Thanks,\nThe Writing Center"), "");
  });
});
