import assert from "node:assert/strict";
import test from "node:test";
import type { Env } from "../worker/types.ts";
import {
  STALE_RUNNING_GENERATE_MESSAGE,
  STALE_RUNNING_GENERATE_MS,
  recoverStaleRunningGenerateJobs,
} from "../worker/jobs-stale.ts";

test("stale running generate recovery updates only old running rows and does not touch entitlement_charged", async () => {
  assert.equal(STALE_RUNNING_GENERATE_MS, 240_000);
  const jobId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const subjectId = "subject-stale-window";
  const nowMs = Date.parse("2026-11-26T03:41:00.000Z");
  const old = new Date(nowMs - STALE_RUNNING_GENERATE_MS - 1000).toISOString();
  const row = {
    job_id: jobId,
    subject_id: subjectId,
    job_type: "generate",
    job_status: "running",
    entitlement_charged: 0,
    output_asset_key: null,
    raw_asset_url: null,
    error_message: null,
    created_at: old,
    updated_at: old,
  };
  const sqls: string[] = [];
  const binds: unknown[][] = [];
  const env = {
    BUCKET: {
      async get(key: string) {
        if (key.startsWith("uploads/")) throw new Error("must not read uploads/");
        return null;
      },
    },
    DB: {
      prepare(sql: string) {
        sqls.push(sql);
        return {
          bind(...args: unknown[]) {
            binds.push(args);
            return {
              async all() {
                return { results: [row] };
              },
              async first() {
                return row;
              },
              async run() {
                if (/job_status = 'failed'/.test(sql)) {
                  row.job_status = "failed";
                  row.error_message = args[0] as string;
                  return { meta: { changes: 1 } };
                }
                if (/DELETE FROM rate_events/.test(sql)) {
                  return { meta: { changes: 0 } };
                }
                return { meta: { changes: 0 } };
              },
            };
          },
        };
      },
    },
  } as unknown as Env;

  const changes = await recoverStaleRunningGenerateJobs(env, nowMs);
  assert.equal(changes, 1);
  assert.ok(sqls.some((s) => /job_type = 'generate'/.test(s) && /job_status = 'running'/.test(s)));
  assert.ok(sqls.some((s) => /error_message = \?/.test(s) && /job_status = 'failed'/.test(s)));
  assert.ok(sqls.every((s) => !/entitlement_charged/.test(s)));
  const failBind = binds.find((b) => b[0] === STALE_RUNNING_GENERATE_MESSAGE);
  assert.ok(failBind);
  assert.equal(failBind![1], "2026-11-26T03:41:00.000Z");
  assert.equal(row.entitlement_charged, 0);
  assert.equal(row.error_message, STALE_RUNNING_GENERATE_MESSAGE);
});
