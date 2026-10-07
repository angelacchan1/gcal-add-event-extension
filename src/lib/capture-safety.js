(function (global) {
  "use strict";
  async function capture(tabs, tab) {
    if (tab?.windowId === undefined || tab.id === undefined) throw new Error("No tab to capture.");
    const matches = async () => (await tabs.query({ active: true, windowId: tab.windowId }))[0]?.id === tab.id;
    if (!(await matches())) throw new Error("Return to the event tab and retry the capture.");
    const image = await tabs.captureVisibleTab(tab.windowId, { format: "png" });
    if (!(await matches()))
      throw new Error("The active tab changed during capture. Return to the event tab and retry.");
    return image;
  }
  const api = { capture };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).captureSafety = api;
})(globalThis);
