# GCal Add Event Extension

A Chrome extension that turns any event you see on a web page into a Google Calendar event.
**Right-click → done.** No sign-up, no login, no API keys.

- **Highlight text** → right-click → **Add "…" to Google Calendar**
- **Screenshot** → right-click anywhere → **Screenshot an event → Google Calendar** → drag a box around the event
- Check the card (title, date, time, location, **category**) → **Add to Calendar** → Google Calendar opens pre-filled → **Save**

Admins get a passcode-protected **analytics dashboard** (right-click the toolbar icon → **Analytics dashboard (admin)**).

---

## Install (development)

1. Clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose this folder (the one containing `manifest.json`).
4. Pin **GCal Add Event Extension** from the puzzle-piece menu.

After editing code, click the ↻ reload button on the extension card in `chrome://extensions`.

## Use

| Action                     | How                                                                             |
| -------------------------- | ------------------------------------------------------------------------------- |
| Add highlighted text       | Highlight the event → right-click → **Add "…" to Google Calendar**              |
| Screenshot an event        | Right-click the page → **Screenshot an event → Google Calendar** → drag a box   |
| Shortcut / toolbar icon    | **Ctrl+Shift+4** (Mac: **Control+Shift+4**) or click the icon → screenshot mode |
| Cancel                     | **Esc**                                                                         |
| Add the event              | **Add to Calendar**, or **Cmd/Ctrl+Enter**                                      |
| Open the dashboard (admin) | Right-click the toolbar icon → **Analytics dashboard (admin)** (or **Options**) |

### Categories

Every event gets one category, suggested automatically and changeable in the card:

| Category         | Suggested when                                          |
| ---------------- | ------------------------------------------------------- |
| **Fitness**      | gym, yoga, run, spin, hike, swim, workout, 5K, …        |
| **Academic**     | lecture, class, exam, midterm, seminar, office hours, … |
| **Work**         | meeting, interview, standup, deadline, shift, …         |
| **Social**       | party, mixer, dinner, brunch, concert, birthday, …      |
| **Before lunch** | no keyword matched and the event starts before 12pm     |
| **Other**        | everything else                                         |

### What it understands

- **Dates:** `Oct 16`, `October 16, 2026`, `16 Oct`, `10/16`, `2026-10-16`, `today`, `tomorrow`, `Friday`, `next Tue`
- **Times:** `7pm`, `7:30 PM`, `7-9pm`, `11-1pm`, `10am to 2pm`, `18:00-20:00`, `noon`
- **Locations:** `Location: …` / `Where: …` labels, `@ Place`, street addresses, Zoom / Meet / Teams links
- No time → all-day event. No end time → one hour long. A year-less date that's already passed → next year.

## Analytics dashboard (admin)

The dashboard is the extension's options page. The first time it's opened, the admin creates a passcode
(6+ characters). After that the passcode is required once per browser session. Regular users never see it.

**What it shows** (filter by 7 / 14 / 30 days and by category):

- KPIs: events added, this week vs. last week, top category, screenshot vs. highlight share
- Events added per day
- Events by category
- Time of day (morning / afternoon / evening / night / all-day)
- How events were captured (screenshot vs. highlighted text)
- Top sites events came from
- Recent events table

**Tools:** _Load 10 sample events_ (to preview; removable with _Remove sample data_), _Export CSV_, _Lock_.

**What's recorded per event:** time added, title (max 80 characters), category, capture method, event date,
start time, and the site's hostname. Captured page text and screenshots are **never** stored.

> **Scope note:** analytics are stored in `chrome.storage.local`, so the dashboard shows events from the browser
> it's opened in. Seeing all users' events in one place needs a small backend; `analytics-store.js` is
> written so a remote store can replace the local one without touching the dashboard.

## Limitations

- **Highlight mode is a basic version:** it handles one event per selection on regular pages; selections inside
  iframes and multi-event selections aren't handled yet.
- **Screenshot mode** reads the page's real text (and image alt text) inside the box and shows the screenshot
  as a preview. Text that only exists inside an image (e.g. a flyer) isn't read yet (needs OCR).
- Chrome blocks extensions on `chrome://` pages, the Chrome Web Store, and its built-in PDF viewer. The toolbar
  icon shows a red **!** there.

## How it works

```
right-click menu / shortcut / icon
      │
      ▼
background.js ── injects content scripts into the active tab with { mode: screenshot | highlight }
      │
      ├── highlight:  selected text
      └── screenshot: selection-overlay.js → box
                      text-extractor.js → text inside the box
                      screenshot.js → captureVisibleTab, cropped to the box (preview)
      │
      ▼
event-parser.js + date-parser.js → title, date, times, location
categories.js → suggested category
      │
      ▼
event-panel.js ── user reviews / edits / picks category
      │
      ▼
calendar-url.js ── validated Google Calendar TEMPLATE link
      │
      ▼
background.js ── opens it (calendar.google.com only) and logs an analytics record
      │
      ▼
dashboard/ ── admin views analytics (passcode-gated, live-updating)
```

### Project layout

```
manifest.json                   Extension config (Manifest V3)
src/background.js               Service worker: menus, shortcut, injection, capture, opening Calendar, logging
src/lib/                        Shared logic (all pure logic is unit tested)
  date-parser.js                Dates and times from free text
  event-parser.js               Builds an event draft (title, location, …)
  categories.js                 Category list + keyword/time suggestions
  calendar-url.js               Validates the event and builds the Calendar link
  analytics.js                  Analytics records, summaries, sample data, CSV export
  analytics-store.js            Record storage (injected storage area; swappable for a server)
  admin-auth.js                 Admin passcode (salted PBKDF2-SHA256)
  dom.js                        Tiny safe DOM helpers
src/content/                    Runs inside the web page
  selection-overlay.js          Drag-to-select overlay
  text-extractor.js             Reads text inside the selected box
  screenshot.js                 Crops the tab capture to the box
  event-panel.js                The event card (shadow DOM, light/dark)
  main.js                       Wires the steps together for each mode
src/dashboard/                  Admin analytics page (options page)
  dashboard.html / .css / .js
  charts.js                     Dependency-free chart components
tests/                          Unit tests (Node's built-in test runner)
icons/                          Toolbar and store icons
```

### Design decisions

- **No login for users.** Everything works from the right-click menu.
- **Minimal permissions:** `activeTab`, `scripting`, `contextMenus`, `storage`. No host permissions: the
  extension can only touch a page after the user right-clicks, presses the shortcut, or clicks the icon there.
- **No credentials.** Uses Google Calendar's public create-event link, not the Calendar API.
- **Safe rendering.** Page text is only set via `textContent` / `value`, never `innerHTML`. UI lives in a closed
  shadow DOM. The background only opens `https://calendar.google.com/calendar/render` links.
- **Privacy by design.** Analytics keep only what the dashboard shows; no page text or screenshots.
- **Passcode security.** Only a salted PBKDF2 hash (210k iterations) is stored, compared in constant time,
  with a growing delay after wrong attempts. It protects the dashboard view; it isn't a substitute for
  server-side auth once analytics move to a backend.
- **Accessible charts.** Validated color-blind-safe palette in fixed category order, direct labels, keyboard
  focus and tooltips on every bar, and a table view.
- **No build step, no runtime dependencies.** Each file registers on `globalThis.SnapCal` in the browser and uses
  `module.exports` under Node for tests.

## Development

Requires Node.js 20+.

```bash
npm install          # dev tools only (ESLint, Prettier)
npm test             # unit tests
npm run lint         # ESLint
npm run format       # Prettier
npm run check        # lint + format check + tests (run before committing)
npm run package      # zip for the Chrome Web Store
```

## Roadmap

- [ ] Highlight mode: multi-event selections, iframes
- [ ] OCR for text inside images (bundled Tesseract.js)
- [ ] Backend for cross-user analytics (replace `analytics-store.js` with a remote store)
- [ ] Recurring events ("every Tuesday")
