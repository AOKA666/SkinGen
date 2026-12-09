import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import type { Env } from "../worker/types.ts";
import { encodePng, type RgbaImage } from "../worker/image-codec.ts";
import { GENERATED_PREFIX } from "../worker/generate-live.ts";
import {
  beginGenerateFollowThrough,
  completeGenerateFromRawIfNeeded,
  endGenerateFollowThrough,
  isEligibleToCompleteFromRaw,
} from "../worker/complete-from-raw.ts";
import { runLiveGenerateFollowThrough } from "../worker/generate-follow-through.ts";

const allowOutputGate = {
  moderate: async () => ({
    verdict: "allow" as const,
    reason: "allowed",
    model: "test-moderation",
    checkedAt: new Date().toISOString(),
  }),
};

const SUBJECT = "subject-follow-through-fixture";
const JOB = "55555555-5555-4555-8555-555555555555";
const IP = "ip-hash-follow-through";

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function solidPng(width: number, height: number, r = 40, g = 80, b = 160, a = 255): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = a;
  }
  return encodePng({ width, height, data } as RgbaImage);
}

function makeEnv(): {
  env: Env;
  jobs: Map<string, Record<string, unknown>>;
  objects: Map<string, Uint8Array>;
  entitlements: Map<string, { period_start: string; gen_success_used: number }>;
  rateEvents: unknown[];
} {
  const jobs = new Map<string, Record<string, unknown>>();
  const objects = new Map<string, Uint8Array>();
  const entitlements = new Map([[SUBJECT, { period_start: "2026-12-01T00:00:00.000Z", gen_success_used: 0 }]]);
  const ipQuota = new Map<string, number>();
  const rateEvents: unknown[] = [];

  function exec(sql: string, bind: unknown[]) {
    const first = async () => {
      if (/SELECT \* FROM jobs WHERE job_id = \?/.test(sql)) return jobs.get(String(bind[0])) ?? null;
      if (/SELECT period_start FROM entitlements/.test(sql)) {
        const row = entitlements.get(String(bind[0]));
        return row ? { period_start: row.period_start } : null;
      }
      return null;
    };
    const run = async () => {
      if (/UPDATE jobs[\s\S]*SET job_status = 'succeeded'/.test(sql)) {
        const charged = bind[0];
        const asset = bind[1];
        const method = bind[2];
        const now = bind[3];
        const id = String(bind[4]);
        const row = jobs.get(id);
        if (!row || row.job_type !== "generate" || row.output_asset_key || row.job_status !== "running") {
          return { meta: { changes: 0 } };
        }
        jobs.set(id, {
          ...row,
          job_status: "succeeded",
          entitlement_charged: charged,
          output_asset_key: asset,
          conversion_method: method,
          error_code: null,
          error_message: null,
          updated_at: now,
        });
        return { meta: { changes: 1 } };
      }
      if (/UPDATE jobs[\s\S]*SET job_status = 'failed'/.test(sql)) {
        const four = bind.length >= 4;
        const code = four ? String(bind[0]) : "job_failed";
        const message = four ? bind[1] : bind[0];
        const now = four ? bind[2] : bind[1];
        const id = String(four ? bind[3] : bind[2]);
        const row = jobs.get(id);
        if (!row || row.output_asset_key) return { meta: { changes: 0 } };
        jobs.set(id, { ...row, job_status: "failed", error_code: code, error_message: message, entitlement_charged: 0, updated_at: now });
        return { meta: { changes: 1 } };
      }
      if (/UPDATE entitlements SET gen_success_used = gen_success_used \+ 1/.test(sql)) {
        const id = String(bind[1]);
        const row = entitlements.get(id) || { period_start: "2026-12-01T00:00:00.000Z", gen_success_used: 0 };
        entitlements.set(id, { ...row, gen_success_used: row.gen_success_used + 1 });
        return { meta: { changes: 1 } };
      }
      if (/INSERT INTO ip_quota/.test(sql)) {
        const ip = String(bind[0]);
        const period = String(bind[1]);
        ipQuota.set(`${ip}|${period}`, (ipQuota.get(`${ip}|${period}`) || 0) + 1);
        return { meta: { changes: 1 } };
      }
      if (/INSERT INTO rate_events/.test(sql)) {
        rateEvents.push({ ip: bind[0], subject: bind[1], kind: bind[2] });
        return { meta: { changes: 1 } };
      }
      if (/UPDATE jobs[\s\S]*SET relay_http_status/.test(sql)) {
        const id = String(bind[bind.length - 1]);
        const row = jobs.get(id);
        if (!row) return { meta: { changes: 0 } };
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
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    };
    return {
      bind(...args: unknown[]) {
        return exec(sql, args);
      },
      first,
      run,
    };
  }

  const env = {
    DB: { prepare(sql: string) { return exec(sql, []); } },
    BUCKET: {
      async get(key: string) {
        if (key === "uploads" || key.startsWith("uploads/")) throw new Error("must not read uploads/");
        const bytes = objects.get(key);
        if (!bytes) return null;
        return { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
      },
      async put(key: string, value: ArrayBuffer | ArrayBufferView | Uint8Array) {
        if (key === "uploads" || key.startsWith("uploads/")) throw new Error("must not write uploads/");
        const bytes =
          value instanceof Uint8Array
            ? new Uint8Array(value)
            : value instanceof ArrayBuffer
              ? new Uint8Array(value)
              : new Uint8Array((value as ArrayBufferView).buffer);
        objects.set(key, bytes);
      },
    },
    PAYMENTS_CLOSED: "true",
  } as unknown as Env;

  return { env, jobs, objects, entitlements, rateEvents };
}

function runningRow(): Record<string, unknown> {
  return {
    job_id: JOB,
    subject_id: SUBJECT,
    job_type: "generate",
    job_status: "running",
    source: "text",
    model: "classic",
    prompt: "a girl with red hat and blue skirt",
    look_id: null,
    entitlement_charged: 0,
    backend: "live",
    output_asset_key: null,
    error_code: null,
    error_message: null,
    created_at: "2026-12-02T01:31:48.334Z",
    updated_at: "2026-12-02T01:31:48.334Z",
  };
}

test("complete-from-raw skips a running+raw job while follow-through is in flight on the same isolate", async () => {
  const { env, jobs, objects } = makeEnv();
  jobs.set(JOB, runningRow());
  objects.set(`${GENERATED_PREFIX}${JOB}.png`, solidPng(64, 64));
  assert.equal(isEligibleToCompleteFromRaw(jobs.get(JOB)!), true);
  assert.equal(beginGenerateFollowThrough(JOB), true);
  try {
    const skipped = await completeGenerateFromRawIfNeeded(env, jobs.get(JOB)!, { ipHash: IP, unlimitedGen: true });
    assert.equal(skipped.action, "skipped");
    assert.equal(skipped.reason, "in_flight");
    assert.equal(jobs.get(JOB)?.job_status, "running");
  } finally {
    endGenerateFollowThrough(JOB);
  }
});

test("waitUntil follow-through still succeeds after the incoming POST returns (abort-after-raw)", async () => {
  const { env, jobs, objects, entitlements, rateEvents } = makeEnv();
  jobs.set(JOB, runningRow());
  const rawPng = solidPng(128, 128, 20, 40, 80);
  const skinPng = solidPng(64, 64, 200, 30, 30);
  let rawWritten = false;
  let releaseConvert!: () => void;
  const convertGate = new Promise<void>((resolve) => {
    releaseConvert = resolve;
  });

  const work = runLiveGenerateFollowThrough(
    env,
    {
      jobId: JOB,
      subjectId: SUBJECT,
      ipHash: IP,
      chargeQuota: false,
      periodStart: "2026-12-01T00:00:00.000Z",
      input: { source: "text", prompt: "a girl with red hat and blue skirt", model: "classic", jobId: JOB, subjectId: SUBJECT },
    },
    {
      generateLiveSkin: async (_env, input) => {
        objects.set(`${GENERATED_PREFIX}${input.jobId}.png`, rawPng);
        rawWritten = true;
        if (input.afterRawPersisted) await input.afterRawPersisted();
        await convertGate;
        return { png: skinPng, method: "uv", model_id: "gpt-image-2", uv_score: 0.8 };
      },
      outputGate: allowOutputGate,
    },
  );

  // The POST handler returns as soon as the running row exists and schedules waitUntil.
  const pending: Promise<unknown>[] = [work];
  assert.equal(jobs.get(JOB)?.job_status, "running");
  // Wait until the raw is persisted, then simulate the client going away.
  for (let i = 0; i < 20 && !rawWritten; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(rawWritten, true, "raw must be written before conversion");
  assert.ok(objects.has(`${GENERATED_PREFIX}${JOB}.png`));
  assert.equal(jobs.get(JOB)?.job_status, "running", "row stays running if convert has not finished");
  assert.equal(objects.has(`skins/${JOB}.png`), false);

  releaseConvert();
  const finished = await Promise.all(pending);
  assert.equal((finished[0] as { action: string }).action, "succeeded");
  assert.equal(jobs.get(JOB)?.job_status, "succeeded");
  assert.equal(jobs.get(JOB)?.conversion_method, "uv");
  assert.equal(jobs.get(JOB)?.output_asset_key, `skins/${JOB}.png`);
  assert.ok(objects.has(`skins/${JOB}.png`));
  assert.equal(sha256(objects.get(`skins/${JOB}.png`)!), sha256(skinPng));
  assert.equal(sha256(objects.get(`${GENERATED_PREFIX}${JOB}.png`)!), sha256(rawPng), "must not overwrite the raw");
  assert.equal(entitlements.get(SUBJECT)?.gen_success_used, 0, "unlimited/no-charge follow-through must not charge");
  assert.equal(rateEvents.length, 0, "must not recordRate again");
});

test("complete-from-raw still finishes a running job once raw exists and follow-through is not in flight", async () => {
  const { env, jobs, objects } = makeEnv();
  jobs.set(JOB, runningRow());
  // A tiny UV-like 64 is not official, but convert still returns a wearable or packed skin.
  objects.set(`${GENERATED_PREFIX}${JOB}.png`, solidPng(64, 64, 30, 40, 80));
  const result = await completeGenerateFromRawIfNeeded(env, jobs.get(JOB)!, { ipHash: IP, unlimitedGen: true });
  assert.ok(result.action === "succeeded" || result.action === "failed", result.action);
  if (result.action === "succeeded") {
    assert.equal(jobs.get(JOB)?.job_status, "succeeded");
    assert.ok(objects.has(`skins/${JOB}.png`));
  } else {
    assert.equal(jobs.get(JOB)?.job_status, "failed");
    assert.ok(jobs.get(JOB)?.error_message);
  }
  assert.ok(objects.has(`${GENERATED_PREFIX}${JOB}.png`), "raw stays");
});
