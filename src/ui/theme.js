/**
 * The extension's colors: one source of truth for every surface (the event
 * card and selection tool on web pages, the popup, the image page, and the
 * admin dashboard). See DESIGN.md for how they're used.
 *
 * Light and dark values are combined with CSS light-dark(), so a surface
 * follows the system theme unless data-theme="light" or "dark" is set on it.
 * Every text/background pair is checked against WCAG AA in tests/theme.test.js.
 */
(function (global) {
  "use strict";

  /** Sky blue, lighter and calmer than the old royal blue. */
  const LIGHT = Object.freeze({
    bg: "#f5f8fc",
    surface: "#ffffff",
    surfaceMuted: "#f2f6fb",
    surfaceSunken: "#e9f0f7",
    hairline: "rgba(15, 23, 42, 0.09)",
    hairlineStrong: "rgba(15, 23, 42, 0.16)",
    fieldBorder: "#8594a9",
    text: "#0f172a",
    textSecondary: "#3d4a5f",
    textMuted: "#5a677b",
    accent: "#38bdf8",
    accentStrong: "#0369a1",
    accentSoft: "#e0f2fe",
    accentSofter: "#f0f9ff",
    onAccentSoft: "#075985",
    primary: "#38bdf8",
    primaryHover: "#0ea5e9",
    onPrimary: "#082f49",
    focus: "#0284c7",
    focusHalo: "rgba(56, 189, 248, 0.35)",
    warnBg: "#fff7e8",
    warnText: "#8a4b06",
    errorBg: "#fef1f1",
    errorText: "#b42318",
    goodBg: "#ecfaf3",
    goodText: "#067647",
    series: "#0284c7",
    seriesHover: "#0369a1",
    shadow: "rgba(15, 23, 42, 0.16)",
    scrim: "rgba(15, 23, 42, 0.16)",
  });

  const DARK = Object.freeze({
    bg: "#0b1120",
    surface: "#111a2b",
    surfaceMuted: "#17223a",
    surfaceSunken: "#0d1525",
    hairline: "rgba(226, 232, 240, 0.1)",
    hairlineStrong: "rgba(226, 232, 240, 0.18)",
    fieldBorder: "#6b7a93",
    text: "#e8eef7",
    textSecondary: "#c0cad9",
    textMuted: "#98a5ba",
    accent: "#38bdf8",
    accentStrong: "#7dd3fc",
    accentSoft: "#0c2d45",
    accentSofter: "#0e2236",
    onAccentSoft: "#bae6fd",
    primary: "#7dd3fc",
    primaryHover: "#bae6fd",
    onPrimary: "#082f49",
    focus: "#7dd3fc",
    focusHalo: "rgba(125, 211, 252, 0.3)",
    warnBg: "#33240a",
    warnText: "#fcd34d",
    errorBg: "#3a1517",
    errorText: "#fca5a5",
    goodBg: "#0d2b20",
    goodText: "#6ee7b7",
    series: "#38bdf8",
    seriesHover: "#7dd3fc",
    shadow: "rgba(0, 0, 0, 0.55)",
    scrim: "rgba(2, 6, 23, 0.35)",
  });

  /** Category colors: a validated, color-blind-safe palette in a fixed order. */
  const CATEGORY_LIGHT = Object.freeze({
    fitness: "#2a78d6",
    "before-lunch": "#eb6834",
    academic: "#1baf7a",
    social: "#eda100",
    work: "#e87ba4",
    other: "#94a3b8",
  });
  const CATEGORY_DARK = Object.freeze({
    fitness: "#3987e5",
    "before-lunch": "#d95926",
    academic: "#199e70",
    social: "#c98500",
    work: "#d55181",
    other: "#64748b",
  });

  const FONT_STACK = `-apple-system, BlinkMacSystemFont, "SF Pro Text", Inter, "Segoe UI", Roboto, "Helvetica Neue", sans-serif`;

  /** "surfaceMuted" → "--surface-muted" */
  const propertyName = (key) => `--${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

  /**
   * CSS declaring every color for a selector (":root" on pages, ".card" in a shadow root).
   * @param {string} selector
   * @returns {string}
   */
  function cssVariables(selector) {
    const colors = Object.keys(LIGHT).map((key) => `${propertyName(key)}: light-dark(${LIGHT[key]}, ${DARK[key]});`);
    const categoryColors = Object.keys(CATEGORY_LIGHT).map(
      (id) => `--cat-${id}: light-dark(${CATEGORY_LIGHT[id]}, ${CATEGORY_DARK[id]});`
    );
    return [
      `${selector} {`,
      "  color-scheme: light dark;",
      `  --font: ${FONT_STACK};`,
      `  --shadow-sm: 0 1px 2px var(--shadow);`,
      `  --shadow-lg: 0 1px 2px var(--hairline), 0 22px 48px -24px var(--shadow);`,
      ...colors.map((line) => `  ${line}`),
      ...categoryColors.map((line) => `  ${line}`),
      "}",
      `${selector}[data-theme="light"] { color-scheme: light; }`,
      `${selector}[data-theme="dark"] { color-scheme: dark; }`,
    ].join("\n");
  }

  /**
   * Adds the colors to an extension page and applies a theme choice.
   * @param {Document} doc
   * @param {"system"|"light"|"dark"} [theme]
   */
  function applyToPage(doc, theme = "system") {
    const style = doc.createElement("style");
    style.dataset.theme = "tokens";
    style.textContent = cssVariables(":root");
    doc.head.prepend(style);
    setTheme(doc.documentElement, theme);
  }

  /**
   * @param {HTMLElement} element
   * @param {"system"|"light"|"dark"} theme
   */
  function setTheme(element, theme) {
    if (theme === "light" || theme === "dark") element.dataset.theme = theme;
    else delete element.dataset.theme;
  }

  /**
   * Text and the backgrounds it sits on, for the contrast test.
   * [foreground, background, minimum ratio]
   */
  const CONTRAST_PAIRS = Object.freeze([
    ["text", "surface", 4.5],
    ["text", "bg", 4.5],
    ["text", "surfaceMuted", 4.5],
    ["textSecondary", "surface", 4.5],
    ["textSecondary", "surfaceMuted", 4.5],
    ["textMuted", "surface", 4.5],
    ["textMuted", "bg", 4.5],
    ["textMuted", "surfaceMuted", 4.5],
    ["accentStrong", "surface", 4.5],
    ["accentStrong", "bg", 4.5],
    ["onAccentSoft", "accentSoft", 4.5],
    ["onAccentSoft", "accentSofter", 4.5],
    ["onPrimary", "primary", 4.5],
    ["onPrimary", "primaryHover", 4.5],
    ["warnText", "warnBg", 4.5],
    ["errorText", "errorBg", 4.5],
    ["goodText", "goodBg", 4.5],
    // Non-text: field outlines, focus rings, and chart bars need 3:1 (WCAG 1.4.11).
    ["fieldBorder", "surface", 3],
    ["focus", "surface", 3],
    ["series", "surface", 3],
  ]);

  const api = {
    LIGHT,
    DARK,
    CATEGORY_LIGHT,
    CATEGORY_DARK,
    FONT_STACK,
    CONTRAST_PAIRS,
    cssVariables,
    applyToPage,
    setTheme,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).theme = api;
})(globalThis);
