const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const {
  createUsageReporter,
  fetchStats,
  normalizeServerUrl,
  statsQuery,
  featureBits,
  platformBucket,
  STORAGE_KEY,
} = require("../src/lib/usage-reporter.js");

const ID = "3b241101-e2bb-4255-8caf-4136c566a962";

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    async get(key) {
      return key in data ? { [key]: data[key] } : {};
    },
    async set(items) {
      Object.assign(data, items);
    },
    async remove(key) {
      delete data[key];
    },
  };
}

/** Records requests and answers with `status`. */
function fakeFetch(status = 204) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
    return { ok: status >= 200 && status < 300, status, json: async () => ({}) };
  };
  return { calls, fetchImpl };
}

function setUp({
  shareUsage = true,
  server = "https://usage.example",
  status = 204,
  storage = fakeStorage(),
  os = "mac",
} = {}) {
  const network = fakeFetch(status);
  let clock = new Date("2026-10-05T12:00:00Z");
  const reporter = createUsageReporter({
    storage,
    settingsStore: { get: async () => ({ shareUsage }) },
    server,
    version: "0.6.0",
    fetchImpl: network.fetchImpl,
    now: () => clock,
    newId: () => ID,
    platform: async () => os,
  });
  return { reporter, storage, network, setTime: (iso) => (clock = new Date(iso)) };
}

describe("usage reporter", () => {
  test("sends nothing when no usage server is set", async () => {
    const { reporter, network, storage } = setUp({ server: "" });
    assert.equal(await reporter.report({ used: true }), "off");
    assert.equal(network.calls.length, 0);
    assert.deepEqual(storage.data, {});
  });

  test("sends nothing when the user turned the count off", async () => {
    const { reporter, network, storage } = setUp({ shareUsage: false });
    assert.equal(await reporter.report({ used: true }), "opted-out");
    assert.equal(network.calls.length, 0);
    assert.deepEqual(storage.data, {});
  });

  test("sends only a random ID, the version, whether it was used, feature flags, and the device kind", async () => {
    const { reporter, network } = setUp();
    assert.equal(await reporter.report({ used: true, features: ["highlight", "added"] }), "sent");
    assert.equal(network.calls.length, 1);
    assert.equal(network.calls[0].url, "https://usage.example/v1/ping");
    assert.deepEqual(network.calls[0].body, { id: ID, version: "0.6.0", used: true, features: 129, os: "mac" });
    assert.equal(network.calls[0].init.credentials, "omit");
  });

  test("pings again that day only when a feature is used for the first time that day", async () => {
    const { reporter, network, setTime } = setUp();
    assert.equal(await reporter.report({ used: true, features: ["highlight"] }), "sent");
    assert.equal(await reporter.report({ used: true, features: ["highlight"] }), "already-sent");
    assert.equal(await reporter.report({ used: true, features: ["syllabus", "unknown"] }), "sent");
    assert.equal(network.calls[1].body.features, 1 | 16, "the day's flags add up");
    assert.equal(await reporter.report({ used: true, features: ["syllabus"] }), "already-sent");
    setTime("2026-10-06T08:00:00Z");
    assert.equal(await reporter.report({ used: true, features: ["syllabus"] }), "sent");
    assert.equal(network.calls[2].body.features, 16, "a new day starts fresh");
  });

  test("names features and device kinds the way the server expects", () => {
    assert.equal(featureBits(["highlight", "screenshot", "oneClick", "added", false, "nope"]), 1 | 2 | 32 | 128);
    assert.deepEqual(["mac", "win", "linux", "cros", "android", ""].map(platformBucket), [
      "mac",
      "win",
      "linux",
      "cros",
      "other",
      "",
    ]);
  });

  test("sends at most once a day, plus once more when an install-only day turns into use", async () => {
    const { reporter, network, setTime } = setUp();
    assert.equal(await reporter.report({ used: false }), "sent"); // installed
    assert.equal(await reporter.report({ used: false }), "already-sent");
    assert.equal(await reporter.report({ used: true }), "sent"); // then used, same day
    assert.equal(await reporter.report({ used: true }), "already-sent");
    assert.equal(await reporter.report({ used: false }), "already-sent");
    setTime("2026-10-06T08:00:00Z");
    assert.equal(await reporter.report({ used: true }), "sent");
    assert.equal(network.calls.length, 3);
  });

  test("keeps the same ID across days and after a failed send", async () => {
    const storage = fakeStorage();
    const failing = setUp({ status: 500, storage });
    await assert.rejects(failing.reporter.report({ used: true }), /answered 500/);
    assert.equal(storage.data[STORAGE_KEY].installId, ID);
    assert.equal(storage.data[STORAGE_KEY].lastDay, undefined); // will retry

    let ids = 0;
    const later = createUsageReporter({
      storage,
      settingsStore: { get: async () => ({ shareUsage: true }) },
      server: "https://usage.example",
      version: "0.6.0",
      fetchImpl: fakeFetch().fetchImpl,
      newId: () => `new-${(ids += 1)}`,
    });
    assert.equal(await later.report({ used: true }), "sent");
    assert.equal(ids, 0, "no new ID was made");
    assert.equal(storage.data[STORAGE_KEY].installId, ID);
  });

  test("forget deletes the ID, so turning the count back on starts unlinked", async () => {
    const { reporter, storage } = setUp();
    await reporter.report({ used: true });
    await reporter.forget();
    assert.equal(storage.data[STORAGE_KEY], undefined);
  });
});

describe("normalizeServerUrl", () => {
  test("keeps only the https origin", () => {
    assert.equal(
      normalizeServerUrl("https://gcal-usage.example.workers.dev/"),
      "https://gcal-usage.example.workers.dev"
    );
    assert.equal(normalizeServerUrl("  https://a.example/v1/ping?x=1 "), "https://a.example");
  });

  test("refuses anything that isn't https or isn't an address", () => {
    assert.throws(() => normalizeServerUrl("http://a.example"), /https/);
    assert.throws(() => normalizeServerUrl("javascript:alert(1)"), /https/);
    assert.throws(() => normalizeServerUrl("not a url"), /isn't a web address/);
    assert.throws(() => normalizeServerUrl("https://user:pass@a.example"), /user name or password/);
  });

  test("a reporter refuses a bad server address up front", () => {
    assert.throws(
      () =>
        createUsageReporter({
          storage: fakeStorage(),
          settingsStore: { get: async () => ({ shareUsage: true }) },
          server: "http://insecure.example",
          version: "0.6.0",
        }),
      /https/
    );
  });
});

describe("fetchStats", () => {
  const stats = { installs: 3, activeToday: 1, active7: 2, active30: 3, byDay: [], versions: [] };

  test("sends the Google token and the filters, and returns the totals", async () => {
    let request;
    const result = await fetchStats("https://usage.example/", "secret", {
      filters: { days: 90, users: "new", os: "mac", version: "0.8.0" },
      fetchImpl: async (url, init) => {
        request = { url, init };
        return { ok: true, status: 200, json: async () => stats };
      },
    });
    assert.deepEqual(result, stats);
    assert.equal(request.url, "https://usage.example/v1/stats?days=90&users=new&os=mac&version=0.8.0");
    assert.equal(request.init.headers.Authorization, "Bearer secret");
  });

  test("drops filters the server doesn't know", () => {
    assert.equal(statsQuery({}), "");
    assert.equal(statsQuery({ days: 12, users: "vip", os: "ios", version: "1;drop" }), "");
    assert.equal(statsQuery({ days: "7" }), "?days=7");
  });

  test("explains each failure", async () => {
    await assert.rejects(fetchStats("https://usage.example", ""), {
      message: /Sign in with Google/,
      needsSignIn: true,
    });
    const answer =
      (status, body = {}) =>
      async () => ({ ok: status === 200, status, json: async () => body });
    await assert.rejects(fetchStats("https://usage.example", "x", { fetchImpl: answer(401) }), {
      message: /sign-in has expired/,
      needsSignIn: true,
    });
    await assert.rejects(
      fetchStats("https://usage.example", "x", { fetchImpl: answer(403) }),
      /doesn't have admin access/
    );
    await assert.rejects(fetchStats("https://usage.example", "x", { fetchImpl: answer(503) }), /answered 503/);
    await assert.rejects(
      fetchStats("https://usage.example", "x", { fetchImpl: answer(200, { nope: true }) }),
      /unexpected/
    );
    await assert.rejects(
      fetchStats("https://usage.example", "x", {
        fetchImpl: async () => {
          throw new TypeError("Failed to fetch");
        },
      }),
      /Couldn't reach the usage server/
    );
  });
});

test("simultaneous usage reports share one install ID and keep all feature flags", async () => {
  const storage = fakeStorage();
  const calls = [];
  let ids = 0;
  const reporter = createUsageReporter({
    storage,
    settingsStore: { get: async () => ({ shareUsage: true }) },
    server: "https://usage.example",
    version: "0.10.4",
    newId: () => `install-${++ids}`,
    fetchImpl: async (_url, init) => {
      calls.push(JSON.parse(init.body));
      return { ok: true };
    },
  });
  await Promise.all([
    reporter.report({ used: true, features: ["highlight"] }),
    reporter.report({ used: true, features: ["image"] }),
  ]);
  assert.equal(ids, 1);
  assert.equal(new Set(calls.map((call) => call.id)).size, 1);
  assert.equal(storage.data[STORAGE_KEY].lastFeatures, 1 | 4);
});

test("opting out during an in-flight ping cannot recreate the deleted install ID", async () => {
  const storage = fakeStorage();
  let finish;
  let started;
  const pending = new Promise((resolve) => {
    started = resolve;
  });
  const reporter = createUsageReporter({
    storage,
    settingsStore: { get: async () => ({ shareUsage: true }) },
    server: "https://usage.example",
    version: "0.10.4",
    fetchImpl: () =>
      new Promise((resolve) => {
        finish = resolve;
        started();
      }),
  });
  const report = reporter.report({ used: true });
  await pending;
  await reporter.forget();
  assert.equal(storage.data[STORAGE_KEY], undefined);
  finish({ ok: true });
  assert.equal(await report, "opted-out");
  assert.equal(storage.data[STORAGE_KEY], undefined);
});
