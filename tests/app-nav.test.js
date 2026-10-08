const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { currentPage, PAGES } = require("../src/ui/app-nav.js");

const ROOT = path.join(__dirname, "..");
/** Every full page the extension opens in a tab (the popup is its own small window). */
const EXTENSION_PAGES = [
  "src/personal/personal.html",
  "src/import/import.html",
  "src/settings/settings.html",
  "src/dashboard/dashboard.html",
];

describe("app navigation", () => {
  test("knows which item each page is", () => {
    assert.equal(currentPage("/src/personal/personal.html", ""), "home");
    assert.equal(currentPage("/src/personal/personal.html", "#overview"), "home");
    assert.equal(currentPage("/src/personal/personal.html", "#about"), "home");
    assert.equal(currentPage("/src/personal/personal.html", "#support"), "home");
    assert.equal(currentPage("/src/personal/personal.html", "#planner"), "dashboard");
    assert.equal(currentPage("/src/personal/personal.html", "#activity"), "dashboard");
    assert.equal(currentPage("/src/import/import.html", ""), "add");
    assert.equal(currentPage("/src/settings/settings.html", ""), "settings");
    assert.equal(currentPage("/src/dashboard/dashboard.html", "#users"), "admin");
    assert.equal(currentPage("/site/privacy.html", ""), "");
  });

  test("starts with Home and links only to pages that exist", () => {
    assert.equal(PAGES[0].id, "home");
    assert.deepEqual(
      PAGES.map((page) => page.label),
      ["Home", "Add event", "My dashboard", "Settings", "Admin"]
    );
    for (const page of PAGES) {
      const file = page.href.replace(/^\//, "").replace(/#.*$/, "");
      assert.ok(fs.existsSync(path.join(ROOT, file)), `${page.label} → ${file}`);
    }
    assert.deepEqual(
      PAGES.filter((page) => page.adminOnly).map((page) => page.id),
      ["admin"]
    );
  });

  test("is on every extension page, before anything else in the body", () => {
    for (const page of EXTENSION_PAGES) {
      const html = fs.readFileSync(path.join(ROOT, page), "utf8");
      assert.match(html, /<link rel="stylesheet" href="\.\.\/ui\/app-nav\.css" \/>/, page);
      assert.match(html, /<body>\s*<script src="\.\.\/ui\/app-nav\.js"><\/script>/, page);
    }
    const privacy = fs.readFileSync(path.join(ROOT, "site/privacy.html"), "utf8");
    assert.match(privacy, /<script src="extension-nav\.js"><\/script>\s*<\/head>/);
  });

  test("ships with the extension, including the privacy page's helper", () => {
    const { scripts } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
    assert.match(scripts.package, /\bsrc\b/);
    assert.match(scripts.package, /site\/extension-nav\.js/);
  });
});

describe("links between pages", () => {
  // Relative links and files in the extension's pages, which break silently when a file moves.
  const pages = [...EXTENSION_PAGES, "src/popup/popup.html", "site/privacy.html"];
  for (const page of pages) {
    test(`${page} points only at files that exist`, () => {
      const html = fs.readFileSync(path.join(ROOT, page), "utf8");
      const targets = [...html.matchAll(/\s(?:href|src)="([^"]+)"/g)]
        .map((match) => match[1])
        .filter((target) => !/^(?:[a-z]+:|#|\/\/)/i.test(target))
        .map((target) => target.replace(/[#?].*$/, ""))
        .filter(Boolean);
      assert.ok(targets.length > 0, page);
      for (const target of targets) {
        assert.ok(fs.existsSync(path.join(ROOT, path.dirname(page), target)), `${page} → ${target}`);
      }
    });
  }
});
