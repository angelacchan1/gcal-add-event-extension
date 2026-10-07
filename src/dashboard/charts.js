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

  const SVG_NS = "http://www.w3.org/2000/svg";

  /**
   * Creates an SVG element (dom.el makes HTML elements only).
   * @param {string} tag
   * @param {Record<string, string|number>} [attributes]
   * @param {Element[]} [children]
   */
  function svgEl(tag, attributes = {}, children = []) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
    node.append(...children);
    return node;
  }

  /**
   * Donut chart for parts of a whole. Hovering or focusing a slice shows it in
   * the middle; choosing one (click, Enter, or Space) calls onSelect.
   *
   * @param {HTMLElement} container
   * @param {{ id: string, label: string, value: number, color: string }[]} slices
   * @param {{ selected: string, onSelect: (id: string) => void, unit: [string, string], totalLabel: string }} options
   */
  function renderDonut(container, slices, { selected, onSelect, unit, totalLabel }) {
    const RADIUS = 76;
    const STROKE = 26;
    const GAP = 4; // surface gap between slices, in the circle's length
    const circumference = 2 * Math.PI * RADIUS;
    const total = slices.reduce((sum, slice) => sum + slice.value, 0);
    const percent = (value) => (total === 0 ? 0 : Math.round((value / total) * 100));

    const centerValue = el("p", { className: "donut-value" });
    const centerLabel = el("p", { className: "donut-label" });
    const showCenter = (slice) => {
      centerValue.textContent = String(slice ? slice.value : total);
      centerLabel.textContent = slice ? `${slice.label} · ${percent(slice.value)}%` : totalLabel;
    };

    const visible = slices.filter((slice) => slice.value > 0);
    let offset = 0;
    const arcs = visible.map((slice) => {
      const length = (slice.value / total) * circumference;
      const arc = svgEl("circle", {
        class: `donut-slice${selected === slice.id ? " selected" : ""}`,
        cx: 100,
        cy: 100,
        r: RADIUS,
        fill: "none",
        stroke: slice.color,
        "stroke-width": STROKE,
        "stroke-dasharray": `${Math.max(0.5, length - (visible.length > 1 ? GAP : 0))} ${circumference}`,
        "stroke-dashoffset": -offset,
        tabindex: 0,
        role: "button",
        "aria-pressed": String(selected === slice.id),
        "aria-label": `${slice.label}: ${describeCount(slice.value, unit)}, ${percent(slice.value)}%`,
      });
      offset += length;
      arc.addEventListener("mouseenter", () => showCenter(slice));
      arc.addEventListener("focus", () => showCenter(slice));
      arc.addEventListener("mouseleave", () => showCenter(null));
      arc.addEventListener("blur", () => showCenter(null));
      arc.addEventListener("click", () => onSelect(slice.id));
      arc.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onSelect(slice.id);
      });
      return arc;
    });

    const chart = svgEl("svg", { viewBox: "0 0 200 200", class: "donut-svg", "aria-hidden": "false" }, [
      svgEl("circle", { class: "donut-track", cx: 100, cy: 100, r: RADIUS, fill: "none", "stroke-width": STROKE }),
      // Start at 12 o'clock.
      svgEl("g", { transform: "rotate(-90 100 100)" }, arcs),
    ]);
    showCenter(slices.find((slice) => slice.id === selected) ?? null);
    container.replaceChildren(
      el("div", { className: `donut${selected !== "all" ? " has-selection" : ""}` }, [
        chart,
        el("div", { className: "donut-center", "aria-live": "polite" }, [centerValue, centerLabel]),
      ])
    );
  }

  /**
   * A tiny trend line with a soft fill, for cards.
   * @param {number[]} values oldest first
   * @param {string} color
   * @returns {Element}
   */
  function sparkline(values, color) {
    const WIDTH = 120;
    const HEIGHT = 36;
    const max = Math.max(1, ...values);
    const step = values.length > 1 ? WIDTH / (values.length - 1) : WIDTH;
    const points = values.map((value, index) => [index * step, HEIGHT - 3 - (value / max) * (HEIGHT - 6)]);
    const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    return svgEl(
      "svg",
      { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: "sparkline", "aria-hidden": "true", preserveAspectRatio: "none" },
      [
        svgEl("polygon", { points: `0,${HEIGHT} ${line} ${WIDTH},${HEIGHT}`, fill: color, opacity: 0.16 }),
        svgEl("polyline", {
          points: line,
          fill: "none",
          stroke: color,
          "stroke-width": 2.5,
          "stroke-linejoin": "round",
          "stroke-linecap": "round",
        }),
      ]
    );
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

  /**
   * A year of activity as a grid of squares (one column per week, Sunday at the top), like
   * GitHub's contribution graph. Squares fade in column by column. Hovering one shows its day.
   *
   * @param {HTMLElement} container
   * @param {{ weeks: Array<Array<{ day: string, count: number, level: number, future: boolean }>>,
   *   months: Array<{ label: string, week: number }>, total: number, activeDays: number }} grid from heatmap.yearGrid
   * @param {{ tooltip: ReturnType<typeof createTooltip>, unit: [string, string], formatDay: (day: string) => string }} options
   */
  function renderHeatmap(container, grid, { tooltip, unit, formatDay }) {
    const months = el(
      "div",
      { className: "heatmap-months", "aria-hidden": "true" },
      grid.months.map((month) => el("span", { style: { gridColumn: String(month.week + 1) } }, [month.label]))
    );
    const days = el(
      "div",
      { className: "heatmap-days", "aria-hidden": "true" },
      ["", "Mon", "", "Wed", "", "Fri", ""].map((label) => el("span", {}, [label]))
    );
    const cells = el(
      "div",
      {
        className: "heatmap-grid",
        role: "img",
        "aria-label": `${describeCount(grid.total, unit)} on ${describeCount(grid.activeDays, ["day", "days"])} in the last year`,
      },
      grid.weeks.flatMap((week, column) =>
        week.map((cell) => {
          const square = el("span", {
            className: `heatmap-cell level-${cell.level}${cell.future ? " future" : ""}`,
            style: { "--w": String(column) },
          });
          if (!cell.future) {
            square.addEventListener("mouseenter", () =>
              tooltip.show(square, formatDay(cell.day), describeCount(cell.count, unit))
            );
            square.addEventListener("mouseleave", tooltip.hide);
          }
          return square;
        })
      )
    );
    const legend = el("div", { className: "heatmap-legend", "aria-hidden": "true" }, [
      "Less",
      ...[0, 1, 2, 3, 4].map((level) => el("span", { className: `heatmap-cell level-${level}` })),
      "More",
    ]);
    container.replaceChildren(el("div", { className: "heatmap" }, [el("span"), months, days, cells]), legend);
  }

  (global.SnapCal ??= {}).charts = {
    renderHeatmap,
    createTooltip,
    renderColumnChart,
    renderCalendar,
    renderDonut,
    sparkline,
    renderSplit,
    niceScale,
  };
})(globalThis);
