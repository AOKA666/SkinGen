export type ApiErrorBody = {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
};

export type ApiError = ApiErrorBody["error"];

export const CONCURRENT_LIMIT_MESSAGE = "A generation is already in progress.";

// Structured error category for free-quota exhaustion. Quota rejections carry
// error.details.category = 'quota_exhausted' and remaining = 0 so clients can
// branch on a stable code/field instead of matching message text, and quota
// errors can never be confused with identity failures (401/auth_required).
export const QUOTA_EXHAUSTED = "quota_exhausted" as const;
export type QuotaExhaustedCategory = typeof QUOTA_EXHAUSTED;

export type QuotaExhaustedDetails = {
  /** Structured category tag; always "quota_exhausted" when present. */
  category?: QuotaExhaustedCategory;
  /** Free generations left; always 0 when the quota is exhausted. */
  remaining?: 0;
  gen_success_used?: number;
  gen_success_limit?: number;
  login_url?: string;
  pricing_url?: string;
};

export type SubjectType = "guest" | "user";

export type SessionResponse = {
  ok: true;
  backend: "stub" | "live";
  payments: PaymentsState;
  subject: {
    subject_type: "guest" | "user";
    subject_id: string;
    auth_provider: "google" | null;
    display_name: string | null;
    email_hint: string | null;
  };
  entitlement: EntitlementResponse;
  current_generate: Job | null;
  emerald_balance: number | null;
  /**
   * Gem (Emerald) wallet balance for the signed-in subject; null for guests.
   * Additive alias of emerald_balance for the gem entitlement contract; a
   * backend that has not shipped it yet may omit the field.
   */
  gem_balance?: GemBalance;
  analytics: { ga4_configured: boolean; excluded?: boolean };
  turnstile: { configured: boolean };
};

export type Entitlement = EntitlementResponse;

export type EntitlementResponse = {
  plan_code: "free_guest" | "pro_monthly" | "pro_annual" | "waitlist_only";
  plan_status: "active" | "none" | "canceled" | "pending";
  period_start: string;
  period_end: string;
  gen_success_limit: number;
  gen_success_limit_pending: boolean;
  gen_success_used: number;
  gen_remaining: number;
  gen_unlimited: boolean;
  max_concurrent_jobs: number;
  max_upload_bytes: number;
  max_upload_bytes_pending: true;
  gen_jobs_per_hour_limit: number;
  export_jobs_per_day_limit: number;
  export_jobs_today_used: number;
  mcpack_export_enabled: true;
  watermark_on_skin_file: false;
  cloud_save_enabled: false;
  payments_closed: boolean;
  remix_consumes_quota: boolean;
  remix_consumes_quota_pending: true;
  /** Gem (Emerald) balance for signed-in users; null for guests. Optional until the backend emits it. */
  gem_balance?: GemBalance;
  /** True once the one-time sign-in gem grant has been issued (idempotent per user). */
  gem_grant_claimed?: boolean;
  /** True when this signed-in user still has their one-time free AI Refine try available. */
  refine_free_available?: boolean;
};

/** Non-blocking copyright soft notice; never interrupts the generate flow. */
export type SoftNotice = {
  kind: "copyright";
  message: string;
};

export type GenerateResponse = {
  ok: true;
  backend: "stub" | "live";
  job: Job;
  entitlement: EntitlementResponse;
  image_model?: string;
  /** Present only when the description matched copyright/IP terms. Grey, non-blocking. */
  soft_notice?: SoftNotice;
};

export type GenerateSuccess = GenerateResponse;

export type ContactSuccess = {
  ok: true;
  received: true;
  mailboxes_pending: boolean;
};

export type JobResponse = {
  ok: true;
  backend: "stub" | "live";
  job: Job;
  entitlement: EntitlementResponse;
};

export type JobStatusSuccess = JobResponse;

export type ExportResponse = {
  ok: true;
  export: {
    export_id: string;
    format: "png" | "mcpack";
    download_url: string;
    expires_at: string;
    watermark_on_skin_file: false;
  };
};

export type ExportSuccess = ExportResponse;

export type LogoutSuccess = {
  ok: true;
  signed_out: true;
};

export type PresetLookId =
  | "orange-hoodie"
  | "trail-backpacker"
  | "crowned-knight"
  | "heart-tee-scholar"
  | "scarf-sweater"
  | "crimson-tie-coat"
  | "crimson-gold-mech"
  | "sailor-uniform"
  | "cyberpunk"
  | "demon-king"
  | "cat-ear-girl"
  | "shadow-assassin"
  | "one-eyed-swordsman"
  | "golden-hunter"
  | "paladin"
  | "desert-wanderer"
  | "bionic-eye"
  | "frost-queen"
  | "flame-mage"
  | "panda-hoodie"
  | "wolf-ear-boy"
  | "woodland-ranger"
  | "little-devil"
  | "vampire"
  | "ninja"
  | "elf-archer"
  | "pirate-captain"
  | "mage-apprentice"
  | "astronaut"
  | "punk-rocker"
  | "polar-explorer"
  | "ocean-princess"
  | "zombie";

export const PRESET_LOOK_IDS = [
  "card-crimson-gold-mech",
  "card-heart-tee-scholar",
  "card-orange-hoodie",
  "card-sailor-uniform",
  "card-scarf-sweater",
  "card-trail-backpacker",
] as const;

export const STUB_LABEL = "Preview wiring only";

export type SkinModel = "classic" | "slim";

export type GenerateSource = "text" | "image" | "remix";

export type GenerateProgressStage = "preparing" | "analyzing" | "rendering" | "reviewing";

export type Job = {
  job_id: string;
  job_type: "generate" | "export_png" | "export_mcpack";
  job_status: "queued" | "running" | "succeeded" | "failed" | "canceled";
  source: GenerateSource | null;
  model: SkinModel;
  look_id: string | null;
  backend: "stub" | "live";
  stub_label: string | null;
  asset_url: string | null;
  raw_asset_url: string | null;
  conversion_method: string | null;
  entitlement_charged: boolean;
  error_code: string | null;
  error_message: string | null;
  relay_http_status: number | null;
  relay_model: string | null;
  relay_endpoint: string | null;
  relay_outcome: string | null;
  relay_error_type: string | null;
  relay_error_code: string | null;
  relay_error_summary: string | null;
  /** Server-reported live generation stage while running (preparing/analyzing/rendering/reviewing). */
  progress_stage?: GenerateProgressStage | null;
  created_at: string;
  updated_at: string;
  expires_at: string | null;
};

export type ProductPlan = {
  sku: "free" | "emerald_20" | "emerald_100";
  name: string;
  description: string;
  priceUsd: number;
  currency: "USD";
  oneTime: boolean;
  autoRenew: boolean;
};

export const PRODUCT_PLANS: readonly ProductPlan[] = [
  {
    sku: "free",
    name: "Free",
    description: "Free tier with a monthly successful-generation allowance.",
    priceUsd: 0,
    currency: "USD",
    oneTime: false,
    autoRenew: false,
  },
  {
    sku: "emerald_20",
    name: "20 Emeralds",
    description: "Prepaid Emeralds for AI generations.",
    priceUsd: 5,
    currency: "USD",
    oneTime: true,
    autoRenew: false,
  },
  {
    sku: "emerald_100",
    name: "100 Emeralds",
    description: "Prepaid Emeralds for AI generations.",
    priceUsd: 15,
    currency: "USD",
    oneTime: true,
    autoRenew: false,
  },
] as const;

// Payment catalog contract shared by the Worker and frontend.
export type EmeraldSku = "emerald_20" | "emerald_100";

export type EmeraldPack = {
  sku: EmeraldSku;
  amountCents: number;
  amountUsd: string;
  emeralds: number;
  productName: string;
};

export type PaymentCatalogPack = EmeraldPack;
export type PaymentCatalogResponse = {
  ok: boolean;
  packs: EmeraldPack[];
};

export type PaymentCheckoutResponse = {
  ok: boolean;
  checkout_url?: string;
  session_id?: string;
  order_id?: string;
  sku?: EmeraldSku;
  expires_at?: string | null;
  error?: { code?: string; message?: string };
};

export type PaymentStatus = "closed" | "open" | "test_open";

export type PaymentsState = {
  status: PaymentStatus;
  provider: "waffo_pancake" | null;
  mode: "test" | "prod" | null;
};

/**
 * Payment environment contract (backend Worker bindings for real checkout).
 * Secret bindings — values never in code, contract files, or logs:
 *   PAYMENT_MERCHANT_ID, PAYMENT_PRIVATE_KEY, WAFFO_WEBHOOK_PUBLIC_KEY.
 * Plain vars declared by this contract:
 *   WAFFO_STORE_ID, WAFFO_PRODUCT_ID_EMERALD_20, WAFFO_PRODUCT_ID_EMERALD_100.
 * Production runs WAFFO_ENV=prod with PAYMENTS_CLOSED=false; preview stays
 * WAFFO_ENV=test and payments-closed unless test checkout is enabled.
 */
export const PAYMENT_ENV_VARS = [
  "WAFFO_STORE_ID",
  "WAFFO_PRODUCT_ID_EMERALD_20",
  "WAFFO_PRODUCT_ID_EMERALD_100",
  "WAFFO_WEBHOOK_PUBLIC_KEY",
] as const;

export type PaymentEnvVar = (typeof PAYMENT_ENV_VARS)[number];

export type CatalogPack = EmeraldPack;

export type CatalogResponse = {
  ok: boolean;
  packs: CatalogPack[];
};

export type CheckoutResponse = {
  ok: boolean;
  checkout_url?: string;
  session_id?: string;
  order_id?: string;
  sku?: EmeraldSku;
  expires_at?: string | null;
  error?: { code?: string; message?: string };
};

export type WaffoCheckoutStatus = "open" | "closed" | "unavailable";

export type WaffoCheckoutSession = {
  sessionId: string;
  checkoutUrl: string;
  expiresAt: string | null;
};

// ---------------------------------------------------------------------------
// Gem entitlement contract (additive): gem balance on the session/account
// payload, the one-time sign-in grant (grantedGem), and the INSUFFICIENT_GEMS
// error shape for the custom generate endpoint.
// ---------------------------------------------------------------------------

/** Gem (Emerald) wallet balance for the signed-in subject; null when signed out. */
export type GemBalance = number | null;

/** True only on the sign-in that newly issued the one-time welcome gem. */
export type GrantedGem = boolean;

/** Amount granted once at first sign-in. Idempotent per user; never re-granted. */
export const SIGN_IN_GEM_GRANT_AMOUNT = 1;

/** JSON login/auth response noting the one-time sign-in gem grant. */
export type AuthGrantResponse = {
  ok: true;
  signed_in: true;
  /** True only on the sign-in that newly issued the one-time welcome gem. */
  grantedGem: GrantedGem;
  /** Wallet balance after any grant; always a number on a successful sign-in. */
  gem_balance: number;
};

/** Distinguishes custom generation (sign-in + gems) from free preset generation (guest-allowed). */
export type GenerateMode = "free" | "custom";

/** Error code on the custom generate endpoint when the gem balance is too low. */
export const INSUFFICIENT_GEMS = "insufficient_gems" as const;
export type InsufficientGemsCode = typeof INSUFFICIENT_GEMS;

export type InsufficientGemsDetails = {
  gem_balance: number;
  gem_cost: number;
  /** Deep link to the pricing page for topping up gems. */
  pricing_url?: string;
};

export type InsufficientGemsError = {
  code: InsufficientGemsCode;
  message: string;
  details?: InsufficientGemsDetails;
};

export type InsufficientGemsErrorBody = {
  ok: false;
  error: InsufficientGemsError;
};
