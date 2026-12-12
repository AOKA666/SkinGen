import { flag, isPreview, type Env } from "../types";

export type WaffoEnvMode = "test" | "prod";

export function waffoEnvMode(env: Env): WaffoEnvMode | null {
  const raw = typeof env.WAFFO_ENV === "string" ? env.WAFFO_ENV.trim().toLowerCase() : "";
  if (raw === "test" || raw === "prod") return raw;
  return null;
}

export function hasWaffoPaymentConfig(env: Env): boolean {
  const id = typeof env.WAFFO_MERCHANT_ID === "string" ? env.WAFFO_MERCHANT_ID.trim() : "";
  const key = typeof env.WAFFO_PRIVATE_KEY === "string" ? env.WAFFO_PRIVATE_KEY.trim() : "";
  const store = typeof env.WAFFO_STORE_ID === "string" ? env.WAFFO_STORE_ID.trim() : "";
  const p20 = typeof env.WAFFO_PRODUCT_ID_EMERALD_20 === "string" ? env.WAFFO_PRODUCT_ID_EMERALD_20.trim() : "";
  const p100 = typeof env.WAFFO_PRODUCT_ID_EMERALD_100 === "string" ? env.WAFFO_PRODUCT_ID_EMERALD_100.trim() : "";
  const wh = typeof env.WAFFO_WEBHOOK_PUBLIC_KEY === "string" ? env.WAFFO_WEBHOOK_PUBLIC_KEY.trim() : "";
  return Boolean(id && key && store && p20 && p100 && wh && waffoEnvMode(env));
}

/**
 * Checkout gate.
 * - Production (SITE_URL set): requires WAFFO_ENV=prod, PAYMENTS_CLOSED=false,
 *   and complete Waffo credentials/configuration.
 * - Preview: requires WAFFO_ENV=test, PAYMENTS_CLOSED=false, and payment config present.
 */
export function previewTestCheckoutOpen(env: Env): boolean {
  if (flag(env, "PAYMENTS_CLOSED", true)) return false;
  if (isPreview(env)) {
    if (waffoEnvMode(env) !== "test") return false;
    return hasWaffoPaymentConfig(env);
  }
  if (waffoEnvMode(env) !== "prod") return false;
  const id = typeof env.WAFFO_MERCHANT_ID === "string" ? env.WAFFO_MERCHANT_ID.trim() : "";
  const key = typeof env.WAFFO_PRIVATE_KEY === "string" ? env.WAFFO_PRIVATE_KEY.trim() : "";
  return Boolean(id && key);
}

export function productIdForSku(env: Env, sku: "emerald_20" | "emerald_100"): string {
  if (sku === "emerald_20") return (env.WAFFO_PRODUCT_ID_EMERALD_20 || "").trim();
  return (env.WAFFO_PRODUCT_ID_EMERALD_100 || "").trim();
}

export function waffoStoreId(env: Env): string {
  return (env.WAFFO_STORE_ID || "").trim();
}
