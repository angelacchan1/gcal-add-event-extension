# Chrome Web Store submission — 0.10.12

This is prepared submission copy, not a submitted or approved listing.

## Listing copy

**Name:** GCal Add Event Extension

**Short description:** Create Google Calendar event drafts from highlighted text, screenshots, images, or syllabi. Review the details before saving.

**Detailed description:**

Turn event information into editable Google Calendar drafts. Highlight text on a page, capture a flyer or screenshot, paste event details, or import a syllabus, PDF, or calendar file. Review dates, times and locations before saving.

- Read events on this computer with the built-in reader (and bundled OCR for images), with no sign-in. AI preview accounts can also use Gemini for harder captures.
- Edit extracted details and resolve warnings before creating events, or right-click "straight to Google Calendar" to skip the review.
- Open a filled-in Google Calendar tab, or optionally connect Calendar for one-click saving, calendar selection, conflict/duplicate checks, and Undo where supported.
- Recover unfinished local drafts and review saved-work receipts.
- Sign in with Google for your personal dashboard. Optional Remember me keeps an app session on this device; signing out ends it.
- Control local data and anonymous usage sharing in Settings and Saved work & privacy. Delete your dashboard account from Personalize.

Capture needs no sign-in: events are read on this computer by the built-in reader. Only signed-in AI preview accounts send text or images through our server to Gemini, and only when the built-in reader isn't sure. An optional on-device AI is off by default. Calendar-file import remains structured and local. AI access must not be advertised as generally available. Extracted details can require correction; always check the review card.

This is an independent extension and is not affiliated with Google.

## Public URLs

- Homepage: https://gcal-add-event-site.gcal-add-event-extension.workers.dev/
- Privacy: https://gcal-add-event-site.gcal-add-event-extension.workers.dev/privacy.html
- Support: https://github.com/angelacchan1/gcal-add-event-extension/issues

## Required assets and package

- Icon: `icons/icon-128.png`
- Screenshots: `store-assets/home.png`, `store-assets/event-review.png`, `store-assets/settings.png` (1280×800, illustrative test data only)
- Upload: `site/downloads/gcal-add-event-extension-0.10.12-webstore.zip`, built by `npm run package:webstore`. It is the
  release package with the manifest `key` removed, because the Web Store rejects packages that include one. Keep `key`
  in the repo: it pins the unpacked extension's ID for local OAuth testing.
- These copy/assets must be checked in the Store draft against its actual package and available features before submission.

## Permission explanations

- activeTab: capture only the tab on which the user explicitly invokes the extension.
- scripting: inject capture and editable event review UI into that selected tab.
- contextMenus: offer capture from highlighted text, a screenshot or an image, reviewed first or sent straight to Google Calendar.
- storage: preferences, local recovery/receipts and optional remembered app-session credentials.
- offscreen: run the bundled OCR engine and the on-device AI (WebLLM on WebGPU), and download the AI's model files, in a hidden extension page.
- identity: Google account chooser and optional Google Calendar authorization.
- Worker host access: protected account metadata, app sessions, service counters and Gemini requests for AI preview accounts.
- Optional raw GitHub host access: retained legacy language-data permission; current Gemini extraction does not download OCR models.

## Reviewer instructions

1. Install the ZIP in Chrome and open Add event. Local capture/import requires no login.
2. Paste a clearly dated event, generate its draft, edit fields and open Google Calendar. Check dates before saving.
3. Try Image and Syllabus with a non-private test file. For AI preview accounts, selected image/PDF data is sent through the Worker to Gemini; for other accounts images are read on the device with the bundled OCR.
4. For dashboard/Calendar testing, complete Google OAuth using an account permitted by the project's current publishing status. Do not include owner passwords or credentials in this repository. Production OAuth approval remains an owner action.
5. Check Settings, Saved work & privacy, sign-out and typed account deletion using a disposable test account. Do not delete a real user's account as a review shortcut.
6. Gemini is a limited preview. For other accounts, every capture is read on the device, with no AI request: by the built-in reader. The on-device AI is off by default; choosing it in Settings → Reading events downloads its model (2.3 GB, Qwen3 4B, Apache-2.0) once from huggingface.co, on computers with WebGPU and at least 8 GB of memory, and shows the progress there. Model weights are data; the code that runs them (WebLLM and the compiled model code in `vendor/webllm/`) is bundled, and no remote code is loaded.

## Owner-only submission steps

Create the Chrome Web Store developer draft, confirm its assigned extension ID, configure that ID's Chrome OAuth client and exact Web OAuth callback/Worker allowlist if it differs from the unpacked ID, and complete Store privacy disclosures and Google verification. Never submit a package with unconfigured OAuth or claim approval that has not been granted.
