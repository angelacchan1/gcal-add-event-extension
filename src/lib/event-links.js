(function (global) {
  "use strict";
  function meetingLinks(event) {
    const links = new Set();
    for (const match of `${event.details || ""}\n${event.location || ""}`.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
      try {
        const url = new URL(match[0].replace(/[.,;!?)]+$/, ""));
        if (url.username || url.password || url.protocol !== "https:") continue;
        const host = url.hostname.toLowerCase();
        if (
          ["meet.google.com", "zoom.us", "teams.microsoft.com", "teams.live.com", "webex.com"].some(
            (domain) => host === domain || host.endsWith("." + domain)
          )
        )
          links.add(url.href);
      } catch {
        /* Invalid links remain plain notes. */
      }
    }
    return [...links].slice(0, 5);
  }
  function withMeetingLinks(event) {
    const links = meetingLinks(event);
    const details = String(event.details || "");
    const missing = links.filter((url) => !details.includes(url));
    return {
      ...event,
      details: `${details}${missing.length ? "\n\nMeeting: " + missing.join("\n") : ""}`.slice(0, 8000),
    };
  }
  const api = { meetingLinks, withMeetingLinks };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).eventLinks = api;
})(globalThis);
