const { defineConfig } = require("@playwright/test");

// E2E_PORT lets a second checkout (a git worktree) run its own server beside one already on 4173.
const origin = `http://127.0.0.1:${Number(process.env.E2E_PORT) || 4173}`;

module.exports = defineConfig({
  testDir: __dirname,
  testMatch: "**/*.spec.js",
  timeout: 30000,
  fullyParallel: true,
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: origin,
    trace: "retain-on-failure",
    reducedMotion: "reduce",
    screenshot: "only-on-failure",
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
  },
  projects: [
    { name: "desktop", use: { browserName: "chromium", viewport: { width: 1440, height: 1000 } } },
    { name: "mobile", use: { browserName: "chromium", viewport: { width: 390, height: 844 }, hasTouch: true } },
  ],
  webServer: {
    command: "node tests/e2e/server.js",
    cwd: require("node:path").resolve(__dirname, "../.."),
    url: `${origin}/src/personal/personal.html`,
    reuseExistingServer: !process.env.CI,
  },
});
