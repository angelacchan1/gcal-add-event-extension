/**
 * Your dashboard's extras, from the account records personal.js loads (it announces them
 * with an "accountrecords" event):
 *  - Semester Wrapped: full-screen, swipeable cards about this term, saved as an image made
 *    on this computer (nothing is uploaded)
 *  - the year heatmap on the Activity tab
 *  - trend lines inside the stat cards
 */
(function () {
  "use strict";

  const { dom, charts, wrapped, heatmap, categories } = globalThis.SnapCal;
  const { el } = dom;
  /** @type {(id: string) => any} */
  const $ = (id) => document.getElementById(id);
  const tooltip = charts.createTooltip($("tooltip"));
  const reducedMotion = () =>
    matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.classList.contains("motion-reduced");
  const COUNT_UP_MS = 900;
  const IMAGE_WIDTH = 1080;
  const IMAGE_HEIGHT = 1350;

  /** @type {EventRecord[]} */
  let records = [];

  /** @param {string} day YYYY-MM-DD → "Sep 14" */
  const shortDay = (day) => {
    const [year, month, date] = day.split("-").map(Number);
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(
      new Date(year, month - 1, date)
    );
  };
  const longDay = (day) => {
    const [year, month, date] = day.split("-").map(Number);
    return new Intl.DateTimeFormat(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(new Date(year, month - 1, date));
  };
  /** @param {Date} date */
  const isoDay = (date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const plural = (count, word) => `${count} ${count === 1 ? word : `${word}s`}`;

  // ---------- Heatmap and trend lines ----------

  function renderHeatmap() {
    const slot = $("year-heatmap");
    if (!slot) return;
    const grid = heatmap.yearGrid(records);
    charts.renderHeatmap(slot, grid, { tooltip, unit: ["event", "events"], formatDay: longDay });
    $("year-summary").textContent =
      `${plural(grid.total, "event")} on ${plural(grid.activeDays, "day")} in the last year`;
  }

  /** Counts per week (Monday first) for the last `weeks` weeks, oldest first. */
  function weeklyCounts(weeks, now = new Date()) {
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    return Array.from({ length: weeks }, (_, index) => {
      const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - (weeks - 1 - index) * 7);
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
      return records.filter((record) => record.addedOn >= isoDay(start) && record.addedOn < isoDay(end)).length;
    });
  }

  /** Events per day for the next `days` days, by their own date. */
  function upcomingCounts(days, now = new Date()) {
    return Array.from({ length: days }, (_, index) => {
      const day = isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + index));
      return records.filter((record) => record.eventDate === day).length;
    });
  }

  /** @param {string} id the stat's number element */
  function addSpark(id, values, color) {
    const card = $(id)?.closest("div");
    if (!card) return;
    card.querySelector(".metric-spark")?.remove();
    const line = charts.sparkline(values, color);
    line.setAttribute("class", "sparkline metric-spark");
    line.setAttribute("aria-hidden", "true");
    card.append(line);
  }

  function renderSparks() {
    addSpark("week-count", weeklyCounts(12), "#4285f4");
    addSpark("upcoming-count", upcomingCounts(14), "#34a853");
  }

  // ---------- Semester Wrapped ----------

  /**
   * @typedef {{ tone: string, kicker: string, big: string, small: string, count?: number, swatch?: string, summary?: boolean }} Slide
   */

  /**
   * Bold slides, each in one of the Google colors.
   * @param {ReturnType<typeof wrapped.computeWrapped>} recap
   * @returns {Slide[]}
   */
  function slidesFor(recap) {
    if (recap.total === 0) {
      return [
        {
          tone: "blue",
          kicker: recap.term,
          big: "Nothing to wrap yet.",
          small: "Add a few events this term, and your recap fills itself in.",
        },
      ];
    }
    /** @type {Slide[]} */
    const slides = [
      { tone: "blue", kicker: recap.term, big: "Your semester, wrapped.", small: "Swipe, or use the arrow keys." },
      { tone: "ink", kicker: "You added", count: recap.total, big: "", small: "events to Google Calendar." },
    ];
    if (recap.busiestWeek) {
      slides.push({
        tone: "red",
        kicker: "Your busiest week started",
        big: shortDay(recap.busiestWeek.start),
        small: `${plural(recap.busiestWeek.count, "event")} that week. You handled it.`,
      });
    }
    if (recap.topCategory) {
      slides.push({
        tone: "green",
        kicker: "Most of your plans were",
        big: recap.topCategory.label,
        small: `${recap.topCategory.share}% of everything you added.`,
        swatch: `var(--cat-${categories.isValidCategory(recap.topCategory.id) ? recap.topCategory.id : "other"})`,
      });
    }
    if (recap.favoriteMethod) {
      slides.push({
        tone: "yellow",
        kicker: "Your go-to move",
        big: recap.favoriteMethod.label,
        small: `${recap.favoriteMethod.share}% of your events started this way.`,
      });
    }
    slides.push({
      tone: "paper",
      kicker: "Your rhythm",
      count: recap.bestStreak,
      big: "",
      small: `${recap.bestStreak === 1 ? "day" : "days"} in a row, your longest streak.${
        recap.busiestWeekday ? ` ${recap.busiestWeekday.label}s were your busiest.` : ""
      }`,
    });
    slides.push({ tone: "ink", kicker: recap.term, summary: true, big: "That's a wrap.", small: "" });
    return slides;
  }

  /** Counts a number up from 0, unless motion is reduced. */
  function countUp(node, target) {
    if (reducedMotion()) {
      node.textContent = String(target);
      return;
    }
    const started = performance.now();
    const step = (time) => {
      const progress = Math.min(1, (time - started) / COUNT_UP_MS);
      node.textContent = String(Math.round(target * (1 - (1 - progress) ** 3)));
      if (progress < 1) requestAnimationFrame(step);
    };
    node.textContent = "0";
    requestAnimationFrame(step);
  }

  /** @param {ReturnType<typeof wrapped.computeWrapped>} recap */
  function summaryGrid(recap) {
    const item = (label, value) =>
      el("div", { className: "wrapped-stat" }, [el("strong", {}, [value]), el("span", {}, [label])]);
    return el("div", { className: "wrapped-summary" }, [
      item("events added", String(recap.total)),
      item("busiest week", recap.busiestWeek ? shortDay(recap.busiestWeek.start) : "—"),
      item("top category", recap.topCategory?.label ?? "—"),
      item("go-to move", recap.favoriteMethod?.label ?? "—"),
      item("longest streak", plural(recap.bestStreak, "day")),
      item("busiest day", recap.busiestWeekday?.label ?? "—"),
    ]);
  }

  /**
   * Draws the recap as a 1080×1350 image (for stories and posts), on this computer.
   * @param {ReturnType<typeof wrapped.computeWrapped>} recap
   * @returns {Promise<Blob>}
   */
  async function drawImage(recap) {
    const family = getComputedStyle(document.body).fontFamily;
    await Promise.all([document.fonts.load(`800 100px ${family}`), document.fonts.load(`500 40px ${family}`)]).catch(
      () => {}
    );
    const canvas = document.createElement("canvas");
    canvas.width = IMAGE_WIDTH;
    canvas.height = IMAGE_HEIGHT;
    const context = canvas.getContext("2d");
    context.fillStyle = "#0b0c0f";
    context.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
    // Soft color glows, one per Google color.
    /** @type {Array<[number, number, string]>} */
    const glows = [
      [180, 160, "#4285f4"],
      [960, 320, "#ea4335"],
      [860, 1180, "#fbbc04"],
      [120, 1150, "#34a853"],
    ];
    for (const [x, y, color] of glows) {
      const glow = context.createRadialGradient(x, y, 0, x, y, 520);
      glow.addColorStop(0, `${color}66`);
      glow.addColorStop(1, `${color}00`);
      context.fillStyle = glow;
      context.fillRect(0, 0, IMAGE_WIDTH, IMAGE_HEIGHT);
    }
    context.fillStyle = "#ffffff";
    context.font = `600 38px ${family}`;
    context.fillText(recap.term.toUpperCase(), 90, 150);
    context.font = `800 112px ${family}`;
    context.fillText("Wrapped.", 84, 270);
    const stats = [
      ["Events added", String(recap.total)],
      ["Busiest week", recap.busiestWeek ? shortDay(recap.busiestWeek.start) : "—"],
      ["Top category", recap.topCategory?.label ?? "—"],
      ["Go-to move", recap.favoriteMethod?.label ?? "—"],
      ["Longest streak", plural(recap.bestStreak, "day")],
      ["Busiest day", recap.busiestWeekday?.label ?? "—"],
    ];
    stats.forEach(([label, value], index) => {
      const x = index % 2 === 0 ? 90 : 570;
      const y = 430 + Math.floor(index / 2) * 260;
      context.fillStyle = "rgba(255,255,255,0.62)";
      context.font = `500 34px ${family}`;
      context.fillText(label, x, y);
      context.fillStyle = "#ffffff";
      // Shrink long values to fit their column instead of squeezing the letters.
      let size = 84;
      context.font = `800 ${size}px ${family}`;
      while (size > 40 && context.measureText(value).width > 440) {
        size -= 4;
        context.font = `800 ${size}px ${family}`;
      }
      context.fillText(value, x, y + 96);
    });
    context.fillStyle = "rgba(255,255,255,0.7)";
    context.font = `600 32px ${family}`;
    context.fillText("GCal Add Event", 90, IMAGE_HEIGHT - 90);
    ["#4285f4", "#ea4335", "#fbbc04", "#34a853"].forEach((color, index) => {
      context.fillStyle = color;
      context.beginPath();
      context.arc(IMAGE_WIDTH - 210 + index * 40, IMAGE_HEIGHT - 101, 11, 0, Math.PI * 2);
      context.fill();
    });
    return new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Couldn't make the image."))), "image/png")
    );
  }

  /** @param {Blob} blob @param {string} name */
  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = el("a", { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function openWrapped() {
    const recap = wrapped.computeWrapped(records);
    const slides = slidesFor(recap);
    const track = el("div", { className: "wrapped-track" });
    const progress = el("div", { className: "wrapped-progress", "aria-hidden": "true" });
    const status = el("p", { className: "wrapped-status", role: "status" });
    const previous = el("button", { type: "button", className: "wrapped-arrow", "aria-label": "Previous" }, ["←"]);
    const next = el("button", { type: "button", className: "wrapped-arrow", "aria-label": "Next" }, ["→"]);
    const save = el("button", { type: "button", className: "wrapped-save" }, ["Save image"]);
    const close = el("button", { type: "button", className: "wrapped-close", "aria-label": "Close" }, ["✕"]);
    const dialog = /** @type {HTMLDialogElement} */ (
      el("dialog", { className: "wrapped", "aria-label": `${recap.term} wrapped` }, [
        progress,
        close,
        track,
        el("div", { className: "wrapped-nav" }, [previous, status, save, next]),
      ])
    );

    const slideNodes = slides.map((slide, index) => {
      const number = slide.count === undefined ? null : el("p", { className: "wrapped-count" }, ["0"]);
      const node = el(
        "section",
        {
          className: `wrapped-slide tone-${slide.tone}`,
          "aria-roledescription": "slide",
          "aria-label": `${index + 1} of ${slides.length}`,
        },
        [
          el("p", { className: "wrapped-kicker" }, [slide.kicker]),
          number,
          slide.big ? el("h2", { className: "wrapped-big" }, [slide.big]) : null,
          slide.swatch ? el("span", { className: "wrapped-swatch", style: { background: slide.swatch } }) : null,
          slide.summary ? summaryGrid(recap) : null,
          slide.small ? el("p", { className: "wrapped-small" }, [slide.small]) : null,
        ]
      );
      return { node, number, target: slide.count ?? 0 };
    });
    track.append(...slideNodes.map((slide) => slide.node));
    progress.append(...slides.map(() => el("span", {}, [el("i")])));
    document.body.append(dialog);

    let index = -1;
    function show(nextIndex, { scroll = true } = {}) {
      if (nextIndex === index || nextIndex < 0 || nextIndex >= slides.length) return;
      index = nextIndex;
      slideNodes.forEach((slide, position) => slide.node.classList.toggle("active", position === index));
      [...progress.children].forEach((bar, position) => {
        bar.classList.toggle("done", position < index);
        bar.classList.toggle("current", position === index);
      });
      const current = slideNodes[index];
      if (current.number) countUp(current.number, current.target);
      previous.disabled = index === 0;
      next.disabled = index === slides.length - 1;
      save.hidden = index !== slides.length - 1 || recap.total === 0;
      status.textContent = `${index + 1} / ${slides.length}`;
      if (scroll) track.scrollTo({ left: index * track.clientWidth, behavior: reducedMotion() ? "instant" : "smooth" });
    }

    let scrollTimer = 0;
    track.addEventListener("scroll", () => {
      clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(
        () => show(Math.round(track.scrollLeft / track.clientWidth), { scroll: false }),
        80
      );
    });
    previous.addEventListener("click", () => show(index - 1));
    next.addEventListener("click", () => show(index + 1));
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "ArrowRight") show(index + 1);
      if (event.key === "ArrowLeft") show(index - 1);
    });
    close.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => dialog.remove());
    save.addEventListener("click", async () => {
      save.disabled = true;
      try {
        download(await drawImage(recap), `${recap.term.toLowerCase().replace(/\s+/g, "-")}-wrapped.png`);
        status.textContent = "Saved to your downloads.";
      } catch (error) {
        status.textContent = error.message;
      } finally {
        save.disabled = false;
      }
    });

    dialog.showModal();
    show(0, { scroll: false });
    next.focus();
  }

  // ---------- Wiring ----------

  document.addEventListener("accountrecords", (event) => {
    records = /** @type {CustomEvent} */ (event).detail ?? [];
    renderHeatmap();
    renderSparks();
  });
  $("wrapped-button")?.addEventListener("click", openWrapped);
  window.addEventListener("scroll", tooltip.hide, { passive: true });

  globalThis.SnapCal.recap = { openWrapped, drawImage, slidesFor };
})();
