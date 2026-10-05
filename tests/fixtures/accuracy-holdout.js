/**
 * Held-out accuracy set: written after the parser was tuned on
 * accuracy-cases.js, to estimate accuracy on text it hasn't seen.
 * Don't tune the parser against these; add new cases here instead.
 * Same format as accuracy-cases.js; "today" is Sunday, October 4, 2026.
 */
const { NOW } = require("./accuracy-cases.js");

const CASES = [
  {
    source: "flyer",
    text: "FREE PIZZA 🍕 Info session for Teach For America — Mon Oct 26, 6pm, Goldwin Smith Hall 132",
    expected: {
      titleIncludes: "Info session for Teach For America",
      date: "2026-10-26",
      startTime: "18:00",
      location: "Goldwin Smith Hall 132",
      category: "work",
    },
  },
  {
    source: "email",
    text: "Dear students,\nThe Writing Center will be closed on Monday, October 12 for Indigenous Peoples' Day.\nSincerely, The Writing Center",
    expected: { titleIncludes: "Writing Center", date: "2026-10-12", allDay: true },
  },
  {
    source: "events calendar",
    text: "Jazz Ensemble Fall Concert\nSaturday, November 21, 2026 at 7:30 p.m.\nBailey Hall\nFree and open to the public",
    expected: {
      title: "Jazz Ensemble Fall Concert",
      date: "2026-11-21",
      startTime: "19:30",
      location: "Bailey Hall",
      category: "social",
    },
  },
  {
    source: "course page",
    text: "Physics 1112 prelim 2: Thu Nov 12, 7:30pm, Rockefeller 201",
    expected: {
      titleIncludes: "prelim 2",
      date: "2026-11-12",
      startTime: "19:30",
      location: "Rockefeller 201",
      category: "academic",
    },
  },
  {
    source: "club site",
    text: "Running club meets Tues and Thurs at 6:30am by the clocktower",
    expected: { titleIncludes: "Running club", startTime: "06:30", repeat: "WEEKLY:TU,TH", category: "fitness" },
  },
  {
    source: "group chat",
    text: "Thanksgiving dinner potluck 🦃 Thursday 11/26 5pm, bring a dish! Location: Cascadilla Hall lounge",
    expected: {
      title: "Thanksgiving dinner potluck",
      date: "2026-11-26",
      startTime: "17:00",
      location: "Cascadilla Hall lounge",
      category: "social",
    },
  },
  {
    source: "recruiter email",
    text: "Interview with Google — 10/27 @ 11:30 AM PT (Google Meet link: meet.google.com/abc-defg-hij)",
    expected: {
      title: "Interview with Google",
      date: "2026-10-27",
      startTime: "11:30",
      timeZone: "America/Los_Angeles",
      location: "meet.google.com/abc-defg-hij",
      category: "work",
    },
  },
  {
    source: "club site",
    text: "Club soccer tryouts Oct 10-11, 2-4pm, Jessup Field",
    expected: {
      title: "Club soccer tryouts",
      date: "2026-10-10",
      startTime: "14:00",
      endTime: "16:00",
      repeat: "DAILY:until 2026-10-11",
      location: "Jessup Field",
      category: "fitness",
    },
  },
  {
    source: "instagram",
    text: "Ski trip to Greek Peak! Jan 23 2027, bus leaves 7am from Willard Straight",
    expected: { title: "Ski trip to Greek Peak", date: "2027-01-23", startTime: "07:00", category: "fitness" },
  },
  {
    source: "canvas",
    text: "Final project due Dec 9 at noon",
    expected: { title: "Final project due", date: "2026-12-09", startTime: "12:00", category: "academic" },
  },
  {
    source: "flyer",
    text: "Diwali celebration 🪔 Sat 11/7 6–10 PM | Statler Hall",
    expected: {
      title: "Diwali celebration",
      date: "2026-11-07",
      startTime: "18:00",
      endTime: "22:00",
      location: "Statler Hall",
    },
  },
  {
    source: "calendar invite",
    text: "Weekly 1:1 with Prof. Lee every Friday 2:30-3pm",
    expected: {
      titleIncludes: "1:1 with Prof. Lee",
      date: "2026-10-09",
      startTime: "14:30",
      endTime: "15:00",
      repeat: "WEEKLY:FR",
      category: "work",
    },
  },
  {
    source: "newsletter",
    text: "Hot cocoa social Fri Dec 4 3:00-5:00 in the Big Red Barn",
    expected: {
      title: "Hot cocoa social",
      date: "2026-12-04",
      startTime: "15:00",
      endTime: "17:00",
      location: "Big Red Barn",
      category: "social",
    },
  },
  {
    source: "career center",
    text: "Mock interviews: Wednesday 10/21, 9am–12pm, Career Services (Barnes Hall)",
    expected: { title: "Mock interviews", date: "2026-10-21", startTime: "09:00", endTime: "12:00", category: "work" },
  },
  {
    source: "library",
    text: "Book club 📚 last Thursday of every month, 7pm, Collegetown Library",
    expected: {
      title: "Book club",
      date: "2026-10-29",
      startTime: "19:00",
      repeat: "MONTHLY:-1TH",
      location: "Collegetown Library",
    },
  },
  {
    source: "career center",
    text: "Engineering Career Fair\nSept 30, 2026 · 11am – 4pm\nBarton Hall",
    expected: {
      title: "Engineering Career Fair",
      date: "2026-09-30",
      startTime: "11:00",
      endTime: "16:00",
      location: "Barton Hall",
      category: "work",
    },
  },
  {
    source: "group chat",
    text: "Grad school info session tomorrow 4-5 in Goldwin Smith 142",
    expected: {
      title: "Grad school info session",
      date: "2026-10-05",
      startTime: "16:00",
      endTime: "17:00",
      location: "Goldwin Smith 142",
      category: "work",
    },
  },
  {
    source: "lab slack",
    text: "Lab meeting moved to Thursday at 10 in Weill 226",
    expected: {
      titleIncludes: "Lab meeting",
      date: "2026-10-08",
      startTime: "10:00",
      location: "Weill 226",
      category: "academic",
    },
  },
  {
    source: "flyer",
    text: "Halloween 5K costume run — Oct 31, 9am, start at Beebe Lake",
    expected: {
      title: "Halloween 5K costume run",
      date: "2026-10-31",
      startTime: "09:00",
      location: "Beebe Lake",
      category: "fitness",
    },
  },
  {
    source: "text message",
    text: "Friendsgiving at Maya's place Sat 11/21 6pm",
    expected: { titleIncludes: "Friendsgiving", date: "2026-11-21", startTime: "18:00" },
  },
  {
    source: "syllabus",
    text: "Exam 2 is next Wednesday (10/14) during lecture",
    expected: { title: "Exam 2", date: "2026-10-14", category: "academic" },
  },
  {
    source: "volunteer site",
    text: "Volunteer at the Ithaca food bank every Saturday morning 9-12",
    expected: {
      titleIncludes: "Volunteer at the Ithaca food bank",
      startTime: "09:00",
      endTime: "12:00",
      repeat: "WEEKLY:SA",
    },
  },
  {
    source: "department site",
    text: "Tues 10/13 | 12:15–1:15 | Brown bag lunch talk: AI ethics | Gates G01",
    expected: {
      title: "Brown bag lunch talk: AI ethics",
      date: "2026-10-13",
      startTime: "12:15",
      endTime: "13:15",
      location: "Gates G01",
    },
  },
];

module.exports = { NOW, CASES };
