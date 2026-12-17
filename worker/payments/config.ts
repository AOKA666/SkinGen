import { flag, isPreview, type Env } from "../types";

export type WaffoEnvMode = "test" | "prod";

/**
 * Payment platform secret names bound on the Worker (values never in code,
 * config files, or logs). PAYMENT_MERCHANT_ID / PAYMENT_PRIVATE_KEY are the
 * production checkout signing credentials; the legacy WAFFO_MERCHANT_ID /
 * WAFFO_PRIVATE_KEY names (Prompt Sift, preview test checkout) remain
 * supported as a fallback.
 */
type PaymentSecretEnv = Env & {
  PAYMENT_MERCHANT_ID?: unknown;
  PAYMENT_PRIVATE_KEY?: unknown;
};

export function waffoEnvMode(env: Env): WaffoEnvMode | null {
  const raw = typeof env.WAFFO_ENV === "string" ? env.WAFFO_ENV.trim().toLowerCase() : "";
  if (raw === "test" || raw === "prod") return raw;
  return null;
}

/** Resolves PAYMENT_MERCHANT_ID, falling back to legacy WAFFO_MERCHANT_ID. */
export function paymentMerchantId(env: Env): string {
  const bound = (env as PaymentSecretEnv).PAYMENT_MERCHANT_ID;
  if (typeof bound === "string" && bound.trim()) return bound.trim();
  return typeof env.WAFFO_MERCHANT_ID === "string" ? env.WAFFO_MERCHANT_ID.trim() : "";
}

/** Resolves PAYMENT_PRIVATE_KEY, falling back to legacy WAFFO_PRIVATE_KEY. */
export function paymentPrivateKey(env: Env): string {
  const bound = (env as PaymentSecretEnv).PAYMENT_PRIVATE_KEY;
  if (typeof bound === "string" && bound.trim()) return bound.trim();
  return typeof env.WAFFO_PRIVATE_KEY === "string" ? env.WAFFO_PRIVATE_KEY.trim() : "";
}

/**
 * Site config: legacy optional Waffo webhook receipt-verification public key
 * (PEM). Receipt verification moves to the @waffo/pancake-ts SDK verifyWebhook()
 * with its built-in test/prod public keys, so the WAFFO_WEBHOOK_PUBLIC_KEY
 * Worker secret is optional and its absence is not a config error. Kept as an
 * optional read path until the webhook route drops it; the value is never
 * stored in code, wrangler.toml, or logs.
 */
export function waffoWebhookPublicKey(env: Env): string {
  return typeof env.WAFFO_WEBHOOK_PUBLIC_KEY === "string" ? env.WAFFO_WEBHOOK_PUBLIC_KEY.trim() : "";
}

/**
 * Payment config completeness: merchant id, private key, store id, both
 * product ids and WAFFO_ENV (test/prod). WAFFO_WEBHOOK_PUBLIC_KEY is
 * intentionally not required: webhook receipt verification uses the
 * @waffo/pancake-ts SDK built-in per-environment public keys, so a missing
 * webhook key is never a config error.
 */
export function hasWaffoPaymentConfig(env: Env): boolean {
  const id = paymentMerchantId(env);
  const key = paymentPrivateKey(env);
  const store = waffoStoreId(env);
  const p20 = productIdForSku(env, "emerald_20");
  const p100 = productIdForSku(env, "emerald_100");
  return Boolean(id && key && store && p20 && p100 && waffoEnvMode(env));
}

/**
 * Checkout gate.
 * - Production (SITE_URL set): requires WAFFO_ENV=prod, PAYMENTS_CLOSED=false,
 *   and the payment platform secrets PAYMENT_MERCHANT_ID / PAYMENT_PRIVATE_KEY
 *   (legacy WAFFO_* names accepted as fallback). Merchant id and private key
 *   keep their existing sources — merchant settings are not changed here. The
 *   gate deliberately does NOT require WAFFO_WEBHOOK_PUBLIC_KEY, WAFFO_STORE_ID
 *   or the product ids: a missing receipt-verification key (never required) or a
 *   catalog var never forces production checkout closed; the webhook route and
 *   the per-SKU product lookup fail closed on their own.
 * - Preview: requires WAFFO_ENV=test, PAYMENTS_CLOSED=false, and payment config present.
 */
export function previewTestCheckoutOpen(env: Env): boolean {
  if (flag(env, "PAYMENTS_CLOSED", true)) return false;
  if (isPreview(env)) {
    if (waffoEnvMode(env) !== "test") return false;
    return hasWaffoPaymentConfig(env);
  }
  if (waffoEnvMode(env) !== "prod") return false;
  return Boolean(paymentMerchantId(env) && paymentPrivateKey(env));
}

/**
 * Site config: Waffo product id per Emerald SKU. Plain env vars (never
 * secrets); production contract values are declared in wrangler.toml
 * [env.production.vars] — WAFFO_PRODUCT_ID_EMERALD_20
 * (PROD_2nISepNV5WJvhF1TCopmKv, $5 / 20 Emeralds) and
 * WAFFO_PRODUCT_ID_EMERALD_100 (PROD_44TJE0d2KoVjmhKTMohvDm, $15 / 100
 * Emeralds). Env bindings take priority; no value is hardcoded here.
 */
export function productIdForSku(env: Env, sku: "emerald_20" | "emerald_100"): string {
  if (sku === "emerald_20") return (env.WAFFO_PRODUCT_ID_EMERALD_20 || "").trim();
  return (env.WAFFO_PRODUCT_ID_EMERALD_100 || "").trim();
}

/**
 * Site config: Waffo store id. Plain env var WAFFO_STORE_ID (production
 * contract value STO_5TPaAvA6uLIdCyHhrJ73nJ, declared in wrangler.toml
 * [env.production.vars]); used for webhook store checks and config completeness.
 */
export function waffoStoreId(env: Env): string {
  return (env.WAFFO_STORE_ID || "").trim();
}
