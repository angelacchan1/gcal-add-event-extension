/**
 * What an on-device model's answer says: its JSON (after the empty <think></think> Qwen3 writes first),
 * with each event checked the way the server checks Gemini's (validatePlan in server/src/ai-assistant.js).
 * Unlike the server, a malformed event is left out instead of rejecting the whole answer: small models
 * now and then write one, and the other readers still vote on the rest.
 */
(function (global) {
  "use strict";

  const MAX_EVENTS = 150;
  const text = (value, limit) => (typeof value === "string" ? value.trim().slice(0, limit) : "");
  const isDate = (value) =>
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  const isTime = (value) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  /** @param {string} date YYYY-MM-DD */
  const nextDay = (date) => new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

  /** @param {string} zone */
  function validZone(zone) {
    if (typeof zone !== "string" || !zone) return "";
    try {
      new Intl.DateTimeFormat("en", { timeZone: zone });
      return zone;
    } catch {
      return "";
    }
  }

  /**
   * One event as the extension's drafts have it, or null when it lacks a title or a real date.
   * @param {any} event
   */
  function cleanEvent(event) {
    const title = text(event?.title, 500);
    if (!title || !isDate(event.date)) return null;
    const startTime = isTime(event.startTime) ? event.startTime : "";
    // No usable start time means all day, whatever the model said.
    const allDay = event.allDay === true || !startTime;
    let endDate = isDate(event.endDate) && event.endDate >= event.date ? event.endDate : event.date;
    let endTime = !allDay && isTime(event.endTime) ? event.endTime : "";
    // An end before the start on the same day ends the next day (9pm–2am); the model forgot to say so.
    // One at the start isn't a range; the card's labeled default fills it instead.
    if (endTime && endDate === event.date && endTime < startTime) endDate = nextDay(event.date);
    else if (endTime && endDate === event.date && endTime === startTime) endTime = "";
    return {
      title,
      date: event.date,
      endDate,
      allDay,
      startTime: allDay ? "" : startTime,
      endTime,
      timeZone: validZone(event.timeZone),
      location: text(event.location, 500),
      details: text(event.details, 3000),
      checks: [],
    };
  }

  /**
   * @param {string} answer the model's reply
   * @returns {{ summary: string, questions: string[], events: any[] }}
   */
  function readAnswer(answer) {
    let raw;
    try {
      raw = JSON.parse(String(answer ?? "").replace(/<think>[\s\S]*?<\/think>/g, ""));
    } catch {
      throw new Error("The on-device AI's answer wasn't readable.");
    }
    const events = (Array.isArray(raw?.events) ? raw.events : []).slice(0, MAX_EVENTS).map(cleanEvent).filter(Boolean);
    const questions = (Array.isArray(raw?.questions) ? raw.questions : [])
      .filter((question) => typeof question === "string" && question.trim())
      .slice(0, 5)
      .map((question) => text(question, 500));
    return { summary: text(raw?.summary, 1500), questions, events };
  }

  const api = { readAnswer };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).localAiAnswer = api;
})(globalThis);
