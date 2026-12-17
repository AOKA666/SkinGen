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

import { EMERALD_INSUFFICIENT_CODE } from "@contracts/types";

import { reasonCode, track, trackEmeraldGrant, trackEmeraldInsufficient, trackJobOutcome } from "./site-events";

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
  emerald_insufficient: "You are out of Emeralds. Each AI generation costs 1 Emerald — top up to keep generating.",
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

/** Window events raised by the API client for the Emerald UI overlays (App.tsx). */
export const EMERALD_GRANT_EVENT = "skingen:emerald-grant";
export const EMERALD_INSUFFICIENT_EVENT = "skingen:emerald-insufficient";

export type EmeraldGrantEventDetail = {
  delta: number;
  balanceAfter: number | null;
  entryType: string;
};

// Last known session facts: they block a doomed generate before the POST
// (empty Emerald balance) and keep the nav balance chip current.
let knownSignedIn = false;
let knownEmeraldBalance: number | null = null;
const grantKeysSeen = new Set<string>();
const GRANT_TOAST_SEEN_KEY = "skingen_emerald_toast_seen";
const GRANT_TOAST_MAX_AGE_MS = 5 * 60 * 1000;

function rememberEmerald(signedIn: boolean, balance: number | null): void {
  knownSignedIn = signedIn;
  knownEmeraldBalance = balance;
}

/**
 * A fresh Emerald grant or purchase arrived (session reports a recent
 * positive ledger event): report it once and raise the arrival toast.
 * Older ledger events never toast, so returning members see no replay.
 */
function dispatchEmeraldGrant(session: SessionResponse): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  const last = session.emerald_last_event;
  if (!last || !(last.delta > 0)) return;
  const createdMs = Date.parse(last.created_at);
  if (!Number.isFinite(createdMs) || Date.now() - createdMs > GRANT_TOAST_MAX_AGE_MS) return;
  const key = `${last.created_at}|${last.delta}|${last.balance_after}`;
  if (grantKeysSeen.has(key)) return;
  let seen: string[] = [];
  try {
    const raw = sessionStorage.getItem(GRANT_TOAST_SEEN_KEY);
    if (raw) seen = JSON.parse(raw) as string[];
  } catch {
    seen = [];
  }
  if (Array.isArray(seen) && seen.includes(key)) {
    grantKeysSeen.add(key);
    return;
  }
  grantKeysSeen.add(key);
  try {
    sessionStorage.setItem(
      GRANT_TOAST_SEEN_KEY,
      JSON.stringify([...(Array.isArray(seen) ? seen : []), key].slice(-20)),
    );
  } catch {
    /* storage blocked: the in-memory set still dedupes this page load */
  }
  trackEmeraldGrant(last.delta, last.balance_after);
  try {
    window.dispatchEvent(
      new CustomEvent<EmeraldGrantEventDetail>(EMERALD_GRANT_EVENT, {
        detail: { delta: last.delta, balanceAfter: last.balance_after, entryType: last.entry_type },
      }),
    );
  } catch {
    /* overlays unavailable; measurement already sent */
  }
}

/** Raise the global "Not enough Emeralds" top-up modal (App.tsx overlay). */
export function notifyEmeraldInsufficient(): void {
  trackEmeraldInsufficient();
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(new CustomEvent(EMERALD_INSUFFICIENT_EVENT));
  } catch {
    /* overlays unavailable */
  }
}

/**
 * Client-side Emerald guard: a signed-in user whose known balance is 0 cannot
 * generate. A live /api/session re-check first keeps a stale 0 from blocking
 * a top-up that already landed; the backend enforces the same rule and
 * returns emerald_insufficient regardless.
 */
async function emeraldBalanceBlocked(): Promise<boolean> {
  if (!knownSignedIn || knownEmeraldBalance !== 0) return false;
  try {
    const fresh = await getSession();
    return fresh.subject.subject_type === "user" && fresh.emerald_balance === 0;
  } catch {
    // Session check failed: let the POST decide.
    return false;
  }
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
  const session = await parse<SessionResponse>(
    await fetch("/api/session", { credentials: "same-origin" }),
  );
  rememberEmerald(session.subject.subject_type === "user", session.emerald_balance);
  dispatchEmeraldGrant(session);
  return session;
}

export async function logoutSession(): Promise<LogoutSuccess> {
  const data = await parse<LogoutSuccess>(
    await fetch("/api/logout", { method: "POST", credentials: "same-origin" }),
  );
  rememberEmerald(false, null);
  return data;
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
    // Emerald pre-flight: a signed-in user with an empty balance is blocked
    // before the POST and the "Not enough Emeralds" top-up modal is raised
    // instead of burning a doomed job.
    if (await emeraldBalanceBlocked()) {
      throw new ApiError(402, EMERALD_INSUFFICIENT_CODE, apiErrorMessage(EMERALD_INSUFFICIENT_CODE));
    }
    const data = await parse<GenerateSuccess>(
      await fetch("/api/generate", { method: "POST", body: form, credentials: "same-origin" }),
    );
    if (typeof data.emerald_balance === "number") rememberEmerald(true, data.emerald_balance);
    // The job may already be succeeded (stub) or still running (live poll).
    trackJobOutcome(data);
    return data;
  } catch (err) {
    // Both the pre-flight block and a backend emerald_insufficient rejection
    // funnel into the same top-up modal.
    if (err instanceof ApiError && err.code === EMERALD_INSUFFICIENT_CODE) {
      rememberEmerald(true, 0);
      notifyEmeraldInsufficient();
    }
    // task_error carries only the site's own short code, never the error text.
    track("task_error", { reason: err instanceof ApiError ? reasonCode(err.code) : "timeout" });
    throw err;
  }
}

export async function getJob(jobId: string): Promise<JobStatusSuccess> {
  const data = await parse<JobStatusSuccess>(
    await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { credentials: "same-origin" }),
  );
  if (typeof data.emerald_balance === "number") rememberEmerald(true, data.emerald_balance);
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
