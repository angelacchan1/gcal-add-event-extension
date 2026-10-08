/**
 * The extension's global navigation: one slim bar at the top of every extension page (Home,
 * Add event, My dashboard, Settings, and Admin for admins), with the current page highlighted, so
 * every page leads back to Home. Pages keep their own section tabs underneath, the way Apple's
 * site pairs its global bar with a product's own menu.
 *
 * Loaded first in <body>, so the bar is in place before the page draws.
 */
(function (global) {
  "use strict";

  const SESSION_KEY = "googleDashboardSession"; // the Google sign-in session (see google-auth.js)
  const url = (path) => global.chrome?.runtime?.getURL?.(path) ?? `/${path}`;
  const PAGES = Object.freeze([
    { id: "home", label: "Home", href: url("src/personal/personal.html#overview") },
    { id: "add", label: "Add event", href: url("src/import/import.html") },
    { id: "dashboard", label: "My dashboard", href: url("src/personal/personal.html#planner") },
    { id: "settings", label: "Settings", href: url("src/settings/settings.html") },
    { id: "admin", label: "Admin", href: url("src/dashboard/dashboard.html"), adminOnly: true },
  ]);
  // Views of the home page that belong to "My dashboard" rather than "Home".
  const DASHBOARD_VIEWS = ["planner", "activity"];

  /**
   * Which item the current page is.
   * @param {string} pathname
   * @param {string} hash
   */
  function currentPage(pathname, hash) {
    if (pathname.endsWith("/src/import/import.html")) return "add";
    if (pathname.endsWith("/src/settings/settings.html")) return "settings";
    if (pathname.endsWith("/src/dashboard/dashboard.html")) return "admin";
    if (pathname.endsWith("/src/personal/personal.html")) {
      return DASHBOARD_VIEWS.includes(hash.replace(/^#/, "")) ? "dashboard" : "home";
    }
    return "";
  }

  function build() {
    const nav = document.createElement("nav");
    nav.className = "app-nav";
    nav.setAttribute("aria-label", "GCal Add Event");
    const inner = document.createElement("div");
    inner.className = "app-nav-inner";

    const brand = document.createElement("a");
    brand.className = "app-nav-brand";
    brand.href = PAGES[0].href;
    brand.title = "GCal Add Event home";
    const logo = document.createElement("img");
    logo.src = url("icons/icon-32.png");
    logo.alt = "";
    logo.width = 22;
    logo.height = 22;
    const name = document.createElement("span");
    name.textContent = "GCal Add Event";
    brand.append(logo, name);

    const links = document.createElement("div");
    links.className = "app-nav-links";
    for (const page of PAGES) {
      const link = document.createElement("a");
      link.href = page.href;
      link.textContent = page.label;
      link.dataset.nav = page.id;
      if (page.adminOnly) link.hidden = true;
      links.append(link);
    }
    inner.append(brand, links);
    nav.append(inner);
    return nav;
  }

  /**
   * Marks the current page, for sighted users and screen readers alike.
   * @param {HTMLElement} nav
   */
  function highlight(nav) {
    const current = currentPage(location.pathname, location.hash);
    for (const link of /** @type {NodeListOf<HTMLAnchorElement>} */ (nav.querySelectorAll("a[data-nav]"))) {
      const here = link.getAttribute("data-nav") === current;
      if (here) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
      if (here && link.hidden) link.hidden = false; // the admin page always shows its own link
      if (here) reveal(link);
    }
  }

  /**
   * On a phone the links are a row that scrolls sideways; this brings the current one into view.
   * @param {HTMLElement} link
   */
  function reveal(link) {
    const row = link.parentElement;
    if (row.scrollWidth <= row.clientWidth) return;
    row.scrollLeft = link.offsetLeft - row.offsetLeft - (row.clientWidth - link.offsetWidth) / 2;
  }

  /**
   * Shows "Admin" to a signed-in admin (the server still checks; this only declutters the bar for others).
   * @param {HTMLElement} nav
   */
  async function showAdminLink(nav) {
    try {
      const stored = await global.chrome.storage.session.get(SESSION_KEY);
      const session = /** @type {{ user?: { role?: string } } | undefined} */ (stored[SESSION_KEY]);
      const admin = /** @type {HTMLElement} */ (nav.querySelector('[data-nav="admin"]'));
      const onAdminPage = currentPage(location.pathname, location.hash) === "admin";
      admin.hidden = !(session?.user?.role === "admin" || onAdminPage);
    } catch {
      // Without session storage the link just stays hidden.
    }
  }

  /** @type {HTMLElement | null} */
  let mounted = null;
  if (typeof document !== "undefined" && global.chrome?.runtime?.id && !document.querySelector(".app-nav")) {
    mounted = build();
    const nav = mounted;
    document.body.prepend(nav);
    document.documentElement.classList.add("has-app-nav");
    highlight(nav);
    showAdminLink(nav);
    global.addEventListener("hashchange", () => highlight(nav));
    global.chrome.storage?.onChanged?.addListener((changes, area) => {
      if (area === "session" && changes[SESSION_KEY]) showAdminLink(nav);
    });
  }

  /** Re-marks the current page after a page changes its address itself (history.pushState fires no event). */
  function refresh() {
    if (mounted) highlight(mounted);
  }

  const api = { currentPage, refresh, PAGES };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).appNav = api;
})(globalThis);
