import { recordCheck } from "./content-safety/metrics";
import type { GenerateSource, SkinModel } from "../contracts/types";
import { decodePng, encodePng } from "./image-codec";
import { persistFailedModelOutput, userFacingGenerateError, GENERATED_PREFIX } from "./generate-live";
import { RAW_JOB_ID_RE, keyLooksLikeUpload } from "./job-raw";
import { STALE_RUNNING_GENERATE_MESSAGE } from "./stale-generate";
import { convertModelImageToSkin } from "./skin-uv";
import { assembleSkinPng, looksLikeParamRaw, parseParamRaw } from "./generate-params";
import { calendarMonthUtc, chargeSuccess } from "./session";
import { unlimitedGenerationEmails, emailMatchesPreviewUnlimitedAllowlist } from "./preview-unlimited";
import { flag, type Env } from "./types";
import {
  gateSkinBeforeDisplay,
  MSG_OUTPUT_BLOCKED,
  MSG_OUTPUT_FAILED,
  persistOutputModerationResult,
  type OutputGateDeps,
  type OutputModerationResult,
} from "./content-safety";

export type CompleteFromRawAction = "skipped" | "succeeded" | "failed";

export type CompleteFromRawResult = {
  action: CompleteFromRawAction;
  reason?: string;
  row: Record<string, unknown>;
  method?: string;
  charged?: boolean;
  message?: string;
};

export type CompleteFromRawCharge = {
  ipHash?: string | null;
  unlimitedGen?: boolean;
};

export type CompleteFromRawDeps = {
  /** Test hook for the output-moderation gate. Production uses the default DeepSeek-vision gate. */
  outputGate?: OutputGateDeps;
};

/** Same-isolate lock so waitUntil follow-through and complete-from-raw do not convert twice. */
const convertingJobs = new Set<string>();

export function beginGenerateFollowThrough(jobId: string): boolean {
  if (convertingJobs.has(jobId)) return false;
  convertingJobs.add(jobId);
  return true;
}

export function endGenerateFollowThrough(jobId: string): void {
  convertingJobs.delete(jobId);
}

export function isGenerateFollowThroughInFlight(jobId: string): boolean {
  return convertingJobs.has(jobId);
}

/** Legacy PNG raw key for leftover UV-path jobs. Never uploads/ or skins/. */
export function generatedRawKey(jobId: string): string | null {
  if (!RAW_JOB_ID_RE.test(jobId)) return null;
  return `${GENERATED_PREFIX}${jobId}.png`;
}

/** Preferred raw keys: parameter JSON first, then leftover model PNG. Never uploads/ or skins/. */
export function generatedRawKeys(jobId: string): string[] | null {
  if (!RAW_JOB_ID_RE.test(jobId)) return null;
  return [`${GENERATED_PREFIX}${jobId}.json`, `${GENERATED_PREFIX}${jobId}.png`];
}

export function isEligibleToCompleteFromRaw(row: Record<string, unknown> | null | undefined): boolean {
  if (!row) return false;
  if (String(row.job_type || "") !== "generate") return false;
  const id = String(row.job_id || "");
  if (!RAW_JOB_ID_RE.test(id)) return false;
  const out = row.output_asset_key;
  if (typeof out === "string" && out.trim()) return false;
  const status = String(row.job_status || "");
  if (status === "running") return true;
  if (status === "failed" && String(row.error_message || "") === STALE_RUNNING_GENERATE_MESSAGE) return true;
  return false;
}

export async function loadGeneratedRawOnly(
  bucket: R2Bucket | undefined,
  jobId: string,
): Promise<Uint8Array | null> {
  const keys = generatedRawKeys(jobId);
  if (!bucket || !keys) return null;
  for (const key of keys) {
    if (keyLooksLikeUpload(key) || key.startsWith("uploads/") || key.startsWith("skins/") || key.startsWith("failed-generated/")) {
      continue;
    }
    const obj = await bucket.get(key);
    if (obj) return new Uint8Array(await obj.arrayBuffer());
  }
  return null;
}

export function shouldChargeCompletedGenerate(
  env: Env,
  row: Record<string, unknown>,
  unlimitedGen: boolean,
): boolean {
  if (unlimitedGen) return false;
  if (Number(row.entitlement_charged) || row.entitlement_charged === true) return false;
  const source = row.source as GenerateSource | null;
  const consumes = source !== "remix" || flag(env, "REMIX_CONSUMES_QUOTA", true);
  return Boolean(consumes);
}

function skinModelOf(row: Record<string, unknown>): SkinModel {
  return row.model === "slim" ? "slim" : "classic";
}

function preferPackForJob(row: Record<string, unknown>): boolean {
  const source = String(row.source || "");
  // Match the live generate path: text and image prefer packing only as a last resort;
  // convertModelImageToSkin still accepts an official UV first (v47 gates).
  return source === "text" || source === "image";
}

async function resolveUnlimitedAndIp(
  env: Env,
  subjectId: string,
  provided?: CompleteFromRawCharge,
): Promise<{ unlimitedGen: boolean; ipHash: string | null }> {
  let unlimitedGen = Boolean(provided?.unlimitedGen);
  let ipHash = provided?.ipHash ?? null;
  if ((provided?.unlimitedGen === undefined || !ipHash) && env.DB) {
    try {
      const subject = await env.DB.prepare(
        `SELECT s.subject_type AS subject_type, s.ip_hash AS ip_hash, u.email AS email
           FROM subjects s
           LEFT JOIN users u ON u.user_id = s.subject_id
          WHERE s.subject_id = ?`,
      )
        .bind(subjectId)
        .first<{ subject_type: string | null; ip_hash: string | null; email: string | null }>();
      if (subject) {
        if (!ipHash) ipHash = subject.ip_hash || null;
        if (provided?.unlimitedGen === undefined) {
          unlimitedGen =
            subject.subject_type === "user" &&
            emailMatchesPreviewUnlimitedAllowlist(unlimitedGenerationEmails(env), subject.email);
        }
      }
    } catch {
      // Leave provided flags as-is. Do not log subject or email.
    }
  }
  return { unlimitedGen, ipHash };
}

/**
 * If this generate has no accepted skin and generated/<job_id>.json or .png exists,
 * finish conversion with the current v47 gates, write skins/<job_id>.png,
 * set conversion_method, and mark succeeded. Does not overwrite the raw,
 * does not read uploads/, and does not recordRate.
 */
export async function completeGenerateFromRawIfNeeded(
  env: Env,
  row: Record<string, unknown>,
  charge: CompleteFromRawCharge = {},
  deps: CompleteFromRawDeps = {},
): Promise<CompleteFromRawResult> {
  if (!isEligibleToCompleteFromRaw(row)) {
    return { action: "skipped", reason: "not_eligible", row };
  }
  const jobId = String(row.job_id);
  if (!beginGenerateFollowThrough(jobId)) {
    return { action: "skipped", reason: "in_flight", row };
  }
  try {
  if (row.job_status === "failed" && await env.DB.prepare(
    "SELECT 1 FROM emerald_ledger WHERE idempotency_key = ?",
  ).bind("restore:" + jobId).first()) {
    return { action: "skipped", reason: "already_finalized", row };
  }
  const raw = await loadGeneratedRawOnly(env.BUCKET, jobId);
  if (!raw) {
    return { action: "skipped", reason: "no_generated_raw", row };
  }

  const model = skinModelOf(row);
  const preferPack = preferPackForJob(row);
  let png: Uint8Array;
  let method: string;
  let assembledModel: "classic" | "slim" | null = null;
  try {
    if (looksLikeParamRaw(raw)) {
      const spec = parseParamRaw(raw);
      if (!spec) {
        const message = "The stored skin parameters could not be read.";
        const failed = await markGenerateFailed(env, jobId, message);
        return { action: "failed", row: failed || row, message };
      }
      const assembled = assembleSkinPng(spec);
      png = assembled.png;
      method = "param";
      assembledModel = spec.slim ? "slim" : "classic";
    } else {
      const generated = decodePng(raw);
      try {
        const converted = convertModelImageToSkin(generated, model, null, { preferPack });
        png = encodePng(converted.skin);
        method = converted.method;
      } catch (err) {
        await persistFailedModelOutput(env.BUCKET, jobId, generated, err);
        const message = userFacingGenerateError(err);
        const failed = await markGenerateFailed(env, jobId, message);
        return { action: "failed", row: failed || row, message };
      }
    }
  } catch (err) {
    const message = userFacingGenerateError(err);
    const failed = await markGenerateFailed(env, jobId, message);
    return { action: "failed", row: failed || row, message };
  }

  const assetKey = `skins/${jobId}.png`;
  if (!env.BUCKET) {
    return { action: "skipped", reason: "no_bucket", row };
  }

  // Output moderation of the final 64×64 skin BEFORE writing skins/, marking
  // succeeded, or charging. This recovery path (job polling, session, stale
  // recovery) can run on another isolate while the follow-through is still
  // moderating, so it must apply the same gate. Fail closed.
  const noUserText = !(typeof row.prompt === "string" && row.prompt.trim());
  let out: OutputModerationResult;
  try {
    out = await gateSkinBeforeDisplay(env, png, deps.outputGate);
  } catch {
    out = { verdict: "failed", reason: "moderation_error", model: null, checkedAt: new Date().toISOString() };
  }
  await recordCheck(env, "output", out.verdict, out.reason, jobId);
  await persistOutputModerationResult(env, jobId, out, { noUserText });
  if (out.verdict !== "allow") {
    const message = out.verdict === "block" ? MSG_OUTPUT_BLOCKED : MSG_OUTPUT_FAILED;
    const code = out.verdict === "block" ? "content_blocked" : "content_review";
    const failed = await markGenerateFailed(env, jobId, message, code);
    return { action: "failed", reason: "output_moderation", row: failed || row, message };
  }

  await env.BUCKET.put(assetKey, png, { httpMetadata: { contentType: "image/png" } });

  const subjectId = String(row.subject_id || "");
  const { unlimitedGen, ipHash } = await resolveUnlimitedAndIp(env, subjectId, charge);
  const debit = await env.DB.prepare("SELECT 1 FROM emerald_ledger WHERE idempotency_key = ?")
    .bind("generate:" + jobId).first();
  const willCharge = !debit && shouldChargeCompletedGenerate(env, row, unlimitedGen);
  const now = new Date().toISOString();
  const updated = await env.DB.prepare(
    `UPDATE jobs
        SET job_status = 'succeeded',
            entitlement_charged = ?,
            output_asset_key = ?,
            conversion_method = ?,
            error_code = NULL,
            error_message = NULL,
            updated_at = ?
      WHERE job_id = ?
        AND job_type = 'generate'
        AND (output_asset_key IS NULL OR output_asset_key = '')
        AND (
          job_status = 'running'
          OR (job_status = 'failed' AND error_message = ?
              AND NOT EXISTS (SELECT 1 FROM emerald_ledger WHERE idempotency_key = 'restore:' || jobs.job_id))
        )`,
  )
    .bind(willCharge ? 1 : Number(row.entitlement_charged) ? 1 : 0, assetKey, method, now, jobId, STALE_RUNNING_GENERATE_MESSAGE)
    .run();
  const changes = updated?.meta && typeof updated.meta.changes === "number" ? updated.meta.changes : 0;
  if (changes > 0 && assembledModel) {
    await env.DB.prepare(`UPDATE jobs SET model = ? WHERE job_id = ? AND job_type = 'generate'`).bind(assembledModel, jobId).run();
  }
  const saved =
    (await env.DB.prepare(`SELECT * FROM jobs WHERE job_id = ?`).bind(jobId).first<Record<string, unknown>>()) || row;
  if (changes === 0) {
    return { action: "skipped", reason: "already_finalized", row: saved };
  }
  if (willCharge && subjectId) {
    const periodStart =
      (await loadPeriodStart(env, subjectId)) || calendarMonthUtc().start;
    if (ipHash) {
      await chargeSuccess(env, subjectId, ipHash, periodStart, now);
    } else {
      await env.DB.prepare(
        `UPDATE entitlements SET gen_success_used = gen_success_used + 1, updated_at = ? WHERE subject_id = ?`,
      )
        .bind(now, subjectId)
        .run();
    }
  }
  return { action: "succeeded", row: saved, method, charged: willCharge };
  } finally {
    endGenerateFollowThrough(jobId);
  }
}


async function markGenerateFailed(
  env: Env,
  jobId: string,
  message: string,
  code: "job_failed" | "content_blocked" | "content_review" = "job_failed",
): Promise<Record<string, unknown> | null> {
  if (!env.DB) return null;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE jobs
        SET job_status = 'failed', error_code = ?, error_message = ?, updated_at = ?
      WHERE job_id = ?
        AND job_type = 'generate'
        AND (output_asset_key IS NULL OR output_asset_key = '')`,
  )
    .bind(code, message, now, jobId)
    .run();
  return (await env.DB.prepare(`SELECT * FROM jobs WHERE job_id = ?`).bind(jobId).first<Record<string, unknown>>()) || null;
}

async function loadPeriodStart(env: Env, subjectId: string): Promise<string | null> {
  if (!env.DB) return null;
  try {
    const row = await env.DB.prepare(`SELECT period_start FROM entitlements WHERE subject_id = ?`)
      .bind(subjectId)
      .first<{ period_start: string }>();
    return row?.period_start ?? null;
  } catch {
    return null;
  }
}

/**
 * Drop one generate hour-slot for a stale/interrupted failure that never produced a skin.
 * Does not run on a complete-from-raw success (that attempt succeeded). Does not recordRate.
 */
export async function releaseGenerateHourSlotForJob(
  env: Env,
  subjectId: string,
  jobCreatedAt: string,
): Promise<number> {
  if (!env.DB || !subjectId || !jobCreatedAt) return 0;
  const start = new Date(Date.parse(jobCreatedAt) - 2000).toISOString();
  const end = new Date(Date.parse(jobCreatedAt) + 15_000).toISOString();
  const result = await env.DB.prepare(
    `DELETE FROM rate_events
      WHERE id = (
        SELECT id FROM rate_events
         WHERE subject_id = ? AND kind = 'generate' AND created_at >= ? AND created_at <= ?
         ORDER BY created_at DESC
         LIMIT 1
      )`,
  )
    .bind(subjectId, start, end)
    .run();
  return result?.meta && typeof result.meta.changes === "number" ? result.meta.changes : 0;
}
