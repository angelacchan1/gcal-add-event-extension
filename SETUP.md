# Owner setup

Everything only the project owner can do: Google sign-in, the account server, one-click add, the AI assistant, and
releasing to everyone. Teammates who only install and test the extension need [TEAMMATE-SETUP.md](TEAMMATE-SETUP.md)
instead.

Secrets (the Web client secret, the Gemini key) go only into Wrangler's secret prompt. Never put them in the
extension, the repository, a command line, or a chat message.

1. [Give every teammate the same extension ID](#1-give-every-teammate-the-same-extension-id)
2. [Create the Chrome Extension OAuth client](#2-create-the-chrome-extension-oauth-client)
3. [Deploy the account server](#3-deploy-the-account-server)
4. [Connect the extension](#4-connect-the-extension)
5. [Turn on Google's account chooser](#5-turn-on-googles-account-chooser)
6. [Turn on one-click add (optional)](#6-turn-on-one-click-add-optional)
7. [Turn on the AI assistant](#7-turn-on-the-ai-assistant)
8. [Release to general users](#8-release-to-general-users)
9. [Publish on the Chrome Web Store](#9-publish-on-the-chrome-web-store)

## How sign-in works

The code is implemented but login stays locked until steps 1–5 are complete. Only `angelacchan1@gmail.com` is
configured as an admin, on the server. Other verified Google accounts get their own personal dashboard.

Sign up and Sign in both use Google authentication. Sign up additionally opens the dashboard's Personalize step; this
app does not create separate password accounts. Explicit Sign in and Sign up use Google's account chooser (step 5).
The Chrome Extension client (step 2) is still needed for Calendar access, but by itself it no longer configures
explicit dashboard login.

Chrome silently renews cached tokens before account requests. A changed Google identity requires explicit
sign-out/sign-in before another account can receive a pending save. Temporary Google outages preserve the existing
local session.

## 1. Give every teammate the same extension ID

In the project terminal, run:

```bash
node scripts/configure-google-auth.js --init-key
```

This adds a public key to `manifest.json` and prints the extension ID. Keep that key in the shared repo. Changing an
already-loaded extension's ID can create a separate installation with separate local settings; keep the old folder
until you have confirmed setup. Old browser-local event history is not automatically assigned to a Google account.

## 2. Create the Chrome Extension OAuth client

1. Sign in to [Google Cloud Console](https://console.cloud.google.com/) as the owner. Create or select a project.
2. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview). Complete the app's branding, contact
   email, and audience setup.
3. For testing, choose an external audience and add your teammates' Google email addresses as test users. Include
   `angelacchan1@gmail.com`.
4. In **Data Access**, configure the identity scopes `openid`, `email`, and `profile`. Dashboard sign-in needs nothing
   else; optional one-click add needs two Calendar scopes (step 6).
5. Open [Clients](https://console.cloud.google.com/auth/clients), click **Create client**, and choose **Chrome
   Extension**.
6. Enter a client name and the extension ID printed in step 1. Create it and note its **Client ID**. A client secret
   is not needed in the extension.

Official reference: [Chrome OAuth setup](https://developer.chrome.com/docs/extensions/how-to/integrate/oauth).

## 3. Deploy the account server

1. Create or sign in to [Cloudflare](https://dash.cloudflare.com/).
2. In a terminal in this project's `server` folder, run:

   ```bash
   npx wrangler login
   npx wrangler d1 create gcal-add-event-usage
   ```

3. Put the returned database ID in `server/wrangler.toml` in place of `PASTE-YOUR-DATABASE-ID-HERE`.
4. In the same file, set `GOOGLE_CLIENT_ID` to the client ID from step 2. `ADMIN_EMAILS` is already set to
   `angelacchan1@gmail.com`; only change it when intentionally authorizing another admin.
5. Apply the schema and deploy:

   ```bash
   npx wrangler d1 execute gcal-add-event-usage --remote --file=schema.sql
   npx wrangler deploy
   ```

6. Note the deployed HTTPS Worker URL. Applying `schema.sql` also creates the new account-events table for an existing
   usage deployment.

### Upgrade an existing deployment for registration and Remember me

From the `server` folder, apply the migration before deploying:

```sh
npx wrangler d1 execute gcal-add-event-usage --remote --file=migrations/0006_account_sessions.sql
npx wrangler deploy
```

The migration backfills returning identities that already have account event metadata. Legacy identities with no
server records cannot be inferred retroactively; their first login after this upgrade establishes registration. No
existing event history is deleted. Reload the extension after deployment.

## 4. Connect the extension

From the project root, run, replacing both example values with yours:

```bash
node scripts/configure-google-auth.js --client-id YOUR-CLIENT-ID.apps.googleusercontent.com --server https://YOUR-WORKER.workers.dev
```

Format the generated files with `npx prettier --write manifest.json src/lib/auth-config.js`, then reload the extension
at `chrome://extensions`. Share the configured source files, including the public manifest key, with teammates.

Check all of these before considering login live (after step 5):

- Signed out: the extension opens to the public product Overview, About, and Support pages, with a Privacy link and
  Sign in and Admin at the top right. Dashboard and Activity are unavailable until Google sign-in, even through a
  direct URL. The admin dashboard remains behind verified admin login.
- Sign in as a teammate: My dashboard opens; Admin access is denied, including when visiting its URL directly.
- Sign in as `angelacchan1@gmail.com`: Admin opens, with the existing local passcode as an additional lock.
- Sign out: the personal dashboard clears personal data and returns to the public product Overview; the admin
  dashboard returns to login.
- Two different Google accounts: each sees only its own account event metadata and local account preferences.
- Expired or forged tokens: protected server endpoints return 401; a normal user requesting admin stats receives 403.

New events sent while signed in are associated with that Google account. The server stores the account's Google
subject ID and event date/category/capture metadata; it never stores event titles, screenshots, locations, or times.
Names and personal preferences remain local, keyed by account. Signed-out captures remain local and do not get
assigned to an account later.

The local extension code and local storage can be inspected by whoever controls the computer. The access boundary for
account data and admin server statistics is server-side authorization, not hiding links or the old local passcode.

## 5. Turn on Google's account chooser

Sign in and Sign up use Google's authorization page with `prompt=select_account` on every click. An already-open
sign-in request is shared so repeated clicks do not open duplicate windows. Existing signed-in pages do not repeatedly
launch Google. There is no fallback to automatic Chrome-profile sign-in if this setup is missing.

The chooser uses an authorization code with S256 PKCE and a random callback state. The Worker exchanges the code with
Google and verifies the resulting access token before establishing the account. The client secret stays in the
Worker. The Chrome Extension client from step 2 remains available for optional Calendar access and legacy sessions.

1. Open [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients) in the same project as your
   Chrome Extension client.
2. Select **Create client → Web application**. Name it **GCal account chooser**.
3. Under **Authorized redirect URIs**, add exactly:

   ```text
   https://gmhopmfkaekljlpkpmkkehdpfnlmkckc.chromiumapp.org/google
   ```

   This URI has no trailing slash. It is the callback generated by the installed extension. Do not replace the
   Chrome Extension client or put this Web client into the manifest's `oauth2.client_id`.

4. Create the client. Copy its **Client ID** into `[vars]` in `server/wrangler.toml`:

   ```toml
   GOOGLE_WEB_CLIENT_ID = "YOUR-NEW-WEB-CLIENT-ID.apps.googleusercontent.com"
   ```

5. Keep `GOOGLE_EXTENSION_IDS` set to `gmhopmfkaekljlpkpmkkehdpfnlmkckc`. If a published extension has a different ID,
   explicitly add its ID to this comma-separated allowlist and register its exact `/google` redirect on the Web client
   too.
6. Store the new Web client's **Client secret** in Cloudflare using the secret prompt:

   ```sh
   cd ~/Documents/gcal-add-event-extension/server
   npx wrangler login
   npx wrangler secret put GOOGLE_WEB_CLIENT_SECRET
   npx wrangler deploy
   ```

   Paste the secret only into Wrangler's prompt. No new database migration is required for the chooser.

7. Keep the app's branding, audience and identity scopes (`openid`, `email`, `profile`) configured in Google Auth
   Platform. Add testers when using testing-only Calendar permissions.

### Test the installed extension

1. Reload it at `chrome://extensions`.
2. Sign out in the app, then click Sign in. Google's account-selection page should open.
3. Choose an account, confirm the matching email appears in the account menu, then sign out and repeat. Account
   selection must appear again even after earlier approval.
4. Repeat using Sign up; account selection comes first, then Personalize.
5. Close Google's window or cancel; the app must not establish a new session.
6. Test another Google account and cross-tab sign-out. Personal data must remain isolated.

After Google verification, the server issues a random app-session credential and stores only its hash. Google access
and refresh tokens are not persisted. The unchecked Remember me option uses browser-session storage with a 12-hour
server limit; checking it persists the app credential on this device for up to 30 days. Logout clears local
credentials and revokes the server session. Every explicit login still selects a Google account.

The server records each verified Google subject ID's registration date, so returning users who click Sign up see “You
already have an account” and do not repeat personalization. New users who choose either entry point receive
personalization. This check happens only after Google verifies the account; no public email-existence endpoint is
exposed.

A Google account that already has a browser session may not be asked for its password again. Account selection and
password re-entry are different requirements; this implementation requests account selection each time.

### If it doesn't work

- A 404 on `/v1/auth/config` means the Worker needs deployment.
- A 503 with a setup message means the new Web client ID or server secret is missing.
- `redirect_uri_mismatch` means the Web client's authorized redirect URI differs from the exact value above.

Calendar connection remains a separate Chrome-managed permission flow. Choosing a dashboard account does not switch
Chrome's profile or automatically grant that account Calendar permissions.

References: [Google authorization parameters, including select_account](https://developers.google.com/identity/protocols/oauth2/web-server)
and [Chrome identity and launchWebAuthFlow](https://developer.chrome.com/docs/extensions/reference/api/identity).

## 6. Turn on one-click add (optional)

One-click add puts events straight into the user's Google Calendar (instead of opening a filled-in tab), with
reminders, colors, a conflict check, and Undo. It uses the Chrome Extension client from step 2; the requests go from
the user's browser straight to Google, not through the Worker.

1. In the same Google Cloud project, open **APIs & Services → Library**, search for **Google Calendar API**, and
   choose **Enable**.
2. In **Google Auth Platform → Data Access**, choose **Add or remove scopes** and add:
   - `https://www.googleapis.com/auth/calendar.events` (add events, and read the time being added for conflicts)
   - `https://www.googleapis.com/auth/calendar.calendarlist.readonly` (list calendars to pick one)
3. Save. While the app is in **Testing**, only the test users from step 2 can connect, and Google shows them an
   "unverified app" screen first; that's expected. Publishing to everyone requires Google's verification for these
   scopes.
4. Reload the extension, open **Settings** from the toolbar menu, and choose **One-click add**. Allow both boxes on
   Google's screen.

Check before considering it live:

- The card shows **One-click add**, lists your calendars, and the event appears in Google Calendar right after Add.
- **Undo** in the toast removes it; a time that overlaps another event shows "You have … then".
- **Disconnect** in Settings switches back to opening a tab.

If Google answers "access not configured", the Calendar API isn't enabled yet (step 1); the extension falls back to
opening a filled-in tab and says so.

## 7. Turn on the AI assistant

The main extension pages have an AI assistant in the bottom-right corner for extracting events, proposing study
sessions, and asking about missing details. It creates proposals only; it cannot read or change Calendar itself.
Selected proposals open the existing editable review cards, which handle Google Calendar access, validation,
duplicate/conflict checks, and Undo.

The toolbar popup does not include the assistant. The blue sparkle icon on the main pages opens a compact panel
without leaving the current page. Collapse it to keep your draft on that page; navigating to another page starts a
fresh assistant. Selected proposals are reviewed inside the panel.

### Enable live responses

Use the Worker from step 3. From `server/`:

```sh
npx wrangler d1 execute gcal-add-event-usage --remote --file=migrations/0005_ai_usage.sql
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```

Enter the Gemini key only at Wrangler's secret prompt. These commands change the hosted backend and are provided for
the owner to run.

`server/wrangler.toml` sets `AI_MODEL` to `gemini-3.5-flash-lite` and `AI_PRIMARY_ENDPOINT` to `generateContent`.
The owner verified HTTP 200 for a minimal generateContent request with the GCAL key after 3.6 and 3.8 returned
HTTP 503. A successful full extraction still needs live confirmation. `gemini-3.8-flash` remains a bounded model
fallback. The Cloudflare secret must contain the same project key used for the successful test.
AI starts as an owner-only preview through `AI_ALLOWED_EMAILS`. Broader access has not been enabled; agree on the
rollout audience and budget before changing this restriction.

### Limits and privacy

- Each request needs verified Google sign-in. Capturing or starting extraction sends selected text automatically;
  there is no approval dialog.
- Source limit: 100,000 characters; output limit: 150 events. Long text is divided into at most four overlapping
  sections of up to 30,000 characters, with at most two requests running concurrently. Each section consumes a
  request from the limits below. An invalid time range or a whole-page clarification without events triggers at most one corrective extraction from the original
  source. After two HTTP 503 responses from `AI_MODEL`, the server can try `AI_FALLBACK_MODEL` once. Authentication,
  permission, quota and malformed-request errors never trigger a model switch. Corrections retain the active model
  and share a maximum of four provider calls per section, including the fallback and retries.
  `AI_PROVIDER_RESPONSE_TIMEOUT_MS=25000` bounds the wait for initial response headers from each model.
  A stalled primary skips its retry and switches directly to the configured distinct fallback once.
  If both models stall, the request stops with a timeout error; it does not loop or invent events. If Interactions still
  returns HTTP 503 and a call remains, `AI_ENDPOINT_FALLBACK=generateContent` enables one final request through
  Google's supported generateContent route. The same schema and event validation apply; there is no further route
  retry. All attempts share one deadline: 60 seconds for short text, or 120 seconds for media and text over
  12,000 characters. The client allows 135 seconds per section and five minutes for the assistant's full
  multi-section request. Initial extraction uses low thinking; repair and planning retain medium thinking.
  Unresolved activities
  become clarification questions; confirmed events remain available for review. No autonomous tool loop.
- Adjacent duplicate text lines are removed; repeated headings elsewhere are preserved. Overlapping event results
  are merged while preserving distinct notes. Partial previews are provisional until all sections finish.
- Successful extraction results are cached only in memory for two minutes (up to three entries), scoped to account,
  source, date, task, and preferences. Cache keys are hashes; raw source text and media are not stored in the cache.
  Failures are not cached. Sign-out clears the cache.
- Rate limit: 5 requests per minute per account (per Cloudflare location).
- D1 atomically limits each account to 20 requests per UTC day, and all accounts together to `AI_DAILY_REQUEST_LIMIT`
  (100 by default). Failed provider calls count toward the budget. The daily counters count proposal requests; an
  automatic retry may make a second provider call. Requests are a usage bound, not a dollar guarantee; set billing
  alerts/limits in the provider project as well.
- Stored: account ID, date, and request count only, cleaned up after seven days by the existing scheduled task. No
  prompt or proposal is written to D1. Interactions is called with `store:false`; generateContent uses a stateless single request. The provider's separate data handling
  terms still apply.
- The backend never forwards the user's Google access token to Gemini. Only selected source text, task, current date
  in the selected time zone, time zone, numeric-date preference, and default duration are model context.
  Selected images and PDFs are transmitted to Gemini for extraction.
- AI preserves explicit event time zones rather than replacing them with the device's zone. Ambiguous dates/zones
  require clarification. Missing extracted end times use a clearly marked one-hour default that users can edit. Explicit end times are preserved.
- Refusals, ambiguity, provider failures and cancellation do not save events. Generated text is rendered as text, not
  HTML. Calendar mutations go through the existing review flow after explicit user action.

### Capture and review

Screenshot, highlighted text, image and local import cards offer **Review source with AI**. This opens the floating
assistant with captured text passed through device-only session storage; it does not send the text to Gemini
automatically. The user selects Generate proposal to send composer text; there is no separate approval checkbox. The
source handoff is consumed once and expires after ten minutes. Images and PDFs attached inside the assistant are first
sent directly to Gemini when generation starts. Calendar files retain their structured local import path.

AI proposals and local captures use the same editable review card. Calendar tabs carry a signed-in account hint and
show an account-verification reminder; Google controls the active account in its own page. Direct API saves reject a
mismatch between the app sign-in and the connected Calendar identity. Custom category names belong to extension
records, not Google Calendar's calendar list.

### Gemini-only extraction

Gemini reads screenshots, selected text, image imports, PDFs, pasted text and syllabi. Selected image crops and PDF
bytes are sent through the authenticated Worker directly to Gemini; OCR and local event parsing are not used in
these extraction flows. Requests require Google sign-in and existing preview access. There is no automatic local
fallback: errors, missing facts and clarification questions are shown so the user can retry or refine the source.

Media must be PNG, JPEG, WebP or PDF, up to 6 MB (8 MB base64). Text is limited to 100,000 characters and proposals
to 150 events. Split larger sources before importing. `.ics` files stay structured and local, preserving recurrence.
The assistant sends its selected attachment when Generate proposal is pressed. Image import and screen capture
send the selected source when extraction is started. Calendar tokens and live Calendar contents are not sent.

Deploy the updated Worker before testing direct image/PDF extraction: `cd server` then `npx wrangler deploy`.
The Gemini API key remains a Worker secret. No provider key is placed in the extension or browser.

### Before public AI release

Run `npm run check` and the Playwright AI tests. Then test a live request using an allowed account, an ambiguous date,
a syllabus, cancellation, quota exhaustion, and a real Calendar save with Undo. Provider calls in automated tests are
mocked. Confirm the model's availability, project billing, deployed database migration, and current Gemini data
policies before inviting users.

References: [Interactions overview](https://ai.google.dev/gemini-api/docs/interactions-overview),
[structured output](https://ai.google.dev/gemini-api/docs/structured-output), and
[API keys](https://ai.google.dev/gemini-api/docs/api-key).

## 8. Release to general users

In **Google Auth Platform → Audience**, select **External** and publish the app to **Production**. Testing access is
not a public release. Complete Google's verification for the Calendar scopes before advertising one-click add to
everyone. These settings cannot be changed by editing this repository. Test sign-in and Calendar consent with a Google
account outside your test-user list, and verify that an ordinary account cannot open admin statistics. Organization
policies can still block access.

## 9. Publish on the Chrome Web Store

The Chrome Web Store gives the published extension its own ID, and Google sign-in only works for the ID its OAuth
client names. So the store version needs its own client. The listing text and screenshots are in
[STORE_LISTING.md](STORE_LISTING.md).

1. Upload the zip (`npm run package`, then `site/downloads/gcal-add-event-extension.zip`) to the
   [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) as a draft. If the upload is
   refused because of the `key` field in `manifest.json`, delete that line from a copy for the upload; the store
   assigns its own key.
2. Copy the item's ID from the dashboard.
3. In Google Cloud **Clients**, create another **Chrome Extension** client with that ID, and note its client ID.
4. In the store copy's `manifest.json`, set `oauth2.client_id` to the new client ID.
5. On the server, list both client IDs, comma-separated, so the store version and your development copy can both sign
   in. In `server/wrangler.toml`:

   ```toml
   GOOGLE_CLIENT_ID = "DEVELOPMENT-ID.apps.googleusercontent.com,STORE-ID.apps.googleusercontent.com"
   ```

   Then, in the `server` folder, run `npx --yes wrangler deploy`.

6. Add the store ID to `GOOGLE_EXTENSION_IDS` and register its `/google` redirect on the Web client (step 5).
7. Before submitting, fill in the store's privacy tab with what `site/privacy.html` says, and give a reason for each
   permission (`activeTab`, `scripting`, `contextMenus`, `storage`, `offscreen`, `identity`, and the server's host
   permission).
