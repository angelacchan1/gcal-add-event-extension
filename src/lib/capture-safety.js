(function (global) {
  "use strict";
  /**
   * The visible part of the tab, only while that tab is still the one showing.
   * @param {any} tabs chrome.tabs
   * @param {any} tab
   * @param {{ retryDelayMs?: number }} [options]
   */
  async function capture(tabs, tab, { retryDelayMs = 600 } = {}) {
    if (tab?.windowId === undefined || tab.id === undefined) throw new Error("No tab to capture.");
    const matches = async () => (await tabs.query({ active: true, windowId: tab.windowId }))[0]?.id === tab.id;
    if (!(await matches())) throw new Error("Return to the event tab and retry the capture.");
    let image;
    try {
      image = await tabs.captureVisibleTab(tab.windowId, { format: "png" });
    } catch (error) {
      // Chrome allows about two captures a second; a quick second snap waits a moment and tries once more.
      if (!/MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND|quota/i.test(String(error?.message))) throw error;
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      image = await tabs.captureVisibleTab(tab.windowId, { format: "png" });
    }
    if (!(await matches()))
      throw new Error("The active tab changed during capture. Return to the event tab and retry.");
    return image;
  }
  const api = { capture };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).captureSafety = api;
})(globalThis);
