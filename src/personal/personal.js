(function () {
  "use strict";
  const { analytics, categories, personalDashboard: personal, dom, charts } = globalThis.SnapCal;
  const { el } = dom;
  /** @type {(id: string) => any} */
  const $ = (id) => document.getElementById(id);
  let account = null;
  let loadRevision = 0;
  const profileKey = () => `${personal.STORAGE_KEY}:${account.id}`;
  const tooltip = charts.createTooltip($("tooltip"));
  globalThis.SnapCal.popover.attach($("account-button"), $("account-panel"));
  const state = { profile: personal.sanitize(null), records: [], offset: 0, day: null, category: "all", range: 30 };
  let activeView = "overview";
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const motionOff = () => reducedMotion.matches || document.documentElement.classList.contains("motion-reduced");
  document.addEventListener("motionpreference", () => {
    if (motionOff()) {
      stopPlayback();
      document.getAnimations().forEach((animation) => animation.cancel());
      /** @type {HTMLElement} */ (document.querySelector(".product-scene img")).style.transform = "none";
    }
  });
  /** A section coming into view as you scroll: a gentle fade and rise (the same easing as page changes). */
  function enter(node, delay = 0) {
    if (!node || motionOff()) return;
    node.animate(
      [
        { opacity: 0, transform: "translateY(16px)" },
        { opacity: 1, transform: "translateY(0)" },
      ],
      { duration: 500, delay, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" }
    );
  }
  const revealed = new WeakSet();
  // Sections already on screen when the page (or a view) arrives come in with it; only the ones you
  // scroll to rise in on their own, so nothing animates twice.
  let quietUntil = performance.now() + 1200;
  const revealObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach(({ target, isIntersecting }) => {
        if (!isIntersecting || revealed.has(target)) return;
        revealed.add(target);
        if (performance.now() >= quietUntil) enter(target);
      });
    },
    { threshold: 0.12 }
  );
  document
    .querySelectorAll(
      ".capture-showcase > *, .account-overview > *, .about-principles section, .support-questions details, .public-page-end"
    )
    .forEach((node) => revealObserver.observe(node));
  function positionIndicator() {
    const nav = document.querySelector(".product-tabs");
    const selected = nav.querySelector('[aria-selected="true"]');
    if (!selected) return;
    const outer = nav.getBoundingClientRect();
    const rect = selected.getBoundingClientRect();
    $("nav-indicator").style.width = `${rect.width}px`;
    $("nav-indicator").style.transform = `translate(${rect.left - outer.left}px, ${rect.bottom - outer.top - 2}px)`;
  }
  // While the page is still arriving (its own entrance, or the move from another page), views switch
  // without a second animation; after that, a view change moves like a page change (src/ui/app-nav.css).
  let arrived = false;
  const markArrived = () => setTimeout(() => (arrived = true), 500);
  if (document.readyState === "complete") markArrived();
  else window.addEventListener("load", markArrived, { once: true });
  /** Moves from one view to the next (the View Transitions API), unless motion is off or the page is still arriving. */
  let viewTransition = null;
  function withTransition(update) {
    viewTransition?.skipTransition();
    if (!arrived || motionOff() || !document.startViewTransition) return update();
    viewTransition = document.startViewTransition(update);
    // Skipping a transition (a quick second switch) rejects its promises; that's expected, not an error.
    viewTransition.ready.catch(() => {});
    viewTransition.finished.catch(() => {});
  }
  // The views that make up "My dashboard" in the global bar (src/ui/app-nav.js); the rest are Home.
  const WORKSPACE_VIEWS = ["planner", "activity"];
  /**
   * The page title, two lines like every page's: the second line in Google blue.
   * @param {string} first
   * @param {string} second
   */
  function setGreeting(first, second) {
    const title = $("greeting");
    if (!second) return title.replaceChildren(first.replace(/,$/, "."));
    title.replaceChildren(`${first} `, document.createElement("br"), el("span", { className: "accent" }, [second]));
  }
  let signInChecked = false; // true once the saved Google sign-in has been checked
  function selectView(view, addHistory = true) {
    if (!["overview", "about", "support", "planner", "activity"].includes(view)) view = "overview";
    // My dashboard (Planner, Activity) is its own section. Signed out, it's a page about signing in,
    // never the home page with a note on top.
    const workspace = WORKSPACE_VIEWS.includes(view);
    // Signed in last time: for the moment it takes to read the saved sign-in, show neither the sign-in page nor
    // an empty dashboard (the dashboard follows right away), so the sign-in page never flashes first.
    const waiting = workspace && !account && !signInChecked && Boolean(globalThis.SnapCal.appNav?.rememberedSignIn());
    const needsSignIn = workspace && !account && !waiting;
    const changed = activeView !== view;
    activeView = view;
    quietUntil = performance.now() + 700;
    if (view !== "overview") stopPlayback();
    // Home has no header of its own under the top bar (like apple.com); My dashboard has a title and its tabs.
    document.body.dataset.section = workspace ? "dashboard" : "home";
    document.querySelector("main").dataset.view = needsSignIn ? "signin" : view;
    $("dashboard-signin").hidden = !needsSignIn;
    // While the saved sign-in is still being checked, say so rather than offering to sign in.
    $("dashboard-signin-button").disabled = $("dashboard-signup-button").disabled = needsSignIn && !signInChecked;
    $("dashboard-signin-status").textContent = needsSignIn && !signInChecked ? "Checking your sign-in…" : "";
    $("overview-view").hidden = view !== "overview";
    $("about-view").hidden = view !== "about";
    $("support-view").hidden = view !== "support";
    $("workspace-view").hidden = !account || !workspace;
    $("planner-view").hidden = view !== "planner";
    $("activity-view").hidden = view !== "activity";
    document.querySelectorAll("[data-view][role='tab']").forEach((tab) => {
      const selected = tab.getAttribute("data-view") === view;
      tab.setAttribute("aria-selected", String(selected));
      tab.setAttribute("tabindex", selected ? "0" : "-1");
      // The header shows My dashboard's two tabs, once signed in.
      /** @type {HTMLElement} */ (tab).hidden = !WORKSPACE_VIEWS.includes(tab.getAttribute("data-view")) || !account;
    });
    $("section-title").querySelector("strong").textContent = "My dashboard";
    $("section-title").setAttribute("href", "#planner");
    if (workspace && account) render();
    const url = new URL(location.href);
    url.hash = view;
    if (addHistory && location.hash !== url.hash) history.pushState(null, "", url);
    else history.replaceState(null, "", url);
    globalThis.SnapCal.appNav?.refresh();
    requestAnimationFrame(positionIndicator);
    const titles = {
      overview: "Home",
      about: "About",
      support: "Support",
      planner: "My dashboard",
      activity: "Activity",
    };
    document.title = `${needsSignIn ? "Sign in · My dashboard" : titles[view]} · GCal Add Event`;
    if (changed) window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    // No entrance of its own: the page's entrance, or the view change, already moves it in once.
  }
  const tabs = [...document.querySelectorAll("[data-view][role='tab']")];
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => withTransition(() => selectView(tab.getAttribute("data-view"))));
    tab.addEventListener("keydown", (event) => {
      const key = /** @type {KeyboardEvent} */ (event).key;
      const visibleTabs = tabs.filter((item) => !(/** @type {HTMLElement} */ (item).hidden));
      const index = visibleTabs.indexOf(tab);
      const keys = {
        ArrowRight: (index + 1) % visibleTabs.length,
        ArrowLeft: (index + visibleTabs.length - 1) % visibleTabs.length,
        Home: 0,
        End: visibleTabs.length - 1,
      };
      if (!(key in keys)) return;
      event.preventDefault();
      const next = visibleTabs[keys[key]];
      withTransition(() => selectView(next.getAttribute("data-view")));
      /** @type {HTMLElement} */ (next).focus({ preventScroll: true });
    });
  });
  document
    .querySelectorAll("[data-open-page]")
    .forEach((button) => button.addEventListener("click", () => selectView(button.getAttribute("data-open-page"))));
  const demos = {
    image: {
      alt: "An event flyer converted into editable Google Calendar event details.",
      caption: "From flyer to calendar. Review the details before you save.",
    },
    highlight: {
      alt: "Highlighted event text prepared as a Google Calendar event.",
      caption: "A few selected words. An event ready to review.",
    },
    click: {
      alt: "An event captured directly from a webpage.",
      caption: "Find it on a page. Bring it into your calendar.",
    },
  };
  let demoMode = "image";
  function stopPlayback() {
    globalThis.SnapCal.featureDemo.pause();
  }
  $("play-previews").addEventListener("click", () => {
    globalThis.SnapCal.featureDemo.open(demoMode);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopPlayback();
  });
  function updatePreview(mode) {
    const previous = Object.keys(demos).indexOf(demoMode);
    const index = Object.keys(demos).indexOf(mode);
    demoMode = mode;
    const frame = document.querySelector(".capture-demo");
    frame.classList.remove("google-accent-pulse");
    if (previous !== index && activeView === "overview" && !motionOff()) {
      void (/** @type {HTMLElement} */ (frame).offsetWidth);
      frame.classList.add("google-accent-pulse");
    }
    const image = $("capture-demo-image");
    image.src = `../../site/assets/demo-${mode}.webp`;
    image.alt = demos[mode].alt;
    $("capture-demo-caption").textContent = demos[mode].caption;
    $("demo-position").textContent = `0${index + 1} / 03`;
    $("inline-preview-position").textContent =
      `${{ image: "Image", highlight: "Selected text", click: "Screenshot" }[mode]} · ${index + 1} / 3`;
    document
      .querySelectorAll("[data-demo]")
      .forEach((item) => item.setAttribute("aria-pressed", String(item.getAttribute("data-demo") === mode)));
    const target = $("preview-dialog").open ? $("full-preview") : image;
    if ($("preview-dialog").open) {
      target.src = image.src;
      target.alt = image.alt;
      $("full-preview-caption").textContent = demos[mode].caption;
      $("viewer-position").textContent = `${index + 1} / 3`;
    }
    target.getAnimations().forEach((animation) => animation.cancel());
    if (!motionOff())
      target.animate(
        [
          { opacity: 0.35, transform: `translateX(${index >= previous ? 20 : -20}px)` },
          { opacity: 1, transform: "translateX(0)" },
        ],
        { duration: 400, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
      );
  }
  const captureButtons = [...document.querySelectorAll(".capture-modes [data-demo]")];
  captureButtons.forEach((button) =>
    button.addEventListener("click", () => {
      stopPlayback();
      const mode = button.getAttribute("data-demo");
      const changed = mode !== demoMode;
      updatePreview(mode);
      document.querySelectorAll(".capture-method-details article").forEach((item) => {
        item.querySelector("details").open = item.getAttribute("data-method") === mode;
      });
      if (changed && !motionOff()) {
        button.getAnimations().forEach((animation) => animation.cancel());
        button.animate([{ transform: "scale(0.97)" }, { transform: "scale(1.02)" }, { transform: "scale(1)" }], {
          duration: 280,
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
        });
      }
    })
  );
  captureButtons.forEach((button, index) => {
    button.setAttribute("aria-controls", "capture-demo-image");
    button.addEventListener("keydown", (event) => {
      const key = /** @type {KeyboardEvent} */ (event).key;
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
      event.preventDefault();
      const next =
        key === "Home"
          ? 0
          : key === "End"
            ? captureButtons.length - 1
            : (index + (key === "ArrowRight" ? 1 : -1) + captureButtons.length) % captureButtons.length;
      const target = /** @type {HTMLButtonElement} */ (captureButtons[next]);
      target.focus();
      target.click();
    });
  });
  $("back-to-top").addEventListener("click", (event) => {
    event.preventDefault();
    window.scrollTo({ top: 0, behavior: reducedMotion.matches ? "instant" : "smooth" });
    $("tab-overview").focus({ preventScroll: true });
  });
  let previewOpener = null;
  function openPreview(event) {
    if ($("preview-dialog").open) return;
    previewOpener =
      event?.currentTarget instanceof HTMLButtonElement ? event.currentTarget : document.querySelector(".capture-demo");
    stopPlayback();
    const source = $("capture-demo-image").getBoundingClientRect();
    $("full-preview").src = $("capture-demo-image").src;
    $("full-preview").alt = demos[demoMode].alt;
    $("full-preview-caption").textContent = demos[demoMode].caption;
    $("preview-dialog").showModal();
    $("viewer-position").textContent = `${Object.keys(demos).indexOf(demoMode) + 1} / 3`;
    const target = $("full-preview").getBoundingClientRect();
    if (!motionOff() && source.width && target.width && target.height) {
      $("full-preview").animate(
        [
          {
            opacity: 0.4,
            transformOrigin: "top left",
            transform: `translate(${source.left - target.left}px, ${source.top - target.top}px) scale(${source.width / target.width}, ${source.height / target.height})`,
          },
          { opacity: 1, transformOrigin: "top left", transform: "translate(0, 0) scale(1)" },
        ],
        { duration: 400, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }
      );
    }
  }
  $("expand-preview").addEventListener("click", openPreview);
  function stepPreview(direction) {
    const modes = Object.keys(demos);
    updatePreview(modes[(modes.indexOf(demoMode) + direction + modes.length) % modes.length]);
  }
  $("inline-preview-previous").addEventListener("click", () => {
    stopPlayback();
    stepPreview(-1);
  });
  $("inline-preview-next").addEventListener("click", () => {
    stopPlayback();
    stepPreview(1);
  });
  const gallery = document.querySelector(".capture-demo");
  let drag = null;
  let draggedImage = false;
  $("capture-demo-image").addEventListener("click", () => {
    if (!draggedImage) openPreview();
    draggedImage = false;
  });
  gallery.addEventListener("pointerdown", (event) => {
    if (/** @type {Element} */ (event.target).closest("button")) return;
    const pointer = /** @type {PointerEvent} */ (event);
    if (pointer.button !== 0) return;
    draggedImage = false;
    stopPlayback();
    drag = { x: pointer.clientX, y: pointer.clientY, id: pointer.pointerId };
    $("capture-demo-image")
      .getAnimations()
      .forEach((animation) => animation.cancel());
  });
  gallery.addEventListener("pointermove", (event) => {
    const pointer = /** @type {PointerEvent} */ (event);
    if (!drag || pointer.pointerId !== drag.id || motionOff()) return;
    const delta = pointer.clientX - drag.x;
    if (Math.abs(delta) > 8 || Math.abs(pointer.clientY - drag.y) > 8) draggedImage = true;
    if (Math.abs(delta) <= Math.abs(pointer.clientY - drag.y)) return;
    /** @type {HTMLElement} */ (gallery).setPointerCapture(pointer.pointerId);
    gallery.classList.add("is-dragging");
    $("capture-demo-image").style.transform = `translateX(${Math.max(-60, Math.min(60, delta * 0.4))}px)`;
  });
  function finishDrag(event) {
    if (!drag) return;
    const delta = event.clientX - drag.x;
    const vertical = event.clientY - drag.y;
    drag = null;
    gallery.classList.remove("is-dragging");
    $("capture-demo-image").style.transform = "";
    if (event.type === "pointerup" && Math.abs(delta) > 50 && Math.abs(delta) > Math.abs(vertical))
      stepPreview(delta < 0 ? 1 : -1);
  }
  gallery.addEventListener("pointerup", finishDrag);
  gallery.addEventListener("pointercancel", finishDrag);
  gallery.addEventListener("lostpointercapture", finishDrag);
  gallery.addEventListener("mouseenter", stopPlayback);
  gallery.addEventListener("focusin", stopPlayback);
  gallery.addEventListener("keydown", (event) => {
    const key = /** @type {KeyboardEvent} */ (event).key;
    if (event.target === gallery && (key === "Enter" || key === " ")) {
      event.preventDefault();
      openPreview();
      return;
    }
    if (key !== "ArrowLeft" && key !== "ArrowRight") return;
    event.preventDefault();
    stepPreview(key === "ArrowRight" ? 1 : -1);
  });
  $("preview-previous").addEventListener("click", () => stepPreview(-1));
  $("preview-next").addEventListener("click", () => stepPreview(1));
  $("preview-dialog").addEventListener("keydown", (event) => {
    const key = /** @type {KeyboardEvent} */ (event).key;
    if (key !== "ArrowLeft" && key !== "ArrowRight") return;
    event.preventDefault();
    stepPreview(key === "ArrowRight" ? 1 : -1);
  });
  function closePreview() {
    $("preview-dialog").close();
  }
  $("close-preview").addEventListener("click", closePreview);
  $("preview-dialog").addEventListener("cancel", (event) => {
    event.preventDefault();
    closePreview();
  });
  $("preview-dialog").addEventListener("close", () => {
    if (previewOpener?.isConnected) previewOpener.focus({ preventScroll: true });
  });
  $("preview-dialog").addEventListener("click", (event) => {
    if (event.target !== $("preview-dialog")) return;
    const rect = $("preview-dialog").getBoundingClientRect();
    const click = /** @type {MouseEvent} */ (event);
    if (
      click.clientX < rect.left ||
      click.clientX > rect.right ||
      click.clientY < rect.top ||
      click.clientY > rect.bottom
    )
      closePreview();
  });
  $("support-search").addEventListener("input", () => {
    const query = $("support-search").value.trim().toLowerCase();
    let count = 0;
    document.querySelectorAll(".support-questions details").forEach((node) => {
      const item = /** @type {HTMLDetailsElement} */ (node);
      item.hidden = !item.textContent.toLowerCase().includes(query);
      if (!item.hidden) count++;
      item.open = Boolean(query) && !item.hidden;
    });
    $("support-search-status").hidden = !query;
    $("support-search-status").textContent = count
      ? `${count} ${count === 1 ? "answer" : "answers"} found`
      : "No matching answers. Try another search or report an issue below.";
  });
  $("product-version").textContent = `Chrome extension · v${chrome.runtime.getManifest().version ?? "0.6.0"}`;
  let scrollFrame = 0;
  function updateScroll() {
    scrollFrame = 0;
    const height = document.documentElement.scrollHeight - innerHeight;
    $("reading-progress").style.setProperty(
      "--reading-progress",
      `${height > 0 ? Math.max(0, Math.min(1, scrollY / height)) * 100 : 0}%`
    );
    const image = document.querySelector(".product-scene img");
    if (activeView === "overview" && !motionOff()) {
      const progress = Math.min(
        1,
        Math.max(0, scrollY / Math.max(1, document.querySelector(".product-hero").clientHeight))
      );
      /** @type {HTMLElement} */ (image).style.transform =
        `translateY(${progress * 12}px) scale(${1 + progress * 0.035})`;
    }
  }
  window.addEventListener(
    "scroll",
    () => {
      if (!scrollFrame) scrollFrame = requestAnimationFrame(updateScroll);
    },
    { passive: true }
  );
  window.addEventListener("resize", updateScroll);
  window.addEventListener("resize", positionIndicator);
  // The tabs also move when the header's other parts change size (signing in swaps Sign in for the avatar).
  const headerParts = new ResizeObserver(() => positionIndicator());
  headerParts.observe($("section-title"));
  headerParts.observe(document.querySelector(".account-actions"));
  document.fonts.ready.then(positionIndicator);
  reducedMotion.addEventListener("change", () => {
    if (motionOff()) {
      stopPlayback();
      document.getAnimations().forEach((animation) => animation.cancel());
      /** @type {HTMLElement} */ (document.querySelector(".product-scene img")).style.transform = "none";
    }
  });
  new ResizeObserver(updateScroll).observe(document.querySelector("main"));
  const parse = (day) => {
    const [y, m, d] = day.split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const dateLabel = (day) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(parse(day));
  const calendarLink = (day) => {
    const d = parse(day);
    return `https://calendar.google.com/calendar/u/0/r/day/${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  };

  function render() {
    tooltip.hide();
    const now = new Date();
    const today = personal.isoDay(now);
    const real = state.records.filter((r) => !r.sample);
    const chosen = real.filter((r) => state.category === "all" || r.category === state.category);
    const summary = analytics.summarize(real, { now, days: 30 });
    setGreeting(state.profile.name ? `${state.profile.name}'s week,` : "Your week,", "in focus.");
    $("week-count").textContent = String(summary.thisWeek);
    $("week-change").textContent = `${summary.lastWeek} sent last week`;
    $("upcoming-count").textContent = String(analytics.upcoming(real, { now, days: 7 }).length);
    $("top-category").textContent = summary.topCategory?.label ?? "—";
    $("goal-value").textContent = `${summary.thisWeek} / ${state.profile.goal}`;
    $("goal-progress").max = state.profile.goal;
    $("goal-progress").value = Math.min(summary.thisWeek, state.profile.goal);
    $("goal-note").textContent =
      summary.thisWeek >= state.profile.goal
        ? "Weekly goal reached"
        : `${state.profile.goal - summary.thisWeek} more to your goal`;
    document.body.dataset.account = account ? "signed-in" : "public";
    $("sign-in").hidden = Boolean(account);
    $("sign-up").hidden = Boolean(account);
    $("sign-out").hidden = !account;
    $("profile-button").hidden = !account;
    // Signed in, the account's choices live behind one button (a round avatar) instead of a row of links.
    $("account-button").hidden = !account;
    if (account) {
      const name = account.name || account.email || "You";
      $("account-avatar").textContent = name.trim().charAt(0).toUpperCase();
      $("account-name").textContent = name;
      $("account-email").textContent = account.email && account.email !== name ? account.email : "";
    }
    // Admin links (account panel, footer) only for admins, like the bar at the top.
    document.querySelectorAll(".admin-link").forEach((link) => {
      /** @type {HTMLElement} */ (link).hidden = account?.role !== "admin";
    });
    $("public-notice").hidden = Boolean(account);
    $("workspace-state").textContent = account ? "Personal workspace" : "Public workspace";
    $("workspace-description").textContent = account
      ? "Your event activity, connected to your Google account."
      : "A clear space for what's next.";
    if (activeView === "activity") setGreeting("Your activity,", account ? "in focus." : "");
    if (!account) {
      ["week-count", "upcoming-count", "top-category", "goal-value"].forEach((id) => ($(id).textContent = "—"));
      $("week-change").textContent = "Account activity";
      $("goal-note").textContent = "Personal goals";
    }

    const days = personal.weekDays(now, state.offset);
    $("week-label").textContent = `${dateLabel(days[0])} – ${dateLabel(days[6])}, ${parse(days[6]).getFullYear()}`;
    $("category-filter").replaceChildren(
      ...[{ id: "all", label: "All categories" }, ...categories.CATEGORIES].map((category) => {
        const button = el("button", { type: "button", "aria-pressed": String(state.category === category.id) }, [
          category.label,
        ]);
        button.addEventListener("click", () => {
          state.category = category.id;
          state.day = null;
          render();
        });
        return button;
      })
    );
    $("week-grid").replaceChildren(
      ...days.map((day) => {
        const count = chosen.filter((r) => r.eventDate === day).length;
        const button = el(
          "button",
          {
            type: "button",
            className: `day${today === day ? " today" : ""}`,
            "data-day": day,
            "aria-controls": "agenda",
            "aria-pressed": String(state.day === day),
          },
          // The button's name is its own text, with the month and "today" added for screen readers only
          // (so it always contains what's on screen, which voice control relies on).
          [
            el("span", { className: "day-label" }, [
              new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(parse(day)),
            ]),
            el("span", { className: "visually-hidden" }, [
              ` ${new Intl.DateTimeFormat(undefined, { month: "long" }).format(parse(day))} `,
            ]),
            el("span", { className: "day-date" }, [String(parse(day).getDate())]),
            el("span", { className: "visually-hidden" }, [", "]),
            el("span", { className: "day-count" }, [`${count} ${count === 1 ? "event" : "events"}`]),
            today === day && el("span", { className: "visually-hidden" }, [", today"]),
            el("span", { className: "day-preview", "aria-hidden": "true" }, [
              count
                ? [
                    ...new Set(
                      chosen
                        .filter((record) => record.eventDate === day)
                        .map((record) => categories.categoryLabel(record.category))
                    ),
                  ].join(" · ")
                : "No captured events on this day.",
            ]),
          ]
        );
        button.addEventListener("click", () => {
          state.day = state.day === day ? null : day;
          render();
          /** @type {HTMLElement} */ (document.querySelector(`#week-grid [data-day="${day}"]`))?.focus({
            preventScroll: true,
          });
          if (!motionOff())
            $("agenda").animate(
              [
                { opacity: 0.5, transform: "translateY(6px)" },
                { opacity: 1, transform: "translateY(0)" },
              ],
              { duration: 220, easing: "ease-out" }
            );
        });
        button.addEventListener("keydown", (event) => {
          if (event.key === "Escape") button.dataset.previewDismissed = "true";
        });
        for (const name of ["mouseleave", "blur"])
          button.addEventListener(name, () => delete button.dataset.previewDismissed);
        return button;
      })
    );
    const agenda = chosen
      .filter((r) => (state.day ? r.eventDate === state.day : days.includes(r.eventDate)))
      .sort((a, b) => a.eventDate.localeCompare(b.eventDate));
    $("agenda-title").textContent = state.day ? `Events on ${dateLabel(state.day)}` : "This week's events";
    $("show-week").hidden = !state.day;
    $("agenda").replaceChildren(
      ...(agenda.length
        ? agenda.map((record) =>
            el("div", { className: "agenda-row" }, [
              el("span", { className: "muted small" }, [dateLabel(record.eventDate)]),
              el("div", {}, [
                el("p", { className: "agenda-category" }, [
                  el("span", { className: "dot", style: { background: `var(--cat-${record.category})` } }),
                  categories.categoryLabel(record.category),
                ]),
                el("p", { className: "agenda-source" }, [
                  `${analytics.INPUT_TYPE_LABELS[record.inputType]} · sent ${dateLabel(record.addedOn)}`,
                ]),
              ]),
              el(
                "a",
                {
                  className: "link-button",
                  href: calendarLink(record.eventDate),
                  target: "_blank",
                  rel: "noopener",
                  "aria-label": `Open Google Calendar on ${dateLabel(record.eventDate)}`,
                },
                ["Open day"]
              ),
            ])
          )
        : [
            dom.emptyState({
              title: real.length ? "No matching events" : "Your week starts here",
              text: real.length
                ? "No sent events match this view. Try another day or category."
                : account
                  ? "Add your first event to begin your week."
                  : "Sign in to see your personal events.",
              href: "../import/import.html",
              label: "Add event",
            }),
          ])
    );

    const activity = analytics.summarize(chosen, { now, days: state.range });
    const index = activity.byDay.length - 1;
    charts.renderColumnChart(
      $("activity-chart"),
      activity.byDay.map(({ day, count }, i) => ({
        label: dateLabel(day),
        axisLabel: (index - i) % (state.range === 7 ? 2 : 7) === 0 ? dateLabel(day) : "",
        title: dateLabel(day),
        value: count,
      })),
      { tooltip, unit: ["event", "events"] }
    );
    const source = [...activity.byInputType].sort((a, b) => b.count - a.count)[0];
    $("capture-insight").textContent = activity.total
      ? `${source.label} is your most-used capture method (${source.count} events).`
      : "Your capture patterns will appear after you send an event.";
    $("category-insight").textContent = activity.topCategory
      ? `${activity.topCategory.label} makes up ${Math.round((activity.topCategory.count / activity.total) * 100)}% of your activity.`
      : "No category activity in this period.";
    $("rhythm-insight").textContent = activity.busiestWeekday
      ? `${activity.busiestWeekday.label} has the most event dates in this period.`
      : "No event dates in this period.";
    document
      .querySelectorAll("[data-range]")
      .forEach((node) =>
        node.setAttribute("aria-pressed", String(Number(node.getAttribute("data-range")) === state.range))
      );
  }

  const retry = el("button", { className: "button ghost", type: "button", hidden: true }, ["Retry"]);
  const dismiss = el(
    "button",
    { className: "button ghost", type: "button", hidden: true, "aria-label": "Dismiss error" },
    ["Dismiss"]
  );
  $("status").after(retry, dismiss);
  retry.addEventListener("click", async () => {
    retry.disabled = true;
    try {
      if (account) await load();
      else await signIn();
      $("status").hidden = retry.hidden = dismiss.hidden = true;
    } catch (error) {
      showError(error);
    } finally {
      retry.disabled = false;
    }
  });
  dismiss.addEventListener("click", () => {
    $("status").hidden = retry.hidden = dismiss.hidden = true;
  });
  function showError(error) {
    if (account) {
      document.querySelector("header").hidden = false;
      document.querySelector("main").hidden = false;
    }
    $("status").textContent = error.message ?? "Couldn't load your dashboard.";
    $("status").hidden = false;
    retry.hidden = dismiss.hidden = false;
    $("status").scrollIntoView({ block: "nearest" });
  }
  async function load() {
    const revision = ++loadRevision;
    const owner = account;
    $("workspace-view").setAttribute("aria-busy", "true");
    let records;
    try {
      records = await globalThis.SnapCal.googleAuth.api("/v1/me/events");
    } finally {
      if (revision === loadRevision) $("workspace-view").setAttribute("aria-busy", "false");
    }
    if (!owner || owner !== account || revision !== loadRevision) return;
    state.records = (Array.isArray(records) ? records : []).map(analytics.sanitizeRecord).filter(Boolean);
    document.dispatchEvent(new CustomEvent("accountrecords", { detail: state.records }));
    render();
  }
  $("previous-week").addEventListener("click", () => {
    state.offset--;
    state.day = null;
    render();
  });
  $("next-week").addEventListener("click", () => {
    state.offset++;
    state.day = null;
    render();
  });
  $("this-week").addEventListener("click", () => {
    state.offset = 0;
    state.day = null;
    render();
  });
  $("show-week").addEventListener("click", () => {
    state.day = null;
    render();
  });
  document.querySelectorAll("[data-range]").forEach((node) =>
    node.addEventListener("click", () => {
      state.range = Number(node.getAttribute("data-range"));
      render();
    })
  );
  $("profile-category").replaceChildren(
    ...[{ id: "all", label: "All categories" }, ...categories.CATEGORIES].map((c) =>
      el("option", { value: c.id }, [c.label])
    )
  );
  $("profile-button").addEventListener("click", () => {
    $("profile-name").value = state.profile.name;
    $("profile-goal").value = state.profile.goal;
    $("profile-category").value = state.profile.category;
    $("profile-dialog").showModal();
  });
  $("profile-cancel").addEventListener("click", () => $("profile-dialog").close());
  const deleteDialog = /** @type {HTMLDialogElement} */ (
    el("dialog", { className: "delete-dialog" }, [
      el("h2", {}, ["Clear dashboard history?"]),
      el("p", { className: "muted" }, [
        "This removes your account's capture history. Events in Google Calendar are not deleted.",
      ]),
    ])
  );
  const deleteCancel = el("button", { type: "button", className: "button ghost" }, ["Cancel"]);
  const deleteConfirm = /** @type {HTMLButtonElement} */ (
    el("button", { type: "button", className: "button primary" }, ["Clear history"])
  );
  deleteDialog.append(el("div", { className: "history-controls" }, [deleteCancel, deleteConfirm]));
  document.body.append(deleteDialog);
  deleteCancel.addEventListener("click", () => deleteDialog.close());
  $("clear-account-history").addEventListener("click", async () => {
    deleteDialog.showModal();
    deleteCancel.focus();
  });
  deleteConfirm.addEventListener("click", async () => {
    const owner = account;
    if (!owner) return deleteDialog.close();
    deleteConfirm.disabled = true;
    try {
      await globalThis.SnapCal.googleAuth.api("/v1/me/events", { method: "DELETE" });
      if (account !== owner) return;
      await load();
      deleteDialog.close();
      $("profile-dialog").close();
    } catch (error) {
      deleteDialog.close();
      $("profile-dialog").close();
      showError(error);
    } finally {
      deleteConfirm.disabled = false;
    }
  });
  $("delete-account").addEventListener("click", () => {
    const owner = account;
    if (!owner) return;
    const dialog = el("dialog", { className: "delete-dialog", "aria-labelledby": "delete-account-title" });
    const form = el("form");
    const input = el("input", { id: "delete-account-confirm", autocomplete: "off", required: true });
    const message = el("p", { role: "alert" });
    const cancel = el("button", { type: "button", className: "button ghost" }, ["Cancel"]);
    const confirm = el("button", { type: "submit", className: "button danger", disabled: true }, [
      "Delete account permanently",
    ]);
    form.append(
      el("h2", { id: "delete-account-title" }, ["Delete your account?"]),
      el("p", {}, [
        "Permanently delete your registration, dashboard history, AI usage records, and all app sessions. Google Calendar events and other saved local work remain. You can create a new account later.",
      ]),
      el("label", { htmlFor: input.id }, ["Type DELETE to confirm"]),
      input,
      message,
      el("div", { className: "dialog-actions" }, [cancel, confirm])
    );
    dialog.append(form);
    document.body.append(dialog);
    input.addEventListener("input", () => {
      confirm.disabled = input.value !== "DELETE";
    });
    cancel.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (input.value !== "DELETE" || account !== owner || confirm.disabled) return;
      confirm.disabled = true;
      cancel.disabled = true;
      input.disabled = true;
      try {
        await globalThis.SnapCal.googleAuth.api("/v1/me/account", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirm: "DELETE" }),
        });
        if (account !== owner) return dialog.close();
        await chrome.storage.local.remove(profileKey());
        await globalThis.SnapCal.googleAuth.signOut();
        dialog.close();
        resetPublic();
        globalThis.SnapCal.appNav.notify("Your account has been deleted.");
      } catch (error) {
        message.textContent = error.message || "Account deletion failed. Try again.";
        confirm.disabled = false;
        cancel.disabled = false;
        input.disabled = false;
      }
    });
    dialog.showModal();
    input.focus();
  });
  $("profile-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const profile = personal.sanitize({
      name: $("profile-name").value,
      goal: Number($("profile-goal").value),
      category: $("profile-category").value,
    });
    try {
      await chrome.storage.local.set({ [profileKey()]: profile });
      state.profile = profile;
      state.category = profile.category;
      state.day = null;
      $("profile-dialog").close();
      render();
    } catch (error) {
      showError(error);
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    const update = changes[globalThis.SnapCal.googleAuth.EVENTS_UPDATED_KEY]?.newValue;
    if (
      area === "local" &&
      account &&
      update &&
      typeof update === "object" &&
      "accountId" in update &&
      update.accountId === account.id
    )
      load().catch(showError);
    if (area === "session" && changes.googleDashboardSession && !changes.googleDashboardSession.newValue)
      resetPublic(activeView);
  });
  window.addEventListener("scroll", tooltip.hide, { passive: true });
  async function openAccount(user) {
    account = user;
    const key = profileKey();
    const saved = (await chrome.storage.local.get(key))[key];
    if (account !== user) return;
    state.profile = personal.sanitize(saved ?? { name: account.name });
    state.category = state.profile.category;
    render();
    // Show the destination while its records load, so slow requests have a useful loading state.
    if (signingIn) selectView("planner");
    else if (WORKSPACE_VIEWS.includes(activeView)) selectView(activeView, false);
    await load();
  }
  /**
   * Back to signed out. Signing out goes to Home; when the sign-in ends on its own (it expired, or was signed
   * out in another tab), the page stays where it is, so My dashboard shows its sign-in page instead.
   * @param {string} [view]
   */
  function resetPublic(view = "overview") {
    deleteDialog.close();
    retry.hidden = dismiss.hidden = true;
    document.dispatchEvent(new CustomEvent("accountrecords", { detail: [] }));
    account = null;
    state.records = [];
    state.profile = personal.sanitize(null);
    state.category = "all";
    state.day = null;
    $("profile-dialog").close();
    $("status").hidden = true;
    selectView(view);
    render();
  }
  let signingIn = false;
  async function signIn(signUp = false) {
    if (signingIn) return;
    signingIn = true;
    const activeButton = $(signUp ? "sign-up" : "sign-in");
    activeButton.textContent = "Connecting...";
    document.querySelector(".account-actions").setAttribute("aria-busy", "true");
    $("sign-in").disabled = true;
    $("sign-up").disabled = true;
    $("connect-account").disabled = true;
    $("status").hidden = true;
    try {
      const user = await globalThis.SnapCal.googleAuth.signIn({ intent: signUp ? "signup" : "signin" });
      await openAccount(user);
      if (account) {
        selectView("planner");
        if (user.isNewAccount === true) $("profile-button").click();
        else if (signUp)
          globalThis.SnapCal.appNav.notify("You already have an account. Welcome back — you’re signed in.");
      }
    } catch (error) {
      showError(error);
    } finally {
      signingIn = false;
      $("sign-in").textContent = "Sign in";
      $("sign-up").textContent = "Sign up";
      document.querySelector(".account-actions").setAttribute("aria-busy", "false");
      $("sign-in").disabled = false;
      $("sign-up").disabled = false;
      $("connect-account").disabled = false;
    }
  }
  // The top bar's account menu (the same on every page) also offers Home's own Preferences and Personalize.
  globalThis.SnapCal.appNav?.registerAccountItems(() => [
    { label: "Personalize dashboard", run: () => $("profile-button").click() },
    { label: "Preferences", run: () => $("preferences-item").click() },
  ]);
  $("sign-in").addEventListener("click", () => signIn());
  $("sign-up").addEventListener("click", () => signIn(true));
  $("connect-account").addEventListener("click", () => signIn());
  document
    .querySelectorAll("[data-account-entry]")
    .forEach((button) => button.addEventListener("click", () => (account ? selectView("planner") : signIn())));
  const requestedView = location.hash.slice(1);
  render();
  selectView(requestedView, false);
  const firstView = activeView;
  window.addEventListener("hashchange", () => withTransition(() => selectView(location.hash.slice(1), false)));
  $("dashboard-signin-button").addEventListener("click", () => signIn());
  $("dashboard-signup-button").addEventListener("click", () => signIn(true));
  (async () => {
    const auth = globalThis.SnapCal.googleAuth;
    // The saved sign-in (in this browser, no network) opens the dashboard right away, so a signed-in person never
    // waits on the server, or sees the sign-in page first. The server's check follows and corrects it if needed.
    const saved = auth.configured() ? await auth.session().catch(() => null) : null;
    signInChecked = true;
    if (saved?.user) {
      openAccount(saved.user).catch(showError);
      if (activeView === firstView) selectView(requestedView || "planner", false);
    } else if (WORKSPACE_VIEWS.includes(activeView)) selectView(activeView, false);
    let user = null;
    try {
      user = await auth.verify();
    } catch (error) {
      // Checking failed (offline, server down): offer Sign in instead of "Checking your sign-in…" forever.
      signInChecked = true;
      if (WORKSPACE_VIEWS.includes(activeView) && !account) selectView(activeView, false);
      throw error;
    }
    signInChecked = true;
    if (!user && account) {
      // The saved sign-in no longer works (expired, or signed out elsewhere): signed out, on the same page.
      resetPublic(activeView);
      return;
    }
    // Unless the person has already moved on: a link that names a page (Home, About, My dashboard)
    // opens that page, and with no page named, a signed-in person lands on their dashboard.
    if (user && (user.id !== account?.id || user.role !== account?.role || user.name !== account?.name))
      await openAccount(user);
    else if (user) account = user;
    // Signed up from the top bar on another page: finish with the Personalize step, like Sign up here.
    const params = new URLSearchParams(location.search);
    if (params.has("signup")) {
      params.delete("signup");
      const clean = new URL(location.href);
      clean.search = params.toString();
      history.replaceState(null, "", clean);
      if (account) {
        selectView("planner", false);
        if (saved?.user?.isNewAccount === true) $("profile-button").click();
        else globalThis.SnapCal.appNav.notify("You already have an account. Welcome back — you’re signed in.");
        return;
      }
    }
    if (activeView !== firstView) return;
    if (account) selectView(requestedView || "planner", false);
    else if (WORKSPACE_VIEWS.includes(requestedView)) selectView(requestedView, false);
  })().catch(showError);
  $("sign-out").addEventListener("click", async () => {
    resetPublic();
    try {
      await globalThis.SnapCal.googleAuth.signOut();
    } catch (error) {
      showError(error);
    }
  });
})();
