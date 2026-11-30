/**
 * The extension's global navigation: one slim bar at the top of every extension page. The logo (Home)
 * is at the far left; the places (Add event, My dashboard, Drafts & History, Settings, Support, and Admin for
 * admins), search, and the account are together at the right. On narrow screens the places fold into a
 * menu. The current page is marked.
 *
 * The bar is the same on every page and is drawn complete in its first frame, so moving between pages
 * doesn't flicker:
 *  - Search (⌘K / Ctrl+K): every page and action, whatever the page adds with registerCommands(), and,
 *    once you type, your own saved events and unfinished drafts (read from this device).
 *  - The account: Sign in and Sign up, or a round initial that opens a menu. It starts from the account
 *    the bar last showed (kept on this device) and is corrected once the sign-in is read. A page with its
 *    own sign-in code (marked data-app-nav-account, the home page) gets the same controls, which press its
 *    own buttons; registerAccountItems() adds its entries to the account menu.
 *
 * Loaded first in <body>, so the bar is in place before the page draws.
 */
(function (global) {
  "use strict";

  if (typeof document !== "undefined" && new URLSearchParams(location.search).get("assistant") !== "widget") {
    const widget = document.createElement("script");
    widget.src = new URL("assistant-widget.js", /** @type {HTMLScriptElement} */ (document.currentScript).src).href;
    document.head.append(widget);
  }

  const SESSION_KEY = "googleDashboardSession"; // the Google sign-in session (see google-auth.js)
  const url = (path) => global.chrome?.runtime?.getURL?.(path) ?? `/${path}`;
  // The logo is Home, so Home isn't repeated as a link.
  const HOME = url("src/personal/personal.html#overview");
  const PAGES = Object.freeze([
    { id: "add", label: "Add event", href: url("src/import/import.html") },
    { id: "dashboard", label: "Dashboard", href: url("src/personal/personal.html#planner") },
    { id: "saved", label: "Drafts & History", href: url("src/workspace/workspace.html") },
    { id: "settings", label: "Settings", href: url("src/settings/settings.html") },
    { id: "support", label: "Support", href: url("src/personal/personal.html#support") },
  ]);
  // Views of the home page that belong to "My dashboard" rather than "Home".
  const DASHBOARD_VIEWS = ["planner", "activity"];

  // Everywhere search can take you. Keywords are other words people might type.
  const COMMANDS = Object.freeze([
    { label: "Home", path: "src/personal/personal.html#overview", keywords: "start overview product" },
    { label: "Add an event from text", path: "src/import/import.html#text", keywords: "paste email message type" },
    {
      label: "Add an event from an image",
      path: "src/import/import.html#image",
      keywords: "screenshot photo flyer picture poster",
    },
    { label: "AI assistant", path: "src/import/import.html#ai", keywords: "ai assistant study plan extract events" },
    { label: "Add a syllabus", path: "src/import/import.html#syllabus", keywords: "pdf course class schedule term" },
    { label: "Import an .ics file", path: "src/import/import.html#ics", keywords: "calendar file ical import" },
    { label: "Try a practice event", path: "src/import/import.html?practice=1", keywords: "tutorial demo learn" },
    { label: "My dashboard", path: "src/personal/personal.html#planner", keywords: "planner week events" },
    { label: "My activity", path: "src/personal/personal.html#activity", keywords: "history added" },
    { label: "Unfinished drafts", path: "src/workspace/workspace.html#drafts", keywords: "recover resume saved work" },
    { label: "Save history", path: "src/workspace/workspace.html#receipts", keywords: "undo receipts saved work" },
    { label: "Drafts & History", path: "src/workspace/workspace.html", keywords: "drafts batches receipts" },
    {
      label: "Privacy & Data",
      path: "src/settings/settings.html#privacy",
      keywords: "data delete local privacy analytics",
    },
    { label: "Settings", path: "src/settings/settings.html", keywords: "preferences reminders theme color dark" },
    { label: "Connect Google Calendar", path: "src/settings/settings.html", keywords: "one-click save account" },
    {
      label: "Getting started",
      path: "src/personal/personal.html#overview",
      keywords: "welcome help shortcut pin practice",
    },
    { label: "Privacy policy", path: "site/privacy.html", keywords: "data what's sent" },
    { label: "Admin dashboard", path: "src/dashboard/dashboard.html", keywords: "analytics users", adminOnly: true },
  ]);

  /**
   * Which item the current page is.
   * @param {string} pathname
   * @param {string} hash
   */
  function currentPage(pathname, hash) {
    if (pathname.endsWith("/src/import/import.html")) return "add";
    if (pathname.endsWith("/src/settings/settings.html")) return "settings";
    if (pathname.endsWith("/src/dashboard/dashboard.html")) return "admin";
    if (pathname.endsWith("/src/dashboard/operations.html")) return "admin";
    if (pathname.endsWith("/src/workspace/workspace.html")) return "saved";
    if (pathname.endsWith("/src/personal/personal.html")) {
      const view = hash.replace(/^#/, "");
      if (DASHBOARD_VIEWS.includes(view)) return "dashboard";
      return view === "support" ? "support" : "home";
    }
    return "";
  }

  /**
   * Commands matching a search, best first: every word must appear in the label or keywords, and labels
   * that start with the first word come first.
   * @template {{ label: string, keywords?: string }} T
   * @param {string} query
   * @param {T[]} commands
   * @returns {T[]}
   */
  function matchCommands(query, commands) {
    const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return commands;
    return commands
      .map((command, index) => {
        const label = command.label.toLowerCase();
        const text = `${label} ${(command.keywords ?? "").toLowerCase()}`;
        if (!words.every((word) => text.includes(word))) return null;
        const score = label.startsWith(words[0]) ? 0 : label.includes(words[0]) ? 1 : 2;
        return { command, score, index };
      })
      .filter(Boolean)
      .sort((a, b) => a.score - b.score || a.index - b.index)
      .map((entry) => entry.command);
  }

  /**
   * The user's own events as search results: confirmed saves open Save history filtered to that event, and
   * unfinished drafts reopen in the card. Titles stay on this device; this only reads local storage.
   * @param {{ drafts?: any[], receipts?: any[] }} state the RECOVERY_LIST answer
   * @returns {Array<{ label: string, keywords: string, path: string, group: string }>}
   */
  function eventCommands(state) {
    const title = (event) =>
      String(event?.title ?? "")
        .trim()
        .slice(0, 120);
    const dateWords = (event) => {
      const date = String(event?.date ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
      const month = new Date(`${date}T12:00:00`).toLocaleString("en-US", { month: "long" });
      return `${date} ${month} ${month.slice(0, 3)}`;
    };
    const seen = new Set();
    const results = [];
    for (const receipt of [...(state?.receipts ?? [])].sort((a, b) => (b.at ?? 0) - (a.at ?? 0))) {
      if (receipt?.undone) continue;
      for (const event of receipt?.events ?? []) {
        const label = title(event);
        const key = `${label.toLowerCase()}|${event?.date ?? ""}`;
        if (!label || seen.has(key)) continue;
        seen.add(key);
        results.push({
          label,
          keywords: `event saved added ${dateWords(event)} ${event?.location ?? ""}`.trim(),
          path: `src/workspace/workspace.html?q=${encodeURIComponent(label)}#receipts`,
          group: receipt.mode === "saved" ? "Saved event" : "Opened in Calendar",
        });
      }
    }
    for (const draft of [...(state?.drafts ?? [])].sort((a, b) => (b.at ?? 0) - (a.at ?? 0))) {
      const label = title(draft?.events?.[0]) || "Untitled draft";
      results.push({
        label,
        keywords: `draft unfinished ${dateWords(draft?.events?.[0])}`.trim(),
        path: `src/import/import.html?draft=${encodeURIComponent(String(draft?.id ?? ""))}`,
        group: "Unfinished draft",
      });
    }
    return results;
  }

  // ---------- Building the bar ----------

  /**
   * @param {string} tag
   * @param {Record<string, any>} [props] aria-*, data-*, and unknown keys become attributes
   * @param {Array<Node|string|null|false|undefined>} [children]
   */
  function make(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key.startsWith("aria-") || key.startsWith("data-") || !(key in node)) node.setAttribute(key, String(value));
      else node[key] = value;
    }
    node.append(.../** @type {Array<Node|string>} */ (children.filter(Boolean)));
    return node;
  }
  /** Developer-written SVG only. */
  function icon(markup) {
    const template = document.createElement("template");
    template.innerHTML = markup;
    return template.content.firstElementChild;
  }
  const SEARCH_ICON =
    '<svg class="app-nav-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';
  const isMac = /Mac|iPhone|iPad/.test(global.navigator?.platform || global.navigator?.userAgent || "");

  function build() {
    const nav = make("nav", { className: "app-nav", "aria-label": "GCal Add Event" });
    const brand = make("a", { className: "app-nav-brand", href: HOME, title: "GCal Add Event home" }, [
      make("img", { src: url("icons/logo.svg"), alt: "", width: 22, height: 22 }),
      make("span", {}, ["GCal Add Event"]),
    ]);
    const links = make(
      "div",
      { className: "app-nav-links" },
      PAGES.map((page) =>
        make("a", { href: page.href, "data-nav": page.id, hidden: page.adminOnly ? true : undefined }, [page.label])
      )
    );
    const search = make(
      "button",
      {
        type: "button",
        className: "app-nav-search",
        "aria-label": "Search your events and pages",
        "aria-keyshortcuts": isMac ? "Meta+K" : "Control+K",
        title: `Search (${isMac ? "⌘K" : "Ctrl+K"})`,
      },
      [icon(SEARCH_ICON), make("span", { className: "app-nav-search-label" }, ["Search"])]
    );
    search.addEventListener("click", openPalette);
    // The shortcut sits in the pill but outside the button, so the button's name is just what it says
    // (aria-keyshortcuts announces the shortcut).
    const searchPill = make("span", { className: "app-nav-search-pill" }, [
      search,
      make("kbd", { "aria-hidden": "true" }, [isMac ? "⌘K" : "Ctrl K"]),
    ]);
    // Narrow screens: the places open from a menu button as a sheet under the bar, like Apple's.
    const menuButton = make(
      "button",
      {
        type: "button",
        className: "app-nav-menu-button",
        "aria-label": "Menu",
        "aria-expanded": "false",
        "aria-controls": "app-nav-links",
      },
      [icon('<svg class="app-nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16M4 16h16"/></svg>')]
    );
    links.id = "app-nav-links";
    const setSheet = (open) => {
      nav.classList.toggle("sheet-open", open);
      menuButton.setAttribute("aria-expanded", String(open));
      document.documentElement.classList.toggle("app-nav-sheet-open", open);
    };
    menuButton.addEventListener("click", () => setSheet(!nav.classList.contains("sheet-open")));
    links.addEventListener("click", (event) => {
      if (/** @type {HTMLElement} */ (event.target).closest("a")) setSheet(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && nav.classList.contains("sheet-open")) {
        setSheet(false);
        menuButton.focus();
      }
    });
    const tools = make("div", { className: "app-nav-tools" }, [
      searchPill,
      make("div", { className: "app-nav-account" }),
      menuButton,
    ]);
    nav.append(make("div", { className: "app-nav-inner page-container" }, [brand, links, tools]));
    return nav;
  }

  /**
   * Marks the current page, for sighted users and screen readers alike.
   * @param {HTMLElement} nav
   */
  function highlight(nav) {
    const current = currentPage(location.pathname, location.hash);
    const brand = nav.querySelector(".app-nav-brand");
    if (current === "home") brand.setAttribute("aria-current", "page");
    else brand.removeAttribute("aria-current");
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

  /** @returns {Promise<{ user?: { name?: string, email?: string, role?: string } } | undefined>} */
  async function readSession() {
    try {
      const stored = await global.chrome.storage.session.get(SESSION_KEY);
      const session = /** @type {any} */ (stored[SESSION_KEY]);
      if (session && (!session.expiresAt || session.expiresAt > Date.now())) return session;
      const remembered = /** @type {any} */ (
        (await global.chrome.storage.local.get("rememberedGoogleSession")).rememberedGoogleSession
      );
      if (remembered?.authMethod === "app" && remembered.expiresAt > Date.now()) {
        // Navigation only reads identity. Restoring sessions belongs to googleAuth,
        // so a delayed navigation read cannot recreate credentials after sign-out.
        return remembered;
      }
      return undefined;
    } catch {
      return undefined; // without session storage, the person is shown as signed out
    }
  }
  let isAdmin = false;

  // ---------- Search (⌘K) ----------

  /** @type {Array<() => Array<{ label: string, keywords?: string, run: () => void }>>} */
  const providers = [];
  /**
   * Adds a page's own commands to search ("Overview", "About" on the home page). Called on every open,
   * so the list can depend on the page's state.
   * @param {() => Array<{ label: string, keywords?: string, run: () => void }>} provider
   */
  function registerCommands(provider) {
    providers.push(provider);
  }
  /** The user's events, read when search opens (empty until the answer arrives, or outside the extension). */
  let yourEvents = [];
  async function loadYourEvents() {
    try {
      const response = await global.chrome?.runtime?.sendMessage?.({ type: "RECOVERY_LIST" });
      yourEvents = response?.ok ? eventCommands(response) : [];
    } catch {
      yourEvents = [];
    }
    if (palette?.dialog.open && palette.input.value.trim()) renderPalette();
  }
  function allCommands(query = "") {
    const own = providers.flatMap((provider) => {
      try {
        return provider() ?? [];
      } catch {
        return [];
      }
    });
    const places = COMMANDS.filter((command) => !command.adminOnly || isAdmin).map((command) => ({
      ...command,
      href: url(command.path),
    }));
    // Your events show up once you type, so an empty search still reads as a menu of places.
    const events = query.trim() ? yourEvents.map((command) => ({ ...command, href: url(command.path) })) : [];
    return [
      ...own.map((command) => ({ ...command, group: "On this page" })),
      ...places.map((command) => ({ ...command, group: "Go to" })),
      ...events,
    ];
  }

  /** @type {null | { dialog: HTMLDialogElement, input: HTMLInputElement, list: HTMLElement, empty: HTMLElement, results: any[], active: number }} */
  let palette = null;
  function buildPalette() {
    const dialog = /** @type {HTMLDialogElement} */ (
      make("dialog", { className: "app-palette", "aria-label": "Search" })
    );
    const input = /** @type {HTMLInputElement} */ (
      make("input", {
        type: "text",
        className: "app-palette-input",
        placeholder: "Search your events, drafts, and pages",
        role: "combobox",
        "aria-expanded": "true",
        "aria-controls": "app-palette-list",
        "aria-autocomplete": "list",
        "aria-label": "Search your events and pages",
        autocomplete: "off",
        spellcheck: false,
      })
    );
    const list = make("ul", {
      id: "app-palette-list",
      className: "app-palette-list",
      role: "listbox",
      "aria-label": "Results",
    });
    const empty = make("p", { className: "app-palette-empty", hidden: true }, [
      "No matches. Try an event name, “drafts”, or “settings”.",
    ]);
    const hint = make("p", { className: "app-palette-hint", "aria-hidden": "true" }, [
      "↑ ↓ to move · Enter to open · Esc to close",
    ]);
    dialog.append(make("div", { className: "app-palette-field" }, [icon(SEARCH_ICON), input]), list, empty, hint);
    // A click on the dimmed backdrop (the dialog itself, outside its box) closes it.
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    input.addEventListener("input", renderPalette);
    input.addEventListener("keydown", (event) => {
      if (!palette) return;
      const count = palette.results.length;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (count) setActive((palette.active + (event.key === "ArrowDown" ? 1 : -1) + count) % count);
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (count) runCommand(palette.results[palette.active]);
      }
    });
    document.body.append(dialog);
    return { dialog, input, list, empty, results: [], active: 0 };
  }
  /** @param {number} index */
  function setActive(index) {
    palette.active = index;
    const options = [...palette.list.querySelectorAll('[role="option"]')];
    options.forEach((option, i) => option.setAttribute("aria-selected", String(i === index)));
    const current = options[index];
    if (current) {
      palette.input.setAttribute("aria-activedescendant", current.id);
      current.scrollIntoView({ block: "nearest" });
    } else palette.input.removeAttribute("aria-activedescendant");
  }
  function renderPalette() {
    const query = palette.input.value;
    // Best name match first; on a tie, pages and actions come before your events.
    const results = matchCommands(query, allCommands(query)).slice(0, 30);
    palette.results = results;
    palette.list.replaceChildren(
      ...results.map((command, index) => {
        const option = make(
          "li",
          { id: `app-palette-option-${index}`, role: "option", className: "app-palette-option" },
          [
            make("span", { className: "app-palette-label" }, [command.label]),
            make("span", { className: "app-palette-group" }, [command.group]),
          ]
        );
        option.addEventListener("click", () => runCommand(command));
        option.addEventListener("mousemove", () => {
          if (palette.active !== index) setActive(index);
        });
        return option;
      })
    );
    palette.empty.hidden = results.length > 0;
    setActive(0);
  }
  /** @param {{ run?: () => void, href?: string }} command */
  function runCommand(command) {
    palette.dialog.close();
    if (command.run) command.run();
    else if (command.href) location.assign(command.href);
  }
  function openPalette() {
    palette ??= buildPalette();
    if (palette.dialog.open) return;
    palette.input.value = "";
    renderPalette();
    palette.dialog.showModal();
    palette.input.focus();
    loadYourEvents();
  }

  // ---------- The account ----------

  /**
   * A small floating message under the bar ("Sign-in was cancelled").
   * @param {HTMLElement} nav
   * @param {string} message
   */
  function toast(nav, message) {
    let note = /** @type {HTMLElement|null} */ (nav.querySelector(".app-nav-toast"));
    if (!note) {
      note = make("p", { className: "app-nav-toast", role: "status" });
      nav.append(note);
    }
    note.textContent = message;
    note.hidden = false;
    clearTimeout(Number(note.dataset.timer));
    note.dataset.timer = String(setTimeout(() => (note.hidden = true), 6000));
  }

  /**
   * Asks the background to sign in or out (pages without their own sign-in code).
   * @param {"AUTH_SIGN_IN"|"AUTH_SIGN_OUT"} type
   */
  async function askAccount(type, options = {}) {
    const response = await global.chrome.runtime.sendMessage({ type, ...options });
    if (!response?.ok) throw new Error(response?.error || "That didn't work. Please try again.");
  }

  // The last account the bar showed, on this device only: just its initial and whether it's an admin.
  const CACHE_KEY = "appNavAccount";
  /** @typedef {{ name?: string, email?: string, role?: string }} User */
  /** @param {User} user */
  const nameOf = (user) => user.name || user.email || "You";
  /** @returns {User | null} the remembered account, drawn until the real sign-in is read */
  function cachedAccount() {
    try {
      const value = JSON.parse(global.localStorage.getItem(CACHE_KEY) || "null");
      if (!value || typeof value.initial !== "string" || !value.initial) return null;
      return { name: value.initial.slice(0, 2), role: value.admin === true ? "admin" : "user" };
    } catch {
      return null;
    }
  }
  /** @param {User | null} user */
  function rememberAccount(user) {
    try {
      if (!user) global.localStorage.removeItem(CACHE_KEY);
      else
        global.localStorage.setItem(
          CACHE_KEY,
          JSON.stringify({ initial: nameOf(user).trim().charAt(0).toUpperCase(), admin: user.role === "admin" })
        );
    } catch {
      // storage turned off: the bar fills in a moment later instead
    }
  }

  /** @type {Array<() => Array<{ label: string, run: () => void }>>} */
  const accountItems = [];
  /**
   * Adds a page's own entries to the account menu (the home page's Preferences). Called when the menu opens.
   * @param {() => Array<{ label: string, run: () => void }>} provider
   */
  function registerAccountItems(provider) {
    accountItems.push(provider);
  }
  /** @type {User | null} the account the menu describes */
  let menuUser = null;
  /** @type {(() => void) | null} refreshes the open account menu */
  let refillMenu = null;
  /** The home page's own button with this id, when it has its own sign-in code. */
  const pageButton = (id) =>
    document.querySelector("[data-app-nav-account]")
      ? /** @type {HTMLElement|null} */ (document.getElementById(id))
      : null;

  /**
   * Draws the account: "Sign in" and "Sign up", or a round initial that opens a menu. Sign up is the same
   * Google sign-in, then My dashboard's Personalize step.
   * @param {HTMLElement} nav
   * @param {User | null} user
   */
  function renderAccount(nav, user) {
    const slot = /** @type {HTMLElement} */ (nav.querySelector(".app-nav-account"));
    menuUser = user;
    // Same look as before (signed out, or the same initial): keep what's there, so the bar never redraws
    // and an open menu stays open (it shows the account's details next time it fills).
    const shown = user ? `in ${nameOf(user).trim().charAt(0).toUpperCase()}` : "out";
    if (slot.dataset.shown === shown) {
      refillMenu?.();
      return;
    }
    slot.dataset.shown = shown;
    refillMenu = null;
    if (!user) {
      const button = (id, label, className) =>
        /** @type {HTMLButtonElement} */ (make("button", { type: "button", id, className }, [label]));
      const signIn = button("app-sign-in", "Sign in", "app-nav-signin");
      const signUp = button("app-sign-up", "Sign up", "app-nav-signup");
      const start = async (pressed, label, own, after) => {
        const page = pageButton(own);
        if (page) return page.click();
        signIn.disabled = signUp.disabled = true;
        pressed.textContent = "Signing in…";
        try {
          const options = await loginOptions(own === "sign-up" ? "signup" : "signin");
          await askAccount("AUTH_SIGN_IN", options);
          after?.();
        } catch (error) {
          toast(nav, error.message);
        } finally {
          signIn.disabled = signUp.disabled = false;
          pressed.textContent = label;
        }
      };
      signIn.addEventListener("click", () => start(signIn, "Sign in", "sign-in"));
      signUp.addEventListener("click", () =>
        start(signUp, "Sign up", "sign-up", () =>
          global.location.assign(url("src/personal/personal.html?signup=1#planner"))
        )
      );
      slot.replaceChildren(signIn, signUp);
      return;
    }
    const button = make(
      "button",
      {
        type: "button",
        id: "app-account-button",
        className: "app-nav-avatar",
        "aria-haspopup": "true",
        "aria-expanded": "false",
        "aria-controls": "app-account-menu",
        title: "Your account",
      },
      [
        make("span", { "aria-hidden": "true" }, [nameOf(user).trim().charAt(0).toUpperCase()]),
        make("span", { className: "visually-hidden" }, ["Your account"]),
      ]
    );
    const menu = make("div", {
      id: "app-account-menu",
      className: "app-nav-menu",
      role: "group",
      "aria-label": "Your account",
      hidden: true,
    });
    const item = (label, path) => make("a", { className: "app-nav-menu-item", href: url(path) }, [label]);
    const action = (label, run, className = "app-nav-menu-item") => {
      const entry = make("button", { type: "button", className }, [label]);
      entry.addEventListener("click", () => {
        setOpen(false);
        run();
      });
      return entry;
    };
    const signOut = () => {
      const page = pageButton("sign-out");
      if (page) return page.click();
      askAccount("AUTH_SIGN_OUT").catch((error) => toast(nav, error.message));
    };
    // Built each time it opens, from the latest account, so a page's own entries match its state.
    const fill = () => {
      const current = menuUser ?? user;
      const name = nameOf(current);
      menu.replaceChildren(
        ...[
          make("div", { className: "app-nav-menu-who" }, [
            make("strong", {}, [name]),
            current.email && current.email !== name ? make("span", {}, [current.email]) : null,
          ]),
          item("My dashboard", "src/personal/personal.html#planner"),
          ...accountItems.flatMap((provider) => {
            try {
              return (provider() ?? []).map((entry) => action(entry.label, entry.run));
            } catch {
              return [];
            }
          }),
          item("Drafts & History", "src/workspace/workspace.html"),
          item("Settings", "src/settings/settings.html"),
          current.role === "admin" ? item("Admin dashboard", "src/dashboard/dashboard.html") : null,
          action("Sign out", signOut, "app-nav-menu-item danger"),
        ].filter(Boolean)
      );
    };
    refillMenu = () => {
      if (!menu.hidden) fill();
    };
    const setOpen = (open) => {
      if (open) fill();
      menu.hidden = !open;
      menu.inert = !open;
      button.setAttribute("aria-expanded", String(open));
      if (open) /** @type {HTMLElement} */ (menu.querySelector("a, button"))?.focus();
    };
    button.addEventListener("click", () => setOpen(menu.hidden));
    menu.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        button.focus();
      }
    });
    slot.replaceChildren(button, menu);
  }

  let accountSyncRevision = 0;
  /**
   * Reads the real sign-in, remembers it for the next page, and corrects the bar if it changed.
   * @param {HTMLElement} nav
   */
  async function syncAccount(nav) {
    const revision = ++accountSyncRevision;
    const user = (await readSession())?.user ?? null;
    if (revision !== accountSyncRevision) return;
    rememberAccount(user);
    isAdmin = user?.role === "admin";
    renderAccount(nav, user);
    highlight(nav);
  }

  // ---------- Start ----------

  /** Start every page visit at the top, including history navigation and refreshes. */
  function startRefreshAtTop() {
    if ("scrollRestoration" in global.history) global.history.scrollRestoration = "manual";
    const top = () => global.scrollTo({ top: 0, left: 0, behavior: "instant" });
    top();
    document.addEventListener("DOMContentLoaded", top, { once: true });
    global.addEventListener("pageshow", top);
  }

  /**
   * Opening a page fresh (a new tab, a refresh, a link from outside) gets the same entrance as moving
   * between pages: html.page-enter for one moment (src/ui/app-nav.css). Arriving through a page transition,
   * the transition already does it, so it's never twice.
   */
  function enterSmoothly() {
    const root = document.documentElement;
    /** @param {boolean} viaTransition */
    const enter = (viaTransition) => {
      const reduced = global.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (viaTransition || reduced) return;
      root.classList.add("page-enter");
      // Done as soon as the entrance finishes (or soon after, if it never runs).
      const done = () => root.classList.remove("page-enter");
      document.addEventListener("animationend", (end) => end.animationName === "page-in" && done());
      global.setTimeout(done, 1500);
    };
    // The page may already be revealed (src/ui/apply-theme.js noted it); the content below this script
    // hasn't been drawn yet, so it still gets its entrance.
    const revealed = global.SnapCal?.revealed;
    if (revealed) return enter(revealed.viewTransition);
    global.addEventListener("pagereveal", (event) => enter(Boolean(/** @type {any} */ (event).viewTransition)), {
      once: true,
    });
  }

  /** @type {HTMLElement | null} */
  let mounted = null;
  if (typeof document !== "undefined" && global.chrome?.runtime?.id && !document.querySelector(".app-nav")) {
    startRefreshAtTop();
    enterSmoothly();
    mounted = build();
    const nav = mounted;
    // Complete in the first frame: the account (as last seen) and the Admin link are drawn now, not later.
    const remembered = cachedAccount();
    isAdmin = remembered?.role === "admin";
    renderAccount(nav, remembered);
    document.body.prepend(nav);
    document.documentElement.classList.add("has-app-nav");
    highlight(nav);
    nav.addEventListener("click", (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link = /** @type {HTMLElement} */ (event.target).closest("a");
      if (link?.href === location.href) {
        event.preventDefault();
        global.scrollTo({ top: 0, left: 0, behavior: "instant" });
      }
    });
    syncAccount(nav);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mountFooter, { once: true });
    else mountFooter();
    global.addEventListener("hashchange", () => highlight(nav));
    global.chrome.storage?.onChanged?.addListener((changes, area) => {
      if ((area === "session" && changes[SESSION_KEY]) || (area === "local" && changes.rememberedGoogleSession))
        syncAccount(nav);
    });
    // A click anywhere else closes the account menu.
    document.addEventListener("click", (event) => {
      const menu = document.getElementById("app-account-menu");
      if (!menu || menu.hidden || nav.querySelector(".app-nav-account").contains(/** @type {Node} */ (event.target)))
        return;
      menu.hidden = true;
      menu.inert = true;
      document.getElementById("app-account-button")?.setAttribute("aria-expanded", "false");
    });
    document.addEventListener("keydown", (event) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "k") return;
      if (document.querySelector("dialog[open]:not(.app-palette)")) return; // another dialog has the keyboard
      event.preventDefault();
      if (palette?.dialog.open) palette.dialog.close();
      else openPalette();
    });
  }

  /**
   * The footer every page shares (design_handoff "Footer"): the brand, a few links, and the privacy line, in the
   * same container as the bar. A page that draws its own (marked .page-footer) keeps it.
   */
  /**
   * The footer on every page: Product, Help, and About & privacy, then the copyright and a way back up.
   * Paths go through url(), so the links work from any page (src/*, and site/privacy.html in the extension).
   */
  function buildFooter() {
    const REPO = "https://github.com/angelacchan1/gcal-add-event-extension";
    const outside = (href, label) => make("a", { href, target: "_blank", rel: "noopener" }, [label]);
    const group = (id, title, links) =>
      make("nav", { className: "page-footer-group", "aria-labelledby": id }, [
        make("h2", { id }, [title]),
        make(
          "ul",
          {},
          links.map((link) => make("li", {}, [link]))
        ),
      ]);
    const inside = (path, label) => make("a", { href: url(path) }, [label]);
    const top = make("a", { className: "page-footer-top", href: "#" }, [
      "Back to top ",
      make("span", { "aria-hidden": "true" }, ["↑"]),
    ]);
    top.addEventListener("click", (event) => {
      event.preventDefault();
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      global.scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });
    });
    return make("footer", { className: "page-footer" }, [
      make("div", { className: "page-footer-inner page-container" }, [
        make("div", { className: "page-footer-groups" }, [
          group("footer-product", "Product", [
            inside("src/personal/personal.html#overview", "Home"),
            inside("src/import/import.html", "Add event"),
            inside("src/personal/personal.html#planner", "My dashboard"),
            outside("https://calendar.google.com/", "Google Calendar"),
          ]),
          group("footer-help", "Help", [
            inside("src/personal/personal.html#support", "Support & FAQs"),
            inside("src/settings/settings.html", "Settings"),
            outside(`${REPO}/issues`, "Report an issue"),
          ]),
          group("footer-about", "About & privacy", [
            inside("src/personal/personal.html#about", "About the extension"),
            inside("site/privacy.html", "Privacy policy"),
            inside("src/workspace/workspace.html", "Drafts & History"),
            outside(REPO, "Source code"),
          ]),
        ]),
        make("div", { className: "page-footer-bottom" }, [
          make("span", {}, [`© ${new Date().getFullYear()} GCal Add Event · Not affiliated with Google`]),
          top,
        ]),
      ]),
    ]);
  }
  function mountFooter() {
    if (document.querySelector(".page-footer") || !document.querySelector(".page-container")) return;
    const footer = buildFooter();
    // Before the page's dialogs and scripts, right after its content.
    const main = document.querySelector("body > main");
    if (main) main.after(footer);
    else document.body.append(footer);
  }

  /** Re-marks the current page after a page changes its address itself (history.pushState fires no event). */
  function refresh() {
    if (mounted) highlight(mounted);
  }

  /** Whether someone was signed in last time the bar looked (no network, so it's known in the first frame). */
  const rememberedSignIn = () => cachedAccount() !== null;

  function loginOptions(intent = "signin") {
    return new Promise((resolve, reject) => {
      const previous = document.activeElement;
      const dialog = document.createElement("dialog");
      dialog.className = "account-login-dialog";
      dialog.setAttribute("aria-labelledby", "account-login-title");
      dialog.innerHTML = `<form method="dialog"><h2 id="account-login-title">${intent === "signup" ? "Create your account" : "Welcome back"}</h2><p>Continue securely with Google. You’ll choose your account next.</p><label class="account-remember"><input type="checkbox" name="remember"> Remember me on this device</label><p class="account-login-note">Stay signed in for up to 30 days. Leave this off on shared devices.</p><button class="account-google-continue" value="continue">Continue with Google</button><button class="account-login-cancel" value="cancel">Cancel</button><p class="account-login-note">${intent === "signup" ? "Already have an account? We’ll sign you in." : "New here? Your Google account can get you started."}</p><a href="${url("site/privacy.html")}" target="_blank" rel="noopener">Privacy</a></form>`;
      dialog.addEventListener(
        "close",
        () => {
          const remember = dialog.querySelector("input").checked;
          const accepted = dialog.returnValue === "continue";
          dialog.remove();
          if (previous instanceof HTMLElement && previous.isConnected) {
            if (accepted) previous.focus({ preventScroll: true });
            else setTimeout(() => previous.isConnected && previous.focus({ preventScroll: true }), 0);
          }
          if (accepted) resolve({ intent, remember });
          else reject(new Error("Google sign-in was cancelled."));
        },
        { once: true }
      );
      document.body.append(dialog);
      dialog.showModal();
    });
  }
  const api = {
    currentPage,
    loginOptions,
    notify: (message) => mounted && toast(mounted, message),
    matchCommands,
    eventCommands,
    refresh,
    registerCommands,
    registerAccountItems,
    rememberedSignIn,
    openPalette,
    PAGES,
    COMMANDS,
  };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).appNav = api;
})(globalThis);
