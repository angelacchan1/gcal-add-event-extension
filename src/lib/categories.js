/**
 * Event categories and keyword-based category suggestions.
 * Pure logic: shared by the event card, the background worker, and the dashboard.
 */
(function (global) {
  "use strict";

  /**
   * Fixed order matters: dashboard colors are assigned by position and must
   * never change when data is filtered (color follows the category, not its rank).
   * @typedef {{ id: string, label: string }} Category
   * @type {ReadonlyArray<Category>}
   */
  const CATEGORIES = Object.freeze([
    { id: "fitness", label: "Fitness" },
    { id: "before-lunch", label: "Before lunch" },
    { id: "academic", label: "Academic" },
    { id: "social", label: "Social" },
    { id: "work", label: "Work" },
    { id: "other", label: "Other" },
  ]);

  const DEFAULT_CATEGORY_ID = "other";
  const LUNCH_TIME = "12:00";

  // Checked in order; the first category with a matching keyword wins.
  const KEYWORD_RULES = [
    {
      id: "fitness",
      pattern:
        /\b(gym|yoga|run|running|jog|workout|fitness|pilates|spin|cycling|hike|hiking|swim|lift|lifting|crossfit|5k|10k|marathon|climb|climbing|bootcamp|zumba|hiit|soccer|basketball|tennis|volleyball)\b/i,
    },
    {
      id: "academic",
      pattern:
        /\b(lecture|class|exam|midterm|final|quiz|seminar|office hours|study|thesis|lab|recitation|homework|assignment|colloquium|defense|tutoring)\b/i,
    },
    {
      id: "work",
      pattern:
        /\b(meeting|interview|standup|stand-up|sync|1:1|one-on-one|deadline|shift|client|onboarding|all-hands|webinar)\b/i,
    },
    {
      id: "social",
      pattern:
        /\b(party|mixer|dinner|drinks|brunch|birthday|social|hangout|concert|game night|festival|potluck|happy hour|formal|gala)\b/i,
    },
  ];

  /**
   * @param {string} id
   * @returns {boolean}
   */
  function isValidCategory(id) {
    return CATEGORIES.some((category) => category.id === id);
  }

  /**
   * @param {string} id
   * @returns {string} display label, falling back to "Other"
   */
  function categoryLabel(id) {
    return (CATEGORIES.find((category) => category.id === id) ?? CATEGORIES[CATEGORIES.length - 1]).label;
  }

  /**
   * Guesses a category from the event's words, then its time of day.
   * The user can always change it in the card; this only sets the default.
   *
   * @param {{ title?: string, details?: string, startTime?: string, allDay?: boolean }} draft
   * @returns {string} category id
   */
  function suggestCategory({ title = "", details = "", startTime = "", allDay = false }) {
    const text = `${title}\n${details}`;
    const keywordMatch = KEYWORD_RULES.find((rule) => rule.pattern.test(text));
    if (keywordMatch) return keywordMatch.id;
    if (!allDay && startTime && startTime < LUNCH_TIME) return "before-lunch";
    return DEFAULT_CATEGORY_ID;
  }

  const api = { CATEGORIES, DEFAULT_CATEGORY_ID, isValidCategory, categoryLabel, suggestCategory };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).categories = api;
})(globalThis);
