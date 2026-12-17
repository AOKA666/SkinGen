/**
 * Waffo HTTP webhook verification + order.completed → Emerald credit (idempotent).
 * Signature: X-Waffo-Signature = t=<ms>,v1=<base64 RSA-SHA256 of `${t}.${rawBody}`>
 * Docs: https://docs.waffo.ai/api-reference/webhooks.md
 * Nothing is credited without a signature verified against the bound
 * WAFFO_WEBHOOK_PUBLIC_KEY. While that key is not configured, order.completed
 * receipts are parked for manual review (migration 0008) instead of credited.
 */

import type { Env } from "../types";
import { normalizePem } from "../content-safety/waffo-prompt-sift";
import { EMERALD_PACKS, parseEmeraldSku } from "./catalog";
import { isPreview } from "../types";
import { waffoEnvMode, waffoStoreId, waffoWebhookPublicKey } from "./config";

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function parseSignatureHeader(header: string): { t: string; v1: string } | null {
  const parts: Record<string, string> = {};
  for (const pair of header.split(",")) {
    const [key, ...rest] = pair.split("=");
    if (!key || rest.length === 0) continue;
    parts[key.trim()] = rest.join("=").trim();
  }
  if (!parts.t || !parts.v1) return null;
  return { t: parts.t, v1: parts.v1 };
}

async function importWebhookPublicKey(pem: string): Promise<CryptoKey> {
  const normalized = normalizePem(pem);
  const m = /-----BEGIN PUBLIC KEY-----([\s\S]+?)-----END PUBLIC KEY-----/.exec(normalized);
  if (!m) throw new Error("invalid_webhook_public_key");
  const der = base64ToBytes(m[1]);
  return crypto.subtle.importKey(
    "spki",
    der.buffer.slice(der.byteOffset, der.byteOffset + der.byteLength) as ArrayBuffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
}

export async function verifyWaffoWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  publicKeyPem: string,
  nowMs = Date.now(),
): Promise<boolean> {
  const parsed = parseSignatureHeader(signatureHeader);
  if (!parsed) return false;
  const skew = Math.abs(nowMs - Number(parsed.t));
  if (!Number.isFinite(Number(parsed.t)) || skew > 45 * 60 * 1000) return false;
  const key = await importWebhookPublicKey(publicKeyPem);
  const data = new TextEncoder().encode(`${parsed.t}.${rawBody}`);
  const sig = base64ToBytes(parsed.v1);
  return crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    sig.buffer.slice(sig.byteOffset, sig.byteOffset + sig.byteLength) as ArrayBuffer,
    data,
  );
}

export type WebhookHandleResult = {
  status: number;
  body: string;
  credited?: boolean;
  duplicate?: boolean;
  manualReview?: boolean;
};

export async function handleWaffoWebhook(
  env: Env,
  rawBody: string,
  signatureHeader: string | null,
  deps: { nowMs?: () => number } = {},
): Promise<WebhookHandleResult> {
  // Webhooks may arrive even while checkout UI is closed. Preview accepts only test-mode
  // events; the production Worker accepts only prod-mode events.
  if (!isWebhookEnvironmentAllowed(env)) {
    return { status: 403, body: "forbidden" };
  }
  // Single declared read path for the receipt-verification key (worker/payments/config.ts).
  const pem = waffoWebhookPublicKey(env);
  if (!pem) {
    // Fail closed: with no verification key bound nothing is ever credited
    // automatically. order.completed receipts are parked for manual review
    // (migration 0008 semantics) instead of being dropped or bare-credited.
    return recordManualReviewWithoutKey(env, rawBody, "webhook_public_key_missing");
  }
  if (!signatureHeader) return { status: 401, body: "unauthorized" };
  let ok = false;
  try {
    ok = await verifyWaffoWebhookSignature(rawBody, signatureHeader, pem, (deps.nowMs ?? Date.now)());
  } catch {
    return { status: 401, body: "unauthorized" };
  }
  if (!ok) return { status: 401, body: "unauthorized" };

  let event: Record<string, unknown>;
  try {
    event = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return { status: 400, body: "bad_request" };
  }

  const eventType = typeof event.eventType === "string" ? event.eventType : "";
  const eventId = typeof event.eventId === "string" ? event.eventId : typeof event.id === "string" ? event.id : "";
  const mode = typeof event.mode === "string" ? event.mode : "";
  const storeId = typeof event.storeId === "string" ? event.storeId : "";
  const expectedMode = waffoEnvMode(env);
  if (!eventType || !eventId) return { status: 400, body: "bad_request" };
  if (expectedMode && mode && mode !== expectedMode) return { status: 403, body: "forbidden" };
  const expectedStore = waffoStoreId(env);
  if (expectedStore && storeId && storeId !== expectedStore) return { status: 403, body: "forbidden" };

  // Do NOT record the event before crediting. The event row is written only inside the
  // same D1 batch (transaction) that credits the order, or after confirming the order is
  // already paid. If crediting fails, nothing is recorded and we return non-2xx so Waffo retries.

  if (eventType !== "order.completed") {
    // Unhandled event types are acknowledged (non-2xx would trigger needless retries).
    return { status: 200, body: "ok" };
  }

  const data = event.data && typeof event.data === "object" ? (event.data as Record<string, unknown>) : {};
  const morOrderId = typeof data.orderId === "string" ? data.orderId : null;
  const externalId =
    typeof data.orderMerchantExternalId === "string"
      ? data.orderMerchantExternalId
      : data.orderMetadata && typeof data.orderMetadata === "object"
        ? typeof (data.orderMetadata as Record<string, unknown>).skingen_order_id === "string"
          ? String((data.orderMetadata as Record<string, unknown>).skingen_order_id)
          : null
        : null;

  // A paid order we cannot match must not be silently acknowledged: retry later.
  if (!externalId) return { status: 500, body: "order_unmatched" };

  const now = new Date().toISOString();
  const ledgerId = crypto.randomUUID();
  const orderKey = `purchase:order:${externalId}`;

  try {
    const order = await env.DB.prepare(`SELECT order_id, user_id, sku_code, status FROM emerald_orders WHERE order_id = ?`)
      .bind(externalId)
      .first<{ order_id: string; user_id: string; sku_code: string; status: string }>();
    if (!order) return { status: 500, body: "order_unmatched" };

    if (String(order.status) === "paid") {
      // Confirmed duplicate: the order was already credited by an earlier event.
      await env.DB.prepare(
        `INSERT OR IGNORE INTO waffo_webhook_events (event_type, event_id, mode, payload_digest, processed_at)
         VALUES (?, ?, ?, NULL, ?)`,
      )
        .bind(eventType, eventId, mode || null, now)
        .run();
      return { status: 200, body: "ok", duplicate: true };
    }
    const orderStatus = String(order.status);
    if (orderStatus === "failed" || orderStatus === "refunded") {
      // Terminal local states: do not credit, do not make Waffo retry. Record the event with a
      // manual-review marker (outcome/review_reason/order_id) and acknowledge with 200.
      // INSERT OR IGNORE on (event_type, event_id) keeps repeat deliveries idempotent.
      await env.DB.prepare(
        `INSERT OR IGNORE INTO waffo_webhook_events
           (event_type, event_id, mode, payload_digest, processed_at, outcome, review_reason, order_id)
         VALUES (?, ?, ?, NULL, ?, 'manual_review', ?, ?)`,
      )
        .bind(eventType, eventId, mode || null, now, `order_status_${orderStatus}`, externalId)
        .run();
      return { status: 200, body: "ok", manualReview: true };
    }
    if (orderStatus !== "created") {
      return { status: 500, body: "order_not_creditable" };
    }
    const sku = parseEmeraldSku(order.sku_code);
    if (!sku) return { status: 500, body: "order_not_creditable" };
    const pack = EMERALD_PACKS[sku];
    const userId = String(order.user_id);

    // One atomic batch. The ledger row (UNIQUE idempotency_key per ORDER, not per event) is
    // the claim: it is inserted only while the order is still 'created'. Wallet increment,
    // order → paid and event record all require that this attempt's ledger row exists.
    const results = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO emerald_wallets (user_id, balance, updated_at) VALUES (?, 0, ?)
         ON CONFLICT(user_id) DO NOTHING`,
      ).bind(userId, now),
      env.DB.prepare(
        `INSERT OR IGNORE INTO emerald_ledger (
           ledger_id, user_id, entry_type, delta, balance_after, sku_code, order_id, job_id, idempotency_key, created_at
         )
         SELECT ?, ?, 'purchase', ?,
                (SELECT balance FROM emerald_wallets WHERE user_id = ?) + ?,
                ?, ?, NULL, ?, ?
         WHERE EXISTS (SELECT 1 FROM emerald_orders WHERE order_id = ? AND status = 'created')`,
      ).bind(ledgerId, userId, pack.emeralds, userId, pack.emeralds, sku, externalId, orderKey, now, externalId),
      env.DB.prepare(
        `UPDATE emerald_wallets SET balance = balance + ?, updated_at = ?
         WHERE user_id = ? AND EXISTS (SELECT 1 FROM emerald_ledger WHERE ledger_id = ?)`,
      ).bind(pack.emeralds, now, userId, ledgerId),
      env.DB.prepare(
        `UPDATE emerald_orders
         SET status = 'paid', mor_order_id = COALESCE(?, mor_order_id), waffo_event_id = ?, paid_at = COALESCE(paid_at, ?)
         WHERE order_id = ? AND status = 'created'
           AND EXISTS (SELECT 1 FROM emerald_ledger WHERE ledger_id = ?)`,
      ).bind(morOrderId, eventId, now, externalId, ledgerId),
      env.DB.prepare(
        `INSERT OR IGNORE INTO waffo_webhook_events (event_type, event_id, mode, payload_digest, processed_at)
         SELECT ?, ?, ?, NULL, ?
         WHERE EXISTS (SELECT 1 FROM emerald_orders WHERE order_id = ? AND status = 'paid')`,
      ).bind(eventType, eventId, mode || null, now, externalId),
    ]);

    const claimed = (results[1]?.meta?.changes ?? 0) > 0;
    const after = await env.DB.prepare(`SELECT status FROM emerald_orders WHERE order_id = ?`)
      .bind(externalId)
      .first<{ status: string }>();
    if (!after || String(after.status) !== "paid") {
      // Not credited and not a confirmed duplicate → ask Waffo to retry.
      return { status: 500, body: "credit_failed" };
    }
    return claimed
      ? { status: 200, body: "ok", credited: true }
      : { status: 200, body: "ok", duplicate: true };
  } catch {
    return { status: 500, body: "credit_failed" };
  }
}

/**
 * No verification key bound → nothing is credited automatically. Mirror the
 * verified path's routing (mode / store checks) and record order.completed
 * receipts into waffo_webhook_events with outcome='manual_review' (migration
 * 0008 columns outcome / review_reason / order_id), then acknowledge with 200
 * so Waffo stops retrying. An operator resolves these rows by hand after
 * binding WAFFO_WEBHOOK_PUBLIC_KEY and checking the order in the Waffo
 * dashboard. Deliveries that are not parseable JSON or carry no event id
 * cannot be reviewed and are refused; if the review row cannot be written we
 * return non-2xx so Waffo retries (the retry either records for review or,
 * once the key is bound, verifies and credits normally).
 */
async function recordManualReviewWithoutKey(
  env: Env,
  rawBody: string,
  reason: string,
): Promise<WebhookHandleResult> {
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return { status: 400, body: "bad_request" };
  }
  const eventType = typeof event.eventType === "string" ? event.eventType : "";
  const eventId = typeof event.eventId === "string" ? event.eventId : typeof event.id === "string" ? event.id : "";
  const mode = typeof event.mode === "string" ? event.mode : "";
  const storeId = typeof event.storeId === "string" ? event.storeId : "";
  if (!eventType || !eventId) return { status: 400, body: "bad_request" };
  const expectedMode = waffoEnvMode(env);
  if (expectedMode && mode && mode !== expectedMode) return { status: 403, body: "forbidden" };
  const expectedStore = waffoStoreId(env);
  if (expectedStore && storeId && storeId !== expectedStore) return { status: 403, body: "forbidden" };
  if (eventType !== "order.completed") {
    // Only completed orders could require crediting; other event types are
    // acknowledged without a review row, as on the verified path.
    return { status: 200, body: "ok" };
  }
  const data = event.data && typeof event.data === "object" ? (event.data as Record<string, unknown>) : {};
  const externalId =
    typeof data.orderMerchantExternalId === "string"
      ? data.orderMerchantExternalId
      : data.orderMetadata && typeof data.orderMetadata === "object"
        ? typeof (data.orderMetadata as Record<string, unknown>).skingen_order_id === "string"
          ? String((data.orderMetadata as Record<string, unknown>).skingen_order_id)
          : null
        : null;
  try {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO waffo_webhook_events
         (event_type, event_id, mode, payload_digest, processed_at, outcome, review_reason, order_id)
       VALUES (?, ?, ?, NULL, ?, 'manual_review', ?, ?)`,
    )
      .bind(eventType, eventId, mode || null, new Date().toISOString(), reason, externalId)
      .run();
  } catch {
    // Best-effort: never acknowledge a review row we failed to write.
    return { status: 500, body: "manual_review_unrecorded" };
  }
  return { status: 200, body: "ok", manualReview: true };
}

function isWebhookEnvironmentAllowed(env: Env): boolean {
  const mode = waffoEnvMode(env);
  if (isPreview(env)) {
    // Never accept prod-mode events on preview.
    return mode === "test";
  }
  // The production Worker must never accept test-mode events.
  return mode === "prod";
}
