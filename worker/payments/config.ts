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

export function hasWaffoPaymentConfig(env: Env): boolean {
  const id = paymentMerchantId(env);
  const key = paymentPrivateKey(env);
  const store = typeof env.WAFFO_STORE_ID === "string" ? env.WAFFO_STORE_ID.trim() : "";
  const p20 = typeof env.WAFFO_PRODUCT_ID_EMERALD_20 === "string" ? env.WAFFO_PRODUCT_ID_EMERALD_20.trim() : "";
  const p100 = typeof env.WAFFO_PRODUCT_ID_EMERALD_100 === "string" ? env.WAFFO_PRODUCT_ID_EMERALD_100.trim() : "";
  // Webhook signature verification uses the @waffo/pancake-ts SDK built-in
  // per-environment public keys, so WAFFO_WEBHOOK_PUBLIC_KEY is not required.
  return Boolean(id && key && store && p20 && p100 && waffoEnvMode(env));
}

/**
 * Checkout gate.
 * - Production (SITE_URL set): requires WAFFO_ENV=prod, PAYMENTS_CLOSED=false,
 *   and the payment platform secrets PAYMENT_MERCHANT_ID / PAYMENT_PRIVATE_KEY
 *   (legacy WAFFO_* names accepted as fallback).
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

export function productIdForSku(env: Env, sku: "emerald_20" | "emerald_100"): string {
  if (sku === "emerald_20") return (env.WAFFO_PRODUCT_ID_EMERALD_20 || "").trim();
  return (env.WAFFO_PRODUCT_ID_EMERALD_100 || "").trim();
}

export function waffoStoreId(env: Env): string {
  return (env.WAFFO_STORE_ID || "").trim();
}
