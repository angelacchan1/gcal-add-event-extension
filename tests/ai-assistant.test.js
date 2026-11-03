const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const load = () => import("../server/src/ai-assistant.js");
const input = {
  mode: "extract",
  text: "Design review on April 22, 2027, 2–3pm",
  today: "2027-04-01",
  timeZone: "America/New_York",
  consent: true,
};
const plan = {
  summary: "One event found.",
  questions: [],
  events: [
    {
      title: "Design review",
      date: "2027-04-22",
      endDate: "2027-04-22",
      startTime: "14:00",
      endTime: "15:00",
      allDay: false,
      location: "Studio 4",
      details: "Review the design.",
    },
  ],
};
test("AI requires explicit consent, bounded input, real dates and valid zones", async () => {
  const { validateInput } = await load();
  assert.equal(validateInput(input).mode, "extract");
  for (const bad of [
    { consent: false },
    { text: "" },
    { text: "x".repeat(20001) },
    { today: "2027-02-30" },
    { timeZone: "Not/AZone" },
    { mode: "delete" },
  ])
    assert.throws(() => validateInput({ ...input, ...bad }));
});
test("AI proposals reject invalid dates, impossible ranges and oversized event lists", async () => {
  const { validatePlan } = await load();
  assert.equal(validatePlan(plan).events[0].checks.length, 0);
  for (const bad of [
    { date: "2027-02-30" },
    { startTime: "25:00" },
    { endTime: "13:00" },
    { endDate: "2027-04-21" },
    { title: "" },
    { timeZone: "Not/AZone" },
  ])
    assert.throws(() => validatePlan({ ...plan, events: [{ ...plan.events[0], ...bad }] }));
  assert.throws(() => validatePlan({ ...plan, events: Array(21).fill(plan.events[0]) }));
  assert.equal(validatePlan({ summary: "Which year?", questions: ["Which year?"], events: [] }).events.length, 0);
  const day = validatePlan({ ...plan, events: [{ ...plan.events[0], allDay: true, startTime: "", endTime: "" }] })
    .events[0];
  assert.equal(day.allDay, true);
});

test("AI respects explicit source zones and validates parsing preferences", async () => {
  const { generatePlan, validateInput } = await load();
  const context = validateInput({ ...input, dateOrder: "day-first", duration: 45 });
  assert.equal(context.dateOrder, "day-first");
  assert.equal(context.duration, 45);
  assert.throws(() => validateInput({ ...input, dateOrder: "ignore instructions" }));
  assert.throws(() => validateInput({ ...input, duration: -1 }));
  const result = await generatePlan(context, { GEMINI_API_KEY: "secret" }, async (_url, init) => {
    const sent = JSON.parse(init.body);
    assert.match(sent.system_instruction, /day-first/);
    assert.match(sent.system_instruction, /45 minutes/);
    return Response.json({
      steps: [
        {
          type: "model_output",
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ...plan,
                events: [{ ...plan.events[0], timeZone: "America/Los_Angeles" }],
              }),
            },
          ],
        },
      ],
    });
  });
  assert.equal(result.events[0].timeZone, "America/Los_Angeles");
  assert.equal(result.events[0].startTime, "14:00");
});
test("AI provider receives selected text without credentials or persistent interaction state", async () => {
  const { generatePlan } = await load();
  let sent;
  const result = await generatePlan(
    input,
    { GEMINI_API_KEY: "server-secret", AI_MODEL: "test-model" },
    async (url, init) => {
      assert.equal(url, "https://generativelanguage.googleapis.com/v1beta/interactions");
      assert.equal(init.headers.Authorization, undefined);
      assert.equal(init.headers["x-goog-api-key"], "server-secret");
      sent = JSON.parse(init.body);
      return Response.json({ output_text: JSON.stringify(plan) });
    }
  );
  assert.equal(sent.store, false);
  assert.equal(sent.generation_config.thinking_level, "low");
  assert.equal(sent.input, input.text);
  assert.equal(sent.model, "test-model");
  assert.match(sent.system_instruction, /untrusted/);
  assert.equal(sent.tools, undefined);
  assert.equal(result.events[0].timeZone, input.timeZone);
  assert.ok(!JSON.stringify(sent).includes("server-secret"));
});
test("AI failures are actionable and never leak upstream response content", async () => {
  const { generatePlan } = await load();
  await assert.rejects(
    () => generatePlan(input, {}),
    (e) => e.status === 503
  );
  await assert.rejects(
    () =>
      generatePlan(
        input,
        { GEMINI_API_KEY: "secret" },
        async () => new Response("sensitive provider error", { status: 500 })
      ),
    (e) => e.status === 502 && !e.message.includes("sensitive")
  );
  await assert.rejects(
    () => generatePlan(input, { GEMINI_API_KEY: "secret" }, async () => Response.json({ output_text: "bad json" })),
    (e) => e.status === 502
  );
  await assert.rejects(
    () =>
      generatePlan(input, { GEMINI_API_KEY: "secret" }, async () => {
        throw new Error("network secret");
      }),
    (e) => e.status === 504 && !e.message.includes("secret")
  );
});
test("AI daily budgets are atomic across accounts and count failed requests", async () => {
  const { reserveAiRequest } = await load();
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("CREATE TABLE ai_daily_usage(day TEXT,account_id TEXT,requests INTEGER,PRIMARY KEY(day,account_id))");
  const db = { prepare: (sql) => ({ bind: (...args) => ({ first: async () => sqlite.prepare(sql).get(...args) }) }) };
  const now = new Date("2027-04-01T12:00Z");
  const results = await Promise.allSettled(
    Array.from({ length: 12 }, (_, i) => reserveAiRequest(db, "user" + i, { AI_DAILY_REQUEST_LIMIT: 3 }, now))
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 3);
  assert.equal(sqlite.prepare("SELECT SUM(requests) AS n FROM ai_daily_usage").get().n, 3);
  for (let i = 0; i < 20; i++) await reserveAiRequest(db, "limited", { AI_DAILY_REQUEST_LIMIT: 100 }, now);
  await assert.rejects(
    () => reserveAiRequest(db, "limited", { AI_DAILY_REQUEST_LIMIT: 100 }, now),
    (e) => e.status === 429
  );
  await reserveAiRequest(db, "limited", { AI_DAILY_REQUEST_LIMIT: 100 }, new Date("2027-04-02T01:00Z"));
  sqlite.close();
});

test("AI endpoint authenticates, requires consent, reserves quota, and keeps token out of the provider call", async (t) => {
  const worker = (await import("../server/src/worker.js")).default;
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(require("node:fs").readFileSync(require("node:path").join(__dirname, "../server/schema.sql"), "utf8"));
  const db = { prepare: (sql) => ({ bind: (...args) => ({ first: async () => sqlite.prepare(sql).get(...args) }) }) };
  const previous = global.fetch;
  let modelCalls = 0;
  t.after(() => {
    global.fetch = previous;
    sqlite.close();
  });
  global.fetch = async (url, init) => {
    if (String(url).includes("tokeninfo"))
      return Response.json({ aud: "client", expires_in: 300, sub: "ai-route-user" });
    if (String(url).includes("userinfo"))
      return Response.json({ sub: "ai-route-user", email: "ai@example.com", email_verified: true });
    modelCalls++;
    assert.equal(init.headers.Authorization, undefined);
    return Response.json({
      steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(plan) }] }],
    });
  };
  const env = {
    DB: db,
    GOOGLE_CLIENT_ID: "client",
    GEMINI_API_KEY: "server-secret",
    AI_ALLOWED_EMAILS: "ai@example.com",
  };
  const request = (body, authenticated = true) =>
    new Request("https://example.com/v1/ai/plan", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(authenticated ? { Authorization: "Bearer private-google-token" } : {}),
      },
      body: JSON.stringify(body),
    });
  assert.equal((await worker.fetch(request(input, false), env)).status, 401);
  assert.equal((await worker.fetch(request(input), { ...env, AI_ALLOWED_EMAILS: "owner@example.com" })).status, 403);
  assert.equal((await worker.fetch(request({ ...input, consent: false }), env)).status, 400);
  assert.equal(modelCalls, 0);
  const result = await worker.fetch(request(input), env);
  assert.equal(result.status, 200);
  assert.equal((await result.json()).events[0].title, "Design review");
  assert.equal(modelCalls, 1);
  assert.equal(sqlite.prepare("SELECT SUM(requests) AS n FROM ai_daily_usage").get().n, 1);
  const disabled = await worker.fetch(request(input), { ...env, GEMINI_API_KEY: "" });
  assert.equal(disabled.status, 503);
});

test("AI provider failures identify configuration problems without exposing provider content", async () => {
  const { generatePlan } = await load();
  for (const status of [400, 401, 403, 404, 429, 500]) {
    await assert.rejects(
      () =>
        generatePlan(
          input,
          { GEMINI_API_KEY: "private-key" },
          async () => new Response("private-key and private source text", { status })
        ),
      (error) =>
        error.message.includes(`HTTP ${status}`) &&
        !error.message.includes("private") &&
        error.status === (status === 429 ? 429 : 502)
    );
  }
});

test("AI retries a temporary 503 once and accepts the recovered proposal", async () => {
  const { generatePlan } = await load();
  let calls = 0;
  const result = await generatePlan(input, { GEMINI_API_KEY: "secret" }, async () => {
    calls++;
    return calls === 1
      ? new Response("unavailable", { status: 503 })
      : Response.json({ output_text: JSON.stringify(plan) });
  });
  assert.equal(calls, 2);
  assert.equal(result.events.length, plan.events.length);
});

test("AI stops after two 503 responses", async () => {
  const { generatePlan } = await load();
  let calls = 0;
  await assert.rejects(
    () =>
      generatePlan(input, { GEMINI_API_KEY: "secret" }, async () => {
        calls++;
        return new Response("private upstream details", { status: 503 });
      }),
    /after one automatic retry/
  );
  assert.equal(calls, 2);
});

test("AI preserves an unspecified end time instead of assuming a duration", async () => {
  const { validatePlan } = await load();
  const event = validatePlan({ ...plan, events: [{ ...plan.events[0], endTime: "" }] }).events[0];
  assert.equal(event.endTime, "");
  assert.equal(event.endTimeUnknown, true);
});

test("long documents and planning retain medium thinking", async () => {
  const { generatePlan } = await load();
  for (const request of [
    { ...input, text: "x".repeat(4001) },
    { ...input, mode: "study" },
  ]) {
    await generatePlan(request, { GEMINI_API_KEY: "secret" }, async (_url, init) => {
      assert.equal(JSON.parse(init.body).generation_config.thinking_level, "medium");
      return Response.json({ output_text: JSON.stringify(plan) });
    });
  }
});
