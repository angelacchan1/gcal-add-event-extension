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
        /\b(gym|yoga|run|running|jog|workout|fitness|pilates|spin|cycling|bike|biking|hike|hiking|swim|swimming|lift|lifting|crossfit|5k|10k|marathon|triathlon|climb|climbing|bootcamp|zumba|hiit|barre|cardio|boxing|kickboxing|dance|dancing|soccer|basketball|tennis|volleyball|hockey|intramural|intramurals|lacrosse|rowing|skating|ski|skiing|golf|softball|baseball|football|rugby|squash|badminton|frisbee)\b/i,
    },
    {
      id: "academic",
      pattern:
        /\b(lectures?|class|classes|exams?|midterms?|finals?|prelims?|quiz|quizzes|seminar|office hours|study|studying|thesis|lab|labs|lab report|recitation|homework|assignment|psets?|problem sets?|colloquium|defense|tutoring|tutorial|review session|discussion section|syllabus|course)\b/i,
    },
    {
      id: "work",
      pattern:
        /\b(meeting|interview|standup|stand-up|sync|1:1|one-on-one|deadline|shift|client|onboarding|all-hands|webinar|career|careers|internships?|resume|cv|jobs?|networking|info session|information session|recruiting|employers?)\b/i,
    },
    {
      id: "social",
      pattern:
        /\b(party|mixer|dinner|lunch|drinks|brunch|birthday|social|hangout|hang out|concert|jazz|live music|game night|board games|festival|potluck|happy hour|formal|gala|banquet|movie|movies|film screening|open mic|karaoke|trivia|costume|picnic|bonfire|night market|farmers market|showcase|reception|meetup|meet-up)\b/i,
    },
  ];

  /**
   * @param {string} id
   * @returns {boolean}
   */
  function isValidCategory(id) {
    return (
      CATEGORIES.some((category) => category.id === id) ||
      (typeof id === "string" && /^custom:[^<>\r\n]{1,40}$/.test(id) && Boolean(id.slice(7).trim()))
    );
  }

  /**
   * @param {string} id
   * @returns {string} display label, falling back to "Other"
   */
  function categoryLabel(id) {
    if (typeof id === "string" && id.startsWith("custom:") && isValidCategory(id)) return id.slice(7);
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
    // The title is the strongest signal, so it's checked on its own first; accents are ignored ("résumé").
    for (const text of [title, `${title}\n${details}`]) {
      const plain = String(text)
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "");
      const keywordMatch = KEYWORD_RULES.find((rule) => rule.pattern.test(plain));
      if (keywordMatch) return keywordMatch.id;
    }
    if (!allDay && startTime && startTime < LUNCH_TIME) return "before-lunch";
    return DEFAULT_CATEGORY_ID;
  }

  /**
   * Whether the text uses any category's keywords ("class", "meeting", "party", "gym").
   * @param {string} text
   * @returns {boolean}
   */
  const hasCategoryKeyword = (text) => {
    const plain = String(text).normalize("NFKD").replace(/[̀-ͯ]/g, "");
    return KEYWORD_RULES.some((rule) => rule.pattern.test(plain));
  };

  const api = { CATEGORIES, DEFAULT_CATEGORY_ID, isValidCategory, categoryLabel, suggestCategory, hasCategoryKeyword };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).categories = api;
})(globalThis);
