/* Download feedback keeps the native file download and makes installation discoverable. */
(function () {
  "use strict";
  const links = [...document.querySelectorAll('a[download][href$=".zip"]')];
  if (!links.length) return;
  const dialog = document.createElement("dialog");
  dialog.className = "download-guide";
  dialog.setAttribute("aria-labelledby", "download-guide-title");
  const title = document.createElement("h2");
  title.id = "download-guide-title";
  title.textContent = "Make it yours in a minute.";
  const status = document.createElement("p");
  status.className = "download-guide-status";
  status.setAttribute("role", "status");
  const steps = document.createElement("ol");
  for (const text of [
    "Unzip the downloaded file into a folder you can keep.",
    "Open chrome://extensions in Google Chrome and turn on Developer mode.",
    "Choose Load unpacked, then select the unzipped folder.",
    "Pin GCal Add Event from Chrome’s extensions menu. You’re ready to capture.",
  ]) {
    const item = document.createElement("li");
    item.textContent = text;
    steps.append(item);
  }
  const actions = document.createElement("div");
  actions.className = "download-guide-actions";
  const copy = document.createElement("button");
  copy.type = "button";
  copy.textContent = "Copy extensions address";
  const retry = document.createElement("a");
  retry.download = "";
  retry.textContent = "Download again";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "download-guide-close";
  close.textContent = "Got it";
  actions.append(copy, retry, close);
  dialog.append(title, status, steps, actions);
  document.body.append(dialog);
  let opener = null;
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText("chrome://extensions");
      status.textContent = "Address copied. Paste it into Chrome’s address bar.";
    } catch {
      status.textContent = "Type chrome://extensions in Chrome’s address bar to continue.";
    }
  });
  function requested(event) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const link = event.currentTarget;
    if (link.dataset.instructionsOnly === "true") event.preventDefault();
    if (!dialog.contains(link)) opener = link;
    retry.href = link.href;
    retry.hidden = link.dataset.instructionsOnly === "true";
    status.textContent = retry.hidden
      ? "You’re already using the extension. These steps explain installation in another Chrome profile."
      : "Download requested. If it doesn’t start, choose Download again below.";
    if (!dialog.open) dialog.showModal();
    close.focus({ preventScroll: true });
  }
  for (const link of [...links, retry]) {
    link.classList.add("download-action");
    if (link.hasAttribute("data-local-download")) {
      // A packaged extension does not contain a copy of its own ZIP. Keep the installation guide useful there.
      let ready = false;
      const available = fetch(link.href, { method: "HEAD" })
        .then((response) => response.ok)
        .catch(() => false)
        .then((exists) => {
          if (!exists) {
            link.dataset.instructionsOnly = "true";
            link.textContent = "Installation guide";
            link.removeAttribute("download");
            link.href = "#overview";
          }
          ready = true;
        });
      link.addEventListener("click", (event) => {
        if (!ready && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
          event.preventDefault();
          available.then(() => link.click());
          return;
        }
        requested(event);
      });
    } else link.addEventListener("click", requested);
  }
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      dialog.close();
  });
  dialog.addEventListener("close", () => {
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  });
})();
