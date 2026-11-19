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
    { text: "x".repeat(100001) },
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
  assert.throws(() => validatePlan({ ...plan, events: Array(151).fill(plan.events[0]) }));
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
    (e) => e.status === 502 && !e.message.includes("secret")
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

test("long extraction uses low thinking while planning retains medium thinking", async () => {
  const { generatePlan } = await load();
  for (const request of [
    { ...input, text: "x".repeat(12001) },
    { ...input, mode: "study" },
  ]) {
    await generatePlan(request, { GEMINI_API_KEY: "secret" }, async (_url, init) => {
      assert.equal(
        JSON.parse(init.body).generation_config.thinking_level,
        request.mode === "extract" ? "low" : "medium"
      );
      return Response.json({ output_text: JSON.stringify(plan) });
    });
  }
});

test("Gemini receives selected images and PDFs directly, with bounded inline media", async () => {
  const { validateInput, generatePlan } = await load();
  for (const mimeType of ["image/png", "application/pdf"]) {
    const media = { mimeType, data: "aGVsbG8=" };
    const validated = validateInput({ ...input, text: "", media });
    await generatePlan(validated, { GEMINI_API_KEY: "test", AI_MODEL: "gemini-3.6-flash" }, async (_, init) => {
      const body = JSON.parse(init.body);
      assert.equal(body.input[1].type, mimeType === "application/pdf" ? "document" : "image");
      assert.equal(body.generation_config.thinking_level, "low");
      assert.equal(body.input[1].mime_type, mimeType);
      assert.equal(body.input[1].data, media.data);
      return Response.json({ output_text: JSON.stringify(plan) });
    });
  }
  for (const media of [
    { mimeType: "text/html", data: "aGVsbG8=" },
    { mimeType: "image/png", data: "https://evil.test" },
    { mimeType: "image/png", data: "a".repeat(8000004) },
  ])
    assert.throws(() => validateInput({ ...input, media }), /6 MB/);
});

test("extraction refuses invented titles instead of presenting a guessed event", async () => {
  const { generatePlan } = await load();
  const run = (source, title) =>
    generatePlan({ ...input, text: source }, { GEMINI_API_KEY: "test" }, async () =>
      Response.json({ output_text: JSON.stringify({ ...plan, events: [{ ...plan.events[0], title }] }) })
    );
  for (const title of ["Design meeting", "PMFri7:45 PMOpen additional information forGlendale"]) {
    const result = await run(input.text, title);
    assert.deepEqual(result.events, []);
    assert.match(result.questions[0], /event heading/);
  }
  const result = await run(
    "Harry Styles: Together,\n Together — April 22, 2027 at 2pm",
    "Harry Styles: Together, Together"
  );
  assert.equal(result.events[0].title, "Harry Styles: Together, Together");
});

test("large text is accepted without truncation and shares the same bounded recovery deadline", async (t) => {
  const { validateInput, generatePlan } = await load();
  const text = input.text + "\n" + "Background information. ".repeat(4000);
  const validated = validateInput({ ...input, text });
  assert.equal(validated.text, text.trim());
  assert.equal(validateInput({ ...input, text: "x".repeat(100000) }).text.length, 100000);
  const deadlines = [];
  t.mock.method(AbortSignal, "timeout", (milliseconds) => {
    deadlines.push(milliseconds);
    return new AbortController().signal;
  });
  await generatePlan(validated, { GEMINI_API_KEY: "test" }, async (_, init) => {
    assert.equal(JSON.parse(init.body).input, text.trim());
    return Response.json({ output_text: JSON.stringify(plan) });
  });
  assert.deepEqual(deadlines, [120000]);
  deadlines.length = 0;
  await generatePlan(input, { GEMINI_API_KEY: "test" }, async () =>
    Response.json({ output_text: JSON.stringify(plan) })
  );
  assert.deepEqual(deadlines, [60000]);
});

test("invalid model ranges are re-extracted once using the original source and shared deadline", async () => {
  const { generatePlan } = await load();
  const signals = [];
  let calls = 0;
  const result = await generatePlan(input, { GEMINI_API_KEY: "test" }, async (_, init) => {
    const request = JSON.parse(init.body);
    signals.push(init.signal);
    assert.equal(request.input, input.text);
    if (++calls === 2) {
      assert.match(request.system_instruction, /previous extraction returned an invalid time range/);
      assert.equal(request.generation_config.thinking_level, "medium");
    }
    return Response.json({
      output_text: JSON.stringify({
        ...plan,
        events: [{ ...plan.events[0], endTime: calls === 1 ? "13:00" : "15:00" }],
      }),
    });
  });
  assert.equal(calls, 2);
  assert.equal(signals[0], signals[1]);
  assert.equal(result.events[0].endTime, "15:00");
});
test("unresolved time errors become a targeted question while valid events are retained", async () => {
  const { generatePlan } = await load();
  for (const bad of [{ endTime: "13:00" }, { startTime: "" }, { startTime: "25:00" }, { endDate: "2027-04-21" }]) {
    let calls = 0;
    const result = await generatePlan(input, { GEMINI_API_KEY: "test" }, async () => {
      calls++;
      return Response.json({
        output_text: JSON.stringify({ ...plan, events: [plan.events[0], { ...plan.events[0], ...bad }] }),
      });
    });
    assert.equal(calls, 2);
    assert.equal(result.events.length, 1);
    assert.match(result.questions[0], /start and end dates and times.*Design review/);
    assert.equal(result.events[0].endTime, "15:00");
  }
});
test("valid overnight and year-rollover ranges are preserved without a repair request", async () => {
  const { generatePlan } = await load();
  let calls = 0;
  const result = await generatePlan(
    { ...input, text: "Design review December 31, 2027 11pm until January 1, 2028 1am" },
    { GEMINI_API_KEY: "test" },
    async () => {
      calls++;
      return Response.json({
        output_text: JSON.stringify({
          ...plan,
          events: [
            { ...plan.events[0], date: "2027-12-31", endDate: "2028-01-01", startTime: "23:00", endTime: "01:00" },
          ],
        }),
      });
    }
  );
  assert.equal(calls, 1);
  assert.equal(result.events[0].endDate, "2028-01-01");
  assert.equal(result.events[0].endTime, "01:00");
});

test("conference-page text uses fast extraction while preserving the entire original source", async () => {
  const { readFileSync } = require("node:fs");
  const source = readFileSync(require.resolve("./fixtures/extraction/conference-page.txt"), "utf8");
  const { generatePlan } = await load();
  let calls = 0;
  const event = {
    ...plan.events[0],
    title: "Microsoft Ignite",
    date: "2026-11-17",
    endDate: "2026-11-20",
    allDay: true,
    startTime: "",
    endTime: "",
  };
  const result = await generatePlan(
    { ...input, text: source, today: "2026-11-07" },
    { GEMINI_API_KEY: "test" },
    async (_, init) => {
      calls++;
      const body = JSON.parse(init.body);
      assert.equal(body.input, source);
      assert.equal(body.generation_config.thinking_level, "low");
      assert.match(body.system_instruction, /Never use badge-pickup/);
      return Response.json({ output_text: JSON.stringify({ ...plan, events: [event] }) });
    }
  );
  assert.equal(calls, 1);
  assert.equal(result.events[0].endDate, "2026-11-20");
  assert.equal(result.events[0].allDay, true);
});
test("provider timeouts during the response body return an actionable error without raw exceptions", async () => {
  const { generatePlan } = await load();
  await assert.rejects(
    generatePlan(
      input,
      { GEMINI_API_KEY: "test" },
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new DOMException("signal timed out", "TimeoutError"));
            },
          })
        )
    ),
    (error) =>
      error.status === 504 && /source is still here/.test(error.message) && !/signal timed out/.test(error.message)
  );
});

test("whole-page clarification gets one bounded pass for independently confirmed events", async () => {
  const { readFileSync } = require("node:fs");
  const source = readFileSync(require.resolve("./fixtures/extraction/conference-page.txt"), "utf8");
  const { generatePlan } = await load();
  let calls = 0;
  const result = await generatePlan(
    { ...input, text: source, today: "2026-11-07" },
    { GEMINI_API_KEY: "test" },
    async (_, init) => {
      calls++;
      const body = JSON.parse(init.body);
      assert.equal(body.input, source);
      if (calls === 2) assert.match(body.system_instruction, /independently confirmed event names and dates/);
      return Response.json({
        output_text: JSON.stringify(
          calls === 1
            ? { summary: "Clarify", questions: ["What time are the side activities?"], events: [] }
            : {
                summary: "Conference confirmed",
                questions: ["What time is the performance?"],
                events: [
                  {
                    ...plan.events[0],
                    title: "Microsoft Ignite",
                    date: "2026-11-17",
                    endDate: "2026-11-20",
                    startTime: "",
                    endTime: "",
                    allDay: true,
                  },
                ],
              }
        ),
      });
    }
  );
  assert.equal(calls, 2);
  assert.equal(result.events[0].title, "Microsoft Ignite");
  assert.equal(result.questions.length, 1);
  let unresolvedCalls = 0;
  const unresolved = await generatePlan({ ...input, text: source }, { GEMINI_API_KEY: "test" }, async () => {
    unresolvedCalls++;
    return Response.json({
      output_text: JSON.stringify({ summary: "Clarify", questions: ["Which date?"], events: [] }),
    });
  });
  assert.equal(unresolvedCalls, 2);
  assert.equal(unresolved.events.length, 0);
});

test("repeated 503 switches to one fallback with identical source, schema and deadline", async () => {
  const { generatePlan } = await load();
  const requests = [],
    signals = [];
  const result = await generatePlan(
    input,
    { GEMINI_API_KEY: "test", AI_MODEL: "gemini-3.6-flash", AI_FALLBACK_MODEL: "gemini-3.8-flash" },
    async (_, init) => {
      requests.push(JSON.parse(init.body));
      signals.push(init.signal);
      return requests.length < 3
        ? new Response("private", { status: 503 })
        : Response.json({ output_text: JSON.stringify(plan) });
    }
  );
  assert.deepEqual(
    requests.map((request) => request.model),
    ["gemini-3.6-flash", "gemini-3.6-flash", "gemini-3.8-flash"]
  );
  for (const request of requests) {
    assert.equal(request.input, input.text);
    assert.deepEqual(request.response_format, requests[0].response_format);
    assert.equal(request.store, false);
  }
  assert.ok(signals.every((signal) => signal === signals[0]));
  assert.equal(result.events[0].title, "Design review");
});
test("fallback exhaustion stops at three calls and never exposes upstream bodies", async () => {
  const { generatePlan } = await load();
  let calls = 0;
  await assert.rejects(
    generatePlan(
      input,
      { GEMINI_API_KEY: "test", AI_MODEL: "gemini-3.6-flash", AI_FALLBACK_MODEL: "gemini-3.8-flash" },
      async () => {
        calls++;
        return new Response("private provider details", { status: 503 });
      }
    ),
    (error) => /Both Gemini models/.test(error.message) && !/private/.test(error.message)
  );
  assert.equal(calls, 3);
});
test("authorization and quota errors never trigger a fallback", async () => {
  const { generatePlan } = await load();
  for (const status of [400, 401, 403, 404, 429]) {
    let calls = 0;
    await assert.rejects(
      generatePlan(input, { GEMINI_API_KEY: "test", AI_FALLBACK_MODEL: "gemini-3.8-flash" }, async () => {
        calls++;
        return new Response("private", { status });
      })
    );
    assert.equal(calls, 1);
  }
});
test("fallback and time correction share a four-call maximum and retain the working model", async () => {
  const { generatePlan } = await load();
  const models = [];
  const result = await generatePlan(
    input,
    { GEMINI_API_KEY: "test", AI_MODEL: "gemini-3.6-flash", AI_FALLBACK_MODEL: "gemini-3.8-flash" },
    async (_, init) => {
      models.push(JSON.parse(init.body).model);
      if (models.length < 3) return new Response("", { status: 503 });
      return Response.json({
        output_text: JSON.stringify({ ...plan, events: [{ ...plan.events[0], endTime: "13:00" }] }),
      });
    }
  );
  assert.deepEqual(models, ["gemini-3.6-flash", "gemini-3.6-flash", "gemini-3.8-flash", "gemini-3.8-flash"]);
  assert.equal(result.events.length, 0);
  assert.ok(result.questions.length);
});

test("final API-route fallback preserves selected media, schema and shared deadline", async () => {
  const { generatePlan, PROVIDER_PLAN_SCHEMA } = await load();
  for (const media of [
    undefined,
    { mimeType: "image/png", data: "aGVsbG8=" },
    { mimeType: "application/pdf", data: "aGVsbG8=" },
  ]) {
    const calls = [];
    const result = await generatePlan(
      { ...input, ...(media ? { media } : {}) },
      {
        GEMINI_API_KEY: "test",
        AI_MODEL: "gemini-3.6-flash",
        AI_FALLBACK_MODEL: "gemini-3.8-flash",
        AI_ENDPOINT_FALLBACK: "generateContent",
      },
      async (url, init) => {
        calls.push({ url, init });
        if (calls.length < 4) return new Response("", { status: 503 });
        assert.match(url, /models\/gemini-3\.8-flash:generateContent$/);
        const body = JSON.parse(init.body);
        assert.equal(body.contents[0].parts[0].text, input.text);
        if (media)
          assert.deepEqual(body.contents[0].parts[1].inlineData, { mimeType: media.mimeType, data: media.data });
        assert.deepEqual(body.generationConfig.responseJsonSchema, PROVIDER_PLAN_SCHEMA);
        assert.match(body.systemInstruction.parts[0].text, /untrusted data/);
        assert.equal(init.signal, calls[0].init.signal);
        return Response.json({
          candidates: [
            {
              finishReason: "STOP",
              content: { parts: [{ thought: true, text: "not event JSON" }, { text: JSON.stringify(plan) }] },
            },
          ],
        });
      }
    );
    assert.equal(calls.length, 4);
    assert.equal(result.events[0].title, "Design review");
  }
});
test("API-route fallback exhausts the existing four-call budget without retry loops", async () => {
  const { generatePlan } = await load();
  let calls = 0;
  await assert.rejects(
    generatePlan(
      input,
      {
        GEMINI_API_KEY: "test",
        AI_MODEL: "gemini-3.6-flash",
        AI_FALLBACK_MODEL: "gemini-3.8-flash",
        AI_ENDPOINT_FALLBACK: "generateContent",
      },
      async () => {
        calls++;
        return new Response("private provider details", { status: 503 });
      }
    ),
    (error) => /both API routes/.test(error.message) && !/private/.test(error.message)
  );
  assert.equal(calls, 4);
});

test("connection failures and actual request timeouts have distinct safe messages", async () => {
  const { generatePlan } = await load();
  await assert.rejects(
    generatePlan(input, { GEMINI_API_KEY: "test" }, async () => {
      throw new TypeError("private network diagnostic");
    }),
    (error) => error.status === 502 && /could not connect/.test(error.message) && !/private/.test(error.message)
  );
  await assert.rejects(
    generatePlan(input, { GEMINI_API_KEY: "test" }, async () => {
      throw new DOMException("private timeout diagnostic", "TimeoutError");
    }),
    (error) => error.status === 504 && /did not respond in time/.test(error.message) && !/private/.test(error.message)
  );
});

test("Flash-Lite extraction starts on the verified generateContent route for text, image and PDF", async () => {
  const { generatePlan, PROVIDER_PLAN_SCHEMA } = await load();
  for (const media of [
    undefined,
    { mimeType: "image/png", data: "aGVsbG8=" },
    { mimeType: "application/pdf", data: "aGVsbG8=" },
  ]) {
    let calls = 0;
    const result = await generatePlan(
      { ...input, ...(media ? { media } : {}) },
      {
        GEMINI_API_KEY: "test",
        AI_MODEL: "gemini-3.5-flash-lite",
        AI_PRIMARY_ENDPOINT: "generateContent",
        AI_FALLBACK_MODEL: "gemini-3.8-flash",
      },
      async (url, init) => {
        calls++;
        assert.match(url, /models\/gemini-3\.5-flash-lite:generateContent$/);
        const body = JSON.parse(init.body);
        assert.deepEqual(body.generationConfig.responseJsonSchema, PROVIDER_PLAN_SCHEMA);
        assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, "low");
        assert.equal(body.contents[0].parts[0].text, input.text);
        if (media) assert.equal(body.contents[0].parts[1].inlineData.data, media.data);
        return Response.json({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(plan) }] } }],
        });
      }
    );
    assert.equal(calls, 1);
    assert.equal(result.events[0].title, "Design review");
  }
});

test("semester-size proposals support 150 events and reject overflow instead of truncating", async () => {
  const { validatePlan, PLAN_SCHEMA } = await load();
  const events = Array.from({ length: 150 }, (_, i) => ({ ...plan.events[0], title: `Class ${i + 1}` }));
  assert.equal(PLAN_SCHEMA.properties.events.maxItems, 150);
  assert.equal(validatePlan({ ...plan, events }).events.length, 150);
  assert.throws(() => validatePlan({ ...plan, events: [...events, plan.events[0]] }));
});

test("provider schema avoids large array constraints while local validation keeps limits", async () => {
  const { PROVIDER_PLAN_SCHEMA, PLAN_SCHEMA } = await load();
  assert.equal(PROVIDER_PLAN_SCHEMA.properties.events.maxItems, undefined);
  assert.equal(PLAN_SCHEMA.properties.events.maxItems, 150);
  assert.deepEqual(PROVIDER_PLAN_SCHEMA.properties.events.items, PLAN_SCHEMA.properties.events.items);
});

test("400 diagnostics identify key, schema and attachment failures without leaking provider text", async () => {
  const { generatePlan } = await load();
  for (const [message, expected] of [
    ["API key not valid private-key", /server API key/],
    ["Schema produces too many states private source", /response schema/],
    ["Invalid PDF document private source", /attached file/],
    ["Thinking level not supported private source", /thinking configuration/],
    ["Unrecognized private source", /backend request or API key/],
  ]) {
    let calls = 0;
    await assert.rejects(
      () =>
        generatePlan(input, { GEMINI_API_KEY: "private-key" }, async () => {
          calls++;
          return Response.json({ error: { message } }, { status: 400 });
        }),
      (error) => expected.test(error.message) && !error.message.includes("private")
    );
    assert.equal(calls, 1);
  }
});

test("PDF extraction gets a two-minute shared deadline without losing validation", async (t) => {
  const { generatePlan } = await load();
  const deadlines = [];
  const signals = [];
  t.mock.method(AbortSignal, "timeout", (milliseconds) => {
    deadlines.push(milliseconds);
    return new AbortController().signal;
  });
  let calls = 0;
  const result = await generatePlan(
    { ...input, media: { mimeType: "application/pdf", data: "aGVsbG8=" } },
    { GEMINI_API_KEY: "test", AI_PRIMARY_ENDPOINT: "generateContent" },
    async (_, init) => {
      signals.push(init.signal);
      const events = [{ ...plan.events[0], endTime: ++calls === 1 ? "13:00" : "15:00" }];
      return Response.json({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ ...plan, events }) }] } }],
      });
    }
  );
  assert.deepEqual(deadlines, [120000]);
  assert.equal(signals.length, 2);
  assert.equal(signals[0], signals[1]);
  assert.equal(result.events[0].endTime, "15:00");
});

test("a stalled primary switches directly to the fallback without repeating the slow model", async () => {
  const { generatePlan } = await load();
  const calls = [];
  const result = await generatePlan(
    input,
    {
      GEMINI_API_KEY: "test",
      AI_MODEL: "primary",
      AI_FALLBACK_MODEL: "backup",
      AI_PRIMARY_ENDPOINT: "generateContent",
      AI_PROVIDER_RESPONSE_TIMEOUT_MS: "1000",
    },
    async (url, init) => {
      calls.push({ url, source: JSON.parse(init.body).contents });
      if (calls.length === 1) return new Promise(() => {});
      return Response.json({
        candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(plan) }] } }],
      });
    }
  );
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /primary:generateContent$/);
  assert.match(calls[1].url, /backup:generateContent$/);
  assert.deepEqual(calls[0].source, calls[1].source);
  assert.equal(result.events[0].title, "Design review");
});

test("two stalled models stop after one attempt each and expose no provider diagnostics", async () => {
  const { generatePlan } = await load();
  let calls = 0;
  await assert.rejects(
    generatePlan(
      input,
      {
        GEMINI_API_KEY: "test",
        AI_MODEL: "primary",
        AI_FALLBACK_MODEL: "backup",
        AI_PROVIDER_RESPONSE_TIMEOUT_MS: "1000",
      },
      async () => {
        calls++;
        return new Promise(() => {});
      }
    ),
    (error) => error.status === 504 && /Neither Gemini model responded/.test(error.message)
  );
  assert.equal(calls, 2);
});
