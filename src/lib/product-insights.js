/**
 * The admin's product analytics, in words: a one-sentence headline (readable in five seconds),
 * alerts when something needs attention, and the six key numbers. Built from the usage server's
 * stats (server/src/worker.js readStats). Pure logic, tested offline.
 */
(function (global) {
  "use strict";

  // Below this many people, percentages swing too much to raise an alert.
  const MIN_SAMPLE = 5;
  const BIG_CHANGE = 25; // percent, up or down
  const HIGH_CHURN = 30;
  const LOW_WEEK1 = 20;
  const BIG_DROP = 50;

  const FEATURE_LABELS = Object.freeze({
    highlight: "Highlight",
    screenshot: "Screenshot",
    image: "Image",
    text: "Text & quick add",
    syllabus: "Syllabus",
    oneClick: "One-click add",
    share: "Share",
  });
  const FUNNEL_LABELS = Object.freeze({
    installed: "Installed",
    tried: "Tried a capture",
    added: "Added an event",
    returned: "Came back another day",
    oneClick: "Turned on one-click add",
  });
  const PLATFORM_LABELS = Object.freeze({
    mac: "Mac",
    win: "Windows",
    cros: "ChromeOS",
    linux: "Linux",
    other: "Other",
    unknown: "Not yet known",
  });

  const IRREGULAR = Object.freeze({ person: "people" });
  const plural = (count, word) => `${count} ${count === 1 ? word : (IRREGULAR[word] ?? `${word}s`)}`;
  /** Percent change from `before` to `now`, or null when there's nothing to compare. */
  const change = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

  /**
   * One sentence that says how things are going (the "five-second rule").
   * @param {any} stats
   */
  function headline(stats) {
    const days = stats?.filters?.days ?? 30;
    const active = stats?.activeRange ?? 0;
    if (!stats || (stats.installs ?? 0) === 0) return "No installs yet. Share the extension to see people arrive here.";
    if (active === 0) return `Nobody used it in the last ${days} days.`;
    const delta = change(active, stats.activePrevious ?? 0);
    const who = `${plural(active, "person")} used it in the last ${days} days`;
    if (delta === null) return `${who}.`;
    if (delta === 0) return `${who}, the same as the ${days} days before.`;
    return `${who}, ${delta > 0 ? "up" : "down"} ${Math.abs(delta)}% from the ${days} days before.`;
  }

  /**
   * What needs attention, most important first.
   * @param {any} stats
   * @returns {Array<{ level: "warn"|"good"|"info", text: string }>}
   */
  function alerts(stats) {
    if (!stats) return [];
    /** @type {Array<{ level: "warn"|"good"|"info", text: string }>} */
    const list = [];
    const days = stats.filters?.days ?? 30;
    if (stats.needsUpdate) {
      list.push({
        level: "warn",
        text: "Run the database update to see features, devices, and the onboarding funnel (README, “Counting users”).",
      });
    }
    const delta = change(stats.activeRange ?? 0, stats.activePrevious ?? 0);
    if (delta !== null && Math.max(stats.activeRange, stats.activePrevious) >= MIN_SAMPLE) {
      if (delta <= -BIG_CHANGE)
        list.push({ level: "warn", text: `Active users fell ${-delta}% versus the previous ${days} days.` });
      else if (delta >= BIG_CHANGE)
        list.push({ level: "good", text: `Active users grew ${delta}% versus the previous ${days} days.` });
    }
    const churn = stats.churn ?? {};
    if (churn.rate !== null && churn.base >= MIN_SAMPLE && churn.rate >= HIGH_CHURN) {
      list.push({
        level: "warn",
        text: `${churn.rate}% churn: ${churn.churned} of ${churn.base} people from the month before haven't come back.`,
      });
    }
    const week1 = stats.retention?.week1;
    const cohortPeople = (stats.retention?.cohorts ?? []).reduce((sum, cohort) => sum + cohort.size, 0);
    if (week1 !== null && week1 !== undefined && cohortPeople >= MIN_SAMPLE && week1 < LOW_WEEK1) {
      list.push({ level: "warn", text: `Only ${week1}% of new users come back in their second week.` });
    }
    const funnel = stats.funnel ?? [];
    let worst = null;
    for (let step = 1; step < funnel.length; step += 1) {
      const before = funnel[step - 1].users;
      if (before < MIN_SAMPLE) continue;
      const drop = Math.round(((before - funnel[step].users) / before) * 100);
      if (drop >= BIG_DROP && (!worst || drop > worst.drop)) worst = { drop, step: funnel[step].id };
    }
    if (worst) {
      list.push({
        level: "info",
        text: `Biggest drop-off: ${worst.drop}% don't reach “${FUNNEL_LABELS[worst.step] ?? worst.step}”.`,
      });
    }
    const unused = (stats.features ?? [])
      .filter((feature) => feature.users === 0)
      .map((feature) => FEATURE_LABELS[feature.id]);
    if ((stats.activeRange ?? 0) >= MIN_SAMPLE && unused.length > 0 && unused.length < (stats.features ?? []).length) {
      list.push({ level: "info", text: `Nobody used ${unused.join(", ")} in this period.` });
    }
    return list;
  }

  /**
   * The six key numbers, in order: daily actives, monthly actives, stickiness, week-1 retention,
   * churn, and installs.
   * @param {any} stats
   * @returns {Array<{ id: string, label: string, value: string, foot: string, series?: number[] }>}
   */
  function kpis(stats) {
    const percent = (value) => (value === null || value === undefined ? "—" : `${value}%`);
    const days = stats?.filters?.days ?? 30;
    return [
      {
        id: "dau",
        label: "Daily active users",
        value: String(stats?.dauAverage ?? 0),
        foot: `average a day · ${stats?.activeToday ?? 0} today`,
        series: (stats?.byDay ?? []).map((entry) => entry.users),
      },
      {
        id: "mau",
        label: "Monthly active users",
        value: String(stats?.active30 ?? 0),
        foot: "different people, last 30 days",
      },
      {
        id: "stickiness",
        label: "Stickiness",
        value: percent(stats?.stickiness),
        foot: "DAU ÷ MAU: monthly users on a typical day",
      },
      {
        id: "retention",
        label: "Week-1 retention",
        value: percent(stats?.retention?.week1),
        foot: "of new users come back in their second week",
      },
      {
        id: "churn",
        label: "Churn",
        value: percent(stats?.churn?.rate),
        foot: stats?.churn?.base
          ? `${stats.churn.churned} of ${stats.churn.base} didn't return this month`
          : "not enough history yet",
      },
      {
        id: "installs",
        label: "Installs",
        value: String(stats?.installs ?? 0),
        foot: `${stats?.newInstalls ?? 0} new in the last ${days} days`,
      },
    ];
  }

  /**
   * Feature adoption as shares of the period's active users, most used first.
   * @param {any} stats
   */
  function adoption(stats) {
    const base = stats?.activeRange ?? 0;
    return (stats?.features ?? [])
      .map((feature) => ({
        id: feature.id,
        label: FEATURE_LABELS[feature.id] ?? feature.id,
        users: feature.users,
        share: base > 0 ? Math.round((feature.users / base) * 100) : 0,
      }))
      .sort((a, b) => b.users - a.users || a.label.localeCompare(b.label));
  }

  /**
   * The onboarding funnel with each step's share of installs and its drop from the step before.
   * @param {any} stats
   */
  function funnelSteps(stats) {
    const steps = stats?.funnel ?? [];
    const installed = steps[0]?.users ?? 0;
    return steps.map((step, index) => {
      const before = index === 0 ? step.users : steps[index - 1].users;
      return {
        id: step.id,
        label: FUNNEL_LABELS[step.id] ?? step.id,
        users: step.users,
        share: installed > 0 ? Math.round((step.users / installed) * 100) : 0,
        drop: index === 0 || before === 0 ? null : Math.round(((before - step.users) / before) * 100),
      };
    });
  }

  const api = { headline, alerts, kpis, adoption, funnelSteps, FEATURE_LABELS, FUNNEL_LABELS, PLATFORM_LABELS };
  if (typeof module === "object" && module.exports) module.exports = api;
  else (global.SnapCal ??= {}).productInsights = api;
})(globalThis);
