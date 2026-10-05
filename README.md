# GCal Add Event Extension

A Chrome extension that turns any event you see into a Google Calendar event: on a web page, in a flyer, or in
a screenshot from another app. No sign-up, no login, no API keys.

- **Click an event:** open the toolbar menu → **Pick an event on this page** (or press **Control+Shift+4**). The
  event under the pointer lights up with a preview like "Fall Mixer · Fri, Oct 16, 7:00 PM"; click it. Or drag a box
  and fine-tune it with its handles.
- **Highlight text** → right-click → **Add "…" to Google Calendar** (works inside embedded frames too).
- **Right-click a picture** → **Add event from this image → Google Calendar**.
- **Paste or drop an image, or paste text** (a flyer from your camera roll, a screenshot from another app, an email):
  toolbar menu → **Add from an image or text**, press **⌘V** in the menu, or type a **Quick add** like
  "Coffee with Sam Fri 3pm @ Libe Café".

Text inside pictures is read with built-in **OCR** that runs on your computer. Event pages that publish their exact
details (Eventbrite, Meetup, ticket sites, many university calendars) are used for exact times and places.

Then check the card (title, start/end, time zone, repeat, location, **category**) → **Add to Calendar** → Google
Calendar opens pre-filled → **Save**. The card:

- summarizes the event in plain English ("Fri, Oct 16, 7:00 – 9:00 PM EDT · in 12 days", plus your own time for
  events in another zone);
- lists anything to **check before adding** (no date, a guessed AM/PM, an end before the start, a past date), and
  still lets you **Add anyway**, so you never hit a dead end;
- warns if you **already added** the event;
- finds every event in a **list** (add them one by one or **Add all**);
- remembers your **category corrections** for similar events.

Admins get a passcode-protected **analytics dashboard** (toolbar menu → **Admin dashboard**).

A one-page **website** with a demo, install steps, and a **privacy page** lives in [`site/`](site/).

---

## Install (development)

1. Clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose this folder (the one containing `manifest.json`).
4. Pin **GCal Add Event Extension** from the puzzle-piece menu.

After editing code, click the ↻ reload button on the extension card in `chrome://extensions`.

## Use

| Action                     | How                                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------------- |
| Pick an event on a page    | Toolbar menu → **Pick an event on this page**, or **Ctrl+Shift+4** (Mac: **Control+Shift+4**)             |
| Screenshot an event        | Right-click the page → **Screenshot an event → Google Calendar** → click the event, or drag and **Enter** |
| Add highlighted text       | Highlight it → right-click → **Add "…" to Google Calendar** (the shortcut also uses highlighted text)     |
| Add a picture on the page  | Right-click it → **Add event from this image → Google Calendar**                                          |
| Add an image or text       | Toolbar menu → **Add from an image or text**, **⌘V** in the menu, or **Quick add**                        |
| Several events found       | **‹ ›** to page through, **Add all N**, or **Make it one event**                                          |
| Add the event              | **Add to Calendar** (or **Add anyway** with warnings), or **Cmd/Ctrl+Enter**                              |
| Cancel / move the card     | **Esc** / drag it by its blue header                                                                      |
| Open the dashboard (admin) | Toolbar menu → **Admin dashboard**, or right-click the toolbar icon → **Analytics dashboard (admin)**     |

### Categories

Every event gets one category, suggested automatically (your past corrections first) and changeable in the card:

| Category         | Suggested when                                                       |
| ---------------- | -------------------------------------------------------------------- |
| **Fitness**      | gym, yoga, run, spin, hike, soccer, hockey, intramural, 5K, …        |
| **Academic**     | lecture, class, exam, prelim, pset, office hours, study group, …     |
| **Work**         | meeting, interview, career fair, internship, résumé, info session, … |
| **Social**       | party, mixer, dinner, lunch, brunch, movie, open mic, banquet, …     |
| **Before lunch** | no keyword matched and the event starts before 12pm                  |
| **Other**        | everything else                                                      |

The title is checked first, then the rest of the text.

### What it understands

- **Dates:** `Oct 16`, `October 16, 2026`, `16 Oct`, `10/16`, `11.21.26`, `2026-10-16`, `today`, `tomorrow`/`tmrw`,
  `Friday`, `the 23rd`, `Friday the 13th`. `next Thursday` means the following week's Thursday (the card says so).
- **Multi-day events:** `Oct 16–18`, `Oct 30 – Nov 2`, `16–18 October`, `Oct 17 9:00 AM – Oct 18 5:00 PM`.
  A short span with daily hours (`Oct 19–20, 9am–4pm`) repeats each day.
- **Times:** `7pm`, `7:30 PM`, `7-9pm`, `11-1pm`, `10am to 2pm`, `18:00-20:00`, `between 9 and 11 am`, `noon–2pm`,
  overnight `10pm-2am`. Times with no AM/PM (`at 7`, `6-8`, `11-1`, `3:00-5:00`) are guessed from the hour and words
  like "dinner" or "brunch", and the card asks you to check.
- **Time zones:** `7pm ET`, `10:30 AM (PST)`, `19:00 CET`, `2pm Central Time`.
- **Repeats:** `every Tuesday`, `Tuesdays & Thursdays`, `Mon/Wed/Fri`, `MWF`, `meets Tues and Thurs`,
  `every other Wednesday`, `Mon–Fri`, `daily at 6am`, `first Friday of every month`, plus an end: `until Dec 10`,
  `through November`, `for 6 weeks`, or a span like `Oct 7 – Dec 9`.
- **Places:** `Location:` labels, `Room 302`, `📍 Place`, `@ Place`, `at/in Barton Hall`, building and room numbers
  (`Gates 122`, `Gates G01`), street addresses, video-call links, and names ending in a kind of place
  (`Statler Auditorium`).
- **Titles:** skips greetings and "SAVE THE DATE", reads sentences like "Join us for the Fall Career Fair on…", and
  trims dates, times, and places: `Fall Mixer — Fri, Oct 16 · 7pm` → `Fall Mixer`.
- **Event page data:** schema.org `Event` in JSON-LD or microdata, including venues, online links, and schedules.
- Dates on `RSVP by …`, `Register by …`, `Posted …` sentences are ignored when finding the event's date.

### Accuracy

`npm run accuracy` scores the parser field by field (title, date, times, place, repeat, time zone, category) on
realistic samples: emails, Instagram captions, syllabi, newsletters, event listings, and texts.

| Set                                                            | Samples | Score                          |
| -------------------------------------------------------------- | ------- | ------------------------------ |
| Tuning set (`tests/fixtures/accuracy-cases.js`)                | 45      | 62% before this work, now 100% |
| Held-out set, first run (`tests/fixtures/accuracy-holdout.js`) | 23      | **96%** (dates and times 100%) |

The held-out set was written after tuning, to estimate accuracy on unseen text; its four first-run misses were then
fixed, so it now scores 100% too. Add new real-world misses to the held-out set to keep measuring honestly.

## Analytics dashboard (admin)

The dashboard is the extension's options page. The first time it's opened, the admin creates a passcode
(6+ characters). After that the passcode is required once per browser session. Regular users never see it.

**What it shows** (filter by 7 / 14 / 30 days and by category): events added, this week vs. last week, top
category, busiest day of the week, events added per day, events by category, busiest days of the week, how events
were captured (highlighted text, screenshot, pasted image), and a recent-activity table.

**Tools:** _Load 10 sample events_ (removable with _Remove sample data_), _Export CSV_, _Lock_, _Show more_, an
**Auto / Light / Dark** theme switch (the card, popup, and image page use it too), and **Settings** to change the
passcode, forget learned categories, or erase all analytics. **Forgot the passcode?** The unlock screen has a reset
link; it also erases the analytics, so it can't be used to get around the passcode.

### What's stored (all in this browser, `chrome.storage.local`)

| Data                           | Contents                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Analytics (`analyticsRecords`) | per event: the day added, the event's date, category, and capture type. **Never** the title, text, site, time, or images. |
| "Already added" history        | a salted one-way fingerprint of each added event's title and date, and the day added                                      |
| Learned categories             | fingerprints of words from titles whose category the user changed (up to 500)                                             |
| Settings, admin passcode       | the theme; the passcode as a salted PBKDF2 hash                                                                           |

Records saved by older versions (which also held titles, sites, and times) are rewritten without them when the
extension updates. Fingerprints use SHA-256 with a random per-browser salt, so they can't be turned back into titles.

> **Scope note:** the dashboard shows events from the browser it's opened in. Seeing all users' events in one
> place needs a backend; `analytics-store.js` is written so a remote store can replace the local one.

## Website

[`site/`](site/) is a static one-page site (`index.html`) plus `privacy.html`, styled to match the extension, in
light and dark. The screenshots in `site/assets/` are real captures of the extension. To publish it:

```bash
npm run package        # writes site/downloads/gcal-add-event-extension.zip (the Download button's file)
```

Then upload the `site/` folder to any static host (GitHub Pages, Netlify, or Vercel). The extension also opens
`site/privacy.html` from its toolbar menu.

## Limitations

- **Frames from other sites:** Chrome doesn't let extensions read them directly. Highlighting there still works
  (using Chrome's copy of the text, without line breaks), and screenshots of them are read with OCR.
- **OCR** reads printed English well; handwriting, heavily stylized fonts, or tiny text may need fixing in the card.
  Chrome can't open iPhone HEIC photos; screenshot them or save them as JPEG first.
- **Guesses are guesses:** AM/PM for unlabeled times, "next Thursday", and how a list splits into events are best
  guesses, which is why the card points them out.
- Chrome blocks extensions on `chrome://` pages, the Chrome Web Store, and its built-in PDF viewer; the popup offers
  "Add from an image or text" there instead.

## How it works

```
popup / right-click / shortcut
      │
      ▼
background.js ── injects content scripts into the active tab with a mode, or opens the image page
      │
      ├── highlight:  selected text (read from the frame it's in when needed)
      ├── screenshot: selection-overlay.js → box (click-to-select or drag + adjust; selection-geometry.js)
      │               text-extractor.js → page text in the box; screenshot.js → crop (preview + OCR copy)
      │               mostly pictures? → offscreen/ocr.js reads the text with Tesseract (on this computer)
      ├── image:      the right-clicked picture → crop → OCR
      └── import page (src/import): pasted/dropped/uploaded image → OCR, or pasted text
      │
      ▼
event-parser.js → drafts: event-text.js (title, place), date-parser.js, time-zones.js, recurrence.js
page-events.js + structured-data.js → the page's own event data replaces guesses when it matches
calendar-actions.js → learned categories and duplicate checks (asked of the background)
      │
      ▼
event-panel.js ── review / edit; event-summary.js; calendar-url.checkEvent → "Check before adding"
      │
      ▼
calendar-url.js ── always-working Google Calendar TEMPLATE link (dates, ctz, recur=RRULE)
      │
      ▼
background.js ── opens it (calendar.google.com only), logs a minimal analytics record,
                 remembers the event's fingerprint, learns category corrections
      │
      ▼
dashboard/ ── admin views analytics (passcode-gated, live-updating)
```

### Project layout

```
manifest.json                   Extension config (Manifest V3)
src/types.d.ts                  Shared data shapes (EventDraft, RepeatRule, EventRecord, Box) for TypeScript checking
src/background.js               Service worker: menus, shortcut, injection, capture, OCR, Calendar, analytics
src/lib/                        Shared logic (all pure logic is unit tested)
  date-parser.js                Dates, spans, and times (including AM/PM guesses)
  time-zones.js                 Time zones in text ("7pm ET") and conversions
  recurrence.js                 Repeating events: detection, menu choices, RRULE
  event-text.js                 Titles and places
  event-parser.js               Builds event drafts and splits lists of events
  structured-data.js            schema.org event data → drafts; matching it to the capture
  event-summary.js              Plain-English summary for the card
  selection-geometry.js         Box math and "click to select" target choice
  categories.js                 Category list + keyword/time suggestions
  category-memory.js            Learns categories from corrections (fingerprinted words)
  fingerprints.js               Salted one-way fingerprints
  event-history.js              "Already added" check (fingerprints)
  calendar-url.js               Checks the event and builds the Calendar link
  calendar-actions.js           Steps every capture shares (categories, duplicates, opening Calendar, OCR)
  analytics.js                  Minimal analytics records, summaries, sample data, CSV
  analytics-store.js            Record storage (cleans old records; swappable for a server)
  admin-auth.js                 Admin passcode (salted PBKDF2-SHA256)
  settings.js                   Theme setting
  image-input.js                Pasted/dropped images → right-sized data URLs
  dom.js                        Tiny safe DOM helpers
src/content/                    Runs inside the web page
  selection-overlay.js          Click-to-select / drag-and-adjust overlay
  text-extractor.js             Reads text inside the box; measures how much is pictures
  screenshot.js                 Crops the tab capture to the box
  page-events.js                Reads the page's JSON-LD and microdata
  progress.js                   "Reading the text in the image…" indicator
  event-panel.js                The event card (shadow DOM, light/dark, floating or inline)
  main.js                       Wires the steps together for each mode
src/popup/                      Toolbar menu
src/import/                     "Add from an image or text" page
src/offscreen/                  Hidden page that runs OCR
src/dashboard/                  Admin analytics page (options page)
src/ui/theme.js                 The colors (light and dark), shared by every surface
src/ui/apply-theme.js           Adds the colors and the saved theme to extension pages
src/ui/base.css                 Shared look for the popup and image page
site/                           Landing page, privacy page, real screenshots
vendor/tesseract/               Bundled OCR engine + English model (copied by `npm run vendor`)
scripts/                        vendor-ocr.js (copies the OCR engine), evaluate-accuracy.js (accuracy report)
tests/                          Unit tests, accuracy test sets (tests/fixtures/)
```

### Design decisions

- **No login for users.** Everything works from the toolbar menu and right-click menu.
- **Minimal permissions:** `activeTab`, `scripting`, `contextMenus`, `storage`, `offscreen` (for OCR). No host
  permissions: the extension can only touch a page after the user asks.
- **No credentials.** Uses Google Calendar's public create-event link, not the Calendar API.
- **Never a dead end.** Incomplete events still produce a working link; the card explains what will happen instead.
- **Privacy by design.** Analytics keep only dates, categories, and capture types. Duplicate checks and learned
  categories use salted fingerprints. Pages never read stored data; they ask the background.
- **OCR stays on the device.** Tesseract.js and its English model ship inside the extension (about 7 MB).
- **Safe rendering.** Page text is only set via `textContent` / `value`, never `innerHTML`. UI lives in a closed shadow
  DOM. The background only opens `https://calendar.google.com/calendar/render` links.
- **Plain JavaScript, checked by TypeScript.** No build step: files load as-is in the browser and under Node for tests.
  `src/types.d.ts` plus JSDoc comments let `tsc` type-check everything (`npm run typecheck`).
- **One design system.** Light surfaces, hairlines, and one light sky-blue accent, defined once in
  `src/ui/theme.js` and documented in [DESIGN.md](DESIGN.md).
- **Accessible.** Every color pair is tested against WCAG AA contrast (`tests/theme.test.js`), with keyboard
  support throughout, visible focus, 24px targets, reduced-motion support, and color-blind-safe charts.

## Development

Requires Node.js 20+.

```bash
npm install          # dev tools (ESLint, Prettier, TypeScript) and the OCR packages
npm test             # unit tests (including the accuracy guards)
npm run accuracy     # accuracy report on the tuning set (add -- --holdout or -- --all)
npm run typecheck    # TypeScript check of all the JavaScript
npm run lint         # ESLint
npm run format       # Prettier
npm run check        # lint + format check + typecheck + tests (run before committing; CI runs this too)
npm run vendor       # copy the OCR engine into vendor/ (only after updating tesseract.js)
npm run package      # zip the extension into site/downloads/
```

GitHub Actions runs `npm run check` and the accuracy report on every push to `main` (`.github/workflows/ci.yml`).

## Roadmap

- [x] Highlight mode: multi-event selections, iframes
- [x] OCR for text inside images (bundled Tesseract.js)
- [x] Recurring events ("every Tuesday")
- [x] Event data from event pages, click-to-select, duplicate warnings, learned categories
- [x] Paste/upload images and text, right-click images, never-a-dead-end warnings, privacy-first analytics, website
- [ ] Backend for cross-user analytics (replace `analytics-store.js` with a remote store). Needs a server, a hosting
      account, and a privacy update, since events would leave the user's browser.
- [ ] Chrome Web Store listing
