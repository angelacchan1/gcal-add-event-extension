# Design system

The look of every surface: the event card and selection tool on web pages, the toolbar popup, the
"Add from an image or text" page, the admin dashboard, and the website.

**In one line:** quiet and precise. Neutral ink and white, Geist type with small mono labels, hairline borders,
and one light sky-blue accent for what's selected or in focus.

## Type

| Role                         | Font               | Style                                                                  |
| ---------------------------- | ------------------ | ---------------------------------------------------------------------- |
| Text, titles, buttons        | **Geist**          | 13.5–14px body; titles 22–80px at weight 600 with tight letter-spacing |
| Small labels, numbers, hints | **Geist Mono**     | 10.5–12px, uppercase, letter-spacing 0.08em, muted color               |
| Fallback (other alphabets)   | the system UI font | SF Pro on Mac, Segoe UI on Windows                                     |

Geist and Geist Mono are free under the SIL Open Font License. They're **bundled inside the extension**
(`vendor/fonts/`, about 85 KB for Latin and Latin Extended) and the website (`site/assets/fonts/`), so no page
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

| Role                        | Light                                                  | Dark                  | Used for                                               |
| --------------------------- | ------------------------------------------------------ | --------------------- | ------------------------------------------------------ |
| `bg`                        | `#f6f7f9`                                              | `#0b0c0f`             | page background                                        |
| `surface`                   | `#ffffff`                                              | `#131519`             | cards, panels, inputs                                  |
| `surface-muted`             | `#f3f4f6`                                              | `#1a1d22`             | the summary, pagers, table headers, hover fills        |
| `text`                      | `#0b0d12`                                              | `#eceef2`             | main text                                              |
| `text-secondary` / `-muted` | `#3b404a` / `#5c626e`                                  | `#bcc1cb` / `#959ba7` | supporting text, labels                                |
| `primary` + `on-primary`    | `#0b0d12` + `#ffffff`                                  | `#f2f3f5` + `#0b0c0f` | the main button, labels on the page, the featured tile |
| `accent`                    | `#38bdf8`                                              | `#38bdf8`             | dots, the selection outline, selected chips, progress  |
| `accent-strong`             | `#0369a1`                                              | `#7dd3fc`             | links and accent text                                  |
| `accent-soft` / `-softer`   | `#e0f2fe` / `#f0f9ff`                                  | `#0e2a3b` / `#0f1d27` | selected chips, "in 12 days", sample tags              |
| `field-border`              | `#868c97`                                              | `#6f7682`             | input outlines                                         |
| `focus`                     | `#0284c7`                                              | `#7dd3fc`             | focus rings                                            |
| `series`                    | `#0284c7`                                              | `#38bdf8`             | chart bars                                             |
| category colors             | fixed, color-blind-safe palette, same order everywhere |                       | category dots and charts                               |

The main button is ink (white in dark mode), not blue: it reads as the one clear action, and the sky blue stays
an accent. To make the button sky blue again, change `primary`, `primaryHover`, and `onPrimary` in `theme.js`.

## Rules

- **One accent, used small:** a 6px dot before a label, the selection outline, a selected chip, a link, a focus
  ring, chart bars. Never a filled banner or header.
- **No gradients, no glows.** Depth comes from hairline borders and one soft shadow on floating surfaces.
- **Labels are mono:** Geist Mono, 10.5–12px, uppercase, letter-spacing 0.08em, muted.
- **Headings are big and tight:** weight 600, letter-spacing from −0.02em (small) to −0.05em (the site's hero).
- **Shape:** corners from `RADII` in `theme.js`: 6px (tags), 8px (buttons, fields), 12px (panels), 16px
  (the card, dialogs). Chips and dots are round.
- **Motion:** short (150–220 ms), and turned off when the system asks for reduced motion.

## Screen briefs

Each surface, described the way a design prompt would: screen, elements, style, color, type, mood.

**Event card (floating on any page).** Header with an ink app mark, a mono "ADD TO GOOGLE CALENDAR" label with a
sky dot, and where the details came from; a screenshot preview; a pager for several events; a large title; a
plain-English summary with a mono "IN 12 DAYS" tag; start, end, time zone, repeat, place, category, and notes;
"Check before adding" warnings; and a footer with Cancel, Add all, and an ink Add to Calendar. Calm and organized:
it should feel like confirming, not filling in a form.

**Selection tool.** The page dims slightly; the event under the pointer gets a sky outline and an ink label naming
it ("Career Fair · Tue, Oct 20, 1:00 PM · CLICK"). After a drag, the box gets square handles and a small white
toolbar. Quiet, precise, out of the way.

**Toolbar menu.** Two choices as rows (the main one with an ink icon), a quick-add field, a tip, and footer links.
A menu, not an app.

**Image and text page.** A mono eyebrow, a large heading, and a two-column workspace: a drop zone or text box on the
left, the event card on the right. Welcoming and clear about privacy.

**Admin dashboard.** High-fidelity **Claymorphism**: soft, inflatable "clay" surfaces on a pale lavender canvas
(`#f4f1fa`), with a dark "clay at night" version (`#15121d`) that follows the Auto/Light/Dark setting. Candy accents:
violet `#7c3aed` (the main color and buttons), pink `#db2777`, sky `#0ea5e9`, emerald `#10b981`, and amber `#f59e0b`,
with category colors from `theme.js`. **Nunito** (weights up to 900) for headings and numbers, **DM Sans** for text,
both bundled in `vendor/fonts/`.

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

**Website.** A dark "label" style, interactive and bold. Ground `#0a0c0e`, bone ink `#ede7dc`, and two accents
taken from the hero photo: amber `#e8913c` (the events page) and sky `#38bdf8` (the extension's card). The accents
stay in type, dots, and rules, never filled areas. **Syne** (a wide display face, SIL Open Font License, served from
`site/assets/fonts/`) for headings; Geist for text, with small labels uppercase at 0.14em tracking.

- **Portal hero:** a sticky stage where two panels part as you scroll, uncovering a real screenshot of the
  extension; the wordmark grows while its tracking tightens and its halves travel to the edges. Everything is
  bound to scroll position, so it closes again when you scroll back up.
- **Statement:** one sentence with an amber phrase, an outlined numeral, and a flyer disc that drifts and turns
  with scroll.
- **Ways in:** a deck of real screenshots you can throw aside by dragging, or flip with ← → (and the dots).
- **What's inside, What it reads:** hairline-ruled rows and a table of real parser results (checked against the
  parser; no invented numbers, quotes, or badges).
- **Close:** install steps, buttons, and the wordmark cropped by the bottom of the page.

With reduced motion or without JavaScript, the page renders finished: the portal open, every section shown, and
the deck as a grid. Only the deck cards have a drop shadow.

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
