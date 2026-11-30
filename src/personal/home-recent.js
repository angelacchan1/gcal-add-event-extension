/**
 * Home (design 2a): the one input in the hero, Recently added, and Get set up.
 *
 *  - The input hands what you paste, type, or drop to the Add event page, the same way the toolbar menu does
 *    (chrome.storage.session "pendingImport"; see src/import/import.js). A PDF or .ics file opens its own tab
 *    there, since only images and text can be handed over.
 *  - Recently added is this computer's save history (RECOVERY_LIST): titles never leave the device.
 *  - Get set up checks what it can: whether the extension is pinned, the capture shortcut, whether Google
 *    Calendar is connected, and whether an event has been added yet.
 */
(function () {
  "use strict";
  const { el } = globalThis.SnapCal.dom;
  const $ = (id) => document.getElementById(id);
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const IMPORT = "../import/import.html";

  // ---------- Hero ----------
  $("home-date").textContent = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());
  $("home-paste-key").textContent = isMac ? "⌘V" : "Ctrl V";

  const form = /** @type {HTMLFormElement} */ ($("home-read-form"));
  const input = /** @type {HTMLInputElement} */ ($("home-input"));
  const status = $("home-input-status");

  async function handOver(pending, hash = "") {
    try {
      if (pending) await chrome.storage.session.set({ pendingImport: pending });
    } catch {
      // Without session storage the Add event page still opens; the person pastes there.
    }
    location.href = `${IMPORT}${hash}`;
  }
  /** @param {File} file */
  function readFile(file) {
    const name = file.name.toLowerCase();
    if (file.type.startsWith("image/")) {
      const reader = new FileReader();
      reader.onload = () => handOver({ kind: "image", dataUrl: String(reader.result) });
      reader.onerror = () => (status.textContent = "Couldn't read that image. Try another file.");
      reader.readAsDataURL(file);
      return;
    }
    if (file.type === "application/pdf" || name.endsWith(".pdf")) {
      status.textContent = "Opening Syllabus. Drop the PDF there.";
      return handOver(null, "#syllabus");
    }
    if (file.type === "text/calendar" || name.endsWith(".ics")) {
      status.textContent = "Opening Calendar file. Drop the .ics file there.";
      return handOver(null, "#ics");
    }
    status.textContent = "Drop an image, a PDF, or an .ics file.";
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) {
      status.textContent = "Paste or type the event details first, or drop a file.";
      input.focus();
      return;
    }
    handOver({ kind: "text", text });
  });
  form.addEventListener("paste", (event) => {
    const file = [...(event.clipboardData?.files ?? [])][0];
    if (file) {
      event.preventDefault();
      readFile(file);
    }
  });
  form.addEventListener("dragover", (event) => {
    event.preventDefault();
    form.classList.add("dragging");
  });
  form.addEventListener("dragleave", () => form.classList.remove("dragging"));
  form.addEventListener("drop", (event) => {
    event.preventDefault();
    form.classList.remove("dragging");
    const file = event.dataTransfer?.files?.[0];
    if (file) return readFile(file);
    const text = event.dataTransfer?.getData("text/plain");
    if (text) input.value = text;
  });
  $("home-file").addEventListener("change", () => {
    const file = /** @type {HTMLInputElement} */ ($("home-file")).files?.[0];
    if (file) readFile(file);
  });

  // ---------- Recently added ----------
  const ago = (at) => {
    const minutes = Math.round((Date.now() - at) / 60000);
    if (minutes < 60) return minutes <= 1 ? "Just now" : `${minutes}m ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    if (hours < 48) return "Yesterday";
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(at);
  };
  const when = (event) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(event.date ?? "")) return "";
    const [y, m, d] = event.date.split("-").map(Number);
    const day = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(
      new Date(y, m - 1, d)
    );
    if (event.allDay || !event.startTime) return day;
    const [h, min] = event.startTime.split(":").map(Number);
    const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(
      new Date(y, m - 1, d, h, min)
    );
    return `${day} · ${time}`;
  };
  const safe = (href) => (/^https:\/\/(www\.)?(calendar\.)?google\.com\//.test(href ?? "") ? href : "");

  /** @param {any[]} receipts */
  function drawRecent(receipts) {
    const rows = receipts
      .filter((receipt) => !receipt.undone && receipt.events?.length)
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
      .slice(0, 4);
    $("home-recent-empty").hidden = rows.length > 0;
    $("home-recent-list").replaceChildren(
      ...rows.map((receipt) => {
        const event = receipt.events[0];
        const more = receipt.events.length - 1;
        const title = `${event.title || "Calendar event"}${more > 0 ? ` · ${receipt.events.length} events` : ""}`;
        const meta = [when(event), event.location].filter(Boolean).join(" · ");
        const href = safe(receipt.mode === "saved" ? receipt.created?.[0]?.htmlLink : receipt.link);
        const category = event.category || event.suggestedCategory || "other";
        return el("li", {}, [
          el("span", { className: "sh-dot", style: { "--dot": `var(--cat-${category}, var(--sh-accent))` } }),
          el("span", { className: "recent-main" }, [
            el("span", { className: "recent-title" }, [title]),
            meta && el("span", { className: "recent-meta" }, [meta]),
          ]),
          el("span", { className: "recent-source" }, [receipt.mode === "saved" ? "Saved" : "Opened in Calendar"]),
          el("span", { className: "recent-ago" }, [receipt.at ? ago(receipt.at) : ""]),
          href
            ? el("a", { className: "sh-link", href, target: "_blank", rel: "noopener" }, [
                "Open ",
                el("span", { "aria-hidden": "true" }, ["↗"]),
                el("span", { className: "visually-hidden" }, [` ${event.title || "event"} in Google Calendar`]),
              ])
            : el("span"),
        ]);
      })
    );
    return rows.length > 0;
  }

  // ---------- Get set up ----------
  /** @type {Record<string, boolean>} */
  const done = { pin: false, shortcut: false, calendar: false, practice: false };
  function drawSetup() {
    const steps = Object.keys(done);
    const count = steps.filter((step) => done[step]).length;
    $("setup-progress-label").textContent = `${count} of ${steps.length}`;
    $("setup-progress").style.width = `${(count / steps.length) * 100}%`;
    for (const step of steps) {
      const row = document.querySelector(`.setup-list [data-step="${step}"]`);
      row?.classList.toggle("done", done[step]);
      const cta = row?.querySelector("a.setup-cta");
      if (cta && step === "calendar") /** @type {HTMLElement} */ (cta).hidden = done.calendar;
    }
  }
  drawSetup();

  chrome.action
    ?.getUserSettings?.()
    .then((settings) => {
      done.pin = Boolean(settings?.isOnToolbar);
      drawSetup();
    })
    .catch(() => {});
  chrome.commands
    ?.getAll?.()
    .then((commands) => {
      done.shortcut = Boolean(commands.find((command) => command.name === "start-snap")?.shortcut);
      drawSetup();
    })
    .catch(() => {});
  chrome.runtime
    .sendMessage({ type: "CALENDAR_ACCOUNT" })
    .then((account) => {
      done.calendar = Boolean(account?.connected);
      drawSetup();
    })
    .catch(() => {});
  chrome.runtime
    .sendMessage({ type: "RECOVERY_LIST" })
    .then((state) => {
      done.practice = drawRecent(state?.ok === false ? [] : (state?.receipts ?? []));
      drawSetup();
    })
    .catch(() => drawRecent([]));
})();
