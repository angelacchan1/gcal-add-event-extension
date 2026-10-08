(function () {
  "use strict";
  const { el } = globalThis.SnapCal.dom;
  const main = document.querySelector("main");
  main.id = "product-main";
  main.setAttribute("tabindex", "-1");
  document.body.prepend(el("a", { href: "#product-main", className: "skip-link" }, ["Skip to content"]));
  document.querySelector(".skip-link").addEventListener("click", (event) => {
    event.preventDefault();
    main.focus();
    main.scrollIntoView({ block: "start" });
  });
  const nav = document.querySelector(".product-tabs");
  const menu = el(
    "button",
    {
      className: "button ghost mobile-menu",
      type: "button",
      "aria-expanded": "false",
      "aria-label": "Toggle navigation",
    },
    ["Menu"]
  );
  nav.id = "product-navigation";
  menu.setAttribute("aria-controls", nav.id);
  document.querySelector(".topbar").insertBefore(menu, nav);
  function closeMenu() {
    nav.classList.remove("menu-open");
    menu.setAttribute("aria-expanded", "false");
  }
  menu.addEventListener("click", () => {
    const open = nav.classList.toggle("menu-open");
    menu.setAttribute("aria-expanded", String(open));
  });
  nav.addEventListener("click", closeMenu);
  const commands = /** @type {HTMLDialogElement} */ (
    el("dialog", { className: "command-dialog", "aria-labelledby": "command-title" })
  );
  const commandSearch = el("input", {
    type: "search",
    placeholder: "Find a page or action",
    "aria-label": "Search commands",
  });
  const commandList = el("div", { className: "command-list" });
  const commandClose = el("button", { type: "button", className: "button ghost" }, ["Close"]);
  commands.append(el("h2", { id: "command-title" }, ["Quick actions"]), commandSearch, commandList, commandClose);
  document.body.append(commands);
  function filterCommands() {
    const query = commandSearch.value.toLowerCase().trim();
    // Every page of both sections (the header shows only the current section's tabs). Signed out,
    // the dashboard pages explain how to sign in.
    const options = [...nav.querySelectorAll("button[data-view]")].map((tab) => ({
      label: tab.textContent.trim(),
      run: () => /** @type {HTMLElement} */ (tab).click(),
    }));
    options.push(
      {
        label: "Add from image or text",
        run: () => {
          location.href = "../import/import.html";
        },
      },
      {
        label: "Explore capture methods",
        run: () => {
          /** @type {HTMLElement} */ (document.getElementById("tab-overview")).click();
          document.getElementById("capture-title").focus();
          document.getElementById("capture-title").scrollIntoView({ block: "start" });
        },
      }
    );
    const matches = options.filter((option) => option.label.toLowerCase().includes(query));
    commandList.replaceChildren(
      ...matches.map((option) => {
        const button = el("button", { type: "button", className: "button ghost" }, [option.label]);
        button.addEventListener("click", () => {
          commands.close();
          closeMenu();
          option.run();
        });
        return button;
      })
    );
    if (!matches.length) commandList.append(el("p", { className: "muted" }, ["No matching actions."]));
  }
  const commandButton = el(
    "button",
    {
      type: "button",
      className: "button ghost quick-actions-button",
      "aria-label": "Open quick actions",
      title: "Quick actions",
    },
    ["⌕"]
  );
  document.querySelector(".account-actions").prepend(commandButton);
  function openCommands() {
    commandSearch.value = "";
    filterCommands();
    commands.showModal();
    commandSearch.focus();
  }
  commandButton.addEventListener("click", openCommands);
  commandClose.addEventListener("click", () => commands.close());
  commandSearch.addEventListener("input", filterCommands);
  commandSearch.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      /** @type {HTMLElement} */ (commandList.querySelector("button"))?.focus();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (
      (event.metaKey || event.ctrlKey) &&
      event.key.toLowerCase() === "k" &&
      !document.querySelector("dialog[open]")
    ) {
      event.preventDefault();
      openCommands();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && nav.classList.contains("menu-open")) {
      closeMenu();
      menu.focus();
    }
  });

  const motion = el("input", { type: "checkbox", id: "reduce-motion" });
  const preference = el("label", { className: "motion-preference" }, [motion, "Reduce motion"]);
  const applyMotion = (enabled) => {
    motion.checked = enabled;
    document.documentElement.classList.toggle("motion-reduced", enabled);
    document.dispatchEvent(new CustomEvent("motionpreference", { detail: enabled }));
  };
  chrome.storage.local
    .get("productReducedMotion")
    .then((stored) => applyMotion(stored.productReducedMotion === true))
    .catch(() => {});

  document.querySelector(".capture-showcase").id = "product-capture";
  document.querySelector(".account-overview").id = "product-account";
  const sectionNav = el("nav", { className: "story-nav", "aria-label": "Product sections" });
  const storyLinks = [];
  [
    { id: "product-capture", label: "Capture" },
    { id: "product-account", label: "Your account" },
  ].forEach(({ id, label }) => {
    const button = el("button", { type: "button", "aria-current": "false" }, [label]);
    button.addEventListener("click", () => {
      const target = document.getElementById(id);
      target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
      target.scrollIntoView({
        behavior:
          document.documentElement.classList.contains("motion-reduced") ||
          matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "instant"
            : "smooth",
        block: "start",
      });
    });
    storyLinks.push({ id, button });
    sectionNav.append(button);
  });
  document.querySelector(".product-hero").after(sectionNav);
  const sectionObserver = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (!visible) return;
      storyLinks.forEach(({ id, button }) =>
        button.setAttribute("aria-current", id === visible.target.id ? "location" : "false")
      );
    },
    { rootMargin: "-15% 0px -35% 0px", threshold: [0, 0.1, 0.3] }
  );
  const workflow = el("div", { className: "product-workflow", "aria-label": "Event workflow" }, [
    el("div", {}, [el("h3", {}, ["Capture"]), el("p", {}, ["Text, images, web pages"])]),
    el("div", {}, [el("h3", {}, ["Review"]), el("p", {}, ["Editable event details"])]),
    el("div", {}, [el("h3", {}, ["Calendar"]), el("p", {}, ["Confirm and save"])]),
  ]);
  sectionNav.after(workflow);
  const methods = [
    {
      id: "image",
      name: "Images",
      asset: "demo-image.webp",
      description: "Upload a flyer or screenshot, then review the extracted event details.",
      action: "Import an image",
    },
    {
      id: "highlight",
      name: "Selected text",
      asset: "demo-highlight.webp",
      description:
        "Highlight event text and right-click. Choose Review and edit for the draft card, or Direct to Google Calendar to skip it. Direct needs an event name and valid date; save the event in Calendar.",
      action: "Try text import",
    },
    {
      id: "click",
      name: "Screenshot",
      asset: "demo-click.webp",
      description:
        "Right-click and choose Screenshot, then select an event region. Review and edit opens the draft card. Direct to Google Calendar opens a filled-in Calendar tab when an event name and date are found.",
      action: "View screenshot capture",
    },
  ];
  const collection = el("div", {
    className: "method-collection capture-method-details",
    "aria-label": "Capture method details",
  });
  methods.forEach((method) => {
    const details = el("details", { className: "method-details" }, [
      el("summary", {}, [
        el("span", {}, ["How it works"]),
        el("span", { className: "disclosure-symbol", "aria-hidden": "true" }),
      ]),
      el("p", {}, [method.description]),
    ]);
    const item = el("article", { className: "method-item" }, [
      el("div", { className: "method-meta" }, [el("h3", {}, [method.name])]),
      details,
      method.id === "click"
        ? el(
            "button",
            {
              type: "button",
              className: "link-button",
              onclick: () => {
                document.querySelector('[data-demo="click"]').dispatchEvent(new MouseEvent("click"));
                document.getElementById("capture-title").scrollIntoView({ block: "start" });
              },
            },
            [method.action]
          )
        : el("a", { href: "../import/import.html", className: "link-button" }, [method.action]),
    ]);
    item.dataset.method = method.id;
    details.addEventListener("toggle", () => {
      if (!details.open) return;
      const button = /** @type {HTMLElement} */ (document.querySelector(`[data-demo="${method.id}"]`));
      if (button.getAttribute("aria-pressed") !== "true") button.click();
      collection.querySelectorAll("details").forEach((other) => {
        if (other !== details) other.open = false;
      });
    });
    collection.append(item);
  });
  function updateMethodSelection() {
    const selected = document.querySelector('.capture-modes [aria-pressed="true"]');
    collection.querySelectorAll("article").forEach((item) => {
      item.classList.toggle("method-selected", item.dataset.method === selected?.getAttribute("data-demo"));
    });
  }
  document.querySelector(".capture-modes").addEventListener("click", () => queueMicrotask(updateMethodSelection));
  const modeObserver = new MutationObserver(updateMethodSelection);
  modeObserver.observe(document.querySelector(".capture-modes"), {
    attributes: true,
    subtree: true,
    attributeFilter: ["aria-pressed"],
  });
  updateMethodSelection();
  document.querySelector(".preview-actions").after(collection);
  storyLinks.forEach(({ id }) => sectionObserver.observe(document.getElementById(id)));

  const setup = /** @type {HTMLDialogElement} */ (
    el("dialog", { className: "setup-dialog", "aria-labelledby": "setup-title" })
  );
  const progress = el("progress", { max: 3, value: 0, "aria-label": "Setup checklist completion" });
  const progressLabel = el("p", { className: "muted small", role: "status" }, ["0 of 3 completed"]);
  const checks = [];
  const setupStatus = el("p", { className: "muted", role: "status" });
  let setupSave = Promise.resolve();
  let setupChanged = false;
  function updateSetupProgress() {
    const completed = checks.filter((control) => control.checked).length;
    progress.value = completed;
    progressLabel.textContent = completed === 3 ? "Setup complete" : `${completed} of 3 completed`;
  }
  async function saveSetupProgress() {
    setupChanged = true;
    updateSetupProgress();
    try {
      const values = checks.map((control) => control.checked);
      setupSave = setupSave.catch(() => {}).then(() => chrome.storage.local.set({ productSetupChecks: values }));
      await setupSave;
      setupStatus.textContent = "Progress saved on this device.";
    } catch {
      setupStatus.textContent = "Couldn't save progress. Try again.";
    }
  }
  setup.append(el("h2", { id: "setup-title" }, ["Getting started"]), progress, progressLabel);
  [
    "Pin GCal Add Event in Chrome's Extensions menu",
    "Try capturing text or an image",
    "Review the draft before saving to Google Calendar",
  ].forEach((label, index) => {
    const check = el("input", { type: "checkbox", id: `setup-check-${index}` });
    checks.push(check);
    setup.append(
      el("label", { className: "setup-step", htmlFor: `setup-check-${index}` }, [check, el("span", {}, [label])])
    );
    check.addEventListener("change", saveSetupProgress);
  });
  chrome.storage.local
    .get("productSetupChecks")
    .then((stored) => {
      if (setupChanged || !Array.isArray(stored.productSetupChecks)) return;
      checks.forEach((control, index) => {
        control.checked = stored.productSetupChecks[index] === true;
      });
      updateSetupProgress();
    })
    .catch(() => {
      setupStatus.textContent = "Couldn't load saved progress.";
    });
  const resetSetup = el("button", { type: "button", className: "button ghost" }, ["Reset checklist"]);
  resetSetup.addEventListener("click", () => {
    checks.forEach((control) => {
      control.checked = false;
    });
    saveSetupProgress();
  });
  setup.append(setupStatus);
  const setupClose = el("button", { type: "button", className: "button ghost" }, ["Close"]);
  setupClose.addEventListener("click", () => setup.close());
  setup.append(
    el("div", { className: "history-controls" }, [
      el("a", { href: "../import/import.html", className: "button primary" }, ["Try a capture"]),
      setupClose,
      resetSetup,
    ])
  );
  document.body.append(setup);
  const setupButton = el("button", { type: "button", className: "product-link setup-link" }, ["Setup checklist"]);
  setupButton.addEventListener("click", () => setup.showModal());
  document.querySelectorAll(".footer-group")[1].append(setupButton);
  const directDialog = /** @type {HTMLDialogElement} */ (
    el("dialog", { className: "setup-dialog", "aria-labelledby": "direct-title" })
  );
  const duration = el(
    "select",
    { id: "direct-duration", "aria-label": "Default event duration" },
    [15, 30, 60, 90, 120].map((minutes) => el("option", { value: String(minutes) }, [`${minutes} minutes`]))
  );
  const requireTime = el("input", { type: "checkbox" });
  const directStatus = el("p", { role: "status", className: "muted" });
  const directSave = el("button", { type: "button", className: "button primary" }, ["Save preferences"]);
  const directCancel = el("button", { type: "button", className: "button ghost" }, ["Close"]);
  directDialog.append(
    el("h2", { id: "direct-title" }, ["Preferences"]),
    preference,
    el("label", { htmlFor: "direct-duration" }, ["Duration when no end time is found"]),
    duration,
    el("label", { className: "setup-step" }, [requireTime, "Require a start time instead of defaulting to all-day"]),
    directStatus,
    el("div", { className: "history-controls" }, [directSave, directCancel])
  );
  document.body.append(directDialog);
  const profileButton = document.getElementById("profile-button");
  profileButton.textContent = "Personalize dashboard";
  profileButton.addEventListener("click", () => directDialog.close());
  directDialog.append(profileButton);
  const directButton = el("button", { type: "button", className: "product-link setup-link" }, ["Preferences"]);
  document.querySelectorAll(".footer-group")[1].append(directButton);
  // The account panel's "Preferences" opens the same dialog (which also holds "Personalize dashboard").
  document.getElementById("preferences-item")?.addEventListener("click", () => directButton.click());
  directButton.addEventListener("click", async () => {
    directDialog.showModal();
    directStatus.textContent = "Loading preferences...";
    directSave.disabled = duration.disabled = requireTime.disabled = motion.disabled = true;
    try {
      const stored = /** @type {any} */ ((await chrome.storage.local.get("directPreferences")).directPreferences ?? {});
      duration.value = String([15, 30, 60, 90, 120].includes(stored.duration) ? stored.duration : 60);
      requireTime.checked = stored.requireTime === true;
      motion.checked = document.documentElement.classList.contains("motion-reduced");
      directStatus.textContent = "";
    } catch {
      directStatus.textContent = "Couldn't load preferences. Close and reopen to retry.";
      return;
    } finally {
      duration.disabled = requireTime.disabled = motion.disabled = false;
    }
    directSave.disabled = false;
  });
  directCancel.addEventListener("click", () => directDialog.close());
  directSave.addEventListener("click", async () => {
    directSave.disabled = duration.disabled = requireTime.disabled = motion.disabled = true;
    directSave.textContent = "Saving...";
    directStatus.textContent = "";
    try {
      await chrome.storage.local.set({
        directPreferences: { duration: Number(duration.value), requireTime: requireTime.checked },
        productReducedMotion: motion.checked,
      });
      applyMotion(motion.checked);
      directStatus.textContent = "Preferences saved.";
    } catch {
      directStatus.textContent = "Couldn't save preferences. Try again.";
    } finally {
      directSave.disabled = duration.disabled = requireTime.disabled = motion.disabled = false;
      directSave.textContent = "Save preferences";
    }
  });

  const scene = /** @type {HTMLElement} */ (document.querySelector(".product-scene"));
  const pointer = matchMedia("(hover: hover) and (pointer: fine)");
  const systemMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const motionAllowed = () => !systemMotion.matches && !document.documentElement.classList.contains("motion-reduced");
  let tiltFrame = 0;
  let tiltX = 0;
  let tiltY = 0;
  function resetTilt() {
    cancelAnimationFrame(tiltFrame);
    tiltFrame = 0;
    scene.style.transform = "";
  }
  scene.addEventListener("pointermove", (event) => {
    if (!pointer.matches || !motionAllowed() || event.pointerType !== "mouse") return;
    const rect = scene.getBoundingClientRect();
    tiltX = -((event.clientY - rect.top) / rect.height - 0.5) * 5;
    tiltY = ((event.clientX - rect.left) / rect.width - 0.5) * 7;
    if (tiltFrame) return;
    tiltFrame = requestAnimationFrame(() => {
      scene.style.transform = `perspective(2000px) rotateX(${tiltX}deg) rotateY(${tiltY}deg)`;
      tiltFrame = 0;
    });
  });
  scene.addEventListener("pointerleave", resetTilt);
  document.addEventListener("motionpreference", resetTilt);
  systemMotion.addEventListener("change", resetTilt);
  pointer.addEventListener("change", resetTilt);
  document.addEventListener("visibilitychange", resetTilt);

  const wordmark = el("p", { className: "footer-wordmark", "aria-hidden": "true" }, ["GCal Add Event"]);
  document.querySelector(".product-footer").prepend(wordmark);
  const reveal = new IntersectionObserver(
    (entries) => {
      entries.forEach(({ target, isIntersecting }) => {
        if (!isIntersecting) return;
        reveal.unobserve(target);
        if (!motionAllowed()) return;
        [...target.children].forEach((child, index) =>
          child.animate(
            [
              { opacity: 0, transform: "translateY(32px)" },
              { opacity: 1, transform: "translateY(0)" },
            ],
            { duration: 900, delay: index * 120, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "backwards" }
          )
        );
      });
    },
    { threshold: 0.15 }
  );
  reveal.observe(collection);

  const search = el("input", {
    type: "search",
    placeholder: "Search category, date or capture method",
    "aria-label": "Search your event history",
  });
  const from = el("input", { type: "date", "aria-label": "History from date" });
  const until = el("input", { type: "date", "aria-label": "History through date" });
  const exportButton = el("button", { type: "button", className: "button ghost" }, ["Export history"]);
  const resetFilters = el("button", { type: "button", className: "button ghost", hidden: true }, ["Clear filters"]);
  const rows = el("div", { className: "history-rows", "aria-live": "polite" });
  const rangeStatus = el("p", { role: "alert", className: "history-filter-error", hidden: true });
  const history = el("section", { className: "account-history" }, [
    el("h2", {}, ["Your history"]),
    el("div", { className: "history-controls" }, [search, from, until, resetFilters, exportButton]),
    rangeStatus,
    rows,
  ]);
  document.getElementById("activity-view").append(history);
  let records = [];
  function renderHistory() {
    resetFilters.hidden = !search.value && !from.value && !until.value;
    const invalidRange = Boolean(from.value && until.value && from.value > until.value);
    rangeStatus.hidden = !invalidRange;
    rangeStatus.textContent = invalidRange ? "The end date must be on or after the start date." : "";
    from.setAttribute("aria-invalid", String(invalidRange));
    until.setAttribute("aria-invalid", String(invalidRange));
    exportButton.disabled = !records.length;
    if (invalidRange) {
      rows.replaceChildren();
      return;
    }
    const query = search.value.trim().toLowerCase();
    const filtered = records.filter(
      (r) =>
        (!from.value || r.eventDate >= from.value) &&
        (!until.value || r.eventDate <= until.value) &&
        `${r.eventDate} ${globalThis.SnapCal.categories.categoryLabel(r.category)} ${globalThis.SnapCal.analytics.INPUT_TYPE_LABELS[r.inputType]}`
          .toLowerCase()
          .includes(query)
    );
    rows.replaceChildren(
      ...(filtered.length
        ? filtered
            .slice()
            .sort((a, b) => b.eventDate.localeCompare(a.eventDate))
            .map((r) =>
              el("div", { className: "history-row" }, [
                el("time", { dateTime: r.eventDate }, [r.eventDate]),
                el("span", {}, [globalThis.SnapCal.categories.categoryLabel(r.category)]),
                el("span", { className: "muted" }, [globalThis.SnapCal.analytics.INPUT_TYPE_LABELS[r.inputType]]),
              ])
            )
        : [
            el("p", { className: "empty" }, ["No events match this view."]),
            el("a", { href: "../import/import.html", className: "link-button" }, ["Add an event"]),
          ])
    );
    exportButton.disabled = !records.length;
  }
  [search, from, until].forEach((control) => control.addEventListener("input", renderHistory));
  resetFilters.addEventListener("click", () => {
    search.value = from.value = until.value = "";
    renderHistory();
    search.focus();
  });
  document.addEventListener("accountrecords", (event) => {
    records = /** @type {CustomEvent} */ (event).detail;
    renderHistory();
    if (commands.open) filterCommands();
  });
  exportButton.addEventListener("click", () => {
    if (!records.length) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(records, null, 2)], { type: "application/json" }));
    const link = el("a", { href: url, download: "gcal-event-history.json" });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
})();
