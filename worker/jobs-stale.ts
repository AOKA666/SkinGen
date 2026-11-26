import type { Env } from "./types";

/**
 * Recover generate jobs left `running` when the isolate is killed before `catch` can run.
 * Must be longer than `COMPAT_REQUEST_TIMEOUT_MS` (180s) so a live gateway call is not
 * marked failed while it is still in flight. 240s is 180s plus a 60s slack.
 * Only `running` generate rows older than this threshold are updated; entitlement_charged
 * is left unchanged. Historical failed/succeeded rows are not rewritten.
 */
export const STALE_RUNNING_GENERATE_MS = 240_000;
export const STALE_RUNNING_GENERATE_MESSAGE = "This generate did not finish. You can try again.";

export async function recoverStaleRunningGenerateJobs(env: Env, nowMs = Date.now()): Promise<number> {
  if (!env.DB) return 0;
  const now = new Date(nowMs).toISOString();
  const cutoff = new Date(nowMs - STALE_RUNNING_GENERATE_MS).toISOString();
  const result = await env.DB.prepare(
    `UPDATE jobs
        SET job_status = 'failed', error_code = 'job_failed', error_message = ?, updated_at = ?
      WHERE job_type = 'generate' AND job_status = 'running' AND updated_at < ?`,
  )
    .bind(STALE_RUNNING_GENERATE_MESSAGE, now, cutoff)
    .run();
  const changes = result?.meta && typeof result.meta.changes === "number" ? result.meta.changes : 0;
  return changes;
}
