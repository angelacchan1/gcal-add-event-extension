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
  /** Add the real capture-page URL without asking the model to guess it. */
  function withSourceLink(event, source) {
    try {
      const url = new URL(source);
      if (!["http:", "https:"].includes(url.protocol)) return event;
      url.username = "";
      url.password = "";
      url.hash = "";
      for (const key of [...url.searchParams.keys()]) {
        if (
          /^(utm_|fbclid$|gclid$|msclkid$|access_token$|id_token$|token$|auth$|authorization$|session$|sessionid$|code$|api_key$)/i.test(
            key
          )
        )
          url.searchParams.delete(key);
      }
      const details = String(event.details || "");
      return {
        ...event,
        url: url.href,
        details: details.includes(`Source: ${url.href}`) ? details : `Source: ${url.href}\n\n${details}`.trim(),
      };
    } catch {
      return event;
    }
  }
  const api = { meetingLinks, withMeetingLinks, withSourceLink };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).eventLinks = api;
})(globalThis);
