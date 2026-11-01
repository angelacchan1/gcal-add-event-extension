# Design system

The look of every surface: the event card and selection tool on web pages, the toolbar popup, the
"Add from an image or text" page, the admin dashboard, and the website.

**In one line:** quiet and precise. Neutral ink and white, Plus Jakarta Sans type with small mono labels, hairline borders,
and one light sky-blue accent for what's selected or in focus.

## Type

| Role                         | Font                  | Style                                                    |
| ---------------------------- | --------------------- | -------------------------------------------------------- |
| Text, titles, buttons        | **Plus Jakarta Sans** | see "One type system" below                              |
| Small labels, numbers, hints | **Geist Mono**        | 10.5–12px, uppercase, letter-spacing 0.08em, muted color |
| Fallback (other alphabets)   | the system UI font    | SF Pro on Mac, Segoe UI on Windows                       |

**One type system, on every page.** Every extension page (Home, My dashboard, Add event, Saved work, Settings,
Welcome, the toolbar menu, Admin, Service status), the top bar, and the website use Plus Jakarta Sans only, at the same sizes,
set in one place (`src/ui/typography.css`, loaded last on each page) through five classes:

| Class               | Use                                         | Style                                                                             |
| ------------------- | ------------------------------------------- | --------------------------------------------------------------------------------- |
| `.page-title`       | the page's one title                        | 800, 88px (44px on phones), line-height 1.05, normal spacing; second line in blue |
| `.page-kicker`      | the small label above a title, footer heads | 600, 13px, uppercase, 0.08em, muted                                               |
| `.page-lead`        | the line or two under a title               | 400, 19px (17px on phones), line-height 1.45, secondary text                      |
| `.section-title`    | a section's title                           | 750, 22px, -0.01em                                                                |
| `.subsection-title` | a title inside a section                    | 650, 16px, normal spacing                                                         |

Buttons are 13.5px at 600 everywhere. No page sets a font of its own.

Plus Jakarta Sans (wide, rounded, and open; the font for everything) and Geist Mono (only the small fixed-width
labels) are free under the SIL Open Font License. They're **bundled inside the extension** (`vendor/fonts/`, about
90 KB for Latin and Latin Extended) and the website (`site/assets/fonts/`), so no page
ever downloads a font. `npm run vendor` copies them from `node_modules`.

On web pages, the card and selection tool live in a shadow root, where Chrome ignores `@font-face`. So the
background sends the font files to the page script, which registers them with the FontFace API under names only
this extension uses ("GCal Add Event Sans" and "GCal Add Event Mono"). The page's own fonts never change, and the
page never fetches anything (`src/lib/font-files.js`).

Numbers use tabular figures (`font-variant-numeric: tabular-nums`) so times, dates, and counts line up.

## Colors

All colors live in [`src/ui/theme.js`](src/ui/theme.js), with a light and a dark value each. Surfaces
follow the system theme unless the admin picks Light or Dark in the dashboard. The website has its own dark
palette (see **Website** below), kept in `site/site.css` because it's deployed on its own.

| Role                        | Light                                                  | Dark                  | Used for                                                |
| --------------------------- | ------------------------------------------------------ | --------------------- | ------------------------------------------------------- |
| `bg`                        | `#f6f7f9`                                              | `#0b0c0f`             | page background                                         |
| `surface`                   | `#ffffff`                                              | `#131519`             | cards, panels, inputs                                   |
| `surface-muted`             | `#f3f4f6`                                              | `#1a1d22`             | the summary, pagers, table headers, hover fills         |
| `text`                      | `#0b0d12`                                              | `#eceef2`             | main text                                               |
| `text-secondary` / `-muted` | `#3b404a` / `#5c626e`                                  | `#bcc1cb` / `#959ba7` | supporting text, labels                                 |
| `primary` + `on-primary`    | `#0b0d12` + `#ffffff`                                  | `#f2f3f5` + `#0b0c0f` | the main button, labels on the page, the featured tile  |
| `accent`                    | `#38bdf8`                                              | `#38bdf8`             | dots, the selection outline, selected chips, progress   |
| `accent-strong`             | `#0369a1`                                              | `#7dd3fc`             | links and accent text                                   |
| `accent-soft` / `-softer`   | `#e0f2fe` / `#f0f9ff`                                  | `#0e2a3b` / `#0f1d27` | selected chips, "in 12 days", sample tags               |
| `field-border`              | `#868c97`                                              | `#6f7682`             | input outlines                                          |
| `focus`                     | `#0284c7`                                              | `#7dd3fc`             | focus rings                                             |
| `series`                    | `#0284c7`                                              | `#38bdf8`             | chart bars                                              |
| `brand` / `brand-solid`     | `#4285f4` / `#1a73e8`                                  | same                  | Google blue: stripes, selected tabs, Home's buttons     |
| `brand-strong`              | `#1a73e8`                                              | `#8ab4f8`             | headline highlights, blue accents that follow the theme |
| `brand-text`                | `#1967d2`                                              | `#8ab4f8`             | blue text and links on Home and the toolbar menu        |
| `brand-soft`                | `#e8f0fe`                                              | `#183358`             | selected rows and tabs                                  |
| category colors             | fixed, color-blind-safe palette, same order everywhere |                       | category dots and charts                                |

Primary actions on utility pages and the popup use `brand-strong`, with white text in light mode and dark text in dark mode. The public homepage and Privacy use the same Google-blue action colors.
The Google-blue accents on extension pages all come from the `brand*` tokens, so a new accent color is a change
in `theme.js` alone. The admin dashboard keeps its own palette in `dashboard.css` (checked by
`tests/dashboard-colors.test.js`), and the website uses `site/home.css` and `site/privacy.css` for its light/dark surfaces.

## Rules

- **One accent, used small:** a 6px dot before a label, the selection outline, a selected chip, a link, a focus
  ring, chart bars. Never a filled banner or header.
- **No gradients, no glows.** Depth comes from hairline borders and one soft shadow on floating surfaces.
- **Labels:** Plus Jakarta Sans, with the shared 13px uppercase page kicker. Reserve monospace for code and shortcut hints.
- **Headings:** use `src/ui/typography.css`: page titles at weight 800 with balanced wrapping, section titles at 750, subsection titles at 650.
- **Shape:** page cards use 22px corners; primary actions and navigation selectors use full pills. Keep fields and compact event-card controls sized for their context.
- **Motion:** short (150–220 ms), and turned off when the system asks for reduced motion.

## Spacing and navigation

- **8px grid.** Spacing and sizes are multiples of 8 (4 for fine adjustments). Space between groups is at least the
  space inside them, so related things read as one and sections breathe apart.
- **Tap targets** are at least 40–44px.
- **Every page leads back Home, with one bar.** One slim bar (48px, frosted) sits at the top of every extension page:
  the logo (which is Home, so Home is never repeated as a link) at the far left edge; **Add event**, **My
  dashboard**, **Saved work**, **Settings**, **Support**, and **Admin** for admins together at the right, then a thin
  divider, search, and the account at the far right edge. The current page gets a soft pill (same weight as the
  others, so no link changes width). Below 900px the places fold into a menu button that opens them as a full sheet in
  large type. It stays put while the page scrolls. The toolbar menu's logo and footer lead to the same places, and the
  privacy page gets the same bar when opened from the extension. A new page adds `src/ui/app-nav.js` (first in
  `<body>`) and `app-nav.css`, and never builds its own way home.
- **The bar is identical on every page, from its first frame.** It uses the theme's font (Plus Jakarta Sans, set up in each page's
  `<head>`) and its own colors. The account is drawn right away from the account the bar last showed (just an
  initial and whether it's an admin, kept on this device), then corrected once the sign-in is read, so nothing pops
  in or shifts. Moving between pages, the bar doesn't fade or move; only the page under it changes.
- **Search and the account live in the bar, on every page.** Search (⌘K / Ctrl+K) finds every page and action;
  a page adds its own items with `SnapCal.appNav.registerCommands()`. Signed out, the bar shows **Sign in** (quiet
  text) and **Sign up** (Google blue); signed in, a round initial opens the account menu. Every page gets these same
  controls: a page with its own sign-in code (marked `data-app-nav-account`, the home page) keeps its buttons out of
  sight and the bar's controls press them, and it adds its own menu entries with
  `SnapCal.appNav.registerAccountItems()`. The admin dashboard's own menu is a gear, "Admin options".
- **A refresh starts at the top** of the page (following a link to a section still goes to it).
- **One set of components.** Buttons, cards, rows, switches, links, the section switcher, empty states, and sheets
  come from `src/ui/components.css` (pages opt in with `<body class="ui">`), so a new page matches without restyling
  anything. Every page follows light and dark through the theme tokens; none hard-codes colors.
- **Empty states give a next step:** what will appear there, and a button to make it happen ("Try a practice
  event").
- **One way to arrive, on every page.** Moving between pages, and between Home's views, the bar stays still, the old
  page fades out quickly (140ms), then the new one fades in as it rises 12px (380ms, ease-out), so the two never show
  through each other; the page's own background sits behind them, so dark mode never flashes white. A page opened
  fresh (a new tab, a refresh) gets the same entrance, never twice. Sections coming into view as you scroll fade
  and rise gently (500ms, 16px), and jumps to a section scroll smoothly. With reduced motion, everything just
  switches (`src/ui/app-nav.css`).
- **No second bar.** Home has no header of its own under the bar (like apple.com). My dashboard, signed in, has only a
  small Planner / Activity switch centered at the top of the page; the bar already says where you are. The admin
  dashboard keeps its five tabs in a card. Nothing appears in both.
- **Navigation stays short.** A page header holds the section name and its 3–5 pages; the account is in the bar
  above. Rarely used controls go under a "⋯" button or a small menu (the Add event page's Templates). Headers are one
  row at every width.
- **No silent detours.** A link that names a page opens that page. Signed out, My dashboard is its own page about
  signing in (what you get, Sign in, Sign up), never the home page with a note on top.
- **One accent color.** A headline's highlighted words are Google blue (lighter in dark mode), never a rainbow or
  alternating colors.
- **Phones:** the global bar keeps the logo, search, Sign in and Sign up (or the account), and the places open from
  "Menu" as a sheet; the admin dashboard's sections become a bottom tab bar with icons.
- **Dashboards follow the five-second rule:** a one-sentence headline first, alerts second, then no more than six key
  numbers before any chart.

## Screen briefs

Each surface, described the way a design prompt would: screen, elements, style, color, type, mood.

**Event card (floating on any page).** Header with an ink app mark, a mono "ADD TO GOOGLE CALENDAR" label with a
sky dot, and where the details came from; a screenshot preview; a pager for several events; a large title; a
plain-English summary with a mono "IN 12 DAYS" tag; start, end, time zone, repeat, place, category, and notes;
"Check before adding" warnings; and a footer with Cancel, Share, Add all, and an ink Add to Calendar. Calm and
organized: it should feel like confirming, not filling in a form.

- **Glass:** the card is frosted (84% surface over a 24px blur); Google blue appears only as a 3px stripe across its
  top. Everything else stays black and white.
- **Narrow cards** (a phone): Starts and Ends move above their fields so the whole date shows.
- **Motion:** it springs open (scale and blur settle with a slight overshoot) while fields arrive one after another,
  all within about 0.6s; after Add it becomes a calendar tile for the day and flies to the toolbar.
- **Unsure fields** get a soft amber underline and an "Also mentioned: …" pill that cycles the alternatives.
- **Scrub labels:** Starts/Ends have a dotted underline and an ew-resize cursor; dragging shows a time bubble.
- **After a capture** (one setting) decides whether the card shows at all: Show the card, Open Google Calendar
  (a filled-in tab), or Save straight away (with Undo). The right-click menu has one item per way of capturing.
- **One-click mode** (Google Calendar connected) makes Add save straight away, with "Open in Google Calendar
  instead" under More actions. It adds a "One-click add" chip, Calendar and Color pickers, and a reminders line; a dark glass
  "Added · Undo · Open" toast follows.

**Selection tool.** The page dims slightly; the event under the pointer gets a sky outline and an ink label naming
it ("Career Fair · Tue, Oct 20, 1:00 PM · CLICK"). After a drag, the box gets square handles and a small white
toolbar. Quiet, precise, out of the way.

**Toolbar menu.** A close button by the logo, two capture tiles (a wide blue "Pick on this page" and a square "Import
events" for an image, text, PDF, or .ics, with an arrow saying it opens a tab), the last few events added, and Home and
Dashboard at the bottom. Glass on a black-and-white base, with the Google colors as dots. A menu, not an app.

**Settings.** One huge headline ("Make it yours.") with the second line in Google blue, then grouped cards of rows
like a phone's settings: each row has a blue icon tile, a title, and one line saying what it does, then its control
(a segmented control with a sliding pill, a switch, a select, color swatches, or chips under the words). Every on/off
setting is a switch, and the whole row flips it. Choices move with the arrow keys, a chip keeps focus after it saves,
and a problem shows under its own section. On phones the control goes under the words, full width.

**Add event page.** The shared page title (two lines, the second in blue, the same size as every page's) and a
two-column workspace of glass panels: Image, Text, Syllabus, and Calendar file in the
shared segmented control on the left, with a drop zone or the text box (Templates is a small menu on its label's
line); the result on the right. The result panel shows one thing at a time: a placeholder, the event card (with no
box around it), the syllabus timeline, or "done". Stacked on narrow screens, the empty placeholder is left out.
Syllabus mode widens the right column into a timeline grouped by month, each row color-coded by kind (exam red, quiz
amber, deadline blue, day off green, lecture gray), and rows not picked turn gray but stay readable; its main button is filled (Save to Calendar when connected,
otherwise Download .ics). Welcoming and clear about privacy.

**Admin dashboard.** High-fidelity **Claymorphism**: soft, inflatable "clay" surfaces on a pale lavender canvas
(`#f4f1fa`), with a dark "clay at night" version (`#15121d`) that follows the Auto/Light/Dark setting. Candy accents:
violet `#7c3aed` (the main color and buttons), pink `#db2777`, sky `#0ea5e9`, emerald `#10b981`, and amber `#f59e0b`,
with category colors from `theme.js`. Plus Jakarta Sans, like every page (see "One type system").

- **Clay physics:** every card has a four-layer shadow (outer depth, top-left highlight, inner bounce light, inner
  rim). Cards float up on hover; buttons lift on hover and squish (`scale(0.92)`) with a pressed-in shadow when
  clicked. Inputs, the tab tray, and empty calendar days are pressed into the surface.
- **Super-rounded:** 48px for hero cards and the passcode card, 32px for cards, 20px for buttons and inputs, round
  orbs and chips. No sharp corners.
- **Glass and blobs:** cards are translucent with a backdrop blur over three slowly drifting colored blobs.
- **Tabs:** a floating clay top bar with a bouncy violet pill that slides to the chosen tab.
- **Feedback:** numbers count up, toasts confirm actions (with Undo where it makes sense), and highlights,
  stat orbs, and upcoming events link to the tab with the details.
- Text never goes lighter than `#635f69` (light) or `#a9a3b4` (dark); `tests/dashboard-colors.test.js` checks every
  text and chart color against every background. Gradient text is used only for the giant number.

**Website.** Apple-style: huge type (Plus Jakarta Sans, with page titles the same as the extension's: 800 weight,
88px, normal spacing), one idea per screen, generous space, and frosted glass. Black-and-white (light `#fbfbfd` / dark `#000000`,
following the system), with Google blue as the one accent: the headline's highlighted words, the card's stripe, and
the Wrapped number. The privacy page uses the same Plus Jakarta Sans type.

- **Scroll story:** a pinned stage over about four screens. As you scroll, the flyer's details are highlighted, the
  card slides out and fills in field by field, then shrinks into a week view where the event lands on Friday with a
  small overshoot. Bound to scroll position, so it rewinds when you scroll back.
- **Statement:** one sentence, two tones.
- **Bento grid:** nine tiles of different sizes; each plays a small animation when it scrolls into view and again on
  hover or focus (the highlight sweeps, the screenshot box draws itself, letters come into focus, the syllabus
  rows slide in, the day flies to the calendar, the QR code pops in, a dot travels to the pin, a number counts up).
- **Playground:** a big text box and a card that fills in live from the real parser, with the real Calendar link.
- **Spec sheet:** black, three giant numbers sized to their column, and a row of small facts.
- **Privacy:** a gradient lock and three plain sentences.
- **Dock:** a glass download pill that appears after the story and hides at the download section; the nav turns
  to frosted glass after scrolling, and to dark glass over the black spec sheet.

With reduced motion or without JavaScript, the page renders finished: the story's last frame, every section shown.

## Accessibility checklist

From a WCAG 2.2 review of every surface:

- **Color contrast:** every text color on every background it sits on meets AA (4.5:1), and outlines,
  focus rings, chart bars, and the main button meet 3:1, in light and dark. `tests/theme.test.js` checks each
  pair, so a color change that breaks contrast fails the tests.
- **Keyboard:** everything works without a mouse: Tab order follows the layout, arrow keys move through
  chips and pagers, Esc closes, ⌘/Ctrl+Enter adds, Enter confirms a selection.
- **Focus:** a visible 2px focus outline on every control.
- **Labels:** every field has a visible label or an `aria-label`; warnings and status use `role="status"`
  or `role="alert"` so screen readers announce them.
- **Target size:** controls are at least 24×24px (WCAG 2.5.8); the selection box's handles look small but
  have a 24px hit area.
- **Not color alone:** categories show a name next to each color dot; warnings have text, not just color.
- **Reduced motion:** respected everywhere.

## Shared utility-page layout

Settings, Saved work, Welcome, and Service status use an 860px reading width with 16px minimum side gutters. Add event keeps its wider two-column workspace. User-facing action buttons have a 44px minimum height. The popup keeps its compact layout and has no AI assistant.

`src/ui/glass-tabs.css` supplies the Home-style glass rail and soft blue selected pill for Add event, Saved work, and Settings' theme control. Preserve tab/radio semantics, arrow-key behavior, focus outlines, and reduced-motion handling.

## Shared finishing components

`src/ui/consistency.css` supplies the shared navigation selection, compact filter chips, empty-state hierarchy, toolbar surfaces, dialog spacing, and feedback styling. `SnapCal.dom.emptyState` renders empty-state copy as text with a consistent SVG icon. Drawers use theme colors. Use “Add event” for links to the creation page, and keep save/open/delete labels specific to the action they perform.
