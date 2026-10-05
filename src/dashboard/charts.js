/**
 * Small dependency-free chart components for the dashboard, built from HTML
 * so they're responsive, keyboard-focusable, and readable by screen readers.
 * (Extension pages can't load chart libraries from a CDN under Manifest V3.)
 */
(function (global) {
  "use strict";

  const { el } = global.SnapCal.dom;
  const GRIDLINE_COUNT = 4;

  /**
   * Picks a round axis maximum (1, 2, 5 × 10ⁿ steps) with whole-number ticks.
   * @param {number} maxValue
   * @returns {{ max: number, step: number }}
   */
  function niceScale(maxValue) {
    const rawStep = Math.max(1, maxValue / GRIDLINE_COUNT);
    const magnitude = 10 ** Math.floor(Math.log10(rawStep));
    const step = [1, 2, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= rawStep);
    return { max: step * GRIDLINE_COUNT, step };
  }

  /** Shared hover/focus tooltip. */
  function createTooltip(element) {
    return {
      /**
       * @param {HTMLElement} target
       * @param {string} title
       * @param {string} body
       */
      show(target, title, body) {
        element.replaceChildren(el("strong", {}, [title]), body);
        const rect = target.getBoundingClientRect();
        element.style.left = `${rect.left + rect.width / 2}px`;
        element.style.top = `${rect.top}px`;
        element.hidden = false;
      },
      hide() {
        element.hidden = true;
      },
    };
  }

  /**
   * @param {HTMLElement} target
   * @param {ReturnType<typeof createTooltip>} tooltip
   * @param {string} title
   * @param {string} body
   */
  function attachTooltip(target, tooltip, title, body) {
    const show = () => tooltip.show(target, title, body);
    target.addEventListener("mouseenter", show);
    target.addEventListener("focus", show);
    target.addEventListener("mouseleave", tooltip.hide);
    target.addEventListener("blur", tooltip.hide);
  }

  /** "1 event", "3 events" */
  const describeCount = (value, unit) => `${value} ${value === 1 ? unit[0] : unit[1]}`;

  /**
   * Single-series column chart with gridlines and per-bar tooltips. Points
   * marked `highlight` are drawn in the accent (the busiest day, say).
   *
   * @param {HTMLElement} container
   * @param {{ label: string, value: number, title: string, axisLabel?: string, highlight?: boolean }[]} points
   * @param {{ tooltip: ReturnType<typeof createTooltip>, unit: [string, string] }} options
   *        unit: singular and plural, e.g. ["event", "events"]
   */
  function renderColumnChart(container, points, { tooltip, unit }) {
    const { max, step } = niceScale(Math.max(...points.map((point) => point.value), 0));

    const ticks = Array.from({ length: GRIDLINE_COUNT + 1 }, (_, index) => index * step);
    const yAxis = el(
      "div",
      { className: "y-axis", "aria-hidden": "true" },
      ticks.map((tick) => el("span", { style: { bottom: `${(tick / max) * 100}%` } }, [String(tick)]))
    );
    const gridlines = ticks
      .slice(1)
      .map((tick) => el("div", { className: "gridline", style: { bottom: `${(tick / max) * 100}%` } }));

    const bars = el(
      "div",
      { className: "bars" },
      points.map((point) => {
        const slot = el(
          "button",
          {
            type: "button",
            className: "bar-slot",
            "aria-label": `${point.title}: ${describeCount(point.value, unit)}`,
          },
          [
            el("div", {
              className: `bar${point.highlight ? " peak" : ""}`,
              style: { height: `${(point.value / max) * 100}%` },
            }),
          ]
        );
        attachTooltip(slot, tooltip, point.title, describeCount(point.value, unit));
        return slot;
      })
    );

    container.replaceChildren(
      el("div", { className: "columns" }, [yAxis, el("div", { className: "plot" }, [...gridlines, bars])]),
      el(
        "div",
        { className: "x-axis", "aria-hidden": "true" },
        points.map((point) => el("span", {}, [point.axisLabel ?? point.label]))
      )
    );
  }

  /**
   * Month-style calendar of when events happen. Each day is a button; the
   * shade shows how many events fall on it, and clicking one selects it.
   *
   * @param {HTMLElement} container
   * @param {{ weeks: Array<Array<{ day: string, count: number, isToday: boolean, inRange: boolean }>>, max: number }} calendar
   * @param {{
   *   tooltip: ReturnType<typeof createTooltip>,
   *   selectedDay: string|null,
   *   onSelect: (day: string) => void,
   *   formatDay: (day: string) => { number: string, month: string, full: string },
   *   weekdayLabels: string[],
   * }} options
   */
  function renderCalendar(container, calendar, { tooltip, selectedDay, onSelect, formatDay, weekdayLabels }) {
    const head = el(
      "div",
      { className: "cal-head", "aria-hidden": "true" },
      weekdayLabels.map((label) => el("span", {}, [label]))
    );
    let previousMonth = "";
    const cells = calendar.weeks.flat().map((cell, index) => {
      const { number, month, full } = formatDay(cell.day);
      // Name the month on the first cell and wherever a new month starts.
      const showMonth = index === 0 || month !== previousMonth;
      previousMonth = month;
      const heat = calendar.max > 0 ? cell.count / calendar.max : 0;
      const classes = ["cal-day"];
      if (cell.count > 0) classes.push("has-events");
      if (cell.isToday) classes.push("today");
      if (!cell.inRange) classes.push("before-range");
      if (cell.day === selectedDay) classes.push("selected");
      const button = el(
        "button",
        {
          type: "button",
          className: classes.join(" "),
          style: { "--heat": heat.toFixed(3) },
          "aria-pressed": String(cell.day === selectedDay),
          "aria-label": `${full}${cell.isToday ? " (today)" : ""}: ${describeCount(cell.count, ["event", "events"])}`,
        },
        [
          el("span", { className: "cal-date" }, [showMonth ? `${month} ${number}` : number]),
          cell.count > 0 ? el("span", { className: "cal-count" }, [String(cell.count)]) : null,
          cell.isToday ? el("span", { className: "cal-today" }, ["Today"]) : null,
        ]
      );
      button.addEventListener("click", () => onSelect(cell.day));
      attachTooltip(button, tooltip, full, describeCount(cell.count, ["event", "events"]));
      return button;
    });
    container.replaceChildren(head, el("div", { className: "cal-grid" }, cells));
  }

  /**
   * Part-to-whole bar for categories, with a row per category. Rows are
   * buttons: choosing one filters the dashboard to that category.
   *
   * @param {HTMLElement} container
   * @param {{ id: string, label: string, value: number, color: string }[]} rows
   * @param {{ selected: string, onSelect: (id: string) => void }} options
   */
  function renderProportion(container, rows, { selected, onSelect }) {
    const total = rows.reduce((sum, row) => sum + row.value, 0);
    const percent = (value) => (total === 0 ? 0 : Math.round((value / total) * 100));

    const bar = el(
      "div",
      {
        className: "proportion",
        role: "img",
        "aria-label": rows.map((row) => `${row.label} ${percent(row.value)}%`).join(", "),
      },
      rows
        .filter((row) => row.value > 0)
        .map((row) =>
          el("div", {
            className: `proportion-part${selected === row.id ? " selected" : ""}`,
            "data-id": row.id,
            style: { flex: String(row.value), background: row.color },
          })
        )
    );

    const list = el(
      "div",
      { className: "proportion-rows" },
      rows.map((row) => {
        const button = el(
          "button",
          {
            type: "button",
            className: `proportion-row${selected === row.id ? " selected" : ""}`,
            "aria-pressed": String(selected === row.id),
            "aria-label": `${row.label}: ${describeCount(row.value, ["event", "events"])}, ${percent(row.value)}%. ${
              selected === row.id ? "Showing only this category; choose again to show all." : "Show only this category."
            }`,
          },
          [
            el("span", { className: "proportion-name" }, [
              el("span", { className: "dot", style: { background: row.color } }),
              row.label,
            ]),
            el("span", { className: "proportion-count" }, [String(row.value)]),
            el("span", { className: "proportion-percent" }, [`${percent(row.value)}%`]),
          ]
        );
        button.addEventListener("click", () => onSelect(row.id));
        // Hovering a row lights up its part of the bar.
        const part = () => bar.querySelector(`[data-id="${row.id}"]`);
        button.addEventListener("mouseenter", () => {
          bar.classList.add("focusing");
          part()?.classList.add("lit");
        });
        button.addEventListener("mouseleave", () => {
          bar.classList.remove("focusing");
          part()?.classList.remove("lit");
        });
        return button;
      })
    );

    container.replaceChildren(bar, list);
  }

  /**
   * Part-to-whole meter for two or three parts, with large labeled figures.
   *
   * @param {HTMLElement} container
   * @param {{ label: string, value: number, color: string }[]} parts
   */
  function renderSplit(container, parts) {
    const total = parts.reduce((sum, part) => sum + part.value, 0);
    const percent = (value) => (total === 0 ? 0 : Math.round((value / total) * 100));

    container.replaceChildren(
      el(
        "div",
        {
          className: "split",
          role: "img",
          "aria-label": parts.map((part) => `${part.label} ${percent(part.value)}%`).join(", "),
        },
        parts
          .filter((part) => part.value > 0)
          .map((part) =>
            el("div", { className: "split-part", style: { flex: String(part.value), background: part.color } })
          )
      ),
      el(
        "div",
        { className: "split-legend" },
        parts.map((part) =>
          el("div", { className: "split-item" }, [
            el("p", { className: "split-value" }, [`${percent(part.value)}`, el("span", {}, ["%"])]),
            el("p", { className: "kpi-label" }, [
              el("span", { className: "dot", style: { background: part.color } }),
              part.label,
            ]),
            el("p", { className: "split-count" }, [describeCount(part.value, ["event", "events"])]),
          ])
        )
      )
    );
  }

  (global.SnapCal ??= {}).charts = {
    createTooltip,
    renderColumnChart,
    renderCalendar,
    renderProportion,
    renderSplit,
    niceScale,
  };
})(globalThis);
