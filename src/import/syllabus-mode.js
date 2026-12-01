/**
 * Syllabus mode on the "Add from an image, text, or syllabus" page: read a syllabus (PDF, image,
 * or pasted text), list every dated item on a timeline (exams, quizzes, deadlines, days off,
 * lecture topics), let the user pick and rename them, then add them all: with one click when
 * Google Calendar is connected, or as one .ics file (or a few Calendar tabs) otherwise.
 */
(function () {
  "use strict";
  const SnapCal = globalThis.SnapCal;

  const { dom, syllabus, calendarActions, calendarExport, reminders } = globalThis.SnapCal;
  const { el } = dom;
  /** @type {(id: string) => any} */
  const $ = (id) => document.getElementById(id);
  // Opening more Calendar tabs than this at once is unfriendly; the .ics file is better then.
  const MAX_TABS = 8;
  const FILTERS = [
    { id: "all", label: "All" },
    { id: "exam", label: "Exams" },
    { id: "quiz", label: "Quizzes" },
    { id: "due", label: "Deadlines" },
    { id: "no-class", label: "Days off" },
    { id: "class", label: "Class topics" },
  ];

  /** @type {Array<ReturnType<typeof syllabus.findItems>[number] & { title: string, aiDraft?: EventDraft }>} */
  let items = [];
  let filter = "all";
  let draftId = crypto.randomUUID();
  let saving = false;
  let extractionRevision = 0;
  let recoveryRequired = false;
  let draftTimer = 0;
  let draftQueue = Promise.resolve();
  const disabledBeforeSave = new Map();
  /** @type {any} */
  let status = { preferences: { addMode: "tab", reminders: null }, connected: false };
  /** @type {{ onDone: (result: any) => void, onShow: () => void }} */
  let hooks = { onDone: () => {}, onShow: () => {} };

  const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short" });
  const monthFormat = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
  const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  /** @param {string} iso */
  const parseDay = (iso) => {
    const [year, month, day] = iso.split("-").map(Number);
    return new Date(year, month - 1, day);
  };
  const timeLabel = (time) => timeFormat.format(new Date(`2000-01-01T${time}:00`));

  /** @param {string} message @param {{ busy?: boolean }} [options] */
  function setStatus(message, { busy = false } = {}) {
    const node = $("syllabus-status");
    node.replaceChildren();
    if (busy) node.append(el("span", { className: "spinner", "aria-hidden": "true" }));
    node.append(message);
  }

  const selected = () => items.filter((item) => item.selected);
  function persistDraft() {
    clearTimeout(draftTimer);
    if (!items.length || status.locale?.saveDrafts === false) return;
    const id = draftId;
    const events = drafts();
    draftQueue = draftQueue
      .catch(() => {})
      .then(async () => {
        const response = events.length
          ? await calendarActions.saveDraft(id, events, "syllabus")
          : await calendarActions.completeDraft(id);
        if (response?.ok === false)
          $("review-note").textContent = "Draft recovery failed. Download an .ics copy before closing.";
      })
      .catch(() => {
        $("review-note").textContent = "Draft recovery unavailable. Download an .ics copy before closing.";
      });
  }
  const queueDraft = () => {
    clearTimeout(draftTimer);
    draftTimer = window.setTimeout(persistDraft, 250);
  };
  window.addEventListener("pagehide", persistDraft);

  /** The picked items as events, labeled with the course. */
  function drafts() {
    const course = $("course-input").value;
    const zone = $("syllabus-zone").value;
    return SnapCal.localePreferences.apply(
      selected().map((item) => ({
        ...syllabus.toDraft(item, course),
        ...(item.aiDraft || {}),
        title: course.trim() ? `${course.trim()} · ${item.title}` : item.title,
        timeZone: zone || item.aiDraft?.timeZone || status.locale?.timeZone || "",
        suggestedCategory: undefined,
      })),
      status.locale
    );
  }
  function lockReview(locked) {
    $("syllabus-review").setAttribute("aria-busy", String(locked));
    for (const control of $("syllabus-review").querySelectorAll("input,select,textarea,button")) {
      if (locked) disabledBeforeSave.set(control, control.disabled);
      control.disabled = locked || disabledBeforeSave.get(control) === true;
    }
    if (!locked) {
      disabledBeforeSave.clear();
      const empty = selected().length === 0;
      $("syllabus-add").disabled = empty || recoveryRequired;
      $("syllabus-ics").disabled = empty;
      $("syllabus-tabs").disabled = empty;
    }
  }

  function renderFilters() {
    $("kind-filter").replaceChildren(
      ...FILTERS.map((entry) => {
        const count = entry.id === "all" ? items.length : items.filter((item) => item.kind === entry.id).length;
        const button = el(
          "button",
          {
            type: "button",
            className: `kind-chip kind-${entry.id}`,
            "aria-pressed": String(filter === entry.id),
            disabled: count === 0,
          },
          [entry.label, el("span", { className: "kind-count" }, [String(count)])]
        );
        button.addEventListener("click", () => {
          filter = entry.id;
          render();
        });
        return button;
      })
    );
  }

  function renderTimeline() {
    const shown = items.filter((item) => filter === "all" || item.kind === filter);
    const rows = [];
    let month = "";
    shown.forEach((item, index) => {
      const date = parseDay(item.date);
      const monthName = monthFormat.format(date);
      if (monthName !== month) {
        month = monthName;
        rows.push(el("li", { className: "timeline-month", "aria-hidden": "true" }, [monthName]));
      }
      const checkbox = el("input", { type: "checkbox", checked: item.selected, "aria-label": `Add ${item.title}` });
      checkbox.addEventListener("change", () => {
        item.selected = checkbox.checked;
        renderSummary();
      });
      const title = el("input", {
        type: "text",
        className: "item-title",
        value: item.title,
        maxLength: 120,
        "aria-label": "Title",
      });
      title.addEventListener("input", () => {
        item.title = title.value.trim() || item.kindLabel;
        queueDraft();
      });
      const when = item.allDay
        ? item.endDate !== item.date
          ? `through ${new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(parseDay(item.endDate))}`
          : "All day"
        : [item.startTime, item.endTime].filter(Boolean).map(timeLabel).join(" – ") || "All day";
      rows.push(
        el(
          "li",
          { className: `timeline-item kind-${item.kind}${item.past ? " past" : ""}`, style: { "--i": String(index) } },
          [
            checkbox,
            el("span", { className: "item-date", "aria-hidden": "true" }, [
              el("small", {}, [dayFormat.format(date)]),
              el("strong", {}, [String(date.getDate())]),
            ]),
            el("span", { className: "item-body" }, [
              title,
              el("span", { className: "item-meta" }, [
                el("span", { className: "kind-pill" }, [item.kindLabel]),
                when,
                item.aiDraft?.durationAssumed ? el("span", { className: "kind-pill" }, ["1-hour default"]) : null,
                !item.allDay && item.startTime && !item.endTime
                  ? el(
                      "button",
                      { type: "button", className: "button ghost small", onclick: () => reviewMissingEnd(item) },
                      ["Set end time"]
                    )
                  : null,
                item.past ? el("span", { className: "past-tag" }, ["Past"]) : null,
              ]),
            ]),
          ]
        )
      );
    });
    $("timeline").replaceChildren(...rows);
  }

  async function reviewMissingEnd(item) {
    if (saving) return;
    saving = true;
    $("syllabus-review").hidden = true;
    $("placeholder").hidden = true;
    try {
      const course = $("course-input").value.trim();
      const draft = {
        ...syllabus.toDraft(item, course),
        ...item.aiDraft,
        title: course ? `${course} · ${item.title}` : item.title,
        timeZone: $("syllabus-zone").value || item.aiDraft?.timeZone || status.locale?.timeZone || "",
      };
      await SnapCal.eventPanel.openEventPanel([draft], {
        source: "syllabus",
        foundText: true,
        container: $("card-slot"),
        calendar: status,
        onSubmit: async (events, options) => {
          await calendarActions.sendToCalendar(events, "syllabus", options);
          const updated = events[0];
          item.aiDraft = updated;
          const prefix = course ? `${course} · ` : "";
          item.title = prefix && updated.title.startsWith(prefix) ? updated.title.slice(prefix.length) : updated.title;
          item.date = updated.date;
          item.endDate = updated.endDate || updated.date;
          item.startTime = updated.startTime;
          item.endTime = updated.endTime;
          item.allDay = updated.allDay;
          item.past = item.endDate < SnapCal.dateParser.formatIsoDate(new Date());
          item.selected = false;
          persistDraft();
        },
      });
    } catch (error) {
      setStatus(error.message);
    } finally {
      saving = false;
      $("syllabus-review").hidden = false;
      render();
    }
  }

  function renderSummary() {
    const count = selected().length;
    $("syllabus-count").textContent =
      `${items.length} ${items.length === 1 ? "date" : "dates"} found · ${count} picked`;
    $("syllabus-add").disabled = count === 0 || saving || recoveryRequired;
    $("syllabus-ics").disabled = count === 0;
    $("syllabus-tabs").disabled = count === 0;
    $("syllabus-ics").classList.remove("primary");
    $("syllabus-ics").classList.add("ghost");
    $("syllabus-tabs").classList.add("primary");
    if (status.connected) {
      $("syllabus-add").hidden = false;
      $("syllabus-add").textContent = `Save ${count} to Calendar`;
      $("syllabus-tabs").hidden = true;
      $("review-note").textContent =
        `Destination: ${status.email || "connected account"} · ${status.preferences.calendarId}. Undo and progress are available in Drafts & History.`;
    } else {
      $("syllabus-add").hidden = true;
      $("syllabus-tabs").hidden = false;
      $("syllabus-tabs").textContent =
        count > MAX_TABS
          ? `Open next ${MAX_TABS} in Google Calendar`
          : `Open ${count === 1 ? "event" : `${count} events`} in Google Calendar`;
      $("review-note").replaceChildren(
        count > MAX_TABS
          ? `Open up to ${MAX_TABS} events at a time and press Save in each Calendar tab. Remaining events stay here. Or `
          : "Press Save in each Calendar tab to finish adding your events. Or ",
        el("a", { href: "../settings/settings.html", target: "_blank" }, ["connect Google Calendar"]),
        " to save all selected events at once. Download .ics is also available."
      );
    }
    queueDraft();
  }

  function render() {
    renderFilters();
    renderTimeline();
    renderSummary();
  }

  const GEMINI_PROMPT =
    "Extract every explicitly dated event, deadline, break and class meeting from this syllabus, up to 150 events. Retain supplied dates and times; do not invent missing times.";
  const MAX_OCR_PAGES = 5;
  /** Some operating systems leave a PDF's type blank; then its name says what it is. */
  const isPdfFile = (file) => file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");

  /**
   * The syllabus's text, read on this computer: typed text as is, a PDF's text layer (scanned pages
   * through OCR), or an image through OCR.
   * @param {string} text @param {(Blob & { type: string, name?: string }) | undefined} file
   */
  async function localText(text, file) {
    if (!file) return text;
    if (!isPdfFile(file)) {
      setStatus("Reading the text in the image…", { busy: true });
      return calendarActions.readTextInImage(await SnapCal.imageInput.toDataUrl(file), 20);
    }
    setStatus("Reading the PDF…", { busy: true });
    let ocrPages = 0;
    const { text: pdf } = await SnapCal.pdfText.readPdf(file, {
      onScannedPage: async (dataUrl, page) => {
        if (++ocrPages > MAX_OCR_PAGES)
          throw new Error(
            `This PDF has more than ${MAX_OCR_PAGES} scanned pages. Split it into smaller files so no events are missed.`
          );
        setStatus(`Page ${page} is a scan. Reading it…`, { busy: true });
        return calendarActions.readTextInImage(dataUrl, 20);
      },
    });
    return pdf;
  }

  /**
   * The syllabus's events: Gemini's when the account has it, otherwise (or once its limit is reached)
   * the built-in syllabus reader's, read on this computer.
   * @returns {Promise<{ events: any[], source: string, local: boolean }>}
   */
  async function readSyllabus(text, file, locale) {
    if (await calendarActions.geminiAvailable()) {
      try {
        const media = file
          ? isPdfFile(file)
            ? await calendarActions.mediaFromFile(file)
            : calendarActions.mediaFromDataUrl(await SnapCal.imageInput.toDataUrl(file))
          : undefined;
        const ai = await calendarActions.readWithGemini(file ? GEMINI_PROMPT : text, { media });
        return { events: ai.events, source: text, local: false };
      } catch (error) {
        if (error.code !== "ai-limit") throw error;
      }
    }
    const source = await localText(text, file);
    const found = SnapCal.dateParser.withDateOrder(locale?.dateOrder || "auto", () => syllabus.findItems(source));
    return { events: found, source, local: true };
  }

  /**
   * Lists the items found in a syllabus.
   * @param {string} text pasted text ("" for a file)
   * @param {(Blob & { type: string, name?: string })} [file] a PDF or an image
   */
  async function show(text, file, revision = ++extractionRevision) {
    const result = await (async () => {
      const nextStatus = await calendarActions.calendarStatus();
      return [nextStatus, await readSyllabus(text, file, nextStatus.locale)];
    })().catch((error) => {
      if (revision === extractionRevision) throw error;
      return null;
    });
    if (!result) return;
    const [nextStatus, read] = result;
    if (revision !== extractionRevision) return;
    status = nextStatus;
    draftId = crypto.randomUUID();
    recoveryRequired = false;
    const today = SnapCal.dateParser.formatIsoDate(new Date());
    if (read.local) items = read.events.map((item) => ({ ...item }));
    else
      items = read.events.map((draft) => {
        const kind = syllabus.kindOf(`${draft.title} ${draft.details || ""}`);
        return {
          ...draft,
          id: crypto.randomUUID(),
          title: draft.title,
          date: draft.date,
          endDate: draft.endDate || draft.date,
          startTime: draft.startTime || "",
          endTime: draft.endTime || "",
          allDay: Boolean(draft.allDay),
          kind: kind.kind,
          kindLabel: kind.label,
          line: draft.details || draft.title,
          past: (draft.endDate || draft.date) < today,
          selected: true,
          aiDraft: draft,
        };
      });
    if (items.length === 0) {
      setStatus("No dates found. Check that the schedule has days like “Oct 14” or “10/14”.");
      return;
    }
    if (!$("course-input").value) $("course-input").value = syllabus.guessCourse(read.source);
    filter = "all";
    const count = `${items.length} ${items.length === 1 ? "date" : "dates"}`;
    setStatus(
      read.local
        ? `Found ${count}. Pick the ones you want on the right.`
        : `Gemini proposed ${count}. Review the details and choose which to add.`
    );
    hooks.onShow();
    $("syllabus-review").hidden = false;
    render();
  }

  /** @param {Blob & { type: string, name?: string }} file a PDF or an image */
  async function readFile(file) {
    const revision = ++extractionRevision;
    try {
      setStatus("Extracting details…", { busy: true });
      if (isPdfFile(file) || SnapCal.imageInput.isImageFile(file)) {
        await show("", file, revision);
      } else setStatus("Choose a PDF or image of the syllabus.");
    } catch (error) {
      if (revision === extractionRevision) setStatus(error.message);
    }
  }

  async function addAll() {
    if (saving || recoveryRequired) return;
    const events = drafts();
    if (events.length === 0) return;
    $("syllabus-add").disabled = true;
    saving = true;
    lockReview(true);
    persistDraft();
    try {
      const result = await calendarActions.sendToCalendar(events, "syllabus", {
        saveOnly: true,
        expectedEmail: status.email || "",
        calendarId: status.preferences.calendarId,
        onProgress: (progress) => {
          $("review-note").textContent =
            `${progress.completed} of ${progress.total} saved. Progress is also in Drafts & History.`;
        },
      });
      clearTimeout(draftTimer);
      await draftQueue;
      await calendarActions.completeDraft(draftId);
      items = [];
      $("syllabus-review").hidden = true;
      hooks.onDone(result);
    } catch (error) {
      if (error.jobId && !["batch", "auth", "scope", "setup", "invalid"].includes(error.code)) recoveryRequired = true;
      $("review-note").textContent = error.message;
    } finally {
      saving = false;
      lockReview(false);
    }
  }

  function downloadIcs() {
    const presets = status.preferences?.reminders ?? reminders.sanitizePresets(null);
    const events = drafts().map((event) => ({ ...event, reminders: reminders.remindersFor(event.category, presets) }));
    const course = $("course-input")
      .value.trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    try {
      calendarExport.download(events, `${course || "syllabus"}-dates.ics`);
    } catch (error) {
      setStatus(error.message);
      return;
    }
    calendarActions.reportFeature("syllabus");
    $("review-note").textContent =
      `Saved ${events.length} events. In Google Calendar: Settings → Import & export → Import.`;
  }

  // ---------- Wiring ----------
  $("syllabus-zone").append(new Option("Device/default time zone", ""));
  $("syllabus-zone").addEventListener("change", queueDraft);
  $("course-input").addEventListener("input", queueDraft);
  for (const group of SnapCal.timeZones.groupedTimeZones())
    for (const entry of group.zones) $("syllabus-zone").append(new Option(entry.label, entry.id));
  $("exclude-holidays").addEventListener("click", () => {
    const input = $("holiday-dates")
      .value.split(/[\s,]+/)
      .filter(Boolean);
    if (
      input.some(
        (date) =>
          !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          Number.isNaN(Date.parse(date)) ||
          new Date(date).toISOString().slice(0, 10) !== date
      )
    ) {
      $("holiday-status").textContent = "Use valid YYYY-MM-DD dates separated by commas.";
      return;
    }
    let excluded = 0;
    for (const item of items)
      if (input.some((date) => date >= item.date && date <= (item.endDate || item.date))) {
        item.selected = false;
        excluded++;
      }
    render();
    $("holiday-status").textContent = `${excluded} scheduled item(s) excluded.`;
  });
  $("review-class").addEventListener("click", async () => {
    try {
      let classes = await calendarActions.parseText($("class-schedule").value);
      if (!classes.length || classes.some((event) => !event.date || !event.title.trim()))
        throw new Error("Include a class name, repeating weekdays, times, start date and term end date.");
      const holidays = $("holiday-dates")
        .value.split(/[\s,]+/)
        .filter(Boolean);
      if (
        holidays.some(
          (date) =>
            !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
            Number.isNaN(Date.parse(date)) ||
            new Date(date).toISOString().slice(0, 10) !== date
        )
      )
        throw new Error("Use valid YYYY-MM-DD holiday dates.");
      const zone = $("syllabus-zone").value || status.locale?.timeZone || SnapCal.timeZones.browserTimeZone();
      // Gemini returns bounded class meetings as dated events, not an RRULE.
      // Exclude only the supplied dates and keep every other confirmed meeting.
      classes = classes.filter(
        (event) => !holidays.some((date) => date >= event.date && date <= (event.endDate || event.date))
      );
      if (!classes.length) throw new Error("All proposed class meetings fall on excluded dates.");
      classes = classes.map((event) => ({ ...event, timeZone: $("syllabus-zone").value || event.timeZone || zone }));
      $("syllabus-review").hidden = true;
      let added = false;
      await SnapCal.eventPanel.openEventPanel(await calendarActions.withCategories(classes), {
        source: "syllabus",
        foundText: true,
        calendar: await calendarActions.calendarStatus(),
        container: $("card-slot"),
        onSubmit: async (events, options) => {
          hooks.onDone(await calendarActions.sendToCalendar(events, "syllabus", options));
          added = true;
        },
        findEarlierCopy: calendarActions.findEarlierCopy,
        findConflicts: calendarActions.findConflicts,
      });
      // Cancelled: back to the list of dates.
      if (!added && items.length) $("syllabus-review").hidden = false;
    } catch (error) {
      $("holiday-status").textContent = error.message;
    }
  });

  $("syllabus-file").addEventListener("change", (event) => {
    const [file] = event.target.files ?? [];
    if (file) readFile(file);
    event.target.value = "";
  });
  $("syllabus-drop").addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      $("syllabus-file").click();
    }
  });
  $("syllabus-text-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const text = $("syllabus-text").value.trim();
    if (!text) return $("syllabus-text").focus();
    show(text).catch((error) => setStatus(error.message));
  });
  $("pick-upcoming").addEventListener("click", () => {
    for (const item of items) item.selected = !item.past && item.kind !== "class";
    render();
  });
  $("syllabus-add").addEventListener("click", addAll);
  $("syllabus-ics").addEventListener("click", downloadIcs);
  $("syllabus-tabs").addEventListener("click", async () => {
    if (saving || recoveryRequired) return;
    saving = true;
    lockReview(true);
    try {
      const openedItems = selected().slice(0, MAX_TABS);
      const result = await calendarActions.sendToCalendar(drafts().slice(0, MAX_TABS), "syllabus", { openOnly: true });
      clearTimeout(draftTimer);
      await draftQueue;
      if (selected().length > openedItems.length) {
        // Opening a batch must not discard the rest of the syllabus.
        for (const item of openedItems) item.selected = false;
        render();
        $("review-note").prepend(`Opened ${openedItems.length} events. `);
        persistDraft();
      } else {
        await calendarActions.completeDraft(draftId);
        items = [];
        $("syllabus-review").hidden = true;
        hooks.onDone(result);
      }
    } catch (error) {
      const openedCount = Math.min(error.openedEvents?.length || 0, MAX_TABS);
      if (openedCount) {
        for (const item of selected().slice(0, openedCount)) item.selected = false;
        render();
        persistDraft();
      }
      $("review-note").textContent = openedCount
        ? `${openedCount} events opened. ${error.message} Retry opens only the remaining selected events.`
        : error.message;
    } finally {
      saving = false;
      lockReview(false);
    }
  });

  globalThis.SnapCal.syllabusMode = {
    readFile,
    show,
    hasItems: () => items.length > 0,
    /** @param {typeof hooks} next */
    connect(next) {
      hooks = next;
    },
  };
})();
