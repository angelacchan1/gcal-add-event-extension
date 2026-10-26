/* A compact presentation of the same assistant and editable review flow. */
if (new URLSearchParams(location.search).get("assistant") === "widget") {
  document.documentElement.classList.add("assistant-embedded");
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && window.parent !== window) {
      window.parent.postMessage({ type: "close-ai-assistant" }, location.origin);
    }
  });
}
