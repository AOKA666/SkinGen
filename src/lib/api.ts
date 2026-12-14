import type {
  ApiErrorBody,
  ContactSuccess,
  Entitlement,
  ExportSuccess,
  GenerateSuccess,
  JobStatusSuccess,
  LogoutSuccess,
  SessionResponse,
  SkinModel,
} from "@contracts/types";

import { reasonCode, track, trackJobOutcome } from "./site-events";

export class ApiError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const SERVICE_INTERRUPTED_MESSAGE = "The service was interrupted. Please try again in a moment.";

export const API_ERROR_MESSAGES: Record<string, string> = {
  quota_exceeded: "You have used all available generations for this period.",
  rate_limited: "Too many requests were made. Please wait a moment and try again.",
  invalid_input: "Some of the submitted information is invalid. Please check it and try again.",
  payload_too_large: "The uploaded file is too large. Choose a smaller file and try again.",
  unsupported_media: "This file type is not supported. Choose a PNG, JPEG, or WebP image.",
  concurrent_limit: "A generation is already in progress.",
  payments_closed: "Checkout is currently unavailable.",
  not_found: "The requested item could not be found.",
  job_failed: "The job could not be completed. Please try again.",
  job_not_ready: "The file is not ready yet. Please try again in a moment.",
  auth_not_available: "Sign-in is temporarily unavailable. You can continue as a guest.",
  auth_not_configured: "Optional Google sign-in is temporarily unavailable. You can still continue as a guest.",
  auth_failed: "Google sign-in did not complete. You can try again, or continue as a guest.",
  invalid_oauth_state: "That sign-in link expired or was not valid. You can try again, or continue as a guest.",
  internal_error: "Something went wrong. Please try again in a moment.",
  content_blocked: "This request cannot be processed. Please revise the description or image and try again.",
  content_review: "This request cannot be processed. Please revise the description or image and try again.",
  auth_required: "Please sign in to continue.",
  payments_not_configured: "Checkout is currently unavailable.",
  checkout_unavailable: "Checkout could not be started. Please try again in a moment.",
};

function isEnglishText(value: string): boolean {
  return !/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/u.test(value);
}

export function apiErrorMessage(code: string, message?: string | null): string {
  const fallback = API_ERROR_MESSAGES[code] || "Something went wrong. Please try again in a moment.";
  if (!message || !isEnglishText(message)) return fallback;
  return message;
}

export function safeVisitorErrorMessage(error: unknown, fallback = "Something went wrong. Please try again in a moment."): string {
  if (error instanceof ApiError) return apiErrorMessage(error.code, error.message);
  if (error instanceof Error && isEnglishText(error.message)) return error.message;
  return fallback;
}

export async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    throw new ApiError(res.status || 502, "service_interrupted", SERVICE_INTERRUPTED_MESSAGE);
  }
  const failed = !res.ok || (typeof data === "object" && data !== null && "ok" in data && (data as { ok: boolean }).ok === false);
  if (failed) {
    const err = data as ApiErrorBody;
    const code = err.error?.code || "internal_error";
    throw new ApiError(res.status, code, apiErrorMessage(code, err.error?.message), err.error?.details);
  }
  return data as T;
}

export async function getSession(): Promise<SessionResponse> {
  return parse<SessionResponse>(await fetch("/api/session", { credentials: "same-origin" }));
}

export async function logoutSession(): Promise<LogoutSuccess> {
  return parse<LogoutSuccess>(
    await fetch("/api/logout", { method: "POST", credentials: "same-origin" }),
  );
}

export async function generateSkin(opts: {
  prompt?: string;
  file?: File | null;
  model: SkinModel;
  source: "text" | "image" | "remix";
  lookId?: string;
}): Promise<GenerateSuccess> {
  // task_start: the visitor starts the core action, at the moment it starts.
  track("task_start", { source: opts.source, model: opts.model });
  const form = new FormData();
  if (opts.prompt) form.set("prompt", opts.prompt);
  form.set("model", opts.model);
  form.set("source", opts.source);
  if (opts.lookId) form.set("look_id", opts.lookId);
  if (opts.file) form.set("image", opts.file);
  try {
    const data = await parse<GenerateSuccess>(
      await fetch("/api/generate", { method: "POST", body: form, credentials: "same-origin" }),
    );
    // The job may already be succeeded (stub) or still running (live poll).
    trackJobOutcome(data);
    return data;
  } catch (err) {
    // task_error carries only the site's own short code, never the error text.
    track("task_error", { reason: err instanceof ApiError ? reasonCode(err.code) : "timeout" });
    throw err;
  }
}

export async function getJob(jobId: string): Promise<JobStatusSuccess> {
  const data = await parse<JobStatusSuccess>(
    await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { credentials: "same-origin" }),
  );
  // task_complete / task_error once per job, when the outcome actually exists.
  trackJobOutcome(data);
  return data;
}

export function jobRawUrl(jobId: string): string {
  return `/api/jobs/${encodeURIComponent(jobId)}/raw`;
}

export async function requestExport(opts: {
  format: "png" | "mcpack";
  jobId?: string;
  model?: SkinModel;
  pngBase64?: string;
}): Promise<ExportSuccess> {
  const data = await parse<ExportSuccess>(
    await fetch("/api/export", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        format: opts.format,
        job_id: opts.jobId,
        model: opts.model,
        png_base64: opts.pngBase64,
      }),
    }),
  );
  // export: the moment the result is produced and downloadable.
  track("export", { format: opts.format });
  return data;
}

export async function sendContact(opts: {
  email: string;
  message: string;
  topic?: "support" | "complaint" | "waitlist";
}): Promise<ContactSuccess> {
  return parse<ContactSuccess>(
    await fetch("/api/contact", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(opts),
    }),
  );
}

export function isQuota(err: unknown): boolean {
  return err instanceof ApiError && err.code === "quota_exceeded";
}

export type { Entitlement };
