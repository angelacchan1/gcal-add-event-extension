const { test, expect, signOut } = require("./fixtures.js");

test("Remember me is explicit, restores a browser session and clears on sign-out", async ({ page }) => {
  await page.goto("/src/personal/personal.html");
  await page.removeLocatorHandler(page.locator(".account-login-dialog"));
  await page.locator("#app-sign-in").click();
  const dialog = page.locator(".account-login-dialog");
  await expect(dialog.getByRole("checkbox", { name: "Remember me on this device" })).not.toBeChecked();
  await dialog.getByRole("checkbox", { name: "Remember me on this device" }).check();
  await dialog.getByRole("button", { name: "Continue with Google" }).click();
  await expect(page.locator("#app-account-button")).toBeVisible();
  expect(await page.evaluate(() => Boolean(window.__mock.data.local.rememberedGoogleSession))).toBe(true);
  await page.evaluate(() => sessionStorage.removeItem("mockChromeSession"));
  await page.reload();
  await expect(page.locator("#app-account-button")).toBeVisible();
  await signOut(page);
  expect(await page.evaluate(() => window.__mock.data.local.rememberedGoogleSession)).toBeUndefined();
  await page.reload();
  await expect(page.locator("#app-sign-in")).toBeVisible();
});

test("returning sign-up explains that the account already exists and skips setup", async ({ page }) => {
  await page.goto("/src/personal/personal.html#planner");
  await page.locator("#dashboard-signup-button").click();
  await expect(page.locator("#profile-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await signOut(page);
  await page.evaluate(() => {
    location.hash = "planner";
  });
  await page.locator("#dashboard-signup-button").click();
  await expect(page.locator("#profile-dialog")).toBeHidden();
  await expect(page.getByText("You already have an account. Welcome back — you’re signed in.")).toBeVisible();
});

test("cancelling the login options does not contact Google or save a session", async ({ page }) => {
  await page.goto("/src/personal/personal.html");
  await page.removeLocatorHandler(page.locator(".account-login-dialog"));
  await page.locator("#app-sign-in").click();
  await page.locator(".account-login-dialog").getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator("#app-sign-in")).toBeFocused();
  expect(await page.evaluate(() => window.__mock.data.session.googleDashboardSession)).toBeUndefined();
});

test("account deletion requires typed confirmation and signs out after server success", async ({ page }) => {
  await page.goto("/src/personal/personal.html");
  await page.locator("#app-sign-in").click();
  await expect(page.locator("#app-account-button")).toBeVisible();
  await page.locator("#app-account-button").click();
  await page.getByRole("button", { name: "Personalize dashboard" }).click();
  await page.locator("#delete-account").click();
  const dialog = page.getByRole("dialog", { name: "Delete your account?" });
  const confirm = dialog.getByRole("button", { name: "Delete account permanently" });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Type DELETE to confirm").fill("DELETE");
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.locator("#app-sign-in")).toBeVisible();
  await expect(page.getByText("Your account has been deleted.", { exact: true })).toBeVisible();
});
