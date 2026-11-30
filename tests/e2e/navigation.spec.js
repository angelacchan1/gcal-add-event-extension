const { test, expect, noOverflow, signIn, signOut } = require("./fixtures");

// The shared look: search (⌘K) and the account in the top bar on every page, the decluttered Add event page,
// Saved work, the welcome page in dark mode, the toolbar menu, and the card's footer note.
const signedIn = (page, role = "user") =>
  page.addInitScript((userRole) => {
    window.__mock.data.session.googleDashboardSession = {
      token: "test-token",
      user: { id: "tester", name: "Tester", email: "tester@example.com", role: userRole },
    };
  }, role);

test.describe("16. Search in the top bar", () => {
  test("Ctrl+K opens search on every page, finds a page, and Enter goes there", async ({ page }) => {
    for (const path of [
      "/src/personal/personal.html",
      "/src/import/import.html",
      "/src/settings/settings.html",
      "/src/workspace/workspace.html",
    ]) {
      await page.goto(path);
      await page.keyboard.press("Control+K");
      await expect(page.getByRole("combobox", { name: "Search your events and pages" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.locator(".app-palette")).toBeHidden();
    }
    await page.getByRole("button", { name: "Search your events and pages" }).click();
    await page.keyboard.type("drafts");
    // The search's own results, not the options of a menu on the page (Drafts & History has a sort menu).
    await expect(page.locator(".app-palette").getByRole("option").first()).toContainText("Drafts & History");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/workspace\.html$/);
  });

  test("the home page adds its own sections", async ({ page }) => {
    await page.goto("/src/personal/personal.html");
    await page.keyboard.press("Control+K");
    await page.keyboard.type("about");
    await expect(page.getByRole("option").first()).toContainText("About");
    await expect(page.getByRole("option").first()).toContainText("On this page");
    await page.keyboard.press("Enter");
    await expect(page.locator("#about-view")).toBeVisible();
  });
});

test.describe("17. The account, in the same place on every page", () => {
  test("signed out, the bar offers Sign in and Sign up; the home page's own controls live in the bar", async ({
    page,
  }) => {
    await page.goto("/src/settings/settings.html");
    await expect(page.locator(".app-nav #app-sign-in")).toHaveText("Sign in");
    await expect(page.locator(".app-nav #app-sign-up")).toHaveText("Sign up");
    // Home's bar is the same as every other page's (its own buttons stay out of sight).
    await page.goto("/src/personal/personal.html");
    await expect(page.locator(".app-nav #app-sign-in")).toHaveText("Sign in");
    await expect(page.locator(".app-nav #app-sign-up")).toHaveText("Sign up");
    await expect(page.locator("#sign-in")).toBeHidden();
    await noOverflow(page);
  });

  test("Sign up in the bar signs in with Google, then opens My dashboard's Personalize step", async ({ page }) => {
    await page.addInitScript(() => {
      const send = window.chrome.runtime.sendMessage;
      window.chrome.runtime.sendMessage = async (message) => {
        if (message.type === "AUTH_SIGN_IN")
          await window.chrome.storage.session.set({
            googleDashboardSession: { token: "test-token", user: { ...window.__mock.user, isNewAccount: true } },
          });
        return send(message);
      };
    });
    await page.goto("/src/settings/settings.html");
    await page.locator("#app-sign-up").click();
    await expect(page).toHaveURL(/personal\.html#planner$/);
    await expect(page.locator("#profile-dialog")).toBeVisible();
  });

  test("signed in, the bar's account menu reaches every place and signs out", async ({ page }) => {
    await signedIn(page, "admin");
    await page.goto("/src/workspace/workspace.html");
    await page.locator("#app-account-button").click();
    const menu = page.locator("#app-account-menu");
    await expect(menu).toContainText("tester@example.com");
    for (const name of ["My dashboard", "Drafts & History", "Settings", "Admin dashboard"]) {
      await expect(menu.getByRole("link", { name })).toBeVisible();
    }
    await menu.getByRole("button", { name: "Sign out" }).click();
    expect(await page.evaluate(() => window.__mock.messages.some((m) => m.type === "AUTH_SIGN_OUT"))).toBe(true);
  });
});

test.describe("18. Add event, decluttered", () => {
  test("calendar files are a tab, templates fold away, and links open the right tab", async ({ page }) => {
    await page.goto("/src/import/import.html#ics");
    await expect(page.locator("#tab-ics")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#ics-pane")).toBeVisible();
    await expect(page.locator(".input-panel").getByRole("link", { name: "Drafts & History" })).toHaveCount(0);
    await page.locator("#tab-text").click();
    await expect(page.locator("#event-template")).toBeHidden();
    await page.getByText("Templates", { exact: true }).click();
    await expect(page.locator("#event-template")).toBeVisible();
    await noOverflow(page);
  });

  test("the card says what Add does in one line by the button, not above the title", async ({ page }) => {
    await page.goto("/src/import/import.html?practice=1");
    await page.getByRole("button", { name: "Extract details", exact: true }).click();
    const note = page.locator("#snapcal-event-panel footer .destination");
    await expect(note).toContainText("Check Calendar’s profile icon");
    await expect(page.locator("#snapcal-event-panel form > .destination")).toHaveCount(0);
    // Pinned flush to the card's bottom edge, with nothing scrolling past underneath it.
    const gap = await page.locator("#snapcal-event-panel form").evaluate((form) => {
      form.scrollTop = form.scrollHeight / 2;
      return form.getBoundingClientRect().bottom - form.querySelector("footer").getBoundingClientRect().bottom;
    });
    expect(Math.abs(gap)).toBeLessThan(1);
  });
});

test.describe("19. Saved work, welcome, and the toolbar menu", () => {
  test("Saved work has friendly empty states with a next step", async ({ page }) => {
    await page.goto("/src/workspace/workspace.html");
    await expect(page.locator("#draft-list .empty")).toContainText("No unfinished drafts.");
    await expect(page.locator("#draft-list").getByRole("link", { name: "Try a practice event" })).toBeVisible();
    await expect(page.locator("#receipt-list").getByRole("link", { name: "Add event", exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Drafts & History sections" })).toBeVisible();
    await noOverflow(page);
  });

  test("Home follows dark mode", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/src/personal/personal.html#overview");
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const [r, g, b] = background.match(/\d+/g).map(Number);
    expect(r + g + b).toBeLessThan(150);
  });

  test("the toolbar menu labels its pages, and says when picking can't work here", async ({ page }) => {
    await page.addInitScript(() => {
      window.chrome.tabs.query = async () => [{ url: "chrome://extensions/" }];
    });
    await page.goto("/src/popup/popup.html");
    const footer = page.getByRole("navigation", { name: "Extension pages" });
    for (const name of ["Home", "My dashboard"]) {
      await expect(footer.getByRole("button", { name })).toBeVisible();
    }
    await expect(page.locator("body")).toHaveClass(/pick-unavailable/);
    await expect(page.locator("#pick-button")).toContainText("Not available on this page");
    await expect(page.locator("#pick-button")).toBeDisabled();
  });
});

test.describe("20. One bar on the page column, and My dashboard as its own page", () => {
  test("the logo is Home, nothing repeats it, and the places spread evenly (a menu on phones)", async ({
    page,
  }, testInfo) => {
    await page.goto("/src/personal/personal.html");
    await expect(page.locator(".app-nav").getByRole("link", { name: "Home", exact: true })).toHaveCount(0);
    await expect(page.locator(".app-nav-brand")).toHaveAttribute("aria-current", "page");
    await expect(page.locator("body > .topbar")).toBeHidden();
    if (testInfo.project.name === "desktop") {
      // One container for the bar and the page (design_handoff "Page shell"): the logo on the page's left edge,
      // the places right after it, and search and the account on the page's right edge.
      const bar = await page.evaluate(() => {
        const box = (el) => el.getBoundingClientRect();
        const links = [...document.querySelectorAll(".app-nav-links a:not([hidden])")].map(box);
        const brand = box(document.querySelector(".app-nav-brand"));
        const tools = box(document.querySelector(".app-nav-tools"));
        // Measured from the bar's own edge: innerWidth also counts the scrollbar gutter (html reserves it).
        const nav = box(document.querySelector(".app-nav"));
        const content = box(document.querySelector("#home-title").closest(".page-container"));
        const inset = parseFloat(getComputedStyle(document.querySelector(".page-container")).paddingLeft);
        return {
          brandLeft: Math.round(brand.left),
          contentLeft: Math.round(content.left + inset),
          toolsRight: Math.round(tools.right),
          contentRight: Math.round(content.right - inset),
          openSpace: links[0].left - brand.right,
          inBar: nav.right >= tools.right,
          gaps: links.slice(1).map((link, i) => Math.round(link.left - links[i].right)),
        };
      });
      expect(bar.brandLeft).toBe(bar.contentLeft);
      expect(bar.toolsRight).toBe(bar.contentRight);
      expect(bar.openSpace).toBeLessThan(48);
      expect(bar.inBar).toBe(true);
      expect(new Set(bar.gaps).size).toBe(1);
    } else {
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      await expect(page.locator(".app-nav-links")).toBeVisible();
      await page.locator(".app-nav-links").getByRole("link", { name: "Settings" }).click();
      await expect(page).toHaveURL(/settings\.html$/);
    }
  });

  test("signed out, My dashboard is a page about signing in, not Home with a note", async ({ page }) => {
    await page.goto("/src/personal/personal.html#planner");
    await expect(page.getByRole("heading", { name: /Your week/ })).toBeVisible();
    await expect(page.locator("#dashboard-signin-button")).toBeEnabled();
    await expect(page.locator("#overview-view")).toBeHidden();
    await expect(page.locator("#dashboard-signin .page-eyebrow")).toHaveText("My dashboard");
    await expect(page.locator("#tab-planner")).toBeHidden();
    await expect(page.locator('.app-nav [data-nav="dashboard"]')).toHaveAttribute("aria-current", "page");
    await noOverflow(page);
    await page.locator("#dashboard-signin-button").click();
    await expect(page.locator("#planner-view")).toBeVisible();
    await expect(page.locator("#dashboard-signin")).toBeHidden();
    await expect(page.locator("#tab-planner")).toHaveText("Planner");
  });
});

test.describe("21. Add event: one result at a time, and a card that fits", () => {
  test("the card is the result panel itself, with every date in full", async ({ page }, testInfo) => {
    await page.goto("/src/import/import.html");
    // The shared page title: two lines, the second in blue (the words themselves can change).
    const title = page.getByRole("heading", { level: 1 });
    await expect(title).toHaveClass(/page-title/);
    await expect(title.locator(".accent")).toHaveCount(1);
    // Stacked on a phone, the empty "your event shows up here" box is left out.
    if (testInfo.project.name === "mobile") await expect(page.locator(".result-panel")).toBeHidden();
    else await expect(page.locator("#placeholder")).toBeVisible();
    await page.goto("/src/import/import.html?practice=1");
    await page.getByRole("button", { name: "Extract details", exact: true }).click();
    await expect(page.locator("#placeholder")).toBeHidden();
    const panel = await page
      .locator(".result-panel")
      .evaluate((el) => ({ border: getComputedStyle(el).borderTopWidth, padding: getComputedStyle(el).paddingTop }));
    expect(panel).toEqual({ border: "0px", padding: "0px" });
    expect((await page.getByLabel("Start date").boundingBox()).width).toBeGreaterThan(140);
    await noOverflow(page);
  });

  test("syllabus dates replace a card without the placeholder, and a cancelled card brings them back", async ({
    page,
  }) => {
    await page.goto("/src/import/import.html?practice=1");
    await page.getByRole("button", { name: "Extract details", exact: true }).click();
    await expect(page.getByLabel("Title", { exact: true })).toBeVisible();
    await page.locator("#tab-syllabus").click();
    await page.locator("#syllabus-text").fill("Midterm Oct 14 7:30pm\nFinal exam Dec 12 9am");
    await page.getByRole("button", { name: "Extract details" }).click();
    await expect(page.locator("#syllabus-review")).toBeVisible();
    await expect(page.locator("#placeholder")).toBeHidden();
    // Without one-click add, the .ics file is the main button.
    await expect(page.locator("#syllabus-tabs")).toHaveClass(/primary/);

    await page.locator("#tab-text").click();
    await page.locator("#text-input").fill("Fall Mixer\nFri, Oct 16 · 7-9pm");
    await page.getByRole("button", { name: "Extract details" }).click();
    await expect(page.locator("#snapcal-event-panel").getByLabel("Title", { exact: true })).toHaveValue("Fall Mixer");
    await expect(page.locator("#syllabus-review")).toBeHidden();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.locator("#syllabus-review")).toBeVisible();
    await expect(page.locator("#placeholder")).toBeHidden();
  });

  test("Templates is a small menu that a click elsewhere or Escape closes", async ({ page }) => {
    await page.goto("/src/import/import.html#text");
    const menu = page.locator("#templates");
    await page.getByText("Templates", { exact: true }).click();
    await expect(page.locator("#event-template")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).not.toHaveAttribute("open");
    await expect(page.locator("#templates > summary")).toBeFocused();
    await page.getByText("Templates", { exact: true }).click();
    await page.getByRole("heading", { level: 1 }).click();
    await expect(menu).not.toHaveAttribute("open");
    await noOverflow(page);
  });
});

test.describe("22. Refresh, and Settings that respond", () => {
  test("a refresh starts at the top of the page", async ({ page }) => {
    // A fake clock (E2E_DATE) also hides the browser's record of how the page was opened.
    test.skip(Boolean(process.env.E2E_DATE), "needs the real navigation timing");
    for (const path of ["/src/settings/settings.html", "/src/workspace/workspace.html#receipts"]) {
      await page.goto(path);
      await page.evaluate(() => window.scrollTo(0, 500));
      await page.reload();
      await page.waitForLoadState("load");
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    }
  });

  test("Back and Forward also start each page at the top", async ({ page }) => {
    test.skip(Boolean(process.env.E2E_DATE), "needs the real navigation timing");
    await page.goto("/src/settings/settings.html");
    await page.evaluate(() => window.scrollTo(0, 600));
    // Clicked like a person would (the test tool's own click first scrolls the sticky bar's link "into view").
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.app-nav [data-nav="add"]')).click());
    await expect(page).toHaveURL(/import\.html$/);
    await page.goBack();
    await expect(page).toHaveURL(/settings\.html$/);
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(0);
    await page.goForward();
    await expect(page).toHaveURL(/import\.html$/);
    await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(0);
  });

  test("an arrow key onto Save straight away doesn't open Google's sign-in", async ({ page }) => {
    await page.goto("/src/settings/settings.html");
    const choices = page.getByRole("radiogroup", { name: "After a capture" });
    await choices.getByRole("radio", { name: "Open Google Calendar" }).click();
    await expect(choices.getByRole("radio", { name: "Open Google Calendar" })).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowDown");
    await expect(choices.getByRole("radio", { name: "Save straight away" })).toBeFocused();
    await expect(choices.getByRole("radio", { name: "Open Google Calendar" })).toHaveAttribute("aria-checked", "true");
    expect(await page.evaluate(() => window.__mock.messages.some((m) => m.type === "CALENDAR_CONNECT"))).toBe(false);
    // Choosing it on purpose connects Google Calendar, then chooses it.
    await page.keyboard.press("Enter");
    await expect(page.locator("#connection-title")).toContainText("tester@example.com");
    await expect(choices.getByRole("radio", { name: "Save straight away" })).toHaveAttribute("aria-checked", "true");
  });

  test("every row has an icon, on/off settings are switches, and the whole row flips them", async ({ page }) => {
    await page.goto("/src/settings/settings.html");
    const rows = page.locator(".card > .row:visible, #language-packs > .row, #reminder-rows > .row");
    await expect(rows.first()).toBeVisible();
    for (const row of await rows.all()) await expect(row.locator("> .row-icon")).toHaveCount(1);
    await expect(page.locator('main input[type="checkbox"]:not([role="switch"]):not(#delete-consent)')).toHaveCount(0);
    const link = page.getByRole("switch", { name: "Check Google Calendar for duplicates" });
    await expect(link).not.toBeChecked();
    await page.getByText("When Calendar is connected, the card warns", { exact: false }).click();
    await expect(link).toBeChecked();
    await expect(page.locator("#saved")).toHaveText("Saved");
    await page.reload();
    await expect(page.getByRole("switch", { name: "Check Google Calendar for duplicates" })).toBeChecked();
    await noOverflow(page);
  });

  test("choices work from the keyboard, and a chip keeps focus after it saves", async ({ page }) => {
    await page.goto("/src/settings/settings.html");
    const theme = page.getByRole("radiogroup", { name: "Theme" });
    await theme.getByRole("radio", { name: "Auto" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(theme.getByRole("radio", { name: "Light" })).toBeFocused();
    await expect(theme.getByRole("radio", { name: "Light" })).toHaveAttribute("aria-checked", "true");
    await expect(theme.getByRole("radio", { name: "Auto" })).toHaveAttribute("tabindex", "-1");

    const travel = page.getByRole("radiogroup", { name: "How early" });
    await travel.getByRole("radio", { name: "15 min" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(travel.getByRole("radio", { name: "20 min" })).toHaveAttribute("aria-checked", "true");
    await expect(travel.getByRole("radio", { name: "20 min" })).toBeFocused();

    const chip = page.getByRole("button", { name: /^1 hr, Fitness/ });
    await chip.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: /^1 hr, Fitness/ })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: /^1 hr, Fitness/ })).toBeFocused();
  });

  test("a problem shows under its own section, not at the top of the page", async ({ page }) => {
    await page.goto("/src/settings/settings.html");
    await expect(
      page.getByText("Gemini reads captures, images, and PDFs for accounts", { exact: false })
    ).toBeVisible();
    await expect(page.locator("#adding-message")).toBeHidden();
    // "Other" starts with no reminders of its own; a sixth is one too many.
    for (const minutes of ["At start", "10 min", "30 min", "1 hr", "2 hr", "1 day"])
      await page.getByRole("button", { name: new RegExp(`^${minutes}, Other`) }).click();
    await expect(page.locator("#reminders-message")).toHaveText("Google Calendar allows up to 5 reminders.");
    await expect(page.locator("#adding-message")).toBeHidden();
    await page.getByRole("link", { name: /Open Drafts & History/ }).click();
    await expect(page).toHaveURL(/workspace\.html$/);
  });
});

test.describe("23. One bar, the same on every page", () => {
  test("the places sit in exactly the same spots on every page", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "phones show the places in a menu");
    const spots = [];
    for (const path of [
      "/src/personal/personal.html#overview",
      "/src/personal/personal.html#planner",
      "/src/import/import.html",
      "/src/workspace/workspace.html",
      "/src/settings/settings.html",
    ]) {
      await page.goto(path);
      await expect(page.locator("#app-sign-up")).toBeVisible();
      spots.push(
        await page.evaluate(() =>
          [...document.querySelectorAll(".app-nav-brand, .app-nav-links a:not([hidden]), .app-nav-tools")]
            .map((el) => Math.round(el.getBoundingClientRect().left))
            .join(",")
        )
      );
    }
    expect(new Set(spots).size).toBe(1);
  });

  test("the account is drawn in the first frame, before the sign-in is read", async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("appNavAccount", JSON.stringify({ initial: "T", admin: false }));
      window.__mock.data.session.googleDashboardSession = {
        token: "test-token",
        user: { id: "tester", name: "Tester", email: "tester@example.com", role: "user" },
      };
      // Reading the sign-in is slow here, so anything drawn early came from the remembered account.
      const get = window.chrome.storage.session.get;
      window.chrome.storage.session.get = (key) => new Promise((done) => setTimeout(() => done(get(key)), 800));
      document.addEventListener("DOMContentLoaded", () => {
        window.__firstAccount = document.querySelector(".app-nav-account")?.firstElementChild?.id ?? "";
      });
    });
    await page.goto("/src/settings/settings.html");
    expect(await page.evaluate(() => window.__firstAccount)).toBe("app-account-button");
    await page.locator("#app-account-button").click();
    await expect(page.locator("#app-account-menu")).toContainText("tester@example.com");
  });

  test("My dashboard has no second bar: signed in, Planner and Activity are a switch on the page", async ({ page }) => {
    await page.goto("/src/personal/personal.html#planner");
    await expect(page.locator(".product-tabs")).toBeHidden();
    await signIn(page);
    // Planner and Activity are underline tabs under the page's own header, not a second bar.
    const tabs = page.locator("#workspace-view .product-tabs");
    await expect(tabs).toBeVisible();
    expect(await tabs.evaluate((el) => getComputedStyle(el).position)).toBe("static");
    await expect(page.locator("body > .topbar")).toHaveCount(0);
    await page.locator("#tab-activity").click();
    await expect(page.locator("#activity-view")).toBeVisible();
    await expect(page.locator("#tab-activity")).toHaveAttribute("aria-selected", "true");
    await page.goto("/src/personal/personal.html#overview");
    await expect(page.locator(".product-tabs")).toBeHidden();
    await noOverflow(page);
  });

  test("Home's account menu has its own Personalize, and signs out", async ({ page }) => {
    await page.goto("/src/personal/personal.html#planner");
    await signIn(page);
    await expect(page.locator(".page-footer")).not.toContainText(/Setup checklist|Preferences/);
    await page.locator("#app-account-button").click();
    const menu = page.locator("#app-account-menu");
    await expect(menu.getByRole("button", { name: "Preferences" })).toHaveCount(0);
    await menu.getByRole("button", { name: "Personalize dashboard" }).click();
    await expect(page.locator("#profile-dialog")).toBeVisible();
    await page.locator("#profile-cancel").click();
    await signOut(page);
  });
});

test.describe("24. Long dates", () => {
  test("a long date at the end of a chart never makes the admin dashboard scroll sideways", async ({ page }) => {
    // "Dec 28" is one of the widest dates; on a phone it used to poke past the chart's right edge.
    await page.clock.setFixedTime(new Date("2026-12-28T12:00:00"));
    await page.goto("/src/dashboard/dashboard.html");
    await page.evaluate(() => {
      window.__mock.user.role = "admin";
    });
    await page.locator(".login-gate button").click();
    await expect(page.locator("#app")).toBeVisible();
    await page.locator("#more-button").click();
    await page.locator("#sample-button").click();
    for (const tab of ["overview", "users"]) {
      await page.locator(`#tab-${tab}`).click();
      await expect(page.locator(`#panel-${tab}`)).toBeVisible();
      await noOverflow(page);
    }
  });
});

test.describe("25. One type system", () => {
  test("every page uses one font, and its title, label, intro, and section titles are the same size", async ({
    page,
  }) => {
    const styles = [];
    // Home's hero has its own, larger title (design 2a); every other page shares the one page header.
    const pages = [
      "/src/personal/personal.html#about",
      "/src/personal/personal.html#support",
      "/src/personal/personal.html#planner",
      "/src/import/import.html",
      "/src/workspace/workspace.html",
      "/src/settings/settings.html",
    ];
    for (const path of pages) {
      await page.goto(path);
      await expect(page.locator(".page-title:visible").first()).toBeVisible();
      styles.push(
        await page.evaluate(() => {
          const visible = (el) => el.getClientRects().length > 0;
          const look = (selector) => {
            const el = [...document.querySelectorAll(selector)].find(visible);
            if (!el) return null;
            const s = getComputedStyle(el);
            return `${s.fontFamily.split(",")[0]} ${s.fontSize} ${s.fontWeight} ${s.letterSpacing}`;
          };
          // Every bit of visible text is in the theme's fonts (Geist, or Geist Mono for small labels).
          const families = new Set(
            [...document.querySelectorAll("body *")]
              .filter((el) => visible(el) && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
              .map((el) => getComputedStyle(el).fontFamily.split(",")[0].replace(/"/g, ""))
          );
          return {
            title: look(".page-title"),
            kicker: look(".page-eyebrow, .page-kicker"),
            lead: look(".page-lead"),
            section: look(".section-title"),
            families: [...families].sort().join(","),
          };
        })
      );
    }
    for (const key of ["title", "kicker", "lead", "section"]) {
      const seen = new Set(styles.map((style) => style[key]).filter(Boolean));
      expect(seen.size, `${key}: ${[...seen].join(" | ")}`).toBe(1);
    }
    for (const style of styles) expect(style.families).toMatch(/^GCal Add Event (Mono,GCal Add Event )?Sans$/);
  });
});

test.describe("26. One setting for what happens after a capture", () => {
  test("Settings has one choice, After a capture, that's remembered", async ({ page }) => {
    await page.goto("/src/settings/settings.html");
    const choices = page.getByRole("radiogroup", { name: "After a capture" });
    await expect(choices.getByRole("radio")).toHaveCount(3);
    await expect(choices.getByRole("radio", { name: "Show the card" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("When you press Add", { exact: true })).toHaveCount(0);
    await choices.getByRole("radio", { name: "Open Google Calendar" }).click();
    await expect(page.locator("#saved")).toHaveText("Saved");
    await page.reload();
    await expect(
      page.getByRole("radiogroup", { name: "After a capture" }).getByRole("radio", { name: "Open Google Calendar" })
    ).toHaveAttribute("aria-checked", "true");
    await noOverflow(page);
  });

  test("Save straight away needs Google Calendar; disconnecting goes back to the card", async ({ page }) => {
    await page.goto("/src/settings/settings.html");
    const choices = page.getByRole("radiogroup", { name: "After a capture" });
    await choices.getByRole("radio", { name: "Save straight away" }).click();
    await expect(page.locator("#connection-title")).toContainText("tester@example.com");
    await expect(choices.getByRole("radio", { name: "Save straight away" })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("#calendar-row")).toBeVisible();
    await page.locator("#disconnect-button").click();
    await expect(page.locator("#connect-button")).toBeVisible();
    await expect(choices.getByRole("radio", { name: "Show the card" })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("#calendar-row")).toBeHidden();
  });

  test("with Google Calendar connected, the card can still open a Calendar tab instead of saving", async ({ page }) => {
    await page.goto("/src/import/import.html#text");
    await page.evaluate(() => {
      window.__mock.connected = true;
    });
    await page.locator("#text-input").fill("Team review October 22, 2026 2pm to 3pm");
    await page.getByRole("button", { name: "Extract details" }).click();
    await expect(page.getByRole("button", { name: "Add to Calendar", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Edit in Google Calendar", exact: true }).click();
    await expect(page.locator("#done-title")).toHaveText("Opened in Google Calendar");
    const types = await page.evaluate(() => window.__mock.messages.map((m) => m.type));
    expect(types).toContain("OPEN_CALENDAR");
    expect(types).not.toContain("ADD_EVENTS");
  });

  test("without a connection, the card has no Open instead (Add already opens Calendar)", async ({ page }) => {
    await page.goto("/src/import/import.html?practice=1");
    await page.getByRole("button", { name: "Extract details", exact: true }).click();
    await expect(page.getByRole("button", { name: "Add to Calendar", exact: true })).toBeVisible();
    await page.getByText("More actions", { exact: true }).click();
    await expect(page.getByRole("button", { name: "Open in Google Calendar instead" })).toBeHidden();
  });
});

test.describe("27. Smooth motion", () => {
  // Counts how the page moves while it loads: CSS entrances (page-in), script animations, and view changes.
  const watchMotion = (page) =>
    page.addInitScript(() => {
      const motion = (window.__motion = { pageIn: [], animate: 0, viewChanges: 0 });
      document.addEventListener("animationstart", (event) => {
        if (event.animationName === "page-in") motion.pageIn.push(/** @type {Element} */ (event.target).tagName);
      });
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...args) {
        motion.animate++;
        return animate.apply(this, args);
      };
      const start = Document.prototype.startViewTransition;
      if (start)
        Document.prototype.startViewTransition = function (...args) {
          motion.viewChanges++;
          return start.apply(this, args);
        };
    });

  test("a page opened fresh fades in once, with the bar already in place", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await watchMotion(page);
    await page.goto("/src/settings/settings.html");
    await expect.poll(() => page.evaluate(() => window.__motion.pageIn)).toContain("MAIN");
    await expect(page.locator("html")).not.toHaveClass(/page-enter/);
    const motion = await page.evaluate(() => window.__motion);
    expect(motion.pageIn).toContain("MAIN");
    expect(new Set(motion.pageIn).size).toBe(motion.pageIn.length); // each part moves once
    expect(await page.locator("html").getAttribute("class")).not.toContain("page-enter");
    expect(await page.locator(".app-nav").evaluate((nav) => getComputedStyle(nav).animationName)).toBe("none");
  });

  test("with reduced motion, pages appear without moving", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await watchMotion(page);
    await page.goto("/src/settings/settings.html");
    await page.waitForTimeout(800);
    expect((await page.evaluate(() => window.__motion)).pageIn).toEqual([]);
  });

  test("Home arrives once (no second fade while loading), then view changes move smoothly", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await watchMotion(page);
    await page.goto("/src/personal/personal.html#support");
    await page.waitForTimeout(1600);
    let motion = await page.evaluate(() => window.__motion);
    expect(motion.viewChanges).toBe(0);
    expect(motion.animate).toBe(0);
    await page.evaluate(() => (location.hash = "about"));
    await expect(page.locator("#about-view")).toBeVisible();
    motion = await page.evaluate(() => window.__motion);
    expect(motion.viewChanges).toBe(1);
  });
});

test.describe("Navigation scroll resets", () => {
  test("dashboard, support and Home switch at the top, including quick switches", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/src/personal/personal.html#overview");
    await page.waitForTimeout(1600);
    await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" }));
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await page.evaluate(() => (location.hash = "planner"));
    await expect(page.locator("#dashboard-signin")).toBeVisible();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await page.evaluate(() => (location.hash = "support"));
    await page.evaluate(() => (location.hash = "about"));
    await expect(page.locator("#about-view")).toBeVisible();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await page.evaluate(() => (location.hash = "overview"));
    await expect(page.locator("#overview-view")).toBeVisible();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  });

  test("every Add event tab resets scroll without moving focus down the page", async ({ page }) => {
    await page.goto("/src/import/import.html#text");
    for (const tab of ["image", "syllabus", "ics", "text"]) {
      await page.evaluate(() => {
        document.body.style.minHeight = "2400px";
        window.scrollTo({ top: 600, behavior: "instant" });
      });
      await page.locator(`#tab-${tab}`).evaluate((button) => button.click());
      await expect(page.locator(`#${tab}-pane`)).toBeVisible();
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    }
  });
});

test.describe("28. My dashboard opens without a flash, and tabs start at the top", () => {
  // Signed in, with the server slow to confirm it (like a real network), and a watch on the sign-in page.
  const slowSignedIn = (page, { valid = true } = {}) =>
    page.addInitScript((stillValid) => {
      window.__mock.data.session.googleDashboardSession = {
        token: "test-token",
        user: { id: "tester", name: "Tester", email: "tester@example.com", role: "user" },
      };
      localStorage.setItem("appNavAccount", JSON.stringify({ initial: "T", admin: false }));
      const fetch0 = window.fetch;
      window.fetch = async (url, init) => {
        if (String(url).includes("/v1/auth/me")) {
          await new Promise((done) => setTimeout(done, 600));
          if (!stillValid) return Response.json({ error: "Sign in again." }, { status: 401 });
        }
        return fetch0(url, init);
      };
      window.__signinShown = false;
      new MutationObserver(() => {
        const signin = document.getElementById("dashboard-signin");
        if (signin && !signin.hidden) window.__signinShown = true;
      }).observe(document, { attributes: true, subtree: true, attributeFilter: ["hidden"] });
    }, valid);

  test("signed in, My dashboard shows the planner without the sign-in page first", async ({ page }) => {
    await slowSignedIn(page);
    await page.goto("/src/personal/personal.html#planner");
    await expect(page.locator("#planner-view")).toBeVisible();
    await page.waitForTimeout(900); // past the server's answer
    await expect(page.locator("#planner-view")).toBeVisible();
    expect(await page.evaluate(() => window.__signinShown)).toBe(false);
  });

  test("a saved sign-in the server no longer accepts ends on the sign-in page", async ({ page }) => {
    await slowSignedIn(page, { valid: false });
    await page.goto("/src/personal/personal.html#planner");
    await expect(page.locator("#dashboard-signin")).toBeVisible({ timeout: 4000 });
    await expect(page.locator("#workspace-view")).toBeHidden();
  });

  test("switching Admin tabs starts at the top of the page", async ({ page }) => {
    await page.goto("/src/dashboard/dashboard.html");
    await page.evaluate(() => {
      window.__mock.user.role = "admin";
    });
    await page.locator(".login-gate button").click();
    await expect(page.locator("#app")).toBeVisible();
    await page.locator("#more-button").click();
    await page.locator("#sample-button").click();
    await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" }));
    await page.locator("#tab-activity").click();
    await expect(page.locator("#panel-activity")).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  });
});
