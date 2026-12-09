import type { Env } from "./types";
import {
  completeGenerateFromRawIfNeeded,
  isEligibleToCompleteFromRaw,
  releaseGenerateHourSlotForJob,
  type CompleteFromRawDeps,
} from "./complete-from-raw";
import { STALE_RUNNING_GENERATE_MESSAGE, STALE_RUNNING_GENERATE_MS } from "./stale-generate";

export { STALE_RUNNING_GENERATE_MESSAGE, STALE_RUNNING_GENERATE_MS };

export type RecoverStaleGenerateResult = {
  staleFailed: number;
  completed: number;
  convertFailed: number;
};

/**
 * Running generate jobs older than the stale window:
 * - if generated/<job_id>.png exists, complete conversion instead of failing;
 * - otherwise mark failed with STALE_RUNNING_GENERATE_MESSAGE and release one
 *   hourly generate slot (no accepted skin). entitlement_charged is unchanged
 *   on the fail path. Historical succeeded rows and already-final failed rows
 *   (other than the later session/job heal of exact stale copy) are not rewritten here.
 */
export async function recoverStaleRunningGenerateJobs(
  env: Env,
  nowMs = Date.now(),
  deps: CompleteFromRawDeps = {},
): Promise<number> {
  const result = await recoverStaleRunningGenerateJobsDetailed(env, nowMs, deps);
  return result.staleFailed + result.completed + result.convertFailed;
}

export async function recoverStaleRunningGenerateJobsDetailed(
  env: Env,
  nowMs = Date.now(),
  deps: CompleteFromRawDeps = {},
): Promise<RecoverStaleGenerateResult> {
  const out: RecoverStaleGenerateResult = { staleFailed: 0, completed: 0, convertFailed: 0 };
  if (!env.DB) return out;
  const now = new Date(nowMs).toISOString();
  const cutoff = new Date(nowMs - STALE_RUNNING_GENERATE_MS).toISOString();
  const listed = await env.DB.prepare(
    `SELECT * FROM jobs
      WHERE job_type = 'generate' AND job_status = 'running' AND updated_at < ?`,
  )
    .bind(cutoff)
    .all<Record<string, unknown>>();
  const rows = (listed && (listed.results || listed)) as Record<string, unknown>[] | undefined;
  const jobs = Array.isArray(rows) ? rows : [];
  for (const row of jobs) {
    if (!isEligibleToCompleteFromRaw(row)) continue;
    const completed = await completeGenerateFromRawIfNeeded(env, row, {}, deps);
    if (completed.action === "succeeded") {
      out.completed += 1;
      continue;
    }
    if (completed.action === "failed") {
      out.convertFailed += 1;
      continue;
    }
    const jobId = String(row.job_id);
    const fail = await env.DB.prepare(
      `UPDATE jobs
          SET job_status = 'failed', error_code = 'job_failed', error_message = ?, updated_at = ?
        WHERE job_id = ? AND job_type = 'generate' AND job_status = 'running'
          AND (output_asset_key IS NULL OR output_asset_key = '')`,
    )
      .bind(STALE_RUNNING_GENERATE_MESSAGE, now, jobId)
      .run();
    const changes = fail?.meta && typeof fail.meta.changes === "number" ? fail.meta.changes : 0;
    if (changes > 0) {
      out.staleFailed += changes;
      await releaseGenerateHourSlotForJob(env, String(row.subject_id || ""), String(row.created_at || ""));
    }
  }
  return out;
}
