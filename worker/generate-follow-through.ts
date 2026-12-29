import type { GenerateProgressStage } from "../contracts/types";
import { recordCheck } from "./content-safety/metrics";
import { chargeSuccess, refundSuccess } from "./session";
import { generateLiveSkin, type LiveGenerateInput, userFacingGenerateError } from "./generate-live";
import { persistRelayDiagnostics, relayDiagnosticsFromError } from "./generate-params";
import {
  beginGenerateFollowThrough,
  endGenerateFollowThrough,
  releaseGenerateHourSlotForJob,
} from "./complete-from-raw";
import {
  auditFieldsFromOutput,
  gateSkinBeforeDisplay,
  MSG_OUTPUT_BLOCKED,
  MSG_OUTPUT_FAILED,
  persistJobModeration,
  type ModerationAuditFields,
  type OutputGateDeps,
} from "./content-safety";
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
  jobCreatedAt?: string;
  input: LiveGenerateInput;
  /** Pre-generation Prompt Sift / lexicon audit fields (may be empty for no-text). */
  moderationPre?: ModerationAuditFields;
};

/**
 * After the running job row exists: call the model, persist generated/<job_id>.png
 * first, then convert, call skins/, run output moderation, and mark the job
 * succeeded or failed. Charge only after output moderation allows.
 * Intended to run under ctx.waitUntil so a client disconnect does not leave
 * the row running after the raw is already stored. Does not recordRate.
 */
export type LiveGenerateFollowThroughDeps = {
  generateLiveSkin?: typeof generateLiveSkin;
  outputGate?: OutputGateDeps;
};

const liveProgressStages = new Map<string, GenerateProgressStage>();

export function getLiveJobProgress(jobId: string): GenerateProgressStage | null {
  return liveProgressStages.get(jobId) ?? null;
}

export async function persistJobProgress(
  env: Pick<Env, "DB">,
  jobId: string,
  stage: GenerateProgressStage,
): Promise<void> {
  if (!jobId) return;
  liveProgressStages.set(jobId, stage);
  if (!env.DB) return;
  try {
    await env.DB.prepare(
      `UPDATE jobs SET progress_stage = ?, updated_at = ? WHERE job_id = ? AND job_type = 'generate' AND job_status = 'running'`,
    )
      .bind(stage, new Date().toISOString(), jobId)
      .run();
  } catch {
    // Fail soft if migration 0016 has not been applied yet on a database.
  }
}

export async function runLiveGenerateFollowThrough(
  env: Env,
  args: LiveGenerateFollowThroughArgs,
  deps: LiveGenerateFollowThroughDeps = {},
): Promise<LiveGenerateFollowThroughResult> {
  const { jobId, subjectId, ipHash, chargeQuota, periodStart, jobCreatedAt, input, moderationPre } = args;
  const runModel = deps.generateLiveSkin ?? generateLiveSkin;
  if (!beginGenerateFollowThrough(jobId)) {
    return { action: "failed", message: "in_flight" };
  }
  try {
    try {
      await persistJobProgress(env, jobId, "preparing");
      if (moderationPre) {
        await persistJobModeration(env, jobId, moderationPre);
      }
      const live = await runModel(env, {
        ...input,
        onProgress: async (stage) => {
          await persistJobProgress(env, jobId, stage);
          await input.onProgress?.(stage);
        },
      });
      if (!env.BUCKET) throw new Error("R2 bucket is not bound");

      await persistJobProgress(env, jobId, "reviewing");
      const out = await gateSkinBeforeDisplay(env, live.png, deps.outputGate);
      await recordCheck(env, "output", out.verdict, out.reason, jobId);
      if (moderationPre) {
        await persistJobModeration(env, jobId, auditFieldsFromOutput(moderationPre, out));
      } else {
        await persistJobModeration(env, jobId, {
          has_user_text: 0,
          local_lexicon_version: null,
          local_lexicon_hit: null,
          local_lexicon_categories: null,
          sift_request_id: null,
          sift_action: "skipped_no_text",
          sift_reason_code: "no_user_text",
          sift_matched_categories: null,
          sift_transport: "skipped",
          output_moderation_verdict: out.verdict,
          output_moderation_reason: out.reason,
          output_moderation_at: out.checkedAt,
        });
      }

      if (out.verdict !== "allow") {
        const failedAt = out.checkedAt || new Date().toISOString();
        const message = out.verdict === "block" ? MSG_OUTPUT_BLOCKED : MSG_OUTPUT_FAILED;
        await env.DB.prepare(
          `UPDATE jobs SET job_status = 'failed', error_code = ?, error_message = ?, entitlement_charged = 0, updated_at = ? WHERE job_id = ? AND job_status = 'running'`,
        )
          .bind(out.verdict === "block" ? "content_blocked" : "content_review", message, failedAt, jobId)
          .run();
        if (live.relay) {
          await persistRelayDiagnostics(env, jobId, live.relay);
        }
        await releaseGenerateHourSlotForJob(env, subjectId, jobCreatedAt || failedAt).catch(() => 0);
        return { action: "failed", message };
      }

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
        `UPDATE jobs SET job_status = 'failed', error_code = 'job_failed', error_message = ?, updated_at = ? WHERE job_id = ? AND job_status = 'running'`,
      )
        .bind(message, failedAt, jobId)
        .run();
      await persistRelayDiagnostics(env, jobId, relayDiagnosticsFromError(err));
      await releaseGenerateHourSlotForJob(env, subjectId, jobCreatedAt || failedAt).catch(() => 0);
      return { action: "failed", message };
    }
  } finally {
    liveProgressStages.delete(jobId);
    endGenerateFollowThrough(jobId);
  }
}

/** Exported for tests that simulate a late refund after a mistaken charge. */
export { refundSuccess };
