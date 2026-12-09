import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { Env } from "../worker/types.ts";
import { encodePng, type RgbaImage } from "../worker/image-codec.ts";
import { STALE_RUNNING_GENERATE_MESSAGE, STALE_RUNNING_GENERATE_MS } from "../worker/jobs-stale.ts";
import {
  recoverStaleRunningGenerateJobs,
  recoverStaleRunningGenerateJobsDetailed,
} from "../worker/jobs-stale.ts";
import {
  completeGenerateFromRawIfNeeded,
  generatedRawKey,
  isEligibleToCompleteFromRaw,
  loadGeneratedRawOnly,
  releaseGenerateHourSlotForJob,
  shouldChargeCompletedGenerate,
} from "../worker/complete-from-raw.ts";
import { FAILED_GENERATED_PREFIX, GENERATED_PREFIX } from "../worker/generate-live.ts";

const allowOutputGate = {
  moderate: async () => ({
    verdict: "allow" as const,
    reason: "allowed",
    model: "test-moderation",
    checkedAt: "2026-12-09T02:00:00.000Z",
  }),
};

const T238U_RAW =
  "/workspace/minecraft-skin-maker/frontend/screenshots/service-interrupted-keep-raw-2026-12-01/t238u-raw.png";
const T238U_RAW_SHA = "a78db9e466aadac19b0747a01bb48b4813b843b08a0cc48381090cc4995b2848";
const PACKED_SHA = "8819e47d716921ac662f4f3a861f6a0d86c81b08c13d65942e12f4421d901619";
const SUBJECT = "subject-complete-from-raw-fixture";
const JOB_RUNNING = "11111111-1111-4111-8111-111111111111";
const JOB_STALE = "22222222-2222-4222-8222-222222222222";
const JOB_FAIL = "33333333-3333-4333-8333-333333333333";
const JOB_SKIN = "44444444-4444-4444-8444-444444444444";
const IP = "ip-hash-fixture";

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function solidPng(width: number, height: number, r = 40, g = 40, b = 40, a = 255): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = a;
  }
  const img: RgbaImage = { width, height, data };
  return encodePng(img);
}

type JobRow = Record<string, unknown>;

function makeEnv(opts?: { unlimitedEmails?: string }): {
  env: Env;
  jobs: Map<string, JobRow>;
  objects: Map<string, Uint8Array>;
  rateEvents: Array<{ id: number; ip_hash: string; subject_id: string; kind: string; created_at: string }>;
  entitlements: Map<string, { period_start: string; gen_success_used: number }>;
  ipQuota: Map<string, number>;
  gets: string[];
  puts: string[];
} {
  const jobs = new Map<string, JobRow>();
  const objects = new Map<string, Uint8Array>();
  const rateEvents: Array<{ id: number; ip_hash: string; subject_id: string; kind: string; created_at: string }> = [];
  let rateId = 1;
  const entitlements = new Map<string, { period_start: string; gen_success_used: number }>([
    [SUBJECT, { period_start: "2026-12-01T00:00:00.000Z", gen_success_used: 0 }],
  ]);
  const ipQuota = new Map<string, number>();
  const gets: string[] = [];
  const puts: string[] = [];
  const subjects = new Map([[SUBJECT, { subject_type: "guest", ip_hash: IP, email: null as string | null }]]);

  const bucket = {
    async get(key: string) {
      gets.push(key);
      if (key === "uploads" || key.startsWith("uploads/")) throw new Error("must not read uploads/");
      const bytes = objects.get(key);
      if (!bytes) return null;
      return { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
    },
    async head(key: string) {
      gets.push(`head:${key}`);
      if (key === "uploads" || key.startsWith("uploads/")) throw new Error("must not head uploads/");
      return objects.has(key) ? { size: objects.get(key)!.byteLength } : null;
    },
    async put(key: string, value: ArrayBuffer | ArrayBufferView | Uint8Array, _opts?: unknown) {
      puts.push(key);
      if (key === "uploads" || key.startsWith("uploads/")) throw new Error("must not write uploads/");
      const bytes =
        value instanceof Uint8Array
          ? new Uint8Array(value)
          : value instanceof ArrayBuffer
            ? new Uint8Array(value)
            : new Uint8Array((value as ArrayBufferView).buffer);
      objects.set(key, bytes);
    },
  };

  function exec(sql: string, bind: unknown[]) {
    const first = async () => {
      if (/SELECT \* FROM jobs WHERE job_id = \?/.test(sql)) return jobs.get(String(bind[0])) ?? null;
      if (/SELECT period_start FROM entitlements/.test(sql)) {
        const row = entitlements.get(String(bind[0]));
        return row ? { period_start: row.period_start } : null;
      }
      if (/FROM subjects s/.test(sql)) {
        const s = subjects.get(String(bind[0]));
        return s ? { subject_type: s.subject_type, ip_hash: s.ip_hash, email: s.email } : null;
      }
      return null;
    };
    const all = async () => {
      if (/SELECT \* FROM jobs\s+WHERE job_type = 'generate' AND job_status = 'running' AND updated_at < \?/.test(sql)) {
        const cutoff = String(bind[0]);
        const results = [...jobs.values()].filter(
          (j) => j.job_type === "generate" && j.job_status === "running" && String(j.updated_at) < cutoff,
        );
        return { results };
      }
      return { results: [] };
    };
    const run = async () => {
      if (/UPDATE jobs[\s\S]*SET job_status = 'succeeded'/.test(sql)) {
        const charged = bind[0];
        const asset = bind[1];
        const method = bind[2];
        const now = bind[3];
        const id = String(bind[4]);
        const staleMsg = bind[5];
        const row = jobs.get(id);
        if (!row) return { meta: { changes: 0 } };
        const noSkin = !row.output_asset_key;
        const okStatus =
          row.job_status === "running" || (row.job_status === "failed" && row.error_message === staleMsg);
        if (row.job_type !== "generate" || !noSkin || !okStatus) return { meta: { changes: 0 } };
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
      if (
        /UPDATE jobs[\s\S]*SET job_status = 'failed'[\s\S]*WHERE job_id = \? AND job_type = 'generate' AND job_status = 'running'/.test(
          sql,
        )
      ) {
        const message = bind[0];
        const now = bind[1];
        const id = String(bind[2]);
        const row = jobs.get(id);
        if (!row || row.job_status !== "running" || row.output_asset_key) return { meta: { changes: 0 } };
        jobs.set(id, { ...row, job_status: "failed", error_code: "job_failed", error_message: message, updated_at: now });
        return { meta: { changes: 1 } };
      }
      if (/UPDATE jobs[\s\S]*SET job_status = 'failed'[\s\S]*WHERE job_id = \?/.test(sql)) {
        // markGenerateFailed now binds error_code first (4 binds); legacy shape had 3.
        const four = bind.length >= 4;
        const code = four ? String(bind[0]) : "job_failed";
        const message = four ? bind[1] : bind[0];
        const now = four ? bind[2] : bind[1];
        const id = String(four ? bind[3] : bind[2]);
        const row = jobs.get(id);
        if (!row || row.output_asset_key) return { meta: { changes: 0 } };
        jobs.set(id, { ...row, job_status: "failed", error_code: code, error_message: message, updated_at: now });
        return { meta: { changes: 1 } };
      }
      if (/UPDATE jobs[\s\S]*SET[\s\S]*output_moderation_verdict = \?/.test(sql)) {
        // persistOutputModerationResult: output columns + COALESCE for pre-generation columns.
        const id = String(bind[bind.length - 1]);
        const row = jobs.get(id);
        if (!row) return { meta: { changes: 0 } };
        const coal = (existing: unknown, next: unknown) => (existing === null || existing === undefined ? next : existing);
        jobs.set(id, {
          ...row,
          output_moderation_verdict: bind[0],
          output_moderation_reason: bind[1],
          output_moderation_at: bind[2],
          has_user_text: coal(row.has_user_text, bind[3]),
          sift_action: coal(row.sift_action, bind[4]),
          sift_reason_code: coal(row.sift_reason_code, bind[5]),
          sift_transport: coal(row.sift_transport, bind[6]),
        });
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
        const k = `${ip}|${period}`;
        ipQuota.set(k, (ipQuota.get(k) || 0) + 1);
        return { meta: { changes: 1 } };
      }
      if (/DELETE FROM rate_events/.test(sql)) {
        const subjectId = String(bind[0]);
        const start = String(bind[1]);
        const end = String(bind[2]);
        const hit = [...rateEvents]
          .filter((e) => e.subject_id === subjectId && e.kind === "generate" && e.created_at >= start && e.created_at <= end)
          .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0];
        if (!hit) return { meta: { changes: 0 } };
        const idx = rateEvents.findIndex((e) => e.id === hit.id);
        if (idx >= 0) rateEvents.splice(idx, 1);
        return { meta: { changes: 1 } };
      }
      if (/UPDATE jobs SET model = \? WHERE job_id = \?/.test(sql)) {
        const model = String(bind[0]);
        const id = String(bind[1]);
        const row = jobs.get(id);
        if (!row) return { meta: { changes: 0 } };
        jobs.set(id, { ...row, model });
        return { meta: { changes: 1 } };
      }
      throw new Error(`unhandled sql: ${sql}`);
    };
    return { first, all, run };
  }

  const env = {
    PREVIEW_UNLIMITED_GEN_EMAILS: opts?.unlimitedEmails || "",
    REMIX_CONSUMES_QUOTA: "true",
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

  return { env, jobs, objects, rateEvents, entitlements, ipQuota, gets, puts };
}

function baseJob(id: string, status: string, extra: Partial<JobRow> = {}): JobRow {
  return {
    job_id: id,
    subject_id: SUBJECT,
    job_type: "generate",
    job_status: status,
    source: "text",
    model: "classic",
    prompt: "fixture",
    look_id: null,
    entitlement_charged: 0,
    backend: "live",
    error_code: status === "failed" ? "job_failed" : null,
    error_message: status === "failed" ? STALE_RUNNING_GENERATE_MESSAGE : null,
    output_asset_key: null,
    upload_asset_key: null,
    conversion_method: null,
    created_at: "2026-12-01T14:32:56.973Z",
    updated_at: "2026-12-01T14:32:56.973Z",
    expires_at: "2026-12-08T14:32:56.973Z",
    ...extra,
  };
}

test("generated raw key still names generated/<uuid>.png for leftover UV jobs", () => {
  assert.equal(generatedRawKey(JOB_RUNNING), `${GENERATED_PREFIX}${JOB_RUNNING}.png`);
  assert.equal(generatedRawKey("uploads/please-no"), null);
  assert.equal(generatedRawKey("not-a-uuid"), null);
  assert.equal(isEligibleToCompleteFromRaw(baseJob(JOB_RUNNING, "running")), true);
  assert.equal(isEligibleToCompleteFromRaw(baseJob(JOB_STALE, "failed")), true);
  assert.equal(
    isEligibleToCompleteFromRaw(baseJob(JOB_STALE, "failed", { error_message: "The image could not be packed." })),
    false,
  );
  assert.equal(isEligibleToCompleteFromRaw(baseJob(JOB_SKIN, "running", { output_asset_key: `skins/${JOB_SKIN}.png` })), false);
  assert.equal(isEligibleToCompleteFromRaw(baseJob(JOB_RUNNING, "succeeded")), false);
});

test("loadGeneratedRawOnly reads only generated/ and never uploads/ or skins/", async () => {
  const { env, objects, gets } = makeEnv();
  const raw = new Uint8Array([1, 2, 3, 4]);
  objects.set(`generated/${JOB_RUNNING}.png`, raw);
  objects.set(`uploads/${SUBJECT}/${JOB_RUNNING}`, new Uint8Array([9]));
  objects.set(`skins/${JOB_RUNNING}.png`, new Uint8Array([8]));
  objects.set(`failed-generated/${JOB_RUNNING}.png`, new Uint8Array([7]));
  const found = await loadGeneratedRawOnly(env.BUCKET, JOB_RUNNING);
  assert.ok(found);
  assert.deepEqual([...found], [1, 2, 3, 4]);
  assert.equal(gets.some((k) => k.includes("uploads/")), false);
  assert.equal(gets.some((k) => k.includes("skins/")), false);
  assert.equal(gets.some((k) => k.includes("failed-generated/")), false);
  assert.equal(gets.includes(`generated/${JOB_RUNNING}.json`), true);
  assert.equal(gets.includes(`generated/${JOB_RUNNING}.png`), true);
  assert.deepEqual(gets.filter((k) => !k.includes("uploads/") && !k.includes("skins/") && !k.includes("failed-generated/")), [
    `generated/${JOB_RUNNING}.json`,
    `generated/${JOB_RUNNING}.png`,
  ]);
});

test("running job with generated raw completes to succeeded as method uv on session/job-style call", async () => {
  const rawBytes = new Uint8Array(readFileSync(T238U_RAW));
  assert.equal(sha256(rawBytes), T238U_RAW_SHA);
  const { env, jobs, objects, entitlements, ipQuota, gets, puts } = makeEnv();
  jobs.set(JOB_RUNNING, baseJob(JOB_RUNNING, "running"));
  objects.set(`generated/${JOB_RUNNING}.png`, rawBytes);
  const result = await completeGenerateFromRawIfNeeded(env, jobs.get(JOB_RUNNING)!, { ipHash: IP, unlimitedGen: false }, { outputGate: allowOutputGate });
  assert.equal(result.action, "succeeded");
  assert.equal(result.method, "uv");
  assert.equal(result.charged, true);
  const row = jobs.get(JOB_RUNNING)!;
  assert.equal(row.job_status, "succeeded");
  assert.equal(row.output_asset_key, `skins/${JOB_RUNNING}.png`);
  assert.equal(row.conversion_method, "uv");
  assert.equal(row.error_message, null);
  assert.equal(Number(row.entitlement_charged), 1);
  const skin = objects.get(`skins/${JOB_RUNNING}.png`);
  assert.ok(skin);
  assert.notEqual(sha256(skin!), PACKED_SHA);
  assert.equal(sha256(objects.get(`generated/${JOB_RUNNING}.png`)!), T238U_RAW_SHA, "raw must not be overwritten");
  assert.equal(entitlements.get(SUBJECT)!.gen_success_used, 1);
  assert.equal(ipQuota.get(`${IP}|2026-12-01T00:00:00.000Z`), 1);
  assert.equal(gets.some((k) => k.includes("uploads/")), false);
  assert.equal(puts.some((k) => k.startsWith("uploads/")), false);
  assert.ok(puts.includes(`skins/${JOB_RUNNING}.png`));
});

test("already stale-failed with raw and no skin is healed on the next complete call", async () => {
  const rawBytes = new Uint8Array(readFileSync(T238U_RAW));
  const { env, jobs, objects } = makeEnv();
  jobs.set(JOB_STALE, baseJob(JOB_STALE, "failed"));
  objects.set(`generated/${JOB_STALE}.png`, rawBytes);
  const result = await completeGenerateFromRawIfNeeded(env, jobs.get(JOB_STALE)!, { ipHash: IP, unlimitedGen: false }, { outputGate: allowOutputGate });
  assert.equal(result.action, "succeeded");
  assert.equal(result.method, "uv");
  const row = jobs.get(JOB_STALE)!;
  assert.equal(row.job_status, "succeeded");
  assert.equal(row.output_asset_key, `skins/${JOB_STALE}.png`);
  assert.equal(row.conversion_method, "uv");
  assert.equal(row.error_message, null);
  assert.equal(sha256(objects.get(`generated/${JOB_STALE}.png`)!), T238U_RAW_SHA);
});

test("stale recovery converts a running job with raw instead of stale-failing it", async () => {
  const rawBytes = new Uint8Array(readFileSync(T238U_RAW));
  const { env, jobs, objects } = makeEnv();
  const nowMs = Date.parse("2026-12-01T15:00:00.000Z");
  const old = new Date(nowMs - STALE_RUNNING_GENERATE_MS - 1000).toISOString();
  jobs.set(JOB_RUNNING, baseJob(JOB_RUNNING, "running", { created_at: old, updated_at: old }));
  objects.set(`generated/${JOB_RUNNING}.png`, rawBytes);
  const detailed = await recoverStaleRunningGenerateJobsDetailed(env, nowMs, { outputGate: allowOutputGate });
  assert.equal(detailed.completed, 1);
  assert.equal(detailed.staleFailed, 0);
  assert.equal(jobs.get(JOB_RUNNING)!.job_status, "succeeded");
  assert.equal(jobs.get(JOB_RUNNING)!.conversion_method, "uv");
  assert.notEqual(jobs.get(JOB_RUNNING)!.error_message, STALE_RUNNING_GENERATE_MESSAGE);
});

test("stale recovery still fails a running job with no raw and does not touch entitlement_charged", async () => {
  const { env, jobs, rateEvents } = makeEnv();
  const nowMs = Date.parse("2026-12-01T15:00:00.000Z");
  const old = new Date(nowMs - STALE_RUNNING_GENERATE_MS - 1000).toISOString();
  jobs.set(JOB_RUNNING, baseJob(JOB_RUNNING, "running", { created_at: old, updated_at: old, entitlement_charged: 0 }));
  rateEvents.push({ id: 1, ip_hash: IP, subject_id: SUBJECT, kind: "generate", created_at: old });
  const changes = await recoverStaleRunningGenerateJobs(env, nowMs);
  assert.equal(changes, 1);
  const row = jobs.get(JOB_RUNNING)!;
  assert.equal(row.job_status, "failed");
  assert.equal(row.error_message, STALE_RUNNING_GENERATE_MESSAGE);
  assert.equal(Number(row.entitlement_charged), 0);
  assert.equal(rateEvents.length, 0, "stale failure with no skin releases one hourly slot");
});

test("genuine conversion failure is marked failed with the real message and does not loop", async () => {
  const { env, jobs, objects } = makeEnv();
  jobs.set(JOB_FAIL, baseJob(JOB_FAIL, "running"));
  objects.set(`generated/${JOB_FAIL}.png`, solidPng(128, 128, 180, 180, 180));
  const first = await completeGenerateFromRawIfNeeded(env, jobs.get(JOB_FAIL)!, { ipHash: IP, unlimitedGen: false });
  assert.equal(first.action, "failed");
  assert.ok(first.message && first.message !== STALE_RUNNING_GENERATE_MESSAGE);
  const row = jobs.get(JOB_FAIL)!;
  assert.equal(row.job_status, "failed");
  assert.equal(row.error_message, first.message);
  assert.equal(row.output_asset_key, null);
  assert.ok(objects.get(`failed-generated/${JOB_FAIL}.png`) || objects.has(`${FAILED_GENERATED_PREFIX}${JOB_FAIL}.png`));
  assert.ok(objects.get(`generated/${JOB_FAIL}.png`), "raw stays");
  const second = await completeGenerateFromRawIfNeeded(env, jobs.get(JOB_FAIL)!, { ipHash: IP, unlimitedGen: false });
  assert.equal(second.action, "skipped");
  assert.equal(second.reason, "not_eligible");
  assert.equal(jobs.get(JOB_FAIL)!.error_message, first.message);
});

test("jobs that already have an accepted skin are not touched", async () => {
  const { env, jobs, objects, puts } = makeEnv();
  const rawBytes = new Uint8Array(readFileSync(T238U_RAW));
  jobs.set(
    JOB_SKIN,
    baseJob(JOB_SKIN, "succeeded", { output_asset_key: `skins/${JOB_SKIN}.png`, entitlement_charged: 1, conversion_method: "uv" }),
  );
  objects.set(`generated/${JOB_SKIN}.png`, rawBytes);
  objects.set(`skins/${JOB_SKIN}.png`, new Uint8Array([5, 5, 5]));
  const result = await completeGenerateFromRawIfNeeded(env, jobs.get(JOB_SKIN)!, { ipHash: IP, unlimitedGen: false });
  assert.equal(result.action, "skipped");
  assert.deepEqual([...objects.get(`skins/${JOB_SKIN}.png`)!], [5, 5, 5]);
  assert.equal(puts.includes(`skins/${JOB_SKIN}.png`), false);
});

test("unlimited subjects stay uncharged on a complete-from-raw success", async () => {
  const rawBytes = new Uint8Array(readFileSync(T238U_RAW));
  const { env, jobs, objects, entitlements } = makeEnv();
  jobs.set(JOB_RUNNING, baseJob(JOB_RUNNING, "running"));
  objects.set(`generated/${JOB_RUNNING}.png`, rawBytes);
  const result = await completeGenerateFromRawIfNeeded(env, jobs.get(JOB_RUNNING)!, { ipHash: IP, unlimitedGen: true }, { outputGate: allowOutputGate });
  assert.equal(result.action, "succeeded");
  assert.equal(result.charged, false);
  assert.equal(Number(jobs.get(JOB_RUNNING)!.entitlement_charged), 0);
  assert.equal(entitlements.get(SUBJECT)!.gen_success_used, 0);
});

test("shouldChargeCompletedGenerate is false once already charged and for unlimited", () => {
  const env = { REMIX_CONSUMES_QUOTA: "true" } as unknown as Env;
  assert.equal(shouldChargeCompletedGenerate(env, { entitlement_charged: 0, source: "text" }, false), true);
  assert.equal(shouldChargeCompletedGenerate(env, { entitlement_charged: 1, source: "text" }, false), false);
  assert.equal(shouldChargeCompletedGenerate(env, { entitlement_charged: 0, source: "text" }, true), false);
});

test("releaseGenerateHourSlotForJob deletes only one matching generate rate event", async () => {
  const { env, rateEvents } = makeEnv();
  rateEvents.push(
    { id: 1, ip_hash: IP, subject_id: SUBJECT, kind: "export", created_at: "2026-12-01T14:32:56.973Z" },
    { id: 2, ip_hash: IP, subject_id: SUBJECT, kind: "generate", created_at: "2026-12-01T14:32:56.973Z" },
    { id: 3, ip_hash: IP, subject_id: SUBJECT, kind: "generate", created_at: "2026-12-01T13:00:00.000Z" },
  );
  const n = await releaseGenerateHourSlotForJob(env, SUBJECT, "2026-12-01T14:32:56.973Z");
  assert.equal(n, 1);
  assert.equal(rateEvents.some((e) => e.id === 2), false);
  assert.equal(rateEvents.some((e) => e.id === 1), true);
  assert.equal(rateEvents.some((e) => e.id === 3), true);
});

test("running job with generated parameter JSON completes as method param and does not convert a PNG atlas", async () => {
  const { encodeParamRaw } = await import("../worker/generate-params.ts");
  const { sanitize, PRESETS, render } = await import("../shared/param-skin/index.ts");
  const { env, jobs, objects, gets, puts } = makeEnv();
  const spec = sanitize(PRESETS[1]!.spec);
  const raw = encodeParamRaw(spec);
  jobs.set(JOB_RUNNING, baseJob(JOB_RUNNING, "running", { model: "classic" }));
  objects.set(`generated/${JOB_RUNNING}.json`, raw);
  const result = await completeGenerateFromRawIfNeeded(env, jobs.get(JOB_RUNNING)!, { ipHash: IP, unlimitedGen: false }, { outputGate: allowOutputGate });
  assert.equal(result.action, "succeeded");
  assert.equal(result.method, "param");
  const row = jobs.get(JOB_RUNNING)!;
  assert.equal(row.job_status, "succeeded");
  assert.equal(row.output_asset_key, `skins/${JOB_RUNNING}.png`);
  assert.equal(row.conversion_method, "param");
  const skin = objects.get(`skins/${JOB_RUNNING}.png`);
  assert.ok(skin);
  assert.ok(skin.byteLength > 0);
  assert.deepEqual([...objects.get(`generated/${JOB_RUNNING}.json`)!], [...raw]);
  assert.equal(gets.some((k) => k.includes("uploads/")), false);
  assert.equal(puts.some((k) => k.startsWith("uploads/")), false);
  assert.equal(objects.has(`generated/${JOB_RUNNING}.png`), false);
  void render;
});
