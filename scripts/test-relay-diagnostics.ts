import assert from "node:assert/strict";
import test from "node:test";
import type { Env } from "../worker/types.ts";
import { PARAM_MODEL_UNAVAILABLE, IMAGE_PARAM_FROM_IMAGE_UNAVAILABLE, generateParamSkin, persistRelayDiagnostics, relayDiagnosticsFromError, RELAY_ENDPOINT_FORM, classifyRelayErrorBody, sanitizeRelayErrorText } from "../worker/generate-params.ts";
import { runLiveGenerateFollowThrough } from "../worker/generate-follow-through.ts";
import { userFacingGenerateError } from "../worker/generate-live.ts";

const JOB = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SUBJECT = "subject-relay-diag-fixture";

function makeEnv() {
  const jobs = new Map<string, Record<string, unknown>>();
  function exec(sql: string, bind: unknown[]) {
    const first = async () => (sql.includes("SELECT * FROM jobs WHERE job_id") ? jobs.get(String(bind[0])) ?? null : null);
    const run = async () => {
      if (/UPDATE jobs[\s\S]*SET job_status = 'succeeded'/.test(sql)) {
        const id = String(bind[4]);
        const row = jobs.get(id);
        if (!row || row.job_status !== "running") return { meta: { changes: 0 } };
        jobs.set(id, {
          ...row,
          job_status: "succeeded",
          entitlement_charged: bind[0],
          output_asset_key: bind[1],
          conversion_method: bind[2],
          updated_at: bind[3],
        });
        return { meta: { changes: 1 } };
      }
      if (/UPDATE jobs[\s\S]*SET job_status = 'failed'/.test(sql)) {
        const id = String(bind[2]);
        const row = jobs.get(id);
        if (!row) return { meta: { changes: 0 } };
        jobs.set(id, {
          ...row,
          job_status: "failed",
          error_code: "job_failed",
          error_message: bind[0],
          updated_at: bind[1],
        });
        return { meta: { changes: 1 } };
      }
      if (/UPDATE jobs[\s\S]*SET relay_http_status/.test(sql) || /UPDATE jobs SET model = \?/.test(sql)) {
        const isModelOnly = /UPDATE jobs SET model = \?/.test(sql);
        const id = String(isModelOnly ? bind[1] : bind[bind.length - 1]);
        const row = jobs.get(id);
        if (!row) return { meta: { changes: 0 } };
        if (isModelOnly) {
          jobs.set(id, { ...row, model: bind[0] });
        } else {
          jobs.set(id, {
            ...row,
            relay_http_status: bind[0],
            relay_model: bind[1],
            relay_endpoint: bind[2],
            relay_outcome: bind[3],
            relay_error_type: bind[4] ?? null,
            relay_error_code: bind[5] ?? null,
            relay_error_summary: bind[6] ?? null,
          });
        }
        return { meta: { changes: 1 } };
      }
      if (/UPDATE entitlements|INSERT INTO ip_quota|INSERT INTO rate_events/.test(sql)) {
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    };
    return { first, run, all: async () => ({ results: [] }) };
  }
  const bucket = {
    async put() {
      return;
    },
  };
  const env = {
    OPENAI_API_KEY: "test-openai-key",
    IMAGE_BASE_URL: "https://zapi.deuo.top/v1",
    IMAGE_PARAM_MODEL: "gpt-6.1-sol",
    DEEPSEEK_API_KEY: "test-deepseek-key",
    DEEPSEEK_BASE_URL: "https://api.deepseek.com",
    DEEPSEEK_MODEL: "deepseek-chat",
    DEEPSEEK_VISION_MODEL: "deepseek-flash",
    BUCKET: bucket as unknown as Env["BUCKET"],
    DB: {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return exec(sql, args);
          },
        };
      },
    },
  } as unknown as Env;
  return { env, jobs };
}

function runningJob() {
  return {
    job_id: JOB,
    subject_id: SUBJECT,
    job_type: "generate",
    job_status: "running",
    source: "text",
    model: "classic",
    entitlement_charged: 0,
    created_at: "2026-12-02T09:00:00.000Z",
    updated_at: "2026-12-02T09:00:00.000Z",
  };
}

test("persistRelayDiagnostics writes status, model, and endpoint form only", async () => {
  const { env, jobs } = makeEnv();
  jobs.set(JOB, runningJob());
  await persistRelayDiagnostics(env, JOB, {
    http_status: 404,
    model: "deepseek-chat",
    endpoint: RELAY_ENDPOINT_FORM,
    outcome: "http_error",
  });
  const row = jobs.get(JOB)!;
  assert.equal(row.relay_http_status, 404);
  assert.equal(row.relay_model, "deepseek-chat");
  assert.equal(row.relay_endpoint, "POST /chat/completions");
  assert.equal(row.relay_outcome, "http_error");
  assert.equal("authorization" in row, false);
  assert.equal(JSON.stringify(row).includes("test-openai-key"), false);
  assert.equal(JSON.stringify(row).includes("test-deepseek-key"), false);
});

test("public error message stays guest-safe when a relay error is classified", () => {
  const err = relayDiagnosticsFromError(
    Object.assign(new Error(PARAM_MODEL_UNAVAILABLE), {
      name: "ParamRelayError",
      status: 401,
      model: "deepseek-chat",
      endpoint: "POST /chat/completions",
      outcome: "http_error",
    }),
  );
  // Use a real ParamRelayError via generate path below; this documents the public sentence.
  assert.equal(PARAM_MODEL_UNAVAILABLE, "The bound text model could not design this skin. Presets and random still work.");
  void err;
});

test("sanitizeRelayErrorText strips secrets and caps length", () => {
  assert.equal(sanitizeRelayErrorText("Bearer sk-abcdefghijklmnopqrstuvwxyz 401"), "[omitted] 401");
  assert.equal(sanitizeRelayErrorText("user@example.com failed"), "[omitted] failed");
  const long = "x".repeat(500);
  assert.equal((sanitizeRelayErrorText(long) || "").length, 180);
  assert.equal(sanitizeRelayErrorText("请求被拒绝"), "请求被拒绝");
});

test("classifyRelayErrorBody reads type and message without keeping the raw body", () => {
  const classified = classifyRelayErrorBody(
    JSON.stringify({ error: { type: "invalid_request_error", message: "请求被拒绝" } }),
    400,
  );
  assert.equal(classified.error_type, "invalid_request_error");
  assert.equal(classified.error_code, null);
  assert.equal(classified.error_summary, "请求被拒绝");
  assert.equal(classified.mentions_actor_header, false);
  assert.equal(classified.mentions_model_unavailable, false);
  const actorish = classifyRelayErrorBody(
    JSON.stringify({ error: { type: "invalid_request_error", message: "missing x-openai-actor-authorization" } }),
    400,
  );
  assert.equal(actorish.mentions_actor_header, true);
});


async function withFetch(fn: typeof fetch, run: () => Promise<void>) {
  const original = globalThis.fetch;
  globalThis.fetch = fn;
  try {
    await run();
  } finally {
    globalThis.fetch = original;
  }
}

test("text-gen posts Chat Completions to DeepSeek without an actor header or zapi", async () => {
  assert.equal(RELAY_ENDPOINT_FORM, "POST /chat/completions");
  const { env, jobs } = makeEnv();
  jobs.set(JOB, runningJob());
  let seen = false;
  await withFetch(async (input, init) => {
    const headers = new Headers((init as RequestInit).headers);
    const body = JSON.parse(String((init as RequestInit).body));
    seen = true;
    assert.equal(String(input), "https://api.deepseek.com/chat/completions");
    assert.equal(headers.get("x-openai-actor-authorization"), null);
    assert.equal(headers.get("authorization"), "Bearer test-deepseek-key");
    assert.equal(body.model, "deepseek-chat");
    assert.equal(Array.isArray(body.messages), true);
    assert.equal(body.messages[0].role, "user");
    assert.equal(typeof body.messages[0].content, "string");
    assert.equal("input" in body, false);
    assert.equal("store" in body, false);
    assert.doesNotMatch(String(input), /zapi\.deuo\.top|\/responses|api\.openai\.com/);
    const headerNames = [...headers.keys()].map((k) => k.toLowerCase()).sort();
    assert.deepEqual(headerNames, ["authorization", "content-type"]);
    return new Response(JSON.stringify({ error: { type: "invalid_request_error", message: "请求被拒绝" } }), { status: 400 });
  }, async () => {
    try {
      await generateParamSkin(env, { source: "text", prompt: "a red hat", model: "classic", jobId: JOB });
      assert.fail("expected ParamRelayError");
    } catch (err) {
      assert.equal(err instanceof Error && err.message === PARAM_MODEL_UNAVAILABLE, true);
    }
  });
  assert.equal(seen, true);
});

test("follow-through persists HTTP 502 on the job row without changing the public error", async () => {
  const { env, jobs } = makeEnv();
  jobs.set(JOB, runningJob());
  await withFetch(async () => new Response(JSON.stringify({ error: { message: "Bad gateway" } }), { status: 502 }), async () => {
    const result = await runLiveGenerateFollowThrough(env, {
      jobId: JOB,
      subjectId: SUBJECT,
      ipHash: "ip-hash-diag",
      chargeQuota: false,
      periodStart: "2026-12-01T00:00:00.000Z",
      input: { source: "text", prompt: "a red apple", model: "classic", jobId: JOB, subjectId: SUBJECT },
    });
    assert.equal(result.action, "failed");
    assert.equal(result.message, PARAM_MODEL_UNAVAILABLE);
  });
  const row = jobs.get(JOB)!;
  assert.equal(row.job_status, "failed");
  assert.equal(row.error_message, PARAM_MODEL_UNAVAILABLE);
  assert.equal(row.relay_http_status, 502);
  assert.equal(row.relay_model, "deepseek-chat");
  assert.equal(row.relay_endpoint, "POST /chat/completions");
  assert.equal(row.relay_outcome, "http_error");
  assert.equal(row.relay_error_summary, "Bad gateway");
  assert.equal(row.error_message, PARAM_MODEL_UNAVAILABLE);
  assert.equal(JSON.stringify(row).includes("Authorization"), false);
});

test("follow-through persists HTTP 401 and 404 as http_error with the same public sentence", async () => {
  for (const status of [401, 404, 400]) {
    const { env, jobs } = makeEnv();
    jobs.set(JOB, runningJob());
    await withFetch(async () => new Response(JSON.stringify({ error: { message: "ignored" } }), { status }), async () => {
      const result = await runLiveGenerateFollowThrough(env, {
        jobId: JOB,
        subjectId: SUBJECT,
        ipHash: "ip-hash-diag",
        chargeQuota: false,
        periodStart: "2026-12-01T00:00:00.000Z",
        input: { source: "text", prompt: "a red apple", model: "classic", jobId: JOB },
      });
      assert.equal(result.message, PARAM_MODEL_UNAVAILABLE);
    });
    const row = jobs.get(JOB)!;
    assert.equal(row.relay_http_status, status, String(status));
    assert.equal(row.relay_outcome, "http_error");
    assert.equal(row.relay_model, "deepseek-chat");
    assert.equal(row.relay_endpoint, "POST /chat/completions");
    assert.equal(row.error_message, PARAM_MODEL_UNAVAILABLE);
  }
});

test("follow-through persists sanitized invalid_request_error class without the raw body", async () => {
  const { env, jobs } = makeEnv();
  jobs.set(JOB, runningJob());
  const raw = JSON.stringify({
    error: { type: "invalid_request_error", message: "请求被拒绝", unused: "Bearer sk-abcdefghijklmnopqrstuvwxyz" },
  });
  await withFetch(async () => new Response(raw, { status: 400 }), async () => {
    const result = await runLiveGenerateFollowThrough(env, {
      jobId: JOB,
      subjectId: SUBJECT,
      ipHash: "ip-hash-diag",
      chargeQuota: false,
      periodStart: "2026-12-01T00:00:00.000Z",
      input: { source: "text", prompt: "a red apple", model: "classic", jobId: JOB },
    });
    assert.equal(result.message, PARAM_MODEL_UNAVAILABLE);
  });
  const row = jobs.get(JOB)!;
  assert.equal(row.relay_http_status, 400);
  assert.equal(row.relay_outcome, "http_error");
  assert.equal(row.relay_error_type, "invalid_request_error");
  assert.equal(row.relay_error_code, null);
  assert.equal(row.relay_error_summary, "请求被拒绝");
  assert.equal(row.error_message, PARAM_MODEL_UNAVAILABLE);
  const dumped = JSON.stringify(row);
  assert.equal(dumped.includes("Bearer"), false);
  assert.equal(dumped.includes("sk-abcdefghijklmnopqrstuvwxyz"), false);
});

test("a 200 with no output text is stored as empty, not as a secret body", async () => {
  const { env, jobs } = makeEnv();
  jobs.set(JOB, runningJob());
  await withFetch(async () => new Response(JSON.stringify({ choices: [{ message: { content: "   " } }] }), { status: 200 }), async () => {
    await runLiveGenerateFollowThrough(env, {
      jobId: JOB,
      subjectId: SUBJECT,
      ipHash: "ip-hash-diag",
      chargeQuota: false,
      periodStart: "2026-12-01T00:00:00.000Z",
      input: { source: "text", prompt: "a red apple", model: "classic", jobId: JOB },
    });
  });
  const row = jobs.get(JOB)!;
  assert.equal(row.relay_http_status, 200);
  assert.equal(row.relay_outcome, "empty");
  assert.equal(row.error_message, PARAM_MODEL_UNAVAILABLE);
});

test("a 200 with non-JSON prose is stored as unparseable", async () => {
  const { env, jobs } = makeEnv();
  jobs.set(JOB, runningJob());
  await withFetch(async () => new Response("not-json sorry", { status: 200 }), async () => {
    await runLiveGenerateFollowThrough(env, {
      jobId: JOB,
      subjectId: SUBJECT,
      ipHash: "ip-hash-diag",
      chargeQuota: false,
      periodStart: "2026-12-01T00:00:00.000Z",
      input: { source: "text", prompt: "a red apple", model: "classic", jobId: JOB },
    });
  });
  const row = jobs.get(JOB)!;
  assert.equal(row.relay_http_status, 200);
  assert.equal(row.relay_outcome, "unparseable");
});

test("an aborted Chat Completions call is stored as timeout with a null HTTP status", async () => {
  const { env, jobs } = makeEnv();
  jobs.set(JOB, runningJob());
  await withFetch(async () => {
    const err = new Error("The operation was aborted");
    err.name = "AbortError";
    throw err;
  }, async () => {
    await runLiveGenerateFollowThrough(env, {
      jobId: JOB,
      subjectId: SUBJECT,
      ipHash: "ip-hash-diag",
      chargeQuota: false,
      periodStart: "2026-12-01T00:00:00.000Z",
      input: { source: "text", prompt: "a red apple", model: "classic", jobId: JOB },
    });
  });
  const row = jobs.get(JOB)!;
  assert.equal(row.relay_http_status, null);
  assert.equal(row.relay_outcome, "timeout");
  assert.equal(row.relay_model, "deepseek-chat");
  assert.equal(row.relay_endpoint, "POST /chat/completions");
  assert.equal(row.error_message, PARAM_MODEL_UNAVAILABLE);
});

test("a successful Chat Completions JSON persists outcome ok and status 200", async () => {
  const { env, jobs } = makeEnv();
  jobs.set(JOB, runningJob());
  const objects: string[] = [];
  (env.BUCKET as { put: (key: string) => Promise<void> }).put = async (key: string) => {
    objects.push(key);
  };
  await withFetch(async () => {
    return new Response(
      JSON.stringify({
        model: "deepseek-chat",
        choices: [{
          message: {
            content: JSON.stringify({
              slim: false,
              skin: "#c98f66",
              top: { style: "jacket", color: "#7a4a2a", accent: "#e8dcc0" },
              bottom: { style: "jeans", color: "#3a4a63" },
              shoes: { style: "boot", color: "#3a2a1e" },
            }),
          },
        }],
      }),
      { status: 200 },
    );
  }, async () => {
    const result = await runLiveGenerateFollowThrough(env, {
      jobId: JOB,
      subjectId: SUBJECT,
      ipHash: "ip-hash-diag",
      chargeQuota: false,
      periodStart: "2026-12-01T00:00:00.000Z",
      input: { source: "text", prompt: "a red apple", model: "classic", jobId: JOB },
    }, {
      outputGate: {
        moderate: async () => ({
          verdict: "allow" as const,
          reason: "allowed",
          model: "test-moderation",
          checkedAt: "2026-12-09T02:00:00.000Z",
        }),
      },
    });
    assert.equal(result.action, "succeeded");
    assert.equal(result.method, "param");
  });
  const row = jobs.get(JOB)!;
  assert.equal(row.job_status, "succeeded");
  assert.equal(row.relay_http_status, 200);
  assert.equal(row.relay_outcome, "ok");
  assert.equal(row.relay_model, "deepseek-chat");
  assert.equal(row.relay_endpoint, "POST /chat/completions");
  assert.equal(row.error_message, undefined);
});

test("generateParamSkin 404 throws a classified error without leaking the key", async () => {
  const { env } = makeEnv();
  await withFetch(async (input) => {
    assert.equal(String(input), "https://api.deepseek.com/chat/completions");
    return new Response("{}", { status: 404 });
  }, async () => {
    await assert.rejects(
      generateParamSkin(env, { source: "text", prompt: "a red apple", model: "classic" }),
      (err: unknown) => {
        assert.equal(userFacingGenerateError(err), PARAM_MODEL_UNAVAILABLE);
        const diag = relayDiagnosticsFromError(err);
        assert.equal(diag?.http_status, 404);
        assert.equal(diag?.outcome, "http_error");
        assert.equal(diag?.endpoint, "POST /chat/completions");
        assert.equal(JSON.stringify(err).includes("test-deepseek-key"), false);
        assert.equal(JSON.stringify(err).includes("test-openai-key"), false);
        return true;
      },
    );
  });
});


function tinyPng(): Uint8Array {
  // 1x1 opaque red PNG
  return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00, 0x03, 0x01, 0x01, 0x00, 0xc9, 0xfe, 0x92, 0xef, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
}


test("image-to-params posts DeepSeek vision Chat Completions without zapi or /responses", async () => {
  const { env, jobs } = makeEnv();
  jobs.set(JOB, { ...runningJob(), source: "image" });
  let seen = false;
  await withFetch(async (input, init) => {
    const headers = new Headers((init as RequestInit).headers);
    const body = JSON.parse(String((init as RequestInit).body));
    seen = true;
    assert.equal(String(input), "https://api.deepseek.com/chat/completions");
    assert.equal(headers.get("x-openai-actor-authorization"), null);
    assert.equal(headers.get("authorization"), "Bearer test-deepseek-key");
    assert.equal(body.model, "deepseek-flash");
    assert.equal(Array.isArray(body.messages), true);
    assert.equal(body.messages[0].role, "user");
    assert.equal(Array.isArray(body.messages[0].content), true);
    const parts = body.messages[0].content;
    assert.equal(parts[0].type, "text");
    assert.match(parts[0].text, /JSON object/);
    assert.equal(parts[1].type, "image_url");
    assert.match(parts[1].image_url.url, /^data:image\/png;base64,/);
    assert.equal("input" in body, false);
    assert.equal("store" in body, false);
    assert.doesNotMatch(String(input), /zapi\.deuo\.top|\/responses|api\.openai\.com/);
    const headerNames = [...headers.keys()].map((k) => k.toLowerCase()).sort();
    assert.deepEqual(headerNames, ["authorization", "content-type"]);
    return new Response(
      JSON.stringify({
        model: "deepseek-flash",
        choices: [{
          message: {
            content: JSON.stringify({
              slim: true,
              skin: "#f1c7a5",
              hair: { style: "long", color: "#2a1a10" },
              top: { style: "hoodie", color: "#3f7fd0", accent: "#ffffff" },
              bottom: { style: "jeans", color: "#34425e" },
              shoes: { style: "sneaker", color: "#2e2e36" },
            }),
          },
        }],
      }),
      { status: 200 },
    );
  }, async () => {
    const live = await generateParamSkin(env, {
      source: "image",
      prompt: "blue hoodie",
      model: "slim",
      jobId: JOB,
      upload: tinyPng(),
    });
    assert.equal(live.method, "param");
    assert.equal(live.model_id, "deepseek-flash");
    assert.equal(live.relay?.endpoint, RELAY_ENDPOINT_FORM);
    assert.equal(live.skin_model, "slim");
    assert.equal(live.png.byteLength > 100, true);
  });
  assert.equal(seen, true);
});

test("image-to-params 400 surfaces IMAGE_PARAM_FROM_IMAGE_UNAVAILABLE without leaking keys", async () => {
  const { env } = makeEnv();
  await withFetch(async (input) => {
    assert.equal(String(input), "https://api.deepseek.com/chat/completions");
    return new Response(JSON.stringify({ error: { message: "nope", type: "invalid_request_error" } }), { status: 400 });
  }, async () => {
    await assert.rejects(
      generateParamSkin(env, { source: "image", prompt: "", model: "classic", upload: tinyPng() }),
      (err: unknown) => {
        assert.equal(userFacingGenerateError(err), IMAGE_PARAM_FROM_IMAGE_UNAVAILABLE);
        const diag = relayDiagnosticsFromError(err);
        assert.equal(diag?.http_status, 400);
        assert.equal(diag?.outcome, "http_error");
        assert.equal(diag?.endpoint, "POST /chat/completions");
        assert.equal(diag?.model, "deepseek-flash");
        assert.equal(JSON.stringify(err).includes("test-deepseek-key"), false);
        assert.equal(JSON.stringify(err).includes("test-openai-key"), false);
        return true;
      },
    );
  });
});

test("image-to-params without DEEPSEEK_API_KEY is model_unavailable even if OPENAI_API_KEY is set", async () => {
  const { env } = makeEnv();
  (env as { DEEPSEEK_API_KEY?: string }).DEEPSEEK_API_KEY = "";
  await assert.rejects(
    generateParamSkin(env, { source: "image", prompt: "", model: "classic", upload: tinyPng() }),
    (err: unknown) => {
      assert.equal(err instanceof Error && err.message === "model_unavailable", true);
      return true;
    },
  );
});

test("stalled response body after HTTP 200 headers aborts cleanly as timeout", async () => {
  const { env } = makeEnv();
  const started = Date.now();
  await withFetch(async () => {
    // Return a 200 response whose body stream never resolves (simulates hung server after headers).
    return {
      ok: true,
      status: 200,
      text: () => new Promise<string>(() => {}),
    } as unknown as Response;
  }, async () => {
    await assert.rejects(
      generateParamSkin(env, {
        source: "image",
        prompt: "",
        model: "classic",
        upload: tinyPng(),
        timeoutMs: 40,
      }),
      (err: unknown) => {
        const diag = relayDiagnosticsFromError(err);
        assert.equal(diag?.outcome, "timeout");
        assert.equal(diag?.http_status, null);
        return true;
      },
    );
  });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 1000, `expected quick timeout abort, took ${elapsed}ms`);
});

test("follow-through reports ordered real server progress stages", async () => {
  const { env, jobs } = makeEnv();
  jobs.set(JOB, runningJob());
  const seenStages: string[] = [];
  await withFetch(async () => {
    return new Response(
      JSON.stringify({
        model: "deepseek-chat",
        choices: [{
          message: {
            content: JSON.stringify({
              slim: false,
              skin: "#c98f66",
              top: { style: "jacket", color: "#7a4a2a", accent: "#e8dcc0" },
              bottom: { style: "jeans", color: "#3a4a63" },
              shoes: { style: "boot", color: "#3a2a1e" },
            }),
          },
        }],
      }),
      { status: 200 },
    );
  }, async () => {
    const result = await runLiveGenerateFollowThrough(env, {
      jobId: JOB,
      subjectId: SUBJECT,
      ipHash: "ip-hash-diag",
      chargeQuota: false,
      periodStart: "2026-12-01T00:00:00.000Z",
      input: {
        source: "text",
        prompt: "adventurer",
        model: "classic",
        jobId: JOB,
        onProgress: (stage) => {
          seenStages.push(stage);
        },
      },
    }, {
      outputGate: {
        moderate: async () => ({
          verdict: "allow" as const,
          reason: "allowed",
          model: "test-moderation",
          checkedAt: "2026-12-09T02:00:00.000Z",
        }),
      },
    });
    assert.equal(result.action, "succeeded");
  });
  assert.deepEqual(seenStages, ["analyzing", "rendering"]);
});

test("image-to-params sends reasoning_effort low and retries once if rejected with HTTP 400", async () => {
  const { env } = makeEnv();
  const seenEfforts: Array<unknown> = [];
  await withFetch(async (_input, init) => {
    const body = JSON.parse(String((init as RequestInit).body));
    seenEfforts.push(body.reasoning_effort);
    if (seenEfforts.length === 1) {
      return new Response(
        JSON.stringify({ error: { message: "Unknown parameter: reasoning_effort", type: "invalid_request_error" } }),
        { status: 400 },
      );
    }
    return new Response(
      JSON.stringify({
        model: "deepseek-flash",
        choices: [{
          message: {
            content: JSON.stringify({
              slim: true,
              skin: "#f1c7a5",
              hair: { style: "long", color: "#2a1a10" },
              top: { style: "hoodie", color: "#3f7fd0", accent: "#ffffff" },
              bottom: { style: "jeans", color: "#34425e" },
              shoes: { style: "sneaker", color: "#2e2e36" },
            }),
          },
        }],
      }),
      { status: 200 },
    );
  }, async () => {
    const live = await generateParamSkin(env, {
      source: "image",
      prompt: "",
      model: "slim",
      upload: tinyPng(),
    });
    assert.equal(live.method, "param");
  });
  assert.deepEqual(seenEfforts, ["low", undefined]);
});

test("image-to-params retries once without reasoning_effort when deepseek-flash returns fast HTTP 200 empty", async () => {
  const { env } = makeEnv();
  const seenEfforts: Array<unknown> = [];
  await withFetch(async (_input, init) => {
    const body = JSON.parse(String((init as RequestInit).body));
    seenEfforts.push(body.reasoning_effort);
    if (seenEfforts.length === 1) {
      return new Response(
        JSON.stringify({ model: "deepseek-flash", choices: [{ message: { content: "" } }] }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        model: "deepseek-flash",
        choices: [{
          message: {
            content: JSON.stringify({
              slim: true,
              skin: "#f1c7a5",
              hair: { style: "bob", color: "#eef4ff" },
              top: { style: "jacket", color: "#1c3c94", accent: "#eef4ff" },
              bottom: { style: "hotpants", color: "#111834", accent: "#111834" },
              shoes: { style: "loafer", color: "#1a2248" },
            }),
          },
        }],
      }),
      { status: 200 },
    );
  }, async () => {
    const live = await generateParamSkin(env, {
      source: "image",
      prompt: "",
      model: "slim",
      upload: tinyPng(),
    });
    assert.equal(live.method, "param");
  });
  assert.deepEqual(seenEfforts, ["low", undefined]);
});
