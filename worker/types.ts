export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  BUCKET?: R2Bucket;
  /** Workers AI binding. Live generate requires this binding and a callable run(). */
  AI?: Ai;
  SITE_URL?: string;
  APP_GUEST_COOKIE?: string;
  APP_SESSION_COOKIE?: string;
  APP_IP_HASH_SALT?: string;
  SESSION_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  IMAGE_GEN_API_KEY?: string;
  /** Preview live compatible Image API secret. Never log or commit the value. */
  OPENAI_API_KEY?: string;
  /** OpenAI-compatible gateway base, default https://zapi.deuo.top/v1. Plain var, not a secret. */
  IMAGE_BASE_URL?: string;
  /** Compatible image model id, default gpt-image-2. Plain var, not a secret. Legacy image path only. */
  IMAGE_MODEL?: string;
  /** GPT Chat Completions model for text-to-params, image-to-params, and safety moderation, default gpt-6.2-sol. Plain var, not a secret. */
  IMAGE_PARAM_MODEL?: string;
  /** GPT vision model id for AI Refine on IMAGE_BASE_URL (default gpt-6.2-sol / IMAGE_PARAM_MODEL). Plain var, not a secret. */
  REFINE_VISION_MODEL?: string;
  /** Legacy unused DeepSeek fields retained only for backwards-compatible type definitions. */
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
  DEEPSEEK_MODEL?: string;
  DEEPSEEK_VISION_MODEL?: string;
  GA4_MEASUREMENT_ID?: string;
  TURNSTILE_SITE_KEY?: string;
  PAYMENTS_CLOSED?: string;
  FREE_GEN_SUCCESS_LIMIT?: string;
  /** Site-wide daily guest AI budget warning threshold in RMB fen (default 300 = ¥3). */
  GUEST_AI_DAILY_WARN_CENTS?: string;
  /** Site-wide daily guest AI budget pause threshold in RMB fen (default 500 = ¥5; 0 disables). */
  GUEST_AI_DAILY_PAUSE_CENTS?: string;
  /** Estimated RMB fen cost per guest text generation attempt (default 5). */
  GUEST_AI_COST_CENTS_TEXT?: string;
  /** Estimated RMB fen cost per guest image generation attempt (default 10). */
  GUEST_AI_COST_CENTS_IMAGE?: string;
  REMIX_CONSUMES_QUOTA?: string;
  REMIX_CONSUMES_QUOTA_PENDING?: string;
  UPLOAD_TTL_SECONDS?: string;
  JOB_TTL_SECONDS?: string;
  EXPORT_TTL_SECONDS?: string;
  MAX_UPLOAD_BYTES?: string;
  MAX_UPLOAD_BYTES_PENDING?: string;
  GEN_JOBS_PER_HOUR_LIMIT?: string;
  PAID_GEN_JOBS_PER_HOUR_LIMIT?: string;
  EXPORT_JOBS_PER_DAY_LIMIT?: string;
  MAX_CONCURRENT_JOBS?: string;
  CONTACT_PER_HOUR_LIMIT?: string;
  /**
   * Preview-only secret/env. Comma-separated full emails granted unlimited
   * successful generation on this Worker. Default empty (nobody unlimited).
   * Do not put a value in wrangler defaults or frontend JS.
   */
  PREVIEW_UNLIMITED_GEN_EMAILS?: string;
  PRODUCTION_UNLIMITED_GEN_EMAILS?: string;
  /**
   * Worker secret/env. Comma-separated full emails excluded from analytics
   * events (shipsite_events and third-party tags). Default empty. Never put a
   * value in wrangler defaults or frontend JS.
   */
  ANALYTICS_EXCLUDED_EMAILS?: string;
  /** Waffo merchant id for Prompt Sift (secret). Never log the value. */
  WAFFO_MERCHANT_ID?: string;
  /** Waffo RSA private key PEM or raw base64 for Prompt Sift / checkout signing (secret). Never log the value. */
  WAFFO_PRIVATE_KEY?: string;
  /** Production payment platform merchant id (secret). Fallback for Waffo signing. Never log the value. */
  PAYMENT_MERCHANT_ID?: string;
  /** Production payment platform RSA private key (secret). Fallback for Waffo signing. Never log the value. */
  PAYMENT_PRIVATE_KEY?: string;
  /**
   * Explicit Waffo environment binding for this Worker: "test" | "prod".
   * Preview must use "test". Production checkout is never opened from this codebase path
   * while PAYMENTS_CLOSED stays true on skingen.
   */
  WAFFO_ENV?: string;
  /** Waffo store id (STO_…) for webhook store checks. Plain var or secret. */
  WAFFO_STORE_ID?: string;
  WAFFO_PRODUCT_ID_EMERALD_10?: string;
  /** One-time product id for emerald_20 (PROD_…). */
  WAFFO_PRODUCT_ID_EMERALD_20?: string;
  /** One-time product id for emerald_100 (PROD_…). */
  WAFFO_PRODUCT_ID_EMERALD_100?: string;
  /** Waffo HTTP webhook verification public key PEM (secret). Environment-specific. */
  WAFFO_WEBHOOK_PUBLIC_KEY?: string;
}

export function num(env: Env, key: keyof Env, fallback: number): number {
  const raw = env[key];
  if (typeof raw === "string" && raw.trim() !== "" && Number.isFinite(Number(raw))) {
    return Number(raw);
  }
  return fallback;
}

export function flag(env: Env, key: keyof Env, fallback: boolean): boolean {
  const raw = env[key];
  if (typeof raw !== "string") return fallback;
  const v = raw.trim().toLowerCase();
  if (v === "true" || v === "1" || v === "yes") return true;
  if (v === "false" || v === "0" || v === "no") return false;
  return fallback;
}

export function cookieName(env: Env, which: "guest" | "session"): string {
  if (which === "guest") return env.APP_GUEST_COOKIE || "skingen_guest";
  return env.APP_SESSION_COOKIE || "skingen_session";
}

export function hasWorkersAi(env: Env): boolean {
  return Boolean(env.AI && typeof env.AI.run === "function");
}

/**
 * True when a compatible Image API secret is bound. Prefers OPENAI_API_KEY;
 * IMAGE_GEN_API_KEY may alias it. Does not return the secret value.
 */
export function hasOpenAiImage(env: Env): boolean {
  const primary = typeof env.OPENAI_API_KEY === "string" ? env.OPENAI_API_KEY.trim() : "";
  if (primary) return true;
  const alias = typeof env.IMAGE_GEN_API_KEY === "string" ? env.IMAGE_GEN_API_KEY.trim() : "";
  return Boolean(alias);
}

/**
 * True when DEEPSEEK_API_KEY is bound. Does not return the secret value.
 * The live text-to-parameter path requires this key and must not fall back
 * to OPENAI_API_KEY or IMAGE_GEN_API_KEY.
 */
export function hasDeepSeek(env: Env): boolean {
  const key = typeof env.DEEPSEEK_API_KEY === "string" ? env.DEEPSEEK_API_KEY.trim() : "";
  return Boolean(key);
}

/**
 * Live means a compatible Image API secret is present, or the Workers AI
 * binding is present and callable. When OPENAI_API_KEY is present, generation
 * must use the configured OpenAI-compatible gateway rather than silently
 * staying on Workers AI Flux. IMAGE_GEN_API_KEY may alias OPENAI_API_KEY.
 */
export function backendMode(env: Env): "stub" | "live" {
  return hasOpenAiImage(env) || hasWorkersAi(env) ? "live" : "stub";
}

export function isPreview(env: Env): boolean {
  const site = (env.SITE_URL || "").trim();
  return site === "";
}

export const GOOGLE_AUTH_SCOPES = "openid email profile";
export const GOOGLE_REDIRECT_URI_DEFAULT =
  "https://skingen-preview.yanweijie2781.workers.dev/api/auth/google/callback";

export function googleClientId(env: Env): string {
  return (env.GOOGLE_CLIENT_ID || "").trim();
}

export function googleRedirectUri(env: Env): string {
  return (env.GOOGLE_REDIRECT_URI || GOOGLE_REDIRECT_URI_DEFAULT).trim();
}

/**
 * True when both WAFFO_MERCHANT_ID and WAFFO_PRIVATE_KEY are bound.
 * Does not return or log the values. Missing either → Prompt Sift cannot run
 * (fail-closed; never forge allow).
 */
export function hasWaffoPromptSift(env: Env): boolean {
  const id = typeof env.WAFFO_MERCHANT_ID === "string" ? env.WAFFO_MERCHANT_ID.trim() : "";
  const key = typeof env.WAFFO_PRIVATE_KEY === "string" ? env.WAFFO_PRIVATE_KEY.trim() : "";
  return Boolean(id && key);
}
