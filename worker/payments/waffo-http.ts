/**
 * Shared Waffo API Key request helper (WebCrypto RSA-SHA256).
 * Reuses the Prompt Sift signing primitives — no @waffo/pancake-ts dependency.
 */

import type { Env } from "../types";
import {
  buildCanonicalRequest,
  importWaffoPrivateKey,
  sha256Base64,
  signCanonical,
} from "../content-safety/waffo-prompt-sift";

export const WAFFO_API_BASE = "https://api.waffo.ai";

export async function waffoSignedPost(
  env: Pick<Env, "WAFFO_MERCHANT_ID" | "WAFFO_PRIVATE_KEY">,
  path: string,
  body: Record<string, unknown>,
  deps: { fetch?: typeof fetch; nowSeconds?: () => number } = {},
): Promise<{ ok: boolean; status: number; json: unknown }> {
  const merchantId = (env.WAFFO_MERCHANT_ID || "").trim();
  const pem = (env.WAFFO_PRIVATE_KEY || "").trim();
  if (!merchantId || !pem) {
    return { ok: false, status: 0, json: { error: "missing_credentials" } };
  }
  const bodyStr = JSON.stringify(body);
  const timestamp = String((deps.nowSeconds ?? (() => Math.floor(Date.now() / 1000)))());
  const bodyHash = await sha256Base64(bodyStr);
  const canonical = buildCanonicalRequest("POST", path, timestamp, bodyHash);
  const key = await importWaffoPrivateKey(pem);
  const signature = await signCanonical(key, canonical);
  const fetchFn = deps.fetch ?? fetch;
  const res = await fetchFn(`${WAFFO_API_BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Merchant-Id": merchantId,
      "X-Timestamp": timestamp,
      "X-Signature": signature,
    },
    body: bodyStr,
  });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json };
}
