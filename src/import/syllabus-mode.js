/**
 * Syllabus mode on the "Add from an image, text, or syllabus" page: read a syllabus (PDF, image,
 * or pasted text), list every dated item on a timeline (exams, quizzes, deadlines, days off,
 * lecture topics), let the user pick and rename them, then add them all: with one click when
 * Google Calendar is connected, or as one .ics file (or a few Calendar tabs) otherwise.
 */
(function () {
  "use strict";

  const { dom, syllabus, pdfText, calendarActions, calendarExport, reminders } = globalThis.SnapCal;
  const { el } = dom;
  /** @type {(id: string) => any} */
  const $ = (id) => document.getElementById(id);
  // Opening more Calendar tabs than this at once is unfriendly; the .ics file is better then.
  const MAX_TABS = 8;
  const MAX_OCR_PAGES = 5;
  const FILTERS = [
    { id: "all", label: "All" },
    { id: "exam", label: "Exams" },
    { id: "quiz", label: "Quizzes" },
    { id: "due", label: "Deadlines" },
    { id: "no-class", label: "Days off" },
    { id: "class", label: "Class topics" },
  ];

  /** @type {Array<ReturnType<typeof syllabus.findItems>[number] & { title: string }>} */
  let items = [];
  let filter = "all";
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

  /** The picked items as events, labeled with the course. */
  function drafts() {
    const course = $("course-input").value;
    return selected().map((item) => ({ ...syllabus.toDraft(item, course), suggestedCategory: undefined }));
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
      });
      const when = item.allDay
        ? item.endDate !== item.date
          ? `through ${new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(parseDay(item.endDate))}`
          : "All day"
        : `${timeLabel(item.startTime)} – ${timeLabel(item.endTime)}`;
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
                item.past ? el("span", { className: "past-tag" }, ["Past"]) : null,
              ]),
            ]),
          ]
        )
      );
    });
    $("timeline").replaceChildren(...rows);
  }

  function renderSummary() {
    const count = selected().length;
    $("syllabus-count").textContent =
      `${items.length} ${items.length === 1 ? "date" : "dates"} found · ${count} picked`;
    $("syllabus-add").disabled = count === 0;
    $("syllabus-ics").disabled = count === 0;
    $("syllabus-tabs").disabled = count === 0;
    if (status.connected) {
      $("syllabus-add").hidden = false;
      $("syllabus-add").textContent = `Add ${count} to Google Calendar`;
      $("syllabus-tabs").hidden = true;
      $("review-note").textContent = "Each gets your reminder preset for its category. You can undo it right after.";
    } else {
      // Without one-click add, an .ics file imports everything at once.
      $("syllabus-add").hidden = true;
      $("syllabus-tabs").hidden = count === 0 || count > MAX_TABS;
      $("syllabus-tabs").textContent = `Open ${count} in Calendar tabs`;
      $("review-note").replaceChildren(
        "Import the .ics file in Google Calendar (Settings → Import & export), or ",
        el("a", { href: "../settings/settings.html", target: "_blank" }, ["connect Google Calendar"]),
        " to add them all with one click."
      );
    }
  }

  function render() {
    renderFilters();
    renderTimeline();
    renderSummary();
  }

  /** Lists the items found in a syllabus's text. */
  async function show(text) {
    items = syllabus.findItems(text).map((item) => ({ ...item }));
    if (items.length === 0) {
      setStatus("No dates found. Check that the schedule has days like “Oct 14” or “10/14”.");
      return;
    }
    status = await calendarActions.calendarStatus();
    if (!$("course-input").value) $("course-input").value = syllabus.guessCourse(text);
    filter = "all";
    setStatus(`Found ${items.length} dates. Pick the ones you want on the right.`);
    hooks.onShow();
    $("syllabus-review").hidden = false;
    render();
    $("syllabus-review").scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  /** @param {Blob & { type: string, name?: string }} file a PDF or an image */
  async function readFile(file) {
    try {
      // Some computers leave a file's type blank; then its name says what it is.
      if (file.type === "application/pdf" || (!file.type && /\.pdf$/i.test(file.name ?? ""))) {
        setStatus("Reading the PDF…", { busy: true });
        let ocrPages = 0;
        const { text, scannedPages } = await pdfText.readPdf(file, {
          onScannedPage: async (dataUrl, page) => {
            if (++ocrPages > MAX_OCR_PAGES) return "";
            setStatus(`Page ${page} is a scan. Reading it…`, { busy: true });
            return calendarActions.readTextInImage(dataUrl, 20);
          },
        });
        if (scannedPages > MAX_OCR_PAGES) setStatus(`Read the first ${MAX_OCR_PAGES} scanned pages.`);
        await show(text);
      } else if (file.type.startsWith("image/")) {
        setStatus("Reading the text in the image…", { busy: true });
        const dataUrl = await globalThis.SnapCal.imageInput.toDataUrl(file);
        await show(await calendarActions.readTextInImage(dataUrl, 20));
      } else {
        setStatus("Choose a PDF or an image of the syllabus.");
      }
    } catch (error) {
      setStatus(error.message);
    }
  }

  async function addAll() {
    const events = drafts();
    if (events.length === 0) return;
    $("syllabus-add").disabled = true;
    try {
      const result = await calendarActions.sendToCalendar(events, "syllabus");
      $("syllabus-review").hidden = true;
      hooks.onDone(result);
    } catch (error) {
      $("review-note").textContent = error.message;
    } finally {
      $("syllabus-add").disabled = false;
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
    show(text);
  });
  $("pick-upcoming").addEventListener("click", () => {
    for (const item of items) item.selected = !item.past && item.kind !== "class";
    render();
  });
  $("syllabus-add").addEventListener("click", addAll);
  $("syllabus-ics").addEventListener("click", downloadIcs);
  $("syllabus-tabs").addEventListener("click", async () => {
    try {
      hooks.onDone(await calendarActions.sendToCalendar(drafts(), "syllabus"));
      $("syllabus-review").hidden = true;
    } catch (error) {
      $("review-note").textContent = error.message;
    }
  });

  globalThis.SnapCal.syllabusMode = {
    readFile,
    show,
    /** @param {typeof hooks} next */
    connect(next) {
      hooks = next;
    },
  };
})();
