import { chargeSuccess } from "./session";
import { generateLiveSkin, type LiveGenerateInput, userFacingGenerateError } from "./generate-live";
import { persistRelayDiagnostics, relayDiagnosticsFromError } from "./generate-params";
import { beginGenerateFollowThrough, endGenerateFollowThrough } from "./complete-from-raw";
import type { Env } from "./types";

export type LiveGenerateFollowThroughResult = {
  action: "succeeded" | "failed";
  method?: string;
  model_id?: string;
  usage?: import("./generate-live").ImageUsage;
  fallback?: boolean;
  message?: string;
};

export type LiveGenerateFollowThroughArgs = {
  jobId: string;
  subjectId: string;
  ipHash: string;
  chargeQuota: boolean;
  periodStart: string;
  input: LiveGenerateInput;
};

/**
 * After the running job row exists: call the model, persist generated/<job_id>.png
 * first, then convert, write skins/, and mark the job succeeded or failed.
 * Intended to run under ctx.waitUntil so a client disconnect does not leave
 * the row running after the raw is already stored. Does not recordRate.
 */
export type LiveGenerateFollowThroughDeps = {
  generateLiveSkin?: typeof generateLiveSkin;
};

export async function runLiveGenerateFollowThrough(
  env: Env,
  args: LiveGenerateFollowThroughArgs,
  deps: LiveGenerateFollowThroughDeps = {},
): Promise<LiveGenerateFollowThroughResult> {
  const { jobId, subjectId, ipHash, chargeQuota, periodStart, input } = args;
  const runModel = deps.generateLiveSkin ?? generateLiveSkin;
  if (!beginGenerateFollowThrough(jobId)) {
    return { action: "failed", message: "in_flight" };
  }
  try {
    try {
      const live = await runModel(env, input);
      if (!env.BUCKET) throw new Error("R2 bucket is not bound");
      const assetKey = `skins/${jobId}.png`;
      await env.BUCKET.put(assetKey, live.png, { httpMetadata: { contentType: "image/png" } });
      const done = new Date().toISOString();
      const updated = await env.DB.prepare(
        `UPDATE jobs
            SET job_status = 'succeeded', entitlement_charged = ?, output_asset_key = ?, conversion_method = ?, updated_at = ?
          WHERE job_id = ?
            AND job_type = 'generate'
            AND job_status = 'running'
            AND (output_asset_key IS NULL OR output_asset_key = '')`,
      )
        .bind(chargeQuota ? 1 : 0, assetKey, live.method, done, jobId)
        .run();
      const changes = updated?.meta && typeof updated.meta.changes === "number" ? updated.meta.changes : 0;
      if (changes > 0 && live.skin_model) {
        await env.DB.prepare(`UPDATE jobs SET model = ? WHERE job_id = ? AND job_type = 'generate'`).bind(live.skin_model, jobId).run();
      }
      if (chargeQuota && changes > 0) {
        await chargeSuccess(env, subjectId, ipHash, periodStart, done);
      }
      if (live.relay) {
        await persistRelayDiagnostics(env, jobId, live.relay);
      }
      if (changes === 0) {
        return { action: "succeeded", method: live.method, model_id: live.model_id, usage: live.usage, fallback: live.fallback };
      }
      return {
        action: "succeeded",
        method: live.method,
        model_id: live.model_id,
        usage: live.usage,
        fallback: live.fallback,
      };
    } catch (err) {
      const failedAt = new Date().toISOString();
      const message = userFacingGenerateError(err);
      await env.DB.prepare(
        `UPDATE jobs SET job_status = 'failed', error_code = 'job_failed', error_message = ?, updated_at = ? WHERE job_id = ?`,
      )
        .bind(message, failedAt, jobId)
        .run();
      await persistRelayDiagnostics(env, jobId, relayDiagnosticsFromError(err));
      return { action: "failed", message };
    }
  } finally {
    endGenerateFollowThrough(jobId);
  }
}

