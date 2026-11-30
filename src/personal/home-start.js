/**
 * Home's Get set up card: the capture shortcut, and copying the practice text.
 */
(function () {
  "use strict";
  const text = globalThis.SnapCal.practiceEvent.practiceText();
  document.getElementById("practice-text").textContent = text;
  document.getElementById("copy-practice").addEventListener("click", async () => {
    const status = document.getElementById("copy-status");
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = "Copied. Paste it into the box above, or into Add event.";
    } catch {
      status.textContent = "Copy wasn't available. Open the practice event instead.";
    }
  });
  document.getElementById("configure-shortcut").addEventListener("click", () => {
    chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
  });
  chrome.commands
    .getAll()
    .then((commands) => {
      const shortcut = commands.find((command) => command.name === "start-snap")?.shortcut;
      document.getElementById("capture-shortcut").textContent = shortcut || "Not set";
      document.getElementById("configure-shortcut").hidden = Boolean(shortcut);
    })
    .catch(() => {});
})();
