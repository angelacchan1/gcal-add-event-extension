# Operations and release checklist

## Activate monitoring

1. In `server/`, run `npx --yes wrangler@4.149.0 d1 execute gcal-add-event-usage --remote --file=migrations/0004_operations.sql` after a verified backup.
2. Run `npx --yes wrangler@4.149.0 deploy`.
3. Sign in as the configured admin. In Admin > Account and settings, open **Service status & operations**. Other accounts are denied by the Worker, not just by the page.

Counters contain only UTC day, service, HTTP status and count. They expire after 30 days. Buffered counts are best-effort, not exact traffic, billing or quota figures. Local diagnostics expire after 7 days. Calendar diagnostics are sent only when anonymous analytics is enabled and dashboard sign-in is available. Login failures can be counted server-side even if authentication fails; they contain no identity or token.

The page refreshes while visible; it is not an unattended notification service. Configure a separate uptime monitor against `/v1/health` to detect outages when the admin page is closed. A database outage may prevent persisting its own alert.

## Usage and cost alerts

- Configure Cloudflare billing notifications in the account's Notifications/Billing screens and Worker/D1 usage limits for the actual plan. The admin page links to the provider's current usage.
- In Google Cloud, open Calendar API > Quotas, review per-project/per-user quotas and configure supported monitoring alerts. OAuth audience/verification must be configured separately for public access.
- `OPS_DAILY_REQUEST_WARNING` (Worker variable, default 100,000 observed requests/day) controls the app's traffic warning. HTTP 429 and elevated 5xx rates also produce admin alerts. These signals cannot substitute for provider quota or cost alerts.
- No billing API credential or email/webhook delivery is enabled. Never put provider secrets in the extension.

## Encrypted backups and restoration

Requires Node 22 or newer and authenticated Wrangler.

1. Create a private 32-byte random key file outside git and keep a separate secure copy. Example: `node -e 'require("fs").writeFileSync("/private/tmp/gcal-backup.key", require("crypto").randomBytes(32).toString("hex"), {mode: 0o600, flag: "wx"})'`. A temporary file is only suitable for the initial drill; move the key into your password manager or protected backup system before relying on the backup.
2. Set `GCAL_BACKUP_KEY_FILE` to its absolute path and run `npm run backup` from the repository root. Full D1 exports may briefly interrupt database queries; choose a low-traffic maintenance window.
3. The script exports D1 into a private temporary directory, checks SQLite integrity and required tables, encrypts with AES-256-GCM, decrypts into an isolated in-memory SQLite database, and compares schema hashes, SQL hashes and table counts. It removes the temporary plaintext file on completion.
4. Copy the ignored `backups/*.gcalbak` and verification report to a protected off-device destination. Keep the key separately. Schedule this outside GitHub Actions using your private credential environment; production exports must never become CI artifacts.
5. Re-run the drill: `node scripts/backup-db.js verify backups/NAME.gcalbak` with the same key environment variable. Losing the key makes the backup unusable.

For an actual incident, take a new backup first. Use Cloudflare D1 Time Travel or restore into a **new staging D1 database**, compare table counts and run authenticated smoke tests, then switch the Worker binding deliberately. Never test restoration by overwriting production. D1 Time Travel retention depends on the plan; verify it in Cloudflare's [current documentation](https://developers.cloudflare.com/d1/reference/time-travel/).

The repo's restore test proves encrypted SQL restoration in SQLite, not an unattended production D1 recovery. The staging-D1 drill and off-site backup schedule still require account-level setup.

## Beta and release procedure

1. Keep a small beta group with fresh Chrome profiles, at least one non-admin Google account, and realistic screenshots/text in the supported languages. Never reuse production event data in test fixtures.
2. Run `npm run check`, `npm run test:e2e`, `npm run licenses` and `npm audit --audit-level=high`. Perform the manual checks in `ACCESSIBILITY.md` and live OAuth/Calendar checks before public release.
3. Update manifest/package/lock versions together and add dated release notes to `CHANGELOG.md`. Do not publish a new package under an old version.
4. Run `npm run package:versioned`; install the resulting ZIP unpacked in a clean profile and check the permissions prompt.
5. Tag `vVERSION` only after beta sign-off. The release workflow validates version, runs checks, builds a versioned ZIP and creates a **draft** GitHub release for approval. Publish to the Chrome Web Store through its dashboard; GitHub packaging does not publish the extension there.

## Emergency fix

Pause distribution of a faulty draft/release. Use a reviewed revert of the specific faulty commit, leaving unrelated user work intact. For extension updates, increment the version even when reverting behavior, run targeted regressions plus the release checks, and publish the fixed package. For Worker incidents, review deployment history and use a known-good Worker deployment, ensuring its schema remains compatible. Do not roll back a database migration blindly. Notify beta users and record the incident/remedy in the changelog.

## Permissions and licensing

Required permissions remain activeTab, scripting, contextMenus, storage, offscreen and identity. ActiveTab limits capture to explicit user actions; no persistent all-sites content access is requested. The Worker host is used for sign-in and optional analytics. Raw GitHub access is **optional** and requested only for verified, data-only OCR language downloads. Removing a downloaded pack removes both model caches; English remains bundled.

Calendar event and calendar-list scopes are requested only when connecting Calendar. Event read/write supports saving, Undo, duplicate/conflict checks and original-event updates. No mail, Drive or contacts scopes are used; no scope creates conference rooms or sends invitations. Re-audit this list for each release and update the Chrome Web Store privacy disclosure.

Root ownership terms remain unchanged, as requested. `npm run licenses` checks locked dependency licenses and required bundled notices. ICAL.js uses MPL-2.0: preserve its notices and make the distributed library source available; the unchanged bundled source is included. Downloadable Tesseract models use Apache-2.0; the model provider's source and license are linked in Settings/privacy documentation. This automated check is a notice/license allowlist, not a legal opinion or a substitute for reviewing newly introduced dependencies.
