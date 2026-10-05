# GCal Add Event Extension

A Chrome extension that turns any event you see on a web page into a Google Calendar event.
**Right-click → done.** No sign-up, no login, no API keys.

- **Highlight text** → right-click → **Add "…" to Google Calendar** (works inside embedded frames too)
- **Screenshot** → right-click anywhere → **Screenshot an event → Google Calendar** → **click the event** (it lights
  up as you hover, with a preview like "Fall Mixer · Fri, Oct 16, 7:00 PM"), or drag a box and fine-tune it with its
  handles. Text inside pictures (flyers, posters) is read with built-in **OCR** that runs on your computer.
- **Exact details from event pages:** Eventbrite, Meetup, ticket sites, and many university calendars publish their
  events' exact date, time zone, venue, and link for search engines. When the captured event is one of them, the card
  uses that data (marked **Event page details**).
- Check the card (title, start/end, time zone, repeat, location, **category**) → **Add to Calendar** → Google
  Calendar opens pre-filled → **Save**
- Highlight or screenshot a **list of events** and the card finds each one: add them one at a time or **Add all**.
- The card summarizes the event in plain English ("Fri, Oct 16, 7:00 – 9:00 PM EDT · in 12 days", plus your own
  time for events in another zone), warns if you **already added** the event, and can be dragged out of the way.
- **Categories learn from you:** change a suggested category once (say "Coffee chat" → Social) and similar events
  get your choice next time.

Admins get a passcode-protected **analytics dashboard** (right-click the toolbar icon → **Analytics dashboard (admin)**).

---

## Install (development)

1. Clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose this folder (the one containing `manifest.json`).
4. Pin **GCal Add Event Extension** from the puzzle-piece menu.

After editing code, click the ↻ reload button on the extension card in `chrome://extensions`.

## Use

| Action                     | How                                                                                                                                           |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Add highlighted text       | Highlight the event → right-click → **Add "…" to Google Calendar**                                                                            |
| Screenshot an event        | Right-click the page → **Screenshot an event → Google Calendar** → click the highlighted event, or drag a box, adjust it, and press **Enter** |
| Shortcut / toolbar icon    | **Ctrl+Shift+4** (Mac: **Control+Shift+4**) or click the icon: uses the highlighted text if there is some, otherwise starts a screenshot      |
| Cancel                     | **Esc**                                                                                                                                       |
| Move the card              | Drag it by its blue header                                                                                                                    |
| Add the event              | **Add to Calendar**, or **Cmd/Ctrl+Enter**                                                                                                    |
| Several events found       | **‹ ›** to page through, **Add all N**, or **Make it one event**                                                                              |
| Open the dashboard (admin) | Right-click the toolbar icon → **Analytics dashboard (admin)** (or **Options**)                                                               |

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
- **Multi-day events:** `Oct 16–18`, `Oct 30 – Nov 2`, `16–18 October`, `10/16 - 10/18`
- **Times:** `7pm`, `7:30 PM`, `7-9pm`, `11-1pm`, `10am to 2pm`, `18:00-20:00`, `noon`, overnight `10pm-2am`
- **Time zones:** `7pm ET`, `10:30 AM (PST)`, `19:00 CET`, `2pm Central Time`. The event keeps that zone, so
  Google Calendar shows it at the right local time.
- **Repeats:** `every Tuesday`, `Tuesdays & Thursdays`, `every other Wednesday`, `Mon–Fri`, `daily at 6am`,
  `first Friday of every month`, plus an end: `until Dec 10`, `for 6 weeks`, or a span like `Oct 7 – Dec 9`
- **Locations:** `Location: …` / `Where: …` labels, `@ Place`, `📍 Place`, street addresses, Zoom / Meet / Teams links
- **Titles** are cleaned up: `Fall Mixer — Fri, Oct 16 · 7pm` → `Fall Mixer`.
- Dates on `RSVP by …`, `Register by …`, `Posted …` lines are ignored when finding the event's date.
- **Event page data:** schema.org `Event` in JSON-LD or microdata, including venues, online links, and weekly
  schedules. Times with a UTC offset are shown in your own time zone.
- No time → all-day event. No end time → one hour long. A year-less date that's already passed → next year.

The card works like Google Calendar's own editor: moving the start moves the end with it, and "Weekly on
Tuesday" becomes "Weekly on Wednesday" if you move the event to a Wednesday.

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

**Tools:** _Load 10 sample events_ (to preview; removable with _Remove sample data_), _Export CSV_, _Lock_,
a **search** box and _Show more_ for the events table, an **Auto / Light / Dark** theme switch (the event card
uses the same setting), and **Settings** to change the passcode, forget learned categories, or erase all analytics.

**Forgot the passcode?** The unlock screen has a reset link. Because there's no recovery email, resetting also
erases the analytics in that browser, so it can't be used to get around the passcode.

**What's recorded per event:** time added, title (max 80 characters), category, capture method, event date,
start time, and the site's hostname. Captured page text and screenshots are **never** stored. Learned categories
keep only the words of titles whose category the user changed (up to 500 words), in the same browser.

> **Scope note:** analytics are stored in `chrome.storage.local`, so the dashboard shows events from the browser
> it's opened in. Seeing all users' events in one place needs a small backend; `analytics-store.js` is
> written so a remote store can replace the local one without touching the dashboard.

## Limitations

- **Frames from other sites:** Chrome doesn't let extensions read them directly. Highlighting there still works
  (using Chrome's copy of the text, without line breaks), and screenshots of them are read with OCR.
- **OCR** reads printed English text well; handwriting, heavily stylized fonts, or very small text may need fixing
  in the card. The first read after starting Chrome takes about a second longer while the engine loads.
- **Splitting lists into events** is a best guess from the layout. If it splits something that's really one event,
  click **Make it one event**.
- Chrome blocks extensions on `chrome://` pages, the Chrome Web Store, and its built-in PDF viewer. The toolbar
  icon shows a red **!** there.

## How it works

```
right-click menu / shortcut / icon
      │
      ▼
background.js ── injects content scripts into the active tab with { mode: screenshot | highlight }
      │
      ├── highlight:  selected text (read from the frame it's in when needed)
      └── screenshot: selection-overlay.js → box (click-to-select or drag + adjust; selection-geometry.js)
                      text-extractor.js → page text inside the box (+ same-site frames), share of pictures
                      screenshot.js → captureVisibleTab, cropped to the box (preview + sharp copy for OCR)
                      mostly pictures? → offscreen/ocr.js reads the text with Tesseract (on this computer)
      │
      ▼
event-parser.js → one or more drafts: title, dates, times, location
  date-parser.js, time-zones.js, recurrence.js → dates and spans, time zone, repeat rule
page-events.js + structured-data.js → the page's own event data replaces guesses when it matches
category-memory.js + categories.js → suggested category (learned corrections first)
      │
      ▼
event-panel.js ── user reviews / edits / picks category (pages through several events)
  event-summary.js → plain-English summary; analytics.findDuplicate → "already added" warning
      │
      ▼
calendar-url.js ── validated Google Calendar TEMPLATE link (dates, ctz, recur=RRULE)
      │
      ▼
background.js ── opens it (calendar.google.com only), logs an analytics record, learns category corrections
      │
      ▼
dashboard/ ── admin views analytics (passcode-gated, live-updating)
```

### Project layout

```
manifest.json                   Extension config (Manifest V3)
src/background.js               Service worker: menus, shortcut, injection, capture, OCR, opening Calendar, logging
src/lib/                        Shared logic (all pure logic is unit tested)
  date-parser.js                Dates, multi-day spans, and times from free text
  time-zones.js                 Time zones in text ("7pm ET") and zone conversions
  recurrence.js                 Repeating events: detection, menu choices, RRULE
  event-parser.js               Builds event drafts (title, location, …) and splits lists of events
  structured-data.js            schema.org event data → drafts; matching it to the captured text
  event-summary.js              Plain-English summary for the card
  selection-geometry.js         Box math and "click to select" target choice
  categories.js                 Category list + keyword/time suggestions
  category-memory.js            Learns categories from the user's corrections
  calendar-url.js               Validates the event and builds the Calendar link
  settings.js                   Theme setting shared by the card and dashboard
  analytics.js                  Analytics records, summaries, sample data, CSV export
  analytics-store.js            Record storage (injected storage area; swappable for a server)
  admin-auth.js                 Admin passcode (salted PBKDF2-SHA256)
  dom.js                        Tiny safe DOM helpers
src/content/                    Runs inside the web page
  selection-overlay.js          Click-to-select / drag-and-adjust overlay
  page-events.js                Reads the page's JSON-LD and microdata
  text-extractor.js             Reads text inside the selected box; measures how much is pictures
  screenshot.js                 Crops the tab capture to the box
  progress.js                   "Reading the text in the image…" indicator
  event-panel.js                The event card (shadow DOM, light/dark)
  main.js                       Wires the steps together for each mode
src/offscreen/                  Hidden page that runs OCR (the service worker can't run it itself)
vendor/tesseract/               Bundled OCR engine + English model (copied by `npm run vendor`)
scripts/vendor-ocr.js           Copies the OCR engine from node_modules into vendor/
src/dashboard/                  Admin analytics page (options page)
  dashboard.html / .css / .js
  charts.js                     Dependency-free chart components
tests/                          Unit tests (Node's built-in test runner)
icons/                          Toolbar and store icons
```

### Design decisions

- **No login for users.** Everything works from the right-click menu.
- **Minimal permissions:** `activeTab`, `scripting`, `contextMenus`, `storage`, `offscreen` (for OCR). No host
  permissions: the extension can only touch a page after the user right-clicks, presses the shortcut, or clicks
  the icon there.
- **OCR stays on the device.** Tesseract.js and its English model ship inside the extension (about 7 MB), so
  screenshots are never uploaded. The engine starts on demand and shuts down after a minute of not being used.
- **No credentials.** Uses Google Calendar's public create-event link, not the Calendar API.
- **Safe rendering.** Page text is only set via `textContent` / `value`, never `innerHTML`. UI lives in a closed
  shadow DOM. The background only opens `https://calendar.google.com/calendar/render` links.
- **Privacy by design.** Analytics keep only what the dashboard shows; no page text or screenshots.
- **Passcode security.** Only a salted PBKDF2 hash (210k iterations) is stored, compared in constant time,
  with a growing delay after wrong attempts. It protects the dashboard view; it isn't a substitute for
  server-side auth once analytics move to a backend.
- **Accessible charts.** Validated color-blind-safe palette in fixed category order, direct labels, keyboard
  focus and tooltips on every bar, and a table view.
- **No build step.** Each file registers on `globalThis.SnapCal` in the browser and uses `module.exports` under
  Node for tests. The only third-party code is the bundled OCR engine in `vendor/` (Apache-2.0, licenses included).

## Development

Requires Node.js 20+.

```bash
npm install          # dev tools (ESLint, Prettier) and the OCR packages
npm run vendor       # copy the OCR engine into vendor/ (only needed after updating tesseract.js)
npm test             # unit tests
npm run lint         # ESLint
npm run format       # Prettier
npm run check        # lint + format check + tests (run before committing)
npm run package      # zip for the Chrome Web Store
```

## Roadmap

- [x] Highlight mode: multi-event selections, iframes
- [x] OCR for text inside images (bundled Tesseract.js)
- [x] Recurring events ("every Tuesday")
- [x] Event data from event pages (schema.org), click-to-select, duplicate warnings, learned categories
- [ ] Backend for cross-user analytics (replace `analytics-store.js` with a remote store). Needs a server and
      hosting account, and a privacy policy, since events would leave the user's browser.
