# Changelog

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
