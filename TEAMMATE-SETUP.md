# Install and test the GCal Add Event Extension

Follow these steps on a Mac or Windows computer. The extension runs inside Google Chrome; it is not a separate desktop app.

## 1. Open the GitHub repository

## 2. Download the extension

1. On the repository page, click the **Code** tab near the top if it is not already selected.
2. Above the file list, check that the branch selector says **main**. If it does not, click it and select **main**, unless Angela gave you a different branch to test.
3. Click the green **Code** button above the file list.
4. In the menu, click **Download ZIP**.
5. Wait for `gcal-add-event-extension-main.zip` to finish downloading. It will normally be in your **Downloads** folder. A different branch will have a different folder name.

These are GitHub's [source download steps](https://docs.github.com/en/repositories/working-with-files/using-files/downloading-source-code-archives).

### On Mac

1. Click **Finder** in the Dock.
2. Click **Downloads** in the sidebar.
3. Double-click `gcal-add-event-extension-main.zip`. If your browser already extracted it, use the folder that is already there.
4. Find the resulting `gcal-add-event-extension-main` folder.
5. Drag that folder into **Documents** in the Finder sidebar so you have a permanent place to keep it.
6. Open **Documents**, then open the folder. Confirm that `manifest.json`, `src`, `icons`, and `vendor` are directly inside it.

### On Windows

1. Open **File Explorer** from the taskbar, or press **Windows+E**.
2. Click **Downloads** in the sidebar.
3. Right-click `gcal-add-event-extension-main.zip` and click **Extract All...**. On some versions, you may need **Show more options** first.
4. Click **Browse...**, choose **Documents**, and select or create a folder named `gcal-add-event-extension` as the extraction destination.
5. Click **Extract**.
6. Open the extracted files. Windows may create an outer folder containing another folder named `gcal-add-event-extension-main`. Open the inner folder if needed.
7. Find the folder with `manifest.json`, `src`, `icons`, and `vendor` directly inside it. This is the folder you will select in Chrome.

Keep this extracted folder in place after installation. Chrome loads the extension from it. Do not select the ZIP file or delete the extracted folder while using the extension.

## 3. Install or open Google Chrome

If you already use Chrome, open it and skip to the version check below.

1. Open [google.com/chrome](https://www.google.com/chrome/).
2. Click **Download Chrome** and follow the download prompts.
3. **Mac:** open the downloaded `.dmg` file and drag **Google Chrome** onto **Applications** in the installer window. Open **Applications**, double-click **Google Chrome**, and click **Open** if macOS asks.
4. **Windows:** open the downloaded `ChromeSetup.exe`, approve the installation prompt if one appears, and wait for Chrome to install and open.
5. In Chrome, click the address bar, type `chrome://settings/help`, and press **Enter**. Let Chrome check for updates and click **Relaunch** if offered. The extension requires Chrome 123 or newer.
6. Open [Google Calendar](https://calendar.google.com/) in Chrome and sign in to the Google account you want to test with.

## 4. Load the extension into Chrome

1. In Chrome, click the address bar at the top.
2. Type `chrome://extensions` and press **Enter**. Type this in the address bar, not a Google search box.
3. Turn on **Developer mode** using the switch in the upper-right corner.
4. Click **Load unpacked** in the upper-left area.
5. In the folder chooser, go to **Documents** and find the folder you extracted in step 2.
6. Select the folder with `manifest.json` directly inside it. Do not select `src`, `vendor`, or the ZIP file.
7. Click the folder confirmation button, usually **Select** on Mac or **Select Folder** on Windows.
8. Confirm that **GCal Add Event Extension** appears on the extensions page and its switch is turned on. The current manifest version is **0.5.0**; a later download may show a newer version.

This follows Chrome's [instructions for loading an unpacked extension](https://support.google.com/chrome/a/answer/2714278?hl=en).

## 5. Pin the extension to your toolbar

1. Click the puzzle-piece **Extensions** icon near the upper-right corner of Chrome, next to the address bar.
2. Find **GCal Add Event Extension** in the list.
3. Click the pin icon beside its name.
4. Confirm that the extension's calendar icon now appears beside the address bar.
5. Click that calendar icon to open its menu.

Setup is complete. You do not need to install VS Code, Git, Node.js, run terminal commands, or start a server to use this extension.

## 6. Test pasted event text first

1. Click the extension's calendar icon in the Chrome toolbar.
2. Click **Add from an image or text**.
3. On the page that opens, click the **Text** tab.
4. Click inside the text field and paste this sample:

   ```text
   Team Demo
   November 12, 2026, 2:00-3:00 PM
   Location: Barton Hall
   ```

5. Click **Find the event**.
6. Check the review card. It should identify **Team Demo**, **November 12, 2026**, **2:00-3:00 PM**, and **Barton Hall**. Check the time zone too; this sample does not specify one.
7. Click **Add to Calendar**. If the card shows warnings, read them and correct the fields before proceeding.
8. A Google Calendar tab should open with the event details filled in. Compare its title, date, times, and location with the review card.
9. To test without creating an actual event, close the Google Calendar tab before clicking **Save**.
10. To test saving too, click **Save**, then find the event on November 12, 2026. Delete the test event afterward if desired.

The extension may record that you added an event when it opens Google Calendar, even if you close the Calendar tab without saving. A duplicate warning on a later attempt can therefore be expected.

## 7. Test the other ways to capture events

Use an ordinary web page such as [Cornell's events calendar](https://events.cornell.edu/). Open an individual event with a visible title, date, time, and location. Refresh the page if it was open before you installed the extension.

### Highlight text

1. Drag across the event's title, date, time, and location to highlight them.
2. Right-click the highlighted text. On a Mac trackpad, click with two fingers, or hold **Control** while clicking.
3. Click the menu item beginning **Add** and ending **to Google Calendar**. It includes a preview of your selected text.
4. Compare the review card with the original page.
5. Click **Add to Calendar** and compare the Google Calendar fields. Close the tab without saving if you are only checking extraction.

### Pick an event on the page

1. Click the extension's toolbar icon.
2. Click **Pick an event on this page**.
3. Move your pointer over the event. Look for an outline and event preview.
4. Click the event and check the review card. You can also drag a box around the event to select an area.
5. Press **Esc** to cancel if needed.

### Capture an area as a screenshot

1. Right-click the web page.
2. Click **Screenshot an event** followed by **Google Calendar**.
3. Click and drag a box around the event's title and details.
4. Press **Enter** to confirm the selection.
5. Wait for the review card and compare the extracted details with the page.

### Upload a flyer or screenshot

1. Save an event flyer or screenshot as a PNG or JPEG on your computer.
2. Click the extension's toolbar icon, then **Add from an image or text**.
3. Select the image tab if necessary and drag the image file from Finder or File Explorer into the image drop area.
4. Wait while the extension reads the image. The first attempt may take longer.
5. Compare the review card with the image, especially the date, AM/PM, location, and any small text.

For a picture directly on a website, you can instead right-click the picture and choose **Add event from this image** followed by **Google Calendar**.

Do page-based tests on regular websites. Chrome restricts extensions on internal `chrome://` pages and the Chrome Web Store. For PDF content, use a screenshot with the image import route.

## 8. Report what you find

1. Open [the repository's Issues page](https://github.com/angelacchan1/gcal-add-event-extension/issues).
2. Click **New issue**. If GitHub shows templates, choose the appropriate one or the blank-issue option.
3. Use a specific title, such as `Flyer test: 3 PM was extracted as 3 AM`.
4. Include your operating system, Chrome version from `chrome://settings/help`, extension version from `chrome://extensions`, page URL or sample text, exact actions, expected result, and actual result.
5. Attach a screenshot of the source event and review card if possible. Avoid sharing private emails or personal calendar details.
6. Click **Submit new issue** or **Create**, whichever GitHub shows.

## 9. Get a newer version later

ZIP downloads do not update automatically.

1. Return to [the repository](https://github.com/angelacchan1/gcal-add-event-extension) and repeat **Code > Download ZIP**.
2. Extract the new ZIP into a new permanent folder in **Documents**.
3. Open `chrome://extensions` and switch off the old copy of **GCal Add Event Extension**.
4. Click **Load unpacked** and select the new folder containing `manifest.json`.
5. Confirm the new copy is enabled, then pin it if necessary.
6. Refresh any web pages you are testing on and reopen the extension menu.

Keep the old copy disabled to avoid testing the wrong version. Loading from another folder may create a separate extension with separate local settings and history. To keep the existing installation and its local data, replace the contents of its existing folder with the newly extracted files, then click its reload button in `chrome://extensions`.

## Optional: Install VS Code to inspect or edit the files

These steps are for teammates who want to read or change code. They are not required for testing.

1. Open [the VS Code download page](https://code.visualstudio.com/download).
2. Choose the download for your operating system.
3. **Mac:** open the downloaded ZIP if necessary, then drag **Visual Studio Code** into **Applications**. Open it from Applications.
4. **Windows:** open the downloaded installer, follow the setup prompts, and launch **Visual Studio Code** when installation finishes.
5. In VS Code, click **File > Open Folder...**.
6. Select the same extracted extension folder you loaded into Chrome and click **Open** or **Select Folder**.
7. If the workspace trust prompt appears, approve it if you trust this repository's authors.
8. Click files in the Explorer sidebar to read or edit them. After editing, save with **Cmd+S** on Mac or **Ctrl+S** on Windows.
9. Open `chrome://extensions`, click the extension's reload button, and refresh the web page being tested. Close and reopen the toolbar menu or import page too.

For automated tests, also install [Node.js LTS](https://nodejs.org/en/download), reopen VS Code, click **Terminal > New Terminal**, run `npm install`, then run `npm test`. The project requires Node.js 20 or newer. The [README](README.md) has the full developer workflow, including Git cloning and pulling updates.

## Troubleshooting

| What you see                                     | What to do                                                                                                                                                            |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub says 404                                  | Sign in with the invited account and accept Angela's invitation.                                                                                                      |
| Chrome says the manifest is missing              | Select the extracted folder with `manifest.json` directly inside it. Check for an extra outer folder.                                                                 |
| Developer mode or Load unpacked is unavailable   | If Chrome is managed by your school or employer, ask its administrator whether loading this extension is allowed.                                                     |
| The extension is missing from the toolbar        | Click the puzzle-piece Extensions icon and pin it. Check that its switch is on in `chrome://extensions`.                                                              |
| No right-click menu or nothing happens on a page | Refresh the page, check that the extension is enabled, and try an ordinary web page.                                                                                  |
| An error appears on the extension card           | Click **Errors**, capture the message, and include it in your issue report.                                                                                           |
| Google Calendar asks you to sign in              | Sign in to your Google account, then retry **Add to Calendar** if the event form does not reopen.                                                                     |
| Text from an image is incorrect                  | Try a sharper PNG/JPEG, include all event details in the image, and correct the review fields before adding.                                                          |
| The shortcut does not work                       | Use the toolbar button. To inspect shortcuts, type `chrome://extensions/shortcuts` in Chrome. On Mac the extension uses **Control+Shift+4**, not **Command+Shift+4**. |
