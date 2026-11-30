/* Direct manipulation of confirmed extension-created events, with server-side account and ETag checks. */
(function () {
  "use strict";
  const { el } = globalThis.SnapCal.dom;
  const { dateParser: dates, timeZones: zones } = globalThis.SnapCal;
  const section = el("section", { className: "saved-calendar-events", "aria-labelledby": "saved-calendar-title" });
  const list = el("div", { className: "saved-calendar-list", role: "list" });
  const status = el("p", { role: "status", "aria-live": "polite", className: "feedback-status" });
  const undo = el("button", { type: "button", className: "button ghost", hidden: true }, ["Undo move"]);
  const refresh = el("button", { type: "button", className: "button ghost" }, ["Refresh saved events"]);
  section.classList.add("sh-card");
  section.append(
    el("h2", { id: "saved-calendar-title", className: "sh-card-title" }, ["Saved calendar events"]),
    el("p", { className: "sh-card-note" }, [
      "Drag one onto a day to move it, or choose a date. Confirmed saves from this device’s recent history.",
    ]),
    refresh,
    list,
    status,
    undo
  );
  // The tray beside the week (design 2b), above the Semester Wrapped card.
  const tray = document.getElementById("planner-tray");
  if (tray) tray.prepend(section);
  else document.getElementById("planner-view").append(section);
  let revision = 0,
    entries = [],
    dragged = null,
    busy = false,
    undoMove = null;
  async function ask(message) {
    const result = await chrome.runtime.sendMessage(message);
    if (!result || result.ok === false) throw new Error(result?.error || "Calendar request failed. Try again.");
    return result;
  }
  function draft(live) {
    if (live.recurrence?.length || live.recurringEventId) throw new Error("Move recurring events in Google Calendar.");
    const allDay = Boolean(live.start?.date),
      timeZone = live.start?.timeZone || "UTC";
    const start = allDay
      ? { date: live.start.date, time: "" }
      : zones.utcToZoned(new Date(live.start.dateTime), timeZone);
    const end = allDay
      ? { date: dates.addDays(live.end.date, -1), time: "" }
      : zones.utcToZoned(new Date(live.end.dateTime), timeZone);
    return {
      title: live.summary || "Calendar event",
      date: start.date,
      endDate: end.date,
      startTime: start.time,
      endTime: end.time,
      allDay,
      timeZone,
      location: live.location || "",
      details: live.description || "",
    };
  }
  function identity(entry) {
    return { receiptId: entry.receiptId, id: entry.id };
  }
  async function loadLive(entry) {
    const result = await ask({ type: "EVENT_LOAD", ...identity(entry) });
    if (!result.event) throw new Error("Couldn’t load current Calendar details. Refresh and try again.");
    return result.event;
  }
  function draw() {
    list.replaceChildren(
      ...entries.map((entry) => {
        const event = entry.event;
        const tile = el(
          "article",
          { className: "saved-event-tile", role: "listitem", draggable: !busy, tabIndex: 0, "data-event-id": entry.id },
          [
            el("h3", {}, [event.title || "Calendar event"]),
            el("p", { className: "saved-event-meta" }, [
              `${event.date || "Date unavailable"} · ${event.allDay ? "All day" : event.startTime || "Time unavailable"}`,
            ]),
          ]
        );
        const preview = el("div", { className: "saved-event-preview", hidden: true });
        let previewRevision = 0;
        async function reveal() {
          if (!preview.hidden) return;
          preview.hidden = false;
          details.setAttribute("aria-expanded", "true");
          preview.textContent = "Loading current event details…";
          const request = ++previewRevision,
            current = revision;
          try {
            const details = draft(await loadLive(entry));
            if (request !== previewRevision || current !== revision || !tile.isConnected) return;
            entry.event = details;
            tile.querySelector("h3").textContent = details.title;
            tile.querySelector(".saved-event-meta").textContent =
              `${details.date} · ${details.allDay ? "All day" : details.startTime}`;
            if (document.activeElement !== date) date.value = details.date;
            preview.textContent = `${details.date} · ${details.allDay ? "All day" : `${details.startTime}–${details.endTime}`} · ${details.location || "No location"} · ${globalThis.SnapCal.categories.categoryLabel(entry.category)}`;
          } catch (error) {
            if (current === revision) preview.textContent = error.message;
          }
        }
        const details = el("button", { type: "button", className: "button ghost", "aria-expanded": "false" }, [
          "Event details",
        ]);
        details.addEventListener("click", () => {
          if (preview.hidden) {
            reveal();
            details.setAttribute("aria-expanded", "true");
          } else {
            preview.hidden = true;
            previewRevision++;
            details.setAttribute("aria-expanded", "false");
          }
        });
        tile.addEventListener("mouseenter", () => {
          if (matchMedia("(hover: hover)").matches) reveal();
        });
        tile.addEventListener("focusin", (event) => {
          if (event.target === tile) reveal();
        });
        tile.addEventListener("keydown", (event) => {
          if (event.key === "Escape") {
            preview.hidden = true;
            previewRevision++;
            details.setAttribute("aria-expanded", "false");
          }
        });
        const date = el("input", {
          type: "date",
          value: event.date || "",
          "aria-label": `New date for ${event.title || "event"}`,
          disabled: busy,
        });
        const move = el("button", { type: "button", className: "button ghost", disabled: busy }, ["Move event"]);
        move.addEventListener("click", () => moveEvent(entry, date.value));
        tile.addEventListener("dragstart", (event) => {
          if (busy) return event.preventDefault();
          dragged = entry;
          event.dataTransfer.setData("text/plain", entry.id);
          event.dataTransfer.effectAllowed = "move";
          tile.classList.add("is-dragging");
        });
        tile.addEventListener("dragend", () => {
          dragged = null;
          tile.classList.remove("is-dragging");
          clearTargets();
        });
        tile.append(details, preview, el("div", { className: "saved-event-move" }, [date, move]));
        return tile;
      })
    );
    if (!entries.length)
      list.replaceChildren(
        globalThis.SnapCal.dom.emptyState({
          title: "No saved calendar events",
          text: "Events you save to Google Calendar appear here.",
          href: "../import/import.html",
          label: "Add event",
        })
      );
  }
  function clearTargets() {
    document.querySelectorAll("[data-drop-target]").forEach((node) => node.removeAttribute("data-drop-target"));
  }
  const grid = document.getElementById("week-grid");
  grid.addEventListener("dragover", (event) => {
    const day = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (event.target).closest("[data-day]"));
    if (!day || !dragged || busy) return;
    event.preventDefault();
    clearTargets();
    day.dataset.dropTarget = "true";
    event.dataTransfer.dropEffect = "move";
  });
  grid.addEventListener("dragleave", (event) => {
    if (!grid.contains(/** @type {Node} */ (event.relatedTarget))) clearTargets();
  });
  grid.addEventListener("drop", (event) => {
    const day = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (event.target).closest("[data-day]"));
    if (!day || !dragged || busy) return;
    event.preventDefault();
    const entry = dragged;
    dragged = null;
    clearTargets();
    moveEvent(entry, day.dataset.day);
  });
  async function moveEvent(entry, date) {
    if (busy || !/^\d{4}-\d{2}-\d{2}$/.test(date) || dates.formatIsoDate(dates.parseIsoDate(date)) !== date) {
      if (!busy) status.textContent = "Choose a valid destination date.";
      return;
    }
    busy = true;
    refresh.disabled = true;
    undo.disabled = true;
    const current = revision;
    section.setAttribute("aria-busy", "true");
    status.textContent = "Moving the original Calendar event…";
    draw();
    try {
      const live = await loadLive(entry),
        original = draft(live);
      if (current !== revision) return;
      const delta = dates.daysBetween(original.date, date);
      const moved = { ...original, date, endDate: dates.addDays(original.endDate || original.date, delta) };
      const result = await ask({ type: "EVENT_UPDATE", ...identity(entry), etag: live.etag, event: moved });
      if (current !== revision) return;
      entry.event = moved;
      undoMove = { entry, original, etag: result.event?.etag };
      undo.hidden = false;
      status.textContent = `Moved “${moved.title}” to ${date}.`;
    } catch (error) {
      if (current === revision) status.textContent = error.message;
    } finally {
      if (current === revision) {
        busy = false;
        section.setAttribute("aria-busy", "false");
        refresh.disabled = false;
        undo.disabled = false;
        draw();
        if (document.activeElement === document.body) {
          const replacement = [...list.querySelectorAll(".saved-event-tile")].find(
            (node) => /** @type {HTMLElement} */ (node).dataset.eventId === entry.id
          );
          /** @type {HTMLElement} */ (replacement)?.focus({ preventScroll: true });
        }
      }
    }
  }
  undo.addEventListener("click", async () => {
    if (!undoMove || busy) return;
    busy = true;
    undo.disabled = true;
    refresh.disabled = true;
    const current = revision,
      change = undoMove;
    try {
      const live = await loadLive(change.entry);
      if (current !== revision) return;
      if (!change.etag || live.etag !== change.etag)
        throw new Error("This event changed again. Open Calendar to review it before undoing.");
      await ask({ type: "EVENT_UPDATE", ...identity(change.entry), etag: live.etag, event: change.original });
      if (current !== revision) return;
      change.entry.event = change.original;
      undoMove = null;
      undo.hidden = true;
      status.textContent = "Move undone.";
    } catch (error) {
      if (current === revision) status.textContent = error.message;
    } finally {
      if (current === revision) {
        busy = false;
        undo.disabled = false;
        refresh.disabled = false;
        draw();
      }
    }
  });
  async function reload() {
    section.setAttribute("aria-busy", "false");
    const current = ++revision;
    entries = [];
    undoMove = null;
    undo.hidden = true;
    busy = false;
    refresh.disabled = true;
    status.textContent = "";
    draw();
    try {
      const session = /** @type {any} */ (
        (await chrome.storage.session.get("googleDashboardSession")).googleDashboardSession
      );
      if (current !== revision) return;
      const owner = session?.user?.email || "";
      if (!owner) return;
      const result = await ask({ type: "RECOVERY_LIST" });
      if (current !== revision) return;
      const seen = new Set();
      entries = (result.receipts || [])
        .slice()
        .reverse()
        .filter((receipt) => receipt.mode === "saved" && !receipt.undone && receipt.email === owner)
        .flatMap((receipt) =>
          (receipt.created || [])
            .map((item, index) => {
              const snapshot =
                receipt.events?.find((event) => event.title === item.label) ||
                (receipt.created.length === receipt.events?.length ? receipt.events[index] : null);
              return {
                id: item.id,
                receiptId: receipt.id,
                calendarId: item.calendarId,
                category: snapshot?.category,
                event: snapshot || { title: item.label || "Calendar event", date: "" },
              };
            })
            .filter((entry) => {
              const key = `${entry.calendarId}:${entry.id}`;
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
            })
        )
        .slice(0, 12);
      status.textContent = entries.length ? "Choose an event to view its current details or move it." : "";
      draw();
    } catch (error) {
      if (current === revision) status.textContent = error.message;
    } finally {
      if (current === revision) refresh.disabled = false;
    }
  }
  refresh.addEventListener("click", reload);
  document.addEventListener("accountrecords", reload);
})();
