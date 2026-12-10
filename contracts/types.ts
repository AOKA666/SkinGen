/**
 * SkinGen Data Contract — TypeScript types (machine-readable).
 * Frontend must import these types / the typed client, not ad-hoc mocks.
 *
 * Pending markers are part of the contract. Do not treat pending numbers
 * as frozen commercial terms.
 */

export const JOB_STATUSES = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "canceled",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_TYPES = ["generate", "export_png", "export_mcpack"] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const GENERATE_SOURCES = ["text", "image", "remix"] as const;
export type GenerateSource = (typeof GENERATE_SOURCES)[number];

export const SKIN_MODELS = ["classic", "slim"] as const;
export type SkinModel = (typeof SKIN_MODELS)[number];

export const SUBJECT_TYPES = ["guest", "user"] as const;
export type SubjectType = (typeof SUBJECT_TYPES)[number];

export const PLAN_CODES = [
  "free_guest",
  "pro_monthly",
  "pro_annual",
  "waitlist_only",
] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

/** While payments are closed, paid plan_status must not be `active` Pro. */
export const PLAN_STATUSES = ["active", "none", "canceled", "pending"] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

export const BACKENDS = ["stub", "live"] as const;
export type BackendMode = (typeof BACKENDS)[number];

export const ERROR_CODES = [
  "quota_exceeded",
  "rate_limited",
  "invalid_input",
  "payload_too_large",
  "unsupported_media",
  "concurrent_limit",
  "payments_closed",
  "not_found",
  "job_failed",
  "job_not_ready",
  "auth_not_available",
  "auth_not_configured",
  "auth_failed",
  "invalid_oauth_state",
  "internal_error",
  "content_blocked",
  "content_review",
  "auth_required",
  "payments_not_configured",
  "checkout_unavailable",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** 409 concurrent_limit message. Do not use "Stay on this page" here — that wording belongs to generating copy. */
export const CONCURRENT_LIMIT_MESSAGE = "A generation is already in progress.";

export interface ApiErrorBody {
  ok: false;
  error: {
    code: ErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

export interface Entitlement {
  plan_code: PlanCode;
  /**
   * Payments-closed rule: must be `none` (or conceptually waitlist).
   * Must not be `active` for a Pro plan while payments are closed.
   */
  plan_status: PlanStatus;
  period_start: string;
  period_end: string;
  /** Default 3. [待确认] — configurable, not a frozen commercial term. */
  gen_success_limit: number;
  gen_success_limit_pending: true;
  gen_success_used: number;
  gen_remaining: number;
  /**
   * Preview-only: true when this signed-in subject matches the Worker
   * PREVIEW_UNLIMITED_GEN_EMAILS allowlist. Never implies an active Pro plan.
   * When true, gen_remaining is not exhausted. Default false.
   */
  gen_unlimited: boolean;
  max_concurrent_jobs: number;
  /** Default 8388608 (8 MB). [待确认] */
  max_upload_bytes: number;
  max_upload_bytes_pending: true;
  gen_jobs_per_hour_limit: number;
  export_jobs_per_day_limit: number;
  export_jobs_today_used: number;
  mcpack_export_enabled: true;
  /** P0: clean watermark-free PNG. Always false. */
  watermark_on_skin_file: false;
  cloud_save_enabled: false;
  payments_closed: true;
  /**
   * Conservative default: Remix DOES consume a successful generation.
   * [待确认]
   */
  remix_consumes_quota: boolean;
  remix_consumes_quota_pending: true;
}

export interface SessionResponse {
  ok: true;
  backend: BackendMode;
  payments: {
    status: "closed" | "test_open";
    /** Present when preview test checkout is configured. */
    provider?: "waffo_pancake" | null;
    mode?: "test" | null;
  };
  subject: {
    subject_type: SubjectType;
    subject_id: string;
    /** Present when subject_type is user; otherwise null. */
    auth_provider: "google" | null;
    display_name: string | null;
    /** Masked email ending, e.g. j***@example.com. Never the full address. */
    email_hint: string | null;
  };
  entitlement: Entitlement;
  /** Emerald wallet for signed-in Google users; null for guests. */
  emerald_balance: number | null;
  /**
   * Analytics / Turnstile are unset in preview unless the corresponding
   * env vars are provided. Do not invent live IDs or fire fake beacons.
   */
  analytics: {
    ga4_configured: boolean;
  };
  turnstile: {
    configured: boolean;
  };
  /**
   * This subject's current generate job, if any: a running/queued job first,
   * otherwise the latest generate (succeeded/failed/canceled). Null when the
   * subject has never started a generate. Used to resume the workbench after a
   * reload or a 409 concurrent_limit.
   */
  current_generate: Job | null;
}

export interface Job {
  job_id: string;
  job_type: JobType;
  job_status: JobStatus;
  source: GenerateSource | "import" | null;
  model: SkinModel;
  look_id: string | null;
  backend: BackendMode;
  /** Present when backend is stub and the job succeeded. Must be shown in the UI. Null on live jobs. */
  stub_label: string | null;
  asset_url: string | null;
  /**
   * Direct model PNG for this generate, when one was persisted under
   * generated/<job_id>.png or failed-generated/<job_id>.png.
   * Never an uploads/ URL. Null when no raw model output exists.
   */
  raw_asset_url?: string | null;
  /** Set when a generate is accepted or completed from a persisted raw. */
  conversion_method?: "uv" | "packed" | string | null;
  entitlement_charged: boolean;
  error_code: ErrorCode | null;
  error_message: string | null;
  /** Bound-relay HTTP status when a text-gen or image-to-params call was made. Null on timeout/network or when no call ran. */
  relay_http_status?: number | null;
  /** Model id sent to the bound relay (name only). Never a secret. */
  relay_model?: string | null;
  /** Endpoint form such as `POST /chat/completions`. Never a URL with credentials. */
  relay_endpoint?: string | null;
  /** Short class: ok, http_error, timeout, network, empty, unparseable. Not a response body. */
  relay_outcome?: string | null;
  /** Sanitized relay error.type when present. Never a raw body or secret. */
  relay_error_type?: string | null;
  /** Sanitized relay error.code when present. Never a raw body or secret. */
  relay_error_code?: string | null;
  /** Sanitized short relay error message (capped). Never a raw body or secret. */
  relay_error_summary?: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string | null;
}

export interface GenerateSuccess {
  ok: true;
  backend: BackendMode;
  job: Job;
  entitlement: Entitlement;
}

export interface JobStatusSuccess {
  ok: true;
  backend: BackendMode;
  job: Job;
  entitlement?: Entitlement;
}

export interface ExportSuccess {
  ok: true;
  export: {
    export_id: string;
    format: "png" | "mcpack";
    download_url: string;
    expires_at: string;
    watermark_on_skin_file: false;
  };
}

export interface ContactSuccess {
  ok: true;
  received: true;
  /** Mailboxes remain pending placeholders; this is a stored waitlist/contact note. */
  mailboxes_pending: true;
}

export interface LogoutSuccess {
  ok: true;
  signed_out: true;
}

export const STUB_LABEL =
  "Non-production stub. This is a workshop starting skin used to wire the tool, not a result from a live generation model.";

export const PRESET_LOOK_IDS = [
  "orange-hoodie",
  "trail-backpacker",
  "crowned-knight",
  "heart-tee-scholar",
  "scarf-sweater",
  "crimson-tie-coat",
  "crimson-gold-mech",
  "sailor-uniform",
] as const;
export type PresetLookId = (typeof PRESET_LOOK_IDS)[number];

/** Env var *names* only. Never put secret values in the contract or repo. */
export const ENV_VAR_NAMES = [
  "OPENAI_API_KEY",
  "IMAGE_GEN_API_KEY",
  "IMAGE_BASE_URL",
  "IMAGE_MODEL",
  "R2_BUCKET",
  "D1_DATABASE",
  "GA4_MEASUREMENT_ID",
  "TURNSTILE_SITE_KEY",
  "APP_GUEST_COOKIE",
  "APP_SESSION_COOKIE",
  "APP_IP_HASH_SALT",
  "SESSION_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REDIRECT_URI",
  "PREVIEW_UNLIMITED_GEN_EMAILS",
] as const;

/**
 * Actual cookie string values must be unique to this product.
 * Preview defaults: skingen_guest / skingen_session.
 * Do not reuse Writey cookie names.
 */
export const PREVIEW_COOKIE_VALUES = {
  APP_GUEST_COOKIE: "skingen_guest",
  APP_SESSION_COOKIE: "skingen_session",
} as const;
