// Regenerate homepage screenshots from the real event panel, using fictional example data.
// UPDATE_PRODUCT_PREVIEWS=1 PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=... npx playwright test
//   --config tests/e2e/playwright.config.js update-product-previews.spec.js --project desktop
const { test, expect, CONTENT_SCRIPTS } = require("./fixtures");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");

test("refresh homepage product screenshots", async ({ page }, info) => {
  test.skip(process.env.UPDATE_PRODUCT_PREVIEWS !== "1" || info.project.name !== "desktop", "Opt-in asset generation");
  await page.clock.setFixedTime(new Date("2027-04-01T12:00:00-04:00"));
  await page.setViewportSize({ width: 1600, height: 1100 });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "gcal-previews-"));
  try {
    for (const source of ["screenshot", "highlight", "image"]) {
      await page.goto("/tests/e2e/pages/chat-app.html");
      const title = source === "image" ? "Spring Gala" : "Spring Mixer";
      await page.setContent(`<!doctype html><html><head><style>
        * { box-sizing: border-box; }
        body { margin: 0; background: #f8fafd; color: #202124; font: 22px/1.6 Arial, sans-serif; }
        header { padding: 30px 46px; background: white; border-bottom: 1px solid #dadce0; font-weight: 700; display:flex; align-items:center; gap:14px; }
        header img { width:44px; height:44px; }
        main { width: 760px; padding: 64px 46px; }
        h1 { font-size: 46px; line-height:1.15; margin: 0 0 28px; letter-spacing:-1px; }
        .eyebrow { color:#1967d2; font-size:14px; font-weight:700; letter-spacing:1.5px; margin-bottom:18px; }
        article { background:white; padding:32px; border:1px solid #dadce0; border-radius:24px; margin:28px 0; }
        h2 { margin:0 0 16px; font-size:30px; }
        p { margin:10px 0; }
        .source { background:#e8f0fe; border-radius:12px; padding:12px 16px; }
        .hint { font-size:17px; color:#5f6368; }
        .flyer { background:#1967d2; color:white; padding:48px 36px; }
        .flyer h2 { font-size:44px; }
      </style></head><body><header><img src="/icons/logo.svg" alt="">${source === "highlight" ? "Campus inbox" : source === "image" ? "Event flyer" : "Campus life"}</header>
      <main><div class="eyebrow">${source === "highlight" ? "SELECTED TEXT" : source === "image" ? "IMAGE CAPTURE" : "SCREENSHOT CAPTURE"}</div>
      <h1>${source === "highlight" ? "You're invited." : source === "image" ? "From flyer to calendar." : "This week on campus."}</h1>
      <p class="hint">${source === "highlight" ? "An invitation with the details you need." : "A campus event, ready for your calendar."}</p>
      <article class="${source === "image" ? "flyer" : ""}"><h2>${title}</h2>
      <div class="${source === "highlight" ? "source" : ""}"><p>Friday, April 16, 2027</p><p>7:00–9:00 PM</p><p>Willard Straight Hall</p></div>
      <p>Meet friends, enjoy live music, and celebrate spring.</p></article>
      <p class="hint">Capture the event. Check the details. Open your calendar.</p></main></body></html>`);
      for (const file of CONTENT_SCRIPTS) await page.addScriptTag({ url: `/${file}` });
      await page.evaluate(
        ({ source, title }) => {
          window.SnapCal.eventPanel.openEventPanel(
            [
              {
                title,
                date: "2027-04-16",
                endDate: "2027-04-16",
                startTime: "19:00",
                endTime: "21:00",
                category: "social",
                location: "Willard Straight Hall",
                details: "Meet friends, enjoy live music, and celebrate spring.",
                timeZone: "America/New_York",
                allDay: false,
              },
            ],
            {
              source,
              foundText: true,
              readFromImage: source === "image",
              theme: "light",
              calendar: { connected: false, email: "you@example.com", calendars: [], locale: { saveDrafts: false } },
              onSubmit: async () => {},
            }
          );
        },
        { source, title }
      );
      await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.click(20, 1060);
      const png = path.join(temporary, `${source}.png`);
      await page.screenshot({ path: png });
      const names = source === "screenshot" ? ["hero.webp", "demo-click.webp"] : [`demo-${source}.webp`];
      for (const name of names)
        execFileSync("cwebp", ["-quiet", "-q", "90", png, "-o", path.resolve(__dirname, "../../site/assets", name)]);
    }
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
