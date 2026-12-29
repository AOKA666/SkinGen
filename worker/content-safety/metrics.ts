import { recordWorkerEvent } from "../analytics-events";
import type { Env } from "../types";

type Stage = "prompt" | "upload" | "output" | "configuration";
type Result = "allow" | "block" | "review" | "failed";
const names = {
  allow: "safety_check_passed",
  block: "safety_check_blocked",
  review: "safety_check_review",
  failed: "safety_check_failed",
} as const;

// Count checks, including recovery attempts. Never persist free-form provider text.
export async function recordCheck(env: Env, stage: Stage, result: Result, detail?: string | null, jobId?: string) {
  const reason = result !== "failed" ? result :
    detail && /^(vision_unavailable|timeout|network_error|network|unparseable|missing_credentials|invalid_response|http_error|http_[0-9]{3}|moderation_error)$/.test(detail)
      ? detail : "unknown";
  try {
    await recordWorkerEvent(env, {
      name: names[result],
      path: "/api/generate",
      props: { stage, reason, ...(result === "failed" && jobId ? { job_id: jobId } : {}) },
    });
  } catch {
    console.warn("safety_metric_write_failed", stage, result);
  }
}
