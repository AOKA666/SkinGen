import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Env } from "../worker/types.ts";
import { encodePng, type RgbaImage } from "../worker/image-codec.ts";
import { GENERATED_PREFIX } from "../worker/generate-live.ts";
import { completeGenerateFromRawIfNeeded } from "../worker/complete-from-raw.ts";
import { recoverStaleRunningGenerateJobsDetailed } from "../worker/jobs-stale.ts";
import { STALE_RUNNING_GENERATE_MESSAGE } from "../worker/stale-generate.ts";
import type { OutputModerationVerdict } from "../worker/content-safety/output-moderation.ts";

const SUBJECT = "subject-cfr-gate-fixture";
const JOB = "66666666-6666-4666-8666-666666666666";

function solidPng(width: number, height: number): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = 40;
    data[i * 4 + 1] = 80;
    data[i * 4 + 2] = 160;
    data[i * 4 + 3] = 255;
  }
  return encodePng({ width, height, data } as RgbaImage);
}

/** D1-shaped wrapper over node:sqlite, with every migration applied. */
function makeD1(): { db: unknown; raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
    raw.exec(readFileSync(new URL(f, dir), "utf8"));
  }
  const prepare = (sql: string) => {
    let bind: unknown[] = [];
    const stmt = {
      bind(...args: unknown[]) {
        bind = args;
        return stmt;
      },
      async first<T>() {
        return (raw.prepare(sql).get(...(bind as never[])) as T | undefined) ?? null;
      },
      async all<T>() {
        return { results: raw.prepare(sql).all(...(bind as never[])) as T[] };
      },
      async run() {
        const r = raw.prepare(sql).run(...(bind as never[]));
        return { meta: { changes: Number(r.changes) } };
      },
    };
    return stmt;
  };
  return { db: { prepare }, raw };
}

function makeEnv() {
  const { db, raw } = makeD1();
  const objects = new Map<string, Uint8Array>();
  raw.prepare(`INSERT INTO subjects (subject_id, subject_type, created_at, ip_hash) VALUES (?, 'guest', ?, ?)`)
    .run(SUBJECT, "2026-12-01T00:00:00.000Z", "ip-cfr");
  raw.prepare(
    `INSERT INTO entitlements (subject_id, plan_code, plan_status, period_start, period_end, gen_success_limit, gen_success_used, updated_at)
     VALUES (?, 'free_guest', 'none', '2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', 3, 0, '2026-12-01T00:00:00.000Z')`,
  ).run(SUBJECT);
  const env = {
    DB: db,
    BUCKET: {
      async get(key: string) {
        const b = objects.get(key);
        if (!b) return null;
        return { arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
      },
      async put(key: string, value: Uint8Array) {
        objects.set(key, new Uint8Array(value));
      },
    },
    PAYMENTS_CLOSED: "true",
    REMIX_CONSUMES_QUOTA: "true",
  } as unknown as Env;
  return { env, objects, raw };
}

function insertJob(
  raw: DatabaseSync,
  opts: {
    status: "running" | "failed";
    source?: string;
    prompt?: string | null;
    errorMessage?: string | null;
    sift?: { requestId: string; action: string; reason: string; hasUserText: number } | null;
    updatedAt?: string;
  },
) {
  raw.prepare(
    `INSERT INTO jobs (job_id, subject_id, job_type, job_status, source, model, prompt, entitlement_charged, backend, error_message, created_at, updated_at)
     VALUES (?, ?, 'generate', ?, ?, 'classic', ?, 0, 'live', ?, ?, ?)`,
  ).run(
    JOB,
    SUBJECT,
    opts.status,
    opts.source ?? "text",
    opts.prompt === undefined ? "a girl with red hat and blue skirt" : opts.prompt,
    opts.errorMessage ?? null,
    "2026-12-02T01:31:48.334Z",
    opts.updatedAt ?? "2026-12-02T01:31:48.334Z",
  );
  if (opts.sift) {
    raw.prepare(
      `UPDATE jobs SET sift_request_id = ?, sift_action = ?, sift_reason_code = ?, has_user_text = ?, local_lexicon_version = '2026.12.09.1', sift_transport = 'ok' WHERE job_id = ?`,
    ).run(opts.sift.requestId, opts.sift.action, opts.sift.reason, opts.sift.hasUserText, JOB);
  }
}

function job(raw: DatabaseSync): Record<string, unknown> {
  return raw.prepare(`SELECT * FROM jobs WHERE job_id = ?`).get(JOB) as Record<string, unknown>;
}

function used(raw: DatabaseSync): number {
  return Number((raw.prepare(`SELECT gen_success_used FROM entitlements WHERE subject_id = ?`).get(SUBJECT) as { gen_success_used: number }).gen_success_used);
}

function gate(verdict: OutputModerationVerdict, calls?: { n: number }) {
  return {
    moderate: async () => {
      if (calls) calls.n += 1;
      return { verdict, reason: verdict === "allow" ? "allowed" : `mock_${verdict}`, model: "mock-vision", checkedAt: "2026-12-09T02:00:00.000Z" };
    },
  };
}

let paramRaw: Uint8Array;
test.before(async () => {
  const { encodeParamRaw } = await import("../worker/generate-params.ts");
  const { sanitize, PRESETS } = await import("../shared/param-skin/index.ts");
  paramRaw = encodeParamRaw(sanitize(PRESETS[1]!.spec));
});

const SIFT = { requestId: "REQ_keep_me", action: "allow", reason: "allowed", hasUserText: 1 };

test("running + raw: output moderation block → failed content_blocked, no skins/, no charge, sift fields kept", async () => {
  const { env, objects, raw } = makeEnv();
  insertJob(raw, { status: "running", sift: SIFT });
  objects.set(`${GENERATED_PREFIX}${JOB}.json`, paramRaw);
  const calls = { n: 0 };
  const res = await completeGenerateFromRawIfNeeded(env, job(raw), { ipHash: "ip-cfr" }, { outputGate: gate("block", calls) });
  assert.equal(calls.n, 1, "gate must run");
  assert.equal(res.action, "failed");
  const row = job(raw);
  assert.equal(row.job_status, "failed");
  assert.equal(row.error_code, "content_blocked");
  assert.equal(row.output_asset_key, null);
  assert.equal(objects.has(`skins/${JOB}.png`), false, "must not write displayable skin");
  assert.equal(used(raw), 0, "must not charge");
  assert.equal(row.output_moderation_verdict, "block");
  assert.ok(row.output_moderation_at);
  assert.equal(row.sift_request_id, "REQ_keep_me");
  assert.equal(row.sift_action, "allow");
  assert.equal(row.sift_reason_code, "allowed");
  assert.equal(row.sift_transport, "ok");
  assert.equal(row.local_lexicon_version, "2026.12.09.1");
});

test("running + raw: output moderation failed → failed content_review, no skins/, no charge", async () => {
  const { env, objects, raw } = makeEnv();
  insertJob(raw, { status: "running", sift: SIFT });
  objects.set(`${GENERATED_PREFIX}${JOB}.json`, paramRaw);
  const res = await completeGenerateFromRawIfNeeded(env, job(raw), { ipHash: "ip-cfr" }, { outputGate: gate("failed") });
  assert.equal(res.action, "failed");
  const row = job(raw);
  assert.equal(row.job_status, "failed");
  assert.equal(row.error_code, "content_review");
  assert.equal(objects.has(`skins/${JOB}.png`), false);
  assert.equal(used(raw), 0);
  assert.equal(row.output_moderation_verdict, "failed");
  assert.equal(row.sift_request_id, "REQ_keep_me");
});

test("running + raw: no vision key (real default gate) fails closed → content_review, no skins/, no charge", async () => {
  const { env, objects, raw } = makeEnv();
  insertJob(raw, { status: "running", sift: SIFT });
  objects.set(`${GENERATED_PREFIX}${JOB}.json`, paramRaw);
  const res = await completeGenerateFromRawIfNeeded(env, job(raw), { ipHash: "ip-cfr" });
  assert.equal(res.action, "failed");
  const row = job(raw);
  assert.equal(row.job_status, "failed");
  assert.equal(row.error_code, "content_review");
  assert.equal(row.output_moderation_verdict, "failed");
  assert.equal(objects.has(`skins/${JOB}.png`), false);
  assert.equal(used(raw), 0);
});

test("running + raw: output moderation allow → succeeded, skins/ written, charged once", async () => {
  const { env, objects, raw } = makeEnv();
  insertJob(raw, { status: "running", sift: SIFT });
  objects.set(`${GENERATED_PREFIX}${JOB}.json`, paramRaw);
  const calls = { n: 0 };
  const res = await completeGenerateFromRawIfNeeded(env, job(raw), { ipHash: "ip-cfr" }, { outputGate: gate("allow", calls) });
  assert.equal(calls.n, 1);
  assert.equal(res.action, "succeeded");
  const row = job(raw);
  assert.equal(row.job_status, "succeeded");
  assert.equal(row.output_asset_key, `skins/${JOB}.png`);
  assert.ok(objects.has(`skins/${JOB}.png`));
  assert.equal(used(raw), 1);
  assert.equal(row.output_moderation_verdict, "allow");
  assert.equal(row.sift_request_id, "REQ_keep_me");
});

test("stale-failed + raw: output moderation block → stays failed with content_blocked, no skins/, no charge", async () => {
  const { env, objects, raw } = makeEnv();
  insertJob(raw, { status: "failed", errorMessage: STALE_RUNNING_GENERATE_MESSAGE, sift: SIFT });
  objects.set(`${GENERATED_PREFIX}${JOB}.json`, paramRaw);
  const res = await completeGenerateFromRawIfNeeded(env, job(raw), { ipHash: "ip-cfr" }, { outputGate: gate("block") });
  assert.equal(res.action, "failed");
  const row = job(raw);
  assert.equal(row.error_code, "content_blocked");
  assert.notEqual(row.error_message, STALE_RUNNING_GENERATE_MESSAGE, "must not stay re-eligible as stale");
  assert.equal(objects.has(`skins/${JOB}.png`), false);
  assert.equal(used(raw), 0);
});

test("remix with no user text: output moderation result saved with skipped_no_text markers", async () => {
  const { env, objects, raw } = makeEnv();
  insertJob(raw, { status: "running", source: "remix", prompt: null });
  objects.set(`${GENERATED_PREFIX}${JOB}.json`, paramRaw);
  await completeGenerateFromRawIfNeeded(env, job(raw), { ipHash: "ip-cfr" }, { outputGate: gate("allow") });
  const row = job(raw);
  assert.equal(row.output_moderation_verdict, "allow");
  assert.equal(row.has_user_text, 0);
  assert.equal(row.sift_action, "skipped_no_text");
  assert.equal(row.sift_reason_code, "no_user_text");
});

test("stale recovery path: running + raw with output block → counted convertFailed, no skins/, no charge", async () => {
  const { env, objects, raw } = makeEnv();
  insertJob(raw, { status: "running", sift: SIFT });
  objects.set(`${GENERATED_PREFIX}${JOB}.json`, paramRaw);
  const res = await recoverStaleRunningGenerateJobsDetailed(env, Date.parse("2026-12-03T00:00:00.000Z"), {
    outputGate: gate("block"),
  });
  assert.equal(res.convertFailed, 1);
  assert.equal(res.completed, 0);
  assert.equal(res.staleFailed, 0);
  const row = job(raw);
  assert.equal(row.job_status, "failed");
  assert.equal(row.error_code, "content_blocked");
  assert.equal(objects.has(`skins/${JOB}.png`), false);
  assert.equal(used(raw), 0);
});
