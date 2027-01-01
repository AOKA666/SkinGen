import type {
  ApiErrorBody,
  ContactSuccess,
  Entitlement,
  ExportSuccess,
  GenerateMode,
  GenerateSuccess,
  GemBalance,
  InsufficientGemsDetails,
  JobStatusSuccess,
  LogoutSuccess,
  SessionResponse,
  SkinModel,
} from "@contracts/types";
import {
  INSUFFICIENT_GEMS,
  QUOTA_EXHAUSTED,
  SIGN_IN_GEM_GRANT_AMOUNT,
} from "@contracts/types";

import { notifyGemGranted, notifyGemsShort, reasonCode, setAnalyticsExcluded, track, trackJobOutcome } from "./site-events";
import type { SkinStyleId } from "@shared/skin-styles";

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
  quota_exhausted: "You have used all available generations for this period.",
  guest_quota_exceeded:
    "You have used this month’s free guest generation. Your first Google sign-in includes 1 free Emerald. You can also buy more Emeralds.",
  guest_ip_quota_exceeded:
    "This network has used its free generation for this month. Your first Google sign-in includes 1 free Emerald. You can also buy more Emeralds.",
  guest_ai_budget_paused:
    "Free guest AI generation has reached today's daily limit and will resume tomorrow (UTC). Editing and downloading remain free, or sign in with Google to use Emeralds.",
  rate_limited: "Too many requests were made. Please wait a moment and try again.",
  invalid_input: "Some of the submitted information is invalid. Please check it and try again.",
  payload_too_large: "The uploaded file is too large. Choose a smaller file and try again.",
  unsupported_media: "This file type is not supported. Choose a PNG, JPEG, or WebP image.",
  concurrent_limit: "A generation is already in progress.",
  insufficient_gems: "Each custom skin costs one Emerald gem and your wallet is empty. Top up on the pricing page to keep creating.",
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
  already_refined: "This skin has already been refined once. Use Edit in 3D for further tweaks.",
  refine_in_progress: "AI Refine is already running for this skin.",
  ip_quota_exceeded:
    "This network has used its free generation for this month. Your first Google sign-in includes 1 free Emerald. You can also buy more Emeralds.",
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
  const session = await parse<SessionResponse>(await fetch("/api/session", { credentials: "same-origin" }));
  setAnalyticsExcluded(Boolean(session.analytics?.excluded));
  const url = new URL(window.location.href);
  if (session.subject.subject_type === "user" && url.searchParams.get("from") === "download") {
    url.searchParams.delete("from");
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    track("download_signin_success");
  }
  if (session.subject.subject_type === "user" && url.searchParams.get("welcomeGem") === "1") {
    url.searchParams.delete("welcomeGem");
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
    if (session.entitlement.gem_grant_claimed) notifyGemGranted(SIGN_IN_GEM_GRANT_AMOUNT);
  }
  return session;
}

export async function logoutSession(): Promise<LogoutSuccess> {
  const res = await parse<LogoutSuccess>(
    await fetch("/api/logout", { method: "POST", credentials: "same-origin" }),
  );
  setAnalyticsExcluded(false);
  return res;
}

/** True when the generate endpoint rejected this attempt because identity failed (401 / auth_required). */
export function isAuthRequiredError(err: unknown): err is ApiError {
  // Judged only on the structured status/code — never on message text — so a
  // quota-exhaustion response can never be misread as an identity failure.
  return err instanceof ApiError && (err.status === 401 || err.code === "auth_required");
}

/**
 * True when the generate endpoint rejected the attempt because the free quota
 * is exhausted. Judged on the structured error code or the details.category
 * tag (never on message text), so quota messages never match auth-failure
 * checks. The server attaches remaining = 0 on every quota rejection.
 */
export function isQuotaExhaustedError(err: unknown): err is ApiError {
  if (!(err instanceof ApiError)) return false;
  if (err.code === QUOTA_EXHAUSTED) return true;
  return (err.details as Record<string, unknown> | undefined)?.category === QUOTA_EXHAUSTED;
}

async function postGenerateForm(form: FormData): Promise<GenerateSuccess> {
  return parse<GenerateSuccess>(
    await fetch("/api/generate", { method: "POST", body: form, credentials: "same-origin" }),
  );
}

export async function generateSkin(opts: {
  prompt?: string;
  file?: File | null;
  model: SkinModel;
  style?: SkinStyleId;
  source: "text" | "image" | "remix";
  lookId?: string;
  mode?: GenerateMode;
}): Promise<GenerateSuccess> {
  // task_start: the visitor starts the core action, at the moment it starts.
  track("task_start", { source: opts.source, model: opts.model, style: opts.style ?? "classic" });
  const form = new FormData();
  if (opts.prompt) form.set("prompt", opts.prompt);
  form.set("model", opts.model);
  if (opts.style) form.set("style", opts.style);
  form.set("source", opts.source);
  // free = built-in presets (guest-allowed); custom = user-authored skin.
  if (opts.mode) form.set("mode", opts.mode);
  if (opts.lookId) form.set("look_id", opts.lookId);
  if (opts.file) form.set("image", opts.file);
  let data: GenerateSuccess;
  try {
    try {
      data = await postGenerateForm(form);
    } catch (err) {
      if (!isAuthRequiredError(err)) throw err;
      // Identity check failed: refresh the guest/user session cookie once,
      // then retry the exact same request. Refresh failure never masks the
      // original error — the retry (or the original err) is still thrown.
      try {
        await getSession();
      } catch {
        /* keep going: retry will surface the real reason if still broken */
      }
      try {
        data = await postGenerateForm(form);
      } catch (retryErr) {
        if (isAuthRequiredError(retryErr)) {
          // Structured outcome for the UI: reason + suggested next step
          // (retry, or sign in) so the failure can never be silent.
          retryErr.details = {
            ...(retryErr.details ?? {}),
            suggested_action: "retry_or_sign_in",
            suggested_action_message:
              "Your session could not be verified. Retry the generation, or sign in and try again.",
          };
        }
        throw retryErr;
      }
    }
    // The job may already be succeeded (stub) or still running (live poll).
    trackJobOutcome(data);
    return data;
  } catch (err) {
    // task_error carries only the site's own short code, never the error text.
    track("task_error", { reason: err instanceof ApiError ? reasonCode(err.code) : "timeout" });
    if (err instanceof ApiError) {
      const code = err.code;
      if (isQuotaExhaustedError(err) || ["guest_quota_exceeded", "guest_ip_quota_exceeded"].includes(code)) {
        track("quota_reached", { reason: reasonCode(code) });
      }
    }
    if (isInsufficientGemsError(err)) {
      // Out of gems: broadcast the global "not enough gems" recharge overlay.
      const info = insufficientGemsInfo(err);
      notifyGemsShort(info.balance, info.cost);
    }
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

export type GenerateProgressResponse = {
  ok: true;
  job: {
    job_id: string;
    job_status: string;
    source: string | null;
    progress_stage: import("@contracts/types").GenerateProgressStage | null;
    updated_at: string;
  } | null;
};

export async function getGenerateProgress(): Promise<GenerateProgressResponse> {
  const res = await fetch("/api/generate/progress", { credentials: "same-origin" });
  return parse<GenerateProgressResponse>(res);
}

export type RefineProgressStage = "preparing" | "comparing" | "rendering" | "reviewing";

export type RefineProgressResponse = {
  ok: true;
  stage: RefineProgressStage | null;
};

export async function getRefineProgress(jobId: string): Promise<RefineProgressResponse> {
  const res = await fetch(`/api/refine/progress?jobId=${encodeURIComponent(jobId)}`, {
    credentials: "same-origin",
  });
  return parse<RefineProgressResponse>(res);
}

export type RefineSkinResponse = {
  ok: true;
  skin_data_url: string;
  summary: string;
  changed: boolean;
  charged?: boolean;
  used_free_trial?: boolean;
  entitlement?: Entitlement;
};

export async function refineGeneratedSkin(opts: {
  jobId: string;
  instruction?: string;
}): Promise<RefineSkinResponse> {
  try {
    const res = await fetch("/api/refine", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jobId: opts.jobId,
        instruction: opts.instruction?.trim() || "",
      }),
    });
    return await parse<RefineSkinResponse>(res);
  } catch (err) {
    if (isInsufficientGemsError(err)) {
      const info = insufficientGemsInfo(err);
      notifyGemsShort(info.balance, info.cost);
    }
    throw err;
  }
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
  return err instanceof ApiError && (err.code === "quota_exceeded" || err.code === "guest_quota_exceeded");
}

/** Error code for the server-side IP-hash free-quota guard (backend-ip-quota). */
export const IP_QUOTA_EXCEEDED = "ip_quota_exceeded" as const;

/** True when the generate endpoint rejected the job because this IP hit the free quota. */
export function isIpQuotaExceededError(err: unknown): err is ApiError {
  return err instanceof ApiError && (err.code === IP_QUOTA_EXCEEDED || err.code === "guest_ip_quota_exceeded");
}

// ---------------------------------------------------------------------------
// Gem wallet and INSUFFICIENT_GEMS helpers (gem entitlement contract).
// ---------------------------------------------------------------------------

/**
 * Cost in Emerald gems of one custom generation. Pending [待确认] in the
 * contract; the INSUFFICIENT_GEMS error details carry the authoritative
 * gem_cost and this value is only the fallback.
 */
export const GEM_COST_PER_CUSTOM_GENERATION = 1;

/**
 * Emerald gem wallet balance for the session's subject; null when signed
 * out. gem_balance is the additive alias of emerald_balance, so either
 * field may back the number until both ship everywhere.
 */
export function getGemBalance(session: SessionResponse): GemBalance {
  if (session.subject.subject_type !== "user") return null;
  if (typeof session.gem_balance === "number") return session.gem_balance;
  if (typeof session.entitlement.gem_balance === "number") return session.entitlement.gem_balance;
  return typeof session.emerald_balance === "number" ? session.emerald_balance : null;
}

/** One-call client helper: the signed-in visitor's current gem balance. */
export async function fetchGemBalance(): Promise<GemBalance> {
  return getGemBalance(await getSession());
}

export type InsufficientGemsInfo = {
  balance: number;
  cost: number;
};

/** True when the generate endpoint rejected the job because gems are short. */
export function isInsufficientGemsError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.code === INSUFFICIENT_GEMS;
}

/**
 * Typed view of an INSUFFICIENT_GEMS error: the current wallet balance and
 * the per-custom-generation cost, with contract-safe defaults when
 * error.details omits them.
 */
export function insufficientGemsInfo(err: unknown): InsufficientGemsInfo {
  const details: Partial<InsufficientGemsDetails> =
    err instanceof ApiError ? ((err.details ?? {}) as Partial<InsufficientGemsDetails>) : {};
  const balance = typeof details.gem_balance === "number" && details.gem_balance >= 0 ? details.gem_balance : 0;
  const cost =
    typeof details.gem_cost === "number" && details.gem_cost > 0
      ? details.gem_cost
      : GEM_COST_PER_CUSTOM_GENERATION;
  return { balance, cost };
}

export type { Entitlement };
