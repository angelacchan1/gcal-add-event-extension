// Landing page interactions. The page is complete without this script (and with reduced motion):
// the portal renders open, reveals render shown, and the deck renders as a grid.
(function () {
  "use strict";

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  // ---------- Measured layout: where the title halves stop, and the closing wordmark's size ----------
  const TITLE_END_SCALE = 1.2; // matches .portal-title's transform at --p: 1
  const gutter = () => clamp(window.innerWidth * 0.04, 20, 56); // matches --gutter

  /** Sets how far each half of the portal title travels so it stops at the page gutter when open. */
  function measureTitleTravel() {
    const portalElement = document.querySelector(".portal");
    const title = document.querySelector(".portal-title");
    const left = document.querySelector(".half-left");
    const right = document.querySelector(".half-right");
    if (!portalElement || !title || !(left instanceof HTMLElement) || !(right instanceof HTMLElement)) return;
    // Measure in the open state's letter-spacing; offsets ignore transforms.
    const previous = portalElement.style.getPropertyValue("--p");
    portalElement.style.setProperty("--p", "1");
    const width = title.clientWidth;
    const center = width / 2;
    const leftEdge = left.offsetLeft;
    const rightEdge = right.offsetLeft + right.offsetWidth;
    if (previous) portalElement.style.setProperty("--p", previous);
    else portalElement.style.removeProperty("--p");
    const travelLeft = (gutter() - center) / TITLE_END_SCALE + center - leftEdge;
    const travelRight = (width - gutter() - center) / TITLE_END_SCALE + center - rightEdge;
    portalElement.style.setProperty("--travel-left", `${Math.min(0, travelLeft).toFixed(1)}px`);
    portalElement.style.setProperty("--travel-right", `${Math.max(0, travelRight).toFixed(1)}px`);
  }

  /** Sizes the closing wordmark to run exactly the width of the page (the page edge crops its bottom). */
  function fitWordmark() {
    const giant = document.querySelector(".giant");
    const text = document.querySelector(".giant-text");
    if (!(giant instanceof HTMLElement) || !(text instanceof HTMLElement) || !text.offsetWidth) return;
    const style = getComputedStyle(giant);
    const available = giant.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    giant.style.fontSize = `${(parseFloat(style.fontSize) * available) / text.offsetWidth}px`;
  }

  function measureLayout() {
    measureTitleTravel();
    fitWordmark();
  }
  measureLayout();
  document.fonts?.ready.then(measureLayout);
  window.addEventListener("resize", measureLayout);

  // ---------- Scroll-bound motion: the portal and the statement's disc ----------
  // Bound to scroll POSITION (never a timer), so everything plays in reverse when scrolling back up.
  const portal = document.querySelector(".portal");
  const statement = document.querySelector(".statement");

  if (!reduceMotion) {
    document.documentElement.classList.add("motion");

    /** How far the reader has scrolled through the portal: 0 closed, 1 open. */
    function portalProgress() {
      const travel = portal.offsetHeight - window.innerHeight;
      return travel > 0 ? clamp((window.scrollY - portal.offsetTop) / travel, 0, 1) : 1;
    }

    /** 0 as the statement enters from below, 1 as it leaves at the top. */
    function statementProgress() {
      const rect = statement.getBoundingClientRect();
      return clamp((window.innerHeight - rect.top) / (window.innerHeight + rect.height), 0, 1);
    }

    let frame = 0;
    function update() {
      frame = 0;
      if (portal) {
        const progress = portalProgress();
        portal.style.setProperty("--p", progress.toFixed(4));
        portal.classList.toggle("open", progress > 0.85);
      }
      if (statement) statement.style.setProperty("--q", statementProgress().toFixed(4));
    }
    const requestUpdate = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    window.addEventListener("scroll", requestUpdate, { passive: true });
    window.addEventListener("resize", requestUpdate);
    update();

    // ---------- Reveals: once, never undone ----------
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            entry.target.classList.add("visible");
            observer.unobserve(entry.target);
          }
        },
        { threshold: 0.15 }
      );
      document.querySelectorAll(".reveal").forEach((element) => observer.observe(element));
    } else {
      document.querySelectorAll(".reveal").forEach((element) => element.classList.add("visible"));
    }
  }

  // ---------- Throwable deck ----------
  const deck = document.getElementById("deck");
  if (deck) setUpDeck(deck);

  /** @param {HTMLElement} deckElement */
  function setUpDeck(deckElement) {
    const cards = Array.from(deckElement.querySelectorAll(".sleeve"));
    const dots = document.getElementById("deck-dots");
    const status = document.getElementById("deck-status");
    if (cards.length < 2 || !dots || !status) return;

    const THROW_MS = reduceMotion ? 0 : 420;
    const SETTLE = reduceMotion ? "none" : "transform 420ms cubic-bezier(0.2, 0.8, 0.2, 1)";
    // Order of the stack: order[0] is on top.
    let order = cards.map((_, index) => index);
    let busy = false;

    deckElement.classList.add("ready");

    const dotButtons = cards.map((card, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-label", `Show card ${index + 1}: ${card.dataset.title}`);
      button.addEventListener("click", () => bringToTop(index));
      dots.append(button);
      return button;
    });

    /** Where a card sits when it's `depth` cards down the stack. */
    function restingTransform(depth) {
      const shown = Math.min(depth, 3);
      return `translate(${shown * 12}px, ${shown * -10}px) scale(${1 - shown * 0.045}) rotate(${shown * 2.2}deg)`;
    }

    /** Puts every card in its place in the stack. */
    function layout({ animate = true } = {}) {
      order.forEach((cardIndex, depth) => {
        const card = cards[cardIndex];
        card.style.transition = animate ? SETTLE : "none";
        card.style.transform = restingTransform(depth);
        card.style.zIndex = String(cards.length - depth);
        card.style.opacity = depth > 3 ? "0" : "1";
        card.setAttribute("aria-hidden", String(depth !== 0));
      });
      const top = order[0];
      dotButtons.forEach((button, index) => button.setAttribute("aria-current", String(index === top)));
      status.textContent = `Card ${top + 1} of ${cards.length}: ${cards[top].dataset.title}`;
    }

    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    /**
     * Throws the top card out across the deck and re-stacks it at the bottom.
     * @param {1|-1} direction
     * @param {{ x: number, y: number }} [from] where a drag left it
     */
    async function throwTop(direction, from = { x: 0, y: 0 }) {
      if (busy) return;
      busy = true;
      const card = cards[order[0]];
      const width = deckElement.offsetWidth;
      card.style.transition = reduceMotion ? "none" : `transform ${THROW_MS}ms cubic-bezier(0.3, 0.6, 0.3, 1)`;
      card.style.transform = `translate(${direction * width * 1.15}px, ${from.y - 50}px) rotate(${direction * 22}deg) scale(1.02)`;
      await wait(THROW_MS);
      order = [...order.slice(1), order[0]];
      // Slide the thrown card in at the bottom of the stack from where it landed.
      card.style.zIndex = "0";
      layout();
      busy = false;
    }

    /** Brings the bottom card back to the top, entering from the left. */
    async function previous() {
      if (busy) return;
      busy = true;
      const last = order[order.length - 1];
      const card = cards[last];
      const width = deckElement.offsetWidth;
      card.style.transition = "none";
      card.style.transform = `translate(${-width * 1.15}px, -50px) rotate(-22deg)`;
      card.style.zIndex = String(cards.length + 1);
      card.getBoundingClientRect(); // apply the start position before animating
      order = [last, ...order.slice(0, -1)];
      layout();
      await wait(THROW_MS);
      busy = false;
    }

    /** @param {number} cardIndex */
    async function bringToTop(cardIndex) {
      while (order[0] !== cardIndex) {
        await throwTop(1);
      }
    }

    // Dragging with a mouse, pen, or finger.
    let drag = null;
    deckElement.addEventListener("pointerdown", (event) => {
      const card = cards[order[0]];
      if (busy || !(event.target instanceof Node) || !card.contains(event.target)) return;
      drag = { id: event.pointerId, startX: event.clientX, startY: event.clientY, x: 0, y: 0 };
      card.setPointerCapture(event.pointerId);
      card.style.transition = "none";
      card.classList.add("dragging");
    });
    deckElement.addEventListener("pointermove", (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      drag.x = event.clientX - drag.startX;
      drag.y = event.clientY - drag.startY;
      const card = cards[order[0]];
      card.style.transform = `translate(${drag.x}px, ${drag.y * 0.4}px) rotate(${drag.x * 0.06}deg) scale(1.02)`;
    });
    const endDrag = (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const card = cards[order[0]];
      card.classList.remove("dragging");
      const { x, y } = drag;
      drag = null;
      if (Math.abs(x) > deckElement.offsetWidth * 0.1) throwTop(x > 0 ? 1 : -1, { x, y: y * 0.4 });
      else layout();
    };
    deckElement.addEventListener("pointerup", endDrag);
    deckElement.addEventListener("pointercancel", endDrag);

    // Keyboard: the deck works without a mouse.
    deckElement.addEventListener("keydown", (event) => {
      if (event.key === "ArrowRight") {
        event.preventDefault();
        throwTop(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        previous();
      }
    });

    layout({ animate: false });
  }
})();
