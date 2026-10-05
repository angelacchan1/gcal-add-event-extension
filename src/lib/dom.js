/**
 * Tiny DOM helpers shared by the event card and the dashboard.
 * Text always goes in as text nodes, so page or user content can't become markup.
 */
(function (global) {
  "use strict";

  /**
   * Creates an element.
   *  - `style` takes an object of CSS properties (custom properties like "--heat" too)
   *  - `aria-*` and `data-*` keys become attributes
   *  - other keys that exist on the element are set as properties (className, value, …)
   *  - strings in `children` become text nodes; falsy children are skipped
   *
   * @param {string} tag
   * @param {Record<string, any>} [props]
   * @param {Array<Node|string|null|undefined|false>} [children]
   * @returns {HTMLElement}
   */
  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null) continue;
      if (key === "style") setStyles(node, value);
      else if (key.startsWith("aria-") || key.startsWith("data-") || !(key in node)) node.setAttribute(key, value);
      else node[key] = value;
    }
    node.append(
      .../** @type {Array<Node|string>} */ (
        children.filter((child) => child !== null && child !== undefined && child !== false && child !== "")
      )
    );
    return node;
  }

  /**
   * @param {HTMLElement} node
   * @param {Record<string, string>} styles
   */
  function setStyles(node, styles) {
    for (const [name, value] of Object.entries(styles)) {
      if (name.startsWith("--")) node.style.setProperty(name, value);
      else node.style[name] = value;
    }
  }

  /**
   * Parses static, developer-written SVG markup. Never pass page or user content here.
   * @param {string} markup
   * @returns {Element}
   */
  function svgIcon(markup) {
    const template = document.createElement("template");
    template.innerHTML = markup.trim();
    return template.content.firstElementChild;
  }

  const api = { el, svgIcon };
  (global.SnapCal ??= {}).dom = api;
})(globalThis);
