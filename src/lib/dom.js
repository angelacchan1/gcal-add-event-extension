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

  // Locked on the element that holds the extension's UI on a web page, so a site's CSS can't hide or move it.
  const HOST_STYLES = [
    ["all", "initial"],
    ["display", "block"],
    ["visibility", "visible"],
    ["opacity", "1"],
    ["transform", "none"],
    ["filter", "none"],
    ["contain", "none"],
  ];

  /**
   * The element that holds a piece of the extension's UI (in its shadow root) on any web page. Its tag is one no
   * site styles (some hide every div), and inline !important styles beat even a site's !important rules.
   * @param {string} id
   * @param {Document} [doc]
   * @returns {HTMLElement}
   */
  function uiHost(id, doc = document) {
    const host = doc.createElement("gcal-add-event");
    host.id = id;
    for (const [property, value] of HOST_STYLES) host.style.setProperty(property, value, "important");
    return host;
  }

  /**
   * A shared empty-state structure; all supplied copy is rendered as text.
   * @param {{title: string, text: string, icon?: string, href?: string, label?: string}} options
   */
  function emptyState({ title, text, icon, href, label }) {
    const calendar =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18"/></svg>';
    return el("div", { className: "empty empty-state" }, [
      el("span", { className: "empty-icon empty-state-icon", "aria-hidden": "true" }, [svgIcon(icon || calendar)]),
      el("strong", {}, [title]),
      el("p", {}, [text]),
      href && label ? el("a", { className: "button ghost", href }, [label]) : null,
    ]);
  }

  // Events that typing and editing send. A closed shadow root reports them as coming from the host element,
  // which pages can't tell apart from a click on the page itself.
  const KEY_EVENTS = Object.freeze(["keydown", "keypress", "keyup", "beforeinput", "input", "paste", "cut", "copy"]);

  /**
   * Stops typing inside `host` from reaching the page's own key handlers (they'd see the host, not a text
   * field, and some pages then steal focus). Listeners added in the capture phase still run first, so the
   * card's own Esc and Cmd/Ctrl+Enter shortcuts on the document keep working.
   * @param {EventTarget} host
   */
  function keepKeysInside(host) {
    for (const type of KEY_EVENTS) host.addEventListener(type, (event) => event.stopPropagation());
  }

  const api = { el, svgIcon, uiHost, emptyState, keepKeysInside, KEY_EVENTS };
  (global.SnapCal ??= {}).dom = api;
})(globalThis);
