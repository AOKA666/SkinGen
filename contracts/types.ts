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

export type PaymentStatus = "closed" | "open" | "test_open";

export type PaymentsState = {
  status: PaymentStatus;
  provider: "waffo_pancake" | null;
  mode: "test" | "prod" | null;
};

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
