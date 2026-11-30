/**
 * Home's "See it in action" demo (design 2a): a mock browser that shows the two ways to grab an event,
 * Highlight text and Screenshot, step by step.
 *
 * A tick every 100ms drives one timeline per demo (about 11s and 13s, looping). Every part of the stage stays
 * mounted; a tick only switches classes and a few positions, and CSS moves them (src/personal/pages.css).
 * Clicking a demo tab or a step starts it from there. With reduced motion, nothing plays: each step shows
 * a still frame, and the steps choose which.
 */
(function () {
  "use strict";
  const frame = document.getElementById("demo-stage");
  if (!frame) return;
  const stage = /** @type {HTMLElement} */ (frame.querySelector(".demo-stage"));
  const part = (name) => /** @type {HTMLElement} */ (stage.querySelector(`[data-part="${name}"]`));
  const tabs = /** @type {HTMLButtonElement[]} */ ([...document.querySelectorAll(".home-demo-tabs [data-demo]")]);
  const stepsList = /** @type {HTMLOListElement} */ (document.querySelector(".demo-steps"));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  const SENTENCE = "Webdev’s website showcase on Tuesday, December 1st at 5:00 - 7:00 PM in CIS 142!";
  const WORDS = SENTENCE.split(" ");
  const words = stage.querySelector(".demo-words");
  const wordNodes = WORDS.map((word) => {
    const span = document.createElement("span");
    span.textContent = `${word} `;
    words.append(span);
    return span;
  });

  const DEMOS = {
    hl: {
      length: 112,
      steps: [
        ["Highlight the event", "Select the text on any page."],
        ["Right-click", "Choose GCal Add Event → Add highlighted text."],
        ["Check the card", "Title, date, time, and place come filled in."],
        ["Add, then save", "Google Calendar opens with everything filled in."],
      ],
      starts: [0, 26, 44, 72],
      stills: [24, 40, 60, 100],
    },
    ss: {
      length: 132,
      steps: [
        ["Click the pinned extension", "Or press ⌃⇧4 on any page."],
        ["Pick on this page", "The page dims so you can choose."],
        ["Drag around the event", "Box the flyer text, then Add event."],
        ["Check, add, save", "The card opens filled in, then Calendar opens to save."],
      ],
      starts: [0, 18, 36, 62],
      stills: [13, 30, 56, 110],
    },
  };

  /** @type {"hl"|"ss"} */
  let mode = "hl";
  let tick = 0;
  let timer = 0;
  let paused = false;
  let still = 0; // the step shown while motion is off

  const steps = [0, 1, 2, 3].map((index) => {
    const button = document.createElement("button");
    button.type = "button";
    const number = document.createElement("span");
    number.textContent = `0${index + 1}`;
    const title = document.createElement("b");
    const text = document.createElement("p");
    button.append(number, title, text);
    button.addEventListener("click", () => {
      still = index;
      tick = DEMOS[mode].starts[index];
      draw();
    });
    const item = document.createElement("li");
    item.append(button);
    stepsList.append(item);
    return { item, button, title, text };
  });

  const lerp = (a, b, p) => a + (b - a) * Math.max(0, Math.min(1, p));

  /** The design's timeline (design_handoff, Component.demoVals): what shows at tick t. */
  function frameAt(t, hl) {
    const N = WORDS.length;
    let phase,
      k = 0,
      cx,
      cy,
      press,
      step;
    if (hl) {
      phase = t < 8 ? 0 : t < 26 ? 1 : t < 44 ? 2 : t < 80 ? 3 : 4;
      k = phase === 0 ? 0 : phase === 1 ? Math.min(N, Math.floor(((t - 8) / 16) * N) + 1) : N;
      if (phase === 0) [cx, cy] = [760, 300];
      else if (phase === 1) [cx, cy] = [lerp(560, 720, k / N), lerp(200, 262, k / N)];
      else if (phase === 2) [cx, cy] = t < 30 ? [720, 266] : t < 36 ? [680, 406] : [960, 423];
      else if (phase === 3) [cx, cy] = [1084, 543];
      else [cx, cy] = t < 92 ? [700, 330] : [1112, 86];
      press = (t >= 40 && t < 43) || (t >= 74 && t < 78) || (t >= 102 && t < 106);
      step = phase <= 1 ? 0 : phase === 2 ? 1 : (t >= 72 && phase === 3) || phase === 4 ? 3 : 2;
    } else {
      phase = t < 8 ? 0 : t < 26 ? 1 : t < 36 ? 2 : t < 62 ? 3 : t < 98 ? 4 : 5;
      const p = (t - 38) / 12;
      if (phase === 0) [cx, cy] = [900, 300];
      else if (phase === 1) [cx, cy] = t < 12 ? [1172, 22] : [950, 150];
      else if (phase === 2) [cx, cy] = [300, 300];
      else if (phase === 3) [cx, cy] = t < 52 ? [lerp(40, 464, p), lerp(130, 570, p)] : [398, 98];
      else if (phase === 4) [cx, cy] = [1084, 543];
      else [cx, cy] = t < 110 ? [700, 330] : [1112, 86];
      press =
        (t >= 9 && t < 12) ||
        (t >= 20 && t < 23) ||
        (t >= 37 && t < 50) ||
        (t >= 58 && t < 61) ||
        (t >= 92 && t < 96) ||
        (t >= 120 && t < 124);
      step = phase === 0 || (phase === 1 && t < 18) ? 0 : phase <= 2 ? 1 : phase === 3 ? 2 : 3;
    }
    const bp = hl ? 0 : Math.max(0, Math.min(1, (t - 38) / 12));
    const boxOn = !hl && phase === 3;
    return {
      phase,
      k,
      cx,
      cy,
      press,
      step,
      bp,
      boxOn,
      cardOn: hl ? phase === 3 : phase === 4,
      calOn: hl ? phase === 4 : phase === 5,
      savePressed: hl ? t >= 102 && t < 106 : t >= 120 && t < 124,
      addPressed: hl ? t >= 74 && t < 80 : t >= 92 && t < 98,
      dragging: (hl && phase === 1) || (!hl && phase === 3 && t < 52),
    };
  }

  const toggle = (node, on) => node.classList.toggle("on", Boolean(on));

  function draw() {
    const hl = mode === "hl";
    const t = reduced.matches ? DEMOS[mode].stills[still] : tick;
    const f = frameAt(t, hl);
    stage.dataset.mode = mode;
    wordNodes.forEach((node, index) => node.classList.toggle("hl", index < f.k));
    toggle(stage.querySelector(".demo-ext"), !hl && f.phase === 1 && t < 14);
    toggle(part("popup"), !hl && f.phase === 1);
    part("popup").classList.toggle("picked", !hl && t >= 20 && f.phase === 1);
    part("popup").classList.toggle("pressing", !hl && t >= 20 && t < 23);
    toggle(part("dim"), !hl && f.phase === 2);
    toggle(part("hint"), !hl && (f.phase === 2 || (f.phase === 3 && t < 50)));
    toggle(part("box"), f.boxOn);
    part("box").style.width = `${424 * f.bp}px`;
    part("box").style.height = `${440 * f.bp}px`;
    toggle(part("toolbar"), f.boxOn && t >= 50);
    part("toolbar").classList.toggle("pressing", !hl && t >= 58 && t < 62);
    part("toolbar").querySelector(".demo-box-size").textContent =
      `${Math.round(424 * f.bp)} × ${Math.round(440 * f.bp)}`;
    toggle(part("menu"), hl && f.phase === 2);
    part("menu").classList.toggle("hover", hl && t >= 30);
    toggle(part("submenu"), hl && f.phase === 2 && t >= 33);
    part("submenu").classList.toggle("hover", hl && t >= 36);
    toggle(part("card"), f.cardOn);
    part("add").classList.toggle("pressed", f.addPressed);
    toggle(part("calendar"), f.calOn);
    part("save").classList.toggle("pressed", f.savePressed);
    stage.querySelector(".demo-url").textContent = f.calOn
      ? "calendar.google.com/calendar/r/eventedit"
      : "instagram.com/p/DfOdxchN6HK";
    const cursor = part("cursor");
    cursor.style.left = `${f.cx}px`;
    cursor.style.top = `${f.cy}px`;
    cursor.classList.toggle("press", f.press);
    cursor.classList.toggle("dragging", f.dragging);
    steps.forEach((item, index) => {
      const [title, text] = DEMOS[mode].steps[index];
      item.title.textContent = title;
      item.text.textContent = text;
      item.item.classList.toggle("on", index === f.step);
      if (index === f.step) item.button.setAttribute("aria-current", "step");
      else item.button.removeAttribute("aria-current");
    });
  }

  function setCardCopy() {
    const hl = mode === "hl";
    const title = hl ? "Webdev’s website showcase" : "Webdev Showcase";
    stage.querySelector(".demo-card-title").textContent = title;
    stage.querySelector(".demo-cal-title").textContent = title;
    const chips = stage.querySelector(".demo-card-chips");
    chips.replaceChildren(
      ...(hl ? ["Highlighted text"] : ["Screenshot", "Read with OCR"]).map((label) => {
        const chip = document.createElement("span");
        chip.textContent = label;
        return chip;
      })
    );
  }

  function choose(next) {
    mode = next;
    tick = 0;
    still = 0;
    tabs.forEach((tab) => {
      const on = tab.dataset.demo === next;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on) frame.setAttribute("aria-labelledby", tab.id);
    });
    setCardCopy();
    draw();
  }

  function run() {
    clearInterval(timer);
    timer = 0;
    if (reduced.matches || paused || document.hidden) return;
    timer = window.setInterval(() => {
      tick = (tick + 1) % DEMOS[mode].length;
      draw();
    }, 100);
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => {
      choose(/** @type {"hl"|"ss"} */ (tab.dataset.demo));
      run();
    });
    tab.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const next = tabs[(index + 1) % tabs.length];
      next.focus();
      next.click();
    });
  });
  // The hero's "Highlight on a page" and "Screenshot" chips show that demo.
  document.querySelectorAll("[data-demo-pick]").forEach((chip) =>
    chip.addEventListener("click", () => {
      choose(/** @type {"hl"|"ss"} */ (chip.getAttribute("data-demo-pick")));
      paused = false;
      run();
      document.getElementById("capture-title").scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth" });
    })
  );

  // The stage is drawn at 1200 × 600 and scaled to the column.
  new ResizeObserver(() => {
    frame.style.setProperty("--demo-scale", String(frame.clientWidth / 1200));
  }).observe(frame);
  // Only plays while it's on screen.
  new IntersectionObserver(([entry]) => {
    paused = !entry.isIntersecting;
    run();
  }).observe(frame);
  document.addEventListener("visibilitychange", run);
  reduced.addEventListener("change", () => {
    draw();
    run();
  });

  choose("hl");

  (globalThis.SnapCal ??= {}).homeDemo = {
    pause() {
      paused = true;
      run();
    },
    resume() {
      paused = false;
      run();
    },
  };
})();
