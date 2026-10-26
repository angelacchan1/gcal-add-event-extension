/**
 * The extension's look: one source of truth for colors, fonts, corners, and
 * shadows on every surface (the event card and selection tool on web pages,
 * the popup, the image page, and the admin dashboard). See DESIGN.md.
 *
 * Light and dark values are combined with CSS light-dark(), so a surface
 * follows the system theme unless data-theme="light" or "dark" is set on it.
 * Every text/background pair is checked against WCAG AA in tests/theme.test.js.
 */
(function (global) {
  "use strict";

  /** Neutral ink and white, with one light sky-blue accent. */
  const LIGHT = Object.freeze({
    bg: "#f6f7f9",
    surface: "#ffffff",
    surfaceMuted: "#f3f4f6",
    surfaceSunken: "#eceef1",
    hairline: "rgba(10, 13, 20, 0.08)",
    hairlineStrong: "rgba(10, 13, 20, 0.14)",
    fieldBorder: "#868c97",
    text: "#0b0d12",
    textSecondary: "#3b404a",
    textMuted: "#5c626e",
    accent: "#38bdf8",
    accentStrong: "#0369a1",
    accentSoft: "#e0f2fe",
    accentSofter: "#f0f9ff",
    onAccentSoft: "#075985",
    primary: "#0b0d12",
    primaryHover: "#2a2e37",
    onPrimary: "#ffffff",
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
    shadow: "rgba(10, 13, 20, 0.14)",
    scrim: "rgba(10, 13, 20, 0.2)",
    // Google blue: headline highlights, the card stripe, selected tabs, and the main buttons on Home.
    brand: "#4285f4",
    brandSolid: "#1a73e8",
    brandStrong: "#1a73e8",
    brandText: "#1967d2",
    brandSoft: "#e8f0fe",
  });

  const DARK = Object.freeze({
    bg: "#0b0c0f",
    surface: "#131519",
    surfaceMuted: "#1a1d22",
    surfaceSunken: "#0f1114",
    hairline: "rgba(255, 255, 255, 0.08)",
    hairlineStrong: "rgba(255, 255, 255, 0.15)",
    fieldBorder: "#6f7682",
    text: "#eceef2",
    textSecondary: "#bcc1cb",
    textMuted: "#959ba7",
    accent: "#38bdf8",
    accentStrong: "#7dd3fc",
    accentSoft: "#0e2a3b",
    accentSofter: "#0f1d27",
    onAccentSoft: "#bae6fd",
    primary: "#f2f3f5",
    primaryHover: "#d5d8de",
    onPrimary: "#0b0c0f",
    focus: "#7dd3fc",
    focusHalo: "rgba(125, 211, 252, 0.3)",
    warnBg: "#2f2309",
    warnText: "#fcd34d",
    errorBg: "#361517",
    errorText: "#fca5a5",
    goodBg: "#0c291e",
    goodText: "#6ee7b7",
    series: "#38bdf8",
    seriesHover: "#7dd3fc",
    shadow: "rgba(0, 0, 0, 0.6)",
    scrim: "rgba(0, 0, 0, 0.42)",
    brand: "#4285f4",
    brandSolid: "#1a73e8",
    brandStrong: "#8ab4f8",
    brandText: "#8ab4f8",
    brandSoft: "#183358",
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

  /**
   * Plus Jakarta Sans for all text and Geist Mono for the few small fixed-width
   * labels (SIL Open Font License), bundled in vendor/fonts by `npm run vendor`.
   * They're registered under names only this extension uses, so they never
   * replace a web page's own fonts, and nothing is downloaded.
   */
  const FONT_FAMILY = "GCal Add Event Sans";
  const MONO_FONT_FAMILY = "GCal Add Event Mono";
  const LATIN =
    "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, " +
    "U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";
  const LATIN_EXTENDED =
    "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, " +
    "U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF";
  const FONT_FACES = Object.freeze([
    { family: FONT_FAMILY, file: "vendor/fonts/plus-jakarta-sans-latin.woff2", unicodeRange: LATIN },
    { family: FONT_FAMILY, file: "vendor/fonts/plus-jakarta-sans-latin-ext.woff2", unicodeRange: LATIN_EXTENDED },
    { family: MONO_FONT_FAMILY, file: "vendor/fonts/geist-mono-latin.woff2", unicodeRange: LATIN },
    { family: MONO_FONT_FAMILY, file: "vendor/fonts/geist-mono-latin-ext.woff2", unicodeRange: LATIN_EXTENDED },
  ]);
  // Every weight comes from the same variable font file (Plus Jakarta Sans goes from 200 to 800; heavier asks
  // get its boldest).
  const FONT_WEIGHTS = "100 900";
  const FONT_STACK = `"${FONT_FAMILY}", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
  const MONO_FONT_STACK = `"${MONO_FONT_FAMILY}", ui-monospace, "SF Mono", Menlo, Consolas, monospace`;

  /** Corners: small and consistent. Chips and badges stay pill-shaped. */
  const RADII = Object.freeze({ sm: "6px", md: "8px", lg: "12px", xl: "16px" });

  /** "surfaceMuted" → "--surface-muted" */
  const propertyName = (key) => `--${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;

  /**
   * CSS declaring every token for a selector (":root" on pages, ".card" in a shadow root).
   * @param {string} selector
   * @returns {string}
   */
  function cssVariables(selector) {
    const colors = Object.keys(LIGHT).map((key) => `${propertyName(key)}: light-dark(${LIGHT[key]}, ${DARK[key]});`);
    const categoryColors = Object.keys(CATEGORY_LIGHT).map(
      (id) => `--cat-${id}: light-dark(${CATEGORY_LIGHT[id]}, ${CATEGORY_DARK[id]});`
    );
    const radii = Object.entries(RADII).map(([size, value]) => `--radius-${size}: ${value};`);
    return [
      `${selector} {`,
      "  color-scheme: light dark;",
      `  --font: ${FONT_STACK};`,
      `  --font-mono: ${MONO_FONT_STACK};`,
      `  --shadow-sm: 0 1px 2px var(--hairline);`,
      `  --shadow-md: 0 1px 2px var(--hairline), 0 8px 20px -12px var(--shadow);`,
      `  --shadow-lg: 0 1px 2px var(--hairline), 0 18px 44px -20px var(--shadow);`,
      ...radii.map((line) => `  ${line}`),
      ...colors.map((line) => `  ${line}`),
      ...categoryColors.map((line) => `  ${line}`),
      "}",
      `${selector}[data-theme="light"] { color-scheme: light; }`,
      `${selector}[data-theme="dark"] { color-scheme: dark; }`,
    ].join("\n");
  }

  /**
   * @font-face rules for the bundled fonts, for extension pages.
   * @param {(file: string) => string} urlFor turns "vendor/fonts/x.woff2" into a URL the page can load
   * @returns {string}
   */
  function fontFaceCss(urlFor) {
    return FONT_FACES.map((face) =>
      [
        "@font-face {",
        `  font-family: "${face.family}";`,
        `  src: url("${urlFor(face.file)}") format("woff2");`,
        `  font-weight: ${FONT_WEIGHTS};`,
        "  font-style: normal;",
        "  font-display: swap;",
        `  unicode-range: ${face.unicodeRange};`,
        "}",
      ].join("\n")
    ).join("\n");
  }

  /** On an extension page, the address of one of its own files. */
  const extensionUrl = (file) => globalThis.chrome?.runtime?.getURL?.(file) ?? `/${file}`;

  /**
   * Adds the fonts and colors to an extension page and applies a theme choice.
   * @param {Document} doc
   * @param {"system"|"light"|"dark"} [theme]
   */
  function applyToPage(doc, theme = "system") {
    const style = doc.createElement("style");
    style.dataset.theme = "tokens";
    style.textContent = `${fontFaceCss(extensionUrl)}\n${cssVariables(":root")}`;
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
    ["brandText", "surface", 4.5],
    ["brandText", "bg", 4.5],
    ["brandStrong", "surface", 4.5],
    // Non-text: field outlines, focus rings, chart bars, and the main button need 3:1 (WCAG 1.4.11).
    ["fieldBorder", "surface", 3],
    ["focus", "surface", 3],
    ["series", "surface", 3],
    ["primary", "surface", 3],
  ]);

  const api = {
    LIGHT,
    DARK,
    CATEGORY_LIGHT,
    CATEGORY_DARK,
    FONT_FAMILY,
    MONO_FONT_FAMILY,
    FONT_FACES,
    FONT_WEIGHTS,
    FONT_STACK,
    MONO_FONT_STACK,
    RADII,
    CONTRAST_PAIRS,
    cssVariables,
    fontFaceCss,
    applyToPage,
    setTheme,
  };

  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).theme = api;
})(globalThis);
