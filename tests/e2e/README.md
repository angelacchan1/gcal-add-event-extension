# Browser checks

Maintained Playwright suites, one file per area (`tests/e2e/*.spec.js`).
Paths resolve from the repo; there is no dependency on a developer's temporary folder or Chrome installation.

```bash
npm ci
npx playwright install chromium
npm run test:e2e
```

The runner starts and stops a loopback-only static server. It checks desktop (1440px) and mobile (390px) Chromium.
GitHub Actions installs Chromium and runs these tests alongside unit checks, saving failure screenshots and traces.
For a locally installed Chrome, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to its executable path.

To check date-dependent behavior (month and year ends, the clock change, leap days, long dates), run every test as
if it were a given moment. The two refresh and Back tests are skipped then, because a fake clock hides the browser's
record of how a page was opened.

```bash
E2E_DATE=2026-12-31T23:30:00 npm run test:e2e
```

Suites cover public navigation and page transitions, capture selectors/carousels, card and skip-the-card walkthroughs
and pause, Google login UI and the account chooser, cancelled consent, account lifecycle and deletion, dashboard gates,
planner/activity details, account-switch races, templates/ICS export, the AI assistant and its corner panel, AI
captures, social-page captures, form controls, visual consistency, motion, opt-in wrong-read reports,
welcome/practice, popup validation, Calendar settings, admin tabs/menus, recovery, and site/privacy assets.

## Boundaries

Google identity, the account server, and Chrome extension APIs are deterministic fixtures. No real account is used
and no event is saved to Google. The real parser, UI scripts, fonts, assets, and review card run in the browser.
The closed shadow root is opened only by the test fixture so Playwright can inspect the real card.
Production keeps the closed root. Tests never submit a GitHub issue.

New-user profile setup is checked on desktop, where Sign up is visible; the phone layout uses the shared Sign in
flow. Reduced motion keeps most UI checks deterministic; the pause test enables animation explicitly.

Real Google OAuth consent, Cloudflare deployment, first-install Chrome behavior, screenshot capture, OCR recognition,
cross-origin iframes, and actual Calendar inserts/Undo still require installed-extension/manual integration testing.
Passing these tests does not guarantee unrestricted Google access or zero production bugs.
