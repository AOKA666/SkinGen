import { useState } from "react";
import { track } from "../lib/site-events";

export type FeedbackRating = "up" | "down";
export type FeedbackReason = "not_similar" | "low_detail" | "colors_off" | "other";

export const FEEDBACK_REASONS: ReadonlyArray<{ id: FeedbackReason; label: string }> = [
  { id: "not_similar", label: "Not similar" },
  { id: "low_detail", label: "Low detail" },
  { id: "colors_off", label: "Colors off" },
  { id: "other", label: "Other" },
];

const SAFE_JOB_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

export function safeFeedbackJobId(jobId?: string | null): string | undefined {
  if (typeof jobId !== "string") return undefined;
  const trimmed = jobId.trim();
  if (!trimmed || trimmed.length > 40 || !SAFE_JOB_ID_RE.test(trimmed)) return undefined;
  return trimmed;
}

export function buildFeedbackProps(
  rating: FeedbackRating,
  jobId?: string | null,
): Record<string, string> {
  const safeId = safeFeedbackJobId(jobId);
  return safeId
    ? { rating, moment: "result", job_id: safeId }
    : { rating, moment: "result" };
}

export function buildFeedbackReasonProps(
  reason: FeedbackReason,
  jobId?: string | null,
): Record<string, string> {
  const safeId = safeFeedbackJobId(jobId);
  return safeId
    ? { rating: "down", reason, moment: "result", job_id: safeId }
    : { rating: "down", reason, moment: "result" };
}

type FeedbackStep = "prompt" | "reasons" | "done";

const submittedByJob = new Map<string, Exclude<FeedbackStep, "prompt">>();

function rememberJobStep(jobId: string, next: Exclude<FeedbackStep, "prompt">): void {
  if (!jobId) return;
  if (submittedByJob.size >= 100 && !submittedByJob.has(jobId)) {
    const oldest = submittedByJob.keys().next().value;
    if (oldest !== undefined) submittedByJob.delete(oldest);
  }
  submittedByJob.set(jobId, next);
}

export function resetResultFeedbackForTests(): void {
  submittedByJob.clear();
}

export function ResultFeedback({ jobId }: { jobId: string }) {
  const [step, setStep] = useState<FeedbackStep>(() => submittedByJob.get(jobId) ?? "prompt");

  const onRate = (rating: FeedbackRating) => {
    if (step !== "prompt") return;
    const next: Exclude<FeedbackStep, "prompt"> = rating === "up" ? "done" : "reasons";
    rememberJobStep(jobId, next);
    setStep(next);
    track("result_feedback", buildFeedbackProps(rating, jobId));
  };

  const onReason = (reason: FeedbackReason) => {
    if (step !== "reasons") return;
    rememberJobStep(jobId, "done");
    setStep("done");
    track("result_feedback_reason", buildFeedbackReasonProps(reason, jobId));
  };

  return (
    <div className="result-feedback" role="region" aria-label="Result feedback">
      {step === "prompt" ? (
        <>
          <span className="result-feedback-label">Like this result?</span>
          <div className="result-feedback-actions">
            <button
              type="button"
              className="result-feedback-btn"
              aria-label="Thumbs up — like this result"
              onClick={() => onRate("up")}
            >
              👍
            </button>
            <button
              type="button"
              className="result-feedback-btn"
              aria-label="Thumbs down — dislike this result"
              onClick={() => onRate("down")}
            >
              👎
            </button>
          </div>
        </>
      ) : step === "reasons" ? (
        <>
          <span className="result-feedback-label">What felt off?</span>
          <div className="result-feedback-chips" role="group" aria-label="Optional feedback reason">
            {FEEDBACK_REASONS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="result-feedback-chip"
                onClick={() => onReason(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </>
      ) : (
        <span className="result-feedback-thanks" role="status" aria-live="polite">
          Thanks for the feedback!
        </span>
      )}
    </div>
  );
}
