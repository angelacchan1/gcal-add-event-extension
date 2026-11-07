const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { currentPage, matchCommands, eventCommands, PAGES, COMMANDS } = require("../src/ui/app-nav.js");

const ROOT = path.join(__dirname, "..");
/** Every full page the extension opens in a tab (the popup is its own small window). */
const EXTENSION_PAGES = [
  "src/personal/personal.html",
  "src/import/import.html",
  "src/settings/settings.html",
  "src/dashboard/dashboard.html",
  "src/welcome/welcome.html",
  "src/workspace/workspace.html",
];

describe("app navigation", () => {
  test("knows which item each page is", () => {
    assert.equal(currentPage("/src/personal/personal.html", ""), "home");
    assert.equal(currentPage("/src/personal/personal.html", "#overview"), "home");
    assert.equal(currentPage("/src/personal/personal.html", "#about"), "home");
    assert.equal(currentPage("/src/personal/personal.html", "#support"), "support");
    assert.equal(currentPage("/src/personal/personal.html", "#planner"), "dashboard");
    assert.equal(currentPage("/src/personal/personal.html", "#activity"), "dashboard");
    assert.equal(currentPage("/src/import/import.html", ""), "add");
    assert.equal(currentPage("/src/settings/settings.html", ""), "settings");
    assert.equal(currentPage("/src/workspace/workspace.html", "#drafts"), "saved");
    assert.equal(currentPage("/src/dashboard/dashboard.html", "#users"), "admin");
    assert.equal(currentPage("/site/privacy.html", ""), "");
  });

  test("lists each place once (the logo is Home) and links only to pages that exist", () => {
    assert.ok(!PAGES.some((page) => page.id === "home" || page.label === "Home"), "Home isn't repeated as a link");
    assert.deepEqual(
      PAGES.map((page) => page.label),
      ["Add event", "My dashboard", "Saved work", "Settings", "Support", "Admin"]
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
      assert.match(html, /<body[^>]*>\s*<script src="\.\.\/ui\/app-nav\.js"><\/script>/, page);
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

describe("search (⌘K)", () => {
  test("every place it offers is a real page", () => {
    for (const command of COMMANDS) {
      const file = command.path.replace(/[#?].*$/, "");
      assert.ok(fs.existsSync(path.join(ROOT, file)), `${command.label} → ${file}`);
    }
  });

  test("finds things by name or by the words people use", () => {
    const first = (query) => matchCommands(query, COMMANDS)[0]?.label;
    assert.equal(first("settings"), "Settings");
    assert.equal(first("drafts"), "Unfinished drafts");
    assert.equal(first("ics"), "Import an .ics file");
    assert.equal(first("photo"), "Add an event from an image");
    assert.equal(first("dark"), "Settings", "keywords count too");
    assert.equal(first("add syllabus"), "Add a syllabus", "every word must match");
    assert.deepEqual(matchCommands("zzz", COMMANDS), []);
    assert.equal(matchCommands("  ", COMMANDS).length, COMMANDS.length, "an empty search lists everything");
  });

  test("a label starting with the words comes before one that only mentions them", () => {
    const labels = matchCommands("my", [
      { label: "Settings", keywords: "my preferences" },
      { label: "My dashboard" },
    ]).map((command) => command.label);
    assert.deepEqual(labels, ["My dashboard", "Settings"]);
  });
});

describe("search finds your own events", () => {
  const state = {
    receipts: [
      {
        mode: "saved",
        at: 2,
        events: [{ title: "Club fair", date: "2026-11-13", location: "Ho Plaza" }],
      },
      {
        mode: "tab",
        at: 1,
        events: [
          { title: "Club fair", date: "2026-11-13" },
          { title: "Bake sale", date: "" },
        ],
      },
      { mode: "saved", at: 3, undone: true, events: [{ title: "Cancelled talk", date: "2026-11-20" }] },
    ],
    drafts: [
      { id: "d 1", at: 5, events: [{ title: "Midterm review", date: "2026-12-01" }] },
      { id: "d2", events: [] },
    ],
  };
  const commands = eventCommands(state);

  test("lists each saved event once, skips undone saves, and adds drafts", () => {
    assert.deepEqual(
      commands.map((command) => [command.label, command.group]),
      [
        ["Club fair", "Saved event"],
        ["Bake sale", "Opened in Calendar"],
        ["Midterm review", "Unfinished draft"],
        ["Untitled draft", "Unfinished draft"],
      ]
    );
  });

  test("a saved event opens Save history filtered to it, and a draft reopens in the card", () => {
    assert.equal(commands[0].path, "src/workspace/workspace.html?q=Club%20fair#receipts");
    assert.equal(commands[2].path, "src/import/import.html?draft=d%201");
    for (const command of commands) {
      const file = command.path.replace(/[#?].*$/, "");
      assert.ok(fs.existsSync(path.join(ROOT, file)), file);
    }
  });

  test("events match by name, month, or place", () => {
    const first = (query) => matchCommands(query, commands)[0]?.label;
    assert.equal(first("club"), "Club fair");
    assert.equal(first("november"), "Club fair");
    assert.equal(first("dec"), "Midterm review");
    assert.equal(first("plaza"), "Club fair");
  });

  test("bad or missing storage gives no results instead of throwing", () => {
    assert.deepEqual(eventCommands(undefined), []);
    assert.deepEqual(eventCommands({ receipts: [{ events: [{ title: "  " }] }] }), []);
  });
});

describe("shared components", () => {
  test("pages built on the shared components load them", () => {
    for (const page of EXTENSION_PAGES) {
      const html = fs.readFileSync(path.join(ROOT, page), "utf8");
      if (/<body class="ui">/.test(html)) assert.match(html, /href="\.\.\/ui\/components\.css"/, page);
    }
  });
});
