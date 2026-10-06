// The dashboard keeps its own palette in dashboard.css (light and dark through light-dark()).
// Every text color must meet WCAG AA on every background it sits on, in both themes.
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const css = fs.readFileSync(path.join(__dirname, "..", "src", "dashboard", "dashboard.css"), "utf8");

/** Reads `--name: light-dark(#light, #dark)` declarations. */
function readPalette() {
  const palette = {};
  for (const [, name, light, dark] of css.matchAll(
    /--([a-z0-9-]+):\s*light-dark\((#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\)/gi
  )) {
    palette[name] = { light, dark };
  }
  return palette;
}

/** @param {string} hex "#rrggbb" */
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
  const linear = (channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(foreground, background) {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

const palette = readPalette();
const TEXT = ["ink", "ink-2", "muted", "violet-text"];
const BACKGROUNDS = ["canvas", "recess", "card-solid"];

describe("dashboard colors meet WCAG AA", () => {
  test("the palette was found", () => {
    for (const name of [...TEXT, ...BACKGROUNDS, "series", "violet-soft"])
      assert.ok(palette[name], `--${name} is missing`);
  });

  for (const theme of ["light", "dark"]) {
    for (const foreground of TEXT) {
      for (const background of BACKGROUNDS) {
        test(`${theme}: ${foreground} on ${background} ≥ 4.5:1`, () => {
          const ratio = contrast(palette[foreground][theme], palette[background][theme]);
          assert.ok(ratio >= 4.5, `${ratio.toFixed(2)}:1`);
        });
      }
    }
    test(`${theme}: violet text on its soft tint (badges, the day filter) ≥ 4.5:1`, () => {
      const ratio = contrast(palette["violet-text"][theme], palette["violet-soft"][theme]);
      assert.ok(ratio >= 4.5, `${ratio.toFixed(2)}:1`);
    });
    for (const background of BACKGROUNDS) {
      test(`${theme}: chart bars (series) on ${background} ≥ 3:1`, () => {
        const ratio = contrast(palette.series[theme], palette[background][theme]);
        assert.ok(ratio >= 3, `${ratio.toFixed(2)}:1`);
      });
    }
  }
});
