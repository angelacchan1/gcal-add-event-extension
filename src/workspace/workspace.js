(function () {
  "use strict";
  const SnapCal = globalThis.SnapCal;
  const { el } = SnapCal.dom;
  /** @type {(id: string) => any} */
  const $ = (id) => document.getElementById(id);
  const preferences = SnapCal.localePreferences;
  let editing = null;
  async function ask(message) {
    const response = await chrome.runtime.sendMessage(message);
    if (!response?.ok) throw new Error(response?.error || "Couldn't complete this action. Try again.");
    return response;
  }
  function error(message) {
    $("error").textContent = message;
    $("error").hidden = !message;
  }
  function button(label, action) {
    const control = el("button", { type: "button", className: "button ghost" }, [label]);
    control.addEventListener("click", async () => {
      control.disabled = true;
      error("");
      try {
        await action();
        await render();
      } catch (e) {
        error(e.message);
      } finally {
        control.disabled = false;
      }
    });
    return control;
  }
  function safeLink(url, label) {
    try {
      const target = new URL(url);
      if (
        target.protocol === "https:" &&
        (target.hostname === "calendar.google.com" ||
          (target.hostname === "www.google.com" && target.pathname.startsWith("/calendar/")))
      )
        return el("a", { className: "button ghost", href: target.href, target: "_blank", rel: "noopener" }, [label]);
    } catch {
      /* Invalid link is omitted. */
    }
    return null;
  }
  // ---------- Pieces of the page ----------

  const ICONS = {
    draft:
      '<svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
    batch:
      '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="5" rx="1.5"/><rect x="4" y="11" width="16" height="5" rx="1.5"/><path d="M6 19h12"/></svg>',
    receipt:
      '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="4"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="m9 15 2 2 4-4"/></svg>',
  };
  /** A friendly empty state: what goes here, and what to do next. */
  function empty(icon, title, text, action) {
    return SnapCal.dom.emptyState({ title, text, icon: ICONS[icon], href: action?.href, label: action?.label });
  }
  const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  /** "2 minutes ago", with the exact date and time on hover. */
  function when(at) {
    const seconds = Math.round((at - Date.now()) / 1000);
    const [value, unit] =
      Math.abs(seconds) < 60
        ? [seconds, "second"]
        : Math.abs(seconds) < 3600
          ? [Math.round(seconds / 60), "minute"]
          : Math.abs(seconds) < 86400
            ? [Math.round(seconds / 3600), "hour"]
            : [Math.round(seconds / 86400), "day"];
    return el("time", { dateTime: new Date(at).toISOString(), title: new Date(at).toLocaleString() }, [
      Math.abs(seconds) < 30 ? "just now" : relative.format(value, /** @type {any} */ (unit)),
    ]);
  }
  const events = (count) => `${count} ${count === 1 ? "event" : "events"}`;
  const badge = (text, tone = "") => el("span", { className: `badge ${tone}`.trim() }, [text]);
  /** A list entry: a title with its time, then details and actions. */
  function entry(title, meta, ...rest) {
    return el("article", { className: "entry" }, [
      el("div", { className: "entry-head" }, [el("h3", {}, [title]), el("span", { className: "entry-meta" }, meta)]),
      ...rest,
    ]);
  }
  const actions = (...children) => el("div", { className: "entry-actions" }, children);

  async function render() {
    const state = await ask({ type: "RECOVERY_LIST" });
    $("draft-list").replaceChildren(
      ...(state.drafts.length
        ? state.drafts
            .slice()
            .reverse()
            .map((draft) =>
              entry(
                draft.events[0]?.title || "Untitled draft",
                [events(draft.events.length), " · ", when(draft.at)],
                actions(
                  el(
                    "a",
                    {
                      className: "button primary",
                      href: `../import/import.html?draft=${encodeURIComponent(draft.id)}`,
                    },
                    ["Resume review"]
                  ),
                  button("Delete draft", () => ask({ type: "DRAFT_DELETE", id: draft.id }))
                )
              )
            )
        : [
            empty(
              "draft",
              "No unfinished drafts.",
              "If you start reviewing an event and leave, it waits here for 7 days.",
              { href: "../import/import.html?practice=1", label: "Try a practice event" }
            ),
          ])
    );
    $("batch-list").replaceChildren(
      ...(state.jobs.length
        ? state.jobs
            .slice()
            .reverse()
            .map((job) => {
              const status = job.running ? "Saving" : job.state === "saving" ? "Interrupted" : job.state;
              return entry(
                `${job.completed} of ${job.total} saved`,
                [badge(status, job.state === "saved" ? "good" : job.running ? "" : "warn"), " · ", when(job.at)],
                el("p", { className: "muted" }, [`${job.email} · ${job.calendarId}`]),
                el("progress", { value: job.completed, max: job.total, "aria-label": "Saved events" }),
                job.error ? el("p", { className: "notice-line error" }, [job.error]) : null,
                el("details", {}, [
                  el("summary", {}, ["Individual events"]),
                  ...job.plans.map((plan, index) =>
                    el("p", {}, [`${index + 1}. ${plan.event.title} — ${plan.status || "Pending"}`])
                  ),
                ]),
                actions(
                  !job.running && job.state !== "saved"
                    ? button("Resume safely", () => ask({ type: "BATCH_RESUME", id: job.id }))
                    : null,
                  !job.running
                    ? button("Discard recovery", async () => {
                        if (
                          window.confirm(
                            "Discard this batch's recovery record? This does not delete any events in Google Calendar."
                          )
                        )
                          await ask({ type: "BATCH_DELETE", id: job.id });
                      })
                    : null
                )
              );
            })
        : [
            empty(
              "batch",
              "No batches yet.",
              "When you save several events at once with one-click add, their progress shows here, so an interrupted save can resume safely."
            ),
          ])
    );
    $("receipt-list").replaceChildren(
      ...(state.receipts.length
        ? state.receipts
            .slice()
            .reverse()
            .map((receipt) => {
              const saved = receipt.mode === "saved";
              return entry(
                receipt.events[0]?.title || "Calendar event",
                [when(receipt.at)],
                el("p", { className: "muted" }, [
                  receipt.undone
                    ? badge("Removed from Calendar")
                    : saved
                      ? badge("Saved", "good")
                      : badge("Opened in Calendar — saving not confirmed", "warn"),
                  saved && !receipt.undone ? ` ${receipt.email} · ${receipt.calendarId}` : "",
                ]),
                actions(
                  safeLink(saved ? receipt.created?.[0]?.htmlLink : receipt.link, "Open in Calendar"),
                  saved && !receipt.undone && Date.now() - receipt.at < 1800000
                    ? button("Undo save", () =>
                        ask({
                          type: "UNDO_ADD",
                          created: receipt.created,
                          recordIds: receipt.recordIds,
                          events: receipt.events,
                        })
                      )
                    : null,
                  saved && !receipt.undone && receipt.created?.length === 1
                    ? button("Edit saved event", () => edit(receipt))
                    : null
                ),
                saved && !receipt.undone && receipt.created?.length > 1
                  ? el("details", {}, [
                      el("summary", {}, ["Saved events"]),
                      ...receipt.created.map((item, index) =>
                        el("div", { className: "sub-entry" }, [
                          el("span", {}, [item.label || `Event ${index + 1}`]),
                          actions(
                            safeLink(item.htmlLink, "Open in Calendar"),
                            button("Edit event", () => edit(receipt, item.id))
                          ),
                        ])
                      ),
                    ])
                  : null
              );
            })
        : [
            empty(
              "receipt",
              "No save receipts yet.",
              "Events you add show up here for 30 days, with Undo for the first 30 minutes.",
              { href: "../import/import.html", label: "Add event" }
            ),
          ])
    );
    $("status").textContent = "Saved work is up to date.";
  }

  // The section you're looking at is marked in the switcher.
  const sectionLinks = /** @type {HTMLAnchorElement[]} */ ([...document.querySelectorAll(".section-nav a")]);
  const markSection = (id) =>
    sectionLinks.forEach((link) => link.setAttribute("aria-current", String(link.hash === `#${id}`)));
  // A section picked in the switcher stays marked until you scroll yourself, even when it's too near the end
  // of the page to reach the top (Privacy & data) and an earlier section is still on screen.
  let picked = "";
  for (const type of ["wheel", "touchmove", "keydown"])
    window.addEventListener(type, () => (picked = ""), { passive: true });
  if ("IntersectionObserver" in globalThis) {
    const seen = new Map();
    const watcher = new IntersectionObserver(
      (records) => {
        for (const record of records) seen.set(record.target.id, record.isIntersecting);
        if (picked) return markSection(picked);
        const first = ["drafts", "batches", "receipts", "privacy"].find((id) => seen.get(id));
        if (first) markSection(first);
      },
      { rootMargin: "-140px 0px -45% 0px" }
    );
    for (const id of ["drafts", "batches", "receipts", "privacy"]) watcher.observe($(id));
  }
  picked = ["drafts", "batches", "receipts", "privacy"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "";
  markSection(picked || "drafts");

  // Glide to a section instead of jumping, so it's clear you stayed on the same page.
  const reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  for (const link of sectionLinks) {
    link.addEventListener("click", (event) => {
      const target = document.getElementById(link.hash.slice(1));
      if (!target || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      target.scrollIntoView({ behavior: reducedMotion?.matches ? "auto" : "smooth", block: "start" });
      history.replaceState(null, "", link.hash);
      picked = target.id;
      markSection(target.id);
      target.classList.remove("section-arrived");
      void target.offsetWidth; // restart the cue on a repeat click
      target.classList.add("section-arrived");
      const heading = /** @type {HTMLElement | null} */ (target.querySelector(".section-title"));
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    });
  }

  async function edit(receipt, id = receipt.created[0].id) {
    const { event } = await ask({ type: "EVENT_LOAD", receiptId: receipt.id, id });
    if (event.recurrence?.length || event.recurringEventId)
      throw new Error("Edit recurring series in Google Calendar to choose one occurrence or the entire series.");
    editing = { receiptId: receipt.id, id, etag: event.etag, timeZone: event.start?.timeZone || "UTC" };
    const allDay = Boolean(event.start?.date);
    // If Google omits a zone, normalize offset timestamps to UTC before editing.
    const wall = (value) => {
      const local = SnapCal.timeZones.utcToZoned(new Date(value), editing.timeZone);
      return `${local.date}T${local.time}`;
    };
    const start = allDay ? event.start.date : wall(event.start.dateTime);
    const end = allDay
      ? new Date(Date.parse(event.end.date) - 86400000).toISOString().slice(0, 10)
      : wall(event.end.dateTime);
    for (const [key, value] of Object.entries({
      title: event.summary || "",
      date: start.slice(0, 10),
      "end-date": end.slice(0, 10),
      start: allDay ? "" : start.slice(11),
      end: allDay ? "" : end.slice(11),
      location: event.location || "",
      notes: event.description || "",
    }))
      $("edit-" + key).value = value;
    $("edit-all-day").checked = allDay;
    $("edit-error").hidden = true;
    $("editor").showModal();
  }
  $("edit-cancel").addEventListener("click", () => $("editor").close());
  $("edit-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("edit-save").disabled = true;
    try {
      const event = {
        title: $("edit-title").value.trim(),
        date: $("edit-date").value,
        endDate: $("edit-end-date").value,
        startTime: $("edit-start").value,
        endTime: $("edit-end").value,
        allDay: $("edit-all-day").checked,
        location: $("edit-location").value,
        details: $("edit-notes").value,
        timeZone: editing.timeZone,
      };
      const warnings = SnapCal.calendarUrl.checkEvent(event);
      if (warnings.length) throw new Error(warnings.map((w) => w.message).join(" "));
      await ask({ type: "EVENT_UPDATE", ...editing, event });
      $("editor").close();
      $("status").textContent = "Updated the original Calendar event. No new copy created.";
    } catch (failure) {
      $("edit-error").textContent = failure.message;
      $("edit-error").hidden = false;
    } finally {
      $("edit-save").disabled = false;
    }
  });
  const store = SnapCal.settings.createSettingsStore(chrome.storage.local);
  $("analytics").addEventListener("change", () =>
    store.update({ shareUsage: $("analytics").checked }).catch((e) => error(e.message))
  );
  $("draft-saving").addEventListener("change", async () => {
    try {
      const value = preferences.sanitize((await chrome.storage.local.get(preferences.KEY))[preferences.KEY]);
      await chrome.storage.local.set({ [preferences.KEY]: { ...value, saveDrafts: $("draft-saving").checked } });
    } catch (e) {
      error(e.message);
    }
  });
  $("disconnect").addEventListener("click", async () => {
    try {
      await ask({ type: "CALENDAR_DISCONNECT" });
      $("status").textContent = "Calendar disconnected. Google events are unchanged.";
    } catch (e) {
      error(e.message);
    }
  });
  $("delete-consent").addEventListener("change", () => {
    $("delete-local").disabled = !$("delete-consent").checked;
  });
  $("delete-local").addEventListener("click", async () => {
    try {
      await ask({ type: "RECOVERY_CLEAR" });
      await chrome.storage.local.remove([
        "analyticsRecords",
        "categoryMemory",
        "addedEventFingerprints",
        "localEventTemplates",
        "undoableEvents",
        "serviceHealth",
      ]);
      await chrome.storage.session.remove("recentCaptures");
      await render();
      $("status").textContent = "Local data deleted. Calendar events are unchanged.";
    } catch (e) {
      error(e.message);
    }
  });
  (async () => {
    $("analytics").checked = (await store.get()).shareUsage;
    $("draft-saving").checked = preferences.sanitize(
      (await chrome.storage.local.get(preferences.KEY))[preferences.KEY]
    ).saveDrafts;
    await render();
  })().catch((e) => error(e.message));
})();
