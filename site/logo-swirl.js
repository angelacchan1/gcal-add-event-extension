/**
 * Hovering over or clicking the logo turns its rainbow one full circle. Shared by the website and the
 * extension's pages.
 *
 * A page can't animate inside an <img>, and Chrome keeps one animation clock per image address, so a
 * spinning logo file would only start from the top once. So each swirl shows a fresh copy of the logo
 * (a new blob: address, so a new clock) whose gradient turns once, then the still logo again, which the
 * finished turn already matches. It stays the same <img> throughout, drawn exactly like the still logo,
 * so nothing shifts, even zoomed in.
 */
(function () {
  "use strict";
  const LOGO = /\/logo\.svg(?:[?#]|$)/;
  const DURATION_MS = 1200;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  /** @type {Map<string, Promise<string | null>>} */
  const copies = new Map();
  /** @type {WeakSet<HTMLImageElement>} */
  const swirling = new WeakSet();

  /**
   * The logo's SVG with its gradient turning one full circle, or null without one. Fetched once per address.
   * @param {string} url
   */
  function spinningCopy(url) {
    if (!copies.has(url)) {
      const text = fetch(url).then((response) =>
        response.ok ? response.text() : Promise.reject(new Error(response.statusText))
      );
      copies.set(url, text.then(withSpin));
    }
    return copies.get(url);
  }

  /**
   * Figma draws an angular gradient as a <foreignObject> in a group placed by a matrix; it turns about
   * that matrix's center.
   * @param {string} text
   */
  function withSpin(text) {
    const gradient = /<g transform="matrix\(([^)]*)\)">(?=<foreignObject)/.exec(text);
    if (!gradient) return null;
    const [, , , , x, y] = gradient[1].trim().split(/[\s,]+/);
    const end = text.indexOf("</g>", text.indexOf("</foreignObject>", gradient.index)) + "</g>".length;
    const style =
      `<style>.swirl{transform-box:view-box;transform-origin:${x}px ${y}px;` +
      `animation:swirl ${DURATION_MS}ms cubic-bezier(0.45,0,0.2,1) both}` +
      "@keyframes swirl{to{transform:rotate(360deg)}}</style>";
    return `${text.slice(0, gradient.index)}${style}<g class="swirl">${text.slice(gradient.index, end)}</g>${text.slice(end)}`;
  }

  /** @param {HTMLImageElement} image */
  async function swirl(image) {
    if (reducedMotion.matches || swirling.has(image)) return;
    swirling.add(image);
    const still = image.getAttribute("src");
    let url = "";
    try {
      const copy = await spinningCopy(image.currentSrc || image.src);
      if (!copy) return;
      url = URL.createObjectURL(new Blob([copy], { type: "image/svg+xml" }));
      // Decoded before it's shown, so the swap can't flash.
      const ready = new Image();
      ready.src = url;
      await ready.decode();
      image.src = url;
      await new Promise((resolve) => setTimeout(resolve, DURATION_MS + 100));
      image.setAttribute("src", still);
    } catch {
      // Couldn't read the logo (a page opened from disk, say): it simply stays still.
    } finally {
      if (url) URL.revokeObjectURL(url);
      swirling.delete(image);
    }
  }

  /** @param {Event} event */
  function onLogo(event) {
    const image = event.target;
    if (image instanceof HTMLImageElement && LOGO.test(image.currentSrc || image.src)) swirl(image);
  }
  document.addEventListener("pointerover", onLogo);
  document.addEventListener("click", onLogo);
})();
