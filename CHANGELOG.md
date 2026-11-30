# Changelog

## 0.10.12 — 2026-11-30

- Pages have their soft blue background again, running behind the top bar.
- The four-color stripe under the top bar fills in from left to right as you scroll down the page.

## 0.10.11 — 2026-11-30

- A redesigned interface: Home, Add event, Dashboard, Drafts & History, Settings, and Support share one layout and
  navigation. Home is the first-run introduction.
- Simple event text (like "math lecture monday 9-10AM") is read instantly by the built-in reader, with no AI and no
  waiting. Gemini or the on-device AI is used only when the built-in reader isn't sure.
- Photos of schedules: column headings are no longer taken as the title, a past date with a matching weekday keeps
  this year, and rooms like "CIS 142" or "Schwartz SB10" are read as the location.
- When the Gemini limit is reached, the event is read on this computer instead, and the card says to check it.
- The on-device AI is off by default. Turn it on in Settings → Reading events; nothing downloads until then.
- History shows each event's title (kept on this computer only, never sent to the server) and can delete an entry.
  Events only opened in a Calendar tab say so; with Google Calendar connected, they're looked up there and marked
  "Not found in Google Calendar" when they weren't saved.
- My dashboard no longer shows an empty calendar after a refresh.

## 0.10.10 — 2026-11-29

- Optional on-device AI (WebLLM on WebGPU), bundled with the extension; model weights download from huggingface.co.
- No remote code: vendor bundles no longer contain remote code URLs.
- Capture fixes.

## 0.10.9 — 2026-11-07

- Capturing works for everyone again. Gemini reads captures only for accounts with AI preview access; for everyone
  else (signed out, or not on the preview list), the built-in reader reads them on this computer, and nothing is
  sent. When Gemini fails, times out, only asks a question, or finds no event, the built-in reader takes over and the
  card says so ("Gemini wasn't available, so this was read on this computer. Check the details."). Welcome's practice
  event, the Add event page, and syllabus import work without an account again.
- A timed event without an end time gets the default duration (1 hour unless changed in Settings) instead of blocking
  Add, and the card says "No end time was given, so it's set to 1 hour." so it can be changed. Calendar files whose
  events have no end time get 1 hour again too.
- Right-click → "… straight to Google Calendar" for highlighted text, a screenshot, or an image skips the card: it
  saves straight away with Undo when Google Calendar is connected, and otherwise opens a filled-in Calendar tab.
- Syllabus import no longer stops with "Invalid time value" when a date has a start time but no end. A schedule with
  more than 20 dates is read on this computer (Gemini returns at most 20), so no dates are lost.
- When Gemini returns some events without a title or date, only those are left out; the rest are kept.
- Events with a custom category reach the signed-in dashboard (counted as Other there; the name stays on this
  computer). The server rejected them before.
- "✓ Saved" stays up long enough to see again.
- The store listing, privacy page, Welcome, the website, and the extension's description say capture needs no
  sign-in, and that only AI preview accounts send text to Gemini. The AI panel's "Use local import instead" is back.
- Navigation no longer restores credentials during sign-out; outdated account reads cannot overwrite the current state.
- Imported recurring events can be shared as .ics files with repeats and exclusions preserved and private notes excluded.

## 0.10.8 — 2026-11-05

- Google sign-in and one-click Calendar now work in the Chrome Web Store version (its own OAuth client).

## 0.10.7 — 2026-11-05

- The event card's main button is now "Add to Calendar" in both modes. The line beside it says whether it saves or
  opens a Calendar tab.
- Typing in the event card on Discord and other chat sites stays in the card instead of jumping to the site's
  message box.
- Search (⌘K / Ctrl+K) also finds events you added and unfinished drafts, and its label is no longer cut off.
- Saved work: the section switcher glides to each section, stays in view while scrolling, and marks the section you
  picked.
- Calendar / List and List / Cards toggles match the page tabs; dropdown arrows sit further from the edge; settings
  row buttons match the dropdowns' height; a soft background wash makes white cards and buttons easier to see.
- A timing-sensitive browser test now records button states instead of racing a 200ms success message.

## 0.10.6 — 2026-11-02

- Explicit Google account selection, returning-account notices, and optional remembered app sessions.
- Typed-confirmation account deletion revokes all account sessions and removes linked metadata.
- AI preview availability is explained before requests; local import remains available.
- Activity dropdown browser checks wait for completed sign-in before navigating.
- Preserve event time zones and saved date/duration preferences in AI proposals.

## 0.10.5

- My dashboard opens straight to your dashboard when you're signed in, without flashing the sign-in page first. If
  the saved sign-in has expired, it ends on the sign-in page.
- Switching tabs in Admin starts at the top of the page, like every other page and Home's views.
- The AI assistant keeps every proposed event that has a title and a date. A warning (a date that has passed, no end
  time) shows on its review card instead of throwing away the whole proposal; events without a title or date are
  left out, and the status says how many.
- Escape closes the AI panel only when you're using it, so pressing Escape in a box or an event card elsewhere on
  the page no longer closes it too.
- The privacy page inside the extension: the bar's Sign up button and the AI panel's heading are readable again
  (they used colors the website's styles don't define).
- The Add event page has a new heading, "Keep up with what's coming up.", and a shorter intro line.

## 0.10.4

- GitHub checks use the current versions of the standard steps (checkout, setup-node, upload-artifact v7), which run
  on Node.js 24, so GitHub's Node.js 20 retirement warning is gone.
- `npm run check` now includes the license check, so a missing font license is caught before pushing (it failed the
  0.10.2 dependency check on GitHub; 0.10.3 fixed the list).

## 0.10.3

- Plus Jakarta Sans is now the one font for everything: every extension page, the top bar, the toolbar menu, the
  event card on websites, and the website, with its natural, open letter spacing (Geist Mono stays only for the
  small fixed-width labels). It replaces Geist.
- The license check (`npm run licenses`) lists the fonts that actually ship; it still named the removed ones.
- Smoother pages: moving between pages (and Home's views), the bar stays still, the old page fades out quickly
  and the new one fades in as it rises a little, so the two never show through each other, and dark mode never
  flashes white. A page opened fresh gets the same entrance. Home, My dashboard, and Support no longer animate twice
  while loading, so every page settles in under half a second; sections rise in only when you scroll to them, and
  jumps to a section scroll smoothly. Home's top section now follows dark mode. Reduced motion turns all of it off.
- One setting for what happens after a capture: **Settings → After a capture** is Show the card (the default), Open
  Google Calendar (a filled-in tab), or Save straight away (with Undo; needs Google Calendar connected). It replaces
  the right-click "Review and edit" / "Direct to Google Calendar" pairs and the "When you press Add" choice. The
  right-click menu now has one item per capture (Add highlighted text / a screenshot / this image to Google
  Calendar), and the keyboard shortcut and Pick on this page follow the same setting.
- With Google Calendar connected, the card's Add saves straight away; **More actions → Open in Google Calendar
  instead** opens a filled-in tab. Disconnecting Calendar turns Save straight away back into Show the card.

## 0.10.2

- One type system: every page (Home, My dashboard, Add event, Saved work, Settings, Welcome, the toolbar menu,
  Admin, Service status), the top bar, and the website use one font (Geist), and page titles, the small labels
  above them, intro lines, section titles, and buttons are the same size everywhere (`src/ui/typography.css`).
  "Turn anything into an event." is no longer smaller than the others; About and Support start on the left like
  the other pages; the website's highlighted words and card stripes are Google blue instead of four colors.
- Removed four fonts nothing uses anymore (Inter, Plus Jakarta Sans, Instrument Serif, Syne), so the download is
  smaller.

## 0.10.1

- The admin dashboard no longer scrolls sideways on phones when a chart ends on a long date (like "Oct 19").
- Back and Forward return to where you were scrolled again; only a refresh starts at the top.
- In Settings, an arrow key onto "Save to Calendar" no longer opens Google's sign-in; Enter or a click chooses it.
- Syllabus dates you haven't picked (past dates, class topics) are grayed out but stay readable, instead of faded
  below a readable contrast.
- Browser tests can run as if it were any date (`E2E_DATE=2026-12-31T23:30:00 npm run test:e2e`).

## 0.10.0

- Clear review, open, and save action names; Direct capture opens Google Calendar without the review card.
- Local draft recovery, persistent receipts, safe batch recovery, and original-event updates.
- Explicit locale preferences, optional live duplicate checks, and alternative free-time suggestions.
- `.ics` import, image preparation, optional Spanish/French/German OCR language data, meeting links and source attribution.
- Consolidated local privacy controls and private operational status counters.
- Encrypted database backups with isolated restore verification, dependency checks and versioned release packaging.
- First-install welcome, opt-in wrong-read reporting, native server rate limiting and repository browser tests.
- One look everywhere: search (⌘K) and the account in the top bar on every page, shared components, dark mode on
  every page, smooth page-to-page transitions, a restyled Saved work page with helpful empty states, a decluttered
  Add event page (calendar files as a tab, templates in a menu), a shorter note on the card, and a clearer toolbar
  menu.
- Apple-style top bar (the logo is Home), My dashboard as its own sign-in page, and one blue accent color.
- Add event page: the shared headline and panels, the event card without a second box around it, dates that fit on
  phones, no empty placeholder on narrow screens, the syllabus list coming back after a cancelled card, a filled main
  syllabus button, and readable syllabus labels.
- One top bar, the same on every page from its first frame: the name at the far left, everything else at the right,
  Sign in and Sign up on every page, no fading or shifting between pages, and no second header on My dashboard
  (Planner and Activity are a switch on the page). A refresh starts at the top of the page.
- Settings: an icon on every row, switches instead of checkboxes, arrow keys for choices, focus kept after a change,
  problems shown under their own section, and a full-width layout on phones.

## 0.9.0

- Image, highlighted text, screenshot and syllabus capture.
- Editable drafts and filled-in Calendar tabs; optional Calendar API saving after consent.
- Google sign-in for personal and admin dashboards, with server-verified account isolation and roles.
- Local OCR, templates, `.ics` export, analytics controls and reduced-motion support.
