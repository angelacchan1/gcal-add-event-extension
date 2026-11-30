/**
 * Home: the website's motion (the headline rises in, and each .reveal section as it scrolls into view; see
 * home.css), plus Get started's capture shortcut and copying the practice text.
 */
(function () {
  "use strict";
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    document.documentElement.classList.add("home-motion");
    const reveal = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting) continue;
          target.classList.add("in");
          reveal.unobserve(target);
        }
      },
      { rootMargin: "0px 0px -10% 0px" }
    );
    document.querySelectorAll("#overview-view .reveal").forEach((node) => reveal.observe(node));
  }
  const text = globalThis.SnapCal.practiceEvent.practiceText();
  document.getElementById("practice-text").textContent = text;
  document.getElementById("copy-practice").addEventListener("click", async () => {
    const status = document.getElementById("copy-status");
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = "Copied. Paste it into text import, or highlight it here and right-click.";
    } catch {
      status.textContent = "Copy wasn't available. Select the event text above and copy it manually.";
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
