const { test, expect, signIn, signOut } = require("./fixtures.js");

test("explicit sign-in and sign-up each launch Google's account chooser", async ({ page }) => {
  await page.goto("/src/personal/personal.html");
  await page.evaluate(() => {
    window.__googlePrompts = [];
    const launch = window.chrome.identity.launchWebAuthFlow;
    window.chrome.identity.launchWebAuthFlow = async (options) => {
      window.__googlePrompts.push(options.url);
      return launch(options);
    };
  });
  await signIn(page);
  const first = await page.evaluate(() => window.__googlePrompts);
  expect(first).toHaveLength(1);
  expect(new URL(first[0]).searchParams.get("prompt")).toBe("select_account");
  await signOut(page);
  await page.evaluate(() => {
    location.hash = "planner";
  });
  await page.locator("#dashboard-signup-button").click();
  await expect(page.locator("#profile-dialog")).toBeHidden();
  await expect(page.getByText("You already have an account. Welcome back — you’re signed in.")).toBeVisible();
  const urls = await page.evaluate(() => window.__googlePrompts);
  expect(urls).toHaveLength(2);
  const request = new URL(urls[1]);
  expect(request.searchParams.get("state")).not.toBe(new URL(urls[0]).searchParams.get("state"));
  expect(request.origin).toBe("https://accounts.google.com");
  expect(request.searchParams.get("prompt")).toBe("select_account");
  expect(request.searchParams.get("code_challenge_method")).toBe("S256");
});
