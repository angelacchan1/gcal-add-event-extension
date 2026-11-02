# Account and AI readiness review — November 2, 2026

**Login behavior was subsequently updated:** explicit Sign in/Sign up now use a Google account chooser and require the additional [Web OAuth client setup](GOOGLE-ACCOUNT-CHOOSER-SETUP.md). The older readiness results below describe the preceding review.

The local implementation exists. Live Google authentication has not been tested with the owner's installed extension, and live AI is blocked by the currently deployed backend.

## Verified deployment state

- The configured Worker is reachable: an unauthenticated `GET /v1/auth/me` returns 401 with “Sign in with Google.” This confirms the route exists, not that an actual Google account can sign in.
- An unauthenticated `POST /v1/ai/plan` with an empty JSON object returns 404 with “Not found.” The configured deployment does not currently expose the local AI route. No credentials, event text, or paid model request were sent for this check.
- Local manifest and Worker configuration use the same public Google OAuth client ID.
- The manifest's existing public key gives extension ID `gmhopmfkaekljlpkpmkkehdpfnlmkckc`. Google Cloud's Chrome extension OAuth client must be configured for that exact ID; the Cloud Console setting cannot be verified from repository files.
- GitHub has six commits beyond the local HEAD, covering branding, popup simplification and OCR/capture improvements. They were fetched and inspected, but not merged into this working tree.

## Changes made locally

- Google outages, rate limiting, unreadable replies and network failures return a temporary-service error instead of invalidating an otherwise valid session.
- Repeated sign-in clicks within a page share one Google prompt; missing-token replies and client configuration errors have clearer handling.
- Before account requests, Chrome can silently renew cached tokens. A renewed token is verified against the original account before a pending save can proceed. Sign-out during renewal cancels that work.
- AI receives the saved numeric-date preference and default duration. Relative dates use the selected time zone's current day.
- AI can preserve each source event's explicit time zone. Invalid zones are rejected; the user's preferred zone is the fallback.
- Consent, bounded requests, account isolation, owner-only AI access, editable review and explicit Calendar saving remain in place.

## Finish Google sign-up/sign-in

1. Reload the unpacked extension at `chrome://extensions` and confirm its ID matches the value above.
2. In Google Cloud, check that the configured OAuth client is a Chrome extension client with that ID. Check the consent screen's audience and test-user list while the project is in Testing.
3. Click Sign up in the installed extension. Approve Google authentication, confirm Personalize opens, then save a profile. Sign out and use Sign in; the same account should reopen its dashboard.
4. Test a second account, cancellation, sign-out in another tab, and denied admin access for a non-admin account.
5. Test Calendar connection separately. Dashboard sign-in uses identity scopes; one-click Calendar saving additionally requires the enabled Calendar API and Calendar permissions.

Sign up uses Google identity plus the Personalize step. It is not an email/password registration service. See [Google sign-in setup](GOOGLE-SIGN-IN-SETUP.md) for the exact Cloud Console and deployment steps.

## Finish live AI

From `server/`, the owner needs to apply the AI usage migration, install a Gemini API key using Wrangler's secret prompt, and deploy the Worker:

```sh
npx wrangler d1 execute gcal-add-event-usage --remote --file=migrations/0005_ai_usage.sql
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```

These commands were not executed in this review. The deployment's secret inventory, provider billing and model entitlement have not been verified. Never put the key in client code, Git, or chat.

After deployment, test an approved account with an explicit date/time/zone, an ambiguous numeric date, a PDF or image, cancellation, a provider failure and a reviewed Calendar save with Undo. The model automatically reads approved text and proposes details; it does not silently upload captures or save events without review. See [AI setup](AI_ASSISTANT_SETUP.md).

## Validation limits

Repository checks passed: lint, formatting, type checking, all 564 unit tests, and dependency licenses. The full desktop/mobile browser run passed 251 tests with 9 intentional skips (optional OCR languages and desktop-only interactions). The local parser's existing accuracy fixtures passed 221/221 assertions.

Automated account and model tests use fixtures/mocks. Local parser accuracy fixtures measure regression coverage, not guaranteed accuracy on arbitrary flyers or syllabi. Passing these checks does not replace the live Google and Gemini tests above.

Current Gemini references: [model documentation](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash) and [Interactions structured-output migration](https://ai.google.dev/gemini-api/docs/migrate-to-interactions).
