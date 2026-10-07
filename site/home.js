/**
 * Homepage motion and the live playground.
 *  - The pinned story: scroll position → phase values (highlight, card, flight, landing) as CSS variables.
 *  - Frosted nav after scrolling, a glass download dock between the story and the download section.
 *  - Sections rise in as they scroll into view; bento tiles play their animation then, and again on hover/focus.
 *  - The playground runs the extension's own parser (assets/parser, a copy of src/lib) on whatever you type.
 * With reduced motion, nothing moves: home.css shows every section finished.
 */
(function () {
  "use strict";

  const root = document.documentElement;
  const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (motion) root.classList.add("motion");

  const clamp01 = (value) => Math.min(1, Math.max(0, value));
  /** Progress through one stretch of the scroll, 0 → 1. */
  const stretch = (progress, from, to) => clamp01((progress - from) / (to - from));
  const easeOut = (t) => 1 - (1 - t) ** 3;
  const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
  /** Overshoots a little, then settles (a spring for things landing). */
  const backOut = (t) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;

  // ---------- The pinned story ----------

  const story = document.querySelector(".story");
  const stage = story.querySelector(".stage");

  function updateStory() {
    const scrollable = story.offsetHeight - stage.offsetHeight;
    const progress = scrollable > 0 ? clamp01(-story.getBoundingClientRect().top / scrollable) : 1;
    const phases = {
      "--p-hl": easeInOut(stretch(progress, 0.06, 0.28)),
      "--p-card": easeOut(stretch(progress, 0.26, 0.5)),
      "--p-fly": easeInOut(stretch(progress, 0.56, 0.78)),
      "--p-land": backOut(stretch(progress, 0.76, 0.9)),
    };
    for (const [name, value] of Object.entries(phases)) story.style.setProperty(name, value.toFixed(4));
    stage.dataset.step = progress < 0.03 ? "0" : progress < 0.3 ? "1" : progress < 0.62 ? "2" : "3";
  }

  // ---------- Nav and dock ----------

  const nav = document.getElementById("nav");
  const spec = document.querySelector(".spec");
  const dock = document.getElementById("dock");
  const getSection = document.getElementById("get");

  function updateChrome() {
    nav.classList.toggle("scrolled", scrollY > 8);
    const specRect = spec.getBoundingClientRect();
    nav.classList.toggle("on-dark", specRect.top <= nav.offsetHeight && specRect.bottom >= nav.offsetHeight);
    const pastStory = story.getBoundingClientRect().bottom < innerHeight * 0.6;
    const beforeGet = getSection.getBoundingClientRect().top > innerHeight * 0.85;
    const show = pastStory && beforeGet;
    dock.classList.toggle("show", show);
    dock.setAttribute("aria-hidden", String(!show));
    dock.querySelector("a").tabIndex = show ? 0 : -1;
  }

  let frame = 0;
  function onScroll() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (motion) updateStory();
      updateChrome();
    });
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  if (motion) updateStory();
  else stage.dataset.step = "3";
  updateChrome();

  // ---------- Bento tiles ----------

  /** Restarts a tile's animation (removing and re-adding the class, with a reflow in between). */
  function play(tile) {
    tile.classList.remove("is-playing");
    void tile.offsetWidth;
    tile.classList.add("is-playing");
    const number = tile.querySelector("[data-count]");
    if (number) countUp(number, Number(number.dataset.count), 1200);
  }

  document.querySelectorAll(".ocr-text span").forEach((span, index) => span.style.setProperty("--i", String(index)));

  // A QR-looking pattern: three corner squares (dark ring, light ring, dark center), then a fixed scatter of dots.
  const qr = document.querySelector(".qr-art");
  const SIZE = 11;
  const FINDER = 5;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const corners = [
    [0, 0],
    [0, SIZE - FINDER],
    [SIZE - FINDER, 0],
  ];
  for (let index = 0; index < SIZE * SIZE; index += 1) {
    const row = Math.floor(index / SIZE);
    const column = index % SIZE;
    const corner = corners.find(
      ([top, left]) => row >= top && row < top + FINDER && column >= left && column < left + FINDER
    );
    // Distance from the corner square's center: 2 is its edge, 1 the light ring, 0 the center.
    const dark = corner
      ? Math.max(Math.abs(row - corner[0] - 2), Math.abs(column - corner[1] - 2)) !== 1
      : random() > 0.52;
    const cell = document.createElement("span");
    if (!dark) cell.className = "off";
    cell.style.setProperty("--i", String(index));
    qr.append(cell);
  }

  const tiles = document.querySelectorAll(".tile");
  if (motion) {
    tiles.forEach((tile) => {
      tile.addEventListener("mouseenter", () => play(tile));
      tile.addEventListener("focus", () => play(tile));
    });
  }

  // ---------- Count-ups ----------

  function countUp(node, target, duration) {
    if (!motion) {
      node.textContent = String(target);
      return;
    }
    const started = performance.now();
    const step = (time) => {
      const progress = clamp01((time - started) / duration);
      node.textContent = String(Math.round(target * easeOut(progress)));
      if (progress < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---------- Reveal on scroll ----------

  if (motion && "IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const node = /** @type {HTMLElement} */ (entry.target);
          node.classList.add("in");
          if (node.classList.contains("tile")) setTimeout(() => play(node), 250);
          node
            .querySelectorAll(".spec-number [data-count]")
            .forEach((number) => countUp(number, Number(/** @type {HTMLElement} */ (number).dataset.count), 1400));
          observer.unobserve(node);
        }
      },
      { threshold: 0.18, rootMargin: "0px 0px -6% 0px" }
    );
    document.querySelectorAll(".reveal").forEach((node) => observer.observe(node));
  } else {
    document.querySelectorAll(".wrapped-number[data-count]").forEach((node) => {
      node.textContent = /** @type {HTMLElement} */ (node).dataset.count;
    });
  }

  // ---------- Playground ----------

  const { eventParser, calendarUrl, categories, recurrence } = globalThis.SnapCal;
  const input = /** @type {HTMLTextAreaElement} */ (document.getElementById("play-text"));
  const fields = document.getElementById("play-fields");
  const openLink = /** @type {HTMLAnchorElement} */ (document.getElementById("play-open"));
  const dayFormat = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" });
  const timeFormat = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
  /** @param {string} iso */
  const parseDay = (iso) => {
    const [year, month, day] = iso.split("-").map(Number);
    return new Date(year, month - 1, day);
  };
  const clock = (time) => timeFormat.format(new Date(`2000-01-01T${time}:00`));
  let shown = new Map();

  /** @param {any} draft */
  function whenOf(draft) {
    if (!draft.date) return "";
    const day = dayFormat.format(parseDay(draft.date));
    if (draft.allDay || !draft.startTime) {
      return draft.endDate && draft.endDate !== draft.date
        ? `${day} – ${dayFormat.format(parseDay(draft.endDate))}`
        : `${day} · All day`;
    }
    const sameDay = !draft.endDate || draft.endDate === draft.date;
    return sameDay
      ? `${day} · ${clock(draft.startTime)} – ${clock(draft.endTime)}`
      : `${day}, ${clock(draft.startTime)} – ${dayFormat.format(parseDay(draft.endDate))}, ${clock(draft.endTime)}`;
  }

  function renderPlayground() {
    const text = input.value.trim();
    const draft = text ? eventParser.parseEvent(text) : null;
    const rows = draft
      ? [
          ["title", "Title", draft.title || "(No title)"],
          [draft.date ? "when" : "when missing", "When", whenOf(draft) || "Pick a day"],
          ["repeat", "Repeats", draft.repeat ? recurrence.describeRecurrence(draft.repeat, draft.date) : ""],
          ["where", "Where", draft.location],
          ["zone", "Time zone", draft.timeZone],
          ["category", "Category", categories.categoryLabel(categories.suggestCategory(draft))],
        ].filter(([, , value]) => value)
      : [];
    const next = new Map(rows.map(([kind, , value]) => [kind, value]));
    let fresh = 0;
    fields.replaceChildren(
      ...rows.map(([kind, label, value]) => {
        const row = document.createElement("dl");
        row.className = `play-field ${kind}`;
        if (shown.get(kind) !== value) {
          row.classList.add("fresh");
          row.style.setProperty("--i", String(fresh++));
        }
        const term = document.createElement("dt");
        term.textContent = label;
        const detail = document.createElement("dd");
        detail.textContent = value;
        row.append(term, detail);
        return row;
      })
    );
    shown = next;
    openLink.hidden = !draft;
    if (draft) openLink.href = calendarUrl.buildCalendarUrl(draft);
  }

  let typing = 0;
  input.addEventListener("input", () => {
    clearTimeout(typing);
    typing = window.setTimeout(renderPlayground, 140);
  });
  document.querySelectorAll(".play-examples button").forEach((button) =>
    button.addEventListener("click", () => {
      input.value = button.textContent;
      renderPlayground();
      input.focus();
    })
  );
  renderPlayground();
})();
