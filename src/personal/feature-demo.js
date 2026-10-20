(function () {
  "use strict";
  const { el } = globalThis.SnapCal.dom;
  const dialog = /** @type {HTMLDialogElement} */ (
    el("dialog", { className: "feature-demo", "aria-labelledby": "feature-demo-title" })
  );
  const title = el("h2", { id: "feature-demo-title" });
  const close = el(
    "button",
    { type: "button", className: "button ghost", title: "Close demonstration", "aria-label": "Close demonstration" },
    ["Close"]
  );
  const stage = el("div", { className: "feature-demo-stage" });
  const journey = el("ol", { className: "demo-journey", "aria-label": "Demonstration progress" });
  const status = el("p", { className: "feature-demo-status", role: "status" });
  const direct = el("input", { type: "checkbox" });
  const route = el("label", { className: "demo-route" }, [direct, "Skip the card (Settings → After a capture)"]);
  const disclosure = el("p", { className: "muted" }, [
    "Capture steps are simulated. Google Calendar opens in a new tab; no event is saved unless you press Save there.",
  ]);
  const previous = el(
    "button",
    { type: "button", className: "button ghost", "aria-label": "Previous demonstration step" },
    ["←"]
  );
  const play = el("button", { type: "button", className: "button primary" }, ["Pause"]);
  const next = el("button", { type: "button", className: "button ghost", "aria-label": "Next demonstration step" }, [
    "→",
  ]);
  dialog.append(
    el("div", { className: "preview-dialog-head" }, [title, close]),
    route,
    journey,
    stage,
    status,
    disclosure,
    el("div", { className: "viewer-controls" }, [previous, play, next])
  );
  document.body.append(dialog);
  let mode = "image";
  let step = 0;
  let timer = null;
  const names = { image: "Image import", highlight: "Highlighted text", click: "Screenshot capture" };
  const isDirect = () => mode !== "image" && direct.checked;
  const lastStep = () => (isDirect() ? 2 : 3);
  const reduced = () =>
    matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.classList.contains("motion-reduced");
  function pause(freezeAnimations = true) {
    clearInterval(timer);
    timer = null;
    if (freezeAnimations) stage.getAnimations({ subtree: true }).forEach((animation) => animation.pause());
    play.textContent = step === lastStep() ? "Replay" : "Play";
  }
  function render() {
    title.textContent = `${names[mode]} demo`;
    previous.disabled = step === 0;
    next.disabled = step === lastStep();
    if (!timer) play.textContent = step === lastStep() ? "Replay" : "Play";
    const captureLabels =
      mode === "image"
        ? ["Choose an image", "Select the event image"]
        : mode === "highlight"
          ? ["Highlight event text", "Choose the right-click action"]
          : ["Choose Screenshot from the right-click menu", "Drag a box around the event"];
    const labels = [...captureLabels, ...(!isDirect() ? ["Review the event draft"] : []), "Open Google Calendar"];
    status.textContent = `${step + 1} / ${labels.length} · ${labels[step]}`;
    const phase = isDirect() && step === 2 ? 3 : step;
    journey.style.setProperty("--journey-progress", `${(phase / 3) * 100}%`);
    stage.dataset.phase = String(phase);
    journey.replaceChildren(
      ...["Capture", "Extract", "Review", "Calendar"].map((label, index) =>
        el(
          "li",
          {
            "aria-current": phase === index ? "step" : null,
            "data-complete": String(index < phase),
            hidden: isDirect() && index === 2,
          },
          [el("span", { className: "journey-dot", "aria-hidden": "true" }), label]
        )
      )
    );
    stage.dataset.placed = "false";
    const event = el("div", { className: "demo-event" }, [
      el("h3", {}, ["Design review"]),
      el("p", {}, ["October 22, 2026"]),
      el("p", {}, ["2:00–3:00 PM · Studio 4"]),
    ]);
    const menuAction =
      mode === "highlight" ? "Add highlighted text to Google Calendar" : "Add a screenshot to Google Calendar";
    const menu = () =>
      el("div", { className: "demo-context-menu" }, [
        el("span", {}, ["Back"]),
        el("span", {}, ["Reload"]),
        el("strong", { className: "demo-menu-choice" }, [menuAction]),
      ]);
    const cursor = () => el("span", { className: "demo-pointer", "aria-hidden": "true" }, ["↖"]);
    if (step === 0) {
      stage.dataset.capture = mode === "highlight" ? "highlight" : "source";
      stage.replaceChildren(
        el("p", { className: "demo-window-label" }, [mode === "image" ? "Image upload" : "Event page"]),
        event,
        mode === "click"
          ? menu()
          : mode === "image"
            ? el("div", { className: "demo-upload-target" }, ["Drop an image here", el("br"), "Choose a file"])
            : cursor()
      );
    } else if (step === 1) {
      stage.dataset.capture = mode === "click" ? "region" : mode === "highlight" ? "menu" : "file";
      stage.replaceChildren(
        el("p", { className: "demo-window-label" }, [
          mode === "image" ? "File chooser · event-flyer.png" : "Event page",
        ]),
        event,
        mode === "highlight"
          ? menu()
          : mode === "click"
            ? el("div", { className: "demo-selection", "aria-label": "Animated screenshot selection box" }, [cursor()])
            : el("div", { className: "demo-action" }, ["Open event-flyer.png"])
      );
    } else if (step === 2 && !isDirect()) {
      stage.dataset.capture = "draft";
      stage.replaceChildren(
        el("p", { className: "demo-window-label" }, ["Event draft"]),
        el("div", { className: "demo-form" }, [
          ...[
            ["Title", "Design review"],
            ["Date", "2026-10-22"],
            ["Time", "14:00 – 15:00"],
            ["Location", "Studio 4"],
          ].map(([label, value], index) =>
            el("label", { style: { "--detail-i": String(index) } }, [
              label,
              el("input", { value, readOnly: true, tabIndex: -1 }),
            ])
          ),
        ]),
        el("div", { className: "demo-action" }, ["Open in Google Calendar"])
      );
    } else {
      stage.dataset.capture = "calendar";
      const calendarLink = globalThis.SnapCal.calendarUrl.buildCalendarUrl({
        title: "Design review",
        date: "2026-10-22",
        startTime: "14:00",
        endTime: "15:00",
        location: "Studio 4",
        details: "Sample event from the GCal Add Event demonstration.",
      });
      const sampleSlot = el("div", { className: "demo-calendar-slot", "aria-label": "Thursday October 22, 2 PM" });
      const place = el("button", { type: "button", className: "button ghost demo-place-event" }, [
        "Place sample event",
      ]);
      const confirmation = el("p", { className: "demo-placement-status", role: "status" });
      place.addEventListener("click", () => {
        if (stage.dataset.placed === "true") return;
        stage.dataset.placed = "true";
        sampleSlot.append(
          el("div", { className: "demo-placed-event" }, [
            el("strong", {}, ["Design review"]),
            el("span", {}, ["2:00–3:00 PM · Studio 4"]),
          ])
        );
        place.disabled = true;
        place.textContent = "✓ Placed in the demo";
        confirmation.textContent = "Sample placed on Thursday. No event has been saved to your account.";
      });
      const calendar = el("div", { className: "demo-mini-calendar", "aria-label": "Sample calendar week" }, [
        ...["Wed 21", "Thu 22", "Fri 23"].map((day, index) =>
          el("div", { className: "demo-calendar-column" }, [
            el("strong", {}, [day]),
            index === 1 ? sampleSlot : el("div", { className: "demo-calendar-slot", "aria-hidden": "true" }),
          ])
        ),
      ]);
      stage.replaceChildren(
        el("h3", { className: "demo-calendar-heading" }, ["Google Calendar"]),
        calendar,
        place,
        confirmation,
        el("p", {}, ["Continue on the actual Google Calendar site with the sample event filled in."]),
        el(
          "a",
          {
            href: calendarLink,
            target: "_blank",
            rel: "noopener noreferrer",
            className: "button primary demo-calendar-link",
          },
          ["Open Google Calendar ↗"]
        )
      );
    }
    if (dialog.open) stage.getAnimations().forEach((animation) => animation.cancel());
    if (!reduced())
      stage.animate(
        [
          { opacity: 0, transform: "translateY(10px)" },
          { opacity: 1, transform: "translateY(0)" },
        ],
        { duration: 350, easing: "ease-out" }
      );
  }
  function start() {
    pause();
    if (step === lastStep()) {
      step = 0;
      render();
    } else if (!stage.childElementCount) render();
    if (reduced()) return;
    stage.getAnimations({ subtree: true }).forEach((animation) => animation.play());
    play.textContent = "Pause";
    timer = setInterval(() => {
      step++;
      render();
      if (step === lastStep()) pause(false);
    }, 3000);
  }
  play.addEventListener("click", () => (timer ? pause() : start()));
  previous.addEventListener("click", () => {
    pause();
    step = Math.max(0, step - 1);
    render();
  });
  next.addEventListener("click", () => {
    pause();
    step = Math.min(lastStep(), step + 1);
    render();
  });
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => pause());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause();
  });
  document.addEventListener("motionpreference", () => pause());
  matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => pause());
  direct.addEventListener("change", () => {
    step = 0;
    render();
    start();
  });
  globalThis.SnapCal.featureDemo = {
    open(selected) {
      mode = Object.hasOwn(names, selected) ? selected : "image";
      route.hidden = mode === "image";
      direct.checked = false;
      step = 0;
      render();
      dialog.showModal();
      start();
    },
    pause,
  };
})();
