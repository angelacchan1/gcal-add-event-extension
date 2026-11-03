# AI assistant setup

The main extension pages have an AI assistant in the bottom-right corner for extracting events, proposing study sessions, and asking about missing details. It creates proposals only; it cannot read or change Calendar itself. Selected proposals open the existing editable review cards, which handle Google Calendar access, validation, duplicate/conflict checks, and Undo.

The toolbar popup does not include the assistant. The blue sparkle icon on the main pages opens a compact panel without leaving the current page. Collapse it to keep your draft on that page; navigating to another page starts a fresh assistant. Selected proposals are reviewed inside the panel.

## Enable live responses

Use your existing Cloudflare Worker. From `server/`:

```sh
npx wrangler d1 execute gcal-add-event-usage --remote --file=migrations/0005_ai_usage.sql
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```

Enter the Gemini key only at Wrangler's secret prompt. Never put it in the extension, Git, or a chat message. These commands change the hosted backend and are provided for the owner to run; they were not executed during integration.

`server/wrangler.toml` sets `AI_MODEL` to `gemini-3.6-flash`, an Interactions-compatible alternative selected after repeated HTTP 503 responses from `gemini-3.8-flash`. This configuration change still requires a successful live proposal to confirm availability for your project. Set this to a model available to your Gemini project if needed. AI starts as an owner-only preview through `AI_ALLOWED_EMAILS`. Broader access has not been enabled; agree on the rollout audience and budget before changing this restriction.

## Limits and privacy

- Each request needs verified Google sign-in. Capturing or starting extraction sends selected text automatically; there is no approval dialog.
- Source limit: 20,000 characters; output limit: 20 events. At most two model attempts per proposal: one request plus one retry after HTTP 503, sharing a 10-second response-header deadline. No autonomous tool loop.
- Rate limit: 5 requests per minute per account (per Cloudflare location).
- D1 atomically limits each account to 20 requests per UTC day, and all accounts together to `AI_DAILY_REQUEST_LIMIT` (100 by default). Failed provider calls count toward the budget. The daily counters count proposal requests; an automatic retry may make a second provider call. Requests are a usage bound, not a dollar guarantee; set billing alerts/limits in the provider project as well.
- Stored: account ID, date, and request count only, cleaned up after seven days by the existing scheduled task. No prompt or proposal is written to D1. Gemini is called with `store:false`; the provider's separate data handling terms still apply.
- The backend never forwards the user's Google access token to Gemini. Only selected source text, task, current date in the selected time zone, time zone, numeric-date preference, and default duration are model context. Files/OCR/PDF extraction stay local.
- AI preserves explicit event time zones rather than replacing them with the device's zone. Ambiguous dates/zones require clarification. Missing end times stay blank and require a user choice before saving or exporting; explicit end times take precedence.
- Refusals, ambiguity, provider failures and cancellation do not save events. Generated text is rendered as text, not HTML. Calendar mutations go through the existing review flow after explicit user action.

## Before public release

Run `npm run check` and the Playwright AI tests. Then test a live request using an allowed account, an ambiguous date, a syllabus, cancellation, quota exhaustion, and a real Calendar save with Undo. Provider calls in automated tests are mocked. Confirm the model's availability, project billing, deployed database migration, and current Gemini data policies before inviting users.

References:

- https://ai.google.dev/gemini-api/docs/interactions-overview
- https://ai.google.dev/gemini-api/docs/structured-output
- https://ai.google.dev/gemini-api/docs/api-key

## Capture and review

Screenshot, highlighted text, image and local import cards offer **Review source with AI**. This opens the floating assistant with captured text passed through device-only session storage; it does not send the text to Gemini automatically. The user selects Generate proposal to send composer text; there is no separate approval checkbox. The source handoff is consumed once and expires after ten minutes. Images and PDFs attached inside the assistant are first read locally with OCR/text extraction. Calendar files retain their structured local import path.

AI proposals and local captures use the same editable review card. Calendar tabs carry a signed-in account hint and show an account-verification reminder; Google controls the active account in its own page. Direct API saves reject a mismatch between the app sign-in and the connected Calendar identity. Custom category names belong to extension records, not Google Calendar's calendar list.

## Gemini-first extraction

Screenshots, highlighted text, image/text imports, pasted sources, syllabus PDFs/images, and class schedules now use the same Gemini extraction service. OCR and PDF decoding stay on-device; starting extraction automatically sends its extracted text without an approval dialog. No local-parser fallback substitutes a guessed title after an AI error. Page-wide metadata and OCR headline heuristics do not overwrite Gemini proposals. `.ics` files retain lossless structured import, including recurrence and exceptions; editing and export do not invoke a model.

Verified sign-in and the existing AI preview allowlist remain required. The current limits remain 20,000 source characters, 20 events per proposal, 20 proposal requests per account per UTC day, and 100 globally. These are not expanded by enabling more capture types. Split longer sources; do not assume every date in a long syllabus was extracted. Questions or missing titles/dates stop the flow for clarification. Existing After a capture preferences still control review, Calendar tabs, or direct saving. The default remains review first.

## Automatic extraction update

Starting a capture or import now sends its extracted text to Gemini immediately, without an approval dialog. The assistant's Generate proposal action also needs no separate consent checkbox. The server's consent field remains an internal API requirement supplied by these user-initiated actions. Concurrent identical extraction calls on the same page share an in-flight request; no source or result cache is persisted. Theme and Calendar status loading run alongside extraction. Input limits, ambiguity checks, account-change guards, and Calendar save preferences remain in place.

Missing end times are preserved through Gemini validation, draft recovery, and review. A capture with an unknown end returns to review even if automatic saving is enabled. Local default-duration settings do not overwrite Gemini-derived times. The extraction status spinner remains fixed on-screen while the request is pending, including during scrolling.

Notes retain only facts supplied in the selected source. Capture cards do not show a generic AI-suggestion notice; actionable warnings such as missing end times remain. Web captures prepend their actual page URL to Notes without a second model request. Functional query parameters are retained, while common tracking and sign-in parameters are removed. Captures do not fetch or claim to verify external webpage content beyond what was selected.

Short extraction requests (up to 4,000 characters) use Gemini’s `low` thinking level to target lower latency. Longer extraction, study planning, and clarification keep `medium`. Provider response times and accuracy still require real-account testing; automated provider calls are mocked. The loading panel uses larger text and spinner, an 88px minimum height, and a fixed position below the top edge.
