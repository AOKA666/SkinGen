/**
 * Waffo HTTP webhook verification + order.completed → Emerald credit (idempotent).
 * Signature: X-Waffo-Signature = t=<ms>,v1=<base64 RSA-SHA256 of `${t}.${rawBody}`>
 * Docs: https://docs.waffo.ai/api-reference/webhooks.md
 */

import type { Env } from "../types";
import { normalizePem } from "../content-safety/waffo-prompt-sift";
import { EMERALD_PACKS, parseEmeraldSku } from "./catalog";
import { isPreview } from "../types";
import { waffoEnvMode, waffoStoreId } from "./config";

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
};

export async function handleWaffoWebhook(
  env: Env,
  rawBody: string,
  signatureHeader: string | null,
  deps: { nowMs?: () => number } = {},
): Promise<WebhookHandleResult> {
  // Webhooks may arrive even while checkout UI is closed; still require test mode on preview.
  if (!isPreviewSafe(env)) {
    return { status: 403, body: "forbidden" };
  }
  const pem = typeof env.WAFFO_WEBHOOK_PUBLIC_KEY === "string" ? env.WAFFO_WEBHOOK_PUBLIC_KEY.trim() : "";
  if (!pem || !signatureHeader) return { status: 401, body: "unauthorized" };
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

  const inserted = await env.DB.prepare(
    `INSERT OR IGNORE INTO waffo_webhook_events (event_type, event_id, mode, payload_digest, processed_at)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(eventType, eventId, mode || null, null, new Date().toISOString())
    .run();
  const changes = inserted?.meta && typeof inserted.meta.changes === "number" ? inserted.meta.changes : 0;
  if (changes === 0) {
    return { status: 200, body: "ok", duplicate: true };
  }

  if (eventType !== "order.completed") {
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

  if (!externalId) {
    return { status: 200, body: "ok" };
  }

  const order = await env.DB.prepare(`SELECT * FROM emerald_orders WHERE order_id = ?`)
    .bind(externalId)
    .first<Record<string, unknown>>();
  if (!order) return { status: 200, body: "ok" };
  if (String(order.status) === "paid") {
    return { status: 200, body: "ok", duplicate: true };
  }

  const sku = parseEmeraldSku(order.sku_code);
  if (!sku) return { status: 200, body: "ok" };
  const pack = EMERALD_PACKS[sku];
  const userId = String(order.user_id);
  const now = new Date().toISOString();
  const idempotencyKey = `purchase:${eventType}:${eventId}`;

  // Credit wallet idempotently
  const existingLedger = await env.DB.prepare(`SELECT ledger_id FROM emerald_ledger WHERE idempotency_key = ?`)
    .bind(idempotencyKey)
    .first<{ ledger_id: string }>();
  if (existingLedger) {
    await env.DB.prepare(
      `UPDATE emerald_orders SET status = 'paid', mor_order_id = COALESCE(?, mor_order_id), waffo_event_id = ?, paid_at = COALESCE(paid_at, ?) WHERE order_id = ?`,
    )
      .bind(morOrderId, eventId, now, externalId)
      .run();
    return { status: 200, body: "ok", duplicate: true };
  }

  await env.DB.prepare(
    `INSERT INTO emerald_wallets (user_id, balance, updated_at) VALUES (?, 0, ?)
     ON CONFLICT(user_id) DO NOTHING`,
  )
    .bind(userId, now)
    .run();

  const wallet = await env.DB.prepare(`SELECT balance FROM emerald_wallets WHERE user_id = ?`)
    .bind(userId)
    .first<{ balance: number }>();
  const before = wallet?.balance ?? 0;
  const after = before + pack.emeralds;
  await env.DB.prepare(`UPDATE emerald_wallets SET balance = ?, updated_at = ? WHERE user_id = ?`)
    .bind(after, now, userId)
    .run();
  await env.DB.prepare(
    `INSERT INTO emerald_ledger (
       ledger_id, user_id, entry_type, delta, balance_after, sku_code, order_id, job_id, idempotency_key, created_at
     ) VALUES (?, ?, 'purchase', ?, ?, ?, ?, NULL, ?, ?)`,
  )
    .bind(crypto.randomUUID(), userId, pack.emeralds, after, sku, externalId, idempotencyKey, now)
    .run();
  await env.DB.prepare(
    `UPDATE emerald_orders SET status = 'paid', mor_order_id = ?, waffo_event_id = ?, paid_at = ? WHERE order_id = ?`,
  )
    .bind(morOrderId, eventId, now, externalId)
    .run();

  return { status: 200, body: "ok", credited: true };
}

function isPreviewSafe(env: Env): boolean {
  // Production Worker must not credit from this handler even if misconfigured.
  if (!isPreview(env)) return false;
  const mode = waffoEnvMode(env);
  // Require explicit test mode. Never accept prod-mode events on preview.
  return mode === "test";
}
