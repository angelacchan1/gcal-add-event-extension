# Activate Google dashboard login

**Updated login behavior:** Explicit Sign in and Sign up now require Google’s account chooser. Complete [account chooser setup](GOOGLE-ACCOUNT-CHOOSER-SETUP.md), including the additional Web OAuth client and Worker secret. The Chrome Extension client below remains relevant for Calendar access; by itself it no longer configures explicit dashboard login.

The code is implemented but login stays locked until this setup is complete. Only `angelacchan1@gmail.com` is configured as an admin, on the server. Other verified Google accounts get their own personal dashboard.

Sign up and Sign in both use Google authentication. Sign up additionally opens the dashboard's Personalize step; this app does not create separate password accounts. Chrome silently renews cached tokens before account requests. A changed Google identity requires explicit sign-out/sign-in before another account can receive a pending save. Temporary Google outages preserve the existing local session.

## 1. Give every teammate the same extension ID

In the project terminal, run:

```bash
node scripts/configure-google-auth.js --init-key
```

This adds a public key to `manifest.json` and prints the extension ID. Keep that key in the shared repo. Changing an already-loaded extension's ID can create a separate installation with separate local settings; keep the old folder until you have confirmed setup. Old browser-local event history is not automatically assigned to a Google account.

## 2. Create the Google OAuth client

1. Sign in to [Google Cloud Console](https://console.cloud.google.com/) as the owner. Create or select a project.
2. Open [Google Auth Platform](https://console.cloud.google.com/auth/overview). Complete the app's branding, contact email, and audience setup.
3. For testing, choose an external audience and add your teammates' Google email addresses as test users. Include `angelacchan1@gmail.com`.
4. In **Data Access**, configure the identity scopes `openid`, `email`, and `profile`. Dashboard sign-in needs nothing else; optional one-click add needs two Calendar scopes (step 5).
5. Open [Clients](https://console.cloud.google.com/auth/clients), click **Create client**, and choose **Chrome Extension**.
6. Enter a client name and the extension ID printed in step 1. Create it and note its **Client ID**. A client secret is not needed in the extension.

Official reference: [Chrome OAuth setup](https://developer.chrome.com/docs/extensions/how-to/integrate/oauth).

## 3. Deploy the account server

1. Create or sign in to [Cloudflare](https://dash.cloudflare.com/).
2. In a terminal in this project's `server` folder, run:

   ```bash
   npx wrangler login
   npx wrangler d1 create gcal-add-event-usage
   ```

3. Put the returned database ID in `server/wrangler.toml` in place of `PASTE-YOUR-DATABASE-ID-HERE`.
4. In the same file, set `GOOGLE_CLIENT_ID` to the client ID from step 2. `ADMIN_EMAILS` is already set to `angelacchan1@gmail.com`; only change it when intentionally authorizing another admin.
5. Apply the schema and deploy:

   ```bash
   npx wrangler d1 execute gcal-add-event-usage --remote --file=schema.sql
   npx wrangler deploy
   ```

6. Note the deployed HTTPS Worker URL. Applying `schema.sql` also creates the new account-events table for an existing usage deployment.

## 4. Connect and test

From the project root, run, replacing both example values with yours:

```bash
node scripts/configure-google-auth.js --client-id YOUR-CLIENT-ID.apps.googleusercontent.com --server https://YOUR-WORKER.workers.dev
```

Format the generated files with `npx prettier --write manifest.json src/lib/auth-config.js`, then reload the extension at `chrome://extensions`. Share the configured source files, including the public manifest key, with teammates.

Check all of these before considering login live:

- Signed out: the extension opens to the public product Overview, About, and Support pages, with a Privacy link and Sign in and Admin at the top right. Dashboard and Activity are unavailable until Google sign-in, even through a direct URL. The admin dashboard remains behind verified admin login.
- Sign in as a teammate: My dashboard opens; Admin access is denied, including when visiting its URL directly.
- Sign in as `angelacchan1@gmail.com`: Admin opens, with the existing local passcode as an additional lock.
- Sign out: the personal dashboard clears personal data and returns to the public product Overview; the admin dashboard returns to login.
- Two different Google accounts: each sees only its own account event metadata and local account preferences.
- Expired or forged tokens: protected server endpoints return 401; a normal user requesting admin stats receives 403.

New events sent while signed in are associated with that Google account. The server stores the account's Google subject ID and event date/category/capture metadata; it never stores event titles, screenshots, locations, or times. Names and personal preferences remain local, keyed by account. Signed-out captures remain local and do not get assigned to an account later.

The local extension code and local storage can be inspected by whoever controls the computer. The access boundary for account data and admin server statistics is server-side authorization, not hiding links or the old local passcode.

## 5. Turn on one-click add (optional)

One-click add puts events straight into the user's Google Calendar (instead of opening a filled-in tab), with
reminders, colors, a conflict check, and Undo. It uses the same OAuth client; the requests go from the user's browser
straight to Google, not through the Worker.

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

## 6. Release to general users

In **Google Auth Platform → Audience**, select **External** and publish the app to **Production**.
Testing access is not a public release. Complete Google's verification for the Calendar scopes before
advertising one-click add to everyone. These settings cannot be changed by editing this repository.
Test sign-in and Calendar consent with a Google account outside your test-user list, and verify
that an ordinary account cannot open admin statistics. Organization policies can still block access.

## 7. Publish on the Chrome Web Store

The Chrome Web Store gives the published extension its own ID, and Google sign-in only works for the ID its OAuth
client names. So the store version needs its own client:

1. Upload the zip (`npm run package`, then `site/downloads/gcal-add-event-extension.zip`) to the
   [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) as a draft. If the upload is
   refused because of the `key` field in `manifest.json`, delete that line from a copy for the upload; the store
   assigns its own key.
2. Copy the item's ID from the dashboard.
3. In Google Cloud **Clients**, create another **Chrome Extension** client with that ID, and note its client ID.
4. In the store copy's `manifest.json`, set `oauth2.client_id` to the new client ID.
5. On the server, list both client IDs, comma-separated, so the store version and your development copy can both
   sign in. In `server/wrangler.toml`:

   ```toml
   GOOGLE_CLIENT_ID = "DEVELOPMENT-ID.apps.googleusercontent.com,STORE-ID.apps.googleusercontent.com"
   ```

   Then, in the `server` folder, run `npx --yes wrangler deploy`.

6. Before submitting, fill in the store's privacy tab with what `site/privacy.html` says, and give a reason for each
   permission (`activeTab`, `scripting`, `contextMenus`, `storage`, `offscreen`, `identity`, and the server's host
   permission).
