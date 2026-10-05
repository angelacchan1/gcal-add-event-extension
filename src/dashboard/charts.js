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

  /**
   * Single-series column chart with gridlines and per-bar tooltips.
   *
   * @param {HTMLElement} container
   * @param {{ label: string, value: number, title: string, axisLabel?: string }[]} points
   * @param {{ tooltip: ReturnType<typeof createTooltip>, unit: [string, string] }} options
   *        unit: singular and plural, e.g. ["event", "events"]
   */
  function renderColumnChart(container, points, { tooltip, unit }) {
    const { max, step } = niceScale(Math.max(...points.map((point) => point.value), 0));
    const describe = (value) => `${value} ${value === 1 ? unit[0] : unit[1]}`;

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
          { type: "button", className: "bar-slot", "aria-label": `${point.title}: ${describe(point.value)}` },
          [el("div", { className: "bar", style: { height: `${(point.value / max) * 100}%` } })]
        );
        attachTooltip(slot, tooltip, point.title, describe(point.value));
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
   * Horizontal bars with direct labels and values (no legend needed).
   *
   * @param {HTMLElement} container
   * @param {{ label: string, value: number, color: string }[]} rows
   */
  function renderBarList(container, rows) {
    const max = Math.max(...rows.map((row) => row.value), 1);
    container.replaceChildren(
      el(
        "ul",
        { className: "bar-list" },
        rows.map((row) =>
          el("li", { className: "bar-row", "aria-label": `${row.label}: ${row.value}` }, [
            el("span", { className: "bar-row-label" }, [
              el("span", { className: "dot", style: { background: row.color } }),
              row.label,
            ]),
            el("div", { className: "bar-track", "aria-hidden": "true" }, [
              el("div", {
                className: "bar-fill",
                style: { width: `${(row.value / max) * 100}%`, background: row.color },
              }),
            ]),
            el("span", { className: "bar-value" }, [String(row.value)]),
          ])
        )
      )
    );
  }

  /**
   * Part-to-whole meter for two or three parts, with a labeled legend.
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
            el("p", { className: "kpi-label" }, [
              el("span", { className: "dot", style: { background: part.color } }),
              part.label,
            ]),
            el("p", { className: "split-value" }, [`${percent(part.value)}%`]),
            el("p", { className: "muted small" }, [`${part.value} ${part.value === 1 ? "event" : "events"}`]),
          ])
        )
      )
    );
  }

  (global.SnapCal ??= {}).charts = { createTooltip, renderColumnChart, renderBarList, renderSplit, niceScale };
})(globalThis);
