# Snap to Google Calendar

A Chrome extension that turns any event you see on a web page into a Google Calendar event.
Press **Ctrl+Shift+4**, drag a box around the event, check the details, and click **Add to Calendar**.

No accounts, API keys, or servers: the extension reads the text on the page and opens Google
Calendar's own "create event" page, pre-filled, in your signed-in account.

---

## Install (development)

1. Clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose this folder (the one containing `manifest.json`).
4. Pin **Snap to Google Calendar** from the puzzle-piece menu.

After editing code, click the ↻ reload button on the extension card in `chrome://extensions`.

## Use

| Action              | How                                                                   |
| ------------------- | --------------------------------------------------------------------- |
| Start a snap        | **Ctrl+Shift+4** (Mac: **Control+Shift+4**) or click the toolbar icon |
| Cancel              | **Esc**                                                               |
| Add the event       | **Add to Calendar**, or **Cmd/Ctrl+Enter**                            |
| Change the shortcut | `chrome://extensions/shortcuts`                                       |

### What it understands

- **Dates:** `Oct 16`, `October 16, 2026`, `16 Oct`, `10/16`, `2026-10-16`, `today`, `tomorrow`, `Friday`, `next Tue`
- **Times:** `7pm`, `7:30 PM`, `7-9pm`, `11-1pm`, `10am to 2pm`, `18:00-20:00`, `noon`
- **Locations:** `Location: …` / `Where: …` labels, `@ Place`, street addresses, Zoom / Meet / Teams links
- No time found → all-day event. No end time → one hour long. A year-less date that's already passed → next year.

### Limitations

- Reads **page text** (and image alt text) only. Text inside images, flyers, canvases, or videos isn't readable yet.
- Chrome blocks extensions on `chrome://` pages, the Chrome Web Store, and its built-in PDF viewer.
  The toolbar icon shows a red **!** there.

## How it works

```
shortcut / icon click
      │
      ▼
background.js ── injects content scripts into the active tab (activeTab permission only)
      │
      ▼
selection-overlay.js ── user drags a box → rectangle
      │
      ▼
text-extractor.js ── text nodes + alt text inside the rectangle, joined into lines
      │
      ▼
event-parser.js (+ date-parser.js) ── title, date, times, location
      │
      ▼
event-panel.js ── user reviews / edits
      │
      ▼
calendar-url.js ── validated Google Calendar TEMPLATE link
      │
      ▼
background.js ── opens it in a new tab (only calendar.google.com links are allowed)
```

### Project layout

```
manifest.json                 Extension config (Manifest V3)
src/background.js             Service worker: shortcut, injection, opening Calendar tabs
src/lib/                      Pure logic — no DOM, fully unit tested
  date-parser.js              Dates and times from free text
  event-parser.js             Builds an event draft (title, location, …)
  calendar-url.js             Validates the event and builds the Calendar link
src/content/                  Runs inside the web page
  selection-overlay.js        Drag-to-select overlay
  text-extractor.js           Reads text inside the selected box
  event-panel.js              The editable event card (shadow DOM, light/dark mode)
  main.js                     Wires the steps together
tests/                        Unit tests (Node's built-in test runner)
icons/                        Toolbar and store icons
```

### Design decisions

- **Minimal permissions.** Only `activeTab` and `scripting`. The extension can't see any page until
  you press the shortcut or click its icon on that page.
- **No credentials.** Uses Google Calendar's public create-event link instead of the Calendar API,
  so there's nothing to authorize or leak.
- **Safe rendering.** UI lives in a closed shadow DOM. Page text is only ever set via `textContent`
  / `value`, never `innerHTML`.
- **Link allow-list.** The background worker refuses to open anything but `https://calendar.google.com/calendar/render`.
- **Testable core.** Parsing and link-building are pure functions with an injectable clock (`now`).
- **No build step.** Plain JavaScript files load directly in Chrome. Each file registers itself on
  `globalThis.SnapCal` in the browser and uses `module.exports` under Node for tests.

## Development

Requires Node.js 20+.

```bash
npm install          # dev tools only (ESLint, Prettier); the extension itself has no dependencies
npm test             # unit tests
npm run lint         # ESLint
npm run format       # Prettier
npm run check        # lint + format check + tests (run before committing)
npm run package      # zip for the Chrome Web Store
```

## Roadmap

- [ ] OCR for text inside images (e.g. bundled Tesseract.js)
- [ ] Remember the last-used event duration
- [ ] Options page (default duration, shortcut help)
- [ ] Recurring events ("every Tuesday")
