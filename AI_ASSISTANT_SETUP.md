# AI assistant setup

The main extension pages have an optional AI assistant in the bottom-right corner for extracting events, proposing study sessions, and asking about missing details. It creates proposals only; it cannot read or change Calendar itself. Selected proposals open the existing editable review cards, which handle Google Calendar access, validation, duplicate/conflict checks, and Undo.

The toolbar popup does not include the assistant. The blue sparkle icon on the main pages opens a compact panel without leaving the current page. Collapse it to keep your draft on that page; navigating to another page starts a fresh assistant. Selected proposals are reviewed inside the panel.

## Enable live responses

Use your existing Cloudflare Worker. From `server/`:

```sh
npx wrangler d1 execute gcal-add-event-usage --remote --file=migrations/0005_ai_usage.sql
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```

Enter the Gemini key only at Wrangler's secret prompt. Never put it in the extension, Git, or a chat message. These commands change the hosted backend and are provided for the owner to run; they were not executed during integration.

`server/wrangler.toml` sets `AI_MODEL` to the model documented in Google's current Interactions API examples. Set this to a model available to your Gemini project if needed. AI starts as an owner-only preview through `AI_ALLOWED_EMAILS`. Broader access has not been enabled; agree on the rollout audience and budget before changing this restriction.

## Limits and privacy

- Each request needs verified Google sign-in and explicit approval to send the selected text.
- Source limit: 20,000 characters; output limit: 20 events. One bounded model request per proposal, no autonomous tool loop.
- Rate limit: 5 requests per minute per account (per Cloudflare location).
- D1 atomically limits each account to 20 requests per UTC day, and all accounts together to `AI_DAILY_REQUEST_LIMIT` (100 by default). Failed provider calls count toward the budget. Requests are a usage bound, not a dollar guarantee; set billing alerts/limits in the provider project as well.
- Stored: account ID, date, and request count only, cleaned up after seven days by the existing scheduled task. No prompt or proposal is written to D1. Gemini is called with `store:false`; the provider's separate data handling terms still apply.
- The backend never forwards the user's Google access token to Gemini. Only selected source text, task, current date in the selected time zone, time zone, numeric-date preference, and default duration are model context. Files/OCR/PDF extraction stay local.
- AI preserves explicit event time zones rather than replacing them with the device's zone. Ambiguous dates/zones require clarification. An assumed duration must be disclosed in the proposal; explicit end times take precedence.
- Refusals, ambiguity, provider failures and cancellation do not save events. Generated text is rendered as text, not HTML. Calendar mutations go through the existing review flow after explicit user action.

## Before public release

Run `npm run check` and the Playwright AI tests. Then test a live request using an allowed account, an ambiguous date, a syllabus, cancellation, quota exhaustion, and a real Calendar save with Undo. Provider calls in automated tests are mocked. Confirm the model's availability, project billing, deployed database migration, and current Gemini data policies before inviting users.

References:

- https://ai.google.dev/gemini-api/docs/interactions-overview
- https://ai.google.dev/gemini-api/docs/structured-output
- https://ai.google.dev/gemini-api/docs/api-key
