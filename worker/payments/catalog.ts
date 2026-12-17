/**
 * Server-side Emerald pack catalog. Frontend prices are not trusted.
 *
 * Waffo checkout binding per SKU (plain env vars read via productIdForSku /
 * waffoStoreId; production contract values live in wrangler.toml
 * [env.production.vars], never hardcoded in code):
 *   emerald_20  → WAFFO_PRODUCT_ID_EMERALD_20  = PROD_2nISepNV5WJvhF1TCopmKv ($5 / 20颗)
 *   emerald_100 → WAFFO_PRODUCT_ID_EMERALD_100 = PROD_44TJE0d2KoVjmhKTMohvDm ($15 / 100颗)
 * Checkout sessions are created under store WAFFO_STORE_ID
 * (STO_5TPaAvA6uLIdCyHhrJ73nJ) — see checkout.ts.
 */

export type EmeraldSku = "emerald_20" | "emerald_100";

export type EmeraldPack = {
  sku: EmeraldSku;
  amountCents: number;
  amountUsd: string;
  emeralds: number;
  productName: string;
};

export const EMERALD_PACKS: Record<EmeraldSku, EmeraldPack> = {
  emerald_20: {
    sku: "emerald_20",
    amountCents: 500,
    amountUsd: "5.00",
    emeralds: 20,
    productName: "20 Emeralds",
  },
  emerald_100: {
    sku: "emerald_100",
    amountCents: 1500,
    amountUsd: "15.00",
    emeralds: 100,
    productName: "100 Emeralds",
  },
};

export function parseEmeraldSku(raw: unknown): EmeraldSku | null {
  if (raw === "emerald_20" || raw === "emerald_100") return raw;
  return null;
}

/** Tax category for digital prepaid credits. [待确认] if Waffo catalog uses a different category. */
export const EMERALD_TAX_CATEGORY = "digital_goods";
