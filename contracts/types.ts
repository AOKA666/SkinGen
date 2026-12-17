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

/**
 * 429 quota_exceeded: the caller's own monthly free generations are used up.
 * details.next_action = "login_or_purchase" tells the client to offer the
 * 1 Emerald sign-in bonus or Emerald packs. Generate is never a login wall.
 */
export const QUOTA_EXCEEDED_MESSAGE =
  "You’ve used all your free generations for this month. Sign in to get 1 free Emerald or buy Emeralds to keep generating.";

/**
 * 429 guest_ip_quota_exceeded: the same IP hash has used the guest monthly
 * free-generation limit this calendar month. Only sha256(APP_IP_HASH_SALT + IP)
 * is stored (subjects.ip_hash, ip_quota.ip_hash, rate_events.ip_hash); the
 * plaintext IP is never stored or logged. Failed or canceled jobs do not
 * consume the guest session or IP period counts.
 */
export const GUEST_IP_QUOTA_EXCEEDED_MESSAGE =
  "This network has used all its free generations for this month. Sign in to get 1 free Emerald or buy Emeralds to keep generating.";

/** details fields on the quota_exceeded / guest_ip_quota_exceeded 429 bodies. */
export type QuotaExceededDetails = {
  reason?: "guest_period_limit" | "ip_period_limit";
  gen_success_used?: number;
  gen_success_limit?: number;
  gen_success_limit_pending?: true;
  next_action?: "login_or_purchase";
  login_bonus_emeralds?: number;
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
  analytics: { ga4_configured: boolean };
  turnstile: { configured: boolean };
};

export type Entitlement = EntitlementResponse;

export type EntitlementResponse = {
  plan_code: "free_guest" | "pro_monthly" | "pro_annual" | "waitlist_only";
  plan_status: "active" | "none" | "canceled" | "pending";
  period_start: string;
  period_end: string;
  gen_success_limit: number;
  gen_success_limit_pending: true;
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
};

export type GenerateResponse = {
  ok: true;
  backend: "stub" | "live";
  job: Job;
  entitlement: EntitlementResponse;
  image_model?: string;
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
  | "sailor-uniform";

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
