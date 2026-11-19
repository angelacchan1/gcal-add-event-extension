# Launch readiness — 0.10.6

## Live status

The backend fixes and beta website were deployed on November 2, 2026. Public homepage, privacy, ZIP download, OAuth configuration and database health checks passed. The published ZIP matches the local 0.10.6 package.

Beta website: https://gcal-add-event-site.gcal-add-event-extension.workers.dev/

The missing `ai_daily_usage` table was created using D1's query API. Its bulk-import endpoint returned an authentication error; it was not treated as a successful migration. Existing account tables were confirmed present. No production data was exported or deleted as part of these checks.

An unused credential-named Worker secret entry was removed. The correctly named OAuth secret was preserved; replacing that exposed credential in Google Cloud remains an owner action. Gemini is now configured to use `gemini-3.5-flash-lite` through generateContent after the owner verified a minimal HTTP 200 response with the GCAL key. Full extraction on this configuration still needs live confirmation. New captures use Gemini automatically; its existing preview allowlist and quotas remain unchanged.

Store copy and screenshots are prepared in [STORE_LISTING.md](STORE_LISTING.md). Nothing has been submitted to the Chrome Web Store.

## Implemented

- Activity dropdown CI checks await completed Google sign-in before changing views.
- Confirmed account deletion removes account registration, dashboard records and all account sessions atomically. AI request counts are anonymized until their normal expiry to preserve the shared request budget. Google Calendar events are unchanged.
- AI availability is checked for the signed-in account. The UI explains limited preview or missing server configuration before a model request. The owner-only allowlist has not been broadened.
- Version 0.10.6 and current installation ZIPs are prepared. Static website hosting uses `website.wrangler.jsonc` with only `site/` assets.
- Public deployment health checks run without credentials or private data. GitHub's scheduled workflow is best-effort; configure your GitHub failure notifications. It does not monitor actual Google consent or model accuracy.

## Deploy and verify

```sh
# Existing backend. The account-session migration must already be installed.
cd server
npx wrangler d1 execute gcal-add-event-usage --remote --file=migrations/0006_account_sessions.sql
npx wrangler deploy
cd ..

# Rebuild after changing packaged files, then deploy the public site.
npm run package:versioned
npx wrangler deploy --config website.wrangler.jsonc
node scripts/check-deployment.js
```

After restoring a database into staging, invalidate all restored `account_sessions` before any traffic is routed to it. Review deletion requests since the backup date before restoring account data. Never overwrite production to test restoration.

## Owner actions that cannot be completed from repository access

1. In Google Cloud, replace the OAuth client secret previously shared in chat, then update `GOOGLE_WEB_CLIENT_SECRET` through Wrangler's secret prompt. Do not paste it into chat, source or commands.
2. Confirm OAuth production publishing and the necessary Calendar scope/brand verification. Only the project owner can complete Google's review and verification.
3. Test the installed release with a real non-admin Google account: signup, returning signup, cancellation, account switching, browser restart with Remember me, sign-out in another tab, account deletion, and an actual Calendar save followed by Undo. Automated provider calls are mocked.
4. Create the Chrome Web Store draft listing with accurate screenshots, description, privacy disclosures and testing instructions. Confirm the draft's extension ID; if different, add its callback to the Web client, add the ID to `GOOGLE_EXTENSION_IDS`, and configure its Chrome-extension OAuth client before release. Do not assume the unpacked ID is the Store ID.
5. For live AI, install `GEMINI_API_KEY` through Wrangler's secret prompt and test an allowed account, ambiguous source, cancellation, provider failure and quota handling. A live owner extraction has succeeded; automated model tests remain mocked. Public AI access needs an explicit audience/budget decision.
6. Enable provider billing/usage alerts and GitHub failed-workflow notifications in the owner's accounts. Keep encrypted database backups off-device with their key stored separately. A local restore check is not an off-site disaster-recovery plan.

Keep this as a beta until these account-level actions and real-provider tests are complete. Preparing hosting and a release package does not publish a Chrome Web Store listing or imply Google approval.
