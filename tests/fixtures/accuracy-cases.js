/**
 * Accuracy test set: realistic event text with the correct answers.
 * "Today" for every case is Sunday, October 4, 2026, noon (see NOW).
 *
 * Expected fields are only checked when listed. `title` and `location` match
 * ignoring case and punctuation; `titleIncludes` passes when the title
 * contains that text. `events` lists the titles when a sample holds several.
 */
const NOW = new Date(2026, 9, 4, 12, 0);

const CASES = [
  {
    source: "email",
    text: "Hi all,\n\nJoin us for the Fall Career Fair on Thursday, October 22 from 10am to 3pm in Barton Hall. Over 100 employers will be there.\n\nBest,\nCareer Services",
    expected: {
      title: "Fall Career Fair",
      date: "2026-10-22",
      startTime: "10:00",
      endTime: "15:00",
      location: "Barton Hall",
      category: "work",
    },
  },
  {
    source: "instagram",
    text: "🎃 PUMPKIN CARVING NIGHT 🎃\nFriday 10/30 @ 7PM\nAg Quad (rain location: Mann Library)\nFree pumpkins while they last!",
    expected: {
      title: "Pumpkin Carving Night",
      date: "2026-10-30",
      startTime: "19:00",
      endTime: "20:00",
      location: "Ag Quad",
    },
  },
  {
    source: "syllabus",
    text: "Midterm Exam 1 — Tuesday, Oct 13, 7:30–9:00 PM, Statler Auditorium",
    expected: {
      title: "Midterm Exam 1",
      date: "2026-10-13",
      startTime: "19:30",
      endTime: "21:00",
      location: "Statler Auditorium",
      category: "academic",
    },
  },
  {
    source: "newsletter",
    text: "Weekly Meeting\nEvery Wednesday, 6:30pm\nRoom 302, Willard Straight Hall",
    expected: {
      title: "Weekly Meeting",
      date: "2026-10-07",
      startTime: "18:30",
      location: "Room 302, Willard Straight Hall",
      repeat: "WEEKLY:WE",
    },
  },
  {
    source: "eventbrite",
    text: "Sat, Oct 24, 2026 8:00 PM - 11:00 PM EDT\nHalloween Costume Party\nThe Haunt, 702 Willow Ave, Ithaca, NY",
    expected: {
      title: "Halloween Costume Party",
      date: "2026-10-24",
      startTime: "20:00",
      endTime: "23:00",
      timeZone: "America/New_York",
      location: "The Haunt, 702 Willow Ave, Ithaca, NY",
      category: "social",
    },
  },
  {
    source: "text message",
    text: "lets get dinner tmrw at 7 at Moosewood?",
    expected: {
      titleIncludes: "dinner",
      date: "2026-10-05",
      startTime: "19:00",
      location: "Moosewood",
      category: "social",
    },
  },
  {
    source: "course page",
    text: "Office Hours: Mondays 3–4:30pm, Gates 122",
    expected: {
      title: "Office Hours",
      date: "2026-10-05",
      startTime: "15:00",
      endTime: "16:30",
      location: "Gates 122",
      repeat: "WEEKLY:MO",
      category: "academic",
    },
  },
  {
    source: "department site",
    text: "Guest lecture by Dr. Ruha Benjamin\nNovember 5th, 2026 | 4:30 PM ET\nKennedy Hall Call Auditorium",
    expected: {
      title: "Guest lecture by Dr. Ruha Benjamin",
      date: "2026-11-05",
      startTime: "16:30",
      timeZone: "America/New_York",
      location: "Kennedy Hall Call Auditorium",
      category: "academic",
    },
  },
  {
    source: "reminder email",
    text: "Reminder: Your dentist appointment is on 10/15 at 2:45pm.",
    expected: { title: "Dentist appointment", date: "2026-10-15", startTime: "14:45" },
  },
  {
    source: "academic calendar",
    text: "Thanksgiving Break: Nov 25–29 (no classes)",
    expected: { title: "Thanksgiving Break", date: "2026-11-25", endDate: "2026-11-29", allDay: true },
  },
  {
    source: "group chat",
    text: "Intramural soccer game this Sunday 2pm at Helen Newman Field",
    expected: {
      title: "Intramural soccer game",
      date: "2026-10-04",
      startTime: "14:00",
      location: "Helen Newman Field",
      category: "fitness",
    },
  },
  {
    source: "group chat",
    text: "Study group – CS 2110 prelim review\nThurs 10/8, 8–10 PM\nOlin Library 2nd floor",
    expected: {
      title: "Study group – CS 2110 prelim review",
      date: "2026-10-08",
      startTime: "20:00",
      endTime: "22:00",
      location: "Olin Library 2nd floor",
      category: "academic",
    },
  },
  {
    source: "flyer",
    text: "SAVE THE DATE\nAlpha Phi Omega Formal\nSaturday, November 14th\n9 PM – 1 AM\nStatler Ballroom",
    expected: {
      title: "Alpha Phi Omega Formal",
      date: "2026-11-14",
      startTime: "21:00",
      endDate: "2026-11-15",
      endTime: "01:00",
      location: "Statler Ballroom",
      category: "social",
    },
  },
  {
    source: "group chat",
    text: "Bake sale tomorrow outside Okenshields, 11am-2pm!",
    expected: { title: "Bake sale", date: "2026-10-05", startTime: "11:00", endTime: "14:00" },
  },
  {
    source: "handshake",
    text: "Zoom Info Session — Google STEP Internship\nWed Oct 14 · 5:00–6:00pm ET\nhttps://cornell.zoom.us/j/9876543210",
    expected: {
      title: "Zoom Info Session — Google STEP Internship",
      date: "2026-10-14",
      startTime: "17:00",
      endTime: "18:00",
      timeZone: "America/New_York",
      location: "https://cornell.zoom.us/j/9876543210",
      category: "work",
    },
  },
  {
    source: "registrar",
    text: "The deadline to drop classes is October 9.",
    expected: { titleIncludes: "deadline to drop classes", date: "2026-10-09", allDay: true, category: "academic" },
  },
  {
    source: "health center",
    text: "Flu shot clinic Oct 19-20, 9am-4pm, Cornell Health",
    expected: {
      title: "Flu shot clinic",
      date: "2026-10-19",
      startTime: "09:00",
      endTime: "16:00",
      repeat: "DAILY:until 2026-10-20",
    },
  },
  {
    source: "devpost",
    text: "Hackathon 🚀 Oct 17 9:00 AM – Oct 18 5:00 PM",
    expected: { title: "Hackathon", date: "2026-10-17", startTime: "09:00", endDate: "2026-10-18", endTime: "17:00" },
  },
  {
    source: "career center",
    text: "Résumé review drop-in hours\nTuesdays & Thursdays, 1–3 p.m.\nBarnes Hall 110",
    expected: {
      title: "Résumé review drop-in hours",
      date: "2026-10-06",
      startTime: "13:00",
      endTime: "15:00",
      location: "Barnes Hall 110",
      repeat: "WEEKLY:TU,TH",
      category: "work",
    },
  },
  {
    source: "athletics",
    text: "Basketball vs. Princeton — Sat 11/7, tip-off 7pm, Newman Arena",
    expected: {
      title: "Basketball vs. Princeton",
      date: "2026-11-07",
      startTime: "19:00",
      location: "Newman Arena",
      category: "fitness",
    },
  },
  {
    source: "club email",
    text: "Join the Cornell Outing Club for a sunrise hike up Mount Pleasant this Saturday at 6:15am!",
    expected: { title: "Sunrise hike up Mount Pleasant", date: "2026-10-10", startTime: "06:15", category: "fitness" },
  },
  {
    source: "exam schedule",
    text: "Final exam schedule: CS 4780 — Dec 14, 2:00pm–4:30pm, Barton Hall Central",
    expected: {
      titleIncludes: "CS 4780",
      date: "2026-12-14",
      startTime: "14:00",
      endTime: "16:30",
      location: "Barton Hall Central",
      category: "academic",
    },
  },
  {
    source: "instagram",
    text: "Movie night: Spider-Verse 🍿 Fri 8pm, Willard Straight Theatre",
    expected: {
      title: "Movie night: Spider-Verse",
      date: "2026-10-09",
      startTime: "20:00",
      location: "Willard Straight Theatre",
      category: "social",
    },
  },
  {
    source: "club site",
    text: "Yoga in the park — Sundays at 9am through November",
    expected: { title: "Yoga in the park", startTime: "09:00", repeat: "WEEKLY:SU", category: "fitness" },
  },
  {
    source: "handshake",
    text: "Coffee chat w/ recruiters 10/20 9:30-10:30am @ Statler Café",
    expected: {
      title: "Coffee chat w/ recruiters",
      date: "2026-10-20",
      startTime: "09:30",
      endTime: "10:30",
      location: "Statler Café",
      category: "before-lunch",
    },
  },
  {
    source: "canvas announcement",
    text: "TA office hours moved to Friday 10/9 3pm (Zoom: https://cornell.zoom.us/j/111)",
    expected: {
      titleIncludes: "TA office hours",
      date: "2026-10-09",
      startTime: "15:00",
      location: "https://cornell.zoom.us/j/111",
      category: "academic",
    },
  },
  {
    source: "department site",
    text: "Thursday, October 15th from 4:00 to 5:30 PM — Women in Tech Panel, Upson 106",
    expected: {
      title: "Women in Tech Panel",
      date: "2026-10-15",
      startTime: "16:00",
      endTime: "17:30",
      location: "Upson 106",
    },
  },
  {
    source: "group chat",
    text: "Sunday brunch 11-1 at Collegetown Bagels",
    expected: {
      title: "Sunday brunch",
      startTime: "11:00",
      endTime: "13:00",
      location: "Collegetown Bagels",
      category: "social",
    },
  },
  {
    source: "athletics",
    text: "Cornell vs. Harvard Hockey — 11.21.26, 7 PM",
    expected: { title: "Cornell vs. Harvard Hockey", date: "2026-11-21", startTime: "19:00", category: "fitness" },
  },
  {
    source: "venue page",
    text: "Open mic night ~ every first Friday @ Libe Café, 8pm",
    expected: {
      title: "Open mic night",
      date: "2026-11-06",
      startTime: "20:00",
      location: "Libe Café",
      repeat: "MONTHLY:1FR",
      category: "social",
    },
  },
  {
    source: "linkedin",
    text: "Webinar: Intro to Machine Learning, Oct 28 at 1 PM CT",
    expected: {
      title: "Webinar: Intro to Machine Learning",
      date: "2026-10-28",
      startTime: "13:00",
      timeZone: "America/Chicago",
      category: "work",
    },
  },
  {
    source: "mailroom email",
    text: "Package pickup reminder: Mon 10/12 between 9 and 11 am at the mailroom",
    expected: { title: "Package pickup reminder", date: "2026-10-12", startTime: "09:00", endTime: "11:00" },
  },
  {
    source: "registrar",
    text: "Spring registration opens Nov 2 at 7:00 a.m.",
    expected: { title: "Spring registration opens", date: "2026-11-02", startTime: "07:00" },
  },
  {
    source: "canvas",
    text: "Pset 4 due Friday 11:59pm",
    expected: { title: "Pset 4 due", date: "2026-10-09", startTime: "23:59", category: "academic" },
  },
  {
    source: "text message",
    text: "Lunch with Maya at noon tomorrow @ Terrace",
    expected: {
      title: "Lunch with Maya",
      date: "2026-10-05",
      startTime: "12:00",
      location: "Terrace",
      category: "social",
    },
  },
  {
    source: "poster",
    text: "Doors 7pm / Show 8pm — Slope Day Concert, Libe Slope",
    expected: { title: "Slope Day Concert", startTime: "19:00" },
  },
  {
    source: "class schedule",
    text: "Oct 12 – Yoga, 7am\nOct 14 – Spin, 6:30am\nOct 16 – Pilates, 8am",
    expected: { events: ["Yoga", "Spin", "Pilates"] },
  },
  {
    source: "email",
    text: "Hello everyone!\n\nThe Society of Women Engineers invites you to our Fall Banquet on Friday, November 6th at 6:30 PM in the Statler Ballroom. Please RSVP by October 30.\n\nThanks,\nSWE Board",
    expected: { title: "Fall Banquet", date: "2026-11-06", startTime: "18:30", location: "Statler Ballroom" },
  },
  {
    source: "syllabus",
    text: "Mon/Wed/Fri 10:10-11:00am Phillips 101 — CS 3110 Lecture",
    expected: {
      title: "CS 3110 Lecture",
      date: "2026-10-05",
      startTime: "10:10",
      endTime: "11:00",
      location: "Phillips 101",
      repeat: "WEEKLY:MO,WE,FR",
      category: "academic",
    },
  },
  {
    source: "career center",
    text: "Career Services: Resume Workshop, 10/21, 12:20–1:10 PM, 102 Mann Library",
    expected: {
      titleIncludes: "Resume Workshop",
      date: "2026-10-21",
      startTime: "12:20",
      endTime: "13:10",
      location: "102 Mann Library",
      category: "work",
    },
  },
  {
    source: "instagram",
    text: "this friday!! 🎶 acapella showcase 8pm bailey hall, free entry",
    expected: { titleIncludes: "acapella showcase", date: "2026-10-09", startTime: "20:00" },
  },
  {
    source: "canvas",
    text: "Due: Sunday, Oct 18 by 11:59 PM — Lab Report 3",
    expected: { title: "Lab Report 3", date: "2026-10-18", startTime: "23:59" },
  },
  {
    source: "events calendar",
    text: "Dec 3 · 6–8pm · Holiday Cookie Decorating · Big Red Barn",
    expected: {
      title: "Holiday Cookie Decorating",
      date: "2026-12-03",
      startTime: "18:00",
      endTime: "20:00",
      location: "Big Red Barn",
    },
  },
  {
    source: "group chat",
    text: "Tomorrow: blood drive 10-4 in Willard Straight Memorial Room",
    expected: {
      title: "Blood drive",
      date: "2026-10-05",
      startTime: "10:00",
      endTime: "16:00",
      location: "Willard Straight Memorial Room",
    },
  },
  {
    source: "newsletter",
    text: "Next Thursday 6-8 — Bowling night at Helen Newman Lanes",
    expected: {
      title: "Bowling night",
      date: "2026-10-15",
      startTime: "18:00",
      endTime: "20:00",
      location: "Helen Newman Lanes",
    },
  },
];

module.exports = { NOW, CASES };
