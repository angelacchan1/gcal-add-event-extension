const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { LIGHT, DARK, CONTRAST_PAIRS, cssVariables } = require("../src/ui/theme.js");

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
    assert.match(css, /--surface-muted: light-dark\(#f2f6fb, #17223a\);/);
    assert.match(css, /--cat-before-lunch: light-dark\(/);
    assert.match(css, /\.card\[data-theme="dark"\] \{ color-scheme: dark; \}/);
  });
});
