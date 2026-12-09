/**
 * Waffo Prompt Sift client for Cloudflare Workers.
 * Signs with WebCrypto RSA-SHA256 (RSASSA-PKCS1-v1_5 + SHA-256).
 * Does not use @waffo/pancake-ts (Node crypto); behavior matches public docs.
 */

import type { Env } from "../types";

export const WAFFO_SCAN_PROMPT_PATH = "/v1/actions/verification/scan-prompt";
export const WAFFO_API_BASE = "https://api.waffo.ai";
export const WAFFO_SCAN_TIMEOUT_MS = 12_000;

export type WaffoSiftAction = "allow" | "review" | "block";

export type WaffoSiftVerdict = {
  action: WaffoSiftAction;
  reasonCode: string;
  matchedCategories: string[];
  requestId: string | null;
  semanticStatus: string | null;
  /** How the call ended at the transport/credential layer. */
  transport:
    | "ok"
    | "missing_credentials"
    | "http_error"
    | "network"
    | "timeout"
    | "invalid_response";
  httpStatus: number | null;
};

export const MSG_CONTENT_BLOCKED = "This content doesn’t meet our usage guidelines.";
export const MSG_CONTENT_REVIEW =
  "We couldn’t finish the safety check right now. Please try again shortly.";

export function hasWaffoCredentials(env: Pick<Env, "WAFFO_MERCHANT_ID" | "WAFFO_PRIVATE_KEY">): boolean {
  const id = typeof env.WAFFO_MERCHANT_ID === "string" ? env.WAFFO_MERCHANT_ID.trim() : "";
  const key = typeof env.WAFFO_PRIVATE_KEY === "string" ? env.WAFFO_PRIVATE_KEY.trim() : "";
  return Boolean(id && key);
}

function bytesToBase64(bytes: Uint8Array): string {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Normalize PEM: support PKCS#8 and PKCS#1; tolerate literal \n in secret values. */
export function normalizePem(pem: string): string {
  let t = pem.trim();
  if (t.includes("\\n") && !t.includes("\n")) {
    t = t.replace(/\\n/g, "\n");
  }
  return t.trim();
}

function pemBodyToDer(pem: string): { der: Uint8Array; format: "pkcs8" | "pkcs1" } {
  const normalized = normalizePem(pem);
  const pkcs8 = /-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----/.exec(normalized);
  if (pkcs8) {
    return { der: base64ToBytes(pkcs8[1]), format: "pkcs8" };
  }
  const pkcs1 = /-----BEGIN RSA PRIVATE KEY-----([\s\S]+?)-----END RSA PRIVATE KEY-----/.exec(normalized);
  if (pkcs1) {
    return { der: base64ToBytes(pkcs1[1]), format: "pkcs1" };
  }
  throw new Error("WAFFO_PRIVATE_KEY must be a PEM RSA private key");
}

/** Wrap PKCS#1 RSAPrivateKey DER in a PKCS#8 PrivateKeyInfo envelope. */
function wrapPkcs1AsPkcs8(pkcs1Der: Uint8Array): Uint8Array {
  // PrivateKeyInfo ::= SEQUENCE { version INTEGER 0, algorithm AlgorithmIdentifier,
  //   privateKey OCTET STRING }
  // AlgorithmIdentifier for rsaEncryption: SEQUENCE { OID 1.2.840.113549.1.1.1, NULL }
  const oidRsa = Uint8Array.from([0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]);
  const version = Uint8Array.from([0x02, 0x01, 0x00]);
  const octet = encodeTlv(0x04, pkcs1Der);
  const body = concat(version, oidRsa, octet);
  return encodeTlv(0x30, body);
}

function encodeLen(len: number): Uint8Array {
  if (len < 0x80) return Uint8Array.from([len]);
  if (len < 0x100) return Uint8Array.from([0x81, len]);
  if (len < 0x10000) return Uint8Array.from([0x82, (len >> 8) & 0xff, len & 0xff]);
  return Uint8Array.from([0x83, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff]);
}

function encodeTlv(tag: number, value: Uint8Array): Uint8Array {
  return concat(Uint8Array.from([tag]), encodeLen(value.byteLength), value);
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.byteLength, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  return out;
}

export async function importWaffoPrivateKey(pem: string): Promise<CryptoKey> {
  const { der, format } = pemBodyToDer(pem);
  const pkcs8 = format === "pkcs8" ? der : wrapPkcs1AsPkcs8(der);
  const keyData = pkcs8.buffer.slice(pkcs8.byteOffset, pkcs8.byteOffset + pkcs8.byteLength) as ArrayBuffer;
  return crypto.subtle.importKey(
    "pkcs8",
    keyData,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

export async function sha256Base64(body: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  return bytesToBase64(new Uint8Array(digest));
}

export function buildCanonicalRequest(method: string, path: string, timestamp: string, bodyHashB64: string): string {
  return `${method}\n${path}\n${timestamp}\n${bodyHashB64}`;
}

export async function signCanonical(privateKey: CryptoKey, canonical: string): Promise<string> {
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(canonical));
  return bytesToBase64(new Uint8Array(sig));
}

export type ScanPromptInput = {
  prompt: string;
  locale?: "en" | "ja" | "zh";
  semantic?: "off" | "shadow" | "enforce";
};

export type ScanPromptDeps = {
  fetch?: typeof fetch;
  nowSeconds?: () => number;
  timeoutMs?: number;
};

function failClosed(
  transport: WaffoSiftVerdict["transport"],
  httpStatus: number | null,
  reasonCode: string,
): WaffoSiftVerdict {
  return {
    action: "review",
    reasonCode,
    matchedCategories: [],
    requestId: null,
    semanticStatus: null,
    transport,
    httpStatus,
  };
}

/**
 * Call Waffo scan-prompt. Fail-closed: missing credentials, non-200, timeout,
 * network, or unparseable body → action "review" (do not generate). Never forges allow.
 */
export async function scanPromptWithWaffo(
  env: Pick<Env, "WAFFO_MERCHANT_ID" | "WAFFO_PRIVATE_KEY">,
  input: ScanPromptInput,
  deps: ScanPromptDeps = {},
): Promise<WaffoSiftVerdict> {
  if (!hasWaffoCredentials(env)) {
    return failClosed("missing_credentials", null, "credentials_missing");
  }
  const merchantId = env.WAFFO_MERCHANT_ID!.trim();
  const privateKeyPem = env.WAFFO_PRIVATE_KEY!.trim();
  const prompt = String(input.prompt || "").trim();
  if (!prompt) {
    return failClosed("invalid_response", null, "empty_prompt");
  }

  const bodyObj: Record<string, string> = {
    prompt: prompt.slice(0, 10000),
    locale: input.locale || "en",
    semantic: input.semantic || "enforce",
  };
  const bodyStr = JSON.stringify(bodyObj);
  const timestamp = String((deps.nowSeconds ?? (() => Math.floor(Date.now() / 1000)))());
  const bodyHash = await sha256Base64(bodyStr);
  const canonical = buildCanonicalRequest("POST", WAFFO_SCAN_PROMPT_PATH, timestamp, bodyHash);

  let signature: string;
  try {
    const key = await importWaffoPrivateKey(privateKeyPem);
    signature = await signCanonical(key, canonical);
  } catch {
    return failClosed("invalid_response", null, "signing_failed");
  }

  const fetchFn = deps.fetch ?? fetch;
  const timeoutMs = deps.timeoutMs ?? WAFFO_SCAN_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`${WAFFO_API_BASE}${WAFFO_SCAN_PROMPT_PATH}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Merchant-Id": merchantId,
        "X-Timestamp": timestamp,
        "X-Signature": signature,
      },
      body: bodyStr,
      signal: controller.signal,
    });
    if (!res.ok) {
      return failClosed(res.status >= 500 ? "http_error" : "http_error", res.status, `http_${res.status}`);
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      return failClosed("invalid_response", res.status, "unparseable");
    }
    const root = json && typeof json === "object" ? (json as Record<string, unknown>) : null;
    const data = root && root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : root;
    if (!data) return failClosed("invalid_response", res.status, "unparseable");
    const actionRaw = typeof data.action === "string" ? data.action.trim().toLowerCase() : "";
    if (actionRaw !== "allow" && actionRaw !== "review" && actionRaw !== "block") {
      return failClosed("invalid_response", res.status, "unknown_action");
    }
    const matched = Array.isArray(data.matchedCategories)
      ? data.matchedCategories.filter((x): x is string => typeof x === "string").slice(0, 32)
      : [];
    return {
      action: actionRaw,
      reasonCode: typeof data.reasonCode === "string" ? data.reasonCode : actionRaw,
      matchedCategories: matched,
      requestId: typeof data.requestId === "string" ? data.requestId : null,
      semanticStatus: typeof data.semanticStatus === "string" ? data.semanticStatus : null,
      transport: "ok",
      httpStatus: res.status,
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "AbortError") return failClosed("timeout", null, "timeout");
    return failClosed("network", null, "network_error");
  } finally {
    clearTimeout(timer);
  }
}

/** Map a sift verdict to user-facing API error fields. Only call when not allow. */
export function siftRejectToApi(verdict: WaffoSiftVerdict): {
  status: number;
  code: "content_blocked" | "content_review";
  message: string;
} {
  if (verdict.action === "block") {
    return { status: 400, code: "content_blocked", message: MSG_CONTENT_BLOCKED };
  }
  // review, service_degraded, missing credentials, transport failures
  return { status: 503, code: "content_review", message: MSG_CONTENT_REVIEW };
}
