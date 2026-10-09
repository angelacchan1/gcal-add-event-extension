# Accessibility release checks

Automated browser tests cover layout, keyboard interactions, field-error associations and reduced motion. They do not prove full accessibility. Complete this manual checklist before release and record browser/OS, date and tester.

- Keyboard only: reach every action; navigate tabs and selects; close dialogs with Escape; confirm focus returns to the opener and never becomes trapped in hidden panels.
- VoiceOver (macOS) and NVDA (Windows): read labels, destination account/calendar, draft-recovery status, progress and field errors. A visual-only pass is insufficient.
- Zoom: test 200% and 400%, a 320px-wide viewport, long event titles/locations and large default text. Confirm review and save controls remain reachable without horizontal page scrolling.
- Contrast: check light/dark surfaces, error text, focus rings, disabled states, blue buttons and progress indicators. Do not encode success/failure by color alone.
- Reduced motion: essential content and receipts must remain visible when all motion is disabled. Check the system preference and the existing product motion toggle.
- Dynamic content: interrupt and resume a batch, disconnect Calendar during review, cause a validation error, and retry after going offline. Status changes must be announced without stealing focus.
- Native inputs: verify date/time fields with browser locale and screen readers. The 12/24-hour preference controls summaries; native input chrome follows the browser locale.

No manual screen-reader certification has been recorded by this checklist itself.
