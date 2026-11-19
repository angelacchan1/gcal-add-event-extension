const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");

const source = fs.readFileSync(path.join(__dirname, "../src/lib/google-auth.js"), "utf8");
const KEY = "googleDashboardSession";
const user = { id: "account-a", name: "A", role: "user" };
function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function fixture(fetch) {
  const data = { [KEY]: { token: "token-a", user } };
  const local = {};
  const listeners = [];
  const removedTokens = [];
  const storage = (values, area) => ({
    get: async (key) => ({ [key]: values[key] }),
    set: async (items) => {
      Object.assign(values, items);
      listeners.forEach((fn) =>
        fn(Object.fromEntries(Object.entries(items).map(([key, value]) => [key, { newValue: value }])), area)
      );
    },
    remove: async (key) => {
      delete values[key];
      listeners.forEach((fn) => fn({ [key]: {} }, area));
    },
  });
  const chrome = {
    runtime: { getManifest: () => ({ oauth2: { client_id: "test.apps.googleusercontent.com" } }) },
    storage: {
      session: storage(data, "session"),
      local: storage(local, "local"),
      onChanged: { addListener: (fn) => listeners.push(fn) },
    },
    identity: {
      getAuthToken: async () => ({ token: "token-a" }),
      getRedirectURL: () => "https://gmhopmfkaekljlpkpmkkehdpfnlmkckc.chromiumapp.org/google",
      launchWebAuthFlow: async ({ url }) => {
        const auth = new URL(url);
        return `${auth.searchParams.get("redirect_uri")}?code=google-code&state=${auth.searchParams.get("state")}`;
      },
      removeCachedAuthToken: async ({ token }) => removedTokens.push(token),
    },
  };
  function client() {
    const context = {
      URL,
      AbortSignal,
      AbortController,
      crypto,
      fetch: async (url, init) => {
        if (url.endsWith("/v1/auth/config")) return Response.json({ clientId: "web.apps.googleusercontent.com" });
        if (url.endsWith("/v1/auth/exchange"))
          return Response.json({
            token: "token-a",
            user: { ...user, isNewAccount: false },
            expiresAt: Date.now() + 3600000,
          });
        return fetch(url, init);
      },
      TextEncoder,
      URLSearchParams,
      btoa,
      chrome,
      SnapCal: { authConfig: { SERVER: "https://auth.example" } },
    };
    vm.runInNewContext(source, context);
    return context.SnapCal.googleAuth;
  }
  return { client, chrome, data, local, removedTokens };
}

test("delayed verification cannot restore a session after another tab signs out", async () => {
  const started = deferred();
  const response = deferred();
  const f = fixture(async () => {
    started.resolve();
    return response.promise;
  });
  const verifying = f.client().verify();
  await started.promise;
  await f.client().signOut();
  response.resolve(Response.json(user));
  assert.equal(await verifying, null);
  assert.equal(f.data[KEY], undefined);
});

test("successful verification does not rewrite session storage", async () => {
  const f = fixture(async () => Response.json(user));
  const original = f.data[KEY];
  assert.equal((await f.client().verify()).id, user.id);
  assert.equal(f.data[KEY], original);
});

test("sign-out cancels an in-flight interactive sign-in", async () => {
  const started = deferred();
  const response = deferred();
  const f = fixture(async () => {
    started.resolve();
    return response.promise;
  });
  const auth = f.client();
  const signingIn = auth.signIn();
  const rejected = assert.rejects(signingIn, /cancelled by sign-out/);
  await started.promise;
  await auth.signOut();
  response.resolve(Response.json(user));
  await rejected;
  assert.equal(f.data[KEY], undefined);
});

test("an old 401 response does not remove a newer session", async () => {
  const started = deferred();
  const response = deferred();
  const f = fixture(async () => {
    started.resolve();
    return response.promise;
  });
  const pending = f.client().api("/v1/me/events");
  const rejected = assert.rejects(pending, /expired/);
  await started.promise;
  await f.chrome.storage.session.set({ [KEY]: { token: "token-b", user: { id: "account-b" } } });
  response.resolve(Response.json({ error: "expired" }, { status: 401 }));
  await rejected;
  assert.equal(f.data[KEY].token, "token-b");
  assert.deepEqual(f.removedTokens, []);
});

test("expired sessions remove the cached Google token", async () => {
  const f = fixture(async () => Response.json({ error: "expired" }, { status: 401 }));
  await assert.rejects(f.client().api("/v1/me/events"), /expired/);
  assert.equal(f.data[KEY], undefined);
  assert.deepEqual(f.removedTokens, ["token-a"]);
});

test("event refresh notification happens only after the server confirms a write", async () => {
  const response = deferred();
  const started = deferred();
  const f = fixture(async () => {
    started.resolve();
    return response.promise;
  });
  const auth = f.client();
  const writing = auth.api("/v1/me/events", { method: "POST" });
  await started.promise;
  assert.equal(f.local[auth.EVENTS_UPDATED_KEY], undefined);
  response.resolve(new Response(null, { status: 204 }));
  await writing;
  assert.equal(f.local[auth.EVENTS_UPDATED_KEY].accountId, user.id);
  assert.ok(f.local[auth.EVENTS_UPDATED_KEY].revision);
});

test("failed event writes do not notify dashboards to refresh", async () => {
  const f = fixture(async () => Response.json({ error: "offline" }, { status: 503 }));
  const auth = f.client();
  await assert.rejects(auth.api("/v1/me/events", { method: "POST" }), /offline/);
  assert.equal(f.local[auth.EVENTS_UPDATED_KEY], undefined);
});

test("sign-in problems are explained in words a person can act on", async () => {
  const cases = [
    ["This API is not supported on Microsoft Edge.", /needs Google Chrome/],
    ["The user turned off browser signin", /Turn on Chrome sign-in/],
    ["The user did not approve access.", /cancelled/],
    ["Something else went wrong", /Something else went wrong/],
  ];
  for (const [message, expected] of cases) {
    const f = fixture(async () => Response.json(user));
    f.chrome.identity.launchWebAuthFlow = async () => {
      throw new Error(message);
    };
    await assert.rejects(f.client().signIn(), expected);
  }
});

test("repeated sign-in clicks share one Google prompt", async () => {
  const response = deferred();
  const f = fixture(async () => response.promise);
  let prompts = 0;
  const launch = f.chrome.identity.launchWebAuthFlow;
  f.chrome.identity.launchWebAuthFlow = async (options) => {
    prompts++;
    return launch(options);
  };
  const auth = f.client();
  const first = auth.signIn();
  const second = auth.signIn();
  response.resolve(Response.json(user));
  await Promise.all([first, second]);
  assert.equal(prompts, 1);
  assert.equal(f.data[KEY].user.id, user.id);
});

test("a temporary sign-in service outage preserves an existing session", async () => {
  const f = fixture(async () => Response.json({ error: "Please try again." }, { status: 503 }));
  await assert.rejects(f.client().verify(), /try again/);
  assert.equal(f.data[KEY].token, "token-a");
  assert.deepEqual(f.removedTokens, []);
});

test("Chrome renews an expired cached token before an account request", async () => {
  const calls = [];
  const f = fixture(async (url, init) => {
    calls.push({ url, token: init.headers.Authorization });
    return Response.json(url.endsWith("/v1/auth/me") ? user : { events: [] });
  });
  f.chrome.identity.getAuthToken = async (options) => {
    assert.equal(options.interactive, false);
    return { token: "fresh-token" };
  };
  await f.client().api("/v1/me/events");
  assert.equal(f.data[KEY].token, "fresh-token");
  assert.ok(calls.every((call) => call.token === "Bearer fresh-token"));
  assert.ok(calls[0].url.endsWith("/v1/auth/me"));
});

test("silent renewal cannot send a pending write to a different Google account", async () => {
  let writes = 0;
  const f = fixture(async (url) => {
    if (!url.endsWith("/v1/auth/me")) writes++;
    return Response.json({ ...user, id: "account-b" });
  });
  f.chrome.identity.getAuthToken = async () => ({ token: "other-account-token" });
  await assert.rejects(f.client().api("/v1/me/events", { method: "POST" }), /account changed/);
  assert.equal(writes, 0);
  assert.equal(f.data[KEY].token, "token-a");
});

test("concurrent pages can finish renewing the same account token", async () => {
  const f = fixture(async (url) => {
    await new Promise((resolve) => setImmediate(resolve));
    return Response.json(url.endsWith("/v1/auth/me") ? user : { events: [] });
  });
  f.chrome.identity.getAuthToken = async () => ({ token: "fresh-token" });
  const results = await Promise.all([f.client().api("/v1/me/events"), f.client().api("/v1/me/events")]);
  assert.equal(results.length, 2);
  assert.equal(f.data[KEY].token, "fresh-token");
});

test("sign-out during silent renewal cannot recreate a session or send a write", async () => {
  const response = deferred();
  const started = deferred();
  let writes = 0;
  const f = fixture(async (url) => {
    if (!url.endsWith("/v1/auth/me")) writes++;
    started.resolve();
    return response.promise;
  });
  f.chrome.identity.getAuthToken = async () => ({ token: "fresh-token" });
  const auth = f.client();
  const saving = auth.api("/v1/me/events", { method: "POST" });
  const rejected = assert.rejects(saving, /Sign in with Google/);
  await started.promise;
  await auth.signOut();
  response.resolve(Response.json(user));
  await rejected;
  assert.equal(writes, 0);
  assert.equal(f.data[KEY], undefined);
});

test("sign-out while Chrome resolves the existing token cancels a pending write", async () => {
  const token = deferred();
  const started = deferred();
  let requests = 0;
  const f = fixture(async () => {
    requests++;
    return Response.json(user);
  });
  f.chrome.identity.getAuthToken = async () => {
    started.resolve();
    return token.promise;
  };
  const auth = f.client();
  const saving = auth.api("/v1/me/events", { method: "POST" });
  const rejected = assert.rejects(saving, /Sign in with Google/);
  await started.promise;
  await auth.signOut();
  token.resolve({ token: "token-a" });
  await rejected;
  assert.equal(requests, 0);
});

test("each explicit login requests Google's chooser with fresh state and PKCE", async () => {
  const f = fixture(async () => Response.json(user));
  const urls = [];
  const launch = f.chrome.identity.launchWebAuthFlow;
  f.chrome.identity.launchWebAuthFlow = async (options) => {
    urls.push(new URL(options.url));
    return launch(options);
  };
  const auth = f.client();
  await auth.signIn();
  await auth.signOut();
  await auth.signIn();
  assert.equal(urls.length, 2);
  for (const url of urls) {
    assert.equal(url.searchParams.get("prompt"), "select_account");
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.ok(url.searchParams.get("code_challenge"));
  }
  assert.notEqual(urls[0].searchParams.get("state"), urls[1].searchParams.get("state"));
  assert.equal(f.data[KEY].authMethod, "app");
});

test("a mismatched callback state cannot establish a session", async () => {
  const f = fixture(async () => Response.json(user));
  f.chrome.identity.launchWebAuthFlow = async () => `${f.chrome.identity.getRedirectURL()}?code=code&state=wrong`;
  await assert.rejects(f.client().signIn(), /could not be verified/);
  assert.equal(f.data[KEY].authMethod, undefined);
});

test("a web-selected account never renews through Chrome's primary account", async () => {
  const f = fixture(async () => Response.json(user));
  const auth = f.client();
  await auth.signIn();
  f.chrome.identity.getAuthToken = async () => {
    throw new Error("must not use profile account");
  };
  assert.equal((await auth.verify()).id, user.id);
});

test("remember me restores an app session after browser-session storage is cleared, and logout clears both", async () => {
  const f = fixture(async () => Response.json(user));
  const auth = f.client();
  await auth.signIn({ remember: true });
  assert.ok(f.local[auth.REMEMBER_KEY]);
  delete f.data[KEY];
  assert.equal((await auth.session()).authMethod, "app");
  await auth.signOut();
  assert.equal(f.local[auth.REMEMBER_KEY], undefined);
  assert.equal(await auth.session(), null);
});

test("remember me is opt-in and expired remembered sessions cannot be restored", async () => {
  const f = fixture(async () => Response.json(user));
  const auth = f.client();
  await auth.signIn({ remember: false });
  assert.equal(f.local[auth.REMEMBER_KEY], undefined);
  delete f.data[KEY];
  f.local[auth.REMEMBER_KEY] = { token: "old", authMethod: "app", user, expiresAt: Date.now() - 1 };
  assert.equal(await auth.session(), null);
});

test("sign-out while remembered login is being stored cannot restore credentials", async () => {
  const f = fixture(async () => Response.json(user));
  const auth = f.client();
  const set = f.chrome.storage.local.set;
  f.chrome.storage.local.set = async (values) => {
    await set(values);
    if (values[auth.REMEMBER_KEY]) await auth.signOut();
  };
  await assert.rejects(auth.signIn({ remember: true }), /cancelled by sign-out/);
  assert.equal(await auth.session(), null);
  assert.equal(f.local[auth.REMEMBER_KEY], undefined);
});

const extractionInput = (text) => ({ mode: "extract", text, today: "2027-04-01", timeZone: "UTC", consent: true });
const draft = (title = "Concert") => ({
  title,
  date: "2027-04-22",
  startTime: "14:00",
  endTime: "15:00",
  allDay: false,
});
test("long extraction preserves all text, bounds concurrency, merges overlap and reports progress", async () => {
  const source = Array.from({ length: 1000 }, (_, i) => `Event heading ${i}\nDetails ${i}: ${"x".repeat(65)}\n\n`).join(
    ""
  );
  const chunks = [],
    progress = [];
  let active = 0,
    peak = 0;
  const f = fixture(async (_url, init) => {
    chunks.push(JSON.parse(init.body).text);
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    return Response.json({ summary: "Extracted", questions: [], events: [draft()] });
  });
  const result = await f.client().api("/v1/ai/plan", {
    method: "POST",
    body: JSON.stringify(extractionInput(source)),
    onProgress: (value) => progress.push(value),
  });
  assert.equal(peak, 2);
  assert.ok(chunks.length > 1 && chunks.length <= 4);
  assert.ok(chunks.every((chunk) => chunk.length <= 30000));
  let reconstructed = chunks[0];
  for (const chunk of chunks.slice(1)) {
    assert.equal(reconstructed.slice(-1500), chunk.slice(0, 1500));
    reconstructed += chunk.slice(1500);
  }
  assert.equal(reconstructed, source.trim());
  assert.equal(result.events.length, 1);
  assert.equal(progress.at(-1).completed, chunks.length);
  assert.ok(progress.some((value) => value.completed === 1 && value.events.length));
});
test("extraction cache is memory-only, returns copies and respects preferences and accounts", async () => {
  let calls = 0;
  const f = fixture(async () => {
    calls++;
    return Response.json({ summary: "Extracted", questions: [], events: [draft()] });
  });
  const client = f.client();
  const init = { method: "POST", body: JSON.stringify(extractionInput("Concert\nConcert\nApril 22, 2027")) };
  const first = await client.api("/v1/ai/plan", init);
  first.events[0].title = "Edited";
  const cached = await client.api("/v1/ai/plan", init);
  assert.equal(cached.events[0].title, "Concert");
  assert.equal(calls, 1);
  await client.api("/v1/ai/plan", {
    ...init,
    body: JSON.stringify({ ...JSON.parse(init.body), timeZone: "America/New_York" }),
  });
  assert.equal(calls, 2);
  f.data[KEY] = { token: "token-b", user: { ...user, id: "account-b" }, authMethod: "app" };
  await client.api("/v1/ai/plan", init);
  assert.equal(calls, 3);
  assert.deepEqual(Object.keys(f.local), []);
});
test("cleanup removes adjacent repeated lines while retaining repeated event headings elsewhere", async () => {
  let sent;
  const f = fixture(async (_, init) => {
    sent = JSON.parse(init.body).text;
    return Response.json({ summary: "", questions: [], events: [draft()] });
  });
  await f.client().api("/v1/ai/plan", {
    method: "POST",
    body: JSON.stringify(extractionInput("Concert\nConcert\nApril 22\n\nConcert\nApril 23")),
  });
  assert.equal(sent, "Concert\nApril 22\n\nConcert\nApril 23");
});
test("a failed section never returns or caches a partial proposal", async () => {
  let calls = 0;
  const f = fixture(async () => {
    calls++;
    return Response.json({ error: "Provider unavailable" }, { status: 503 });
  });
  const client = f.client();
  const init = { method: "POST", body: JSON.stringify(extractionInput("x".repeat(65000))) };
  await assert.rejects(client.api("/v1/ai/plan", init), /Provider unavailable/);
  const prior = calls;
  await assert.rejects(client.api("/v1/ai/plan", init), /Provider unavailable/);
  assert.ok(calls > prior);
});

test("oversized extraction is rejected before splitting or contacting the provider", async () => {
  let calls = 0;
  const client = fixture(async () => {
    calls++;
    return Response.json({});
  }).client();
  await assert.rejects(
    client.api("/v1/ai/plan", {
      method: "POST",
      body: JSON.stringify(extractionInput("x".repeat(100001))),
    }),
    /100,000/
  );
  assert.equal(calls, 0);
});
test("account switches reject in-flight extraction results", async () => {
  const started = deferred(),
    finish = deferred();
  const f = fixture(async () => {
    started.resolve();
    await finish.promise;
    return Response.json({ summary: "", questions: [], events: [draft()] });
  });
  const pending = f.client().api("/v1/ai/plan", { method: "POST", body: JSON.stringify(extractionInput("Concert")) });
  await started.promise;
  f.data[KEY] = { token: "other", user: { ...user, id: "other" } };
  finish.resolve();
  await assert.rejects(pending, /account changed/);
});
test("overlapping sections retain distinct notes for the same event", async () => {
  let calls = 0;
  const client = fixture(async () =>
    Response.json({
      summary: "",
      questions: [],
      events: [{ ...draft(), details: `Useful fact ${++calls}` }],
    })
  ).client();
  const result = await client.api("/v1/ai/plan", {
    method: "POST",
    body: JSON.stringify(extractionInput("x".repeat(50000))),
  });
  assert.equal(result.events.length, 1);
  assert.match(result.events[0].details, /Useful fact 1/);
  assert.match(result.events[0].details, /Useful fact 2/);
});

test("unchanged selected media reuses extraction without retaining media in storage", async () => {
  let calls = 0;
  const f = fixture(async () => {
    calls++;
    return Response.json({ summary: "", questions: [], events: [draft()] });
  });
  const client = f.client();
  const body = { ...extractionInput(""), media: { mimeType: "image/png", data: "aGVsbG8=" } };
  for (let i = 0; i < 2; i++) await client.api("/v1/ai/plan", { method: "POST", body: JSON.stringify(body) });
  assert.equal(calls, 1);
  assert.deepEqual(Object.keys(f.local), []);
});

test("client extraction timeouts preserve a readable recovery message", async () => {
  const client = fixture(async () => {
    throw new DOMException("signal timed out", "TimeoutError");
  }).client();
  await assert.rejects(
    client.api("/v1/ai/plan", {
      method: "POST",
      body: JSON.stringify(extractionInput("Conference date and details")),
    }),
    (error) => /Your source is still here/.test(error.message) && !/signal timed out/.test(error.message)
  );
});

test("client normalizes a timeout after response headers arrive", async () => {
  const client = fixture(
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new DOMException("signal timed out", "TimeoutError"));
          },
        })
      )
  ).client();
  await assert.rejects(
    client.api("/v1/ai/plan", {
      method: "POST",
      body: JSON.stringify(extractionInput("Conference date and details")),
    }),
    /Extraction timed out before the response finished/
  );
});

test("semester extraction retains all 150 events including responses without question metadata", async () => {
  for (const questions of [[], undefined]) {
    const events = Array.from({ length: 150 }, (_, i) => draft(`Class ${i + 1}`));
    const f = fixture(async () => Response.json({ summary: "Extracted", events, ...(questions ? { questions } : {}) }));
    const result = await f.client().api("/v1/ai/plan", {
      method: "POST",
      body: JSON.stringify(extractionInput("Semester syllabus")),
    });
    assert.equal(result.events.length, 150);
    assert.equal(result.questions.length, 0);
  }
});

test("extraction distinguishes missing events, invalid questions and overflow without silent truncation", async () => {
  for (const [payload, message] of [
    [{ questions: [] }, /did not return an event list/],
    [{ events: [], questions: "private" }, /invalid clarification/],
    [{ events: Array.from({ length: 151 }, () => draft()), questions: [] }, /more than 150/],
  ]) {
    const f = fixture(async () => Response.json(payload));
    await assert.rejects(
      f.client().api("/v1/ai/plan", {
        method: "POST",
        body: JSON.stringify(extractionInput("Semester syllabus")),
      }),
      message
    );
  }
});
