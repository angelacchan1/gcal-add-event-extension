# UI consistency review

Reviewed October 26, 2026. The scope includes all 10 visible HTML pages, plus the About, Support, Planner, and Activity views within the extension homepage. Each route is checked on desktop and mobile in light and dark mode. The offscreen OCR document is a background worker surface with no visible interface.

| Page or view    | Review and changes                                                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Extension Home  | Preserved the blue glass showcase, Download now action, and shared navigation.                                                                                  |
| About           | Checked the shared font, title, content links, and mobile wrapping.                                                                                             |
| Support         | Checked search, disclosures, shared navigation, and mobile wrapping.                                                                                            |
| Planner         | Checked calendar/list layout, action sizing, tab selection, and responsive navigation. Shared user-page buttons now use pill corners and a 44px minimum height. |
| Activity        | Checked chart layout, date controls, headings, and account navigation. Shares the user-page button treatment.                                                   |
| Add event       | Uses the Home-style glass tab rail and blue selected pill. Preserved keyboard navigation, two-column desktop layout, and stacked mobile inputs.                 |
| Saved work      | Home-style section selector and shared 860px content width. Primary actions use theme-aware Google blue.                                                        |
| Settings        | Matched Saved work's 860px width and gutters. Theme selection uses the shared glass rail. Primary actions use theme-aware Google blue.                          |
| Welcome         | Shared title, cards, reading width, blue primary action, and 44px action sizing.                                                                                |
| Admin dashboard | Checked access gate, navigation, compact filters, charts, menus, and mobile bottom navigation. Preserved its dense analytics layout.                            |
| Service Status  | Added the missing shared page shell, 860px content width, grouped sections, neutral cards, consistent title, and primary/secondary buttons.                     |
| Toolbar popup   | Preserved its compact layout and removed AI. Primary actions now use the same theme-aware Google blue.                                                          |
| Public homepage | Matched the Download now button to the blue action palette. Checked navigation, responsive layout, and theme.                                                   |
| Privacy         | Replaced the old fixed dark/amber appearance with neutral light/dark surfaces, blue links/actions, the shared logo, and consistent heading weights.             |

## Shared rules

- Plus Jakarta Sans is the shared interface typeface; code and shortcut hints can use monospace.
- Utility pages use an 860px reading width with 16px minimum side gutters. Add event and calendar/analytics views retain wider layouts for their content.
- User-page action buttons use pill corners and a 44px minimum height.
- Main actions use Google blue with contrasting text in both themes.
- Add event, Saved work, and Settings theme selection share the glass rail and soft blue selection from Home.
- Reading panels use quiet solid/neutral surfaces; floating navigation and selectors use glass.
- Keyboard focus remains visible, and motion respects reduced-motion preferences.
- The assistant stays on the main extension pages and is absent from the toolbar popup.

## Completed second consistency pass

1. Capture-details drawers use shared theme colors in light and dark mode, with a compact heading and a top-right close control.
2. Planner/Activity and Admin navigation use Home-style soft-blue selection pills. Admin retains its mobile bottom navigation.
3. Category and period filters use one compact pill family with theme-aware selected colors; category dots retain their meanings.
4. Planner, saved-calendar events, Activity history, and Saved work use the shared `dom.emptyState` structure. Admin's empty panel uses the same visual hierarchy.
5. Saved-work and analytics toolbars share field sizing, spacing, neutral surfaces, and responsive wrapping. Admin activity search, capture, and order controls have visible labels.
6. Ordinary dialogs share heading sizes, 24px content padding, rounded corners, and right-aligned actions. Fullscreen presentations and the command palette keep their specialized layouts.
7. Floating save confirmations share neutral surfaces, typography, borders, and shadows. Inline feedback uses the same type scale while staying next to its action. Existing timing and Undo behavior are preserved.
8. The Planner recap action is secondary; Add event is the main creation action.
9. Equivalent navigation/creation links use “Add event.” Validation copy and distinct save/open/delete actions retain their specific meanings.

Browser checks use simulated accounts and service responses. They verify layout and interactions, not live Google or AI provider behavior.

## Form-control follow-up

Single-choice dropdowns use an inset arrow and reserve space between their text and the arrow. This applies to Settings, saved-work filters, Activity filters, and the event-review card, including its isolated styles. Native select behavior remains available to keyboards and assistive technology; forced-colors mode uses the system arrow.

Settings and Privacy switches use a compact 48×28px track within a 44px-high target. Shared text-field minimum heights and padding are reset for checkbox/radio inputs, including syllabus and local-data controls. The switch thumb remains centered and inside the track in either state.
