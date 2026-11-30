# GCal Add Event Extension

A Chrome extension that turns any event you see into a Google Calendar event: on a web page, in a flyer, in a
screenshot from another app, or in a whole course syllabus. Gemini extraction requires Google sign-in and AI preview access;
without it, captures are read on the device, by an on-device AI that downloads itself after install.
Personal and admin dashboards require Google sign-in; admin access is authorized by the server. No Calendar API key
is needed; connecting Google Calendar for **one-click add** is optional.

- **Click an event:** open the toolbar menu → **Pick an event on this page** (or press **Control+Shift+4**). The
  event under the pointer lights up with a preview like "Fall Mixer · Fri, Oct 16, 7:00 PM"; click it. Or drag a box
  and fine-tune it with its handles.
- **Highlight text** → right-click → **Add highlighted text to Google Calendar** (works inside embedded frames too).
- **Screenshot** → right-click → **Add a screenshot to Google Calendar**, then click an event or drag a box around it.
- **Right-click a picture** → **Add this image to Google Calendar**.
- **Paste or drop an image, or paste text** (a flyer from your camera roll, a screenshot from another app, an email):
  toolbar menu → **Image, text, or syllabus**, press **⌘V** in the menu, or type in **What's happening?** at the top
  of the menu ("Coffee with Sam Fri 3pm @ Libe Café"); it shows what it understood as you type.
- **A whole syllabus:** drop the PDF or a screenshot on the **Syllabus** tab (or paste the schedule). Every exam,
  quiz, deadline, and day off appears on a timeline to pick from, then save the selected events to a connected Calendar (or download one `.ics` file).

For AI preview accounts, Gemini reads selected image crops, text and PDFs directly through the authenticated backend, and its failures stay explicit. Everyone else's captures are read on the device: images with OCR, then the on-device AI checked by the built-in reader when it's turned on in **Settings → Reading events**, or else the built-in reader alone. Calendar-file (.ics) imports remain local and structured.

Then check the card (title, start/end, time zone, repeat, location, **category**) → **Open in Calendar** → Google
Calendar opens pre-filled → **Save**. The card:

- summarizes the event in plain English ("Fri, Oct 16, 7:00 – 9:00 PM EDT · in 12 days", plus your own time for
  events in another zone);
- lists anything to **check before adding** (a guessed AM/PM, an end before the start, a past date). A title and valid date are required;
- warns if you **already added** the event;
- finds every event in a **list** (review them individually, then **Save all** or **Open all in Calendar**);
- remembers your **category corrections** for similar events;
- marks **unsure** dates and times in amber when the text mentions others, with a button to switch to them;
- lets you **drag the Starts/Ends labels** sideways (or use the arrow keys) to move times in 15-minute steps;
- offers **Leave 15 min early** for events at a street address, adding a travel block before it;
- **shares** the event as a Google Calendar link and a QR code (without your notes);
- springs open, and after Add turns into a calendar tile that flies to the toolbar.

### One-click add (optional)

Connect Google Calendar on the **Settings** page and **Save to Calendar** puts the event straight into
your calendar: no tab to check and save. The card then lets you pick the **calendar** and **color**, shows the
category's **reminders** (exams get a day's and an hour's notice by default; change them per category in Settings),
warns about **conflicts** ("You have Chem lab then"), and an **Added · Undo · Open** toast follows. Requests go from your browser straight to Google; the owner turns this on once by
following [step 6 of the owner setup](SETUP.md#6-turn-on-one-click-add-optional).

Dashboards require Google sign-in. **My dashboard** is personal; its **Admin** link requires a server-authorized admin account. Follow [owner setup](SETUP.md) to activate login.

### After a capture

One setting, **Settings → After a capture**, decides what happens when you capture an event on a web page
(right-click, the keyboard shortcut, or **Pick an event on this page**):

- **Show the card** (the default): check the details in the card, then add.
- **Open Google Calendar**: skip the card; a filled-in Calendar tab opens, and you press **Save** there.
- **Save straight away**: skip the card and save to your calendar, with **Undo** (needs Google Calendar connected).

Each right-click item also has a **straight to Google Calendar** version (for example **Add a screenshot straight to
Google Calendar**) that always skips the card: it saves straight away with Undo when Google Calendar is connected, and
otherwise opens a filled-in Calendar tab. For extracted timed events, a missing end time uses a clearly marked one-hour default. You can change it on the review card before saving.

The card's **Add** opens a filled-in Calendar tab, or, with Google Calendar connected, saves straight to your calendar
(**Edit in Google Calendar** still opens a tab). Without an event name and a valid date, the
two card-skipping choices show a short note instead. The Add event page always shows the card.

The image/text import page includes local saved templates and **Export .ics**. Animations follow the computer's
Reduce motion setting. **Watch demo** shows simulated user actions, with or without the card;
its final link opens the real Google Calendar site with a sample event. The demo does not capture a screenshot or save an event.

### Optional AI assistant

The **bottom-right AI assistant** on extension pages can extract event drafts, propose study sessions, or ask for missing details. It supports pasted text and direct image/PDF attachments, which **Generate proposal** sends through the authenticated worker to Gemini. Proposals open the existing editable review cards; AI cannot access Calendar or save events itself. Calendar-file import remains available without AI.

For accounts with AI preview access, Gemini also reads captures and imports; for everyone else, captures are read on the device (see On-device AI below), so capturing never needs an account. The owner-only preview needs a server-side Gemini key and the AI quota-table migration before deployment. See [step 7 of the owner setup](SETUP.md#7-turn-on-the-ai-assistant) for activation, limits, privacy, and live verification. Never put a provider key in the extension.

### On-device AI

**Settings → Reading events → On-device AI** runs an open model in Chrome on the computer's graphics chip (WebGPU),
with [WebLLM](https://github.com/mlc-ai/web-llm). It gets the same instructions and answer format as Gemini
(`src/lib/local-ai-prompt.js`, generated from the server by `npm run local-ai:prompt`). The built-in reader reads
every capture too, and `src/lib/reader-vote.js` combines them: the AI decides which events there are and their names
and places; each date and time goes to the value most readers agree on, a tie goes to the built-in reader, and any
disagreement is flagged on the card.

| Mode               | Models              | Download | Memory while reading | Hard-sample accuracy |
| ------------------ | ------------------- | -------- | -------------------- | -------------------- |
| Off                | Built-in reader     | none     | none                 | 70%                  |
| Standard (default) | Qwen3 4B            | 2.3 GB   | about 5 GB           | 91%                  |
| Maximum accuracy   | Qwen3 4B + Qwen3 8B | 6.9 GB   | about 12 GB          | 98%                  |

Accuracy is on 14 hard samples (event pages, a syllabus, slang, a scanned flyer, a German date); it's a direction,
not a guarantee, and Gemini wasn't measured on them. Reading takes about a minute per event on an M2 with 16 GB, longer
for long pages, and the first capture after five idle minutes reloads the model. Text over 12,000 characters is read
by the built-in reader alone. The model files download from Hugging Face at pinned revisions and stay in the Chrome
profile until removed in Settings; the compiled model code and WebLLM are bundled (`vendor/webllm/`, `npm run vendor`),
since Chrome extensions can't load code from the internet.

Standard downloads by itself after install and each update, and when Chrome starts if a download didn't finish
(`autoDownload` in `src/lib/local-ai-models.js` decides). It never does on a computer without WebGPU or with less than
8 GB of memory, or after the model ran out of graphics memory once (its files are then deleted); it waits while
Chrome's data saver is on or the disk is nearly full. Captures use the built-in reader alone until it's ready, and
never wait for a download. Choosing Off in Settings stops a download, and Remove downloads frees the space.

### Recovery and import tools

**Settings → Saved work & privacy** collects unfinished drafts, batch progress, persistent receipts, Undo, and local data controls. Drafts and batch journals expire after 7 days (cleaned on next use); receipts expire after 30 days. These contain parsed event details on this device, not on the dashboard server. Draft recovery can be disabled; save journals and receipts still remain locally for safe recovery and Undo until deleted or expired. Opening a Calendar tab produces an **Opened** receipt, never a false save confirmation.

API batches record their original event IDs before sending. Safe resume verifies the original account and IDs, avoiding another copy after an uncertain response. Failed batches attempt rollback; uncertain cleanup is clearly marked. Undo lasts 30 minutes and only deletes extension-created IDs. Receipts also offer **Edit saved event** using Google's ETag protection; recurring series are edited in Google Calendar.

Import `.ics` files (up to 150 events/2 MB) and review before saving. Recurrence rules and exclusions are preserved; unsupported custom-time-zone recurring files, second-precision times and detached exceptions are rejected with guidance rather than silently changed. Guest lists and alarms are not imported, extension reminder settings apply, and no invitations are sent. Images can be rotated, cropped and contrast-adjusted before local OCR. English is bundled; Spanish/French/German models download on demand, are integrity checked, and can be removed in Settings. OCR language selection improves text recognition; it does not guarantee natural-language date parsing in every language.

Settings offers numeric date order, summary time display, default duration/time zone, optional live Calendar duplicate checks and optional source-page attribution. Review cards can suggest alternative times after checking the destination and primary calendars; availability may change. Existing meeting URLs are preserved in notes, not replaced with newly generated conference rooms. Syllabus review includes bulk time zones, holiday exclusions and repeating-class review.

For private service status, encrypted backups, verified restoration, dependency checks, beta/release procedures and account-level cost alert setup, see [OPERATIONS.md](OPERATIONS.md). Manual accessibility checks are in [ACCESSIBILITY.md](ACCESSIBILITY.md). Provider billing alerts, public OAuth verification and off-site backup scheduling still require account-level configuration.

A one-page **website** (a scroll story, a feature grid, a live playground running the real parser, and install
steps) and a **privacy page** live in [`site/`](site/).

The dashboards add **Semester Wrapped** (full-screen recap cards for the term, saved as an image made on your
computer), a **year heatmap**, small **trend lines** in the stat cards, smooth tab changes, and, for the admin, a
**live** active-today count and a chart of versions in use.

### At a glance

```mermaid
flowchart TD
    See["You see an event<br/>web page, flyer, screenshot, email"] --> How{"How do you<br/>grab it?"}
    How -->|"Highlight it,<br/>right-click"| Text["The text"]
    How -->|"Click it or<br/>drag a box"| Area["That part of the page"]
    How -->|"Right-click a picture,<br/>or paste or drop an image"| Image["The image"]
    How -->|"Drop a syllabus<br/>PDF or screenshot"| Syllabus["Syllabus tab"]
    Area --> Read["Text read from the page,<br/>or from the picture with OCR"]
    Image --> Ocr["OCR reads the text<br/>on your computer"]
    Text --> Find["Finds the details: title, date, time,<br/>time zone, place, repeat, category"]
    Read --> Find
    Ocr --> Find
    Syllabus --> Timeline["Every exam, quiz, deadline,<br/>and day off on a timeline"]
    Timeline -->|"Add all, or one .ics file"| Calendar
    Find --> Card["Review card: edit anything,<br/>see what to check"]
    Card -->|"Add to Calendar"| Calendar["Google Calendar opens<br/>pre-filled, you click Save"]
    Card -->|"With one-click add on<br/>(optional, in Settings)"| Direct["Straight into your calendar,<br/>with reminders and Undo"]
    Card -.->|"also saved"| Stats["Only the day, the category,<br/>and how it was captured"]
    Stats -.-> Dashboard["Admin dashboard"]
```

A detailed version with the file for each step is in [How it works](#how-it-works).

---

## Get it running on your computer

For a click-by-click guide to downloading, installing, and testing on Mac or Windows, see
[Teammate setup instructions](TEAMMATE-SETUP.md). It starts with the ZIP download route; no developer tools are required.

Every step from "I have a GitHub invite" to "the extension works in my Chrome," on Mac or Windows. It takes about
10 minutes. Testing needs steps 1–4 only; steps 5–7 are for people changing the code.

```mermaid
flowchart LR
    A["1 · Accept the<br/>GitHub invite"] --> B["2 · Clone the repo<br/>in VS Code"]
    B --> C["3 · Load unpacked<br/>in Chrome"]
    C --> D["4 · Test it"]
    D -.-> E["5 · Run the tests<br/>(optional)"]
    E -.-> F["6 · Change code,<br/>reload, test again"]
```

### What you need

| Tool                             | Needed for                            | How to get it                                                                                                                                                                                      |
| -------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Google Chrome** 123 or newer   | running the extension                 | [google.com/chrome](https://www.google.com/chrome/). To check your version, open `chrome://settings/help`.                                                                                         |
| **A GitHub account** with access | downloading the code                  | Free at [github.com/signup](https://github.com/signup). The repo is private, so you also need an invite (step 1).                                                                                  |
| **Visual Studio Code**           | opening and editing code              | [code.visualstudio.com](https://code.visualstudio.com/). On Mac, drag it into **Applications**.                                                                                                    |
| **Git**                          | downloading the code                  | **Mac:** open **Terminal**, run `git --version`, and if macOS offers to install developer tools, click **Install**. **Windows:** [git-scm.com](https://git-scm.com/download/win), default options. |
| **Node.js** 22 or newer          | running tests and backup verification | [nodejs.org](https://nodejs.org/). Not needed just to use or test the extension.                                                                                                                   |
| **A Google account**             | seeing the Calendar result            | Sign in to Google in Chrome so Google Calendar can open.                                                                                                                                           |

### Step 1: Get access to the repo

1. Send the repo owner your GitHub username and ask to be added as a collaborator. (Owner: on GitHub, open the
   repo → **Settings** → **Collaborators** → **Add people**.)
2. Open the invite email from GitHub and click **View invitation** → **Accept invitation**. You can also open
   [github.com/angelacchan1/gcal-add-event-extension/invitations](https://github.com/angelacchan1/gcal-add-event-extension/invitations)
   while signed in.
3. Check: [github.com/angelacchan1/gcal-add-event-extension](https://github.com/angelacchan1/gcal-add-event-extension)
   now shows the code instead of "404".

### Step 2: Get the code into VS Code

1. Open **VS Code**.
2. Open the Command Palette: **Cmd+Shift+P** (Mac) or **Ctrl+Shift+P** (Windows).
3. Type `Git: Clone`, press **Enter**, and choose **Clone from GitHub**.
4. If VS Code asks to sign in to GitHub, click **Allow**, sign in in the browser that opens, approve, and come back to
   VS Code.
5. Type `gcal-add-event-extension` and choose **angelacchan1/gcal-add-event-extension**.
6. Pick where to save it (for example your **Documents** folder) and confirm. Git creates a
   `gcal-add-event-extension` folder there.
7. When VS Code asks **Would you like to open the cloned repository?**, click **Open**. If it asks whether you trust
   the authors, click **Yes, I trust the authors**.
8. Check: the Explorer panel on the left shows `manifest.json`, `src`, `icons`, `vendor`, and `README.md`.

<details>
<summary>Prefer the terminal? (Mac Terminal, or PowerShell on Windows)</summary>

Run these in your home folder:

```bash
cd ~/Documents
git clone https://github.com/angelacchan1/gcal-add-event-extension.git
```

Then in VS Code: **File → Open Folder…** → `Documents/gcal-add-event-extension` → **Open**. If Git asks for a
password, your GitHub password won't work there; use the VS Code steps above instead (they sign you in for you).

</details>

<details>
<summary>Only testing, no VS Code or Git?</summary>

On the repo's GitHub page, click the green **Code** button → **Download ZIP**, then unzip it (double-click on Mac;
right-click → **Extract All** on Windows). Use the unzipped `gcal-add-event-extension-main` folder in step 3. To get
a newer version later, download it again.

</details>

### Step 3: Load the extension in Chrome

You don't need to install or build anything first: the extension runs as-is, and the OCR engine is already in
`vendor/`.

1. Open Chrome, type `chrome://extensions` in the address bar, and press **Enter**.
2. Turn on **Developer mode** (the switch in the top-right corner).
3. Click **Load unpacked** (top left).
4. Choose the `gcal-add-event-extension` folder, the one with `manifest.json` directly inside it. Select the folder
   itself, not a folder inside it, then click **Select** (Mac) or **Select Folder** (Windows).
5. Check: a card for **GCal Add Event Extension 0.5.0** appears with its switch turned on, and there's no red
   **Errors** button.
6. Pin it: click the puzzle-piece icon to the right of the address bar, then the pin next to **GCal Add Event
   Extension**. The sky-blue calendar icon now sits in your toolbar.

### Step 4: Test it

Each test should end with a **review card**. Click **Add to Calendar** and a Google Calendar tab opens with the
event filled in. You don't have to click **Save** there; closing the tab keeps your calendar clean.

Use a normal website for tests 3–6 (Chrome doesn't let extensions run on `chrome://` pages, the Chrome Web Store, or
its PDF viewer). A university events calendar, an Eventbrite or Meetup event page, or an email open in Gmail all
work.

| #   | Test              | What to do                                                                                                                                    | What should happen                                                                          |
| --- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1   | Typed text        | Toolbar icon → **Import events** → **Text** tab → type `Coffee with Sam Fri 3pm @ Libe Café` → **Find the event**                             | Card: "Coffee with Sam", the coming Friday 3:00–4:00 PM, Libe Café                          |
| 2   | Pasted text       | Toolbar icon → **Import events** → **Text** tab → paste the sample below → **Find the event**                                                 | Card: "Fall Career Fair", Oct 20, 1:00–4:00 PM, Barton Hall                                 |
| 3   | Highlighted text  | On a web page, highlight an event's text → right-click → **Add "…" to Google Calendar**                                                       | Card with that event                                                                        |
| 4   | Click to pick     | Press **Control+Shift+4** (Windows: **Ctrl+Shift+4**) or toolbar icon → **Pick an event on this page**, move the pointer over an event, click | The event gets a sky outline and a preview label, then the card opens                       |
| 5   | Screenshot        | Right-click the page → **Screenshot an event → Google Calendar** → drag a box around an event → **Enter**                                     | Card with a preview of the box                                                              |
| 6   | Image on a page   | Right-click an event flyer image → **Add event from this image → Google Calendar**                                                            | "Reading the text in the image…" for a few seconds (longer the first time), then the card   |
| 7   | Pasted screenshot | Copy a screenshot of an event (Mac: **Cmd+Ctrl+Shift+4**; Windows: **Win+Shift+S**), click the toolbar icon, press **⌘V** / **Ctrl+V**        | The image page opens and reads the screenshot                                               |
| 8   | Warnings          | **Text** tab → paste `Study group at 7` → **Find the event**                                                                                  | **Check before adding** lists "No date" and the AM/PM guess; the button says **Add anyway** |
| 9   | Already added     | Repeat test 2 after adding it once                                                                                                            | "You already added this event…"                                                             |
| 10  | Several events    | Highlight a list with two or more events (test 3)                                                                                             | A pager (**‹ ›**) and **Add all**                                                           |
| 11  | Admin dashboard   | Toolbar icon → **Admin dashboard** → create a passcode (6+ characters) → **Load 10 sample events**                                            | Charts and a recent-activity table; your own test events count too                          |

Sample text for test 2:

```text
Fall Career Fair
Oct 20, 1-4pm
Barton Hall
```

Found a problem? Open an issue on the repo's **Issues** tab with the page's address, what you did, what the card
showed, and a screenshot.

### Step 5: Run the tests (optional, needs Node.js)

1. In VS Code, open **Terminal → New Terminal**. It opens in the project folder.
2. Install the developer tools (ESLint, Prettier, TypeScript, the OCR packages). This makes a `node_modules` folder;
   you only need to do it once, and again when `package.json` changes:

   ```bash
   npm install
   ```

3. Run the tests:

   ```bash
   npm test
   ```

   Check: the summary at the end says `fail 0`.

4. Run everything CI runs (lint, formatting, type check, tests) before you commit:

   ```bash
   npm run check
   ```

When VS Code offers to install this repo's **recommended extensions** (ESLint and Prettier), click **Install**. They
show problems and fix formatting as you type.

### Step 6: Change code and see it in Chrome

1. Edit and save a file in VS Code.
2. Go to `chrome://extensions` and click the ↻ (reload) button on the extension's card.
3. Refresh the web page you're testing on. Pages opened before the reload can't reach the new version; the
   extension says "GCal Add Event was just updated. Refresh this page" if you forget.
4. For the toolbar menu, the image page, or the dashboard, close and reopen it.
5. Seeing errors:
   - **Background:** on the extension's card in `chrome://extensions`, click **service worker** to open its console.
   - **On a web page:** open that page's console with **Cmd+Option+J** (Mac) or **Ctrl+Shift+J** (Windows).
   - **Toolbar menu:** right-click the toolbar icon → **Inspect popup**.

### Step 7: Get the latest changes

In VS Code, open the Source Control panel (**Ctrl+Shift+G**), click **…** → **Pull**, or run `git pull` in the VS Code
terminal. Then click ↻ on the extension in `chrome://extensions` (and run `npm install` if `package.json` changed).

### Troubleshooting

| Problem                                               | Fix                                                                                                                                     |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| "Repository not found" or a 404 page                  | You don't have access yet. Accept the invite (step 1) and make sure you're signed in to the GitHub account that was invited.            |
| Git asks for a password and rejects it                | GitHub doesn't accept account passwords for Git. Clone through VS Code (step 2), which signs you in.                                    |
| "Manifest file is missing or unreadable" in Chrome    | You picked the wrong folder. Pick the one that has `manifest.json` directly inside it (step 3).                                         |
| A red **Errors** button on the extension's card       | Click it to read the error, then **Clear all** and reload with ↻. If it comes back, report it with the error text.                      |
| Nothing happens on a page                             | Chrome blocks extensions on `chrome://` pages, the Chrome Web Store, and PDFs. Use **Import events** there. Otherwise refresh the page. |
| "GCal Add Event was just updated. Refresh this page"  | Refresh the tab. This happens after the extension is reloaded.                                                                          |
| The shortcut does nothing                             | On Mac it's **Control**+Shift+4 (Cmd+Shift+4 is the Mac screenshot tool). Check or change it at `chrome://extensions/shortcuts`.        |
| No right-click menu items                             | Reload the extension with ↻, then refresh the page.                                                                                     |
| Google Calendar shows a sign-in page                  | Sign in to your Google account in that tab; the event details stay in the link.                                                         |
| `npm: command not found` or `'npm' is not recognized` | Install Node.js (LTS), then quit and reopen VS Code so its terminal finds it.                                                           |
| "Forgot the passcode?" on the dashboard               | Use the link on the unlock screen. It erases the dashboard's analytics, so the passcode can't be bypassed.                              |

## Use

| Action                     | How                                                                                                            |
| -------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Pick an event on a page    | Toolbar menu → **Pick an event on this page**, or **Ctrl+Shift+4** (Mac: **Control+Shift+4**)                  |
| Screenshot an event        | Right-click the page → **Screenshot an event → Google Calendar** → click the event, or drag and **Enter**      |
| Add highlighted text       | Highlight it → right-click → **Add "…" to Google Calendar** (the shortcut also uses highlighted text)          |
| Add a picture on the page  | Right-click it → **Add event from this image → Google Calendar**                                               |
| Add an image or text       | Toolbar menu → **Image, text, or syllabus**, **⌘V** in the menu, or **What's happening?**                      |
| Add a syllabus             | Image, text, or syllabus → **Syllabus** → drop the PDF or a screenshot → pick dates → **Add all**              |
| Change a time quickly      | Drag the card's **Starts**/**Ends** label sideways, or focus it and use the arrow keys                         |
| Share an event             | Card → **Share** → **Copy link** or **Save QR code**                                                           |
| One-click add, reminders   | Toolbar menu → **Settings**                                                                                    |
| Semester Wrapped           | My dashboard → **Your semester, wrapped**                                                                      |
| Several events found       | **‹ ›** to page through, **Add all N**, or **Make it one event**                                               |
| Add the event              | **Add to Calendar** (or **Add anyway** with warnings), or **Cmd/Ctrl+Enter**                                   |
| Cancel / move the card     | **Esc** / drag it by its blue header                                                                           |
| Go back Home               | The bar at the top of every page: the logo or **Home** (toolbar menu: the logo or **Home**)                    |
| Find any page or action    | **⌘K** (Windows: **Ctrl+K**) or **Search** in the bar at the top of any page                                   |
| Open the dashboard (admin) | **Admin** in the bar at the top of any page, or right-click the toolbar icon → **Analytics dashboard (admin)** |

### Categories

Every event gets one category, suggested automatically (your past corrections first) and changeable in the card:

| Category         | Suggested when                                                       |
| ---------------- | -------------------------------------------------------------------- |
| **Fitness**      | gym, yoga, run, spin, hike, soccer, hockey, intramural, 5K, …        |
| **Academic**     | lecture, class, exam, prelim, pset, office hours, study group, …     |
| **Work**         | meeting, interview, career fair, internship, résumé, info session, … |
| **Social**       | party, mixer, dinner, lunch, brunch, movie, open mic, banquet, …     |
| **Before lunch** | no keyword matched and the event starts before 12pm                  |
| **Other**        | everything else                                                      |

The title is checked first, then the rest of the text.

### What it understands

- **Dates:** `Oct 16`, `October 16, 2026`, `16 Oct`, `10/16`, `16/10`, `16.10.2026`, `2026-10-16`, `today`,
  `tomorrow`/`tmrw`, `Friday`, `the 23rd`, `Friday the 13th`. `next Thursday` means the following week's Thursday (the
  card says so). A numeric date that could be either (`5/10`) follows the browser's language: 10 May in the US, 5
  October in the UK, Europe, Australia, India, and most other places; dotted dates (`05.10.2026`) are always day
  first.
- **Multi-day events:** `Oct 16–18`, `Oct 30 – Nov 2`, `16–18 October`, `Oct 17 9:00 AM – Oct 18 5:00 PM`.
  A short span with daily hours (`Oct 19–20, 9am–4pm`) repeats each day.
- **Times:** `7pm`, `7:30 PM`, `7.30pm`, `7-9pm`, `11-1pm`, `10am to 2pm`, `18:00-20:00`, `between 9 and 11 am`,
  `noon–2pm`, overnight `10pm-2am`. Times with no AM/PM (`at 7`, `6-8`, `11-1`, `3:00-5:00`) are guessed from the hour and words
  like "dinner" or "brunch", and the card asks you to check.
- **Time zones:** `7pm ET`, `10:30 AM (PST)`, `19:00 CET`, `2pm Central Time`.
- **Repeats:** `every Tuesday`, `Tuesdays & Thursdays`, `Mon/Wed/Fri`, `MWF`, `meets Tues and Thurs`,
  `every other Wednesday`, `Mon–Fri`, `daily at 6am`, `first Friday of every month`, plus an end: `until Dec 10`,
  `through November`, `for 6 weeks`, or a span like `Oct 7 – Dec 9`.
- **Places:** `Location:` labels, `Room 302`, `📍 Place`, `@ Place`, `at/in Barton Hall`, building and room numbers
  (`Gates 122`, `Gates G01`), street addresses, video-call links, and names ending in a kind of place
  (`Statler Auditorium`).
- **Titles:** skips greetings and "SAVE THE DATE", reads sentences like "Join us for the Fall Career Fair on…", and
  trims dates, times, and places: `Fall Mixer — Fri, Oct 16 · 7pm` → `Fall Mixer`.
- **Event page data:** schema.org `Event` in JSON-LD or microdata, including venues, online links, and schedules.
- Dates on `RSVP by …`, `Register by …`, `Posted …` sentences are ignored when finding the event's date.

### Accuracy

`npm run accuracy` scores the parser field by field (title, date, times, place, repeat, time zone, category) on
realistic samples: emails, Instagram captions, syllabi, newsletters, event listings, and texts.

| Set                                                            | Samples | Score                          |
| -------------------------------------------------------------- | ------- | ------------------------------ |
| Tuning set (`tests/fixtures/accuracy-cases.js`)                | 45      | 62% before this work, now 100% |
| Held-out set, first run (`tests/fixtures/accuracy-holdout.js`) | 23      | **96%** (dates and times 100%) |

The held-out set was written after tuning, to estimate accuracy on unseen text; its four first-run misses were then
fixed, so it now scores 100% too. Add new real-world misses to the held-out set to keep measuring honestly.

## Analytics dashboard (admin)

The options page opens **My dashboard**. For admins, **Admin** in the bar at the top of every page opens this analytics view after Google identity and admin-role verification. The existing local passcode is an additional browser lock; it does not grant admin status.

**What it shows**, in five tabs (click them, use ← →, or press **1**–**5**; the address remembers the tab):

1. **Overview:** events added as one big number with a per-day chart, this week, top category, and busiest day
   (click any of them for details), an **adding streak** (days in a row with an event added), what's **coming up**
   in the next 7 days, auto-written **highlights**, and a summary of Users.
2. **Users:** how many people have installed the extension and how many use it: active today, in the last 7 days,
   and in the last 30 days, plus active users per day and the versions in use. These come from the anonymous usage
   count across everyone's browsers (see [Counting users](#counting-users)).
3. **Calendar:** a month-style grid of when the events happen (by each event's own date). Choose a day to see its
   events beside the calendar, then **Show in Activity**.
4. **Breakdown:** a donut and a card per category (with a little trend line). Choose a category to filter every tab.
   Also busiest days of the week (the busiest in pink) and how events were captured.
5. **Activity:** every event in the filters, by capture type (**All / Highlighted text / Screenshot / Pasted
   image**), newest or oldest first, and filtered to a chosen day.

Every tab except Users uses this browser's own records and can be filtered by 7 / 14 / 30 days and by category.

**Tools:** _Load 10 sample events_ and _Remove sample data_ (both with **Undo**), _Export CSV_, _Lock_, _Show more_, an
**Auto / Light / Dark** theme switch (the card, popup, and image page use it too), and **Settings** to change the
passcode, forget learned categories, or erase local analytics. Server statistics require the signed-in admin's Google token. **Forgot the
passcode?** The unlock screen has a reset link; it also erases the analytics and the saved usage token, so it can't
be used to get around the passcode.

### What's stored (all in this browser, `chrome.storage.local`)

| Data                                      | Contents                                                                                                                                                 |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Analytics (`analyticsRecords`)            | per event: the day added, the event's date, category, and capture type. **Never** the title, text, site, time, or images.                                |
| History details (`historyDetails`)        | per added event, keyed by its record: the title, and whether it was only opened in a Calendar tab. Never sent to the server.                             |
| "Already added" history                   | a salted one-way fingerprint of each added event's title and date, and the day added                                                                     |
| Learned categories                        | fingerprints of words from titles whose category the user changed (up to 500)                                                                            |
| Settings, admin passcode                  | the theme and the usage-count switch; the passcode as a salted PBKDF2 hash                                                                               |
| Usage count (`usageReporter`)             | a random install ID, the last day the count was sent, and that day's feature flags; deleted when the count is turned off                                 |
| Google session (`chrome.storage.session`) | admin's browser only, until the browser closes or they sign out: the Google sign-in used for the Users section                                           |
| Calendar settings (`calendarPreferences`) | tab or one-click, calendar, color, reminder presets per category, travel time; `calendarConnected` once Calendar is connected                            |
| Recent (`chrome.storage.session`)         | the popup's last five added events (title, day, time, place, link); in memory, gone when Chrome closes                                                   |
| Undo list (`chrome.storage.local`)        | IDs of events API saving created in the last 30 minutes; available after restart, with the same account                                                  |
| Recovery (`eventRecovery`)                | Parsed drafts/batch journals (7 days), receipts with account/calendar/event IDs and parsed details (30 days). Local only; clear in Saved work & privacy. |
| Locale (`localePreferences`)              | Date order, clock display, duration/time zone, source attribution, draft recovery and OCR language.                                                      |
| Service diagnostics (`serviceHealth`)     | Service name, status code, day and count only; expires after 7 days on next use.                                                                         |

Records saved by older versions (which also held titles, sites, and times) are rewritten without them when the
extension updates. Fingerprints use SHA-256 with a random per-browser salt, so they can't be turned back into titles.

> **Scope note:** the Users section counts people across every browser (through the usage server). The event
> sections show events from the browser the dashboard is opened in; seeing all users' events in one place would
> need more from the server, and `analytics-store.js` is written so a remote store can replace the local one.

## Counting users

The anonymous usage count is separate from Google dashboard accounts. It records random install IDs, versions, and
days of use. Users can disable it on the Saved work & privacy page. Counts are estimates, not verified account totals.

Follow [owner setup](SETUP.md) to create the Worker and database. Admin statistics now require
Google sign-in and the server allowlist; `STATS_TOKEN` no longer grants access.

To enable anonymous counting too, run this from the project root with your deployed Worker URL:

```bash
npm run usage-server -- https://gcal-add-event-usage.YOUR-SUBDOMAIN.workers.dev
```

Reload the extension. To disable counting, run `npm run usage-server -- off`. The server keeps no request logs and
deletes anonymous day-by-day rows after 90 days. Request limits are described under
[Server abuse protection](#server-abuse-protection). Personal account history is separate and can be cleared from
**My dashboard > Personalize**.

### The Users tab (product analytics)

The admin dashboard's **Users** tab reads like a product analytics tool, built for the five-second rule: a
one-sentence headline ("38 people used it in the last 30 days, up 52%"), alerts when something needs attention
(falling users, high churn, weak week-1 retention, a big funnel drop-off, an unused feature), then six key numbers
(daily and monthly active users, stickiness = DAU ÷ MAU, week-1 retention, 30-day churn, installs) and the charts:
active users per day, feature adoption, weekly retention cohorts, the onboarding funnel (installed → tried a capture
→ added an event → came back → one-click add), devices, and versions. Filter by period (7, 30, 90 days), new or
returning users, device, and version. It refreshes itself every 30 seconds while open. (There are no plans or tiers
to filter by: the extension is free.) The headline compares with the period before only for 7 and 30 days: the server
keeps daily rows for 90 days, so the 90 days before the last 90 are gone. Retention counts each person from their own
install day, so a week's share only includes people who have reached that week.

Feature adoption, devices, and the funnel need two columns added to the database once (from version 0.8). In
`server/`, run:

```bash
npx --yes wrangler d1 execute gcal-add-event-usage --remote --file=migrations/0002_features_and_os.sql
npx --yes wrangler deploy
```

Until then everything else keeps working, and the tab says the update is needed.

## Website

[`site/`](site/) is a static one-page site (`index.html`, `home.css`, `home.js`) plus `privacy.html`. The homepage
tells the story as you scroll (a flyer is highlighted, the card slides out, the event lands in a week view), then a
bento grid of features that animate on hover, a **live playground** that runs the extension's own parser on whatever
you type (and opens the real Google Calendar link), a black spec sheet, the privacy summary, and install steps. A
glass download bar follows you between the story and the download section. With reduced motion or no JavaScript it
renders as a finished, static page. To publish it:

```bash
npm run package        # writes site/downloads/gcal-add-event-extension.zip (the Download button's file)
```

Then upload the `site/` folder to any static host (GitHub Pages, Netlify, or Vercel). The extension also opens
`site/privacy.html` from its toolbar menu.

## Limitations

- **Frames from other sites:** Chrome doesn't let extensions read them directly. Highlighting there still works
  (using Chrome's copy of the text, without line breaks), and screenshots of them are read with OCR.
- **OCR** reads printed English well; handwriting, heavily stylized fonts, or tiny text may need fixing in the card.
  Chrome can't open iPhone HEIC photos; screenshot them or save them as JPEG first.
- **Guesses are guesses:** AM/PM for unlabeled times, "next Thursday", and how a list splits into events are best
  guesses, which is why the card points them out.
- Chrome blocks extensions on `chrome://` pages, the Chrome Web Store, and its built-in PDF viewer; the popup offers
  "Image, text, or syllabus" there instead (a PDF can be dropped on its Syllabus tab).
- **Syllabus mode** reads rows with a written day ("Oct 14", "10/14"); weekly patterns without dates ("Tuesdays: lab")
  are left out. Scanned PDFs are read with OCR, up to 5 pages.

## How it works

```mermaid
flowchart TD
    subgraph Start["1 · Start a capture"]
        Popup["Toolbar menu<br/>src/popup"]
        Menus["Right-click menus"]
        Keys["Shortcut<br/>Ctrl+Shift+4"]
    end

    Popup -->|"Pick an event on this page"| BG
    Menus --> BG
    Keys --> BG
    Popup -->|"Import events, ⌘V"| Import["Image or text page<br/>src/import"]

    BG["background.js<br/>service worker"] -->|"injects the content scripts<br/>into the tab, with a mode"| Main["content/main.js"]

    subgraph Capture["2 · Capture"]
        Main --> Mode{"Mode"}
        Mode -->|"highlight"| Selected["Highlighted text<br/>read from its frame if needed"]
        Mode -->|"screenshot or auto"| Overlay["selection-overlay.js<br/>click an event or drag a box<br/>selection-geometry.js"]
        Mode -->|"image"| Picture["The right-clicked picture"]
        Overlay --> Extract["text-extractor.js: page text in the box<br/>screenshot.js: cropped capture"]
        Extract -->|"mostly pictures"| Ocr["OCR: offscreen/ocr.js with Tesseract<br/>runs on this computer"]
        Picture --> Ocr
    end

    Import -->|"image"| Ocr
    Import -->|"text"| Parse
    Selected --> Parse
    Extract -->|"real text"| Parse
    Ocr --> Parse

    subgraph Understand["3 · Understand"]
        Parse["event-parser.js with event-text.js,<br/>date-parser.js, time-zones.js, recurrence.js"] --> PageData["page-events.js + structured-data.js<br/>on web pages, the page's own event data<br/>replaces guesses when it matches"]
        PageData --> Memory["calendar-actions.js<br/>learned categories and the 'already added' check,<br/>both answered by the background"]
    end

    subgraph Review["4 · Review"]
        Memory --> Card["event-panel.js: the review card<br/>event-summary.js: plain-English summary<br/>calendar-url.js checkEvent: Check before adding"]
    end

    Card -->|"Add to Calendar or Add anyway"| Link["calendar-url.js<br/>Google Calendar link: dates, ctz, RRULE"]
    Link --> Open["background.js<br/>opens calendar.google.com links only"]
    Open --> GCal["Google Calendar tab, pre-filled<br/>the user clicks Save"]
    Open --> Store[("chrome.storage.local<br/>minimal record, fingerprint,<br/>learned category words")]
    Store --> Dashboard["src/dashboard<br/>admin analytics, behind a passcode"]
```

In words: the toolbar menu, a right-click menu, or the shortcut asks `background.js` to inject the content scripts
into the tab. `main.js` captures text (highlighted, read from the page, or read from a picture with OCR), the parser
turns it into event drafts, and the card shows them for review. Adding builds a Google Calendar link, which the
background opens while saving a minimal record for the dashboard. The image or text page skips the web-page steps
and goes straight to OCR or the parser.

### Project layout

```
manifest.json                   Extension config (Manifest V3)
src/types.d.ts                  Shared data shapes (EventDraft, RepeatRule, EventRecord, Box) for TypeScript checking
src/background.js               Service worker: menus, shortcut, injection, capture, OCR, Calendar, analytics
src/lib/                        Shared logic (all pure logic is unit tested)
  date-parser.js                Dates, spans, and times (including AM/PM guesses)
  time-zones.js                 Time zones in text ("7pm ET") and conversions
  recurrence.js                 Repeating events: detection, menu choices, RRULE
  event-text.js                 Titles and places
  event-parser.js               Builds event drafts and splits lists of events
  structured-data.js            schema.org event data → drafts; matching it to the capture
  event-summary.js              Plain-English summary for the card
  selection-geometry.js         Box math and "click to select" target choice
  categories.js                 Category list + keyword/time suggestions
  category-memory.js            Learns categories from corrections (fingerprinted words)
  fingerprints.js               Salted one-way fingerprints
  font-files.js                 Gets the bundled fonts onto web pages (no network)
  event-history.js              "Already added" check (fingerprints)
  calendar-url.js               Checks the event and builds the Calendar link
  calendar-actions.js           Steps every capture shares (choosing the reader, categories, duplicates, adding, Undo)
  reader-vote.js                Combines the on-device AI's and the built-in reader's events, flagging disagreements
  local-ai-models.js            The on-device models, pinned (files, hashes, sizes) and the Off/Standard/Maximum modes
  local-ai-prompt.js            Gemini's instructions for the on-device AI (generated: npm run local-ai:prompt)
  local-ai-answer.js            Reads and checks an on-device model's answer
  calendar-preferences.js       Settings for adding: tab or one-click, calendar, color, reminders, travel time
  google-calendar.js            One-click add: the Calendar API (events, calendars, conflicts), plain-English errors
  calendar-auth.js              Chrome's Google token for Calendar (separate from dashboard sign-in), one retry
  reminders.js                  Reminder presets per category, in words and in the API's shape
  travel.js                     "Off campus?" and the travel block before an event
  alternatives.js               Other dates and times the text mentions (the card's unsure fields)
  share.js                      Share link and QR code (vendor/qr)
  syllabus.js                   Finds exams, quizzes, deadlines, and days off in a syllabus
  pdf-text.js                   Reads a PDF's text in lines, on this computer (vendor/pdf)
  wrapped.js                    Semester Wrapped numbers
  heatmap.js                    The year heatmap grid
  recent-captures.js            The popup's Recent list (session storage)
  calendar-export.js            .ics files (one or many events, with reminders)
  analytics.js                  Minimal analytics records, summaries, sample data, CSV
  analytics-store.js            Record storage (cleans old records; swappable for a server)
  admin-auth.js                 Admin passcode (salted PBKDF2-SHA256)
  settings.js                   Theme and usage-count settings
  usage-config.js               The usage server's address ("" = the count is off)
  usage-reporter.js             Anonymous usage count: daily ping (with feature flags and device kind), opt-out, stats call
  product-insights.js           The Users tab in words: headline, alerts, six key numbers, adoption, funnel
  image-input.js                Pasted/dropped images → right-sized data URLs
  dom.js                        Tiny safe DOM helpers
src/content/                    Runs inside the web page
  selection-overlay.js          Click-to-select / drag-and-adjust overlay
  text-extractor.js             Reads text inside the box; measures how much is pictures
  screenshot.js                 Crops the tab capture to the box
  page-events.js                Reads the page's JSON-LD and microdata
  progress.js                   "Reading the text in the image…" indicator
  card-widgets.js               Card parts: time scrubbing, unsure-field button, share sheet, flight, Added toast
  event-panel.js                The event card (shadow DOM, light/dark, floating or inline)
  main.js                       Wires the steps together for each mode
src/popup/                      Toolbar menu: capture tiles, Recent, Home and Dashboard
src/settings/                   Settings: one-click add, calendar, color, conflicts, reminders, travel time, theme
src/import/                     "Image, text, or syllabus" page (syllabus-mode.js: the timeline review)
src/offscreen/                  Hidden page that runs OCR and the on-device AI (local-ai.js)
src/personal/                   Public product page, personal dashboard, and simulated feature walkthroughs (options page)
src/dashboard/                  Admin analytics page (verified admin access)
src/ui/theme.js                 Colors (light and dark), fonts, corners, and shadows, shared by every surface
src/ui/apply-theme.js           Adds the fonts, colors, and saved theme to extension pages
src/ui/typography.css           One type system: the same font and title sizes on every extension page
src/ui/base.css                 Shared look for the popup and image page
src/ui/insights.css             Heatmap, stat-card trend lines, smooth tab changes (both dashboards)
src/ui/app-nav.js, app-nav.css  The bar at the top of every page: Home, Add event, My dashboard, Settings (Admin for admins),
                                search (⌘K), the account, and page-to-page transitions
src/ui/components.css           Shared buttons, cards, rows, switches, links, section switcher, empty states (<body class="ui">)
src/ui/navigation.css           Account button and panels, one-row headers, the phone tab bar (both dashboards)
src/ui/popover.js               Small dropdown panels (Esc, click outside, focus)
site/                           Homepage (index.html, home.css, home.js), privacy page (extension-nav.js gives it the
                                extension's bar when opened from the extension), screenshots,
                                assets/parser/ (a copy of the parser for the playground: npm run site:parser)
vendor/tesseract/               Bundled OCR engine + English model (copied by `npm run vendor`)
vendor/webllm/                  WebLLM and the on-device models' compiled code (weights download when turned on)
vendor/pdf/, vendor/qr/         PDF.js (Apache-2.0) and qrcode-generator (MIT), copied by `npm run vendor`
vendor/fonts/                   Plus Jakarta Sans (all text) and Geist Mono (small labels), the only fonts (also in site/assets/fonts)
scripts/                        vendor-ocr.js and vendor-fonts.js (copy the OCR engine and fonts),
                                evaluate-accuracy.js (accuracy report), set-usage-server.js (npm run usage-server)
server/                         The usage server (Cloudflare Worker + D1): worker.js, schema.sql, migrations/, wrangler.toml
tests/                          Unit tests, accuracy test sets (tests/fixtures/)
```

### Design decisions

- **AI is optional.** Gemini reads captures only for AI preview accounts. Everyone else, and every capture Gemini can't
  read, uses the built-in reader on the device (checked against the optional on-device AI), so capture works without
  sign-in.
- **Scoped permissions:** `activeTab`, `scripting`, `contextMenus`, `storage`, `offscreen` (for OCR and the on-device AI), and `identity`
  (for Google login). A host permission allows requests to the configured dashboard server.
- **No Calendar API credentials.** Calendar events use Google's public create-event link. Dashboard authentication
  uses a configured OAuth client and temporary Google tokens.
- **Incomplete events.** Review cards explain missing or inconsistent details and allow opening Calendar anyway.
  Direct requires an event name and valid date, and optionally a start time.
- **Privacy by design.** Analytics keep only dates, categories, and capture types. Duplicate checks and learned
  categories use salted fingerprints. Signed-in dashboard records store dates, categories, and capture methods
  under the verified Google account ID. Ordinary local capture does not send event titles, locations, source text, or images to the dashboard server. For AI preview accounts, captured text goes through that server to Gemini; AI prompts and proposals are not stored in our database. Google receives event details when Calendar opens. Anonymous usage counting is optional and separate.
- **OCR stays on the device.** Tesseract.js and its English model ship inside the extension (about 7 MB).
- **Safe rendering.** Page text is only set via `textContent` / `value`, never `innerHTML`. UI lives in a closed shadow
  DOM. The background only opens `https://calendar.google.com/calendar/render` links.
- **Plain JavaScript, checked by TypeScript.** No build step: files load as-is in the browser and under Node for tests.
  `src/types.d.ts` plus JSDoc comments let `tsc` type-check everything (`npm run typecheck`).
- **One design system.** Plus Jakarta Sans type with mono labels, neutral ink and white, hairlines, and one light sky-blue
  accent, defined once in `src/ui/theme.js` and documented in [DESIGN.md](DESIGN.md).
- **Fonts ship with the extension.** Plus Jakarta Sans and Geist Mono (SIL Open Font License, about 90 KB) are bundled, so no
  page downloads a font. On web pages they're registered under names only this extension uses, so a site's own
  fonts never change.
- **Accessible.** Every color pair is tested against WCAG AA contrast (`tests/theme.test.js`), with keyboard
  support throughout, visible focus, 24px targets, reduced-motion support, and color-blind-safe charts.

## Development

Requires Node.js 22+.

```bash
npm install          # dev tools (ESLint, Prettier, TypeScript) and the OCR packages
npm test             # unit tests (including the accuracy guards)
npx playwright install chromium  # install the browser once for local UI checks
npm run test:e2e      # 15 browser suites, desktop + mobile; no live Google login needed
npm run accuracy     # accuracy report on the tuning set (add -- --holdout or -- --all)
npm run typecheck    # TypeScript check of all the JavaScript
npm run lint         # ESLint
npm run format       # Prettier
npm run check        # lint + format check + typecheck + tests + bundled licenses (run before committing; CI runs this too)
npm run vendor       # copy the OCR engine, fonts, PDF.js, the QR encoder, and WebLLM into vendor/ (after updating them)
npm run local-ai:prompt  # copy Gemini's instructions to the on-device AI (after changing them; a test checks it)
npm run site:parser  # copy the parser into site/assets/parser/ for the homepage playground (a test checks it)
npm run package      # zip the extension into site/downloads/
npm run usage-server -- <address|off>   # point the usage count at your server, or turn it off
```

GitHub Actions runs `npm run check`, the accuracy report, and the browser suites on pushes and pull requests
(`.github/workflows/ci.yml`). Browser failures upload screenshots and traces. See [browser testing](tests/e2e/README.md)
for the fixtures and what still needs a real installed-extension check.

### Welcome and wrong-read reports

A fresh install opens Home (`src/personal/personal.html#overview`), whose Get started section has pinning
instructions, the actual assigned shortcut, and a practice event for tomorrow. Practice opens the real editable
card but never saves an event automatically. Updates do not reopen it.

**Report a wrong read** on the review card opens a public GitHub issue draft only after consent. Users can edit
or remove captured text before opening it. GitHub receives the approved text when the draft opens; users must
submit the issue on GitHub for the owner to receive a report. No screenshots or Google tokens are attached.

### Server abuse protection

The Worker limits usage pings to 60 per minute per connection, protected requests to 600 per minute per connection
before Google authentication, and account requests to 600 per minute per verified account. These permit a 150-event
syllabus import and Undo with room for sign-in and refresh, while blocking rapid floods. Responses use HTTP 429 with
`Retry-After: 60`.

The Cloudflare bindings are configured in `server/wrangler.toml`; activate them by deploying from `server/` with
`npx wrangler@latest deploy`. No separate application or database migration is needed; changes to the limits take
effect when you deploy again. Request bodies are bounded by actual bytes, and a failed rate-limit binding does
not silently allow traffic. Connection keys are hashed and rotated each minute; IP addresses are not saved in D1.

These limits are per Cloudflare location, not globally exact quotas. Distributed or low-rate attackers can still
fake anonymous installs: usage counts are untrusted telemetry, not proof of unique people. A Cloudflare WAF rate-limit
rule on a custom domain can add another layer. [Cloudflare rate-limit documentation](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).

## Roadmap

- [x] Highlight mode: multi-event selections, iframes
- [x] OCR for text inside images (bundled Tesseract.js)
- [x] Recurring events ("every Tuesday")
- [x] Event data from event pages, click-to-select, duplicate warnings, learned categories
- [x] Paste/upload images and text, right-click images, never-a-dead-end warnings, privacy-first analytics, website
- [x] Anonymous user counts (installs and active users) with a small usage server ([`server/`](server/))
- [x] Google-authenticated personal dashboards with account-scoped event metadata and server-enforced admin access
- [x] One "After a capture" setting (card, Calendar tab, or save straight away), local templates, ICS export, and user-perspective feature walkthroughs
- [x] One-click add with Undo, conflicts, reminders, colors, travel time; syllabus mode; share links and QR codes
- [x] Semester Wrapped, year heatmap, live admin counts; quick add with a live preview; Apple-style website
- [x] Product analytics (DAU/MAU, stickiness, retention cohorts, churn, feature adoption, funnel, filters, alerts);
      decluttered navigation (account panel, phone tab bar)
- [x] One bar on every page (Home, Add event, My dashboard, Settings, Admin), so every page leads back Home
- [x] Ready for anyone (0.9): fast on very long text, day-first and dotted dates and times, works on sites with strict
      or hostile CSS, accessible (WCAG 2.1 AA scan clean), Home with Get started on install, abuse protection on the server
- [ ] Chrome Web Store listing
