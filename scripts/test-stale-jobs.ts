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
  const binds: unknown[][] = [];
  const sqls: string[] = [];
  const env = {
    DB: {
      prepare(sql: string) {
        sqls.push(sql);
        return {
          bind(...args: unknown[]) {
            binds.push(args);
            return {
              async run() {
                return { meta: { changes: 1 } };
              },
            };
          },
        };
      },
    },
  } as unknown as Env;

  const nowMs = Date.parse("2026-11-26T03:41:00.000Z");
  const changes = await recoverStaleRunningGenerateJobs(env, nowMs);
  assert.equal(changes, 1);
  assert.equal(sqls.length, 1);
  assert.match(sqls[0], /job_type = 'generate'/);
  assert.match(sqls[0], /job_status = 'running'/);
  assert.doesNotMatch(sqls[0], /entitlement_charged/);
  assert.equal(binds[0][0], STALE_RUNNING_GENERATE_MESSAGE);
  assert.equal(binds[0][1], "2026-11-26T03:41:00.000Z");
  assert.equal(binds[0][2], new Date(nowMs - STALE_RUNNING_GENERATE_MS).toISOString());
});
