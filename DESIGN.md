# Design system

The look of every surface: the event card and selection tool on web pages, the toolbar popup, the
"Add from an image or text" page, the admin dashboard, and the website.

**In one line:** light, calm, and quiet. White surfaces, hairline borders, and one light sky-blue accent.

## Colors

All colors live in [`src/ui/theme.js`](src/ui/theme.js), with a light and a dark value each. Surfaces
follow the system theme unless the admin picks Light or Dark in the dashboard. The website keeps a copy
of the same values in `site/site.css`, because it's deployed on its own.

| Role                        | Light                                                  | Dark                  | Used for                                                     |
| --------------------------- | ------------------------------------------------------ | --------------------- | ------------------------------------------------------------ |
| `bg`                        | `#f5f8fc`                                              | `#0b1120`             | page background                                              |
| `surface`                   | `#ffffff`                                              | `#111a2b`             | cards, panels, inputs                                        |
| `surface-muted`             | `#f2f6fb`                                              | `#17223a`             | footers, pagers, hover fills                                 |
| `text`                      | `#0f172a`                                              | `#e8eef7`             | main text                                                    |
| `text-secondary` / `-muted` | `#3d4a5f` / `#5a677b`                                  | `#c0cad9` / `#98a5ba` | supporting text, labels                                      |
| `accent`                    | `#38bdf8`                                              | `#38bdf8`             | the sky rule on top of cards, dots, outlines, selected chips |
| `accent-strong`             | `#0369a1`                                              | `#7dd3fc`             | links and accent text                                        |
| `accent-soft` / `-softer`   | `#e0f2fe` / `#f0f9ff`                                  | `#0c2d45` / `#0e2236` | tinted areas (summary, featured tile)                        |
| `primary` + `on-primary`    | `#38bdf8` + `#082f49`                                  | `#7dd3fc` + `#082f49` | the main button (dark text on light blue)                    |
| `field-border`              | `#8594a9`                                              | `#6b7a93`             | input outlines                                               |
| `focus`                     | `#0284c7`                                              | `#7dd3fc`             | focus rings                                                  |
| category colors             | fixed, color-blind-safe palette, same order everywhere |                       | category dots and charts                                     |

The old royal blue (`#2563eb`) and the navy gradient banners are gone. White text on light blue fails
contrast, so the main button uses dark navy text instead.

## Rules

Taken from the reference style specs:

- **One accent, used small:** as a 3px rule on top of a card, a dot, a link, an outline, or a selected
  state. Never as a filled banner or header.
- **No gradient banners, no glows.** Depth comes from hairline borders and one soft, wide shadow on
  floating surfaces (the card, panels).
- **Labels are small and quiet:** 11px, bold, uppercase, letter-spacing 0.08–0.1em, muted color.
- **Titles are big:** the event title reads like Google Calendar's own (20px, underlined field).
- **Type:** the system UI font (SF Pro on Mac, Segoe UI on Windows). No web fonts, so nothing loads from
  the network on the pages you visit.
- **Shape:** 18px corners on cards, 10–14px on fields and buttons, pills for chips and badges.
- **Motion:** short (150–220 ms), and turned off when the system asks for reduced motion.

## Screen briefs

Each surface, described the way a design prompt would: screen, elements, style, color, type, mood.

**Event card (floating on any page).** Header with the app mark, an "ADD TO GOOGLE CALENDAR" label, and
where the details came from; a screenshot preview; a pager for several events; the title; a plain-English
summary; start, end, time zone, repeat, place, category, and notes; "Check before adding" warnings; and a
footer with Cancel, Add all, and Add. White card, hairline border, soft shadow, a thin sky rule on top.
Sky-tinted summary, outlined fields, pill category chips. Calm and organized: it should feel like
confirming, not filling in a form.

**Selection tool.** The page dims slightly; the event under the pointer gets a sky outline and a white pill
naming it ("Career Fair · Tue, Oct 20, 1:00 PM · Click"). After a drag, the box gets handles and a small
white toolbar. Quiet, precise, out of the way.

**Toolbar menu.** Three choices as cards (the main one sky-tinted), a quick-add field, a tip, and footer
links. Light and simple: a menu, not an app.

**Image and text page.** A centered workspace: a drop zone (dashed outline, sky tint) or text box on the
left, the event card on the right. Welcoming and clear about privacy.

**Admin dashboard.** Number tiles (the first tinted with a sky rule), charts in the category palette and
a sky-blue series, filters as segmented controls and chips. Professional and readable at a glance.

## Accessibility checklist

From a WCAG 2.2 review of every surface:

- **Color contrast:** every text color on every background it sits on meets AA (4.5:1), and outlines,
  focus rings, and chart bars meet 3:1, in light and dark. `tests/theme.test.js` checks each pair, so a
  color change that breaks contrast fails the tests.
- **Keyboard:** everything works without a mouse: Tab order follows the layout, arrow keys move through
  chips and pagers, Esc closes, ⌘/Ctrl+Enter adds, Enter confirms a selection.
- **Focus:** a visible 2px focus outline on every control.
- **Labels:** every field has a visible label or an `aria-label`; warnings and status use `role="status"`
  or `role="alert"` so screen readers announce them.
- **Target size:** controls are at least 24×24px (WCAG 2.5.8); the selection box's handles look small but
  have a 24px hit area.
- **Not color alone:** categories show a name next to each color dot; warnings have text, not just color.
- **Reduced motion:** respected everywhere.
