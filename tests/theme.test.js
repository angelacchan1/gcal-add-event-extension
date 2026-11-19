const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  LIGHT,
  DARK,
  CONTRAST_PAIRS,
  FONT_FACES,
  FONT_FAMILY,
  MONO_FONT_FAMILY,
  FONT_STACK,
  MONO_FONT_STACK,
  cssVariables,
  fontFaceCss,
} = require("../src/ui/theme.js");

const ROOT = path.join(__dirname, "..");

/** @param {string} hex "#rrggbb" */
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
  const linear = (channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio between two opaque colors. */
function contrast(foreground, background) {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("theme colors meet WCAG AA", () => {
  for (const [name, palette] of [
    ["light", LIGHT],
    ["dark", DARK],
  ]) {
    for (const [foreground, background, minimum] of CONTRAST_PAIRS) {
      test(`${name}: ${foreground} on ${background} ≥ ${minimum}:1`, () => {
        const ratio = contrast(palette[foreground], palette[background]);
        assert.ok(ratio >= minimum, `${palette[foreground]} on ${palette[background]} is ${ratio.toFixed(2)}:1`);
      });
    }
  }
});

describe("cssVariables", () => {
  test("declares every color with light and dark values, and theme overrides", () => {
    const css = cssVariables(".card");
    assert.ok(css.includes(`--surface-muted: light-dark(${LIGHT.surfaceMuted}, ${DARK.surfaceMuted});`));
    assert.ok(css.includes(`--primary: light-dark(${LIGHT.primary}, ${DARK.primary});`));
    assert.doesNotMatch(css, /--cat-before-lunch:/);
    assert.match(css, /--cat-social: light-dark\(/);
    assert.match(css, /\.card\[data-theme="dark"\] \{ color-scheme: dark; \}/);
  });

  test("declares the fonts, corners, and shadows", () => {
    const css = cssVariables(":root");
    assert.ok(css.includes(`--font: ${FONT_STACK};`));
    assert.ok(css.includes(`--font-mono: ${MONO_FONT_STACK};`));
    assert.match(css, /--radius-md: 8px;/);
    assert.match(css, /--shadow-lg: /);
  });
});

describe("bundled fonts", () => {
  test("every font file exists in vendor/fonts and site/assets/fonts", () => {
    for (const face of FONT_FACES) {
      assert.ok(fs.existsSync(path.join(ROOT, face.file)), `${face.file} is missing (run npm run vendor)`);
      const siteCopy = path.join(ROOT, "site", "assets", "fonts", path.basename(face.file));
      assert.ok(fs.existsSync(siteCopy), `${siteCopy} is missing (run npm run vendor)`);
    }
  });

  test("both families cover Latin and Latin Extended", () => {
    for (const family of [FONT_FAMILY, MONO_FONT_FAMILY]) {
      assert.equal(FONT_FACES.filter((face) => face.family === family).length, 2);
    }
  });

  test("the font names can't clash with a web page's own fonts", () => {
    for (const family of [FONT_FAMILY, MONO_FONT_FAMILY]) assert.match(family, /^GCal Add Event /);
    assert.ok(FONT_STACK.startsWith(`"${FONT_FAMILY}"`));
    assert.match(FONT_STACK, /sans-serif$/);
    assert.match(MONO_FONT_STACK, /monospace$/);
  });

  test("fontFaceCss declares each face with its file, weights, and characters", () => {
    const css = fontFaceCss((file) => `chrome-extension://id/${file}`);
    assert.equal(css.match(/@font-face/g).length, FONT_FACES.length);
    for (const face of FONT_FACES) assert.ok(css.includes(`url("chrome-extension://id/${face.file}")`));
    assert.match(css, /font-weight: 100 900;/);
    assert.match(css, /font-display: swap;/);
    assert.match(css, /unicode-range: U\+0000-00FF/);
  });
});
