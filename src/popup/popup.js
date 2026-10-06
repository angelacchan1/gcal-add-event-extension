/**
 * Toolbar popup: start a capture on this page, open the "Add from an image
 * or text" page (also by pasting an image here or typing a quick event),
 * the "Share anonymous usage count" switch, and links to the privacy page
 * and the personal dashboard.
 */
(function () {
  "use strict";

  const { imageInput, settings, usageConfig } = globalThis.SnapCal;
  const IMPORT_PAGE = "src/import/import.html";
  const PRIVACY_PAGE = "site/privacy.html";
  const settingsStore = settings.createSettingsStore(chrome.storage.local);
  /** @type {(id: string) => any} element types vary by id */
  const $ = (id) => document.getElementById(id);
  const isMac = /mac/i.test(/** @type {any} */ (navigator).userAgentData?.platform ?? navigator.platform);
  // Pages where Chrome never lets extensions run.
  const PROTECTED_PAGE =
    /^(?:chrome|chrome-extension|chrome-search|chrome-untrusted|devtools|edge|about|view-source):|^https:\/\/(?:chromewebstore\.google\.com|chrome\.google\.com\/webstore)/i;

  async function showShortcut() {
    try {
      const commands = await chrome.commands.getAll();
      const shortcut = commands.find((command) => command.name === "start-snap")?.shortcut ?? "";
      $("shortcut-hint").textContent = shortcut;
      $("shortcut-hint").hidden = !shortcut;
    } catch {
      $("shortcut-hint").hidden = true;
    }
  }

  /** @param {string} message */
  function showError(message) {
    $("popup-message").textContent = message;
    $("popup-message").hidden = !message;
  }

  /**
   * Opens the image-and-text page, handing it something to start with.
   * @param {{ kind: "image", dataUrl: string } | { kind: "text", text: string } | null} pending
   */
  async function openImportPage(pending) {
    if (pending) await chrome.storage.session.set({ pendingImport: pending });
    await chrome.tabs.create({ url: chrome.runtime.getURL(IMPORT_PAGE) });
    window.close();
  }

  /**
   * On Chrome's own pages (like chrome://extensions, where you'd be right after
   * reloading the extension), say so up front instead of failing on click.
   */
  async function checkCurrentPage() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      // Opening this menu lets the extension see the tab's address; Chrome's own pages never share it.
      const isProtected = !tab?.url || PROTECTED_PAGE.test(tab.url);
      $("page-note").hidden = !isProtected;
      $("pick-button").disabled = isProtected;
    } catch {
      // If the tab can't be checked, the button still reports problems when clicked.
    }
  }

  async function pickOnPage() {
    showError("");
    $("pick-button").disabled = true;
    try {
      const response = await chrome.runtime.sendMessage({ type: "START_SNAP", mode: "auto" });
      if (!response?.ok) throw new Error(response?.error ?? "Couldn't start.");
      window.close();
    } catch (error) {
      showError(`${error.message} Try “Add from an image or text” instead.`);
    } finally {
      $("pick-button").disabled = !$("page-note").hidden;
    }
  }

  /** The usage switch appears only when the count is set up; turning it off stops the count right away. */
  async function setUpUsageSwitch() {
    if (!usageConfig.USAGE_SERVER) return;
    const toggle = $("usage-toggle");
    toggle.checked = (await settingsStore.get()).shareUsage;
    $("usage-row").hidden = false;
    toggle.addEventListener("change", async () => {
      try {
        await settingsStore.update({ shareUsage: toggle.checked });
      } catch (error) {
        toggle.checked = !toggle.checked;
        showError(error.message);
      }
    });
    $("usage-info").addEventListener("click", () =>
      chrome.tabs.create({ url: chrome.runtime.getURL(`${PRIVACY_PAGE}#usage-count`) })
    );
  }

  $("pick-button").addEventListener("click", pickOnPage);
  $("import-button").addEventListener("click", () => openImportPage(null));
  document.addEventListener("dragover", (event) => {
    if (!Array.from(event.dataTransfer?.types ?? []).includes("Files")) return;
    event.preventDefault();
    document.body.classList.add("dragging");
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  });
  document.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) document.body.classList.remove("dragging");
  });
  document.addEventListener("drop", async (event) => {
    event.preventDefault();
    document.body.classList.remove("dragging");
    const file = Array.from(event.dataTransfer?.files ?? []).find((item) => item.type.startsWith("image/"));
    if (!file) return showError("Choose a PNG or JPEG image.");
    $("import-button").disabled = true;
    try {
      await openImportPage({ kind: "image", dataUrl: await imageInput.toDataUrl(file) });
    } catch (error) {
      showError(error.message);
    } finally {
      $("import-button").disabled = false;
    }
  });
  $("quick-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const text = $("quick-input").value.trim();
    if (!text) return $("quick-input").focus();
    openImportPage({ kind: "text", text });
  });
  document.addEventListener("paste", async (event) => {
    const file = imageInput.imageFromClipboard(event);
    if (!file) return; // pasted text goes into the quick-add box as usual
    event.preventDefault();
    try {
      await openImportPage({ kind: "image", dataUrl: await imageInput.toDataUrl(file) });
    } catch (error) {
      showError(error.message);
    }
  });
  $("privacy-button").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL(PRIVACY_PAGE) }));
  $("dashboard-button").addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
    window.close();
  });

  $("paste-key").textContent = isMac ? "⌘V" : "Ctrl+V";
  showShortcut();
  checkCurrentPage();
  setUpUsageSwitch().catch(() => {
    // Without settings, the switch stays hidden and the background keeps its last choice.
  });
})();
