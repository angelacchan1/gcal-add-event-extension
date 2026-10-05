/**
 * Reads the structured event data a page publishes (schema.org JSON-LD
 * scripts and microdata attributes). The data is turned into events by
 * lib/structured-data.js; this file only gets it out of the page.
 *
 * Read-only: nothing on the page is changed, and nothing is sent anywhere.
 */
(function (global) {
  "use strict";

  const MAX_JSON_LD_BLOCKS = 40;
  const MAX_JSON_LD_LENGTH = 500_000;
  const MAX_MICRODATA_ITEMS = 40;
  const MAX_ITEM_DEPTH = 4;
  const EVENT_TYPE = /(?:Event|\/Festival|\/Hackathon|\/CourseInstance)$/i;

  /** @param {Element} element */
  const itemTypeOf = (element) => (element.getAttribute("itemtype") ?? "").trim().split(/\s+/)[0] ?? "";

  /**
   * The value of one microdata property, following the HTML rules for each tag.
   * @param {Element} element
   * @param {number} depth
   */
  function propertyValue(element, depth) {
    if (element.hasAttribute("itemscope")) return readItem(element, depth + 1);
    if (element.hasAttribute("content")) return element.getAttribute("content");
    switch (element.tagName) {
      case "TIME":
        return element.getAttribute("datetime") ?? element.textContent.trim();
      case "A":
      case "AREA":
      case "LINK":
        return /** @type {HTMLAnchorElement} */ (element).href;
      case "IMG":
      case "SOURCE":
      case "VIDEO":
      case "AUDIO":
      case "IFRAME":
        return /** @type {HTMLImageElement} */ (element).src;
      case "DATA":
      case "METER":
        return element.getAttribute("value") ?? "";
      default:
        return element.textContent.replace(/\s+/g, " ").trim();
    }
  }

  /**
   * One microdata item as a plain object ({ "@type": "Event", name: …, location: {…} }).
   * @param {Element} item
   * @param {number} [depth]
   */
  function readItem(item, depth = 0) {
    const data = { "@type": itemTypeOf(item) };
    if (depth > MAX_ITEM_DEPTH) return data;
    for (const element of item.querySelectorAll("[itemprop]")) {
      // Only this item's own properties, not those of items nested inside it.
      if (element.parentElement?.closest("[itemscope]") !== item) continue;
      const value = propertyValue(element, depth);
      for (const name of (element.getAttribute("itemprop") ?? "").split(/\s+/).filter(Boolean)) {
        data[name] = name in data ? [].concat(data[name], value) : value;
      }
    }
    return data;
  }

  /**
   * @param {Element} element
   * @param {(element: Element) => boolean} isEventItem
   */
  function insideAnotherEvent(element, isEventItem) {
    for (
      let parent = element.parentElement?.closest("[itemscope]");
      parent;
      parent = parent.parentElement?.closest("[itemscope]")
    ) {
      if (isEventItem(parent)) return true;
    }
    return false;
  }

  /**
   * @param {Document} [doc]
   * @returns {{ jsonLd: string[], microdata: Array<{ data: object, element: Element }> }}
   */
  function collectPageEvents(doc = document) {
    const jsonLd = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))
      .slice(0, MAX_JSON_LD_BLOCKS)
      .map((script) => script.textContent ?? "")
      .filter((text) => text.length > 0 && text.length <= MAX_JSON_LD_LENGTH);

    const isEventItem = (element) => EVENT_TYPE.test(itemTypeOf(element));
    const microdata = Array.from(doc.querySelectorAll("[itemscope][itemtype]"))
      .filter(isEventItem)
      // Skip events nested in other events (their parts, not separate events).
      .filter((element) => !insideAnotherEvent(element, isEventItem))
      .slice(0, MAX_MICRODATA_ITEMS)
      .map((element) => ({ data: readItem(element), element }));

    return { jsonLd, microdata };
  }

  (global.SnapCal ??= {}).pageEvents = { collectPageEvents };
})(globalThis);
