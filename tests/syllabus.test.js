const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const syllabus = require("../src/lib/syllabus.js");

const NOW = new Date(2026, 9, 4, 12, 0); // Sun, Oct 4, 2026
const SYLLABUS = `CS 2110: Object-Oriented Programming — Fall 2026
Week 1 | Tue, Aug 25 | Introduction
Week 3 | Sep 8 | Recursion; HW 1 due Sep 10 11:59pm
Sep 22 – Quiz 1
Prelim 1: Oct 13, 7:30-9:00pm
Fall break Oct 10-13 (no class)
Project proposal due Oct 30
Final Exam Dec 15 9am-11:30am
Office hours: Tuesdays 3pm`;

const summary = (items) => items.map((item) => [item.title, item.kind, item.date]);

describe("findItems", () => {
  const items = syllabus.findItems(SYLLABUS, NOW);

  test("finds every dated row, oldest first, and skips undated ones", () => {
    assert.deepEqual(summary(items), [
      ["Introduction", "class", "2026-08-25"],
      ["Recursion", "class", "2026-09-08"],
      ["HW 1 due", "due", "2026-09-10"],
      ["Quiz 1", "quiz", "2026-09-22"],
      ["Fall break (no class)", "no-class", "2026-10-10"],
      ["Prelim 1", "exam", "2026-10-13"],
      ["Project proposal due", "due", "2026-10-30"],
      ["Final Exam", "exam", "2026-12-15"],
    ]);
  });

  test("keeps earlier dates in this term instead of moving them to next year", () => {
    assert.equal(items[0].date, "2026-08-25");
    assert.equal(items[0].past, true);
  });

  test("picks upcoming exams, quizzes, deadlines, and days off, but not past rows or lecture topics", () => {
    assert.deepEqual(
      items.filter((item) => item.selected).map((item) => item.title),
      ["Fall break (no class)", "Prelim 1", "Project proposal due", "Final Exam"]
    );
  });

  test("reads times: exam ranges, and deadlines ending when they're due", () => {
    const prelim = items.find((item) => item.title === "Prelim 1");
    assert.deepEqual([prelim.startTime, prelim.endTime, prelim.allDay], ["19:30", "21:00", false]);
    const homework = items.find((item) => item.title === "HW 1 due");
    assert.deepEqual([homework.startTime, homework.endTime], ["23:29", "23:59"]);
    const breakDays = items.find((item) => item.kind === "no-class");
    assert.deepEqual([breakDays.date, breakDays.endDate, breakDays.allDay], ["2026-10-10", "2026-10-13", true]);
  });

  test("handles a spring syllabus read in March", () => {
    const spring = syllabus.findItems(
      "Jan 20 First day of class\nFeb 14 Midterm 1\nMar 9-13 Spring break\nApr 28 Final paper due\n4/30 Quiz 6",
      new Date(2026, 2, 1)
    );
    assert.deepEqual(
      spring.map((item) => [item.title, item.date, item.past]),
      [
        ["First day of class", "2026-01-20", true],
        ["Midterm 1", "2026-02-14", true],
        ["Spring break", "2026-03-09", false],
        ["Final paper due", "2026-04-28", false],
        ["Quiz 6", "2026-04-30", false],
      ]
    );
  });

  test("drops repeated rows and empty text", () => {
    assert.equal(syllabus.findItems("Oct 20 Quiz 2\nOct 20 Quiz 2", NOW).length, 1);
    assert.deepEqual(syllabus.findItems("", NOW), []);
  });
});

describe("toDraft and guessCourse", () => {
  test("labels events with the course and files them under Academic", () => {
    const [prelim] = syllabus.findItems("Prelim 1: Oct 13, 7:30-9:00pm", NOW);
    const draft = syllabus.toDraft(prelim, syllabus.guessCourse(SYLLABUS));
    assert.equal(draft.title, "CS 2110 · Prelim 1");
    assert.equal(draft.category, "academic");
    assert.equal(draft.details, "From the syllabus: Prelim 1: Oct 13, 7:30-9:00pm");
    const [dayOff] = syllabus.findItems("Oct 12 – No class (holiday)", NOW);
    assert.equal(syllabus.toDraft(dayOff).category, "other");
  });

  test("finds a course code near the top", () => {
    assert.equal(syllabus.guessCourse("MATH 1920 Syllabus\nSpring 2026"), "MATH 1920");
    assert.equal(syllabus.guessCourse("Welcome to class"), "");
  });
});

describe("PDF text lines", () => {
  const { linesFromItems } = require("../src/lib/pdf-text.js");
  const item = (str, x, y, width = str.length * 5) => ({ str, transform: [10, 0, 0, 10, x, y], width });

  test("rebuilds lines top to bottom, left to right, with table columns kept apart", () => {
    const lines = linesFromItems([
      item("Midterm 1", 200, 700),
      item("Oct 14", 100, 700.5),
      item("CS 2110 Syllabus", 72, 760),
      item("Week 5", 20, 699),
      item("HW 3 due", 100, 680),
      item("Oct 20", 146, 680),
      item("  ", 300, 680),
    ]);
    assert.deepEqual(lines, ["CS 2110 Syllabus", "Week 5 | Oct 14 | Midterm 1", "HW 3 due Oct 20"]);
  });

  test("feeds straight into the date finder", () => {
    const lines = linesFromItems([item("Prelim 1", 72, 700), item("Oct 13, 7:30-9:00pm", 140, 700)]);
    const [prelim] = syllabus.findItems(lines.join("\n"), NOW);
    assert.deepEqual([prelim.title, prelim.date, prelim.startTime], ["Prelim 1", "2026-10-13", "19:30"]);
  });
});
