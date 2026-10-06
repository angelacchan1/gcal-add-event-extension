# Install and test the extension

You only need **Google Chrome** and a **Google account**. No VS Code, Git, or Node.js required.

## 1. Download

1. Open [the GitHub repo](https://github.com/angelacchan1/gcal-add-event-extension) and select the **main** branch.
2. Click the green **Code** button > **Download ZIP**.
3. Open **Downloads** and extract the ZIP:
   - **Mac:** double-click the ZIP.
   - **Windows:** right-click the ZIP > **Extract All...** > **Extract**.
4. Move the extracted folder into **Documents**. Keep it there while using the extension.

## 2. Install in Chrome

1. Open Chrome. If needed, [download Chrome here](https://www.google.com/chrome/) and follow the installer prompts.
2. Type `chrome://extensions` in Chrome's address bar and press **Enter**.
3. Turn on **Developer mode** in the top-right corner.
4. Click **Load unpacked**.
5. Choose the extracted folder containing `manifest.json` directly inside it, then click **Select** or **Select Folder**. If there is another folder inside, open it to find `manifest.json`.
6. Confirm **GCal Add Event Extension** appears and is switched on.
7. Click the puzzle-piece icon beside Chrome's address bar, then the **pin** beside the extension.

## 3. Test it

1. Open [Google Calendar](https://calendar.google.com/) and sign in.
2. Click the extension's toolbar icon > **Add from an image or text** > **Text**.
3. Paste:

   ```text
   Team Demo
   November 12, 2026, 2:00-3:00 PM
   Location: Barton Hall
   ```

4. Click **Find the event**. Check the title, date, times, time zone, and location.
5. Click **Add to Calendar** and check the prefilled Google Calendar event. Click **Save** to create it, or close the tab without saving.

To test a real page, open [Cornell's events calendar](https://events.cornell.edu/), open an event, highlight its details, and right-click > **Add ... to Google Calendar**. Refresh the page first if it was open before installation.

If something goes wrong, [create an issue](https://github.com/angelacchan1/gcal-add-event-extension/issues/new) with the page link, what you clicked, what happened, and a screenshot.
