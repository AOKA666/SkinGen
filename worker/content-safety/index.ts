/**
 * Content-safety orchestration: local lexicon → Waffo Prompt Sift (when text)
 * → (generation) → output moderation before display/charge.
 */

import type { Env } from "../types";
import { scanLocalLexicon, LOCAL_LEXICON_VERSION, type LexiconHit } from "./lexicon";
import {
  hasWaffoCredentials,
  scanPromptWithWaffo,
  siftRejectToApi,
  MSG_CONTENT_BLOCKED,
  MSG_CONTENT_REVIEW,
  type WaffoSiftVerdict,
  type ScanPromptDeps,
} from "./waffo-prompt-sift";
import {
  moderateSkinOutput,
  MSG_OUTPUT_BLOCKED,
  MSG_OUTPUT_FAILED,
  type OutputModerationResult,
  type OutputModerationDeps,
} from "./output-moderation";

export {
  LOCAL_LEXICON_VERSION,
  scanLocalLexicon,
  hasWaffoCredentials,
  scanPromptWithWaffo,
  siftRejectToApi,
  moderateSkinOutput,
  MSG_CONTENT_BLOCKED,
  MSG_CONTENT_REVIEW,
  MSG_OUTPUT_BLOCKED,
  MSG_OUTPUT_FAILED,
};
export type { OutputModerationResult } from "./output-moderation";
export type { SoftNotice };

export const MSG_COPYRIGHT_SOFT_NOTICE =
  "This description may reference third-party copyrighted characters. Generation continues — please use the result for personal, non-commercial use only.";

export type SoftNotice = {
  kind: "copyright";
  message: string;
};

/** True when every matched category is copyright/IP (never blocks generation). */
function copyrightOnly(categories: readonly string[]): boolean {
  return categories.length > 0 && categories.every((c) => c === "copyright");
}

export type PreGenerateSafety = {
  /** True when the request includes user text that must be screened. */
  hasUserText: boolean;
  allowed: boolean;
  /** Non-blocking notice (e.g. copyright lexicon/sift match); never interrupts the flow. */
  softNotice?: SoftNotice;
  lexicon: LexiconHit;
  sift: WaffoSiftVerdict | null;
  /** When hasUserText is false: Prompt Sift was skipped. */
  siftSkippedReason: "no_user_text" | null;
  reject?: {
    status: number;
    code: "content_blocked" | "content_review";
    message: string;
  };
};

export type PreGenerateDeps = {
  sift?: ScanPromptDeps;
};

/**
 * Screen user text before generating. Remix / image-without-caption → no Prompt Sift.
 * Local lexicon always runs when text is present. Missing Waffo credentials → fail-closed
 * (not forged allow).
 */
export async function screenPromptBeforeGenerate(
  env: Env,
  prompt: string,
  deps: PreGenerateDeps = {},
): Promise<PreGenerateSafety> {
  const text = String(prompt || "").trim();
  if (!text) {
    return {
      hasUserText: false,
      allowed: true,
      lexicon: scanLocalLexicon(""),
      sift: null,
      siftSkippedReason: "no_user_text",
    };
  }

  const lexicon = scanLocalLexicon(text);
  // Copyright/IP matches never block generation: continue with a soft notice.
  // content_blocked stays reserved for genuine safety categories.
  if (lexicon.hit && !copyrightOnly(lexicon.categories)) {
    return {
      hasUserText: true,
      allowed: false,
      lexicon,
      sift: null,
      siftSkippedReason: null,
      reject: { status: 400, code: "content_blocked", message: MSG_CONTENT_BLOCKED },
    };
  }

  const sift = await scanPromptWithWaffo(env, { prompt: text, locale: "en", semantic: "enforce" }, deps.sift);
  // Sift verdicts that flag only copyright/IP categories also never block.
  if (sift.action !== "allow" && !copyrightOnly(sift.matchedCategories)) {
    return {
      hasUserText: true,
      allowed: false,
      lexicon,
      sift,
      siftSkippedReason: null,
      reject: siftRejectToApi(sift),
    };
  }

  const softNotice: SoftNotice | undefined =
    lexicon.categories.some((c) => c === "copyright") || copyrightOnly(sift.matchedCategories)
      ? { kind: "copyright", message: MSG_COPYRIGHT_SOFT_NOTICE }
      : undefined;
  return {
    hasUserText: true,
    allowed: true,
    softNotice,
    lexicon,
    sift,
    siftSkippedReason: null,
  };
}

export type ModerationAuditFields = {
  has_user_text: number;
  local_lexicon_version: string | null;
  local_lexicon_hit: number | null;
  local_lexicon_categories: string | null;
  sift_request_id: string | null;
  sift_action: string | null;
  sift_reason_code: string | null;
  sift_matched_categories: string | null;
  sift_transport: string | null;
  output_moderation_verdict: string | null;
  output_moderation_reason: string | null;
  output_moderation_at: string | null;
};

export function auditFieldsFromPre(pre: PreGenerateSafety): ModerationAuditFields {
  return {
    has_user_text: pre.hasUserText ? 1 : 0,
    local_lexicon_version: pre.lexicon.version,
    local_lexicon_hit: pre.hasUserText ? (pre.lexicon.hit ? 1 : 0) : null,
    local_lexicon_categories: pre.hasUserText
      ? JSON.stringify(pre.lexicon.hit ? pre.lexicon.categories : [])
      : null,
    sift_request_id: pre.sift?.requestId ?? null,
    sift_action: pre.sift?.action ?? (pre.siftSkippedReason === "no_user_text" ? "skipped_no_text" : null),
    sift_reason_code: pre.sift?.reasonCode ?? (pre.siftSkippedReason === "no_user_text" ? "no_user_text" : null),
    sift_matched_categories: pre.sift ? JSON.stringify(pre.sift.matchedCategories) : null,
    sift_transport: pre.sift?.transport ?? (pre.siftSkippedReason === "no_user_text" ? "skipped" : null),
    output_moderation_verdict: null,
    output_moderation_reason: null,
    output_moderation_at: null,
  };
}

export function auditFieldsFromOutput(
  base: ModerationAuditFields,
  out: OutputModerationResult,
): ModerationAuditFields {
  return {
    ...base,
    output_moderation_verdict: out.verdict,
    output_moderation_reason: out.reason,
    output_moderation_at: out.checkedAt,
  };
}

export async function persistJobModeration(
  env: Env,
  jobId: string,
  fields: ModerationAuditFields,
): Promise<void> {
  await env.DB.prepare(
    `UPDATE jobs SET
       has_user_text = ?,
       local_lexicon_version = ?,
       local_lexicon_hit = ?,
       local_lexicon_categories = ?,
       sift_request_id = ?,
       sift_action = ?,
       sift_reason_code = ?,
       sift_matched_categories = ?,
       sift_transport = ?,
       output_moderation_verdict = ?,
       output_moderation_reason = ?,
       output_moderation_at = ?
     WHERE job_id = ?`,
  )
    .bind(
      fields.has_user_text,
      fields.local_lexicon_version,
      fields.local_lexicon_hit,
      fields.local_lexicon_categories,
      fields.sift_request_id,
      fields.sift_action,
      fields.sift_reason_code,
      fields.sift_matched_categories,
      fields.sift_transport,
      fields.output_moderation_verdict,
      fields.output_moderation_reason,
      fields.output_moderation_at,
      jobId,
    )
    .run();
}

export type OutputGateDeps = OutputModerationDeps & {
  moderate?: typeof moderateSkinOutput;
};

/**
 * Gate a finished skin PNG. On block/failed: caller must not display and must not charge
 * (or must refund if already charged).
 */
export async function gateSkinBeforeDisplay(
  env: Env,
  png: Uint8Array,
  deps: OutputGateDeps = {},
): Promise<OutputModerationResult> {
  const run = deps.moderate ?? moderateSkinOutput;
  return run(env, png, deps);
}

/**
 * Record only the output-moderation result for a job (e.g. complete-from-raw recovery).
 * Prompt Sift / lexicon columns are never overwritten when they already hold a value:
 * each pre-generation column uses COALESCE(existing, new). For jobs with no user text,
 * the "skipped_no_text" markers are filled in only if those columns are still NULL.
 */
export async function persistOutputModerationResult(
  env: Env,
  jobId: string,
  out: OutputModerationResult,
  opts: { noUserText: boolean },
): Promise<void> {
  const noText = opts.noUserText;
  await env.DB.prepare(
    `UPDATE jobs SET
       output_moderation_verdict = ?,
       output_moderation_reason = ?,
       output_moderation_at = ?,
       has_user_text = COALESCE(has_user_text, ?),
       sift_action = COALESCE(sift_action, ?),
       sift_reason_code = COALESCE(sift_reason_code, ?),
       sift_transport = COALESCE(sift_transport, ?)
     WHERE job_id = ?`,
  )
    .bind(
      out.verdict,
      out.reason,
      out.checkedAt,
      noText ? 0 : null,
      noText ? "skipped_no_text" : null,
      noText ? "no_user_text" : null,
      noText ? "skipped" : null,
      jobId,
    )
    .run();
}
