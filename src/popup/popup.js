/**
 * Toolbar popup: start a capture on this page, open the import page for an
 * image, text, PDF, or .ics file (also by pasting or dropping an image here),
 * the last few events added (kept in memory only), and links to Home and the
 * personal dashboard.
 */
(function () {
  "use strict";

  const { imageInput, calendarActions, recentCaptures } = globalThis.SnapCal;
  const IMPORT_PAGE = "src/import/import.html";
  // The same places as the bar on every extension page (src/ui/app-nav.js).
  const HOME_PAGE = "src/personal/personal.html#overview";
  const DASHBOARD_PAGE = "src/personal/personal.html#planner";
  const recent = recentCaptures.createRecentCaptures(chrome.storage.session);
  let calendarState = null;
  /** @type {(id: string) => any} element types vary by id */
  const $ = (id) => document.getElementById(id);
  // Pages where Chrome never lets extensions run.
  const PROTECTED_PAGE =
    /^(?:chrome|chrome-extension|chrome-search|chrome-untrusted|devtools|edge|about|view-source):|^https:\/\/(?:chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i;

  async function showShortcut() {
    try {
      const commands = await chrome.commands.getAll();
      const shortcut = commands.find((command) => command.name === "start-snap")?.shortcut ?? "";
      $("shortcut-hint").textContent = shortcut;
      $("shortcut-hint").hidden = !shortcut;
    } catch {
      $("shortcut-hint").hidden = true;
    }
  }

  /** @param {string} message */
  function showError(message) {
    $("popup-message").textContent = message;
    $("popup-message").hidden = !message;
  }

  /**
   * Opens the image-and-text page, handing it something to start with.
   * @param {{ kind: "image", dataUrl: string } | { kind: "text", text: string } | null} pending
   */
  async function openImportPage(pending) {
    if (pending) await chrome.storage.session.set({ pendingImport: pending });
    await chrome.tabs.create({ url: chrome.runtime.getURL(IMPORT_PAGE) });
    window.close();
  }

  /**
   * On Chrome's own pages (like chrome://extensions, where you'd be right after
   * reloading the extension), say so up front instead of failing on click.
   */
  async function checkCurrentPage() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      // Opening this menu lets the extension see the tab's address; Chrome's own pages never share it.
      const isProtected = !tab?.url || PROTECTED_PAGE.test(tab.url);
      $("page-note").hidden = !isProtected;
      $("pick-button").disabled = isProtected;
      // The tile says it's unavailable here, and "Import events" takes the lead instead.
      document.body.classList.toggle("pick-unavailable", isProtected);
    } catch {
      // If the tab can't be checked, the button still reports problems when clicked.
    }
  }

  async function pickOnPage() {
    showError("");
    $("pick-button").disabled = true;
    try {
      const response = await chrome.runtime.sendMessage({ type: "START_SNAP", mode: "auto" });
      if (!response?.ok) throw new Error(response?.error ?? "Couldn't start.");
      window.close();
    } catch (error) {
      showError(`${error.message} Try “Import events” instead.`);
    } finally {
      $("pick-button").disabled = !$("page-note").hidden;
    }
  }

  $("pick-button").addEventListener("click", pickOnPage);
  $("import-button").addEventListener("click", () => openImportPage(null));
  document.addEventListener("dragover", (event) => {
    if (!Array.from(event.dataTransfer?.types ?? []).includes("Files")) return;
    event.preventDefault();
    document.body.classList.add("dragging");
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  });
  document.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) document.body.classList.remove("dragging");
  });
  document.addEventListener("drop", async (event) => {
    event.preventDefault();
    document.body.classList.remove("dragging");
    const file = Array.from(event.dataTransfer?.files ?? []).find((item) => item.type.startsWith("image/"));
    if (!file) return showError("Choose a PNG or JPEG image.");
    $("import-button").disabled = true;
    try {
      await openImportPage({ kind: "image", dataUrl: await imageInput.toDataUrl(file) });
    } catch (error) {
      showError(error.message);
    } finally {
      $("import-button").disabled = false;
    }
  });

  // ---------- Recent (in memory until Chrome closes) ----------

  const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
  const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  /** @param {string} iso */
  const dayLabel = (iso) => {
    const [year, month, day] = iso.split("-").map(Number);
    return dayFormat.format(new Date(year, month - 1, day));
  };
  /** @param {string} time HH:MM */
  const timeLabel = (time) => {
    const clock = calendarState?.locale?.clock;
    const formatter =
      clock && clock !== "auto"
        ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", hour12: clock === "12" })
        : timeFormat;
    return formatter.format(new Date(`2000-01-01T${time}:00`));
  };

  async function showRecent() {
    let items = [];
    try {
      items = await recent.list();
    } catch {
      // Without session storage the list just stays hidden.
    }
    $("recent").hidden = items.length === 0;
    $("recent-list").replaceChildren(
      ...items.map((item) => {
        const [year, month, day] = item.date.split("-").map(Number);
        const date = new Date(year, month - 1, day);
        const link = document.createElement("a");
        link.href = item.link || `https://calendar.google.com/calendar/r/day/${year}/${month}/${day}`;
        link.target = "_blank";
        link.rel = "noopener";
        const badge = document.createElement("span");
        badge.className = "recent-day";
        badge.setAttribute("aria-hidden", "true");
        const monthLabel = document.createElement("small");
        monthLabel.textContent = new Intl.DateTimeFormat(undefined, { month: "short" }).format(date);
        const dayNumber = document.createElement("strong");
        dayNumber.textContent = String(day);
        badge.append(monthLabel, dayNumber);
        const text = document.createElement("span");
        text.className = "recent-text";
        const title = document.createElement("strong");
        title.textContent = item.title;
        const when = document.createElement("span");
        when.textContent = [dayLabel(item.date), item.startTime ? timeLabel(item.startTime) : "", item.location]
          .filter(Boolean)
          .join(" · ");
        text.append(title, when);
        link.append(badge, text);
        const row = document.createElement("li");
        row.append(link);
        return row;
      })
    );
  }

  /** The connected account's clock setting, for the times in Recent. */
  async function loadClock() {
    calendarState = await calendarActions.calendarStatus();
    await showRecent();
  }
  document.addEventListener("paste", async (event) => {
    const file = imageInput.imageFromClipboard(event);
    if (!file) return;
    event.preventDefault();
    try {
      await openImportPage({ kind: "image", dataUrl: await imageInput.toDataUrl(file) });
    } catch (error) {
      showError(error.message);
    }
  });
  /** Opens one of the extension's pages in a new tab and closes the popup. */
  function openPage(path) {
    chrome.tabs.create({ url: chrome.runtime.getURL(path) });
    window.close();
  }
  $("brand-home").addEventListener("click", () => openPage(HOME_PAGE));
  $("home-button").addEventListener("click", () => openPage(HOME_PAGE));
  $("dashboard-button").addEventListener("click", () => openPage(DASHBOARD_PAGE));
  $("close-button").addEventListener("click", () => window.close());

  showShortcut();
  checkCurrentPage();
  showRecent();
  loadClock().catch(() => {
    // Without the background, Recent keeps this browser's own clock.
  });
})();
