/* An optional cloud assistant. All proposals enter the existing editable review flow. */
(function () {
  "use strict";
  const {
    dom: { el },
    googleAuth: auth,
    timeZones,
    calendarUrl,
  } = globalThis.SnapCal;
  const pane = document.getElementById("ai-pane");
  const composer = el("form", { className: "ai-composer", noValidate: true });
  const modes = el("div", { className: "ai-tasks", role: "group", "aria-label": "Assistant task" });
  const input = el("textarea", {
    id: "ai-source",
    rows: document.documentElement.classList.contains("assistant-embedded") ? 4 : 8,
    maxLength: 100000,
    placeholder: "Paste event details or describe your plan…",
  });
  // The source stays in device session storage and is consumed once. No model call
  // happens until the user selects Generate proposal.
  const reviewId = new URLSearchParams(location.search).get("aiReview");
  if (
    new URLSearchParams(location.search).get("assistant") === "widget" &&
    reviewId &&
    /^[a-f0-9-]{36}$/.test(reviewId)
  ) {
    const key = `aiReview:${reviewId}`;
    chrome.storage.session
      .get(key)
      .then(async (stored) => {
        await chrome.storage.session.remove(key);
        const source = /** @type {{ text?: string, at?: number, media?: { mimeType: string, data: string } }} */ (
          stored[key]
        );
        if (source && Date.now() - source.at < 10 * 60 * 1000 && typeof source.text === "string") {
          input.value = source.text.slice(0, 100000);
          attachmentMedia = source.media || null;
          input.dispatchEvent(new Event("input"));
        }
      })
      .catch(() => {});
  }
  const count = el("span", { className: "ai-count" }, ["0 / 100,000"]);
  const generate = el("button", { type: "submit", className: "button primary ai-generate" }, ["Generate proposal"]);
  const cancel = el("button", { type: "button", className: "button ghost", hidden: true }, ["Cancel"]);
  const login = el("button", { type: "button", className: "button ghost ai-login" }, ["Sign in for AI"]);
  const status = el("p", { className: "ai-status", role: "status", "aria-live": "polite", "aria-atomic": "true" });
  const error = el("p", { className: "ai-error", role: "alert", hidden: true });
  const results = el("section", { className: "ai-results", hidden: true, "aria-labelledby": "ai-results-title" });
  const attachment = el("input", { type: "file", accept: "application/pdf,image/*,.txt", id: "ai-file" });
  const review = el("button", { type: "button", className: "button primary", disabled: true }, [
    "Review selected events",
  ]);
  let mode = "extract",
    revision = 0,
    controller = null,
    events = [],
    accountId = null,
    reviewing = false,
    attachmentMedia = null,
    available = true;
  const selected = new Set();
  const workspace = document.querySelector(".workspace");
  function layout() {
    workspace.classList.toggle("ai-active", !pane.hidden && !reviewing);
    workspace.classList.toggle("ai-reviewing", reviewing);
  }
  layout();
  function invalidate(clear = false) {
    revision++;
    controller?.abort();
    controller = null;
    events = [];
    selected.clear();
    results.hidden = true;
    results.replaceChildren();
    hint.hidden = false;
    review.disabled = true;
    composer.setAttribute("aria-busy", "false");
    generate.disabled = !available;
    attachment.disabled = false;
    cancel.hidden = true;
    generate.textContent = "Generate proposal";
    error.hidden = true;
    status.textContent = "";
    if (clear) {
      input.value = "";
      attachmentMedia = null;
      count.textContent = "0 / 100,000";
    }
  }
  const optionsSummary = el("summary", {}, ["More options"]);
  for (const [value, label] of [
    ["extract", "Extract events"],
    ["study", "Plan study time"],
    ["clarify", "Check details"],
  ]) {
    const button = el("button", { type: "button", "aria-pressed": String(mode === value) }, [label]);
    button.addEventListener("click", () => {
      invalidate();
      mode = value;
      optionsSummary.textContent = value === "extract" ? "More options" : `More options · ${label}`;
      modes.querySelectorAll("button").forEach((node) => node.setAttribute("aria-pressed", String(node === button)));
    });
    modes.append(button);
  }
  composer.append(
    el("p", { className: "ai-privacy" }, [
      "Gemini extraction requires Google sign-in and preview access. Calendar-file import remains available without AI.",
    ]),
    el("div", { className: "ai-source-label" }, [
      el("label", { htmlFor: input.id }, ["What would you like to plan?"]),
      count,
    ]),
    input,
    el("details", { className: "ai-options" }, [
      optionsSummary,
      modes,
      el("details", { className: "ai-attachment" }, [
        el("summary", {}, ["Attach a PDF, image, or text file"]),
        el("label", { htmlFor: attachment.id }, ["Attach a source for Gemini"]),
        attachment,
        el("p", { className: "muted" }, [
          "The selected image or PDF is sent through our server to Gemini when you generate a proposal.",
        ]),
      ]),
    ]),
    el("p", { className: "muted" }, ["Uses Google Gemini."]),
    el("div", { className: "ai-actions" }, [generate, cancel, login]),
    status,
    error,
    el("p", { className: "ai-privacy" }, [
      el("a", { href: "../../site/privacy.html#ai", target: "_blank", rel: "noopener" }, ["AI privacy"]),
    ])
  );
  const hint = el("aside", { className: "ai-plan-hint", "aria-label": "Your proposal" }, [
    el("span", { className: "ai-hint-icon", "aria-hidden": "true" }, ["✦"]),
    el("h3", { className: "subsection-title" }, ["A little context. A clearer plan."]),
    el("p", {}, ["Your event proposals appear here. You choose what to review, edit, and save."]),
    el("ol", {}, [
      el("li", {}, ["Share the details you choose"]),
      el("li", {}, ["Check dates and assumptions"]),
      el("li", {}, ["Review before adding to Calendar"]),
    ]),
  ]);
  pane.append(composer, results, hint);
  async function syncAccount() {
    const session = await auth.session();
    const next = session?.user?.id || null;
    if (next !== accountId) {
      available = true;
      if (reviewing) globalThis.SnapCal.eventPanel.closeOpenPanel();
      invalidate(accountId !== null);
      accountId = next;
    }
    login.hidden = Boolean(next);
    if (next) {
      try {
        const state = await auth.api("/v1/ai/status");
        if (accountId !== next) return;
        available = state.available === true;
        if (!available) {
          generate.disabled = true;
          status.textContent =
            state.message || "AI is not available for this account. Calendar-file (.ics) import is still available.";
        }
      } catch {
        if (accountId === next)
          status.textContent = "AI availability could not be checked. Calendar-file (.ics) import is available.";
      }
    }
  }
  login.addEventListener("click", async () => {
    login.disabled = true;
    try {
      await auth.signIn();
      await syncAccount();
      if (available) status.textContent = "Signed in. Your text is ready when you are.";
    } catch (failure) {
      error.hidden = false;
      error.textContent = failure.message;
    } finally {
      login.disabled = false;
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes.googleDashboardSession) syncAccount().catch(() => invalidate(true));
  });
  syncAccount().catch(() => {
    login.hidden = false;
  });
  input.addEventListener("input", () => {
    invalidate();
    count.textContent = `${input.value.length.toLocaleString()} / 100,000`;
  });
  cancel.addEventListener("click", () => {
    invalidate();
    status.textContent = "Cancelled. Your text is still here.";
  });
  attachment.addEventListener("change", async () => {
    const file = /** @type {HTMLInputElement} */ (attachment).files?.[0];
    if (!file) return;
    invalidate();
    const current = revision;
    generate.disabled = true;
    attachment.disabled = true;
    cancel.hidden = false;
    status.textContent = "Reading the file on your device…";
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error("Choose a file smaller than 25 MB.");
      attachmentMedia = null;
      let nextMedia = null;
      let text = input.value;
      if (file.type.startsWith("text/") || /\.txt$/i.test(file.name)) text = await file.text();
      else {
        const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
        nextMedia = isPdf
          ? await globalThis.SnapCal.calendarActions.mediaFromFile(file)
          : globalThis.SnapCal.calendarActions.mediaFromDataUrl(await globalThis.SnapCal.imageInput.toDataUrl(file));
        if (!text.trim()) text = "Extract the event details from the attached source.";
      }
      if (current !== revision) return;
      if (text.length > 100000) throw new Error("Use at most 100,000 characters of instructions.");
      attachmentMedia = nextMedia;
      input.value = text;
      count.textContent = `${text.length.toLocaleString()} / 100,000`;
      status.textContent = attachmentMedia
        ? "Source attached. Generate proposal sends it to Gemini."
        : "Text loaded. Generate proposal sends it to Gemini.";
    } catch (failure) {
      if (current === revision) {
        error.hidden = false;
        error.textContent = failure.message;
      }
    } finally {
      if (current === revision) {
        generate.disabled = !available;
        attachment.disabled = false;
        cancel.hidden = true;
        /** @type {HTMLInputElement} */ (attachment).value = "";
      }
    }
  });
  function render(plan) {
    hint.hidden = true;
    results.hidden = false;
    results.replaceChildren(
      el("p", { className: "ai-eyebrow" }, ["PROPOSAL · NOTHING SAVED"]),
      el("h3", { id: "ai-results-title", className: "subsection-title" }, ["Your plan, ready to review"]),
      el("p", { className: "ai-summary" }, [plan.summary])
    );
    if (plan.questions.length)
      results.append(
        el("div", { className: "ai-questions" }, [
          el("strong", {}, [events.length ? "Other activities need details" : "A little more detail would help"]),
          el(
            "ul",
            {},
            plan.questions.map((question) => el("li", {}, [question]))
          ),
          el("p", {}, [
            events.length
              ? "Confirmed events are ready to review. Add the missing details above to extract the remaining activities."
              : "Add your answers above, then generate again.",
          ]),
        ])
      );
    const list = el("div", { className: "ai-event-list" });
    events.forEach((event, index) => {
      const pick = el("input", { type: "checkbox", checked: true, "aria-label": `Include ${event.title}` });
      selected.add(index);
      pick.addEventListener("change", () => {
        if (pick.checked) selected.add(index);
        else selected.delete(index);
        review.disabled = !selected.size;
        review.textContent = `Review ${selected.size} ${selected.size === 1 ? "event" : "events"}`;
      });
      list.append(
        el("label", { className: "ai-event" }, [
          pick,
          el("div", {}, [
            el("strong", {}, [event.title]),
            el("p", {}, [
              `${event.date} · ${event.allDay ? "All day" : `${event.startTime}${event.endTime ? `–${event.endTime}` : " · End time not provided"}`} · ${event.location || "No location"}`,
            ]),
          ]),
          el("span", { className: "ai-draft-badge" }, ["Draft"]),
        ])
      );
    });
    results.append(list);
    review.disabled = !events.length;
    review.textContent = `Review ${events.length} ${events.length === 1 ? "event" : "events"}`;
    if (events.length) results.append(review);
  }
  composer.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (controller || generate.disabled) return;
    if (!input.value.trim()) {
      error.hidden = false;
      error.textContent = "Add the event details first.";
      input.focus();
      return;
    }
    const pending = revision;
    generate.disabled = true;
    const session = await auth.session().catch(() => null);
    if (pending !== revision || pane.hidden) return;
    if (!session) {
      generate.disabled = !available;
      error.hidden = false;
      error.textContent = "Sign in with Google to use AI. Calendar-file (.ics) import works without sign-in.";
      login.focus();
      return;
    }
    invalidate();
    const current = revision,
      owner = session.user.id;
    controller = new AbortController();
    generate.disabled = true;
    attachment.disabled = true;
    cancel.hidden = false;
    composer.setAttribute("aria-busy", "true");
    generate.textContent = "Planning…";
    status.textContent = "Preparing your proposal. Nothing will be saved automatically.";
    try {
      const preferences = globalThis.SnapCal.localePreferences;
      const stored = await chrome.storage.local.get(preferences.KEY);
      if (current !== revision) return;
      const prefs = preferences.sanitize(stored[preferences.KEY]);
      const timeZone = prefs.timeZone || timeZones.browserTimeZone();
      // Relative dates must use the selected zone's day, which can differ from the device's day.
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(new Date());
      const datePart = (type) => parts.find((part) => part.type === type).value;
      const plan = await auth.api("/v1/ai/plan", {
        onProgress: (progress) => {
          if (current !== revision || pane.hidden) return;
          status.textContent =
            progress.total > 1
              ? `Extracting details… ${progress.completed} of ${progress.total} sections`
              : "Extracting details…";
          if (progress.total <= 1 || !progress.events.length) return;
          results.hidden = false;
          results.replaceChildren(
            el("h3", { className: "subsection-title" }, ["Events found so far"]),
            el("p", {}, ["Extraction is still running. Review becomes available when all sections finish."]),
            ...progress.events.map((item) =>
              el("div", { className: "ai-event" }, [el("strong", {}, [item.title]), el("p", {}, [item.date])])
            )
          );
        },
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(300000)]),
        body: JSON.stringify({
          mode,
          text: input.value,
          ...(attachmentMedia ? { media: attachmentMedia } : {}),
          today: `${datePart("year")}-${datePart("month")}-${datePart("day")}`,
          timeZone,
          dateOrder: prefs.dateOrder,
          duration: prefs.duration,
          consent: true,
        }),
      });
      if (current !== revision || (await auth.session())?.user.id !== owner) return;
      if (
        !plan ||
        typeof plan.summary !== "string" ||
        !Array.isArray(plan.questions) ||
        plan.questions.some((q) => typeof q !== "string") ||
        !Array.isArray(plan.events) ||
        plan.events.length > 150
      )
        throw new Error("AI returned an incomplete proposal. Try again.");
      // A proposal keeps every event with a title and a real date. Anything else that isn't right (a date that
      // has passed, no end time) shows on its review card, as it does for a local import, instead of losing
      // the whole proposal.
      const usable = plan.events
        .map((draft) => ({
          title: String(draft.title || "").slice(0, 500),
          date: draft.date,
          endDate: draft.endDate,
          startTime: draft.startTime,
          endTime: draft.endTime,
          aiExtracted: true,
          allDay: draft.allDay === true,
          location: String(draft.location || "").slice(0, 500),
          details: String(draft.details || "").slice(0, 3000),
          timeZone: draft.timeZone || timeZones.browserTimeZone(),
        }))
        .map(calendarUrl.withDefaultEnd)
        .filter((draft) => calendarUrl.canOpenDirectly(draft));
      if (plan.events.length && !usable.length)
        throw new Error("AI returned event details that need clarification. Refine your request and try again.");
      events = usable.map((draft) => {
        const prepared =
          !draft.allDay && draft.startTime && !draft.endTime
            ? { ...draft, endDate: draft.endDate || draft.date, endTime: "" }
            : calendarUrl.prepareEvent(draft);
        // The card checks the event as it stands; these say what was filled in for it (such as a 1-hour end).
        const still = new Set(calendarUrl.checkEvent(prepared).map((warning) => warning.message));
        return {
          ...prepared,
          timeZone: prepared.timeZone || timeZones.browserTimeZone(),
          checks: [
            ...(draft.checks || []),
            ...calendarUrl.checkEvent(draft).filter((warning) => !still.has(warning.message)),
          ],
        };
      });
      render(plan);
      const left = plan.events.length - events.length;
      status.textContent = events.length
        ? `${events.length} draft ${events.length === 1 ? "event" : "events"} proposed. Review before saving.` +
          (left ? ` ${left} without a title or date ${left === 1 ? "was" : "were"} left out.` : "")
        : "Add the missing details above to continue.";
    } catch (failure) {
      if (current === revision) {
        events = [];
        selected.clear();
        results.hidden = true;
        error.hidden = false;
        error.textContent = failure.message || "AI couldn’t respond. Your text is still here.";
        status.textContent = "";
      }
    } finally {
      if (current === revision) {
        controller = null;
        generate.disabled = !available;
        attachment.disabled = false;
        cancel.hidden = true;
        generate.textContent = "Generate proposal";
        composer.setAttribute("aria-busy", "false");
      }
    }
  });
  review.addEventListener("click", () => {
    const picked = events.filter((_, index) => selected.has(index));
    if (picked.length) {
      reviewing = true;
      review.disabled = true;
      layout();
      document.dispatchEvent(new CustomEvent("ai-review", { detail: picked }));
    }
  });
  document.addEventListener("ai-review-closed", () => {
    reviewing = false;
    review.disabled = !selected.size;
    layout();
  });

  new MutationObserver(() => {
    if (pane.hidden) {
      invalidate();
      reviewing = false;
    }
    layout();
  }).observe(pane, { attributes: true, attributeFilter: ["hidden"] });
})();
